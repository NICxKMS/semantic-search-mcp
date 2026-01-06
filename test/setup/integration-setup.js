// Setup for integration tests
import { beforeAll, afterAll } from 'vitest';
import fs from 'fs/promises';
import path from 'path';

const TEST_CACHE_DIR = path.join(process.cwd(), '.test-cache');

beforeAll(async () => {
  // Create test cache directory
  await fs.mkdir(TEST_CACHE_DIR, { recursive: true });
});

afterAll(async () => {
  // Clean up test cache
  await fs.rm(TEST_CACHE_DIR, { recursive: true, force: true });
});

export { TEST_CACHE_DIR };
