/**
 * Embeddings Cache - Facade for cache operations
 * 
 * Coordinates WalManager, CacheSerializer, and VectorStore components.
 * Provides the public API for caching embeddings with crash recovery.
 * 
 * @module core/cache
 */

import fs from "fs/promises";
import path from "path";
import { WalManager, WAL_ENTRY_TYPES } from "./wal-manager.js";
import { CacheSerializer } from "./cache-serializer.js";
import { VectorStore } from "./vector-store.js";
import { cacheLog as log } from "../utils/logger.js";

export class EmbeddingsCache {
  /**
   * Creates a new EmbeddingsCache instance.
   * @param {object} config - Configuration object
   */
  constructor(config) {
    // V8 optimization: Initialize ALL properties explicitly
    this.config = config;
    this.fileHashes = new Map();
    this.isSaving = false;
    this.isCompacting = false;
    this.saveDebounceTimer = null;
    this.pendingSave = false;
    
    // Initialize composed components
    this.vectorStore = new VectorStore();
    
    // Initialize serializer and WAL manager if caching is enabled
    if (config.enableCache && config.cacheDirectory) {
      const walPath = path.join(config.cacheDirectory, "embeddings.wal");
      this.serializer = new CacheSerializer(config.cacheDirectory, config.searchDirectory);
      this.walManager = new WalManager(walPath, config.cacheDirectory);
      
      // Set up compaction callback
      this.walManager.onCompactionNeeded = () => this.compactLog();
    } else {
      this.serializer = null;
      this.walManager = null;
    }
  }

  /**
   * Loads the cache from disk.
   * Loads the snapshot and replays WAL entries on top.
   */
  async load() {
    if (!this.config.enableCache || !this.serializer) return;
    
    try {
      await fs.mkdir(this.config.cacheDirectory, { recursive: true });
      
      // Get allowed extensions
      const allowedExtensions = this.config.fileExtensions.map(ext => `.${ext}`);
      
      // Load vector store
      const { vectors, usedFormat } = await this.serializer.loadVectorStore(allowedExtensions);
      
      // Load file hashes
      const hashes = await this.serializer.loadFileHashes(allowedExtensions);
      this.fileHashes = hashes;
      
      if (vectors.length > 0) {
        this.vectorStore.setAll(vectors);
        log.info(`Loaded ${vectors.length} cached embeddings (${usedFormat})`);
        
        // Migrate JSON cache to MessagePack if loaded from JSON
        if (usedFormat === "json") {
          log.info("Migrating cache to MessagePack format...");
          await this.save();
          await this.serializer.deleteLegacyJsonCache();
        }
      }
      
      // Replay WAL entries on top of snapshot
      if (this.walManager) {
        await this.walManager.replay(this.vectorStore);
      }
      
    } catch (error) {
      log.warn("Failed to load cache:", error.message);
    }
  }

  /**
   * Saves the cache to disk.
   * Creates a new snapshot and clears the WAL.
   */
  async save() {
    if (!this.config.enableCache || !this.serializer) return;
    
    // Prevent concurrent saves
    if (this.isSaving) {
      log.debug("Save already in progress, skipping");
      return;
    }
    
    this.isSaving = true;
    
    try {
      // Perform deferred compaction before save
      this.vectorStore.compactIfNeeded();
      
      // Save vector store and file hashes
      await Promise.all([
        this.serializer.saveVectorStore(this.vectorStore.getAll()),
        this.serializer.saveFileHashes(this.fileHashes)
      ]);
      
      // Clear WAL after successful snapshot write
      if (this.walManager) {
        await this.walManager.clear();
      }
      
    } catch (error) {
      log.error("Failed to save cache:", error.message);
    } finally {
      this.isSaving = false;
    }
  }

  /**
   * Debounced save - batches rapid updates to reduce disk I/O.
   * @param {number} delayMs - Debounce delay in milliseconds (default: 5000)
   */
  saveDebounced(delayMs = 5000) {
    if (!this.config.enableCache) return;
    
    this.pendingSave = true;
    
    // Clear existing timer
    if (this.saveDebounceTimer) {
      clearTimeout(this.saveDebounceTimer);
    }
    
    // Schedule new save
    this.saveDebounceTimer = setTimeout(() => {
      if (this.pendingSave && !this.isSaving) {
        this.pendingSave = false;
        this.save().catch(err => log.error("Debounced save failed:", err.message));
      }
    }, delayMs);
  }

  /**
   * Force save if there's a pending debounced save.
   */
  async flushPendingSave() {
    if (this.saveDebounceTimer) {
      clearTimeout(this.saveDebounceTimer);
      this.saveDebounceTimer = null;
    }
    if (this.pendingSave && !this.isSaving) {
      this.pendingSave = false;
      await this.save();
    }
  }

  /**
   * Gets the vector store array (for backward compatibility).
   * @returns {object[]} Array of vector entries
   */
  getVectorStore() {
    return this.vectorStore.getAll();
  }

  /**
   * Sets the vector store array (for backward compatibility).
   * @param {object[]} store - Array of vector entries
   */
  setVectorStore(store) {
    this.vectorStore.setAll(store);
  }

  /**
   * Gets the hash for a file.
   * @param {string} file - File path
   * @returns {string|undefined} File hash or undefined
   */
  getFileHash(file) {
    return this.fileHashes.get(file);
  }

  /**
   * Sets the hash for a file.
   * @param {string} file - File path
   * @param {string} hash - File hash
   */
  setFileHash(file, hash) {
    this.fileHashes.set(file, hash);
  }

  /**
   * Deletes the hash for a file.
   * @param {string} file - File path
   */
  deleteFileHash(file) {
    this.fileHashes.delete(file);
  }

  /**
   * Removes all chunks for a file from the store.
   * @param {string} file - File path to remove
   */
  removeFileFromStore(file) {
    const removed = this.vectorStore.removeFile(file);
    
    // Append DELETE_FILE entry to WAL
    if (removed && this.walManager) {
      this.walManager.append(WAL_ENTRY_TYPES.DELETE_FILE, file, null);
    }
  }

  /**
   * Adds a chunk to the store.
   * @param {object} chunk - Chunk object with file, vector, and metadata
   */
  addToStore(chunk) {
    this.vectorStore.add(chunk);
    
    // Append ADD_EMBEDDING entry to WAL
    if (this.walManager) {
      this.walManager.append(WAL_ENTRY_TYPES.ADD_EMBEDDING, chunk.file, chunk);
    }
  }

  /**
   * Clears the entire cache.
   */
  async clear() {
    if (!this.config.enableCache) return;
    
    try {
      await fs.rm(this.config.cacheDirectory, { recursive: true, force: true });
      this.vectorStore.clear();
      this.fileHashes = new Map();
      
      if (this.walManager) {
        this.walManager.reset();
      }
      
      log.info(`Cache cleared successfully: ${this.config.cacheDirectory}`);
    } catch (error) {
      log.error("Failed to clear cache:", error.message);
      throw error;
    }
  }

  // ==================== WAL Delegate Methods ====================

  /**
   * Force flush all pending WAL entries.
   * Called during graceful shutdown.
   */
  async flushWAL() {
    if (!this.config.enableCache || !this.walManager) return;
    await this.walManager.flush();
  }

  /**
   * Compacts the WAL by creating a new snapshot.
   * Triggered when WAL exceeds size/entry thresholds.
   */
  async compactLog() {
    if (!this.config.enableCache || this.isSaving || this.isCompacting) return;
    this.isCompacting = true;
    
    try {
      if (this.walManager) {
        log.info(`Compacting WAL (${this.walManager.walEntryCount} entries, ${(this.walManager.walSizeBytes / 1024).toFixed(1)}KB)`);
      }
      
      // Flush pending writes first
      if (this.walManager) {
        await this.walManager.flush();
      }
      
      // Save creates new snapshot and clears WAL
      await this.save();
      
      log.info("WAL compaction complete");
    } finally {
      this.isCompacting = false;
    }
  }
}
