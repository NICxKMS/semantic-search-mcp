/**
 * Vector Store - In-memory vector storage with O(1) file removal
 * 
 * Extracted from EmbeddingsCache as part of SRP refactoring.
 * Manages the in-memory collection of embedding vectors.
 * 
 * @module core/vector-store
 */

import { cacheLog as log } from "../utils/logger.js";
import { DEFAULT_MAX_VECTORS, DEFAULT_EVICTION_RATIO } from "./constants.js";

/**
 * Manages in-memory storage of embedding vectors with efficient file removal.
 * Uses a file index for O(1) chunk removal instead of O(n) filtering.
 */
export class VectorStore {
  constructor(options = {}) {
    // V8 optimization: Initialize ALL properties explicitly
    /** @type {object[]} Array of chunk objects with embeddings */
    this.vectors = [];
    
    /** @type {Map<string, Set<number>>} Maps file path -> Set of chunk indices */
    this.fileIndex = new Map();
    
    /**
     * Issue 6: Flag to defer compaction until periodic save.
     * Set to true when files are deleted, cleared during save.
     * @type {boolean}
     */
    this.needsCompaction = false;
    
    // Memory limits to prevent OOM on large codebases
    /** @type {number} Maximum number of vectors in memory */
    this.maxVectors = options.maxVectors || DEFAULT_MAX_VECTORS;
    
    /** @type {number} Ratio of vectors to evict when at capacity (0.1 = 10%) */
    this.evictionRatio = options.evictionRatio || DEFAULT_EVICTION_RATIO;
  }

  /**
   * Gets the number of vectors in the store.
   * @returns {number} Vector count
   */
  get size() {
    return this.vectors.length;
  }

  /**
   * Gets all vectors in the store.
   * @returns {object[]} Array of vector entries
   */
  getAll() {
    return this.vectors;
  }

  /**
   * Sets all vectors in the store (used during load).
   * Also rebuilds the file index.
   * 
   * @param {object[]} vectors - Array of vector entries
   */
  setAll(vectors) {
    this.vectors = vectors;
    this.rebuildIndex();
  }

  /**
   * Adds a chunk to the store and updates the file index.
   * Triggers eviction if at capacity.
   * 
   * @param {object} chunk - Chunk object with file, vector, and metadata
   */
  add(chunk) {
    // Check capacity before adding - evict oldest if full
    if (this.vectors.length >= this.maxVectors) {
      this._evictOldest();
    }
    
    const idx = this.vectors.length;
    this.vectors.push(chunk);
    
    // Update file index
    if (!this.fileIndex.has(chunk.file)) {
      this.fileIndex.set(chunk.file, new Set());
    }
    this.fileIndex.get(chunk.file).add(idx);
  }

  /**
   * Evicts oldest vectors using FIFO strategy when at capacity.
   * Marks vectors as null to preserve index stability.
   * @private
   */
  _evictOldest() {
    const evictCount = Math.ceil(this.maxVectors * this.evictionRatio);
    let evicted = 0;
    
    // Remove oldest vectors (FIFO - first added, first evicted)
    // Skip already-null entries
    for (let i = 0; i < this.vectors.length && evicted < evictCount; i++) {
      const chunk = this.vectors[i];
      if (chunk === null) continue;
      
      // Remove from fileIndex
      const indices = this.fileIndex.get(chunk.file);
      if (indices) {
        indices.delete(i);
        if (indices.size === 0) {
          this.fileIndex.delete(chunk.file);
        }
      }
      
      this.vectors[i] = null; // Mark as evicted (don't splice - preserves indices)
      evicted++;
    }
    
    // Set compaction flag for next save
    this.needsCompaction = true;
    
    log.info(`VectorStore: evicted ${evicted} oldest vectors (capacity: ${this.maxVectors})`);
  }

  /**
   * Adds a chunk directly without triggering WAL writes.
   * Used during WAL replay.
   * 
   * @param {object} chunk - Chunk object with file, vector, and metadata
   */
  addDirect(chunk) {
    this.add(chunk);
  }

  /**
   * Removes all chunks for a file using O(1) index lookup.
   * Marks chunks as null and sets compaction flag.
   * 
   * @param {string} file - File path to remove
   * @returns {boolean} True if file was found and removed
   */
  removeFile(file) {
    const indices = this.fileIndex.get(file);
    if (!indices || indices.size === 0) return false;
    
    // Mark chunks for removal (set to null)
    for (const idx of indices) {
      this.vectors[idx] = null;
    }
    this.fileIndex.delete(file);
    
    // Defer compaction until periodic save to avoid repeated rebuilds
    this.needsCompaction = true;
    
    return true;
  }

  /**
   * Removes all chunks for a file directly without setting compaction flag.
   * Used during WAL replay where immediate compaction is needed.
   * 
   * @param {string} file - File path to remove
   */
  removeFileDirect(file) {
    const indices = this.fileIndex.get(file);
    if (!indices || indices.size === 0) return;
    
    for (const idx of indices) {
      this.vectors[idx] = null;
    }
    this.fileIndex.delete(file);
    
    // During WAL replay, compact immediately to maintain consistency
    this.compact();
  }

  /**
   * Compacts the vector store by removing null entries.
   * Rebuilds the file index after compaction.
   */
  compact() {
    this.vectors = this.vectors.filter(chunk => chunk !== null);
    this.rebuildIndex();
    this.needsCompaction = false;
  }

  /**
   * Performs deferred compaction if needed.
   * Called before save operations.
   */
  compactIfNeeded() {
    if (this.needsCompaction) {
      this.compact();
    }
  }

  /**
   * Rebuilds the file index from the current vectors array.
   * Called after loading or compaction.
   */
  rebuildIndex() {
    this.fileIndex.clear();
    for (let i = 0; i < this.vectors.length; i++) {
      const chunk = this.vectors[i];
      if (chunk === null) continue;
      
      if (!this.fileIndex.has(chunk.file)) {
        this.fileIndex.set(chunk.file, new Set());
      }
      this.fileIndex.get(chunk.file).add(i);
    }
  }

  /**
   * Clears all vectors and the file index.
   */
  clear() {
    this.vectors = [];
    this.fileIndex.clear();
    this.needsCompaction = false;
  }

  /**
   * Returns statistics about the vector store.
   * 
   * Provides insights into memory usage and vector storage efficiency,
   * useful for monitoring and capacity planning.
   * 
   * @returns {{totalSlots: number, activeVectors: number, evictedSlots: number, maxVectors: number, utilizationPercent: number}} Stats object containing:
   *   - `totalSlots`: Total array length including evicted (null) entries
   *   - `activeVectors`: Count of non-null vectors currently stored
   *   - `evictedSlots`: Number of slots marked as evicted (null)
   *   - `maxVectors`: Maximum capacity before eviction triggers
   *   - `utilizationPercent`: Percentage of capacity in use (0-100)
   * 
   * @example
   * const store = new VectorStore({ maxVectors: 10000 });
   * const stats = store.getStats();
   * console.log(`Using ${stats.utilizationPercent}% of capacity`);
   * // { totalSlots: 5000, activeVectors: 4800, evictedSlots: 200, maxVectors: 10000, utilizationPercent: 48 }
   */
  getStats() {
    const activeCount = this.vectors.filter(v => v !== null).length;
    return {
      totalSlots: this.vectors.length,
      activeVectors: activeCount,
      evictedSlots: this.vectors.length - activeCount,
      maxVectors: this.maxVectors,
      utilizationPercent: Math.round((activeCount / this.maxVectors) * 100)
    };
  }

  /**
   * Checks if a file exists in the store.
   * 
   * @param {string} file - File path to check
   * @returns {boolean} True if file has chunks in the store
   */
  hasFile(file) {
    const indices = this.fileIndex.get(file);
    return indices !== undefined && indices.size > 0;
  }

  /**
   * Gets all chunks for a specific file.
   * 
   * @param {string} file - File path
   * @returns {object[]} Array of chunks for the file
   */
  getFileChunks(file) {
    const indices = this.fileIndex.get(file);
    if (!indices || indices.size === 0) return [];
    
    return Array.from(indices)
      .map(idx => this.vectors[idx])
      .filter(chunk => chunk !== null);
  }
}
