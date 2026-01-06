/**
 * Unit tests for Embedding Worker Thread
 * 
 * Tests:
 * - Worker initialization and ready signal
 * - Message handling for "process" type
 * - Message handling for "shutdown" type
 * - Chunk processing with embeddings
 * - Error handling during processing
 * - Embedder disposal on shutdown
 * 
 * @module test/unit/embedding/worker.test
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// Create mock parentPort with event emitter behavior
const mockParentPort = {
  _handlers: {},
  on: vi.fn((event, handler) => {
    mockParentPort._handlers[event] = handler;
  }),
  postMessage: vi.fn(),
  // Helper to trigger message events in tests
  _emit: (event, data) => {
    if (mockParentPort._handlers[event]) {
      mockParentPort._handlers[event](data);
    }
  }
};

// Create mock workerData
const mockWorkerData = {
  embeddingModel: "test-model",
  dtype: "fp32"
};

// Mock worker_threads module
vi.mock("worker_threads", () => ({
  parentPort: mockParentPort,
  workerData: mockWorkerData
}));

// Mock embedder instance
const mockEmbedder = {
  __call__: vi.fn(),
  dispose: vi.fn().mockResolvedValue(undefined)
};

// Make embedder callable (transformers.js pipeline returns a callable)
const callableEmbedder = Object.assign(
  vi.fn().mockResolvedValue({
    data: new Float32Array([0.1, 0.2, 0.3, 0.4, 0.5])
  }),
  mockEmbedder
);

// Mock @huggingface/transformers pipeline
vi.mock("@huggingface/transformers", () => ({
  pipeline: vi.fn().mockResolvedValue(callableEmbedder)
}));

// Mock vector-math
vi.mock("../../../src/utils/vector-math.js", () => ({
  computeVectorNorm: vi.fn().mockReturnValue(1.0)
}));

// Mock process.exit
const mockExit = vi.spyOn(process, "exit").mockImplementation(() => {});

describe("Embedding Worker", () => {
  
  beforeEach(() => {
    vi.clearAllMocks();
    mockParentPort._handlers = {};
    // Reset the callable embedder mock
    callableEmbedder.mockClear();
    callableEmbedder.mockResolvedValue({
      data: new Float32Array([0.1, 0.2, 0.3, 0.4, 0.5])
    });
  });

  afterEach(() => {
    vi.resetModules();
  });

  describe("Worker Initialization", () => {
    it("should register message handler on parentPort", async () => {
      // Import worker to trigger initialization
      await import("../../../src/embedding/worker.js");
      
      expect(mockParentPort.on).toHaveBeenCalledWith("message", expect.any(Function));
    });

    it("should initialize embedder with model from workerData", async () => {
      const { pipeline } = await import("@huggingface/transformers");
      
      await import("../../../src/embedding/worker.js");
      
      // Wait for async initialization
      await vi.waitFor(() => {
        expect(pipeline).toHaveBeenCalledWith(
          "feature-extraction",
          "test-model",
          { dtype: "fp32" }
        );
      });
    });

    it("should post ready message after initialization", async () => {
      await import("../../../src/embedding/worker.js");
      
      await vi.waitFor(() => {
        expect(mockParentPort.postMessage).toHaveBeenCalledWith({ type: "ready" });
      });
    });

    it("should post error message if initialization fails", async () => {
      const { pipeline } = await import("@huggingface/transformers");
      pipeline.mockRejectedValueOnce(new Error("Model load failed"));
      
      await import("../../../src/embedding/worker.js");
      
      await vi.waitFor(() => {
        expect(mockParentPort.postMessage).toHaveBeenCalledWith({
          type: "error",
          error: "Model load failed"
        });
      });
    });
  });

  describe("Process Message Handling", () => {
    it("should process chunks and return results", async () => {
      await import("../../../src/embedding/worker.js");
      
      // Wait for initialization
      await vi.waitFor(() => {
        expect(mockParentPort.postMessage).toHaveBeenCalledWith({ type: "ready" });
      });
      
      const chunks = [
        { file: "test.js", startLine: 1, endLine: 10, text: "function test() {}" }
      ];
      
      // Trigger process message
      await mockParentPort._emit("message", { 
        type: "process", 
        chunks, 
        batchId: "batch-1" 
      });
      
      // Wait for processing to complete
      await vi.waitFor(() => {
        expect(mockParentPort.postMessage).toHaveBeenCalledWith(
          expect.objectContaining({
            type: "results",
            batchId: "batch-1",
            results: expect.arrayContaining([
              expect.objectContaining({
                file: "test.js",
                startLine: 1,
                endLine: 10,
                content: "function test() {}",
                success: true,
                norm: 1.0
              })
            ])
          })
        );
      });
    });

    it("should process multiple chunks in sequence", async () => {
      await import("../../../src/embedding/worker.js");
      
      await vi.waitFor(() => {
        expect(mockParentPort.postMessage).toHaveBeenCalledWith({ type: "ready" });
      });
      
      const chunks = [
        { file: "a.js", startLine: 1, endLine: 5, text: "code a" },
        { file: "b.js", startLine: 10, endLine: 20, text: "code b" },
        { file: "c.js", startLine: 1, endLine: 3, text: "code c" }
      ];
      
      await mockParentPort._emit("message", { 
        type: "process", 
        chunks, 
        batchId: "batch-multi" 
      });
      
      await vi.waitFor(() => {
        const resultsCall = mockParentPort.postMessage.mock.calls.find(
          call => call[0].type === "results" && call[0].batchId === "batch-multi"
        );
        expect(resultsCall).toBeDefined();
        expect(resultsCall[0].results).toHaveLength(3);
      });
    });

    it("should call embedder with correct options", async () => {
      await import("../../../src/embedding/worker.js");
      
      await vi.waitFor(() => {
        expect(mockParentPort.postMessage).toHaveBeenCalledWith({ type: "ready" });
      });
      
      const chunks = [
        { file: "test.js", startLine: 1, endLine: 1, text: "test text" }
      ];
      
      await mockParentPort._emit("message", { 
        type: "process", 
        chunks, 
        batchId: "batch-opts" 
      });
      
      await vi.waitFor(() => {
        expect(callableEmbedder).toHaveBeenCalledWith(
          "test text",
          { pooling: "mean", normalize: true }
        );
      });
    });

    it("should handle embedding errors gracefully", async () => {
      await import("../../../src/embedding/worker.js");
      
      await vi.waitFor(() => {
        expect(mockParentPort.postMessage).toHaveBeenCalledWith({ type: "ready" });
      });
      
      // Make embedder fail for second chunk
      callableEmbedder
        .mockResolvedValueOnce({ data: new Float32Array([0.1, 0.2, 0.3]) })
        .mockRejectedValueOnce(new Error("Embedding failed"))
        .mockResolvedValueOnce({ data: new Float32Array([0.4, 0.5, 0.6]) });
      
      const chunks = [
        { file: "good1.js", startLine: 1, endLine: 1, text: "good 1" },
        { file: "bad.js", startLine: 1, endLine: 1, text: "bad" },
        { file: "good2.js", startLine: 1, endLine: 1, text: "good 2" }
      ];
      
      await mockParentPort._emit("message", { 
        type: "process", 
        chunks, 
        batchId: "batch-err" 
      });
      
      await vi.waitFor(() => {
        const resultsCall = mockParentPort.postMessage.mock.calls.find(
          call => call[0].type === "results" && call[0].batchId === "batch-err"
        );
        expect(resultsCall).toBeDefined();
        
        const results = resultsCall[0].results;
        expect(results[0].success).toBe(true);
        expect(results[1].success).toBe(false);
        expect(results[1].error).toBe("Embedding failed");
        expect(results[2].success).toBe(true);
      });
    });

    it("should post error message when processChunks throws", async () => {
      await import("../../../src/embedding/worker.js");
      
      await vi.waitFor(() => {
        expect(mockParentPort.postMessage).toHaveBeenCalledWith({ type: "ready" });
      });
      
      // Send invalid chunks that will cause an error
      await mockParentPort._emit("message", { 
        type: "process", 
        chunks: null,  // This will cause iteration to fail
        batchId: "batch-fail" 
      });
      
      await vi.waitFor(() => {
        expect(mockParentPort.postMessage).toHaveBeenCalledWith(
          expect.objectContaining({
            type: "error",
            batchId: "batch-fail",
            error: expect.any(String)
          })
        );
      });
    });

    it("should include vector in successful results", async () => {
      const testVector = new Float32Array([0.5, 0.6, 0.7, 0.8]);
      callableEmbedder.mockResolvedValue({ data: testVector });
      
      await import("../../../src/embedding/worker.js");
      
      await vi.waitFor(() => {
        expect(mockParentPort.postMessage).toHaveBeenCalledWith({ type: "ready" });
      });
      
      const chunks = [
        { file: "vec.js", startLine: 1, endLine: 1, text: "vector test" }
      ];
      
      await mockParentPort._emit("message", { 
        type: "process", 
        chunks, 
        batchId: "batch-vec" 
      });
      
      await vi.waitFor(() => {
        const resultsCall = mockParentPort.postMessage.mock.calls.find(
          call => call[0].type === "results" && call[0].batchId === "batch-vec"
        );
        expect(resultsCall).toBeDefined();
        expect(resultsCall[0].results[0].vector).toBeInstanceOf(Float32Array);
      });
    });
  });

  describe("Shutdown Message Handling", () => {
    it("should dispose embedder on shutdown", async () => {
      await import("../../../src/embedding/worker.js");
      
      await vi.waitFor(() => {
        expect(mockParentPort.postMessage).toHaveBeenCalledWith({ type: "ready" });
      });
      
      await mockParentPort._emit("message", { type: "shutdown" });
      
      await vi.waitFor(() => {
        expect(mockEmbedder.dispose).toHaveBeenCalled();
      });
    });

    it("should call process.exit(0) on shutdown", async () => {
      await import("../../../src/embedding/worker.js");
      
      await vi.waitFor(() => {
        expect(mockParentPort.postMessage).toHaveBeenCalledWith({ type: "ready" });
      });
      
      await mockParentPort._emit("message", { type: "shutdown" });
      
      await vi.waitFor(() => {
        expect(mockExit).toHaveBeenCalledWith(0);
      });
    });

    it("should handle shutdown when embedder has no dispose method", async () => {
      // Remove dispose method to test optional chaining
      const embedderWithoutDispose = vi.fn().mockResolvedValue({
        data: new Float32Array([0.1, 0.2])
      });
      
      const { pipeline } = await import("@huggingface/transformers");
      pipeline.mockResolvedValueOnce(embedderWithoutDispose);
      
      await import("../../../src/embedding/worker.js");
      
      await vi.waitFor(() => {
        expect(mockParentPort.postMessage).toHaveBeenCalledWith({ type: "ready" });
      });
      
      // Should not throw
      await mockParentPort._emit("message", { type: "shutdown" });
      
      await vi.waitFor(() => {
        expect(mockExit).toHaveBeenCalledWith(0);
      });
    });
  });

  describe("Unknown Message Types", () => {
    it("should ignore unknown message types", async () => {
      await import("../../../src/embedding/worker.js");
      
      await vi.waitFor(() => {
        expect(mockParentPort.postMessage).toHaveBeenCalledWith({ type: "ready" });
      });
      
      const callCountBefore = mockParentPort.postMessage.mock.calls.length;
      
      // Send unknown message type
      await mockParentPort._emit("message", { type: "unknown" });
      
      // Should not produce any additional messages
      // (just wait a tick to ensure no async response)
      await new Promise(resolve => setTimeout(resolve, 10));
      
      expect(mockParentPort.postMessage.mock.calls.length).toBe(callCountBefore);
    });
  });

  describe("Embedder Initialization Options", () => {
    it("should pass dtype option when provided in workerData", async () => {
      const { pipeline } = await import("@huggingface/transformers");
      
      await import("../../../src/embedding/worker.js");
      
      await vi.waitFor(() => {
        expect(pipeline).toHaveBeenCalledWith(
          "feature-extraction",
          "test-model",
          expect.objectContaining({ dtype: "fp32" })
        );
      });
    });
  });

  describe("Vector Norm Computation", () => {
    it("should compute and include norm in results", async () => {
      const { computeVectorNorm } = await import("../../../src/utils/vector-math.js");
      computeVectorNorm.mockReturnValue(0.75);
      
      await import("../../../src/embedding/worker.js");
      
      await vi.waitFor(() => {
        expect(mockParentPort.postMessage).toHaveBeenCalledWith({ type: "ready" });
      });
      
      const chunks = [
        { file: "norm.js", startLine: 1, endLine: 1, text: "norm test" }
      ];
      
      await mockParentPort._emit("message", { 
        type: "process", 
        chunks, 
        batchId: "batch-norm" 
      });
      
      await vi.waitFor(() => {
        const resultsCall = mockParentPort.postMessage.mock.calls.find(
          call => call[0].type === "results" && call[0].batchId === "batch-norm"
        );
        expect(resultsCall).toBeDefined();
        expect(resultsCall[0].results[0].norm).toBe(0.75);
      });
    });
  });
});
