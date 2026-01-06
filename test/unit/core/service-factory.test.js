/**
 * Unit tests for ServiceFactory
 * 
 * Tests the dependency injection container including:
 * - Configuration loading and caching
 * - Service creation with proper wiring
 * - Config overrides for testing
 * - Individual service factories
 * - createAll() orchestration
 * - Error handling for service creation failures
 * 
 * Note: These tests use sequential execution because they share module-level
 * mock state that would cause race conditions with concurrent execution.
 * 
 * @module test/unit/core/service-factory.test
 */

import { describe, it, expect, vi, beforeEach } from "vitest";

// ============================================================================
// Mock State - Module-level for vi.mock getter access
// ============================================================================

let mockLoadConfig;
let mockCreateProcessor;
let mockCreateRateLimiters;

// Instance tracking arrays
let embeddingsCacheInstances = [];
let codebaseIndexerInstances = [];
let hybridSearchInstances = [];
let symbolSearchInstances = [];
let cacheClearerInstances = [];
let searchStatsInstances = [];

// ============================================================================
// Mock Definitions - Must use getters for dynamic mock state
// ============================================================================

vi.mock("../../../src/core/config.js", () => ({
  get loadConfig() { return mockLoadConfig; }
}));

vi.mock("../../../src/core/cache.js", () => {
  return {
    EmbeddingsCache: class MockEmbeddingsCache {
      constructor(config) {
        this.config = config;
        this.load = vi.fn().mockResolvedValue(undefined);
        this.get = vi.fn();
        this.set = vi.fn();
        embeddingsCacheInstances.push(this);
      }
    }
  };
});

vi.mock("../../../src/embedding/index.js", () => ({
  get createProcessor() { return mockCreateProcessor; }
}));

vi.mock("../../../src/indexing/indexer.js", () => {
  return {
    CodebaseIndexer: class MockCodebaseIndexer {
      constructor(processor, cache, config, server) {
        this.processor = processor;
        this.cache = cache;
        this.config = config;
        this.server = server;
        this.index = vi.fn();
        codebaseIndexerInstances.push(this);
      }
    }
  };
});

vi.mock("../../../src/search/hybrid-search.js", () => {
  return {
    HybridSearch: class MockHybridSearch {
      constructor(processor, cache, config) {
        this.processor = processor;
        this.cache = cache;
        this.config = config;
        this.search = vi.fn();
        hybridSearchInstances.push(this);
      }
    }
  };
});

vi.mock("../../../src/search/symbol-search.js", () => {
  return {
    SymbolSearch: class MockSymbolSearch {
      constructor(cache, config) {
        this.cache = cache;
        this.config = config;
        this.search = vi.fn();
        symbolSearchInstances.push(this);
      }
    }
  };
});

vi.mock("../../../src/tools/clear-cache.js", () => {
  return {
    CacheClearer: class MockCacheClearer {
      constructor(processor, cache, config, indexer) {
        this.processor = processor;
        this.cache = cache;
        this.config = config;
        this.indexer = indexer;
        this.clear = vi.fn();
        cacheClearerInstances.push(this);
      }
    }
  };
});

vi.mock("../../../src/tools/search-stats.js", () => {
  return {
    SearchStats: class MockSearchStats {
      constructor(cache, config) {
        this.cache = cache;
        this.config = config;
        this.getStats = vi.fn();
        searchStatsInstances.push(this);
      }
    }
  };
});

vi.mock("../../../src/core/rate-limiter.js", () => ({
  get createRateLimiters() { return mockCreateRateLimiters; }
}));

// Import after mocks
import { ServiceFactory, createServiceFactory } from "../../../src/core/service-factory.js";

// ============================================================================
// Helper Functions
// ============================================================================

/**
 * Reset all mock state - call at start of each test
 */
function resetAllMocks() {
  // Clear instance tracking arrays
  embeddingsCacheInstances = [];
  codebaseIndexerInstances = [];
  hybridSearchInstances = [];
  symbolSearchInstances = [];
  cacheClearerInstances = [];
  searchStatsInstances = [];
  
  // Reset to default implementations
  mockLoadConfig = vi.fn().mockResolvedValue({
    config: {
      workspaceDir: "/test/project",
      cacheDirectory: "/test/.cache",
      maxResults: 10,
      verbose: false
    },
    warnings: ["Test warning"]
  });
  
  mockCreateProcessor = vi.fn().mockResolvedValue({
    embed: vi.fn(),
    getDescription: vi.fn().mockReturnValue("MockProcessor")
  });
  
  mockCreateRateLimiters = vi.fn().mockReturnValue({
    searchRateLimiter: { check: vi.fn().mockReturnValue(true) },
    indexRateLimiter: { check: vi.fn().mockReturnValue(true) }
  });
}

// ============================================================================
// Test Suite - Run sequentially to avoid shared mock state race conditions
// ============================================================================

describe.sequential("ServiceFactory", () => {
  beforeEach(() => {
    resetAllMocks();
  });

  describe("constructor", () => {
    it("should create instance with default options", () => {
      const factory = new ServiceFactory();
      expect(factory.options).toEqual({});
    });

    it("should create instance with workspaceDir option", () => {
      const factory = new ServiceFactory({ workspaceDir: "/custom/path" });
      expect(factory.options.workspaceDir).toBe("/custom/path");
    });

    it("should create instance with configOverrides option", () => {
      const overrides = { maxResults: 20, verbose: true };
      const factory = new ServiceFactory({ configOverrides: overrides });
      expect(factory.options.configOverrides).toEqual(overrides);
    });

    it("should create instance with all options", () => {
      const factory = new ServiceFactory({
        workspaceDir: "/project",
        configOverrides: { maxResults: 5 }
      });
      expect(factory.options.workspaceDir).toBe("/project");
      expect(factory.options.configOverrides).toEqual({ maxResults: 5 });
    });
  });

  describe("getConfig", () => {
    describe("happy path", () => {
      it("should load configuration on first call", async () => {
        const factory = new ServiceFactory();
        const config = await factory.getConfig();
        
        expect(mockLoadConfig).toHaveBeenCalledTimes(1);
        expect(config.workspaceDir).toBe("/test/project");
      });

      it("should pass workspaceDir to loadConfig", async () => {
        const factory = new ServiceFactory({ workspaceDir: "/custom/workspace" });
        await factory.getConfig();
        
        expect(mockLoadConfig).toHaveBeenCalledWith("/custom/workspace");
      });

      it("should cache configuration on subsequent calls", async () => {
        const factory = new ServiceFactory();
        
        await factory.getConfig();
        await factory.getConfig();
        await factory.getConfig();
        
        expect(mockLoadConfig).toHaveBeenCalledTimes(1);
      });

      it("should return same config object on subsequent calls", async () => {
        const factory = new ServiceFactory();
        
        const config1 = await factory.getConfig();
        const config2 = await factory.getConfig();
        
        expect(config1).toBe(config2);
      });
    });

    describe("config overrides", () => {
      it("should apply configOverrides to loaded config", async () => {
        const factory = new ServiceFactory({
          configOverrides: { maxResults: 50, verbose: true }
        });
        
        const config = await factory.getConfig();
        
        expect(config.maxResults).toBe(50);
        expect(config.verbose).toBe(true);
      });

      it("should preserve original config values not in overrides", async () => {
        const factory = new ServiceFactory({
          configOverrides: { maxResults: 50 }
        });
        
        const config = await factory.getConfig();
        
        expect(config.workspaceDir).toBe("/test/project");
        expect(config.cacheDirectory).toBe("/test/.cache");
      });
    });

    describe("error handling", () => {
      it("should propagate loadConfig errors", async () => {
        mockLoadConfig = vi.fn().mockRejectedValue(new Error("Config load failed"));
        
        const factory = new ServiceFactory();
        
        await expect(factory.getConfig()).rejects.toThrow("Config load failed");
      });
    });
  });

  describe("getConfigWarnings", () => {
    it("should return empty array before config is loaded", () => {
      const factory = new ServiceFactory();
      expect(factory.getConfigWarnings()).toEqual([]);
    });

    it("should return warnings after config is loaded", async () => {
      const factory = new ServiceFactory();
      await factory.getConfig();
      
      expect(factory.getConfigWarnings()).toEqual(["Test warning"]);
    });

    it("should return empty array when no warnings exist", async () => {
      mockLoadConfig = vi.fn().mockResolvedValue({
        config: { workspaceDir: "/test" },
        warnings: []
      });
      
      const factory = new ServiceFactory();
      await factory.getConfig();
      
      expect(factory.getConfigWarnings()).toEqual([]);
    });
  });

  describe("createEmbeddingProcessor", () => {
    it("should create processor with config", async () => {
      const factory = new ServiceFactory();
      const processor = await factory.createEmbeddingProcessor();
      
      expect(mockCreateProcessor).toHaveBeenCalledTimes(1);
      expect(mockCreateProcessor).toHaveBeenCalledWith(expect.objectContaining({
        workspaceDir: "/test/project"
      }));
      expect(processor).toBeDefined();
    });

    it("should use cached config on repeated calls", async () => {
      const factory = new ServiceFactory();
      
      await factory.createEmbeddingProcessor();
      await factory.createEmbeddingProcessor();
      
      // Config loaded once, but processor created twice
      expect(mockLoadConfig).toHaveBeenCalledTimes(1);
      expect(mockCreateProcessor).toHaveBeenCalledTimes(2);
    });

    it("should propagate processor creation errors", async () => {
      // Set up error mock for this specific test
      mockCreateProcessor = vi.fn().mockRejectedValue(new Error("GPU initialization failed"));
      
      const factory = new ServiceFactory();
      
      await expect(factory.createEmbeddingProcessor()).rejects.toThrow("GPU initialization failed");
    });
  });

  describe("createCache", () => {
    it("should create and initialize cache", async () => {
      const factory = new ServiceFactory();
      const cache = await factory.createCache();
      
      expect(embeddingsCacheInstances).toHaveLength(1);
      expect(cache.load).toHaveBeenCalled();
    });

    it("should return initialized cache instance", async () => {
      const factory = new ServiceFactory();
      const cache = await factory.createCache();
      
      expect(cache).toBeDefined();
      expect(cache.get).toBeDefined();
      expect(cache.set).toBeDefined();
    });
  });

  describe("createIndexer", () => {
    it("should create indexer with dependencies", async () => {
      const factory = new ServiceFactory();
      const processor = { embed: vi.fn() };
      const cache = { get: vi.fn() };
      
      const indexer = await factory.createIndexer(processor, cache);
      
      expect(codebaseIndexerInstances).toHaveLength(1);
      expect(codebaseIndexerInstances[0].processor).toBe(processor);
      expect(codebaseIndexerInstances[0].cache).toBe(cache);
      expect(indexer).toBeDefined();
    });

    it("should pass server for progress reporting", async () => {
      const factory = new ServiceFactory();
      const processor = { embed: vi.fn() };
      const cache = { get: vi.fn() };
      const server = { sendProgress: vi.fn() };
      
      const indexer = await factory.createIndexer(processor, cache, server);
      
      expect(codebaseIndexerInstances).toHaveLength(1);
      expect(codebaseIndexerInstances[0].server).toBe(server);
      expect(indexer.server).toBe(server);
    });

    it("should default server to null", async () => {
      const factory = new ServiceFactory();
      
      const indexer = await factory.createIndexer({}, {});
      
      expect(codebaseIndexerInstances[0].server).toBeNull();
      expect(indexer.server).toBeNull();
    });
  });

  describe("createSearch", () => {
    it("should create hybrid search with dependencies", async () => {
      const factory = new ServiceFactory();
      const processor = { embed: vi.fn() };
      const cache = { get: vi.fn() };
      
      const search = await factory.createSearch(processor, cache);
      
      expect(hybridSearchInstances).toHaveLength(1);
      expect(hybridSearchInstances[0].processor).toBe(processor);
      expect(search.search).toBeDefined();
    });
  });

  describe("createSymbolSearch", () => {
    it("should create symbol search with cache dependency", async () => {
      const factory = new ServiceFactory();
      const cache = { get: vi.fn() };
      
      const search = await factory.createSymbolSearch(cache);
      
      expect(symbolSearchInstances).toHaveLength(1);
      expect(symbolSearchInstances[0].cache).toBe(cache);
      expect(search.search).toBeDefined();
    });
  });

  describe("createCacheClearer", () => {
    it("should create cache clearer with all dependencies", async () => {
      const factory = new ServiceFactory();
      const processor = { embed: vi.fn() };
      const cache = { get: vi.fn() };
      const indexer = { index: vi.fn() };
      
      const clearer = await factory.createCacheClearer(processor, cache, indexer);
      
      expect(cacheClearerInstances).toHaveLength(1);
      expect(cacheClearerInstances[0].processor).toBe(processor);
      expect(cacheClearerInstances[0].indexer).toBe(indexer);
      expect(clearer.clear).toBeDefined();
    });
  });

  describe("createSearchStats", () => {
    it("should create search stats with cache dependency", async () => {
      const factory = new ServiceFactory();
      const cache = { get: vi.fn() };
      
      const stats = await factory.createSearchStats(cache);
      
      expect(searchStatsInstances).toHaveLength(1);
      expect(searchStatsInstances[0].cache).toBe(cache);
      expect(stats.getStats).toBeDefined();
    });
  });

  describe("createRateLimiters", () => {
    it("should create rate limiters", () => {
      const factory = new ServiceFactory();
      const limiters = factory.createRateLimiters();
      
      expect(mockCreateRateLimiters).toHaveBeenCalled();
      expect(limiters.searchRateLimiter).toBeDefined();
      expect(limiters.indexRateLimiter).toBeDefined();
    });
  });

  describe("createAll", () => {
    describe("happy path", () => {
      it("should create all services", async () => {
        const factory = new ServiceFactory();
        const services = await factory.createAll();
        
        expect(services.config).toBeDefined();
        expect(services.processor).toBeDefined();
        expect(services.cache).toBeDefined();
        expect(services.indexer).toBeDefined();
        expect(services.hybridSearch).toBeDefined();
        expect(services.symbolSearch).toBeDefined();
        expect(services.cacheClearer).toBeDefined();
        expect(services.searchStats).toBeDefined();
        expect(services.searchRateLimiter).toBeDefined();
        expect(services.indexRateLimiter).toBeDefined();
      });

      it("should wire processor to dependent services", async () => {
        const factory = new ServiceFactory();
        const services = await factory.createAll();
        
        // The processor is wired to indexer and hybridSearch
        const indexer = codebaseIndexerInstances[0];
        const hybridSearch = hybridSearchInstances[0];
        
        expect(indexer.processor).toBe(services.processor);
        expect(hybridSearch.processor).toBe(services.processor);
      });

      it("should wire cache to dependent services", async () => {
        const factory = new ServiceFactory();
        const services = await factory.createAll();
        
        // The same cache is passed to all dependent services
        const indexer = codebaseIndexerInstances[0];
        const hybridSearch = hybridSearchInstances[0];
        const symbolSearch = symbolSearchInstances[0];
        
        expect(indexer.cache).toBe(services.cache);
        expect(hybridSearch.cache).toBe(services.cache);
        expect(symbolSearch.cache).toBe(services.cache);
      });

      it("should pass server to indexer when provided", async () => {
        const mockServer = { sendProgress: vi.fn() };
        const factory = new ServiceFactory();
        await factory.createAll(mockServer);
        
        const indexer = codebaseIndexerInstances[0];
        expect(indexer.server).toBe(mockServer);
      });

      it("should pass null server when not provided", async () => {
        const factory = new ServiceFactory();
        await factory.createAll();
        
        const indexer = codebaseIndexerInstances[0];
        expect(indexer.server).toBeNull();
      });

      it("should load config only once during createAll", async () => {
        const factory = new ServiceFactory();
        await factory.createAll();
        
        // createAll calls getConfig, createEmbeddingProcessor (which calls getConfig),
        // createCache, createIndexer, createSearch, createSymbolSearch, etc.
        // All should use the cached config
        expect(mockLoadConfig).toHaveBeenCalledTimes(1);
      });
    });

    describe("error handling", () => {
      it("should propagate config loading errors", async () => {
        mockLoadConfig = vi.fn().mockRejectedValue(new Error("Config error"));
        
        const factory = new ServiceFactory();
        
        await expect(factory.createAll()).rejects.toThrow("Config error");
      });

      it("should propagate processor creation errors", async () => {
        mockCreateProcessor = vi.fn().mockRejectedValue(new Error("Processor error"));
        
        const factory = new ServiceFactory();
        
        await expect(factory.createAll()).rejects.toThrow("Processor error");
      });
    });

    describe("with config overrides", () => {
      it("should apply overrides to config", async () => {
        const factory = new ServiceFactory({
          configOverrides: { maxResults: 100 }
        });
        
        const services = await factory.createAll();
        
        expect(services.config.maxResults).toBe(100);
      });
    });
  });
});

describe.sequential("createServiceFactory", () => {
  beforeEach(() => {
    resetAllMocks();
  });

  it("should create ServiceFactory instance", () => {
    const factory = createServiceFactory();
    expect(factory).toBeInstanceOf(ServiceFactory);
  });

  it("should pass options to ServiceFactory", () => {
    const options = {
      workspaceDir: "/custom",
      configOverrides: { verbose: true }
    };
    
    const factory = createServiceFactory(options);
    
    expect(factory.options).toEqual(options);
  });

  it("should work without options", () => {
    const factory = createServiceFactory();
    expect(factory.options).toEqual({});
  });

  it("should create functional factory", async () => {
    const factory = createServiceFactory();
    const config = await factory.getConfig();
    
    expect(config).toBeDefined();
    expect(config.workspaceDir).toBe("/test/project");
  });
});

describe.sequential("ServiceFactory isolation", () => {
  beforeEach(() => {
    resetAllMocks();
  });

  it("should maintain separate config state per instance", async () => {
    mockLoadConfig
      .mockResolvedValueOnce({ config: { id: 1 }, warnings: [] })
      .mockResolvedValueOnce({ config: { id: 2 }, warnings: [] });
    
    const factory1 = new ServiceFactory();
    const factory2 = new ServiceFactory();
    
    const config1 = await factory1.getConfig();
    const config2 = await factory2.getConfig();
    
    expect(config1.id).toBe(1);
    expect(config2.id).toBe(2);
  });

  it("should not share cached config between instances", async () => {
    // Each factory should get its own config object from loadConfig
    // to ensure configOverrides don't cross-contaminate
    mockLoadConfig = vi.fn()
      .mockResolvedValueOnce({ config: { base: "config1" }, warnings: [] })
      .mockResolvedValueOnce({ config: { base: "config2" }, warnings: [] });
    
    const factory1 = new ServiceFactory({ configOverrides: { test: 1 } });
    const factory2 = new ServiceFactory({ configOverrides: { test: 2 } });
    
    const config1 = await factory1.getConfig();
    const config2 = await factory2.getConfig();
    
    // Each factory should have its own overrides applied to its own config
    expect(config1.test).toBe(1);
    expect(config2.test).toBe(2);
    // And their base configs should be different
    expect(config1.base).toBe("config1");
    expect(config2.base).toBe("config2");
  });

  it("should create independent service instances", async () => {
    const factory1 = new ServiceFactory();
    const factory2 = new ServiceFactory();
    
    const cache1 = await factory1.createCache();
    const cache2 = await factory2.createCache();
    
    expect(cache1).not.toBe(cache2);
    expect(embeddingsCacheInstances).toHaveLength(2);
  });
});

describe.sequential("edge cases", () => {
  beforeEach(() => {
    resetAllMocks();
  });

  it("should handle undefined workspaceDir", async () => {
    const factory = new ServiceFactory({ workspaceDir: undefined });
    await factory.getConfig();
    
    expect(mockLoadConfig).toHaveBeenCalledWith(undefined);
  });

  it("should handle missing workspaceDir (passes undefined)", async () => {
    // When workspaceDir is not in options, this.options.workspaceDir is undefined
    const factory = new ServiceFactory({});
    await factory.getConfig();
    
    expect(mockLoadConfig).toHaveBeenCalledWith(undefined);
  });

  it("should handle empty configOverrides", async () => {
    const factory = new ServiceFactory({ configOverrides: {} });
    const config = await factory.getConfig();
    
    // Original config values preserved
    expect(config.workspaceDir).toBe("/test/project");
  });

  it("should handle concurrent getConfig calls", async () => {
    let resolveConfig;
    mockLoadConfig = vi.fn().mockReturnValue(new Promise(resolve => {
      resolveConfig = resolve;
    }));
    
    const factory = new ServiceFactory();
    
    // Start multiple concurrent calls before resolving
    const promise1 = factory.getConfig();
    const promise2 = factory.getConfig();
    const promise3 = factory.getConfig();
    
    // Resolve the config
    resolveConfig({ config: { test: true }, warnings: [] });
    
    const [config1, config2, config3] = await Promise.all([promise1, promise2, promise3]);
    
    // All should get the same cached config
    expect(config1).toBe(config2);
    expect(config2).toBe(config3);
  });

  it("should allow null dependencies in create methods", async () => {
    const factory = new ServiceFactory();
    
    // These should not throw - null dependencies are valid
    await expect(factory.createIndexer(null, null)).resolves.toBeDefined();
    await expect(factory.createSearch(null, null)).resolves.toBeDefined();
    await expect(factory.createSymbolSearch(null)).resolves.toBeDefined();
  });

  it("should pass config to all created services", async () => {
    const factory = new ServiceFactory();
    const services = await factory.createAll();
    
    // Check that config was passed to services that need it
    const indexer = codebaseIndexerInstances[0];
    const hybridSearch = hybridSearchInstances[0];
    const symbolSearch = symbolSearchInstances[0];
    
    expect(indexer.config).toBe(services.config);
    expect(hybridSearch.config).toBe(services.config);
    expect(symbolSearch.config).toBe(services.config);
  });
});
