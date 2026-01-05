/**
 * MCP Tool Registration Module
 * 
 * Registers all MCP tools with the server using dependency injection.
 * 
 * @module tools/registry
 */

import { ErrorCodes, AppError, wrapError } from '../core/errors.js';
import { serverLog } from '../utils/logger.js';

/**
 * Registers all MCP tools with the server.
 * Tools include: smart_search, symbol_search, reindex_codebase, clear_index_cache, search_stats.
 * Each tool is rate-limited and includes proper error handling.
 * 
 * @param {Object} server - McpServer instance with registerTool method
 * @param {Object} deps - Service dependencies (from ServiceFactory.createAll)
 * @param {Object} deps.hybridSearch - HybridSearch instance for semantic search
 * @param {Object} deps.symbolSearch - SymbolSearch instance for symbol lookup
 * @param {Object} deps.indexer - CodebaseIndexer instance for reindexing
 * @param {Object} deps.cacheClearer - CacheClearer instance for cache management
 * @param {Object} deps.searchStats - SearchStats instance for statistics
 * @param {Object} deps.searchRateLimiter - RateLimiter for search operations (100/min)
 * @param {Object} deps.indexRateLimiter - RateLimiter for index operations (20/min)
 * @param {Object} deps.config - Configuration object with maxResults, etc.
 * 
 * @example
 * const server = createServer();
 * const deps = await factory.createAll();
 * registerTools(server, deps);
 */
export function registerTools(server, deps) {
  const {
    hybridSearch,
    symbolSearch,
    indexer,
    cacheClearer,
    searchStats,
    searchRateLimiter,
    indexRateLimiter,
    config
  } = deps;

  // Tool 1: Semantic Search (primary tool)
  server.registerTool(
    "smart_search",
    {
      title: "Semantic Search",
      description: `AI-powered hybrid code search combining semantic understanding with keyword matching.
Uses embeddings for conceptual search + BM25 for exact matches.
Best for: finding code by description, locating implementations, understanding codebase.
Returns: ranked code snippets with file locations and relevance scores.`,
      inputSchema: {
        type: "object",
        properties: {
          query: { type: "string", description: "Natural language or code-like search query" },
          maxResults: { type: "number", description: "Maximum results to return", default: config?.maxResults || 10 }
        },
        required: ["query"]
      }
    },
    async ({ query, maxResults }) => {
      // Security: Rate limiting (CWE-770)
      if (!searchRateLimiter.check()) {
        const err = new AppError(ErrorCodes.RATE_LIMITED, 'Rate limit exceeded. Please wait before making more requests.');
        serverLog.warn(`Rate limit exceeded for search (${searchRateLimiter.remaining()} remaining)`);
        return { 
          content: [{ type: "text", text: err.toUserMessage() }],
          isError: true
        };
      }
      
      try {
        const max = maxResults || config?.maxResults || 10;
        const { results, message } = await hybridSearch.search(query, max);
        const formatted = message || hybridSearch.formatResults(results);
        return { content: [{ type: "text", text: formatted }] };
      } catch (error) {
        const appErr = wrapError(error, ErrorCodes.SEARCH_FAILED, `Search failed: ${error.message}`);
        serverLog.error(`Search error: ${appErr.message}`);
        return {
          content: [{ type: "text", text: `❌ ${appErr.toUserMessage()}` }],
          isError: true
        };
      }
    }
  );

  // Tool 2: Symbol Search
  server.registerTool(
    "symbol_search",
    {
      title: "Symbol Search",
      description: `Search for code symbols (functions, classes, variables) by name pattern.
Uses regex matching against symbol definitions.
Best for: finding specific named symbols, navigating to definitions.`,
      inputSchema: {
        type: "object",
        properties: {
          query: { type: "string", description: "Symbol name or pattern to search for" },
          maxResults: { type: "number", description: "Maximum results to return", default: 10 },
          symbolTypes: { 
            type: "array", 
            items: { type: "string" },
            description: "Types of symbols: function, class, variable, method, interface, type, constant" 
          }
        },
        required: ["query"]
      }
    },
    async ({ query, maxResults, symbolTypes }) => {
      // Security: Rate limiting (CWE-770)
      if (!searchRateLimiter.check()) {
        const err = new AppError(ErrorCodes.RATE_LIMITED, 'Rate limit exceeded. Please wait before making more requests.');
        serverLog.warn(`Rate limit exceeded for symbol search`);
        return { 
          content: [{ type: "text", text: err.toUserMessage() }],
          isError: true
        };
      }
      
      try {
        const results = await symbolSearch.search(query, maxResults || 10, symbolTypes);
        const formatted = symbolSearch.formatResults(results);
        return { content: [{ type: "text", text: formatted }] };
      } catch (error) {
        const appErr = wrapError(error, ErrorCodes.SEARCH_FAILED, `Symbol search failed: ${error.message}`);
        serverLog.error(`Symbol search error: ${appErr.message}`);
        return {
          content: [{ type: "text", text: `❌ ${appErr.toUserMessage()}` }],
          isError: true
        };
      }
    }
  );

  // Tool 3: Index Codebase
  server.registerTool(
    "reindex_codebase",
    {
      title: "Reindex Codebase",
      description: `Manually trigger a full reindex of the codebase.
Scans all files and updates the embeddings cache.
Useful after large code changes or if the index seems out of date.`,
      inputSchema: {
        type: "object",
        properties: {
          force: { type: "boolean", description: "Force reindex even if files haven't changed", default: false }
        }
      }
    },
    async ({ force }) => {
      // Security: Rate limiting for index operations (CWE-770)
      if (!indexRateLimiter.check()) {
        const err = new AppError(ErrorCodes.RATE_LIMITED, 'Rate limit exceeded. Please wait before triggering another reindex.');
        serverLog.warn(`Rate limit exceeded for indexing`);
        return { 
          content: [{ type: "text", text: err.toUserMessage() }],
          isError: true
        };
      }
      
      try {
        const result = await indexer.indexAll(force || false);
        
        if (result?.skipped) {
          return {
            content: [{
              type: "text",
              text: `⏳ Indexing skipped: ${result.reason}\nPlease wait for the current indexing to complete.`
            }]
          };
        }
        
        return {
          content: [{
            type: "text",
            text: `✅ Codebase reindexed successfully!\n\n` +
              `📊 **Results:**\n` +
              `- Files processed: ${result.filesProcessed}\n` +
              `- Chunks created: ${result.chunksCreated}\n` +
              `- Total files in index: ${result.totalFiles}\n` +
              `- Total code chunks: ${result.totalChunks}\n` +
              `- Duration: ${result.duration}s\n\n` +
              `${result.message}`
          }]
        };
      } catch (error) {
        const appErr = wrapError(error, ErrorCodes.INDEX_FAILED, `Indexing failed: ${error.message}`);
        serverLog.error(`Indexing error: ${appErr.message}`);
        return {
          content: [{ type: "text", text: `❌ ${appErr.toUserMessage()}` }],
          isError: true
        };
      }
    }
  );

  // Tool 4: Clear Cache
  server.registerTool(
    "clear_index_cache",
    {
      title: "Clear Cache",
      description: `Clear the embeddings cache to free disk space or reset the index.
Warning: This will delete all cached embeddings and require a full reindex.`,
      inputSchema: {
        type: "object",
        properties: {}
      },
      annotations: {
        destructiveHint: true
      }
    },
    async () => {
      try {
        const result = await cacheClearer.execute();
        return {
          content: [{
            type: "text",
            text: `✅ ${result.message}\n\nCache directory: ${result.cacheDirectory}`
          }]
        };
      } catch (error) {
        return {
          content: [{
            type: "text",
            text: `❌ Failed to clear cache: ${error.message}`
          }]
        };
      }
    }
  );

  // Tool 5: Search Stats
  server.registerTool(
    "search_stats",
    {
      title: "Search Statistics",
      description: `Get statistics about the current search index.
Shows file counts, chunk counts, cache size, and configuration.`,
      inputSchema: {
        type: "object",
        properties: {}
      }
    },
    async () => {
      const stats = searchStats.getStats();
      return {
        content: [{
          type: "text",
          text: `📊 **Search Index Statistics**\n\n` +
            `**Index:**\n` +
            `- Total files: ${stats.totalFiles}\n` +
            `- Total chunks: ${stats.totalChunks}\n` +
            `- Cache directory: ${stats.cacheDirectory}\n\n` +
            `**Configuration:**\n` +
            `- Search directory: ${stats.searchDirectory}\n` +
            `- Embedding model: ${stats.embeddingModel}\n` +
            `- Device: ${stats.device || 'auto'}\n` +
            `- Max results: ${stats.maxResults}\n` +
            `- Semantic weight: ${stats.semanticWeight}`
        }]
      };
    }
  );
}
