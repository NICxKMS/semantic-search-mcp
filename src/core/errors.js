/**
 * Error Handling Module
 * 
 * Standardized error types and codes for the semantic-search-mcp codebase.
 * Provides consistent error handling across all modules.
 * 
 * @module core/errors
 */

// ============================================================================
// Error Codes
// ============================================================================

/**
 * Standardized error codes for application errors.
 * Use these codes when creating AppError instances.
 * @readonly
 * @enum {string}
 */
export const ErrorCodes = Object.freeze({
  /** Configuration is invalid or missing required fields */
  INVALID_CONFIG: 'INVALID_CONFIG',
  
  /** Indexing operation failed */
  INDEX_FAILED: 'INDEX_FAILED',
  
  /** Search operation failed */
  SEARCH_FAILED: 'SEARCH_FAILED',
  
  /** Embedding generation failed */
  EMBEDDING_FAILED: 'EMBEDDING_FAILED',
  
  /** Cache file is corrupted or unreadable */
  CACHE_CORRUPTED: 'CACHE_CORRUPTED',
  
  /** Rate limit exceeded */
  RATE_LIMITED: 'RATE_LIMITED',
  
  /** File not found or inaccessible */
  FILE_NOT_FOUND: 'FILE_NOT_FOUND',
  
  /** Tree-sitter grammar failed to load */
  GRAMMAR_LOAD_FAILED: 'GRAMMAR_LOAD_FAILED'
});

// ============================================================================
// AppError Class
// ============================================================================

/**
 * Application-specific error class with standardized properties.
 * Extends native Error with additional context for debugging.
 * 
 * @extends Error
 * @example
 * throw new AppError(ErrorCodes.SEARCH_FAILED, 'Query timed out', originalError);
 */
export class AppError extends Error {
  /**
   * Create an AppError instance.
   * @param {string} code - Error code from ErrorCodes enum
   * @param {string} message - Human-readable error message
   * @param {Error} [cause] - Original error that caused this error
   */
  constructor(code, message, cause = null) {
    super(message);
    
    /** @type {string} Error code from ErrorCodes */
    this.code = code;
    
    /** @type {string} Error name for stack traces */
    this.name = 'AppError';
    
    /** @type {Error|null} Original error that caused this error */
    this.cause = cause;
    
    /** @type {string} ISO timestamp when error was created */
    this.timestamp = new Date().toISOString();
    
    // Capture stack trace (V8 engines only)
    if (Error.captureStackTrace) {
      Error.captureStackTrace(this, AppError);
    }
  }

  /**
   * Convert error to a plain object for logging/serialization.
   * @returns {Object} Plain object representation
   */
  toJSON() {
    return {
      name: this.name,
      code: this.code,
      message: this.message,
      timestamp: this.timestamp,
      cause: this.cause ? {
        name: this.cause.name,
        message: this.cause.message
      } : null,
      stack: this.stack
    };
  }

  /**
   * Create a user-friendly error message.
   * @returns {string} Formatted error message
   */
  toUserMessage() {
    return `[${this.code}] ${this.message}`;
  }
}

// ============================================================================
// Helper Functions
// ============================================================================

/**
 * Wrap an unknown error with an AppError.
 * Useful for catching errors from external libraries and normalizing them.
 * 
 * @param {Error|unknown} error - The original error
 * @param {string} code - Error code from ErrorCodes
 * @param {string} [message] - Optional custom message (defaults to original error message)
 * @returns {AppError} Wrapped error
 * @example
 * try {
 *   await externalApi.call();
 * } catch (err) {
 *   throw wrapError(err, ErrorCodes.SEARCH_FAILED, 'External API call failed');
 * }
 */
export function wrapError(error, code, message = null) {
  // If already an AppError, return as-is (preserves original context)
  if (error instanceof AppError) {
    return error;
  }
  
  // Extract message from error or use provided message
  const errorMessage = message || (error instanceof Error ? error.message : String(error));
  const cause = error instanceof Error ? error : null;
  
  return new AppError(code, errorMessage, cause);
}

/**
 * Check if an error is an AppError with a specific code.
 * 
 * @param {Error|unknown} error - Error to check
 * @param {string} code - Error code to match
 * @returns {boolean} True if error matches the code
 * @example
 * if (isErrorCode(err, ErrorCodes.RATE_LIMITED)) {
 *   // Handle rate limiting specifically
 * }
 */
export function isErrorCode(error, code) {
  return error instanceof AppError && error.code === code;
}
