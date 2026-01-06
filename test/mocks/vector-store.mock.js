import { vi } from 'vitest';

export function createMockVectorStore(overrides = {}) {
  const vectors = [];
  return {
    add: vi.fn((vec) => vectors.push(vec)),
    search: vi.fn().mockReturnValue([]),
    remove: vi.fn(),
    clear: vi.fn(() => vectors.length = 0),
    size: vi.fn(() => vectors.length),
    ...overrides
  };
}
