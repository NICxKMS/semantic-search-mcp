#!/usr/bin/env node
/**
 * Deep Performance Profiler
 * 
 * Profiles EVERY operation in the semantic search pipeline with detailed timing.
 * 
 * Run with:
 *   node scripts/profile-deep.js [target-dir]
 *   node --expose-gc scripts/profile-deep.js [target-dir]  # For accurate memory tracking
 * 
 * Options:
 *   --synthetic    Use synthetic data instead of real files
 *   --full         Process ALL chunks (can be slow on large datasets)
 *   --limit N      Process first N chunks (default: 30)
 *   --cpu-only     Only profile CPU embedding
 *   --gpu-only     Only profile GPU embedding
 *   [target-dir]   Directory to profile (default: ./test-data)
 * 
 * Examples:
 *   node --expose-gc scripts/profile-deep.js --full          # Profile all chunks
 *   node --expose-gc scripts/profile-deep.js --limit 100     # Profile 100 chunks
 *   node --expose-gc scripts/profile-deep.js --cpu-only      # CPU only
 *   node --expose-gc scripts/profile-deep.js --gpu-only      # GPU only
 * 
 * Features:
 * - High-resolution timing (nanosecond precision)
 * - Memory tracking
 * - Per-operation breakdown
 * - Aggregated statistics (min, max, avg, p50, p95, p99)
 * - JSON output for analysis
 * - Console formatted report
 * - Progress tracking with ETA for long runs
 */

import fs from 'fs/promises';
import path from 'path';
import { fdir } from 'fdir';
import { fileURLToPath } from 'url';

// Suppress ONNX logging
process.env.ORT_LOGGING_LEVEL = 'ERROR';

// Import project modules
import { Profiler, formatBytes, formatTime, formatMs, MemorySnapshot } from '../src/utils/profiler.js';
import { loadConfig } from '../src/core/config.js';
import { createProcessor } from '../src/embedding/index.js';
import { EmbeddingsCache } from '../src/core/cache.js';
import { smartChunk } from '../src/text/chunker.js';
import { hashContent } from '../src/utils/hash.js';
import { estimateTokens } from '../src/text/tokenizer.js';
import { BM25, tokenize } from '../src/search/bm25.js';
import { HybridSearch } from '../src/search/hybrid-search.js';
import { SymbolSearch } from '../src/search/symbol-search.js';
import { IGNORE_PATTERNS } from '../src/project/ignore-patterns.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Parse CLI arguments
const rawArgs = process.argv.slice(2);
const parsedArgs = {
  synthetic: rawArgs.includes('--synthetic'),
  full: rawArgs.includes('--full'),
  cpuOnly: rawArgs.includes('--cpu-only'),
  gpuOnly: rawArgs.includes('--gpu-only'),
  limit: null
};

// Parse --limit N
const limitIdx = rawArgs.indexOf('--limit');
if (limitIdx !== -1 && rawArgs[limitIdx + 1]) {
  parsedArgs.limit = parseInt(rawArgs[limitIdx + 1], 10);
  if (isNaN(parsedArgs.limit) || parsedArgs.limit < 1) {
    console.error('❌ Error: --limit requires a positive number');
    process.exit(1);
  }
}

// Validate conflicting flags
if (parsedArgs.cpuOnly && parsedArgs.gpuOnly) {
  console.error('❌ Error: Cannot use both --cpu-only and --gpu-only');
  process.exit(1);
}

// Find target directory (first arg that doesn't start with --)
const targetDirArg = rawArgs.find(arg => !arg.startsWith('--') && rawArgs.indexOf(arg) !== limitIdx + 1);
let targetDir = targetDirArg || path.join(__dirname, '..', 'test-data');
if (!path.isAbsolute(targetDir)) {
  targetDir = path.resolve(process.cwd(), targetDir);
}

// Compute effective chunk limit
function getChunkLimit(totalChunks) {
  if (parsedArgs.full) {
    return totalChunks;
  }
  return parsedArgs.limit || 30;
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
 * Format duration in human readable form
 */
function formatDuration(ms) {
  if (ms < 1000) return `${ms.toFixed(0)}ms`;
  if (ms < 60000) return `${(ms / 1000).toFixed(1)}s`;
  const mins = Math.floor(ms / 60000);
  const secs = ((ms % 60000) / 1000).toFixed(0);
  return `${mins}m ${secs}s`;
}

/**
 * Progress tracker with ETA calculation
 */
class ProgressTracker {
  constructor(total, label = 'Progress') {
    this.total = total;
    this.label = label;
    this.current = 0;
    this.startTime = Date.now();
    this.lastPrintTime = 0;
    this.printInterval = 10; // Print every N items
  }

  update(count = 1) {
    this.current += count;
    
    // Print progress at intervals
    if (this.current % this.printInterval === 0 || this.current === this.total) {
      this.print();
    }
  }

  print() {
    const elapsed = Date.now() - this.startTime;
    const rate = this.current / (elapsed / 1000); // items per second
    const remaining = this.total - this.current;
    const eta = remaining > 0 ? (remaining / rate) * 1000 : 0;
    
    const pct = ((this.current / this.total) * 100).toFixed(1);
    const etaStr = eta > 0 ? ` | ETA: ${formatDuration(eta)}` : '';
    const rateStr = rate > 0 ? ` | ${rate.toFixed(1)}/s` : '';
    
    process.stdout.write(`\r  ${this.label}: ${this.current}/${this.total} (${pct}%)${rateStr}${etaStr}   `);
  }

  finish() {
    const elapsed = Date.now() - this.startTime;
    const rate = this.current / (elapsed / 1000);
    console.log(`\r  ${this.label}: ${this.current}/${this.total} completed in ${formatDuration(elapsed)} (${rate.toFixed(1)}/s)   `);
  }
}

/**
 * Generate sample search queries for profiling
 */
function generateSearchQueries() {
  return [
    'function to process embeddings',
    'cache implementation',
    'BM25 search algorithm',
    'how to chunk text',
    'initialize worker threads',
    'semantic search with vector',
    'file discovery pattern',
    'token estimation',
    'GPU detection',
    'hybrid search fusion'
  ];
}

/**
 * Generate synthetic code content for fallback
 */
function generateSyntheticContent(targetBytes) {
  const codeTemplate = `
/**
 * Sample function documentation
 * @param {Object} options - Configuration options
 * @returns {Promise<Result>} The processed result
 */
export async function processData(options) {
  const { input, transform, validate } = options;
  
  if (!input || typeof input !== 'object') {
    throw new Error('Invalid input: expected object');
  }
  
  const transformed = await transform(input);
  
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
  }
  
  async process(item) {
    const key = JSON.stringify(item);
    if (this.cache.has(key)) {
      return this.cache.get(key);
    }
    const result = await this.transform(item);
    this.cache.set(key, result);
    return result;
  }
}
`;

  const templateBytes = codeTemplate.length;
  const repetitions = Math.ceil(targetBytes / templateBytes);
  let content = '';
  
  for (let i = 0; i < repetitions && content.length < targetBytes; i++) {
    content += codeTemplate.replace(/processData/g, `processData${i}`)
                           .replace(/DataProcessor/g, `DataProcessor${i}`);
  }
  
  return content.slice(0, targetBytes);
}

/**
 * Generate synthetic files for fallback
 */
function generateSyntheticFiles(count = 50) {
  console.log(`\n📝 Generating ${count} synthetic files...`);
  
  const files = [];
  const sizes = [1024, 5 * 1024, 10 * 1024, 25 * 1024, 50 * 1024];
  
  for (let i = 0; i < count; i++) {
    const size = sizes[i % sizes.length];
    files.push(`synthetic/file${i}.js`);
  }
  
  return files;
}

/**
 * Collect test files from a directory
 */
async function discoverFiles(directory, extensions, profiler) {
  const allowedExts = extensions.map(e => e.startsWith('.') ? e : `.${e}`);
  
  profiler.start('file_discovery');
  
  const crawler = new fdir()
    .withFullPaths()
    .filter((filePath) => {
      const ext = path.extname(filePath);
      return allowedExts.includes(ext);
    })
    .exclude((dirName) => {
      const ignoreDirs = ['node_modules', '.git', 'dist', 'build', '.cache', 'coverage', '.next'];
      return ignoreDirs.includes(dirName);
    });
  
  const files = await crawler.crawl(directory).withPromise();
  
  profiler.end('file_discovery');
  profiler.checkpoint('files_discovered', { count: files.length });
  
  return files;
}

/**
 * Profile file reading operations
 */
async function profileFileReading(files, profiler, maxFiles = 100, useSyntheticData = false) {
  const fileContents = [];
  const filesToRead = files.slice(0, maxFiles);
  
  if (useSyntheticData) {
    // Generate synthetic content
    const sizes = [1024, 5 * 1024, 10 * 1024, 25 * 1024, 50 * 1024];
    for (let i = 0; i < filesToRead.length; i++) {
      const file = filesToRead[i];
      const size = sizes[i % sizes.length];
      
      profiler.start('file_read');
      const content = generateSyntheticContent(size);
      fileContents.push({ file, content });
      profiler.end('file_read');
    }
  } else {
    // Read real files
    for (const file of filesToRead) {
      profiler.start('file_read');
      try {
        const content = await fs.readFile(file, 'utf-8');
        fileContents.push({ file, content });
        profiler.end('file_read');
      } catch (error) {
        profiler.end('file_read', error);
      }
    }
  }
  
  profiler.checkpoint('files_read', { count: fileContents.length });
  return fileContents;
}

/**
 * Profile hash computation
 */
async function profileHashing(fileContents, profiler) {
  const hashes = [];
  
  for (const { file, content } of fileContents) {
    // Quick hash (for change detection)
    profiler.start('hash_quick');
    const quickHash = `${content.length}-${content.slice(0, 100)}`;
    profiler.end('hash_quick');
    
    // Full content hash
    profiler.start('hash_content');
    const contentHash = hashContent(content);
    profiler.end('hash_content');
    
    hashes.push({ file, quickHash, contentHash });
  }
  
  profiler.checkpoint('hashing_complete', { count: hashes.length });
  return hashes;
}

/**
 * Profile chunking operations
 */
function profileChunking(fileContents, config, profiler) {
  const allChunks = [];
  
  for (const { file, content } of fileContents) {
    profiler.start('chunking_file');
    
    // Individual sub-operations
    profiler.start('line_splitting');
    const lines = content.split('\n');
    profiler.end('line_splitting');
    
    // Full chunk operation
    const chunks = smartChunk(content, file, config);
    
    for (const chunk of chunks) {
      profiler.start('token_estimation');
      const tokens = estimateTokens(chunk.text);
      profiler.end('token_estimation');
      
      allChunks.push({
        file,
        text: chunk.text,
        startLine: chunk.startLine,
        endLine: chunk.endLine,
        tokens
      });
    }
    
    profiler.end('chunking_file');
  }
  
  profiler.checkpoint('chunking_complete', { 
    chunks: allChunks.length,
    avgChunksPerFile: allChunks.length / fileContents.length 
  });
  
  return allChunks;
}

/**
 * Profile embedding operations (CPU mode)
 */
async function profileEmbeddingCPU(chunks, config, profiler, maxChunks = 50) {
  console.log('\n📊 Profiling CPU embeddings...');
  
  const cpuConfig = { ...config, device: 'cpu' };
  
  profiler.start('embedding_cpu_init');
  let cpuProcessor;
  try {
    cpuProcessor = await createProcessor(cpuConfig);
    profiler.end('embedding_cpu_init');
  } catch (error) {
    profiler.end('embedding_cpu_init', error);
    console.log('  ⚠️ CPU processor failed to initialize:', error.message);
    return [];
  }
  
  const embeddings = [];
  const testChunks = chunks.slice(0, maxChunks);
  
  // Warn if processing large dataset
  if (testChunks.length > 100) {
    console.log(`  ⚠️ Processing ${testChunks.length} chunks - this may take a while...`);
  }
  
  profiler.memory('before_cpu_embedding');
  
  const progress = new ProgressTracker(testChunks.length, 'CPU Embedding');
  
  for (let i = 0; i < testChunks.length; i++) {
    const chunk = testChunks[i];
    profiler.start('embedding_cpu');
    try {
      const result = await cpuProcessor.embedSingle(chunk.text);
      embeddings.push(result);
      profiler.end('embedding_cpu');
    } catch (error) {
      profiler.end('embedding_cpu', error);
    }
    
    progress.update();
  }
  
  progress.finish();
  
  profiler.memory('after_cpu_embedding');
  profiler.checkpoint('cpu_embedding_complete', { count: embeddings.length });
  
  // Cleanup
  if (cpuProcessor.dispose) {
    await cpuProcessor.dispose();
  }
  
  return embeddings;
}

/**
 * Profile embedding operations (GPU mode)
 */
async function profileEmbeddingGPU(chunks, config, profiler, maxChunks = 50) {
  console.log('\n📊 Profiling GPU embeddings...');
  
  const gpuConfig = { ...config, device: 'auto' };
  
  profiler.start('embedding_gpu_init');
  let gpuProcessor;
  try {
    gpuProcessor = await createProcessor(gpuConfig);
    
    // Check if GPU was actually used
    const desc = gpuProcessor.getDescription();
    if (desc.toLowerCase().includes('cpu')) {
      profiler.end('embedding_gpu_init');
      console.log('  ℹ️ GPU not available, using CPU');
      return [];
    }
    
    profiler.end('embedding_gpu_init');
  } catch (error) {
    profiler.end('embedding_gpu_init', error);
    console.log('  ⚠️ GPU processor failed to initialize:', error.message);
    return [];
  }
  
  const embeddings = [];
  const testChunks = chunks.slice(0, maxChunks);
  
  // Warn if processing large dataset
  if (testChunks.length > 100) {
    console.log(`  ⚠️ Processing ${testChunks.length} chunks - this may take a while...`);
  }
  
  profiler.memory('before_gpu_embedding');
  
  const progress = new ProgressTracker(testChunks.length, 'GPU Embedding');
  
  for (let i = 0; i < testChunks.length; i++) {
    const chunk = testChunks[i];
    profiler.start('embedding_gpu');
    try {
      const result = await gpuProcessor.embedSingle(chunk.text);
      embeddings.push(result);
      profiler.end('embedding_gpu');
    } catch (error) {
      profiler.end('embedding_gpu', error);
    }
    
    progress.update();
  }
  
  progress.finish();
  
  profiler.memory('after_gpu_embedding');
  profiler.checkpoint('gpu_embedding_complete', { count: embeddings.length });
  
  if (gpuProcessor.dispose) {
    await gpuProcessor.dispose();
  }
  
  return embeddings;
}

/**
 * Profile cache operations and populate with test embeddings
 */
async function profileCache(config, chunks, embeddings, profiler) {
  console.log('\n📊 Profiling cache operations...');
  
  profiler.start('cache_init');
  const cache = new EmbeddingsCache(config);
  profiler.end('cache_init');
  
  profiler.start('cache_load');
  await cache.load();
  profiler.end('cache_load');
  
  // Add real embeddings if we have them
  if (embeddings.length > 0 && chunks.length > 0) {
    profiler.start('cache_add_entries');
    
    const count = Math.min(embeddings.length, chunks.length);
    for (let i = 0; i < count; i++) {
      const chunk = chunks[i];
      const embedding = embeddings[i];
      
      cache.addToStore({
        file: chunk.file,
        content: chunk.text,
        vector: embedding.vector,
        norm: embedding.norm,
        startLine: chunk.startLine,
        endLine: chunk.endLine
      });
    }
    
    profiler.end('cache_add_entries');
    
    console.log(`  Added ${count} real embeddings to cache`);
  } else {
    // Simulate adding entries if no real embeddings
    profiler.start('cache_add_entries');
    
    for (let i = 0; i < 100; i++) {
      const vector = new Float32Array(384);
      for (let j = 0; j < 384; j++) {
        vector[j] = Math.random();
      }
      cache.addToStore({
        file: `/test/file${i}.js`,
        content: `Test content ${i} with some code function test${i}() { return ${i}; }`,
        vector,
        norm: 1.0,
        startLine: 1,
        endLine: 10
      });
    }
    
    profiler.end('cache_add_entries');
    console.log(`  Added 100 synthetic entries to cache`);
  }
  
  profiler.start('cache_save');
  await cache.save();
  profiler.end('cache_save');
  
  profiler.checkpoint('cache_profiling_complete', { 
    vectorStoreSize: cache.getVectorStore().length 
  });
  
  return cache;
}

/**
 * Profile BM25 indexing and search
 */
function profileBM25(chunks, profiler) {
  console.log('\n📊 Profiling BM25...');
  
  const documents = chunks.map(c => c.text);
  
  // Tokenization
  profiler.start('bm25_tokenization');
  const tokenized = documents.map(doc => tokenize(doc));
  profiler.end('bm25_tokenization');
  
  // Index building
  profiler.start('bm25_indexing');
  const bm25 = new BM25();
  bm25.index(documents);
  profiler.end('bm25_indexing');
  
  profiler.checkpoint('bm25_indexed', { documentCount: documents.length });
  
  // Search operations
  const queries = generateSearchQueries();
  
  for (const query of queries) {
    profiler.start('bm25_search');
    const results = bm25.search(query, 10);
    profiler.end('bm25_search');
  }
  
  profiler.checkpoint('bm25_search_complete', { queryCount: queries.length });
  
  return bm25;
}

/**
 * Profile vector search operations
 */
function profileVectorSearch(embeddings, profiler) {
  console.log('\n📊 Profiling vector search...');
  
  if (embeddings.length < 2) {
    console.log('  ⚠️ Not enough embeddings for vector search');
    return;
  }
  
  // Use first embedding as query
  const queryVector = embeddings[0].vector;
  const queryNorm = embeddings[0].norm;
  
  // Simulate vector search
  for (let i = 0; i < 10; i++) {
    profiler.start('vector_search');
    
    const scores = [];
    for (let j = 1; j < embeddings.length; j++) {
      const { vector, norm } = embeddings[j];
      
      // Dot product with pre-normalized vectors
      let dotProduct = 0;
      for (let k = 0; k < vector.length; k++) {
        dotProduct += queryVector[k] * vector[k];
      }
      scores.push({ index: j, score: dotProduct });
    }
    
    // Sort by score
    scores.sort((a, b) => b.score - a.score);
    const topK = scores.slice(0, 10);
    
    profiler.end('vector_search');
  }
  
  profiler.checkpoint('vector_search_complete');
}

/**
 * Profile hybrid search end-to-end
 */
async function profileHybridSearch(processor, cache, config, profiler) {
  console.log('\n📊 Profiling hybrid search...');
  
  const vectorStore = cache.getVectorStore();
  if (vectorStore.length === 0) {
    console.log('  ⚠️ No vectors in cache for hybrid search');
    return;
  }
  
  profiler.start('hybrid_search_init');
  const hybridSearch = new HybridSearch(processor, cache, config);
  profiler.end('hybrid_search_init');
  
  const queries = generateSearchQueries();
  
  for (const query of queries) {
    profiler.start('hybrid_search');
    try {
      const results = await hybridSearch.search(query, 10);
      profiler.end('hybrid_search');
    } catch (error) {
      profiler.end('hybrid_search', error);
    }
  }
  
  profiler.checkpoint('hybrid_search_complete', { queryCount: queries.length });
}

/**
 * Profile symbol search
 */
function profileSymbolSearch(cache, config, profiler) {
  console.log('\n📊 Profiling symbol search...');
  
  const vectorStore = cache.getVectorStore();
  if (vectorStore.length === 0) {
    console.log('  ⚠️ No vectors in cache for symbol search');
    return;
  }
  
  profiler.start('symbol_search_init');
  const symbolSearch = new SymbolSearch(cache, config);
  profiler.end('symbol_search_init');
  
  // Build symbol index (will be done on first search, but let's measure it)
  profiler.start('symbol_indexing');
  symbolSearch.buildSymbolIndex();
  profiler.end('symbol_indexing');
  
  profiler.checkpoint('symbol_indexed', { symbolCount: symbolSearch.symbolIndex?.size || 0 });
  
  // Search operations
  const symbolQueries = [
    'Profiler',
    'createProcessor',
    'smartChunk',
    'hashContent',
    'BM25',
    'search',
    'embed',
    'cache',
    'init',
    'load'
  ];
  
  for (const query of symbolQueries) {
    profiler.start('symbol_search');
    const results = symbolSearch.search(query, 10);
    profiler.end('symbol_search');
  }
  
  profiler.checkpoint('symbol_search_complete', { queryCount: symbolQueries.length });
}

/**
 * Main profiling function
 */
async function runProfile(targetDir) {
  console.log('=========================================================================');
  console.log('                    DEEP PERFORMANCE PROFILER                            ');
  console.log('=========================================================================');
  console.log();
  
  const profiler = new Profiler('DeepProfile');
  profiler.memory('start');
  
  // Check GC availability
  const gcAvailable = forceGC();
  console.log(`GC available: ${gcAvailable ? 'Yes (--expose-gc)' : 'No (run with --expose-gc for accurate memory)'}`);
  console.log(`Data source: ${parsedArgs.synthetic ? 'Synthetic' : 'Real files'}`);
  console.log(`Target directory: ${targetDir}`);
  
  // Print mode info
  const modeInfo = [];
  if (parsedArgs.full) modeInfo.push('FULL (all chunks)');
  else if (parsedArgs.limit) modeInfo.push(`LIMIT: ${parsedArgs.limit} chunks`);
  else modeInfo.push('DEFAULT: 30 chunks');
  
  if (parsedArgs.cpuOnly) modeInfo.push('CPU only');
  else if (parsedArgs.gpuOnly) modeInfo.push('GPU only');
  else modeInfo.push('CPU + GPU');
  
  console.log(`Mode: ${modeInfo.join(' | ')}`);
  console.log();
  
  // Load config
  console.log('📋 Loading configuration...');
  profiler.start('config_load');
  const baseConfig = await loadConfig(targetDir);
  // Create mutable copy for profiling (base config may be frozen)
  const config = { ...baseConfig, searchDirectory: targetDir, device: 'cpu' };
  profiler.end('config_load');
  
  // File discovery
  console.log('\n📁 Discovering files...');
  const extensions = config.fileExtensions || ['js', 'ts', 'jsx', 'tsx', 'py', 'java'];
  
  let files;
  if (parsedArgs.synthetic) {
    // Generate synthetic file list
    files = generateSyntheticFiles(50);
    console.log(`  Generated ${files.length} synthetic file paths`);
  } else {
    files = await discoverFiles(targetDir, extensions, profiler);
    console.log(`  Found ${files.length} real files`);
    
    // Print some sample files
    if (files.length > 0) {
      console.log('\n  Sample files:');
      for (const file of files.slice(0, 5)) {
        console.log(`    - ${path.relative(targetDir, file)}`);
      }
      if (files.length > 5) {
        console.log(`    ... and ${files.length - 5} more`);
      }
    }
  }
  
  // File reading
  console.log('\n📖 Reading files...');
  const fileContents = await profileFileReading(files, profiler, 100, parsedArgs.synthetic);
  console.log(`  Read ${fileContents.length} files`);
  
  // Print total bytes read
  const totalBytes = fileContents.reduce((sum, f) => sum + f.content.length, 0);
  console.log(`  Total content: ${formatBytes(totalBytes)}`);
  
  // Hashing
  console.log('\n🔐 Computing hashes...');
  await profileHashing(fileContents, profiler);
  
  // Chunking
  console.log('\n✂️ Chunking content...');
  const chunks = profileChunking(fileContents, config, profiler);
  console.log(`  Created ${chunks.length} chunks`);
  
  // Determine chunk limit for embedding
  const chunkLimit = getChunkLimit(chunks.length);
  const chunksToEmbed = parsedArgs.full ? chunks : chunks.slice(0, chunkLimit);
  
  console.log(`\n📊 Embedding configuration:`);
  console.log(`  Total chunks available: ${chunks.length}`);
  console.log(`  Chunks to embed: ${chunksToEmbed.length}`);
  
  // Warning for large full runs
  if (parsedArgs.full && chunks.length > 100) {
    console.log(`\n  ⚠️  WARNING: Full profile on ${chunks.length} chunks may take a long time!`);
    console.log(`  ⚠️  Estimated time: ${formatDuration(chunks.length * 150)} (CPU) or ${formatDuration(chunks.length * 50)} (GPU)`);
    console.log(`  ⚠️  Consider using --limit ${Math.min(100, chunks.length)} for faster results`);
  }
  
  // Memory snapshot after chunking
  profiler.memory('after_chunking');
  forceGC();
  
  // CPU Embedding (unless --gpu-only)
  let cpuEmbeddings = [];
  if (!parsedArgs.gpuOnly) {
    cpuEmbeddings = await profileEmbeddingCPU(chunksToEmbed, config, profiler, chunksToEmbed.length);
    forceGC();
  } else {
    console.log('\n📊 Skipping CPU embeddings (--gpu-only)');
  }
  
  // GPU Embedding (unless --cpu-only)
  let gpuEmbeddings = [];
  if (!parsedArgs.cpuOnly) {
    gpuEmbeddings = await profileEmbeddingGPU(chunksToEmbed, config, profiler, chunksToEmbed.length);
    forceGC();
  } else {
    console.log('\n📊 Skipping GPU embeddings (--cpu-only)');
  }
  
  // Use whichever embeddings we got
  const embeddings = gpuEmbeddings.length > 0 ? gpuEmbeddings : cpuEmbeddings;
  
  // Cache operations - pass chunks and embeddings to populate cache
  const cache = await profileCache(config, chunksToEmbed, embeddings, profiler);
  forceGC();
  
  // BM25
  profileBM25(chunks, profiler);
  
  // Vector search
  profileVectorSearch(embeddings, profiler);
  
  // Symbol search - now uses the populated cache
  profileSymbolSearch(cache, config, profiler);
  
  // Hybrid search - create a processor for it
  console.log('\n📊 Profiling hybrid search...');
  let processor = null;
  try {
    processor = await createProcessor({ ...config, device: 'cpu' });
    await profileHybridSearch(processor, cache, config, profiler);
  } catch (error) {
    console.log(`  ⚠️ Hybrid search skipped: ${error.message}`);
  }
  
  // Final memory snapshot
  profiler.memory('end');
  
  // Generate report
  console.log('\n');
  console.log(profiler.report());
  
  // Save JSON report
  const jsonReport = profiler.toJSON();
  jsonReport.dataSource = parsedArgs.synthetic ? 'synthetic' : 'real';
  jsonReport.targetDirectory = targetDir;
  jsonReport.fileCount = files.length;
  jsonReport.totalBytesProcessed = totalBytes;
  jsonReport.settings = {
    full: parsedArgs.full,
    limit: parsedArgs.limit,
    cpuOnly: parsedArgs.cpuOnly,
    gpuOnly: parsedArgs.gpuOnly,
    chunksEmbedded: chunksToEmbed.length,
    totalChunks: chunks.length
  };
  
  const reportPath = path.join(__dirname, '..', 'profile-results.json');
  await fs.writeFile(reportPath, JSON.stringify(jsonReport, null, 2));
  console.log(`\n📄 JSON report saved to: ${reportPath}`);
  
  // Save markdown report
  const mdReport = profiler.toMarkdown();
  const mdPath = path.join(__dirname, '..', 'profile-results.md');
  await fs.writeFile(mdPath, mdReport);
  console.log(`📄 Markdown report saved to: ${mdPath}`);
  
  return profiler;
}

// Run the profiler
runProfile(targetDir)
  .then(() => {
    console.log('\n✅ Profiling complete!');
    process.exit(0);
  })
  .catch((error) => {
    console.error('\n❌ Profiling failed:', error);
    process.exit(1);
  });
