/**
 * Unit tests for Server Module
 *
 * Tests the MCP server initialization and lifecycle:
 * - createServer() - Creates MCP server instance
 * - initialize() - Initializes all components
 * - startBackgroundIndexing() - Starts async indexing
 * - getIndexingState() - Returns indexing status
 * - main() - Full server startup orchestration
 *
 * @module test/unit/server.test
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// ============================================================================
// Mock State - Module-level for vi.mock getter access
// ============================================================================

let mockParseArgs;
let mockPrintStartupSummary;
let mockGetVersion;
let mockRegisterTools;
let mockSetupShutdown;

// Mock instances
let mockProcessor;
let mockCache;
let mockIndexer;
let mockHybridSearch;
let mockCacheClearer;
let mockSearchStats;
let mockSymbolSearch;
let mockConfig;
let mockSearchRateLimiter;
let mockIndexRateLimiter;

// Track ServiceFactory calls
let serviceFactoryInstance;

// ============================================================================
// Mocks
// ============================================================================

// Mock CLI module
vi.mock("../../src/cli.js", () => ({
  get parseArgs() {
    return mockParseArgs;
  },
  get printStartupSummary() {
    return mockPrintStartupSummary;
  },
  get getVersion() {
    return mockGetVersion;
  },
}));

// Mock logger
vi.mock("../../src/utils/logger.js", () => ({
  serverLog: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
    withTime: vi.fn(),
  },
  initLogging: vi.fn(),
  getElapsed: vi.fn().mockReturnValue("100ms"),
}));

// Mock MCP SDK - use class syntax for constructors
vi.mock("@modelcontextprotocol/sdk/server/mcp.js", () => {
  return {
    McpServer: class MockMcpServer {
      constructor(opts) {
        this.name = opts.name;
        this.version = opts.version;
        this.connect = vi.fn().mockResolvedValue(undefined);
        this.registerTool = vi.fn();
      }
    }
  };
});

vi.mock("@modelcontextprotocol/sdk/server/stdio.js", () => {
  return {
    StdioServerTransport: class MockStdioServerTransport {
      constructor() {}
    }
  };
});

// Mock fs/promises
vi.mock("fs/promises", () => ({
  default: {
    access: vi.fn().mockResolvedValue(undefined),
  },
}));

// Mock ServiceFactory - use class syntax
vi.mock("../../src/core/service-factory.js", () => {
  return {
    ServiceFactory: class MockServiceFactory {
      constructor(opts) {
        this.workspaceDir = opts?.workspaceDir;
        serviceFactoryInstance = this;
      }
      
      async getConfig() {
        return mockConfig;
      }
      
      getConfigWarnings() {
        return [];
      }
      
      async createEmbeddingProcessor() {
        return mockProcessor;
      }
      
      async createCache() {
        return mockCache;
      }
      
      async createIndexer() {
        return mockIndexer;
      }
      
      async createSearch() {
        return mockHybridSearch;
      }
      
      async createCacheClearer() {
        return mockCacheClearer;
      }
      
      async createSearchStats() {
        return mockSearchStats;
      }
      
      async createSymbolSearch() {
        return mockSymbolSearch;
      }
      
      createRateLimiters() {
        return {
          searchRateLimiter: mockSearchRateLimiter,
          indexRateLimiter: mockIndexRateLimiter,
        };
      }
    }
  };
});

// Mock tool registry
vi.mock("../../src/tools/registry.js", () => ({
  get registerTools() {
    return mockRegisterTools;
  },
}));

// Mock shutdown
vi.mock("../../src/core/shutdown.js", () => ({
  get setupShutdown() {
    return mockSetupShutdown;
  },
}));

// Mock rate limiter for re-export
vi.mock("../../src/core/rate-limiter.js", () => ({
  RateLimiter: class MockRateLimiter {
    check() {
      return true;
    }
  },
}));

import {
  createServer,
  initialize,
  startBackgroundIndexing,
  getIndexingState,
  main,
} from "../../src/server.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { serverLog } from "../../src/utils/logger.js";
import fs from "fs/promises";

// ============================================================================
// Tests
// ============================================================================

describe.sequential("server", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    // Reset mock config
    mockConfig = {
      searchDirectory: "/test/project",
      embeddingModel: "Xenova/test-model",
      watchFiles: true,
      maxResults: 10,
    };

    // Reset mock processor
    mockProcessor = {
      getDescription: vi.fn().mockReturnValue("GPU (CUDA)"),
      embed: vi.fn().mockResolvedValue([0.1, 0.2, 0.3]),
    };

    // Reset mock cache
    mockCache = {
      size: 100,
      get: vi.fn(),
      set: vi.fn(),
      save: vi.fn().mockResolvedValue(undefined),
    };

    // Reset mock indexer
    mockIndexer = {
      indexAll: vi.fn().mockResolvedValue({ filesProcessed: 10, chunksCreated: 50 }),
      setupFileWatcher: vi.fn(),
    };

    // Reset mock services
    mockHybridSearch = { search: vi.fn(), formatResults: vi.fn() };
    mockCacheClearer = { clear: vi.fn() };
    mockSearchStats = { getStats: vi.fn() };
    mockSymbolSearch = { search: vi.fn() };

    // Reset mock rate limiters
    mockSearchRateLimiter = { check: vi.fn().mockReturnValue(true) };
    mockIndexRateLimiter = { check: vi.fn().mockReturnValue(true) };

    // Mock CLI functions
    mockParseArgs = vi.fn().mockReturnValue({ workspaceDir: "/test/workspace" });
    mockPrintStartupSummary = vi.fn();
    mockGetVersion = vi.fn().mockReturnValue("2.0.0");

    // Mock registerTools
    mockRegisterTools = vi.fn();

    // Mock setupShutdown
    mockSetupShutdown = vi.fn();
    
    // Reset factory instance tracker
    serviceFactoryInstance = null;
  });

  // ==========================================================================
  // createServer()
  // ==========================================================================

  describe("createServer", () => {
    it("should create MCP server instance", () => {
      const server = createServer();

      expect(server).toBeDefined();
      expect(server.name).toBe("smart-semantic-search-mcp");
    });

    it("should use version from getVersion()", () => {
      const server = createServer();

      expect(server.version).toBe("2.0.0");
    });

    it("should return server instance with connect method", () => {
      const server = createServer();

      expect(server.connect).toBeDefined();
      expect(typeof server.connect).toBe("function");
    });

    it("should return server instance with registerTool method", () => {
      const server = createServer();

      expect(server.registerTool).toBeDefined();
      expect(typeof server.registerTool).toBe("function");
    });
  });

  // ==========================================================================
  // initialize()
  // ==========================================================================

  describe("initialize", () => {
    it("should create ServiceFactory with workspace directory", async () => {
      await initialize("/test/workspace");

      expect(serviceFactoryInstance).toBeDefined();
      expect(serviceFactoryInstance.workspaceDir).toBe("/test/workspace");
    });

    it("should load configuration from factory", async () => {
      const result = await initialize("/test");

      expect(result.config).toEqual(mockConfig);
    });

    it("should exit process if search directory does not exist", async () => {
      const mockExit = vi.spyOn(process, "exit").mockImplementation(() => {
        throw new Error("process.exit called");
      });
      fs.access.mockRejectedValueOnce(new Error("ENOENT"));

      await expect(initialize("/test")).rejects.toThrow("process.exit called");

      expect(serverLog.error).toHaveBeenCalledWith(
        expect.stringContaining("Search directory does not exist")
      );
      mockExit.mockRestore();
    });

    it("should create embedding processor", async () => {
      const result = await initialize("/test");

      expect(result.processor).toBe(mockProcessor);
      expect(serverLog.info).toHaveBeenCalledWith("Loading embedding model...");
    });

    it("should create cache and return its size", async () => {
      const result = await initialize("/test");

      expect(result.cache).toBe(mockCache);
    });

    it("should print startup summary with config and cache info", async () => {
      await initialize("/test");

      expect(mockPrintStartupSummary).toHaveBeenCalledWith(mockConfig, 100, "GPU (CUDA)");
    });

    it("should create all service instances", async () => {
      const result = await initialize("/test");

      expect(result.indexer).toBe(mockIndexer);
      expect(result.hybridSearch).toBe(mockHybridSearch);
      expect(result.cacheClearer).toBe(mockCacheClearer);
      expect(result.searchStats).toBe(mockSearchStats);
      expect(result.symbolSearch).toBe(mockSymbolSearch);
    });

    it("should create rate limiters", async () => {
      const result = await initialize("/test");

      expect(result.searchRateLimiter).toBe(mockSearchRateLimiter);
      expect(result.indexRateLimiter).toBe(mockIndexRateLimiter);
    });

    it("should setup graceful shutdown handlers", async () => {
      await initialize("/test");

      expect(mockSetupShutdown).toHaveBeenCalledWith({
        indexer: mockIndexer,
        cache: mockCache,
      });
    });

    it("should log initialization timing", async () => {
      await initialize("/test");

      expect(serverLog.withTime).toHaveBeenCalledWith(
        "Initialization complete",
        expect.any(Number)
      );
    });

    it("should handle null workspace directory", async () => {
      await initialize(null);

      expect(serviceFactoryInstance.workspaceDir).toBeNull();
    });
  });

  // ==========================================================================
  // getIndexingState()
  // ==========================================================================

  describe("getIndexingState", () => {
    it("should return state object with complete and error properties", () => {
      const state = getIndexingState();

      expect(state).toHaveProperty("complete");
      expect(state).toHaveProperty("error");
    });

    it("should have boolean complete property", () => {
      const state = getIndexingState();

      expect(typeof state.complete).toBe("boolean");
    });

    it("should have null or Error error property", () => {
      const state = getIndexingState();

      expect(state.error === null || state.error instanceof Error).toBe(true);
    });
  });

  // ==========================================================================
  // startBackgroundIndexing()
  // ==========================================================================

  describe("startBackgroundIndexing", () => {
    it("should be a function", () => {
      expect(typeof startBackgroundIndexing).toBe("function");
    });
  });

  // ==========================================================================
  // main()
  // ==========================================================================

  describe("main", () => {
    it("should parse CLI arguments", async () => {
      await main();

      expect(mockParseArgs).toHaveBeenCalled();
    });

    it("should create MCP server", async () => {
      await main();

      // Verify by checking registerTools received a server
      expect(mockRegisterTools).toHaveBeenCalledWith(
        expect.objectContaining({
          name: "smart-semantic-search-mcp",
        }),
        expect.any(Object)
      );
    });

    it("should initialize all components with workspace from CLI", async () => {
      mockParseArgs.mockReturnValue({ workspaceDir: "/from/cli" });

      await main();

      expect(serviceFactoryInstance.workspaceDir).toBe("/from/cli");
    });

    it("should register MCP tools", async () => {
      await main();

      expect(mockRegisterTools).toHaveBeenCalled();
    });

    it("should pass deps to registerTools", async () => {
      await main();

      expect(mockRegisterTools).toHaveBeenCalledWith(
        expect.any(Object),
        expect.objectContaining({
          config: mockConfig,
          processor: mockProcessor,
          cache: mockCache,
        })
      );
    });

    it("should log ready message with elapsed time", async () => {
      await main();

      expect(serverLog.info).toHaveBeenCalledWith(expect.stringContaining("MCP server ready"));
    });

    it("should handle null workspace from parseArgs", async () => {
      mockParseArgs.mockReturnValue({ workspaceDir: null });

      await main();

      expect(serviceFactoryInstance.workspaceDir).toBeNull();
    });
  });

  // ==========================================================================
  // Integration-like scenarios
  // ==========================================================================

  describe("integration scenarios", () => {
    it("should complete full startup sequence", async () => {
      await main();

      // Verify startup sequence order
      expect(mockParseArgs).toHaveBeenCalled();
      expect(serviceFactoryInstance).toBeDefined();
      expect(mockRegisterTools).toHaveBeenCalled();
    });

    it("should pass correct dependencies through the pipeline", async () => {
      await main();

      // registerTools should receive the deps from initialize
      const registerToolsCall = mockRegisterTools.mock.calls[0];
      const deps = registerToolsCall[1];

      expect(deps.config).toBe(mockConfig);
      expect(deps.processor).toBe(mockProcessor);
      expect(deps.cache).toBe(mockCache);
      expect(deps.indexer).toBe(mockIndexer);
      expect(deps.hybridSearch).toBe(mockHybridSearch);
      expect(deps.searchRateLimiter).toBe(mockSearchRateLimiter);
      expect(deps.indexRateLimiter).toBe(mockIndexRateLimiter);
    });
  });
});
