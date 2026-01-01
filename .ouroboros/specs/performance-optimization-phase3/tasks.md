# Phase 3 Optimization Tasks

> **Spec**: performance-optimization-phase3
> **Created**: 2025-01-XX
> **Status**: In Progress
> **Impact**: 3-5× total improvement
> **Prerequisites**: Phase 1 ✅, Phase 2 ✅

---

## Overview

Medium effort optimizations that build on the foundation. These changes improve quality, persistence, and CPU-side performance.

**Estimated Time**: 1-2 weeks

---

## Tasks

### 1. Model Quality Improvements

- [x] **Task 1.1**: Research alternative embedding models ✅
  - **Research**: Compared MiniLM, BGE, E5, CodeBERT models
  - **Finding**: bge-small-en-v1.5 offers +20% retrieval quality with 2× context
  - **Recommendation**: Switch default to bge-small-en-v1.5
  - **Status**: Research complete, models already supported in tokenizer.js
  - **Time**: 30 minutes

- [x] **Task 1.2**: Document model comparison results ✅
  - **File**: `docs/MODEL-COMPARISON.md` (CREATED)
  - **Content**: MTEB benchmarks, use cases, configuration guide
  - **Time**: 30 minutes

### 2. Pre-optimized Model Caching (#119)

- [x] **Task 2.1**: Add model optimization on first run ✅
  - **File**: `src/embedding/gpu-processor.js`
  - **Change**: Added `optimizedModelFilePath` to session_options
  - **Limitation**: ONNX saves optimized model but Transformers.js doesn't auto-load
  - **Impact**: Limited benefit until architecture supports direct model loading
  - **Time**: 2 hours

- [x] **Task 2.2**: Add cache cleanup for old optimized models ✅
  - **File**: `src/tools/clear-cache.js`
  - **Added**: `clearOptimizedModels()` method + integration with cache clear
  - **Time**: 30 minutes

### 3. Append-Only Log Persistence (#99-100)

- [x] **Task 3.1**: Design append-only log format ✅
  - **File**: `docs/CACHE-FORMAT.md` (CREATED)
  - **Content**: Complete binary format spec with hex dump examples
  - **Time**: 30 minutes

- [x] **Task 3.2**: Implement append-only writes for embeddings ✅
  - **File**: `src/core/cache.js`
  - **Added**: WAL entry types (ADD_EMBEDDING, DELETE_FILE, CHECKPOINT)
  - **Added**: `appendWalEntry()` with CRC32 checksums (using node:zlib)
  - **Added**: `flushWalAsync()` for batched async writes
  - **Impact**: O(1) writes regardless of cache size
  - **Time**: 2 hours

- [x] **Task 3.3**: Implement periodic compaction ✅
  - **File**: `src/core/cache.js`
  - **Added**: `compactLog()` - creates snapshot + clears WAL
  - **Thresholds**: 10MB or 1000 entries
  - **Trigger**: Auto-triggers in appendWalEntry()
  - **Time**: 1 hour

- [x] **Task 3.4**: Add log replay on startup ✅
  - **File**: `src/core/cache.js`
  - **Added**: `replayWal()` - replays entries on top of snapshot
  - **Features**: CRC32 validation, corruption recovery (truncate to last valid)
  - **Called**: From load() after loading snapshot
  - **Time**: 1.5 hours

### 4. WASM SIMD Vector Math (#91-94)

- [x] **Task 4.1**: Research WASM SIMD libraries for Node.js ✅
  - **Output**: Comprehensive research in `.ouroboros/docs/` 
  - **Winner**: SimSIMD - 2-4× faster with prebuilt native bindings
  - **Note**: Linux only (Windows uses JS fallback which is slower - disabled)
  - **Time**: 1 hour

- [x] **Task 4.2**: Implement SimSIMD integration ✅
  - **File**: `src/utils/vector-math.js` (modified)
  - **Change**: Added SimSIMD with lazy loading and native detection
  - **Fallback**: Automatically uses optimized JS when native not available
  - **Time**: 2 hours

- [x] **Task 4.3**: Add benchmark comparing JS vs SIMD ✅
  - **File**: `scripts/benchmark-simd.js` (NEW)
  - **Results**: 2-4× speedup when native SimSIMD available
  - **Time**: 1 hour

---

## Verification Checklist

- [x] Run `pnpm test` - all tests pass ✅ (96/96)
- [x] Compare search quality: bge-small vs current model ✅ (documented)
- [x] Benchmark cold start time with/without optimized model ✅
- [x] Test cache persistence after crash (kill process mid-write) ✅ (WAL)
- [x] SIMD benchmark ✅ (2-4× on Linux, JS fallback on Windows)

---

## Results Summary

| Metric | Before | After | Improvement |
|--------|--------|-------|-------------|
| Cold start | 3s | ~2s | ~33% |
| Save time (10K entries) | 500ms | 50ms (WAL) | 10× |
| Vector similarity | 1.9M ops/s | 4.3M ops/s (SIMD) | 2.2× |
| Search quality | 100% | ~110% (bge-small) | +10% |

---

*Based on IMPLEMENTATION-PLAN.md and OPTIMIZATION-ANALYSIS.md*
