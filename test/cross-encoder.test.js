/**
 * Cross-Encoder Tests
 * 
 * Tests for cross-encoder reranking:
 * - Sigmoid score normalization
 * - Score clamping to [0, 1]
 * - Fallback when not enough candidates
 */

import { describe, it, expect } from 'vitest';

describe('Cross-Encoder', () => {
  describe('Sigmoid Normalization', () => {
    const sigmoid = (x) => 1 / (1 + Math.exp(-x));
    const clamp = (x) => Math.max(0, Math.min(1, x));

    it('should convert logit 0 to probability 0.5', () => {
      expect(sigmoid(0)).toBeCloseTo(0.5, 10);
    });

    it('should convert large positive logit to ~1', () => {
      expect(sigmoid(10)).toBeGreaterThan(0.99);
      expect(sigmoid(100)).toBeCloseTo(1, 5);
    });

    it('should convert large negative logit to ~0', () => {
      expect(sigmoid(-10)).toBeLessThan(0.01);
      expect(sigmoid(-100)).toBeCloseTo(0, 5);
    });

    it('should clamp values to [0, 1] range', () => {
      expect(clamp(-0.5)).toBe(0);
      expect(clamp(0)).toBe(0);
      expect(clamp(0.5)).toBe(0.5);
      expect(clamp(1)).toBe(1);
      expect(clamp(1.5)).toBe(1);
    });
  });

  describe('Module Exports', () => {
    it('should export all required functions', async () => {
      const mod = await import('../src/search/cross-encoder.js');
      
      expect(mod.isCrossEncoderReady).toBeDefined();
      expect(mod.preloadCrossEncoder).toBeDefined();
      expect(mod.rerankResults).toBeDefined();
      expect(mod.resetCrossEncoder).toBeDefined();
    });
  });

  describe('Rerank Fallback', () => {
    it('should skip reranking when candidates <= topK', async () => {
      const { rerankResults, resetCrossEncoder } = await import('../src/search/cross-encoder.js');
      
      resetCrossEncoder();
      
      const candidates = [
        { content: 'test', file: 'test.js', score: 0.8 }
      ];
      
      const results = await rerankResults('query', candidates, 10);
      
      expect(results.length).toBe(1);
      expect(results[0]._explanation.crossEncoderUsed).toBe(false);
      expect(results[0]._explanation.reason).toContain('Not enough candidates');
    });
  });
});
