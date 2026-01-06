/**
 * Integration tests for MCP Tool Handlers
 *
 * Tests the MCP tool handlers with a mock MCP server:
 * - smart_search (search_codebase) tool
 * - reindex_codebase (index_codebase) tool
 * - clear_index_cache (clear_cache) tool
 * - search_stats (get_search_stats) tool
 *
 * Uses real tool handlers with mocked dependencies to verify
 * the complete tool registration and execution flow.
 *
 * @module test/integration/mcp-tools.integration.test
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// ============ Mock Setup (must be before imports due to hoisting) ============

// Mock logger to avoid noise in tests
vi.mock("../../src/utils/logger.js", () => ({
  createLogger: vi.fn(() => ({
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
    success: vi.fn(),
  })),
  serverLog: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  },
  cacheLog: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  },
}));

// ============ Imports (after mocks) ============

import { registerTools } from "../../src/tools/registry.js";
import { CacheClearer } from "../../src/tools/clear-cache.js";
import { SearchStats } from "../../src/tools/search-stats.js";

// ============ Mock MCP Server ============

/**
 * Creates a mock MCP server that captures tool registrations
 * @returns {Object} Mock server with registerTool and registered tools map
 */
function createMockMcpServer() {
  const tools = new Map();
  
  return {
    tools,
    registerTool(name, config, handler) {
      tools.set(name, { name, config, handler });
    },
    
    /**
     * Invoke a registered tool by name
     * @param {string} name - Tool name
     * @param {Object} args - Tool arguments
     * @returns {Promise<Object>} Tool response
     */
    async invokeTool(name, args = {}) {
      const tool = tools.get(name);
      if (!tool) {
        throw new Error(`Tool not found: ${name}`);
      }
      return tool.handler(args);
    },
    
    /**
     * Get tool definition
     * @param {string} name - Tool name
     * @returns {Object} Tool configuration
     */
    getToolConfig(name) {
      return tools.get(name)?.config;
    }
  };
}

// ============ Mock Dependencies Factory ============

/**
 * Creates mock dependencies for tool registration
 * @param {Object} overrides - Override specific mock behaviors
 * @returns {Object} Complete mock dependencies object
 */
function createMockDependencies(overrides = {}) {
  const mockVectorStore = [
    { file: "/project/src/index.js", content: "export function main() {}", vector: new Float32Array(384), type: "function" },
    { file: "/project/src/utils.js", content: "export const helper = () => {}", vector: new Float32Array(384), type: "function" },
    { file: "/project/src/config.js", content: "export const config = {}", vector: new Float32Array(384), type: "constant" },
  ];
  
  const mockFileHashes = new Map([
    ["/project/src/index.js", "hash1"],
    ["/project/src/utils.js", "hash2"],
    ["/project/src/config.js", "hash3"],
  ]);
  
  const mockCache = {
    getVectorStore: vi.fn(() => mockVectorStore),
    fileHashes: mockFileHashes,
    clear: vi.fn().mockResolvedValue(undefined),
    isSaving: false,
    pendingSave: null,
    flushPendingSave: vi.fn().mockResolvedValue(undefined),
    ...overrides.cache,
  };
  
  const mockConfig = {
    searchDirectory: "/project",
    cacheDirectory: "/project/.cache",
    embeddingModel: "Xenova/all-MiniLM-L6-v2",
    device: "cpu",
    maxResults: 10,
    semanticWeight: 0.7,
    exactMatchBoost: 2.0,
    ...overrides.config,
  };
  
  const mockIndexer = {
    isIndexing: false,
    cache: mockCache,
    indexAll: vi.fn().mockResolvedValue({
      filesProcessed: 3,
      chunksCreated: 10,
      totalFiles: 3,
      totalChunks: 10,
      duration: 1.5,
      message: "Indexed 3 files",
    }),
    ...overrides.indexer,
  };
  
  const mockHybridSearch = {
    search: vi.fn().mockResolvedValue({
      results: [
        { file: "/project/src/index.js", content: "export function main() {}", score: 0.95 },
        { file: "/project/src/utils.js", content: "export const helper = () => {}", score: 0.85 },
      ],
      message: null,
    }),
    formatResults: vi.fn((results) => {
      return results.map((r, i) => `${i + 1}. ${r.file} (${r.score})`).join("\n");
    }),
    ...overrides.hybridSearch,
  };
  
  const mockSymbolSearch = {
    search: vi.fn().mockResolvedValue([
      { name: "main", type: "function", file: "/project/src/index.js", line: 1 },
    ]),
    formatResults: vi.fn((results) => {
      return results.map((r) => `${r.type} ${r.name} at ${r.file}:${r.line}`).join("\n");
    }),
    ...overrides.symbolSearch,
  };
  
  const mockCacheClearer = {
    execute: vi.fn().mockResolvedValue({
      success: true,
      message: "Cache cleared successfully. Next indexing will be a full rebuild.",
      cacheDirectory: "/project/.cache",
      deletedOptimizedModels: 0,
    }),
    ...overrides.cacheClearer,
  };
  
  const mockSearchStats = {
    getStats: vi.fn(() => ({
      totalChunks: 3,
      totalFiles: 3,
      indexedFilesCount: 3,
      vectorDimensions: 384,
      estimatedMemoryMB: "0.01",
      topFiles: [{ file: "src/index.js", chunks: 1 }],
      extensions: [{ ext: "js", chunks: 3 }],
      cacheDirectory: "/project/.cache",
      searchDirectory: "/project",
      embeddingModel: "Xenova/all-MiniLM-L6-v2",
      device: "cpu",
      maxResults: 10,
      semanticWeight: 0.7,
      config: {
        embeddingModel: "Xenova/all-MiniLM-L6-v2",
        device: "cpu",
        maxResults: 10,
        semanticWeight: 0.7,
        exactMatchBoost: 2.0,
      },
    })),
    ...overrides.searchStats,
  };
  
  const mockSearchRateLimiter = {
    check: vi.fn().mockReturnValue(true),
    remaining: vi.fn().mockReturnValue(99),
    ...overrides.searchRateLimiter,
  };
  
  const mockIndexRateLimiter = {
    check: vi.fn().mockReturnValue(true),
    remaining: vi.fn().mockReturnValue(19),
    ...overrides.indexRateLimiter,
  };
  
  return {
    cache: mockCache,
    config: mockConfig,
    indexer: mockIndexer,
    hybridSearch: mockHybridSearch,
    symbolSearch: mockSymbolSearch,
    cacheClearer: mockCacheClearer,
    searchStats: mockSearchStats,
    searchRateLimiter: mockSearchRateLimiter,
    indexRateLimiter: mockIndexRateLimiter,
  };
}

// ============ Integration Tests ============

describe("MCP Tools Integration", { timeout: 30000 }, () => {
  let server;
  let deps;

  beforeEach(() => {
    vi.clearAllMocks();
    server = createMockMcpServer();
    deps = createMockDependencies();
    registerTools(server, deps);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe("Tool Registration", () => {
    it("should register all expected tools", () => {
      expect(server.tools.size).toBe(5);
      expect(server.tools.has("smart_search")).toBe(true);
      expect(server.tools.has("symbol_search")).toBe(true);
      expect(server.tools.has("reindex_codebase")).toBe(true);
      expect(server.tools.has("clear_index_cache")).toBe(true);
      expect(server.tools.has("search_stats")).toBe(true);
    });

    it("should have valid tool configurations", () => {
      for (const [name, tool] of server.tools) {
        expect(tool.config).toBeDefined();
        expect(tool.config.description).toBeTruthy();
        expect(tool.config.inputSchema).toBeDefined();
        expect(tool.handler).toBeInstanceOf(Function);
      }
    });
  });

  describe("smart_search (search_codebase) tool", () => {
    it("should execute search with query parameter", async () => {
      const result = await server.invokeTool("smart_search", {
        query: "function implementation",
        maxResults: 5,
      });

      expect(deps.hybridSearch.search).toHaveBeenCalledWith("function implementation", 5);
      expect(result.content).toBeDefined();
      expect(result.content[0].type).toBe("text");
    });

    it("should use default maxResults from config", async () => {
      await server.invokeTool("smart_search", { query: "test" });

      expect(deps.hybridSearch.search).toHaveBeenCalledWith("test", 10);
    });

    it("should return formatted results", async () => {
      deps.hybridSearch.search.mockResolvedValue({
        results: [{ file: "test.js", content: "code", score: 0.9 }],
        message: null,
      });

      const result = await server.invokeTool("smart_search", { query: "test" });

      expect(deps.hybridSearch.formatResults).toHaveBeenCalled();
      expect(result.content[0].text).toBeDefined();
    });

    it("should use custom message when provided", async () => {
      deps.hybridSearch.search.mockResolvedValue({
        results: [],
        message: "No results found for your query",
      });

      const result = await server.invokeTool("smart_search", { query: "nonexistent" });

      expect(result.content[0].text).toBe("No results found for your query");
      expect(deps.hybridSearch.formatResults).not.toHaveBeenCalled();
    });

    it("should handle rate limiting", async () => {
      deps.searchRateLimiter.check.mockReturnValue(false);

      const result = await server.invokeTool("smart_search", { query: "test" });

      expect(result.isError).toBe(true);
      expect(result.content[0].text).toContain("Rate limit");
    });

    it("should handle search errors gracefully", async () => {
      deps.hybridSearch.search.mockRejectedValue(new Error("Embedding model failed"));

      const result = await server.invokeTool("smart_search", { query: "test" });

      expect(result.isError).toBe(true);
      expect(result.content[0].text).toContain("❌");
    });
  });

  describe("reindex_codebase (index_codebase) tool", () => {
    it("should trigger indexing without force flag", async () => {
      const result = await server.invokeTool("reindex_codebase", {});

      expect(deps.indexer.indexAll).toHaveBeenCalledWith(false);
      expect(result.content[0].text).toContain("reindexed successfully");
    });

    it("should trigger forced indexing when force=true", async () => {
      const result = await server.invokeTool("reindex_codebase", { force: true });

      expect(deps.indexer.indexAll).toHaveBeenCalledWith(true);
      expect(result.content[0].text).toContain("reindexed successfully");
    });

    it("should include statistics in response", async () => {
      const result = await server.invokeTool("reindex_codebase", {});

      expect(result.content[0].text).toContain("Files processed: 3");
      expect(result.content[0].text).toContain("Chunks created: 10");
    });

    it("should handle skipped indexing when already in progress", async () => {
      deps.indexer.indexAll.mockResolvedValue({
        skipped: true,
        reason: "Indexing already in progress",
      });

      const result = await server.invokeTool("reindex_codebase", {});

      expect(result.content[0].text).toContain("skipped");
      expect(result.content[0].text).toContain("already in progress");
    });

    it("should handle rate limiting", async () => {
      deps.indexRateLimiter.check.mockReturnValue(false);

      const result = await server.invokeTool("reindex_codebase", {});

      expect(result.isError).toBe(true);
      expect(result.content[0].text).toContain("Rate limit");
    });

    it("should handle indexing errors", async () => {
      deps.indexer.indexAll.mockRejectedValue(new Error("File system error"));

      const result = await server.invokeTool("reindex_codebase", {});

      expect(result.isError).toBe(true);
      expect(result.content[0].text).toContain("❌");
    });
  });

  describe("clear_index_cache (clear_cache) tool", () => {
    it("should execute cache clearing", async () => {
      const result = await server.invokeTool("clear_index_cache", {});

      expect(deps.cacheClearer.execute).toHaveBeenCalled();
      expect(result.content[0].text).toContain("Cache cleared");
    });

    it("should include cache directory in response", async () => {
      const result = await server.invokeTool("clear_index_cache", {});

      expect(result.content[0].text).toContain("/project/.cache");
    });

    it("should handle cache clearing errors", async () => {
      deps.cacheClearer.execute.mockRejectedValue(
        new Error("Cannot clear cache while indexing is in progress")
      );

      const result = await server.invokeTool("clear_index_cache", {});

      expect(result.content[0].text).toContain("Failed to clear cache");
      expect(result.content[0].text).toContain("indexing is in progress");
    });

    it("should have destructive hint in config", () => {
      const config = server.getToolConfig("clear_index_cache");
      
      expect(config.annotations?.destructiveHint).toBe(true);
    });
  });

  describe("search_stats (get_search_stats) tool", () => {
    it("should return index statistics", async () => {
      const result = await server.invokeTool("search_stats", {});

      expect(deps.searchStats.getStats).toHaveBeenCalled();
      expect(result.content[0].text).toContain("Statistics");
    });

    it("should include file and chunk counts", async () => {
      const result = await server.invokeTool("search_stats", {});

      expect(result.content[0].text).toContain("files");
      expect(result.content[0].text).toContain("chunks");
    });

    it("should include configuration info", async () => {
      const result = await server.invokeTool("search_stats", {});

      expect(result.content[0].text).toContain("Xenova/all-MiniLM-L6-v2");
    });
  });

  describe("symbol_search tool", () => {
    it("should execute symbol search", async () => {
      const result = await server.invokeTool("symbol_search", {
        query: "main",
        maxResults: 10,
      });

      expect(deps.symbolSearch.search).toHaveBeenCalledWith("main", 10, undefined);
      expect(result.content[0].type).toBe("text");
    });

    it("should filter by symbol types", async () => {
      await server.invokeTool("symbol_search", {
        query: "handler",
        symbolTypes: ["function", "method"],
      });

      expect(deps.symbolSearch.search).toHaveBeenCalledWith(
        "handler",
        10,
        ["function", "method"]
      );
    });

    it("should handle rate limiting", async () => {
      deps.searchRateLimiter.check.mockReturnValue(false);

      const result = await server.invokeTool("symbol_search", { query: "test" });

      expect(result.isError).toBe(true);
      expect(result.content[0].text).toContain("Rate limit");
    });
  });

  describe("Tool Interaction Scenarios", () => {
    it("should handle sequential search operations", async () => {
      // First search
      await server.invokeTool("smart_search", { query: "first query" });
      
      // Second search
      await server.invokeTool("smart_search", { query: "second query" });

      expect(deps.hybridSearch.search).toHaveBeenCalledTimes(2);
      expect(deps.hybridSearch.search).toHaveBeenNthCalledWith(1, "first query", 10);
      expect(deps.hybridSearch.search).toHaveBeenNthCalledWith(2, "second query", 10);
    });

    it("should handle index then search workflow", async () => {
      // Reindex
      const indexResult = await server.invokeTool("reindex_codebase", { force: true });
      expect(indexResult.content[0].text).toContain("reindexed");

      // Search
      const searchResult = await server.invokeTool("smart_search", { query: "updated code" });
      expect(searchResult.content[0].text).toBeDefined();
    });

    it("should handle clear cache then reindex workflow", async () => {
      // Clear cache
      const clearResult = await server.invokeTool("clear_index_cache", {});
      expect(clearResult.content[0].text).toContain("Cache cleared");

      // Reindex
      const indexResult = await server.invokeTool("reindex_codebase", {});
      expect(indexResult.content[0].text).toContain("reindexed");
    });

    it("should check stats after indexing", async () => {
      // Index
      await server.invokeTool("reindex_codebase", {});

      // Get stats
      const statsResult = await server.invokeTool("search_stats", {});
      
      expect(deps.indexer.indexAll).toHaveBeenCalled();
      expect(deps.searchStats.getStats).toHaveBeenCalled();
      expect(statsResult.content[0].text).toContain("files");
    });
  });

  describe("Error Recovery Scenarios", () => {
    it("should recover from search error and allow retry", async () => {
      // First search fails
      deps.hybridSearch.search.mockRejectedValueOnce(new Error("Temporary failure"));
      const failedResult = await server.invokeTool("smart_search", { query: "test" });
      expect(failedResult.isError).toBe(true);

      // Reset mock to succeed
      deps.hybridSearch.search.mockResolvedValueOnce({
        results: [{ file: "test.js", content: "code", score: 0.9 }],
        message: null,
      });

      // Retry succeeds
      const successResult = await server.invokeTool("smart_search", { query: "test" });
      expect(successResult.isError).toBeUndefined();
    });

    it("should recover from indexing error", async () => {
      // First index fails
      deps.indexer.indexAll.mockRejectedValueOnce(new Error("Disk full"));
      const failedResult = await server.invokeTool("reindex_codebase", {});
      expect(failedResult.isError).toBe(true);

      // Reset mock to succeed
      deps.indexer.indexAll.mockResolvedValueOnce({
        filesProcessed: 3,
        chunksCreated: 10,
        totalFiles: 3,
        totalChunks: 10,
        duration: 1.5,
        message: "Indexed successfully",
      });

      // Retry succeeds
      const successResult = await server.invokeTool("reindex_codebase", {});
      expect(successResult.content[0].text).toContain("reindexed");
    });
  });
});
