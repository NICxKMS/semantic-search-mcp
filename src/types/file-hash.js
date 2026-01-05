/**
 * FileHash value object for validated SHA-256 content hashes.
 * Ensures hash format is valid and provides type-safe operations.
 * Immutable after construction.
 * 
 * @example
 * // Direct construction (throws on invalid)
 * const hash = new FileHash('a'.repeat(64));
 * 
 * // Safe construction (returns null on invalid)
 * const maybeHash = FileHash.tryCreate(userInput);
 * if (maybeHash) {
 *   console.log(maybeHash.value);
 * }
 * 
 * // Validation without construction
 * if (FileHash.isValid(value)) {
 *   // value is a valid SHA-256 hash string
 * }
 */
export class FileHash {
  #value;

  /**
   * SHA-256 hash pattern: exactly 64 hexadecimal characters.
   * @type {RegExp}
   */
  static PATTERN = /^[a-f0-9]{64}$/i;

  /**
   * Creates a new FileHash instance from a SHA-256 hash string.
   * The hash is normalized to lowercase.
   * 
   * @param {string} value - SHA-256 hash string (64 hex characters)
   * @throws {Error} If hash format is invalid (not 64 hex chars)
   */
  constructor(value) {
    if (!FileHash.isValid(value)) {
      throw new Error(`Invalid hash format: expected 64 hex chars, got "${value?.slice(0, 20)}..."`);
    }
    this.#value = value.toLowerCase();
    Object.freeze(this);
  }

  /**
   * Validates hash format without throwing an error.
   * Use this for preliminary validation before construction.
   * 
   * @param {string} value - Value to validate
   * @returns {boolean} True if value is a valid SHA-256 hash string
   */
  static isValid(value) {
    return typeof value === 'string' && FileHash.PATTERN.test(value);
  }

  /**
   * Safely creates a FileHash from a value, returning null if invalid.
   * Preferred over constructor when dealing with untrusted input.
   * 
   * @param {string} value - Value to convert to FileHash
   * @returns {FileHash|null} FileHash instance or null if invalid
   */
  static tryCreate(value) {
    try {
      return new FileHash(value);
    } catch {
      return null;
    }
  }

  /**
   * Compare equality with another FileHash.
   * @param {FileHash} other
   * @returns {boolean}
   */
  equals(other) {
    return other instanceof FileHash && this.#value === other.toString();
  }

  /**
   * Get the hash value as string.
   * @returns {string}
   */
  toString() {
    return this.#value;
  }

  /**
   * Get the hash value (alias for toString).
   * @returns {string}
   */
  get value() {
    return this.#value;
  }

  /**
   * For JSON serialization.
   * @returns {string}
   */
  toJSON() {
    return this.#value;
  }
}
