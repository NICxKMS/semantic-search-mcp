import path from "path";
import { LRUCache } from "lru-cache";
import { cosineSimilarity, cosineSimilarityWithNorm } from "../utils/vector-math.js";
import { preprocessQuery, splitCodeIdentifiers, detectQueryIntent } from "./query-preprocessor.js";
import { BM25, weightedScoreFusion } from "./bm25.js";
import { searchLog as log } from "../utils/logger.js";
import { rerankResults, isCrossEncoderReady } from "./cross-encoder.js";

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
    
    // Now assign actual values
    this.processor = processor;  // EmbeddingProcessor instance
    this.cache = cache;
    this.config = config;
    this.bm25 = null;  // Lazy-initialized BM25 index
    this.lastVectorStoreSize = 0;  // Track for index rebuild
    
    // Query embedding cache with LRU eviction 
    this.queryCache = new LRUCache({
      max: config.queryCacheSize || 1000,        // Max entries
      maxSize: 19 * 1024 * 1024,                  // 5MB max size (each embedding ~1.5KB)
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
   * Build/rebuild BM25 index if needed
   */
  ensureBM25Index() {
    const vectorStore = this.cache.getVectorStore();
    
    // Rebuild if store size changed (new chunks added/removed)
    if (!this.bm25 || vectorStore.length !== this.lastVectorStoreSize) {
      this.bm25 = new BM25();
      const documents = vectorStore.map(chunk => chunk.content);
      this.bm25.index(documents);
      this.lastVectorStoreSize = vectorStore.length;
    }
  }

  async search(query, maxResults, options = {}) {
    const startTime = Date.now();
    
    // Issue 5 Fix: Maximum query length to prevent DoS attacks
    const MAX_QUERY_LENGTH = 10000;
    
    // Input validation
    if (!query || typeof query !== 'string' || !query.trim()) {
      return {
        results: [],
        message: "Please provide a search query.",
        diagnostics: null
      };
    }
    
    // Issue 5 Fix: Validate query length before processing
    if (query.length > MAX_QUERY_LENGTH) {
      return {
        results: [],
        message: `Query too long. Maximum length is ${MAX_QUERY_LENGTH} characters.`,
        diagnostics: null
      };
    }
    
    // Clamp maxResults to reasonable bounds
    const max = Math.min(Math.max(1, maxResults || this.config.maxResults || 10), 100);
    
    const vectorStore = this.cache.getVectorStore();
    
    if (vectorStore.length === 0) {
      return {
        results: [],
        message: "No code has been indexed yet. Please wait for initial indexing to complete.",
        diagnostics: null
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
     * Validates that relative paths don't start with '..' and aren't absolute.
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
        results: [],
        message: `No code found matching file types: ${options.fileTypes?.join(', ')}`,
        diagnostics: null
      };
    }

    // Ensure BM25 index is up to date
    this.ensureBM25Index();

    // === Query Intent Detection ===
    const intentResult = detectQueryIntent(query);
    const { adjustments } = intentResult;

    // Preprocess query for better code search
    const processedQuery = preprocessQuery(query, this.config);
    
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
    
    // Also prepare query terms for keyword matching
    const queryTerms = splitCodeIdentifiers(query).split(/\s+/).filter(t => t.length > 2);

    // === Fix #8: Pre-compute query lowercase (was repeated per chunk) ===
    const lowerQuery = query.toLowerCase();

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

    // === Stage 1: Semantic Search (using pre-computed norms for 30% speedup) ===
    const semanticResults = indexMap.map(({ filteredIdx, originalIdx, chunk }) => {
      // Use pre-computed norms if available, fallback to regular cosine
      const score = chunk.norm 
        ? cosineSimilarityWithNorm(queryVector, chunk.vector, queryNorm, chunk.norm)
        : cosineSimilarity(queryVector, chunk.vector);
      return { index: originalIdx, filteredIdx, score, semanticScore: score };
    }).sort((a, b) => b.score - a.score).slice(0, 100);

    // === Stage 2: BM25 Keyword Search ===
    const bm25Results = this.bm25.search(query, 100);
    
    // === Fix #3: Filter BM25 using O(1) Map lookup ===
    const bm25Filtered = bm25Results
      .filter(r => origToMapping.has(r.index))  // O(1) instead of O(n)!
      .map(r => {
        const mapping = origToMapping.get(r.index);  // O(1) instead of O(n)!
        return { ...r, filteredIdx: mapping.filteredIdx, bm25Score: r.score };
      });

    // === Stage 3: Intent-Aware Score Fusion ===
    // Use the detected query intent to weight semantic vs BM25 results
    // This makes exact identifier searches prioritize BM25, conceptual queries prioritize semantic
    const semanticWeight = adjustments.semanticWeight;
    
    // weightedScoreFusion expects semantic results first, BM25 second
    // semanticWeight is the weight for semantic (adjustments.semanticWeight from intent detection)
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
      let hasSymbolMatch = false;
      const chunkSymbols = chunk.symbols || [];  // Fallback for old cache entries
      
      // Fast O(S × T) where S=symbols, T=queryTerms (typically <10 each)
      for (const symbol of chunkSymbols) {
        for (const term of queryTerms) {
          if (symbol.includes(term) || term.includes(symbol)) {
            score += 0.02;
            hasSymbolMatch = true;
            if (!matchReasons.some(r => r.includes('symbol'))) {
              matchReasons.push(`symbol match`);
            }
            break;
          }
        }
        if (hasSymbolMatch) break;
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
    
    // === Stage 4: Deduplication ===
    // Remove overlapping chunks from same file (keep highest scoring)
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
    
    const results = deduped;

    // === Stage 5: Optional Cross-Encoder Reranking ===
    let finalResults = results;
    let usedCrossEncoder = false;
    let rerankTimeMs = 0;

    if (this.config.useCrossEncoder && results.length > 1) {
      try {
        const rerankStart = Date.now();
        finalResults = await rerankResults(query, results, max);
        rerankTimeMs = Date.now() - rerankStart;
        usedCrossEncoder = true;
        log.debug(`Cross-encoder reranked ${results.length} results in ${rerankTimeMs}ms`);
      } catch (err) {
        log.warn(`Cross-encoder failed, using original ranking: ${err.message}`);
        finalResults = results;
      }
    }

    const searchTime = Date.now() - startTime;

    return { 
      results: finalResults, 
      message: null,
      diagnostics: {
        query: query,
        processedQuery: processedQuery,
        intent: intentResult.intent,
        intentConfidence: intentResult.confidence,
        chunksSearched: searchableStore.length,
        chunksFiltered: filteredCount,
        searchTimeMs: searchTime,
        queryCacheSize: this.queryCache.size,
        usedCrossEncoder,
        rerankTimeMs,
        crossEncoderReady: isCrossEncoderReady()
      }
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
