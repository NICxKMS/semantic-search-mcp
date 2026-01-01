import fs from "fs/promises";
import path from "path";
import { fileURLToPath } from "url";
import { ProjectDetector } from "../project/detector.js";
import { configLog as log } from "../utils/logger.js";

const DEFAULT_CONFIG = {
  searchDirectory: ".",
  fileExtensions: [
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
  excludePatterns: [
    // Gitignore-style patterns (no need for ** prefix/suffix)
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
  fileProcessingBatchSize: 100,  // Batch size for file processing (renamed from batchSize for clarity)
  maxFileSize: 1048576, // 1MB - skip files larger than this
  maxResults: 5,
  enableCache: true,
  cacheDirectory: "./.workspace-semantic-index-cache",
  watchFiles: false,
  verbose: false,
  workerThreads: 1, // Number of worker processes (1 recommended with ONNX threading)
  numThreads: 0, // ONNX intra-op threads: 0 = auto (all cores), or set specific number
  embeddingModel: "Xenova/all-MiniLM-L6-v2",
  semanticWeight: 0.7,
  exactMatchBoost: 1.5,
  smartIndexing: true,
  device: "auto", // "auto", "dml", "cpu"
  dtype: "fp32", // "fp32", "fp16", "q8", "q4" - GPU precision
  embeddingBatchSize: 32, // Batch size for GPU embedding (1 = sequential, 32 = optimal for most GPUs)
  embeddingDimension: null // null = use model's full dimension, or set to 256, 384, 512, etc. (Matryoshka)
};

let config = { ...DEFAULT_CONFIG };

export async function loadConfig(workspaceDir = null) {
  try {
    // Determine the base directory for configuration
    let baseDir;
    let configPath;
    
    if (workspaceDir) {
      // Workspace mode: load config from workspace root
      baseDir = path.resolve(workspaceDir);
      configPath = path.join(baseDir, "config.json");
      log.info(`Workspace mode: ${baseDir}`);
    } else {
      // Server mode: use current working directory as base
      // This works correctly for both npm run dev (src/) and npm run start (dist/)
      baseDir = process.cwd();
      configPath = path.join(baseDir, "config.json");
    }
    
    let userConfig = {};
    try {
      const configData = await fs.readFile(configPath, "utf-8");
      userConfig = JSON.parse(configData);
    } catch (configError) {
      if (workspaceDir) {
        log.info(`No config.json in workspace, using defaults`);
      } else {
        log.info(`No config.json found: ${configError.message}`);
      }
    }
    
    config = { ...DEFAULT_CONFIG, ...userConfig };
    
    // Set workspace-specific directories
    if (workspaceDir) {
      config.searchDirectory = baseDir;
      config.cacheDirectory = path.join(baseDir, ".workspace-semantic-index-cache");
    } else {
      config.searchDirectory = path.resolve(baseDir, config.searchDirectory);
      config.cacheDirectory = path.resolve(baseDir, config.cacheDirectory);
    }
    
    // Smart project detection
    if (config.smartIndexing !== false) {
      const detector = new ProjectDetector(config.searchDirectory);
      const detectedTypes = await detector.detectProjectTypes();
      
      if (detectedTypes.length > 0) {
        const smartPatterns = detector.getSmartIgnorePatterns();
        
        // Merge smart patterns with user patterns (user patterns take precedence)
        const userPatterns = userConfig.excludePatterns || [];
        config.excludePatterns = [
          ...smartPatterns,
          ...userPatterns
        ];
        
        log.info(`Smart indexing: ${detectedTypes.join(', ')}`);
        log.info(`Applied ${smartPatterns.length} smart ignore patterns`);
      } else {
        log.info("No project markers detected, using default patterns");
      }
    }
    
    log.info("Loaded configuration from config.json");
  } catch (error) {
    log.warn("Using default configuration (config.json not found or invalid)");
    log.info(`Error: ${error.message}`);
  }
  
  // Apply environment variable overrides (prefix: SMART_CODING_) with validation
  if (process.env.SMART_CODING_VERBOSE !== undefined) {
    const value = process.env.SMART_CODING_VERBOSE;
    if (value === 'true' || value === 'false') {
      config.verbose = value === 'true';
    }
  }
  
  if (process.env.SMART_CODING_BATCH_SIZE !== undefined) {
    const value = parseInt(process.env.SMART_CODING_BATCH_SIZE, 10);
    if (!isNaN(value) && value > 0 && value <= 1000) {
      config.batchSize = value;
    } else {
      log.info(`Invalid SMART_CODING_BATCH_SIZE: ${process.env.SMART_CODING_BATCH_SIZE}, using default`);
    }
  }
  
  if (process.env.SMART_CODING_MAX_FILE_SIZE !== undefined) {
    const value = parseInt(process.env.SMART_CODING_MAX_FILE_SIZE, 10);
    if (!isNaN(value) && value > 0) {
      config.maxFileSize = value;
    } else {
      log.info(`Invalid SMART_CODING_MAX_FILE_SIZE: ${process.env.SMART_CODING_MAX_FILE_SIZE}, using default`);
    }
  }
  
  if (process.env.SMART_CODING_MAX_RESULTS !== undefined) {
    const value = parseInt(process.env.SMART_CODING_MAX_RESULTS, 10);
    if (!isNaN(value) && value > 0 && value <= 100) {
      config.maxResults = value;
    } else {
      log.info(`Invalid SMART_CODING_MAX_RESULTS: ${process.env.SMART_CODING_MAX_RESULTS}, using default`);
    }
  }
  
  if (process.env.SMART_CODING_SMART_INDEXING !== undefined) {
    const value = process.env.SMART_CODING_SMART_INDEXING;
    if (value === 'true' || value === 'false') {
      config.smartIndexing = value === 'true';
    }
  }
  
  if (process.env.SMART_CODING_WATCH_FILES !== undefined) {
    const value = process.env.SMART_CODING_WATCH_FILES;
    if (value === 'true' || value === 'false') {
      config.watchFiles = value === 'true';
    }
  }
  
  if (process.env.SMART_CODING_SEMANTIC_WEIGHT !== undefined) {
    const value = parseFloat(process.env.SMART_CODING_SEMANTIC_WEIGHT);
    if (!isNaN(value) && value >= 0 && value <= 1) {
      config.semanticWeight = value;
    } else {
      log.info(`Invalid SMART_CODING_SEMANTIC_WEIGHT: ${process.env.SMART_CODING_SEMANTIC_WEIGHT}, using default (must be 0-1)`);
    }
  }
  
  if (process.env.SMART_CODING_EXACT_MATCH_BOOST !== undefined) {
    const value = parseFloat(process.env.SMART_CODING_EXACT_MATCH_BOOST);
    if (!isNaN(value) && value >= 0) {
      config.exactMatchBoost = value;
    } else {
      log.info(`Invalid SMART_CODING_EXACT_MATCH_BOOST: ${process.env.SMART_CODING_EXACT_MATCH_BOOST}, using default`);
    }
  }
  
  if (process.env.SMART_CODING_EMBEDDING_MODEL !== undefined) {
    const value = process.env.SMART_CODING_EMBEDDING_MODEL.trim();
    if (value.length > 0) {
      config.embeddingModel = value;
      log.info(`Using custom embedding model: ${value}`);
    }
  }
  
  if (process.env.SMART_CODING_WORKER_THREADS !== undefined) {
    const value = process.env.SMART_CODING_WORKER_THREADS.trim().toLowerCase();
    if (value === 'auto') {
      config.workerThreads = 'auto';
    } else {
      const numValue = parseInt(value, 10);
      if (!isNaN(numValue) && numValue >= 1 && numValue <= 32) {
        config.workerThreads = numValue;
      } else {
        log.info(`Invalid SMART_CODING_WORKER_THREADS: ${value}, using default (must be 'auto' or 1-32)`);
      }
    }
  }
  
  // Freeze config for V8 inline caching optimization
  return Object.freeze(config);
}

export function getConfig() {
  return config;
}

export { DEFAULT_CONFIG };
