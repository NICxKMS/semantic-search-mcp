/**
 * Cross-Encoder Reranking Module
 * 
 * Uses a cross-encoder model to rerank search results for improved precision.
 * The cross-encoder scores query-document pairs jointly, providing more accurate
 * relevance scores than bi-encoder similarity alone.
 * 
 * Model: Xenova/ms-marco-MiniLM-L-6-v2 (~23MB)
 * - Optimized for passage ranking
 * - Fast inference (~10ms per pair on CPU)
 * - ONNX Runtime compatible
 * 
 * @module search/cross-encoder
 */

import { pipeline } from "@huggingface/transformers";
import { createLogger } from "../utils/logger.js";
import { 
  MAX_CROSS_ENCODER_INPUT_LENGTH,
  CROSS_ENCODER_BATCH_SIZE,
  CROSS_ENCODER_ORIGINAL_WEIGHT,
  CROSS_ENCODER_CE_WEIGHT
} from "../core/constants.js";

const log = createLogger('CrossEncoder');

// Module state
let crossEncoder = null;
let loadPromise = null;
let modelLoaded = false;

// Configuration
const DEFAULT_MODEL = "Xenova/ms-marco-MiniLM-L-6-v2";

/**
 * Lazy-load the cross-encoder model
 * @param {string} [modelId] - Optional custom model ID
 * @returns {Promise<Function>} The cross-encoder pipeline
 */
async function ensureCrossEncoder(modelId = DEFAULT_MODEL) {
  if (crossEncoder && modelLoaded) return crossEncoder;
  if (loadPromise) return loadPromise;

  loadPromise = (async () => {
    const startTime = Date.now();
    log.info(`Loading ${modelId}...`);

    try {
      // Use text-classification pipeline for cross-encoder scoring
      crossEncoder = await pipeline("text-classification", modelId, {
        dtype: "fp32", // 23MB model, FP32 is fine for quality
        device: "cpu", // Cross-encoder is CPU-only for now (fast enough)
      });

      modelLoaded = true;
      const loadTime = ((Date.now() - startTime) / 1000).toFixed(1);
      log.info(`Loaded in ${loadTime}s`);
      
      return crossEncoder;
    } catch (err) {
      log.warn(`Failed to load: ${err.message}`);
      loadPromise = null;
      throw err;
    }
  })();

  return loadPromise;
}

/**
 * Check if cross-encoder is ready
 * @returns {boolean}
 */
export function isCrossEncoderReady() {
  return modelLoaded && crossEncoder !== null;
}

/**
 * Preload the cross-encoder model (optional, for faster first search)
 * @returns {Promise<void>}
 */
export async function preloadCrossEncoder() {
  await ensureCrossEncoder();
}

/**
 * Rerank search results using cross-encoder
 * 
 * @param {string} query - Search query
 * @param {Array<{content: string, file: string, score: number}>} candidates - Results from hybrid search
 * @param {number} [topK=10] - Number of results to return
 * @returns {Promise<Array>} Reranked results with crossEncoderScore
 */
export async function rerankResults(query, candidates, topK = 10) {
  // Short-circuit if already at or below topK
  if (candidates.length <= topK) {
    return candidates.map(c => ({
      ...c,
      crossEncoderScore: c.score, // Use original score
      _explanation: {
        ...c._explanation,
        crossEncoderUsed: false,
        reason: "Not enough candidates to rerank"
      }
    }));
  }

  const encoder = await ensureCrossEncoder();
  const startTime = Date.now();

  try {
    // Create query-document pairs
    // Cross-encoder expects { text: query, text_pair: document }
    const pairs = candidates.map(c => ({
      text: query,
      text_pair: (c.content || "").slice(0, MAX_CROSS_ENCODER_INPUT_LENGTH)
    }));

    // Score all pairs in batch
    // Larger batch size improves throughput on CPU (model is small enough)
    const scores = await encoder(pairs, { 
      batch_size: CROSS_ENCODER_BATCH_SIZE,  // Increased from 32 for ~20-30% faster reranking
      top_k: null      // Return all scores
    });

    const rerankTime = Date.now() - startTime;
    log.debug(`Reranked ${candidates.length} results in ${rerankTime}ms`);

    // Attach cross-encoder scores
    const reranked = candidates.map((c, i) => {
      // ms-marco may return logits or probabilities depending on model version
      // Apply sigmoid if score is outside [0,1] range (indicating logits)
      let rawScore = scores[i]?.score ?? 0;
      
      // Normalize score to [0,1] range
      let ceScore;
      if (rawScore < 0 || rawScore > 1) {
        // Apply sigmoid for logits: 1 / (1 + exp(-x))
        ceScore = 1 / (1 + Math.exp(-rawScore));
      } else {
        ceScore = rawScore;
      }
      
      // Clamp to valid range for safety
      ceScore = Math.max(0, Math.min(1, ceScore));
      
      return {
        ...c,
        crossEncoderScore: ceScore,
        // Blend original score with cross-encoder score
        // Cross-encoder gets 60% weight for precision
        score: c.score * CROSS_ENCODER_ORIGINAL_WEIGHT + ceScore * CROSS_ENCODER_CE_WEIGHT,
        _explanation: {
          ...c._explanation,
          crossEncoderScore: (ceScore * 100).toFixed(1),
          rawCEScore: rawScore.toFixed(3),
          originalScore: (c.score * 100).toFixed(1),
          crossEncoderUsed: true,
          rerankTimeMs: rerankTime
        }
      };
    });

    // Sort by blended score
    reranked.sort((a, b) => b.score - a.score);

    return reranked.slice(0, topK);
  } catch (err) {
    log.warn(`Reranking failed: ${err.message}`);
    // Fallback to original ranking
    return candidates.slice(0, topK).map(c => ({
      ...c,
      crossEncoderScore: null,
      _explanation: {
        ...c._explanation,
        crossEncoderUsed: false,
        crossEncoderError: err.message
      }
    }));
  }
}

/**
 * Clear cross-encoder state (for testing)
 */
export function resetCrossEncoder() {
  crossEncoder = null;
  loadPromise = null;
  modelLoaded = false;
}

export { ensureCrossEncoder, DEFAULT_MODEL };
