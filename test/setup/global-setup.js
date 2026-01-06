// Global setup for all tests
export async function setup() {
  // Set test environment
  process.env.NODE_ENV = 'test';
  process.env.LOG_LEVEL = 'silent';
}

export async function teardown() {
  // Global cleanup
}
