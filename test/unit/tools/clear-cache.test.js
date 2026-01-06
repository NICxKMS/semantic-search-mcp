/**
 * Unit tests for CacheClearer Tool
 *
 * Tests the CacheClearer class which handles:
 * - execute(): Clear cache and optimized models
 * - cleanupOptimizedModels(): Delete optimized ONNX model files
 * - getToolDefinition(): MCP tool definition
 * - handleToolCall(): MCP tool handler
 *
 * @module test/unit/tools/clear-cache.test
 * @vitest-environment node
 */

import { describe, it, expect, vi, beforeEach } from "vitest";

// Mock fs/promises
vi.mock("fs/promises", () => ({
  default: {
    access: vi.fn(),
    readdir: vi.fn(),
    unlink: vi.fn(),
  },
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

import fs from "fs/promises";
import {
  CacheClearer,
  getToolDefinition,
  handleToolCall,
} from "../../../src/tools/clear-cache.js";

// Disable concurrent execution - this test file has state dependencies
describe.sequential("clear-cache", () => {
  let cacheClearer;
  let mockCache;
  let mockConfig;
  let mockIndexer;

  beforeEach(() => {
    // Reset all mocks including their implementations
    vi.resetAllMocks();

    // Reset fs mock implementations explicitly
    fs.access.mockReset();
    fs.readdir.mockReset();
    fs.unlink.mockReset();

    mockCache = {
      isSaving: false,
      pendingSave: null,
      flushPendingSave: vi.fn().mockResolvedValue(undefined),
      clear: vi.fn().mockResolvedValue(undefined),
    };

    mockConfig = {
      cacheDirectory: "/project/.cache",
    };

    mockIndexer = {
      isIndexing: false,
    };

    cacheClearer = new CacheClearer(null, mockCache, mockConfig, mockIndexer);
  });

  describe("CacheClearer", () => {
    describe("constructor", () => {
      it("should initialize with dependencies", () => {
        expect(cacheClearer.cache).toBe(mockCache);
        expect(cacheClearer.config).toBe(mockConfig);
        expect(cacheClearer.indexer).toBe(mockIndexer);
        expect(cacheClearer.isClearing).toBe(false);
      });

      it("should accept null processor for API consistency", () => {
        const clearer = new CacheClearer(null, mockCache, mockConfig, mockIndexer);
        expect(clearer.cache).toBe(mockCache);
      });
    });

    describe("execute", () => {
      it("should clear cache successfully", async () => {
        fs.access.mockResolvedValue(undefined);
        fs.readdir.mockResolvedValue([]);

        const result = await cacheClearer.execute();

        expect(result.success).toBe(true);
        expect(result.message).toContain("Cache cleared successfully");
        expect(result.cacheDirectory).toBe("/project/.cache");
        expect(mockCache.clear).toHaveBeenCalled();
      });

      it("should throw error when indexing is in progress", async () => {
        mockIndexer.isIndexing = true;

        await expect(cacheClearer.execute()).rejects.toThrow(
          "Cannot clear cache while indexing is in progress"
        );
        expect(mockCache.clear).not.toHaveBeenCalled();
      });

      it("should throw error when clear is already in progress", async () => {
        fs.access.mockResolvedValue(undefined);
        fs.readdir.mockResolvedValue([]);

        // Start first clear
        const firstClear = cacheClearer.execute();

        // Attempt second clear while first is in progress
        await expect(cacheClearer.execute()).rejects.toThrow(
          "Cache clear operation already in progress"
        );

        await firstClear;
      });

      it("should wait for pending save before clearing", async () => {
        mockCache.isSaving = true;
        mockCache.flushPendingSave.mockImplementation(async () => {
          mockCache.isSaving = false;
        });
        fs.access.mockResolvedValue(undefined);
        fs.readdir.mockResolvedValue([]);

        const result = await cacheClearer.execute();

        expect(mockCache.flushPendingSave).toHaveBeenCalled();
        expect(result.success).toBe(true);
      });

      it("should handle pendingSave promise", async () => {
        mockCache.pendingSave = Promise.resolve();
        fs.access.mockResolvedValue(undefined);
        fs.readdir.mockResolvedValue([]);

        const result = await cacheClearer.execute();

        expect(mockCache.flushPendingSave).toHaveBeenCalled();
        expect(result.success).toBe(true);
      });

      it("should include deleted optimized models count in message", async () => {
        fs.access.mockResolvedValue(undefined);
        fs.readdir.mockResolvedValue([
          "model_optimized_test.onnx",
          "model_optimized_other.onnx",
        ]);
        fs.unlink.mockResolvedValue(undefined);

        const result = await cacheClearer.execute();

        expect(result.deletedOptimizedModels).toBe(2);
        expect(result.message).toContain("2 optimized model file(s)");
      });

      it("should reset isClearing flag on error", async () => {
        mockCache.clear.mockRejectedValue(new Error("Clear failed"));
        fs.access.mockResolvedValue(undefined);
        fs.readdir.mockResolvedValue([]);

        await expect(cacheClearer.execute()).rejects.toThrow("Clear failed");
        expect(cacheClearer.isClearing).toBe(false);
      });

      it("should work without indexer", async () => {
        const clearerNoIndexer = new CacheClearer(null, mockCache, mockConfig, null);
        fs.access.mockResolvedValue(undefined);
        fs.readdir.mockResolvedValue([]);

        const result = await clearerNoIndexer.execute();

        expect(result.success).toBe(true);
      });
    });

    describe("cleanupOptimizedModels", () => {
      it("should delete optimized model files", async () => {
        fs.access.mockResolvedValue(undefined);
        fs.readdir.mockResolvedValue([
          "model_optimized_all-MiniLM-L6-v2_dml_fp16.onnx",
          "model_optimized_test.onnx",
          "other_file.json",
        ]);
        fs.unlink.mockResolvedValue(undefined);

        const count = await cacheClearer.cleanupOptimizedModels();

        expect(count).toBe(2);
        expect(fs.unlink).toHaveBeenCalledTimes(2);
      });

      it("should return 0 when cache directory does not exist", async () => {
        const error = new Error("ENOENT");
        error.code = "ENOENT";
        fs.access.mockRejectedValue(error);

        const count = await cacheClearer.cleanupOptimizedModels();

        expect(count).toBe(0);
        expect(fs.readdir).not.toHaveBeenCalled();
      });

      it("should handle non-ENOENT access errors gracefully", async () => {
        fs.access.mockRejectedValue(new Error("Permission denied"));

        const count = await cacheClearer.cleanupOptimizedModels();

        expect(count).toBe(0);
      });

      it("should continue on unlink error for individual files", async () => {
        fs.access.mockResolvedValue(undefined);
        fs.readdir.mockResolvedValue([
          "model_optimized_first.onnx",
          "model_optimized_second.onnx",
        ]);
        fs.unlink
          .mockRejectedValueOnce(new Error("File busy"))
          .mockResolvedValueOnce(undefined);

        const count = await cacheClearer.cleanupOptimizedModels();

        expect(count).toBe(1);
        expect(fs.unlink).toHaveBeenCalledTimes(2);
      });

      it("should not delete non-matching files", async () => {
        fs.access.mockResolvedValue(undefined);
        fs.readdir.mockResolvedValue([
          "cache.json",
          "model.onnx",
          "model_optimized.txt",
          "optimized_model.onnx",
        ]);

        const count = await cacheClearer.cleanupOptimizedModels();

        expect(count).toBe(0);
        expect(fs.unlink).not.toHaveBeenCalled();
      });
    });
  });

  describe("getToolDefinition", () => {
    it("should return tool definition with correct name", () => {
      const def = getToolDefinition();

      expect(def.name).toBe("c_clear_cache");
    });

    it("should have correct description", () => {
      const def = getToolDefinition();

      expect(def.description).toContain("embeddings cache");
      expect(def.description).toContain("reindex");
    });

    it("should have empty input schema properties", () => {
      const def = getToolDefinition();

      expect(def.inputSchema.type).toBe("object");
      expect(def.inputSchema.properties).toEqual({});
    });

    it("should have correct annotations", () => {
      const def = getToolDefinition();

      expect(def.annotations.title).toBe("Clear Embeddings Cache");
      expect(def.annotations.readOnlyHint).toBe(false);
      expect(def.annotations.destructiveHint).toBe(true);
      expect(def.annotations.idempotentHint).toBe(true);
      expect(def.annotations.openWorldHint).toBe(false);
    });
  });

  describe("handleToolCall", () => {
    it("should return success message on successful clear", async () => {
      fs.access.mockResolvedValue(undefined);
      fs.readdir.mockResolvedValue([]);

      const result = await handleToolCall({}, cacheClearer);

      expect(result.content).toHaveLength(1);
      expect(result.content[0].type).toBe("text");
      expect(result.content[0].text).toContain("Cache cleared successfully");
      expect(result.content[0].text).toContain("/project/.cache");
    });

    it("should return error message on failure", async () => {
      mockIndexer.isIndexing = true;

      const result = await handleToolCall({}, cacheClearer);

      expect(result.content[0].text).toContain("Failed to clear cache");
      expect(result.content[0].text).toContain("indexing is in progress");
    });

    it("should handle cache clear error", async () => {
      mockCache.clear.mockRejectedValue(new Error("Disk full"));
      fs.access.mockResolvedValue(undefined);
      fs.readdir.mockResolvedValue([]);

      const result = await handleToolCall({}, cacheClearer);

      expect(result.content[0].text).toContain("Failed to clear cache");
      expect(result.content[0].text).toContain("Disk full");
    });
  });
});
