# Test Suite Documentation

This project uses [Vitest](https://vitest.dev/) as its test runner with a three-tier testing architecture.

## Test Structure

```
test/
├── unit/                      # Unit tests (fast, isolated)
│   ├── core/                  # Core infrastructure tests
│   ├── embedding/             # Embedding pipeline tests
│   ├── indexing/              # Indexing system tests
│   ├── project/               # Project detection tests
│   ├── search/                # Search functionality tests
│   ├── text/                  # Text processing tests
│   ├── tools/                 # MCP tool tests
│   └── utils/                 # Utility function tests
├── integration/               # Integration tests (multi-component)
│   ├── embedding-pipeline.integration.test.js
│   ├── indexing-workflow.integration.test.js
│   ├── mcp-tools.integration.test.js
│   └── search-flow.integration.test.js
├── e2e/                       # End-to-end tests (full system)
│   ├── cli.e2e.test.js
│   └── server.e2e.test.js
├── fixtures/                  # Test data and fixtures
├── helpers/                   # Test utilities and shared code
├── mocks/                     # Mock implementations
└── setup/                     # Test setup configurations
```

## Running Tests

### All Tests
```bash
pnpm test:all        # Run unit → integration → e2e in sequence
```

### Unit Tests
```bash
pnpm test            # Run unit tests (default)
pnpm test:unit       # Run unit tests explicitly
pnpm test:watch      # Run unit tests in watch mode
pnpm test:coverage   # Run unit tests with coverage report
```

### Integration Tests
```bash
pnpm test:integration
```

### E2E Tests
```bash
pnpm test:e2e
```

### Legacy Tests (deprecated)
```bash
pnpm test:legacy     # Runs all test/*.test.js files
```

## Test Configuration Files

| File | Purpose |
|------|---------|
| `vitest.config.unit.js` | Unit tests: `test/unit/**/*.test.js` |
| `vitest.config.integration.js` | Integration tests: `test/integration/**/*.test.js` |
| `vitest.config.e2e.js` | E2E tests: `test/e2e/**/*.test.js` |
| `vitest.config.js` | Legacy: all `test/*.test.js` files |

## Test Tiers

### Unit Tests (`test/unit/`)
- **Purpose**: Test individual modules in isolation
- **Speed**: Very fast (~3s total)
- **Mocking**: Heavy use of mocks for dependencies
- **Coverage**: High granularity, tests edge cases

Example structure:
```javascript
// test/unit/core/config.test.js
import { describe, it, expect, vi } from 'vitest';
import { loadConfig } from '../../../src/core/config.js';

describe('loadConfig', () => {
  it('should load config from workspace', async () => {
    // Test implementation
  });
});
```

### Integration Tests (`test/integration/`)
- **Purpose**: Test component interactions
- **Speed**: Medium (~1-2s total)
- **Mocking**: Minimal, tests real interactions
- **Coverage**: Tests workflows and data flow

Test files:
- `embedding-pipeline.integration.test.js` - Tests embedding stages working together
- `indexing-workflow.integration.test.js` - Tests file discovery → chunking → embedding → storage
- `search-flow.integration.test.js` - Tests query → BM25/semantic → fusion → ranking
- `mcp-tools.integration.test.js` - Tests tool registration and execution

### E2E Tests (`test/e2e/`)
- **Purpose**: Test complete system behavior
- **Speed**: Slow (~3-5s total)
- **Mocking**: None (or minimal infrastructure mocks)
- **Coverage**: Tests real-world scenarios

Test files:
- `cli.e2e.test.js` - CLI argument parsing and config loading
- `server.e2e.test.js` - MCP server lifecycle and request handling

## Writing Tests

### Unit Test Template
```javascript
import { describe, it, expect, vi, beforeEach } from 'vitest';

describe('ModuleName', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('functionName', () => {
    it('should handle normal input', () => {
      // Arrange
      const input = { ... };
      
      // Act
      const result = functionName(input);
      
      // Assert
      expect(result).toEqual({ ... });
    });

    it('should handle edge case', () => {
      // Test edge cases
    });
  });
});
```

### Integration Test Template
```javascript
import { describe, it, expect, beforeAll, afterAll } from 'vitest';

describe('ComponentA + ComponentB Integration', () => {
  let componentA, componentB;

  beforeAll(async () => {
    // Setup real or minimal mock dependencies
  });

  afterAll(async () => {
    // Cleanup
  });

  it('should process data through both components', async () => {
    const input = { ... };
    const result = await componentA.process(input);
    const output = await componentB.consume(result);
    
    expect(output).toMatchObject({ ... });
  });
});
```

## Test Helpers

### Common Mocks (`test/mocks/`)
Pre-built mock implementations for common dependencies:
- File system operations
- Embedding processors
- Cache implementations

### Fixtures (`test/fixtures/`)
Sample files and data for testing:
- Sample code files (JS, Python, etc.)
- Configuration files
- Expected output data

### Helpers (`test/helpers/`)
Utility functions for tests:
- `createTestConfig()` - Generate test configurations
- `setupTestCache()` - Initialize test cache instances
- `mockEmbedding()` - Create mock embedding vectors

## Coverage

Run coverage report:
```bash
pnpm test:coverage
```

Coverage reports are generated in `coverage/` directory.

### Coverage Thresholds
- Statements: 80%
- Branches: 75%
- Functions: 80%
- Lines: 80%

## CI Integration

For CI environments, tests run with the `CI=true` environment variable:
```bash
CI=true pnpm test:unit
CI=true pnpm test:integration
CI=true pnpm test:e2e
```

Or use the dedicated CI script:
```bash
pnpm test:ci  # Runs unit tests with coverage and JUnit reporter
```

## Migration Notes

The test suite was restructured from a flat structure to a tiered architecture. Legacy tests in `test/*.test.js` are being migrated to the new structure:

| Old Location | New Location |
|--------------|--------------|
| `test/config.test.js` | `test/unit/core/config.test.js` |
| `test/embedding-model.test.js` | `test/unit/embedding/processor.test.js` |
| `test/hybrid-search.test.js` | `test/unit/search/hybrid-search.test.js` |
| etc. | etc. |

The legacy tests can still be run with `pnpm test:legacy` until migration is complete.

## Troubleshooting

### Tests Hang on Windows
If tests hang, ensure you're running with CI mode:
```bash
$env:CI="true"; pnpm test
```

### Module Resolution Errors
Ensure you're importing from the correct path and the module exports match.

### Mock Not Working
Clear mocks between tests:
```javascript
beforeEach(() => {
  vi.clearAllMocks();
});
```
