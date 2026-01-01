# WAL (Write-Ahead Log) Cache Format

> **Status**: ✅ Implemented  
> **Version**: 1.0  
> **Last Updated**: 2026-01-01  
> **Implementation**: [`src/core/cache.js`](../src/core/cache.js)

---

## Overview

The semantic-search-mcp embedding cache uses a **Write-Ahead Log (WAL)** architecture for durability and crash recovery. Changes are first written to an append-only log file before being applied to memory. On startup, the system replays the WAL to reconstruct the latest state.

### Key Benefits

| Benefit | Description |
|---------|-------------|
| **Durability** | Changes survive crashes - replay WAL on restart |
| **Incremental Writes** | Append-only operations (no full rewrites for each change) |
| **Fast Recovery** | Sequential log replay is efficient |
| **Data Integrity** | CRC32 checksums detect corruption |

---

## Architecture

```
┌─────────────────────────────────────────────────────────────────────────┐
│                           Cache System                                   │
├─────────────────────────────────────────────────────────────────────────┤
│                                                                          │
│   ┌──────────────────┐      ┌──────────────────┐                        │
│   │   In-Memory      │      │   Persistent     │                        │
│   │   State          │      │   Storage        │                        │
│   ├──────────────────┤      ├──────────────────┤                        │
│   │ • vectorStore[]  │◄────►│ embeddings.      │  Snapshot (msgpack)    │
│   │ • fileHashes     │      │   msgpack        │                        │
│   │ • fileIndex      │      │                  │                        │
│   └──────────────────┘      │ embeddings.wal   │  WAL (binary)          │
│           ▲                 │                  │                        │
│           │                 │ file-hashes.json │  File hashes           │
│           │                 └──────────────────┘                        │
│           │                          │                                   │
│           │    Replay on startup     │                                   │
│           └──────────────────────────┘                                   │
│                                                                          │
└─────────────────────────────────────────────────────────────────────────┘
```

### File Layout

```
{cacheDirectory}/
├── embeddings.msgpack     # Snapshot: full state (msgpack encoded)
├── embeddings.wal         # WAL: incremental changes (binary)
└── file-hashes.json       # File content hashes (JSON)
```

| File | Format | Purpose |
|------|--------|---------|
| `embeddings.msgpack` | MessagePack | Full vector store snapshot |
| `embeddings.wal` | Binary (see below) | Append-only delta log |
| `file-hashes.json` | JSON | Maps file paths → content hashes |

---

## WAL Entry Binary Format

Each WAL entry is a self-contained binary record with the following structure:

```
┌─────────────────────────────────────────────────────────────────────────┐
│                         WAL Entry Structure                              │
├────────┬───────────┬──────────┬────────────┬──────────┬─────────────────┤
│  Type  │  KeyLen   │   Key    │  DataLen   │   Data   │     CRC32       │
│ 1 byte │  4 bytes  │ N bytes  │  4 bytes   │ M bytes  │    4 bytes      │
│        │  (LE)     │ (UTF-8)  │   (LE)     │(msgpack) │     (LE)        │
└────────┴───────────┴──────────┴────────────┴──────────┴─────────────────┘
         ▲────────────────────────────────────────────────▲
                    CRC32 computed over this range
```

### Field Descriptions

| Field | Size | Encoding | Description |
|-------|------|----------|-------------|
| **Type** | 1 byte | UInt8 | Entry type (see Entry Types below) |
| **KeyLen** | 4 bytes | UInt32LE | Length of Key field in bytes |
| **Key** | KeyLen bytes | UTF-8 | File path string |
| **DataLen** | 4 bytes | UInt32LE | Length of Data field in bytes |
| **Data** | DataLen bytes | MessagePack | Payload (type-specific, may be empty) |
| **CRC32** | 4 bytes | UInt32LE | CRC32 checksum of all preceding bytes |

### Entry Types

```javascript
const WAL_ENTRY_TYPES = {
  ADD_EMBEDDING: 0x01,  // Add a chunk embedding
  DELETE_FILE:   0x02,  // Remove all chunks for a file
  CHECKPOINT:    0x10,  // Marks WAL clear after snapshot
};
```

| Type | Value | Key | Data | Purpose |
|------|-------|-----|------|---------|
| `ADD_EMBEDDING` | `0x01` | File path | Chunk object (msgpack) | Add new embedding chunk |
| `DELETE_FILE` | `0x02` | File path | Empty (0 bytes) | Remove file's embeddings |
| `CHECKPOINT` | `0x10` | Empty | Empty | Mark clean state after snapshot |

---

## Entry Type Details

### ADD_EMBEDDING (0x01)

Adds a new embedding chunk to the vector store.

**Key**: File path (UTF-8 string)

**Data**: MessagePack-encoded chunk object:

```javascript
{
  file: string,           // File path
  startLine: number,      // Chunk start line (1-indexed)
  endLine: number,        // Chunk end line (1-indexed)
  content: string,        // Chunk text content
  vector: Float32Array,   // Embedding vector (384 dimensions for gte-small)
  norm: number,           // Precomputed L2 norm for fast similarity
  symbol?: string         // Optional: symbol name (function, class, etc.)
}
```

### DELETE_FILE (0x02)

Removes all embedding chunks associated with a file.

**Key**: File path (UTF-8 string)

**Data**: Empty (DataLen = 0)

### CHECKPOINT (0x10)

Written after a successful snapshot to mark a clean state.

**Key**: Empty (KeyLen = 0)

**Data**: Empty (DataLen = 0)

---

## Example WAL Entries (Hex Dump)

### Example 1: ADD_EMBEDDING Entry

Adding a chunk from `src/index.js`:

```
Offset    Hex                                              ASCII
--------  -----------------------------------------------  ----------------
00000000  01                                               .                  # Type: ADD_EMBEDDING (0x01)
00000001  0C 00 00 00                                      ....               # KeyLen: 12 (little-endian)
00000005  73 72 63 2F 69 6E 64 65 78 2E 6A 73              src/index.js       # Key: "src/index.js"
00000011  8A 02 00 00                                      ....               # DataLen: 650 bytes
00000015  [... 650 bytes of msgpack-encoded chunk ...]                        # Data: chunk object
0000029F  A7 B3 C4 D2                                      ....               # CRC32: 0xD2C4B3A7
```

**Breakdown:**
- Type: `0x01` = ADD_EMBEDDING
- KeyLen: `0x0000000C` = 12 bytes
- Key: `src/index.js` (12 bytes UTF-8)
- DataLen: `0x0000028A` = 650 bytes
- Data: msgpack-encoded chunk (650 bytes)
- CRC32: `0xD2C4B3A7` (computed over bytes 0-674)

### Example 2: DELETE_FILE Entry

Removing all chunks for `src/old-file.js`:

```
Offset    Hex                                              ASCII
--------  -----------------------------------------------  ----------------
00000000  02                                               .                  # Type: DELETE_FILE (0x02)
00000001  10 00 00 00                                      ....               # KeyLen: 16 (little-endian)
00000005  73 72 63 2F 6F 6C 64 2D 66 69 6C 65 2E 6A 73     src/old-file.js    # Key: "src/old-file.js"
00000015  00 00 00 00                                      ....               # DataLen: 0
00000019  12 34 56 78                                      .4Vx               # CRC32: 0x78563412
```

**Breakdown:**
- Type: `0x02` = DELETE_FILE
- KeyLen: `0x00000010` = 16 bytes
- Key: `src/old-file.js` (16 bytes UTF-8)
- DataLen: `0x00000000` = 0 bytes
- Data: (empty)
- CRC32: `0x78563412`

### Example 3: CHECKPOINT Entry

Written after snapshot to clear WAL:

```
Offset    Hex                                              ASCII
--------  -----------------------------------------------  ----------------
00000000  10                                               .                  # Type: CHECKPOINT (0x10)
00000001  00 00 00 00                                      ....               # KeyLen: 0
00000005  00 00 00 00                                      ....               # DataLen: 0
00000009  AB CD EF 01                                      ....               # CRC32: 0x01EFCDAB
```

**Breakdown:**
- Type: `0x10` = CHECKPOINT
- KeyLen: `0x00000000` = 0 bytes
- Key: (empty)
- DataLen: `0x00000000` = 0 bytes
- Data: (empty)
- CRC32: `0x01EFCDAB`
- **Total size: 13 bytes**

---

## Operations

### Write Path

```
┌──────────────────────────────────────────────────────────────────────────┐
│                          Write Path                                       │
│                                                                           │
│  addToStore(chunk)                  removeFileFromStore(file)             │
│        │                                     │                            │
│        ▼                                     ▼                            │
│  ┌─────────────┐                    ┌─────────────────┐                   │
│  │ Update      │                    │ Update memory   │                   │
│  │ vectorStore │                    │ (mark null,     │                   │
│  │ & fileIndex │                    │  compact, rebuild)                  │
│  └──────┬──────┘                    └────────┬────────┘                   │
│         │                                    │                            │
│         ▼                                    ▼                            │
│  ┌─────────────────────────────────────────────────────────┐              │
│  │              appendWalEntry(type, key, data)            │              │
│  └─────────────────────────────────────────────────────────┘              │
│         │                                                                 │
│         ▼                                                                 │
│  ┌─────────────────────────────────────────────────────────┐              │
│  │              pendingWalWrites.push(buffer)              │              │
│  └─────────────────────────────────────────────────────────┘              │
│         │                                                                 │
│         ▼                                                                 │
│  ┌─────────────────────────────────────────────────────────┐              │
│  │              flushWalAsync() → fs.appendFile()          │              │
│  └─────────────────────────────────────────────────────────┘              │
│                                                                           │
└──────────────────────────────────────────────────────────────────────────┘
```

### Read/Recovery Path

```
┌──────────────────────────────────────────────────────────────────────────┐
│                          Load/Recovery Path                               │
│                                                                           │
│  load()                                                                   │
│    │                                                                      │
│    ├──► Read embeddings.msgpack (snapshot)                               │
│    │         │                                                           │
│    │         ▼                                                           │
│    │    Populate vectorStore[], fileIndex                                │
│    │                                                                      │
│    └──► replayWal()                                                      │
│              │                                                           │
│              ▼                                                           │
│         Read embeddings.wal (sequential)                                 │
│              │                                                           │
│              ▼                                                           │
│         ┌─────────────────────────────────────────┐                      │
│         │ For each entry:                         │                      │
│         │   1. Parse header (type, keyLen, etc.)  │                      │
│         │   2. Validate CRC32                     │                      │
│         │   3. Apply to memory:                   │                      │
│         │      - ADD: push to vectorStore         │                      │
│         │      - DELETE: remove from store        │                      │
│         │      - CHECKPOINT: reset counters       │                      │
│         └─────────────────────────────────────────┘                      │
│                                                                           │
└──────────────────────────────────────────────────────────────────────────┘
```

### Compaction Path

```
┌──────────────────────────────────────────────────────────────────────────┐
│                          Compaction Path                                  │
│                                                                           │
│  Trigger: walSizeBytes >= 10MB OR walEntryCount >= 1000                  │
│                                                                           │
│  compactLog()                                                            │
│       │                                                                  │
│       ├──► flushWalAsync()     # Flush pending writes                    │
│       │                                                                  │
│       └──► save()                                                        │
│               │                                                          │
│               ├──► Write embeddings.msgpack (full snapshot)              │
│               │                                                          │
│               └──► clearWal()                                            │
│                       │                                                  │
│                       ├──► Write CHECKPOINT entry                        │
│                       │                                                  │
│                       └──► Truncate WAL to checkpoint only               │
│                                                                          │
└──────────────────────────────────────────────────────────────────────────┘
```

---

## Auto-Compaction Triggers

The WAL is automatically compacted when either threshold is exceeded:

| Threshold | Value | Rationale |
|-----------|-------|-----------|
| **Size** | 10 MB | Prevents unbounded disk growth |
| **Entry Count** | 1,000 entries | Limits replay time on startup |

```javascript
const WAL_COMPACT_SIZE_THRESHOLD = 10 * 1024 * 1024; // 10MB
const WAL_COMPACT_ENTRY_THRESHOLD = 1000;
```

### Compaction Process

1. **Flush** pending WAL writes to disk
2. **Write** new snapshot (`embeddings.msgpack`)
3. **Clear** WAL (write CHECKPOINT, truncate)
4. **Reset** counters (`walEntryCount`, `walSizeBytes`)

---

## Corruption Handling & Recovery

### CRC32 Validation

Every WAL entry includes a CRC32 checksum computed over all preceding bytes in that entry:

```javascript
// Computed over: Type + KeyLen + Key + DataLen + Data
const crcValue = crc32(entryBuffer.subarray(0, offset));
entryBuffer.writeUInt32LE(crcValue, offset);
```

### Recovery Behavior

During `replayWal()`, the system handles corruption gracefully:

```
┌──────────────────────────────────────────────────────────────────────────┐
│                      Corruption Detection Flow                            │
│                                                                           │
│    Read Entry                                                            │
│        │                                                                 │
│        ▼                                                                 │
│    ┌─────────────────────┐                                               │
│    │ Enough bytes for    │──No──► Log warning, stop replay               │
│    │ minimum entry (13)? │                                               │
│    └─────────┬───────────┘                                               │
│              │ Yes                                                       │
│              ▼                                                           │
│    ┌─────────────────────┐                                               │
│    │ Valid keyLen and    │──No──► Log warning, truncate WAL              │
│    │ dataLen bounds?     │                                               │
│    └─────────┬───────────┘                                               │
│              │ Yes                                                       │
│              ▼                                                           │
│    ┌─────────────────────┐                                               │
│    │ CRC32 matches?      │──No──► Log warning, truncate WAL              │
│    └─────────┬───────────┘                                               │
│              │ Yes                                                       │
│              ▼                                                           │
│    Apply entry to memory                                                 │
│              │                                                           │
│              ▼                                                           │
│    Continue to next entry                                                │
│                                                                           │
└──────────────────────────────────────────────────────────────────────────┘
```

### Recovery Actions

| Condition | Action |
|-----------|--------|
| Truncated entry (incomplete header) | Stop replay, truncate WAL to last valid |
| Invalid bounds (keyLen/dataLen overflow) | Stop replay, truncate WAL to last valid |
| CRC32 mismatch | Stop replay, truncate WAL to last valid |
| Empty/missing WAL | Skip replay (normal case) |

### Truncation

When corruption is detected, the WAL is truncated to the last valid entry:

```javascript
if (lastValidOffset < walData.length && lastValidOffset > 0) {
  await fs.writeFile(this.walPath, walData.subarray(0, lastValidOffset));
  log.info(`WAL truncated to ${lastValidOffset} bytes`);
}
```

This ensures:
- All valid entries before corruption are preserved
- Corrupted bytes are discarded
- System continues operating normally

---

## Performance Characteristics

### Write Performance

| Operation | I/O Pattern | Latency |
|-----------|-------------|---------|
| `addToStore()` | Async append | ~1-5ms (batched) |
| `removeFileFromStore()` | Async append | ~1-5ms (batched) |
| `save()` (snapshot) | Full rewrite | ~50-500ms (size-dependent) |

### Batched Writes

WAL writes are batched via `pendingWalWrites` queue:

```javascript
// Writes accumulate in memory
this.pendingWalWrites.push(entryBuffer);

// Flushed asynchronously (batched)
async flushWalAsync() {
  const writes = this.pendingWalWrites;
  this.pendingWalWrites = [];
  const combined = Buffer.concat(writes);
  await fs.appendFile(this.walPath, combined);
}
```

### Read/Recovery Performance

| Operation | Complexity | Typical Time |
|-----------|------------|--------------|
| Load snapshot | O(n) entries | ~100-500ms |
| Replay WAL | O(m) entries | ~10-100ms |
| Total startup | O(n + m) | ~100-600ms |

Where:
- `n` = entries in snapshot
- `m` = entries in WAL (typically small due to compaction)

### Space Efficiency

| Format | Size | Notes |
|--------|------|-------|
| Snapshot (msgpack) | ~50-80% of JSON | Preserves Float32Array natively |
| WAL entry overhead | 13+ bytes | Type + lengths + CRC32 |
| Vector (384-dim) | 1,536 bytes | 384 × 4 bytes (Float32) |

---

## API Reference

### Core Methods

```javascript
class EmbeddingsCache {
  // === Lifecycle ===
  async load()                    // Load snapshot + replay WAL
  async save()                    // Write snapshot, clear WAL
  async clear()                   // Delete all cache files
  
  // === Store Operations ===
  addToStore(chunk)               // Add chunk + append WAL
  removeFileFromStore(file)       // Remove file chunks + append WAL
  getVectorStore()                // Get in-memory store
  
  // === WAL Operations ===
  appendWalEntry(type, key, data) // Low-level WAL append
  async flushWalAsync()           // Flush pending WAL writes
  async flushWAL()                // Force flush (shutdown)
  async replayWal()               // Replay WAL on startup
  async compactLog()              // Create snapshot, clear WAL
  async clearWal()                // Write checkpoint, truncate
}
```

### WAL Entry Types

```javascript
const WAL_ENTRY_TYPES = {
  ADD_EMBEDDING: 0x01,  // Add embedding chunk
  DELETE_FILE:   0x02,  // Remove file's chunks
  CHECKPOINT:    0x10,  // Clean state marker
};
```

---

## Implementation Notes

### Endianness

All multi-byte integers use **little-endian** (LE) encoding:

```javascript
entryBuffer.writeUInt32LE(keyLen, offset);   // Key length
entryBuffer.writeUInt32LE(dataLen, offset);  // Data length
entryBuffer.writeUInt32LE(crcValue, offset); // CRC32
```

### CRC32 Algorithm

Uses Node.js built-in zlib CRC32:

```javascript
import { crc32 } from "node:zlib";

const crcValue = crc32(entryBuffer.subarray(0, offset));
```

### MessagePack Encoding

Chunk data is encoded using `@msgpack/msgpack`:

```javascript
import { encode, decode } from "@msgpack/msgpack";

// Encoding (write)
const dataBuffer = data ? Buffer.from(encode(data)) : Buffer.alloc(0);

// Decoding (read)
const chunk = decode(dataBuffer);
```

### Float32Array Handling

MessagePack preserves `Float32Array` natively. During replay, vectors are explicitly converted if needed:

```javascript
if (chunk.vector && !(chunk.vector instanceof Float32Array)) {
  chunk.vector = new Float32Array(chunk.vector);
}
```

---

## Migration Notes

### Greenfield Implementation

This is a **greenfield implementation** - no migration from previous formats is required.

### Backward Compatibility

The system includes backward compatibility for the pre-WAL format:

1. **JSON to MessagePack**: On load, if `embeddings.json` exists but `embeddings.msgpack` doesn't, the cache is automatically migrated
2. **WAL is additive**: The WAL system works on top of the existing snapshot format

```javascript
// Migration path (automatic)
if (usedFormat === "json") {
  log.info("Migrating cache to MessagePack format...");
  await this.save();
  await fs.unlink(jsonFile).catch(() => {});
}
```

### Version History

| Version | Format | Notes |
|---------|--------|-------|
| 0.x | JSON | Original format (`embeddings.json`) |
| 1.0 | MessagePack | Binary snapshot (`embeddings.msgpack`) |
| 1.1 | MessagePack + WAL | Current format with WAL durability |

---

## Troubleshooting

### Common Issues

#### WAL file grows too large

**Symptom**: `embeddings.wal` exceeds 10MB without compaction

**Cause**: Compaction is failing or not triggered

**Solution**:
1. Check logs for compaction errors
2. Manually trigger: call `cache.compactLog()`
3. Or clear cache: call `cache.clear()`

#### Corrupted WAL warning on startup

**Symptom**: Log shows "WAL CRC mismatch" or "WAL truncated"

**Cause**: Crash during write, disk error, or file corruption

**Impact**: Entries after corruption point are lost (typically minimal)

**Solution**: System auto-recovers by truncating. No action needed unless repeated.

#### Slow startup

**Symptom**: Load takes >1 second

**Cause**: Large WAL with many entries to replay

**Solution**: Compaction should happen automatically. If not:
```javascript
await cache.compactLog();
```

### Debug Logging

Enable cache logging to diagnose issues:

```javascript
// Logs prefixed with [cache]
import { cacheLog as log } from "../utils/logger.js";

log.info("Message");   // Normal operations
log.warn("Warning");   // Non-fatal issues
log.error("Error");    // Failures
```

---

## Appendix: Complete Entry Size Calculation

### Minimum Entry Size

```
Type (1) + KeyLen (4) + Key (0) + DataLen (4) + Data (0) + CRC32 (4) = 13 bytes
```

### Typical ADD_EMBEDDING Entry

For a file path of 20 chars, chunk content of 500 chars, 384-dim vector:

```
Type:      1 byte
KeyLen:    4 bytes
Key:       20 bytes
DataLen:   4 bytes
Data:      ~2,100 bytes (msgpack overhead + content + vector)
CRC32:     4 bytes
─────────────────────
Total:     ~2,133 bytes per chunk
```

### DELETE_FILE Entry

For a file path of 30 chars:

```
Type:      1 byte
KeyLen:    4 bytes
Key:       30 bytes
DataLen:   4 bytes
Data:      0 bytes
CRC32:     4 bytes
─────────────────────
Total:     43 bytes
```

### CHECKPOINT Entry

```
Type:      1 byte
KeyLen:    4 bytes  (value: 0)
Key:       0 bytes
DataLen:   4 bytes  (value: 0)
Data:      0 bytes
CRC32:     4 bytes
─────────────────────
Total:     13 bytes
```

