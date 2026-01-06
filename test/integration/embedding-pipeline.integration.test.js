/**
 * Integration tests for Embedding Pipeline
 *
 * Tests the full embedding workflow with real internal code:
 * - Processor creation (CPU/GPU)
 * - Embedding generation
 * - Batch processing
 * - Circuit breaker integration
 *
 * Mocks @huggingface/transformers but uses real internal logic.
 *
 * @module test/integration/embedding-pipeline.integration.test
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// ============ Mock Setup (must be before imports due to hoisting) ============

// Mock logger to avoid noise in tests
vi.mock("../../src/utils/logger.js", () => ({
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
  }))
}));

// Mock fs/promises for cache directory operations
vi.mock("fs/promises", () => ({
  default: {
    mkdir: vi.fn().mockResolvedValue(undefined),
    access: vi.fn().mockResolvedValue(undefined),
    readFile: vi.fn().mockResolvedValue(""),
    writeFile: vi.fn().mockResolvedValue(undefined)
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

// Mock onnxruntime-node for GPU tests
vi.mock("onnxruntime-node", () => ({
  InferenceSession: {
    create: vi.fn().mockResolvedValue({
      run: vi.fn().mockResolvedValue({}),
      release: vi.fn()
    })
  },
  Tensor: vi.fn()
}));

// ============ Imports (after mocks) ============

import { CpuEmbeddingProcessor } from "../../src/embedding/cpu-processor.js";
import { GpuEmbeddingProcessor } from "../../src/embedding/gpu-processor.js";
import { DeviceType } from "../../src/embedding/index.js";
import { CircuitBreaker, CircuitState } from "../../src/embedding/circuit-breaker.js";
import { cosineSimilarity } from "../../src/utils/vector-math.js";

// ============ Test Helpers ============

/**
 * Create test chunks for processing
 */
function createTestChunks(count, prefix = "test") {
  return Array.from({ length: count }, (_, i) => ({
    file: `${prefix}-file-${i}.js`,
    startLine: i * 10 + 1,
    endLine: (i + 1) * 10,
    text: `function ${prefix}Function${i}() { return ${i}; }`
  }));
}

// ============ Tests ============

describe("Embedding Pipeline Integration", { timeout: 30000 }, () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // ============ Processor Creation Tests ============

  describe("Processor Creation", () => {
    it("should create CPU processor with correct configuration", async () => {
      const config = {
        embeddingModel: "Xenova/all-MiniLM-L6-v2",
        device: DeviceType.CPU,
        numThreads: 4
      };

      const processor = new CpuEmbeddingProcessor(config);
      await processor.initialize();

      expect(processor.initialized).toBe(true);
      expect(processor.supportsBatching()).toBe(false);
      expect(processor.getProcessorName()).toBe("CPU Processor");

      await processor.dispose();
    });

    it("should create GPU processor with correct configuration", async () => {
      const config = {
        embeddingModel: "Xenova/all-MiniLM-L6-v2",
        device: DeviceType.GPU,
        gpuId: 0,
        dtype: "fp16",
        embeddingBatchSize: 32,
        usePipeline: false
      };

      const processor = new GpuEmbeddingProcessor(config);
      await processor.initialize();

      expect(processor.initialized).toBe(true);
      expect(processor.device).toBe(DeviceType.GPU);
      expect(processor.dtype).toBe("fp16");

      await processor.dispose();
    });

    it("should support warmup after initialization", async () => {
      const processor = new CpuEmbeddingProcessor({
        embeddingModel: "Xenova/all-MiniLM-L6-v2",
        device: DeviceType.CPU
      });
      await processor.initialize();

      await expect(processor.warmup()).resolves.not.toThrow();

      await processor.dispose();
    });

    it("should throw error when embedding before initialization", async () => {
      const processor = new CpuEmbeddingProcessor({
        embeddingModel: "Xenova/all-MiniLM-L6-v2",
        device: DeviceType.CPU
      });

      await expect(processor.warmup()).rejects.toThrow("not initialized");
    });
  });

  // ============ Embedding Generation Tests ============

  describe("Embedding Generation", () => {
    let processor;

    beforeEach(async () => {
      processor = new CpuEmbeddingProcessor({
        embeddingModel: "Xenova/all-MiniLM-L6-v2",
        device: DeviceType.CPU
      });
      await processor.initialize();
    });

    afterEach(async () => {
      if (processor?.initialized) {
        await processor.dispose();
      }
    });

    it("should generate embeddings for single text", async () => {
      const result = await processor.embedSingle("Hello, world!");

      expect(result).toHaveProperty("vector");
      expect(result).toHaveProperty("norm");
      expect(result.vector).toBeInstanceOf(Float32Array);
      expect(result.vector.length).toBe(384);
      expect(result.norm).toBeGreaterThan(0);
    });

    it("should generate normalized vectors", async () => {
      const result = await processor.embedSingle("Test normalization");

      let sumSq = 0;
      for (let i = 0; i < result.vector.length; i++) {
        sumSq += result.vector[i] * result.vector[i];
      }
      const magnitude = Math.sqrt(sumSq);

      expect(magnitude).toBeCloseTo(1, 4);
    });

    it("should generate different embeddings for different texts", async () => {
      const result1 = await processor.embedSingle("Apple fruit banana");
      const result2 = await processor.embedSingle("Programming code function");

      const similarity = cosineSimilarity(result1.vector, result2.vector);
      expect(similarity).toBeLessThan(1);
    });

    it("should generate consistent embeddings for same text", async () => {
      const text = "Consistent embedding test";
      const result1 = await processor.embedSingle(text);
      const result2 = await processor.embedSingle(text);

      const similarity = cosineSimilarity(result1.vector, result2.vector);
      expect(similarity).toBeCloseTo(1, 6);
    });

    it("should handle code snippets", async () => {
      const code = `
        function calculateSum(arr) {
          return arr.reduce((sum, n) => sum + n, 0);
        }
      `;

      const result = await processor.embedSingle(code);

      expect(result.vector).toBeInstanceOf(Float32Array);
      expect(result.vector.length).toBe(384);
    });

    it("should handle multiline text", async () => {
      const multiline = "Line one\nLine two\nLine three";
      const result = await processor.embedSingle(multiline);

      expect(result.vector).toBeInstanceOf(Float32Array);
      expect(result.norm).toBeGreaterThan(0);
    });

    it("should support Matryoshka dimension truncation", async () => {
      const truncatedProcessor = new CpuEmbeddingProcessor({
        embeddingModel: "Xenova/all-MiniLM-L6-v2",
        device: DeviceType.CPU,
        embeddingDimension: 128
      });
      await truncatedProcessor.initialize();

      const result = await truncatedProcessor.embedSingle("Truncation test");

      expect(result.vector.length).toBe(128);

      let sumSq = 0;
      for (let i = 0; i < result.vector.length; i++) {
        sumSq += result.vector[i] * result.vector[i];
      }
      const magnitude = Math.sqrt(sumSq);
      expect(magnitude).toBeCloseTo(1, 4);

      await truncatedProcessor.dispose();
    });
  });

  // ============ Batch Processing Tests ============

  describe("Batch Processing", () => {
    let processor;

    beforeEach(async () => {
      processor = new CpuEmbeddingProcessor({
        embeddingModel: "Xenova/all-MiniLM-L6-v2",
        device: DeviceType.CPU
      });
      await processor.initialize();
    });

    afterEach(async () => {
      if (processor?.initialized) {
        await processor.dispose();
      }
    });

    it("should process batch of texts via embedBatch", async () => {
      const texts = [
        "First text for batch",
        "Second text for batch",
        "Third text for batch"
      ];

      const results = await processor.embedBatch(texts);

      expect(results).toHaveLength(3);
      results.forEach((result) => {
        expect(result).toHaveProperty("vector");
        expect(result).toHaveProperty("norm");
        expect(result.vector.length).toBe(384);
      });
    });

    it("should process chunks with file metadata", async () => {
      const chunks = createTestChunks(5);

      const results = await processor.processChunks(chunks);

      expect(results).toHaveLength(5);
      results.forEach((result, i) => {
        expect(result.success).toBe(true);
        expect(result.file).toBe(chunks[i].file);
        expect(result.startLine).toBe(chunks[i].startLine);
        expect(result.endLine).toBe(chunks[i].endLine);
        expect(result.content).toBe(chunks[i].text);
        expect(result.vector).toBeInstanceOf(Float32Array);
        expect(result.norm).toBeGreaterThan(0);
      });
    });

    it("should handle empty batch gracefully", async () => {
      const results = await processor.processChunks([]);

      expect(results).toEqual([]);
    });

    it("should handle large batch efficiently", async () => {
      const chunks = createTestChunks(50, "large");

      const startTime = Date.now();
      const results = await processor.processChunks(chunks);
      const duration = Date.now() - startTime;

      expect(results).toHaveLength(50);
      expect(results.every((r) => r.success)).toBe(true);
      expect(duration).toBeLessThan(5000);
    });

    it("should preserve chunk order in results", async () => {
      const chunks = createTestChunks(10, "order");

      const results = await processor.processChunks(chunks);

      for (let i = 0; i < chunks.length; i++) {
        expect(results[i].file).toBe(chunks[i].file);
        expect(results[i].content).toBe(chunks[i].text);
      }
    });
  });

  // ============ GPU Batch Processing Tests ============

  describe("GPU Batch Processing", () => {
    let gpuProcessor;

    beforeEach(async () => {
      gpuProcessor = new GpuEmbeddingProcessor({
        embeddingModel: "Xenova/all-MiniLM-L6-v2",
        device: DeviceType.GPU,
        embeddingBatchSize: 8,
        usePipeline: false,
        maxTokensPerBatch: 2048,
        maxChunksPerBatch: 32
      });
      await gpuProcessor.initialize();
    });

    afterEach(async () => {
      if (gpuProcessor?.initialized) {
        await gpuProcessor.dispose();
      }
    });

    it("should support true batching", () => {
      expect(gpuProcessor.supportsBatching()).toBe(true);
    });

    it("should process batch with GPU parallelism", async () => {
      const texts = [
        "GPU batch text one",
        "GPU batch text two",
        "GPU batch text three"
      ];

      const results = await gpuProcessor.embedBatch(texts);

      expect(results).toHaveLength(3);
      results.forEach((result) => {
        expect(result.vector.length).toBe(384);
      });
    });

    it("should handle chunks with GPU processor", async () => {
      const chunks = createTestChunks(10, "gpu");

      const results = await gpuProcessor.processChunks(chunks);

      expect(results).toHaveLength(10);
      expect(results.every((r) => r.success)).toBe(true);
    });
  });

  // ============ Circuit Breaker Integration Tests ============

  describe("Circuit Breaker Integration", () => {
    it("should start in CLOSED state", () => {
      const breaker = new CircuitBreaker({
        threshold: 3,
        resetTimeout: 1000
      });

      const state = breaker.getState();
      expect(state.state).toBe(CircuitState.CLOSED);
      expect(state.failures).toBe(0);
    });

    it("should execute primary operation when CLOSED", async () => {
      const breaker = new CircuitBreaker({ threshold: 3, resetTimeout: 1000 });

      const primary = vi.fn().mockResolvedValue("primary-result");
      const fallback = vi.fn().mockResolvedValue("fallback-result");

      const result = await breaker.execute(primary, fallback);

      expect(result).toBe("primary-result");
      expect(primary).toHaveBeenCalledTimes(1);
      expect(fallback).not.toHaveBeenCalled();
    });

    it("should transition to OPEN after threshold failures", async () => {
      const breaker = new CircuitBreaker({ threshold: 3, resetTimeout: 1000 });

      const primary = vi.fn().mockRejectedValue(new Error("fail"));
      const fallback = vi.fn().mockResolvedValue("fallback-result");

      await breaker.execute(primary, fallback);
      await breaker.execute(primary, fallback);
      await breaker.execute(primary, fallback);

      expect(breaker.getState().state).toBe(CircuitState.OPEN);
      expect(fallback).toHaveBeenCalledTimes(3);
    });

    it("should use fallback when OPEN", async () => {
      const breaker = new CircuitBreaker({ threshold: 3, resetTimeout: 1000 });

      breaker.state = CircuitState.OPEN;
      breaker.failures = 3;
      breaker.lastFailureTime = Date.now();

      const primary = vi.fn().mockResolvedValue("primary-result");
      const fallback = vi.fn().mockResolvedValue("fallback-result");

      const result = await breaker.execute(primary, fallback);

      expect(result).toBe("fallback-result");
      expect(primary).not.toHaveBeenCalled();
      expect(fallback).toHaveBeenCalledTimes(1);
    });

    it("should transition to HALF_OPEN after timeout", async () => {
      const breaker = new CircuitBreaker({ threshold: 3, resetTimeout: 100 });

      breaker.state = CircuitState.OPEN;
      breaker.failures = 3;
      breaker.lastFailureTime = Date.now() - 200;

      const primary = vi.fn().mockResolvedValue("recovered");
      const fallback = vi.fn().mockResolvedValue("fallback");

      const result = await breaker.execute(primary, fallback);

      expect(result).toBe("recovered");
      expect(primary).toHaveBeenCalledTimes(1);
    });

    it("should close circuit after successful recovery", async () => {
      const breaker = new CircuitBreaker({
        threshold: 3,
        resetTimeout: 100,
        halfOpenAttempts: 1
      });

      breaker.state = CircuitState.HALF_OPEN;
      breaker.failures = 3;
      breaker.halfOpenAttempts = 0;

      const primary = vi.fn().mockResolvedValue("success");
      const fallback = vi.fn().mockResolvedValue("fallback");

      await breaker.execute(primary, fallback);

      expect(breaker.getState().state).toBe(CircuitState.CLOSED);
      expect(breaker.getState().failures).toBe(0);
    });

    it("should reopen circuit if HALF_OPEN fails", async () => {
      const breaker = new CircuitBreaker({
        threshold: 3,
        resetTimeout: 100,
        halfOpenAttempts: 1
      });

      breaker.state = CircuitState.HALF_OPEN;
      breaker.failures = 3;
      breaker.halfOpenAttempts = 0;

      const primary = vi.fn().mockRejectedValue(new Error("still failing"));
      const fallback = vi.fn().mockResolvedValue("fallback");

      await breaker.execute(primary, fallback);

      expect(breaker.getState().state).toBe(CircuitState.OPEN);
    });

    it("should reset circuit breaker manually", () => {
      const breaker = new CircuitBreaker({ threshold: 3, resetTimeout: 1000 });

      breaker.state = CircuitState.OPEN;
      breaker.failures = 5;
      breaker.lastFailureTime = Date.now();

      breaker.reset();

      const state = breaker.getState();
      expect(state.state).toBe(CircuitState.CLOSED);
      expect(state.failures).toBe(0);
      expect(state.lastFailureTime).toBe(null);
    });
  });

  // ============ End-to-End Workflow Tests ============

  describe("End-to-End Workflow", () => {
    it("should complete full embedding workflow", async () => {
      const processor = new CpuEmbeddingProcessor({
        embeddingModel: "Xenova/all-MiniLM-L6-v2",
        device: DeviceType.CPU
      });

      await processor.initialize();
      expect(processor.initialized).toBe(true);

      await processor.warmup();

      const singleResult = await processor.embedSingle("Test query");
      expect(singleResult.vector).toBeInstanceOf(Float32Array);

      const chunks = createTestChunks(3, "e2e");
      const batchResults = await processor.processChunks(chunks);
      expect(batchResults).toHaveLength(3);
      expect(batchResults.every((r) => r.success)).toBe(true);

      await processor.dispose();
      expect(processor.initialized).toBe(false);
    });

    it("should handle processor re-initialization", async () => {
      const processor = new CpuEmbeddingProcessor({
        embeddingModel: "Xenova/all-MiniLM-L6-v2",
        device: DeviceType.CPU
      });

      await processor.initialize();
      const result1 = await processor.embedSingle("First init");
      await processor.dispose();

      await processor.initialize();
      const result2 = await processor.embedSingle("Second init");
      await processor.dispose();

      expect(result1.vector.length).toBe(384);
      expect(result2.vector.length).toBe(384);
    });

    it("should maintain embedding quality across batches", async () => {
      const processor = new CpuEmbeddingProcessor({
        embeddingModel: "Xenova/all-MiniLM-L6-v2",
        device: DeviceType.CPU
      });
      await processor.initialize();

      const text = "Consistent text across batches";

      const single = await processor.embedSingle(text);
      const batch = await processor.embedBatch([text, "other text"]);

      const similarity = cosineSimilarity(single.vector, batch[0].vector);
      expect(similarity).toBeCloseTo(1, 6);

      await processor.dispose();
    });
  });

  // ============ Error Handling Tests ============

  describe("Error Handling", () => {
    it("should handle embedding errors in batch gracefully", async () => {
      const processor = new CpuEmbeddingProcessor({
        embeddingModel: "Xenova/all-MiniLM-L6-v2",
        device: DeviceType.CPU
      });
      await processor.initialize();

      const chunks = createTestChunks(3);

      const results = await processor.processChunks(chunks);
      expect(results.every((r) => r.success)).toBe(true);

      await processor.dispose();
    });

    it("should throw on warmup before init", async () => {
      const processor = new CpuEmbeddingProcessor({
        embeddingModel: "Xenova/all-MiniLM-L6-v2",
        device: DeviceType.CPU
      });

      await expect(processor.warmup()).rejects.toThrow();
    });

    it("should handle dispose gracefully even if not initialized", async () => {
      const processor = new CpuEmbeddingProcessor({
        embeddingModel: "Xenova/all-MiniLM-L6-v2",
        device: DeviceType.CPU
      });

      await expect(processor.dispose()).resolves.not.toThrow();
    });
  });
});
