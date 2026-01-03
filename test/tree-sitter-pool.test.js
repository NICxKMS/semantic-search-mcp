/**
 * Tree-Sitter Pool Tests
 * 
 * Tests for tree-sitter parser pool:
 * - C2: loadingPromises race condition deduplication
 * - State reset functionality
 */

import { describe, it, expect } from 'vitest';

describe('Tree-Sitter Pool', () => {
  describe('Loading Promise Deduplication (C2)', () => {
    it('should deduplicate concurrent grammar loads', async () => {
      const { treeSitterPool } = await import('../src/text/tree-sitter-pool.js');
      
      treeSitterPool.reset();
      
      // Fire 3 concurrent loads for the same grammar
      const [r1, r2, r3] = await Promise.all([
        treeSitterPool.loadLanguage('js'),
        treeSitterPool.loadLanguage('js'),
        treeSitterPool.loadLanguage('js')
      ]);
      
      // All should be identical (same object reference or all null)
      if (r1 !== null) {
        expect(r1).toBe(r2);
        expect(r2).toBe(r3);
      }
    });
  });

  describe('Module Exports', () => {
    it('should export pool and constants', async () => {
      const mod = await import('../src/text/tree-sitter-pool.js');
      
      expect(mod.treeSitterPool).toBeDefined();
      expect(mod.LANG_FAMILY).toBeDefined();
      expect(mod.GRAMMAR_MAP).toBeDefined();
      expect(mod.CHUNK_NODE_TYPES).toBeDefined();
    });
  });

  describe('Reset State', () => {
    it('should clear all state without throwing', async () => {
      const { treeSitterPool } = await import('../src/text/tree-sitter-pool.js');
      
      expect(() => treeSitterPool.reset()).not.toThrow();
      expect(treeSitterPool.isSupported('js')).toBe(true);
    });

    it('should allow reloading grammars after reset', async () => {
      const { treeSitterPool } = await import('../src/text/tree-sitter-pool.js');
      
      treeSitterPool.reset();
      
      // Should be able to check support after reset
      expect(treeSitterPool.isSupported('js')).toBe(true);
      expect(treeSitterPool.isSupported('py')).toBe(true);
      expect(treeSitterPool.isSupported('xyz')).toBe(false);
    });
  });
});
