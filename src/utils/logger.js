/**
 * Centralized Logging Utility
 * 
 * Facade for the core LogManager.
 * preserves the existing API surface for backward compatibility.
 */

import { logManager, LogLevel } from "../core/log-manager.js";

// Export LogLevel enum
export { LogLevel };

// Track timing for steps
const timers = new Map();

// Cleanup abandoned timers older than 5 minutes (prevents memory leak)
const TIMER_MAX_AGE_MS = 300000;
setInterval(() => {
  const now = Date.now();
  for (const [id, timer] of timers.entries()) {
    if (now - timer.start > TIMER_MAX_AGE_MS) {
      timers.delete(id);
    }
  }
}, TIMER_MAX_AGE_MS).unref(); // unref() prevents interval from blocking process exit

// Startup time for total elapsed
const startupTime = Date.now();

/**
 * Format duration in human-readable form
 */
function formatDuration(ms) {
  if (ms < 1000) return `${ms}ms`;
  if (ms < 60000) return `${(ms / 1000).toFixed(1)}s`;
  const minutes = Math.floor(ms / 60000);
  const seconds = ((ms % 60000) / 1000).toFixed(0);
  return `${minutes}m ${seconds}s`;
}

/**
 * Logger interface for a specific component
 */
export function createLogger(tag) {
  return {
    debug: (msg, data) => logManager.debug(tag, msg, data),
    info: (msg, data) => logManager.info(tag, msg, data),
    success: (msg, data) => logManager.success(tag, msg, data),
    warn: (msg, data) => logManager.warn(tag, msg, data),
    error: (msg, data) => logManager.error(tag, msg, data),
    
    /**
     * Print a phase banner for clear workflow separation
     */
    phase: (phaseName) => logManager.phase(tag, phaseName),
    
    /**
     * Start a timed operation
     * @returns {string} Timer ID
     */
    startTimer: (label) => {
      const id = `${tag}:${label}:${Date.now()}`;
      timers.set(id, { label, start: Date.now() });
      return id;
    },
    
    /**
     * End a timed operation and log the result
     */
    endTimer: (id, message) => {
      const timer = timers.get(id);
      if (!timer) return 0;
      
      const duration = Date.now() - timer.start;
      timers.delete(id);
      logManager.info(tag, `${message || timer.label} (${formatDuration(duration)})`);
      return duration;
    },
    
    /**
     * Log with timing in one call
     */
    timed: async (label, fn) => {
      const start = Date.now();
      try {
        const result = await fn();
        const duration = Date.now() - start;
        logManager.info(tag, `${label} (${formatDuration(duration)})`);
        return result;
      } catch (error) {
        const duration = Date.now() - start;
        logManager.error(tag, `${label} failed (${formatDuration(duration)}): ${error.message}`);
        throw error;
      }
    },
    
    /**
     * Log with inline duration
     */
    withTime: (msg, durationMs) => {
      logManager.info(tag, `${msg} (${formatDuration(durationMs)})`);
    }
  };
}

/**
 * Progress Bar - updates in-place with debouncing
 * Now coordinates with LogManager to prevent visual corruption.
 */
export class ProgressBar {
  constructor(tag, options = {}) {
    this.tag = tag;
    this.debounceMs = options.debounceMs || 500;
    this.barWidth = options.barWidth || 20;
    this.startTime = Date.now();
    this.lastUpdate = 0;
    this.pendingUpdate = null;
    this.isComplete = false;
    this.isStarted = false;
    
    // Progress state
    this.currentFile = '';
    this.filesProcessed = 0;
    this.totalFiles = 0;
    this.chunksProcessed = 0;
    this.totalChunks = 0;
  }
  
  /**
   * Start the progress bar (force initial render)
   */
  start(state) {
    this.update(state);
    this.isStarted = true;
    logManager.registerProgressBar(this);
    this.render();
  }
  
  /**
   * Update progress (debounced)
   */
  update(state) {
    if (state.currentFile !== undefined) this.currentFile = state.currentFile;
    if (state.filesProcessed !== undefined) this.filesProcessed = state.filesProcessed;
    if (state.totalFiles !== undefined) this.totalFiles = state.totalFiles;
    if (state.chunksProcessed !== undefined) this.chunksProcessed = state.chunksProcessed;
    if (state.totalChunks !== undefined) this.totalChunks = state.totalChunks;
    
    if (!this.isStarted) return; // Don't render until started
    
    const now = Date.now();
    
    // Debounce updates
    if (now - this.lastUpdate < this.debounceMs) {
      // Schedule pending update
      if (!this.pendingUpdate) {
        this.pendingUpdate = setTimeout(() => {
          this.pendingUpdate = null;
          this.render();
        }, this.debounceMs);
      }
      return;
    }
    
    this.render();
  }
  
  /**
   * Increment files and optionally chunks (for tight loops)
   */
  tick(fileName, addedChunks = 0) {
    this.filesProcessed++;
    this.chunksProcessed += addedChunks;
    if (fileName) this.currentFile = fileName;
    this.update({});
  }
  
  /**
   * Render progress bar to stderr
   */
  render() {
    if (this.isComplete) return;
    
    this.lastUpdate = Date.now();
    const elapsed = Date.now() - this.startTime;
    
    // Calculate file progress
    const filePercent = this.totalFiles > 0 
      ? Math.round((this.filesProcessed / this.totalFiles) * 100) 
      : 0;
    
    // Build progress bar (ASCII for Windows compatibility)
    const filled = Math.min(this.barWidth, Math.round((filePercent / 100) * this.barWidth));
    const empty = this.barWidth - filled;
    const bar = '#'.repeat(filled) + '-'.repeat(empty);
    
    // Calculate speed (chunks per second reflects actual work)
    const chunksPerSec = elapsed > 0 ? (this.chunksProcessed / (elapsed / 1000)).toFixed(1) : 0;
    
    // Format elapsed time
    const elapsedSec = (elapsed / 1000).toFixed(1);
    
    // Show elapsed time at 100%, otherwise show current file
    let rightText;
    if (filePercent >= 100) {
      rightText = `${elapsedSec}s`;
    } else {
      // Truncate filename if too long
      const maxFileLen = 25;
      rightText = this.currentFile.length > maxFileLen 
        ? '...' + this.currentFile.slice(-maxFileLen + 3)
        : this.currentFile;
    }
    
    // Build status line
    const status = `[${this.tag}] [${bar}] ${filePercent}% | ` +
      `Files: ${this.filesProcessed}/${this.totalFiles} | ` +
      `Chunks: ${this.chunksProcessed}/${this.totalChunks} | ` +
      `${chunksPerSec} c/s | ${rightText}`;
    
    // Clear line and write status (using \r to return to start of line)
    // LogManager handles line clearing if it interrupts, but we clear line here for our own updates
    process.stderr.write(`\r\x1b[K${status}`);
  }
  
  /**
   * Complete progress and print final summary
   */
  complete(summary) {
    // Clear any pending update
    if (this.pendingUpdate) {
      clearTimeout(this.pendingUpdate);
      this.pendingUpdate = null;
    }
    
    this.isComplete = true;
    logManager.unregisterProgressBar(this);
    
    const elapsed = Date.now() - this.startTime;
    
    // Print newline to preserve current progress bar, then print summary
    process.stderr.write('\n');
    
    const msg = summary || 
      `Complete: ${this.chunksProcessed} chunks from ${this.filesProcessed} files`;
    
    logManager.info(this.tag, `${msg} (${formatDuration(elapsed)})`);
  }
  
  /**
   * Cancel progress (on error)
   */
  cancel(reason) {
    if (this.pendingUpdate) {
      clearTimeout(this.pendingUpdate);
      this.pendingUpdate = null;
    }
    
    this.isComplete = true;
    logManager.unregisterProgressBar(this);
    
    process.stderr.write('\r\x1b[K');
    logManager.error(this.tag, reason || 'Cancelled');
  }
}

/**
 * Set the global log level
 */
export function setLogLevel(level) {
  if (typeof level === 'string') {
    const parsed = LogLevel[level.toUpperCase()];
    if (parsed !== undefined) {
      logManager.setLevel(parsed);
    } else {
      logManager.setLevel(LogLevel.INFO);
    }
  } else {
    logManager.setLevel(level);
  }
}

/**
 * Get current log level
 */
export function getLogLevel() {
  return logManager.level;
}

/**
 * Initialize logging from config
 */
export function initLogging(config) {
  if (config?.logLevel) {
    setLogLevel(config.logLevel);
  } else if (config?.verbose) {
    setLogLevel(LogLevel.DEBUG);
  }
}

/**
 * Get elapsed time since startup
 */
export function getElapsed() {
  return formatDuration(Date.now() - startupTime);
}

// Pre-created loggers for common components
export const serverLog = createLogger('Server');
export const configLog = createLogger('Config');
export const indexerLog = createLogger('Indexer');
export const searchLog = createLogger('Search');
export const cacheLog = createLogger('Cache');
export const embeddingLog = createLogger('Embedding');
export const gpuLog = createLogger('GPU');
export const detectorLog = createLogger('Detector');

export default {
  LogLevel,
  createLogger,
  ProgressBar,
  setLogLevel,
  getLogLevel,
  initLogging,
  getElapsed
};
