/**
 * Reusable Profiler Utility
 * 
 * Provides consistent profiling across the codebase with:
 * - High-resolution timing (nanosecond precision)
 * - Memory tracking
 * - Statistical analysis (min, max, avg, p50, p95, p99)
 * - Multiple output formats (console, JSON, markdown)
 */

/**
 * Statistics calculator for a series of measurements
 */
export class Stats {
  constructor(values = []) {
    this.values = [...values].sort((a, b) => a - b);
    this.count = this.values.length;
    
    if (this.count === 0) {
      this.total = 0;
      this.min = 0;
      this.max = 0;
      this.avg = 0;
      this.stddev = 0;
      this.p50 = 0;
      this.p95 = 0;
      this.p99 = 0;
    } else {
      this.total = this.values.reduce((a, b) => a + b, 0);
      this.min = this.values[0];
      this.max = this.values[this.count - 1];
      this.avg = this.total / this.count;
      
      // Standard deviation
      const variance = this.values.reduce((acc, val) => acc + Math.pow(val - this.avg, 2), 0) / this.count;
      this.stddev = Math.sqrt(variance);
      
      // Percentiles
      this.p50 = this.percentile(50);
      this.p95 = this.percentile(95);
      this.p99 = this.percentile(99);
    }
  }
  
  percentile(p) {
    if (this.count === 0) return 0;
    const index = Math.ceil((p / 100) * this.count) - 1;
    return this.values[Math.max(0, Math.min(index, this.count - 1))];
  }
}

/**
 * Memory snapshot
 */
export class MemorySnapshot {
  constructor() {
    const usage = process.memoryUsage();
    this.heapUsed = usage.heapUsed;
    this.heapTotal = usage.heapTotal;
    this.external = usage.external;
    this.arrayBuffers = usage.arrayBuffers;
    this.rss = usage.rss;
    this.timestamp = process.hrtime.bigint();
  }
  
  static delta(before, after) {
    return {
      heapUsed: after.heapUsed - before.heapUsed,
      heapTotal: after.heapTotal - before.heapTotal,
      external: after.external - before.external,
      arrayBuffers: after.arrayBuffers - before.arrayBuffers,
      rss: after.rss - before.rss,
      elapsedNs: Number(after.timestamp - before.timestamp)
    };
  }
}

/**
 * Format bytes to human-readable string
 */
export function formatBytes(bytes) {
  const absBytes = Math.abs(bytes);
  const sign = bytes < 0 ? '-' : '';
  
  if (absBytes < 1024) return `${sign}${absBytes}B`;
  if (absBytes < 1024 * 1024) return `${sign}${(absBytes / 1024).toFixed(1)}KB`;
  if (absBytes < 1024 * 1024 * 1024) return `${sign}${(absBytes / (1024 * 1024)).toFixed(1)}MB`;
  return `${sign}${(absBytes / (1024 * 1024 * 1024)).toFixed(2)}GB`;
}

/**
 * Format nanoseconds to human-readable string
 */
export function formatTime(ns) {
  if (ns < 1000) return `${ns.toFixed(0)}ns`;
  if (ns < 1000000) return `${(ns / 1000).toFixed(2)}us`;
  if (ns < 1000000000) return `${(ns / 1000000).toFixed(2)}ms`;
  return `${(ns / 1000000000).toFixed(2)}s`;
}

/**
 * Format milliseconds to human-readable string
 */
export function formatMs(ms) {
  if (ms < 0.001) return `${(ms * 1000000).toFixed(0)}ns`;
  if (ms < 1) return `${(ms * 1000).toFixed(2)}us`;
  if (ms < 1000) return `${ms.toFixed(2)}ms`;
  return `${(ms / 1000).toFixed(2)}s`;
}

/**
 * High-resolution timer using process.hrtime.bigint()
 */
export class Timer {
  constructor() {
    this.startTime = null;
    this.endTime = null;
  }
  
  start() {
    this.startTime = process.hrtime.bigint();
    this.endTime = null;
    return this;
  }
  
  stop() {
    this.endTime = process.hrtime.bigint();
    return this;
  }
  
  /** Get elapsed time in nanoseconds */
  get elapsedNs() {
    const end = this.endTime ?? process.hrtime.bigint();
    return Number(end - this.startTime);
  }
  
  /** Get elapsed time in milliseconds */
  get elapsedMs() {
    return this.elapsedNs / 1000000;
  }
  
  /** Get elapsed time in seconds */
  get elapsedSec() {
    return this.elapsedNs / 1000000000;
  }
}

/**
 * Operation timing record
 */
class OperationRecord {
  constructor(name) {
    this.name = name;
    this.durations = []; // In nanoseconds
    this.errors = [];
    this.memoryBefore = null;
    this.memoryAfter = null;
    this.startTime = null;
  }
  
  start() {
    this.startTime = process.hrtime.bigint();
    this.memoryBefore = new MemorySnapshot();
  }
  
  end(error = null) {
    if (this.startTime === null) {
      throw new Error(`Operation '${this.name}' was not started`);
    }
    
    const endTime = process.hrtime.bigint();
    const duration = Number(endTime - this.startTime);
    
    if (error) {
      this.errors.push({ duration, error: error.message || String(error) });
    } else {
      this.durations.push(duration);
    }
    
    this.memoryAfter = new MemorySnapshot();
    this.startTime = null;
    
    return duration;
  }
  
  record(durationNs, error = null) {
    if (error) {
      this.errors.push({ duration: durationNs, error: error.message || String(error) });
    } else {
      this.durations.push(durationNs);
    }
  }
  
  getStats() {
    return new Stats(this.durations);
  }
  
  getMemoryDelta() {
    if (this.memoryBefore && this.memoryAfter) {
      return MemorySnapshot.delta(this.memoryBefore, this.memoryAfter);
    }
    return null;
  }
}

/**
 * Checkpoint record
 */
class CheckpointRecord {
  constructor(name, timestamp, memorySnapshot, data = null) {
    this.name = name;
    this.timestamp = timestamp;
    this.memory = memorySnapshot;
    this.data = data;
  }
}

/**
 * Main Profiler class
 */
export class Profiler {
  constructor(name = 'Profiler') {
    this.name = name;
    this.operations = new Map();
    this.checkpoints = [];
    this.memorySnapshots = [];
    this.startTime = process.hrtime.bigint();
    this.activeOperations = new Map(); // Track nested operations
  }
  
  /**
   * Start timing an operation
   * @param {string} operation - Operation name
   * @returns {Profiler} this (for chaining)
   */
  start(operation) {
    if (!this.operations.has(operation)) {
      this.operations.set(operation, new OperationRecord(operation));
    }
    
    const record = this.operations.get(operation);
    record.start();
    this.activeOperations.set(operation, process.hrtime.bigint());
    
    return this;
  }
  
  /**
   * End timing an operation
   * @param {string} operation - Operation name
   * @param {Error|null} error - Optional error if operation failed
   * @returns {number} Duration in nanoseconds
   */
  end(operation, error = null) {
    const record = this.operations.get(operation);
    if (!record) {
      throw new Error(`Operation '${operation}' was not started`);
    }
    
    this.activeOperations.delete(operation);
    return record.end(error);
  }
  
  /**
   * Record a pre-measured operation duration
   * @param {string} operation - Operation name
   * @param {number} durationNs - Duration in nanoseconds
   * @param {Error|null} error - Optional error
   */
  record(operation, durationNs, error = null) {
    if (!this.operations.has(operation)) {
      this.operations.set(operation, new OperationRecord(operation));
    }
    this.operations.get(operation).record(durationNs, error);
  }
  
  /**
   * Record a checkpoint (intermediate point in time)
   * @param {string} name - Checkpoint name
   * @param {*} data - Optional data to attach
   * @returns {Profiler} this (for chaining)
   */
  checkpoint(name, data = null) {
    const cp = new CheckpointRecord(
      name,
      process.hrtime.bigint(),
      new MemorySnapshot(),
      data
    );
    this.checkpoints.push(cp);
    return this;
  }
  
  /**
   * Capture a memory snapshot
   * @param {string} label - Optional label for the snapshot
   * @returns {MemorySnapshot}
   */
  memory(label = null) {
    const snapshot = new MemorySnapshot();
    snapshot.label = label;
    this.memorySnapshots.push(snapshot);
    return snapshot;
  }
  
  /**
   * Measure a function execution
   * @param {string} operation - Operation name
   * @param {Function} fn - Function to measure (can be async)
   * @returns {Promise<*>} Function result
   */
  async measure(operation, fn) {
    this.start(operation);
    try {
      const result = await fn();
      this.end(operation);
      return result;
    } catch (error) {
      this.end(operation, error);
      throw error;
    }
  }
  
  /**
   * Measure a synchronous function execution
   * @param {string} operation - Operation name
   * @param {Function} fn - Synchronous function to measure
   * @returns {*} Function result
   */
  measureSync(operation, fn) {
    this.start(operation);
    try {
      const result = fn();
      this.end(operation);
      return result;
    } catch (error) {
      this.end(operation, error);
      throw error;
    }
  }
  
  /**
   * Get the total elapsed time since profiler creation
   * @returns {number} Elapsed time in nanoseconds
   */
  get totalElapsedNs() {
    return Number(process.hrtime.bigint() - this.startTime);
  }
  
  /**
   * Get the total elapsed time in milliseconds
   * @returns {number}
   */
  get totalElapsedMs() {
    return this.totalElapsedNs / 1000000;
  }
  
  /**
   * Get statistics for all operations
   * @returns {Map<string, Stats>}
   */
  getStats() {
    const stats = new Map();
    for (const [name, record] of this.operations) {
      stats.set(name, record.getStats());
    }
    return stats;
  }
  
  /**
   * Get peak memory usage
   * @returns {{heapUsed: number, heapTotal: number, rss: number}}
   */
  getPeakMemory() {
    let peakHeapUsed = 0;
    let peakHeapTotal = 0;
    let peakRss = 0;
    
    for (const snapshot of this.memorySnapshots) {
      peakHeapUsed = Math.max(peakHeapUsed, snapshot.heapUsed);
      peakHeapTotal = Math.max(peakHeapTotal, snapshot.heapTotal);
      peakRss = Math.max(peakRss, snapshot.rss);
    }
    
    // Also check operations
    for (const record of this.operations.values()) {
      if (record.memoryAfter) {
        peakHeapUsed = Math.max(peakHeapUsed, record.memoryAfter.heapUsed);
        peakHeapTotal = Math.max(peakHeapTotal, record.memoryAfter.heapTotal);
        peakRss = Math.max(peakRss, record.memoryAfter.rss);
      }
    }
    
    return { heapUsed: peakHeapUsed, heapTotal: peakHeapTotal, rss: peakRss };
  }
  
  /**
   * Generate a formatted console report
   * @returns {string}
   */
  report() {
    const stats = this.getStats();
    const peakMemory = this.getPeakMemory();
    
    const lines = [];
    const border = '='.repeat(95);
    const thinBorder = '-'.repeat(95);
    
    lines.push(`+${border}+`);
    lines.push(`| ${'PERFORMANCE PROFILE REPORT'.padStart(54).padEnd(93)} |`);
    lines.push(`| ${`Profile: ${this.name}`.padStart(54).padEnd(93)} |`);
    lines.push(`+${border}+`);
    
    // Header
    const header = [
      'Operation'.padEnd(25),
      'Count'.padStart(8),
      'Total'.padStart(12),
      'Avg'.padStart(12),
      'Min'.padStart(12),
      'Max'.padStart(12),
      'P95'.padStart(12)
    ].join(' | ');
    lines.push(`| ${header} |`);
    lines.push(`+${'-'.repeat(25)}+${'-'.repeat(10)}+${'-'.repeat(14)}+${'-'.repeat(14)}+${'-'.repeat(14)}+${'-'.repeat(14)}+${'-'.repeat(14)}+`);
    
    // Sort by total time descending
    const sortedStats = [...stats.entries()].sort((a, b) => b[1].total - a[1].total);
    
    for (const [name, stat] of sortedStats) {
      const row = [
        name.slice(0, 24).padEnd(25),
        String(stat.count).padStart(8),
        formatTime(stat.total).padStart(12),
        formatTime(stat.avg).padStart(12),
        formatTime(stat.min).padStart(12),
        formatTime(stat.max).padStart(12),
        formatTime(stat.p95).padStart(12)
      ].join(' | ');
      lines.push(`| ${row} |`);
    }
    
    lines.push(`+${border}+`);
    
    // Memory section
    lines.push(`| ${'Memory Profile:'.padEnd(93)} |`);
    lines.push(`| ${'  Peak Heap Used: ' + formatBytes(peakMemory.heapUsed).padEnd(91)} |`);
    lines.push(`| ${'  Peak Heap Total: ' + formatBytes(peakMemory.heapTotal).padEnd(90)} |`);
    lines.push(`| ${'  Peak RSS: ' + formatBytes(peakMemory.rss).padEnd(91)} |`);
    
    // Bottleneck analysis
    if (sortedStats.length > 0) {
      const totalTime = sortedStats.reduce((sum, [, s]) => sum + s.total, 0);
      lines.push(`| ${' '.repeat(93)} |`);
      lines.push(`| ${'Bottleneck Analysis:'.padEnd(93)} |`);
      
      for (let i = 0; i < Math.min(5, sortedStats.length); i++) {
        const [name, stat] = sortedStats[i];
        const pct = ((stat.total / totalTime) * 100).toFixed(1);
        lines.push(`| ${'  ' + (i + 1) + '. ' + name + ': ' + pct + '% of total time'.padEnd(91)} |`);
      }
    }
    
    lines.push(`+${border}+`);
    
    return lines.join('\n');
  }
  
  /**
   * Export profiler data as JSON
   * @returns {object}
   */
  toJSON() {
    const stats = this.getStats();
    const peakMemory = this.getPeakMemory();
    
    const operations = {};
    for (const [name, stat] of stats) {
      const record = this.operations.get(name);
      operations[name] = {
        count: stat.count,
        totalNs: stat.total,
        totalMs: stat.total / 1000000,
        avgNs: stat.avg,
        avgMs: stat.avg / 1000000,
        minNs: stat.min,
        minMs: stat.min / 1000000,
        maxNs: stat.max,
        maxMs: stat.max / 1000000,
        stddevNs: stat.stddev,
        p50Ns: stat.p50,
        p95Ns: stat.p95,
        p99Ns: stat.p99,
        errors: record.errors.length
      };
    }
    
    const checkpoints = this.checkpoints.map((cp, i) => ({
      name: cp.name,
      offsetNs: Number(cp.timestamp - this.startTime),
      offsetMs: Number(cp.timestamp - this.startTime) / 1000000,
      heapUsed: cp.memory.heapUsed,
      data: cp.data
    }));
    
    return {
      name: this.name,
      timestamp: new Date().toISOString(),
      totalElapsedNs: this.totalElapsedNs,
      totalElapsedMs: this.totalElapsedMs,
      peakMemory: {
        heapUsed: peakMemory.heapUsed,
        heapTotal: peakMemory.heapTotal,
        rss: peakMemory.rss
      },
      operations,
      checkpoints
    };
  }
  
  /**
   * Export as markdown table
   * @returns {string}
   */
  toMarkdown() {
    const stats = this.getStats();
    const sortedStats = [...stats.entries()].sort((a, b) => b[1].total - a[1].total);
    
    const lines = [
      `# Performance Profile: ${this.name}`,
      '',
      `Generated: ${new Date().toISOString()}`,
      '',
      '## Operation Timings',
      '',
      '| Operation | Count | Total | Avg | Min | Max | P95 |',
      '|-----------|------:|------:|----:|----:|----:|----:|'
    ];
    
    for (const [name, stat] of sortedStats) {
      lines.push(`| ${name} | ${stat.count} | ${formatTime(stat.total)} | ${formatTime(stat.avg)} | ${formatTime(stat.min)} | ${formatTime(stat.max)} | ${formatTime(stat.p95)} |`);
    }
    
    const peakMemory = this.getPeakMemory();
    lines.push('');
    lines.push('## Memory Profile');
    lines.push('');
    lines.push(`- Peak Heap Used: ${formatBytes(peakMemory.heapUsed)}`);
    lines.push(`- Peak Heap Total: ${formatBytes(peakMemory.heapTotal)}`);
    lines.push(`- Peak RSS: ${formatBytes(peakMemory.rss)}`);
    
    return lines.join('\n');
  }
  
  /**
   * Static helper to wrap an async function with automatic profiling
   * @param {Function} fn - Async function to wrap
   * @param {string} name - Operation name
   * @param {Profiler} profiler - Optional profiler instance (creates new if not provided)
   * @returns {Function} Wrapped function
   */
  static wrap(fn, name, profiler = null) {
    const p = profiler || new Profiler(name);
    
    return async function(...args) {
      p.start(name);
      try {
        const result = await fn.apply(this, args);
        p.end(name);
        return result;
      } catch (error) {
        p.end(name, error);
        throw error;
      }
    };
  }
  
  /**
   * Static helper to wrap a sync function with automatic profiling
   * @param {Function} fn - Sync function to wrap
   * @param {string} name - Operation name
   * @param {Profiler} profiler - Optional profiler instance
   * @returns {Function} Wrapped function
   */
  static wrapSync(fn, name, profiler = null) {
    const p = profiler || new Profiler(name);
    
    return function(...args) {
      p.start(name);
      try {
        const result = fn.apply(this, args);
        p.end(name);
        return result;
      } catch (error) {
        p.end(name, error);
        throw error;
      }
    };
  }
  
  /**
   * Create a child profiler that shares the same start time
   * Useful for hierarchical profiling
   * @param {string} name - Child profiler name
   * @returns {Profiler}
   */
  child(name) {
    const child = new Profiler(name);
    child.startTime = this.startTime;
    return child;
  }
  
  /**
   * Merge another profiler's data into this one
   * @param {Profiler} other - Other profiler to merge
   * @param {string} prefix - Optional prefix for operation names
   */
  merge(other, prefix = '') {
    for (const [name, record] of other.operations) {
      const key = prefix ? `${prefix}.${name}` : name;
      if (!this.operations.has(key)) {
        this.operations.set(key, new OperationRecord(key));
      }
      const target = this.operations.get(key);
      for (const d of record.durations) {
        target.record(d);
      }
      for (const e of record.errors) {
        target.record(e.duration, new Error(e.error));
      }
    }
    
    for (const cp of other.checkpoints) {
      this.checkpoints.push(cp);
    }
    
    for (const snap of other.memorySnapshots) {
      this.memorySnapshots.push(snap);
    }
  }
  
  /**
   * Reset the profiler (clear all data)
   */
  reset() {
    this.operations.clear();
    this.checkpoints = [];
    this.memorySnapshots = [];
    this.activeOperations.clear();
    this.startTime = process.hrtime.bigint();
  }
}

export default Profiler;
