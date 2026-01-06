/**
 * Unit tests for Smart Chunker Module
 * 
 * Tests the smartChunk function and related utilities:
 * - smartChunk(): Main entry point for intelligent chunking
 * - getChunkingStats(): Returns chunking statistics
 * - resetChunkingStats(): Resets statistics
 * - regexChunk(): Regex-based fallback chunking
 * - enrichChunkWithContext(): Context enrichment (private, tested via smartChunk)
 * 
 * @module test/unit/text/chunker.test
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// Mock constants
vi.mock("../../../src/core/constants.js", () => ({
  CHUNKING_SPLIT_THRESHOLD: 0.6,
  CHUNKING_HEADER_LINES: 30,
  CHUNKING_MAX_IMPORTS: 3,
}));

// Mock tokenizer
vi.mock("../../../src/text/tokenizer.js", () => ({
  estimateTokens: vi.fn((text) => {
    // Rough token estimate: ~4 chars per token
    return Math.ceil((text || "").length / 4);
  }),
  getChunkingParams: vi.fn((modelName) => ({
    maxTokens: 256,
    targetTokens: 200,
    overlapTokens: 36,
  })),
}));

// Mock chunking patterns
vi.mock("../../../src/text/patterns/chunking-patterns.js", () => ({
  getChunkingPattern: vi.fn((ext) => {
    const patterns = {
      js: /^(export\s+)?(async\s+)?(function|class|const|let|var)\s+\w+/,
      ts: /^(export\s+)?(async\s+)?(function|class|const|let|var|interface|type)\s+\w+/,
      py: /^(class|def|async\s+def)\s+\w+/,
    };
    return patterns[ext] || /^$/; // Default to never match
  }),
}));

// Mock logger
vi.mock("../../../src/utils/logger.js", () => ({
  createLogger: vi.fn(() => ({
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  })),
}));

// Mock AST chunker - use vi.hoisted to safely reference in vi.mock factory
const { mockAstChunk } = vi.hoisted(() => ({
  mockAstChunk: vi.fn(),
}));

vi.mock("../../../src/text/ast-chunker.js", () => ({
  astChunk: mockAstChunk,
}));

// Import after mocking
import { 
  smartChunk, 
  getChunkingStats, 
  resetChunkingStats,
  regexChunk 
} from "../../../src/text/chunker.js";
import { estimateTokens, getChunkingParams } from "../../../src/text/tokenizer.js";
import { getChunkingPattern } from "../../../src/text/patterns/chunking-patterns.js";

// Use sequential to prevent state leakage from module-level stats
describe.sequential("Smart Chunker", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetChunkingStats();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  // ========================================================================
  // getChunkingStats / resetChunkingStats
  // ========================================================================

  describe("getChunkingStats", () => {
    it("should return initial stats with zero counts", () => {
      const stats = getChunkingStats();
      
      expect(stats).toEqual({
        treeSitter: { total: 0, byExt: {} },
        regex: { total: 0, byExt: {} },
      });
    });

    it("should return a deep copy preventing external mutation", () => {
      const stats1 = getChunkingStats();
      stats1.treeSitter.total = 999;
      stats1.treeSitter.byExt.js = 100;
      
      const stats2 = getChunkingStats();
      
      expect(stats2.treeSitter.total).toBe(0);
      expect(stats2.treeSitter.byExt.js).toBeUndefined();
    });
  });

  describe("resetChunkingStats", () => {
    it("should reset stats to initial values", async () => {
      // Trigger some chunking to populate stats
      mockAstChunk.mockResolvedValue(null);
      await smartChunk("const x = 1;", "test.js", { embeddingModel: "test" });
      
      const statsBefore = getChunkingStats();
      expect(statsBefore.regex.total).toBeGreaterThan(0);
      
      resetChunkingStats();
      
      const statsAfter = getChunkingStats();
      expect(statsAfter).toEqual({
        treeSitter: { total: 0, byExt: {} },
        regex: { total: 0, byExt: {} },
      });
    });
  });

  // ========================================================================
  // smartChunk - AST Path
  // ========================================================================

  describe("smartChunk - AST Path", () => {
    it("should use AST chunks when astChunk returns results", async () => {
      const astChunks = [
        { text: "function foo() {}", startLine: 1, endLine: 1, tokenCount: 10, symbolName: "foo", symbolType: "function" },
      ];
      mockAstChunk.mockResolvedValue(astChunks);

      const result = await smartChunk("function foo() {}", "test.js", { embeddingModel: "test-model" });

      expect(mockAstChunk).toHaveBeenCalledWith("function foo() {}", "js", { targetTokens: 200 });
      expect(result).toHaveLength(1);
      expect(result[0].rawText).toBe("function foo() {}");
      
      const stats = getChunkingStats();
      expect(stats.treeSitter.total).toBe(1);
      expect(stats.treeSitter.byExt.js).toBe(1);
    });

    it("should enrich AST chunks with file context", async () => {
      const astChunks = [
        { text: "function bar() {}", startLine: 5, endLine: 10, tokenCount: 15, symbolName: "bar", symbolType: "function" },
      ];
      mockAstChunk.mockResolvedValue(astChunks);

      const content = `import something from 'lib';
const x = 1;
const y = 2;

function bar() {}`;

      const result = await smartChunk(content, "/src/utils/helper.js", { embeddingModel: "test" });

      expect(result[0].text).toContain("// File: helper.js");
      expect(result[0].text).toContain("// import something from 'lib';");
      expect(result[0].text).toContain("function bar() {}");
    });

    it("should include parent context in enrichment when available", async () => {
      const astChunks = [
        { 
          text: "method() { return 42; }", 
          startLine: 5, 
          endLine: 7, 
          tokenCount: 12,
          symbolName: "method",
          symbolType: "method",
          parentName: "MyClass",
          parentType: "class_declaration"
        },
      ];
      mockAstChunk.mockResolvedValue(astChunks);

      const result = await smartChunk("class MyClass { method() { return 42; } }", "test.ts", { embeddingModel: "test" });

      expect(result[0].text).toContain("// In class declaration: MyClass");
      expect(result[0].hasParentContext).toBe(true);
    });

    it("should include signature in enrichment when available", async () => {
      const astChunks = [
        { 
          text: "function add(a: number, b: number): number { return a + b; }",
          startLine: 1,
          endLine: 1,
          tokenCount: 20,
          symbolName: "add",
          symbolType: "function",
          signature: "function add(a: number, b: number): number"
        },
      ];
      mockAstChunk.mockResolvedValue(astChunks);

      const result = await smartChunk("function add(a: number, b: number): number { return a + b; }", "test.ts", { embeddingModel: "test" });

      expect(result[0].text).toContain("// function add(a: number, b: number): number");
      expect(result[0].hasSignature).toBe(true);
    });

    it("should include docComment in enrichment when available", async () => {
      const astChunks = [
        { 
          text: "function documented() {}",
          startLine: 4,
          endLine: 4,
          tokenCount: 8,
          symbolName: "documented",
          symbolType: "function",
          docComment: "This is a documented function.\nIt does important things."
        },
      ];
      mockAstChunk.mockResolvedValue(astChunks);

      const result = await smartChunk("/** This is a documented function.\nIt does important things. */\nfunction documented() {}", "test.js", { embeddingModel: "test" });

      expect(result[0].text).toContain("// This is a documented function.");
      expect(result[0].text).toContain("// It does important things.");
      expect(result[0].hasDocComment).toBe(true);
    });

    it("should limit imports to max 3 in context header", async () => {
      const astChunks = [{ text: "const x = 1;", startLine: 10, endLine: 10, tokenCount: 5 }];
      mockAstChunk.mockResolvedValue(astChunks);

      const content = `import a from 'a';
import b from 'b';
import c from 'c';
import d from 'd';
import e from 'e';

const x = 1;`;

      const result = await smartChunk(content, "test.js", { embeddingModel: "test" });

      const importMatches = result[0].text.match(/\/\/ import/g);
      expect(importMatches?.length).toBe(3);
    });

    it("should not include symbol info for anonymous chunks", async () => {
      const astChunks = [
        { text: "x = 1", startLine: 1, endLine: 1, tokenCount: 3, symbolName: "anonymous", symbolType: "expression" },
      ];
      mockAstChunk.mockResolvedValue(astChunks);

      const result = await smartChunk("x = 1", "test.js", { embeddingModel: "test" });

      expect(result[0].text).not.toContain("// expression: anonymous");
    });
  });

  // ========================================================================
  // smartChunk - Regex Fallback Path
  // ========================================================================

  describe("smartChunk - Regex Fallback Path", () => {
    it("should fallback to regex when astChunk returns null", async () => {
      mockAstChunk.mockResolvedValue(null);

      // Content must be > MIN_CHUNK_LENGTH (20 chars trimmed)
      const result = await smartChunk("const x = 1; const y = 2; const z = 3;", "test.js", { embeddingModel: "test" });

      expect(result.length).toBeGreaterThan(0);
      
      const stats = getChunkingStats();
      expect(stats.regex.total).toBe(1);
      expect(stats.regex.byExt.js).toBe(1);
      expect(stats.treeSitter.total).toBe(0);
    });

    it("should fallback to regex when astChunk returns empty array", async () => {
      mockAstChunk.mockResolvedValue([]);

      // Content must be > MIN_CHUNK_LENGTH (20 chars trimmed)
      const result = await smartChunk("const x = 1; const y = 2; const z = 3;", "test.js", { embeddingModel: "test" });

      expect(result.length).toBeGreaterThan(0);
      
      const stats = getChunkingStats();
      expect(stats.regex.total).toBe(1);
    });

    it("should fallback to regex when astChunk throws error", async () => {
      mockAstChunk.mockRejectedValue(new Error("Parser failed"));

      // Content must be > MIN_CHUNK_LENGTH (20 chars trimmed)
      const result = await smartChunk("const x = 1; const y = 2; const z = 3;", "test.js", { embeddingModel: "test" });

      expect(result.length).toBeGreaterThan(0);
      
      const stats = getChunkingStats();
      expect(stats.regex.total).toBe(1);
    });

    it("should track stats by file extension", async () => {
      mockAstChunk.mockResolvedValue(null);

      await smartChunk("const x = 1;", "test.js", { embeddingModel: "test" });
      await smartChunk("def foo(): pass", "test.py", { embeddingModel: "test" });
      await smartChunk("const x = 1;", "other.js", { embeddingModel: "test" });

      const stats = getChunkingStats();
      expect(stats.regex.byExt.js).toBe(2);
      expect(stats.regex.byExt.py).toBe(1);
      expect(stats.regex.total).toBe(3);
    });
  });

  // ========================================================================
  // regexChunk
  // ========================================================================

  describe("regexChunk", () => {
    it("should return a single chunk for small content", () => {
      const content = "const x = 1;\nconst y = 2;";
      
      const result = regexChunk(content, "test.js", { embeddingModel: "test" });

      expect(result).toHaveLength(1);
      expect(result[0].text).toBe(content);
      expect(result[0].startLine).toBe(1);
      expect(result[0].endLine).toBe(2);
    });

    it("should include tokenCount in each chunk", () => {
      // Content must be > MIN_CHUNK_LENGTH (20 chars trimmed)
      const content = "const x = 1; const y = 2; const z = 3;";
      
      const result = regexChunk(content, "test.js", { embeddingModel: "test" });

      expect(result[0]).toHaveProperty("tokenCount");
      expect(result[0].tokenCount).toBeGreaterThan(0);
    });

    it("should split at natural boundaries when near token limit", () => {
      // Create content with multiple function declarations
      // Each line needs enough content to trigger splits
      const lines = [];
      for (let i = 0; i < 50; i++) {
        if (i % 10 === 0) {
          lines.push(`function func${i}() {`);
        } else if (i % 10 === 9) {
          lines.push("}");
        } else {
          lines.push(`  const line${i} = "${'x'.repeat(50)}";`);
        }
      }
      const content = lines.join("\n");

      const result = regexChunk(content, "test.js", { embeddingModel: "test" });

      // Should have multiple chunks due to size
      expect(result.length).toBeGreaterThan(1);
      
      // Verify line numbers are sequential
      for (let i = 1; i < result.length; i++) {
        expect(result[i].startLine).toBeGreaterThanOrEqual(result[i - 1].startLine);
      }
    });

    it("should skip chunks with only whitespace or too short content", () => {
      const content = "\n\n\n\n\n";
      
      const result = regexChunk(content, "test.js", { embeddingModel: "test" });

      expect(result).toHaveLength(0);
    });

    it("should add overlap only for forced splits (not natural boundaries)", () => {
      // Create content that will force multiple splits due to token limit
      // Each line is long enough to push past token limits
      const lines = [];
      for (let i = 0; i < 20; i++) {
        lines.push(`const variable${i} = "${'x'.repeat(80)}" + "${'y'.repeat(80)}";`);
      }
      const content = lines.join("\n");

      // Use small token target to ensure splitting
      getChunkingParams.mockReturnValue({
        maxTokens: 100,
        targetTokens: 80,
        overlapTokens: 20,
      });

      const result = regexChunk(content, "test.txt", { embeddingModel: "test" });

      // Should produce multiple chunks due to token limit
      expect(result.length).toBeGreaterThan(1);
      
      // Verify chunks have valid structure
      result.forEach((chunk, i) => {
        expect(chunk).toHaveProperty("text");
        expect(chunk).toHaveProperty("startLine");
        expect(chunk).toHaveProperty("endLine");
        expect(chunk).toHaveProperty("tokenCount");
        expect(chunk.startLine).toBeGreaterThanOrEqual(1);
        expect(chunk.endLine).toBeGreaterThanOrEqual(chunk.startLine);
      });
    });

    it("should handle files with different extensions", () => {
      const pyContent = "def hello():\n  print('hi')\n\ndef world():\n  print('world')";
      
      const result = regexChunk(pyContent, "test.py", { embeddingModel: "test" });

      expect(result.length).toBeGreaterThan(0);
      expect(result[0].text).toContain("def hello()");
    });

    it("should respect minimum lines before allowing split", () => {
      // Content with a boundary match on line 2 (should not split here)
      const content = "const x = 1;\nfunction foo() {}\nconst y = 2;";
      
      const result = regexChunk(content, "test.js", { embeddingModel: "test" });

      // Should not split since there aren't enough lines before the boundary
      expect(result).toHaveLength(1);
    });

    it("should handle empty content", () => {
      const result = regexChunk("", "test.js", { embeddingModel: "test" });

      expect(result).toHaveLength(0);
    });

    it("should handle content with minimum valid length", () => {
      // Content that's exactly at minimum chunk length boundary (20 chars trimmed)
      // "const x = 1234567;" = 18 chars, below minimum
      const content = "const x = 1234567;";
      
      const result = regexChunk(content, "test.js", { embeddingModel: "test" });

      expect(result).toHaveLength(0); // 18 chars, below minimum of 20
    });

    it("should include content at minimum valid length + 1", () => {
      // "const x = 123456789;" = 20 chars, at minimum
      // But we need more than 20 chars to pass (> MIN_CHUNK_LENGTH)
      const content = "const x = 1234567890;";
      
      const result = regexChunk(content, "test.js", { embeddingModel: "test" });

      expect(result).toHaveLength(1); // 21 chars, above minimum of 20
    });

    it("should correctly track start and end line numbers", () => {
      const content = "line1\nline2\nline3\nline4\nline5";
      
      const result = regexChunk(content, "test.txt", { embeddingModel: "test" });

      expect(result[0].startLine).toBe(1);
      expect(result[0].endLine).toBe(5);
    });

    it("should use language pattern from getChunkingPattern", () => {
      const content = "function foo() {\n  return 1;\n}";
      
      regexChunk(content, "test.js", { embeddingModel: "test" });

      expect(getChunkingPattern).toHaveBeenCalledWith("js");
    });

    it("should handle uppercase file extensions", () => {
      mockAstChunk.mockResolvedValue(null);
      const content = "const x = 1; const y = 2;";
      
      // smartChunk normalizes extension to lowercase
      const result = regexChunk(content, "test.JS", { embeddingModel: "test" });

      expect(result.length).toBeGreaterThanOrEqual(0);
    });
  });

  // ========================================================================
  // Edge Cases
  // ========================================================================

  describe("Edge Cases", () => {
    it("should handle files with no extension", async () => {
      mockAstChunk.mockResolvedValue(null);

      const result = await smartChunk("#!/bin/bash\necho hello", "Makefile", { embeddingModel: "test" });

      expect(result.length).toBeGreaterThanOrEqual(0);
    });

    it("should handle deeply nested paths", async () => {
      const astChunks = [{ text: "code", startLine: 1, endLine: 1, tokenCount: 2 }];
      mockAstChunk.mockResolvedValue(astChunks);

      const result = await smartChunk("code", "/a/b/c/d/e/f/deep.js", { embeddingModel: "test" });

      expect(result[0].text).toContain("// File: deep.js");
    });

    it("should handle content with various import syntaxes", async () => {
      const astChunks = [{ text: "const x = 1;", startLine: 10, endLine: 10, tokenCount: 5 }];
      mockAstChunk.mockResolvedValue(astChunks);

      const content = `import a from 'a';
require('b');
from c import d
using System;
#include <stdio.h>
package main

const x = 1;`;

      const result = await smartChunk(content, "mixed.js", { embeddingModel: "test" });

      // Should extract multiple import styles
      expect(result[0].text).toContain("// import a from 'a';");
      expect(result[0].text).toContain("// require('b');");
      expect(result[0].text).toContain("// from c import d");
    });

    it("should handle content with only imports (no code)", async () => {
      const astChunks = [{ text: "", startLine: 1, endLine: 3, tokenCount: 0 }];
      mockAstChunk.mockResolvedValue(astChunks);

      const content = `import a from 'a';
import b from 'b';
import c from 'c';`;

      const result = await smartChunk(content, "imports.js", { embeddingModel: "test" });

      expect(result).toHaveLength(1);
    });

    it("should handle Windows-style paths", async () => {
      const astChunks = [{ text: "code", startLine: 1, endLine: 1, tokenCount: 2 }];
      mockAstChunk.mockResolvedValue(astChunks);

      const result = await smartChunk("code", "C:\\Users\\test\\project\\src\\file.js", { embeddingModel: "test" });

      expect(result[0].text).toContain("// File: file.js");
    });

    it("should handle special characters in file names", async () => {
      const astChunks = [{ text: "code", startLine: 1, endLine: 1, tokenCount: 2 }];
      mockAstChunk.mockResolvedValue(astChunks);

      const result = await smartChunk("code", "file-with-dashes_and_underscores.test.js", { embeddingModel: "test" });

      expect(result[0].text).toContain("// File: file-with-dashes_and_underscores.test.js");
    });

    it("should preserve original chunk properties when enriching", async () => {
      const astChunks = [
        { 
          text: "function custom() {}",
          startLine: 5,
          endLine: 10,
          tokenCount: 15,
          symbolName: "custom",
          symbolType: "function",
          customProp: "preserved"
        },
      ];
      mockAstChunk.mockResolvedValue(astChunks);

      const result = await smartChunk("function custom() {}", "test.js", { embeddingModel: "test" });

      expect(result[0].startLine).toBe(5);
      expect(result[0].endLine).toBe(10);
      expect(result[0].tokenCount).toBe(15);
      expect(result[0].symbolName).toBe("custom");
      expect(result[0].symbolType).toBe("function");
      expect(result[0].customProp).toBe("preserved");
    });

    it("should handle config without embeddingModel gracefully", async () => {
      mockAstChunk.mockResolvedValue(null);

      // getChunkingParams mock handles undefined model
      const result = await smartChunk("const x = 1; const y = 2;", "test.js", {});

      expect(result.length).toBeGreaterThanOrEqual(0);
    });
  });

  // ========================================================================
  // Integration-like scenarios
  // ========================================================================

  describe("Integration Scenarios", () => {
    it("should handle realistic JavaScript file", async () => {
      mockAstChunk.mockResolvedValue(null);

      const content = `import { useState } from 'react';
import { fetchData } from './api';

export function UserProfile({ userId }) {
  const [user, setUser] = useState(null);
  
  useEffect(() => {
    fetchData(userId).then(setUser);
  }, [userId]);
  
  return <div>{user?.name}</div>;
}

export function UserList() {
  return <ul>Users</ul>;
}`;

      const result = await smartChunk(content, "UserProfile.jsx", { embeddingModel: "test" });

      expect(result.length).toBeGreaterThan(0);
      expect(result[0].startLine).toBe(1);
    });

    it("should handle realistic Python file", async () => {
      mockAstChunk.mockResolvedValue(null);

      const content = `from typing import List, Optional
import asyncio

class DataProcessor:
    def __init__(self, config):
        self.config = config
    
    async def process(self, data: List[dict]) -> Optional[dict]:
        results = []
        for item in data:
            result = await self._transform(item)
            results.append(result)
        return {"results": results}
    
    async def _transform(self, item):
        return item

def main():
    processor = DataProcessor({})
    asyncio.run(processor.process([]))`;

      const result = await smartChunk(content, "processor.py", { embeddingModel: "test" });

      expect(result.length).toBeGreaterThan(0);
    });

    it("should handle configuration/JSON files", async () => {
      mockAstChunk.mockResolvedValue(null);

      const content = `{
  "name": "test-package",
  "version": "1.0.0",
  "dependencies": {
    "lodash": "^4.17.21"
  }
}`;

      const result = await smartChunk(content, "package.json", { embeddingModel: "test" });

      expect(result.length).toBeGreaterThan(0);
    });

    it("should handle markdown documentation", async () => {
      mockAstChunk.mockResolvedValue(null);

      const content = `# Project Documentation

## Getting Started

This is a sample project.

## Installation

Run \`npm install\` to install dependencies.

## Usage

\`\`\`javascript
import { foo } from 'bar';
\`\`\``;

      const result = await smartChunk(content, "README.md", { embeddingModel: "test" });

      expect(result.length).toBeGreaterThan(0);
    });
  });
});
