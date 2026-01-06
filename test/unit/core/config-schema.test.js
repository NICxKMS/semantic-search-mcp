/**
 * Unit tests for config-schema.js
 * Tests schema definitions and DEFAULT_CONFIG object.
 */

import { describe, it, expect } from 'vitest';
import { SCHEMA, DEPRECATED_OPTIONS, DEFAULT_CONFIG } from '../../../src/core/config-schema.js';
import {
  DEFAULT_MAX_FILE_SIZE,
  DEFAULT_MAX_VECTORS,
  DEFAULT_EVICTION_RATIO,
  DEFAULT_GPU_FAILURE_THRESHOLD,
  DEFAULT_GPU_RESET_TIMEOUT_MS,
  DEFAULT_MAX_RESULTS
} from '../../../src/core/constants.js';

describe('config-schema', () => {
  // ============================================================================
  // SCHEMA Structure Validation
  // ============================================================================

  describe('SCHEMA', () => {
    it('should export SCHEMA as a non-empty object', () => {
      expect(SCHEMA).toBeDefined();
      expect(typeof SCHEMA).toBe('object');
      expect(Object.keys(SCHEMA).length).toBeGreaterThan(0);
    });

    it('should have all required top-level config keys', () => {
      const expectedKeys = [
        'searchDirectory',
        'fileExtensions',
        'excludePatterns',
        'fileProcessingBatchSize',
        'maxFileSize',
        'maxResults',
        'enableCache',
        'cacheDirectory',
        'watchFiles',
        'verbose',
        'workerThreads',
        'numThreads',
        'embeddingModel',
        'semanticWeight',
        'exactMatchBoost',
        'smartIndexing',
        'device',
        'dtype',
        'embeddingBatchSize',
        'maxTokensPerBatch',
        'maxChunksPerBatch',
        'embeddingDimension',
        'gpuFailureThreshold',
        'gpuResetTimeout',
        'maxVectors',
        'evictionRatio',
        'keepWorkersAlive',
        'useQueryCache',
        'queryCacheSize',
        'useBM25',
        'useCrossEncoder',
        'crossEncoderModel',
        'batchSize',
        'gpuId',
        'usePipeline',
        'pipelinePrefetchDepth',
      ];

      expectedKeys.forEach((key) => {
        expect(SCHEMA).toHaveProperty(key);
      });
    });

    it('should have valid schema structure for each field', () => {
      Object.entries(SCHEMA).forEach(([key, schema]) => {
        // Every field should have either 'type' or 'oneOf'
        const hasType = 'type' in schema;
        const hasOneOf = 'oneOf' in schema;
        expect(hasType || hasOneOf).toBe(true);

        // If has type, default should match (unless undefined)
        if (hasType && schema.default !== undefined && schema.default !== null) {
          if (schema.type === 'array') {
            expect(Array.isArray(schema.default)).toBe(true);
          } else if (schema.type === 'string') {
            expect(typeof schema.default).toBe('string');
          } else if (schema.type === 'number') {
            expect(typeof schema.default).toBe('number');
          } else if (schema.type === 'boolean') {
            expect(typeof schema.default).toBe('boolean');
          }
        }
      });
    });

    describe('string fields', () => {
      it('searchDirectory should have correct default and type', () => {
        expect(SCHEMA.searchDirectory.default).toBe('./');
        expect(SCHEMA.searchDirectory.type).toBe('string');
      });

      it('cacheDirectory should have correct default and type', () => {
        expect(SCHEMA.cacheDirectory.default).toBe('./.workspace-semantic-index-cache');
        expect(SCHEMA.cacheDirectory.type).toBe('string');
      });

      it('embeddingModel should have correct default and type', () => {
        expect(SCHEMA.embeddingModel.default).toBe('Xenova/all-MiniLM-L6-v2');
        expect(SCHEMA.embeddingModel.type).toBe('string');
      });

      it('device should have correct enum values', () => {
        expect(SCHEMA.device.default).toBe('auto');
        expect(SCHEMA.device.type).toBe('string');
        expect(SCHEMA.device.enum).toEqual(['auto', 'cpu', 'dml', 'cuda', 'webgpu']);
      });

      it('dtype should have correct enum values', () => {
        expect(SCHEMA.dtype.default).toBe('fp16');
        expect(SCHEMA.dtype.type).toBe('string');
        expect(SCHEMA.dtype.enum).toEqual(['fp32', 'fp16', 'q8', 'q4']);
      });
    });

    describe('number fields', () => {
      it('fileProcessingBatchSize should have correct defaults and bounds', () => {
        expect(SCHEMA.fileProcessingBatchSize.default).toBe(128);
        expect(SCHEMA.fileProcessingBatchSize.type).toBe('number');
        expect(SCHEMA.fileProcessingBatchSize.min).toBe(1);
        expect(SCHEMA.fileProcessingBatchSize.max).toBe(1000);
      });

      it('maxFileSize should have correct defaults and bounds', () => {
        expect(SCHEMA.maxFileSize.default).toBe(DEFAULT_MAX_FILE_SIZE);
        expect(SCHEMA.maxFileSize.type).toBe('number');
        expect(SCHEMA.maxFileSize.min).toBe(1024);
        expect(SCHEMA.maxFileSize.max).toBe(104857600);
      });

      it('maxResults should have correct defaults and bounds', () => {
        expect(SCHEMA.maxResults.default).toBe(DEFAULT_MAX_RESULTS);
        expect(SCHEMA.maxResults.type).toBe('number');
        expect(SCHEMA.maxResults.min).toBe(1);
        expect(SCHEMA.maxResults.max).toBe(100);
      });

      it('numThreads should have correct defaults and bounds', () => {
        expect(SCHEMA.numThreads.default).toBe(0);
        expect(SCHEMA.numThreads.type).toBe('number');
        expect(SCHEMA.numThreads.min).toBe(0);
        expect(SCHEMA.numThreads.max).toBe(256);
      });

      it('semanticWeight should have correct defaults and bounds', () => {
        expect(SCHEMA.semanticWeight.default).toBe(0.7);
        expect(SCHEMA.semanticWeight.type).toBe('number');
        expect(SCHEMA.semanticWeight.min).toBe(0);
        expect(SCHEMA.semanticWeight.max).toBe(1);
      });

      it('exactMatchBoost should have correct defaults and bounds', () => {
        expect(SCHEMA.exactMatchBoost.default).toBe(1.5);
        expect(SCHEMA.exactMatchBoost.type).toBe('number');
        expect(SCHEMA.exactMatchBoost.min).toBe(0);
        expect(SCHEMA.exactMatchBoost.max).toBe(10);
      });

      it('maxTokensPerBatch should have correct defaults and bounds', () => {
        expect(SCHEMA.maxTokensPerBatch.default).toBe(4096);
        expect(SCHEMA.maxTokensPerBatch.type).toBe('number');
        expect(SCHEMA.maxTokensPerBatch.min).toBe(256);
        expect(SCHEMA.maxTokensPerBatch.max).toBe(32768);
      });

      it('maxChunksPerBatch should have correct defaults and bounds', () => {
        expect(SCHEMA.maxChunksPerBatch.default).toBe(64);
        expect(SCHEMA.maxChunksPerBatch.type).toBe('number');
        expect(SCHEMA.maxChunksPerBatch.min).toBe(1);
        expect(SCHEMA.maxChunksPerBatch.max).toBe(256);
      });

      it('gpuFailureThreshold should have correct defaults and bounds', () => {
        expect(SCHEMA.gpuFailureThreshold.default).toBe(DEFAULT_GPU_FAILURE_THRESHOLD);
        expect(SCHEMA.gpuFailureThreshold.type).toBe('number');
        expect(SCHEMA.gpuFailureThreshold.min).toBe(1);
        expect(SCHEMA.gpuFailureThreshold.max).toBe(20);
      });

      it('gpuResetTimeout should have correct defaults and bounds', () => {
        expect(SCHEMA.gpuResetTimeout.default).toBe(DEFAULT_GPU_RESET_TIMEOUT_MS);
        expect(SCHEMA.gpuResetTimeout.type).toBe('number');
        expect(SCHEMA.gpuResetTimeout.min).toBe(1000);
        expect(SCHEMA.gpuResetTimeout.max).toBe(600000);
      });

      it('maxVectors should have correct defaults and bounds', () => {
        expect(SCHEMA.maxVectors.default).toBe(DEFAULT_MAX_VECTORS);
        expect(SCHEMA.maxVectors.type).toBe('number');
        expect(SCHEMA.maxVectors.min).toBe(1000);
        expect(SCHEMA.maxVectors.max).toBe(1000000);
      });

      it('evictionRatio should have correct defaults and bounds', () => {
        expect(SCHEMA.evictionRatio.default).toBe(DEFAULT_EVICTION_RATIO);
        expect(SCHEMA.evictionRatio.type).toBe('number');
        expect(SCHEMA.evictionRatio.min).toBe(0.01);
        expect(SCHEMA.evictionRatio.max).toBe(0.5);
      });

      it('pipelinePrefetchDepth should have correct defaults and bounds', () => {
        expect(SCHEMA.pipelinePrefetchDepth.default).toBe(3);
        expect(SCHEMA.pipelinePrefetchDepth.type).toBe('number');
        expect(SCHEMA.pipelinePrefetchDepth.min).toBe(1);
        expect(SCHEMA.pipelinePrefetchDepth.max).toBe(8);
      });
    });

    describe('boolean fields', () => {
      it('enableCache should default to true', () => {
        expect(SCHEMA.enableCache.default).toBe(true);
        expect(SCHEMA.enableCache.type).toBe('boolean');
      });

      it('watchFiles should default to true', () => {
        expect(SCHEMA.watchFiles.default).toBe(true);
        expect(SCHEMA.watchFiles.type).toBe('boolean');
      });

      it('verbose should default to false', () => {
        expect(SCHEMA.verbose.default).toBe(false);
        expect(SCHEMA.verbose.type).toBe('boolean');
      });

      it('smartIndexing should default to true', () => {
        expect(SCHEMA.smartIndexing.default).toBe(true);
        expect(SCHEMA.smartIndexing.type).toBe('boolean');
      });

      it('keepWorkersAlive should default to true', () => {
        expect(SCHEMA.keepWorkersAlive.default).toBe(true);
        expect(SCHEMA.keepWorkersAlive.type).toBe('boolean');
      });

      it('usePipeline should default to true', () => {
        expect(SCHEMA.usePipeline.default).toBe(true);
        expect(SCHEMA.usePipeline.type).toBe('boolean');
      });
    });

    describe('array fields', () => {
      it('fileExtensions should have correct default array', () => {
        expect(SCHEMA.fileExtensions.type).toBe('array');
        expect(Array.isArray(SCHEMA.fileExtensions.default)).toBe(true);
        expect(SCHEMA.fileExtensions.default.length).toBeGreaterThan(0);
        // Check some common extensions are included
        expect(SCHEMA.fileExtensions.default).toContain('js');
        expect(SCHEMA.fileExtensions.default).toContain('ts');
        expect(SCHEMA.fileExtensions.default).toContain('py');
        expect(SCHEMA.fileExtensions.default).toContain('java');
        expect(SCHEMA.fileExtensions.default).toContain('md');
        expect(SCHEMA.fileExtensions.default).toContain('json');
      });

      it('excludePatterns should have correct default array', () => {
        expect(SCHEMA.excludePatterns.type).toBe('array');
        expect(Array.isArray(SCHEMA.excludePatterns.default)).toBe(true);
        expect(SCHEMA.excludePatterns.default.length).toBeGreaterThan(0);
        // Check critical excludes are present
        expect(SCHEMA.excludePatterns.default).toContain('node_modules/');
        expect(SCHEMA.excludePatterns.default).toContain('.git/');
        expect(SCHEMA.excludePatterns.default).toContain('dist/');
        expect(SCHEMA.excludePatterns.default).toContain('.env');
      });
    });

    describe('oneOf fields', () => {
      it('workerThreads should support auto or number', () => {
        expect(SCHEMA.workerThreads.default).toBe(1);
        expect(SCHEMA.workerThreads.oneOf).toBeDefined();
        expect(SCHEMA.workerThreads.oneOf).toContain('auto');
        expect(SCHEMA.workerThreads.oneOf[1]).toMatchObject({
          type: 'number',
          min: 1,
          max: 64,
        });
      });

      it('embeddingDimension should support null or number', () => {
        expect(SCHEMA.embeddingDimension.default).toBeNull();
        expect(SCHEMA.embeddingDimension.oneOf).toBeDefined();
        expect(SCHEMA.embeddingDimension.oneOf).toContain(null);
        expect(SCHEMA.embeddingDimension.oneOf[1]).toMatchObject({
          type: 'number',
          min: 64,
          max: 4096,
        });
      });
    });

    describe('optional fields', () => {
      it('useQueryCache should have undefined default', () => {
        expect(SCHEMA.useQueryCache.default).toBeUndefined();
        expect(SCHEMA.useQueryCache.type).toBe('boolean');
      });

      it('queryCacheSize should have undefined default', () => {
        expect(SCHEMA.queryCacheSize.default).toBeUndefined();
        expect(SCHEMA.queryCacheSize.type).toBe('number');
        expect(SCHEMA.queryCacheSize.min).toBe(100);
        expect(SCHEMA.queryCacheSize.max).toBe(10000);
      });

      it('useBM25 should have undefined default', () => {
        expect(SCHEMA.useBM25.default).toBeUndefined();
        expect(SCHEMA.useBM25.type).toBe('boolean');
      });

      it('useCrossEncoder should have undefined default', () => {
        expect(SCHEMA.useCrossEncoder.default).toBeUndefined();
        expect(SCHEMA.useCrossEncoder.type).toBe('boolean');
      });

      it('crossEncoderModel should have undefined default', () => {
        expect(SCHEMA.crossEncoderModel.default).toBeUndefined();
        expect(SCHEMA.crossEncoderModel.type).toBe('string');
      });

      it('gpuId should have undefined default', () => {
        expect(SCHEMA.gpuId.default).toBeUndefined();
        expect(SCHEMA.gpuId.type).toBe('number');
        expect(SCHEMA.gpuId.min).toBe(0);
        expect(SCHEMA.gpuId.max).toBe(16);
      });
    });

    describe('deprecated fields', () => {
      it('embeddingBatchSize should be marked deprecated', () => {
        expect(SCHEMA.embeddingBatchSize.default).toBe(32);
        expect(SCHEMA.embeddingBatchSize.type).toBe('number');
        expect(SCHEMA.embeddingBatchSize.deprecated).toBeDefined();
        expect(SCHEMA.embeddingBatchSize.deprecated).toContain('maxTokensPerBatch');
      });

      it('batchSize should be marked deprecated', () => {
        expect(SCHEMA.batchSize.default).toBeUndefined();
        expect(SCHEMA.batchSize.type).toBe('number');
        expect(SCHEMA.batchSize.deprecated).toBeDefined();
        expect(SCHEMA.batchSize.deprecated).toContain('fileProcessingBatchSize');
      });
    });
  });

  // ============================================================================
  // DEPRECATED_OPTIONS
  // ============================================================================

  describe('DEPRECATED_OPTIONS', () => {
    it('should export DEPRECATED_OPTIONS as an object', () => {
      expect(DEPRECATED_OPTIONS).toBeDefined();
      expect(typeof DEPRECATED_OPTIONS).toBe('object');
    });

    it('should have deprecation message for chunkSize', () => {
      expect(DEPRECATED_OPTIONS.chunkSize).toBeDefined();
      expect(DEPRECATED_OPTIONS.chunkSize).toContain('chunkSize');
      expect(DEPRECATED_OPTIONS.chunkSize).toContain('removed');
    });

    it('should have deprecation message for chunkOverlap', () => {
      expect(DEPRECATED_OPTIONS.chunkOverlap).toBeDefined();
      expect(DEPRECATED_OPTIONS.chunkOverlap).toContain('chunkOverlap');
      expect(DEPRECATED_OPTIONS.chunkOverlap).toContain('removed');
    });

    it('should have deprecation message for embeddingBatchSize', () => {
      expect(DEPRECATED_OPTIONS.embeddingBatchSize).toBeDefined();
      expect(DEPRECATED_OPTIONS.embeddingBatchSize).toContain('embeddingBatchSize');
      expect(DEPRECATED_OPTIONS.embeddingBatchSize).toContain('maxTokensPerBatch');
    });

    it('should have deprecation message for batchSize', () => {
      expect(DEPRECATED_OPTIONS.batchSize).toBeDefined();
      expect(DEPRECATED_OPTIONS.batchSize).toContain('batchSize');
      expect(DEPRECATED_OPTIONS.batchSize).toContain('fileProcessingBatchSize');
    });

    it('should have all deprecated options mentioning v2.0.0', () => {
      Object.values(DEPRECATED_OPTIONS).forEach((message) => {
        expect(message).toContain('v2.0.0');
      });
    });
  });

  // ============================================================================
  // DEFAULT_CONFIG
  // ============================================================================

  describe('DEFAULT_CONFIG', () => {
    it('should export DEFAULT_CONFIG as an object', () => {
      expect(DEFAULT_CONFIG).toBeDefined();
      expect(typeof DEFAULT_CONFIG).toBe('object');
    });

    it('should contain only fields with defined defaults from SCHEMA', () => {
      Object.entries(DEFAULT_CONFIG).forEach(([key, value]) => {
        expect(SCHEMA).toHaveProperty(key);
        expect(SCHEMA[key].default).toBe(value);
      });
    });

    it('should exclude fields with undefined defaults', () => {
      // These fields have undefined defaults and should NOT be in DEFAULT_CONFIG
      const undefinedDefaultKeys = Object.entries(SCHEMA)
        .filter(([, schema]) => schema.default === undefined)
        .map(([key]) => key);

      undefinedDefaultKeys.forEach((key) => {
        expect(DEFAULT_CONFIG).not.toHaveProperty(key);
      });
    });

    it('should include fields with null defaults', () => {
      // embeddingDimension has null default, which should be included
      expect(DEFAULT_CONFIG).toHaveProperty('embeddingDimension');
      expect(DEFAULT_CONFIG.embeddingDimension).toBeNull();
    });

    it('should have correct values for key defaults', () => {
      expect(DEFAULT_CONFIG.searchDirectory).toBe('./');
      expect(DEFAULT_CONFIG.enableCache).toBe(true);
      expect(DEFAULT_CONFIG.watchFiles).toBe(true);
      expect(DEFAULT_CONFIG.verbose).toBe(false);
      expect(DEFAULT_CONFIG.maxResults).toBe(DEFAULT_MAX_RESULTS);
      expect(DEFAULT_CONFIG.maxFileSize).toBe(DEFAULT_MAX_FILE_SIZE);
      expect(DEFAULT_CONFIG.maxVectors).toBe(DEFAULT_MAX_VECTORS);
      expect(DEFAULT_CONFIG.evictionRatio).toBe(DEFAULT_EVICTION_RATIO);
      expect(DEFAULT_CONFIG.gpuFailureThreshold).toBe(DEFAULT_GPU_FAILURE_THRESHOLD);
      expect(DEFAULT_CONFIG.gpuResetTimeout).toBe(DEFAULT_GPU_RESET_TIMEOUT_MS);
    });

    it('should have array defaults properly copied', () => {
      expect(Array.isArray(DEFAULT_CONFIG.fileExtensions)).toBe(true);
      expect(Array.isArray(DEFAULT_CONFIG.excludePatterns)).toBe(true);
      // Verify the arrays are the same reference from schema
      expect(DEFAULT_CONFIG.fileExtensions).toBe(SCHEMA.fileExtensions.default);
      expect(DEFAULT_CONFIG.excludePatterns).toBe(SCHEMA.excludePatterns.default);
    });

    it('should have all expected default config keys', () => {
      const expectedDefaultKeys = [
        'searchDirectory',
        'fileExtensions',
        'excludePatterns',
        'fileProcessingBatchSize',
        'maxFileSize',
        'maxResults',
        'enableCache',
        'cacheDirectory',
        'watchFiles',
        'verbose',
        'workerThreads',
        'numThreads',
        'embeddingModel',
        'semanticWeight',
        'exactMatchBoost',
        'smartIndexing',
        'device',
        'dtype',
        'embeddingBatchSize',
        'maxTokensPerBatch',
        'maxChunksPerBatch',
        'embeddingDimension',
        'gpuFailureThreshold',
        'gpuResetTimeout',
        'maxVectors',
        'evictionRatio',
        'keepWorkersAlive',
        'usePipeline',
        'pipelinePrefetchDepth',
      ];

      expectedDefaultKeys.forEach((key) => {
        expect(DEFAULT_CONFIG).toHaveProperty(key);
      });
    });

    it('should NOT include optional config keys with undefined defaults', () => {
      const optionalKeys = [
        'useQueryCache',
        'queryCacheSize',
        'useBM25',
        'useCrossEncoder',
        'crossEncoderModel',
        'batchSize',
        'gpuId',
      ];

      optionalKeys.forEach((key) => {
        expect(DEFAULT_CONFIG).not.toHaveProperty(key);
      });
    });
  });

  // ============================================================================
  // Schema Value Sanity Checks
  // ============================================================================

  describe('schema value sanity', () => {
    it('should have min <= max for all bounded number fields', () => {
      Object.entries(SCHEMA).forEach(([key, schema]) => {
        if (schema.type === 'number' && schema.min !== undefined && schema.max !== undefined) {
          expect(schema.min).toBeLessThanOrEqual(schema.max);
        }
      });
    });

    it('should have defaults within bounds for all bounded number fields', () => {
      Object.entries(SCHEMA).forEach(([key, schema]) => {
        if (
          schema.type === 'number' &&
          schema.default !== undefined &&
          schema.min !== undefined &&
          schema.max !== undefined
        ) {
          expect(schema.default).toBeGreaterThanOrEqual(schema.min);
          expect(schema.default).toBeLessThanOrEqual(schema.max);
        }
      });
    });

    it('should have default device value in enum', () => {
      expect(SCHEMA.device.enum).toContain(SCHEMA.device.default);
    });

    it('should have default dtype value in enum', () => {
      expect(SCHEMA.dtype.enum).toContain(SCHEMA.dtype.default);
    });

    it('should have reasonable fileExtensions count', () => {
      // Should have multiple common extensions
      expect(SCHEMA.fileExtensions.default.length).toBeGreaterThan(30);
      expect(SCHEMA.fileExtensions.default.length).toBeLessThan(100);
    });

    it('should have reasonable excludePatterns count', () => {
      // Should have key exclusions but not too many
      expect(SCHEMA.excludePatterns.default.length).toBeGreaterThan(5);
      expect(SCHEMA.excludePatterns.default.length).toBeLessThan(30);
    });
  });
});
