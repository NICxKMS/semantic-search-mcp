/**
 * Semantic Searcher Module
 * 
 * Handles semantic search using vector embeddings with query caching.
 * Extracted from HybridSearch for single responsibility.
 * 
 * @module search/semantic-searcher
 */

import { LRUCache } from "lru-cache";
import { cosineSimilarity, cosineSimilarityWithNorm } from "../utils/vector-math.js";
import { searchLog as log } from "../utils/logger.js";
import {
  DEFAULT_SEMANTIC_CANDIDATES,
  QUERY_CACHE_DEFAULT_SIZE,
  QUERY_CACHE_MAX_SIZE_BYTES
} from "../core/constants.js";

/**
 * Handles semantic search using vector embeddings with query caching.
 * Computes query embeddings and finds similar chunks using cosine similarity.
 * 
 * @example
 * const searcher = new SemanticSearcher(processor, { queryCacheSize: 500 });
 * const { results, queryVector } = await searcher.search(
 *   'authentication',
 *   'authentication handler login',
 *   indexMap
 * );
 */
export class SemanticSearcher {
  #processor;
  #queryCache;
  #useQueryCache;

  /**
   * Creates a new SemanticSearcher instance.
   * 
   * @param {Object} processor - EmbeddingProcessor instance for computing embeddings
   * @param {Object} [options] - Configuration options
   * @param {number} [options.queryCacheSize] - Max cache entries (default: QUERY_CACHE_DEFAULT_SIZE)
   * @param {boolean} [options.useQueryCache=true] - Enable query embedding caching
   */
  constructor(processor, options = {}) {
    this.#processor = processor;
    this.#useQueryCache = options.useQueryCache !== false;
    
    // Query embedding cache with LRU eviction
    // Security: maxSize limits memory to prevent exhaustion (CWE-400)
    this.#queryCache = new LRUCache({
      max: options.queryCacheSize || QUERY_CACHE_DEFAULT_SIZE,
      maxSize: QUERY_CACHE_MAX_SIZE_BYTES,
      sizeCalculation: (value) => {
        return value.vector?.length * 4 || 100;
      },
      ttl: 1000 * 60 * 60, // 1 hour TTL
      allowStale: true,
      updateAgeOnGet: true
    });
  }

  /**
   * Performs semantic search using vector embeddings.
   * Uses cached query embeddings when available for performance.
   * 
   * @param {string} query - The raw search query (for logging/debugging)
   * @param {string} processedQuery - The preprocessed/expanded query for embedding
   * @param {Array<{filteredIdx: number, originalIdx: number, chunk: Object}>} indexMap - Index mappings with chunks
   * @returns {Promise<{results: Array, queryVector: Float32Array, queryNorm: number}>} Search results with query vector
   */
  async search(query, processedQuery, indexMap) {
    let queryVector = null;
    let queryNorm = null;
    
    // Check query cache first
    if (this.#useQueryCache) {
      const cached = this.#queryCache.get(processedQuery);
      if (cached !== undefined) {
        queryVector = cached.vector;
        queryNorm = cached.norm;
        log.debug(`Query cache hit: "${query.substring(0, 30)}${query.length > 30 ? '...' : ''}"`);
      }
    }
    
    // Compute embedding if not cached
    if (!queryVector) {
      const result = await this.#processor.embedSingle(processedQuery);
      queryVector = result.vector;
      queryNorm = result.norm;
      
      if (this.#useQueryCache) {
        this.#queryCache.set(processedQuery, { vector: queryVector, norm: queryNorm });
      }
    }

    // Semantic search with pre-computed norms for 30% speedup
    const results = indexMap.map(({ filteredIdx, originalIdx, chunk }) => {
      const score = chunk.norm
        ? cosineSimilarityWithNorm(queryVector, chunk.vector, queryNorm, chunk.norm)
        : cosineSimilarity(queryVector, chunk.vector);
      return { index: originalIdx, filteredIdx, score, semanticScore: score };
    }).sort((a, b) => b.score - a.score).slice(0, DEFAULT_SEMANTIC_CANDIDATES);

    return { results, queryVector, queryNorm };
  }

  /**
   * Clears the query embedding cache.
   * Call this when memory pressure is high or cache needs invalidation.
   */
  clearCache() {
    this.#queryCache.clear();
    log.debug('Query cache cleared');
  }

  /**
   * Gets the current number of cached query embeddings.
   * @returns {number} Number of entries in the cache
   */
  get cacheSize() {
    return this.#queryCache.size;
  }
}
