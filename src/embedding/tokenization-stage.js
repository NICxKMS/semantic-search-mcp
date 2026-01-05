/**
 * TokenizationStage - Asynchronous tokenization for pipeline decoupling
 * 
 * Part of ADR-002: GPU Pipeline Decoupling
 * 
 * This stage pre-tokenizes text batches asynchronously, allowing the CPU
 * to prepare the next batch while the GPU processes the current one.
 * This overlap increases GPU utilization from ~40% to 70-85%.
 * 
 * Key features:
 * - Returns ONNX Runtime tensors directly ('ort' return type)
 * - Supports padding and truncation for batched inference
 * - Thread-safe tokenization with promise-based API
 */

import { gpuLog as log } from '../utils/logger.js';

/**
 * Tokenization stage for pipeline-decoupled embedding
 */
export class TokenizationStage {
  /**
   * @param {object} tokenizer - HuggingFace tokenizer instance
   * @param {object} options - Configuration options
   * @param {number} [options.maxLength=512] - Maximum sequence length
   * @param {boolean} [options.verbose=false] - Enable verbose logging
   */
  constructor(tokenizer, options = {}) {
    if (!tokenizer) {
      throw new Error('TokenizationStage requires a tokenizer instance');
    }
    
    this.tokenizer = tokenizer;
    this.maxLength = options.maxLength || 512;
    this.verbose = options.verbose || false;
    
    // Stats for monitoring
    this.stats = {
      tokensProcessed: 0,
      batchesProcessed: 0,
      totalTimeMs: 0
    };
  }

  /**
   * Tokenize a batch of texts asynchronously
   * 
   * @param {string[]} texts - Array of texts to tokenize
   * @returns {Promise<{input_ids: object, attention_mask: object}>} Tokenized tensors
   */
  async tokenize(texts) {
    if (!texts || texts.length === 0) {
      throw new Error('TokenizationStage.tokenize requires non-empty texts array');
    }

    const startTime = performance.now();
    
    try {
      // Access tokenizer directly with ONNX runtime tensor output
      const result = await this.tokenizer(texts, {
        padding: true,
        truncation: true,
        max_length: this.maxLength,
        return_tensors: 'ort'  // Direct ONNX runtime tensors for GPU
      });

      // Update stats
      const elapsed = performance.now() - startTime;
      this.stats.tokensProcessed += texts.length;
      this.stats.batchesProcessed++;
      this.stats.totalTimeMs += elapsed;

      if (this.verbose) {
        log.debug(`[TokenizationStage] Tokenized ${texts.length} texts in ${elapsed.toFixed(1)}ms`);
      }

      return result;  // {input_ids, attention_mask}
    } catch (error) {
      log.error(`[TokenizationStage] Tokenization failed: ${error.message}`);
      throw error;
    }
  }

  /**
   * Get tokenization statistics
   * @returns {object} Statistics object
   */
  getStats() {
    return {
      ...this.stats,
      avgTimePerBatch: this.stats.batchesProcessed > 0 
        ? this.stats.totalTimeMs / this.stats.batchesProcessed 
        : 0
    };
  }

  /**
   * Reset statistics
   */
  resetStats() {
    this.stats = {
      tokensProcessed: 0,
      batchesProcessed: 0,
      totalTimeMs: 0
    };
  }
}
