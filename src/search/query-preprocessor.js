/**
 * Query Preprocessor for Code Search
 * 
 * Improves search accuracy by:
 * 1. Splitting camelCase/snake_case identifiers
 * 2. Expanding common code abbreviations
 * 3. Adding model-specific prefixes (E5/BGE)
 */

// Common code abbreviations and their expansions
const CODE_ABBREVIATIONS = {
  'req': 'request',
  'res': 'response',
  'ctx': 'context',
  'cb': 'callback',
  'fn': 'function',
  'arr': 'array',
  'obj': 'object',
  'str': 'string',
  'num': 'number',
  'bool': 'boolean',
  'idx': 'index',
  'len': 'length',
  'msg': 'message',
  'pwd': 'password',
  'usr': 'user',
  'btn': 'button',
  'img': 'image',
  'src': 'source',
  'dest': 'destination',
  'tmp': 'temporary',
  'prev': 'previous',
  'curr': 'current',
  'cfg': 'config',
  'env': 'environment',
  'err': 'error',
  'auth': 'authentication',
  'admin': 'administrator',
  'db': 'database',
  'api': 'interface',
  'util': 'utility',
  'init': 'initialize',
  'del': 'delete',
  'val': 'value',
  'var': 'variable',
  'param': 'parameter',
  'args': 'arguments',
  'opts': 'options',
  'props': 'properties',
  'desc': 'description',
  'info': 'information',
  'max': 'maximum',
  'min': 'minimum',
  'avg': 'average',
  'cnt': 'count',
  'vec': 'vector',
  'elem': 'element',
  'attr': 'attribute',
  'ref': 'reference',
  'ptr': 'pointer',
  'buf': 'buffer',
  'fmt': 'format',
  'dir': 'directory',
  'ext': 'extension',
};

// Code term expansions for semantic search
const CODE_TERM_EXPANSIONS = {
  'auth': ['authentication', 'authorize', 'login', 'session', 'jwt', 'oauth'],
  'db': ['database', 'query', 'sql', 'postgres', 'mysql', 'mongodb'],
  'api': ['endpoint', 'route', 'handler', 'controller', 'rest', 'graphql'],
  'err': ['error', 'exception', 'catch', 'throw', 'handle', 'fail'],
  'cfg': ['config', 'configuration', 'settings', 'options', 'environment'],
  'test': ['spec', 'unit', 'integration', 'mock', 'stub', 'assert'],
  'util': ['utility', 'helper', 'common', 'shared', 'lib'],
  'ui': ['component', 'render', 'view', 'template', 'jsx', 'tsx'],
  'async': ['promise', 'await', 'callback', 'concurrent', 'parallel'],
  'cache': ['store', 'memory', 'redis', 'persist', 'ttl'],
  'log': ['logger', 'console', 'debug', 'trace', 'info', 'warn'],
  'file': ['path', 'directory', 'read', 'write', 'stream', 'fs'],
  'http': ['request', 'response', 'fetch', 'axios', 'client', 'server'],
  'json': ['parse', 'stringify', 'serialize', 'deserialize', 'data'],
  'regex': ['pattern', 'match', 'replace', 'search', 'test', 'regexp'],
};

/**
 * Split camelCase, PascalCase, snake_case, kebab-case into words
 * Used for query preprocessing to make identifiers human-readable.
 * 
 * @see tokenize in bm25.js for index-time tokenization
 *      (uses character-level loop for zero-allocation performance)
 * 
 * @param {string} text - Input text
 * @returns {string} Space-separated words
 */
export function splitCodeIdentifiers(text) {
  return text
    // camelCase → camel Case
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    // XMLParser → XML Parser
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    // snake_case → snake case
    .replace(/_/g, ' ')
    // kebab-case → kebab case
    .replace(/-/g, ' ')
    .toLowerCase()
    .trim();
}

/**
 * Expand common code abbreviations
 * @param {string} text - Input text
 * @returns {string} Text with expanded abbreviations
 */
export function expandAbbreviations(text) {
  const words = text.split(/\s+/);
  return words.map(word => {
    const lower = word.toLowerCase();
    return CODE_ABBREVIATIONS[lower] || word;
  }).join(' ');
}

/**
 * Expand code terms with related concepts (limited to avoid query explosion)
 * @param {string} query - Input query
 * @param {number} maxExpansions - Maximum expansions per term
 * @returns {string} Expanded query
 */
export function expandCodeTerms(query, maxExpansions = 2) {
  const words = query.toLowerCase().split(/\s+/);
  const expanded = new Set(words);
  
  for (const word of words) {
    if (CODE_TERM_EXPANSIONS[word]) {
      CODE_TERM_EXPANSIONS[word].slice(0, maxExpansions).forEach(exp => expanded.add(exp));
    }
  }
  
  return Array.from(expanded).join(' ');
}

/**
 * Main query preprocessor
 * @param {string} query - Raw user query
 * @param {object} config - Config object with embeddingModel
 * @returns {string} Preprocessed query optimized for embedding
 */
export function preprocessQuery(query, config = {}) {
  let processed = query;
  
  // Step 1: Split code identifiers (camelCase, etc.)
  processed = splitCodeIdentifiers(processed);
  
  // Step 2: Expand abbreviations
  processed = expandAbbreviations(processed);
  
  // Step 3: Add model-specific prefix if using E5 or BGE
  const model = config.embeddingModel || '';
  if (model.toLowerCase().includes('e5') || model.toLowerCase().includes('bge')) {
    processed = `query: ${processed}`;
  }
  
  return processed;
}

/**
 * Generate multiple query variants for multi-query search (optional)
 * 
 * TODO: This function is exported for future use in multi-query retrieval strategies.
 * Currently not called internally - reserved for advanced search implementations
 * such as HyDE (Hypothetical Document Embeddings) or query expansion techniques.
 * 
 * @param {string} query - Raw user query
 * @returns {string[]} Array of query variants
 */
export function generateQueryVariants(query) {
  const variants = new Set([query]);
  
  // Add code-split version
  const codeSplit = splitCodeIdentifiers(query);
  if (codeSplit !== query.toLowerCase()) {
    variants.add(codeSplit);
  }
  
  // Add abbreviated expanded version
  const abbrevExpanded = expandAbbreviations(codeSplit);
  if (abbrevExpanded !== codeSplit) {
    variants.add(abbrevExpanded);
  }
  
  // Add term-expanded version
  const termExpanded = expandCodeTerms(codeSplit, 1);
  if (termExpanded !== codeSplit) {
    variants.add(termExpanded);
  }
  
  return Array.from(variants);
}

/**
 * Query Intent Types
 */
export const QueryIntent = {
  EXACT_NAME: 'exact_name',      // getUserById, AuthService
  CONCEPTUAL: 'conceptual',      // "authentication logic", "database queries"
  MIXED: 'mixed'                 // "login function", partial identifier
};

/**
 * Detect query intent to adjust search strategy
 * @param {string} query - Raw user query
 * @returns {{intent: string, confidence: number, adjustments: object}}
 */
export function detectQueryIntent(query) {
  const trimmed = query.trim();
  
  // Patterns for exact name detection
  const isCamelCase = /^[a-z]+[A-Z][a-zA-Z0-9]*$/.test(trimmed);
  const isPascalCase = /^[A-Z][a-zA-Z0-9]*$/.test(trimmed);
  const isSnakeCase = /^[a-z]+(_[a-z]+)+$/.test(trimmed);
  const isKebabCase = /^[a-z]+(-[a-z]+)+$/.test(trimmed);
  const isSingleWord = /^[a-zA-Z0-9_]+$/.test(trimmed) && !trimmed.includes(' ');
  const hasSpaces = trimmed.includes(' ');
  const wordCount = trimmed.split(/\s+/).length;
  
  // Exact name: camelCase, PascalCase, snake_case, single identifier
  if ((isCamelCase || isPascalCase || isSnakeCase || isKebabCase) && !hasSpaces) {
    return {
      intent: QueryIntent.EXACT_NAME,
      confidence: 0.95,
      adjustments: {
        bm25Weight: 0.7,      // Favor keyword matching
        semanticWeight: 0.3,   // Reduce semantic
        exactMatchBoost: 2.0   // Strong exact match boost
      }
    };
  }
  
  // Single word that's not a code pattern (might be abbreviated concept)
  if (isSingleWord && trimmed.length < 15) {
    return {
      intent: QueryIntent.MIXED,
      confidence: 0.7,
      adjustments: {
        bm25Weight: 0.5,
        semanticWeight: 0.5,
        exactMatchBoost: 1.5
      }
    };
  }
  
  // Multi-word natural language query
  if (hasSpaces && wordCount >= 2) {
    // Check if it contains code-like terms
    const hasCodeTerms = /function|class|method|variable|const|let|var|import|export/i.test(trimmed);
    
    if (hasCodeTerms) {
      return {
        intent: QueryIntent.MIXED,
        confidence: 0.8,
        adjustments: {
          bm25Weight: 0.4,
          semanticWeight: 0.6,
          exactMatchBoost: 1.2
        }
      };
    }
    
    // Pure conceptual query
    return {
      intent: QueryIntent.CONCEPTUAL,
      confidence: 0.9,
      adjustments: {
        bm25Weight: 0.3,
        semanticWeight: 0.7,
        exactMatchBoost: 1.0
      }
    };
  }
  
  // Default to mixed
  return {
    intent: QueryIntent.MIXED,
    confidence: 0.5,
    adjustments: {
      bm25Weight: 0.5,
      semanticWeight: 0.5,
      exactMatchBoost: 1.5
    }
  };
}

export default {
  preprocessQuery,
  splitCodeIdentifiers,
  expandAbbreviations,
  expandCodeTerms,
  generateQueryVariants,
  detectQueryIntent,
  QueryIntent,
  CODE_ABBREVIATIONS,
  CODE_TERM_EXPANSIONS,
};
