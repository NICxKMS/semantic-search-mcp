/**
 * Unit tests for Query Preprocessor Module
 * 
 * Tests the query preprocessor which handles:
 * - splitCodeIdentifiers(): Split camelCase/snake_case
 * - expandAbbreviations(): Expand code abbreviations
 * - expandCodeTerms(): Add related code terms
 * - preprocessQuery(): Main preprocessing pipeline
 * - generateQueryVariants(): Create query alternatives
 * - detectQueryIntent(): Detect exact name vs conceptual queries
 * 
 * @module test/unit/search/query-preprocessor.test
 */

import { describe, it, expect } from "vitest";
import {
  splitCodeIdentifiers,
  expandAbbreviations,
  expandCodeTerms,
  preprocessQuery,
  generateQueryVariants,
  detectQueryIntent,
  QueryIntent,
} from "../../../src/search/query-preprocessor.js";

describe("query-preprocessor", () => {
  // ============ splitCodeIdentifiers Tests ============

  describe("splitCodeIdentifiers", () => {
    it("should split camelCase into words", () => {
      expect(splitCodeIdentifiers("getUserById")).toBe("get user by id");
    });

    it("should split PascalCase into words", () => {
      expect(splitCodeIdentifiers("UserService")).toBe("user service");
    });

    it("should split snake_case into words", () => {
      expect(splitCodeIdentifiers("get_user_by_id")).toBe("get user by id");
    });

    it("should split kebab-case into words", () => {
      expect(splitCodeIdentifiers("get-user-by-id")).toBe("get user by id");
    });

    it("should handle XMLParser pattern (acronyms)", () => {
      expect(splitCodeIdentifiers("XMLParser")).toBe("xml parser");
    });

    it("should handle HTTPSConnection pattern", () => {
      expect(splitCodeIdentifiers("HTTPSConnection")).toBe("https connection");
    });

    it("should convert to lowercase", () => {
      expect(splitCodeIdentifiers("UPPER_CASE")).toBe("upper case");
    });

    it("should trim whitespace", () => {
      expect(splitCodeIdentifiers("  hello  ")).toBe("hello");
    });

    it("should handle single word", () => {
      expect(splitCodeIdentifiers("hello")).toBe("hello");
    });

    it("should handle mixed patterns", () => {
      expect(splitCodeIdentifiers("getUser_byId")).toBe("get user by id");
    });

    it("should handle empty string", () => {
      expect(splitCodeIdentifiers("")).toBe("");
    });
  });

  // ============ expandAbbreviations Tests ============

  describe("expandAbbreviations", () => {
    it("should expand common abbreviations", () => {
      expect(expandAbbreviations("req res")).toBe("request response");
    });

    it("should expand ctx to context", () => {
      expect(expandAbbreviations("ctx")).toBe("context");
    });

    it("should expand fn to function", () => {
      expect(expandAbbreviations("fn")).toBe("function");
    });

    it("should expand db to database", () => {
      expect(expandAbbreviations("db")).toBe("database");
    });

    it("should expand err to error", () => {
      expect(expandAbbreviations("err")).toBe("error");
    });

    it("should expand cfg to config", () => {
      expect(expandAbbreviations("cfg")).toBe("config");
    });

    it("should preserve non-abbreviations", () => {
      expect(expandAbbreviations("hello world")).toBe("hello world");
    });

    it("should handle case insensitively", () => {
      expect(expandAbbreviations("REQ")).toBe("request");
    });

    it("should handle multiple abbreviations", () => {
      expect(expandAbbreviations("req res ctx")).toBe("request response context");
    });

    it("should handle mixed abbreviations and words", () => {
      expect(expandAbbreviations("get req data")).toBe("get request data");
    });

    // Test abbreviation expansion behavior (abbreviations are internal constants)
    it("should have expected abbreviations defined via behavior", () => {
      expect(expandAbbreviations("req")).toBe("request");
      expect(expandAbbreviations("res")).toBe("response");
      expect(expandAbbreviations("ctx")).toBe("context");
      expect(expandAbbreviations("fn")).toBe("function");
      expect(expandAbbreviations("db")).toBe("database");
      expect(expandAbbreviations("auth")).toBe("authentication");
    });
  });

  // ============ expandCodeTerms Tests ============

  describe("expandCodeTerms", () => {
    it("should expand code terms with related concepts", () => {
      const result = expandCodeTerms("auth");
      
      expect(result).toContain("auth");
      expect(result).toContain("authentication");
    });

    it("should respect maxExpansions limit", () => {
      const result1 = expandCodeTerms("auth", 1);
      const result2 = expandCodeTerms("auth", 5);
      
      // More expansions allowed = more words
      expect(result2.split(" ").length).toBeGreaterThanOrEqual(result1.split(" ").length);
    });

    it("should expand db term", () => {
      const result = expandCodeTerms("db");
      
      expect(result).toContain("db");
      expect(result).toContain("database");
    });

    it("should expand test term", () => {
      const result = expandCodeTerms("test");
      
      expect(result).toContain("test");
      expect(result).toContain("spec");
    });

    it("should not duplicate terms", () => {
      const result = expandCodeTerms("auth auth");
      const words = result.split(" ");
      const uniqueWords = [...new Set(words)];
      
      expect(words.length).toBe(uniqueWords.length);
    });

    it("should preserve non-expandable terms", () => {
      const result = expandCodeTerms("hello world");
      
      expect(result).toContain("hello");
      expect(result).toContain("world");
    });

    it("should use default maxExpansions of 2", () => {
      const result = expandCodeTerms("auth");
      
      // Should include at most 2 expansions
      expect(result.split(" ").length).toBeLessThanOrEqual(4); // original + up to 2 expansions
    });

    // Test term expansion behavior (term expansions are internal constants)
    it("should have expected term expansions defined via behavior", () => {
      expect(expandCodeTerms("auth")).toContain("authentication");
      expect(expandCodeTerms("db")).toContain("database");
      expect(expandCodeTerms("api")).toContain("api");
      expect(expandCodeTerms("test")).toContain("spec");
      expect(expandCodeTerms("file")).toContain("file");
    });
  });

  // ============ preprocessQuery Tests ============

  describe("preprocessQuery", () => {
    it("should split identifiers", () => {
      const result = preprocessQuery("getUserById");
      
      expect(result).toContain("get");
      expect(result).toContain("user");
    });

    it("should expand abbreviations", () => {
      const result = preprocessQuery("getReqData");
      
      expect(result).toContain("request");
    });

    it("should add E5 prefix for E5 models", () => {
      const result = preprocessQuery("test query", { embeddingModel: "intfloat/e5-small" });
      
      expect(result.startsWith("query:")).toBe(true);
    });

    it("should add prefix for BGE models", () => {
      const result = preprocessQuery("test query", { embeddingModel: "BAAI/bge-small" });
      
      expect(result.startsWith("query:")).toBe(true);
    });

    it("should not add prefix for other models", () => {
      const result = preprocessQuery("test query", { embeddingModel: "all-MiniLM-L6-v2" });
      
      expect(result.startsWith("query:")).toBe(false);
    });

    it("should work without config", () => {
      const result = preprocessQuery("getUserById");
      
      expect(result).toContain("get");
      expect(result).toContain("user");
    });
  });

  // ============ generateQueryVariants Tests ============

  describe("generateQueryVariants", () => {
    it("should always include original query", () => {
      const variants = generateQueryVariants("test");
      
      expect(variants).toContain("test");
    });

    it("should include code-split version", () => {
      const variants = generateQueryVariants("getUserById");
      
      expect(variants.some(v => v.includes("get"))).toBe(true);
    });

    it("should include abbreviated expanded version", () => {
      const variants = generateQueryVariants("getReq");
      
      expect(variants.some(v => v.includes("request"))).toBe(true);
    });

    it("should return unique variants only", () => {
      const variants = generateQueryVariants("test");
      const unique = [...new Set(variants)];
      
      expect(variants.length).toBe(unique.length);
    });

    it("should generate multiple variants for complex queries", () => {
      const variants = generateQueryVariants("getAuthReq");
      
      expect(variants.length).toBeGreaterThan(1);
    });
  });

  // ============ detectQueryIntent Tests ============

  describe("detectQueryIntent", () => {
    describe("exact name intent", () => {
      it("should detect camelCase as exact name", () => {
        const result = detectQueryIntent("getUserById");
        
        expect(result.intent).toBe(QueryIntent.EXACT_NAME);
        expect(result.confidence).toBeGreaterThan(0.9);
      });

      it("should detect PascalCase as exact name", () => {
        const result = detectQueryIntent("UserService");
        
        expect(result.intent).toBe(QueryIntent.EXACT_NAME);
      });

      it("should detect snake_case as exact name", () => {
        const result = detectQueryIntent("get_user_by_id");
        
        expect(result.intent).toBe(QueryIntent.EXACT_NAME);
      });

      it("should detect kebab-case as exact name", () => {
        const result = detectQueryIntent("user-service");
        
        expect(result.intent).toBe(QueryIntent.EXACT_NAME);
      });

      it("should favor BM25 for exact name queries", () => {
        const result = detectQueryIntent("getUserById");
        
        expect(result.adjustments.bm25Weight).toBeGreaterThan(result.adjustments.semanticWeight);
      });

      it("should have high exact match boost for exact name", () => {
        const result = detectQueryIntent("UserController");
        
        expect(result.adjustments.exactMatchBoost).toBeGreaterThanOrEqual(2.0);
      });
    });

    describe("conceptual intent", () => {
      it("should detect natural language as conceptual", () => {
        const result = detectQueryIntent("how to handle authentication");
        
        expect(result.intent).toBe(QueryIntent.CONCEPTUAL);
      });

      it("should detect multi-word phrases as conceptual", () => {
        const result = detectQueryIntent("database connection logic");
        
        expect(result.intent).toBe(QueryIntent.CONCEPTUAL);
      });

      it("should favor semantic for conceptual queries", () => {
        const result = detectQueryIntent("error handling patterns");
        
        expect(result.adjustments.semanticWeight).toBeGreaterThan(result.adjustments.bm25Weight);
      });

      it("should have lower exact match boost for conceptual", () => {
        const result = detectQueryIntent("how does caching work");
        
        expect(result.adjustments.exactMatchBoost).toBeLessThanOrEqual(1.0);
      });
    });

    describe("mixed intent", () => {
      it("should detect short single words as mixed", () => {
        const result = detectQueryIntent("auth");
        
        expect(result.intent).toBe(QueryIntent.MIXED);
      });

      it("should detect queries with code terms as mixed", () => {
        const result = detectQueryIntent("function for login");
        
        expect(result.intent).toBe(QueryIntent.MIXED);
      });

      it("should balance weights for mixed queries", () => {
        const result = detectQueryIntent("login");
        
        expect(result.adjustments.semanticWeight).toBeCloseTo(result.adjustments.bm25Weight, 1);
      });
    });

    describe("edge cases", () => {
      it("should handle empty string", () => {
        const result = detectQueryIntent("");
        
        expect(result).toHaveProperty("intent");
        expect(result).toHaveProperty("adjustments");
      });

      it("should handle whitespace", () => {
        const result = detectQueryIntent("  ");
        
        expect(result).toHaveProperty("intent");
      });

      it("should return adjustments with all required fields", () => {
        const result = detectQueryIntent("any query");
        
        expect(result.adjustments).toHaveProperty("semanticWeight");
        expect(result.adjustments).toHaveProperty("bm25Weight");
        expect(result.adjustments).toHaveProperty("exactMatchBoost");
      });

      it("should return confidence between 0 and 1", () => {
        const queries = ["getUserById", "auth", "how to login"];
        
        for (const query of queries) {
          const result = detectQueryIntent(query);
          expect(result.confidence).toBeGreaterThanOrEqual(0);
          expect(result.confidence).toBeLessThanOrEqual(1);
        }
      });
    });
  });

  // ============ QueryIntent Constants ============

  describe("QueryIntent", () => {
    it("should define EXACT_NAME intent", () => {
      expect(QueryIntent.EXACT_NAME).toBe("exact_name");
    });

    it("should define CONCEPTUAL intent", () => {
      expect(QueryIntent.CONCEPTUAL).toBe("conceptual");
    });

    it("should define MIXED intent", () => {
      expect(QueryIntent.MIXED).toBe("mixed");
    });
  });
});
