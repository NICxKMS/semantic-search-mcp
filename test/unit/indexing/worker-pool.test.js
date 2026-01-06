/**
 * Unit tests for WorkerPool
 * 
 * Tests:
 * - Constructor initialization
 * - isAvailable / workerCount getters
 * - initialize() with various configurations
 * - terminate() cleanup
 * - processChunks() batch distribution
 * - _processWorkerBatch() timeout and error handling
 * 
 * @module test/unit/indexing/worker-pool.test
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// Use vi.hoisted to create shared state accessible in mock factories
const { mockWorkerInstances, mockCpus, mockFileExists } = vi.hoisted(() => {
  const instances = [];
  const cpusFn = vi.fn(() => [
    { model: "cpu1" },
    { model: "cpu2" },
    { model: "cpu3" },
    { model: "cpu4" }
  ]);
  const fileExistsFn = vi.fn(() => Promise.resolve(true));
  
  return {
    mockWorkerInstances: instances,
    mockCpus: cpusFn,
    mockFileExists: fileExistsFn
  };
});

// Mock os
vi.mock("os", () => ({
  default: {
    cpus: () => mockCpus()
  }
}));

// Mock file-utils
vi.mock("../../../src/utils/file-utils.js", () => ({
  fileExists: (...args) => mockFileExists(...args)
}));

// Mock logger
vi.mock("../../../src/utils/logger.js", () => ({
  indexerLog: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn()
  }
}));

// Mock constants
vi.mock("../../../src/core/constants.js", () => ({
  WORKER_INIT_TIMEOUT_MS: 100,
  WORKER_BATCH_TIMEOUT_MS: 200
}));

// Mock worker_threads with EventEmitter-based class
vi.mock("worker_threads", async () => {
  const { EventEmitter: EE } = await import("events");
  
  class MockWorker extends EE {
    constructor(path, options) {
      super();
      this.path = path;
      this.workerData = options?.workerData;
      this.terminated = false;
      this.messages = [];
      mockWorkerInstances.push(this);
    }
    
    postMessage(msg) {
      this.messages.push(msg);
    }
    
    // Add off method - needed by worker-pool.js cleanup
    off(event, listener) {
      return this.removeListener(event, listener);
    }
    
    terminate() {
      this.terminated = true;
      return Promise.resolve();
    }
  }
  
  return { Worker: MockWorker };
});

// Import after mocks
const { WorkerPool } = await import("../../../src/indexing/worker-pool.js");

describe("WorkerPool", () => {
  // Helper to get workers created during a test (concurrent-safe)
  const getTestWorkers = (startIdx) => mockWorkerInstances.slice(startIdx);
  
  beforeEach(() => {
    vi.clearAllMocks();
    mockWorkerInstances.length = 0;
    mockFileExists.mockResolvedValue(true);
    mockCpus.mockReturnValue([
      { model: "cpu1" },
      { model: "cpu2" },
      { model: "cpu3" },
      { model: "cpu4" }
    ]);
  });
  
  afterEach(() => {
    // Clean up any leftover workers
    mockWorkerInstances.forEach(w => w.removeAllListeners());
  });

  describe("constructor", () => {
    it("should initialize with config", () => {
      const config = {
        embeddingModel: "test-model",
        workerThreads: 2,
        device: "cpu",
        verbose: true
      };
      
      const pool = new WorkerPool(config);
      
      expect(pool.config).toBe(config);
      expect(pool.workers).toEqual([]);
      expect(pool.workerReady).toEqual([]);
      expect(pool._initialized).toBe(false);
    });
    
    it("should start with empty worker arrays", () => {
      const pool = new WorkerPool({ embeddingModel: "test" });
      
      expect(pool.workers).toHaveLength(0);
      expect(pool.workerReady).toHaveLength(0);
    });
  });

  describe("isAvailable getter", () => {
    it("should return false when not initialized", () => {
      const pool = new WorkerPool({ embeddingModel: "test" });
      
      expect(pool.isAvailable).toBe(false);
    });
    
    it("should return true when initialized with workers", async () => {
      // Capture starting index to track only this test's workers
      const startIdx = mockWorkerInstances.length;
      
      const pool = new WorkerPool({
        embeddingModel: "test",
        workerThreads: 2,
        device: "cpu"
      });
      
      // Start initialization
      const initPromise = pool.initialize();
      
      // Wait for workers to be created then emit ready
      await new Promise(r => setTimeout(r, 10));
      // Only emit ready for THIS test's workers
      mockWorkerInstances.slice(startIdx).forEach(w => w.emit("message", { type: "ready" }));
      
      await initPromise;
      
      expect(pool.isAvailable).toBe(true);
    });
    
    it("should return false when initialized without workers (GPU mode)", async () => {
      const pool = new WorkerPool({
        embeddingModel: "test",
        device: "cuda"
      });
      
      await pool.initialize();
      
      // isAvailable is only true when workers exist
      expect(pool.isAvailable).toBe(false);
      expect(pool._initialized).toBe(true);
      expect(pool.workers).toHaveLength(0);
    });
  });

  describe("workerCount getter", () => {
    it("should return 0 for empty pool", () => {
      const pool = new WorkerPool({ embeddingModel: "test" });
      
      expect(pool.workerCount).toBe(0);
    });
    
    it("should return correct count after initialization", async () => {
      const startIdx = mockWorkerInstances.length;
      
      const pool = new WorkerPool({
        embeddingModel: "test",
        workerThreads: 3,
        device: "cpu"
      });
      
      const initPromise = pool.initialize();
      
      await new Promise(r => setTimeout(r, 10));
      mockWorkerInstances.slice(startIdx).forEach(w => w.emit("message", { type: "ready" }));
      
      await initPromise;
      
      expect(pool.workerCount).toBe(3);
    });
  });

  describe("initialize()", () => {
    it("should skip workers in GPU mode", async () => {
      const pool = new WorkerPool({
        embeddingModel: "test",
        device: "cuda"
      });
      
      await pool.initialize();
      
      expect(pool._initialized).toBe(true);
      expect(pool.workers).toHaveLength(0);
      expect(mockWorkerInstances).toHaveLength(0);
    });
    
    it("should skip workers for non-cpu devices", async () => {
      const pool = new WorkerPool({
        embeddingModel: "test",
        device: "webgpu"
      });
      
      await pool.initialize();
      
      expect(pool._initialized).toBe(true);
      expect(pool.workers).toHaveLength(0);
    });
    
    it("should skip workers when workerThreads resolves to 1", async () => {
      mockCpus.mockReturnValue([{ model: "cpu1" }]);
      
      const pool = new WorkerPool({
        embeddingModel: "test",
        workerThreads: "auto",
        device: "cpu"
      });
      
      await pool.initialize();
      
      expect(pool._initialized).toBe(true);
      expect(pool.workers).toHaveLength(0);
    });
    
    it("should create workers based on explicit workerThreads count", async () => {
      const startIdx = mockWorkerInstances.length;
      
      const pool = new WorkerPool({
        embeddingModel: "test-model",
        workerThreads: 2,
        device: "cpu",
        dtype: "fp32"
      });
      
      const initPromise = pool.initialize();
      
      await new Promise(r => setTimeout(r, 10));
      
      // Get only this test's workers
      const testWorkers = getTestWorkers(startIdx);
      
      // Verify worker data passed
      expect(testWorkers).toHaveLength(2);
      expect(testWorkers[0].workerData).toEqual({
        embeddingModel: "test-model",
        dtype: "fp32",
        verbose: undefined
      });
      
      // Signal workers ready
      testWorkers.forEach(w => w.emit("message", { type: "ready" }));
      
      await initPromise;
      
      expect(pool._initialized).toBe(true);
      expect(pool.workers).toHaveLength(2);
    });
    
    it("should use auto-detected worker count", async () => {
      const startIdx = mockWorkerInstances.length;
      
      // 4 CPUs -> 3 workers (cpus - 1)
      mockCpus.mockReturnValue([
        { model: "cpu1" },
        { model: "cpu2" },
        { model: "cpu3" },
        { model: "cpu4" }
      ]);
      
      const pool = new WorkerPool({
        embeddingModel: "test",
        workerThreads: "auto",
        device: "cpu"
      });
      
      const initPromise = pool.initialize();
      
      await new Promise(r => setTimeout(r, 10));
      getTestWorkers(startIdx).forEach(w => w.emit("message", { type: "ready" }));
      
      await initPromise;
      
      expect(pool.workers).toHaveLength(3);
    });
    
    it("should fall back to single-threaded when worker file not found", async () => {
      mockFileExists.mockResolvedValue(false);
      
      const pool = new WorkerPool({
        embeddingModel: "test",
        workerThreads: 2,
        device: "cpu"
      });
      
      await pool.initialize();
      
      expect(pool._initialized).toBe(true);
      expect(pool.workers).toHaveLength(0);
    });
    
    it("should handle worker init timeout", async () => {
      // Use 2 workers to ensure workers are actually created
      const pool = new WorkerPool({
        embeddingModel: "test",
        workerThreads: 2,
        device: "cpu"
      });
      
      const initPromise = pool.initialize();
      
      // Don't emit ready - let timeout happen (100ms mock timeout)
      await new Promise(r => setTimeout(r, 150));
      
      await initPromise;
      
      // Should fall back to single-threaded after timeout
      expect(pool._initialized).toBe(false);
      expect(pool.workers).toHaveLength(0);
    });
    
    it("should handle worker error during init", async () => {
      const startIdx = mockWorkerInstances.length;
      
      // Use 2 workers to ensure workers are actually created
      const pool = new WorkerPool({
        embeddingModel: "test",
        workerThreads: 2,
        device: "cpu"
      });
      
      const initPromise = pool.initialize();
      
      await new Promise(r => setTimeout(r, 10));
      const testWorkers = getTestWorkers(startIdx);
      if (testWorkers[0]) testWorkers[0].emit("error", new Error("Worker crashed"));
      
      await initPromise;
      
      expect(pool._initialized).toBe(false);
      expect(pool.workers).toHaveLength(0);
    });
    
    it("should handle worker error message during init", async () => {
      const startIdx = mockWorkerInstances.length;
      
      // Use 2 workers so workers are actually created
      const pool = new WorkerPool({
        embeddingModel: "test",
        workerThreads: 2,
        device: "cpu"
      });
      
      const initPromise = pool.initialize();
      
      await new Promise(r => setTimeout(r, 10));
      const testWorkers = getTestWorkers(startIdx);
      if (testWorkers[0]) testWorkers[0].emit("message", { type: "error", error: "Init failed" });
      
      await initPromise;
      
      expect(pool._initialized).toBe(false);
    });
  });

  describe("terminate()", () => {
    it("should send shutdown message to all workers", async () => {
      const startIdx = mockWorkerInstances.length;
      
      const pool = new WorkerPool({
        embeddingModel: "test",
        workerThreads: 2,
        device: "cpu"
      });
      
      const initPromise = pool.initialize();
      
      await new Promise(r => setTimeout(r, 10));
      const testWorkers = getTestWorkers(startIdx);
      testWorkers.forEach(w => w.emit("message", { type: "ready" }));
      
      await initPromise;
      
      pool.terminate();
      
      expect(testWorkers[0].messages).toContainEqual({ type: "shutdown" });
      expect(testWorkers[1].messages).toContainEqual({ type: "shutdown" });
    });
    
    it("should clear workers array", async () => {
      const startIdx = mockWorkerInstances.length;
      
      const pool = new WorkerPool({
        embeddingModel: "test",
        workerThreads: 2,
        device: "cpu"
      });
      
      const initPromise = pool.initialize();
      
      await new Promise(r => setTimeout(r, 10));
      getTestWorkers(startIdx).forEach(w => w.emit("message", { type: "ready" }));
      
      await initPromise;
      
      expect(pool.workers).toHaveLength(2);
      
      pool.terminate();
      
      expect(pool.workers).toHaveLength(0);
      expect(pool.workerReady).toHaveLength(0);
      expect(pool._initialized).toBe(false);
    });
    
    it("should handle terminate on empty pool", () => {
      const pool = new WorkerPool({ embeddingModel: "test" });
      
      // Should not throw
      expect(() => pool.terminate()).not.toThrow();
    });
  });

  describe("processChunks()", () => {
    it("should fall back to processor when no workers", async () => {
      const pool = new WorkerPool({
        embeddingModel: "test",
        device: "cuda" // GPU mode - no workers
      });
      
      await pool.initialize();
      
      const chunks = [{ id: 1, text: "chunk1" }, { id: 2, text: "chunk2" }];
      const mockProcessor = {
        processChunks: vi.fn().mockResolvedValue([{ id: 1, embedding: [1, 2] }])
      };
      
      const results = await pool.processChunks(chunks, mockProcessor);
      
      expect(mockProcessor.processChunks).toHaveBeenCalledWith(chunks);
      expect(results).toEqual([{ id: 1, embedding: [1, 2] }]);
    });
    
    it("should distribute chunks across workers", async () => {
      const startIdx = mockWorkerInstances.length;
      
      const pool = new WorkerPool({
        embeddingModel: "test",
        workerThreads: 2,
        device: "cpu"
      });
      
      const initPromise = pool.initialize();
      
      await new Promise(r => setTimeout(r, 10));
      const testWorkers = getTestWorkers(startIdx);
      testWorkers.forEach(w => w.emit("message", { type: "ready" }));
      
      await initPromise;
      
      const chunks = [
        { id: 1, text: "chunk1" },
        { id: 2, text: "chunk2" },
        { id: 3, text: "chunk3" },
        { id: 4, text: "chunk4" }
      ];
      
      const mockProcessor = { processChunks: vi.fn() };
      
      const processPromise = pool.processChunks(chunks, mockProcessor);
      
      // Wait for workers to receive messages
      await new Promise(r => setTimeout(r, 10));
      
      // Verify distribution - 4 chunks / 2 workers = 2 each
      const worker0Process = testWorkers[0].messages.find(m => m.type === "process");
      const worker1Process = testWorkers[1].messages.find(m => m.type === "process");
      
      expect(worker0Process.chunks).toHaveLength(2);
      expect(worker1Process.chunks).toHaveLength(2);
      
      // Simulate worker responses
      testWorkers[0].emit("message", {
        type: "results",
        batchId: worker0Process.batchId,
        results: [{ id: 1, embedding: [1] }, { id: 2, embedding: [2] }]
      });
      
      testWorkers[1].emit("message", {
        type: "results",
        batchId: worker1Process.batchId,
        results: [{ id: 3, embedding: [3] }, { id: 4, embedding: [4] }]
      });
      
      const results = await processPromise;
      
      expect(results).toHaveLength(4);
      expect(mockProcessor.processChunks).not.toHaveBeenCalled();
    });
    
    it("should retry failed chunks with processor fallback", async () => {
      const startIdx = mockWorkerInstances.length;
      
      const pool = new WorkerPool({
        embeddingModel: "test",
        workerThreads: 2,
        device: "cpu"
      });
      
      const initPromise = pool.initialize();
      
      await new Promise(r => setTimeout(r, 10));
      const testWorkers = getTestWorkers(startIdx);
      testWorkers.forEach(w => w.emit("message", { type: "ready" }));
      
      await initPromise;
      
      const chunks = [
        { id: 1, text: "chunk1" },
        { id: 2, text: "chunk2" },
        { id: 3, text: "chunk3" },
        { id: 4, text: "chunk4" }
      ];
      
      const mockProcessor = {
        processChunks: vi.fn().mockResolvedValue([
          { id: 3, embedding: [3] },
          { id: 4, embedding: [4] }
        ])
      };
      
      const processPromise = pool.processChunks(chunks, mockProcessor);
      
      await new Promise(r => setTimeout(r, 10));
      
      const worker0Process = testWorkers[0].messages.find(m => m.type === "process");
      const worker1Process = testWorkers[1].messages.find(m => m.type === "process");
      
      // Worker 0 succeeds
      testWorkers[0].emit("message", {
        type: "results",
        batchId: worker0Process.batchId,
        results: [{ id: 1, embedding: [1] }, { id: 2, embedding: [2] }]
      });
      
      // Worker 1 fails with error
      testWorkers[1].emit("message", {
        type: "error",
        batchId: worker1Process.batchId,
        error: "Processing failed"
      });
      
      const results = await processPromise;
      
      // Failed chunks should be retried with processor
      expect(mockProcessor.processChunks).toHaveBeenCalledWith(worker1Process.chunks);
      expect(results).toHaveLength(4);
    });
    
    it("should handle uneven chunk distribution", async () => {
      const startIdx = mockWorkerInstances.length;
      
      const pool = new WorkerPool({
        embeddingModel: "test",
        workerThreads: 3,
        device: "cpu"
      });
      
      const initPromise = pool.initialize();
      
      await new Promise(r => setTimeout(r, 10));
      const testWorkers = getTestWorkers(startIdx);
      testWorkers.forEach(w => w.emit("message", { type: "ready" }));
      
      await initPromise;
      
      // 5 chunks / 3 workers = 2, 2, 1
      const chunks = [
        { id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }, { id: 5 }
      ];
      
      const mockProcessor = { processChunks: vi.fn() };
      
      const processPromise = pool.processChunks(chunks, mockProcessor);
      
      await new Promise(r => setTimeout(r, 10));
      
      // Respond from all workers
      testWorkers.forEach(w => {
        const processMsg = w.messages.find(m => m.type === "process");
        if (processMsg && processMsg.chunks.length > 0) {
          w.emit("message", {
            type: "results",
            batchId: processMsg.batchId,
            results: processMsg.chunks.map(c => ({ ...c, embedding: [c.id] }))
          });
        }
      });
      
      const results = await processPromise;
      
      expect(results).toHaveLength(5);
    });
  });

  describe("_processWorkerBatch()", () => {
    it("should handle successful batch processing", async () => {
      const startIdx = mockWorkerInstances.length;
      
      const pool = new WorkerPool({
        embeddingModel: "test",
        workerThreads: 2,
        device: "cpu"
      });
      
      const initPromise = pool.initialize();
      
      await new Promise(r => setTimeout(r, 10));
      const testWorkers = getTestWorkers(startIdx);
      testWorkers.forEach(w => w.emit("message", { type: "ready" }));
      
      await initPromise;
      
      const chunks = [{ id: 1, text: "test" }];
      
      const resultPromise = pool._processWorkerBatch(0, chunks);
      
      await new Promise(r => setTimeout(r, 10));
      
      const processMsg = testWorkers[0].messages.find(m => m.type === "process");
      
      testWorkers[0].emit("message", {
        type: "results",
        batchId: processMsg.batchId,
        results: [{ id: 1, embedding: [1, 2, 3] }]
      });
      
      const result = await resultPromise;
      
      expect(result.failed).toBe(false);
      expect(result.results).toEqual([{ id: 1, embedding: [1, 2, 3] }]);
      expect(result.chunks).toEqual(chunks);
    });
    
    it("should handle worker error during batch", async () => {
      const startIdx = mockWorkerInstances.length;
      
      const pool = new WorkerPool({
        embeddingModel: "test",
        workerThreads: 2,
        device: "cpu"
      });
      
      const initPromise = pool.initialize();
      
      await new Promise(r => setTimeout(r, 10));
      const testWorkers = getTestWorkers(startIdx);
      testWorkers.forEach(w => w.emit("message", { type: "ready" }));
      
      await initPromise;
      
      const chunks = [{ id: 1 }];
      
      const resultPromise = pool._processWorkerBatch(0, chunks);
      
      await new Promise(r => setTimeout(r, 10));
      
      const processMsg = testWorkers[0].messages.find(m => m.type === "process");
      
      testWorkers[0].emit("message", {
        type: "error",
        batchId: processMsg.batchId,
        error: "Batch processing failed"
      });
      
      const result = await resultPromise;
      
      expect(result.failed).toBe(true);
      expect(result.error).toBe("Batch processing failed");
      expect(result.results).toEqual([]);
      expect(result.chunks).toEqual(chunks);
    });
    
    it("should handle worker crash during batch", async () => {
      const startIdx = mockWorkerInstances.length;
      
      const pool = new WorkerPool({
        embeddingModel: "test",
        workerThreads: 2,
        device: "cpu"
      });
      
      const initPromise = pool.initialize();
      
      await new Promise(r => setTimeout(r, 10));
      const testWorkers = getTestWorkers(startIdx);
      testWorkers.forEach(w => w.emit("message", { type: "ready" }));
      
      await initPromise;
      
      const chunks = [{ id: 1 }];
      
      const resultPromise = pool._processWorkerBatch(0, chunks);
      
      await new Promise(r => setTimeout(r, 10));
      
      // Simulate worker crash
      testWorkers[0].emit("error", new Error("Worker crashed unexpectedly"));
      
      const result = await resultPromise;
      
      expect(result.failed).toBe(true);
      expect(result.error).toBe("Worker crashed unexpectedly");
      expect(result.chunks).toEqual(chunks);
    });
    
    it("should handle batch timeout", async () => {
      const startIdx = mockWorkerInstances.length;
      
      const pool = new WorkerPool({
        embeddingModel: "test",
        workerThreads: 2,
        device: "cpu"
      });
      
      const initPromise = pool.initialize();
      
      await new Promise(r => setTimeout(r, 10));
      const testWorkers = getTestWorkers(startIdx);
      testWorkers.forEach(w => w.emit("message", { type: "ready" }));
      
      await initPromise;
      
      const chunks = [{ id: 1 }];
      
      const resultPromise = pool._processWorkerBatch(0, chunks);
      
      // Wait for timeout (WORKER_BATCH_TIMEOUT_MS = 200ms in mock)
      await new Promise(r => setTimeout(r, 250));
      
      const result = await resultPromise;
      
      expect(result.failed).toBe(true);
      expect(result.error).toBe("timeout");
      expect(result.chunks).toEqual(chunks);
    });
    
    it("should ignore messages with wrong batchId", async () => {
      const startIdx = mockWorkerInstances.length;
      
      const pool = new WorkerPool({
        embeddingModel: "test",
        workerThreads: 2,
        device: "cpu"
      });
      
      const initPromise = pool.initialize();
      
      await new Promise(r => setTimeout(r, 10));
      const testWorkers = getTestWorkers(startIdx);
      testWorkers.forEach(w => w.emit("message", { type: "ready" }));
      
      await initPromise;
      
      const chunks = [{ id: 1 }];
      
      const resultPromise = pool._processWorkerBatch(0, chunks);
      
      await new Promise(r => setTimeout(r, 10));
      
      const processMsg = testWorkers[0].messages.find(m => m.type === "process");
      
      // Send message with wrong batchId - should be ignored
      testWorkers[0].emit("message", {
        type: "results",
        batchId: "wrong-batch-id",
        results: [{ id: 999 }]
      });
      
      // Send correct response
      testWorkers[0].emit("message", {
        type: "results",
        batchId: processMsg.batchId,
        results: [{ id: 1, embedding: [1] }]
      });
      
      const result = await resultPromise;
      
      expect(result.results).toEqual([{ id: 1, embedding: [1] }]);
      expect(result.results).not.toContainEqual({ id: 999 });
    });
  });

  describe("edge cases", () => {
    it("should handle empty chunks array", async () => {
      const startIdx = mockWorkerInstances.length;
      
      const pool = new WorkerPool({
        embeddingModel: "test",
        workerThreads: 2,
        device: "cpu"
      });
      
      const initPromise = pool.initialize();
      
      await new Promise(r => setTimeout(r, 10));
      getTestWorkers(startIdx).forEach(w => w.emit("message", { type: "ready" }));
      
      await initPromise;
      
      const mockProcessor = { processChunks: vi.fn().mockResolvedValue([]) };
      
      const results = await pool.processChunks([], mockProcessor);
      
      // Empty chunks returns empty array (all worker batches are empty)
      expect(results).toEqual([]);
    });
    
    it("should handle more workers than chunks", async () => {
      const startIdx = mockWorkerInstances.length;
      
      const pool = new WorkerPool({
        embeddingModel: "test",
        workerThreads: 4,
        device: "cpu"
      });
      
      const initPromise = pool.initialize();
      
      await new Promise(r => setTimeout(r, 10));
      const testWorkers = getTestWorkers(startIdx);
      testWorkers.forEach(w => w.emit("message", { type: "ready" }));
      
      await initPromise;
      
      // Only 2 chunks for 4 workers
      const chunks = [{ id: 1 }, { id: 2 }];
      
      const mockProcessor = { processChunks: vi.fn() };
      
      const processPromise = pool.processChunks(chunks, mockProcessor);
      
      await new Promise(r => setTimeout(r, 10));
      
      // Respond from workers that got chunks
      testWorkers.forEach(w => {
        const processMsg = w.messages.find(m => m.type === "process");
        if (processMsg && processMsg.chunks.length > 0) {
          w.emit("message", {
            type: "results",
            batchId: processMsg.batchId,
            results: processMsg.chunks.map(c => ({ ...c, embedding: [c.id] }))
          });
        }
      });
      
      const results = await processPromise;
      
      expect(results).toHaveLength(2);
    });
    
    it("should use default workerThreads of 1 when not specified", async () => {
      mockCpus.mockReturnValue([{ model: "cpu1" }]);
      
      const pool = new WorkerPool({
        embeddingModel: "test",
        device: "cpu"
        // workerThreads not specified
      });
      
      await pool.initialize();
      
      // Should fall back to single-threaded (1 CPU)
      expect(pool._initialized).toBe(true);
      expect(pool.workers).toHaveLength(0);
    });
    
    it("should pass verbose flag to worker data", async () => {
      const startIdx = mockWorkerInstances.length;
      
      const pool = new WorkerPool({
        embeddingModel: "test",
        workerThreads: 2,
        device: "cpu",
        verbose: true
      });
      
      const initPromise = pool.initialize();
      
      await new Promise(r => setTimeout(r, 10));
      
      const testWorkers = getTestWorkers(startIdx);
      expect(testWorkers[0].workerData.verbose).toBe(true);
      
      testWorkers.forEach(w => w.emit("message", { type: "ready" }));
      await initPromise;
    });
  });
});
