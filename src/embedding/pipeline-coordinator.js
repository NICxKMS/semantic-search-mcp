/**
 * PipelineCoordinator - Coordinates tokenization and inference stages
 * 
 * Part of ADR-002: GPU Pipeline Decoupling
 * 
 * This coordinator implements pipeline parallelism by overlapping:
 * - CPU tokenization of batch N+1
 * - GPU inference of batch N
 * 
 * This overlap increases GPU utilization from ~40% to 70-85% by eliminating
 * idle time between batches where the GPU waits for tokenization.
 * 
 * Architecture:
 * ```
 * Time →
 * CPU: [Tok B0][Tok B1][Tok B2][Tok B3]...
 * GPU:        [Inf B0][Inf B1][Inf B2]...
 * ```
 * 
 * With prefetchDepth=2, batches 0 and 1 are tokenized before inference starts,
 * ensuring the GPU always has work ready.
 */

import { TokenizationStage } from './tokenization-stage.js';
import { InferenceStage } from './inference-stage.js';
import { gpuLog as log } from '../utils/logger.js';

/**
 * Coordinates tokenization and inference with pipeline overlap
 */
export class PipelineCoordinator {
  /**
   * @param {object} tokenizer - HuggingFace tokenizer instance
   * @param {object} model - HuggingFace model instance  
   * @param {object} options - Configuration options
   * @param {number} [options.prefetchDepth=2] - Number of batches to pre-tokenize
   * @param {string} [options.pooling='mean'] - Pooling strategy for embeddings
   * @param {number} [options.maxLength=512] - Maximum sequence length
   * @param {number} [options.embeddingDimension] - Target dimension for Matryoshka truncation
   * @param {boolean} [options.verbose=false] - Enable verbose logging
   */
  constructor(tokenizer, model, options = {}) {
    if (!tokenizer) {
      throw new Error('PipelineCoordinator requires a tokenizer instance');
    }
    if (!model) {
      throw new Error('PipelineCoordinator requires a model instance');
    }
    
    this.prefetchDepth = options.prefetchDepth || 2;
    this.verbose = options.verbose || false;
    
    // Create stage instances
    this.tokenStage = new TokenizationStage(tokenizer, {
      maxLength: options.maxLength || 512,
      verbose: options.verbose
    });
    
    this.inferStage = new InferenceStage(model, {
      pooling: options.pooling || 'mean',
      normalize: true,
      embeddingDimension: options.embeddingDimension,
      verbose: options.verbose
    });
    
    // Queue for pre-tokenized batches
    // Each index holds a Promise<tokenized> for that batch
    this.tokenQueue = [];
    
    // Stats for monitoring pipeline efficiency
    this.stats = {
      batchesProcessed: 0,
      totalTimeMs: 0,
      overlapTimeMs: 0,  // Time saved by overlapping
      pipelineEfficiency: 0  // Ratio of overlap time to total time
    };
  }

  /**
   * Process multiple batches with pipeline overlap
   * 
   * @param {string[][]} batches - Array of text batches
   * @returns {Promise<{vector: Float32Array, norm: number}[][]>} Embeddings per batch
   */
  async processBatches(batches) {
    if (!batches || batches.length === 0) {
      return [];
    }

    const startTime = performance.now();
    const results = [];
    
    // Reset token queue for this processing run
    this.tokenQueue = new Array(batches.length);
    
    // Start prefetching first N batches (async, non-blocking)
    const prefetchCount = Math.min(this.prefetchDepth, batches.length);
    for (let i = 0; i < prefetchCount; i++) {
      this._prefetchTokenize(batches[i], i);
    }

    if (this.verbose) {
      log.debug(`[PipelineCoordinator] Processing ${batches.length} batches (prefetchDepth: ${this.prefetchDepth})`);
    }

    // Process batches with pipeline overlap
    for (let i = 0; i < batches.length; i++) {
      // While GPU runs batch i, prefetch tokenize batch i+prefetchDepth
      const nextBatchIdx = i + this.prefetchDepth;
      if (nextBatchIdx < batches.length) {
        this._prefetchTokenize(batches[nextBatchIdx], nextBatchIdx);
      }

      // Wait for tokenized batch i (should be ready due to prefetch)
      const tokenized = await this.tokenQueue[i];
      
      // Run inference on GPU
      const embeddings = await this.inferStage.infer(tokenized);
      results.push(embeddings);

      if (this.verbose && (i + 1) % 10 === 0) {
        log.debug(`[PipelineCoordinator] Processed ${i + 1}/${batches.length} batches`);
      }
    }

    // Update stats
    const elapsed = performance.now() - startTime;
    this.stats.batchesProcessed += batches.length;
    this.stats.totalTimeMs += elapsed;
    
    // Estimate overlap efficiency
    const tokenStats = this.tokenStage.getStats();
    const inferStats = this.inferStage.getStats();
    if (tokenStats.totalTimeMs > 0 && inferStats.totalTimeMs > 0) {
      // In serial mode: total = tokenTime + inferTime
      // In pipeline mode: total ≈ inferTime (tokenization overlaps)
      const serialTime = tokenStats.totalTimeMs + inferStats.totalTimeMs;
      this.stats.overlapTimeMs += Math.max(0, serialTime - elapsed);
      this.stats.pipelineEfficiency = this.stats.overlapTimeMs / this.stats.totalTimeMs;
    }

    return results;
  }

  /**
   * Start tokenization for a batch asynchronously (non-blocking)
   * 
   * @param {string[]} batch - Text batch to tokenize
   * @param {number} index - Batch index
   * @private
   */
  _prefetchTokenize(batch, index) {
    // Store the promise (not awaited) - tokenization starts immediately
    this.tokenQueue[index] = this.tokenStage.tokenize(batch);
  }

  /**
   * Get combined pipeline statistics
   * @returns {object} Statistics from all stages
   */
  getStats() {
    return {
      pipeline: { ...this.stats },
      tokenization: this.tokenStage.getStats(),
      inference: this.inferStage.getStats()
    };
  }

  /**
   * Reset all statistics
   */
  resetStats() {
    this.stats = {
      batchesProcessed: 0,
      totalTimeMs: 0,
      overlapTimeMs: 0,
      pipelineEfficiency: 0
    };
    this.tokenStage.resetStats();
    this.inferStage.resetStats();
  }

  /**
   * Get the underlying tokenization stage
   * @returns {TokenizationStage}
   */
  getTokenizationStage() {
    return this.tokenStage;
  }

  /**
   * Get the underlying inference stage
   * @returns {InferenceStage}
   */
  getInferenceStage() {
    return this.inferStage;
  }
}
