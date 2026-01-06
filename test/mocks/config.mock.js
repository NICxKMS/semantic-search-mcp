import { vi } from 'vitest';

export function createMockConfig(overrides = {}) {
  return {
    projectPath: '/test/project',
    cachePath: '/test/.cache',
    modelName: 'test-model',
    maxFileSize: 1024 * 1024,
    excludePatterns: ['node_modules', '.git'],
    includePatterns: ['**/*.js', '**/*.ts'],
    chunkSize: 512,
    chunkOverlap: 50,
    topK: 10,
    minScore: 0.5,
    device: 'cpu',
    ...overrides
  };
}
