#!/usr/bin/env node
/**
 * Deep GPU vs CPU Benchmark with Real Test Data
 * 
 * Tests embedding performance using actual code files from test-data
 * 
 * Run with: node --expose-gc scripts/benchmark-deep.js
 */

import { resolveDevice, getPipeline } from "../lib/gpu-detector.js";
import { smartChunk } from "../lib/utils.js";
import fs from "fs/promises";
import path from "path";
import os from "os";

// Suppress ONNX Runtime verbose logging
process.env.ORT_LOGGING_LEVEL = "ERROR";

const MODEL_NAME = "Xenova/all-MiniLM-L12-v2";
const TEST_DATA_DIR = "./test-data";
const WARMUP_BATCHES = 5;
const WARMUP_BATCH_SIZE = 32;

// Collect real code files
async function collectTestFiles(dir, extensions = [".js", ".ts", ".jsx", ".tsx"], maxFiles = 5000) {
  const files = [];
  
  async function walk(currentDir) {
    if (files.length >= maxFiles) return;
    
    try {
      const entries = await fs.readdir(currentDir, { withFileTypes: true });
      
      for (const entry of entries) {
        if (files.length >= maxFiles) break;
        
        const fullPath = path.join(currentDir, entry.name);
        
        if (entry.isDirectory() && !entry.name.startsWith('.') && entry.name !== 'node_modules') {
          await walk(fullPath);
        } else if (entry.isFile()) {
          const ext = path.extname(entry.name);
          if (extensions.includes(ext)) {
            files.push(fullPath);
          }
        }
      }
    } catch (e) {
      // Skip inaccessible directories
    }
  }
  
  await walk(dir);
  return files;
}

async function loadTestChunks(files, config = { chunkSize: 25, chunkOverlap: 5 }) {
  const chunks = [];
  
  for (const file of files) {
    try {
      const content = await fs.readFile(file, "utf-8");
      const fileChunks = smartChunk(content, file, config);
      chunks.push(...fileChunks.map(c => c.text));
    } catch (e) {
      // Skip unreadable files
    }
  }
  
  return chunks;
}

/** Force garbage collection if available */
function forceGC() {
  if (global.gc) {
    global.gc();
    return true;
  }
  return false;
}

/** Proper warm-up: multiple batched calls to reach thermal equilibrium + JIT compilation */
async function warmUp(embedder, texts, batchSize = WARMUP_BATCH_SIZE, batches = WARMUP_BATCHES) {
  console.log(`  Warming up (${batches} batches of ${batchSize})...`);
  const sample = texts.slice(0, batchSize);
  for (let i = 0; i < batches; i++) {
    await embedder(sample, { pooling: "mean", normalize: true });
  }
  console.log("  Warm-up complete.");
}

async function benchmarkBatched(embedder, texts, label, batchSize = 32) {
  console.log(`\n${label} - Batched (${texts.length} chunks, batch=${batchSize}):`);
  
  const start = performance.now();
  for (let i = 0; i < texts.length; i += batchSize) {
    const batch = texts.slice(i, i + batchSize);
    await embedder(batch, { pooling: "mean", normalize: true });
  }
  const elapsed = performance.now() - start;
  
  console.log(`  Total: ${(elapsed / 1000).toFixed(2)}s`);
  console.log(`  Per chunk: ${(elapsed / texts.length).toFixed(2)}ms`);
  console.log(`  Throughput: ${(1000 / (elapsed / texts.length)).toFixed(1)} embeddings/sec`);
  
  return {
    totalMs: elapsed,
    perChunkMs: elapsed / texts.length,
    throughput: 1000 / (elapsed / texts.length)
  };
}

async function main() {
  // Check for --expose-gc
  const hasGC = typeof global.gc === 'function';
  
  console.log("╔══════════════════════════════════════════════════════════╗");
  console.log("║   Deep GPU vs CPU Benchmark - Real Test Data             ║");
  console.log("╠══════════════════════════════════════════════════════════╣");
  console.log(`║ Model: ${MODEL_NAME.padEnd(49)}║`);
  console.log(`║ CPU: ${os.cpus()[0].model.substring(0, 50).padEnd(51)}║`);
  console.log(`║ Test Data: ${TEST_DATA_DIR.padEnd(45)}║`);
  console.log(`║ GC Control: ${(hasGC ? "ENABLED" : "DISABLED (run with --expose-gc)").padEnd(44)}║`);
  console.log("╚══════════════════════════════════════════════════════════╝");

  // Load real test data
  console.log("\n=== Loading Real Test Data ===");
  const files = await collectTestFiles(TEST_DATA_DIR, [".js", ".ts", ".jsx", ".tsx",".css",".html",".json",".md",".py",".rb",".rs",".sh",".sql",".txt",".vue",".xml",".yml",".yaml"], 5000);
  console.log(`Found ${files.length} source files`);
  
  const chunks = await loadTestChunks(files);
  console.log(`Generated ${chunks.length} chunks`);
  
  if (chunks.length === 0) {
    console.error("No chunks generated! Check test-data directory.");
    return;
  }

  const testChunks = chunks;
  console.log(`Testing with ${testChunks.length} chunks`);

  const results = [];

  // ============================================
  // Test 1: GPU (DirectML) - Batched Only
  // ============================================
  console.log("\n=== Test 1: GPU (DirectML) ===");
  let gpuEmbedder = null;
  try {
    const gpuDevice = await resolveDevice("auto");
    if (gpuDevice !== "cpu") {
      console.log(`Device: ${gpuDevice}`);
      const pipeline = await getPipeline(gpuDevice);
      
      console.log(`\n--- Precision: fp32 ---`);
      gpuEmbedder = await pipeline("feature-extraction", MODEL_NAME, {
        device: gpuDevice,
        device_id: 0,
        dtype: "fp32"
      });
      
      // Proper warm-up
      await warmUp(gpuEmbedder, testChunks);
      
      // Batched tests only (skip sequential - too slow and unfairly warms GPU)
      for (const batchSize of [8, 16, 32]) {
        const batchResult = await benchmarkBatched(gpuEmbedder, testChunks, "GPU fp32", batchSize);
        results.push({ device: `GPU b${batchSize}`, ...batchResult });
      }
    } else {
      console.log("No GPU available");
    }
  } catch (e) {
    console.error("GPU test failed:", e.message);
  } finally {
    // Cleanup GPU resources
    if (gpuEmbedder) {
      try {
        await gpuEmbedder.dispose?.();
        console.log("  [Cleanup] GPU model disposed");
      } catch { /* ignore */ }
    }
  }

  // GC barrier between GPU and CPU tests
  if (forceGC()) {
    console.log("\n  [GC] Forced garbage collection");
    await new Promise(r => setTimeout(r, 100)); // Let finalizers run
  }

  // ============================================
  // Test 2: CPU (ONNX WASM) - Batched Only
  // ============================================
  console.log("\n=== Test 2: CPU (ONNX WASM) ===");
  const { env } = await import("@xenova/transformers");
  
  // Suppress Xenova transformer logs
  env.logLevel = 'error';
  
  // Use optimal thread count (usually physical cores)
  const threads = Math.min(8, os.cpus().length);
  console.log(`\n--- Threads: ${threads} ---`);
  if (env.backends?.onnx?.wasm) {
    env.backends.onnx.wasm.numThreads = threads;
  }
  
  let cpuEmbedder = null;
  try {
    const cpuPipeline = await getPipeline("cpu");
    cpuEmbedder = await cpuPipeline("feature-extraction", MODEL_NAME);
    
    // Proper warm-up
    await warmUp(cpuEmbedder, testChunks);
    
    // Batched tests only
    for (const batchSize of [8, 16, 32]) {
      const cpuBatchResult = await benchmarkBatched(cpuEmbedder, testChunks, `CPU ${threads}t`, batchSize);
      results.push({ device: `CPU b${batchSize}`, ...cpuBatchResult });
    }
  } finally {
    // Cleanup CPU resources
    if (cpuEmbedder) {
      try {
        await cpuEmbedder.dispose?.();
        console.log("  [Cleanup] CPU model disposed");
      } catch { /* ignore */ }
    }
  }

  // ============================================
  // Summary
  // ============================================
  console.log("\n" + "═".repeat(60));
  console.log("SUMMARY - Real Test Data");
  console.log("═".repeat(60));
  
  console.log(`\nTest data: ${files.length} files, ${testChunks.length} chunks`);
  
  console.log("\n┌────────────────┬───────────────┬───────────────┬──────────────┐");
  console.log("│ Device         │ Per chunk     │ Throughput    │ Relative     │");
  console.log("├────────────────┼───────────────┼───────────────┼──────────────┤");
  
  const fastest = Math.min(...results.map(r => r.perChunkMs));
  
  for (const r of results) {
    const relative = (r.perChunkMs / fastest).toFixed(2) + "x";
    console.log(
      `│ ${r.device.padEnd(14)} │ ${r.perChunkMs.toFixed(2).padStart(9)}ms   │ ${r.throughput.toFixed(1).padStart(9)}/s   │ ${relative.padStart(10)}   │`
    );
  }
  
  console.log("└────────────────┴───────────────┴───────────────┴──────────────┘");

  // Best config
  const best = results.reduce((a, b) => a.throughput > b.throughput ? a : b);
  console.log(`\n🏆 Best configuration: ${best.device}`);
  console.log(`   Throughput: ${best.throughput.toFixed(1)} embeddings/sec`);
  console.log(`   Per chunk: ${best.perChunkMs.toFixed(2)}ms`);

  // Estimate for full codebase
  console.log("\n📊 Estimated indexing time for test-data:");
  const allChunks = chunks.length;
  console.log(`   Total chunks: ${allChunks}`);
  console.log(`   Best config (${best.device}): ${((allChunks * best.perChunkMs) / 1000).toFixed(1)}s`);
  
  console.log("\nBenchmark complete!");
}

main().catch(console.error);
