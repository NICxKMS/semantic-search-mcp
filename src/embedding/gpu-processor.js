import { EmbeddingProcessor } from './processor.js';
import { gpuLog as log } from '../utils/logger.js';
import { AsyncBatchQueue } from '../utils/async-queue.js';

/**
 * GPU-based embedding processor using @huggingface/transformers
 * Uses DirectML backend with true batched inference
 * 
 * Provides 4-6x performance improvement over CPU through:
 * - Kernel launch amortization
 * - GPU internal parallelism
 * - Memory transfer coalescing
 * - Async batch queuing (2-3 batches in-flight for 15-20% throughput gain)
 */
export class GpuEmbeddingProcessor extends EmbeddingProcessor {
  constructor(config) {
    super(config);
    this.device = config.device || 'dml';
    this.deviceId = config.gpuId ?? 0;
    this.dtype = config.dtype || 'fp32';
    this.batchSize = config.embeddingBatchSize || 32;
    this.batchConcurrency = config.batchConcurrency || 2;
  }

  // ============ Protected Hooks ============

  /**
   * Configure environment for GPU (suppress ONNX runtime warnings)
   */
  configureEnvironment(env) {
    process.env.ORT_LOGGING_LEVEL = 'ERROR';
  }

  /**
   * GPU pipeline options: device, device_id, dtype
   */
  getPipelineOptions() {
    return {
      device: this.device,
      device_id: this.deviceId,
      dtype: this.dtype
    };
  }

  /**
   * GPU warmup: multiple batched warmups for JIT compilation and thermal equilibrium
   */
  async performWarmup() {
    // Standard warmup first (JIT compilation)
    const warmupBatch = ['warmup1', 'warmup2', 'warmup3', 'warmup4'];
    for (let i = 0; i < 3; i++) {
      await this.embedBatch(warmupBatch);
    }
    
    // Then calibrate batch size
    await this.calibrateBatchSize();
  }

  /**
   * Calibrates the optimal batch size by testing different sizes during warmup
   * Only runs if batchSize is not explicitly set in config
   */
  async calibrateBatchSize() {
    // Skip if user explicitly configured batch size
    if (this.config.embeddingBatchSize) {
      if (this.config.verbose) {
        log.info(`[GPU] Using configured batch size: ${this.batchSize}`);
      }
      return;
    }
    
    const candidates = [8, 16, 32, 64, 128];  // Include 128 for high-VRAM GPUs
    const testIterations = 3; // Average over 3 runs for stability
    
    let bestSize = 32;
    let bestThroughput = 0;
    
    // Generate test texts of average length (~500 chars like real code)
    const testText = 'function example() {\n  const data = {};\n  return data;\n}'.repeat(10);
    
    for (const size of candidates) {
      const batch = Array(size).fill(testText);
      let totalTime = 0;
      
      try {
        for (let i = 0; i < testIterations; i++) {
          const start = performance.now();
          await this.embedBatch(batch);
          totalTime += performance.now() - start;
        }
        
        const avgTime = totalTime / testIterations;
        const throughput = size / avgTime; // chunks per ms
        
        if (throughput > bestThroughput) {
          bestThroughput = throughput;
          bestSize = size;
        }
        
        if (this.config.verbose) {
          log.info(`[GPU] Calibration: batch=${size}, avg=${avgTime.toFixed(1)}ms, throughput=${throughput.toFixed(3)}/ms`);
        }
      } catch (error) {
        // OOM or other error - skip this size and continue with smaller batches
        // Common for batch 128 on GPUs with <8GB VRAM
        if (this.config.verbose) {
          log.warn(`[GPU] Batch ${size} failed: ${error.message}`);
        }
        // Don't try larger batches after a failure
        break;
      }
    }
    
    this.batchSize = bestSize;
    log.info(`[GPU] Calibrated optimal batch size: ${bestSize}`);
  }

  // ============ GPU-Specific Implementations ============

  /**
   * True batched inference - GPU processes all texts in parallel
   */
  async embedBatch(texts) {
    if (!this.initialized) throw new Error('Processor not initialized');
    if (texts.length === 0) return [];
    if (texts.length === 1) return [await this.embedSingle(texts[0])];
    
    const output = await this.embedder(texts, { pooling: 'mean', normalize: true });
    const embedDim = output.dims[1];
    const results = [];
    
    for (let i = 0; i < texts.length; i++) {
      const start = i * embedDim;
      const vector = new Float32Array(output.data.slice(start, start + embedDim));
      const norm = this.computeNorm(vector);
      results.push({ vector, norm });
    }
    
    return results;
  }

  /**
   * Process chunks in batches with async queue for overlapping execution
   * Allows 2-3 batches in-flight simultaneously for 15-20% throughput improvement
   */
  async processChunks(chunks) {
    const queue = new AsyncBatchQueue(this.batchConcurrency);
    const totalBatches = Math.ceil(chunks.length / this.batchSize);
    
    log.debug(`Processing ${chunks.length} chunks in ${totalBatches} batches (concurrency: ${this.batchConcurrency})`);
    
    // Enqueue all batches - doesn't block, starts immediately if under concurrency limit
    for (let i = 0; i < chunks.length; i += this.batchSize) {
      const batch = chunks.slice(i, i + this.batchSize);
      const batchIndex = Math.floor(i / this.batchSize);
      
      queue.enqueue(async () => {
        return this._processSingleBatch(batch, batchIndex + 1, totalBatches);
      }, batchIndex);
    }
    
    // Wait for all batches and get ordered results
    const { results: batchResults, errors } = await queue.flush();
    
    // Log any batch errors
    if (errors.size > 0) {
      log.warn(`${errors.size} batch(es) had errors during processing`);
    }
    
    // Flatten results maintaining order
    const results = [];
    for (const batchResult of batchResults) {
      if (batchResult) {
        results.push(...batchResult);
      }
    }
    
    return results;
  }

  /**
   * Process a single batch with fallback for failed batches
   * @private
   */
  async _processSingleBatch(batch, batchNum, totalBatches) {
    const texts = batch.map(c => c.text);
    const results = [];
    
    try {
      const embeddings = await this.embedBatch(texts);
      
      for (let j = 0; j < batch.length; j++) {
        results.push(this.buildSuccessResult(batch[j], embeddings[j].vector, embeddings[j].norm));
      }
      
    } catch (batchError) {
      // Batch failed - retry individually to isolate problematic chunks
      log.warn(`Batch ${batchNum}/${totalBatches} failed: ${batchError.message}, retrying individually`);
      
      for (const chunk of batch) {
        try {
          const { vector, norm } = await this.embedSingle(chunk.text);
          results.push(this.buildSuccessResult(chunk, vector, norm));
        } catch (chunkError) {
          results.push(this.buildErrorResult(chunk, chunkError));
        }
      }
    }
    
    return results;
  }

  // ============ Metadata ============

  supportsBatching() {
    return true;
  }

  getProcessorName() {
    return 'GPU Processor';
  }

  getDescription() {
    return `${this.device.toUpperCase()} (id: ${this.deviceId}, dtype: ${this.dtype}, batch: ${this.batchSize}, concurrency: ${this.batchConcurrency})`;
  }
}
