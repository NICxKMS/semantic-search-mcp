/**
 * Content Hashing Utilities
 * 
 * Functions for generating content hashes used in change detection.
 */

import crypto from "crypto";

/**
 * Generate MD5 hash for file content to detect changes
 * 
 * @param {string} content - File content to hash
 * @returns {string} MD5 hex digest
 */
export function hashContent(content) {
  return crypto.createHash("md5").update(content).digest("hex");
}
