import { fdir } from "fdir";
import fs from "fs/promises";
import watcher from "@parcel/watcher";
import path from "path";
import os from "os";
import { Worker } from "worker_threads";
import { fileURLToPath } from "url";
import ignore from "ignore";
import { smartChunk } from "../text/chunker.js";
import { hashContent } from "../utils/hash.js";
import { isWorkerCompatible } from "../embedding/detector.js";
import { indexerLog as log, ProgressBar } from "../utils/logger.js";
import { extractSymbols } from "../search/symbol-patterns.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Timeout constants (in milliseconds)
const WORKER_INIT_TIMEOUT_MS = 120000;  // 2 minutes for worker initialization
const WORKER_BATCH_TIMEOUT_MS = 300000; // 5 minutes per batch processing

export class CodebaseIndexer {
  /**
   * Issue 9 Note: Tight coupling between CodebaseIndexer and EmbeddingProcessor.
   * 
   * The indexer directly calls processor.supportsBatching() for conditional logic
   * to decide between batch processing and single-item processing. This coupling
   * exists because:
   * 1. Performance optimization requires knowledge of processor capabilities
   * 2. Worker distribution logic depends on batching support
   * 3. Refactoring to use dependency injection would add complexity without benefit
   * 
   * This is an acceptable trade-off: the coupling is localized and well-documented.
   * If processor API changes, only this file needs updating.
   */
  constructor(processor, cache, config, server = null) {
    // V8 optimization (Task 4.1): Initialize ALL properties explicitly
    // This helps V8 create optimized hidden classes
    this.processor = null;
    this.cache = null;
    this.config = null;
    this.server = null;
    this.watcher = null;
    this.workers = null;
    this.workerReady = null;
    this.isIndexing = false;
    this.watcherActive = false;   // Issue 3: Track watcher status
    this.watcherError = null;     // Issue 3: Track watcher error state
    
    // Now assign actual values
    this.processor = processor;  // EmbeddingProcessor instance (see Issue 9 note above)
    this.cache = cache;
    this.config = config;
    this.server = server;
    this.watcher = null;
    this.workers = [];
    this.workerReady = [];
  }

  /**
   * Initialize worker thread pool for parallel embedding
   */
  async initializeWorkers() {
    // Skip workers when GPU is active - GPU is 3-5× faster than parallel CPU workers
    if (this.config.device && this.config.device !== 'cpu') {
      log.info(`GPU mode (${this.config.device}) - using main thread embedder`);
      return;
    }

    const numWorkers = this.config.workerThreads === "auto" 
      ? Math.max(1, os.cpus().length - 1) 
      : (this.config.workerThreads || 1);

    // Only use workers if we have more than 1 CPU
    if (numWorkers <= 1) {
      log.info("Single-threaded mode (1 CPU detected)");
      return;
    }

    if (this.config.verbose) {
      log.info(`Worker config: workerThreads=${this.config.workerThreads}, resolved to ${numWorkers}`);
    }

    log.info(`Initializing ${numWorkers} worker threads...`);
    
    const workerPath = path.join(__dirname, "../embedding/worker.js");
    
    for (let i = 0; i < numWorkers; i++) {
      try {
        const worker = new Worker(workerPath, {
          workerData: { 
            embeddingModel: this.config.embeddingModel,
            verbose: this.config.verbose
          }
        });

        const readyPromise = new Promise((resolve, reject) => {
          const timeout = setTimeout(() => reject(new Error("Worker init timeout")), WORKER_INIT_TIMEOUT_MS);
          
          worker.once("message", (msg) => {
            clearTimeout(timeout);
            if (msg.type === "ready") {
              resolve(worker);
            } else if (msg.type === "error") {
              reject(new Error(msg.error));
            }
          });
          
          worker.once("error", (err) => {
            clearTimeout(timeout);
            reject(err);
          });
        });

        this.workers.push(worker);
        this.workerReady.push(readyPromise);
      } catch (err) {
        log.info(`Failed to create worker ${i}: ${err.message}`);
      }
    }

    // Wait for all workers to be ready
    try {
      await Promise.all(this.workerReady);
      log.info(`${this.workers.length} workers ready`);
      if (this.config.verbose) {
        log.info(`Each worker loaded model: ${this.config.embeddingModel}`);
      }
    } catch (err) {
      log.info(`Worker initialization failed: ${err.message}, falling back to single-threaded`);
      this.terminateWorkers();
    }
  }

  /**
   * Terminate all worker threads
   */
  terminateWorkers() {
    for (const worker of this.workers) {
      worker.postMessage({ type: "shutdown" });
    }
    this.workers = [];
    this.workerReady = [];
  }

  /**
   * Ensure the embedding processor is ready (initialized and warmed up)
   * Can be called early to overlap with file discovery
   */
  async ensureProcessorReady() {
    if (this.processor && this.processor.initialized) {
      return; // Already ready
    }
    
    // Initialize processor if needed
    if (this.processor && !this.processor.initialized) {
      const startTime = Date.now();
      await this.processor.initialize();
      if (this.config.verbose) {
        log.info(`Processor initialized in ${Date.now() - startTime}ms (parallel with file discovery)`);
      }
    }
  }

  /**
   * Send MCP progress notification to connected clients
   */
  sendProgress(progress, total, message) {
    if (this.server) {
      try {
        this.server.sendNotification("notifications/progress", {
          progressToken: "indexing",
          progress,
          total,
          message
        });
      } catch (err) {
        // Silently ignore if client doesn't support progress notifications
      }
    }
  }

  /**
   * Process chunks using worker thread pool with timeout and error recovery
   */
  async processChunksWithWorkers(allChunks) {
    if (this.workers.length === 0) {
      // Fallback to processor
      return this.processor.processChunks(allChunks);
    }

    const results = [];
    const chunkSize = Math.ceil(allChunks.length / this.workers.length);
    const workerPromises = [];

    if (this.config.verbose) {
      log.info(`Distributing ${allChunks.length} chunks across ${this.workers.length} workers (~${chunkSize} chunks each)`);
    }

    for (let i = 0; i < this.workers.length; i++) {
      const workerChunks = allChunks.slice(i * chunkSize, (i + 1) * chunkSize);
      if (workerChunks.length === 0) continue;

      if (this.config.verbose) {
        log.info(`Worker ${i}: processing ${workerChunks.length} chunks`);
      }

      const promise = new Promise((resolve, reject) => {
        const worker = this.workers[i];
        const batchId = `batch-${i}-${Date.now()}`;
        let cleanedUp = false;
        
        /**
         * Issue 2 Fix: Unified cleanup() function to prevent event listener leaks.
         * Called in all exit paths: success, error, timeout.
         * Uses cleanedUp flag to ensure cleanup only runs once.
         */
        const cleanup = () => {
          if (cleanedUp) return;
          cleanedUp = true;
          clearTimeout(timeout);
          worker.off("message", handler);
          worker.off("error", errorHandler);
        };
        
        // Timeout handler
        const timeout = setTimeout(() => {
          cleanup();
          log.info(`Worker ${i} timed out, falling back to single-threaded for this batch`);
          // Issue 4 Fix: Return structured result for tracking
          resolve({ results: [], failed: true, error: 'timeout', chunks: workerChunks });
        }, WORKER_BATCH_TIMEOUT_MS);

        const handler = (msg) => {
          if (msg.batchId === batchId) {
            cleanup();
            if (msg.type === "results") {
              resolve({ results: msg.results, failed: false, error: null, chunks: workerChunks });
            } else if (msg.type === "error") {
              log.info(`Worker ${i} error: ${msg.error}`);
              // Issue 4 Fix: Return structured result instead of empty array
              resolve({ results: [], failed: true, error: msg.error, chunks: workerChunks });
            }
          }
        };

        // Handle worker crash
        const errorHandler = (err) => {
          cleanup();
          log.info(`Worker ${i} crashed: ${err.message}`);
          // Issue 4 Fix: Return structured result for tracking
          resolve({ results: [], failed: true, error: err.message, chunks: workerChunks });
        };
        worker.once("error", errorHandler);

        worker.on("message", handler);
        worker.postMessage({ type: "process", chunks: workerChunks, batchId });
      });

      workerPromises.push({ promise, chunks: workerChunks });
    }

    // Wait for all workers with error recovery
    const workerResults = await Promise.all(workerPromises.map(p => p.promise));
    
    // Issue 4 Fix: Handle structured results { results, failed, error, chunks }
    // Collect results and identify failed chunks that need retry
    const failedChunks = [];
    for (let i = 0; i < workerResults.length; i++) {
      const result = workerResults[i];
      if (!result.failed && result.results.length > 0) {
        results.push(...result.results);
      } else if (result.failed && result.chunks && result.chunks.length > 0) {
        // Worker failed or timed out, need to retry these chunks
        failedChunks.push(...result.chunks);
        if (result.error) {
          log.debug(`Worker batch ${i} failed: ${result.error}`);
        }
      }
    }

    // Retry failed chunks with single-threaded fallback
    if (failedChunks.length > 0) {
      log.info(`Retrying ${failedChunks.length} chunks with processor fallback...`);
      const retryResults = await this.processor.processChunks(failedChunks);
      results.push(...retryResults);
    }

    return results;
  }


  async indexFile(file) {
    const fileName = path.basename(file);
    if (this.config.verbose) {
      log.info(`Processing: ${fileName}...`);
    }
    
    try {
      // Check file size first
      const stats = await fs.stat(file);
      
      // Skip directories
      if (stats.isDirectory()) {
        return 0;
      }
      
      if (stats.size > this.config.maxFileSize) {
        if (this.config.verbose) {
          log.info(`Skipped ${fileName} (too large: ${(stats.size / 1024 / 1024).toFixed(2)}MB)`);
        }
        return 0;
      }
      
      // === Two-phase hash optimization ===
      // Phase 1: Quick hash using mtime + size (no file read!)
      const quickHash = `${stats.mtimeMs}:${stats.size}`;
      const cachedHash = this.cache.getFileHash(file);
      
      if (cachedHash?.startsWith(quickHash + ':')) {
        if (this.config.verbose) {
          log.info(`Skipped ${fileName} (unchanged - quick hash)`);
        }
        return 0;
      }
      
      // Phase 2: Read file and compute content hash
      const content = await fs.readFile(file, "utf-8");
      const contentHash = hashContent(content);
      const fullHash = `${quickHash}:${contentHash}`;
      
      // Double-check: maybe content is same despite mtime change
      if (cachedHash) {
        const cachedContentHash = cachedHash.split(':')[2];
        if (cachedContentHash === contentHash) {
          // Same content, just update the quick hash portion
          this.cache.setFileHash(file, fullHash);
          if (this.config.verbose) {
            log.info(`Skipped ${fileName} (unchanged - content match)`);
          }
          return 0;
        }
      }

      if (this.config.verbose) {
        log.info(`Indexing ${fileName}...`);
      }
      
      // Remove old chunks for this file
      this.cache.removeFileFromStore(file);
      
      const chunks = smartChunk(content, file, this.config);
      let addedChunks = 0;

      // Use processor for embedding (handles batching automatically)
      if (chunks.length > 1 && this.processor.supportsBatching()) {
        // Batch all chunks for GPU efficiency
        try {
          const results = await this.processor.processChunks(chunks.map(c => ({
            text: c.text,
            file,
            startLine: c.startLine,
            endLine: c.endLine
          })));
          
          const ext = path.extname(file).slice(1);
          for (const result of results) {
            if (result.success) {
              this.cache.addToStore({
                file,
                startLine: result.startLine,
                endLine: result.endLine,
                content: result.content,
                vector: result.vector,
                norm: result.norm,
                symbols: extractSymbols(result.content, ext)
              });
              addedChunks++;
            } else {
              log.info(`Failed to embed chunk in ${fileName}:`, result.error);
            }
          }
        } catch (batchError) {
          log.info(`Batch failed for ${fileName}:`, batchError.message);
        }
      } else {
        // Sequential processing for single chunks or CPU mode
        const ext = path.extname(file).slice(1);
        for (const chunk of chunks) {
          try {
            const { vector, norm } = await this.processor.embedSingle(chunk.text);
            
            this.cache.addToStore({
              file,
              startLine: chunk.startLine,
              endLine: chunk.endLine,
              content: chunk.text,
              vector,
              norm,
              symbols: extractSymbols(chunk.text, ext)
            });
            addedChunks++;
          } catch (embeddingError) {
            log.info(`Failed to embed chunk in ${fileName}:`, embeddingError.message);
          }
        }
      }

      this.cache.setFileHash(file, fullHash);
      if (this.config.verbose) {
        log.info(`Completed ${fileName} (${addedChunks} chunks)`);
      }
      return addedChunks;
    } catch (error) {
      log.info(`Error indexing ${fileName}:`, error.message);
      return 0;
    }
  }

  /**
   * Discover files using fdir with gitignore-style pattern matching
   * Uses the 'ignore' package for proper gitignore pattern support
   */
  async discoverFiles() {
    const startTime = Date.now();
    
    // Build extension filter from config
    const extensions = new Set(this.config.fileExtensions.map(ext => `.${ext}`));
    
    // Create gitignore-style pattern matcher
    const ig = ignore();
    
    // Add exclude patterns (already in gitignore format)
    ig.add(this.config.excludePatterns);
    
    // Always exclude cache directory
    ig.add('.workspace-semantic-index-cache/');
    
    // Try to read actual .gitignore if it exists
    try {
      const gitignorePath = path.join(this.config.searchDirectory, '.gitignore');
      const gitignoreContent = await fs.readFile(gitignorePath, 'utf-8');
      ig.add(gitignoreContent);
      if (this.config.verbose) {
        log.info('Loaded .gitignore patterns');
      }
    } catch {
      // No .gitignore, that's fine
    }
    
    if (this.config.verbose) {
      log.info(`Using ${this.config.excludePatterns.length + 1} exclude patterns`);
    }

    // === OPTIMIZATION: Build set of directory names to exclude ===
    // This prevents fdir from ENTERING these directories at all (10-100x faster)
    const excludeDirs = new Set([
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
        excludeDirs.add(match[1]);
      }
    }

    // Use fdir for fast directory crawling with directory exclusion
    const api = new fdir()
      .withFullPaths()
      .exclude((dirName) => excludeDirs.has(dirName))  // Prevent entering ignored dirs!
      .filter((filePath) => {
        // Check extension first (fast)
        if (!extensions.has(path.extname(filePath))) {
          return false;
        }
        // Check against gitignore patterns for remaining files
        const relativePath = path.relative(this.config.searchDirectory, filePath);
        return !ig.ignores(relativePath);
      })
      .crawl(this.config.searchDirectory);

    const files = await api.withPromise();
    
    log.info(`File discovery: ${files.length} files in ${Date.now() - startTime}ms`);
    return files;
  }

  /**
   * Pre-filter files by hash (skip unchanged files before processing)
   * Uses two-phase hash strategy for 10× faster performance:
   * 1. Quick hash: mtime + size (no file read needed)
   * 2. Content hash: only if quick hash differs
   */
  async preFilterFiles(files) {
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
            
            // === Two-phase hash strategy ===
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
          } catch (error) {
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

  async indexAll(force = false) {
    if (this.isIndexing) {
      log.warn("Indexing already in progress, skipping concurrent request");
      return { skipped: true, reason: "Indexing already in progress" };
    }

    this.isIndexing = true;

    try {
      if (force) {
        log.info("Force reindex requested: clearing cache");
        this.cache.setVectorStore([]);
        this.cache.fileHashes = new Map();
      }

      const totalStartTime = Date.now();
    log.info(`Starting optimized indexing in ${this.config.searchDirectory}...`);
    
    // Step 1: Parallel initialization - start model loading and file discovery concurrently
    // Model loading can take 2-5s, file discovery 100-500ms - overlap saves time
    const processorReadyPromise = this.ensureProcessorReady();
    
    // File discovery runs in parallel with model loading
    const files = await this.discoverFiles();
    
    // Now wait for processor (may already be done if files took a while)
    await processorReadyPromise;
    
    if (files.length === 0) {
      log.warn("No files found to index");
      this.sendProgress(100, 100, "No files found to index");
      return { skipped: false, filesProcessed: 0, chunksCreated: 0, message: "No files found to index" };
    }

    // Send progress: discovery complete
    this.sendProgress(5, 100, `Discovered ${files.length} files`);

    // Step 1.5: Prune deleted or excluded files from cache
    if (!force) {
      const currentFilesSet = new Set(files);
      const cachedFiles = Array.from(this.cache.fileHashes.keys());
      let prunedCount = 0;

      for (const cachedFile of cachedFiles) {
        if (!currentFilesSet.has(cachedFile)) {
          this.cache.removeFileFromStore(cachedFile);
          this.cache.deleteFileHash(cachedFile);
          prunedCount++;
        }
      }
      
      if (prunedCount > 0) {
        if (this.config.verbose) {
          log.info(`Pruned ${prunedCount} deleted/excluded files from index`);
        }
        // If we pruned files, we should save these changes even if no other files changed
      }
    }

    // Step 2: Pre-filter unchanged files (early hash check)
    const filesToProcess = await this.preFilterFiles(files);
    
    if (filesToProcess.length === 0) {
      log.info("All files unchanged, nothing to index");
      this.sendProgress(100, 100, "All files up to date");
      await this.cache.save();
      const vectorStore = this.cache.getVectorStore();
      return { 
        skipped: false, 
        filesProcessed: 0, 
        chunksCreated: 0, 
        totalFiles: new Set(vectorStore.map(v => v.file)).size,
        totalChunks: vectorStore.length,
        message: "All files up to date" 
      };
    }

    // Send progress: filtering complete
    this.sendProgress(10, 100, `Processing ${filesToProcess.length} changed files`);

    // Step 3: Determine batch size based on project size
// Issue 7: Use fileProcessingBatchSize (with backward compat for old batchSize)
    const configBatchSize = this.config.fileProcessingBatchSize || this.config.batchSize || 100;
    const adaptiveBatchSize = files.length > 10000 ? 500 :
                              files.length > 1000 ? 200 :
                              configBatchSize;

    log.info(`Processing ${filesToProcess.length} files (batch size: ${adaptiveBatchSize})`);

    // Step 4: Decide threading mode
    // Priority: GPU mode > ONNX threading > Worker threads
    const isGpuMode = this.config.device && this.config.device !== 'cpu';
    const deviceIsSafe = isWorkerCompatible(this.config.device || "cpu");
    const onnxThreading = this.config.numThreads !== undefined && this.config.numThreads !== 1;
    const useWorkers = deviceIsSafe && !onnxThreading && 
                       os.cpus().length > 1 && 
                       (this.config.workerThreads === "auto" || this.config.workerThreads > 1);
    
    if (isGpuMode) {
      // GPU mode: processor handles batching internally for 4-6× speedup
      log.info(`GPU mode (${this.config.device}) - using batched processor`);
    } else if (useWorkers) {
      await this.initializeWorkers();
      log.info(`Multi-threaded mode: ${this.workers.length} workers active`);
    } else if (onnxThreading) {
      log.info(`ONNX threading mode (${this.config.numThreads === 0 ? 'auto' : this.config.numThreads} threads)`);
    } else {
      log.info(`Single-threaded mode`);
    }

    let totalChunks = 0;
    let processedFiles = 0;
    let discoveredChunks = 0;  // Tracks actual chunks found (only increases)

    // Create and start progress bar
    const progress = new ProgressBar('Indexer', { debounceMs: 500 });
    
    // Start with 0 - we'll discover actual chunks as we go
    progress.start({ 
      totalFiles: filesToProcess.length, 
      totalChunks: 0,  // Will increase as chunks are discovered
      filesProcessed: 0,
      chunksProcessed: 0,
      currentFile: 'Starting...'
    });

    // Step 5: Process files in adaptive batches
    for (let i = 0; i < filesToProcess.length; i += adaptiveBatchSize) {
      const batch = filesToProcess.slice(i, i + adaptiveBatchSize);
      
      // Generate all chunks for this batch
      const allChunks = [];
      
      for (const { file, content, hash } of batch) {
        // Remove old chunks for this file
        this.cache.removeFileFromStore(file);
        
        const chunks = smartChunk(content, file, this.config);
        
        for (const chunk of chunks) {
          allChunks.push({
            file,
            text: chunk.text,
            startLine: chunk.startLine,
            endLine: chunk.endLine,
            hash
          });
        }
      }
      
      // Track discovered chunks (only increases)
      discoveredChunks = Math.max(discoveredChunks, progress.chunksProcessed + allChunks.length);

      // Process chunks (workers for CPU multi-thread, processor for GPU/single-thread)
      let results;
      if (useWorkers && this.workers.length > 0) {
        results = await this.processChunksWithWorkers(allChunks);
      } else {
        // Use processor - handles GPU batching automatically
        results = await this.processor.processChunks(allChunks);
      }

      // Pre-build file → hash map for O(1) lookup (instead of O(n²) find)
      const fileToHash = new Map();
      for (const chunk of allChunks) {
        if (!fileToHash.has(chunk.file)) {
          fileToHash.set(chunk.file, chunk.hash);
        }
      }

      // Store successful results
      const fileHashes = new Map();
      for (const result of results) {
        if (result.success) {
          this.cache.addToStore({
            file: result.file,
            startLine: result.startLine,
            endLine: result.endLine,
            content: result.content,
            vector: result.vector,
            norm: result.norm  // Pre-computed norm for faster search
          });
          totalChunks++;
        }
        // Track hash for each file (O(1) lookup)
        const hash = fileToHash.get(result.file);
        if (hash) {
          fileHashes.set(result.file, hash);
        }
      }

      // Update file hashes
      for (const [file, hash] of fileHashes) {
        this.cache.setFileHash(file, hash);
      }

      processedFiles += batch.length;

      // Update progress bar after batch completes
      discoveredChunks = Math.max(discoveredChunks, totalChunks);
      progress.update({
        filesProcessed: processedFiles,
        chunksProcessed: totalChunks,
        totalChunks: discoveredChunks,  // Keep using discovered, not estimated
        currentFile: 'Processing...'
      });
      
      // Send MCP progress notification
      const progressPercent = Math.floor(10 + (processedFiles / filesToProcess.length) * 85);
      this.sendProgress(progressPercent, 100, `Indexed ${processedFiles}/${filesToProcess.length} files`);
    }

    // Cleanup workers
    if (useWorkers) {
      this.terminateWorkers();
    }

    // Final progress update at 100% (will show elapsed time)
    progress.update({
      filesProcessed: filesToProcess.length,
      chunksProcessed: totalChunks,
      totalChunks: totalChunks
    });
    // Force render to show 100% with time
    progress.render();
    
    // Complete progress bar
    progress.complete(`Indexed ${filesToProcess.length} files, ${totalChunks} chunks`);
    
    // Send completion progress
    const totalTime = ((Date.now() - totalStartTime) / 1000).toFixed(1);
    this.sendProgress(100, 100, `Complete: ${totalChunks} chunks in ${totalTime}s`);
    
    await this.cache.save();
    
    const vectorStore = this.cache.getVectorStore();
    return {
      skipped: false,
      filesProcessed: filesToProcess.length,
      chunksCreated: totalChunks,
      totalFiles: new Set(vectorStore.map(v => v.file)).size,
      totalChunks: vectorStore.length,
      duration: totalTime,
      message: `Indexed ${filesToProcess.length} files (${totalChunks} chunks) in ${totalTime}s`
    };
    } finally {
      this.isIndexing = false;
    }
  }

  setupFileWatcher() {
    if (!this.config.watchFiles) return;

    // Debounce map to prevent rapid-fire reindexing
    this.pendingFileEvents = new Map();
    
    // Build set of valid extensions for fast lookup
    const validExtensions = new Set(this.config.fileExtensions.map(ext => `.${ext}`));
    
    // Build ignore matcher from exclude patterns
    const ig = ignore().add(this.config.excludePatterns || []);
    
    // Debounced handler to batch rapid file changes
    const handleFileChange = (filePath, eventType) => {
      // Clear existing debounce timer for this file
      if (this.pendingFileEvents.has(filePath)) {
        clearTimeout(this.pendingFileEvents.get(filePath));
      }
      
      // Debounce 300ms to batch rapid saves
      this.pendingFileEvents.set(filePath, setTimeout(async () => {
        this.pendingFileEvents.delete(filePath);
        
        // Skip if full indexing is in progress
        if (this.isIndexing) {
          if (this.config.verbose) {
            const relativePath = path.relative(this.config.searchDirectory, filePath);
            log.debug(`Skipping file change during indexAll: ${relativePath}`);
          }
          return;
        }
        
        const relativePath = path.relative(this.config.searchDirectory, filePath);
        log.info(`File ${eventType}: ${relativePath}`);
        await this.indexFile(filePath);
        this.cache.saveDebounced(2000);  // Non-blocking, batched save
      }, 300));
    };

    // @parcel/watcher is native C++ - instant startup, no initial scan blocking
    watcher.subscribe(this.config.searchDirectory, (err, events) => {
      if (err) {
        this.watcherError = err.message;  // Issue 3: Track error state
        log.error(`File watcher error: ${err.message}`);
        return;
      }
      
      for (const event of events) {
        const filePath = event.path;
        const ext = path.extname(filePath);
        
        // Skip files with non-matching extensions
        if (!validExtensions.has(ext)) continue;
        
        // Get relative path for ignore matching
        const relativePath = path.relative(this.config.searchDirectory, filePath);
        
        // Skip ignored paths
        if (ig.ignores(relativePath)) continue;
        
        if (event.type === 'create' || event.type === 'update') {
          handleFileChange(filePath, event.type === 'create' ? 'added' : 'changed');
        } else if (event.type === 'delete') {
          log.info(`File deleted: ${relativePath}`);
          this.cache.removeFileFromStore(filePath);
          this.cache.deleteFileHash(filePath);
          this.cache.saveDebounced(2000);  // Non-blocking
        }
      }
    }, {
      // Ignore patterns as globs
      ignore: this.config.excludePatterns || []
    }).then(subscription => {
      this.watcher = subscription;
      this.watcherActive = true;
      this.watcherError = null;
      log.info("File watcher enabled for incremental indexing");
    }).catch(err => {
      this.watcherActive = false;
      this.watcherError = err.message;
      log.error(`Failed to start file watcher: ${err.message}`);
    });
  }
}

// MCP Tool definition for this feature
export function getToolDefinition() {
  return {
    name: "b_index_codebase",
    description: "Manually trigger a full reindex of the codebase. This will scan all files and update the embeddings cache. Useful after large code changes or if the index seems out of date.",
    inputSchema: {
      type: "object",
      properties: {
        force: {
          type: "boolean",
          description: "Force reindex even if files haven't changed",
          default: false
        }
      }
    },
    annotations: {
      title: "Reindex Codebase",
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false
    }
  };
}

// Tool handler
export async function handleToolCall(request, indexer) {
  const force = request.params.arguments?.force || false;
  const result = await indexer.indexAll(force);
  
  // Handle case when indexing was skipped due to concurrent request
  if (result?.skipped) {
    return {
      content: [{
        type: "text",
        text: `Indexing skipped: ${result.reason}\n\nPlease wait for the current indexing operation to complete before requesting another reindex.`
      }]
    };
  }
  
  // Get current stats from cache
  const vectorStore = indexer.cache.getVectorStore();
  const stats = {
    totalChunks: result?.totalChunks ?? vectorStore.length,
    totalFiles: result?.totalFiles ?? new Set(vectorStore.map(v => v.file)).size,
    filesProcessed: result?.filesProcessed ?? 0,
    chunksCreated: result?.chunksCreated ?? 0
  };
  
  let message = result?.message 
    ? `Codebase reindexed successfully.\n\n${result.message}`
    : `Codebase reindexed successfully.`;
  
  message += `\n\nStatistics:\n- Total files in index: ${stats.totalFiles}\n- Total code chunks: ${stats.totalChunks}`;
  
  if (stats.filesProcessed > 0) {
    message += `\n- Files processed this run: ${stats.filesProcessed}\n- Chunks created this run: ${stats.chunksCreated}`;
  }
  
  return {
    content: [{
      type: "text",
      text: message
    }]
  };
}
