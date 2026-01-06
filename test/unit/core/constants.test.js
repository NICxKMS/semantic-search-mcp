/**
 * Unit tests for core/constants.js
 * 
 * Tests that all exported constants have the expected values and types.
 */

import { describe, it, expect } from 'vitest';
import {
  // Query Limits
  MAX_QUERY_LENGTH,
  MAX_SYMBOL_QUERY_LENGTH,
  
  // Cache Sizes
  QUERY_CACHE_MAX_SIZE_BYTES,
  QUERY_CACHE_DEFAULT_SIZE,
  
  // Search Parameters
  SYMBOL_MATCH_BOOST,
  DEFAULT_SEMANTIC_CANDIDATES,
  DEFAULT_MAX_RESULTS,
  
  // VectorStore Limits
  DEFAULT_MAX_VECTORS,
  DEFAULT_EVICTION_RATIO,
  
  // Worker Settings
  WORKER_BATCH_TIMEOUT_MS,
  WORKER_INIT_TIMEOUT_MS,
  
  // AST Limits
  MAX_AST_DEPTH,
  MAX_AST_TOTAL_NODES,
  
  // File Limits
  DEFAULT_MAX_FILE_SIZE,
  DEFAULT_CHUNK_SIZE,
  DEFAULT_CHUNK_OVERLAP,
  
  // Circuit Breaker
  DEFAULT_GPU_FAILURE_THRESHOLD,
  DEFAULT_GPU_RESET_TIMEOUT_MS,
  
  // BM25 Parameters
  BM25_K1,
  BM25_B,
  
  // Content Length Limits
  MAX_CHUNK_CONTENT_LENGTH,
  MAX_SYMBOL_CONTENT_LENGTH,
  MAX_CROSS_ENCODER_INPUT_LENGTH,
  MAX_PREPROCESSED_QUERY_LENGTH,
  MAX_SYMBOL_QUERY_LENGTH_SEARCH,
  
  // Processing Limits
  DEFAULT_TARGET_TOKENS,
  HASH_BATCH_SIZE,
  MAX_PARENT_ITERATIONS,
  MAX_SYMBOLS_PER_CHUNK,
  MAX_SYMBOLS_PER_FILE,
  MAX_TOTAL_SYMBOLS,
  
  // Chunking Parameters
  CHUNKING_SPLIT_THRESHOLD,
  CHUNKING_HEADER_LINES,
  CHUNKING_MAX_IMPORTS,
  
  // Cross-Encoder Parameters
  CROSS_ENCODER_BATCH_SIZE,
  CROSS_ENCODER_ORIGINAL_WEIGHT,
  CROSS_ENCODER_CE_WEIGHT,
  
  // Streaming Thresholds
  STREAMING_THRESHOLD,
  STREAMING_CHUNK_SIZE,
  STREAMING_YIELD_INTERVAL,
} from '../../../src/core/constants.js';

describe('core/constants', () => {
  describe('Query Limits', () => {
    it('should define MAX_QUERY_LENGTH as 10000', () => {
      expect(MAX_QUERY_LENGTH).toBe(10000);
      expect(typeof MAX_QUERY_LENGTH).toBe('number');
    });

    it('should define MAX_SYMBOL_QUERY_LENGTH as 500', () => {
      expect(MAX_SYMBOL_QUERY_LENGTH).toBe(500);
      expect(typeof MAX_SYMBOL_QUERY_LENGTH).toBe('number');
    });
  });

  describe('Cache Sizes', () => {
    it('should define QUERY_CACHE_MAX_SIZE_BYTES as 5MB', () => {
      expect(QUERY_CACHE_MAX_SIZE_BYTES).toBe(5 * 1024 * 1024);
      expect(typeof QUERY_CACHE_MAX_SIZE_BYTES).toBe('number');
    });

    it('should define QUERY_CACHE_DEFAULT_SIZE as 1000', () => {
      expect(QUERY_CACHE_DEFAULT_SIZE).toBe(1000);
      expect(typeof QUERY_CACHE_DEFAULT_SIZE).toBe('number');
    });
  });

  describe('Search Parameters', () => {
    it('should define SYMBOL_MATCH_BOOST as 0.02', () => {
      expect(SYMBOL_MATCH_BOOST).toBe(0.02);
      expect(typeof SYMBOL_MATCH_BOOST).toBe('number');
    });

    it('should define DEFAULT_SEMANTIC_CANDIDATES as 100', () => {
      expect(DEFAULT_SEMANTIC_CANDIDATES).toBe(100);
      expect(typeof DEFAULT_SEMANTIC_CANDIDATES).toBe('number');
    });

    it('should define DEFAULT_MAX_RESULTS as 10', () => {
      expect(DEFAULT_MAX_RESULTS).toBe(10);
      expect(typeof DEFAULT_MAX_RESULTS).toBe('number');
    });
  });

  describe('VectorStore Limits', () => {
    it('should define DEFAULT_MAX_VECTORS as 100000', () => {
      expect(DEFAULT_MAX_VECTORS).toBe(100000);
      expect(typeof DEFAULT_MAX_VECTORS).toBe('number');
    });

    it('should define DEFAULT_EVICTION_RATIO as 0.1 (10%)', () => {
      expect(DEFAULT_EVICTION_RATIO).toBe(0.1);
      expect(typeof DEFAULT_EVICTION_RATIO).toBe('number');
    });
  });

  describe('Worker Settings', () => {
    it('should define WORKER_BATCH_TIMEOUT_MS as 5 minutes', () => {
      expect(WORKER_BATCH_TIMEOUT_MS).toBe(300000);
      expect(typeof WORKER_BATCH_TIMEOUT_MS).toBe('number');
    });

    it('should define WORKER_INIT_TIMEOUT_MS as 2 minutes', () => {
      expect(WORKER_INIT_TIMEOUT_MS).toBe(120000);
      expect(typeof WORKER_INIT_TIMEOUT_MS).toBe('number');
    });
  });

  describe('AST Limits', () => {
    it('should define MAX_AST_DEPTH as 500', () => {
      expect(MAX_AST_DEPTH).toBe(500);
      expect(typeof MAX_AST_DEPTH).toBe('number');
    });

    it('should define MAX_AST_TOTAL_NODES as 100000', () => {
      expect(MAX_AST_TOTAL_NODES).toBe(100000);
      expect(typeof MAX_AST_TOTAL_NODES).toBe('number');
    });
  });

  describe('File Limits', () => {
    it('should define DEFAULT_MAX_FILE_SIZE as 1MB', () => {
      expect(DEFAULT_MAX_FILE_SIZE).toBe(1024 * 1024);
      expect(typeof DEFAULT_MAX_FILE_SIZE).toBe('number');
    });

    it('should define DEFAULT_CHUNK_SIZE as 1500', () => {
      expect(DEFAULT_CHUNK_SIZE).toBe(1500);
      expect(typeof DEFAULT_CHUNK_SIZE).toBe('number');
    });

    it('should define DEFAULT_CHUNK_OVERLAP as 200', () => {
      expect(DEFAULT_CHUNK_OVERLAP).toBe(200);
      expect(typeof DEFAULT_CHUNK_OVERLAP).toBe('number');
    });
  });

  describe('Circuit Breaker', () => {
    it('should define DEFAULT_GPU_FAILURE_THRESHOLD as 3', () => {
      expect(DEFAULT_GPU_FAILURE_THRESHOLD).toBe(3);
      expect(typeof DEFAULT_GPU_FAILURE_THRESHOLD).toBe('number');
    });

    it('should define DEFAULT_GPU_RESET_TIMEOUT_MS as 1 minute', () => {
      expect(DEFAULT_GPU_RESET_TIMEOUT_MS).toBe(60000);
      expect(typeof DEFAULT_GPU_RESET_TIMEOUT_MS).toBe('number');
    });
  });

  describe('BM25 Parameters', () => {
    it('should define BM25_K1 as 1.5', () => {
      expect(BM25_K1).toBe(1.5);
      expect(typeof BM25_K1).toBe('number');
    });

    it('should define BM25_B as 0.75', () => {
      expect(BM25_B).toBe(0.75);
      expect(typeof BM25_B).toBe('number');
    });
  });

  describe('Content Length Limits', () => {
    it('should define MAX_CHUNK_CONTENT_LENGTH as 100000', () => {
      expect(MAX_CHUNK_CONTENT_LENGTH).toBe(100000);
      expect(typeof MAX_CHUNK_CONTENT_LENGTH).toBe('number');
    });

    it('should define MAX_SYMBOL_CONTENT_LENGTH as 100000', () => {
      expect(MAX_SYMBOL_CONTENT_LENGTH).toBe(100000);
      expect(typeof MAX_SYMBOL_CONTENT_LENGTH).toBe('number');
    });

    it('should define MAX_CROSS_ENCODER_INPUT_LENGTH as 512', () => {
      expect(MAX_CROSS_ENCODER_INPUT_LENGTH).toBe(512);
      expect(typeof MAX_CROSS_ENCODER_INPUT_LENGTH).toBe('number');
    });

    it('should define MAX_PREPROCESSED_QUERY_LENGTH as 10000', () => {
      expect(MAX_PREPROCESSED_QUERY_LENGTH).toBe(10000);
      expect(typeof MAX_PREPROCESSED_QUERY_LENGTH).toBe('number');
    });

    it('should define MAX_SYMBOL_QUERY_LENGTH_SEARCH as 200', () => {
      expect(MAX_SYMBOL_QUERY_LENGTH_SEARCH).toBe(200);
      expect(typeof MAX_SYMBOL_QUERY_LENGTH_SEARCH).toBe('number');
    });
  });

  describe('Processing Limits', () => {
    it('should define DEFAULT_TARGET_TOKENS as 400', () => {
      expect(DEFAULT_TARGET_TOKENS).toBe(400);
      expect(typeof DEFAULT_TARGET_TOKENS).toBe('number');
    });

    it('should define HASH_BATCH_SIZE as 500', () => {
      expect(HASH_BATCH_SIZE).toBe(500);
      expect(typeof HASH_BATCH_SIZE).toBe('number');
    });

    it('should define MAX_PARENT_ITERATIONS as 100', () => {
      expect(MAX_PARENT_ITERATIONS).toBe(100);
      expect(typeof MAX_PARENT_ITERATIONS).toBe('number');
    });

    it('should define MAX_SYMBOLS_PER_CHUNK as 500', () => {
      expect(MAX_SYMBOLS_PER_CHUNK).toBe(500);
      expect(typeof MAX_SYMBOLS_PER_CHUNK).toBe('number');
    });

    it('should define MAX_SYMBOLS_PER_FILE as 200', () => {
      expect(MAX_SYMBOLS_PER_FILE).toBe(200);
      expect(typeof MAX_SYMBOLS_PER_FILE).toBe('number');
    });

    it('should define MAX_TOTAL_SYMBOLS as 50000', () => {
      expect(MAX_TOTAL_SYMBOLS).toBe(50000);
      expect(typeof MAX_TOTAL_SYMBOLS).toBe('number');
    });
  });

  describe('Chunking Parameters', () => {
    it('should define CHUNKING_SPLIT_THRESHOLD as 0.6 (60%)', () => {
      expect(CHUNKING_SPLIT_THRESHOLD).toBe(0.6);
      expect(typeof CHUNKING_SPLIT_THRESHOLD).toBe('number');
    });

    it('should define CHUNKING_HEADER_LINES as 30', () => {
      expect(CHUNKING_HEADER_LINES).toBe(30);
      expect(typeof CHUNKING_HEADER_LINES).toBe('number');
    });

    it('should define CHUNKING_MAX_IMPORTS as 3', () => {
      expect(CHUNKING_MAX_IMPORTS).toBe(3);
      expect(typeof CHUNKING_MAX_IMPORTS).toBe('number');
    });
  });

  describe('Cross-Encoder Parameters', () => {
    it('should define CROSS_ENCODER_BATCH_SIZE as 64', () => {
      expect(CROSS_ENCODER_BATCH_SIZE).toBe(64);
      expect(typeof CROSS_ENCODER_BATCH_SIZE).toBe('number');
    });

    it('should define CROSS_ENCODER_ORIGINAL_WEIGHT as 0.4 (40%)', () => {
      expect(CROSS_ENCODER_ORIGINAL_WEIGHT).toBe(0.4);
      expect(typeof CROSS_ENCODER_ORIGINAL_WEIGHT).toBe('number');
    });

    it('should define CROSS_ENCODER_CE_WEIGHT as 0.6 (60%)', () => {
      expect(CROSS_ENCODER_CE_WEIGHT).toBe(0.6);
      expect(typeof CROSS_ENCODER_CE_WEIGHT).toBe('number');
    });

    it('should have weights that sum to 1.0', () => {
      expect(CROSS_ENCODER_ORIGINAL_WEIGHT + CROSS_ENCODER_CE_WEIGHT).toBe(1.0);
    });
  });

  describe('Streaming Thresholds', () => {
    it('should define STREAMING_THRESHOLD as 10000', () => {
      expect(STREAMING_THRESHOLD).toBe(10000);
      expect(typeof STREAMING_THRESHOLD).toBe('number');
    });

    it('should define STREAMING_CHUNK_SIZE as 1000', () => {
      expect(STREAMING_CHUNK_SIZE).toBe(1000);
      expect(typeof STREAMING_CHUNK_SIZE).toBe('number');
    });

    it('should define STREAMING_YIELD_INTERVAL as 10000', () => {
      expect(STREAMING_YIELD_INTERVAL).toBe(10000);
      expect(typeof STREAMING_YIELD_INTERVAL).toBe('number');
    });
  });

  describe('Logical Constraints', () => {
    it('should have DEFAULT_CHUNK_OVERLAP less than DEFAULT_CHUNK_SIZE', () => {
      expect(DEFAULT_CHUNK_OVERLAP).toBeLessThan(DEFAULT_CHUNK_SIZE);
    });

    it('should have DEFAULT_EVICTION_RATIO between 0 and 1', () => {
      expect(DEFAULT_EVICTION_RATIO).toBeGreaterThan(0);
      expect(DEFAULT_EVICTION_RATIO).toBeLessThan(1);
    });

    it('should have CHUNKING_SPLIT_THRESHOLD between 0 and 1', () => {
      expect(CHUNKING_SPLIT_THRESHOLD).toBeGreaterThan(0);
      expect(CHUNKING_SPLIT_THRESHOLD).toBeLessThan(1);
    });

    it('should have BM25_B between 0 and 1', () => {
      expect(BM25_B).toBeGreaterThanOrEqual(0);
      expect(BM25_B).toBeLessThanOrEqual(1);
    });

    it('should have positive timeout values', () => {
      expect(WORKER_BATCH_TIMEOUT_MS).toBeGreaterThan(0);
      expect(WORKER_INIT_TIMEOUT_MS).toBeGreaterThan(0);
      expect(DEFAULT_GPU_RESET_TIMEOUT_MS).toBeGreaterThan(0);
    });
  });
});
