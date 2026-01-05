#!/usr/bin/env node
/**
 * Indexing Performance Profiler
 * 
 * Comprehensive profiling script for CPU and GPU indexing performance.
 * Uses Node.js perf_hooks for high-resolution timing and memory tracking.
 * 
 * Usage:
 *   node test/profiling/index-profile.js --device cpu
 *   node test/profiling/index-profile.js --device dml
 *   node --cpu-prof test/profiling/index-profile.js --device cpu
 * 
 * Output:
 *   - Console: Human-readable summary
 *   - JSON: test/profiling/results/profile-{device}-{timestamp}.json
 */

import { performance, PerformanceObserver } from 'perf_hooks';
import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';
import { parseArgs } from 'util';

// Suppress ONNX logging for cleaner output
process.env.ORT_LOGGING_LEVEL = 'ERROR';

// Imports from the project
import { loadConfig } from '../../src/core/config.js';
import { EmbeddingsCache } from '../../src/core/cache.js';
import { createProcessor } from '../../src/embedding/index.js';
import { CodebaseIndexer } from '../../src/indexing/indexer.js';
import { FileDiscovery } from '../../src/indexing/file-discovery.js';
import { smartChunk, getChunkingStats, resetChunkingStats } from '../../src/text/chunker.js';
import { Profiler, Stats, MemorySnapshot, formatBytes, formatMs } from '../../src/utils/profiler.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '../..');
const RESULTS_DIR = path.join(__dirname, 'results');

// ============================================================================
// Configuration
// ============================================================================

const DEFAULT_RUNS = 3;
const TEST_DATA_DIR = path.join(PROJECT_ROOT, 'test-data');

function parseCliArgs() {
  const { values } = parseArgs({
    options: {
      device: { type: 'string', default: 'cpu' },
      runs: { type: 'string', default: String(DEFAULT_RUNS) },
      verbose: { type: 'boolean', default: false },
      'save-json': { type: 'boolean', default: true },
    },
    strict: false
  });
  
  return {
    device: values.device,
    runs: parseInt(values.runs, 10),
    verbose: values.verbose,
    saveJson: values['save-json']
  };
}

// ============================================================================
// Profiling Metrics
// ============================================================================

class ProfileMetrics {
  constructor() {
    this.runs = [];
    this.currentRun = null;
  }
  
  startRun(runNumber) {
    this.currentRun = {
      runNumber,
      startTime: performance.now(),
      phases: {},
      memory: {
        before: new MemorySnapshot(),
        after: null,
        peak: null
      },
      details: {
        filesProcessed: 0,
        chunksCreated: 0,
        chunkingTimes: [],
        embeddingTimes: [],
        batchTimes: [],
        insertionTimes: []
      }
    };
  }
  
  endRun() {
    this.currentRun.endTime = performance.now();
    this.currentRun.totalTime = this.currentRun.endTime - this.currentRun.startTime;
    this.currentRun.memory.after = new MemorySnapshot();
    this.runs.push(this.currentRun);
    return this.currentRun;
  }
  
  startPhase(name) {
    this.currentRun.phases[name] = {
      start: performance.now(),
      end: null,
      duration: null
    };
  }
  
  endPhase(name) {
    const phase = this.currentRun.phases[name];
    if (phase) {
      phase.end = performance.now();
      phase.duration = phase.end - phase.start;
    }
  }
  
  recordChunkingTime(ms) {
    this.currentRun.details.chunkingTimes.push(ms);
  }
  
  recordEmbeddingTime(ms, batchSize = 1) {
    this.currentRun.details.embeddingTimes.push(ms);
    if (batchSize > 1) {
      this.currentRun.details.batchTimes.push({ ms, batchSize });
    }
  }
  
  recordInsertionTime(ms) {
    this.currentRun.details.insertionTimes.push(ms);
  }
  
  incrementFiles() {
    this.currentRun.details.filesProcessed++;
  }
  
  addChunks(count) {
    this.currentRun.details.chunksCreated += count;
  }
  
  getAggregatedResults() {
    if (this.runs.length === 0) return null;
    
    const totalTimes = this.runs.map(r => r.totalTime);
    const avgTotal = totalTimes.reduce((a, b) => a + b, 0) / totalTimes.length;
    
    // Aggregate phase timings
    const phaseNames = Object.keys(this.runs[0].phases);
    const phases = {};
    for (const name of phaseNames) {
      const durations = this.runs.map(r => r.phases[name]?.duration || 0);
      phases[name] = {
        avg: durations.reduce((a, b) => a + b, 0) / durations.length,
        min: Math.min(...durations),
        max: Math.max(...durations),
        runs: durations
      };
    }
    
    // Aggregate details
    const lastRun = this.runs[this.runs.length - 1];
    const allChunkingTimes = this.runs.flatMap(r => r.details.chunkingTimes);
    const allEmbeddingTimes = this.runs.flatMap(r => r.details.embeddingTimes);
    
    return {
      device: null, // Set by caller
      runs: this.runs.length,
      total: {
        avg: avgTotal,
        min: Math.min(...totalTimes),
        max: Math.max(...totalTimes),
        runs: totalTimes
      },
      phases,
      memory: {
        heapBefore: lastRun.memory.before.heapUsed,
        heapAfter: lastRun.memory.after.heapUsed,
        heapDelta: lastRun.memory.after.heapUsed - lastRun.memory.before.heapUsed,
        rssBefore: lastRun.memory.before.rss,
        rssAfter: lastRun.memory.after.rss
      },
      details: {
        filesProcessed: lastRun.details.filesProcessed,
        chunksCreated: lastRun.details.chunksCreated,
        avgChunkingTime: allChunkingTimes.length > 0 
          ? allChunkingTimes.reduce((a, b) => a + b, 0) / allChunkingTimes.length 
          : 0,
        avgEmbeddingTime: allEmbeddingTimes.length > 0
          ? allEmbeddingTimes.reduce((a, b) => a + b, 0) / allEmbeddingTimes.length
          : 0,
        throughput: lastRun.details.chunksCreated / (avgTotal / 1000) // chunks/sec
      }
    };
  }
}

// ============================================================================
// Instrumented Indexing
// ============================================================================

async function runInstrumentedIndexing(config, metrics) {
  // Phase 1: File Discovery
  metrics.startPhase('fileDiscovery');
  const fileDiscovery = new FileDiscovery(config);
  const files = await fileDiscovery.discover();
  metrics.endPhase('fileDiscovery');
  
  console.log(`  Found ${files.length} files`);
  
  // Phase 2: Processor Initialization
  metrics.startPhase('processorInit');
  const processor = await createProcessor(config);
  await processor.initialize();
  metrics.endPhase('processorInit');
  
  console.log(`  Processor: ${processor.getProcessorName()} (${processor.getDescription()})`);
  
  // Phase 3: Chunking (all files)
  metrics.startPhase('chunking');
  resetChunkingStats();
  const allChunks = [];
  
  for (const file of files) {
    const fileStart = performance.now();
    try {
      const content = await fs.readFile(file, 'utf-8');
      const chunks = await smartChunk(content, file, config);
      
      for (const chunk of chunks) {
        allChunks.push({
          text: chunk.text,
          file,
          startLine: chunk.startLine,
          endLine: chunk.endLine
        });
      }
      
      metrics.recordChunkingTime(performance.now() - fileStart);
      metrics.incrementFiles();
      metrics.addChunks(chunks.length);
    } catch (err) {
      // Skip files that can't be read
    }
  }
  metrics.endPhase('chunking');
  
  const chunkingStats = getChunkingStats();
  console.log(`  Chunking: ${allChunks.length} chunks (TreeSitter: ${chunkingStats.treeSitter.total}, Regex: ${chunkingStats.regex.total})`);
  
  // Phase 4: Embedding
  metrics.startPhase('embedding');
  const embeddings = [];
  
  if (processor.supportsBatching()) {
    // GPU: batch processing
    const batchSize = config.embeddingBatchSize || 32;
    for (let i = 0; i < allChunks.length; i += batchSize) {
      const batch = allChunks.slice(i, i + batchSize);
      const batchStart = performance.now();
      
      try {
        const results = await processor.processChunks(batch);
        embeddings.push(...results);
        
        const batchTime = performance.now() - batchStart;
        metrics.recordEmbeddingTime(batchTime, batch.length);
      } catch (err) {
        console.error(`  Batch error: ${err.message}`);
      }
    }
  } else {
    // CPU: sequential processing
    for (const chunk of allChunks) {
      const embedStart = performance.now();
      try {
        const result = await processor.embedSingle(chunk.text);
        embeddings.push({ ...chunk, ...result, success: true });
        metrics.recordEmbeddingTime(performance.now() - embedStart);
      } catch (err) {
        embeddings.push({ ...chunk, success: false, error: err.message });
      }
    }
  }
  metrics.endPhase('embedding');
  
  console.log(`  Embedded: ${embeddings.filter(e => e.success !== false).length} chunks`);
  
  // Phase 5: Vector Store Insertion
  metrics.startPhase('vectorInsertion');
  const cache = new EmbeddingsCache({ ...config, enableCache: false }); // In-memory only
  
  for (const emb of embeddings) {
    if (emb.success !== false && emb.vector) {
      const insertStart = performance.now();
      cache.addToStore({
        file: emb.file,
        startLine: emb.startLine,
        endLine: emb.endLine,
        content: emb.text,
        vector: emb.vector,
        norm: emb.norm || 1.0,
        symbols: []
      });
      metrics.recordInsertionTime(performance.now() - insertStart);
    }
  }
  metrics.endPhase('vectorInsertion');
  
  console.log(`  Stored: ${cache.getVectorStore().length} vectors`);
  
  // Cleanup
  await processor.dispose();
  
  return {
    files: files.length,
    chunks: allChunks.length,
    embeddings: embeddings.filter(e => e.success !== false).length,
    chunkingStats
  };
}

// ============================================================================
// Main Profiling Function
// ============================================================================

async function runProfiling(args) {
  console.log('═══════════════════════════════════════════════════════════════');
  console.log(`  INDEXING PERFORMANCE PROFILER`);
  console.log(`  Device: ${args.device.toUpperCase()}`);
  console.log(`  Runs: ${args.runs}`);
  console.log(`  Target: ${TEST_DATA_DIR}`);
  console.log('═══════════════════════════════════════════════════════════════');
  
  // Load and override config (create a mutable copy)
  const { config: loadedConfig } = await loadConfig(PROJECT_ROOT);
  const config = { ...loadedConfig };
  config.searchDirectory = TEST_DATA_DIR;
  config.device = args.device;
  config.verbose = args.verbose;
  config.enableCache = false; // Don't persist during profiling
  
  // Ensure results directory exists
  await fs.mkdir(RESULTS_DIR, { recursive: true });
  
  const metrics = new ProfileMetrics();
  
  // Run profiling multiple times
  for (let run = 1; run <= args.runs; run++) {
    console.log(`\n─── Run ${run}/${args.runs} ───────────────────────────────────────────`);
    
    // Force GC before each run if available
    if (global.gc) {
      global.gc();
    }
    
    metrics.startRun(run);
    await runInstrumentedIndexing(config, metrics);
    const runResult = metrics.endRun();
    
    console.log(`  Total: ${formatMs(runResult.totalTime)}`);
    console.log(`  Memory: ${formatBytes(runResult.memory.before.heapUsed)} → ${formatBytes(runResult.memory.after.heapUsed)}`);
  }
  
  // Aggregate results
  const results = metrics.getAggregatedResults();
  results.device = args.device;
  results.timestamp = new Date().toISOString();
  results.testDataDir = TEST_DATA_DIR;
  
  // Print summary
  printSummary(results);
  
  // Save JSON results
  if (args.saveJson) {
    const filename = `profile-${args.device}-${Date.now()}.json`;
    const filepath = path.join(RESULTS_DIR, filename);
    await fs.writeFile(filepath, JSON.stringify(results, null, 2));
    console.log(`\n📁 Results saved: ${filepath}`);
  }
  
  return results;
}

function printSummary(results) {
  console.log('\n');
  console.log('═══════════════════════════════════════════════════════════════');
  console.log(`  ${results.device.toUpperCase()} PROFILING RESULTS`);
  console.log('═══════════════════════════════════════════════════════════════');
  
  console.log('\n📊 TIMING BREAKDOWN');
  console.log('───────────────────────────────────────────────────────────────');
  console.log(`  Total Time:         ${formatMs(results.total.avg)} (avg of ${results.runs} runs)`);
  console.log(`                      min: ${formatMs(results.total.min)}, max: ${formatMs(results.total.max)}`);
  console.log('');
  
  // Phase breakdown as table
  console.log('  Phase               Time           % of Total');
  console.log('  ─────────────────────────────────────────────');
  
  const totalAvg = results.total.avg;
  for (const [name, phase] of Object.entries(results.phases)) {
    const pct = ((phase.avg / totalAvg) * 100).toFixed(1);
    const padName = name.padEnd(18);
    const padTime = formatMs(phase.avg).padStart(10);
    console.log(`  ${padName} ${padTime}       ${pct}%`);
  }
  
  console.log('\n💾 MEMORY');
  console.log('───────────────────────────────────────────────────────────────');
  console.log(`  Heap Before:        ${formatBytes(results.memory.heapBefore)}`);
  console.log(`  Heap After:         ${formatBytes(results.memory.heapAfter)}`);
  console.log(`  Heap Delta:         ${formatBytes(results.memory.heapDelta)}`);
  console.log(`  RSS Before:         ${formatBytes(results.memory.rssBefore)}`);
  console.log(`  RSS After:          ${formatBytes(results.memory.rssAfter)}`);
  
  console.log('\n📈 THROUGHPUT');
  console.log('───────────────────────────────────────────────────────────────');
  console.log(`  Files Processed:    ${results.details.filesProcessed}`);
  console.log(`  Chunks Created:     ${results.details.chunksCreated}`);
  console.log(`  Throughput:         ${results.details.throughput.toFixed(2)} chunks/sec`);
  console.log(`  Avg Chunking Time:  ${formatMs(results.details.avgChunkingTime)} per file`);
  console.log(`  Avg Embedding Time: ${formatMs(results.details.avgEmbeddingTime)} per ${results.device === 'cpu' ? 'chunk' : 'batch'}`);
  
  console.log('\n═══════════════════════════════════════════════════════════════\n');
}

// ============================================================================
// Bottleneck Analysis
// ============================================================================

async function analyzeBottlenecks(cpuResults, gpuResults) {
  console.log('\n');
  console.log('═══════════════════════════════════════════════════════════════');
  console.log('  BOTTLENECK ANALYSIS');
  console.log('═══════════════════════════════════════════════════════════════');
  
  // Top 5 hotspots by time
  console.log('\n🔥 TOP 5 HOTSPOTS (by time)');
  console.log('───────────────────────────────────────────────────────────────');
  
  const results = cpuResults || gpuResults;
  if (results) {
    const phases = Object.entries(results.phases)
      .sort((a, b) => b[1].avg - a[1].avg)
      .slice(0, 5);
    
    for (let i = 0; i < phases.length; i++) {
      const [name, phase] = phases[i];
      const pct = ((phase.avg / results.total.avg) * 100).toFixed(1);
      console.log(`  ${i + 1}. ${name.padEnd(20)} ${formatMs(phase.avg).padStart(10)} (${pct}%)`);
    }
  }
  
  // CPU vs GPU comparison
  if (cpuResults && gpuResults) {
    console.log('\n⚖️  CPU vs GPU COMPARISON');
    console.log('───────────────────────────────────────────────────────────────');
    console.log(`  CPU Total:          ${formatMs(cpuResults.total.avg)}`);
    console.log(`  GPU Total:          ${formatMs(gpuResults.total.avg)}`);
    console.log(`  Speedup:            ${(cpuResults.total.avg / gpuResults.total.avg).toFixed(2)}x`);
    console.log('');
    console.log(`  CPU Throughput:     ${cpuResults.details.throughput.toFixed(2)} chunks/sec`);
    console.log(`  GPU Throughput:     ${gpuResults.details.throughput.toFixed(2)} chunks/sec`);
    
    // Phase comparison
    console.log('\n  Phase Comparison:');
    for (const name of Object.keys(cpuResults.phases)) {
      const cpuPhase = cpuResults.phases[name];
      const gpuPhase = gpuResults.phases[name];
      if (cpuPhase && gpuPhase) {
        const speedup = (cpuPhase.avg / gpuPhase.avg).toFixed(2);
        console.log(`    ${name.padEnd(18)} CPU: ${formatMs(cpuPhase.avg).padStart(8)}  GPU: ${formatMs(gpuPhase.avg).padStart(8)}  (${speedup}x)`);
      }
    }
  }
  
  // Recommendations
  console.log('\n💡 RECOMMENDATIONS');
  console.log('───────────────────────────────────────────────────────────────');
  
  if (results) {
    const embeddingPct = (results.phases.embedding?.avg / results.total.avg) * 100;
    const chunkingPct = (results.phases.chunking?.avg / results.total.avg) * 100;
    const initPct = (results.phases.processorInit?.avg / results.total.avg) * 100;
    
    if (embeddingPct > 50) {
      console.log('  - Embedding is the bottleneck (>50% of time)');
      console.log('    → Consider GPU acceleration or larger batch sizes');
    }
    
    if (chunkingPct > 30) {
      console.log('  - Chunking is significant (>30% of time)');
      console.log('    → Tree-sitter parsing may be slow for some languages');
    }
    
    if (initPct > 20) {
      console.log('  - Processor initialization is high (>20% of time)');
      console.log('    → Consider keeping processor warm between operations');
    }
    
    if (results.memory.heapDelta > 500 * 1024 * 1024) {
      console.log('  - High memory usage (>500MB heap growth)');
      console.log('    → Consider streaming or reducing batch sizes');
    }
  }
  
  console.log('\n═══════════════════════════════════════════════════════════════\n');
}

// ============================================================================
// Entry Point
// ============================================================================

async function main() {
  const args = parseCliArgs();
  
  try {
    const results = await runProfiling(args);
    
    // If running comparison mode
    if (args.device === 'compare') {
      console.log('\n🔄 Running CPU profiling...');
      const cpuArgs = { ...args, device: 'cpu' };
      const cpuResults = await runProfiling(cpuArgs);
      
      console.log('\n🔄 Running GPU profiling...');
      const gpuArgs = { ...args, device: 'dml' };
      const gpuResults = await runProfiling(gpuArgs);
      
      await analyzeBottlenecks(cpuResults, gpuResults);
    }
    
    process.exit(0);
  } catch (err) {
    console.error('Profiling failed:', err);
    process.exit(1);
  }
}

main();
