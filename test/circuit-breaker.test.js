import { describe, it, expect, beforeEach, vi } from 'vitest';
import { CircuitBreaker, CircuitState, CIRCUIT_BREAKER_DEFAULTS } from '../src/embedding/circuit-breaker.js';

describe('CircuitBreaker', () => {
  let breaker;

  beforeEach(() => {
    breaker = new CircuitBreaker({
      threshold: 3,
      resetTimeout: 1000,
      halfOpenAttempts: 1
    });
  });

  describe('initial state', () => {
    it('should start in CLOSED state', () => {
      const state = breaker.getState();
      expect(state.state).toBe('CLOSED');
      expect(state.failures).toBe(0);
      expect(state.lastFailureTime).toBe(null);
    });
  });

  describe('CLOSED → OPEN transition', () => {
    it('should remain CLOSED after failures below threshold', async () => {
      const operation = vi.fn().mockRejectedValue(new Error('fail'));
      const fallback = vi.fn().mockResolvedValue('fallback');

      // 2 failures (threshold is 3)
      await breaker.execute(operation, fallback);
      await breaker.execute(operation, fallback);

      expect(breaker.getState().state).toBe('CLOSED');
      expect(breaker.getState().failures).toBe(2);
      expect(fallback).toHaveBeenCalledTimes(2);
    });

    it('should transition to OPEN after reaching failure threshold', async () => {
      const operation = vi.fn().mockRejectedValue(new Error('fail'));
      const fallback = vi.fn().mockResolvedValue('fallback');

      // 3 failures (threshold is 3)
      await breaker.execute(operation, fallback);
      await breaker.execute(operation, fallback);
      await breaker.execute(operation, fallback);

      expect(breaker.getState().state).toBe('OPEN');
      expect(breaker.getState().failures).toBe(3);
    });

    it('should use fallback immediately when OPEN', async () => {
      const operation = vi.fn().mockResolvedValue('success');
      const fallback = vi.fn().mockResolvedValue('fallback');

      // Force OPEN state
      breaker.failures = 3;
      breaker.state = 'OPEN';
      breaker.lastFailureTime = Date.now();

      const result = await breaker.execute(operation, fallback);

      expect(result).toBe('fallback');
      expect(operation).not.toHaveBeenCalled();
      expect(fallback).toHaveBeenCalledTimes(1);
    });
  });

  describe('OPEN → HALF_OPEN transition', () => {
    it('should transition to HALF_OPEN after resetTimeout', async () => {
      const operation = vi.fn().mockResolvedValue('success');
      const fallback = vi.fn().mockResolvedValue('fallback');

      // Force OPEN state with expired timeout
      breaker.state = 'OPEN';
      breaker.failures = 3;
      breaker.lastFailureTime = Date.now() - 2000; // 2 seconds ago (timeout is 1 second)

      await breaker.execute(operation, fallback);

      // Should have transitioned to HALF_OPEN and called operation
      expect(operation).toHaveBeenCalledTimes(1);
    });

    it('should stay OPEN if resetTimeout not elapsed', async () => {
      const operation = vi.fn().mockResolvedValue('success');
      const fallback = vi.fn().mockResolvedValue('fallback');

      // Force OPEN state with recent failure
      breaker.state = 'OPEN';
      breaker.failures = 3;
      breaker.lastFailureTime = Date.now() - 100; // 100ms ago (timeout is 1 second)

      const result = await breaker.execute(operation, fallback);

      expect(result).toBe('fallback');
      expect(operation).not.toHaveBeenCalled();
      expect(breaker.getState().state).toBe('OPEN');
    });
  });

  describe('HALF_OPEN → CLOSED transition', () => {
    it('should transition to CLOSED after successful operation in HALF_OPEN', async () => {
      const operation = vi.fn().mockResolvedValue('success');
      const fallback = vi.fn().mockResolvedValue('fallback');

      // Force HALF_OPEN state
      breaker.state = 'HALF_OPEN';
      breaker.failures = 3;
      breaker.successes = 0;

      const result = await breaker.execute(operation, fallback);

      expect(result).toBe('success');
      expect(breaker.getState().state).toBe('CLOSED');
      expect(breaker.getState().failures).toBe(0);
    });
  });

  describe('HALF_OPEN → OPEN transition', () => {
    it('should transition back to OPEN if operation fails in HALF_OPEN', async () => {
      const operation = vi.fn().mockRejectedValue(new Error('still failing'));
      const fallback = vi.fn().mockResolvedValue('fallback');

      // Force HALF_OPEN state
      breaker.state = 'HALF_OPEN';
      breaker.failures = 3;
      breaker.successes = 0;

      const result = await breaker.execute(operation, fallback);

      expect(result).toBe('fallback');
      expect(breaker.getState().state).toBe('OPEN');
    });
  });

  describe('success decay in CLOSED state', () => {
    it('should decay failure count on success', async () => {
      const operation = vi.fn().mockResolvedValue('success');
      const fallback = vi.fn();

      // Start with 2 failures
      breaker.failures = 2;

      await breaker.execute(operation, fallback);

      // Should decay by 1
      expect(breaker.getState().failures).toBe(1);
    });

    it('should not decay below zero', async () => {
      const operation = vi.fn().mockResolvedValue('success');
      const fallback = vi.fn();

      breaker.failures = 0;

      await breaker.execute(operation, fallback);

      expect(breaker.getState().failures).toBe(0);
    });
  });

  describe('reset', () => {
    it('should reset all state', () => {
      breaker.state = 'OPEN';
      breaker.failures = 5;
      breaker.successes = 2;
      breaker.lastFailureTime = Date.now();

      breaker.reset();

      const state = breaker.getState();
      expect(state.state).toBe('CLOSED');
      expect(state.failures).toBe(0);
      expect(state.lastFailureTime).toBe(null);
    });
  });

  describe('full cycle: CLOSED → OPEN → HALF_OPEN → CLOSED', () => {
    it('should complete full recovery cycle', async () => {
      const failingOp = vi.fn().mockRejectedValue(new Error('fail'));
      const succeedingOp = vi.fn().mockResolvedValue('success');
      const fallback = vi.fn().mockResolvedValue('fallback');

      // 1. Start CLOSED, reach threshold
      await breaker.execute(failingOp, fallback);
      await breaker.execute(failingOp, fallback);
      await breaker.execute(failingOp, fallback);
      expect(breaker.getState().state).toBe('OPEN');

      // 2. While OPEN, use fallback
      const openResult = await breaker.execute(succeedingOp, fallback);
      expect(openResult).toBe('fallback');
      expect(succeedingOp).not.toHaveBeenCalled();

      // 3. Simulate timeout expiry
      breaker.lastFailureTime = Date.now() - 2000;

      // 4. Next call transitions to HALF_OPEN and tries operation
      const halfOpenResult = await breaker.execute(succeedingOp, fallback);
      expect(halfOpenResult).toBe('success');
      expect(breaker.getState().state).toBe('CLOSED');
      expect(breaker.getState().failures).toBe(0);
    });
  });
});
