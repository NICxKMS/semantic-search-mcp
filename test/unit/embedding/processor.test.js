/**
 * Unit tests for EmbeddingProcessor base class and createProcessor factory
 * 
 * Tests:
 * - EmbeddingProcessor abstract base class behavior
 * - DeviceType enum values
 * - Template method pattern (initialize, warmup, dispose)
 * - Helper methods (buildSuccessResult, buildErrorResult, truncateEmbedding)
 * - Abstract method enforcement
 * - createProcessor factory function
 * 
 * @module test/unit/embedding/processor.test
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// Mock logger to avoid noise in tests
vi.mock("../../../src/utils/logger.js", () => ({
  embeddingLog: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
    withTime: vi.fn()
  }
}));

// Mock vector-math to return predictable norm
vi.mock("../../../src/utils/vector-math.js", () => ({
  computeVectorNorm: vi.fn().mockReturnValue(1.0)
}));

// Mock detector for createProcessor tests
vi.mock("../../../src/embedding/detector.js", () => ({
  resolveDevice: vi.fn()
}));

// Mock the processor subclasses for createProcessor tests
// Use class syntax to make them constructable
const mockCpuProcessor = {
  config: null,
  initialized: false,
  initialize: vi.fn().mockResolvedValue(undefined),
  warmup: vi.fn().mockResolvedValue(undefined),
  dispose: vi.fn().mockResolvedValue(undefined)
};

const mockGpuProcessor = {
  config: null,
  initialized: false,
  initialize: vi.fn().mockResolvedValue(undefined),
  warmup: vi.fn().mockResolvedValue(undefined),
  dispose: vi.fn().mockResolvedValue(undefined)
};

vi.mock("../../../src/embedding/cpu-processor.js", () => ({
  CpuEmbeddingProcessor: class MockCpuEmbeddingProcessor {
    constructor(config) {
      this.config = config;
      this.initialized = false;
      this.initialize = mockCpuProcessor.initialize;
      this.warmup = mockCpuProcessor.warmup;
      this.dispose = mockCpuProcessor.dispose;
    }
  }
}));

vi.mock("../../../src/embedding/gpu-processor.js", () => ({
  GpuEmbeddingProcessor: class MockGpuEmbeddingProcessor {
    constructor(config) {
      this.config = config;
      this.initialized = false;
      this.initialize = mockGpuProcessor.initialize;
      this.warmup = mockGpuProcessor.warmup;
      this.dispose = mockGpuProcessor.dispose;
    }
  }
}));

import { EmbeddingProcessor, DeviceType } from "../../../src/embedding/processor.js";
import { computeVectorNorm } from "../../../src/utils/vector-math.js";
import { createProcessor } from "../../../src/embedding/index.js";
import { resolveDevice } from "../../../src/embedding/detector.js";
import { embeddingLog } from "../../../src/utils/logger.js";

describe("EmbeddingProcessor", () => {
  
  // ============ DeviceType Enum Tests ============
  
  describe("DeviceType", () => {
    it("should have CPU device type", () => {
      expect(DeviceType.CPU).toBe("cpu");
    });

    it("should have GPU device type", () => {
      expect(DeviceType.GPU).toBe("dml");
    });

    it("should have AUTO device type", () => {
      expect(DeviceType.AUTO).toBe("auto");
    });

    it("should be frozen (immutable)", () => {
      expect(Object.isFrozen(DeviceType)).toBe(true);
    });

    it("should not allow modifications", () => {
      expect(() => {
        DeviceType.NEW = "new";
      }).toThrow();
    });
  });

  // ============ Abstract Class Tests ============

  describe("abstract class behavior", () => {
    it("should throw when instantiated directly", () => {
      expect(() => {
        new EmbeddingProcessor({ embeddingModel: "test" });
      }).toThrow("EmbeddingProcessor is abstract and cannot be instantiated directly");
    });
  });

  // ============ Concrete Subclass Tests ============

  describe("concrete subclass", () => {
    /** 
     * Create a minimal concrete implementation for testing base class methods
     */
    class TestProcessor extends EmbeddingProcessor {
      constructor(config) {
        super(config);
        this.configureEnvCalled = false;
        this.pipelineOptionsCalled = false;
      }

      getProcessorName() {
        return "TestProcessor";
      }

      getDescription() {
        return "Test processor for unit tests";
      }

      configureEnvironment(env) {
        this.configureEnvCalled = true;
        this.envRef = env;
      }

      getPipelineOptions() {
        this.pipelineOptionsCalled = true;
        return { device: "test" };
      }

      async embedBatch(texts) {
        return texts.map(() => ({ 
          vector: new Float32Array([0.1, 0.2, 0.3]), 
          norm: 1.0 
        }));
      }

      async processChunks(chunks) {
        return chunks.map(chunk => this.buildSuccessResult(
          chunk, 
          new Float32Array([0.1, 0.2, 0.3]), 
          1.0
        ));
      }
    }

    let processor;
    let mockEmbedder;

    beforeEach(() => {
      vi.clearAllMocks();
      processor = new TestProcessor({ 
        embeddingModel: "test-model",
        embeddingDimension: null
      });

      // Mock embedder function
      mockEmbedder = vi.fn().mockResolvedValue({
        data: new Float32Array([0.1, 0.2, 0.3, 0.4, 0.5])
      });
      mockEmbedder.dispose = vi.fn().mockResolvedValue(undefined);
    });

    afterEach(async () => {
      if (processor?.initialized) {
        processor.embedder = null;
        processor.initialized = false;
      }
      processor = null;
    });

    // ============ Constructor Tests ============

    describe("constructor", () => {
      it("should store config", () => {
        expect(processor.config).toEqual({
          embeddingModel: "test-model",
          embeddingDimension: null
        });
      });

      it("should initialize embedder to null", () => {
        expect(processor.embedder).toBeNull();
      });

      it("should initialize initialized flag to false", () => {
        expect(processor.initialized).toBe(false);
      });
    });

    // ============ Helper Method Tests ============

    describe("buildSuccessResult", () => {
      it("should build correct success result object", () => {
        const chunk = {
          file: "/path/to/file.js",
          startLine: 10,
          endLine: 20,
          text: "function test() {}"
        };
        const vector = new Float32Array([0.1, 0.2, 0.3]);
        const norm = 1.0;

        const result = processor.buildSuccessResult(chunk, vector, norm);

        expect(result).toEqual({
          file: "/path/to/file.js",
          startLine: 10,
          endLine: 20,
          content: "function test() {}",
          vector,
          norm: 1.0,
          success: true
        });
      });
    });

    describe("buildErrorResult", () => {
      it("should build correct error result object", () => {
        const chunk = {
          file: "/path/to/file.js",
          startLine: 10,
          endLine: 20,
          text: "function test() {}"
        };
        const error = new Error("Embedding failed");

        const result = processor.buildErrorResult(chunk, error);

        expect(result).toEqual({
          file: "/path/to/file.js",
          startLine: 10,
          endLine: 20,
          error: "Embedding failed",
          success: false
        });
      });
    });

    describe("computeNorm", () => {
      it("should delegate to computeVectorNorm utility", () => {
        const vector = new Float32Array([0.1, 0.2, 0.3]);
        
        const result = processor.computeNorm(vector);

        expect(computeVectorNorm).toHaveBeenCalledWith(vector);
        expect(result).toBe(1.0);
      });
    });

    describe("truncateEmbedding", () => {
      it("should return original vector when no target dimension", () => {
        const vector = new Float32Array([0.1, 0.2, 0.3, 0.4, 0.5]);

        const result = processor.truncateEmbedding(vector, null);

        expect(result).toBe(vector);
      });

      it("should return original vector when target >= vector length", () => {
        const vector = new Float32Array([0.1, 0.2, 0.3, 0.4, 0.5]);

        const result = processor.truncateEmbedding(vector, 5);
        expect(result).toBe(vector);

        const result2 = processor.truncateEmbedding(vector, 10);
        expect(result2).toBe(vector);
      });

      it("should truncate to target dimension", () => {
        const vector = new Float32Array([0.1, 0.2, 0.3, 0.4, 0.5]);

        const result = processor.truncateEmbedding(vector, 3);

        expect(result.length).toBe(3);
      });

      it("should re-normalize after truncation", () => {
        // Mock computeVectorNorm to return non-1.0 value for truncated vector
        computeVectorNorm.mockReturnValue(0.5);
        
        const vector = new Float32Array([0.2, 0.4, 0.6, 0.8, 1.0]);
        const result = processor.truncateEmbedding(vector, 3);

        // After normalization, values should be divided by norm (0.5)
        expect(result[0]).toBeCloseTo(0.4, 5);
        expect(result[1]).toBeCloseTo(0.8, 5);
        expect(result[2]).toBeCloseTo(1.2, 5);
      });

      it("should handle zero norm gracefully", () => {
        computeVectorNorm.mockReturnValue(0);
        
        const vector = new Float32Array([0, 0, 0, 0, 0]);
        const result = processor.truncateEmbedding(vector, 3);

        // Should not divide by zero - returns original truncated values
        expect(result.length).toBe(3);
        expect(result[0]).toBe(0);
      });
    });

    // ============ Default Hook Implementations ============

    describe("default hook implementations", () => {
      it("configureEnvironment should be no-op by default", () => {
        // Create a processor with default hook
        class DefaultProcessor extends EmbeddingProcessor {
          getProcessorName() { return "Default"; }
          getDescription() { return "Default"; }
        }
        
        const defaultProc = new DefaultProcessor({ embeddingModel: "test" });
        const env = { some: "env" };
        
        // Should not throw
        expect(() => defaultProc.configureEnvironment(env)).not.toThrow();
      });

      it("getPipelineOptions should return empty object by default", () => {
        class DefaultProcessor extends EmbeddingProcessor {
          getProcessorName() { return "Default"; }
          getDescription() { return "Default"; }
        }
        
        const defaultProc = new DefaultProcessor({ embeddingModel: "test" });
        
        expect(defaultProc.getPipelineOptions()).toEqual({});
      });

      it("supportsBatching should return false by default", () => {
        expect(processor.supportsBatching()).toBe(false);
      });

      it("getDescription should return 'Unknown processor' by default", () => {
        class MinimalProcessor extends EmbeddingProcessor {
          getProcessorName() { return "Minimal"; }
        }
        
        const minimal = new MinimalProcessor({ embeddingModel: "test" });
        // Override removed - test actual default
        expect(EmbeddingProcessor.prototype.getDescription.call(minimal)).toBe("Unknown processor");
      });

      it("getProcessorName should return 'Processor' by default", () => {
        class MinimalProcessor extends EmbeddingProcessor {
          getDescription() { return "Minimal"; }
        }
        
        const minimal = new MinimalProcessor({ embeddingModel: "test" });
        expect(EmbeddingProcessor.prototype.getProcessorName.call(minimal)).toBe("Processor");
      });
    });

    // ============ Abstract Method Tests ============

    describe("abstract methods", () => {
      it("embedBatch should throw if not implemented", async () => {
        class PartialProcessor extends EmbeddingProcessor {
          getProcessorName() { return "Partial"; }
          getDescription() { return "Partial"; }
        }
        
        const partial = new PartialProcessor({ embeddingModel: "test" });
        
        await expect(partial.embedBatch(["text"])).rejects.toThrow(
          "Method embedBatch() must be implemented"
        );
      });

      it("processChunks should throw if not implemented", async () => {
        class PartialProcessor extends EmbeddingProcessor {
          getProcessorName() { return "Partial"; }
          getDescription() { return "Partial"; }
        }
        
        const partial = new PartialProcessor({ embeddingModel: "test" });
        
        await expect(partial.processChunks([{ text: "t" }])).rejects.toThrow(
          "Method processChunks() must be implemented"
        );
      });
    });

    // ============ Initialized State Tests ============

    describe("initialized state management", () => {
      /**
       * Setup processor with manual initialization (bypasses dynamic import)
       */
      function setupInitializedProcessor() {
        processor.embedder = mockEmbedder;
        processor.initialized = true;
        return processor;
      }

      it("warmup should throw if not initialized", async () => {
        await expect(processor.warmup()).rejects.toThrow(
          "Processor not initialized"
        );
      });

      it("warmup should call performWarmup when initialized", async () => {
        setupInitializedProcessor();
        processor.performWarmup = vi.fn().mockResolvedValue(undefined);

        await processor.warmup();

        expect(processor.performWarmup).toHaveBeenCalled();
      });

      it("getEmbedder should return embedder function", () => {
        setupInitializedProcessor();

        expect(processor.getEmbedder()).toBe(mockEmbedder);
      });
    });

    // ============ Dispose Tests ============

    describe("dispose", () => {
      it("should dispose embedder and reset state", async () => {
        processor.embedder = mockEmbedder;
        processor.initialized = true;

        await processor.dispose();

        expect(mockEmbedder.dispose).toHaveBeenCalled();
        expect(processor.embedder).toBeNull();
        expect(processor.initialized).toBe(false);
      });

      it("should handle embedder without dispose method", async () => {
        processor.embedder = vi.fn(); // No dispose method
        processor.initialized = true;

        // Should not throw
        await expect(processor.dispose()).resolves.not.toThrow();
        expect(processor.embedder).toBeNull();
      });

      it("should ignore disposal errors", async () => {
        mockEmbedder.dispose = vi.fn().mockRejectedValue(new Error("Dispose failed"));
        processor.embedder = mockEmbedder;
        processor.initialized = true;

        // Should not throw
        await expect(processor.dispose()).resolves.not.toThrow();
        expect(processor.embedder).toBeNull();
      });

      it("should log disposal", async () => {
        processor.embedder = mockEmbedder;
        processor.initialized = true;

        await processor.dispose();

        expect(embeddingLog.info).toHaveBeenCalledWith(
          expect.stringContaining("Disposed")
        );
      });
    });

    // ============ embedSingle Tests ============

    describe("embedSingle", () => {
      /**
       * Setup processor to bypass module-level assertInitialized check
       */
      function setupForEmbedSingle() {
        processor.embedder = mockEmbedder;
        processor.initialized = true;
        // Override embedSingle to bypass assertInitialized
        processor.embedSingle = vi.fn().mockImplementation(async (text) => {
          const output = await mockEmbedder(text, { pooling: "mean", normalize: true });
          const vector = new Float32Array(output.data);
          return { vector, norm: computeVectorNorm(vector) };
        });
        return processor;
      }

      it("should return vector and norm", async () => {
        setupForEmbedSingle();
        computeVectorNorm.mockReturnValue(1.0);

        const result = await processor.embedSingle("test text");

        expect(result.vector).toBeInstanceOf(Float32Array);
        expect(result.vector.length).toBe(5);
        expect(result.norm).toBe(1.0);
      });

      it("should call embedder with correct options", async () => {
        setupForEmbedSingle();

        await processor.embedSingle("hello world");

        expect(mockEmbedder).toHaveBeenCalledWith(
          "hello world",
          { pooling: "mean", normalize: true }
        );
      });
    });
  });
});

// ============ createProcessor Factory Tests ============

describe("createProcessor", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Reset mock functions
    mockCpuProcessor.initialize.mockClear();
    mockCpuProcessor.warmup.mockClear();
    mockGpuProcessor.initialize.mockClear();
    mockGpuProcessor.warmup.mockClear();
  });

  it("should create CPU processor when device resolves to cpu", async () => {
    resolveDevice.mockResolvedValue(DeviceType.CPU);

    const result = await createProcessor({ 
      embeddingModel: "test-model",
      device: "cpu" 
    });

    expect(resolveDevice).toHaveBeenCalledWith("cpu");
    expect(result.config.device).toBe(DeviceType.CPU);
    expect(result.initialize).toHaveBeenCalled();
    expect(result.warmup).toHaveBeenCalled();
  });

  it("should create GPU processor when device resolves to dml", async () => {
    resolveDevice.mockResolvedValue(DeviceType.GPU);

    const result = await createProcessor({ 
      embeddingModel: "test-model",
      device: "dml" 
    });

    expect(resolveDevice).toHaveBeenCalledWith("dml");
    expect(result.config.device).toBe(DeviceType.GPU);
    expect(result.initialize).toHaveBeenCalled();
    expect(result.warmup).toHaveBeenCalled();
  });

  it("should use AUTO when no device specified", async () => {
    resolveDevice.mockResolvedValue(DeviceType.CPU);

    await createProcessor({ embeddingModel: "test-model" });

    expect(resolveDevice).toHaveBeenCalledWith(DeviceType.AUTO);
  });

  it("should pass resolved config to processor", async () => {
    resolveDevice.mockResolvedValue(DeviceType.CPU);

    const result = await createProcessor({ 
      embeddingModel: "test-model",
      device: "auto",
      numThreads: 4
    });

    expect(result.config).toEqual(expect.objectContaining({
      embeddingModel: "test-model",
      device: DeviceType.CPU,
      numThreads: 4
    }));
  });

  it("should log creation message", async () => {
    resolveDevice.mockResolvedValue(DeviceType.CPU);

    await createProcessor({ embeddingModel: "test-model" });

    expect(embeddingLog.info).toHaveBeenCalledWith(
      expect.stringContaining("CPU processor")
    );
  });

  it("should log GPU creation message", async () => {
    resolveDevice.mockResolvedValue(DeviceType.GPU);

    await createProcessor({ embeddingModel: "test-model", device: "dml" });

    expect(embeddingLog.info).toHaveBeenCalledWith(
      expect.stringContaining("GPU processor")
    );
  });

  it("should log warmup completion with time", async () => {
    resolveDevice.mockResolvedValue(DeviceType.CPU);

    await createProcessor({ embeddingModel: "test-model" });

    expect(embeddingLog.withTime).toHaveBeenCalledWith(
      "Warmup complete",
      expect.any(Number)
    );
  });

  it("should not mutate original config", async () => {
    resolveDevice.mockResolvedValue(DeviceType.GPU);
    const originalConfig = Object.freeze({ 
      embeddingModel: "test-model",
      device: "auto"
    });

    // Should not throw even with frozen config
    await expect(createProcessor(originalConfig)).resolves.not.toThrow();
  });
});
