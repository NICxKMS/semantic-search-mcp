/**
 * Tests for Query Preprocessor
 * 
 * Comprehensive unit tests covering:
 * - Code identifier splitting (camelCase, snake_case, PascalCase, kebab-case)
 * - Abbreviation expansion (req→request, cfg→config, etc.)
 * - Code term expansion for semantic search
 * - Query intent detection
 * - Main preprocessQuery pipeline
 * - Query variant generation
 */

import { describe, it, expect } from 'vitest';
import { 
  splitCodeIdentifiers, 
  expandAbbreviations, 
  expandCodeTerms,
  detectQueryIntent,
  preprocessQuery,
  generateQueryVariants,
  QueryIntent,
} from '../src/search/query-preprocessor.js';

describe('QueryPreprocessor', () => {
  describe('splitCodeIdentifiers()', () => {
    describe('camelCase handling', () => {
      it('should split simple camelCase: getUserById → get user by id', () => {
        expect(splitCodeIdentifiers('getUserById')).toBe('get user by id');
      });

      it('should split multi-word camelCase: fetchUserDataFromApi → fetch user data from api', () => {
        expect(splitCodeIdentifiers('fetchUserDataFromApi')).toBe('fetch user data from api');
      });

      it('should handle single lowercase word', () => {
        expect(splitCodeIdentifiers('user')).toBe('user');
      });
    });

    describe('PascalCase handling', () => {
      it('should split PascalCase: UserService → user service', () => {
        expect(splitCodeIdentifiers('UserService')).toBe('user service');
      });

      it('should split multi-word PascalCase: UserAuthController → user auth controller', () => {
        expect(splitCodeIdentifiers('UserAuthController')).toBe('user auth controller');
      });
    });

    describe('snake_case handling', () => {
      it('should split snake_case: user_name → user name', () => {
        expect(splitCodeIdentifiers('user_name')).toBe('user name');
      });

      it('should split multi-word snake_case: get_user_by_id → get user by id', () => {
        expect(splitCodeIdentifiers('get_user_by_id')).toBe('get user by id');
      });

      it('should handle SCREAMING_SNAKE_CASE: MAX_RETRY_COUNT → max retry count', () => {
        expect(splitCodeIdentifiers('MAX_RETRY_COUNT')).toBe('max retry count');
      });

      it('should handle single word with trailing underscore', () => {
        expect(splitCodeIdentifiers('user_')).toBe('user');
      });
    });

    describe('kebab-case handling', () => {
      it('should split kebab-case: user-name → user name', () => {
        expect(splitCodeIdentifiers('user-name')).toBe('user name');
      });

      it('should split multi-word kebab-case: get-user-by-id → get user by id', () => {
        expect(splitCodeIdentifiers('get-user-by-id')).toBe('get user by id');
      });
    });

    describe('acronym handling', () => {
      it('should split XMLHttpRequest → xml http request', () => {
        expect(splitCodeIdentifiers('XMLHttpRequest')).toBe('xml http request');
      });

      it('should split HTTPSConnection → https connection', () => {
        expect(splitCodeIdentifiers('HTTPSConnection')).toBe('https connection');
      });

      it('should handle APIResponse → api response', () => {
        expect(splitCodeIdentifiers('APIResponse')).toBe('api response');
      });

      it('should handle URLParser → url parser', () => {
        expect(splitCodeIdentifiers('URLParser')).toBe('url parser');
      });

      it('should handle all-caps: API → api', () => {
        expect(splitCodeIdentifiers('API')).toBe('api');
      });

      it('should handle getURLFromAPI → get url from api', () => {
        expect(splitCodeIdentifiers('getURLFromAPI')).toBe('get url from api');
      });
    });

    describe('numbers handling', () => {
      it('should preserve numbers: get2Users → get2users (no split on number)', () => {
        // Note: the regex only splits on letter transitions, not number-to-uppercase
        expect(splitCodeIdentifiers('get2Users')).toBe('get2users');
      });

      it('should handle user123 → user123', () => {
        expect(splitCodeIdentifiers('user123')).toBe('user123');
      });

      it('should handle MAX_SIZE_100 → max size 100', () => {
        expect(splitCodeIdentifiers('MAX_SIZE_100')).toBe('max size 100');
      });
    });

    describe('edge cases', () => {
      it('should handle empty string', () => {
        expect(splitCodeIdentifiers('')).toBe('');
      });

      it('should handle single character', () => {
        expect(splitCodeIdentifiers('x')).toBe('x');
      });

      it('should handle whitespace-only string', () => {
        expect(splitCodeIdentifiers('   ')).toBe('');
      });

      it('should handle already lowercase spaced text', () => {
        expect(splitCodeIdentifiers('hello world')).toBe('hello world');
      });

      it('should handle mixed separators: user_name-value → user name value', () => {
        expect(splitCodeIdentifiers('user_name-value')).toBe('user name value');
      });
    });
  });

  describe('expandAbbreviations()', () => {
    describe('common abbreviations', () => {
      it('should expand req → request', () => {
        expect(expandAbbreviations('req')).toBe('request');
      });

      it('should expand res → response', () => {
        expect(expandAbbreviations('res')).toBe('response');
      });

      it('should expand cfg → config', () => {
        expect(expandAbbreviations('cfg')).toBe('config');
      });

      it('should expand fn → function', () => {
        expect(expandAbbreviations('fn')).toBe('function');
      });

      it('should expand ctx → context', () => {
        expect(expandAbbreviations('ctx')).toBe('context');
      });

      it('should expand cb → callback', () => {
        expect(expandAbbreviations('cb')).toBe('callback');
      });

      it('should expand err → error', () => {
        expect(expandAbbreviations('err')).toBe('error');
      });

      it('should expand db → database', () => {
        expect(expandAbbreviations('db')).toBe('database');
      });
    });

    describe('multiple abbreviations', () => {
      it('should expand multiple abbreviations in sentence', () => {
        expect(expandAbbreviations('req res cfg')).toBe('request response config');
      });

      it('should expand: fn with cb and err handling', () => {
        expect(expandAbbreviations('fn cb err')).toBe('function callback error');
      });
    });

    describe('case handling', () => {
      it('should expand uppercase abbreviation: REQ → request', () => {
        // Note: expansion lookup is case-insensitive, but the word case is preserved for non-matches
        expect(expandAbbreviations('REQ')).toBe('request');
      });

      it('should expand mixed case: Req → request', () => {
        expect(expandAbbreviations('Req')).toBe('request');
      });
    });

    describe('preservation', () => {
      it('should preserve unknown abbreviations', () => {
        expect(expandAbbreviations('xyz')).toBe('xyz');
      });

      it('should preserve regular words', () => {
        expect(expandAbbreviations('hello world')).toBe('hello world');
      });

      it('should preserve words similar to abbreviations', () => {
        expect(expandAbbreviations('require')).toBe('require');
      });
    });

    describe('edge cases', () => {
      it('should handle empty string', () => {
        expect(expandAbbreviations('')).toBe('');
      });

      it('should handle single space', () => {
        // Splitting ' ' on whitespace produces ['', ''], joining gives single empty string
        expect(expandAbbreviations(' ')).toBe(' ');
      });

      it('should handle multiple spaces', () => {
        expect(expandAbbreviations('req   res')).toBe('request response');
      });
    });

    describe('additional abbreviations', () => {
      it('should expand props → properties', () => {
        expect(expandAbbreviations('props')).toBe('properties');
      });

      it('should expand opts → options', () => {
        expect(expandAbbreviations('opts')).toBe('options');
      });

      it('should expand param → parameter', () => {
        expect(expandAbbreviations('param')).toBe('parameter');
      });

      it('should expand args → arguments', () => {
        expect(expandAbbreviations('args')).toBe('arguments');
      });

      it('should expand val → value', () => {
        expect(expandAbbreviations('val')).toBe('value');
      });

      it('should expand util → utility', () => {
        expect(expandAbbreviations('util')).toBe('utility');
      });

      it('should expand init → initialize', () => {
        expect(expandAbbreviations('init')).toBe('initialize');
      });

      it('should expand dir → directory', () => {
        expect(expandAbbreviations('dir')).toBe('directory');
      });

      it('should expand buf → buffer', () => {
        expect(expandAbbreviations('buf')).toBe('buffer');
      });

      it('should expand fmt → format', () => {
        expect(expandAbbreviations('fmt')).toBe('format');
      });
    });
  });

  describe('expandCodeTerms()', () => {
    it('should expand auth with related terms', () => {
      const expanded = expandCodeTerms('auth');
      expect(expanded).toContain('auth');
      expect(expanded).toContain('authentication');
    });

    it('should expand db with database-related terms', () => {
      const expanded = expandCodeTerms('db');
      expect(expanded).toContain('db');
      expect(expanded).toContain('database');
    });

    it('should expand api with endpoint-related terms', () => {
      const expanded = expandCodeTerms('api');
      expect(expanded).toContain('api');
      expect(expanded).toContain('endpoint');
    });

    it('should expand err with error-related terms', () => {
      const expanded = expandCodeTerms('err');
      expect(expanded).toContain('err');
      expect(expanded).toContain('error');
    });

    it('should expand test with testing-related terms', () => {
      const expanded = expandCodeTerms('test');
      expect(expanded).toContain('test');
      expect(expanded).toContain('spec');
    });

    it('should respect maxExpansions parameter', () => {
      const expanded1 = expandCodeTerms('auth', 1);
      const expanded2 = expandCodeTerms('auth', 3);
      // More expansions allowed = more terms
      expect(expanded2.split(' ').length).toBeGreaterThanOrEqual(expanded1.split(' ').length);
    });

    it('should preserve terms without expansions', () => {
      const expanded = expandCodeTerms('xyz unknown');
      expect(expanded).toContain('xyz');
      expect(expanded).toContain('unknown');
    });

    it('should handle empty string', () => {
      const expanded = expandCodeTerms('');
      expect(expanded).toBe('');
    });

    it('should not duplicate existing terms', () => {
      const expanded = expandCodeTerms('auth authentication');
      const terms = expanded.split(' ');
      const uniqueTerms = [...new Set(terms)];
      expect(terms.length).toBe(uniqueTerms.length);
    });
  });

  describe('detectQueryIntent()', () => {
    describe('EXACT_NAME intent', () => {
      it('should detect camelCase as EXACT_NAME', () => {
        const result = detectQueryIntent('getUserById');
        expect(result.intent).toBe(QueryIntent.EXACT_NAME);
        expect(result.confidence).toBeGreaterThan(0.9);
      });

      it('should detect PascalCase as EXACT_NAME', () => {
        const result = detectQueryIntent('UserService');
        expect(result.intent).toBe(QueryIntent.EXACT_NAME);
        expect(result.confidence).toBeGreaterThan(0.9);
      });

      it('should detect snake_case as EXACT_NAME', () => {
        const result = detectQueryIntent('get_user_by_id');
        expect(result.intent).toBe(QueryIntent.EXACT_NAME);
        expect(result.confidence).toBeGreaterThan(0.9);
      });

      it('should detect kebab-case as EXACT_NAME', () => {
        const result = detectQueryIntent('get-user-by-id');
        expect(result.intent).toBe(QueryIntent.EXACT_NAME);
        expect(result.confidence).toBeGreaterThan(0.9);
      });

      it('should favor BM25 for exact names', () => {
        const result = detectQueryIntent('getUserById');
        expect(result.adjustments.bm25Weight).toBeGreaterThan(result.adjustments.semanticWeight);
      });

      it('should have high exactMatchBoost for exact names', () => {
        const result = detectQueryIntent('getUserById');
        expect(result.adjustments.exactMatchBoost).toBeGreaterThanOrEqual(2.0);
      });
    });

    describe('CONCEPTUAL intent', () => {
      it('should detect natural language as CONCEPTUAL', () => {
        const result = detectQueryIntent('how to fetch user data');
        expect(result.intent).toBe(QueryIntent.CONCEPTUAL);
        expect(result.confidence).toBeGreaterThan(0.8);
      });

      it('should detect question as CONCEPTUAL', () => {
        const result = detectQueryIntent('what is the authentication logic');
        expect(result.intent).toBe(QueryIntent.CONCEPTUAL);
      });

      it('should favor semantic search for conceptual queries', () => {
        const result = detectQueryIntent('how to handle errors gracefully');
        expect(result.adjustments.semanticWeight).toBeGreaterThan(result.adjustments.bm25Weight);
      });

      it('should have lower exactMatchBoost for conceptual queries', () => {
        const result = detectQueryIntent('authentication and authorization flow');
        expect(result.adjustments.exactMatchBoost).toBeLessThanOrEqual(1.2);
      });
    });

    describe('MIXED intent', () => {
      it('should detect code-containing natural language as MIXED', () => {
        const result = detectQueryIntent('find createUser function');
        expect(result.intent).toBe(QueryIntent.MIXED);
      });

      it('should detect queries with code keywords as MIXED', () => {
        const result = detectQueryIntent('how does the class work');
        expect(result.intent).toBe(QueryIntent.MIXED);
      });

      it('should detect method keyword queries as MIXED', () => {
        const result = detectQueryIntent('find the login method');
        expect(result.intent).toBe(QueryIntent.MIXED);
      });

      it('should have balanced weights for mixed queries', () => {
        const result = detectQueryIntent('find user function');
        expect(result.adjustments.bm25Weight).toBeGreaterThan(0);
        expect(result.adjustments.semanticWeight).toBeGreaterThan(0);
      });
    });

    describe('short queries', () => {
      it('should handle single word queries', () => {
        const result = detectQueryIntent('auth');
        expect(result.intent).toBe(QueryIntent.MIXED);
        expect(result.confidence).toBeGreaterThan(0.5);
      });

      it('should handle very short identifier', () => {
        const result = detectQueryIntent('id');
        expect(result.intent).toBe(QueryIntent.MIXED);
      });
    });

    describe('edge cases', () => {
      it('should handle empty string', () => {
        const result = detectQueryIntent('');
        expect(result.intent).toBeDefined();
        expect(result.adjustments).toBeDefined();
      });

      it('should handle whitespace-only query', () => {
        const result = detectQueryIntent('   ');
        expect(result.intent).toBeDefined();
      });

      it('should handle query with special characters', () => {
        const result = detectQueryIntent('user.name');
        expect(result.intent).toBeDefined();
      });
    });
  });

  describe('preprocessQuery()', () => {
    describe('full pipeline', () => {
      it('should split identifiers and expand abbreviations', () => {
        const result = preprocessQuery('getUserCfg');
        expect(result).toContain('get');
        expect(result).toContain('user');
        expect(result).toContain('config');
      });

      it('should process snake_case with abbreviations', () => {
        const result = preprocessQuery('get_req_data');
        expect(result).toContain('get');
        expect(result).toContain('request');
        expect(result).toContain('data');
      });

      it('should handle complex identifier', () => {
        const result = preprocessQuery('XMLHttpReqHandler');
        expect(result).toContain('xml');
        expect(result).toContain('http');
        expect(result).toContain('request');
        expect(result).toContain('handler');
      });
    });

    describe('model prefix handling', () => {
      it('should add "query: " prefix for E5 model', () => {
        const result = preprocessQuery('getUserById', { embeddingModel: 'e5-base-v2' });
        expect(result.startsWith('query: ')).toBe(true);
      });

      it('should add "query: " prefix for E5 model (case insensitive)', () => {
        const result = preprocessQuery('getUserById', { embeddingModel: 'E5-LARGE' });
        expect(result.startsWith('query: ')).toBe(true);
      });

      it('should add "query: " prefix for BGE model', () => {
        const result = preprocessQuery('getUserById', { embeddingModel: 'bge-small-en' });
        expect(result.startsWith('query: ')).toBe(true);
      });

      it('should add "query: " prefix for BGE model (case insensitive)', () => {
        const result = preprocessQuery('getUserById', { embeddingModel: 'BGE-BASE-EN-V1.5' });
        expect(result.startsWith('query: ')).toBe(true);
      });

      it('should NOT add prefix for other models', () => {
        const result = preprocessQuery('getUserById', { embeddingModel: 'all-MiniLM-L6-v2' });
        expect(result.startsWith('query: ')).toBe(false);
      });

      it('should NOT add prefix when no model specified', () => {
        const result = preprocessQuery('getUserById', {});
        expect(result.startsWith('query: ')).toBe(false);
      });

      it('should NOT add prefix when config is empty', () => {
        const result = preprocessQuery('getUserById');
        expect(result.startsWith('query: ')).toBe(false);
      });
    });

    describe('edge cases', () => {
      it('should handle empty query', () => {
        const result = preprocessQuery('');
        expect(result).toBe('');
      });

      it('should handle whitespace query', () => {
        const result = preprocessQuery('   ');
        expect(result).toBe('');
      });

      it('should handle already processed natural language', () => {
        const result = preprocessQuery('find user by id');
        expect(result).toContain('find');
        expect(result).toContain('user');
        expect(result).toContain('by');
        expect(result).toContain('id');
      });

      it('should handle query with numbers', () => {
        const result = preprocessQuery('getUser123');
        expect(result).toContain('user123');
      });

      it('should handle mixed case with abbreviations', () => {
        const result = preprocessQuery('dbCfgInit');
        expect(result).toContain('database');
        expect(result).toContain('config');
        expect(result).toContain('initialize');
      });
    });

    describe('real-world queries', () => {
      it('should process "fetchUserReq" correctly', () => {
        const result = preprocessQuery('fetchUserReq');
        expect(result).toBe('fetch user request');
      });

      it('should process "handleErrCb" correctly', () => {
        const result = preprocessQuery('handleErrCb');
        expect(result).toBe('handle error callback');
      });

      it('should process "getDbCfg" correctly', () => {
        const result = preprocessQuery('getDbCfg');
        expect(result).toBe('get database config');
      });

      it('should process "initAuthCtx" correctly', () => {
        const result = preprocessQuery('initAuthCtx');
        expect(result).toBe('initialize authentication context');
      });
    });
  });

  describe('generateQueryVariants()', () => {
    it('should return original query as first variant', () => {
      const variants = generateQueryVariants('getUserById');
      expect(variants[0]).toBe('getUserById');
    });

    it('should include code-split variant', () => {
      const variants = generateQueryVariants('getUserById');
      expect(variants).toContain('get user by id');
    });

    it('should include abbreviation-expanded variant', () => {
      const variants = generateQueryVariants('getReqData');
      const hasExpanded = variants.some(v => v.includes('request'));
      expect(hasExpanded).toBe(true);
    });

    it('should not duplicate identical variants', () => {
      const variants = generateQueryVariants('hello');
      const uniqueVariants = [...new Set(variants)];
      expect(variants.length).toBe(uniqueVariants.length);
    });

    it('should handle already lowercase query', () => {
      const variants = generateQueryVariants('user');
      expect(variants.length).toBeGreaterThanOrEqual(1);
      expect(variants).toContain('user');
    });

    it('should generate multiple variants for complex identifier', () => {
      const variants = generateQueryVariants('XMLHttpRequest');
      expect(variants.length).toBeGreaterThan(1);
    });

    it('should handle snake_case input', () => {
      const variants = generateQueryVariants('get_user_cfg');
      const hasConfig = variants.some(v => v.includes('config'));
      expect(hasConfig).toBe(true);
    });

    it('should handle empty string', () => {
      const variants = generateQueryVariants('');
      expect(variants.length).toBeGreaterThanOrEqual(1);
    });
  });

  describe('QueryIntent enum', () => {
    it('should have EXACT_NAME value', () => {
      expect(QueryIntent.EXACT_NAME).toBe('exact_name');
    });

    it('should have CONCEPTUAL value', () => {
      expect(QueryIntent.CONCEPTUAL).toBe('conceptual');
    });

    it('should have MIXED value', () => {
      expect(QueryIntent.MIXED).toBe('mixed');
    });
  });

  describe('integration scenarios', () => {
    it('should process API search query end-to-end', () => {
      const query = 'getUserFromAPI';
      const processed = preprocessQuery(query);
      const intent = detectQueryIntent(query);
      
      expect(processed).toContain('get');
      expect(processed).toContain('user');
      expect(processed).toContain('from');
      expect(processed).toContain('interface'); // API expands to interface
      expect(intent.intent).toBe(QueryIntent.EXACT_NAME);
    });

    it('should process natural language search query end-to-end', () => {
      const query = 'how to authenticate users';
      const processed = preprocessQuery(query);
      const intent = detectQueryIntent(query);
      
      expect(processed).toContain('how');
      expect(processed).toContain('to');
      expect(processed).toContain('authenticate');
      expect(intent.intent).toBe(QueryIntent.CONCEPTUAL);
    });

    it('should process mixed query end-to-end', () => {
      const query = 'find validateUser function';
      const processed = preprocessQuery(query);
      const intent = detectQueryIntent(query);
      
      expect(processed).toContain('find');
      expect(processed).toContain('validate');
      expect(processed).toContain('user');
      expect(processed).toContain('function');
      expect(intent.intent).toBe(QueryIntent.MIXED);
    });

    it('should handle E5 model with complex query', () => {
      const query = 'handleReqErr';
      const processed = preprocessQuery(query, { embeddingModel: 'e5-base-v2' });
      
      expect(processed).toBe('query: handle request error');
    });

    it('should use intent adjustments appropriately', () => {
      const exactNameQuery = detectQueryIntent('getUserById');
      const conceptualQuery = detectQueryIntent('how to handle database connections');
      
      // Exact names should favor keyword matching
      expect(exactNameQuery.adjustments.bm25Weight).toBeGreaterThan(
        conceptualQuery.adjustments.bm25Weight
      );
      
      // Conceptual queries should favor semantic matching
      expect(conceptualQuery.adjustments.semanticWeight).toBeGreaterThan(
        exactNameQuery.adjustments.semanticWeight
      );
    });
  });
});
