/**
 * Chunking Patterns
 * 
 * Pre-compiled regex patterns for detecting code boundaries in various languages.
 * Used by the smart chunker to split code at natural function/class boundaries.
 */

export const CHUNKING_PATTERNS = {
  // JavaScript/TypeScript
  js: /^(export\s+)?(async\s+)?(function|class|const|let|var)\s+\w+/,
  jsx: /^(export\s+)?(async\s+)?(function|class|const|let|var)\s+\w+/,
  ts: /^(export\s+)?(async\s+)?(function|class|const|let|var|interface|type)\s+\w+/,
  tsx: /^(export\s+)?(async\s+)?(function|class|const|let|var|interface|type)\s+\w+/,
  mjs: /^(export\s+)?(async\s+)?(function|class|const|let|var)\s+\w+/,
  cjs: /^(export\s+)?(async\s+)?(function|class|const|let|var)\s+\w+/,
  
  // Python
  py: /^(class|def|async\s+def)\s+\w+/,
  pyw: /^(class|def|async\s+def)\s+\w+/,
  pyx: /^(cdef|cpdef|def|class)\s+\w+/, // Cython
  
  // Java/Kotlin/Scala
  java: /^(public|private|protected)?\s*(static\s+)?(class|interface|enum|void|int|String|boolean)\s+\w+/,
  kt: /^(class|interface|object|fun|val|var)\s+\w+/,
  kts: /^(class|interface|object|fun|val|var)\s+\w+/,
  scala: /^(class|object|trait|def|val|var)\s+\w+/,
  
  // C/C++
  c: /^(struct|enum|union|void|int|char|float|double)\s+\w+/,
  cpp: /^(class|struct|namespace|template|void|int|bool)\s+\w+/,
  cc: /^(class|struct|namespace|template|void|int|bool)\s+\w+/,
  cxx: /^(class|struct|namespace|template|void|int|bool)\s+\w+/,
  h: /^(class|struct|namespace|template|void|int|bool)\s+\w+/,
  hpp: /^(class|struct|namespace|template|void|int|bool)\s+\w+/,
  hxx: /^(class|struct|namespace|template|void|int|bool)\s+\w+/,
  
  // C#
  cs: /^(public|private|protected)?\s*(static\s+)?(class|interface|struct|enum|void|int|string|bool)\s+\w+/,
  csx: /^(public|private|protected)?\s*(static\s+)?(class|interface|struct|enum|void|int|string|bool)\s+\w+/,
  
  // Go
  go: /^(func|type|const|var)\s+\w+/,
  
  // Rust
  rs: /^(pub\s+)?(fn|struct|enum|trait|impl|const|static|mod)\s+\w+/,
  
  // PHP
  php: /^(class|interface|trait|function|const)\s+\w+/,
  phtml: /^(<\?php|class|interface|trait|function)\s*/,
  
  // Ruby
  rb: /^(class|module|def)\s+\w+/,
  rake: /^(class|module|def|task|namespace)\s+\w+/,
  
  // Swift
  swift: /^(class|struct|enum|protocol|func|var|let|extension)\s+\w+/,
  
  // R
  r: /^(\w+)\s*(<-|=)\s*function/,
  R: /^(\w+)\s*(<-|=)\s*function/,
  
  // Lua
  lua: /^(function|local\s+function)\s+\w+/,
  
  // Shell scripts
  sh: /^(\w+\s*\(\)|function\s+\w+)/,
  bash: /^(\w+\s*\(\)|function\s+\w+)/,
  zsh: /^(\w+\s*\(\)|function\s+\w+)/,
  fish: /^function\s+\w+/,
  
  // CSS/Styles
  css: /^(\.|#|@media|@keyframes|@font-face|\w+)\s*[{,]/,
  scss: /^(\$\w+:|@mixin|@function|@include|\.|#|@media)\s*/,
  sass: /^(\$\w+:|=\w+|\+\w+|\.|#|@media)\s*/,
  less: /^(@\w+:|\.|#|@media)\s*/,
  styl: /^(\$\w+\s*=|\w+\(|\.|#)\s*/,
  
  // Markup/HTML
  html: /^(<(div|section|article|header|footer|nav|main|aside|form|table|template|script|style)\b)/i,
  htm: /^(<(div|section|article|header|footer|nav|main|aside|form|table|template|script|style)\b)/i,
  xml: /^(<\w+|\s*<!\[CDATA\[)/,
  svg: /^(<svg|<g|<path|<defs|<symbol)\b/,
  
  // Config files
  json: /^(\s*"[\w-]+"\s*:\s*[\[{])/,
  yaml: /^(\w[\w-]*:\s*[|>]?$|\w[\w-]*:\s*$)/,
  yml: /^(\w[\w-]*:\s*[|>]?$|\w[\w-]*:\s*$)/,
  toml: /^(\[\[?\w+\]?\]?|\w+\s*=)/,
  ini: /^(\[\w+\]|\w+\s*=)/,
  env: /^[A-Z_][A-Z0-9_]*=/,
  
  // Documentation
  md: /^(#{1,6}\s+|```|\*{3}|_{3})/,
  mdx: /^(#{1,6}\s+|```|import\s+|export\s+)/,
  txt: /^.{50,}/, // Split on long paragraphs
  rst: /^(={3,}|-{3,}|~{3,}|\.\.\s+\w+::)/,
  
  // Database
  sql: /^(CREATE|ALTER|INSERT|UPDATE|DELETE|SELECT|DROP|GRANT|REVOKE|WITH|DECLARE|BEGIN|END)\s+/i,
  
  // Perl
  pl: /^(sub|package|use|require)\s+\w+/,
  pm: /^(sub|package|use|require)\s+\w+/,
  
  // Vim
  vim: /^(function|command|autocmd|let\s+g:)\s*/,
};

/**
 * Get pattern for a file extension
 * 
 * @param {string} ext - File extension (without dot)
 * @returns {RegExp} Pattern for the extension
 */
export function getChunkingPattern(ext) {
  return CHUNKING_PATTERNS[ext] || CHUNKING_PATTERNS.js;
}
