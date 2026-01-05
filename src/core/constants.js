/**
 * Constants Module
 * 
 * Centralized location for all magic numbers and configuration constants.
 * Import these values instead of hardcoding them throughout the codebase.
 * 
 * @module core/constants
 */

// ============================================================================
// Query Limits
// ============================================================================

/** Maximum allowed query string length */
export const MAX_QUERY_LENGTH = 10000;

/** Maximum symbol query length for find_symbol tool */
export const MAX_SYMBOL_QUERY_LENGTH = 500;

// ============================================================================
// Cache Sizes
// ============================================================================

/** Maximum query cache size in bytes (5MB) */
export const QUERY_CACHE_MAX_SIZE_BYTES = 5 * 1024 * 1024;

/** Default number of entries in query cache */
export const QUERY_CACHE_DEFAULT_SIZE = 1000;

// ============================================================================
// Search Parameters
// ============================================================================

/** Boost applied when content matches a symbol name */
export const SYMBOL_MATCH_BOOST = 0.02;

/** Default number of semantic candidates to consider */
export const DEFAULT_SEMANTIC_CANDIDATES = 100;

/** Default maximum search results */
export const DEFAULT_MAX_RESULTS = 10;

// ============================================================================
// VectorStore Limits
// ============================================================================

/** Default maximum vectors in memory */
export const DEFAULT_MAX_VECTORS = 100000;

/** Default ratio of vectors to evict when at capacity (10%) */
export const DEFAULT_EVICTION_RATIO = 0.1;

// ============================================================================
// Worker Settings
// ============================================================================

/** Timeout for worker batch processing (5 minutes) */
export const WORKER_BATCH_TIMEOUT_MS = 300000;

/** Timeout for worker initialization (2 minutes) */
export const WORKER_INIT_TIMEOUT_MS = 120000;

// ============================================================================
// AST Limits
// ============================================================================

/** Maximum AST recursion depth to prevent stack overflow */
export const MAX_AST_DEPTH = 500;

/** Maximum total AST nodes to process */
export const MAX_AST_TOTAL_NODES = 100000;

// ============================================================================
// File Limits
// ============================================================================

/** Default maximum file size (1MB) */
export const DEFAULT_MAX_FILE_SIZE = 1024 * 1024;

/** Default chunk size in characters */
export const DEFAULT_CHUNK_SIZE = 1500;

/** Default chunk overlap in characters */
export const DEFAULT_CHUNK_OVERLAP = 200;

// ============================================================================
// Circuit Breaker
// ============================================================================

/** Default GPU failure threshold before circuit opens */
export const DEFAULT_GPU_FAILURE_THRESHOLD = 3;

/** Default GPU reset timeout in milliseconds (1 minute) */
export const DEFAULT_GPU_RESET_TIMEOUT_MS = 60000;

// ============================================================================
// BM25 Parameters
// ============================================================================

/** BM25 term frequency saturation parameter */
export const BM25_K1 = 1.5;

/** BM25 length normalization parameter */
export const BM25_B = 0.75;

// ============================================================================
// Content Length Limits
// ============================================================================

/** Maximum content length for text chunking operations */
export const MAX_CHUNK_CONTENT_LENGTH = 100000;

/** Maximum content length for symbol extraction */
export const MAX_SYMBOL_CONTENT_LENGTH = 100000;

/** Maximum input length for cross-encoder reranking */
export const MAX_CROSS_ENCODER_INPUT_LENGTH = 512;

/** Maximum preprocessed query length */
export const MAX_PREPROCESSED_QUERY_LENGTH = 10000;

/** Maximum query length for symbol search */
export const MAX_SYMBOL_QUERY_LENGTH_SEARCH = 200;

// ============================================================================
// Processing Limits
// ============================================================================

/** Default target tokens per chunk */
export const DEFAULT_TARGET_TOKENS = 400;

/** Batch size for file hash operations */
export const HASH_BATCH_SIZE = 500;

/** Maximum iterations when walking parent AST nodes */
export const MAX_PARENT_ITERATIONS = 100;

/** Maximum symbols to extract per content chunk */
export const MAX_SYMBOLS_PER_CHUNK = 500;

/** Maximum symbols per file during symbol search */
export const MAX_SYMBOLS_PER_FILE = 200;

/** Maximum total symbols in symbol index */
export const MAX_TOTAL_SYMBOLS = 50000;

// ============================================================================
// Chunking Parameters
// ============================================================================

/** Multiplier for near-limit split threshold (splits at 60% of target tokens) */
export const CHUNKING_SPLIT_THRESHOLD = 0.6;

/** Number of header lines to scan for imports during context enrichment */
export const CHUNKING_HEADER_LINES = 30;

/** Maximum imports to include in chunk context */
export const CHUNKING_MAX_IMPORTS = 3;

// ============================================================================
// Cross-Encoder Parameters
// ============================================================================

/** Batch size for cross-encoder scoring */
export const CROSS_ENCODER_BATCH_SIZE = 64;

/** Weight for original score in blended ranking (40%) */
export const CROSS_ENCODER_ORIGINAL_WEIGHT = 0.4;

/** Weight for cross-encoder score in blended ranking (60%) */
export const CROSS_ENCODER_CE_WEIGHT = 0.6;

// ============================================================================
// Streaming Thresholds
// ============================================================================

/** Vector count threshold for switching to streaming writes */
export const STREAMING_THRESHOLD = 10000;

/** Number of vectors to write at a time during streaming */
export const STREAMING_CHUNK_SIZE = 1000;

/** Yield to event loop after this many vectors */
export const STREAMING_YIELD_INTERVAL = 10000;
