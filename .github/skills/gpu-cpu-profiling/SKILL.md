---
name: gpu-cpu-profiling
description: Deep performance profiling methodology to identify CPU-GPU pipeline bottlenecks, measure utilization, find optimization opportunities. Use when profiling GPU-accelerated code (DirectML, CUDA, WebGPU), finding pipeline stalls, measuring actual vs theoretical utilization, or identifying CPU contention in concurrent workloads.
---

# GPU/CPU Utilization Profiling

> **STATUS**: Active

## When to Use This Skill

Use this skill when:
- Profiling GPU-accelerated code (DirectML, CUDA, WebGPU)
- Finding pipeline stalls between CPU and GPU
- Measuring actual vs theoretical GPU utilization
- Identifying CPU contention in concurrent workloads
- Debugging slow embedding/inference performance
- Optimizing batch processing pipelines

Do NOT use this skill when:
- Profiling pure CPU workloads without GPU involvement
- Simple timing measurements (use basic `performance.now()` instead)
- Memory-only profiling (use heap snapshots instead)

## Methodology Overview

```
Phase 1: Create instrumentation profiler
    ↓
Phase 2: Run baseline (single-threaded) measurements
    ↓
Phase 3: Run concurrent measurements
    ↓
Phase 4: Compare and calculate utilization gaps
    ↓
Phase 5: Identify root causes from timing data
```

## Phase 1: Instrumentation Setup

### Timeline Event Tracker

Track discrete events for GPU/CPU activity:

```javascript
import { performance } from 'perf_hooks';

/**
 * Timeline event types for GPU/CPU activity tracking
 */
const EventType = Object.freeze({
  QUEUE_ENQUEUE: 'queue_enqueue',   // Batch added to queue
  QUEUE_START: 'queue_start',        // Batch processing begins
  TOKENIZE_START: 'tokenize_start',  // CPU tokenization starts
  TOKENIZE_END: 'tokenize_end',      // CPU tokenization ends
  INFERENCE_START: 'inference_start', // GPU inference starts
  INFERENCE_END: 'inference_end',     // GPU inference ends
  QUEUE_COMPLETE: 'queue_complete'    // Batch fully processed
});

/**
 * High-resolution timeline tracker
 */
class UtilizationTimeline {
  constructor() {
    this.events = [];
    this.batchMetrics = new Map();
    this.startTime = null;
    this.endTime = null;
  }
  
  start() { this.startTime = performance.now(); }
  end() { this.endTime = performance.now(); }
  
  record(type, batchIndex, data = {}) {
    const timestamp = performance.now();
    this.events.push({
      type,
      batchIndex,
      timestamp,
      relativeTime: this.startTime ? timestamp - this.startTime : 0,
      ...data
    });
    
    // Update batch metrics map
    if (!this.batchMetrics.has(batchIndex)) {
      this.batchMetrics.set(batchIndex, {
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
      case EventType.QUEUE_ENQUEUE: metrics.enqueueTime = timestamp; break;
      case EventType.QUEUE_START: metrics.startTime = timestamp; break;
      case EventType.TOKENIZE_START: metrics.tokenizeStart = timestamp; break;
      case EventType.TOKENIZE_END: metrics.tokenizeEnd = timestamp; break;
      case EventType.INFERENCE_START: metrics.inferenceStart = timestamp; break;
      case EventType.INFERENCE_END: 
        metrics.inferenceEnd = timestamp;
        if (data?.embedderTime) metrics.embedderTime = data.embedderTime;
        break;
      case EventType.QUEUE_COMPLETE: metrics.completeTime = timestamp; break;
    }
  }
}
```

### CPU Activity Tracker

Monitor CPU usage during GPU inference windows:

```javascript
/**
 * Track CPU activity during GPU inference
 * Uses process.cpuUsage() for actual CPU time measurement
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
    this.intervalId = setInterval(() => this._takeSample(), this.sampleInterval);
  }
  
  stop() {
    if (this.intervalId) {
      clearInterval(this.intervalId);
      this.intervalId = null;
    }
    this._takeSample(); // Final sample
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
  
  getStatistics() {
    if (this.samples.length === 0) return { avgCpu: 0, peakCpu: 0, samples: 0 };
    
    const cpuValues = this.samples.map(s => s.totalPercent);
    const avgCpu = cpuValues.reduce((a, b) => a + b, 0) / cpuValues.length;
    const peakCpu = Math.max(...cpuValues);
    
    // Calculate time at different CPU levels
    let idleTime = 0, lowUsageTime = 0, highUsageTime = 0;
    for (const sample of this.samples) {
      if (sample.totalPercent < 10) idleTime += sample.elapsed;
      else if (sample.totalPercent < 50) lowUsageTime += sample.elapsed;
      else highUsageTime += sample.elapsed;
    }
    const totalTime = idleTime + lowUsageTime + highUsageTime;
    
    return {
      avgCpu, peakCpu, samples: this.samples.length,
      idlePercent: totalTime > 0 ? (idleTime / totalTime) * 100 : 0,
      lowUsagePercent: totalTime > 0 ? (lowUsageTime / totalTime) * 100 : 0,
      highUsagePercent: totalTime > 0 ? (highUsageTime / totalTime) * 100 : 0
    };
  }
}
```

## Phase 2: Key Metrics to Capture

### Per-Batch Metrics

| Metric | What It Measures | Why It Matters |
|--------|------------------|----------------|
| **Queue Wait** | Time from enqueue to start | Reveals concurrency bottlenecks |
| **Tokenize Time** | CPU preprocessing duration | Often the hidden bottleneck |
| **Inference Time** | Actual GPU compute time | Core GPU utilization |
| **Gap After** | Idle time before next batch | Pipeline bubble detection |
| **Total Time** | End-to-end batch duration | Overall efficiency |

### Utilization Calculations

```javascript
calculateUtilization() {
  const wallTime = this.endTime - this.startTime;
  
  let totalInferenceTime = 0;
  let totalGapTime = 0;
  let totalQueueWait = 0;
  
  for (const m of batchMetrics) {
    if (m.inferenceTime) totalInferenceTime += m.inferenceTime;
    if (m.gapAfter) totalGapTime += m.gapAfter;
    if (m.queueWait) totalQueueWait += m.queueWait;
  }
  
  // Find GPU span (first batch start to last batch end)
  let firstStart = Infinity, lastEnd = 0;
  for (const [_, m] of this.batchMetrics) {
    if (m.tokenizeStart < firstStart) firstStart = m.tokenizeStart;
    if (m.inferenceEnd > lastEnd) lastEnd = m.inferenceEnd;
  }
  const gpuSpan = lastEnd - firstStart;
  
  return {
    wallTime,
    gpuSpan,
    // Effective utilization: how much of wall time GPU was busy
    gpuUtilization: (gpuSpan / wallTime) * 100,
    // Apparent utilization: sum of GPU times (can be >100% with concurrency)
    apparentUtilization: (totalInferenceTime / wallTime) * 100,
    // Idle percentage: time GPU was waiting
    idlePercentage: ((wallTime - gpuSpan) / wallTime) * 100,
    totalGapTime,
    totalQueueWait
  };
}
```

## Phase 3: GPU Idle Window Detection

Identify gaps between batches where GPU sits idle:

```javascript
// Calculate gaps between consecutive batches
for (let i = 0; i < results.length - 1; i++) {
  const currentEnd = batchMetrics.get(i)?.inferenceEnd;
  const nextStart = batchMetrics.get(i + 1)?.tokenizeStart;
  
  if (currentEnd && nextStart && nextStart > currentEnd) {
    results[i].gapAfter = nextStart - currentEnd; // GPU idle window
  } else {
    results[i].gapAfter = 0; // Overlap (good!) or immediate succession
  }
}
```

## Phase 4: Bottleneck Identification

### Common Bottleneck Patterns

| Pattern | Evidence | Root Cause | Fix |
|---------|----------|------------|-----|
| **Serial Tokenization** | `avgGap > 15ms` | GPU waits for CPU tokenization | Pre-tokenize next batch |
| **CPU Contention** | `apparentUtilization > 150%` with slow batches | Concurrent batches fight for CPU | Worker threads for tokenization |
| **Low GPU Utilization** | `gpuUtilization < 60%` | Pipeline not saturated | Increase concurrency or batch size |
| **CPU Idle During GPU** | `cpuStats.idlePercent > 30%` | Wasted cycles | Prepare next batch during inference |

### Automated Bottleneck Detection

```javascript
function detectBottlenecks(utilization, cpuStats, config) {
  const bottlenecks = [];
  const avgGap = utilization.totalGapTime / utilization.batchMetrics.length;
  const avgEmbedderTime = /* calculate from batch metrics */;
  
  // Check for tokenization contention with concurrency
  if (utilization.apparentUtilization > 150 && avgEmbedderTime > 400) {
    bottlenecks.push({
      issue: 'CPU Tokenization Contention',
      evidence: `Avg embedder time ${avgEmbedderTime}ms with concurrency=${config.concurrency}`,
      impact: `Batches take ${(avgEmbedderTime / 200).toFixed(1)}x longer than sequential baseline`,
      fix: 'Pre-tokenize batches OR use worker threads for tokenization'
    });
  }
  
  // Check for serial blocking
  if (avgGap > 15) {
    bottlenecks.push({
      issue: 'Serial Tokenization Blocking GPU',
      evidence: `Average gap between batches: ${avgGap}ms`,
      impact: `${utilization.idlePercentage}% GPU idle time`,
      fix: 'Implement double-buffering to pre-tokenize next batch'
    });
  }
  
  // Check for low utilization
  if (utilization.gpuUtilization < 60) {
    bottlenecks.push({
      issue: 'Low GPU Utilization',
      evidence: `GPU only active ${utilization.gpuUtilization}% of time`,
      impact: `Potential ${((100 / utilization.gpuUtilization) - 1) * 100}% speedup available`,
      fix: 'Overlap tokenization with inference via double-buffering'
    });
  }
  
  return bottlenecks;
}
```

## Phase 5: JSON Report Generation

Save structured results for analysis:

```javascript
const jsonReport = {
  timestamp: new Date().toISOString(),
  config: {
    batchSize: config.batchSize,
    concurrency: config.concurrency,
    chunksProcessed: chunks.length,
    totalBatches: Math.ceil(chunks.length / config.batchSize)
  },
  utilization: {
    wallTime: utilization.wallTime,
    totalInferenceTime: utilization.totalInferenceTime,
    totalGapTime: utilization.totalGapTime,
    gpuUtilization: utilization.gpuUtilization,
    idlePercentage: utilization.idlePercentage
  },
  batchMetrics: utilization.batchMetrics,
  cpuStats: cpuTracker.getStatistics(),
  timeline: timeline.events // Raw events for visualization
};

await fs.writeFile(
  `results/utilization-${timestamp}.json`,
  JSON.stringify(jsonReport, null, 2)
);
```

## CLI Template

```javascript
#!/usr/bin/env node
import { parseArgs } from 'util';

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
```

## Common Edge Cases

- **Cold start skew**: First batch includes model loading. Run warmup before profiling.
- **GC pauses**: Sudden spikes may be garbage collection. Look for patterns.
- **Thermal throttling**: Long runs may show degradation. Monitor for declining performance.
- **Memory pressure**: High RSS can cause swapping. Check `process.memoryUsage()`.

## Interpretation Guide

### Good Profile (Target State)
```
GPU Utilization: >80%
GPU Idle: <20%
CPU Avg: 30-70% (actively preparing batches)
Batch overlap: >80% of pairs
```

### Problem Profile (Needs Optimization)
```
GPU Utilization: <60%
GPU Idle: >40%
Large gaps between batches (>15ms)
CPU idle during GPU inference
```

## Resources

- [utilization-profile.js](test/profiling/utilization-profile.js) - Full implementation example
- [INDEXING-PROFILING-REPORT.md](docs/INDEXING-PROFILING-REPORT.md) - Real profiling results

## Checklist

Before profiling:
- [ ] Suppress ONNX/framework logging (`ORT_LOGGING_LEVEL=ERROR`)
- [ ] Run warmup pass before measurements
- [ ] Isolate workload (no concurrent processes)
- [ ] Set appropriate sample size (500+ chunks recommended)

During analysis:
- [ ] Compare baseline (concurrency=1) vs concurrent runs
- [ ] Check for consistent patterns across batches
- [ ] Identify the dominant bottleneck first
- [ ] Quantify potential speedup before optimizing
