/**
 * Core Module Index
 * 
 * Re-exports core infrastructure components.
 */

export { loadConfig, getConfig, DEFAULT_CONFIG } from './config.js';
export { EmbeddingsCache } from './cache.js';
export { WalManager, WAL_ENTRY_TYPES } from './wal-manager.js';
export { CacheSerializer } from './cache-serializer.js';
export { VectorStore } from './vector-store.js';
