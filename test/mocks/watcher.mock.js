import { vi } from 'vitest';
import { EventEmitter } from 'events';

export function createMockWatcher(overrides = {}) {
  const emitter = new EventEmitter();
  return {
    on: vi.fn((event, cb) => emitter.on(event, cb)),
    off: vi.fn((event, cb) => emitter.off(event, cb)),
    emit: (event, ...args) => emitter.emit(event, ...args),
    start: vi.fn().mockResolvedValue(undefined),
    stop: vi.fn().mockResolvedValue(undefined),
    isWatching: vi.fn().mockReturnValue(false),
    ...overrides
  };
}
