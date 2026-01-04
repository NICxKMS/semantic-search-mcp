/**
 * Test helper utilities for Smart Coding MCP tests
 * Provides shared setup, teardown, and mock utilities
 */

import { loadConfig } from '../src/core/config.js';
import { EmbeddingsCache } from '../src/core/cache.js';
import { CodebaseIndexer } from '../src/indexing/indexer.js';
import { CacheClearer } from '../src/tools/clear-cache.js';
import { HybridSearch } from '../src/search/hybrid-search.js';
import { createProcessor } from '../src/embedding/index.js';
import fs from 'fs/promises';
import path from 'path';

// Cached processor instance (shared across tests for speed)
let sharedProcessor = null;

/**
 * Get or initialize the shared processor instance
 * Loading the model once and reusing saves significant time
 */
export async function getProcessor(config) {
  if (!sharedProcessor) {
    console.log('[TestHelper] Loading embedding model (first time)...');
    sharedProcessor = await createProcessor(config);
    console.log(`[TestHelper] Processor ready: ${sharedProcessor.getDescription()}`);
  }
  return sharedProcessor;
}

// Legacy alias for backward compatibility
export async function getEmbedder(config) {
  const processor = await getProcessor(config);
  return processor.getEmbedder();
}

/**
 * Create test fixtures with initialized components
 * @param {Object} options - Options for fixture creation
 * @returns {Object} Initialized components for testing
 */
export async function createTestFixtures(options = {}) {
  const { config: loadedConfig } = await loadConfig();
  
  // Create a mutable copy of config for test overrides (loadConfig returns frozen object)
  const config = { ...loadedConfig };
  
  // Override config for testing if needed
  if (options.verbose !== undefined) config.verbose = options.verbose;
  if (options.workerThreads !== undefined) config.workerThreads = options.workerThreads;
  
  const processor = await getProcessor(config);
  
  const cache = new EmbeddingsCache(config);
  await cache.load();
  
  const indexer = new CodebaseIndexer(processor, cache, config, null);
  const cacheClearer = new CacheClearer(processor, cache, config, indexer);
  const hybridSearch = new HybridSearch(processor, cache, config);
  
  return {
    config,
    processor,
    cache,
    indexer,
    cacheClearer,
    hybridSearch
  };
}

/**
 * Clean up test resources
 * @param {Object} fixtures - Test fixtures to clean up
 */
export async function cleanupFixtures(fixtures) {
  // Guard against undefined fixtures (setup may have failed)
  if (!fixtures) return;
  
  if (fixtures.indexer) {
    fixtures.indexer.terminateWorkers();
    if (fixtures.indexer.watcher) {
      await fixtures.indexer.watcher.close();
    }
  }
}

/**
 * Clear the cache directory for a clean test state
 * @param {Object} config - Configuration object
 */
export async function clearTestCache(config) {
  try {
    await fs.rm(config.cacheDirectory, { recursive: true, force: true });
  } catch (err) {
    // Ignore if doesn't exist
  }
}

/**
 * Create a mock MCP request object
 * @param {string} toolName - Tool name
 * @param {Object} args - Tool arguments
 * @returns {Object} Mock request object
 */
export function createMockRequest(toolName, args = {}) {
  return {
    params: {
      name: toolName,
      arguments: args
    }
  };
}

/**
 * Wait for a condition with timeout
 * @param {Function} condition - Async function returning boolean
 * @param {number} timeout - Max wait time in ms
 * @param {number} interval - Check interval in ms
 * @returns {boolean} Whether condition was met
 */
export async function waitFor(condition, timeout = 5000, interval = 100) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    if (await condition()) return true;
    await new Promise(resolve => setTimeout(resolve, interval));
  }
  return false;
}

/**
 * Measure execution time of an async function
 * @param {Function} fn - Async function to measure
 * @returns {Object} Result and duration
 */
export async function measureTime(fn) {
  const start = Date.now();
  const result = await fn();
  const duration = Date.now() - start;
  return { result, duration };
}
