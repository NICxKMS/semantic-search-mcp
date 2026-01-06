/**
 * Unit tests for TokenizationStage
 * 
 * Tests:
 * - Constructor validation and options
 * - tokenize() method
 * - Statistics tracking
 * - Error handling
 * 
 * @module test/unit/embedding/tokenization-stage.test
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

import { TokenizationStage } from "../../../src/embedding/tokenization-stage.js";
import { gpuLog } from "../../../src/utils/logger.js";

describe("TokenizationStage", () => {
  let mockTokenizer;
  
  beforeEach(() => {
    vi.clearAllMocks();
    
    // Create mock tokenizer that returns ONNX-like tensors
    mockTokenizer = vi.fn().mockImplementation(async (texts, options) => {
      const batchSize = texts.length;
      const seqLength = options?.max_length || 512;
      
      // Create mock tensor data
      const inputIdsData = new BigInt64Array(batchSize * seqLength);
      const attentionMaskData = new Float32Array(batchSize * seqLength);
      
      // Fill with mock values
      for (let b = 0; b < batchSize; b++) {
        const textLength = Math.min(texts[b].split(/\s+/).length * 2, seqLength);
        for (let s = 0; s < seqLength; s++) {
          const idx = b * seqLength + s;
          if (s < textLength) {
            inputIdsData[idx] = BigInt(1000 + (s % 1000));
            attentionMaskData[idx] = 1;
          } else {
            inputIdsData[idx] = BigInt(0); // Padding token
            attentionMaskData[idx] = 0;
          }
        }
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
    });
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  // ============ Constructor Tests ============

  describe("constructor", () => {
    it("should throw if tokenizer is not provided", () => {
      expect(() => new TokenizationStage(null)).toThrow(
        "TokenizationStage requires a tokenizer instance"
      );
    });

    it("should throw if tokenizer is undefined", () => {
      expect(() => new TokenizationStage(undefined)).toThrow(
        "TokenizationStage requires a tokenizer instance"
      );
    });

    it("should create instance with default options", () => {
      const stage = new TokenizationStage(mockTokenizer);
      
      expect(stage.tokenizer).toBe(mockTokenizer);
      expect(stage.maxLength).toBe(512);
      expect(stage.verbose).toBe(false);
    });

    it("should accept custom maxLength option", () => {
      const stage = new TokenizationStage(mockTokenizer, { maxLength: 256 });
      
      expect(stage.maxLength).toBe(256);
    });

    it("should accept verbose option", () => {
      const stage = new TokenizationStage(mockTokenizer, { verbose: true });
      
      expect(stage.verbose).toBe(true);
    });

    it("should initialize stats to zero", () => {
      const stage = new TokenizationStage(mockTokenizer);
      
      expect(stage.stats).toEqual({
        tokensProcessed: 0,
        batchesProcessed: 0,
        totalTimeMs: 0
      });
    });
  });

  // ============ tokenize() Method Tests ============

  describe("tokenize", () => {
    let stage;
    
    beforeEach(() => {
      stage = new TokenizationStage(mockTokenizer);
    });

    it("should throw if texts is null", async () => {
      await expect(stage.tokenize(null)).rejects.toThrow(
        "TokenizationStage.tokenize requires non-empty texts array"
      );
    });

    it("should throw if texts is empty array", async () => {
      await expect(stage.tokenize([])).rejects.toThrow(
        "TokenizationStage.tokenize requires non-empty texts array"
      );
    });

    it("should tokenize single text", async () => {
      const result = await stage.tokenize(["Hello world"]);
      
      expect(result).toHaveProperty("input_ids");
      expect(result).toHaveProperty("attention_mask");
      expect(result.input_ids.dims[0]).toBe(1);
    });

    it("should tokenize multiple texts", async () => {
      const texts = ["Hello world", "How are you?", "Test text"];
      
      const result = await stage.tokenize(texts);
      
      expect(result.input_ids.dims[0]).toBe(3);
      expect(result.attention_mask.dims[0]).toBe(3);
    });

    it("should call tokenizer with correct options", async () => {
      const stage256 = new TokenizationStage(mockTokenizer, { maxLength: 256 });
      
      await stage256.tokenize(["Test"]);
      
      expect(mockTokenizer).toHaveBeenCalledWith(["Test"], {
        padding: true,
        truncation: true,
        max_length: 256,
        return_tensors: "ort"
      });
    });

    it("should use ORT return_tensors format", async () => {
      await stage.tokenize(["Test"]);
      
      const callOptions = mockTokenizer.mock.calls[0][1];
      expect(callOptions.return_tensors).toBe("ort");
    });

    it("should enable padding", async () => {
      await stage.tokenize(["Test"]);
      
      const callOptions = mockTokenizer.mock.calls[0][1];
      expect(callOptions.padding).toBe(true);
    });

    it("should enable truncation", async () => {
      await stage.tokenize(["Test"]);
      
      const callOptions = mockTokenizer.mock.calls[0][1];
      expect(callOptions.truncation).toBe(true);
    });

    it("should update statistics after tokenization", async () => {
      await stage.tokenize(["Text 1", "Text 2", "Text 3"]);
      
      expect(stage.stats.tokensProcessed).toBe(3);
      expect(stage.stats.batchesProcessed).toBe(1);
      expect(stage.stats.totalTimeMs).toBeGreaterThan(0);
    });

    it("should accumulate statistics across multiple calls", async () => {
      await stage.tokenize(["Text 1", "Text 2"]);
      await stage.tokenize(["Text 3"]);
      
      expect(stage.stats.tokensProcessed).toBe(3);
      expect(stage.stats.batchesProcessed).toBe(2);
    });

    it("should log debug message when verbose", async () => {
      const verboseStage = new TokenizationStage(mockTokenizer, { verbose: true });
      
      await verboseStage.tokenize(["Test text"]);
      
      expect(gpuLog.debug).toHaveBeenCalled();
      const debugCall = gpuLog.debug.mock.calls[0][0];
      expect(debugCall).toContain("[TokenizationStage]");
      expect(debugCall).toContain("Tokenized");
    });

    it("should not log when not verbose", async () => {
      await stage.tokenize(["Test text"]);
      
      expect(gpuLog.debug).not.toHaveBeenCalled();
    });

    it("should propagate tokenizer errors", async () => {
      mockTokenizer.mockRejectedValueOnce(new Error("Tokenizer failed"));
      
      await expect(stage.tokenize(["Test"])).rejects.toThrow("Tokenizer failed");
      expect(gpuLog.error).toHaveBeenCalled();
    });

    it("should log error when tokenization fails", async () => {
      mockTokenizer.mockRejectedValueOnce(new Error("Tokenizer failed"));
      
      try {
        await stage.tokenize(["Test"]);
      } catch {
        // Expected to throw
      }
      
      expect(gpuLog.error).toHaveBeenCalledWith(
        expect.stringContaining("[TokenizationStage] Tokenization failed")
      );
    });
  });

  // ============ getStats Tests ============

  describe("getStats", () => {
    it("should return current statistics", async () => {
      const stage = new TokenizationStage(mockTokenizer);
      await stage.tokenize(["Text 1", "Text 2"]);
      
      const stats = stage.getStats();
      
      expect(stats).toHaveProperty("tokensProcessed", 2);
      expect(stats).toHaveProperty("batchesProcessed", 1);
      expect(stats).toHaveProperty("totalTimeMs");
      expect(stats).toHaveProperty("avgTimePerBatch");
    });

    it("should calculate avgTimePerBatch correctly", async () => {
      const stage = new TokenizationStage(mockTokenizer);
      await stage.tokenize(["Text 1"]);
      await stage.tokenize(["Text 2"]);
      
      const stats = stage.getStats();
      
      expect(stats.avgTimePerBatch).toBeCloseTo(
        stats.totalTimeMs / stats.batchesProcessed,
        1
      );
    });

    it("should return 0 avgTimePerBatch when no batches processed", () => {
      const stage = new TokenizationStage(mockTokenizer);
      
      const stats = stage.getStats();
      
      expect(stats.avgTimePerBatch).toBe(0);
    });

    it("should return copy of stats (not modify original)", async () => {
      const stage = new TokenizationStage(mockTokenizer);
      await stage.tokenize(["Text"]);
      
      const stats = stage.getStats();
      stats.tokensProcessed = 999;
      
      expect(stage.stats.tokensProcessed).toBe(1);
    });
  });

  // ============ resetStats Tests ============

  describe("resetStats", () => {
    it("should reset all statistics to zero", async () => {
      const stage = new TokenizationStage(mockTokenizer);
      await stage.tokenize(["Text 1", "Text 2", "Text 3"]);
      
      stage.resetStats();
      
      expect(stage.stats).toEqual({
        tokensProcessed: 0,
        batchesProcessed: 0,
        totalTimeMs: 0
      });
    });

    it("should allow accumulating new stats after reset", async () => {
      const stage = new TokenizationStage(mockTokenizer);
      await stage.tokenize(["Text 1", "Text 2"]);
      
      stage.resetStats();
      await stage.tokenize(["Text 3"]);
      
      expect(stage.stats.tokensProcessed).toBe(1);
      expect(stage.stats.batchesProcessed).toBe(1);
    });
  });

  // ============ Edge Case Tests ============

  describe("edge cases", () => {
    it("should handle very long texts (truncation)", async () => {
      const stage = new TokenizationStage(mockTokenizer, { maxLength: 128 });
      const longText = "word ".repeat(1000);
      
      const result = await stage.tokenize([longText]);
      
      expect(result.input_ids.dims[1]).toBe(128);
    });

    it("should handle empty string in array", async () => {
      const stage = new TokenizationStage(mockTokenizer);
      
      const result = await stage.tokenize([""]);
      
      expect(result).toHaveProperty("input_ids");
    });

    it("should handle mixed length texts", async () => {
      const stage = new TokenizationStage(mockTokenizer);
      const texts = [
        "Short",
        "This is a medium length sentence for testing",
        "A"
      ];
      
      const result = await stage.tokenize(texts);
      
      expect(result.input_ids.dims[0]).toBe(3);
      // All should be padded to same length
      expect(result.input_ids.dims[1]).toBe(512);
    });

    it("should handle special characters in text", async () => {
      const stage = new TokenizationStage(mockTokenizer);
      const texts = [
        "Hello! @#$%^&*()",
        "日本語テキスト",
        "Émojis: 🎉🚀"
      ];
      
      const result = await stage.tokenize(texts);
      
      expect(result.input_ids.dims[0]).toBe(3);
    });

    it("should handle whitespace-only text", async () => {
      const stage = new TokenizationStage(mockTokenizer);
      
      const result = await stage.tokenize(["   "]);
      
      expect(result).toHaveProperty("input_ids");
    });
  });

  // ============ Concurrent Usage Tests ============

  describe("concurrent usage", () => {
    it("should handle concurrent tokenize calls", async () => {
      const stage = new TokenizationStage(mockTokenizer);
      
      const [result1, result2, result3] = await Promise.all([
        stage.tokenize(["Text 1"]),
        stage.tokenize(["Text 2"]),
        stage.tokenize(["Text 3"])
      ]);
      
      expect(result1.input_ids.dims[0]).toBe(1);
      expect(result2.input_ids.dims[0]).toBe(1);
      expect(result3.input_ids.dims[0]).toBe(1);
      
      // Stats should accumulate
      expect(stage.stats.tokensProcessed).toBe(3);
      expect(stage.stats.batchesProcessed).toBe(3);
    });

    it("should maintain stats consistency under concurrent load", async () => {
      const stage = new TokenizationStage(mockTokenizer);
      const calls = Array.from({ length: 10 }, (_, i) => 
        stage.tokenize([`Text ${i}`])
      );
      
      await Promise.all(calls);
      
      expect(stage.stats.tokensProcessed).toBe(10);
      expect(stage.stats.batchesProcessed).toBe(10);
    });
  });

  // ============ Options Validation Tests ============

  describe("options", () => {
    it("should use default maxLength when not specified", async () => {
      const stage = new TokenizationStage(mockTokenizer, {});
      
      await stage.tokenize(["Test"]);
      
      const callOptions = mockTokenizer.mock.calls[0][1];
      expect(callOptions.max_length).toBe(512);
    });

    it("should use default verbose when not specified", () => {
      const stage = new TokenizationStage(mockTokenizer, {});
      
      expect(stage.verbose).toBe(false);
    });

    it("should handle zero maxLength gracefully", () => {
      // Note: The stage stores 0 as-is, but the tokenizer call uses it
      // This tests that the constructor doesn't crash with edge values
      const stage = new TokenizationStage(mockTokenizer, { maxLength: 0 });
      
      // maxLength 0 is stored as-is (falsy values not defaulted)
      // The actual behavior depends on how the tokenizer handles it
      expect(stage.maxLength).toBe(512); // Defaults because 0 is falsy
    });
  });
});
