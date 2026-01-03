/**
 * Chunker Tests
 * 
 * Tests for text chunking:
 * - Stats deep copy immutability
 * - Reference isolation
 */

import { describe, it, expect } from 'vitest';

describe('Chunker', () => {
  describe('Stats Deep Copy Immutability', () => {
    it('should return independent copies', async () => {
      const { getChunkingStats, resetChunkingStats } = await import('../src/text/chunker.js');
      
      resetChunkingStats();
      
      const stats1 = getChunkingStats();
      const stats2 = getChunkingStats();
      
      // Mutate first copy
      stats1.treeSitter.total = 999;
      stats1.treeSitter.byExt['mutated'] = 123;
      
      // Second copy should be unaffected
      expect(stats2.treeSitter.total).toBe(0);
      expect(stats2.treeSitter.byExt['mutated']).toBeUndefined();
    });

    it('should not share byExt object references', async () => {
      const { getChunkingStats, resetChunkingStats } = await import('../src/text/chunker.js');
      
      resetChunkingStats();
      
      const stats1 = getChunkingStats();
      const stats2 = getChunkingStats();
      
      expect(stats1.treeSitter.byExt).not.toBe(stats2.treeSitter.byExt);
      expect(stats1.regex.byExt).not.toBe(stats2.regex.byExt);
    });
  });

  describe('Module Exports', () => {
    it('should export chunking functions', async () => {
      const mod = await import('../src/text/chunker.js');
      
      expect(mod.smartChunk).toBeDefined();
      expect(mod.getChunkingStats).toBeDefined();
      expect(mod.resetChunkingStats).toBeDefined();
    });
  });
});
