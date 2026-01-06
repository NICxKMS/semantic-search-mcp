/**
 * Unit tests for InferenceStage
 * 
 * Tests:
 * - Constructor validation and options
 * - infer() method with pre-tokenized inputs
 * - Pooling strategies (mean, CLS)
 * - L2 normalization
 * - Matryoshka dimension truncation
 * - Statistics tracking
 * 
 * @module test/unit/embedding/inference-stage.test
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// Mock logger to avoid noise in tests
vi.mock("../../../src/utils/logger.js", () => ({
  gpuLog: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn()
  }
}));

// Mock vector-math for predictable norm values
vi.mock("../../../src/utils/vector-math.js", () => ({
  computeVectorNorm: vi.fn((vector) => {
    // Calculate actual L2 norm for realistic tests
    let sum = 0;
    for (let i = 0; i < vector.length; i++) {
      sum += vector[i] * vector[i];
    }
    return Math.sqrt(sum);
  })
}));

import { InferenceStage } from "../../../src/embedding/inference-stage.js";
import { gpuLog } from "../../../src/utils/logger.js";
import { computeVectorNorm } from "../../../src/utils/vector-math.js";

describe("InferenceStage", () => {
  let mockModel;
  
  beforeEach(() => {
    vi.clearAllMocks();
    
    // Create mock model that returns expected tensor output
    mockModel = vi.fn().mockImplementation(async (tokenized) => {
      // Simulate transformer model output
      // dims: [batchSize, seqLength, hiddenSize]
      const batchSize = tokenized.input_ids.dims[0];
      const seqLength = tokenized.input_ids.dims[1];
      const hiddenSize = 384; // Common embedding dimension
      
      // Create mock hidden state data
      const dataLength = batchSize * seqLength * hiddenSize;
      const data = new Float32Array(dataLength);
      
      // Fill with predictable values
      for (let b = 0; b < batchSize; b++) {
        for (let s = 0; s < seqLength; s++) {
          for (let h = 0; h < hiddenSize; h++) {
            const idx = (b * seqLength + s) * hiddenSize + h;
            data[idx] = (h + 1) / hiddenSize; // Values 0.002 to 1.0
          }
        }
      }
      
      return {
        last_hidden_state: {
          data,
          dims: [batchSize, seqLength, hiddenSize]
        }
      };
    });
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  // ============ Constructor Tests ============

  describe("constructor", () => {
    it("should throw if model is not provided", () => {
      expect(() => new InferenceStage(null)).toThrow(
        "InferenceStage requires a model instance"
      );
    });

    it("should throw if model is undefined", () => {
      expect(() => new InferenceStage(undefined)).toThrow(
        "InferenceStage requires a model instance"
      );
    });

    it("should create instance with default options", () => {
      const stage = new InferenceStage(mockModel);
      
      expect(stage.model).toBe(mockModel);
      expect(stage.pooling).toBe("mean");
      expect(stage.normalize).toBe(true);
      expect(stage.embeddingDimension).toBeNull();
      expect(stage.verbose).toBe(false);
    });

    it("should accept custom pooling option", () => {
      const stage = new InferenceStage(mockModel, { pooling: "cls" });
      
      expect(stage.pooling).toBe("cls");
    });

    it("should accept normalize=false option", () => {
      const stage = new InferenceStage(mockModel, { normalize: false });
      
      expect(stage.normalize).toBe(false);
    });

    it("should accept embeddingDimension for Matryoshka", () => {
      const stage = new InferenceStage(mockModel, { embeddingDimension: 256 });
      
      expect(stage.embeddingDimension).toBe(256);
    });

    it("should accept verbose option", () => {
      const stage = new InferenceStage(mockModel, { verbose: true });
      
      expect(stage.verbose).toBe(true);
    });

    it("should initialize stats to zero", () => {
      const stage = new InferenceStage(mockModel);
      
      expect(stage.stats).toEqual({
        inferencesRun: 0,
        totalTimeMs: 0,
        embeddingsGenerated: 0
      });
    });
  });

  // ============ infer() Method Tests ============

  describe("infer", () => {
    let stage;
    
    beforeEach(() => {
      stage = new InferenceStage(mockModel);
    });

    it("should throw if tokenized input is null", async () => {
      await expect(stage.infer(null)).rejects.toThrow(
        "InferenceStage.infer requires tokenized input with input_ids"
      );
    });

    it("should throw if tokenized input has no input_ids", async () => {
      await expect(stage.infer({})).rejects.toThrow(
        "InferenceStage.infer requires tokenized input with input_ids"
      );
    });

    it("should process single-item batch", async () => {
      const tokenized = createMockTokenized(1, 10);
      
      const results = await stage.infer(tokenized);
      
      expect(results).toHaveLength(1);
      expect(results[0]).toHaveProperty("vector");
      expect(results[0]).toHaveProperty("norm");
      expect(results[0].vector).toBeInstanceOf(Float32Array);
    });

    it("should process multi-item batch", async () => {
      const tokenized = createMockTokenized(4, 10);
      
      const results = await stage.infer(tokenized);
      
      expect(results).toHaveLength(4);
      results.forEach(result => {
        expect(result).toHaveProperty("vector");
        expect(result).toHaveProperty("norm");
      });
    });

    it("should call model with tokenized input", async () => {
      const tokenized = createMockTokenized(1, 10);
      
      await stage.infer(tokenized);
      
      expect(mockModel).toHaveBeenCalledTimes(1);
      expect(mockModel).toHaveBeenCalledWith(tokenized);
    });

    it("should update statistics after inference", async () => {
      const tokenized = createMockTokenized(3, 10);
      
      await stage.infer(tokenized);
      
      expect(stage.stats.inferencesRun).toBe(1);
      expect(stage.stats.totalTimeMs).toBeGreaterThan(0);
      expect(stage.stats.embeddingsGenerated).toBe(3);
    });

    it("should accumulate statistics across multiple calls", async () => {
      const tokenized = createMockTokenized(2, 10);
      
      await stage.infer(tokenized);
      await stage.infer(tokenized);
      
      expect(stage.stats.inferencesRun).toBe(2);
      expect(stage.stats.embeddingsGenerated).toBe(4);
    });

    it("should log debug message when verbose", async () => {
      const verboseStage = new InferenceStage(mockModel, { verbose: true });
      const tokenized = createMockTokenized(2, 10);
      
      await verboseStage.infer(tokenized);
      
      expect(gpuLog.debug).toHaveBeenCalled();
    });

    it("should propagate model errors", async () => {
      mockModel.mockRejectedValueOnce(new Error("GPU out of memory"));
      const tokenized = createMockTokenized(1, 10);
      
      await expect(stage.infer(tokenized)).rejects.toThrow("GPU out of memory");
      expect(gpuLog.error).toHaveBeenCalled();
    });
  });

  // ============ Pooling Tests ============

  describe("pooling strategies", () => {
    it("should use mean pooling by default", async () => {
      const stage = new InferenceStage(mockModel, { pooling: "mean" });
      const tokenized = createMockTokenized(1, 5);
      
      const results = await stage.infer(tokenized);
      
      // Mean pooling should average across sequence dimension
      expect(results[0].vector.length).toBe(384); // hiddenSize
    });

    it("should support CLS pooling", async () => {
      const stage = new InferenceStage(mockModel, { pooling: "cls" });
      const tokenized = createMockTokenized(1, 5);
      
      const results = await stage.infer(tokenized);
      
      expect(results[0].vector.length).toBe(384);
    });

    it("should throw on unknown pooling strategy", async () => {
      const stage = new InferenceStage(mockModel, { pooling: "unknown" });
      const tokenized = createMockTokenized(1, 5);
      
      await expect(stage.infer(tokenized)).rejects.toThrow(
        "Unknown pooling strategy: unknown"
      );
    });

    it("should respect attention mask in mean pooling", async () => {
      const stage = new InferenceStage(mockModel, { pooling: "mean" });
      
      // Create tokenized with partial attention (only first 3 tokens valid)
      const tokenized = createMockTokenized(1, 5);
      tokenized.attention_mask.data[3] = 0;
      tokenized.attention_mask.data[4] = 0;
      
      const results = await stage.infer(tokenized);
      
      // Should still produce valid embeddings
      expect(results[0].vector.length).toBe(384);
      expect(results[0].norm).toBeGreaterThan(0);
    });
  });

  // ============ Normalization Tests ============

  describe("normalization", () => {
    it("should normalize vectors by default", async () => {
      const stage = new InferenceStage(mockModel, { normalize: true });
      const tokenized = createMockTokenized(1, 5);
      
      const results = await stage.infer(tokenized);
      
      // computeVectorNorm is called to get the norm
      expect(computeVectorNorm).toHaveBeenCalled();
      expect(results[0].norm).toBeGreaterThan(0);
    });

    it("should skip normalization when disabled", async () => {
      const stage = new InferenceStage(mockModel, { normalize: false });
      const tokenized = createMockTokenized(1, 5);
      
      const results = await stage.infer(tokenized);
      
      // Norm is still computed for return value
      expect(results[0].norm).toBeGreaterThan(0);
    });
  });

  // ============ Matryoshka Truncation Tests ============

  describe("Matryoshka dimension truncation", () => {
    it("should truncate embeddings to target dimension", async () => {
      const stage = new InferenceStage(mockModel, { embeddingDimension: 128 });
      const tokenized = createMockTokenized(1, 5);
      
      const results = await stage.infer(tokenized);
      
      expect(results[0].vector.length).toBe(128);
    });

    it("should not truncate when dimension >= hiddenSize", async () => {
      const stage = new InferenceStage(mockModel, { embeddingDimension: 512 });
      const tokenized = createMockTokenized(1, 5);
      
      const results = await stage.infer(tokenized);
      
      // 384 is the mock hiddenSize, should not truncate to 512
      expect(results[0].vector.length).toBe(384);
    });

    it("should use full dimension when embeddingDimension is null", async () => {
      const stage = new InferenceStage(mockModel, { embeddingDimension: null });
      const tokenized = createMockTokenized(1, 5);
      
      const results = await stage.infer(tokenized);
      
      expect(results[0].vector.length).toBe(384);
    });
  });

  // ============ Statistics Tests ============

  describe("getStats", () => {
    it("should return current statistics", async () => {
      const stage = new InferenceStage(mockModel);
      const tokenized = createMockTokenized(2, 5);
      
      await stage.infer(tokenized);
      const stats = stage.getStats();
      
      expect(stats).toHaveProperty("inferencesRun", 1);
      expect(stats).toHaveProperty("embeddingsGenerated", 2);
      expect(stats).toHaveProperty("totalTimeMs");
      expect(stats).toHaveProperty("avgTimePerInference");
    });

    it("should calculate avgTimePerInference correctly", async () => {
      const stage = new InferenceStage(mockModel);
      const tokenized = createMockTokenized(1, 5);
      
      await stage.infer(tokenized);
      await stage.infer(tokenized);
      const stats = stage.getStats();
      
      expect(stats.avgTimePerInference).toBeCloseTo(
        stats.totalTimeMs / stats.inferencesRun,
        1
      );
    });

    it("should return 0 avgTimePerInference when no inferences", () => {
      const stage = new InferenceStage(mockModel);
      const stats = stage.getStats();
      
      expect(stats.avgTimePerInference).toBe(0);
    });
  });

  describe("resetStats", () => {
    it("should reset all statistics to zero", async () => {
      const stage = new InferenceStage(mockModel);
      const tokenized = createMockTokenized(3, 5);
      
      await stage.infer(tokenized);
      stage.resetStats();
      
      expect(stage.stats).toEqual({
        inferencesRun: 0,
        totalTimeMs: 0,
        embeddingsGenerated: 0
      });
    });
  });
});

// ============ Helper Functions ============

/**
 * Create mock tokenized input for testing
 * @param {number} batchSize - Number of items in batch
 * @param {number} seqLength - Sequence length per item
 * @returns {object} Mock tokenized object
 */
function createMockTokenized(batchSize, seqLength) {
  const inputIdsData = new BigInt64Array(batchSize * seqLength);
  const attentionMaskData = new Float32Array(batchSize * seqLength);
  
  // Fill with mock token IDs and attention mask (all 1s = all valid)
  for (let i = 0; i < batchSize * seqLength; i++) {
    inputIdsData[i] = BigInt(i % 30000); // Random-ish token IDs
    attentionMaskData[i] = 1; // All tokens valid
  }
  
  return {
    input_ids: {
      data: inputIdsData,
      dims: [batchSize, seqLength]
    },
    attention_mask: {
      data: attentionMaskData,
      dims: [batchSize, seqLength]
    }
  };
}
