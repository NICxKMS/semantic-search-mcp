# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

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
