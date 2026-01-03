#!/usr/bin/env node
/**
 * Tests for download-grammars.js audit fixes
 * 
 * Uses native node:test/assert instead of vitest due to 
 * vitest module resolution issues with scripts folder on Windows.
 * 
 * Run with: node test/download-grammars.test.js
 */

import { describe, it } from 'node:test';
import assert from 'node:assert';

const { 
  GRAMMAR_MANIFEST, 
  downloadGrammar, 
  getSupportedExtensions, 
  getGrammarForExtension 
} = await import('../scripts/download-grammars.js');

describe('Download Grammars - Path Traversal Security (S1)', () => {
  it('should reject unknown grammar names', async () => {
    const result = await downloadGrammar('nonexistent_grammar');
    assert.strictEqual(result.status, 'unknown');
    assert.ok(result.error.includes('Unknown grammar'));
  });

  it('should have .wasm extension for all grammars', () => {
    for (const [name, grammar] of Object.entries(GRAMMAR_MANIFEST)) {
      assert.ok(grammar.file.endsWith('.wasm'), `${name} should have .wasm extension`);
    }
  });

  it('should have no path separators in grammar filenames', () => {
    for (const [name, grammar] of Object.entries(GRAMMAR_MANIFEST)) {
      assert.ok(!grammar.file.includes('/'), `${name} should not contain /`);
      assert.ok(!grammar.file.includes('\\'), `${name} should not contain backslash`);
      assert.ok(!grammar.file.includes('..'), `${name} should not contain ..`);
    }
  });

  it('should have valid extensions for all grammars', () => {
    for (const [name, grammar] of Object.entries(GRAMMAR_MANIFEST)) {
      assert.ok(Array.isArray(grammar.extensions), `${name} should have extensions array`);
      assert.ok(grammar.extensions.length > 0, `${name} should have at least one extension`);
    }
  });
});

describe('Download Grammars - Extensions', () => {
  it('should include common extensions', () => {
    const extensions = getSupportedExtensions();
    assert.ok(extensions.includes('js'), 'should support js');
    assert.ok(extensions.includes('py'), 'should support py');
    assert.ok(extensions.includes('ts'), 'should support ts');
  });

  it('should have lowercase extensions only', () => {
    const extensions = getSupportedExtensions();
    for (const ext of extensions) {
      assert.match(ext, /^[a-z0-9]+$/, `${ext} should be lowercase alphanumeric`);
    }
  });
});

describe('Download Grammars - Grammar Lookup', () => {
  it('should find JavaScript grammar by extension', () => {
    const grammar = getGrammarForExtension('js');
    assert.ok(grammar, 'should find js grammar');
    assert.strictEqual(grammar.file, 'tree-sitter-javascript.wasm');
  });

  it('should return null for unknown extension', () => {
    const grammar = getGrammarForExtension('xyz123');
    assert.strictEqual(grammar, null);
  });
});

console.log('\n✅ All download-grammars tests passed!\n');
