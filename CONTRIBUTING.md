# Contributing to Smart Coding MCP

Thank you for your interest in contributing! This document provides guidelines for contributing to the project.

## Getting Started

### Prerequisites

- Node.js 18 or higher
- npm or yarn
- Git

### Setup Development Environment

```bash
# Fork and clone the repository
git clone https://github.com/omar-haris/smart-semantic-search-mcp.git
cd smart-semantic-search-mcp

# Install dependencies
npm install

# Run in development mode
npm run dev
```

## Project Structure

See [ARCHITECTURE.md](./ARCHITECTURE.md) for detailed information about the modular architecture.

Key directories:

- `src/` - Source code (domain-driven architecture)
  - `core/` - Infrastructure (Config, Cache, WAL, ServiceFactory, RateLimiter)
  - `embedding/` - Embedding generation (ONNX, GPU/CPU processors)
  - `indexing/` - File discovery, change detection, worker management
  - `search/` - Search logic (HybridSearch, SemanticSearcher, ResultFuser, BM25)
  - `text/` - Text processing (Tree-sitter, AST chunking)
  - `tools/` - MCP tool definitions and registry
  - `types/` - Value objects (SearchContext, FileWithHash, FileHash)
  - `utils/` - Shared utilities (Logger, Paths)
- `scripts/` - Utility and benchmark scripts
- `test/` - Test files (one per module)

## Development Guidelines

### Code Style

- Use ES6+ JavaScript features
- Follow existing code patterns
- Use meaningful variable and function names
- Add comments for complex logic
- No emojis in code or documentation

### File Organization

```javascript
// Standard file structure for modules:

// 1. JSDoc module documentation
/**
 * Module description
 * @module module-name
 */

// 2. Imports
import { dependency } from "package";
import { MESSAGES } from '../core/messages.js';  // Use centralized messages

// 3. Class definition with JSDoc
/**
 * Class description
 * @example
 * const instance = new FeatureName(deps);
 */
export class FeatureName {
  constructor(processor, cache, config) {
    // Dependencies injected via ServiceFactory
  }

  async method() {
    // Implementation
  }
}
```

### Dependency Injection Pattern

New code should receive dependencies via constructor injection:

```javascript
// Good: Dependencies injected
export class MyService {
  constructor(cache, config) {
    this.cache = cache;
    this.config = config;
  }
}

// Register in ServiceFactory (src/core/service-factory.js)
const myService = new MyService(cache, config);
```

### Error Handling

```javascript
// Always handle errors gracefully
try {
  // operation
} catch (error) {
  console.error("[Module] Error description:", error.message);
  // Continue execution or return default value
}
```

### Logging

Use `console.error()` for all logs (MCP protocol requirement):

```javascript
console.error("[FeatureName] Informational message");
console.error("[FeatureName] Warning:", details);
console.error("[FeatureName] Error:", error.message);
```

## Adding New Features

### Step-by-Step Guide

1. **Create Feature File**

Create `features/your-feature.js`:

```javascript
export class YourFeature {
  constructor(embedder, cache, config) {
    this.embedder = embedder;
    this.cache = cache;
    this.config = config;
  }

  async execute(params) {
    // Implementation
    return { result: "data" };
  }
}

export function getToolDefinition(config) {
  return {
    name: "your_tool",
    description: "Clear description of what the tool does",
    inputSchema: {
      type: "object",
      properties: {
        param: {
          type: "string",
          description: "Parameter description",
        },
      },
      required: ["param"],
    },
  };
}

export async function handleToolCall(request, instance) {
  const params = request.params.arguments;
  const result = await instance.execute(params);

  return {
    content: [
      {
        type: "text",
        text: JSON.stringify(result, null, 2),
      },
    ],
  };
}
```

2. **Register Feature**

Update `index.js`:

```javascript
import * as YourFeature from "./features/your-feature.js";

// In initialize():
const yourFeature = new YourFeature.YourFeature(embedder, cache, config);

// Add to features array:
features.push({
  module: YourFeature,
  instance: yourFeature,
  handler: YourFeature.handleToolCall,
});
```

3. **Test Your Feature**

- Test with sample codebase
- Verify MCP tool contract
- Check error handling
- Validate output format

4. **Document Your Feature**

- Add to README.md features section
- Create examples in EXAMPLES.md
- Update ARCHITECTURE.md if needed

## Code Patterns

### ServiceFactory (Dependency Injection)

All services are created via `ServiceFactory` in `src/core/service-factory.js`:

```javascript
const factory = new ServiceFactory({ workspaceDir });
const services = await factory.createAll();
// Returns: { processor, cache, indexer, hybridSearch, symbolSearch, ... }
```

When adding new services, register them in `ServiceFactory.createAll()`.

### ToolRegistry (Declarative Tools)

MCP tools are registered via `src/tools/registry.js`:

```javascript
import { registerTools } from './tools/registry.js';
registerTools(server, services);
```

Tools receive dependencies via the `deps` object, not global state.

### Centralized Messages

Use `src/core/messages.js` for error and log messages:

```javascript
import { MESSAGES } from '../core/messages.js';

// Use predefined messages
throw new AppError(MESSAGES.ERRORS.INVALID_QUERY, ErrorCodes.INVALID_INPUT);
serverLog.info(MESSAGES.LOGS.INDEXING_COMPLETE(fileCount));
```

Add new messages to `messages.js` rather than hardcoding strings.

### Value Objects (src/types/)

Use value objects for data with identity or validation:

```javascript
import { SearchContext } from '../types/search-context.js';
import { FileWithHash } from '../types/file-with-hash.js';
```

## Pull Request Process

1. **Fork the repository**

2. **Create a feature branch**

```bash
git checkout -b feature/your-feature-name
```

3. **Make your changes**

- Follow code style guidelines
- Add appropriate comments
- Test thoroughly

4. **Commit your changes**

```bash
git add .
git commit -m "Add feature: description"
```

Follow commit message conventions:

- `Add feature: description` - New features
- `Fix: description` - Bug fixes
- `Update: description` - Updates to existing code
- `Docs: description` - Documentation changes

5. **Push to your fork**

```bash
git push origin feature/your-feature-name
```

6. **Create Pull Request**

- Provide clear description of changes
- Reference any related issues
- Include examples of usage
- Explain testing performed

## Testing

### Manual Testing

```bash
# Test with a sample project
cd /path/to/test/project
node /path/to/smart-semantic-search-mcp/index.js

# In another terminal, send MCP requests
```

### Testing MCP Tools

Create a test script:

```javascript
// test-tool.js
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
// ... setup and test your tool
```

## Configuration Changes

If adding new configuration options:

1. Update `lib/config.js` with new default values
2. Document in README.md
3. Add examples to EXAMPLES.md
4. Consider backward compatibility

## Documentation

All documentation should:

- Be clear and concise
- Include code examples
- Avoid emojis
- Use proper markdown formatting
- Be kept up-to-date with code changes

## Code Review Checklist

Before submitting a PR, verify:

- [ ] Code follows project style guidelines
- [ ] No console.log (use console.error for MCP)
- [ ] Error handling is implemented
- [ ] Configuration changes are documented
- [ ] README.md is updated if needed
- [ ] No breaking changes without discussion
- [ ] Comments explain complex logic
- [ ] No emojis in code or documentation

## Feature Ideas

Looking for ideas? Consider implementing:

- Cross-encoder re-ranking for high-precision queries
- Tree-sitter AST-aware chunking
- Code complexity analysis
- Pattern detection and anti-pattern identification
- Documentation generation
- Refactoring suggestions
- Test coverage analysis
- Dependency graph visualization
- Multi-language translation support

## Performance Guidelines

When contributing, consider these performance best practices:

- **Use Float32Array** for vectors instead of regular arrays (50% memory savings)
- **Avoid JSON pretty-print** in production code (2x slower)
- **Use Map for lookups** instead of array filtering (O(1) vs O(n))
- **Lazy initialization** for expensive resources (like BM25 index)
- **Batch operations** to minimize async overhead
- **Preserve 100% accuracy** - avoid approximate algorithms unless explicitly requested

## Questions and Support

- **Issues**: Use GitHub Issues for bugs and feature requests
- **Discussions**: Use GitHub Discussions for questions
- **Email**: Contact Omar Haris via LinkedIn

## License

By contributing, you agree that your contributions will be licensed under the MIT License.

---

Thank you for contributing to Smart Coding MCP!
