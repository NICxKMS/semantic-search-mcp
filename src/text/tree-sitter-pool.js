/**
 * Tree-sitter Pool
 * 
 * Manages tree-sitter WASM parsers with lazy grammar loading.
 * Singleton pattern ensures languages are cached across indexing operations.
 * 
 * Thread-safety: Parsers are created fresh for each call (not thread-safe).
 * Memory: LRU eviction for cached languages (default: 20 max).
 */

import { Parser, Language } from "web-tree-sitter";
import path from "path";
import fs from "fs";
import { fileURLToPath } from "url";
import { createRequire } from "module";
import { createLogger } from "../utils/logger.js";

// Import from single source of truth
import {
  GRAMMAR_MANIFEST,
  getGrammarForExtension,
  getGrammarFileForExtension,
  getLanguageFamilyForExtension,
  getChunkTypesForExtension,
  isExtensionSupported,
  normalizeExtension,
} from "../core/grammar-manifest.js";

const log = createLogger('TreeSitter');

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);

// LRU cache settings
const MAX_CACHED_LANGUAGES = 20;

/**
 * Find grammar directory - uses package installation directory for distribution
 * Grammars are stored adjacent to the installed package files
 * @returns {string}
 */
function findGrammarDir() {
  // Primary: Use __dirname which points to the package's installed location
  // This works for both source (src/text/) and bundled (dist/) contexts
  // Grammars will be stored in a 'grammars' subdirectory of where the code runs
  const packageGrammarDir = path.join(__dirname, "grammars");
  
  // Ensure the directory exists (will be created on first grammar download)
  return packageGrammarDir;
}

const GRAMMAR_DIR = findGrammarDir();

/**
 * Manages tree-sitter parser instances with lazy grammar loading
 * 
 * Thread-safety: Parsers cached per-language for sequential use (P1.2 FIX).
 * Memory: Languages are cached with LRU eviction.
 */
class TreeSitterPool {
  constructor() {
    this.initialized = false;
    this.initPromise = null;
    // Languages: grammarFile -> { language: Language, lastUsed: number }
    this.languages = new Map();
    this.unavailableGrammars = new Set(); // Track grammars that failed to load
    this.loadingPromises = new Map(); // grammarFile -> Promise (concurrent load dedup)
    this.backgroundDownloadQueue = new Set(); // Extensions queued for background download
    this.backgroundDownloadPromises = new Map(); // ext -> Promise (in-flight downloads)
    this.maxCachedLanguages = MAX_CACHED_LANGUAGES;
    
    // P1.2 FIX: Parser pool for sequential reuse (1 parser per language)
    // Parsers are safe to reuse ONLY in single-threaded sequential indexing
    this._parserPool = new Map(); // grammarFile -> Parser
  }

  /**
   * Evict least recently used language if cache is full
   * @private
   */
  _evictLRU() {
    if (this.languages.size <= this.maxCachedLanguages) return;
    
    // Find least recently used
    let oldest = null;
    let oldestTime = Infinity;
    for (const [key, value] of this.languages) {
      if (value.lastUsed < oldestTime) {
        oldestTime = value.lastUsed;
        oldest = key;
      }
    }
    if (oldest) {
      this.languages.delete(oldest);
      log.debug(`Evicted LRU grammar: ${oldest}`);
    }
  }

  /**
   * Store language with LRU tracking
   * @private
   */
  _cacheLanguage(grammarFile, language) {
    this._evictLRU();
    this.languages.set(grammarFile, {
      language,
      lastUsed: Date.now(),
    });
  }

  /**
   * Get cached language with LRU update
   * @private
   */
  _getCachedLanguage(grammarFile) {
    const entry = this.languages.get(grammarFile);
    if (entry) {
      entry.lastUsed = Date.now();
      return entry.language;
    }
    return null;
  }

  /**
   * Queue a grammar download in background (non-blocking)
   * File processing continues while download happens
   * @param {string} ext - File extension to download grammar for
   */
  queueBackgroundDownload(ext) {
    const normalized = normalizeExtension(ext);
    if (!normalized) return;
    
    const grammarFile = getGrammarFileForExtension(normalized);
    if (!grammarFile) return;
    
    // Skip if already downloaded, failed, or in queue
    if (this.languages.has(grammarFile)) return;
    if (this.unavailableGrammars.has(grammarFile)) return;
    if (this.backgroundDownloadQueue.has(normalized)) return;
    if (this.backgroundDownloadPromises.has(normalized)) return;
    
    this.backgroundDownloadQueue.add(normalized);
    log.debug(`Queuing background download: ${grammarFile}`);
    
    // Fire-and-forget download
    const downloadPromise = (async () => {
      try {
        // Ensure grammars directory exists
        if (!fs.existsSync(GRAMMAR_DIR)) {
          fs.mkdirSync(GRAMMAR_DIR, { recursive: true });
        }
        
        const { ensureGrammarForExtension } = await import("../../scripts/download-grammars.js");
        log.debug(`Starting download: ${grammarFile}`);
        const result = await ensureGrammarForExtension(normalized);
        
        if (result.success) {
          log.debug(`Download complete: ${grammarFile}`);
        } else {
          log.warn(`Download failed: ${grammarFile} - ${result.error}`);
          this.unavailableGrammars.add(grammarFile);
        }
      } catch (err) {
        log.warn(`Download error: ${grammarFile} - ${err.message}`);
        this.unavailableGrammars.add(grammarFile);
      } finally {
        this.backgroundDownloadQueue.delete(normalized);
        this.backgroundDownloadPromises.delete(normalized);
      }
    })();
    
    this.backgroundDownloadPromises.set(normalized, downloadPromise);
  }

  /**
   * Initialize the tree-sitter WASM runtime
   * @returns {Promise<void>}
   */
  async initialize() {
    if (this.initialized) return;
    if (this.initPromise) return this.initPromise;

    this.initPromise = (async () => {
      try {
        // Locate web-tree-sitter.wasm from node_modules
        const wasmPath = await this._findTreeSitterWasm();
        
        await Parser.init({
          locateFile: () => wasmPath
        });
        
        this.initialized = true;
        log.debug("Initialized WASM runtime");
      } catch (err) {
        log.warn(`Failed to initialize: ${err.message}`);
        throw err;
      }
    })();

    return this.initPromise;
  }

  /**
   * Pre-download grammars for a list of extensions in parallel
   * Call this before processing files to avoid blocking during indexing
   * @param {string[]} extensions - Array of file extensions
   * @returns {Promise<{downloaded: string[], failed: string[], existing: string[]}>}
   */
  async prefetchGrammarsForExtensions(extensions) {
    await this.initialize();
    
    // Get unique grammar files needed
    const grammarFiles = new Map(); // grammarFile -> extensions
    for (const ext of extensions) {
      const normalized = normalizeExtension(ext);
      if (!normalized) continue;
      
      const grammarFile = getGrammarFileForExtension(normalized);
      if (grammarFile && !this.languages.has(grammarFile) && !this.unavailableGrammars.has(grammarFile)) {
        if (!grammarFiles.has(grammarFile)) {
          grammarFiles.set(grammarFile, []);
        }
        grammarFiles.get(grammarFile).push(normalized);
      }
    }
    
    if (grammarFiles.size === 0) {
      return { downloaded: [], failed: [], existing: [] };
    }
    
    log.info(`Preparing syntax parsers for ${grammarFiles.size} languages...`);
    
    const results = { downloaded: [], failed: [], existing: [] };
    
    // Download all grammars in parallel
    const downloadPromises = Array.from(grammarFiles.entries()).map(async ([grammarFile, exts]) => {
      const ext = exts[0]; // Use first extension for download
      const grammarPath = path.join(GRAMMAR_DIR, grammarFile);
      
      // Check if already exists
      if (fs.existsSync(grammarPath)) {
        try {
          const language = await Language.load(grammarPath);
          this._cacheLanguage(grammarFile, language);
          results.existing.push(grammarFile);
          return;
        } catch {
          // Fall through to download
        }
      }
      
      // Download grammar
      try {
        if (!fs.existsSync(GRAMMAR_DIR)) {
          fs.mkdirSync(GRAMMAR_DIR, { recursive: true });
        }
        
        const { ensureGrammarForExtension } = await import("../../scripts/download-grammars.js");
        const result = await ensureGrammarForExtension(ext);
        
        if (result.success) {
          const language = await Language.load(grammarPath);
          this._cacheLanguage(grammarFile, language);
          results.downloaded.push(grammarFile);
          log.debug(`Downloaded: ${grammarFile}`);
        } else {
          this.unavailableGrammars.add(grammarFile);
          results.failed.push(grammarFile);
          log.warn(`Failed to download: ${grammarFile}`);
        }
      } catch (err) {
        this.unavailableGrammars.add(grammarFile);
        results.failed.push(grammarFile);
        log.warn(`Download error: ${grammarFile} - ${err.message}`);
      }
    });
    
    await Promise.all(downloadPromises);
    
    log.info(`Prefetch complete: ${results.downloaded.length} downloaded, ${results.existing.length} cached, ${results.failed.length} failed`);
    
    return results;
  }

  /**
   * Find tree-sitter.wasm file location
   * Uses Node.js module resolution for bundle/global-install compatibility
   * @private
   */
  async _findTreeSitterWasm() {
    // Primary: Use Node.js module resolution (works for all install contexts)
    try {
      // require.resolve returns the main JS file (web-tree-sitter.js)
      // WASM file is in the same directory
      const webTreeSitterMain = require.resolve("web-tree-sitter");
      const wasmPath = path.join(path.dirname(webTreeSitterMain), "web-tree-sitter.wasm");
      if (fs.existsSync(wasmPath)) {
        return wasmPath;
      }
    } catch {
      // Module resolution failed, try fallbacks
    }

    // Fallback: relative to current file (for dev/source runs)
    const nodeModulesPath = path.join(
      __dirname, 
      "..", "..", 
      "node_modules", 
      "web-tree-sitter", 
      "web-tree-sitter.wasm"
    );
    
    if (fs.existsSync(nodeModulesPath)) {
      return nodeModulesPath;
    }

    // Fallback: grammars directory
    const grammarsDirPath = path.join(GRAMMAR_DIR, "web-tree-sitter.wasm");
    if (fs.existsSync(grammarsDirPath)) {
      return grammarsDirPath;
    }

    throw new Error("web-tree-sitter.wasm not found. Run: npm install web-tree-sitter");
  }

  /**
   * Load a language grammar (lazy, cached, auto-download)
   * @param {string} ext - File extension
   * @param {object} options - Options
   * @returns {Promise<Language|null>}
   */
  async loadLanguage(ext, options = {}) {
    const { autoDownload = true } = options;
    const normalized = normalizeExtension(ext);
    if (!normalized) return null;
    
    await this.initialize();

    const grammarFile = getGrammarFileForExtension(normalized);
    if (!grammarFile) return null;

    // Skip if already failed
    if (this.unavailableGrammars.has(grammarFile)) {
      return null;
    }

    // Return cached language (updates LRU)
    const cachedLanguage = this._getCachedLanguage(grammarFile);
    if (cachedLanguage) {
      return cachedLanguage;
    }

    // Check if loading is already in progress (concurrent load deduplication)
    if (this.loadingPromises.has(grammarFile)) {
      return this.loadingPromises.get(grammarFile);
    }

    // Create loading promise to deduplicate concurrent calls
    const loadingPromise = this._loadLanguageInternal(grammarFile, normalized, autoDownload);
    this.loadingPromises.set(grammarFile, loadingPromise);

    try {
      const result = await loadingPromise;
      return result;
    } finally {
      // Clean up loading promise when done
      this.loadingPromises.delete(grammarFile);
    }
  }

  /**
   * Internal language loading logic (wrapped by loadLanguage for dedup)
   * @private
   */
  async _loadLanguageInternal(grammarFile, ext, autoDownload) {
    const grammarPath = path.join(GRAMMAR_DIR, grammarFile);

    // Check if grammar file exists - if not, try to download
    if (!fs.existsSync(grammarPath)) {
      if (autoDownload && !this.unavailableGrammars.has(grammarFile)) {
        // BLOCKING download - wait for grammar before processing
        log.info(`Downloading grammar: ${grammarFile}`);
        
        try {
          // Ensure grammars directory exists
          if (!fs.existsSync(GRAMMAR_DIR)) {
            fs.mkdirSync(GRAMMAR_DIR, { recursive: true });
          }
          
          const { ensureGrammarForExtension } = await import("../../scripts/download-grammars.js");
          const result = await ensureGrammarForExtension(ext);
          
          if (!result.success) {
            log.warn(`Download failed: ${grammarFile} - ${result.error}`);
            this.unavailableGrammars.add(grammarFile);
            return null;
          }
          
          log.debug(`Downloaded: ${grammarFile}`);
        } catch (err) {
          log.warn(`Download error: ${grammarFile} - ${err.message}`);
          this.unavailableGrammars.add(grammarFile);
          return null;
        }
      } else {
        log.debug(`Grammar not found: ${grammarFile}`);
        return null;
      }
    }

    try {
      const language = await Language.load(grammarPath);
      this._cacheLanguage(grammarFile, language);
      log.debug(`Loaded grammar: ${grammarFile}`);
      return language;
    } catch (err) {
      log.warn(`Failed to load ${grammarFile}: ${err.message}`);
      this.unavailableGrammars.add(grammarFile);
      return null;
    }
  }

  /**
   * Get a parser for a language
   * 
   * P1.2 FIX: Reuses parsers from pool for sequential indexing (1 parser per language).
   * This is safe because indexing is single-threaded and sequential.
   * 
   * @param {string} ext - File extension
   * @returns {Promise<Parser|null>}
   */
  async getParser(ext) {
    const language = await this.loadLanguage(ext);
    if (!language) return null;

    // Get grammar file for this language (used as cache key)
    const normalized = normalizeExtension(ext);
    const grammarEntry = getGrammarForExtension(normalized);
    const grammarFile = grammarEntry?.file || normalized;

    // P1.2 FIX: Reuse parser from pool if available (sequential indexing is safe)
    if (this._parserPool.has(grammarFile)) {
      return this._parserPool.get(grammarFile);
    }

    // Create new parser and add to pool
    const parser = new Parser();
    parser.setLanguage(language);
    this._parserPool.set(grammarFile, parser);
    return parser;
  }

  /**
   * Get chunk node types for an extension
   * @param {string} ext - File extension
   * @returns {Set<string>}
   */
  getChunkNodeTypes(ext) {
    return getChunkTypesForExtension(ext);
  }

  /**
   * Get language family for an extension
   * @param {string} ext - File extension
   * @returns {string|undefined}
   */
  getLanguageFamily(ext) {
    return getLanguageFamilyForExtension(ext);
  }

  /**
   * Check if extension is supported
   * @param {string} ext - File extension
   * @returns {boolean}
   */
  isSupported(ext) {
    return isExtensionSupported(ext);
  }

  /**
   * Check if grammar file is available
   * @param {string} ext - File extension
   * @returns {boolean}
   */
  hasGrammar(ext) {
    const normalized = normalizeExtension(ext);
    if (!normalized) return false;
    
    const grammarFile = getGrammarFileForExtension(normalized);
    if (!grammarFile) return false;
    
    if (this.unavailableGrammars.has(grammarFile)) return false;
    if (this.languages.has(grammarFile)) return true;
    
    const grammarPath = path.join(GRAMMAR_DIR, grammarFile);
    return fs.existsSync(grammarPath);
  }

  /**
   * Get cache statistics
   * @returns {{cachedLanguages: number, maxLanguages: number, unavailableGrammars: number}}
   */
  getCacheStats() {
    return {
      cachedLanguages: this.languages.size,
      maxLanguages: this.maxCachedLanguages,
      unavailableGrammars: this.unavailableGrammars.size,
    };
  }

  /**
   * Reset pool state (for testing)
   */
  reset() {
    this.languages.clear();
    this.unavailableGrammars.clear();
    this.loadingPromises.clear();
    this.backgroundDownloadQueue.clear();
    this.backgroundDownloadPromises.clear();
    this.initialized = false;
    this.initPromise = null;
  }
}

// Singleton instance
export const treeSitterPool = new TreeSitterPool();

// Re-export from manifest for backwards compatibility
export { 
  GRAMMAR_MANIFEST,
  getLanguageFamilyForExtension as LANG_FAMILY_LOOKUP,
  getChunkTypesForExtension as CHUNK_NODE_TYPES_LOOKUP,
  getGrammarFileForExtension as GRAMMAR_MAP_LOOKUP,
} from "../core/grammar-manifest.js";

// Legacy exports for backwards compatibility (as constants derived from manifest)
import { getAllSupportedExtensions } from "../core/grammar-manifest.js";

// Build legacy-compatible objects from manifest
const GRAMMAR_MAP = {};
const LANG_FAMILY = {};
const CHUNK_NODE_TYPES = {};

for (const [name, grammar] of Object.entries(GRAMMAR_MANIFEST)) {
  for (const ext of grammar.extensions) {
    GRAMMAR_MAP[ext] = grammar.file;
    LANG_FAMILY[ext] = grammar.family;
  }
  if (!CHUNK_NODE_TYPES[grammar.family]) {
    CHUNK_NODE_TYPES[grammar.family] = new Set(grammar.chunkTypes);
  }
}

export { LANG_FAMILY, CHUNK_NODE_TYPES, GRAMMAR_MAP };
