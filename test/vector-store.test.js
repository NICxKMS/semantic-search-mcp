import { describe, it, expect, beforeEach } from 'vitest';
import { VectorStore } from '../src/core/vector-store.js';

/**
 * Creates a mock chunk for testing
 * @param {string} file - File path
 * @param {number} [id] - Optional unique id for tracking
 * @returns {object} Mock chunk object
 */
function createMockChunk(file, id = 0) {
  return {
    file,
    text: `chunk content ${id}`,
    startLine: 1,
    endLine: 10,
    vector: new Array(384).fill(0.1 * id),
    id
  };
}

describe('VectorStore', () => {
  let store;

  beforeEach(() => {
    store = new VectorStore({ maxVectors: 10, evictionRatio: 0.3 });
  });

  describe('basic operations', () => {
    it('should add chunks and track size', () => {
      store.add(createMockChunk('file1.js', 1));
      store.add(createMockChunk('file2.js', 2));

      expect(store.size).toBe(2);
      expect(store.getAll()).toHaveLength(2);
    });

    it('should track files in fileIndex', () => {
      store.add(createMockChunk('file1.js', 1));
      store.add(createMockChunk('file1.js', 2));
      store.add(createMockChunk('file2.js', 3));

      expect(store.hasFile('file1.js')).toBe(true);
      expect(store.hasFile('file2.js')).toBe(true);
      expect(store.hasFile('file3.js')).toBe(false);
    });

    it('should get chunks for a specific file', () => {
      store.add(createMockChunk('file1.js', 1));
      store.add(createMockChunk('file1.js', 2));
      store.add(createMockChunk('file2.js', 3));

      const file1Chunks = store.getFileChunks('file1.js');
      expect(file1Chunks).toHaveLength(2);
      expect(file1Chunks[0].id).toBe(1);
      expect(file1Chunks[1].id).toBe(2);
    });

    it('should remove file and its chunks', () => {
      store.add(createMockChunk('file1.js', 1));
      store.add(createMockChunk('file1.js', 2));
      store.add(createMockChunk('file2.js', 3));

      const removed = store.removeFile('file1.js');
      expect(removed).toBe(true);
      expect(store.hasFile('file1.js')).toBe(false);
      expect(store.hasFile('file2.js')).toBe(true);
      expect(store.needsCompaction).toBe(true);
    });

    it('should return false when removing non-existent file', () => {
      store.add(createMockChunk('file1.js', 1));
      const removed = store.removeFile('non-existent.js');
      expect(removed).toBe(false);
    });
  });

  describe('FIFO eviction', () => {
    it('should evict oldest vectors when maxVectors is reached', () => {
      // Fill to capacity (maxVectors = 10)
      for (let i = 0; i < 10; i++) {
        store.add(createMockChunk(`file${i}.js`, i));
      }
      expect(store.size).toBe(10);

      // Add one more - should trigger eviction (30% = 3 vectors)
      store.add(createMockChunk('new-file.js', 100));

      // After eviction: 10 - 3 evicted + 1 new = 8 active vectors
      // But size includes null slots, so we check active count
      const stats = store.getStats();
      expect(stats.activeVectors).toBe(8);
      expect(stats.evictedSlots).toBe(3);
    });

    it('should evict in FIFO order (first added, first evicted)', () => {
      // Fill with numbered chunks
      for (let i = 0; i < 10; i++) {
        store.add(createMockChunk(`file${i}.js`, i));
      }

      // Trigger eviction by adding more
      store.add(createMockChunk('new-file.js', 100));

      // First 3 should be evicted (ids 0, 1, 2)
      expect(store.hasFile('file0.js')).toBe(false);
      expect(store.hasFile('file1.js')).toBe(false);
      expect(store.hasFile('file2.js')).toBe(false);

      // Later files should still exist
      expect(store.hasFile('file3.js')).toBe(true);
      expect(store.hasFile('file9.js')).toBe(true);
      expect(store.hasFile('new-file.js')).toBe(true);
    });

    it('should clean up fileIndex for fully evicted files', () => {
      // Add multiple chunks for same file at different positions
      store.add(createMockChunk('early-file.js', 0));
      store.add(createMockChunk('early-file.js', 1));
      
      // Fill remaining capacity
      for (let i = 2; i < 10; i++) {
        store.add(createMockChunk(`file${i}.js`, i));
      }

      // Trigger eviction - first 3 chunks should be evicted
      store.add(createMockChunk('new-file.js', 100));

      // early-file.js had chunks at indices 0 and 1, both should be evicted
      expect(store.hasFile('early-file.js')).toBe(false);
      
      // fileIndex should not contain the evicted file
      expect(store.fileIndex.has('early-file.js')).toBe(false);
    });

    it('should preserve remaining chunks when file is partially evicted', () => {
      // Add same file across eviction boundary
      store.add(createMockChunk('spanning-file.js', 0));  // Will be evicted
      store.add(createMockChunk('spanning-file.js', 1));  // Will be evicted
      store.add(createMockChunk('spanning-file.js', 2));  // Will be evicted
      store.add(createMockChunk('spanning-file.js', 3));  // Survives
      store.add(createMockChunk('spanning-file.js', 4));  // Survives
      
      // Fill remaining capacity with other files
      for (let i = 5; i < 10; i++) {
        store.add(createMockChunk(`file${i}.js`, i));
      }

      // Trigger eviction
      store.add(createMockChunk('new-file.js', 100));

      // File should still exist with remaining chunks
      expect(store.hasFile('spanning-file.js')).toBe(true);
      
      // But should only have 2 chunks (indices 3, 4 survived)
      const chunks = store.getFileChunks('spanning-file.js');
      expect(chunks).toHaveLength(2);
      expect(chunks[0].id).toBe(3);
      expect(chunks[1].id).toBe(4);
    });

    it('should set needsCompaction flag after eviction', () => {
      // Fill to capacity
      for (let i = 0; i < 10; i++) {
        store.add(createMockChunk(`file${i}.js`, i));
      }
      
      expect(store.needsCompaction).toBe(false);

      // Trigger eviction
      store.add(createMockChunk('new-file.js', 100));

      expect(store.needsCompaction).toBe(true);
    });

    it('should skip already-null entries during eviction', () => {
      // Fill store
      for (let i = 0; i < 10; i++) {
        store.add(createMockChunk(`file${i}.js`, i));
      }

      // Manually remove some early files (creates null entries)
      store.removeFile('file0.js');
      store.removeFile('file1.js');

      // Trigger eviction - should skip null entries and evict next available
      store.add(createMockChunk('new-file.js', 100));

      // file2.js should be evicted (first non-null)
      expect(store.hasFile('file2.js')).toBe(false);
      
      // Later files should survive
      expect(store.hasFile('file5.js')).toBe(true);
    });
  });

  describe('compaction', () => {
    it('should remove null entries during compact', () => {
      store.add(createMockChunk('file1.js', 1));
      store.add(createMockChunk('file2.js', 2));
      store.add(createMockChunk('file3.js', 3));

      // Remove middle file
      store.removeFile('file2.js');
      expect(store.vectors[1]).toBe(null);

      // Compact
      store.compact();

      // Should have no null entries
      expect(store.vectors).toHaveLength(2);
      expect(store.vectors.every(v => v !== null)).toBe(true);
      expect(store.needsCompaction).toBe(false);
    });

    it('should rebuild fileIndex after compact', () => {
      store.add(createMockChunk('file1.js', 1));
      store.add(createMockChunk('file2.js', 2));
      store.add(createMockChunk('file3.js', 3));

      store.removeFile('file2.js');
      store.compact();

      // fileIndex should reflect new indices
      const file1Indices = store.fileIndex.get('file1.js');
      const file3Indices = store.fileIndex.get('file3.js');
      
      expect(file1Indices).toContain(0);
      expect(file3Indices).toContain(1);
    });

    it('should compact only when needed via compactIfNeeded', () => {
      store.add(createMockChunk('file1.js', 1));
      store.add(createMockChunk('file2.js', 2));

      // No compaction needed
      store.compactIfNeeded();
      expect(store.vectors).toHaveLength(2);

      // Now remove and check
      store.removeFile('file1.js');
      expect(store.needsCompaction).toBe(true);

      store.compactIfNeeded();
      expect(store.vectors).toHaveLength(1);
      expect(store.needsCompaction).toBe(false);
    });
  });

  describe('setAll and rebuildIndex', () => {
    it('should set vectors and rebuild index', () => {
      const vectors = [
        createMockChunk('file1.js', 1),
        createMockChunk('file1.js', 2),
        createMockChunk('file2.js', 3)
      ];

      store.setAll(vectors);

      expect(store.size).toBe(3);
      expect(store.hasFile('file1.js')).toBe(true);
      expect(store.hasFile('file2.js')).toBe(true);
      expect(store.getFileChunks('file1.js')).toHaveLength(2);
    });
  });

  describe('getStats', () => {
    it('should return accurate statistics', () => {
      for (let i = 0; i < 5; i++) {
        store.add(createMockChunk(`file${i}.js`, i));
      }

      store.removeFile('file0.js');

      const stats = store.getStats();
      expect(stats.totalSlots).toBe(5);
      expect(stats.activeVectors).toBe(4);
      expect(stats.evictedSlots).toBe(1);
      expect(stats.maxVectors).toBe(10);
      expect(stats.utilizationPercent).toBe(40);
    });
  });

  describe('clear', () => {
    it('should clear all vectors and reset state', () => {
      store.add(createMockChunk('file1.js', 1));
      store.add(createMockChunk('file2.js', 2));
      store.removeFile('file1.js');

      store.clear();

      expect(store.size).toBe(0);
      expect(store.fileIndex.size).toBe(0);
      expect(store.needsCompaction).toBe(false);
    });
  });
});
