/**
 * Unit tests for FileWithHash Value Object
 * 
 * Tests the FileWithHash class for file metadata tracking:
 * - constructor: Creates file instance with path, hash, mtime, size
 * - path/hash/mtime/size getters: Access file metadata
 * - quickHash: Fast change detection hash
 * - equals(): Compare two FileWithHash instances
 * 
 * @module test/unit/types/file-with-hash.test
 */

import { describe, it, expect } from "vitest";
import { FileWithHash } from "../../../src/types/file-with-hash.js";

describe("FileWithHash", () => {
  // Test data
  const validPath = "/src/index.ts";
  const validHash = "a".repeat(64);
  const validMtime = 1704067200000; // 2024-01-01
  const validSize = 1024;

  // ========================================================================
  // Constructor
  // ========================================================================

  describe("constructor", () => {
    it("should create FileWithHash with all options", () => {
      const file = new FileWithHash({
        path: validPath,
        hash: validHash,
        mtime: validMtime,
        size: validSize,
      });
      expect(file).toBeInstanceOf(FileWithHash);
      expect(file.path).toBe(validPath);
      expect(file.hash).toBe(validHash);
      expect(file.mtime).toBe(validMtime);
      expect(file.size).toBe(validSize);
    });

    it("should create FileWithHash with minimal options (path and hash)", () => {
      const file = new FileWithHash({
        path: validPath,
        hash: validHash,
      });
      expect(file.path).toBe(validPath);
      expect(file.hash).toBe(validHash);
      expect(file.mtime).toBeUndefined();
      expect(file.size).toBeUndefined();
    });

    it("should create FileWithHash with only path", () => {
      const file = new FileWithHash({ path: validPath });
      expect(file.path).toBe(validPath);
      expect(file.hash).toBeUndefined();
    });

    it("should throw on missing path", () => {
      expect(() => new FileWithHash({ hash: validHash })).toThrow(
        "FileWithHash requires a valid path"
      );
    });

    it("should throw on empty path", () => {
      expect(() => new FileWithHash({ path: "" })).toThrow(
        "FileWithHash requires a valid path"
      );
    });

    it("should throw on null path", () => {
      expect(() => new FileWithHash({ path: null })).toThrow(
        "FileWithHash requires a valid path"
      );
    });

    it("should throw on non-string path", () => {
      expect(() => new FileWithHash({ path: 123 })).toThrow(
        "FileWithHash requires a valid path"
      );
      expect(() => new FileWithHash({ path: {} })).toThrow(
        "FileWithHash requires a valid path"
      );
      expect(() => new FileWithHash({ path: [] })).toThrow(
        "FileWithHash requires a valid path"
      );
    });
  });

  // ========================================================================
  // Getters
  // ========================================================================

  describe("path getter", () => {
    it("should return the file path", () => {
      const file = new FileWithHash({ path: validPath, hash: validHash });
      expect(file.path).toBe(validPath);
    });

    it("should handle various path formats", () => {
      const absolutePath = new FileWithHash({ path: "/absolute/path/file.js" });
      expect(absolutePath.path).toBe("/absolute/path/file.js");

      const relativePath = new FileWithHash({ path: "./relative/file.js" });
      expect(relativePath.path).toBe("./relative/file.js");

      const windowsPath = new FileWithHash({ path: "C:\\Users\\file.js" });
      expect(windowsPath.path).toBe("C:\\Users\\file.js");
    });
  });

  describe("hash getter", () => {
    it("should return the hash", () => {
      const file = new FileWithHash({ path: validPath, hash: validHash });
      expect(file.hash).toBe(validHash);
    });

    it("should return undefined when not provided", () => {
      const file = new FileWithHash({ path: validPath });
      expect(file.hash).toBeUndefined();
    });
  });

  describe("mtime getter", () => {
    it("should return the modification time", () => {
      const file = new FileWithHash({
        path: validPath,
        hash: validHash,
        mtime: validMtime,
      });
      expect(file.mtime).toBe(validMtime);
    });

    it("should return undefined when not provided", () => {
      const file = new FileWithHash({ path: validPath, hash: validHash });
      expect(file.mtime).toBeUndefined();
    });
  });

  describe("size getter", () => {
    it("should return the file size", () => {
      const file = new FileWithHash({
        path: validPath,
        hash: validHash,
        size: validSize,
      });
      expect(file.size).toBe(validSize);
    });

    it("should return undefined when not provided", () => {
      const file = new FileWithHash({ path: validPath, hash: validHash });
      expect(file.size).toBeUndefined();
    });

    it("should handle zero size", () => {
      const file = new FileWithHash({
        path: validPath,
        hash: validHash,
        size: 0,
      });
      expect(file.size).toBe(0);
    });
  });

  // ========================================================================
  // quickHash
  // ========================================================================

  describe("quickHash", () => {
    it("should return mtime:size format", () => {
      const file = new FileWithHash({
        path: validPath,
        hash: validHash,
        mtime: validMtime,
        size: validSize,
      });
      expect(file.quickHash).toBe(`${validMtime}:${validSize}`);
    });

    it("should handle undefined mtime and size", () => {
      const file = new FileWithHash({ path: validPath, hash: validHash });
      expect(file.quickHash).toBe("undefined:undefined");
    });

    it("should handle zero values", () => {
      const file = new FileWithHash({
        path: validPath,
        hash: validHash,
        mtime: 0,
        size: 0,
      });
      expect(file.quickHash).toBe("0:0");
    });

    it("should produce different hashes for different files", () => {
      const file1 = new FileWithHash({
        path: validPath,
        hash: validHash,
        mtime: 1000,
        size: 100,
      });
      const file2 = new FileWithHash({
        path: validPath,
        hash: validHash,
        mtime: 2000,
        size: 200,
      });
      expect(file1.quickHash).not.toBe(file2.quickHash);
    });

    it("should produce same hash for same mtime:size", () => {
      const file1 = new FileWithHash({
        path: "/path1",
        hash: "a".repeat(64),
        mtime: validMtime,
        size: validSize,
      });
      const file2 = new FileWithHash({
        path: "/path2",
        hash: "b".repeat(64),
        mtime: validMtime,
        size: validSize,
      });
      expect(file1.quickHash).toBe(file2.quickHash);
    });
  });

  // ========================================================================
  // equals
  // ========================================================================

  describe("equals", () => {
    it("should return true for equal path and hash", () => {
      const file1 = new FileWithHash({
        path: validPath,
        hash: validHash,
        mtime: validMtime,
        size: validSize,
      });
      const file2 = new FileWithHash({
        path: validPath,
        hash: validHash,
        mtime: 9999999, // Different mtime
        size: 9999, // Different size
      });
      expect(file1.equals(file2)).toBe(true);
    });

    it("should return false for different paths", () => {
      const file1 = new FileWithHash({
        path: "/path/file1.js",
        hash: validHash,
      });
      const file2 = new FileWithHash({
        path: "/path/file2.js",
        hash: validHash,
      });
      expect(file1.equals(file2)).toBe(false);
    });

    it("should return false for different hashes", () => {
      const file1 = new FileWithHash({
        path: validPath,
        hash: "a".repeat(64),
      });
      const file2 = new FileWithHash({
        path: validPath,
        hash: "b".repeat(64),
      });
      expect(file1.equals(file2)).toBe(false);
    });

    it("should return false for non-FileWithHash comparisons", () => {
      const file = new FileWithHash({ path: validPath, hash: validHash });
      expect(file.equals(null)).toBe(false);
      expect(file.equals(undefined)).toBe(false);
      expect(file.equals({ path: validPath, hash: validHash })).toBe(false);
      expect(file.equals(validPath)).toBe(false);
    });

    it("should handle undefined hash comparison", () => {
      const file1 = new FileWithHash({ path: validPath });
      const file2 = new FileWithHash({ path: validPath });
      // Both have undefined hash, same path
      expect(file1.equals(file2)).toBe(true);
    });
  });

  // ========================================================================
  // Edge Cases
  // ========================================================================

  describe("edge cases", () => {
    it("should handle very long paths", () => {
      const longPath = "/".repeat(1000) + "file.js";
      const file = new FileWithHash({ path: longPath, hash: validHash });
      expect(file.path).toBe(longPath);
    });

    it("should handle special characters in path", () => {
      const specialPath = "/path/with spaces/file (1).js";
      const file = new FileWithHash({ path: specialPath, hash: validHash });
      expect(file.path).toBe(specialPath);
    });

    it("should handle unicode in path", () => {
      const unicodePath = "/путь/文件/αρχείο.js";
      const file = new FileWithHash({ path: unicodePath, hash: validHash });
      expect(file.path).toBe(unicodePath);
    });

    it("should handle large mtime values", () => {
      const largeMtime = Number.MAX_SAFE_INTEGER;
      const file = new FileWithHash({
        path: validPath,
        hash: validHash,
        mtime: largeMtime,
      });
      expect(file.mtime).toBe(largeMtime);
    });

    it("should handle large size values", () => {
      const largeSize = Number.MAX_SAFE_INTEGER;
      const file = new FileWithHash({
        path: validPath,
        hash: validHash,
        size: largeSize,
      });
      expect(file.size).toBe(largeSize);
    });
  });
});
