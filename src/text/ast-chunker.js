/**
 * AST Chunker
 * 
 * Extracts semantic chunks from code using tree-sitter AST parsing.
 * Identifies functions, classes, methods and other structural elements.
 */

import { treeSitterPool, LANG_FAMILY } from "./tree-sitter-pool.js";
import { estimateTokens } from "./tokenizer.js";
import { createLogger } from "../utils/logger.js";

const log = createLogger('ASTChunker');

/**
 * Extract chunks from code using tree-sitter AST
 * 
 * @param {string} code - Source code
 * @param {string} ext - File extension (without dot)
 * @param {object} options - Chunking options
 * @returns {Promise<Array<{text: string, startLine: number, endLine: number, symbolName: string, symbolType: string, tokenCount: number}>|null>}
 */
export async function astChunk(code, ext, options = {}) {
  const { targetTokens = 400 } = options;

  // Check if language supported
  if (!treeSitterPool.isSupported(ext)) {
    return null; // Signal to use fallback
  }

  // Get parser - this will trigger background download if grammar missing
  let parser;
  try {
    parser = await treeSitterPool.getParser(ext);
  } catch (err) {
    log.debug(`Parser init failed for .${ext}: ${err.message}`);
    return null;
  }

  if (!parser) {
    return null; // Signal to use fallback (grammar downloading in background)
  }

  const chunkNodeTypes = treeSitterPool.getChunkNodeTypes(ext);
  if (chunkNodeTypes.size === 0) {
    return null;
  }

  // Parse the code
  let tree;
  try {
    tree = parser.parse(code);
  } catch (err) {
    log.debug(`Parse failed for .${ext}: ${err.message}`);
    return null;
  }

  if (!tree || !tree.rootNode) {
    return null;
  }

  try {
    const chunks = [];
    const family = treeSitterPool.getLanguageFamily(ext);

    // Walk AST and extract chunks (with depth limit to prevent stack overflow)
    walkTree(tree.rootNode, code, chunkNodeTypes, chunks, family, 0);

    // If no chunks found, return null to trigger fallback
    if (chunks.length === 0) {
      return null;
    }

    // Post-process: split oversized, merge tiny
    return postProcessChunks(chunks, targetTokens);
  } finally {
    // CRITICAL: Free WASM memory to prevent memory leak
    // Tree-sitter requires explicit delete() call
    tree.delete();
  }
}

/**
 * Recursively walk tree and extract chunk nodes
 * @param {number} depth - Current recursion depth (for stack overflow protection)
 * @private
 */
const MAX_AST_DEPTH = 500; // Prevent stack overflow on deeply nested code

function walkTree(node, code, chunkNodeTypes, chunks, family, depth = 0) {
  if (!node) return;
  
  // Prevent stack overflow on deeply nested AST
  if (depth > MAX_AST_DEPTH) {
    return;
  }

  // Check if this node is a chunk boundary
  if (chunkNodeTypes.has(node.type)) {
    const chunk = extractChunk(node, code, family);
    if (chunk) {
      chunks.push(chunk);
    }
    // Don't recurse into children — we got the whole function/class
    return;
  }

  // Recurse into children with incremented depth
  for (let i = 0; i < node.childCount; i++) {
    walkTree(node.child(i), code, chunkNodeTypes, chunks, family, depth + 1);
  }
}

/**
 * Extract a chunk from an AST node with enhanced context
 * @private
 */
function extractChunk(node, code, family) {
  // Get position info
  const startPos = node.startPosition;
  const endPos = node.endPosition;
  
  if (!startPos || !endPos) return null;

  const startLine = startPos.row + 1; // 1-indexed
  const endLine = endPos.row + 1;
  const text = code.slice(node.startIndex, node.endIndex);

  // Skip tiny chunks (likely empty or trivial)
  if (text.trim().length < 20) return null;

  // Extract symbol name
  const symbolName = extractSymbolName(node, family);
  
  // Extract parent class/function context
  const parentContext = extractParentContext(node, family);
  
  // Extract preceding doc comment
  const docComment = extractDocComment(node, code);
  
  // Extract type signature for typed languages
  const signature = extractSignature(node, family);

  return {
    text,
    startLine,
    endLine,
    symbolName: symbolName || "anonymous",
    symbolType: node.type,
    tokenCount: estimateTokens(text),
    // Enhanced context fields
    parentName: parentContext.name,
    parentType: parentContext.type,
    docComment: docComment,
    signature: signature
  };
}

/**
 * Extract parent class/function context for nested methods
 * @private
 */
const MAX_PARENT_ITERATIONS = 100; // Prevent infinite loop on malformed AST

function extractParentContext(node, family) {
  const result = { name: null, type: null };
  
  if (!node.parent) return result;
  
  // Walk up to find enclosing class or function
  let current = node.parent;
  let iterations = 0;
  
  while (current && iterations < MAX_PARENT_ITERATIONS) {
    iterations++;
    const type = current.type;
    
    // Check for class-like containers
    if (type === "class_declaration" || 
        type === "class_definition" ||
        type === "class_specifier" ||
        type === "impl_item" ||
        type === "interface_declaration") {
      result.type = type;
      result.name = extractSymbolName(current, family);
      break;
    }
    
    // Check for function-like containers (for nested functions)
    if (type === "function_declaration" ||
        type === "function_definition" ||
        type === "method_declaration" ||
        type === "method_definition") {
      // Only capture if we're looking at a nested function
      if (node.type !== type) {
        result.type = type;
        result.name = extractSymbolName(current, family);
      }
      break;
    }
    
    current = current.parent;
  }
  
  return result;
}

/**
 * Extract preceding doc comment (JSDoc, docstring, etc.)
 * @private
 */
function extractDocComment(node, code) {
  if (!node.parent) return null;
  
  // Find this node's index in parent's children
  let nodeIndex = -1;
  for (let i = 0; i < node.parent.childCount; i++) {
    if (node.parent.child(i) === node) {
      nodeIndex = i;
      break;
    }
  }
  
  if (nodeIndex <= 0) return null;
  
  // Check preceding sibling for comment
  const prevSibling = node.parent.child(nodeIndex - 1);
  if (!prevSibling) return null;
  
  const prevType = prevSibling.type;
  
  // Common doc comment node types
  if (prevType === "comment" ||
      prevType === "block_comment" ||
      prevType === "line_comment" ||
      prevType === "documentation_comment" ||
      prevType === "string" ||  // Python docstrings
      prevType === "expression_statement") {  // Python docstrings are often expression_statements
    
    const commentText = code.slice(prevSibling.startIndex, prevSibling.endIndex);
    
    // Only return if it looks like a doc comment
    if (commentText.startsWith("/**") ||  // JSDoc
        commentText.startsWith("'''") ||  // Python docstring
        commentText.startsWith('"""') ||  // Python docstring
        commentText.startsWith("///") ||  // Rust doc
        commentText.startsWith("//!") ||  // Rust crate doc
        commentText.includes("@param") ||
        commentText.includes("@returns") ||
        commentText.includes(":param") ||
        commentText.includes(":return")) {
      // Truncate long doc comments
      return commentText.length > 500 
        ? commentText.slice(0, 500) + "..." 
        : commentText;
    }
  }
  
  return null;
}

/**
 * Extract function/method signature (for typed languages)
 * @private
 */
function extractSignature(node, family) {
  // Only extract signatures for typed languages
  if (!["typescript", "java", "go", "rust", "cpp"].includes(family)) {
    return null;
  }
  
  // For function_declaration/method_declaration, get the first line as signature
  const nodeText = node.text;
  if (!nodeText) return null;
  
  // Find first line that ends with { or : (function signature line)
  const lines = nodeText.split("\n");
  const signatureLine = lines[0];
  
  // Clean up and return if it looks like a signature
  if (signatureLine && signatureLine.length > 5 && signatureLine.length < 200) {
    // Remove trailing { and whitespace
    return signatureLine.replace(/\s*\{?\s*$/, "").trim();
  }
  
  return null;
}

/**
 * Extract symbol name from node based on language
 * @private
 */
function extractSymbolName(node, family) {
  // Pattern 1: node.childForFieldName('name') 
  // Works for most languages
  try {
    const nameNode = node.childForFieldName("name");
    if (nameNode && nameNode.text) {
      return nameNode.text;
    }
  } catch {
    // childForFieldName not supported
  }

  // Pattern 2: First identifier child
  for (let i = 0; i < node.childCount; i++) {
    const child = node.child(i);
    if (!child) continue;
    
    const childType = child.type;
    if (childType === "identifier" || 
        childType === "property_identifier" ||
        childType === "type_identifier") {
      return child.text;
    }
  }

  // Pattern 3: Look for parent variable_declarator (arrow functions)
  if (node.parent) {
    const parentType = node.parent.type;
    if (parentType === "variable_declarator" || 
        parentType === "lexical_declaration") {
      try {
        const varName = node.parent.childForFieldName("name");
        if (varName && varName.text) return varName.text;
      } catch {
        // childForFieldName not supported
      }
      
      // Try first identifier in parent
      for (let i = 0; i < node.parent.childCount; i++) {
        const sibling = node.parent.child(i);
        if (sibling && sibling.type === "identifier") {
          return sibling.text;
        }
      }
    }
  }

  // Pattern 4: For markdown headings, extract heading content
  if (family === "markdown" && node.type === "atx_heading") {
    for (let i = 0; i < node.childCount; i++) {
      const child = node.child(i);
      if (child && child.type === "heading_content") {
        return child.text?.trim() || "heading";
      }
    }
  }

  return null;
}

/**
 * Post-process chunks: split oversized, merge undersized
 * @private
 */
function postProcessChunks(chunks, targetTokens) {
  const processed = [];

  for (const chunk of chunks) {
    if (chunk.tokenCount > targetTokens * 1.5) {
      // Split oversized chunk by natural breaks
      const subChunks = splitOversizedChunk(chunk, targetTokens);
      processed.push(...subChunks);
    } else if (chunk.tokenCount < targetTokens * 0.2 && processed.length > 0) {
      // Merge tiny chunk with previous if combined is reasonable
      const prev = processed[processed.length - 1];
      const combinedTokens = prev.tokenCount + chunk.tokenCount;

      if (combinedTokens <= targetTokens * 1.2) {
        prev.text = prev.text + "\n\n" + chunk.text;
        prev.endLine = chunk.endLine;
        prev.tokenCount = combinedTokens;
        continue;
      }
    }

    processed.push(chunk);
  }

  return processed;
}

/**
 * Split an oversized chunk into smaller pieces
 * @private
 */
function splitOversizedChunk(chunk, targetTokens) {
  const lines = chunk.text.split("\n");
  const subChunks = [];
  let currentLines = [];
  let currentTokens = 0;
  let chunkStartLine = chunk.startLine;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const lineTokens = estimateTokens(line);

    if (currentTokens + lineTokens > targetTokens && currentLines.length > 0) {
      subChunks.push({
        text: currentLines.join("\n"),
        startLine: chunkStartLine,
        endLine: chunkStartLine + currentLines.length - 1,
        symbolName: chunk.symbolName + ` (part ${subChunks.length + 1})`,
        symbolType: chunk.symbolType,
        tokenCount: currentTokens
      });

      currentLines = [];
      currentTokens = 0;
      chunkStartLine = chunk.startLine + i;
    }

    currentLines.push(line);
    currentTokens += lineTokens;
  }

  // Add remaining
  if (currentLines.length > 0) {
    subChunks.push({
      text: currentLines.join("\n"),
      startLine: chunkStartLine,
      endLine: chunk.endLine,
      symbolName: subChunks.length > 0
        ? chunk.symbolName + ` (part ${subChunks.length + 1})`
        : chunk.symbolName,
      symbolType: chunk.symbolType,
      tokenCount: currentTokens
    });
  }

  return subChunks;
}

export default { astChunk };
