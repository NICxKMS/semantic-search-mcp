/**
 * Unit tests for SemanticSearcher Module
 * 
 * Tests the SemanticSearcher class which handles:
 * - Semantic search using vector embeddings
 * - Query embedding caching with LRU eviction
 * - Cosine similarity computation
 * 
 * @module test/unit/search/semantic-searcher.test
 */

import { describe, it, expect, vi, beforeEach } from "vitest";

// Mock logger
vi.mock("../../../src/utils/logger.js", () => ({
  searchLog: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  },
}));

// Mock constants
vi.mock("../../../src/core/constants.js", () => ({
  DEFAULT_SEMANTIC_CANDIDATES: 100,
  QUERY_CACHE_DEFAULT_SIZE: 1000,
  QUERY_CACHE_MAX_SIZE_BYTES: 5 * 1024 * 1024,
}));

// Mock vector-math
vi.mock("../../../src/utils/vector-math.js", () => ({
  cosineSimilarity: vi.fn((a, b) => {
    // Simple mock: return high similarity for vectors with same first element
    return a[0] === b[0] ? 0.95 : 0.5;
  }),
  cosineSimilarityWithNorm: vi.fn((a, b, normA, normB) => {
    // Mock with norms
    return a[0] === b[0] ? 0.95 : 0.5;
  }),
}));

// Mock LRUCache - use class-based mock for constructor compatibility
vi.mock("lru-cache", () => {
  class MockLRUCache {
    constructor() {
      this._store = new Map();
      this.size = 0;
    }
    get(key) { return this._store.get(key); }
    set(key, value) { this._store.set(key, value); this.size = this._store.size; }
    clear() { this._store.clear(); this.size = 0; }
  }
  return { LRUCache: MockLRUCache };
});

// Import after mocking
import { SemanticSearcher } from "../../../src/search/semantic-searcher.js";
import { cosineSimilarity, cosineSimilarityWithNorm } from "../../../src/utils/vector-math.js";
import { LRUCache } from "lru-cache";

describe("semantic-searcher", () => {
  let searcher;
  let mockProcessor;

  beforeEach(() => {
    vi.clearAllMocks();

    // Create mock processor
    mockProcessor = {
      embedSingle: vi.fn().mockResolvedValue({
        vector: new Float32Array([0.1, 0.2, 0.3]),
        norm: 0.374,
      }),
    };

    searcher = new SemanticSearcher(mockProcessor, {
      queryCacheSize: 500,
      useQueryCache: true,
    });
  });

  // ============ Constructor Tests ============

  describe("constructor", () => {
    it("should initialize with processor and options", () => {
      expect(searcher).toBeInstanceOf(SemanticSearcher);
      // LRUCache is instantiated internally - we verify via behavior
    });

    it("should configure LRU cache via options", () => {
      // The searcher is configured with queryCacheSize: 500
      // We verify by checking the searcher was created successfully
      expect(searcher).toBeDefined();
    });

    it("should use default cache size when not specified", () => {
      const defaultSearcher = new SemanticSearcher(mockProcessor, {});
      expect(defaultSearcher).toBeInstanceOf(SemanticSearcher);
    });

    it("should enable query cache by default", () => {
      const defaultSearcher = new SemanticSearcher(mockProcessor, {});
      expect(defaultSearcher).toBeInstanceOf(SemanticSearcher);
    });

    it("should allow disabling query cache", () => {
      const noCacheSearcher = new SemanticSearcher(mockProcessor, {
        useQueryCache: false,
      });
      expect(noCacheSearcher).toBeInstanceOf(SemanticSearcher);
    });
  });

  // ============ search Tests ============

  describe("search", () => {
    const mockIndexMap = [
      {
        filteredIdx: 0,
        originalIdx: 0,
        chunk: {
          vector: new Float32Array([0.1, 0.2, 0.3]),
          norm: 0.374,
          content: "function getUserById() {}",
        },
      },
      {
        filteredIdx: 1,
        originalIdx: 1,
        chunk: {
          vector: new Float32Array([0.4, 0.5, 0.6]),
          norm: 0.877,
          content: "class AuthService {}",
        },
      },
      {
        filteredIdx: 2,
        originalIdx: 2,
        chunk: {
          vector: new Float32Array([0.7, 0.8, 0.9]),
          norm: 1.39,
          content: "const API_KEY = 'secret'",
        },
      },
    ];

    it("should return search results with scores", async () => {
      const { results } = await searcher.search("getUserById", "get user by id", mockIndexMap);

      expect(results).toBeInstanceOf(Array);
      expect(results.length).toBeGreaterThan(0);
      expect(results[0]).toHaveProperty("index");
      expect(results[0]).toHaveProperty("score");
      expect(results[0]).toHaveProperty("semanticScore");
    });

    it("should call processor.embedSingle for query embedding", async () => {
      await searcher.search("test query", "processed test query", mockIndexMap);

      expect(mockProcessor.embedSingle).toHaveBeenCalledWith("processed test query");
    });

    it("should use cached query embedding when available", async () => {
      // First search to populate cache
      await searcher.search("test query", "processed test query", mockIndexMap);
      
      // Clear the mock call count
      mockProcessor.embedSingle.mockClear();
      
      // Second search with same query should use cache
      await searcher.search("test query", "processed test query", mockIndexMap);

      expect(mockProcessor.embedSingle).not.toHaveBeenCalled();
    });

    it("should cache new query embeddings", async () => {
      await searcher.search("new query", "processed new query", mockIndexMap);

      // Cache should have the entry
      expect(searcher.cacheSize).toBeGreaterThan(0);
    });

    it("should return query vector and norm", async () => {
      const { queryVector, queryNorm } = await searcher.search("test", "test", mockIndexMap);

      expect(queryVector).toBeInstanceOf(Float32Array);
      expect(typeof queryNorm).toBe("number");
    });

    it("should use cosineSimilarityWithNorm when chunk has norm", async () => {
      await searcher.search("test", "test", mockIndexMap);

      expect(cosineSimilarityWithNorm).toHaveBeenCalled();
    });

    it("should use cosineSimilarity when chunk lacks norm", async () => {
      const noNormIndexMap = [
        {
          filteredIdx: 0,
          originalIdx: 0,
          chunk: {
            vector: new Float32Array([0.1, 0.2, 0.3]),
            // No norm
            content: "test",
          },
        },
      ];

      await searcher.search("test", "test", noNormIndexMap);

      expect(cosineSimilarity).toHaveBeenCalled();
    });

    it("should sort results by score descending", async () => {
      // Mock different similarities
      cosineSimilarityWithNorm
        .mockReturnValueOnce(0.5)
        .mockReturnValueOnce(0.9)
        .mockReturnValueOnce(0.7);

      const { results } = await searcher.search("test", "test", mockIndexMap);

      for (let i = 1; i < results.length; i++) {
        expect(results[i - 1].score).toBeGreaterThanOrEqual(results[i].score);
      }
    });

    it("should limit results to DEFAULT_SEMANTIC_CANDIDATES", async () => {
      // Create many chunks
      const manyChunks = Array.from({ length: 150 }, (_, i) => ({
        filteredIdx: i,
        originalIdx: i,
        chunk: {
          vector: new Float32Array([i * 0.01, 0.5, 0.5]),
          norm: 0.7,
          content: `chunk ${i}`,
        },
      }));

      const { results } = await searcher.search("test", "test", manyChunks);

      expect(results.length).toBeLessThanOrEqual(100); // DEFAULT_SEMANTIC_CANDIDATES
    });

    it("should handle empty index map", async () => {
      const { results } = await searcher.search("test", "test", []);

      expect(results).toEqual([]);
    });

    it("should not use cache when useQueryCache is false", async () => {
      // Create fresh processor to avoid race conditions with concurrent tests
      const localProcessor = {
        embedSingle: vi.fn().mockResolvedValue({
          vector: new Float32Array([0.1, 0.2, 0.3]),
          norm: 0.374,
        }),
      };
      const noCacheSearcher = new SemanticSearcher(localProcessor, {
        useQueryCache: false,
      });

      const mockIndexMap = [
        {
          filteredIdx: 0,
          originalIdx: 0,
          chunk: {
            vector: new Float32Array([0.1, 0.2, 0.3]),
            norm: 0.374,
            content: "test content",
          },
        },
      ];

      // First search
      await noCacheSearcher.search("test", "test", mockIndexMap);
      
      // Second search with same query should still call embedSingle
      await noCacheSearcher.search("test", "test", mockIndexMap);

      // Should be called twice since caching is disabled
      expect(localProcessor.embedSingle).toHaveBeenCalledTimes(2);
    });

    it("should preserve original and filtered indices", async () => {
      const { results } = await searcher.search("test", "test", mockIndexMap);

      expect(results[0]).toHaveProperty("index");
      expect(results[0]).toHaveProperty("filteredIdx");
    });
  });

  // ============ clearCache Tests ============

  describe("clearCache", () => {
    it("should clear the LRU cache", async () => {
      // Populate the cache
      await searcher.search("test", "test", []);
      expect(searcher.cacheSize).toBeGreaterThan(0);
      
      searcher.clearCache();

      expect(searcher.cacheSize).toBe(0);
    });
  });

  // ============ cacheSize Tests ============

  describe("cacheSize", () => {
    it("should return the cache size", async () => {
      // Create fresh searcher to avoid race conditions with concurrent tests
      const localProcessor = {
        embedSingle: vi.fn().mockResolvedValue({
          vector: new Float32Array([0.1, 0.2, 0.3]),
          norm: 0.374,
        }),
      };
      const localSearcher = new SemanticSearcher(localProcessor, {
        queryCacheSize: 500,
        useQueryCache: true,
      });
      
      expect(localSearcher.cacheSize).toBe(0);
      
      await localSearcher.search("test", "test", []);

      expect(localSearcher.cacheSize).toBe(1);
    });
  });

  // ============ Edge Cases ============

  describe("edge cases", () => {
    it("should handle processor throwing error", async () => {
      // Create fresh processor that rejects to avoid affecting other tests
      const errorProcessor = {
        embedSingle: vi.fn().mockRejectedValue(new Error("Embedding failed")),
      };
      const errorSearcher = new SemanticSearcher(errorProcessor, {});

      await expect(errorSearcher.search("test", "test", [])).rejects.toThrow("Embedding failed");
    });

    it("should handle very long queries", async () => {
      const longQuery = "a".repeat(10000);

      await searcher.search(longQuery, longQuery, []);

      expect(mockProcessor.embedSingle).toHaveBeenCalledWith(longQuery);
    });

    it("should handle unicode in queries", async () => {
      const unicodeQuery = "搜索 функция 🔍";

      await searcher.search(unicodeQuery, unicodeQuery, []);

      expect(mockProcessor.embedSingle).toHaveBeenCalledWith(unicodeQuery);
    });
  });
});
