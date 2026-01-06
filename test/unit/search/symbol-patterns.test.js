/**
 * Unit tests for Symbol Patterns Module
 * 
 * Tests the symbol patterns module which handles:
 * - SYMBOL_PATTERNS: Language-specific regex patterns
 * - SIMPLE_SYMBOL_PATTERNS: Quick language-agnostic patterns
 * - EXTENSION_TO_PATTERN: File extension mapping
 * - getPatternsForExtension(): Get patterns for file type
 * - extractSymbols(): Extract symbol names from content
 * 
 * @module test/unit/search/symbol-patterns.test
 */

import { describe, it, expect } from "vitest";
import {
  SYMBOL_PATTERNS,
  SIMPLE_SYMBOL_PATTERNS,
  EXTENSION_TO_PATTERN,
  getPatternsForExtension,
  extractSymbols,
} from "../../../src/search/symbol-patterns.js";

describe("symbol-patterns", () => {
  // ============ SYMBOL_PATTERNS Tests ============

  describe("SYMBOL_PATTERNS", () => {
    it("should have JavaScript patterns", () => {
      expect(SYMBOL_PATTERNS).toHaveProperty("js");
      expect(SYMBOL_PATTERNS.js).toBeInstanceOf(Array);
      expect(SYMBOL_PATTERNS.js.length).toBeGreaterThan(0);
    });

    it("should have Python patterns", () => {
      expect(SYMBOL_PATTERNS).toHaveProperty("py");
      expect(SYMBOL_PATTERNS.py.length).toBeGreaterThan(0);
    });

    it("should have Go patterns", () => {
      expect(SYMBOL_PATTERNS).toHaveProperty("go");
      expect(SYMBOL_PATTERNS.go.length).toBeGreaterThan(0);
    });

    it("should have Rust patterns", () => {
      expect(SYMBOL_PATTERNS).toHaveProperty("rs");
      expect(SYMBOL_PATTERNS.rs.length).toBeGreaterThan(0);
    });

    it("should have Ruby patterns", () => {
      expect(SYMBOL_PATTERNS).toHaveProperty("rb");
      expect(SYMBOL_PATTERNS.rb.length).toBeGreaterThan(0);
    });

    it("should have PHP patterns", () => {
      expect(SYMBOL_PATTERNS).toHaveProperty("php");
      expect(SYMBOL_PATTERNS.php.length).toBeGreaterThan(0);
    });

    it("should have Java patterns", () => {
      expect(SYMBOL_PATTERNS).toHaveProperty("java");
      expect(SYMBOL_PATTERNS.java.length).toBeGreaterThan(0);
    });

    describe("JavaScript patterns", () => {
      it("should match function declarations", () => {
        const content = "function getUserById(id) {}";
        const patterns = SYMBOL_PATTERNS.js;
        
        let matched = false;
        for (const pattern of patterns) {
          pattern.lastIndex = 0;
          const match = pattern.exec(content);
          if (match && match[1] === "getUserById") {
            matched = true;
            break;
          }
        }
        
        expect(matched).toBe(true);
      });

      it("should match async functions", () => {
        const content = "async function fetchData() {}";
        const patterns = SYMBOL_PATTERNS.js;
        
        let matched = false;
        for (const pattern of patterns) {
          pattern.lastIndex = 0;
          const match = pattern.exec(content);
          if (match && match[1] === "fetchData") {
            matched = true;
            break;
          }
        }
        
        expect(matched).toBe(true);
      });

      it("should match class declarations", () => {
        const content = "class UserService {}";
        const patterns = SYMBOL_PATTERNS.js;
        
        let matched = false;
        for (const pattern of patterns) {
          pattern.lastIndex = 0;
          const match = pattern.exec(content);
          if (match && match[1] === "UserService") {
            matched = true;
            break;
          }
        }
        
        expect(matched).toBe(true);
      });

      it("should match exported functions", () => {
        const content = "export function helper() {}";
        const patterns = SYMBOL_PATTERNS.js;
        
        let matched = false;
        for (const pattern of patterns) {
          pattern.lastIndex = 0;
          const match = pattern.exec(content);
          if (match && match[1] === "helper") {
            matched = true;
            break;
          }
        }
        
        expect(matched).toBe(true);
      });

      it("should match const arrow functions", () => {
        const content = "const myFunc = () => {}";
        const patterns = SYMBOL_PATTERNS.js;
        
        let matched = false;
        for (const pattern of patterns) {
          pattern.lastIndex = 0;
          const match = pattern.exec(content);
          if (match && match[1] === "myFunc") {
            matched = true;
            break;
          }
        }
        
        expect(matched).toBe(true);
      });
    });

    describe("Python patterns", () => {
      it("should match def statements", () => {
        const content = "def get_user(user_id):";
        const patterns = SYMBOL_PATTERNS.py;
        
        let matched = false;
        for (const pattern of patterns) {
          pattern.lastIndex = 0;
          const match = pattern.exec(content);
          if (match && match[1] === "get_user") {
            matched = true;
            break;
          }
        }
        
        expect(matched).toBe(true);
      });

      it("should match class statements", () => {
        const content = "class UserModel:";
        const patterns = SYMBOL_PATTERNS.py;
        
        let matched = false;
        for (const pattern of patterns) {
          pattern.lastIndex = 0;
          const match = pattern.exec(content);
          if (match && match[1] === "UserModel") {
            matched = true;
            break;
          }
        }
        
        expect(matched).toBe(true);
      });

      it("should match lambda assignments", () => {
        const content = "square = lambda x: x * x";
        const patterns = SYMBOL_PATTERNS.py;
        
        let matched = false;
        for (const pattern of patterns) {
          pattern.lastIndex = 0;
          const match = pattern.exec(content);
          if (match && match[1] === "square") {
            matched = true;
            break;
          }
        }
        
        expect(matched).toBe(true);
      });
    });
  });

  // ============ SIMPLE_SYMBOL_PATTERNS Tests ============

  describe("SIMPLE_SYMBOL_PATTERNS", () => {
    it("should be an array of patterns", () => {
      expect(SIMPLE_SYMBOL_PATTERNS).toBeInstanceOf(Array);
      expect(SIMPLE_SYMBOL_PATTERNS.length).toBeGreaterThan(0);
    });

    it("should match function keyword", () => {
      const content = "function test() {}";
      
      for (const pattern of SIMPLE_SYMBOL_PATTERNS) {
        pattern.lastIndex = 0;
        const match = pattern.exec(content);
        if (match) {
          expect(match[1]).toBe("test");
          return;
        }
      }
      
      throw new Error("No pattern matched");
    });

    it("should match class keyword", () => {
      const content = "class MyClass {}";
      
      for (const pattern of SIMPLE_SYMBOL_PATTERNS) {
        pattern.lastIndex = 0;
        const match = pattern.exec(content);
        if (match) {
          expect(match[1]).toBe("MyClass");
          return;
        }
      }
      
      throw new Error("No pattern matched");
    });

    it("should match export statements", () => {
      const content = "export function exportedFunc() {}";
      
      let matched = false;
      for (const pattern of SIMPLE_SYMBOL_PATTERNS) {
        pattern.lastIndex = 0;
        const match = pattern.exec(content);
        if (match && match[1] === "exportedFunc") {
          matched = true;
          break;
        }
      }
      
      expect(matched).toBe(true);
    });
  });

  // ============ EXTENSION_TO_PATTERN Tests ============

  describe("EXTENSION_TO_PATTERN", () => {
    it("should map js/jsx/ts/tsx to js patterns", () => {
      expect(EXTENSION_TO_PATTERN.js).toBe("js");
      expect(EXTENSION_TO_PATTERN.jsx).toBe("js");
      expect(EXTENSION_TO_PATTERN.ts).toBe("js");
      expect(EXTENSION_TO_PATTERN.tsx).toBe("js");
      expect(EXTENSION_TO_PATTERN.mjs).toBe("js");
      expect(EXTENSION_TO_PATTERN.cjs).toBe("js");
    });

    it("should map py/pyw to py patterns", () => {
      expect(EXTENSION_TO_PATTERN.py).toBe("py");
      expect(EXTENSION_TO_PATTERN.pyw).toBe("py");
    });

    it("should map go to go patterns", () => {
      expect(EXTENSION_TO_PATTERN.go).toBe("go");
    });

    it("should map rs to rs patterns", () => {
      expect(EXTENSION_TO_PATTERN.rs).toBe("rs");
    });

    it("should map java/kt/scala/cs to java patterns", () => {
      expect(EXTENSION_TO_PATTERN.java).toBe("java");
      expect(EXTENSION_TO_PATTERN.kt).toBe("java");
      expect(EXTENSION_TO_PATTERN.scala).toBe("java");
      expect(EXTENSION_TO_PATTERN.cs).toBe("java");
    });

    it("should map rb/rake to rb patterns", () => {
      expect(EXTENSION_TO_PATTERN.rb).toBe("rb");
      expect(EXTENSION_TO_PATTERN.rake).toBe("rb");
    });

    it("should map php/phtml to php patterns", () => {
      expect(EXTENSION_TO_PATTERN.php).toBe("php");
      expect(EXTENSION_TO_PATTERN.phtml).toBe("php");
    });
  });

  // ============ getPatternsForExtension Tests ============

  describe("getPatternsForExtension", () => {
    it("should return js patterns for js extension", () => {
      const patterns = getPatternsForExtension("js");
      expect(patterns).toBe(SYMBOL_PATTERNS.js);
    });

    it("should return py patterns for py extension", () => {
      const patterns = getPatternsForExtension("py");
      expect(patterns).toBe(SYMBOL_PATTERNS.py);
    });

    it("should return go patterns for go extension", () => {
      const patterns = getPatternsForExtension("go");
      expect(patterns).toBe(SYMBOL_PATTERNS.go);
    });

    it("should return rs patterns for rs extension", () => {
      const patterns = getPatternsForExtension("rs");
      expect(patterns).toBe(SYMBOL_PATTERNS.rs);
    });

    it("should return js patterns for unknown extensions", () => {
      const patterns = getPatternsForExtension("unknown");
      expect(patterns).toBe(SYMBOL_PATTERNS.js);
    });

    it("should handle TypeScript extensions", () => {
      const patterns = getPatternsForExtension("ts");
      expect(patterns).toBe(SYMBOL_PATTERNS.js);
    });
  });

  // ============ extractSymbols Tests ============

  describe("extractSymbols", () => {
    it("should extract function names from JavaScript", () => {
      const content = `
        function getUserById(id) { return users[id]; }
        function deleteUser(id) { delete users[id]; }
      `;
      
      const symbols = extractSymbols(content, "js");
      
      expect(symbols).toContain("get");
      expect(symbols).toContain("user");
      expect(symbols).toContain("delete");
    });

    it("should extract class names", () => {
      const content = "class AuthenticationService {}";
      
      const symbols = extractSymbols(content, "js");
      
      expect(symbols).toContain("authentication");
      expect(symbols).toContain("service");
    });

    it("should split camelCase into words", () => {
      const content = "function getUserById() {}";
      
      const symbols = extractSymbols(content, "js");
      
      expect(symbols).toContain("get");
      expect(symbols).toContain("user");
      expect(symbols).toContain("by");
      expect(symbols).toContain("id");
    });

    it("should split snake_case into words", () => {
      const content = "def get_user_by_id():";
      
      const symbols = extractSymbols(content, "py");
      
      expect(symbols).toContain("get");
      expect(symbols).toContain("user");
    });

    it("should return lowercase symbols", () => {
      const content = "function GetUserById() {}";
      
      const symbols = extractSymbols(content, "js");
      
      symbols.forEach(s => {
        expect(s).toBe(s.toLowerCase());
      });
    });

    it("should return unique symbols", () => {
      const content = `
        function getUser() {}
        function getUserById() {}
        function updateUser() {}
      `;
      
      const symbols = extractSymbols(content, "js");
      const unique = [...new Set(symbols)];
      
      expect(symbols.length).toBe(unique.length);
    });

    it("should return empty array for empty content", () => {
      const symbols = extractSymbols("", "js");
      expect(symbols).toEqual([]);
    });

    it("should return empty array for null content", () => {
      const symbols = extractSymbols(null, "js");
      expect(symbols).toEqual([]);
    });

    it("should skip very large content (security)", () => {
      const largeContent = "function test() {}".repeat(100000);
      
      const symbols = extractSymbols(largeContent, "js");
      
      // Should return empty due to MAX_SYMBOL_CONTENT_LENGTH
      expect(symbols).toEqual([]);
    });

    it("should limit number of symbols extracted (security)", () => {
      // Create content with many functions
      const manyFunctions = Array.from({ length: 1000 }, (_, i) => 
        `function func${i}() {}`
      ).join("\n");
      
      const symbols = extractSymbols(manyFunctions, "js");
      
      // Should be limited by MAX_SYMBOLS_PER_CHUNK
      expect(symbols.length).toBeLessThanOrEqual(500);
    });

    it("should skip very short symbol names", () => {
      const content = "function a() {}"; // Single char name
      
      const symbols = extractSymbols(content, "js");
      
      expect(symbols).not.toContain("a");
    });

    it("should skip very long symbol names", () => {
      const longName = "a".repeat(150);
      const content = `function ${longName}() {}`;
      
      const symbols = extractSymbols(content, "js");
      
      // Should not contain the full long name
      expect(symbols.some(s => s.length > 100)).toBe(false);
    });

    it("should extract from Python code", () => {
      const content = `
def calculate_total(items):
    return sum(items)

class ShoppingCart:
    pass
      `;
      
      const symbols = extractSymbols(content, "py");
      
      expect(symbols).toContain("calculate");
      expect(symbols).toContain("total");
      expect(symbols).toContain("shopping");
      expect(symbols).toContain("cart");
    });

    it("should extract from Go code", () => {
      const content = `
func GetUserById(id int) User {
    return users[id]
}

type UserService struct {}
      `;
      
      const symbols = extractSymbols(content, "go");
      
      expect(symbols).toContain("get");
      expect(symbols).toContain("user");
    });

    it("should extract from Rust code", () => {
      const content = `
fn calculate_hash(data: &[u8]) -> u64 {
    0
}

struct UserAccount {}
      `;
      
      const symbols = extractSymbols(content, "rs");
      
      expect(symbols).toContain("calculate");
      expect(symbols).toContain("hash");
      expect(symbols).toContain("user");
      expect(symbols).toContain("account");
    });

    it("should use js patterns for unknown extensions", () => {
      const content = "function test() {}";
      
      const symbols = extractSymbols(content, "unknown");
      
      expect(symbols).toContain("test");
    });
  });

  // ============ Security Tests ============

  describe("security", () => {
    it("should not be vulnerable to ReDoS (pattern safety)", () => {
      // All patterns use \w+ which is atomic
      const evilInput = "a".repeat(10000) + "!";
      
      const start = Date.now();
      
      for (const patterns of Object.values(SYMBOL_PATTERNS)) {
        for (const pattern of patterns) {
          pattern.lastIndex = 0;
          pattern.exec(evilInput);
        }
      }
      
      const duration = Date.now() - start;
      
      // Should complete quickly (< 500ms), not hang
      expect(duration).toBeLessThan(500);
    });

    it("should handle adversarial input without hanging", () => {
      const adversarial = `
        ${"function f() {}\n".repeat(1000)}
        ${"class C {}\n".repeat(1000)}
      `;
      
      const start = Date.now();
      extractSymbols(adversarial, "js");
      const duration = Date.now() - start;
      
      // Should complete in reasonable time
      expect(duration).toBeLessThan(2000);
    });
  });
});
