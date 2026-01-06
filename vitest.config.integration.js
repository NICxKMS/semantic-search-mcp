import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/integration/**/*.test.js'],
    exclude: [],
    testTimeout: 30000,
    hookTimeout: 30000,
    fileParallelism: false,
    sequence: { concurrent: false },
    isolate: true,
    setupFiles: ['./test/setup/integration-setup.js'],
    pool: 'forks'
  }
});
