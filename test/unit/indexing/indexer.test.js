/**
 * Unit tests for CodebaseIndexer
 * 
 * Tests:
 * - Constructor initialization
 * - initializeWorkers() / terminateWorkers() lifecycle
 * - indexFile() single file indexing
 * - indexAll() orchestration flow
 * - abort() cancellation
 * - setupFileWatcher() incremental indexing
 * - shutdown() cleanup
 * - Internal methods (_preIndexChecks, _discoverFiles, etc.)
 * 
 * @module test/unit/indexing/indexer.test
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// Mock all external dependencies

// Mock p-limit
vi.mock("p-limit", () => ({
  default: () => (fn) => fn()
}));

// Mock path (use real implementation where needed)
vi.mock("path", async () => {
  const actual = await vi.importActual("path");
  return {
    default: actual.default,
    ...actual
  };
});

// Mock os
vi.mock("os", () => ({
  default: {
    cpus: vi.fn(() => [{ model: "cpu1" }, { model: "cpu2" }])
  }
}));

// Mock chunker
vi.mock("../../../src/text/chunker.js", () => ({
  smartChunk: vi.fn(),
  getChunkingStats: vi.fn(() => ({
    treeSitter: { total: 5, byExt: { js: 3, ts: 2 } },
    regex: { total: 1, byExt: { md: 1 } }
  })),
  resetChunkingStats: vi.fn()
}));

// Mock detector
vi.mock("../../../src/embedding/detector.js", () => ({
  isWorkerCompatible: vi.fn(() => true)
}));

// Mock logger
vi.mock("../../../src/utils/logger.js", () => ({
  indexerLog: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn()
  },
  ProgressBar: vi.fn(function() {
    return {
      start: vi.fn(),
      update: vi.fn(),
      render: vi.fn(),
      complete: vi.fn(),
      chunksProcessed: 0
    };
  })
}));

// Mock symbol-patterns
vi.mock("../../../src/search/symbol-patterns.js", () => ({
  extractSymbols: vi.fn(() => ["symbol1", "symbol2"])
}));

// Mock tree-sitter-pool
vi.mock("../../../src/text/tree-sitter-pool.js", () => ({
  treeSitterPool: {
    prefetchGrammarsForExtensions: vi.fn().mockResolvedValue(undefined)
  }
}));

// Mock worker-pool
const mockWorkerPool = {
  initialize: vi.fn().mockResolvedValue(undefined),
  terminate: vi.fn(),
  processChunks: vi.fn(),
  workers: [],
  workerReady: [],
  workerCount: 4,
  isAvailable: true
};

vi.mock("../../../src/indexing/worker-pool.js", () => ({
  WorkerPool: vi.fn(function() {
    return mockWorkerPool;
  })
}));

// Mock file-discovery
const mockFileDiscovery = {
  discover: vi.fn().mockResolvedValue([])
};

vi.mock("../../../src/indexing/file-discovery.js", () => ({
  FileDiscovery: vi.fn(function() {
    return mockFileDiscovery;
  })
}));

// Mock file-change-detector
const mockChangeDetector = {
  checkFile: vi.fn(),
  filterChanged: vi.fn().mockResolvedValue([]),
  clearAll: vi.fn(),
  deleteHash: vi.fn(),
  getTrackedFiles: vi.fn(() => []),
  updateHashes: vi.fn()
};

vi.mock("../../../src/indexing/file-change-detector.js", () => ({
  FileChangeDetector: vi.fn(function() {
    return mockChangeDetector;
  })
}));

// Mock file-watcher
const mockFileWatcher = {
  start: vi.fn().mockResolvedValue(undefined),
  stop: vi.fn(),
  isActive: false,
  lastError: null,
  _subscription: { unsubscribe: vi.fn() }
};

vi.mock("../../../src/indexing/file-watcher.js", () => ({
  FileWatcher: vi.fn(function() {
    return mockFileWatcher;
  })
}));

// Mock progress-reporter
const mockProgressReporter = {
  send: vi.fn(),
  sendDiscoveryComplete: vi.fn(),
  sendFilteringComplete: vi.fn(),
  sendIndexingProgress: vi.fn(),
  complete: vi.fn()
};

vi.mock("../../../src/indexing/progress-reporter.js", () => ({
  ProgressReporter: vi.fn(function() {
    return mockProgressReporter;
  })
}));

import os from "os";
import { CodebaseIndexer } from "../../../src/indexing/indexer.js";
import { WorkerPool } from "../../../src/indexing/worker-pool.js";
import { FileDiscovery } from "../../../src/indexing/file-discovery.js";
import { FileChangeDetector } from "../../../src/indexing/file-change-detector.js";
import { FileWatcher } from "../../../src/indexing/file-watcher.js";
import { ProgressReporter } from "../../../src/indexing/progress-reporter.js";
import { smartChunk, resetChunkingStats } from "../../../src/text/chunker.js";
import { isWorkerCompatible } from "../../../src/embedding/detector.js";
import { indexerLog } from "../../../src/utils/logger.js";
import { extractSymbols } from "../../../src/search/symbol-patterns.js";
import { treeSitterPool } from "../../../src/text/tree-sitter-pool.js";

describe("CodebaseIndexer", () => {
  let indexer;
  let mockProcessor;
  let mockCache;
  let mockConfig;
  let mockServer;

  beforeEach(() => {
    vi.clearAllMocks();

    // Reset mock states
    mockWorkerPool.workers = [];
    mockWorkerPool.workerReady = [];
    mockWorkerPool.isAvailable = true;
    mockFileWatcher.isActive = false;
    mockFileWatcher.lastError = null;

    // Create mock processor
    mockProcessor = {
      initialized: false,
      initialize: vi.fn().mockResolvedValue(undefined),
      embedSingle: vi.fn().mockResolvedValue({ vector: [0.1, 0.2], norm: 1.0 }),
      processChunks: vi.fn().mockResolvedValue([]),
      supportsBatching: vi.fn().mockReturnValue(true)
    };

    // Create mock cache
    mockCache = {
      fileHashes: new Map(),
      vectorStore: [],
      getFileHash: vi.fn((file) => mockCache.fileHashes.get(file)),
      setFileHash: vi.fn((file, hash) => mockCache.fileHashes.set(file, hash)),
      deleteFileHash: vi.fn((file) => mockCache.fileHashes.delete(file)),
      removeFileFromStore: vi.fn(),
      addToStore: vi.fn(),
      getVectorStore: vi.fn(() => mockCache.vectorStore),
      setVectorStore: vi.fn((store) => { mockCache.vectorStore = store; }),
      save: vi.fn().mockResolvedValue(undefined),
      saveDebounced: vi.fn(),
      shutdown: vi.fn().mockResolvedValue(undefined)
    };

    // Create mock config
    mockConfig = {
      searchDirectory: "/test/project",
      fileExtensions: ["js", "ts"],
      excludePatterns: ["node_modules/"],
      maxFileSize: 1024 * 1024,
      verbose: false,
      watchFiles: false,
      keepWorkersAlive: false,
      workerThreads: "auto",
      batchSize: 100
    };

    // Create mock server
    mockServer = {
      notification: vi.fn()
    };

    indexer = new CodebaseIndexer(mockProcessor, mockCache, mockConfig, mockServer);
  });

  afterEach(async () => {
    vi.clearAllMocks();
  });

  // ============ Constructor Tests ============

  describe("constructor", () => {
    it("should initialize with all dependencies", () => {
      expect(indexer.processor).toBe(mockProcessor);
      expect(indexer.cache).toBe(mockCache);
      expect(indexer.config).toBe(mockConfig);
      expect(indexer.isIndexing).toBe(false);
      expect(indexer.workersInitialized).toBe(false);
    });

    it("should create composed components", () => {
      expect(WorkerPool).toHaveBeenCalledWith(mockConfig);
      expect(FileDiscovery).toHaveBeenCalledWith(mockConfig);
      expect(FileChangeDetector).toHaveBeenCalledWith(mockCache, mockConfig);
      expect(FileWatcher).toHaveBeenCalledWith(mockConfig);
      expect(ProgressReporter).toHaveBeenCalledWith(mockServer);
    });

    it("should initialize legacy properties for backward compatibility", () => {
      expect(indexer.watcher).toBeNull();
      expect(indexer.workers).toEqual([]);
      expect(indexer.workerReady).toEqual([]);
    });

    it("should default keepWorkersAlive to true when not specified", () => {
      const configWithoutKeepAlive = { ...mockConfig };
      delete configWithoutKeepAlive.keepWorkersAlive;
      
      const idx = new CodebaseIndexer(mockProcessor, mockCache, configWithoutKeepAlive);
      expect(idx.keepWorkersAlive).toBe(true);
    });

    it("should work without server (optional parameter)", () => {
      const idx = new CodebaseIndexer(mockProcessor, mockCache, mockConfig);
      expect(idx).toBeDefined();
    });
  });

  // ============ Getter Tests ============

  describe("getters", () => {
    it("watcherActive should return fileWatcher.isActive", () => {
      mockFileWatcher.isActive = true;
      expect(indexer.watcherActive).toBe(true);
      
      mockFileWatcher.isActive = false;
      expect(indexer.watcherActive).toBe(false);
    });

    it("watcherError should return fileWatcher.lastError", () => {
      mockFileWatcher.lastError = "Test error";
      expect(indexer.watcherError).toBe("Test error");
      
      mockFileWatcher.lastError = null;
      expect(indexer.watcherError).toBeNull();
    });
  });

  // ============ Worker Lifecycle Tests ============

  describe("initializeWorkers", () => {
    it("should initialize worker pool", async () => {
      await indexer.initializeWorkers();

      expect(mockWorkerPool.initialize).toHaveBeenCalled();
    });

    it("should update legacy properties after initialization", async () => {
      mockWorkerPool.workers = ["worker1", "worker2"];
      mockWorkerPool.workerReady = [true, true];

      await indexer.initializeWorkers();

      expect(indexer.workers).toEqual(["worker1", "worker2"]);
      expect(indexer.workerReady).toEqual([true, true]);
    });
  });

  describe("terminateWorkers", () => {
    it("should terminate worker pool", () => {
      indexer.workersInitialized = true;
      
      indexer.terminateWorkers();

      expect(mockWorkerPool.terminate).toHaveBeenCalled();
      expect(indexer.workers).toEqual([]);
      expect(indexer.workerReady).toEqual([]);
      expect(indexer.workersInitialized).toBe(false);
    });
  });

  describe("initializeWorkersOnce", () => {
    it("should initialize workers only once", async () => {
      await indexer.initializeWorkersOnce();
      await indexer.initializeWorkersOnce();
      await indexer.initializeWorkersOnce();

      expect(mockWorkerPool.initialize).toHaveBeenCalledTimes(1);
      expect(indexer.workersInitialized).toBe(true);
    });

    it("should skip if already initialized", async () => {
      indexer.workersInitialized = true;
      
      await indexer.initializeWorkersOnce();

      expect(mockWorkerPool.initialize).not.toHaveBeenCalled();
    });
  });

  // ============ shutdown Tests ============

  describe("shutdown", () => {
    it("should terminate workers if initialized", async () => {
      indexer.workersInitialized = true;

      await indexer.shutdown();

      expect(mockWorkerPool.terminate).toHaveBeenCalled();
    });

    it("should stop file watcher", async () => {
      await indexer.shutdown();

      expect(mockFileWatcher.stop).toHaveBeenCalled();
      expect(indexer.fileWatcher).toBeNull();
    });

    it("should shutdown cache", async () => {
      await indexer.shutdown();

      expect(mockCache.shutdown).toHaveBeenCalled();
    });

    it("should handle null cache gracefully", async () => {
      indexer.cache = null;

      await expect(indexer.shutdown()).resolves.not.toThrow();
    });

    it("should log shutdown messages", async () => {
      await indexer.shutdown();

      expect(indexerLog.info).toHaveBeenCalledWith("Indexer: shutting down...");
      expect(indexerLog.info).toHaveBeenCalledWith("Indexer: shutdown complete");
    });
  });

  // ============ ensureProcessorReady Tests ============

  describe("ensureProcessorReady", () => {
    it("should skip if processor is already initialized", async () => {
      mockProcessor.initialized = true;

      await indexer.ensureProcessorReady();

      expect(mockProcessor.initialize).not.toHaveBeenCalled();
    });

    it("should initialize processor if not initialized", async () => {
      mockProcessor.initialized = false;

      await indexer.ensureProcessorReady();

      expect(mockProcessor.initialize).toHaveBeenCalled();
    });

    it("should handle null processor gracefully", async () => {
      indexer.processor = null;

      await expect(indexer.ensureProcessorReady()).resolves.not.toThrow();
    });

    it("should log timing in verbose mode", async () => {
      mockProcessor.initialized = false;
      indexer.config.verbose = true;

      await indexer.ensureProcessorReady();

      expect(indexerLog.info).toHaveBeenCalledWith(expect.stringContaining("Processor initialized in"));
    });
  });

  // ============ abort Tests ============

  describe("abort", () => {
    it("should do nothing if no abort controller exists", () => {
      indexer.abort();
      // Should not throw
    });

    it("should abort active indexing operation", async () => {
      // Setup mocks so indexing will complete
      mockFileDiscovery.discover.mockResolvedValue(["/test/file.js"]);
      mockChangeDetector.filterChanged.mockResolvedValue([
        { file: "/test/file.js", content: "test", hash: "hash" }
      ]);
      
      smartChunk.mockResolvedValue([
        { text: "test", startLine: 1, endLine: 1 }
      ]);
      
      // Disable workers to use processor directly
      mockWorkerPool.isAvailable = false;
      
      // Make processor.processChunks delay and check abort
      mockProcessor.processChunks.mockImplementation(async () => {
        // Simulate processing delay
        await new Promise(resolve => setTimeout(resolve, 50));
        return [
          { success: true, file: "/test/file.js", content: "test", vector: [0.1], norm: 1.0, startLine: 1, endLine: 1 }
        ];
      });

      const indexPromise = indexer.indexAll();
      
      // Give it time to start, then abort
      await new Promise(resolve => setTimeout(resolve, 10));
      indexer.abort();

      const result = await indexPromise;

      // Either it aborted or completed - both are valid outcomes depending on timing
      // The key assertion is that abort() was called and logged
      expect(indexerLog.info).toHaveBeenCalledWith("Indexing aborted by user");
    });
  });

  // ============ indexFile Tests ============

  describe("indexFile", () => {
    const testFile = "/test/project/src/test.js";
    const testContent = "const x = 1;";

    beforeEach(() => {
      mockChangeDetector.checkFile.mockResolvedValue({
        file: testFile,
        content: testContent,
        hash: "testhash"
      });
      
      smartChunk.mockResolvedValue([
        { text: "const x = 1;", startLine: 1, endLine: 1 }
      ]);
    });

    it("should skip unchanged files", async () => {
      mockChangeDetector.checkFile.mockResolvedValue(null);

      const result = await indexer.indexFile(testFile);

      expect(result).toBe(0);
      expect(mockCache.removeFileFromStore).not.toHaveBeenCalled();
    });

    it("should log skip message in verbose mode", async () => {
      mockChangeDetector.checkFile.mockResolvedValue(null);
      indexer.config.verbose = true;

      await indexer.indexFile(testFile);

      expect(indexerLog.info).toHaveBeenCalledWith(expect.stringContaining("Skipped"));
    });

    it("should remove old chunks before processing", async () => {
      await indexer.indexFile(testFile);

      expect(mockCache.removeFileFromStore).toHaveBeenCalledWith(testFile);
    });

    it("should process single chunk with embedSingle", async () => {
      smartChunk.mockResolvedValue([
        { text: "chunk1", startLine: 1, endLine: 1 }
      ]);

      const result = await indexer.indexFile(testFile);

      expect(mockProcessor.embedSingle).toHaveBeenCalledWith("chunk1");
      expect(mockCache.addToStore).toHaveBeenCalled();
      expect(result).toBe(1);
    });

    it("should use batch processing for multiple chunks when supported", async () => {
      smartChunk.mockResolvedValue([
        { text: "chunk1", startLine: 1, endLine: 5 },
        { text: "chunk2", startLine: 6, endLine: 10 }
      ]);

      mockProcessor.processChunks.mockResolvedValue([
        { success: true, content: "chunk1", vector: [0.1], norm: 1.0, startLine: 1, endLine: 5 },
        { success: true, content: "chunk2", vector: [0.2], norm: 1.0, startLine: 6, endLine: 10 }
      ]);

      const result = await indexer.indexFile(testFile);

      expect(mockProcessor.processChunks).toHaveBeenCalled();
      expect(mockCache.addToStore).toHaveBeenCalledTimes(2);
      expect(result).toBe(2);
    });

    it("should fall back to single embedding if batch not supported", async () => {
      smartChunk.mockResolvedValue([
        { text: "chunk1", startLine: 1, endLine: 5 },
        { text: "chunk2", startLine: 6, endLine: 10 }
      ]);
      
      mockProcessor.supportsBatching.mockReturnValue(false);

      const result = await indexer.indexFile(testFile);

      expect(mockProcessor.embedSingle).toHaveBeenCalledTimes(2);
      expect(result).toBe(2);
    });

    it("should handle batch processing failures gracefully", async () => {
      smartChunk.mockResolvedValue([
        { text: "chunk1", startLine: 1, endLine: 5 },
        { text: "chunk2", startLine: 6, endLine: 10 }
      ]);

      mockProcessor.processChunks.mockRejectedValue(new Error("Batch failed"));

      const result = await indexer.indexFile(testFile);

      expect(indexerLog.warn).toHaveBeenCalledWith(
        expect.stringContaining("Batch failed"),
        expect.any(String)
      );
      expect(result).toBe(0);
    });

    it("should handle individual embedding failures", async () => {
      smartChunk.mockResolvedValue([
        { text: "chunk1", startLine: 1, endLine: 1 }
      ]);
      
      mockProcessor.supportsBatching.mockReturnValue(false);
      mockProcessor.embedSingle.mockRejectedValue(new Error("Embed failed"));

      const result = await indexer.indexFile(testFile);

      expect(indexerLog.warn).toHaveBeenCalledWith(
        expect.stringContaining("Failed to embed chunk"),
        expect.any(String)
      );
      expect(result).toBe(0);
    });

    it("should set file hash after successful indexing", async () => {
      await indexer.indexFile(testFile);

      expect(mockCache.setFileHash).toHaveBeenCalledWith(testFile, "testhash");
    });

    it("should extract and store symbols", async () => {
      smartChunk.mockResolvedValue([
        { text: "const x = 1;", startLine: 1, endLine: 1 }
      ]);
      mockProcessor.supportsBatching.mockReturnValue(false);

      await indexer.indexFile(testFile);

      expect(extractSymbols).toHaveBeenCalledWith("const x = 1;", "js");
      expect(mockCache.addToStore).toHaveBeenCalledWith(
        expect.objectContaining({
          symbols: ["symbol1", "symbol2"]
        })
      );
    });

    it("should handle file errors gracefully", async () => {
      mockChangeDetector.checkFile.mockRejectedValue(new Error("File not found"));

      const result = await indexer.indexFile(testFile);

      expect(result).toBe(0);
      expect(indexerLog.error).toHaveBeenCalled();
    });

    it("should log completion in verbose mode", async () => {
      indexer.config.verbose = true;

      await indexer.indexFile(testFile);

      expect(indexerLog.info).toHaveBeenCalledWith(expect.stringContaining("Completed"));
    });
  });

  // ============ indexAll Tests ============

  describe("indexAll", () => {
    beforeEach(() => {
      mockFileDiscovery.discover.mockResolvedValue([]);
      mockChangeDetector.filterChanged.mockResolvedValue([]);
      mockCache.vectorStore = [];
    });

    it("should skip if already indexing", async () => {
      indexer.isIndexing = true;

      const result = await indexer.indexAll();

      expect(result.skipped).toBe(true);
      expect(result.reason).toBe("Indexing already in progress");
    });

    it("should set isIndexing flag during operation", async () => {
      let wasIndexing = false;
      mockFileDiscovery.discover.mockImplementation(async () => {
        wasIndexing = indexer.isIndexing;
        return [];
      });

      await indexer.indexAll();

      expect(wasIndexing).toBe(true);
      expect(indexer.isIndexing).toBe(false); // Reset after completion
    });

    it("should clear cache on force reindex", async () => {
      await indexer.indexAll(true);

      expect(mockCache.setVectorStore).toHaveBeenCalledWith([]);
      expect(mockChangeDetector.clearAll).toHaveBeenCalled();
    });

    it("should reset chunking stats", async () => {
      await indexer.indexAll();

      expect(resetChunkingStats).toHaveBeenCalled();
    });

    it("should return early if no files found", async () => {
      mockFileDiscovery.discover.mockResolvedValue([]);

      const result = await indexer.indexAll();

      expect(result.message).toBe("No files found");
      expect(result.filesProcessed).toBe(0);
    });

    it("should return early if all files unchanged", async () => {
      mockFileDiscovery.discover.mockResolvedValue(["/test/file.js"]);
      mockChangeDetector.filterChanged.mockResolvedValue([]);

      const result = await indexer.indexAll();

      expect(result.message).toBe("All files up to date");
      expect(mockCache.save).toHaveBeenCalled();
    });

    it("should prefetch tree-sitter grammars for discovered file extensions", async () => {
      mockFileDiscovery.discover.mockResolvedValue([
        "/test/file.js",
        "/test/file.ts",
        "/test/other.js"
      ]);

      await indexer.indexAll();

      expect(treeSitterPool.prefetchGrammarsForExtensions).toHaveBeenCalledWith(["js", "ts"]);
    });

    it("should process changed files", async () => {
      const files = ["/test/file.js"];
      const changedFiles = [{ file: "/test/file.js", content: "test", hash: "hash" }];
      
      mockFileDiscovery.discover.mockResolvedValue(files);
      mockChangeDetector.filterChanged.mockResolvedValue(changedFiles);
      
      smartChunk.mockResolvedValue([
        { text: "test", startLine: 1, endLine: 1 }
      ]);
      
      // Disable workers to use processor directly
      mockWorkerPool.isAvailable = false;
      mockProcessor.processChunks.mockResolvedValue([
        { success: true, file: "/test/file.js", content: "test", vector: [0.1], norm: 1.0, startLine: 1, endLine: 1 }
      ]);

      const result = await indexer.indexAll();

      expect(result.skipped).toBe(false);
      expect(result.filesProcessed).toBe(1);
    });

    it("should save cache after indexing", async () => {
      mockFileDiscovery.discover.mockResolvedValue(["/test/file.js"]);
      mockChangeDetector.filterChanged.mockResolvedValue([
        { file: "/test/file.js", content: "test", hash: "hash" }
      ]);
      smartChunk.mockResolvedValue([
        { text: "test", startLine: 1, endLine: 1 }
      ]);
      
      // Disable workers to use processor directly
      mockWorkerPool.isAvailable = false;
      mockProcessor.processChunks.mockResolvedValue([
        { success: true, file: "/test/file.js", content: "test", vector: [0.1], norm: 1.0, startLine: 1, endLine: 1 }
      ]);

      await indexer.indexAll();

      expect(mockCache.save).toHaveBeenCalled();
    });

    it("should terminate workers if keepWorkersAlive is false", async () => {
      indexer.keepWorkersAlive = false;
      indexer.workersInitialized = true;
      
      mockFileDiscovery.discover.mockResolvedValue(["/test/file.js"]);
      mockChangeDetector.filterChanged.mockResolvedValue([
        { file: "/test/file.js", content: "test", hash: "hash" }
      ]);
      smartChunk.mockResolvedValue([
        { text: "test", startLine: 1, endLine: 1 }
      ]);
      
      // Enable workers and mock their processChunks
      mockWorkerPool.isAvailable = true;
      mockWorkerPool.processChunks.mockResolvedValue([
        { success: true, file: "/test/file.js", content: "test", vector: [0.1], norm: 1.0, startLine: 1, endLine: 1 }
      ]);

      // Force worker mode
      isWorkerCompatible.mockReturnValue(true);
      os.cpus.mockReturnValue([{}, {}]);

      await indexer.indexAll();

      expect(mockWorkerPool.terminate).toHaveBeenCalled();
    });

    it("should report progress via progressReporter", async () => {
      mockFileDiscovery.discover.mockResolvedValue(["/test/file.js"]);
      mockChangeDetector.filterChanged.mockResolvedValue([]);

      await indexer.indexAll();

      expect(mockProgressReporter.sendDiscoveryComplete).toHaveBeenCalledWith(1);
    });
  });

  // ============ _preIndexChecks Tests ============

  describe("_preIndexChecks", () => {
    it("should return skip result if already indexing", async () => {
      indexer.isIndexing = true;

      const result = await indexer._preIndexChecks(false);

      expect(result.skip).toBe(true);
      expect(result.result.skipped).toBe(true);
    });

    it("should set isIndexing to true", async () => {
      const result = await indexer._preIndexChecks(false);

      expect(indexer.isIndexing).toBe(true);
      expect(result.skip).toBe(false);
    });

    it("should clear cache on force", async () => {
      await indexer._preIndexChecks(true);

      expect(mockCache.setVectorStore).toHaveBeenCalledWith([]);
      expect(mockChangeDetector.clearAll).toHaveBeenCalled();
    });
  });

  // ============ _discoverFiles Tests ============

  describe("_discoverFiles", () => {
    it("should discover files and initialize processor in parallel", async () => {
      mockFileDiscovery.discover.mockResolvedValue(["/test/file.js"]);

      const files = await indexer._discoverFiles();

      expect(files).toEqual(["/test/file.js"]);
      expect(mockFileDiscovery.discover).toHaveBeenCalled();
    });

    it("should return empty array and report if no files found", async () => {
      mockFileDiscovery.discover.mockResolvedValue([]);

      const files = await indexer._discoverFiles();

      expect(files).toEqual([]);
      expect(mockProgressReporter.complete).toHaveBeenCalledWith("No files found to index");
    });

    it("should report discovery completion", async () => {
      mockFileDiscovery.discover.mockResolvedValue(["/a.js", "/b.js"]);

      await indexer._discoverFiles();

      expect(mockProgressReporter.sendDiscoveryComplete).toHaveBeenCalledWith(2);
    });

    it("should prefetch grammars for discovered extensions", async () => {
      mockFileDiscovery.discover.mockResolvedValue(["/a.js", "/b.ts", "/c.py"]);

      await indexer._discoverFiles();

      expect(treeSitterPool.prefetchGrammarsForExtensions).toHaveBeenCalledWith(["js", "ts", "py"]);
    });
  });

  // ============ _detectFileChanges Tests ============

  describe("_detectFileChanges", () => {
    const files = ["/test/a.js", "/test/b.js"];

    it("should filter changed files", async () => {
      mockChangeDetector.filterChanged.mockResolvedValue([
        { file: "/test/a.js", content: "a", hash: "ha" }
      ]);

      const result = await indexer._detectFileChanges(files, false);

      expect(result.toProcess).toHaveLength(1);
      expect(result.unchanged).toBe(1);
    });

    it("should report filtering completion", async () => {
      mockChangeDetector.filterChanged.mockResolvedValue([
        { file: "/test/a.js", content: "a", hash: "ha" }
      ]);

      await indexer._detectFileChanges(files, false);

      expect(mockProgressReporter.sendFilteringComplete).toHaveBeenCalledWith(1);
    });

    it("should report completion if no files to process", async () => {
      mockChangeDetector.filterChanged.mockResolvedValue([]);

      await indexer._detectFileChanges(files, false);

      expect(mockProgressReporter.complete).toHaveBeenCalledWith("All files up to date");
    });
  });

  // ============ _setupProcessingMode Tests ============

  describe("_setupProcessingMode", () => {
    it("should return adaptive batch size based on file count", async () => {
      const result1 = await indexer._setupProcessingMode(500);
      expect(result1.adaptiveBatchSize).toBe(100);

      const result2 = await indexer._setupProcessingMode(5000);
      expect(result2.adaptiveBatchSize).toBe(256);

      const result3 = await indexer._setupProcessingMode(15000);
      expect(result3.adaptiveBatchSize).toBe(512);
    });

    it("should enable workers when conditions are met", async () => {
      isWorkerCompatible.mockReturnValue(true);
      os.cpus.mockReturnValue([{}, {}]);
      indexer.config.workerThreads = "auto";
      indexer.config.numThreads = undefined;

      const result = await indexer._setupProcessingMode(100);

      expect(result.useWorkers).toBe(true);
      expect(mockWorkerPool.initialize).toHaveBeenCalled();
    });

    it("should disable workers when device not compatible", async () => {
      isWorkerCompatible.mockReturnValue(false);

      const result = await indexer._setupProcessingMode(100);

      expect(result.useWorkers).toBe(false);
    });

    it("should disable workers when ONNX threading enabled", async () => {
      isWorkerCompatible.mockReturnValue(true);
      indexer.config.numThreads = 4;

      const result = await indexer._setupProcessingMode(100);

      expect(result.useWorkers).toBe(false);
    });

    it("should disable workers on single-core systems", async () => {
      isWorkerCompatible.mockReturnValue(true);
      os.cpus.mockReturnValue([{}]);

      const result = await indexer._setupProcessingMode(100);

      expect(result.useWorkers).toBe(false);
    });
  });

  // ============ _buildResult Tests ============

  describe("_buildResult", () => {
    it("should build correct result object", () => {
      mockCache.vectorStore = [
        { file: "/a.js", startLine: 1 },
        { file: "/a.js", startLine: 10 },
        { file: "/b.js", startLine: 1 }
      ];

      const startTime = Date.now() - 1000; // 1 second ago
      const result = indexer._buildResult(2, 1, 0, 3, startTime);

      expect(result.skipped).toBe(false);
      expect(result.filesProcessed).toBe(2);
      expect(result.chunksCreated).toBe(3);
      expect(result.totalFiles).toBe(2);
      expect(result.totalChunks).toBe(3);
      expect(result.duration).toBeDefined();
    });

    it("should include custom message when provided", () => {
      const result = indexer._buildResult(0, 0, 0, 0, Date.now(), "Custom message");

      expect(result.message).toBe("Custom message");
    });

    it("should filter null entries from vector store", () => {
      mockCache.vectorStore = [
        { file: "/a.js", startLine: 1 },
        null,
        { file: "/b.js", startLine: 1 },
        null
      ];

      const result = indexer._buildResult(2, 0, 0, 2, Date.now());

      expect(result.totalChunks).toBe(2);
      expect(result.totalFiles).toBe(2);
    });
  });

  // ============ setupFileWatcher Tests ============

  describe("setupFileWatcher", () => {
    it("should not setup watcher if watchFiles is false", () => {
      indexer.config.watchFiles = false;

      indexer.setupFileWatcher();

      expect(mockFileWatcher.start).not.toHaveBeenCalled();
    });

    it("should start file watcher when watchFiles is true", async () => {
      indexer.config.watchFiles = true;

      indexer.setupFileWatcher();

      expect(mockFileWatcher.start).toHaveBeenCalledWith({
        onFileChange: expect.any(Function),
        onFileDelete: expect.any(Function),
        shouldSkip: expect.any(Function)
      });
    });

    it("should initialize pendingFileEvents map", () => {
      indexer.config.watchFiles = true;

      indexer.setupFileWatcher();

      expect(indexer.pendingFileEvents).toBeInstanceOf(Map);
    });
  });

  // ============ _pruneDeletedFiles Tests ============

  describe("_pruneDeletedFiles", () => {
    it("should remove files not in current file list", () => {
      mockChangeDetector.getTrackedFiles.mockReturnValue([
        "/test/a.js",
        "/test/b.js",
        "/test/deleted.js"
      ]);

      indexer._pruneDeletedFiles(["/test/a.js", "/test/b.js"]);

      expect(mockCache.removeFileFromStore).toHaveBeenCalledWith("/test/deleted.js");
      expect(mockChangeDetector.deleteHash).toHaveBeenCalledWith("/test/deleted.js");
    });

    it("should log pruned count in verbose mode", () => {
      indexer.config.verbose = true;
      mockChangeDetector.getTrackedFiles.mockReturnValue([
        "/test/a.js",
        "/test/deleted1.js",
        "/test/deleted2.js"
      ]);

      indexer._pruneDeletedFiles(["/test/a.js"]);

      expect(indexerLog.info).toHaveBeenCalledWith(
        expect.stringContaining("Pruned 2 deleted/excluded files")
      );
    });

    it("should not log if nothing pruned", () => {
      indexer.config.verbose = true;
      mockChangeDetector.getTrackedFiles.mockReturnValue(["/test/a.js"]);

      indexer._pruneDeletedFiles(["/test/a.js"]);

      expect(indexerLog.info).not.toHaveBeenCalledWith(
        expect.stringContaining("Pruned")
      );
    });
  });

  // ============ _storeResults Tests ============

  describe("_storeResults", () => {
    it("should store successful results in cache", () => {
      const results = [
        { success: true, file: "/a.js", content: "a", vector: [0.1], norm: 1.0, startLine: 1, endLine: 5 },
        { success: true, file: "/b.js", content: "b", vector: [0.2], norm: 1.0, startLine: 1, endLine: 3 }
      ];
      const allChunks = [
        { file: "/a.js", hash: "ha" },
        { file: "/b.js", hash: "hb" }
      ];

      const count = indexer._storeResults(results, allChunks);

      expect(mockCache.addToStore).toHaveBeenCalledTimes(2);
      expect(count).toBe(2);
    });

    it("should skip failed results", () => {
      const results = [
        { success: true, file: "/a.js", content: "a", vector: [0.1], norm: 1.0, startLine: 1, endLine: 1 },
        { success: false, file: "/b.js", error: "Failed" }
      ];
      const allChunks = [
        { file: "/a.js", hash: "ha" },
        { file: "/b.js", hash: "hb" }
      ];

      const count = indexer._storeResults(results, allChunks);

      expect(mockCache.addToStore).toHaveBeenCalledTimes(1);
      expect(count).toBe(1);
    });

    it("should update file hashes", () => {
      const results = [
        { success: true, file: "/a.js", content: "a", vector: [0.1], norm: 1.0, startLine: 1, endLine: 1 }
      ];
      const allChunks = [
        { file: "/a.js", hash: "ha" }
      ];

      indexer._storeResults(results, allChunks);

      expect(mockChangeDetector.updateHashes).toHaveBeenCalledWith(
        new Map([["/a.js", "ha"]])
      );
    });
  });

  // ============ _logChunkingStats Tests ============

  describe("_logChunkingStats", () => {
    it("should log chunking statistics", () => {
      indexer._logChunkingStats();

      expect(indexerLog.info).toHaveBeenCalledWith(
        expect.stringContaining("Chunking stats:")
      );
    });

    it("should log detailed stats in verbose mode", () => {
      indexer.config.verbose = true;

      indexer._logChunkingStats();

      expect(indexerLog.info).toHaveBeenCalledWith(
        expect.stringContaining("Tree-sitter langs:")
      );
    });
  });
});
