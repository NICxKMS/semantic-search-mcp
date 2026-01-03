/**
 * Async Batch Queue
 * 
 * Enables parallel batch processing with concurrency control while maintaining
 * result order. Designed for GPU embedding where batch preparation can overlap
 * with GPU execution to improve throughput by 15-20%.
 * 
 * Features:
 * - Configurable concurrency (default: 2 batches in-flight)
 * - Preserves result order via index tracking
 * - Graceful error handling per batch
 * - Debug logging for batch overlap analysis
 */

import { gpuLog as log } from './logger.js';

/**
 * @typedef {Object} QueuedOperation
 * @property {Function} operation - Async operation to execute
 * @property {number} index - Original index for ordering
 * @property {Function} resolve - Promise resolver
 * @property {Function} reject - Promise rejecter
 */

export class AsyncBatchQueue {
  /**
   * @param {number} concurrency - Max operations in-flight simultaneously
   */
  constructor(concurrency = 2) {
    this.concurrency = Math.max(1, concurrency);
    /** @type {QueuedOperation[]} */
    this.queue = [];
    this.running = 0;
    /** @type {Map<number, {result?: any, error?: Error}>} */
    this.results = new Map();
    this.highestIndex = -1;
    this.allEnqueued = false;
    /** @private @type {Function|null} - Resolver for flush() promise */
    this._flushResolver = null;
  }

  /**
   * Enqueue an operation for execution
   * Starts immediately if under concurrency limit
   * 
   * @param {Function} operation - Async function to execute
   * @param {number} index - Index for result ordering
   * @returns {Promise} Resolves when this operation completes
   */
  enqueue(operation, index) {
    this.highestIndex = Math.max(this.highestIndex, index);
    
    return new Promise((resolve, reject) => {
      this.queue.push({ operation, index, resolve, reject });
      this._tryRunNext();
    });
  }

  /**
   * Try to start the next queued operation if under concurrency limit
   * @private
   */
  _tryRunNext() {
    while (this.running < this.concurrency && this.queue.length > 0) {
      const item = this.queue.shift();
      if (!item) break;
      
      this.running++;
      log.debug(`Starting batch ${item.index + 1} (${this.running} in-flight)`);
      
      this._executeOperation(item);
    }
  }

  /**
   * Execute a single operation and handle completion
   * @private
   * @param {QueuedOperation} item
   */
  async _executeOperation(item) {
    const { operation, index, resolve, reject } = item;
    
    try {
      const result = await operation();
      this.results.set(index, { result });
      log.debug(`Completed batch ${index + 1}`);
      resolve(result);
    } catch (error) {
      this.results.set(index, { error });
      log.debug(`Batch ${index + 1} failed: ${error.message}`);
      // Don't reject - we handle errors in flush() to preserve other results
      resolve(undefined);
    } finally {
      this.running--;
      this._tryRunNext();
      
      // FIX P1.1: Notify flush() when all operations complete (no more spin-wait!)
      if (this.allEnqueued && this.running === 0 && this.queue.length === 0) {
        this._notifyFlushComplete();
      }
    }
  }

  /**
   * Notify that all queued operations have completed
   * @private
   */
  _notifyFlushComplete() {
    if (this._flushResolver) {
      const resolver = this._flushResolver;
      this._flushResolver = null;
      resolver();
    }
  }

  /**
   * Collect results in order after all operations complete
   * @private
   */
  _collectResults() {
    const orderedResults = [];
    const errors = new Map();
    
    for (let i = 0; i <= this.highestIndex; i++) {
      const entry = this.results.get(i);
      if (!entry) {
        // Should not happen, but handle gracefully
        errors.set(i, new Error(`Missing result for batch ${i}`));
        orderedResults.push(null);
      } else if (entry.error) {
        errors.set(i, entry.error);
        orderedResults.push(null);
      } else {
        orderedResults.push(entry.result);
      }
    }
    
    return { results: orderedResults, errors };
  }

  /**
   * Mark that all operations have been enqueued and wait for completion
   * Returns results in original index order
   * 
   * FIX P1.1: Uses promise-based completion instead of spin-wait polling
   * 
   * @returns {Promise<{results: any[], errors: Map<number, Error>}>}
   */
  async flush() {
    this.allEnqueued = true;
    
    // If already complete, return immediately
    if (this.running === 0 && this.queue.length === 0) {
      return this._collectResults();
    }
    
    // Wait for completion notification (no more spin-wait!)
    await new Promise(resolve => {
      this._flushResolver = resolve;
    });
    
    return this._collectResults();
  }

  /**
   * Enqueue all operations and flush in one call
   * Convenience method for simpler usage pattern
   * 
   * @param {Function[]} operations - Array of async operations
   * @returns {Promise<{results: any[], errors: Map<number, Error>}>}
   */
  async processAll(operations) {
    // Enqueue all operations (don't await individually)
    const enqueuePromises = operations.map((op, index) => 
      this.enqueue(op, index)
    );
    
    // Wait for all to complete via flush
    return this.flush();
  }
}

