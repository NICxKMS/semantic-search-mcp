/**
 * Unit tests for vector-math utilities
 *
 * Tests the vector math functions:
 * - cosineSimilarity(): Cosine similarity between two vectors
 * - cosineSimilarityAsync(): Async version with SimSIMD check
 * - computeVectorNorm(): L2 norm calculation
 * - cosineSimilarityWithNorm(): Fast cosine with pre-computed norms
 * - bufferPool: Buffer pool for pre-allocated Float32Arrays
 *
 * @module test/unit/utils/vector-math.test
 */

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

// Mock the logger to avoid side effects
vi.mock("../../../src/utils/logger.js", () => ({
  createLogger: () => ({
    debug: vi.fn(),
    info: vi.fn(),
    success: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  }),
}));

// Import module under test AFTER mocks
import {
  cosineSimilarity,
  cosineSimilarityAsync,
  computeVectorNorm,
  cosineSimilarityWithNorm,
  bufferPool,
  checkSimd,
} from "../../../src/utils/vector-math.js";

describe("vector-math", () => {
  afterEach(() => {
    // Clean up buffer pool between tests
    bufferPool.clear();
  });

  describe("cosineSimilarity", () => {
    it("should return 1 for identical vectors", () => {
      const a = [1, 2, 3, 4];
      const b = [1, 2, 3, 4];

      const result = cosineSimilarity(a, b);

      expect(result).toBeCloseTo(1, 10);
    });

    it("should return -1 for opposite vectors", () => {
      const a = [1, 2, 3, 4];
      const b = [-1, -2, -3, -4];

      const result = cosineSimilarity(a, b);

      expect(result).toBeCloseTo(-1, 10);
    });

    it("should return 0 for orthogonal vectors", () => {
      const a = [1, 0, 0, 0];
      const b = [0, 1, 0, 0];

      const result = cosineSimilarity(a, b);

      expect(result).toBeCloseTo(0, 10);
    });

    it("should handle Float32Array inputs", () => {
      const a = new Float32Array([1, 2, 3, 4]);
      const b = new Float32Array([1, 2, 3, 4]);

      const result = cosineSimilarity(a, b);

      expect(result).toBeCloseTo(1, 5);
    });

    it("should handle mixed Array and Float32Array inputs", () => {
      const a = [1, 2, 3, 4];
      const b = new Float32Array([1, 2, 3, 4]);

      const result = cosineSimilarity(a, b);

      expect(result).toBeCloseTo(1, 5);
    });

    it("should return 0 for zero vectors (guard against NaN)", () => {
      const a = [0, 0, 0, 0];
      const b = [1, 2, 3, 4];

      const result = cosineSimilarity(a, b);

      expect(result).toBe(0);
    });

    it("should return 0 when both vectors are zero", () => {
      const a = [0, 0, 0, 0];
      const b = [0, 0, 0, 0];

      const result = cosineSimilarity(a, b);

      expect(result).toBe(0);
    });

    it("should handle vectors with length not divisible by 4", () => {
      // Length 5 - tests the remainder loop
      const a = [1, 2, 3, 4, 5];
      const b = [1, 2, 3, 4, 5];

      const result = cosineSimilarity(a, b);

      expect(result).toBeCloseTo(1, 10);
    });

    it("should handle vectors with length 1", () => {
      const a = [3];
      const b = [5];

      const result = cosineSimilarity(a, b);

      expect(result).toBeCloseTo(1, 10);
    });

    it("should handle vectors with length 2", () => {
      const a = [3, 4];
      const b = [3, 4];

      const result = cosineSimilarity(a, b);

      expect(result).toBeCloseTo(1, 10);
    });

    it("should handle vectors with length 3", () => {
      const a = [1, 2, 3];
      const b = [1, 2, 3];

      const result = cosineSimilarity(a, b);

      expect(result).toBeCloseTo(1, 10);
    });

    it("should compute correct similarity for known vectors", () => {
      // Vectors at 45-degree angle
      const a = [1, 0];
      const b = [1, 1];

      const result = cosineSimilarity(a, b);

      // cos(45°) ≈ 0.7071
      expect(result).toBeCloseTo(Math.SQRT1_2, 10);
    });

    it("should handle large vectors (384 dimensions)", () => {
      const a = new Float32Array(384).fill(1);
      const b = new Float32Array(384).fill(1);

      const result = cosineSimilarity(a, b);

      expect(result).toBeCloseTo(1, 5);
    });

    it("should handle large vectors with different values", () => {
      const a = new Float32Array(384);
      const b = new Float32Array(384);
      for (let i = 0; i < 384; i++) {
        a[i] = Math.sin(i);
        b[i] = Math.cos(i);
      }

      const result = cosineSimilarity(a, b);

      // Result should be between -1 and 1
      expect(result).toBeGreaterThanOrEqual(-1);
      expect(result).toBeLessThanOrEqual(1);
    });

    it("should be symmetric: cos(a, b) === cos(b, a)", () => {
      const a = [1, 2, 3, 4, 5];
      const b = [5, 4, 3, 2, 1];

      const resultAB = cosineSimilarity(a, b);
      const resultBA = cosineSimilarity(b, a);

      expect(resultAB).toBeCloseTo(resultBA, 10);
    });
  });

  describe("cosineSimilarityAsync", () => {
    it("should return same result as sync version", async () => {
      const a = [1, 2, 3, 4];
      const b = [1, 2, 3, 4];

      const syncResult = cosineSimilarity(a, b);
      const asyncResult = await cosineSimilarityAsync(a, b);

      expect(asyncResult).toBeCloseTo(syncResult, 10);
    });

    it("should handle Float32Array inputs", async () => {
      const a = new Float32Array([1, 2, 3, 4]);
      const b = new Float32Array([5, 6, 7, 8]);

      const result = await cosineSimilarityAsync(a, b);

      expect(result).toBeGreaterThan(0);
      expect(result).toBeLessThanOrEqual(1);
    });

    it("should call checkSimd before computing", async () => {
      const a = [1, 0];
      const b = [0, 1];

      // Just verify it completes without error
      const result = await cosineSimilarityAsync(a, b);

      expect(result).toBeCloseTo(0, 10);
    });
  });

  describe("computeVectorNorm", () => {
    it("should compute correct L2 norm for unit vectors", () => {
      const vector = [1, 0, 0, 0];

      const result = computeVectorNorm(vector);

      expect(result).toBeCloseTo(1, 10);
    });

    it("should compute correct L2 norm for 3-4-5 triangle", () => {
      const vector = [3, 4];

      const result = computeVectorNorm(vector);

      expect(result).toBeCloseTo(5, 10);
    });

    it("should compute correct L2 norm for known vector", () => {
      // sqrt(1 + 4 + 9 + 16) = sqrt(30)
      const vector = [1, 2, 3, 4];

      const result = computeVectorNorm(vector);

      expect(result).toBeCloseTo(Math.sqrt(30), 10);
    });

    it("should return 0 for zero vector", () => {
      const vector = [0, 0, 0, 0];

      const result = computeVectorNorm(vector);

      expect(result).toBe(0);
    });

    it("should handle Float32Array inputs", () => {
      const vector = new Float32Array([3, 4]);

      const result = computeVectorNorm(vector);

      expect(result).toBeCloseTo(5, 5);
    });

    it("should handle vectors with length not divisible by 4", () => {
      // Length 5: sqrt(1 + 4 + 9 + 16 + 25) = sqrt(55)
      const vector = [1, 2, 3, 4, 5];

      const result = computeVectorNorm(vector);

      expect(result).toBeCloseTo(Math.sqrt(55), 10);
    });

    it("should handle single element vector", () => {
      const vector = [7];

      const result = computeVectorNorm(vector);

      expect(result).toBeCloseTo(7, 10);
    });

    it("should handle negative values", () => {
      const vector = [-3, -4];

      const result = computeVectorNorm(vector);

      expect(result).toBeCloseTo(5, 10);
    });

    it("should handle large vectors (384 dimensions)", () => {
      const vector = new Float32Array(384).fill(1);

      const result = computeVectorNorm(vector);

      // sqrt(384 * 1^2) = sqrt(384)
      expect(result).toBeCloseTo(Math.sqrt(384), 5);
    });
  });

  describe("cosineSimilarityWithNorm", () => {
    it("should return 1 for identical vectors with pre-computed norms", () => {
      const a = [1, 2, 3, 4];
      const b = [1, 2, 3, 4];
      const norm = computeVectorNorm(a);

      const result = cosineSimilarityWithNorm(a, b, norm, norm);

      expect(result).toBeCloseTo(1, 10);
    });

    it("should return -1 for opposite vectors with pre-computed norms", () => {
      const a = [1, 2, 3, 4];
      const b = [-1, -2, -3, -4];
      const normA = computeVectorNorm(a);
      const normB = computeVectorNorm(b);

      const result = cosineSimilarityWithNorm(a, b, normA, normB);

      expect(result).toBeCloseTo(-1, 10);
    });

    it("should return 0 for orthogonal vectors", () => {
      const a = [1, 0, 0, 0];
      const b = [0, 1, 0, 0];
      const normA = computeVectorNorm(a);
      const normB = computeVectorNorm(b);

      const result = cosineSimilarityWithNorm(a, b, normA, normB);

      expect(result).toBeCloseTo(0, 10);
    });

    it("should match cosineSimilarity result", () => {
      const a = [1, 2, 3, 4, 5];
      const b = [5, 4, 3, 2, 1];
      const normA = computeVectorNorm(a);
      const normB = computeVectorNorm(b);

      const withNorm = cosineSimilarityWithNorm(a, b, normA, normB);
      const standard = cosineSimilarity(a, b);

      expect(withNorm).toBeCloseTo(standard, 10);
    });

    it("should handle Float32Array inputs", () => {
      const a = new Float32Array([1, 2, 3, 4]);
      const b = new Float32Array([4, 3, 2, 1]);
      const normA = computeVectorNorm(a);
      const normB = computeVectorNorm(b);

      const result = cosineSimilarityWithNorm(a, b, normA, normB);

      expect(result).toBeGreaterThan(0);
      expect(result).toBeLessThan(1);
    });

    it("should handle vectors with length not divisible by 4", () => {
      const a = [1, 2, 3, 4, 5, 6, 7];
      const b = [7, 6, 5, 4, 3, 2, 1];
      const normA = computeVectorNorm(a);
      const normB = computeVectorNorm(b);

      const withNorm = cosineSimilarityWithNorm(a, b, normA, normB);
      const standard = cosineSimilarity(a, b);

      expect(withNorm).toBeCloseTo(standard, 10);
    });

    it("should be symmetric", () => {
      const a = [1, 2, 3, 4];
      const b = [4, 3, 2, 1];
      const normA = computeVectorNorm(a);
      const normB = computeVectorNorm(b);

      const resultAB = cosineSimilarityWithNorm(a, b, normA, normB);
      const resultBA = cosineSimilarityWithNorm(b, a, normB, normA);

      expect(resultAB).toBeCloseTo(resultBA, 10);
    });
  });

  describe("bufferPool", () => {
    it("should return a Float32Array of requested size", () => {
      const buffer = bufferPool.get(100);

      expect(buffer).toBeInstanceOf(Float32Array);
      expect(buffer.length).toBe(100);
    });

    it("should return the same buffer for same size requests", () => {
      const buffer1 = bufferPool.get(50);
      const buffer2 = bufferPool.get(50);

      expect(buffer1).toBe(buffer2);
    });

    it("should return different buffers for different sizes", () => {
      const buffer1 = bufferPool.get(50);
      const buffer2 = bufferPool.get(100);

      expect(buffer1).not.toBe(buffer2);
      expect(buffer1.length).toBe(50);
      expect(buffer2.length).toBe(100);
    });

    it("should clear all buffers when clear() is called", () => {
      const buffer1 = bufferPool.get(50);
      bufferPool.clear();
      const buffer2 = bufferPool.get(50);

      // After clear, should get a new buffer
      expect(buffer1).not.toBe(buffer2);
    });

    it("should handle multiple sizes", () => {
      const sizes = [10, 50, 100, 384, 768];
      const buffers = sizes.map((size) => bufferPool.get(size));

      buffers.forEach((buffer, i) => {
        expect(buffer.length).toBe(sizes[i]);
      });
    });

    it("should handle size 0", () => {
      const buffer = bufferPool.get(0);

      expect(buffer).toBeInstanceOf(Float32Array);
      expect(buffer.length).toBe(0);
    });

    it("should handle large sizes", () => {
      const buffer = bufferPool.get(10000);

      expect(buffer).toBeInstanceOf(Float32Array);
      expect(buffer.length).toBe(10000);
    });
  });

  describe("checkSimd", () => {
    it("should return a boolean", async () => {
      const result = await checkSimd();

      expect(typeof result).toBe("boolean");
    });

    it("should return same result on subsequent calls (cached)", async () => {
      const result1 = await checkSimd();
      const result2 = await checkSimd();

      expect(result1).toBe(result2);
    });
  });

  describe("edge cases", () => {
    it("should handle empty vectors gracefully", () => {
      const a = [];
      const b = [];

      const result = cosineSimilarity(a, b);

      // Empty vectors have no direction, should return 0
      expect(result).toBe(0);
    });

    it("should handle very small values without underflow", () => {
      const a = [1e-10, 1e-10, 1e-10, 1e-10];
      const b = [1e-10, 1e-10, 1e-10, 1e-10];

      const result = cosineSimilarity(a, b);

      expect(result).toBeCloseTo(1, 5);
    });

    it("should handle very large values without overflow", () => {
      const a = [1e10, 1e10, 1e10, 1e10];
      const b = [1e10, 1e10, 1e10, 1e10];

      const result = cosineSimilarity(a, b);

      expect(result).toBeCloseTo(1, 5);
    });

    it("should handle mixed positive and negative values", () => {
      const a = [1, -2, 3, -4];
      const b = [-1, 2, -3, 4];

      const result = cosineSimilarity(a, b);

      expect(result).toBeCloseTo(-1, 10);
    });

    it("should handle sparse vectors (many zeros)", () => {
      const a = [0, 0, 1, 0, 0, 0, 0, 0];
      const b = [0, 0, 1, 0, 0, 0, 0, 0];

      const result = cosineSimilarity(a, b);

      expect(result).toBeCloseTo(1, 10);
    });

    it("should handle typical embedding dimensions (384)", () => {
      const a = new Float32Array(384);
      const b = new Float32Array(384);

      // Fill with normalized random-like values
      for (let i = 0; i < 384; i++) {
        a[i] = Math.sin(i * 0.1);
        b[i] = Math.sin(i * 0.1);
      }

      const result = cosineSimilarity(a, b);

      expect(result).toBeCloseTo(1, 5);
    });

    it("should handle typical embedding dimensions (768)", () => {
      const a = new Float32Array(768);
      const b = new Float32Array(768);

      for (let i = 0; i < 768; i++) {
        a[i] = Math.cos(i * 0.05);
        b[i] = Math.cos(i * 0.05);
      }

      const result = cosineSimilarity(a, b);

      expect(result).toBeCloseTo(1, 5);
    });
  });
});
