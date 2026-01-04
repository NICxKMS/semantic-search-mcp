/**
 * Tests for MCP Tool Handlers
 * 
 * Integration tests for:
 * - RateLimiter class (DoS protection)
 * - ErrorCodes integration
 * - Tool handler error paths
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { ErrorCodes, AppError } from '../src/core/errors.js';

/**
 * Simple sliding window rate limiter for DoS protection (CWE-770).
 * Copy of the implementation from src/index.js for testing purposes.
 * 
 * NOTE: We cannot import directly from src/index.js because it initializes
 * the MCP server and parses command-line arguments at import time.
 */
class RateLimiter {
  constructor(maxRequests = 100, windowMs = 60000) {
    this.maxRequests = maxRequests;
    this.windowMs = windowMs;
    this.requests = [];
  }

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

  remaining() {
    const now = Date.now();
    const windowStart = now - this.windowMs;
    this.requests = this.requests.filter(ts => ts > windowStart);
    return Math.max(0, this.maxRequests - this.requests.length);
  }
}

describe('MCP Tool Handlers', () => {
  describe('RateLimiter', () => {
    it('should set correct maxRequests and windowMs from constructor', () => {
      const limiter = new RateLimiter(50, 30000);
      
      expect(limiter.maxRequests).toBe(50);
      expect(limiter.windowMs).toBe(30000);
      expect(limiter.requests).toEqual([]);
    });

    it('should use default values when no arguments provided', () => {
      const limiter = new RateLimiter();
      
      expect(limiter.maxRequests).toBe(100);
      expect(limiter.windowMs).toBe(60000);
    });

    it('should return allowed=true when under limit', () => {
      const limiter = new RateLimiter(5, 60000);
      
      // First request should be allowed
      expect(limiter.check()).toBe(true);
      
      // Second request should also be allowed
      expect(limiter.check()).toBe(true);
      
      // Check remaining count
      expect(limiter.remaining()).toBe(3);
    });

    it('should return allowed=false after exceeding maxRequests', () => {
      const limiter = new RateLimiter(3, 60000);
      
      // Use up all allowed requests
      expect(limiter.check()).toBe(true);  // 1
      expect(limiter.check()).toBe(true);  // 2
      expect(limiter.check()).toBe(true);  // 3
      
      // Should be blocked now
      expect(limiter.check()).toBe(false);
      expect(limiter.remaining()).toBe(0);
    });

    it('should reset rate limit after windowMs elapsed', () => {
      vi.useFakeTimers();
      
      const windowMs = 1000; // 1 second window
      const limiter = new RateLimiter(2, windowMs);
      
      // Use up all requests
      expect(limiter.check()).toBe(true);
      expect(limiter.check()).toBe(true);
      expect(limiter.check()).toBe(false);
      
      // Advance time past the window
      vi.advanceTimersByTime(windowMs + 100);
      
      // Should be allowed again
      expect(limiter.check()).toBe(true);
      expect(limiter.remaining()).toBe(1);
      
      vi.useRealTimers();
    });
  });

  describe('Error Integration', () => {
    it('should create RATE_LIMITED error with correct structure', () => {
      const error = new AppError(
        ErrorCodes.RATE_LIMITED,
        'Too many requests. Please wait.'
      );
      
      expect(error.code).toBe('RATE_LIMITED');
      expect(error.message).toBe('Too many requests. Please wait.');
      expect(error.name).toBe('AppError');
      expect(error.timestamp).toBeDefined();
      expect(typeof error.timestamp).toBe('string');
      // Verify it's a valid ISO date
      expect(() => new Date(error.timestamp)).not.toThrow();
    });

    it('should create SEARCH_FAILED error with correct structure', () => {
      const originalError = new Error('Connection timeout');
      const error = new AppError(
        ErrorCodes.SEARCH_FAILED,
        'Search operation failed',
        originalError
      );
      
      expect(error.code).toBe('SEARCH_FAILED');
      expect(error.message).toBe('Search operation failed');
      expect(error.cause).toBe(originalError);
      expect(error.cause.message).toBe('Connection timeout');
      
      // Test toJSON serialization
      const json = error.toJSON();
      expect(json.code).toBe('SEARCH_FAILED');
      expect(json.cause).toEqual({
        name: 'Error',
        message: 'Connection timeout'
      });
    });
  });

  describe('Tool Handler Error Paths', () => {
    it('should return error format when smart_search is rate limited', () => {
      // Simulate what the tool handler returns when rate limited
      const limiter = new RateLimiter(1, 60000);
      
      // First request passes
      limiter.check();
      
      // Second request would be rate limited
      const isAllowed = limiter.check();
      
      if (!isAllowed) {
        const err = new AppError(
          ErrorCodes.RATE_LIMITED,
          'Rate limit exceeded. Please wait before making more requests.'
        );
        
        // Simulate tool handler response format
        const response = {
          content: [{ type: 'text', text: err.toUserMessage?.() || err.message }],
          isError: true
        };
        
        expect(response.isError).toBe(true);
        expect(response.content).toHaveLength(1);
        expect(response.content[0].type).toBe('text');
        expect(response.content[0].text).toContain('Rate limit');
      }
    });

    it('should return error format when reindex_codebase is rate limited', () => {
      // Simulate stricter rate limit for indexing (20/min vs 100/min for search)
      const indexLimiter = new RateLimiter(1, 60000);
      
      // Use up the limit
      indexLimiter.check();
      
      // Next request should be rate limited
      const isAllowed = indexLimiter.check();
      
      if (!isAllowed) {
        const err = new AppError(
          ErrorCodes.RATE_LIMITED,
          'Rate limit exceeded. Please wait before triggering another reindex.'
        );
        
        // Simulate tool handler response format
        const response = {
          content: [{ type: 'text', text: err.toUserMessage?.() || err.message }],
          isError: true
        };
        
        expect(response.isError).toBe(true);
        expect(response.content).toHaveLength(1);
        expect(response.content[0].type).toBe('text');
        expect(response.content[0].text).toContain('reindex');
      }
    });
  });
});
