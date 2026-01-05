import { describe, it, expect, vi, beforeEach } from 'vitest';
import { SemanticSearcher } from '../src/search/semantic-searcher.js';

// Mock dependencies
vi.mock('../src/utils/logger.js', () => ({
  searchLog: { debug: vi.fn() }
}));

vi.mock('../src/utils/vector-math.js', () => ({
  cosineSimilarity: vi.fn((a, b) => 0.85),
  cosineSimilarityWithNorm: vi.fn((a, b, normA, normB) => 0.9)
}));

describe('SemanticSearcher', () => {
  let mockProcessor;
  let searcher;

  beforeEach(() => {
    vi.clearAllMocks();
    mockProcessor = {
      embedSingle: vi.fn().mockResolvedValue({
        vector: new Float32Array([0.1, 0.2, 0.3]),
        norm: 0.374
      })
    };
    searcher = new SemanticSearcher(mockProcessor);
  });

  describe('search', () => {
    it('returns results with query vector for valid query', async () => {
      const indexMap = [
        { filteredIdx: 0, originalIdx: 0, chunk: { vector: new Float32Array([0.1, 0.2, 0.3]), norm: 0.374 } },
        { filteredIdx: 1, originalIdx: 1, chunk: { vector: new Float32Array([0.2, 0.3, 0.4]), norm: 0.538 } },
      ];

      const { results, queryVector, queryNorm } = await searcher.search('auth', 'authentication', indexMap);

      expect(results).toHaveLength(2);
      expect(queryVector).toBeInstanceOf(Float32Array);
      expect(queryNorm).toBeCloseTo(0.374);
      expect(mockProcessor.embedSingle).toHaveBeenCalledWith('authentication');
    });

    it('returns empty array for empty indexMap', async () => {
      const { results } = await searcher.search('query', 'processed query', []);
      expect(results).toEqual([]);
    });

    it('uses cached query embedding on repeated calls', async () => {
      const indexMap = [
        { filteredIdx: 0, originalIdx: 0, chunk: { vector: new Float32Array([0.1, 0.2, 0.3]), norm: 0.374 } },
      ];

      // First call - computes embedding
      await searcher.search('auth', 'authentication', indexMap);
      expect(mockProcessor.embedSingle).toHaveBeenCalledTimes(1);

      // Second call with same processedQuery - uses cache
      await searcher.search('auth', 'authentication', indexMap);
      expect(mockProcessor.embedSingle).toHaveBeenCalledTimes(1);
    });

    it('computes new embedding for different query', async () => {
      const indexMap = [
        { filteredIdx: 0, originalIdx: 0, chunk: { vector: new Float32Array([0.1, 0.2, 0.3]), norm: 0.374 } },
      ];

      await searcher.search('auth', 'authentication', indexMap);
      await searcher.search('login', 'login handler', indexMap);

      expect(mockProcessor.embedSingle).toHaveBeenCalledTimes(2);
    });

    it('sorts results by score descending', async () => {
      const { cosineSimilarityWithNorm } = await import('../src/utils/vector-math.js');
      cosineSimilarityWithNorm
        .mockReturnValueOnce(0.7)
        .mockReturnValueOnce(0.9)
        .mockReturnValueOnce(0.8);

      const indexMap = [
        { filteredIdx: 0, originalIdx: 0, chunk: { vector: new Float32Array([0.1, 0.2, 0.3]), norm: 0.374 } },
        { filteredIdx: 1, originalIdx: 1, chunk: { vector: new Float32Array([0.2, 0.3, 0.4]), norm: 0.538 } },
        { filteredIdx: 2, originalIdx: 2, chunk: { vector: new Float32Array([0.3, 0.4, 0.5]), norm: 0.707 } },
      ];

      const { results } = await searcher.search('query', 'query', indexMap);

      expect(results[0].score).toBeGreaterThanOrEqual(results[1].score);
    });

    it('falls back to cosineSimilarity when chunk has no norm', async () => {
      const { cosineSimilarity } = await import('../src/utils/vector-math.js');
      const indexMap = [
        { filteredIdx: 0, originalIdx: 0, chunk: { vector: new Float32Array([0.1, 0.2, 0.3]) } }, // no norm
      ];

      await searcher.search('query', 'query', indexMap);
      expect(cosineSimilarity).toHaveBeenCalled();
    });
  });

  describe('clearCache', () => {
    it('clears the query cache', async () => {
      const indexMap = [
        { filteredIdx: 0, originalIdx: 0, chunk: { vector: new Float32Array([0.1, 0.2, 0.3]), norm: 0.374 } },
      ];

      await searcher.search('auth', 'authentication', indexMap);
      expect(searcher.cacheSize).toBe(1);

      searcher.clearCache();
      expect(searcher.cacheSize).toBe(0);
    });
  });

  describe('cacheSize', () => {
    it('returns 0 for empty cache', () => {
      expect(searcher.cacheSize).toBe(0);
    });

    it('increments after search', async () => {
      const indexMap = [
        { filteredIdx: 0, originalIdx: 0, chunk: { vector: new Float32Array([0.1, 0.2, 0.3]), norm: 0.374 } },
      ];

      await searcher.search('auth', 'authentication', indexMap);
      expect(searcher.cacheSize).toBe(1);

      await searcher.search('login', 'login handler', indexMap);
      expect(searcher.cacheSize).toBe(2);
    });
  });

  describe('options', () => {
    it('disables cache when useQueryCache is false', async () => {
      const noCacheSearcher = new SemanticSearcher(mockProcessor, { useQueryCache: false });
      const indexMap = [
        { filteredIdx: 0, originalIdx: 0, chunk: { vector: new Float32Array([0.1, 0.2, 0.3]), norm: 0.374 } },
      ];

      await noCacheSearcher.search('auth', 'authentication', indexMap);
      await noCacheSearcher.search('auth', 'authentication', indexMap);

      // Should call embedSingle twice since caching is disabled
      expect(mockProcessor.embedSingle).toHaveBeenCalledTimes(2);
    });
  });
});
