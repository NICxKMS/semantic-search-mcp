import path from "path";
import { LRUCache } from "lru-cache";
import { cosineSimilarity, cosineSimilarityWithNorm } from "../utils/vector-math.js";
import { preprocessQuery, splitCodeIdentifiers, detectQueryIntent } from "./query-preprocessor.js";
import { BM25, weightedScoreFusion } from "./bm25.js";
import { searchLog as log } from "../utils/logger.js";
import { rerankResults, isCrossEncoderReady } from "./cross-encoder.js";
import {
  MAX_QUERY_LENGTH,
  SYMBOL_MATCH_BOOST,
  DEFAULT_SEMANTIC_CANDIDATES,
  QUERY_CACHE_DEFAULT_SIZE,
  QUERY_CACHE_MAX_SIZE_BYTES
} from "../core/constants.js";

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
  // Normalize both paths to handle different separators and resolve .. segments
  const normalizedFile = path.normalize(filePath);
  const normalizedBase = path.normalize(searchDirectory);
  
  // Get relative path from search directory to file
  const relativePath = path.relative(normalizedBase, normalizedFile);
  
  // Path is unsafe if:
  // 1. It's absolute (starts with / or drive letter on Windows)
  // 2. It traverses upward (starts with ..)
  // 3. It's exactly '..' 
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
    this.queryCache = null;
    this.useQueryCache = true;
    this._rebuildLock = null;  // Promise when BM25 rebuild is in progress
    
    // Now assign actual values
    this.processor = processor;  // EmbeddingProcessor instance
    this.cache = cache;
    this.config = config;
    this.bm25 = null;  // Lazy-initialized BM25 index
    this.lastVectorStoreSize = 0;  // Track for index rebuild
    
    // Query embedding cache with LRU eviction 
    // Security: maxSize limits memory to prevent exhaustion (CWE-400)
    this.queryCache = new LRUCache({
      max: config.queryCacheSize || QUERY_CACHE_DEFAULT_SIZE,        // Max entries
      maxSize: QUERY_CACHE_MAX_SIZE_BYTES,                           // 5MB max size
      sizeCalculation: (value) => {
        // Estimate size based on embedding length (Float32Array = 4 bytes per element)
        return value.embedding?.length * 4 || value.vector?.length * 4 || 100;
      },
      ttl: 1000 * 60 * 60,                       // 1 hour TTL
      allowStale: true,                          // Serve stale while revalidating
      updateAgeOnGet: true                       // Reset TTL on access
    });
    this.useQueryCache = config.useQueryCache !== false; // default: true
  }

  /**
   * Build/rebuild BM25 index if needed.
   * Uses a lock to prevent search operations from reading during rebuild.
   * @returns {Promise<void>}
   */
  async ensureBM25Index() {
    const vectorStore = this.cache.getVectorStore();
    
    // Rebuild if store size changed (new chunks added/removed)
    if (!this.bm25 || vectorStore.length !== this.lastVectorStoreSize) {
      // Create lock promise to block concurrent searches
      let unlock;
      this._rebuildLock = new Promise(resolve => { unlock = resolve; });
      
      try {
        this.bm25 = new BM25();
        const documents = vectorStore.map(chunk => chunk.content);
        this.bm25.index(documents);
        this.lastVectorStoreSize = vectorStore.length;
      } finally {
        // Always release lock, even on error
        unlock();
        this._rebuildLock = null;
      }
    }
  }

  /**
   * Wait for any in-progress BM25 rebuild to complete.
   * Call this before performing search operations.
   * @returns {Promise<void>}
   */
  async _waitForRebuild() {
    if (this._rebuildLock) {
      await this._rebuildLock;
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

    // === Fix #1: Pre-build chunk → index Map for O(1) lookup ===
    const chunkToIndex = new Map();
    for (let i = 0; i < vectorStore.length; i++) {
      chunkToIndex.set(vectorStore[i], i);
    }

    /**
     * Fix #5: Filter out chunks with paths outside the search directory.
     * This prevents path traversal vulnerabilities where malicious or corrupted
     * cache entries could reference files outside the intended search scope.
     */
    const searchDirectory = this.config.searchDirectory;
    let searchableStore = vectorStore.filter(chunk => 
      isPathWithinDirectory(chunk.file, searchDirectory)
    );
    let filteredCount = vectorStore.length - searchableStore.length;
    
    // === Optional file type filtering ===
    if (options.fileTypes && options.fileTypes.length > 0) {
      // Issue 4: Filter to only valid string elements to prevent crash on .startsWith()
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
   * Performs semantic search using embeddings
   * @param {string} query - The search query
   * @param {string} processedQuery - The preprocessed query for embedding
   * @param {array} indexMap - Array of {filteredIdx, originalIdx, chunk} mappings
   * @returns {Promise<{results: array, queryVector: Float32Array, queryNorm: number}>}
   */
  async _performSemanticSearch(query, processedQuery, indexMap) {
    // Generate query embedding with preprocessed query (using cache if available)
    let queryVector = null;
    let queryNorm = null;
    
    // Check query cache first (LRUCache returns undefined if not found)
    if (this.useQueryCache) {
      const cached = this.queryCache.get(processedQuery);
      if (cached !== undefined) {
        queryVector = cached.vector;
        queryNorm = cached.norm;
        log.debug(`Query cache hit: "${query.substring(0, 30)}${query.length > 30 ? '...' : ''}"`);        
      }
    }
    
    // Compute embedding if not cached
    if (!queryVector) {
      const result = await this.processor.embedSingle(processedQuery);
      queryVector = result.vector;
      queryNorm = result.norm;
      
      // Cache it for future queries (LRUCache handles eviction automatically)
      if (this.useQueryCache) {
        this.queryCache.set(processedQuery, { vector: queryVector, norm: queryNorm });
      }
    }

    // === Stage 1: Semantic Search (using pre-computed norms for 30% speedup) ===
    const results = indexMap.map(({ filteredIdx, originalIdx, chunk }) => {
      // Use pre-computed norms if available, fallback to regular cosine
      const score = chunk.norm 
        ? cosineSimilarityWithNorm(queryVector, chunk.vector, queryNorm, chunk.norm)
        : cosineSimilarity(queryVector, chunk.vector);
      return { index: originalIdx, filteredIdx, score, semanticScore: score };
    }).sort((a, b) => b.score - a.score).slice(0, DEFAULT_SEMANTIC_CANDIDATES);

    return { results, queryVector, queryNorm };
  }

  /**
   * Performs BM25 keyword search
   * @param {string} query - The search query
   * @param {Map} origToMapping - Map of original index to mapping object
   * @returns {{ results: array, bm25Results: array }}
   */
  _performBM25Search(query, origToMapping) {
    // === Stage 2: BM25 Keyword Search ===
    const bm25Results = this.bm25.search(query, 100);
    
    // === Fix #3: Filter BM25 using O(1) Map lookup ===
    const bm25Filtered = bm25Results
      .filter(r => origToMapping.has(r.index))  // O(1) instead of O(n)!
      .map(r => {
        const mapping = origToMapping.get(r.index);  // O(1) instead of O(n)!
        return { ...r, filteredIdx: mapping.filteredIdx, bm25Score: r.score };
      });

    return { results: bm25Filtered, bm25Results };
  }

  /**
   * Computes symbol boost for a chunk based on query term matches
   * @param {string[]} chunkSymbols - Array of symbol names in the chunk
   * @param {string[]} queryTerms - Array of query terms to match against
   * @returns {{ hasSymbolMatch: boolean, symbolBoost: number }}
   */
  _computeSymbolBoost(chunkSymbols, queryTerms) {
    if (!chunkSymbols.length || !queryTerms.length) {
      return { hasSymbolMatch: false, symbolBoost: 0 };
    }

    // Fast O(S × T) where S=symbols, T=queryTerms (typically <10 each)
    for (const symbol of chunkSymbols) {
      for (const term of queryTerms) {
        if (symbol.includes(term) || term.includes(symbol)) {
          return { hasSymbolMatch: true, symbolBoost: SYMBOL_MATCH_BOOST };
        }
      }
    }

    return { hasSymbolMatch: false, symbolBoost: 0 };
  }

  /**
   * Fuses semantic and BM25 results with intent-aware scoring
   * @param {array} semanticResults - Results from semantic search
   * @param {array} bm25Filtered - Filtered BM25 results
   * @param {array} bm25Results - Raw BM25 results for maxBM25 calculation
   * @param {object} adjustments - Intent adjustments including semanticWeight and exactMatchBoost
   * @param {object} context - Additional context {query, queryTerms, vectorStore, maxResults, intentResult}
   * @returns {array} Fused and scored chunks
   */
  _fuseAndRankResults(semanticResults, bm25Filtered, bm25Results, adjustments, context) {
    const { query, queryTerms, vectorStore, maxResults, intentResult } = context;
    
    // === Stage 3: Intent-Aware Score Fusion ===
    const semanticWeight = adjustments.semanticWeight;
    const fusedResults = weightedScoreFusion(semanticResults, bm25Filtered, semanticWeight);

    // === Fix #4: Pre-build score lookup Maps ===
    const semResultMap = new Map(semanticResults.map(r => [r.index, r]));
    const bm25ResultMap = new Map(bm25Filtered.map(r => [r.index, r]));

    // === Fix #6: Pre-build rank lookup Maps for O(1) rank access ===
    const semRankMap = new Map(semanticResults.map((r, i) => [r.index, i + 1]));
    const bm25RankMap = new Map(bm25Filtered.map((r, i) => [r.index, i + 1]));

    // === Fix #5: Pre-compute maxBM25 once ===
    const maxBM25 = bm25Results.length > 0 
      ? Math.max(...bm25Results.map(r => r.score)) 
      : 0.001;

    // === Fix #8: Pre-compute query lowercase (was repeated per chunk) ===
    const lowerQuery = query.toLowerCase();

    // Get chunks and apply additional scoring boosts
    const scoredChunks = fusedResults.slice(0, maxResults * 2).map(({ index, score: rrfScore }) => {
      const chunk = vectorStore[index];
      let score = rrfScore;
      
      // O(1) lookups instead of O(n) find()
      const semResult = semResultMap.get(index);
      const bm25Result = bm25ResultMap.get(index);
      
      const semanticScore = semResult?.semanticScore || 0;
      const bm25ScoreNorm = bm25Result ? (bm25Result.bm25Score / maxBM25) : 0;
      
      const lowerContent = chunk.content.toLowerCase();
      
      // Track match reasons for explanation
      const matchReasons = [];
      
      // Exact phrase match boost (adjusted by intent)
      let hasExactMatch = false;
      if (lowerContent.includes(lowerQuery)) {
        score += adjustments.exactMatchBoost * 0.05;
        hasExactMatch = true;
        matchReasons.push(`exact phrase "${query}"`);
      }
      
      // Symbol name matching boost (using pre-extracted symbols)
      const { hasSymbolMatch, symbolBoost } = this._computeSymbolBoost(
        chunk.symbols || [],
        queryTerms
      );
      if (hasSymbolMatch) {
        score += symbolBoost;
        matchReasons.push('symbol match');
      }
      
      // Build explanation (O(1) lookups via Maps)
      const semRank = semRankMap.get(index) || 0;
      const bm25Rank = bm25RankMap.get(index) || 0;
      
      return { 
        ...chunk, 
        score, 
        rrfScore,
        // Explanation data
        _explanation: {
          semanticScore: (semanticScore * 100).toFixed(1),
          semanticRank: semRank || 'N/A',
          bm25Rank: bm25Rank || 'N/A',
          bm25Score: (bm25ScoreNorm * 100).toFixed(1),
          hasExactMatch,
          hasSymbolMatch,
          matchReasons,
          intent: intentResult.intent
        }
      };
    });

    // Final sort
    scoredChunks.sort((a, b) => b.score - a.score);
    
    return scoredChunks;
  }

  /**
   * Removes overlapping chunks from the same file
   * @param {array} scoredChunks - Array of scored chunks
   * @param {number} maxResults - Maximum results to return
   * @returns {array} Deduplicated results
   */
  _deduplicateResults(scoredChunks, maxResults) {
    const deduped = [];
    const seenRanges = new Map(); // file -> array of [start, end] ranges
    
    for (const chunk of scoredChunks) {
      const fileRanges = seenRanges.get(chunk.file) || [];
      
      // Check if this chunk overlaps with any existing range
      const overlaps = fileRanges.some(([start, end]) => {
        return !(chunk.endLine < start || chunk.startLine > end);
      });
      
      if (!overlaps) {
        deduped.push(chunk);
        fileRanges.push([chunk.startLine, chunk.endLine]);
        seenRanges.set(chunk.file, fileRanges);
        
        if (deduped.length >= maxResults) break;
      }
    }
    
    return deduped;
  }

  /**
   * Reranks results using cross-encoder if enabled
   * @param {string} query - The search query
   * @param {array} results - Results to rerank
   * @param {number} maxResults - Maximum results to return
   * @returns {Promise<{results: array, usedCrossEncoder: boolean, rerankTimeMs: number}>}
   */
  async _rerankWithCrossEncoder(query, results, maxResults) {
    let finalResults = results;
    let usedCrossEncoder = false;
    let rerankTimeMs = 0;

    if (this.config.useCrossEncoder && results.length > 1) {
      try {
        const rerankStart = Date.now();
        finalResults = await rerankResults(query, results, maxResults);
        rerankTimeMs = Date.now() - rerankStart;
        usedCrossEncoder = true;
        log.debug(`Cross-encoder reranked ${results.length} results in ${rerankTimeMs}ms`);
      } catch (err) {
        log.warn(`Cross-encoder failed, using original ranking: ${err.message}`);
        finalResults = results;
      }
    }

    return { results: finalResults, usedCrossEncoder, rerankTimeMs };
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
      queryCacheSize: this.queryCache.size,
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
   * @returns {Promise<{results: Object[], message: string|null, diagnostics: Object|null}>} Search response containing:
   *   - `results`: Array of ranked code chunks with score, file path, line numbers, and content
   *   - `message`: Error or informational message (null on success)
   *   - `diagnostics`: Search performance metrics (timing, intent, cache stats)
   * 
   * @throws {AppError} When embedding generation fails or processor is unavailable
   * 
   * @example
   * // Basic semantic search
   * const { results } = await hybridSearch.search('authentication middleware', 5);
   * results.forEach(r => console.log(`${r.file}:${r.startLine} - ${r.score}`));
   * 
   * @example
   * // Search with file type filter
   * const { results, diagnostics } = await hybridSearch.search(
   *   'useEffect hook',
   *   10,
   *   { fileTypes: ['.tsx', '.jsx'] }
   * );
   * console.log(`Searched ${diagnostics.chunksSearched} chunks in ${diagnostics.searchTimeMs}ms`);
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

    // === Query Intent Detection ===
    const intentResult = detectQueryIntent(query);
    const { adjustments } = intentResult;

    // Preprocess query for better code search
    const processedQuery = preprocessQuery(query, this.config);
    
    // Also prepare query terms for keyword matching
    const queryTerms = splitCodeIdentifiers(query).split(/\s+/).filter(t => t.length > 2);

    // Create index mapping using O(1) lookup (Fix #1)
    const indexMap = searchableStore.map((chunk, filteredIdx) => {
      const originalIdx = chunkToIndex.get(chunk);  // O(1) instead of O(n)!
      return { filteredIdx, originalIdx, chunk };
    });

    // === Fix #2: Pre-build originalIdx → mapping Map ===
    const origToMapping = new Map();
    for (const m of indexMap) {
      origToMapping.set(m.originalIdx, m);
    }

    // Step 3 & 4: Run semantic and BM25 search in parallel for performance
    const [semanticSearch, bm25Search] = await Promise.all([
      this._performSemanticSearch(query, processedQuery, indexMap),
      Promise.resolve(this._performBM25Search(query, origToMapping))
    ]);
    const semanticResults = semanticSearch.results;
    const bm25Filtered = bm25Search.results;
    const bm25Results = bm25Search.bm25Results;
    
    // Step 5: Fusion ranking
    const scoredChunks = this._fuseAndRankResults(
      semanticResults, bm25Filtered, bm25Results, adjustments,
      { query, queryTerms, vectorStore, maxResults: max, intentResult }
    );
    
    // Step 6: Deduplication
    const dedupedResults = this._deduplicateResults(scoredChunks, max);
    
    // Step 7: Rerank with cross-encoder
    const rerankResult = await this._rerankWithCrossEncoder(query, dedupedResults, max);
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
    this.queryCache.clear();
    log.debug('Query cache cleared');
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
