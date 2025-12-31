# Phase 1 Optimization Tasks

> **Spec**: performance-optimization-phase1
> **Created**: 2025-01-XX
> **Status**: In Progress
> **Impact**: 30-80% GPU improvement

---

## Overview

Quick win optimizations for semantic-search-mcp. All changes are low-risk, reversible, and can be done in ~2 hours total.

---

## Tasks

### 1. GPU Pipeline Optimizations

- [x] **Task 1.1**: Change fp16 default for GPU ✅
  - **File**: `src/embedding/gpu-processor.js`
  - **Line**: 19
  - **Change**: `this.dtype = config.dtype || 'fp32';` → `this.dtype = config.dtype || (this.device === 'dml' ? 'fp16' : 'fp32');`
  - **Impact**: 30-50% faster inference
  - **Time**: 5 minutes

- [x] **Task 1.2**: Add ONNX session options ✅
  - **File**: `src/embedding/gpu-processor.js`
  - **Method**: `getPipelineOptions()`
  - **Add**: `session_options: { graphOptimizationLevel: 'all', executionMode: 'sequential', enableMemPattern: false }`
  - **Impact**: 5-10% additional improvement
  - **Time**: 10 minutes

- [x] **Task 1.3**: Improve warmup texts with realistic code samples ✅
  - **File**: `src/embedding/gpu-processor.js`
  - **Method**: `performWarmup()`
  - **Change**: Replace simple strings with varied code samples (short/medium/long)
  - **Impact**: 20% faster first batch
  - **Time**: 30 minutes

- [x] **Task 1.4**: Add multi-size warmup for JIT coverage ✅
  - **File**: `src/embedding/gpu-processor.js`
  - **Method**: `performWarmup()`
  - **Add**: Loop over sizes [1, 4, 16, 32] to warm different batch sizes
  - **Impact**: Better JIT compilation coverage
  - **Time**: 15 minutes

- [x] **Task 1.5**: Increase default batch concurrency to 3 ✅
  - **File**: `src/embedding/gpu-processor.js`
  - **Line**: Constructor
  - **Change**: `this.batchConcurrency = config.batchConcurrency || 2;` → `|| 3`
  - **Impact**: 10% throughput improvement
  - **Time**: 5 minutes

- [x] **Task 1.6**: Use warp-aligned batch size candidates ✅
  - **File**: `src/embedding/gpu-processor.js`
  - **Method**: Batch calibration
  - **Change**: `[8, 16, 32, 64, 128]` → `[16, 32, 64, 96, 128]` (multiples of 32)
  - **Impact**: Better GPU efficiency
  - **Time**: 5 minutes

### 2. Configuration Optimizations

- [x] **Task 2.1**: Freeze config object for V8 optimization ✅
  - **File**: `src/core/config.js`
  - **Method**: `loadConfig()` return statement
  - **Add**: `return Object.freeze(mergedConfig);`
  - **Impact**: V8 inline caching optimization
  - **Time**: 5 minutes

### 3. File Discovery Optimizations

- [x] **Task 3.1**: Pre-compile glob patterns at module scope ✅
  - **File**: `src/project/ignore-patterns.js`
  - **Change**: Move pattern compilation from function calls to module-level constants
  - **Impact**: 5% faster file discovery
  - **Time**: 30 minutes

### 4. Reliability Improvements

- [x] **Task 4.1**: Add graceful shutdown handlers ✅
  - **File**: `src/index.js`
  - **Add**: SIGTERM/SIGINT handlers that flush cache before exit
  - **Impact**: No data loss on shutdown
  - **Time**: 10 minutes

---

## Verification Checklist

After all tasks complete:

- [x] Run `pnpm test` - all tests pass ✅ (96/96)
- [ ] Run `node scripts/benchmark-gpu-cpu.js` - verify improvement
- [ ] Manual test: Index a small project, verify search works
- [ ] Check logs for any warnings/errors

---

## Rollback Plan

Each optimization can be reverted independently:
- Task 1.1: Change back to `'fp32'`
- Task 1.2: Remove `session_options` block
- Task 1.3-1.4: Restore original warmup
- Task 1.5: Set back to `|| 2`
- Task 1.6: Restore `[8, 16, 32, 64, 128]`
- Task 2.1: Remove `Object.freeze()`
- Task 3.1: Move patterns back to function scope
- Task 4.1: Remove signal handlers

---

## Expected Results

| Metric | Before | After | Improvement |
|--------|--------|-------|-------------|
| GPU Inference | 100ms/batch | 50-70ms/batch | 30-50% |
| First Batch | 500ms | 350ms | 30% |
| Throughput | 100 chunks/s | 130-150 chunks/s | 30-50% |

---

*Generated from IMPLEMENTATION-PLAN.md*
