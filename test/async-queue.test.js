/**
 * Async Batch Queue Tests
 * 
 * Tests for AsyncBatchQueue concurrency control and order preservation.
 */

import { describe, it, expect } from 'vitest';
import { AsyncBatchQueue } from '../src/utils/async-queue.js';

describe('AsyncBatchQueue', () => {
  describe('constructor', () => {
    it('should default to concurrency of 2', () => {
      const queue = new AsyncBatchQueue();
      expect(queue.concurrency).toBe(2);
    });

    it('should accept custom concurrency', () => {
      const queue = new AsyncBatchQueue(4);
      expect(queue.concurrency).toBe(4);
    });

    it('should enforce minimum concurrency of 1', () => {
      const queue = new AsyncBatchQueue(0);
      expect(queue.concurrency).toBe(1);
    });
  });

  describe('enqueue and order preservation', () => {
    it('should preserve order of results', async () => {
      const queue = new AsyncBatchQueue(2);
      const delays = [50, 10, 30, 5, 40];
      
      // Enqueue operations with varying delays
      const promises = delays.map((delay, index) => 
        queue.enqueue(async () => {
          await new Promise(r => setTimeout(r, delay));
          return index;
        }, index)
      );
      
      const { results } = await queue.flush();
      
      // Results should be in original order, not completion order
      expect(results).toEqual([0, 1, 2, 3, 4]);
    });

    it('should respect concurrency limit', async () => {
      const queue = new AsyncBatchQueue(2);
      let maxConcurrent = 0;
      let currentConcurrent = 0;
      
      const operations = Array.from({ length: 5 }, (_, i) => async () => {
        currentConcurrent++;
        maxConcurrent = Math.max(maxConcurrent, currentConcurrent);
        await new Promise(r => setTimeout(r, 20));
        currentConcurrent--;
        return i;
      });
      
      operations.forEach((op, i) => queue.enqueue(op, i));
      await queue.flush();
      
      expect(maxConcurrent).toBeLessThanOrEqual(2);
    });
  });

  describe('error handling', () => {
    it('should capture errors without affecting other operations', async () => {
      const queue = new AsyncBatchQueue(2);
      
      queue.enqueue(async () => 'success1', 0);
      queue.enqueue(async () => { throw new Error('failed'); }, 1);
      queue.enqueue(async () => 'success2', 2);
      
      const { results, errors } = await queue.flush();
      
      expect(results[0]).toBe('success1');
      expect(results[1]).toBeNull();
      expect(results[2]).toBe('success2');
      expect(errors.size).toBe(1);
      expect(errors.get(1).message).toBe('failed');
    });

    it('should return empty results for failed operations', async () => {
      const queue = new AsyncBatchQueue(1);
      
      queue.enqueue(async () => { throw new Error('oops'); }, 0);
      
      const { results, errors } = await queue.flush();
      
      expect(results[0]).toBeNull();
      expect(errors.has(0)).toBe(true);
    });
  });

  describe('processAll convenience method', () => {
    it('should process all operations and return results in order', async () => {
      const queue = new AsyncBatchQueue(2);
      
      const operations = [
        async () => 'a',
        async () => 'b',
        async () => 'c'
      ];
      
      const { results } = await queue.processAll(operations);
      
      expect(results).toEqual(['a', 'b', 'c']);
    });

    it('should handle empty operations array', async () => {
      const queue = new AsyncBatchQueue(2);
      
      const { results, errors } = await queue.processAll([]);
      
      expect(results).toEqual([]);
      expect(errors.size).toBe(0);
    });
  });

  describe('flush behavior', () => {
    it('should wait for all in-flight operations', async () => {
      const queue = new AsyncBatchQueue(2);
      const completed = [];
      
      queue.enqueue(async () => {
        await new Promise(r => setTimeout(r, 50));
        completed.push(1);
        return 1;
      }, 0);
      
      queue.enqueue(async () => {
        await new Promise(r => setTimeout(r, 30));
        completed.push(2);
        return 2;
      }, 1);
      
      await queue.flush();
      
      // Both should have completed before flush returns
      expect(completed).toContain(1);
      expect(completed).toContain(2);
    });
  });
});
