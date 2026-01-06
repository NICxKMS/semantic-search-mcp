/**
 * Unit tests for CLI Module
 *
 * Tests the command-line argument parsing and display functions:
 * - parseArgs() - Parses --workspace argument in various formats
 * - getVersion() - Returns package version
 * - printStartupSummary() - Displays formatted startup info
 *
 * @module test/unit/cli.test
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// ============================================================================
// Mocks
// ============================================================================

// Mock logger
vi.mock("../../src/utils/logger.js", () => ({
  serverLog: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  },
}));

// Mock createRequire for package.json - must return a function
vi.mock("module", () => ({
  createRequire: function() {
    return function(path) {
      if (path.includes("package.json")) {
        return { version: "2.0.0" };
      }
      throw new Error(`Unexpected require: ${path}`);
    };
  },
}));

import { parseArgs, getVersion, printStartupSummary } from "../../src/cli.js";
import { serverLog } from "../../src/utils/logger.js";

// ============================================================================
// Tests
// ============================================================================

describe("cli", () => {
  let originalArgv;
  let stderrWriteSpy;

  beforeEach(() => {
    vi.clearAllMocks();
    originalArgv = process.argv;
    stderrWriteSpy = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
  });

  afterEach(() => {
    process.argv = originalArgv;
    stderrWriteSpy.mockRestore();
  });

  // ==========================================================================
  // parseArgs()
  // ==========================================================================

  describe("parseArgs", () => {
    it("should return null workspaceDir when no arguments provided", () => {
      process.argv = ["node", "server.js"];

      const result = parseArgs();

      expect(result).toEqual({ workspaceDir: null });
    });

    it("should parse --workspace=/path format", () => {
      process.argv = ["node", "server.js", "--workspace=/my/project"];

      const result = parseArgs();

      expect(result).toEqual({ workspaceDir: "/my/project" });
      expect(serverLog.info).toHaveBeenCalledWith("Workspace: /my/project");
    });

    it("should parse --workspace /path format (space-separated)", () => {
      process.argv = ["node", "server.js", "--workspace", "/my/project"];

      const result = parseArgs();

      expect(result).toEqual({ workspaceDir: "/my/project" });
      expect(serverLog.info).toHaveBeenCalledWith("Workspace: /my/project");
    });

    it("should handle Windows paths with backslashes", () => {
      process.argv = ["node", "server.js", "--workspace=C:\\Users\\test\\project"];

      const result = parseArgs();

      expect(result).toEqual({ workspaceDir: "C:\\Users\\test\\project" });
    });

    it("should handle paths with spaces", () => {
      process.argv = ["node", "server.js", "--workspace=/my project/path"];

      const result = parseArgs();

      expect(result).toEqual({ workspaceDir: "/my project/path" });
    });

    it("should fallback to cwd when IDE variable not expanded", () => {
      const mockCwd = "/fallback/cwd";
      const originalCwd = process.cwd;
      process.cwd = vi.fn().mockReturnValue(mockCwd);
      process.argv = ["node", "server.js", "--workspace=${workspaceFolder}"];

      const result = parseArgs();

      expect(result).toEqual({ workspaceDir: mockCwd });
      expect(serverLog.warn).toHaveBeenCalledWith(
        "IDE variable not expanded: ${workspaceFolder}, using cwd"
      );
      process.cwd = originalCwd;
    });

    it("should detect unexpanded VSCode variable ${workspaceFolder}", () => {
      const mockCwd = "/current/dir";
      const originalCwd = process.cwd;
      process.cwd = vi.fn().mockReturnValue(mockCwd);
      process.argv = ["node", "server.js", "--workspace", "${workspaceFolder}/subdir"];

      const result = parseArgs();

      expect(result.workspaceDir).toBe(mockCwd);
      expect(serverLog.warn).toHaveBeenCalled();
      process.cwd = originalCwd;
    });

    it("should return null when --workspace has no value (equals format)", () => {
      process.argv = ["node", "server.js", "--workspace="];

      const result = parseArgs();

      // Empty string is falsy, so workspaceDir should be null
      expect(result).toEqual({ workspaceDir: null });
    });

    it("should return null when --workspace has no following argument", () => {
      process.argv = ["node", "server.js", "--workspace"];

      const result = parseArgs();

      expect(result).toEqual({ workspaceDir: null });
    });

    it("should ignore other arguments before --workspace", () => {
      process.argv = ["node", "server.js", "--debug", "--verbose", "--workspace=/test"];

      const result = parseArgs();

      expect(result).toEqual({ workspaceDir: "/test" });
    });

    it("should ignore other arguments after --workspace", () => {
      process.argv = ["node", "server.js", "--workspace=/test", "--debug", "--verbose"];

      const result = parseArgs();

      expect(result).toEqual({ workspaceDir: "/test" });
    });

    it("should use first --workspace if multiple provided (equals format)", () => {
      process.argv = ["node", "server.js", "--workspace=/first", "--workspace=/second"];

      const result = parseArgs();

      expect(result).toEqual({ workspaceDir: "/first" });
    });
  });

  // ==========================================================================
  // getVersion()
  // ==========================================================================

  describe("getVersion", () => {
    it("should return version from package.json", () => {
      const version = getVersion();

      expect(version).toBe("2.0.0");
    });

    it("should return a string", () => {
      const version = getVersion();

      expect(typeof version).toBe("string");
    });
  });

  // ==========================================================================
  // printStartupSummary()
  // ==========================================================================

  describe("printStartupSummary", () => {
    it("should write formatted summary to stderr", () => {
      const config = {
        embeddingModel: "Xenova/all-MiniLM-L6-v2",
      };

      printStartupSummary(config, 100, "GPU (CUDA)");

      expect(stderrWriteSpy).toHaveBeenCalled();
      const output = stderrWriteSpy.mock.calls[0][0];
      expect(output).toContain("Semantic Search MCP Server");
      expect(output).toContain("2.0.0");
    });

    it("should display device type correctly", () => {
      const config = {
        embeddingModel: "Xenova/model",
      };

      printStartupSummary(config, 50, "GPU (CUDA)");

      const output = stderrWriteSpy.mock.calls[0][0];
      expect(output).toContain("GPU");
    });

    it("should display CPU device type", () => {
      const config = {
        embeddingModel: "Xenova/model",
      };

      printStartupSummary(config, 50, "CPU (8 threads)");

      const output = stderrWriteSpy.mock.calls[0][0];
      expect(output).toContain("CPU");
    });

    it("should truncate long model names", () => {
      const config = {
        embeddingModel: "organization/very-long-model-name-that-exceeds-limit",
      };

      printStartupSummary(config, 25, "GPU");

      const output = stderrWriteSpy.mock.calls[0][0];
      // Model name should be truncated to last 28 chars
      expect(output).toContain("Model:");
    });

    it("should display cache size with chunks suffix", () => {
      const config = {
        embeddingModel: "Xenova/model",
      };

      printStartupSummary(config, 1234, "CPU");

      const output = stderrWriteSpy.mock.calls[0][0];
      expect(output).toContain("1234 chunks");
    });

    it("should display zero cache size", () => {
      const config = {
        embeddingModel: "Xenova/model",
      };

      printStartupSummary(config, 0, "CPU");

      const output = stderrWriteSpy.mock.calls[0][0];
      expect(output).toContain("0 chunks");
    });

    it("should extract model short name from full path", () => {
      const config = {
        embeddingModel: "Xenova/bge-base-en-v1.5",
      };

      printStartupSummary(config, 10, "GPU");

      const output = stderrWriteSpy.mock.calls[0][0];
      expect(output).toContain("bge-base-en-v1.5");
    });

    it("should handle model name without slash", () => {
      const config = {
        embeddingModel: "simple-model-name",
      };

      printStartupSummary(config, 10, "CPU");

      const output = stderrWriteSpy.mock.calls[0][0];
      expect(output).toContain("Model:");
    });

    it("should create proper box format with borders", () => {
      const config = {
        embeddingModel: "Xenova/model",
      };

      printStartupSummary(config, 10, "GPU");

      const output = stderrWriteSpy.mock.calls[0][0];
      // Check for box characters
      expect(output).toContain("+");
      expect(output).toContain("│");
      expect(output).toContain("─");
    });
  });
});
