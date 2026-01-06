/**
 * Unit tests for Configuration Module
 * 
 * Tests loadConfig(), getConfig(), and configuration validation including:
 * - Loading valid configuration files
 * - Handling missing config files (defaults)
 * - Invalid JSON syntax handling
 * - Field validation (types, ranges, enums)
 * - Environment variable overrides
 * - Workspace mode path resolution
 * - Smart indexing integration
 * - Prototype pollution protection
 * 
 * @module test/unit/core/config.test
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import path from "path";

// ============================================================================
// Mock State Containers
// ============================================================================

let mockReadFile;
let mockDetectedTypes;
let mockSmartPatterns;

// Mock fs/promises
vi.mock("fs/promises", () => ({
  default: {
    get readFile() { return mockReadFile; },
  },
}));

// Mock ProjectDetector as a class
vi.mock("../../../src/project/detector.js", () => ({
  ProjectDetector: class MockProjectDetector {
    constructor() {}
    async detectProjectTypes() {
      return mockDetectedTypes;
    }
    getSmartIgnorePatterns() {
      return mockSmartPatterns;
    }
  },
}));

// Mock logger
vi.mock("../../../src/utils/logger.js", () => ({
  configLog: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  },
}));

// Import after mocks are set up
import { loadConfig, getConfig, DEFAULT_CONFIG, SCHEMA } from "../../../src/core/config.js";
import { configLog as log } from "../../../src/utils/logger.js";

describe("config.js", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    vi.clearAllMocks();
    
    // Reset mock state
    mockReadFile = vi.fn();
    mockDetectedTypes = [];
    mockSmartPatterns = [];
    
    // Clean environment variables
    Object.keys(process.env).forEach(key => {
      if (key.startsWith("SMART_CODING_")) {
        delete process.env[key];
      }
    });
  });

  afterEach(() => {
    // Restore original environment
    Object.keys(process.env).forEach(key => {
      if (key.startsWith("SMART_CODING_")) {
        delete process.env[key];
      }
    });
    Object.assign(process.env, originalEnv);
  });

  // ==========================================================================
  // DEFAULT_CONFIG and SCHEMA exports
  // ==========================================================================

  describe("DEFAULT_CONFIG export", () => {
    it("should export DEFAULT_CONFIG object", () => {
      expect(DEFAULT_CONFIG).toBeDefined();
      expect(typeof DEFAULT_CONFIG).toBe("object");
    });

    it("should contain expected default values", () => {
      expect(DEFAULT_CONFIG.searchDirectory).toBe("./");
      expect(DEFAULT_CONFIG.enableCache).toBe(true);
      expect(DEFAULT_CONFIG.verbose).toBe(false);
      expect(DEFAULT_CONFIG.embeddingModel).toBe("Xenova/all-MiniLM-L6-v2");
      expect(DEFAULT_CONFIG.semanticWeight).toBe(0.7);
      expect(DEFAULT_CONFIG.smartIndexing).toBe(true);
    });

    it("should have fileExtensions array with common extensions", () => {
      expect(Array.isArray(DEFAULT_CONFIG.fileExtensions)).toBe(true);
      expect(DEFAULT_CONFIG.fileExtensions).toContain("js");
      expect(DEFAULT_CONFIG.fileExtensions).toContain("ts");
      expect(DEFAULT_CONFIG.fileExtensions).toContain("py");
    });

    it("should have excludePatterns array with common exclusions", () => {
      expect(Array.isArray(DEFAULT_CONFIG.excludePatterns)).toBe(true);
      expect(DEFAULT_CONFIG.excludePatterns).toContain("node_modules/");
      expect(DEFAULT_CONFIG.excludePatterns).toContain(".git/");
    });
  });

  describe("SCHEMA export", () => {
    it("should export SCHEMA object", () => {
      expect(SCHEMA).toBeDefined();
      expect(typeof SCHEMA).toBe("object");
    });

    it("should define schema for all default config keys", () => {
      for (const key of Object.keys(DEFAULT_CONFIG)) {
        expect(SCHEMA[key]).toBeDefined();
        expect(SCHEMA[key].default).toBeDefined();
      }
    });
  });

  // ==========================================================================
  // loadConfig() - Basic loading
  // ==========================================================================

  describe("loadConfig() - basic loading", () => {
    it("should return defaults when config.json is missing", async () => {
      mockReadFile.mockRejectedValue({ code: "ENOENT" });

      const { config } = await loadConfig();

      expect(config.enableCache).toBe(DEFAULT_CONFIG.enableCache);
      expect(config.verbose).toBe(DEFAULT_CONFIG.verbose);
      expect(config.embeddingModel).toBe(DEFAULT_CONFIG.embeddingModel);
      expect(log.info).toHaveBeenCalledWith(expect.stringContaining("No config.json found"));
    });

    it("should load and merge valid config.json", async () => {
      const userConfig = {
        verbose: true,
        maxResults: 50,
        embeddingModel: "custom/model",
      };
      mockReadFile.mockResolvedValue(JSON.stringify(userConfig));
      mockDetectedTypes = [];

      const { config } = await loadConfig();

      expect(config.verbose).toBe(true);
      expect(config.maxResults).toBe(50);
      expect(config.embeddingModel).toBe("custom/model");
      expect(config.enableCache).toBe(DEFAULT_CONFIG.enableCache);
    });

    it("should return frozen configuration object", async () => {
      mockReadFile.mockRejectedValue({ code: "ENOENT" });

      const { config } = await loadConfig();

      expect(Object.isFrozen(config)).toBe(true);
    });
  });

  // ==========================================================================
  // loadConfig() - Invalid JSON handling
  // ==========================================================================

  describe("loadConfig() - invalid JSON handling", () => {
    it("should handle invalid JSON syntax and use defaults", async () => {
      mockReadFile.mockResolvedValue("{ invalid json }");
      mockDetectedTypes = [];

      const { config, warnings } = await loadConfig();

      expect(config.enableCache).toBe(DEFAULT_CONFIG.enableCache);
      expect(warnings.some(w => w.includes("Invalid JSON syntax"))).toBe(true);
      expect(log.warn).toHaveBeenCalledWith(expect.stringContaining("Invalid JSON"));
    });

    it("should handle truncated JSON", async () => {
      mockReadFile.mockResolvedValue('{ "verbose": true');
      mockDetectedTypes = [];

      const { config, warnings } = await loadConfig();

      expect(config.enableCache).toBe(DEFAULT_CONFIG.enableCache);
      expect(warnings.some(w => w.includes("Invalid JSON syntax"))).toBe(true);
    });

    it("should handle empty file", async () => {
      mockReadFile.mockResolvedValue("");
      mockDetectedTypes = [];

      const { config, warnings } = await loadConfig();

      expect(config.enableCache).toBe(DEFAULT_CONFIG.enableCache);
      expect(warnings.some(w => w.includes("Invalid JSON syntax"))).toBe(true);
    });

    it("should handle general read errors", async () => {
      const error = new Error("Permission denied");
      error.code = "EACCES";
      mockReadFile.mockRejectedValue(error);
      mockDetectedTypes = [];

      const { config, warnings } = await loadConfig();

      expect(config.enableCache).toBe(DEFAULT_CONFIG.enableCache);
      expect(warnings.some(w => w.includes("Permission denied"))).toBe(true);
    });
  });

  // ==========================================================================
  // Field validation - Type validation
  // ==========================================================================

  describe("loadConfig() - type validation", () => {
    it("should reject number when string expected", async () => {
      mockReadFile.mockResolvedValue(JSON.stringify({
        embeddingModel: 12345,
      }));
      mockDetectedTypes = [];

      const { config, warnings } = await loadConfig();

      expect(config.embeddingModel).toBe(DEFAULT_CONFIG.embeddingModel);
      expect(warnings.some(w => w.includes("embeddingModel") && w.includes("expected string"))).toBe(true);
    });

    it("should reject string when number expected", async () => {
      mockReadFile.mockResolvedValue(JSON.stringify({
        maxResults: "fifty",
      }));
      mockDetectedTypes = [];

      const { config, warnings } = await loadConfig();

      expect(config.maxResults).toBe(DEFAULT_CONFIG.maxResults);
      expect(warnings.some(w => w.includes("maxResults") && w.includes("expected number"))).toBe(true);
    });

    it("should reject string when boolean expected", async () => {
      mockReadFile.mockResolvedValue(JSON.stringify({
        verbose: "yes",
      }));
      mockDetectedTypes = [];

      const { config, warnings } = await loadConfig();

      expect(config.verbose).toBe(DEFAULT_CONFIG.verbose);
      expect(warnings.some(w => w.includes("verbose") && w.includes("expected boolean"))).toBe(true);
    });

    it("should reject object when array expected", async () => {
      mockReadFile.mockResolvedValue(JSON.stringify({
        fileExtensions: { js: true, ts: true },
      }));
      mockDetectedTypes = [];

      const { config, warnings } = await loadConfig();

      expect(Array.isArray(config.fileExtensions)).toBe(true);
      expect(warnings.some(w => w.includes("fileExtensions") && w.includes("expected array"))).toBe(true);
    });

    it("should accept valid boolean values", async () => {
      mockReadFile.mockResolvedValue(JSON.stringify({
        verbose: true,
        enableCache: false,
        watchFiles: true,
      }));
      mockDetectedTypes = [];

      const { config, warnings } = await loadConfig();

      expect(config.verbose).toBe(true);
      expect(config.enableCache).toBe(false);
      expect(config.watchFiles).toBe(true);
    });

    it("should accept valid array values", async () => {
      mockReadFile.mockResolvedValue(JSON.stringify({
        fileExtensions: ["js", "ts", "py"],
        excludePatterns: ["dist/", "build/"],
        smartIndexing: false,
      }));
      mockDetectedTypes = [];

      const { config } = await loadConfig();

      expect(config.fileExtensions).toEqual(["js", "ts", "py"]);
      expect(config.excludePatterns).toContain("dist/");
      expect(config.excludePatterns).toContain("build/");
    });
  });

  // ==========================================================================
  // Field validation - Range validation
  // ==========================================================================

  describe("loadConfig() - range validation", () => {
    it("should reject number below minimum", async () => {
      mockReadFile.mockResolvedValue(JSON.stringify({
        maxResults: 0,
      }));
      mockDetectedTypes = [];

      const { config, warnings } = await loadConfig();

      expect(config.maxResults).toBe(DEFAULT_CONFIG.maxResults);
      expect(warnings.some(w => w.includes("maxResults") && w.includes("below minimum"))).toBe(true);
    });

    it("should reject number above maximum", async () => {
      mockReadFile.mockResolvedValue(JSON.stringify({
        maxResults: 500,
      }));
      mockDetectedTypes = [];

      const { config, warnings } = await loadConfig();

      expect(config.maxResults).toBe(DEFAULT_CONFIG.maxResults);
      expect(warnings.some(w => w.includes("maxResults") && w.includes("above maximum"))).toBe(true);
    });

    it("should accept numbers at boundaries", async () => {
      mockReadFile.mockResolvedValue(JSON.stringify({
        maxResults: 1,
        semanticWeight: 0,
      }));
      mockDetectedTypes = [];

      const { config } = await loadConfig();

      expect(config.maxResults).toBe(1);
      expect(config.semanticWeight).toBe(0);
    });

    it("should validate semanticWeight range 0-1", async () => {
      mockReadFile.mockResolvedValue(JSON.stringify({
        semanticWeight: 1.5,
      }));
      mockDetectedTypes = [];

      const { config, warnings } = await loadConfig();

      expect(config.semanticWeight).toBe(DEFAULT_CONFIG.semanticWeight);
      expect(warnings.some(w => w.includes("semanticWeight"))).toBe(true);
    });

    it("should validate fileProcessingBatchSize range", async () => {
      mockReadFile.mockResolvedValue(JSON.stringify({
        fileProcessingBatchSize: 5000,
      }));
      mockDetectedTypes = [];

      const { config, warnings } = await loadConfig();

      expect(config.fileProcessingBatchSize).toBe(DEFAULT_CONFIG.fileProcessingBatchSize);
      expect(warnings.some(w => w.includes("fileProcessingBatchSize"))).toBe(true);
    });
  });

  // ==========================================================================
  // Field validation - Enum validation
  // ==========================================================================

  describe("loadConfig() - enum validation", () => {
    it("should reject invalid device enum value", async () => {
      mockReadFile.mockResolvedValue(JSON.stringify({
        device: "tpu",
      }));
      mockDetectedTypes = [];

      const { config, warnings } = await loadConfig();

      expect(config.device).toBe(DEFAULT_CONFIG.device);
      expect(warnings.some(w => w.includes("device") && w.includes("must be one of"))).toBe(true);
    });

    it("should accept valid device enum values", async () => {
      const validDevices = ["auto", "cpu", "dml", "cuda", "webgpu"];

      for (const device of validDevices) {
        vi.clearAllMocks();
        mockReadFile = vi.fn().mockResolvedValue(JSON.stringify({ device }));
        mockDetectedTypes = [];
        mockSmartPatterns = [];

        const { config, warnings } = await loadConfig();

        expect(config.device).toBe(device);
        expect(warnings.filter(w => w.includes("device"))).toHaveLength(0);
      }
    });

    it("should reject invalid dtype enum value", async () => {
      mockReadFile.mockResolvedValue(JSON.stringify({
        dtype: "fp64",
      }));
      mockDetectedTypes = [];

      const { config, warnings } = await loadConfig();

      expect(config.dtype).toBe(DEFAULT_CONFIG.dtype);
      expect(warnings.some(w => w.includes("dtype") && w.includes("must be one of"))).toBe(true);
    });

    it("should accept valid dtype enum values", async () => {
      const validDtypes = ["fp32", "fp16", "q8", "q4"];

      for (const dtype of validDtypes) {
        vi.clearAllMocks();
        mockReadFile = vi.fn().mockResolvedValue(JSON.stringify({ dtype }));
        mockDetectedTypes = [];
        mockSmartPatterns = [];

        const { config, warnings } = await loadConfig();

        expect(config.dtype).toBe(dtype);
        expect(warnings.filter(w => w.includes("dtype"))).toHaveLength(0);
      }
    });
  });

  // ==========================================================================
  // Field validation - oneOf validation
  // ==========================================================================

  describe("loadConfig() - oneOf validation", () => {
    it("should accept 'auto' for workerThreads", async () => {
      mockReadFile.mockResolvedValue(JSON.stringify({
        workerThreads: "auto",
      }));
      mockDetectedTypes = [];

      const { config, warnings } = await loadConfig();

      expect(config.workerThreads).toBe("auto");
      expect(warnings.filter(w => w.includes("workerThreads"))).toHaveLength(0);
    });

    it("should accept valid number for workerThreads", async () => {
      mockReadFile.mockResolvedValue(JSON.stringify({
        workerThreads: 4,
      }));
      mockDetectedTypes = [];

      const { config, warnings } = await loadConfig();

      expect(config.workerThreads).toBe(4);
      expect(warnings.filter(w => w.includes("workerThreads"))).toHaveLength(0);
    });

    it("should reject invalid string for workerThreads", async () => {
      mockReadFile.mockResolvedValue(JSON.stringify({
        workerThreads: "manual",
      }));
      mockDetectedTypes = [];

      const { config, warnings } = await loadConfig();

      expect(config.workerThreads).toBe(DEFAULT_CONFIG.workerThreads);
      expect(warnings.some(w => w.includes("workerThreads") && w.includes("invalid"))).toBe(true);
    });

    it("should reject workerThreads number out of range", async () => {
      mockReadFile.mockResolvedValue(JSON.stringify({
        workerThreads: 100,
      }));
      mockDetectedTypes = [];

      const { config, warnings } = await loadConfig();

      expect(config.workerThreads).toBe(DEFAULT_CONFIG.workerThreads);
      expect(warnings.some(w => w.includes("workerThreads"))).toBe(true);
    });

    it("should accept null for embeddingDimension", async () => {
      mockReadFile.mockResolvedValue(JSON.stringify({
        embeddingDimension: null,
      }));
      mockDetectedTypes = [];

      const { config, warnings } = await loadConfig();

      expect(config.embeddingDimension).toBe(null);
      expect(warnings.filter(w => w.includes("embeddingDimension"))).toHaveLength(0);
    });

    it("should accept valid number for embeddingDimension", async () => {
      mockReadFile.mockResolvedValue(JSON.stringify({
        embeddingDimension: 384,
      }));
      mockDetectedTypes = [];

      const { config } = await loadConfig();

      expect(config.embeddingDimension).toBe(384);
    });
  });

  // ==========================================================================
  // Unknown keys and deprecated options
  // ==========================================================================

  describe("loadConfig() - unknown keys and deprecation", () => {
    it("should warn on unknown config keys", async () => {
      mockReadFile.mockResolvedValue(JSON.stringify({
        unknownOption: "value",
        anotherUnknown: 123,
      }));
      mockDetectedTypes = [];

      const { warnings } = await loadConfig();

      expect(warnings.some(w => w.includes('Unknown config key: "unknownOption"'))).toBe(true);
      expect(warnings.some(w => w.includes('Unknown config key: "anotherUnknown"'))).toBe(true);
    });

    it("should warn on deprecated chunkSize option", async () => {
      mockReadFile.mockResolvedValue(JSON.stringify({
        chunkSize: 500,
      }));
      mockDetectedTypes = [];

      const { warnings } = await loadConfig();

      expect(warnings.some(w => w.includes("DEPRECATED") && w.includes("chunkSize"))).toBe(true);
    });

    it("should warn on deprecated chunkOverlap option", async () => {
      mockReadFile.mockResolvedValue(JSON.stringify({
        chunkOverlap: 50,
      }));
      mockDetectedTypes = [];

      const { warnings } = await loadConfig();

      expect(warnings.some(w => w.includes("DEPRECATED") && w.includes("chunkOverlap"))).toBe(true);
    });
  });

  // ==========================================================================
  // Prototype pollution protection
  // ==========================================================================

  describe("loadConfig() - prototype pollution protection", () => {
    it("should remove __proto__ key", async () => {
      // __proto__ is NOT preserved through JSON.parse in modern JS
      // Test that the sanitization code path handles it correctly
      const configObj = { verbose: true };
      Object.defineProperty(configObj, '__proto__', {
        value: { polluted: true },
        enumerable: true,
        configurable: true,
      });
      mockReadFile.mockResolvedValue(JSON.stringify(configObj));
      mockDetectedTypes = [];

      const { config } = await loadConfig();

      // Config should still work and __proto__ not pollute
      expect(config.__proto__).not.toHaveProperty("polluted");
    });

    it("should remove constructor key", async () => {
      const maliciousConfig = JSON.stringify({
        verbose: true,
        "constructor": { polluted: true },
      });
      mockReadFile.mockResolvedValue(maliciousConfig);
      mockDetectedTypes = [];

      const { config } = await loadConfig();

      expect(log.warn).toHaveBeenCalledWith(expect.stringContaining('ignoring dangerous key "constructor"'));
    });

    it("should remove prototype key", async () => {
      const maliciousConfig = JSON.stringify({
        verbose: true,
        "prototype": { polluted: true },
      });
      mockReadFile.mockResolvedValue(maliciousConfig);
      mockDetectedTypes = [];

      const { config } = await loadConfig();

      expect(log.warn).toHaveBeenCalledWith(expect.stringContaining('ignoring dangerous key "prototype"'));
    });
  });

  // ==========================================================================
  // Environment variable overrides
  // ==========================================================================

  describe("loadConfig() - environment variable overrides", () => {
    it("should override verbose from SMART_CODING_VERBOSE", async () => {
      mockReadFile.mockRejectedValue({ code: "ENOENT" });
      process.env.SMART_CODING_VERBOSE = "true";

      const { config } = await loadConfig();

      expect(config.verbose).toBe(true);
    });

    it("should override smartIndexing from SMART_CODING_SMART_INDEXING", async () => {
      mockReadFile.mockResolvedValue(JSON.stringify({ smartIndexing: true }));
      process.env.SMART_CODING_SMART_INDEXING = "false";
      mockDetectedTypes = [];

      const { config } = await loadConfig();

      expect(config.smartIndexing).toBe(false);
    });

    it("should override watchFiles from SMART_CODING_WATCH_FILES", async () => {
      mockReadFile.mockRejectedValue({ code: "ENOENT" });
      process.env.SMART_CODING_WATCH_FILES = "false";

      const { config } = await loadConfig();

      expect(config.watchFiles).toBe(false);
    });

    it("should override maxResults from SMART_CODING_MAX_RESULTS", async () => {
      mockReadFile.mockRejectedValue({ code: "ENOENT" });
      process.env.SMART_CODING_MAX_RESULTS = "25";

      const { config } = await loadConfig();

      expect(config.maxResults).toBe(25);
    });

    it("should override embeddingModel from SMART_CODING_EMBEDDING_MODEL", async () => {
      mockReadFile.mockRejectedValue({ code: "ENOENT" });
      process.env.SMART_CODING_EMBEDDING_MODEL = "custom/test-model";

      const { config } = await loadConfig();

      expect(config.embeddingModel).toBe("custom/test-model");
    });

    it("should take precedence over config.json values", async () => {
      mockReadFile.mockResolvedValue(JSON.stringify({
        verbose: false,
        maxResults: 20,
      }));
      process.env.SMART_CODING_VERBOSE = "true";
      process.env.SMART_CODING_MAX_RESULTS = "50";
      mockDetectedTypes = [];

      const { config } = await loadConfig();

      expect(config.verbose).toBe(true);
      expect(config.maxResults).toBe(50);
    });
  });

  // ==========================================================================
  // Workspace mode
  // ==========================================================================

  describe("loadConfig() - workspace mode", () => {
    it("should use workspace directory for config path", async () => {
      const workspaceDir = "/workspace/project";
      mockReadFile.mockRejectedValue({ code: "ENOENT" });
      mockDetectedTypes = [];

      await loadConfig(workspaceDir);

      expect(mockReadFile).toHaveBeenCalledWith(
        path.join(path.resolve(workspaceDir), "config.json"),
        "utf-8"
      );
    });

    it("should set searchDirectory to workspace root", async () => {
      const workspaceDir = "/workspace/project";
      mockReadFile.mockRejectedValue({ code: "ENOENT" });
      mockDetectedTypes = [];

      const { config } = await loadConfig(workspaceDir);

      expect(config.searchDirectory).toBe(path.resolve(workspaceDir));
    });

    it("should set cacheDirectory relative to workspace", async () => {
      const workspaceDir = "/workspace/project";
      mockReadFile.mockRejectedValue({ code: "ENOENT" });
      mockDetectedTypes = [];

      const { config } = await loadConfig(workspaceDir);

      expect(config.cacheDirectory).toBe(
        path.join(path.resolve(workspaceDir), ".workspace-semantic-index-cache")
      );
    });

    it("should log workspace mode message", async () => {
      const workspaceDir = "/workspace/project";
      mockReadFile.mockRejectedValue({ code: "ENOENT" });
      mockDetectedTypes = [];

      await loadConfig(workspaceDir);

      expect(log.info).toHaveBeenCalledWith(expect.stringContaining("Workspace mode"));
    });

    it("should load config.json from workspace when exists", async () => {
      const workspaceDir = "/workspace/project";
      mockReadFile.mockResolvedValue(JSON.stringify({ verbose: true }));
      mockDetectedTypes = [];

      const { config } = await loadConfig(workspaceDir);

      expect(config.verbose).toBe(true);
    });
  });

  // ==========================================================================
  // Smart indexing integration
  // ==========================================================================

  describe("loadConfig() - smart indexing", () => {
    it("should detect project types when smartIndexing is enabled", async () => {
      mockReadFile.mockRejectedValue({ code: "ENOENT" });
      mockDetectedTypes = ["node", "typescript"];
      mockSmartPatterns = ["node_modules/", "dist/", ".next/"];

      const { config } = await loadConfig();

      expect(config.smartIndexing).toBe(true);
      expect(log.info).toHaveBeenCalledWith(expect.stringContaining("Smart indexing"));
    });

    it("should merge smart patterns with user patterns", async () => {
      mockReadFile.mockResolvedValue(JSON.stringify({
        excludePatterns: ["custom/", "temp/"],
      }));
      mockDetectedTypes = ["node"];
      mockSmartPatterns = ["node_modules/", "dist/"];

      const { config } = await loadConfig();

      expect(config.excludePatterns).toContain("node_modules/");
      expect(config.excludePatterns).toContain("dist/");
      expect(config.excludePatterns).toContain("custom/");
      expect(config.excludePatterns).toContain("temp/");
    });

    it("should skip smart indexing when disabled", async () => {
      mockReadFile.mockResolvedValue(JSON.stringify({
        smartIndexing: false,
      }));
      mockDetectedTypes = ["node"];
      mockSmartPatterns = ["should_not_appear/"];

      const { config } = await loadConfig();

      expect(config.smartIndexing).toBe(false);
      expect(config.excludePatterns).not.toContain("should_not_appear/");
    });

    it("should use default patterns when no project types detected", async () => {
      mockReadFile.mockRejectedValue({ code: "ENOENT" });
      mockDetectedTypes = [];
      mockSmartPatterns = [];

      await loadConfig();

      expect(log.info).toHaveBeenCalledWith(expect.stringContaining("No project markers detected"));
    });
  });

  // ==========================================================================
  // getConfig()
  // ==========================================================================

  describe("getConfig()", () => {
    it("should return current configuration", async () => {
      mockReadFile.mockResolvedValue(JSON.stringify({ verbose: true }));
      mockDetectedTypes = [];

      await loadConfig();
      const config = getConfig();

      expect(config.verbose).toBe(true);
    });

    it("should return same object as loadConfig result", async () => {
      mockReadFile.mockRejectedValue({ code: "ENOENT" });
      mockDetectedTypes = [];

      const { config: loaded } = await loadConfig();
      const retrieved = getConfig();

      expect(retrieved.verbose).toBe(loaded.verbose);
      expect(retrieved.enableCache).toBe(loaded.enableCache);
    });
  });

  // ==========================================================================
  // Edge cases
  // ==========================================================================

  describe("loadConfig() - edge cases", () => {
    it("should handle null values in config", async () => {
      mockReadFile.mockResolvedValue(JSON.stringify({
        embeddingDimension: null,
        verbose: null,
      }));
      mockDetectedTypes = [];

      const { config } = await loadConfig();

      expect(config.embeddingDimension).toBe(null);
      expect(config.verbose).toBe(DEFAULT_CONFIG.verbose);
    });

    it("should handle empty object config", async () => {
      mockReadFile.mockResolvedValue(JSON.stringify({}));
      mockDetectedTypes = [];

      const { config } = await loadConfig();

      expect(config.enableCache).toBe(DEFAULT_CONFIG.enableCache);
      expect(config.verbose).toBe(DEFAULT_CONFIG.verbose);
    });

    it("should handle NaN in numeric fields", async () => {
      mockReadFile.mockResolvedValue(JSON.stringify({
        maxResults: NaN,
      }));
      mockDetectedTypes = [];

      const { config } = await loadConfig();

      expect(config.maxResults).toBe(DEFAULT_CONFIG.maxResults);
    });

    it("should handle array instead of object", async () => {
      mockReadFile.mockResolvedValue(JSON.stringify([1, 2, 3]));
      mockDetectedTypes = [];

      const { config } = await loadConfig();

      expect(config.enableCache).toBe(DEFAULT_CONFIG.enableCache);
    });

    it("should handle very large numbers", async () => {
      mockReadFile.mockResolvedValue(JSON.stringify({
        maxFileSize: Number.MAX_SAFE_INTEGER,
      }));
      mockDetectedTypes = [];

      const { config, warnings } = await loadConfig();

      expect(config.maxFileSize).toBe(DEFAULT_CONFIG.maxFileSize);
      expect(warnings.some(w => w.includes("maxFileSize") && w.includes("above maximum"))).toBe(true);
    });

    it("should handle negative numbers", async () => {
      mockReadFile.mockResolvedValue(JSON.stringify({
        maxResults: -5,
      }));
      mockDetectedTypes = [];

      const { config, warnings } = await loadConfig();

      expect(config.maxResults).toBe(DEFAULT_CONFIG.maxResults);
      expect(warnings.some(w => w.includes("maxResults") && w.includes("below minimum"))).toBe(true);
    });

    it("should handle special float values", async () => {
      mockReadFile.mockResolvedValue(JSON.stringify({
        semanticWeight: Infinity,
      }));
      mockDetectedTypes = [];

      const { config } = await loadConfig();

      expect(config.semanticWeight).toBe(DEFAULT_CONFIG.semanticWeight);
    });

    it("should handle multiple validation errors gracefully", async () => {
      mockReadFile.mockResolvedValue(JSON.stringify({
        verbose: "not_a_boolean",
        maxResults: "not_a_number",
        device: "invalid_device",
        maxFileSize: -1,
        unknownKey: "value",
      }));
      mockDetectedTypes = [];

      const { config, warnings } = await loadConfig();

      expect(config.verbose).toBe(DEFAULT_CONFIG.verbose);
      expect(config.maxResults).toBe(DEFAULT_CONFIG.maxResults);
      expect(config.device).toBe(DEFAULT_CONFIG.device);
      expect(config.maxFileSize).toBe(DEFAULT_CONFIG.maxFileSize);
      expect(warnings.length).toBeGreaterThanOrEqual(4);
    });
  });
});
