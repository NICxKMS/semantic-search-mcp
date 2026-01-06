import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/unit/**/*.test.js'],
    exclude: [],
    testTimeout: 5000,
    hookTimeout: 5000,
    fileParallelism: true,
    sequence: { concurrent: false },
    isolate: true,
    setupFiles: ['./test/setup/unit-setup.js'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.js'],
      exclude: ['src/index.js', 'src/**/index.js'],
      thresholds: {
        lines: 80,
        branches: 70,
        functions: 80,
        statements: 80
      }
    }
  }
});
