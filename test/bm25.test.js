/**
 * Tests for BM25 (Best Match 25) Implementation
 * 
 * Comprehensive unit tests covering:
 * - Tokenization (camelCase, snake_case, kebab-case, punctuation)
 * - BM25 indexing and scoring
 * - Search functionality and result ordering
 * - Incremental updates (add/remove documents)
 * - Fusion functions (RRF and weighted score)
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { 
  BM25, 
  tokenize, 
  reciprocalRankFusion,
  weightedScoreFusion 
} from '../src/search/bm25.js';

// Test fixtures - realistic code snippets
const testDocuments = [
  { file: 'auth.js', content: 'function getUserById(id) { return users.find(u => u.id === id); }' },
  { file: 'api.js', content: 'async function fetchUserData(userId) { return await api.get(`/users/${userId}`); }' },
  { file: 'utils.js', content: 'const formatDate = (date) => date.toISOString().split("T")[0];' },
  { file: 'config.js', content: 'const MAX_RETRIES = 3; const API_TIMEOUT = 5000;' },
];

describe('BM25', () => {
  describe('tokenize()', () => {
    it('should split camelCase identifiers', () => {
      const tokens = tokenize('getUserById');
      expect(tokens).toEqual(['get', 'user', 'by', 'id']);
    });

    it('should split PascalCase identifiers', () => {
      const tokens = tokenize('UserController');
      expect(tokens).toEqual(['user', 'controller']);
    });

    it('should split snake_case identifiers', () => {
      const tokens = tokenize('get_user_by_id');
      expect(tokens).toEqual(['get', 'user', 'by', 'id']);
    });

    it('should split kebab-case identifiers', () => {
      const tokens = tokenize('get-user-by-id');
      expect(tokens).toEqual(['get', 'user', 'by', 'id']);
    });

    it('should convert all tokens to lowercase', () => {
      const tokens = tokenize('GetUserByID UPPERCASE lowercase');
      expect(tokens.every(t => t === t.toLowerCase())).toBe(true);
    });

    it('should remove punctuation and operators', () => {
      const tokens = tokenize('function() { return x + y; }');
      expect(tokens).toEqual(['function', 'return', 'x', 'y']);
    });

    it('should handle empty string', () => {
      expect(tokenize('')).toEqual([]);
    });

    it('should handle string with only whitespace', () => {
      expect(tokenize('   \t\n  ')).toEqual([]);
    });

    it('should handle string with only punctuation', () => {
      expect(tokenize('(){}[];,.!')).toEqual([]);
    });

    it('should extract numbers as tokens', () => {
      const tokens = tokenize('const MAX_VALUE = 100;');
      expect(tokens).toContain('100');
    });

    it('should handle mixed alphanumeric identifiers', () => {
      const tokens = tokenize('user123 api2');
      expect(tokens).toEqual(['user123', 'api2']);
    });

    it('should handle consecutive uppercase letters', () => {
      // Note: consecutive uppercase letters stay together until a lowercase boundary
      const tokens = tokenize('getHTTPResponse');
      expect(tokens).toEqual(['get', 'httpresponse']);
    });

    it('should handle single character tokens', () => {
      const tokens = tokenize('a b c');
      expect(tokens).toEqual(['a', 'b', 'c']);
    });

    it('should handle real code snippets', () => {
      const tokens = tokenize('const formatDate = (date) => date.toISOString()');
      expect(tokens).toContain('const');
      expect(tokens).toContain('format');
      expect(tokens).toContain('date');
      expect(tokens).toContain('to');
      // 'toISOString' splits at camelCase boundaries -> 'to', 'isostring'
      expect(tokens).toContain('isostring');
    });
  });

  describe('BM25 class', () => {
    describe('constructor', () => {
      it('should use default parameters (k1=1.5, b=0.75)', () => {
        const bm25 = new BM25();
        expect(bm25.k1).toBe(1.5);
        expect(bm25.b).toBe(0.75);
      });

      it('should accept custom k1 parameter', () => {
        const bm25 = new BM25(1.2);
        expect(bm25.k1).toBe(1.2);
        expect(bm25.b).toBe(0.75);
      });

      it('should accept custom k1 and b parameters', () => {
        const bm25 = new BM25(2.0, 0.5);
        expect(bm25.k1).toBe(2.0);
        expect(bm25.b).toBe(0.5);
      });

      it('should initialize empty index structures', () => {
        const bm25 = new BM25();
        expect(bm25.documents).toEqual([]);
        expect(bm25.docFrequency.size).toBe(0);
        expect(bm25.indexMap.size).toBe(0);
        expect(bm25.avgDocLength).toBe(0);
        expect(bm25.totalDocs).toBe(0);
      });
    });

    describe('index()', () => {
      let bm25;

      beforeEach(() => {
        bm25 = new BM25();
      });

      it('should build index from documents', () => {
        const docs = testDocuments.map(d => d.content);
        bm25.index(docs);
        
        expect(bm25.totalDocs).toBe(4);
        expect(bm25.documents.length).toBe(4);
      });

      it('should calculate average document length', () => {
        const docs = ['hello world', 'hello']; // 2 tokens, 1 token
        bm25.index(docs);
        
        expect(bm25.avgDocLength).toBe(1.5); // (2 + 1) / 2
      });

      it('should build term frequency maps for each document', () => {
        bm25.index(['hello world hello']);
        
        const doc = bm25.documents[0];
        expect(doc.tf.get('hello')).toBe(2);
        expect(doc.tf.get('world')).toBe(1);
      });

      it('should calculate document frequency correctly', () => {
        bm25.index(['hello world', 'hello there', 'goodbye world']);
        
        expect(bm25.docFrequency.get('hello')).toBe(2); // in docs 0, 1
        expect(bm25.docFrequency.get('world')).toBe(2); // in docs 0, 2
        expect(bm25.docFrequency.get('there')).toBe(1); // only in doc 1
        expect(bm25.docFrequency.get('goodbye')).toBe(1); // only in doc 2
      });

      it('should create tokenSet for each document', () => {
        bm25.index(['hello hello world']);
        
        const doc = bm25.documents[0];
        expect(doc.tokenSet.has('hello')).toBe(true);
        expect(doc.tokenSet.has('world')).toBe(true);
        expect(doc.tokenSet.size).toBe(2);
      });

      it('should handle empty document array', () => {
        bm25.index([]);
        
        expect(bm25.totalDocs).toBe(0);
        expect(bm25.avgDocLength).toBe(0);
        expect(bm25.documents.length).toBe(0);
      });

      it('should handle single document', () => {
        bm25.index(['single document test']);
        
        expect(bm25.totalDocs).toBe(1);
        expect(bm25.documents.length).toBe(1);
      });

      it('should handle documents with empty content', () => {
        bm25.index(['valid content', '', 'more content']);
        
        expect(bm25.totalDocs).toBe(3);
        expect(bm25.documents[1].length).toBe(0);
      });

      it('should clear previous index on re-index', () => {
        bm25.index(['first batch']);
        bm25.index(['second batch', 'more docs']);
        
        expect(bm25.totalDocs).toBe(2);
        expect(bm25.documents.length).toBe(2);
      });

      it('should store original index for each document', () => {
        bm25.index(['doc0', 'doc1', 'doc2']);
        
        expect(bm25.documents[0].originalIndex).toBe(0);
        expect(bm25.documents[1].originalIndex).toBe(1);
        expect(bm25.documents[2].originalIndex).toBe(2);
      });

      it('should build indexMap for O(1) lookup', () => {
        bm25.index(['doc0', 'doc1', 'doc2']);
        
        expect(bm25.indexMap.get(0)).toBe(0);
        expect(bm25.indexMap.get(1)).toBe(1);
        expect(bm25.indexMap.get(2)).toBe(2);
      });
    });

    describe('search()', () => {
      let bm25;

      beforeEach(() => {
        bm25 = new BM25();
        bm25.index(testDocuments.map(d => d.content));
      });

      it('should return results sorted by score (highest first)', () => {
        const results = bm25.search('user');
        
        expect(results.length).toBeGreaterThan(0);
        for (let i = 1; i < results.length; i++) {
          expect(results[i - 1].score).toBeGreaterThanOrEqual(results[i].score);
        }
      });

      it('should handle single-term queries', () => {
        const results = bm25.search('user');
        
        expect(results.length).toBeGreaterThan(0);
        expect(results[0].score).toBeGreaterThan(0);
      });

      it('should handle multi-term queries', () => {
        const results = bm25.search('get user by id');
        
        expect(results.length).toBeGreaterThan(0);
        // Document with getUserById should score highest
        expect(results[0].index).toBe(0);
      });

      it('should return empty array for no matches', () => {
        const results = bm25.search('nonexistent_term_xyz');
        
        expect(results).toEqual([]);
      });

      it('should return empty array for empty query', () => {
        const results = bm25.search('');
        
        expect(results).toEqual([]);
      });

      it('should return empty array for query with only punctuation', () => {
        const results = bm25.search('(){}[];');
        
        expect(results).toEqual([]);
      });

      it('should respect maxResults parameter', () => {
        const results = bm25.search('user', 2);
        
        expect(results.length).toBeLessThanOrEqual(2);
      });

      it('should return fewer results if not enough matches', () => {
        const results = bm25.search('format date', 100);
        
        expect(results.length).toBeLessThan(100);
      });

      it('should score documents with more query term occurrences higher', () => {
        const bm25Custom = new BM25();
        bm25Custom.index([
          'user user user',     // 3x user
          'user data',          // 1x user
        ]);
        
        const results = bm25Custom.search('user');
        
        expect(results[0].index).toBe(0); // More occurrences = higher score
      });

      it('should handle case-insensitive search', () => {
        const results = bm25.search('USER');
        const resultsLower = bm25.search('user');
        
        expect(results.length).toBe(resultsLower.length);
        expect(results[0].index).toBe(resultsLower[0].index);
      });

      it('should find exact function names', () => {
        const results = bm25.search('getUserById');
        
        expect(results.length).toBeGreaterThan(0);
        expect(results[0].index).toBe(0); // auth.js has getUserById
      });

      it('should find snake_case terms', () => {
        const bm25Custom = new BM25();
        bm25Custom.index(['const max_retries = 3']);
        
        const results = bm25Custom.search('max_retries');
        
        expect(results.length).toBe(1);
      });
    });

    describe('idf()', () => {
      let bm25;

      beforeEach(() => {
        bm25 = new BM25();
        bm25.index(['hello world', 'hello there', 'goodbye world']);
      });

      it('should return higher IDF for rare terms', () => {
        const rareIdf = bm25.idf('goodbye'); // only in 1 doc
        const commonIdf = bm25.idf('hello'); // in 2 docs
        
        expect(rareIdf).toBeGreaterThan(commonIdf);
      });

      it('should return positive IDF for unknown terms', () => {
        const idf = bm25.idf('nonexistent');
        
        expect(idf).toBeGreaterThan(0);
      });

      it('should handle terms appearing in all documents', () => {
        const bm25All = new BM25();
        bm25All.index(['common word', 'common term', 'common phrase']);
        
        const idf = bm25All.idf('common');
        
        // IDF for term in all docs should be low but not negative
        expect(idf).toBeGreaterThanOrEqual(0);
      });
    });

    describe('addDocument()', () => {
      let bm25;

      beforeEach(() => {
        bm25 = new BM25();
        bm25.index(['hello world', 'foo bar']);
      });

      it('should increment totalDocs', () => {
        const before = bm25.totalDocs;
        bm25.addDocument('new document', 5);
        
        expect(bm25.totalDocs).toBe(before + 1);
      });

      it('should add document to documents array', () => {
        const before = bm25.documents.length;
        bm25.addDocument('new document', 5);
        
        expect(bm25.documents.length).toBe(before + 1);
      });

      it('should recalculate avgDocLength', () => {
        // Initial: ['hello world' (2), 'foo bar' (2)] -> avg = 2
        expect(bm25.avgDocLength).toBe(2);
        
        // Add: 'a b c d' (4 tokens)
        bm25.addDocument('a b c d', 5);
        
        // New avg: (2 + 2 + 4) / 3 = 2.67
        expect(bm25.avgDocLength).toBeCloseTo(8 / 3, 5);
      });

      it('should update document frequency for new terms', () => {
        expect(bm25.docFrequency.has('unique')).toBe(false);
        
        bm25.addDocument('unique term here', 5);
        
        expect(bm25.docFrequency.get('unique')).toBe(1);
      });

      it('should update document frequency for existing terms', () => {
        const before = bm25.docFrequency.get('hello');
        bm25.addDocument('hello again', 5);
        
        expect(bm25.docFrequency.get('hello')).toBe(before + 1);
      });

      it('should make new document searchable', () => {
        bm25.addDocument('searchable unique content', 5);
        
        const results = bm25.search('searchable');
        
        expect(results.length).toBe(1);
      });

      it('should preserve originalIndex in indexMap', () => {
        bm25.addDocument('new doc', 99);
        
        expect(bm25.indexMap.has(99)).toBe(true);
        expect(bm25.hasDocument(99)).toBe(true);
      });

      it('should build term frequency map for new document', () => {
        bm25.addDocument('repeat repeat test', 5);
        
        const doc = bm25.documents[bm25.documents.length - 1];
        expect(doc.tf.get('repeat')).toBe(2);
        expect(doc.tf.get('test')).toBe(1);
      });
    });

    describe('removeDocument()', () => {
      let bm25;

      beforeEach(() => {
        bm25 = new BM25();
        bm25.index(['hello world', 'hello there', 'goodbye world']);
      });

      it('should return true when document exists', () => {
        const result = bm25.removeDocument(1);
        
        expect(result).toBe(true);
      });

      it('should return false when document does not exist', () => {
        const result = bm25.removeDocument(999);
        
        expect(result).toBe(false);
      });

      it('should decrement totalDocs', () => {
        const before = bm25.totalDocs;
        bm25.removeDocument(1);
        
        expect(bm25.totalDocs).toBe(before - 1);
      });

      it('should remove document from documents array', () => {
        const before = bm25.documents.length;
        bm25.removeDocument(1);
        
        expect(bm25.documents.length).toBe(before - 1);
      });

      it('should recalculate avgDocLength', () => {
        // All docs have 2 tokens each -> avg = 2
        expect(bm25.avgDocLength).toBe(2);
        
        // Remove one doc, still have 2 docs with 2 tokens each
        bm25.removeDocument(1);
        
        expect(bm25.avgDocLength).toBe(2);
      });

      it('should decrement term frequency for removed document terms', () => {
        // 'hello' appears in docs 0 and 1
        expect(bm25.docFrequency.get('hello')).toBe(2);
        
        // Remove doc 1 which has 'hello'
        bm25.removeDocument(1);
        
        expect(bm25.docFrequency.get('hello')).toBe(1);
      });

      it('should delete term from docFrequency when count reaches 0', () => {
        // 'there' only appears in doc 1
        expect(bm25.docFrequency.get('there')).toBe(1);
        
        bm25.removeDocument(1);
        
        expect(bm25.docFrequency.has('there')).toBe(false);
      });

      it('should exclude removed document from search results', () => {
        // Doc 1 has 'there'
        let results = bm25.search('there');
        expect(results.length).toBe(1);
        
        bm25.removeDocument(1);
        
        results = bm25.search('there');
        expect(results.length).toBe(0);
      });

      it('should update indexMap after removal', () => {
        bm25.removeDocument(1);
        
        expect(bm25.indexMap.has(1)).toBe(false);
        expect(bm25.hasDocument(1)).toBe(false);
      });

      it('should handle removing the last document', () => {
        bm25.removeDocument(0);
        bm25.removeDocument(1);
        bm25.removeDocument(2);
        
        expect(bm25.totalDocs).toBe(0);
        expect(bm25.avgDocLength).toBe(0);
        expect(bm25.documents.length).toBe(0);
      });

      it('should maintain correct indexMap after multiple removals', () => {
        // Remove middle doc
        bm25.removeDocument(1);
        
        // Doc 0 should still be at position 0
        expect(bm25.indexMap.get(0)).toBe(0);
        // Doc 2 should now be at position 1
        expect(bm25.indexMap.get(2)).toBe(1);
      });
    });

    describe('hasDocument()', () => {
      let bm25;

      beforeEach(() => {
        bm25 = new BM25();
        bm25.index(['doc0', 'doc1', 'doc2']);
      });

      it('should return true for existing document', () => {
        expect(bm25.hasDocument(0)).toBe(true);
        expect(bm25.hasDocument(1)).toBe(true);
        expect(bm25.hasDocument(2)).toBe(true);
      });

      it('should return false for non-existing document', () => {
        expect(bm25.hasDocument(99)).toBe(false);
        expect(bm25.hasDocument(-1)).toBe(false);
      });

      it('should return false after document removal', () => {
        bm25.removeDocument(1);
        
        expect(bm25.hasDocument(1)).toBe(false);
      });

      it('should return true after document addition', () => {
        bm25.addDocument('new doc', 99);
        
        expect(bm25.hasDocument(99)).toBe(true);
      });
    });

    describe('scoreDocument()', () => {
      let bm25;

      beforeEach(() => {
        bm25 = new BM25();
        bm25.index(['hello world foo', 'hello there bar']);
      });

      it('should return 0 for no matching terms', () => {
        const doc = bm25.documents[0];
        const score = bm25.scoreDocument(doc, ['xyz', 'abc']);
        
        expect(score).toBe(0);
      });

      it('should return positive score for matching terms', () => {
        const doc = bm25.documents[0];
        const score = bm25.scoreDocument(doc, ['hello']);
        
        expect(score).toBeGreaterThan(0);
      });

      it('should score higher for more matching terms', () => {
        const doc = bm25.documents[0];
        const scoreSingle = bm25.scoreDocument(doc, ['hello']);
        const scoreMultiple = bm25.scoreDocument(doc, ['hello', 'world']);
        
        expect(scoreMultiple).toBeGreaterThan(scoreSingle);
      });

      it('should factor in term rarity (IDF)', () => {
        // 'foo' only in doc 0, 'hello' in both -> 'foo' is rarer
        const doc = bm25.documents[0];
        
        // Search for rare term should give significant score
        const rareScore = bm25.scoreDocument(doc, ['foo']);
        // Search for common term
        const commonScore = bm25.scoreDocument(doc, ['hello']);
        
        // Rare terms have higher IDF, so should score higher
        expect(rareScore).toBeGreaterThan(commonScore);
      });
    });
  });

  describe('reciprocalRankFusion()', () => {
    it('should combine multiple rankings', () => {
      const ranking1 = [
        { index: 0, score: 0.9 },
        { index: 1, score: 0.8 },
        { index: 2, score: 0.7 },
      ];
      const ranking2 = [
        { index: 1, score: 0.95 },
        { index: 2, score: 0.85 },
        { index: 0, score: 0.75 },
      ];
      
      // Suppress deprecation warning for test
      const originalWarn = console.warn;
      console.warn = () => {};
      
      const fused = reciprocalRankFusion([ranking1, ranking2]);
      
      console.warn = originalWarn;
      
      expect(fused.length).toBe(3);
    });

    it('should return results sorted by fused score', () => {
      const ranking1 = [
        { index: 0, score: 0.9 },
        { index: 1, score: 0.5 },
      ];
      const ranking2 = [
        { index: 0, score: 0.9 },
        { index: 1, score: 0.5 },
      ];
      
      const originalWarn = console.warn;
      console.warn = () => {};
      
      const fused = reciprocalRankFusion([ranking1, ranking2]);
      
      console.warn = originalWarn;
      
      for (let i = 1; i < fused.length; i++) {
        expect(fused[i - 1].score).toBeGreaterThanOrEqual(fused[i].score);
      }
    });

    it('should use custom k parameter', () => {
      const ranking1 = [{ index: 0, score: 1 }];
      
      const originalWarn = console.warn;
      console.warn = () => {};
      
      const fusedDefault = reciprocalRankFusion([ranking1], 60);
      const fusedCustom = reciprocalRankFusion([ranking1], 10);
      
      console.warn = originalWarn;
      
      // Different k values produce different scores
      expect(fusedDefault[0].score).not.toBe(fusedCustom[0].score);
    });

    it('should handle empty rankings', () => {
      const originalWarn = console.warn;
      console.warn = () => {};
      
      const fused = reciprocalRankFusion([[], []]);
      
      console.warn = originalWarn;
      
      expect(fused).toEqual([]);
    });
  });

  describe('weightedScoreFusion()', () => {
    it('should combine semantic and BM25 results', () => {
      const semantic = [
        { index: 0, score: 0.9 },
        { index: 1, score: 0.7 },
      ];
      const bm25Results = [
        { index: 1, score: 2.5 },
        { index: 2, score: 1.0 },
      ];
      
      const fused = weightedScoreFusion(semantic, bm25Results, 0.6);
      
      // Should have 3 unique documents
      expect(fused.length).toBe(3);
    });

    it('should return results sorted by fused score', () => {
      const semantic = [
        { index: 0, score: 0.9 },
        { index: 1, score: 0.5 },
      ];
      const bm25Results = [
        { index: 0, score: 2.0 },
        { index: 1, score: 1.0 },
      ];
      
      const fused = weightedScoreFusion(semantic, bm25Results);
      
      for (let i = 1; i < fused.length; i++) {
        expect(fused[i - 1].score).toBeGreaterThanOrEqual(fused[i].score);
      }
    });

    it('should use default alpha of 0.6', () => {
      const semantic = [{ index: 0, score: 1.0 }];
      const bm25Results = [{ index: 0, score: 1.0 }];
      
      const fused = weightedScoreFusion(semantic, bm25Results);
      
      // With alpha=0.6: 0.6 * 1.0 + 0.4 * 1.0 = 1.0
      expect(fused[0].score).toBe(1.0);
    });

    it('should respect custom alpha parameter', () => {
      const semantic = [{ index: 0, score: 1.0 }];
      const bm25Results = [{ index: 0, score: 1.0 }]; // Normalized to 1.0
      
      const fusedAlpha0 = weightedScoreFusion(semantic, bm25Results, 0);
      const fusedAlpha1 = weightedScoreFusion(semantic, bm25Results, 1);
      
      // alpha=0: only BM25 counts -> 0 * 1 + 1 * 1 = 1
      expect(fusedAlpha0[0].score).toBe(1);
      // alpha=1: only semantic counts -> 1 * 1 + 0 * 1 = 1  
      expect(fusedAlpha1[0].score).toBe(1);
    });

    it('should normalize BM25 scores to 0-1 range', () => {
      const semantic = [];
      const bm25Results = [
        { index: 0, score: 10.0 },
        { index: 1, score: 5.0 },
      ];
      
      const fused = weightedScoreFusion(semantic, bm25Results, 0);
      
      // Max BM25 = 10, so normalized scores: 1.0 and 0.5
      expect(fused[0].bm25).toBe(1.0);
      expect(fused[1].bm25).toBe(0.5);
    });

    it('should handle empty semantic results', () => {
      const bm25Results = [
        { index: 0, score: 1.0 },
        { index: 1, score: 0.5 },
      ];
      
      const fused = weightedScoreFusion([], bm25Results, 0.5);
      
      expect(fused.length).toBe(2);
      // With empty semantic, semantic score = 0
      expect(fused[0].semantic).toBe(0);
    });

    it('should handle empty BM25 results', () => {
      const semantic = [
        { index: 0, score: 0.9 },
        { index: 1, score: 0.7 },
      ];
      
      const fused = weightedScoreFusion(semantic, [], 0.5);
      
      expect(fused.length).toBe(2);
      // With empty BM25, bm25 score = 0
      expect(fused[0].bm25).toBe(0);
    });

    it('should include individual scores in result', () => {
      const semantic = [{ index: 0, score: 0.8 }];
      const bm25Results = [{ index: 0, score: 2.0 }];
      
      const fused = weightedScoreFusion(semantic, bm25Results, 0.6);
      
      expect(fused[0]).toHaveProperty('semantic');
      expect(fused[0]).toHaveProperty('bm25');
      expect(fused[0]).toHaveProperty('score');
      expect(fused[0].semantic).toBe(0.8);
      expect(fused[0].bm25).toBe(1.0); // Normalized from 2.0 (max)
    });

    it('should handle documents only in one result set', () => {
      const semantic = [{ index: 0, score: 0.9 }];
      const bm25Results = [{ index: 1, score: 1.0 }];
      
      const fused = weightedScoreFusion(semantic, bm25Results, 0.5);
      
      expect(fused.length).toBe(2);
      
      const doc0 = fused.find(r => r.index === 0);
      const doc1 = fused.find(r => r.index === 1);
      
      expect(doc0.semantic).toBe(0.9);
      expect(doc0.bm25).toBe(0);
      expect(doc1.semantic).toBe(0);
      expect(doc1.bm25).toBe(1.0);
    });
  });

  describe('Integration scenarios', () => {
    it('should index and search real code patterns', () => {
      const bm25 = new BM25();
      bm25.index(testDocuments.map(d => d.content));
      
      // Search for function-related queries
      const userResults = bm25.search('getUserById');
      expect(userResults.length).toBeGreaterThan(0);
      expect(userResults[0].index).toBe(0); // auth.js
      
      // Search for date formatting
      const dateResults = bm25.search('formatDate');
      expect(dateResults.length).toBeGreaterThan(0);
      expect(dateResults[0].index).toBe(2); // utils.js
      
      // Search for config constants
      const configResults = bm25.search('MAX_RETRIES');
      expect(configResults.length).toBeGreaterThan(0);
      expect(configResults[0].index).toBe(3); // config.js
    });

    it('should handle incremental index updates correctly', () => {
      const bm25 = new BM25();
      bm25.index(['initial document']);
      
      // Add documents
      bm25.addDocument('new searchable content', 5);
      bm25.addDocument('another document here', 10);
      
      expect(bm25.totalDocs).toBe(3);
      
      // Remove a document
      bm25.removeDocument(5);
      
      expect(bm25.totalDocs).toBe(2);
      expect(bm25.hasDocument(5)).toBe(false);
      
      // Search should still work
      const results = bm25.search('document');
      expect(results.length).toBe(2);
    });

    it('should produce different scores for different BM25 parameters', () => {
      const docs = ['test document with many words repeated test test'];
      
      const bm25Default = new BM25();
      bm25Default.index(docs);
      
      const bm25Custom = new BM25(2.0, 0.5);
      bm25Custom.index(docs);
      
      const scoreDefault = bm25Default.search('test')[0]?.score || 0;
      const scoreCustom = bm25Custom.search('test')[0]?.score || 0;
      
      // Different parameters should produce different scores
      expect(scoreDefault).not.toEqual(scoreCustom);
    });
  });
});
