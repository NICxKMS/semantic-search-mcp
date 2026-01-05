/**
 * MCP Server Module
 * 
 * Main server initialization and lifecycle management.
 * Orchestrates all components and handles startup/shutdown.
 * 
 * @module server
 */

// Suppress ONNX Runtime C++ logs
process.env.ORT_LOGGING_LEVEL = 'ERROR';

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import fs from "fs/promises";

import { serverLog, initLogging, getElapsed } from "./utils/logger.js";
import { ServiceFactory } from "./core/service-factory.js";
import { RateLimiter } from "./core/rate-limiter.js";
import { setupShutdown } from "./core/shutdown.js";
import { parseArgs, printStartupSummary, getVersion } from "./cli.js";
import { registerTools } from "./tools/registry.js";

// ============================================================================
// Global State
// ============================================================================

/** @type {Object|null} Embedding processor */
let processor = null;
/** @type {Object|null} Embeddings cache */
let cache = null;
/** @type {Object|null} Codebase indexer */
let indexer = null;
/** @type {Object|null} Hybrid search instance */
let hybridSearch = null;
/** @type {Object|null} Cache clearer tool */
let cacheClearer = null;
/** @type {Object|null} Search stats tool */
let searchStats = null;
/** @type {Object|null} Symbol search instance */
let symbolSearch = null;
/** @type {Object|null} Configuration object */
let config = null;
/** @type {Object|null} MCP server instance */
let server = null;

// Indexing state tracking for introspection
let indexingComplete = false;
let indexingError = null;

/**
 * Gets the current background indexing state.
 * Useful for monitoring indexing progress or detecting errors.
 * 
 * @returns {{ complete: boolean, error: Error|null }} Indexing state object
 * @example
 * const { complete, error } = getIndexingState();
 * if (complete && !error) {
 *   console.log('Ready for search');
 * }
 */
export function getIndexingState() {
  return { complete: indexingComplete, error: indexingError };
}

// ============================================================================
// Server Initialization
// ============================================================================

/**
 * Creates and configures the MCP server instance.
 * Sets up the server with name and version from package.json.
 * 
 * @returns {McpServer} Configured MCP server instance
 */
export function createServer() {
  server = new McpServer({
    name: "smart-semantic-search-mcp",
    version: getVersion()
  });
  return server;
}

/**
 * Initializes all application components.
 * Loads config, creates services, sets up shutdown handlers.
 * Exits process if search directory doesn't exist.
 * 
 * @param {string|null} workspaceDir - Workspace directory from CLI args
 * @returns {Promise<Object>} All initialized services and rate limiters
 * @throws {Error} If embedding model fails to load
 */
export async function initialize(workspaceDir) {
  const initStart = Date.now();
  
  // Create service factory with workspace directory
  const factory = new ServiceFactory({ workspaceDir });
  
  // Load configuration
  config = await factory.getConfig();
  
  // Log any configuration warnings
  const warnings = factory.getConfigWarnings();
  if (warnings.length > 0) {
    for (const warning of warnings) {
      serverLog.warn(`Config: ${warning}`);
    }
  }
  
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
  processor = await factory.createEmbeddingProcessor();
  serverLog.withTime(`Model ready: ${processor.getDescription()}`, Date.now() - modelStart);

  // Initialize cache
  cache = await factory.createCache();

  // Display startup summary box
  printStartupSummary(config, cache.size, processor.getDescription());

  // Initialize feature instances using factory
  indexer = await factory.createIndexer(processor, cache, null);
  hybridSearch = await factory.createSearch(processor, cache);
  cacheClearer = await factory.createCacheClearer(processor, cache, indexer);
  searchStats = await factory.createSearchStats(cache);
  symbolSearch = await factory.createSymbolSearch(cache);

  // Create rate limiters
  const { searchRateLimiter, indexRateLimiter } = factory.createRateLimiters();

  // Setup graceful shutdown
  setupShutdown({ indexer, cache });

  serverLog.withTime('Initialization complete', Date.now() - initStart);

  return {
    config,
    processor,
    cache,
    indexer,
    hybridSearch,
    cacheClearer,
    searchStats,
    symbolSearch,
    searchRateLimiter,
    indexRateLimiter
  };
}

/**
 * Starts background indexing of the codebase.
 * Non-blocking - returns immediately while indexing runs async.
 * Sets up file watcher after indexing completes if enabled.
 * Updates indexing state accessible via getIndexingState().
 */
export function startBackgroundIndexing() {
  // Start indexing in background (non-blocking)
  // Track state for introspection via getIndexingState()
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

/**
 * Main entry point - initializes and starts the MCP server.
 * Parses CLI args, creates server, initializes components,
 * registers tools, connects transport, and starts indexing.
 * 
 * @example
 * // Start server from CLI
 * // node dist/server.js --workspace=/my/project
 * main();
 */
export async function main() {
  // Parse CLI arguments
  const { workspaceDir } = parseArgs();
  
  // Create MCP server
  createServer();
  
  // Initialize all components
  const deps = await initialize(workspaceDir);
  
  // Register MCP tools
  registerTools(server, deps);
  
  // Connect transport
  const transport = new StdioServerTransport();
  await server.connect(transport);
  
  serverLog.info(`MCP server ready (${getElapsed()} total)`);
  
  // Start background indexing
  startBackgroundIndexing();
}

// Re-export RateLimiter for backward compatibility
export { RateLimiter };
