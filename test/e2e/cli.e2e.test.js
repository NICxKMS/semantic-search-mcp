/**
 * E2E Tests for CLI Commands
 *
 * Tests the CLI entry point commands:
 * - --help flag
 * - --version flag
 * - Config loading
 * - Error handling
 *
 * Uses dynamic imports compatible with vitest forks pool.
 *
 * @module test/e2e/cli.e2e.test
 */

import { describe, it, expect, vi, beforeEach, afterEach, beforeAll, afterAll } from 'vitest';
import fs from 'fs/promises';
import path from 'path';
import os from 'os';

// ============================================================================
// Test Fixtures
// ============================================================================

let tempDir;
let originalCwd;
let originalArgv;

beforeAll(async () => {
  // Create temp directory for test workspace
  tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'mcp-cli-e2e-'));
  
  // Create a minimal test file structure
  await fs.mkdir(path.join(tempDir, 'src'), { recursive: true });
  await fs.writeFile(
    path.join(tempDir, 'src', 'index.js'),
    'export function main() { console.log("test"); }'
  );
  
  // Create a test config file
  await fs.writeFile(
    path.join(tempDir, 'config.json'),
    JSON.stringify({
      searchDirectory: tempDir,
      cacheDirectory: path.join(tempDir, '.cache'),
      embeddingModel: 'Xenova/all-MiniLM-L6-v2',
      device: 'cpu',
      maxResults: 10,
    }, null, 2)
  );
  
  originalCwd = process.cwd();
  originalArgv = [...process.argv];
});

afterAll(async () => {
  // Cleanup temp directory
  if (tempDir) {
    await fs.rm(tempDir, { recursive: true, force: true });
  }
  
  // Restore cwd and argv
  try {
    process.chdir(originalCwd);
  } catch {
    // Ignore if cwd is already correct
  }
  process.argv = originalArgv;
});

beforeEach(() => {
  vi.clearAllMocks();
  process.argv = [...originalArgv];
});

afterEach(() => {
  process.argv = [...originalArgv];
});

// ============================================================================
// Tests: CLI Module Imports
// ============================================================================

describe('CLI Commands', { timeout: 60000 }, () => {
  describe('CLI Module', () => {
    it('should export parseArgs function', async () => {
      const cli = await import('../../src/cli.js');
      expect(typeof cli.parseArgs).toBe('function');
    });

    it('should export getVersion function', async () => {
      const cli = await import('../../src/cli.js');
      expect(typeof cli.getVersion).toBe('function');
    });

    it('should export printStartupSummary function', async () => {
      const cli = await import('../../src/cli.js');
      expect(typeof cli.printStartupSummary).toBe('function');
    });
  });

  // ============================================================================
  // Tests: Version Flag
  // ============================================================================

  describe('--version flag', () => {
    it('should return a valid semantic version', async () => {
      const { getVersion } = await import('../../src/cli.js');
      const version = getVersion();
      
      expect(version).toMatch(/^\d+\.\d+\.\d+/);
    });

    it('should match package.json version', async () => {
      const { getVersion } = await import('../../src/cli.js');
      const version = getVersion();
      
      const packagePath = path.resolve(process.cwd(), 'package.json');
      const packageJson = JSON.parse(await fs.readFile(packagePath, 'utf8'));
      
      expect(version).toBe(packageJson.version);
    });
  });

  // ============================================================================
  // Tests: Argument Parsing
  // ============================================================================

  describe('Argument Parsing', () => {
    it('should parse --workspace with = syntax', async () => {
      process.argv = ['node', 'cli.js', `--workspace=${tempDir}`];
      
      const { parseArgs } = await import('../../src/cli.js');
      const { workspaceDir } = parseArgs();
      
      expect(workspaceDir).toBe(tempDir);
    });

    it('should parse --workspace with space syntax', async () => {
      process.argv = ['node', 'cli.js', '--workspace', tempDir];
      
      const { parseArgs } = await import('../../src/cli.js');
      const { workspaceDir } = parseArgs();
      
      expect(workspaceDir).toBe(tempDir);
    });

    it('should return null workspaceDir when not provided', async () => {
      process.argv = ['node', 'cli.js'];
      
      const { parseArgs } = await import('../../src/cli.js');
      const { workspaceDir } = parseArgs();
      
      expect(workspaceDir).toBeNull();
    });

    it('should handle unexpanded IDE variables gracefully', async () => {
      process.argv = ['node', 'cli.js', '--workspace=${workspaceFolder}'];
      
      const { parseArgs } = await import('../../src/cli.js');
      const { workspaceDir } = parseArgs();
      
      // Should fall back to cwd when variable is unexpanded
      expect(workspaceDir).toBe(process.cwd());
    });

    it('should handle multiple arguments', async () => {
      process.argv = ['node', 'cli.js', '--verbose', `--workspace=${tempDir}`, '--other'];
      
      const { parseArgs } = await import('../../src/cli.js');
      const { workspaceDir } = parseArgs();
      
      expect(workspaceDir).toBe(tempDir);
    });
  });

  // ============================================================================
  // Tests: Startup Summary
  // ============================================================================

  describe('Startup Summary', () => {
    it('should print startup summary without throwing', async () => {
      const { printStartupSummary } = await import('../../src/cli.js');
      
      const mockConfig = {
        embeddingModel: 'Xenova/all-MiniLM-L6-v2',
        searchDirectory: tempDir,
      };
      
      // Mock stderr.write to capture output
      const originalWrite = process.stderr.write.bind(process.stderr);
      let output = '';
      process.stderr.write = (str) => {
        output += str;
        return true;
      };
      
      expect(() => {
        printStartupSummary(mockConfig, 100, 'CPU');
      }).not.toThrow();
      
      // Restore stderr
      process.stderr.write = originalWrite;
      
      // Verify output contains expected elements
      expect(output).toContain('Semantic Search MCP Server');
      expect(output).toContain('Device');
      expect(output).toContain('Cached');
    });

    it('should format model name correctly in summary', async () => {
      const { printStartupSummary } = await import('../../src/cli.js');
      
      const mockConfig = {
        embeddingModel: 'Xenova/bge-small-en-v1.5',
        searchDirectory: tempDir,
      };
      
      const originalWrite = process.stderr.write.bind(process.stderr);
      let output = '';
      process.stderr.write = (str) => {
        output += str;
        return true;
      };
      
      printStartupSummary(mockConfig, 50, 'GPU (CUDA)');
      
      process.stderr.write = originalWrite;
      
      // Model name should be truncated/formatted
      expect(output).toContain('Model');
    });

    it('should display device info in summary', async () => {
      const { printStartupSummary } = await import('../../src/cli.js');
      
      const mockConfig = {
        embeddingModel: 'Xenova/all-MiniLM-L6-v2',
        searchDirectory: tempDir,
      };
      
      const originalWrite = process.stderr.write.bind(process.stderr);
      let output = '';
      process.stderr.write = (str) => {
        output += str;
        return true;
      };
      
      printStartupSummary(mockConfig, 100, 'GPU (WebGPU)');
      
      process.stderr.write = originalWrite;
      
      expect(output).toContain('GPU');
    });
  });

  // ============================================================================
  // Tests: Config Loading
  // ============================================================================

  describe('Config Loading', () => {
    it('should load config from file', async () => {
      const { loadConfig } = await import('../../src/core/config.js');
      
      const { config, warnings } = await loadConfig(tempDir);
      
      expect(config).toBeDefined();
      expect(config.searchDirectory).toBeDefined();
      expect(Array.isArray(warnings)).toBe(true);
    });

    it('should return frozen config object', async () => {
      const { loadConfig } = await import('../../src/core/config.js');
      
      const { config } = await loadConfig(tempDir);
      
      // Config should be frozen
      expect(Object.isFrozen(config)).toBe(true);
    });

    it('should handle missing config gracefully', async () => {
      const { loadConfig } = await import('../../src/core/config.js');
      
      const emptyDir = await fs.mkdtemp(path.join(os.tmpdir(), 'mcp-empty-'));
      
      try {
        const { config, warnings } = await loadConfig(emptyDir);
        
        // Should still return a valid config with defaults
        expect(config).toBeDefined();
        expect(config.searchDirectory).toBeDefined();
      } finally {
        await fs.rm(emptyDir, { recursive: true, force: true });
      }
    });

    it('should validate required config fields', async () => {
      const { loadConfig } = await import('../../src/core/config.js');
      
      const { config } = await loadConfig(tempDir);
      
      // Check that essential fields are present
      expect(config.searchDirectory).toBeDefined();
      expect(config.embeddingModel).toBeDefined();
      expect(typeof config.maxResults).toBe('number');
    });

    it('should have sensible default values', async () => {
      const { loadConfig } = await import('../../src/core/config.js');
      
      const { config } = await loadConfig(tempDir);
      
      // Check defaults are sensible
      expect(config.maxResults).toBeGreaterThan(0);
      expect(config.maxResults).toBeLessThanOrEqual(100);
    });
  });

  // ============================================================================
  // Tests: Error Handling
  // ============================================================================

  describe('Error Handling', () => {
    it('should handle invalid workspace directory', async () => {
      const { ServiceFactory } = await import('../../src/core/service-factory.js');
      
      const factory = new ServiceFactory({
        workspaceDir: '/nonexistent/path/that/does/not/exist',
      });
      
      // Should not throw during factory creation
      expect(factory).toBeDefined();
    });

    it('should handle config with invalid JSON gracefully', async () => {
      const invalidConfigDir = await fs.mkdtemp(path.join(os.tmpdir(), 'mcp-invalid-'));
      
      try {
        // Write invalid JSON
        await fs.writeFile(
          path.join(invalidConfigDir, 'config.json'),
          '{ invalid json }'
        );
        
        const { loadConfig } = await import('../../src/core/config.js');
        
        // Should handle gracefully (either throw specific error or use defaults)
        try {
          const { config } = await loadConfig(invalidConfigDir);
          // If it doesn't throw, should have valid defaults
          expect(config).toBeDefined();
        } catch (err) {
          // If it throws, error message should be helpful
          expect(err.message).toBeDefined();
        }
      } finally {
        await fs.rm(invalidConfigDir, { recursive: true, force: true });
      }
    });
  });

  // ============================================================================
  // Tests: ServiceFactory Integration
  // ============================================================================

  describe('ServiceFactory Integration', () => {
    it('should create factory with workspace directory', async () => {
      const { ServiceFactory } = await import('../../src/core/service-factory.js');
      
      const factory = new ServiceFactory({ workspaceDir: tempDir });
      
      expect(factory).toBeDefined();
      expect(factory.options.workspaceDir).toBe(tempDir);
    });

    it('should accept config overrides option', async () => {
      const { ServiceFactory } = await import('../../src/core/service-factory.js');
      
      // ServiceFactory accepts configOverrides option
      const factory = new ServiceFactory({
        workspaceDir: tempDir,
        configOverrides: {
          maxResults: 20,
          verbose: true,
        },
      });
      
      // Verify factory stores the options (actual override happens on mutable copy)
      expect(factory.options.configOverrides).toBeDefined();
      expect(factory.options.configOverrides.maxResults).toBe(20);
      expect(factory.options.configOverrides.verbose).toBe(true);
    });

    it('should cache config after first load', async () => {
      const { ServiceFactory } = await import('../../src/core/service-factory.js');
      
      const factory = new ServiceFactory({ workspaceDir: tempDir });
      
      const config1 = await factory.getConfig();
      const config2 = await factory.getConfig();
      
      // Should return same instance (config is frozen, so reference equality works)
      expect(config1).toBe(config2);
    });

    it('should provide config warnings', async () => {
      const { ServiceFactory } = await import('../../src/core/service-factory.js');
      
      const factory = new ServiceFactory({ workspaceDir: tempDir });
      
      await factory.getConfig();
      const warnings = factory.getConfigWarnings();
      
      expect(Array.isArray(warnings)).toBe(true);
    });

    it('should create rate limiters', async () => {
      const { ServiceFactory } = await import('../../src/core/service-factory.js');
      
      const factory = new ServiceFactory({ workspaceDir: tempDir });
      
      const limiters = factory.createRateLimiters();
      
      expect(limiters.searchRateLimiter).toBeDefined();
      expect(limiters.indexRateLimiter).toBeDefined();
      expect(typeof limiters.searchRateLimiter.check).toBe('function');
      expect(typeof limiters.indexRateLimiter.check).toBe('function');
    });

    it('should rate limiters work correctly', async () => {
      const { ServiceFactory } = await import('../../src/core/service-factory.js');
      
      const factory = new ServiceFactory({ workspaceDir: tempDir });
      
      const { searchRateLimiter } = factory.createRateLimiters();
      
      // Should allow first check
      expect(searchRateLimiter.check()).toBe(true);
      expect(searchRateLimiter.remaining()).toBeLessThan(100);
    });
  });

  // ============================================================================
  // Tests: Entry Point
  // ============================================================================

  describe('Entry Point', () => {
    it('should export getIndexingState from server module', async () => {
      const { getIndexingState } = await import('../../src/server.js');
      
      expect(typeof getIndexingState).toBe('function');
    });

    it('should export RateLimiter from server module', async () => {
      const { RateLimiter } = await import('../../src/server.js');
      
      expect(RateLimiter).toBeDefined();
    });

    it('should have executable entry in package.json', async () => {
      const packagePath = path.resolve(process.cwd(), 'package.json');
      const packageJson = JSON.parse(await fs.readFile(packagePath, 'utf8'));
      
      expect(packageJson.bin).toBeDefined();
      expect(packageJson.bin['smart-search-mcp']).toBeDefined();
    });

    it('should have correct main entry in package.json', async () => {
      const packagePath = path.resolve(process.cwd(), 'package.json');
      const packageJson = JSON.parse(await fs.readFile(packagePath, 'utf8'));
      
      expect(packageJson.main).toBeDefined();
      expect(packageJson.main).toContain('index.js');
    });
  });

  // ============================================================================
  // Tests: Environment Variables
  // ============================================================================

  describe('Environment Variables', () => {
    it('should support config via environment variables', async () => {
      const { loadEnvOverrides } = await import('../../src/core/config-env.js');
      
      // Set up env vars
      const originalEnv = process.env.SMART_CODING_MAX_RESULTS;
      process.env.SMART_CODING_MAX_RESULTS = '25';
      
      try {
        const { overrides, overriddenKeys } = loadEnvOverrides();
        
        // loadEnvOverrides returns environment overrides
        expect(typeof overrides).toBe('object');
        expect(Array.isArray(overriddenKeys)).toBe(true);
        expect(overrides.maxResults).toBe(25);
        expect(overriddenKeys).toContain('maxResults');
      } finally {
        if (originalEnv !== undefined) {
          process.env.SMART_CODING_MAX_RESULTS = originalEnv;
        } else {
          delete process.env.SMART_CODING_MAX_RESULTS;
        }
      }
    });

    it('should handle missing environment variables', async () => {
      const { loadEnvOverrides } = await import('../../src/core/config-env.js');
      
      // Ensure env vars are not set
      const savedEnvs = {};
      const envKeys = ['SMART_CODING_VERBOSE', 'SMART_CODING_MAX_RESULTS', 'SMART_CODING_EMBEDDING_MODEL'];
      
      for (const key of envKeys) {
        savedEnvs[key] = process.env[key];
        delete process.env[key];
      }
      
      try {
        const { overrides, overriddenKeys } = loadEnvOverrides();
        expect(typeof overrides).toBe('object');
        expect(Array.isArray(overriddenKeys)).toBe(true);
      } finally {
        // Restore
        for (const key of envKeys) {
          if (savedEnvs[key] !== undefined) {
            process.env[key] = savedEnvs[key];
          }
        }
      }
    });
  });

  // ============================================================================
  // Tests: RateLimiter
  // ============================================================================

  describe('RateLimiter', () => {
    it('should create rate limiter with custom limits', async () => {
      const { RateLimiter } = await import('../../src/core/rate-limiter.js');
      
      const limiter = new RateLimiter(10, 1000); // 10 requests per second
      
      expect(limiter).toBeDefined();
      expect(typeof limiter.check).toBe('function');
      expect(typeof limiter.remaining).toBe('function');
    });

    it('should track remaining requests', async () => {
      const { RateLimiter } = await import('../../src/core/rate-limiter.js');
      
      const limiter = new RateLimiter(5, 60000); // 5 requests per minute
      
      const initialRemaining = limiter.remaining();
      limiter.check();
      const afterRemaining = limiter.remaining();
      
      expect(afterRemaining).toBe(initialRemaining - 1);
    });

    it('should block when limit exceeded', async () => {
      const { RateLimiter } = await import('../../src/core/rate-limiter.js');
      
      const limiter = new RateLimiter(2, 60000); // 2 requests per minute
      
      expect(limiter.check()).toBe(true);
      expect(limiter.check()).toBe(true);
      expect(limiter.check()).toBe(false); // Should be blocked
    });
  });
});
