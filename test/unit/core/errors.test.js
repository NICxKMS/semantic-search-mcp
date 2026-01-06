/**
 * Unit Tests for Error Handling Module
 * 
 * @module test/unit/core/errors.test
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { AppError, ErrorCodes, wrapError, isErrorCode } from '../../../src/core/errors.js';

// ============================================================================
// ErrorCodes Tests
// ============================================================================

describe('ErrorCodes', () => {
  it('should have all expected error codes', () => {
    expect(ErrorCodes.INVALID_CONFIG).toBe('INVALID_CONFIG');
    expect(ErrorCodes.INDEX_FAILED).toBe('INDEX_FAILED');
    expect(ErrorCodes.SEARCH_FAILED).toBe('SEARCH_FAILED');
    expect(ErrorCodes.EMBEDDING_FAILED).toBe('EMBEDDING_FAILED');
    expect(ErrorCodes.CACHE_CORRUPTED).toBe('CACHE_CORRUPTED');
    expect(ErrorCodes.RATE_LIMITED).toBe('RATE_LIMITED');
    expect(ErrorCodes.FILE_NOT_FOUND).toBe('FILE_NOT_FOUND');
    expect(ErrorCodes.GRAMMAR_LOAD_FAILED).toBe('GRAMMAR_LOAD_FAILED');
  });

  it('should be frozen (immutable)', () => {
    expect(Object.isFrozen(ErrorCodes)).toBe(true);
  });

  it('should not allow adding new properties', () => {
    const originalKeys = Object.keys(ErrorCodes);
    
    // Attempt to add a new property (should fail silently or throw in strict mode)
    expect(() => {
      ErrorCodes.NEW_CODE = 'NEW_CODE';
    }).toThrow();
    
    expect(Object.keys(ErrorCodes)).toEqual(originalKeys);
  });

  it('should not allow modifying existing properties', () => {
    expect(() => {
      ErrorCodes.INVALID_CONFIG = 'MODIFIED';
    }).toThrow();
    
    expect(ErrorCodes.INVALID_CONFIG).toBe('INVALID_CONFIG');
  });

  it('should have unique values for each code', () => {
    const values = Object.values(ErrorCodes);
    const uniqueValues = new Set(values);
    expect(values.length).toBe(uniqueValues.size);
  });
});

// ============================================================================
// AppError Class Tests
// ============================================================================

describe('AppError', () => {
  let originalDate;

  beforeEach(() => {
    // Mock Date for consistent timestamp testing
    originalDate = global.Date;
    const mockDate = new Date('2026-01-06T12:00:00.000Z');
    vi.setSystemTime(mockDate);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe('constructor', () => {
    it('should create an error with code and message', () => {
      const error = new AppError(ErrorCodes.SEARCH_FAILED, 'Query timed out');
      
      expect(error.code).toBe(ErrorCodes.SEARCH_FAILED);
      expect(error.message).toBe('Query timed out');
      expect(error.name).toBe('AppError');
      expect(error.cause).toBeNull();
    });

    it('should create an error with a cause', () => {
      const originalError = new Error('Original failure');
      const error = new AppError(ErrorCodes.INDEX_FAILED, 'Indexing failed', originalError);
      
      expect(error.code).toBe(ErrorCodes.INDEX_FAILED);
      expect(error.message).toBe('Indexing failed');
      expect(error.cause).toBe(originalError);
      expect(error.cause.message).toBe('Original failure');
    });

    it('should set timestamp to ISO format', () => {
      const error = new AppError(ErrorCodes.CACHE_CORRUPTED, 'Cache read error');
      
      expect(error.timestamp).toBe('2026-01-06T12:00:00.000Z');
    });

    it('should have a stack trace', () => {
      const error = new AppError(ErrorCodes.FILE_NOT_FOUND, 'File missing');
      
      expect(error.stack).toBeDefined();
      expect(typeof error.stack).toBe('string');
      expect(error.stack).toContain('AppError');
    });

    it('should extend Error class', () => {
      const error = new AppError(ErrorCodes.RATE_LIMITED, 'Too many requests');
      
      expect(error instanceof Error).toBe(true);
      expect(error instanceof AppError).toBe(true);
    });

    it('should work with all error codes', () => {
      for (const [key, code] of Object.entries(ErrorCodes)) {
        const error = new AppError(code, `Test message for ${key}`);
        expect(error.code).toBe(code);
        expect(error.message).toBe(`Test message for ${key}`);
      }
    });

    it('should allow null cause explicitly', () => {
      const error = new AppError(ErrorCodes.INVALID_CONFIG, 'Bad config', null);
      expect(error.cause).toBeNull();
    });

    it('should preserve nested cause chain', () => {
      const rootError = new Error('Root cause');
      const middleError = new AppError(ErrorCodes.EMBEDDING_FAILED, 'Embedding issue', rootError);
      const topError = new AppError(ErrorCodes.INDEX_FAILED, 'Index failed', middleError);
      
      expect(topError.cause).toBe(middleError);
      expect(topError.cause.cause).toBe(rootError);
    });
  });

  describe('toJSON()', () => {
    it('should serialize error to plain object', () => {
      const error = new AppError(ErrorCodes.SEARCH_FAILED, 'Search failed');
      const json = error.toJSON();
      
      expect(json).toEqual({
        name: 'AppError',
        code: ErrorCodes.SEARCH_FAILED,
        message: 'Search failed',
        timestamp: '2026-01-06T12:00:00.000Z',
        cause: null,
        stack: expect.any(String)
      });
    });

    it('should serialize error with cause', () => {
      const cause = new TypeError('Invalid type');
      const error = new AppError(ErrorCodes.INVALID_CONFIG, 'Config error', cause);
      const json = error.toJSON();
      
      expect(json.cause).toEqual({
        name: 'TypeError',
        message: 'Invalid type'
      });
    });

    it('should produce JSON-stringifiable output', () => {
      const cause = new Error('Original');
      const error = new AppError(ErrorCodes.CACHE_CORRUPTED, 'Cache broken', cause);
      
      expect(() => JSON.stringify(error.toJSON())).not.toThrow();
      
      const parsed = JSON.parse(JSON.stringify(error.toJSON()));
      expect(parsed.code).toBe(ErrorCodes.CACHE_CORRUPTED);
      expect(parsed.message).toBe('Cache broken');
      expect(parsed.cause.message).toBe('Original');
    });

    it('should include stack trace in serialization', () => {
      const error = new AppError(ErrorCodes.FILE_NOT_FOUND, 'Not found');
      const json = error.toJSON();
      
      expect(json.stack).toBeDefined();
      expect(json.stack.length).toBeGreaterThan(0);
    });
  });

  describe('toUserMessage()', () => {
    it('should format error as user-friendly message', () => {
      const error = new AppError(ErrorCodes.RATE_LIMITED, 'Too many requests');
      
      expect(error.toUserMessage()).toBe('[RATE_LIMITED] Too many requests');
    });

    it('should format all error codes correctly', () => {
      const testCases = [
        { code: ErrorCodes.INVALID_CONFIG, message: 'Bad config', expected: '[INVALID_CONFIG] Bad config' },
        { code: ErrorCodes.INDEX_FAILED, message: 'Index error', expected: '[INDEX_FAILED] Index error' },
        { code: ErrorCodes.SEARCH_FAILED, message: 'Search error', expected: '[SEARCH_FAILED] Search error' },
        { code: ErrorCodes.EMBEDDING_FAILED, message: 'Embed error', expected: '[EMBEDDING_FAILED] Embed error' },
        { code: ErrorCodes.CACHE_CORRUPTED, message: 'Cache error', expected: '[CACHE_CORRUPTED] Cache error' },
        { code: ErrorCodes.RATE_LIMITED, message: 'Rate error', expected: '[RATE_LIMITED] Rate error' },
        { code: ErrorCodes.FILE_NOT_FOUND, message: 'File error', expected: '[FILE_NOT_FOUND] File error' },
        { code: ErrorCodes.GRAMMAR_LOAD_FAILED, message: 'Grammar error', expected: '[GRAMMAR_LOAD_FAILED] Grammar error' }
      ];

      for (const { code, message, expected } of testCases) {
        const error = new AppError(code, message);
        expect(error.toUserMessage()).toBe(expected);
      }
    });

    it('should handle empty message', () => {
      const error = new AppError(ErrorCodes.SEARCH_FAILED, '');
      expect(error.toUserMessage()).toBe('[SEARCH_FAILED] ');
    });

    it('should handle message with special characters', () => {
      const error = new AppError(ErrorCodes.FILE_NOT_FOUND, 'File "test.js" not found at /path/to/file');
      expect(error.toUserMessage()).toBe('[FILE_NOT_FOUND] File "test.js" not found at /path/to/file');
    });
  });

  describe('error inheritance behavior', () => {
    it('should be catchable as Error', () => {
      let caught = false;
      
      try {
        throw new AppError(ErrorCodes.SEARCH_FAILED, 'Test');
      } catch (e) {
        if (e instanceof Error) {
          caught = true;
        }
      }
      
      expect(caught).toBe(true);
    });

    it('should be catchable as AppError', () => {
      let caught = false;
      
      try {
        throw new AppError(ErrorCodes.INDEX_FAILED, 'Test');
      } catch (e) {
        if (e instanceof AppError) {
          caught = true;
        }
      }
      
      expect(caught).toBe(true);
    });

    it('should maintain proper prototype chain', () => {
      const error = new AppError(ErrorCodes.CACHE_CORRUPTED, 'Test');
      
      expect(Object.getPrototypeOf(error)).toBe(AppError.prototype);
      expect(Object.getPrototypeOf(AppError.prototype)).toBe(Error.prototype);
    });
  });
});

// ============================================================================
// wrapError() Tests
// ============================================================================

describe('wrapError()', () => {
  describe('wrapping standard errors', () => {
    it('should wrap a standard Error', () => {
      const original = new Error('Original message');
      const wrapped = wrapError(original, ErrorCodes.SEARCH_FAILED);
      
      expect(wrapped).toBeInstanceOf(AppError);
      expect(wrapped.code).toBe(ErrorCodes.SEARCH_FAILED);
      expect(wrapped.message).toBe('Original message');
      expect(wrapped.cause).toBe(original);
    });

    it('should wrap with custom message', () => {
      const original = new Error('Original');
      const wrapped = wrapError(original, ErrorCodes.INDEX_FAILED, 'Custom message');
      
      expect(wrapped.message).toBe('Custom message');
      expect(wrapped.cause.message).toBe('Original');
    });

    it('should wrap TypeError', () => {
      const original = new TypeError('Type error');
      const wrapped = wrapError(original, ErrorCodes.INVALID_CONFIG, 'Config type error');
      
      expect(wrapped.code).toBe(ErrorCodes.INVALID_CONFIG);
      expect(wrapped.cause).toBe(original);
      expect(wrapped.cause.name).toBe('TypeError');
    });

    it('should wrap RangeError', () => {
      const original = new RangeError('Out of range');
      const wrapped = wrapError(original, ErrorCodes.EMBEDDING_FAILED);
      
      expect(wrapped.cause).toBe(original);
      expect(wrapped.message).toBe('Out of range');
    });

    it('should wrap SyntaxError', () => {
      const original = new SyntaxError('Invalid syntax');
      const wrapped = wrapError(original, ErrorCodes.CACHE_CORRUPTED, 'JSON parse failed');
      
      expect(wrapped.code).toBe(ErrorCodes.CACHE_CORRUPTED);
      expect(wrapped.message).toBe('JSON parse failed');
      expect(wrapped.cause.name).toBe('SyntaxError');
    });
  });

  describe('wrapping non-Error values', () => {
    it('should wrap string as error', () => {
      const wrapped = wrapError('String error', ErrorCodes.SEARCH_FAILED);
      
      expect(wrapped).toBeInstanceOf(AppError);
      expect(wrapped.message).toBe('String error');
      expect(wrapped.cause).toBeNull();
    });

    it('should wrap number as error', () => {
      const wrapped = wrapError(404, ErrorCodes.FILE_NOT_FOUND);
      
      expect(wrapped.message).toBe('404');
      expect(wrapped.cause).toBeNull();
    });

    it('should wrap object as error', () => {
      const wrapped = wrapError({ error: 'Object error' }, ErrorCodes.INDEX_FAILED);
      
      expect(wrapped.message).toBe('[object Object]');
      expect(wrapped.cause).toBeNull();
    });

    it('should wrap null with custom message', () => {
      const wrapped = wrapError(null, ErrorCodes.RATE_LIMITED, 'Null error');
      
      expect(wrapped.message).toBe('Null error');
      expect(wrapped.cause).toBeNull();
    });

    it('should wrap undefined with custom message', () => {
      const wrapped = wrapError(undefined, ErrorCodes.GRAMMAR_LOAD_FAILED, 'Undefined error');
      
      expect(wrapped.message).toBe('Undefined error');
      expect(wrapped.cause).toBeNull();
    });

    it('should convert non-Error to string for message', () => {
      const wrapped = wrapError(12345, ErrorCodes.INVALID_CONFIG);
      expect(wrapped.message).toBe('12345');
      
      const wrapped2 = wrapError(true, ErrorCodes.INVALID_CONFIG);
      expect(wrapped2.message).toBe('true');
    });
  });

  describe('preserving AppError instances', () => {
    it('should return existing AppError unchanged', () => {
      const original = new AppError(ErrorCodes.SEARCH_FAILED, 'Original');
      const wrapped = wrapError(original, ErrorCodes.INDEX_FAILED, 'Should not change');
      
      expect(wrapped).toBe(original);
      expect(wrapped.code).toBe(ErrorCodes.SEARCH_FAILED);
      expect(wrapped.message).toBe('Original');
    });

    it('should preserve AppError with cause', () => {
      const cause = new Error('Root cause');
      const original = new AppError(ErrorCodes.CACHE_CORRUPTED, 'Cache error', cause);
      const wrapped = wrapError(original, ErrorCodes.INDEX_FAILED);
      
      expect(wrapped).toBe(original);
      expect(wrapped.cause).toBe(cause);
    });

    it('should preserve nested AppError chain', () => {
      const inner = new AppError(ErrorCodes.EMBEDDING_FAILED, 'Inner');
      const outer = new AppError(ErrorCodes.INDEX_FAILED, 'Outer', inner);
      const wrapped = wrapError(outer, ErrorCodes.SEARCH_FAILED);
      
      expect(wrapped).toBe(outer);
      expect(wrapped.cause).toBe(inner);
    });
  });

  describe('message handling', () => {
    it('should use original error message when custom message is null', () => {
      const original = new Error('Original message');
      const wrapped = wrapError(original, ErrorCodes.SEARCH_FAILED, null);
      
      expect(wrapped.message).toBe('Original message');
    });

    it('should prefer custom message over original', () => {
      const original = new Error('Original');
      const wrapped = wrapError(original, ErrorCodes.SEARCH_FAILED, 'Custom');
      
      expect(wrapped.message).toBe('Custom');
    });

    it('should handle empty string message', () => {
      const original = new Error('');
      const wrapped = wrapError(original, ErrorCodes.FILE_NOT_FOUND);
      
      expect(wrapped.message).toBe('');
    });
  });
});

// ============================================================================
// isErrorCode() Tests
// ============================================================================

describe('isErrorCode()', () => {
  describe('matching AppError codes', () => {
    it('should return true for matching code', () => {
      const error = new AppError(ErrorCodes.SEARCH_FAILED, 'Search error');
      
      expect(isErrorCode(error, ErrorCodes.SEARCH_FAILED)).toBe(true);
    });

    it('should return false for non-matching code', () => {
      const error = new AppError(ErrorCodes.SEARCH_FAILED, 'Search error');
      
      expect(isErrorCode(error, ErrorCodes.INDEX_FAILED)).toBe(false);
      expect(isErrorCode(error, ErrorCodes.CACHE_CORRUPTED)).toBe(false);
    });

    it('should work with all error codes', () => {
      for (const [, code] of Object.entries(ErrorCodes)) {
        const error = new AppError(code, 'Test');
        expect(isErrorCode(error, code)).toBe(true);
        
        // Check it doesn't match other codes
        for (const [, otherCode] of Object.entries(ErrorCodes)) {
          if (otherCode !== code) {
            expect(isErrorCode(error, otherCode)).toBe(false);
          }
        }
      }
    });
  });

  describe('non-AppError inputs', () => {
    it('should return false for standard Error', () => {
      const error = new Error('Standard error');
      
      expect(isErrorCode(error, ErrorCodes.SEARCH_FAILED)).toBe(false);
    });

    it('should return false for TypeError', () => {
      const error = new TypeError('Type error');
      
      expect(isErrorCode(error, ErrorCodes.INVALID_CONFIG)).toBe(false);
    });

    it('should return false for null', () => {
      expect(isErrorCode(null, ErrorCodes.SEARCH_FAILED)).toBe(false);
    });

    it('should return false for undefined', () => {
      expect(isErrorCode(undefined, ErrorCodes.SEARCH_FAILED)).toBe(false);
    });

    it('should return false for string', () => {
      expect(isErrorCode('error string', ErrorCodes.SEARCH_FAILED)).toBe(false);
    });

    it('should return false for number', () => {
      expect(isErrorCode(500, ErrorCodes.SEARCH_FAILED)).toBe(false);
    });

    it('should return false for plain object', () => {
      const obj = { code: ErrorCodes.SEARCH_FAILED, message: 'Fake error' };
      
      expect(isErrorCode(obj, ErrorCodes.SEARCH_FAILED)).toBe(false);
    });

    it('should return false for object with AppError-like properties', () => {
      const fake = {
        code: ErrorCodes.INDEX_FAILED,
        message: 'Fake',
        name: 'AppError',
        timestamp: new Date().toISOString()
      };
      
      expect(isErrorCode(fake, ErrorCodes.INDEX_FAILED)).toBe(false);
    });
  });

  describe('edge cases', () => {
    it('should handle AppError with undefined code property', () => {
      const error = new AppError(undefined, 'No code');
      
      expect(isErrorCode(error, undefined)).toBe(true);
      expect(isErrorCode(error, ErrorCodes.SEARCH_FAILED)).toBe(false);
    });

    it('should handle empty string code', () => {
      const error = new AppError('', 'Empty code');
      
      expect(isErrorCode(error, '')).toBe(true);
      expect(isErrorCode(error, ErrorCodes.SEARCH_FAILED)).toBe(false);
    });

    it('should handle case-sensitive code comparison', () => {
      const error = new AppError(ErrorCodes.SEARCH_FAILED, 'Test');
      
      expect(isErrorCode(error, 'search_failed')).toBe(false);
      expect(isErrorCode(error, 'Search_Failed')).toBe(false);
    });
  });
});

// ============================================================================
// Integration Tests
// ============================================================================

describe('Error module integration', () => {
  it('should support typical error handling workflow', () => {
    // Simulate external API error
    const apiError = new Error('Connection timeout');
    
    // Wrap it with application context
    const wrapped = wrapError(apiError, ErrorCodes.SEARCH_FAILED, 'Search API unavailable');
    
    // Check error type
    expect(isErrorCode(wrapped, ErrorCodes.SEARCH_FAILED)).toBe(true);
    
    // Get user message
    expect(wrapped.toUserMessage()).toBe('[SEARCH_FAILED] Search API unavailable');
    
    // Serialize for logging
    const json = wrapped.toJSON();
    expect(json.cause.message).toBe('Connection timeout');
  });

  it('should support error re-throwing pattern', () => {
    function innerOperation() {
      throw new Error('Disk full');
    }

    function middleOperation() {
      try {
        innerOperation();
      } catch (err) {
        throw wrapError(err, ErrorCodes.CACHE_CORRUPTED, 'Cache write failed');
      }
    }

    function outerOperation() {
      try {
        middleOperation();
      } catch (err) {
        throw wrapError(err, ErrorCodes.INDEX_FAILED, 'Indexing operation failed');
      }
    }

    try {
      outerOperation();
    } catch (err) {
      // wrapError preserves AppError, so we get the middle error
      expect(isErrorCode(err, ErrorCodes.CACHE_CORRUPTED)).toBe(true);
      expect(err.message).toBe('Cache write failed');
      expect(err.cause.message).toBe('Disk full');
    }
  });

  it('should support conditional error handling', () => {
    const errors = [
      new AppError(ErrorCodes.RATE_LIMITED, 'Rate limit hit'),
      new AppError(ErrorCodes.SEARCH_FAILED, 'Search failed'),
      new AppError(ErrorCodes.FILE_NOT_FOUND, 'File not found'),
      new Error('Standard error')
    ];

    const rateLimited = errors.filter(e => isErrorCode(e, ErrorCodes.RATE_LIMITED));
    const searchFailed = errors.filter(e => isErrorCode(e, ErrorCodes.SEARCH_FAILED));
    const fileNotFound = errors.filter(e => isErrorCode(e, ErrorCodes.FILE_NOT_FOUND));

    expect(rateLimited).toHaveLength(1);
    expect(searchFailed).toHaveLength(1);
    expect(fileNotFound).toHaveLength(1);
  });

  it('should work with async/await patterns', async () => {
    async function asyncOperation() {
      throw new Error('Async failure');
    }

    async function wrappedAsyncOperation() {
      try {
        await asyncOperation();
      } catch (err) {
        throw wrapError(err, ErrorCodes.EMBEDDING_FAILED, 'Embedding generation failed');
      }
    }

    await expect(wrappedAsyncOperation()).rejects.toMatchObject({
      code: ErrorCodes.EMBEDDING_FAILED,
      message: 'Embedding generation failed'
    });
  });

  it('should work with Promise.catch patterns', async () => {
    const promise = Promise.reject(new Error('Promise rejection'))
      .catch(err => {
        throw wrapError(err, ErrorCodes.GRAMMAR_LOAD_FAILED, 'Grammar initialization failed');
      });

    await expect(promise).rejects.toBeInstanceOf(AppError);
    await expect(promise).rejects.toMatchObject({
      code: ErrorCodes.GRAMMAR_LOAD_FAILED
    });
  });
});
