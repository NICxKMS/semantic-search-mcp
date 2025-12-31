/**
 * Vitest Profiling Test Suite
 * 
 * Microbenchmarks for individual functions using vitest's bench().
 * These tests profile operations in isolation to identify performance regressions.
 * 
 * Run with:
 *   pnpm test --run test/profiling/profile.test.js
 *   pnpm vitest bench test/profiling/profile.test.js
 */

import { describe, test, expect, beforeAll, afterAll, bench } from 'vitest';
import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';

// Suppress ONNX logging
process.env.ORT_LOGGING_LEVEL = 'ERROR';

// Import modules to test
import { Profiler, Stats, formatBytes, formatMs, formatTime, Timer } from '../../src/utils/profiler.js';
import { smartChunk } from '../../src/text/chunker.js';
import { estimateTokens, getChunkingParams, getModelTokenLimit } from '../../src/text/tokenizer.js';
import { hashContent } from '../../src/utils/hash.js';
import { BM25, tokenize } from '../../src/search/bm25.js';
import { cosineSimilarity, computeVectorNorm, cosineSimilarityWithNorm } from '../../src/utils/vector-math.js';
import { loadConfig } from '../../src/core/config.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Test data
let testContent = '';
let testChunks = [];
let testVectors = [];
let config = null;

beforeAll(async () => {
  // Load configuration
  config = await loadConfig(process.cwd());
  
  // Generate test content
  testContent = `
export class TestClass {
  constructor(options) {
    this.options = options;
    this.cache = new Map();
  }
  
  async process(data) {
    const key = JSON.stringify(data);
    if (this.cache.has(key)) {
      return this.cache.get(key);
    }
    const result = await this.transform(data);
    this.cache.set(key, result);
    return result;
  }
  
  transform(data) {
    return { ...data, processed: true };
  }
}
`.repeat(50);
  
  // Generate test chunks
  testChunks = smartChunk(testContent, 'test.js', config);
  
  // Generate test vectors (384-dimensional for MiniLM)
  const dim = 384;
  for (let i = 0; i < 100; i++) {
    const vector = new Float32Array(dim);
    for (let j = 0; j < dim; j++) {
      vector[j] = Math.random() * 2 - 1;
    }
    // Normalize
    const norm = computeVectorNorm(vector);
    for (let j = 0; j < dim; j++) {
      vector[j] /= norm;
    }
    testVectors.push({ vector, norm: 1.0 });
  }
});

// ============ Profiler Utility Tests ============

describe('Profiler Utility', () => {
  test('should create profiler and track operations', () => {
    const profiler = new Profiler('TestProfiler');
    
    profiler.start('op1');
    // Simulate work
    let sum = 0;
    for (let i = 0; i < 1000; i++) sum += i;
    profiler.end('op1');
    
    const stats = profiler.getStats();
    expect(stats.has('op1')).toBe(true);
    expect(stats.get('op1').count).toBe(1);
    expect(stats.get('op1').total).toBeGreaterThan(0);
  });
  
  test('should calculate statistics correctly', () => {
    const values = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100];
    const stats = new Stats(values);
    
    expect(stats.count).toBe(10);
    expect(stats.total).toBe(550);
    expect(stats.avg).toBe(55);
    expect(stats.min).toBe(10);
    expect(stats.max).toBe(100);
    expect(stats.p50).toBe(50);
  });
  
  test('should format times correctly', () => {
    expect(formatTime(500)).toBe('500ns');
    expect(formatTime(5000)).toMatch(/us/);
    expect(formatTime(5000000)).toMatch(/ms/);
    expect(formatTime(5000000000)).toMatch(/s/);
  });
  
  test('should format bytes correctly', () => {
    expect(formatBytes(500)).toBe('500B');
    expect(formatBytes(5000)).toMatch(/KB/);
    expect(formatBytes(5000000)).toMatch(/MB/);
    expect(formatBytes(5000000000)).toMatch(/GB/);
  });
  
  test('should measure async operations', async () => {
    const profiler = new Profiler('AsyncTest');
    
    await profiler.measure('async_op', async () => {
      await new Promise(resolve => setTimeout(resolve, 10));
    });
    
    const stats = profiler.getStats();
    expect(stats.get('async_op').avg).toBeGreaterThan(10000000); // At least 10ms in ns
  });
  
  test('should generate valid JSON report', () => {
    const profiler = new Profiler('JSONTest');
    
    for (let i = 0; i < 5; i++) {
      profiler.start('test_op');
      profiler.end('test_op');
    }
    
    profiler.checkpoint('midpoint', { value: 42 });
    profiler.memory('snapshot');
    
    const json = profiler.toJSON();
    
    expect(json.name).toBe('JSONTest');
    expect(json.operations.test_op.count).toBe(5);
    expect(json.checkpoints.length).toBe(1);
    expect(json.checkpoints[0].name).toBe('midpoint');
  });
  
  test('should generate markdown report', () => {
    const profiler = new Profiler('MarkdownTest');
    
    profiler.start('op1');
    profiler.end('op1');
    
    const md = profiler.toMarkdown();
    
    expect(md).toContain('# Performance Profile');
    expect(md).toContain('| Operation |');
    expect(md).toContain('op1');
  });
  
  test('Timer should provide accurate measurements', () => {
    const timer = new Timer();
    
    timer.start();
    let sum = 0;
    for (let i = 0; i < 100000; i++) sum += i;
    timer.stop();
    
    expect(timer.elapsedNs).toBeGreaterThan(0);
    expect(timer.elapsedMs).toBeGreaterThan(0);
    expect(timer.elapsedSec).toBeGreaterThan(0);
  });
});

// ============ Chunking Performance Tests ============

describe('Chunking Performance', () => {
  test('should chunk content efficiently', () => {
    const profiler = new Profiler('ChunkTest');
    
    profiler.start('chunk');
    const chunks = smartChunk(testContent, 'test.js', config);
    profiler.end('chunk');
    
    expect(chunks.length).toBeGreaterThan(0);
    
    const stats = profiler.getStats();
    const avgMs = stats.get('chunk').avg / 1000000;
    
    // Chunking should be fast (< 100ms for our test content)
    expect(avgMs).toBeLessThan(100);
  });
  
  test('should estimate tokens quickly', () => {
    const profiler = new Profiler('TokenTest');
    const testText = 'function test() { return 42; }';
    
    for (let i = 0; i < 1000; i++) {
      profiler.start('estimate');
      estimateTokens(testText);
      profiler.end('estimate');
    }
    
    const stats = profiler.getStats();
    const avgNs = stats.get('estimate').avg;
    
    // Token estimation should be very fast (< 10us per call)
    expect(avgNs).toBeLessThan(10000);
  });
});

// ============ Hashing Performance Tests ============

describe('Hashing Performance', () => {
  test('should hash content quickly', () => {
    const profiler = new Profiler('HashTest');
    
    for (let i = 0; i < 100; i++) {
      profiler.start('hash');
      hashContent(testContent);
      profiler.end('hash');
    }
    
    const stats = profiler.getStats();
    const avgMs = stats.get('hash').avg / 1000000;
    
    // Hashing should be fast (< 10ms for ~100KB content)
    expect(avgMs).toBeLessThan(10);
  });
});

// ============ BM25 Performance Tests ============

describe('BM25 Performance', () => {
  let bm25 = null;
  
  beforeAll(() => {
    bm25 = new BM25();
    const documents = testChunks.map(c => c.text);
    bm25.index(documents);
  });
  
  test('should tokenize quickly', () => {
    const profiler = new Profiler('TokenizeTest');
    const text = 'function processData() { return this.cache.get(key); }';
    
    for (let i = 0; i < 1000; i++) {
      profiler.start('tokenize');
      tokenize(text);
      profiler.end('tokenize');
    }
    
    const stats = profiler.getStats();
    const avgNs = stats.get('tokenize').avg;
    
    // Tokenization should be very fast (< 5us)
    expect(avgNs).toBeLessThan(5000);
  });
  
  test('should index documents efficiently', () => {
    const profiler = new Profiler('IndexTest');
    const documents = testChunks.map(c => c.text);
    
    for (let i = 0; i < 10; i++) {
      profiler.start('index');
      const bm25 = new BM25();
      bm25.index(documents);
      profiler.end('index');
    }
    
    const stats = profiler.getStats();
    const avgMs = stats.get('index').avg / 1000000;
    
    // Indexing should be reasonably fast (< 100ms for ~50 documents)
    expect(avgMs).toBeLessThan(100);
  });
  
  test('should search quickly', () => {
    const profiler = new Profiler('SearchTest');
    
    for (let i = 0; i < 100; i++) {
      profiler.start('search');
      bm25.search('function process cache', 10);
      profiler.end('search');
    }
    
    const stats = profiler.getStats();
    const avgMs = stats.get('search').avg / 1000000;
    
    // Search should be fast (< 10ms)
    expect(avgMs).toBeLessThan(10);
  });
});

// ============ Vector Math Performance Tests ============

describe('Vector Math Performance', () => {
  test('should compute cosine similarity quickly', () => {
    const profiler = new Profiler('CosineSimilarityTest');
    const v1 = testVectors[0].vector;
    const v2 = testVectors[1].vector;
    
    for (let i = 0; i < 10000; i++) {
      profiler.start('cosine');
      cosineSimilarity(v1, v2);
      profiler.end('cosine');
    }
    
    const stats = profiler.getStats();
    const avgNs = stats.get('cosine').avg;
    
    // Cosine similarity should be very fast (< 5us for 384-dim vectors)
    expect(avgNs).toBeLessThan(5000);
  });
  
  test('should compute cosine similarity with pre-computed norms quickly', () => {
    const profiler = new Profiler('CosineWithNormTest');
    const { vector: v1, norm: n1 } = testVectors[0];
    const { vector: v2, norm: n2 } = testVectors[1];
    
    for (let i = 0; i < 10000; i++) {
      profiler.start('cosine_norm');
      cosineSimilarityWithNorm(v1, v2, n1, n2);
      profiler.end('cosine_norm');
    }
    
    const stats = profiler.getStats();
    const avgNs = stats.get('cosine_norm').avg;
    
    // Should be even faster with pre-computed norms
    expect(avgNs).toBeLessThan(3000);
  });
  
  test('should compute vector norm quickly', () => {
    const profiler = new Profiler('NormTest');
    const v = testVectors[0].vector;
    
    for (let i = 0; i < 10000; i++) {
      profiler.start('norm');
      computeVectorNorm(v);
      profiler.end('norm');
    }
    
    const stats = profiler.getStats();
    const avgNs = stats.get('norm').avg;
    
    // Norm computation should be very fast (< 2us)
    expect(avgNs).toBeLessThan(2000);
  });
  
  test('should perform vector search over many vectors', () => {
    const profiler = new Profiler('VectorSearchTest');
    const query = testVectors[0].vector;
    
    for (let iter = 0; iter < 100; iter++) {
      profiler.start('vector_search');
      
      const scores = [];
      for (let i = 1; i < testVectors.length; i++) {
        const score = cosineSimilarityWithNorm(query, testVectors[i].vector, 1.0, testVectors[i].norm);
        scores.push({ index: i, score });
      }
      scores.sort((a, b) => b.score - a.score);
      
      profiler.end('vector_search');
    }
    
    const stats = profiler.getStats();
    const avgMs = stats.get('vector_search').avg / 1000000;
    
    // Searching 100 vectors should be fast (< 1ms)
    expect(avgMs).toBeLessThan(1);
  });
});

// ============ Benchmark Tests (using vitest bench) ============
// These benchmarks only run in benchmark mode: pnpm vitest bench test/profiling/profile.test.js

// Check if we're in benchmark mode
const isBenchmarkMode = typeof globalThis.__vitest_browser__ !== 'undefined' || 
                         process.argv.includes('bench');

// Only define benchmarks if in benchmark mode
if (isBenchmarkMode) {
  describe('Microbenchmarks', () => {
    bench('tokenize short text', () => {
      tokenize('function test() { return 42; }');
    });
    
    bench('tokenize medium text', () => {
      tokenize('export async function processDataWithCache(options) { const { input, transform } = options; return transform(input); }');
    });
    
    bench('estimateTokens short', () => {
      estimateTokens('function test() { return 42; }');
    });
    
    bench('estimateTokens medium', () => {
      estimateTokens('export async function processDataWithCache(options) { const { input, transform } = options; return transform(input); }');
    });
    
    bench('hashContent 1KB', () => {
      hashContent('x'.repeat(1024));
    });
    
    bench('hashContent 10KB', () => {
      hashContent('x'.repeat(10240));
    });
    
    bench('cosineSimilarity 384-dim', () => {
      cosineSimilarity(testVectors[0].vector, testVectors[1].vector);
    });
    
    bench('cosineSimilarityWithNorm 384-dim', () => {
      cosineSimilarityWithNorm(testVectors[0].vector, testVectors[1].vector, 1.0, 1.0);
    });
    
    bench('computeVectorNorm 384-dim', () => {
      computeVectorNorm(testVectors[0].vector);
    });
  });
}

// ============ Integration Profiling Test ============

describe('Integration Profile', () => {
  test('should generate comprehensive profile report', async () => {
    const profiler = new Profiler('IntegrationProfile');
    profiler.memory('start');
    
    // Profile chunking
    for (let i = 0; i < 10; i++) {
      await profiler.measure('chunk', async () => {
        smartChunk(testContent, 'test.js', config);
      });
    }
    
    profiler.checkpoint('chunking_done');
    
    // Profile hashing
    for (let i = 0; i < 50; i++) {
      await profiler.measure('hash', async () => {
        hashContent(testContent);
      });
    }
    
    profiler.checkpoint('hashing_done');
    
    // Profile BM25 indexing
    const documents = testChunks.map(c => c.text);
    for (let i = 0; i < 10; i++) {
      await profiler.measure('bm25_index', async () => {
        const bm25 = new BM25();
        bm25.index(documents);
      });
    }
    
    profiler.checkpoint('indexing_done');
    
    // Profile BM25 search
    const bm25 = new BM25();
    bm25.index(documents);
    
    for (let i = 0; i < 100; i++) {
      await profiler.measure('bm25_search', async () => {
        bm25.search('function process', 10);
      });
    }
    
    profiler.checkpoint('search_done');
    profiler.memory('end');
    
    // Generate reports
    const report = profiler.report();
    const json = profiler.toJSON();
    const md = profiler.toMarkdown();
    
    expect(report).toContain('PERFORMANCE PROFILE REPORT');
    expect(json.operations.chunk.count).toBe(10);
    expect(json.operations.hash.count).toBe(50);
    expect(json.operations.bm25_index.count).toBe(10);
    expect(json.operations.bm25_search.count).toBe(100);
    expect(json.checkpoints.length).toBe(4);
    
    // Save benchmark results
    const resultsPath = path.join(__dirname, '..', '..', 'benchmark-results.json');
    await fs.writeFile(resultsPath, JSON.stringify(json, null, 2));
    
    console.log('\n' + report);
  });
});
