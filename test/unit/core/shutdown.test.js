/**
 * Unit tests for Shutdown Module
 * 
 * Tests graceful shutdown handling including:
 * - Shutdown state management
 * - Signal handler creation and registration
 * - Resource cleanup (watcher, workers, cache)
 * - Error handling during shutdown
 * - Idempotent shutdown behavior
 * - Edge cases with missing/partial dependencies
 * 
 * @module test/unit/core/shutdown.test
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  getShutdownState,
  setShutdownState,
  createShutdownHandler,
  setupShutdown
} from "../../../src/core/shutdown.js";

// Mock logger to avoid noise in tests
vi.mock("../../../src/utils/logger.js", () => ({
  serverLog: {
    info: vi.fn(),
    error: vi.fn()
  }
}));

// These tests must run sequentially because they share module-level shutdown state
describe("Shutdown Module", { concurrent: false, sequential: true }, () => {
  beforeEach(() => {
    setShutdownState(false);
    vi.clearAllMocks();
  });

  afterEach(() => {
    setShutdownState(false);
  });

  // ==========================================================================
  // getShutdownState / setShutdownState Tests
  // ==========================================================================

  describe("getShutdownState / setShutdownState", () => {
    it("returns false initially", () => {
      expect(getShutdownState()).toBe(false);
    });

    it("returns true after setting to true", () => {
      setShutdownState(true);
      expect(getShutdownState()).toBe(true);
    });

    it("can toggle shutdown state", () => {
      setShutdownState(true);
      expect(getShutdownState()).toBe(true);
      setShutdownState(false);
      expect(getShutdownState()).toBe(false);
    });

    it("handles setting same state repeatedly", () => {
      setShutdownState(true);
      setShutdownState(true);
      setShutdownState(true);
      expect(getShutdownState()).toBe(true);
    });
  });

  // ==========================================================================
  // createShutdownHandler Tests
  // ==========================================================================

  describe("createShutdownHandler", () => {
    let mockIndexer;
    let mockCache;
    let mockExit;

    beforeEach(() => {
      mockIndexer = {
        watcher: {
          unsubscribe: vi.fn().mockResolvedValue(undefined)
        },
        terminateWorkers: vi.fn()
      };
      mockCache = {
        flushPendingSave: vi.fn().mockResolvedValue(undefined)
      };
      mockExit = vi.spyOn(process, "exit").mockImplementation(() => {});
    });

    afterEach(() => {
      mockExit.mockRestore();
    });

    it("creates a shutdown handler function", () => {
      const handler = createShutdownHandler({});
      expect(typeof handler).toBe("function");
    });

    it("sets shutdown state to true when called", async () => {
      const handler = createShutdownHandler({});
      await handler("SIGTERM");
      expect(getShutdownState()).toBe(true);
    });

    it("only runs once (idempotent)", async () => {
      const handler = createShutdownHandler({ indexer: mockIndexer, cache: mockCache });

      await handler("SIGTERM");
      await handler("SIGINT");

      expect(mockIndexer.terminateWorkers).toHaveBeenCalledTimes(1);
    });

    it("unsubscribes file watcher", async () => {
      const unsubscribeMock = mockIndexer.watcher.unsubscribe;
      const handler = createShutdownHandler({ indexer: mockIndexer });
      await handler("SIGTERM");

      expect(unsubscribeMock).toHaveBeenCalled();
      expect(mockIndexer.watcher).toBeNull();
    });

    it("terminates workers", async () => {
      const handler = createShutdownHandler({ indexer: mockIndexer });
      await handler("SIGTERM");

      expect(mockIndexer.terminateWorkers).toHaveBeenCalled();
    });

    it("flushes cache", async () => {
      const handler = createShutdownHandler({ cache: mockCache });
      await handler("SIGTERM");

      expect(mockCache.flushPendingSave).toHaveBeenCalled();
    });

    it("handles missing indexer gracefully", async () => {
      const handler = createShutdownHandler({ cache: mockCache });
      await expect(handler("SIGTERM")).resolves.not.toThrow();
    });

    it("handles missing cache gracefully", async () => {
      const handler = createShutdownHandler({ indexer: mockIndexer });
      await expect(handler("SIGTERM")).resolves.not.toThrow();
    });

    it("handles missing watcher gracefully", async () => {
      const indexerNoWatcher = { terminateWorkers: vi.fn() };
      const handler = createShutdownHandler({ indexer: indexerNoWatcher });
      await expect(handler("SIGTERM")).resolves.not.toThrow();
    });

    it("handles cache without flushPendingSave method", async () => {
      const cacheNoFlush = {};
      const handler = createShutdownHandler({ cache: cacheNoFlush });
      await expect(handler("SIGTERM")).resolves.not.toThrow();
    });

    it("calls process.exit(0) after cleanup", async () => {
      const handler = createShutdownHandler({});
      await handler("SIGTERM");
      expect(mockExit).toHaveBeenCalledWith(0);
    });

    it("handles errors during cleanup", async () => {
      mockIndexer.watcher.unsubscribe.mockRejectedValue(new Error("Cleanup failed"));
      const handler = createShutdownHandler({ indexer: mockIndexer });

      await handler("SIGTERM");
      expect(mockExit).toHaveBeenCalledWith(0);
    });

    it("handles null watcher in indexer", async () => {
      const indexerNullWatcher = {
        watcher: null,
        terminateWorkers: vi.fn()
      };
      const handler = createShutdownHandler({ indexer: indexerNullWatcher });
      await expect(handler("SIGTERM")).resolves.not.toThrow();
    });

    it("handles undefined watcher in indexer", async () => {
      const indexerUndefinedWatcher = {
        watcher: undefined,
        terminateWorkers: vi.fn()
      };
      const handler = createShutdownHandler({ indexer: indexerUndefinedWatcher });
      await expect(handler("SIGTERM")).resolves.not.toThrow();
    });

    it("handles null cache gracefully", async () => {
      const handler = createShutdownHandler({ cache: null });
      await expect(handler("SIGTERM")).resolves.not.toThrow();
    });

    it("handles undefined cache gracefully", async () => {
      const handler = createShutdownHandler({ cache: undefined });
      await expect(handler("SIGTERM")).resolves.not.toThrow();
    });

    it("handles async watcher unsubscribe correctly", async () => {
      let unsubscribeCalled = false;
      const asyncIndexer = {
        watcher: {
          unsubscribe: vi.fn().mockImplementation(async () => {
            await new Promise(resolve => setTimeout(resolve, 10));
            unsubscribeCalled = true;
          })
        },
        terminateWorkers: vi.fn()
      };
      const handler = createShutdownHandler({ indexer: asyncIndexer });

      await handler("SIGTERM");

      expect(unsubscribeCalled).toBe(true);
    });

    it("handles async cache flush correctly", async () => {
      let flushCompleted = false;
      const asyncCache = {
        flushPendingSave: vi.fn().mockImplementation(async () => {
          await new Promise(resolve => setTimeout(resolve, 10));
          flushCompleted = true;
        })
      };
      const handler = createShutdownHandler({ cache: asyncCache });

      await handler("SIGTERM");

      expect(flushCompleted).toBe(true);
    });

    it("performs complete cleanup with all dependencies", async () => {
      // Store reference before handler nullifies watcher
      const unsubscribeMock = mockIndexer.watcher.unsubscribe;
      const handler = createShutdownHandler({
        indexer: mockIndexer,
        cache: mockCache
      });

      await handler("SIGTERM");

      expect(unsubscribeMock).toHaveBeenCalledTimes(1);
      expect(mockIndexer.terminateWorkers).toHaveBeenCalledTimes(1);
      expect(mockCache.flushPendingSave).toHaveBeenCalledTimes(1);
      expect(mockExit).toHaveBeenCalledWith(0);
    });

    it("returns early if shutdown already in progress", async () => {
      setShutdownState(true);
      const handler = createShutdownHandler({ indexer: mockIndexer });

      await handler("SIGTERM");

      // Should not call any cleanup methods since already shutting down
      expect(mockIndexer.terminateWorkers).not.toHaveBeenCalled();
      expect(mockExit).not.toHaveBeenCalled();
    });

    it("handles cache flush error gracefully", async () => {
      const errorCache = {
        flushPendingSave: vi.fn().mockRejectedValue(new Error("Flush failed"))
      };
      const handler = createShutdownHandler({ cache: errorCache });

      await handler("SIGTERM");

      expect(mockExit).toHaveBeenCalledWith(0);
    });

    it("handles empty deps object", async () => {
      const handler = createShutdownHandler({});

      await expect(handler("SIGTERM")).resolves.not.toThrow();
      expect(mockExit).toHaveBeenCalledWith(0);
    });
  });

  // ==========================================================================
  // setupShutdown Tests
  // ==========================================================================

  describe("setupShutdown", () => {
    let processOnSpy;
    let registeredHandlers;

    beforeEach(() => {
      registeredHandlers = {};
      processOnSpy = vi.spyOn(process, "on").mockImplementation((signal, handler) => {
        registeredHandlers[signal] = handler;
        return process;
      });
    });

    afterEach(() => {
      processOnSpy.mockRestore();
    });

    it("registers SIGTERM handler", () => {
      setupShutdown({});
      expect(processOnSpy).toHaveBeenCalledWith("SIGTERM", expect.any(Function));
    });

    it("registers SIGINT handler", () => {
      setupShutdown({});
      expect(processOnSpy).toHaveBeenCalledWith("SIGINT", expect.any(Function));
    });

    it("returns the shutdown handler", () => {
      const handler = setupShutdown({});
      expect(typeof handler).toBe("function");
    });

    it("registers exactly two signal handlers", () => {
      setupShutdown({});

      const signalCalls = processOnSpy.mock.calls.filter(
        call => call[0] === "SIGTERM" || call[0] === "SIGINT"
      );
      expect(signalCalls).toHaveLength(2);
    });

    it("registers handlers in correct order (SIGTERM first)", () => {
      setupShutdown({});

      const calls = processOnSpy.mock.calls;
      expect(calls[0][0]).toBe("SIGTERM");
      expect(calls[1][0]).toBe("SIGINT");
    });

    it("SIGTERM handler triggers graceful shutdown", async () => {
      const mockExit = vi.spyOn(process, "exit").mockImplementation(() => {});
      setupShutdown({});

      await registeredHandlers["SIGTERM"]();

      expect(getShutdownState()).toBe(true);
      mockExit.mockRestore();
    });

    it("SIGINT handler triggers graceful shutdown", async () => {
      setShutdownState(false);
      const mockExit = vi.spyOn(process, "exit").mockImplementation(() => {});
      setupShutdown({});

      await registeredHandlers["SIGINT"]();

      expect(getShutdownState()).toBe(true);
      mockExit.mockRestore();
    });

    it("passes indexer to shutdown handler", async () => {
      const mockExit = vi.spyOn(process, "exit").mockImplementation(() => {});
      const mockIndexer = {
        watcher: { unsubscribe: vi.fn().mockResolvedValue(undefined) },
        terminateWorkers: vi.fn()
      };
      setupShutdown({ indexer: mockIndexer });

      await registeredHandlers["SIGTERM"]();

      expect(mockIndexer.terminateWorkers).toHaveBeenCalled();
      mockExit.mockRestore();
    });

    it("passes cache to shutdown handler", async () => {
      setShutdownState(false);
      const mockExit = vi.spyOn(process, "exit").mockImplementation(() => {});
      const mockCache = {
        flushPendingSave: vi.fn().mockResolvedValue(undefined)
      };
      setupShutdown({ cache: mockCache });

      await registeredHandlers["SIGTERM"]();

      expect(mockCache.flushPendingSave).toHaveBeenCalled();
      mockExit.mockRestore();
    });

    it("can be called multiple times (registers multiple handlers)", () => {
      setupShutdown({});
      setupShutdown({});

      expect(processOnSpy).toHaveBeenCalledTimes(4);
    });

    it("each call returns a new handler instance", () => {
      const handler1 = setupShutdown({});
      setShutdownState(false);
      const handler2 = setupShutdown({});

      expect(handler1).not.toBe(handler2);
    });

    it("works with empty deps object", () => {
      expect(() => setupShutdown({})).not.toThrow();
    });
  });

  // ==========================================================================
  // Realistic Scenarios
  // ==========================================================================

  describe("realistic scenarios", () => {
    let mockExit;

    beforeEach(() => {
      mockExit = vi.spyOn(process, "exit").mockImplementation(() => {});
    });

    afterEach(() => {
      mockExit.mockRestore();
    });

    it("handles rapid successive signals (race condition test)", async () => {
      const mockIndexer = {
        watcher: { unsubscribe: vi.fn().mockResolvedValue(undefined) },
        terminateWorkers: vi.fn()
      };
      const handler = createShutdownHandler({ indexer: mockIndexer });

      // Simulate rapid successive signals
      const promises = [
        handler("SIGTERM"),
        handler("SIGINT"),
        handler("SIGTERM")
      ];

      await Promise.all(promises);

      // Should only execute cleanup once
      expect(mockIndexer.terminateWorkers).toHaveBeenCalledTimes(1);
    });

    it("handles slow async cleanup operations", async () => {
      const unsubscribeMock = vi.fn().mockImplementation(
        () => new Promise(resolve => setTimeout(resolve, 50))
      );
      const mockIndexer = {
        watcher: {
          unsubscribe: unsubscribeMock
        },
        terminateWorkers: vi.fn()
      };
      const mockCache = {
        flushPendingSave: vi.fn().mockImplementation(
          () => new Promise(resolve => setTimeout(resolve, 50))
        )
      };

      const handler = createShutdownHandler({
        indexer: mockIndexer,
        cache: mockCache
      });

      await handler("SIGTERM");

      // Use stored reference since handler nullifies watcher
      expect(unsubscribeMock).toHaveBeenCalled();
      expect(mockCache.flushPendingSave).toHaveBeenCalled();
      expect(mockExit).toHaveBeenCalledWith(0);
    });

    it("handles mixed success and failure in cleanup", async () => {
      const mockIndexer = {
        watcher: {
          unsubscribe: vi.fn().mockRejectedValue(new Error("Watcher error"))
        },
        terminateWorkers: vi.fn()
      };
      const mockCache = {
        flushPendingSave: vi.fn().mockResolvedValue(undefined)
      };

      const handler = createShutdownHandler({
        indexer: mockIndexer,
        cache: mockCache
      });

      await handler("SIGTERM");

      // Should still exit gracefully
      expect(mockExit).toHaveBeenCalledWith(0);
    });

    it("maintains correct cleanup order", async () => {
      const callOrder = [];

      const mockIndexer = {
        watcher: {
          unsubscribe: vi.fn().mockImplementation(async () => {
            callOrder.push("watcher.unsubscribe");
          })
        },
        terminateWorkers: vi.fn().mockImplementation(() => {
          callOrder.push("terminateWorkers");
        })
      };
      const mockCache = {
        flushPendingSave: vi.fn().mockImplementation(async () => {
          callOrder.push("cache.flush");
        })
      };

      const handler = createShutdownHandler({
        indexer: mockIndexer,
        cache: mockCache
      });

      await handler("SIGTERM");

      expect(callOrder).toEqual([
        "watcher.unsubscribe",
        "terminateWorkers",
        "cache.flush"
      ]);
    });
  });
});
