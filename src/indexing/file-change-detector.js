/**
 * File Change Detector Module
 * 
 * Detects file changes using a two-phase hash strategy for optimal performance.
 * Phase 1: Quick hash using mtime+size (no file read)
 * Phase 2: Content hash (only if quick hash differs)
 * 
 * Security: Uses atomic file operations to prevent TOCTOU race conditions (CWE-367)
 */

import fs from "fs/promises";
import pLimit from "p-limit";
import { hashContent } from "../utils/hash.js";
import { indexerLog as log } from "../utils/logger.js";
import { HASH_BATCH_SIZE } from "../core/constants.js";

// Limit concurrent file handle operations to prevent EMFILE errors
const FILE_HANDLE_CONCURRENCY = 50;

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
   * Security: Uses file handle to prevent TOCTOU race condition (CWE-367)
   * 
   * @param {string} file - Absolute file path
   * @returns {Promise<Object|null>} File info if changed, null if unchanged
   */
  async checkFile(file) {
    let handle = null;
    try {
      // Open file handle first for atomic stat+read (prevents TOCTOU)
      handle = await fs.open(file, 'r');
      const stats = await handle.stat();
      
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
      
      // Phase 2: Read file through handle for content hash (same file, no TOCTOU)
      const buffer = await handle.readFile('utf-8');
      const contentHash = hashContent(buffer);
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
      
      return { file, content: buffer, hash: fullHash };
    } catch (error) {
      log.debug?.(`File check error for ${file}: ${error.message}`);
      return null;
    } finally {
      if (handle) {
        await handle.close().catch(() => {});
      }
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
   * Batch update hashes after successful indexing.
   * @param {Map<string, string>} fileHashMap - Map of file paths to hashes
   */
  updateHashes(fileHashMap) {
    for (const [file, hash] of fileHashMap) {
      this.cache.setFileHash(file, hash);
    }
  }

  /**
   * Delete a file's hash tracking.
   * @param {string} file - File path to remove
   */
  deleteHash(file) {
    this.cache.deleteFileHash(file);
  }

  /**
   * Clear all tracked hashes (for force reindex).
   */
  clearAll() {
    this.cache.fileHashes = new Map();
  }

  /**
   * Get all tracked file paths.
   * @returns {string[]} Array of tracked file paths
   */
  getTrackedFiles() {
    return Array.from(this.cache.fileHashes.keys());
  }

  /**
   * Filter a list of files to only those that have changed.
   * Uses batch processing for efficiency with large file sets.
   * Security: Uses file handles to prevent TOCTOU race conditions (CWE-367)
   * 
   * @param {Array<string>} files - Array of file paths to check
   * @returns {Promise<Array<Object>>} Array of changed files with content and hash
   */
  async filterChanged(files) {
    const startTime = Date.now();
    const filesToProcess = [];
    const skippedCount = { unchanged: 0, tooLarge: 0, error: 0, quickSkip: 0 };

    // Process in parallel batches for speed
    const limit = pLimit(FILE_HANDLE_CONCURRENCY);
    
    for (let i = 0; i < files.length; i += HASH_BATCH_SIZE) {
      const batch = files.slice(i, i + HASH_BATCH_SIZE);
      
      const results = await Promise.all(
        batch.map(file => limit(async () => {
          let handle = null;
          try {
            // Open file handle first for atomic stat+read (prevents TOCTOU)
            handle = await fs.open(file, 'r');
            const stats = await handle.stat();
            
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
            
            // Phase 2: Read through handle for content hash (same file, no TOCTOU)
            const content = await handle.readFile('utf-8');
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
          } catch (error) {
            log.debug?.(`File check error for ${file}: ${error.message}`);
            skippedCount.error++;
            return null;
          } finally {
            if (handle) {
              await handle.close().catch(() => {});
            }
          }
        }))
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
