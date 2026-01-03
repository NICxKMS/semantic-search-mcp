/**
 * Vector Math Tests
 * 
 * Tests for cosine similarity and vector operations including edge cases.
 */

import { describe, it, expect, beforeAll } from 'vitest';
import { 
  cosineSimilarity, 
  cosineSimilarityAsync, 
  computeVectorNorm,
  cosineSimilarityWithNorm,
  bufferPool,
  checkSimd
} from '../src/utils/vector-math.js';

describe('Vector Math', () => {
  // Initialize SIMD check before tests
  beforeAll(async () => {
    await checkSimd();
  });

  describe('cosineSimilarity', () => {
    it('should return 1 for identical vectors', () => {
      const a = new Float32Array([1, 2, 3, 4]);
      const b = new Float32Array([1, 2, 3, 4]);
      const result = cosineSimilarity(a, b);
      expect(result).toBeCloseTo(1, 5);
    });

    it('should return -1 for opposite vectors', () => {
      const a = new Float32Array([1, 0, 0]);
      const b = new Float32Array([-1, 0, 0]);
      const result = cosineSimilarity(a, b);
      expect(result).toBeCloseTo(-1, 5);
    });

    it('should return 0 for orthogonal vectors', () => {
      const a = new Float32Array([1, 0, 0]);
      const b = new Float32Array([0, 1, 0]);
      const result = cosineSimilarity(a, b);
      expect(result).toBeCloseTo(0, 5);
    });

    it('should return 0 for empty vectors (not NaN)', () => {
      const a = new Float32Array([]);
      const b = new Float32Array([]);
      const result = cosineSimilarity(a, b);
      expect(result).toBe(0);
      expect(Number.isNaN(result)).toBe(false);
    });

    it('should return 0 for zero vectors', () => {
      const a = new Float32Array([0, 0, 0]);
      const b = new Float32Array([0, 0, 0]);
      const result = cosineSimilarity(a, b);
      expect(result).toBe(0);
      expect(Number.isNaN(result)).toBe(false);
    });

    it('should handle single element vectors', () => {
      const a = new Float32Array([5]);
      const b = new Float32Array([3]);
      const result = cosineSimilarity(a, b);
      expect(result).toBeCloseTo(1, 5);
    });

    it('should work with regular arrays', () => {
      const a = [1, 2, 3];
      const b = [1, 2, 3];
      const result = cosineSimilarity(a, b);
      expect(result).toBeCloseTo(1, 5);
    });

    it('should handle vectors not divisible by 4 (tests remainder loop)', () => {
      const a = new Float32Array([1, 2, 3, 4, 5]);
      const b = new Float32Array([1, 2, 3, 4, 5]);
      const result = cosineSimilarity(a, b);
      expect(result).toBeCloseTo(1, 5);
    });
  });

  describe('cosineSimilarityAsync', () => {
    it('should work the same as sync version after SIMD init', async () => {
      const a = new Float32Array([1, 2, 3, 4]);
      const b = new Float32Array([1, 2, 3, 4]);
      const result = await cosineSimilarityAsync(a, b);
      expect(result).toBeCloseTo(1, 5);
    });
  });

  describe('computeVectorNorm', () => {
    it('should compute correct L2 norm', () => {
      const v = new Float32Array([3, 4]);
      const norm = computeVectorNorm(v);
      expect(norm).toBeCloseTo(5, 5);
    });

    it('should return 0 for zero vector', () => {
      const v = new Float32Array([0, 0, 0]);
      const norm = computeVectorNorm(v);
      expect(norm).toBe(0);
    });

    it('should handle empty vector', () => {
      const v = new Float32Array([]);
      const norm = computeVectorNorm(v);
      expect(norm).toBe(0);
    });
  });

  describe('cosineSimilarityWithNorm', () => {
    it('should match cosineSimilarity with pre-computed norms', () => {
      const a = new Float32Array([1, 2, 3]);
      const b = new Float32Array([4, 5, 6]);
      const normA = computeVectorNorm(a);
      const normB = computeVectorNorm(b);
      
      const withNorm = cosineSimilarityWithNorm(a, b, normA, normB);
      const regular = cosineSimilarity(a, b);
      
      expect(withNorm).toBeCloseTo(regular, 5);
    });
  });

  describe('bufferPool', () => {
    it('should return same buffer for same size', () => {
      const buf1 = bufferPool.get(10);
      const buf2 = bufferPool.get(10);
      expect(buf1).toBe(buf2);
    });

    it('should return different buffers for different sizes', () => {
      const buf1 = bufferPool.get(10);
      const buf2 = bufferPool.get(20);
      expect(buf1).not.toBe(buf2);
    });

    it('should clear buffers correctly', () => {
      bufferPool.get(100);
      bufferPool.clear();
      // After clear, should get a new buffer
      const buf1 = bufferPool.get(100);
      bufferPool.clear();
      const buf2 = bufferPool.get(100);
      expect(buf1).not.toBe(buf2);
    });
  });
});
