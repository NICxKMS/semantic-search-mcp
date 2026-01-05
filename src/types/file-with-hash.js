/**
 * Represents a file with its content hash and metadata.
 * Immutable value object for tracking file identity and changes.
 * 
 * @example
 * const file = new FileWithHash({
 *   path: '/src/index.ts',
 *   hash: 'abc123...',
 *   mtime: Date.now(),
 *   size: 1024
 * });
 * 
 * // Quick change detection
 * if (file.quickHash !== previousFile.quickHash) {
 *   // File may have changed, verify with full hash
 * }
 */
export class FileWithHash {
  #path;
  #hash;
  #mtime;
  #size;

  /**
   * Creates a new FileWithHash instance.
   * 
   * @param {Object} options - File metadata options
   * @param {string} options.path - Absolute or relative file path
   * @param {string} options.hash - SHA-256 content hash
   * @param {number} [options.mtime] - Last modified timestamp (ms since epoch)
   * @param {number} [options.size] - File size in bytes
   * @throws {Error} If path is missing or not a valid string
   */
  constructor({ path, hash, mtime, size }) {
    if (!path || typeof path !== 'string') {
      throw new Error('FileWithHash requires a valid path');
    }
    this.#path = path;
    this.#hash = hash;
    this.#mtime = mtime;
    this.#size = size;
  }

  /** @returns {string} The file path */
  get path() { return this.#path; }
  
  /** @returns {string} The SHA-256 content hash */
  get hash() { return this.#hash; }
  
  /** @returns {number|undefined} Last modified timestamp */
  get mtime() { return this.#mtime; }
  
  /** @returns {number|undefined} File size in bytes */
  get size() { return this.#size; }

  /**
   * Quick hash based on mtime:size for fast change detection.
   * Useful for preliminary filtering before computing full content hash.
   * @returns {string} Combined mtime:size string
   */
  get quickHash() {
    return `${this.#mtime}:${this.#size}`;
  }

  /**
   * Compares equality with another FileWithHash instance.
   * Two files are equal if they have the same path and content hash.
   * 
   * @param {FileWithHash} other - Another FileWithHash to compare
   * @returns {boolean} True if path and hash match
   */
  equals(other) {
    return other instanceof FileWithHash && 
           this.#path === other.path && 
           this.#hash === other.hash;
  }
}
