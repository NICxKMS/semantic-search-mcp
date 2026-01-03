# System Architecture

The Semantic Search MCP Server is organized into a domain-driven architecture under `src/`.

## Directory Structure

```
src/
├── core/           # Core infrastructure (Config, Cache, WAL, VectorStore)
├── embedding/      # Embedding generation (ONNX, GPU/CPU abstraction)
├── indexing/       # File discovery, change detection, and worker management
├── project/        # Project detection and ignore pattern logic
├── search/         # Search logic (Hybrid, Semantic, RRF, Symbols)
├── text/           # Text processing (Tree-sitter, Chunking)
├── tools/          # MCP Tool definitions
├── utils/          # Shared utilities (Logger, Paths)
└── index.js        # Entry point
```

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
