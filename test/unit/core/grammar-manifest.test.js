/**
 * Unit Tests for Grammar Manifest Module
 * 
 * @module test/unit/core/grammar-manifest.test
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
  getGrammarVersions,
} from '../../../src/core/grammar-manifest.js';

// ============================================================================
// GRAMMAR_MANIFEST Tests
// ============================================================================

describe('GRAMMAR_MANIFEST', () => {
  it('should be a non-empty object', () => {
    expect(GRAMMAR_MANIFEST).toBeDefined();
    expect(typeof GRAMMAR_MANIFEST).toBe('object');
    expect(Object.keys(GRAMMAR_MANIFEST).length).toBeGreaterThan(0);
  });

  it('should have javascript grammar', () => {
    expect(GRAMMAR_MANIFEST.javascript).toBeDefined();
    expect(GRAMMAR_MANIFEST.javascript.package).toBe('tree-sitter-javascript');
    expect(GRAMMAR_MANIFEST.javascript.file).toBe('tree-sitter-javascript.wasm');
    expect(GRAMMAR_MANIFEST.javascript.extensions).toContain('js');
    expect(GRAMMAR_MANIFEST.javascript.extensions).toContain('jsx');
  });

  it('should have typescript grammar', () => {
    expect(GRAMMAR_MANIFEST.typescript).toBeDefined();
    expect(GRAMMAR_MANIFEST.typescript.package).toBe('tree-sitter-typescript');
    expect(GRAMMAR_MANIFEST.typescript.extensions).toContain('ts');
    expect(GRAMMAR_MANIFEST.typescript.family).toBe('typescript');
  });

  it('should have tsx grammar separate from typescript', () => {
    expect(GRAMMAR_MANIFEST.tsx).toBeDefined();
    expect(GRAMMAR_MANIFEST.tsx.file).toBe('tree-sitter-tsx.wasm');
    expect(GRAMMAR_MANIFEST.tsx.extensions).toContain('tsx');
    expect(GRAMMAR_MANIFEST.tsx.family).toBe('typescript');
  });

  it('should have python grammar', () => {
    expect(GRAMMAR_MANIFEST.python).toBeDefined();
    expect(GRAMMAR_MANIFEST.python.extensions).toContain('py');
    expect(GRAMMAR_MANIFEST.python.chunkTypes).toContain('function_definition');
    expect(GRAMMAR_MANIFEST.python.chunkTypes).toContain('class_definition');
  });

  describe('grammar entry structure', () => {
    it('should have required fields for all grammars', () => {
      for (const [name, grammar] of Object.entries(GRAMMAR_MANIFEST)) {
        expect(grammar.package, `${name} missing package`).toBeDefined();
        expect(grammar.version, `${name} missing version`).toBeDefined();
        expect(grammar.file, `${name} missing file`).toBeDefined();
        expect(grammar.extensions, `${name} missing extensions`).toBeDefined();
        expect(grammar.family, `${name} missing family`).toBeDefined();
        expect(grammar.chunkTypes, `${name} missing chunkTypes`).toBeDefined();
      }
    });

    it('should have valid extensions array for all grammars', () => {
      for (const [name, grammar] of Object.entries(GRAMMAR_MANIFEST)) {
        expect(Array.isArray(grammar.extensions), `${name} extensions not array`).toBe(true);
        expect(grammar.extensions.length, `${name} has no extensions`).toBeGreaterThan(0);
        for (const ext of grammar.extensions) {
          expect(typeof ext, `${name} has non-string extension`).toBe('string');
          expect(ext.length, `${name} has empty extension`).toBeGreaterThan(0);
        }
      }
    });

    it('should have valid chunkTypes array for all grammars', () => {
      for (const [name, grammar] of Object.entries(GRAMMAR_MANIFEST)) {
        expect(Array.isArray(grammar.chunkTypes), `${name} chunkTypes not array`).toBe(true);
        for (const type of grammar.chunkTypes) {
          expect(typeof type, `${name} has non-string chunkType`).toBe('string');
        }
      }
    });

    it('should have .wasm files for all grammars', () => {
      for (const [name, grammar] of Object.entries(GRAMMAR_MANIFEST)) {
        expect(grammar.file.endsWith('.wasm'), `${name} file not .wasm`).toBe(true);
      }
    });
  });

  describe('specific grammars', () => {
    it('should have go grammar with correct chunk types', () => {
      const go = GRAMMAR_MANIFEST.go;
      expect(go).toBeDefined();
      expect(go.chunkTypes).toContain('function_declaration');
      expect(go.chunkTypes).toContain('method_declaration');
    });

    it('should have rust grammar with correct chunk types', () => {
      const rust = GRAMMAR_MANIFEST.rust;
      expect(rust).toBeDefined();
      expect(rust.chunkTypes).toContain('function_item');
      expect(rust.chunkTypes).toContain('struct_item');
      expect(rust.chunkTypes).toContain('impl_item');
    });

    it('should have java grammar with correct chunk types', () => {
      const java = GRAMMAR_MANIFEST.java;
      expect(java).toBeDefined();
      expect(java.chunkTypes).toContain('method_declaration');
      expect(java.chunkTypes).toContain('class_declaration');
    });

    it('should have c and cpp grammars', () => {
      expect(GRAMMAR_MANIFEST.c).toBeDefined();
      expect(GRAMMAR_MANIFEST.cpp).toBeDefined();
      expect(GRAMMAR_MANIFEST.cpp.extensions).toContain('cpp');
      expect(GRAMMAR_MANIFEST.cpp.extensions).toContain('h');
    });

    it('should have grammars using tree-sitter-wasms bundle', () => {
      const wasmsBundleGrammars = ['php', 'csharp', 'scala', 'kotlin', 'swift', 'lua', 'toml'];
      for (const name of wasmsBundleGrammars) {
        const grammar = GRAMMAR_MANIFEST[name];
        expect(grammar, `${name} not found`).toBeDefined();
        expect(grammar.package).toBe('tree-sitter-wasms');
        expect(grammar.subdir).toBe('out/');
      }
    });

    it('should have json, html, css with empty chunkTypes', () => {
      expect(GRAMMAR_MANIFEST.json.chunkTypes).toEqual([]);
      expect(GRAMMAR_MANIFEST.html.chunkTypes).toEqual([]);
      expect(GRAMMAR_MANIFEST.css.chunkTypes).toEqual([]);
    });

    it('should have yaml with scoped package', () => {
      const yaml = GRAMMAR_MANIFEST.yaml;
      expect(yaml).toBeDefined();
      expect(yaml.package).toBe('@tree-sitter-grammars/tree-sitter-yaml');
    });
  });
});

// ============================================================================
// normalizeExtension Tests
// ============================================================================

describe('normalizeExtension', () => {
  describe('happy path', () => {
    it('should normalize simple extension', () => {
      expect(normalizeExtension('js')).toBe('js');
    });

    it('should remove leading dot', () => {
      expect(normalizeExtension('.js')).toBe('js');
    });

    it('should convert to lowercase', () => {
      expect(normalizeExtension('JS')).toBe('js');
      expect(normalizeExtension('TypeScript')).toBe('typescript');
    });

    it('should trim whitespace', () => {
      expect(normalizeExtension('  js  ')).toBe('js');
      expect(normalizeExtension(' .ts ')).toBe('ts');
    });

    it('should handle combined normalization', () => {
      expect(normalizeExtension(' .JS ')).toBe('js');
      expect(normalizeExtension('  .TS  ')).toBe('ts');
      expect(normalizeExtension('.PY')).toBe('py');
    });
  });

  describe('edge cases', () => {
    it('should return null for non-string input', () => {
      expect(normalizeExtension(null)).toBeNull();
      expect(normalizeExtension(undefined)).toBeNull();
      expect(normalizeExtension(123)).toBeNull();
      expect(normalizeExtension({})).toBeNull();
      expect(normalizeExtension([])).toBeNull();
    });

    it('should return null for empty string', () => {
      expect(normalizeExtension('')).toBeNull();
    });

    it('should return null for whitespace-only string', () => {
      expect(normalizeExtension('   ')).toBeNull();
    });

    it('should return null for dot-only string', () => {
      expect(normalizeExtension('.')).toBeNull();
      expect(normalizeExtension(' . ')).toBeNull();
    });
  });
});

// ============================================================================
// getGrammarForExtension Tests
// ============================================================================

describe('getGrammarForExtension', () => {
  describe('happy path', () => {
    it('should return grammar config for js', () => {
      const grammar = getGrammarForExtension('js');
      expect(grammar).toBeDefined();
      expect(grammar.name).toBe('javascript');
      expect(grammar.file).toBe('tree-sitter-javascript.wasm');
    });

    it('should return grammar config with leading dot', () => {
      const grammar = getGrammarForExtension('.ts');
      expect(grammar).toBeDefined();
      expect(grammar.name).toBe('typescript');
    });

    it('should return grammar config for uppercase extension', () => {
      const grammar = getGrammarForExtension('PY');
      expect(grammar).toBeDefined();
      expect(grammar.name).toBe('python');
    });

    it('should return grammar for various extensions', () => {
      expect(getGrammarForExtension('jsx').name).toBe('javascript');
      expect(getGrammarForExtension('tsx').name).toBe('tsx');
      expect(getGrammarForExtension('go').name).toBe('go');
      expect(getGrammarForExtension('rs').name).toBe('rust');
      expect(getGrammarForExtension('java').name).toBe('java');
      expect(getGrammarForExtension('rb').name).toBe('ruby');
    });

    it('should return grammar with all properties', () => {
      const grammar = getGrammarForExtension('py');
      expect(grammar.name).toBe('python');
      expect(grammar.package).toBe('tree-sitter-python');
      expect(grammar.version).toBeDefined();
      expect(grammar.file).toBe('tree-sitter-python.wasm');
      expect(grammar.extensions).toContain('py');
      expect(grammar.family).toBe('python');
      expect(grammar.chunkTypes).toContain('function_definition');
    });
  });

  describe('edge cases', () => {
    it('should return null for unsupported extension', () => {
      expect(getGrammarForExtension('xyz')).toBeNull();
      expect(getGrammarForExtension('unknown')).toBeNull();
    });

    it('should return null for invalid input', () => {
      expect(getGrammarForExtension(null)).toBeNull();
      expect(getGrammarForExtension(undefined)).toBeNull();
      expect(getGrammarForExtension('')).toBeNull();
      expect(getGrammarForExtension(123)).toBeNull();
    });

    it('should handle extension with multiple dots in input', () => {
      // normalizeExtension only removes leading dot, so ".." becomes "."
      expect(getGrammarForExtension('..')).toBeNull();
    });
  });
});

// ============================================================================
// getGrammarFileForExtension Tests
// ============================================================================

describe('getGrammarFileForExtension', () => {
  describe('happy path', () => {
    it('should return grammar file for js', () => {
      expect(getGrammarFileForExtension('js')).toBe('tree-sitter-javascript.wasm');
    });

    it('should return grammar file for ts', () => {
      expect(getGrammarFileForExtension('ts')).toBe('tree-sitter-typescript.wasm');
    });

    it('should return grammar file for tsx', () => {
      expect(getGrammarFileForExtension('tsx')).toBe('tree-sitter-tsx.wasm');
    });

    it('should return grammar file for python', () => {
      expect(getGrammarFileForExtension('py')).toBe('tree-sitter-python.wasm');
    });

    it('should handle leading dot and case', () => {
      expect(getGrammarFileForExtension('.JS')).toBe('tree-sitter-javascript.wasm');
    });
  });

  describe('edge cases', () => {
    it('should return null for unsupported extension', () => {
      expect(getGrammarFileForExtension('xyz')).toBeNull();
    });

    it('should return null for invalid input', () => {
      expect(getGrammarFileForExtension(null)).toBeNull();
      expect(getGrammarFileForExtension('')).toBeNull();
    });
  });
});

// ============================================================================
// getLanguageFamilyForExtension Tests
// ============================================================================

describe('getLanguageFamilyForExtension', () => {
  describe('happy path', () => {
    it('should return javascript family for js and jsx', () => {
      expect(getLanguageFamilyForExtension('js')).toBe('javascript');
      expect(getLanguageFamilyForExtension('jsx')).toBe('javascript');
      expect(getLanguageFamilyForExtension('mjs')).toBe('javascript');
      expect(getLanguageFamilyForExtension('cjs')).toBe('javascript');
    });

    it('should return typescript family for ts and tsx', () => {
      expect(getLanguageFamilyForExtension('ts')).toBe('typescript');
      expect(getLanguageFamilyForExtension('tsx')).toBe('typescript');
    });

    it('should return correct family for various languages', () => {
      expect(getLanguageFamilyForExtension('py')).toBe('python');
      expect(getLanguageFamilyForExtension('go')).toBe('go');
      expect(getLanguageFamilyForExtension('rs')).toBe('rust');
      expect(getLanguageFamilyForExtension('java')).toBe('java');
      expect(getLanguageFamilyForExtension('rb')).toBe('ruby');
      expect(getLanguageFamilyForExtension('php')).toBe('php');
      expect(getLanguageFamilyForExtension('cs')).toBe('csharp');
    });

    it('should handle case insensitivity', () => {
      expect(getLanguageFamilyForExtension('PY')).toBe('python');
      expect(getLanguageFamilyForExtension('.TS')).toBe('typescript');
    });
  });

  describe('edge cases', () => {
    it('should return null for unsupported extension', () => {
      expect(getLanguageFamilyForExtension('xyz')).toBeNull();
    });

    it('should return null for invalid input', () => {
      expect(getLanguageFamilyForExtension(null)).toBeNull();
      expect(getLanguageFamilyForExtension('')).toBeNull();
    });
  });
});

// ============================================================================
// getChunkTypesForExtension Tests
// ============================================================================

describe('getChunkTypesForExtension', () => {
  describe('happy path', () => {
    it('should return Set of chunk types for javascript', () => {
      const types = getChunkTypesForExtension('js');
      expect(types).toBeInstanceOf(Set);
      expect(types.has('function_declaration')).toBe(true);
      expect(types.has('class_declaration')).toBe(true);
      expect(types.has('arrow_function')).toBe(true);
    });

    it('should return Set of chunk types for python', () => {
      const types = getChunkTypesForExtension('py');
      expect(types).toBeInstanceOf(Set);
      expect(types.has('function_definition')).toBe(true);
      expect(types.has('class_definition')).toBe(true);
    });

    it('should return Set of chunk types for rust', () => {
      const types = getChunkTypesForExtension('rs');
      expect(types).toBeInstanceOf(Set);
      expect(types.has('function_item')).toBe(true);
      expect(types.has('struct_item')).toBe(true);
      expect(types.has('impl_item')).toBe(true);
    });
  });

  describe('edge cases', () => {
    it('should return empty Set for json (no chunk types)', () => {
      const types = getChunkTypesForExtension('json');
      expect(types).toBeInstanceOf(Set);
      expect(types.size).toBe(0);
    });

    it('should return empty Set for html (no chunk types)', () => {
      const types = getChunkTypesForExtension('html');
      expect(types).toBeInstanceOf(Set);
      expect(types.size).toBe(0);
    });

    it('should return empty Set for unsupported extension', () => {
      const types = getChunkTypesForExtension('xyz');
      expect(types).toBeInstanceOf(Set);
      expect(types.size).toBe(0);
    });

    it('should return empty Set for invalid input', () => {
      const types = getChunkTypesForExtension(null);
      expect(types).toBeInstanceOf(Set);
      expect(types.size).toBe(0);
    });
  });
});

// ============================================================================
// isExtensionSupported Tests
// ============================================================================

describe('isExtensionSupported', () => {
  describe('supported extensions', () => {
    it('should return true for javascript extensions', () => {
      expect(isExtensionSupported('js')).toBe(true);
      expect(isExtensionSupported('jsx')).toBe(true);
      expect(isExtensionSupported('mjs')).toBe(true);
      expect(isExtensionSupported('cjs')).toBe(true);
    });

    it('should return true for typescript extensions', () => {
      expect(isExtensionSupported('ts')).toBe(true);
      expect(isExtensionSupported('tsx')).toBe(true);
    });

    it('should return true for various supported extensions', () => {
      expect(isExtensionSupported('py')).toBe(true);
      expect(isExtensionSupported('go')).toBe(true);
      expect(isExtensionSupported('rs')).toBe(true);
      expect(isExtensionSupported('java')).toBe(true);
      expect(isExtensionSupported('c')).toBe(true);
      expect(isExtensionSupported('cpp')).toBe(true);
      expect(isExtensionSupported('json')).toBe(true);
      expect(isExtensionSupported('html')).toBe(true);
      expect(isExtensionSupported('css')).toBe(true);
      expect(isExtensionSupported('rb')).toBe(true);
      expect(isExtensionSupported('php')).toBe(true);
      expect(isExtensionSupported('cs')).toBe(true);
      expect(isExtensionSupported('yaml')).toBe(true);
      expect(isExtensionSupported('toml')).toBe(true);
    });

    it('should handle leading dot', () => {
      expect(isExtensionSupported('.js')).toBe(true);
      expect(isExtensionSupported('.py')).toBe(true);
    });

    it('should handle uppercase', () => {
      expect(isExtensionSupported('JS')).toBe(true);
      expect(isExtensionSupported('PY')).toBe(true);
    });

    it('should handle whitespace', () => {
      expect(isExtensionSupported(' js ')).toBe(true);
    });
  });

  describe('unsupported extensions', () => {
    it('should return false for unknown extensions', () => {
      expect(isExtensionSupported('xyz')).toBe(false);
      expect(isExtensionSupported('unknown')).toBe(false);
      expect(isExtensionSupported('doc')).toBe(false);
      expect(isExtensionSupported('pdf')).toBe(false);
    });
  });

  describe('edge cases', () => {
    it('should return false for invalid input', () => {
      expect(isExtensionSupported(null)).toBe(false);
      expect(isExtensionSupported(undefined)).toBe(false);
      expect(isExtensionSupported('')).toBe(false);
      expect(isExtensionSupported(123)).toBe(false);
      expect(isExtensionSupported({})).toBe(false);
    });

    it('should return false for whitespace-only', () => {
      expect(isExtensionSupported('   ')).toBe(false);
    });

    it('should return false for dot-only', () => {
      expect(isExtensionSupported('.')).toBe(false);
    });
  });
});

// ============================================================================
// getAllSupportedExtensions Tests
// ============================================================================

describe('getAllSupportedExtensions', () => {
  it('should return an array', () => {
    const extensions = getAllSupportedExtensions();
    expect(Array.isArray(extensions)).toBe(true);
  });

  it('should contain common extensions', () => {
    const extensions = getAllSupportedExtensions();
    expect(extensions).toContain('js');
    expect(extensions).toContain('ts');
    expect(extensions).toContain('tsx');
    expect(extensions).toContain('py');
    expect(extensions).toContain('go');
    expect(extensions).toContain('rs');
    expect(extensions).toContain('java');
    expect(extensions).toContain('json');
    expect(extensions).toContain('html');
    expect(extensions).toContain('css');
  });

  it('should contain all JavaScript family extensions', () => {
    const extensions = getAllSupportedExtensions();
    expect(extensions).toContain('js');
    expect(extensions).toContain('jsx');
    expect(extensions).toContain('mjs');
    expect(extensions).toContain('cjs');
  });

  it('should contain C++ extensions', () => {
    const extensions = getAllSupportedExtensions();
    expect(extensions).toContain('cpp');
    expect(extensions).toContain('cc');
    expect(extensions).toContain('cxx');
    expect(extensions).toContain('hpp');
    expect(extensions).toContain('h');
  });

  it('should have more than 20 supported extensions', () => {
    const extensions = getAllSupportedExtensions();
    expect(extensions.length).toBeGreaterThan(20);
  });

  it('should have unique extensions', () => {
    const extensions = getAllSupportedExtensions();
    const uniqueExtensions = new Set(extensions);
    expect(extensions.length).toBe(uniqueExtensions.size);
  });
});

// ============================================================================
// getAllGrammarNames Tests
// ============================================================================

describe('getAllGrammarNames', () => {
  it('should return an array', () => {
    const names = getAllGrammarNames();
    expect(Array.isArray(names)).toBe(true);
  });

  it('should contain core grammar names', () => {
    const names = getAllGrammarNames();
    expect(names).toContain('javascript');
    expect(names).toContain('typescript');
    expect(names).toContain('tsx');
    expect(names).toContain('python');
    expect(names).toContain('go');
    expect(names).toContain('rust');
    expect(names).toContain('java');
  });

  it('should contain all grammar names from manifest', () => {
    const names = getAllGrammarNames();
    const manifestNames = Object.keys(GRAMMAR_MANIFEST);
    expect(names).toEqual(manifestNames);
  });

  it('should have unique names', () => {
    const names = getAllGrammarNames();
    const uniqueNames = new Set(names);
    expect(names.length).toBe(uniqueNames.size);
  });
});

// ============================================================================
// getGrammarVersions Tests
// ============================================================================

describe('getGrammarVersions', () => {
  it('should return an object', () => {
    const versions = getGrammarVersions();
    expect(typeof versions).toBe('object');
    expect(versions).not.toBeNull();
  });

  it('should have versions for all grammars', () => {
    const versions = getGrammarVersions();
    const grammarNames = getAllGrammarNames();
    for (const name of grammarNames) {
      expect(versions[name], `Missing version for ${name}`).toBeDefined();
    }
  });

  it('should have valid semver-like version strings', () => {
    const versions = getGrammarVersions();
    const semverPattern = /^\d+\.\d+\.\d+$/;
    for (const [name, version] of Object.entries(versions)) {
      expect(
        typeof version === 'string' && semverPattern.test(version),
        `Invalid version for ${name}: ${version}`
      ).toBe(true);
    }
  });

  it('should match versions from manifest', () => {
    const versions = getGrammarVersions();
    expect(versions.javascript).toBe(GRAMMAR_MANIFEST.javascript.version);
    expect(versions.typescript).toBe(GRAMMAR_MANIFEST.typescript.version);
    expect(versions.python).toBe(GRAMMAR_MANIFEST.python.version);
  });
});

// ============================================================================
// Extension Mapping Consistency Tests
// ============================================================================

describe('extension mapping consistency', () => {
  it('should map all manifest extensions correctly', () => {
    for (const [name, grammar] of Object.entries(GRAMMAR_MANIFEST)) {
      for (const ext of grammar.extensions) {
        const result = getGrammarForExtension(ext);
        expect(result, `Extension ${ext} not mapped`).toBeDefined();
        expect(result.name, `Extension ${ext} mapped to wrong grammar`).toBe(name);
      }
    }
  });

  it('should return consistent results for same extension', () => {
    // Call multiple times to ensure map is consistent
    const result1 = getGrammarForExtension('js');
    const result2 = getGrammarForExtension('js');
    expect(result1).toEqual(result2);
  });

  it('should have no overlapping extensions between grammars', () => {
    const seenExtensions = new Map();
    for (const [name, grammar] of Object.entries(GRAMMAR_MANIFEST)) {
      for (const ext of grammar.extensions) {
        if (seenExtensions.has(ext)) {
          throw new Error(
            `Extension ${ext} is claimed by both ${seenExtensions.get(ext)} and ${name}`
          );
        }
        seenExtensions.set(ext, name);
      }
    }
  });
});

// ============================================================================
// Integration-style Tests
// ============================================================================

describe('integration scenarios', () => {
  it('should correctly identify a .js file workflow', () => {
    const ext = 'js';
    expect(isExtensionSupported(ext)).toBe(true);
    
    const grammar = getGrammarForExtension(ext);
    expect(grammar.name).toBe('javascript');
    
    const file = getGrammarFileForExtension(ext);
    expect(file).toBe('tree-sitter-javascript.wasm');
    
    const family = getLanguageFamilyForExtension(ext);
    expect(family).toBe('javascript');
    
    const chunkTypes = getChunkTypesForExtension(ext);
    expect(chunkTypes.has('function_declaration')).toBe(true);
  });

  it('should correctly identify a .tsx file workflow', () => {
    const ext = 'tsx';
    expect(isExtensionSupported(ext)).toBe(true);
    
    const grammar = getGrammarForExtension(ext);
    expect(grammar.name).toBe('tsx');
    expect(grammar.family).toBe('typescript');
    
    const file = getGrammarFileForExtension(ext);
    expect(file).toBe('tree-sitter-tsx.wasm');
    
    const chunkTypes = getChunkTypesForExtension(ext);
    expect(chunkTypes.has('interface_declaration')).toBe(true);
  });

  it('should correctly identify a .py file workflow', () => {
    const ext = '.PY'; // uppercase with dot
    expect(isExtensionSupported(ext)).toBe(true);
    
    const grammar = getGrammarForExtension(ext);
    expect(grammar.name).toBe('python');
    
    const chunkTypes = getChunkTypesForExtension(ext);
    expect(chunkTypes.has('function_definition')).toBe(true);
    expect(chunkTypes.has('class_definition')).toBe(true);
  });

  it('should handle unsupported file gracefully', () => {
    const ext = 'unknown';
    expect(isExtensionSupported(ext)).toBe(false);
    expect(getGrammarForExtension(ext)).toBeNull();
    expect(getGrammarFileForExtension(ext)).toBeNull();
    expect(getLanguageFamilyForExtension(ext)).toBeNull();
    expect(getChunkTypesForExtension(ext).size).toBe(0);
  });
});
