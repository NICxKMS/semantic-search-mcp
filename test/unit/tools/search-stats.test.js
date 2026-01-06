/**
 * Unit tests for SearchStats Tool
 *
 * Tests the SearchStats class which handles:
 * - getStats(): Get index statistics
 * - formatStats(): Format statistics for display
 * - getToolDefinition(): MCP tool definition
 * - handleToolCall(): MCP tool handler
 *
 * @module test/unit/tools/search-stats.test
 */

import { describe, it, expect, vi, beforeEach } from "vitest";

import {
  SearchStats,
  getToolDefinition,
  handleToolCall,
} from "../../../src/tools/search-stats.js";

// Use sequential to prevent state leakage from concurrent test execution
describe.sequential("search-stats", () => {
  let searchStats;
  let mockCache;
  let mockConfig;

  beforeEach(() => {
    vi.clearAllMocks();

    mockCache = {
      getVectorStore: vi.fn().mockReturnValue([
        {
          file: "/project/src/user.js",
          content: "function getUser() {}",
          vector: new Array(384).fill(0.1),
        },
        {
          file: "/project/src/user.js",
          content: "function deleteUser() {}",
          vector: new Array(384).fill(0.2),
        },
        {
          file: "/project/src/auth.js",
          content: "class AuthService {}",
          vector: new Array(384).fill(0.3),
        },
        {
          file: "/project/lib/utils.ts",
          content: "export function log() {}",
          vector: new Array(384).fill(0.4),
        },
      ]),
      fileHashes: new Map([
        ["/project/src/user.js", "hash1"],
        ["/project/src/auth.js", "hash2"],
        ["/project/lib/utils.ts", "hash3"],
      ]),
    };

    mockConfig = {
      searchDirectory: "/project",
      embeddingModel: "all-MiniLM-L6-v2",
      device: "cpu",
      maxResults: 10,
      semanticWeight: 0.7,
      exactMatchBoost: 2.0,
    };

    searchStats = new SearchStats(mockCache, mockConfig);
  });

  describe("SearchStats", () => {
    describe("constructor", () => {
      it("should initialize with cache and config", () => {
        expect(searchStats.cache).toBe(mockCache);
        expect(searchStats.config).toBe(mockConfig);
      });
    });

    describe("getStats", () => {
      it("should return correct total chunks count", () => {
        const stats = searchStats.getStats();

        expect(stats.totalChunks).toBe(4);
      });

      it("should return correct total files count", () => {
        const stats = searchStats.getStats();

        expect(stats.totalFiles).toBe(3);
      });

      it("should return indexed files count from fileHashes", () => {
        const stats = searchStats.getStats();

        expect(stats.indexedFilesCount).toBe(3);
      });

      it("should calculate vector dimensions from first chunk", () => {
        const stats = searchStats.getStats();

        expect(stats.vectorDimensions).toBe(384);
      });

      it("should default to 768 dimensions when no vectors", () => {
        mockCache.getVectorStore.mockReturnValue([]);

        const stats = searchStats.getStats();

        expect(stats.vectorDimensions).toBe(768);
      });

      it("should estimate memory usage in MB", () => {
        const stats = searchStats.getStats();

        // 4 chunks * 384 dimensions * 4 bytes = 6144 bytes = ~0.006 MB
        expect(parseFloat(stats.estimatedMemoryMB)).toBeGreaterThan(0);
      });

      it("should return top files by chunk count", () => {
        const stats = searchStats.getStats();

        expect(stats.topFiles).toHaveLength(3);
        // user.js has 2 chunks, should be first
        // Use path.sep agnostic check for cross-platform
        expect(stats.topFiles[0].file.replace(/\\/g, "/")).toBe("src/user.js");
        expect(stats.topFiles[0].chunks).toBe(2);
      });

      it("should limit top files to 10", () => {
        // Create many files
        const manyChunks = [];
        for (let i = 0; i < 15; i++) {
          manyChunks.push({
            file: `/project/file${i}.js`,
            content: "test",
            vector: [0.1],
          });
        }
        mockCache.getVectorStore.mockReturnValue(manyChunks);

        const stats = searchStats.getStats();

        expect(stats.topFiles.length).toBeLessThanOrEqual(10);
      });

      it("should return extension distribution", () => {
        const stats = searchStats.getStats();

        const jsExt = stats.extensions.find((e) => e.ext === "js");
        const tsExt = stats.extensions.find((e) => e.ext === "ts");

        expect(jsExt.chunks).toBe(3);
        expect(tsExt.chunks).toBe(1);
      });

      it("should handle files without extension", () => {
        mockCache.getVectorStore.mockReturnValue([
          { file: "/project/Makefile", content: "test", vector: [0.1] },
        ]);

        const stats = searchStats.getStats();

        expect(stats.extensions[0].ext).toBe("no-ext");
        expect(stats.extensions[0].chunks).toBe(1);
      });

      it("should sort extensions by chunk count descending", () => {
        const stats = searchStats.getStats();

        for (let i = 1; i < stats.extensions.length; i++) {
          expect(stats.extensions[i - 1].chunks).toBeGreaterThanOrEqual(
            stats.extensions[i].chunks
          );
        }
      });

      it("should return configuration values", () => {
        const stats = searchStats.getStats();

        expect(stats.config.embeddingModel).toBe("all-MiniLM-L6-v2");
        expect(stats.config.device).toBe("cpu");
        expect(stats.config.maxResults).toBe(10);
        expect(stats.config.semanticWeight).toBe(0.7);
        expect(stats.config.exactMatchBoost).toBe(2.0);
      });
    });

    describe("formatStats", () => {
      it("should format stats as markdown", () => {
        const stats = searchStats.getStats();
        const formatted = searchStats.formatStats(stats);

        expect(formatted).toContain("# Codebase Index Statistics");
      });

      it("should include overview section", () => {
        const stats = searchStats.getStats();
        const formatted = searchStats.formatStats(stats);

        expect(formatted).toContain("## Overview");
        expect(formatted).toContain("| Total Chunks |");
        expect(formatted).toContain("| Total Files |");
        expect(formatted).toContain("| Vector Dimensions |");
        expect(formatted).toContain("| Estimated Memory |");
      });

      it("should include file types section", () => {
        const stats = searchStats.getStats();
        const formatted = searchStats.formatStats(stats);

        expect(formatted).toContain("## File Types");
        expect(formatted).toContain("| .js |");
        expect(formatted).toContain("| .ts |");
      });

      it("should limit file types to 10", () => {
        // Create many extensions
        const manyExts = [];
        for (let i = 0; i < 15; i++) {
          manyExts.push({
            file: `/project/file.ext${i}`,
            content: "test",
            vector: [0.1],
          });
        }
        mockCache.getVectorStore.mockReturnValue(manyExts);

        const stats = searchStats.getStats();
        const formatted = searchStats.formatStats(stats);

        // Count extension rows
        const extRows = formatted.match(/\| \.ext\d+ \|/g);
        expect(extRows.length).toBeLessThanOrEqual(10);
      });

      it("should include largest files section", () => {
        const stats = searchStats.getStats();
        const formatted = searchStats.formatStats(stats);

        expect(formatted).toContain("## Largest Files (by chunks)");
        // Check for user.js with either path separator (cross-platform)
        expect(formatted).toMatch(/\| `src[/\\]user\.js` \|/);
      });

      it("should include configuration section", () => {
        const stats = searchStats.getStats();
        const formatted = searchStats.formatStats(stats);

        expect(formatted).toContain("## Configuration");
        expect(formatted).toContain("| Model | all-MiniLM-L6-v2 |");
        expect(formatted).toContain("| Device | cpu |");
        expect(formatted).toContain("| Max Results | 10 |");
        expect(formatted).toContain("| Semantic Weight | 0.7 |");
        expect(formatted).toContain("| Exact Match Boost | 2x |");
      });

      it("should format numbers with locale string", () => {
        mockCache.getVectorStore.mockReturnValue(
          new Array(1500).fill({
            file: "/project/large.js",
            content: "test",
            vector: [0.1],
          })
        );

        const stats = searchStats.getStats();
        const formatted = searchStats.formatStats(stats);

        // Should contain comma-formatted number
        expect(formatted).toContain("1,500");
      });
    });
  });

  describe("getToolDefinition", () => {
    it("should return tool definition with correct name", () => {
      const def = getToolDefinition();

      expect(def.name).toBe("search_stats");
    });

    it("should have correct description", () => {
      const def = getToolDefinition();

      expect(def.description).toContain("statistics");
      expect(def.description).toContain("indexed codebase");
    });

    it("should have empty input schema", () => {
      const def = getToolDefinition();

      expect(def.inputSchema.type).toBe("object");
      expect(def.inputSchema.properties).toEqual({});
      expect(def.inputSchema.required).toEqual([]);
    });

    it("should have correct annotations", () => {
      const def = getToolDefinition();

      expect(def.annotations.title).toBe("Search Statistics");
      expect(def.annotations.readOnlyHint).toBe(true);
      expect(def.annotations.destructiveHint).toBe(false);
      expect(def.annotations.idempotentHint).toBe(true);
      expect(def.annotations.openWorldHint).toBe(false);
    });

    it("should accept config parameter (unused)", () => {
      const def = getToolDefinition({ someSetting: true });

      expect(def.name).toBe("search_stats");
    });
  });

  describe("handleToolCall", () => {
    it("should return formatted stats", async () => {
      const result = await handleToolCall({}, searchStats);

      expect(result.content).toHaveLength(1);
      expect(result.content[0].type).toBe("text");
      expect(result.content[0].text).toContain("# Codebase Index Statistics");
    });

    it("should call getStats and formatStats", async () => {
      const getStatsSpy = vi.spyOn(searchStats, "getStats");
      const formatStatsSpy = vi.spyOn(searchStats, "formatStats");

      await handleToolCall({}, searchStats);

      expect(getStatsSpy).toHaveBeenCalled();
      expect(formatStatsSpy).toHaveBeenCalledWith(expect.any(Object));
    });

    it("should include all stat sections in output", async () => {
      const result = await handleToolCall({}, searchStats);
      const text = result.content[0].text;

      expect(text).toContain("## Overview");
      expect(text).toContain("## File Types");
      expect(text).toContain("## Largest Files");
      expect(text).toContain("## Configuration");
    });
  });
});
