/**
 * Worker Pool Module
 * 
 * Manages worker thread lifecycle for parallel embedding processing.
 * Handles batch distribution, timeout/retry logic, and cleanup.
 */

import path from "path";
import fs from "fs";
import os from "os";
import { Worker } from "worker_threads";
import { fileURLToPath } from "url";
import { indexerLog as log } from "../utils/logger.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Timeout constants (in milliseconds)
const WORKER_INIT_TIMEOUT_MS = 120000;  // 2 minutes for worker initialization
const WORKER_BATCH_TIMEOUT_MS = 300000; // 5 minutes per batch processing

/**
 * Find worker.js file across different contexts (source, bundled, global install)
 * @returns {string|null}
 */
function findWorkerPath() {
  const candidates = [
    // Source: when running from src/indexing/worker-pool.js
    path.join(__dirname, "../embedding/worker.js"),
    // Bundled: worker might be in same directory as bundle
    path.join(__dirname, "worker.js"),
    // Bundled: worker might be relative to dist
    path.join(__dirname, "embedding", "worker.js"),
  ];
  
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  
  return null;
}

/**
 * Manages a pool of worker threads for parallel embedding processing.
 * Handles initialization, batch distribution, and graceful shutdown.
 */
export class WorkerPool {
  /**
   * @param {Object} config - Configuration object
   * @param {string} config.embeddingModel - Model name for workers
   * @param {string|number} config.workerThreads - 'auto' or number of workers
   * @param {string} [config.device] - Device type (cpu, cuda, etc.)
   * @param {boolean} [config.verbose] - Enable verbose logging
   */
  constructor(config) {
    this.config = config;
    this.workers = [];
    this.workerReady = [];
    this._initialized = false;
  }

  /**
   * Check if worker pool is available and has active workers
   * @returns {boolean}
   */
  get isAvailable() {
    return this._initialized && this.workers.length > 0;
  }

  /**
   * Get the number of active workers
   * @returns {number}
   */
  get workerCount() {
    return this.workers.length;
  }

  /**
   * Initialize worker thread pool for parallel embedding.
   * Skips initialization when GPU is active or single CPU.
   * @returns {Promise<void>}
   */
  async initialize() {
    // Skip workers when GPU is active - GPU is 3-5× faster than parallel CPU workers
    if (this.config.device && this.config.device !== 'cpu') {
      log.info(`GPU mode (${this.config.device}) - using main thread embedder`);
      this._initialized = true;
      return;
    }

    const numWorkers = this.config.workerThreads === "auto" 
      ? Math.max(1, os.cpus().length - 1) 
      : (this.config.workerThreads || 1);

    // Only use workers if we have more than 1 CPU
    if (numWorkers <= 1) {
      log.info("Single-threaded mode (1 CPU detected)");
      this._initialized = true;
      return;
    }

    // Find worker file (handles source, bundled, global install contexts)
    const workerPath = findWorkerPath();
    if (!workerPath) {
      log.info("Worker file not found, falling back to single-threaded mode");
      this._initialized = true;
      return;
    }

    if (this.config.verbose) {
      log.info(`Worker config: workerThreads=${this.config.workerThreads}, resolved to ${numWorkers}`);
      log.info(`Worker path: ${workerPath}`);
    }

    log.info(`Initializing ${numWorkers} worker threads...`);
    
    for (let i = 0; i < numWorkers; i++) {
      try {
        const worker = new Worker(workerPath, {
          workerData: { 
            embeddingModel: this.config.embeddingModel,
            dtype: this.config.dtype,
            verbose: this.config.verbose
          }
        });

        const readyPromise = new Promise((resolve, reject) => {
          const timeout = setTimeout(() => reject(new Error("Worker init timeout")), WORKER_INIT_TIMEOUT_MS);
          
          worker.once("message", (msg) => {
            clearTimeout(timeout);
            if (msg.type === "ready") {
              resolve(worker);
            } else if (msg.type === "error") {
              reject(new Error(msg.error));
            }
          });
          
          worker.once("error", (err) => {
            clearTimeout(timeout);
            reject(err);
          });
        });

        this.workers.push(worker);
        this.workerReady.push(readyPromise);
      } catch (err) {
        log.info(`Failed to create worker ${i}: ${err.message}`);
      }
    }

    // Wait for all workers to be ready
    try {
      await Promise.all(this.workerReady);
      log.info(`${this.workers.length} workers ready`);
      if (this.config.verbose) {
        log.info(`Each worker loaded model: ${this.config.embeddingModel}`);
      }
      this._initialized = true;
    } catch (err) {
      log.info(`Worker initialization failed: ${err.message}, falling back to single-threaded`);
      this.terminate();
    }
  }

  /**
   * Terminate all worker threads and clean up resources.
   */
  terminate() {
    for (const worker of this.workers) {
      worker.postMessage({ type: "shutdown" });
    }
    this.workers = [];
    this.workerReady = [];
    this._initialized = false;
  }

  /**
   * Process chunks using worker thread pool with timeout and error recovery.
   * Returns structured results with success/failure tracking.
   * 
   * @param {Array<Object>} allChunks - Chunks to process
   * @param {Object} processor - Fallback processor for failed batches
   * @returns {Promise<Array<Object>>} Processed results
   */
  async processChunks(allChunks, processor) {
    if (this.workers.length === 0) {
      // Fallback to processor
      return processor.processChunks(allChunks);
    }

    const results = [];
    const chunkSize = Math.ceil(allChunks.length / this.workers.length);
    const workerPromises = [];

    if (this.config.verbose) {
      log.info(`Distributing ${allChunks.length} chunks across ${this.workers.length} workers (~${chunkSize} chunks each)`);
    }

    for (let i = 0; i < this.workers.length; i++) {
      const workerChunks = allChunks.slice(i * chunkSize, (i + 1) * chunkSize);
      if (workerChunks.length === 0) continue;

      if (this.config.verbose) {
        log.info(`Worker ${i}: processing ${workerChunks.length} chunks`);
      }

      const promise = this._processWorkerBatch(i, workerChunks);
      workerPromises.push(promise);
    }

    // Wait for all workers with error recovery
    const workerResults = await Promise.all(workerPromises);
    
    // Collect results and identify failed chunks that need retry
    const failedChunks = [];
    for (let i = 0; i < workerResults.length; i++) {
      const result = workerResults[i];
      if (!result.failed && result.results.length > 0) {
        results.push(...result.results);
      } else if (result.failed && result.chunks && result.chunks.length > 0) {
        // Worker failed or timed out, need to retry these chunks
        failedChunks.push(...result.chunks);
        if (result.error) {
          log.debug(`Worker batch ${i} failed: ${result.error}`);
        }
      }
    }

    // Retry failed chunks with single-threaded fallback
    if (failedChunks.length > 0) {
      log.info(`Retrying ${failedChunks.length} chunks with processor fallback...`);
      const retryResults = await processor.processChunks(failedChunks);
      results.push(...retryResults);
    }

    return results;
  }

  /**
   * Process a batch of chunks on a single worker with timeout handling.
   * @private
   * @param {number} workerIndex - Index of the worker
   * @param {Array<Object>} workerChunks - Chunks to process
   * @returns {Promise<Object>} Structured result with success/failure info
   */
  _processWorkerBatch(workerIndex, workerChunks) {
    return new Promise((resolve) => {
      const worker = this.workers[workerIndex];
      const batchId = `batch-${workerIndex}-${Date.now()}`;
      let cleanedUp = false;
      
      /**
       * Issue 2 Fix: Unified cleanup() function to prevent event listener leaks.
       * Called in all exit paths: success, error, timeout.
       * Uses cleanedUp flag to ensure cleanup only runs once.
       */
      const cleanup = () => {
        if (cleanedUp) return;
        cleanedUp = true;
        clearTimeout(timeout);
        worker.off("message", handler);
        worker.off("error", errorHandler);
      };
      
      // Timeout handler
      const timeout = setTimeout(() => {
        cleanup();
        log.info(`Worker ${workerIndex} timed out, falling back to single-threaded for this batch`);
        resolve({ results: [], failed: true, error: 'timeout', chunks: workerChunks });
      }, WORKER_BATCH_TIMEOUT_MS);

      const handler = (msg) => {
        if (msg.batchId === batchId) {
          cleanup();
          if (msg.type === "results") {
            resolve({ results: msg.results, failed: false, error: null, chunks: workerChunks });
          } else if (msg.type === "error") {
            log.info(`Worker ${workerIndex} error: ${msg.error}`);
            resolve({ results: [], failed: true, error: msg.error, chunks: workerChunks });
          }
        }
      };

      // Handle worker crash
      const errorHandler = (err) => {
        cleanup();
        log.info(`Worker ${workerIndex} crashed: ${err.message}`);
        resolve({ results: [], failed: true, error: err.message, chunks: workerChunks });
      };
      worker.once("error", errorHandler);

      worker.on("message", handler);
      worker.postMessage({ type: "process", chunks: workerChunks, batchId });
    });
  }
}
