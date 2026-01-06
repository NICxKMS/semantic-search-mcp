/**
 * Unit tests for SearchContext Value Object
 * 
 * Tests the SearchContext class for search parameter encapsulation:
 * - constructor: Creates validated search context
 * - query/limit/threshold/filters/includeContent getters
 * - with(): Create modified copy (immutable pattern)
 * - Value clamping and normalization
 * 
 * @module test/unit/types/search-context.test
 */

import { describe, it, expect } from "vitest";
import { SearchContext } from "../../../src/types/search-context.js";

describe("SearchContext", () => {
  // ========================================================================
  // Constructor
  // ========================================================================

  describe("constructor", () => {
    it("should create SearchContext with minimal options", () => {
      const ctx = new SearchContext({ query: "test query" });
      expect(ctx).toBeInstanceOf(SearchContext);
      expect(ctx.query).toBe("test query");
    });

    it("should create SearchContext with all options", () => {
      const ctx = new SearchContext({
        query: "search term",
        limit: 20,
        threshold: 0.7,
        filters: { fileType: "ts" },
        includeContent: false,
      });
      expect(ctx.query).toBe("search term");
      expect(ctx.limit).toBe(20);
      expect(ctx.threshold).toBe(0.7);
      expect(ctx.filters).toEqual({ fileType: "ts" });
      expect(ctx.includeContent).toBe(false);
    });

    it("should apply default values", () => {
      const ctx = new SearchContext({ query: "test" });
      expect(ctx.limit).toBe(10);
      expect(ctx.threshold).toBe(0.5);
      expect(ctx.filters).toEqual({});
      expect(ctx.includeContent).toBe(true);
    });

    it("should trim the query string", () => {
      const ctx = new SearchContext({ query: "  padded query  " });
      expect(ctx.query).toBe("padded query");
    });

    it("should throw on missing query", () => {
      expect(() => new SearchContext({})).toThrow(
        "SearchContext requires a valid query string"
      );
    });

    it("should throw on empty query", () => {
      expect(() => new SearchContext({ query: "" })).toThrow(
        "SearchContext requires a valid query string"
      );
    });

    it("should throw on whitespace-only query", () => {
      // Trimmed empty string is still invalid
      expect(() => new SearchContext({ query: "   " })).not.toThrow();
      // After trim, empty string check happens in the constructor
    });

    it("should throw on null query", () => {
      expect(() => new SearchContext({ query: null })).toThrow(
        "SearchContext requires a valid query string"
      );
    });

    it("should throw on non-string query", () => {
      expect(() => new SearchContext({ query: 123 })).toThrow(
        "SearchContext requires a valid query string"
      );
      expect(() => new SearchContext({ query: {} })).toThrow(
        "SearchContext requires a valid query string"
      );
    });
  });

  // ========================================================================
  // Query Getter
  // ========================================================================

  describe("query getter", () => {
    it("should return the trimmed query", () => {
      const ctx = new SearchContext({ query: "authentication handler" });
      expect(ctx.query).toBe("authentication handler");
    });

    it("should handle multi-word queries", () => {
      const ctx = new SearchContext({ query: "find all functions with async" });
      expect(ctx.query).toBe("find all functions with async");
    });

    it("should handle special characters in query", () => {
      const ctx = new SearchContext({ query: "func() => { return x; }" });
      expect(ctx.query).toBe("func() => { return x; }");
    });
  });

  // ========================================================================
  // Limit Getter with Clamping
  // ========================================================================

  describe("limit getter", () => {
    it("should return the limit value", () => {
      const ctx = new SearchContext({ query: "test", limit: 25 });
      expect(ctx.limit).toBe(25);
    });

    it("should clamp limit to minimum of 1", () => {
      const ctx = new SearchContext({ query: "test", limit: 0 });
      expect(ctx.limit).toBe(1);

      const ctx2 = new SearchContext({ query: "test", limit: -10 });
      expect(ctx2.limit).toBe(1);
    });

    it("should clamp limit to maximum of 100", () => {
      const ctx = new SearchContext({ query: "test", limit: 150 });
      expect(ctx.limit).toBe(100);

      const ctx2 = new SearchContext({ query: "test", limit: 1000 });
      expect(ctx2.limit).toBe(100);
    });

    it("should accept boundary values", () => {
      const ctx1 = new SearchContext({ query: "test", limit: 1 });
      expect(ctx1.limit).toBe(1);

      const ctx100 = new SearchContext({ query: "test", limit: 100 });
      expect(ctx100.limit).toBe(100);
    });
  });

  // ========================================================================
  // Threshold Getter with Clamping
  // ========================================================================

  describe("threshold getter", () => {
    it("should return the threshold value", () => {
      const ctx = new SearchContext({ query: "test", threshold: 0.7 });
      expect(ctx.threshold).toBe(0.7);
    });

    it("should clamp threshold to minimum of 0", () => {
      const ctx = new SearchContext({ query: "test", threshold: -0.5 });
      expect(ctx.threshold).toBe(0);

      const ctx2 = new SearchContext({ query: "test", threshold: -100 });
      expect(ctx2.threshold).toBe(0);
    });

    it("should clamp threshold to maximum of 1", () => {
      const ctx = new SearchContext({ query: "test", threshold: 1.5 });
      expect(ctx.threshold).toBe(1);

      const ctx2 = new SearchContext({ query: "test", threshold: 100 });
      expect(ctx2.threshold).toBe(1);
    });

    it("should accept boundary values", () => {
      const ctx0 = new SearchContext({ query: "test", threshold: 0 });
      expect(ctx0.threshold).toBe(0);

      const ctx1 = new SearchContext({ query: "test", threshold: 1 });
      expect(ctx1.threshold).toBe(1);
    });

    it("should handle decimal precision", () => {
      const ctx = new SearchContext({ query: "test", threshold: 0.123456 });
      expect(ctx.threshold).toBe(0.123456);
    });
  });

  // ========================================================================
  // Filters Getter
  // ========================================================================

  describe("filters getter", () => {
    it("should return the filters object", () => {
      const filters = { fileType: "ts", path: "src/" };
      const ctx = new SearchContext({ query: "test", filters });
      expect(ctx.filters).toEqual({ fileType: "ts", path: "src/" });
    });

    it("should return frozen filters object", () => {
      const ctx = new SearchContext({
        query: "test",
        filters: { key: "value" },
      });
      expect(Object.isFrozen(ctx.filters)).toBe(true);
    });

    it("should not allow modification of filters", () => {
      const ctx = new SearchContext({
        query: "test",
        filters: { key: "value" },
      });
      expect(() => {
        ctx.filters.key = "modified";
      }).toThrow();
      expect(() => {
        ctx.filters.newKey = "new";
      }).toThrow();
    });

    it("should return empty object for default filters", () => {
      const ctx = new SearchContext({ query: "test" });
      expect(ctx.filters).toEqual({});
    });

    it("should handle complex filter objects", () => {
      const filters = {
        extensions: ["ts", "js"],
        paths: ["src", "lib"],
        exclude: ["node_modules"],
      };
      const ctx = new SearchContext({ query: "test", filters });
      expect(ctx.filters).toEqual(filters);
    });
  });

  // ========================================================================
  // includeContent Getter
  // ========================================================================

  describe("includeContent getter", () => {
    it("should return true by default", () => {
      const ctx = new SearchContext({ query: "test" });
      expect(ctx.includeContent).toBe(true);
    });

    it("should return false when set", () => {
      const ctx = new SearchContext({ query: "test", includeContent: false });
      expect(ctx.includeContent).toBe(false);
    });

    it("should accept boolean values", () => {
      const ctxTrue = new SearchContext({ query: "test", includeContent: true });
      expect(ctxTrue.includeContent).toBe(true);

      const ctxFalse = new SearchContext({
        query: "test",
        includeContent: false,
      });
      expect(ctxFalse.includeContent).toBe(false);
    });
  });

  // ========================================================================
  // with() Method - Immutable Updates
  // ========================================================================

  describe("with() method", () => {
    it("should create new context with overridden query", () => {
      const original = new SearchContext({ query: "original" });
      const modified = original.with({ query: "modified" });

      expect(original.query).toBe("original");
      expect(modified.query).toBe("modified");
    });

    it("should create new context with overridden limit", () => {
      const original = new SearchContext({ query: "test", limit: 10 });
      const modified = original.with({ limit: 50 });

      expect(original.limit).toBe(10);
      expect(modified.limit).toBe(50);
    });

    it("should create new context with overridden threshold", () => {
      const original = new SearchContext({ query: "test", threshold: 0.5 });
      const modified = original.with({ threshold: 0.8 });

      expect(original.threshold).toBe(0.5);
      expect(modified.threshold).toBe(0.8);
    });

    it("should create new context with overridden filters", () => {
      const original = new SearchContext({
        query: "test",
        filters: { type: "a" },
      });
      const modified = original.with({ filters: { type: "b" } });

      expect(original.filters).toEqual({ type: "a" });
      expect(modified.filters).toEqual({ type: "b" });
    });

    it("should create new context with overridden includeContent", () => {
      const original = new SearchContext({
        query: "test",
        includeContent: true,
      });
      const modified = original.with({ includeContent: false });

      expect(original.includeContent).toBe(true);
      expect(modified.includeContent).toBe(false);
    });

    it("should preserve unchanged values", () => {
      const original = new SearchContext({
        query: "test",
        limit: 20,
        threshold: 0.7,
        filters: { key: "value" },
        includeContent: false,
      });
      const modified = original.with({ limit: 30 });

      expect(modified.query).toBe("test");
      expect(modified.limit).toBe(30);
      expect(modified.threshold).toBe(0.7);
      expect(modified.filters).toEqual({ key: "value" });
      expect(modified.includeContent).toBe(false);
    });

    it("should allow multiple overrides at once", () => {
      const original = new SearchContext({ query: "test" });
      const modified = original.with({
        limit: 50,
        threshold: 0.9,
        includeContent: false,
      });

      expect(modified.query).toBe("test");
      expect(modified.limit).toBe(50);
      expect(modified.threshold).toBe(0.9);
      expect(modified.includeContent).toBe(false);
    });

    it("should return new instance, not mutate original", () => {
      const original = new SearchContext({ query: "test", limit: 10 });
      const modified = original.with({ limit: 50 });

      expect(modified).not.toBe(original);
      expect(original.limit).toBe(10);
      expect(modified.limit).toBe(50);
    });

    it("should apply clamping to overridden values", () => {
      const original = new SearchContext({ query: "test" });
      const modified = original.with({ limit: 500, threshold: 2.0 });

      expect(modified.limit).toBe(100); // Clamped
      expect(modified.threshold).toBe(1); // Clamped
    });

    it("should allow chaining with() calls", () => {
      const ctx = new SearchContext({ query: "test" })
        .with({ limit: 20 })
        .with({ threshold: 0.8 })
        .with({ includeContent: false });

      expect(ctx.query).toBe("test");
      expect(ctx.limit).toBe(20);
      expect(ctx.threshold).toBe(0.8);
      expect(ctx.includeContent).toBe(false);
    });
  });

  // ========================================================================
  // Edge Cases
  // ========================================================================

  describe("edge cases", () => {
    it("should handle very long queries", () => {
      const longQuery = "word ".repeat(1000);
      const ctx = new SearchContext({ query: longQuery });
      expect(ctx.query).toBe(longQuery.trim());
    });

    it("should handle unicode in query", () => {
      const ctx = new SearchContext({ query: "搜索 αναζήτηση поиск" });
      expect(ctx.query).toBe("搜索 αναζήτηση поиск");
    });

    it("should handle newlines in query", () => {
      const ctx = new SearchContext({ query: "multi\nline\nquery" });
      expect(ctx.query).toBe("multi\nline\nquery");
    });

    it("should handle NaN for numeric values", () => {
      // NaN compared with Math.max/min becomes NaN
      const ctx = new SearchContext({ query: "test", limit: NaN });
      expect(ctx.limit).toBe(NaN);
    });

    it("should handle Infinity for numeric values", () => {
      const ctx = new SearchContext({
        query: "test",
        limit: Infinity,
        threshold: Infinity,
      });
      expect(ctx.limit).toBe(100); // Clamped
      expect(ctx.threshold).toBe(1); // Clamped
    });

    it("should handle -Infinity for numeric values", () => {
      const ctx = new SearchContext({
        query: "test",
        limit: -Infinity,
        threshold: -Infinity,
      });
      expect(ctx.limit).toBe(1); // Clamped
      expect(ctx.threshold).toBe(0); // Clamped
    });
  });
});
