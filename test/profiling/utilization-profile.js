#!/usr/bin/env node
/**
 * GPU/CPU Utilization Profiler
 * 
 * Deep profiling script to quantify GPU utilization and identify bottlenecks.
 * Instruments embedBatch() timing, tracks GPU idle windows, profiles AsyncBatchQueue
 * behavior, and measures CPU utilization during GPU inference.
 * 
 * Usage:
 *   node test/profiling/utilization-profile.js
 *   node test/profiling/utilization-profile.js --batch-size 32
 *   node test/profiling/utilization-profile.js --concurrency 3
 * 
 * Output:
 *   - Console: Human-readable utilization report
 *   - JSON: test/profiling/results/utilization-{timestamp}.json
 */

import { performance } from 'perf_hooks';
import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';
import { parseArgs } from 'util';

// Suppress ONNX logging for cleaner output
process.env.ORT_LOGGING_LEVEL = 'ERROR';

// Project imports
import { loadConfig } from '../../src/core/config.js';
import { FileDiscovery } from '../../src/indexing/file-discovery.js';
import { smartChunk } from '../../src/text/chunker.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '../..');
const RESULTS_DIR = path.join(__dirname, 'results');
const TEST_DATA_DIR = path.join(PROJECT_ROOT, 'test-data');

// ============================================================================
// CLI Configuration
// ============================================================================

function parseCliArgs() {
  const { values } = parseArgs({
    options: {
      'batch-size': { type: 'string', default: '32' },
      'concurrency': { type: 'string', default: '3' },
      'chunks': { type: 'string', default: '500' },
      'verbose': { type: 'boolean', default: false },
      'help': { type: 'boolean', short: 'h', default: false },
    },
    strict: false
  });
  
  if (values.help) {
    console.log(`
GPU/CPU Utilization Profiler

Usage: node test/profiling/utilization-profile.js [options]

Options:
  --batch-size <n>    Batch size for embedding (default: 32)
  --concurrency <n>   Number of concurrent batches (default: 3)
  --chunks <n>        Number of chunks to process (default: 500)
  --verbose           Enable verbose logging
  -h, --help          Show this help message
`);
    process.exit(0);
  }
  
  return {
    batchSize: parseInt(values['batch-size'], 10),
    concurrency: parseInt(values['concurrency'], 10),
    targetChunks: parseInt(values['chunks'], 10),
    verbose: values.verbose
  };
}

// ============================================================================
// Instrumentation Layer
// ============================================================================

/**
 * Timeline event types for GPU/CPU activity tracking
 */
const EventType = Object.freeze({
  QUEUE_ENQUEUE: 'queue_enqueue',
  QUEUE_START: 'queue_start',
  TOKENIZE_START: 'tokenize_start',
  TOKENIZE_END: 'tokenize_end',
  INFERENCE_START: 'inference_start',
  INFERENCE_END: 'inference_end',
  QUEUE_COMPLETE: 'queue_complete',
  CPU_IDLE_START: 'cpu_idle_start',
  CPU_IDLE_END: 'cpu_idle_end'
});

/**
 * High-resolution timeline tracker for GPU utilization analysis
 */
class UtilizationTimeline {
  constructor() {
    this.events = [];
    this.batchMetrics = new Map(); // batchIndex -> metrics
    this.startTime = null;
    this.endTime = null;
  }
  
  start() {
    this.startTime = performance.now();
  }
  
  end() {
    this.endTime = performance.now();
  }
  
  /**
   * Record a timeline event
   * @param {string} type - Event type from EventType
   * @param {number} batchIndex - Batch index (0-based)
   * @param {object} data - Additional event data
   */
  record(type, batchIndex, data = {}) {
    const timestamp = performance.now();
    this.events.push({
      type,
      batchIndex,
      timestamp,
      relativeTime: this.startTime ? timestamp - this.startTime : 0,
      ...data
    });
    
    // Update batch metrics
    if (!this.batchMetrics.has(batchIndex)) {
      this.batchMetrics.set(batchIndex, {
        batchIndex,
        enqueueTime: null,
        startTime: null,
        tokenizeStart: null,
        tokenizeEnd: null,
        inferenceStart: null,
        inferenceEnd: null,
        completeTime: null
      });
    }
    
    const metrics = this.batchMetrics.get(batchIndex);
    switch (type) {
      case EventType.QUEUE_ENQUEUE:
        metrics.enqueueTime = timestamp;
        break;
      case EventType.QUEUE_START:
        metrics.startTime = timestamp;
        break;
      case EventType.TOKENIZE_START:
        metrics.tokenizeStart = timestamp;
        break;
      case EventType.TOKENIZE_END:
        metrics.tokenizeEnd = timestamp;
        break;
      case EventType.INFERENCE_START:
        metrics.inferenceStart = timestamp;
        break;
      case EventType.INFERENCE_END:
        metrics.inferenceEnd = timestamp;
        // Also capture embedder time from event data
        if (data?.embedderTime) {
          metrics.embedderTime = data.embedderTime;
        }
        break;
      case EventType.QUEUE_COMPLETE:
        metrics.completeTime = timestamp;
        break;
    }
  }
  
  /**
   * Calculate derived metrics for each batch
   */
  calculateBatchMetrics() {
    const results = [];
    
    for (const [index, m] of this.batchMetrics) {
      // Use embedderTime captured from INFERENCE_END event (actual GPU work)
      // This is the combined tokenization + inference time
      const embedderTime = m.embedderTime || (m.inferenceEnd && m.tokenizeStart ? m.inferenceEnd - m.tokenizeStart : null);
      
      const result = {
        batch: index + 1,
        queueWait: m.startTime && m.enqueueTime ? m.startTime - m.enqueueTime : null,
        // tokenizeTime represents the embedder call (tokenize + inference combined)
        tokenizeTime: embedderTime,
        // inferenceTime is minimal post-processing, not actual GPU time
        inferenceTime: embedderTime, // Use embedder time as GPU active time
        totalTime: m.completeTime && m.startTime ? m.completeTime - m.startTime : null,
        gapAfter: null // Calculated below
      };
      results.push(result);
    }
    
    // Sort by batch index
    results.sort((a, b) => a.batch - b.batch);
    
    // Calculate gaps between batches (GPU idle windows)
    // Gap = time from batch N inference end to batch N+1 inference start
    for (let i = 0; i < results.length - 1; i++) {
      const currentEnd = this.batchMetrics.get(i)?.inferenceEnd;
      const nextStart = this.batchMetrics.get(i + 1)?.tokenizeStart; // Use tokenizeStart as it's when embedder begins
      
      if (currentEnd && nextStart && nextStart > currentEnd) {
        results[i].gapAfter = nextStart - currentEnd;
      } else {
        results[i].gapAfter = 0; // Overlap or immediate succession
      }
    }
    
    return results;
  }
  
  /**
   * Calculate overall GPU utilization statistics
   */
  calculateUtilization() {
    const batchMetrics = this.calculateBatchMetrics();
    const wallTime = this.endTime - this.startTime;
    
    // Sum up inference times (GPU active)
    let totalInferenceTime = 0;
    let totalTokenizeTime = 0;
    let totalGapTime = 0;
    let totalQueueWait = 0;
    
    for (const m of batchMetrics) {
      if (m.inferenceTime) totalInferenceTime += m.inferenceTime;
      if (m.tokenizeTime) totalTokenizeTime += m.tokenizeTime;
      if (m.gapAfter) totalGapTime += m.gapAfter;
      if (m.queueWait) totalQueueWait += m.queueWait;
    }
    
    // Calculate actual GPU utilization by finding the total time GPU was busy
    // With concurrency > 1, batches can overlap, but GPU can only run one at a time
    // We need to calculate the span from first batch start to last batch end
    let firstStart = Infinity;
    let lastEnd = 0;
    
    for (const [index, m] of this.batchMetrics) {
      if (m.tokenizeStart && m.tokenizeStart < firstStart) {
        firstStart = m.tokenizeStart;
      }
      if (m.inferenceEnd && m.inferenceEnd > lastEnd) {
        lastEnd = m.inferenceEnd;
      }
    }
    
    // The actual GPU span (from first embedder call to last embedder finish)
    const gpuSpan = lastEnd - firstStart;
    
    // Calculate real utilization: total embedder time / wall time 
    // Note: if > 100%, it means batches were overlapping (concurrent CPU prep)
    const apparentUtilization = wallTime > 0 ? (totalInferenceTime / wallTime) * 100 : 0;
    
    // Calculate effective utilization: GPU span / wall time
    const effectiveUtilization = wallTime > 0 ? (gpuSpan / wallTime) * 100 : 0;
    
    return {
      wallTime,
      totalInferenceTime,
      totalTokenizeTime,
      totalGapTime,
      totalQueueWait,
      gpuSpan,
      gpuUtilization: effectiveUtilization,
      apparentUtilization, // Can be > 100% with concurrency
      tokenizeOverhead: wallTime > 0 ? (totalTokenizeTime / wallTime) * 100 : 0,
      idlePercentage: wallTime > 0 ? ((wallTime - gpuSpan) / wallTime) * 100 : 0,
      batchMetrics
    };
  }
}

/**
 * Instrumented AsyncBatchQueue for profiling
 */
class InstrumentedAsyncBatchQueue {
  constructor(concurrency, timeline) {
    this.concurrency = Math.max(1, concurrency);
    this.timeline = timeline;
    this.queue = [];
    this.running = 0;
    this.results = new Map();
    this.highestIndex = -1;
    this.allEnqueued = false;
    this._flushResolver = null;
  }
  
  enqueue(operation, index) {
    this.highestIndex = Math.max(this.highestIndex, index);
    this.timeline.record(EventType.QUEUE_ENQUEUE, index);
    
    return new Promise((resolve, reject) => {
      this.queue.push({ operation, index, resolve, reject });
      this._tryRunNext();
    });
  }
  
  _tryRunNext() {
    while (this.running < this.concurrency && this.queue.length > 0) {
      const item = this.queue.shift();
      if (!item) break;
      
      this.running++;
      this.timeline.record(EventType.QUEUE_START, item.index, { 
        inFlight: this.running 
      });
      
      this._executeOperation(item);
    }
  }
  
  async _executeOperation(item) {
    const { operation, index, resolve } = item;
    
    try {
      const result = await operation();
      this.results.set(index, { result });
      resolve(result);
    } catch (error) {
      this.results.set(index, { error });
      resolve(undefined);
    } finally {
      this.timeline.record(EventType.QUEUE_COMPLETE, index);
      this.running--;
      this._tryRunNext();
      
      if (this.allEnqueued && this.running === 0 && this.queue.length === 0) {
        this._notifyFlushComplete();
      }
    }
  }
  
  _notifyFlushComplete() {
    if (this._flushResolver) {
      const resolver = this._flushResolver;
      this._flushResolver = null;
      resolver();
    }
  }
  
  _collectResults() {
    const orderedResults = [];
    const errors = new Map();
    
    for (let i = 0; i <= this.highestIndex; i++) {
      const entry = this.results.get(i);
      if (!entry) {
        errors.set(i, new Error(`Missing result for batch ${i}`));
        orderedResults.push(null);
      } else if (entry.error) {
        errors.set(i, entry.error);
        orderedResults.push(null);
      } else {
        orderedResults.push(entry.result);
      }
    }
    
    return { results: orderedResults, errors };
  }
  
  async flush() {
    this.allEnqueued = true;
    
    if (this.running === 0 && this.queue.length === 0) {
      return this._collectResults();
    }
    
    await new Promise(resolve => {
      this._flushResolver = resolve;
    });
    
    return this._collectResults();
  }
}

/**
 * Instrumented GPU processor wrapper that times tokenization vs inference
 */
class InstrumentedGpuProcessor {
  constructor(processor, timeline, verbose = false) {
    this.processor = processor;
    this.timeline = timeline;
    this.verbose = verbose;
    this.batchSize = processor.batchSize;
    this.batchConcurrency = processor.batchConcurrency;
    
    // Track tokenization internals (if accessible)
    this.tokenizationTimes = [];
    this.inferenceTimes = [];
  }
  
  /**
   * Instrumented embedBatch that separates tokenization from inference
   * Note: The actual tokenization happens inside the transformers.js pipeline,
   * but we can measure the overall call time and estimate breakdown
   */
  async embedBatch(texts, batchIndex) {
    if (texts.length === 0) return [];
    if (texts.length === 1) {
      const result = await this.processor.embedSingle(texts[0]);
      return [result];
    }
    
    // Record start - the embedder call includes both tokenization and inference
    // We'll measure the whole call as "GPU active" time since it blocks on GPU
    this.timeline.record(EventType.TOKENIZE_START, batchIndex, {
      textCount: texts.length,
      avgTextLength: texts.reduce((sum, t) => sum + t.length, 0) / texts.length
    });
    
    const embedderStart = performance.now();
    const output = await this.processor.embedder(texts, { pooling: 'mean', normalize: true });
    const embedderEnd = performance.now();
    
    // The embedder call is the combined tokenize+inference - mark as inference time
    // since GPU is busy during this period
    this.timeline.record(EventType.TOKENIZE_END, batchIndex);
    this.timeline.record(EventType.INFERENCE_START, batchIndex);
    
    // Post-processing (vector extraction) - this is CPU work
    const postStart = performance.now();
    const embedDim = output.dims[1];
    const targetDim = this.processor.config.embeddingDimension;
    const results = [];
    
    const useTruncation = targetDim && targetDim < embedDim;
    const copyDim = useTruncation ? targetDim : embedDim;
    
    for (let i = 0; i < texts.length; i++) {
      const srcStart = i * embedDim;
      const vector = new Float32Array(copyDim);
      vector.set(output.data.subarray(srcStart, srcStart + copyDim));
      const norm = this.processor.computeNorm(vector);
      results.push({ vector, norm });
    }
    const postEnd = performance.now();
    
    this.timeline.record(EventType.INFERENCE_END, batchIndex, {
      embedderTime: embedderEnd - embedderStart,
      postProcessTime: postEnd - postStart
    });
    
    // Store timing breakdown - embedder time IS the combined GPU time
    this.inferenceTimes.push({
      batch: batchIndex,
      embedderTime: embedderEnd - embedderStart,
      postProcessTime: postEnd - postStart,
      totalTime: postEnd - embedderStart
    });
    
    return results;
  }
  
  /**
   * Process chunks with instrumented queue
   */
  async processChunks(chunks, customConcurrency = null) {
    const concurrency = customConcurrency || this.batchConcurrency;
    const queue = new InstrumentedAsyncBatchQueue(concurrency, this.timeline);
    const totalBatches = Math.ceil(chunks.length / this.batchSize);
    
    if (this.verbose) {
      console.log(`Processing ${chunks.length} chunks in ${totalBatches} batches (concurrency: ${concurrency})`);
    }
    
    this.timeline.start();
    
    // Enqueue all batches
    for (let i = 0; i < chunks.length; i += this.batchSize) {
      const batch = chunks.slice(i, i + this.batchSize);
      const batchIndex = Math.floor(i / this.batchSize);
      
      queue.enqueue(async () => {
        const texts = batch.map(c => c.text);
        const embeddings = await this.embedBatch(texts, batchIndex);
        
        return batch.map((chunk, j) => ({
          file: chunk.file,
          startLine: chunk.startLine,
          endLine: chunk.endLine,
          content: chunk.text,
          vector: embeddings[j].vector,
          norm: embeddings[j].norm,
          success: true
        }));
      }, batchIndex);
    }
    
    // Wait for all batches
    const { results: batchResults, errors } = await queue.flush();
    
    this.timeline.end();
    
    // Flatten results
    const results = [];
    for (const batchResult of batchResults) {
      if (batchResult) results.push(...batchResult);
    }
    
    return results;
  }
}

// ============================================================================
// CPU Activity Tracker
// ============================================================================

/**
 * Track CPU activity during GPU inference windows
 * Uses process.cpuUsage() to measure actual CPU time
 */
class CpuActivityTracker {
  constructor() {
    this.samples = [];
    this.intervalId = null;
    this.sampleInterval = 5; // ms
    this.lastCpuUsage = null;
    this.lastSampleTime = null;
  }
  
  start() {
    this.lastCpuUsage = process.cpuUsage();
    this.lastSampleTime = performance.now();
    
    this.intervalId = setInterval(() => {
      this._takeSample();
    }, this.sampleInterval);
  }
  
  stop() {
    if (this.intervalId) {
      clearInterval(this.intervalId);
      this.intervalId = null;
    }
    // Take final sample
    this._takeSample();
  }
  
  _takeSample() {
    const now = performance.now();
    const cpuUsage = process.cpuUsage(this.lastCpuUsage);
    const elapsed = now - this.lastSampleTime;
    
    // CPU usage is in microseconds, elapsed is in ms
    const userCpuPercent = (cpuUsage.user / 1000 / elapsed) * 100;
    const systemCpuPercent = (cpuUsage.system / 1000 / elapsed) * 100;
    
    this.samples.push({
      timestamp: now,
      elapsed,
      userPercent: userCpuPercent,
      systemPercent: systemCpuPercent,
      totalPercent: userCpuPercent + systemCpuPercent
    });
    
    this.lastCpuUsage = process.cpuUsage();
    this.lastSampleTime = now;
  }
  
  /**
   * Calculate CPU utilization statistics
   */
  getStatistics() {
    if (this.samples.length === 0) {
      return { avgCpu: 0, peakCpu: 0, samples: 0 };
    }
    
    const cpuValues = this.samples.map(s => s.totalPercent);
    const avgCpu = cpuValues.reduce((a, b) => a + b, 0) / cpuValues.length;
    const peakCpu = Math.max(...cpuValues);
    
    // Calculate time spent at different CPU levels
    let idleTime = 0;
    let lowUsageTime = 0;
    let highUsageTime = 0;
    
    for (const sample of this.samples) {
      if (sample.totalPercent < 10) {
        idleTime += sample.elapsed;
      } else if (sample.totalPercent < 50) {
        lowUsageTime += sample.elapsed;
      } else {
        highUsageTime += sample.elapsed;
      }
    }
    
    const totalTime = idleTime + lowUsageTime + highUsageTime;
    
    return {
      avgCpu,
      peakCpu,
      samples: this.samples.length,
      idlePercent: totalTime > 0 ? (idleTime / totalTime) * 100 : 0,
      lowUsagePercent: totalTime > 0 ? (lowUsageTime / totalTime) * 100 : 0,
      highUsagePercent: totalTime > 0 ? (highUsageTime / totalTime) * 100 : 0
    };
  }
}

// ============================================================================
// Test Data Preparation
// ============================================================================

async function prepareTestChunks(targetCount, verbose = false) {
  // Load config to get proper discovery settings
  const baseConfig = await loadConfig();
  const discoveryConfig = {
    searchDirectory: TEST_DATA_DIR,
    fileExtensions: ['ts', 'tsx', 'js', 'jsx' , 'md', 'json'],
    excludePatterns: baseConfig.excludePatterns || [],
    verbose
  };
  
  const discovery = new FileDiscovery(discoveryConfig);
  await discovery.loadIgnorePatterns();
  const files = await discovery.discover();
  
  if (verbose) {
    console.log(`Found ${files.length} source files in test-data/`);
  }
  
  const allChunks = [];
  
  for (const filePath of files) {
    const content = await fs.readFile(filePath, 'utf-8');
    const relPath = path.relative(TEST_DATA_DIR, filePath);
    const chunks = await smartChunk(content, relPath, baseConfig);
    
    for (const chunk of chunks) {
      if (chunk && chunk.text) {
        allChunks.push({
          file: relPath,
          text: chunk.text,
          startLine: chunk.startLine,
          endLine: chunk.endLine
        });
      }
    }
    
    if (allChunks.length >= targetCount) break;
  }
  
  // Limit to target count
  const result = allChunks.slice(0, targetCount);
  
  if (verbose) {
    console.log(`Prepared ${result.length} chunks for profiling`);
    const avgLen = result.reduce((sum, c) => sum + (c.text?.length || 0), 0) / result.length;
    console.log(`Average chunk length: ${avgLen.toFixed(0)} chars`);
  }
  
  return result;
}

// ============================================================================
// Reporting
// ============================================================================

function formatMs(ms) {
  if (ms === null || ms === undefined) return '-';
  return `${ms.toFixed(1)}ms`;
}

function formatPercent(pct) {
  if (pct === null || pct === undefined) return '-';
  return `${pct.toFixed(1)}%`;
}

function generateReport(utilization, cpuStats, config, timeline) {
  const lines = [];
  
  lines.push('');
  lines.push('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  lines.push('  GPU/CPU UTILIZATION PROFILING RESULTS');
  lines.push('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  lines.push('');
  
  // Configuration
  lines.push('## Configuration');
  lines.push(`- Batch Size: ${config.batchSize}`);
  lines.push(`- Concurrency: ${config.concurrency}`);
  lines.push(`- Chunks Processed: ${config.chunksProcessed}`);
  lines.push(`- Total Batches: ${config.totalBatches}`);
  lines.push('');
  
  // GPU Timeline Analysis
  lines.push('## GPU Timeline Analysis');
  lines.push('');
  lines.push('Note: "Embedder Time" = combined tokenization + GPU inference (cannot be separated)');
  lines.push('');
  lines.push('| Batch | Queue Wait | Embedder Time | Gap After | Notes |');
  lines.push('|-------|------------|---------------|-----------|-------|');
  
  for (const m of utilization.batchMetrics) {
    const notes = [];
    if (m.queueWait > 10) notes.push('delayed');
    if (m.gapAfter > 20) notes.push('gap');
    
    lines.push(`| ${m.batch.toString().padStart(5)} | ${formatMs(m.queueWait).padStart(10)} | ${formatMs(m.tokenizeTime).padStart(13)} | ${formatMs(m.gapAfter).padStart(9)} | ${notes.join(', ')} |`);
  }
  lines.push('');
  
  // GPU Utilization Calculation
  lines.push('## GPU Utilization Calculation');
  lines.push('');
  lines.push(`- **Total Wall Time**: ${formatMs(utilization.wallTime)}`);
  lines.push(`- **GPU Active Span** (first→last batch): ${formatMs(utilization.gpuSpan)}`);
  lines.push(`- **Sum of Embedder Times**: ${formatMs(utilization.totalInferenceTime)}`);
  lines.push(`- **Total Queue Wait Time**: ${formatMs(utilization.totalQueueWait)}`);
  lines.push('');
  lines.push(`### **Effective GPU Utilization: ${formatPercent(utilization.gpuUtilization)}**`);
  lines.push(`(GPU span / wall time)`);
  lines.push('');
  lines.push(`### **Apparent Utilization: ${formatPercent(utilization.apparentUtilization)}**`);
  lines.push(`(Sum of embedder times / wall time - can be >100% with concurrency)`);
  lines.push('');
  lines.push(`### **GPU Idle Time: ${formatPercent(utilization.idlePercentage)}**`);
  lines.push('');
  
  // CPU Analysis
  lines.push('## CPU Analysis During GPU Inference');
  lines.push('');
  lines.push(`- **Average CPU**: ${formatPercent(cpuStats.avgCpu)}`);
  lines.push(`- **Peak CPU**: ${formatPercent(cpuStats.peakCpu)}`);
  lines.push(`- **Samples Taken**: ${cpuStats.samples}`);
  lines.push('');
  lines.push('### CPU Time Distribution:');
  lines.push(`- Idle (<10%): ${formatPercent(cpuStats.idlePercent)}`);
  lines.push(`- Low Usage (10-50%): ${formatPercent(cpuStats.lowUsagePercent)}`);
  lines.push(`- High Usage (>50%): ${formatPercent(cpuStats.highUsagePercent)}`);
  lines.push('');
  
  // Bottleneck Analysis
  lines.push('## Validated Bottlenecks');
  lines.push('');
  
  const bottlenecks = [];
  
  // Check for serialized tokenization (look at embedder time patterns)
  const avgGap = utilization.totalGapTime / Math.max(1, utilization.batchMetrics.length);
  
  // NEW: Check for tokenization contention by analyzing embedder time distribution
  const embedderTimes = utilization.batchMetrics.map(m => m.tokenizeTime).filter(t => t !== null);
  const avgEmbedderTime = embedderTimes.length > 0 ? embedderTimes.reduce((a, b) => a + b, 0) / embedderTimes.length : 0;
  const sumEmbedderTime = embedderTimes.reduce((a, b) => a + b, 0);
  
  // If sum of embedder times >> wall time, there's concurrency
  // But if each batch takes longer than expected, there's contention
  if (utilization.apparentUtilization > 150 && avgEmbedderTime > 400) {
    // With concurrency, batches should ideally take same time as sequential
    // If they're 2-3x slower, tokenization contention is the cause
    bottlenecks.push({
      issue: 'CPU Tokenization Contention',
      evidence: `Avg embedder time ${formatMs(avgEmbedderTime)} with concurrency=${config.concurrency}. ` +
                `Apparent utilization ${formatPercent(utilization.apparentUtilization)} suggests batches run concurrently ` +
                `but compete for CPU during tokenization phase.`,
      impact: `Batches take ${(avgEmbedderTime / 200).toFixed(1)}x longer than they would sequentially (~200ms baseline). ` +
              `Wall time barely improves despite concurrency.`,
      fix: 'Pre-tokenize batches before GPU dispatch OR use worker threads for tokenization'
    });
  }
  
  if (avgGap > 15) {
    bottlenecks.push({
      issue: 'Serial Tokenization Blocking GPU',
      evidence: `Average gap between batches: ${formatMs(avgGap)}. GPU sits idle while CPU tokenizes next batch.`,
      impact: `${formatPercent(utilization.idlePercentage)} of wall time is GPU idle`,
      fix: 'Pre-tokenize next batch while GPU processes current batch'
    });
  }
  
  // Check for low GPU utilization
  if (utilization.gpuUtilization < 60) {
    bottlenecks.push({
      issue: 'Low GPU Utilization',
      evidence: `GPU only active ${formatPercent(utilization.gpuUtilization)} of the time`,
      impact: `Potential ${((100 / Math.max(1, utilization.gpuUtilization)) - 1) * 100 | 0}% speedup available`,
      fix: 'Overlap tokenization with inference via double-buffering'
    });
  }
  
  // Check for CPU underutilization during GPU inference
  if (cpuStats.idlePercent > 30) {
    bottlenecks.push({
      issue: 'CPU Idle During GPU Inference',
      evidence: `CPU idle ${formatPercent(cpuStats.idlePercent)} of the time`,
      impact: 'Wasted CPU cycles that could prepare next batch',
      fix: 'Use separate thread/worker for tokenization'
    });
  }
  
  // Check for queue wait time relative to wall time
  if (utilization.totalQueueWait > utilization.wallTime * 0.5) {
    bottlenecks.push({
      issue: 'High Queue Wait Time',
      evidence: `Batches spent ${formatMs(utilization.totalQueueWait)} waiting (${formatPercent((utilization.totalQueueWait / utilization.wallTime) * 100)} of wall time × batches)`,
      impact: 'Indicates batches are queued but blocked on GPU or tokenization',
      fix: 'With current architecture, queue wait is inherent. Reducing it requires async tokenization.'
    });
  }
  
  if (bottlenecks.length === 0) {
    lines.push('✅ No significant bottlenecks detected. GPU utilization is healthy.');
  } else {
    for (let i = 0; i < bottlenecks.length; i++) {
      const b = bottlenecks[i];
      lines.push(`### ${i + 1}. ${b.issue}`);
      lines.push(`- **Evidence**: ${b.evidence}`);
      lines.push(`- **Impact**: ${b.impact}`);
      lines.push(`- **Recommended Fix**: ${b.fix}`);
      lines.push('');
    }
  }
  
  // Overlap Analysis
  lines.push('## Pipeline Overlap Analysis');
  lines.push('');
  
  const batchMetrics = utilization.batchMetrics;
  let overlappingPairs = 0;
  let totalPairs = 0;
  
  for (let i = 0; i < batchMetrics.length - 1; i++) {
    totalPairs++;
    if (batchMetrics[i].gapAfter <= 5) { // 5ms tolerance for "overlapping"
      overlappingPairs++;
    }
  }
  
  const overlapRatio = totalPairs > 0 ? (overlappingPairs / totalPairs) * 100 : 0;
  lines.push(`- Batch pairs with good overlap: ${overlappingPairs}/${totalPairs} (${formatPercent(overlapRatio)})`);
  lines.push(`- Current concurrency: ${config.concurrency}`);
  
  if (overlapRatio < 80) {
    lines.push(`- ⚠️ Low overlap suggests tokenization is blocking GPU dispatch`);
  } else {
    lines.push(`- ✅ Good pipeline overlap achieved`);
  }
  lines.push('');
  
  // Concurrency Timeline Analysis
  lines.push('## Concurrency Analysis');
  lines.push('');
  
  // Calculate concurrent execution windows using raw timeline data
  const events = [];
  for (const [index, m] of timeline.batchMetrics) {
    if (m.tokenizeStart) events.push({ time: m.tokenizeStart, type: 'start', batch: index });
    if (m.inferenceEnd) events.push({ time: m.inferenceEnd, type: 'end', batch: index });
  }
  events.sort((a, b) => a.time - b.time);
  
  let activeBatches = 0;
  let maxConcurrent = 0;
  let timeAtConcurrency = new Map(); // concurrency level -> duration
  let lastTime = events[0]?.time || 0;
  
  for (const event of events) {
    const duration = event.time - lastTime;
    if (duration > 0 && activeBatches > 0) {
      timeAtConcurrency.set(activeBatches, (timeAtConcurrency.get(activeBatches) || 0) + duration);
    }
    
    if (event.type === 'start') {
      activeBatches++;
      maxConcurrent = Math.max(maxConcurrent, activeBatches);
    } else {
      activeBatches--;
    }
    lastTime = event.time;
  }
  
  lines.push(`- Maximum concurrent batches observed: ${maxConcurrent}`);
  lines.push('');
  lines.push('### Time at each concurrency level:');
  for (let c = 1; c <= maxConcurrent; c++) {
    const time = timeAtConcurrency.get(c) || 0;
    const pct = utilization.wallTime > 0 ? (time / utilization.wallTime) * 100 : 0;
    lines.push(`- ${c} batch(es): ${formatMs(time)} (${formatPercent(pct)})`);
  }
  lines.push('');
  
  // Summary
  lines.push('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  lines.push('  SUMMARY');
  lines.push('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  lines.push('');
  lines.push(`GPU Utilization: ${formatPercent(utilization.gpuUtilization)} | ` +
             `GPU Idle: ${formatPercent(utilization.idlePercentage)} | ` +
             `CPU Avg: ${formatPercent(cpuStats.avgCpu)}`);
  lines.push('');
  
  const avgEmbedderTimeForSummary = utilization.batchMetrics.map(m => m.tokenizeTime).filter(t => t).reduce((a, b) => a + b, 0) / Math.max(1, utilization.batchMetrics.length);
  const hasTokenizationContention = utilization.apparentUtilization > 150 && avgEmbedderTimeForSummary > 400;
  const hasGapBottleneck = avgGap > 15;
  
  if (hasTokenizationContention) {
    lines.push('✅ **HYPOTHESIS VALIDATED**: Tokenization causes CPU contention.');
    lines.push(`   With concurrency=${config.concurrency}, batches compete for CPU during tokenization.`);
    lines.push(`   Each batch takes ~${avgEmbedderTimeForSummary.toFixed(0)}ms instead of ~200ms baseline.`);
    lines.push('   Solution: Pre-tokenize batches OR use worker threads for tokenization.');
  } else if (hasGapBottleneck) {
    lines.push('✅ **HYPOTHESIS VALIDATED**: Tokenization blocks GPU dispatch.');
    lines.push('   GPU waits while CPU tokenizes each batch serially.');
    lines.push('   Solution: Implement double-buffering to pre-tokenize next batch.');
  } else if (utilization.gpuUtilization >= 80) {
    lines.push('✅ GPU utilization is already good. Limited optimization opportunity.');
  } else {
    lines.push('⚠️ Inconclusive. Further investigation needed.');
  }
  lines.push('');
  
  return lines.join('\n');
}

// ============================================================================
// Main Execution
// ============================================================================

async function main() {
  const args = parseCliArgs();
  
  console.log('');
  console.log('╔════════════════════════════════════════════════════════════════════╗');
  console.log('║  GPU/CPU UTILIZATION PROFILER                                      ║');
  console.log('╚════════════════════════════════════════════════════════════════════╝');
  console.log('');
  
  // Ensure results directory exists
  await fs.mkdir(RESULTS_DIR, { recursive: true });
  
  // Load config for GPU mode
  const baseConfig = await loadConfig();
  const config = {
    ...baseConfig,
    device: 'dml',
    embeddingBatchSize: args.batchSize,
    batchConcurrency: args.concurrency,
    verbose: args.verbose
  };
  
  console.log(`📋 Configuration:`);
  console.log(`   Device: ${config.device}`);
  console.log(`   Batch Size: ${args.batchSize}`);
  console.log(`   Concurrency: ${args.concurrency}`);
  console.log(`   Target Chunks: ${args.targetChunks}`);
  console.log('');
  
  // Prepare test data
  console.log('📂 Preparing test chunks...');
  const chunks = await prepareTestChunks(args.targetChunks, args.verbose);
  console.log(`   Loaded ${chunks.length} chunks`);
  console.log('');
  
  // Initialize GPU processor
  console.log('🚀 Initializing GPU processor...');
  const { createProcessor } = await import('../../src/embedding/index.js');
  const processor = await createProcessor(config);
  await processor.initialize();
  console.log(`   ${processor.getDescription()}`);
  console.log('');
  
  // Warmup
  console.log('🔥 Warming up GPU...');
  await processor.warmup();
  console.log('   Warmup complete');
  console.log('');
  
  // Create instrumentation
  const timeline = new UtilizationTimeline();
  const cpuTracker = new CpuActivityTracker();
  const instrumentedProcessor = new InstrumentedGpuProcessor(processor, timeline, args.verbose);
  
  // Override batch size from calibration
  instrumentedProcessor.batchSize = processor.batchSize;
  
  // Run profiled processing
  console.log('⏱️  Running utilization profiling...');
  console.log(`   Processing ${chunks.length} chunks in batches of ${instrumentedProcessor.batchSize}`);
  console.log('');
  
  cpuTracker.start();
  const startTime = performance.now();
  
  const results = await instrumentedProcessor.processChunks(chunks, args.concurrency);
  
  const endTime = performance.now();
  cpuTracker.stop();
  
  const wallTime = endTime - startTime;
  console.log(`   Completed in ${formatMs(wallTime)}`);
  console.log(`   Embedded ${results.length} chunks`);
  console.log('');
  
  // Calculate metrics
  const utilization = timeline.calculateUtilization();
  const cpuStats = cpuTracker.getStatistics();
  
  // Generate report
  const reportConfig = {
    batchSize: instrumentedProcessor.batchSize,
    concurrency: args.concurrency,
    chunksProcessed: chunks.length,
    totalBatches: Math.ceil(chunks.length / instrumentedProcessor.batchSize)
  };
  
  const report = generateReport(utilization, cpuStats, reportConfig, timeline);
  console.log(report);
  
  // Save JSON results
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const jsonPath = path.join(RESULTS_DIR, `utilization-${timestamp}.json`);
  
  const jsonReport = {
    timestamp: new Date().toISOString(),
    config: reportConfig,
    utilization: {
      wallTime: utilization.wallTime,
      totalInferenceTime: utilization.totalInferenceTime,
      totalTokenizeTime: utilization.totalTokenizeTime,
      totalGapTime: utilization.totalGapTime,
      totalQueueWait: utilization.totalQueueWait,
      gpuUtilization: utilization.gpuUtilization,
      tokenizeOverhead: utilization.tokenizeOverhead,
      idlePercentage: utilization.idlePercentage
    },
    batchMetrics: utilization.batchMetrics,
    cpuStats,
    inferenceTimes: instrumentedProcessor.inferenceTimes,
    timeline: timeline.events
  };
  
  await fs.writeFile(jsonPath, JSON.stringify(jsonReport, null, 2));
  console.log(`📊 JSON report saved: ${path.relative(PROJECT_ROOT, jsonPath)}`);
  
  // Cleanup
  await processor.dispose();
  
  console.log('');
  console.log('✅ Profiling complete');
}

main().catch(err => {
  console.error('Fatal error:', err);
  process.exit(1);
});
