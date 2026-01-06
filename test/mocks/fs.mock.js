import { vi } from 'vitest';

export function createMockFs() {
  const files = new Map();
  return {
    readFile: vi.fn(async (path) => {
      if (files.has(path)) return files.get(path);
      throw new Error(`ENOENT: ${path}`);
    }),
    writeFile: vi.fn(async (path, content) => {
      files.set(path, content);
    }),
    unlink: vi.fn(async (path) => {
      files.delete(path);
    }),
    mkdir: vi.fn().mockResolvedValue(undefined),
    readdir: vi.fn().mockResolvedValue([]),
    stat: vi.fn().mockResolvedValue({ isFile: () => true, isDirectory: () => false }),
    access: vi.fn().mockResolvedValue(undefined),
    _files: files,
    _setFile: (path, content) => files.set(path, content),
    _clear: () => files.clear()
  };
}
