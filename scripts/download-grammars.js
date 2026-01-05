#!/usr/bin/env node
/**
 * Tree-sitter Grammar Downloader
 *
 * Downloads WASM grammar files from individual tree-sitter npm packages.
 * Each package (e.g., tree-sitter-javascript) includes a .wasm built with
 * compatible ABI for web-tree-sitter.
 *
 * Features:
 * - Uses grammar-manifest.js as single source of truth
 * - Atomic writes (temp → rename)
 * - Request timeout (10s)
 * - Fallback CDN (jsdelivr → unpkg)
 * - Parallel downloads (bounded concurrency)
 * - Retry with exponential backoff
 * - Security: WASM magic number validation (CWE-918)
 *
 * Usage:
 *   node scripts/download-grammars.js           # Download all grammars
 *   node scripts/download-grammars.js js py     # Download specific grammars
 *   node scripts/download-grammars.js --force   # Force re-download
 *
 * @module scripts/download-grammars
 */

import fs from "fs";
import path from "path";
import https from "https";
import crypto from "crypto";
import { fileURLToPath } from "url";
import { createRequire } from "module";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);

// Import from single source of truth
import {
  GRAMMAR_MANIFEST,
  getGrammarForExtension,
  getAllSupportedExtensions,
  getAllGrammarNames,
  getGrammarVersions,
} from "../src/core/grammar-manifest.js";

// Security: WASM magic bytes (0x00 0x61 0x73 0x6D = "\0asm")
const WASM_MAGIC = Buffer.from([0x00, 0x61, 0x73, 0x6D]);

/**
 * Validate that a file is a valid WASM binary
 * Security: Prevents supply chain attacks via tampered grammar files (CWE-918)
 * @param {string} filePath - Path to the downloaded file
 * @returns {{valid: boolean, error?: string}}
 */
function validateWasmFile(filePath) {
  try {
    const fd = fs.openSync(filePath, 'r');
    const buffer = Buffer.alloc(4);
    fs.readSync(fd, buffer, 0, 4, 0);
    fs.closeSync(fd);
    
    if (!buffer.equals(WASM_MAGIC)) {
      return { valid: false, error: 'Invalid WASM magic bytes - file may be corrupted or tampered' };
    }
    
    return { valid: true };
  } catch (err) {
    return { valid: false, error: `Validation error: ${err.message}` };
  }
}

/**
 * Find grammar directory - uses package installation directory for distribution
 * When run from scripts/, downloads to src/text/grammars (dev mode)
 * When bundled, downloads to dist/grammars (same as tree-sitter-pool.js)
 * @returns {string}
 */
function findGrammarDir() {
  // When run directly from scripts/download-grammars.js (dev mode)
  const devGrammarDir = path.join(__dirname, "..", "src", "text", "grammars");

  // When bundled, use same directory as the bundle
  const bundledGrammarDir = path.join(__dirname, "grammars");

  // Check if we're in dev mode (scripts folder exists)
  if (__dirname.endsWith("scripts") || __dirname.includes(path.sep + "scripts")) {
    return devGrammarDir;
  }

  // Bundled mode - grammars go in package installation directory
  return bundledGrammarDir;
}

const GRAMMAR_DIR = findGrammarDir();

// Download settings
const REQUEST_TIMEOUT_MS = 10000;
const MAX_RETRIES = 3;
const CONCURRENCY = 4;

/**
 * Get download URL for a grammar
 */
function getDownloadUrls(grammar) {
  const { package: pkg, version, file, subdir = "" } = grammar;
  return [
    `https://cdn.jsdelivr.net/npm/${pkg}@${version}/${subdir}${file}`,
    `https://unpkg.com/${pkg}@${version}/${subdir}${file}`,
  ];
}

/**
 * Download a file from URL with timeout
 * @param {string} url - URL to download
 * @param {string} destPath - Final destination path
 * @returns {Promise<{success: boolean, size?: number, error?: string}>}
 */
function downloadFile(url, destPath) {
  return new Promise((resolve) => {
    const tempPath = destPath + ".tmp";

    const handleError = (error) => {
      // Clean up temp file
      try {
        fs.unlinkSync(tempPath);
      } catch {}
      resolve({ success: false, error: error.message || String(error) });
    };

    const download = (currentUrl, redirectCount = 0) => {
      if (redirectCount > 5) {
        resolve({ success: false, error: "Too many redirects" });
        return;
      }

      const req = https.get(currentUrl, (response) => {
        // Follow redirects
        if (
          response.statusCode >= 300 &&
          response.statusCode < 400 &&
          response.headers.location
        ) {
          let redirectUrl = response.headers.location;
          if (redirectUrl.startsWith("/")) {
            const urlObj = new URL(currentUrl);
            redirectUrl = `${urlObj.protocol}//${urlObj.host}${redirectUrl}`;
          }
          download(redirectUrl, redirectCount + 1);
          return;
        }

        if (response.statusCode !== 200) {
          resolve({
            success: false,
            error: `HTTP ${response.statusCode}: ${response.statusMessage}`,
          });
          return;
        }

        const file = fs.createWriteStream(tempPath);
        let size = 0;

        response.on("data", (chunk) => {
          size += chunk.length;
        });

        response.pipe(file);

        file.on("finish", () => {
          file.close(() => {
            try {
              // Atomic rename: temp → final
              fs.renameSync(tempPath, destPath);
              resolve({ success: true, size });
            } catch (err) {
              handleError(err);
            }
          });
        });

        file.on("error", handleError);
      });

      // Request timeout
      req.setTimeout(REQUEST_TIMEOUT_MS, () => {
        req.destroy();
        handleError(new Error(`Request timeout after ${REQUEST_TIMEOUT_MS}ms`));
      });

      req.on("error", handleError);
    };

    download(url);
  });
}

/**
 * Download with retry and CDN fallback
 * @param {object} grammar - Grammar configuration
 * @param {string} destPath - Destination path
 * @returns {Promise<{success: boolean, size?: number, error?: string}>}
 */
async function downloadWithFallback(grammar, destPath) {
  let lastError = null;
  const urls = getDownloadUrls(grammar);

  for (const url of urls) {
    for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
      const result = await downloadFile(url, destPath);

      if (result.success) {
        return result;
      }

      lastError = result.error;

      // Don't retry on 404 (file doesn't exist on this CDN)
      if (result.error?.includes("HTTP 404")) {
        break; // Try next CDN
      }

      // Exponential backoff: 500ms, 1s, 2s
      if (attempt < MAX_RETRIES) {
        await new Promise((r) => setTimeout(r, 500 * Math.pow(2, attempt - 1)));
      }
    }
  }

  return { success: false, error: `All CDNs failed: ${lastError}` };
}

/**
 * Format bytes to human readable
 */
function formatBytes(bytes) {
  if (bytes < 1024) return bytes + " B";
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + " KB";
  return (bytes / (1024 * 1024)).toFixed(1) + " MB";
}

/**
 * Download a single grammar if not already present
 * @param {string} name - Grammar name (e.g., "javascript", "python")
 * @param {object} options - Options
 * @returns {Promise<{name: string, status: string, size?: number, error?: string}>}
 */
export async function downloadGrammar(name, options = {}) {
  const { force = false, silent = false } = options;

  const grammar = GRAMMAR_MANIFEST[name];
  if (!grammar) {
    return { name, status: "unknown", error: `Unknown grammar: ${name}` };
  }

  // Security: Validate filename
  if (
    grammar.file.includes("/") ||
    grammar.file.includes("\\") ||
    grammar.file.includes("..") ||
    !grammar.file.endsWith(".wasm")
  ) {
    return { name, status: "failed", error: "Invalid grammar filename" };
  }

  const destPath = path.join(GRAMMAR_DIR, grammar.file);

  // Security: Ensure path is within GRAMMAR_DIR
  const resolvedPath = path.resolve(destPath);
  if (!resolvedPath.startsWith(path.resolve(GRAMMAR_DIR))) {
    return { name, status: "failed", error: "Path traversal detected" };
  }

  // Check if already exists (skip if not forcing)
  if (!force) {
    try {
      await fs.promises.access(destPath, fs.constants.F_OK);
      const stats = await fs.promises.stat(destPath);
      if (stats.size > 10000) {
        // Valid WASM should be > 10KB
        if (!silent) {
          console.log(
            `[OK] ${name}: Already exists (${formatBytes(stats.size)})`
          );
        }
        return { name, status: "exists", size: stats.size };
      }
    } catch {
      // File doesn't exist, proceed with download
    }
  }

  if (!silent) {
    process.stdout.write(`[DL] ${name}: Downloading...`);
  }

  const result = await downloadWithFallback(grammar, destPath);

  if (result.success) {
    // Security: Validate WASM magic bytes (CWE-918)
    const validation = validateWasmFile(destPath);
    if (!validation.valid) {
      try {
        fs.unlinkSync(destPath);
      } catch {
        // Ignore cleanup errors
      }
      if (!silent) {
        console.log(`\r[X] ${name}: ${validation.error}`);
      }
      return { name, status: "failed", error: validation.error };
    }

    if (!silent) {
      console.log(`\r[OK] ${name}: Downloaded (${formatBytes(result.size)})`);
    }
    return { name, status: "downloaded", size: result.size };
  } else {
    if (!silent) {
      console.log(`\r[X] ${name}: Failed - ${result.error}`);
    }
    return { name, status: "failed", error: result.error };
  }
}

/**
 * Download grammars with bounded parallelism
 * @param {string[]} [names] - Grammar names to download (default: all)
 * @param {object} options - Options
 * @returns {Promise<object[]>}
 */
export async function downloadGrammars(names = null, options = {}) {
  // Ensure grammars directory exists (async, idempotent with recursive: true)
  await fs.promises.mkdir(GRAMMAR_DIR, { recursive: true });

  const toDownload = names || getAllGrammarNames();
  const results = [];

  // Bounded parallelism
  for (let i = 0; i < toDownload.length; i += CONCURRENCY) {
    const batch = toDownload.slice(i, i + CONCURRENCY);
    const batchResults = await Promise.all(
      batch.map((name) => downloadGrammar(name, options))
    );
    results.push(...batchResults);
  }

  return results;
}

/**
 * Download grammar for a specific file extension
 * @param {string} ext - File extension (without dot)
 * @returns {Promise<{success: boolean, grammar?: string, file?: string, error?: string}>}
 */
export async function ensureGrammarForExtension(ext) {
  const grammar = getGrammarForExtension(ext);
  if (!grammar) {
    return { success: false, error: `No grammar for extension: ${ext}` };
  }
  
  const result = await downloadGrammar(grammar.name, { silent: true });
  // Explicit success check (not just "not failed")
  const success = result.status === "downloaded" || result.status === "exists";
  return {
    success,
    grammar: grammar.name,
    file: grammar.file,
    error: success ? undefined : result.error,
  };
}

// Re-export from manifest for backwards compatibility
export { 
  GRAMMAR_MANIFEST, 
  getAllSupportedExtensions as getSupportedExtensions, 
  getGrammarForExtension,
  getGrammarVersions,
  GRAMMAR_DIR 
};

// CLI entry point
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const force = args.includes("--force") || args.includes("-f");
  const names = args.filter((a) => !a.startsWith("-"));

  console.log("Tree-sitter Grammar Downloader (individual npm packages)");
  console.log(`Target: ${GRAMMAR_DIR}\n`);

  downloadGrammars(names.length > 0 ? names : null, { force })
    .then((results) => {
      console.log("");
      const downloaded = results.filter(
        (r) => r.status === "downloaded"
      ).length;
      const existing = results.filter((r) => r.status === "exists").length;
      const failed = results.filter((r) => r.status === "failed").length;

      console.log(
        `Summary: ${downloaded} downloaded, ${existing} existing, ${failed} failed`
      );

      if (failed > 0) {
        process.exit(1);
      }
    })
    .catch((err) => {
      console.error("Error:", err.message);
      process.exit(1);
    });
}
