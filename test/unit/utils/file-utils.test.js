/**
 * Unit tests for file-utils
 *
 * Tests the file utility functions:
 * - fileExists(): Check if a file exists asynchronously
 * - directoryExists(): Check if a directory exists asynchronously
 *
 * @module test/unit/utils/file-utils.test
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import { fileExists, directoryExists } from "../../../src/utils/file-utils.js";

// Mock fs.promises
vi.mock("node:fs", () => ({
  default: {
    promises: {
      access: vi.fn(),
      stat: vi.fn(),
    },
    constants: {
      F_OK: 0,
    },
  },
}));

describe("file-utils", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.resetAllMocks();
  });

  describe("fileExists", () => {
    it("should return true when file exists", async () => {
      fs.promises.access.mockResolvedValue(undefined);

      const result = await fileExists("/path/to/existing-file.txt");

      expect(result).toBe(true);
      expect(fs.promises.access).toHaveBeenCalledWith(
        "/path/to/existing-file.txt",
        fs.constants.F_OK
      );
    });

    it("should return false when file does not exist", async () => {
      fs.promises.access.mockRejectedValue(new Error("ENOENT"));

      const result = await fileExists("/path/to/nonexistent-file.txt");

      expect(result).toBe(false);
      expect(fs.promises.access).toHaveBeenCalledWith(
        "/path/to/nonexistent-file.txt",
        fs.constants.F_OK
      );
    });

    it("should return false on permission error", async () => {
      fs.promises.access.mockRejectedValue(new Error("EACCES"));

      const result = await fileExists("/path/to/protected-file.txt");

      expect(result).toBe(false);
    });

    it("should handle empty path", async () => {
      fs.promises.access.mockRejectedValue(new Error("ENOENT"));

      const result = await fileExists("");

      expect(result).toBe(false);
      expect(fs.promises.access).toHaveBeenCalledWith("", fs.constants.F_OK);
    });

    it("should handle paths with special characters", async () => {
      fs.promises.access.mockResolvedValue(undefined);

      const result = await fileExists("/path/with spaces/file (1).txt");

      expect(result).toBe(true);
      expect(fs.promises.access).toHaveBeenCalledWith(
        "/path/with spaces/file (1).txt",
        fs.constants.F_OK
      );
    });

    it("should handle Windows-style paths", async () => {
      fs.promises.access.mockResolvedValue(undefined);

      const result = await fileExists("C:\\Users\\test\\file.txt");

      expect(result).toBe(true);
      expect(fs.promises.access).toHaveBeenCalledWith(
        "C:\\Users\\test\\file.txt",
        fs.constants.F_OK
      );
    });
  });

  describe("directoryExists", () => {
    it("should return true when directory exists", async () => {
      fs.promises.stat.mockResolvedValue({
        isDirectory: () => true,
      });

      const result = await directoryExists("/path/to/existing-dir");

      expect(result).toBe(true);
      expect(fs.promises.stat).toHaveBeenCalledWith("/path/to/existing-dir");
    });

    it("should return false when path is a file, not a directory", async () => {
      fs.promises.stat.mockResolvedValue({
        isDirectory: () => false,
      });

      const result = await directoryExists("/path/to/file.txt");

      expect(result).toBe(false);
      expect(fs.promises.stat).toHaveBeenCalledWith("/path/to/file.txt");
    });

    it("should return false when directory does not exist", async () => {
      fs.promises.stat.mockRejectedValue(new Error("ENOENT"));

      const result = await directoryExists("/path/to/nonexistent-dir");

      expect(result).toBe(false);
      expect(fs.promises.stat).toHaveBeenCalledWith("/path/to/nonexistent-dir");
    });

    it("should return false on permission error", async () => {
      fs.promises.stat.mockRejectedValue(new Error("EACCES"));

      const result = await directoryExists("/protected/directory");

      expect(result).toBe(false);
    });

    it("should handle empty path", async () => {
      fs.promises.stat.mockRejectedValue(new Error("ENOENT"));

      const result = await directoryExists("");

      expect(result).toBe(false);
      expect(fs.promises.stat).toHaveBeenCalledWith("");
    });

    it("should handle paths with trailing slash", async () => {
      fs.promises.stat.mockResolvedValue({
        isDirectory: () => true,
      });

      const result = await directoryExists("/path/to/dir/");

      expect(result).toBe(true);
      expect(fs.promises.stat).toHaveBeenCalledWith("/path/to/dir/");
    });

    it("should handle Windows-style paths", async () => {
      fs.promises.stat.mockResolvedValue({
        isDirectory: () => true,
      });

      const result = await directoryExists("C:\\Users\\test\\folder");

      expect(result).toBe(true);
      expect(fs.promises.stat).toHaveBeenCalledWith("C:\\Users\\test\\folder");
    });

    it("should handle symlinks to directories", async () => {
      fs.promises.stat.mockResolvedValue({
        isDirectory: () => true,
      });

      const result = await directoryExists("/path/to/symlink");

      expect(result).toBe(true);
    });

    it("should handle symlinks to files", async () => {
      fs.promises.stat.mockResolvedValue({
        isDirectory: () => false,
      });

      const result = await directoryExists("/path/to/file-symlink");

      expect(result).toBe(false);
    });
  });
});
