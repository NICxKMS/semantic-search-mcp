/**
 * CLI Parsing and Display Module
 * 
 * Handles command-line argument parsing and startup display.
 * 
 * @module cli
 */

import { createRequire } from 'module';
import { serverLog } from './utils/logger.js';

// Import package.json for version
const require = createRequire(import.meta.url);
const packageJson = require('../package.json');

/**
 * Parses command line arguments for workspace directory.
 * Supports `--workspace=/path` and `--workspace /path` formats.
 * Falls back to cwd if IDE variable expansion fails.
 * 
 * @returns {{ workspaceDir: string|null }} Parsed arguments with workspace directory
 * @example
 * // CLI: node server.js --workspace=/my/project
 * const { workspaceDir } = parseArgs();
 * // workspaceDir === '/my/project'
 */
export function parseArgs() {
  const args = process.argv.slice(2);
  const workspaceIndex = args.findIndex(arg => arg.startsWith('--workspace'));
  let workspaceDir = null;

  if (workspaceIndex !== -1) {
    const arg = args[workspaceIndex];
    let rawWorkspace = null;
    
    if (arg.includes('=')) {
      rawWorkspace = arg.split('=')[1];
    } else if (workspaceIndex + 1 < args.length) {
      rawWorkspace = args[workspaceIndex + 1];
    }
    
    // Check if IDE variable wasn't expanded (contains ${})
    if (rawWorkspace && rawWorkspace.includes('${')) {
      serverLog.warn(`IDE variable not expanded: ${rawWorkspace}, using cwd`);
      workspaceDir = process.cwd();
    } else if (rawWorkspace) {
      workspaceDir = rawWorkspace;
    }
    
    if (workspaceDir) {
      serverLog.info(`Workspace: ${workspaceDir}`);
    }
  }

  return { workspaceDir };
}

/**
 * Prints a formatted startup summary box to stderr.
 * Uses ASCII-safe characters for cross-platform terminal compatibility.
 * 
 * @param {Object} config - Configuration object
 * @param {string} config.embeddingModel - Full model name (will be truncated)
 * @param {number} cacheSize - Number of cached chunks in embeddings cache
 * @param {string} processorDesc - Processor description (e.g., "GPU (CUDA)")
 */
export function printStartupSummary(config, cacheSize, processorDesc) {
  const version = packageJson.version;
  const modelShort = config.embeddingModel.split('/').pop().slice(-28);
  const device = processorDesc.split('(')[0].trim();
  
  const lines = [
    '',
    '+' + '─'.repeat(44) + '+',
    '│  Semantic Search MCP Server v' + version.padEnd(12) + '│',
    '+' + '─'.repeat(44) + '+',
    '│  Device:  ' + device.padEnd(33) + '│',
    '│  Model:   ' + modelShort.padEnd(33) + '│',
    '│  Cached:  ' + (cacheSize + ' chunks').padEnd(33) + '│',
    '+' + '─'.repeat(44) + '+',
    ''
  ];
  
  process.stderr.write(lines.join('\n') + '\n');
}

/**
 * Gets the package version from package.json.
 * @returns {string} Semantic version string (e.g., "1.2.3")
 */
export function getVersion() {
  return packageJson.version;
}
