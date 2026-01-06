/**
 * Unit tests for FileChangeDetector
 * 
 * Tests:
 * - Constructor initialization
 * - checkFile() two-phase hash strategy
 * - updateHash() and updateHashes() cache operations
 * - deleteHash() and clearAll() cleanup
 * - getTrackedFiles() retrieval
 * - filterChanged() batch processing
 * - Edge cases (errors, size limits, directories)
 * 
 * @module test/unit/indexing/file-change-detector.test
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// Mock fs/promises
vi.mock("fs/promises", () => ({
  default: {
    open: vi.fn()
  }
}));

// Mock logger to avoid noise in tests
vi.mock("../../../src/utils/logger.js", () => ({
  indexerLog: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn()
  }
}));

// Mock hash utility
vi.mock("../../../src/utils/hash.js", () => ({
  hashContent: vi.fn((content) => {
    // Simple predictable hash for tests
    return `hash_${content.length}_${content.slice(0, 10).replace(/\s/g, '')}`;
  })
}));

// Mock p-limit
vi.mock("p-limit", () => ({
  default: () => (fn) => fn()
}));

import fs from "fs/promises";
import { FileChangeDetector } from "../../../src/indexing/file-change-detector.js";
import { hashContent } from "../../../src/utils/hash.js";
import { indexerLog } from "../../../src/utils/logger.js";

describe("FileChangeDetector", () => {
  let detector;
  let mockCache;
  let mockConfig;
  let mockHandle;

  beforeEach(() => {
    vi.clearAllMocks();

    // Create mock cache
    mockCache = {
      fileHashes: new Map(),
      getFileHash: vi.fn((file) => mockCache.fileHashes.get(file)),
      setFileHash: vi.fn((file, hash) => mockCache.fileHashes.set(file, hash)),
      deleteFileHash: vi.fn((file) => mockCache.fileHashes.delete(file))
    };

    // Create mock config
    mockConfig = {
      maxFileSize: 1024 * 1024, // 1MB
      verbose: false
    };

    // Create mock file handle
    mockHandle = {
      stat: vi.fn(),
      readFile: vi.fn(),
      close: vi.fn().mockResolvedValue(undefined)
    };

    // Default fs.open mock
    fs.open.mockResolvedValue(mockHandle);

    detector = new FileChangeDetector(mockCache, mockConfig);
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  // ============ Constructor Tests ============

  describe("constructor", () => {
    it("should initialize with cache and config", () => {
      expect(detector.cache).toBe(mockCache);
      expect(detector.config).toBe(mockConfig);
    });

    it("should work with minimal config", () => {
      const minimalConfig = { maxFileSize: 1000 };
      const d = new FileChangeDetector(mockCache, minimalConfig);
      expect(d.config.maxFileSize).toBe(1000);
    });
  });

  // ============ checkFile Tests ============

  describe("checkFile", () => {
    const testFile = "/project/src/test.js";
    const testContent = "const x = 1;";

    beforeEach(() => {
      mockHandle.stat.mockResolvedValue({
        isDirectory: () => false,
        size: 100,
        mtimeMs: 1000
      });
      mockHandle.readFile.mockResolvedValue(testContent);
    });

    it("should return file info for new file", async () => {
      const result = await detector.checkFile(testFile);

      expect(result).not.toBeNull();
      expect(result.file).toBe(testFile);
      expect(result.content).toBe(testContent);
      expect(result.hash).toContain("1000:100:");
      expect(fs.open).toHaveBeenCalledWith(testFile, "r");
      expect(mockHandle.close).toHaveBeenCalled();
    });

    it("should return null for unchanged file (quick hash match)", async () => {
      // Set cached hash with matching quick hash
      const quickHash = "1000:100";
      const fullHash = `${quickHash}:contenthash`;
      mockCache.fileHashes.set(testFile, fullHash);

      const result = await detector.checkFile(testFile);

      expect(result).toBeNull();
      // Should not read file content if quick hash matches
      expect(mockHandle.readFile).not.toHaveBeenCalled();
    });

    it("should check content hash when quick hash differs", async () => {
      // Set cached hash with different mtime but same content hash
      const oldQuickHash = "999:100"; // Different mtime
      hashContent.mockReturnValueOnce("samehash");
      const fullHash = `${oldQuickHash}:samehash`;
      mockCache.fileHashes.set(testFile, fullHash);

      // Mock current content to have same hash
      hashContent.mockReturnValueOnce("samehash");

      const result = await detector.checkFile(testFile);

      expect(result).toBeNull();
      expect(mockHandle.readFile).toHaveBeenCalled();
      // Should update cache with new quick hash
      expect(mockCache.setFileHash).toHaveBeenCalled();
    });

    it("should return file info when content hash differs", async () => {
      // Set cached hash with different content
      const oldFullHash = "999:100:oldhash";
      mockCache.fileHashes.set(testFile, oldFullHash);
      hashContent.mockReturnValueOnce("newhash");

      const result = await detector.checkFile(testFile);

      expect(result).not.toBeNull();
      expect(result.file).toBe(testFile);
      expect(result.content).toBe(testContent);
    });

    it("should return null for directories", async () => {
      mockHandle.stat.mockResolvedValue({
        isDirectory: () => true,
        size: 0,
        mtimeMs: 1000
      });

      const result = await detector.checkFile(testFile);

      expect(result).toBeNull();
    });

    it("should return null for files exceeding maxFileSize", async () => {
      mockHandle.stat.mockResolvedValue({
        isDirectory: () => false,
        size: 2 * 1024 * 1024, // 2MB, exceeds 1MB limit
        mtimeMs: 1000
      });

      const result = await detector.checkFile(testFile);

      expect(result).toBeNull();
    });

    it("should return null and log on error", async () => {
      fs.open.mockRejectedValue(new Error("ENOENT"));

      const result = await detector.checkFile(testFile);

      expect(result).toBeNull();
      expect(indexerLog.debug).toHaveBeenCalled();
    });

    it("should close handle even on error during stat", async () => {
      mockHandle.stat.mockRejectedValue(new Error("stat error"));

      await detector.checkFile(testFile);

      expect(mockHandle.close).toHaveBeenCalled();
    });

    it("should close handle even on error during readFile", async () => {
      mockHandle.readFile.mockRejectedValue(new Error("read error"));

      await detector.checkFile(testFile);

      expect(mockHandle.close).toHaveBeenCalled();
    });

    it("should handle close error gracefully", async () => {
      mockHandle.close.mockRejectedValue(new Error("close error"));

      // Should not throw
      const result = await detector.checkFile(testFile);
      expect(result).not.toBeNull();
    });
  });

  // ============ updateHash Tests ============

  describe("updateHash", () => {
    it("should update hash in cache", () => {
      detector.updateHash("/test/file.js", "1000:100:abc123");

      expect(mockCache.setFileHash).toHaveBeenCalledWith(
        "/test/file.js",
        "1000:100:abc123"
      );
    });
  });

  // ============ updateHashes Tests ============

  describe("updateHashes", () => {
    it("should batch update multiple hashes", () => {
      const fileHashMap = new Map([
        ["/test/a.js", "1000:100:hash1"],
        ["/test/b.js", "2000:200:hash2"],
        ["/test/c.js", "3000:300:hash3"]
      ]);

      detector.updateHashes(fileHashMap);

      expect(mockCache.setFileHash).toHaveBeenCalledTimes(3);
      expect(mockCache.setFileHash).toHaveBeenCalledWith("/test/a.js", "1000:100:hash1");
      expect(mockCache.setFileHash).toHaveBeenCalledWith("/test/b.js", "2000:200:hash2");
      expect(mockCache.setFileHash).toHaveBeenCalledWith("/test/c.js", "3000:300:hash3");
    });

    it("should handle empty map", () => {
      detector.updateHashes(new Map());

      expect(mockCache.setFileHash).not.toHaveBeenCalled();
    });
  });

  // ============ deleteHash Tests ============

  describe("deleteHash", () => {
    it("should delete hash from cache", () => {
      detector.deleteHash("/test/deleted.js");

      expect(mockCache.deleteFileHash).toHaveBeenCalledWith("/test/deleted.js");
    });
  });

  // ============ clearAll Tests ============

  describe("clearAll", () => {
    it("should clear all tracked hashes", () => {
      mockCache.fileHashes.set("/a.js", "hash1");
      mockCache.fileHashes.set("/b.js", "hash2");

      detector.clearAll();

      expect(mockCache.fileHashes.size).toBe(0);
    });
  });

  // ============ getTrackedFiles Tests ============

  describe("getTrackedFiles", () => {
    it("should return array of tracked file paths", () => {
      mockCache.fileHashes.set("/a.js", "hash1");
      mockCache.fileHashes.set("/b.js", "hash2");
      mockCache.fileHashes.set("/c.js", "hash3");

      const files = detector.getTrackedFiles();

      expect(files).toHaveLength(3);
      expect(files).toContain("/a.js");
      expect(files).toContain("/b.js");
      expect(files).toContain("/c.js");
    });

    it("should return empty array when no files tracked", () => {
      const files = detector.getTrackedFiles();

      expect(files).toHaveLength(0);
      expect(files).toEqual([]);
    });
  });

  // ============ filterChanged Tests ============

  describe("filterChanged", () => {
    const files = [
      "/project/src/a.js",
      "/project/src/b.js",
      "/project/src/c.js"
    ];

    beforeEach(() => {
      // Reset mocks for each file
      let callCount = 0;
      fs.open.mockImplementation(async () => {
        const fileIndex = callCount++;
        return {
          stat: vi.fn().mockResolvedValue({
            isDirectory: () => false,
            size: 100 + fileIndex,
            mtimeMs: 1000 + fileIndex
          }),
          readFile: vi.fn().mockResolvedValue(`content${fileIndex}`),
          close: vi.fn().mockResolvedValue(undefined)
        };
      });
    });

    it("should return all files when none are cached", async () => {
      const result = await detector.filterChanged(files);

      expect(result).toHaveLength(3);
      expect(result[0].file).toBe(files[0]);
      expect(result[1].file).toBe(files[1]);
      expect(result[2].file).toBe(files[2]);
      expect(indexerLog.info).toHaveBeenCalled();
    });

    it("should skip unchanged files with matching quick hash", async () => {
      // Pre-cache one file as unchanged
      fs.open.mockImplementation(async (file) => {
        if (file === files[1]) {
          return {
            stat: vi.fn().mockResolvedValue({
              isDirectory: () => false,
              size: 200,
              mtimeMs: 2000
            }),
            readFile: vi.fn().mockResolvedValue("cached content"),
            close: vi.fn().mockResolvedValue(undefined)
          };
        }
        return {
          stat: vi.fn().mockResolvedValue({
            isDirectory: () => false,
            size: 100,
            mtimeMs: 1000
          }),
          readFile: vi.fn().mockResolvedValue("new content"),
          close: vi.fn().mockResolvedValue(undefined)
        };
      });

      // Set cached hash for b.js with matching quick hash
      mockCache.fileHashes.set(files[1], "2000:200:existinghash");

      const result = await detector.filterChanged(files);

      expect(result).toHaveLength(2);
      expect(result.map(r => r.file)).not.toContain(files[1]);
    });

    it("should skip files that are too large", async () => {
      fs.open.mockImplementation(async (file) => {
        const isLarge = file === files[0];
        return {
          stat: vi.fn().mockResolvedValue({
            isDirectory: () => false,
            size: isLarge ? 5 * 1024 * 1024 : 100, // 5MB for first file
            mtimeMs: 1000
          }),
          readFile: vi.fn().mockResolvedValue("content"),
          close: vi.fn().mockResolvedValue(undefined)
        };
      });

      const result = await detector.filterChanged(files);

      expect(result).toHaveLength(2);
      expect(result.map(r => r.file)).not.toContain(files[0]);
    });

    it("should skip directories", async () => {
      fs.open.mockImplementation(async (file) => {
        const isDir = file === files[1];
        return {
          stat: vi.fn().mockResolvedValue({
            isDirectory: () => isDir,
            size: 100,
            mtimeMs: 1000
          }),
          readFile: vi.fn().mockResolvedValue("content"),
          close: vi.fn().mockResolvedValue(undefined)
        };
      });

      const result = await detector.filterChanged(files);

      expect(result).toHaveLength(2);
      expect(result.map(r => r.file)).not.toContain(files[1]);
    });

    it("should handle file read errors gracefully", async () => {
      fs.open.mockImplementation(async (file) => {
        if (file === files[2]) {
          throw new Error("EACCES: permission denied");
        }
        return {
          stat: vi.fn().mockResolvedValue({
            isDirectory: () => false,
            size: 100,
            mtimeMs: 1000
          }),
          readFile: vi.fn().mockResolvedValue("content"),
          close: vi.fn().mockResolvedValue(undefined)
        };
      });

      const result = await detector.filterChanged(files);

      expect(result).toHaveLength(2);
      expect(result.map(r => r.file)).not.toContain(files[2]);
    });

    it("should handle empty file list", async () => {
      const result = await detector.filterChanged([]);

      expect(result).toHaveLength(0);
    });

    it("should update cache when content matches despite mtime change", async () => {
      // File with different mtime but same content hash
      fs.open.mockImplementation(async () => ({
        stat: vi.fn().mockResolvedValue({
          isDirectory: () => false,
          size: 100,
          mtimeMs: 2000 // Different from cached
        }),
        readFile: vi.fn().mockResolvedValue("same content"),
        close: vi.fn().mockResolvedValue(undefined)
      }));

      // Cache has old mtime but same content hash
      hashContent.mockReturnValue("samehash");
      mockCache.fileHashes.set(files[0], "1000:100:samehash");

      const result = await detector.filterChanged([files[0]]);

      // File should not be returned (unchanged content)
      expect(result).toHaveLength(0);
      // Cache should be updated with new quick hash
      expect(mockCache.setFileHash).toHaveBeenCalledWith(
        files[0],
        expect.stringContaining("2000:100:samehash")
      );
    });

    it("should return file info with content and hash", async () => {
      const result = await detector.filterChanged([files[0]]);

      expect(result[0]).toHaveProperty("file");
      expect(result[0]).toHaveProperty("content");
      expect(result[0]).toHaveProperty("hash");
      expect(result[0].hash).toMatch(/^\d+:\d+:/); // Format: mtime:size:contenthash
    });

    it("should always close file handles", async () => {
      const closeMock = vi.fn().mockResolvedValue(undefined);
      fs.open.mockResolvedValue({
        stat: vi.fn().mockResolvedValue({
          isDirectory: () => false,
          size: 100,
          mtimeMs: 1000
        }),
        readFile: vi.fn().mockResolvedValue("content"),
        close: closeMock
      });

      await detector.filterChanged(files);

      expect(closeMock).toHaveBeenCalledTimes(files.length);
    });

    it("should log processing stats", async () => {
      await detector.filterChanged(files);

      expect(indexerLog.info).toHaveBeenCalledWith(
        expect.stringContaining("Pre-filter:")
      );
    });
  });

  // ============ Edge Cases ============

  describe("edge cases", () => {
    it("should handle file with zero size", async () => {
      mockHandle.stat.mockResolvedValue({
        isDirectory: () => false,
        size: 0,
        mtimeMs: 1000
      });
      mockHandle.readFile.mockResolvedValue("");

      const result = await detector.checkFile("/empty.js");

      expect(result).not.toBeNull();
      expect(result.content).toBe("");
    });

    it("should handle unicode file content", async () => {
      const unicodeContent = "const 日本語 = '中文'; // αβγ";
      mockHandle.stat.mockResolvedValue({
        isDirectory: () => false,
        size: Buffer.byteLength(unicodeContent),
        mtimeMs: 1000
      });
      mockHandle.readFile.mockResolvedValue(unicodeContent);

      const result = await detector.checkFile("/unicode.js");

      expect(result.content).toBe(unicodeContent);
    });

    it("should handle file at exact maxFileSize boundary", async () => {
      mockHandle.stat.mockResolvedValue({
        isDirectory: () => false,
        size: mockConfig.maxFileSize, // Exactly at limit
        mtimeMs: 1000
      });
      mockHandle.readFile.mockResolvedValue("x".repeat(mockConfig.maxFileSize));

      const result = await detector.checkFile("/boundary.js");

      // File at exact boundary should be processed
      expect(result).not.toBeNull();
    });

    it("should handle file one byte over maxFileSize", async () => {
      mockHandle.stat.mockResolvedValue({
        isDirectory: () => false,
        size: mockConfig.maxFileSize + 1, // One byte over
        mtimeMs: 1000
      });

      const result = await detector.checkFile("/toolarge.js");

      expect(result).toBeNull();
    });

    it("should handle rapid successive checks on same file", async () => {
      mockHandle.stat.mockResolvedValue({
        isDirectory: () => false,
        size: 100,
        mtimeMs: 1000
      });
      mockHandle.readFile.mockResolvedValue("content");

      // Simulate rapid checks
      const results = await Promise.all([
        detector.checkFile("/test.js"),
        detector.checkFile("/test.js"),
        detector.checkFile("/test.js")
      ]);

      // All should return result (none cached initially)
      expect(results.filter(r => r !== null)).toHaveLength(3);
    });
  });
});
