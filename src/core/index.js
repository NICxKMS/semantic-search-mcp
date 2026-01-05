/**
 * Core Module Index
 * 
 * Re-exports core infrastructure components.
 * 
 * @module core
 */

export { loadConfig, getConfig, DEFAULT_CONFIG, SCHEMA } from './config.js';
export { EmbeddingsCache } from './cache.js';
export { WalManager, WAL_ENTRY_TYPES } from './wal-manager.js';
export { CacheSerializer } from './cache-serializer.js';
export { VectorStore } from './vector-store.js';
export * from './constants.js';
export { ErrorCodes, AppError, wrapError, isErrorCode } from './errors.js';
export { ServiceFactory, createServiceFactory } from './service-factory.js';
export { ERRORS, LOG_MESSAGES, WARNINGS } from './messages.js';
