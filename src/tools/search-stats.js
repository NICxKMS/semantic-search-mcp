import path from "path";

/**
 * Search Stats Feature
 * 
 * Provides diagnostic information about the indexed codebase,
 * search configuration, and performance metrics.
 */

export class SearchStats {
  constructor(cache, config) {
    this.cache = cache;
    this.config = config;
  }

  getStats() {
    const vectorStore = this.cache.getVectorStore();
    const fileHashes = this.cache.fileHashes;
    
    // Calculate file distribution
    const fileStats = new Map();
    const extensionStats = new Map();
    
    for (const chunk of vectorStore) {
      // Count chunks per file
      const fileName = path.basename(chunk.file);
      fileStats.set(chunk.file, (fileStats.get(chunk.file) || 0) + 1);
      
      // Count chunks per extension
      const ext = path.extname(chunk.file).slice(1) || 'no-ext';
      extensionStats.set(ext, (extensionStats.get(ext) || 0) + 1);
    }
    
    // Top files by chunk count
    const topFiles = Array.from(fileStats.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
      .map(([file, count]) => ({
        file: path.relative(this.config.searchDirectory, file),
        chunks: count
      }));
    
    // Extension distribution
    const extensions = Array.from(extensionStats.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([ext, count]) => ({ ext, chunks: count }));
    
    // Memory estimate (Float32Array = 4 bytes per float, 768 dimensions typical)
    const vectorDimensions = vectorStore[0]?.vector?.length || 768;
    const vectorMemoryBytes = vectorStore.length * vectorDimensions * 4;
    const vectorMemoryMB = (vectorMemoryBytes / 1024 / 1024).toFixed(2);
    
    return {
      totalChunks: vectorStore.length,
      totalFiles: fileStats.size,
      indexedFilesCount: fileHashes.size,
      vectorDimensions,
      estimatedMemoryMB: vectorMemoryMB,
      topFiles,
      extensions,
      config: {
        embeddingModel: this.config.embeddingModel,
        device: this.config.device,
        maxResults: this.config.maxResults,
        semanticWeight: this.config.semanticWeight,
        exactMatchBoost: this.config.exactMatchBoost
      }
    };
  }

  formatStats(stats) {
    let output = `# Codebase Index Statistics\n\n`;
    
    output += `## Overview\n`;
    output += `| Metric | Value |\n`;
    output += `|--------|-------|\n`;
    output += `| Total Chunks | ${stats.totalChunks.toLocaleString()} |\n`;
    output += `| Total Files | ${stats.totalFiles.toLocaleString()} |\n`;
    output += `| Vector Dimensions | ${stats.vectorDimensions} |\n`;
    output += `| Estimated Memory | ${stats.estimatedMemoryMB} MB |\n\n`;
    
    output += `## File Types\n`;
    output += `| Extension | Chunks |\n`;
    output += `|-----------|--------|\n`;
    for (const { ext, chunks } of stats.extensions.slice(0, 10)) {
      output += `| .${ext} | ${chunks.toLocaleString()} |\n`;
    }
    output += `\n`;
    
    output += `## Largest Files (by chunks)\n`;
    output += `| File | Chunks |\n`;
    output += `|------|--------|\n`;
    for (const { file, chunks } of stats.topFiles) {
      output += `| \`${file}\` | ${chunks} |\n`;
    }
    output += `\n`;
    
    output += `## Configuration\n`;
    output += `| Setting | Value |\n`;
    output += `|---------|-------|\n`;
    output += `| Model | ${stats.config.embeddingModel} |\n`;
    output += `| Device | ${stats.config.device} |\n`;
    output += `| Max Results | ${stats.config.maxResults} |\n`;
    output += `| Semantic Weight | ${stats.config.semanticWeight} |\n`;
    output += `| Exact Match Boost | ${stats.config.exactMatchBoost}x |\n`;
    
    return output;
  }
}

// MCP Tool definition
export function getToolDefinition(config) {
  return {
    name: "search_stats",
    description: "Returns statistics about the indexed codebase including chunk counts, file distribution, memory usage, and current configuration. Useful for debugging and understanding search behavior.",
    inputSchema: {
      type: "object",
      properties: {},
      required: []
    },
    annotations: {
      title: "Search Statistics",
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false
    }
  };
}

// Tool handler
export async function handleToolCall(request, searchStats) {
  const stats = searchStats.getStats();
  const formattedText = searchStats.formatStats(stats);
  
  return {
    content: [{ type: "text", text: formattedText }]
  };
}
