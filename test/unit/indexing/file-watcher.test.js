/**
 * Unit tests for FileWatcher
 * 
 * Tests:
 * - Constructor initialization
 * - start() - watcher subscription and event handling
 * - stop() - cleanup and resource release
 * - Event debouncing
 * - Extension filtering
 * - Ignore pattern handling
 * - Error handling
 * 
 * @module test/unit/indexing/file-watcher.test
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// Mock @parcel/watcher
const mockSubscription = {
  unsubscribe: vi.fn()
};

vi.mock("@parcel/watcher", () => ({
  default: {
    subscribe: vi.fn()
  }
}));

// Mock ignore package
const mockIgnoreInstance = {
  add: vi.fn(),
  ignores: vi.fn()
};
mockIgnoreInstance.add.mockReturnValue(mockIgnoreInstance);
mockIgnoreInstance.ignores.mockReturnValue(false);

vi.mock("ignore", () => ({
  default: vi.fn(() => mockIgnoreInstance)
}));

// Mock logger to avoid noise in tests
vi.mock("../../../src/utils/logger.js", () => ({
  indexerLog: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn()
  }
}));

import watcher from "@parcel/watcher";
import ignore from "ignore";
import { FileWatcher } from "../../../src/indexing/file-watcher.js";
import { indexerLog } from "../../../src/utils/logger.js";

describe("FileWatcher", () => {
  let fileWatcher;
  let mockConfig;
  let mockHandlers;
  let capturedEventCallback;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();

    // Reset mock implementations
    mockIgnoreInstance.add.mockReturnValue(mockIgnoreInstance);
    mockIgnoreInstance.ignores.mockReturnValue(false);
    mockSubscription.unsubscribe.mockResolvedValue(undefined);

    // Capture the event callback when subscribe is called
    watcher.subscribe.mockImplementation(async (dir, callback, options) => {
      capturedEventCallback = callback;
      return mockSubscription;
    });

    mockConfig = {
      searchDirectory: "/test/project",
      fileExtensions: ["js", "ts", "py"],
      excludePatterns: ["node_modules/", "dist/"],
      verbose: false
    };

    mockHandlers = {
      onFileChange: vi.fn().mockResolvedValue(undefined),
      onFileDelete: vi.fn(),
      shouldSkip: vi.fn().mockReturnValue(false)
    };
  });

  afterEach(async () => {
    vi.useRealTimers();
    if (fileWatcher && fileWatcher.isActive) {
      await fileWatcher.stop();
    }
  });

  describe("constructor", () => {
    it("should initialize with config", () => {
      fileWatcher = new FileWatcher(mockConfig);

      expect(fileWatcher.config).toBe(mockConfig);
      expect(fileWatcher.isActive).toBe(false);
      expect(fileWatcher.lastError).toBeNull();
    });

    it("should create valid extensions set with dots", () => {
      fileWatcher = new FileWatcher(mockConfig);

      // Access internal state via behavior - we'll test this through event filtering
      expect(fileWatcher.isActive).toBe(false);
    });

    it("should initialize ignore instance with exclude patterns", () => {
      fileWatcher = new FileWatcher(mockConfig);

      expect(ignore).toHaveBeenCalled();
      expect(mockIgnoreInstance.add).toHaveBeenCalledWith(["node_modules/", "dist/"]);
    });

    it("should handle empty exclude patterns", () => {
      const configWithoutExcludes = {
        searchDirectory: "/test/project",
        fileExtensions: ["js"],
        excludePatterns: undefined
      };

      fileWatcher = new FileWatcher(configWithoutExcludes);

      expect(mockIgnoreInstance.add).toHaveBeenCalledWith([]);
    });
  });

  describe("start()", () => {
    it("should subscribe to watcher with correct directory", async () => {
      fileWatcher = new FileWatcher(mockConfig);
      await fileWatcher.start(mockHandlers);

      expect(watcher.subscribe).toHaveBeenCalledWith(
        "/test/project",
        expect.any(Function),
        { ignore: ["node_modules/", "dist/"] }
      );
    });

    it("should set active state to true on success", async () => {
      fileWatcher = new FileWatcher(mockConfig);
      await fileWatcher.start(mockHandlers);

      expect(fileWatcher.isActive).toBe(true);
      expect(fileWatcher.lastError).toBeNull();
    });

    it("should log info message on successful start", async () => {
      fileWatcher = new FileWatcher(mockConfig);
      await fileWatcher.start(mockHandlers);

      expect(indexerLog.info).toHaveBeenCalledWith(
        "File watcher enabled for incremental indexing"
      );
    });

    it("should handle subscription errors", async () => {
      watcher.subscribe.mockRejectedValue(new Error("Permission denied"));

      fileWatcher = new FileWatcher(mockConfig);
      await fileWatcher.start(mockHandlers);

      expect(fileWatcher.isActive).toBe(false);
      expect(fileWatcher.lastError).toBe("Permission denied");
      expect(indexerLog.error).toHaveBeenCalledWith(
        "Failed to start file watcher: Permission denied"
      );
    });
  });

  describe("event handling", () => {
    beforeEach(async () => {
      fileWatcher = new FileWatcher(mockConfig);
      await fileWatcher.start(mockHandlers);
    });

    it("should call onFileChange for create events with valid extension", async () => {
      capturedEventCallback(null, [
        { type: "create", path: "/test/project/src/file.js" }
      ]);

      // Advance past debounce timer
      await vi.advanceTimersByTimeAsync(300);

      expect(mockHandlers.onFileChange).toHaveBeenCalledWith("/test/project/src/file.js");
      expect(indexerLog.info).toHaveBeenCalledWith(expect.stringContaining("File added:"));
      expect(indexerLog.info).toHaveBeenCalledWith(expect.stringContaining("file.js"));
    });

    it("should call onFileChange for update events with valid extension", async () => {
      capturedEventCallback(null, [
        { type: "update", path: "/test/project/src/file.ts" }
      ]);

      await vi.advanceTimersByTimeAsync(300);

      expect(mockHandlers.onFileChange).toHaveBeenCalledWith("/test/project/src/file.ts");
      expect(indexerLog.info).toHaveBeenCalledWith(expect.stringContaining("File changed:"));
      expect(indexerLog.info).toHaveBeenCalledWith(expect.stringContaining("file.ts"));
    });

    it("should call onFileDelete for delete events", async () => {
      capturedEventCallback(null, [
        { type: "delete", path: "/test/project/src/file.py" }
      ]);

      expect(mockHandlers.onFileDelete).toHaveBeenCalledWith("/test/project/src/file.py");
      expect(indexerLog.info).toHaveBeenCalledWith(expect.stringContaining("File deleted:"));
      expect(indexerLog.info).toHaveBeenCalledWith(expect.stringContaining("file.py"));
    });

    it("should skip files with non-matching extensions", async () => {
      capturedEventCallback(null, [
        { type: "create", path: "/test/project/src/file.txt" }
      ]);

      await vi.advanceTimersByTimeAsync(300);

      expect(mockHandlers.onFileChange).not.toHaveBeenCalled();
    });

    it("should skip ignored paths", async () => {
      mockIgnoreInstance.ignores.mockReturnValue(true);

      capturedEventCallback(null, [
        { type: "create", path: "/test/project/node_modules/pkg/file.js" }
      ]);

      await vi.advanceTimersByTimeAsync(300);

      expect(mockHandlers.onFileChange).not.toHaveBeenCalled();
    });

    it("should handle multiple events in batch", async () => {
      capturedEventCallback(null, [
        { type: "create", path: "/test/project/src/a.js" },
        { type: "update", path: "/test/project/src/b.ts" },
        { type: "delete", path: "/test/project/src/c.py" }
      ]);

      // Delete is immediate
      expect(mockHandlers.onFileDelete).toHaveBeenCalledWith("/test/project/src/c.py");

      await vi.advanceTimersByTimeAsync(300);

      expect(mockHandlers.onFileChange).toHaveBeenCalledWith("/test/project/src/a.js");
      expect(mockHandlers.onFileChange).toHaveBeenCalledWith("/test/project/src/b.ts");
    });

    it("should log errors from watcher callback", async () => {
      capturedEventCallback(new Error("Watch error"), []);

      expect(fileWatcher.lastError).toBe("Watch error");
      expect(indexerLog.error).toHaveBeenCalledWith("File watcher error: Watch error");
    });
  });

  describe("debouncing", () => {
    beforeEach(async () => {
      fileWatcher = new FileWatcher(mockConfig);
      await fileWatcher.start(mockHandlers);
    });

    it("should debounce rapid file changes", async () => {
      // Simulate rapid saves
      capturedEventCallback(null, [
        { type: "update", path: "/test/project/src/file.js" }
      ]);
      await vi.advanceTimersByTimeAsync(100);

      capturedEventCallback(null, [
        { type: "update", path: "/test/project/src/file.js" }
      ]);
      await vi.advanceTimersByTimeAsync(100);

      capturedEventCallback(null, [
        { type: "update", path: "/test/project/src/file.js" }
      ]);

      // Not yet called
      expect(mockHandlers.onFileChange).not.toHaveBeenCalled();

      // Wait for debounce
      await vi.advanceTimersByTimeAsync(300);

      // Called only once
      expect(mockHandlers.onFileChange).toHaveBeenCalledTimes(1);
      expect(mockHandlers.onFileChange).toHaveBeenCalledWith("/test/project/src/file.js");
    });

    it("should handle different files independently", async () => {
      capturedEventCallback(null, [
        { type: "update", path: "/test/project/src/a.js" }
      ]);
      await vi.advanceTimersByTimeAsync(100);

      capturedEventCallback(null, [
        { type: "update", path: "/test/project/src/b.js" }
      ]);

      await vi.advanceTimersByTimeAsync(200);

      // First file should be processed
      expect(mockHandlers.onFileChange).toHaveBeenCalledWith("/test/project/src/a.js");

      await vi.advanceTimersByTimeAsync(100);

      // Second file should be processed
      expect(mockHandlers.onFileChange).toHaveBeenCalledWith("/test/project/src/b.js");
    });
  });

  describe("shouldSkip handler", () => {
    beforeEach(async () => {
      fileWatcher = new FileWatcher({ ...mockConfig, verbose: true });
      await fileWatcher.start(mockHandlers);
    });

    it("should skip events when shouldSkip returns true", async () => {
      mockHandlers.shouldSkip.mockReturnValue(true);

      capturedEventCallback(null, [
        { type: "create", path: "/test/project/src/file.js" }
      ]);

      await vi.advanceTimersByTimeAsync(300);

      expect(mockHandlers.onFileChange).not.toHaveBeenCalled();
      expect(indexerLog.debug).toHaveBeenCalledWith(
        expect.stringContaining("Skipping file change during indexAll:")
      );
      expect(indexerLog.debug).toHaveBeenCalledWith(
        expect.stringContaining("file.js")
      );
    });

    it("should process events when shouldSkip returns false", async () => {
      mockHandlers.shouldSkip.mockReturnValue(false);

      capturedEventCallback(null, [
        { type: "create", path: "/test/project/src/file.js" }
      ]);

      await vi.advanceTimersByTimeAsync(300);

      expect(mockHandlers.onFileChange).toHaveBeenCalled();
    });

    it("should work without shouldSkip handler", async () => {
      await fileWatcher.stop();
      
      fileWatcher = new FileWatcher(mockConfig);
      await fileWatcher.start({
        onFileChange: mockHandlers.onFileChange,
        onFileDelete: mockHandlers.onFileDelete
        // No shouldSkip
      });

      capturedEventCallback(null, [
        { type: "create", path: "/test/project/src/file.js" }
      ]);

      await vi.advanceTimersByTimeAsync(300);

      expect(mockHandlers.onFileChange).toHaveBeenCalled();
    });
  });

  describe("stop()", () => {
    it("should unsubscribe from watcher", async () => {
      fileWatcher = new FileWatcher(mockConfig);
      await fileWatcher.start(mockHandlers);
      await fileWatcher.stop();

      expect(mockSubscription.unsubscribe).toHaveBeenCalled();
    });

    it("should set active state to false", async () => {
      fileWatcher = new FileWatcher(mockConfig);
      await fileWatcher.start(mockHandlers);
      await fileWatcher.stop();

      expect(fileWatcher.isActive).toBe(false);
    });

    it("should clear pending debounce timers", async () => {
      fileWatcher = new FileWatcher(mockConfig);
      await fileWatcher.start(mockHandlers);

      // Queue a change
      capturedEventCallback(null, [
        { type: "update", path: "/test/project/src/file.js" }
      ]);

      // Stop before debounce completes
      await fileWatcher.stop();

      // Advance time - callback should NOT fire
      await vi.advanceTimersByTimeAsync(500);

      expect(mockHandlers.onFileChange).not.toHaveBeenCalled();
    });

    it("should abort pending operations via AbortController", async () => {
      fileWatcher = new FileWatcher(mockConfig);
      await fileWatcher.start(mockHandlers);

      // Queue a change
      capturedEventCallback(null, [
        { type: "update", path: "/test/project/src/file.js" }
      ]);

      // Partially advance (event is pending)
      await vi.advanceTimersByTimeAsync(100);

      // Stop (aborts)
      await fileWatcher.stop();

      // Event should be cleared and not processed
      await vi.advanceTimersByTimeAsync(300);
      expect(mockHandlers.onFileChange).not.toHaveBeenCalled();
    });

    it("should log info message on stop", async () => {
      fileWatcher = new FileWatcher(mockConfig);
      await fileWatcher.start(mockHandlers);
      await fileWatcher.stop();

      expect(indexerLog.info).toHaveBeenCalledWith("File watcher stopped");
    });

    it("should handle unsubscribe errors gracefully", async () => {
      mockSubscription.unsubscribe.mockRejectedValue(new Error("Unsubscribe failed"));

      fileWatcher = new FileWatcher(mockConfig);
      await fileWatcher.start(mockHandlers);
      await fileWatcher.stop();

      expect(indexerLog.error).toHaveBeenCalledWith(
        "Error stopping file watcher: Unsubscribe failed"
      );
      expect(fileWatcher.isActive).toBe(false);
    });

    it("should handle stop when never started", async () => {
      fileWatcher = new FileWatcher(mockConfig);
      await fileWatcher.stop();

      expect(mockSubscription.unsubscribe).not.toHaveBeenCalled();
      expect(fileWatcher.isActive).toBe(false);
    });

    it("should handle multiple stop calls", async () => {
      fileWatcher = new FileWatcher(mockConfig);
      await fileWatcher.start(mockHandlers);
      await fileWatcher.stop();
      await fileWatcher.stop();

      expect(mockSubscription.unsubscribe).toHaveBeenCalledTimes(1);
    });
  });

  describe("isActive getter", () => {
    it("should return false initially", () => {
      fileWatcher = new FileWatcher(mockConfig);
      expect(fileWatcher.isActive).toBe(false);
    });

    it("should return true after successful start", async () => {
      fileWatcher = new FileWatcher(mockConfig);
      await fileWatcher.start(mockHandlers);
      expect(fileWatcher.isActive).toBe(true);
    });

    it("should return false after stop", async () => {
      fileWatcher = new FileWatcher(mockConfig);
      await fileWatcher.start(mockHandlers);
      await fileWatcher.stop();
      expect(fileWatcher.isActive).toBe(false);
    });

    it("should return false after failed start", async () => {
      watcher.subscribe.mockRejectedValue(new Error("Failed"));
      fileWatcher = new FileWatcher(mockConfig);
      await fileWatcher.start(mockHandlers);
      expect(fileWatcher.isActive).toBe(false);
    });
  });

  describe("lastError getter", () => {
    it("should return null initially", () => {
      fileWatcher = new FileWatcher(mockConfig);
      expect(fileWatcher.lastError).toBeNull();
    });

    it("should return error message after failed start", async () => {
      watcher.subscribe.mockRejectedValue(new Error("Permission denied"));
      fileWatcher = new FileWatcher(mockConfig);
      await fileWatcher.start(mockHandlers);
      expect(fileWatcher.lastError).toBe("Permission denied");
    });

    it("should return error from watcher callback", async () => {
      fileWatcher = new FileWatcher(mockConfig);
      await fileWatcher.start(mockHandlers);

      capturedEventCallback(new Error("IO error"), []);

      expect(fileWatcher.lastError).toBe("IO error");
    });

    it("should clear error on successful start", async () => {
      // First start fails
      watcher.subscribe.mockRejectedValueOnce(new Error("Failed"));
      fileWatcher = new FileWatcher(mockConfig);
      await fileWatcher.start(mockHandlers);
      expect(fileWatcher.lastError).toBe("Failed");

      // Stop and restart successfully
      await fileWatcher.stop();
      watcher.subscribe.mockImplementation(async (dir, callback, options) => {
        capturedEventCallback = callback;
        return mockSubscription;
      });
      await fileWatcher.start(mockHandlers);
      expect(fileWatcher.lastError).toBeNull();
    });
  });

  describe("edge cases", () => {
    it("should handle files at root of search directory", async () => {
      fileWatcher = new FileWatcher(mockConfig);
      await fileWatcher.start(mockHandlers);

      capturedEventCallback(null, [
        { type: "create", path: "/test/project/file.js" }
      ]);

      await vi.advanceTimersByTimeAsync(300);

      expect(mockHandlers.onFileChange).toHaveBeenCalledWith("/test/project/file.js");
      expect(indexerLog.info).toHaveBeenCalledWith("File added: file.js");
    });

    it("should handle files with uppercase extensions", async () => {
      const configWithUppercase = {
        ...mockConfig,
        fileExtensions: ["JS", "TS"]
      };
      fileWatcher = new FileWatcher(configWithUppercase);
      await fileWatcher.start(mockHandlers);

      // Extension set has .JS and .TS, not .js
      capturedEventCallback(null, [
        { type: "create", path: "/test/project/file.JS" }
      ]);

      await vi.advanceTimersByTimeAsync(300);

      expect(mockHandlers.onFileChange).toHaveBeenCalled();
    });

    it("should handle events after callback error", async () => {
      fileWatcher = new FileWatcher(mockConfig);
      await fileWatcher.start(mockHandlers);

      // Error occurs
      capturedEventCallback(new Error("Temporary error"), []);
      expect(fileWatcher.lastError).toBe("Temporary error");

      // Subsequent events should still work
      capturedEventCallback(null, [
        { type: "create", path: "/test/project/src/file.js" }
      ]);

      await vi.advanceTimersByTimeAsync(300);

      expect(mockHandlers.onFileChange).toHaveBeenCalled();
    });

    it("should handle empty events array", async () => {
      fileWatcher = new FileWatcher(mockConfig);
      await fileWatcher.start(mockHandlers);

      capturedEventCallback(null, []);

      await vi.advanceTimersByTimeAsync(300);

      expect(mockHandlers.onFileChange).not.toHaveBeenCalled();
      expect(mockHandlers.onFileDelete).not.toHaveBeenCalled();
    });
  });
});
