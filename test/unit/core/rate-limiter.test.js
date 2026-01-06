/**
 * Unit tests for RateLimiter
 * 
 * Tests rate limiting functionality including:
 * - Sliding window algorithm correctness
 * - Request counting and limit enforcement
 * - Window expiration and cleanup
 * - Remaining requests calculation
 * - Factory function for pre-configured limiters
 * 
 * @module test/unit/core/rate-limiter.test
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { RateLimiter, createRateLimiters } from "../../../src/core/rate-limiter.js";

describe("RateLimiter", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe("constructor", () => {
    it("should create instance with default values", () => {
      const limiter = new RateLimiter();
      expect(limiter.maxRequests).toBe(100);
      expect(limiter.windowMs).toBe(60000);
      expect(limiter.requests).toEqual([]);
    });

    it("should create instance with custom maxRequests", () => {
      const limiter = new RateLimiter(50);
      expect(limiter.maxRequests).toBe(50);
      expect(limiter.windowMs).toBe(60000);
    });

    it("should create instance with custom maxRequests and windowMs", () => {
      const limiter = new RateLimiter(10, 5000);
      expect(limiter.maxRequests).toBe(10);
      expect(limiter.windowMs).toBe(5000);
    });

    it("should start with empty requests array", () => {
      const limiter = new RateLimiter(5, 1000);
      expect(limiter.requests).toHaveLength(0);
    });
  });

  describe("check", () => {
    describe("happy path", () => {
      it("should allow first request", () => {
        const limiter = new RateLimiter(5, 1000);
        expect(limiter.check()).toBe(true);
      });

      it("should allow requests up to maxRequests limit", () => {
        const limiter = new RateLimiter(3, 1000);
        
        expect(limiter.check()).toBe(true);
        expect(limiter.check()).toBe(true);
        expect(limiter.check()).toBe(true);
        
        expect(limiter.requests).toHaveLength(3);
      });

      it("should record timestamp for each allowed request", () => {
        vi.setSystemTime(new Date(1000));
        const limiter = new RateLimiter(5, 1000);
        
        limiter.check();
        expect(limiter.requests).toContain(1000);
        
        vi.setSystemTime(new Date(1100));
        limiter.check();
        expect(limiter.requests).toContain(1100);
      });
    });

    describe("rate limiting", () => {
      it("should deny request when limit is reached", () => {
        const limiter = new RateLimiter(3, 1000);
        
        limiter.check();
        limiter.check();
        limiter.check();
        
        expect(limiter.check()).toBe(false);
      });

      it("should not record timestamp when request is denied", () => {
        const limiter = new RateLimiter(2, 1000);
        
        limiter.check();
        limiter.check();
        expect(limiter.requests).toHaveLength(2);
        
        limiter.check(); // Denied
        expect(limiter.requests).toHaveLength(2);
      });

      it("should continue denying after limit is reached", () => {
        const limiter = new RateLimiter(1, 1000);
        
        expect(limiter.check()).toBe(true);
        expect(limiter.check()).toBe(false);
        expect(limiter.check()).toBe(false);
        expect(limiter.check()).toBe(false);
      });
    });

    describe("sliding window", () => {
      it("should allow requests after window expires", () => {
        const limiter = new RateLimiter(2, 1000);
        
        vi.setSystemTime(new Date(0));
        limiter.check();
        limiter.check();
        expect(limiter.check()).toBe(false);
        
        // Advance past window
        vi.setSystemTime(new Date(1001));
        expect(limiter.check()).toBe(true);
      });

      it("should remove expired timestamps on check", () => {
        const limiter = new RateLimiter(5, 1000);
        
        vi.setSystemTime(new Date(0));
        limiter.check();
        limiter.check();
        expect(limiter.requests).toHaveLength(2);
        
        // Advance past window
        vi.setSystemTime(new Date(1001));
        limiter.check();
        
        // Old requests should be cleaned, only new one remains
        expect(limiter.requests).toHaveLength(1);
      });

      it("should correctly slide window with mixed old and new requests", () => {
        const limiter = new RateLimiter(3, 1000);
        
        vi.setSystemTime(new Date(0));
        limiter.check(); // t=0
        
        vi.setSystemTime(new Date(500));
        limiter.check(); // t=500
        
        vi.setSystemTime(new Date(800));
        limiter.check(); // t=800
        
        expect(limiter.check()).toBe(false); // Full
        
        // Advance so first request expires
        vi.setSystemTime(new Date(1001));
        expect(limiter.check()).toBe(true); // t=1001
        
        // Now requests at 500, 800, 1001 are in window
        expect(limiter.requests).toHaveLength(3);
      });

      it("should handle window boundary precisely", () => {
        const limiter = new RateLimiter(2, 1000);
        
        vi.setSystemTime(new Date(1000));
        limiter.check();
        
        // Exactly at boundary (should still be in window)
        vi.setSystemTime(new Date(2000));
        limiter.check();
        
        // Just past boundary for first request
        vi.setSystemTime(new Date(2001));
        limiter.check();
        
        // First request at t=1000 should be expired (2001 - 1000 > 1000)
        expect(limiter.requests).toHaveLength(2);
      });
    });

    describe("edge cases", () => {
      it("should handle maxRequests of 0", () => {
        const limiter = new RateLimiter(0, 1000);
        expect(limiter.check()).toBe(false);
      });

      it("should handle maxRequests of 1", () => {
        const limiter = new RateLimiter(1, 1000);
        expect(limiter.check()).toBe(true);
        expect(limiter.check()).toBe(false);
      });

      it("should handle very small window", () => {
        const limiter = new RateLimiter(10, 1);
        
        vi.setSystemTime(new Date(0));
        limiter.check();
        
        vi.setSystemTime(new Date(2));
        expect(limiter.check()).toBe(true);
        expect(limiter.requests).toHaveLength(1); // First one expired
      });

      it("should handle very large maxRequests", () => {
        const limiter = new RateLimiter(1000000, 1000);
        
        for (let i = 0; i < 100; i++) {
          expect(limiter.check()).toBe(true);
        }
      });

      it("should handle rapid sequential calls at same timestamp", () => {
        vi.setSystemTime(new Date(1000));
        const limiter = new RateLimiter(3, 1000);
        
        limiter.check();
        limiter.check();
        limiter.check();
        
        // All at same timestamp
        expect(limiter.requests).toEqual([1000, 1000, 1000]);
        expect(limiter.check()).toBe(false);
      });
    });
  });

  describe("remaining", () => {
    describe("happy path", () => {
      it("should return maxRequests when no requests made", () => {
        const limiter = new RateLimiter(10, 1000);
        expect(limiter.remaining()).toBe(10);
      });

      it("should return correct remaining after some requests", () => {
        const limiter = new RateLimiter(5, 1000);
        
        limiter.check();
        expect(limiter.remaining()).toBe(4);
        
        limiter.check();
        expect(limiter.remaining()).toBe(3);
      });

      it("should return 0 when limit reached", () => {
        const limiter = new RateLimiter(2, 1000);
        
        limiter.check();
        limiter.check();
        
        expect(limiter.remaining()).toBe(0);
      });
    });

    describe("sliding window cleanup", () => {
      it("should clean expired requests when calculating remaining", () => {
        const limiter = new RateLimiter(5, 1000);
        
        vi.setSystemTime(new Date(0));
        limiter.check();
        limiter.check();
        expect(limiter.remaining()).toBe(3);
        
        // Advance past window
        vi.setSystemTime(new Date(1001));
        expect(limiter.remaining()).toBe(5);
      });

      it("should not add request when calling remaining", () => {
        const limiter = new RateLimiter(5, 1000);
        
        limiter.remaining();
        limiter.remaining();
        limiter.remaining();
        
        expect(limiter.requests).toHaveLength(0);
      });
    });

    describe("edge cases", () => {
      it("should never return negative value", () => {
        const limiter = new RateLimiter(2, 1000);
        
        // Manually add more requests than limit (simulate edge case)
        limiter.requests = [Date.now(), Date.now(), Date.now(), Date.now()];
        
        expect(limiter.remaining()).toBe(0);
      });

      it("should handle remaining with zero maxRequests", () => {
        const limiter = new RateLimiter(0, 1000);
        expect(limiter.remaining()).toBe(0);
      });
    });
  });
});

describe("createRateLimiters", () => {
  it("should return object with searchRateLimiter and indexRateLimiter", () => {
    const limiters = createRateLimiters();
    
    expect(limiters).toHaveProperty("searchRateLimiter");
    expect(limiters).toHaveProperty("indexRateLimiter");
  });

  it("should create RateLimiter instances", () => {
    const limiters = createRateLimiters();
    
    expect(limiters.searchRateLimiter).toBeInstanceOf(RateLimiter);
    expect(limiters.indexRateLimiter).toBeInstanceOf(RateLimiter);
  });

  it("should configure searchRateLimiter with 100 req/min", () => {
    const { searchRateLimiter } = createRateLimiters();
    
    expect(searchRateLimiter.maxRequests).toBe(100);
    expect(searchRateLimiter.windowMs).toBe(60000);
  });

  it("should configure indexRateLimiter with 20 req/min", () => {
    const { indexRateLimiter } = createRateLimiters();
    
    expect(indexRateLimiter.maxRequests).toBe(20);
    expect(indexRateLimiter.windowMs).toBe(60000);
  });

  it("should create independent instances each call", () => {
    const first = createRateLimiters();
    const second = createRateLimiters();
    
    expect(first.searchRateLimiter).not.toBe(second.searchRateLimiter);
    expect(first.indexRateLimiter).not.toBe(second.indexRateLimiter);
  });

  it("should create limiters with independent state", () => {
    vi.useFakeTimers();
    
    const { searchRateLimiter, indexRateLimiter } = createRateLimiters();
    
    // Use up search limiter
    for (let i = 0; i < 100; i++) {
      searchRateLimiter.check();
    }
    
    expect(searchRateLimiter.check()).toBe(false);
    expect(indexRateLimiter.check()).toBe(true); // Independent
    
    vi.useRealTimers();
  });
});
