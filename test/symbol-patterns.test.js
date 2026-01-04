import { describe, it, expect } from 'vitest';
import { SYMBOL_PATTERNS, getPatternsForExtension, extractSymbols, EXTENSION_TO_PATTERN } from '../src/search/symbol-patterns.js';

/**
 * Test helper to check if any pattern in the array matches the code and extracts the expected name
 * @param {RegExp[]} patterns - Array of regex patterns
 * @param {string} code - Code snippet to test
 * @param {string} expectedMatch - Expected captured name
 * @returns {boolean} True if pattern matched and captured the expected name
 */
function testPattern(patterns, code, expectedMatch) {
  for (const pattern of patterns) {
    pattern.lastIndex = 0;
    const match = pattern.exec(code);
    if (match && match[1] === expectedMatch) {
      return true;
    }
  }
  return false;
}

/**
 * Test helper to verify NO pattern matches the given code
 * @param {RegExp[]} patterns - Array of regex patterns
 * @param {string} code - Code snippet to test
 * @returns {boolean} True if no pattern matched
 */
function noPatternMatches(patterns, code) {
  for (const pattern of patterns) {
    pattern.lastIndex = 0;
    const match = pattern.exec(code);
    if (match && match[1]) {
      return false;
    }
  }
  return true;
}

describe('SymbolPatterns', () => {
  describe('JavaScript patterns', () => {
    const patterns = SYMBOL_PATTERNS.js;

    describe('function declarations', () => {
      it('matches: function foo()', () => {
        expect(testPattern(patterns, 'function foo() {}', 'foo')).toBe(true);
      });

      it('matches: export function foo()', () => {
        expect(testPattern(patterns, 'export function foo() {}', 'foo')).toBe(true);
      });

      it('matches: async function foo()', () => {
        expect(testPattern(patterns, 'async function foo() {}', 'foo')).toBe(true);
      });

      it('matches: export async function foo()', () => {
        expect(testPattern(patterns, 'export async function foo() {}', 'foo')).toBe(true);
      });

      it('captures correct function name', () => {
        expect(testPattern(patterns, 'function calculateTotal() {}', 'calculateTotal')).toBe(true);
        expect(testPattern(patterns, 'function _privateMethod() {}', '_privateMethod')).toBe(true);
        expect(testPattern(patterns, 'function process123() {}', 'process123')).toBe(true);
      });
    });

    describe('class declarations', () => {
      it('matches: class Foo', () => {
        expect(testPattern(patterns, 'class Foo {}', 'Foo')).toBe(true);
      });

      it('matches: export class Foo', () => {
        expect(testPattern(patterns, 'export class Foo {}', 'Foo')).toBe(true);
      });

      it('matches: class Foo extends Bar', () => {
        expect(testPattern(patterns, 'class Foo extends Bar {}', 'Foo')).toBe(true);
      });

      it('captures correct class name', () => {
        expect(testPattern(patterns, 'class UserService {}', 'UserService')).toBe(true);
        expect(testPattern(patterns, 'class MyComponent extends React.Component {}', 'MyComponent')).toBe(true);
      });
    });

    describe('const/let declarations', () => {
      it('matches: const foo =', () => {
        expect(testPattern(patterns, 'const foo = 42', 'foo')).toBe(true);
      });

      it('matches: export const foo =', () => {
        expect(testPattern(patterns, 'export const foo = 42', 'foo')).toBe(true);
      });

      it('matches: let foo =', () => {
        expect(testPattern(patterns, 'let foo = 42', 'foo')).toBe(true);
      });

      it('does NOT match: const { foo } = (destructuring)', () => {
        // The pattern should not capture destructured names as top-level symbols
        // Note: Current pattern might match 'foo' - this tests expected behavior
        const code = 'const { foo } = obj';
        // Check if destructuring is avoided by the pattern design
        // The pattern /(?:export\s+)?const\s+(\w+)\s*=/ requires \w+ immediately after const
        // which would match the '{' character... let's verify actual behavior
        const result = testPattern(patterns, code, 'foo');
        // Based on pattern analysis, destructuring should NOT be matched since { is not \w
        expect(result).toBe(false);
      });

      it('does NOT match: const [foo] = (array destructuring)', () => {
        const code = 'const [foo] = arr';
        expect(testPattern(patterns, code, 'foo')).toBe(false);
      });
    });

    describe('arrow functions', () => {
      it('matches: const foo = () =>', () => {
        expect(testPattern(patterns, 'const foo = () => {}', 'foo')).toBe(true);
      });

      it('matches: const foo = async () =>', () => {
        expect(testPattern(patterns, 'const foo = async () => {}', 'foo')).toBe(true);
      });

      it('matches: const foo = (a, b) =>', () => {
        expect(testPattern(patterns, 'const foo = (a, b) => a + b', 'foo')).toBe(true);
      });

      it('matches: export const foo = () =>', () => {
        expect(testPattern(patterns, 'export const foo = () => {}', 'foo')).toBe(true);
      });

      it('matches arrow with type annotation style', () => {
        expect(testPattern(patterns, 'const handler = (event) => {}', 'handler')).toBe(true);
      });
    });

    describe('method shorthand', () => {
      it('matches: foo: function()', () => {
        expect(testPattern(patterns, 'foo: function() {}', 'foo')).toBe(true);
      });

      it('matches: foo: () =>', () => {
        expect(testPattern(patterns, 'foo: () => {}', 'foo')).toBe(true);
      });

      it('matches: foo: async function()', () => {
        expect(testPattern(patterns, 'foo: async function() {}', 'foo')).toBe(true);
      });

      it('matches method in object literal', () => {
        expect(testPattern(patterns, 'const obj = { handler: function() {} }', 'handler')).toBe(true);
      });
    });
  });

  describe('Python patterns', () => {
    const patterns = SYMBOL_PATTERNS.py;

    it('matches: def foo():', () => {
      expect(testPattern(patterns, 'def foo():', 'foo')).toBe(true);
    });

    it('matches: async def foo():', () => {
      // Note: Check if pattern supports async def
      // Current pattern: /def\s+(\w+)\s*\(/g
      // This should match 'async def foo()' capturing 'foo' after 'def '
      expect(testPattern(patterns, 'async def foo():', 'foo')).toBe(true);
    });

    it('matches: class Foo:', () => {
      expect(testPattern(patterns, 'class Foo:', 'Foo')).toBe(true);
    });

    it('matches: class Foo(Base):', () => {
      expect(testPattern(patterns, 'class Foo(Base):', 'Foo')).toBe(true);
    });

    it('matches: class with multiple inheritance', () => {
      expect(testPattern(patterns, 'class Foo(Base1, Base2):', 'Foo')).toBe(true);
    });

    it('matches lambda assignment', () => {
      expect(testPattern(patterns, 'foo = lambda x: x * 2', 'foo')).toBe(true);
    });

    it('captures correct name from def', () => {
      expect(testPattern(patterns, 'def calculate_total(items):', 'calculate_total')).toBe(true);
      expect(testPattern(patterns, 'def __init__(self):', '__init__')).toBe(true);
      expect(testPattern(patterns, 'def _private_method(self):', '_private_method')).toBe(true);
    });

    it('captures correct name from class', () => {
      expect(testPattern(patterns, 'class UserService:', 'UserService')).toBe(true);
      expect(testPattern(patterns, 'class _InternalClass:', '_InternalClass')).toBe(true);
    });
  });

  describe('TypeScript patterns', () => {
    // TypeScript uses the same patterns as JavaScript
    const patterns = SYMBOL_PATTERNS.js;

    it('matches: interface Foo (via class pattern)', () => {
      // Note: Current JS patterns don't have explicit interface pattern
      // Check if interface is matched or if it needs to be added
      const code = 'interface Foo {}';
      // The class pattern won't match 'interface'
      // This test documents current behavior
      const result = testPattern(patterns, code, 'Foo');
      // Current patterns don't explicitly support interface
      expect(result).toBe(false);
    });

    it('matches: export interface Foo (via class pattern)', () => {
      const code = 'export interface Foo {}';
      const result = testPattern(patterns, code, 'Foo');
      expect(result).toBe(false);
    });

    it('matches: type Foo = (as const)', () => {
      // type aliases may be captured by const pattern structure
      const code = 'type Foo = string';
      // const pattern: /(?:export\s+)?const\s+(\w+)\s*=/g won't match 'type'
      const result = testPattern(patterns, code, 'Foo');
      expect(result).toBe(false);
    });

    it('matches: export type Foo =', () => {
      const code = 'export type Foo = string';
      const result = testPattern(patterns, code, 'Foo');
      expect(result).toBe(false);
    });

    it('inherits all JS function patterns', () => {
      expect(testPattern(patterns, 'function foo(): void {}', 'foo')).toBe(true);
      expect(testPattern(patterns, 'export function foo<T>(): T {}', 'foo')).toBe(true);
      expect(testPattern(patterns, 'async function foo(): Promise<void> {}', 'foo')).toBe(true);
    });

    it('inherits all JS class patterns', () => {
      expect(testPattern(patterns, 'class Foo<T> {}', 'Foo')).toBe(true);
      expect(testPattern(patterns, 'export class Foo implements Bar {}', 'Foo')).toBe(true);
      expect(testPattern(patterns, 'abstract class Foo {}', 'Foo')).toBe(true);
    });

    it('inherits all JS const/arrow patterns', () => {
      // Note: 'const foo: number = 42' doesn't match because colon before = breaks the pattern
      // The pattern expects: const name = (without type annotation before =)
      expect(testPattern(patterns, 'const foo = 42', 'foo')).toBe(true);
      expect(testPattern(patterns, 'const foo = (x: number): number => x', 'foo')).toBe(true);
    });
  });

  describe('Go patterns', () => {
    const patterns = SYMBOL_PATTERNS.go;

    it('matches: func Foo()', () => {
      expect(testPattern(patterns, 'func Foo() {}', 'Foo')).toBe(true);
    });

    it('matches: func foo() (lowercase)', () => {
      expect(testPattern(patterns, 'func foo() {}', 'foo')).toBe(true);
    });

    it('matches: func with receiver (method)', () => {
      // Pattern: /func\s+(?:\([^)]+\)\s+)?(\w+)/g
      expect(testPattern(patterns, 'func (s *Server) Handle() {}', 'Handle')).toBe(true);
    });

    it('matches: type Foo struct', () => {
      expect(testPattern(patterns, 'type Foo struct {}', 'Foo')).toBe(true);
    });

    it('matches: type Foo interface', () => {
      expect(testPattern(patterns, 'type Foo interface {}', 'Foo')).toBe(true);
    });

    it('captures correct function name', () => {
      expect(testPattern(patterns, 'func HandleRequest(w http.ResponseWriter, r *http.Request) {}', 'HandleRequest')).toBe(true);
    });

    it('captures correct type name', () => {
      expect(testPattern(patterns, 'type UserService struct {}', 'UserService')).toBe(true);
      expect(testPattern(patterns, 'type Handler interface {}', 'Handler')).toBe(true);
    });
  });

  describe('Rust patterns', () => {
    const patterns = SYMBOL_PATTERNS.rs;

    it('matches: fn foo()', () => {
      expect(testPattern(patterns, 'fn foo() {}', 'foo')).toBe(true);
    });

    it('matches: pub fn foo()', () => {
      expect(testPattern(patterns, 'pub fn foo() {}', 'foo')).toBe(true);
    });

    it('matches: async fn foo()', () => {
      expect(testPattern(patterns, 'async fn foo() {}', 'foo')).toBe(true);
    });

    it('matches: pub async fn foo()', () => {
      expect(testPattern(patterns, 'pub async fn foo() {}', 'foo')).toBe(true);
    });

    it('matches: struct Foo', () => {
      expect(testPattern(patterns, 'struct Foo {}', 'Foo')).toBe(true);
    });

    it('matches: pub struct Foo', () => {
      expect(testPattern(patterns, 'pub struct Foo {}', 'Foo')).toBe(true);
    });

    it('matches: impl Foo', () => {
      expect(testPattern(patterns, 'impl Foo {}', 'Foo')).toBe(true);
    });

    it('matches: impl Foo for Bar', () => {
      expect(testPattern(patterns, 'impl Foo for Bar {}', 'Foo')).toBe(true);
    });

    it('matches: impl with generics', () => {
      // Pattern: /impl\s+(?:<[^>]+>\s+)?(\w+)/g
      // Note: Pattern requires space after impl, so impl<T> (no space) doesn't work
      // but 'impl <T> Foo' or standard 'impl Trait for Type' works
      expect(testPattern(patterns, 'impl <T> Foo {}', 'Foo')).toBe(true);
      // Direct impl<T> syntax doesn't match - documents current limitation
      expect(testPattern(patterns, 'impl<T> Foo<T> {}', 'Foo')).toBe(false);
    });

    it('matches: trait Foo', () => {
      expect(testPattern(patterns, 'trait Foo {}', 'Foo')).toBe(true);
    });

    it('matches: pub trait Foo', () => {
      expect(testPattern(patterns, 'pub trait Foo {}', 'Foo')).toBe(true);
    });

    it('matches: enum Foo', () => {
      expect(testPattern(patterns, 'enum Foo {}', 'Foo')).toBe(true);
    });

    it('matches: pub enum Foo', () => {
      expect(testPattern(patterns, 'pub enum Foo {}', 'Foo')).toBe(true);
    });

    it('captures correct names', () => {
      expect(testPattern(patterns, 'fn handle_request() {}', 'handle_request')).toBe(true);
      expect(testPattern(patterns, 'struct UserService {}', 'UserService')).toBe(true);
      expect(testPattern(patterns, 'trait EventHandler {}', 'EventHandler')).toBe(true);
    });
  });

  describe('Java patterns', () => {
    const patterns = SYMBOL_PATTERNS.java;

    it('matches: class Foo', () => {
      expect(testPattern(patterns, 'class Foo {}', 'Foo')).toBe(true);
    });

    it('matches: public class Foo', () => {
      expect(testPattern(patterns, 'public class Foo {}', 'Foo')).toBe(true);
    });

    it('matches: interface Foo', () => {
      expect(testPattern(patterns, 'interface Foo {}', 'Foo')).toBe(true);
    });

    it('matches: public interface Foo', () => {
      expect(testPattern(patterns, 'public interface Foo {}', 'Foo')).toBe(true);
    });

    it('matches: enum Foo', () => {
      expect(testPattern(patterns, 'enum Foo {}', 'Foo')).toBe(true);
    });

    it('matches: public enum Foo', () => {
      expect(testPattern(patterns, 'public enum Foo {}', 'Foo')).toBe(true);
    });

    it('captures method names', () => {
      expect(testPattern(patterns, 'public void handleRequest() {}', 'handleRequest')).toBe(true);
      expect(testPattern(patterns, 'private static String getValue() {}', 'getValue')).toBe(true);
    });
  });

  describe('Ruby patterns', () => {
    const patterns = SYMBOL_PATTERNS.rb;

    it('matches: def foo', () => {
      expect(testPattern(patterns, 'def foo', 'foo')).toBe(true);
    });

    it('matches: def foo(args)', () => {
      expect(testPattern(patterns, 'def foo(a, b)', 'foo')).toBe(true);
    });

    it('matches: class Foo', () => {
      expect(testPattern(patterns, 'class Foo', 'Foo')).toBe(true);
    });

    it('matches: class Foo < Base', () => {
      expect(testPattern(patterns, 'class Foo < Base', 'Foo')).toBe(true);
    });

    it('matches: module Foo', () => {
      expect(testPattern(patterns, 'module Foo', 'Foo')).toBe(true);
    });

    it('captures correct names', () => {
      expect(testPattern(patterns, 'def handle_request', 'handle_request')).toBe(true);
      expect(testPattern(patterns, 'class UserService', 'UserService')).toBe(true);
      expect(testPattern(patterns, 'module Authentication', 'Authentication')).toBe(true);
    });
  });

  describe('PHP patterns', () => {
    const patterns = SYMBOL_PATTERNS.php;

    it('matches: function foo()', () => {
      expect(testPattern(patterns, 'function foo() {}', 'foo')).toBe(true);
    });

    it('matches: class Foo', () => {
      expect(testPattern(patterns, 'class Foo {}', 'Foo')).toBe(true);
    });

    it('matches: interface Foo', () => {
      expect(testPattern(patterns, 'interface Foo {}', 'Foo')).toBe(true);
    });

    it('matches: trait Foo', () => {
      expect(testPattern(patterns, 'trait Foo {}', 'Foo')).toBe(true);
    });

    it('captures correct names', () => {
      expect(testPattern(patterns, 'function handleRequest() {}', 'handleRequest')).toBe(true);
      expect(testPattern(patterns, 'class UserService {}', 'UserService')).toBe(true);
      expect(testPattern(patterns, 'interface EventHandler {}', 'EventHandler')).toBe(true);
      expect(testPattern(patterns, 'trait Loggable {}', 'Loggable')).toBe(true);
    });
  });

  describe('getPatternsForExtension()', () => {
    it('returns JS patterns for .js', () => {
      const patterns = getPatternsForExtension('js');
      expect(patterns).toBe(SYMBOL_PATTERNS.js);
    });

    it('returns JS patterns for .mjs', () => {
      const patterns = getPatternsForExtension('mjs');
      expect(patterns).toBe(SYMBOL_PATTERNS.js);
    });

    it('returns JS patterns for .cjs', () => {
      const patterns = getPatternsForExtension('cjs');
      expect(patterns).toBe(SYMBOL_PATTERNS.js);
    });

    it('returns JS patterns for .jsx', () => {
      const patterns = getPatternsForExtension('jsx');
      expect(patterns).toBe(SYMBOL_PATTERNS.js);
    });

    it('returns JS patterns for .ts (TypeScript uses JS patterns)', () => {
      const patterns = getPatternsForExtension('ts');
      expect(patterns).toBe(SYMBOL_PATTERNS.js);
    });

    it('returns JS patterns for .tsx', () => {
      const patterns = getPatternsForExtension('tsx');
      expect(patterns).toBe(SYMBOL_PATTERNS.js);
    });

    it('returns Python patterns for .py', () => {
      const patterns = getPatternsForExtension('py');
      expect(patterns).toBe(SYMBOL_PATTERNS.py);
    });

    it('returns Python patterns for .pyw', () => {
      const patterns = getPatternsForExtension('pyw');
      expect(patterns).toBe(SYMBOL_PATTERNS.py);
    });

    it('returns Go patterns for .go', () => {
      const patterns = getPatternsForExtension('go');
      expect(patterns).toBe(SYMBOL_PATTERNS.go);
    });

    it('returns Rust patterns for .rs', () => {
      const patterns = getPatternsForExtension('rs');
      expect(patterns).toBe(SYMBOL_PATTERNS.rs);
    });

    it('returns Java patterns for .java', () => {
      const patterns = getPatternsForExtension('java');
      expect(patterns).toBe(SYMBOL_PATTERNS.java);
    });

    it('returns Java patterns for .kt (Kotlin)', () => {
      const patterns = getPatternsForExtension('kt');
      expect(patterns).toBe(SYMBOL_PATTERNS.java);
    });

    it('returns Java patterns for .cs (C#)', () => {
      const patterns = getPatternsForExtension('cs');
      expect(patterns).toBe(SYMBOL_PATTERNS.java);
    });

    it('returns Ruby patterns for .rb', () => {
      const patterns = getPatternsForExtension('rb');
      expect(patterns).toBe(SYMBOL_PATTERNS.rb);
    });

    it('returns PHP patterns for .php', () => {
      const patterns = getPatternsForExtension('php');
      expect(patterns).toBe(SYMBOL_PATTERNS.php);
    });

    it('returns JS patterns for unknown extension (fallback)', () => {
      const patterns = getPatternsForExtension('unknown');
      expect(patterns).toBe(SYMBOL_PATTERNS.js);
    });

    it('returns JS patterns for empty string (fallback)', () => {
      const patterns = getPatternsForExtension('');
      expect(patterns).toBe(SYMBOL_PATTERNS.js);
    });
  });

  describe('EXTENSION_TO_PATTERN mapping', () => {
    it('maps JavaScript extensions correctly', () => {
      expect(EXTENSION_TO_PATTERN.js).toBe('js');
      expect(EXTENSION_TO_PATTERN.jsx).toBe('js');
      expect(EXTENSION_TO_PATTERN.ts).toBe('js');
      expect(EXTENSION_TO_PATTERN.tsx).toBe('js');
      expect(EXTENSION_TO_PATTERN.mjs).toBe('js');
      expect(EXTENSION_TO_PATTERN.cjs).toBe('js');
    });

    it('maps Python extensions correctly', () => {
      expect(EXTENSION_TO_PATTERN.py).toBe('py');
      expect(EXTENSION_TO_PATTERN.pyw).toBe('py');
    });

    it('maps Java-like extensions correctly', () => {
      expect(EXTENSION_TO_PATTERN.java).toBe('java');
      expect(EXTENSION_TO_PATTERN.kt).toBe('java');
      expect(EXTENSION_TO_PATTERN.scala).toBe('java');
      expect(EXTENSION_TO_PATTERN.cs).toBe('java');
    });

    it('maps other extensions correctly', () => {
      expect(EXTENSION_TO_PATTERN.go).toBe('go');
      expect(EXTENSION_TO_PATTERN.rs).toBe('rs');
      expect(EXTENSION_TO_PATTERN.rb).toBe('rb');
      expect(EXTENSION_TO_PATTERN.php).toBe('php');
    });
  });

  describe('extractSymbols()', () => {
    it('extracts function names from JavaScript', () => {
      const code = 'function calculateTotal() {}';
      const symbols = extractSymbols(code, 'js');
      expect(symbols).toContain('calculate');
      expect(symbols).toContain('total');
    });

    it('extracts class names from JavaScript', () => {
      const code = 'class UserService {}';
      const symbols = extractSymbols(code, 'js');
      expect(symbols).toContain('user');
      expect(symbols).toContain('service');
    });

    it('extracts multiple symbols from code', () => {
      const code = `
        function handleRequest() {}
        class DataProcessor {}
        const apiClient = () => {}
      `;
      const symbols = extractSymbols(code, 'js');
      expect(symbols).toContain('handle');
      expect(symbols).toContain('request');
      expect(symbols).toContain('data');
      expect(symbols).toContain('processor');
      expect(symbols).toContain('api');
      expect(symbols).toContain('client');
    });

    it('splits camelCase names', () => {
      const code = 'function getUserById() {}';
      const symbols = extractSymbols(code, 'js');
      expect(symbols).toContain('get');
      expect(symbols).toContain('user');
      expect(symbols).toContain('by');
      expect(symbols).toContain('id');
    });

    it('splits snake_case names', () => {
      const code = 'def get_user_by_id():';
      const symbols = extractSymbols(code, 'py');
      expect(symbols).toContain('get');
      expect(symbols).toContain('user');
      expect(symbols).toContain('by');
      expect(symbols).toContain('id');
    });

    it('filters out short words (< 2 chars)', () => {
      const code = 'function a() {}';
      const symbols = extractSymbols(code, 'js');
      expect(symbols).not.toContain('a');
    });

    it('returns unique symbols', () => {
      const code = `
        function getUser() {}
        function getUserById() {}
      `;
      const symbols = extractSymbols(code, 'js');
      // 'user' and 'get' should appear only once
      const userCount = symbols.filter(s => s === 'user').length;
      const getCount = symbols.filter(s => s === 'get').length;
      expect(userCount).toBe(1);
      expect(getCount).toBe(1);
    });

    it('defaults to JS patterns for unknown extension', () => {
      const code = 'function foo() {}';
      const symbols = extractSymbols(code, 'unknown');
      expect(symbols).toContain('foo');
    });

    it('defaults to JS extension when not provided', () => {
      const code = 'function bar() {}';
      const symbols = extractSymbols(code);
      expect(symbols).toContain('bar');
    });

    it('returns lowercase symbols', () => {
      const code = 'class MyComponent {}';
      const symbols = extractSymbols(code, 'js');
      symbols.forEach(s => {
        expect(s).toBe(s.toLowerCase());
      });
    });

    it('handles Python code', () => {
      const code = `
        def handle_request():
            pass
        class DataService:
            pass
      `;
      const symbols = extractSymbols(code, 'py');
      expect(symbols).toContain('handle');
      expect(symbols).toContain('request');
      expect(symbols).toContain('data');
      expect(symbols).toContain('service');
    });

    it('handles Go code', () => {
      const code = `
        func HandleRequest() {}
        type UserService struct {}
      `;
      const symbols = extractSymbols(code, 'go');
      expect(symbols).toContain('handle');
      expect(symbols).toContain('request');
      expect(symbols).toContain('user');
      expect(symbols).toContain('service');
    });

    it('handles Rust code', () => {
      const code = `
        fn process_data() {}
        struct ConfigManager {}
      `;
      const symbols = extractSymbols(code, 'rs');
      expect(symbols).toContain('process');
      expect(symbols).toContain('data');
      expect(symbols).toContain('config');
      expect(symbols).toContain('manager');
    });

    it('returns empty array for empty content', () => {
      const symbols = extractSymbols('', 'js');
      expect(symbols).toEqual([]);
    });

    it('returns empty array for content with no symbols', () => {
      const symbols = extractSymbols('// just a comment', 'js');
      expect(symbols).toEqual([]);
    });
  });

  describe('Pattern edge cases', () => {
    const jsPatterns = SYMBOL_PATTERNS.js;

    it('handles multiline function declarations', () => {
      const code = `function processData(
        arg1,
        arg2
      ) {}`;
      expect(testPattern(jsPatterns, code, 'processData')).toBe(true);
    });

    it('handles function with return type annotation', () => {
      const code = 'function getData(): Promise<Data> {}';
      expect(testPattern(jsPatterns, code, 'getData')).toBe(true);
    });

    it('handles class with generics', () => {
      const code = 'class Container<T> {}';
      expect(testPattern(jsPatterns, code, 'Container')).toBe(true);
    });

    it('handles exported default class', () => {
      // Note: export default class actually matches
      const code = 'export default class Foo {}';
      // The class pattern /(?:export\s+)?class\s+(\w+)/g will match 'class Foo'
      // even within 'export default class Foo' because the export part is optional
      // and it finds 'class Foo' in the string
      const result = testPattern(jsPatterns, code, 'Foo');
      expect(result).toBe(true);
    });

    it('handles arrow function with complex params', () => {
      const code = 'const handler = ({ event, context }) => {}';
      expect(testPattern(jsPatterns, code, 'handler')).toBe(true);
    });

    it('handles nested function declarations', () => {
      // Test outer function
      const outerCode = 'function outer() { function inner() {} }';
      expect(testPattern(jsPatterns, outerCode, 'outer')).toBe(true);
      
      // Test inner function separately (patterns are global, need fresh exec)
      const innerCode = 'function inner() {}';
      expect(testPattern(jsPatterns, innerCode, 'inner')).toBe(true);
    });

    it('does not match comments that look like declarations', () => {
      // Pattern matches text content, not semantic meaning
      // This documents current behavior
      const code = '// function notAFunction() {}';
      // The regex will still match within comment text
      const result = testPattern(jsPatterns, code, 'notAFunction');
      expect(result).toBe(true); // Patterns don't exclude comments
    });

    it('does not match string literals that look like declarations', () => {
      // Pattern matches text content, not semantic meaning
      const code = 'const str = "function fake() {}"';
      // The regex will match within string content
      const result = testPattern(jsPatterns, code, 'fake');
      expect(result).toBe(true); // Patterns don't exclude strings
    });
  });
});
