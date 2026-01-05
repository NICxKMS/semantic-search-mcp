/**
 * File Watcher Module
 * 
 * Watches file system for changes and triggers incremental indexing.
 * Uses @parcel/watcher for native C++ performance with debouncing.
 */

import watcher from "@parcel/watcher";
import path from "path";
import ignore from "ignore";
import { indexerLog as log } from "../utils/logger.js";

/**
 * Watches a directory for file changes with debounced event handling.
 * Integrates with @parcel/watcher for native performance.
 */
export class FileWatcher {
  /** @type {AbortController|null} */
  #abortController = null;

  /**
   * @param {Object} config - Configuration object
   * @param {string} config.searchDirectory - Directory to watch
   * @param {Array<string>} config.fileExtensions - Extensions to watch
   * @param {Array<string>} [config.excludePatterns] - Patterns to exclude
   * @param {boolean} [config.verbose] - Enable verbose logging
   */
  constructor(config) {
    this.config = config;
    this._subscription = null;
    this._active = false;
    this._error = null;
    this._pendingEvents = new Map();
    this._validExtensions = new Set(config.fileExtensions.map(ext => `.${ext}`));
    this._ig = ignore().add(config.excludePatterns || []);
  }

  /**
   * Check if the watcher is currently active.
   * @returns {boolean}
   */
  get isActive() {
    return this._active;
  }

  /**
   * Get the last error that occurred, if any.
   * @returns {string|null}
   */
  get lastError() {
    return this._error;
  }

  /**
   * Start watching for file changes.
   * 
   * @param {Object} handlers - Event handlers
   * @param {Function} handlers.onFileChange - Called when file is created/updated (filePath, eventType)
   * @param {Function} handlers.onFileDelete - Called when file is deleted (filePath)
   * @param {Function} [handlers.shouldSkip] - Optional predicate to skip events (returns boolean)
   * @returns {Promise<void>}
   */
  async start(handlers) {
    const { onFileChange, onFileDelete, shouldSkip } = handlers;

    // Initialize abort controller for clean cancellation
    this.#abortController = new AbortController();
    const { signal } = this.#abortController;

    // Debounced handler to batch rapid file changes
    const handleFileChange = (filePath, eventType) => {
      // Clear existing debounce timer for this file
      if (this._pendingEvents.has(filePath)) {
        clearTimeout(this._pendingEvents.get(filePath));
      }
      
      // Debounce 300ms to batch rapid saves
      this._pendingEvents.set(filePath, setTimeout(async () => {
        this._pendingEvents.delete(filePath);
        
        // Skip if aborted
        if (signal.aborted) return;
        
        // Skip if caller says to skip (e.g., full indexing in progress)
        if (shouldSkip && shouldSkip()) {
          if (this.config.verbose) {
            const relativePath = path.relative(this.config.searchDirectory, filePath);
            log.debug(`Skipping file change during indexAll: ${relativePath}`);
          }
          return;
        }
        
        const relativePath = path.relative(this.config.searchDirectory, filePath);
        log.info(`File ${eventType}: ${relativePath}`);
        await onFileChange(filePath);
      }, 300));
    };

    try {
      // @parcel/watcher is native C++ - instant startup, no initial scan blocking
      const subscription = await watcher.subscribe(
        this.config.searchDirectory, 
        (err, events) => {
          if (err) {
            this._error = err.message;
            log.error(`File watcher error: ${err.message}`);
            return;
          }
          
          for (const event of events) {
            const filePath = event.path;
            const ext = path.extname(filePath);
            
            // Skip files with non-matching extensions
            if (!this._validExtensions.has(ext)) continue;
            
            // Get relative path for ignore matching
            const relativePath = path.relative(this.config.searchDirectory, filePath);
            
            // Skip ignored paths
            if (this._ig.ignores(relativePath)) continue;
            
            if (event.type === 'create' || event.type === 'update') {
              handleFileChange(filePath, event.type === 'create' ? 'added' : 'changed');
            } else if (event.type === 'delete') {
              log.info(`File deleted: ${relativePath}`);
              onFileDelete(filePath);
            }
          }
        },
        {
          // Ignore patterns as globs
          ignore: this.config.excludePatterns || []
        }
      );

      this._subscription = subscription;
      this._active = true;
      this._error = null;
      log.info("File watcher enabled for incremental indexing");
    } catch (err) {
      this._active = false;
      this._error = err.message;
      log.error(`Failed to start file watcher: ${err.message}`);
    }
  }

  /**
   * Stop watching for file changes and clean up resources.
   * @returns {Promise<void>}
   */
  async stop() {
    // Abort any pending operations
    if (this.#abortController) {
      this.#abortController.abort();
      this.#abortController = null;
    }

    // Clear all pending debounce timers
    for (const timeout of this._pendingEvents.values()) {
      clearTimeout(timeout);
    }
    this._pendingEvents.clear();

    // Unsubscribe from watcher
    if (this._subscription) {
      try {
        await this._subscription.unsubscribe();
      } catch (err) {
        log.error(`Error stopping file watcher: ${err.message}`);
      }
      this._subscription = null;
    }

    this._active = false;
    log.info("File watcher stopped");
  }
}
