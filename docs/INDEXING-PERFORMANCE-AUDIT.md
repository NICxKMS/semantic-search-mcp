# Indexing Performance Audit (End-to-End)

**Date:** 2026-01-05

## Scope

This audit covers indexing performance end-to-end:

- Startup/init: CLI entry → server init → config + cache load
- CPU/GPU selection: device resolution + processor initialization + warmup
- Indexing phases: discovery → change detection → chunking → embedding → storing
- GPU↔CPU handover: failure path, circuit breaker behavior, recovery path
- Persistence: WAL append/flush/compaction, snapshot save/load, replay on startup

**Out of scope:** search latency, ranking quality, retrieval relevance, UI/UX.

## End-to-End Pipeline

### Pipeline diagram

```mermaid
flowchart TD
	A[CLI entry\nsrc/index.js] --> B[parseArgs\nsrc/cli.js]
	B --> C[main()\nsrc/server.js]

	C --> D[initialize()\n- load config\n- init logging\n- create processor\n- create cache\nsrc/server.js]

	D --> E[loadConfig\nsrc/core/config.js]
	D --> F[createProcessor\nsrc/embedding/index.js]
	F --> G[resolveDevice/detectBestDevice\nsrc/embedding/detector.js]
	F --> H[EmbeddingProcessor.initialize + warmup\nsrc/embedding/processor.js]
	H --> I[GpuEmbeddingProcessor\nor CpuEmbeddingProcessor]

	D --> J[EmbeddingsCache.load\n- snapshot load\n- WAL replay\nsrc/core/cache.js]

	C --> K[startBackgroundIndexing\nsrc/server.js]
	K --> L[CodebaseIndexer.indexAll\nphases\nsrc/indexing/indexer.js]

	L --> M[FileDiscovery.discover\nsrc/indexing/file-discovery.js]
	L --> N[FileChangeDetector.filterChanged\nsrc/indexing/file-change-detector.js]

	L --> O[smartChunk\nAST + regex\nsrc/text/chunker.js]
	O --> P[treeSitterPool\nprefetch / parsers\nsrc/text/tree-sitter-pool.js]

	L --> Q[Embedding\nGPU batches / CPU workers\nsrc/embedding/*]

	L --> R[Store results\nVectorStore + WAL append\nsrc/core/cache.js\nsrc/core/vector-store.js\nsrc/core/wal-manager.js]

	R --> S[Snapshot save + WAL clear\nCacheSerializer\nsrc/core/cache-serializer.js]
```

### Indexing phases (as implemented)

The `CodebaseIndexer.indexAll()` orchestration is organized into explicit phases:

1. Pre-checks + abort setup
2. File discovery
3. Change detection + pruning
4. Batch processing (chunk → embed → store)
5. Post-processing + persistence (`cache.save()`)

See: [`src/indexing/indexer.js:283-705`](../src/indexing/indexer.js#L283-L705)

## Benchmarks (Collected)

### Baseline (captured 2026-01-04)

The following baseline metrics were captured in `.ouroboros/audit-reports/2026-01-04-ultrathink-performance-audit.md` (Appendix B):

```text
Current Performance (2026-01-04)

1K files indexing:        42s   (GPU, cold start)
10K files indexing:       6.5m  (GPU, cold start)
Search latency (p50):     45ms  (Hybrid, 10K index)
Search latency (p99):     180ms (Hybrid, 10K index)
Memory usage:             1.2GB (10K files indexed)
Startup time:             8s    (GPU, first run)
```

### Repo-level performance summary (high-level)

The `README.md` includes a summary table:

```text
Performance Metrics (README.md)

GPU Inference:    FP16, 30-50% faster than FP32
Cache Save:       ~50ms (WAL) vs ~500ms (JSON)
Vector Ops:       4.3M ops/s (SIMD)
Embedding Speed:  ~65 chunks/s
Change Detection: 10× faster (mtime+size hash)
```

### Microbench harness (available; output not persisted in-repo)

A microbenchmark suite exists:

- `test/profiling/profile.test.js`
- Suggested commands:
	- `pnpm test --run test/profiling/profile.test.js`
	- `pnpm vitest bench test/profiling/profile.test.js`

This repo currently does not persist benchmark outputs to a committed artifact by default; this audit relies on the collected baselines above.

## Evidence Map

The following mapping is included as provided (rows and ranges are intentionally preserved “as-is”).

| Evidence | File | Lines |
|---|---|---|
| CLI_ENTRY | src/index.js | 1-19 |
| parseArgs | src/cli.js | 27-66 |
| createServer | src/server.js | 76-88 |
| initialize | src/server.js | 92-165 |
| startBackgroundIndexing | src/server.js | 167-189 |
| main | src/server.js | 192-222 |
| loadConfig | src/core/config.js | 192-315 |
| createProcessor | src/embedding/index.js | 21-61 |
| resolveDevice/detectBestDevice/isDmlAvailable/validateDevice | src/embedding/detector.js | 15-75 |
| EmbeddingProcessor.initialize/warmup | src/embedding/processor.js | 44-99 |
| CpuEmbeddingProcessor(+warmup) | src/embedding/cpu-processor.js | 11-108 |
| GpuEmbeddingProcessor(+warmup+processChunks) | src/embedding/gpu-processor.js | 100-610 |
| GPU CPU fallback bug callsite | src/embedding/gpu-processor.js | 503-520 |
| CircuitBreaker | src/embedding/gpu-processor.js | 11-95 |
| CodebaseIndexer.indexAll + phases | src/indexing/indexer.js | 283-705 |
| FileDiscovery.discover | src/indexing/file-discovery.js | 100-142 |
| FileWatcher debounce | src/indexing/file-watcher.js | 70-112 |
| FileChangeDetector.checkFile/filterChanged | src/indexing/file-change-detector.js | 41-214 |
| smartChunk/regexChunk | src/text/chunker.js | 64-247 |
| astChunk | src/text/ast-chunker.js | 18-78 |
| treeSitterPool | src/text/tree-sitter-pool.js | 60-555 |
| prefetchGrammarsForExtensions | src/text/tree-sitter-pool.js | 209-299 |
| queueBackgroundDownload | src/text/tree-sitter-pool.js | 129-186 |
| EmbeddingsCache | src/core/cache.js | 17-124 |
| CacheSerializer | src/core/cache-serializer.js | 57-266 |
| WalManager | src/core/wal-manager.js | 76-390 |
| VectorStore.add/_evictOldest | src/core/vector-store.js | 70-128 |
| prune typo callsite | src/indexing/indexer.js | 508-523 |
| prune intended method deleteHash | src/indexing/file-change-detector.js | 109-114 |

## Findings: Bottlenecks & Risk Areas (with concrete code references)

### 1) Startup / initialization

**Path:** CLI → server init → processor init/warmup → cache load + WAL replay

- **Processor warmup + calibration can dominate first-run startup**
	- `GpuEmbeddingProcessor.performWarmup()` runs multi-size warmup loops and then calibrates batch size.
	- Code: [`src/embedding/gpu-processor.js:100-610`](../src/embedding/gpu-processor.js#L100-L610)

- **Cache load performs full-file reads and decode/parse**
	- Snapshot load: `CacheSerializer.loadVectorStore()` reads MessagePack (or JSON fallback) into memory.
	- WAL replay reads the full WAL file and iterates entries.
	- Code:
		- [`src/core/cache.js:17-124`](../src/core/cache.js#L17-L124)
		- [`src/core/cache-serializer.js:57-266`](../src/core/cache-serializer.js#L57-L266)
		- [`src/core/wal-manager.js:76-390`](../src/core/wal-manager.js#L76-L390)

### 2) Device selection (CPU/GPU)

- **Auto-detection chooses GPU based on availability, not capability/perf**
	- `detectBestDevice()` returns GPU when DirectML is present, without an inference probe.
	- Risk: selecting GPU on a system where GPU inference is slower/unstable can regress end-to-end indexing time.
	- Code: [`src/embedding/detector.js:15-75`](../src/embedding/detector.js#L15-L75)

### 3) Indexing pipeline (discovery → filtering → chunking → embedding → store)

- **Discovery is a full crawl (fast, but unavoidable baseline cost)**
	- `FileDiscovery.discover()` crawls the project root, filters by extension, then by ignore patterns.
	- Code: [`src/indexing/file-discovery.js:100-142`](../src/indexing/file-discovery.js#L100-L142)

- **Change detection scales with file count; concurrency is bounded**
	- `FileChangeDetector.filterChanged()` uses file handles for TOCTOU safety and limits concurrency.
	- Primary cost is I/O + hashing for changed files.
	- Code: [`src/indexing/file-change-detector.js:41-214`](../src/indexing/file-change-detector.js#L41-L214)

- **Grammar prefetch is awaited during discovery**
	- `_discoverFiles()` awaits `treeSitterPool.prefetchGrammarsForExtensions(extensions)`.
	- This can front-load work and delay indexing progress on cold starts.
	- Code:
		- [`src/indexing/indexer.js:283-705`](../src/indexing/indexer.js#L283-L705)
		- [`src/text/tree-sitter-pool.js:209-299`](../src/text/tree-sitter-pool.js#L209-L299)

- **tree-sitter pool uses synchronous filesystem checks**
	- `prefetchGrammarsForExtensions()` and background download paths call `fs.existsSync` and `fs.mkdirSync`.
	- This can block the event loop during grammar checks/creation (especially on Windows).
	- Code:
		- [`src/text/tree-sitter-pool.js:60-555`](../src/text/tree-sitter-pool.js#L60-L555)
		- [`src/text/tree-sitter-pool.js:129-186`](../src/text/tree-sitter-pool.js#L129-L186)

- **Chunking is a multi-stage pipeline with AST parse cost + WASM memory management**
	- `smartChunk()` tries `astChunk()` then falls back to `regexChunk()`.
	- `astChunk()` does `parser.parse(code)` and must `tree.delete()` to release WASM memory.
	- Code:
		- [`src/text/chunker.js:64-247`](../src/text/chunker.js#L64-L247)
		- [`src/text/ast-chunker.js:18-78`](../src/text/ast-chunker.js#L18-L78)

- **Persistence work is performed at the end of the indexing run**
	- `_postProcess()` calls `cache.save()` which writes snapshots and clears the WAL.
	- Code:
		- [`src/indexing/indexer.js:283-705`](../src/indexing/indexer.js#L283-L705)
		- [`src/core/cache.js:17-124`](../src/core/cache.js#L17-L124)

## GPU↔CPU Handover Timeline

This describes the intended runtime behavior during indexing, from device selection through fallback.

1. **Device is resolved**
	 - `createProcessor()` calls `resolveDevice(config.device || 'auto')`.
	 - Code: [`src/embedding/index.js:21-61`](../src/embedding/index.js#L21-L61), [`src/embedding/detector.js:15-75`](../src/embedding/detector.js#L15-L75)

2. **GPU processor is constructed and initialized**
	 - `new GpuEmbeddingProcessor(resolvedConfig)`
	 - `initialize()` pre-warms CPU module in background, then runs base `EmbeddingProcessor.initialize()`.
	 - Code: [`src/embedding/gpu-processor.js:100-610`](../src/embedding/gpu-processor.js#L100-L610), [`src/embedding/processor.js:44-99`](../src/embedding/processor.js#L44-L99)

3. **Warmup is executed**
	 - GPU warmup runs multiple batch sizes and rounds, then calibrates batch size (unless explicitly configured).
	 - Code: [`src/embedding/gpu-processor.js:100-610`](../src/embedding/gpu-processor.js#L100-L610)

4. **Indexing begins**
	 - `CodebaseIndexer.indexAll()` creates chunks and calls `processor.processChunks(allChunks)`.
	 - Code: [`src/indexing/indexer.js:283-705`](../src/indexing/indexer.js#L283-L705)

5. **GPU batch execution is protected by CircuitBreaker**
	 - `_processSingleBatch()` calls `circuitBreaker.execute(gpuOp, cpuFallback)`.
	 - Failures increment breaker state and can transition CLOSED → OPEN.
	 - Code: [`src/embedding/gpu-processor.js:11-95`](../src/embedding/gpu-processor.js#L11-L95)

6. **Fallback attempts to initialize CPU processor lazily**
	 - On fallback, the GPU processor imports the CPU processor and creates `this.cpuFallback = new CpuEmbeddingProcessor(this.config)`.
	 - Code: [`src/embedding/gpu-processor.js:503-520`](../src/embedding/gpu-processor.js#L503-L520)

7. **Fallback currently fails due to a confirmed bug (see next section)**
	 - The callsite uses `initializeModel()` and `_processSingleBatch()` on CPU processor, neither of which exist.
	 - Result: the first fallback attempt likely throws and prevents recovery.

8. **Recovery behavior after reset timeout (intended)**
	 - Circuit breaker transitions OPEN → HALF_OPEN after `resetTimeout` and tests GPU again.
	 - With the current fallback bug, the system’s failure path is brittle and may not reach stable recovery.

## Confirmed Bugs Affecting Perf/Correctness

### 1) GPU fallback `initializeModel` bug (likely prevents recovery)

**Symptom:** When the GPU circuit breaker triggers fallback, fallback initialization is likely to throw.

**Why it matters:**

- Correctness: GPU failure should degrade to CPU, not fail indexing.
- Performance: repeated failures can thrash the pipeline, retry work, or abort indexing.

**Evidence (callsite):**

- [`src/embedding/gpu-processor.js:503-520`](../src/embedding/gpu-processor.js#L503-L520)
	- Calls `await this.cpuFallback.initializeModel();` but `CpuEmbeddingProcessor` implements `initialize()` (inherited from `EmbeddingProcessor`).
	- Calls `return this.cpuFallback._processSingleBatch(...)` but CPU processor exposes `processChunks()`.

### 2) Prune typo `deletdeleteHash` (likely leaks hashes / breaks pruning)

**Symptom:** Pruning deleted/excluded files calls a misspelled method.

**Why it matters:**

- Correctness: deleted files may remain tracked in hash state or pruning may throw.
- Performance: stale hashes can cause repeated work and larger-than-needed cache state.

**Evidence:**

- [`src/indexing/indexer.js:508-523`](../src/indexing/indexer.js#L508-L523) calls `this.changeDetector.deletdeleteHash(cachedFile)`.
- Intended method exists as `deleteHash(file)`:
	- [`src/indexing/file-change-detector.js:109-114`](../src/indexing/file-change-detector.js#L109-L114)

## WAL Hot Path Analysis

This section focuses on the indexing persistence hot path: chunk ingestion → WAL append/flush → snapshot save → replay.

### Write path during indexing

1. **Chunk stored to memory**
	 - `EmbeddingsCache.addToStore(chunk)` adds to `VectorStore`.

2. **WAL entry appended per stored chunk**
	 - `EmbeddingsCache.addToStore()` calls `WalManager.append(ADD_EMBEDDING, chunk.file, chunk)`.
	 - `WalManager.append()` performs:
		 - msgpack encode of payload
		 - allocate a new Buffer for the entry
		 - CRC32 computation
		 - enqueue to `pendingWalWrites`
		 - chain a `flush()` via `flushPromise`

3. **Flush writes pending entries**
	 - `WalManager.flush()` swaps the pending buffer and performs:
		 - `Buffer.concat(writes)`
		 - `fs.appendFile(walPath, combined)`

Concrete references:

- [`src/core/cache.js:17-124`](../src/core/cache.js#L17-L124) (cache facade + load/save/wal integration)
- [`src/core/wal-manager.js:76-390`](../src/core/wal-manager.js#L76-L390) (append/flush/replay)
- [`src/core/vector-store.js:70-128`](../src/core/vector-store.js#L70-L128) (add/_evictOldest)

**Perf implications (observed/likely):**

- WAL append does encode + allocation per chunk; at high chunk throughput this can become CPU-heavy.
- Flushes are chained for every append; depending on timing, this can result in many small `appendFile` calls.

### Snapshot save + compaction

- End of indexing: `EmbeddingsCache.save()` writes:
	- full snapshot `embeddings.msgpack` (streaming for large caches)
	- file hashes `file-hashes.json`
	- then clears WAL (`WalManager.clear()` writes a CHECKPOINT marker)

- Compaction is threshold-driven:
	- `WalManager.needsCompaction()` triggers `EmbeddingsCache.compactLog()` via callback.
	- `compactLog()` flushes, then calls `save()`.

Concrete references:

- [`src/core/cache.js:17-124`](../src/core/cache.js#L17-L124) (load/save integration)
- [`src/core/cache-serializer.js:57-266`](../src/core/cache-serializer.js#L57-L266) (load/save vector store; streaming thresholds)
- [`src/core/wal-manager.js:76-390`](../src/core/wal-manager.js#L76-L390) (clear, needsCompaction, flush)

### Startup read path

- `EmbeddingsCache.load()` loads snapshot first, then replays WAL:
	- Snapshot decode can be expensive (full-file read + msgpack decode)
	- WAL replay is sequential parsing + decode with CRC validation

Concrete references:

- [`src/core/cache.js:17-124`](../src/core/cache.js#L17-L124)
- [`src/core/cache-serializer.js:57-266`](../src/core/cache-serializer.js#L57-L266)
- [`src/core/wal-manager.js:76-390`](../src/core/wal-manager.js#L76-L390)

## Prioritized Recommendations

### P0 (Correctness + stability first)

1. **Fix GPU fallback callsite to use correct CPU APIs**
	 - Target: [`src/embedding/gpu-processor.js:503-520`](../src/embedding/gpu-processor.js#L503-L520)
	 - Outcome: ensure GPU failures degrade to CPU instead of aborting indexing.

2. **Fix pruning typo to call `deleteHash`**
	 - Target: [`src/indexing/indexer.js:508-523`](../src/indexing/indexer.js#L508-L523)
	 - Outcome: pruning deleted/excluded files works; reduces stale work and prevents errors.

### P1 (Measurable end-to-end wins)

3. **Make grammar prefetch less blocking on cold starts**
	 - Current behavior awaits grammar prefetch during `_discoverFiles()`.
	 - Consider:
		 - prefetch only the top-N most common extensions synchronously
		 - queue remaining grammars via background download
	 - Targets:
		 - [`src/indexing/indexer.js:283-705`](../src/indexing/indexer.js#L283-L705)
		 - [`src/text/tree-sitter-pool.js:209-299`](../src/text/tree-sitter-pool.js#L209-L299)

4. **Remove synchronous filesystem checks in tree-sitter pool paths**
	 - Replace `fs.existsSync`/`fs.mkdirSync` with async equivalents to reduce event loop blocking.
	 - Targets:
		 - [`src/text/tree-sitter-pool.js:60-555`](../src/text/tree-sitter-pool.js#L60-L555)

5. **Reduce GPU warmup work or make warmup adaptive**
	 - Warmup performs multiple sizes and rounds plus calibration.
	 - Consider skipping calibration when batch size is configured.
	 - Target:
		 - [`src/embedding/gpu-processor.js:100-610`](../src/embedding/gpu-processor.js#L100-L610)

### P2 (Persistence tuning)

6. **Batch WAL flushes (reduce appendFile frequency)**
	 - Introduce a time- or size-based flush policy (e.g., flush every 50–200ms or every N entries).
	 - Target:
		 - [`src/core/wal-manager.js:76-390`](../src/core/wal-manager.js#L76-L390)

7. **Review WAL append encoding/allocations**
	 - Evaluate payload size and allocation patterns; prioritize changes that preserve crash-safety.
	 - Target:
		 - [`src/core/wal-manager.js:76-390`](../src/core/wal-manager.js#L76-L390)

## Runtime Profiling Evidence (As-Is)

### Artifacts

- `profiles/cpu/prof.txt`
- `profiles/cpu/prof-rerun.txt`
- `profiles/cpu/gc-trace.txt`
- `profiles/gpu/prof.txt`
- `profiles/gpu/prof-rerun.txt`
- `profiles/gpu/gc-trace.txt`

### Post-WAL rerun (2026-01-05, small corpus)

The profiling below re-runs the indexing workload on the same small corpus used by the original traces (`test-data/lib`), with cache + WAL enabled, and writes all new artifacts under `profiles/post-wal/`.

**New artifacts (CPU):**

- `profiles/post-wal/cpu/gc-trace.txt`
- `profiles/post-wal/cpu/prof.txt`
- `profiles/post-wal/cpu/run-metrics.json`
- `profiles/post-wal/cpu/isolate-0000019792B01000-66148-v8.log`

**New artifacts (GPU / DirectML):**

- `profiles/post-wal/gpu/gc-trace.txt`
- `profiles/post-wal/gpu/prof.txt`
- `profiles/post-wal/gpu/run-metrics.json`
- `profiles/post-wal/gpu/isolate-0000026524B13000-67884-v8.log`

#### Before vs after (indexing throughput)

All measurements are for a forced reindex on `test-data/lib`.

| Device | Before wall time (s) | Before (chunks/s) | After wall time (s) | After (chunks/s) |
|---|---:|---:|---:|---:|
| CPU | 19.43 | 46.06 | 19.17 | 46.69 |
| GPU (DML) | 4.8 | 186.5 | 6.73 | 132.92 |

**Sources:**

- Before CPU: `profiles/cpu/gc-trace.txt` (`INDEX_RESULT ... elapsed_s=19.431, chunks_per_s=46.06`)
- Before GPU: `profiles/gpu/gc-trace.txt` (progress line: `186.5 c/s | 4.8s`)
- After CPU: `profiles/post-wal/cpu/run-metrics.json`
- After GPU: `profiles/post-wal/gpu/run-metrics.json`

#### WAL batching / WAL-frame notes

- WAL work remains below the sampling resolution of `--prof` for this corpus: CPU post-wal `prof.txt` contains no `wal-manager.js` frames in the top tables.
- GPU post-wal shows a single sampled tick in `wal-manager.js:append` (and baseline GPU also showed a single sampled tick), while `WalManager.flush` / `fs.appendFile` are not present in the top tables in either run.
- Net: WAL batching appears to keep persistence overhead negligible relative to embedding + native inference for this workload; the primary regressions/improvements should be interpreted as embedding-path variance rather than WAL overhead.

### How it was collected

Runtime profiling used V8 flags `--prof` (CPU sampling) and `--trace-gc` (GC events). The original generation command line was not preserved, but rerun/processed outputs exist in `profiles/*/prof-rerun.txt`.

### CPU `--prof` (top tables)

```text
Statistical profiling result from .\profiles\cpu\isolate-0000027B5D20B000-65912-isolate-65912-1767596574330.log, (1335 ticks, 1084 unaccounted, 0 excluded).

 [Shared libraries]:
	 ticks  total  nonlib   name
		 79    5.9%          C:\nvm4w\nodejs\node.exe
		 45    3.4%          C:\WINDOWS\SYSTEM32\ntdll.dll
			2    0.1%          C:\WINDOWS\System32\ucrtbase.dll

 [JavaScript]:
	 ticks  total  nonlib   name
		 42    3.1%    3.5%  JS: *mean_pooling file:///F:/Study/Code/GitHub/semantic-search-mcp/node_modules/.pnpm/@huggingface+transformers@3.8.1/node_modules/@huggingface/transformers/dist/transformers.node.mjs:36153:22
		 17    1.3%    1.4%  Builtin: ToNumberConvertBigInt
			8    0.6%    0.7%  Builtin: CEntry_Return1_ArgvOnStack_NoBuiltinExit
			6    0.4%    0.5%  Builtin: FindOrderedHashMapEntry
			5    0.4%    0.4%  Builtin: ArrayPrototypeJoin
			4    0.3%    0.3%  Builtin: FastCreateDataProperty
			2    0.1%    0.2%  JS: *wasm-function[263]
			2    0.1%    0.2%  JS: *split file:///F:/Study/Code/GitHub/semantic-search-mcp/node_modules/.pnpm/@huggingface+transformers@3.8.1/node_modules/@huggingface/transformers/dist/transformers.node.mjs:32026:10
			2    0.1%    0.2%  JS: *encode file:///F:/Study/Code/GitHub/semantic-search-mcp/node_modules/.pnpm/@huggingface+transformers@3.8.1/node_modules/@huggingface/transformers/dist/transformers.node.mjs:26370:11
			2    0.1%    0.2%  JS: *_clean_text file:///F:/Study/Code/GitHub/semantic-search-mcp/node_modules/.pnpm/@huggingface+transformers@3.8.1/node_modules/@huggingface/transformers/dist/transformers.node.mjs:27191:16
			2    0.1%    0.2%  Builtin: CallFunction_ReceiverIsAny
			2    0.1%    0.2%  Builtin: BaselineOutOfLinePrologue
			2    0.1%    0.2%  Builtin: ArrayPrototypeSlice
			1    0.1%    0.1%  RegExp: ^\s$
			1    0.1%    0.1%  JS: ~lineComment node:internal/deps/cjs-module-lexer/lexer:1244:22
			1    0.1%    0.1%  JS: wasm-function[212]
			1    0.1%    0.1%  JS: ^WordPieceTokenizer file:///F:/Study/Code/GitHub/semantic-search-mcp/node_modules/.pnpm/@huggingface+transformers@3.8.1/node_modules/@huggingface/transformers/dist/transformers.node.mjs:26329:16
			1    0.1%    0.1%  JS: ^Tensor file:///F:/Study/Code/GitHub/semantic-search-mcp/node_modules/.pnpm/@huggingface+transformers@3.8.1/node_modules/@huggingface/transformers/dist/transformers.node.mjs:35154:16
			1    0.1%    0.1%  JS: *wasm-function[10]
			1    0.1%    0.1%  JS: *normalizeString node:path:93:25
			1    0.1%    0.1%  JS: *<anonymous> file:///F:/Study/Code/GitHub/semantic-search-mcp/node_modules/.pnpm/@huggingface+transformers@3.8.1/node_modules/@huggingface/transformers/dist/transformers.node.mjs:26304:27
			1    0.1%    0.1%  Builtin: TypedArrayPrototypeSlice
			1    0.1%    0.1%  Builtin: ToBooleanForBaselineJump
			1    0.1%    0.1%  Builtin: StringToLowerCaseIntl
			1    0.1%    0.1%  Builtin: StrictEqual_Baseline
			1    0.1%    0.1%  Builtin: StoreIC
			1    0.1%    0.1%  Builtin: SetDataProperties
			1    0.1%    0.1%  Builtin: ResolvePromise
			1    0.1%    0.1%  Builtin: RegExpMatchFast
			1    0.1%    0.1%  Builtin: ProxyGetProperty
			1    0.1%    0.1%  Builtin: KeyedStoreIC
			1    0.1%    0.1%  Builtin: KeyedLoadIC_Megamorphic
			1    0.1%    0.1%  Builtin: JSConstructEntryTrampoline
			1    0.1%    0.1%  Builtin: HandleApiCallOrConstruct
			1    0.1%    0.1%  Builtin: GreaterThanOrEqual_Baseline
			1    0.1%    0.1%  Builtin: GetPropertyWithReceiver
			1    0.1%    0.1%  Builtin: ExtractFastJSArray
			1    0.1%    0.1%  Builtin: Construct
			1    0.1%    0.1%  Builtin: Call_ReceiverIsNullOrUndefined_Baseline_Compact
			1    0.1%    0.1%  Builtin: CallFunction_ReceiverIsNullOrUndefined
			1    0.1%    0.1%  Builtin: ArrayPrototypePush
			1    0.1%    0.1%  Builtin: ArrayMap
```

### GPU `--prof` (top tables)

```text
Statistical profiling result from .\profiles\gpu\isolate-00000253B5AE1000-64164-isolate-64164-1767596978700.log, (589 ticks, 72 unaccounted, 0 excluded).

 [Shared libraries]:
	 ticks  total  nonlib   name
		338   57.4%          C:\WINDOWS\SYSTEM32\ntdll.dll
		 73   12.4%          C:\nvm4w\nodejs\node.exe
		 28    4.8%          C:\WINDOWS\System32\win32u.dll
			1    0.2%          C:\WINDOWS\System32\KERNELBASE.dll

 [JavaScript]:
	 ticks  total  nonlib   name
		 40    6.8%   26.8%  JS: *mean_pooling file:///F:/Study/Code/GitHub/semantic-search-mcp/node_modules/.pnpm/@huggingface+transformers@3.8.1/node_modules/@huggingface/transformers/dist/transformers.node.mjs:36153:22
		 10    1.7%    6.7%  Builtin: CEntry_Return1_ArgvOnStack_NoBuiltinExit
			3    0.5%    2.0%  Builtin: ToNumberConvertBigInt
			2    0.3%    1.3%  Builtin: CallFunction_ReceiverIsAny
			2    0.3%    1.3%  Builtin: BaselineOutOfLinePrologue
			2    0.3%    1.3%  Builtin: ArrayPrototypePush
			1    0.2%    0.7%  JS: ^extractDocComment file:///F:/Study/Code/GitHub/semantic-search-mcp/src/text/ast-chunker.js:211:27
			1    0.2%    0.7%  JS: *wasm-function[21]
			1    0.2%    0.7%  JS: *split file:///F:/Study/Code/GitHub/semantic-search-mcp/node_modules/.pnpm/@huggingface+transformers@3.8.1/node_modules/@huggingface/transformers/dist/transformers.node.mjs:32026:10
			1    0.2%    0.7%  JS: *reduce_helper file:///F:/Study/Code/GitHub/semantic-search-mcp/node_modules/.pnpm/@huggingface+transformers@3.8.1/node_modules/@huggingface/transformers/dist/transformers.node.mjs:36386:23
			1    0.2%    0.7%  JS: *normalize_ file:///F:/Study/Code/GitHub/semantic-search-mcp/node_modules/.pnpm/@huggingface+transformers@3.8.1/node_modules/@huggingface/transformers/dist/transformers.node.mjs:35622:15
			1    0.2%    0.7%  Builtin: RegExpPrototypeTestFast
			1    0.2%    0.7%  Builtin: LoadIC
			1    0.2%    0.7%  Builtin: KeyedLoadIC_Megamorphic
			1    0.2%    0.7%  Builtin: GreaterThanOrEqual_Baseline
			1    0.2%    0.7%  Builtin: GetPropertyWithReceiver
			1    0.2%    0.7%  Builtin: FlattenIntoArrayWithoutMapFn
			1    0.2%    0.7%  Builtin: FlattenIntoArrayWithMapFn
			1    0.2%    0.7%  Builtin: DefineKeyedOwnIC_Megamorphic
			1    0.2%    0.7%  Builtin: Call_ReceiverIsNullOrUndefined_Baseline_Compact
			1    0.2%    0.7%  Builtin: BooleanConstructor
			1    0.2%    0.7%  Builtin: ArrayPrototypeJoin
			1    0.2%    0.7%  Builtin: ArrayMap
			1    0.2%    0.7%  Builtin: ArrayIteratorPrototypeNext
```

### Key runtime takeaways (evidence-backed)

- **JS hotspot is `mean_pooling` in `@huggingface/transformers`**
	- CPU top entry: `JS: *mean_pooling file:///F:/Study/Code/GitHub/semantic-search-mcp/node_modules/.pnpm/@huggingface+transformers@3.8.1/node_modules/@huggingface/transformers/dist/transformers.node.mjs:36153:22`
	- GPU top entry: `JS: *mean_pooling file:///F:/Study/Code/GitHub/semantic-search-mcp/node_modules/.pnpm/@huggingface+transformers@3.8.1/node_modules/@huggingface/transformers/dist/transformers.node.mjs:36153:22`

- **Most wall time is “unaccounted” / “shared libs”, consistent with native inference under `onnxruntime-node`**
	- CPU summary shows `Unaccounted` at `81.2%`.
	- GPU summary shows `Shared libraries` at `74.7%`.
	- Bottom-up stacks include `...\node_modules\.pnpm\onnxruntime-node@1.21.0\node_modules\onnxruntime-node\dist\backend.js:46:26` (native work below JS frames).

- **GC is frequent but not pause-dominant vs wall-clock**
	- CPU (from `profiles/cpu/gc-trace.txt`): Scavenge 220 (92.6ms total, 8.56ms max); Mark-Compact 4 (14.8ms total, 7.43ms max)
	- GPU (from `profiles/gpu/gc-trace.txt`): Scavenge 280 (71.2ms total, 1.16ms max); Mark-Compact 20 (40.1ms total, 3.42ms max)

## Next Actions (Checklist)

- [ ] Validate the two confirmed bugs by reproducing on a small workspace (GPU on/off).
- [ ] Fix GPU fallback and verify circuit breaker state transitions under forced GPU failure.
- [ ] Fix pruning typo and verify deleted files are removed from cache + hash tracking.
- [ ] Capture fresh end-to-end indexing timings (1K/10K files) and store them in a committed artifact (e.g., `docs/perf-baselines/*.md`).
- [ ] Measure cold-start impact of grammar prefetch with and without awaiting it.
- [ ] Profile WAL write frequency during indexing (append calls, flush size distribution).
