/**
 * Unit tests for Index Tool
 *
 * Tests the index-tool module which handles:
 * - getToolDefinition(): MCP tool definition for indexing
 * - handleToolCall(): MCP tool handler for triggering reindex
 *
 * @module test/unit/tools/index-tool.test
 */

import { describe, it, expect, vi, beforeEach } from "vitest";

import {
  getToolDefinition,
  handleToolCall,
} from "../../../src/tools/index-tool.js";

describe("index-tool", () => {
  let mockIndexer;
  let mockCache;
  let mockVectorStore;

  beforeEach(() => {
    vi.clearAllMocks();

    mockVectorStore = [
      { file: "/project/src/a.js", vector: [0.1, 0.2] },
      { file: "/project/src/b.js", vector: [0.3, 0.4] },
      { file: "/project/src/a.js", vector: [0.5, 0.6] },
    ];

    mockCache = {
      getVectorStore: vi.fn().mockReturnValue(mockVectorStore),
    };

    mockIndexer = {
      indexAll: vi.fn(),
      cache: mockCache,
    };
  });

  describe("getToolDefinition", () => {
    it("should return tool definition with correct name", () => {
      const def = getToolDefinition();

      expect(def.name).toBe("index_codebase");
    });

    it("should have correct description", () => {
      const def = getToolDefinition();

      expect(def.description).toContain("full reindex");
      expect(def.description).toContain("embeddings cache");
    });

    it("should have force property in input schema", () => {
      const def = getToolDefinition();

      expect(def.inputSchema.type).toBe("object");
      expect(def.inputSchema.properties.force).toBeDefined();
      expect(def.inputSchema.properties.force.type).toBe("boolean");
      expect(def.inputSchema.properties.force.default).toBe(false);
    });

    it("should have correct annotations", () => {
      const def = getToolDefinition();

      expect(def.annotations.title).toBe("Reindex Codebase");
      expect(def.annotations.readOnlyHint).toBe(false);
      expect(def.annotations.destructiveHint).toBe(false);
      expect(def.annotations.idempotentHint).toBe(true);
      expect(def.annotations.openWorldHint).toBe(false);
    });
  });

  describe("handleToolCall", () => {
    it("should call indexer.indexAll with force=false by default", async () => {
      mockIndexer.indexAll.mockResolvedValue({
        totalChunks: 10,
        totalFiles: 3,
        filesProcessed: 3,
        chunksCreated: 10,
        message: "Indexed successfully",
      });

      const request = { params: { arguments: {} } };
      await handleToolCall(request, mockIndexer);

      expect(mockIndexer.indexAll).toHaveBeenCalledWith(false);
    });

    it("should call indexer.indexAll with force=true when specified", async () => {
      mockIndexer.indexAll.mockResolvedValue({
        totalChunks: 10,
        totalFiles: 3,
        filesProcessed: 3,
        chunksCreated: 10,
      });

      const request = { params: { arguments: { force: true } } };
      await handleToolCall(request, mockIndexer);

      expect(mockIndexer.indexAll).toHaveBeenCalledWith(true);
    });

    it("should return skipped message when indexing is already in progress", async () => {
      mockIndexer.indexAll.mockResolvedValue({
        skipped: true,
        reason: "Indexing already in progress",
      });

      const request = { params: { arguments: {} } };
      const result = await handleToolCall(request, mockIndexer);

      expect(result.content).toHaveLength(1);
      expect(result.content[0].type).toBe("text");
      expect(result.content[0].text).toContain("Indexing skipped");
      expect(result.content[0].text).toContain("Indexing already in progress");
    });

    it("should return success message with statistics", async () => {
      mockIndexer.indexAll.mockResolvedValue({
        totalChunks: 100,
        totalFiles: 25,
        filesProcessed: 10,
        chunksCreated: 50,
        message: "Incremental update completed",
      });

      const request = { params: { arguments: {} } };
      const result = await handleToolCall(request, mockIndexer);

      expect(result.content[0].text).toContain("Codebase reindexed successfully");
      expect(result.content[0].text).toContain("Total files in index: 25");
      expect(result.content[0].text).toContain("Total code chunks: 100");
      expect(result.content[0].text).toContain("Files processed this run: 10");
      expect(result.content[0].text).toContain("Chunks created this run: 50");
    });

    it("should return message when result has message", async () => {
      mockIndexer.indexAll.mockResolvedValue({
        totalChunks: 50,
        totalFiles: 10,
        filesProcessed: 5,
        chunksCreated: 25,
        message: "Custom indexing message",
      });

      const request = { params: { arguments: {} } };
      const result = await handleToolCall(request, mockIndexer);

      expect(result.content[0].text).toContain("Custom indexing message");
    });

    it("should fall back to vector store stats when result stats missing", async () => {
      mockIndexer.indexAll.mockResolvedValue({});

      const request = { params: { arguments: {} } };
      const result = await handleToolCall(request, mockIndexer);

      // Should use vector store length (3) and unique files (2)
      expect(result.content[0].text).toContain("Total files in index: 2");
      expect(result.content[0].text).toContain("Total code chunks: 3");
    });

    it("should handle null result from indexer", async () => {
      mockIndexer.indexAll.mockResolvedValue(null);

      const request = { params: { arguments: {} } };
      const result = await handleToolCall(request, mockIndexer);

      expect(result.content[0].text).toContain("Codebase reindexed successfully");
    });

    it("should handle undefined arguments", async () => {
      mockIndexer.indexAll.mockResolvedValue({
        totalChunks: 10,
        totalFiles: 5,
        filesProcessed: 0,
        chunksCreated: 0,
      });

      const request = { params: {} };
      await handleToolCall(request, mockIndexer);

      expect(mockIndexer.indexAll).toHaveBeenCalledWith(false);
    });

    it("should not show files processed when zero", async () => {
      mockIndexer.indexAll.mockResolvedValue({
        totalChunks: 100,
        totalFiles: 25,
        filesProcessed: 0,
        chunksCreated: 0,
      });

      const request = { params: { arguments: {} } };
      const result = await handleToolCall(request, mockIndexer);

      expect(result.content[0].text).not.toContain("Files processed this run");
    });

    it("should filter null vectors when computing stats", async () => {
      mockCache.getVectorStore.mockReturnValue([
        { file: "/project/a.js", vector: [0.1] },
        null,
        { file: "/project/b.js", vector: [0.2] },
        null,
      ]);
      mockIndexer.indexAll.mockResolvedValue({});

      const request = { params: { arguments: {} } };
      const result = await handleToolCall(request, mockIndexer);

      // Should count 2 active vectors, 2 unique files
      expect(result.content[0].text).toContain("Total code chunks: 2");
      expect(result.content[0].text).toContain("Total files in index: 2");
    });
  });
});
