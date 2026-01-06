/**
 * Unit tests for SymbolSearch Module
 * 
 * Tests the SymbolSearch class which handles:
 * - buildSymbolIndex(): Build symbol index from vector store
 * - search(): Search for symbols by name pattern
 * - formatResults(): Format search results for display
 * - getToolDefinition(): MCP tool definition
 * - handleToolCall(): MCP tool handler
 * 
 * @module test/unit/search/symbol-search.test
 */

import { describe, it, expect, vi, beforeEach } from "vitest";

// Mock constants
vi.mock("../../../src/core/constants.js", () => ({
  MAX_SYMBOL_QUERY_LENGTH_SEARCH: 200,
  MAX_SYMBOLS_PER_FILE: 200,
  MAX_TOTAL_SYMBOLS: 50000,
  MAX_SYMBOL_CONTENT_LENGTH: 100000,
}));

// Mock query-preprocessor
vi.mock("../../../src/search/query-preprocessor.js", () => ({
  splitCodeIdentifiers: vi.fn((text) => 
    text
      .replace(/([a-z])([A-Z])/g, "$1 $2")
      .replace(/_/g, " ")
      .replace(/-/g, " ")
      .toLowerCase()
      .trim()
  ),
}));

// Mock symbol-patterns
vi.mock("../../../src/search/symbol-patterns.js", () => ({
  getPatternsForExtension: vi.fn((ext) => {
    // Return simple patterns for testing
    return [
      /function\s+(\w+)/g,
      /class\s+(\w+)/g,
      /const\s+(\w+)\s*=/g,
    ];
  }),
}));

// Import after mocking
import { 
  SymbolSearch, 
  getToolDefinition, 
  handleToolCall 
} from "../../../src/search/symbol-search.js";
import { splitCodeIdentifiers } from "../../../src/search/query-preprocessor.js";
import { getPatternsForExtension } from "../../../src/search/symbol-patterns.js";

describe("symbol-search", () => {
  let symbolSearch;
  let mockCache;
  let mockConfig;

  beforeEach(() => {
    vi.clearAllMocks();

    mockCache = {
      getVectorStore: vi.fn().mockReturnValue([
        {
          file: "/project/src/user.js",
          content: `
function getUserById(id) {
  return users[id];
}

function deleteUser(id) {
  delete users[id];
}

class UserService {
  getAll() {}
}
          `,
          startLine: 1,
          endLine: 15,
        },
        {
          file: "/project/src/auth.js",
          content: `
function authenticate(username, password) {
  return true;
}

class AuthController {
  login() {}
}
          `,
          startLine: 1,
          endLine: 10,
        },
        {
          file: "/project/src/utils.py",
          content: `
def calculate_hash(data):
    return hash(data)
          `,
          startLine: 1,
          endLine: 5,
        },
      ]),
    };

    mockConfig = {
      searchDirectory: "/project",
    };

    symbolSearch = new SymbolSearch(mockCache, mockConfig);
  });

  // ============ Constructor Tests ============

  describe("constructor", () => {
    it("should initialize with cache and config", () => {
      expect(symbolSearch.cache).toBe(mockCache);
      expect(symbolSearch.config).toBe(mockConfig);
    });

    it("should initialize symbolIndex as null", () => {
      expect(symbolSearch.symbolIndex).toBeNull();
    });

    it("should initialize lastBuildSize as 0", () => {
      expect(symbolSearch.lastBuildSize).toBe(0);
    });
  });

  // ============ buildSymbolIndex Tests ============

  describe("buildSymbolIndex", () => {
    it("should build index from vector store", () => {
      symbolSearch.buildSymbolIndex();

      expect(symbolSearch.symbolIndex).toBeInstanceOf(Map);
      expect(symbolSearch.symbolIndex.size).toBeGreaterThan(0);
    });

    it("should index function names", () => {
      symbolSearch.buildSymbolIndex();

      expect(symbolSearch.symbolIndex.has("getuserbyid")).toBe(true);
      expect(symbolSearch.symbolIndex.has("deleteuser")).toBe(true);
      expect(symbolSearch.symbolIndex.has("authenticate")).toBe(true);
    });

    it("should index class names", () => {
      symbolSearch.buildSymbolIndex();

      expect(symbolSearch.symbolIndex.has("userservice")).toBe(true);
      expect(symbolSearch.symbolIndex.has("authcontroller")).toBe(true);
    });

    it("should not rebuild if vector store size unchanged", () => {
      symbolSearch.buildSymbolIndex();
      const firstIndex = symbolSearch.symbolIndex;

      symbolSearch.buildSymbolIndex();

      expect(symbolSearch.symbolIndex).toBe(firstIndex);
    });

    it("should rebuild when vector store size changes", () => {
      // Use a fresh instance to avoid race conditions
      const localCache = {
        getVectorStore: vi.fn().mockReturnValue([
          { file: "/project/test.js", content: "function test() {}", startLine: 1, endLine: 5 }
        ]),
      };
      const search = new SymbolSearch(localCache, mockConfig);
      
      search.buildSymbolIndex();

      // Simulate store change
      search.lastBuildSize = 0;

      search.buildSymbolIndex();

      // Index should be rebuilt
      expect(localCache.getVectorStore).toHaveBeenCalledTimes(2);
    });

    it("should skip very large content chunks", () => {
      const localCache = {
        getVectorStore: vi.fn().mockReturnValue([
          {
            file: "/project/large.js",
            content: "x".repeat(200000), // Exceeds MAX_SYMBOL_CONTENT_LENGTH
            startLine: 1,
            endLine: 1000,
          },
        ]),
      };
      const search = new SymbolSearch(localCache, mockConfig);
      search.buildSymbolIndex();

      expect(search.symbolIndex.size).toBe(0);
    });

    it("should store location information for each symbol", () => {
      symbolSearch.buildSymbolIndex();

      const locations = symbolSearch.symbolIndex.get("getuserbyid");

      expect(locations).toBeInstanceOf(Array);
      expect(locations[0]).toHaveProperty("name");
      expect(locations[0]).toHaveProperty("file");
      expect(locations[0]).toHaveProperty("startLine");
      expect(locations[0]).toHaveProperty("endLine");
      expect(locations[0]).toHaveProperty("content");
      expect(locations[0]).toHaveProperty("chunkIndex");
    });

    it("should avoid duplicate locations in same file", () => {
      const localCache = {
        getVectorStore: vi.fn().mockReturnValue([
          {
            file: "/project/test.js",
            content: "function test() {}",
            startLine: 1,
            endLine: 5,
          },
          {
            file: "/project/test.js",
            content: "function test() {}", // Same content, same location
            startLine: 1,
            endLine: 5,
          },
        ]),
      };
      const search = new SymbolSearch(localCache, mockConfig);
      search.buildSymbolIndex();

      const locations = search.symbolIndex.get("test");
      expect(locations.length).toBe(1);
    });
  });

  // ============ search Tests ============

  describe("search", () => {
    // Helper to create a fresh indexed SymbolSearch to avoid race conditions
    const createIndexedSymbolSearch = () => {
      const localCache = {
        getVectorStore: vi.fn().mockReturnValue([
          {
            file: "/project/src/user.js",
            content: `
function getUserById(id) {
  return users[id];
}

function deleteUser(id) {
  delete users[id];
}

class UserService {
  getAll() {}
}
            `,
            startLine: 1,
            endLine: 15,
          },
          {
            file: "/project/src/auth.js",
            content: `
function authenticate(username, password) {
  return true;
}

class AuthController {
  login() {}
}
            `,
            startLine: 1,
            endLine: 10,
          },
          {
            file: "/project/src/utils.py",
            content: `
def calculate_hash(data):
    return hash(data)
            `,
            startLine: 1,
            endLine: 5,
          },
        ]),
      };
      const localConfig = { searchDirectory: "/project" };
      const search = new SymbolSearch(localCache, localConfig);
      search.buildSymbolIndex();
      return search;
    };

    it("should find exact matches", () => {
      const search = createIndexedSymbolSearch();
      const results = search.search("getUserById");

      expect(results.length).toBeGreaterThan(0);
      expect(results[0].matchType).toBe("exact");
      expect(results[0].score).toBe(1.0);
    });

    it("should find prefix matches", () => {
      const search = createIndexedSymbolSearch();
      const results = search.search("getUser");

      expect(results.some(r => r.matchType === "prefix")).toBe(true);
    });

    it("should find contains matches", () => {
      const search = createIndexedSymbolSearch();
      const results = search.search("User");

      expect(results.some(r => r.matchType === "contains")).toBe(true);
    });

    it("should find partial matches (camelCase aware)", () => {
      const search = createIndexedSymbolSearch();
      const results = search.search("auth");

      expect(results.some(r => r.name.toLowerCase().includes("auth"))).toBe(true);
    });

    it("should return empty array for empty query", () => {
      const search = createIndexedSymbolSearch();
      const results = search.search("");
      expect(results).toEqual([]);
    });

    it("should return empty array for null query", () => {
      const search = createIndexedSymbolSearch();
      const results = search.search(null);
      expect(results).toEqual([]);
    });

    it("should return empty array for non-string query", () => {
      const search = createIndexedSymbolSearch();
      const results = search.search(123);
      expect(results).toEqual([]);
    });

    it("should truncate long queries", () => {
      const search = createIndexedSymbolSearch();
      const longQuery = "a".repeat(500);
      
      // Should not throw
      const results = search.search(longQuery);
      expect(results).toBeInstanceOf(Array);
    });

    it("should respect maxResults parameter", () => {
      const search = createIndexedSymbolSearch();
      const results = search.search("user", 2);
      expect(results.length).toBeLessThanOrEqual(2);
    });

    it("should use default maxResults of 10", () => {
      // Create search with many matching symbols
      const localCache = {
        getVectorStore: vi.fn().mockReturnValue(
          Array.from({ length: 20 }, (_, i) => ({
            file: `/project/file${i}.js`,
            content: `function userFunc${i}() {}`,
            startLine: 1,
            endLine: 5,
          }))
        ),
      };
      const search = new SymbolSearch(localCache, { searchDirectory: "/project" });
      search.buildSymbolIndex();

      const results = search.search("user");
      expect(results.length).toBeLessThanOrEqual(10);
    });

    it("should clamp maxResults to valid range", () => {
      const search = createIndexedSymbolSearch();
      const resultsNegative = search.search("user", -5);
      const resultsTooHigh = search.search("user", 500);

      expect(resultsNegative.length).toBeLessThanOrEqual(100);
      expect(resultsTooHigh.length).toBeLessThanOrEqual(100);
    });

    it("should sort results by score descending", () => {
      const search = createIndexedSymbolSearch();
      const results = search.search("user");

      for (let i = 1; i < results.length; i++) {
        expect(results[i - 1].score).toBeGreaterThanOrEqual(results[i].score);
      }
    });

    it("should prefer shorter names when scores are equal", () => {
      const localCache = {
        getVectorStore: vi.fn().mockReturnValue([
          { file: "/project/a.js", content: "function userHelper() {}", startLine: 1, endLine: 3 },
          { file: "/project/b.js", content: "function user() {}", startLine: 1, endLine: 3 },
        ]),
      };
      const search = new SymbolSearch(localCache, { searchDirectory: "/project" });
      search.buildSymbolIndex();

      const results = search.search("user");

      // Exact match "user" should come before "userHelper" with same score type
      const exactMatch = results.find(r => r.name === "user");
      const helperMatch = results.find(r => r.name === "userHelper");
      
      if (exactMatch && helperMatch && exactMatch.score === helperMatch.score) {
        const exactIndex = results.indexOf(exactMatch);
        const helperIndex = results.indexOf(helperMatch);
        expect(exactIndex).toBeLessThan(helperIndex);
      }
    });

    it("should include content in results", () => {
      const results = symbolSearch.search("getUserById");

      expect(results[0].content).toBeDefined();
      expect(results[0].content.length).toBeGreaterThan(0);
    });
  });

  // ============ formatResults Tests ============

  describe("formatResults", () => {
    it("should return message for empty results", () => {
      const output = symbolSearch.formatResults([]);
      
      expect(output).toContain("No symbols found");
    });

    it("should format results with file paths", () => {
      const results = [
        {
          name: "getUserById",
          file: "/project/src/user.js",
          startLine: 1,
          endLine: 5,
          content: "function getUserById(id) {}",
          matchType: "exact",
          score: 1.0,
        },
      ];

      const output = symbolSearch.formatResults(results);

      expect(output).toContain("getUserById");
      expect(output).toContain("user.js");
      expect(output).toContain("1-5");
    });

    it("should include match type badge", () => {
      const results = [
        {
          name: "test",
          file: "/project/test.js",
          startLine: 1,
          endLine: 3,
          content: "function test() {}",
          matchType: "exact",
          score: 1.0,
        },
      ];

      const output = symbolSearch.formatResults(results);

      expect(output).toContain("exact");
    });

    it("should show different badges for different match types", () => {
      const results = [
        { name: "a", file: "/a.js", startLine: 1, endLine: 1, content: "", matchType: "exact", score: 1.0 },
        { name: "b", file: "/b.js", startLine: 1, endLine: 1, content: "", matchType: "prefix", score: 0.8 },
        { name: "c", file: "/c.js", startLine: 1, endLine: 1, content: "", matchType: "contains", score: 0.6 },
        { name: "d", file: "/d.js", startLine: 1, endLine: 1, content: "", matchType: "partial", score: 0.4 },
      ];

      const output = symbolSearch.formatResults(results);

      expect(output).toContain("exact");
      expect(output).toContain("prefix");
      expect(output).toContain("contains");
      expect(output).toContain("partial");
    });

    it("should include code block with syntax highlighting", () => {
      const results = [
        {
          name: "test",
          file: "/project/test.js",
          startLine: 1,
          endLine: 3,
          content: "function test() {}",
          matchType: "exact",
          score: 1.0,
        },
      ];

      const output = symbolSearch.formatResults(results);

      expect(output).toContain("```js");
      expect(output).toContain("```");
    });

    it("should use relative paths", () => {
      const results = [
        {
          name: "test",
          file: "/project/src/deep/nested/file.js",
          startLine: 1,
          endLine: 3,
          content: "test",
          matchType: "exact",
          score: 1.0,
        },
      ];

      const output = symbolSearch.formatResults(results);

      // Path separator may be / or \ depending on OS
      expect(output).toMatch(/src[/\\]deep[/\\]nested[/\\]file\.js/);
      expect(output).not.toContain("/project/src");
    });
  });

  // ============ getToolDefinition Tests ============

  describe("getToolDefinition", () => {
    it("should return valid tool definition", () => {
      const tool = getToolDefinition({});

      expect(tool.name).toBe("find_symbol");
      expect(tool.description).toBeDefined();
      expect(tool.inputSchema).toBeDefined();
    });

    it("should require name parameter", () => {
      const tool = getToolDefinition({});

      expect(tool.inputSchema.required).toContain("name");
    });

    it("should have maxResults parameter with default", () => {
      const tool = getToolDefinition({});

      expect(tool.inputSchema.properties.maxResults).toBeDefined();
      expect(tool.inputSchema.properties.maxResults.default).toBe(10);
    });

    it("should have correct annotations", () => {
      const tool = getToolDefinition({});

      expect(tool.annotations.readOnlyHint).toBe(true);
      expect(tool.annotations.destructiveHint).toBe(false);
      expect(tool.annotations.idempotentHint).toBe(true);
    });
  });

  // ============ handleToolCall Tests ============

  describe("handleToolCall", () => {
    it("should call search with request arguments", () => {
      const searchSpy = vi.spyOn(symbolSearch, "search");
      
      const request = {
        params: {
          arguments: {
            name: "getUserById",
            maxResults: 5,
          },
        },
      };

      handleToolCall(request, symbolSearch);

      expect(searchSpy).toHaveBeenCalledWith("getUserById", 5);
    });

    it("should use default maxResults when not provided", () => {
      const searchSpy = vi.spyOn(symbolSearch, "search");
      
      const request = {
        params: {
          arguments: {
            name: "test",
          },
        },
      };

      handleToolCall(request, symbolSearch);

      expect(searchSpy).toHaveBeenCalledWith("test", 10);
    });

    it("should return formatted text content", () => {
      const request = {
        params: {
          arguments: {
            name: "getUserById",
          },
        },
      };

      const response = handleToolCall(request, symbolSearch);

      expect(response.content).toBeInstanceOf(Array);
      expect(response.content[0].type).toBe("text");
      expect(response.content[0].text).toBeDefined();
    });
  });

  // ============ Edge Cases ============

  describe("edge cases", () => {
    it("should handle empty vector store", () => {
      mockCache.getVectorStore.mockReturnValue([]);
      symbolSearch.lastBuildSize = 0;

      const results = symbolSearch.search("test");

      expect(results).toEqual([]);
    });

    it("should handle chunks without content", () => {
      mockCache.getVectorStore.mockReturnValue([
        { file: "/test.js", startLine: 1, endLine: 5 },
      ]);
      symbolSearch.lastBuildSize = 0;

      // Should not throw
      symbolSearch.buildSymbolIndex();
      expect(symbolSearch.symbolIndex.size).toBe(0);
    });

    it("should handle whitespace-only query", () => {
      const results = symbolSearch.search("   ");
      expect(results).toEqual([]);
    });

    it("should handle special characters in query", () => {
      // Should not throw
      const results = symbolSearch.search("$special#chars!");
      expect(results).toBeInstanceOf(Array);
    });

    it("should handle unicode in query", () => {
      const results = symbolSearch.search("函数名称");
      expect(results).toBeInstanceOf(Array);
    });
  });

  // ============ Security Tests ============

  describe("security", () => {
    it("should limit symbols per file", () => {
      // Create content with many functions
      const manyFunctions = Array.from({ length: 500 }, (_, i) =>
        `function func${i}() {}`
      ).join("\n");

      mockCache.getVectorStore.mockReturnValue([
        {
          file: "/project/many.js",
          content: manyFunctions,
          startLine: 1,
          endLine: 500,
        },
      ]);
      symbolSearch.lastBuildSize = 0;

      symbolSearch.buildSymbolIndex();

      // Count total symbols from this file
      let totalSymbols = 0;
      for (const [, locations] of symbolSearch.symbolIndex) {
        totalSymbols += locations.filter(l => l.file.includes("many.js")).length;
      }

      expect(totalSymbols).toBeLessThanOrEqual(200); // MAX_SYMBOLS_PER_FILE
    });

    it("should truncate very long queries", () => {
      const longQuery = "a".repeat(1000);
      
      // Should not throw and should process truncated query
      const results = symbolSearch.search(longQuery);
      expect(results).toBeInstanceOf(Array);
    });
  });
});
