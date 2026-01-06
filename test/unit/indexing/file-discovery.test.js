/**
 * Unit tests for FileDiscovery
 * 
 * Tests:
 * - Constructor initialization
 * - loadIgnorePatterns() - pattern loading and compilation
 * - isIgnored() - path filtering
 * - discover() - file discovery with fdir
 * - Edge cases (missing .gitignore, pattern extraction)
 * 
 * @module test/unit/indexing/file-discovery.test
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// Mock fs/promises
vi.mock("fs/promises", () => ({
  default: {
    readFile: vi.fn()
  }
}));

// Mock fdir - must be a constructor class
const mockFdirApi = {
  withFullPaths: vi.fn(),
  exclude: vi.fn(),
  filter: vi.fn(),
  crawl: vi.fn(),
  withPromise: vi.fn()
};

// Setup chaining
mockFdirApi.withFullPaths.mockReturnValue(mockFdirApi);
mockFdirApi.exclude.mockReturnValue(mockFdirApi);
mockFdirApi.filter.mockReturnValue(mockFdirApi);
mockFdirApi.crawl.mockReturnValue(mockFdirApi);
mockFdirApi.withPromise.mockResolvedValue([]);

vi.mock("fdir", () => {
  return {
    fdir: class MockFdir {
      withFullPaths() { return mockFdirApi.withFullPaths(); }
      exclude(fn) { return mockFdirApi.exclude(fn); }
      filter(fn) { return mockFdirApi.filter(fn); }
      crawl(dir) { return mockFdirApi.crawl(dir); }
      withPromise() { return mockFdirApi.withPromise(); }
    }
  };
});

// Mock ignore package
const mockIgnoreInstance = {
  add: vi.fn(),
  ignores: vi.fn()
};
mockIgnoreInstance.add.mockReturnValue(mockIgnoreInstance);
mockIgnoreInstance.ignores.mockReturnValue(false);

vi.mock("ignore", () => ({
  default: vi.fn(() => mockIgnoreInstance)
}));

// Mock logger to avoid noise in tests
vi.mock("../../../src/utils/logger.js", () => ({
  indexerLog: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn()
  }
}));

import fs from "fs/promises";
import ignore from "ignore";
import { FileDiscovery } from "../../../src/indexing/file-discovery.js";
import { indexerLog } from "../../../src/utils/logger.js";

describe("FileDiscovery", () => {
  let discovery;
  let mockConfig;

  beforeEach(() => {
    vi.clearAllMocks();
    
    // Reset mock implementations
    mockFdirApi.withFullPaths.mockReturnValue(mockFdirApi);
    mockFdirApi.exclude.mockReturnValue(mockFdirApi);
    mockFdirApi.filter.mockReturnValue(mockFdirApi);
    mockFdirApi.crawl.mockReturnValue(mockFdirApi);
    mockFdirApi.withPromise.mockResolvedValue([]);
    
    mockIgnoreInstance.add.mockReturnValue(mockIgnoreInstance);
    mockIgnoreInstance.ignores.mockReturnValue(false);

    mockConfig = {
      searchDirectory: "/test/project",
      fileExtensions: ["js", "ts", "py"],
      excludePatterns: ["node_modules/", "dist/", "*.test.js"],
      verbose: false
    };

    discovery = new FileDiscovery(mockConfig);
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  // ============ Constructor Tests ============

  describe("constructor", () => {
    it("should initialize with config", () => {
      expect(discovery.config).toBe(mockConfig);
    });

    it("should initialize ignore patterns as null", () => {
      expect(discovery.ig).toBeNull();
    });

    it("should initialize extensions as null", () => {
      expect(discovery.extensions).toBeNull();
    });

    it("should initialize excludeDirs as null", () => {
      expect(discovery.excludeDirs).toBeNull();
    });
  });

  // ============ loadIgnorePatterns Tests ============

  describe("loadIgnorePatterns", () => {
    it("should build extension filter from config", async () => {
      fs.readFile.mockRejectedValue(new Error("ENOENT"));
      
      await discovery.loadIgnorePatterns();
      
      expect(discovery.extensions).toBeInstanceOf(Set);
      expect(discovery.extensions.has(".js")).toBe(true);
      expect(discovery.extensions.has(".ts")).toBe(true);
      expect(discovery.extensions.has(".py")).toBe(true);
    });

    it("should create ignore instance and add exclude patterns", async () => {
      fs.readFile.mockRejectedValue(new Error("ENOENT"));
      
      await discovery.loadIgnorePatterns();
      
      expect(ignore).toHaveBeenCalled();
      expect(mockIgnoreInstance.add).toHaveBeenCalledWith(mockConfig.excludePatterns);
    });

    it("should always add cache directory to ignore patterns", async () => {
      fs.readFile.mockRejectedValue(new Error("ENOENT"));
      
      await discovery.loadIgnorePatterns();
      
      expect(mockIgnoreInstance.add).toHaveBeenCalledWith(".workspace-semantic-index-cache/");
    });

    it("should load .gitignore if it exists", async () => {
      const gitignoreContent = "*.log\nbuild/\n.env";
      fs.readFile.mockResolvedValue(gitignoreContent);
      
      await discovery.loadIgnorePatterns();
      
      expect(fs.readFile).toHaveBeenCalledWith(
        expect.stringContaining(".gitignore"),
        "utf-8"
      );
      expect(mockIgnoreInstance.add).toHaveBeenCalledWith(gitignoreContent);
    });

    it("should handle missing .gitignore gracefully", async () => {
      fs.readFile.mockRejectedValue(new Error("ENOENT"));
      
      await expect(discovery.loadIgnorePatterns()).resolves.not.toThrow();
      
      expect(discovery.ig).toBeDefined();
    });

    it("should log when verbose and .gitignore is loaded", async () => {
      mockConfig.verbose = true;
      discovery = new FileDiscovery(mockConfig);
      fs.readFile.mockResolvedValue("*.log");
      
      await discovery.loadIgnorePatterns();
      
      expect(indexerLog.info).toHaveBeenCalledWith("Loaded .gitignore patterns");
    });

    it("should log pattern count when verbose", async () => {
      mockConfig.verbose = true;
      discovery = new FileDiscovery(mockConfig);
      fs.readFile.mockRejectedValue(new Error("ENOENT"));
      
      await discovery.loadIgnorePatterns();
      
      expect(indexerLog.info).toHaveBeenCalledWith(
        expect.stringContaining("exclude patterns")
      );
    });

    it("should build excludeDirs set with default directories", async () => {
      fs.readFile.mockRejectedValue(new Error("ENOENT"));
      
      await discovery.loadIgnorePatterns();
      
      expect(discovery.excludeDirs).toBeInstanceOf(Set);
      expect(discovery.excludeDirs.has("node_modules")).toBe(true);
      expect(discovery.excludeDirs.has(".git")).toBe(true);
      expect(discovery.excludeDirs.has("dist")).toBe(true);
      expect(discovery.excludeDirs.has("build")).toBe(true);
      expect(discovery.excludeDirs.has(".cache")).toBe(true);
      expect(discovery.excludeDirs.has("__pycache__")).toBe(true);
    });

    it("should extract directory names from config patterns", async () => {
      mockConfig.excludePatterns = ["custom_dir/", "another_dir"];
      discovery = new FileDiscovery(mockConfig);
      fs.readFile.mockRejectedValue(new Error("ENOENT"));
      
      await discovery.loadIgnorePatterns();
      
      expect(discovery.excludeDirs.has("custom_dir")).toBe(true);
      expect(discovery.excludeDirs.has("another_dir")).toBe(true);
    });

    it("should not extract complex patterns as directory names", async () => {
      mockConfig.excludePatterns = ["*.test.js", "**/*.min.js", "src/**/temp"];
      discovery = new FileDiscovery(mockConfig);
      fs.readFile.mockRejectedValue(new Error("ENOENT"));
      
      await discovery.loadIgnorePatterns();
      
      // These patterns should not be extracted as directory names
      expect(discovery.excludeDirs.has("*.test.js")).toBe(false);
      expect(discovery.excludeDirs.has("**/*.min.js")).toBe(false);
    });
  });

  // ============ isIgnored Tests ============

  describe("isIgnored", () => {
    it("should return false when ignore patterns not loaded", () => {
      expect(discovery.isIgnored("some/path.js")).toBe(false);
    });

    it("should delegate to ignore instance when loaded", async () => {
      fs.readFile.mockRejectedValue(new Error("ENOENT"));
      await discovery.loadIgnorePatterns();
      
      mockIgnoreInstance.ignores.mockReturnValue(true);
      
      expect(discovery.isIgnored("node_modules/test.js")).toBe(true);
      expect(mockIgnoreInstance.ignores).toHaveBeenCalledWith("node_modules/test.js");
    });

    it("should return false for non-ignored paths", async () => {
      fs.readFile.mockRejectedValue(new Error("ENOENT"));
      await discovery.loadIgnorePatterns();
      
      mockIgnoreInstance.ignores.mockReturnValue(false);
      
      expect(discovery.isIgnored("src/index.js")).toBe(false);
    });
  });

  // ============ discover Tests ============

  describe("discover", () => {
    it("should load ignore patterns if not already loaded", async () => {
      fs.readFile.mockRejectedValue(new Error("ENOENT"));
      mockFdirApi.withPromise.mockResolvedValue([]);
      
      await discovery.discover();
      
      expect(discovery.ig).not.toBeNull();
      expect(discovery.extensions).not.toBeNull();
    });

    it("should not reload patterns if already loaded", async () => {
      fs.readFile.mockRejectedValue(new Error("ENOENT"));
      await discovery.loadIgnorePatterns();
      vi.clearAllMocks();
      
      await discovery.discover();
      
      expect(ignore).not.toHaveBeenCalled();
    });

    it("should configure fdir with full paths", async () => {
      fs.readFile.mockRejectedValue(new Error("ENOENT"));
      mockFdirApi.withPromise.mockResolvedValue([]);
      
      await discovery.discover();
      
      expect(mockFdirApi.withFullPaths).toHaveBeenCalled();
    });

    it("should configure fdir with directory exclusion", async () => {
      fs.readFile.mockRejectedValue(new Error("ENOENT"));
      mockFdirApi.withPromise.mockResolvedValue([]);
      
      await discovery.discover();
      
      expect(mockFdirApi.exclude).toHaveBeenCalledWith(expect.any(Function));
    });

    it("should configure fdir with file filter", async () => {
      fs.readFile.mockRejectedValue(new Error("ENOENT"));
      mockFdirApi.withPromise.mockResolvedValue([]);
      
      await discovery.discover();
      
      expect(mockFdirApi.filter).toHaveBeenCalledWith(expect.any(Function));
    });

    it("should crawl the configured search directory", async () => {
      fs.readFile.mockRejectedValue(new Error("ENOENT"));
      mockFdirApi.withPromise.mockResolvedValue([]);
      
      await discovery.discover();
      
      expect(mockFdirApi.crawl).toHaveBeenCalledWith(mockConfig.searchDirectory);
    });

    it("should return discovered files", async () => {
      const mockFiles = [
        "/test/project/src/index.js",
        "/test/project/src/utils.ts",
        "/test/project/lib/main.py"
      ];
      fs.readFile.mockRejectedValue(new Error("ENOENT"));
      mockFdirApi.withPromise.mockResolvedValue(mockFiles);
      
      const result = await discovery.discover();
      
      expect(result).toEqual(mockFiles);
    });

    it("should log discovery results", async () => {
      const mockFiles = ["/test/file1.js", "/test/file2.js"];
      fs.readFile.mockRejectedValue(new Error("ENOENT"));
      mockFdirApi.withPromise.mockResolvedValue(mockFiles);
      
      await discovery.discover();
      
      expect(indexerLog.info).toHaveBeenCalledWith(
        expect.stringMatching(/File discovery: 2 files/)
      );
    });

    it("should return empty array when no files found", async () => {
      fs.readFile.mockRejectedValue(new Error("ENOENT"));
      mockFdirApi.withPromise.mockResolvedValue([]);
      
      const result = await discovery.discover();
      
      expect(result).toEqual([]);
    });
  });

  // ============ Filter Function Tests ============

  describe("fdir filter function", () => {
    let filterFn;
    let excludeFn;

    beforeEach(async () => {
      fs.readFile.mockRejectedValue(new Error("ENOENT"));
      mockFdirApi.withPromise.mockResolvedValue([]);
      
      // Capture the filter and exclude functions passed to fdir
      mockFdirApi.filter.mockImplementation((fn) => {
        filterFn = fn;
        return mockFdirApi;
      });
      mockFdirApi.exclude.mockImplementation((fn) => {
        excludeFn = fn;
        return mockFdirApi;
      });
      
      await discovery.discover();
    });

    it("should exclude directories in excludeDirs set", () => {
      expect(excludeFn("node_modules")).toBe(true);
      expect(excludeFn(".git")).toBe(true);
      expect(excludeFn("dist")).toBe(true);
    });

    it("should not exclude regular directories", () => {
      expect(excludeFn("src")).toBe(false);
      expect(excludeFn("lib")).toBe(false);
      expect(excludeFn("components")).toBe(false);
    });

    it("should filter by file extension", () => {
      mockIgnoreInstance.ignores.mockReturnValue(false);
      
      // Matching extensions
      expect(filterFn("/test/project/src/index.js")).toBe(true);
      expect(filterFn("/test/project/src/types.ts")).toBe(true);
      expect(filterFn("/test/project/lib/main.py")).toBe(true);
    });

    it("should reject files with non-matching extensions", () => {
      mockIgnoreInstance.ignores.mockReturnValue(false);
      
      expect(filterFn("/test/project/readme.md")).toBe(false);
      expect(filterFn("/test/project/styles.css")).toBe(false);
      expect(filterFn("/test/project/data.json")).toBe(false);
    });

    it("should reject files matching ignore patterns", () => {
      mockIgnoreInstance.ignores.mockReturnValue(true);
      
      expect(filterFn("/test/project/node_modules/pkg/index.js")).toBe(false);
    });

    it("should accept files not matching ignore patterns", () => {
      mockIgnoreInstance.ignores.mockReturnValue(false);
      
      expect(filterFn("/test/project/src/index.js")).toBe(true);
    });
  });

  // ============ Edge Cases ============

  describe("edge cases", () => {
    it("should handle empty file extensions array", async () => {
      mockConfig.fileExtensions = [];
      discovery = new FileDiscovery(mockConfig);
      fs.readFile.mockRejectedValue(new Error("ENOENT"));
      
      await discovery.loadIgnorePatterns();
      
      expect(discovery.extensions).toBeInstanceOf(Set);
      expect(discovery.extensions.size).toBe(0);
    });

    it("should handle empty exclude patterns array", async () => {
      mockConfig.excludePatterns = [];
      discovery = new FileDiscovery(mockConfig);
      fs.readFile.mockRejectedValue(new Error("ENOENT"));
      
      await discovery.loadIgnorePatterns();
      
      expect(mockIgnoreInstance.add).toHaveBeenCalledWith([]);
    });

    it("should handle Windows-style paths", async () => {
      mockConfig.searchDirectory = "C:\\Users\\test\\project";
      discovery = new FileDiscovery(mockConfig);
      fs.readFile.mockRejectedValue(new Error("ENOENT"));
      mockFdirApi.withPromise.mockResolvedValue([]);
      
      await discovery.discover();
      
      expect(mockFdirApi.crawl).toHaveBeenCalledWith("C:\\Users\\test\\project");
    });

    it("should handle multiple discover calls", async () => {
      fs.readFile.mockRejectedValue(new Error("ENOENT"));
      mockFdirApi.withPromise.mockResolvedValue(["/test/file.js"]);
      
      const result1 = await discovery.discover();
      const result2 = await discovery.discover();
      
      expect(result1).toEqual(["/test/file.js"]);
      expect(result2).toEqual(["/test/file.js"]);
    });

    it("should handle file extensions with dots", async () => {
      mockConfig.fileExtensions = ["spec.js", "test.ts"];
      discovery = new FileDiscovery(mockConfig);
      fs.readFile.mockRejectedValue(new Error("ENOENT"));
      
      await discovery.loadIgnorePatterns();
      
      // Note: The implementation adds a dot prefix
      expect(discovery.extensions.has(".spec.js")).toBe(true);
      expect(discovery.extensions.has(".test.ts")).toBe(true);
    });

    it("should handle special characters in .gitignore", async () => {
      const gitignoreContent = "*.log\n# comment\n\n!important.log";
      fs.readFile.mockResolvedValue(gitignoreContent);
      
      await discovery.loadIgnorePatterns();
      
      expect(mockIgnoreInstance.add).toHaveBeenCalledWith(gitignoreContent);
    });
  });

  // ============ Integration Scenarios ============

  describe("integration scenarios", () => {
    it("should handle typical project structure discovery", async () => {
      const projectFiles = [
        "/test/project/src/index.js",
        "/test/project/src/components/Button.js",
        "/test/project/lib/utils.ts",
        "/test/project/scripts/build.py"
      ];
      
      fs.readFile.mockResolvedValue("*.log\n.env");
      mockFdirApi.withPromise.mockResolvedValue(projectFiles);
      
      const result = await discovery.discover();
      
      expect(result).toEqual(projectFiles);
      expect(result.length).toBe(4);
    });

    it("should properly chain fdir API calls", async () => {
      fs.readFile.mockRejectedValue(new Error("ENOENT"));
      mockFdirApi.withPromise.mockResolvedValue([]);
      
      await discovery.discover();
      
      // Verify the call chain order
      expect(mockFdirApi.withFullPaths).toHaveBeenCalled();
      expect(mockFdirApi.exclude).toHaveBeenCalled();
      expect(mockFdirApi.filter).toHaveBeenCalled();
      expect(mockFdirApi.crawl).toHaveBeenCalled();
      expect(mockFdirApi.withPromise).toHaveBeenCalled();
    });
  });
});
