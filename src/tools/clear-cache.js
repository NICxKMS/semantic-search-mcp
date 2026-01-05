import fs from 'fs/promises';
import path from 'path';
import { cacheLog as log } from '../utils/logger.js';

/**
 * Cache clearing utility
 * @param {object} processor - Unused, accepted for consistent tool handler API signature
 * @param {object} cache - EmbeddingsCache instance
 * @param {object} config - Configuration object
 * @param {object} indexer - CodebaseIndexer instance to check indexing status
 */
export class CacheClearer {
  constructor(processor, cache, config, indexer) {
    // processor not used here but accepted for API consistency
    this.cache = cache;
    this.config = config;
    this.indexer = indexer;
    this.isClearing = false;
  }

  async execute() {
    // Check if indexing is in progress
    if (this.indexer && this.indexer.isIndexing) {
      throw new Error("Cannot clear cache while indexing is in progress. Please wait for indexing to complete.");
    }

    // Wait for any pending save to complete (race condition prevention)
    if (this.cache.isSaving || this.cache.pendingSave) {
      await this.cache.flushPendingSave();
      // Wait a small amount for isSaving to clear after flush
      let retries = 10;
      while (this.cache.isSaving && retries > 0) {
        await new Promise(resolve => setTimeout(resolve, 50));
        retries--;
      }
    }

    // Check if a clear operation is already in progress (prevent concurrent clears)
    if (this.isClearing) {
      throw new Error("Cache clear operation already in progress. Please wait for it to complete.");
    }

    this.isClearing = true;

    try {
      // Clean up optimized model files before clearing the main cache
      const deletedOptimizedModels = await this.cleanupOptimizedModels();
      
      await this.cache.clear();
      
      const message = deletedOptimizedModels > 0
        ? `Cache cleared successfully (including ${deletedOptimizedModels} optimized model file(s)). Next indexing will be a full rebuild.`
        : `Cache cleared successfully. Next indexing will be a full rebuild.`;
      
      return {
        success: true,
        message,
        cacheDirectory: this.config.cacheDirectory,
        deletedOptimizedModels
      };
    } finally {
      this.isClearing = false;
    }
  }

  /**
   * Clean up optimized ONNX model files from the cache directory
   * These files are created by ONNX Runtime when optimizedModelFilePath is set
   * @returns {Promise<number>} Number of deleted optimized model files
   */
  async cleanupOptimizedModels() {
    const cacheDir = this.config.cacheDirectory;
    let deletedCount = 0;
    
    try {
      // Check if cache directory exists
      await fs.access(cacheDir);
      
      // Read directory contents
      const files = await fs.readdir(cacheDir);
      
      // Find and delete optimized model files
      // Pattern: model_optimized_*.onnx (e.g., model_optimized_all-MiniLM-L6-v2_dml_fp16.onnx)
      for (const file of files) {
        if (file.startsWith('model_optimized_') && file.endsWith('.onnx')) {
          const filePath = path.join(cacheDir, file);
          try {
            await fs.unlink(filePath);
            deletedCount++;
            if (log) {
              log.info(`Deleted optimized model: ${file}`);
            }
          } catch (unlinkError) {
            // Log but don't fail if we can't delete a specific file
            if (log) {
              log.warn(`Failed to delete optimized model ${file}: ${unlinkError.message}`);
            }
          }
        }
      }
    } catch (error) {
      // Directory doesn't exist or other access error - that's fine
      if (error.code !== 'ENOENT') {
        if (log) {
          log.warn(`Error accessing cache directory for optimized model cleanup: ${error.message}`);
        }
      }
    }
    
    return deletedCount;
  }
}

export function getToolDefinition() {
  return {
    name: "c_clear_cache",
    description: "Clears the embeddings cache, forcing a complete reindex on next search or manual index operation. Useful when encountering cache corruption or after major codebase changes.",
    inputSchema: {
      type: "object",
      properties: {}
    },
    annotations: {
      title: "Clear Embeddings Cache",
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: true,
      openWorldHint: false
    }
  };
}

export async function handleToolCall(request, cacheClearer) {
  try {
    const result = await cacheClearer.execute();
    return {
      content: [{
        type: "text",
        text: `${result.message}\n\nCache directory: ${result.cacheDirectory}`
      }]
    };
  } catch (error) {
    return {
      content: [{
        type: "text",
        text: `Failed to clear cache: ${error.message}`
      }]
    };
  }
}
