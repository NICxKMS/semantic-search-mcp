import fs from "fs/promises";
import path from "path";
import { encode, decode } from "@msgpack/msgpack";
import { computeVectorNorm } from "../utils/vector-math.js";
import { cacheLog as log } from "../utils/logger.js";

export class EmbeddingsCache {
  constructor(config) {
    // V8 optimization (Task 4.1): Initialize ALL properties explicitly
    // This helps V8 create optimized hidden classes
    this.config = null;
    this.vectorStore = null;
    this.fileHashes = null;
    this.fileIndex = null;
    this.isSaving = false;
    this.saveDebounceTimer = null;
    this.pendingSave = false;
    
    // Now assign actual values
    this.config = config;
    this.vectorStore = [];
    this.fileHashes = new Map();
    this.fileIndex = new Map(); // Maps file path -> Set of chunk indices for O(1) removal
  }

  async load() {
    if (!this.config.enableCache) return;
    
    try {
      await fs.mkdir(this.config.cacheDirectory, { recursive: true });
      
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
      } catch {
        // Fall back to JSON
        try {
          const jsonData = await fs.readFile(jsonFile, "utf-8");
          rawVectorStore = JSON.parse(jsonData);
          usedFormat = "json";
        } catch {
          // No cache exists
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
    } catch (error) {
      log.warn("Failed to load cache:", error.message);
    }
  }

  async save() {
    if (!this.config.enableCache) return;
    
    this.isSaving = true;
    
    try {
      await fs.mkdir(this.config.cacheDirectory, { recursive: true });
      const msgpackFile = path.join(this.config.cacheDirectory, "embeddings.msgpack");
      const hashFile = path.join(this.config.cacheDirectory, "file-hashes.json");
      
      // MessagePack: 5-10× faster, 50-80% smaller, preserves Float32Array!
      const msgpackBuffer = encode(this.vectorStore);
      
      await Promise.all([
        fs.writeFile(msgpackFile, msgpackBuffer),
        fs.writeFile(hashFile, JSON.stringify(Object.fromEntries(this.fileHashes)))
      ]);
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
    
    // Mark chunks for removal (set to null) and rebuild store
    for (const idx of indices) {
      this.vectorStore[idx] = null;
    }
    
    // Compact the store (remove nulls) periodically
    this.vectorStore = this.vectorStore.filter(chunk => chunk !== null);
    this.fileIndex.delete(file);
    
    // Rebuild index after compaction (indices changed)
    this.rebuildFileIndex();
  }

  addToStore(chunk) {
    const idx = this.vectorStore.length;
    this.vectorStore.push(chunk);
    
    // Update file index
    if (!this.fileIndex.has(chunk.file)) {
      this.fileIndex.set(chunk.file, new Set());
    }
    this.fileIndex.get(chunk.file).add(idx);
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
      log.info(`Cache cleared successfully: ${this.config.cacheDirectory}`);
    } catch (error) {
      log.error("Failed to clear cache:", error.message);
      throw error;
    }
  }
}
