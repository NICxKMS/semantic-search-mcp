/**
 * Unit tests for VectorStore
 * 
 * Tests in-memory vector storage with:
 * - Basic CRUD operations (add, remove, get)
 * - FIFO eviction when at capacity
 * - Memory limits configuration
 * - File index management (O(1) removal)
 * - Compaction and deferred compaction
 * - Statistics and utility methods
 * - Edge cases and error conditions
 * 
 * @module test/unit/core/vector-store.test
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import { VectorStore } from "../../../src/core/vector-store.js";
import { DEFAULT_MAX_VECTORS, DEFAULT_EVICTION_RATIO } from "../../../src/core/constants.js";

// Mock logger to avoid noise in tests
vi.mock("../../../src/utils/logger.js", () => ({
  cacheLog: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn()
  }
}));

// Helper to create a mock chunk
function createChunk(file, id = 1) {
  return {
    file,
    id: `${file}-chunk-${id}`,
    text: `content of chunk ${id} from ${file}`,
    vector: [0.1, 0.2, 0.3, 0.4], // Simple mock vector
    startLine: id * 10,
    endLine: id * 10 + 9
  };
}

// Run tests sequentially to avoid shared state issues
describe("VectorStore", { sequential: true }, () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // ==========================================================================
  // Constructor Tests
  // ==========================================================================

  describe("constructor", () => {
    it("initializes with default options", () => {
      const store = new VectorStore();
      expect(store.maxVectors).toBe(DEFAULT_MAX_VECTORS);
      expect(store.evictionRatio).toBe(DEFAULT_EVICTION_RATIO);
      expect(store.size).toBe(0);
      expect(store.vectors).toEqual([]);
      expect(store.fileIndex).toBeInstanceOf(Map);
      expect(store.needsCompaction).toBe(false);
    });

    it("accepts custom maxVectors option", () => {
      const store = new VectorStore({ maxVectors: 5000 });
      expect(store.maxVectors).toBe(5000);
    });

    it("accepts custom evictionRatio option", () => {
      const store = new VectorStore({ evictionRatio: 0.2 });
      expect(store.evictionRatio).toBe(0.2);
    });

    it("accepts multiple custom options", () => {
      const store = new VectorStore({
        maxVectors: 1000,
        evictionRatio: 0.15
      });
      expect(store.maxVectors).toBe(1000);
      expect(store.evictionRatio).toBe(0.15);
    });

    it("handles empty options object", () => {
      const store = new VectorStore({});
      expect(store.maxVectors).toBe(DEFAULT_MAX_VECTORS);
      expect(store.evictionRatio).toBe(DEFAULT_EVICTION_RATIO);
    });
  });

  // ==========================================================================
  // size Property Tests
  // ==========================================================================

  describe("size property", () => {
    it("returns 0 for empty store", () => {
      const store = new VectorStore();
      expect(store.size).toBe(0);
    });

    it("returns correct count after adding chunks", () => {
      const store = new VectorStore();
      store.add(createChunk("file1.js", 1));
      expect(store.size).toBe(1);
      
      store.add(createChunk("file1.js", 2));
      expect(store.size).toBe(2);
      
      store.add(createChunk("file2.js", 1));
      expect(store.size).toBe(3);
    });

    it("includes null slots in size (before compaction)", () => {
      const store = new VectorStore();
      store.add(createChunk("file1.js", 1));
      store.add(createChunk("file2.js", 1));
      store.removeFile("file1.js");
      // Size includes null slots until compaction
      expect(store.size).toBe(2);
    });

    it("reflects correct size after compaction", () => {
      const store = new VectorStore();
      store.add(createChunk("file1.js", 1));
      store.add(createChunk("file2.js", 1));
      store.removeFile("file1.js");
      store.compact();
      expect(store.size).toBe(1);
    });
  });

  // ==========================================================================
  // add() Tests
  // ==========================================================================

  describe("add()", () => {
    it("adds a single chunk", () => {
      const store = new VectorStore();
      const chunk = createChunk("test.js", 1);
      store.add(chunk);
      
      expect(store.size).toBe(1);
      expect(store.vectors[0]).toBe(chunk);
    });

    it("adds multiple chunks from the same file", () => {
      const store = new VectorStore();
      store.add(createChunk("test.js", 1));
      store.add(createChunk("test.js", 2));
      store.add(createChunk("test.js", 3));
      
      expect(store.size).toBe(3);
      expect(store.hasFile("test.js")).toBe(true);
    });

    it("adds chunks from multiple files", () => {
      const store = new VectorStore();
      store.add(createChunk("file1.js", 1));
      store.add(createChunk("file2.js", 1));
      store.add(createChunk("file3.js", 1));
      
      expect(store.size).toBe(3);
      expect(store.hasFile("file1.js")).toBe(true);
      expect(store.hasFile("file2.js")).toBe(true);
      expect(store.hasFile("file3.js")).toBe(true);
    });

    it("updates file index correctly", () => {
      const store = new VectorStore();
      store.add(createChunk("test.js", 1));
      store.add(createChunk("test.js", 2));
      
      const indices = store.fileIndex.get("test.js");
      expect(indices).toBeInstanceOf(Set);
      expect(indices.size).toBe(2);
      expect(indices.has(0)).toBe(true);
      expect(indices.has(1)).toBe(true);
    });

    it("triggers eviction when at capacity", () => {
      const store = new VectorStore({ maxVectors: 10, evictionRatio: 0.2 });
      
      // Add exactly maxVectors chunks
      for (let i = 0; i < 10; i++) {
        store.add(createChunk(`file${i}.js`, 1));
      }
      expect(store.size).toBe(10);
      
      // Adding one more should trigger eviction
      store.add(createChunk("overflow.js", 1));
      
      // 20% of 10 = 2 evicted, then 1 added = 10 + 1 slots (2 null + 9 valid)
      expect(store.needsCompaction).toBe(true);
    });
  });

  // ==========================================================================
  // addDirect() Tests
  // ==========================================================================

  describe("addDirect()", () => {
    it("adds chunk without WAL (used during replay)", () => {
      const store = new VectorStore();
      const chunk = createChunk("test.js", 1);
      store.addDirect(chunk);
      
      expect(store.size).toBe(1);
      expect(store.vectors[0]).toBe(chunk);
    });

    it("behaves identically to add() for storage", () => {
      const store1 = new VectorStore();
      const store2 = new VectorStore();
      const chunk = createChunk("test.js", 1);
      
      store1.add(chunk);
      store2.addDirect(chunk);
      
      expect(store1.size).toBe(store2.size);
      expect(store1.vectors).toEqual(store2.vectors);
    });
  });

  // ==========================================================================
  // getAll() Tests
  // ==========================================================================

  describe("getAll()", () => {
    it("returns empty array for empty store", () => {
      const store = new VectorStore();
      expect(store.getAll()).toEqual([]);
    });

    it("returns all vectors including null slots", () => {
      const store = new VectorStore();
      store.add(createChunk("file1.js", 1));
      store.add(createChunk("file2.js", 1));
      store.removeFile("file1.js");
      
      const all = store.getAll();
      expect(all.length).toBe(2);
      expect(all[0]).toBe(null);
      expect(all[1]).not.toBe(null);
    });

    it("returns reference to internal array", () => {
      const store = new VectorStore();
      store.add(createChunk("test.js", 1));
      const all = store.getAll();
      expect(all).toBe(store.vectors);
    });
  });

  // ==========================================================================
  // setAll() Tests
  // ==========================================================================

  describe("setAll()", () => {
    it("sets vectors and rebuilds index", () => {
      const store = new VectorStore();
      const vectors = [
        createChunk("file1.js", 1),
        createChunk("file1.js", 2),
        createChunk("file2.js", 1)
      ];
      
      store.setAll(vectors);
      
      expect(store.size).toBe(3);
      expect(store.hasFile("file1.js")).toBe(true);
      expect(store.hasFile("file2.js")).toBe(true);
    });

    it("replaces existing vectors", () => {
      const store = new VectorStore();
      store.add(createChunk("old.js", 1));
      expect(store.hasFile("old.js")).toBe(true);
      
      store.setAll([createChunk("new.js", 1)]);
      
      expect(store.size).toBe(1);
      expect(store.hasFile("old.js")).toBe(false);
      expect(store.hasFile("new.js")).toBe(true);
    });

    it("handles empty array", () => {
      const store = new VectorStore();
      store.add(createChunk("test.js", 1));
      store.setAll([]);
      
      expect(store.size).toBe(0);
      expect(store.fileIndex.size).toBe(0);
    });

    it("correctly indexes vectors with null entries", () => {
      const store = new VectorStore();
      const vectors = [
        createChunk("file1.js", 1),
        null,
        createChunk("file2.js", 1)
      ];
      
      store.setAll(vectors);
      
      expect(store.size).toBe(3);
      expect(store.fileIndex.get("file1.js").has(0)).toBe(true);
      expect(store.fileIndex.get("file2.js").has(2)).toBe(true);
    });
  });

  // ==========================================================================
  // removeFile() Tests
  // ==========================================================================

  describe("removeFile()", () => {
    it("removes all chunks for a file", () => {
      const store = new VectorStore();
      store.add(createChunk("file1.js", 1));
      store.add(createChunk("file1.js", 2));
      store.add(createChunk("file2.js", 1));
      
      const result = store.removeFile("file1.js");
      
      expect(result).toBe(true);
      expect(store.hasFile("file1.js")).toBe(false);
      expect(store.hasFile("file2.js")).toBe(true);
    });

    it("marks chunks as null instead of removing", () => {
      const store = new VectorStore();
      store.add(createChunk("file1.js", 1));
      store.add(createChunk("file2.js", 1));
      
      store.removeFile("file1.js");
      
      expect(store.vectors[0]).toBe(null);
      expect(store.vectors[1]).not.toBe(null);
    });

    it("sets needsCompaction flag", () => {
      const store = new VectorStore();
      store.add(createChunk("test.js", 1));
      expect(store.needsCompaction).toBe(false);
      
      store.removeFile("test.js");
      
      expect(store.needsCompaction).toBe(true);
    });

    it("returns false for non-existent file", () => {
      const store = new VectorStore();
      store.add(createChunk("exists.js", 1));
      
      const result = store.removeFile("notexists.js");
      
      expect(result).toBe(false);
    });

    it("removes file from fileIndex", () => {
      const store = new VectorStore();
      store.add(createChunk("test.js", 1));
      expect(store.fileIndex.has("test.js")).toBe(true);
      
      store.removeFile("test.js");
      
      expect(store.fileIndex.has("test.js")).toBe(false);
    });

    it("handles removing file with multiple chunks", () => {
      const store = new VectorStore();
      for (let i = 0; i < 5; i++) {
        store.add(createChunk("target.js", i));
      }
      store.add(createChunk("other.js", 1));
      
      store.removeFile("target.js");
      
      // First 5 slots should be null
      for (let i = 0; i < 5; i++) {
        expect(store.vectors[i]).toBe(null);
      }
      expect(store.vectors[5]).not.toBe(null);
    });
  });

  // ==========================================================================
  // removeFileDirect() Tests
  // ==========================================================================

  describe("removeFileDirect()", () => {
    it("removes file and compacts immediately", () => {
      const store = new VectorStore();
      store.add(createChunk("file1.js", 1));
      store.add(createChunk("file2.js", 1));
      
      store.removeFileDirect("file1.js");
      
      // Should have compacted, so only 1 entry
      expect(store.size).toBe(1);
      expect(store.needsCompaction).toBe(false);
    });

    it("handles non-existent file gracefully", () => {
      const store = new VectorStore();
      store.add(createChunk("exists.js", 1));
      
      // Should not throw
      store.removeFileDirect("notexists.js");
      
      expect(store.size).toBe(1);
    });

    it("rebuilds index after removal", () => {
      const store = new VectorStore();
      store.add(createChunk("file1.js", 1));
      store.add(createChunk("file2.js", 1));
      
      store.removeFileDirect("file1.js");
      
      // file2.js should now be at index 0
      expect(store.fileIndex.get("file2.js").has(0)).toBe(true);
    });
  });

  // ==========================================================================
  // compact() Tests
  // ==========================================================================

  describe("compact()", () => {
    it("removes null entries from vectors", () => {
      const store = new VectorStore();
      store.add(createChunk("file1.js", 1));
      store.add(createChunk("file2.js", 1));
      store.add(createChunk("file3.js", 1));
      store.removeFile("file2.js");
      
      expect(store.vectors[1]).toBe(null);
      
      store.compact();
      
      expect(store.size).toBe(2);
      expect(store.vectors.every(v => v !== null)).toBe(true);
    });

    it("resets needsCompaction flag", () => {
      const store = new VectorStore();
      store.add(createChunk("test.js", 1));
      store.removeFile("test.js");
      expect(store.needsCompaction).toBe(true);
      
      store.compact();
      
      expect(store.needsCompaction).toBe(false);
    });

    it("rebuilds fileIndex with correct indices", () => {
      const store = new VectorStore();
      store.add(createChunk("file1.js", 1)); // idx 0
      store.add(createChunk("file2.js", 1)); // idx 1
      store.add(createChunk("file3.js", 1)); // idx 2
      
      store.removeFile("file2.js");
      store.compact();
      
      // After compaction: file1.js at 0, file3.js at 1
      expect(store.fileIndex.get("file1.js").has(0)).toBe(true);
      expect(store.fileIndex.get("file3.js").has(1)).toBe(true);
    });

    it("handles multiple null entries", () => {
      const store = new VectorStore();
      store.add(createChunk("file1.js", 1));
      store.add(createChunk("file2.js", 1));
      store.add(createChunk("file3.js", 1));
      store.add(createChunk("file4.js", 1));
      
      store.removeFile("file1.js");
      store.removeFile("file3.js");
      store.compact();
      
      expect(store.size).toBe(2);
      expect(store.hasFile("file2.js")).toBe(true);
      expect(store.hasFile("file4.js")).toBe(true);
    });

    it("handles empty store", () => {
      const store = new VectorStore();
      store.compact();
      expect(store.size).toBe(0);
    });

    it("handles store with all nulls", () => {
      const store = new VectorStore();
      store.add(createChunk("file1.js", 1));
      store.add(createChunk("file2.js", 1));
      store.removeFile("file1.js");
      store.removeFile("file2.js");
      
      store.compact();
      
      expect(store.size).toBe(0);
      expect(store.fileIndex.size).toBe(0);
    });
  });

  // ==========================================================================
  // compactIfNeeded() Tests
  // ==========================================================================

  describe("compactIfNeeded()", () => {
    it("compacts when needsCompaction is true", () => {
      const store = new VectorStore();
      store.add(createChunk("test.js", 1));
      store.removeFile("test.js");
      expect(store.needsCompaction).toBe(true);
      
      store.compactIfNeeded();
      
      expect(store.needsCompaction).toBe(false);
      expect(store.size).toBe(0);
    });

    it("does nothing when needsCompaction is false", () => {
      const store = new VectorStore();
      store.add(createChunk("test.js", 1));
      store.add(createChunk("test.js", 2));
      
      const sizeBefore = store.size;
      store.compactIfNeeded();
      
      expect(store.size).toBe(sizeBefore);
    });
  });

  // ==========================================================================
  // rebuildIndex() Tests
  // ==========================================================================

  describe("rebuildIndex()", () => {
    it("rebuilds index from current vectors", () => {
      const store = new VectorStore();
      store.vectors = [
        createChunk("file1.js", 1),
        createChunk("file2.js", 1),
        createChunk("file1.js", 2)
      ];
      
      store.rebuildIndex();
      
      expect(store.fileIndex.get("file1.js").size).toBe(2);
      expect(store.fileIndex.get("file1.js").has(0)).toBe(true);
      expect(store.fileIndex.get("file1.js").has(2)).toBe(true);
      expect(store.fileIndex.get("file2.js").has(1)).toBe(true);
    });

    it("clears existing index before rebuilding", () => {
      const store = new VectorStore();
      store.add(createChunk("old.js", 1));
      store.vectors = [createChunk("new.js", 1)];
      
      store.rebuildIndex();
      
      expect(store.fileIndex.has("old.js")).toBe(false);
      expect(store.fileIndex.has("new.js")).toBe(true);
    });

    it("skips null entries", () => {
      const store = new VectorStore();
      store.vectors = [
        createChunk("file1.js", 1),
        null,
        createChunk("file2.js", 1)
      ];
      
      store.rebuildIndex();
      
      expect(store.fileIndex.size).toBe(2);
    });
  });

  // ==========================================================================
  // clear() Tests
  // ==========================================================================

  describe("clear()", () => {
    it("removes all vectors", () => {
      const store = new VectorStore();
      store.add(createChunk("file1.js", 1));
      store.add(createChunk("file2.js", 1));
      
      store.clear();
      
      expect(store.size).toBe(0);
      expect(store.vectors).toEqual([]);
    });

    it("clears file index", () => {
      const store = new VectorStore();
      store.add(createChunk("test.js", 1));
      
      store.clear();
      
      expect(store.fileIndex.size).toBe(0);
    });

    it("resets needsCompaction flag", () => {
      const store = new VectorStore();
      store.add(createChunk("test.js", 1));
      store.removeFile("test.js");
      expect(store.needsCompaction).toBe(true);
      
      store.clear();
      
      expect(store.needsCompaction).toBe(false);
    });
  });

  // ==========================================================================
  // getStats() Tests
  // ==========================================================================

  describe("getStats()", () => {
    it("returns correct stats for empty store", () => {
      const store = new VectorStore();
      const stats = store.getStats();
      
      expect(stats.totalSlots).toBe(0);
      expect(stats.activeVectors).toBe(0);
      expect(stats.evictedSlots).toBe(0);
      expect(stats.maxVectors).toBe(DEFAULT_MAX_VECTORS);
      expect(stats.utilizationPercent).toBe(0);
    });

    it("returns correct stats after adding vectors", () => {
      const store = new VectorStore({ maxVectors: 100 });
      store.add(createChunk("file1.js", 1));
      store.add(createChunk("file2.js", 1));
      
      const stats = store.getStats();
      
      expect(stats.totalSlots).toBe(2);
      expect(stats.activeVectors).toBe(2);
      expect(stats.evictedSlots).toBe(0);
      expect(stats.maxVectors).toBe(100);
      expect(stats.utilizationPercent).toBe(2);
    });

    it("counts evicted slots correctly", () => {
      const store = new VectorStore({ maxVectors: 100 });
      store.add(createChunk("file1.js", 1));
      store.add(createChunk("file2.js", 1));
      store.add(createChunk("file3.js", 1));
      store.removeFile("file2.js");
      
      const stats = store.getStats();
      
      expect(stats.totalSlots).toBe(3);
      expect(stats.activeVectors).toBe(2);
      expect(stats.evictedSlots).toBe(1);
    });

    it("calculates utilization percentage correctly", () => {
      const store = new VectorStore({ maxVectors: 50 });
      
      for (let i = 0; i < 25; i++) {
        store.add(createChunk(`file${i}.js`, 1));
      }
      
      const stats = store.getStats();
      expect(stats.utilizationPercent).toBe(50);
    });
  });

  // ==========================================================================
  // hasFile() Tests
  // ==========================================================================

  describe("hasFile()", () => {
    it("returns false for empty store", () => {
      const store = new VectorStore();
      expect(store.hasFile("test.js")).toBe(false);
    });

    it("returns true for existing file", () => {
      const store = new VectorStore();
      store.add(createChunk("test.js", 1));
      expect(store.hasFile("test.js")).toBe(true);
    });

    it("returns false for non-existent file", () => {
      const store = new VectorStore();
      store.add(createChunk("exists.js", 1));
      expect(store.hasFile("notexists.js")).toBe(false);
    });

    it("returns false after file removal", () => {
      const store = new VectorStore();
      store.add(createChunk("test.js", 1));
      store.removeFile("test.js");
      expect(store.hasFile("test.js")).toBe(false);
    });

    it("handles files with similar names", () => {
      const store = new VectorStore();
      store.add(createChunk("test.js", 1));
      store.add(createChunk("test.ts", 1));
      store.add(createChunk("test.jsx", 1));
      
      expect(store.hasFile("test.js")).toBe(true);
      expect(store.hasFile("test.ts")).toBe(true);
      expect(store.hasFile("test.jsx")).toBe(true);
      expect(store.hasFile("test")).toBe(false);
    });
  });

  // ==========================================================================
  // getFileChunks() Tests
  // ==========================================================================

  describe("getFileChunks()", () => {
    it("returns empty array for non-existent file", () => {
      const store = new VectorStore();
      expect(store.getFileChunks("notexists.js")).toEqual([]);
    });

    it("returns all chunks for a file", () => {
      const store = new VectorStore();
      const chunk1 = createChunk("test.js", 1);
      const chunk2 = createChunk("test.js", 2);
      const chunk3 = createChunk("test.js", 3);
      
      store.add(chunk1);
      store.add(chunk2);
      store.add(chunk3);
      
      const chunks = store.getFileChunks("test.js");
      
      expect(chunks.length).toBe(3);
      expect(chunks).toContain(chunk1);
      expect(chunks).toContain(chunk2);
      expect(chunks).toContain(chunk3);
    });

    it("does not return chunks from other files", () => {
      const store = new VectorStore();
      store.add(createChunk("file1.js", 1));
      store.add(createChunk("file2.js", 1));
      store.add(createChunk("file1.js", 2));
      
      const chunks = store.getFileChunks("file1.js");
      
      expect(chunks.length).toBe(2);
      expect(chunks.every(c => c.file === "file1.js")).toBe(true);
    });

    it("filters out null entries", () => {
      const store = new VectorStore();
      store.add(createChunk("test.js", 1));
      store.add(createChunk("test.js", 2));
      store.add(createChunk("other.js", 1));
      store.add(createChunk("test.js", 3));
      
      // Manually null one test.js entry (simulating partial eviction)
      const indices = store.fileIndex.get("test.js");
      const idxArray = Array.from(indices);
      store.vectors[idxArray[1]] = null;
      
      const chunks = store.getFileChunks("test.js");
      
      // Should only return 2 (skipping null at index 1)
      expect(chunks.length).toBe(2);
    });

    it("returns empty array after file removal", () => {
      const store = new VectorStore();
      store.add(createChunk("test.js", 1));
      store.removeFile("test.js");
      
      expect(store.getFileChunks("test.js")).toEqual([]);
    });
  });

  // ==========================================================================
  // FIFO Eviction Tests
  // ==========================================================================

  describe("FIFO Eviction", () => {
    it("evicts oldest entries when at capacity", () => {
      const store = new VectorStore({ maxVectors: 5, evictionRatio: 0.4 });
      
      // Add 5 chunks (at capacity)
      for (let i = 0; i < 5; i++) {
        store.add(createChunk(`file${i}.js`, 1));
      }
      
      // Add one more - should evict 40% of 5 = 2 oldest
      store.add(createChunk("new.js", 1));
      
      // First 2 should be null (evicted)
      expect(store.vectors[0]).toBe(null);
      expect(store.vectors[1]).toBe(null);
      
      // Others should still exist
      expect(store.vectors[2]).not.toBe(null);
      expect(store.vectors[3]).not.toBe(null);
      expect(store.vectors[4]).not.toBe(null);
      expect(store.vectors[5]).not.toBe(null); // newly added
    });

    it("skips already-null entries during eviction", () => {
      const store = new VectorStore({ maxVectors: 5, evictionRatio: 0.4 });
      
      for (let i = 0; i < 5; i++) {
        store.add(createChunk(`file${i}.js`, 1));
      }
      
      // Manually null the first entry
      store.vectors[0] = null;
      
      // Add one more - should evict starting from first non-null
      store.add(createChunk("new.js", 1));
      
      // Should have evicted 2 more starting from index 1
      expect(store.vectors[0]).toBe(null); // already null
      expect(store.vectors[1]).toBe(null); // evicted
      expect(store.vectors[2]).toBe(null); // evicted
      expect(store.vectors[3]).not.toBe(null);
    });

    it("updates fileIndex when evicting", () => {
      // maxVectors=4, evictionRatio=0.25 => evict 1 (Math.ceil(4 * 0.25) = 1)
      const store = new VectorStore({ maxVectors: 4, evictionRatio: 0.25 });
      
      store.add(createChunk("old.js", 1)); // will be evicted (index 0)
      store.add(createChunk("keep1.js", 1));
      store.add(createChunk("keep2.js", 1));
      store.add(createChunk("keep3.js", 1));
      
      expect(store.hasFile("old.js")).toBe(true);
      
      // Add one more - should evict oldest (old.js) only
      store.add(createChunk("new.js", 1));
      
      expect(store.hasFile("old.js")).toBe(false);
      expect(store.hasFile("keep1.js")).toBe(true);
      expect(store.hasFile("keep2.js")).toBe(true);
      expect(store.hasFile("keep3.js")).toBe(true);
      expect(store.hasFile("new.js")).toBe(true);
    });

    it("removes file from fileIndex when all chunks evicted", () => {
      const store = new VectorStore({ maxVectors: 3, evictionRatio: 0.67 });
      
      store.add(createChunk("old.js", 1));
      store.add(createChunk("old.js", 2));
      store.add(createChunk("keep.js", 1));
      
      // Add one more - should evict 2 oldest (both old.js chunks)
      store.add(createChunk("new.js", 1));
      
      expect(store.hasFile("old.js")).toBe(false);
      expect(store.fileIndex.has("old.js")).toBe(false);
    });

    it("handles eviction ratio of 0.1 (default)", () => {
      const store = new VectorStore({ maxVectors: 10, evictionRatio: 0.1 });
      
      for (let i = 0; i < 10; i++) {
        store.add(createChunk(`file${i}.js`, 1));
      }
      
      // Add one more - should evict 10% = 1 oldest
      store.add(createChunk("new.js", 1));
      
      expect(store.vectors[0]).toBe(null);
      expect(store.vectors[1]).not.toBe(null);
    });

    it("sets needsCompaction after eviction", () => {
      const store = new VectorStore({ maxVectors: 2, evictionRatio: 0.5 });
      
      store.add(createChunk("file1.js", 1));
      store.add(createChunk("file2.js", 1));
      
      expect(store.needsCompaction).toBe(false);
      
      store.add(createChunk("file3.js", 1));
      
      expect(store.needsCompaction).toBe(true);
    });
  });

  // ==========================================================================
  // Edge Cases
  // ==========================================================================

  describe("Edge Cases", () => {
    it("handles chunk with empty file path", () => {
      const store = new VectorStore();
      const chunk = createChunk("", 1);
      store.add(chunk);
      
      expect(store.size).toBe(1);
      expect(store.hasFile("")).toBe(true);
      expect(store.getFileChunks("")).toEqual([chunk]);
    });

    it("handles chunk with special characters in file path", () => {
      const store = new VectorStore();
      const paths = [
        "path/with spaces/file.js",
        "path\\with\\backslash.js",
        "file-with-dashes.js",
        "file_with_underscores.js",
        "file.multiple.dots.js",
        "файл.js", // Cyrillic
        "文件.js"  // Chinese
      ];
      
      for (const path of paths) {
        store.add(createChunk(path, 1));
        expect(store.hasFile(path)).toBe(true);
      }
      
      expect(store.size).toBe(paths.length);
    });

    it("handles very large file index", () => {
      const store = new VectorStore();
      const fileCount = 1000;
      
      for (let i = 0; i < fileCount; i++) {
        store.add(createChunk(`file${i}.js`, 1));
      }
      
      expect(store.fileIndex.size).toBe(fileCount);
      expect(store.hasFile("file500.js")).toBe(true);
      expect(store.hasFile("file999.js")).toBe(true);
    });

    it("handles multiple operations in sequence", () => {
      const store = new VectorStore();
      // Add
      store.add(createChunk("file1.js", 1));
      store.add(createChunk("file2.js", 1));
      
      // Remove
      store.removeFile("file1.js");
      
      // Add more
      store.add(createChunk("file3.js", 1));
      
      // Compact
      store.compact();
      
      // Verify state
      expect(store.size).toBe(2);
      expect(store.hasFile("file1.js")).toBe(false);
      expect(store.hasFile("file2.js")).toBe(true);
      expect(store.hasFile("file3.js")).toBe(true);
    });

    it("handles concurrent-like add/remove patterns", () => {
      const store = new VectorStore();
      // Simulate rapid add/remove that might happen with file watching
      for (let i = 0; i < 10; i++) {
        store.add(createChunk(`temp${i}.js`, 1));
        if (i > 0) {
          store.removeFile(`temp${i - 1}.js`);
        }
      }
      
      store.compact();
      
      // Only the last file should remain
      expect(store.size).toBe(1);
      expect(store.hasFile("temp9.js")).toBe(true);
    });

    it("handles setAll with mixed chunk types", () => {
      const store = new VectorStore();
      const vectors = [
        { file: "file1.js", vector: [0.1], text: "a" },
        { file: "file2.js", vector: [0.2], text: "b" },
        { file: "file1.js", vector: [0.3], text: "c" }
      ];
      
      store.setAll(vectors);
      
      expect(store.getFileChunks("file1.js").length).toBe(2);
      expect(store.getFileChunks("file2.js").length).toBe(1);
    });

    it("handles eviction when all vectors are from same file", () => {
      const store = new VectorStore({ maxVectors: 5, evictionRatio: 0.4 });
      
      for (let i = 0; i < 5; i++) {
        store.add(createChunk("samefile.js", i));
      }
      
      // Add one more chunk from the same file
      store.add(createChunk("samefile.js", 5));
      
      // 40% of 5 = 2 evicted
      const activeChunks = store.getFileChunks("samefile.js");
      expect(activeChunks.length).toBe(4); // 6 added - 2 evicted
    });

    it("preserves vector data integrity through operations", () => {
      const store = new VectorStore();
      const originalChunk = {
        file: "test.js",
        id: "unique-id",
        text: "original content",
        vector: [1.0, 2.0, 3.0, 4.0],
        startLine: 1,
        endLine: 10,
        metadata: { custom: "data" }
      };
      
      store.add(originalChunk);
      
      const retrieved = store.getFileChunks("test.js")[0];
      
      expect(retrieved.id).toBe(originalChunk.id);
      expect(retrieved.text).toBe(originalChunk.text);
      expect(retrieved.vector).toEqual(originalChunk.vector);
      expect(retrieved.metadata).toEqual(originalChunk.metadata);
    });
  });

  // ==========================================================================
  // Memory Limit Configuration Tests
  // ==========================================================================

  describe("Memory Limit Configuration", () => {
    it("respects maxVectors limit", () => {
      const store = new VectorStore({ maxVectors: 5 });
      
      for (let i = 0; i < 10; i++) {
        store.add(createChunk(`file${i}.js`, 1));
      }
      
      store.compact();
      
      // Should have approximately maxVectors after compaction
      // Exact count depends on eviction ratio
      expect(store.size).toBeLessThanOrEqual(5);
    });

    it("handles evictionRatio of 0 (evict 1 at a time)", () => {
      // Edge case: ratio that results in 0 eviction should still evict at least 1
      const store = new VectorStore({ maxVectors: 5, evictionRatio: 0.001 });
      
      for (let i = 0; i < 5; i++) {
        store.add(createChunk(`file${i}.js`, 1));
      }
      
      store.add(createChunk("overflow.js", 1));
      
      // Math.ceil(5 * 0.001) = 1, so at least 1 evicted
      const stats = store.getStats();
      expect(stats.evictedSlots).toBeGreaterThanOrEqual(1);
    });

    it("handles evictionRatio of 1 (evict all)", () => {
      const store = new VectorStore({ maxVectors: 5, evictionRatio: 1.0 });
      
      for (let i = 0; i < 5; i++) {
        store.add(createChunk(`file${i}.js`, 1));
      }
      
      // At capacity, add one more
      store.add(createChunk("overflow.js", 1));
      
      // 100% eviction means all 5 original are evicted
      const stats = store.getStats();
      expect(stats.evictedSlots).toBe(5);
      expect(stats.activeVectors).toBe(1); // only overflow.js
    });
  });
});
