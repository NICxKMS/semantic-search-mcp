// Setup for unit tests only
import { vi, beforeEach, afterEach } from 'vitest';

// Reset all mocks before each test
beforeEach(() => {
  vi.clearAllMocks();
});

// Clean up timers after each test
afterEach(() => {
  vi.useRealTimers();
});
