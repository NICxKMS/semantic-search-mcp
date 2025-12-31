/**
 * Tests for CacheClearer feature
 * 
 * Tests the cache clearing functionality including:
 * - Basic cache clearing
 * - Protection during indexing
 * - Protection during save operations
 * - Concurrent clear prevention
 * - Tool handler responses
 */

import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { 
  createTestFixtures, 
  cleanupFixtures, 
  clearTestCache,
  createMockRequest 
} from './helpers.js';
import * as ClearCacheFeature from '../src/tools/clear-cache.js';
import { CacheClearer } from '../src/tools/clear-cache.js';
import fs from 'fs/promises';
import path from 'path';

describe('CacheClearer', () => {
  let fixtures;
  
  beforeAll(async () => {
    fixtures = await createTestFixtures({ workerThreads: 2 });
    // Index once for all tests in this suite
    await fixtures.indexer.indexAll(true);
  });
  
  afterAll(async () => {
    await cleanupFixtures(fixtures);
  });
  
  // Helper to ensure cache is populated (reindex only if empty)
  async function ensureIndexed() {
    if (fixtures.cache.getVectorStore().length === 0) {
      await fixtures.indexer.indexAll(true);
    }
  }
  
  beforeEach(async () => {
    // Reset state flags only
    fixtures.indexer.isIndexing = false;
    fixtures.cache.isSaving = false;
    fixtures.cacheClearer.isClearing = false;
  });

  describe('Basic Cache Clearing', () => {
    it('should clear cache successfully', async () => {
      // Ensure we have a cache (reindex only if needed)
      await ensureIndexed();
      
      // Verify cache exists
      expect(fixtures.cache.getVectorStore().length).toBeGreaterThan(0);
      
      // Clear cache
      const result = await fixtures.cacheClearer.execute();
      
      expect(result.success).toBe(true);
      expect(result.message).toContain('Cache cleared successfully');
      expect(result.cacheDirectory).toBe(fixtures.config.cacheDirectory);
    });
    
    it('should empty vectorStore and fileHashes', async () => {
      // Ensure we have a cache (reindex only if needed)
      await ensureIndexed();
      
      // Clear
      await fixtures.cacheClearer.execute();
      
      // Both should be empty
      expect(fixtures.cache.getVectorStore().length).toBe(0);
      expect(fixtures.cache.fileHashes.size).toBe(0);
    });
    
    it('should delete cache directory', async () => {
      // Ensure we have a cache (reindex only if needed)
      await ensureIndexed();
      
      // Verify cache directory exists
      await expect(fs.access(fixtures.config.cacheDirectory)).resolves.not.toThrow();
      
      // Clear
      await fixtures.cacheClearer.execute();
      
      // Directory should not exist
      await expect(fs.access(fixtures.config.cacheDirectory)).rejects.toThrow();
    });
  });

  describe('Protection During Indexing', () => {
    it('should prevent clear while indexing is in progress', async () => {
      // Simulate indexing in progress
      await clearTestCache(fixtures.config);
      fixtures.cache.setVectorStore([]);
      fixtures.cache.fileHashes = new Map();
      
      const indexPromise = fixtures.indexer.indexAll(true);
      
      // Wait for indexing to start
      await new Promise(resolve => setTimeout(resolve, 100));
      expect(fixtures.indexer.isIndexing).toBe(true);
      
      // Try to clear - should fail
      await expect(fixtures.cacheClearer.execute()).rejects.toThrow(
        'Cannot clear cache while indexing is in progress'
      );
      
      await indexPromise;
    });
    
    it('should allow clear after indexing completes', async () => {
      // Ensure indexed (reindex only if needed)
      await ensureIndexed();
      expect(fixtures.indexer.isIndexing).toBe(false);
      
      // Clear should work
      const result = await fixtures.cacheClearer.execute();
      expect(result.success).toBe(true);
    });
  });

  describe('Protection During Save', () => {
    it('should prevent clear while cache is being saved', async () => {
      // Simulate save in progress
      fixtures.cache.isSaving = true;
      
      // Try to clear - should fail
      await expect(fixtures.cacheClearer.execute()).rejects.toThrow(
        'Cannot clear cache while cache is being saved'
      );
      
      // Reset
      fixtures.cache.isSaving = false;
    });
    
    it('should allow clear after save completes', async () => {
      // Ensure indexed (reindex only if needed)
      await ensureIndexed();
      
      // isSaving should be false after indexing
      expect(fixtures.cache.isSaving).toBe(false);
      
      // Clear should work
      const result = await fixtures.cacheClearer.execute();
      expect(result.success).toBe(true);
    });
  });

  describe('Concurrent Clear Prevention', () => {
    it('should prevent multiple concurrent clears', async () => {
      // Ensure indexed (reindex only if needed)
      await ensureIndexed();
      
      // Reset the isClearing flag
      fixtures.cacheClearer.isClearing = false;
      
      // Start multiple concurrent clears
      const promises = [
        fixtures.cacheClearer.execute(),
        fixtures.cacheClearer.execute(),
        fixtures.cacheClearer.execute()
      ];
      
      const results = await Promise.allSettled(promises);
      
      // Exactly one should succeed
      const successes = results.filter(r => r.status === 'fulfilled');
      const failures = results.filter(r => r.status === 'rejected');
      
      expect(successes.length).toBe(1);
      expect(failures.length).toBe(2);
      
      // Failures should have correct error message
      for (const failure of failures) {
        expect(failure.reason.message).toContain('already in progress');
      }
    });
    
    it('should reset isClearing flag after completion', async () => {
      // Ensure indexed (reindex only if needed)
      await ensureIndexed();
      
      expect(fixtures.cacheClearer.isClearing).toBe(false);
      
      // Clear
      await fixtures.cacheClearer.execute();
      
      // Flag should be reset
      expect(fixtures.cacheClearer.isClearing).toBe(false);
    });
    
    it('should reset isClearing flag even on error', async () => {
      // Set up for failure
      fixtures.cache.isSaving = true;
      
      try {
        await fixtures.cacheClearer.execute();
      } catch {
        // Expected to fail
      }
      
      // isClearing should not have been set (failed before setting)
      expect(fixtures.cacheClearer.isClearing).toBe(false);
      
      // Reset
      fixtures.cache.isSaving = false;
    });
  });
});

describe('Clear Cache Tool Handler', () => {
  let fixtures;
  
  beforeAll(async () => {
    fixtures = await createTestFixtures({ workerThreads: 2 });
    // Index once for all tests in this suite
    await fixtures.indexer.indexAll(true);
  });
  
  afterAll(async () => {
    await cleanupFixtures(fixtures);
  });
  
  // Helper to ensure cache is populated (reindex only if empty)
  async function ensureIndexed() {
    if (fixtures.cache.getVectorStore().length === 0) {
      await fixtures.indexer.indexAll(true);
    }
  }
  
  beforeEach(async () => {
    fixtures.indexer.isIndexing = false;
    fixtures.cache.isSaving = false;
    fixtures.cacheClearer.isClearing = false;
  });

  describe('Tool Definition', () => {
    it('should have correct tool definition', () => {
      const toolDef = ClearCacheFeature.getToolDefinition();
      
      expect(toolDef.name).toBe('c_clear_cache');
      expect(toolDef.description).toContain('cache');
      expect(toolDef.annotations.destructiveHint).toBe(true);
      expect(toolDef.inputSchema.properties).toEqual({});
    });
  });

  describe('Tool Handler', () => {
    it('should return success message on cleared cache', async () => {
      // Ensure indexed (reindex only if empty)
      await ensureIndexed();
      
      const request = createMockRequest('c_clear_cache', {});
      const result = await ClearCacheFeature.handleToolCall(request, fixtures.cacheClearer);
      
      expect(result.content[0].text).toContain('Cache cleared successfully');
      expect(result.content[0].text).toContain('Cache directory:');
    });
    
    it('should return error message when indexing is in progress', async () => {
      // Simulate indexing
      await clearTestCache(fixtures.config);
      fixtures.cache.setVectorStore([]);
      fixtures.cache.fileHashes = new Map();
      
      const indexPromise = fixtures.indexer.indexAll(true);
      await new Promise(resolve => setTimeout(resolve, 100));
      
      const request = createMockRequest('c_clear_cache', {});
      const result = await ClearCacheFeature.handleToolCall(request, fixtures.cacheClearer);
      
      expect(result.content[0].text).toContain('Failed to clear cache');
      expect(result.content[0].text).toContain('indexing is in progress');
      
      await indexPromise;
    });
    
    it('should return error message when save is in progress', async () => {
      fixtures.cache.isSaving = true;
      
      const request = createMockRequest('c_clear_cache', {});
      const result = await ClearCacheFeature.handleToolCall(request, fixtures.cacheClearer);
      
      expect(result.content[0].text).toContain('Failed to clear cache');
      expect(result.content[0].text).toContain('being saved');
      
      fixtures.cache.isSaving = false;
    });
    
    it('should return error message when clear is already in progress', async () => {
      fixtures.cacheClearer.isClearing = true;
      
      const request = createMockRequest('c_clear_cache', {});
      const result = await ClearCacheFeature.handleToolCall(request, fixtures.cacheClearer);
      
      expect(result.content[0].text).toContain('Failed to clear cache');
      expect(result.content[0].text).toContain('already in progress');
      
      fixtures.cacheClearer.isClearing = false;
    });
  });
});
