/**
 * Content Hashing Utilities
 * 
 * Functions for generating content hashes used in change detection.
 */

import crypto from "crypto";
import { createReadStream } from "fs";

/**
 * Stream-based file hashing for efficient change detection
 * Uses less memory than loading entire file
 * 
 * @param {string} filePath - Absolute path to file
 * @returns {Promise<string>} SHA-256 hex digest (faster than MD5 for large files)
 */
export async function streamHashFile(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = createReadStream(filePath);
    
    stream.on('data', chunk => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
    stream.on('error', reject);
  });
}

/**
 * Generate MD5 hash for file content to detect changes
 * For backward compatibility, still uses MD5
 * 
 * @param {string} content - File content to hash
 * @returns {string} MD5 hex digest
 */
export function hashContent(content) {
  return crypto.createHash("md5").update(content).digest("hex");
}
