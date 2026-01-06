/**
 * Unit tests for ProgressReporter
 * 
 * Tests:
 * - Constructor initialization (with/without server)
 * - setServer() updates server instance
 * - server getter returns current server
 * - send() calls server.sendNotification with correct params
 * - send() silently handles missing server
 * - send() silently catches notification errors
 * - complete() sends 100% progress
 * - sendDiscoveryComplete() sends 5% progress with file count
 * - sendFilteringComplete() sends 10% progress with changed count
 * - sendIndexingProgress() calculates correct progress percentage
 * 
 * @module test/unit/indexing/progress-reporter.test
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import { ProgressReporter } from "../../../src/indexing/progress-reporter.js";

describe("ProgressReporter", () => {
  let reporter;
  let mockServer;

  beforeEach(() => {
    vi.clearAllMocks();
    mockServer = {
      sendNotification: vi.fn()
    };
    reporter = new ProgressReporter();
  });

  describe("constructor", () => {
    it("should initialize with null server by default", () => {
      const r = new ProgressReporter();
      expect(r.server).toBeNull();
    });

    it("should accept server instance in constructor", () => {
      const r = new ProgressReporter(mockServer);
      expect(r.server).toBe(mockServer);
    });
  });

  describe("setServer", () => {
    it("should update the server instance", () => {
      expect(reporter.server).toBeNull();
      reporter.setServer(mockServer);
      expect(reporter.server).toBe(mockServer);
    });

    it("should allow changing the server instance", () => {
      const anotherServer = { sendNotification: vi.fn() };
      reporter.setServer(mockServer);
      reporter.setServer(anotherServer);
      expect(reporter.server).toBe(anotherServer);
    });
  });

  describe("server getter", () => {
    it("should return the current server instance", () => {
      reporter.setServer(mockServer);
      expect(reporter.server).toBe(mockServer);
    });

    it("should return null when no server is set", () => {
      expect(reporter.server).toBeNull();
    });
  });

  describe("send", () => {
    it("should call sendNotification with correct parameters", () => {
      reporter.setServer(mockServer);
      reporter.send(50, 100, "Processing files");

      expect(mockServer.sendNotification).toHaveBeenCalledOnce();
      expect(mockServer.sendNotification).toHaveBeenCalledWith(
        "notifications/progress",
        {
          progressToken: "indexing",
          progress: 50,
          total: 100,
          message: "Processing files"
        }
      );
    });

    it("should silently ignore when no server is set", () => {
      // Should not throw
      expect(() => reporter.send(50, 100, "test")).not.toThrow();
    });

    it("should silently catch notification errors", () => {
      mockServer.sendNotification.mockImplementation(() => {
        throw new Error("Client does not support notifications");
      });
      reporter.setServer(mockServer);

      // Should not throw
      expect(() => reporter.send(50, 100, "test")).not.toThrow();
      expect(mockServer.sendNotification).toHaveBeenCalled();
    });

    it("should send multiple progress updates", () => {
      reporter.setServer(mockServer);
      mockServer.sendNotification.mockClear();
      reporter.send(10, 100, "Starting");
      reporter.send(50, 100, "Halfway");
      reporter.send(90, 100, "Almost done");

      expect(mockServer.sendNotification).toHaveBeenCalledTimes(3);
    });
  });

  describe("complete", () => {
    it("should send 100% progress with message", () => {
      reporter.setServer(mockServer);
      reporter.complete("Indexing finished");

      expect(mockServer.sendNotification).toHaveBeenCalledWith(
        "notifications/progress",
        {
          progressToken: "indexing",
          progress: 100,
          total: 100,
          message: "Indexing finished"
        }
      );
    });

    it("should handle missing server gracefully", () => {
      expect(() => reporter.complete("Done")).not.toThrow();
    });
  });

  describe("sendDiscoveryComplete", () => {
    it("should send 5% progress with file count", () => {
      reporter.setServer(mockServer);
      reporter.sendDiscoveryComplete(42);

      expect(mockServer.sendNotification).toHaveBeenCalledWith(
        "notifications/progress",
        {
          progressToken: "indexing",
          progress: 5,
          total: 100,
          message: "Discovered 42 files"
        }
      );
    });

    it("should handle zero files", () => {
      reporter.setServer(mockServer);
      reporter.sendDiscoveryComplete(0);

      expect(mockServer.sendNotification).toHaveBeenCalledWith(
        "notifications/progress",
        {
          progressToken: "indexing",
          progress: 5,
          total: 100,
          message: "Discovered 0 files"
        }
      );
    });

    it("should handle large file counts", () => {
      reporter.setServer(mockServer);
      reporter.sendDiscoveryComplete(10000);

      expect(mockServer.sendNotification).toHaveBeenCalledWith(
        "notifications/progress",
        {
          progressToken: "indexing",
          progress: 5,
          total: 100,
          message: "Discovered 10000 files"
        }
      );
    });
  });

  describe("sendFilteringComplete", () => {
    it("should send 10% progress with changed file count", () => {
      reporter.setServer(mockServer);
      reporter.sendFilteringComplete(15);

      expect(mockServer.sendNotification).toHaveBeenCalledWith(
        "notifications/progress",
        {
          progressToken: "indexing",
          progress: 10,
          total: 100,
          message: "Processing 15 changed files"
        }
      );
    });

    it("should handle zero changed files", () => {
      reporter.setServer(mockServer);
      reporter.sendFilteringComplete(0);

      expect(mockServer.sendNotification).toHaveBeenCalledWith(
        "notifications/progress",
        {
          progressToken: "indexing",
          progress: 10,
          total: 100,
          message: "Processing 0 changed files"
        }
      );
    });
  });

  describe("sendIndexingProgress", () => {
    it("should calculate correct progress percentage at start", () => {
      reporter.setServer(mockServer);
      reporter.sendIndexingProgress(0, 100);

      // 10 + (0/100) * 85 = 10
      expect(mockServer.sendNotification).toHaveBeenCalledWith(
        "notifications/progress",
        {
          progressToken: "indexing",
          progress: 10,
          total: 100,
          message: "Indexed 0/100 files"
        }
      );
    });

    it("should calculate correct progress percentage at halfway", () => {
      reporter.setServer(mockServer);
      reporter.sendIndexingProgress(50, 100);

      // 10 + (50/100) * 85 = 10 + 42.5 = 52 (floored)
      expect(mockServer.sendNotification).toHaveBeenCalledWith(
        "notifications/progress",
        {
          progressToken: "indexing",
          progress: 52,
          total: 100,
          message: "Indexed 50/100 files"
        }
      );
    });

    it("should calculate correct progress percentage at completion", () => {
      reporter.setServer(mockServer);
      reporter.sendIndexingProgress(100, 100);

      // 10 + (100/100) * 85 = 10 + 85 = 95
      expect(mockServer.sendNotification).toHaveBeenCalledWith(
        "notifications/progress",
        {
          progressToken: "indexing",
          progress: 95,
          total: 100,
          message: "Indexed 100/100 files"
        }
      );
    });

    it("should handle small file counts", () => {
      reporter.setServer(mockServer);
      reporter.sendIndexingProgress(1, 3);

      // 10 + (1/3) * 85 ≈ 10 + 28.33 = 38 (floored)
      expect(mockServer.sendNotification).toHaveBeenCalledWith(
        "notifications/progress",
        {
          progressToken: "indexing",
          progress: 38,
          total: 100,
          message: "Indexed 1/3 files"
        }
      );
    });

    it("should handle single file", () => {
      reporter.setServer(mockServer);
      reporter.sendIndexingProgress(1, 1);

      // 10 + (1/1) * 85 = 95
      expect(mockServer.sendNotification).toHaveBeenCalledWith(
        "notifications/progress",
        {
          progressToken: "indexing",
          progress: 95,
          total: 100,
          message: "Indexed 1/1 files"
        }
      );
    });

    it("should floor progress percentage to integer", () => {
      reporter.setServer(mockServer);
      mockServer.sendNotification.mockClear();
      reporter.sendIndexingProgress(1, 7);

      // 10 + (1/7) * 85 ≈ 10 + 12.14 = 22 (floored)
      const call = mockServer.sendNotification.mock.lastCall;
      expect(call[1].progress).toBe(22);
      expect(Number.isInteger(call[1].progress)).toBe(true);
    });
  });

  describe("integration scenarios", () => {
    it("should handle full indexing workflow sequence", () => {
      reporter.setServer(mockServer);
      mockServer.sendNotification.mockClear();

      reporter.sendDiscoveryComplete(100);
      reporter.sendFilteringComplete(50);
      reporter.sendIndexingProgress(10, 50);
      reporter.sendIndexingProgress(25, 50);
      reporter.sendIndexingProgress(50, 50);
      reporter.complete("Indexing complete");

      expect(mockServer.sendNotification).toHaveBeenCalledTimes(6);
    });

    it("should work after server is set mid-workflow", () => {
      // Create a fresh server mock for this test
      const freshServer = { sendNotification: vi.fn() };
      
      // No server initially - should not throw
      reporter.send(0, 100, "Starting");
      expect(freshServer.sendNotification).not.toHaveBeenCalled();

      // Set server mid-workflow
      reporter.setServer(freshServer);
      reporter.send(50, 100, "Continuing");

      expect(freshServer.sendNotification).toHaveBeenCalledOnce();
      expect(freshServer.sendNotification).toHaveBeenCalledWith(
        "notifications/progress",
        {
          progressToken: "indexing",
          progress: 50,
          total: 100,
          message: "Continuing"
        }
      );
    });
  });
});
