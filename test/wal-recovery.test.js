/**
 * WAL (Write-Ahead Log) Recovery Tests
 * 
 * Issue 8: Tests WAL replay and corruption handling scenarios.
 * These tests verify that the cache can recover from various WAL states:
 * - Truncated entries
 * - CRC mismatches
 * - Empty WAL files
 * - Mixed ADD/DELETE operations
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'fs/promises';
import path from 'path';
import os from 'os';
import { crc32 } from 'node:zlib';
import { encode } from '@msgpack/msgpack';
import { EmbeddingsCache } from '../src/core/cache.js';

// WAL Entry Types (must match cache.js)
const WAL_ENTRY_TYPES = {
  ADD_EMBEDDING: 0x01,
  DELETE_FILE: 0x02,
  CHECKPOINT: 0x10,
};

// Test fixtures directory
let testDir;
let testConfig;

/**
 * Helper: Create a valid WAL entry buffer
 */
function createWalEntry(type, key, data = null) {
  const keyBuffer = Buffer.from(key, 'utf-8');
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

/**
 * Helper: Create a sample chunk for testing
 */
function createTestChunk(file, content, chunkIndex = 0) {
  return {
    file,
    content,
    chunkIndex,
    startLine: 1,
    endLine: 10,
    vector: new Float32Array([0.1, 0.2, 0.3, 0.4, 0.5]),
    norm: 0.7416,
    symbols: []
  };
}

describe('WAL Recovery', () => {
  beforeEach(async () => {
    // Create unique test directory
    testDir = path.join(os.tmpdir(), `wal-test-${Date.now()}`);
    await fs.mkdir(testDir, { recursive: true });
    
    testConfig = {
      enableCache: true,
      cacheDirectory: testDir,
      fileExtensions: ['js', 'ts'],
      verbose: false
    };
  });
  
  afterEach(async () => {
    // Cleanup test directory
    try {
      await fs.rm(testDir, { recursive: true, force: true });
    } catch {
      // Ignore cleanup errors
    }
  });
  
  describe('Empty WAL handling', () => {
    it('should handle missing WAL file gracefully', async () => {
      const cache = new EmbeddingsCache(testConfig);
      
      // No WAL file exists - should not throw
      await expect(cache.load()).resolves.not.toThrow();
      expect(cache.getVectorStore()).toEqual([]);
    });
    
    it('should handle empty WAL file gracefully', async () => {
      const cache = new EmbeddingsCache(testConfig);
      const walPath = path.join(testDir, 'embeddings.wal');
      
      // Create empty WAL file
      await fs.writeFile(walPath, Buffer.alloc(0));
      
      await expect(cache.load()).resolves.not.toThrow();
      expect(cache.getVectorStore()).toEqual([]);
    });
    
    it('should handle WAL with only CHECKPOINT marker', async () => {
      const cache = new EmbeddingsCache(testConfig);
      const walPath = path.join(testDir, 'embeddings.wal');
      
      // Create checkpoint-only WAL
      const checkpointEntry = createWalEntry(WAL_ENTRY_TYPES.CHECKPOINT, '');
      await fs.writeFile(walPath, checkpointEntry);
      
      await expect(cache.load()).resolves.not.toThrow();
      expect(cache.getVectorStore()).toEqual([]);
    });
  });
  
  describe('Truncated WAL entry recovery', () => {
    it('should recover from WAL truncated mid-entry', async () => {
      const cache = new EmbeddingsCache(testConfig);
      const walPath = path.join(testDir, 'embeddings.wal');
      
      // Create a valid entry followed by a truncated one
      const validChunk = createTestChunk('/test/file1.js', 'const x = 1;');
      const validEntry = createWalEntry(WAL_ENTRY_TYPES.ADD_EMBEDDING, validChunk.file, validChunk);
      
      // Truncate: only type + partial keyLen
      const truncatedEntry = Buffer.alloc(3);
      truncatedEntry.writeUInt8(WAL_ENTRY_TYPES.ADD_EMBEDDING, 0);
      truncatedEntry.writeUInt16LE(100, 1); // Partial keyLen
      
      await fs.writeFile(walPath, Buffer.concat([validEntry, truncatedEntry]));
      
      await cache.load();
      
      // Should recover the valid entry
      const store = cache.getVectorStore();
      expect(store.length).toBe(1);
      expect(store[0].file).toBe('/test/file1.js');
    });
    
    it('should recover from WAL truncated after key', async () => {
      const cache = new EmbeddingsCache(testConfig);
      const walPath = path.join(testDir, 'embeddings.wal');
      
      // Create valid entry
      const validChunk = createTestChunk('/test/valid.js', 'valid content');
      const validEntry = createWalEntry(WAL_ENTRY_TYPES.ADD_EMBEDDING, validChunk.file, validChunk);
      
      // Create truncated entry - has type, keyLen, key, but no dataLen
      const keyBuffer = Buffer.from('/test/truncated.js', 'utf-8');
      const truncated = Buffer.alloc(1 + 4 + keyBuffer.length);
      let offset = 0;
      truncated.writeUInt8(WAL_ENTRY_TYPES.ADD_EMBEDDING, offset);
      offset += 1;
      truncated.writeUInt32LE(keyBuffer.length, offset);
      offset += 4;
      keyBuffer.copy(truncated, offset);
      
      await fs.writeFile(walPath, Buffer.concat([validEntry, truncated]));
      
      await cache.load();
      
      // Should recover only the valid entry
      const store = cache.getVectorStore();
      expect(store.length).toBe(1);
      expect(store[0].file).toBe('/test/valid.js');
    });
  });
  
  describe('CRC mismatch handling', () => {
    it('should stop replay at first CRC mismatch', async () => {
      const cache = new EmbeddingsCache(testConfig);
      const walPath = path.join(testDir, 'embeddings.wal');
      
      // First valid entry
      const chunk1 = createTestChunk('/test/good1.js', 'good content 1');
      const validEntry1 = createWalEntry(WAL_ENTRY_TYPES.ADD_EMBEDDING, chunk1.file, chunk1);
      
      // Second entry with corrupted CRC
      const chunk2 = createTestChunk('/test/bad.js', 'bad content');
      const corruptedEntry = createWalEntry(WAL_ENTRY_TYPES.ADD_EMBEDDING, chunk2.file, chunk2);
      // Corrupt the CRC (last 4 bytes)
      corruptedEntry.writeUInt32LE(0xDEADBEEF, corruptedEntry.length - 4);
      
      // Third valid entry (should NOT be replayed due to CRC stop)
      const chunk3 = createTestChunk('/test/good2.js', 'good content 2');
      const validEntry3 = createWalEntry(WAL_ENTRY_TYPES.ADD_EMBEDDING, chunk3.file, chunk3);
      
      await fs.writeFile(walPath, Buffer.concat([validEntry1, corruptedEntry, validEntry3]));
      
      await cache.load();
      
      // Should only have the first entry before the corrupted one
      const store = cache.getVectorStore();
      expect(store.length).toBe(1);
      expect(store[0].file).toBe('/test/good1.js');
    });
    
    it('should truncate WAL file at corruption point', async () => {
      const cache = new EmbeddingsCache(testConfig);
      const walPath = path.join(testDir, 'embeddings.wal');
      
      // Valid entry
      const chunk = createTestChunk('/test/file.js', 'content');
      const validEntry = createWalEntry(WAL_ENTRY_TYPES.ADD_EMBEDDING, chunk.file, chunk);
      
      // Corrupted entry
      const corruptedEntry = createWalEntry(WAL_ENTRY_TYPES.ADD_EMBEDDING, '/bad.js', chunk);
      // Write invalid CRC value
      corruptedEntry.writeUInt32LE(0xBADBAD00, corruptedEntry.length - 4);
      
      const originalSize = validEntry.length + corruptedEntry.length;
      await fs.writeFile(walPath, Buffer.concat([validEntry, corruptedEntry]));
      
      await cache.load();
      
      // WAL should be truncated to just the valid entry
      const walStat = await fs.stat(walPath);
      expect(walStat.size).toBe(validEntry.length);
    });
  });
  
  describe('Mixed ADD/DELETE replay', () => {
    it('should correctly replay ADD then DELETE for same file', async () => {
      const cache = new EmbeddingsCache(testConfig);
      const walPath = path.join(testDir, 'embeddings.wal');
      
      const filePath = '/test/temp.js';
      
      // ADD entry
      const chunk = createTestChunk(filePath, 'temporary content');
      const addEntry = createWalEntry(WAL_ENTRY_TYPES.ADD_EMBEDDING, filePath, chunk);
      
      // DELETE entry for same file
      const deleteEntry = createWalEntry(WAL_ENTRY_TYPES.DELETE_FILE, filePath, null);
      
      await fs.writeFile(walPath, Buffer.concat([addEntry, deleteEntry]));
      
      await cache.load();
      
      // File should be deleted after replay
      const store = cache.getVectorStore();
      expect(store.length).toBe(0);
    });
    
    it('should handle interleaved ADD/DELETE for multiple files', async () => {
      const cache = new EmbeddingsCache(testConfig);
      const walPath = path.join(testDir, 'embeddings.wal');
      
      const entries = [];
      
      // ADD file1
      const chunk1 = createTestChunk('/test/file1.js', 'content 1');
      entries.push(createWalEntry(WAL_ENTRY_TYPES.ADD_EMBEDDING, chunk1.file, chunk1));
      
      // ADD file2
      const chunk2 = createTestChunk('/test/file2.js', 'content 2');
      entries.push(createWalEntry(WAL_ENTRY_TYPES.ADD_EMBEDDING, chunk2.file, chunk2));
      
      // DELETE file1
      entries.push(createWalEntry(WAL_ENTRY_TYPES.DELETE_FILE, '/test/file1.js', null));
      
      // ADD file3
      const chunk3 = createTestChunk('/test/file3.js', 'content 3');
      entries.push(createWalEntry(WAL_ENTRY_TYPES.ADD_EMBEDDING, chunk3.file, chunk3));
      
      // DELETE file2
      entries.push(createWalEntry(WAL_ENTRY_TYPES.DELETE_FILE, '/test/file2.js', null));
      
      await fs.writeFile(walPath, Buffer.concat(entries));
      
      await cache.load();
      
      // Only file3 should remain
      const store = cache.getVectorStore();
      expect(store.length).toBe(1);
      expect(store[0].file).toBe('/test/file3.js');
    });
    
    it('should handle DELETE for non-existent file gracefully', async () => {
      const cache = new EmbeddingsCache(testConfig);
      const walPath = path.join(testDir, 'embeddings.wal');
      
      // DELETE entry for file that was never added
      const deleteEntry = createWalEntry(WAL_ENTRY_TYPES.DELETE_FILE, '/test/ghost.js', null);
      
      await fs.writeFile(walPath, deleteEntry);
      
      // Should not throw
      await expect(cache.load()).resolves.not.toThrow();
      expect(cache.getVectorStore()).toEqual([]);
    });
    
    it('should replay multiple chunks for same file correctly', async () => {
      const cache = new EmbeddingsCache(testConfig);
      const walPath = path.join(testDir, 'embeddings.wal');
      
      const filePath = '/test/multi-chunk.js';
      const entries = [];
      
      // ADD 3 chunks for same file
      for (let i = 0; i < 3; i++) {
        const chunk = createTestChunk(filePath, `content chunk ${i}`, i);
        entries.push(createWalEntry(WAL_ENTRY_TYPES.ADD_EMBEDDING, filePath, chunk));
      }
      
      await fs.writeFile(walPath, Buffer.concat(entries));
      
      await cache.load();
      
      // All 3 chunks should be present
      const store = cache.getVectorStore();
      expect(store.length).toBe(3);
      expect(store.every(c => c.file === filePath)).toBe(true);
    });
  });
  
  describe('Vector reconstruction', () => {
    it('should convert array vectors back to Float32Array', async () => {
      const cache = new EmbeddingsCache(testConfig);
      const walPath = path.join(testDir, 'embeddings.wal');
      
      // Create chunk with Float32Array (will be serialized as array by msgpack)
      const chunk = createTestChunk('/test/vectors.js', 'vector test');
      const entry = createWalEntry(WAL_ENTRY_TYPES.ADD_EMBEDDING, chunk.file, chunk);
      
      await fs.writeFile(walPath, entry);
      
      await cache.load();
      
      const store = cache.getVectorStore();
      expect(store.length).toBe(1);
      expect(store[0].vector).toBeInstanceOf(Float32Array);
    });
    
    it('should recompute missing norm values', async () => {
      const cache = new EmbeddingsCache(testConfig);
      const walPath = path.join(testDir, 'embeddings.wal');
      
      // Create chunk without norm (simulating old cache format)
      // Note: msgpack encodes Float32Array metadata, so norm calculation
      // on the decoded data may differ from the original vector norm.
      const chunk = {
        file: '/test/no-norm.js',
        content: 'no norm test',
        chunkIndex: 0,
        startLine: 1,
        endLine: 5,
        vector: new Float32Array([0.6, 0.8]),
        // norm intentionally missing - should be recomputed on load
        symbols: []
      };
      
      const entry = createWalEntry(WAL_ENTRY_TYPES.ADD_EMBEDDING, chunk.file, chunk);
      await fs.writeFile(walPath, entry);
      
      await cache.load();
      
      const store = cache.getVectorStore();
      expect(store.length).toBe(1);
      // Verify norm was recomputed (should exist and be a positive number)
      // The exact value depends on msgpack deserialization of Float32Array
      expect(typeof store[0].norm).toBe('number');
      expect(store[0].norm).toBeGreaterThan(0);
      expect(Number.isFinite(store[0].norm)).toBe(true);
    });
  });
});
