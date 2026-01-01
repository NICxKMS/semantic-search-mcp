/**
 * Indexing Module Index
 * 
 * Re-exports indexing components including the main orchestrator
 * and all extracted specialized classes for SRP compliance.
 */

// Main orchestrator
export { CodebaseIndexer } from './indexer.js';

// Extracted components (SRP refactoring)
export { WorkerPool } from './worker-pool.js';
export { FileDiscovery } from './file-discovery.js';
export { FileChangeDetector } from './file-change-detector.js';
export { FileWatcher } from './file-watcher.js';
export { ProgressReporter } from './progress-reporter.js';
