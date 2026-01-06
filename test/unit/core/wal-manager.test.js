/**
 * Unit tests for WalManager
 * 
 * Tests Write-Ahead Log operations with:
 * - Append operations (ADD_EMBEDDING, DELETE_FILE, CHECKPOINT)
 * - Flush scheduling and batching
 * - Replay with integrity verification
 * - Corruption handling and truncation
 * - CRC32 validation
 * - Compaction triggering
 * - Edge cases and error conditions
 * 
 * @module test/unit/core/wal-manager.test
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { WalManager, WAL_ENTRY_TYPES } from "../../../src/core/wal-manager.js";
import { crc32 } from "node:zlib";
import { encode, decode } from "@msgpack/msgpack";

// Mock fs/promises
vi.mock("fs/promises", () => ({
  default: {
    mkdir: vi.fn().mockResolvedValue(undefined),
    appendFile: vi.fn().mockResolvedValue(undefined),
    writeFile: vi.fn().mockResolvedValue(undefined),
    readFile: vi.fn().mockResolvedValue(Buffer.alloc(0))
  }
}));

// Mock logger to avoid noise in tests
vi.mock("../../../src/utils/logger.js", () => ({
  cacheLog: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
    success: vi.fn(),
    phase: vi.fn(),
    startTimer: vi.fn(),
    endTimer: vi.fn()
  },
  createLogger: () => ({
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
    success: vi.fn(),
    phase: vi.fn(),
    startTimer: vi.fn(),
    endTimer: vi.fn()
  })
}));

// Import mocked fs after vi.mock
import fs from "fs/promises";
import { cacheLog } from "../../../src/utils/logger.js";

// Helper to create a mock chunk
function createChunk(file, id = 1) {
  return {
    file,
    id: `${file}-chunk-${id}`,
    text: `content of chunk ${id} from ${file}`,
    vector: new Float32Array([0.1, 0.2, 0.3, 0.4]),
    norm: 0.5477,
    startLine: id * 10,
    endLine: id * 10 + 9
  };
}

// Helper to create a valid WAL entry buffer
function createWalEntry(type, key, data = null) {
  const keyBuffer = Buffer.from(key, "utf-8");
  const keyLen = keyBuffer.length;
  const dataBuffer = data ? Buffer.from(encode(data)) : Buffer.alloc(0);
  const dataLen = dataBuffer.length;
  
  const entrySize = 1 + 4 + keyLen + 4 + dataLen + 4;
  const entryBuffer = Buffer.alloc(entrySize);
  
  let offset = 0;
  entryBuffer.writeUInt8(type, offset);
  offset += 1;
  entryBuffer.writeUInt32LE(keyLen, offset);
  offset += 4;
  keyBuffer.copy(entryBuffer, offset);
  offset += keyLen;
  entryBuffer.writeUInt32LE(dataLen, offset);
  offset += 4;
  if (dataLen > 0) {
    dataBuffer.copy(entryBuffer, offset);
    offset += dataLen;
  }
  const crcValue = crc32(entryBuffer.subarray(0, offset));
  entryBuffer.writeUInt32LE(crcValue, offset);
  
  return entryBuffer;
}

// Helper to create a mock vector store
function createMockVectorStore() {
  return {
    addDirect: vi.fn(),
    removeFileDirect: vi.fn()
  };
}

// Run tests sequentially to avoid shared state issues
describe("WalManager", { sequential: true }, () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  // ==========================================================================
  // Constructor Tests
  // ==========================================================================

  describe("constructor", () => {
    it("initializes with given paths", () => {
      const wal = new WalManager("/cache/wal.bin", "/cache");
      expect(wal.walPath).toBe("/cache/wal.bin");
      expect(wal.cacheDirectory).toBe("/cache");
      expect(wal.walEntryCount).toBe(0);
      expect(wal.walSizeBytes).toBe(0);
      expect(wal.pendingWalWrites).toEqual([]);
      expect(wal.flushTimer).toBeNull();
      expect(wal.flushDelayMs).toBe(0);
      expect(wal.isCacheDirectoryEnsured).toBe(false);
      expect(wal.flushPromise).toBeNull();
      expect(wal.compactionPromise).toBeNull();
      expect(wal.onCompactionNeeded).toBeNull();
    });

    it("handles null/undefined paths gracefully", () => {
      const wal = new WalManager(null, null);
      expect(wal.walPath).toBeNull();
      expect(wal.cacheDirectory).toBeNull();
    });
  });

  // ==========================================================================
  // WAL_ENTRY_TYPES Tests
  // ==========================================================================

  describe("WAL_ENTRY_TYPES", () => {
    it("exports correct entry type values", () => {
      expect(WAL_ENTRY_TYPES.ADD_EMBEDDING).toBe(0x01);
      expect(WAL_ENTRY_TYPES.DELETE_FILE).toBe(0x02);
      expect(WAL_ENTRY_TYPES.CHECKPOINT).toBe(0x10);
    });
  });

  // ==========================================================================
  // append() Tests
  // ==========================================================================

  describe("append", () => {
    it("queues ADD_EMBEDDING entry to pending writes", () => {
      const wal = new WalManager("/cache/wal.bin", "/cache");
      const chunk = createChunk("test.js");
      
      wal.append(WAL_ENTRY_TYPES.ADD_EMBEDDING, "test.js", chunk);
      
      expect(wal.pendingWalWrites.length).toBe(1);
      expect(wal.walEntryCount).toBe(1);
      expect(wal.walSizeBytes).toBeGreaterThan(0);
    });

    it("queues DELETE_FILE entry with null data", () => {
      const wal = new WalManager("/cache/wal.bin", "/cache");
      
      wal.append(WAL_ENTRY_TYPES.DELETE_FILE, "deleted.js", null);
      
      expect(wal.pendingWalWrites.length).toBe(1);
      expect(wal.walEntryCount).toBe(1);
    });

    it("creates correctly formatted entry buffer", () => {
      const wal = new WalManager("/cache/wal.bin", "/cache");
      const chunk = { text: "hello" };
      
      wal.append(WAL_ENTRY_TYPES.ADD_EMBEDDING, "test.js", chunk);
      
      const entry = wal.pendingWalWrites[0];
      
      // Verify entry structure
      let offset = 0;
      const type = entry.readUInt8(offset);
      offset += 1;
      expect(type).toBe(WAL_ENTRY_TYPES.ADD_EMBEDDING);
      
      const keyLen = entry.readUInt32LE(offset);
      offset += 4;
      expect(keyLen).toBe(7); // "test.js".length
      
      const key = entry.subarray(offset, offset + keyLen).toString("utf-8");
      offset += keyLen;
      expect(key).toBe("test.js");
      
      const dataLen = entry.readUInt32LE(offset);
      offset += 4;
      expect(dataLen).toBeGreaterThan(0);
      
      // Skip data
      offset += dataLen;
      
      // Verify CRC32
      const storedCrc = entry.readUInt32LE(offset);
      const computedCrc = crc32(entry.subarray(0, offset));
      expect(storedCrc).toBe(computedCrc);
    });

    it("schedules flush after append", () => {
      const wal = new WalManager("/cache/wal.bin", "/cache");
      
      wal.append(WAL_ENTRY_TYPES.ADD_EMBEDDING, "test.js", { text: "data" });
      
      expect(wal.flushTimer).not.toBeNull();
    });

    it("does nothing when walPath is null", () => {
      const wal = new WalManager(null, "/cache");
      
      wal.append(WAL_ENTRY_TYPES.ADD_EMBEDDING, "test.js", { text: "data" });
      
      expect(wal.pendingWalWrites.length).toBe(0);
      expect(wal.flushTimer).toBeNull();
    });

    it("handles append errors gracefully", () => {
      const wal = new WalManager("/cache/wal.bin", "/cache");
      
      // Append with circular reference to trigger encoding error
      const circular = {};
      circular.self = circular;
      
      // Should not throw
      wal.append(WAL_ENTRY_TYPES.ADD_EMBEDDING, "test.js", circular);
      
      expect(cacheLog.warn).toHaveBeenCalled();
    });

    it("batches multiple appends into pending writes", () => {
      const wal = new WalManager("/cache/wal.bin", "/cache");
      
      wal.append(WAL_ENTRY_TYPES.ADD_EMBEDDING, "a.js", { text: "a" });
      wal.append(WAL_ENTRY_TYPES.ADD_EMBEDDING, "b.js", { text: "b" });
      wal.append(WAL_ENTRY_TYPES.DELETE_FILE, "c.js", null);
      
      expect(wal.pendingWalWrites.length).toBe(3);
      expect(wal.walEntryCount).toBe(3);
    });
  });

  // ==========================================================================
  // needsCompaction() Tests
  // ==========================================================================

  describe("needsCompaction", () => {
    it("returns false when below thresholds", () => {
      const wal = new WalManager("/cache/wal.bin", "/cache");
      wal.walSizeBytes = 1000;
      wal.walEntryCount = 100;
      
      expect(wal.needsCompaction()).toBe(false);
    });

    it("returns true when size threshold exceeded", () => {
      const wal = new WalManager("/cache/wal.bin", "/cache");
      wal.walSizeBytes = 10 * 1024 * 1024; // 10MB
      
      expect(wal.needsCompaction()).toBe(true);
    });

    it("returns true when entry count threshold exceeded", () => {
      const wal = new WalManager("/cache/wal.bin", "/cache");
      wal.walEntryCount = 1000;
      
      expect(wal.needsCompaction()).toBe(true);
    });
  });

  // ==========================================================================
  // Compaction Triggering Tests
  // ==========================================================================

  describe("compaction triggering", () => {
    it("triggers onCompactionNeeded when thresholds exceeded", async () => {
      const wal = new WalManager("/cache/wal.bin", "/cache");
      const compactionFn = vi.fn().mockResolvedValue(undefined);
      wal.onCompactionNeeded = compactionFn;
      
      // Force thresholds to be exceeded
      wal.walEntryCount = 999;
      wal.walSizeBytes = 999;
      
      wal.append(WAL_ENTRY_TYPES.ADD_EMBEDDING, "test.js", { text: "data" });
      
      // Wait for compaction promise to settle
      await vi.runAllTimersAsync();
      
      expect(compactionFn).toHaveBeenCalled();
    });

    it("prevents concurrent compaction via promise pattern", async () => {
      const wal = new WalManager("/cache/wal.bin", "/cache");
      let compactionCalls = 0;
      const compactionFn = vi.fn().mockImplementation(async () => {
        compactionCalls++;
        await new Promise(r => setTimeout(r, 100));
      });
      wal.onCompactionNeeded = compactionFn;
      
      // Force thresholds to be exceeded
      wal.walEntryCount = 999;
      
      // First append triggers compaction
      wal.append(WAL_ENTRY_TYPES.ADD_EMBEDDING, "a.js", { text: "a" });
      
      // Second append should not trigger another compaction
      wal.append(WAL_ENTRY_TYPES.ADD_EMBEDDING, "b.js", { text: "b" });
      
      await vi.runAllTimersAsync();
      
      expect(compactionFn).toHaveBeenCalledTimes(1);
    });

    it("handles compaction errors gracefully", async () => {
      const wal = new WalManager("/cache/wal.bin", "/cache");
      wal.onCompactionNeeded = vi.fn().mockRejectedValue(new Error("Compaction failed"));
      wal.walEntryCount = 999;
      
      wal.append(WAL_ENTRY_TYPES.ADD_EMBEDDING, "test.js", { text: "data" });
      
      await vi.runAllTimersAsync();
      
      expect(cacheLog.warn).toHaveBeenCalledWith("WAL compaction failed:", "Compaction failed");
      expect(wal.compactionPromise).toBeNull();
    });
  });

  // ==========================================================================
  // flush() Tests
  // ==========================================================================

  describe("flush", () => {
    it("writes pending entries to WAL file", async () => {
      const wal = new WalManager("/cache/wal.bin", "/cache");
      
      wal.append(WAL_ENTRY_TYPES.ADD_EMBEDDING, "test.js", { text: "data" });
      
      await wal.flush();
      
      expect(fs.mkdir).toHaveBeenCalledWith("/cache", { recursive: true });
      expect(fs.appendFile).toHaveBeenCalledWith("/cache/wal.bin", expect.any(Buffer));
    });

    it("clears pending writes after successful flush", async () => {
      const wal = new WalManager("/cache/wal.bin", "/cache");
      
      wal.append(WAL_ENTRY_TYPES.ADD_EMBEDDING, "test.js", { text: "data" });
      expect(wal.pendingWalWrites.length).toBe(1);
      
      await wal.flush();
      
      expect(wal.pendingWalWrites.length).toBe(0);
    });

    it("cancels scheduled flush when flushing manually", async () => {
      const wal = new WalManager("/cache/wal.bin", "/cache");
      
      wal.append(WAL_ENTRY_TYPES.ADD_EMBEDDING, "test.js", { text: "data" });
      expect(wal.flushTimer).not.toBeNull();
      
      await wal.flush();
      
      expect(wal.flushTimer).toBeNull();
    });

    it("does nothing when walPath is null", async () => {
      const wal = new WalManager(null, "/cache");
      
      await wal.flush();
      
      expect(fs.appendFile).not.toHaveBeenCalled();
    });

    it("does nothing when no pending writes", async () => {
      const wal = new WalManager("/cache/wal.bin", "/cache");
      
      await wal.flush();
      
      expect(fs.appendFile).not.toHaveBeenCalled();
    });

    it("combines multiple pending writes into single append", async () => {
      const wal = new WalManager("/cache/wal.bin", "/cache");
      
      wal.append(WAL_ENTRY_TYPES.ADD_EMBEDDING, "a.js", { text: "a" });
      wal.append(WAL_ENTRY_TYPES.ADD_EMBEDDING, "b.js", { text: "b" });
      
      await wal.flush();
      
      // Should be called once with combined buffer
      expect(fs.appendFile).toHaveBeenCalledTimes(1);
    });

    it("re-queues writes on failure", async () => {
      fs.appendFile.mockRejectedValueOnce(new Error("Write failed"));
      
      const wal = new WalManager("/cache/wal.bin", "/cache");
      
      wal.append(WAL_ENTRY_TYPES.ADD_EMBEDDING, "test.js", { text: "data" });
      
      await wal.flush();
      
      expect(wal.pendingWalWrites.length).toBe(1);
      expect(cacheLog.warn).toHaveBeenCalledWith("Failed to flush WAL:", "Write failed");
    });

    it("resets directory ensured state on ENOENT error", async () => {
      const error = new Error("Directory not found");
      error.code = "ENOENT";
      fs.appendFile.mockRejectedValueOnce(error);
      
      const wal = new WalManager("/cache/wal.bin", "/cache");
      wal.isCacheDirectoryEnsured = true;
      
      wal.append(WAL_ENTRY_TYPES.ADD_EMBEDDING, "test.js", { text: "data" });
      
      await wal.flush();
      
      expect(wal.isCacheDirectoryEnsured).toBe(false);
      expect(wal.cacheDirectoryEnsurePromise).toBeNull();
    });

    it("uses single-flight pattern for concurrent flushes", async () => {
      const wal = new WalManager("/cache/wal.bin", "/cache");
      
      wal.append(WAL_ENTRY_TYPES.ADD_EMBEDDING, "test.js", { text: "data" });
      
      // Start two concurrent flushes
      const flush1 = wal.flush();
      const flush2 = wal.flush();
      
      await Promise.all([flush1, flush2]);
      
      // Should only append once
      expect(fs.appendFile).toHaveBeenCalledTimes(1);
    });

    it("handles writes arriving during flush", async () => {
      let flushCount = 0;
      fs.appendFile.mockImplementation(async () => {
        flushCount++;
        // Simulate slow write
        await new Promise(r => setTimeout(r, 10));
      });
      
      const wal = new WalManager("/cache/wal.bin", "/cache");
      
      wal.append(WAL_ENTRY_TYPES.ADD_EMBEDDING, "a.js", { text: "a" });
      
      const flushPromise = wal.flush();
      
      // Add more writes while flushing
      wal.append(WAL_ENTRY_TYPES.ADD_EMBEDDING, "b.js", { text: "b" });
      
      await vi.runAllTimersAsync();
      await flushPromise;
      
      // Should have handled both writes
      expect(wal.pendingWalWrites.length).toBe(0);
    });
  });

  // ==========================================================================
  // clear() Tests
  // ==========================================================================

  describe("clear", () => {
    it("flushes pending writes before clearing", async () => {
      const wal = new WalManager("/cache/wal.bin", "/cache");
      
      wal.append(WAL_ENTRY_TYPES.ADD_EMBEDDING, "test.js", { text: "data" });
      
      // Advance timers since append schedules a flush
      const clearPromise = wal.clear();
      await vi.runAllTimersAsync();
      await clearPromise;
      
      expect(fs.appendFile).toHaveBeenCalled();
    });

    it("writes CHECKPOINT marker to WAL file", async () => {
      const wal = new WalManager("/cache/wal.bin", "/cache");
      
      await wal.clear();
      
      expect(fs.writeFile).toHaveBeenCalledWith("/cache/wal.bin", expect.any(Buffer));
      
      // Verify the checkpoint buffer structure
      const checkpointBuffer = fs.writeFile.mock.calls[0][1];
      const type = checkpointBuffer.readUInt8(0);
      expect(type).toBe(WAL_ENTRY_TYPES.CHECKPOINT);
    });

    it("resets counters after clearing", async () => {
      const wal = new WalManager("/cache/wal.bin", "/cache");
      wal.walEntryCount = 100;
      wal.walSizeBytes = 50000;
      
      await wal.clear();
      
      expect(wal.walEntryCount).toBe(0);
      expect(wal.walSizeBytes).toBe(0);
    });

    it("resets directory ensured state", async () => {
      const wal = new WalManager("/cache/wal.bin", "/cache");
      wal.isCacheDirectoryEnsured = true;
      
      await wal.clear();
      
      expect(wal.isCacheDirectoryEnsured).toBe(false);
      expect(wal.cacheDirectoryEnsurePromise).toBeNull();
    });

    it("cancels scheduled flush before clearing", async () => {
      const wal = new WalManager("/cache/wal.bin", "/cache");
      
      wal.append(WAL_ENTRY_TYPES.ADD_EMBEDDING, "test.js", { text: "data" });
      expect(wal.flushTimer).not.toBeNull();
      
      const clearPromise = wal.clear();
      await vi.runAllTimersAsync();
      await clearPromise;
      
      expect(wal.flushTimer).toBeNull();
    });

    it("does nothing when walPath is null", async () => {
      const wal = new WalManager(null, "/cache");
      
      await wal.clear();
      
      expect(fs.writeFile).not.toHaveBeenCalled();
    });

    it("handles clear errors gracefully", async () => {
      fs.writeFile.mockRejectedValueOnce(new Error("Clear failed"));
      
      const wal = new WalManager("/cache/wal.bin", "/cache");
      
      await wal.clear();
      
      expect(cacheLog.warn).toHaveBeenCalledWith("Failed to clear WAL:", "Clear failed");
    });

    it("logs success message after clearing", async () => {
      const wal = new WalManager("/cache/wal.bin", "/cache");
      
      await wal.clear();
      
      expect(cacheLog.info).toHaveBeenCalledWith("WAL cleared after snapshot");
    });
  });

  // ==========================================================================
  // replay() Tests
  // ==========================================================================

  describe("replay", () => {
    it("returns 0 when walPath is null", async () => {
      const wal = new WalManager(null, "/cache");
      const vectorStore = createMockVectorStore();
      
      const result = await wal.replay(vectorStore);
      
      expect(result).toBe(0);
    });

    it("returns 0 when WAL file is empty", async () => {
      fs.readFile.mockResolvedValueOnce(Buffer.alloc(0));
      
      const wal = new WalManager("/cache/wal.bin", "/cache");
      const vectorStore = createMockVectorStore();
      
      const result = await wal.replay(vectorStore);
      
      expect(result).toBe(0);
    });

    it("returns 0 when WAL file does not exist", async () => {
      fs.readFile.mockResolvedValueOnce(null);
      
      const wal = new WalManager("/cache/wal.bin", "/cache");
      const vectorStore = createMockVectorStore();
      
      const result = await wal.replay(vectorStore);
      
      expect(result).toBe(0);
    });

    it("replays ADD_EMBEDDING entries", async () => {
      const chunk = { text: "hello", vector: [0.1, 0.2], norm: 0.5 };
      const entry = createWalEntry(WAL_ENTRY_TYPES.ADD_EMBEDDING, "test.js", chunk);
      fs.readFile.mockResolvedValueOnce(entry);
      
      const wal = new WalManager("/cache/wal.bin", "/cache");
      const vectorStore = createMockVectorStore();
      
      const result = await wal.replay(vectorStore);
      
      expect(result).toBe(1);
      expect(vectorStore.addDirect).toHaveBeenCalledTimes(1);
      expect(vectorStore.addDirect).toHaveBeenCalledWith(expect.objectContaining({ text: "hello" }));
    });

    it("replays DELETE_FILE entries", async () => {
      const entry = createWalEntry(WAL_ENTRY_TYPES.DELETE_FILE, "deleted.js", null);
      fs.readFile.mockResolvedValueOnce(entry);
      
      const wal = new WalManager("/cache/wal.bin", "/cache");
      const vectorStore = createMockVectorStore();
      
      const result = await wal.replay(vectorStore);
      
      expect(result).toBe(1);
      expect(vectorStore.removeFileDirect).toHaveBeenCalledWith("deleted.js");
    });

    it("replays CHECKPOINT entries without incrementing count", async () => {
      const entry = createWalEntry(WAL_ENTRY_TYPES.CHECKPOINT, "", null);
      fs.readFile.mockResolvedValueOnce(entry);
      
      const wal = new WalManager("/cache/wal.bin", "/cache");
      const vectorStore = createMockVectorStore();
      
      const result = await wal.replay(vectorStore);
      
      expect(result).toBe(0);
      expect(vectorStore.addDirect).not.toHaveBeenCalled();
      expect(vectorStore.removeFileDirect).not.toHaveBeenCalled();
    });

    it("replays multiple entries in sequence", async () => {
      const entry1 = createWalEntry(WAL_ENTRY_TYPES.ADD_EMBEDDING, "a.js", { text: "a" });
      const entry2 = createWalEntry(WAL_ENTRY_TYPES.ADD_EMBEDDING, "b.js", { text: "b" });
      const entry3 = createWalEntry(WAL_ENTRY_TYPES.DELETE_FILE, "c.js", null);
      const combined = Buffer.concat([entry1, entry2, entry3]);
      fs.readFile.mockResolvedValueOnce(combined);
      
      const wal = new WalManager("/cache/wal.bin", "/cache");
      const vectorStore = createMockVectorStore();
      
      const result = await wal.replay(vectorStore);
      
      expect(result).toBe(3);
      expect(vectorStore.addDirect).toHaveBeenCalledTimes(2);
      expect(vectorStore.removeFileDirect).toHaveBeenCalledTimes(1);
    });

    it("converts vector array to Float32Array during replay", async () => {
      // Create chunk with regular array instead of Float32Array
      const chunk = { text: "hello", vector: [0.1, 0.2, 0.3], norm: undefined };
      const entry = createWalEntry(WAL_ENTRY_TYPES.ADD_EMBEDDING, "test.js", chunk);
      fs.readFile.mockResolvedValueOnce(entry);
      
      const wal = new WalManager("/cache/wal.bin", "/cache");
      const vectorStore = createMockVectorStore();
      
      await wal.replay(vectorStore);
      
      const addedChunk = vectorStore.addDirect.mock.calls[0][0];
      expect(addedChunk.vector).toBeInstanceOf(Float32Array);
    });

    it("recomputes norm if missing during replay", async () => {
      const chunk = { text: "hello", vector: [0.6, 0.8] }; // norm should be 1.0
      const entry = createWalEntry(WAL_ENTRY_TYPES.ADD_EMBEDDING, "test.js", chunk);
      fs.readFile.mockResolvedValueOnce(entry);
      
      const wal = new WalManager("/cache/wal.bin", "/cache");
      const vectorStore = createMockVectorStore();
      
      await wal.replay(vectorStore);
      
      const addedChunk = vectorStore.addDirect.mock.calls[0][0];
      expect(addedChunk.norm).toBeDefined();
      expect(typeof addedChunk.norm).toBe("number");
    });

    it("updates WAL state after successful replay", async () => {
      const entry = createWalEntry(WAL_ENTRY_TYPES.ADD_EMBEDDING, "test.js", { text: "data" });
      fs.readFile.mockResolvedValueOnce(entry);
      
      const wal = new WalManager("/cache/wal.bin", "/cache");
      const vectorStore = createMockVectorStore();
      
      await wal.replay(vectorStore);
      
      expect(wal.walEntryCount).toBe(1);
      expect(wal.walSizeBytes).toBeGreaterThan(0);
    });

    it("logs info message after replay", async () => {
      const entry = createWalEntry(WAL_ENTRY_TYPES.ADD_EMBEDDING, "test.js", { text: "data" });
      fs.readFile.mockResolvedValueOnce(entry);
      
      const wal = new WalManager("/cache/wal.bin", "/cache");
      const vectorStore = createMockVectorStore();
      
      await wal.replay(vectorStore);
      
      expect(cacheLog.info).toHaveBeenCalledWith("Replayed 1 WAL entries");
    });
  });

  // ==========================================================================
  // Corruption Handling Tests
  // ==========================================================================

  describe("corruption handling", () => {
    it("detects CRC32 mismatch and truncates", async () => {
      const entry = createWalEntry(WAL_ENTRY_TYPES.ADD_EMBEDDING, "test.js", { text: "data" });
      // Corrupt the CRC at the end
      entry[entry.length - 1] = 0xFF;
      fs.readFile.mockResolvedValueOnce(entry);
      
      const wal = new WalManager("/cache/wal.bin", "/cache");
      const vectorStore = createMockVectorStore();
      
      const result = await wal.replay(vectorStore);
      
      expect(result).toBe(0);
      expect(cacheLog.warn).toHaveBeenCalledWith(expect.stringContaining("CRC mismatch"));
    });

    it("detects truncated entry and stops replay", async () => {
      const entry = createWalEntry(WAL_ENTRY_TYPES.ADD_EMBEDDING, "test.js", { text: "data" });
      // Truncate the entry
      const truncated = entry.subarray(0, 10);
      fs.readFile.mockResolvedValueOnce(truncated);
      
      const wal = new WalManager("/cache/wal.bin", "/cache");
      const vectorStore = createMockVectorStore();
      
      const result = await wal.replay(vectorStore);
      
      expect(result).toBe(0);
      expect(cacheLog.warn).toHaveBeenCalledWith(expect.stringContaining("truncated"));
    });

    it("handles corrupted key length gracefully", async () => {
      const buffer = Buffer.alloc(20);
      buffer.writeUInt8(WAL_ENTRY_TYPES.ADD_EMBEDDING, 0);
      buffer.writeUInt32LE(10000, 1); // Invalid key length
      fs.readFile.mockResolvedValueOnce(buffer);
      
      const wal = new WalManager("/cache/wal.bin", "/cache");
      const vectorStore = createMockVectorStore();
      
      const result = await wal.replay(vectorStore);
      
      expect(result).toBe(0);
      expect(cacheLog.warn).toHaveBeenCalledWith(expect.stringContaining("corrupted"));
    });

    it("handles corrupted data length gracefully", async () => {
      const buffer = Buffer.alloc(30);
      let offset = 0;
      buffer.writeUInt8(WAL_ENTRY_TYPES.ADD_EMBEDDING, offset);
      offset += 1;
      buffer.writeUInt32LE(4, offset); // keyLen = 4
      offset += 4;
      Buffer.from("test").copy(buffer, offset);
      offset += 4;
      buffer.writeUInt32LE(100000, offset); // Invalid data length
      fs.readFile.mockResolvedValueOnce(buffer);
      
      const wal = new WalManager("/cache/wal.bin", "/cache");
      const vectorStore = createMockVectorStore();
      
      const result = await wal.replay(vectorStore);
      
      expect(result).toBe(0);
    });

    it("truncates WAL file after corruption detection", async () => {
      // Create valid entry followed by corrupted entry
      const validEntry = createWalEntry(WAL_ENTRY_TYPES.ADD_EMBEDDING, "valid.js", { text: "valid" });
      const corruptEntry = Buffer.alloc(20);
      corruptEntry.writeUInt8(WAL_ENTRY_TYPES.ADD_EMBEDDING, 0);
      corruptEntry.writeUInt32LE(10000, 1); // Invalid key length
      
      const combined = Buffer.concat([validEntry, corruptEntry]);
      fs.readFile.mockResolvedValueOnce(combined);
      
      const wal = new WalManager("/cache/wal.bin", "/cache");
      const vectorStore = createMockVectorStore();
      
      await wal.replay(vectorStore);
      
      // Should truncate to valid entry
      expect(fs.writeFile).toHaveBeenCalledWith(
        "/cache/wal.bin",
        expect.any(Buffer)
      );
      
      const truncatedBuffer = fs.writeFile.mock.calls[0][1];
      expect(truncatedBuffer.length).toBe(validEntry.length);
    });

    it("handles unknown entry type gracefully", async () => {
      const buffer = Buffer.alloc(17);
      let offset = 0;
      buffer.writeUInt8(0xFF, offset); // Unknown type
      offset += 1;
      buffer.writeUInt32LE(0, offset); // keyLen = 0
      offset += 4;
      buffer.writeUInt32LE(0, offset); // dataLen = 0
      offset += 4;
      const crcValue = crc32(buffer.subarray(0, offset));
      buffer.writeUInt32LE(crcValue, offset);
      fs.readFile.mockResolvedValueOnce(buffer);
      
      const wal = new WalManager("/cache/wal.bin", "/cache");
      const vectorStore = createMockVectorStore();
      
      await wal.replay(vectorStore);
      
      expect(cacheLog.warn).toHaveBeenCalledWith(expect.stringContaining("Unknown WAL entry type"));
    });

    it("continues replay after valid entries if corruption at end", async () => {
      const valid1 = createWalEntry(WAL_ENTRY_TYPES.ADD_EMBEDDING, "a.js", { text: "a" });
      const valid2 = createWalEntry(WAL_ENTRY_TYPES.ADD_EMBEDDING, "b.js", { text: "b" });
      const corrupt = Buffer.from([0xFF, 0xFF, 0xFF]); // Garbage bytes
      
      const combined = Buffer.concat([valid1, valid2, corrupt]);
      fs.readFile.mockResolvedValueOnce(combined);
      
      const wal = new WalManager("/cache/wal.bin", "/cache");
      const vectorStore = createMockVectorStore();
      
      const result = await wal.replay(vectorStore);
      
      expect(result).toBe(2);
      expect(vectorStore.addDirect).toHaveBeenCalledTimes(2);
    });

    it("handles readFile error gracefully", async () => {
      // Note: replay() has .catch(() => null) on readFile, so errors return null
      // which is handled as empty WAL. Test outer try-catch by simulating
      // an error that happens after readFile succeeds.
      // For readFile rejection, it returns 0 silently.
      fs.readFile.mockRejectedValueOnce(new Error("Read failed"));
      
      const wal = new WalManager("/cache/wal.bin", "/cache");
      const vectorStore = createMockVectorStore();
      
      const result = await wal.replay(vectorStore);
      
      // readFile error is caught and returns null, which returns 0
      expect(result).toBe(0);
    });
  });

  // ==========================================================================
  // reset() Tests
  // ==========================================================================

  describe("reset", () => {
    it("resets all WAL state", () => {
      const wal = new WalManager("/cache/wal.bin", "/cache");
      wal.walEntryCount = 100;
      wal.walSizeBytes = 50000;
      wal.pendingWalWrites = [Buffer.alloc(10)];
      wal.isCacheDirectoryEnsured = true;
      wal.cacheDirectoryEnsurePromise = Promise.resolve();
      
      wal.reset();
      
      expect(wal.walEntryCount).toBe(0);
      expect(wal.walSizeBytes).toBe(0);
      expect(wal.pendingWalWrites).toEqual([]);
      expect(wal.isCacheDirectoryEnsured).toBe(false);
      expect(wal.cacheDirectoryEnsurePromise).toBeNull();
    });

    it("clears scheduled flush timer", () => {
      const wal = new WalManager("/cache/wal.bin", "/cache");
      
      wal.append(WAL_ENTRY_TYPES.ADD_EMBEDDING, "test.js", { text: "data" });
      expect(wal.flushTimer).not.toBeNull();
      
      wal.reset();
      
      expect(wal.flushTimer).toBeNull();
    });
  });

  // ==========================================================================
  // _ensureCacheDirectory() Tests
  // ==========================================================================

  describe("_ensureCacheDirectory", () => {
    it("creates directory on first call", async () => {
      const wal = new WalManager("/cache/wal.bin", "/cache");
      
      await wal._ensureCacheDirectory();
      
      expect(fs.mkdir).toHaveBeenCalledWith("/cache", { recursive: true });
      expect(wal.isCacheDirectoryEnsured).toBe(true);
    });

    it("skips creation on subsequent calls", async () => {
      const wal = new WalManager("/cache/wal.bin", "/cache");
      
      await wal._ensureCacheDirectory();
      await wal._ensureCacheDirectory();
      await wal._ensureCacheDirectory();
      
      expect(fs.mkdir).toHaveBeenCalledTimes(1);
    });

    it("uses single-flight pattern for concurrent calls", async () => {
      const wal = new WalManager("/cache/wal.bin", "/cache");
      
      // Start multiple concurrent ensure calls
      await Promise.all([
        wal._ensureCacheDirectory(),
        wal._ensureCacheDirectory(),
        wal._ensureCacheDirectory()
      ]);
      
      expect(fs.mkdir).toHaveBeenCalledTimes(1);
    });

    it("allows retry on mkdir failure", async () => {
      fs.mkdir.mockRejectedValueOnce(new Error("Permission denied"));
      
      const wal = new WalManager("/cache/wal.bin", "/cache");
      
      await expect(wal._ensureCacheDirectory()).rejects.toThrow("Permission denied");
      expect(wal.cacheDirectoryEnsurePromise).toBeNull();
      
      // Retry should work
      fs.mkdir.mockResolvedValueOnce(undefined);
      await wal._ensureCacheDirectory();
      
      expect(fs.mkdir).toHaveBeenCalledTimes(2);
    });
  });

  // ==========================================================================
  // _scheduleFlush() Tests
  // ==========================================================================

  describe("_scheduleFlush", () => {
    it("schedules flush via setTimeout", () => {
      const wal = new WalManager("/cache/wal.bin", "/cache");
      
      wal._scheduleFlush();
      
      expect(wal.flushTimer).not.toBeNull();
    });

    it("does not schedule when walPath is null", () => {
      const wal = new WalManager(null, "/cache");
      
      wal._scheduleFlush();
      
      expect(wal.flushTimer).toBeNull();
    });

    it("does not schedule duplicate timers", () => {
      const wal = new WalManager("/cache/wal.bin", "/cache");
      
      wal._scheduleFlush();
      const firstTimer = wal.flushTimer;
      
      wal._scheduleFlush();
      
      expect(wal.flushTimer).toBe(firstTimer);
    });

    it("executes flush when timer fires", async () => {
      const wal = new WalManager("/cache/wal.bin", "/cache");
      
      wal.append(WAL_ENTRY_TYPES.ADD_EMBEDDING, "test.js", { text: "data" });
      
      await vi.runAllTimersAsync();
      
      expect(fs.appendFile).toHaveBeenCalled();
      expect(wal.flushTimer).toBeNull();
    });
  });

  // ==========================================================================
  // Edge Cases
  // ==========================================================================

  describe("edge cases", () => {
    it("handles empty key in WAL entry", async () => {
      const entry = createWalEntry(WAL_ENTRY_TYPES.DELETE_FILE, "", null);
      fs.readFile.mockResolvedValueOnce(entry);
      
      const wal = new WalManager("/cache/wal.bin", "/cache");
      const vectorStore = createMockVectorStore();
      
      const result = await wal.replay(vectorStore);
      
      expect(result).toBe(1);
      expect(vectorStore.removeFileDirect).toHaveBeenCalledWith("");
    });

    it("handles very long key in WAL entry", async () => {
      const longKey = "a".repeat(10000);
      const entry = createWalEntry(WAL_ENTRY_TYPES.DELETE_FILE, longKey, null);
      fs.readFile.mockResolvedValueOnce(entry);
      
      const wal = new WalManager("/cache/wal.bin", "/cache");
      const vectorStore = createMockVectorStore();
      
      const result = await wal.replay(vectorStore);
      
      expect(result).toBe(1);
      expect(vectorStore.removeFileDirect).toHaveBeenCalledWith(longKey);
    });

    it("handles Unicode keys correctly", async () => {
      const unicodeKey = "文件/日本語/emoji🎉.js";
      const entry = createWalEntry(WAL_ENTRY_TYPES.DELETE_FILE, unicodeKey, null);
      fs.readFile.mockResolvedValueOnce(entry);
      
      const wal = new WalManager("/cache/wal.bin", "/cache");
      const vectorStore = createMockVectorStore();
      
      const result = await wal.replay(vectorStore);
      
      expect(result).toBe(1);
      expect(vectorStore.removeFileDirect).toHaveBeenCalledWith(unicodeKey);
    });

    it("handles large data payloads", async () => {
      const largeData = {
        text: "x".repeat(100000),
        vector: new Array(1024).fill(0.1),
        metadata: { nested: { deep: { value: "test" } } }
      };
      const entry = createWalEntry(WAL_ENTRY_TYPES.ADD_EMBEDDING, "large.js", largeData);
      fs.readFile.mockResolvedValueOnce(entry);
      
      const wal = new WalManager("/cache/wal.bin", "/cache");
      const vectorStore = createMockVectorStore();
      
      const result = await wal.replay(vectorStore);
      
      expect(result).toBe(1);
      expect(vectorStore.addDirect).toHaveBeenCalled();
    });

    it("handles rapid append/flush cycles", async () => {
      const wal = new WalManager("/cache/wal.bin", "/cache");
      
      for (let i = 0; i < 100; i++) {
        wal.append(WAL_ENTRY_TYPES.ADD_EMBEDDING, `file${i}.js`, { text: `data${i}` });
      }
      
      // Advance timers since append schedules a flush
      const flushPromise = wal.flush();
      await vi.runAllTimersAsync();
      await flushPromise;
      
      expect(wal.pendingWalWrites.length).toBe(0);
      expect(wal.walEntryCount).toBe(100);
    });

    it("handles concurrent append and reset", async () => {
      const wal = new WalManager("/cache/wal.bin", "/cache");
      
      wal.append(WAL_ENTRY_TYPES.ADD_EMBEDDING, "test.js", { text: "data" });
      wal.reset();
      
      // Should not throw
      await vi.runAllTimersAsync();
      
      expect(wal.pendingWalWrites.length).toBe(0);
    });
  });

  // ==========================================================================
  // Integration-like Tests
  // ==========================================================================

  describe("end-to-end scenarios", () => {
    it("complete append-flush-replay cycle", async () => {
      const wal = new WalManager("/cache/wal.bin", "/cache");
      const chunk = { text: "hello", vector: [0.1, 0.2] };
      
      // Append entries
      wal.append(WAL_ENTRY_TYPES.ADD_EMBEDDING, "test.js", chunk);
      wal.append(WAL_ENTRY_TYPES.DELETE_FILE, "old.js", null);
      
      // Flush to "disk" - need to advance timers
      const flushPromise = wal.flush();
      await vi.runAllTimersAsync();
      await flushPromise;
      
      // Capture what was written
      const writtenBuffer = fs.appendFile.mock.calls[0][1];
      
      // Simulate reading it back
      fs.readFile.mockResolvedValueOnce(writtenBuffer);
      
      // Create new WAL manager to replay
      const wal2 = new WalManager("/cache/wal.bin", "/cache");
      const vectorStore = createMockVectorStore();
      
      const replayed = await wal2.replay(vectorStore);
      
      expect(replayed).toBe(2);
      expect(vectorStore.addDirect).toHaveBeenCalledTimes(1);
      expect(vectorStore.removeFileDirect).toHaveBeenCalledTimes(1);
    });

    it("checkpoint clears WAL but data persists after replay", async () => {
      const wal = new WalManager("/cache/wal.bin", "/cache");
      
      // Add some entries
      wal.append(WAL_ENTRY_TYPES.ADD_EMBEDDING, "test.js", { text: "data" });
      const flushPromise = wal.flush();
      await vi.runAllTimersAsync();
      await flushPromise;
      
      // Clear (creates checkpoint) - need to advance timers
      const clearPromise = wal.clear();
      await vi.runAllTimersAsync();
      await clearPromise;
      
      expect(wal.walEntryCount).toBe(0);
      
      // Verify checkpoint was written
      expect(fs.writeFile).toHaveBeenCalled();
      const checkpointBuffer = fs.writeFile.mock.calls[0][1];
      expect(checkpointBuffer.readUInt8(0)).toBe(WAL_ENTRY_TYPES.CHECKPOINT);
    });
  });
});
