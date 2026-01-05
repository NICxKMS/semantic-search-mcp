/**
 * Result Fuser Module
 * 
 * Handles fusion of semantic and BM25 search results with intent-aware scoring,
 * deduplication, and optional cross-encoder reranking.
 * 
 * @module search/result-fuser
 */

import { weightedScoreFusion } from "./bm25.js";
import { rerankResults, isCrossEncoderReady } from "./cross-encoder.js";
import { SYMBOL_MATCH_BOOST } from "../core/constants.js";
import { searchLog as log } from "../utils/logger.js";

/**
 * Handles fusion of semantic and BM25 search results.
 * Applies intent-aware scoring, symbol boosting, deduplication,
 * and optional cross-encoder reranking.
 * 
 * @example
 * const fuser = new ResultFuser({ useCrossEncoder: true });
 * const fused = fuser.fuse(semanticResults, bm25Results, rawBm25, adjustments, context);
 * const deduped = fuser.deduplicate(fused, 10);
 * const { results } = await fuser.rerank(query, deduped, 10);
 */
export class ResultFuser {
  #useCrossEncoder;

  /**
   * Creates a new ResultFuser instance.
   * 
   * @param {Object} [options] - Configuration options
   * @param {boolean} [options.useCrossEncoder=false] - Enable cross-encoder reranking
   */
  constructor(options = {}) {
    this.#useCrossEncoder = options.useCrossEncoder || false;
  }

  /**
   * Computes symbol boost for a chunk based on query term matches.
   * Boosts score when chunk contains symbols matching query terms.
   * 
   * @param {string[]} chunkSymbols - Array of symbol names extracted from the chunk
   * @param {string[]} queryTerms - Array of normalized query terms to match
   * @returns {{ hasSymbolMatch: boolean, symbolBoost: number }} Match result with boost value
   */
  computeSymbolBoost(chunkSymbols, queryTerms) {
    if (!chunkSymbols?.length || !queryTerms?.length) {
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
   * Fuses semantic and BM25 results with intent-aware scoring.
   * Applies RRF (Reciprocal Rank Fusion), exact match boosts, and symbol boosts.
   * 
   * @param {Array<{index: number, score: number, semanticScore: number}>} semanticResults - Results from semantic search
   * @param {Array<{index: number, score: number, bm25Score: number}>} bm25Filtered - Filtered BM25 results
   * @param {Array<{score: number}>} bm25Results - Raw BM25 results for maxBM25 normalization
   * @param {Object} adjustments - Intent-based weight adjustments
   * @param {number} adjustments.semanticWeight - Weight for semantic vs BM25 (0-1)
   * @param {number} adjustments.exactMatchBoost - Boost multiplier for exact matches
   * @param {Object} context - Additional context for scoring
   * @param {string} context.query - Original search query
   * @param {string[]} context.queryTerms - Normalized query terms for symbol matching
   * @param {Array} context.vectorStore - Full vector store with chunk data
   * @param {number} context.maxResults - Maximum results to return
   * @param {Object} context.intentResult - Intent detection result with intent type
   * @returns {Array} Fused and scored chunks with _explanation metadata
   */
  fuse(semanticResults, bm25Filtered, bm25Results, adjustments, context) {
    const { query, queryTerms, vectorStore, maxResults, intentResult } = context;
    
    // Intent-Aware Score Fusion
    const semanticWeight = adjustments.semanticWeight;
    const fusedResults = weightedScoreFusion(semanticResults, bm25Filtered, semanticWeight);

    // Performance Note: These 4 Maps are intentionally created per-call.
    // They enable O(1) lookups in the hot loop below, which is more important
    // than avoiding Map allocation. The arrays are typically small (<100 items),
    // so the allocation cost is negligible compared to O(n) find() calls.
    // Pre-build score lookup Maps for O(1) access
    const semResultMap = new Map(semanticResults.map(r => [r.index, r]));
    const bm25ResultMap = new Map(bm25Filtered.map(r => [r.index, r]));

    // Pre-build rank lookup Maps
    const semRankMap = new Map(semanticResults.map((r, i) => [r.index, i + 1]));
    const bm25RankMap = new Map(bm25Filtered.map((r, i) => [r.index, i + 1]));

    // Pre-compute maxBM25 once
    const maxBM25 = bm25Results.length > 0
      ? Math.max(...bm25Results.map(r => r.score))
      : 0.001;

    // Pre-compute query lowercase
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
      
      // Symbol name matching boost
      const { hasSymbolMatch, symbolBoost } = this.computeSymbolBoost(
        chunk.symbols || [],
        queryTerms
      );
      if (hasSymbolMatch) {
        score += symbolBoost;
        matchReasons.push('symbol match');
      }
      
      // Build explanation
      const semRank = semRankMap.get(index) || 0;
      const bm25Rank = bm25RankMap.get(index) || 0;
      
      return {
        ...chunk,
        score,
        rrfScore,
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
   * Removes overlapping chunks from the same file.
   * Keeps higher-scored chunks when line ranges overlap.
   * 
   * @param {Array<{file: string, startLine: number, endLine: number, score: number}>} scoredChunks - Sorted chunks by score
   * @param {number} maxResults - Maximum results to return after deduplication
   * @returns {Array} Deduplicated results (at most maxResults)
   */
  deduplicate(scoredChunks, maxResults) {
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
   * Reranks results using cross-encoder if enabled.
   * Falls back to original ranking if cross-encoder fails.
   * 
   * @param {string} query - The search query for reranking
   * @param {Array} results - Pre-filtered results to rerank
   * @param {number} maxResults - Maximum results to return
   * @returns {Promise<{results: Array, usedCrossEncoder: boolean, rerankTimeMs: number}>} Reranked results with timing
   */
  async rerank(query, results, maxResults) {
    let finalResults = results;
    let usedCrossEncoder = false;
    let rerankTimeMs = 0;

    if (this.#useCrossEncoder && results.length > 1) {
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
   * Checks if the cross-encoder model is loaded and ready.
   * @returns {boolean} True if cross-encoder can be used for reranking
   */
  isCrossEncoderReady() {
    return isCrossEncoderReady();
  }
}
