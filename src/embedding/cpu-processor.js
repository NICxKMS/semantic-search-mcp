import os from 'os';
import { EmbeddingProcessor } from './processor.js';

/**
 * CPU-based embedding processor using @huggingface/transformers
 * Uses ONNX WASM backend with configurable threading
 * 
 * Note: Batching provides no benefit for CPU because WASM loops internally
 * at the ONNX level. Sequential processing is optimal.
 */
export class CpuEmbeddingProcessor extends EmbeddingProcessor {
  constructor(config) {
    super(config);
    // V8 optimization (Task 4.1): Initialize ALL properties explicitly
    // This helps V8 create optimized hidden classes
    this.resolvedThreads = null;
    
    // Now assign actual values
    this.resolvedThreads = 0;
  }

  // ============ Protected Hooks ============

  /**
   * Configure ONNX threading for CPU
   */
  configureEnvironment(env) {
    const numThreads = this.config.numThreads || 0; // 0 = auto
    this.resolvedThreads = numThreads === 0 ? os.cpus().length : numThreads;
    
    if (env.backends?.onnx?.wasm) {
      env.backends.onnx.wasm.numThreads = this.resolvedThreads;
    }
  }

  /**
   * CPU uses default pipeline options (no device specification)
   * Pass dtype from config if specified to avoid TJS warnings
   */
  getPipelineOptions() {
    const options = {};
    if (this.config.dtype) {
      options.dtype = this.config.dtype;
    }
    return options;
  }

  /**
   * CPU warmup: single call is sufficient
   */
  async performWarmup() {
    await this.embedSingle('warmup');
  }

  // ============ CPU-Specific Implementations ============

  /**
   * CPU batch embedding: no true batching benefit, loop sequentially
   */
  async embedBatch(texts) {
    const results = [];
    for (const text of texts) {
      results.push(await this.embedSingle(text));
    }
    return results;
  }

  /**
   * Process chunks sequentially (optimal for CPU)
   */
  async processChunks(chunks) {
    const results = [];
    
    for (const chunk of chunks) {
      try {
        const { vector, norm } = await this.embedSingle(chunk.text);
        results.push(this.buildSuccessResult(chunk, vector, norm));
      } catch (error) {
        results.push(this.buildErrorResult(chunk, error));
      }
    }
    
    return results;
  }

  // ============ Metadata ============

  supportsBatching() {
    return false;
  }

  getProcessorName() {
    return 'CPU Processor';
  }

  getDescription() {
    return `ONNX WASM (${this.resolvedThreads} threads)`;
  }
}
