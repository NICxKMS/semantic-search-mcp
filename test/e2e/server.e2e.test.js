/**
 * E2E Tests for MCP Server Lifecycle
 *
 * Tests the full MCP server lifecycle:
 * - Server startup
 * - Tool registration
 * - Request handling
 * - Graceful shutdown
 *
 * Uses manual mocking compatible with vitest forks pool.
 *
 * @module test/e2e/server.e2e.test
 */

import { describe, it, expect, vi, beforeEach, afterEach, beforeAll, afterAll } from 'vitest';
import fs from 'fs/promises';
import path from 'path';
import os from 'os';

// ============================================================================
// Test Fixtures
// ============================================================================

let tempDir;
let originalEnv;

beforeAll(async () => {
  // Create temp directory for test workspace
  tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'mcp-server-e2e-'));
  
  // Create a minimal test file
  await fs.mkdir(path.join(tempDir, 'src'), { recursive: true });
  await fs.writeFile(
    path.join(tempDir, 'src', 'index.js'),
    'export function main() { console.log("test"); }'
  );
  
  // Save original env
  originalEnv = { ...process.env };
});

afterAll(async () => {
  // Cleanup temp directory
  if (tempDir) {
    await fs.rm(tempDir, { recursive: true, force: true });
  }
  
  // Restore env
  process.env = originalEnv;
});

beforeEach(() => {
  vi.clearAllMocks();
});

// ============================================================================
// Tests: Tool Registration
// ============================================================================

describe('MCP Server Lifecycle', { timeout: 60000 }, () => {
  describe('Tool Registration', () => {
    it('should register all expected tools', async () => {
      const { registerTools } = await import('../../src/tools/registry.js');
      
      const mockServer = {
        tools: new Map(),
        registerTool: vi.fn((name, config, handler) => {
          mockServer.tools.set(name, { name, config, handler });
        }),
      };

      const mockDeps = createMockDependencies();
      registerTools(mockServer, mockDeps);

      // Should register all 5 tools
      expect(mockServer.registerTool).toHaveBeenCalledTimes(5);
      expect(mockServer.tools.has('smart_search')).toBe(true);
      expect(mockServer.tools.has('symbol_search')).toBe(true);
      expect(mockServer.tools.has('reindex_codebase')).toBe(true);
      expect(mockServer.tools.has('clear_index_cache')).toBe(true);
      expect(mockServer.tools.has('search_stats')).toBe(true);
    });

    it('should register smart_search with correct schema', async () => {
      const { registerTools } = await import('../../src/tools/registry.js');
      
      const mockServer = {
        tools: new Map(),
        registerTool: vi.fn((name, config, handler) => {
          mockServer.tools.set(name, { name, config, handler });
        }),
      };

      const mockDeps = createMockDependencies();
      registerTools(mockServer, mockDeps);

      const smartSearch = mockServer.tools.get('smart_search');
      expect(smartSearch.config.inputSchema.properties.query).toBeDefined();
      expect(smartSearch.config.inputSchema.properties.maxResults).toBeDefined();
      expect(smartSearch.config.inputSchema.required).toContain('query');
    });

    it('should register symbol_search with query parameter', async () => {
      const { registerTools } = await import('../../src/tools/registry.js');
      
      const mockServer = {
        tools: new Map(),
        registerTool: vi.fn((name, config, handler) => {
          mockServer.tools.set(name, { name, config, handler });
        }),
      };

      const mockDeps = createMockDependencies();
      registerTools(mockServer, mockDeps);

      const symbolSearch = mockServer.tools.get('symbol_search');
      expect(symbolSearch.config.inputSchema.properties.query).toBeDefined();
      expect(symbolSearch.config.inputSchema.required).toContain('query');
    });

    it('should register tools with handlers that are functions', async () => {
      const { registerTools } = await import('../../src/tools/registry.js');
      
      const mockServer = {
        tools: new Map(),
        registerTool: vi.fn((name, config, handler) => {
          mockServer.tools.set(name, { name, config, handler });
        }),
      };

      const mockDeps = createMockDependencies();
      registerTools(mockServer, mockDeps);

      for (const [, tool] of mockServer.tools) {
        expect(typeof tool.handler).toBe('function');
      }
    });
  });

  // ============================================================================
  // Tests: Request Handling
  // ============================================================================

  describe('Request Handling', () => {
    it('should handle smart_search requests', async () => {
      const { registerTools } = await import('../../src/tools/registry.js');
      
      const mockServer = {
        tools: new Map(),
        registerTool: vi.fn((name, config, handler) => {
          mockServer.tools.set(name, { name, config, handler });
        }),
      };

      const mockDeps = createMockDependencies();
      registerTools(mockServer, mockDeps);

      const handler = mockServer.tools.get('smart_search').handler;
      const result = await handler({ query: 'test query', maxResults: 5 });

      expect(result.content).toBeDefined();
      expect(result.content[0].type).toBe('text');
      expect(mockDeps.hybridSearch.search).toHaveBeenCalledWith('test query', 5);
    });

    it('should handle search_stats requests', async () => {
      const { registerTools } = await import('../../src/tools/registry.js');
      
      const mockServer = {
        tools: new Map(),
        registerTool: vi.fn((name, config, handler) => {
          mockServer.tools.set(name, { name, config, handler });
        }),
      };

      const mockDeps = createMockDependencies();
      registerTools(mockServer, mockDeps);

      const handler = mockServer.tools.get('search_stats').handler;
      const result = await handler({});

      expect(result.content).toBeDefined();
      expect(mockDeps.searchStats.getStats).toHaveBeenCalled();
    });

    it('should handle rate limiting on search', async () => {
      const { registerTools } = await import('../../src/tools/registry.js');
      
      const mockServer = {
        tools: new Map(),
        registerTool: vi.fn((name, config, handler) => {
          mockServer.tools.set(name, { name, config, handler });
        }),
      };

      // Create rate limiter that is exhausted
      const mockDeps = createMockDependencies({
        searchRateLimiter: {
          check: vi.fn(() => false),
          remaining: vi.fn(() => 0),
        },
      });
      registerTools(mockServer, mockDeps);

      const handler = mockServer.tools.get('smart_search').handler;
      const result = await handler({ query: 'test' });

      expect(result.isError).toBe(true);
      expect(result.content[0].text).toContain('Rate limit');
    });

    it('should handle search errors gracefully', async () => {
      const { registerTools } = await import('../../src/tools/registry.js');
      
      const mockServer = {
        tools: new Map(),
        registerTool: vi.fn((name, config, handler) => {
          mockServer.tools.set(name, { name, config, handler });
        }),
      };

      const mockDeps = createMockDependencies({
        hybridSearch: {
          search: vi.fn().mockRejectedValue(new Error('Search failed')),
          formatResults: vi.fn(),
        },
      });
      registerTools(mockServer, mockDeps);

      const handler = mockServer.tools.get('smart_search').handler;
      const result = await handler({ query: 'test' });

      expect(result.isError).toBe(true);
      expect(result.content[0].text).toContain('❌');
    });

    it('should handle reindex_codebase requests', async () => {
      const { registerTools } = await import('../../src/tools/registry.js');
      
      const mockServer = {
        tools: new Map(),
        registerTool: vi.fn((name, config, handler) => {
          mockServer.tools.set(name, { name, config, handler });
        }),
      };

      const mockDeps = createMockDependencies();
      registerTools(mockServer, mockDeps);

      const handler = mockServer.tools.get('reindex_codebase').handler;
      const result = await handler({});

      expect(result.content).toBeDefined();
      expect(mockDeps.indexer.indexAll).toHaveBeenCalled();
    });

    it('should handle clear_index_cache requests', async () => {
      const { registerTools } = await import('../../src/tools/registry.js');
      
      const mockServer = {
        tools: new Map(),
        registerTool: vi.fn((name, config, handler) => {
          mockServer.tools.set(name, { name, config, handler });
        }),
      };

      const mockDeps = createMockDependencies();
      registerTools(mockServer, mockDeps);

      const handler = mockServer.tools.get('clear_index_cache').handler;
      const result = await handler({});

      expect(result.content).toBeDefined();
      expect(mockDeps.cacheClearer.execute).toHaveBeenCalled();
    });

    it('should handle symbol_search requests', async () => {
      const { registerTools } = await import('../../src/tools/registry.js');
      
      const mockServer = {
        tools: new Map(),
        registerTool: vi.fn((name, config, handler) => {
          mockServer.tools.set(name, { name, config, handler });
        }),
      };

      const mockDeps = createMockDependencies();
      registerTools(mockServer, mockDeps);

      const handler = mockServer.tools.get('symbol_search').handler;
      const result = await handler({ pattern: 'main', maxResults: 10 });

      expect(result.content).toBeDefined();
      expect(mockDeps.symbolSearch.search).toHaveBeenCalled();
    });

    it('should use default maxResults from config when not provided', async () => {
      const { registerTools } = await import('../../src/tools/registry.js');
      
      const mockServer = {
        tools: new Map(),
        registerTool: vi.fn((name, config, handler) => {
          mockServer.tools.set(name, { name, config, handler });
        }),
      };

      const mockDeps = createMockDependencies({
        config: { maxResults: 15 },
      });
      registerTools(mockServer, mockDeps);

      const handler = mockServer.tools.get('smart_search').handler;
      await handler({ query: 'test' });

      expect(mockDeps.hybridSearch.search).toHaveBeenCalledWith('test', 15);
    });
  });

  // ============================================================================
  // Tests: Graceful Shutdown
  // ============================================================================

  describe('Graceful Shutdown', () => {
    it('should track shutdown state', async () => {
      const { getShutdownState, setShutdownState } = await import('../../src/core/shutdown.js');
      
      setShutdownState(false);
      expect(getShutdownState()).toBe(false);
      
      setShutdownState(true);
      expect(getShutdownState()).toBe(true);
      
      // Reset for other tests
      setShutdownState(false);
    });

    it('should create a shutdown handler', async () => {
      const { createShutdownHandler, setShutdownState } = await import('../../src/core/shutdown.js');
      setShutdownState(false);
      
      const mockDeps = {
        indexer: {
          watcher: null,
          terminateWorkers: vi.fn(),
        },
        cache: {
          flushPendingSave: vi.fn().mockResolvedValue(undefined),
        },
      };

      const handler = createShutdownHandler(mockDeps);
      expect(typeof handler).toBe('function');
    });

    it('should handle shutdown with watcher cleanup', async () => {
      const { createShutdownHandler, setShutdownState } = await import('../../src/core/shutdown.js');
      setShutdownState(false);
      
      const unsubscribeSpy = vi.fn().mockResolvedValue(undefined);
      const mockDeps = {
        indexer: {
          watcher: {
            unsubscribe: unsubscribeSpy,
          },
          terminateWorkers: vi.fn(),
        },
        cache: {
          flushPendingSave: vi.fn().mockResolvedValue(undefined),
        },
      };

      const handler = createShutdownHandler(mockDeps);
      
      // Mock process.exit to prevent test from exiting
      const exitSpy = vi.spyOn(process, 'exit').mockImplementation(() => {});
      
      await handler('SIGTERM');

      // Watcher unsubscribe was called (handler sets watcher to null after)
      expect(unsubscribeSpy).toHaveBeenCalled();
      expect(mockDeps.indexer.terminateWorkers).toHaveBeenCalled();
      expect(mockDeps.cache.flushPendingSave).toHaveBeenCalled();
      expect(exitSpy).toHaveBeenCalledWith(0);

      exitSpy.mockRestore();
      setShutdownState(false);
    });

    it('should prevent duplicate shutdowns', async () => {
      const { createShutdownHandler, setShutdownState } = await import('../../src/core/shutdown.js');
      setShutdownState(false);
      
      const mockDeps = {
        indexer: {
          watcher: null,
          terminateWorkers: vi.fn(),
        },
        cache: {
          flushPendingSave: vi.fn().mockResolvedValue(undefined),
        },
      };

      const handler = createShutdownHandler(mockDeps);
      const exitSpy = vi.spyOn(process, 'exit').mockImplementation(() => {});

      // First shutdown
      await handler('SIGTERM');
      expect(exitSpy).toHaveBeenCalledTimes(1);

      // Second shutdown should be ignored (state already set)
      await handler('SIGINT');
      expect(exitSpy).toHaveBeenCalledTimes(1);

      exitSpy.mockRestore();
      setShutdownState(false);
    });

    it('should handle shutdown errors gracefully', async () => {
      const { createShutdownHandler, setShutdownState } = await import('../../src/core/shutdown.js');
      setShutdownState(false);
      
      const mockDeps = {
        indexer: {
          watcher: {
            unsubscribe: vi.fn().mockRejectedValue(new Error('Cleanup failed')),
          },
          terminateWorkers: vi.fn(),
        },
        cache: {
          flushPendingSave: vi.fn().mockResolvedValue(undefined),
        },
      };

      const handler = createShutdownHandler(mockDeps);
      const exitSpy = vi.spyOn(process, 'exit').mockImplementation(() => {});

      // Should not throw
      await expect(handler('SIGTERM')).resolves.not.toThrow();
      expect(exitSpy).toHaveBeenCalledWith(0);

      exitSpy.mockRestore();
      setShutdownState(false);
    });

    it('should setup shutdown handlers via setupShutdown', async () => {
      const { setupShutdown, setShutdownState } = await import('../../src/core/shutdown.js');
      setShutdownState(false);
      
      const mockDeps = {
        indexer: {
          watcher: null,
          terminateWorkers: vi.fn(),
        },
        cache: {
          flushPendingSave: vi.fn().mockResolvedValue(undefined),
        },
      };

      const handler = setupShutdown(mockDeps);
      expect(typeof handler).toBe('function');
      
      setShutdownState(false);
    });
  });

  // ============================================================================
  // Tests: Server Module Exports
  // ============================================================================

  describe('Server Module Exports', () => {
    it('should export getIndexingState function', async () => {
      const server = await import('../../src/server.js');
      expect(typeof server.getIndexingState).toBe('function');
    });

    it('should export createServer function', async () => {
      const server = await import('../../src/server.js');
      expect(typeof server.createServer).toBe('function');
    });

    it('should export initialize function', async () => {
      const server = await import('../../src/server.js');
      expect(typeof server.initialize).toBe('function');
    });

    it('should export startBackgroundIndexing function', async () => {
      const server = await import('../../src/server.js');
      expect(typeof server.startBackgroundIndexing).toBe('function');
    });

    it('should export main function', async () => {
      const server = await import('../../src/server.js');
      expect(typeof server.main).toBe('function');
    });

    it('should export RateLimiter class', async () => {
      const server = await import('../../src/server.js');
      expect(server.RateLimiter).toBeDefined();
    });

    it('getIndexingState should return state object', async () => {
      const { getIndexingState } = await import('../../src/server.js');
      const state = getIndexingState();
      
      expect(state).toHaveProperty('complete');
      expect(state).toHaveProperty('error');
      expect(typeof state.complete).toBe('boolean');
    });
  });
});

// ============================================================================
// Helper Functions
// ============================================================================

/**
 * Creates mock dependencies for tool registration
 * @param {Object} overrides - Override specific mock behaviors
 * @returns {Object} Complete mock dependencies object
 */
function createMockDependencies(overrides = {}) {
  const mockVectorStore = [
    { file: '/project/src/index.js', content: 'export function main() {}', vector: new Float32Array(384), type: 'function' },
    { file: '/project/src/utils.js', content: 'export const helper = () => {}', vector: new Float32Array(384), type: 'function' },
  ];

  const mockCache = {
    getVectorStore: vi.fn(() => mockVectorStore),
    fileHashes: new Map([
      ['/project/src/index.js', 'hash1'],
      ['/project/src/utils.js', 'hash2'],
    ]),
    clear: vi.fn().mockResolvedValue(undefined),
    isSaving: false,
    pendingSave: null,
    flushPendingSave: vi.fn().mockResolvedValue(undefined),
    ...overrides.cache,
  };

  const mockConfig = {
    searchDirectory: '/project',
    cacheDirectory: '/project/.cache',
    embeddingModel: 'Xenova/all-MiniLM-L6-v2',
    device: 'cpu',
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
      message: 'Indexed 3 files',
    }),
    terminateWorkers: vi.fn(),
    watcher: null,
    ...overrides.indexer,
  };

  const mockHybridSearch = {
    search: vi.fn().mockResolvedValue({
      results: [
        { file: '/project/src/index.js', content: 'export function main() {}', score: 0.95 },
        { file: '/project/src/utils.js', content: 'export const helper = () => {}', score: 0.85 },
      ],
      message: null,
    }),
    formatResults: vi.fn((results) => {
      return results.map((r, i) => `${i + 1}. ${r.file} (${r.score})`).join('\n');
    }),
    ...overrides.hybridSearch,
  };

  const mockSymbolSearch = {
    search: vi.fn().mockResolvedValue([
      { name: 'main', type: 'function', file: '/project/src/index.js', line: 1 },
    ]),
    formatResults: vi.fn((results) => {
      return results.map((r) => `${r.type} ${r.name} at ${r.file}:${r.line}`).join('\n');
    }),
    ...overrides.symbolSearch,
  };

  const mockCacheClearer = {
    execute: vi.fn().mockResolvedValue({
      success: true,
      message: 'Cache cleared successfully.',
      cacheDirectory: '/project/.cache',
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
      estimatedMemoryMB: '0.01',
      topFiles: [{ file: 'src/index.js', chunks: 1 }],
      extensions: [{ ext: 'js', chunks: 3 }],
    })),
    formatStats: vi.fn(() => 'Mock stats output'),
    ...overrides.searchStats,
  };

  const mockSearchRateLimiter = {
    check: vi.fn(() => true),
    remaining: vi.fn(() => 100),
    ...overrides.searchRateLimiter,
  };

  const mockIndexRateLimiter = {
    check: vi.fn(() => true),
    remaining: vi.fn(() => 20),
    ...overrides.indexRateLimiter,
  };

  return {
    config: mockConfig,
    cache: mockCache,
    indexer: mockIndexer,
    hybridSearch: mockHybridSearch,
    symbolSearch: mockSymbolSearch,
    cacheClearer: mockCacheClearer,
    searchStats: mockSearchStats,
    searchRateLimiter: mockSearchRateLimiter,
    indexRateLimiter: mockIndexRateLimiter,
  };
}
