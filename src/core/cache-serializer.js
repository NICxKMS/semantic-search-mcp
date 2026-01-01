/**
 * Cache Serializer - MessagePack/JSON serialization for embeddings cache
 * 
 * Extracted from EmbeddingsCache as part of SRP refactoring.
 * Handles loading and saving of vector store and file hashes.
 * 
 * @module core/cache-serializer
 */

import fs from "fs/promises";
import path from "path";
import { encode, decode } from "@msgpack/msgpack";
import { computeVectorNorm } from "../utils/vector-math.js";
import { cacheLog as log } from "../utils/logger.js";

/**
 * Handles serialization and deserialization of cache data.
 * Supports MessagePack (preferred) and JSON (legacy) formats.
 */
export class CacheSerializer {
  /**
   * Creates a new CacheSerializer instance.
   * @param {string} cacheDirectory - Path to the cache directory
   */
  constructor(cacheDirectory) {
    this.cacheDirectory = cacheDirectory;
    this.msgpackFile = path.join(cacheDirectory, "embeddings.msgpack");
    this.jsonFile = path.join(cacheDirectory, "embeddings.json");
    this.hashFile = path.join(cacheDirectory, "file-hashes.json");
  }

  /**
   * Loads the vector store from disk.
   * Tries MessagePack first, falls back to JSON for backward compatibility.
   * 
   * @param {string[]} allowedExtensions - List of allowed file extensions (e.g., ['.js', '.ts'])
   * @returns {Promise<{vectors: object[], usedFormat: string|null}>} Loaded vectors and format used
   */
  async loadVectorStore(allowedExtensions) {
    let rawVectorStore = null;
    let usedFormat = null;
    
    // Try MessagePack first (faster)
    try {
      const msgpackData = await fs.readFile(this.msgpackFile);
      rawVectorStore = decode(msgpackData);
      usedFormat = "msgpack";
    } catch (msgpackErr) {
      // Issue 3 Fix: Log non-ENOENT errors, keep ENOENT silent
      if (msgpackErr.code !== 'ENOENT') {
        log.warn(`Failed to read msgpack cache: ${msgpackErr.message}`);
      }
      // Fall back to JSON
      try {
        const jsonData = await fs.readFile(this.jsonFile, "utf-8");
        rawVectorStore = JSON.parse(jsonData);
        usedFormat = "json";
      } catch (jsonErr) {
        // Issue 3 Fix: Log non-ENOENT errors (EACCES, ENOMEM, etc.)
        if (jsonErr.code !== 'ENOENT') {
          log.warn(`Failed to read json cache: ${jsonErr.message}`);
        }
        // No cache exists (ENOENT) - this is expected, stay silent
      }
    }
    
    if (!rawVectorStore) {
      return { vectors: [], usedFormat: null };
    }
    
    // Filter cache to only include files matching current extensions
    // Convert vectors back to Float32Array if needed (MessagePack preserves typed arrays!)
    // Also recompute norm if missing (for old cache entries)
    const vectors = rawVectorStore.filter(chunk => {
      const ext = path.extname(chunk.file);
      return allowedExtensions.includes(ext);
    }).map(chunk => {
      const vector = chunk.vector instanceof Float32Array 
        ? chunk.vector 
        : new Float32Array(chunk.vector);
      return {
        ...chunk,
        vector,
        // Recompute norm if missing (old cache compatibility)
        norm: chunk.norm ?? computeVectorNorm(vector)
      };
    });
    
    const filtered = rawVectorStore.length - vectors.length;
    if (filtered > 0) {
      log.info(`Filtered ${filtered} outdated cache entries`);
    }
    
    return { vectors, usedFormat };
  }

  /**
   * Saves the vector store to disk in MessagePack format.
   * 
   * @param {object[]} vectors - Array of vector store entries
   * @returns {Promise<void>}
   */
  async saveVectorStore(vectors) {
    await fs.mkdir(this.cacheDirectory, { recursive: true });
    
    // MessagePack: 5-10× faster, 50-80% smaller, preserves Float32Array!
    const msgpackBuffer = encode(vectors);
    await fs.writeFile(this.msgpackFile, msgpackBuffer);
  }

  /**
   * Loads file hashes from disk.
   * 
   * @param {string[]} allowedExtensions - List of allowed file extensions
   * @returns {Promise<Map<string, string>>} Map of file path to hash
   */
  async loadFileHashes(allowedExtensions) {
    const hashes = new Map();
    
    try {
      const hashData = await fs.readFile(this.hashFile, "utf-8");
      const rawHashes = new Map(Object.entries(JSON.parse(hashData)));
      
      // Only keep hashes for files matching current extensions
      for (const [file, hash] of rawHashes) {
        const ext = path.extname(file);
        if (allowedExtensions.includes(ext)) {
          hashes.set(file, hash);
        }
      }
    } catch (error) {
      if (error.code !== 'ENOENT') {
        log.warn(`Failed to read file hashes: ${error.message}`);
      }
      // No hash file exists - this is expected for new caches
    }
    
    return hashes;
  }

  /**
   * Saves file hashes to disk.
   * 
   * @param {Map<string, string>} hashes - Map of file path to hash
   * @returns {Promise<void>}
   */
  async saveFileHashes(hashes) {
    await fs.mkdir(this.cacheDirectory, { recursive: true });
    await fs.writeFile(this.hashFile, JSON.stringify(Object.fromEntries(hashes)));
  }

  /**
   * Deletes the legacy JSON cache file after migration.
   * 
   * @returns {Promise<void>}
   */
  async deleteLegacyJsonCache() {
    await fs.unlink(this.jsonFile).catch(() => {});
  }
}
