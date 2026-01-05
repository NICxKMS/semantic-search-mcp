import { EmbeddingProcessor, DeviceType } from './processor.js';
import { gpuLog as log } from '../utils/logger.js';
import { AsyncBatchQueue } from '../utils/async-queue.js';
import { PipelineCoordinator } from './pipeline-coordinator.js';
import path from 'path';
import fs from 'fs/promises';

/**
 * Circuit breaker pattern for GPU operations
 * States: CLOSED (normal) → OPEN (failing, use fallback) → HALF_OPEN (testing recovery)
 */
class CircuitBreaker {
  constructor(options = {}) {
    this.failureThreshold = options.threshold || 3;
    this.resetTimeout = options.resetTimeout || 60000; // 1 minute
    this.halfOpenMaxAttempts = options.halfOpenAttempts || 1;
    
    this.failures = 0;
    this.successes = 0;
    this.state = 'CLOSED';
    this.lastFailureTime = null;
    this.halfOpenAttempts = 0;
  }
  
  async execute(operation, fallback) {
    // Check if we should try to recover from OPEN state
    if (this.state === 'OPEN') {
      if (Date.now() - this.lastFailureTime > this.resetTimeout) {
        this.state = 'HALF_OPEN';
        this.halfOpenAttempts = 0;
        log.info('Circuit breaker: HALF_OPEN (attempting recovery)');
      } else {
        return fallback();
      }
    }
    
    try {
      const result = await operation();
      this._recordSuccess();
      return result;
    } catch (err) {
      this._recordFailure(err);
      return fallback();
    }
  }
  
  _recordSuccess() {
    if (this.state === 'HALF_OPEN') {
      this.successes++;
      if (this.successes >= this.halfOpenMaxAttempts) {
        this.state = 'CLOSED';
        this.failures = 0;
        this.successes = 0;
        log.info('Circuit breaker: CLOSED (recovered)');
      }
    } else {
      // Decay failures on success
      this.failures = Math.max(0, this.failures - 1);
    }
  }
  
  _recordFailure(err) {
    this.failures++;
    this.lastFailureTime = Date.now();
    
    if (this.state === 'HALF_OPEN') {
      this.state = 'OPEN';
      log.warn('Circuit breaker: OPEN (recovery failed)');
    } else if (this.failures >= this.failureThreshold) {
      this.state = 'OPEN';
      log.warn(`Circuit breaker: OPEN after ${this.failures} failures - ${err.message}`);
    }
  }
  
  getState() {
    return {
      state: this.state,
      failures: this.failures,
      lastFailureTime: this.lastFailureTime
    };
  }
  
  reset() {
    this.state = 'CLOSED';
    this.failures = 0;
    this.successes = 0;
    this.lastFailureTime = null;
  }
}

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
    // V8 optimization : Initialize ALL properties explicitly
    // This helps V8 create optimized hidden classes
    this.device = null;
    this.deviceId = null;
    this.dtype = null;
    this.batchSize = null;
    this.batchConcurrency = null;
    
    // Pipeline mode properties (ADR-002)
    this.usePipeline = null;
    this.pipelinePrefetchDepth = null;
    this.pipeline = null;
    this.tokenizer = null;
    this.model = null;
    
    // Now assign actual values
    this.device = config.device || DeviceType.GPU;
    this.deviceId = config.gpuId ?? 0;
    this.dtype = config.dtype || (this.device === DeviceType.GPU ? 'fp16' : 'fp32');
    this.batchSize = config.embeddingBatchSize || 32;
    this.batchConcurrency = config.batchConcurrency || 3;
    
    // Pipeline mode configuration (ADR-002: GPU Pipeline Decoupling)
    // Defaults to true for improved GPU utilization (40% → 70-85%)
    this.usePipeline = config.usePipeline !== false;  // Default: true
    this.pipelinePrefetchDepth = config.pipelinePrefetchDepth || 3;  // Increased from 2 for better GPU saturation
    
    /**
     * Fix #4: Lazy async cache directory creation promise.
     * Previous code used sync fs.mkdirSync which blocks the event loop.
     * Now we create the directory asynchronously on first access.
     * @type {Promise<string|null>|null}
     */
    this._cacheDirectoryPromise = null;
    
    /**
     * Circuit breaker for GPU stability
     * Opens after consecutive failures and falls back to CPU processing
     */
    this.circuitBreaker = new CircuitBreaker({
      threshold: config.gpuFailureThreshold || 3,
      resetTimeout: config.gpuResetTimeout || 60000
    });
    
    /**
     * Lazy-loaded CPU fallback processor
     * Only initialized when GPU failures trigger circuit breaker
     * @type {import('./cpu-processor.js').CpuEmbeddingProcessor|null}
     */
    this.cpuFallback = null;

    /**
     * Concurrency guard for CPU fallback initialization
     * Ensures only one initialize() runs even with concurrent fallback batches
     * @type {Promise<void>|null}
     */
    this._cpuFallbackInitPromise = null;
    
    /**
     * Promise for CPU module pre-warming (background, best-effort)
     * Started during GPU init to reduce fallback latency if GPU fails
     * @type {Promise<void>|null}
     */
    this._cpuPrewarmPromise = null;
  }

  // ============ Initialization Override ============

  /**
   * Initialize the GPU processor with CPU pre-warming and pipeline setup
   * Starts CPU module loading in background to reduce fallback latency
   * @returns {Promise<void>}
   */
  async initialize() {
    // Start CPU pre-warm in background (don't await - best effort)
    // This warms the module cache and WASM compile, reducing fallback latency by 2-3s
    this._cpuPrewarmPromise = this._prewarmCpuFallback();
    
    // Call parent initialize (loads GPU model)
    await super.initialize();
    
    // Initialize pipeline mode if enabled (ADR-002)
    if (this.usePipeline) {
      await this._initializePipeline();
    }
  }

  /**
   * Initialize pipeline coordinator for decoupled tokenization/inference
   * Extracts tokenizer and model from the embedder for separate stage control
   * @private
   * @returns {Promise<void>}
   */
  async _initializePipeline() {
    try {
      // Extract tokenizer and model from the embedder pipeline
      // The transformers.js pipeline stores these as properties
      if (!this.embedder.tokenizer || !this.embedder.model) {
        log.warn('Pipeline mode: tokenizer or model not accessible, falling back to serial mode');
        this.usePipeline = false;
        return;
      }
      
      this.tokenizer = this.embedder.tokenizer;
      this.model = this.embedder.model;
      
      // Create pipeline coordinator
      this.pipeline = new PipelineCoordinator(this.tokenizer, this.model, {
        prefetchDepth: this.pipelinePrefetchDepth,
        pooling: 'mean',
        maxLength: 512,
        embeddingDimension: this.config.embeddingDimension,
        verbose: this.config.verbose
      });
      
      log.info(`[GPU] Pipeline mode enabled (prefetchDepth: ${this.pipelinePrefetchDepth})`);
    } catch (error) {
      // Pipeline init is optional - fall back to serial mode on failure
      log.warn(`Pipeline initialization failed, using serial mode: ${error.message}`);
      this.usePipeline = false;
      this.pipeline = null;
    }
  }

  /**
   * Pre-warm CPU fallback module in background
   * Imports the CPU processor module to warm module cache and WASM compile
   * Best-effort only - errors are silently ignored
   * @private
   * @returns {Promise<void>}
   */
  async _prewarmCpuFallback() {
    try {
      // Dynamic import warms the module cache and triggers WASM compilation
      // We don't instantiate the processor - just loading the module helps
      await import('./cpu-processor.js');
      log.debug('CPU fallback module pre-warmed');
    } catch (error) {
      // Pre-warm is best-effort - GPU init must not be affected by CPU pre-warm failures
      log.warn('CPU fallback pre-warm failed (non-critical)', { error: error.message });
    }
  }
  
  /**
   * Sanitize model name for filesystem safety.
   * Removes or replaces characters that are invalid in filenames on Windows/Unix.
   * @param {string} modelName - Raw model name (e.g., "Xenova/all-MiniLM-L6-v2")
   * @returns {string} Filesystem-safe model name (e.g., "all-MiniLM-L6-v2")
   */
  _sanitizeModelName(modelName) {
    if (!modelName) return 'unknown';
    // Extract the model name after the last slash (remove organization prefix)
    const baseName = modelName.split('/').pop() || modelName;
    // Replace any remaining invalid filesystem characters
    // Invalid on Windows: \ / : * ? " < > |
    return baseName.replace(/[\\/:*?"<>|]/g, '-');
  }
  
  /**
   * Fix #4: Lazily ensure cache directory exists asynchronously.
   * Returns the optimized model file path or null if directory creation fails.
   * This replaces the sync fs.mkdirSync that blocked the event loop.
   * @returns {Promise<string|null>}
   */
  async _ensureCacheDirectory() {
    if (!this.config.cacheDirectory) return null;
    
    // Lazy initialization - create promise only once
    if (!this._cacheDirectoryPromise) {
      this._cacheDirectoryPromise = (async () => {
        try {
          await fs.mkdir(this.config.cacheDirectory, { recursive: true });
          const sanitizedModel = this._sanitizeModelName(this.config.embeddingModel);
          return path.join(
            this.config.cacheDirectory,
            `model_optimized_${sanitizedModel}_${this.device}_${this.dtype}.onnx`
          );
        } catch (err) {
          // Cache directory creation is optional optimization - continue without it
          log.warn('Cache directory creation failed (non-critical)', { 
            directory: this.config.cacheDirectory, 
            error: err.message 
          });
          return null;
        }
      })();
    }
    return this._cacheDirectoryPromise;
  }

  // ============ Protected Hooks ============

  /**
   * Configure environment for GPU (suppress ONNX runtime warnings)
   */
  configureEnvironment(env) {
    process.env.ORT_LOGGING_LEVEL = 'ERROR';
  }

  /**
   * GPU pipeline options: device, device_id, dtype, session_options
   * 
   * Note: optimizedModelFilePath tells ONNX Runtime to save the optimized graph
   * after graph optimization passes (fusion, constant folding, etc.).
   * This saves ~200-500ms on subsequent loads by avoiding re-optimization.
   * 
   * Limitation: ONNX Runtime saves the optimized model but doesn't auto-load it.
   * Transformers.js loads from HuggingFace cache, so the optimized model is
   * primarily useful for debugging or manual loading scenarios.
   * 
   * Fix #4: Made async to avoid blocking event loop with sync fs operations.
   * The optimizedModelFilePath is set asynchronously via _ensureCacheDirectory().
   */
  async getPipelineOptions() {
    const sessionOptions = {
      graphOptimizationLevel: 'all',
      // Enable parallel execution for better GPU utilization unless explicitly disabled
      // ONNX_SEQUENTIAL=1 forces sequential mode for debugging or memory-constrained systems
      executionMode: process.env.ONNX_SEQUENTIAL ? 'sequential' : 'parallel',
      enableMemPattern: false,
    };

    /**
     * Fix #4: Use async cache directory creation instead of sync fs.mkdirSync.
     * Previous code used CommonJS require('fs') and blocking mkdirSync.
     * Now we use the lazy async getter which ensures directory exists.
     */
    const optimizedModelPath = await this._ensureCacheDirectory();
    if (optimizedModelPath) {
      sessionOptions.optimizedModelFilePath = optimizedModelPath;
    }
    
    return {
      device: this.device,
      device_id: this.deviceId,
      dtype: this.dtype,
      session_options: sessionOptions,
    };
  }

  /**
   * GPU warmup: multiple batched warmups for JIT compilation and thermal equilibrium
   */
  async performWarmup() {
    // Realistic code samples for warmup
    const warmupTexts = [
      // Short code
      'function example() { return 1; }',
      // Medium class
      'export class Example extends Base {\n  constructor(config) {\n    super(config);\n    this.value = 0;\n  }\n}',
      // Long handler (realistic)
      'const handler = async (req, res) => {\n  const data = await fetch(req.url);\n  const json = await data.json();\n  res.status(200).json(json);\n};',
    ];

    // Multi-size warmup for JIT coverage
    for (const size of [1, 4, 16, 32]) {
      const batch = [];
      for (let i = 0; i < size; i++) {
        batch.push(warmupTexts[i % warmupTexts.length]);
      }
      for (let round = 0; round < 3; round++) {
        await this.embedBatch(batch);
      }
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
    
    const candidates = [32, 64, 96, 128, 192, 256];  // Warp-aligned sizes for better GPU saturation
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
    const targetDim = this.config.embeddingDimension;
    const results = [];
    
    // Determine final vector dimension (with Matryoshka truncation if configured)
    const useTruncation = targetDim && targetDim < embedDim;
    const copyDim = useTruncation ? targetDim : embedDim;
    
    for (let i = 0; i < texts.length; i++) {
      const srcStart = i * embedDim;
      
      // Use subarray() for zero-copy view, then set() for efficient copy
      // This avoids slice()'s intermediate allocation and copies only what we need
      const vector = new Float32Array(copyDim);
      vector.set(output.data.subarray(srcStart, srcStart + copyDim));
      
      const norm = this.computeNorm(vector);
      results.push({ vector, norm });
    }
    
    return results;
  }

  /**
   * Process chunks in batches with optimal strategy
   * Uses pipeline mode (ADR-002) for improved GPU utilization when enabled
   */
  async processChunks(chunks) {
    // Use pipeline mode if enabled and initialized
    if (this.usePipeline && this.pipeline) {
      return this._processWithPipeline(chunks);
    }
    // Fallback to original async queue mode
    return this._processWithAsyncQueue(chunks);
  }

  /**
   * Process chunks using pipeline-decoupled tokenization/inference (ADR-002)
   * Overlaps CPU tokenization with GPU inference for 70-85% GPU utilization
   * @private
   */
  async _processWithPipeline(chunks) {
    const totalBatches = Math.ceil(chunks.length / this.batchSize);
    log.debug(`[Pipeline] Processing ${chunks.length} chunks in ${totalBatches} batches`);
    
    const startTime = performance.now();
    
    // Create batches of chunks
    const chunkBatches = [];
    for (let i = 0; i < chunks.length; i += this.batchSize) {
      chunkBatches.push(chunks.slice(i, i + this.batchSize));
    }
    
    // Extract text arrays for each batch
    const textBatches = chunkBatches.map(batch => batch.map(c => c.text));
    
    try {
      // Process all batches through pipeline with tokenization/inference overlap
      const embeddingBatches = await this.pipeline.processBatches(textBatches);
      
      // Assign embeddings back to chunk results
      const results = this._assignEmbeddingsToChunks(chunkBatches, embeddingBatches);
      
      const elapsed = performance.now() - startTime;
      const stats = this.pipeline.getStats();
      log.debug(`[Pipeline] Completed in ${elapsed.toFixed(0)}ms (efficiency: ${(stats.pipeline.pipelineEfficiency * 100).toFixed(1)}%)`);
      
      return results;
    } catch (error) {
      // Pipeline failed - fall back to async queue mode
      log.warn(`[Pipeline] Error: ${error.message}, falling back to async queue mode`);
      this.usePipeline = false;  // Disable for rest of session
      return this._processWithAsyncQueue(chunks);
    }
  }

  /**
   * Assign embeddings from pipeline to chunk result objects
   * @private
   */
  _assignEmbeddingsToChunks(chunkBatches, embeddingBatches) {
    const results = [];
    
    for (let batchIdx = 0; batchIdx < chunkBatches.length; batchIdx++) {
      const chunks = chunkBatches[batchIdx];
      const embeddings = embeddingBatches[batchIdx];
      
      for (let i = 0; i < chunks.length; i++) {
        const chunk = chunks[i];
        const embedding = embeddings[i];
        
        if (embedding && embedding.vector) {
          results.push(this.buildSuccessResult(chunk, embedding.vector, embedding.norm));
        } else {
          results.push(this.buildErrorResult(chunk, new Error('Pipeline returned empty embedding')));
        }
      }
    }
    
    return results;
  }

  /**
   * Process chunks using async queue with circuit breaker (original mode)
   * Allows 2-3 batches in-flight simultaneously for 15-20% throughput improvement
   * @private
   */
  async _processWithAsyncQueue(chunks) {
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
   * Process a single batch - hot path without try-catch 
   * @private
   */
  async _processSingleBatchCore(batch, texts) {
    const embeddings = await this.embedBatch(texts);
    const results = [];
    
    for (let j = 0; j < batch.length; j++) {
      results.push(this.buildSuccessResult(batch[j], embeddings[j].vector, embeddings[j].norm));
    }
    
    return results;
  }

  /**
   * Retry failed batch by processing chunks individually
   * @private
   */
  async _processSingleBatchFallback(batch, batchNum, totalBatches, batchError) {
    log.warn(`Batch ${batchNum}/${totalBatches} failed: ${batchError.message}, retrying individually`);
    const results = [];
    
    for (const chunk of batch) {
      try {
        const { vector, norm } = await this.embedSingle(chunk.text);
        results.push(this.buildSuccessResult(chunk, vector, norm));
      } catch (chunkError) {
        results.push(this.buildErrorResult(chunk, chunkError));
      }
    }
    
    return results;
  }

  /**
   * Process a single batch with circuit breaker protection
   * Falls back to CPU when GPU fails repeatedly
   * @private
   */
  async _processSingleBatch(batch, batchNum, totalBatches) {
    return this.circuitBreaker.execute(
      () => this._gpuProcessBatch(batch, batchNum, totalBatches),
      () => this._cpuFallbackBatch(batch, batchNum, totalBatches)
    );
  }

  /**
   * GPU batch processing - called by circuit breaker
   * @private
   */
  async _gpuProcessBatch(batch, batchNum, totalBatches) {
    const texts = batch.map(c => c.text);
    
    try {
      return await this._processSingleBatchCore(batch, texts);
    } catch (batchError) {
      // Try individual processing before declaring failure
      return await this._processSingleBatchFallback(batch, batchNum, totalBatches, batchError);
    }
  }

  /**
   * Ensure CPU fallback is initialized (concurrency-safe).
   * Best-effort awaits CPU prewarm, then initializes CPU processor.
   * @private
   */
  async _ensureCpuFallbackInitialized() {
    if (this.cpuFallback?.initialized) return;

    if (this._cpuFallbackInitPromise) {
      await this._cpuFallbackInitPromise;
      return;
    }

    this._cpuFallbackInitPromise = (async () => {
      // Best-effort: wait for background prewarm to complete (or fail)
      try {
        await this._cpuPrewarmPromise;
      } catch {
        // ignore
      }

      if (!this.cpuFallback) {
        const { CpuEmbeddingProcessor } = await import('./cpu-processor.js');
        this.cpuFallback = new CpuEmbeddingProcessor(this.config);
      }

      await this.cpuFallback.initialize();
      log.info('CPU fallback processor initialized');

      // Fire-and-forget warmup (non-critical)
      this.cpuFallback.warmup().catch((error) => {
        log.warn('CPU fallback warmup failed (non-critical)', { error: error?.message || String(error) });
      });
    })();

    try {
      await this._cpuFallbackInitPromise;
    } finally {
      this._cpuFallbackInitPromise = null;
    }
  }

  /**
   * CPU fallback batch processing - lazy initializes CPU processor
   * @private
   */
  async _cpuFallbackBatch(batch, batchNum, totalBatches) {
    await this._ensureCpuFallbackInitialized();
    log.debug(`Batch ${batchNum}/${totalBatches}: using CPU fallback`);
    return this.cpuFallback.processChunks(batch);
  }

  /**
   * Get current circuit breaker state for monitoring
   * @returns {{ state: string, failures: number, lastFailureTime: number|null }}
   */
  getCircuitState() {
    return this.circuitBreaker.getState();
  }

  // ============ Metadata ============

  supportsBatching() {
    return true;
  }

  getProcessorName() {
    return 'GPU Processor';
  }

  getDescription() {
    const pipelineInfo = this.usePipeline ? `, pipeline: prefetch=${this.pipelinePrefetchDepth}` : '';
    return `${this.device.toUpperCase()} (id: ${this.deviceId}, dtype: ${this.dtype}, batch: ${this.batchSize}, concurrency: ${this.batchConcurrency}${pipelineInfo})`;
  }

  /**
   * Get pipeline statistics for monitoring
   * @returns {object|null} Pipeline stats or null if not using pipeline mode
   */
  getPipelineStats() {
    if (!this.usePipeline || !this.pipeline) {
      return null;
    }
    return this.pipeline.getStats();
  }
}
