/**
 * MCP Tool definitions for codebase indexing.
 * Extracted from indexer.js for better separation of concerns.
 * 
 * @module tools/index-tool
 */

/**
 * MCP Tool definition for indexing.
 * @returns {Object} Tool definition
 */
export function getToolDefinition() {
  return {
    name: "index_codebase",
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

/**
 * Handle MCP tool call for indexing.
 * @param {Object} request - MCP request
 * @param {Object} indexer - CodebaseIndexer instance
 * @returns {Promise<Object>} MCP response
 */
export async function handleToolCall(request, indexer) {
  const force = request.params.arguments?.force || false;
  const result = await indexer.indexAll(force);
  
  if (result?.skipped) {
    return {
      content: [{
        type: "text",
        text: `Indexing skipped: ${result.reason}\n\nPlease wait for the current indexing operation to complete before requesting another reindex.`
      }]
    };
  }
  
  const vectorStore = indexer.cache.getVectorStore();
  const activeVectors = vectorStore.filter(v => v !== null);
  const stats = {
    totalChunks: result?.totalChunks ?? activeVectors.length,
    totalFiles: result?.totalFiles ?? new Set(activeVectors.map(v => v.file)).size,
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
