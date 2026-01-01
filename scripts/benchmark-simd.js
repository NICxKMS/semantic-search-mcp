#!/usr/bin/env node

/**
 * SIMD Vector Math Benchmark
 * 
 * Compares performance of JavaScript fallback vs SimSIMD implementations
 * for cosine similarity calculations used in semantic search.
 */

import { performance } from 'node:perf_hooks';

// ============================================================
// Configuration
// ============================================================

const CONFIG = {
  warmupIterations: 500,
  dimensions: [384, 768],
  batchSizes: [1_000, 10_000, 100_000],
};

// ============================================================
// SimSIMD Detection
// ============================================================

let simsimd = null;
let simdAvailable = false;
let simdNative = false;

async function loadSimSIMD() {
  try {
    const module = await import('simsimd');
    simsimd = module;
    simdAvailable = true;
    // Check if native SIMD is available (vs JS fallback)
    // Native simsimd has compiled bindings, fallback is pure JS
    simdNative = typeof module.cosine === 'function' && 
                 !module.cosine.toString().includes('function');
    return true;
  } catch (e) {
    simdAvailable = false;
    return false;
  }
}

// ============================================================
// Vector Generation
// ============================================================

/**
 * Generate a random Float32Array vector
 * @param {number} dim - Vector dimensions
 * @returns {Float32Array} Random vector
 */
function generateRandomVector(dim) {
  const vec = new Float32Array(dim);
  for (let i = 0; i < dim; i++) {
    vec[i] = Math.random() * 2 - 1; // Range [-1, 1]
  }
  return vec;
}

/**
 * Generate array of random vectors
 * @param {number} count - Number of vectors
 * @param {number} dim - Vector dimensions
 * @returns {Float32Array[]} Array of random vectors
 */
function generateVectorBatch(count, dim) {
  const vectors = [];
  for (let i = 0; i < count; i++) {
    vectors.push(generateRandomVector(dim));
  }
  return vectors;
}

// ============================================================
// Cosine Similarity Implementations
// ============================================================

/**
 * JavaScript fallback cosine similarity (loop-unrolled)
 * @param {Float32Array} a - First vector
 * @param {Float32Array} b - Second vector
 * @returns {number} Cosine similarity
 */
function cosineSimilarityJS(a, b) {
  const len = a.length;
  let dot = 0, normA = 0, normB = 0;
  
  // Process 4 elements at a time (loop unrolling)
  const len4 = len - (len % 4);
  let i = 0;
  
  for (; i < len4; i += 4) {
    const a0 = a[i], a1 = a[i + 1], a2 = a[i + 2], a3 = a[i + 3];
    const b0 = b[i], b1 = b[i + 1], b2 = b[i + 2], b3 = b[i + 3];
    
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
  
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

/**
 * SimSIMD cosine similarity
 * @param {Float32Array} a - First vector
 * @param {Float32Array} b - Second vector
 * @returns {number} Cosine similarity
 */
function cosineSimilaritySIMD(a, b) {
  // SimSIMD returns cosine DISTANCE (0 = identical, 2 = opposite)
  // Convert to similarity (1 = identical, -1 = opposite)
  const distance = simsimd.cosine(a, b);
  return 1 - distance;
}

// ============================================================
// Benchmarking Utilities
// ============================================================

/**
 * Run benchmark iterations and measure ops/second
 * @param {Function} fn - Function to benchmark
 * @param {Float32Array} vecA - First vector
 * @param {Float32Array} vecB - Second vector
 * @param {number} iterations - Number of iterations
 * @returns {{ opsPerSecond: number, totalTime: number }}
 */
function benchmarkHotCache(fn, vecA, vecB, iterations) {
  const start = performance.now();
  for (let i = 0; i < iterations; i++) {
    fn(vecA, vecB);
  }
  const totalTime = performance.now() - start;
  const opsPerSecond = (iterations / totalTime) * 1000;
  return { opsPerSecond, totalTime };
}

/**
 * Run benchmark with different vector pairs (cold cache)
 * @param {Function} fn - Function to benchmark
 * @param {Float32Array[]} vectors - Array of vectors to use
 * @param {number} iterations - Number of iterations
 * @returns {{ opsPerSecond: number, totalTime: number }}
 */
function benchmarkColdCache(fn, vectors, iterations) {
  const len = vectors.length;
  const start = performance.now();
  for (let i = 0; i < iterations; i++) {
    const a = vectors[i % len];
    const b = vectors[(i + 1) % len];
    fn(a, b);
  }
  const totalTime = performance.now() - start;
  const opsPerSecond = (iterations / totalTime) * 1000;
  return { opsPerSecond, totalTime };
}

/**
 * Format number with commas
 * @param {number} num - Number to format
 * @returns {string} Formatted number
 */
function formatNumber(num) {
  return Math.round(num).toLocaleString('en-US');
}

/**
 * Run warmup iterations
 * @param {Function} fn - Function to warm up
 * @param {Float32Array} vecA - First vector
 * @param {Float32Array} vecB - Second vector
 * @param {number} iterations - Warmup iterations
 */
function warmup(fn, vecA, vecB, iterations) {
  for (let i = 0; i < iterations; i++) {
    fn(vecA, vecB);
  }
}

// ============================================================
// Main Benchmark
// ============================================================

async function runBenchmark() {
  console.log('SIMD Vector Math Benchmark');
  console.log('==========================\n');

  // Load SimSIMD
  const hasSimd = await loadSimSIMD();
  console.log(`SimSIMD Available: ${hasSimd ? 'YES ✓' : 'NO ✗'}`);
  
  if (hasSimd) {
    console.log(`Native SIMD:       ${simdNative ? 'YES ✓ (hardware accelerated)' : 'NO (JS fallback - rebuild with native bindings for full speed)'}`);
  }
  console.log();

  if (!hasSimd) {
    console.log('⚠️  SimSIMD not installed. Install with: pnpm add simsimd');
    console.log('    Running JS-only benchmark for reference.\n');
  }

  // Run benchmarks for each dimension
  for (const dim of CONFIG.dimensions) {
    console.log('─'.repeat(50));
    console.log(`Vector Dimensions: ${dim}`);
    console.log('─'.repeat(50));

    // Generate test vectors
    const vecA = generateRandomVector(dim);
    const vecB = generateRandomVector(dim);
    const vectorBatch = generateVectorBatch(100, dim);

    // === HOT CACHE BENCHMARK ===
    console.log('\n📊 Hot Cache (same vectors repeated):\n');

    for (const iterations of CONFIG.batchSizes) {
      console.log(`Iterations: ${formatNumber(iterations)}`);

      // Warmup
      warmup(cosineSimilarityJS, vecA, vecB, CONFIG.warmupIterations);
      
      // JS Benchmark
      const jsResult = benchmarkHotCache(cosineSimilarityJS, vecA, vecB, iterations);
      console.log(`  JS Fallback:  ${formatNumber(jsResult.opsPerSecond).padStart(12)} ops/s  (${jsResult.totalTime.toFixed(2)}ms)`);

      if (hasSimd) {
        // Warmup SIMD
        warmup(cosineSimilaritySIMD, vecA, vecB, CONFIG.warmupIterations);
        
        // SIMD Benchmark
        const simdResult = benchmarkHotCache(cosineSimilaritySIMD, vecA, vecB, iterations);
        const speedup = simdResult.opsPerSecond / jsResult.opsPerSecond;
        console.log(`  SimSIMD:      ${formatNumber(simdResult.opsPerSecond).padStart(12)} ops/s  (${simdResult.totalTime.toFixed(2)}ms)`);
        console.log(`  Speedup:      ${speedup.toFixed(1).padStart(12)}x`);
      }
      console.log();
    }

    // === COLD CACHE BENCHMARK ===
    console.log('📊 Cold Cache (different vectors each iteration):\n');

    const coldIterations = 10_000;
    console.log(`Iterations: ${formatNumber(coldIterations)}`);

    // Warmup
    warmup(cosineSimilarityJS, vecA, vecB, CONFIG.warmupIterations);

    // JS Benchmark (cold)
    const jsColdResult = benchmarkColdCache(cosineSimilarityJS, vectorBatch, coldIterations);
    console.log(`  JS Fallback:  ${formatNumber(jsColdResult.opsPerSecond).padStart(12)} ops/s  (${jsColdResult.totalTime.toFixed(2)}ms)`);

    if (hasSimd) {
      // Warmup SIMD
      warmup(cosineSimilaritySIMD, vecA, vecB, CONFIG.warmupIterations);

      // SIMD Benchmark (cold)
      const simdColdResult = benchmarkColdCache(cosineSimilaritySIMD, vectorBatch, coldIterations);
      const coldSpeedup = simdColdResult.opsPerSecond / jsColdResult.opsPerSecond;
      console.log(`  SimSIMD:      ${formatNumber(simdColdResult.opsPerSecond).padStart(12)} ops/s  (${simdColdResult.totalTime.toFixed(2)}ms)`);
      console.log(`  Speedup:      ${coldSpeedup.toFixed(1).padStart(12)}x`);
    }
    console.log();
  }

  // === ACCURACY VERIFICATION ===
  console.log('─'.repeat(50));
  console.log('Accuracy Verification');
  console.log('─'.repeat(50));
  
  const testVecA = generateRandomVector(384);
  const testVecB = generateRandomVector(384);
  
  const jsValue = cosineSimilarityJS(testVecA, testVecB);
  console.log(`\nJS Result:     ${jsValue.toFixed(10)}`);
  
  if (hasSimd) {
    const simdValue = cosineSimilaritySIMD(testVecA, testVecB);
    const diff = Math.abs(jsValue - simdValue);
    console.log(`SimSIMD Result: ${simdValue.toFixed(10)}`);
    console.log(`Difference:    ${diff.toExponential(4)}`);
    console.log(`Match: ${diff < 1e-6 ? '✓ PASS' : '✗ FAIL (diff > 1e-6)'}`);
  }

  console.log('\n' + '═'.repeat(50));
  console.log('Benchmark Complete');
  console.log('═'.repeat(50));
}

// Run benchmark
runBenchmark().catch(console.error);
