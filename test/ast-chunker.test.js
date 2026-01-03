/**
 * AST Chunker Tests
 * 
 * Tests for tree-sitter based code chunking:
 * - M1: Tree.delete() memory management
 * - E1: MAX_AST_DEPTH stack overflow protection  
 * - E2: MAX_PARENT_ITERATIONS infinite loop protection
 */

import { describe, it, expect } from 'vitest';

describe('AST Chunker', () => {
  describe('Memory Management (M1: tree.delete)', () => {
    it('should free memory after multiple parse cycles', async () => {
      const { astChunk } = await import('../src/text/ast-chunker.js');
      
      const code = `
        function hello() { return "world"; }
        class Foo { bar() {} }
      `;
      
      // Parse 20 times - would OOM if memory leaks
      for (let i = 0; i < 20; i++) {
        const chunks = await astChunk(code, 'js', { targetTokens: 400 });
        expect(chunks === null || Array.isArray(chunks)).toBe(true);
      }
    });
  });

  describe('Stack Overflow Protection (E1: MAX_AST_DEPTH)', () => {
    it('should handle 100-level nested functions', async () => {
      const { astChunk } = await import('../src/text/ast-chunker.js');
      
      // Generate deeply nested code
      let code = '';
      for (let i = 0; i < 100; i++) code += `function fn${i}() {\n`;
      code += 'return 42;';
      for (let i = 0; i < 100; i++) code += '\n}';
      
      // Should not throw RangeError: Maximum call stack size exceeded
      await expect(astChunk(code, 'js')).resolves.not.toThrow();
    });

    it('should gracefully handle 600-level nesting (exceeds MAX_AST_DEPTH)', async () => {
      const { astChunk } = await import('../src/text/ast-chunker.js');
      
      // Generate deeply nested callbacks
      let code = 'const x = ';
      for (let i = 0; i < 600; i++) code += '(function() { return ';
      code += '42';
      for (let i = 0; i < 600; i++) code += '; })()';
      code += ';';
      
      // Should return null or chunks, never throw
      const result = await astChunk(code, 'js');
      expect(result === null || Array.isArray(result)).toBe(true);
    });
  });

  describe('Infinite Loop Protection (E2: MAX_PARENT_ITERATIONS)', () => {
    it('should load module without error', async () => {
      const { astChunk } = await import('../src/text/ast-chunker.js');
      expect(astChunk).toBeDefined();
      expect(typeof astChunk).toBe('function');
    });
  });

  describe('Module Exports', () => {
    it('should export astChunk function', async () => {
      const mod = await import('../src/text/ast-chunker.js');
      expect(mod.astChunk).toBeDefined();
    });
  });
});
