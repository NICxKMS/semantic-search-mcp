import { vi } from 'vitest';

export function createMockProcessor(overrides = {}) {
  return {
    embedSingle: vi.fn().mockResolvedValue({ 
      vector: new Float32Array(384).fill(0.1), 
      norm: 1.0 
    }),
    processChunks: vi.fn().mockResolvedValue([
      { vector: new Float32Array(384).fill(0.1), norm: 1.0 }
    ]),
    dispose: vi.fn(),
    isReady: vi.fn().mockReturnValue(true),
    ...overrides
  };
}
