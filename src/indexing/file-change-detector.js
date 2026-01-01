/**
 * File Change Detector Module
 * 
 * Detects file changes using a two-phase hash strategy for optimal performance.
 * Phase 1: Quick hash using mtime+size (no file read)
 * Phase 2: Content hash (only if quick hash differs)
 */

import fs from "fs/promises";
import { hashContent } from "../utils/hash.js";
import { indexerLog as log } from "../utils/logger.js";

/**
 * Detects file changes with minimal I/O using a two-phase hash strategy.
 */
export class FileChangeDetector {
  /**
   * @param {Object} cache - Cache instance with getFileHash/setFileHash methods
   * @param {Object} config - Configuration object
   * @param {number} config.maxFileSize - Maximum file size to process
   * @param {boolean} [config.verbose] - Enable verbose logging
   */
  constructor(cache, config) {
    this.cache = cache;
    this.config = config;
  }

  /**
   * Check if a single file has changed using two-phase hash strategy.
   * 
   * @param {string} file - Absolute file path
   * @returns {Promise<Object|null>} File info if changed, null if unchanged
   */
  async checkFile(file) {
    try {
      const stats = await fs.stat(file);
      
      if (stats.isDirectory()) {
        return null;
      }
      
      if (stats.size > this.config.maxFileSize) {
        return null;
      }
      
      // Phase 1: Quick hash using mtime + size (no file read!)
      const quickHash = `${stats.mtimeMs}:${stats.size}`;
      const cachedHash = this.cache.getFileHash(file);
      
      // If cached hash exists and starts with same quick hash, file unchanged
      if (cachedHash && cachedHash.startsWith(quickHash + ':')) {
        return null;
      }
      
      // Phase 2: Need to read file for content hash
      const content = await fs.readFile(file, "utf-8");
      const contentHash = hashContent(content);
      const fullHash = `${quickHash}:${contentHash}`;
      
      // Double-check: maybe content is same despite mtime change (e.g., git checkout)
      if (cachedHash) {
        const cachedContentHash = cachedHash.split(':')[2];
        if (cachedContentHash === contentHash) {
          // Same content, just update the quick hash portion
          this.cache.setFileHash(file, fullHash);
          return null;
        }
      }
      
      return { file, content, hash: fullHash };
    } catch {
      return null;
    }
  }

  /**
   * Update the hash for a file in the cache.
   * 
   * @param {string} file - Absolute file path
   * @param {string} hash - Hash to store
   */
  updateHash(file, hash) {
    this.cache.setFileHash(file, hash);
  }

  /**
   * Filter a list of files to only those that have changed.
   * Uses batch processing for efficiency with large file sets.
   * 
   * @param {Array<string>} files - Array of file paths to check
   * @returns {Promise<Array<Object>>} Array of changed files with content and hash
   */
  async filterChanged(files) {
    const startTime = Date.now();
    const filesToProcess = [];
    const skippedCount = { unchanged: 0, tooLarge: 0, error: 0, quickSkip: 0 };

    // Process in parallel batches for speed
    const BATCH_SIZE = 500;
    
    for (let i = 0; i < files.length; i += BATCH_SIZE) {
      const batch = files.slice(i, i + BATCH_SIZE);
      
      const results = await Promise.all(
        batch.map(async (file) => {
          try {
            const stats = await fs.stat(file);
            
            if (stats.isDirectory()) {
              return null;
            }
            
            if (stats.size > this.config.maxFileSize) {
              skippedCount.tooLarge++;
              return null;
            }
            
            // Phase 1: Quick hash using mtime + size (no file read!)
            const quickHash = `${stats.mtimeMs}:${stats.size}`;
            const cachedHash = this.cache.getFileHash(file);
            
            // If cached hash exists and starts with same quick hash, file unchanged
            if (cachedHash && cachedHash.startsWith(quickHash + ':')) {
              skippedCount.quickSkip++;
              return null;
            }
            
            // Phase 2: Need to read file for content hash
            const content = await fs.readFile(file, "utf-8");
            const contentHash = hashContent(content);
            const fullHash = `${quickHash}:${contentHash}`;
            
            // Double-check: maybe content is same despite mtime change (e.g., git checkout)
            if (cachedHash) {
              const cachedContentHash = cachedHash.split(':')[2];
              if (cachedContentHash === contentHash) {
                // Same content, just update the quick hash portion
                this.cache.setFileHash(file, fullHash);
                skippedCount.unchanged++;
                return null;
              }
            }
            
            return { file, content, hash: fullHash };
          } catch {
            skippedCount.error++;
            return null;
          }
        })
      );

      for (const result of results) {
        if (result) filesToProcess.push(result);
      }
    }

    const totalSkipped = skippedCount.quickSkip + skippedCount.unchanged;
    log.info(`Pre-filter: ${filesToProcess.length} changed, ${totalSkipped} unchanged (${skippedCount.quickSkip} quick, ${skippedCount.unchanged} content-match), ${skippedCount.tooLarge} too large, ${skippedCount.error} errors (${Date.now() - startTime}ms)`);
    return filesToProcess;
  }
}
