/**
 * Unit tests for CacheSerializer
 * 
 * Tests serialization/deserialization of embeddings cache data,
 * including MessagePack and JSON formats, path security validation,
 * and streaming writes for large caches.
 * 
 * @module test/unit/core/cache-serializer.test
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import path from "path";

// Create mock state containers that can be manipulated
let mockReadFile;
let mockWriteFile;
let mockMkdir;
let mockRename;
let mockUnlink;
let mockDecode;
let mockEncode;
let mockCreateWriteStream;
let mockWriteStreamInstance;

// Mock fs/promises
vi.mock("fs/promises", () => ({
  default: {
    get readFile() { return mockReadFile; },
    get writeFile() { return mockWriteFile; },
    get mkdir() { return mockMkdir; },
    get rename() { return mockRename; },
    get unlink() { return mockUnlink; },
  },
}));

// Mock fs (for createWriteStream)
vi.mock("fs", () => ({
  get createWriteStream() { return mockCreateWriteStream; },
}));

// Mock msgpack
vi.mock("@msgpack/msgpack", () => ({
  get encode() { return mockEncode; },
  get decode() { return mockDecode; },
}));

// Mock vector-math
vi.mock("../../../src/utils/vector-math.js", () => ({
  computeVectorNorm: vi.fn((vector) => {
    return Array.from(vector).reduce((sum, v) => sum + v * v, 0) ** 0.5;
  }),
}));

// Mock logger
vi.mock("../../../src/utils/logger.js", () => ({
  cacheLog: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  },
}));

// Mock constants
vi.mock("../../../src/core/constants.js", () => ({
  STREAMING_THRESHOLD: 3, // Low threshold for testing
  STREAMING_CHUNK_SIZE: 2,
  STREAMING_YIELD_INTERVAL: 2,
}));

import { CacheSerializer } from "../../../src/core/cache-serializer.js";
import { computeVectorNorm } from "../../../src/utils/vector-math.js";
import { cacheLog as log } from "../../../src/utils/logger.js";

describe("CacheSerializer", () => {
  let serializer;
  const cacheDir = "/test/cache";
  const projectRoot = "/test/project";

  beforeEach(() => {
    vi.clearAllMocks();
    
    // Initialize mocks
    mockReadFile = vi.fn();
    mockWriteFile = vi.fn().mockResolvedValue(undefined);
    mockMkdir = vi.fn().mockResolvedValue(undefined);
    mockRename = vi.fn().mockResolvedValue(undefined);
    mockUnlink = vi.fn().mockResolvedValue(undefined);
    mockEncode = vi.fn((data) => Buffer.from(JSON.stringify(data)));
    mockDecode = vi.fn((buffer) => JSON.parse(buffer.toString()));
    
    // Create mock stream instance
    mockWriteStreamInstance = {
      on: vi.fn(),
      write: vi.fn().mockReturnValue(true),
      end: vi.fn(),
      once: vi.fn(),
      destroy: vi.fn(),
    };
    mockCreateWriteStream = vi.fn(() => mockWriteStreamInstance);
    
    serializer = new CacheSerializer(cacheDir, projectRoot);
  });

  afterEach(() => {
    vi.resetAllMocks();
  });

  // ==========================================================================
  // Constructor Tests
  // ==========================================================================
  describe("constructor", () => {
    it("should set cache directory and project root", () => {
      expect(serializer.cacheDirectory).toBe(cacheDir);
      expect(serializer.projectRoot).toBe(projectRoot);
    });

    it("should set file paths based on cache directory", () => {
      expect(serializer.msgpackFile).toBe(path.join(cacheDir, "embeddings.msgpack"));
      expect(serializer.jsonFile).toBe(path.join(cacheDir, "embeddings.json"));
      expect(serializer.hashFile).toBe(path.join(cacheDir, "file-hashes.json"));
    });

    it("should allow null project root", () => {
      const serializerNoRoot = new CacheSerializer(cacheDir, null);
      expect(serializerNoRoot.projectRoot).toBeNull();
    });

    it("should default project root to null", () => {
      const serializerDefault = new CacheSerializer(cacheDir);
      expect(serializerDefault.projectRoot).toBeNull();
    });
  });

  // ==========================================================================
  // loadVectorStore Tests
  // ==========================================================================
  describe("loadVectorStore", () => {
    const allowedExtensions = [".js", ".ts"];

    describe("happy path", () => {
      it("should load vectors from msgpack file", async () => {
        // Use serializer without project root to avoid Windows path issues
        serializer = new CacheSerializer(cacheDir, null);
        
        const vectors = [
          { file: "src/index.js", vector: [0.1, 0.2], content: "code" },
          { file: "src/utils.ts", vector: [0.3, 0.4], content: "utils" },
        ];
        mockReadFile.mockResolvedValueOnce(Buffer.from(JSON.stringify(vectors)));
        mockDecode.mockReturnValueOnce(vectors);

        const result = await serializer.loadVectorStore(allowedExtensions);

        expect(result.usedFormat).toBe("msgpack");
        expect(result.vectors).toHaveLength(2);
        expect(result.vectors[0].file).toBe("src/index.js");
      });

      it("should fall back to JSON when msgpack fails", async () => {
        serializer = new CacheSerializer(cacheDir, null);
        
        const vectors = [{ file: "src/index.js", vector: [0.1, 0.2] }];
        mockReadFile
          .mockRejectedValueOnce({ code: "ENOENT" }) // msgpack not found
          .mockResolvedValueOnce(JSON.stringify(vectors)); // json found

        const result = await serializer.loadVectorStore(allowedExtensions);

        expect(result.usedFormat).toBe("json");
        expect(result.vectors).toHaveLength(1);
      });

      it("should convert plain arrays to Float32Array", async () => {
        serializer = new CacheSerializer(cacheDir, null);
        
        const vectors = [{ file: "src/index.js", vector: [0.1, 0.2, 0.3] }];
        mockReadFile.mockResolvedValueOnce(Buffer.from(JSON.stringify(vectors)));
        mockDecode.mockReturnValueOnce(vectors);

        const result = await serializer.loadVectorStore(allowedExtensions);

        expect(result.vectors[0].vector).toBeInstanceOf(Float32Array);
      });

      it("should compute norm if missing", async () => {
        serializer = new CacheSerializer(cacheDir, null);
        
        const vectors = [{ file: "src/index.js", vector: [3, 4] }];
        mockReadFile.mockResolvedValueOnce(Buffer.from(JSON.stringify(vectors)));
        mockDecode.mockReturnValueOnce(vectors);

        const result = await serializer.loadVectorStore(allowedExtensions);

        expect(result.vectors[0].norm).toBeDefined();
        expect(computeVectorNorm).toHaveBeenCalled();
      });

      it("should preserve existing norm", async () => {
        serializer = new CacheSerializer(cacheDir, null);
        
        const vectors = [{ file: "src/index.js", vector: [0.1, 0.2], norm: 0.999 }];
        mockReadFile.mockResolvedValueOnce(Buffer.from(JSON.stringify(vectors)));
        mockDecode.mockReturnValueOnce(vectors);

        const result = await serializer.loadVectorStore(allowedExtensions);

        expect(result.vectors[0].norm).toBe(0.999);
      });

      it("should filter by allowed extensions", async () => {
        serializer = new CacheSerializer(cacheDir, null);
        
        const vectors = [
          { file: "src/index.js", vector: [0.1, 0.2] },
          { file: "src/styles.css", vector: [0.3, 0.4] }, // not allowed
          { file: "src/utils.ts", vector: [0.5, 0.6] },
        ];
        mockReadFile.mockResolvedValueOnce(Buffer.from(JSON.stringify(vectors)));
        mockDecode.mockReturnValueOnce(vectors);

        const result = await serializer.loadVectorStore(allowedExtensions);

        expect(result.vectors).toHaveLength(2);
        expect(result.vectors.map(v => v.file)).toEqual(["src/index.js", "src/utils.ts"]);
      });
    });

    describe("error cases", () => {
      it("should return empty vectors when no cache exists", async () => {
        mockReadFile
          .mockRejectedValueOnce({ code: "ENOENT" })
          .mockRejectedValueOnce({ code: "ENOENT" });

        const result = await serializer.loadVectorStore(allowedExtensions);

        expect(result.vectors).toEqual([]);
        expect(result.usedFormat).toBeNull();
      });

      it("should log warning and return empty for non-ENOENT msgpack errors", async () => {
        mockReadFile
          .mockRejectedValueOnce({ code: "EACCES", message: "Permission denied" })
          .mockRejectedValueOnce({ code: "ENOENT" });

        const result = await serializer.loadVectorStore(allowedExtensions);

        expect(log.warn).toHaveBeenCalledWith(expect.stringContaining("Permission denied"));
        expect(result.vectors).toEqual([]);
      });

      it("should log warning and return empty for non-ENOENT JSON errors", async () => {
        mockReadFile
          .mockRejectedValueOnce({ code: "ENOENT" })
          .mockRejectedValueOnce({ code: "EACCES", message: "Permission denied" });

        const result = await serializer.loadVectorStore(allowedExtensions);

        expect(log.warn).toHaveBeenCalledWith(expect.stringContaining("Permission denied"));
        expect(result.vectors).toEqual([]);
      });

      it("should return empty vectors when data is not an array", async () => {
        mockReadFile.mockResolvedValueOnce(Buffer.from("{}"));
        mockDecode.mockReturnValueOnce({ not: "array" });

        const result = await serializer.loadVectorStore(allowedExtensions);

        expect(result.vectors).toEqual([]);
        expect(log.warn).toHaveBeenCalledWith("Invalid cache data format");
      });
    });

    describe("security - path traversal prevention", () => {
      it("should filter out paths with null bytes", async () => {
        serializer = new CacheSerializer(cacheDir, null);
        
        const vectors = [
          { file: "src/index.js", vector: [0.1, 0.2] },
          { file: "src/evil\x00.js", vector: [0.3, 0.4] }, // null byte
        ];
        mockReadFile.mockResolvedValueOnce(Buffer.from(JSON.stringify(vectors)));
        mockDecode.mockReturnValueOnce(vectors);

        const result = await serializer.loadVectorStore(allowedExtensions);

        expect(result.vectors).toHaveLength(1);
        expect(log.warn).toHaveBeenCalledWith(expect.stringContaining("control characters"));
      });

      it("should filter out paths with traversal when no project root", async () => {
        serializer = new CacheSerializer(cacheDir, null);
        
        const vectors = [
          { file: "src/index.js", vector: [0.1, 0.2] },
          { file: "../secret.js", vector: [0.3, 0.4] }, // traversal
        ];
        mockReadFile.mockResolvedValueOnce(Buffer.from(JSON.stringify(vectors)));
        mockDecode.mockReturnValueOnce(vectors);

        const result = await serializer.loadVectorStore(allowedExtensions);

        expect(result.vectors).toHaveLength(1);
        expect(result.vectors[0].file).toBe("src/index.js");
      });
    });

    describe("edge cases", () => {
      it("should handle empty vector array", async () => {
        mockReadFile.mockResolvedValueOnce(Buffer.from("[]"));
        mockDecode.mockReturnValueOnce([]);

        const result = await serializer.loadVectorStore(allowedExtensions);

        expect(result.vectors).toEqual([]);
        expect(result.usedFormat).toBe("msgpack");
      });

      it("should handle vectors that are already Float32Array", async () => {
        serializer = new CacheSerializer(cacheDir, null);
        
        const float32Vec = new Float32Array([0.1, 0.2]);
        const vectors = [{ file: "src/index.js", vector: float32Vec }];
        mockReadFile.mockResolvedValueOnce(Buffer.from(JSON.stringify(vectors)));
        mockDecode.mockReturnValueOnce(vectors);

        const result = await serializer.loadVectorStore(allowedExtensions);

        expect(result.vectors[0].vector).toBeInstanceOf(Float32Array);
      });

      it("should log filtered count when entries are removed by extension", async () => {
        serializer = new CacheSerializer(cacheDir, null);
        
        const vectors = [
          { file: "src/index.js", vector: [0.1, 0.2] },
          { file: "src/styles.css", vector: [0.3, 0.4] }, // filtered
        ];
        mockReadFile.mockResolvedValueOnce(Buffer.from(JSON.stringify(vectors)));
        mockDecode.mockReturnValueOnce(vectors);

        await serializer.loadVectorStore(allowedExtensions);

        expect(log.info).toHaveBeenCalledWith(expect.stringContaining("Filtered 1"));
      });
    });
  });

  // ==========================================================================
  // saveVectorStore Tests
  // ==========================================================================
  describe("saveVectorStore", () => {
    describe("happy path - small cache (non-streaming)", () => {
      it("should create cache directory", async () => {
        const vectors = [{ file: "src/index.js", vector: [0.1, 0.2] }];

        await serializer.saveVectorStore(vectors);

        expect(mockMkdir).toHaveBeenCalledWith(cacheDir, { recursive: true });
      });

      it("should write msgpack file for small caches", async () => {
        const vectors = [
          { file: "src/index.js", vector: [0.1, 0.2] },
          { file: "src/utils.js", vector: [0.3, 0.4] },
        ];

        await serializer.saveVectorStore(vectors);

        expect(mockEncode).toHaveBeenCalledWith(vectors);
        expect(mockWriteFile).toHaveBeenCalledWith(
          serializer.msgpackFile,
          expect.any(Buffer)
        );
      });

      it("should handle empty vectors array", async () => {
        await serializer.saveVectorStore([]);

        expect(mockEncode).toHaveBeenCalledWith([]);
        expect(mockWriteFile).toHaveBeenCalled();
      });
    });

    describe("streaming write (large cache)", () => {
      it("should use streaming for caches above threshold", async () => {
        // STREAMING_THRESHOLD is mocked to 3
        const vectors = [
          { file: "src/a.js", vector: [0.1] },
          { file: "src/b.js", vector: [0.2] },
          { file: "src/c.js", vector: [0.3] },
          { file: "src/d.js", vector: [0.4] },
        ];

        // Setup stream mock to resolve finish event synchronously
        mockWriteStreamInstance.on.mockImplementation((event, callback) => {
          if (event === "finish") {
            // Trigger finish after a microtask
            Promise.resolve().then(callback);
          }
          return mockWriteStreamInstance;
        });

        await serializer.saveVectorStore(vectors);

        expect(mockCreateWriteStream).toHaveBeenCalledWith(
          expect.stringContaining(".tmp")
        );
        expect(log.info).toHaveBeenCalledWith(expect.stringContaining("Streaming write"));
      }, 5000);

      it("should handle stream error", async () => {
        const vectors = [
          { file: "src/a.js", vector: [0.1] },
          { file: "src/b.js", vector: [0.2] },
          { file: "src/c.js", vector: [0.3] },
          { file: "src/d.js", vector: [0.4] },
        ];

        const streamError = new Error("Stream error");
        mockWriteStreamInstance.on.mockImplementation((event, callback) => {
          if (event === "error") {
            Promise.resolve().then(() => callback(streamError));
          }
          return mockWriteStreamInstance;
        });

        await expect(serializer.saveVectorStore(vectors)).rejects.toThrow("Stream error");
      }, 5000);
    });
  });

  // ==========================================================================
  // _createMsgpackArrayHeader Tests
  // ==========================================================================
  describe("_createMsgpackArrayHeader", () => {
    it("should create fixarray header for counts 0-15", () => {
      // fixarray: 0x90 | count
      expect(serializer._createMsgpackArrayHeader(0)).toEqual(Buffer.from([0x90]));
      expect(serializer._createMsgpackArrayHeader(5)).toEqual(Buffer.from([0x95]));
      expect(serializer._createMsgpackArrayHeader(15)).toEqual(Buffer.from([0x9f]));
    });

    it("should create array16 header for counts 16-65535", () => {
      // array16: 0xdc + 2-byte big-endian length
      const header16 = serializer._createMsgpackArrayHeader(16);
      expect(header16[0]).toBe(0xdc);
      expect(header16.readUInt16BE(1)).toBe(16);

      const header1000 = serializer._createMsgpackArrayHeader(1000);
      expect(header1000[0]).toBe(0xdc);
      expect(header1000.readUInt16BE(1)).toBe(1000);

      const header65535 = serializer._createMsgpackArrayHeader(65535);
      expect(header65535[0]).toBe(0xdc);
      expect(header65535.readUInt16BE(1)).toBe(65535);
    });

    it("should create array32 header for counts > 65535", () => {
      // array32: 0xdd + 4-byte big-endian length
      const header = serializer._createMsgpackArrayHeader(70000);
      expect(header[0]).toBe(0xdd);
      expect(header.readUInt32BE(1)).toBe(70000);
    });
  });

  // ==========================================================================
  // loadFileHashes Tests
  // ==========================================================================
  describe("loadFileHashes", () => {
    const allowedExtensions = [".js", ".ts"];

    describe("happy path", () => {
      it("should load file hashes from JSON file", async () => {
        serializer = new CacheSerializer(cacheDir, null);
        
        const hashes = {
          "src/index.js": "hash1",
          "src/utils.ts": "hash2",
        };
        mockReadFile.mockResolvedValueOnce(JSON.stringify(hashes));

        const result = await serializer.loadFileHashes(allowedExtensions);

        expect(result).toBeInstanceOf(Map);
        expect(result.get("src/index.js")).toBe("hash1");
        expect(result.get("src/utils.ts")).toBe("hash2");
      });

      it("should filter by allowed extensions", async () => {
        serializer = new CacheSerializer(cacheDir, null);
        
        const hashes = {
          "src/index.js": "hash1",
          "src/styles.css": "hash2", // not allowed
          "src/utils.ts": "hash3",
        };
        mockReadFile.mockResolvedValueOnce(JSON.stringify(hashes));

        const result = await serializer.loadFileHashes(allowedExtensions);

        expect(result.size).toBe(2);
        expect(result.has("src/styles.css")).toBe(false);
      });
    });

    describe("error cases", () => {
      it("should return empty map when file does not exist", async () => {
        mockReadFile.mockRejectedValueOnce({ code: "ENOENT" });

        const result = await serializer.loadFileHashes(allowedExtensions);

        expect(result).toBeInstanceOf(Map);
        expect(result.size).toBe(0);
      });

      it("should log warning for non-ENOENT errors", async () => {
        mockReadFile.mockRejectedValueOnce({
          code: "EACCES",
          message: "Permission denied",
        });

        const result = await serializer.loadFileHashes(allowedExtensions);

        expect(result.size).toBe(0);
        expect(log.warn).toHaveBeenCalledWith(expect.stringContaining("Permission denied"));
      });
    });

    describe("security - path traversal prevention", () => {
      it("should filter out paths with traversal attempts when no project root", async () => {
        serializer = new CacheSerializer(cacheDir, null);
        
        const hashes = {
          "src/index.js": "hash1",
          "../secret.js": "hash2", // traversal
        };
        mockReadFile.mockResolvedValueOnce(JSON.stringify(hashes));

        const result = await serializer.loadFileHashes(allowedExtensions);

        expect(result.size).toBe(1);
        expect(result.has("../secret.js")).toBe(false);
      });

      it("should filter out paths with null bytes", async () => {
        serializer = new CacheSerializer(cacheDir, null);
        
        const hashes = {
          "src/index.js": "hash1",
          "src/evil\x00.js": "hash2", // null byte
        };
        mockReadFile.mockResolvedValueOnce(JSON.stringify(hashes));

        const result = await serializer.loadFileHashes(allowedExtensions);

        expect(result.size).toBe(1);
        expect(log.warn).toHaveBeenCalledWith(expect.stringContaining("control characters"));
      });
    });

    describe("edge cases", () => {
      it("should handle empty hash file", async () => {
        mockReadFile.mockResolvedValueOnce("{}");

        const result = await serializer.loadFileHashes(allowedExtensions);

        expect(result.size).toBe(0);
      });
    });
  });

  // ==========================================================================
  // saveFileHashes Tests
  // ==========================================================================
  describe("saveFileHashes", () => {
    it("should create cache directory", async () => {
      const hashes = new Map([["src/index.js", "hash1"]]);

      await serializer.saveFileHashes(hashes);

      expect(mockMkdir).toHaveBeenCalledWith(cacheDir, { recursive: true });
    });

    it("should write hashes to JSON file", async () => {
      const hashes = new Map([
        ["src/index.js", "hash1"],
        ["src/utils.ts", "hash2"],
      ]);

      await serializer.saveFileHashes(hashes);

      expect(mockWriteFile).toHaveBeenCalledWith(
        serializer.hashFile,
        JSON.stringify({ "src/index.js": "hash1", "src/utils.ts": "hash2" })
      );
    });

    it("should handle empty hashes map", async () => {
      await serializer.saveFileHashes(new Map());

      expect(mockWriteFile).toHaveBeenCalledWith(serializer.hashFile, "{}");
    });
  });

  // ==========================================================================
  // deleteLegacyJsonCache Tests
  // ==========================================================================
  describe("deleteLegacyJsonCache", () => {
    it("should delete legacy JSON file", async () => {
      mockUnlink.mockResolvedValueOnce(undefined);
      
      await serializer.deleteLegacyJsonCache();

      expect(mockUnlink).toHaveBeenCalledWith(serializer.jsonFile);
    });

    it("should not throw when file does not exist", async () => {
      mockUnlink.mockRejectedValueOnce({ code: "ENOENT" });

      await expect(serializer.deleteLegacyJsonCache()).resolves.not.toThrow();
    });

    it("should log warning for non-ENOENT errors", async () => {
      mockUnlink.mockRejectedValueOnce({
        code: "EACCES",
        message: "Permission denied",
      });

      await serializer.deleteLegacyJsonCache();

      expect(log.warn).toHaveBeenCalledWith(
        "Failed to delete legacy JSON cache (non-critical)",
        expect.objectContaining({ error: "Permission denied" })
      );
    });
  });

  // ==========================================================================
  // _isPathSafe Tests
  // ==========================================================================
  describe("_isPathSafe", () => {
    describe("without project root (null)", () => {
      beforeEach(() => {
        serializer = new CacheSerializer(cacheDir, null);
      });

      it("should accept simple relative paths", () => {
        expect(serializer._isPathSafe("src/index.js")).toBe(true);
        expect(serializer._isPathSafe("./src/index.js")).toBe(true);
      });

      it("should reject explicit traversal patterns", () => {
        expect(serializer._isPathSafe("../index.js")).toBe(false);
        expect(serializer._isPathSafe("..")).toBe(false);
        expect(serializer._isPathSafe("src/../../../etc/passwd")).toBe(false);
      });

      it("should reject paths with null bytes", () => {
        expect(serializer._isPathSafe("src/evil\x00.js")).toBe(false);
      });
      
      it("should reject paths with control characters", () => {
        expect(serializer._isPathSafe("src/evil\x1f.js")).toBe(false);
      });
    });

    describe("edge cases", () => {
      it("should reject null path", () => {
        expect(serializer._isPathSafe(null)).toBe(false);
      });

      it("should reject undefined path", () => {
        expect(serializer._isPathSafe(undefined)).toBe(false);
      });

      it("should reject empty string", () => {
        expect(serializer._isPathSafe("")).toBe(false);
      });

      it("should reject non-string path", () => {
        expect(serializer._isPathSafe(123)).toBe(false);
        expect(serializer._isPathSafe({})).toBe(false);
        expect(serializer._isPathSafe([])).toBe(false);
      });
    });
  });
});
