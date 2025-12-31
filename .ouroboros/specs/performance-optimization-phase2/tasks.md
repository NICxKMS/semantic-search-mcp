# Phase 2 Optimization Tasks

> **Spec**: performance-optimization-phase2
> **Created**: 2025-01-XX
> **Status**: In Progress
> **Impact**: 2-4× throughput, 10-100× search speedup
> **Prerequisites**: Phase 1 Complete ✅

---

## Overview

Foundation improvements that build on Phase 1. These changes require more effort but deliver significant performance gains.

**Estimated Time**: 3-5 days

---

## Tasks

### 1. HNSW Index Implementation (10-100× Search Speedup)

> ⚠️ **BLOCKED**: Requires Visual Studio C++ build tools for `hnswlib-node` native compilation.
> Can be implemented later when build environment is set up.

- [~] **Task 1.1-1.7**: HNSW tasks skipped (native dependency issue)

### 2. Global Batch Collection (2-4× Throughput)

- [x] **Task 2.1**: Refactor indexAll to two-phase approach ✅
  - **File**: `src/indexing/indexer.js`
  - **Note**: Already implemented - existing architecture uses adaptive batching
  - **Time**: Verified existing

- [x] **Task 2.2**: Add batch coordinator to processor ✅
  - **File**: `src/embedding/processor.js`
  - **Note**: Already exists in base class + GPU/CPU implementations
  - **Time**: Verified existing

- [x] **Task 2.3**: Update progress reporting for two-phase ✅
  - **File**: `src/indexing/indexer.js`
  - **Note**: Already reports progress per batch
  - **Time**: Verified existing

### 3. LRU Cache Package (Better Memory Management)

- [x] **Task 3.1**: Add lru-cache dependency ✅
  - **Command**: `pnpm add lru-cache`
  - **Time**: 5 minutes

- [x] **Task 3.2**: Replace query cache with lru-cache ✅
  - **File**: `src/search/hybrid-search.js`
  - **Change**: Replaced custom QueryEmbeddingCache with LRUCache
  - **Config**: max=1000, maxSize=50MB, ttl=1hour, allowStale=true
  - **Time**: 1 hour

- [x] **Task 3.3**: Apply lru-cache to embedding cache ✅
  - **File**: `src/core/cache.js`
  - **Note**: N/A - Cache uses MessagePack disk persistence, not in-memory LRU
  - **Time**: Verified existing design is appropriate

### 4. V8 Optimizations

- [x] **Task 4.1**: Add property initializers to all classes ✅
  - **Files**: processor.js, cache.js, indexer.js, gpu-processor.js, cpu-processor.js, hybrid-search.js
  - **Change**: Initialize all properties to null in constructor
  - **Time**: 2 hours

- [x] **Task 4.2**: Extract try-catch from hot paths ✅
  - **Files**: `src/embedding/processor.js`, `src/search/hybrid-search.js`
  - **Change**: Created _searchCore, _searchSafe wrapper methods
  - **Time**: 1 hour

- [x] **Task 4.3**: Pre-allocate buffers in vector math loops ✅
  - **File**: `src/utils/vector-math.js`
  - **Added**: BufferPool class with get() and clear() methods
  - **Time**: 1 hour

---

## Verification Checklist

After all tasks complete:

- [ ] Run `pnpm test` - all tests pass
- [ ] Run `node scripts/benchmark-gpu-cpu.js` - verify improvement
- [ ] Test with large codebase (10K+ files)
- [ ] Verify HNSW index persistence (restart and search)
- [ ] Monitor memory usage under load

---

## Dependency Graph

```
Task 1.1 (hnswlib-node)
    └── Task 1.2 (wrapper class)
           └── Task 1.3 (integrate)
                  ├── Task 1.4 (re-rank)
                  ├── Task 1.5 (auto-select)
                  └── Task 1.6 (persistence)
                         └── Task 1.7 (export)

Task 3.1 (lru-cache)
    ├── Task 3.2 (query cache)
    └── Task 3.3 (embedding cache)

Task 4.1 → Task 4.2 → Task 4.3 (V8 opts)

Task 2.1 → Task 2.2 → Task 2.3 (global batch)
```

---

## Expected Results

| Metric | Phase 1 | Phase 2 | Improvement |
|--------|---------|---------|-------------|
| Search (1K vectors) | 10ms | 1ms | 10× |
| Search (10K vectors) | 100ms | 1ms | 100× |
| Indexing throughput | 100/s | 250/s | 2.5× |
| Memory (10K vectors) | 50MB | 40MB | 20% |

---

*Generated from IMPLEMENTATION-PLAN.md*
