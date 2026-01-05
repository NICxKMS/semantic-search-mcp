#!/usr/bin/env node
/**
 * Smart Coding MCP Server Entry Point
 * 
 * Minimal entry point that delegates to the server module.
 * Provides semantic code search capabilities via MCP protocol.
 * 
 * @module index
 */

import { main, getIndexingState, RateLimiter } from './server.js';

// Re-export for backward compatibility
export { getIndexingState, RateLimiter };

// Start the server
main().catch(err => {
  console.error(`Fatal error: ${err.message}`);
  process.exit(1);
});
