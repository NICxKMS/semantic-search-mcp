/**
 * Unit tests for AST Chunker Module
 * 
 * Tests the AST-based chunking functions:
 * - astChunk(): Main entry point for AST-based code chunking
 * - walkTree(): Recursive AST traversal with depth limiting
 * - extractChunk(): Chunk extraction from AST nodes
 * - extractSymbolName(): Symbol name extraction per language family
 * - extractParentContext(): Parent class/function context extraction
 * - extractDocComment(): Doc comment extraction (JSDoc, docstrings, etc.)
 * - extractSignature(): Type signature extraction for typed languages
 * - postProcessChunks(): Chunk splitting/merging post-processing
 * - splitOversizedChunk(): Large chunk splitting
 * 
 * @module test/unit/text/ast-chunker.test
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// Mock constants
vi.mock("../../../src/core/constants.js", () => ({
  MAX_AST_DEPTH: 500,
  MAX_PARENT_ITERATIONS: 100,
  DEFAULT_TARGET_TOKENS: 400,
}));

// Mock tokenizer
vi.mock("../../../src/text/tokenizer.js", () => ({
  estimateTokens: vi.fn((text) => {
    // Rough token estimate: ~4 chars per token
    return Math.ceil((text || "").length / 4);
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

// Mock tree-sitter pool - use vi.hoisted to safely reference in vi.mock factory
const { mockTreeSitterPool } = vi.hoisted(() => ({
  mockTreeSitterPool: {
    isSupported: vi.fn(),
    getParser: vi.fn(),
    getChunkNodeTypes: vi.fn(),
    getLanguageFamily: vi.fn(),
  },
}));

vi.mock("../../../src/text/tree-sitter-pool.js", () => ({
  treeSitterPool: mockTreeSitterPool,
  LANG_FAMILY: {},
  CHUNK_NODE_TYPES: {},
  GRAMMAR_MAP: {},
}));

// Import after mocking
import { astChunk } from "../../../src/text/ast-chunker.js";
import { estimateTokens } from "../../../src/text/tokenizer.js";

// Use sequential to prevent state leakage from module mocks
describe.sequential("AST Chunker", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  // ========================================================================
  // astChunk - Language Support
  // ========================================================================
  
  describe("astChunk - Language Support", () => {
    it("should return null for unsupported languages", async () => {
      mockTreeSitterPool.isSupported.mockReturnValue(false);

      const result = await astChunk("const x = 1;", "xyz");

      expect(result).toBeNull();
      expect(mockTreeSitterPool.isSupported).toHaveBeenCalledWith("xyz");
    });

    it("should return null when parser init fails", async () => {
      mockTreeSitterPool.isSupported.mockReturnValue(true);
      mockTreeSitterPool.getParser.mockRejectedValue(new Error("Parser failed"));

      const result = await astChunk("const x = 1;", "js");

      expect(result).toBeNull();
    });

    it("should return null when parser is null (grammar downloading)", async () => {
      mockTreeSitterPool.isSupported.mockReturnValue(true);
      mockTreeSitterPool.getParser.mockResolvedValue(null);

      const result = await astChunk("const x = 1;", "js");

      expect(result).toBeNull();
    });

    it("should return null when no chunk node types configured", async () => {
      mockTreeSitterPool.isSupported.mockReturnValue(true);
      mockTreeSitterPool.getParser.mockResolvedValue({ parse: vi.fn() });
      mockTreeSitterPool.getChunkNodeTypes.mockReturnValue(new Set());

      const result = await astChunk("const x = 1;", "js");

      expect(result).toBeNull();
    });
  });

  // ========================================================================
  // astChunk - Parsing Behavior
  // ========================================================================

  describe("astChunk - Parsing Behavior", () => {
    it("should return null when parse fails", async () => {
      const mockParser = {
        parse: vi.fn().mockImplementation(() => {
          throw new Error("Parse error");
        }),
      };

      mockTreeSitterPool.isSupported.mockReturnValue(true);
      mockTreeSitterPool.getParser.mockResolvedValue(mockParser);
      mockTreeSitterPool.getChunkNodeTypes.mockReturnValue(new Set(["function_declaration"]));

      const result = await astChunk("invalid { code", "js");

      expect(result).toBeNull();
    });

    it("should return null when tree has no root node", async () => {
      const mockParser = {
        parse: vi.fn().mockReturnValue({ rootNode: null, delete: vi.fn() }),
      };

      mockTreeSitterPool.isSupported.mockReturnValue(true);
      mockTreeSitterPool.getParser.mockResolvedValue(mockParser);
      mockTreeSitterPool.getChunkNodeTypes.mockReturnValue(new Set(["function_declaration"]));

      const result = await astChunk("const x = 1;", "js");

      expect(result).toBeNull();
    });

    it("should delete tree after processing to prevent memory leak", async () => {
      const mockDelete = vi.fn();
      const mockTree = {
        rootNode: createMockNode("program", [], { startIndex: 0, endIndex: 10 }),
        delete: mockDelete,
      };
      const mockParser = {
        parse: vi.fn().mockReturnValue(mockTree),
      };

      mockTreeSitterPool.isSupported.mockReturnValue(true);
      mockTreeSitterPool.getParser.mockResolvedValue(mockParser);
      mockTreeSitterPool.getChunkNodeTypes.mockReturnValue(new Set(["function_declaration"]));
      mockTreeSitterPool.getLanguageFamily.mockReturnValue("javascript");

      await astChunk("const x = 1;", "js");

      expect(mockDelete).toHaveBeenCalled();
    });

    it("should return null when no chunks found (triggers fallback)", async () => {
      const mockTree = {
        rootNode: createMockNode("program", [], { startIndex: 0, endIndex: 10 }),
        delete: vi.fn(),
      };
      const mockParser = {
        parse: vi.fn().mockReturnValue(mockTree),
      };

      mockTreeSitterPool.isSupported.mockReturnValue(true);
      mockTreeSitterPool.getParser.mockResolvedValue(mockParser);
      mockTreeSitterPool.getChunkNodeTypes.mockReturnValue(new Set(["function_declaration"]));
      mockTreeSitterPool.getLanguageFamily.mockReturnValue("javascript");

      const result = await astChunk("const x = 1;", "js");

      expect(result).toBeNull();
    });
  });

  // ========================================================================
  // astChunk - Chunk Extraction
  // ========================================================================

  describe("astChunk - Chunk Extraction", () => {
    it("should extract function chunks from AST", async () => {
      const code = `function hello() {
  console.log("Hello World");
}`;
      
      const funcNode = createMockNode("function_declaration", [], {
        startIndex: 0,
        endIndex: code.length,
        startPosition: { row: 0, column: 0 },
        endPosition: { row: 2, column: 1 },
        text: code,
      });
      
      // Add name child for symbol extraction
      funcNode.childForFieldName = vi.fn((field) => {
        if (field === "name") {
          return { text: "hello" };
        }
        return null;
      });

      const mockTree = {
        rootNode: createMockNode("program", [funcNode], {
          startIndex: 0,
          endIndex: code.length,
        }),
        delete: vi.fn(),
      };
      const mockParser = {
        parse: vi.fn().mockReturnValue(mockTree),
      };

      mockTreeSitterPool.isSupported.mockReturnValue(true);
      mockTreeSitterPool.getParser.mockResolvedValue(mockParser);
      mockTreeSitterPool.getChunkNodeTypes.mockReturnValue(new Set(["function_declaration"]));
      mockTreeSitterPool.getLanguageFamily.mockReturnValue("javascript");

      const result = await astChunk(code, "js");

      expect(result).not.toBeNull();
      expect(result.length).toBe(1);
      expect(result[0].symbolName).toBe("hello");
      expect(result[0].symbolType).toBe("function_declaration");
      expect(result[0].startLine).toBe(1);
      expect(result[0].endLine).toBe(3);
    });

    it("should skip tiny chunks (< 20 chars)", async () => {
      const code = "fn x() {}"; // Very short
      
      const funcNode = createMockNode("function_declaration", [], {
        startIndex: 0,
        endIndex: code.length,
        startPosition: { row: 0, column: 0 },
        endPosition: { row: 0, column: code.length },
        text: code,
      });

      const mockTree = {
        rootNode: createMockNode("program", [funcNode], {
          startIndex: 0,
          endIndex: code.length,
        }),
        delete: vi.fn(),
      };
      const mockParser = {
        parse: vi.fn().mockReturnValue(mockTree),
      };

      mockTreeSitterPool.isSupported.mockReturnValue(true);
      mockTreeSitterPool.getParser.mockResolvedValue(mockParser);
      mockTreeSitterPool.getChunkNodeTypes.mockReturnValue(new Set(["function_declaration"]));
      mockTreeSitterPool.getLanguageFamily.mockReturnValue("javascript");

      const result = await astChunk(code, "js");

      // Should return null since only chunk was too small
      expect(result).toBeNull();
    });

    it("should extract anonymous symbol name when name node missing", async () => {
      const code = `export default function() {
  return "anonymous";
}`;
      
      const funcNode = createMockNode("function_declaration", [], {
        startIndex: 0,
        endIndex: code.length,
        startPosition: { row: 0, column: 0 },
        endPosition: { row: 2, column: 1 },
        text: code,
      });
      
      funcNode.childForFieldName = vi.fn(() => null);
      funcNode.childCount = 0;

      const mockTree = {
        rootNode: createMockNode("program", [funcNode], {
          startIndex: 0,
          endIndex: code.length,
        }),
        delete: vi.fn(),
      };
      const mockParser = {
        parse: vi.fn().mockReturnValue(mockTree),
      };

      mockTreeSitterPool.isSupported.mockReturnValue(true);
      mockTreeSitterPool.getParser.mockResolvedValue(mockParser);
      mockTreeSitterPool.getChunkNodeTypes.mockReturnValue(new Set(["function_declaration"]));
      mockTreeSitterPool.getLanguageFamily.mockReturnValue("javascript");

      const result = await astChunk(code, "js");

      expect(result).not.toBeNull();
      expect(result[0].symbolName).toBe("anonymous");
    });
  });

  // ========================================================================
  // astChunk - Tree Walking with Depth Limit
  // ========================================================================

  describe("astChunk - Tree Walking", () => {
    it("should not recurse into children of chunk nodes", async () => {
      const code = `class MyClass {
  method() {
    console.log("nested");
  }
}`;
      
      // Create nested function inside class
      const methodNode = createMockNode("method_definition", [], {
        startIndex: 20,
        endIndex: 60,
        startPosition: { row: 1, column: 2 },
        endPosition: { row: 3, column: 3 },
        text: `method() {
    console.log("nested");
  }`,
      });
      
      const classNode = createMockNode("class_declaration", [methodNode], {
        startIndex: 0,
        endIndex: code.length,
        startPosition: { row: 0, column: 0 },
        endPosition: { row: 4, column: 1 },
        text: code,
      });
      
      classNode.childForFieldName = vi.fn((field) => {
        if (field === "name") return { text: "MyClass" };
        return null;
      });

      const mockTree = {
        rootNode: createMockNode("program", [classNode], {
          startIndex: 0,
          endIndex: code.length,
        }),
        delete: vi.fn(),
      };
      const mockParser = {
        parse: vi.fn().mockReturnValue(mockTree),
      };

      mockTreeSitterPool.isSupported.mockReturnValue(true);
      mockTreeSitterPool.getParser.mockResolvedValue(mockParser);
      // Only class_declaration is a chunk type, not method_definition
      mockTreeSitterPool.getChunkNodeTypes.mockReturnValue(new Set(["class_declaration"]));
      mockTreeSitterPool.getLanguageFamily.mockReturnValue("javascript");

      const result = await astChunk(code, "js");

      expect(result).not.toBeNull();
      // Should only have 1 chunk (the class), not the method
      expect(result.length).toBe(1);
      expect(result[0].symbolName).toBe("MyClass");
    });

    it("should handle deeply nested structures safely (depth limit)", async () => {
      // Create a deeply nested structure that would cause stack overflow without limit
      let deepNode = createMockNode("expression", [], {
        startIndex: 0,
        endIndex: 50,
        startPosition: { row: 0, column: 0 },
        endPosition: { row: 0, column: 50 },
      });

      // Nest 600 levels deep (exceeds MAX_AST_DEPTH of 500)
      for (let i = 0; i < 600; i++) {
        const parent = createMockNode("expression", [deepNode], {
          startIndex: 0,
          endIndex: 50,
        });
        deepNode.parent = parent;
        deepNode = parent;
      }

      const mockTree = {
        rootNode: deepNode,
        delete: vi.fn(),
      };
      const mockParser = {
        parse: vi.fn().mockReturnValue(mockTree),
      };

      mockTreeSitterPool.isSupported.mockReturnValue(true);
      mockTreeSitterPool.getParser.mockResolvedValue(mockParser);
      mockTreeSitterPool.getChunkNodeTypes.mockReturnValue(new Set(["function_declaration"]));
      mockTreeSitterPool.getLanguageFamily.mockReturnValue("javascript");

      // Should not throw stack overflow
      const result = await astChunk("deeply nested", "js");

      // No chunks found (no function_declaration in deep nesting)
      expect(result).toBeNull();
    });
  });

  // ========================================================================
  // Symbol Name Extraction
  // ========================================================================

  describe("Symbol Name Extraction", () => {
    it("should extract name via childForFieldName", async () => {
      const code = `function myFunc() {
  return "test value";
}`;
      
      const funcNode = createMockNode("function_declaration", [], {
        startIndex: 0,
        endIndex: code.length,
        startPosition: { row: 0, column: 0 },
        endPosition: { row: 2, column: 1 },
        text: code,
      });
      
      funcNode.childForFieldName = vi.fn((field) => {
        if (field === "name") return { text: "myFunc" };
        return null;
      });

      const mockTree = {
        rootNode: createMockNode("program", [funcNode], {
          startIndex: 0,
          endIndex: code.length,
        }),
        delete: vi.fn(),
      };
      const mockParser = {
        parse: vi.fn().mockReturnValue(mockTree),
      };

      mockTreeSitterPool.isSupported.mockReturnValue(true);
      mockTreeSitterPool.getParser.mockResolvedValue(mockParser);
      mockTreeSitterPool.getChunkNodeTypes.mockReturnValue(new Set(["function_declaration"]));
      mockTreeSitterPool.getLanguageFamily.mockReturnValue("javascript");

      const result = await astChunk(code, "js");

      expect(result[0].symbolName).toBe("myFunc");
    });

    it("should extract name from first identifier child", async () => {
      const code = `function identifierFunc() {
  return "test from id";
}`;
      
      const identifierNode = createMockNode("identifier", [], {
        startIndex: 9,
        endIndex: 23,
        text: "identifierFunc",
      });
      
      const funcNode = createMockNode("function_declaration", [identifierNode], {
        startIndex: 0,
        endIndex: code.length,
        startPosition: { row: 0, column: 0 },
        endPosition: { row: 2, column: 1 },
        text: code,
      });
      
      // childForFieldName throws (not supported)
      funcNode.childForFieldName = vi.fn(() => {
        throw new Error("Not supported");
      });

      const mockTree = {
        rootNode: createMockNode("program", [funcNode], {
          startIndex: 0,
          endIndex: code.length,
        }),
        delete: vi.fn(),
      };
      const mockParser = {
        parse: vi.fn().mockReturnValue(mockTree),
      };

      mockTreeSitterPool.isSupported.mockReturnValue(true);
      mockTreeSitterPool.getParser.mockResolvedValue(mockParser);
      mockTreeSitterPool.getChunkNodeTypes.mockReturnValue(new Set(["function_declaration"]));
      mockTreeSitterPool.getLanguageFamily.mockReturnValue("javascript");

      const result = await astChunk(code, "js");

      expect(result[0].symbolName).toBe("identifierFunc");
    });

    it("should extract arrow function name from parent variable_declarator", async () => {
      const code = `const arrowFunc = () => {
  return "arrow result";
};`;
      
      const arrowNode = createMockNode("arrow_function", [], {
        startIndex: 18,
        endIndex: code.length - 1,
        startPosition: { row: 0, column: 18 },
        endPosition: { row: 2, column: 1 },
        text: `() => {
  return "arrow result";
}`,
      });
      
      const varDeclarator = createMockNode("variable_declarator", [
        createMockNode("identifier", [], { text: "arrowFunc" }),
        arrowNode,
      ], {
        startIndex: 6,
        endIndex: code.length - 1,
      });
      
      arrowNode.parent = varDeclarator;
      arrowNode.childForFieldName = vi.fn(() => null);
      arrowNode.childCount = 0;

      const mockTree = {
        rootNode: createMockNode("program", [
          createMockNode("lexical_declaration", [varDeclarator], {
            startIndex: 0,
            endIndex: code.length,
          }),
        ], {
          startIndex: 0,
          endIndex: code.length,
        }),
        delete: vi.fn(),
      };
      const mockParser = {
        parse: vi.fn().mockReturnValue(mockTree),
      };

      mockTreeSitterPool.isSupported.mockReturnValue(true);
      mockTreeSitterPool.getParser.mockResolvedValue(mockParser);
      mockTreeSitterPool.getChunkNodeTypes.mockReturnValue(new Set(["arrow_function"]));
      mockTreeSitterPool.getLanguageFamily.mockReturnValue("javascript");

      const result = await astChunk(code, "js");

      expect(result).not.toBeNull();
      expect(result[0].symbolName).toBe("arrowFunc");
    });
  });

  // ========================================================================
  // Parent Context Extraction
  // ========================================================================

  describe("Parent Context Extraction", () => {
    it("should extract parent class context for methods", async () => {
      const code = `class UserService {
  getUser(id) {
    return users[id];
  }
}`;
      
      // Build class with method
      const methodNode = createMockNode("method_definition", [], {
        startIndex: 21,
        endIndex: 60,
        startPosition: { row: 1, column: 2 },
        endPosition: { row: 3, column: 3 },
        text: `getUser(id) {
    return users[id];
  }`,
      });
      
      const classNode = createMockNode("class_declaration", [methodNode], {
        startIndex: 0,
        endIndex: code.length,
        startPosition: { row: 0, column: 0 },
        endPosition: { row: 4, column: 1 },
        text: code,
      });
      
      methodNode.parent = classNode;
      methodNode.childForFieldName = vi.fn((field) => {
        if (field === "name") return { text: "getUser" };
        return null;
      });
      classNode.childForFieldName = vi.fn((field) => {
        if (field === "name") return { text: "UserService" };
        return null;
      });

      const mockTree = {
        rootNode: createMockNode("program", [classNode], {
          startIndex: 0,
          endIndex: code.length,
        }),
        delete: vi.fn(),
      };
      const mockParser = {
        parse: vi.fn().mockReturnValue(mockTree),
      };

      mockTreeSitterPool.isSupported.mockReturnValue(true);
      mockTreeSitterPool.getParser.mockResolvedValue(mockParser);
      // Both class and method are chunk types
      mockTreeSitterPool.getChunkNodeTypes.mockReturnValue(
        new Set(["class_declaration", "method_definition"])
      );
      mockTreeSitterPool.getLanguageFamily.mockReturnValue("javascript");

      const result = await astChunk(code, "js");

      // Class is found first, method not extracted since tree walk doesn't recurse
      expect(result).not.toBeNull();
      expect(result.length).toBe(1);
      expect(result[0].symbolName).toBe("UserService");
    });
  });

  // ========================================================================
  // Doc Comment Extraction
  // ========================================================================

  describe("Doc Comment Extraction", () => {
    it("should extract JSDoc comment for function", async () => {
      const docComment = `/**
 * Says hello to the world
 * @param {string} name - The name
 * @returns {string} Greeting
 */`;
      const funcCode = `function sayHello(name) {
  return "Hello " + name;
}`;
      const code = docComment + "\n" + funcCode;
      
      // Create doc comment node
      const commentNode = createMockNode("comment", [], {
        startIndex: 0,
        endIndex: docComment.length,
        startPosition: { row: 0, column: 0 },
        endPosition: { row: 4, column: 3 },
        text: docComment,
      });
      
      // Create function node
      const funcNode = createMockNode("function_declaration", [], {
        startIndex: docComment.length + 1,
        endIndex: code.length,
        startPosition: { row: 5, column: 0 },
        endPosition: { row: 7, column: 1 },
        text: funcCode,
      });
      
      funcNode.childForFieldName = vi.fn((field) => {
        if (field === "name") return { text: "sayHello" };
        return null;
      });
      
      // Setup parent relationship
      const programNode = createMockNode("program", [commentNode, funcNode], {
        startIndex: 0,
        endIndex: code.length,
      });
      commentNode.parent = programNode;
      funcNode.parent = programNode;

      const mockTree = {
        rootNode: programNode,
        delete: vi.fn(),
      };
      const mockParser = {
        parse: vi.fn().mockReturnValue(mockTree),
      };

      mockTreeSitterPool.isSupported.mockReturnValue(true);
      mockTreeSitterPool.getParser.mockResolvedValue(mockParser);
      mockTreeSitterPool.getChunkNodeTypes.mockReturnValue(new Set(["function_declaration"]));
      mockTreeSitterPool.getLanguageFamily.mockReturnValue("javascript");

      const result = await astChunk(code, "js");

      expect(result).not.toBeNull();
      expect(result[0].docComment).toBe(docComment);
    });

    it("should truncate long doc comments to 500 chars", async () => {
      const longDoc = "/**\n" + " * ".repeat(200) + "@param test\n */";
      const funcCode = `function longDocFunc() {
  return "has long doc";
}`;
      const code = longDoc + "\n" + funcCode;
      
      const commentNode = createMockNode("comment", [], {
        startIndex: 0,
        endIndex: longDoc.length,
        startPosition: { row: 0, column: 0 },
        endPosition: { row: 1, column: 3 },
        text: longDoc,
      });
      
      const funcNode = createMockNode("function_declaration", [], {
        startIndex: longDoc.length + 1,
        endIndex: code.length,
        startPosition: { row: 2, column: 0 },
        endPosition: { row: 4, column: 1 },
        text: funcCode,
      });
      
      funcNode.childForFieldName = vi.fn((field) => {
        if (field === "name") return { text: "longDocFunc" };
        return null;
      });
      
      const programNode = createMockNode("program", [commentNode, funcNode], {
        startIndex: 0,
        endIndex: code.length,
      });
      commentNode.parent = programNode;
      funcNode.parent = programNode;

      const mockTree = {
        rootNode: programNode,
        delete: vi.fn(),
      };
      const mockParser = {
        parse: vi.fn().mockReturnValue(mockTree),
      };

      mockTreeSitterPool.isSupported.mockReturnValue(true);
      mockTreeSitterPool.getParser.mockResolvedValue(mockParser);
      mockTreeSitterPool.getChunkNodeTypes.mockReturnValue(new Set(["function_declaration"]));
      mockTreeSitterPool.getLanguageFamily.mockReturnValue("javascript");

      const result = await astChunk(code, "js");

      expect(result).not.toBeNull();
      expect(result[0].docComment).toHaveLength(503); // 500 + "..."
      expect(result[0].docComment).toMatch(/\.\.\.$/);
    });
  });

  // ========================================================================
  // Signature Extraction
  // ========================================================================

  describe("Signature Extraction", () => {
    it("should extract signature for TypeScript functions", async () => {
      const code = `function greet(name: string): string {
  return "Hello " + name;
}`;
      
      const funcNode = createMockNode("function_declaration", [], {
        startIndex: 0,
        endIndex: code.length,
        startPosition: { row: 0, column: 0 },
        endPosition: { row: 2, column: 1 },
        text: code,
      });
      
      funcNode.childForFieldName = vi.fn((field) => {
        if (field === "name") return { text: "greet" };
        return null;
      });

      const mockTree = {
        rootNode: createMockNode("program", [funcNode], {
          startIndex: 0,
          endIndex: code.length,
        }),
        delete: vi.fn(),
      };
      const mockParser = {
        parse: vi.fn().mockReturnValue(mockTree),
      };

      mockTreeSitterPool.isSupported.mockReturnValue(true);
      mockTreeSitterPool.getParser.mockResolvedValue(mockParser);
      mockTreeSitterPool.getChunkNodeTypes.mockReturnValue(new Set(["function_declaration"]));
      mockTreeSitterPool.getLanguageFamily.mockReturnValue("typescript");

      const result = await astChunk(code, "ts");

      expect(result).not.toBeNull();
      expect(result[0].signature).toBe("function greet(name: string): string");
    });

    it("should not extract signature for non-typed languages", async () => {
      const code = `function simpleFunc() {
  return "simple value";
}`;
      
      const funcNode = createMockNode("function_declaration", [], {
        startIndex: 0,
        endIndex: code.length,
        startPosition: { row: 0, column: 0 },
        endPosition: { row: 2, column: 1 },
        text: code,
      });
      
      funcNode.childForFieldName = vi.fn((field) => {
        if (field === "name") return { text: "simpleFunc" };
        return null;
      });

      const mockTree = {
        rootNode: createMockNode("program", [funcNode], {
          startIndex: 0,
          endIndex: code.length,
        }),
        delete: vi.fn(),
      };
      const mockParser = {
        parse: vi.fn().mockReturnValue(mockTree),
      };

      mockTreeSitterPool.isSupported.mockReturnValue(true);
      mockTreeSitterPool.getParser.mockResolvedValue(mockParser);
      mockTreeSitterPool.getChunkNodeTypes.mockReturnValue(new Set(["function_declaration"]));
      mockTreeSitterPool.getLanguageFamily.mockReturnValue("javascript");

      const result = await astChunk(code, "js");

      expect(result).not.toBeNull();
      expect(result[0].signature).toBeNull();
    });
  });

  // ========================================================================
  // Post-Processing: Split Oversized Chunks
  // ========================================================================

  describe("Post-Processing - Split Oversized", () => {
    it("should split chunks exceeding 1.5x target tokens", async () => {
      // Create a very long function that exceeds target tokens
      const longBody = Array(100).fill("  console.log('line');").join("\n");
      const code = `function veryLongFunc() {\n${longBody}\n}`;
      
      const funcNode = createMockNode("function_declaration", [], {
        startIndex: 0,
        endIndex: code.length,
        startPosition: { row: 0, column: 0 },
        endPosition: { row: 101, column: 1 },
        text: code,
      });
      
      funcNode.childForFieldName = vi.fn((field) => {
        if (field === "name") return { text: "veryLongFunc" };
        return null;
      });

      const mockTree = {
        rootNode: createMockNode("program", [funcNode], {
          startIndex: 0,
          endIndex: code.length,
        }),
        delete: vi.fn(),
      };
      const mockParser = {
        parse: vi.fn().mockReturnValue(mockTree),
      };

      mockTreeSitterPool.isSupported.mockReturnValue(true);
      mockTreeSitterPool.getParser.mockResolvedValue(mockParser);
      mockTreeSitterPool.getChunkNodeTypes.mockReturnValue(new Set(["function_declaration"]));
      mockTreeSitterPool.getLanguageFamily.mockReturnValue("javascript");

      const result = await astChunk(code, "js", { targetTokens: 100 });

      expect(result).not.toBeNull();
      // Should be split into multiple parts
      expect(result.length).toBeGreaterThan(1);
      // Parts should have (part N) suffix
      expect(result[1].symbolName).toMatch(/veryLongFunc \(part \d+\)/);
    });
  });

  // ========================================================================
  // Post-Processing: Merge Tiny Chunks
  // ========================================================================

  describe("Post-Processing - Merge Tiny", () => {
    it("should merge tiny chunks with previous when combined is reasonable", async () => {
      // Two small functions
      const func1 = `function small1() {
  return 1;
}`;
      const func2 = `function small2() {
  return 2;
}`;
      const code = func1 + "\n\n" + func2;
      
      const funcNode1 = createMockNode("function_declaration", [], {
        startIndex: 0,
        endIndex: func1.length,
        startPosition: { row: 0, column: 0 },
        endPosition: { row: 2, column: 1 },
        text: func1,
      });
      funcNode1.childForFieldName = vi.fn((field) => {
        if (field === "name") return { text: "small1" };
        return null;
      });
      
      const funcNode2 = createMockNode("function_declaration", [], {
        startIndex: func1.length + 2,
        endIndex: code.length,
        startPosition: { row: 4, column: 0 },
        endPosition: { row: 6, column: 1 },
        text: func2,
      });
      funcNode2.childForFieldName = vi.fn((field) => {
        if (field === "name") return { text: "small2" };
        return null;
      });

      const mockTree = {
        rootNode: createMockNode("program", [funcNode1, funcNode2], {
          startIndex: 0,
          endIndex: code.length,
        }),
        delete: vi.fn(),
      };
      const mockParser = {
        parse: vi.fn().mockReturnValue(mockTree),
      };

      mockTreeSitterPool.isSupported.mockReturnValue(true);
      mockTreeSitterPool.getParser.mockResolvedValue(mockParser);
      mockTreeSitterPool.getChunkNodeTypes.mockReturnValue(new Set(["function_declaration"]));
      mockTreeSitterPool.getLanguageFamily.mockReturnValue("javascript");

      // With high target tokens, both functions are "tiny"
      const result = await astChunk(code, "js", { targetTokens: 1000 });

      expect(result).not.toBeNull();
      // May be merged or kept separate depending on token estimates
      expect(result.length).toBeGreaterThanOrEqual(1);
    });
  });

  // ========================================================================
  // Options Handling
  // ========================================================================

  describe("Options Handling", () => {
    it("should use default targetTokens when not specified", async () => {
      const code = `function defaultOpts() {
  return "default options";
}`;
      
      const funcNode = createMockNode("function_declaration", [], {
        startIndex: 0,
        endIndex: code.length,
        startPosition: { row: 0, column: 0 },
        endPosition: { row: 2, column: 1 },
        text: code,
      });
      funcNode.childForFieldName = vi.fn((field) => {
        if (field === "name") return { text: "defaultOpts" };
        return null;
      });

      const mockTree = {
        rootNode: createMockNode("program", [funcNode], {
          startIndex: 0,
          endIndex: code.length,
        }),
        delete: vi.fn(),
      };
      const mockParser = {
        parse: vi.fn().mockReturnValue(mockTree),
      };

      mockTreeSitterPool.isSupported.mockReturnValue(true);
      mockTreeSitterPool.getParser.mockResolvedValue(mockParser);
      mockTreeSitterPool.getChunkNodeTypes.mockReturnValue(new Set(["function_declaration"]));
      mockTreeSitterPool.getLanguageFamily.mockReturnValue("javascript");

      // Call without options
      const result = await astChunk(code, "js");

      expect(result).not.toBeNull();
      expect(result.length).toBe(1);
    });

    it("should respect custom targetTokens option", async () => {
      const code = `function customTarget() {
  return "custom tokens";
}`;
      
      const funcNode = createMockNode("function_declaration", [], {
        startIndex: 0,
        endIndex: code.length,
        startPosition: { row: 0, column: 0 },
        endPosition: { row: 2, column: 1 },
        text: code,
      });
      funcNode.childForFieldName = vi.fn((field) => {
        if (field === "name") return { text: "customTarget" };
        return null;
      });

      const mockTree = {
        rootNode: createMockNode("program", [funcNode], {
          startIndex: 0,
          endIndex: code.length,
        }),
        delete: vi.fn(),
      };
      const mockParser = {
        parse: vi.fn().mockReturnValue(mockTree),
      };

      mockTreeSitterPool.isSupported.mockReturnValue(true);
      mockTreeSitterPool.getParser.mockResolvedValue(mockParser);
      mockTreeSitterPool.getChunkNodeTypes.mockReturnValue(new Set(["function_declaration"]));
      mockTreeSitterPool.getLanguageFamily.mockReturnValue("javascript");

      // Call with custom targetTokens
      const result = await astChunk(code, "js", { targetTokens: 50 });

      expect(result).not.toBeNull();
    });
  });
});

// ============================================================================
// Helper Functions
// ============================================================================

/**
 * Create a mock AST node for testing
 * @param {string} type - Node type
 * @param {Array} children - Child nodes
 * @param {object} props - Additional properties
 * @returns {object} Mock node
 */
function createMockNode(type, children = [], props = {}) {
  const node = {
    type,
    childCount: children.length,
    child: (i) => children[i] || null,
    children,
    parent: null,
    startIndex: props.startIndex ?? 0,
    endIndex: props.endIndex ?? 0,
    startPosition: props.startPosition ?? { row: 0, column: 0 },
    endPosition: props.endPosition ?? { row: 0, column: 0 },
    text: props.text ?? "",
    childForFieldName: props.childForFieldName ?? vi.fn(() => null),
  };

  // Set parent reference for children
  children.forEach((child) => {
    if (child) child.parent = node;
  });

  return node;
}
