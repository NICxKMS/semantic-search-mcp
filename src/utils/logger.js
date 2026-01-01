/**
 * Centralized Logging Utility
 * 
 * Provides consistent, level-based logging with timing and progress bar.
 * All output goes to stderr to keep stdout clean for MCP protocol.
 */

// Log levels
export const LogLevel = {
  DEBUG: 0,
  INFO: 1,
  WARN: 2,
  ERROR: 3,
  SILENT: 4
};

// Current log level (can be set via config or env)
let currentLevel = LogLevel.INFO;

// Track timing for steps
const timers = new Map();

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
 * Core log function - clean format: [Component] message
 */
function log(level, tag, message, data = null) {
  if (level < currentLevel) return;
  
  let output = `[${tag}] ${message}`;
  if (data !== null && data !== undefined) {
    if (typeof data === 'object') {
      output += ` ${JSON.stringify(data)}`;
    } else {
      output += ` ${data}`;
    }
  }
  
  console.error(output);
}

/**
 * Logger interface for a specific component
 */
export function createLogger(tag) {
  return {
    debug: (msg, data) => log(LogLevel.DEBUG, tag, msg, data),
    info: (msg, data) => log(LogLevel.INFO, tag, msg, data),
    warn: (msg, data) => log(LogLevel.WARN, tag, msg, data),
    error: (msg, data) => log(LogLevel.ERROR, tag, msg, data),
    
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
      log(LogLevel.INFO, tag, `${message || timer.label} (${formatDuration(duration)})`);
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
        log(LogLevel.INFO, tag, `${label} (${formatDuration(duration)})`);
        return result;
      } catch (error) {
        const duration = Date.now() - start;
        log(LogLevel.ERROR, tag, `${label} failed (${formatDuration(duration)}): ${error.message}`);
        throw error;
      }
    },
    
    /**
     * Log with inline duration
     */
    withTime: (msg, durationMs) => {
      log(LogLevel.INFO, tag, `${msg} (${formatDuration(durationMs)})`);
    }
  };
}

/**
 * Progress Bar - updates in-place with debouncing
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
    const filled = Math.round((filePercent / 100) * this.barWidth);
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
    const elapsed = Date.now() - this.startTime;
    
    // Print newline to preserve current progress bar, then print summary
    process.stderr.write('\n');
    
    const msg = summary || 
      `Complete: ${this.chunksProcessed} chunks from ${this.filesProcessed} files`;
    
    log(LogLevel.INFO, this.tag, `${msg} (${formatDuration(elapsed)})`);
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
    process.stderr.write('\r\x1b[K');
    log(LogLevel.ERROR, this.tag, reason || 'Cancelled');
  }
}

/**
 * Set the global log level
 */
export function setLogLevel(level) {
  if (typeof level === 'string') {
    currentLevel = LogLevel[level.toUpperCase()] ?? LogLevel.INFO;
  } else {
    currentLevel = level;
  }
}

/**
 * Get current log level
 */
export function getLogLevel() {
  return currentLevel;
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
// test change
