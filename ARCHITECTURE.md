# System Architecture

The Semantic Search MCP Server is organized into a domain-driven architecture under `src/`.

## Directory Structure

```
src/
├── index.js             # CLI entry point (minimal bootstrap)
├── cli.js               # CLI argument parsing
├── server.js            # MCP server initialization & lifecycle
├── core/                # Core infrastructure
│   ├── config.js        # Configuration loading
│   ├── cache.js         # Embeddings cache with Float32Array
│   ├── vector-store.js  # In-memory dense vector storage
│   ├── wal-manager.js   # Write-ahead logging for crash recovery
│   ├── service-factory.js # Dependency injection factory
│   ├── rate-limiter.js  # Request rate limiting
│   ├── shutdown.js      # Graceful shutdown coordination
│   ├── messages.js      # Centralized error/log messages
│   └── errors.js        # Error types and codes
├── embedding/           # Embedding generation (ONNX, GPU/CPU)
├── indexing/            # File discovery, change detection, workers
├── project/             # Project detection and ignore patterns
├── search/              # Search logic
│   ├── hybrid-search.js # Orchestrates semantic + BM25 search
│   ├── semantic-searcher.js # Vector similarity search
│   ├── result-fuser.js  # RRF result combination
│   ├── symbol-search.js # Symbol-based search
│   └── bm25.js          # Keyword search
├── text/                # Text processing (Tree-sitter, Chunking)
├── tools/               # MCP Tool definitions
│   └── registry.js      # Declarative tool registration
├── types/               # Value objects and type definitions
│   ├── index.js         # Type exports
│   ├── search-context.js # Search context value object
│   ├── file-with-hash.js # File with hash value object
│   └── file-hash.js     # File hash value object
└── utils/               # Shared utilities (Logger, Paths)
```

## Entry Point Architecture

The server uses a clean three-layer initialization:

1. **`index.js`** (CLI Entry): Minimal bootstrap, delegates to server
2. **`cli.js`** (Argument Parsing): Extracts workspace path from args
3. **`server.js`** (Server Init): Creates MCP server, wires dependencies, starts lifecycle

```
index.js → cli.js → server.js → ServiceFactory → Components
```

### Dependency Injection

**ServiceFactory** (`src/core/service-factory.js`) centralizes object creation:

- Creates and wires all services (processor, cache, indexer, search, etc.)
- Supports configuration overrides for testing
- Eliminates tight coupling between components
- Makes components independently testable

```javascript
const factory = new ServiceFactory({ workspaceDir: '/project' });
const services = await factory.createAll();
// services: { processor, cache, indexer, hybridSearch, symbolSearch, ... }
```

### Tool Registration

**ToolRegistry** (`src/tools/registry.js`) provides declarative tool registration:

- Receives dependencies via injection (not global state)
- Each tool is rate-limited and error-handled
- Clean separation between tool definitions and handlers

## Core Data Flows

### 1. Indexing Pipeline

`CodebaseIndexer` orchestrates the flow:

1.  **FileDiscovery**: Scans directories respecting `.gitignore`.
2.  **FileChangeDetector**: Filters unchanged files using 2-phase hashing (mtime/size check -> content hash).
3.  **Parsing & Chunking**:
    - `TreeSitterPool` manages WASM parsers.
    - `ast-chunker` splits code into semantic blocks (functions, classes).
4.  **Embedding**:
    - `WorkerPool` distributes chunks to worker threads (CPU).
    - `GpuEmbeddingProcessor` batches chunks for DirectML acceleration (GPU).
5.  **Persistence**:
    - `Cache` stores vectors and metadata.
    - `WalManager` ensures data integrity via Write-Ahead Logging.

### 2. Search Pipeline

`HybridSearch` executes queries:

1.  **Intent Detection**: Classifies query (concept vs. concrete pattern).
2.  **Retrieval**:
    - **Semantic**: Cosine similarity search on cached vectors.
    - **Lexical**: BM25 keyword matching (if enabled).
3.  **Ranking**:
    - `Reciprocal Rank Fusion (RRF)` combines semantic and lexical scores.
    - `CrossEncoder` (optional) re-ranks top candidates for precision.

## Key Components

### Persistence Layer (`src/core`)

- **VectorStore**: In-memory dense vector storage.
- **WalManager**: Crash-safe append-only log. Replayed on startup.
- **CacheSerializer**: Handles saving/loading snapshots to `.workspace-semantic-index-cache`.

### Concurrency Model

- **Main Thread**: Orchestration, MCP protocol handling, file watching.
- **Worker Threads**: Heavy lifting (embedding generation on CPU).
- **GPU Mode**: Single-threaded batch processing (due to ONNX runtime constraints).

### Logging & Observability

- **LogManager**: Singleton handling centralized logging.
- **Output**:
  - `stderr`: All logs and progress bars (to keep `stdout` clean for MCP).
  - `stdout`: Strictly reserved for JSON-RPC messages.
