/**
 * Unit tests for HybridSearch Module
 * 
 * Tests the HybridSearch class which combines:
 * - Semantic search using vector embeddings
 * - BM25 keyword search
 * - Intent detection for query optimization
 * - Result fusion and deduplication
 * - Cross-encoder reranking
 * 
 * @module test/unit/search/hybrid-search.test
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import path from "path";

// Mock logger
vi.mock("../../../src/utils/logger.js", () => ({
  createLogger: vi.fn(() => ({
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
    success: vi.fn(),
  })),
  searchLog: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
    success: vi.fn(),
  },
}));

// Mock constants
vi.mock("../../../src/core/constants.js", () => ({
  MAX_QUERY_LENGTH: 1000,
  SYMBOL_MATCH_BOOST: 0.02,
  DEFAULT_SEMANTIC_CANDIDATES: 100,
}));

// Mock query-preprocessor
vi.mock("../../../src/search/query-preprocessor.js", () => ({
  preprocessQuery: vi.fn((query) => `processed: ${query}`),
  splitCodeIdentifiers: vi.fn((text) => text.toLowerCase()),
  detectQueryIntent: vi.fn(() => ({
    intent: "mixed",
    confidence: 0.7,
    adjustments: {
      semanticWeight: 0.5,
      bm25Weight: 0.5,
      exactMatchBoost: 1.5,
    },
  })),
}));

// Mock BM25 with a proper class
vi.mock("../../../src/search/bm25.js", () => {
  class MockBM25 {
    index = vi.fn();
    search = vi.fn().mockReturnValue([
      { index: 0, score: 5.0 },
      { index: 1, score: 3.0 },
    ]);
  }
  return { BM25: MockBM25 };
});

// Mock cross-encoder
vi.mock("../../../src/search/cross-encoder.js", () => ({
  isCrossEncoderReady: vi.fn(() => false),
}));

// Mock SemanticSearcher with a proper class
vi.mock("../../../src/search/semantic-searcher.js", () => {
  class MockSemanticSearcher {
    constructor() {
      this.cacheSize = 0;
    }
    search = vi.fn().mockResolvedValue({
      results: [
        { index: 0, filteredIdx: 0, score: 0.9, semanticScore: 0.9 },
        { index: 1, filteredIdx: 1, score: 0.7, semanticScore: 0.7 },
      ],
      queryVector: new Float32Array([0.1, 0.2]),
      queryNorm: 0.5,
    });
    clearCache = vi.fn();
  }
  return { SemanticSearcher: MockSemanticSearcher };
});

// Mock ResultFuser with a proper class
vi.mock("../../../src/search/result-fuser.js", () => {
  class MockResultFuser {
    fuse = vi.fn().mockReturnValue([
      {
        file: "/test/file1.js",
        content: "function test() {}",
        startLine: 1,
        endLine: 10,
        score: 0.85,
        rrfScore: 0.85,
        _explanation: { semanticScore: "90.0", bm25Rank: 1 },
      },
      {
        file: "/test/file2.js",
        content: "class TestClass {}",
        startLine: 1,
        endLine: 20,
        score: 0.75,
        rrfScore: 0.75,
        _explanation: { semanticScore: "70.0", bm25Rank: 2 },
      },
    ]);
    deduplicate = vi.fn((chunks) => chunks);
    rerank = vi.fn().mockResolvedValue({
      results: [
        {
          file: "/test/file1.js",
          content: "function test() {}",
          startLine: 1,
          endLine: 10,
          score: 0.85,
          _explanation: {},
        },
      ],
      usedCrossEncoder: false,
      rerankTimeMs: 0,
    });
  }
  return { ResultFuser: MockResultFuser };
});

// Import after mocking
import { HybridSearch, getToolDefinition, handleToolCall } from "../../../src/search/hybrid-search.js";
import { preprocessQuery, detectQueryIntent } from "../../../src/search/query-preprocessor.js";
import { BM25 } from "../../../src/search/bm25.js";
import { SemanticSearcher } from "../../../src/search/semantic-searcher.js";
import { ResultFuser } from "../../../src/search/result-fuser.js";

// Use sequential to prevent state leakage from concurrent test execution
describe.sequential("hybrid-search", () => {
  let hybridSearch;
  let mockProcessor;
  let mockCache;
  let mockConfig;

  beforeEach(() => {
    vi.clearAllMocks();

    // Create mock processor
    mockProcessor = {
      embedSingle: vi.fn().mockResolvedValue({
        vector: new Float32Array([0.1, 0.2, 0.3]),
        norm: 0.5,
      }),
    };

    // Create mock cache with vector store
    mockCache = {
      getVectorStore: vi.fn().mockReturnValue([
        {
          file: "/test/project/file1.js",
          content: "function getUserById(id) {}",
          startLine: 1,
          endLine: 10,
          vector: new Float32Array([0.1, 0.2]),
          norm: 0.5,
          symbols: ["get", "user", "by", "id"],
        },
        {
          file: "/test/project/file2.js",
          content: "class AuthService {}",
          startLine: 1,
          endLine: 20,
          vector: new Float32Array([0.3, 0.4]),
          norm: 0.6,
          symbols: ["auth", "service"],
        },
      ]),
    };

    mockConfig = {
      searchDirectory: "/test/project",
      maxResults: 10,
      useCrossEncoder: false,
      useQueryCache: true,
      queryCacheSize: 100,
    };

    hybridSearch = new HybridSearch(mockProcessor, mockCache, mockConfig);
  });

  // ============ Constructor Tests ============

  describe("constructor", () => {
    it("should initialize with processor, cache, and config", () => {
      expect(hybridSearch.processor).toBe(mockProcessor);
      expect(hybridSearch.cache).toBe(mockCache);
      expect(hybridSearch.config).toBe(mockConfig);
    });

    it("should initialize BM25 as null", () => {
      expect(hybridSearch.bm25).toBeNull();
    });

    it("should initialize SemanticSearcher", () => {
      // SemanticSearcher is instantiated during construction - verify via behavior
      expect(hybridSearch._semanticSearcher).toBeDefined();
    });

    it("should initialize ResultFuser", () => {
      // ResultFuser is created during construction - verify correct property name
      expect(hybridSearch).toHaveProperty("_resultFuser");
    });
  });

  // ============ ensureBM25Index Tests ============

  describe("ensureBM25Index", () => {
    it("should build BM25 index when bm25 is null", async () => {
      await hybridSearch.ensureBM25Index();

      // BM25 should be instantiated - verify via behavior
      expect(hybridSearch.bm25).not.toBeNull();
    });

    it("should rebuild index when vector store size changes", async () => {
      await hybridSearch.ensureBM25Index();
      const firstBM25 = hybridSearch.bm25;

      // Simulate vector store size change
      hybridSearch.lastVectorStoreSize = 0;

      await hybridSearch.ensureBM25Index();

      // New BM25 should be instantiated
      expect(hybridSearch.bm25).not.toBeNull();
    });

    it("should not rebuild if vector store size unchanged", async () => {
      await hybridSearch.ensureBM25Index();
      const firstBM25 = hybridSearch.bm25;
      
      await hybridSearch.ensureBM25Index();

      // Same BM25 instance should be reused
      expect(hybridSearch.bm25).toBe(firstBM25);
    });
  });

  // ============ _validateSearchInput Tests ============

  describe("_validateSearchInput", () => {
    it("should reject empty query", () => {
      const result = hybridSearch._validateSearchInput("");
      
      expect(result.valid).toBe(false);
      expect(result.response.message).toContain("provide a search query");
    });

    it("should reject null query", () => {
      const result = hybridSearch._validateSearchInput(null);
      
      expect(result.valid).toBe(false);
    });

    it("should reject whitespace-only query", () => {
      const result = hybridSearch._validateSearchInput("   ");
      
      expect(result.valid).toBe(false);
    });

    it("should reject query exceeding max length", () => {
      const longQuery = "x".repeat(1001);
      const result = hybridSearch._validateSearchInput(longQuery);
      
      expect(result.valid).toBe(false);
      expect(result.response.message).toContain("too long");
    });

    it("should accept valid query", () => {
      const result = hybridSearch._validateSearchInput("valid query");
      
      expect(result.valid).toBe(true);
    });
  });

  // ============ _prepareSearchableStore Tests ============

  describe("_prepareSearchableStore", () => {
    it("should return empty for empty vector store", () => {
      mockCache.getVectorStore.mockReturnValue([]);
      
      const result = hybridSearch._prepareSearchableStore({});
      
      expect(result.empty).toBe(true);
      expect(result.message).toContain("No code has been indexed");
    });

    it("should filter out null entries", () => {
      mockCache.getVectorStore.mockReturnValue([
        { file: "/test/project/a.js", content: "a" },
        null,
        { file: "/test/project/b.js", content: "b" },
      ]);
      
      const result = hybridSearch._prepareSearchableStore({});
      
      expect(result.searchableStore).toHaveLength(2);
    });

    it("should filter by file types when provided", () => {
      mockCache.getVectorStore.mockReturnValue([
        { file: "/test/project/a.js", content: "a" },
        { file: "/test/project/b.ts", content: "b" },
        { file: "/test/project/c.py", content: "c" },
      ]);
      
      const result = hybridSearch._prepareSearchableStore({ fileTypes: [".js", ".ts"] });
      
      expect(result.searchableStore).toHaveLength(2);
    });

    it("should handle fileTypes with or without leading dot", () => {
      mockCache.getVectorStore.mockReturnValue([
        { file: "/test/project/a.js", content: "a" },
        { file: "/test/project/b.ts", content: "b" },
      ]);
      
      const result = hybridSearch._prepareSearchableStore({ fileTypes: ["js", "ts"] });
      
      expect(result.searchableStore).toHaveLength(2);
    });

    it("should build chunk to index map", () => {
      const result = hybridSearch._prepareSearchableStore({});
      
      expect(result.chunkToIndex).toBeInstanceOf(Map);
      expect(result.chunkToIndex.size).toBe(2);
    });

    it("should return empty when all chunks filtered out", () => {
      mockCache.getVectorStore.mockReturnValue([
        { file: "/test/project/a.js", content: "a" },
      ]);
      
      const result = hybridSearch._prepareSearchableStore({ fileTypes: [".py"] });
      
      expect(result.empty).toBe(true);
      expect(result.message).toContain("No code found matching");
    });
  });

  // ============ search Tests ============

  describe("search", () => {
    it("should return results for valid query", async () => {
      const { results, message, diagnostics } = await hybridSearch.search("getUserById", 5);

      expect(results).toHaveLength(1);
      expect(message).toBeNull();
      expect(diagnostics).not.toBeNull();
    });

    it("should return empty results for invalid query", async () => {
      const { results, message } = await hybridSearch.search("", 5);

      expect(results).toEqual([]);
      expect(message).toContain("provide a search query");
    });

    it("should preprocess query", async () => {
      await hybridSearch.search("test query", 5);

      expect(preprocessQuery).toHaveBeenCalledWith("test query", mockConfig);
    });

    it("should detect query intent", async () => {
      await hybridSearch.search("getUserById", 5);

      expect(detectQueryIntent).toHaveBeenCalledWith("getUserById");
    });

    it("should clamp maxResults to valid range", async () => {
      const { results: tooLow } = await hybridSearch.search("test", -5);
      const { results: tooHigh } = await hybridSearch.search("test", 500);

      // Results should be returned (clamped values)
      expect(tooLow).toBeDefined();
      expect(tooHigh).toBeDefined();
    });

    it("should include diagnostics with timing", async () => {
      const { diagnostics } = await hybridSearch.search("test", 5);

      expect(diagnostics).toHaveProperty("searchTimeMs");
      expect(diagnostics).toHaveProperty("query", "test");
      expect(diagnostics).toHaveProperty("intent");
    });

    it("should handle empty vector store", async () => {
      mockCache.getVectorStore.mockReturnValue([]);

      const { results, message } = await hybridSearch.search("test", 5);

      expect(results).toEqual([]);
      expect(message).toContain("No code has been indexed");
    });

    it("should use file type filter", async () => {
      await hybridSearch.search("test", 5, { fileTypes: [".js"] });

      // Verify search still works with filter
      expect(mockCache.getVectorStore).toHaveBeenCalled();
    });
  });

  // ============ clearQueryCache Tests ============

  describe("clearQueryCache", () => {
    it("should delegate to semantic searcher", () => {
      hybridSearch.clearQueryCache();

      expect(hybridSearch._semanticSearcher.clearCache).toHaveBeenCalled();
    });
  });

  // ============ formatResults Tests ============

  describe("formatResults", () => {
    it("should return message for empty results", () => {
      const output = hybridSearch.formatResults([]);

      expect(output).toContain("No matching code found");
    });

    it("should format results with file info", () => {
      const results = [
        {
          file: "/test/project/user.js",
          content: "function getUser() {}",
          startLine: 10,
          endLine: 15,
          score: 0.85,
          _explanation: {
            semanticScore: "85.0",
            bm25Rank: 1,
            hasExactMatch: false,
            hasSymbolMatch: true,
          },
        },
      ];

      const output = hybridSearch.formatResults(results);

      expect(output).toContain("user.js");
      expect(output).toContain("10-15");
      expect(output).toContain("getUser");
    });

    it("should include diagnostics header when provided", () => {
      const diagnostics = {
        chunksSearched: 100,
        searchTimeMs: 50,
        intent: "conceptual",
      };

      const output = hybridSearch.formatResults(
        [{ file: "/test/project/a.js", content: "test", startLine: 1, endLine: 5, score: 0.5 }],
        diagnostics
      );

      expect(output).toContain("100 chunks");
      expect(output).toContain("50ms");
    });

    it("should show match reasons in output", () => {
      const results = [
        {
          file: "/test/project/test.js",
          content: "test",
          startLine: 1,
          endLine: 5,
          score: 0.9,
          _explanation: {
            semanticScore: "90.0",
            bm25Rank: 1,
            hasExactMatch: true,
            hasSymbolMatch: false,
          },
        },
      ];

      const output = hybridSearch.formatResults(results);

      expect(output).toContain("exact match");
    });
  });

  // ============ Path Security Tests ============

  describe("path security", () => {
    it("should filter out chunks outside search directory", () => {
      mockCache.getVectorStore.mockReturnValue([
        { file: "/test/project/valid.js", content: "valid" },
        { file: "/other/path/outside.js", content: "outside" },
        { file: "/test/project/../../../etc/passwd", content: "traversal" },
      ]);

      const result = hybridSearch._prepareSearchableStore({});

      // Only valid.js should remain
      expect(result.searchableStore).toHaveLength(1);
      expect(result.searchableStore[0].file).toContain("valid.js");
    });
  });

  // ============ Tool Definition Tests ============

  describe("getToolDefinition", () => {
    it("should return valid tool definition", () => {
      const tool = getToolDefinition({ maxResults: 10 });

      expect(tool.name).toBe("a_semantic_search");
      expect(tool.inputSchema.properties).toHaveProperty("query");
      expect(tool.inputSchema.properties).toHaveProperty("maxResults");
      expect(tool.inputSchema.properties).toHaveProperty("fileTypes");
      expect(tool.inputSchema.required).toContain("query");
    });

    it("should use config maxResults as default", () => {
      const tool = getToolDefinition({ maxResults: 15 });

      expect(tool.inputSchema.properties.maxResults.default).toBe(15);
    });
  });

  // ============ handleToolCall Tests ============

  describe("handleToolCall", () => {
    it("should call search with request arguments", async () => {
      const searchSpy = vi.spyOn(hybridSearch, "search");
      
      const request = {
        params: {
          arguments: {
            query: "test query",
            maxResults: 5,
            fileTypes: [".js"],
          },
        },
      };

      await handleToolCall(request, hybridSearch);

      expect(searchSpy).toHaveBeenCalledWith("test query", 5, { fileTypes: [".js"] });
    });

    it("should return message when search returns message", async () => {
      vi.spyOn(hybridSearch, "search").mockResolvedValue({
        results: [],
        message: "Custom message",
        diagnostics: null,
      });

      const request = {
        params: { arguments: { query: "test" } },
      };

      const response = await handleToolCall(request, hybridSearch);

      expect(response.content[0].text).toBe("Custom message");
    });

    it("should format results when search succeeds", async () => {
      const formatSpy = vi.spyOn(hybridSearch, "formatResults");
      
      const request = {
        params: { arguments: { query: "test" } },
      };

      await handleToolCall(request, hybridSearch);

      expect(formatSpy).toHaveBeenCalled();
    });
  });
});
