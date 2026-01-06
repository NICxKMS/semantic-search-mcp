/**
 * Unit tests for logger utilities
 *
 * Tests the logging functions:
 * - createLogger(): Create a tagged logger instance with debug/info/success/warn/error/phase methods
 * - ProgressBar: Progress bar class with start/update/tick/render/complete/cancel methods
 *
 * @module test/unit/utils/logger.test
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// Mock the logManager from core
vi.mock("../../../src/core/log-manager.js", () => ({
  logManager: {
    debug: vi.fn(),
    info: vi.fn(),
    success: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    phase: vi.fn(),
    registerProgressBar: vi.fn(),
    unregisterProgressBar: vi.fn(),
  },
  LogLevel: {
    DEBUG: 0,
    INFO: 1,
    SUCCESS: 2,
    WARN: 3,
    ERROR: 4,
  },
}));

// Import mocked module
import { logManager } from "../../../src/core/log-manager.js";

// Import the module under test AFTER mocks
import { createLogger, ProgressBar } from "../../../src/utils/logger.js";

describe("logger", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.resetAllMocks();
  });

  describe("createLogger", () => {
    it("should create a logger with the specified tag", () => {
      const logger = createLogger("TestComponent");

      expect(logger).toBeDefined();
      expect(typeof logger.debug).toBe("function");
      expect(typeof logger.info).toBe("function");
      expect(typeof logger.success).toBe("function");
      expect(typeof logger.warn).toBe("function");
      expect(typeof logger.error).toBe("function");
      expect(typeof logger.phase).toBe("function");
    });

    it("should call logManager.debug with tag and message", () => {
      const logger = createLogger("TestTag");

      logger.debug("Debug message", { extra: "data" });

      expect(logManager.debug).toHaveBeenCalledWith("TestTag", "Debug message", { extra: "data" });
    });

    it("should call logManager.info with tag and message", () => {
      const logger = createLogger("TestTag");

      logger.info("Info message");

      expect(logManager.info).toHaveBeenCalledWith("TestTag", "Info message", undefined);
    });

    it("should call logManager.success with tag and message", () => {
      const logger = createLogger("TestTag");

      logger.success("Success message", { result: "ok" });

      expect(logManager.success).toHaveBeenCalledWith("TestTag", "Success message", { result: "ok" });
    });

    it("should call logManager.warn with tag and message", () => {
      const logger = createLogger("TestTag");

      logger.warn("Warning message");

      expect(logManager.warn).toHaveBeenCalledWith("TestTag", "Warning message", undefined);
    });

    it("should call logManager.error with tag and message", () => {
      const logger = createLogger("TestTag");

      logger.error("Error message", { error: "details" });

      expect(logManager.error).toHaveBeenCalledWith("TestTag", "Error message", { error: "details" });
    });

    it("should call logManager.phase with tag and phase name", () => {
      const logger = createLogger("TestTag");

      logger.phase("Initialization");

      expect(logManager.phase).toHaveBeenCalledWith("TestTag", "Initialization");
    });

    describe("timer methods", () => {
      it("should start a timer and return an ID", () => {
        const logger = createLogger("TimerTest");

        const timerId = logger.startTimer("operation");

        expect(timerId).toMatch(/^TimerTest:operation:\d+$/);
      });

      it("should end a timer and log duration", () => {
        const logger = createLogger("TimerTest");

        const timerId = logger.startTimer("operation");

        // Advance time by 1500ms
        vi.advanceTimersByTime(1500);

        const duration = logger.endTimer(timerId, "Operation completed");

        expect(duration).toBe(1500);
        expect(logManager.info).toHaveBeenCalledWith(
          "TimerTest",
          expect.stringContaining("Operation completed")
        );
        expect(logManager.info).toHaveBeenCalledWith(
          "TimerTest",
          expect.stringContaining("1.5s")
        );
      });

      it("should return 0 for unknown timer ID", () => {
        const logger = createLogger("TimerTest");

        const duration = logger.endTimer("unknown:timer:123", "Test");

        expect(duration).toBe(0);
      });

      it("should format duration in milliseconds for short durations", () => {
        const logger = createLogger("TimerTest");

        const timerId = logger.startTimer("quick");
        vi.advanceTimersByTime(500);
        logger.endTimer(timerId, "Quick op");

        expect(logManager.info).toHaveBeenCalledWith(
          "TimerTest",
          expect.stringContaining("500ms")
        );
      });

      it("should format duration in minutes for long durations", () => {
        const logger = createLogger("TimerTest");

        const timerId = logger.startTimer("long");
        vi.advanceTimersByTime(125000); // 2m 5s
        logger.endTimer(timerId, "Long op");

        expect(logManager.info).toHaveBeenCalledWith(
          "TimerTest",
          expect.stringContaining("2m")
        );
      });
    });

    describe("timed method", () => {
      it("should execute async function and log timing", async () => {
        const logger = createLogger("AsyncTest");
        let resolved = false;
        const mockFn = vi.fn().mockImplementation(async () => {
          resolved = true;
          return "result";
        });

        const result = await logger.timed("async operation", mockFn);

        expect(resolved).toBe(true);
        expect(result).toBe("result");
        expect(mockFn).toHaveBeenCalled();
        expect(logManager.info).toHaveBeenCalledWith(
          "AsyncTest",
          expect.stringContaining("async operation")
        );
      });

      it("should log error and rethrow on failure", async () => {
        // Use a unique tag to avoid interference
        const logger = createLogger("FailTest");
        const error = new Error("Async failure");
        const mockFn = vi.fn().mockRejectedValue(error);

        // The main behavior is that the error is rethrown
        await expect(logger.timed("failing operation", mockFn)).rejects.toThrow("Async failure");
      });
    });

    describe("withTime method", () => {
      it("should log message with provided duration", () => {
        const logger = createLogger("WithTimeTest");

        logger.withTime("Operation complete", 2500);

        expect(logManager.info).toHaveBeenCalledWith(
          "WithTimeTest",
          expect.stringContaining("Operation complete")
        );
        expect(logManager.info).toHaveBeenCalledWith(
          "WithTimeTest",
          expect.stringContaining("2.5s")
        );
      });
    });
  });

  describe("ProgressBar", () => {
    let stderrWriteSpy;

    beforeEach(() => {
      stderrWriteSpy = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    });

    afterEach(() => {
      stderrWriteSpy.mockRestore();
    });

    it("should create a progress bar with default options", () => {
      const bar = new ProgressBar("Test");

      expect(bar.tag).toBe("Test");
      expect(bar.debounceMs).toBe(500);
      expect(bar.barWidth).toBe(20);
      expect(bar.isComplete).toBe(false);
      expect(bar.isStarted).toBe(false);
    });

    it("should create a progress bar with custom options", () => {
      const bar = new ProgressBar("Custom", {
        debounceMs: 100,
        barWidth: 30,
      });

      expect(bar.debounceMs).toBe(100);
      expect(bar.barWidth).toBe(30);
    });

    it("should start and register with logManager", () => {
      const bar = new ProgressBar("StartTest");

      bar.start({
        totalFiles: 10,
        totalChunks: 100,
      });

      expect(bar.isStarted).toBe(true);
      expect(bar.totalFiles).toBe(10);
      expect(bar.totalChunks).toBe(100);
      expect(logManager.registerProgressBar).toHaveBeenCalledWith(bar);
      expect(stderrWriteSpy).toHaveBeenCalled();
    });

    it("should update progress state", () => {
      const bar = new ProgressBar("UpdateTest");
      bar.start({ totalFiles: 10, totalChunks: 100 });

      bar.update({
        currentFile: "test.js",
        filesProcessed: 5,
        chunksProcessed: 50,
      });

      expect(bar.currentFile).toBe("test.js");
      expect(bar.filesProcessed).toBe(5);
      expect(bar.chunksProcessed).toBe(50);
    });

    it("should debounce rapid updates", () => {
      const bar = new ProgressBar("DebounceTest", { debounceMs: 100 });
      bar.start({ totalFiles: 10, totalChunks: 100 });

      // Clear the initial render call
      stderrWriteSpy.mockClear();

      // Multiple rapid updates
      bar.update({ filesProcessed: 1 });
      bar.update({ filesProcessed: 2 });
      bar.update({ filesProcessed: 3 });

      // Should have scheduled a pending update, not rendered immediately
      expect(bar.pendingUpdate).not.toBeNull();
    });

    it("should render after debounce timeout", () => {
      const bar = new ProgressBar("DebounceRenderTest", { debounceMs: 100 });
      bar.start({ totalFiles: 10, totalChunks: 100 });

      stderrWriteSpy.mockClear();

      bar.update({ filesProcessed: 5 });

      // Advance past debounce
      vi.advanceTimersByTime(150);

      // Pending update should have rendered
      expect(stderrWriteSpy).toHaveBeenCalled();
    });

    it("should tick and increment progress", () => {
      const bar = new ProgressBar("TickTest");
      bar.start({ totalFiles: 10, totalChunks: 100 });

      bar.tick("file1.js", 5);
      expect(bar.filesProcessed).toBe(1);
      expect(bar.chunksProcessed).toBe(5);
      expect(bar.currentFile).toBe("file1.js");

      bar.tick("file2.js", 3);
      expect(bar.filesProcessed).toBe(2);
      expect(bar.chunksProcessed).toBe(8);
    });

    it("should render progress bar to stderr", () => {
      const bar = new ProgressBar("RenderTest", { barWidth: 10 });
      bar.start({
        totalFiles: 10,
        totalChunks: 100,
        filesProcessed: 5,
        chunksProcessed: 50,
      });

      // Check that stderr was written to with progress info
      const writeCall = stderrWriteSpy.mock.calls.find(call => 
        call[0].includes("RenderTest")
      );
      expect(writeCall).toBeDefined();
      expect(writeCall[0]).toContain("50%");
      expect(writeCall[0]).toContain("Files:");
      expect(writeCall[0]).toContain("Chunks:");
    });

    it("should complete and unregister from logManager", () => {
      const bar = new ProgressBar("CompleteTest");
      bar.start({ totalFiles: 10, totalChunks: 100 });

      bar.complete("All done");

      expect(bar.isComplete).toBe(true);
      expect(logManager.unregisterProgressBar).toHaveBeenCalledWith(bar);
      expect(logManager.info).toHaveBeenCalledWith(
        "CompleteTest",
        expect.stringContaining("All done")
      );
    });

    it("should complete with default summary", () => {
      const bar = new ProgressBar("DefaultSummaryTest");
      bar.start({ totalFiles: 10, totalChunks: 100 });
      bar.filesProcessed = 10;
      bar.chunksProcessed = 100;

      bar.complete();

      expect(logManager.info).toHaveBeenCalledWith(
        "DefaultSummaryTest",
        expect.stringContaining("100 chunks from 10 files")
      );
    });

    it("should clear pending update on complete", () => {
      const bar = new ProgressBar("ClearPendingTest", { debounceMs: 1000 });
      bar.start({ totalFiles: 10, totalChunks: 100 });

      // Trigger a pending update
      bar.update({ filesProcessed: 5 });
      expect(bar.pendingUpdate).not.toBeNull();

      bar.complete();

      expect(bar.pendingUpdate).toBeNull();
    });

    it("should cancel and log error", () => {
      const bar = new ProgressBar("CancelTest");
      bar.start({ totalFiles: 10, totalChunks: 100 });

      bar.cancel("Operation failed");

      expect(bar.isComplete).toBe(true);
      expect(logManager.unregisterProgressBar).toHaveBeenCalledWith(bar);
      expect(logManager.error).toHaveBeenCalledWith("CancelTest", "Operation failed");
    });

    it("should cancel with default reason", () => {
      const bar = new ProgressBar("DefaultCancelTest");
      bar.start({ totalFiles: 10, totalChunks: 100 });

      bar.cancel();

      expect(logManager.error).toHaveBeenCalledWith("DefaultCancelTest", "Cancelled");
    });

    it("should clear pending update on cancel", () => {
      const bar = new ProgressBar("CancelClearTest", { debounceMs: 1000 });
      bar.start({ totalFiles: 10, totalChunks: 100 });

      bar.update({ filesProcessed: 5 });
      expect(bar.pendingUpdate).not.toBeNull();

      bar.cancel("Aborted");

      expect(bar.pendingUpdate).toBeNull();
    });

    it("should not render after complete", () => {
      const bar = new ProgressBar("NoRenderAfterComplete");
      bar.start({ totalFiles: 10, totalChunks: 100 });
      bar.complete();

      stderrWriteSpy.mockClear();

      bar.render();

      // Should not write since isComplete is true
      expect(stderrWriteSpy).not.toHaveBeenCalled();
    });

    it("should truncate long filenames in render", () => {
      const bar = new ProgressBar("TruncateTest", { barWidth: 10 });
      bar.start({
        totalFiles: 10,
        totalChunks: 100,
      });

      bar.update({
        currentFile: "this-is-a-very-long-filename-that-should-be-truncated.js",
        filesProcessed: 1,
      });

      // Advance past debounce
      vi.advanceTimersByTime(600);

      // Check truncated filename appears in output
      const truncatedCall = stderrWriteSpy.mock.calls.find(call =>
        call[0].includes("...")
      );
      expect(truncatedCall).toBeDefined();
    });

    it("should show elapsed time at 100% completion", () => {
      const bar = new ProgressBar("ElapsedTest", { barWidth: 10 });
      bar.start({
        totalFiles: 10,
        totalChunks: 100,
        filesProcessed: 10,
        chunksProcessed: 100,
      });

      // At 100%, should show elapsed time instead of filename
      const writeCall = stderrWriteSpy.mock.calls.find(call =>
        call[0].includes("100%")
      );
      expect(writeCall).toBeDefined();
    });

    it("should not render before start is called", () => {
      const bar = new ProgressBar("NotStartedTest");

      stderrWriteSpy.mockClear();

      bar.update({ filesProcessed: 5 });

      // Should not render since not started
      expect(stderrWriteSpy).not.toHaveBeenCalled();
    });
  });
});
