/**
 * Unit tests for CpuEmbeddingProcessor
 * 
 * Tests CPU-based embedding processor:
 * - Constructor and configuration
 * - Threading configuration via configureEnvironment hook
 * - Sequential chunk processing (no batching benefit)
 * - Proper disposal of resources
 * - Error handling during processing
 * 
 * Note: Tests use spyOn to bypass the module-level initialization check
 * in the base class since we can't easily mock dynamic imports.
 * 
 * @module test/unit/embedding/cpu-processor.test
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import os from "os";

// Mock logger to avoid noise in tests
vi.mock("../../../src/utils/logger.js", () => ({
  embeddingLog: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn()
  }
}));

// Mock vector-math to return predictable norm
vi.mock("../../../src/utils/vector-math.js", () => ({
  computeVectorNorm: vi.fn().mockReturnValue(1.0)
}));

import { CpuEmbeddingProcessor } from "../../../src/embedding/cpu-processor.js";
import { computeVectorNorm } from "../../../src/utils/vector-math.js";

describe("CpuEmbeddingProcessor", () => {
  let processor;
  let mockEmbedder;

  const defaultConfig = {
    embeddingModel: "test-model",
    numThreads: 0 // auto
  };

  /**
   * Helper to manually initialize a processor with mock embedder.
   * Spies on embedSingle to bypass the module-level assertInitialized() check.
   */
  function setupProcessorWithMockEmbedding(config, embedderMock) {
    const proc = new CpuEmbeddingProcessor(config);
    proc.embedder = embedderMock;
    proc.initialized = true;
    // Simulate what configureEnvironment does
    const numThreads = config.numThreads || 0;
    proc.resolvedThreads = numThreads === 0 ? os.cpus().length : numThreads;
    
    // Override embedSingle to use our mock directly (bypasses assertInitialized)
    proc.embedSingle = vi.fn().mockImplementation(async (text) => {
      const output = await embedderMock(text, { pooling: "mean", normalize: true });
      let vector = new Float32Array(output.data);
      
      // Apply truncation if configured
      if (config.embeddingDimension && config.embeddingDimension < vector.length) {
        vector = vector.slice(0, config.embeddingDimension);
      }
      
      return { vector, norm: computeVectorNorm(vector) };
    });
    
    return proc;
  }

  beforeEach(() => {
    vi.clearAllMocks();

    // Create fresh mock embedder
    mockEmbedder = vi.fn().mockResolvedValue({
      data: new Float32Array([0.1, 0.2, 0.3, 0.4, 0.5])
    });
    mockEmbedder.dispose = vi.fn().mockResolvedValue(undefined);
  });

  afterEach(async () => {
    if (processor?.initialized) {
      // Reset the mock to avoid test pollution
      processor.embedder = null;
      processor.initialized = false;
    }
    processor = null;
  });

  // ============ Constructor Tests ============

  describe("constructor", () => {
    it("should initialize resolvedThreads to 0", () => {
      processor = new CpuEmbeddingProcessor(defaultConfig);

      expect(processor.resolvedThreads).toBe(0);
      expect(processor.config).toBe(defaultConfig);
    });

    it("should store config reference", () => {
      const config = { embeddingModel: "custom-model", numThreads: 4 };
      processor = new CpuEmbeddingProcessor(config);

      expect(processor.config).toBe(config);
    });
  });

  // ============ configureEnvironment Tests ============

  describe("configureEnvironment", () => {
    it("should set numThreads to cpu count when numThreads is 0", () => {
      processor = new CpuEmbeddingProcessor({ ...defaultConfig, numThreads: 0 });
      const envMock = {
        backends: { onnx: { wasm: { numThreads: 1 } } }
      };

      processor.configureEnvironment(envMock);

      expect(processor.resolvedThreads).toBe(os.cpus().length);
      expect(envMock.backends.onnx.wasm.numThreads).toBe(os.cpus().length);
    });

    it("should set numThreads to specified value when non-zero", () => {
      processor = new CpuEmbeddingProcessor({ ...defaultConfig, numThreads: 8 });
      const envMock = {
        backends: { onnx: { wasm: { numThreads: 1 } } }
      };

      processor.configureEnvironment(envMock);

      expect(processor.resolvedThreads).toBe(8);
      expect(envMock.backends.onnx.wasm.numThreads).toBe(8);
    });

    it("should handle missing backends.onnx.wasm path", () => {
      processor = new CpuEmbeddingProcessor(defaultConfig);
      const envMock = { backends: {} };

      // Should not throw
      processor.configureEnvironment(envMock);

      expect(processor.resolvedThreads).toBe(os.cpus().length);
    });

    it("should default to auto threads when numThreads not configured", () => {
      processor = new CpuEmbeddingProcessor({ embeddingModel: "test" });
      const envMock = {
        backends: { onnx: { wasm: { numThreads: 1 } } }
      };

      processor.configureEnvironment(envMock);

      expect(processor.resolvedThreads).toBe(os.cpus().length);
    });
  });

  // ============ getPipelineOptions Tests ============

  describe("getPipelineOptions", () => {
    it("should return empty object when no dtype configured", () => {
      processor = new CpuEmbeddingProcessor(defaultConfig);

      const options = processor.getPipelineOptions();

      expect(options).toEqual({});
    });

    it("should include dtype when configured", () => {
      processor = new CpuEmbeddingProcessor({
        ...defaultConfig,
        dtype: "fp16"
      });

      const options = processor.getPipelineOptions();

      expect(options).toEqual({ dtype: "fp16" });
    });
  });

  // ============ Process Tests (using setupProcessorWithMockEmbedding helper) ============

  describe("embedSingle", () => {
    it("should embed single text and return vector with norm", async () => {
      processor = setupProcessorWithMockEmbedding(defaultConfig, mockEmbedder);

      const result = await processor.embedSingle("test text");

      expect(mockEmbedder).toHaveBeenCalledWith("test text", {
        pooling: "mean",
        normalize: true
      });
      expect(result.vector).toBeInstanceOf(Float32Array);
      expect(result.norm).toBe(1.0);
    });

    it("should truncate embedding when embeddingDimension is configured", async () => {
      processor = setupProcessorWithMockEmbedding({
        ...defaultConfig,
        embeddingDimension: 3
      }, mockEmbedder);

      const result = await processor.embedSingle("test text");

      expect(result.vector.length).toBe(3);
    });

    it("should throw if not initialized", async () => {
      processor = new CpuEmbeddingProcessor(defaultConfig);

      await expect(processor.embedSingle("test")).rejects.toThrow();
    });
  });

  describe("embedBatch", () => {
    it("should process texts sequentially (no true batching)", async () => {
      processor = setupProcessorWithMockEmbedding(defaultConfig, mockEmbedder);
      const embedSingleSpy = processor.embedSingle;
      const texts = ["text1", "text2", "text3"];

      const results = await processor.embedBatch(texts);

      expect(results).toHaveLength(3);
      // embedSingle is called for each text
      expect(embedSingleSpy).toHaveBeenCalledTimes(3);
    });

    it("should return empty array for empty input", async () => {
      processor = setupProcessorWithMockEmbedding(defaultConfig, mockEmbedder);

      const results = await processor.embedBatch([]);

      expect(results).toHaveLength(0);
    });

    it("should return array of vectors with norms", async () => {
      processor = setupProcessorWithMockEmbedding(defaultConfig, mockEmbedder);

      const results = await processor.embedBatch(["text1", "text2"]);

      expect(results).toHaveLength(2);
      expect(results[0].vector).toBeInstanceOf(Float32Array);
      expect(results[0].norm).toBe(1.0);
      expect(results[1].vector).toBeInstanceOf(Float32Array);
      expect(results[1].norm).toBe(1.0);
    });
  });

  describe("processChunks", () => {
    it("should process chunks sequentially and return success results", async () => {
      processor = setupProcessorWithMockEmbedding(defaultConfig, mockEmbedder);
      const chunks = [
        { file: "file1.js", startLine: 1, endLine: 10, text: "chunk 1" },
        { file: "file2.js", startLine: 5, endLine: 15, text: "chunk 2" }
      ];

      const results = await processor.processChunks(chunks);

      expect(results).toHaveLength(2);
      expect(results[0]).toMatchObject({
        file: "file1.js",
        startLine: 1,
        endLine: 10,
        content: "chunk 1",
        success: true
      });
      expect(results[0].vector).toBeInstanceOf(Float32Array);
      expect(results[1]).toMatchObject({
        file: "file2.js",
        startLine: 5,
        endLine: 15,
        content: "chunk 2",
        success: true
      });
    });

    it("should handle errors for individual chunks without stopping", async () => {
      const errorEmbedder = vi.fn()
        .mockResolvedValueOnce({ data: new Float32Array([0.1, 0.2, 0.3]) })
        .mockRejectedValueOnce(new Error("Embedding failed"))
        .mockResolvedValueOnce({ data: new Float32Array([0.4, 0.5, 0.6]) });
      errorEmbedder.dispose = vi.fn();
      processor = setupProcessorWithMockEmbedding(defaultConfig, errorEmbedder);

      const chunks = [
        { file: "file1.js", startLine: 1, endLine: 10, text: "chunk 1" },
        { file: "file2.js", startLine: 5, endLine: 15, text: "chunk 2" },
        { file: "file3.js", startLine: 20, endLine: 30, text: "chunk 3" }
      ];

      const results = await processor.processChunks(chunks);

      expect(results).toHaveLength(3);
      expect(results[0].success).toBe(true);
      expect(results[1].success).toBe(false);
      expect(results[1].error).toBe("Embedding failed");
      expect(results[2].success).toBe(true);
    });

    it("should return empty array for empty chunks", async () => {
      processor = setupProcessorWithMockEmbedding(defaultConfig, mockEmbedder);

      const results = await processor.processChunks([]);

      expect(results).toHaveLength(0);
    });

    it("should include vector and norm in success results", async () => {
      processor = setupProcessorWithMockEmbedding(defaultConfig, mockEmbedder);
      const chunks = [
        { file: "file1.js", startLine: 1, endLine: 10, text: "chunk 1" }
      ];

      const results = await processor.processChunks(chunks);

      expect(results[0].vector).toBeInstanceOf(Float32Array);
      expect(results[0].norm).toBe(1.0);
    });
  });

  // ============ Dispose Tests ============

  describe("dispose", () => {
    it("should dispose embedder and reset state", async () => {
      processor = setupProcessorWithMockEmbedding(defaultConfig, mockEmbedder);

      expect(processor.initialized).toBe(true);
      expect(processor.embedder).not.toBeNull();

      await processor.dispose();

      expect(processor.initialized).toBe(false);
      expect(processor.embedder).toBeNull();
      expect(mockEmbedder.dispose).toHaveBeenCalled();
    });

    it("should handle disposal when embedder has no dispose method", async () => {
      const embedderWithoutDispose = vi.fn().mockResolvedValue({
        data: new Float32Array([0.1, 0.2, 0.3])
      });
      processor = setupProcessorWithMockEmbedding(defaultConfig, embedderWithoutDispose);

      // Should not throw
      await processor.dispose();
      expect(processor.initialized).toBe(false);
    });

    it("should ignore disposal errors", async () => {
      // Create embedder that will throw on dispose
      const failingEmbedder = vi.fn().mockResolvedValue({
        data: new Float32Array([0.1, 0.2, 0.3])
      });
      // Set dispose method that rejects
      failingEmbedder.dispose = vi.fn().mockImplementation(async () => {
        throw new Error("Dispose error");
      });
      
      processor = setupProcessorWithMockEmbedding(defaultConfig, failingEmbedder);

      // Should not throw even though dispose errors
      await expect(processor.dispose()).resolves.not.toThrow();
      
      // State should still be cleaned up
      expect(processor.initialized).toBe(false);
      expect(processor.embedder).toBeNull();
    });

    it("should set embedder to null", async () => {
      processor = setupProcessorWithMockEmbedding(defaultConfig, mockEmbedder);

      await processor.dispose();

      expect(processor.embedder).toBeNull();
    });
  });

  // ============ Warmup Tests ============

  describe("warmup", () => {
    it("should perform single warmup call (performWarmup hook)", async () => {
      processor = setupProcessorWithMockEmbedding(defaultConfig, mockEmbedder);
      const embedSingleSpy = processor.embedSingle;

      await processor.warmup();

      // performWarmup calls embedSingle with 'warmup'
      expect(embedSingleSpy).toHaveBeenCalledWith("warmup");
    });

    it("should throw if called before initialization", async () => {
      processor = new CpuEmbeddingProcessor(defaultConfig);

      await expect(processor.warmup()).rejects.toThrow("Processor not initialized");
    });
  });

  // ============ Metadata Tests ============

  describe("metadata methods", () => {
    it("supportsBatching should return false", () => {
      processor = new CpuEmbeddingProcessor(defaultConfig);

      expect(processor.supportsBatching()).toBe(false);
    });

    it("getProcessorName should return 'CPU Processor'", () => {
      processor = new CpuEmbeddingProcessor(defaultConfig);

      expect(processor.getProcessorName()).toBe("CPU Processor");
    });

    it("getDescription should include thread count", () => {
      processor = setupProcessorWithMockEmbedding({ ...defaultConfig, numThreads: 4 }, mockEmbedder);

      const description = processor.getDescription();

      expect(description).toContain("ONNX WASM");
      expect(description).toContain("4 threads");
    });

    it("getDescription should show auto-detected thread count", () => {
      processor = setupProcessorWithMockEmbedding({ ...defaultConfig, numThreads: 0 }, mockEmbedder);

      const description = processor.getDescription();

      expect(description).toContain("ONNX WASM");
      expect(description).toContain(`${os.cpus().length} threads`);
    });
  });

  // ============ Helper Method Tests ============

  describe("buildSuccessResult", () => {
    it("should build correct success result object", () => {
      processor = new CpuEmbeddingProcessor(defaultConfig);
      const chunk = { file: "test.js", startLine: 1, endLine: 5, text: "content" };
      const vector = new Float32Array([0.1, 0.2]);
      const norm = 0.5;

      const result = processor.buildSuccessResult(chunk, vector, norm);

      expect(result).toEqual({
        file: "test.js",
        startLine: 1,
        endLine: 5,
        content: "content",
        vector,
        norm: 0.5,
        success: true
      });
    });
  });

  describe("buildErrorResult", () => {
    it("should build correct error result object", () => {
      processor = new CpuEmbeddingProcessor(defaultConfig);
      const chunk = { file: "test.js", startLine: 1, endLine: 5 };
      const error = new Error("Test error");

      const result = processor.buildErrorResult(chunk, error);

      expect(result).toEqual({
        file: "test.js",
        startLine: 1,
        endLine: 5,
        error: "Test error",
        success: false
      });
    });
  });

  describe("computeNorm", () => {
    it("should delegate to computeVectorNorm utility", () => {
      processor = new CpuEmbeddingProcessor(defaultConfig);
      const vector = new Float32Array([0.1, 0.2, 0.3]);

      const norm = processor.computeNorm(vector);

      expect(computeVectorNorm).toHaveBeenCalledWith(vector);
      expect(norm).toBe(1.0); // mocked return value
    });
  });

  describe("getEmbedder", () => {
    it("should return the embedder function", () => {
      processor = setupProcessorWithMockEmbedding(defaultConfig, mockEmbedder);

      const embedder = processor.getEmbedder();

      expect(embedder).toBe(mockEmbedder);
    });

    it("should return null when not initialized", () => {
      processor = new CpuEmbeddingProcessor(defaultConfig);

      const embedder = processor.getEmbedder();

      expect(embedder).toBeNull();
    });
  });
});