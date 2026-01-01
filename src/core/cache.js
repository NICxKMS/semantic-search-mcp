import fs from "fs/promises";
import { createWriteStream } from "fs";
import path from "path";
import { encode, decode } from "@msgpack/msgpack";
import { crc32 } from "node:zlib";
import { computeVectorNorm } from "../utils/vector-math.js";
import { cacheLog as log } from "../utils/logger.js";

// WAL Entry Types for append-only log
const WAL_ENTRY_TYPES = {
  ADD_EMBEDDING: 0x01,
  DELETE_FILE: 0x02,
  CHECKPOINT: 0x10,
};

// WAL compaction thresholds
const WAL_COMPACT_SIZE_THRESHOLD = 10 * 1024 * 1024; // 10MB
const WAL_COMPACT_ENTRY_THRESHOLD = 1000;

export class EmbeddingsCache {
  constructor(config) {
    // V8 optimization (Task 4.1): Initialize ALL properties explicitly
    // This helps V8 create optimized hidden classes
    this.config = null;
    this.vectorStore = null;
    this.fileHashes = null;
    this.fileIndex = null;
    this.isSaving = false;
    this.isCompacting = false;
    this.saveDebounceTimer = null;
    this.pendingSave = false;
    
    // WAL properties
    this.walPath = null;
    this.walEntryCount = 0;
    this.walSizeBytes = 0;
    this.walFileHandle = null;
    this.pendingWalWrites = [];
    
    /**
     * Fix #1 & #3: Flush queue promise to ensure sequential flushing
     * Prevents fire-and-forget flushes by chaining all flush operations.
     * Also tracks if a flush is currently in progress for atomic buffer swap.
     * @type {Promise<void>}
     */
    this.flushPromise = Promise.resolve();
    this.isFlushing = false;
    
    /**
     * Fix #2: Compaction promise to prevent concurrent compaction.
     * If compaction is running, new requests return this promise instead of starting another.
     * @type {Promise<void>|null}
     */
    this.compactionPromise = null;
    
    // Now assign actual values
    this.config = config;
    this.vectorStore = [];
    this.fileHashes = new Map();
    this.fileIndex = new Map(); // Maps file path -> Set of chunk indices for O(1) removal
    
    // Initialize WAL path from config
    if (config.enableCache && config.cacheDirectory) {
      this.walPath = path.join(config.cacheDirectory, "embeddings.wal");
    }
  }

  async load() {
    if (!this.config.enableCache) return;
    
    try {
      await fs.mkdir(this.config.cacheDirectory, { recursive: true });
      
      // Set up WAL path
      this.walPath = path.join(this.config.cacheDirectory, "embeddings.wal");
      
      // Try MessagePack first, fall back to JSON for backward compatibility
      const msgpackFile = path.join(this.config.cacheDirectory, "embeddings.msgpack");
      const jsonFile = path.join(this.config.cacheDirectory, "embeddings.json");
      const hashFile = path.join(this.config.cacheDirectory, "file-hashes.json");
      
      let rawVectorStore = null;
      let usedFormat = null;
      
      // Try MessagePack first (faster)
      try {
        const msgpackData = await fs.readFile(msgpackFile);
        rawVectorStore = decode(msgpackData);
        usedFormat = "msgpack";
      } catch (msgpackErr) {
        // Issue 3 Fix: Log non-ENOENT errors, keep ENOENT silent
        if (msgpackErr.code !== 'ENOENT') {
          log.warn(`Failed to read msgpack cache: ${msgpackErr.message}`);
        }
        // Fall back to JSON
        try {
          const jsonData = await fs.readFile(jsonFile, "utf-8");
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
      
      const hashData = await fs.readFile(hashFile, "utf-8").catch(() => null);

      if (rawVectorStore && hashData) {
        const rawHashes = new Map(Object.entries(JSON.parse(hashData)));
        
        // Filter cache to only include files matching current extensions
        const allowedExtensions = this.config.fileExtensions.map(ext => `.${ext}`);
        
        // Convert vectors back to Float32Array if needed (MessagePack preserves typed arrays!)
        // Also recompute norm if missing (for old cache entries)
        this.vectorStore = rawVectorStore.filter(chunk => {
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
        
        // Rebuild file index for O(1) chunk removal
        this.rebuildFileIndex();
        
        // Only keep hashes for files matching current extensions
        for (const [file, hash] of rawHashes) {
          const ext = path.extname(file);
          if (allowedExtensions.includes(ext)) {
            this.fileHashes.set(file, hash);
          }
        }
        
        const filtered = rawVectorStore.length - this.vectorStore.length;
        if (filtered > 0) {
          log.info(`Filtered ${filtered} outdated cache entries`);
        }
        log.info(`Loaded ${this.vectorStore.length} cached embeddings (${usedFormat})`);
        
        // Migrate JSON cache to MessagePack if loaded from JSON
        if (usedFormat === "json") {
          log.info("Migrating cache to MessagePack format...");
          await this.save();
          // Clean up old JSON file
          await fs.unlink(jsonFile).catch(() => {});
        }
      }
      
      // Replay WAL entries on top of snapshot
      await this.replayWal();
      
    } catch (error) {
      log.warn("Failed to load cache:", error.message);
    }
  }

  async save() {
    if (!this.config.enableCache) return;
    
    // Prevent concurrent saves
    if (this.isSaving) {
      log.debug("Save already in progress, skipping");
      return;
    }
    
    this.isSaving = true;
    
    try {
      // Issue 6: Perform deferred compaction before save
      if (this.needsCompaction) {
        this.vectorStore = this.vectorStore.filter(chunk => chunk !== null);
        this.rebuildFileIndex();
        this.needsCompaction = false;
      }
      
      await fs.mkdir(this.config.cacheDirectory, { recursive: true });
      const msgpackFile = path.join(this.config.cacheDirectory, "embeddings.msgpack");
      const hashFile = path.join(this.config.cacheDirectory, "file-hashes.json");
      
      // MessagePack: 5-10× faster, 50-80% smaller, preserves Float32Array!
      const msgpackBuffer = encode(this.vectorStore);
      
      await Promise.all([
        fs.writeFile(msgpackFile, msgpackBuffer),
        fs.writeFile(hashFile, JSON.stringify(Object.fromEntries(this.fileHashes)))
      ]);
      
      // Clear WAL after successful snapshot write
      await this.clearWal();
      
    } catch (error) {
      log.error("Failed to save cache:", error.message);
    } finally {
      this.isSaving = false;
    }
  }

  /**
   * Debounced save - batches rapid updates to reduce disk I/O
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
   * Force save if there's a pending debounced save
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
   * Issue 6: Flag to defer compaction until periodic save
   * Set to true when files are deleted, cleared during save
   */
  needsCompaction = false;

  getVectorStore() {
    return this.vectorStore;
  }

  setVectorStore(store) {
    this.vectorStore = store;
  }

  getFileHash(file) {
    return this.fileHashes.get(file);
  }

  setFileHash(file, hash) {
    this.fileHashes.set(file, hash);
  }

  deleteFileHash(file) {
    this.fileHashes.delete(file);
  }

  removeFileFromStore(file) {
    // O(1) removal using file index instead of O(n) filter
    const indices = this.fileIndex.get(file);
    if (!indices || indices.size === 0) return;
    
    // Mark chunks for removal (set to null)
    for (const idx of indices) {
      this.vectorStore[idx] = null;
    }
    this.fileIndex.delete(file);
    
    // Issue 6: Defer compaction until periodic save to avoid repeated rebuilds
    this.needsCompaction = true;
    
    // Append DELETE_FILE entry to WAL
    this.appendWalEntry(WAL_ENTRY_TYPES.DELETE_FILE, file, null);
  }

  addToStore(chunk) {
    const idx = this.vectorStore.length;
    this.vectorStore.push(chunk);
    
    // Update file index
    if (!this.fileIndex.has(chunk.file)) {
      this.fileIndex.set(chunk.file, new Set());
    }
    this.fileIndex.get(chunk.file).add(idx);
    
    // Append ADD_EMBEDDING entry to WAL
    this.appendWalEntry(WAL_ENTRY_TYPES.ADD_EMBEDDING, chunk.file, chunk);
  }
  
  rebuildFileIndex() {
    this.fileIndex.clear();
    for (let i = 0; i < this.vectorStore.length; i++) {
      const chunk = this.vectorStore[i];
      if (!this.fileIndex.has(chunk.file)) {
        this.fileIndex.set(chunk.file, new Set());
      }
      this.fileIndex.get(chunk.file).add(i);
    }
  }

  async clear() {
    if (!this.config.enableCache) return;
    
    try {
      await fs.rm(this.config.cacheDirectory, { recursive: true, force: true });
      this.vectorStore = [];
      this.fileHashes = new Map();
      this.fileIndex = new Map();
      this.walEntryCount = 0;
      this.walSizeBytes = 0;
      log.info(`Cache cleared successfully: ${this.config.cacheDirectory}`);
    } catch (error) {
      log.error("Failed to clear cache:", error.message);
      throw error;
    }
  }

  // ==================== WAL (Write-Ahead Log) Methods ====================

  /**
   * Append an entry to the WAL file
   * Entry format: [type(1), keyLen(4), key, dataLen(4), data, crc32(4)]
   * @param {number} type - WAL_ENTRY_TYPES value
   * @param {string} key - File path
   * @param {object|null} data - Chunk data (for ADD_EMBEDDING) or null
   */
  appendWalEntry(type, key, data) {
    if (!this.config.enableCache || !this.walPath) return;
    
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
      
      /**
       * Fix #1: Chain flushes with queue promise to ensure sequential flushing.
       * Previous code called flushWalAsync() fire-and-forget which could cause
       * concurrent flushes and lost writes. Now we chain through flushPromise.
       */
      this.flushPromise = this.flushPromise.then(() => this.flushWalAsync());
      
      /**
       * Fix #2: Use compactionPromise pattern for atomic compaction scheduling.
       * Previous code checked/set isCompacting non-atomically, allowing concurrent
       * compaction if two calls passed the check before either set the flag.
       * Now we track the promise - if it exists, compaction is running.
       */
      if (!this.compactionPromise && 
          (this.walSizeBytes >= WAL_COMPACT_SIZE_THRESHOLD || 
           this.walEntryCount >= WAL_COMPACT_ENTRY_THRESHOLD)) {
        this.compactionPromise = this.compactLog()
          .catch(err => log.warn("WAL compaction failed:", err.message))
          .finally(() => { this.compactionPromise = null; });
      }
    } catch (error) {
      log.warn("Failed to append WAL entry:", error.message);
    }
  }

  /**
   * Flush pending WAL writes asynchronously.
   * 
   * Fix #3: Uses isFlushing flag with check-and-set pattern to ensure
   * atomic buffer swap. Without this, concurrent calls could both see
   * pendingWalWrites with data, both take it, and race on the swap.
   */
  async flushWalAsync() {
    if (this.pendingWalWrites.length === 0 || !this.walPath) return;
    
    // Fix #3: Atomic check-and-set to prevent concurrent buffer swaps
    if (this.isFlushing) return;
    this.isFlushing = true;
    
    // Take pending writes atomically (now protected by isFlushing)
    const writes = this.pendingWalWrites;
    this.pendingWalWrites = [];
    
    try {
      // Ensure cache directory exists before writing
      await fs.mkdir(this.config.cacheDirectory, { recursive: true });
      const combined = Buffer.concat(writes);
      await fs.appendFile(this.walPath, combined);
    } catch (error) {
      // Silently ignore ENOENT - directory was likely deleted (e.g., during clear())
      // Re-queue failed writes only if not ENOENT
      if (error.code !== 'ENOENT') {
        log.warn("Failed to flush WAL:", error.message);
        this.pendingWalWrites = writes.concat(this.pendingWalWrites);
      }
      // For ENOENT, just discard the writes - they're for a cleared cache
    } finally {
      // Fix #3: Always reset flush flag to allow next flush
      this.isFlushing = false;
    }
  }

  /**
   * Force flush all pending WAL entries synchronously
   * Called during graceful shutdown
   */
  async flushWAL() {
    if (!this.config.enableCache || !this.walPath) return;
    
    await this.flushWalAsync();
  }

  /**
   * Clear the WAL file after a successful snapshot
   */
  async clearWal() {
    if (!this.walPath) return;
    
    try {
      // Flush any pending writes first
      await this.flushWalAsync();
      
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
      await fs.writeFile(this.walPath, checkpointBuffer);
      
      this.walEntryCount = 0;
      this.walSizeBytes = 0;
      
      log.info("WAL cleared after snapshot");
    } catch (error) {
      log.warn("Failed to clear WAL:", error.message);
    }
  }

  /**
   * Replay WAL entries on top of the loaded snapshot
   */
  async replayWal() {
    if (!this.config.enableCache || !this.walPath) return;
    
    try {
      const walData = await fs.readFile(this.walPath).catch(() => null);
      if (!walData || walData.length === 0) return;
      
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
        
        // Apply the entry
        if (type === WAL_ENTRY_TYPES.ADD_EMBEDDING && dataLen > 0) {
          const chunk = decode(dataBuffer);
          // Convert vector back to Float32Array if needed
          if (chunk.vector && !(chunk.vector instanceof Float32Array)) {
            chunk.vector = new Float32Array(chunk.vector);
          }
          // Recompute norm if missing
          if (chunk.norm === undefined && chunk.vector) {
            chunk.norm = computeVectorNorm(chunk.vector);
          }
          // Add directly without triggering another WAL write
          const idx = this.vectorStore.length;
          this.vectorStore.push(chunk);
          if (!this.fileIndex.has(chunk.file)) {
            this.fileIndex.set(chunk.file, new Set());
          }
          this.fileIndex.get(chunk.file).add(idx);
          entriesReplayed++;
        } else if (type === WAL_ENTRY_TYPES.DELETE_FILE) {
          // Remove directly without triggering another WAL write
          const indices = this.fileIndex.get(key);
          if (indices && indices.size > 0) {
            for (const idx of indices) {
              this.vectorStore[idx] = null;
            }
            this.vectorStore = this.vectorStore.filter(chunk => chunk !== null);
            this.fileIndex.delete(key);
            this.rebuildFileIndex();
          }
          entriesReplayed++;
        } else if (type === WAL_ENTRY_TYPES.CHECKPOINT) {
          // Checkpoint marks end of previous snapshot's WAL
          // Reset counters as this is a clean state
          lastValidOffset = offset;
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
    } catch (error) {
      log.warn("Failed to replay WAL:", error.message);
    }
  }

  /**
   * Compact the WAL by creating a new snapshot
   * Triggered when WAL exceeds size/entry thresholds
   */
  async compactLog() {
    if (!this.config.enableCache || this.isSaving || this.isCompacting) return;
    this.isCompacting = true;
    
    try {
      log.info(`Compacting WAL (${this.walEntryCount} entries, ${(this.walSizeBytes / 1024).toFixed(1)}KB)`);
      
      // Flush pending writes first
      await this.flushWalAsync();
      
      // Save creates new snapshot and clears WAL
      await this.save();
      
      log.info("WAL compaction complete");
    } finally {
      this.isCompacting = false;
    }
  }
}
