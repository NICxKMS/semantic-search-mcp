#!/usr/bin/env node
/**
 * GPU vs CPU Performance Benchmark
 * 
 * Tests embedding generation performance across different devices:
 * - DirectML (Windows GPU)
 * - CUDA (NVIDIA GPU)
 * - CPU (WASM backend)
 * 
 * Usage: node scripts/benchmark-gpu-cpu.js
 */

import { resolveDevice, getPipeline } from "../lib/gpu-detector.js";
import os from "os";

const TEST_TEXTS = [
  "function getUserById(id) { return users.find(u => u.id === id); }",
  "export class AuthService { constructor(config) { this.config = config; } }",
  "const handleSubmit = async (e) => { e.preventDefault(); await api.post('/submit', data); }",
  "import React, { useState, useEffect } from 'react'; export default function App() { }",
  "async function fetchData(url) { const response = await fetch(url); return response.json(); }",
  "const calculateTotal = (items) => items.reduce((sum, item) => sum + item.price, 0);",
  "export const useAuth = () => { const [user, setUser] = useState(null); return { user, setUser }; }",
  "class DatabaseConnection { async connect() { this.client = await MongoClient.connect(uri); } }",
  "const router = express.Router(); router.get('/api/users', async (req, res) => { });",
  "function debounce(fn, delay) { let timer; return (...args) => { clearTimeout(timer); timer = setTimeout(() => fn(...args), delay); }; }"
];

const MODEL_NAME = "Xenova/e5-base-v2";

async function runBenchmark(device, embedder, iterations = 10) {
  console.log(`\n${"=".repeat(60)}`);
  console.log(`Benchmarking: ${device.toUpperCase()}`);
  console.log(`${"=".repeat(60)}`);
  
  const times = [];
  const batchTimes = [];
  
  // Warm-up
  console.log("Warming up...");
  await embedder("warm up text", { pooling: "mean", normalize: true });
  
  // Single embedding benchmark
  console.log(`\nSingle Embedding Test (${iterations} iterations):`);
  for (let i = 0; i < iterations; i++) {
    const text = TEST_TEXTS[i % TEST_TEXTS.length];
    const start = performance.now();
    await embedder(text, { pooling: "mean", normalize: true });
    const elapsed = performance.now() - start;
    times.push(elapsed);
    process.stdout.write(`  Iteration ${i + 1}: ${elapsed.toFixed(2)}ms\r`);
  }
  console.log();
  
  const avgSingle = times.reduce((a, b) => a + b, 0) / times.length;
  const minSingle = Math.min(...times);
  const maxSingle = Math.max(...times);
  
  console.log(`  Average: ${avgSingle.toFixed(2)}ms`);
  console.log(`  Min: ${minSingle.toFixed(2)}ms`);
  console.log(`  Max: ${maxSingle.toFixed(2)}ms`);
  console.log(`  Throughput: ${(1000 / avgSingle).toFixed(1)} embeddings/sec`);
  
  // Batch embedding benchmark (sequential)
  console.log(`\nBatch Test (${TEST_TEXTS.length} texts, ${iterations / 2} batches):`);
  for (let i = 0; i < iterations / 2; i++) {
    const start = performance.now();
    for (const text of TEST_TEXTS) {
      await embedder(text, { pooling: "mean", normalize: true });
    }
    const elapsed = performance.now() - start;
    batchTimes.push(elapsed);
    process.stdout.write(`  Batch ${i + 1}: ${elapsed.toFixed(2)}ms (${(elapsed / TEST_TEXTS.length).toFixed(2)}ms/text)\r`);
  }
  console.log();
  
  const avgBatch = batchTimes.reduce((a, b) => a + b, 0) / batchTimes.length;
  const avgPerText = avgBatch / TEST_TEXTS.length;
  
  console.log(`  Average batch: ${avgBatch.toFixed(2)}ms`);
  console.log(`  Average per text: ${avgPerText.toFixed(2)}ms`);
  console.log(`  Throughput: ${(1000 / avgPerText).toFixed(1)} embeddings/sec`);
  
  return {
    device,
    avgSingle,
    minSingle,
    maxSingle,
    avgBatch,
    avgPerText,
    throughput: 1000 / avgPerText
  };
}

async function main() {
  console.log("╔══════════════════════════════════════════════════════════╗");
  console.log("║         GPU vs CPU Embedding Benchmark                   ║");
  console.log("╠══════════════════════════════════════════════════════════╣");
  console.log(`║ Model: ${MODEL_NAME.padEnd(49)}║`);
  console.log(`║ Test texts: ${TEST_TEXTS.length.toString().padEnd(45)}║`);
  console.log(`║ CPU: ${os.cpus()[0].model.substring(0, 50).padEnd(51)}║`);
  console.log(`║ Platform: ${os.platform()} ${os.arch()}`.padEnd(59) + "║");
  console.log("╚══════════════════════════════════════════════════════════╝");
  
  const results = [];
  
  // Test GPU (DirectML/CUDA)
  try {
    console.log("\n[1/2] Testing GPU...");
    const gpuDevice = await resolveDevice("auto");
    
    if (gpuDevice !== "cpu") {
      console.log(`Detected GPU device: ${gpuDevice}`);
      const pipeline = await getPipeline(gpuDevice);
      const gpuEmbedder = await pipeline("feature-extraction", MODEL_NAME, {
        device: gpuDevice,
        device_id: 0,
        dtype: "fp16"
      });
      
      const gpuResult = await runBenchmark(gpuDevice, gpuEmbedder);
      results.push(gpuResult);
    } else {
      console.log("No GPU detected, skipping GPU benchmark");
    }
  } catch (error) {
    console.error("GPU benchmark failed:", error.message);
  }
  
  // Test CPU
  try {
    console.log("\n[2/2] Testing CPU...");
    const { env } = await import("@xenova/transformers");
    
    // Configure ONNX threading
    const numThreads = os.cpus().length;
    if (env.backends?.onnx?.wasm) {
      env.backends.onnx.wasm.numThreads = numThreads;
    }
    console.log(`Using ${numThreads} CPU threads`);
    
    const cpuPipeline = await getPipeline("cpu");
    const cpuEmbedder = await cpuPipeline("feature-extraction", MODEL_NAME);
    
    const cpuResult = await runBenchmark("cpu", cpuEmbedder);
    results.push(cpuResult);
  } catch (error) {
    console.error("CPU benchmark failed:", error.message);
  }
  
  // Summary
  console.log("\n" + "═".repeat(60));
  console.log("SUMMARY");
  console.log("═".repeat(60));
  
  if (results.length === 0) {
    console.log("No benchmarks completed!");
    return;
  }
  
  console.log("\n┌────────────┬──────────────┬──────────────┬──────────────┐");
  console.log("│ Device     │ Avg (ms)     │ Throughput   │ Relative     │");
  console.log("├────────────┼──────────────┼──────────────┼──────────────┤");
  
  const fastest = Math.min(...results.map(r => r.avgPerText));
  
  for (const r of results) {
    const relative = (r.avgPerText / fastest).toFixed(2) + "x";
    console.log(
      `│ ${r.device.padEnd(10)} │ ${r.avgPerText.toFixed(2).padStart(10)}ms │ ${r.throughput.toFixed(1).padStart(8)}/s   │ ${relative.padStart(10)}   │`
    );
  }
  
  console.log("└────────────┴──────────────┴──────────────┴──────────────┘");
  
  // Speedup calculation
  if (results.length === 2) {
    const gpuResult = results.find(r => r.device !== "cpu");
    const cpuResult = results.find(r => r.device === "cpu");
    
    if (gpuResult && cpuResult) {
      const speedup = cpuResult.avgPerText / gpuResult.avgPerText;
      console.log(`\n🚀 GPU Speedup: ${speedup.toFixed(2)}x faster than CPU`);
      
      // Estimate for larger workloads
      console.log("\nEstimated indexing time:");
      console.log("┌──────────────┬────────────────┬────────────────┐");
      console.log("│ Files        │ GPU            │ CPU            │");
      console.log("├──────────────┼────────────────┼────────────────┤");
      
      for (const fileCount of [100, 500, 1000, 5000]) {
        const chunksEstimate = fileCount * 5; // ~5 chunks per file
        const gpuTime = (chunksEstimate * gpuResult.avgPerText / 1000).toFixed(1);
        const cpuTime = (chunksEstimate * cpuResult.avgPerText / 1000).toFixed(1);
        console.log(
          `│ ${fileCount.toString().padEnd(12)} │ ${gpuTime.padStart(10)}s    │ ${cpuTime.padStart(10)}s    │`
        );
      }
      
      console.log("└──────────────┴────────────────┴────────────────┘");
    }
  }
  
  console.log("\nBenchmark complete!");
}

main().catch(console.error);
