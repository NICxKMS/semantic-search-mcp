/**
 * Cache Serializer - MessagePack/JSON serialization for embeddings cache
 * 
 * Extracted from EmbeddingsCache as part of SRP refactoring.
 * Handles loading and saving of vector store and file hashes.
 * 
 * Security: Validates file paths to prevent path traversal attacks (CWE-22)
 * 
 * Performance: Uses streaming writes for large caches (>10000 vectors)
 * to avoid loading entire buffer in memory.
 * 
 * @module core/cache-serializer
 */

import fs from "fs/promises";
import { createWriteStream } from "fs";
import path from "path";
import { encode, decode } from "@msgpack/msgpack";
import { computeVectorNorm } from "../utils/vector-math.js";
import { cacheLog as log } from "../utils/logger.js";
import {
  STREAMING_THRESHOLD,
  STREAMING_CHUNK_SIZE,
  STREAMING_YIELD_INTERVAL
} from "./constants.js";

// Alias for backward compatibility within this module
const CHUNK_SIZE = STREAMING_CHUNK_SIZE;
const YIELD_INTERVAL = STREAMING_YIELD_INTERVAL;

// Security: Dangerous path patterns (checked regardless of project root)
const DANGEROUS_PATH_PATTERNS = [
  /[\x00-\x1f]/,             // eslint-disable-line no-control-regex -- Control characters (null bytes, etc.)
];

/**
 * Handles serialization and deserialization of cache data.
 * Supports MessagePack (preferred) and JSON (legacy) formats.
 */
export class CacheSerializer {
  /**
   * Creates a new CacheSerializer instance.
   * @param {string} cacheDirectory - Path to the cache directory
   * @param {string} projectRoot - Absolute path to the project root (for path validation)
   */
  constructor(cacheDirectory, projectRoot = null) {
    this.cacheDirectory = cacheDirectory;
    this.projectRoot = projectRoot;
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
    // Read cache file (tries msgpack then json)
    const cacheData = await this._readCacheFile();
    if (!cacheData) {
      return { vectors: [], usedFormat: null };
    }

    // Parse and validate header/data
    const rawVectors = this._parseRawVectors(cacheData.data);
    if (!rawVectors) {
      this._log('warn', 'Invalid cache data format');
      return { vectors: [], usedFormat: null };
    }

    // Filter and transform to final format
    const vectors = this._filterAndTransform(rawVectors, allowedExtensions);

    return { vectors, usedFormat: cacheData.format };
  }

  /**
   * Read cache file from disk.
   * Tries MessagePack first, falls back to JSON for backward compatibility.
   * @returns {Promise<{data: any, format: string}|null>} Cache data and format, or null if not found
   * @private
   */
  async _readCacheFile() {
    // Try MessagePack first (faster, smaller)
    try {
      const msgpackData = await fs.readFile(this.msgpackFile);
      return { data: decode(msgpackData), format: "msgpack" };
    } catch (msgpackErr) {
      // Log non-ENOENT errors, keep ENOENT silent
      if (msgpackErr.code !== 'ENOENT') {
        this._log('warn', `Failed to read msgpack cache: ${msgpackErr.message}`);
      }
    }

    // Fall back to JSON
    try {
      const jsonData = await fs.readFile(this.jsonFile, "utf-8");
      return { data: JSON.parse(jsonData), format: "json" };
    } catch (jsonErr) {
      // Log non-ENOENT errors (EACCES, ENOMEM, etc.)
      if (jsonErr.code !== 'ENOENT') {
        this._log('warn', `Failed to read json cache: ${jsonErr.message}`);
      }
    }

    // No cache exists
    return null;
  }

  /**
   * Parse and validate raw vector data from cache.
   * @param {any} data - Raw data from cache file
   * @returns {array|null} Array of raw vector objects, or null if invalid
   * @private
   */
  _parseRawVectors(data) {
    // Validate data is an array
    if (!Array.isArray(data)) {
      return null;
    }
    return data;
  }

  /**
   * Validate that a file path is safe (no path traversal).
   * Security: Prevents CWE-22 (Path Traversal)
   * 
   * Validation rules:
   * 1. Path must not contain control characters (null bytes, etc.)
   * 2. If projectRoot is set, path must be within projectRoot
   * 3. Relative paths must not traverse upward (..)
   * 
   * @param {string} filePath - File path to validate
   * @returns {boolean} True if path is safe, false otherwise
   * @private
   */
  _isPathSafe(filePath) {
    if (!filePath || typeof filePath !== 'string') {
      return false;
    }
    
    // Check for dangerous patterns (control characters, null bytes)
    for (const pattern of DANGEROUS_PATH_PATTERNS) {
      if (pattern.test(filePath)) {
        this._log('warn', `Security: Rejected path with control characters: ${filePath.slice(0, 50)}...`);
        return false;
      }
    }
    
    // If project root is set, validate path is within it
    if (this.projectRoot) {
      const normalizedFile = path.normalize(filePath);
      const normalizedRoot = path.normalize(this.projectRoot);
      const relativePath = path.relative(normalizedRoot, normalizedFile);
      
      // Path is unsafe if:
      // 1. The relative path is absolute (path.relative returns absolute for different drives)
      // 2. The relative path traverses upward (starts with ..)
      const isAbsolute = path.isAbsolute(relativePath);
      const traversesUp = relativePath.startsWith('..') || relativePath.startsWith('..' + path.sep);
      
      if (isAbsolute || traversesUp) {
        this._log('warn', `Security: Rejected path outside project: ${filePath.slice(0, 50)}...`);
        return false;
      }
    } else {
      // No project root set - check for explicit traversal patterns in the path itself
      if (/\.\.[/\\]/.test(filePath) || filePath === '..') {
        this._log('warn', `Security: Rejected path with traversal: ${filePath.slice(0, 50)}...`);
        return false;
      }
    }
    
    return true;
  }

  /**
   * Filter by extension and transform to final format.
   * Security: Validates file paths to prevent path traversal attacks
   * @param {array} rawVectors - Raw vector objects from cache
   * @param {string[]} allowedExtensions - List of allowed file extensions
   * @returns {array} Final vector store array with Float32Array vectors and norms
   * @private
   */
  _filterAndTransform(rawVectors, allowedExtensions) {
    // Filter cache to only include files matching current extensions
    // Security: Also validate paths to prevent traversal
    const filtered = rawVectors.filter(chunk => {
      // Security: Validate path
      if (!this._isPathSafe(chunk.file)) {
        return false;
      }
      
      const ext = path.extname(chunk.file);
      return allowedExtensions.includes(ext);
    });

    // Convert vectors back to Float32Array if needed
    // Also recompute norm if missing (for old cache entries)
    const vectors = filtered.map(chunk => {
      const vector = chunk.vector instanceof Float32Array
        ? chunk.vector
        : new Float32Array(chunk.vector);
      return {
        ...chunk,
        vector,
        norm: chunk.norm ?? computeVectorNorm(vector)
      };
    });

    // Log filtered count
    const filteredCount = rawVectors.length - vectors.length;
    if (filteredCount > 0) {
      this._log('info', `Filtered ${filteredCount} outdated cache entries`);
    }

    return vectors;
  }

  /**
   * Internal logging helper for consistent log formatting.
   * @param {'info'|'warn'|'error'} level - Log level
   * @param {string} message - Log message
   * @private
   */
  _log(level, message) {
    log[level](message);
  }

  /**
   * Saves the vector store to disk in MessagePack format.
   * Uses streaming writes for large caches to reduce memory pressure.
   * 
   * @param {object[]} vectors - Array of vector store entries
   * @returns {Promise<void>}
   */
  async saveVectorStore(vectors) {
    await fs.mkdir(this.cacheDirectory, { recursive: true });
    
    // For small caches, use simple single-write approach (faster for small data)
    if (vectors.length <= STREAMING_THRESHOLD) {
      const msgpackBuffer = encode(vectors);
      await fs.writeFile(this.msgpackFile, msgpackBuffer);
      return;
    }
    
    // For large caches, use streaming writes to reduce memory pressure
    this._log('info', `Streaming write for ${vectors.length} vectors`);
    await this._streamingWriteVectorStore(vectors);
  }

  /**
   * Performs streaming write of vector store in chunks.
   * Writes vectors in batches to avoid holding entire encoded buffer in memory.
   * 
   * Format: Single msgpack-encoded array (backward compatible)
   * We build the array incrementally by writing:
   * 1. Array header with total count
   * 2. Each vector encoded individually
   * 
   * @param {object[]} vectors - Array of vector store entries
   * @returns {Promise<void>}
   * @private
   */
  async _streamingWriteVectorStore(vectors) {
    // Write to temp file first, then rename for atomicity
    const tempFile = this.msgpackFile + '.tmp';
    
    return new Promise((resolve, reject) => {
      const stream = createWriteStream(tempFile);
      let error = null;
      
      stream.on('error', (err) => {
        error = err;
        reject(err);
      });
      
      stream.on('finish', async () => {
        if (error) return;
        try {
          // Atomic rename
          await fs.rename(tempFile, this.msgpackFile);
          resolve();
        } catch (err) {
          reject(err);
        }
      });
      
      // Write data asynchronously
      this._writeVectorChunks(stream, vectors)
        .then(() => stream.end())
        .catch((err) => {
          error = err;
          stream.destroy(err);
          reject(err);
        });
    });
  }

  /**
   * Writes vector chunks to stream with periodic yielding.
   * Uses msgpack array header format for backward compatibility.
   * 
   * @param {WriteStream} stream - Writable stream
   * @param {object[]} vectors - Vectors to write
   * @returns {Promise<void>}
   * @private
   */
  async _writeVectorChunks(stream, vectors) {
    const totalCount = vectors.length;
    
    // Write msgpack array header based on count
    // Format: https://github.com/msgpack/msgpack/blob/master/spec.md#array-format-family
    const header = this._createMsgpackArrayHeader(totalCount);
    stream.write(header);
    
    // Write vectors in chunks
    for (let i = 0; i < totalCount; i += CHUNK_SIZE) {
      const end = Math.min(i + CHUNK_SIZE, totalCount);
      
      // Encode and write each vector in this chunk
      for (let j = i; j < end; j++) {
        const encoded = encode(vectors[j]);
        
        // Handle backpressure
        const canContinue = stream.write(encoded);
        if (!canContinue) {
          await new Promise(resolve => stream.once('drain', resolve));
        }
      }
      
      // Yield to event loop periodically to prevent blocking
      if (i > 0 && i % YIELD_INTERVAL === 0) {
        await new Promise(resolve => setImmediate(resolve));
      }
    }
  }

  /**
   * Creates a msgpack array header for the given count.
   * @param {number} count - Number of elements in array
   * @returns {Buffer} Msgpack array header bytes
   * @private
   */
  _createMsgpackArrayHeader(count) {
    if (count <= 15) {
      // fixarray: 1001xxxx (stores 0-15 elements)
      return Buffer.from([0x90 | count]);
    } else if (count <= 0xFFFF) {
      // array 16: 0xdc + 2-byte big-endian length
      const buf = Buffer.alloc(3);
      buf[0] = 0xdc;
      buf.writeUInt16BE(count, 1);
      return buf;
    } else {
      // array 32: 0xdd + 4-byte big-endian length
      const buf = Buffer.alloc(5);
      buf[0] = 0xdd;
      buf.writeUInt32BE(count, 1);
      return buf;
    }
  }

  /**
   * Loads file hashes from disk.
   * Security: Validates file paths to prevent path traversal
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
      // Security: Also validate paths to prevent traversal
      for (const [file, hash] of rawHashes) {
        // Security: Validate path
        if (!this._isPathSafe(file)) {
          continue;
        }
        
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
    await fs.unlink(this.jsonFile).catch((err) => {
      // File not found is expected (no legacy cache), other errors are worth logging
      if (err.code !== 'ENOENT') {
        log.warn('Failed to delete legacy JSON cache (non-critical)', { 
          file: this.jsonFile, 
          error: err.message 
        });
      }
    });
  }
}
