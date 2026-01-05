# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased] - Code Quality Improvements

### ⚠️ BREAKING CHANGES

None. All changes are internal refactors with full backward compatibility.

### Added

#### New Type System (`src/types/`)
- **SearchContext** class - Encapsulates search parameters (query, limit, options, filters)
- **FileHash** value object - Immutable hash with validation and equality semantics
- **FileWithHash** value object - Combines file path with computed hash

#### New Core Infrastructure
- **Service Factory** (`core/service-factory.js`) - Dependency injection container for cleaner instantiation
- **Rate Limiter** (`core/rate-limiter.js`) - Token bucket algorithm for request throttling
- **Shutdown Handler** (`core/shutdown.js`) - Graceful shutdown coordination
- **Messages Constants** (`core/messages.js`) - Centralized user-facing strings (65 constants)

#### New Tool System
- **Tool Registry** (`tools/registry.js`) - Declarative tool registration with schema validation

#### New Search Components
- **SemanticSearcher** (`search/semantic-searcher.js`) - Extracted pure semantic search logic
- **ResultFuser** (`search/result-fuser.js`) - RRF fusion algorithm extracted from HybridSearch

### Changed

#### Architecture Improvements (Phase 1)

| Refactor | Before | After | Reduction |
|----------|--------|-------|-----------|
| **QI-001**: Split index.js | 553 lines | 17 lines | **-97%** |
| **QI-002**: Split HybridSearch | 710 lines | 421 lines | **-41%** |
| **QI-003**: Tool Registry | Inline registration | Declarative | Cleaner |
| **QI-004**: Service Factory | Manual instantiation | DI container | Decoupled |
| **QI-005**: WAL Handlers | Switch statement | Handler map | Extensible |
| **QI-006**: Feature Envy | Hash logic in Indexer | In FileChangeDetector | Cohesive |

- **Entry Point Split**: `index.js` now re-exports from `cli.js` (79 lines) and `server.js` (197 lines)
- **HybridSearch Decomposition**: Search logic extracted to `SemanticSearcher`, fusion to `ResultFuser`
- **WAL Handler Pattern**: Refactored `wal-manager.js` to use `WAL_HANDLERS` map instead of switch

#### Code Quality Improvements (Phase 2)

- **QI-007**: Extracted data clumps into `SearchContext` class with builder pattern
- **QI-008**: Added proper error logging to previously silent catch blocks in:
  - `gpu-processor.js` - GPU initialization failures now logged
  - `cache-serializer.js` - Deserialization errors now logged
- **QI-009**: Added `AbortController` support for cancellable operations:
  - `file-watcher.js` - Watcher can be aborted
  - `indexer.js` - Added `abort()` method for cancelling indexing
- **QI-010**: Created immutable value objects for file operations

#### Polish (Phase 3)

- **QI-011**: Renamed `_rebuildLock` → `_indexingMutex` (clearer semantics)
- **QI-012**: Extracted 65 hardcoded strings to `src/core/messages.js`
- **QI-013**: Removed dead code - unused `getServerState()` function

### Documentation

- **QI-014**: Added JSDoc documentation to all 14 new files
- Full type annotations for TypeScript compatibility
- Usage examples in complex modules

### Removed

- Unused `getServerState()` function from server code
- Redundant hash manipulation code from Indexer (moved to FileChangeDetector)

### Code Metrics

| Metric | Value |
|--------|-------|
| New files created | **14 files** |
| Total line reduction | **~800 lines** |
| Tests passing | **659 tests** |
| Regressions | **0** |

### New Files Summary

```
src/
├── cli.js                      (79 lines)  - CLI entry point
├── server.js                   (197 lines) - MCP server
├── core/
│   ├── rate-limiter.js         (104 lines) - Token bucket limiter
│   ├── shutdown.js             (86 lines)  - Graceful shutdown
│   ├── service-factory.js      (168 lines) - DI container
│   └── messages.js             (65 lines)  - String constants
├── tools/
│   └── registry.js             (253 lines) - Tool registration
├── search/
│   ├── semantic-searcher.js    (98 lines)  - Semantic search
│   └── result-fuser.js         (195 lines) - RRF fusion
└── types/
    ├── index.js                (3 lines)   - Type exports
    ├── search-context.js       (45 lines)  - Search params
    ├── file-with-hash.js       (38 lines)  - File+hash tuple
    └── file-hash.js            (69 lines)  - Hash value object
```

---

## [2.1.0] - 2026-01-04

### Added
- Rate limiting for search and index operations
- Path traversal protection in cache serializer
- WASM magic byte validation for grammar downloads
- Log sanitization to prevent log injection
- Circuit breaker pattern for GPU fallback
- VectorStore memory limits (100K vectors max)
- Error handling system with AppError and ErrorCodes
- DeviceType enum for embedding processor
- Initialization guards for embedding operations
- CI/CD pipeline with GitHub Actions
- Test coverage reporting

### Changed
- Refactored HybridSearch into smaller methods
- Improved config validation with JSON schema
- Worker pool now persists between index operations

### Fixed
- TOCTOU race condition in file change detection
- Query cache memory limit (was hardcoded 19MB, now 5MB)
- Symbol extraction iteration limits

### Security
- CVE: Path traversal (CWE-22) - FIXED
- CVE: TOCTOU race (CWE-367) - FIXED
- CVE: Log injection (CWE-117) - FIXED
- CVE: Resource exhaustion (CWE-400) - FIXED

---

## [2.0.0] - 2026-01-01

### ⚠️ BREAKING CHANGES

- **Cache Format**: New WAL-based persistence format. Existing `.cache` files will be automatically migrated on first load.
- **File Watcher**: Replaced `chokidar` with `@parcel/watcher`. May require different ignore patterns in some edge cases.

### Added

#### GPU Optimizations
- **FP16 inference** for DirectML backend (30-50% faster GPU inference)
- **GPU warmup** on startup for fast first-query response
- **Batch size alignment** to 32 for optimal GPU utilization
- **Concurrent batch processing** (3 parallel batches)
- **Session options** for ONNX graph optimization

#### Caching & Memory
- **LRU cache** with configurable max size
- **Buffer pool** for embedding array reuse
- **V8 optimizations** with monomorphic function patterns
- Improved memory management and reduced GC pressure

#### Persistence & Reliability
- **Write-Ahead Log (WAL)** for crash recovery
- **msgpack serialization** with CRC32 validation
- **Auto-compaction** at 1000 entries or 10MB threshold
- Atomic save operations prevent data corruption

#### Search Algorithms
- **Incremental BM25** with `addDocument()`/`removeDocument()` (O(1) updates)
- **Symbol pre-extraction** for faster pattern matching
- **Matryoshka dimension truncation** support for flexible embedding sizes
- O(n) rank lookup using Map (replaced O(n²) indexOf)

#### SIMD Vector Operations
- **SimSIMD integration** for 2.2× faster vector math
- Automatic fallback to JavaScript implementation
- Support for cosine similarity, dot product, and L2 distance

#### Documentation
- [MODEL-COMPARISON.md](docs/MODEL-COMPARISON.md) - Embedding model benchmarks
- [CACHE-FORMAT.md](docs/CACHE-FORMAT.md) - Cache internals documentation

### Changed

- **File watcher**: Switched from `chokidar` to `@parcel/watcher` for native C++ performance
- **Pattern matching**: Now uses `ignore` package for proper gitignore semantics
- **Config handling**: Frozen configs are now safely cloned before mutation
- Improved error messages throughout the codebase

### Fixed

- **WAL compaction spam**: Added `isCompacting` flag to prevent recursive compaction
- **Frozen config mutation**: Config objects are now spread-copied before modification
- **File watcher on Windows**: Replaced chokidar with @parcel/watcher for reliable Windows support
- **Shutdown handler**: Removed duplicate/conflicting shutdown code
- Various edge cases in cache serialization

### Performance

| Metric | Before | After | Improvement |
|--------|--------|-------|-------------|
| GPU Inference | fp32 | fp16 | **30-50% faster** |
| Cache Save | 500ms (full) | 50ms (WAL) | **10× faster** |
| Vector Operations | 1.9M ops/s | 4.3M ops/s | **2.2× faster** |
| Search Ranking | O(n²) | O(n) | **Significant** |
| BM25 Updates | Full rebuild | O(1) | **Significant** |
| Embedding Speed | ~54 chunks/s | ~65 chunks/s | **+20%** |

### Dependencies

#### Added
- `@parcel/watcher` - Native C++ file watching (cross-platform)
- `@aspect-build/simd` - SIMD vector operations with JS fallback
- `ignore` - Gitignore-style pattern matching

#### Removed
- `chokidar` - Replaced by @parcel/watcher

### Testing

- **116 tests passing** across 7 test files
- New `file-watcher.test.js` with 20 comprehensive tests
- Full coverage of WAL, SIMD, and search optimizations

---

## [1.6.3] and earlier

Prior versions were not documented in changelog format. See git history for details.
