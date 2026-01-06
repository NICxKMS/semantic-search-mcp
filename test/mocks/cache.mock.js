import { vi } from 'vitest';

export function createMockCache(overrides = {}) {
  const store = new Map();
  return {
    get: vi.fn((key) => store.get(key)),
    set: vi.fn((key, value) => store.set(key, value)),
    has: vi.fn((key) => store.has(key)),
    delete: vi.fn((key) => store.delete(key)),
    clear: vi.fn(() => store.clear()),
    size: vi.fn(() => store.size),
    save: vi.fn().mockResolvedValue(undefined),
    load: vi.fn().mockResolvedValue(undefined),
    ...overrides
  };
}
