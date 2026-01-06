/**
 * Unit tests for EmbeddingsCache
 * 
 * @module test/unit/core/cache.test
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// Mock fs/promises
vi.mock("fs/promises", () => ({
  default: {
    mkdir: vi.fn().mockResolvedValue(undefined),
    rm: vi.fn().mockResolvedValue(undefined),
  },
}));

// Mock dependencies - use class syntax for constructors
vi.mock("../../../src/core/wal-manager.js", () => {
  return {
    WAL_ENTRY_TYPES: {
      ADD_EMBEDDING: 0x01,
      DELETE_FILE: 0x02,
      CHECKPOINT: 0x10,
    },
    WalManager: class MockWalManager {
      constructor() {
        this.replay = vi.fn().mockResolvedValue(undefined);
        this.append = vi.fn();
        this.flush = vi.fn().mockResolvedValue(undefined);
        this.clear = vi.fn().mockResolvedValue(undefined);
        this.reset = vi.fn();
        this.walEntryCount = 100;
        this.walSizeBytes = 1024;
        this.onCompactionNeeded = null;
      }
    },
  };
});

vi.mock("../../../src/core/cache-serializer.js", () => {
  return {
    CacheSerializer: class MockCacheSerializer {
      constructor() {
        this.loadVectorStore = vi.fn().mockResolvedValue({ vectors: [], usedFormat: "msgpack" });
        this.loadFileHashes = vi.fn().mockResolvedValue(new Map());
        this.saveVectorStore = vi.fn().mockResolvedValue(undefined);
        this.saveFileHashes = vi.fn().mockResolvedValue(undefined);
        this.deleteLegacyJsonCache = vi.fn().mockResolvedValue(undefined);
      }
    },
  };
});

vi.mock("../../../src/core/vector-store.js", () => {
  return {
    VectorStore: class MockVectorStore {
      constructor() {
        this.vectors = [];
        this.getAll = vi.fn().mockReturnValue([]);
        this.setAll = vi.fn();
        this.add = vi.fn();
        this.removeFile = vi.fn().mockReturnValue(true);
        this.clear = vi.fn();
        this.compactIfNeeded = vi.fn();
      }
    },
  };
});

vi.mock("../../../src/utils/logger.js", () => ({
  cacheLog: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  },
}));

import fs from "fs/promises";
import { WalManager, WAL_ENTRY_TYPES } from "../../../src/core/wal-manager.js";
import { CacheSerializer } from "../../../src/core/cache-serializer.js";
import { VectorStore } from "../../../src/core/vector-store.js";
import { cacheLog as log } from "../../../src/utils/logger.js";
import { EmbeddingsCache } from "../../../src/core/cache.js";

describe("EmbeddingsCache", () => {
  let cache;
  let mockConfig;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();

    mockConfig = {
      enableCache: true,
      cacheDirectory: "/test/cache",
      searchDirectory: "/test/search",
      fileExtensions: ["js", "ts", "py"],
    };
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe("constructor", () => {
    it("initializes with caching enabled", () => {
      cache = new EmbeddingsCache(mockConfig);

      expect(cache.config).toBe(mockConfig);
      expect(cache.fileHashes).toBeInstanceOf(Map);
      expect(cache.isSaving).toBe(false);
      expect(cache.isCompacting).toBe(false);
      expect(cache.saveDebounceTimer).toBeNull();
      expect(cache.pendingSave).toBe(false);
      expect(cache.vectorStore).toBeDefined();
      expect(cache.serializer).toBeDefined();
      expect(cache.walManager).toBeDefined();
    });

    it("skips serializer and WAL when cache disabled", () => {
      const disabledConfig = { ...mockConfig, enableCache: false };
      cache = new EmbeddingsCache(disabledConfig);

      expect(cache.serializer).toBeNull();
      expect(cache.walManager).toBeNull();
    });

    it("skips serializer and WAL when cacheDirectory missing", () => {
      const noDirConfig = { ...mockConfig, cacheDirectory: null };
      cache = new EmbeddingsCache(noDirConfig);

      expect(cache.serializer).toBeNull();
      expect(cache.walManager).toBeNull();
    });
  });

  describe("load", () => {
    it("loads cache data from disk successfully", async () => {
      const mockVectors = [{ file: "test.js", vector: [1, 2, 3] }];
      const mockHashes = new Map([["test.js", "abc123"]]);

      cache = new EmbeddingsCache(mockConfig);
      cache.serializer.loadVectorStore.mockResolvedValue({
        vectors: mockVectors,
        usedFormat: "msgpack",
      });
      cache.serializer.loadFileHashes.mockResolvedValue(mockHashes);

      await cache.load();

      expect(fs.mkdir).toHaveBeenCalledWith("/test/cache", { recursive: true });
      expect(cache.serializer.loadVectorStore).toHaveBeenCalled();
      expect(cache.serializer.loadFileHashes).toHaveBeenCalled();
      expect(cache.vectorStore.setAll).toHaveBeenCalledWith(mockVectors);
      expect(cache.fileHashes).toBe(mockHashes);
      expect(cache.walManager.replay).toHaveBeenCalledWith(cache.vectorStore);
    });

    it("migrates JSON cache to MessagePack format", async () => {
      const mockVectors = [{ file: "test.js", vector: [1, 2, 3] }];

      cache = new EmbeddingsCache(mockConfig);
      cache.serializer.loadVectorStore.mockResolvedValue({
        vectors: mockVectors,
        usedFormat: "json",
      });
      cache.serializer.loadFileHashes.mockResolvedValue(new Map());

      await cache.load();

      expect(log.info).toHaveBeenCalledWith("Migrating cache to MessagePack format...");
      expect(cache.serializer.saveVectorStore).toHaveBeenCalled();
      expect(cache.serializer.deleteLegacyJsonCache).toHaveBeenCalled();
    });

    it("handles empty cache gracefully", async () => {
      cache = new EmbeddingsCache(mockConfig);
      cache.serializer.loadVectorStore.mockResolvedValue({
        vectors: [],
        usedFormat: "msgpack",
      });

      await cache.load();

      expect(cache.vectorStore.setAll).not.toHaveBeenCalled();
    });

    it("does nothing when cache disabled", async () => {
      const disabledConfig = { ...mockConfig, enableCache: false };
      cache = new EmbeddingsCache(disabledConfig);

      await cache.load();

      expect(fs.mkdir).not.toHaveBeenCalled();
    });

    it("handles load errors gracefully", async () => {
      cache = new EmbeddingsCache(mockConfig);
      cache.serializer.loadVectorStore.mockRejectedValue(new Error("Load failed"));

      await cache.load();

      expect(log.warn).toHaveBeenCalledWith("Failed to load cache:", "Load failed");
    });
  });

  describe("save", () => {
    it("saves cache data to disk successfully", async () => {
      const mockVectors = [{ file: "test.js", vector: [1, 2, 3] }];

      cache = new EmbeddingsCache(mockConfig);
      cache.vectorStore.getAll.mockReturnValue(mockVectors);
      cache.fileHashes.set("test.js", "abc123");

      await cache.save();

      expect(cache.vectorStore.compactIfNeeded).toHaveBeenCalled();
      expect(cache.serializer.saveVectorStore).toHaveBeenCalledWith(mockVectors);
      expect(cache.serializer.saveFileHashes).toHaveBeenCalledWith(cache.fileHashes);
      expect(cache.walManager.clear).toHaveBeenCalled();
    });

    it("does nothing when cache disabled", async () => {
      const disabledConfig = { ...mockConfig, enableCache: false };
      cache = new EmbeddingsCache(disabledConfig);

      await cache.save();

      // Cache disabled means serializer is null, so no operations occur
      expect(cache.serializer).toBeNull();
    });

    it("prevents concurrent saves", async () => {
      cache = new EmbeddingsCache(mockConfig);
      cache.isSaving = true;

      await cache.save();

      expect(log.debug).toHaveBeenCalledWith("Save already in progress, skipping");
      expect(cache.serializer.saveVectorStore).not.toHaveBeenCalled();
    });

    it("handles save errors gracefully", async () => {
      cache = new EmbeddingsCache(mockConfig);
      cache.serializer.saveVectorStore.mockRejectedValue(new Error("Save failed"));

      await cache.save();

      expect(log.error).toHaveBeenCalledWith("Failed to save cache:", "Save failed");
      expect(cache.isSaving).toBe(false);
    });

    it("resets isSaving flag after completion", async () => {
      cache = new EmbeddingsCache(mockConfig);

      await cache.save();

      expect(cache.isSaving).toBe(false);
    });
  });

  describe("saveDebounced", () => {
    it("schedules a debounced save", async () => {
      cache = new EmbeddingsCache(mockConfig);

      cache.saveDebounced(1000);

      expect(cache.pendingSave).toBe(true);
      expect(cache.saveDebounceTimer).not.toBeNull();

      await vi.advanceTimersByTimeAsync(1000);

      expect(cache.serializer.saveVectorStore).toHaveBeenCalled();
    });

    it("clears previous timer on rapid calls", async () => {
      cache = new EmbeddingsCache(mockConfig);

      cache.saveDebounced(1000);
      const firstTimer = cache.saveDebounceTimer;

      cache.saveDebounced(1000);
      const secondTimer = cache.saveDebounceTimer;

      expect(firstTimer).not.toBe(secondTimer);
    });

    it("does nothing when cache disabled", () => {
      const disabledConfig = { ...mockConfig, enableCache: false };
      cache = new EmbeddingsCache(disabledConfig);

      cache.saveDebounced(1000);

      expect(cache.saveDebounceTimer).toBeNull();
    });

    it("does not save if isSaving is true", async () => {
      cache = new EmbeddingsCache(mockConfig);

      cache.saveDebounced(1000);
      cache.isSaving = true;

      await vi.advanceTimersByTimeAsync(1000);

      expect(cache.serializer.saveVectorStore).not.toHaveBeenCalled();
    });
  });

  describe("flushPendingSave", () => {
    it("immediately saves pending changes", async () => {
      cache = new EmbeddingsCache(mockConfig);
      cache.pendingSave = true;

      await cache.flushPendingSave();

      expect(cache.pendingSave).toBe(false);
      expect(cache.serializer.saveVectorStore).toHaveBeenCalled();
    });

    it("clears debounce timer", async () => {
      cache = new EmbeddingsCache(mockConfig);
      cache.saveDebounced(5000);

      await cache.flushPendingSave();

      expect(cache.saveDebounceTimer).toBeNull();
    });

    it("does nothing if no pending save", async () => {
      cache = new EmbeddingsCache(mockConfig);

      await cache.flushPendingSave();

      expect(cache.serializer.saveVectorStore).not.toHaveBeenCalled();
    });

    it("does nothing if already saving", async () => {
      cache = new EmbeddingsCache(mockConfig);
      cache.pendingSave = true;
      cache.isSaving = true;

      await cache.flushPendingSave();

      expect(cache.serializer.saveVectorStore).not.toHaveBeenCalled();
    });
  });

  describe("getVectorStore / setVectorStore", () => {
    it("returns vector store contents", () => {
      const mockVectors = [{ file: "test.js", vector: [1, 2, 3] }];

      cache = new EmbeddingsCache(mockConfig);
      cache.vectorStore.getAll.mockReturnValue(mockVectors);

      expect(cache.getVectorStore()).toBe(mockVectors);
    });

    it("sets vector store contents", () => {
      const mockVectors = [{ file: "test.js", vector: [1, 2, 3] }];

      cache = new EmbeddingsCache(mockConfig);
      cache.setVectorStore(mockVectors);

      expect(cache.vectorStore.setAll).toHaveBeenCalledWith(mockVectors);
    });
  });

  describe("file hash operations", () => {
    beforeEach(() => {
      cache = new EmbeddingsCache(mockConfig);
    });

    it("getFileHash returns hash for existing file", () => {
      cache.fileHashes.set("test.js", "abc123");

      expect(cache.getFileHash("test.js")).toBe("abc123");
    });

    it("getFileHash returns undefined for missing file", () => {
      expect(cache.getFileHash("nonexistent.js")).toBeUndefined();
    });

    it("setFileHash stores hash", () => {
      cache.setFileHash("test.js", "abc123");

      expect(cache.fileHashes.get("test.js")).toBe("abc123");
    });

    it("deleteFileHash removes hash", () => {
      cache.fileHashes.set("test.js", "abc123");

      cache.deleteFileHash("test.js");

      expect(cache.fileHashes.has("test.js")).toBe(false);
    });
  });

  describe("removeFileFromStore", () => {
    it("removes file from vector store and appends to WAL", () => {
      cache = new EmbeddingsCache(mockConfig);
      cache.vectorStore.removeFile.mockReturnValue(true);

      cache.removeFileFromStore("test.js");

      expect(cache.vectorStore.removeFile).toHaveBeenCalledWith("test.js");
      expect(cache.walManager.append).toHaveBeenCalledWith(
        WAL_ENTRY_TYPES.DELETE_FILE,
        "test.js",
        null
      );
    });

    it("does not append to WAL if file not removed", () => {
      cache = new EmbeddingsCache(mockConfig);
      cache.vectorStore.removeFile.mockReturnValue(false);

      cache.removeFileFromStore("test.js");

      expect(cache.walManager.append).not.toHaveBeenCalled();
    });
  });

  describe("addToStore", () => {
    it("adds chunk to vector store and appends to WAL", () => {
      const chunk = { file: "test.js", vector: [1, 2, 3], content: "test" };

      cache = new EmbeddingsCache(mockConfig);
      cache.addToStore(chunk);

      expect(cache.vectorStore.add).toHaveBeenCalledWith(chunk);
      expect(cache.walManager.append).toHaveBeenCalledWith(
        WAL_ENTRY_TYPES.ADD_EMBEDDING,
        "test.js",
        chunk
      );
    });

    it("works without WAL manager", () => {
      const disabledConfig = { ...mockConfig, enableCache: false };
      cache = new EmbeddingsCache(disabledConfig);

      const chunk = { file: "test.js", vector: [1, 2, 3] };
      cache.addToStore(chunk);

      expect(cache.vectorStore.add).toHaveBeenCalledWith(chunk);
    });
  });

  describe("clear", () => {
    it("clears cache directory and resets state", async () => {
      cache = new EmbeddingsCache(mockConfig);
      cache.fileHashes.set("test.js", "abc123");

      await cache.clear();

      expect(fs.rm).toHaveBeenCalledWith("/test/cache", { recursive: true, force: true });
      expect(cache.vectorStore.clear).toHaveBeenCalled();
      expect(cache.fileHashes.size).toBe(0);
      expect(cache.walManager.reset).toHaveBeenCalled();
      expect(log.info).toHaveBeenCalledWith("Cache cleared successfully: /test/cache");
    });

    it("does nothing when cache disabled", async () => {
      const disabledConfig = { ...mockConfig, enableCache: false };
      cache = new EmbeddingsCache(disabledConfig);

      await cache.clear();

      expect(fs.rm).not.toHaveBeenCalled();
    });

    it("throws and logs on error", async () => {
      cache = new EmbeddingsCache(mockConfig);
      const error = new Error("Clear failed");
      fs.rm.mockRejectedValue(error);

      await expect(cache.clear()).rejects.toThrow("Clear failed");
      expect(log.error).toHaveBeenCalledWith("Failed to clear cache:", "Clear failed");
    });
  });

  describe("flushWAL", () => {
    it("flushes WAL entries", async () => {
      cache = new EmbeddingsCache(mockConfig);

      await cache.flushWAL();

      expect(cache.walManager.flush).toHaveBeenCalled();
    });

    it("does nothing when cache disabled", async () => {
      const disabledConfig = { ...mockConfig, enableCache: false };
      cache = new EmbeddingsCache(disabledConfig);

      await cache.flushWAL();

      // No error thrown, walManager is null
    });
  });

  describe("compactLog", () => {
    it("compacts WAL by creating new snapshot", async () => {
      cache = new EmbeddingsCache(mockConfig);

      await cache.compactLog();

      expect(cache.walManager.flush).toHaveBeenCalled();
      expect(cache.serializer.saveVectorStore).toHaveBeenCalled();
      expect(log.info).toHaveBeenCalledWith("WAL compaction complete");
    });

    it("does nothing when cache disabled", async () => {
      const disabledConfig = { ...mockConfig, enableCache: false };
      cache = new EmbeddingsCache(disabledConfig);

      await cache.compactLog();

      // No error, no action
    });

    it("does nothing if already saving", async () => {
      cache = new EmbeddingsCache(mockConfig);
      cache.isSaving = true;

      await cache.compactLog();

      expect(cache.walManager.flush).not.toHaveBeenCalled();
    });

    it("does nothing if already compacting", async () => {
      cache = new EmbeddingsCache(mockConfig);
      cache.isCompacting = true;

      await cache.compactLog();

      expect(cache.walManager.flush).not.toHaveBeenCalled();
    });

    it("resets isCompacting flag after completion", async () => {
      cache = new EmbeddingsCache(mockConfig);

      await cache.compactLog();

      expect(cache.isCompacting).toBe(false);
    });

    it("resets isCompacting flag even on error", async () => {
      cache = new EmbeddingsCache(mockConfig);
      cache.walManager.flush.mockRejectedValue(new Error("Flush failed"));

      try {
        await cache.compactLog();
      } catch {
        // Expected error
      }

      expect(cache.isCompacting).toBe(false);
    });
  });

  describe("edge cases", () => {
    it("handles config without fileExtensions", async () => {
      const minConfig = {
        enableCache: true,
        cacheDirectory: "/test/cache",
        searchDirectory: "/test/search",
        fileExtensions: [],
      };
      cache = new EmbeddingsCache(minConfig);

      await cache.load();

      expect(cache.serializer.loadVectorStore).toHaveBeenCalledWith([]);
    });

    it("handles multiple rapid file operations", () => {
      cache = new EmbeddingsCache(mockConfig);
      const chunk1 = { file: "file1.js", vector: [1, 2, 3] };
      const chunk2 = { file: "file2.js", vector: [4, 5, 6] };

      cache.addToStore(chunk1);
      cache.addToStore(chunk2);
      cache.removeFileFromStore("file1.js");
      cache.addToStore({ file: "file1.js", vector: [7, 8, 9] });

      expect(cache.vectorStore.add).toHaveBeenCalledTimes(3);
      expect(cache.vectorStore.removeFile).toHaveBeenCalledTimes(1);
    });

    it("handles special characters in file paths", () => {
      cache = new EmbeddingsCache(mockConfig);
      const specialPath = "path/with spaces/and-dashes/file.test.js";

      cache.setFileHash(specialPath, "hash123");
      expect(cache.getFileHash(specialPath)).toBe("hash123");

      cache.deleteFileHash(specialPath);
      expect(cache.getFileHash(specialPath)).toBeUndefined();
    });
  });
});
