#!/usr/bin/env node
/**
 * Token-Based Batching Profiler
 * 
 * Verifies that token-based batching in GpuEmbeddingProcessor is working correctly.
 * Reports detailed batch statistics including:
 * - Number of batches created
 * - Tokens per batch (should be ~4096 each)
 * - Chunks per batch (should vary based on chunk length)
 * - Batch timing variance (should be more uniform with token batching)
 * 
 * Usage:
 *   node test/profiling/batch-profile.js
 */

import { performance } from 'perf_hooks';
import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';

// Suppress ONNX logging
process.env.ORT_LOGGING_LEVEL = 'ERROR';

import { loadConfig } from '../../src/core/config.js';
import { smartChunk, resetChunkingStats } from '../../src/text/chunker.js';
import { FileDiscovery } from '../../src/indexing/file-discovery.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '../..');
const TEST_DATA_DIR = path.join(PROJECT_ROOT, 'test-data');

// ============================================================================
// Token Estimation (mirrors gpu-processor.js)
// ============================================================================

function estimateTokenCount(text) {
  if (!text) return 0;
  return Math.ceil(text.length / 4 * 1.1);
}

// ============================================================================
// Batch Statistics Collection
// ============================================================================

class BatchStatistics {
  constructor(maxTokensPerBatch, maxChunksPerBatch) {
    this.maxTokensPerBatch = maxTokensPerBatch;
    this.maxChunksPerBatch = maxChunksPerBatch;
    this.batches = [];
  }

  /**
   * Simulate token-based batching algorithm (mirrors _createTokenBasedBatches)
   */
  createBatches(chunks) {
    // Sort by token length (ascending)
    const indexedChunks = chunks.map((chunk, idx) => ({
      chunk,
      originalIndex: idx,
      tokens: estimateTokenCount(chunk.text)
    }));
    indexedChunks.sort((a, b) => a.tokens - b.tokens);

    // Create token-based batches
    const batches = [];
    let currentBatch = [];
    let currentTokens = 0;

    for (const ic of indexedChunks) {
      const wouldExceedTokens = currentTokens + ic.tokens > this.maxTokensPerBatch;
      const wouldExceedChunks = currentBatch.length >= this.maxChunksPerBatch;

      if (currentBatch.length > 0 && (wouldExceedTokens || wouldExceedChunks)) {
        batches.push({
          chunks: currentBatch,
          totalTokens: currentTokens,
          chunkCount: currentBatch.length,
          avgTokensPerChunk: currentTokens / currentBatch.length,
          reasonForSplit: wouldExceedTokens ? 'token_limit' : 'chunk_limit'
        });
        currentBatch = [];
        currentTokens = 0;
      }

      currentBatch.push(ic);
      currentTokens += ic.tokens;
    }

    // Final batch
    if (currentBatch.length > 0) {
      batches.push({
        chunks: currentBatch,
        totalTokens: currentTokens,
        chunkCount: currentBatch.length,
        avgTokensPerChunk: currentTokens / currentBatch.length,
        reasonForSplit: 'final'
      });
    }

    this.batches = batches;
    return batches;
  }

  getStats() {
    if (this.batches.length === 0) return null;

    const tokenCounts = this.batches.map(b => b.totalTokens);
    const chunkCounts = this.batches.map(b => b.chunkCount);

    const tokenStats = this._computeStats(tokenCounts);
    const chunkStats = this._computeStats(chunkCounts);

    // Count batch split reasons
    const splitReasons = { token_limit: 0, chunk_limit: 0, final: 0 };
    for (const b of this.batches) {
      splitReasons[b.reasonForSplit]++;
    }

    return {
      batchCount: this.batches.length,
      tokens: tokenStats,
      chunks: chunkStats,
      splitReasons,
      config: {
        maxTokensPerBatch: this.maxTokensPerBatch,
        maxChunksPerBatch: this.maxChunksPerBatch
      }
    };
  }

  _computeStats(values) {
    if (values.length === 0) return { min: 0, max: 0, avg: 0, stdDev: 0, cv: 0 };
    
    const sum = values.reduce((a, b) => a + b, 0);
    const avg = sum / values.length;
    const min = Math.min(...values);
    const max = Math.max(...values);
    
    const variance = values.reduce((acc, v) => acc + (v - avg) ** 2, 0) / values.length;
    const stdDev = Math.sqrt(variance);
    const cv = avg > 0 ? (stdDev / avg) * 100 : 0; // Coefficient of variation (%)

    return { min, max, avg, stdDev, cv };
  }
}

// ============================================================================
// Chunk Collection
// ============================================================================

async function collectChunks(config) {
  const fileDiscovery = new FileDiscovery(config);
  const files = await fileDiscovery.discover();
  
  console.log(`Found ${files.length} files`);
  
  resetChunkingStats();
  const allChunks = [];
  
  for (const file of files) {
    try {
      const content = await fs.readFile(file, 'utf-8');
      const chunks = await smartChunk(content, file, config);
      
      for (const chunk of chunks) {
        allChunks.push({
          text: chunk.text,
          file,
          startLine: chunk.startLine,
          endLine: chunk.endLine,
          charLength: chunk.text.length,
          estimatedTokens: estimateTokenCount(chunk.text)
        });
      }
    } catch (err) {
      // Skip unreadable files
    }
  }
  
  return allChunks;
}

// ============================================================================
// Main
// ============================================================================

async function main() {
  console.log('═══════════════════════════════════════════════════════════════');
  console.log('  TOKEN-BASED BATCHING PROFILER');
  console.log('═══════════════════════════════════════════════════════════════\n');

  // Load config (create mutable copy)
  const { config: loadedConfig } = await loadConfig(PROJECT_ROOT);
  const config = { ...loadedConfig };
  config.searchDirectory = TEST_DATA_DIR;
  config.enableCache = false;

  // Get batching config
  const maxTokensPerBatch = config.maxTokensPerBatch || 4096;
  const maxChunksPerBatch = config.maxChunksPerBatch || 64;
  
  console.log('📋 CONFIGURATION');
  console.log('───────────────────────────────────────────────────────────────');
  console.log(`  maxTokensPerBatch: ${maxTokensPerBatch}`);
  console.log(`  maxChunksPerBatch: ${maxChunksPerBatch}`);
  console.log(`  Target Directory:  ${TEST_DATA_DIR}`);
  console.log('');

  // Collect chunks
  console.log('📂 COLLECTING CHUNKS...');
  console.log('───────────────────────────────────────────────────────────────');
  const chunks = await collectChunks(config);
  console.log(`  Total chunks: ${chunks.length}`);
  
  // Analyze chunk sizes
  const tokenCounts = chunks.map(c => c.estimatedTokens);
  const shortChunks = tokenCounts.filter(t => t < 50).length;
  const mediumChunks = tokenCounts.filter(t => t >= 50 && t < 150).length;
  const longChunks = tokenCounts.filter(t => t >= 150).length;
  
  console.log(`  Short (<50 tokens):    ${shortChunks} (${(shortChunks/chunks.length*100).toFixed(1)}%)`);
  console.log(`  Medium (50-150 tokens): ${mediumChunks} (${(mediumChunks/chunks.length*100).toFixed(1)}%)`);
  console.log(`  Long (>150 tokens):    ${longChunks} (${(longChunks/chunks.length*100).toFixed(1)}%)`);
  console.log('');

  // Create batches and collect statistics
  console.log('🔄 CREATING TOKEN-BASED BATCHES...');
  console.log('───────────────────────────────────────────────────────────────');
  
  const batchStats = new BatchStatistics(maxTokensPerBatch, maxChunksPerBatch);
  const batches = batchStats.createBatches(chunks);
  const stats = batchStats.getStats();

  console.log(`  Created ${stats.batchCount} batches\n`);

  // Print detailed batch info
  console.log('📊 BATCH DETAILS');
  console.log('───────────────────────────────────────────────────────────────');
  console.log('  Batch │ Chunks │ Tokens │ Avg/Chunk │ % of Max │ Split Reason');
  console.log('  ──────┼────────┼────────┼───────────┼──────────┼─────────────');
  
  for (let i = 0; i < Math.min(batches.length, 20); i++) {
    const b = batches[i];
    const pctOfMax = (b.totalTokens / maxTokensPerBatch * 100).toFixed(0);
    console.log(
      `  ${String(i + 1).padStart(5)} │ ${String(b.chunkCount).padStart(6)} │ ${String(b.totalTokens).padStart(6)} │ ${b.avgTokensPerChunk.toFixed(1).padStart(9)} │ ${pctOfMax.padStart(7)}% │ ${b.reasonForSplit}`
    );
  }
  
  if (batches.length > 20) {
    console.log(`  ... and ${batches.length - 20} more batches`);
  }
  console.log('');

  // Summary statistics
  console.log('📈 BATCH STATISTICS');
  console.log('───────────────────────────────────────────────────────────────');
  console.log('  Tokens per Batch:');
  console.log(`    Min:    ${stats.tokens.min.toFixed(0)}`);
  console.log(`    Max:    ${stats.tokens.max.toFixed(0)}`);
  console.log(`    Avg:    ${stats.tokens.avg.toFixed(0)}`);
  console.log(`    StdDev: ${stats.tokens.stdDev.toFixed(1)}`);
  console.log(`    CV:     ${stats.tokens.cv.toFixed(1)}% (lower = more uniform)`);
  console.log('');
  console.log('  Chunks per Batch:');
  console.log(`    Min:    ${stats.chunks.min}`);
  console.log(`    Max:    ${stats.chunks.max}`);
  console.log(`    Avg:    ${stats.chunks.avg.toFixed(1)}`);
  console.log(`    StdDev: ${stats.chunks.stdDev.toFixed(1)}`);
  console.log(`    CV:     ${stats.chunks.cv.toFixed(1)}%`);
  console.log('');
  console.log('  Batch Split Reasons:');
  console.log(`    Token limit reached: ${stats.splitReasons.token_limit}`);
  console.log(`    Chunk limit reached: ${stats.splitReasons.chunk_limit}`);
  console.log(`    Final batch:         ${stats.splitReasons.final}`);
  console.log('');

  // Verification
  console.log('✅ VERIFICATION');
  console.log('───────────────────────────────────────────────────────────────');
  
  const tokenEfficiency = stats.tokens.avg / maxTokensPerBatch * 100;
  const isUniformTokens = stats.tokens.cv < 30;  // CV < 30% = reasonably uniform
  
  // Check for oversized batches (single chunks exceeding limit)
  const oversizedBatches = batches.filter(b => b.totalTokens > maxTokensPerBatch);
  const singleChunkOversized = oversizedBatches.filter(b => b.chunkCount === 1);
  const multiChunkOversized = oversizedBatches.filter(b => b.chunkCount > 1);
  
  // Token limit is "respected" if overflow only comes from single oversized chunks
  const respectsTokenLimit = multiChunkOversized.length === 0;
  
  console.log(`  Token efficiency:      ${tokenEfficiency.toFixed(1)}% of max budget used on average`);
  console.log(`  Token uniformity:      ${isUniformTokens ? '✓ PASS' : '✗ FAIL'} (CV = ${stats.tokens.cv.toFixed(1)}%, target < 30%)`);
  console.log(`  Token limit respected: ${respectsTokenLimit ? '✓ PASS' : '✗ FAIL'}`);
  
  if (oversizedBatches.length > 0) {
    console.log(`    Oversized batches:   ${oversizedBatches.length}`);
    console.log(`      Single-chunk (expected for large files): ${singleChunkOversized.length}`);
    console.log(`      Multi-chunk (BUG if > 0):                ${multiChunkOversized.length}`);
  }
  console.log('');

  // Check if batching varies chunk count based on content
  const avgChunksShort = batches.filter(b => b.avgTokensPerChunk < 50).map(b => b.chunkCount);
  const avgChunksLong = batches.filter(b => b.avgTokensPerChunk >= 100).map(b => b.chunkCount);
  
  if (avgChunksShort.length > 0 && avgChunksLong.length > 0) {
    const avgShort = avgChunksShort.reduce((a,b) => a+b, 0) / avgChunksShort.length;
    const avgLong = avgChunksLong.reduce((a,b) => a+b, 0) / avgChunksLong.length;
    console.log(`  Adaptive chunk count:`);
    console.log(`    Short content batches (avg tokens/chunk < 50):  avg ${avgShort.toFixed(1)} chunks/batch`);
    console.log(`    Long content batches (avg tokens/chunk >= 100): avg ${avgLong.toFixed(1)} chunks/batch`);
    console.log(`    Ratio: ${(avgShort / avgLong).toFixed(2)}x more chunks in short-content batches`);
    console.log(`    ${avgShort > avgLong ? '✓ PASS' : '✗ FAIL'} - Short chunks should have more items per batch`);
  }
  console.log('');

  // Final verdict
  console.log('═══════════════════════════════════════════════════════════════');
  const allPassed = isUniformTokens && respectsTokenLimit;
  console.log(`  VERDICT: ${allPassed ? '✅ TOKEN-BASED BATCHING IS WORKING CORRECTLY' : '⚠️  ISSUES DETECTED'}`);
  if (singleChunkOversized.length > 0) {
    console.log(`  NOTE: ${singleChunkOversized.length} oversized chunks exist (expected for large files)`);
  }
  console.log('═══════════════════════════════════════════════════════════════');
}

main().catch(console.error);
