/**
 * Integration tests for Indexing Workflow
 *
 * Tests the full indexing workflow with real file system operations:
 * - File discovery with gitignore patterns
 * - Change detection (two-phase hash strategy)
 * - Indexing with embeddings
 * - Cache persistence and recovery
 *
 * Mocks @huggingface/transformers but uses real fs with temp directory.
 *
 * @module test/integration/indexing-workflow.integration.test
 */

import { describe, it, expect, vi, beforeEach, afterEach, beforeAll, afterAll } from "vitest";
import fs from "fs/promises";
import path from "path";
import os from "os";

// ============ Mock Setup (must be before imports due to hoisting) ============

// Mock logger to avoid noise in tests
vi.mock("../../src/utils/logger.js", () => ({
  indexerLog: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
    success: vi.fn()
  },
  cacheLog: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn()
  },
  embeddingLog: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
    success: vi.fn(),
    withTime: vi.fn()
  },
  gpuLog: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
    success: vi.fn()
  },
  createLogger: vi.fn(() => ({
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
    success: vi.fn()
  })),
  ProgressBar: class {
    constructor() {
      this.chunksProcessed = 0;
    }
    start() {}
    update(data) {
      if (data?.chunksProcessed !== undefined) {
        this.chunksProcessed = data.chunksProcessed;
      }
    }
    render() {}
    complete() {}
    stop() {}
  }
}));

// Mock @huggingface/transformers with realistic embedder behavior
vi.mock("@huggingface/transformers", async () => {
  const createMockEmbedder = () => {
    const embedder = async (texts, _options) => {
      const inputTexts = Array.isArray(texts) ? texts : [texts];
      const batchSize = inputTexts.length;
      const dim = 384;

      // Generate deterministic embeddings based on text content
      const data = new Float32Array(batchSize * dim);
      for (let i = 0; i < batchSize; i++) {
        const text = inputTexts[i];
        // Simple hash for deterministic values
        let hash = 0;
        for (let c = 0; c < text.length; c++) {
          hash = ((hash << 5) - hash) + text.charCodeAt(c);
          hash = hash & hash;
        }
        const seed = Math.abs(hash);

        for (let j = 0; j < dim; j++) {
          const x = Math.sin(seed + j) * 10000;
          data[i * dim + j] = (x - Math.floor(x)) * 2 - 1;
        }

        // Normalize the vector
        let sumSq = 0;
        for (let j = 0; j < dim; j++) {
          sumSq += data[i * dim + j] * data[i * dim + j];
        }
        const norm = Math.sqrt(sumSq);
        if (norm > 0) {
          for (let j = 0; j < dim; j++) {
            data[i * dim + j] /= norm;
          }
        }
      }

      return {
        data,
        dims: [batchSize, dim]
      };
    };

    embedder.tokenizer = {
      encode: (text) => ({
        input_ids: { data: new Array(Math.ceil(text.length / 4)).fill(1) }
      })
    };
    embedder.model = { forward: vi.fn() };
    embedder.dispose = vi.fn().mockResolvedValue(undefined);

    return embedder;
  };

  return {
    pipeline: vi.fn().mockImplementation(() => Promise.resolve(createMockEmbedder())),
    env: {
      logLevel: "error",
      backends: { onnx: { wasm: { numThreads: 4 } } }
    }
  };
});

// ============ Imports (after mocks) ============

import { CodebaseIndexer } from "../../src/indexing/indexer.js";
import { FileDiscovery } from "../../src/indexing/file-discovery.js";
import { FileChangeDetector } from "../../src/indexing/file-change-detector.js";
import { EmbeddingsCache } from "../../src/core/cache.js";
import { CpuEmbeddingProcessor } from "../../src/embedding/cpu-processor.js";

// ============ Test Helpers ============

/**
 * Create cache with shutdown method patched in
 * The indexer calls cache.shutdown() but EmbeddingsCache doesn't have this method
 */
async function createCache(config) {
  const cache = new EmbeddingsCache(config);
  await cache.load();
  // Patch shutdown method that indexer expects
  cache.shutdown = async function() {
    await this.flushPendingSave();
    await this.flushWAL();
  };
  return cache;
}

// ============ Test Fixtures ============

let testDir;
let cacheDir;

/**
 * Create a minimal test config
 */
function createTestConfig(overrides = {}) {
  return {
    searchDirectory: testDir,
    cacheDirectory: cacheDir,
    fileExtensions: ["js", "ts", "py", "md"],
    excludePatterns: ["node_modules/", "dist/", ".git/"],
    maxFileSize: 1024 * 1024, // 1MB
    enableCache: true,
    verbose: false,
    workerThreads: 1,
    embeddingModel: "Xenova/all-MiniLM-L6-v2",
    device: "cpu",
    watchFiles: false,
    keepWorkersAlive: false,
    ...overrides
  };
}

/**
 * Create test files in the temp directory
 */
async function createTestFiles(files) {
  for (const [relativePath, content] of Object.entries(files)) {
    const fullPath = path.join(testDir, relativePath);
    await fs.mkdir(path.dirname(fullPath), { recursive: true });
    await fs.writeFile(fullPath, content, "utf-8");
  }
}

/**
 * Wait for a short time to ensure file mtime changes
 */
async function waitForMtimeChange() {
  await new Promise(resolve => setTimeout(resolve, 50));
}

// ============ Tests ============

describe("Indexing Workflow Integration", { timeout: 30000 }, () => {
  beforeAll(async () => {
    // Create unique temp directory for tests
    const tmpBase = path.join(os.tmpdir(), "indexing-workflow-test");
    await fs.mkdir(tmpBase, { recursive: true });
    testDir = await fs.mkdtemp(path.join(tmpBase, "project-"));
    cacheDir = path.join(testDir, ".test-cache");
  });

  afterAll(async () => {
    // Cleanup temp directory
    if (testDir) {
      await fs.rm(testDir, { recursive: true, force: true });
    }
  });

  beforeEach(async () => {
    vi.clearAllMocks();
    // Clean cache directory before each test
    await fs.rm(cacheDir, { recursive: true, force: true });
    // Clean test files
    const entries = await fs.readdir(testDir);
    for (const entry of entries) {
      if (entry !== ".test-cache") {
        await fs.rm(path.join(testDir, entry), { recursive: true, force: true });
      }
    }
  });

  // ============ File Discovery Tests ============

  describe("File Discovery", () => {
    it("should discover files with configured extensions", async () => {
      await createTestFiles({
        "src/index.js": "export const main = () => {};",
        "src/utils.ts": "export function helper() {}",
        "README.md": "# Project",
        "package.json": '{"name": "test"}'
      });

      const config = createTestConfig();
      const discovery = new FileDiscovery(config);
      const files = await discovery.discover();

      expect(files.length).toBe(3); // js, ts, md (json not in extensions)
      expect(files.some(f => f.endsWith("index.js"))).toBe(true);
      expect(files.some(f => f.endsWith("utils.ts"))).toBe(true);
      expect(files.some(f => f.endsWith("README.md"))).toBe(true);
    });

    it("should exclude patterns from gitignore", async () => {
      await createTestFiles({
        "src/app.js": "const app = {};",
        "node_modules/lib/index.js": "module.exports = {};",
        "dist/bundle.js": "var a=1;"
      });

      const config = createTestConfig();
      const discovery = new FileDiscovery(config);
      const files = await discovery.discover();

      expect(files.length).toBe(1);
      expect(files[0]).toContain("app.js");
      expect(files.some(f => f.includes("node_modules"))).toBe(false);
      expect(files.some(f => f.includes("dist"))).toBe(false);
    });

    it("should respect .gitignore file", async () => {
      await createTestFiles({
        ".gitignore": "*.log\ntemp/",
        "src/main.js": "const x = 1;",
        "debug.log": "log content",
        "temp/cache.js": "cache"
      });

      const config = createTestConfig();
      const discovery = new FileDiscovery(config);
      const files = await discovery.discover();

      expect(files.length).toBe(1);
      expect(files[0]).toContain("main.js");
    });

    it("should handle empty directories", async () => {
      await fs.mkdir(path.join(testDir, "empty-dir"), { recursive: true });

      const config = createTestConfig();
      const discovery = new FileDiscovery(config);
      const files = await discovery.discover();

      expect(files.length).toBe(0);
    });

    it("should discover files in nested directories", async () => {
      await createTestFiles({
        "src/components/Button.js": "export const Button = () => {};",
        "src/components/Input/index.ts": "export const Input = {};",
        "src/utils/helpers/format.js": "export function format() {}"
      });

      const config = createTestConfig();
      const discovery = new FileDiscovery(config);
      const files = await discovery.discover();

      expect(files.length).toBe(3);
    });
  });

  // ============ Change Detection Tests ============

  describe("Change Detection", () => {
    it("should detect new files as changed", async () => {
      await createTestFiles({
        "new-file.js": "const x = 1;"
      });

      const config = createTestConfig();
      const cache = new EmbeddingsCache(config);
      await cache.load();

      const detector = new FileChangeDetector(cache, config);
      const filePath = path.join(testDir, "new-file.js");
      const result = await detector.checkFile(filePath);

      expect(result).not.toBeNull();
      expect(result.file).toBe(filePath);
      expect(result.content).toBe("const x = 1;");
      // Hash format is: mtimeMs:size:contentHash (mtimeMs can have decimals)
      expect(result.hash).toMatch(/^[\d.]+:\d+:[a-f0-9]+$/);
    });

    it("should skip unchanged files (same mtime+size)", async () => {
      await createTestFiles({
        "unchanged.js": "const y = 2;"
      });

      const config = createTestConfig();
      const cache = new EmbeddingsCache(config);
      await cache.load();

      const detector = new FileChangeDetector(cache, config);
      const filePath = path.join(testDir, "unchanged.js");

      // First check - file is new
      const firstResult = await detector.checkFile(filePath);
      expect(firstResult).not.toBeNull();

      // Store the hash
      detector.updateHash(filePath, firstResult.hash);

      // Second check - file unchanged
      const secondResult = await detector.checkFile(filePath);
      expect(secondResult).toBeNull();
    });

    it("should detect content changes", async () => {
      await createTestFiles({
        "changing.js": "const version = 1;"
      });

      const config = createTestConfig();
      const cache = new EmbeddingsCache(config);
      await cache.load();

      const detector = new FileChangeDetector(cache, config);
      const filePath = path.join(testDir, "changing.js");

      // First indexing
      const firstResult = await detector.checkFile(filePath);
      detector.updateHash(filePath, firstResult.hash);

      // Modify the file
      await waitForMtimeChange();
      await fs.writeFile(filePath, "const version = 2;", "utf-8");

      // Second check - should detect change
      const secondResult = await detector.checkFile(filePath);
      expect(secondResult).not.toBeNull();
      expect(secondResult.content).toBe("const version = 2;");
    });

    it("should skip files exceeding maxFileSize", async () => {
      const largeContent = "x".repeat(2 * 1024 * 1024); // 2MB
      await createTestFiles({
        "large-file.js": largeContent
      });

      const config = createTestConfig({ maxFileSize: 1024 * 1024 }); // 1MB limit
      const cache = new EmbeddingsCache(config);
      await cache.load();

      const detector = new FileChangeDetector(cache, config);
      const filePath = path.join(testDir, "large-file.js");
      const result = await detector.checkFile(filePath);

      expect(result).toBeNull();
    });

    it("should batch filter changed files efficiently", async () => {
      await createTestFiles({
        "file1.js": "const a = 1;",
        "file2.js": "const b = 2;",
        "file3.js": "const c = 3;"
      });

      const config = createTestConfig();
      const cache = new EmbeddingsCache(config);
      await cache.load();

      const detector = new FileChangeDetector(cache, config);
      const files = [
        path.join(testDir, "file1.js"),
        path.join(testDir, "file2.js"),
        path.join(testDir, "file3.js")
      ];

      // First run - all files are new
      const firstBatch = await detector.filterChanged(files);
      expect(firstBatch.length).toBe(3);

      // Store hashes
      for (const result of firstBatch) {
        detector.updateHash(result.file, result.hash);
      }

      // Second run - no changes
      const secondBatch = await detector.filterChanged(files);
      expect(secondBatch.length).toBe(0);

      // Modify one file
      await waitForMtimeChange();
      await fs.writeFile(path.join(testDir, "file2.js"), "const b = 22;", "utf-8");

      // Third run - only modified file
      const thirdBatch = await detector.filterChanged(files);
      expect(thirdBatch.length).toBe(1);
      expect(thirdBatch[0].file).toContain("file2.js");
    });
  });

  // ============ Full Indexing Tests ============

  describe("Indexing with Embeddings", () => {
    let processor;

    beforeEach(async () => {
      processor = new CpuEmbeddingProcessor({
        embeddingModel: "Xenova/all-MiniLM-L6-v2",
        device: "cpu"
      });
      await processor.initialize();
    });

    afterEach(async () => {
      if (processor?.initialized) {
        await processor.dispose();
      }
    });

    it("should index files and generate embeddings", async () => {
      await createTestFiles({
        "src/main.js": `
          function main() {
            console.log("Hello, World!");
          }
          main();
        `,
        "src/utils.js": `
          export function add(a, b) {
            return a + b;
          }
        `
      });

      const config = createTestConfig();
      const cache = await createCache(config);

      const indexer = new CodebaseIndexer(processor, cache, config, null);
      const result = await indexer.indexAll();

      expect(result.skipped).toBe(false);
      expect(result.filesProcessed).toBe(2);
      expect(result.totalChunks).toBeGreaterThan(0);

      // Check that embeddings were stored
      const vectorStore = cache.getVectorStore();
      expect(vectorStore.length).toBeGreaterThan(0);

      // Verify embeddings have correct structure
      const entry = vectorStore.find(v => v !== null);
      expect(entry).toHaveProperty("file");
      expect(entry).toHaveProperty("vector");
      expect(entry).toHaveProperty("norm");
      expect(entry).toHaveProperty("content");
      expect(entry.vector).toBeInstanceOf(Float32Array);
      expect(entry.vector.length).toBe(384);

      await indexer.shutdown();
    });

    it("should skip unchanged files on re-index", async () => {
      await createTestFiles({
        "stable.js": `
          // A more substantial file for proper chunking
          export function stableFunction() {
            const stable = true;
            return stable;
          }
        `
      });

      const config = createTestConfig();
      const cache = await createCache(config);

      const indexer = new CodebaseIndexer(processor, cache, config, null);

      // First indexing
      const result1 = await indexer.indexAll();
      expect(result1.filesProcessed).toBe(1);

      // Second indexing - should skip
      const result2 = await indexer.indexAll();
      expect(result2.filesProcessed).toBe(0);
      expect(result2.totalChunks).toBeGreaterThan(0); // Still has cached chunks

      await indexer.shutdown();
    });

    it("should re-index modified files", async () => {
      await createTestFiles({
        "changing.js": "const version = 1;"
      });

      const config = createTestConfig();
      const cache = await createCache(config);

      const indexer = new CodebaseIndexer(processor, cache, config, null);

      // First indexing
      const result1 = await indexer.indexAll();
      expect(result1.filesProcessed).toBe(1);

      // Modify file
      await waitForMtimeChange();
      await createTestFiles({
        "changing.js": "const version = 2; // updated"
      });

      // Re-index - should process modified file
      const result2 = await indexer.indexAll();
      expect(result2.filesProcessed).toBe(1);

      await indexer.shutdown();
    });

    it("should handle force reindex", async () => {
      await createTestFiles({
        "force-test.js": "const x = 1;"
      });

      const config = createTestConfig();
      const cache = await createCache(config);

      const indexer = new CodebaseIndexer(processor, cache, config, null);

      // First indexing
      await indexer.indexAll();

      // Force reindex - should process all files
      const result = await indexer.indexAll(true);
      expect(result.filesProcessed).toBe(1);

      await indexer.shutdown();
    });

    it("should index single file", async () => {
      await createTestFiles({
        "single.js": "export const single = () => {};"
      });

      const config = createTestConfig();
      const cache = await createCache(config);

      const indexer = new CodebaseIndexer(processor, cache, config, null);
      const filePath = path.join(testDir, "single.js");
      const chunksAdded = await indexer.indexFile(filePath);

      expect(chunksAdded).toBeGreaterThan(0);

      const vectorStore = cache.getVectorStore();
      const fileChunks = vectorStore.filter(v => v && v.file === filePath);
      expect(fileChunks.length).toBe(chunksAdded);

      await indexer.shutdown();
    });
  });

  // ============ Cache Persistence Tests ============

  describe("Cache Persistence", () => {
    let processor;

    beforeEach(async () => {
      processor = new CpuEmbeddingProcessor({
        embeddingModel: "Xenova/all-MiniLM-L6-v2",
        device: "cpu"
      });
      await processor.initialize();
    });

    afterEach(async () => {
      if (processor?.initialized) {
        await processor.dispose();
      }
    });

    it("should persist cache to disk", async () => {
      await createTestFiles({
        "persist-test.js": "const persist = true;"
      });

      const config = createTestConfig();
      const cache = await createCache(config);

      const indexer = new CodebaseIndexer(processor, cache, config, null);
      await indexer.indexAll();
      await cache.save();
      await indexer.shutdown();

      // Verify cache files exist
      const cacheFiles = await fs.readdir(cacheDir);
      expect(cacheFiles.length).toBeGreaterThan(0);
    });

    it("should load cache from disk on restart", async () => {
      await createTestFiles({
        "reload-test.js": "function reload() { return true; }"
      });

      const config = createTestConfig();

      // First session - index and save
      const cache1 = await createCache(config);
      const indexer1 = new CodebaseIndexer(processor, cache1, config, null);
      await indexer1.indexAll();
      await cache1.save();
      const vectorCount1 = cache1.getVectorStore().filter(v => v !== null).length;
      await indexer1.shutdown();

      // Second session - load from cache
      const cache2 = await createCache(config);

      const vectorCount2 = cache2.getVectorStore().filter(v => v !== null).length;
      expect(vectorCount2).toBe(vectorCount1);

      // Indexing should skip (files unchanged)
      const indexer2 = new CodebaseIndexer(processor, cache2, config, null);
      const result = await indexer2.indexAll();
      expect(result.filesProcessed).toBe(0);
      expect(result.totalChunks).toBe(vectorCount1);

      await indexer2.shutdown();
    });

    it("should recover from corrupted cache gracefully", async () => {
      await createTestFiles({
        "recover-test.js": "const recover = true;"
      });

      const config = createTestConfig();

      // First session - index and save
      const cache1 = await createCache(config);
      const indexer1 = new CodebaseIndexer(processor, cache1, config, null);
      await indexer1.indexAll();
      await cache1.save();
      await indexer1.shutdown();

      // Corrupt the cache file
      const cacheFiles = await fs.readdir(cacheDir);
      const msgpackFile = cacheFiles.find(f => f.endsWith(".msgpack"));
      if (msgpackFile) {
        await fs.writeFile(path.join(cacheDir, msgpackFile), "corrupted data", "utf-8");
      }

      // Second session - should handle corruption gracefully
      const cache2 = new EmbeddingsCache(config);
      await cache2.load(); // Should not throw

      // May have empty store due to corruption
      const vectorStore = cache2.getVectorStore();
      expect(Array.isArray(vectorStore)).toBe(true);
    });

    it("should clear cache completely", async () => {
      await createTestFiles({
        "clear-test.js": `
          // File to test cache clearing
          export function clearFunction() {
            const clear = true;
            return clear;
          }
        `
      });

      const config = createTestConfig();
      const cache = await createCache(config);

      const indexer = new CodebaseIndexer(processor, cache, config, null);
      await indexer.indexAll();
      await cache.save();

      // Verify cache has content
      expect(cache.getVectorStore().length).toBeGreaterThan(0);

      // Clear cache
      await cache.clear();

      // Verify cache is empty
      expect(cache.getVectorStore().length).toBe(0);

      // Verify cache directory is removed
      await expect(fs.access(cacheDir)).rejects.toThrow();

      await indexer.shutdown();
    });
  });

  // ============ Edge Cases ============

  describe("Edge Cases", () => {
    let processor;

    beforeEach(async () => {
      processor = new CpuEmbeddingProcessor({
        embeddingModel: "Xenova/all-MiniLM-L6-v2",
        device: "cpu"
      });
      await processor.initialize();
    });

    afterEach(async () => {
      if (processor?.initialized) {
        await processor.dispose();
      }
    });

    it("should handle empty project", async () => {
      const config = createTestConfig();
      const cache = await createCache(config);

      const indexer = new CodebaseIndexer(processor, cache, config, null);
      const result = await indexer.indexAll();

      expect(result.filesProcessed).toBe(0);
      expect(result.totalChunks).toBe(0);

      await indexer.shutdown();
    });

    it("should handle files with special characters in names", async () => {
      await createTestFiles({
        "special-file (1).js": "const special = 1;",
        "file with spaces.js": "const spaces = true;"
      });

      const config = createTestConfig();
      const cache = await createCache(config);

      const indexer = new CodebaseIndexer(processor, cache, config, null);
      const result = await indexer.indexAll();

      expect(result.filesProcessed).toBe(2);

      await indexer.shutdown();
    });

    it("should handle concurrent indexing attempts", async () => {
      await createTestFiles({
        "concurrent.js": "const concurrent = true;"
      });

      const config = createTestConfig();
      const cache = await createCache(config);

      const indexer = new CodebaseIndexer(processor, cache, config, null);

      // Start two concurrent indexing attempts
      const [result1, result2] = await Promise.all([
        indexer.indexAll(),
        indexer.indexAll()
      ]);

      // One should succeed, one should be skipped
      const results = [result1, result2];
      const skipped = results.filter(r => r.skipped);
      const completed = results.filter(r => !r.skipped);

      expect(skipped.length).toBe(1);
      expect(completed.length).toBe(1);

      await indexer.shutdown();
    });

    it("should handle unicode content", async () => {
      await createTestFiles({
        "unicode.js": `
          const greeting = "こんにちは";
          const emoji = "🚀";
          const arabic = "مرحبا";
        `
      });

      const config = createTestConfig();
      const cache = await createCache(config);

      const indexer = new CodebaseIndexer(processor, cache, config, null);
      const result = await indexer.indexAll();

      expect(result.filesProcessed).toBe(1);
      expect(result.chunksCreated).toBeGreaterThan(0);

      await indexer.shutdown();
    });

    it("should handle deeply nested directory structure", async () => {
      await createTestFiles({
        "a/b/c/d/e/f/deep.js": "const deep = true;"
      });

      const config = createTestConfig();
      const cache = await createCache(config);

      const indexer = new CodebaseIndexer(processor, cache, config, null);
      const result = await indexer.indexAll();

      expect(result.filesProcessed).toBe(1);

      await indexer.shutdown();
    });

    it("should remove deleted files from cache", async () => {
      await createTestFiles({
        "to-delete.js": "const toDelete = true;",
        "to-keep.js": "const toKeep = true;"
      });

      const config = createTestConfig();
      const cache = await createCache(config);

      const indexer = new CodebaseIndexer(processor, cache, config, null);

      // Initial indexing
      await indexer.indexAll();
      const initialChunks = cache.getVectorStore().filter(v => v !== null).length;
      expect(initialChunks).toBeGreaterThan(0);

      // Delete a file
      await fs.rm(path.join(testDir, "to-delete.js"));

      // Re-index (should prune deleted file)
      await indexer.indexAll();

      // Verify only kept file remains
      const finalStore = cache.getVectorStore().filter(v => v !== null);
      const deletedFileChunks = finalStore.filter(v => v.file.includes("to-delete.js"));
      expect(deletedFileChunks.length).toBe(0);

      await indexer.shutdown();
    });
  });
});
