#!/usr/bin/env node
/**
 * Chunking Performance Profiler
 * 
 * Deep dive into chunking performance:
 * - File loading time by size
 * - Line splitting time
 * - Boundary detection time
 * - Token estimation time
 * - Chunk creation time
 * - Memory usage per file size
 * 
 * Run with:
 *   node scripts/profile-chunking.js [target-dir]
 *   node --expose-gc scripts/profile-chunking.js [target-dir]  # For accurate memory tracking
 * 
 * Options:
 *   --synthetic    Use synthetic data instead of real files
 *   [target-dir]   Directory to profile (default: ./test-data)
 */

import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';
import { fdir } from 'fdir';

import { Profiler, formatBytes, formatMs, MemorySnapshot, Stats } from '../src/utils/profiler.js';
import { smartChunk } from '../src/text/chunker.js';
import { estimateTokens, getChunkingParams, getModelTokenLimit } from '../src/text/tokenizer.js';
import { loadConfig } from '../src/core/config.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Parse CLI arguments
const args = process.argv.slice(2);
const useSynthetic = args.includes('--synthetic');
const targetDirArg = args.find(arg => !arg.startsWith('--'));
let targetDir = targetDirArg || path.join(__dirname, '..', 'test-data');
if (!path.isAbsolute(targetDir)) {
  targetDir = path.resolve(process.cwd(), targetDir);
}

// Size bucket definitions
const SIZE_BUCKETS = {
  tiny: { min: 0, max: 1024, label: '< 1KB' },                    // < 1KB
  small: { min: 1024, max: 10 * 1024, label: '1KB - 10KB' },      // 1KB - 10KB
  medium: { min: 10 * 1024, max: 50 * 1024, label: '10KB - 50KB' }, // 10KB - 50KB
  large: { min: 50 * 1024, max: 100 * 1024, label: '50KB - 100KB' }, // 50KB - 100KB
  xlarge: { min: 100 * 1024, max: 500 * 1024, label: '100KB - 500KB' }, // 100KB - 500KB
  huge: { min: 500 * 1024, max: Infinity, label: '> 500KB' }      // > 500KB
};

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
 * Get size bucket for a file size
 */
function getSizeBucket(size) {
  for (const [name, bucket] of Object.entries(SIZE_BUCKETS)) {
    if (size >= bucket.min && size < bucket.max) {
      return name;
    }
  }
  return 'huge';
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
 * Load real files and group by size bucket
 */
async function loadRealFiles(directory) {
  console.log(`\n📂 Loading real files from: ${directory}`);
  
  const filePaths = await discoverRealFiles(directory);
  console.log(`  Found ${filePaths.length} code files`);
  
  // Group files by size bucket
  const buckets = {};
  for (const name of Object.keys(SIZE_BUCKETS)) {
    buckets[name] = [];
  }
  
  for (const filePath of filePaths) {
    try {
      const stat = await fs.stat(filePath);
      const content = await fs.readFile(filePath, 'utf-8');
      const bucket = getSizeBucket(stat.size);
      
      buckets[bucket].push({
        content,
        size: stat.size,
        name: path.relative(directory, filePath),
        path: filePath
      });
    } catch (error) {
      // Skip files that can't be read
    }
  }
  
  // Print bucket distribution
  console.log('\n  File distribution by size:');
  for (const [name, files] of Object.entries(buckets)) {
    const totalSize = files.reduce((sum, f) => sum + f.size, 0);
    console.log(`    ${name.padEnd(8)} (${SIZE_BUCKETS[name].label.padEnd(14)}): ${files.length} files, ${formatBytes(totalSize)} total`);
  }
  
  return buckets;
}

/**
 * Generate synthetic code content of specific size
 */
function generateCodeContent(targetBytes) {
  const codeTemplate = `
/**
 * Sample function documentation
 * @param {Object} options - Configuration options
 * @returns {Promise<Result>} The processed result
 */
export async function processData(options) {
  const { input, transform, validate } = options;
  
  // Validate input parameters
  if (!input || typeof input !== 'object') {
    throw new Error('Invalid input: expected object');
  }
  
  // Apply transformation
  const transformed = await transform(input);
  
  // Validate result
  if (validate && !validate(transformed)) {
    throw new Error('Validation failed');
  }
  
  return {
    success: true,
    data: transformed,
    timestamp: Date.now()
  };
}

class DataProcessor {
  constructor(config) {
    this.config = config;
    this.cache = new Map();
    this.metrics = {
      processed: 0,
      cached: 0,
      errors: 0
    };
  }
  
  async process(item) {
    const key = this.getKey(item);
    
    if (this.cache.has(key)) {
      this.metrics.cached++;
      return this.cache.get(key);
    }
    
    try {
      const result = await this.transform(item);
      this.cache.set(key, result);
      this.metrics.processed++;
      return result;
    } catch (error) {
      this.metrics.errors++;
      throw error;
    }
  }
  
  getKey(item) {
    return JSON.stringify(item);
  }
  
  async transform(item) {
    return { ...item, processed: true };
  }
  
  getMetrics() {
    return { ...this.metrics };
  }
  
  clearCache() {
    this.cache.clear();
  }
}

`;

  const templateBytes = codeTemplate.length;
  const repetitions = Math.ceil(targetBytes / templateBytes);
  let content = '';
  
  for (let i = 0; i < repetitions && content.length < targetBytes; i++) {
    // Vary the content slightly to make it more realistic
    content += codeTemplate.replace(/processData/g, `processData${i}`)
                           .replace(/DataProcessor/g, `DataProcessor${i}`);
  }
  
  return content.slice(0, targetBytes);
}

/**
 * Generate synthetic test files of various sizes
 */
function generateSyntheticFiles() {
  console.log('\n📝 Generating synthetic test files...');
  
  const sizes = {
    tiny: 1024,              // 1KB
    small: 10 * 1024,        // 10KB
    medium: 50 * 1024,       // 50KB
    large: 100 * 1024,       // 100KB
    xlarge: 500 * 1024,      // 500KB
    huge: 1024 * 1024        // 1MB
  };
  
  const buckets = {};
  for (const [name, size] of Object.entries(sizes)) {
    buckets[name] = [{
      content: generateCodeContent(size),
      size,
      name: `synthetic-${name}.js`,
      path: `synthetic/${name}.js`
    }];
    console.log(`  Generated ${name}: ${formatBytes(size)}`);
  }
  
  return buckets;
}

/**
 * Convert buckets to flat files object for profiling functions
 */
function bucketsToFiles(buckets, maxPerBucket = 5) {
  const files = {};
  
  for (const [bucketName, bucketFiles] of Object.entries(buckets)) {
    if (bucketFiles.length === 0) continue;
    
    // Take up to maxPerBucket files from each bucket, or create aggregate
    const selected = bucketFiles.slice(0, maxPerBucket);
    
    if (selected.length === 1) {
      // Single file bucket
      files[bucketName] = selected[0];
    } else {
      // Multiple files - use first one as representative
      // and aggregate others for average stats
      files[bucketName] = selected[0];
      files[bucketName].allFiles = selected;
    }
  }
  
  return files;
}

/**
 * Profile line splitting performance
 */
function profileLineSplitting(files, profiler) {
  console.log('\n📊 Profiling line splitting...');
  
  const results = {};
  
  for (const [name, file] of Object.entries(files)) {
    // Determine iterations based on file size
    const isLarge = file.size > 500 * 1024;
    const iterations = isLarge ? 3 : 10;
    
    // Profile with all files in bucket if available
    const filesToTest = file.allFiles || [file];
    
    for (const testFile of filesToTest) {
      for (let i = 0; i < iterations; i++) {
        profiler.start(`line_split_${name}`);
        const lines = testFile.content.split('\n');
        profiler.end(`line_split_${name}`);
      }
    }
    
    const stats = profiler.getStats().get(`line_split_${name}`);
    const avgSize = filesToTest.reduce((sum, f) => sum + f.size, 0) / filesToTest.length;
    const avgLines = filesToTest.reduce((sum, f) => sum + f.content.split('\n').length, 0) / filesToTest.length;
    
    results[name] = {
      size: Math.round(avgSize),
      avgMs: stats.avg / 1000000,
      lines: Math.round(avgLines),
      fileCount: filesToTest.length
    };
  }
  
  // Print results
  console.log('\n  Line Splitting Results:');
  console.log('  | Size       | Bytes    | Lines    | Files    | Avg Time | Throughput |');
  console.log('  |------------|----------|----------|----------|----------|------------|');
  
  for (const [name, result] of Object.entries(results)) {
    const throughput = (result.size / 1024 / 1024) / (result.avgMs / 1000); // MB/s
    console.log(`  | ${name.padEnd(10)} | ${formatBytes(result.size).padStart(8)} | ${String(result.lines).padStart(8)} | ${String(result.fileCount).padStart(8)} | ${formatMs(result.avgMs).padStart(8)} | ${throughput.toFixed(1).padStart(8)} MB/s |`);
  }
  
  console.log('');
  
  return results;
}

/**
 * Profile token estimation performance
 */
function profileTokenEstimation(files, profiler) {
  console.log('\n📊 Profiling token estimation...');
  
  const results = {};
  
  for (const [name, file] of Object.entries(files)) {
    const filesToTest = file.allFiles || [file];
    const isLarge = file.size > 500 * 1024;
    const iterations = isLarge ? 1 : 5;
    
    let totalLines = 0;
    
    for (const testFile of filesToTest) {
      const lines = testFile.content.split('\n');
      totalLines += lines.length;
      
      for (let i = 0; i < iterations; i++) {
        profiler.start(`token_est_${name}`);
        
        for (const line of lines) {
          estimateTokens(line);
        }
        
        profiler.end(`token_est_${name}`);
      }
    }
    
    const stats = profiler.getStats().get(`token_est_${name}`);
    const avgLines = totalLines / filesToTest.length;
    const avgSize = filesToTest.reduce((sum, f) => sum + f.size, 0) / filesToTest.length;
    
    results[name] = {
      size: Math.round(avgSize),
      avgMs: stats.avg / 1000000,
      lineCount: Math.round(avgLines),
      fileCount: filesToTest.length
    };
  }
  
  // Print results
  console.log('\n  Token Estimation Results (per file):');
  console.log('  | Size       | Bytes    | Lines    | Files    | Total    | Per Line     |');
  console.log('  |------------|----------|----------|----------|----------|--------------|');
  
  for (const [name, result] of Object.entries(results)) {
    const perLine = (result.avgMs * 1000) / result.lineCount; // us per line
    console.log(`  | ${name.padEnd(10)} | ${formatBytes(result.size).padStart(8)} | ${String(result.lineCount).padStart(8)} | ${String(result.fileCount).padStart(8)} | ${formatMs(result.avgMs).padStart(8)} | ${perLine.toFixed(2).padStart(10)} us |`);
  }
  
  console.log('');
  
  return results;
}

/**
 * Profile full chunking performance
 */
function profileChunking(files, config, profiler) {
  console.log('\n📊 Profiling full chunking...');
  
  const results = {};
  
  for (const [name, file] of Object.entries(files)) {
    const filesToTest = file.allFiles || [file];
    const isLarge = file.size > 500 * 1024;
    const isHuge = file.size > 100 * 1024;
    const iterations = isLarge ? 1 : isHuge ? 2 : 5;
    
    let totalChunks = 0;
    
    forceGC();
    profiler.memory(`before_chunk_${name}`);
    
    for (const testFile of filesToTest) {
      for (let i = 0; i < iterations; i++) {
        profiler.start(`chunk_${name}`);
        const chunks = smartChunk(testFile.content, testFile.name, config);
        if (i === 0) totalChunks += chunks.length;
        profiler.end(`chunk_${name}`);
      }
    }
    
    profiler.memory(`after_chunk_${name}`);
    
    const stats = profiler.getStats().get(`chunk_${name}`);
    
    // Calculate memory delta
    const memBefore = profiler.memorySnapshots.find(s => s.label === `before_chunk_${name}`);
    const memAfter = profiler.memorySnapshots.find(s => s.label === `after_chunk_${name}`);
    const memDelta = memBefore && memAfter ? MemorySnapshot.delta(memBefore, memAfter) : null;
    
    const avgSize = filesToTest.reduce((sum, f) => sum + f.size, 0) / filesToTest.length;
    
    results[name] = {
      size: Math.round(avgSize),
      avgMs: stats.avg / 1000000,
      chunks: Math.round(totalChunks / filesToTest.length),
      fileCount: filesToTest.length,
      memoryDelta: memDelta?.heapUsed || 0
    };
  }
  
  // Print results
  console.log('\n  Full Chunking Results:');
  console.log('  | Size       | Bytes    | Chunks   | Files    | Avg Time | Per Chunk  | Memory Delta |');
  console.log('  |------------|----------|----------|----------|----------|------------|--------------|');
  
  for (const [name, result] of Object.entries(results)) {
    const perChunk = result.chunks > 0 ? result.avgMs / result.chunks : 0;
    console.log(`  | ${name.padEnd(10)} | ${formatBytes(result.size).padStart(8)} | ${String(result.chunks).padStart(8)} | ${String(result.fileCount).padStart(8)} | ${formatMs(result.avgMs).padStart(8)} | ${formatMs(perChunk).padStart(10)} | ${formatBytes(result.memoryDelta).padStart(12)} |`);
  }
  
  console.log('');
  
  return results;
}

/**
 * Profile chunk size distribution
 */
function profileChunkDistribution(files, config, profiler) {
  console.log('\n📊 Analyzing chunk size distribution...');
  
  const results = {};
  
  for (const [name, file] of Object.entries(files)) {
    const filesToTest = file.allFiles || [file];
    
    let allTokenCounts = [];
    let allCharLengths = [];
    let allLineCounts = [];
    let totalChunks = 0;
    
    for (const testFile of filesToTest) {
      const chunks = smartChunk(testFile.content, testFile.name, config);
      totalChunks += chunks.length;
      
      for (const c of chunks) {
        allTokenCounts.push(c.tokenCount);
        allCharLengths.push(c.text.length);
        allLineCounts.push(c.endLine - c.startLine + 1);
      }
    }
    
    results[name] = {
      chunks: totalChunks,
      avgChunksPerFile: Math.round(totalChunks / filesToTest.length),
      tokens: allTokenCounts.length > 0 ? new Stats(allTokenCounts) : null,
      chars: allCharLengths.length > 0 ? new Stats(allCharLengths) : null,
      lines: allLineCounts.length > 0 ? new Stats(allLineCounts) : null,
      fileCount: filesToTest.length
    };
  }
  
  // Print token distribution
  console.log('\n  Token Count Distribution:');
  console.log('  | Size       | Chunks   | Files    | Avg Tok  | Min Tok  | Max Tok  | StdDev   |');
  console.log('  |------------|----------|----------|----------|----------|----------|----------|');
  
  for (const [name, result] of Object.entries(results)) {
    if (result.tokens) {
      console.log(`  | ${name.padEnd(10)} | ${String(result.chunks).padStart(8)} | ${String(result.fileCount).padStart(8)} | ${result.tokens.avg.toFixed(0).padStart(8)} | ${String(result.tokens.min).padStart(8)} | ${String(result.tokens.max).padStart(8)} | ${result.tokens.stddev.toFixed(0).padStart(8)} |`);
    } else {
      console.log(`  | ${name.padEnd(10)} | ${String(0).padStart(8)} | ${String(result.fileCount).padStart(8)} | ${'N/A'.padStart(8)} | ${'N/A'.padStart(8)} | ${'N/A'.padStart(8)} | ${'N/A'.padStart(8)} |`);
    }
  }
  
  console.log('');
  
  return results;
}

/**
 * Profile memory scaling with file size
 */
function profileMemoryScaling(files, config, profiler) {
  console.log('\n📊 Profiling memory scaling...');
  
  const results = {};
  
  for (const [name, file] of Object.entries(files)) {
    // Use the first file from bucket for memory profiling
    const testFile = file.allFiles ? file.allFiles[0] : file;
    
    forceGC();
    
    const memBefore = new MemorySnapshot();
    
    // Load file content (simulated)
    const content = testFile.content;
    const memAfterLoad = new MemorySnapshot();
    
    // Split lines
    const lines = content.split('\n');
    const memAfterSplit = new MemorySnapshot();
    
    // Chunk
    const chunks = smartChunk(content, testFile.name, config);
    const memAfterChunk = new MemorySnapshot();
    
    // Estimate tokens for all chunks
    let totalTokens = 0;
    for (const chunk of chunks) {
      totalTokens += estimateTokens(chunk.text);
    }
    const memAfterTokens = new MemorySnapshot();
    
    results[name] = {
      size: testFile.size,
      loadDelta: MemorySnapshot.delta(memBefore, memAfterLoad).heapUsed,
      splitDelta: MemorySnapshot.delta(memAfterLoad, memAfterSplit).heapUsed,
      chunkDelta: MemorySnapshot.delta(memAfterSplit, memAfterChunk).heapUsed,
      tokenDelta: MemorySnapshot.delta(memAfterChunk, memAfterTokens).heapUsed,
      totalDelta: MemorySnapshot.delta(memBefore, memAfterTokens).heapUsed
    };
    
    forceGC();
  }
  
  // Print results
  console.log('\n  Memory Scaling by Operation:');
  console.log('  | Size       | Load     | Split    | Chunk    | Tokens   | Total    |');
  console.log('  |------------|----------|----------|----------|----------|----------|');
  
  for (const [name, result] of Object.entries(results)) {
    console.log(`  | ${name.padEnd(10)} | ${formatBytes(result.loadDelta).padStart(8)} | ${formatBytes(result.splitDelta).padStart(8)} | ${formatBytes(result.chunkDelta).padStart(8)} | ${formatBytes(result.tokenDelta).padStart(8)} | ${formatBytes(result.totalDelta).padStart(8)} |`);
  }
  
  console.log('');
  
  // Calculate memory multiplier
  console.log('\n  Memory Multiplier (Memory / File Size):');
  for (const [name, result] of Object.entries(results)) {
    const multiplier = result.size > 0 ? result.totalDelta / result.size : 0;
    console.log(`    ${name}: ${multiplier.toFixed(2)}x`);
  }
  
  return results;
}

/**
 * Profile aggregate stats across all real files
 */
async function profileAllRealFiles(buckets, config, profiler) {
  console.log('\n📊 Profiling aggregate stats across all real files...');
  
  let totalBytes = 0;
  let totalChunks = 0;
  let totalFiles = 0;
  
  // Collect all files from all buckets
  const allFiles = [];
  for (const files of Object.values(buckets)) {
    allFiles.push(...files);
  }
  
  if (allFiles.length === 0) {
    console.log('  ⚠️ No files found to profile');
    return;
  }
  
  console.log(`  Processing ${allFiles.length} files...`);
  
  for (const file of allFiles) {
    totalBytes += file.size;
    totalFiles++;
    
    profiler.start('real_file_chunk');
    const chunks = smartChunk(file.content, file.name, config);
    profiler.end('real_file_chunk');
    
    totalChunks += chunks.length;
  }
  
  const stats = profiler.getStats().get('real_file_chunk');
  
  console.log(`\n  All Files Summary:`);
  console.log(`    Files processed: ${totalFiles}`);
  console.log(`    Total bytes: ${formatBytes(totalBytes)}`);
  console.log(`    Total chunks: ${totalChunks}`);
  console.log(`    Avg chunks per file: ${(totalChunks / totalFiles).toFixed(1)}`);
  console.log(`    Avg time per file: ${formatMs(stats.avg / 1000000)}`);
  console.log(`    Total time: ${formatMs(stats.total / 1000000)}`);
  console.log(`    Throughput: ${((totalBytes / 1024 / 1024) / (stats.total / 1000000000)).toFixed(2)} MB/s`);
}

/**
 * Main profiling function
 */
async function runProfile() {
  console.log('=========================================================================');
  console.log('                    CHUNKING PERFORMANCE PROFILER                        ');
  console.log('=========================================================================');
  console.log();
  
  const gcAvailable = forceGC();
  console.log(`GC available: ${gcAvailable ? 'Yes' : 'No (run with --expose-gc)'}`);
  console.log(`Data source: ${useSynthetic ? 'Synthetic' : 'Real files'}`);
  console.log(`Target directory: ${targetDir}`);
  
  // Load config
  const config = await loadConfig(process.cwd());
  const chunkingParams = getChunkingParams(config.embeddingModel);
  console.log(`Model: ${config.embeddingModel}`);
  console.log(`Token limit: ${getModelTokenLimit(config.embeddingModel)}`);
  console.log(`Target tokens: ${chunkingParams.targetTokens}`);
  console.log(`Overlap tokens: ${chunkingParams.overlapTokens}`);
  
  const profiler = new Profiler('ChunkingProfile');
  profiler.memory('start');
  
  // Load files (real or synthetic)
  let buckets;
  if (useSynthetic) {
    buckets = generateSyntheticFiles();
  } else {
    buckets = await loadRealFiles(targetDir);
  }
  
  // Convert buckets to files format for profiling functions
  const files = bucketsToFiles(buckets);
  
  if (Object.keys(files).length === 0) {
    console.log('\n⚠️ No files found to profile. Try --synthetic flag or different target directory.');
    process.exit(1);
  }
  
  console.log(`\n📊 Profiling ${Object.keys(files).length} size buckets...`);
  
  // Profile line splitting
  profileLineSplitting(files, profiler);
  forceGC();
  
  // Profile token estimation
  profileTokenEstimation(files, profiler);
  forceGC();
  
  // Profile full chunking
  profileChunking(files, config, profiler);
  forceGC();
  
  // Profile chunk distribution
  profileChunkDistribution(files, config, profiler);
  forceGC();
  
  // Profile memory scaling
  profileMemoryScaling(files, config, profiler);
  forceGC();
  
  // Profile aggregate stats across all real files
  if (!useSynthetic) {
    await profileAllRealFiles(buckets, config, profiler);
  }
  
  // Save report
  const jsonReport = profiler.toJSON();
  jsonReport.dataSource = useSynthetic ? 'synthetic' : 'real';
  jsonReport.targetDirectory = targetDir;
  
  const reportPath = path.join(__dirname, '..', 'profile-chunking-results.json');
  await fs.writeFile(reportPath, JSON.stringify(jsonReport, null, 2));
  console.log(`\n📄 JSON report saved to: ${reportPath}`);
  
  console.log('\n✅ Chunking profiling complete!');
}

// Run the profiler
runProfile()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error('\n❌ Profiling failed:', error);
    process.exit(1);
  });
