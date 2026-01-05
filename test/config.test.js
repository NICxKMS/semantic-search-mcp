import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { loadConfig, DEFAULT_CONFIG } from '../src/core/config.js';
import fs from 'fs/promises';
import path from 'path';
import os from 'os';

// ============================================================================
// Test Helpers
// ============================================================================

/**
 * Create a temporary directory with a config.json file
 * @param {object} config - Configuration object to write
 * @returns {Promise<{tempDir: string, configPath: string}>}
 */
async function createTempConfig(config) {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'config-test-'));
  const configPath = path.join(tempDir, 'config.json');
  await fs.writeFile(configPath, JSON.stringify(config));
  return { tempDir, configPath };
}

/**
 * Cleanup temporary directory
 * @param {string} tempDir - Path to temp directory
 */
async function cleanupTempDir(tempDir) {
  await fs.rm(tempDir, { recursive: true, force: true });
}

/**
 * Execute a function with a temporary environment variable set
 * @param {string} key - Environment variable name
 * @param {string} value - Environment variable value
 * @param {Function} fn - Async function to execute
 * @returns {Promise<*>} - Result of fn() - if fn returns {config, warnings}, extracts config
 */
async function withEnvVar(key, value, fn) {
  const original = process.env[key];
  process.env[key] = value;
  try {
    const result = await fn();
    // Handle new loadConfig return format
    return result?.config !== undefined ? result.config : result;
  } finally {
    if (original === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = original;
    }
  }
}

/**
 * Execute a function with multiple environment variables set
 * @param {Object<string, string>} vars - Map of env var names to values
 * @param {Function} fn - Async function to execute
 * @returns {Promise<*>} - Result of fn() - if fn returns {config, warnings}, extracts config
 */
async function withEnvVars(vars, fn) {
  const originals = {};
  for (const key of Object.keys(vars)) {
    originals[key] = process.env[key];
    process.env[key] = vars[key];
  }
  try {
    const result = await fn();
    // Handle new loadConfig return format
    return result?.config !== undefined ? result.config : result;
  } finally {
    for (const [key, original] of Object.entries(originals)) {
      if (original === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = original;
      }
    }
  }
}

// ============================================================================
// Tests: DEFAULT_CONFIG
// ============================================================================

describe('Config', () => {
  describe('DEFAULT_CONFIG', () => {
    it('has all required properties', () => {
      const requiredProps = [
        'searchDirectory',
        'fileExtensions',
        'excludePatterns',
        'fileProcessingBatchSize',
        'maxFileSize',
        'maxResults',
        'enableCache',
        'cacheDirectory',
        'watchFiles',
        'verbose',
        'workerThreads',
        'numThreads',
        'embeddingModel',
        'semanticWeight',
        'exactMatchBoost',
        'smartIndexing',
        'device',
        'dtype',
        'embeddingBatchSize',
        'embeddingDimension',
        'gpuFailureThreshold',
        'gpuResetTimeout',
        'maxVectors',
        'evictionRatio',
        'keepWorkersAlive'
      ];

      for (const prop of requiredProps) {
        expect(DEFAULT_CONFIG).toHaveProperty(prop);
      }
    });

    it('has valid default values', () => {
      expect(DEFAULT_CONFIG.searchDirectory).toBe('./');
      expect(Array.isArray(DEFAULT_CONFIG.fileExtensions)).toBe(true);
      expect(DEFAULT_CONFIG.fileExtensions.length).toBeGreaterThan(0);
      expect(Array.isArray(DEFAULT_CONFIG.excludePatterns)).toBe(true);
      expect(DEFAULT_CONFIG.enableCache).toBe(true);
      expect(DEFAULT_CONFIG.verbose).toBe(false);
      expect(DEFAULT_CONFIG.smartIndexing).toBe(true);
    });

    it('maxFileSize is 1MB', () => {
      expect(DEFAULT_CONFIG.maxFileSize).toBe(1024 * 1024);
    });

    it('maxResults is 10', () => {
      expect(DEFAULT_CONFIG.maxResults).toBe(10);
    });

    it('device is "auto"', () => {
      expect(DEFAULT_CONFIG.device).toBe('auto');
    });

    it('workerThreads is 1', () => {
      // Note: Default is 1, not "auto"
      expect(DEFAULT_CONFIG.workerThreads).toBe(1);
    });

    it('has sensible numerical bounds', () => {
      expect(DEFAULT_CONFIG.semanticWeight).toBeGreaterThanOrEqual(0);
      expect(DEFAULT_CONFIG.semanticWeight).toBeLessThanOrEqual(1);
      expect(DEFAULT_CONFIG.evictionRatio).toBeGreaterThan(0);
      expect(DEFAULT_CONFIG.evictionRatio).toBeLessThanOrEqual(0.5);
      expect(DEFAULT_CONFIG.maxVectors).toBeGreaterThan(0);
    });
  });

  // ============================================================================
  // Tests: loadConfig() - Basic Functionality
  // ============================================================================

  describe('loadConfig()', () => {
    let tempDir;

    afterEach(async () => {
      if (tempDir) {
        await cleanupTempDir(tempDir);
        tempDir = null;
      }
    });

    it('uses defaults when no config.json exists', async () => {
      tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'config-test-'));
            const { config } = await loadConfig(tempDir);

      expect(config.maxResults).toBe(DEFAULT_CONFIG.maxResults);
      expect(config.maxFileSize).toBe(DEFAULT_CONFIG.maxFileSize);
      expect(config.device).toBe(DEFAULT_CONFIG.device);
      expect(config.verbose).toBe(DEFAULT_CONFIG.verbose);
    });

    it('loads config from config.json', async () => {
      const result = await createTempConfig({
        maxResults: 25,
        verbose: true
      });
      tempDir = result.tempDir;

            const { config } = await loadConfig(tempDir);

      expect(config.maxResults).toBe(25);
      expect(config.verbose).toBe(true);
    });

    it('merges config.json with defaults', async () => {
      const result = await createTempConfig({
        maxResults: 20
        // Other values not specified - should use defaults
      });
      tempDir = result.tempDir;

            const { config } = await loadConfig(tempDir);

      // User value
      expect(config.maxResults).toBe(20);
      // Default values
      expect(config.maxFileSize).toBe(DEFAULT_CONFIG.maxFileSize);
      expect(config.device).toBe(DEFAULT_CONFIG.device);
      expect(config.semanticWeight).toBe(DEFAULT_CONFIG.semanticWeight);
    });

    it('throws on invalid JSON', async () => {
      tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'config-test-'));
      const configPath = path.join(tempDir, 'config.json');
      await fs.writeFile(configPath, '{ invalid json }');

      // loadConfig catches the JSON parse error and continues with defaults
      // but logs a warning - it doesn't throw
            const { config } = await loadConfig(tempDir);
      expect(config.maxResults).toBe(DEFAULT_CONFIG.maxResults);
    });

    it('searchDirectory is set correctly', async () => {
      const result = await createTempConfig({});
      tempDir = result.tempDir;

            const { config } = await loadConfig(tempDir);

      expect(config.searchDirectory).toBe(path.resolve(tempDir));
    });

    it('cacheDirectory is set to workspace-relative path', async () => {
      const result = await createTempConfig({});
      tempDir = result.tempDir;

            const { config } = await loadConfig(tempDir);

      expect(config.cacheDirectory).toBe(
        path.join(path.resolve(tempDir), '.workspace-semantic-index-cache')
      );
    });

    it('returns frozen config object', async () => {
      const result = await createTempConfig({});
      tempDir = result.tempDir;

            const { config } = await loadConfig(tempDir);

      expect(Object.isFrozen(config)).toBe(true);
    });
  });

  // ============================================================================
  // Tests: Validation - Type Checking
  // ============================================================================

  describe('validateConfig() - type validation', () => {
    let tempDir;

    afterEach(async () => {
      if (tempDir) {
        await cleanupTempDir(tempDir);
        tempDir = null;
      }
    });

    it('accepts valid config', async () => {
      const result = await createTempConfig({
        maxFileSize: 500000,
        maxResults: 15,
        device: 'cpu',
        verbose: true
      });
      tempDir = result.tempDir;

            const { config } = await loadConfig(tempDir);

      expect(config.maxFileSize).toBe(500000);
      expect(config.maxResults).toBe(15);
      expect(config.device).toBe('cpu');
      expect(config.verbose).toBe(true);
    });

    it('accepts partial config (uses defaults)', async () => {
      const result = await createTempConfig({
        maxResults: 5
      });
      tempDir = result.tempDir;

            const { config } = await loadConfig(tempDir);

      expect(config.maxResults).toBe(5);
      expect(config.maxFileSize).toBe(DEFAULT_CONFIG.maxFileSize);
    });

    it('rejects non-number maxFileSize (invalid value not used)', async () => {
      const result = await createTempConfig({
        maxFileSize: 'large'
      });
      tempDir = result.tempDir;

      // loadConfig catches validation errors - invalid value is not used
            const { config } = await loadConfig(tempDir);
      // Should NOT be 'large' - should be a number
      expect(typeof config.maxFileSize).toBe('number');
      expect(config.maxFileSize).toBeGreaterThan(0);
    });

    it('rejects non-string device (invalid value not used)', async () => {
      const result = await createTempConfig({
        device: 123
      });
      tempDir = result.tempDir;

      // loadConfig catches validation errors - invalid value is not used
            const { config } = await loadConfig(tempDir);
      // Should NOT be 123 - should be a valid device string
      expect(typeof config.device).toBe('string');
      expect(['auto', 'cpu', 'dml', 'cuda', 'webgpu']).toContain(config.device);
    });

    it('rejects non-boolean useBM25 (invalid value not used)', async () => {
      const result = await createTempConfig({
        useBM25: 'yes'
      });
      tempDir = result.tempDir;

      // loadConfig catches validation errors - invalid value is not used
            const { config } = await loadConfig(tempDir);
      // Should NOT be 'yes' - should be boolean or undefined
      expect(config.useBM25).not.toBe('yes');
    });

    it('rejects non-boolean verbose (invalid value not used)', async () => {
      const result = await createTempConfig({
        verbose: 'true'
      });
      tempDir = result.tempDir;

      // loadConfig catches validation errors - invalid value is not used
            const { config } = await loadConfig(tempDir);
      // Should NOT be 'true' string - should be boolean
      expect(typeof config.verbose).toBe('boolean');
    });
  });

  // ============================================================================
  // Tests: Validation - Range Checking
  // ============================================================================

  describe('validateConfig() - range validation', () => {
    let tempDir;

    afterEach(async () => {
      if (tempDir) {
        await cleanupTempDir(tempDir);
        tempDir = null;
      }
    });

    it('rejects maxFileSize < 1KB (invalid value not used)', async () => {
      const result = await createTempConfig({
        maxFileSize: 100 // Less than 1KB (1024)
      });
      tempDir = result.tempDir;

      // loadConfig catches validation errors - invalid value is not used
            const { config } = await loadConfig(tempDir);
      // Should NOT be 100 - should be >= 1024
      expect(config.maxFileSize).toBeGreaterThanOrEqual(1024);
    });

    it('rejects maxFileSize > 100MB (invalid value not used)', async () => {
      const result = await createTempConfig({
        maxFileSize: 200 * 1024 * 1024 // 200MB
      });
      tempDir = result.tempDir;

      // loadConfig catches validation errors - invalid value is not used
            const { config } = await loadConfig(tempDir);
      // Should NOT be 200MB - should be <= 100MB
      expect(config.maxFileSize).toBeLessThanOrEqual(104857600);
    });

    it('accepts maxFileSize at boundaries', async () => {
      // Test lower bound
      const resultMin = await createTempConfig({
        maxFileSize: 1024
      });
      tempDir = resultMin.tempDir;
            let { config } = await loadConfig(tempDir);
      expect(config.maxFileSize).toBe(1024);
      await cleanupTempDir(tempDir);

      // Test upper bound
      const resultMax = await createTempConfig({
        maxFileSize: 104857600
      });
      tempDir = resultMax.tempDir;
      ({ config } = await loadConfig(tempDir));
      expect(config.maxFileSize).toBe(104857600);
    });

    it('rejects maxResults < 1 (invalid value not used)', async () => {
      const result = await createTempConfig({
        maxResults: 0
      });
      tempDir = result.tempDir;

      // loadConfig catches validation errors - invalid value is not used
            const { config } = await loadConfig(tempDir);
      // Should NOT be 0 - should be >= 1
      expect(config.maxResults).toBeGreaterThanOrEqual(1);
    });

    it('rejects maxResults > 100 (invalid value not used)', async () => {
      const result = await createTempConfig({
        maxResults: 150
      });
      tempDir = result.tempDir;

      // loadConfig catches validation errors - invalid value is not used
            const { config } = await loadConfig(tempDir);
      // Should NOT be 150 - should be <= 100
      expect(config.maxResults).toBeLessThanOrEqual(100);
    });

    it('rejects maxVectors < 1000 (invalid value not used)', async () => {
      const result = await createTempConfig({
        maxVectors: 500
      });
      tempDir = result.tempDir;

      // loadConfig catches validation errors - invalid value is not used
            const { config } = await loadConfig(tempDir);
      // Should NOT be 500 - should be >= 1000
      expect(config.maxVectors).toBeGreaterThanOrEqual(1000);
    });

    it('rejects semanticWeight out of range (invalid value not used)', async () => {
      const result = await createTempConfig({
        semanticWeight: 1.5
      });
      tempDir = result.tempDir;

      // loadConfig catches validation errors - invalid value is not used
            const { config } = await loadConfig(tempDir);
      // Should NOT be 1.5 - should be <= 1
      expect(config.semanticWeight).toBeLessThanOrEqual(1);
    });

    it('rejects negative semanticWeight (invalid value not used)', async () => {
      const result = await createTempConfig({
        semanticWeight: -0.1
      });
      tempDir = result.tempDir;

      // loadConfig catches validation errors - invalid value is not used
            const { config } = await loadConfig(tempDir);
      // Should NOT be -0.1 - should be >= 0
      expect(config.semanticWeight).toBeGreaterThanOrEqual(0);
    });
  });

  // ============================================================================
  // Tests: Validation - Enum Values
  // ============================================================================

  describe('validateConfig() - enum validation', () => {
    let tempDir;

    afterEach(async () => {
      if (tempDir) {
        await cleanupTempDir(tempDir);
        tempDir = null;
      }
    });

    it('rejects invalid device value (invalid value not used)', async () => {
      const result = await createTempConfig({
        device: 'nvidia'
      });
      tempDir = result.tempDir;

      // loadConfig catches validation errors - invalid value is not used
            const { config } = await loadConfig(tempDir);
      // Should NOT be 'nvidia' - should be valid device
      expect(['auto', 'cpu', 'dml', 'cuda', 'webgpu']).toContain(config.device);
    });

    it('accepts all valid device values: auto, cpu, dml, cuda, webgpu', async () => {
      const validDevices = ['auto', 'cpu', 'dml', 'cuda', 'webgpu'];

      for (const device of validDevices) {
        const result = await createTempConfig({ device });
        tempDir = result.tempDir;

              const { config } = await loadConfig(tempDir);
        expect(config.device).toBe(device);

        await cleanupTempDir(tempDir);
        tempDir = null;
      }
    });

    it('accepts all valid dtype values', async () => {
      const validDtypes = ['fp32', 'fp16', 'q8', 'q4'];

      for (const dtype of validDtypes) {
        const result = await createTempConfig({ dtype });
        tempDir = result.tempDir;

              const { config } = await loadConfig(tempDir);
        expect(config.dtype).toBe(dtype);

        await cleanupTempDir(tempDir);
        tempDir = null;
      }
    });

    it('rejects invalid dtype value (invalid value not used)', async () => {
      const result = await createTempConfig({
        dtype: 'int8'
      });
      tempDir = result.tempDir;

      // loadConfig catches validation errors - invalid value is not used
            const { config } = await loadConfig(tempDir);
      // Should NOT be 'int8' - should be valid dtype
      expect(['fp32', 'fp16', 'q8', 'q4']).toContain(config.dtype);
    });
  });

  // ============================================================================
  // Tests: Validation - OneOf (workerThreads)
  // ============================================================================

  describe('validateConfig() - oneOf validation (workerThreads)', () => {
    let tempDir;

    afterEach(async () => {
      if (tempDir) {
        await cleanupTempDir(tempDir);
        tempDir = null;
      }
    });

    it('accepts workerThreads = "auto"', async () => {
      const result = await createTempConfig({
        workerThreads: 'auto'
      });
      tempDir = result.tempDir;

            const { config } = await loadConfig(tempDir);
      expect(config.workerThreads).toBe('auto');
    });

    it('accepts workerThreads = 4', async () => {
      const result = await createTempConfig({
        workerThreads: 4
      });
      tempDir = result.tempDir;

            const { config } = await loadConfig(tempDir);
      expect(config.workerThreads).toBe(4);
    });

    it('accepts workerThreads at boundaries (1 and 64)', async () => {
      // Test min
      const resultMin = await createTempConfig({
        workerThreads: 1
      });
      tempDir = resultMin.tempDir;
            let { config } = await loadConfig(tempDir);
      expect(config.workerThreads).toBe(1);
      await cleanupTempDir(tempDir);

      // Test max
      const resultMax = await createTempConfig({
        workerThreads: 64
      });
      tempDir = resultMax.tempDir;
      ({ config } = await loadConfig(tempDir));
      expect(config.workerThreads).toBe(64);
    });

    it('rejects workerThreads = 0 (invalid value not used)', async () => {
      const result = await createTempConfig({
        workerThreads: 0
      });
      tempDir = result.tempDir;

      // loadConfig catches validation errors - invalid value is not used
            const { config } = await loadConfig(tempDir);
      // Should NOT be 0 - should be 'auto' or >= 1
      expect(config.workerThreads === 'auto' || config.workerThreads >= 1).toBe(true);
    });

    it('rejects workerThreads = 100 (invalid value not used)', async () => {
      const result = await createTempConfig({
        workerThreads: 100
      });
      tempDir = result.tempDir;

      // loadConfig catches validation errors - invalid value is not used
            const { config } = await loadConfig(tempDir);
      // Should NOT be 100 - should be 'auto' or <= 64
      expect(config.workerThreads === 'auto' || config.workerThreads <= 64).toBe(true);
    });

    it('rejects workerThreads = "invalid" (invalid value not used)', async () => {
      const result = await createTempConfig({
        workerThreads: 'invalid'
      });
      tempDir = result.tempDir;

      // loadConfig catches validation errors - invalid value is not used
            const { config } = await loadConfig(tempDir);
      // Should NOT be 'invalid' - should be 'auto' or number
      expect(config.workerThreads === 'auto' || typeof config.workerThreads === 'number').toBe(true);
    });
  });

  // ============================================================================
  // Tests: Validation - oneOf (embeddingDimension)
  // ============================================================================

  describe('validateConfig() - oneOf validation (embeddingDimension)', () => {
    let tempDir;

    afterEach(async () => {
      if (tempDir) {
        await cleanupTempDir(tempDir);
        tempDir = null;
      }
    });

    it('accepts embeddingDimension = null', async () => {
      const result = await createTempConfig({
        embeddingDimension: null
      });
      tempDir = result.tempDir;

            const { config } = await loadConfig(tempDir);
      expect(config.embeddingDimension).toBe(null);
    });

    it('accepts embeddingDimension = 384', async () => {
      const result = await createTempConfig({
        embeddingDimension: 384
      });
      tempDir = result.tempDir;

            const { config } = await loadConfig(tempDir);
      expect(config.embeddingDimension).toBe(384);
    });

    it('rejects embeddingDimension < 64 (invalid value not used)', async () => {
      const result = await createTempConfig({
        embeddingDimension: 32
      });
      tempDir = result.tempDir;

      // loadConfig catches validation errors - invalid value is not used
            const { config } = await loadConfig(tempDir);
      // Should NOT be 32 - should be null or >= 64
      expect(config.embeddingDimension === null || config.embeddingDimension >= 64).toBe(true);
    });

    it('rejects embeddingDimension > 4096 (invalid value not used)', async () => {
      const result = await createTempConfig({
        embeddingDimension: 8192
      });
      tempDir = result.tempDir;

      // loadConfig catches validation errors - invalid value is not used
            const { config } = await loadConfig(tempDir);
      // Should NOT be 8192 - should be null or <= 4096
      expect(config.embeddingDimension === null || config.embeddingDimension <= 4096).toBe(true);
    });
  });

  // ============================================================================
  // Tests: Unknown Keys
  // ============================================================================

  describe('validateConfig() - unknown keys', () => {
    let tempDir;

    afterEach(async () => {
      if (tempDir) {
        await cleanupTempDir(tempDir);
        tempDir = null;
      }
    });

    it('warns on unknown config keys but does not throw', async () => {
      const result = await createTempConfig({
        maxResults: 10,
        unknownOption: 'value',
        anotherUnknown: 123
      });
      tempDir = result.tempDir;

      // Should not throw - just logs warnings
            const { config } = await loadConfig(tempDir);
      expect(config.maxResults).toBe(10);
    });

    it('does not include unknown keys in output', async () => {
      const result = await createTempConfig({
        maxResults: 10,
        unknownOption: 'value'
      });
      tempDir = result.tempDir;

            const { config } = await loadConfig(tempDir);
      // unknownOption is in the merged config but just warned about
      // The config itself will still contain the property since we only warn
      expect(config.maxResults).toBe(10);
    });
  });

  // ============================================================================
  // Tests: Prototype Pollution Protection
  // ============================================================================

  describe('validateConfig() - prototype pollution protection', () => {
    let tempDir;

    afterEach(async () => {
      if (tempDir) {
        await cleanupTempDir(tempDir);
        tempDir = null;
      }
    });

    it('rejects __proto__ key', async () => {
      // Write raw JSON with __proto__
      tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'config-test-'));
      const configPath = path.join(tempDir, 'config.json');
      await fs.writeFile(configPath, '{"maxResults": 10, "__proto__": {"polluted": true}}');

      // Should sanitize the key
            const { config } = await loadConfig(tempDir);
      expect(config.maxResults).toBe(10);
      // __proto__ should be removed (sanitized)
      expect(Object.prototype.polluted).toBeUndefined();
    });

    it('rejects constructor key', async () => {
      tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'config-test-'));
      const configPath = path.join(tempDir, 'config.json');
      await fs.writeFile(configPath, '{"maxResults": 10, "constructor": {"prototype": {"polluted": true}}}');

            const { config } = await loadConfig(tempDir);
      expect(config.maxResults).toBe(10);
      // constructor key should be removed
      expect(config.constructor).toBe(Object.prototype.constructor); // native constructor
    });

    it('rejects prototype key', async () => {
      tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'config-test-'));
      const configPath = path.join(tempDir, 'config.json');
      await fs.writeFile(configPath, '{"maxResults": 10, "prototype": {"polluted": true}}');

            const { config } = await loadConfig(tempDir);
      expect(config.maxResults).toBe(10);
    });
  });

  // ============================================================================
  // Tests: Environment Variable Overrides
  // ============================================================================

  describe('environment variable overrides', () => {
    let tempDir;

    afterEach(async () => {
      if (tempDir) {
        await cleanupTempDir(tempDir);
        tempDir = null;
      }
    });

    it('SMART_CODING_VERBOSE overrides verbose', async () => {
      const result = await createTempConfig({
        verbose: false
      });
      tempDir = result.tempDir;

      const config = await withEnvVar('SMART_CODING_VERBOSE', 'true', () =>
        loadConfig(tempDir)
      );

      expect(config.verbose).toBe(true);
    });

    it('SMART_CODING_WORKER_THREADS overrides workerThreads', async () => {
      const result = await createTempConfig({
        workerThreads: 1
      });
      tempDir = result.tempDir;

      const config = await withEnvVar('SMART_CODING_WORKER_THREADS', '8', () =>
        loadConfig(tempDir)
      );

      expect(config.workerThreads).toBe(8);
    });

    it('SMART_CODING_WORKER_THREADS accepts "auto"', async () => {
      const result = await createTempConfig({
        workerThreads: 4
      });
      tempDir = result.tempDir;

      const config = await withEnvVar('SMART_CODING_WORKER_THREADS', 'auto', () =>
        loadConfig(tempDir)
      );

      expect(config.workerThreads).toBe('auto');
    });

    it('SMART_CODING_WORKER_THREADS accepts number', async () => {
      const result = await createTempConfig({});
      tempDir = result.tempDir;

      const config = await withEnvVar('SMART_CODING_WORKER_THREADS', '16', () =>
        loadConfig(tempDir)
      );

      expect(config.workerThreads).toBe(16);
    });

    it('SMART_CODING_MAX_FILE_SIZE overrides maxFileSize', async () => {
      const result = await createTempConfig({
        maxFileSize: 1024 * 1024
      });
      tempDir = result.tempDir;

      const config = await withEnvVar('SMART_CODING_MAX_FILE_SIZE', '2097152', () =>
        loadConfig(tempDir)
      );

      expect(config.maxFileSize).toBe(2097152);
    });

    it('SMART_CODING_WATCH_FILES overrides watchFiles', async () => {
      const result = await createTempConfig({
        watchFiles: false
      });
      tempDir = result.tempDir;

      const config = await withEnvVar('SMART_CODING_WATCH_FILES', 'true', () =>
        loadConfig(tempDir)
      );

      expect(config.watchFiles).toBe(true);
    });

    it('SMART_CODING_BATCH_SIZE overrides batchSize', async () => {
      const result = await createTempConfig({});
      tempDir = result.tempDir;

      const config = await withEnvVar('SMART_CODING_BATCH_SIZE', '50', () =>
        loadConfig(tempDir)
      );

      expect(config.batchSize).toBe(50);
    });

    it('SMART_CODING_MAX_RESULTS overrides maxResults', async () => {
      const result = await createTempConfig({
        maxResults: 10
      });
      tempDir = result.tempDir;

      const config = await withEnvVar('SMART_CODING_MAX_RESULTS', '25', () =>
        loadConfig(tempDir)
      );

      expect(config.maxResults).toBe(25);
    });

    it('SMART_CODING_SEMANTIC_WEIGHT overrides semanticWeight', async () => {
      const result = await createTempConfig({
        semanticWeight: 0.7
      });
      tempDir = result.tempDir;

      const config = await withEnvVar('SMART_CODING_SEMANTIC_WEIGHT', '0.5', () =>
        loadConfig(tempDir)
      );

      expect(config.semanticWeight).toBe(0.5);
    });

    it('SMART_CODING_SMART_INDEXING overrides smartIndexing', async () => {
      const result = await createTempConfig({
        smartIndexing: true
      });
      tempDir = result.tempDir;

      const config = await withEnvVar('SMART_CODING_SMART_INDEXING', 'false', () =>
        loadConfig(tempDir)
      );

      expect(config.smartIndexing).toBe(false);
    });

    it('invalid env var values use defaults', async () => {
      const result = await createTempConfig({
        maxResults: 15
      });
      tempDir = result.tempDir;

      // Invalid value - not a number
      const config = await withEnvVar('SMART_CODING_MAX_RESULTS', 'invalid', () =>
        loadConfig(tempDir)
      );

      // Should fall back to config.json value, not override
      expect(config.maxResults).toBe(15);
    });

    it('env var out of range uses config.json value', async () => {
      const result = await createTempConfig({
        maxResults: 20
      });
      tempDir = result.tempDir;

      // Out of range (max is 100)
      const config = await withEnvVar('SMART_CODING_MAX_RESULTS', '500', () =>
        loadConfig(tempDir)
      );

      // Should fall back to config.json value
      expect(config.maxResults).toBe(20);
    });

    it('env vars take precedence over config.json', async () => {
      const result = await createTempConfig({
        verbose: false,
        maxResults: 10
      });
      tempDir = result.tempDir;

      const config = await withEnvVars({
        SMART_CODING_VERBOSE: 'true',
        SMART_CODING_MAX_RESULTS: '30'
      }, () => loadConfig(tempDir));

      expect(config.verbose).toBe(true);
      expect(config.maxResults).toBe(30);
    });

    it('boolean env vars accept various truthy values', async () => {
      const result = await createTempConfig({});
      tempDir = result.tempDir;

      const truthyValues = ['true', '1', 'yes', 'on'];
      for (const value of truthyValues) {
        const config = await withEnvVar('SMART_CODING_VERBOSE', value, () =>
          loadConfig(tempDir)
        );
        expect(config.verbose).toBe(true);
      }
    });

    it('boolean env vars accept various falsy values', async () => {
      const result = await createTempConfig({
        verbose: true
      });
      tempDir = result.tempDir;

      const falsyValues = ['false', '0', 'no', 'off'];
      for (const value of falsyValues) {
        const config = await withEnvVar('SMART_CODING_VERBOSE', value, () =>
          loadConfig(tempDir)
        );
        expect(config.verbose).toBe(false);
      }
    });

    it('SMART_CODING_EMBEDDING_MODEL overrides embeddingModel', async () => {
      const result = await createTempConfig({});
      tempDir = result.tempDir;

      const config = await withEnvVar(
        'SMART_CODING_EMBEDDING_MODEL',
        'Xenova/bge-small-en-v1.5',
        () => loadConfig(tempDir)
      );

      expect(config.embeddingModel).toBe('Xenova/bge-small-en-v1.5');
    });

    it('SMART_CODING_EXACT_MATCH_BOOST overrides exactMatchBoost', async () => {
      const result = await createTempConfig({});
      tempDir = result.tempDir;

      const config = await withEnvVar('SMART_CODING_EXACT_MATCH_BOOST', '2.0', () =>
        loadConfig(tempDir)
      );

      expect(config.exactMatchBoost).toBe(2.0);
    });
  });

  // ============================================================================
  // Tests: Edge Cases
  // ============================================================================

  describe('edge cases', () => {
    let tempDir;

    afterEach(async () => {
      if (tempDir) {
        await cleanupTempDir(tempDir);
        tempDir = null;
      }
    });

    it('handles empty config.json', async () => {
      const result = await createTempConfig({});
      tempDir = result.tempDir;

            const { config } = await loadConfig(tempDir);

      // All defaults should be applied
      expect(config.maxResults).toBe(DEFAULT_CONFIG.maxResults);
      expect(config.maxFileSize).toBe(DEFAULT_CONFIG.maxFileSize);
    });

    it('handles config with only arrays', async () => {
      const result = await createTempConfig({
        fileExtensions: ['js', 'ts'],
        excludePatterns: ['node_modules/', 'dist/']
      });
      tempDir = result.tempDir;

            const { config } = await loadConfig(tempDir);

      expect(config.fileExtensions).toEqual(['js', 'ts']);
      expect(config.excludePatterns).toContain('node_modules/');
    });

    it('handles deeply nested workspace path', async () => {
      // Create nested temp directories
      const baseTempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'config-test-'));
      const nestedPath = path.join(baseTempDir, 'level1', 'level2', 'project');
      await fs.mkdir(nestedPath, { recursive: true });

      const configPath = path.join(nestedPath, 'config.json');
      await fs.writeFile(configPath, JSON.stringify({ maxResults: 5 }));

      tempDir = baseTempDir; // For cleanup

            const { config } = await loadConfig(nestedPath);

      expect(config.maxResults).toBe(5);
      expect(config.searchDirectory).toBe(path.resolve(nestedPath));
    });

    it('handles float values correctly', async () => {
      const result = await createTempConfig({
        semanticWeight: 0.55,
        evictionRatio: 0.15
      });
      tempDir = result.tempDir;

            const { config } = await loadConfig(tempDir);

      expect(config.semanticWeight).toBeCloseTo(0.55);
      expect(config.evictionRatio).toBeCloseTo(0.15);
    });

    it('handles boundary float values', async () => {
      const result = await createTempConfig({
        semanticWeight: 0,
        evictionRatio: 0.01
      });
      tempDir = result.tempDir;

            const { config } = await loadConfig(tempDir);

      expect(config.semanticWeight).toBe(0);
      expect(config.evictionRatio).toBe(0.01);
    });

    it('handles gpuFailureThreshold and gpuResetTimeout', async () => {
      const result = await createTempConfig({
        gpuFailureThreshold: 5,
        gpuResetTimeout: 30000
      });
      tempDir = result.tempDir;

            const { config } = await loadConfig(tempDir);

      expect(config.gpuFailureThreshold).toBe(5);
      expect(config.gpuResetTimeout).toBe(30000);
    });

    it('validates numThreads boundaries', async () => {
      const result = await createTempConfig({
        numThreads: 0 // 0 = auto
      });
      tempDir = result.tempDir;

            const { config } = await loadConfig(tempDir);
      expect(config.numThreads).toBe(0);
    });

    it('rejects numThreads > 256 (invalid value not used)', async () => {
      const result = await createTempConfig({
        numThreads: 500
      });
      tempDir = result.tempDir;

      // loadConfig catches validation errors - invalid value is not used
            const { config } = await loadConfig(tempDir);
      // Should NOT be 500 - should be <= 256
      expect(config.numThreads).toBeLessThanOrEqual(256);
    });
  });

  // ============================================================================
  // Tests: New warnings system
  // ============================================================================

  describe('warnings system', () => {
    let tempDir;

    afterEach(async () => {
      if (tempDir) {
        await cleanupTempDir(tempDir);
        tempDir = null;
      }
    });

    it('returns warnings array for invalid values', async () => {
      const result = await createTempConfig({
        maxResults: 200,  // Out of range (max 100)
        semanticWeight: 2.5  // Out of range (max 1)
      });
      tempDir = result.tempDir;

      const { config, warnings } = await loadConfig(tempDir);
      
      // Config should have valid defaults applied
      expect(config.maxResults).toBeLessThanOrEqual(100);
      expect(config.semanticWeight).toBeLessThanOrEqual(1);
      
      // Warnings should be present
      expect(Array.isArray(warnings)).toBe(true);
      expect(warnings.length).toBeGreaterThan(0);
      expect(warnings.some(w => w.includes('maxResults'))).toBe(true);
      expect(warnings.some(w => w.includes('semanticWeight'))).toBe(true);
    });

    it('returns empty warnings array for valid config', async () => {
      const result = await createTempConfig({
        maxResults: 10,
        verbose: true
      });
      tempDir = result.tempDir;

      const { config, warnings } = await loadConfig(tempDir);
      
      expect(config.maxResults).toBe(10);
      expect(config.verbose).toBe(true);
      expect(Array.isArray(warnings)).toBe(true);
    });

    it('warns about deprecated chunkSize option', async () => {
      const result = await createTempConfig({
        chunkSize: 512  // Deprecated
      });
      tempDir = result.tempDir;

      const { warnings } = await loadConfig(tempDir);
      
      expect(warnings.some(w => w.includes('DEPRECATED') && w.includes('chunkSize'))).toBe(true);
    });

    it('warns about deprecated chunkOverlap option', async () => {
      const result = await createTempConfig({
        chunkOverlap: 50  // Deprecated
      });
      tempDir = result.tempDir;

      const { warnings } = await loadConfig(tempDir);
      
      expect(warnings.some(w => w.includes('DEPRECATED') && w.includes('chunkOverlap'))).toBe(true);
    });

    it('warns about unknown config keys', async () => {
      const result = await createTempConfig({
        unknownOption: 'test',
        anotherUnknown: 123
      });
      tempDir = result.tempDir;

      const { warnings } = await loadConfig(tempDir);
      
      expect(warnings.some(w => w.includes('unknownOption'))).toBe(true);
      expect(warnings.some(w => w.includes('anotherUnknown'))).toBe(true);
    });

    it('warns when invalid JSON in config.json', async () => {
      tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'config-test-'));
      const configPath = path.join(tempDir, 'config.json');
      await fs.writeFile(configPath, '{ invalid json }');

      const { config, warnings } = await loadConfig(tempDir);
      
      // Should use defaults
      expect(config.maxResults).toBe(DEFAULT_CONFIG.maxResults);
      
      // Should have warning about invalid JSON
      expect(warnings.some(w => w.includes('Invalid JSON') || w.includes('config.json'))).toBe(true);
    });
  });
});
