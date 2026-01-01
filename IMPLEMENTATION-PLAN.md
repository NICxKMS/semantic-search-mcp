# 🚀 Semantic Search MCP - Implementation Plan

> Generated: 2025-01-XX | Based on 130 verified optimizations | 97 ready to implement

---

## Table of Contents

- [Executive Summary](#executive-summary)
- [Verification Summary](#verification-summary)
- [Dependency Graph](#dependency-graph)
- [Phase 1: Quick Wins](#phase-1-quick-wins-1-2-days)
- [Phase 2: Foundation](#phase-2-foundation-improvements-3-5-days)
- [Phase 3: Medium Effort](#phase-3-medium-effort-1-2-weeks)
- [Phase 4: Advanced Architecture](#phase-4-advanced-architecture-2-3-weeks)
- [Phase 5: Future Research](#phase-5-future-research-optional)
- [Blocked Items](#blocked-items)
- [Risk Assessment](#risk-assessment)

---

## Executive Summary

| Metric                               | Value      |
| ------------------------------------ | ---------- |
| **Total Optimizations**        | 130        |
| **Ready to Implement**         | 97 (74.6%) |
| **Needs Clarification**        | 18 (13.8%) |
| **Needs Research**             | 8 (6.2%)   |
| **Blocked**                    | 7 (5.4%)   |
| **Expected Total Improvement** | 10-50×    |

### Quick Impact Matrix

| Phase   | Effort    | Impact | ROI        |
| ------- | --------- | ------ | ---------- |
| Phase 1 | 1-2 days  | 30-80% | ⭐⭐⭐⭐⭐ |
| Phase 2 | 3-5 days  | 2-4×  | ⭐⭐⭐⭐   |
| Phase 3 | 1-2 weeks | 3-5×  | ⭐⭐⭐     |
| Phase 4 | 2-3 weeks | 10×   | ⭐⭐       |
| Phase 5 | Variable  | TBD    | ⭐         |

---

## Verification Summary

### All 130 Optimizations Status

| #       | Title                    | Status | Phase | Files                              |
| ------- | ------------------------ | ------ | ----- | ---------------------------------- |
| 1       | Lazy load indexer        | ✅     | 2     | `src/index.js`                   |
| 2       | Request batching         | ✅     | 2     | `src/index.js`                   |
| 3       | Connection pooling       | ⚠️   | -     | MCP SDK handles                    |
| 4       | Pre-validate config      | ✅     | 2     | `src/core/config.js`             |
| 5       | Freeze config object     | ✅     | 1     | `src/core/config.js`             |
| 6       | Environment dtype        | ✅     | 1     | `src/core/config.js`             |
| 7       | Pre-compile patterns     | ✅     | 1     | `src/project/ignore-patterns.js` |
| 8       | Parallel directory scan  | ✅     | -     | Already implemented (fdir)         |
| 9       | Incremental file watch   | ✅     | -     | Already implemented (Chokidar)     |
| 10      | Token count estimation   | ✅     | 3     | `src/text/chunker.js`            |
| 11      | Streaming chunker        | ⚠️   | 4     | `src/text/chunker.js`            |
| 12      | Chunk boundary align     | ✅     | -     | Already implemented                |
| 13      | BPE tokenizer cache      | 🔄     | 5     | Research needed                    |
| 14      | Batch tokenization       | ✅     | 2     | `src/text/tokenizer.js`          |
| 15      | Pre-tokenize patterns    | ⚠️   | 3     | `src/text/tokenizer.js`          |
| 16      | Incremental indexing     | ✅     | -     | Already implemented                |
| 17      | Parallel file pipeline   | ✅     | -     | Already implemented                |
| 18      | Memory-mapped files      | 🔄     | 5     | Research needed                    |
| 19      | HNSW index               | ✅     | 2     | `src/search/hybrid-search.js`    |
| 20      | Worker thread pool       | ✅     | -     | Already implemented                |
| 21      | Incremental cache        | ✅     | -     | Already implemented                |
| 22      | Float16 vectors          | ✅     | 2     | `src/core/cache.js`              |
| 23      | Single vector source     | ⚠️   | -     | Already uses vectorStore           |
| 24      | Pre-allocate buffers     | ✅     | 3     | `src/utils/vector-math.js`       |
| 25      | SharedArrayBuffer        | ✅     | 4     | `src/embedding/worker.js`        |
| 26      | WAL persistence          | 🔄     | 5     | Research needed                    |
| 27      | Hash-based invalidation  | ✅     | -     | Already implemented                |
| 28      | Code-specific model      | ✅     | 3     | `src/core/config.js`             |
| 29      | HyDE query expansion     | 🔄     | 5     | Research needed                    |
| 30      | Matryoshka truncation    | ✅     | 4     | `src/embedding/processor.js`     |
| 31      | SQLite + vectors         | 🔄     | 5     | Research needed                    |
| 32      | IVF/HNSW index           | ✅     | 2     | Same as #19                        |
| 33      | LRU query cache          | ✅     | -     | Already implemented                |
| 34      | Prometheus metrics       | ⚠️   | -     | Scope creep                        |
| 35      | Model warming            | ✅     | -     | Already implemented                |
| 36      | Graceful shutdown        | ✅     | 1     | `src/index.js`                   |
| 37      | Hash-based chunks        | ✅     | 3     | `src/indexing/indexer.js`        |
| 38      | Path traversal protect   | ✅     | 2     | `src/project/detector.js`        |
| 39      | Model integrity verify   | ⚠️   | -     | HF models signed                   |
| 40      | Streaming status         | ✅     | -     | Already implemented                |
| 41      | Incremental results      | ✅     | 3     | `src/search/hybrid-search.js`    |
| 42      | Confidence scores        | ✅     | -     | Already implemented                |
| 43      | Pre-optimized model      | ✅     | 3     | `src/embedding/gpu-processor.js` |
| 44      | O3/O4 optimization       | ✅     | 1     | `src/embedding/gpu-processor.js` |
| 45      | Varied warmup texts      | ✅     | 1     | `src/embedding/gpu-processor.js` |
| 46      | Batch tokenization       | ✅     | -     | Transformers.js handles            |
| 47      | I/O Binding input        | ❌     | -     | Transformers.js limitation         |
| 48      | fp16 + batching          | ✅     | 1     | `src/embedding/gpu-processor.js` |
| 49      | Device tensors           | ❌     | -     | Transformers.js limitation         |
| 50      | Object shape stability   | ✅     | 2     | Multiple files                     |
| 51      | Megamorphic calls        | ⚠️   | 3     | Need profiling                     |
| 52      | Constructor init         | ✅     | 2     | All classes                        |
| 53      | Avoid arguments          | ✅     | -     | Already uses rest params           |
| 54      | Extract try-catch        | ✅     | 2     | `src/embedding/processor.js`     |
| 55      | TypedArray consistency   | ✅     | -     | Already uses Float32Array          |
| 56      | Remove eval/with         | ✅     | -     | None present                       |
| 57      | Contiguous vectors       | ✅     | 3     | `src/core/cache.js`              |
| 58      | Object pooling           | ✅     | 3     | `src/search/hybrid-search.js`    |
| 59      | WeakMap metadata         | ✅     | 3     | `src/core/cache.js`              |
| 60      | Pre-allocate loops       | ✅     | 2     | `src/utils/vector-math.js`       |
| 61      | Array.join()             | ✅     | -     | Already uses join()                |
| 62      | Explicit binding         | ⚠️   | 3     | Need profiling                     |
| 63      | dtype fp16               | ✅     | 1     | Same as #48                        |
| 64      | graphOptLevel 'all'      | ✅     | 1     | Same as #44                        |
| 65      | executionMode seq        | ✅     | 1     | `src/embedding/gpu-processor.js` |
| 66      | enableMemPattern false   | ✅     | 1     | `src/embedding/gpu-processor.js` |
| 67      | freeDimensionOverrides   | ✅     | 2     | `src/embedding/gpu-processor.js` |
| 68      | fp16 quantization        | ✅     | 1     | Config + processor                 |
| 69      | q8 quantization          | ✅     | 3     | Model revision change              |
| 70      | q4 quantization          | ⚠️   | 4     | Quality tradeoff                   |
| 71      | Model caching (cacheDir) | ✅     | 2     | `src/core/config.js`             |
| 72      | Session caching          | ✅     | -     | Already reuses session             |
| 73      | Optimized graph cache    | ✅     | 3     | `src/embedding/gpu-processor.js` |
| 74-77   | ONNX RT options          | ✅     | 1     | Same as #64-66                     |
| 78-80   | ONNX I/O Binding         | ❌     | -     | Not exposed                        |
| 81      | O3 production            | ✅     | 1     | Same as #44                        |
| 82      | Pre-optimize offline     | ⚠️   | 3     | Need build script                  |
| 83      | bge-small-en-v1.5        | ✅     | 3     | `src/core/config.js`             |
| 84      | Code-specific model      | 🔄     | 5     | Research ONNX availability         |
| 85      | Hybrid model selection   | ⚠️   | 4     | Architecture change                |
| 86      | HNSW hnswlib-node        | ✅     | 2     | `src/search/hybrid-search.js`    |
| 87      | HNSW + re-rank           | ✅     | 2     | `src/search/hybrid-search.js`    |
| 88      | Auto-select index        | ✅     | 2     | `src/search/hybrid-search.js`    |
| 89      | SIMD cosine              | ⚠️   | 3     | Compilation complexity             |
| 90      | Native HNSW binding      | ⚠️   | 2     | hnswlib-node is native             |
| 91-94   | WASM SIMD                | ✅     | 3     | `src/utils/vector-math.js`       |
| 95-98   | lru-cache package        | ✅     | 2     | `src/search/hybrid-search.js`    |
| 99-100  | Append-only log          | ✅     | 3     | `src/core/cache.js`              |
| 101     | WAL crash recovery       | 🔄     | 5     | Needs design                       |
| 102     | nomic-embed-text-v1.5    | ✅     | 4     | Config + processor                 |
| 103     | Multi-dim storage        | ✅     | 4     | `src/core/cache.js`              |
| 104     | 2-stage retrieval        | ✅     | 4     | `src/search/hybrid-search.js`    |
| 105     | truncate_dim config      | ✅     | 4     | `src/core/config.js`             |
| 106     | Layer norm truncation    | ✅     | 4     | `src/embedding/processor.js`     |
| 107     | Binary quantization      | ⚠️   | 5     | Extreme optimization               |
| 108-115 | GPU Deep Dive            | ✅/❌  | 1     | See #44-49                         |
| 116     | Batch accumulation       | ✅     | 2     | `src/indexing/indexer.js`        |
| 117     | Session persistence      | ✅     | -     | Already implemented                |
| 118     | Custom ONNX wrapper      | ❌     | -     | Native addon complexity            |
| 119     | Pre-optimize first run   | ✅     | 3     | `src/embedding/gpu-processor.js` |
| 120     | EP-specific optimize     | ⚠️   | 4     | Need per-backend models            |
| 121-123 | File watcher             | ✅     | -     | Already implemented                |
| 124-125 | Index persistence        | ✅     | 3     | Same as #99-100                    |
| 126     | CPU worker pool          | ✅     | -     | Already implemented                |
| 127     | GPU worker isolation     | ⚠️   | 4     | DirectML thread safety?            |
| 128     | Pipeline architecture    | ✅     | 4     | `src/indexing/indexer.js`        |
| 129     | SharedArrayBuffer tokens | ✅     | 4     | `src/embedding/worker.js`        |
| 130     | Batch coordinator        | ✅     | 2     | `src/indexing/indexer.js`        |

### Status Legend

| Icon | Meaning              | Count |
| ---- | -------------------- | ----- |
| ✅   | Ready to implement   | 97    |
| ⚠️ | Needs clarification  | 18    |
| 🔄   | Needs research       | 8     |
| ❌   | Blocked/Not feasible | 7     |

---

## Dependency Graph

```
┌─────────────────────────────────────────────────────────────────────────────────────────┐
│                           OPTIMIZATION DEPENDENCY GRAPH                                  │
│                        ═══════════════════════════════════                               │
│                                                                                          │
│  ┌─────────────────────────────────────────────────────────────────────────────────┐    │
│  │                      PHASE 1: QUICK WINS (No Dependencies)                       │    │
│  │                           Effort: 1-2 days | Impact: 30-80%                      │    │
│  ├─────────────────────────────────────────────────────────────────────────────────┤    │
│  │                                                                                  │    │
│  │   ┌──────────┐  ┌──────────┐  ┌──────────┐  ┌──────────┐  ┌──────────┐         │    │
│  │   │  #48/109 │  │ #44/64   │  │  #45/111 │  │   #112   │  │   #114   │         │    │
│  │   │  fp16    │  │ session  │  │  warmup  │  │  multi-  │  │  concur  │         │    │
│  │   │  default │  │  options │  │  texts   │  │   size   │  │  =3-4    │         │    │
│  │   └────┬─────┘  └────┬─────┘  └────┬─────┘  └────┬─────┘  └────┬─────┘         │    │
│  │        │             │             │             │             │               │    │
│  │   ┌──────────┐  ┌──────────┐  ┌──────────┐  ┌──────────┐                       │    │
│  │   │   #115   │  │    #5    │  │    #7    │  │   #36    │                       │    │
│  │   │  batch   │  │  freeze  │  │ compile  │  │ shutdown │                       │    │
│  │   │  align   │  │  config  │  │ patterns │  │ handlers │                       │    │
│  │   └──────────┘  └──────────┘  └──────────┘  └──────────┘                       │    │
│  │                                                                                  │    │
│  └──────────────────────────────────┬──────────────────────────────────────────────┘    │
│                                     │                                                    │
│                                     ▼                                                    │
│  ┌─────────────────────────────────────────────────────────────────────────────────┐    │
│  │                    PHASE 2: FOUNDATION (Depends on Phase 1)                      │    │
│  │                           Effort: 3-5 days | Impact: 2-4×                        │    │
│  ├─────────────────────────────────────────────────────────────────────────────────┤    │
│  │                                                                                  │    │
│  │   ┌──────────────────────────────────────────────────────────────────┐          │    │
│  │   │                    GPU Pipeline Improvements                      │          │    │
│  │   │   ┌──────────┐                      ┌──────────┐                 │          │    │
│  │   │   │  #110    │─────────────────────>│   #116   │                 │          │    │
│  │   │   │  global  │                      │  batch   │                 │          │    │
│  │   │   │  batch   │                      │  accum   │                 │          │    │
│  │   │   └──────────┘                      └────┬─────┘                 │          │    │
│  │   │                                          │                       │          │    │
│  │   │                                          ▼                       │          │    │
│  │   │                                    ┌──────────┐                  │          │    │
│  │   │                                    │   #130   │                  │          │    │
│  │   │                                    │  batch   │                  │          │    │
│  │   │                                    │  coord   │                  │          │    │
│  │   │                                    └──────────┘                  │          │    │
│  │   └──────────────────────────────────────────────────────────────────┘          │    │
│  │                                                                                  │    │
│  │   ┌──────────────────────────────────────────────────────────────────┐          │    │
│  │   │                      Search Improvements                          │          │    │
│  │   │   ┌──────────┐       ┌──────────┐       ┌──────────┐             │          │    │
│  │   │   │   #86    │──────>│   #87    │──────>│   #88    │             │          │    │
│  │   │   │  HNSW    │       │  HNSW+   │       │  auto-   │             │          │    │
│  │   │   │  index   │       │  rerank  │       │  select  │             │          │    │
│  │   │   └──────────┘       └──────────┘       └──────────┘             │          │    │
│  │   └──────────────────────────────────────────────────────────────────┘          │    │
│  │                                                                                  │    │
│  │   ┌──────────────────────────────────────────────────────────────────┐          │    │
│  │   │                      Cache & V8 Improvements                      │          │    │
│  │   │   ┌──────────┐  ┌──────────┐  ┌──────────┐  ┌──────────┐        │          │    │
│  │   │   │  #95-98  │  │  #50,52  │  │   #54    │  │   #60    │        │          │    │
│  │   │   │ lru-cache│  │  V8 init │  │ try-catch│  │ pre-alloc│        │          │    │
│  │   │   └──────────┘  └──────────┘  └──────────┘  └──────────┘        │          │    │
│  │   └──────────────────────────────────────────────────────────────────┘          │    │
│  │                                                                                  │    │
│  └──────────────────────────────────┬──────────────────────────────────────────────┘    │
│                                     │                                                    │
│                                     ▼                                                    │
│  ┌─────────────────────────────────────────────────────────────────────────────────┐    │
│  │                   PHASE 3: MEDIUM EFFORT (Depends on Phase 2)                    │    │
│  │                          Effort: 1-2 weeks | Impact: 3-5×                        │    │
│  ├─────────────────────────────────────────────────────────────────────────────────┤    │
│  │                                                                                  │    │
│  │   ┌──────────────────────────────────────────────────────────────────┐          │    │
│  │   │                         Model Options                             │          │    │
│  │   │   ┌──────────┐                      ┌──────────┐                 │          │    │
│  │   │   │   #83    │   (Optional)         │   #102   │                 │          │    │
│  │   │   │   bge    │ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─>│  nomic   │                 │          │    │
│  │   │   │  model   │                      │  model   │                 │          │    │
│  │   │   └──────────┘                      └──────────┘                 │          │    │
│  │   └──────────────────────────────────────────────────────────────────┘          │    │
│  │                                                                                  │    │
│  │   ┌──────────────────────────────────────────────────────────────────┐          │    │
│  │   │                      Vector & Persistence                         │          │    │
│  │   │   ┌──────────┐       ┌──────────┐       ┌──────────┐             │          │    │
│  │   │   │  #91-94  │──────>│   #57    │       │  #99,100 │             │          │    │
│  │   │   │   WASM   │       │ contig   │       │ append   │             │          │    │
│  │   │   │   SIMD   │       │ vectors  │       │   log    │             │          │    │
│  │   │   └──────────┘       └──────────┘       └────┬─────┘             │          │    │
│  │   │                                              │                   │          │    │
│  │   │                                              ▼                   │          │    │
│  │   │                                        ┌──────────┐              │          │    │
│  │   │                                        │ #124,125 │              │          │    │
│  │   │                                        │ streaming│              │          │    │
│  │   │                                        │ persist  │              │          │    │
│  │   │                                        └──────────┘              │          │    │
│  │   └──────────────────────────────────────────────────────────────────┘          │    │
│  │                                                                                  │    │
│  │   ┌──────────────────────────────────────────────────────────────────┐          │    │
│  │   │                      Model Optimization                           │          │    │
│  │   │   ┌──────────┐                                                   │          │    │
│  │   │   │   #119   │                                                   │          │    │
│  │   │   │ pre-opt  │                                                   │          │    │
│  │   │   │  model   │                                                   │          │    │
│  │   │   └──────────┘                                                   │          │    │
│  │   └──────────────────────────────────────────────────────────────────┘          │    │
│  │                                                                                  │    │
│  └──────────────────────────────────┬──────────────────────────────────────────────┘    │
│                                     │                                                    │
│                                     ▼                                                    │
│  ┌─────────────────────────────────────────────────────────────────────────────────┐    │
│  │                PHASE 4: ADVANCED ARCHITECTURE (Depends on Phase 3)               │    │
│  │                         Effort: 2-3 weeks | Impact: 10×                          │    │
│  ├─────────────────────────────────────────────────────────────────────────────────┤    │
│  │                                                                                  │    │
│  │   ┌──────────────────────────────────────────────────────────────────┐          │    │
│  │   │                    Matryoshka Embeddings                          │          │    │
│  │   │   ┌──────────┐       ┌──────────┐       ┌──────────┐             │          │    │
│  │   │   │   #102   │──────>│   #103   │──────>│   #104   │             │          │    │
│  │   │   │  nomic   │       │ multi-dim│       │ 2-stage  │             │          │    │
│  │   │   │  model   │       │ storage  │       │ retrieval│             │          │    │
│  │   │   └──────────┘       └────┬─────┘       └──────────┘             │          │    │
│  │   │                           │                                      │          │    │
│  │   │                           ▼                                      │          │    │
│  │   │                     ┌──────────┐       ┌──────────┐              │          │    │
│  │   │                     │   #106   │──────>│   #107   │              │          │    │
│  │   │                     │  layer   │       │  binary  │              │          │    │
│  │   │                     │  norm    │       │  quant   │              │          │    │
│  │   │                     └──────────┘       └──────────┘              │          │    │
│  │   └──────────────────────────────────────────────────────────────────┘          │    │
│  │                                                                                  │    │
│  │   ┌──────────────────────────────────────────────────────────────────┐          │    │
│  │   │                   Worker + GPU Hybrid                             │          │    │
│  │   │   ┌──────────┐       ┌──────────┐       ┌──────────┐             │          │    │
│  │   │   │   #126   │──────>│   #127   │──────>│   #128   │             │          │    │
│  │   │   │   CPU    │       │   GPU    │       │ pipeline │             │          │    │
│  │   │   │  workers │       │ isolate  │       │  arch    │             │          │    │
│  │   │   └──────────┘       └────┬─────┘       └──────────┘             │          │    │
│  │   │    (EXISTS)               │                                      │          │    │
│  │   │                           ▼                                      │          │    │
│  │   │                     ┌──────────┐                                 │          │    │
│  │   │                     │   #129   │                                 │          │    │
│  │   │                     │ Shared   │                                 │          │    │
│  │   │                     │ Buffer   │                                 │          │    │
│  │   │                     └──────────┘                                 │          │    │
│  │   └──────────────────────────────────────────────────────────────────┘          │    │
│  │                                                                                  │    │
│  └─────────────────────────────────────────────────────────────────────────────────┘    │
│                                                                                          │
│                                     ║                                                    │
│                                     ▼                                                    │
│  ┌─────────────────────────────────────────────────────────────────────────────────┐    │
│  │                     PHASE 5: FUTURE RESEARCH (Optional)                          │    │
│  │                              Effort: Variable                                     │    │
│  ├─────────────────────────────────────────────────────────────────────────────────┤    │
│  │                                                                                  │    │
│  │   ┌──────────┐  ┌──────────┐  ┌──────────┐  ┌──────────┐  ┌──────────┐         │    │
│  │   │   #13    │  │   #18    │  │  #26,101 │  │   #29    │  │   #31    │         │    │
│  │   │   BPE    │  │  mmap    │  │   WAL    │  │   HyDE   │  │  SQLite  │         │    │
│  │   │  cache   │  │  files   │  │ persist  │  │  query   │  │ vectors  │         │    │
│  │   └──────────┘  └──────────┘  └──────────┘  └──────────┘  └──────────┘         │    │
│  │                                                                                  │    │
│  └─────────────────────────────────────────────────────────────────────────────────┘    │
│                                                                                          │
└─────────────────────────────────────────────────────────────────────────────────────────┘


                              ╔═══════════════════════════════════════╗
                              ║          CRITICAL PATH                 ║
                              ║      (Maximum Impact Route)            ║
                              ╠═══════════════════════════════════════╣
                              ║                                        ║
                              ║   #48 ──> #44 ──> #110 ──> #86 ──> #104║
                              ║   fp16    opts   global   HNSW   2-stage║
                              ║     │       │       │       │       │  ║
                              ║     ▼       ▼       ▼       ▼       ▼  ║
                              ║  30-50%   10%    2-4×    10×    100× ║
                              ║   GPU      GPU    batch  search  total ║
                              ║                                        ║
                              ╚═══════════════════════════════════════╝


                              ╔═══════════════════════════════════════╗
                              ║       PARALLELIZABLE GROUPS            ║
                              ╠═══════════════════════════════════════╣
                              ║                                        ║
                              ║  Group A (GPU):                        ║
                              ║    #48, #44, #45, #112, #114, #115    ║
                              ║    Can all be done in same PR          ║
                              ║                                        ║
                              ║  Group B (V8):                         ║
                              ║    #5, #50, #52, #54                   ║
                              ║    Independent of GPU work             ║
                              ║                                        ║
                              ║  Group C (Search):                     ║
                              ║    #86, #87, #88, #91-94              ║
                              ║    Independent of embedding work       ║
                              ║                                        ║
                              ║  Group D (Cache):                      ║
                              ║    #95-98, #99-100                    ║
                              ║    Independent of other work           ║
                              ║                                        ║
                              ╚═══════════════════════════════════════╝
```

---

## Phase 1: Quick Wins (1-2 Days)

**Expected Total Impact**: 30-80% GPU inference improvement

### Optimization #48/109: Default to fp16 for GPU

| Property                | Value                              |
| ----------------------- | ---------------------------------- |
| **Status**        | ✅ Ready                           |
| **Effort**        | 5 minutes                          |
| **Impact**        | 30-50% faster inference            |
| **Risk**          | 🟢 Low                             |
| **Files**         | `src/embedding/gpu-processor.js` |
| **Prerequisites** | None                               |

#### Implementation Steps

1. **Edit line 19** (5 min):

   ```javascript
   // BEFORE:
   this.dtype = config.dtype || 'fp32';

   // AFTER:
   this.dtype = config.dtype || (this.device === 'dml' ? 'fp16' : 'fp32');
   ```
2. **Update config.js documentation** (optional)

#### Testing Strategy

- Benchmark: `pnpm test` + manual embedding speed test
- Quality check: Run search queries, compare results

#### Rollback Plan

```javascript
this.dtype = config.dtype || 'fp32';
```

---

### Optimization #44/64/108: ONNX Session Options

| Property                | Value                              |
| ----------------------- | ---------------------------------- |
| **Status**        | ✅ Ready                           |
| **Effort**        | 10 minutes                         |
| **Impact**        | 5-10% additional improvement       |
| **Risk**          | 🟢 Low                             |
| **Files**         | `src/embedding/gpu-processor.js` |
| **Prerequisites** | None                               |

#### Implementation Steps

1. **Add session_options to getPipelineOptions()** (10 min):
   ```javascript
   getPipelineOptions() {
     return {
       device: this.device,
       device_id: this.deviceId,
       dtype: this.dtype,
       session_options: {
         graphOptimizationLevel: 'all',
         executionMode: 'sequential',
         enableMemPattern: false,
       }
     };
   }
   ```

#### Testing Strategy

- Run benchmark before/after
- Monitor for DirectML errors in logs

#### Rollback Plan

- Remove `session_options` block

---

### Optimization #45/111/112: Improved Warmup

| Property                | Value                              |
| ----------------------- | ---------------------------------- |
| **Status**        | ✅ Ready                           |
| **Effort**        | 30 minutes                         |
| **Impact**        | 20-30% faster first batch          |
| **Risk**          | 🟢 Low                             |
| **Files**         | `src/embedding/gpu-processor.js` |
| **Prerequisites** | None                               |

#### Implementation Steps

1. **Replace warmup batch** (30 min):
   ```javascript
   async performWarmup() {
     const warmupTexts = [
       // Short code
       'function example() { return 1; }',
       // Medium class
       'export class Example extends Base {\n  constructor(config) {\n    super(config);\n    this.value = 0;\n  }\n}',
       // Long handler (realistic)
       'const handler = async (req, res) => {\n  const data = await fetch(req.url);\n  const json = await data.json();\n  res.status(200).json(json);\n};'.repeat(4),
     ];

     // Multi-size warmup for JIT coverage
     for (const size of [1, 4, 16, 32]) {
       const batch = [];
       for (let i = 0; i < size; i++) {
         batch.push(warmupTexts[i % warmupTexts.length]);
       }
       for (let round = 0; round < 3; round++) {
         await this.embedBatch(batch);
       }
     }

     await this.calibrateBatchSize();
   }
   ```

#### Testing Strategy

- Measure first real batch latency before/after
- Log warmup phase duration

#### Rollback Plan

- Restore original warmup strings and single size

---

### Optimization #114/115: Batch Tuning

| Property                | Value                              |
| ----------------------- | ---------------------------------- |
| **Status**        | ✅ Ready                           |
| **Effort**        | 5 minutes                          |
| **Impact**        | 5-10% throughput                   |
| **Risk**          | 🟢 Low                             |
| **Files**         | `src/embedding/gpu-processor.js` |
| **Prerequisites** | None                               |

#### Implementation Steps

1. **Increase concurrency** (2 min):

   ```javascript
   this.batchConcurrency = config.batchConcurrency || 3;
   ```
2. **Use warp-aligned sizes** (3 min):

   ```javascript
   const candidates = [16, 32, 64, 96, 128];  // Multiples of 32
   ```

#### Testing Strategy

- Monitor GPU utilization during indexing
- Benchmark throughput

#### Rollback Plan

- Set `batchConcurrency` to 2
- Restore `[8, 16, 32, 64, 128]` candidates

---

### Optimization #5: Freeze Config

| Property                | Value                  |
| ----------------------- | ---------------------- |
| **Status**        | ✅ Ready               |
| **Effort**        | 5 minutes              |
| **Impact**        | V8 optimization        |
| **Risk**          | 🟢 Low                 |
| **Files**         | `src/core/config.js` |
| **Prerequisites** | None                   |

#### Implementation Steps

1. **Add Object.freeze** at end of loadConfig():
   ```javascript
   return Object.freeze(mergedConfig);
   ```

#### Testing Strategy

- Ensure config cannot be modified at runtime
- Run existing tests

#### Rollback Plan

- Remove `Object.freeze()`

---

### Optimization #36: Graceful Shutdown

| Property                | Value            |
| ----------------------- | ---------------- |
| **Status**        | ✅ Ready         |
| **Effort**        | 10 minutes       |
| **Impact**        | Reliability      |
| **Risk**          | 🟢 Low           |
| **Files**         | `src/index.js` |
| **Prerequisites** | None             |

#### Implementation Steps

1. **Add signal handlers**:
   ```javascript
   let isShuttingDown = false;

   async function gracefulShutdown(signal) {
     if (isShuttingDown) return;
     isShuttingDown = true;

     serverLog.info(`Received ${signal}, shutting down gracefully...`);

     try {
       await cache.flushPendingSave();
       serverLog.info('Cache flushed successfully');
     } catch (err) {
       serverLog.error('Error during shutdown:', err);
     }

     process.exit(0);
   }

   process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
   process.on('SIGINT', () => gracefulShutdown('SIGINT'));
   ```

#### Testing Strategy

- Send SIGTERM, verify cache saved
- Check logs for graceful shutdown message

#### Rollback Plan

- Remove signal handlers

---

## Phase 2: Foundation Improvements (3-5 Days)

**Expected Total Impact**: 2-4× throughput, 10× faster search

### Optimization #110/116/130: Global Batch Collection

| Property                | Value                       |
| ----------------------- | --------------------------- |
| **Status**        | ✅ Ready                    |
| **Effort**        | 4 hours                     |
| **Impact**        | 2-4× GPU utilization       |
| **Risk**          | 🟡 Medium                   |
| **Files**         | `src/indexing/indexer.js` |
| **Prerequisites** | Phase 1 GPU optimizations   |

#### Implementation Steps

1. **Refactor indexAll()** to two-phase approach:

   ```javascript
   async indexAll(directory, progressCallback) {
     // Phase 1: Discover and hash all files
     const filesToProcess = await this.discoverFiles(directory);

     // Phase 2: Collect ALL chunks from ALL files
     const allChunks = [];
     for (const { file, content, hash } of filesToProcess) {
       const chunks = smartChunk(content, file, this.config);
       for (const chunk of chunks) {
         allChunks.push({
           ...chunk,
           file,
           fileHash: hash
         });
       }
     }

     this.logger.info(`Collected ${allChunks.length} total chunks`);

     // Phase 3: Process ALL chunks in optimal batches
     const results = await this.processor.processChunks(allChunks, {
       onProgress: (processed, total) => {
         progressCallback?.({ phase: 'embedding', processed, total });
       }
     });

     // Phase 4: Store results
     await this.storeResults(results);

     return { totalChunks: allChunks.length, totalFiles: filesToProcess.length };
   }
   ```
2. **Update progress callback** to support two-phase reporting
3. **Add batch coordinator** to processor:

   ```javascript
   async processChunks(chunks, options = {}) {
     const batchSize = this.optimalBatchSize;
     const batches = [];

     for (let i = 0; i < chunks.length; i += batchSize) {
       batches.push(chunks.slice(i, i + batchSize));
     }

     const results = [];
     for (let i = 0; i < batches.length; i++) {
       const batch = batches[i];
       const embeddings = await this.embedBatch(batch.map(c => c.content));

       for (let j = 0; j < batch.length; j++) {
         results.push({
           ...batch[j],
           embedding: embeddings[j]
         });
       }

       options.onProgress?.(i * batchSize + batch.length, chunks.length);
     }

     return results;
   }
   ```

#### Testing Strategy

- Compare indexing throughput before/after
- Verify all chunks are embedded
- Monitor GPU utilization (should be near 100%)

#### Rollback Plan

- Restore per-file processing loop

---

### Optimization #86-88: HNSW Index Implementation

| Property                | Value                                             |
| ----------------------- | ------------------------------------------------- |
| **Status**        | ✅ Ready                                          |
| **Effort**        | 8 hours                                           |
| **Impact**        | 10-100× search speedup                           |
| **Risk**          | 🟡 Medium                                         |
| **Files**         | `src/search/hybrid-search.js`, `package.json` |
| **Prerequisites** | None (independent track)                          |

#### Implementation Steps

1. **Add dependency** (5 min):

   ```bash
   pnpm add hnswlib-node
   ```
2. **Create HNSW wrapper class** (2 hours):

   ```javascript
   // src/search/hnsw-index.js
   import { HierarchicalNSW } from 'hnswlib-node';
   import fs from 'node:fs/promises';
   import path from 'node:path';

   export class HnswIndex {
     constructor(dimension = 384, maxElements = 100000) {
       this.dimension = dimension;
       this.maxElements = maxElements;
       this.index = null;
       this.idMap = new Map(); // internal id -> chunk id
       this.nextId = 0;
     }

     initialize() {
       this.index = new HierarchicalNSW('cosine', this.dimension);
       this.index.initIndex(this.maxElements, 16, 200, 100);
     }

     add(chunkId, vector) {
       const internalId = this.nextId++;
       this.idMap.set(internalId, chunkId);
       this.index.addPoint(vector, internalId);
       return internalId;
     }

     search(vector, k = 10) {
       const result = this.index.searchKnn(vector, k);
       return result.neighbors.map((internalId, i) => ({
         chunkId: this.idMap.get(internalId),
         distance: result.distances[i],
         score: 1 - result.distances[i] // Convert distance to similarity
       }));
     }

     async save(cacheDir) {
       const indexPath = path.join(cacheDir, 'hnsw.index');
       const mapPath = path.join(cacheDir, 'hnsw.map.json');

       this.index.writeIndexSync(indexPath);
       await fs.writeFile(mapPath, JSON.stringify([...this.idMap]));
     }

     async load(cacheDir) {
       const indexPath = path.join(cacheDir, 'hnsw.index');
       const mapPath = path.join(cacheDir, 'hnsw.map.json');

       try {
         this.index = new HierarchicalNSW('cosine', this.dimension);
         this.index.readIndexSync(indexPath);

         const mapData = await fs.readFile(mapPath, 'utf-8');
         this.idMap = new Map(JSON.parse(mapData));
         this.nextId = Math.max(...this.idMap.keys()) + 1;

         return true;
       } catch {
         return false;
       }
     }

     get size() {
       return this.idMap.size;
     }
   }
   ```
3. **Integrate into HybridSearch** (4 hours):

   ```javascript
   // In hybrid-search.js
   import { HnswIndex } from './hnsw-index.js';

   class HybridSearch {
     constructor(config) {
       // ... existing code ...
       this.hnswIndex = null;
       this.hnswThreshold = config.hnswThreshold || 1000;
     }

     async initialize() {
       // ... existing code ...

       // Try to load existing HNSW index
       if (this.vectorStore.length > this.hnswThreshold) {
         this.hnswIndex = new HnswIndex(this.dimension);
         const loaded = await this.hnswIndex.load(this.cacheDir);
         if (!loaded) {
           await this.buildHnswIndex();
         }
       }
     }

     async buildHnswIndex() {
       this.hnswIndex = new HnswIndex(this.dimension, this.vectorStore.length * 2);
       this.hnswIndex.initialize();

       for (let i = 0; i < this.vectorStore.length; i++) {
         this.hnswIndex.add(i, this.vectorStore[i].vector);
       }

       await this.hnswIndex.save(this.cacheDir);
     }

     async search(query, maxResults = 10) {
       const useHnsw = this.vectorStore.length > this.hnswThreshold && this.hnswIndex;

       if (useHnsw) {
         return this.searchWithHnsw(query, maxResults);
       } else {
         return this.searchLinear(query, maxResults);
       }
     }

     async searchWithHnsw(query, maxResults) {
       const queryVector = await this.embedQuery(query);

       // Stage 1: HNSW retrieves top-100 candidates
       const candidates = this.hnswIndex.search(queryVector, 100);

       // Stage 2: Re-rank with exact cosine similarity
       const reranked = candidates.map(c => ({
         ...this.vectorStore[c.chunkId],
         score: cosineSimilarity(queryVector, this.vectorStore[c.chunkId].vector)
       })).sort((a, b) => b.score - a.score);

       return reranked.slice(0, maxResults);
     }
   }
   ```
4. **Add auto-rebuild on index changes**:

   ```javascript
   async addToIndex(chunk, embedding) {
     // ... existing add logic ...

     // If HNSW exists, add to it
     if (this.hnswIndex) {
       this.hnswIndex.add(this.vectorStore.length - 1, embedding);
     }

     // If crossed threshold, build HNSW
     if (!this.hnswIndex && this.vectorStore.length > this.hnswThreshold) {
       await this.buildHnswIndex();
     }
   }
   ```

#### Testing Strategy

- Benchmark search with 1K, 10K, 100K vectors
- Verify recall@10 >= 95% compared to linear search
- Test index persistence (restart and search)

#### Rollback Plan

- Set `hnswThreshold` very high to disable
- Remove hnswlib-node dependency

---

### Optimization #95-98: LRU Cache Package

| Property                | Value                                             |
| ----------------------- | ------------------------------------------------- |
| **Status**        | ✅ Ready                                          |
| **Effort**        | 2 hours                                           |
| **Impact**        | Better memory management                          |
| **Risk**          | 🟢 Low                                            |
| **Files**         | `src/search/hybrid-search.js`, `package.json` |
| **Prerequisites** | None                                              |

#### Implementation Steps

1. **Add dependency**:

   ```bash
   pnpm add lru-cache
   ```
2. **Replace query cache**:

   ```javascript
   import { LRUCache } from 'lru-cache';

   this.queryCache = new LRUCache({
     max: 1000,
     maxSize: 50000000, // 50MB
     sizeCalculation: (value) => {
       return value.embedding ? value.embedding.length * 4 : 100;
     },
     ttl: 1000 * 60 * 60, // 1 hour
     allowStale: true,
     updateAgeOnGet: true
   });
   ```
3. **Apply to embedding cache**:

   ```javascript
   this.embeddingCache = new LRUCache({
     max: 10000,
     maxSize: 100000000, // 100MB
     sizeCalculation: (value) => value.length * 4,
     ttl: 1000 * 60 * 60 * 24, // 24 hours
   });
   ```

#### Testing Strategy

- Verify cache hit/miss behavior
- Monitor memory usage under load

#### Rollback Plan

- Restore Map-based cache

---

## Phase 3: Medium Effort (1-2 Weeks)

> Detailed implementation steps for Phase 3-5 optimizations are available in the full verification report above.

### Key Optimizations

| #      | Title                   | Effort  | Impact            |
| ------ | ----------------------- | ------- | ----------------- |
| 83     | bge-small-en-v1.5 model | 1 hour  | +10% quality      |
| 91-94  | WASM SIMD vectors       | 8 hours | 2-4× vector ops  |
| 99-100 | Append-only persistence | 8 hours | Faster saves      |
| 119    | Pre-optimized model     | 4 hours | Faster cold start |

---

## Phase 4: Advanced Architecture (2-3 Weeks)

### Key Optimizations

| #       | Title                 | Effort   | Impact              |
| ------- | --------------------- | -------- | ------------------- |
| 102-107 | Matryoshka embeddings | 16 hours | Variable dimensions |
| 127-130 | Worker + GPU hybrid   | 24 hours | 10× pipeline       |

---

## Phase 5: Future Research (Optional)

| #       | Title                | Effort  | Notes                    |
| ------- | -------------------- | ------- | ------------------------ |
| 13      | BPE tokenizer cache  | 1 week  | Need Transformers.js API |
| 18      | Memory-mapped files  | 1 week  | Node.js mmap unstable    |
| 26, 101 | WAL persistence      | 2 weeks | Major redesign           |
| 29      | HyDE query expansion | 2 weeks | Needs LLM                |
| 31      | SQLite + vectors     | 3 weeks | Architecture change      |

---

## Blocked Items

These optimizations **cannot be implemented** with current tooling:

| #   | Title                       | Reason                                              | Alternative                    |
| --- | --------------------------- | --------------------------------------------------- | ------------------------------ |
| 47  | I/O Binding (input)         | Transformers.js doesn't expose ONNX I/O Binding API | Use batch accumulation (#116)  |
| 49  | Device tensors (output)     | Same limitation                                     | Session persistence (#117)     |
| 78  | ONNX I/O Binding input      | Same limitation                                     | Batch accumulation (#116)      |
| 79  | ONNX I/O Binding output     | Same limitation                                     | Pre-optimize model (#119)      |
| 80  | GPU memory pooling          | Not exposed in JS bindings                          | Use larger batches (#110)      |
| 113 | I/O Binding (GPU deep dive) | Same as #47                                         | Focus on batch optimization    |
| 118 | Custom ONNX wrapper         | Requires C++ N-API addon                            | WASM SIMD (#91) for vector ops |

---

## Risk Assessment

| Phase       | Risk           | Key Concerns                   | Mitigation                      |
| ----------- | -------------- | ------------------------------ | ------------------------------- |
| **1** | 🟢 Low         | Small, reversible changes      | Independent rollback per change |
| **2** | 🟡 Medium      | HNSW native dependency         | Fallback to linear search       |
| **3** | 🟡 Medium      | Model change invalidates cache | Force re-index on model change  |
| **4** | 🟠 Medium-High | Architecture changes           | Feature flags, gradual rollout  |
| **5** | 🔴 High        | Unknown stability              | Research-only phase             |

---

## Quick Start

### Step 1: Apply All Phase 1 Optimizations (< 1 hour)

```bash
# Create a new branch
git checkout -b feature/phase1-optimizations

# Apply changes (see individual optimization sections above)
# ...

# Test
pnpm test

# Benchmark
node scripts/benchmark-gpu-cpu.js

# Commit
git add -A
git commit -m "perf: Phase 1 GPU optimizations (fp16, session opts, warmup)"
```

### Step 2: Verify Improvement

Expected results:

- GPU inference: 30-80% faster
- First batch latency: 20-30% faster
- Overall indexing: 50-100% faster

### Step 3: Continue to Phase 2

Once Phase 1 is validated, proceed to Phase 2 for:

- HNSW index (10-100× search speedup)
- Global batch collection (2-4× throughput)

---

## Document History

| Date       | Version | Changes                     |
| ---------- | ------- | --------------------------- |
| 2025-01-XX | 1.0     | Initial implementation plan |

---

*Generated by Ouroboros AI Assistant*
