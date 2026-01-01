# Code Quality Analysis Report

**Date:** 2026-01-01  
**Project:** semantic-search-mcp  
**Version:** 2.0.0

---

## Table of Contents

1. [Executive Summary](#executive-summary)
2. [Issue Categories](#issue-categories)
   - [Race Conditions (3 issues - HIGH)](#1-race-conditions-3-issues---high)
   - [Async Pattern Issues (3 issues)](#2-async-pattern-issues-3-issues)
   - [Blocking I/O (1 issue - HIGH)](#3-blocking-io-1-issue---high)
   - [Error Handling (4 issues)](#4-error-handling-4-issues)
   - [Input Validation (2 issues)](#5-input-validation-2-issues)
   - [Performance (2 issues)](#6-performance-2-issues)
   - [Security (2 issues)](#7-security-2-issues)
   - [Memory Management (2 issues)](#8-memory-management-2-issues)
   - [Worker Management (2 issues)](#9-worker-management-2-issues)
   - [Configuration (2 issues)](#10-configuration-2-issues)
   - [Test Coverage (2 issues)](#11-test-coverage-2-issues)
3. [Detailed Findings](#detailed-findings)
4. [Priority Action Items](#priority-action-items)

---

## Executive Summary

| Metric | Value |
|--------|-------|
| **Total Issues** | 23 |
| **HIGH Severity** | 5 |
| **MEDIUM Severity** | 9 |
| **LOW Severity** | 9 |

### Critical Hotspots

| File | Issue Count | Primary Concerns |
|------|-------------|------------------|
| `src/core/cache.js` | 5 | Race conditions, empty catch blocks, repeated index rebuilds |
| `src/indexing/indexer.js` | 4 | Worker management, async patterns, error handling |
| `src/search/hybrid-search.js` | 4 | Input validation, security, memory management |
| `src/embedding/gpu-processor.js` | 1 | Blocking synchronous I/O |
| `src/search/bm25.js` | 1 | O(n) removal performance |

### Risk Matrix

```
Impact
  ▲
  │  ███ HIGH: Issues 1-3, 7, 17
  │  ██░ MEDIUM: Issues 4-6, 8-13, 21-23
  │  █░░ LOW: Issues 14-16, 18-20
  └────────────────────────────► Likelihood
```

---

## Issue Categories

### 1. Race Conditions (3 issues - HIGH)

| Issue | Location | Severity |
|-------|----------|----------|
| Issue 1 | `cache.js#L357` | 🔴 HIGH |
| Issue 2 | `cache.js#L365` | 🔴 HIGH |
| Issue 3 | `cache.js#L379` | 🔴 HIGH |

### 2. Async Pattern Issues (3 issues)

| Issue | Location | Severity |
|-------|----------|----------|
| Issue 4 | `index.js#L151` | 🟡 MEDIUM |
| Issue 5 | `indexer.js#L203` | 🟡 MEDIUM |
| Issue 6 | `indexer.js#L854` | 🟡 MEDIUM |

### 3. Blocking I/O (1 issue - HIGH)

| Issue | Location | Severity |
|-------|----------|----------|
| Issue 7 | `gpu-processor.js#L66` | 🔴 HIGH |

### 4. Error Handling (4 issues)

| Issue | Location | Severity |
|-------|----------|----------|
| Issue 8 | `cache.js#L74` | 🟡 MEDIUM |
| Issue 9 | `indexer.js#L218` | 🟡 MEDIUM |
| Issue 16 | Multiple files | 🟢 LOW |

### 5. Input Validation (2 issues)

| Issue | Location | Severity |
|-------|----------|----------|
| Issue 10 | `hybrid-search.js#L59` | 🟡 MEDIUM |
| Issue 11 | `hybrid-search.js#L83` | 🟡 MEDIUM |

### 6. Performance (2 issues)

| Issue | Location | Severity |
|-------|----------|----------|
| Issue 12 | `bm25.js#L170` | 🟡 MEDIUM |
| Issue 13 | `cache.js#L231` | 🟢 LOW |

### 7. Security (2 issues)

| Issue | Location | Severity |
|-------|----------|----------|
| Issue 17 | `hybrid-search.js#L359` | 🔴 HIGH |
| Issue 18 | Multiple files | 🟢 LOW |

### 8. Memory Management (2 issues)

| Issue | Location | Severity |
|-------|----------|----------|
| Issue 21 | `hybrid-search.js#L29` | 🟢 LOW |

### 9. Worker Management (2 issues)

| Issue | Location | Severity |
|-------|----------|----------|
| Issue 22 | `indexer.js#L226` | 🟡 MEDIUM |
| Issue 23 | `worker.js#L72` | 🟢 LOW |

### 10. Configuration (2 issues)

| Issue | Location | Severity |
|-------|----------|----------|
| Issue 14 | `config.json` | 🟢 LOW |
| Issue 15 | `package.json` | 🟢 LOW |

### 11. Test Coverage (2 issues)

| Issue | Location | Severity |
|-------|----------|----------|
| Issue 19 | `test/` | 🟢 LOW |
| Issue 20 | `test/` | 🟢 LOW |

---

## Detailed Findings

---

### Issue 1: Fire-and-Forget WAL Flush

**Severity:** 🔴 HIGH  
**File:** `src/core/cache.js`  
**Line:** ~357 (in `appendWalEntry`)

#### Problematic Code

```javascript
// Queue the write for async flush
this.pendingWalWrites.push(entryBuffer);
this.walEntryCount++;
this.walSizeBytes += entrySize;

// Flush WAL writes asynchronously
this.flushWalAsync();  // ⚠️ Fire-and-forget - no await!
```

#### Root Cause

`flushWalAsync()` is called without `await`, making it fire-and-forget. If multiple `appendWalEntry()` calls happen rapidly, they can interleave and corrupt the WAL file. The buffer swap in `flushWalAsync()` is also not atomic.

#### Impact

- **Data Loss:** Pending writes may be lost on crash before flush completes
- **WAL Corruption:** Interleaved writes can corrupt the append-only log
- **Recovery Failure:** Corrupted WAL prevents proper crash recovery

#### Fix Recommendation

```javascript
// Option 1: Track pending flush promise
async appendWalEntry(type, key, data) {
  // ... existing code ...
  
  this.pendingWalWrites.push(entryBuffer);
  
  // Coalesce flush requests with debounce
  if (!this.flushPromise) {
    this.flushPromise = this.flushWalAsync().finally(() => {
      this.flushPromise = null;
    });
  }
  
  return this.flushPromise; // Allow callers to await if needed
}

// Option 2: Use mutex for serialization
async flushWalAsync() {
  if (this.flushing) return this.flushPromise;
  this.flushing = true;
  
  this.flushPromise = (async () => {
    // ... existing flush logic ...
  })().finally(() => {
    this.flushing = false;
  });
  
  return this.flushPromise;
}
```

---

### Issue 2: WAL Compaction Race

**Severity:** 🔴 HIGH  
**File:** `src/core/cache.js`  
**Line:** ~365 (in `appendWalEntry`)

#### Problematic Code

```javascript
// Check if compaction is needed and not already running
if (!this.isCompacting && 
    (this.walSizeBytes >= WAL_COMPACT_SIZE_THRESHOLD || 
     this.walEntryCount >= WAL_COMPACT_ENTRY_THRESHOLD)) {
  this.isCompacting = true;
  this.compactLog()
    .catch(err => log.warn("WAL compaction failed:", err.message))
    .finally(() => { this.isCompacting = false; });  // ⚠️ Race window
}
```

#### Root Cause

The `isCompacting` flag is set synchronously, but the async `compactLog()` may not complete before more entries are added. Between `isCompacting = true` and `compactLog()` starting, new entries can still be written to the WAL that won't be included in the snapshot.

#### Impact

- **Data Inconsistency:** WAL entries written during compaction window may be lost
- **Duplicate Processing:** Entries may be applied twice after recovery

#### Fix Recommendation

```javascript
// Use a proper async lock pattern
async appendWalEntry(type, key, data) {
  // ... existing code ...
  
  // Check compaction threshold
  if (this.shouldCompact() && !this.compactionPromise) {
    this.compactionPromise = this.safeCompact();
  }
}

async safeCompact() {
  // Wait for pending writes to flush first
  await this.flushWalAsync();
  
  // Now compact with no pending writes
  try {
    await this.compactLog();
  } catch (err) {
    log.warn("WAL compaction failed:", err.message);
  } finally {
    this.compactionPromise = null;
  }
}

shouldCompact() {
  return this.walSizeBytes >= WAL_COMPACT_SIZE_THRESHOLD || 
         this.walEntryCount >= WAL_COMPACT_ENTRY_THRESHOLD;
}
```

---

### Issue 3: Non-Atomic Buffer Swap

**Severity:** 🔴 HIGH  
**File:** `src/core/cache.js`  
**Line:** ~379 (in `flushWalAsync`)

#### Problematic Code

```javascript
async flushWalAsync() {
  if (this.pendingWalWrites.length === 0 || !this.walPath) return;
  
  // Take pending writes
  const writes = this.pendingWalWrites;     // ⚠️ Non-atomic swap
  this.pendingWalWrites = [];               // ⚠️ New writes can arrive here
  
  try {
    await fs.mkdir(this.config.cacheDirectory, { recursive: true });
    const combined = Buffer.concat(writes);
    await fs.appendFile(this.walPath, combined);
  } catch (error) {
    // ... error handling ...
  }
}
```

#### Root Cause

Between `const writes = this.pendingWalWrites` and `this.pendingWalWrites = []`, another call to `appendWalEntry` could push to the array. The JavaScript event loop is single-threaded, but async operations yield, creating race windows.

#### Impact

- **Lost Writes:** New entries pushed during the swap are lost
- **WAL Corruption:** Partial entries if another flush starts

#### Fix Recommendation

```javascript
async flushWalAsync() {
  // Atomic swap using splice
  const writes = this.pendingWalWrites.splice(0);
  if (writes.length === 0 || !this.walPath) return;
  
  try {
    await fs.mkdir(this.config.cacheDirectory, { recursive: true });
    const combined = Buffer.concat(writes);
    await fs.appendFile(this.walPath, combined);
  } catch (error) {
    if (error.code !== 'ENOENT') {
      log.warn("Failed to flush WAL:", error.message);
      // Re-queue at front to preserve order
      this.pendingWalWrites.unshift(...writes);
    }
  }
}
```

---

### Issue 4: Fire-and-Forget Indexing

**Severity:** 🟡 MEDIUM  
**File:** `src/index.js`  
**Line:** ~151

#### Problematic Code

```javascript
// Start indexing in background (non-blocking)
indexer.indexAll().then(() => {
  if (config.watchFiles) {
    indexer.setupFileWatcher();
  }
}).catch(err => {
  serverLog.error(`Background indexing failed: ${err.message}`);
});
```

#### Root Cause

The indexing promise is fire-and-forget. While the catch handler logs errors, there's no mechanism to:
1. Notify clients that indexing failed
2. Retry failed indexing
3. Track indexing state for graceful shutdown

#### Impact

- **Silent Failures:** Users may not realize indexing failed
- **Stale Results:** Searches return outdated/empty results
- **Shutdown Issues:** Ongoing indexing may be interrupted

#### Fix Recommendation

```javascript
// Track indexing state globally
let indexingPromise = null;

// Start indexing with proper tracking
indexingPromise = indexer.indexAll()
  .then(() => {
    if (config.watchFiles) {
      indexer.setupFileWatcher();
    }
    serverLog.info('Background indexing complete');
  })
  .catch(err => {
    serverLog.error(`Background indexing failed: ${err.message}`);
    // Notify via MCP notification
    server.sendNotification?.('indexing/error', { 
      message: err.message 
    });
  })
  .finally(() => {
    indexingPromise = null;
  });

// In graceful shutdown
async function gracefulShutdown(signal) {
  if (indexingPromise) {
    serverLog.info('Waiting for indexing to complete...');
    await indexingPromise.catch(() => {}); // Wait but ignore errors
  }
  // ... rest of shutdown
}
```

---

### Issue 5: Worker Listener Leak

**Severity:** 🟡 MEDIUM  
**File:** `src/indexing/indexer.js`  
**Line:** ~203

#### Problematic Code

```javascript
const handler = (msg) => {
  if (msg.batchId === batchId) {
    clearTimeout(timeout);
    worker.off("message", handler);  // ✓ Removes handler on success
    if (msg.type === "results") {
      resolve(msg.results);
    } else if (msg.type === "error") {
      log.info(`Worker ${i} error: ${msg.error}`);
      resolve([]);
    }
  }
};

// Handle worker crash
const errorHandler = (err) => {
  clearTimeout(timeout);
  worker.off("message", handler);
  log.info(`Worker ${i} crashed: ${err.message}`);
  resolve([]);
};
worker.once("error", errorHandler);  // ⚠️ Not removed on success

worker.on("message", handler);
```

#### Root Cause

The `errorHandler` is registered with `once()` but is never removed if the batch succeeds. If many batches are processed, the worker accumulates orphaned error handlers that never fire but consume memory.

#### Impact

- **Memory Leak:** Each batch adds an error handler that's never cleaned up
- **Performance Degradation:** Many listeners slow down event emission

#### Fix Recommendation

```javascript
const handler = (msg) => {
  if (msg.batchId === batchId) {
    clearTimeout(timeout);
    worker.off("message", handler);
    worker.off("error", errorHandler);  // ✅ Clean up error handler too
    if (msg.type === "results") {
      resolve(msg.results);
    } else if (msg.type === "error") {
      log.info(`Worker ${i} error: ${msg.error}`);
      resolve([]);
    }
  }
};

const errorHandler = (err) => {
  clearTimeout(timeout);
  worker.off("message", handler);
  worker.off("error", errorHandler);  // ✅ Self-cleanup
  log.info(`Worker ${i} crashed: ${err.message}`);
  resolve([]);
};

worker.on("error", errorHandler);  // Use on() instead of once()
worker.on("message", handler);
```

---

### Issue 6: File Watcher Error Handling

**Severity:** 🟡 MEDIUM  
**File:** `src/indexing/indexer.js`  
**Line:** ~854

#### Problematic Code

```javascript
watcher.subscribe(this.config.searchDirectory, (err, events) => {
  if (err) {
    log.error(`File watcher error: ${err.message}`);
    return;  // ⚠️ Error swallowed, no recovery
  }
  
  for (const event of events) {
    // ... handle events ...
  }
}, {
  ignore: this.config.excludePatterns || []
}).then(subscription => {
  this.watcher = subscription;
  log.info("File watcher enabled for incremental indexing");
}).catch(err => {
  log.error(`Failed to start file watcher: ${err.message}`);
  // ⚠️ No retry, no notification to user
});
```

#### Root Cause

File watcher errors are logged but not recovered from. If the watcher fails (e.g., too many files, permissions), incremental indexing silently stops working.

#### Impact

- **Silent Degradation:** Users don't know incremental indexing is broken
- **Stale Index:** Code changes aren't reflected in search results

#### Fix Recommendation

```javascript
async setupFileWatcher(retryCount = 0) {
  const MAX_RETRIES = 3;
  const RETRY_DELAY = 5000;
  
  try {
    const subscription = await watcher.subscribe(
      this.config.searchDirectory, 
      (err, events) => {
        if (err) {
          log.error(`File watcher error: ${err.message}`);
          // Attempt recovery
          this.restartFileWatcher();
          return;
        }
        // ... handle events ...
      },
      { ignore: this.config.excludePatterns || [] }
    );
    
    this.watcher = subscription;
    log.info("File watcher enabled for incremental indexing");
    
  } catch (err) {
    log.error(`Failed to start file watcher: ${err.message}`);
    
    if (retryCount < MAX_RETRIES) {
      log.info(`Retrying file watcher in ${RETRY_DELAY}ms (attempt ${retryCount + 1}/${MAX_RETRIES})`);
      setTimeout(() => this.setupFileWatcher(retryCount + 1), RETRY_DELAY);
    } else {
      log.error('File watcher permanently failed - incremental indexing disabled');
      // Optionally notify via MCP
    }
  }
}

async restartFileWatcher() {
  if (this.watcher) {
    await this.watcher.unsubscribe().catch(() => {});
    this.watcher = null;
  }
  this.setupFileWatcher();
}
```

---

### Issue 7: Sync fs in GPU Init

**Severity:** 🔴 HIGH  
**File:** `src/embedding/gpu-processor.js`  
**Line:** ~66

#### Problematic Code

```javascript
getPipelineOptions() {
  const sessionOptions = {
    graphOptimizationLevel: 'all',
    executionMode: 'sequential',
    enableMemPattern: false,
  };

  if (this.config.cacheDirectory) {
    try {
      const fs = require('fs');  // ⚠️ Synchronous require
      // Ensure directory exists synchronously (called once during init)
      fs.mkdirSync(this.config.cacheDirectory, { recursive: true });  // ⚠️ BLOCKING!
      sessionOptions.optimizedModelFilePath = path.join(
        this.config.cacheDirectory,
        `model_optimized_${this.device}_${this.dtype}.onnx`
      );
    } catch (err) {
      // Silently skip if directory creation fails
    }
  }
  
  return {
    device: this.device,
    // ...
  };
}
```

#### Root Cause

`fs.mkdirSync()` is a blocking synchronous call. While the comment says "called once during init," this blocks the Node.js event loop, preventing any other operations during initialization.

#### Impact

- **Event Loop Blocking:** All other async operations are blocked
- **Server Unresponsive:** MCP server can't handle requests during GPU init
- **Poor User Experience:** Noticeable delay/freeze during startup

#### Fix Recommendation

```javascript
// Option 1: Pre-create directory in async initialize()
async initialize() {
  // Create cache directory first (async)
  if (this.config.cacheDirectory) {
    try {
      await fs.mkdir(this.config.cacheDirectory, { recursive: true });
      this.optimizedModelPath = path.join(
        this.config.cacheDirectory,
        `model_optimized_${this.device}_${this.dtype}.onnx`
      );
    } catch (err) {
      // Directory creation failed, will skip optimization
    }
  }
  
  // Now call parent initialize which uses getPipelineOptions
  await super.initialize();
}

getPipelineOptions() {
  const sessionOptions = {
    graphOptimizationLevel: 'all',
    executionMode: 'sequential',
    enableMemPattern: false,
  };

  // Use pre-created path if available
  if (this.optimizedModelPath) {
    sessionOptions.optimizedModelFilePath = this.optimizedModelPath;
  }
  
  return {
    device: this.device,
    device_id: this.deviceId,
    dtype: this.dtype,
    session_options: sessionOptions,
  };
}
```

---

### Issue 8: Empty Catch Blocks

**Severity:** 🟡 MEDIUM  
**File:** `src/core/cache.js`  
**Line:** ~74

#### Problematic Code

```javascript
// Try MessagePack first (faster)
try {
  const msgpackData = await fs.readFile(msgpackFile);
  rawVectorStore = decode(msgpackData);
  usedFormat = "msgpack";
} catch {
  // Fall back to JSON
  try {
    const jsonData = await fs.readFile(jsonFile, "utf-8");
    rawVectorStore = JSON.parse(jsonData);
    usedFormat = "json";
  } catch {
    // No cache exists  ⚠️ Silent - what if it's a parse error?
  }
}
```

#### Root Cause

Empty catch blocks swallow all errors, including unexpected ones like:
- Corrupt MessagePack data
- Invalid JSON syntax
- Permission denied (not "file not found")

#### Impact

- **Hidden Bugs:** Corruption errors are silently ignored
- **Debugging Difficulty:** No clues when cache loading fails unexpectedly

#### Fix Recommendation

```javascript
// Try MessagePack first (faster)
try {
  const msgpackData = await fs.readFile(msgpackFile);
  rawVectorStore = decode(msgpackData);
  usedFormat = "msgpack";
} catch (err) {
  if (err.code !== 'ENOENT') {
    log.warn(`Failed to load MessagePack cache: ${err.message}`);
  }
  
  // Fall back to JSON
  try {
    const jsonData = await fs.readFile(jsonFile, "utf-8");
    rawVectorStore = JSON.parse(jsonData);
    usedFormat = "json";
  } catch (jsonErr) {
    if (jsonErr.code !== 'ENOENT') {
      log.warn(`Failed to load JSON cache: ${jsonErr.message}`);
    }
    // No cache exists - this is expected on first run
  }
}
```

---

### Issue 9: Worker Error → Empty Result

**Severity:** 🟡 MEDIUM  
**File:** `src/indexing/indexer.js`  
**Line:** ~218

#### Problematic Code

```javascript
const errorHandler = (err) => {
  clearTimeout(timeout);
  worker.off("message", handler);
  log.info(`Worker ${i} crashed: ${err.message}`);
  resolve([]);  // ⚠️ Returns empty array, pretends success
};
```

#### Root Cause

When a worker crashes, the code resolves with an empty array instead of rejecting. While this enables the fallback mechanism, it also means:
1. The crashed worker is still in the `workers` array
2. Future batches may be sent to a dead worker
3. No distinction between "timeout" and "crash"

#### Impact

- **Zombie Workers:** Dead workers receive work forever
- **Performance Degradation:** Repeated failures + retries
- **Obscured Root Cause:** Hard to diagnose worker crashes

#### Fix Recommendation

```javascript
const errorHandler = (err) => {
  clearTimeout(timeout);
  worker.off("message", handler);
  
  // Mark worker as unhealthy
  this.workerHealth.set(worker, 'crashed');
  
  log.warn(`Worker ${i} crashed: ${err.message}`);
  
  // Return with metadata for intelligent retry
  resolve({ 
    failed: true, 
    reason: 'crash', 
    error: err.message,
    workerId: i 
  });
};

// In processChunksWithWorkers, filter out unhealthy workers
const healthyWorkers = this.workers.filter(w => 
  this.workerHealth.get(w) !== 'crashed'
);
```

---

### Issue 10: No Query Length Limit

**Severity:** 🟡 MEDIUM  
**File:** `src/search/hybrid-search.js`  
**Line:** ~59

#### Problematic Code

```javascript
async search(query, maxResults, options = {}) {
  const startTime = Date.now();
  
  // Input validation
  if (!query || typeof query !== 'string' || !query.trim()) {
    return {
      results: [],
      message: "Please provide a search query.",
      diagnostics: null
    };
  }
  
  // ⚠️ No length validation - query can be gigabytes
  
  // Clamp maxResults to reasonable bounds
  const max = Math.min(Math.max(1, maxResults || this.config.maxResults || 10), 100);
```

#### Root Cause

There's no validation on the query string length. A malicious or accidental extremely long query could:
1. Cause OOM when computing embeddings
2. Slow down tokenization and BM25 scoring
3. Create huge cache entries

#### Impact

- **DoS Vulnerability:** Large queries can crash the server
- **Memory Exhaustion:** Embedding a 10MB string
- **Cache Pollution:** Huge queries fill the query cache

#### Fix Recommendation

```javascript
async search(query, maxResults, options = {}) {
  const startTime = Date.now();
  const MAX_QUERY_LENGTH = 10000; // Characters
  
  // Input validation
  if (!query || typeof query !== 'string' || !query.trim()) {
    return {
      results: [],
      message: "Please provide a search query.",
      diagnostics: null
    };
  }
  
  // Length validation
  if (query.length > MAX_QUERY_LENGTH) {
    return {
      results: [],
      message: `Query too long (${query.length} chars). Maximum is ${MAX_QUERY_LENGTH} characters.`,
      diagnostics: null
    };
  }
  
  // ...rest of search
}
```

---

### Issue 11: fileTypes Not Validated

**Severity:** 🟡 MEDIUM  
**File:** `src/search/hybrid-search.js`  
**Line:** ~83

#### Problematic Code

```javascript
// === Optional file type filtering ===
let searchableStore = vectorStore;
let filteredCount = 0;

if (options.fileTypes && options.fileTypes.length > 0) {
  const allowedExts = new Set(options.fileTypes.map(ext => 
    ext.startsWith('.') ? ext : `.${ext}`  // ⚠️ No validation
  ));
  searchableStore = vectorStore.filter(chunk => {
    const ext = path.extname(chunk.file);
    return allowedExts.has(ext);
  });
  filteredCount = vectorStore.length - searchableStore.length;
}
```

#### Root Cause

`fileTypes` is used directly without validation:
1. No type checking (could be objects, numbers, etc.)
2. No length limit on array size
3. No sanitization of extension values

#### Impact

- **Type Errors:** Passing non-strings causes crashes
- **DoS:** Array with millions of elements slows filtering
- **Unexpected Behavior:** Special characters in extensions

#### Fix Recommendation

```javascript
// === Optional file type filtering ===
let searchableStore = vectorStore;
let filteredCount = 0;

if (options.fileTypes && Array.isArray(options.fileTypes) && options.fileTypes.length > 0) {
  // Validate and sanitize fileTypes
  const MAX_FILE_TYPES = 50;
  const validTypes = options.fileTypes
    .slice(0, MAX_FILE_TYPES)  // Limit array size
    .filter(ext => typeof ext === 'string' && ext.length <= 20)  // Type + length check
    .map(ext => {
      // Sanitize: only alphanumeric
      const clean = ext.replace(/[^a-zA-Z0-9]/g, '');
      return clean.startsWith('.') ? clean : `.${clean}`;
    });
  
  if (validTypes.length > 0) {
    const allowedExts = new Set(validTypes);
    searchableStore = vectorStore.filter(chunk => {
      const ext = path.extname(chunk.file);
      return allowedExts.has(ext);
    });
    filteredCount = vectorStore.length - searchableStore.length;
  }
}
```

---

### Issue 12: O(n) removeDocument

**Severity:** 🟡 MEDIUM  
**File:** `src/search/bm25.js`  
**Line:** ~170

#### Problematic Code

```javascript
removeDocument(originalIndex) {
  const docIdx = this.documents.findIndex(d => d.originalIndex === originalIndex);  // ⚠️ O(n)
  if (docIdx === -1) return false;
  
  const doc = this.documents[docIdx];
  
  // Update document frequency...
  
  // Remove from documents array
  this.documents.splice(docIdx, 1);  // ⚠️ O(n) splice
  
  return true;
}
```

#### Root Cause

`findIndex()` iterates through all documents, and `splice()` shifts all subsequent elements. For codebases with 100k+ chunks, this becomes a bottleneck during incremental updates.

#### Impact

- **Slow Incremental Updates:** Each file change triggers O(n) operations
- **UI Freezes:** Large deletions block event loop
- **Scalability Limit:** Performance degrades linearly with codebase size

#### Fix Recommendation

```javascript
// Add index map for O(1) lookup
constructor(k1 = 1.5, b = 0.75) {
  // ... existing ...
  this.indexToDocIdx = new Map();  // originalIndex -> documents array index
}

index(documents) {
  // ... existing indexing ...
  this.indexToDocIdx.clear();
  for (let i = 0; i < this.documents.length; i++) {
    this.indexToDocIdx.set(this.documents[i].originalIndex, i);
  }
}

removeDocument(originalIndex) {
  const docIdx = this.indexToDocIdx.get(originalIndex);  // O(1)
  if (docIdx === undefined) return false;
  
  const doc = this.documents[docIdx];
  
  // Update document frequency...
  
  // Swap-and-pop removal: O(1) instead of O(n)
  const lastDoc = this.documents[this.documents.length - 1];
  this.documents[docIdx] = lastDoc;
  this.documents.pop();
  
  // Update index map
  this.indexToDocIdx.delete(originalIndex);
  if (lastDoc.originalIndex !== originalIndex) {
    this.indexToDocIdx.set(lastDoc.originalIndex, docIdx);
  }
  
  return true;
}
```

---

### Issue 13: Repeated Index Rebuild

**Severity:** 🟢 LOW  
**File:** `src/core/cache.js`  
**Line:** ~231 (in `removeFileFromStore`)

#### Problematic Code

```javascript
removeFileFromStore(file) {
  const indices = this.fileIndex.get(file);
  if (!indices || indices.size === 0) return;
  
  // Mark chunks for removal
  for (const idx of indices) {
    this.vectorStore[idx] = null;
  }
  
  // Compact the store
  this.vectorStore = this.vectorStore.filter(chunk => chunk !== null);  // O(n)
  this.fileIndex.delete(file);
  
  // Rebuild index after compaction (indices changed)
  this.rebuildFileIndex();  // ⚠️ O(n) - called for every file removal!
}
```

#### Root Cause

When multiple files are deleted (e.g., `git checkout` to different branch), each deletion triggers a full `rebuildFileIndex()`. For N files deleted, this is O(N × M) where M is total chunks.

#### Impact

- **Slow Bulk Deletes:** Deleting 100 files rebuilds index 100 times
- **Event Loop Blocking:** Large index rebuilds are synchronous

#### Fix Recommendation

```javascript
// Batch removals with debounced rebuild
removeFileFromStore(file) {
  const indices = this.fileIndex.get(file);
  if (!indices || indices.size === 0) return;
  
  // Mark chunks for removal
  for (const idx of indices) {
    this.vectorStore[idx] = null;
  }
  this.fileIndex.delete(file);
  
  // Debounce the compaction
  this.scheduleCompaction();
}

scheduleCompaction() {
  if (this.compactionTimer) return;
  
  this.compactionTimer = setTimeout(() => {
    this.compactionTimer = null;
    this.compactVectorStore();
  }, 100);  // Batch removals within 100ms
}

compactVectorStore() {
  this.vectorStore = this.vectorStore.filter(chunk => chunk !== null);
  this.rebuildFileIndex();
}
```

---

### Issue 14: batchSize Naming Confusion

**Severity:** 🟢 LOW  
**File:** `config.json`

#### Problematic Code

```json
{
  "chunkSize": 25,
  "chunkOverlap": 5,
  "batchSize": 128,
  "embeddingBatchSize": ...,
}
```

#### Root Cause

`batchSize` in config.json is ambiguous:
- Is it for chunking? (chunkSize exists)
- Is it for embedding batches? (embeddingBatchSize exists in gpu-processor)
- Is it for file processing batches?

The code doesn't seem to use `batchSize` consistently.

#### Impact

- **Configuration Confusion:** Users don't know what it controls
- **Potential Bugs:** Different code paths may interpret it differently

#### Fix Recommendation

```json
{
  "chunkSize": 25,
  "chunkOverlap": 5,
  "embeddingBatchSize": 128,
  "_comment_batchSize": "Renamed to embeddingBatchSize for clarity"
}
```

Update all references in code to use `embeddingBatchSize` consistently.

---

### Issue 15: Unused glob Dependency

**Severity:** 🟢 LOW  
**File:** `package.json`

#### Problematic Code

```json
{
  "dependencies": {
    "@huggingface/transformers": "^3.0.0",
    "@modelcontextprotocol/sdk": "^1.0.4",
    "@msgpack/msgpack": "^3.1.3",
    "@parcel/watcher": "^2.5.1",
    "fdir": "^6.5.0",
    "glob": "^10.3.10",  // ⚠️ Not used - fdir is used instead
    "ignore": "^7.0.5",
    // ...
  }
}
```

#### Root Cause

The codebase uses `fdir` for file discovery (faster), but `glob` is still listed as a dependency. Grep search shows no imports of `glob`.

#### Impact

- **Unnecessary Dependency:** Increases install size
- **Maintenance Burden:** Must update unused dependency
- **Supply Chain Risk:** More dependencies = more attack surface

#### Fix Recommendation

```bash
npm uninstall glob
```

Or if needed for backwards compatibility, move to devDependencies or add a comment explaining its purpose.

---

### Issue 16: Inconsistent Error Types

**Severity:** 🟢 LOW  
**File:** Multiple files

#### Problematic Code

```javascript
// In cache.js
throw error;  // Re-throws native Error

// In indexer.js
throw new Error(`Worker init timeout`);  // String message only

// In hybrid-search.js
return { results: [], message: "No code has been indexed yet..." };  // Returns message, no throw
```

#### Root Cause

Error handling is inconsistent across modules:
- Some throw native Errors
- Some throw with just message strings
- Some return error messages in response objects
- No custom error classes for categorization

#### Impact

- **Debugging Difficulty:** Can't easily identify error source
- **Inconsistent Handling:** Callers must handle multiple error patterns
- **Missing Context:** Stack traces lost when re-throwing

#### Fix Recommendation

```javascript
// Create error types in src/utils/errors.js
export class SemanticSearchError extends Error {
  constructor(message, code, cause) {
    super(message);
    this.name = 'SemanticSearchError';
    this.code = code;
    this.cause = cause;
  }
}

export class CacheError extends SemanticSearchError {
  constructor(message, cause) {
    super(message, 'CACHE_ERROR', cause);
    this.name = 'CacheError';
  }
}

export class IndexError extends SemanticSearchError {
  constructor(message, cause) {
    super(message, 'INDEX_ERROR', cause);
    this.name = 'IndexError';
  }
}

// Usage
throw new CacheError('Failed to load cache', originalError);
```

---

### Issue 17: Path Traversal Risk

**Severity:** 🔴 HIGH  
**File:** `src/search/hybrid-search.js`  
**Line:** ~359 (in `formatResults`)

#### Problematic Code

```javascript
formatResults(results, diagnostics = null) {
  // ...
  output += results.map((r, idx) => {
    const relPath = path.relative(this.config.searchDirectory, r.file);  // ⚠️ Path from cache
    // ...
    return `**File:** \`${relPath}\`\n`;  // ⚠️ Displayed to user
  }).join("\n");
}
```

#### Root Cause

File paths come from the cache, which could be manipulated if:
1. Cache file is tampered with
2. Malicious file names are indexed
3. Symlinks point outside search directory

The `path.relative()` doesn't prevent path traversal - it just computes relative paths.

#### Impact

- **Information Disclosure:** Could reveal file paths outside project
- **Symlink Attacks:** `../../etc/passwd` in results
- **XSS Risk:** If displayed in HTML without escaping

#### Fix Recommendation

```javascript
formatResults(results, diagnostics = null) {
  // ...
  output += results.map((r, idx) => {
    // Validate file is within search directory
    const absPath = path.resolve(r.file);
    const searchDir = path.resolve(this.config.searchDirectory);
    
    if (!absPath.startsWith(searchDir + path.sep)) {
      log.warn(`Skipping result outside search directory: ${r.file}`);
      return null;  // Skip this result
    }
    
    const relPath = path.relative(searchDir, absPath);
    
    // Sanitize for display
    const safePath = relPath.replace(/[<>&"']/g, '');
    
    return `**File:** \`${safePath}\`\n`;
  }).filter(Boolean).join("\n");
}
```

---

### Issue 18: No maxResults Config Limit

**Severity:** 🟢 LOW  
**File:** Multiple files

#### Problematic Code

```javascript
// In hybrid-search.js
const max = Math.min(Math.max(1, maxResults || this.config.maxResults || 10), 100);

// But in tool definition (index.js)
{
  maxResults: { 
    type: "number", 
    description: "Maximum results to return", 
    default: config?.maxResults || 10 
  }
  // ⚠️ No maximum constraint in schema
}
```

#### Root Cause

While the search function clamps `maxResults` to 100, the MCP tool schema doesn't advertise this limit. Users can request `maxResults: 10000` and only get 100, which is confusing.

#### Impact

- **User Confusion:** Expected 10000 results, got 100
- **Inconsistent API:** Schema doesn't match behavior

#### Fix Recommendation

```javascript
// In tool registration
{
  maxResults: { 
    type: "number", 
    description: "Maximum results to return (1-100)", 
    default: config?.maxResults || 10,
    minimum: 1,
    maximum: 100  // Document the actual limit
  }
}
```

---

### Issue 19: No WAL Tests

**Severity:** 🟢 LOW  
**File:** `test/`

#### Observation

The test directory contains:
- `clear-cache.test.js`
- `embedding-model.test.js`
- `hybrid-search.test.js`
- `index-codebase.test.js`
- `integration.test.js`
- `tokenizer.test.js`

But no tests for:
- WAL append/replay
- WAL corruption recovery
- WAL compaction
- Race condition scenarios

#### Impact

- **Regression Risk:** Changes to WAL code aren't caught
- **Reliability Unknown:** No verification of crash recovery
- **Maintenance Difficulty:** Refactoring is risky

#### Fix Recommendation

Create `test/wal.test.js`:

```javascript
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { EmbeddingsCache } from '../src/core/cache.js';
import fs from 'fs/promises';
import path from 'path';

describe('WAL (Write-Ahead Log)', () => {
  let cache;
  let testDir;
  
  beforeEach(async () => {
    testDir = path.join(os.tmpdir(), `wal-test-${Date.now()}`);
    cache = new EmbeddingsCache({
      enableCache: true,
      cacheDirectory: testDir,
      fileExtensions: ['js']
    });
  });
  
  afterEach(async () => {
    await fs.rm(testDir, { recursive: true, force: true });
  });
  
  it('should replay WAL entries after restart', async () => {
    // Add entries
    cache.addToStore({ file: 'test.js', content: 'test', vector: new Float32Array([1,2,3]) });
    await cache.flushWAL();
    
    // Create new cache (simulates restart)
    const cache2 = new EmbeddingsCache({ ...cache.config });
    await cache2.load();
    
    expect(cache2.getVectorStore().length).toBe(1);
  });
  
  it('should recover from corrupted WAL', async () => {
    // Write valid entry then corrupt
    // ...
  });
  
  it('should handle concurrent appends', async () => {
    // ...
  });
});
```

---

### Issue 20: No GPU Tests

**Severity:** 🟢 LOW  
**File:** `test/`

#### Observation

No tests exist for GPU-specific code paths:
- `GpuEmbeddingProcessor` initialization
- Batch size calibration
- DirectML/WebGPU backends
- GPU memory management

#### Impact

- **Platform Bugs:** GPU-specific issues go unnoticed
- **Regression Risk:** Optimization changes break GPU path
- **CI Coverage Gaps:** Only CPU path tested

#### Fix Recommendation

Create `test/gpu-processor.test.js`:

```javascript
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { GpuEmbeddingProcessor } from '../src/embedding/gpu-processor.js';
import { detectDevice } from '../src/embedding/detector.js';

describe('GpuEmbeddingProcessor', () => {
  let gpu;
  
  beforeAll(async () => {
    const device = await detectDevice();
    if (device === 'cpu') {
      console.log('Skipping GPU tests - no GPU available');
      return;
    }
    
    gpu = new GpuEmbeddingProcessor({
      device,
      embeddingModel: 'Xenova/e5-small-v2',
      cacheDirectory: './test-cache'
    });
    await gpu.initialize();
  });
  
  afterAll(async () => {
    await gpu?.dispose?.();
  });
  
  it('should calibrate batch size', async function() {
    if (!gpu) this.skip();
    expect(gpu.batchSize).toBeGreaterThan(0);
  });
  
  it('should process batches', async function() {
    if (!gpu) this.skip();
    const results = await gpu.embedBatch(['test code', 'more code']);
    expect(results).toHaveLength(2);
  });
});
```

---

### Issue 21: QueryCache Size Calculation

**Severity:** 🟢 LOW  
**File:** `src/search/hybrid-search.js`  
**Line:** ~29

#### Problematic Code

```javascript
this.queryCache = new LRUCache({
  max: config.queryCacheSize || 1000,
  maxSize: 50 * 1024 * 1024,
  sizeCalculation: (value) => {
    // Estimate size based on embedding length
    return value.embedding?.length * 4 || value.vector?.length * 4 || 100;
    // ⚠️ Uses 'embedding' but stores 'vector'
  },
  ttl: 1000 * 60 * 60,
  allowStale: true,
  updateAgeOnGet: true
});
```

#### Root Cause

The `sizeCalculation` checks for `value.embedding` but the cache stores objects with `value.vector`. This is likely a copy-paste error or API change.

#### Impact

- **Inaccurate Size Tracking:** Always falls back to `value.vector?.length * 4 || 100`
- **Unused Code Path:** `embedding` check never matches

#### Fix Recommendation

```javascript
sizeCalculation: (value) => {
  // Calculate actual memory footprint
  const vectorBytes = value.vector?.length * 4 || 0;  // Float32 = 4 bytes
  const overhead = 50;  // Object overhead estimate
  return vectorBytes + overhead;
},
```

---

### Issue 22: Crashed Worker Kept in Pool

**Severity:** 🟡 MEDIUM  
**File:** `src/indexing/indexer.js`  
**Line:** ~226

#### Problematic Code

```javascript
// Handle worker crash
const errorHandler = (err) => {
  clearTimeout(timeout);
  worker.off("message", handler);
  log.info(`Worker ${i} crashed: ${err.message}`);
  resolve([]);  // ⚠️ Worker stays in this.workers array!
};
worker.once("error", errorHandler);
```

#### Root Cause

When a worker crashes, its error is logged but it remains in `this.workers`. Subsequent batches are still distributed to this dead worker, causing repeated failures.

#### Impact

- **Repeated Failures:** Dead worker keeps receiving work
- **Performance Loss:** Every batch has guaranteed failures
- **Resource Waste:** Fallback processor overloaded

#### Fix Recommendation

```javascript
// Track worker health
constructor() {
  // ...
  this.workerHealth = new Map();  // worker -> 'healthy' | 'crashed'
}

// In processChunksWithWorkers
async processChunksWithWorkers(allChunks) {
  // Filter to healthy workers only
  const activeWorkers = this.workers.filter(w => 
    this.workerHealth.get(w) !== 'crashed'
  );
  
  if (activeWorkers.length === 0) {
    return this.processor.processChunks(allChunks);
  }
  
  // ... distribute to activeWorkers ...
  
  const errorHandler = (err) => {
    // Mark as crashed
    this.workerHealth.set(worker, 'crashed');
    
    // Optional: Try to restart worker
    this.restartWorker(i);
    
    resolve([]);
  };
}

async restartWorker(index) {
  try {
    const oldWorker = this.workers[index];
    oldWorker.terminate();
    
    // Create new worker
    const worker = new Worker(workerPath, { workerData: {...} });
    await new Promise(resolve => worker.once('message', resolve));
    
    this.workers[index] = worker;
    this.workerHealth.set(worker, 'healthy');
    log.info(`Worker ${index} restarted`);
  } catch (err) {
    log.error(`Failed to restart worker ${index}: ${err.message}`);
  }
}
```

---

### Issue 23: Worker No Dispose

**Severity:** 🟢 LOW  
**File:** `src/embedding/worker.js`  
**Line:** ~72

#### Problematic Code

```javascript
// Listen for messages from main thread
parentPort.on("message", async (message) => {
  if (message.type === "process") {
    // ...process chunks...
  } else if (message.type === "shutdown") {
    process.exit(0);  // ⚠️ Abrupt exit, no cleanup
  }
});
```

#### Root Cause

When shutdown is requested, the worker calls `process.exit(0)` immediately without:
1. Flushing pending work
2. Releasing model resources
3. Notifying parent of clean shutdown

#### Impact

- **Resource Leaks:** GPU/memory not properly released
- **Lost Work:** In-progress embeddings discarded
- **Shutdown Delay:** Parent waits for timeout instead of acknowledgment

#### Fix Recommendation

```javascript
let embedder = null;
let isShuttingDown = false;

parentPort.on("message", async (message) => {
  if (message.type === "process") {
    if (isShuttingDown) {
      parentPort.postMessage({ 
        type: "error", 
        error: "Worker shutting down",
        batchId: message.batchId 
      });
      return;
    }
    // ...process chunks...
    
  } else if (message.type === "shutdown") {
    isShuttingDown = true;
    
    // Clean up resources
    try {
      if (embedder?.dispose) {
        await embedder.dispose();
      }
      embedder = null;
      
      // Notify clean shutdown
      parentPort.postMessage({ type: "shutdown_complete" });
    } catch (err) {
      parentPort.postMessage({ type: "shutdown_error", error: err.message });
    }
    
    // Give time for message to send
    setTimeout(() => process.exit(0), 100);
  }
});
```

---

## Priority Action Items

### Immediate (Critical - Fix This Week)

| Priority | Issue | Effort | Risk if Unfixed |
|----------|-------|--------|-----------------|
| 1 | Issue 1: Fire-and-forget WAL flush | 2h | Data loss on crash |
| 2 | Issue 2: WAL compaction race | 2h | Data corruption |
| 3 | Issue 3: Non-atomic buffer swap | 1h | Lost writes |
| 4 | Issue 7: Sync fs in GPU init | 1h | Server freeze |
| 5 | Issue 17: Path traversal risk | 1h | Security breach |

### Short Term (This Sprint)

| Priority | Issue | Effort | Risk if Unfixed |
|----------|-------|--------|-----------------|
| 6 | Issue 10: No query length limit | 30m | DoS vulnerability |
| 7 | Issue 22: Crashed worker kept | 2h | Performance degradation |
| 8 | Issue 5: Worker listener leak | 1h | Memory leak |
| 9 | Issue 9: Worker error handling | 1h | Silent failures |
| 10 | Issue 6: File watcher errors | 1h | Stale index |

### Medium Term (Next Sprint)

| Priority | Issue | Effort | Risk if Unfixed |
|----------|-------|--------|-----------------|
| 11 | Issue 12: O(n) removeDocument | 3h | Scalability limit |
| 12 | Issue 8: Empty catch blocks | 1h | Hidden bugs |
| 13 | Issue 11: fileTypes validation | 1h | Type errors |
| 14 | Issue 4: Fire-and-forget indexing | 2h | Silent failures |
| 15 | Issue 19: No WAL tests | 4h | Regression risk |

### Low Priority (Backlog)

| Priority | Issue | Effort | Risk if Unfixed |
|----------|-------|--------|-----------------|
| 16 | Issue 13: Repeated index rebuild | 2h | Slow bulk deletes |
| 17 | Issue 16: Inconsistent error types | 4h | Maintenance burden |
| 18 | Issue 20: No GPU tests | 4h | Platform bugs |
| 19 | Issue 21: QueryCache size calc | 15m | Minor inefficiency |
| 20 | Issue 23: Worker no dispose | 1h | Resource leaks |
| 21 | Issue 14: batchSize naming | 30m | Configuration confusion |
| 22 | Issue 15: Unused glob dep | 10m | Bloat |
| 23 | Issue 18: No maxResults limit | 30m | User confusion |

---

## Summary

This analysis identified **23 issues** across **11 categories**, with the most critical being **race conditions in the WAL system** and **blocking I/O during GPU initialization**. 

The estimated total remediation effort is **approximately 30-35 developer hours**, with the highest-priority items requiring about **8 hours** to address.

Focusing on the top 5 critical issues first will significantly improve system reliability and prevent data loss scenarios.

---

*Generated by Code Quality Analysis Tool - 2026-01-01*
