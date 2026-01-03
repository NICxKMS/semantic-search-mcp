/**
 * Grammar Manifest - Single Source of Truth
 * 
 * Canonical registry for all tree-sitter grammar metadata.
 * Used by both the downloader (scripts/download-grammars.js) and 
 * runtime (src/text/tree-sitter-pool.js).
 * 
 * Adding a new grammar:
 * 1. Add entry to GRAMMAR_MANIFEST with package, version, file, extensions, family, chunkTypes
 * 2. Run: node scripts/download-grammars.js <grammar-name>
 * 3. Done - runtime will automatically pick it up
 */

/**
 * Grammar manifest - all supported languages
 * @type {Object.<string, {package: string, version: string, file: string, extensions: string[], family: string, chunkTypes: string[]}>}
 */
export const GRAMMAR_MANIFEST = {
  // JavaScript (includes JSX via same grammar)
  javascript: {
    package: "tree-sitter-javascript",
    version: "0.25.0",
    file: "tree-sitter-javascript.wasm",
    extensions: ["js", "jsx", "mjs", "cjs"],
    family: "javascript",
    chunkTypes: [
      "function_declaration",
      "class_declaration", 
      "method_definition",
      "arrow_function",
      "export_statement",
    ],
  },

  // TypeScript (separate from TSX)
  typescript: {
    package: "tree-sitter-typescript",
    version: "0.23.2",
    file: "tree-sitter-typescript.wasm",
    extensions: ["ts"],
    family: "typescript",
    chunkTypes: [
      "function_declaration",
      "class_declaration",
      "method_definition",
      "arrow_function",
      "interface_declaration",
      "type_alias_declaration",
      "export_statement",
    ],
  },

  // TSX (separate grammar from TypeScript)
  tsx: {
    package: "tree-sitter-typescript",
    version: "0.23.2",
    file: "tree-sitter-tsx.wasm",
    extensions: ["tsx"],
    family: "typescript",
    chunkTypes: [
      "function_declaration",
      "class_declaration",
      "method_definition",
      "arrow_function",
      "interface_declaration",
      "type_alias_declaration",
      "export_statement",
    ],
  },

  // Python
  python: {
    package: "tree-sitter-python",
    version: "0.23.5",
    file: "tree-sitter-python.wasm",
    extensions: ["py", "pyw"],
    family: "python",
    chunkTypes: [
      "function_definition",
      "class_definition",
      "decorated_definition",
    ],
  },

  // Go
  go: {
    package: "tree-sitter-go",
    version: "0.25.0",
    file: "tree-sitter-go.wasm",
    extensions: ["go"],
    family: "go",
    chunkTypes: [
      "function_declaration",
      "method_declaration",
      "type_declaration",
    ],
  },

  // Rust
  rust: {
    package: "tree-sitter-rust",
    version: "0.24.0",
    file: "tree-sitter-rust.wasm",
    extensions: ["rs"],
    family: "rust",
    chunkTypes: [
      "function_item",
      "struct_item",
      "impl_item",
      "enum_item",
      "trait_item",
    ],
  },

  // Java
  java: {
    package: "tree-sitter-java",
    version: "0.23.5",
    file: "tree-sitter-java.wasm",
    extensions: ["java"],
    family: "java",
    chunkTypes: [
      "method_declaration",
      "class_declaration",
      "interface_declaration",
      "constructor_declaration",
    ],
  },

  // C
  c: {
    package: "tree-sitter-c",
    version: "0.23.4",
    file: "tree-sitter-c.wasm",
    extensions: ["c"],
    family: "c",
    chunkTypes: [
      "function_definition",
      "struct_specifier",
      "enum_specifier",
    ],
  },

  // C++
  cpp: {
    package: "tree-sitter-cpp",
    version: "0.23.4",
    file: "tree-sitter-cpp.wasm",
    extensions: ["cpp", "cc", "cxx", "hpp", "h"],
    family: "cpp",
    chunkTypes: [
      "function_definition",
      "class_specifier",
      "struct_specifier",
      "namespace_definition",
    ],
  },

  // JSON
  json: {
    package: "tree-sitter-json",
    version: "0.24.8",
    file: "tree-sitter-json.wasm",
    extensions: ["json"],
    family: "json",
    chunkTypes: [], // No semantic chunks for JSON
  },

  // HTML
  html: {
    package: "tree-sitter-html",
    version: "0.23.2",
    file: "tree-sitter-html.wasm",
    extensions: ["html", "htm"],
    family: "html",
    chunkTypes: [], // No semantic chunks for HTML
  },

  // CSS
  css: {
    package: "tree-sitter-css",
    version: "0.23.1",
    file: "tree-sitter-css.wasm",
    extensions: ["css"],
    family: "css",
    chunkTypes: [], // No semantic chunks for CSS
  },

  // Bash/Shell
  bash: {
    package: "tree-sitter-bash",
    version: "0.23.3",
    file: "tree-sitter-bash.wasm",
    extensions: ["sh", "bash"],
    family: "bash",
    chunkTypes: [
      "function_definition",
    ],
  },

  // Ruby
  ruby: {
    package: "tree-sitter-ruby",
    version: "0.23.1",
    file: "tree-sitter-ruby.wasm",
    extensions: ["rb"],
    family: "ruby",
    chunkTypes: [
      "method",
      "class",
      "module",
    ],
  },

  // PHP - use tree-sitter-wasms bundle
  php: {
    package: "tree-sitter-wasms",
    version: "0.1.13",
    file: "tree-sitter-php.wasm",
    subdir: "out/",
    extensions: ["php"],
    family: "php",
    chunkTypes: [
      "function_definition",
      "class_declaration",
      "method_declaration",
    ],
  },

  // C# - use tree-sitter-wasms bundle
  csharp: {
    package: "tree-sitter-wasms",
    version: "0.1.13",
    file: "tree-sitter-c_sharp.wasm",
    subdir: "out/",
    extensions: ["cs"],
    family: "csharp",
    chunkTypes: [
      "method_declaration",
      "class_declaration",
      "interface_declaration",
      "constructor_declaration",
    ],
  },

  // Scala - use tree-sitter-wasms bundle
  scala: {
    package: "tree-sitter-wasms",
    version: "0.1.13",
    file: "tree-sitter-scala.wasm",
    subdir: "out/",
    extensions: ["scala"],
    family: "scala",
    chunkTypes: [
      "function_definition",
      "class_definition",
      "object_definition",
      "trait_definition",
    ],
  },

  // Kotlin - use tree-sitter-wasms bundle
  kotlin: {
    package: "tree-sitter-wasms",
    version: "0.1.13",
    file: "tree-sitter-kotlin.wasm",
    subdir: "out/",
    extensions: ["kt", "kts"],
    family: "kotlin",
    chunkTypes: [
      "function_declaration",
      "class_declaration",
      "object_declaration",
    ],
  },

  // Swift - use tree-sitter-wasms bundle
  swift: {
    package: "tree-sitter-wasms",
    version: "0.1.13",
    file: "tree-sitter-swift.wasm",
    subdir: "out/",
    extensions: ["swift"],
    family: "swift",
    chunkTypes: [
      "function_declaration",
      "class_declaration",
      "struct_declaration",
      "enum_declaration",
    ],
  },

  // Lua - use tree-sitter-wasms bundle
  lua: {
    package: "tree-sitter-wasms",
    version: "0.1.13",
    file: "tree-sitter-lua.wasm",
    subdir: "out/",
    extensions: ["lua"],
    family: "lua",
    chunkTypes: [
      "function_declaration",
      "local_function",
    ],
  },

  // YAML - use @tree-sitter-grammars scoped package (has WASM)
  yaml: {
    package: "@tree-sitter-grammars/tree-sitter-yaml",
    version: "0.7.0",
    file: "tree-sitter-yaml.wasm",
    extensions: ["yaml", "yml"],
    family: "yaml",
    chunkTypes: [], // No semantic chunks for YAML
  },

  // TOML - use tree-sitter-wasms bundle
  toml: {
    package: "tree-sitter-wasms",
    version: "0.1.13",
    file: "tree-sitter-toml.wasm",
    subdir: "out/",
    extensions: ["toml"],
    family: "toml",
    chunkTypes: [], // No semantic chunks for TOML
  },

  // Markdown - remove (no pre-built WASM available, chunking fallback handles it)
  // MDX - remove (no pre-built WASM available, chunking fallback handles it)
};

// Build lookup maps for O(1) extension lookups
const extensionToGrammar = new Map();
for (const [name, grammar] of Object.entries(GRAMMAR_MANIFEST)) {
  for (const ext of grammar.extensions) {
    extensionToGrammar.set(ext, { name, ...grammar });
  }
}

/**
 * Normalize a file extension
 * - Trims whitespace
 * - Converts to lowercase
 * - Removes leading dot
 * @param {string} ext - Extension (e.g., ".JS", "js", " .Js ")
 * @returns {string|null} Normalized extension or null if invalid
 */
export function normalizeExtension(ext) {
  if (typeof ext !== 'string') return null;
  const normalized = ext.trim().toLowerCase().replace(/^\./, '');
  return normalized || null;
}

/**
 * Get grammar configuration for a file extension
 * @param {string} ext - File extension (with or without dot)
 * @returns {{name: string, package: string, version: string, file: string, extensions: string[], family: string, chunkTypes: string[]}|null}
 */
export function getGrammarForExtension(ext) {
  const normalized = normalizeExtension(ext);
  if (!normalized) return null;
  return extensionToGrammar.get(normalized) || null;
}

/**
 * Get grammar file name for extension
 * @param {string} ext - File extension
 * @returns {string|null}
 */
export function getGrammarFileForExtension(ext) {
  const grammar = getGrammarForExtension(ext);
  return grammar?.file || null;
}

/**
 * Get language family for extension
 * @param {string} ext - File extension
 * @returns {string|null}
 */
export function getLanguageFamilyForExtension(ext) {
  const grammar = getGrammarForExtension(ext);
  return grammar?.family || null;
}

/**
 * Get chunk node types for extension
 * @param {string} ext - File extension
 * @returns {Set<string>}
 */
export function getChunkTypesForExtension(ext) {
  const grammar = getGrammarForExtension(ext);
  return new Set(grammar?.chunkTypes || []);
}

/**
 * Check if extension is supported
 * @param {string} ext - File extension
 * @returns {boolean}
 */
export function isExtensionSupported(ext) {
  const normalized = normalizeExtension(ext);
  return normalized ? extensionToGrammar.has(normalized) : false;
}

/**
 * Get all supported extensions
 * @returns {string[]}
 */
export function getAllSupportedExtensions() {
  return Array.from(extensionToGrammar.keys());
}

/**
 * Get all grammar names
 * @returns {string[]}
 */
export function getAllGrammarNames() {
  return Object.keys(GRAMMAR_MANIFEST);
}

/**
 * Get grammar versions (for debugging/diagnostics)
 * @returns {Object.<string, string>}
 */
export function getGrammarVersions() {
  const versions = {};
  for (const [name, grammar] of Object.entries(GRAMMAR_MANIFEST)) {
    versions[name] = grammar.version;
  }
  return versions;
}
