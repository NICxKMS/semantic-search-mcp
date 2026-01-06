/**
 * Unit tests for Result Fuser Module
 * 
 * Tests the ResultFuser class which handles:
 * - computeSymbolBoost(): Symbol matching boost calculation
 * - fuse(): Fusion of semantic and BM25 results
 * - deduplicate(): Removal of overlapping chunks
 * - rerank(): Cross-encoder reranking
 * 
 * @module test/unit/search/result-fuser.test
 */

import { describe, it, expect, vi, beforeEach } from "vitest";

// Mock logger
vi.mock("../../../src/utils/logger.js", () => ({
  searchLog: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  },
}));

// Mock constants
vi.mock("../../../src/core/constants.js", () => ({
  SYMBOL_MATCH_BOOST: 0.02,
}));

// Mock cross-encoder
vi.mock("../../../src/search/cross-encoder.js", () => ({
  rerankResults: vi.fn().mockResolvedValue([
    { file: "test.js", score: 0.9, crossEncoderScore: 0.95 },
  ]),
  isCrossEncoderReady: vi.fn(() => true),
}));

// Mock BM25 weightedScoreFusion
vi.mock("../../../src/search/bm25.js", () => ({
  weightedScoreFusion: vi.fn((semantic, bm25, alpha) => {
    const scores = new Map();
    
    for (const { index, score } of semantic) {
      scores.set(index, { semantic: score, bm25: 0 });
    }
    
    const maxBM25 = Math.max(...bm25.map(r => r.score), 0.001);
    for (const { index, score } of bm25) {
      if (!scores.has(index)) {
        scores.set(index, { semantic: 0, bm25: 0 });
      }
      scores.get(index).bm25 = score / maxBM25;
    }
    
    return Array.from(scores.entries())
      .map(([index, { semantic, bm25 }]) => ({
        index,
        score: alpha * semantic + (1 - alpha) * bm25,
      }))
      .sort((a, b) => b.score - a.score);
  }),
}));

// Import after mocking
import { ResultFuser } from "../../../src/search/result-fuser.js";
import { rerankResults, isCrossEncoderReady } from "../../../src/search/cross-encoder.js";

// Use sequential to prevent state leakage from concurrent test execution
describe.sequential("result-fuser", () => {
  let fuser;

  beforeEach(() => {
    vi.clearAllMocks();
    fuser = new ResultFuser({ useCrossEncoder: false });
  });

  // ============ Constructor Tests ============

  describe("constructor", () => {
    it("should initialize with default options", () => {
      const defaultFuser = new ResultFuser();
      expect(defaultFuser).toBeInstanceOf(ResultFuser);
    });

    it("should accept useCrossEncoder option", () => {
      const ceFuser = new ResultFuser({ useCrossEncoder: true });
      expect(ceFuser).toBeInstanceOf(ResultFuser);
    });
  });

  // ============ computeSymbolBoost Tests ============

  describe("computeSymbolBoost", () => {
    it("should return boost when symbol matches query term", () => {
      const result = fuser.computeSymbolBoost(
        ["get", "user", "by", "id"],
        ["user"]
      );

      expect(result.hasSymbolMatch).toBe(true);
      expect(result.symbolBoost).toBe(0.02);
    });

    it("should return no boost when no match", () => {
      const result = fuser.computeSymbolBoost(
        ["get", "user"],
        ["auth", "login"]
      );

      expect(result.hasSymbolMatch).toBe(false);
      expect(result.symbolBoost).toBe(0);
    });

    it("should handle partial matches (symbol includes term)", () => {
      const result = fuser.computeSymbolBoost(
        ["authentication"],
        ["auth"]
      );

      expect(result.hasSymbolMatch).toBe(true);
    });

    it("should handle partial matches (term includes symbol)", () => {
      const result = fuser.computeSymbolBoost(
        ["auth"],
        ["authentication"]
      );

      expect(result.hasSymbolMatch).toBe(true);
    });

    it("should return no boost for empty symbols", () => {
      const result = fuser.computeSymbolBoost([], ["user"]);

      expect(result.hasSymbolMatch).toBe(false);
      expect(result.symbolBoost).toBe(0);
    });

    it("should return no boost for empty query terms", () => {
      const result = fuser.computeSymbolBoost(["user"], []);

      expect(result.hasSymbolMatch).toBe(false);
      expect(result.symbolBoost).toBe(0);
    });

    it("should return no boost for null/undefined inputs", () => {
      expect(fuser.computeSymbolBoost(null, ["user"]).hasSymbolMatch).toBe(false);
      expect(fuser.computeSymbolBoost(["user"], null).hasSymbolMatch).toBe(false);
    });

    it("should stop at first match (performance)", () => {
      const result = fuser.computeSymbolBoost(
        ["a", "b", "c", "user", "d"],
        ["user", "other"]
      );

      // Should find match and return early
      expect(result.hasSymbolMatch).toBe(true);
      expect(result.symbolBoost).toBe(0.02); // Single boost, not cumulative
    });
  });

  // ============ fuse Tests ============

  describe("fuse", () => {
    const mockVectorStore = [
      {
        file: "/test/file1.js",
        content: "function getUserById(id) { return users[id]; }",
        startLine: 1,
        endLine: 10,
        symbols: ["get", "user", "by", "id"],
      },
      {
        file: "/test/file2.js",
        content: "class AuthService { login() {} }",
        startLine: 1,
        endLine: 20,
        symbols: ["auth", "service"],
      },
      {
        file: "/test/file3.js",
        content: "const API_KEY = 'secret'",
        startLine: 1,
        endLine: 5,
        symbols: ["api", "key"],
      },
    ];

    it("should fuse semantic and BM25 results", () => {
      const semanticResults = [
        { index: 0, score: 0.9, semanticScore: 0.9 },
        { index: 1, score: 0.7, semanticScore: 0.7 },
      ];
      const bm25Filtered = [
        { index: 0, score: 5.0, bm25Score: 5.0 },
        { index: 2, score: 3.0, bm25Score: 3.0 },
      ];
      const bm25Results = [{ score: 5.0 }, { score: 3.0 }];
      const adjustments = {
        semanticWeight: 0.6,
        exactMatchBoost: 1.5,
      };
      const context = {
        query: "getUserById",
        queryTerms: ["get", "user"],
        vectorStore: mockVectorStore,
        maxResults: 10,
        intentResult: { intent: "mixed" },
      };

      const results = fuser.fuse(
        semanticResults,
        bm25Filtered,
        bm25Results,
        adjustments,
        context
      );

      expect(results.length).toBeGreaterThan(0);
      expect(results[0]).toHaveProperty("score");
      expect(results[0]).toHaveProperty("rrfScore");
      expect(results[0]).toHaveProperty("_explanation");
    });

    it("should boost exact phrase matches", () => {
      const semanticResults = [{ index: 0, score: 0.5, semanticScore: 0.5 }];
      const bm25Filtered = [{ index: 0, score: 1.0, bm25Score: 1.0 }];
      const bm25Results = [{ score: 1.0 }];
      const adjustments = { semanticWeight: 0.5, exactMatchBoost: 2.0 };
      
      // Query that exactly matches content
      const context = {
        query: "getUserById",
        queryTerms: ["get", "user"],
        vectorStore: mockVectorStore,
        maxResults: 10,
        intentResult: { intent: "exact_name" },
      };

      const results = fuser.fuse(
        semanticResults,
        bm25Filtered,
        bm25Results,
        adjustments,
        context
      );

      expect(results[0]._explanation.hasExactMatch).toBe(true);
    });

    it("should boost symbol matches", () => {
      const semanticResults = [{ index: 0, score: 0.5, semanticScore: 0.5 }];
      const bm25Filtered = [{ index: 0, score: 1.0, bm25Score: 1.0 }];
      const bm25Results = [{ score: 1.0 }];
      const adjustments = { semanticWeight: 0.5, exactMatchBoost: 1.0 };
      
      const context = {
        query: "user",
        queryTerms: ["user"],
        vectorStore: mockVectorStore,
        maxResults: 10,
        intentResult: { intent: "mixed" },
      };

      const results = fuser.fuse(
        semanticResults,
        bm25Filtered,
        bm25Results,
        adjustments,
        context
      );

      expect(results[0]._explanation.hasSymbolMatch).toBe(true);
    });

    it("should include semantic and BM25 ranks in explanation", () => {
      const semanticResults = [
        { index: 0, score: 0.9, semanticScore: 0.9 },
        { index: 1, score: 0.7, semanticScore: 0.7 },
      ];
      const bm25Filtered = [
        { index: 1, score: 5.0, bm25Score: 5.0 },
        { index: 0, score: 3.0, bm25Score: 3.0 },
      ];
      const bm25Results = [{ score: 5.0 }];
      const adjustments = { semanticWeight: 0.5, exactMatchBoost: 1.0 };
      const context = {
        query: "test",
        queryTerms: ["test"],
        vectorStore: mockVectorStore,
        maxResults: 10,
        intentResult: { intent: "mixed" },
      };

      const results = fuser.fuse(
        semanticResults,
        bm25Filtered,
        bm25Results,
        adjustments,
        context
      );

      const doc0 = results.find(r => r.file.includes("file1"));
      expect(doc0._explanation.semanticRank).toBe(1);
      expect(doc0._explanation.bm25Rank).toBe(2);
    });

    it("should sort results by score descending", () => {
      const semanticResults = [
        { index: 0, score: 0.5, semanticScore: 0.5 },
        { index: 1, score: 0.9, semanticScore: 0.9 },
      ];
      const bm25Filtered = [];
      const bm25Results = [];
      const adjustments = { semanticWeight: 0.6, exactMatchBoost: 1.0 };
      const context = {
        query: "test",
        queryTerms: [],
        vectorStore: mockVectorStore,
        maxResults: 10,
        intentResult: { intent: "mixed" },
      };

      const results = fuser.fuse(
        semanticResults,
        bm25Filtered,
        bm25Results,
        adjustments,
        context
      );

      for (let i = 1; i < results.length; i++) {
        expect(results[i - 1].score).toBeGreaterThanOrEqual(results[i].score);
      }
    });

    it("should include match reasons in explanation", () => {
      const semanticResults = [{ index: 0, score: 0.9, semanticScore: 0.9 }];
      const bm25Filtered = [{ index: 0, score: 5.0, bm25Score: 5.0 }];
      const bm25Results = [{ score: 5.0 }];
      const adjustments = { semanticWeight: 0.5, exactMatchBoost: 1.5 };
      
      const context = {
        query: "getUserById",
        queryTerms: ["user"],
        vectorStore: mockVectorStore,
        maxResults: 10,
        intentResult: { intent: "exact_name" },
      };

      const results = fuser.fuse(
        semanticResults,
        bm25Filtered,
        bm25Results,
        adjustments,
        context
      );

      expect(results[0]._explanation.matchReasons).toBeInstanceOf(Array);
    });
  });

  // ============ deduplicate Tests ============

  describe("deduplicate", () => {
    it("should remove overlapping chunks from same file", () => {
      const chunks = [
        { file: "/test/a.js", startLine: 1, endLine: 10, score: 0.9 },
        { file: "/test/a.js", startLine: 5, endLine: 15, score: 0.8 }, // Overlaps
        { file: "/test/b.js", startLine: 1, endLine: 10, score: 0.7 },
      ];

      const deduped = fuser.deduplicate(chunks, 10);

      expect(deduped).toHaveLength(2);
      expect(deduped[0].startLine).toBe(1);
      expect(deduped[1].file).toContain("b.js");
    });

    it("should keep non-overlapping chunks from same file", () => {
      const chunks = [
        { file: "/test/a.js", startLine: 1, endLine: 10, score: 0.9 },
        { file: "/test/a.js", startLine: 20, endLine: 30, score: 0.8 },
        { file: "/test/a.js", startLine: 40, endLine: 50, score: 0.7 },
      ];

      const deduped = fuser.deduplicate(chunks, 10);

      expect(deduped).toHaveLength(3);
    });

    it("should respect maxResults limit", () => {
      const chunks = [
        { file: "/test/a.js", startLine: 1, endLine: 10, score: 0.9 },
        { file: "/test/b.js", startLine: 1, endLine: 10, score: 0.8 },
        { file: "/test/c.js", startLine: 1, endLine: 10, score: 0.7 },
        { file: "/test/d.js", startLine: 1, endLine: 10, score: 0.6 },
      ];

      const deduped = fuser.deduplicate(chunks, 2);

      expect(deduped).toHaveLength(2);
    });

    it("should prefer higher-scored chunks (input assumed sorted)", () => {
      const chunks = [
        { file: "/test/a.js", startLine: 5, endLine: 15, score: 0.9 },
        { file: "/test/a.js", startLine: 1, endLine: 10, score: 0.8 }, // Overlaps
      ];

      const deduped = fuser.deduplicate(chunks, 10);

      expect(deduped).toHaveLength(1);
      expect(deduped[0].score).toBe(0.9);
    });

    it("should handle empty input", () => {
      const deduped = fuser.deduplicate([], 10);
      expect(deduped).toHaveLength(0);
    });

    it("should handle adjacent non-overlapping ranges", () => {
      const chunks = [
        { file: "/test/a.js", startLine: 1, endLine: 10, score: 0.9 },
        { file: "/test/a.js", startLine: 11, endLine: 20, score: 0.8 }, // Adjacent, not overlapping
      ];

      const deduped = fuser.deduplicate(chunks, 10);

      expect(deduped).toHaveLength(2);
    });

    it("should detect exact same range as overlap", () => {
      const chunks = [
        { file: "/test/a.js", startLine: 5, endLine: 15, score: 0.9 },
        { file: "/test/a.js", startLine: 5, endLine: 15, score: 0.8 }, // Same range
      ];

      const deduped = fuser.deduplicate(chunks, 10);

      expect(deduped).toHaveLength(1);
    });
  });

  // ============ rerank Tests ============

  describe("rerank", () => {
    it("should return original results when cross-encoder disabled", async () => {
      const results = [
        { file: "a.js", score: 0.9 },
        { file: "b.js", score: 0.8 },
      ];

      const { results: reranked, usedCrossEncoder } = await fuser.rerank("query", results, 10);

      expect(usedCrossEncoder).toBe(false);
      expect(reranked).toEqual(results);
    });

    it("should call cross-encoder when enabled and multiple results", async () => {
      const ceFuser = new ResultFuser({ useCrossEncoder: true });
      const results = [
        { file: "a.js", score: 0.9 },
        { file: "b.js", score: 0.8 },
      ];

      await ceFuser.rerank("query", results, 10);

      expect(rerankResults).toHaveBeenCalledWith("query", results, 10);
    });

    it("should skip cross-encoder for single result", async () => {
      const ceFuser = new ResultFuser({ useCrossEncoder: true });
      const results = [{ file: "a.js", score: 0.9 }];

      const { usedCrossEncoder } = await ceFuser.rerank("query", results, 10);

      expect(usedCrossEncoder).toBe(false);
      expect(rerankResults).not.toHaveBeenCalled();
    });

    it("should return timing information", async () => {
      const results = [{ file: "a.js", score: 0.9 }];

      const { rerankTimeMs } = await fuser.rerank("query", results, 10);

      expect(typeof rerankTimeMs).toBe("number");
      expect(rerankTimeMs).toBeGreaterThanOrEqual(0);
    });

    it("should fallback on cross-encoder error", async () => {
      const ceFuser = new ResultFuser({ useCrossEncoder: true });
      const results = [
        { file: "a.js", score: 0.9 },
        { file: "b.js", score: 0.8 },
      ];

      rerankResults.mockRejectedValueOnce(new Error("CE failed"));

      const { results: reranked, usedCrossEncoder } = await ceFuser.rerank("query", results, 10);

      expect(usedCrossEncoder).toBe(false);
      expect(reranked).toEqual(results);
    });
  });

  // ============ isCrossEncoderReady Tests ============

  describe("isCrossEncoderReady", () => {
    it("should delegate to cross-encoder module", () => {
      const result = fuser.isCrossEncoderReady();

      expect(isCrossEncoderReady).toHaveBeenCalled();
      expect(result).toBe(true);
    });
  });
});
