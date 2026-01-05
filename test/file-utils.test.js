import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import { fileExists, directoryExists } from '../src/utils/file-utils.js';

// Mock fs.promises
vi.mock('node:fs', () => ({
  default: {
    promises: {
      access: vi.fn(),
      stat: vi.fn()
    },
    constants: {
      F_OK: 0
    }
  }
}));

describe('file-utils', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('fileExists', () => {
    it('returns true when file exists', async () => {
      fs.promises.access.mockResolvedValue(undefined);

      const result = await fileExists('/path/to/existing-file.txt');

      expect(result).toBe(true);
      expect(fs.promises.access).toHaveBeenCalledWith('/path/to/existing-file.txt', fs.constants.F_OK);
    });

    it('returns false when file does not exist', async () => {
      fs.promises.access.mockRejectedValue(new Error('ENOENT: no such file'));

      const result = await fileExists('/path/to/non-existing-file.txt');

      expect(result).toBe(false);
    });

    it('returns false on permission error', async () => {
      fs.promises.access.mockRejectedValue(new Error('EACCES: permission denied'));

      const result = await fileExists('/path/to/protected-file.txt');

      expect(result).toBe(false);
    });

    it('handles empty path', async () => {
      fs.promises.access.mockRejectedValue(new Error('ENOENT'));

      const result = await fileExists('');

      expect(result).toBe(false);
    });

    it('handles paths with special characters', async () => {
      fs.promises.access.mockResolvedValue(undefined);

      const result = await fileExists('/path/to/file with spaces.txt');

      expect(result).toBe(true);
      expect(fs.promises.access).toHaveBeenCalledWith('/path/to/file with spaces.txt', fs.constants.F_OK);
    });
  });

  describe('directoryExists', () => {
    it('returns true when directory exists', async () => {
      fs.promises.stat.mockResolvedValue({
        isDirectory: () => true
      });

      const result = await directoryExists('/path/to/existing-dir');

      expect(result).toBe(true);
      expect(fs.promises.stat).toHaveBeenCalledWith('/path/to/existing-dir');
    });

    it('returns false when path does not exist', async () => {
      fs.promises.stat.mockRejectedValue(new Error('ENOENT: no such file or directory'));

      const result = await directoryExists('/path/to/non-existing-dir');

      expect(result).toBe(false);
    });

    it('returns false when path is a file, not a directory', async () => {
      fs.promises.stat.mockResolvedValue({
        isDirectory: () => false
      });

      const result = await directoryExists('/path/to/file.txt');

      expect(result).toBe(false);
    });

    it('returns false on permission error', async () => {
      fs.promises.stat.mockRejectedValue(new Error('EACCES: permission denied'));

      const result = await directoryExists('/path/to/protected-dir');

      expect(result).toBe(false);
    });

    it('handles empty path', async () => {
      fs.promises.stat.mockRejectedValue(new Error('ENOENT'));

      const result = await directoryExists('');

      expect(result).toBe(false);
    });

    it('handles paths with trailing slash', async () => {
      fs.promises.stat.mockResolvedValue({
        isDirectory: () => true
      });

      const result = await directoryExists('/path/to/dir/');

      expect(result).toBe(true);
      expect(fs.promises.stat).toHaveBeenCalledWith('/path/to/dir/');
    });
  });
});
