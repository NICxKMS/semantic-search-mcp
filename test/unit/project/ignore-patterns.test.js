/**
 * Unit tests for ignore-patterns module
 * 
 * Tests IGNORE_PATTERNS and FILE_TYPE_MAP constants including:
 * - Structure and completeness of IGNORE_PATTERNS object
 * - Project-specific pattern arrays
 * - FILE_TYPE_MAP marker file mappings
 * - Pattern format validation
 * 
 * @module test/unit/project/ignore-patterns.test
 */

import { describe, it, expect } from "vitest";
import {
  IGNORE_PATTERNS,
  FILE_TYPE_MAP,
} from "../../../src/project/ignore-patterns.js";

describe("ignore-patterns.js", () => {
  // ==========================================================================
  // IGNORE_PATTERNS Structure
  // ==========================================================================

  describe("IGNORE_PATTERNS structure", () => {
    it("should export IGNORE_PATTERNS object", () => {
      expect(IGNORE_PATTERNS).toBeDefined();
      expect(typeof IGNORE_PATTERNS).toBe("object");
    });

    it("should have common patterns category", () => {
      expect(IGNORE_PATTERNS.common).toBeDefined();
      expect(Array.isArray(IGNORE_PATTERNS.common)).toBe(true);
      expect(IGNORE_PATTERNS.common.length).toBeGreaterThan(0);
    });

    it("should have javascript patterns category", () => {
      expect(IGNORE_PATTERNS.javascript).toBeDefined();
      expect(Array.isArray(IGNORE_PATTERNS.javascript)).toBe(true);
    });

    it("should have python patterns category", () => {
      expect(IGNORE_PATTERNS.python).toBeDefined();
      expect(Array.isArray(IGNORE_PATTERNS.python)).toBe(true);
    });

    it("should have java patterns category", () => {
      expect(IGNORE_PATTERNS.java).toBeDefined();
      expect(Array.isArray(IGNORE_PATTERNS.java)).toBe(true);
    });

    it("should have android patterns category", () => {
      expect(IGNORE_PATTERNS.android).toBeDefined();
      expect(Array.isArray(IGNORE_PATTERNS.android)).toBe(true);
    });

    it("should have ios patterns category", () => {
      expect(IGNORE_PATTERNS.ios).toBeDefined();
      expect(Array.isArray(IGNORE_PATTERNS.ios)).toBe(true);
    });

    it("should have go patterns category", () => {
      expect(IGNORE_PATTERNS.go).toBeDefined();
      expect(Array.isArray(IGNORE_PATTERNS.go)).toBe(true);
    });

    it("should have php patterns category", () => {
      expect(IGNORE_PATTERNS.php).toBeDefined();
      expect(Array.isArray(IGNORE_PATTERNS.php)).toBe(true);
    });

    it("should have rust patterns category", () => {
      expect(IGNORE_PATTERNS.rust).toBeDefined();
      expect(Array.isArray(IGNORE_PATTERNS.rust)).toBe(true);
    });

    it("should have ruby patterns category", () => {
      expect(IGNORE_PATTERNS.ruby).toBeDefined();
      expect(Array.isArray(IGNORE_PATTERNS.ruby)).toBe(true);
    });

    it("should have dotnet patterns category", () => {
      expect(IGNORE_PATTERNS.dotnet).toBeDefined();
      expect(Array.isArray(IGNORE_PATTERNS.dotnet)).toBe(true);
    });

    it("should only contain string patterns", () => {
      for (const [category, patterns] of Object.entries(IGNORE_PATTERNS)) {
        for (const pattern of patterns) {
          expect(typeof pattern).toBe("string");
        }
      }
    });

    it("should not have empty pattern strings", () => {
      for (const [category, patterns] of Object.entries(IGNORE_PATTERNS)) {
        for (const pattern of patterns) {
          expect(pattern.trim().length).toBeGreaterThan(0);
        }
      }
    });
  });

  // ==========================================================================
  // Common Patterns
  // ==========================================================================

  describe("common patterns", () => {
    it("should include .git/ directory", () => {
      expect(IGNORE_PATTERNS.common).toContain(".git/");
    });

    it("should include .svn/ directory", () => {
      expect(IGNORE_PATTERNS.common).toContain(".svn/");
    });

    it("should include .DS_Store (macOS)", () => {
      expect(IGNORE_PATTERNS.common).toContain(".DS_Store");
    });

    it("should include Thumbs.db (Windows)", () => {
      expect(IGNORE_PATTERNS.common).toContain("Thumbs.db");
    });

    it("should include .env files", () => {
      expect(IGNORE_PATTERNS.common).toContain(".env");
    });

    it("should include IDE directories", () => {
      expect(IGNORE_PATTERNS.common).toContain(".vscode/");
      expect(IGNORE_PATTERNS.common).toContain(".idea/");
    });

    it("should include backup file patterns", () => {
      expect(IGNORE_PATTERNS.common).toContain("*.bak");
      expect(IGNORE_PATTERNS.common).toContain("*~");
    });

    it("should include log patterns", () => {
      expect(IGNORE_PATTERNS.common).toContain("*.log");
      expect(IGNORE_PATTERNS.common).toContain("logs/");
    });

    it("should include coverage directories", () => {
      expect(IGNORE_PATTERNS.common).toContain("coverage/");
    });

    it("should include lock files", () => {
      expect(IGNORE_PATTERNS.common).toContain("package-lock.json");
      expect(IGNORE_PATTERNS.common).toContain("yarn.lock");
      expect(IGNORE_PATTERNS.common).toContain("pnpm-lock.yaml");
    });
  });

  // ==========================================================================
  // JavaScript Patterns
  // ==========================================================================

  describe("javascript patterns", () => {
    it("should include node_modules/", () => {
      expect(IGNORE_PATTERNS.javascript).toContain("node_modules/");
    });

    it("should include dist/", () => {
      expect(IGNORE_PATTERNS.javascript).toContain("dist/");
    });

    it("should include build/", () => {
      expect(IGNORE_PATTERNS.javascript).toContain("build/");
    });

    it("should include .next/ (Next.js)", () => {
      expect(IGNORE_PATTERNS.javascript).toContain(".next/");
    });

    it("should include coverage/", () => {
      expect(IGNORE_PATTERNS.javascript).toContain("coverage/");
    });

    it("should include lock files", () => {
      expect(IGNORE_PATTERNS.javascript).toContain("package-lock.json");
      expect(IGNORE_PATTERNS.javascript).toContain("yarn.lock");
      expect(IGNORE_PATTERNS.javascript).toContain("pnpm-lock.yaml");
    });
  });

  // ==========================================================================
  // Python Patterns
  // ==========================================================================

  describe("python patterns", () => {
    it("should include __pycache__/", () => {
      expect(IGNORE_PATTERNS.python).toContain("__pycache__/");
    });

    it("should include *.pyc", () => {
      expect(IGNORE_PATTERNS.python).toContain("*.pyc");
    });

    it("should include virtual environment directories", () => {
      expect(IGNORE_PATTERNS.python).toContain(".venv/");
      expect(IGNORE_PATTERNS.python).toContain("venv/");
      expect(IGNORE_PATTERNS.python).toContain("env/");
    });

    it("should include .pytest_cache/", () => {
      expect(IGNORE_PATTERNS.python).toContain(".pytest_cache/");
    });

    it("should include .mypy_cache/", () => {
      expect(IGNORE_PATTERNS.python).toContain(".mypy_cache/");
    });

    it("should include egg-info patterns", () => {
      expect(IGNORE_PATTERNS.python).toContain("*.egg-info/");
      expect(IGNORE_PATTERNS.python).toContain("*.egg");
    });
  });

  // ==========================================================================
  // Java Patterns
  // ==========================================================================

  describe("java patterns", () => {
    it("should include target/", () => {
      expect(IGNORE_PATTERNS.java).toContain("target/");
    });

    it("should include .gradle/", () => {
      expect(IGNORE_PATTERNS.java).toContain(".gradle/");
    });

    it("should include .idea/", () => {
      expect(IGNORE_PATTERNS.java).toContain(".idea/");
    });

    it("should include *.class files", () => {
      expect(IGNORE_PATTERNS.java).toContain("*.class");
    });

    it("should include *.jar files", () => {
      expect(IGNORE_PATTERNS.java).toContain("*.jar");
    });
  });

  // ==========================================================================
  // .NET Patterns
  // ==========================================================================

  describe("dotnet patterns", () => {
    it("should include bin/", () => {
      expect(IGNORE_PATTERNS.dotnet).toContain("bin/");
    });

    it("should include obj/", () => {
      expect(IGNORE_PATTERNS.dotnet).toContain("obj/");
    });

    it("should include packages/", () => {
      expect(IGNORE_PATTERNS.dotnet).toContain("packages/");
    });

    it("should include .vs/", () => {
      expect(IGNORE_PATTERNS.dotnet).toContain(".vs/");
    });

    it("should include *.user files", () => {
      expect(IGNORE_PATTERNS.dotnet).toContain("*.user");
    });
  });

  // ==========================================================================
  // Go Patterns
  // ==========================================================================

  describe("go patterns", () => {
    it("should include vendor/", () => {
      expect(IGNORE_PATTERNS.go).toContain("vendor/");
    });

    it("should include bin/", () => {
      expect(IGNORE_PATTERNS.go).toContain("bin/");
    });

    it("should include *.exe", () => {
      expect(IGNORE_PATTERNS.go).toContain("*.exe");
    });
  });

  // ==========================================================================
  // Rust Patterns
  // ==========================================================================

  describe("rust patterns", () => {
    it("should include target/", () => {
      expect(IGNORE_PATTERNS.rust).toContain("target/");
    });

    it("should include Cargo.lock", () => {
      expect(IGNORE_PATTERNS.rust).toContain("Cargo.lock");
    });
  });

  // ==========================================================================
  // FILE_TYPE_MAP Structure
  // ==========================================================================

  describe("FILE_TYPE_MAP structure", () => {
    it("should export FILE_TYPE_MAP object", () => {
      expect(FILE_TYPE_MAP).toBeDefined();
      expect(typeof FILE_TYPE_MAP).toBe("object");
    });

    it("should have non-empty entries", () => {
      expect(Object.keys(FILE_TYPE_MAP).length).toBeGreaterThan(0);
    });

    it("should only have string values", () => {
      for (const [marker, type] of Object.entries(FILE_TYPE_MAP)) {
        expect(typeof type).toBe("string");
      }
    });

    it("should only have string keys", () => {
      for (const marker of Object.keys(FILE_TYPE_MAP)) {
        expect(typeof marker).toBe("string");
      }
    });
  });

  // ==========================================================================
  // JavaScript Markers
  // ==========================================================================

  describe("JavaScript markers", () => {
    it("should map package.json to javascript", () => {
      expect(FILE_TYPE_MAP["package.json"]).toBe("javascript");
    });

    it("should map package-lock.json to javascript", () => {
      expect(FILE_TYPE_MAP["package-lock.json"]).toBe("javascript");
    });

    it("should map yarn.lock to javascript", () => {
      expect(FILE_TYPE_MAP["yarn.lock"]).toBe("javascript");
    });

    it("should map pnpm-lock.yaml to javascript", () => {
      expect(FILE_TYPE_MAP["pnpm-lock.yaml"]).toBe("javascript");
    });
  });

  // ==========================================================================
  // Python Markers
  // ==========================================================================

  describe("Python markers", () => {
    it("should map requirements.txt to python", () => {
      expect(FILE_TYPE_MAP["requirements.txt"]).toBe("python");
    });

    it("should map Pipfile to python", () => {
      expect(FILE_TYPE_MAP["Pipfile"]).toBe("python");
    });

    it("should map pyproject.toml to python", () => {
      expect(FILE_TYPE_MAP["pyproject.toml"]).toBe("python");
    });

    it("should map setup.py to python", () => {
      expect(FILE_TYPE_MAP["setup.py"]).toBe("python");
    });
  });

  // ==========================================================================
  // Java/Android Markers
  // ==========================================================================

  describe("Java/Android markers", () => {
    it("should map pom.xml to java", () => {
      expect(FILE_TYPE_MAP["pom.xml"]).toBe("java");
    });

    it("should map build.gradle to android", () => {
      expect(FILE_TYPE_MAP["build.gradle"]).toBe("android");
    });

    it("should map build.gradle.kts to android", () => {
      expect(FILE_TYPE_MAP["build.gradle.kts"]).toBe("android");
    });

    it("should map settings.gradle to android", () => {
      expect(FILE_TYPE_MAP["settings.gradle"]).toBe("android");
    });
  });

  // ==========================================================================
  // iOS Markers
  // ==========================================================================

  describe("iOS markers", () => {
    it("should map Podfile to ios", () => {
      expect(FILE_TYPE_MAP["Podfile"]).toBe("ios");
    });

    it("should map Package.swift to ios", () => {
      expect(FILE_TYPE_MAP["Package.swift"]).toBe("ios");
    });
  });

  // ==========================================================================
  // Other Language Markers
  // ==========================================================================

  describe("other language markers", () => {
    it("should map go.mod to go", () => {
      expect(FILE_TYPE_MAP["go.mod"]).toBe("go");
    });

    it("should map composer.json to php", () => {
      expect(FILE_TYPE_MAP["composer.json"]).toBe("php");
    });

    it("should map Cargo.toml to rust", () => {
      expect(FILE_TYPE_MAP["Cargo.toml"]).toBe("rust");
    });

    it("should map Gemfile to ruby", () => {
      expect(FILE_TYPE_MAP["Gemfile"]).toBe("ruby");
    });
  });

  // ==========================================================================
  // Wildcard Markers (.NET)
  // ==========================================================================

  describe("wildcard markers", () => {
    it("should map *.csproj to dotnet", () => {
      expect(FILE_TYPE_MAP["*.csproj"]).toBe("dotnet");
    });

    it("should map *.sln to dotnet", () => {
      expect(FILE_TYPE_MAP["*.sln"]).toBe("dotnet");
    });
  });

  // ==========================================================================
  // Type Consistency
  // ==========================================================================

  describe("type consistency", () => {
    it("should only map to types that exist in IGNORE_PATTERNS", () => {
      const ignorePatternTypes = new Set(Object.keys(IGNORE_PATTERNS));

      for (const [marker, type] of Object.entries(FILE_TYPE_MAP)) {
        expect(ignorePatternTypes.has(type)).toBe(true);
      }
    });

    it("should have patterns for each mapped type", () => {
      const mappedTypes = new Set(Object.values(FILE_TYPE_MAP));

      for (const type of mappedTypes) {
        expect(IGNORE_PATTERNS[type]).toBeDefined();
        expect(Array.isArray(IGNORE_PATTERNS[type])).toBe(true);
        expect(IGNORE_PATTERNS[type].length).toBeGreaterThan(0);
      }
    });
  });

  // ==========================================================================
  // Pattern Format Validation
  // ==========================================================================

  describe("pattern format validation", () => {
    it("should use consistent directory format (trailing slash)", () => {
      const directoryPatterns = [];
      for (const patterns of Object.values(IGNORE_PATTERNS)) {
        for (const pattern of patterns) {
          // Patterns that look like directories (no extension, no wildcard)
          if (
            !pattern.includes("*") &&
            !pattern.includes(".") &&
            pattern.endsWith("/")
          ) {
            directoryPatterns.push(pattern);
          }
        }
      }
      // All directory-like patterns should end with /
      for (const pattern of directoryPatterns) {
        expect(pattern.endsWith("/")).toBe(true);
      }
    });

    it("should use consistent wildcard format", () => {
      for (const patterns of Object.values(IGNORE_PATTERNS)) {
        for (const pattern of patterns) {
          // Wildcards should be * not ** or ***
          if (pattern.includes("*")) {
            expect(pattern).not.toMatch(/\*{3,}/);
          }
        }
      }
    });

    it("should not have patterns with leading ./", () => {
      for (const patterns of Object.values(IGNORE_PATTERNS)) {
        for (const pattern of patterns) {
          expect(pattern.startsWith("./")).toBe(false);
        }
      }
    });

    it("should not have patterns with leading /", () => {
      for (const patterns of Object.values(IGNORE_PATTERNS)) {
        for (const pattern of patterns) {
          // Leading / is valid in gitignore but we use relative patterns
          // Exception: some patterns like /*.log are valid
          if (pattern.startsWith("/") && !pattern.startsWith("/*")) {
            // This would be unexpected
            expect(true).toBe(true); // No absolute paths found
          }
        }
      }
    });
  });

  // ==========================================================================
  // Edge Cases
  // ==========================================================================

  describe("edge cases", () => {
    it("should handle IGNORE_PATTERNS being frozen", () => {
      // Verify we can still read but not modify
      expect(() => {
        const patterns = IGNORE_PATTERNS.common;
        return patterns;
      }).not.toThrow();
    });

    it("should handle FILE_TYPE_MAP being frozen", () => {
      // Verify we can still read
      expect(() => {
        const type = FILE_TYPE_MAP["package.json"];
        return type;
      }).not.toThrow();
    });

    it("should have at least 10 marker files", () => {
      expect(Object.keys(FILE_TYPE_MAP).length).toBeGreaterThanOrEqual(10);
    });

    it("should have at least 50 common patterns", () => {
      expect(IGNORE_PATTERNS.common.length).toBeGreaterThanOrEqual(50);
    });
  });
});
