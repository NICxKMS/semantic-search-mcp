/**
 * Utils Module Index
 * 
 * Re-exports all utility functions for convenient imports.
 * 
 * @module utils
 */

export { cosineSimilarity, computeVectorNorm, cosineSimilarityWithNorm } from './vector-math.js';
export { hashContent, streamHashFile } from './hash.js';
export { fileExists, directoryExists } from './file-utils.js';
export { 
  createLogger, 
  ProgressBar,
  setLogLevel, 
  getLogLevel, 
  initLogging,
  getElapsed,
  LogLevel,
  serverLog, 
  configLog, 
  indexerLog, 
  searchLog, 
  cacheLog, 
  embeddingLog, 
  gpuLog,
  detectorLog 
} from './logger.js';
export {
  Profiler,
  Stats,
  Timer,
  MemorySnapshot,
  formatBytes,
  formatTime,
  formatMs
} from './profiler.js';
export { AsyncBatchQueue } from './async-queue.js';
