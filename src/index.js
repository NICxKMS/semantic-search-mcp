#!/usr/bin/env node
/**
 * Smart Coding MCP Server Entry Point
 * 
 * Provides semantic code search capabilities via MCP protocol.
 */

// Suppress ONNX Runtime C++ logs
process.env.ORT_LOGGING_LEVEL = 'ERROR';

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import fs from "fs/promises";
import { createRequire } from "module";

// Import package.json for version  
const require = createRequire(import.meta.url);
const packageJson = require("../package.json");

// Import from new src structure
import { loadConfig } from "./core/config.js";
import { createProcessor } from "./embedding/index.js";
import { EmbeddingsCache } from "./core/cache.js";
import { CodebaseIndexer } from "./indexing/indexer.js";
import { HybridSearch } from "./search/hybrid-search.js";
import { CacheClearer } from "./tools/clear-cache.js";
import { SearchStats } from "./tools/search-stats.js";
import { SymbolSearch } from "./search/symbol-search.js";
import { serverLog, initLogging, getElapsed } from "./utils/logger.js";

// Graceful shutdown handling
let isShuttingDown = false;

// Issue 1 Fix: Indexing state tracking for introspection
// Allows external code to check if background indexing has completed
let indexingComplete = false;
let indexingError = null;

/**
 * Get the current indexing state
 * @returns {{ complete: boolean, error: Error|null }}
 */
export function getIndexingState() {
  return { complete: indexingComplete, error: indexingError };
}

async function gracefulShutdown(signal) {
  if (isShuttingDown) return;
  isShuttingDown = true;
  
  serverLog.info(`Received ${signal}, shutting down gracefully...`);
  
  try {
    // Cleanup file watcher subscription
    if (indexer?.watcher) {
      await indexer.watcher.unsubscribe();
      indexer.watcher = null;
      serverLog.info('File watcher stopped');
    }
    
    // Terminate worker threads
    if (indexer) {
      indexer.terminateWorkers();
    }
    
    // Flush cache if available
    if (cache) {
      await cache.flushPendingSave?.();
    }
    serverLog.info('Cleanup complete');
  } catch (err) {
    serverLog.error(`Error during shutdown: ${err.message}`);
  }
  
  process.exit(0);
}

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));

// Parse workspace from command line arguments
const args = process.argv.slice(2);
const workspaceIndex = args.findIndex(arg => arg.startsWith('--workspace'));
let workspaceDir = null;

if (workspaceIndex !== -1) {
  const arg = args[workspaceIndex];
  let rawWorkspace = null;
  
  if (arg.includes('=')) {
    rawWorkspace = arg.split('=')[1];
  } else if (workspaceIndex + 1 < args.length) {
    rawWorkspace = args[workspaceIndex + 1];
  }
  
  // Check if IDE variable wasn't expanded (contains ${})
  if (rawWorkspace && rawWorkspace.includes('${')) {
    serverLog.warn(`IDE variable not expanded: ${rawWorkspace}, using cwd`);
    workspaceDir = process.cwd();
  } else if (rawWorkspace) {
    workspaceDir = rawWorkspace;
  }
  
  if (workspaceDir) {
    serverLog.info(`Workspace: ${workspaceDir}`);
  }
}

/**
 * Print a formatted startup summary box (ASCII-safe for all terminals)
 */
function printStartupSummary(config, cacheSize, processorDesc) {
  const version = packageJson.version;
  const modelShort = config.embeddingModel.split('/').pop().slice(-28);
  const device = processorDesc.split('(')[0].trim();
  
  const lines = [
    '',
    '+' + '─'.repeat(44) + '+',
    '│  Semantic Search MCP Server v' + version.padEnd(12) + '│',
    '+' + '─'.repeat(44) + '+',
    '│  Device:  ' + device.padEnd(33) + '│',
    '│  Model:   ' + modelShort.padEnd(33) + '│',
    '│  Cached:  ' + (cacheSize + ' chunks').padEnd(33) + '│',
    '+' + '─'.repeat(44) + '+',
    ''
  ];
  
  process.stderr.write(lines.join('\n') + '\n');
}

// Global state
let processor = null;
let cache = null;
let indexer = null;
let hybridSearch = null;
let cacheClearer = null;
let searchStats = null;
let symbolSearch = null;
let config = null;

// Setup MCP server
const server = new McpServer({
  name: "smart-semantic-search-mcp",
  version: packageJson.version
});

// Initialize application
async function initialize() {
  const initStart = Date.now();
  
  // Load configuration with workspace support
  config = await loadConfig(workspaceDir);
  initLogging(config);
  
  // Ensure search directory exists     
  try {
    await fs.access(config.searchDirectory);
  } catch {
    serverLog.error(`Search directory does not exist: ${config.searchDirectory}`);
    process.exit(1);
  }

  // Load AI model with GPU support
  const modelStart = Date.now();
  serverLog.info('Loading embedding model...');
  processor = await createProcessor(config);
  serverLog.withTime(`Model ready: ${processor.getDescription()}`, Date.now() - modelStart);

  // Initialize cache
  cache = new EmbeddingsCache(config);
  await cache.load();

  // Display startup summary box
  printStartupSummary(config, cache.size, processor.getDescription());

  // Initialize feature instances
  indexer = new CodebaseIndexer(processor, cache, config, null);
  hybridSearch = new HybridSearch(processor, cache, config);
  cacheClearer = new CacheClearer(processor, cache, config, indexer);
  searchStats = new SearchStats(cache, config);
  symbolSearch = new SymbolSearch(cache, config);

  // Register tools with McpServer
  registerTools();
  
  serverLog.withTime('Initialization complete', Date.now() - initStart);

  // Start indexing in background (non-blocking)
  // Issue 1 Fix: Track state for introspection via getIndexingState()
  indexer.indexAll().then(() => {
    indexingComplete = true;
    if (config.watchFiles) {
      indexer.setupFileWatcher();
    }
  }).catch(err => {
    indexingComplete = true;  // Completed with error
    indexingError = err;
    serverLog.error(`Background indexing failed: ${err.message}`);
  });
}

// Register all tools with the McpServer using registerTool API
function registerTools() {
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
      const max = maxResults || config?.maxResults || 10;
      const { results, message } = await hybridSearch.search(query, max);
      const formatted = message || hybridSearch.formatResults(results);
      return { content: [{ type: "text", text: formatted }] };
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
      const results = await symbolSearch.search(query, maxResults || 10, symbolTypes);
      const formatted = symbolSearch.formatResults(results);
      return { content: [{ type: "text", text: formatted }] };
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

// Main entry point
async function main() {
  await initialize();
  
  const transport = new StdioServerTransport();
  await server.connect(transport);
  
  serverLog.info(`MCP server ready (${getElapsed()} total)`);
}
// Note: SIGINT/SIGTERM handlers are registered at module level via gracefulShutdown()
main().catch(err => serverLog.error(err.message));
