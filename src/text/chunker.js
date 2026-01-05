/**
 * Smart Chunker
 * 
 * Intelligent text chunking with tree-sitter AST support and regex fallback.
 * Uses AST parsing for accurate function/class extraction, falls back to
 * regex-based chunking when AST is unavailable.
 */

import path from "path";
import { estimateTokens, getChunkingParams } from "./tokenizer.js";
import { getChunkingPattern } from "./patterns/chunking-patterns.js";
import { astChunk } from "./ast-chunker.js";
import { createLogger } from "../utils/logger.js";
import { CHUNKING_SPLIT_THRESHOLD, CHUNKING_HEADER_LINES, CHUNKING_MAX_IMPORTS } from "../core/constants.js";

const log = createLogger('Chunker');

// Chunking constants
const MIN_LINES_BEFORE_SPLIT = 3;   // Minimum lines before allowing a natural boundary split
const MIN_CHUNK_LENGTH = 20;        // Minimum trimmed chunk length to be considered valid

// Chunking statistics tracker
const chunkingStats = {
  treeSitter: { total: 0, byExt: {} },
  regex: { total: 0, byExt: {} },
  reset() {
    this.treeSitter = { total: 0, byExt: {} };
    this.regex = { total: 0, byExt: {} };
  }
};

/**
 * Get current chunking stats
 * @returns {{treeSitter: {total: number, byExt: Object}, regex: {total: number, byExt: Object}}}
 */
export function getChunkingStats() {
  // Deep copy to prevent external mutation
  return {
    treeSitter: { 
      total: chunkingStats.treeSitter.total, 
      byExt: { ...chunkingStats.treeSitter.byExt }
    },
    regex: { 
      total: chunkingStats.regex.total, 
      byExt: { ...chunkingStats.regex.byExt }
    }
  };
}

/**
 * Reset chunking stats (call before indexing)
 */
export function resetChunkingStats() {
  chunkingStats.reset();
}

/**
 * Smart chunking with tree-sitter AST (preferred) or regex fallback
 * 
 * @param {string} content - File content to chunk
 * @param {string} file - File path (for language detection)
 * @param {object} config - Configuration object with embeddingModel
 * @returns {Promise<Array<{text: string, startLine: number, endLine: number, tokenCount: number, symbolName?: string, symbolType?: string}>>}
 */
export async function smartChunk(content, file, config) {
  const ext = path.extname(file).slice(1).toLowerCase();
  const { targetTokens } = getChunkingParams(config.embeddingModel);

  // Try AST-based chunking first (more accurate)
  try {
    const astChunks = await astChunk(content, ext, { targetTokens });

    if (astChunks && astChunks.length > 0) {
      // Track tree-sitter usage
      chunkingStats.treeSitter.total++;
      chunkingStats.treeSitter.byExt[ext] = (chunkingStats.treeSitter.byExt[ext] || 0) + 1;
      
      // Add context enrichment
      return astChunks.map(chunk => enrichChunkWithContext(chunk, file, content));
    }
  } catch (err) {
    // AST chunking failed, log for debugging and fall through to regex
    if (process.env.DEBUG) {
      log.debug(`AST failed for ${file}: ${err.message}`);
    }
  }

  // Track regex fallback usage
  chunkingStats.regex.total++;
  chunkingStats.regex.byExt[ext] = (chunkingStats.regex.byExt[ext] || 0) + 1;

  // Fallback to regex-based chunking
  return regexChunk(content, file, config);
}

/**
 * Enrich chunk with contextual information for improved semantic search
 * @private
 */
function enrichChunkWithContext(chunk, file, content) {
  const contextLines = [];

  // File context
  const basename = path.basename(file);
  contextLines.push(`// File: ${basename}`);

  // Extract imports (first CHUNKING_HEADER_LINES lines)
  const headerLines = content.split("\n").slice(0, CHUNKING_HEADER_LINES);
  const imports = headerLines
    .filter(line => /^(import|from|require|use|using|package|#include)/.test(line.trim()))
    .slice(0, CHUNKING_MAX_IMPORTS);

  if (imports.length > 0) {
    imports.forEach(i => contextLines.push(`// ${i.trim()}`));
  }

  // Parent class/function context (for methods inside classes)
  if (chunk.parentName && chunk.parentType) {
    const parentDesc = chunk.parentType.replace(/_/g, " ");
    contextLines.push(`// In ${parentDesc}: ${chunk.parentName}`);
  }

  // Symbol info with signature if available
  if (chunk.symbolName && chunk.symbolName !== "anonymous") {
    if (chunk.signature) {
      contextLines.push(`// ${chunk.signature}`);
    } else {
      contextLines.push(`// ${chunk.symbolType}: ${chunk.symbolName}`);
    }
  }

  // Add docstring summary (first 2 lines only to keep context compact)
  if (chunk.docComment) {
    const docLines = chunk.docComment.split("\n").slice(0, 2);
    const docSummary = docLines.map(l => `// ${l.trim()}`).join("\n");
    contextLines.push(docSummary);
  }

  const contextHeader = contextLines.join("\n");

  return {
    ...chunk,
    text: contextHeader + "\n\n" + chunk.text,
    rawText: chunk.text,
    // Preserve enhanced metadata for diagnostics
    hasParentContext: !!chunk.parentName,
    hasDocComment: !!chunk.docComment,
    hasSignature: !!chunk.signature
  };
}

/**
 * Regex-based chunking (fallback when AST unavailable)
 * Tries to split by function/class boundaries while respecting token limits
 * 
 * @param {string} content - File content to chunk
 * @param {string} file - File path (for language detection)
 * @param {object} config - Configuration object with embeddingModel
 * @returns {Array<{text: string, startLine: number, endLine: number, tokenCount: number}>}
 * @private
 */
function regexChunk(content, file, config) {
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
    const shouldSplit = wouldExceedLimit || (isNaturalBoundary && currentTokenCount > targetTokens * CHUNKING_SPLIT_THRESHOLD);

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

// Export regexChunk for testing
export { regexChunk };
