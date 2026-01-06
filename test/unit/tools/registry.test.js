/**
 * Unit tests for Tool Registry
 *
 * Tests the registerTools function which handles:
 * - Registering all MCP tools with the server
 * - Rate limiting for search and index operations
 * - Error handling and response formatting
 *
 * @module test/unit/tools/registry.test
 */

import { describe, it, expect, vi, beforeEach } from "vitest";

// Mock errors module
vi.mock("../../../src/core/errors.js", () => ({
  ErrorCodes: {
    RATE_LIMITED: "RATE_LIMITED",
    SEARCH_FAILED: "SEARCH_FAILED",
    INDEX_FAILED: "INDEX_FAILED",
  },
  AppError: class AppError extends Error {
    constructor(code, message) {
      super(message);
      this.code = code;
    }
    toUserMessage() {
      return this.message;
    }
  },
  wrapError: vi.fn((error, code, message) => {
    const wrapped = new Error(message);
    wrapped.code = code;
    wrapped.toUserMessage = () => message;
    return wrapped;
  }),
}));

// Mock logger
vi.mock("../../../src/utils/logger.js", () => ({
  serverLog: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  },
}));

import { registerTools } from "../../../src/tools/registry.js";

// Use sequential to prevent state leakage from concurrent test execution
describe.sequential("registry", () => {
  let mockServer;
  let mockDeps;
  let registeredTools;

  beforeEach(() => {
    vi.clearAllMocks();

    registeredTools = new Map();

    mockServer = {
      registerTool: vi.fn((name, config, handler) => {
        registeredTools.set(name, { config, handler });
      }),
    };

    mockDeps = {
      hybridSearch: {
        search: vi.fn().mockResolvedValue({ results: [], message: null }),
        formatResults: vi.fn().mockReturnValue("Formatted results"),
      },
      symbolSearch: {
        search: vi.fn().mockResolvedValue([]),
        formatResults: vi.fn().mockReturnValue("Symbol results"),
      },
      indexer: {
        indexAll: vi.fn().mockResolvedValue({
          filesProcessed: 10,
          chunksCreated: 50,
          totalFiles: 20,
          totalChunks: 100,
          duration: 5,
          message: "Indexed successfully",
        }),
      },
      cacheClearer: {
        execute: vi.fn().mockResolvedValue({
          success: true,
          message: "Cache cleared",
          cacheDirectory: "/cache",
        }),
      },
      searchStats: {
        getStats: vi.fn().mockReturnValue({
          totalFiles: 10,
          totalChunks: 50,
          cacheDirectory: "/cache",
          searchDirectory: "/project",
          embeddingModel: "test-model",
          device: "cpu",
          maxResults: 10,
          semanticWeight: 0.7,
        }),
      },
      searchRateLimiter: {
        check: vi.fn().mockReturnValue(true),
        remaining: vi.fn().mockReturnValue(99),
      },
      indexRateLimiter: {
        check: vi.fn().mockReturnValue(true),
        remaining: vi.fn().mockReturnValue(19),
      },
      config: {
        maxResults: 10,
      },
    };
  });

  describe("registerTools", () => {
    it("should register all 5 tools", () => {
      registerTools(mockServer, mockDeps);

      expect(mockServer.registerTool).toHaveBeenCalledTimes(5);
      expect(registeredTools.has("smart_search")).toBe(true);
      expect(registeredTools.has("symbol_search")).toBe(true);
      expect(registeredTools.has("reindex_codebase")).toBe(true);
      expect(registeredTools.has("clear_index_cache")).toBe(true);
      expect(registeredTools.has("search_stats")).toBe(true);
    });
  });

  describe("smart_search tool", () => {
    beforeEach(() => {
      registerTools(mockServer, mockDeps);
    });

    it("should have correct configuration", () => {
      const tool = registeredTools.get("smart_search");

      expect(tool.config.title).toBe("Semantic Search");
      expect(tool.config.description).toContain("semantic understanding");
      expect(tool.config.inputSchema.properties.query.type).toBe("string");
      expect(tool.config.inputSchema.required).toContain("query");
    });

    it("should execute search and return formatted results", async () => {
      mockDeps.hybridSearch.search.mockResolvedValue({
        results: [{ file: "test.js", content: "test" }],
        message: null,
      });

      const tool = registeredTools.get("smart_search");
      const result = await tool.handler({ query: "test query", maxResults: 5 });

      expect(mockDeps.hybridSearch.search).toHaveBeenCalledWith("test query", 5);
      expect(mockDeps.hybridSearch.formatResults).toHaveBeenCalled();
      expect(result.content[0].type).toBe("text");
    });

    it("should use message from search result if provided", async () => {
      mockDeps.hybridSearch.search.mockResolvedValue({
        results: [],
        message: "Custom message",
      });

      const tool = registeredTools.get("smart_search");
      const result = await tool.handler({ query: "test" });

      expect(result.content[0].text).toBe("Custom message");
      expect(mockDeps.hybridSearch.formatResults).not.toHaveBeenCalled();
    });

    it("should use config maxResults as default", async () => {
      const tool = registeredTools.get("smart_search");
      await tool.handler({ query: "test" });

      expect(mockDeps.hybridSearch.search).toHaveBeenCalledWith("test", 10);
    });

    it("should return rate limit error when exceeded", async () => {
      mockDeps.searchRateLimiter.check.mockReturnValue(false);

      const tool = registeredTools.get("smart_search");
      const result = await tool.handler({ query: "test" });

      expect(result.isError).toBe(true);
      expect(result.content[0].text).toContain("Rate limit exceeded");
    });

    it("should handle search errors", async () => {
      mockDeps.hybridSearch.search.mockRejectedValue(new Error("Search failed"));

      const tool = registeredTools.get("smart_search");
      const result = await tool.handler({ query: "test" });

      expect(result.isError).toBe(true);
      expect(result.content[0].text).toContain("❌");
    });
  });

  describe("symbol_search tool", () => {
    beforeEach(() => {
      registerTools(mockServer, mockDeps);
    });

    it("should have correct configuration", () => {
      const tool = registeredTools.get("symbol_search");

      expect(tool.config.title).toBe("Symbol Search");
      expect(tool.config.inputSchema.properties.query.type).toBe("string");
      expect(tool.config.inputSchema.properties.symbolTypes).toBeDefined();
      expect(tool.config.inputSchema.required).toContain("query");
    });

    it("should execute symbol search with parameters", async () => {
      const tool = registeredTools.get("symbol_search");
      await tool.handler({
        query: "getUserById",
        maxResults: 20,
        symbolTypes: ["function", "method"],
      });

      expect(mockDeps.symbolSearch.search).toHaveBeenCalledWith(
        "getUserById",
        20,
        ["function", "method"]
      );
    });

    it("should use default maxResults", async () => {
      const tool = registeredTools.get("symbol_search");
      await tool.handler({ query: "test" });

      expect(mockDeps.symbolSearch.search).toHaveBeenCalledWith("test", 10, undefined);
    });

    it("should return rate limit error when exceeded", async () => {
      mockDeps.searchRateLimiter.check.mockReturnValue(false);

      const tool = registeredTools.get("symbol_search");
      const result = await tool.handler({ query: "test" });

      expect(result.isError).toBe(true);
      expect(result.content[0].text).toContain("Rate limit exceeded");
    });

    it("should handle search errors", async () => {
      mockDeps.symbolSearch.search.mockRejectedValue(new Error("Symbol search failed"));

      const tool = registeredTools.get("symbol_search");
      const result = await tool.handler({ query: "test" });

      expect(result.isError).toBe(true);
    });
  });

  describe("reindex_codebase tool", () => {
    beforeEach(() => {
      registerTools(mockServer, mockDeps);
    });

    it("should have correct configuration", () => {
      const tool = registeredTools.get("reindex_codebase");

      expect(tool.config.title).toBe("Reindex Codebase");
      expect(tool.config.inputSchema.properties.force.type).toBe("boolean");
    });

    it("should execute indexing with force flag", async () => {
      const tool = registeredTools.get("reindex_codebase");
      await tool.handler({ force: true });

      expect(mockDeps.indexer.indexAll).toHaveBeenCalledWith(true);
    });

    it("should default force to false", async () => {
      const tool = registeredTools.get("reindex_codebase");
      await tool.handler({});

      expect(mockDeps.indexer.indexAll).toHaveBeenCalledWith(false);
    });

    it("should return success message with stats", async () => {
      const tool = registeredTools.get("reindex_codebase");
      const result = await tool.handler({});

      expect(result.content[0].text).toContain("✅ Codebase reindexed successfully");
      expect(result.content[0].text).toContain("Files processed: 10");
      expect(result.content[0].text).toContain("Chunks created: 50");
      expect(result.content[0].text).toContain("Duration: 5s");
    });

    it("should handle skipped result", async () => {
      mockDeps.indexer.indexAll.mockResolvedValue({
        skipped: true,
        reason: "Already indexing",
      });

      const tool = registeredTools.get("reindex_codebase");
      const result = await tool.handler({});

      expect(result.content[0].text).toContain("⏳ Indexing skipped");
      expect(result.content[0].text).toContain("Already indexing");
    });

    it("should return rate limit error when exceeded", async () => {
      mockDeps.indexRateLimiter.check.mockReturnValue(false);

      const tool = registeredTools.get("reindex_codebase");
      const result = await tool.handler({});

      expect(result.isError).toBe(true);
      expect(result.content[0].text).toContain("Rate limit exceeded");
    });

    it("should handle indexing errors", async () => {
      mockDeps.indexer.indexAll.mockRejectedValue(new Error("Index failed"));

      const tool = registeredTools.get("reindex_codebase");
      const result = await tool.handler({});

      expect(result.content[0].text).toContain("❌");
    });
  });

  describe("clear_index_cache tool", () => {
    beforeEach(() => {
      registerTools(mockServer, mockDeps);
    });

    it("should have correct configuration", () => {
      const tool = registeredTools.get("clear_index_cache");

      expect(tool.config.title).toBe("Clear Cache");
      expect(tool.config.annotations.destructiveHint).toBe(true);
    });

    it("should execute cache clear", async () => {
      const tool = registeredTools.get("clear_index_cache");
      const result = await tool.handler({});

      expect(mockDeps.cacheClearer.execute).toHaveBeenCalled();
      expect(result.content[0].text).toContain("✅ Cache cleared");
      expect(result.content[0].text).toContain("/cache");
    });

    it("should handle clear errors", async () => {
      mockDeps.cacheClearer.execute.mockRejectedValue(new Error("Clear failed"));

      const tool = registeredTools.get("clear_index_cache");
      const result = await tool.handler({});

      expect(result.content[0].text).toContain("❌ Failed to clear cache");
      expect(result.content[0].text).toContain("Clear failed");
    });
  });

  describe("search_stats tool", () => {
    beforeEach(() => {
      registerTools(mockServer, mockDeps);
    });

    it("should have correct configuration", () => {
      const tool = registeredTools.get("search_stats");

      expect(tool.config.title).toBe("Search Statistics");
    });

    it("should return formatted statistics", async () => {
      const tool = registeredTools.get("search_stats");
      const result = await tool.handler({});

      expect(mockDeps.searchStats.getStats).toHaveBeenCalled();
      expect(result.content[0].text).toContain("Search Index Statistics");
      expect(result.content[0].text).toContain("Total files: 10");
      expect(result.content[0].text).toContain("Total chunks: 50");
      expect(result.content[0].text).toContain("test-model");
    });
  });
});
