/**
 * Centralized Messages Module
 * 
 * Provides consistent error messages, log messages, and warnings.
 * Supports parameterized messages via functions for dynamic content.
 * 
 * @module core/messages
 * 
 * @example
 * import { ERRORS, LOG_MESSAGES, WARNINGS } from './messages.js';
 * 
 * // Static message
 * throw new Error(ERRORS.SEARCH_EMPTY_QUERY);
 * 
 * // Parameterized message
 * console.log(LOG_MESSAGES.INDEX_COMPLETE(100, 500, '2.5s'));
 */

/**
 * Error messages for user-facing errors.
 * Static strings or functions returning formatted strings.
 * @type {Object.<string, string|Function>}
 */
export const ERRORS = {
  // Config errors
  CONFIG_INVALID: 'Invalid configuration provided',
  CONFIG_MISSING_WORKSPACE: 'Workspace directory is required',
  
  // File errors
  FILE_NOT_FOUND: (path) => `File not found: ${path}`,
  FILE_TOO_LARGE: (path, size, max) => `File too large: ${path} (${size} > ${max} bytes)`,
  
  // Search errors
  SEARCH_EMPTY_QUERY: 'Search query cannot be empty',
  SEARCH_RATE_LIMITED: 'Search rate limit exceeded. Please try again later.',
  
  // Index errors
  INDEX_IN_PROGRESS: 'Indexing is already in progress',
  INDEX_ABORTED: 'Indexing was aborted',
  
  // Cache errors  
  CACHE_CORRUPTED: 'Cache file is corrupted',
  CACHE_VERSION_MISMATCH: (expected, actual) => `Cache version mismatch: expected ${expected}, got ${actual}`,
};

/**
 * Log messages for internal logging.
 * Static strings or functions returning formatted strings.
 * @type {Object.<string, string|Function>}
 */
export const LOG_MESSAGES = {
  // Startup
  SERVER_STARTING: 'MCP server starting...',
  SERVER_READY: (elapsed) => `MCP server ready (${elapsed} total)`,
  MODEL_LOADING: 'Loading embedding model...',
  MODEL_READY: (device, elapsed) => `Model ready: ${device} (${elapsed})`,
  
  // Indexing
  INDEX_STARTING: (dir) => `Starting optimized indexing in ${dir}...`,
  INDEX_COMPLETE: (files, chunks, elapsed) => `Indexed ${files} files, ${chunks} chunks (${elapsed})`,
  INDEX_ABORTED: 'Indexing aborted by user',
  
  // Cache
  CACHE_LOADED: (count, format) => `Loaded ${count} cached embeddings (${format})`,
  CACHE_SAVING: 'Saving cache snapshot...',
  CACHE_SAVED: 'Cache snapshot saved',
  
  // File watcher
  WATCHER_ENABLED: 'File watcher enabled for incremental indexing',
  WATCHER_DISABLED: 'File watcher disabled',
  FILE_CHANGED: (path) => `File changed: ${path}`,
};

/**
 * Warning messages for non-fatal issues.
 * Static strings or functions returning formatted strings.
 * @type {Object.<string, string|Function>}
 */
export const WARNINGS = {
  DEPRECATED_OPTION: (opt, replacement) => 
    `DEPRECATED: ${opt} is no longer used${replacement ? ` - use ${replacement}` : ''}`,
  UNKNOWN_FILE_TYPE: (ext) => `Unknown file type: ${ext}`,
  FALLBACK_CHUNKING: (file) => `Using fallback chunking for: ${file}`,
};
