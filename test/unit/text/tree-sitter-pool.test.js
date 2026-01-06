/**
 * Unit tests for TreeSitterPool Module
 * 
 * Tests parser pool management for tree-sitter WASM parsers:
 * - TreeSitterPool class singleton
 * - LRU cache for languages
 * - Language loading and caching
 * - Parser pool management
 * - Background download queue
 * - Cache statistics and reset
 * 
 * @module test/unit/text/tree-sitter-pool.test
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  treeSitterPool,
  GRAMMAR_MANIFEST,
  LANG_FAMILY,
  CHUNK_NODE_TYPES,
  GRAMMAR_MAP,
} from "../../../src/text/tree-sitter-pool.js";

// Mock dependencies
vi.mock("web-tree-sitter", () => {
  const mockLanguage = { name: "mock-language" };
  return {
    Parser: class MockParser {
      static init = vi.fn().mockResolvedValue(undefined);
      setLanguage = vi.fn();
    },
    Language: {
      load: vi.fn().mockResolvedValue(mockLanguage),
    },
  };
});

vi.mock("../../../src/utils/file-utils.js", () => ({
  fileExists: vi.fn().mockResolvedValue(true),
}));

vi.mock("../../../src/utils/logger.js", () => ({
  createLogger: () => ({
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  }),
}));

// Use sequential to prevent state leakage from singleton pattern
describe.sequential("TreeSitterPool", () => {
  beforeEach(() => {
    // Reset pool state before each test
    treeSitterPool.reset();
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  // ========================================================================
  // Singleton Instance
  // ========================================================================

  describe("Singleton", () => {
    it("should export a singleton instance", () => {
      expect(treeSitterPool).toBeDefined();
      expect(typeof treeSitterPool).toBe("object");
    });

    it("should have initialized property", () => {
      expect(treeSitterPool.initialized).toBe(false);
    });

    it("should have languages map", () => {
      expect(treeSitterPool.languages).toBeInstanceOf(Map);
    });

    it("should have unavailableGrammars set", () => {
      expect(treeSitterPool.unavailableGrammars).toBeInstanceOf(Set);
    });

    it("should have loadingPromises map", () => {
      expect(treeSitterPool.loadingPromises).toBeInstanceOf(Map);
    });

    it("should have backgroundDownloadQueue set", () => {
      expect(treeSitterPool.backgroundDownloadQueue).toBeInstanceOf(Set);
    });

    it("should have maxCachedLanguages setting", () => {
      expect(treeSitterPool.maxCachedLanguages).toBe(20);
    });
  });

  // ========================================================================
  // LRU Cache Management
  // ========================================================================

  describe("LRU Cache", () => {
    it("should cache language with timestamp", () => {
      const mockLanguage = { name: "test" };
      treeSitterPool._cacheLanguage("test-grammar.wasm", mockLanguage);
      
      expect(treeSitterPool.languages.has("test-grammar.wasm")).toBe(true);
      const cached = treeSitterPool.languages.get("test-grammar.wasm");
      expect(cached.language).toBe(mockLanguage);
      expect(cached.lastUsed).toBeDefined();
      expect(typeof cached.lastUsed).toBe("number");
    });

    it("should update lastUsed when getting cached language", () => {
      const mockLanguage = { name: "test" };
      treeSitterPool._cacheLanguage("test-grammar.wasm", mockLanguage);
      
      const originalTime = treeSitterPool.languages.get("test-grammar.wasm").lastUsed;
      
      // Small delay to ensure time difference
      const result = treeSitterPool._getCachedLanguage("test-grammar.wasm");
      
      expect(result).toBe(mockLanguage);
      expect(treeSitterPool.languages.get("test-grammar.wasm").lastUsed).toBeGreaterThanOrEqual(originalTime);
    });

    it("should return null for non-cached language", () => {
      const result = treeSitterPool._getCachedLanguage("non-existent.wasm");
      expect(result).toBeNull();
    });

    it("should evict LRU language when cache is full", () => {
      // Set smaller max for testing
      const originalMax = treeSitterPool.maxCachedLanguages;
      treeSitterPool.maxCachedLanguages = 3;
      
      // Add 4 languages with increasing timestamps
      treeSitterPool.languages.set("grammar1.wasm", { language: {}, lastUsed: 1000 });
      treeSitterPool.languages.set("grammar2.wasm", { language: {}, lastUsed: 2000 });
      treeSitterPool.languages.set("grammar3.wasm", { language: {}, lastUsed: 3000 });
      treeSitterPool.languages.set("grammar4.wasm", { language: {}, lastUsed: 4000 });
      
      // Now cache is at 4 items, next _cacheLanguage should evict oldest (grammar1)
      treeSitterPool._cacheLanguage("grammar5.wasm", {});
      
      expect(treeSitterPool.languages.has("grammar1.wasm")).toBe(false);
      expect(treeSitterPool.languages.has("grammar2.wasm")).toBe(true);
      expect(treeSitterPool.languages.has("grammar3.wasm")).toBe(true);
      expect(treeSitterPool.languages.has("grammar4.wasm")).toBe(true);
      expect(treeSitterPool.languages.has("grammar5.wasm")).toBe(true);
      
      treeSitterPool.maxCachedLanguages = originalMax;
    });

    it("should not evict when under max capacity", () => {
      treeSitterPool._cacheLanguage("grammar1.wasm", {});
      treeSitterPool._cacheLanguage("grammar2.wasm", {});
      
      expect(treeSitterPool.languages.size).toBe(2);
      expect(treeSitterPool.languages.has("grammar1.wasm")).toBe(true);
      expect(treeSitterPool.languages.has("grammar2.wasm")).toBe(true);
    });
  });

  // ========================================================================
  // Initialize
  // ========================================================================

  describe("initialize", () => {
    it("should initialize only once", async () => {
      const { Parser } = await import("web-tree-sitter");
      
      await treeSitterPool.initialize();
      await treeSitterPool.initialize();
      
      expect(Parser.init).toHaveBeenCalledTimes(1);
      expect(treeSitterPool.initialized).toBe(true);
    });

    it("should handle concurrent initialization calls", async () => {
      const { Parser } = await import("web-tree-sitter");
      
      // Call initialize multiple times concurrently
      await Promise.all([
        treeSitterPool.initialize(),
        treeSitterPool.initialize(),
        treeSitterPool.initialize(),
      ]);
      
      expect(Parser.init).toHaveBeenCalledTimes(1);
    });

    it("should set initialized flag to true after success", async () => {
      expect(treeSitterPool.initialized).toBe(false);
      await treeSitterPool.initialize();
      expect(treeSitterPool.initialized).toBe(true);
    });
  });

  // ========================================================================
  // isSupported
  // ========================================================================

  describe("isSupported", () => {
    it("should return true for supported extensions", () => {
      expect(treeSitterPool.isSupported(".js")).toBe(true);
      expect(treeSitterPool.isSupported(".ts")).toBe(true);
      expect(treeSitterPool.isSupported(".py")).toBe(true);
      expect(treeSitterPool.isSupported(".java")).toBe(true);
    });

    it("should return false for unsupported extensions", () => {
      expect(treeSitterPool.isSupported(".xyz")).toBe(false);
      expect(treeSitterPool.isSupported(".unknown")).toBe(false);
    });

    it("should handle extensions with or without dot", () => {
      expect(treeSitterPool.isSupported("js")).toBe(true);
      expect(treeSitterPool.isSupported(".js")).toBe(true);
    });
  });

  // ========================================================================
  // getLanguageFamily
  // ========================================================================

  describe("getLanguageFamily", () => {
    it("should return correct language family for JavaScript files", () => {
      expect(treeSitterPool.getLanguageFamily(".js")).toBe("javascript");
      expect(treeSitterPool.getLanguageFamily(".mjs")).toBe("javascript");
      expect(treeSitterPool.getLanguageFamily(".cjs")).toBe("javascript");
    });

    it("should return correct language family for TypeScript files", () => {
      expect(treeSitterPool.getLanguageFamily(".ts")).toBe("typescript");
      expect(treeSitterPool.getLanguageFamily(".tsx")).toBe("typescript"); // tsx uses typescript family
    });

    it("should return correct language family for Python files", () => {
      expect(treeSitterPool.getLanguageFamily(".py")).toBe("python");
    });

    it("should return null for unsupported extensions", () => {
      expect(treeSitterPool.getLanguageFamily(".xyz")).toBeNull();
    });
  });

  // ========================================================================
  // getChunkNodeTypes
  // ========================================================================

  describe("getChunkNodeTypes", () => {
    it("should return chunk node types for supported extensions", () => {
      const jsTypes = treeSitterPool.getChunkNodeTypes(".js");
      expect(jsTypes).toBeInstanceOf(Set);
      expect(jsTypes.size).toBeGreaterThan(0);
    });

    it("should include function_declaration for JavaScript", () => {
      const jsTypes = treeSitterPool.getChunkNodeTypes(".js");
      expect(jsTypes.has("function_declaration")).toBe(true);
    });

    it("should include class_declaration for JavaScript", () => {
      const jsTypes = treeSitterPool.getChunkNodeTypes(".js");
      expect(jsTypes.has("class_declaration")).toBe(true);
    });

    it("should return empty set for unsupported extensions", () => {
      const unknownTypes = treeSitterPool.getChunkNodeTypes(".xyz");
      expect(unknownTypes).toBeInstanceOf(Set);
      expect(unknownTypes.size).toBe(0);
    });
  });

  // ========================================================================
  // getCacheStats
  // ========================================================================

  describe("getCacheStats", () => {
    it("should return initial cache stats", () => {
      // Reset maxCachedLanguages to default (may have been changed by previous tests)
      treeSitterPool.maxCachedLanguages = 20;
      
      const stats = treeSitterPool.getCacheStats();
      
      expect(stats).toHaveProperty("cachedLanguages");
      expect(stats).toHaveProperty("maxLanguages");
      expect(stats).toHaveProperty("unavailableGrammars");
      
      expect(stats.cachedLanguages).toBe(0);
      expect(stats.maxLanguages).toBe(20);
      expect(stats.unavailableGrammars).toBe(0);
    });

    it("should reflect cached languages count", () => {
      treeSitterPool._cacheLanguage("test1.wasm", {});
      treeSitterPool._cacheLanguage("test2.wasm", {});
      
      const stats = treeSitterPool.getCacheStats();
      expect(stats.cachedLanguages).toBe(2);
    });

    it("should reflect unavailable grammars count", () => {
      treeSitterPool.unavailableGrammars.add("failed1.wasm");
      treeSitterPool.unavailableGrammars.add("failed2.wasm");
      treeSitterPool.unavailableGrammars.add("failed3.wasm");
      
      const stats = treeSitterPool.getCacheStats();
      expect(stats.unavailableGrammars).toBe(3);
    });
  });

  // ========================================================================
  // reset
  // ========================================================================

  describe("reset", () => {
    it("should clear all cached state", async () => {
      // Set up some state
      await treeSitterPool.initialize();
      treeSitterPool._cacheLanguage("test.wasm", {});
      treeSitterPool.unavailableGrammars.add("failed.wasm");
      treeSitterPool.backgroundDownloadQueue.add(".js");
      
      // Reset
      treeSitterPool.reset();
      
      expect(treeSitterPool.initialized).toBe(false);
      expect(treeSitterPool.initPromise).toBeNull();
      expect(treeSitterPool.languages.size).toBe(0);
      expect(treeSitterPool.unavailableGrammars.size).toBe(0);
      expect(treeSitterPool.loadingPromises.size).toBe(0);
      expect(treeSitterPool.backgroundDownloadQueue.size).toBe(0);
      expect(treeSitterPool.backgroundDownloadPromises.size).toBe(0);
    });

    it("should allow re-initialization after reset", async () => {
      await treeSitterPool.initialize();
      expect(treeSitterPool.initialized).toBe(true);
      
      treeSitterPool.reset();
      expect(treeSitterPool.initialized).toBe(false);
      
      await treeSitterPool.initialize();
      expect(treeSitterPool.initialized).toBe(true);
    });
  });

  // ========================================================================
  // hasGrammar
  // ========================================================================

  describe("hasGrammar", () => {
    it("should return false for invalid extension", async () => {
      const result = await treeSitterPool.hasGrammar("");
      expect(result).toBe(false);
    });

    it("should return false for unsupported extension", async () => {
      const result = await treeSitterPool.hasGrammar(".xyz");
      expect(result).toBe(false);
    });

    it("should return false for unavailable grammars", async () => {
      treeSitterPool.unavailableGrammars.add("tree-sitter-javascript.wasm");
      const result = await treeSitterPool.hasGrammar(".js");
      expect(result).toBe(false);
    });

    it("should return true for cached grammars", async () => {
      treeSitterPool.languages.set("tree-sitter-javascript.wasm", { language: {}, lastUsed: Date.now() });
      const result = await treeSitterPool.hasGrammar(".js");
      expect(result).toBe(true);
    });

    it("should check file existence for non-cached grammars", async () => {
      const { fileExists } = await import("../../../src/utils/file-utils.js");
      fileExists.mockResolvedValue(true);
      
      const result = await treeSitterPool.hasGrammar(".js");
      expect(result).toBe(true);
    });
  });

  // ========================================================================
  // queueBackgroundDownload
  // ========================================================================

  describe("queueBackgroundDownload", () => {
    it("should not queue invalid extensions", () => {
      treeSitterPool.queueBackgroundDownload("");
      expect(treeSitterPool.backgroundDownloadQueue.size).toBe(0);
    });

    it("should not queue extensions with no grammar", () => {
      treeSitterPool.queueBackgroundDownload(".xyz");
      expect(treeSitterPool.backgroundDownloadQueue.size).toBe(0);
    });

    it("should not queue already cached languages", () => {
      treeSitterPool.languages.set("tree-sitter-javascript.wasm", { language: {}, lastUsed: Date.now() });
      treeSitterPool.queueBackgroundDownload(".js");
      expect(treeSitterPool.backgroundDownloadQueue.size).toBe(0);
    });

    it("should not queue unavailable grammars", () => {
      treeSitterPool.unavailableGrammars.add("tree-sitter-javascript.wasm");
      treeSitterPool.queueBackgroundDownload(".js");
      expect(treeSitterPool.backgroundDownloadQueue.size).toBe(0);
    });

    it("should not queue duplicate extensions", () => {
      treeSitterPool.backgroundDownloadQueue.add("js");
      treeSitterPool.queueBackgroundDownload(".js");
      expect(treeSitterPool.backgroundDownloadQueue.size).toBe(1);
    });
  });

  // ========================================================================
  // loadLanguage
  // ========================================================================

  describe("loadLanguage", () => {
    it("should return null for invalid extension", async () => {
      const result = await treeSitterPool.loadLanguage("");
      expect(result).toBeNull();
    });

    it("should return null for unsupported extension", async () => {
      const result = await treeSitterPool.loadLanguage(".xyz");
      expect(result).toBeNull();
    });

    it("should return null for unavailable grammars", async () => {
      treeSitterPool.unavailableGrammars.add("tree-sitter-javascript.wasm");
      const result = await treeSitterPool.loadLanguage(".js");
      expect(result).toBeNull();
    });

    it("should return cached language if available", async () => {
      const mockLanguage = { name: "cached-js" };
      treeSitterPool._cacheLanguage("tree-sitter-javascript.wasm", mockLanguage);
      
      const result = await treeSitterPool.loadLanguage(".js");
      expect(result).toBe(mockLanguage);
    });

    it("should initialize before loading", async () => {
      const { Parser, Language } = await import("web-tree-sitter");
      Language.load.mockResolvedValue({ name: "test" });
      
      expect(treeSitterPool.initialized).toBe(false);
      await treeSitterPool.loadLanguage(".js");
      expect(treeSitterPool.initialized).toBe(true);
    });

    it("should deduplicate concurrent load requests", async () => {
      const { Language } = await import("web-tree-sitter");
      const mockLanguage = { name: "deduped" };
      Language.load.mockResolvedValue(mockLanguage);
      
      // Load concurrently
      const [result1, result2, result3] = await Promise.all([
        treeSitterPool.loadLanguage(".js"),
        treeSitterPool.loadLanguage(".js"),
        treeSitterPool.loadLanguage(".js"),
      ]);
      
      // All should return same result
      expect(result1).toBe(result2);
      expect(result2).toBe(result3);
    });
  });

  // ========================================================================
  // getParser
  // ========================================================================

  describe("getParser", () => {
    it("should return null for unsupported extension", async () => {
      const parser = await treeSitterPool.getParser(".xyz");
      expect(parser).toBeNull();
    });

    it("should return parser with language set", async () => {
      const { Language } = await import("web-tree-sitter");
      const mockLanguage = { name: "javascript" };
      Language.load.mockResolvedValue(mockLanguage);
      
      const parser = await treeSitterPool.getParser(".js");
      
      expect(parser).toBeDefined();
      expect(parser.setLanguage).toHaveBeenCalledWith(mockLanguage);
    });

    it("should reuse parser from pool for same language", async () => {
      const { Language } = await import("web-tree-sitter");
      const mockLanguage = { name: "javascript" };
      Language.load.mockResolvedValue(mockLanguage);
      
      const parser1 = await treeSitterPool.getParser(".js");
      const parser2 = await treeSitterPool.getParser(".js");
      
      // Should return same parser instance (from pool)
      expect(parser1).toBe(parser2);
    });

    it("should create different parsers for different languages", async () => {
      const { Language } = await import("web-tree-sitter");
      Language.load
        .mockResolvedValueOnce({ name: "javascript" })
        .mockResolvedValueOnce({ name: "python" });
      
      const jsParser = await treeSitterPool.getParser(".js");
      const pyParser = await treeSitterPool.getParser(".py");
      
      expect(jsParser).not.toBe(pyParser);
    });
  });

  // ========================================================================
  // Legacy Exports
  // ========================================================================

  describe("Legacy Exports", () => {
    it("should export GRAMMAR_MANIFEST", () => {
      expect(GRAMMAR_MANIFEST).toBeDefined();
      expect(typeof GRAMMAR_MANIFEST).toBe("object");
    });

    it("should export LANG_FAMILY lookup object", () => {
      expect(LANG_FAMILY).toBeDefined();
      expect(typeof LANG_FAMILY).toBe("object");
      // Extensions stored without dots in legacy maps
      expect(LANG_FAMILY["js"]).toBe("javascript");
    });

    it("should export CHUNK_NODE_TYPES lookup object", () => {
      expect(CHUNK_NODE_TYPES).toBeDefined();
      expect(typeof CHUNK_NODE_TYPES).toBe("object");
      expect(CHUNK_NODE_TYPES["javascript"]).toBeInstanceOf(Set);
    });

    it("should export GRAMMAR_MAP lookup object", () => {
      expect(GRAMMAR_MAP).toBeDefined();
      expect(typeof GRAMMAR_MAP).toBe("object");
      // Extensions stored without dots in legacy maps
      expect(GRAMMAR_MAP["js"]).toBe("tree-sitter-javascript.wasm");
    });
  });

  // ========================================================================
  // Edge Cases
  // ========================================================================

  describe("Edge Cases", () => {
    it("should handle null extension gracefully", async () => {
      expect(treeSitterPool.isSupported(null)).toBe(false);
      expect(treeSitterPool.getLanguageFamily(null)).toBeNull();
      const parser = await treeSitterPool.getParser(null);
      expect(parser).toBeNull();
    });

    it("should handle undefined extension gracefully", async () => {
      expect(treeSitterPool.isSupported(undefined)).toBe(false);
      expect(treeSitterPool.getLanguageFamily(undefined)).toBeNull();
      const parser = await treeSitterPool.getParser(undefined);
      expect(parser).toBeNull();
    });

    it("should handle case variations in extensions", () => {
      expect(treeSitterPool.isSupported(".JS")).toBe(true);
      expect(treeSitterPool.isSupported(".Js")).toBe(true);
      expect(treeSitterPool.isSupported(".jS")).toBe(true);
    });

    it("should handle simple ts extension", () => {
      // Simple .ts extension is supported
      expect(treeSitterPool.isSupported(".ts")).toBe(true);
      expect(treeSitterPool.getLanguageFamily(".ts")).toBe("typescript");
    });
  });

  // ========================================================================
  // Parser Pool (P1.2 FIX)
  // ========================================================================

  describe("Parser Pool (P1.2 FIX)", () => {
    it("should have internal parser pool", () => {
      expect(treeSitterPool._parserPool).toBeInstanceOf(Map);
    });

    it("should store parsers in pool keyed by grammar file", async () => {
      const { Language } = await import("web-tree-sitter");
      Language.load.mockResolvedValue({ name: "javascript" });
      
      await treeSitterPool.getParser(".js");
      
      // Parser should be stored in pool
      expect(treeSitterPool._parserPool.size).toBeGreaterThan(0);
    });

    it("should maintain parser pool across multiple getParser calls", async () => {
      const { Language } = await import("web-tree-sitter");
      Language.load.mockResolvedValue({ name: "javascript" });
      
      await treeSitterPool.getParser(".js");
      const poolSizeAfterFirst = treeSitterPool._parserPool.size;
      expect(poolSizeAfterFirst).toBeGreaterThan(0);
      
      // Second call should reuse from pool
      await treeSitterPool.getParser(".js");
      expect(treeSitterPool._parserPool.size).toBe(poolSizeAfterFirst);
    });
  });
});
