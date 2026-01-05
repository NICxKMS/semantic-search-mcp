/**
 * Service Factory Module
 * 
 * Centralizes object creation and wiring for dependency injection.
 * Makes components testable by allowing dependency overrides.
 * 
 * @module core/service-factory
 */

import { loadConfig } from './config.js';
import { EmbeddingsCache } from './cache.js';
import { createProcessor } from '../embedding/index.js';
import { CodebaseIndexer } from '../indexing/indexer.js';
import { HybridSearch } from '../search/hybrid-search.js';
import { SymbolSearch } from '../search/symbol-search.js';
import { CacheClearer } from '../tools/clear-cache.js';
import { SearchStats } from '../tools/search-stats.js';
import { createRateLimiters } from './rate-limiter.js';

/**
 * Factory for creating and wiring application services.
 * Centralizes object creation for dependency injection and testing.
 * 
 * @example
 * // Production usage
 * const factory = new ServiceFactory({ workspaceDir: '/project' });
 * const services = await factory.createAll();
 * 
 * // Testing with overrides
 * const factory = new ServiceFactory({
 *   configOverrides: { maxResults: 5 }
 * });
 */
export class ServiceFactory {
  #config = null;
  #configWarnings = [];

  /**
   * Creates a new ServiceFactory instance.
   * 
   * @param {Object} [options] - Factory options
   * @param {string} [options.workspaceDir] - Override workspace directory
   * @param {Object} [options.configOverrides] - Config overrides for testing
   */
  constructor(options = {}) {
    this.options = options;
  }

  /**
   * Loads and caches the application configuration.
   * Configuration is loaded once and reused for all subsequent calls.
   * Applies any configOverrides provided in constructor.
   * 
   * @returns {Promise<Object>} Configuration object
   */
  async getConfig() {
    if (!this.#config) {
      const { config, warnings } = await loadConfig(this.options.workspaceDir);
      this.#config = config;
      this.#configWarnings = warnings;
      
      if (this.options.configOverrides) {
        Object.assign(this.#config, this.options.configOverrides);
      }
    }
    return this.#config;
  }

  /**
   * Get configuration warnings from loading.
   * @returns {string[]}
   */
  getConfigWarnings() {
    return this.#configWarnings;
  }

  /**
   * Creates the embedding processor (GPU or CPU based on config).
   * 
   * @returns {Promise<Object>} EmbeddingProcessor instance
   */
  async createEmbeddingProcessor() {
    const config = await this.getConfig();
    return createProcessor(config);
  }

  /**
   * Creates and initializes the embeddings cache.
   * Automatically loads existing cache from disk.
   * 
   * @returns {Promise<EmbeddingsCache>} Initialized cache instance
   */
  async createCache() {
    const config = await this.getConfig();
    const cache = new EmbeddingsCache(config);
    await cache.load();
    return cache;
  }

  /**
   * Create codebase indexer.
   * @param {Object} processor - Embedding processor
   * @param {Object} cache - Embeddings cache
   * @param {Object} [server] - Optional MCP server for progress reporting
   * @returns {Promise<CodebaseIndexer>}
   */
  async createIndexer(processor, cache, server = null) {
    const config = await this.getConfig();
    return new CodebaseIndexer(processor, cache, config, server);
  }

  /**
   * Create hybrid search instance.
   * @param {Object} processor - Embedding processor
   * @param {Object} cache - Embeddings cache
   * @returns {Promise<HybridSearch>}
   */
  async createSearch(processor, cache) {
    const config = await this.getConfig();
    return new HybridSearch(processor, cache, config);
  }

  /**
   * Create symbol search instance.
   * @param {Object} cache - Embeddings cache
   * @returns {Promise<SymbolSearch>}
   */
  async createSymbolSearch(cache) {
    const config = await this.getConfig();
    return new SymbolSearch(cache, config);
  }

  /**
   * Create cache clearer tool.
   * @param {Object} processor - Embedding processor
   * @param {Object} cache - Embeddings cache
   * @param {Object} indexer - Codebase indexer
   * @returns {Promise<CacheClearer>}
   */
  async createCacheClearer(processor, cache, indexer) {
    const config = await this.getConfig();
    return new CacheClearer(processor, cache, config, indexer);
  }

  /**
   * Create search stats tool.
   * @param {Object} cache - Embeddings cache
   * @returns {Promise<SearchStats>}
   */
  async createSearchStats(cache) {
    const config = await this.getConfig();
    return new SearchStats(cache, config);
  }

  /**
   * Create rate limiters.
   * @returns {{ searchRateLimiter: RateLimiter, indexRateLimiter: RateLimiter }}
   */
  createRateLimiters() {
    return createRateLimiters();
  }

  /**
   * Creates all services at once with proper dependency wiring.
   * This is the recommended way to initialize the application.
   * 
   * @param {Object} [server] - Optional MCP server for progress reporting
   * @returns {Promise<Object>} Object containing all initialized services
   * @example
   * const {
   *   config, processor, cache, indexer,
   *   hybridSearch, symbolSearch, cacheClearer,
   *   searchStats, searchRateLimiter, indexRateLimiter
   * } = await factory.createAll();
   */
  async createAll(server = null) {
    const config = await this.getConfig();
    const processor = await this.createEmbeddingProcessor();
    const cache = await this.createCache();
    
    const indexer = await this.createIndexer(processor, cache, server);
    const hybridSearch = await this.createSearch(processor, cache);
    const symbolSearch = await this.createSymbolSearch(cache);
    const cacheClearer = await this.createCacheClearer(processor, cache, indexer);
    const searchStats = await this.createSearchStats(cache);
    const { searchRateLimiter, indexRateLimiter } = this.createRateLimiters();

    return {
      config,
      processor,
      cache,
      indexer,
      hybridSearch,
      symbolSearch,
      cacheClearer,
      searchStats,
      searchRateLimiter,
      indexRateLimiter
    };
  }
}

/**
 * Creates a new ServiceFactory instance.
 * Convenience function for creating factories.
 * 
 * @param {Object} [options] - Factory options
 * @param {string} [options.workspaceDir] - Override workspace directory
 * @param {Object} [options.configOverrides] - Config overrides for testing
 * @returns {ServiceFactory} New factory instance
 */
export function createServiceFactory(options) {
  return new ServiceFactory(options);
}
