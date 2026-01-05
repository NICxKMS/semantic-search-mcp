/**
 * Configuration Schema Module
 * 
 * Defines the unified configuration schema with defaults and validation rules.
 */

import {
  DEFAULT_MAX_FILE_SIZE,
  DEFAULT_MAX_VECTORS,
  DEFAULT_EVICTION_RATIO,
  DEFAULT_GPU_FAILURE_THRESHOLD,
  DEFAULT_GPU_RESET_TIMEOUT_MS,
  DEFAULT_MAX_RESULTS
} from "./constants.js";

// ============================================================================
// Unified Schema (combines defaults + validation rules)
// ============================================================================

/**
 * Unified configuration schema defining defaults, types, and validation rules.
 * Each field specifies:
 * - default: The default value to use
 * - type: 'string' | 'number' | 'boolean' | 'array'
 * - min/max: Optional bounds for numbers
 * - enum: Optional allowed values for strings
 * - oneOf: Optional multiple allowed types/values
 * - validate: Optional custom validation function
 */
export const SCHEMA = {
  searchDirectory: {
    default: "./",
    type: 'string'
  },
  fileExtensions: {
    default: [
      // JavaScript/TypeScript
      "js", "ts", "jsx", "tsx", "mjs", "cjs",
      // Styles
      "css", "scss", "sass", "less", "styl",
      // Markup
      "html", "htm", "xml", "svg",
      // Python
      "py", "pyw", "pyx",
      // Java/Kotlin/Scala
      "java", "kt", "kts", "scala",
      // C/C++
      "c", "cpp", "cc", "cxx", "h", "hpp", "hxx",
      // C#
      "cs", "csx",
      // Go
      "go",
      // Rust
      "rs",
      // Ruby
      "rb", "rake",
      // PHP
      "php", "phtml",
      // Swift
      "swift",
      // Shell scripts
      "sh", "bash", "zsh", "fish",
      // Config & Data
      "json", "yaml", "yml", "toml", "ini", "env",
      // Documentation
      "md", "mdx", "txt", "rst",
      // Database
      "sql",
      // Other
      "r", "R", "lua", "vim", "pl", "pm"
    ],
    type: 'array'
  },
  excludePatterns: {
    default: [
      ".env",
      "node_modules/",
      "dist/",
      "build/",
      ".git/",
      "coverage/",
      ".next/",
      "target/",
      "vendor/",
      ".workspace-semantic-index-cache/"
    ],
    type: 'array'
  },
  fileProcessingBatchSize: {
    default: 128,
    type: 'number',
    min: 1,
    max: 1000
  },
  maxFileSize: {
    default: DEFAULT_MAX_FILE_SIZE,
    type: 'number',
    min: 1024,
    max: 104857600
  },
  maxResults: {
    default: DEFAULT_MAX_RESULTS,
    type: 'number',
    min: 1,
    max: 100
  },
  enableCache: {
    default: true,
    type: 'boolean'
  },
  cacheDirectory: {
    default: "./.workspace-semantic-index-cache",
    type: 'string'
  },
  watchFiles: {
    default: true,
    type: 'boolean'
  },
  verbose: {
    default: false,
    type: 'boolean'
  },
  workerThreads: {
    default: 1,
    oneOf: ['auto', { type: 'number', min: 1, max: 64 }]
  },
  numThreads: {
    default: 0,
    type: 'number',
    min: 0,
    max: 256
  },
  embeddingModel: {
    default: "Xenova/all-MiniLM-L6-v2",
    type: 'string'
  },
  semanticWeight: {
    default: 0.7,
    type: 'number',
    min: 0,
    max: 1
  },
  exactMatchBoost: {
    default: 1.5,
    type: 'number',
    min: 0,
    max: 10
  },
  smartIndexing: {
    default: true,
    type: 'boolean'
  },
  device: {
    default: "auto",
    type: 'string',
    enum: ['auto', 'cpu', 'dml', 'cuda', 'webgpu']
  },
  dtype: {
    default: "fp16",
    type: 'string',
    enum: ['fp32', 'fp16', 'q8', 'q4']
  },
  embeddingBatchSize: {
    default: 32,
    type: 'number',
    min: 1,
    max: 256,
    /** @deprecated Since v1.0.0. Will be removed in v2.0.0. Use maxTokensPerBatch instead. */
    deprecated: 'embeddingBatchSize is unused - token batching (maxTokensPerBatch) is used instead. Will be removed in v2.0.0.'
  },
  maxTokensPerBatch: {
    default: 4096,
    type: 'number',
    min: 256,
    max: 32768
  },
  maxChunksPerBatch: {
    default: 64,
    type: 'number',
    min: 1,
    max: 256
  },
  embeddingDimension: {
    default: null,
    oneOf: [null, { type: 'number', min: 64, max: 4096 }]
  },
  gpuFailureThreshold: {
    default: DEFAULT_GPU_FAILURE_THRESHOLD,
    type: 'number',
    min: 1,
    max: 20
  },
  gpuResetTimeout: {
    default: DEFAULT_GPU_RESET_TIMEOUT_MS,
    type: 'number',
    min: 1000,
    max: 600000
  },
  maxVectors: {
    default: DEFAULT_MAX_VECTORS,
    type: 'number',
    min: 1000,
    max: 1000000
  },
  evictionRatio: {
    default: DEFAULT_EVICTION_RATIO,
    type: 'number',
    min: 0.01,
    max: 0.5
  },
  keepWorkersAlive: {
    default: true,
    type: 'boolean'
  },
  useQueryCache: {
    default: undefined, // Optional - when undefined, query caching is disabled
    type: 'boolean',
    description: 'Enable LRU cache for search queries. Default: disabled (undefined).'
  },
  queryCacheSize: {
    default: undefined, // Optional
    type: 'number',
    min: 100,
    max: 10000
  },
  useBM25: {
    default: undefined, // Optional - when undefined, BM25 is enabled (default hybrid search)
    type: 'boolean',
    description: 'Enable BM25 keyword search in hybrid mode. Default: enabled via hybrid search.'
  },
  useCrossEncoder: {
    default: undefined, // Optional
    type: 'boolean'
  },
  crossEncoderModel: {
    default: undefined, // Optional
    type: 'string'
  },
  batchSize: {
    default: undefined,
    type: 'number',
    min: 1,
    max: 1000,
    /** @deprecated Since v1.0.0. Will be removed in v2.0.0. Use fileProcessingBatchSize instead. */
    deprecated: 'batchSize is a legacy alias for fileProcessingBatchSize. Will be removed in v2.0.0.'
  },
  gpuId: {
    default: undefined, // Optional
    type: 'number',
    min: 0,
    max: 16
  },
  usePipeline: {
    default: true,  // ADR-002: Pipeline decoupling for GPU utilization improvement
    type: 'boolean'
  },
  pipelinePrefetchDepth: {
    default: 3,  // ADR-002: Number of batches to pre-tokenize (increased for GPU utilization)
    type: 'number',
    min: 1,
    max: 8
  }
};

// ============================================================================
// Deprecated options (removed but should warn if present)
// ============================================================================

/**
 * Deprecated options that will show warnings if present in config.
 * These options will be removed in v2.0.0.
 * @deprecated
 */
export const DEPRECATED_OPTIONS = {
  chunkSize: 'chunkSize is no longer used - chunking is now model-based. Will be removed in v2.0.0.',
  chunkOverlap: 'chunkOverlap is no longer used - chunking is now model-based. Will be removed in v2.0.0.',
  embeddingBatchSize: 'embeddingBatchSize is unused - token batching (maxTokensPerBatch) is used instead. Will be removed in v2.0.0.',
  batchSize: 'batchSize is a legacy alias for fileProcessingBatchSize. Will be removed in v2.0.0.'
};

// ============================================================================
// Build DEFAULT_CONFIG from SCHEMA (for backward compatibility)
// ============================================================================

export const DEFAULT_CONFIG = Object.fromEntries(
  Object.entries(SCHEMA)
    .filter(([, schema]) => schema.default !== undefined)
    .map(([key, schema]) => [key, schema.default])
);
