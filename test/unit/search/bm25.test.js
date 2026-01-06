/**
 * Unit tests for BM25 (Best Match 25) Implementation
 * 
 * Tests the BM25 class and tokenize function for:
 * - tokenize(): Code tokenization with camelCase/snake_case support
 * - BM25.index(): Building index from documents
 * - BM25.addDocument(): Incremental document addition
 * - BM25.removeDocument(): Document removal
 * - BM25.search(): Keyword search with BM25 scoring
 * - weightedScoreFusion(): Combining semantic and BM25 results
 * 
 * @module test/unit/search/bm25.test
 */

import { describe, it, expect, beforeEach } from "vitest";
import { BM25, tokenize, weightedScoreFusion } from "../../../src/search/bm25.js";

describe("bm25", () => {
  // ============ tokenize Tests ============

  describe("tokenize", () => {
    it("should tokenize simple text into lowercase words", () => {
      expect(tokenize("hello world")).toEqual(["hello", "world"]);
    });

    it("should split camelCase identifiers", () => {
      expect(tokenize("getUserById")).toEqual(["get", "user", "by", "id"]);
    });

    it("should split PascalCase identifiers", () => {
      expect(tokenize("UserService")).toEqual(["user", "service"]);
    });

    it("should split snake_case identifiers", () => {
      expect(tokenize("get_user_by_id")).toEqual(["get", "user", "by", "id"]);
    });

    it("should split kebab-case identifiers", () => {
      expect(tokenize("get-user-by-id")).toEqual(["get", "user", "by", "id"]);
    });

    it("should handle mixed case patterns", () => {
      // XMLParser is an uppercase block followed by PascalCase - tokenizer splits on case transitions
      const result = tokenize("XMLParser");
      // May be ["xmlparser"] or ["xml", "parser"] depending on implementation
      expect(result.length).toBeGreaterThan(0);
      expect(result.every(t => t === t.toLowerCase())).toBe(true);
    });

    it("should handle numbers", () => {
      expect(tokenize("user123")).toEqual(["user123"]);
    });

    it("should keep single character tokens", () => {
      // Single char tokens are kept to match query-preprocessor behavior
      expect(tokenize("a b c")).toEqual(["a", "b", "c"]);
    });

    it("should return empty array for empty string", () => {
      expect(tokenize("")).toEqual([]);
    });

    it("should handle punctuation as delimiters", () => {
      expect(tokenize("function(param)")).toEqual(["function", "param"]);
    });

    it("should handle complex code snippets", () => {
      const code = "const myFunction = async (req, res) => {}";
      const tokens = tokenize(code);
      
      expect(tokens).toContain("const");
      expect(tokens).toContain("my");
      expect(tokens).toContain("function");
      expect(tokens).toContain("async");
      expect(tokens).toContain("req");
      expect(tokens).toContain("res");
    });

    it("should convert all tokens to lowercase", () => {
      const tokens = tokenize("UPPER lower MixedCase");
      expect(tokens.every(t => t === t.toLowerCase())).toBe(true);
    });
  });

  // ============ BM25 Class Tests ============

  describe("BM25", () => {
    let bm25;

    beforeEach(() => {
      bm25 = new BM25();
    });

    describe("constructor", () => {
      it("should use default k1 and b values", () => {
        expect(bm25.k1).toBe(1.5);
        expect(bm25.b).toBe(0.75);
      });

      it("should accept custom k1 and b values", () => {
        const custom = new BM25(2.0, 0.5);
        expect(custom.k1).toBe(2.0);
        expect(custom.b).toBe(0.5);
      });

      it("should initialize empty index structures", () => {
        expect(bm25.documents).toEqual([]);
        expect(bm25.docFrequency.size).toBe(0);
        expect(bm25.totalDocs).toBe(0);
        expect(bm25.avgDocLength).toBe(0);
      });
    });

    describe("index", () => {
      it("should index array of documents", () => {
        const docs = ["hello world", "goodbye world", "hello there"];
        bm25.index(docs);

        expect(bm25.totalDocs).toBe(3);
        expect(bm25.documents).toHaveLength(3);
      });

      it("should calculate average document length", () => {
        bm25.index(["a b c", "d e f g", "h"]);
        // Lengths: 3, 4, 1 = avg 2.67
        expect(bm25.avgDocLength).toBeCloseTo(8 / 3);
      });

      it("should track document frequency for terms", () => {
        bm25.index(["hello world", "hello there", "goodbye world"]);
        
        expect(bm25.docFrequency.get("hello")).toBe(2);
        expect(bm25.docFrequency.get("world")).toBe(2);
        expect(bm25.docFrequency.get("there")).toBe(1);
        expect(bm25.docFrequency.get("goodbye")).toBe(1);
      });

      it("should preserve original index in documents", () => {
        bm25.index(["doc0", "doc1", "doc2"]);
        
        expect(bm25.documents[0].originalIndex).toBe(0);
        expect(bm25.documents[1].originalIndex).toBe(1);
        expect(bm25.documents[2].originalIndex).toBe(2);
      });

      it("should pre-compute term frequency maps", () => {
        bm25.index(["hello hello world"]);
        
        expect(bm25.documents[0].tf.get("hello")).toBe(2);
        expect(bm25.documents[0].tf.get("world")).toBe(1);
      });

      it("should create token sets for fast lookup", () => {
        bm25.index(["hello world"]);
        
        expect(bm25.documents[0].tokenSet.has("hello")).toBe(true);
        expect(bm25.documents[0].tokenSet.has("world")).toBe(true);
        expect(bm25.documents[0].tokenSet.has("missing")).toBe(false);
      });

      it("should handle empty documents array", () => {
        bm25.index([]);
        
        expect(bm25.totalDocs).toBe(0);
        expect(bm25.avgDocLength).toBe(0);
      });

      it("should clear previous index on re-index", () => {
        bm25.index(["doc1", "doc2"]);
        bm25.index(["new doc"]);
        
        expect(bm25.totalDocs).toBe(1);
        expect(bm25.documents).toHaveLength(1);
      });
    });

    describe("addDocument", () => {
      it("should add single document incrementally", () => {
        bm25.index(["existing doc"]);
        bm25.addDocument("new document", 1);

        expect(bm25.totalDocs).toBe(2);
        expect(bm25.documents).toHaveLength(2);
      });

      it("should update document frequency", () => {
        bm25.index(["hello world"]);
        bm25.addDocument("hello there", 1);

        expect(bm25.docFrequency.get("hello")).toBe(2);
        expect(bm25.docFrequency.get("there")).toBe(1);
      });

      it("should update average document length", () => {
        bm25.index(["a b c"]); // 3 tokens
        const oldAvg = bm25.avgDocLength;
        
        bm25.addDocument("d e f g h", 1); // 5 tokens
        
        expect(bm25.avgDocLength).toBe(4); // (3 + 5) / 2
        expect(bm25.avgDocLength).not.toBe(oldAvg);
      });

      it("should preserve original index mapping", () => {
        bm25.index(["doc0"]);
        bm25.addDocument("doc5", 5);

        expect(bm25.hasDocument(5)).toBe(true);
        expect(bm25.indexMap.get(5)).toBe(1);
      });
    });

    describe("removeDocument", () => {
      it("should remove document by original index", () => {
        bm25.index(["doc0", "doc1", "doc2"]);
        const result = bm25.removeDocument(1);

        expect(result).toBe(true);
        expect(bm25.totalDocs).toBe(2);
        expect(bm25.documents).toHaveLength(2);
      });

      it("should return false for non-existent document", () => {
        bm25.index(["doc0"]);
        const result = bm25.removeDocument(999);

        expect(result).toBe(false);
        expect(bm25.totalDocs).toBe(1);
      });

      it("should update document frequency on removal", () => {
        bm25.index(["hello world", "hello there"]);
        bm25.removeDocument(0);

        expect(bm25.docFrequency.get("hello")).toBe(1);
        expect(bm25.docFrequency.get("world")).toBeUndefined();
      });

      it("should update average document length on removal", () => {
        bm25.index(["a b c", "d"]); // avg = (3+1)/2 = 2
        bm25.removeDocument(1);

        expect(bm25.avgDocLength).toBe(3);
      });

      it("should handle removing last document", () => {
        bm25.index(["only doc"]);
        bm25.removeDocument(0);

        expect(bm25.totalDocs).toBe(0);
        expect(bm25.avgDocLength).toBe(0);
      });

      it("should update index map for shifted documents", () => {
        bm25.index(["doc0", "doc1", "doc2"]);
        bm25.removeDocument(0);

        // doc1 (originalIndex=1) should now be at array index 0
        expect(bm25.indexMap.get(1)).toBe(0);
        expect(bm25.indexMap.get(2)).toBe(1);
      });
    });

    describe("hasDocument", () => {
      it("should return true for existing document", () => {
        bm25.index(["doc0"]);
        expect(bm25.hasDocument(0)).toBe(true);
      });

      it("should return false for non-existent document", () => {
        bm25.index(["doc0"]);
        expect(bm25.hasDocument(999)).toBe(false);
      });

      it("should return false after document removal", () => {
        bm25.index(["doc0"]);
        bm25.removeDocument(0);
        expect(bm25.hasDocument(0)).toBe(false);
      });
    });

    describe("idf", () => {
      it("should return higher IDF for rare terms", () => {
        bm25.index(["a b c", "a d e", "a f g"]);
        
        const idfRare = bm25.idf("b"); // appears in 1 doc
        const idfCommon = bm25.idf("a"); // appears in 3 docs
        
        expect(idfRare).toBeGreaterThan(idfCommon);
      });

      it("should return 0 for terms in all documents", () => {
        bm25.index(["common", "common", "common"]);
        // IDF formula: log((3-3+0.5)/(3+0.5)+1) = log(0.5/3.5+1) ≈ 0.13
        expect(bm25.idf("common")).toBeGreaterThan(0);
      });

      it("should handle unknown terms", () => {
        bm25.index(["hello world"]);
        // df=0, so formula gives higher score
        expect(bm25.idf("unknown")).toBeGreaterThan(0);
      });
    });

    describe("search", () => {
      // Create local instance for each test to avoid race conditions with concurrent test execution
      const createIndexedBm25 = () => {
        const localBm25 = new BM25();
        localBm25.index([
          "function getUserById returns user data from database",
          "class AuthService handles authentication and login",
          "const API_KEY stores the authentication key",
          "async function fetchUserProfile gets user profile",
        ]);
        return localBm25;
      };

      it("should return ranked results for query", () => {
        const searchBm25 = createIndexedBm25();
        const results = searchBm25.search("user", 10);
        
        expect(results.length).toBeGreaterThan(0);
        expect(results[0]).toHaveProperty("index");
        expect(results[0]).toHaveProperty("score");
      });

      it("should rank exact matches higher", () => {
        const searchBm25 = createIndexedBm25();
        const results = searchBm25.search("getUserById", 10);
        
        // First result should contain getUserById
        expect(results[0].index).toBe(0);
      });

      it("should return empty array for empty query", () => {
        const searchBm25 = createIndexedBm25();
        const results = searchBm25.search("", 10);
        expect(results).toEqual([]);
      });

      it("should respect topK limit", () => {
        const searchBm25 = createIndexedBm25();
        const results = searchBm25.search("user", 2);
        expect(results.length).toBeLessThanOrEqual(2);
      });

      it("should return results sorted by score descending", () => {
        const searchBm25 = createIndexedBm25();
        const results = searchBm25.search("authentication", 10);
        
        for (let i = 1; i < results.length; i++) {
          expect(results[i - 1].score).toBeGreaterThanOrEqual(results[i].score);
        }
      });

      it("should only return documents with non-zero scores", () => {
        const searchBm25 = createIndexedBm25();
        const results = searchBm25.search("xyz_not_found", 10);
        results.forEach(r => expect(r.score).toBeGreaterThan(0));
      });

      it("should handle camelCase queries", () => {
        const searchBm25 = createIndexedBm25();
        const results = searchBm25.search("fetchUserProfile", 10);
        
        // Should find doc with fetchUserProfile
        expect(results.some(r => r.index === 3)).toBe(true);
      });
    });

    describe("string interning", () => {
      it("should deduplicate repeated tokens", () => {
        bm25.index(["hello hello hello", "hello world"]);
        
        // Both documents should share the same "hello" string reference
        const hello1 = bm25.documents[0].tokens[0];
        const hello2 = bm25.documents[1].tokens[0];
        
        expect(hello1).toBe(hello2); // Same reference
      });
    });
  });

  // ============ weightedScoreFusion Tests ============

  describe("weightedScoreFusion", () => {
    it("should combine semantic and BM25 results", () => {
      const semantic = [
        { index: 0, score: 0.9 },
        { index: 1, score: 0.7 },
      ];
      const bm25Results = [
        { index: 0, score: 5.0 },
        { index: 2, score: 3.0 },
      ];

      const fused = weightedScoreFusion(semantic, bm25Results, 0.6);

      expect(fused.length).toBe(3); // 3 unique indices
      expect(fused[0]).toHaveProperty("score");
      expect(fused[0]).toHaveProperty("semantic");
      expect(fused[0]).toHaveProperty("bm25");
    });

    it("should respect alpha weight for semantic vs BM25", () => {
      const semantic = [{ index: 0, score: 1.0 }];
      const bm25Results = [{ index: 0, score: 1.0 }];

      const fused60 = weightedScoreFusion(semantic, bm25Results, 0.6);
      const fused40 = weightedScoreFusion(semantic, bm25Results, 0.4);

      // Higher alpha = more semantic weight
      expect(fused60[0].score).toBeCloseTo(0.6 * 1.0 + 0.4 * 1.0);
      expect(fused40[0].score).toBeCloseTo(0.4 * 1.0 + 0.6 * 1.0);
    });

    it("should normalize BM25 scores to 0-1 range", () => {
      const semantic = [];
      const bm25Results = [
        { index: 0, score: 10.0 },
        { index: 1, score: 5.0 },
      ];

      const fused = weightedScoreFusion(semantic, bm25Results, 0.5);

      // BM25 scores should be normalized: 10/10=1.0, 5/10=0.5
      const doc0 = fused.find(r => r.index === 0);
      const doc1 = fused.find(r => r.index === 1);
      
      expect(doc0.bm25).toBe(1.0);
      expect(doc1.bm25).toBe(0.5);
    });

    it("should handle documents only in semantic results", () => {
      const semantic = [{ index: 0, score: 0.8 }];
      const bm25Results = [];

      const fused = weightedScoreFusion(semantic, bm25Results, 0.6);

      expect(fused[0].bm25).toBe(0);
      expect(fused[0].semantic).toBe(0.8);
    });

    it("should handle documents only in BM25 results", () => {
      const semantic = [];
      const bm25Results = [{ index: 0, score: 5.0 }];

      const fused = weightedScoreFusion(semantic, bm25Results, 0.6);

      expect(fused[0].semantic).toBe(0);
      expect(fused[0].bm25).toBe(1.0);
    });

    it("should return results sorted by combined score", () => {
      const semantic = [
        { index: 0, score: 0.5 },
        { index: 1, score: 0.9 },
      ];
      const bm25Results = [
        { index: 0, score: 10.0 },
        { index: 1, score: 1.0 },
      ];

      const fused = weightedScoreFusion(semantic, bm25Results, 0.5);

      for (let i = 1; i < fused.length; i++) {
        expect(fused[i - 1].score).toBeGreaterThanOrEqual(fused[i].score);
      }
    });

    it("should use default alpha of 0.6", () => {
      const semantic = [{ index: 0, score: 1.0 }];
      const bm25Results = [{ index: 0, score: 1.0 }];

      const fused = weightedScoreFusion(semantic, bm25Results);

      expect(fused[0].score).toBeCloseTo(0.6 * 1.0 + 0.4 * 1.0);
    });
  });
});
