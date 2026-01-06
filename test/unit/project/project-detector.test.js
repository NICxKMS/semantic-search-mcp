/**
 * Unit tests for ProjectDetector class
 * 
 * Tests project type detection and smart ignore pattern generation including:
 * - Detecting exact marker files (package.json, pom.xml, etc.)
 * - Detecting wildcard patterns (*.csproj, *.sln)
 * - Handling missing files gracefully
 * - Generating smart ignore patterns based on detected types
 * - Summary generation
 * 
 * @module test/unit/project/project-detector.test
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import path from "path";

// ============================================================================
// Mock State Containers
// ============================================================================

let mockAccess;
let mockReaddir;

// Mock fs/promises
vi.mock("fs/promises", () => ({
  default: {
    get access() { return mockAccess; },
    get readdir() { return mockReaddir; },
  },
}));

// Mock logger
vi.mock("../../../src/utils/logger.js", () => ({
  detectorLog: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  },
}));

// Import after mocks are set up
import { ProjectDetector } from "../../../src/project/detector.js";
import { IGNORE_PATTERNS, FILE_TYPE_MAP } from "../../../src/project/ignore-patterns.js";

describe("ProjectDetector", () => {
  const testDir = "/test/project";

  beforeEach(() => {
    vi.clearAllMocks();
    mockAccess = vi.fn();
    mockReaddir = vi.fn();
  });

  // ==========================================================================
  // Constructor
  // ==========================================================================

  describe("constructor", () => {
    it("should initialize with search directory", () => {
      const detector = new ProjectDetector(testDir);
      expect(detector.searchDirectory).toBe(testDir);
    });

    it("should initialize with empty detectedTypes set", () => {
      const detector = new ProjectDetector(testDir);
      expect(detector.detectedTypes).toBeInstanceOf(Set);
      expect(detector.detectedTypes.size).toBe(0);
    });
  });

  // ==========================================================================
  // detectProjectTypes
  // ==========================================================================

  describe("detectProjectTypes", () => {
    it("should detect JavaScript project from package.json", async () => {
      mockAccess.mockImplementation(async (filePath) => {
        if (filePath === path.join(testDir, "package.json")) {
          return; // File exists
        }
        throw new Error("ENOENT");
      });
      mockReaddir.mockResolvedValue([]);

      const detector = new ProjectDetector(testDir);
      const types = await detector.detectProjectTypes();

      expect(types).toContain("javascript");
    });

    it("should detect Python project from requirements.txt", async () => {
      mockAccess.mockImplementation(async (filePath) => {
        if (filePath === path.join(testDir, "requirements.txt")) {
          return;
        }
        throw new Error("ENOENT");
      });
      mockReaddir.mockResolvedValue([]);

      const detector = new ProjectDetector(testDir);
      const types = await detector.detectProjectTypes();

      expect(types).toContain("python");
    });

    it("should detect Python project from pyproject.toml", async () => {
      mockAccess.mockImplementation(async (filePath) => {
        if (filePath === path.join(testDir, "pyproject.toml")) {
          return;
        }
        throw new Error("ENOENT");
      });
      mockReaddir.mockResolvedValue([]);

      const detector = new ProjectDetector(testDir);
      const types = await detector.detectProjectTypes();

      expect(types).toContain("python");
    });

    it("should detect Java project from pom.xml", async () => {
      mockAccess.mockImplementation(async (filePath) => {
        if (filePath === path.join(testDir, "pom.xml")) {
          return;
        }
        throw new Error("ENOENT");
      });
      mockReaddir.mockResolvedValue([]);

      const detector = new ProjectDetector(testDir);
      const types = await detector.detectProjectTypes();

      expect(types).toContain("java");
    });

    it("should detect Go project from go.mod", async () => {
      mockAccess.mockImplementation(async (filePath) => {
        if (filePath === path.join(testDir, "go.mod")) {
          return;
        }
        throw new Error("ENOENT");
      });
      mockReaddir.mockResolvedValue([]);

      const detector = new ProjectDetector(testDir);
      const types = await detector.detectProjectTypes();

      expect(types).toContain("go");
    });

    it("should detect Rust project from Cargo.toml", async () => {
      mockAccess.mockImplementation(async (filePath) => {
        if (filePath === path.join(testDir, "Cargo.toml")) {
          return;
        }
        throw new Error("ENOENT");
      });
      mockReaddir.mockResolvedValue([]);

      const detector = new ProjectDetector(testDir);
      const types = await detector.detectProjectTypes();

      expect(types).toContain("rust");
    });

    it("should detect Ruby project from Gemfile", async () => {
      mockAccess.mockImplementation(async (filePath) => {
        if (filePath === path.join(testDir, "Gemfile")) {
          return;
        }
        throw new Error("ENOENT");
      });
      mockReaddir.mockResolvedValue([]);

      const detector = new ProjectDetector(testDir);
      const types = await detector.detectProjectTypes();

      expect(types).toContain("ruby");
    });

    it("should detect PHP project from composer.json", async () => {
      mockAccess.mockImplementation(async (filePath) => {
        if (filePath === path.join(testDir, "composer.json")) {
          return;
        }
        throw new Error("ENOENT");
      });
      mockReaddir.mockResolvedValue([]);

      const detector = new ProjectDetector(testDir);
      const types = await detector.detectProjectTypes();

      expect(types).toContain("php");
    });

    it("should detect iOS project from Podfile", async () => {
      mockAccess.mockImplementation(async (filePath) => {
        if (filePath === path.join(testDir, "Podfile")) {
          return;
        }
        throw new Error("ENOENT");
      });
      mockReaddir.mockResolvedValue([]);

      const detector = new ProjectDetector(testDir);
      const types = await detector.detectProjectTypes();

      expect(types).toContain("ios");
    });

    it("should detect Android project from build.gradle", async () => {
      mockAccess.mockImplementation(async (filePath) => {
        if (filePath === path.join(testDir, "build.gradle")) {
          return;
        }
        throw new Error("ENOENT");
      });
      mockReaddir.mockResolvedValue([]);

      const detector = new ProjectDetector(testDir);
      const types = await detector.detectProjectTypes();

      expect(types).toContain("android");
    });

    it("should detect multiple project types", async () => {
      mockAccess.mockImplementation(async (filePath) => {
        const existingFiles = [
          path.join(testDir, "package.json"),
          path.join(testDir, "requirements.txt"),
        ];
        if (existingFiles.includes(filePath)) {
          return;
        }
        throw new Error("ENOENT");
      });
      mockReaddir.mockResolvedValue([]);

      const detector = new ProjectDetector(testDir);
      const types = await detector.detectProjectTypes();

      expect(types).toContain("javascript");
      expect(types).toContain("python");
      expect(types.length).toBeGreaterThanOrEqual(2);
    });

    it("should return empty array when no marker files found", async () => {
      mockAccess.mockRejectedValue(new Error("ENOENT"));
      mockReaddir.mockResolvedValue([]);

      const detector = new ProjectDetector(testDir);
      const types = await detector.detectProjectTypes();

      expect(types).toEqual([]);
    });

    it("should handle access errors gracefully", async () => {
      mockAccess.mockRejectedValue(new Error("EACCES"));
      mockReaddir.mockResolvedValue([]);

      const detector = new ProjectDetector(testDir);
      const types = await detector.detectProjectTypes();

      expect(types).toEqual([]);
    });
  });

  // ==========================================================================
  // detectWithWildcard (*.csproj, *.sln patterns)
  // ==========================================================================

  describe("detectWithWildcard", () => {
    it("should detect .NET project from .csproj files", async () => {
      mockAccess.mockRejectedValue(new Error("ENOENT"));
      mockReaddir.mockResolvedValue(["MyApp.csproj", "README.md"]);

      const detector = new ProjectDetector(testDir);
      const types = await detector.detectProjectTypes();

      expect(types).toContain("dotnet");
    });

    it("should detect .NET project from .sln files", async () => {
      mockAccess.mockRejectedValue(new Error("ENOENT"));
      mockReaddir.mockResolvedValue(["MySolution.sln", "src/"]);

      const detector = new ProjectDetector(testDir);
      const types = await detector.detectProjectTypes();

      expect(types).toContain("dotnet");
    });

    it("should only add project type once for multiple matching files", async () => {
      mockAccess.mockRejectedValue(new Error("ENOENT"));
      mockReaddir.mockResolvedValue([
        "Project1.csproj",
        "Project2.csproj",
        "Solution.sln",
      ]);

      const detector = new ProjectDetector(testDir);
      const types = await detector.detectProjectTypes();

      const dotnetCount = types.filter((t) => t === "dotnet").length;
      expect(dotnetCount).toBe(1);
    });

    it("should handle directory read errors gracefully", async () => {
      mockAccess.mockRejectedValue(new Error("ENOENT"));
      mockReaddir.mockRejectedValue(new Error("EACCES"));

      const detector = new ProjectDetector(testDir);
      const types = await detector.detectProjectTypes();

      // Should not throw, just return empty/partial results
      expect(Array.isArray(types)).toBe(true);
    });

    it("should not match partial filenames", async () => {
      mockAccess.mockRejectedValue(new Error("ENOENT"));
      mockReaddir.mockResolvedValue(["notacsproj.txt", "csproj.backup"]);

      const detector = new ProjectDetector(testDir);
      const types = await detector.detectProjectTypes();

      expect(types).not.toContain("dotnet");
    });
  });

  // ==========================================================================
  // getSmartIgnorePatterns
  // ==========================================================================

  describe("getSmartIgnorePatterns", () => {
    it("should always include common patterns", () => {
      const detector = new ProjectDetector(testDir);
      const patterns = detector.getSmartIgnorePatterns();

      // Should include common patterns
      expect(patterns).toContain(".git/");
      expect(patterns).toContain(".DS_Store");
    });

    it("should include JavaScript patterns when JavaScript detected", async () => {
      mockAccess.mockImplementation(async (filePath) => {
        if (filePath === path.join(testDir, "package.json")) {
          return;
        }
        throw new Error("ENOENT");
      });
      mockReaddir.mockResolvedValue([]);

      const detector = new ProjectDetector(testDir);
      await detector.detectProjectTypes();
      const patterns = detector.getSmartIgnorePatterns();

      expect(patterns).toContain("node_modules/");
      expect(patterns).toContain("dist/");
    });

    it("should include Python patterns when Python detected", async () => {
      mockAccess.mockImplementation(async (filePath) => {
        if (filePath === path.join(testDir, "requirements.txt")) {
          return;
        }
        throw new Error("ENOENT");
      });
      mockReaddir.mockResolvedValue([]);

      const detector = new ProjectDetector(testDir);
      await detector.detectProjectTypes();
      const patterns = detector.getSmartIgnorePatterns();

      expect(patterns).toContain("__pycache__/");
      expect(patterns).toContain(".venv/");
    });

    it("should include .NET patterns when .NET detected", async () => {
      mockAccess.mockRejectedValue(new Error("ENOENT"));
      mockReaddir.mockResolvedValue(["App.csproj"]);

      const detector = new ProjectDetector(testDir);
      await detector.detectProjectTypes();
      const patterns = detector.getSmartIgnorePatterns();

      expect(patterns).toContain("bin/");
      expect(patterns).toContain("obj/");
    });

    it("should combine patterns for multiple project types", async () => {
      mockAccess.mockImplementation(async (filePath) => {
        const existingFiles = [
          path.join(testDir, "package.json"),
          path.join(testDir, "requirements.txt"),
        ];
        if (existingFiles.includes(filePath)) {
          return;
        }
        throw new Error("ENOENT");
      });
      mockReaddir.mockResolvedValue([]);

      const detector = new ProjectDetector(testDir);
      await detector.detectProjectTypes();
      const patterns = detector.getSmartIgnorePatterns();

      // Should have patterns from both JS and Python
      expect(patterns).toContain("node_modules/");
      expect(patterns).toContain("__pycache__/");
    });

    it("should remove duplicate patterns", async () => {
      mockAccess.mockImplementation(async (filePath) => {
        // Detect both JavaScript and common (which share some patterns)
        if (filePath === path.join(testDir, "package.json")) {
          return;
        }
        throw new Error("ENOENT");
      });
      mockReaddir.mockResolvedValue([]);

      const detector = new ProjectDetector(testDir);
      await detector.detectProjectTypes();
      const patterns = detector.getSmartIgnorePatterns();

      // Check no duplicates
      const uniquePatterns = [...new Set(patterns)];
      expect(patterns.length).toBe(uniquePatterns.length);
    });

    it("should return only common patterns when no project types detected", async () => {
      mockAccess.mockRejectedValue(new Error("ENOENT"));
      mockReaddir.mockResolvedValue([]);

      const detector = new ProjectDetector(testDir);
      await detector.detectProjectTypes();
      const patterns = detector.getSmartIgnorePatterns();

      // Should equal common patterns (deduplicated)
      const expectedCommon = [...new Set(IGNORE_PATTERNS.common)];
      expect(patterns).toEqual(expectedCommon);
    });
  });

  // ==========================================================================
  // getSummary
  // ==========================================================================

  describe("getSummary", () => {
    it("should return summary with detected types", async () => {
      mockAccess.mockImplementation(async (filePath) => {
        if (filePath === path.join(testDir, "package.json")) {
          return;
        }
        throw new Error("ENOENT");
      });
      mockReaddir.mockResolvedValue([]);

      const detector = new ProjectDetector(testDir);
      await detector.detectProjectTypes();
      const summary = detector.getSummary();

      expect(summary.detectedTypes).toContain("javascript");
      expect(typeof summary.patternCount).toBe("number");
      expect(summary.patternCount).toBeGreaterThan(0);
    });

    it("should return empty detected types array when nothing detected", async () => {
      mockAccess.mockRejectedValue(new Error("ENOENT"));
      mockReaddir.mockResolvedValue([]);

      const detector = new ProjectDetector(testDir);
      await detector.detectProjectTypes();
      const summary = detector.getSummary();

      expect(summary.detectedTypes).toEqual([]);
    });

    it("should return correct pattern count", async () => {
      mockAccess.mockRejectedValue(new Error("ENOENT"));
      mockReaddir.mockResolvedValue([]);

      const detector = new ProjectDetector(testDir);
      await detector.detectProjectTypes();
      const patterns = detector.getSmartIgnorePatterns();
      const summary = detector.getSummary();

      expect(summary.patternCount).toBe(patterns.length);
    });

    it("should return array from detectedTypes Set", async () => {
      mockAccess.mockImplementation(async (filePath) => {
        const existingFiles = [
          path.join(testDir, "package.json"),
          path.join(testDir, "go.mod"),
        ];
        if (existingFiles.includes(filePath)) {
          return;
        }
        throw new Error("ENOENT");
      });
      mockReaddir.mockResolvedValue([]);

      const detector = new ProjectDetector(testDir);
      await detector.detectProjectTypes();
      const summary = detector.getSummary();

      expect(Array.isArray(summary.detectedTypes)).toBe(true);
      expect(summary.detectedTypes).toContain("javascript");
      expect(summary.detectedTypes).toContain("go");
    });
  });

  // ==========================================================================
  // Edge Cases
  // ==========================================================================

  describe("edge cases", () => {
    it("should handle empty directory", async () => {
      mockAccess.mockRejectedValue(new Error("ENOENT"));
      mockReaddir.mockResolvedValue([]);

      const detector = new ProjectDetector(testDir);
      const types = await detector.detectProjectTypes();

      expect(types).toEqual([]);
    });

    it("should handle directory with only non-marker files", async () => {
      mockAccess.mockRejectedValue(new Error("ENOENT"));
      mockReaddir.mockResolvedValue(["README.md", "LICENSE", "src/"]);

      const detector = new ProjectDetector(testDir);
      const types = await detector.detectProjectTypes();

      expect(types).toEqual([]);
    });

    it("should detect all marker files from FILE_TYPE_MAP", async () => {
      // Get all non-wildcard markers
      const exactMarkers = Object.keys(FILE_TYPE_MAP).filter(
        (m) => !m.includes("*")
      );

      for (const marker of exactMarkers) {
        mockAccess.mockReset();
        mockReaddir.mockReset();

        mockAccess.mockImplementation(async (filePath) => {
          if (filePath.endsWith(marker)) {
            return;
          }
          throw new Error("ENOENT");
        });
        mockReaddir.mockResolvedValue([]);

        const detector = new ProjectDetector(testDir);
        const types = await detector.detectProjectTypes();
        const expectedType = FILE_TYPE_MAP[marker];

        expect(types).toContain(expectedType);
      }
    });

    it("should work with Windows-style paths", async () => {
      const windowsDir = "C:\\Users\\test\\project";
      mockAccess.mockImplementation(async (filePath) => {
        if (filePath.includes("package.json")) {
          return;
        }
        throw new Error("ENOENT");
      });
      mockReaddir.mockResolvedValue([]);

      const detector = new ProjectDetector(windowsDir);
      const types = await detector.detectProjectTypes();

      expect(types).toContain("javascript");
    });

    it("should work with Unix-style paths", async () => {
      const unixDir = "/home/user/project";
      mockAccess.mockImplementation(async (filePath) => {
        if (filePath.includes("package.json")) {
          return;
        }
        throw new Error("ENOENT");
      });
      mockReaddir.mockResolvedValue([]);

      const detector = new ProjectDetector(unixDir);
      const types = await detector.detectProjectTypes();

      expect(types).toContain("javascript");
    });
  });
});
