/**
 * WAL Manager - Write-Ahead Log operations for crash recovery
 * 
 * Extracted from EmbeddingsCache as part of SRP refactoring.
 * Handles append-only log for durability guarantees.
 * 
 * @module core/wal-manager
 */

import fs from "fs/promises";
import { encode, decode } from "@msgpack/msgpack";
import { crc32 } from "node:zlib";
import { computeVectorNorm } from "../utils/vector-math.js";
import { cacheLog as log } from "../utils/logger.js";

/**
 * WAL Entry Types for append-only log
 * @readonly
 * @enum {number}
 */
export const WAL_ENTRY_TYPES = {
  ADD_EMBEDDING: 0x01,
  DELETE_FILE: 0x02,
  CHECKPOINT: 0x10,
};

// WAL compaction thresholds
const WAL_COMPACT_SIZE_THRESHOLD = 10 * 1024 * 1024; // 10MB
const WAL_COMPACT_ENTRY_THRESHOLD = 1000;

/**
 * WAL operation handlers. Each handler has:
 * - validate(dataLen): Check if entry is valid
 * - execute(key, dataBuffer, vectorStore, context): Process the entry
 * @returns {boolean} true if entry counts as replayed
 */
const WAL_HANDLERS = {
  [WAL_ENTRY_TYPES.ADD_EMBEDDING]: {
    validate: (dataLen) => dataLen > 0,
    execute: (key, dataBuffer, vectorStore) => {
      const chunk = decode(dataBuffer);
      // Convert vector back to Float32Array if needed
      if (chunk.vector && !(chunk.vector instanceof Float32Array)) {
        chunk.vector = new Float32Array(chunk.vector);
      }
      // Recompute norm if missing
      if (chunk.norm === undefined && chunk.vector) {
        chunk.norm = computeVectorNorm(chunk.vector);
      }
      vectorStore.addDirect(chunk);
      return true;
    }
  },

  [WAL_ENTRY_TYPES.DELETE_FILE]: {
    validate: () => true,
    execute: (key, dataBuffer, vectorStore) => {
      vectorStore.removeFileDirect(key);
      return true;
    }
  },

  [WAL_ENTRY_TYPES.CHECKPOINT]: {
    validate: () => true,
    execute: (key, dataBuffer, vectorStore, context) => {
      context.lastValidOffset = context.currentOffset;
      return false;
    }
  }
};

/**
 * Manages Write-Ahead Log operations for crash recovery.
 * Provides append-only logging with CRC32 integrity checks.
 */
export class WalManager {
  /**
   * Creates a new WalManager instance.
   * @param {string} walPath - Path to the WAL file
   * @param {string} cacheDirectory - Path to the cache directory
   */
  constructor(walPath, cacheDirectory) {
    // V8 optimization: Initialize ALL properties explicitly
    this.walPath = walPath;
    this.cacheDirectory = cacheDirectory;
    this.walEntryCount = 0;
    this.walSizeBytes = 0;
    this.pendingWalWrites = [];

    /**
     * Flush scheduling timer handle (coalesces many appends into one flush).
     * @type {NodeJS.Timeout|null}
     */
    this.flushTimer = null;

    /**
     * Delay for batching WAL flushes. 0 means "next timers phase".
     * @type {number}
     */
    this.flushDelayMs = 0;

    /**
     * Cache directory creation is idempotent but can be expensive.
     * Ensure it once per lifecycle (reset() clears this).
     * @type {boolean}
     */
    this.isCacheDirectoryEnsured = false;

    /**
     * In-flight cache directory ensure promise.
     * @type {Promise<void>|null}
     */
    this.cacheDirectoryEnsurePromise = null;
    
    /**
     * Promise for the currently running flush (single-flight).
     * @type {Promise<void>|null}
     */
    this.flushPromise = null;
    
    /**
     * Compaction promise to prevent concurrent compaction.
     * If compaction is running, new requests return this promise.
     * @type {Promise<void>|null}
     */
    this.compactionPromise = null;
    
    /**
     * Callback for triggering compaction (save operation).
     * Set by EmbeddingsCache to delegate compaction.
     * @type {(() => Promise<void>)|null}
     */
    this.onCompactionNeeded = null;
  }

  /**
   * Ensures the cache directory exists (cached).
   */
  async _ensureCacheDirectory() {
    if (this.isCacheDirectoryEnsured) return;

    if (!this.cacheDirectoryEnsurePromise) {
      this.cacheDirectoryEnsurePromise = fs
        .mkdir(this.cacheDirectory, { recursive: true })
        .then(() => {
          this.isCacheDirectoryEnsured = true;
        })
        .catch((error) => {
          // Allow retry on next flush if creation fails
          this.cacheDirectoryEnsurePromise = null;
          throw error;
        });
    }

    await this.cacheDirectoryEnsurePromise;
  }

  /**
   * Backwards-compatible alias for cache directory ensure.
   * @deprecated Prefer internal _ensureCacheDirectory().
   */
  async ensureCacheDirectory() {
    return this._ensureCacheDirectory();
  }

  /**
   * Schedules a flush once per tick/short interval to batch appends.
   */
  _scheduleFlush() {
    if (!this.walPath) return;
    if (this.flushTimer) return;

    this.flushTimer = setTimeout(() => {
      this.flushTimer = null;
      // Fire-and-forget is safe: flush() is single-flight and drains the queue.
      void this.flush();
    }, this.flushDelayMs);
  }

  /**
   * Backwards-compatible alias for flush scheduling.
   * @deprecated Prefer internal _scheduleFlush().
   */
  scheduleFlush() {
    return this._scheduleFlush();
  }

  /**
   * Checks if compaction thresholds are exceeded.
   * @returns {boolean} True if compaction is needed
   */
  needsCompaction() {
    return this.walSizeBytes >= WAL_COMPACT_SIZE_THRESHOLD || 
           this.walEntryCount >= WAL_COMPACT_ENTRY_THRESHOLD;
  }

  /**
   * Appends an entry to the WAL file.
   * Entry format: [type(1), keyLen(4), key, dataLen(4), data, crc32(4)]
   * 
   * @param {number} type - WAL_ENTRY_TYPES value
   * @param {string} key - File path
   * @param {object|null} data - Chunk data (for ADD_EMBEDDING) or null
   */
  append(type, key, data) {
    if (!this.walPath) return;
    
    try {
      // Encode key as UTF-8
      const keyBuffer = Buffer.from(key, "utf-8");
      const keyLen = keyBuffer.length;
      
      // Encode data using msgpack (null for DELETE_FILE)
      const dataBuffer = data ? Buffer.from(encode(data)) : Buffer.alloc(0);
      const dataLen = dataBuffer.length;
      
      // Calculate total entry size: type(1) + keyLen(4) + key + dataLen(4) + data + crc32(4)
      const entrySize = 1 + 4 + keyLen + 4 + dataLen + 4;
      const entryBuffer = Buffer.alloc(entrySize);
      
      let offset = 0;
      
      // Write type (1 byte)
      entryBuffer.writeUInt8(type, offset);
      offset += 1;
      
      // Write key length (4 bytes, little-endian)
      entryBuffer.writeUInt32LE(keyLen, offset);
      offset += 4;
      
      // Write key
      keyBuffer.copy(entryBuffer, offset);
      offset += keyLen;
      
      // Write data length (4 bytes, little-endian)
      entryBuffer.writeUInt32LE(dataLen, offset);
      offset += 4;
      
      // Write data
      if (dataLen > 0) {
        dataBuffer.copy(entryBuffer, offset);
        offset += dataLen;
      }
      
      // Calculate CRC32 of everything except the CRC field itself
      const crcValue = crc32(entryBuffer.subarray(0, offset));
      entryBuffer.writeUInt32LE(crcValue, offset);
      
      // Queue the write for async flush
      this.pendingWalWrites.push(entryBuffer);
      this.walEntryCount++;
      this.walSizeBytes += entrySize;

      // Batch flush scheduling to reduce per-append I/O overhead
      this._scheduleFlush();
      
      /**
       * Use compactionPromise pattern for atomic compaction scheduling.
       * Previous code checked/set isCompacting non-atomically, allowing concurrent
       * compaction if two calls passed the check before either set the flag.
       * Now we track the promise - if it exists, compaction is running.
       */
      if (!this.compactionPromise && this.needsCompaction() && this.onCompactionNeeded) {
        this.compactionPromise = this.onCompactionNeeded()
          .catch(err => log.warn("WAL compaction failed:", err.message))
          .finally(() => { this.compactionPromise = null; });
      }
    } catch (error) {
      log.warn("Failed to append WAL entry:", error.message);
    }
  }

  /**
   * Flushes pending WAL writes asynchronously.
   * 
    * Uses a single-flight promise and an atomic queue swap to ensure
    * concurrent callers coalesce into one flush.
   */
  async flush() {
    if (!this.walPath) return;

    // If a flush was scheduled, cancel it since we're flushing now.
    if (this.flushTimer) {
      clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }

    // Single-flight: if a flush is already running, wait for it.
    if (this.flushPromise) {
      await this.flushPromise;
      // If anything arrived while we were waiting, flush it as well.
      if (this.pendingWalWrites.length === 0) return;
    }

    if (this.pendingWalWrites.length === 0) return;

    this.flushPromise = (async () => {
      while (this.pendingWalWrites.length > 0 && this.walPath) {
        // Take pending writes atomically within this single flight.
        const writes = this.pendingWalWrites;
        this.pendingWalWrites = [];

        try {
          await this._ensureCacheDirectory();
          const combined = Buffer.concat(writes);
          await fs.appendFile(this.walPath, combined);
        } catch (error) {
          // Re-queue failed writes and exit; a later flush can retry.
          // If the directory was deleted, reset ensure state so we can recreate it.
          if (error?.code === "ENOENT") {
            this.isCacheDirectoryEnsured = false;
            this.cacheDirectoryEnsurePromise = null;
          }

          log.warn("Failed to flush WAL:", error.message);
          this.pendingWalWrites = writes.concat(this.pendingWalWrites);

          // Avoid a tight retry loop on repeated failures.
          break;
        }
      }
    })()
      .catch((error) => {
        // flush() has historically been best-effort; keep it non-throwing.
        log.warn("WAL flush failed:", error.message);
      })
      .finally(() => {
        this.flushPromise = null;
      });

    await this.flushPromise;
  }

  /**
   * Clears the WAL file after a successful snapshot.
   * Writes a CHECKPOINT marker and resets counters.
   */
  async clear() {
    if (!this.walPath) return;
    
    try {
      // Cancel any scheduled flush; clear() will manage I/O ordering.
      if (this.flushTimer) {
        clearTimeout(this.flushTimer);
        this.flushTimer = null;
      }

      // Flush any pending writes first
      await this.flush();
      
      // Write CHECKPOINT marker before clearing
      const checkpointBuffer = Buffer.alloc(1 + 4 + 0 + 4 + 0 + 4);
      let offset = 0;
      checkpointBuffer.writeUInt8(WAL_ENTRY_TYPES.CHECKPOINT, offset);
      offset += 1;
      checkpointBuffer.writeUInt32LE(0, offset); // keyLen = 0
      offset += 4;
      checkpointBuffer.writeUInt32LE(0, offset); // dataLen = 0
      offset += 4;
      const crcValue = crc32(checkpointBuffer.subarray(0, offset));
      checkpointBuffer.writeUInt32LE(crcValue, offset);
      
      // Truncate and write checkpoint
      await this._ensureCacheDirectory();
      await fs.writeFile(this.walPath, checkpointBuffer);
      
      this.walEntryCount = 0;
      this.walSizeBytes = 0;

      // Directory may be deleted externally; allow next flush to re-ensure.
      this.isCacheDirectoryEnsured = false;
      this.cacheDirectoryEnsurePromise = null;
      
      log.info("WAL cleared after snapshot");
    } catch (error) {
      log.warn("Failed to clear WAL:", error.message);
    }
  }

  /**
   * Replays WAL entries and applies them to the vector store.
   * 
   * @param {object} vectorStore - VectorStore instance to apply entries to
   * @returns {Promise<number>} Number of entries replayed
   */
  async replay(vectorStore) {
    if (!this.walPath) return 0;
    
    try {
      const walData = await fs.readFile(this.walPath).catch(() => null);
      if (!walData || walData.length === 0) return 0;
      
      let offset = 0;
      let entriesReplayed = 0;
      let lastValidOffset = 0;
      
      while (offset < walData.length) {
        const entryStart = offset;
        
        // Need at least: type(1) + keyLen(4) + dataLen(4) + crc32(4) = 13 bytes minimum
        if (offset + 13 > walData.length) {
          log.warn(`WAL truncated at offset ${offset}, truncating to last valid entry`);
          break;
        }
        
        // Read type
        const type = walData.readUInt8(offset);
        offset += 1;
        
        // Read key length
        const keyLen = walData.readUInt32LE(offset);
        offset += 4;
        
        // Validate key length
        if (offset + keyLen + 4 + 4 > walData.length) {
          log.warn(`WAL entry corrupted at offset ${entryStart}, truncating`);
          break;
        }
        
        // Read key
        const key = walData.subarray(offset, offset + keyLen).toString("utf-8");
        offset += keyLen;
        
        // Read data length
        const dataLen = walData.readUInt32LE(offset);
        offset += 4;
        
        // Validate data length
        if (offset + dataLen + 4 > walData.length) {
          log.warn(`WAL entry corrupted at offset ${entryStart}, truncating`);
          break;
        }
        
        // Read data
        const dataBuffer = walData.subarray(offset, offset + dataLen);
        offset += dataLen;
        
        // Read and verify CRC32
        const storedCrc = walData.readUInt32LE(offset);
        offset += 4;
        
        const computedCrc = crc32(walData.subarray(entryStart, offset - 4));
        if (storedCrc !== computedCrc) {
          log.warn(`WAL CRC mismatch at offset ${entryStart}, truncating`);
          break;
        }
        
        // Apply the entry using handler dispatch
        const handler = WAL_HANDLERS[type];
        if (handler && handler.validate(dataLen)) {
          const context = { lastValidOffset, currentOffset: offset };
          const replayed = handler.execute(key, dataBuffer, vectorStore, context);
          if (replayed) entriesReplayed++;
          // Update lastValidOffset if checkpoint modified it
          if (type === WAL_ENTRY_TYPES.CHECKPOINT) {
            lastValidOffset = context.lastValidOffset;
          }
        } else if (!handler) {
          log.warn(`Unknown WAL entry type: ${type} at offset ${entryStart}`);
        }
        
        lastValidOffset = offset;
      }
      
      // Truncate WAL to last valid entry if we encountered corruption
      if (lastValidOffset < walData.length && lastValidOffset > 0) {
        await fs.writeFile(this.walPath, walData.subarray(0, lastValidOffset));
        log.info(`WAL truncated to ${lastValidOffset} bytes`);
      }
      
      if (entriesReplayed > 0) {
        log.info(`Replayed ${entriesReplayed} WAL entries`);
        this.walEntryCount = entriesReplayed;
        this.walSizeBytes = lastValidOffset;
      }
      
      return entriesReplayed;
    } catch (error) {
      log.warn("Failed to replay WAL:", error.message);
      return 0;
    }
  }

  /**
   * Resets WAL state (used when cache is cleared).
   */
  reset() {
    this.walEntryCount = 0;
    this.walSizeBytes = 0;
    this.pendingWalWrites = [];

    if (this.flushTimer) {
      clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }

    this.isCacheDirectoryEnsured = false;
    this.cacheDirectoryEnsurePromise = null;
  }
}
