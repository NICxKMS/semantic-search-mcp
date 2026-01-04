# Smart Coding MCP

[![npm version](https://img.shields.io/npm/v/smart-semantic-search-mcp.svg)](https://www.npmjs.com/package/smart-semantic-search-mcp)
[![npm downloads](https://img.shields.io/npm/dm/smart-semantic-search-mcp.svg)](https://www.npmjs.com/package/smart-semantic-search-mcp)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](https://opensource.org/licenses/MIT)
[![Node.js](https://img.shields.io/badge/Node.js-%3E%3D18-green.svg)](https://nodejs.org/)

An extensible Model Context Protocol (MCP) server that provides intelligent semantic code search for AI assistants. Built with local AI models (RAG), inspired by Cursor's semantic search research.

## What This Does

AI coding assistants work better when they can find relevant code quickly. Traditional keyword search falls short - if you ask "where do we handle authentication?" but your code uses "login" and "session", keyword search misses it.

This MCP server solves that by indexing your codebase with AI embeddings. Your AI assistant can search by meaning instead of exact keywords, finding relevant code even when the terminology differs.

![Example](example.png)

## ✨ v2.0.0 Highlights

> **Major performance release** - Faster, more reliable, and crash-safe.

- **GPU FP16 Inference** - 30-50% faster embedding on Windows DirectML
- **WAL Crash Recovery** - Write-ahead logging ensures no data loss on unexpected shutdown
- **SIMD Acceleration** - 2.2× faster vector similarity calculations
- **Native File Watching** - @parcel/watcher for reliable Windows support

## Why Use This

**Better Code Understanding**

- Search finds code by concept, not just matching words
- Works with typos and variations in terminology
- Natural language queries like "where do we validate user input?"

**Performance**

- **FP16 GPU inference** on Windows (DirectML) - 30-50% faster than FP32
- **WAL persistence** - 10× faster cache saves with crash recovery
- **SIMD vector operations** - 2.2× faster similarity calculations (4.3M ops/s)
- **@parcel/watcher** for reliable file watching with native Windows support
- Pre-indexed embeddings are faster than scanning files at runtime
- Smart mtime-based change detection skips unchanged files
- Hybrid BM25 + semantic search for best accuracy
- Incremental updates - only re-processes changed files

**Privacy**

- Everything runs locally on your machine
- Your code never leaves your system
- No API calls to external services

## Installation

Install globally via npm:

```bash
npm install -g smart-semantic-search-mcp
```

To update to the latest version:

```bash
npm update -g smart-semantic-search-mcp
```

## Configuration

Add to your MCP configuration file. The location depends on your IDE and OS:

| IDE                  | OS      | Config Path                                                       |
| -------------------- | ------- | ----------------------------------------------------------------- |
| **Claude Desktop**   | macOS   | `~/Library/Application Support/Claude/claude_desktop_config.json` |
| **Claude Desktop**   | Windows | `%APPDATA%\Claude\claude_desktop_config.json`                     |
| **Cascade (Cursor)** | All     | Configured via UI Settings > Features > MCP                       |
| **Antigravity**      | macOS   | `~/.gemini/antigravity/mcp_config.json`                           |
| **Antigravity**      | Windows | `%USERPROFILE%\.gemini\antigravity\mcp_config.json`               |

Add the server configuration to the `mcpServers` object in your config file:

### Option 1: Specific Project (Recommended)

```json
{
  "mcpServers": {
    "smart-semantic-search-mcp": {
      "command": "smart-semantic-search-mcp",
      "args": ["--workspace", "/absolute/path/to/your/project"]
    }
  }
}
```

### Option 2: Multi-Project Support

```json
{
  "mcpServers": {
    "smart-semantic-search-mcp-project-a": {
      "command": "smart-semantic-search-mcp",
      "args": ["--workspace", "/path/to/project-a"]
    },
    "smart-semantic-search-mcp-project-b": {
      "command": "smart-semantic-search-mcp",
      "args": ["--workspace", "/path/to/project-b"]
    }
  }
}
```

## Environment Variables

Override configuration settings via environment variables in your MCP config:

| Variable                         | Type    | Default                   | Description                           |
| -------------------------------- | ------- | ------------------------- | ------------------------------------- |
| `SMART_CODING_VERBOSE`           | boolean | `false`                   | Enable detailed logging               |
| `SMART_CODING_BATCH_SIZE`        | number  | `100`                     | Files to process in parallel          |
| `SMART_CODING_MAX_FILE_SIZE`     | number  | `1048576`                 | Max file size in bytes (1MB)          |
| `SMART_CODING_CHUNK_SIZE`        | number  | `25`                      | Lines of code per chunk               |
| `SMART_CODING_MAX_RESULTS`       | number  | `5`                       | Max search results                    |
| `SMART_CODING_SMART_INDEXING`    | boolean | `true`                    | Enable smart project detection        |
| `SMART_CODING_WATCH_FILES`       | boolean | `false`                   | Enable file watching for auto-reindex |
| `SMART_CODING_SEMANTIC_WEIGHT`   | number  | `0.7`                     | Weight for semantic similarity (0-1)  |
| `SMART_CODING_EXACT_MATCH_BOOST` | number  | `1.5`                     | Boost for exact text matches          |
| `SMART_CODING_EMBEDDING_MODEL`   | string  | `Xenova/all-MiniLM-L6-v2` | AI embedding model to use             |
| `SMART_CODING_WORKER_THREADS`    | string  | `auto`                    | Worker threads (`auto` or 1-32)       |

**Example with environment variables:**

```json
{
  "mcpServers": {
    "smart-semantic-search-mcp": {
      "command": "smart-semantic-search-mcp",
      "args": ["--workspace", "/path/to/project"],
      "env": {
        "SMART_CODING_VERBOSE": "true",
        "SMART_CODING_BATCH_SIZE": "200",
        "SMART_CODING_MAX_FILE_SIZE": "2097152"
      }
    }
  }
}
```

**Note**: The server starts instantly and indexes in the background, so your IDE won't be blocked waiting for indexing to complete.

## Available Tools

**semantic_search** - Find code by meaning

```
Query: "Where do we validate user input?"
Returns: Relevant validation code with file paths and line numbers
```

**index_codebase** - Manually trigger reindexing

```
Use after major refactoring or branch switches
```

**clear_cache** - Reset the embeddings cache

```
Useful when cache becomes corrupted or outdated
```

**search_stats** - View codebase diagnostics

```
Returns: Chunk counts, file distribution, memory usage, configuration
```

## How It Works

The server indexes your code in four steps:

1. **Discovery**: Scans your project for source files
2. **Chunking**: Breaks code into meaningful pieces (respecting function boundaries)
3. **Embedding**: Converts each chunk to a vector using a local AI model
4. **Storage**: Saves embeddings to `.workspace-semantic-index-cache/` for fast startup

When you search, your query is converted to the same vector format and compared against all code chunks using cosine similarity. The most relevant matches are returned.

![How It Works](how-its-works.png)

## Examples

**Natural language search:**

Query: "How do we handle cache persistence?"

Result:

```javascript
// lib/cache.js (Relevance: 38.2%)
async save() {
  await fs.writeFile(cacheFile, JSON.stringify(this.vectorStore));
  await fs.writeFile(hashFile, JSON.stringify(this.fileHashes));
}
```

**Typo tolerance:**

Query: "embeding modle initializashun"

Still finds embedding model initialization code despite multiple typos.

**Conceptual search:**

Query: "error handling and exceptions"

Finds all try/catch blocks and error handling patterns.

## Privacy

- AI model runs entirely on your machine
- No network requests to external services
- No telemetry or analytics
- Cache stored locally in `.workspace-semantic-index-cache/`

## Security Features

This MCP server includes comprehensive security measures:

- **Rate Limiting**: Configurable request limits (100/min search, 20/min index)
- **Path Traversal Protection**: All file paths validated before cache operations
- **Input Validation**: Query length limits, symbol extraction bounds
- **WASM Integrity**: Downloaded grammar files validated via magic bytes
- **Log Sanitization**: Control characters stripped from log output
- **Memory Limits**: Vector store capped at 100K vectors with FIFO eviction
- **Circuit Breaker**: Automatic GPU→CPU fallback on repeated failures

### Configuration

Key environment variables for security and performance tuning:

| Variable | Description |
|----------|-------------|
| `SMART_CODING_VERBOSE` | Enable detailed logging (exposes more info, disable in production) |
| `SMART_CODING_WORKER_THREADS` | Control parallelism (`auto` or 1-32) |
| `SMART_CODING_MAX_FILE_SIZE` | Maximum file size to index (default: 1MB) |
| `SMART_CODING_BATCH_SIZE` | Files processed per batch (default: 100) |

## Technical Details

**Embedding Model**: all-MiniLM-L6-v2 via transformers.js

- Fast inference (CPU and GPU supported)
- **FP16 dtype** for DirectML - half-precision for faster GPU inference
- GPU acceleration via DirectML on Windows
- Small model size (~100MB)
- Good accuracy for code search

**Hybrid Search**: Combines multiple search strategies

- Semantic search (cosine similarity with SIMD acceleration)
- BM25 keyword search with **incremental updates** (O(1) add/remove)
- **Map-based O(n) rank lookup** (was O(n²))
- Reciprocal Rank Fusion (RRF) to combine results
- Query preprocessing (camelCase splitting, abbreviation expansion)

**Cache & Storage**:

- **WAL-based cache format** with CRC32 validation for crash recovery
- Float32Array vectors (50% memory savings)
- Hybrid mtime+size hash (10× faster change detection)
- Atomic writes prevent corruption on unexpected shutdown

**File Watching**:

- **@parcel/watcher** instead of chokidar for native performance
- Reliable Windows support with proper event handling
- Automatic incremental reindexing on file changes

**Optimizations**:

- SIMD-accelerated vector operations (4.3M ops/s)
- Lazy BM25 index building
- O(1) file chunk removal via file index Map

### Performance Metrics

| Metric | Performance |
|--------|-------------|
| GPU Inference | FP16, 30-50% faster than FP32 |
| Cache Save | ~50ms (WAL) vs ~500ms (JSON) |
| Vector Ops | 4.3M ops/s (SIMD) |
| Embedding Speed | ~65 chunks/s |
| Change Detection | 10× faster (mtime+size hash) |

## Research Background

This project builds on research from Cursor showing that semantic search improves AI coding agent performance by 12.5% on average across question-answering tasks. The key insight is that AI assistants benefit more from relevant context than from large amounts of context.

See: https://cursor.com/blog/semsearch

## License

MIT License

Copyright (c) 2025 Omar Haris

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
