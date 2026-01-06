/**
 * Unit tests for LogManager
 * 
 * Tests centralized logging functionality including:
 * - Log level filtering
 * - Text and JSON output formats
 * - TTY/progress bar cursor management
 * - Security sanitization (log injection prevention)
 * - Error serialization
 * - Lazy evaluation of log arguments
 * 
 * @module test/unit/core/log-manager.test
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// Store original env
const originalEnv = { ...process.env };
const originalIsTTY = process.stderr.isTTY;

// Mock stderr write and console.error
let stderrWriteSpy;
let consoleErrorSpy;

describe("LogManager", () => {
  let LogLevel;
  let logManager;

  beforeEach(async () => {
    vi.resetModules();
    process.env = { ...originalEnv };
    delete process.env.LOG_FORMAT;
    
    // Spy on stderr.write and console.error
    stderrWriteSpy = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    
    // Import fresh instance
    const module = await import("../../../src/core/log-manager.js");
    LogLevel = module.LogLevel;
    logManager = module.logManager;
    
    // Reset to defaults
    logManager.setLevel(LogLevel.INFO);
    logManager.setFormat('text');
    logManager.activeProgressBar = null;
  });

  afterEach(() => {
    vi.restoreAllMocks();
    process.env = originalEnv;
    Object.defineProperty(process.stderr, 'isTTY', { value: originalIsTTY, writable: true });
  });

  describe("LogLevel constants", () => {
    it("should define correct log level values", () => {
      expect(LogLevel.DEBUG).toBe(0);
      expect(LogLevel.INFO).toBe(1);
      expect(LogLevel.SUCCESS).toBe(1);
      expect(LogLevel.WARN).toBe(2);
      expect(LogLevel.ERROR).toBe(3);
      expect(LogLevel.SILENT).toBe(4);
    });

    it("should have SUCCESS at same priority as INFO", () => {
      expect(LogLevel.SUCCESS).toBe(LogLevel.INFO);
    });
  });

  describe("setLevel", () => {
    it("should set log level", () => {
      logManager.setLevel(LogLevel.DEBUG);
      expect(logManager.level).toBe(LogLevel.DEBUG);
    });

    it("should filter messages below threshold", () => {
      logManager.setLevel(LogLevel.WARN);
      
      logManager.debug("Test", "debug message");
      logManager.info("Test", "info message");
      logManager.warn("Test", "warn message");
      
      // Only warn should be output
      expect(consoleErrorSpy).toHaveBeenCalledTimes(1);
      expect(consoleErrorSpy.mock.calls[0][0]).toContain("warn message");
    });

    it("should allow all messages at DEBUG level", () => {
      logManager.setLevel(LogLevel.DEBUG);
      
      logManager.debug("Test", "debug message");
      logManager.info("Test", "info message");
      logManager.warn("Test", "warn message");
      logManager.error("Test", "error message");
      
      expect(consoleErrorSpy).toHaveBeenCalledTimes(4);
    });

    it("should block all messages at SILENT level", () => {
      logManager.setLevel(LogLevel.SILENT);
      
      logManager.debug("Test", "debug message");
      logManager.info("Test", "info message");
      logManager.warn("Test", "warn message");
      logManager.error("Test", "error message");
      
      expect(consoleErrorSpy).not.toHaveBeenCalled();
    });
  });

  describe("setFormat", () => {
    it("should set format to json", () => {
      logManager.setFormat('json');
      expect(logManager.format).toBe('json');
    });

    it("should set format to text for non-json values", () => {
      logManager.setFormat('text');
      expect(logManager.format).toBe('text');
      
      logManager.setFormat('invalid');
      expect(logManager.format).toBe('text');
      
      logManager.setFormat(null);
      expect(logManager.format).toBe('text');
    });
  });

  describe("text format output", () => {
    beforeEach(() => {
      logManager.setFormat('text');
      logManager.setLevel(LogLevel.INFO);
    });

    it("should output formatted text log messages", () => {
      logManager.info("Server", "Starting server");
      
      expect(consoleErrorSpy).toHaveBeenCalledTimes(1);
      const output = consoleErrorSpy.mock.calls[0][0];
      // INFO level uses [INFO ] label
      expect(output).toMatch(/\[INFO \]|\[OK   \]/);
      expect(output).toContain("[Server]");
      expect(output).toContain("Starting server");
    });

    it("should include timestamp in HH:mm:ss format", () => {
      logManager.info("Test", "message");
      
      const output = consoleErrorSpy.mock.calls[0][0];
      // Match time pattern like 12:34:56
      expect(output).toMatch(/\d{2}:\d{2}:\d{2}/);
    });

    it("should output debug level with correct label", () => {
      logManager.setLevel(LogLevel.DEBUG);
      logManager.debug("Test", "debug message");
      
      const output = consoleErrorSpy.mock.calls[0][0];
      expect(output).toContain("[DEBUG]");
    });

    it("should output success level with OK label", () => {
      logManager.success("Test", "success message");
      
      const output = consoleErrorSpy.mock.calls[0][0];
      expect(output).toContain("[OK   ]");
    });

    it("should output warn level with correct label", () => {
      logManager.warn("Test", "warn message");
      
      const output = consoleErrorSpy.mock.calls[0][0];
      expect(output).toContain("[WARN ]");
    });

    it("should output error level with correct label", () => {
      logManager.error("Test", "error message");
      
      const output = consoleErrorSpy.mock.calls[0][0];
      expect(output).toContain("[ERROR]");
    });

    it("should include additional data as JSON", () => {
      logManager.info("Test", "message", { key: "value", count: 42 });
      
      const output = consoleErrorSpy.mock.calls[0][0];
      expect(output).toContain('"key":"value"');
      expect(output).toContain('"count":42');
    });

    it("should include Error data with stack trace", () => {
      const error = new Error("Test error");
      logManager.error("Test", "Something failed", error);
      
      const output = consoleErrorSpy.mock.calls[0][0];
      expect(output).toContain("Test error");
      expect(output).toContain("Error");
    });

    it("should handle circular references in data", () => {
      const circularObj = { name: "test" };
      circularObj.self = circularObj;
      
      // Should not throw
      logManager.info("Test", "message", circularObj);
      
      const output = consoleErrorSpy.mock.calls[0][0];
      expect(output).toContain("[Circular]");
    });

    it("should handle primitive data values", () => {
      logManager.info("Test", "message", "string data");
      
      const output = consoleErrorSpy.mock.calls[0][0];
      expect(output).toContain("string data");
    });
  });

  describe("JSON format output", () => {
    beforeEach(() => {
      logManager.setFormat('json');
      logManager.setLevel(LogLevel.INFO);
    });

    it("should output valid JSON to stderr", () => {
      logManager.info("Server", "Starting server");
      
      expect(stderrWriteSpy).toHaveBeenCalled();
      const output = stderrWriteSpy.mock.calls[0][0];
      
      const parsed = JSON.parse(output.trim());
      // INFO level can show as INFO or OK in LOG_LEVEL_NAMES
      expect(["INFO", "OK"]).toContain(parsed.level);
      expect(parsed.tag).toBe("Server");
      expect(parsed.message).toBe("Starting server");
      expect(parsed.timestamp).toBeDefined();
    });

    it("should include ISO timestamp", () => {
      logManager.info("Test", "message");
      
      const output = stderrWriteSpy.mock.calls[0][0];
      const parsed = JSON.parse(output.trim());
      
      // Should be valid ISO date
      expect(() => new Date(parsed.timestamp)).not.toThrow();
      expect(parsed.timestamp).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/);
    });

    it("should include data in JSON output", () => {
      logManager.info("Test", "message", { key: "value" });
      
      const output = stderrWriteSpy.mock.calls[0][0];
      const parsed = JSON.parse(output.trim());
      
      expect(parsed.data).toEqual({ key: "value" });
    });

    it("should serialize Error objects properly", () => {
      const error = new Error("Test error");
      error.name = "CustomError";
      logManager.error("Test", "failed", error);
      
      const output = stderrWriteSpy.mock.calls[0][0];
      const parsed = JSON.parse(output.trim());
      
      expect(parsed.data.name).toBe("CustomError");
      expect(parsed.data.message).toBe("Test error");
      expect(parsed.data.stack).toBeDefined();
    });

    it("should serialize nested Error causes", () => {
      const cause = new Error("Root cause");
      const error = new Error("Outer error", { cause });
      logManager.error("Test", "failed", error);
      
      const output = stderrWriteSpy.mock.calls[0][0];
      const parsed = JSON.parse(output.trim());
      
      expect(parsed.data.cause).toBeDefined();
      expect(parsed.data.cause.message).toBe("Root cause");
    });

    it("should omit data field when no data provided", () => {
      logManager.info("Test", "message");
      
      const output = stderrWriteSpy.mock.calls[0][0];
      const parsed = JSON.parse(output.trim());
      
      expect(parsed.data).toBeUndefined();
    });

    it("should end JSON line with newline", () => {
      logManager.info("Test", "message");
      
      const output = stderrWriteSpy.mock.calls[0][0];
      expect(output.endsWith('\n')).toBe(true);
    });
  });

  describe("security sanitization", () => {
    it("should sanitize newlines to prevent log injection", () => {
      logManager.setFormat('json');
      logManager.info("Test", "line1\nline2\r\nline3");
      
      const output = stderrWriteSpy.mock.calls[0][0];
      const parsed = JSON.parse(output.trim());
      
      expect(parsed.message).not.toContain('\n');
      expect(parsed.message).not.toContain('\r');
      expect(parsed.message).toContain(' | ');
    });

    it("should escape ANSI escape sequences", () => {
      logManager.setFormat('json');
      logManager.info("Test", "before\x1b[31mred\x1b[0mafter");
      
      const output = stderrWriteSpy.mock.calls[0][0];
      const parsed = JSON.parse(output.trim());
      
      // Implementation replaces \x1b with either \e or ? depending on regex order
      expect(parsed.message).not.toContain('\x1b');
      // Check that escape was handled (either replaced with \e or ?)
      expect(parsed.message).toMatch(/(\\e|\?)/); 
    });

    it("should replace control characters with ?", () => {
      logManager.setFormat('json');
      logManager.info("Test", "before\x00\x08\x0bafter");
      
      const output = stderrWriteSpy.mock.calls[0][0];
      const parsed = JSON.parse(output.trim());
      
      expect(parsed.message).toContain('?');
      expect(parsed.message).not.toContain('\x00');
    });

    it("should truncate very long messages", () => {
      logManager.setFormat('json');
      const longMessage = "x".repeat(15000);
      logManager.info("Test", longMessage);
      
      const output = stderrWriteSpy.mock.calls[0][0];
      const parsed = JSON.parse(output.trim());
      
      expect(parsed.message.length).toBeLessThan(longMessage.length);
      expect(parsed.message).toContain('[truncated]');
    });

    it("should sanitize tag as well as message", () => {
      logManager.setFormat('json');
      logManager.info("Tag\nInjection", "message");
      
      const output = stderrWriteSpy.mock.calls[0][0];
      const parsed = JSON.parse(output.trim());
      
      expect(parsed.tag).not.toContain('\n');
      expect(parsed.tag).toContain(' | ');
    });

    it("should handle non-string message input", () => {
      logManager.setFormat('json');
      logManager.info("Test", 12345);
      
      const output = stderrWriteSpy.mock.calls[0][0];
      const parsed = JSON.parse(output.trim());
      
      expect(parsed.message).toBe("12345");
    });

    it("should handle null/undefined message input", () => {
      logManager.setFormat('json');
      logManager.info("Test", null);
      logManager.info("Test", undefined);
      
      expect(stderrWriteSpy).toHaveBeenCalledTimes(2);
    });
  });

  describe("lazy evaluation", () => {
    it("should resolve function arguments", () => {
      const lazyFn = vi.fn(() => "lazy result");
      logManager.info("Test", lazyFn);
      
      expect(lazyFn).toHaveBeenCalled();
      const output = consoleErrorSpy.mock.calls[0][0];
      expect(output).toContain("lazy result");
    });

    it("should NOT call lazy function when level is filtered", () => {
      logManager.setLevel(LogLevel.ERROR);
      const lazyFn = vi.fn(() => "expensive computation");
      
      logManager.debug("Test", lazyFn);
      
      expect(lazyFn).not.toHaveBeenCalled();
    });

    it("should pass through non-function values", () => {
      logManager.info("Test", "regular string");
      
      const output = consoleErrorSpy.mock.calls[0][0];
      expect(output).toContain("regular string");
    });
  });

  describe("progress bar management", () => {
    it("should register progress bar", () => {
      const mockBar = { render: vi.fn() };
      logManager.registerProgressBar(mockBar);
      
      expect(logManager.activeProgressBar).toBe(mockBar);
    });

    it("should unregister progress bar when matching", () => {
      const mockBar = { render: vi.fn() };
      logManager.registerProgressBar(mockBar);
      logManager.unregisterProgressBar(mockBar);
      
      expect(logManager.activeProgressBar).toBeNull();
    });

    it("should not unregister different progress bar", () => {
      const mockBar1 = { render: vi.fn() };
      const mockBar2 = { render: vi.fn() };
      logManager.registerProgressBar(mockBar1);
      logManager.unregisterProgressBar(mockBar2);
      
      expect(logManager.activeProgressBar).toBe(mockBar1);
    });

    it("should clear line and re-render progress bar when TTY", () => {
      // Simulate TTY environment
      logManager.isTTY = true;
      const mockBar = { render: vi.fn() };
      logManager.registerProgressBar(mockBar);
      
      logManager.info("Test", "message");
      
      // Should write clear sequence
      expect(stderrWriteSpy).toHaveBeenCalledWith('\r\x1b[K');
      // Should re-render progress bar
      expect(mockBar.render).toHaveBeenCalled();
    });

    it("should not manipulate cursor when not TTY", () => {
      logManager.isTTY = false;
      const mockBar = { render: vi.fn() };
      logManager.registerProgressBar(mockBar);
      
      logManager.info("Test", "message");
      
      // Should NOT write clear sequence
      expect(stderrWriteSpy).not.toHaveBeenCalledWith('\r\x1b[K');
      // Should NOT re-render (since console.error is used directly)
      expect(mockBar.render).not.toHaveBeenCalled();
    });

    it("should not manipulate cursor when no active progress bar", () => {
      logManager.isTTY = true;
      // No progress bar registered
      
      logManager.info("Test", "message");
      
      // Should NOT write clear sequence
      expect(stderrWriteSpy).not.toHaveBeenCalledWith('\r\x1b[K');
    });
  });

  describe("phase banner", () => {
    it("should output phase banner in text format", () => {
      logManager.setFormat('text');
      logManager.phase("Indexer", "Scanning Files");
      
      const output = consoleErrorSpy.mock.calls[0][0];
      expect(output).toContain("Scanning Files");
      expect(output).toContain("─");
    });

    it("should output phase banner in JSON format", () => {
      logManager.setFormat('json');
      logManager.phase("Indexer", "Scanning Files");
      
      const output = stderrWriteSpy.mock.calls[0][0];
      const parsed = JSON.parse(output.trim());
      
      expect(parsed.message).toContain("Phase: Scanning Files");
      expect(parsed.tag).toBe("Indexer");
    });

    it("should use emoji indicator when TTY", () => {
      logManager.setFormat('text');
      logManager.isTTY = true;
      logManager.phase("Test", "Phase Name");
      
      const output = consoleErrorSpy.mock.calls[0][0];
      expect(output).toContain("📁");
    });

    it("should use >> indicator when not TTY", () => {
      logManager.setFormat('text');
      logManager.isTTY = false;
      logManager.phase("Test", "Phase Name");
      
      const output = consoleErrorSpy.mock.calls[0][0];
      expect(output).toContain(">>");
    });
  });

  describe("log methods", () => {
    it("should have all standard log methods", () => {
      expect(typeof logManager.debug).toBe('function');
      expect(typeof logManager.info).toBe('function');
      expect(typeof logManager.success).toBe('function');
      expect(typeof logManager.warn).toBe('function');
      expect(typeof logManager.error).toBe('function');
      expect(typeof logManager.phase).toBe('function');
    });

    it("should pass tag, message, and data to all methods", () => {
      logManager.setLevel(LogLevel.DEBUG);
      logManager.setFormat('json');
      
      const testData = { test: true };
      
      logManager.debug("Tag1", "debug msg", testData);
      logManager.info("Tag2", "info msg", testData);
      logManager.success("Tag3", "success msg", testData);
      logManager.warn("Tag4", "warn msg", testData);
      logManager.error("Tag5", "error msg", testData);
      
      expect(stderrWriteSpy).toHaveBeenCalledTimes(5);
      
      // Verify each call has correct structure
      for (let i = 0; i < 5; i++) {
        const parsed = JSON.parse(stderrWriteSpy.mock.calls[i][0].trim());
        expect(parsed.tag).toBe(`Tag${i + 1}`);
        expect(parsed.data).toEqual(testData);
      }
    });
  });

  describe("environment variable initialization", () => {
    it("should default to text format when LOG_FORMAT not set", async () => {
      vi.resetModules();
      delete process.env.LOG_FORMAT;
      
      const { logManager: freshManager } = await import("../../../src/core/log-manager.js");
      expect(freshManager.format).toBe('text');
    });

    it("should use json format when LOG_FORMAT=json", async () => {
      vi.resetModules();
      process.env.LOG_FORMAT = 'json';
      
      const { logManager: freshManager } = await import("../../../src/core/log-manager.js");
      expect(freshManager.format).toBe('json');
    });
  });

  describe("edge cases", () => {
    it("should handle empty string message", () => {
      logManager.info("Test", "");
      expect(consoleErrorSpy).toHaveBeenCalled();
    });

    it("should handle empty string tag", () => {
      logManager.info("", "message");
      expect(consoleErrorSpy).toHaveBeenCalled();
    });

    it("should handle Error with custom properties", () => {
      logManager.setFormat('json');
      const error = new Error("Test");
      error.code = "ENOENT";
      error.path = "/some/path";
      
      logManager.error("Test", "failed", error);
      
      const output = stderrWriteSpy.mock.calls[0][0];
      const parsed = JSON.parse(output.trim());
      
      expect(parsed.data.code).toBe("ENOENT");
      expect(parsed.data.path).toBe("/some/path");
    });

    it("should handle Error without stack", () => {
      logManager.setFormat('json');
      const error = new Error("Test");
      delete error.stack;
      
      logManager.error("Test", "failed", error);
      
      // Should not throw
      expect(stderrWriteSpy).toHaveBeenCalled();
    });

    it("should handle nested object data", () => {
      logManager.setFormat('json');
      const data = {
        level1: {
          level2: {
            level3: "deep value"
          }
        }
      };
      
      logManager.info("Test", "message", data);
      
      const output = stderrWriteSpy.mock.calls[0][0];
      const parsed = JSON.parse(output.trim());
      
      expect(parsed.data.level1.level2.level3).toBe("deep value");
    });

    it("should handle array data", () => {
      logManager.setFormat('json');
      const data = [1, 2, 3, "four"];
      
      logManager.info("Test", "message", data);
      
      const output = stderrWriteSpy.mock.calls[0][0];
      const parsed = JSON.parse(output.trim());
      
      expect(parsed.data).toEqual([1, 2, 3, "four"]);
    });

    it("should handle boolean/number data", () => {
      logManager.setFormat('text');
      
      logManager.info("Test", "message", 42);
      logManager.info("Test", "message", true);
      
      expect(consoleErrorSpy).toHaveBeenCalledTimes(2);
    });

    it("should handle rapid successive log calls", () => {
      for (let i = 0; i < 100; i++) {
        logManager.info("Test", `message ${i}`);
      }
      
      expect(consoleErrorSpy).toHaveBeenCalledTimes(100);
    });
  });
});
