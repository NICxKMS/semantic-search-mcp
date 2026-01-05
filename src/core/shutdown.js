/**
 * Graceful Shutdown Module
 * 
 * Handles process shutdown signals and ensures clean resource cleanup.
 * Uses dependency injection for testability.
 * 
 * @module core/shutdown
 */

import { serverLog } from '../utils/logger.js';

/** @type {boolean} Flag indicating if shutdown is in progress */
let isShuttingDown = false;

/**
 * Checks if a graceful shutdown is currently in progress.
 * Use this to avoid starting new operations during shutdown.
 * 
 * @returns {boolean} True if shutdown has been initiated
 */
export function getShutdownState() {
  return isShuttingDown;
}

/**
 * Manually sets the shutdown state.
 * Primarily for testing purposes to reset state between tests.
 * 
 * @param {boolean} state - New shutdown state
 */
export function setShutdownState(state) {
  isShuttingDown = state;
}

/**
 * Creates a graceful shutdown handler with the given dependencies.
 * The handler cleans up file watchers, terminates workers, and flushes cache.
 * 
 * @param {Object} deps - Dependencies for cleanup
 * @param {Object} [deps.indexer] - CodebaseIndexer instance with watcher and workers
 * @param {Object} [deps.cache] - EmbeddingsCache instance with flushPendingSave method
 * @returns {Function} Async shutdown handler that accepts a signal name
 * @example
 * const handler = createShutdownHandler({ indexer, cache });
 * process.on('SIGTERM', () => handler('SIGTERM'));
 */
export function createShutdownHandler(deps) {
  const { indexer, cache } = deps;

  /**
   * Graceful shutdown handler.
   * @param {string} signal - Signal name (e.g., 'SIGTERM', 'SIGINT')
   */
  return async function gracefulShutdown(signal) {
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
  };
}

/**
 * Sets up shutdown signal handlers for SIGTERM and SIGINT.
 * Automatically registers handlers with process event emitter.
 * 
 * @param {Object} deps - Dependencies for shutdown handler
 * @param {Object} [deps.indexer] - CodebaseIndexer instance
 * @param {Object} [deps.cache] - EmbeddingsCache instance
 * @returns {Function} The created shutdown handler (for testing)
 * @example
 * // In server initialization
 * setupShutdown({ indexer, cache });
 * // Now Ctrl+C and SIGTERM will trigger graceful shutdown
 */
export function setupShutdown(deps) {
  const shutdownHandler = createShutdownHandler(deps);
  
  process.on('SIGTERM', () => shutdownHandler('SIGTERM'));
  process.on('SIGINT', () => shutdownHandler('SIGINT'));
  
  return shutdownHandler;
}
