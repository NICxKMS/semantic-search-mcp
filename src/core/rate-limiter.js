/**
 * Rate Limiting Module
 * 
 * Provides sliding window rate limiters for DoS protection (CWE-770).
 * Used to prevent abuse of search and indexing endpoints.
 * 
 * @module core/rate-limiter
 */

/**
 * Simple sliding window rate limiter for DoS protection (CWE-770).
 * 
 * Implements a sliding window algorithm that tracks request timestamps
 * and enforces a maximum request count within a configurable time window.
 * Used to prevent abuse of search and indexing endpoints.
 * 
 * @class RateLimiter
 * 
 * @example
 * // Create limiter allowing 100 requests per minute
 * const limiter = new RateLimiter(100, 60000);
 * 
 * if (limiter.check()) {
 *   // Process request
 * } else {
 *   // Return 429 Too Many Requests
 * }
 */
export class RateLimiter {
  /**
   * Creates a new rate limiter instance.
   * 
   * @param {number} [maxRequests=100] - Maximum requests allowed per window
   * @param {number} [windowMs=60000] - Time window size in milliseconds
   */
  constructor(maxRequests = 100, windowMs = 60000) {
    /** @type {number} Maximum requests allowed per window */
    this.maxRequests = maxRequests;
    /** @type {number} Window size in milliseconds */
    this.windowMs = windowMs;
    /** @type {number[]} Array of request timestamps within current window */
    this.requests = [];
  }

  /**
   * Checks if a request is allowed under the rate limit.
   * 
   * Implements sliding window: removes expired timestamps, checks capacity,
   * and records the current request if allowed. This method should be called
   * before processing each incoming request.
   * 
   * @returns {boolean} `true` if request is allowed, `false` if rate limited
   * 
   * @example
   * if (!rateLimiter.check()) {
   *   throw new AppError(ErrorCodes.RATE_LIMITED, 'Too many requests');
   * }
   * // Proceed with request handling
   */
  check() {
    const now = Date.now();
    const windowStart = now - this.windowMs;
    
    // Remove old requests outside window
    this.requests = this.requests.filter(ts => ts > windowStart);
    
    // Check if under limit
    if (this.requests.length >= this.maxRequests) {
      return false;
    }
    
    // Add current request
    this.requests.push(now);
    return true;
  }

  /**
   * Gets the number of remaining requests allowed in the current window.
   * 
   * Useful for returning rate limit headers (e.g., `X-RateLimit-Remaining`)
   * or for client-side throttling decisions.
   * 
   * @returns {number} Number of requests remaining (0 if limit reached)
   * 
   * @example
   * const remaining = rateLimiter.remaining();
   * res.setHeader('X-RateLimit-Remaining', remaining);
   */
  remaining() {
    const now = Date.now();
    const windowStart = now - this.windowMs;
    this.requests = this.requests.filter(ts => ts > windowStart);
    return Math.max(0, this.maxRequests - this.requests.length);
  }
}

/**
 * Creates pre-configured rate limiter instances for different operation types.
 * Search operations allow 100 req/min, indexing allows 20 req/min.
 * 
 * @returns {{ searchRateLimiter: RateLimiter, indexRateLimiter: RateLimiter }} Object containing rate limiters
 * @example
 * const { searchRateLimiter, indexRateLimiter } = createRateLimiters();
 */
export function createRateLimiters() {
  return {
    // 100 requests/minute for search operations
    searchRateLimiter: new RateLimiter(100, 60000),
    // 20 requests/minute for indexing operations
    indexRateLimiter: new RateLimiter(20, 60000)
  };
}
