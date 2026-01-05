/**
 * Codebase Indexer Module
 * 
 * Orchestrates file indexing by coordinating specialized components:
 * - FileDiscovery: File system crawling with gitignore filtering
 * - FileChangeDetector: Two-phase hash-based change detection
 * - WorkerPool: Parallel embedding processing
 * - FileWatcher: Incremental file watching
 * - ProgressReporter: MCP progress notifications
 * 
 * @module indexing/indexer
 */

import path from "path";
import os from "os";
import { smartChunk, getChunkingStats, resetChunkingStats } from "../text/chunker.js";
import { isWorkerCompatible } from "../embedding/detector.js";
import { indexerLog as log, ProgressBar } from "../utils/logger.js";
import { extractSymbols } from "../search/symbol-patterns.js";

import pLimit from "p-limit";

import { WorkerPool } from "./worker-pool.js";
import { FileDiscovery } from "./file-discovery.js";
import { FileChangeDetector } from "./file-change-detector.js";
import { FileWatcher } from "./file-watcher.js";
import { ProgressReporter } from "./progress-reporter.js";
import { treeSitterPool } from "../text/tree-sitter-pool.js";

// Limit parallel tree-sitter parsing to avoid pool exhaustion
const CHUNK_CONCURRENCY = 8;

/**
 * Orchestrates codebase indexing by coordinating specialized components.
 * Maintains public API: indexAll(), indexFile(), setupFileWatcher()
 */
export class CodebaseIndexer {
  /** @type {AbortController|null} */
  #abortController = null;

  /**
   * @param {Object} processor - EmbeddingProcessor instance
   * @param {Object} cache - Cache instance
   * @param {Object} config - Configuration object
   * @param {Object} [server] - MCP server instance (optional)
   */
  constructor(processor, cache, config, server = null) {
    // V8 optimization: Initialize ALL properties explicitly
    this.processor = processor;
    this.cache = cache;
    this.config = config;
    this.isIndexing = false;
    
    // Worker lifecycle management
    this.workersInitialized = false;
    this.keepWorkersAlive = config.keepWorkersAlive !== false; // Default true
    
    // Composed components
    this.workerPool = new WorkerPool(config);
    this.fileDiscovery = new FileDiscovery(config);
    this.changeDetector = new FileChangeDetector(cache, config);
    this.fileWatcher = new FileWatcher(config);
    this.progressReporter = new ProgressReporter(server);
    
    // Legacy properties for backward compatibility (tests/shutdown use these)
    this.watcher = null;
    this.workers = [];
    this.workerReady = [];
  }

  /**
   * Check watcher active status.
   * @returns {boolean}
   */
  get watcherActive() {
    return this.fileWatcher.isActive;
  }

  /**
   * Get watcher error.
   * @returns {string|null}
   */
  get watcherError() {
    return this.fileWatcher.lastError;
  }

  /**
   * Abort the current indexing operation.
   * @returns {void}
   */
  abort() {
    if (this.#abortController) {
      this.#abortController.abort();
      log.info('Indexing aborted by user');
    }
  }

  /**
   * Check if indexing was aborted.
   * @private
   * @throws {Error} If indexing was aborted
   */
  #checkAborted() {
    if (this.#abortController?.signal.aborted) {
      throw new Error('Indexing aborted');
    }
  }

  /**
   * Initialize worker thread pool for parallel embedding.
   * @returns {Promise<void>}
   */
  async initializeWorkers() {
    await this.workerPool.initialize();
    // Update legacy properties for test compatibility
    this.workers = this.workerPool.workers;
    this.workerReady = this.workerPool.workerReady;
  }

  /**
   * Terminate all worker threads.
   */
  terminateWorkers() {
    this.workerPool.terminate();
    this.workers = [];
    this.workerReady = [];
    this.workersInitialized = false;
  }

  /**
   * Initialize workers lazily (only once unless terminated).
   * @returns {Promise<void>}
   */
  async initializeWorkersOnce() {
    if (this.workersInitialized) return;
    await this.initializeWorkers();
    this.workersInitialized = true;
  }

  /**
   * Gracefully shutdown the indexer and all resources.
   * @returns {Promise<void>}
   */
  async shutdown() {
    log.info('Indexer: shutting down...');
    
    // Terminate workers
    if (this.workersInitialized) {
      this.terminateWorkers();
    }
    
    // Stop file watcher
    if (this.fileWatcher) {
      this.fileWatcher.stop();
      this.fileWatcher = null;
    }
    
    // Also stop legacy watcher reference if exists
    if (this.watcher) {
      this.watcher = null;
    }
    
    // Flush and close cache
    if (this.cache) {
      await this.cache.shutdown();
    }
    
    log.info('Indexer: shutdown complete');
  }

  /**
   * Ensure the embedding processor is ready.
   * @returns {Promise<void>}
   */
  async ensureProcessorReady() {
    if (this.processor?.initialized) return;
    
    if (this.processor && !this.processor.initialized) {
      const startTime = Date.now();
      await this.processor.initialize();
      if (this.config.verbose) {
        log.info(`Processor initialized in ${Date.now() - startTime}ms`);
      }
    }
  }

  /**
   * Index a single file.
   * @param {string} file - Absolute file path
   * @returns {Promise<number>} Number of chunks added
   */
  async indexFile(file) {
    const fileName = path.basename(file);
    
    try {
      const fileInfo = await this.changeDetector.checkFile(file);
      
      if (!fileInfo) {
        if (this.config.verbose) {
          log.info(`Skipped ${fileName} (unchanged or too large)`);
        }
        return 0;
      }

      const { content, hash } = fileInfo;
      
      // Logging removed (redundant)
      
      // Remove old chunks for this file
      this.cache.removeFileFromStore(file);
      
      const chunks = await smartChunk(content, file, this.config);
      let addedChunks = 0;

      // Use processor for embedding
      if (chunks.length > 1 && this.processor.supportsBatching()) {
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
              log.warn(`Failed to embed chunk in ${fileName}:`, result.error);
            }
          }
        } catch (batchError) {
          log.warn(`Batch failed for ${fileName}:`, batchError.message);
        }
      } else {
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
            log.warn(`Failed to embed chunk in ${fileName}:`, embeddingError.message);
          }
        }
      }

      this.cache.setFileHash(file, hash);
      if (this.config.verbose) {
        log.info(`Completed ${fileName} (${addedChunks} chunks)`);
      }
      return addedChunks;
    } catch (error) {
      log.error(`Error indexing ${fileName}:`, error);
      return 0;
    }
  }

  /**
   * Index all files in the configured directory.
   * @param {boolean} [force=false] - Force reindex even if unchanged
   * @returns {Promise<Object>} Indexing result
   */
  async indexAll(force = false) {
    // Phase 1: Pre-checks
    const preCheck = await this._preIndexChecks(force);
    if (preCheck.skip) return preCheck.result;

    // Initialize abort controller for clean cancellation
    this.#abortController = new AbortController();

    const startTime = Date.now();

    try {
      // Phase 2: File discovery
      const files = await this._discoverFiles();
      if (files.length === 0) {
        return this._buildResult(0, 0, 0, 0, startTime, 'No files found');
      }

      // Phase 3: Change detection
      const { toProcess, unchanged, skipped } = await this._detectFileChanges(files, force);
      if (toProcess.length === 0) {
        await this.cache.save();
        return this._buildResult(0, unchanged, skipped, 0, startTime, 'All files up to date');
      }

      // Phase 4: Process files
      this.#checkAborted();
      const { adaptiveBatchSize, useWorkers } = await this._setupProcessingMode(files.length);
      const { totalChunks, processedFiles } = await this._processFileBatches(
        toProcess,
        adaptiveBatchSize,
        useWorkers
      );

      // Phase 5: Post-processing
      this.#checkAborted();
      await this._postProcess(startTime, totalChunks, useWorkers);

      return this._buildResult(processedFiles, unchanged, skipped, totalChunks, startTime);
    } catch (error) {
      if (error.message === 'Indexing aborted') {
        log.info('Indexing was aborted, partial results may exist');
        return {
          skipped: false,
          aborted: true,
          message: 'Indexing aborted by user'
        };
      }
      throw error;
    } finally {
      this.isIndexing = false;
      this.#abortController = null;
    }
  }

  /**
   * Pre-flight checks before indexing.
   * @private
   * @param {boolean} force - Force reindex flag
   * @returns {Promise<{skip: boolean, result?: Object}>}
   */
  async _preIndexChecks(force) {
    if (this.isIndexing) {
      log.warn("Indexing already in progress, skipping concurrent request");
      return { skip: true, result: { skipped: true, reason: "Indexing already in progress" } };
    }

    this.isIndexing = true;

    if (force) {
      log.info("Force reindex requested: clearing cache");
      this.cache.setVectorStore([]);
      this.changeDetector.clearAll();
    }

    log.info(`Starting optimized indexing in ${this.config.searchDirectory}...`);
    resetChunkingStats();

    return { skip: false };
  }

  /**
   * Discover all indexable files.
   * @private
   * @returns {Promise<string[]>}
   */
  async _discoverFiles() {
    // Parallel initialization: processor + file discovery
    const processorReadyPromise = this.ensureProcessorReady();
    const files = await this.fileDiscovery.discover();
    await processorReadyPromise;

    if (files.length === 0) {
      log.warn("No files found to index");
      this.progressReporter.complete("No files found to index");
      return [];
    }

    this.progressReporter.sendDiscoveryComplete(files.length);

    // Pre-download grammars in parallel
    const extensions = [...new Set(files.map(f => path.extname(f).slice(1).toLowerCase()))];
    await treeSitterPool.prefetchGrammarsForExtensions(extensions);

    return files;
  }

  /**
   * Detect which files need processing.
   * @private
   * @param {string[]} files - All discovered files
   * @param {boolean} force - Force reindex flag
   * @returns {Promise<{toProcess: Object[], unchanged: number, skipped: number}>}
   */
  async _detectFileChanges(files, force) {
    // Prune deleted/excluded files from cache
    if (!force) {
      this._pruneDeletedFiles(files);
    }

    // Filter to only changed files
    const toProcess = await this.changeDetector.filterChanged(files);
    const unchanged = files.length - toProcess.length;

    if (toProcess.length === 0) {
      log.info("All files unchanged, nothing to index");
      this.progressReporter.complete("All files up to date");
    } else {
      this.progressReporter.sendFilteringComplete(toProcess.length);
    }

    return { toProcess, unchanged, skipped: 0 };
  }

  /**
   * Process files in batches (renamed from _processFiles to avoid conflict).
   * @private
   * @param {Object[]} filesToProcess - Files to process
   * @param {number} batchSize - Batch size
   * @param {boolean} useWorkers - Whether to use worker threads
   * @returns {Promise<{totalChunks: number, processedFiles: number}>}
   */
  async _processFileBatches(filesToProcess, batchSize, useWorkers) {
    return this._processFiles(filesToProcess, batchSize, useWorkers);
  }

  /**
   * Post-processing after indexing.
   * @private
   * @param {number} startTime - Start timestamp
   * @param {number} totalChunks - Total chunks created
   * @param {boolean} useWorkers - Whether workers were used
   */
  async _postProcess(startTime, totalChunks, useWorkers) {
    // Cleanup workers if not keeping alive
    if (useWorkers && !this.keepWorkersAlive) {
      this.terminateWorkers();
    }

    const totalTime = ((Date.now() - startTime) / 1000).toFixed(1);
    this.progressReporter.send(100, 100, `Complete: ${totalChunks} chunks in ${totalTime}s`);

    // Log chunking stats
    this._logChunkingStats();

    // Save cache
    await this.cache.save();
  }

  /**
   * Build the result object.
   * @private
   * @param {number} processed - Number of files processed
   * @param {number} unchanged - Number of unchanged files
   * @param {number} skipped - Number of skipped files
   * @param {number} chunksCreated - Number of chunks created in this run
   * @param {number} startTime - Start timestamp
   * @param {string} [message] - Optional message
   * @returns {Object}
   */
  _buildResult(processed, unchanged, skipped, chunksCreated, startTime, message) {
    const vectorStore = this.cache.getVectorStore();
    const totalTime = ((Date.now() - startTime) / 1000).toFixed(1);
    const totalFiles = new Set(vectorStore.map(v => v.file)).size;
    const totalChunks = vectorStore.length;

    return {
      skipped: false,
      filesProcessed: processed,
      chunksCreated,
      totalFiles,
      totalChunks,
      duration: totalTime,
      message: message || `Indexed ${processed} files (${chunksCreated} chunks) in ${totalTime}s`
    };
  }

  /**
   * Set up file watcher for incremental indexing.
   */
  setupFileWatcher() {
    if (!this.config.watchFiles) return;

    // Maintain backward compatibility for tests
    this.pendingFileEvents = new Map();

    this.fileWatcher.start({
      onFileChange: async (filePath) => {
        await this.indexFile(filePath);
        this.cache.saveDebounced(2000);
      },
      onFileDelete: (filePath) => {
        this.cache.removeFileFromStore(filePath);
        this.changeDetector.deleteHash(filePath);
        this.cache.saveDebounced(2000);
      },
      shouldSkip: () => this.isIndexing
    }).then(() => {
      this.watcher = this.fileWatcher._subscription;
    });
  }

  /**
   * Prune deleted/excluded files from cache.
   * @private
   */
  _pruneDeletedFiles(currentFiles) {
    const currentFilesSet = new Set(currentFiles);
    const cachedFiles = this.changeDetector.getTrackedFiles();
    let prunedCount = 0;

    for (const cachedFile of cachedFiles) {
      if (!currentFilesSet.has(cachedFile)) {
        this.cache.removeFileFromStore(cachedFile);
        this.changeDetector.deletdeleteHash(cachedFile);
        prunedCount++;
      }
    }
    
    if (prunedCount > 0 && this.config.verbose) {
      log.info(`Pruned ${prunedCount} deleted/excluded files from index`);
    }
  }

  /**
   * Determine processing mode (GPU/workers/single-threaded).
   * @private
   */
  async _setupProcessingMode(totalFiles) {
    const configBatchSize = this.config.fileProcessingBatchSize || this.config.batchSize || 100;
    const adaptiveBatchSize = totalFiles > 10000 ? 512 :
                              totalFiles > 1000 ? 256 :
                              configBatchSize;

    const isGpuMode = this.config.device && this.config.device !== 'cpu';
    const deviceIsSafe = isWorkerCompatible(this.config.device || "cpu");
    const onnxThreading = this.config.numThreads !== undefined && this.config.numThreads !== 1;
    const useWorkers = deviceIsSafe && !onnxThreading && 
                       os.cpus().length > 1 && 
                       (this.config.workerThreads === "auto" || this.config.workerThreads > 1);
    
    if (isGpuMode) {
      log.info(`GPU mode (${this.config.device}) - using batched processor`);
    } else if (useWorkers) {
      await this.initializeWorkersOnce();
      log.info(`Multi-threaded mode: ${this.workerPool.workerCount} workers active`);
    } else if (onnxThreading) {
      log.info(`ONNX threading mode (${this.config.numThreads === 0 ? 'auto' : this.config.numThreads} threads)`);
    } else {
      log.info(`Single-threaded mode`);
    }

    return { adaptiveBatchSize, useWorkers };
  }

  /**
   * Process files in batches.
   * @private
   */
  async _processFiles(filesToProcess, batchSize, useWorkers) {
    let totalChunks = 0;
    let processedFiles = 0;
    let discoveredChunks = 0;

    const progress = new ProgressBar('Indexer', { debounceMs: 500 });
    progress.start({ 
      totalFiles: filesToProcess.length, 
      totalChunks: 0,
      filesProcessed: 0,
      chunksProcessed: 0,
      currentFile: 'Starting...'
    });

    log.info(`Processing ${filesToProcess.length} files (batch size: ${batchSize})`);

    for (let i = 0; i < filesToProcess.length; i += batchSize) {
      // Check for abort before processing each batch
      this.#checkAborted();

      const batch = filesToProcess.slice(i, i + batchSize);
      const allChunks = await this._chunkBatch(batch);
      
      discoveredChunks = Math.max(discoveredChunks, progress.chunksProcessed + allChunks.length);

      // Process chunks
      let results;
      if (useWorkers && this.workerPool.isAvailable) {
        results = await this.workerPool.processChunks(allChunks, this.processor);
      } else {
        results = await this.processor.processChunks(allChunks);
      }
      
      // Track that workers were used in this run
      this._useWorkersInCurrentRun = useWorkers;

      // Store results
      totalChunks += this._storeResults(results, allChunks);
      processedFiles += batch.length;

      // Update progress
      discoveredChunks = Math.max(discoveredChunks, totalChunks);
      progress.update({
        filesProcessed: processedFiles,
        chunksProcessed: totalChunks,
        totalChunks: discoveredChunks,
        currentFile: 'Processing...'
      });
      
      this.progressReporter.sendIndexingProgress(processedFiles, filesToProcess.length);
    }

    progress.update({ filesProcessed: filesToProcess.length, chunksProcessed: totalChunks, totalChunks });
    progress.render();
    progress.complete(`Indexed ${filesToProcess.length} files, ${totalChunks} chunks`);

    return { totalChunks, processedFiles };
  }

  /**
   * Generate chunks for a batch of files.
   * @private
   * @returns {Promise<Array>}
   */
  async _chunkBatch(batch) {
    // Remove files from cache first (must be sequential for consistency)
    for (const { file } of batch) {
      this.cache.removeFileFromStore(file);
    }
    
    // Parallel chunking with concurrency limit
    const limit = pLimit(CHUNK_CONCURRENCY);
    
    const chunkResults = await Promise.all(
      batch.map(({ file, content, hash }) =>
        limit(async () => {
          const chunks = await smartChunk(content, file, this.config);
          return chunks.map(chunk => ({
            file,
            text: chunk.text,
            startLine: chunk.startLine,
            endLine: chunk.endLine,
            hash
          }));
        })
      )
    );
    
    return chunkResults.flat();
  }

  /**
   * Store embedding results in cache.
   * @private
   */
  _storeResults(results, allChunks) {
    // Pre-build file → hash map for O(1) lookup
    const fileToHash = new Map();
    for (const chunk of allChunks) {
      if (!fileToHash.has(chunk.file)) {
        fileToHash.set(chunk.file, chunk.hash);
      }
    }

    const fileHashes = new Map();
    let storedCount = 0;

    for (const result of results) {
      if (result.success) {
        this.cache.addToStore({
          file: result.file,
          startLine: result.startLine,
          endLine: result.endLine,
          content: result.content,
          vector: result.vector,
          norm: result.norm
        });
        storedCount++;
      }
      const hash = fileToHash.get(result.file);
      if (hash) {
        fileHashes.set(result.file, hash);
      }
    }

    this.changeDetector.updateHashes(fileHashes);

    return storedCount;
  }

  /**
   * Log chunking statistics showing tree-sitter vs regex usage
   * @private
   */
  _logChunkingStats() {
    const stats = getChunkingStats();
    const total = stats.treeSitter.total + stats.regex.total;
    
    if (total === 0) return;

    const tsPercent = ((stats.treeSitter.total / total) * 100).toFixed(1);
    
    // Log summary
    log.info(`Chunking stats: Tree-sitter: ${stats.treeSitter.total}/${total} files (${tsPercent}%), Regex: ${stats.regex.total}/${total}`);
    
    // Log by language if verbose
    if (this.config.verbose) {
      // Tree-sitter languages
      const tsLangs = Object.entries(stats.treeSitter.byExt)
        .map(([ext, count]) => `${ext}:${count}`)
        .join(', ');
      if (tsLangs) {
        log.info(`[Chunking] Tree-sitter langs: ${tsLangs}`);
      }
      
      // Regex fallback languages
      const regexLangs = Object.entries(stats.regex.byExt)
        .map(([ext, count]) => `${ext}:${count}`)
        .join(', ');
      if (regexLangs) {
        log.info(`[Chunking] Regex fallback: ${regexLangs}`);
      }
    }
  }
}
