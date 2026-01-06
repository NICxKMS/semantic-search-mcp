import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/e2e/**/*.test.js'],
    exclude: [],
    testTimeout: 60000,
    hookTimeout: 60000,
    fileParallelism: false,
    sequence: { concurrent: false },
    isolate: true,
    pool: 'forks'
  }
});
