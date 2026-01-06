/**
 * Unit tests for PipelineCoordinator
 * 
 * Tests:
 * - Constructor validation and options
 * - processBatches() with pipeline overlap
 * - Prefetch mechanism
 * - Statistics tracking
 * - Stage access methods
 * 
 * @module test/unit/embedding/pipeline-coordinator.test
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

// Shared mock functions that can be reset in beforeEach
const mockTokenize = vi.fn();
const mockTokenGetStats = vi.fn();
const mockTokenResetStats = vi.fn();
const mockInfer = vi.fn();
const mockInferGetStats = vi.fn();
const mockInferResetStats = vi.fn();

// Mock TokenizationStage with class syntax
vi.mock("../../../src/embedding/tokenization-stage.js", () => ({
  TokenizationStage: class MockTokenizationStage {
    constructor(tokenizer, options = {}) {
      this.tokenizer = tokenizer;
      this.maxLength = options.maxLength || 512;
      this.verbose = options.verbose || false;
      this.tokenize = mockTokenize;
      this.getStats = mockTokenGetStats;
      this.resetStats = mockTokenResetStats;
    }
  }
}));

// Mock InferenceStage with class syntax
vi.mock("../../../src/embedding/inference-stage.js", () => ({
  InferenceStage: class MockInferenceStage {
    constructor(model, options = {}) {
      this.model = model;
      this.pooling = options.pooling || "mean";
      this.normalize = options.normalize !== false;
      this.embeddingDimension = options.embeddingDimension || null;
      this.verbose = options.verbose || false;
      this.infer = mockInfer;
      this.getStats = mockInferGetStats;
      this.resetStats = mockInferResetStats;
    }
  }
}));

import { PipelineCoordinator } from "../../../src/embedding/pipeline-coordinator.js";
import { TokenizationStage } from "../../../src/embedding/tokenization-stage.js";
import { InferenceStage } from "../../../src/embedding/inference-stage.js";
import { gpuLog } from "../../../src/utils/logger.js";

describe("PipelineCoordinator", () => {
  let mockTokenizer;
  let mockModel;
  
  beforeEach(() => {
    vi.clearAllMocks();
    
    // Reset mock implementations
    mockTokenize.mockReset();
    mockTokenGetStats.mockReturnValue({
      tokensProcessed: 10,
      batchesProcessed: 2,
      totalTimeMs: 50,
      avgTimePerBatch: 25
    });
    mockTokenResetStats.mockReset();
    
    mockInfer.mockReset();
    mockInferGetStats.mockReturnValue({
      inferencesRun: 2,
      totalTimeMs: 100,
      embeddingsGenerated: 10,
      avgTimePerInference: 50
    });
    mockInferResetStats.mockReset();
    
    // Create mock tokenizer and model
    mockTokenizer = vi.fn();
    mockModel = vi.fn();
    
    // Default mock behavior for tokenization
    mockTokenize.mockImplementation(async (texts) => ({
      input_ids: { data: new Float32Array(texts.length * 10), dims: [texts.length, 10] },
      attention_mask: { data: new Float32Array(texts.length * 10).fill(1), dims: [texts.length, 10] }
    }));
    
    // Default mock behavior for inference
    mockInfer.mockImplementation(async (tokenized) => {
      const batchSize = tokenized.input_ids.dims[0];
      return Array.from({ length: batchSize }, () => ({
        vector: new Float32Array([0.1, 0.2, 0.3]),
        norm: 1.0
      }));
    });
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  // ============ Constructor Tests ============

  describe("constructor", () => {
    it("should throw if tokenizer is not provided", () => {
      expect(() => new PipelineCoordinator(null, mockModel)).toThrow(
        "PipelineCoordinator requires a tokenizer instance"
      );
    });

    it("should throw if model is not provided", () => {
      expect(() => new PipelineCoordinator(mockTokenizer, null)).toThrow(
        "PipelineCoordinator requires a model instance"
      );
    });

    it("should create instance with default options", () => {
      const coordinator = new PipelineCoordinator(mockTokenizer, mockModel);
      
      expect(coordinator.prefetchDepth).toBe(2);
      expect(coordinator.verbose).toBe(false);
    });

    it("should accept custom prefetchDepth", () => {
      const coordinator = new PipelineCoordinator(mockTokenizer, mockModel, {
        prefetchDepth: 4
      });
      
      expect(coordinator.prefetchDepth).toBe(4);
    });

    it("should accept verbose option", () => {
      const coordinator = new PipelineCoordinator(mockTokenizer, mockModel, {
        verbose: true
      });
      
      expect(coordinator.verbose).toBe(true);
    });

    it("should create TokenizationStage with options", () => {
      const coordinator = new PipelineCoordinator(mockTokenizer, mockModel, {
        maxLength: 256,
        verbose: true
      });
      
      // Verify stage was created with correct options by checking its properties
      expect(coordinator.tokenStage.maxLength).toBe(256);
      expect(coordinator.tokenStage.verbose).toBe(true);
    });

    it("should create InferenceStage with options", () => {
      const coordinator = new PipelineCoordinator(mockTokenizer, mockModel, {
        pooling: "cls",
        embeddingDimension: 128,
        verbose: true
      });
      
      // Verify stage was created with correct options by checking its properties
      expect(coordinator.inferStage.pooling).toBe("cls");
      expect(coordinator.inferStage.embeddingDimension).toBe(128);
      expect(coordinator.inferStage.verbose).toBe(true);
    });

    it("should initialize empty token queue", () => {
      const coordinator = new PipelineCoordinator(mockTokenizer, mockModel);
      
      expect(coordinator.tokenQueue).toEqual([]);
    });

    it("should initialize stats to zero", () => {
      const coordinator = new PipelineCoordinator(mockTokenizer, mockModel);
      
      expect(coordinator.stats).toEqual({
        batchesProcessed: 0,
        totalTimeMs: 0,
        overlapTimeMs: 0,
        pipelineEfficiency: 0
      });
    });
  });

  // ============ processBatches Tests ============

  describe("processBatches", () => {
    let coordinator;
    
    beforeEach(() => {
      coordinator = new PipelineCoordinator(mockTokenizer, mockModel);
    });

    it("should return empty array for null input", async () => {
      const results = await coordinator.processBatches(null);
      
      expect(results).toEqual([]);
    });

    it("should return empty array for empty input", async () => {
      const results = await coordinator.processBatches([]);
      
      expect(results).toEqual([]);
    });

    it("should process single batch", async () => {
      const batches = [["text1", "text2"]];
      
      const results = await coordinator.processBatches(batches);
      
      expect(results).toHaveLength(1);
      expect(results[0]).toHaveLength(2);
    });

    it("should process multiple batches", async () => {
      const batches = [
        ["batch1-text1", "batch1-text2"],
        ["batch2-text1", "batch2-text2"],
        ["batch3-text1", "batch3-text2"]
      ];
      
      const results = await coordinator.processBatches(batches);
      
      expect(results).toHaveLength(3);
      results.forEach(batch => {
        expect(batch).toHaveLength(2);
      });
    });

    it("should call tokenize for each batch", async () => {
      const batches = [
        ["text1", "text2"],
        ["text3", "text4"]
      ];
      
      await coordinator.processBatches(batches);
      
      expect(mockTokenize).toHaveBeenCalledTimes(2);
      expect(mockTokenize).toHaveBeenNthCalledWith(1, ["text1", "text2"]);
      expect(mockTokenize).toHaveBeenNthCalledWith(2, ["text3", "text4"]);
    });

    it("should call infer for each batch", async () => {
      const batches = [
        ["text1", "text2"],
        ["text3", "text4"]
      ];
      
      await coordinator.processBatches(batches);
      
      expect(mockInfer).toHaveBeenCalledTimes(2);
    });

    it("should update statistics after processing", async () => {
      const batches = [
        ["text1", "text2"],
        ["text3", "text4"]
      ];
      
      await coordinator.processBatches(batches);
      
      expect(coordinator.stats.batchesProcessed).toBe(2);
      expect(coordinator.stats.totalTimeMs).toBeGreaterThan(0);
    });

    it("should log debug messages when verbose", async () => {
      const verboseCoordinator = new PipelineCoordinator(mockTokenizer, mockModel, {
        verbose: true
      });
      const batches = [["text1"]];
      
      await verboseCoordinator.processBatches(batches);
      
      expect(gpuLog.debug).toHaveBeenCalled();
    });

    it("should log progress for large batch counts when verbose", async () => {
      const verboseCoordinator = new PipelineCoordinator(mockTokenizer, mockModel, {
        verbose: true
      });
      // Create 15 batches to trigger progress logging at batch 10
      const batches = Array.from({ length: 15 }, (_, i) => [`text${i}`]);
      
      await verboseCoordinator.processBatches(batches);
      
      // Should log progress
      const debugCalls = gpuLog.debug.mock.calls;
      const progressLogs = debugCalls.filter(call => 
        call[0].includes("Processed") && call[0].includes("/15")
      );
      expect(progressLogs.length).toBeGreaterThan(0);
    });
  });

  // ============ Prefetch Mechanism Tests ============

  describe("prefetch mechanism", () => {
    it("should prefetch batches up to prefetchDepth", async () => {
      const coordinator = new PipelineCoordinator(mockTokenizer, mockModel, {
        prefetchDepth: 2
      });
      const batches = [
        ["batch0"],
        ["batch1"],
        ["batch2"],
        ["batch3"]
      ];
      
      await coordinator.processBatches(batches);
      
      // All batches should be tokenized
      expect(mockTokenize).toHaveBeenCalledTimes(4);
    });

    it("should handle more batches than prefetchDepth", async () => {
      const coordinator = new PipelineCoordinator(mockTokenizer, mockModel, {
        prefetchDepth: 1
      });
      const batches = [
        ["batch0"],
        ["batch1"],
        ["batch2"]
      ];
      
      await coordinator.processBatches(batches);
      
      expect(mockTokenize).toHaveBeenCalledTimes(3);
      expect(mockInfer).toHaveBeenCalledTimes(3);
    });

    it("should handle fewer batches than prefetchDepth", async () => {
      const coordinator = new PipelineCoordinator(mockTokenizer, mockModel, {
        prefetchDepth: 5
      });
      const batches = [["batch0"], ["batch1"]];
      
      await coordinator.processBatches(batches);
      
      expect(mockTokenize).toHaveBeenCalledTimes(2);
    });

    it("should reset token queue for each processing run", async () => {
      const coordinator = new PipelineCoordinator(mockTokenizer, mockModel);
      
      await coordinator.processBatches([["batch1"]]);
      expect(coordinator.tokenQueue).toHaveLength(1);
      
      await coordinator.processBatches([["batch2"], ["batch3"]]);
      expect(coordinator.tokenQueue).toHaveLength(2);
    });
  });

  // ============ Statistics Tests ============

  describe("getStats", () => {
    it("should return combined statistics from all stages", async () => {
      const coordinator = new PipelineCoordinator(mockTokenizer, mockModel);
      await coordinator.processBatches([["text1"]]);
      
      const stats = coordinator.getStats();
      
      expect(stats).toHaveProperty("pipeline");
      expect(stats).toHaveProperty("tokenization");
      expect(stats).toHaveProperty("inference");
    });

    it("should include pipeline-specific stats", async () => {
      const coordinator = new PipelineCoordinator(mockTokenizer, mockModel);
      await coordinator.processBatches([["text1"], ["text2"]]);
      
      const stats = coordinator.getStats();
      
      expect(stats.pipeline).toHaveProperty("batchesProcessed", 2);
      expect(stats.pipeline).toHaveProperty("totalTimeMs");
      expect(stats.pipeline).toHaveProperty("overlapTimeMs");
      expect(stats.pipeline).toHaveProperty("pipelineEfficiency");
    });

    it("should delegate to tokenization stage for stats", () => {
      const coordinator = new PipelineCoordinator(mockTokenizer, mockModel);
      
      coordinator.getStats();
      
      expect(mockTokenGetStats).toHaveBeenCalled();
    });

    it("should delegate to inference stage for stats", () => {
      const coordinator = new PipelineCoordinator(mockTokenizer, mockModel);
      
      coordinator.getStats();
      
      expect(mockInferGetStats).toHaveBeenCalled();
    });
  });

  describe("resetStats", () => {
    it("should reset pipeline statistics", async () => {
      const coordinator = new PipelineCoordinator(mockTokenizer, mockModel);
      await coordinator.processBatches([["text1"]]);
      
      coordinator.resetStats();
      
      expect(coordinator.stats).toEqual({
        batchesProcessed: 0,
        totalTimeMs: 0,
        overlapTimeMs: 0,
        pipelineEfficiency: 0
      });
    });

    it("should reset tokenization stage stats", () => {
      const coordinator = new PipelineCoordinator(mockTokenizer, mockModel);
      
      coordinator.resetStats();
      
      expect(mockTokenResetStats).toHaveBeenCalled();
    });

    it("should reset inference stage stats", () => {
      const coordinator = new PipelineCoordinator(mockTokenizer, mockModel);
      
      coordinator.resetStats();
      
      expect(mockInferResetStats).toHaveBeenCalled();
    });
  });

  // ============ Stage Access Tests ============

  describe("getTokenizationStage", () => {
    it("should return the tokenization stage instance", () => {
      const coordinator = new PipelineCoordinator(mockTokenizer, mockModel);
      
      const stage = coordinator.getTokenizationStage();
      
      expect(stage).toBe(coordinator.tokenStage);
    });
  });

  describe("getInferenceStage", () => {
    it("should return the inference stage instance", () => {
      const coordinator = new PipelineCoordinator(mockTokenizer, mockModel);
      
      const stage = coordinator.getInferenceStage();
      
      expect(stage).toBe(coordinator.inferStage);
    });
  });

  // ============ Pipeline Efficiency Tests ============

  describe("pipeline efficiency calculation", () => {
    it("should calculate overlap time when both stages report time", async () => {
      const coordinator = new PipelineCoordinator(mockTokenizer, mockModel);
      
      await coordinator.processBatches([["text1"], ["text2"]]);
      
      const stats = coordinator.getStats();
      // Pipeline efficiency should be calculated based on overlap
      expect(typeof stats.pipeline.pipelineEfficiency).toBe("number");
    });

    it("should accumulate statistics across multiple processBatches calls", async () => {
      const coordinator = new PipelineCoordinator(mockTokenizer, mockModel);
      
      await coordinator.processBatches([["text1"]]);
      await coordinator.processBatches([["text2"], ["text3"]]);
      
      expect(coordinator.stats.batchesProcessed).toBe(3);
    });
  });

  // ============ Error Handling Tests ============

  describe("error handling", () => {
    it("should propagate tokenization errors", async () => {
      mockTokenize.mockRejectedValueOnce(
        new Error("Tokenization failed")
      );
      const coordinator = new PipelineCoordinator(mockTokenizer, mockModel);
      
      await expect(coordinator.processBatches([["text1"]])).rejects.toThrow(
        "Tokenization failed"
      );
    });

    it("should propagate inference errors", async () => {
      mockInfer.mockRejectedValueOnce(
        new Error("Inference failed")
      );
      const coordinator = new PipelineCoordinator(mockTokenizer, mockModel);
      
      await expect(coordinator.processBatches([["text1"]])).rejects.toThrow(
        "Inference failed"
      );
    });
  });
});
