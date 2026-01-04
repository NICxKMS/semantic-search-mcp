/**
 * Abstract base class for embedding processors
 * Uses Template Method Pattern to share common logic while allowing
 * device-specific customization through protected hooks
 */
import { computeVectorNorm } from '../utils/vector-math.js';
import { embeddingLog as log } from '../utils/logger.js';

/**
 * Device types for embedding processing.
 * @readonly
 * @enum {string}
 */
export const DeviceType = Object.freeze({
  CPU: 'cpu',
  GPU: 'dml',
  AUTO: 'auto'
});

/**
 * Module-level initialization state for EmbeddingProcessor instances
 * Tracks whether any processor has been initialized
 */
let isModuleInitialized = false;

/**
 * Assert that a processor has been initialized
 * @throws {Error} If no processor has been initialized
 */
function assertInitialized() {
  if (!isModuleInitialized) {
    throw new Error('EmbeddingProcessor not initialized. Call initialize() first.');
  }
}

export class EmbeddingProcessor {
  constructor(config) {
    if (new.target === EmbeddingProcessor) {
      throw new Error('EmbeddingProcessor is abstract and cannot be instantiated directly');
    }
    // V8 optimization : Initialize ALL properties explicitly
    // This helps V8 create optimized hidden classes
    this.config = null;
    this.embedder = null;
    this.initialized = false;
    
    // Now assign actual values
    this.config = config;
  }

  // ============ Template Method: Initialize ============

  /**
   * Initialize the embedding model (Template Method)
   * Calls subclass hooks for device-specific configuration
   * @returns {Promise<void>}
   */
  async initialize() {
    const { pipeline, env } = await import('@huggingface/transformers');
    
    // Suppress verbose logging (shared)
    env.logLevel = 'error';
    
    // Device-specific environment configuration (hook)
    this.configureEnvironment(env);
    
    // Get device-specific pipeline options (hook)
    // Note: await supports both sync and async implementations
    const pipelineOptions = await this.getPipelineOptions();
    
    // Create the pipeline
    this.embedder = await pipeline(
      'feature-extraction',
      this.config.embeddingModel,
      pipelineOptions
    );
    
    this.initialized = true;
    isModuleInitialized = true;
    
    // Log initialization (hook provides description)
    log.info(`[${this.getProcessorName()}] Initialized: ${this.getDescription()}`);
  }

  // ============ Shared Implementations ============

  /**
   * Embed a single text (shared implementation)
   * @param {string} text
   * @returns {Promise<{vector: Float32Array, norm: number}>}
   */
  async embedSingle(text) {
    assertInitialized();
    if (!this.initialized) throw new Error('Processor not initialized');
    
    const output = await this.embedder(text, { pooling: 'mean', normalize: true });
    let vector = new Float32Array(output.data);
    
    // Apply Matryoshka truncation if configured
    if (this.config.embeddingDimension) {
      vector = this.truncateEmbedding(vector, this.config.embeddingDimension);
    }
    
    const norm = this.computeNorm(vector);
    
    return { vector, norm };
  }

  /**
   * Warm up the model (wrapper with guard check)
   * Delegates to subclass performWarmup() for device-specific strategy
   * @returns {Promise<void>}
   */
  async warmup() {
    if (!this.initialized) throw new Error('Processor not initialized');
    await this.performWarmup();
  }

  /**
   * Clean up resources (shared implementation)
   * @returns {Promise<void>}
   */
  async dispose() {
    if (this.embedder?.dispose) {
      try {
        await this.embedder.dispose();
      } catch { /* ignore disposal errors */ }
    }
    this.embedder = null;
    this.initialized = false;
    isModuleInitialized = false;
    log.info(`[${this.getProcessorName()}] Disposed`);
  }

  // ============ Helper Methods ============

  /**
   * Build a success result object for processChunks
   * @param {object} chunk - Original chunk with file, startLine, endLine, text
   * @param {Float32Array} vector - Embedding vector
   * @param {number} norm - Pre-computed L2 norm
   * @returns {object} Result object
   */
  buildSuccessResult(chunk, vector, norm) {
    return {
      file: chunk.file,
      startLine: chunk.startLine,
      endLine: chunk.endLine,
      content: chunk.text,
      vector,
      norm,
      success: true
    };
  }

  /**
   * Build an error result object for processChunks
   * @param {object} chunk - Original chunk with file, startLine, endLine
   * @param {Error} error - The error that occurred
   * @returns {object} Result object
   */
  buildErrorResult(chunk, error) {
    return {
      file: chunk.file,
      startLine: chunk.startLine,
      endLine: chunk.endLine,
      error: error.message,
      success: false
    };
  }

  /**
   * Compute L2 norm of a vector (delegates to shared utils)
   * @param {Float32Array} vector
   * @returns {number}
   */
  computeNorm(vector) {
    return computeVectorNorm(vector);
  }

  /**
   * Truncate embedding to target dimension with re-normalization
   * Required for Matryoshka embeddings to maintain quality
   * 
   * @param {Float32Array} vector - Full embedding vector
   * @param {number} targetDim - Target dimension (must be <= vector.length)
   * @returns {Float32Array} Truncated and normalized vector
   */
  truncateEmbedding(vector, targetDim) {
    if (!targetDim || targetDim >= vector.length) {
      return vector;  // No truncation needed
    }
    
    // Slice to target dimension
    const truncated = vector.slice(0, targetDim);
    
    // Re-normalize (L2 normalization)
    let norm = 0;
    for (let i = 0; i < truncated.length; i++) {
      norm += truncated[i] * truncated[i];
    }
    norm = Math.sqrt(norm);
    
    if (norm > 0) {
      for (let i = 0; i < truncated.length; i++) {
        truncated[i] /= norm;
      }
    }
    
    return truncated;
  }

  // ============ Abstract Methods (must be implemented by subclasses) ============

  /**
   * Embed multiple texts
   * @param {string[]} texts
   * @returns {Promise<Array<{vector: Float32Array, norm: number}>>}
   */
  async embedBatch(texts) {
    throw new Error('Method embedBatch() must be implemented');
  }

  /**
   * Process chunks with optimal strategy for this processor
   * @param {Array<{text: string, file: string, startLine: number, endLine: number}>} chunks
   * @returns {Promise<Array<{file, startLine, endLine, content, vector, norm, success, error?}>>}
   */
  async processChunks(chunks) {
    throw new Error('Method processChunks() must be implemented');
  }

  /**
   * Whether this processor benefits from batching
   * @returns {boolean}
   */
  supportsBatching() {
    return false;
  }

  /**
   * Get device description for logging
   * @returns {string}
   */
  getDescription() {
    return 'Unknown processor';
  }

  /**
   * Get processor name for log prefixes
   * @returns {string}
   */
  getProcessorName() {
    return 'Processor';
  }

  /**
   * Get the raw embedder function (for compatibility with existing code)
   * @returns {Function}
   */
  getEmbedder() {
    return this.embedder;
  }

  // ============ Protected Hooks (override in subclasses) ============

  /**
   * Configure environment before pipeline creation
   * Override to set device-specific env options (e.g., ONNX threads, ORT_LOGGING_LEVEL)
   * @param {object} env - The transformers environment object
   */
  configureEnvironment(env) {
    // Default: no additional configuration
  }

  /**
   * Get pipeline options for this device
   * Override to return device-specific options (e.g., device, dtype)
   * @returns {object} Options to pass to pipeline()
   */
  getPipelineOptions() {
    return {};
  }

  /**
   * Perform device-specific warmup strategy
   * Override to implement warmup (single call for CPU, batched for GPU)
   * @returns {Promise<void>}
   */
  async performWarmup() {
    // Default: single warmup call
    await this.embedSingle('warmup');
  }
}
