# SRP Refactoring Tasks: cache.js & indexer.js

> **Spec**: srp-refactoring  
> **Created**: 2026-01-01  
> **Status**: 🔄 In Progress  
> **Impact**: Better maintainability, testability, separation of concerns  

---

## Progress Summary

| Phase | Tasks | Effort | Status |
|-------|-------|--------|--------|
| Phase 1: WalManager | 0/4 | 2h | ⬜ |
| Phase 2: CacheSerializer | 0/3 | 1h | ⬜ |
| Phase 3: VectorStore | 0/3 | 1h | ⬜ |
| Phase 4: EmbeddingsCache Facade | 0/3 | 1.5h | ⬜ |
| Phase 5: WorkerPool | 0/4 | 2h | ⬜ |
| Phase 6: FileDiscovery | 0/3 | 1h | ⬜ |
| Phase 7: FileChangeDetector | 0/3 | 1h | ⬜ |
| Phase 8: FileWatcher | 0/3 | 1h | ⬜ |
| Phase 9: ProgressReporter | 0/2 | 0.5h | ⬜ |
| Phase 10: CodebaseIndexer Orchestrator | 0/3 | 1.5h | ⬜ |
| **Total** | **0/31** | **12.5h** | **0%** |

---

## Phase 1: WalManager (~250 lines)

**Purpose**: Extract Write-Ahead Log operations from cache.js  
**Target File**: `src/core/wal-manager.js`

- [ ] **T1.1** Create WalManager class with WAL operations
  - File: `src/core/wal-manager.js`
  - Methods: `appendEntry()`, `flush()`, `replay()`, `compact()`, `clear()`
  - Effort: M

- [ ] **T1.2** Move WAL-related code from cache.js
  - Source: `flushWalAsync()`, `flushWAL()`, `clearWal()`, `replayWal()`, `compactLog()`
  - Effort: M

- [ ] **T1.3** Update cache.js to use WalManager instance
  - Change: `this.walManager = new WalManager(this.walPath)`
  - Effort: S

- [ ] **T1.4** Update src/core/index.js exports
  - Add: `export { WalManager } from './wal-manager.js'`
  - Effort: S

---

## Phase 2: CacheSerializer (~100 lines)

**Purpose**: Extract serialization logic (MessagePack/JSON)  
**Target File**: `src/core/cache-serializer.js`

- [ ] **T2.1** Create CacheSerializer class
  - File: `src/core/cache-serializer.js`
  - Methods: `serialize()`, `deserialize()`, `createFastLookup()`
  - Effort: M

- [ ] **T2.2** Move serialization code from cache.js
  - Source: `save()` MessagePack encoding, `load()` decoding logic
  - Effort: S

- [ ] **T2.3** Update cache.js to use CacheSerializer
  - Effort: S

---

## Phase 3: VectorStore (~80 lines)

**Purpose**: Extract in-memory vector storage operations  
**Target File**: `src/core/vector-store.js`

- [ ] **T3.1** Create VectorStore class
  - File: `src/core/vector-store.js`
  - Methods: `get()`, `set()`, `delete()`, `has()`, `getAllVectors()`, `size`
  - Effort: M

- [ ] **T3.2** Move vector operations from cache.js
  - Source: `get()`, `set()`, `delete()` methods + embeddings Map
  - Effort: S

- [ ] **T3.3** Update cache.js to use VectorStore
  - Effort: S

---

## Phase 4: EmbeddingsCache Facade (~150 lines)

**Purpose**: Refactor EmbeddingsCache as thin facade  
**Target File**: `src/core/cache.js` (refactored)

- [ ] **T4.1** Refactor constructor to compose dependencies
  - Create: WalManager, CacheSerializer, VectorStore instances
  - Effort: M

- [ ] **T4.2** Simplify public API as facade methods
  - Keep: `load()`, `save()`, `get()`, `set()`, `delete()`, `clear()`
  - Effort: M

- [ ] **T4.3** Run test suite - verify all tests pass
  - Command: `pnpm test`
  - Effort: S

---

## Phase 5: WorkerPool (~200 lines)

**Purpose**: Extract worker thread lifecycle management  
**Target File**: `src/indexing/worker-pool.js`

- [ ] **T5.1** Create WorkerPool class
  - File: `src/indexing/worker-pool.js`
  - Methods: `initialize()`, `shutdown()`, `submitTask()`, `getStats()`
  - Effort: M

- [ ] **T5.2** Move worker code from indexer.js
  - Source: `initializeWorkers()`, `processChunksWithWorkers()`, worker message handling
  - Effort: M

- [ ] **T5.3** Update indexer.js to use WorkerPool
  - Effort: S

- [ ] **T5.4** Update src/indexing/index.js exports
  - Effort: S

---

## Phase 6: FileDiscovery (~120 lines)

**Purpose**: Extract file discovery with gitignore support  
**Target File**: `src/indexing/file-discovery.js`

- [ ] **T6.1** Create FileDiscovery class
  - File: `src/indexing/file-discovery.js`
  - Methods: `discover()`, `loadIgnorePatterns()`, `shouldIgnore()`
  - Effort: M

- [ ] **T6.2** Move discovery code from indexer.js
  - Source: `discoverFiles()`, glob patterns, ignore handling
  - Effort: M

- [ ] **T6.3** Update indexer.js to use FileDiscovery
  - Effort: S

---

## Phase 7: FileChangeDetector (~100 lines)

**Purpose**: Extract two-phase hash checking logic  
**Target File**: `src/indexing/file-change-detector.js`

- [ ] **T7.1** Create FileChangeDetector class
  - File: `src/indexing/file-change-detector.js`
  - Methods: `preFilter()`, `hasChanged()`, `updateHash()`
  - Effort: M

- [ ] **T7.2** Move change detection from indexer.js
  - Source: `preFilterFiles()`, hash comparison logic
  - Effort: S

- [ ] **T7.3** Update indexer.js to use FileChangeDetector
  - Effort: S

---

## Phase 8: FileWatcher (~100 lines)

**Purpose**: Extract Parcel watcher integration  
**Target File**: `src/indexing/file-watcher.js`

- [ ] **T8.1** Create FileWatcher class
  - File: `src/indexing/file-watcher.js`
  - Methods: `start()`, `stop()`, `onFileChange()`, `debounce()`
  - Effort: M

- [ ] **T8.2** Move watcher code from indexer.js
  - Source: File watching setup, event debouncing
  - Effort: M

- [ ] **T8.3** Update indexer.js to use FileWatcher
  - Effort: S

---

## Phase 9: ProgressReporter (~50 lines)

**Purpose**: Extract MCP progress notifications  
**Target File**: `src/indexing/progress-reporter.js`

- [ ] **T9.1** Create ProgressReporter class
  - File: `src/indexing/progress-reporter.js`
  - Methods: `start()`, `update()`, `complete()`, `error()`
  - Effort: S

- [ ] **T9.2** Move progress code from indexer.js
  - Source: Progress notification sending
  - Effort: S

---

## Phase 10: CodebaseIndexer Orchestrator (~200 lines)

**Purpose**: Refactor CodebaseIndexer as orchestrator  
**Target File**: `src/indexing/indexer.js` (refactored)

- [ ] **T10.1** Refactor constructor to compose dependencies
  - Inject: WorkerPool, FileDiscovery, FileChangeDetector, FileWatcher, ProgressReporter
  - Effort: M

- [ ] **T10.2** Simplify indexAll() as orchestration method
  - Pattern: Coordinate components, handle high-level flow
  - Effort: M

- [ ] **T10.3** Run full test suite - verify all 96 tests pass
  - Command: `pnpm test`
  - Effort: S

---

## Validation Criteria

1. **Tests Pass**: All existing tests must pass after each phase
2. **No Breaking Changes**: Public API unchanged (EmbeddingsCache, CodebaseIndexer)
3. **Line Count**: Target files reduced to ~150-200 lines
4. **Single Responsibility**: Each extracted class has one clear purpose
