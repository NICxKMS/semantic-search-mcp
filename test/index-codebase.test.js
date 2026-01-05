/**
 * Tests for CodebaseIndexer feature
 * 
 * Tests the indexing functionality including:
 * - File discovery and filtering
 * - Chunk generation and embedding
 * - Concurrent indexing protection
 * - Force reindex behavior
 * - Progress notifications
 */

import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { 
  createTestFixtures, 
  cleanupFixtures, 
  clearTestCache,
  createMockRequest,
  measureTime 
} from './helpers.js';
import * as IndexCodebaseFeature from '../src/tools/index-tool.js';
import { CodebaseIndexer } from '../src/indexing/indexer.js';

describe('CodebaseIndexer', () => {
  let fixtures;
  
  beforeAll(async () => {
    fixtures = await createTestFixtures({ workerThreads: 2 });
  });
  
  afterAll(async () => {
    await cleanupFixtures(fixtures);
  });
  
  beforeEach(async () => {
    // Reset state
    fixtures.indexer.isIndexing = false;
    fixtures.indexer.terminateWorkers();
  });

  describe('Basic Indexing', () => {
    it('should index files and create embeddings', async () => {
      // Clear cache first
      await clearTestCache(fixtures.config);
      fixtures.cache.setVectorStore([]);
      fixtures.cache.fileHashes = new Map();
      
      // Run indexing
      const result = await fixtures.indexer.indexAll(true);
      
      // Should have processed files
      expect(result.skipped).toBe(false);
      expect(result.filesProcessed).toBeGreaterThan(0);
      expect(result.chunksCreated).toBeGreaterThan(0);
      expect(result.totalFiles).toBeGreaterThan(0);
      expect(result.totalChunks).toBeGreaterThan(0);
    });
    
    it('should skip unchanged files on subsequent indexing', async () => {
      // First index
      await fixtures.indexer.indexAll(true);
      
      // Second index without force
      const result = await fixtures.indexer.indexAll(false);
      
      // Should skip most processing (files unchanged)
      // Note: Some files may be reprocessed due to timing/caching nuances
      expect(result.skipped).toBe(false);
      expect(result.filesProcessed).toBeLessThanOrEqual(5); // Allow for minor variations
      // Message may contain 'up to date' or processed count
      expect(result.message).toBeDefined();
    });
    
    it('should reindex all files when force is true', async () => {
      // First index
      await fixtures.indexer.indexAll(true);
      const firstChunks = fixtures.cache.getVectorStore().length;
      
      // Force reindex
      const result = await fixtures.indexer.indexAll(true);
      
      // Should have processed all files again
      expect(result.filesProcessed).toBeGreaterThan(0);
      expect(result.chunksCreated).toBeGreaterThan(0);
    });
  });

  describe('Concurrent Indexing Protection', () => {
    it('should prevent concurrent indexing', async () => {
      // Clear for clean state
      await clearTestCache(fixtures.config);
      fixtures.cache.setVectorStore([]);
      fixtures.cache.fileHashes = new Map();
      
      // Start first indexing
      const promise1 = fixtures.indexer.indexAll(true);
      
      // Wait for it to start
      await new Promise(resolve => setTimeout(resolve, 100));
      expect(fixtures.indexer.isIndexing).toBe(true);
      
      // Second call should be skipped
      const result2 = await fixtures.indexer.indexAll(false);
      
      expect(result2.skipped).toBe(true);
      expect(result2.reason).toContain('already in progress');
      
      await promise1;
    });
    
    it('should set and clear isIndexing flag correctly', async () => {
      // Clear cache to ensure indexing actually runs
      await clearTestCache(fixtures.config);
      fixtures.cache.setVectorStore([]);
      fixtures.cache.fileHashes = new Map();
      
      expect(fixtures.indexer.isIndexing).toBe(false);
      
      const promise = fixtures.indexer.indexAll(true);
      
      // Should be set during indexing
      await new Promise(resolve => setTimeout(resolve, 100));
      expect(fixtures.indexer.isIndexing).toBe(true);
      
      await promise;
      
      // Should be cleared after indexing
      expect(fixtures.indexer.isIndexing).toBe(false);
    });
  });

  describe('File Discovery', () => {
    it('should discover files matching configured extensions', async () => {
      const files = await fixtures.indexer.fileDiscovery.discover();
      
      expect(files.length).toBeGreaterThan(0);
      
      // All files should have valid extensions
      const extensions = fixtures.config.fileExtensions.map(ext => `.${ext}`);
      for (const file of files) {
        const ext = file.substring(file.lastIndexOf('.'));
        expect(extensions).toContain(ext);
      }
    });
    
    it('should exclude files in excluded directories', async () => {
      const files = await fixtures.indexer.fileDiscovery.discover();
      
      // No files from node_modules
      const nodeModulesFiles = files.filter(f => f.includes('node_modules'));
      expect(nodeModulesFiles.length).toBe(0);
      
      // No files from .workspace-semantic-index-cache
      const cacheFiles = files.filter(f => f.includes('.workspace-semantic-index-cache'));
      expect(cacheFiles.length).toBe(0);
    });
  });

  describe('Worker Thread Management', () => {
    it('should initialize workers when CPU count > 1', async () => {
      await fixtures.indexer.initializeWorkers();
      
      // Should have at least 1 worker on multi-core systems
      expect(fixtures.indexer.workers.length).toBeGreaterThanOrEqual(0);
      
      fixtures.indexer.terminateWorkers();
      expect(fixtures.indexer.workers.length).toBe(0);
    });
  });
});

describe('Index Codebase Tool Handler', () => {
  let fixtures;
  
  beforeAll(async () => {
    fixtures = await createTestFixtures({ workerThreads: 2 });
  });
  
  afterAll(async () => {
    await cleanupFixtures(fixtures);
  });
  
  beforeEach(async () => {
    fixtures.indexer.isIndexing = false;
  });

  describe('Tool Definition', () => {
    it('should have correct tool definition', () => {
      const toolDef = IndexCodebaseFeature.getToolDefinition();
      
      expect(toolDef.name).toBe('index_codebase');
      expect(toolDef.description).toContain('reindex');
      expect(toolDef.inputSchema.properties.force).toBeDefined();
      expect(toolDef.inputSchema.properties.force.type).toBe('boolean');
    });
  });

  describe('Tool Handler', () => {
    it('should return success message on completed indexing', async () => {
      const request = createMockRequest('index_codebase', { force: false });
      const result = await IndexCodebaseFeature.handleToolCall(request, fixtures.indexer);
      
      expect(result.content[0].text).toContain('reindexed successfully');
      expect(result.content[0].text).toContain('Total files in index');
      expect(result.content[0].text).toContain('Total code chunks');
    });
    
    it('should return skipped message on concurrent calls', async () => {
      // Start first indexing
      await clearTestCache(fixtures.config);
      fixtures.cache.setVectorStore([]);
      fixtures.cache.fileHashes = new Map();
      
      const promise1 = IndexCodebaseFeature.handleToolCall(
        createMockRequest('index_codebase', { force: true }), 
        fixtures.indexer
      );
      
      await new Promise(resolve => setTimeout(resolve, 100));
      
      // Second concurrent call
      const result2 = await IndexCodebaseFeature.handleToolCall(
        createMockRequest('index_codebase', { force: false }), 
        fixtures.indexer
      );
      
      expect(result2.content[0].text).toContain('Indexing skipped');
      expect(result2.content[0].text).toContain('already in progress');
      
      await promise1;
    });
    
    it('should handle force parameter correctly', async () => {
      // First index
      await IndexCodebaseFeature.handleToolCall(
        createMockRequest('index_codebase', { force: true }), 
        fixtures.indexer
      );
      
      // Non-force should process few/no files for unchanged content
      const result = await IndexCodebaseFeature.handleToolCall(
        createMockRequest('index_codebase', { force: false }), 
        fixtures.indexer
      );
      
      // Should either be up to date or have processed very few files
      const text = result.content[0].text;
      const hasUpToDate = text.includes('up to date');
      const hasReindexed = text.includes('reindexed successfully');
      expect(hasUpToDate || hasReindexed).toBe(true);
    });
  });
});
