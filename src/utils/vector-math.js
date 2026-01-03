/**
 * Vector Math Utilities
 *
 * Pure functions for vector operations used in semantic search.
 * Optimized with SIMD acceleration (SimSIMD) when available,
 * with fallback to loop-unrolled JavaScript implementation.
 */

import { createLogger } from "./logger.js";

const log = createLogger("VectorMath");

// SimSIMD lazy loading state
let simsimd = null;
let simdChecked = false;
let simdAvailable = false;

/**
 * Check and load SimSIMD library (lazy, one-time)
 * @returns {Promise<boolean>} Whether SimSIMD is available
 */
async function checkSimd() {
  if (simdChecked) return simdAvailable;
  simdChecked = true;
  try {
    const module = await import("simsimd");
    // Check if native bindings are actually loaded (not JS fallback)
    // Native bindings have a .version property, JS fallback doesn't
    if (module.version) {
      simsimd = module;
      simdAvailable = true;
      log.info(`SimSIMD ${module.version} - using native SIMD acceleration`);
    } else {
      log.info("SimSIMD JS fallback detected - using optimized JS instead (faster)");
      simdAvailable = false;
    }
  } catch (e) {
    log.info("SimSIMD not installed - using JS fallback");
    simdAvailable = false;
  }
  return simdAvailable;
}

/**
 * Ensure input is a Float32Array for SimSIMD compatibility
 * @param {Float32Array|number[]} vec - Input vector
 * @returns {Float32Array} Float32Array version
 */
function ensureFloat32Array(vec) {
  if (vec instanceof Float32Array) return vec;
  return new Float32Array(vec);
}

// Export for testing
export { checkSimd, simdAvailable };

/**
 * Buffer pool for pre-allocated Float32Arrays
 * Avoids GC pressure from temporary array allocations in hot paths
 * Thread-safe: each size gets its own cached buffer
 */
const bufferPool = {
  _buffers: new Map(),

  /**
   * Get a pre-allocated buffer of the specified size
   * @param {number} size - Buffer size needed
   * @returns {Float32Array} Reusable buffer (contents may be dirty)
   */
  get(size) {
    let buffer = this._buffers.get(size);
    if (!buffer) {
      buffer = new Float32Array(size);
      this._buffers.set(size, buffer);
    }
    return buffer;
  },

  /**
   * Clear all cached buffers (for memory cleanup)
   */
  clear() {
    this._buffers.clear();
  },
};

// Export for testing/cleanup
export { bufferPool };

/**
 * Calculate cosine similarity between two vectors
 * Uses SimSIMD when available (10-30× faster), falls back to loop-unrolled JS
 * Works with both Array and Float32Array
 *
 * @param {Float32Array|number[]} a - First vector
 * @param {Float32Array|number[]} b - Second vector
 * @returns {number} Cosine similarity [-1, 1]
 */
export function cosineSimilarity(a, b) {
  // Use SimSIMD if available (sync check after first async load)
  if (simdAvailable && simsimd) {
    const arrA = ensureFloat32Array(a);
    const arrB = ensureFloat32Array(b);
    // SimSIMD returns cosine DISTANCE (0 = identical, 2 = opposite)
    // Convert to similarity (1 = identical, -1 = opposite)
    const distance = simsimd.cosine(arrA, arrB);
    return 1 - distance;
  }

  // Fallback: optimized JS with loop unrolling
  const len = a.length;
  let dot = 0,
    normA = 0,
    normB = 0;

  // Process 4 elements at a time (loop unrolling)
  const len4 = len - (len % 4);
  let i = 0;

  for (; i < len4; i += 4) {
    const a0 = a[i],
      a1 = a[i + 1],
      a2 = a[i + 2],
      a3 = a[i + 3];
    const b0 = b[i],
      b1 = b[i + 1],
      b2 = b[i + 2],
      b3 = b[i + 3];

    dot += a0 * b0 + a1 * b1 + a2 * b2 + a3 * b3;
    normA += a0 * a0 + a1 * a1 + a2 * a2 + a3 * a3;
    normB += b0 * b0 + b1 * b1 + b2 * b2 + b3 * b3;
  }

  // Handle remaining elements
  for (; i < len; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }

  // Guard against empty vectors (0/0 = NaN)
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom > 0 ? dot / denom : 0;
}

/**
 * Async version of cosineSimilarity that ensures SimSIMD is loaded first
 * Call this once at startup to enable SIMD, then use sync cosineSimilarity
 *
 * @param {Float32Array|number[]} a - First vector
 * @param {Float32Array|number[]} b - Second vector
 * @returns {Promise<number>} Cosine similarity [-1, 1]
 */
export async function cosineSimilarityAsync(a, b) {
  await checkSimd();
  return cosineSimilarity(a, b);
}

/**
 * Compute vector L2 norm (for pre-computing)
 *
 * @param {Float32Array|number[]} vector
 * @returns {number} L2 norm
 */
export function computeVectorNorm(vector) {
  let sum = 0;
  const len = vector.length;
  const len4 = len - (len % 4);
  let i = 0;

  for (; i < len4; i += 4) {
    const v0 = vector[i],
      v1 = vector[i + 1],
      v2 = vector[i + 2],
      v3 = vector[i + 3];
    sum += v0 * v0 + v1 * v1 + v2 * v2 + v3 * v3;
  }

  for (; i < len; i++) {
    sum += vector[i] * vector[i];
  }

  return Math.sqrt(sum);
}

/**
 * Fast cosine similarity using pre-computed norms
 * 30-50% faster when chunk norms are stored with vectors
 *
 * @param {Float32Array|number[]} a - First vector
 * @param {Float32Array|number[]} b - Second vector
 * @param {number} normA - Pre-computed norm of a
 * @param {number} normB - Pre-computed norm of b
 * @returns {number} Cosine similarity [-1, 1]
 */
export function cosineSimilarityWithNorm(a, b, normA, normB) {
  const len = a.length;
  let dot = 0;

  // Process 4 elements at a time
  const len4 = len - (len % 4);
  let i = 0;

  for (; i < len4; i += 4) {
    dot +=
      a[i] * b[i] +
      a[i + 1] * b[i + 1] +
      a[i + 2] * b[i + 2] +
      a[i + 3] * b[i + 3];
  }

  for (; i < len; i++) {
    dot += a[i] * b[i];
  }

  return dot / (normA * normB);
}
