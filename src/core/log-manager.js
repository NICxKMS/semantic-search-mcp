/**
 * Log Manager - Centralized Logging Core
 * 
 * Orchestrates all output to stderr to ensure MCP protocol safety on stdout.
 * Manages TTY state to prevent progress bars from being corrupted by log messages.
 * 
 * Features:
 * - Singleton instance
 * - TTY Cursor Management (clears progress bar before logging)
 * - Structured (JSON) & Pretty Printing modes
 * - Log Levels
 * - Robust Error Serialization
 * 
 * @module core/log-manager
 */

import os from 'os';

export const LogLevel = {
  DEBUG: 0,
  INFO: 1,
  SUCCESS: 1, // Same priority as INFO but distinct visual
  WARN: 2,
  ERROR: 3,
  SILENT: 4
};

const LOG_LEVEL_NAMES = {
  [LogLevel.DEBUG]: 'DEBUG',
  [LogLevel.INFO]: 'INFO ',
  [LogLevel.SUCCESS]: 'OK   ',
  [LogLevel.WARN]: 'WARN ',
  [LogLevel.ERROR]: 'ERROR'
};

// Visual indicators for quick status recognition (TTY vs ASCII fallback)
const INDICATORS = {
  tty: {
    [LogLevel.DEBUG]: '🔍',
    [LogLevel.INFO]: 'ℹ️ ',
    [LogLevel.SUCCESS]: '✅',
    [LogLevel.WARN]: '⚠️ ',
    [LogLevel.ERROR]: '❌'
  },
  ascii: {
    [LogLevel.DEBUG]: '[?]',
    [LogLevel.INFO]: '[i]',
    [LogLevel.SUCCESS]: '[+]',
    [LogLevel.WARN]: '[!]',
    [LogLevel.ERROR]: '[X]'
  }
};

const COLORS = {
  reset: '\x1b[0m',
  dim: '\x1b[2m',
  red: '\x1b[31m',
  yellow: '\x1b[33m',
  blue: '\x1b[34m',
  cyan: '\x1b[36m',
  green: '\x1b[32m'
};

class LogManager {
  constructor() {
    this.level = LogLevel.INFO;
    this.activeProgressBar = null;
    this.isTTY = process.stderr.isTTY;
    // Auto-detect format: if strictly not TTY, default to JSON? 
    // For now default to TTY/Text unless env var says otherwise
    this.format = process.env.LOG_FORMAT === 'json' ? 'json' : 'text'; 
  }

  setLevel(level) {
    this.level = level;
  }

  setFormat(format) {
    this.format = format === 'json' ? 'json' : 'text';
  }

  registerProgressBar(bar) {
    this.activeProgressBar = bar;
  }

  unregisterProgressBar(bar) {
    if (this.activeProgressBar === bar) {
      this.activeProgressBar = null;
    }
  }

  /**
   * Safe serializer for Error objects (preserves stack/message) 
   * and handles circular references.
   */
  _serialize(data) {
    if (data instanceof Error) {
      return {
        ...data, // spread first so we can overwrite/normalize standard props
        name: data.name,
        message: data.message,
        stack: data.stack,
        cause: data.cause ? this._serialize(data.cause) : undefined,
      };
    }
    return data;
  }

  _write(level, tag, message, data) {
    if (level < this.level) return;

    if (this.format === 'json') {
      this._writeJson(level, tag, message, data);
    } else {
      this._writeText(level, tag, message, data);
    }
  }

  _writeJson(level, tag, message, data) {
    const record = {
      timestamp: new Date().toISOString(),
      level: LOG_LEVEL_NAMES[level]?.trim(),
      tag,
      message,
      data: data ? this._serialize(data) : undefined
    };
    // Atomic write to stderr with newline
    process.stderr.write(JSON.stringify(record) + '\n');
  }

  _writeText(level, tag, message, data) {
    // 1. Prepare the log line
    const timestamp = new Date().toISOString().split('T')[1].slice(0, 8); // HH:mm:ss
    const levelName = LOG_LEVEL_NAMES[level] || 'UNKNOWN';
    
    let color = COLORS.reset;
    if (level === LogLevel.ERROR) color = COLORS.red;
    else if (level === LogLevel.WARN) color = COLORS.yellow;
    else if (level === LogLevel.DEBUG) color = COLORS.dim;

    const prefix = `${COLORS.dim}${timestamp}${COLORS.reset} ${color}[${levelName}]${COLORS.reset} [${tag}]`;
    let line = `${prefix} ${message}`;

    if (data) {
      if (data instanceof Error) {
        line += `\n${COLORS.red}${data.stack || data.message}${COLORS.reset}`;
      } else if (typeof data === 'object') {
        try {
          line += ` ${COLORS.dim}${JSON.stringify(data, (k, v) => {
             if (v instanceof Error) {
               return { name: v.name, message: v.message, stack: v.stack };
             }
             return v;
          })}${COLORS.reset}`;
        } catch (e) {
          line += ` ${COLORS.dim}[Circular]${COLORS.reset}`;
        }
      } else {
        line += ` ${data}`;
      }
    }

    // 2. Handle TTY state (The ULTRATHINK "Cursor Logic")
    if (this.activeProgressBar && this.isTTY) {
      process.stderr.write('\r\x1b[K');
      console.error(line);
      this.activeProgressBar.render();
    } else {
      console.error(line);
    }
  }

  debug(tag, msg, data) { this._write(LogLevel.DEBUG, tag, msg, data); }
  info(tag, msg, data) { this._write(LogLevel.INFO, tag, msg, data); }
  success(tag, msg, data) { this._write(LogLevel.SUCCESS, tag, msg, data); }
  warn(tag, msg, data) { this._write(LogLevel.WARN, tag, msg, data); }
  error(tag, msg, data) { this._write(LogLevel.ERROR, tag, msg, data); }

  /**
   * Print a phase banner for clear workflow separation
   * @param {string} tag - Component tag
   * @param {string} phaseName - Name of the phase
   */
  phase(tag, phaseName) {
    if (this.format === 'json') {
      this._writeJson(LogLevel.INFO, tag, `Phase: ${phaseName}`, null);
      return;
    }
    const line = '─'.repeat(40);
    const indicator = this.isTTY ? '📁' : '>>';
    this._writeText(LogLevel.INFO, tag, `\n${line}\n${indicator} ${phaseName}\n${line}`, null);
  }
}

export const logManager = new LogManager();
