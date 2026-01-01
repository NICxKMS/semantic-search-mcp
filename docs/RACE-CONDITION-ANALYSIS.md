# Race Condition Analysis Report

## Executive Summary

The semantic-search-mcp codebase has 5 critical race condition vulnerability patterns and 3 areas with existing (but incomplete) guards. The primary risks involve WAL operations, concurrent state mutations during indexing, and the file watcher's debounced processing interacting with cache saves.

---

## Critical Race Conditions

### 1. WAL `flushWalAsync` Lost Writes

**File**: `src/core/cache.js` | **Lines**: 367-392

**Problem**: Non-atomic swap of `pendingWalWrites` array. If two `flushWalAsync` calls happen during async I/O, writes can be lost or interleaved.

**Code**:
```javascript
async flushWalAsync() {
  if (this.pendingWalWrites.length === 0 || !this.walPath) return;
  const writes = this.pendingWalWrites;  // Takes reference
  this.pendingWalWrites = [];             // Clears immediately
  // ... async file operation - NEW writes during this time go to fresh array
  await fs.appendFile(this.walPath, Buffer.concat(writes));
}
```

**Fix**: Add `_isFlushing` guard:
```javascript
async flushWalAsync() {
  if (this._isFlushing || this.pendingWalWrites.length === 0) return;
  this._isFlushing = true;
  try { /* ... */ } finally { this._isFlushing = false; }
}
```

---

### 2. `appendWalEntry` → `compactLog` Data Loss

**File**: `src/core/cache.js` | **Lines**: 354-361

**Problem**: `compactLog()` is fire-and-forget (no await). New WAL entries during compaction may be cleared when `clearWal()` runs.

**Timeline**:
1. T0: appendWalEntry(W1000) triggers compaction
2. T1: compactLog() starts (async, not awaited)
3. T2: appendWalEntry(W1001) called
4. T3: compactLog.save() snapshots vectorStore
5. T4: compactLog.clearWal() clears WAL
6. T5: W1001 is in memory but NOT in WAL
7. CRASH → W1001 lost on restart

**Fix**: Chain compaction promises:
```javascript
this._compactionPromise = (this._compactionPromise || Promise.resolve())
  .then(() => this.compactLog())
  .finally(() => { this.isCompacting = false; });
```

---

### 3. File Watcher Concurrent `indexFile`

**File**: `src/indexing/indexer.js` | **Lines**: 776-823

**Problem**: File watcher's debounced `indexFile()` can run while `indexAll()` is modifying `vectorStore`.

**Race Path**:
- indexAll() running (isIndexing=true)
- User saves file → watcher fires after 300ms debounce
- indexFile() calls removeFileFromStore() and addToStore()
- Both indexAll() and indexFile() mutate vectorStore concurrently

**Fix**: Add guard in debounced handler:
```javascript
this.pendingFileEvents.set(filePath, setTimeout(async () => {
  if (this.isIndexing) {
    log.debug(`Skipping ${filePath} - full indexing in progress`);
    return;
  }
  // ...rest of handler
}, 300));
```

---

### 4. `indexAll` + `indexFile` Overlap

**File**: `src/indexing/indexer.js` | **Lines**: 495-510, 263-380

**Problem**: `isIndexing` flag protects `indexAll()` from concurrent calls, but NOT `indexFile()` from running during `indexAll()`.

**State Mutations**:
- `vectorStore` - modified by both
- `fileIndex` - modified by both
- `fileHashes` - modified by both

**Fix**: Same as #3 - check isIndexing in indexFile handlers

---

### 5. `saveDebounced` + Direct `save()` Interleave

**File**: `src/core/cache.js` | **Lines**: 175-210

**Problem**: Two saves can attempt concurrently - debounced timer and direct call from indexAll().

**Current Guard** (Line 147):
```javascript
async save() {
  if (!this.config.enableCache) return;
  this.isSaving = true;  // No early return!
```

**Fix**: Add early return:
```javascript
async save() {
  if (!this.config.enableCache || this.isSaving) return;
  this.isSaving = true;
```

---

## Existing Guards (Incomplete)

| Guard | File:Line | Protects Against | Missing Protection |
|-------|-----------|------------------|-------------------|
| `isIndexing` | indexer.js:496 | Concurrent indexAll | indexFile during indexAll |
| `isSaving` | cache.js:147 | - | Concurrent save() calls |
| `isCompacting` | cache.js:357 | Concurrent compactLog | appendWalEntry during compaction |
| `isClearing` | clear-cache.js:34 | Concurrent clear | ✅ Complete |

---

## State Mutation Matrix

| Variable | Modified By | Risk |
|----------|-------------|------|
| `vectorStore` | addToStore, removeFileFromStore, load, clear | 🔴 High |
| `fileHashes` | setFileHash, deleteFileHash, load, clear | 🟡 Medium |
| `fileIndex` | addToStore, removeFileFromStore, rebuildFileIndex | 🔴 High |
| `pendingWalWrites` | appendWalEntry, flushWalAsync | 🔴 High |
| `walEntryCount` | appendWalEntry, clearWal, replayWal | 🟡 Medium |

---

## Recommendations

### Immediate (Before v2.0.0)

1. Add `isIndexing` check in file watcher's debounced handler
2. Add early return in `save()` if `isSaving` is true
3. Add `_isFlushing` guard in `flushWalAsync()`

### Short-Term

4. Chain compaction promises instead of fire-and-forget
5. Use async-mutex package for complex state operations
6. Batch file removals during pruning phase

### Long-Term

7. Implement copy-on-write for vectorStore during save
8. Add integration tests with artificial delays to expose races
9. Consider using a proper database instead of custom WAL

---

## Test Coverage Gaps

- ❌ Concurrent indexAll + indexFile tests
- ❌ WAL corruption/recovery tests
- ❌ Rapid file watcher event tests
- ❌ Long-running server memory leak tests

---

## Conclusion

The codebase is production-quality for typical single-user scenarios but has race condition risks under concurrent load. For environments with rapid file changes, large codebases, or long-running sessions, the 5 critical issues should be addressed.

**Risk Assessment**:
- Single developer, IDE integration: **Low risk**
- CI/CD environment, rapid changes: **Medium-High risk**
- Long-running server (>24h): **Medium risk**

---

## High Severity Issues (5)

### 6. Synchronous fs in Async Context
**File**: `src/embedding/gpu-processor.js` | **Line**: ~50

```javascript
getPipelineOptions() {
  if (this.config.cacheDirectory) {
    try {
      const fs = require('fs');  // CommonJS require in ES module
      fs.mkdirSync(this.config.cacheDirectory, { recursive: true });  // SYNC!
```

**Problem**: Blocks event loop during initialization.
**Fix**: Use `await fs.mkdir()` in `initialize()` method.

---

### 7. Busy-Wait Spin Loop
**File**: `src/utils/async-queue.js` | **Lines**: ~80-85

```javascript
while (this.running > 0 || this.queue.length > 0) {
  await new Promise(resolve => setTimeout(resolve, 1));  // 1ms spin!
}
```

**Problem**: CPU wasteful polling.
**Fix**: Use proper promise-based completion tracking.

---

### 8. Worker Error Handler Memory Leak
**File**: `src/embedding/processor.js` | **Line**: ~150

```javascript
const timeout = setTimeout(() => {
  worker.off("message", handler);  // Good
  // BUT: errorHandler is NOT removed!
  resolve([]);
}, WORKER_BATCH_TIMEOUT_MS);
```

**Problem**: `errorHandler` accumulates on timeouts.
**Fix**: Add `worker.off("error", errorHandler)` in timeout.

---

### 9. No Background Indexing Recovery
**File**: `src/index.js` | **Line**: ~140

```javascript
indexer.indexAll().catch(err => {
  serverLog.error(`Background indexing failed: ${err.message}`);
  // NO RETRY! Server runs with empty index
});
```

**Problem**: Silent failure, no retry.
**Fix**: Implement retry with exponential backoff.

---

### 10. Concurrent Save Guard Incomplete
**File**: `src/core/cache.js` | **Line**: 147

```javascript
async save() {
  if (!this.config.enableCache) return;
  this.isSaving = true;  // No early return if already saving!
```

**Problem**: Two save() calls can enter simultaneously.
**Fix**: Add `if (this.isSaving) return;` before setting flag.

---

## Medium Severity Issues (6)

### 11. O(n²) Index Rebuild During Batch Removal
**File**: `src/core/cache.js` | **Lines**: 228-244

```javascript
removeFileFromStore(file) {
  for (const idx of indices) {
    this.vectorStore[idx] = null;
  }
  this.vectorStore = this.vectorStore.filter(chunk => chunk !== null);
  this.rebuildFileIndex();  // O(n) rebuild on EVERY removal!
}
```

**Problem**: Each removal triggers O(n) rebuild → O(n²) for batch.
**Fix**: Batch removals, rebuild once at end.

---

### 12. Buffer Pool Returns Same Buffer to Concurrent Callers
**File**: `src/utils/vector-math.js` | **Lines**: ~20-30

```javascript
const bufferPool = {
  _buffers: new Map(),
  get(size) {
    let buffer = this._buffers.get(size);
    if (!buffer) {
      buffer = new Float32Array(size);
      this._buffers.set(size, buffer);
    }
    return buffer;  // Same buffer returned to all!
  }
};
```

**Problem**: If used, concurrent callers overwrite each other's data.
**Note**: Currently unused but would cause issues if activated.
**Fix**: Don't pool, or implement proper checkout/checkin.

---

### 13. Off-by-One in Line Numbers
**File**: `src/text/chunker.js` | **Lines**: ~150

```javascript
chunks.push({
  startLine: chunkStartLine + 1,  // 1-indexed
  endLine: i,                     // 0-indexed!
```

**Problem**: Inconsistent indexing.
**Fix**: Use `endLine: i + 1` for both 1-indexed.

---

### 14. BM25 Index Not Properly Cleared
**File**: `src/search/hybrid-search.js` | **Lines**: ~80

```javascript
ensureBM25Index() {
  if (!this.bm25 || vectorStore.length !== this.lastVectorStoreSize) {
    this.bm25 = new BM25();
    // ...
  }
}
```

**Problem**: Length-based check fails if cache cleared and same # files re-indexed.
**Fix**: Use generation counter or content hash.

---

### 15. No Worker Exit on Init Failure
**File**: `src/embedding/worker.js` | **Lines**: ~30

```javascript
initializeEmbedder().then(() => {
  parentPort.postMessage({ type: "ready" });
}).catch((error) => {
  parentPort.postMessage({ type: "error", error: error.message });
  // Worker stays alive in broken state!
});
```

**Problem**: Broken worker stays alive.
**Fix**: Add `process.exit(1)` after error message.

---

### 16. Hash Collision on Sub-ms Writes
**File**: `src/utils/hash.js` | **Lines**: ~20

```javascript
const quickHash = `${stats.mtimeMs}:${stats.size}`;
```

**Problem**: Windows NTFS with fast writes can have same mtime for different content.
**Fix**: Add inode or birthtime to hash.

---

## Low Severity / Code Smells (8)

### 17. Deprecated Function Still Exported
**File**: `src/search/bm25.js`

```javascript
export function reciprocalRankFusion(rankings, k = 60) {
  console.warn('[BM25] reciprocalRankFusion is deprecated...');
```

**Fix**: Remove or mark `@internal`.

---

### 18. Magic Numbers
**File**: `src/embedding/gpu-processor.js`

```javascript
this.batchSize = config.embeddingBatchSize || 32;
this.batchConcurrency = config.batchConcurrency || 3;
```

**Fix**: Define as named constants.

---

### 19. Hardcoded WAL Thresholds
**File**: `src/core/cache.js`

```javascript
const WAL_COMPACT_SIZE_THRESHOLD = 10 * 1024 * 1024; // 10MB
const WAL_COMPACT_ENTRY_THRESHOLD = 1000;
```

**Fix**: Make configurable via config.json.

---

### 20. Potential Null Dereference on Shutdown
**File**: `src/index.js`

```javascript
if (indexer?.watcher) {
  await indexer.watcher.unsubscribe();
  indexer.watcher = null;
```

**Problem**: If unsubscribe throws, watcher not set to null.
**Fix**: Set null in finally block.

---

### 21. Worker Error Handler Pattern
**File**: `src/embedding/processor.js`

```javascript
worker.once("error", (err) => {
  clearTimeout(timeout);
  reject(err);
});
```

**Problem**: If ready message comes first, handler stays until worker terminates.
**Impact**: Minor memory overhead.

---

### 22. SIMD Check Not Awaited Before Use
**File**: `src/utils/vector-math.js`

```javascript
export function cosineSimilarity(a, b) {
  if (simdAvailable && simsimd) {  // simdChecked may be false!
```

**Problem**: First call always uses JS fallback.
**Fix**: Document that `initSIMD()` must be called at startup.

---

### 23-26. Minor Issues
- `src/core/config.js`: No validation for some numeric fields
- `src/search/symbol-patterns.js`: Regex patterns could use atomic groups
- `src/text/chunker.js`: Some edge cases in unicode handling
- `src/project/detector.js`: Hardcoded framework patterns

---

## Windows-Specific Issues

### 27. File Path Case Sensitivity
Cache stores paths as-is. Windows paths are case-insensitive but compared as strings.
- `C:\Project\File.js` ≠ `c:\project\file.js`

### 28. File Locking Duration  
Windows holds file locks longer than Unix. If crash during msgpack write, file may be locked on restart.

### 29. Network Share Paths
UNC paths (`\\server\share\file.js`) not tested.

---

## Memory Issues

### 30. LRU Cache Size Estimation
**File**: `src/core/cache.js`

```javascript
maxSize: 50 * 1024 * 1024,  // 50MB max size
sizeCalculation: (value) => {
  return value.embedding?.length * 4 || value.vector?.length * 4 || 100;
```

**Problem**: Doesn't account for object overhead (~40-80 bytes/entry).

### 31. Workers Array Growth
Workers are terminated but arrays only emptied, not properly cleaned.

### 32. Event Listener Accumulation
File watcher handlers not cleaned up on error paths.

---

## Full Issue Summary Table

| # | Severity | File | Issue |
|---|----------|------|-------|
| 1 | Critical | cache.js:367 | WAL flushWalAsync race |
| 2 | Critical | cache.js:354 | appendWalEntry + compactLog race |
| 3 | Critical | indexer.js:776 | File watcher concurrent indexFile |
| 4 | Critical | indexer.js:495 | indexAll + indexFile overlap |
| 5 | Critical | cache.js:175 | saveDebounced + save interleave |
| 6 | High | gpu-processor.js:50 | Sync fs in async context |
| 7 | High | async-queue.js:80 | Busy-wait spin loop |
| 8 | High | processor.js:150 | Worker error handler leak |
| 9 | High | index.js:140 | No background indexing recovery |
| 10 | High | cache.js:147 | Concurrent save guard incomplete |
| 11 | Medium | cache.js:228 | O(n²) index rebuild |
| 12 | Medium | vector-math.js:20 | Buffer pool race (if used) |
| 13 | Medium | chunker.js:150 | Off-by-one in line numbers |
| 14 | Medium | hybrid-search.js:80 | BM25 index not cleared |
| 15 | Medium | worker.js:30 | No exit on init failure |
| 16 | Medium | hash.js:20 | Hash collision potential |
| 17 | Low | bm25.js | Deprecated function |
| 18 | Low | gpu-processor.js | Magic numbers |
| 19 | Low | cache.js | Hardcoded thresholds |
| 20 | Low | index.js | Null dereference on shutdown |
| 21 | Low | processor.js | Worker error handler pattern |
| 22 | Low | vector-math.js | SIMD check not awaited |
| 23-26 | Low | Various | Minor code smells |
| 27-29 | Windows | Various | Platform-specific |
| 30-32 | Memory | Various | Memory management |

---

*Full analysis generated: 2026-01-01*
*Total issues: 32*
*Codebase version: v2.0.0*
