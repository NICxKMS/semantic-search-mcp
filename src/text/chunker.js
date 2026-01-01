/**
 * Smart Chunker
 * 
 * Intelligent text chunking that respects code boundaries.
 * Splits code at natural function/class boundaries while respecting token limits.
 */

import path from "path";
import { estimateTokens, getChunkingParams } from "./tokenizer.js";
import { getChunkingPattern } from "./patterns/chunking-patterns.js";

// Chunking constants
const MIN_LINES_BEFORE_SPLIT = 3;   // Minimum lines before allowing a natural boundary split
const MIN_CHUNK_LENGTH = 20;        // Minimum trimmed chunk length to be considered valid

/**
 * Intelligent chunking with token limit awareness
 * Tries to split by function/class boundaries while respecting token limits
 * 
 * @param {string} content - File content to chunk
 * @param {string} file - File path (for language detection)
 * @param {object} config - Configuration object with embeddingModel
 * @returns {Array<{text: string, startLine: number, endLine: number, tokenCount: number}>}
 */
export function smartChunk(content, file, config) {
  const lines = content.split("\n");
  const chunks = [];
  const ext = path.extname(file);
  
  // Get model-specific chunking parameters
  const { targetTokens, overlapTokens } = getChunkingParams(config.embeddingModel);
  
  const langPattern = getChunkingPattern(ext.slice(1));

  let currentChunk = [];
  let chunkStartLine = 0;
  let currentTokenCount = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const lineTokens = estimateTokens(line);
    
    // Check if adding this line would exceed token limit
    const wouldExceedLimit = (currentTokenCount + lineTokens) > targetTokens;
    
    // Check if this is a good split point (function/class boundary)
    const isNaturalBoundary = 
      langPattern.test(line.trim()) && 
      currentChunk.length > MIN_LINES_BEFORE_SPLIT;
    
    // Split if we exceed limit OR at a good split point when near limit
    const shouldSplit = wouldExceedLimit || (isNaturalBoundary && currentTokenCount > targetTokens * 0.6);

    if (shouldSplit && currentChunk.length > 0) {
      const chunkText = currentChunk.join("\n");
      if (chunkText.trim().length > MIN_CHUNK_LENGTH) {
        chunks.push({
          text: chunkText,
          startLine: chunkStartLine + 1,
          endLine: i,
          tokenCount: currentTokenCount
        });
      }
      
      // === CONDITIONAL OVERLAP ===
      // Only add overlap when forced to split at token limit (no natural boundary)
      // Natural boundaries (function/class start) don't need overlap
      let overlapLines = [];
      let overlapTokensCount = 0;
      
      if (!isNaturalBoundary && wouldExceedLimit) {
        // Forced split - add overlap for context continuity
        for (let j = currentChunk.length - 1; j >= 0 && overlapTokensCount < overlapTokens; j--) {
          const lineT = estimateTokens(currentChunk[j]);
          if (overlapTokensCount + lineT <= overlapTokens) {
            overlapLines.unshift(currentChunk[j]);
            overlapTokensCount += lineT;
          } else {
            break;
          }
        }
      }
      // If natural boundary: no overlap (clean break at function/class start)
      
      currentChunk = overlapLines;
      currentTokenCount = overlapTokensCount;
      chunkStartLine = i - overlapLines.length;
    }

    currentChunk.push(line);
    currentTokenCount += lineTokens;
  }

  // Add remaining chunk
  if (currentChunk.length > 0) {
    const chunkText = currentChunk.join("\n");
    if (chunkText.trim().length > MIN_CHUNK_LENGTH) {
      chunks.push({
        text: chunkText,
        startLine: chunkStartLine + 1,
        endLine: lines.length,
        tokenCount: currentTokenCount
      });
    }
  }

  return chunks;
}
