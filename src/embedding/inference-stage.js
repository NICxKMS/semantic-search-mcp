/**
 * InferenceStage - GPU inference with pre-tokenized tensors
 * 
 * Part of ADR-002: GPU Pipeline Decoupling
 * 
 * This stage runs the transformer model with pre-tokenized tensors,
 * eliminating tokenization latency from the GPU critical path.
 * 
 * Key features:
 * - Accepts pre-tokenized ONNX tensors directly
 * - Implements mean pooling with attention mask
 * - Supports L2 normalization for similarity search
 */

import { gpuLog as log } from '../utils/logger.js';
import { computeVectorNorm } from '../utils/vector-math.js';

/**
 * Inference stage for pipeline-decoupled embedding
 */
export class InferenceStage {
  /**
   * @param {object} model - HuggingFace model instance
   * @param {object} options - Configuration options
   * @param {string} [options.pooling='mean'] - Pooling strategy
   * @param {boolean} [options.normalize=true] - Apply L2 normalization
   * @param {number} [options.embeddingDimension] - Target dimension for Matryoshka truncation
   * @param {boolean} [options.verbose=false] - Enable verbose logging
   */
  constructor(model, options = {}) {
    if (!model) {
      throw new Error('InferenceStage requires a model instance');
    }
    
    this.model = model;
    this.pooling = options.pooling || 'mean';
    this.normalize = options.normalize !== false;
    this.embeddingDimension = options.embeddingDimension || null;
    this.verbose = options.verbose || false;
    
    // Stats for monitoring
    this.stats = {
      inferencesRun: 0,
      totalTimeMs: 0,
      embeddingsGenerated: 0
    };
  }

  /**
   * Run inference with pre-tokenized input
   * 
   * @param {object} tokenized - Pre-tokenized tensors {input_ids, attention_mask}
   * @returns {Promise<{vector: Float32Array, norm: number}[]>} Array of embeddings
   */
  async infer(tokenized) {
    if (!tokenized || !tokenized.input_ids) {
      throw new Error('InferenceStage.infer requires tokenized input with input_ids');
    }

    const startTime = performance.now();
    
    try {
      // Run model forward pass with pre-tokenized tensors
      const output = await this.model(tokenized);
      
      // Apply pooling to get sentence embeddings
      const embeddings = this._pool(output, tokenized.attention_mask);
      
      // Update stats
      const elapsed = performance.now() - startTime;
      this.stats.inferencesRun++;
      this.stats.totalTimeMs += elapsed;
      this.stats.embeddingsGenerated += embeddings.length;

      if (this.verbose) {
        log.debug(`[InferenceStage] Generated ${embeddings.length} embeddings in ${elapsed.toFixed(1)}ms`);
      }

      return embeddings;
    } catch (error) {
      log.error(`[InferenceStage] Inference failed: ${error.message}`);
      throw error;
    }
  }

  /**
   * Apply pooling strategy to model output
   * 
   * @param {object} output - Model output with last_hidden_state
   * @param {object} attentionMask - Attention mask tensor
   * @returns {{vector: Float32Array, norm: number}[]} Pooled embeddings
   * @private
   */
  _pool(output, attentionMask) {
    // Get the last hidden state tensor
    const lastHiddenState = output.last_hidden_state || output;
    const data = lastHiddenState.data;
    const dims = lastHiddenState.dims;
    
    // dims: [batchSize, sequenceLength, hiddenSize]
    const batchSize = dims[0];
    const seqLength = dims[1];
    const hiddenSize = dims[2];
    
    // Determine final dimension (with Matryoshka truncation if configured)
    const targetDim = this.embeddingDimension && this.embeddingDimension < hiddenSize 
      ? this.embeddingDimension 
      : hiddenSize;
    
    const results = [];
    
    // Get attention mask data if available
    const maskData = attentionMask?.data || null;
    
    for (let b = 0; b < batchSize; b++) {
      if (this.pooling === 'mean') {
        const vector = this._meanPool(data, maskData, b, seqLength, hiddenSize, targetDim);
        const norm = this._normalizeVector(vector);
        results.push({ vector, norm });
      } else if (this.pooling === 'cls') {
        // CLS token pooling (first token)
        const vector = this._clsPool(data, b, seqLength, hiddenSize, targetDim);
        const norm = this._normalizeVector(vector);
        results.push({ vector, norm });
      } else {
        throw new Error(`Unknown pooling strategy: ${this.pooling}`);
      }
    }
    
    return results;
  }

  /**
   * Mean pooling with attention mask
   * 
   * @param {Float32Array} data - Hidden state data
   * @param {Float32Array|null} maskData - Attention mask data
   * @param {number} batchIdx - Batch index
   * @param {number} seqLength - Sequence length
   * @param {number} hiddenSize - Hidden dimension size
   * @param {number} targetDim - Target output dimension
   * @returns {Float32Array} Mean-pooled vector
   * @private
   */
  _meanPool(data, maskData, batchIdx, seqLength, hiddenSize, targetDim) {
    const vector = new Float32Array(targetDim);
    let tokenCount = 0;
    
    for (let s = 0; s < seqLength; s++) {
      // Check attention mask (1 = real token, 0 = padding)
      const maskIdx = batchIdx * seqLength + s;
      const isRealToken = maskData ? maskData[maskIdx] > 0 : true;
      
      if (isRealToken) {
        tokenCount++;
        const tokenStart = (batchIdx * seqLength + s) * hiddenSize;
        
        for (let h = 0; h < targetDim; h++) {
          vector[h] += data[tokenStart + h];
        }
      }
    }
    
    // Divide by token count for mean
    if (tokenCount > 0) {
      for (let h = 0; h < targetDim; h++) {
        vector[h] /= tokenCount;
      }
    }
    
    return vector;
  }

  /**
   * CLS token pooling (first token)
   * 
   * @param {Float32Array} data - Hidden state data
   * @param {number} batchIdx - Batch index
   * @param {number} seqLength - Sequence length
   * @param {number} hiddenSize - Hidden dimension size
   * @param {number} targetDim - Target output dimension
   * @returns {Float32Array} CLS token vector
   * @private
   */
  _clsPool(data, batchIdx, seqLength, hiddenSize, targetDim) {
    const vector = new Float32Array(targetDim);
    const clsStart = batchIdx * seqLength * hiddenSize;
    
    for (let h = 0; h < targetDim; h++) {
      vector[h] = data[clsStart + h];
    }
    
    return vector;
  }

  /**
   * L2 normalize vector in-place
   * 
   * @param {Float32Array} vector - Vector to normalize
   * @returns {number} The L2 norm before normalization
   * @private
   */
  _normalizeVector(vector) {
    const norm = computeVectorNorm(vector);
    
    if (this.normalize && norm > 0) {
      for (let i = 0; i < vector.length; i++) {
        vector[i] /= norm;
      }
    }
    
    return norm;
  }

  /**
   * Get inference statistics
   * @returns {object} Statistics object
   */
  getStats() {
    return {
      ...this.stats,
      avgTimePerInference: this.stats.inferencesRun > 0 
        ? this.stats.totalTimeMs / this.stats.inferencesRun 
        : 0
    };
  }

  /**
   * Reset statistics
   */
  resetStats() {
    this.stats = {
      inferencesRun: 0,
      totalTimeMs: 0,
      embeddingsGenerated: 0
    };
  }
}
