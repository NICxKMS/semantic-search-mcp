import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Test files pattern
    include: ['test/**/*.test.js'],
    
    // Exclude profiling tests and node:test files from vitest
    exclude: [
      'test/profiling/**/*.test.js',
      'test/download-grammars.test.js'  // Uses node:test, run with: node test/download-grammars.test.js
    ],
    
    // Global test timeout (embedding models can be slow)
    testTimeout: 180000,
    
    // Hook timeout for setup/teardown
    hookTimeout: 180000,
    
    // Run test files sequentially to avoid resource conflicts
    // Each file loads the embedding model which uses significant memory
    fileParallelism: false,
    
    // Run tests within a file sequentially
    sequence: {
      concurrent: false
    },
    
    // Verbose output
    reporters: ['verbose'],
    
    // Isolate tests to prevent memory leaks between test files
    isolate: true
  }
});
