/**
 * Grammar Manifest Tests
 * 
 * Tests for the single source of truth grammar manifest:
 * - Extension normalization
 * - Grammar lookups
 * - Manifest consistency
 */

import { describe, it, expect } from 'vitest';
import {
  GRAMMAR_MANIFEST,
  normalizeExtension,
  getGrammarForExtension,
  getGrammarFileForExtension,
  getLanguageFamilyForExtension,
  getChunkTypesForExtension,
  isExtensionSupported,
  getAllSupportedExtensions,
  getAllGrammarNames,
} from '../src/core/grammar-manifest.js';

describe('Grammar Manifest', () => {
  describe('normalizeExtension', () => {
    it('should normalize lowercase extension', () => {
      expect(normalizeExtension('js')).toBe('js');
    });

    it('should normalize uppercase extension', () => {
      expect(normalizeExtension('JS')).toBe('js');
      expect(normalizeExtension('Py')).toBe('py');
    });

    it('should remove leading dot', () => {
      expect(normalizeExtension('.js')).toBe('js');
      expect(normalizeExtension('.PY')).toBe('py');
    });

    it('should trim whitespace', () => {
      expect(normalizeExtension(' js ')).toBe('js');
      expect(normalizeExtension('  .py  ')).toBe('py');
    });

    it('should return null for non-string input', () => {
      expect(normalizeExtension(null)).toBe(null);
      expect(normalizeExtension(undefined)).toBe(null);
      expect(normalizeExtension(123)).toBe(null);
      expect(normalizeExtension({})).toBe(null);
    });

    it('should return null for empty string', () => {
      expect(normalizeExtension('')).toBe(null);
      expect(normalizeExtension('   ')).toBe(null);
    });
  });

  describe('getGrammarForExtension', () => {
    it('should find JavaScript grammar', () => {
      const grammar = getGrammarForExtension('js');
      expect(grammar).not.toBe(null);
      expect(grammar.file).toBe('tree-sitter-javascript.wasm');
      expect(grammar.family).toBe('javascript');
    });

    it('should find Python grammar', () => {
      const grammar = getGrammarForExtension('py');
      expect(grammar).not.toBe(null);
      expect(grammar.file).toBe('tree-sitter-python.wasm');
    });

    it('should find TypeScript grammar', () => {
      const grammar = getGrammarForExtension('ts');
      expect(grammar).not.toBe(null);
      expect(grammar.file).toBe('tree-sitter-typescript.wasm');
    });

    it('should find TSX grammar (separate from TypeScript)', () => {
      const grammar = getGrammarForExtension('tsx');
      expect(grammar).not.toBe(null);
      expect(grammar.file).toBe('tree-sitter-tsx.wasm');
    });

    it('should handle case-insensitive lookup', () => {
      expect(getGrammarForExtension('JS').file).toBe('tree-sitter-javascript.wasm');
      expect(getGrammarForExtension('PY').file).toBe('tree-sitter-python.wasm');
    });

    it('should handle leading dot', () => {
      expect(getGrammarForExtension('.js').file).toBe('tree-sitter-javascript.wasm');
    });

    it('should return null for unknown extension', () => {
      expect(getGrammarForExtension('xyz')).toBe(null);
      expect(getGrammarForExtension('unknown')).toBe(null);
    });

    it('should return null for invalid input', () => {
      expect(getGrammarForExtension(null)).toBe(null);
      expect(getGrammarForExtension('')).toBe(null);
    });
  });

  describe('getGrammarFileForExtension', () => {
    it('should return correct WASM file', () => {
      expect(getGrammarFileForExtension('js')).toBe('tree-sitter-javascript.wasm');
      expect(getGrammarFileForExtension('py')).toBe('tree-sitter-python.wasm');
      expect(getGrammarFileForExtension('rs')).toBe('tree-sitter-rust.wasm');
    });

    it('should return null for unknown extension', () => {
      expect(getGrammarFileForExtension('xyz')).toBe(null);
    });
  });

  describe('getLanguageFamilyForExtension', () => {
    it('should return correct family', () => {
      expect(getLanguageFamilyForExtension('js')).toBe('javascript');
      expect(getLanguageFamilyForExtension('jsx')).toBe('javascript');
      expect(getLanguageFamilyForExtension('ts')).toBe('typescript');
      expect(getLanguageFamilyForExtension('py')).toBe('python');
    });

    it('should return null for unknown extension', () => {
      expect(getLanguageFamilyForExtension('xyz')).toBe(null);
    });
  });

  describe('getChunkTypesForExtension', () => {
    it('should return chunk types for JavaScript', () => {
      const types = getChunkTypesForExtension('js');
      expect(types).toBeInstanceOf(Set);
      expect(types.has('function_declaration')).toBe(true);
      expect(types.has('class_declaration')).toBe(true);
    });

    it('should return chunk types for Python', () => {
      const types = getChunkTypesForExtension('py');
      expect(types.has('function_definition')).toBe(true);
      expect(types.has('class_definition')).toBe(true);
    });

    it('should return empty Set for config files', () => {
      const jsonTypes = getChunkTypesForExtension('json');
      expect(jsonTypes.size).toBe(0);
      
      const yamlTypes = getChunkTypesForExtension('yaml');
      expect(yamlTypes.size).toBe(0);
    });

    it('should return empty Set for unknown extension', () => {
      const types = getChunkTypesForExtension('xyz');
      expect(types).toBeInstanceOf(Set);
      expect(types.size).toBe(0);
    });
  });

  describe('isExtensionSupported', () => {
    it('should return true for supported extensions', () => {
      expect(isExtensionSupported('js')).toBe(true);
      expect(isExtensionSupported('py')).toBe(true);
      expect(isExtensionSupported('ts')).toBe(true);
      expect(isExtensionSupported('go')).toBe(true);
      expect(isExtensionSupported('rs')).toBe(true);
    });

    it('should return false for unsupported extensions', () => {
      expect(isExtensionSupported('xyz')).toBe(false);
      expect(isExtensionSupported('abc')).toBe(false);
    });

    it('should handle case-insensitive check', () => {
      expect(isExtensionSupported('JS')).toBe(true);
      expect(isExtensionSupported('PY')).toBe(true);
    });
  });

  describe('getAllSupportedExtensions', () => {
    it('should return array of extensions', () => {
      const extensions = getAllSupportedExtensions();
      expect(Array.isArray(extensions)).toBe(true);
      expect(extensions.length).toBeGreaterThan(20);
    });

    it('should include common extensions', () => {
      const extensions = getAllSupportedExtensions();
      expect(extensions).toContain('js');
      expect(extensions).toContain('py');
      expect(extensions).toContain('ts');
      expect(extensions).toContain('go');
      expect(extensions).toContain('rs');
    });

    it('should include previously missing extensions', () => {
      const extensions = getAllSupportedExtensions();
      expect(extensions).toContain('php');
      expect(extensions).toContain('cs');
      expect(extensions).toContain('kt');
      expect(extensions).toContain('swift');
      expect(extensions).toContain('lua');
      expect(extensions).toContain('yaml');
      expect(extensions).toContain('toml');
    });
  });

  describe('getAllGrammarNames', () => {
    it('should return array of grammar names', () => {
      const names = getAllGrammarNames();
      expect(Array.isArray(names)).toBe(true);
      expect(names.length).toBeGreaterThan(20);
    });

    it('should include all language grammars', () => {
      const names = getAllGrammarNames();
      expect(names).toContain('javascript');
      expect(names).toContain('typescript');
      expect(names).toContain('python');
      expect(names).toContain('php');
      expect(names).toContain('csharp');
      expect(names).toContain('kotlin');
    });
  });

  describe('GRAMMAR_MANIFEST consistency', () => {
    it('should have valid structure for all grammars', () => {
      for (const [name, grammar] of Object.entries(GRAMMAR_MANIFEST)) {
        expect(grammar.package).toBeDefined();
        expect(grammar.version).toBeDefined();
        expect(grammar.file).toBeDefined();
        expect(grammar.extensions).toBeInstanceOf(Array);
        expect(grammar.extensions.length).toBeGreaterThan(0);
        expect(grammar.family).toBeDefined();
        expect(grammar.chunkTypes).toBeInstanceOf(Array);
      }
    });

    it('should have .wasm extension for all grammar files', () => {
      for (const [name, grammar] of Object.entries(GRAMMAR_MANIFEST)) {
        expect(grammar.file.endsWith('.wasm')).toBe(true);
      }
    });

    it('should have no path separators in grammar filenames', () => {
      for (const [name, grammar] of Object.entries(GRAMMAR_MANIFEST)) {
        expect(grammar.file.includes('/')).toBe(false);
        expect(grammar.file.includes('\\')).toBe(false);
        expect(grammar.file.includes('..')).toBe(false);
      }
    });

    it('should have lowercase extensions', () => {
      for (const [name, grammar] of Object.entries(GRAMMAR_MANIFEST)) {
        for (const ext of grammar.extensions) {
          expect(ext).toBe(ext.toLowerCase());
        }
      }
    });
  });
});
