#!/usr/bin/env node
/**
 * Embedding Performance Profiler
 * 
 * Deep dive into embedding performance:
 * - Model initialization time (cold start)
 * - Warmup time
 * - Single text embedding (various lengths)
 * - Batch embedding (various batch sizes)
 * - CPU vs GPU comparison
 * - Worker thread overhead
 * - Memory during embedding
 * 
 * Run with:
 *   node scripts/profile-embedding.js [target-dir]
 *   node --expose-gc scripts/profile-embedding.js [target-dir]  # For accurate memory tracking
 * 
 * Options:
 *   --synthetic    Use synthetic data instead of real files
 *   [target-dir]   Directory to profile (default: ./test-data)
 */

import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';
import { fdir } from 'fdir';

// Suppress ONNX logging
process.env.ORT_LOGGING_LEVEL = 'ERROR';

import { Profiler, formatBytes, formatMs, MemorySnapshot, Stats } from '../src/utils/profiler.js';
import { loadConfig } from '../src/core/config.js';
import { createProcessor, CpuEmbeddingProcessor, GpuEmbeddingProcessor } from '../src/embedding/index.js';
import { resolveDevice } from '../src/embedding/detector.js';
import { smartChunk } from '../src/text/chunker.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Parse CLI arguments
const args = process.argv.slice(2);
const useSynthetic = args.includes('--synthetic');
const targetDirArg = args.find(arg => !arg.startsWith('--'));
let targetDir = targetDirArg || path.join(__dirname, '..', 'test-data');
if (!path.isAbsolute(targetDir)) {
  targetDir = path.resolve(process.cwd(), targetDir);
}

/**
 * Force garbage collection if available
 */
function forceGC() {
  if (global.gc) {
    global.gc();
    return true;
  }
  return false;
}

/**
 * Discover real files from target directory
 */
async function discoverRealFiles(directory) {
  const extensions = ['.js', '.ts', '.jsx', '.tsx', '.mjs', '.cjs'];
  
  const crawler = new fdir()
    .withFullPaths()
    .filter((filePath) => {
      const ext = path.extname(filePath);
      return extensions.includes(ext);
    })
    .exclude((dirName) => {
      return ['node_modules', '.git', 'dist', 'build', '.cache', 'coverage', '.next'].includes(dirName);
    });
  
  const files = await crawler.crawl(directory).withPromise();
  return files;
}

/**
 * Load real chunks from files in target directory
 */
async function loadRealChunks(directory, config, maxChunks = 100) {
  console.log(`\n📂 Loading real code chunks from: ${directory}`);
  
  const filePaths = await discoverRealFiles(directory);
  console.log(`  Found ${filePaths.length} code files`);
  
  const chunks = [];
  const chunksByLength = {
    tiny: [],      // < 200 chars
    short: [],     // 200-500 chars
    medium: [],    // 500-1500 chars
    long: [],      // 1500-3000 chars
    veryLong: [],  // 3000-5000 chars
    huge: []       // > 5000 chars
  };
  
  for (const filePath of filePaths) {
    if (chunks.length >= maxChunks) break;
    
    try {
      const content = await fs.readFile(filePath, 'utf-8');
      const fileChunks = smartChunk(content, filePath, config);
      
      for (const chunk of fileChunks) {
        if (chunks.length >= maxChunks) break;
        
        const len = chunk.text.length;
        let category;
        if (len < 200) category = 'tiny';
        else if (len < 500) category = 'short';
        else if (len < 1500) category = 'medium';
        else if (len < 3000) category = 'long';
        else if (len < 5000) category = 'veryLong';
        else category = 'huge';
        
        chunksByLength[category].push(chunk.text);
        chunks.push(chunk.text);
      }
    } catch (error) {
      // Skip files that can't be read
    }
  }
  
  console.log(`  Loaded ${chunks.length} chunks from real code`);
  console.log('\n  Chunk distribution by length:');
  for (const [name, arr] of Object.entries(chunksByLength)) {
    if (arr.length > 0) {
      const avgLen = arr.reduce((sum, t) => sum + t.length, 0) / arr.length;
      console.log(`    ${name.padEnd(10)}: ${arr.length} chunks (avg ${Math.round(avgLen)} chars)`);
    }
  }
  
  return { chunks, chunksByLength };
}

/**
 * Generate synthetic test texts of various lengths
 */
function generateSyntheticTexts() {
  console.log('\n📝 Generating synthetic test texts...');
  
  const baseText = `
    function calculateSum(numbers) {
      return numbers.reduce((acc, num) => acc + num, 0);
    }
    
    class DataProcessor {
      constructor(options) {
        this.options = options;
        this.cache = new Map();
      }
      
      async process(data) {
        const key = JSON.stringify(data);
        if (this.cache.has(key)) {
          return this.cache.get(key);
        }
        const result = await this.transform(data);
        this.cache.set(key, result);
        return result;
      }
    }
  `;
  
  const texts = {
    tiny: baseText.slice(0, 100),           // ~100 chars
    short: baseText.slice(0, 500),          // ~500 chars
    medium: baseText,                        // ~1000 chars
    long: baseText.repeat(3),               // ~3000 chars
    veryLong: baseText.repeat(5),           // ~5000 chars
    huge: baseText.repeat(10),              // ~10000 chars
  };
  
  console.log('  Generated synthetic texts:');
  for (const [name, text] of Object.entries(texts)) {
    console.log(`    ${name.padEnd(10)}: ${text.length} chars`);
  }
  
  return texts;
}

/**
 * Get test texts (real or synthetic)
 */
async function getTestTexts(config) {
  if (useSynthetic) {
    return generateSyntheticTexts();
  }
  
  const { chunksByLength } = await loadRealChunks(targetDir, config, 200);
  
  // Select representative chunks from each category
  const testTexts = {};
  for (const [name, arr] of Object.entries(chunksByLength)) {
    if (arr.length > 0) {
      // Pick the median-length chunk for better representation
      const sorted = [...arr].sort((a, b) => a.length - b.length);
      testTexts[name] = sorted[Math.floor(sorted.length / 2)];
    }
  }
  
  // Fallback to synthetic if no chunks found
  if (Object.keys(testTexts).length === 0) {
    console.log('  ⚠️ No real chunks found, falling back to synthetic');
    return generateSyntheticTexts();
  }
  
  return testTexts;
}

/**
 * Generate batches of various sizes from test texts
 */
function generateBatches(testTexts) {
  const sizes = [1, 4, 8, 16, 32, 64];
  const batches = {};
  
  // Get a medium-length text for batching
  const batchText = testTexts.medium || testTexts.short || Object.values(testTexts)[0];
  
  for (const size of sizes) {
    batches[size] = [];
    for (let i = 0; i < size; i++) {
      batches[size].push(batchText);
    }
  }
  
  return batches;
}

/**
 * Profile cold start initialization
 */
async function profileColdStart(config, device) {
  console.log(`\n🔄 Profiling ${device.toUpperCase()} cold start...`);
  
  const profiler = new Profiler(`ColdStart_${device}`);
  profiler.memory('before_init');
  
  const testConfig = { ...config, device };
  
  profiler.start('model_init');
  try {
    const processor = await createProcessor(testConfig);
    profiler.end('model_init');
    
    profiler.memory('after_init');
    
    // Get init stats
    const stats = profiler.getStats();
    const initTime = stats.get('model_init');
    console.log(`  Init time: ${formatMs(initTime.avg / 1000000)}`);
    console.log(`  Memory delta: ${formatBytes(profiler.getPeakMemory().heapUsed)}`);
    
    // Cleanup
    if (processor.dispose) {
      await processor.dispose();
    }
    
    return profiler;
  } catch (error) {
    profiler.end('model_init', error);
    console.log(`  ⚠️ Failed: ${error.message}`);
    return profiler;
  }
}

/**
 * Profile warmup performance
 */
async function profileWarmup(config, device) {
  console.log(`\n🔥 Profiling ${device.toUpperCase()} warmup...`);
  
  const profiler = new Profiler(`Warmup_${device}`);
  const testConfig = { ...config, device };
  
  try {
    const processor = await createProcessor(testConfig);
    
    // Profile warmup calls
    profiler.memory('before_warmup');
    
    for (let i = 0; i < 5; i++) {
      profiler.start(`warmup_call_${i}`);
      await processor.embedSingle('Test warmup text for embedding model.');
      profiler.end(`warmup_call_${i}`);
    }
    
    profiler.memory('after_warmup');
    
    // Print warmup times
    const stats = profiler.getStats();
    console.log('  Warmup call times:');
    for (let i = 0; i < 5; i++) {
      const s = stats.get(`warmup_call_${i}`);
      console.log(`    Call ${i + 1}: ${formatMs(s.avg / 1000000)}`);
    }
    
    if (processor.dispose) {
      await processor.dispose();
    }
    
    return profiler;
  } catch (error) {
    console.log(`  ⚠️ Failed: ${error.message}`);
    return profiler;
  }
}

/**
 * Profile single text embedding with various lengths
 */
async function profileSingleEmbedding(config, device, testTexts) {
  console.log(`\n📝 Profiling ${device.toUpperCase()} single text embedding...`);
  
  const profiler = new Profiler(`SingleEmbed_${device}`);
  const testConfig = { ...config, device };
  
  try {
    const processor = await createProcessor(testConfig);
    
    // Warmup
    await processor.embedSingle('Warmup text');
    
    // Test each text length
    const iterations = 10;
    
    for (const [name, text] of Object.entries(testTexts)) {
      profiler.memory(`before_${name}`);
      
      for (let i = 0; i < iterations; i++) {
        profiler.start(`embed_${name}`);
        await processor.embedSingle(text);
        profiler.end(`embed_${name}`);
      }
      
      profiler.memory(`after_${name}`);
    }
    
    // Print results
    const stats = profiler.getStats();
    console.log('\n  Results by text length:');
    console.log('  | Length     | Chars    | Avg      | Min      | Max      |');
    console.log('  |------------|----------|----------|----------|----------|');
    
    for (const [name, text] of Object.entries(testTexts)) {
      const s = stats.get(`embed_${name}`);
      if (s) {
        console.log(`  | ${name.padEnd(10)} | ${String(text.length).padStart(8)} | ${formatMs(s.avg / 1000000).padStart(8)} | ${formatMs(s.min / 1000000).padStart(8)} | ${formatMs(s.max / 1000000).padStart(8)} |`);
      }
    }
    
    console.log('');
    
    if (processor.dispose) {
      await processor.dispose();
    }
    
    return profiler;
  } catch (error) {
    console.log(`  ⚠️ Failed: ${error.message}`);
    return profiler;
  }
}

/**
 * Profile batch embedding with various batch sizes
 */
async function profileBatchEmbedding(config, device, testTexts) {
  console.log(`\n📦 Profiling ${device.toUpperCase()} batch embedding...`);
  
  const profiler = new Profiler(`BatchEmbed_${device}`);
  const testConfig = { ...config, device };
  const batches = generateBatches(testTexts);
  
  try {
    const processor = await createProcessor(testConfig);
    
    // Warmup
    await processor.embedSingle('Warmup text');
    
    // Test each batch size
    const iterations = 5;
    
    for (const [size, batch] of Object.entries(batches)) {
      profiler.memory(`before_batch_${size}`);
      
      for (let i = 0; i < iterations; i++) {
        profiler.start(`batch_${size}`);
        
        // Embed each item in batch (sequential for now)
        for (const text of batch) {
          await processor.embedSingle(text);
        }
        
        profiler.end(`batch_${size}`);
      }
      
      profiler.memory(`after_batch_${size}`);
    }
    
    // Print results
    const stats = profiler.getStats();
    console.log('\n  Results by batch size:');
    console.log('  | Batch Size | Total    | Per Item | Min      | Max        |');
    console.log('  |------------|----------|----------|----------|------------|');
    
    for (const size of Object.keys(batches)) {
      const s = stats.get(`batch_${size}`);
      const perItem = s.avg / parseInt(size);
      console.log(`  | ${String(size).padStart(10)} | ${formatMs(s.avg / 1000000).padStart(8)} | ${formatMs(perItem / 1000000).padStart(8)} | ${formatMs(s.min / 1000000).padStart(8)} | ${formatMs(s.max / 1000000).padStart(10)} |`);
    }
    
    console.log('');
    
    if (processor.dispose) {
      await processor.dispose();
    }
    
    return profiler;
  } catch (error) {
    console.log(`  ⚠️ Failed: ${error.message}`);
    return profiler;
  }
}

/**
 * Profile memory usage during embedding
 */
async function profileMemoryUsage(config, device, testTexts) {
  console.log(`\n💾 Profiling ${device.toUpperCase()} memory usage...`);
  
  const profiler = new Profiler(`Memory_${device}`);
  const testConfig = { ...config, device };
  
  // Get a medium-length text for memory profiling
  const testText = testTexts.medium || testTexts.short || Object.values(testTexts)[0];
  
  forceGC();
  profiler.memory('baseline');
  
  try {
    const processor = await createProcessor(testConfig);
    profiler.memory('after_model_load');
    
    // Warmup
    await processor.embedSingle('Warmup');
    forceGC();
    profiler.memory('after_warmup');
    
    // Embed increasingly large batches and track memory
    const sizes = [10, 25, 50, 100];
    
    for (const size of sizes) {
      forceGC();
      profiler.memory(`before_${size}`);
      
      const embeddings = [];
      for (let i = 0; i < size; i++) {
        const result = await processor.embedSingle(testText);
        embeddings.push(result);
      }
      
      profiler.memory(`after_${size}`);
      
      // Report memory for this batch
      const memBefore = profiler.memorySnapshots.find(s => s.label === `before_${size}`);
      const memAfter = profiler.memorySnapshots.find(s => s.label === `after_${size}`);
      
      if (memBefore && memAfter) {
        const delta = MemorySnapshot.delta(memBefore, memAfter);
        console.log(`  ${size} embeddings: +${formatBytes(delta.heapUsed)} heap`);
      }
    }
    
    if (processor.dispose) {
      await processor.dispose();
    }
    
    forceGC();
    profiler.memory('after_cleanup');
    
    return profiler;
  } catch (error) {
    console.log(`  ⚠️ Failed: ${error.message}`);
    return profiler;
  }
}

/**
 * Compare CPU vs GPU performance
 */
async function compareCpuVsGpu(config, testTexts) {
  console.log('\n⚔️ CPU vs GPU Comparison...');
  
  // Get a medium-length text for comparison
  const testText = testTexts.medium || testTexts.short || Object.values(testTexts)[0];
  const iterations = 20;
  
  // Profile CPU
  console.log('\n  Running CPU tests...');
  const cpuTimes = [];
  
  try {
    const cpuProcessor = await createProcessor({ ...config, device: 'cpu' });
    await cpuProcessor.embedSingle('Warmup');
    
    for (let i = 0; i < iterations; i++) {
      const start = process.hrtime.bigint();
      await cpuProcessor.embedSingle(testText);
      const end = process.hrtime.bigint();
      cpuTimes.push(Number(end - start));
    }
    
    if (cpuProcessor.dispose) {
      await cpuProcessor.dispose();
    }
  } catch (error) {
    console.log(`  CPU failed: ${error.message}`);
  }
  
  forceGC();
  
  // Profile GPU
  console.log('  Running GPU tests...');
  const gpuTimes = [];
  let gpuAvailable = false;
  
  try {
    const device = await resolveDevice('auto');
    if (device === 'cpu') {
      console.log('  GPU not available, skipping GPU tests');
    } else {
      gpuAvailable = true;
      const gpuProcessor = await createProcessor({ ...config, device: 'auto' });
      await gpuProcessor.embedSingle('Warmup');
      
      for (let i = 0; i < iterations; i++) {
        const start = process.hrtime.bigint();
        await gpuProcessor.embedSingle(testText);
        const end = process.hrtime.bigint();
        gpuTimes.push(Number(end - start));
      }
      
      if (gpuProcessor.dispose) {
        await gpuProcessor.dispose();
      }
    }
  } catch (error) {
    console.log(`  GPU failed: ${error.message}`);
  }
  
  // Compare results
  if (cpuTimes.length > 0 && gpuTimes.length > 0) {
    const cpuStats = new Stats(cpuTimes);
    const gpuStats = new Stats(gpuTimes);
    
    console.log('\n  Comparison Results:');
    console.log('  | Device   | Avg      | P95      | Speedup  |');
    console.log('  |----------|----------|----------|----------|');
    console.log(`  | CPU      | ${formatMs(cpuStats.avg / 1000000).padStart(8)} | ${formatMs(cpuStats.p95 / 1000000).padStart(8)} | baseline |`);
    
    const speedup = cpuStats.avg / gpuStats.avg;
    console.log(`  | GPU      | ${formatMs(gpuStats.avg / 1000000).padStart(8)} | ${formatMs(gpuStats.p95 / 1000000).padStart(8)} | ${speedup.toFixed(1)}x      |`);
    console.log('');
  } else if (cpuTimes.length > 0) {
    const cpuStats = new Stats(cpuTimes);
    console.log(`\n  CPU only: Avg ${formatMs(cpuStats.avg / 1000000)}, P95 ${formatMs(cpuStats.p95 / 1000000)}`);
  }
  
  return gpuAvailable;
}

/**
 * Compare FP32 vs FP16 precision on GPU
 * FP16 can provide 20-40% speedup with minimal quality loss
 */
async function compareFp32VsFp16(config, testTexts) {
  console.log('\n📊 FP32 vs FP16 Comparison (GPU only)...');
  
  // Get a medium-length text for comparison
  const testText = testTexts.medium || testTexts.short || Object.values(testTexts)[0];
  const batchText = Array(32).fill(testText);  // Test with batch of 32
  const iterations = 10;
  
  const results = {};
  
  for (const dtype of ['fp32', 'fp16']) {
    console.log(`\n  Testing ${dtype.toUpperCase()}...`);
    const times = [];
    const batchTimes = [];
    
    try {
      // Create processor with specific dtype
      const testConfig = { 
        ...config, 
        device: 'auto',
        dtype: dtype 
      };
      
      const processor = new GpuEmbeddingProcessor(testConfig);
      await processor.initialize();
      
      // Warmup
      for (let i = 0; i < 3; i++) {
        await processor.embedSingle('Warmup text for model');
      }
      
      // Single embedding tests
      for (let i = 0; i < iterations; i++) {
        const start = process.hrtime.bigint();
        await processor.embedSingle(testText);
        const end = process.hrtime.bigint();
        times.push(Number(end - start));
      }
      
      // Batch embedding tests
      for (let i = 0; i < iterations; i++) {
        const start = process.hrtime.bigint();
        await processor.embedBatch(batchText);
        const end = process.hrtime.bigint();
        batchTimes.push(Number(end - start));
      }
      
      results[dtype] = {
        single: new Stats(times),
        batch: new Stats(batchTimes),
        success: true
      };
      
      if (processor.dispose) {
        await processor.dispose();
      }
      
    } catch (error) {
      console.log(`  ${dtype.toUpperCase()} failed: ${error.message}`);
      results[dtype] = { success: false, error: error.message };
    }
    
    forceGC();
  }
  
  // Print comparison results
  if (results.fp32?.success && results.fp16?.success) {
    console.log('\n  FP32 vs FP16 Results:');
    console.log('  | Metric           | FP32      | FP16      | Speedup  |');
    console.log('  |------------------|-----------|-----------|----------|');
    
    const fp32Single = results.fp32.single;
    const fp16Single = results.fp16.single;
    const singleSpeedup = fp32Single.avg / fp16Single.avg;
    console.log(`  | Single (avg)     | ${formatMs(fp32Single.avg / 1000000).padStart(9)} | ${formatMs(fp16Single.avg / 1000000).padStart(9)} | ${singleSpeedup.toFixed(2)}x     |`);
    
    const fp32Batch = results.fp32.batch;
    const fp16Batch = results.fp16.batch;
    const batchSpeedup = fp32Batch.avg / fp16Batch.avg;
    console.log(`  | Batch32 (avg)    | ${formatMs(fp32Batch.avg / 1000000).padStart(9)} | ${formatMs(fp16Batch.avg / 1000000).padStart(9)} | ${batchSpeedup.toFixed(2)}x     |`);
    
    const fp32PerItem = fp32Batch.avg / 32;
    const fp16PerItem = fp16Batch.avg / 32;
    console.log(`  | Per-item (batch) | ${formatMs(fp32PerItem / 1000000).padStart(9)} | ${formatMs(fp16PerItem / 1000000).padStart(9)} | ${(fp32PerItem / fp16PerItem).toFixed(2)}x     |`);
    
    console.log('');
    console.log('  💡 Recommendation:');
    if (singleSpeedup >= 1.15 || batchSpeedup >= 1.15) {
      console.log('     FP16 provides significant speedup - consider enabling via config.dtype = "fp16"');
    } else {
      console.log('     FP16 speedup is marginal on this GPU - stick with FP32 for maximum compatibility');
    }
    console.log('');
  } else {
    console.log('\n  ⚠️ Could not complete FP16 comparison');
    if (!results.fp32?.success) console.log(`     FP32 error: ${results.fp32?.error}`);
    if (!results.fp16?.success) console.log(`     FP16 error: ${results.fp16?.error}`);
  }
  
  return results;
}

/**
 * Main profiling function
 */
async function runProfile() {
  console.log('=========================================================================');
  console.log('                    EMBEDDING PERFORMANCE PROFILER                       ');
  console.log('=========================================================================');
  console.log();
  
  const gcAvailable = forceGC();
  console.log(`GC available: ${gcAvailable ? 'Yes' : 'No (run with --expose-gc)'}`);
  console.log(`Data source: ${useSynthetic ? 'Synthetic' : 'Real files'}`);
  console.log(`Target directory: ${targetDir}`);
  
  // Load config
  const config = await loadConfig(process.cwd());
  console.log(`Model: ${config.embeddingModel}`);
  
  // Detect available device
  const availableDevice = await resolveDevice('auto');
  console.log(`Available device: ${availableDevice}`);
  
  // Get test texts (real or synthetic)
  const testTexts = await getTestTexts(config);
  
  if (Object.keys(testTexts).length === 0) {
    console.log('\n⚠️ No test texts available. Try --synthetic flag or different target directory.');
    process.exit(1);
  }
  
  const allProfilers = [];
  
  // Cold start profiling
  const cpuColdStart = await profileColdStart(config, 'cpu');
  allProfilers.push(cpuColdStart);
  forceGC();
  
  if (availableDevice !== 'cpu') {
    const gpuColdStart = await profileColdStart(config, availableDevice);
    allProfilers.push(gpuColdStart);
    forceGC();
  }
  
  // Warmup profiling
  const cpuWarmup = await profileWarmup(config, 'cpu');
  allProfilers.push(cpuWarmup);
  forceGC();
  
  // Single embedding profiling (CPU only to save time)
  const cpuSingle = await profileSingleEmbedding(config, 'cpu', testTexts);
  allProfilers.push(cpuSingle);
  forceGC();
  
  // Batch embedding profiling
  const cpuBatch = await profileBatchEmbedding(config, 'cpu', testTexts);
  allProfilers.push(cpuBatch);
  forceGC();
  
  // Memory profiling
  const cpuMemory = await profileMemoryUsage(config, 'cpu', testTexts);
  allProfilers.push(cpuMemory);
  forceGC();
  
  // CPU vs GPU comparison
  const gpuAvailable = await compareCpuVsGpu(config, testTexts);
  
  // FP32 vs FP16 comparison (only if GPU is available)
  if (gpuAvailable) {
    await compareFp32VsFp16(config, testTexts);
  }
  
  // Merge all profilers for final report
  const mainProfiler = new Profiler('EmbeddingProfile');
  for (const p of allProfilers) {
    mainProfiler.merge(p);
  }
  
  // Save JSON report
  const jsonReport = mainProfiler.toJSON();
  jsonReport.dataSource = useSynthetic ? 'synthetic' : 'real';
  jsonReport.targetDirectory = targetDir;
  
  const reportPath = path.join(__dirname, '..', 'profile-embedding-results.json');
  await fs.writeFile(reportPath, JSON.stringify(jsonReport, null, 2));
  console.log(`\n📄 JSON report saved to: ${reportPath}`);
  
  console.log('\n✅ Embedding profiling complete!');
}

// Run the profiler
runProfile()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error('\n❌ Profiling failed:', error);
    process.exit(1);
  });
