/**
 * Unit tests for AsyncBatchQueue
 *
 * Tests the AsyncBatchQueue class which handles:
 * - enqueue(): Queue operations with concurrency control
 * - flush(): Wait for completion and collect ordered results
 * - processAll(): Convenience method for batch processing
 * - Error handling per batch without blocking others
 * - Result ordering preservation
 *
 * @module test/unit/utils/async-queue.test
 */

import { describe, it, expect, vi, beforeEach } from "vitest";

// Mock the logger to avoid side effects
vi.mock("../../../src/utils/logger.js", () => ({
  gpuLog: {
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  },
}));

// Import after mocking
import { AsyncBatchQueue } from "../../../src/utils/async-queue.js";

describe("AsyncBatchQueue", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("constructor", () => {
    it("should use default concurrency of 2", () => {
      const queue = new AsyncBatchQueue();
      expect(queue.concurrency).toBe(2);
    });

    it("should accept custom concurrency", () => {
      const queue = new AsyncBatchQueue(4);
      expect(queue.concurrency).toBe(4);
    });

    it("should enforce minimum concurrency of 1", () => {
      const queue = new AsyncBatchQueue(0);
      expect(queue.concurrency).toBe(1);

      const queue2 = new AsyncBatchQueue(-5);
      expect(queue2.concurrency).toBe(1);
    });

    it("should initialize with empty state", () => {
      const queue = new AsyncBatchQueue();
      expect(queue.queue).toEqual([]);
      expect(queue.running).toBe(0);
      expect(queue.results.size).toBe(0);
      expect(queue.highestIndex).toBe(-1);
      expect(queue.allEnqueued).toBe(false);
    });
  });

  describe("enqueue", () => {
    it("should execute operation and resolve with result", async () => {
      const queue = new AsyncBatchQueue(1);
      const operation = vi.fn().mockResolvedValue("result-1");

      const result = await queue.enqueue(operation, 0);

      expect(result).toBe("result-1");
      expect(operation).toHaveBeenCalledOnce();
    });

    it("should track highest index", async () => {
      const queue = new AsyncBatchQueue(5);

      queue.enqueue(() => Promise.resolve("a"), 2);
      expect(queue.highestIndex).toBe(2);

      queue.enqueue(() => Promise.resolve("b"), 5);
      expect(queue.highestIndex).toBe(5);

      queue.enqueue(() => Promise.resolve("c"), 3);
      expect(queue.highestIndex).toBe(5); // Still 5, not decreased

      await queue.flush();
    });

    it("should resolve with undefined on operation error", async () => {
      const queue = new AsyncBatchQueue(1);
      const operation = vi.fn().mockRejectedValue(new Error("test error"));

      const result = await queue.enqueue(operation, 0);

      expect(result).toBeUndefined();
      expect(operation).toHaveBeenCalledOnce();
    });

    it("should store error in results map on failure", async () => {
      const queue = new AsyncBatchQueue(1);
      const error = new Error("batch failed");
      const operation = vi.fn().mockRejectedValue(error);

      await queue.enqueue(operation, 0);

      expect(queue.results.get(0)).toEqual({ error });
    });
  });

  describe("concurrency control", () => {
    it("should limit concurrent operations", async () => {
      const queue = new AsyncBatchQueue(2);
      let concurrent = 0;
      let maxConcurrent = 0;

      const createOp = (delay) => async () => {
        concurrent++;
        maxConcurrent = Math.max(maxConcurrent, concurrent);
        await new Promise((r) => setTimeout(r, delay));
        concurrent--;
        return "done";
      };

      // Enqueue 4 operations
      const promises = [
        queue.enqueue(createOp(50), 0),
        queue.enqueue(createOp(50), 1),
        queue.enqueue(createOp(50), 2),
        queue.enqueue(createOp(50), 3),
      ];

      await Promise.all(promises);

      expect(maxConcurrent).toBe(2);
    });

    it("should process operations in parallel up to concurrency", async () => {
      const queue = new AsyncBatchQueue(3);
      const executionOrder = [];

      const createOp = (id, delay) => async () => {
        executionOrder.push(`start-${id}`);
        await new Promise((r) => setTimeout(r, delay));
        executionOrder.push(`end-${id}`);
        return id;
      };

      // First 3 should start immediately, 4th waits
      queue.enqueue(createOp(0, 30), 0);
      queue.enqueue(createOp(1, 20), 1);
      queue.enqueue(createOp(2, 10), 2);
      queue.enqueue(createOp(3, 5), 3);

      await queue.flush();

      // First 3 should have started before any ended
      const firstThreeStarts = executionOrder.slice(0, 3);
      expect(firstThreeStarts).toContain("start-0");
      expect(firstThreeStarts).toContain("start-1");
      expect(firstThreeStarts).toContain("start-2");
    });
  });

  describe("flush", () => {
    it("should return immediately if no operations", async () => {
      const queue = new AsyncBatchQueue();

      const { results, errors } = await queue.flush();

      expect(results).toEqual([]);
      expect(errors.size).toBe(0);
    });

    it("should wait for all operations to complete", async () => {
      const queue = new AsyncBatchQueue(2);
      const completed = [];

      queue.enqueue(async () => {
        await new Promise((r) => setTimeout(r, 30));
        completed.push(0);
        return "a";
      }, 0);

      queue.enqueue(async () => {
        await new Promise((r) => setTimeout(r, 20));
        completed.push(1);
        return "b";
      }, 1);

      queue.enqueue(async () => {
        await new Promise((r) => setTimeout(r, 10));
        completed.push(2);
        return "c";
      }, 2);

      const { results } = await queue.flush();

      expect(completed).toHaveLength(3);
      expect(results).toEqual(["a", "b", "c"]);
    });

    it("should return results in original index order", async () => {
      const queue = new AsyncBatchQueue(3);

      // Operations complete in reverse order (2, 1, 0)
      queue.enqueue(async () => {
        await new Promise((r) => setTimeout(r, 30));
        return "first";
      }, 0);

      queue.enqueue(async () => {
        await new Promise((r) => setTimeout(r, 20));
        return "second";
      }, 1);

      queue.enqueue(async () => {
        await new Promise((r) => setTimeout(r, 10));
        return "third";
      }, 2);

      const { results } = await queue.flush();

      // Results should be in index order, not completion order
      expect(results).toEqual(["first", "second", "third"]);
    });

    it("should collect errors without blocking other results", async () => {
      const queue = new AsyncBatchQueue(3);

      queue.enqueue(async () => "success-0", 0);
      queue.enqueue(async () => {
        throw new Error("batch 1 failed");
      }, 1);
      queue.enqueue(async () => "success-2", 2);

      const { results, errors } = await queue.flush();

      expect(results[0]).toBe("success-0");
      expect(results[1]).toBeNull();
      expect(results[2]).toBe("success-2");
      expect(errors.size).toBe(1);
      expect(errors.get(1)).toBeInstanceOf(Error);
      expect(errors.get(1).message).toBe("batch 1 failed");
    });

    it("should handle all operations failing", async () => {
      const queue = new AsyncBatchQueue(2);

      queue.enqueue(async () => {
        throw new Error("error 0");
      }, 0);
      queue.enqueue(async () => {
        throw new Error("error 1");
      }, 1);

      const { results, errors } = await queue.flush();

      expect(results).toEqual([null, null]);
      expect(errors.size).toBe(2);
      expect(errors.get(0).message).toBe("error 0");
      expect(errors.get(1).message).toBe("error 1");
    });

    it("should handle sparse indices", async () => {
      const queue = new AsyncBatchQueue(3);

      // Non-consecutive indices: 0, 2, 4
      queue.enqueue(async () => "val-0", 0);
      queue.enqueue(async () => "val-2", 2);
      queue.enqueue(async () => "val-4", 4);

      const { results, errors } = await queue.flush();

      expect(results).toHaveLength(5);
      expect(results[0]).toBe("val-0");
      expect(results[1]).toBeNull(); // Missing index
      expect(results[2]).toBe("val-2");
      expect(results[3]).toBeNull(); // Missing index
      expect(results[4]).toBe("val-4");
      expect(errors.size).toBe(2); // Errors for missing indices
    });
  });

  describe("processAll", () => {
    it("should process all operations and return ordered results", async () => {
      const queue = new AsyncBatchQueue(2);

      const operations = [
        async () => {
          await new Promise((r) => setTimeout(r, 20));
          return "a";
        },
        async () => {
          await new Promise((r) => setTimeout(r, 10));
          return "b";
        },
        async () => "c",
      ];

      const { results, errors } = await queue.processAll(operations);

      expect(results).toEqual(["a", "b", "c"]);
      expect(errors.size).toBe(0);
    });

    it("should handle empty operations array", async () => {
      const queue = new AsyncBatchQueue(2);

      const { results, errors } = await queue.processAll([]);

      expect(results).toEqual([]);
      expect(errors.size).toBe(0);
    });

    it("should handle mixed success and failure", async () => {
      const queue = new AsyncBatchQueue(2);

      const operations = [
        async () => "success",
        async () => {
          throw new Error("fail");
        },
        async () => "another success",
      ];

      const { results, errors } = await queue.processAll(operations);

      expect(results[0]).toBe("success");
      expect(results[1]).toBeNull();
      expect(results[2]).toBe("another success");
      expect(errors.size).toBe(1);
    });

    it("should respect concurrency during processAll", async () => {
      const queue = new AsyncBatchQueue(2);
      let concurrent = 0;
      let maxConcurrent = 0;

      const createOp = () => async () => {
        concurrent++;
        maxConcurrent = Math.max(maxConcurrent, concurrent);
        await new Promise((r) => setTimeout(r, 10));
        concurrent--;
        return "done";
      };

      const operations = Array(5).fill(null).map(createOp);
      await queue.processAll(operations);

      expect(maxConcurrent).toBeLessThanOrEqual(2);
    });
  });

  describe("edge cases", () => {
    it("should handle single operation", async () => {
      const queue = new AsyncBatchQueue(2);

      const { results } = await queue.processAll([async () => "only-one"]);

      expect(results).toEqual(["only-one"]);
    });

    it("should handle operations that return undefined", async () => {
      const queue = new AsyncBatchQueue(1);

      const { results, errors } = await queue.processAll([
        async () => undefined,
        async () => null,
        async () => 0,
        async () => "",
        async () => false,
      ]);

      expect(results).toEqual([undefined, null, 0, "", false]);
      expect(errors.size).toBe(0);
    });

    it("should handle operations returning objects", async () => {
      const queue = new AsyncBatchQueue(2);

      const { results } = await queue.processAll([
        async () => ({ id: 1, data: [1, 2, 3] }),
        async () => ({ id: 2, nested: { value: "test" } }),
      ]);

      expect(results[0]).toEqual({ id: 1, data: [1, 2, 3] });
      expect(results[1]).toEqual({ id: 2, nested: { value: "test" } });
    });

    it("should handle very high concurrency", async () => {
      const queue = new AsyncBatchQueue(100);
      const operations = Array(50)
        .fill(null)
        .map((_, i) => async () => i);

      const { results } = await queue.processAll(operations);

      expect(results).toHaveLength(50);
      expect(results[0]).toBe(0);
      expect(results[49]).toBe(49);
    });

    it("should handle synchronous operations", async () => {
      const queue = new AsyncBatchQueue(2);

      const { results } = await queue.processAll([
        () => "sync-0",
        () => "sync-1",
        () => "sync-2",
      ]);

      expect(results).toEqual(["sync-0", "sync-1", "sync-2"]);
    });
  });

  describe("promise-based completion (no spin-wait)", () => {
    it("should use promise notification instead of polling", async () => {
      const queue = new AsyncBatchQueue(1);

      // If using spin-wait, this would cause issues or be slow
      const startTime = Date.now();

      queue.enqueue(async () => {
        await new Promise((r) => setTimeout(r, 50));
        return "done";
      }, 0);

      await queue.flush();

      const elapsed = Date.now() - startTime;
      // Should complete shortly after the 50ms delay, not much longer
      expect(elapsed).toBeLessThan(150);
    });

    it("should properly reset flush resolver between uses", async () => {
      const queue = new AsyncBatchQueue(1);

      // First batch
      queue.enqueue(async () => "first", 0);
      const result1 = await queue.flush();
      expect(result1.results).toEqual(["first"]);

      // Queue should be reusable (although typical usage is one-shot)
      // The _flushResolver should be null after flush completes
      expect(queue._flushResolver).toBeNull();
    });
  });

  describe("concurrent flush and enqueue", () => {
    it("should handle enqueue during flush wait", async () => {
      const queue = new AsyncBatchQueue(1);

      queue.enqueue(async () => {
        await new Promise((r) => setTimeout(r, 30));
        return "slow";
      }, 0);

      queue.enqueue(async () => "fast", 1);

      const { results } = await queue.flush();

      expect(results).toEqual(["slow", "fast"]);
    });
  });
});
