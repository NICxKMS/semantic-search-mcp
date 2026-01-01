# Project Structure

This document outlines the modular architecture of Smart Coding MCP.

## Directory Structure

```
smart-semantic-search-mcp/
├── index.js                    # Main entry point, MCP server setup
├── package.json                # Package configuration
├── config.json                 # User configuration
├── LICENSE                     # MIT License
├── README.md                   # Project documentation
├── EXAMPLES.md                 # Usage examples
├── .gitignore                  # Git ignore rules
│
├── lib/                        # Core libraries
│   ├── config.js              # Configuration loader
│   ├── cache.js               # Embeddings cache with file indexing
│   ├── utils.js               # Shared utilities (chunking, similarity)
│   ├── bm25.js                # BM25 keyword search + RRF fusion
│   ├── query-preprocessor.js  # Query preprocessing (camelCase, abbreviations)
│   ├── gpu-detector.js        # DirectML GPU detection
│   ├── tokenizer.js           # Token estimation for chunking
│   └── embedding-worker.js    # Worker thread for parallel embedding
│
├── features/                   # Pluggable features
│   ├── hybrid-search.js       # Semantic + BM25 hybrid search
│   ├── index-codebase.js      # Code indexing with worker threads
│   └── clear-cache.js         # Cache management feature
│
└── scripts/                    # Utility scripts
    └── clear-cache.js         # Cache management utility
```

## Module Responsibilities

### index.js

- MCP server initialization
- Feature registry and orchestration
- Tool request routing
- Global state management (embedder, cache)

### lib/config.js

- Loads and validates configuration from config.json
- Provides default configuration values
- Resolves file paths

### lib/cache.js

- **EmbeddingsCache** class
- Manages persistence of embedding vectors (Float32Array)
- File hash tracking with hybrid mtime+content hash
- File index Map for O(1) chunk removal
- Load/save operations for disk cache

### lib/utils.js

- **cosineSimilarity()** - Vector similarity calculation
- **hashContent()** - sha256 hashing for change detection
- **smartChunk()** - Language-aware code chunking

### lib/bm25.js

- **BM25** class - Keyword search with term frequency scoring
- **tokenize()** - Code-aware tokenization (camelCase, snake_case)
- **reciprocalRankFusion()** - Combine multiple search rankings

### lib/query-preprocessor.js

- **preprocessQuery()** - Main preprocessing function
- **splitCodeIdentifiers()** - camelCase/snake_case splitting
- **expandAbbreviations()** - Common code abbreviation expansion
- E5/BGE model prefix support

### lib/gpu-detector.js

- GPU detection for DirectML (Windows)
- Worker thread compatibility checks

### features/hybrid-search.js

- **HybridSearch** class
- Combines semantic search with BM25 keyword search
- Reciprocal Rank Fusion (RRF) for result combination
- Query preprocessing integration
- Symbol name matching boost
- MCP tool: `a_semantic_search`

### features/index-codebase.js

- **CodebaseIndexer** class
- File discovery via fdir (fast directory traversal)
- Two-phase hash (mtime+size, then content)
- Worker thread pool for parallel embedding
- GPU and ONNX threading support
- File watcher for real-time updates
- MCP tool: `index_codebase`

## Adding New Features

To extend with a new feature:

### 1. Create Feature Module

Create `features/my-feature.js`:

```javascript
export class MyFeature {
  constructor(embedder, cache, config) {
    this.embedder = embedder;
    this.cache = cache;
    this.config = config;
  }

  async execute(params) {
    // Implementation
    return {
      /* results */
    };
  }
}

export function getToolDefinition(config) {
  return {
    name: "my_tool",
    description: "What this tool does",
    inputSchema: {
      type: "object",
      properties: {
        param1: { type: "string", description: "..." },
      },
      required: ["param1"],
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

### 2. Register in index.js

```javascript
import * as MyFeature from "./features/my-feature.js";

// In initialize():
const myFeature = new MyFeature.MyFeature(embedder, cache, config);

// Add to features array:
const features = [
  // ... existing features
  {
    module: MyFeature,
    instance: myFeature,
    handler: MyFeature.handleToolCall,
  },
];
```

### 3. Done!

The feature will automatically:

- Be listed in MCP tool discovery
- Handle incoming tool requests
- Have access to embeddings and cache

## Configuration Flow

1. User creates/edits `config.json`
2. `lib/config.js` loads configuration on startup
3. Configuration merged with defaults
4. Passed to all features via constructor

## Data Flow

### Indexing Flow

```
User code files
    ↓
fdir pattern matching (fast discovery)
    ↓
preFilterFiles() - mtime+size hash check (skip unchanged)
    ↓
fs.readFile() - only read changed files
    ↓
smartChunk() - split into semantic chunks
    ↓
embedder (GPU/CPU) - generate Float32Array vectors
    ↓
EmbeddingsCache - store in memory + disk
```

### Search Flow

```
User query
    ↓
preprocessQuery() - camelCase split, abbreviations
    ↓
┌─────────────────────────────────────────┐
│              Parallel Search            │
│  ┌──────────────┬────────────────────┐  │
│  │   Semantic   │       BM25         │  │
│  │   (vectors)  │    (keywords)      │  │
│  └──────────────┴────────────────────┘  │
└─────────────────────────────────────────┘
    ↓
ReciprocalRankFusion() - combine rankings
    ↓
symbol name boost - adjust scores
    ↓
sort and limit - top N results
    ↓
format output - markdown with syntax highlighting
```

## Performance Considerations

### Caching Strategy

- **First Run**: Download model (~90MB), index all files, save cache
- **Subsequent Runs**: Load cache from disk, quick mtime check skips unchanged
- **File Changes**: Incremental updates via file watcher
- **Hash Format**: `mtime:size:content_sha256` for fast change detection

### Memory Usage

Approximate memory usage:

- Base (Node.js + libraries): ~50MB
- Embedding model: ~100MB
- Vector store: ~5KB per chunk (Float32Array = 50% savings)
- BM25 index: ~2KB per chunk (lazy built)
- Example: 1000 files × 20 chunks/file = ~140MB

### Optimization Tips

- GPU mode (DirectML) for faster embedding on Windows
- Reduce `chunkSize` for large codebases
- Disable `watchFiles` if not needed
- Use `excludePatterns` aggressively
- Limit `fileExtensions` to relevant types
- Set `workerThreads: 1` for simpler debugging

## Future Feature Ideas

Potential features to add following this architecture:

1. **Code Complexity Analysis**

   - Cyclomatic complexity scoring
   - Technical debt detection

2. **Pattern Detection**

   - Anti-pattern identification
   - Best practice recommendations

3. **Documentation Generation**

   - Auto-generate function docs
   - README generation from code

4. **Refactoring Suggestions**

   - Code smell detection
   - Automated fix suggestions

5. **Test Coverage Analysis**

   - Identify untested code paths
   - Generate test templates

6. **Dependency Analysis**
   - Import/export graph
   - Dead code detection

Each feature would follow the same pattern:

- Class in `features/` directory
- Access to embedder, cache, config
- MCP tool definition and handler
- Registration in feature array

## Testing Strategy

Recommended testing approach:

1. **Unit Tests**: lib/ modules

   - Test utilities in isolation
   - Mock dependencies

2. **Integration Tests**: features/

   - Test with sample codebases
   - Verify MCP tool contracts

3. **E2E Tests**: Full workflow
   - Index → Search → Results
   - File watching behavior
   - Cache persistence

## Error Handling

Each module follows defensive error handling:

- Config errors → use defaults
- File read errors → log and skip
- Embedding errors → retry or skip chunk
- Cache errors → log but continue
- Unknown tools → return helpful error message

All errors logged to stderr for MCP protocol compatibility.
