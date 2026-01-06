/**
 * Unit tests for Cross-Encoder Reranking Module
 * 
 * Tests the cross-encoder module which handles:
 * - isCrossEncoderReady(): Check if model is loaded
 * - preloadCrossEncoder(): Eager model loading
 * - rerankResults(): Rerank search results using cross-encoder
 * - resetCrossEncoder(): Clear model state
 * 
 * @module test/unit/search/cross-encoder.test
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// Mock the transformers pipeline
vi.mock("@huggingface/transformers", () => ({
  pipeline: vi.fn(),
}));

// Mock logger
vi.mock("../../../src/utils/logger.js", () => ({
  createLogger: vi.fn(() => ({
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
    success: vi.fn(),
  })),
}));

// Mock constants
vi.mock("../../../src/core/constants.js", () => ({
  MAX_CROSS_ENCODER_INPUT_LENGTH: 512,
  CROSS_ENCODER_BATCH_SIZE: 64,
  CROSS_ENCODER_ORIGINAL_WEIGHT: 0.4,
  CROSS_ENCODER_CE_WEIGHT: 0.6,
}));

// Import after mocking
import { pipeline } from "@huggingface/transformers";
import {
  isCrossEncoderReady,
  preloadCrossEncoder,
  rerankResults,
  resetCrossEncoder,
  ensureCrossEncoder,
  DEFAULT_MODEL,
} from "../../../src/search/cross-encoder.js";

// Use sequential to prevent state leakage between tests (singleton pattern)
describe.sequential("cross-encoder", () => {
  let mockPipeline;

  beforeEach(() => {
    // CRITICAL: Reset module state BEFORE clearing mocks
    // This ensures no cached state affects the next test
    resetCrossEncoder();
    vi.clearAllMocks();

    // Default mock pipeline returns scores
    mockPipeline = vi.fn().mockResolvedValue([
      { score: 0.9 },
      { score: 0.7 },
      { score: 0.5 },
    ]);

    // Reset the pipeline mock implementation
    pipeline.mockReset();
    pipeline.mockResolvedValue(mockPipeline);
  });

  afterEach(() => {
    resetCrossEncoder();
  });

  // ============ isCrossEncoderReady Tests ============

  describe("isCrossEncoderReady", () => {
    it("should return false when model is not loaded", () => {
      expect(isCrossEncoderReady()).toBe(false);
    });

    it("should return true after model is loaded", async () => {
      await preloadCrossEncoder();
      expect(isCrossEncoderReady()).toBe(true);
    });

    it("should return false after reset", async () => {
      await preloadCrossEncoder();
      resetCrossEncoder();
      expect(isCrossEncoderReady()).toBe(false);
    });
  });

  // ============ preloadCrossEncoder Tests ============

  describe("preloadCrossEncoder", () => {
    it("should load the cross-encoder model", async () => {
      await preloadCrossEncoder();

      expect(pipeline).toHaveBeenCalledWith(
        "text-classification",
        DEFAULT_MODEL,
        expect.objectContaining({
          dtype: "fp32",
          device: "cpu",
        })
      );
    });

    it("should only load model once on multiple calls", async () => {
      await preloadCrossEncoder();
      await preloadCrossEncoder();
      await preloadCrossEncoder();

      expect(pipeline).toHaveBeenCalledTimes(1);
    });

    it("should handle concurrent loading gracefully", async () => {
      // Start multiple loads concurrently
      const promises = [
        preloadCrossEncoder(),
        preloadCrossEncoder(),
        preloadCrossEncoder(),
      ];

      await Promise.all(promises);

      // Should only call pipeline once due to loadPromise mutex
      expect(pipeline).toHaveBeenCalledTimes(1);
    });

    it("should throw when model fails to load", async () => {
      pipeline.mockRejectedValueOnce(new Error("Model load failed"));

      await expect(preloadCrossEncoder()).rejects.toThrow("Model load failed");
    });

    it("should allow retry after load failure", async () => {
      pipeline.mockRejectedValueOnce(new Error("First fail"));
      
      await expect(preloadCrossEncoder()).rejects.toThrow();
      
      pipeline.mockResolvedValueOnce(mockPipeline);
      await preloadCrossEncoder();
      
      expect(isCrossEncoderReady()).toBe(true);
    });
  });

  // ============ rerankResults Tests ============

  describe("rerankResults", () => {
    const mockCandidates = [
      { content: "function getUserById(id) { return users[id]; }", file: "user.js", score: 0.8 },
      { content: "class AuthService { login() {} }", file: "auth.js", score: 0.7 },
      { content: "const API_KEY = 'secret'", file: "config.js", score: 0.6 },
    ];

    it("should return original candidates if count <= topK", async () => {
      const results = await rerankResults("query", mockCandidates, 10);

      // With <= topK candidates, should not use cross-encoder
      expect(results).toHaveLength(3);
      expect(results[0]._explanation.crossEncoderUsed).toBe(false);
    });

    it("should rerank candidates when count > topK", async () => {
      // Create more candidates than topK
      const manyCandidates = Array.from({ length: 15 }, (_, i) => ({
        content: `content ${i}`,
        file: `file${i}.js`,
        score: 0.9 - i * 0.05,
      }));

      mockPipeline.mockResolvedValue(
        manyCandidates.map((_, i) => ({ score: Math.random() }))
      );

      const results = await rerankResults("query", manyCandidates, 5);

      expect(results).toHaveLength(5);
      expect(mockPipeline).toHaveBeenCalled();
    });

    it("should apply sigmoid to logit scores outside [0,1]", async () => {
      const candidates = [
        { content: "test", file: "test.js", score: 0.5 },
        { content: "test2", file: "test2.js", score: 0.4 },
      ];

      // Return logits (negative values need sigmoid)
      mockPipeline.mockResolvedValue([
        { score: 2.0 },  // > 1, needs sigmoid
        { score: -1.0 }, // < 0, needs sigmoid
      ]);

      const results = await rerankResults("query", candidates, 1);

      // Scores should be normalized to [0,1]
      results.forEach(r => {
        if (r.crossEncoderScore !== null) {
          expect(r.crossEncoderScore).toBeGreaterThanOrEqual(0);
          expect(r.crossEncoderScore).toBeLessThanOrEqual(1);
        }
      });
    });

    it("should blend original score with cross-encoder score", async () => {
      const candidates = [
        { content: "test content", file: "test.js", score: 0.8 },
        { content: "other content", file: "other.js", score: 0.6 },
      ];

      mockPipeline.mockResolvedValue([
        { score: 0.5 },
        { score: 0.9 },
      ]);

      const results = await rerankResults("query", candidates, 1);

      // Blended score = 0.4 * original + 0.6 * CE
      expect(results[0]).toHaveProperty("crossEncoderScore");
      expect(results[0]._explanation.crossEncoderUsed).toBe(true);
    });

    it("should truncate long content to MAX_CROSS_ENCODER_INPUT_LENGTH", async () => {
      const longContent = "x".repeat(1000);
      const candidates = [
        { content: longContent, file: "long.js", score: 0.5 },
        { content: "short", file: "short.js", score: 0.4 },
      ];

      await rerankResults("query", candidates, 1);

      // Check that pairs were created with truncated content
      const call = mockPipeline.mock.calls[0];
      const pairs = call[0];
      
      expect(pairs[0].text_pair.length).toBeLessThanOrEqual(512);
    });

    it("should sort results by blended score descending", async () => {
      const candidates = Array.from({ length: 5 }, (_, i) => ({
        content: `content ${i}`,
        file: `file${i}.js`,
        score: 0.5,
      }));

      mockPipeline.mockResolvedValue([
        { score: 0.3 },
        { score: 0.8 },
        { score: 0.5 },
        { score: 0.9 },
        { score: 0.1 },
      ]);

      const results = await rerankResults("query", candidates, 3);

      for (let i = 1; i < results.length; i++) {
        expect(results[i - 1].score).toBeGreaterThanOrEqual(results[i].score);
      }
    });

    it("should include rerank timing in explanation", async () => {
      const candidates = [
        { content: "a", file: "a.js", score: 0.5 },
        { content: "b", file: "b.js", score: 0.4 },
      ];

      const results = await rerankResults("query", candidates, 1);

      expect(results[0]._explanation).toHaveProperty("rerankTimeMs");
      expect(typeof results[0]._explanation.rerankTimeMs).toBe("number");
    });

    it("should fallback gracefully when reranking fails", async () => {
      const candidates = [
        { content: "test", file: "test.js", score: 0.8 },
        { content: "test2", file: "test2.js", score: 0.6 },
      ];

      // Preload model first
      await preloadCrossEncoder();

      // Make pipeline throw on scoring
      mockPipeline.mockRejectedValueOnce(new Error("Scoring failed"));

      const results = await rerankResults("query", candidates, 1);

      // Should return original ranking
      expect(results).toHaveLength(1);
      expect(results[0]._explanation.crossEncoderUsed).toBe(false);
      expect(results[0]._explanation.crossEncoderError).toBe("Scoring failed");
    });

    it("should handle empty content gracefully", async () => {
      const candidates = [
        { content: "", file: "empty.js", score: 0.5 },
        { content: null, file: "null.js", score: 0.4 },
      ];

      mockPipeline.mockResolvedValue([
        { score: 0.5 },
        { score: 0.3 },
      ]);

      const results = await rerankResults("query", candidates, 1);

      expect(results).toHaveLength(1);
    });
  });

  // ============ resetCrossEncoder Tests ============

  describe("resetCrossEncoder", () => {
    it("should clear model state", async () => {
      await preloadCrossEncoder();
      expect(isCrossEncoderReady()).toBe(true);

      resetCrossEncoder();

      expect(isCrossEncoderReady()).toBe(false);
    });

    it("should allow model to be reloaded after reset", async () => {
      await preloadCrossEncoder();
      resetCrossEncoder();

      await preloadCrossEncoder();

      expect(pipeline).toHaveBeenCalledTimes(2);
      expect(isCrossEncoderReady()).toBe(true);
    });
  });

  // ============ DEFAULT_MODEL Tests ============

  describe("DEFAULT_MODEL", () => {
    it("should use Xenova/ms-marco-MiniLM model", () => {
      expect(DEFAULT_MODEL).toBe("Xenova/ms-marco-MiniLM-L-6-v2");
    });
  });

  // ============ Edge Cases ============

  describe("edge cases", () => {
    it("should handle single candidate", async () => {
      const candidates = [{ content: "only one", file: "one.js", score: 0.8 }];

      const results = await rerankResults("query", candidates, 5);

      expect(results).toHaveLength(1);
      expect(results[0]._explanation.crossEncoderUsed).toBe(false);
    });

    it("should handle candidate with missing _explanation", async () => {
      // Need more candidates than topK to trigger actual reranking
      const candidates = [
        { content: "test", file: "test.js", score: 0.5 },
        { content: "test2", file: "test2.js", score: 0.4 },
        { content: "test3", file: "test3.js", score: 0.3 },
      ];

      mockPipeline.mockResolvedValue([{ score: 0.6 }, { score: 0.8 }, { score: 0.5 }]);

      const results = await rerankResults("query", candidates, 2);

      expect(results[0]._explanation).toBeDefined();
      expect(results[0]._explanation.crossEncoderUsed).toBe(true);
    });

    it("should preserve existing _explanation fields", async () => {
      const candidates = [
        { 
          content: "test", 
          file: "test.js", 
          score: 0.5,
          _explanation: { existingField: "preserved" }
        },
        { content: "test2", file: "test2.js", score: 0.4 },
      ];

      mockPipeline.mockResolvedValue([{ score: 0.6 }, { score: 0.8 }]);

      const results = await rerankResults("query", candidates, 2);

      expect(results.find(r => r.file === "test.js")._explanation.existingField).toBe("preserved");
    });
  });
});
