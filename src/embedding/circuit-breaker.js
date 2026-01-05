/**
 * @module embedding/circuit-breaker
 * Circuit breaker pattern for fault tolerance in embedding operations.
 * 
 * Implements the circuit breaker pattern to prevent cascading failures:
 * - CLOSED: Normal operation, requests pass through
 * - OPEN: After threshold failures, requests bypass to fallback
 * - HALF_OPEN: After timeout, test if service recovered
 */

import { gpuLog as log } from '../utils/logger.js';

// ============ Constants ============

/**
 * Default configuration for circuit breaker behavior
 * @readonly
 */
export const CIRCUIT_BREAKER_DEFAULTS = {
  /** Number of failures before opening circuit */
  threshold: 3,
  /** Time (ms) before attempting recovery from OPEN state */
  resetTimeout: 60000,
  /** Number of successful requests needed in HALF_OPEN to close circuit */
  halfOpenAttempts: 1
};

/**
 * Circuit breaker states
 * @readonly
 * @enum {string}
 */
export const CircuitState = {
  CLOSED: 'CLOSED',
  OPEN: 'OPEN',
  HALF_OPEN: 'HALF_OPEN'
};

// ============ CircuitBreaker Class ============

/**
 * Circuit breaker for fault tolerance in GPU/embedding operations.
 * 
 * States: CLOSED (normal) → OPEN (failing, use fallback) → HALF_OPEN (testing recovery)
 * 
 * @example
 * ```javascript
 * const breaker = new CircuitBreaker({ threshold: 3, resetTimeout: 60000 });
 * 
 * const result = await breaker.execute(
 *   () => gpuOperation(),      // Primary operation
 *   () => cpuFallback()        // Fallback when circuit is open
 * );
 * ```
 */
export class CircuitBreaker {
  // V8 optimization: explicit property declaration
  /** @type {'CLOSED'|'OPEN'|'HALF_OPEN'} */
  state;
  /** @type {number} */
  failures;
  /** @type {number} */
  successes;
  /** @type {number} */
  failureThreshold;
  /** @type {number} */
  resetTimeout;
  /** @type {number} */
  halfOpenMaxAttempts;
  /** @type {number} */
  halfOpenAttempts;
  /** @type {number|null} */
  lastFailureTime;

  /**
   * Create a new circuit breaker instance.
   * @param {Object} [options={}] - Configuration options
   * @param {number} [options.threshold=3] - Number of failures before opening circuit
   * @param {number} [options.resetTimeout=60000] - Time (ms) before attempting recovery
   * @param {number} [options.halfOpenAttempts=1] - Successes needed in HALF_OPEN to close
   */
  constructor(options = {}) {
    // Initialize all properties explicitly (V8 hidden class optimization)
    this.failureThreshold = options.threshold ?? CIRCUIT_BREAKER_DEFAULTS.threshold;
    this.resetTimeout = options.resetTimeout ?? CIRCUIT_BREAKER_DEFAULTS.resetTimeout;
    this.halfOpenMaxAttempts = options.halfOpenAttempts ?? CIRCUIT_BREAKER_DEFAULTS.halfOpenAttempts;
    
    this.failures = 0;
    this.successes = 0;
    this.state = CircuitState.CLOSED;
    this.lastFailureTime = null;
    this.halfOpenAttempts = 0;
  }
  
  /**
   * Execute an operation with circuit breaker protection.
   * 
   * @template T
   * @param {() => Promise<T>} operation - Primary operation to execute
   * @param {() => Promise<T>} fallback - Fallback operation when circuit is open
   * @returns {Promise<T>} Result from operation or fallback
   */
  async execute(operation, fallback) {
    // Check if we should try to recover from OPEN state
    if (this.state === CircuitState.OPEN) {
      if (Date.now() - this.lastFailureTime > this.resetTimeout) {
        this.state = CircuitState.HALF_OPEN;
        this.halfOpenAttempts = 0;
        log.info('Circuit breaker: HALF_OPEN (attempting recovery)');
      } else {
        return fallback();
      }
    }
    
    try {
      const result = await operation();
      this._recordSuccess();
      return result;
    } catch (err) {
      this._recordFailure(err);
      return fallback();
    }
  }
  
  /**
   * Record a successful operation.
   * In HALF_OPEN state, may transition to CLOSED.
   * In CLOSED state, decays failure count.
   * @private
   */
  _recordSuccess() {
    if (this.state === CircuitState.HALF_OPEN) {
      this.successes++;
      if (this.successes >= this.halfOpenMaxAttempts) {
        this.state = CircuitState.CLOSED;
        this.failures = 0;
        this.successes = 0;
        log.info('Circuit breaker: CLOSED (recovered)');
      }
    } else {
      // Decay failures on success
      this.failures = Math.max(0, this.failures - 1);
    }
  }
  
  /**
   * Record a failed operation.
   * May transition from CLOSED to OPEN or from HALF_OPEN to OPEN.
   * @private
   * @param {Error} err - The error that occurred
   */
  _recordFailure(err) {
    this.failures++;
    this.lastFailureTime = Date.now();
    
    if (this.state === CircuitState.HALF_OPEN) {
      this.state = CircuitState.OPEN;
      log.warn('Circuit breaker: OPEN (recovery failed)');
    } else if (this.failures >= this.failureThreshold) {
      this.state = CircuitState.OPEN;
      log.warn(`Circuit breaker: OPEN after ${this.failures} failures - ${err.message}`);
    }
  }
  
  /**
   * Get current circuit breaker state.
   * @returns {{state: string, failures: number, lastFailureTime: number|null}}
   */
  getState() {
    return {
      state: this.state,
      failures: this.failures,
      lastFailureTime: this.lastFailureTime
    };
  }
  
  /**
   * Reset circuit breaker to initial CLOSED state.
   * Useful for testing or manual recovery.
   */
  reset() {
    this.state = CircuitState.CLOSED;
    this.failures = 0;
    this.successes = 0;
    this.lastFailureTime = null;
  }
}
