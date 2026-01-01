/**
 * File Discovery Module
 * 
 * Handles file system crawling with gitignore-style pattern matching.
 * Uses fdir for fast directory traversal and the 'ignore' package for patterns.
 */

import { fdir } from "fdir";
import fs from "fs/promises";
import path from "path";
import ignore from "ignore";
import { indexerLog as log } from "../utils/logger.js";

/**
 * Discovers files in a directory with gitignore-style filtering.
 * Optimized for large codebases with early directory exclusion.
 */
export class FileDiscovery {
  /**
   * @param {Object} config - Configuration object
   * @param {string} config.searchDirectory - Root directory to search
   * @param {Array<string>} config.fileExtensions - File extensions to include
   * @param {Array<string>} config.excludePatterns - Gitignore-style exclude patterns
   * @param {boolean} [config.verbose] - Enable verbose logging
   */
  constructor(config) {
    this.config = config;
    this.ig = null;
    this.extensions = null;
    this.excludeDirs = null;
  }

  /**
   * Load and compile ignore patterns including .gitignore.
   * @returns {Promise<void>}
   */
  async loadIgnorePatterns() {
    // Build extension filter from config
    this.extensions = new Set(this.config.fileExtensions.map(ext => `.${ext}`));
    
    // Create gitignore-style pattern matcher
    this.ig = ignore();
    
    // Add exclude patterns (already in gitignore format)
    this.ig.add(this.config.excludePatterns);
    
    // Always exclude cache directory
    this.ig.add('.workspace-semantic-index-cache/');
    
    // Try to read actual .gitignore if it exists
    try {
      const gitignorePath = path.join(this.config.searchDirectory, '.gitignore');
      const gitignoreContent = await fs.readFile(gitignorePath, 'utf-8');
      this.ig.add(gitignoreContent);
      if (this.config.verbose) {
        log.info('Loaded .gitignore patterns');
      }
    } catch {
      // No .gitignore, that's fine
    }
    
    if (this.config.verbose) {
      log.info(`Using ${this.config.excludePatterns.length + 1} exclude patterns`);
    }

    // Build set of directory names to exclude
    // This prevents fdir from ENTERING these directories at all (10-100x faster)
    this.excludeDirs = new Set([
      'node_modules', '.git', '.next', 'dist', 'build', '.cache',
      '.workspace-semantic-index-cache', '.turbo', '.pnpm-store', '__pycache__',
      'venv', '.venv', 'target', 'bin', 'obj', 'out', 'coverage',
      '.idea', '.vscode', '.vs', 'vendor', 'bower_components'
    ]);
    
    // Add directory names from config patterns (extract from gitignore format)
    for (const pattern of this.config.excludePatterns) {
      // Extract directory name from patterns like "node_modules/" or "dist/"
      const match = pattern.match(/^([^/*]+)\/?$/);
      if (match) {
        this.excludeDirs.add(match[1]);
      }
    }
  }

  /**
   * Check if a path should be ignored.
   * @param {string} relativePath - Path relative to search directory
   * @returns {boolean} True if path should be ignored
   */
  isIgnored(relativePath) {
    return this.ig ? this.ig.ignores(relativePath) : false;
  }

  /**
   * Discover all files matching the configured criteria.
   * Uses fdir for fast directory crawling with early directory exclusion.
   * 
   * @returns {Promise<Array<string>>} Array of absolute file paths
   */
  async discover() {
    const startTime = Date.now();
    
    // Ensure patterns are loaded
    if (!this.ig) {
      await this.loadIgnorePatterns();
    }

    // Use fdir for fast directory crawling with directory exclusion
    const api = new fdir()
      .withFullPaths()
      .exclude((dirName) => this.excludeDirs.has(dirName))  // Prevent entering ignored dirs!
      .filter((filePath) => {
        // Check extension first (fast)
        if (!this.extensions.has(path.extname(filePath))) {
          return false;
        }
        // Check against gitignore patterns for remaining files
        const relativePath = path.relative(this.config.searchDirectory, filePath);
        return !this.ig.ignores(relativePath);
      })
      .crawl(this.config.searchDirectory);

    const files = await api.withPromise();
    
    log.info(`File discovery: ${files.length} files in ${Date.now() - startTime}ms`);
    return files;
  }
}
