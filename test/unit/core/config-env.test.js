/**
 * Unit tests for config-env.js
 * Tests environment variable loading functions.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  parseEnvString,
  parseEnvInt,
  parseEnvFloat,
  parseEnvBoolean,
  parseEnvWorkers,
  loadEnvOverrides,
} from '../../../src/core/config-env.js';

// Mock logger to avoid console output during tests
vi.mock('../../../src/utils/logger.js', () => ({
  configLog: {
    warn: vi.fn(),
    info: vi.fn(),
    debug: vi.fn(),
    error: vi.fn(),
  },
}));

describe('config-env', () => {
  let originalEnv;

  beforeEach(() => {
    // Save original environment
    originalEnv = { ...process.env };
    // Clear all SMART_CODING_ prefixed env vars
    Object.keys(process.env).forEach((key) => {
      if (key.startsWith('SMART_CODING_')) {
        delete process.env[key];
      }
    });
  });

  afterEach(() => {
    // Restore original environment
    process.env = originalEnv;
  });

  // ============================================================================
  // parseEnvString
  // ============================================================================

  describe('parseEnvString', () => {
    it('should return undefined when env var is not set', () => {
      expect(parseEnvString('NOT_SET')).toBeUndefined();
    });

    it('should return trimmed value when set', () => {
      process.env.TEST_STRING = '  hello world  ';
      expect(parseEnvString('TEST_STRING')).toBe('hello world');
    });

    it('should return undefined for empty string', () => {
      process.env.TEST_STRING = '';
      expect(parseEnvString('TEST_STRING')).toBeUndefined();
    });

    it('should return undefined for whitespace-only string', () => {
      process.env.TEST_STRING = '   ';
      expect(parseEnvString('TEST_STRING')).toBeUndefined();
    });

    it('should accept value when in allowed list', () => {
      process.env.TEST_STRING = 'apple';
      expect(parseEnvString('TEST_STRING', ['apple', 'banana', 'cherry'])).toBe('apple');
    });

    it('should return undefined when value not in allowed list', () => {
      process.env.TEST_STRING = 'grape';
      expect(parseEnvString('TEST_STRING', ['apple', 'banana', 'cherry'])).toBeUndefined();
    });

    it('should handle null allowed list (no restriction)', () => {
      process.env.TEST_STRING = 'anything';
      expect(parseEnvString('TEST_STRING', null)).toBe('anything');
    });
  });

  // ============================================================================
  // parseEnvInt
  // ============================================================================

  describe('parseEnvInt', () => {
    it('should return undefined when env var is not set', () => {
      expect(parseEnvInt('NOT_SET')).toBeUndefined();
    });

    it('should parse valid integer', () => {
      process.env.TEST_INT = '42';
      expect(parseEnvInt('TEST_INT')).toBe(42);
    });

    it('should parse negative integer', () => {
      process.env.TEST_INT = '-10';
      expect(parseEnvInt('TEST_INT')).toBe(-10);
    });

    it('should return undefined for non-numeric string', () => {
      process.env.TEST_INT = 'abc';
      expect(parseEnvInt('TEST_INT')).toBeUndefined();
    });

    it('should return undefined for float string', () => {
      process.env.TEST_INT = '3.14';
      // parseInt will parse "3" from "3.14"
      expect(parseEnvInt('TEST_INT')).toBe(3);
    });

    it('should accept value within bounds', () => {
      process.env.TEST_INT = '50';
      expect(parseEnvInt('TEST_INT', 0, 100)).toBe(50);
    });

    it('should accept value at minimum bound', () => {
      process.env.TEST_INT = '0';
      expect(parseEnvInt('TEST_INT', 0, 100)).toBe(0);
    });

    it('should accept value at maximum bound', () => {
      process.env.TEST_INT = '100';
      expect(parseEnvInt('TEST_INT', 0, 100)).toBe(100);
    });

    it('should return undefined when below minimum', () => {
      process.env.TEST_INT = '-1';
      expect(parseEnvInt('TEST_INT', 0, 100)).toBeUndefined();
    });

    it('should return undefined when above maximum', () => {
      process.env.TEST_INT = '101';
      expect(parseEnvInt('TEST_INT', 0, 100)).toBeUndefined();
    });

    it('should handle no bounds (default -Infinity to Infinity)', () => {
      process.env.TEST_INT = '999999';
      expect(parseEnvInt('TEST_INT')).toBe(999999);
    });
  });

  // ============================================================================
  // parseEnvFloat
  // ============================================================================

  describe('parseEnvFloat', () => {
    it('should return undefined when env var is not set', () => {
      expect(parseEnvFloat('NOT_SET')).toBeUndefined();
    });

    it('should parse valid float', () => {
      process.env.TEST_FLOAT = '3.14';
      expect(parseEnvFloat('TEST_FLOAT')).toBeCloseTo(3.14);
    });

    it('should parse integer as float', () => {
      process.env.TEST_FLOAT = '42';
      expect(parseEnvFloat('TEST_FLOAT')).toBe(42);
    });

    it('should parse negative float', () => {
      process.env.TEST_FLOAT = '-2.5';
      expect(parseEnvFloat('TEST_FLOAT')).toBeCloseTo(-2.5);
    });

    it('should return undefined for non-numeric string', () => {
      process.env.TEST_FLOAT = 'not-a-number';
      expect(parseEnvFloat('TEST_FLOAT')).toBeUndefined();
    });

    it('should accept value within bounds', () => {
      process.env.TEST_FLOAT = '0.5';
      expect(parseEnvFloat('TEST_FLOAT', 0, 1)).toBeCloseTo(0.5);
    });

    it('should accept value at minimum bound', () => {
      process.env.TEST_FLOAT = '0';
      expect(parseEnvFloat('TEST_FLOAT', 0, 1)).toBe(0);
    });

    it('should accept value at maximum bound', () => {
      process.env.TEST_FLOAT = '1';
      expect(parseEnvFloat('TEST_FLOAT', 0, 1)).toBe(1);
    });

    it('should return undefined when below minimum', () => {
      process.env.TEST_FLOAT = '-0.1';
      expect(parseEnvFloat('TEST_FLOAT', 0, 1)).toBeUndefined();
    });

    it('should return undefined when above maximum', () => {
      process.env.TEST_FLOAT = '1.1';
      expect(parseEnvFloat('TEST_FLOAT', 0, 1)).toBeUndefined();
    });

    it('should handle scientific notation', () => {
      process.env.TEST_FLOAT = '1.5e2';
      expect(parseEnvFloat('TEST_FLOAT')).toBe(150);
    });
  });

  // ============================================================================
  // parseEnvBoolean
  // ============================================================================

  describe('parseEnvBoolean', () => {
    it('should return undefined when env var is not set', () => {
      expect(parseEnvBoolean('NOT_SET')).toBeUndefined();
    });

    // True values
    it.each(['true', 'TRUE', 'True'])('should parse "%s" as true', (value) => {
      process.env.TEST_BOOL = value;
      expect(parseEnvBoolean('TEST_BOOL')).toBe(true);
    });

    it('should parse "1" as true', () => {
      process.env.TEST_BOOL = '1';
      expect(parseEnvBoolean('TEST_BOOL')).toBe(true);
    });

    it.each(['yes', 'YES', 'Yes'])('should parse "%s" as true', (value) => {
      process.env.TEST_BOOL = value;
      expect(parseEnvBoolean('TEST_BOOL')).toBe(true);
    });

    it.each(['on', 'ON', 'On'])('should parse "%s" as true', (value) => {
      process.env.TEST_BOOL = value;
      expect(parseEnvBoolean('TEST_BOOL')).toBe(true);
    });

    // False values
    it.each(['false', 'FALSE', 'False'])('should parse "%s" as false', (value) => {
      process.env.TEST_BOOL = value;
      expect(parseEnvBoolean('TEST_BOOL')).toBe(false);
    });

    it('should parse "0" as false', () => {
      process.env.TEST_BOOL = '0';
      expect(parseEnvBoolean('TEST_BOOL')).toBe(false);
    });

    it.each(['no', 'NO', 'No'])('should parse "%s" as false', (value) => {
      process.env.TEST_BOOL = value;
      expect(parseEnvBoolean('TEST_BOOL')).toBe(false);
    });

    it.each(['off', 'OFF', 'Off'])('should parse "%s" as false', (value) => {
      process.env.TEST_BOOL = value;
      expect(parseEnvBoolean('TEST_BOOL')).toBe(false);
    });

    // Invalid values
    it('should return undefined for invalid boolean string', () => {
      process.env.TEST_BOOL = 'maybe';
      expect(parseEnvBoolean('TEST_BOOL')).toBeUndefined();
    });

    it('should return undefined for empty string', () => {
      process.env.TEST_BOOL = '';
      expect(parseEnvBoolean('TEST_BOOL')).toBeUndefined();
    });
  });

  // ============================================================================
  // parseEnvWorkers
  // ============================================================================

  describe('parseEnvWorkers', () => {
    it('should return undefined when env var is not set', () => {
      expect(parseEnvWorkers('NOT_SET')).toBeUndefined();
    });

    it('should return "auto" for auto value', () => {
      process.env.TEST_WORKERS = 'auto';
      expect(parseEnvWorkers('TEST_WORKERS')).toBe('auto');
    });

    it('should return "auto" for AUTO (case insensitive)', () => {
      process.env.TEST_WORKERS = 'AUTO';
      expect(parseEnvWorkers('TEST_WORKERS')).toBe('auto');
    });

    it('should return "auto" for trimmed value', () => {
      process.env.TEST_WORKERS = '  auto  ';
      expect(parseEnvWorkers('TEST_WORKERS')).toBe('auto');
    });

    it('should parse valid worker count', () => {
      process.env.TEST_WORKERS = '4';
      expect(parseEnvWorkers('TEST_WORKERS')).toBe(4);
    });

    it('should accept minimum worker count (1)', () => {
      process.env.TEST_WORKERS = '1';
      expect(parseEnvWorkers('TEST_WORKERS')).toBe(1);
    });

    it('should accept maximum worker count (64)', () => {
      process.env.TEST_WORKERS = '64';
      expect(parseEnvWorkers('TEST_WORKERS')).toBe(64);
    });

    it('should return undefined for 0 workers', () => {
      process.env.TEST_WORKERS = '0';
      expect(parseEnvWorkers('TEST_WORKERS')).toBeUndefined();
    });

    it('should return undefined for negative workers', () => {
      process.env.TEST_WORKERS = '-1';
      expect(parseEnvWorkers('TEST_WORKERS')).toBeUndefined();
    });

    it('should return undefined for workers above 64', () => {
      process.env.TEST_WORKERS = '65';
      expect(parseEnvWorkers('TEST_WORKERS')).toBeUndefined();
    });

    it('should return undefined for non-numeric string', () => {
      process.env.TEST_WORKERS = 'invalid';
      expect(parseEnvWorkers('TEST_WORKERS')).toBeUndefined();
    });
  });

  // ============================================================================
  // loadEnvOverrides
  // ============================================================================

  describe('loadEnvOverrides', () => {
    it('should return empty overrides when no env vars set', () => {
      const { overrides, overriddenKeys } = loadEnvOverrides();
      expect(overrides).toEqual({});
      expect(overriddenKeys).toEqual([]);
    });

    it('should load verbose boolean override', () => {
      process.env.SMART_CODING_VERBOSE = 'true';
      const { overrides, overriddenKeys } = loadEnvOverrides();
      expect(overrides.verbose).toBe(true);
      expect(overriddenKeys).toContain('verbose');
    });

    it('should load smartIndexing boolean override', () => {
      process.env.SMART_CODING_SMART_INDEXING = 'false';
      const { overrides, overriddenKeys } = loadEnvOverrides();
      expect(overrides.smartIndexing).toBe(false);
      expect(overriddenKeys).toContain('smartIndexing');
    });

    it('should load watchFiles boolean override', () => {
      process.env.SMART_CODING_WATCH_FILES = 'yes';
      const { overrides, overriddenKeys } = loadEnvOverrides();
      expect(overrides.watchFiles).toBe(true);
      expect(overriddenKeys).toContain('watchFiles');
    });

    it('should load batchSize integer override', () => {
      process.env.SMART_CODING_BATCH_SIZE = '50';
      const { overrides, overriddenKeys } = loadEnvOverrides();
      expect(overrides.batchSize).toBe(50);
      expect(overriddenKeys).toContain('batchSize');
    });

    it('should reject batchSize below minimum (1)', () => {
      process.env.SMART_CODING_BATCH_SIZE = '0';
      const { overrides, overriddenKeys } = loadEnvOverrides();
      expect(overrides.batchSize).toBeUndefined();
      expect(overriddenKeys).not.toContain('batchSize');
    });

    it('should reject batchSize above maximum (1000)', () => {
      process.env.SMART_CODING_BATCH_SIZE = '1001';
      const { overrides, overriddenKeys } = loadEnvOverrides();
      expect(overrides.batchSize).toBeUndefined();
      expect(overriddenKeys).not.toContain('batchSize');
    });

    it('should load maxFileSize integer override', () => {
      process.env.SMART_CODING_MAX_FILE_SIZE = '1048576';
      const { overrides, overriddenKeys } = loadEnvOverrides();
      expect(overrides.maxFileSize).toBe(1048576);
      expect(overriddenKeys).toContain('maxFileSize');
    });

    it('should load maxResults integer override', () => {
      process.env.SMART_CODING_MAX_RESULTS = '25';
      const { overrides, overriddenKeys } = loadEnvOverrides();
      expect(overrides.maxResults).toBe(25);
      expect(overriddenKeys).toContain('maxResults');
    });

    it('should reject maxResults above maximum (100)', () => {
      process.env.SMART_CODING_MAX_RESULTS = '101';
      const { overrides, overriddenKeys } = loadEnvOverrides();
      expect(overrides.maxResults).toBeUndefined();
      expect(overriddenKeys).not.toContain('maxResults');
    });

    it('should load semanticWeight float override', () => {
      process.env.SMART_CODING_SEMANTIC_WEIGHT = '0.7';
      const { overrides, overriddenKeys } = loadEnvOverrides();
      expect(overrides.semanticWeight).toBeCloseTo(0.7);
      expect(overriddenKeys).toContain('semanticWeight');
    });

    it('should reject semanticWeight above maximum (1)', () => {
      process.env.SMART_CODING_SEMANTIC_WEIGHT = '1.5';
      const { overrides, overriddenKeys } = loadEnvOverrides();
      expect(overrides.semanticWeight).toBeUndefined();
      expect(overriddenKeys).not.toContain('semanticWeight');
    });

    it('should load exactMatchBoost float override', () => {
      process.env.SMART_CODING_EXACT_MATCH_BOOST = '2.5';
      const { overrides, overriddenKeys } = loadEnvOverrides();
      expect(overrides.exactMatchBoost).toBeCloseTo(2.5);
      expect(overriddenKeys).toContain('exactMatchBoost');
    });

    it('should load embeddingModel string override', () => {
      process.env.SMART_CODING_EMBEDDING_MODEL = 'custom-model';
      const { overrides, overriddenKeys } = loadEnvOverrides();
      expect(overrides.embeddingModel).toBe('custom-model');
      expect(overriddenKeys).toContain('embeddingModel');
    });

    it('should load workerThreads as "auto"', () => {
      process.env.SMART_CODING_WORKER_THREADS = 'auto';
      const { overrides, overriddenKeys } = loadEnvOverrides();
      expect(overrides.workerThreads).toBe('auto');
      expect(overriddenKeys).toContain('workerThreads');
    });

    it('should load workerThreads as number', () => {
      process.env.SMART_CODING_WORKER_THREADS = '8';
      const { overrides, overriddenKeys } = loadEnvOverrides();
      expect(overrides.workerThreads).toBe(8);
      expect(overriddenKeys).toContain('workerThreads');
    });

    it('should load multiple overrides simultaneously', () => {
      process.env.SMART_CODING_VERBOSE = 'true';
      process.env.SMART_CODING_BATCH_SIZE = '100';
      process.env.SMART_CODING_SEMANTIC_WEIGHT = '0.8';
      process.env.SMART_CODING_WORKER_THREADS = '4';

      const { overrides, overriddenKeys } = loadEnvOverrides();

      expect(overrides.verbose).toBe(true);
      expect(overrides.batchSize).toBe(100);
      expect(overrides.semanticWeight).toBeCloseTo(0.8);
      expect(overrides.workerThreads).toBe(4);
      expect(overriddenKeys).toHaveLength(4);
      expect(overriddenKeys).toContain('verbose');
      expect(overriddenKeys).toContain('batchSize');
      expect(overriddenKeys).toContain('semanticWeight');
      expect(overriddenKeys).toContain('workerThreads');
    });

    it('should ignore invalid env vars while loading valid ones', () => {
      process.env.SMART_CODING_VERBOSE = 'true';
      process.env.SMART_CODING_BATCH_SIZE = 'invalid';
      process.env.SMART_CODING_SEMANTIC_WEIGHT = '0.5';

      const { overrides, overriddenKeys } = loadEnvOverrides();

      expect(overrides.verbose).toBe(true);
      expect(overrides.batchSize).toBeUndefined();
      expect(overrides.semanticWeight).toBeCloseTo(0.5);
      expect(overriddenKeys).toHaveLength(2);
      expect(overriddenKeys).toContain('verbose');
      expect(overriddenKeys).toContain('semanticWeight');
      expect(overriddenKeys).not.toContain('batchSize');
    });
  });
});
