/**
 * Unit tests for profiler utilities
 *
 * Tests the performance timing utilities:
 * - Stats: Statistical analysis class (min, max, avg, percentiles, stddev)
 * - MemorySnapshot: Memory usage snapshot with delta calculation
 * - Timer: High-resolution timer with ns/ms/sec precision
 * - Profiler: Main profiler with operations, checkpoints, memory tracking
 * - formatBytes/formatTime/formatMs: Human-readable formatting
 *
 * @module test/unit/utils/profiler.test
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  Stats,
  MemorySnapshot,
  Timer,
  Profiler,
  formatBytes,
  formatTime,
  formatMs,
} from "../../../src/utils/profiler.js";

describe("profiler", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe("Stats", () => {
    describe("constructor with empty values", () => {
      it("should initialize all stats to 0 for empty array", () => {
        const stats = new Stats([]);

        expect(stats.count).toBe(0);
        expect(stats.total).toBe(0);
        expect(stats.min).toBe(0);
        expect(stats.max).toBe(0);
        expect(stats.avg).toBe(0);
        expect(stats.stddev).toBe(0);
        expect(stats.p50).toBe(0);
        expect(stats.p95).toBe(0);
        expect(stats.p99).toBe(0);
      });

      it("should initialize all stats to 0 for undefined", () => {
        const stats = new Stats();

        expect(stats.count).toBe(0);
        expect(stats.total).toBe(0);
      });
    });

    describe("constructor with values", () => {
      it("should calculate correct stats for single value", () => {
        const stats = new Stats([100]);

        expect(stats.count).toBe(1);
        expect(stats.total).toBe(100);
        expect(stats.min).toBe(100);
        expect(stats.max).toBe(100);
        expect(stats.avg).toBe(100);
        expect(stats.stddev).toBe(0);
        expect(stats.p50).toBe(100);
        expect(stats.p95).toBe(100);
        expect(stats.p99).toBe(100);
      });

      it("should calculate correct stats for multiple values", () => {
        const values = [10, 20, 30, 40, 50];
        const stats = new Stats(values);

        expect(stats.count).toBe(5);
        expect(stats.total).toBe(150);
        expect(stats.min).toBe(10);
        expect(stats.max).toBe(50);
        expect(stats.avg).toBe(30);
      });

      it("should sort values internally", () => {
        const stats = new Stats([50, 10, 30, 20, 40]);

        expect(stats.values).toEqual([10, 20, 30, 40, 50]);
        expect(stats.min).toBe(10);
        expect(stats.max).toBe(50);
      });

      it("should calculate standard deviation correctly", () => {
        // Known values: [2, 4, 4, 4, 5, 5, 7, 9]
        // avg = 5, variance = 4, stddev = 2
        const stats = new Stats([2, 4, 4, 4, 5, 5, 7, 9]);

        expect(stats.avg).toBe(5);
        expect(stats.stddev).toBe(2);
      });

      it("should not mutate original array", () => {
        const original = [30, 10, 20];
        const stats = new Stats(original);

        expect(original).toEqual([30, 10, 20]);
        expect(stats.values).toEqual([10, 20, 30]);
      });
    });

    describe("percentile", () => {
      it("should return 0 for empty values", () => {
        const stats = new Stats([]);

        expect(stats.percentile(50)).toBe(0);
        expect(stats.percentile(95)).toBe(0);
      });

      it("should calculate p50 (median) correctly", () => {
        const stats = new Stats([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);

        expect(stats.p50).toBe(5);
      });

      it("should calculate p95 correctly for 100 values", () => {
        const values = Array.from({ length: 100 }, (_, i) => i + 1);
        const stats = new Stats(values);

        expect(stats.p95).toBe(95);
      });

      it("should calculate p99 correctly for 100 values", () => {
        const values = Array.from({ length: 100 }, (_, i) => i + 1);
        const stats = new Stats(values);

        expect(stats.p99).toBe(99);
      });

      it("should handle boundary percentiles", () => {
        const stats = new Stats([1, 2, 3, 4, 5]);

        expect(stats.percentile(0)).toBe(1); // min
        expect(stats.percentile(100)).toBe(5); // max
      });
    });
  });

  describe("MemorySnapshot", () => {
    it("should capture memory usage", () => {
      const snapshot = new MemorySnapshot();

      expect(typeof snapshot.heapUsed).toBe("number");
      expect(typeof snapshot.heapTotal).toBe("number");
      expect(typeof snapshot.external).toBe("number");
      expect(typeof snapshot.arrayBuffers).toBe("number");
      expect(typeof snapshot.rss).toBe("number");
      expect(typeof snapshot.timestamp).toBe("bigint");
    });

    it("should have positive memory values", () => {
      const snapshot = new MemorySnapshot();

      expect(snapshot.heapUsed).toBeGreaterThan(0);
      expect(snapshot.heapTotal).toBeGreaterThan(0);
      expect(snapshot.rss).toBeGreaterThan(0);
    });

    describe("delta", () => {
      it("should calculate memory delta between snapshots", () => {
        const before = new MemorySnapshot();

        // Allocate some memory
        const arr = new Array(10000).fill("test string");

        const after = new MemorySnapshot();
        const delta = MemorySnapshot.delta(before, after);

        expect(delta).toHaveProperty("heapUsed");
        expect(delta).toHaveProperty("heapTotal");
        expect(delta).toHaveProperty("external");
        expect(delta).toHaveProperty("arrayBuffers");
        expect(delta).toHaveProperty("rss");
        expect(delta).toHaveProperty("elapsedNs");
        expect(typeof delta.elapsedNs).toBe("number");

        // Cleanup
        arr.length = 0;
      });

      it("should return negative delta when memory decreases", () => {
        const before = { heapUsed: 1000, heapTotal: 2000, external: 100, arrayBuffers: 50, rss: 3000, timestamp: 0n };
        const after = { heapUsed: 500, heapTotal: 1500, external: 50, arrayBuffers: 25, rss: 2500, timestamp: 1000000n };

        const delta = MemorySnapshot.delta(before, after);

        expect(delta.heapUsed).toBe(-500);
        expect(delta.heapTotal).toBe(-500);
        expect(delta.external).toBe(-50);
        expect(delta.arrayBuffers).toBe(-25);
        expect(delta.rss).toBe(-500);
        expect(delta.elapsedNs).toBe(1000000);
      });
    });
  });

  describe("formatBytes", () => {
    it("should format bytes (< 1KB)", () => {
      expect(formatBytes(0)).toBe("0B");
      expect(formatBytes(512)).toBe("512B");
      expect(formatBytes(1023)).toBe("1023B");
    });

    it("should format kilobytes (1KB - 1MB)", () => {
      expect(formatBytes(1024)).toBe("1.0KB");
      expect(formatBytes(1536)).toBe("1.5KB");
      expect(formatBytes(1024 * 512)).toBe("512.0KB");
    });

    it("should format megabytes (1MB - 1GB)", () => {
      expect(formatBytes(1024 * 1024)).toBe("1.0MB");
      expect(formatBytes(1024 * 1024 * 100)).toBe("100.0MB");
      expect(formatBytes(1024 * 1024 * 512)).toBe("512.0MB");
    });

    it("should format gigabytes (>= 1GB)", () => {
      expect(formatBytes(1024 * 1024 * 1024)).toBe("1.00GB");
      expect(formatBytes(1024 * 1024 * 1024 * 2.5)).toBe("2.50GB");
    });

    it("should handle negative values", () => {
      expect(formatBytes(-512)).toBe("-512B");
      expect(formatBytes(-1024)).toBe("-1.0KB");
      expect(formatBytes(-1024 * 1024)).toBe("-1.0MB");
    });
  });

  describe("formatTime", () => {
    it("should format nanoseconds (< 1us)", () => {
      expect(formatTime(0)).toBe("0ns");
      expect(formatTime(500)).toBe("500ns");
      expect(formatTime(999)).toBe("999ns");
    });

    it("should format microseconds (1us - 1ms)", () => {
      expect(formatTime(1000)).toBe("1.00us");
      expect(formatTime(1500)).toBe("1.50us");
      expect(formatTime(999999)).toBe("1000.00us");
    });

    it("should format milliseconds (1ms - 1s)", () => {
      expect(formatTime(1000000)).toBe("1.00ms");
      expect(formatTime(1500000)).toBe("1.50ms");
      expect(formatTime(999999999)).toBe("1000.00ms");
    });

    it("should format seconds (>= 1s)", () => {
      expect(formatTime(1000000000)).toBe("1.00s");
      expect(formatTime(2500000000)).toBe("2.50s");
    });
  });

  describe("formatMs", () => {
    it("should format nanoseconds (< 1us)", () => {
      expect(formatMs(0.0001)).toBe("100ns");
      expect(formatMs(0.0005)).toBe("500ns");
    });

    it("should format microseconds (1us - 1ms)", () => {
      expect(formatMs(0.001)).toBe("1.00us");
      expect(formatMs(0.5)).toBe("500.00us");
    });

    it("should format milliseconds (1ms - 1s)", () => {
      expect(formatMs(1)).toBe("1.00ms");
      expect(formatMs(500)).toBe("500.00ms");
    });

    it("should format seconds (>= 1s)", () => {
      expect(formatMs(1000)).toBe("1.00s");
      expect(formatMs(2500)).toBe("2.50s");
    });
  });

  describe("Timer", () => {
    it("should create a timer with null start/end times", () => {
      const timer = new Timer();

      expect(timer.startTime).toBeNull();
      expect(timer.endTime).toBeNull();
    });

    describe("start", () => {
      it("should set start time and clear end time", () => {
        const timer = new Timer();
        timer.endTime = 123n;

        timer.start();

        expect(timer.startTime).not.toBeNull();
        expect(timer.endTime).toBeNull();
      });

      it("should return this for chaining", () => {
        const timer = new Timer();

        expect(timer.start()).toBe(timer);
      });
    });

    describe("stop", () => {
      it("should set end time", () => {
        const timer = new Timer();
        timer.start();

        timer.stop();

        expect(timer.endTime).not.toBeNull();
      });

      it("should return this for chaining", () => {
        const timer = new Timer();
        timer.start();

        expect(timer.stop()).toBe(timer);
      });
    });

    describe("elapsed time getters", () => {
      it("should return elapsed nanoseconds", () => {
        vi.useRealTimers(); // Need real timers for this test

        const timer = new Timer();
        timer.start();

        // Small delay
        const start = Date.now();
        while (Date.now() - start < 10) {
          // busy wait for ~10ms
        }

        timer.stop();

        expect(timer.elapsedNs).toBeGreaterThan(0);
        expect(typeof timer.elapsedNs).toBe("number");
      });

      it("should return elapsed milliseconds", () => {
        vi.useRealTimers();

        const timer = new Timer();
        timer.start();

        const start = Date.now();
        while (Date.now() - start < 10) {
          // busy wait
        }

        timer.stop();

        expect(timer.elapsedMs).toBeGreaterThan(0);
        expect(timer.elapsedMs).toBe(timer.elapsedNs / 1000000);
      });

      it("should return elapsed seconds", () => {
        vi.useRealTimers();

        const timer = new Timer();
        timer.start();

        const start = Date.now();
        while (Date.now() - start < 10) {
          // busy wait
        }

        timer.stop();

        expect(timer.elapsedSec).toBeGreaterThan(0);
        expect(timer.elapsedSec).toBe(timer.elapsedNs / 1000000000);
      });

      it("should return current elapsed time when not stopped", () => {
        vi.useRealTimers();

        const timer = new Timer();
        timer.start();

        const elapsed1 = timer.elapsedNs;

        const start = Date.now();
        while (Date.now() - start < 5) {
          // busy wait
        }

        const elapsed2 = timer.elapsedNs;

        expect(elapsed2).toBeGreaterThan(elapsed1);
      });
    });
  });

  describe("Profiler", () => {
    describe("constructor", () => {
      it("should create profiler with default name", () => {
        const profiler = new Profiler();

        expect(profiler.name).toBe("Profiler");
        expect(profiler.operations).toBeInstanceOf(Map);
        expect(profiler.operations.size).toBe(0);
        expect(profiler.checkpoints).toEqual([]);
        expect(profiler.memorySnapshots).toEqual([]);
      });

      it("should create profiler with custom name", () => {
        const profiler = new Profiler("CustomProfiler");

        expect(profiler.name).toBe("CustomProfiler");
      });
    });

    describe("start/end operations", () => {
      it("should start and end an operation", () => {
        vi.useRealTimers();

        const profiler = new Profiler();
        profiler.start("testOp");

        const start = Date.now();
        while (Date.now() - start < 5) {
          // busy wait
        }

        const duration = profiler.end("testOp");

        expect(duration).toBeGreaterThan(0);
        expect(profiler.operations.has("testOp")).toBe(true);
      });

      it("should return this from start for chaining", () => {
        const profiler = new Profiler();

        expect(profiler.start("op")).toBe(profiler);
      });

      it("should track multiple operations", () => {
        vi.useRealTimers();

        const profiler = new Profiler();
        profiler.start("op1");
        profiler.start("op2");

        profiler.end("op1");
        profiler.end("op2");

        expect(profiler.operations.size).toBe(2);
        expect(profiler.operations.has("op1")).toBe(true);
        expect(profiler.operations.has("op2")).toBe(true);
      });

      it("should throw error when ending non-started operation", () => {
        const profiler = new Profiler();

        expect(() => profiler.end("nonexistent")).toThrow("Operation 'nonexistent' was not started");
      });

      it("should track errors in operations", () => {
        const profiler = new Profiler();
        profiler.start("failingOp");
        profiler.end("failingOp", new Error("Test error"));

        const stats = profiler.getStats();
        expect(stats.get("failingOp").count).toBe(0); // Errors don't count in durations
      });
    });

    describe("record", () => {
      it("should record pre-measured duration", () => {
        const profiler = new Profiler();
        profiler.record("preRecorded", 5000000); // 5ms in nanoseconds

        const stats = profiler.getStats();
        expect(stats.get("preRecorded").count).toBe(1);
        expect(stats.get("preRecorded").total).toBe(5000000);
      });

      it("should record multiple durations", () => {
        const profiler = new Profiler();
        profiler.record("op", 1000000);
        profiler.record("op", 2000000);
        profiler.record("op", 3000000);

        const stats = profiler.getStats();
        expect(stats.get("op").count).toBe(3);
        expect(stats.get("op").total).toBe(6000000);
      });

      it("should record errors separately", () => {
        const profiler = new Profiler();
        profiler.record("op", 1000000);
        profiler.record("op", 2000000, new Error("Failed"));

        const stats = profiler.getStats();
        expect(stats.get("op").count).toBe(1); // Only successful
      });
    });

    describe("checkpoint", () => {
      it("should add checkpoint with name", () => {
        const profiler = new Profiler();
        profiler.checkpoint("step1");

        expect(profiler.checkpoints.length).toBe(1);
        expect(profiler.checkpoints[0].name).toBe("step1");
      });

      it("should add checkpoint with data", () => {
        const profiler = new Profiler();
        profiler.checkpoint("step1", { progress: 50 });

        expect(profiler.checkpoints[0].data).toEqual({ progress: 50 });
      });

      it("should return this for chaining", () => {
        const profiler = new Profiler();

        expect(profiler.checkpoint("step1")).toBe(profiler);
      });

      it("should capture memory at checkpoint", () => {
        const profiler = new Profiler();
        profiler.checkpoint("step1");

        expect(profiler.checkpoints[0].memory).toBeDefined();
        expect(profiler.checkpoints[0].memory.heapUsed).toBeGreaterThan(0);
      });
    });

    describe("memory", () => {
      it("should capture memory snapshot", () => {
        const profiler = new Profiler();
        const snapshot = profiler.memory();

        expect(profiler.memorySnapshots.length).toBe(1);
        expect(snapshot.heapUsed).toBeGreaterThan(0);
      });

      it("should capture memory snapshot with label", () => {
        const profiler = new Profiler();
        const snapshot = profiler.memory("beforeLoad");

        expect(snapshot.label).toBe("beforeLoad");
      });
    });

    describe("measure (async)", () => {
      it("should measure async function execution", async () => {
        vi.useRealTimers();

        const profiler = new Profiler();

        const result = await profiler.measure("asyncOp", async () => {
          await new Promise((resolve) => setTimeout(resolve, 10));
          return "done";
        });

        expect(result).toBe("done");
        const stats = profiler.getStats();
        expect(stats.get("asyncOp").count).toBe(1);
        expect(stats.get("asyncOp").total).toBeGreaterThan(0);
      });

      it("should track errors in measured async functions", async () => {
        const profiler = new Profiler();

        await expect(
          profiler.measure("failingAsync", async () => {
            throw new Error("Async error");
          })
        ).rejects.toThrow("Async error");
      });
    });

    describe("measureSync", () => {
      it("should measure sync function execution", () => {
        vi.useRealTimers();

        const profiler = new Profiler();

        const result = profiler.measureSync("syncOp", () => {
          let sum = 0;
          for (let i = 0; i < 10000; i++) {
            sum += i;
          }
          return sum;
        });

        expect(result).toBe(49995000);
        const stats = profiler.getStats();
        expect(stats.get("syncOp").count).toBe(1);
      });

      it("should track errors in measured sync functions", () => {
        const profiler = new Profiler();

        expect(() =>
          profiler.measureSync("failingSync", () => {
            throw new Error("Sync error");
          })
        ).toThrow("Sync error");
      });
    });

    describe("totalElapsed", () => {
      it("should return total elapsed nanoseconds", () => {
        vi.useRealTimers();

        const profiler = new Profiler();

        const start = Date.now();
        while (Date.now() - start < 10) {
          // busy wait
        }

        expect(profiler.totalElapsedNs).toBeGreaterThan(0);
      });

      it("should return total elapsed milliseconds", () => {
        vi.useRealTimers();

        const profiler = new Profiler();

        const start = Date.now();
        while (Date.now() - start < 10) {
          // busy wait
        }

        const elapsedNs = profiler.totalElapsedNs;
        const elapsedMs = elapsedNs / 1000000;

        expect(profiler.totalElapsedMs).toBeGreaterThan(0);
        // Both should be calculated similarly (within margin due to timing)
        expect(profiler.totalElapsedMs).toBeGreaterThanOrEqual(elapsedMs * 0.9);
      });
    });

    describe("getStats", () => {
      it("should return Map of stats for all operations", () => {
        const profiler = new Profiler();
        profiler.record("op1", 1000000);
        profiler.record("op2", 2000000);

        const stats = profiler.getStats();

        expect(stats).toBeInstanceOf(Map);
        expect(stats.size).toBe(2);
        expect(stats.get("op1")).toBeInstanceOf(Stats);
        expect(stats.get("op2")).toBeInstanceOf(Stats);
      });
    });

    describe("getPeakMemory", () => {
      it("should return peak memory from snapshots", () => {
        const profiler = new Profiler();
        profiler.memory();
        profiler.memory();

        const peak = profiler.getPeakMemory();

        expect(peak.heapUsed).toBeGreaterThan(0);
        expect(peak.heapTotal).toBeGreaterThan(0);
        expect(peak.rss).toBeGreaterThan(0);
      });

      it("should return zeros when no snapshots", () => {
        const profiler = new Profiler();

        const peak = profiler.getPeakMemory();

        expect(peak.heapUsed).toBe(0);
        expect(peak.heapTotal).toBe(0);
        expect(peak.rss).toBe(0);
      });
    });

    describe("report", () => {
      it("should generate formatted console report", () => {
        const profiler = new Profiler("TestProfile");
        profiler.record("op1", 1000000);
        profiler.record("op2", 2000000);
        profiler.memory();

        const report = profiler.report();

        expect(report).toContain("PERFORMANCE PROFILE REPORT");
        expect(report).toContain("TestProfile");
        expect(report).toContain("op1");
        expect(report).toContain("op2");
        expect(report).toContain("Memory Profile");
      });

      it("should include bottleneck analysis", () => {
        const profiler = new Profiler();
        profiler.record("fast", 1000000);
        profiler.record("slow", 10000000);

        const report = profiler.report();

        expect(report).toContain("Bottleneck Analysis");
      });
    });

    describe("toJSON", () => {
      it("should export profiler data as JSON", () => {
        vi.useRealTimers();

        const profiler = new Profiler("JSONTest");
        profiler.record("op", 1000000);
        profiler.checkpoint("cp1", { value: 42 });
        profiler.memory();

        const json = profiler.toJSON();

        expect(json.name).toBe("JSONTest");
        expect(json.timestamp).toBeDefined();
        expect(json.totalElapsedNs).toBeGreaterThan(0);
        expect(json.operations.op).toBeDefined();
        expect(json.operations.op.count).toBe(1);
        expect(json.checkpoints.length).toBe(1);
        expect(json.peakMemory).toBeDefined();
      });

      it("should include both ns and ms values in operations", () => {
        const profiler = new Profiler();
        profiler.record("op", 5000000);

        const json = profiler.toJSON();

        expect(json.operations.op.totalNs).toBe(5000000);
        expect(json.operations.op.totalMs).toBe(5);
      });
    });

    describe("toMarkdown", () => {
      it("should export as markdown table", () => {
        const profiler = new Profiler("MarkdownTest");
        profiler.record("op", 1000000);
        profiler.memory();

        const md = profiler.toMarkdown();

        expect(md).toContain("# Performance Profile: MarkdownTest");
        expect(md).toContain("## Operation Timings");
        expect(md).toContain("| Operation |");
        expect(md).toContain("| op |");
        expect(md).toContain("## Memory Profile");
      });
    });

    describe("wrap (static)", () => {
      it("should wrap async function with profiling", async () => {
        vi.useRealTimers();

        const profiler = new Profiler();
        const fn = async (x) => {
          await new Promise((resolve) => setTimeout(resolve, 5));
          return x * 2;
        };

        const wrapped = Profiler.wrap(fn, "double", profiler);
        const result = await wrapped(5);

        expect(result).toBe(10);
        const stats = profiler.getStats();
        expect(stats.get("double").count).toBe(1);
      });

      it("should create new profiler if none provided", async () => {
        const fn = async () => "result";
        const wrapped = Profiler.wrap(fn, "testOp");

        const result = await wrapped();

        expect(result).toBe("result");
      });
    });

    describe("wrapSync (static)", () => {
      it("should wrap sync function with profiling", () => {
        const profiler = new Profiler();
        const fn = (x) => x * 2;

        const wrapped = Profiler.wrapSync(fn, "double", profiler);
        const result = wrapped(5);

        expect(result).toBe(10);
        const stats = profiler.getStats();
        expect(stats.get("double").count).toBe(1);
      });

      it("should handle errors in wrapped sync function", () => {
        const profiler = new Profiler();
        const fn = () => {
          throw new Error("Wrapped error");
        };

        const wrapped = Profiler.wrapSync(fn, "failing", profiler);

        expect(() => wrapped()).toThrow("Wrapped error");
      });
    });

    describe("child", () => {
      it("should create child profiler with shared start time", () => {
        const parent = new Profiler("Parent");
        const child = parent.child("Child");

        expect(child.name).toBe("Child");
        expect(child.startTime).toBe(parent.startTime);
      });
    });

    describe("merge", () => {
      it("should merge another profiler data", () => {
        const profiler1 = new Profiler("Main");
        profiler1.record("op1", 1000000);

        const profiler2 = new Profiler("Other");
        profiler2.record("op2", 2000000);
        profiler2.checkpoint("cp");

        profiler1.merge(profiler2);

        expect(profiler1.operations.has("op1")).toBe(true);
        expect(profiler1.operations.has("op2")).toBe(true);
        expect(profiler1.checkpoints.length).toBe(1);
      });

      it("should merge with prefix", () => {
        const profiler1 = new Profiler();
        const profiler2 = new Profiler();
        profiler2.record("op", 1000000);

        profiler1.merge(profiler2, "child");

        expect(profiler1.operations.has("child.op")).toBe(true);
      });

      it("should merge durations into existing operations", () => {
        const profiler1 = new Profiler();
        profiler1.record("op", 1000000);

        const profiler2 = new Profiler();
        profiler2.record("op", 2000000);

        profiler1.merge(profiler2);

        const stats = profiler1.getStats();
        expect(stats.get("op").count).toBe(2);
        expect(stats.get("op").total).toBe(3000000);
      });
    });

    describe("reset", () => {
      it("should clear all profiler data", () => {
        const profiler = new Profiler();
        profiler.record("op", 1000000);
        profiler.checkpoint("cp");
        profiler.memory();
        profiler.start("active");

        profiler.reset();

        expect(profiler.operations.size).toBe(0);
        expect(profiler.checkpoints.length).toBe(0);
        expect(profiler.memorySnapshots.length).toBe(0);
        expect(profiler.activeOperations.size).toBe(0);
      });
    });
  });
});
