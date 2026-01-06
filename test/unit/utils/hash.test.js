/**
 * Unit tests for hash utilities
 *
 * Tests the content hashing functions:
 * - streamHashFile(): Stream-based file hashing for efficient change detection
 * - hashContent(): Generate sha256 hash for file content
 *
 * @module test/unit/utils/hash.test
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { EventEmitter } from "events";

// Mock fs module
vi.mock("fs", () => ({
  createReadStream: vi.fn(),
}));

// Mock crypto module - createHash returns a new object each time
vi.mock("crypto", () => ({
  default: {
    createHash: vi.fn(),
  },
}));

// Import mocked modules AFTER mock definitions
import crypto from "crypto";
import { createReadStream } from "fs";

// Import the module under test AFTER mocks
import { streamHashFile, hashContent } from "../../../src/utils/hash.js";

// Helper to create a mock hash instance
function createMockHashInstance(digestValue = "mockhash") {
  const instance = {
    update: vi.fn(function() { return this; }),
    digest: vi.fn().mockReturnValue(digestValue),
  };
  return instance;
}

describe("hash", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.resetAllMocks();
  });

  describe("streamHashFile", () => {
    it("should hash file content via stream and return hex digest", async () => {
      const mockStream = new EventEmitter();
      createReadStream.mockReturnValue(mockStream);
      
      const mockHash = createMockHashInstance("abc123def456");
      crypto.createHash.mockReturnValue(mockHash);

      const hashPromise = streamHashFile("/path/to/file.txt");

      // Simulate streaming data
      mockStream.emit("data", Buffer.from("chunk1"));
      mockStream.emit("data", Buffer.from("chunk2"));
      mockStream.emit("end");

      const result = await hashPromise;

      expect(createReadStream).toHaveBeenCalledWith("/path/to/file.txt");
      expect(crypto.createHash).toHaveBeenCalledWith("sha256");
      expect(mockHash.update).toHaveBeenCalledTimes(2);
      expect(mockHash.update).toHaveBeenCalledWith(Buffer.from("chunk1"));
      expect(mockHash.update).toHaveBeenCalledWith(Buffer.from("chunk2"));
      expect(mockHash.digest).toHaveBeenCalledWith("hex");
      expect(result).toBe("abc123def456");
    });

    it("should handle single chunk files", async () => {
      const mockStream = new EventEmitter();
      createReadStream.mockReturnValue(mockStream);
      
      const mockHash = createMockHashInstance("singlehash123");
      crypto.createHash.mockReturnValue(mockHash);

      const hashPromise = streamHashFile("/single-chunk.txt");

      mockStream.emit("data", Buffer.from("all content in one chunk"));
      mockStream.emit("end");

      const result = await hashPromise;

      expect(mockHash.update).toHaveBeenCalledTimes(1);
      expect(result).toBe("singlehash123");
    });

    it("should handle empty files", async () => {
      const mockStream = new EventEmitter();
      createReadStream.mockReturnValue(mockStream);
      
      const mockHash = createMockHashInstance("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
      crypto.createHash.mockReturnValue(mockHash);

      const hashPromise = streamHashFile("/empty-file.txt");

      // No data events, just end
      mockStream.emit("end");

      const result = await hashPromise;

      expect(mockHash.update).not.toHaveBeenCalled();
      expect(mockHash.digest).toHaveBeenCalledWith("hex");
      expect(result).toBe("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
    });

    it("should reject on stream error", async () => {
      const mockStream = new EventEmitter();
      createReadStream.mockReturnValue(mockStream);
      
      const mockHash = createMockHashInstance();
      crypto.createHash.mockReturnValue(mockHash);

      const hashPromise = streamHashFile("/nonexistent-file.txt");

      const error = new Error("ENOENT: no such file or directory");
      mockStream.emit("error", error);

      await expect(hashPromise).rejects.toThrow("ENOENT: no such file or directory");
    });

    it("should handle read errors mid-stream", async () => {
      const mockStream = new EventEmitter();
      createReadStream.mockReturnValue(mockStream);
      
      const mockHash = createMockHashInstance();
      crypto.createHash.mockReturnValue(mockHash);

      const hashPromise = streamHashFile("/corrupted-file.txt");

      // Some data, then error
      mockStream.emit("data", Buffer.from("partial data"));
      mockStream.emit("error", new Error("Read error"));

      // Main behavior: promise should reject with the error
      await expect(hashPromise).rejects.toThrow("Read error");
    });

    it("should handle files with multiple chunks", async () => {
      const mockStream = new EventEmitter();
      createReadStream.mockReturnValue(mockStream);
      
      const mockHash = createMockHashInstance("multichunkhash");
      crypto.createHash.mockReturnValue(mockHash);

      const hashPromise = streamHashFile("/large-file.txt");

      // Simulate many chunks
      for (let i = 0; i < 10; i++) {
        mockStream.emit("data", Buffer.from(`chunk-${i}`));
      }
      mockStream.emit("end");

      const result = await hashPromise;

      // Main behavior: should return the correct hash
      expect(result).toBe("multichunkhash");
    });

    it("should handle binary file content", async () => {
      const mockStream = new EventEmitter();
      createReadStream.mockReturnValue(mockStream);
      
      const mockHash = createMockHashInstance("binaryhash");
      crypto.createHash.mockReturnValue(mockHash);

      const hashPromise = streamHashFile("/binary-file.bin");

      // Binary data with various byte values
      const binaryData = Buffer.from([0x00, 0x01, 0xFF, 0xFE, 0x89, 0x50, 0x4E, 0x47]);
      mockStream.emit("data", binaryData);
      mockStream.emit("end");

      const result = await hashPromise;

      // Main behavior: should return the correct hash
      expect(result).toBe("binaryhash");
    });
  });

  describe("hashContent", () => {
    it("should hash string content and return hex digest", () => {
      const mockHash = createMockHashInstance("contenthash123");
      crypto.createHash.mockReturnValue(mockHash);

      const result = hashContent("test content");

      expect(crypto.createHash).toHaveBeenCalledWith("sha256");
      expect(mockHash.update).toHaveBeenCalledWith("test content");
      expect(mockHash.digest).toHaveBeenCalledWith("hex");
      expect(result).toBe("contenthash123");
    });

    it("should hash empty string", () => {
      const mockHash = createMockHashInstance("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
      crypto.createHash.mockReturnValue(mockHash);

      const result = hashContent("");

      expect(mockHash.update).toHaveBeenCalledWith("");
      expect(result).toBe("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
    });

    it("should hash content with special characters", () => {
      const mockHash = createMockHashInstance("specialhash");
      crypto.createHash.mockReturnValue(mockHash);

      const content = "Hello 世界 🌍 \n\t special chars: <>&\"'";
      const result = hashContent(content);

      expect(mockHash.update).toHaveBeenCalledWith(content);
      expect(result).toBe("specialhash");
    });

    it("should hash multiline content", () => {
      const mockHash = createMockHashInstance("multilinehash");
      crypto.createHash.mockReturnValue(mockHash);

      const content = `line 1
line 2
line 3`;
      const result = hashContent(content);

      expect(mockHash.update).toHaveBeenCalledWith(content);
      expect(result).toBe("multilinehash");
    });

    it("should produce consistent hash for same content", () => {
      const mockHash = createMockHashInstance("consistenthash");
      crypto.createHash.mockReturnValue(mockHash);

      const result1 = hashContent("same content");
      const result2 = hashContent("same content");

      expect(result1).toBe(result2);
    });

    it("should hash large content", () => {
      const mockHash = createMockHashInstance("largecontenthash");
      crypto.createHash.mockReturnValue(mockHash);

      const largeContent = "x".repeat(100000);
      const result = hashContent(largeContent);

      expect(mockHash.update).toHaveBeenCalledWith(largeContent);
      expect(result).toBe("largecontenthash");
    });

    it("should handle content with null bytes", () => {
      const mockHash = createMockHashInstance("nullbytehash");
      crypto.createHash.mockReturnValue(mockHash);

      const content = "before\x00after";
      const result = hashContent(content);

      expect(mockHash.update).toHaveBeenCalledWith(content);
      expect(result).toBe("nullbytehash");
    });
  });
});
