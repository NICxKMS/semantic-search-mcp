import { vi } from 'vitest';
import path from 'path';
import { fileURLToPath } from 'url';

// Directory paths
const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const TEST_DIR = path.dirname(__dirname);
export const FIXTURES_DIR = path.join(TEST_DIR, 'fixtures');
export const SAMPLE_CODE_DIR = path.join(FIXTURES_DIR, 'sample-code');
export const CONFIGS_DIR = path.join(FIXTURES_DIR, 'configs');

// Re-export all mocks
export * from '../mocks/index.js';

// Test utilities
export function waitFor(condition, timeout = 5000, interval = 50) {
  return new Promise((resolve, reject) => {
    const startTime = Date.now();
    const check = () => {
      if (condition()) {
        resolve();
      } else if (Date.now() - startTime > timeout) {
        reject(new Error(`Timeout waiting for condition after ${timeout}ms`));
      } else {
        setTimeout(check, interval);
      }
    };
    check();
  });
}

export function createMockMcpRequest(toolName, args = {}) {
  return {
    params: {
      name: toolName,
      arguments: args
    }
  };
}

export async function measureTime(fn) {
  const start = performance.now();
  const result = await fn();
  const duration = performance.now() - start;
  return { result, duration };
}

export function generateTestVector(dimension = 384, seed = 0) {
  const vector = new Float32Array(dimension);
  for (let i = 0; i < dimension; i++) {
    vector[i] = Math.sin(seed + i) * 0.5 + 0.5;
  }
  return vector;
}

export function normalizeVector(vector) {
  const norm = Math.sqrt(vector.reduce((sum, v) => sum + v * v, 0));
  return vector.map(v => v / norm);
}

export function createTestChunk(overrides = {}) {
  return {
    id: 'test-chunk-1',
    content: 'function test() { return 42; }',
    filePath: '/test/file.js',
    startLine: 1,
    endLine: 1,
    language: 'javascript',
    type: 'function',
    ...overrides
  };
}

export function createTestEmbedding(overrides = {}) {
  return {
    vector: generateTestVector(384),
    norm: 1.0,
    chunkId: 'test-chunk-1',
    ...overrides
  };
}
