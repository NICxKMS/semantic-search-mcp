/**
 * Unit tests for core/messages.js
 * 
 * Tests that all exported message objects have the expected structure and values.
 */

import { describe, it, expect } from 'vitest';
import { ERRORS, LOG_MESSAGES, WARNINGS } from '../../../src/core/messages.js';

describe('core/messages', () => {
  describe('ERRORS', () => {
    describe('Config errors', () => {
      it('should define CONFIG_INVALID as a static string', () => {
        expect(ERRORS.CONFIG_INVALID).toBe('Invalid configuration provided');
        expect(typeof ERRORS.CONFIG_INVALID).toBe('string');
      });

      it('should define CONFIG_MISSING_WORKSPACE as a static string', () => {
        expect(ERRORS.CONFIG_MISSING_WORKSPACE).toBe('Workspace directory is required');
        expect(typeof ERRORS.CONFIG_MISSING_WORKSPACE).toBe('string');
      });
    });

    describe('File errors', () => {
      it('should define FILE_NOT_FOUND as a function returning formatted message', () => {
        expect(typeof ERRORS.FILE_NOT_FOUND).toBe('function');
        expect(ERRORS.FILE_NOT_FOUND('/path/to/file.js')).toBe('File not found: /path/to/file.js');
      });

      it('should define FILE_TOO_LARGE as a function returning formatted message', () => {
        expect(typeof ERRORS.FILE_TOO_LARGE).toBe('function');
        expect(ERRORS.FILE_TOO_LARGE('/path/to/file.js', 2000000, 1000000))
          .toBe('File too large: /path/to/file.js (2000000 > 1000000 bytes)');
      });
    });

    describe('Search errors', () => {
      it('should define SEARCH_EMPTY_QUERY as a static string', () => {
        expect(ERRORS.SEARCH_EMPTY_QUERY).toBe('Search query cannot be empty');
        expect(typeof ERRORS.SEARCH_EMPTY_QUERY).toBe('string');
      });

      it('should define SEARCH_RATE_LIMITED as a static string', () => {
        expect(ERRORS.SEARCH_RATE_LIMITED).toBe('Search rate limit exceeded. Please try again later.');
        expect(typeof ERRORS.SEARCH_RATE_LIMITED).toBe('string');
      });
    });

    describe('Index errors', () => {
      it('should define INDEX_IN_PROGRESS as a static string', () => {
        expect(ERRORS.INDEX_IN_PROGRESS).toBe('Indexing is already in progress');
        expect(typeof ERRORS.INDEX_IN_PROGRESS).toBe('string');
      });

      it('should define INDEX_ABORTED as a static string', () => {
        expect(ERRORS.INDEX_ABORTED).toBe('Indexing was aborted');
        expect(typeof ERRORS.INDEX_ABORTED).toBe('string');
      });
    });

    describe('Cache errors', () => {
      it('should define CACHE_CORRUPTED as a static string', () => {
        expect(ERRORS.CACHE_CORRUPTED).toBe('Cache file is corrupted');
        expect(typeof ERRORS.CACHE_CORRUPTED).toBe('string');
      });

      it('should define CACHE_VERSION_MISMATCH as a function returning formatted message', () => {
        expect(typeof ERRORS.CACHE_VERSION_MISMATCH).toBe('function');
        expect(ERRORS.CACHE_VERSION_MISMATCH('2.0', '1.0'))
          .toBe('Cache version mismatch: expected 2.0, got 1.0');
      });
    });
  });

  describe('LOG_MESSAGES', () => {
    describe('Startup messages', () => {
      it('should define SERVER_STARTING as a static string', () => {
        expect(LOG_MESSAGES.SERVER_STARTING).toBe('MCP server starting...');
        expect(typeof LOG_MESSAGES.SERVER_STARTING).toBe('string');
      });

      it('should define SERVER_READY as a function returning formatted message', () => {
        expect(typeof LOG_MESSAGES.SERVER_READY).toBe('function');
        expect(LOG_MESSAGES.SERVER_READY('1.5s')).toBe('MCP server ready (1.5s total)');
      });

      it('should define MODEL_LOADING as a static string', () => {
        expect(LOG_MESSAGES.MODEL_LOADING).toBe('Loading embedding model...');
        expect(typeof LOG_MESSAGES.MODEL_LOADING).toBe('string');
      });

      it('should define MODEL_READY as a function returning formatted message', () => {
        expect(typeof LOG_MESSAGES.MODEL_READY).toBe('function');
        expect(LOG_MESSAGES.MODEL_READY('GPU', '2.3s')).toBe('Model ready: GPU (2.3s)');
        expect(LOG_MESSAGES.MODEL_READY('CPU', '5.0s')).toBe('Model ready: CPU (5.0s)');
      });
    });

    describe('Indexing messages', () => {
      it('should define INDEX_STARTING as a function returning formatted message', () => {
        expect(typeof LOG_MESSAGES.INDEX_STARTING).toBe('function');
        expect(LOG_MESSAGES.INDEX_STARTING('/workspace')).toBe('Starting optimized indexing in /workspace...');
      });

      it('should define INDEX_COMPLETE as a function returning formatted message', () => {
        expect(typeof LOG_MESSAGES.INDEX_COMPLETE).toBe('function');
        expect(LOG_MESSAGES.INDEX_COMPLETE(100, 500, '2.5s'))
          .toBe('Indexed 100 files, 500 chunks (2.5s)');
      });

      it('should define INDEX_ABORTED as a static string', () => {
        expect(LOG_MESSAGES.INDEX_ABORTED).toBe('Indexing aborted by user');
        expect(typeof LOG_MESSAGES.INDEX_ABORTED).toBe('string');
      });
    });

    describe('Cache messages', () => {
      it('should define CACHE_LOADED as a function returning formatted message', () => {
        expect(typeof LOG_MESSAGES.CACHE_LOADED).toBe('function');
        expect(LOG_MESSAGES.CACHE_LOADED(1000, 'msgpack'))
          .toBe('Loaded 1000 cached embeddings (msgpack)');
      });

      it('should define CACHE_SAVING as a static string', () => {
        expect(LOG_MESSAGES.CACHE_SAVING).toBe('Saving cache snapshot...');
        expect(typeof LOG_MESSAGES.CACHE_SAVING).toBe('string');
      });

      it('should define CACHE_SAVED as a static string', () => {
        expect(LOG_MESSAGES.CACHE_SAVED).toBe('Cache snapshot saved');
        expect(typeof LOG_MESSAGES.CACHE_SAVED).toBe('string');
      });
    });

    describe('File watcher messages', () => {
      it('should define WATCHER_ENABLED as a static string', () => {
        expect(LOG_MESSAGES.WATCHER_ENABLED).toBe('File watcher enabled for incremental indexing');
        expect(typeof LOG_MESSAGES.WATCHER_ENABLED).toBe('string');
      });

      it('should define WATCHER_DISABLED as a static string', () => {
        expect(LOG_MESSAGES.WATCHER_DISABLED).toBe('File watcher disabled');
        expect(typeof LOG_MESSAGES.WATCHER_DISABLED).toBe('string');
      });

      it('should define FILE_CHANGED as a function returning formatted message', () => {
        expect(typeof LOG_MESSAGES.FILE_CHANGED).toBe('function');
        expect(LOG_MESSAGES.FILE_CHANGED('/src/index.js')).toBe('File changed: /src/index.js');
      });
    });
  });

  describe('WARNINGS', () => {
    it('should define DEPRECATED_OPTION as a function returning formatted message', () => {
      expect(typeof WARNINGS.DEPRECATED_OPTION).toBe('function');
      
      // With replacement
      expect(WARNINGS.DEPRECATED_OPTION('oldOption', 'newOption'))
        .toBe('DEPRECATED: oldOption is no longer used - use newOption');
      
      // Without replacement
      expect(WARNINGS.DEPRECATED_OPTION('removedOption', null))
        .toBe('DEPRECATED: removedOption is no longer used');
      expect(WARNINGS.DEPRECATED_OPTION('removedOption'))
        .toBe('DEPRECATED: removedOption is no longer used');
    });

    it('should define UNKNOWN_FILE_TYPE as a function returning formatted message', () => {
      expect(typeof WARNINGS.UNKNOWN_FILE_TYPE).toBe('function');
      expect(WARNINGS.UNKNOWN_FILE_TYPE('.xyz')).toBe('Unknown file type: .xyz');
    });

    it('should define FALLBACK_CHUNKING as a function returning formatted message', () => {
      expect(typeof WARNINGS.FALLBACK_CHUNKING).toBe('function');
      expect(WARNINGS.FALLBACK_CHUNKING('complex-file.ts'))
        .toBe('Using fallback chunking for: complex-file.ts');
    });
  });

  describe('Structure validation', () => {
    it('should export ERRORS as an object', () => {
      expect(typeof ERRORS).toBe('object');
      expect(ERRORS).not.toBeNull();
    });

    it('should export LOG_MESSAGES as an object', () => {
      expect(typeof LOG_MESSAGES).toBe('object');
      expect(LOG_MESSAGES).not.toBeNull();
    });

    it('should export WARNINGS as an object', () => {
      expect(typeof WARNINGS).toBe('object');
      expect(WARNINGS).not.toBeNull();
    });

    it('should have expected number of ERRORS entries', () => {
      const keys = Object.keys(ERRORS);
      expect(keys.length).toBeGreaterThanOrEqual(10);
    });

    it('should have expected number of LOG_MESSAGES entries', () => {
      const keys = Object.keys(LOG_MESSAGES);
      expect(keys.length).toBeGreaterThanOrEqual(10);
    });

    it('should have expected number of WARNINGS entries', () => {
      const keys = Object.keys(WARNINGS);
      expect(keys.length).toBeGreaterThanOrEqual(3);
    });
  });

  describe('Message function edge cases', () => {
    it('should handle empty string parameters', () => {
      expect(ERRORS.FILE_NOT_FOUND('')).toBe('File not found: ');
      expect(LOG_MESSAGES.INDEX_STARTING('')).toBe('Starting optimized indexing in ...');
    });

    it('should handle special characters in parameters', () => {
      expect(ERRORS.FILE_NOT_FOUND('/path/with spaces/file.js'))
        .toBe('File not found: /path/with spaces/file.js');
      expect(ERRORS.FILE_NOT_FOUND('/path/with/special-chars_!@#$.js'))
        .toBe('File not found: /path/with/special-chars_!@#$.js');
    });

    it('should handle numeric parameters correctly', () => {
      expect(ERRORS.FILE_TOO_LARGE('/file.js', 0, 100))
        .toBe('File too large: /file.js (0 > 100 bytes)');
      expect(LOG_MESSAGES.INDEX_COMPLETE(0, 0, '0s'))
        .toBe('Indexed 0 files, 0 chunks (0s)');
    });
  });
});
