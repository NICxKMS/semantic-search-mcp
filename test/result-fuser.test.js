import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ResultFuser } from '../src/search/result-fuser.js';

// Mock dependencies
vi.mock('../src/search/bm25.js', () => ({
  weightedScoreFusion: vi.fn((semantic, bm25, weight) => {
    // Simple mock: combine both arrays, sort by score
    const combined = new Map();
    for (const r of semantic) {
      combined.set(r.index, { index: r.index, score: r.score * weight });
    }
    for (const r of bm25) {
      const existing = combined.get(r.index);
      if (existing) {
        existing.score += r.score * (1 - weight);
      } else {
        combined.set(r.index, { index: r.index, score: r.score * (1 - weight) });
      }
    }
    return Array.from(combined.values()).sort((a, b) => b.score - a.score);
  })
}));

vi.mock('../src/search/cross-encoder.js', () => ({
  rerankResults: vi.fn(async (query, results, maxResults) => {
    return results.slice(0, maxResults);
  }),
  isCrossEncoderReady: vi.fn(() => true)
}));

vi.mock('../src/utils/logger.js', () => ({
  searchLog: { debug: vi.fn(), warn: vi.fn() }
}));

describe('ResultFuser', () => {
  let fuser;

  beforeEach(() => {
    vi.clearAllMocks();
    fuser = new ResultFuser();
  });

  describe('computeSymbolBoost', () => {
    it('returns no boost when chunkSymbols is empty', () => {
      const result = fuser.computeSymbolBoost([], ['auth', 'login']);
      expect(result).toEqual({ hasSymbolMatch: false, symbolBoost: 0 });
    });

    it('returns no boost when queryTerms is empty', () => {
      const result = fuser.computeSymbolBoost(['authenticate'], []);
      expect(result).toEqual({ hasSymbolMatch: false, symbolBoost: 0 });
    });

    it('returns no boost when inputs are null/undefined', () => {
      expect(fuser.computeSymbolBoost(null, ['auth'])).toEqual({ hasSymbolMatch: false, symbolBoost: 0 });
      expect(fuser.computeSymbolBoost(['auth'], null)).toEqual({ hasSymbolMatch: false, symbolBoost: 0 });
    });

    it('returns boost when symbol includes query term', () => {
      const result = fuser.computeSymbolBoost(['authenticate'], ['auth']);
      expect(result.hasSymbolMatch).toBe(true);
      expect(result.symbolBoost).toBeGreaterThan(0);
    });

    it('returns boost when query term includes symbol', () => {
      const result = fuser.computeSymbolBoost(['auth'], ['authenticate']);
      expect(result.hasSymbolMatch).toBe(true);
      expect(result.symbolBoost).toBeGreaterThan(0);
    });

    it('returns no boost when no matches exist', () => {
      const result = fuser.computeSymbolBoost(['foo', 'bar'], ['baz', 'qux']);
      expect(result).toEqual({ hasSymbolMatch: false, symbolBoost: 0 });
    });
  });

  describe('deduplicate', () => {
    it('removes overlapping chunks from the same file', () => {
      const chunks = [
        { file: 'a.js', startLine: 1, endLine: 10, score: 0.9 },
        { file: 'a.js', startLine: 5, endLine: 15, score: 0.8 }, // overlaps
        { file: 'b.js', startLine: 1, endLine: 10, score: 0.7 },
      ];
      const result = fuser.deduplicate(chunks, 10);
      expect(result).toHaveLength(2);
      expect(result[0].file).toBe('a.js');
      expect(result[1].file).toBe('b.js');
    });

    it('keeps non-overlapping chunks from the same file', () => {
      const chunks = [
        { file: 'a.js', startLine: 1, endLine: 10, score: 0.9 },
        { file: 'a.js', startLine: 20, endLine: 30, score: 0.8 },
      ];
      const result = fuser.deduplicate(chunks, 10);
      expect(result).toHaveLength(2);
    });

    it('respects maxResults limit', () => {
      const chunks = [
        { file: 'a.js', startLine: 1, endLine: 10, score: 0.9 },
        { file: 'b.js', startLine: 1, endLine: 10, score: 0.8 },
        { file: 'c.js', startLine: 1, endLine: 10, score: 0.7 },
      ];
      const result = fuser.deduplicate(chunks, 2);
      expect(result).toHaveLength(2);
    });

    it('handles empty input', () => {
      const result = fuser.deduplicate([], 10);
      expect(result).toEqual([]);
    });

    it('returns single result when only one chunk exists', () => {
      const chunks = [{ file: 'a.js', startLine: 1, endLine: 10, score: 0.9 }];
      const result = fuser.deduplicate(chunks, 10);
      expect(result).toHaveLength(1);
    });
  });

  describe('fuse', () => {
    it('fuses semantic and BM25 results', () => {
      const vectorStore = [
        { content: 'function auth() {}', file: 'auth.js', symbols: [] },
        { content: 'function login() {}', file: 'login.js', symbols: [] },
      ];
      const semanticResults = [
        { index: 0, score: 0.9, semanticScore: 0.9 },
      ];
      const bm25Filtered = [
        { index: 1, score: 0.8, bm25Score: 0.8 },
      ];
      const bm25Results = [{ score: 0.8 }];
      const adjustments = { semanticWeight: 0.5, exactMatchBoost: 1.0 };
      const context = {
        query: 'auth',
        queryTerms: ['auth'],
        vectorStore,
        maxResults: 10,
        intentResult: { intent: 'code' },
      };

      const result = fuser.fuse(semanticResults, bm25Filtered, bm25Results, adjustments, context);
      expect(result.length).toBeGreaterThan(0);
      expect(result[0]).toHaveProperty('score');
      expect(result[0]).toHaveProperty('_explanation');
    });

    it('applies exact match boost', () => {
      const vectorStore = [
        { content: 'function auth handler code', file: 'auth.js', symbols: [] },
      ];
      const semanticResults = [{ index: 0, score: 0.5, semanticScore: 0.5 }];
      const adjustments = { semanticWeight: 0.5, exactMatchBoost: 2.0 };
      const context = {
        query: 'auth handler',
        queryTerms: ['auth'],
        vectorStore,
        maxResults: 10,
        intentResult: { intent: 'code' },
      };

      const result = fuser.fuse(semanticResults, [], [{ score: 0.1 }], adjustments, context);
      expect(result[0]._explanation.hasExactMatch).toBe(true);
    });
  });

  describe('rerank', () => {
    it('returns results without reranking when cross-encoder disabled', async () => {
      const fuserNoRerank = new ResultFuser({ useCrossEncoder: false });
      const results = [{ content: 'a', score: 0.9 }, { content: 'b', score: 0.8 }];
      const { results: reranked, usedCrossEncoder } = await fuserNoRerank.rerank('query', results, 10);
      expect(usedCrossEncoder).toBe(false);
      expect(reranked).toEqual(results);
    });

    it('reranks when cross-encoder enabled and multiple results', async () => {
      const fuserWithRerank = new ResultFuser({ useCrossEncoder: true });
      const results = [{ content: 'a', score: 0.9 }, { content: 'b', score: 0.8 }];
      const { usedCrossEncoder } = await fuserWithRerank.rerank('query', results, 10);
      expect(usedCrossEncoder).toBe(true);
    });

    it('skips rerank for single result', async () => {
      const fuserWithRerank = new ResultFuser({ useCrossEncoder: true });
      const results = [{ content: 'a', score: 0.9 }];
      const { usedCrossEncoder } = await fuserWithRerank.rerank('query', results, 10);
      expect(usedCrossEncoder).toBe(false);
    });
  });
});
