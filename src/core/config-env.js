/**
 * Configuration Environment Variable Module
 * 
 * Handles parsing of environment variables for configuration overrides.
 */

import { configLog as log } from "../utils/logger.js";

// ============================================================================
// Environment Variable Parsing Helpers
// ============================================================================

/**
 * Parse string environment variable
 * @param {string} key - Environment variable name
 * @param {string[]|null} allowed - Optional allowed values
 * @returns {string|undefined}
 */
export function parseEnvString(key, allowed = null) {
  const value = process.env[key];
  if (value === undefined) return undefined;
  const trimmed = value.trim();
  if (trimmed.length === 0) return undefined;
  if (allowed && !allowed.includes(trimmed)) {
    log.warn(`Invalid ${key}: "${trimmed}", must be one of [${allowed.join(', ')}]`);
    return undefined;
  }
  return trimmed;
}

/**
 * Parse integer environment variable with bounds
 * @param {string} key - Environment variable name  
 * @param {number} min - Minimum allowed value
 * @param {number} max - Maximum allowed value
 * @returns {number|undefined}
 */
export function parseEnvInt(key, min = -Infinity, max = Infinity) {
  const value = process.env[key];
  if (value === undefined) return undefined;
  const num = parseInt(value, 10);
  if (isNaN(num)) {
    log.warn(`Invalid ${key}: "${value}" is not a number`);
    return undefined;
  }
  if (num < min || num > max) {
    log.warn(`Invalid ${key}: ${num} must be between ${min} and ${max}`);
    return undefined;
  }
  return num;
}

/**
 * Parse float environment variable with bounds
 * @param {string} key - Environment variable name  
 * @param {number} min - Minimum allowed value
 * @param {number} max - Maximum allowed value
 * @returns {number|undefined}
 */
export function parseEnvFloat(key, min = -Infinity, max = Infinity) {
  const value = process.env[key];
  if (value === undefined) return undefined;
  const num = parseFloat(value);
  if (isNaN(num)) {
    log.warn(`Invalid ${key}: "${value}" is not a number`);
    return undefined;
  }
  if (num < min || num > max) {
    log.warn(`Invalid ${key}: ${num} must be between ${min} and ${max}`);
    return undefined;
  }
  return num;
}

/**
 * Parse boolean environment variable
 * @param {string} key - Environment variable name
 * @returns {boolean|undefined}
 */
export function parseEnvBoolean(key) {
  const value = process.env[key];
  if (value === undefined) return undefined;
  const lower = value.toLowerCase();
  if (['true', '1', 'yes', 'on'].includes(lower)) return true;
  if (['false', '0', 'no', 'off'].includes(lower)) return false;
  log.warn(`Invalid ${key}: "${value}" is not a boolean`);
  return undefined;
}

/**
 * Parse worker threads (special case: 'auto' or number)
 * @param {string} key - Environment variable name
 * @returns {string|number|undefined}
 */
export function parseEnvWorkers(key) {
  const value = process.env[key];
  if (value === undefined) return undefined;
  const trimmed = value.trim().toLowerCase();
  if (trimmed === 'auto') return 'auto';
  const num = parseInt(trimmed, 10);
  if (isNaN(num) || num < 1 || num > 64) {
    log.warn(`Invalid ${key}: must be 'auto' or number 1-64`);
    return undefined;
  }
  return num;
}

/**
 * Load all environment variable overrides
 * @returns {{overrides: object, overriddenKeys: string[]}} - Object containing valid overrides and list of keys that were overridden
 */
export function loadEnvOverrides() {
  const overrides = {};
  const overriddenKeys = [];
  
  // Boolean flags
  const verbose = parseEnvBoolean('SMART_CODING_VERBOSE');
  if (verbose !== undefined) {
    overrides.verbose = verbose;
    overriddenKeys.push('verbose');
  }
  
  const smartIndexing = parseEnvBoolean('SMART_CODING_SMART_INDEXING');
  if (smartIndexing !== undefined) {
    overrides.smartIndexing = smartIndexing;
    overriddenKeys.push('smartIndexing');
  }
  
  const watchFiles = parseEnvBoolean('SMART_CODING_WATCH_FILES');
  if (watchFiles !== undefined) {
    overrides.watchFiles = watchFiles;
    overriddenKeys.push('watchFiles');
  }
  
  // Integer values with bounds
  const batchSize = parseEnvInt('SMART_CODING_BATCH_SIZE', 1, 1000);
  if (batchSize !== undefined) {
    overrides.batchSize = batchSize;
    overriddenKeys.push('batchSize');
  }
  
  const maxFileSize = parseEnvInt('SMART_CODING_MAX_FILE_SIZE', 1024, 104857600);
  if (maxFileSize !== undefined) {
    overrides.maxFileSize = maxFileSize;
    overriddenKeys.push('maxFileSize');
  }
  
  const maxResults = parseEnvInt('SMART_CODING_MAX_RESULTS', 1, 100);
  if (maxResults !== undefined) {
    overrides.maxResults = maxResults;
    overriddenKeys.push('maxResults');
  }
  
  // Float values with bounds
  const semanticWeight = parseEnvFloat('SMART_CODING_SEMANTIC_WEIGHT', 0, 1);
  if (semanticWeight !== undefined) {
    overrides.semanticWeight = semanticWeight;
    overriddenKeys.push('semanticWeight');
  }
  
  const exactMatchBoost = parseEnvFloat('SMART_CODING_EXACT_MATCH_BOOST', 0, Infinity);
  if (exactMatchBoost !== undefined) {
    overrides.exactMatchBoost = exactMatchBoost;
    overriddenKeys.push('exactMatchBoost');
  }
  
  // String values
  const embeddingModel = parseEnvString('SMART_CODING_EMBEDDING_MODEL');
  if (embeddingModel !== undefined) {
    overrides.embeddingModel = embeddingModel;
    overriddenKeys.push('embeddingModel');
  }
  
  // Worker threads (special case: 'auto' or number)
  const workerThreads = parseEnvWorkers('SMART_CODING_WORKER_THREADS');
  if (workerThreads !== undefined) {
    overrides.workerThreads = workerThreads;
    overriddenKeys.push('workerThreads');
  }
  
  return { overrides, overriddenKeys };
}
