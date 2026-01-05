/**
 * Hybrid Search Module
 * 
 * Combines semantic search with BM25 keyword search for intelligent code retrieval.
 * Uses query intent detection to optimize ranking between exact matches and conceptual queries.
 * 
 * @module search/hybrid-search
 */

import path from "path";
import { preprocessQuery, splitCodeIdentifiers, detectQueryIntent } from "./query-preprocessor.js";
import { BM25 } from "./bm25.js";
import { searchLog as log } from "../utils/logger.js";
import { isCrossEncoderReady } from "./cross-encoder.js";
import { MAX_QUERY_LENGTH } from "../core/constants.js";
import { SemanticSearcher } from "./semantic-searcher.js";
import { ResultFuser } from "./result-fuser.js";

/**
 * Fix #5: Validate that a file path is safely within the search directory.
 * Prevents path traversal attacks where malicious cache entries could
 * reference files outside the intended search scope.
 * 
 * @param {string} filePath - Absolute path to validate
 * @param {string} searchDirectory - The base directory files must be within
 * @returns {boolean} True if path is safely within searchDirectory
 */
function isPathWithinDirectory(filePath, searchDirectory) {
  const normalizedFile = path.normalize(filePath);
  const normalizedBase = path.normalize(searchDirectory);
  const relativePath = path.relative(normalizedBase, normalizedFile);
  const isAbsolute = path.isAbsolute(relativePath);
  const traversesUp = relativePath.startsWith('..') || relativePath.startsWith('..' + path.sep);
  return !isAbsolute && !traversesUp;
}

export class HybridSearch {
  constructor(processor, cache, config) {
    // V8 optimization: Initialize ALL properties explicitly first
    this.processor = null;
    this.cache = null;
    this.config = null;
    this.bm25 = null;
    this.lastVectorStoreSize = 0;
    /** @type {Promise<void>|null} Mutex to prevent concurrent index rebuilds and ensure search operations wait for rebuild completion */
    this._indexingMutex = null;
    this._semanticSearcher = null;
    this._resultFuser = null;
    
    // Now assign actual values
    this.processor = processor;
    this.cache = cache;
    this.config = config;
    this.bm25 = null;
    this.lastVectorStoreSize = 0;
    
    // Initialize extracted modules
    this._semanticSearcher = new SemanticSearcher(processor, {
      queryCacheSize: config.queryCacheSize,
      useQueryCache: config.useQueryCache !== false
    });
    
    this._resultFuser = new ResultFuser({
      useCrossEncoder: config.useCrossEncoder
    });
  }

  /**
   * Build/rebuild BM25 index if needed.
   * Uses a lock to prevent search operations from reading during rebuild.
   * @returns {Promise<void>}
   */
  async ensureBM25Index() {
    const vectorStore = this.cache.getVectorStore();
    
    if (!this.bm25 || vectorStore.length !== this.lastVectorStoreSize) {
      let unlock;
      this._indexingMutex = new Promise(resolve => { unlock = resolve; });
      
      try {
        this.bm25 = new BM25();
        const activeVectors = vectorStore.filter(chunk => chunk !== null);
        const documents = activeVectors.map(chunk => chunk.content);
        this.bm25.index(documents);
        this.lastVectorStoreSize = vectorStore.length;
      } finally {
        unlock();
        this._indexingMutex = null;
      }
    }
  }

  /**
   * Wait for any in-progress BM25 rebuild to complete.
   * Blocks until the indexing mutex is released.
   * @returns {Promise<void>}
   */
  async _waitForRebuild() {
    if (this._indexingMutex) {
      await this._indexingMutex;
    }
  }

  /**
   * Validates the search input query
   * @param {string} query - The search query to validate
   * @returns {{ valid: boolean, response?: object }} Validation result
   */
  _validateSearchInput(query) {
    if (!query || typeof query !== 'string' || !query.trim()) {
      return {
        valid: false,
        response: {
          results: [],
          message: "Please provide a search query.",
          diagnostics: null
        }
      };
    }
    
    if (query.length > MAX_QUERY_LENGTH) {
      return {
        valid: false,
        response: {
          results: [],
          message: `Query too long. Maximum length is ${MAX_QUERY_LENGTH} characters.`,
          diagnostics: null
        }
      };
    }
    
    return { valid: true };
  }

  /**
   * Prepares the searchable store by filtering the vector store
   * @param {object} options - Search options including fileTypes filter
   * @returns {{ empty: boolean, searchableStore?: array, filteredCount?: number, chunkToIndex?: Map, message?: string }}
   */
  _prepareSearchableStore(options) {
    const vectorStore = this.cache.getVectorStore();
    
    if (vectorStore.length === 0) {
      return {
        empty: true,
        message: "No code has been indexed yet. Please wait for initial indexing to complete."
      };
    }

    // Filter out null entries from FIFO eviction first
    const activeVectors = vectorStore.filter(chunk => chunk !== null);
    
    // Pre-build chunk → index Map for O(1) lookup
    const chunkToIndex = new Map();
    for (let i = 0; i < activeVectors.length; i++) {
      chunkToIndex.set(activeVectors[i], i);
    }

    // Filter out chunks with paths outside the search directory
    const searchDirectory = this.config.searchDirectory;
    let searchableStore = activeVectors.filter(chunk =>
      isPathWithinDirectory(chunk.file, searchDirectory)
    );
    let filteredCount = activeVectors.length - searchableStore.length;
    
    // Optional file type filtering
    if (options.fileTypes && options.fileTypes.length > 0) {
      const validFileTypes = options.fileTypes.filter(ext => typeof ext === 'string' && ext.length > 0);
      const allowedExts = new Set(validFileTypes.map(ext => ext.startsWith('.') ? ext : `.${ext}`));
      const beforeFilter = searchableStore.length;
      searchableStore = searchableStore.filter(chunk => {
        const ext = path.extname(chunk.file);
        return allowedExts.has(ext);
      });
      filteredCount += beforeFilter - searchableStore.length;
    }

    if (searchableStore.length === 0) {
      return {
        empty: true,
        message: `No code found matching file types: ${options.fileTypes?.join(', ')}`
      };
    }

    return {
      empty: false,
      searchableStore,
      filteredCount,
      chunkToIndex,
      vectorStore
    };
  }

  /**
   * Performs BM25 keyword search
   * @param {string} query - The search query
   * @param {Map} origToMapping - Map of original index to mapping object
   * @returns {{ results: array, bm25Results: array }}
   */
  _performBM25Search(query, origToMapping) {
    const bm25Results = this.bm25.search(query, 100);
    
    // Filter BM25 using O(1) Map lookup
    const bm25Filtered = bm25Results
      .filter(r => origToMapping.has(r.index))
      .map(r => {
        const mapping = origToMapping.get(r.index);
        return { ...r, filteredIdx: mapping.filteredIdx, bm25Score: r.score };
      });

    return { results: bm25Filtered, bm25Results };
  }

  /**
   * Builds search diagnostics object
   * @param {object} params - Diagnostic parameters
   * @returns {object} Diagnostics object
   */
  _buildDiagnostics(params) {
    const {
      query, processedQuery, intentResult, searchableStoreLength,
      filteredCount, searchTime, usedCrossEncoder, rerankTimeMs
    } = params;
    
    return {
      query,
      processedQuery,
      intent: intentResult.intent,
      intentConfidence: intentResult.confidence,
      chunksSearched: searchableStoreLength,
      chunksFiltered: filteredCount,
      searchTimeMs: searchTime,
      queryCacheSize: this._semanticSearcher.cacheSize,
      usedCrossEncoder,
      rerankTimeMs,
      crossEncoderReady: isCrossEncoderReady()
    };
  }

  /**
   * Performs hybrid semantic + keyword search across the indexed codebase.
   * 
   * Combines embedding-based semantic search with BM25 keyword matching,
   * using query intent detection to optimize ranking. Results are deduplicated
   * and optionally reranked using a cross-encoder model.
   * 
   * @param {string} query - Natural language or code-like search query (max 1000 chars)
   * @param {number} [maxResults=10] - Maximum number of results to return (clamped to 1-100)
   * @param {Object} [options={}] - Search options
   * @param {string[]} [options.fileTypes] - Filter by file extensions (e.g., ['.js', '.ts'])
   * 
   * @returns {Promise<{results: Object[], message: string|null, diagnostics: Object|null}>} Search response
   * 
   * @throws {AppError} When embedding generation fails or processor is unavailable
   * 
   * @example
   * const { results } = await hybridSearch.search('authentication middleware', 5);
   * results.forEach(r => console.log(`${r.file}:${r.startLine} - ${r.score}`));
   */
  async search(query, maxResults, options = {}) {
    const startTime = Date.now();
    
    // Step 1: Validation
    const validationResult = this._validateSearchInput(query);
    if (!validationResult.valid) {
      return validationResult.response;
    }
    
    // Clamp maxResults to reasonable bounds
    const max = Math.min(Math.max(1, maxResults || this.config.maxResults || 10), 100);
    
    // Step 2: Prepare searchable store
    const storeResult = this._prepareSearchableStore(options);
    if (storeResult.empty) {
      return { results: [], message: storeResult.message, diagnostics: null };
    }
    const { searchableStore, filteredCount, chunkToIndex, vectorStore } = storeResult;

    // Wait for any in-progress rebuild to complete before searching
    await this._waitForRebuild();
    
    // Ensure BM25 index is up to date
    await this.ensureBM25Index();

    // Query Intent Detection
    const intentResult = detectQueryIntent(query);
    const { adjustments } = intentResult;

    // Preprocess query for better code search
    const processedQuery = preprocessQuery(query, this.config);
    
    // Prepare query terms for keyword matching
    const queryTerms = splitCodeIdentifiers(query).split(/\s+/).filter(t => t.length > 2);

    // Create index mapping using O(1) lookup
    const indexMap = searchableStore.map((chunk, filteredIdx) => {
      const originalIdx = chunkToIndex.get(chunk);
      return { filteredIdx, originalIdx, chunk };
    });

    // Pre-build originalIdx → mapping Map
    const origToMapping = new Map();
    for (const m of indexMap) {
      origToMapping.set(m.originalIdx, m);
    }

    // Step 3 & 4: Run semantic and BM25 search in parallel
    const [semanticSearch, bm25Search] = await Promise.all([
      this._semanticSearcher.search(query, processedQuery, indexMap),
      Promise.resolve(this._performBM25Search(query, origToMapping))
    ]);
    const semanticResults = semanticSearch.results;
    const bm25Filtered = bm25Search.results;
    const bm25Results = bm25Search.bm25Results;
    
    // Step 5: Fusion ranking
    const scoredChunks = this._resultFuser.fuse(
      semanticResults, bm25Filtered, bm25Results, adjustments,
      { query, queryTerms, vectorStore, maxResults: max, intentResult }
    );
    
    // Step 6: Deduplication
    const dedupedResults = this._resultFuser.deduplicate(scoredChunks, max);
    
    // Step 7: Rerank with cross-encoder
    const rerankResult = await this._resultFuser.rerank(query, dedupedResults, max);
    const finalResults = rerankResult.results;

    const searchTime = Date.now() - startTime;

    return {
      results: finalResults,
      message: null,
      diagnostics: this._buildDiagnostics({
        query,
        processedQuery,
        intentResult,
        searchableStoreLength: searchableStore.length,
        filteredCount,
        searchTime,
        usedCrossEncoder: rerankResult.usedCrossEncoder,
        rerankTimeMs: rerankResult.rerankTimeMs
      })
    };
  }

  /**
   * Clear the query embedding cache
   * Call this when the index changes significantly
   */
  clearQueryCache() {
    this._semanticSearcher.clearCache();
  }

  formatResults(results, diagnostics = null) {
    if (results.length === 0) {
      return "No matching code found for your query.";
    }

    let output = '';
    
    // Optional diagnostics header
    if (diagnostics) {
      output += `> **Search:** ${diagnostics.chunksSearched} chunks in ${diagnostics.searchTimeMs}ms`;
      if (diagnostics.intent !== 'mixed') {
        output += ` | Intent: ${diagnostics.intent}`;
      }
      output += '\n\n';
    }

    output += results.map((r, idx) => {
      const relPath = path.relative(this.config.searchDirectory, r.file);
      const exp = r._explanation;
      
      // Build match reason string
      let matchInfo = '';
      if (exp) {
        const parts = [];
        parts.push(`${exp.semanticScore}% semantic`);
        if (exp.bm25Rank !== 'N/A') {
          parts.push(`BM25 #${exp.bm25Rank}`);
        }
        if (exp.hasExactMatch) {
          parts.push('exact match');
        }
        if (exp.hasSymbolMatch) {
          parts.push('symbol match');
        }
        matchInfo = `\n> ${parts.join(' | ')}`;
      }
      
      return `## Result ${idx + 1} (Relevance: ${(r.score * 100).toFixed(1)}%)${matchInfo}\n` +
             `**File:** \`${relPath}\`\n` +
             `**Lines:** ${r.startLine}-${r.endLine}\n\n` +
             "```" + path.extname(r.file).slice(1) + "\n" +
             r.content + "\n" +
             "```\n";
    }).join("\n");

    return output;
  }
}

// MCP Tool definition for this feature
export function getToolDefinition(config) {
  return {
    name: "a_semantic_search",
    description: "Performs intelligent hybrid code search combining semantic understanding with BM25 keyword matching. Uses query intent detection to optimize for exact function names vs conceptual queries. Returns relevant code with explanations of why each result matched.",
    inputSchema: {
      type: "object",
      properties: {
        query: {
          type: "string",
          description: "Search query - can be natural language (e.g., 'where do we handle user login') or exact identifiers (e.g., 'getUserById')"
        },
        maxResults: {
          type: "number",
          description: "Maximum number of results to return (default: from config)",
          default: config.maxResults
        },
        fileTypes: {
          type: "array",
          items: { type: "string" },
          description: "Optional file extensions to filter by (e.g., ['js', 'ts'])"
        }
      },
      required: ["query"]
    },
    annotations: {
      title: "Semantic Code Search",
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false
    }
  };
}

// Tool handler
export async function handleToolCall(request, hybridSearch) {
  const query = request.params.arguments.query;
  const maxResults = request.params.arguments.maxResults || hybridSearch.config.maxResults;
  const fileTypes = request.params.arguments.fileTypes || null;
  
  const { results, message, diagnostics } = await hybridSearch.search(query, maxResults, { fileTypes });
  
  if (message) {
    return {
      content: [{ type: "text", text: message }]
    };
  }

  const formattedText = hybridSearch.formatResults(results, diagnostics);
  
  return {
    content: [{ type: "text", text: formattedText }]
  };
}
