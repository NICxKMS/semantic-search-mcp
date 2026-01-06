/**
 * Unit tests for CircuitBreaker
 * 
 * Tests circuit breaker pattern implementation:
 * - State machine transitions: CLOSED -> OPEN -> HALF_OPEN -> CLOSED
 * - Failure threshold handling
 * - Reset timeout behavior
 * - Fallback execution when circuit is open
 * - Recovery detection in HALF_OPEN state
 * - Success decay in CLOSED state
 * - Manual reset functionality
 * 
 * @module test/unit/embedding/circuit-breaker.test
 */

import { describe, it, expect, vi, afterEach } from "vitest";
import {
  CircuitBreaker,
  CircuitState,
  CIRCUIT_BREAKER_DEFAULTS
} from "../../../src/embedding/circuit-breaker.js";

// Mock logger to avoid noise in tests
vi.mock("../../../src/utils/logger.js", () => ({
  gpuLog: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn()
  }
}));

describe("CircuitBreaker", () => {
  afterEach(() => {
    vi.clearAllMocks();
    vi.restoreAllMocks();
  });

  // ============ Constants Tests ============

  describe("Constants", () => {
    it("should export CircuitState enum with correct values", () => {
      expect(CircuitState.CLOSED).toBe("CLOSED");
      expect(CircuitState.OPEN).toBe("OPEN");
      expect(CircuitState.HALF_OPEN).toBe("HALF_OPEN");
    });

    it("should export CIRCUIT_BREAKER_DEFAULTS with correct values", () => {
      expect(CIRCUIT_BREAKER_DEFAULTS.threshold).toBe(3);
      expect(CIRCUIT_BREAKER_DEFAULTS.resetTimeout).toBe(60000);
      expect(CIRCUIT_BREAKER_DEFAULTS.halfOpenAttempts).toBe(1);
    });
  });

  // ============ Constructor Tests ============

  describe("constructor", () => {
    it("should initialize with default values when no options provided", () => {
      const breaker = new CircuitBreaker();
      const state = breaker.getState();

      expect(state.state).toBe(CircuitState.CLOSED);
      expect(state.failures).toBe(0);
      expect(state.lastFailureTime).toBeNull();
      expect(breaker.failureThreshold).toBe(CIRCUIT_BREAKER_DEFAULTS.threshold);
      expect(breaker.resetTimeout).toBe(CIRCUIT_BREAKER_DEFAULTS.resetTimeout);
      expect(breaker.halfOpenMaxAttempts).toBe(CIRCUIT_BREAKER_DEFAULTS.halfOpenAttempts);
    });

    it("should initialize with custom options", () => {
      const breaker = new CircuitBreaker({
        threshold: 5,
        resetTimeout: 10000,
        halfOpenAttempts: 3
      });

      expect(breaker.failureThreshold).toBe(5);
      expect(breaker.resetTimeout).toBe(10000);
      expect(breaker.halfOpenMaxAttempts).toBe(3);
    });

    it("should start in CLOSED state with zero failures", () => {
      const breaker = new CircuitBreaker();
      const state = breaker.getState();

      expect(state.state).toBe(CircuitState.CLOSED);
      expect(state.failures).toBe(0);
      expect(state.lastFailureTime).toBeNull();
    });
  });

  // ============ CLOSED State Tests ============

  describe("CLOSED state", () => {
    it("should execute primary operation successfully", async () => {
      const breaker = new CircuitBreaker({ threshold: 3 });
      const operation = vi.fn().mockResolvedValue("success");
      const fallback = vi.fn().mockResolvedValue("fallback");

      const result = await breaker.execute(operation, fallback);

      expect(result).toBe("success");
      expect(operation).toHaveBeenCalledTimes(1);
      expect(fallback).not.toHaveBeenCalled();
    });

    it("should execute fallback when operation fails but stay CLOSED below threshold", async () => {
      const breaker = new CircuitBreaker({ threshold: 3 });
      const operation = vi.fn().mockRejectedValue(new Error("fail"));
      const fallback = vi.fn().mockResolvedValue("fallback");

      const result = await breaker.execute(operation, fallback);

      expect(result).toBe("fallback");
      expect(breaker.getState().state).toBe(CircuitState.CLOSED);
      expect(breaker.getState().failures).toBe(1);
    });

    it("should increment failure count on operation failure", async () => {
      const breaker = new CircuitBreaker({ threshold: 5 });
      const operation = vi.fn().mockRejectedValue(new Error("fail"));
      const fallback = vi.fn().mockResolvedValue("fallback");

      await breaker.execute(operation, fallback);
      expect(breaker.getState().failures).toBe(1);

      await breaker.execute(operation, fallback);
      expect(breaker.getState().failures).toBe(2);
    });

    it("should decay failure count on success", async () => {
      const breaker = new CircuitBreaker({ threshold: 5 });
      const failOp = vi.fn().mockRejectedValue(new Error("fail"));
      const successOp = vi.fn().mockResolvedValue("success");
      const fallback = vi.fn().mockResolvedValue("fallback");

      // Add two failures
      await breaker.execute(failOp, fallback);
      await breaker.execute(failOp, fallback);
      expect(breaker.getState().failures).toBe(2);

      // Success should decay failures
      await breaker.execute(successOp, fallback);
      expect(breaker.getState().failures).toBe(1);

      await breaker.execute(successOp, fallback);
      expect(breaker.getState().failures).toBe(0);
    });

    it("should not decay failures below zero", async () => {
      const breaker = new CircuitBreaker({ threshold: 3 });
      const successOp = vi.fn().mockResolvedValue("success");
      const fallback = vi.fn().mockResolvedValue("fallback");

      // Multiple successes should not go below 0
      await breaker.execute(successOp, fallback);
      await breaker.execute(successOp, fallback);
      await breaker.execute(successOp, fallback);

      expect(breaker.getState().failures).toBe(0);
    });

    it("should record lastFailureTime on failure", async () => {
      const breaker = new CircuitBreaker({ threshold: 3 });
      const operation = vi.fn().mockRejectedValue(new Error("fail"));
      const fallback = vi.fn().mockResolvedValue("fallback");

      const before = Date.now();
      await breaker.execute(operation, fallback);
      const after = Date.now();

      const { lastFailureTime } = breaker.getState();
      expect(lastFailureTime).toBeGreaterThanOrEqual(before);
      expect(lastFailureTime).toBeLessThanOrEqual(after);
    });
  });

  // ============ CLOSED -> OPEN Transition Tests ============

  describe("CLOSED -> OPEN transition", () => {
    it("should transition to OPEN when failures reach threshold", async () => {
      const breaker = new CircuitBreaker({ threshold: 3 });
      const operation = vi.fn().mockRejectedValue(new Error("fail"));
      const fallback = vi.fn().mockResolvedValue("fallback");

      // 3 failures should trigger OPEN
      await breaker.execute(operation, fallback);
      await breaker.execute(operation, fallback);
      await breaker.execute(operation, fallback);

      expect(breaker.getState().state).toBe(CircuitState.OPEN);
      expect(breaker.getState().failures).toBe(3);
    });

    it("should not transition with failures below threshold", async () => {
      const breaker = new CircuitBreaker({ threshold: 3 });
      const operation = vi.fn().mockRejectedValue(new Error("fail"));
      const fallback = vi.fn().mockResolvedValue("fallback");

      await breaker.execute(operation, fallback);
      await breaker.execute(operation, fallback);

      expect(breaker.getState().state).toBe(CircuitState.CLOSED);
      expect(breaker.getState().failures).toBe(2);
    });
  });

  // ============ OPEN State Tests ============

  describe("OPEN state", () => {
    it("should skip operation and return fallback in OPEN state", async () => {
      const breaker = new CircuitBreaker({ threshold: 1 });
      breaker.state = CircuitState.OPEN;
      breaker.failures = 1;
      breaker.lastFailureTime = Date.now();
      
      let operationCallCount = 0;
      let fallbackCallCount = 0;
      const operation = async () => { operationCallCount++; return "success"; };
      const fallback = async () => { fallbackCallCount++; return "fallback"; };

      const result = await breaker.execute(operation, fallback);

      expect(result).toBe("fallback");
      expect(operationCallCount).toBe(0);
      expect(fallbackCallCount).toBe(1);
    });

    it("should stay OPEN before resetTimeout expires", async () => {
      const breaker = new CircuitBreaker({ threshold: 1, resetTimeout: 60000 });
      breaker.state = CircuitState.OPEN;
      breaker.failures = 1;
      breaker.lastFailureTime = Date.now();
      
      const operation = vi.fn().mockResolvedValue("success");
      const fallback = vi.fn().mockResolvedValue("fallback");

      // Execute immediately - should stay OPEN
      await breaker.execute(operation, fallback);

      expect(breaker.getState().state).toBe(CircuitState.OPEN);
      expect(operation).not.toHaveBeenCalled();
    });

    it("should transition to HALF_OPEN after resetTimeout expires", async () => {
      const breaker = new CircuitBreaker({ threshold: 1, resetTimeout: 1000 });
      breaker.state = CircuitState.OPEN;
      breaker.failures = 1;
      breaker.lastFailureTime = Date.now() - 1001;
      
      let operationCalled = false;
      const operation = async () => { operationCalled = true; return "success"; };
      const fallback = async () => "fallback";

      await breaker.execute(operation, fallback);

      expect(breaker.getState().state).toBe(CircuitState.CLOSED);
      expect(operationCalled).toBe(true);
    });
  });

  // ============ OPEN -> HALF_OPEN Transition Tests ============

  describe("OPEN -> HALF_OPEN transition", () => {
    it("should transition to HALF_OPEN after resetTimeout", async () => {
      const breaker = new CircuitBreaker({ threshold: 1, resetTimeout: 1000 });
      breaker.state = CircuitState.OPEN;
      breaker.failures = 1;
      // Set lastFailureTime to simulate time elapsed
      breaker.lastFailureTime = Date.now() - 1001;

      let operationCalled = false;
      const operation = async () => { operationCalled = true; return "success"; };
      const fallback = async () => "fallback";

      // This should transition to HALF_OPEN and try operation
      await breaker.execute(operation, fallback);

      // After success in HALF_OPEN with halfOpenAttempts=1, it should be CLOSED
      expect(breaker.getState().state).toBe(CircuitState.CLOSED);
      expect(operationCalled).toBe(true);
    });

    it("should reset halfOpenAttempts counter on transition", async () => {
      const breaker = new CircuitBreaker({ threshold: 1, resetTimeout: 1000, halfOpenAttempts: 2 });
      breaker.state = CircuitState.OPEN;
      breaker.failures = 1;
      breaker.lastFailureTime = Date.now() - 1001;

      const operation = vi.fn().mockResolvedValue("success");
      const fallback = vi.fn().mockResolvedValue("fallback");

      await breaker.execute(operation, fallback);

      // Should be HALF_OPEN (needs 2 successes to close)
      expect(breaker.getState().state).toBe(CircuitState.HALF_OPEN);
      expect(breaker.halfOpenAttempts).toBe(0);
      expect(breaker.successes).toBe(1);
    });
  });

  // ============ HALF_OPEN State Tests ============

  describe("HALF_OPEN state", () => {
    it("should execute operation in HALF_OPEN state", async () => {
      const breaker = new CircuitBreaker({ threshold: 1, halfOpenAttempts: 1 });
      breaker.state = CircuitState.HALF_OPEN;
      breaker.halfOpenAttempts = 0;
      breaker.successes = 0;
      
      let operationCalled = false;
      const operation = async () => { operationCalled = true; return "success"; };
      const fallback = async () => "fallback";

      const result = await breaker.execute(operation, fallback);

      expect(result).toBe("success");
      expect(operationCalled).toBe(true);
    });

    it("should increment success counter on success", async () => {
      const breaker = new CircuitBreaker({ threshold: 1, halfOpenAttempts: 3 });
      breaker.state = CircuitState.HALF_OPEN;
      breaker.halfOpenAttempts = 0;
      breaker.successes = 0;
      
      const operation = vi.fn().mockResolvedValue("success");
      const fallback = vi.fn().mockResolvedValue("fallback");

      await breaker.execute(operation, fallback);

      expect(breaker.successes).toBe(1);
    });

    it("should transition to CLOSED after enough successes", async () => {
      const breaker = new CircuitBreaker({ threshold: 1, halfOpenAttempts: 2 });
      breaker.state = CircuitState.HALF_OPEN;
      breaker.halfOpenAttempts = 0;
      breaker.successes = 0;
      
      const operation = vi.fn().mockResolvedValue("success");
      const fallback = vi.fn().mockResolvedValue("fallback");

      await breaker.execute(operation, fallback);
      expect(breaker.getState().state).toBe(CircuitState.HALF_OPEN);

      await breaker.execute(operation, fallback);
      expect(breaker.getState().state).toBe(CircuitState.CLOSED);
    });

    it("should transition to OPEN on failure", async () => {
      const breaker = new CircuitBreaker({ threshold: 1, halfOpenAttempts: 1 });
      breaker.state = CircuitState.HALF_OPEN;
      breaker.halfOpenAttempts = 0;
      breaker.successes = 0;
      
      const operation = vi.fn().mockRejectedValue(new Error("fail"));
      const fallback = vi.fn().mockResolvedValue("fallback");

      await breaker.execute(operation, fallback);

      expect(breaker.getState().state).toBe(CircuitState.OPEN);
    });
  });

  // ============ HALF_OPEN -> CLOSED Transition Tests ============

  describe("HALF_OPEN -> CLOSED transition", () => {
    it("should transition to CLOSED after reaching halfOpenAttempts successes", async () => {
      const breaker = new CircuitBreaker({ threshold: 1, halfOpenAttempts: 2 });
      breaker.state = CircuitState.HALF_OPEN;
      breaker.successes = 0;

      const operation = vi.fn().mockResolvedValue("success");
      const fallback = vi.fn().mockResolvedValue("fallback");

      await breaker.execute(operation, fallback);
      expect(breaker.getState().state).toBe(CircuitState.HALF_OPEN);
      expect(breaker.successes).toBe(1);

      await breaker.execute(operation, fallback);
      expect(breaker.getState().state).toBe(CircuitState.CLOSED);
    });

    it("should reset failures and successes on transition to CLOSED", async () => {
      const breaker = new CircuitBreaker({ threshold: 1, halfOpenAttempts: 1 });
      breaker.state = CircuitState.HALF_OPEN;
      breaker.failures = 5;
      breaker.successes = 0;

      const operation = vi.fn().mockResolvedValue("success");
      const fallback = vi.fn().mockResolvedValue("fallback");

      await breaker.execute(operation, fallback);

      expect(breaker.getState().state).toBe(CircuitState.CLOSED);
      expect(breaker.getState().failures).toBe(0);
      expect(breaker.successes).toBe(0);
    });
  });

  // ============ HALF_OPEN -> OPEN Transition Tests ============

  describe("HALF_OPEN -> OPEN transition", () => {
    it("should transition to OPEN on single failure in HALF_OPEN", async () => {
      const breaker = new CircuitBreaker({ threshold: 3, halfOpenAttempts: 2 });
      breaker.state = CircuitState.HALF_OPEN;
      breaker.successes = 0;

      const operation = vi.fn().mockRejectedValue(new Error("fail"));
      const fallback = vi.fn().mockResolvedValue("fallback");

      await breaker.execute(operation, fallback);

      expect(breaker.getState().state).toBe(CircuitState.OPEN);
    });

    it("should update lastFailureTime on HALF_OPEN failure", async () => {
      const breaker = new CircuitBreaker({ threshold: 3, halfOpenAttempts: 2 });
      breaker.state = CircuitState.HALF_OPEN;
      breaker.lastFailureTime = null;

      const operation = vi.fn().mockRejectedValue(new Error("fail"));
      const fallback = vi.fn().mockResolvedValue("fallback");

      const before = Date.now();
      await breaker.execute(operation, fallback);
      const after = Date.now();

      const { lastFailureTime } = breaker.getState();
      expect(lastFailureTime).toBeGreaterThanOrEqual(before);
      expect(lastFailureTime).toBeLessThanOrEqual(after);
    });
  });

  // ============ Full State Machine Cycle Tests ============

  describe("Full state machine cycle", () => {
    it("should complete CLOSED -> OPEN -> HALF_OPEN -> CLOSED cycle", async () => {
      const breaker = new CircuitBreaker({
        threshold: 2,
        resetTimeout: 1000,
        halfOpenAttempts: 1
      });

      const failOp = vi.fn().mockRejectedValue(new Error("fail"));
      const successOp = vi.fn().mockResolvedValue("success");
      const fallback = vi.fn().mockResolvedValue("fallback");

      // CLOSED: 2 failures -> OPEN
      expect(breaker.getState().state).toBe(CircuitState.CLOSED);
      await breaker.execute(failOp, fallback);
      await breaker.execute(failOp, fallback);
      expect(breaker.getState().state).toBe(CircuitState.OPEN);

      // OPEN: Simulate timeout elapsed
      breaker.lastFailureTime = Date.now() - 1001;

      // Execute should transition to HALF_OPEN and succeed
      await breaker.execute(successOp, fallback);
      expect(breaker.getState().state).toBe(CircuitState.CLOSED);
    });

    it("should complete CLOSED -> OPEN -> HALF_OPEN -> OPEN cycle on failure", async () => {
      const breaker = new CircuitBreaker({
        threshold: 2,
        resetTimeout: 1000,
        halfOpenAttempts: 1
      });

      const failOp = vi.fn().mockRejectedValue(new Error("fail"));
      const fallback = vi.fn().mockResolvedValue("fallback");

      // CLOSED: 2 failures -> OPEN
      await breaker.execute(failOp, fallback);
      await breaker.execute(failOp, fallback);
      expect(breaker.getState().state).toBe(CircuitState.OPEN);

      // OPEN: Simulate timeout elapsed
      breaker.lastFailureTime = Date.now() - 1001;

      // HALF_OPEN: Failure should go back to OPEN
      await breaker.execute(failOp, fallback);
      expect(breaker.getState().state).toBe(CircuitState.OPEN);
    });

    it("should handle multiple recovery attempts", async () => {
      const breaker = new CircuitBreaker({
        threshold: 1,
        resetTimeout: 1000,
        halfOpenAttempts: 1
      });

      const failOp = vi.fn().mockRejectedValue(new Error("fail"));
      const successOp = vi.fn().mockResolvedValue("success");
      const fallback = vi.fn().mockResolvedValue("fallback");

      // First cycle: CLOSED -> OPEN -> HALF_OPEN -> OPEN
      await breaker.execute(failOp, fallback);
      expect(breaker.getState().state).toBe(CircuitState.OPEN);

      breaker.lastFailureTime = Date.now() - 1001;
      await breaker.execute(failOp, fallback);
      expect(breaker.getState().state).toBe(CircuitState.OPEN);

      // Second cycle: OPEN -> HALF_OPEN -> CLOSED
      breaker.lastFailureTime = Date.now() - 1001;
      await breaker.execute(successOp, fallback);
      expect(breaker.getState().state).toBe(CircuitState.CLOSED);
    });
  });

  // ============ reset() Method Tests ============

  describe("reset()", () => {
    it("should reset to CLOSED state", () => {
      const breaker = new CircuitBreaker({ threshold: 1 });
      breaker.state = CircuitState.OPEN;
      breaker.failures = 5;
      breaker.lastFailureTime = Date.now();

      breaker.reset();

      expect(breaker.getState().state).toBe(CircuitState.CLOSED);
    });

    it("should reset failures to zero", () => {
      const breaker = new CircuitBreaker({ threshold: 5 });
      breaker.failures = 3;

      breaker.reset();

      expect(breaker.getState().failures).toBe(0);
    });

    it("should reset successes to zero", () => {
      const breaker = new CircuitBreaker({ threshold: 5 });
      breaker.successes = 3;

      breaker.reset();

      expect(breaker.successes).toBe(0);
    });

    it("should reset lastFailureTime to null", () => {
      const breaker = new CircuitBreaker({ threshold: 5 });
      breaker.lastFailureTime = Date.now();

      breaker.reset();

      expect(breaker.getState().lastFailureTime).toBeNull();
    });

    it("should allow fresh start after reset from OPEN", async () => {
      const breaker = new CircuitBreaker({ threshold: 2 });
      const failOp = vi.fn().mockRejectedValue(new Error("fail"));
      const successOp = vi.fn().mockResolvedValue("success");
      const fallback = vi.fn().mockResolvedValue("fallback");

      // Get to OPEN state
      await breaker.execute(failOp, fallback);
      await breaker.execute(failOp, fallback);
      expect(breaker.getState().state).toBe(CircuitState.OPEN);

      // Reset and verify fresh start
      breaker.reset();
      expect(breaker.getState().state).toBe(CircuitState.CLOSED);

      // Should execute primary operation again
      const result = await breaker.execute(successOp, fallback);
      expect(result).toBe("success");
      expect(successOp).toHaveBeenCalled();
    });
  });

  // ============ getState() Method Tests ============

  describe("getState()", () => {
    it("should return current state", () => {
      const breaker = new CircuitBreaker();
      const state = breaker.getState();

      expect(state).toHaveProperty("state");
      expect(state).toHaveProperty("failures");
      expect(state).toHaveProperty("lastFailureTime");
    });

    it("should return a snapshot, not a reference", () => {
      const breaker = new CircuitBreaker();
      const state1 = breaker.getState();

      breaker.failures = 5;
      const state2 = breaker.getState();

      expect(state1.failures).toBe(0);
      expect(state2.failures).toBe(5);
    });

    it("should reflect state changes after operations", async () => {
      const breaker = new CircuitBreaker({ threshold: 2 });
      const failOp = vi.fn().mockRejectedValue(new Error("fail"));
      const fallback = vi.fn().mockResolvedValue("fallback");

      expect(breaker.getState().state).toBe(CircuitState.CLOSED);
      expect(breaker.getState().failures).toBe(0);

      await breaker.execute(failOp, fallback);
      expect(breaker.getState().failures).toBe(1);

      await breaker.execute(failOp, fallback);
      expect(breaker.getState().state).toBe(CircuitState.OPEN);
    });
  });

  // ============ Edge Cases Tests ============

  describe("Edge cases", () => {
    it("should handle threshold of 1", async () => {
      const breaker = new CircuitBreaker({ threshold: 1 });
      const operation = vi.fn().mockRejectedValue(new Error("fail"));
      const fallback = vi.fn().mockResolvedValue("fallback");

      await breaker.execute(operation, fallback);

      expect(breaker.getState().state).toBe(CircuitState.OPEN);
    });

    it("should handle very large threshold", async () => {
      const breaker = new CircuitBreaker({ threshold: 1000 });
      const operation = vi.fn().mockRejectedValue(new Error("fail"));
      const fallback = vi.fn().mockResolvedValue("fallback");

      // Execute many times but stay below threshold
      for (let i = 0; i < 100; i++) {
        await breaker.execute(operation, fallback);
      }

      expect(breaker.getState().state).toBe(CircuitState.CLOSED);
      expect(breaker.getState().failures).toBe(100);
    });

    it("should handle operation that throws synchronously", async () => {
      const breaker = new CircuitBreaker({ threshold: 1 });
      const operation = vi.fn().mockImplementation(() => {
        throw new Error("sync error");
      });
      const fallback = vi.fn().mockResolvedValue("fallback");

      const result = await breaker.execute(operation, fallback);

      expect(result).toBe("fallback");
      expect(breaker.getState().state).toBe(CircuitState.OPEN);
    });

    it("should handle fallback that throws", async () => {
      const breaker = new CircuitBreaker({ threshold: 1 });
      breaker.state = CircuitState.OPEN;
      breaker.lastFailureTime = Date.now();

      const operation = vi.fn().mockResolvedValue("success");
      const fallback = vi.fn().mockRejectedValue(new Error("fallback error"));

      await expect(breaker.execute(operation, fallback)).rejects.toThrow("fallback error");
    });

    it("should handle null/undefined returns from operation", async () => {
      const breaker = new CircuitBreaker({ threshold: 3 });
      const nullOp = vi.fn().mockResolvedValue(null);
      const undefinedOp = vi.fn().mockResolvedValue(undefined);
      const fallback = vi.fn().mockResolvedValue("fallback");

      const result1 = await breaker.execute(nullOp, fallback);
      expect(result1).toBeNull();

      const result2 = await breaker.execute(undefinedOp, fallback);
      expect(result2).toBeUndefined();
    });

    it("should handle zero resetTimeout", async () => {
      const breaker = new CircuitBreaker({ threshold: 1, resetTimeout: 0 });
      const operation = vi.fn().mockRejectedValue(new Error("fail"));
      const successOp = vi.fn().mockResolvedValue("success");
      const fallback = vi.fn().mockResolvedValue("fallback");

      // Trigger OPEN
      await breaker.execute(operation, fallback);
      expect(breaker.getState().state).toBe(CircuitState.OPEN);

      // With resetTimeout=0, any positive elapsed time should transition
      // Set lastFailureTime to 1ms ago
      breaker.lastFailureTime = Date.now() - 1;

      await breaker.execute(successOp, fallback);
      // Should have recovered
      expect(breaker.getState().state).toBe(CircuitState.CLOSED);
    });

    it("should preserve operation return type", async () => {
      const breaker = new CircuitBreaker({ threshold: 3 });
      const objectOp = vi.fn().mockResolvedValue({ key: "value", nested: { a: 1 } });
      const arrayOp = vi.fn().mockResolvedValue([1, 2, 3]);
      const fallback = vi.fn().mockResolvedValue("fallback");

      const objResult = await breaker.execute(objectOp, fallback);
      expect(objResult).toEqual({ key: "value", nested: { a: 1 } });

      const arrResult = await breaker.execute(arrayOp, fallback);
      expect(arrResult).toEqual([1, 2, 3]);
    });
  });

  // ============ Concurrent Execution Tests ============

  describe("Concurrent execution", () => {
    it("should handle concurrent operations in CLOSED state", async () => {
      const breaker = new CircuitBreaker({ threshold: 5 });
      let callCount = 0;
      const operation = vi.fn().mockImplementation(async () => {
        callCount++;
        return "success";
      });
      const fallback = vi.fn().mockResolvedValue("fallback");

      const results = await Promise.all([
        breaker.execute(operation, fallback),
        breaker.execute(operation, fallback),
        breaker.execute(operation, fallback)
      ]);

      expect(results).toEqual(["success", "success", "success"]);
      expect(callCount).toBe(3);
    });

    it("should handle concurrent failures approaching threshold", async () => {
      const breaker = new CircuitBreaker({ threshold: 3 });
      const operation = vi.fn().mockImplementation(async () => {
        throw new Error("fail");
      });
      const fallback = vi.fn().mockResolvedValue("fallback");

      const results = await Promise.all([
        breaker.execute(operation, fallback),
        breaker.execute(operation, fallback),
        breaker.execute(operation, fallback)
      ]);

      expect(results).toEqual(["fallback", "fallback", "fallback"]);
      // Due to race conditions, final state depends on timing
      expect(breaker.getState().failures).toBeGreaterThanOrEqual(3);
    });

    it("should handle concurrent operations in OPEN state", async () => {
      const breaker = new CircuitBreaker({ threshold: 1, resetTimeout: 60000 });
      breaker.state = CircuitState.OPEN;
      breaker.lastFailureTime = Date.now();

      const operation = vi.fn().mockResolvedValue("success");
      const fallback = vi.fn().mockResolvedValue("fallback");

      const results = await Promise.all([
        breaker.execute(operation, fallback),
        breaker.execute(operation, fallback),
        breaker.execute(operation, fallback)
      ]);

      expect(results).toEqual(["fallback", "fallback", "fallback"]);
      expect(operation).not.toHaveBeenCalled();
      expect(fallback).toHaveBeenCalledTimes(3);
    });
  });
});
