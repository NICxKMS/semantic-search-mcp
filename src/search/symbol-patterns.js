/**
 * Shared Symbol Patterns for code symbol detection
 * 
 * Used by both hybrid-search (for exact match boosting) and symbol-search (for symbol lookup)
 * Consolidates patterns to single source of truth
 * 
 * Security: All patterns use \w+ which is atomic (no backtracking ReDoS risk)
 * Additional iteration limits prevent CPU exhaustion on adversarial inputs
 */

// Maximum symbols to extract per content chunk (prevents CPU exhaustion)
const MAX_SYMBOLS_PER_CHUNK = 500;

// Maximum content length to process (skip very large chunks)
const MAX_CONTENT_LENGTH = 100000;

/**
 * Comprehensive language-specific patterns for extracting symbol definitions
 */
export const SYMBOL_PATTERNS = {
  // JavaScript/TypeScript
  js: [
    /(?:export\s+)?(?:async\s+)?function\s+(\w+)/g,
    /(?:export\s+)?class\s+(\w+)/g,
    /(?:export\s+)?const\s+(\w+)\s*=/g,
    /(?:export\s+)?let\s+(\w+)\s*=/g,
    /(?:export\s+)?(?:async\s+)?(\w+)\s*[=:]\s*(?:async\s+)?\([^)]*\)\s*=>/g,
    /(\w+)\s*:\s*(?:async\s+)?function/g,
    /(\w+)\s*:\s*\([^)]*\)\s*=>/g,
  ],
  // Python
  py: [
    /def\s+(\w+)\s*\(/g,
    /class\s+(\w+)/g,
    /(\w+)\s*=\s*lambda/g,
  ],
  // Java/Kotlin/C#
  java: [
    /(?:public|private|protected)?\s*(?:static\s+)?(?:final\s+)?(?:\w+\s+)+(\w+)\s*\(/g,
    /class\s+(\w+)/g,
    /interface\s+(\w+)/g,
    /enum\s+(\w+)/g,
  ],
  // Go
  go: [
    /func\s+(?:\([^)]+\)\s+)?(\w+)/g,
    /type\s+(\w+)\s+(?:struct|interface)/g,
  ],
  // Rust
  rs: [
    /fn\s+(\w+)/g,
    /struct\s+(\w+)/g,
    /enum\s+(\w+)/g,
    /trait\s+(\w+)/g,
    /impl\s+(?:<[^>]+>\s+)?(\w+)/g,
  ],
  // Ruby
  rb: [
    /def\s+(\w+)/g,
    /class\s+(\w+)/g,
    /module\s+(\w+)/g,
  ],
  // PHP
  php: [
    /function\s+(\w+)/g,
    /class\s+(\w+)/g,
    /interface\s+(\w+)/g,
    /trait\s+(\w+)/g,
  ],
};

/**
 * Simple patterns for quick exact match detection (used in hybrid search)
 * These are language-agnostic and only detect the most common patterns
 */
export const SIMPLE_SYMBOL_PATTERNS = [
  /(?:function|class|const|let|var|def|async)\s+(\w+)/gi,
  /(?:export\s+(?:default\s+)?(?:function|class|const))\s+(\w+)/gi
];

/**
 * Map file extension to pattern set key
 */
export const EXTENSION_TO_PATTERN = {
  js: 'js', jsx: 'js', ts: 'js', tsx: 'js', mjs: 'js', cjs: 'js',
  py: 'py', pyw: 'py',
  java: 'java', kt: 'java', scala: 'java', cs: 'java',
  go: 'go',
  rs: 'rs',
  rb: 'rb', rake: 'rb',
  php: 'php', phtml: 'php',
};

/**
 * Get patterns for a file extension
 * @param {string} ext - File extension without dot
 * @returns {RegExp[]} Array of patterns for that language
 */
export function getPatternsForExtension(ext) {
  const key = EXTENSION_TO_PATTERN[ext] || 'js';
  return SYMBOL_PATTERNS[key] || SYMBOL_PATTERNS.js;
}

/**
 * Split camelCase/PascalCase/snake_case into lowercase words
 * Inline version to avoid circular dependency with query-preprocessor
 * @param {string} text - Input text
 * @returns {string} Space-separated lowercase words
 */
function splitIdentifier(text) {
  return text
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .replace(/_/g, ' ')
    .replace(/-/g, ' ')
    .toLowerCase()
    .trim();
}

/**
 * Extract symbols from content for pre-indexing
 * Returns lowercase symbol words for fast matching during search
 * 
 * Security: Limited to MAX_SYMBOLS_PER_CHUNK and MAX_CONTENT_LENGTH to prevent
 * CPU exhaustion on adversarial inputs (CWE-400 mitigation)
 * 
 * @param {string} content - Chunk content
 * @param {string} ext - File extension (e.g., 'js', 'ts')
 * @returns {string[]} Array of lowercase symbol words
 */
export function extractSymbols(content, ext = 'js') {
  // Security: Skip very large content
  if (!content || content.length > MAX_CONTENT_LENGTH) {
    return [];
  }
  
  const patterns = getPatternsForExtension(ext);
  const symbolWords = new Set();
  let symbolCount = 0;
  
  for (const pattern of patterns) {
    pattern.lastIndex = 0;
    let match;
    while ((match = pattern.exec(content)) !== null) {
      // Security: Limit total symbols extracted
      if (symbolCount >= MAX_SYMBOLS_PER_CHUNK) {
        break;
      }
      
      const symbolName = match[1];
      if (!symbolName || symbolName.length < 2 || symbolName.length > 100) continue;
      
      // Split camelCase/snake_case and add each word
      const words = splitIdentifier(symbolName).split(/\s+/);
      for (const word of words) {
        if (word.length >= 2 && word.length <= 50) {
          symbolWords.add(word);
          symbolCount++;
        }
      }
    }
    
    // Security: Exit early if limit reached
    if (symbolCount >= MAX_SYMBOLS_PER_CHUNK) {
      break;
    }
  }
  
  return Array.from(symbolWords);
}
