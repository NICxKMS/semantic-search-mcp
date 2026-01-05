#!/usr/bin/env node
import {
  CpuEmbeddingProcessor,
  DeviceType,
  EmbeddingProcessor,
  ProgressBar,
  cacheLog,
  computeVectorNorm,
  configLog,
  cosineSimilarity,
  cosineSimilarityWithNorm,
  createLogger,
  detectorLog,
  embeddingLog,
  getElapsed,
  gpuLog,
  indexerLog,
  initLogging,
  searchLog,
  serverLog
} from "./chunk-NP26RFV2.js";
import {
  GRAMMAR_MANIFEST,
  getChunkTypesForExtension,
  getGrammarFileForExtension,
  getGrammarForExtension,
  getLanguageFamilyForExtension,
  isExtensionSupported,
  normalizeExtension
} from "./chunk-RGK4M6JN.js";

// src/server.js
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import fs12 from "fs/promises";

// src/core/config.js
import fs2 from "fs/promises";
import path2 from "path";

// src/project/detector.js
import fs from "fs/promises";
import path from "path";

// src/project/ignore-patterns.js
var IGNORE_PATTERNS = {
  // JavaScript/Node.js
  javascript: [
    "node_modules/",
    ".next/",
    "dist/",
    "build/",
    ".nuxt/",
    ".output/",
    ".vercel/",
    ".netlify/",
    "out/",
    "coverage/",
    ".nyc_output/",
    "npm-debug.log*",
    "yarn-debug.log*",
    "yarn-error.log*",
    ".pnpm-store/",
    ".turbo/",
    // Lock files (large, not code)
    "package-lock.json",
    "pnpm-lock.yaml",
    "yarn.lock",
    "bun.lockb",
    "shrinkwrap.yaml"
  ],
  // Python
  python: [
    "__pycache__/",
    "*.pyc",
    "*.pyd",
    ".Python",
    "develop-eggs/",
    "downloads/",
    "eggs/",
    ".eggs/",
    "lib/",
    "lib64/",
    "parts/",
    "sdist/",
    "var/",
    "*.egg-info/",
    ".installed.cfg",
    "*.egg",
    ".venv/",
    "venv/",
    "env/",
    "ENV/",
    ".pytest_cache/",
    "htmlcov/",
    ".tox/",
    ".coverage",
    ".hypothesis/",
    ".mypy_cache/",
    ".ruff_cache/"
  ],
  // Java/Maven
  java: [
    "target/",
    ".gradle/",
    ".idea/",
    "*.iml",
    "gen/",
    "classes/",
    ".classpath",
    ".project",
    ".settings/",
    ".m2/",
    "*.class",
    "*.jar",
    "*.war",
    "*.ear"
  ],
  // Android
  android: [
    ".gradle/",
    ".idea/",
    "*.iml",
    "local.properties",
    "captures/",
    ".externalNativeBuild/",
    ".cxx/",
    "*.apk",
    "*.aar",
    "*.ap_",
    "*.dex",
    "google-services.json",
    "gradle-app.setting",
    ".navigation/"
  ],
  // iOS/Swift
  ios: [
    "Pods/",
    "DerivedData/",
    "xcuserdata/",
    "*.xcarchive",
    ".build/",
    "Packages/",
    ".swiftpm/",
    "Carthage/Build/",
    "fastlane/report.xml",
    "fastlane/Preview.html",
    "fastlane/screenshots/",
    "fastlane/test_output/",
    "*.moved-aside",
    "*.xcuserstate",
    "*.hmap",
    "*.ipa"
  ],
  // Go
  go: [
    "vendor/",
    "bin/",
    "pkg/",
    "*.exe",
    "*.test",
    "*.prof"
  ],
  // PHP
  php: [
    "vendor/",
    "composer.phar",
    "composer.lock",
    ".phpunit.result.cache"
  ],
  // Rust
  rust: [
    "target/",
    "Cargo.lock",
    "*.rs.bk"
  ],
  // Ruby
  ruby: [
    "vendor/bundle/",
    ".bundle/",
    "Gemfile.lock",
    ".byebug_history"
  ],
  // .NET/C#
  dotnet: [
    "bin/",
    "obj/",
    "packages/",
    "*.user",
    "*.suo",
    ".vs/",
    "node_modules/"
  ],
  // Common (IDE, OS, Build tools)
  common: [
    // Version control
    ".git/",
    ".svn/",
    ".hg/",
    ".bzr/",
    // OS files
    ".DS_Store",
    "Thumbs.db",
    "desktop.ini",
    "$RECYCLE.BIN/",
    // Backup files
    "*.bak",
    "*.backup",
    "*~",
    "*.swp",
    "*.swo",
    "*.swn",
    "#*#",
    ".#*",
    // Lock files (editor/runtime)
    ".~lock*",
    // Package manager lock files (large, not code)
    "package-lock.json",
    "pnpm-lock.yaml",
    "yarn.lock",
    "composer.lock",
    "Gemfile.lock",
    "Cargo.lock",
    "poetry.lock",
    "Pipfile.lock",
    "go.sum",
    "bun.lockb",
    // Logs
    "*.log",
    "logs/",
    "*.log.*",
    // IDEs and Editors
    ".vscode/",
    ".idea/",
    ".sublime-project",
    ".sublime-workspace",
    "nbproject/",
    ".settings/",
    ".metadata/",
    ".classpath",
    ".project",
    ".c9/",
    "*.launch",
    "*.tmproj",
    "*.tmproject",
    "tmtags",
    // Vim
    ".*.sw?",
    "Session.vim",
    // Environment files (secrets)
    ".env",
    ".env.local",
    ".env.*.local",
    ".env.production",
    ".env.development",
    ".env.test",
    "secrets.json",
    "secrets.yaml",
    "secrets.yml",
    "*.key",
    "*.pem",
    "*.crt",
    "*.cer",
    "*.p12",
    "*.pfx",
    // Temporary files
    "tmp/",
    "temp/",
    "*.tmp",
    "*.temp",
    ".cache/",
    // Session & runtime
    ".sass-cache/",
    "connect.lock",
    "*.pid",
    "*.seed",
    "*.pid.lock",
    // Coverage & test output
    "coverage/",
    ".nyc_output/",
    "test-results/",
    "*.cover",
    "*.coverage",
    "htmlcov/",
    // Documentation builds
    "docs/_build/",
    "site/",
    // Misc
    "*.orig",
    "core",
    "*.core"
  ]
};
var FILE_TYPE_MAP = {
  // JavaScript/Node
  "package.json": "javascript",
  "package-lock.json": "javascript",
  "yarn.lock": "javascript",
  "pnpm-lock.yaml": "javascript",
  // Python
  "requirements.txt": "python",
  "Pipfile": "python",
  "pyproject.toml": "python",
  "setup.py": "python",
  // Android
  "build.gradle": "android",
  "build.gradle.kts": "android",
  "settings.gradle": "android",
  // Java
  "pom.xml": "java",
  // iOS
  "Podfile": "ios",
  "Package.swift": "ios",
  // Go
  "go.mod": "go",
  // PHP
  "composer.json": "php",
  // Rust
  "Cargo.toml": "rust",
  // Ruby
  "Gemfile": "ruby",
  // .NET
  "*.csproj": "dotnet",
  "*.sln": "dotnet"
};

// src/project/detector.js
var COMPILED_WILDCARD_PATTERNS = /* @__PURE__ */ new Map();
for (const pattern of Object.keys(FILE_TYPE_MAP)) {
  if (pattern.includes("*")) {
    COMPILED_WILDCARD_PATTERNS.set(pattern, new RegExp("^" + pattern.replace("*", ".*") + "$"));
  }
}
var ProjectDetector = class {
  constructor(searchDirectory) {
    this.searchDirectory = searchDirectory;
    this.detectedTypes = /* @__PURE__ */ new Set();
  }
  async detectProjectTypes() {
    const markerFiles = Object.keys(FILE_TYPE_MAP);
    for (const marker of markerFiles) {
      if (marker.includes("*")) {
        await this.detectWithWildcard(marker);
      } else {
        await this.detectExactFile(marker);
      }
    }
    return Array.from(this.detectedTypes);
  }
  async detectExactFile(markerFile) {
    const markerPath = path.join(this.searchDirectory, markerFile);
    try {
      await fs.access(markerPath);
      const projectType = FILE_TYPE_MAP[markerFile];
      this.detectedTypes.add(projectType);
      detectorLog.debug(`Detected ${projectType} (${markerFile})`);
    } catch {
    }
  }
  async detectWithWildcard(pattern) {
    try {
      const files = await fs.readdir(this.searchDirectory);
      const regex = COMPILED_WILDCARD_PATTERNS.get(pattern);
      for (const file of files) {
        if (regex.test(file)) {
          const projectType = FILE_TYPE_MAP[pattern];
          this.detectedTypes.add(projectType);
          detectorLog.debug(`Detected ${projectType} (${file})`);
          break;
        }
      }
    } catch {
    }
  }
  getSmartIgnorePatterns() {
    const patterns = [...IGNORE_PATTERNS.common];
    for (const type of this.detectedTypes) {
      if (IGNORE_PATTERNS[type]) {
        patterns.push(...IGNORE_PATTERNS[type]);
      }
    }
    return [...new Set(patterns)];
  }
  getSummary() {
    return {
      detectedTypes: Array.from(this.detectedTypes),
      patternCount: this.getSmartIgnorePatterns().length
    };
  }
};

// src/core/constants.js
var MAX_QUERY_LENGTH = 1e4;
var QUERY_CACHE_MAX_SIZE_BYTES = 5 * 1024 * 1024;
var QUERY_CACHE_DEFAULT_SIZE = 1e3;
var SYMBOL_MATCH_BOOST = 0.02;
var DEFAULT_SEMANTIC_CANDIDATES = 100;
var DEFAULT_MAX_RESULTS = 10;
var DEFAULT_MAX_VECTORS = 1e5;
var DEFAULT_EVICTION_RATIO = 0.1;
var WORKER_BATCH_TIMEOUT_MS = 3e5;
var WORKER_INIT_TIMEOUT_MS = 12e4;
var MAX_AST_DEPTH = 500;
var DEFAULT_MAX_FILE_SIZE = 1024 * 1024;
var DEFAULT_GPU_FAILURE_THRESHOLD = 3;
var DEFAULT_GPU_RESET_TIMEOUT_MS = 6e4;
var BM25_K1 = 1.5;
var BM25_B = 0.75;
var MAX_SYMBOL_CONTENT_LENGTH = 1e5;
var MAX_CROSS_ENCODER_INPUT_LENGTH = 512;
var MAX_SYMBOL_QUERY_LENGTH_SEARCH = 200;
var DEFAULT_TARGET_TOKENS = 400;
var HASH_BATCH_SIZE = 500;
var MAX_PARENT_ITERATIONS = 100;
var MAX_SYMBOLS_PER_CHUNK = 500;
var MAX_SYMBOLS_PER_FILE = 200;
var MAX_TOTAL_SYMBOLS = 5e4;
var STREAMING_THRESHOLD = 1e4;
var STREAMING_CHUNK_SIZE = 1e3;
var STREAMING_YIELD_INTERVAL = 1e4;

// src/core/config-schema.js
var SCHEMA = {
  searchDirectory: {
    default: "./",
    type: "string"
  },
  fileExtensions: {
    default: [
      // JavaScript/TypeScript
      "js",
      "ts",
      "jsx",
      "tsx",
      "mjs",
      "cjs",
      // Styles
      "css",
      "scss",
      "sass",
      "less",
      "styl",
      // Markup
      "html",
      "htm",
      "xml",
      "svg",
      // Python
      "py",
      "pyw",
      "pyx",
      // Java/Kotlin/Scala
      "java",
      "kt",
      "kts",
      "scala",
      // C/C++
      "c",
      "cpp",
      "cc",
      "cxx",
      "h",
      "hpp",
      "hxx",
      // C#
      "cs",
      "csx",
      // Go
      "go",
      // Rust
      "rs",
      // Ruby
      "rb",
      "rake",
      // PHP
      "php",
      "phtml",
      // Swift
      "swift",
      // Shell scripts
      "sh",
      "bash",
      "zsh",
      "fish",
      // Config & Data
      "json",
      "yaml",
      "yml",
      "toml",
      "ini",
      "env",
      // Documentation
      "md",
      "mdx",
      "txt",
      "rst",
      // Database
      "sql",
      // Other
      "r",
      "R",
      "lua",
      "vim",
      "pl",
      "pm"
    ],
    type: "array"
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
    type: "array"
  },
  fileProcessingBatchSize: {
    default: 128,
    type: "number",
    min: 1,
    max: 1e3
  },
  maxFileSize: {
    default: DEFAULT_MAX_FILE_SIZE,
    type: "number",
    min: 1024,
    max: 104857600
  },
  maxResults: {
    default: DEFAULT_MAX_RESULTS,
    type: "number",
    min: 1,
    max: 100
  },
  enableCache: {
    default: true,
    type: "boolean"
  },
  cacheDirectory: {
    default: "./.workspace-semantic-index-cache",
    type: "string"
  },
  watchFiles: {
    default: true,
    type: "boolean"
  },
  verbose: {
    default: false,
    type: "boolean"
  },
  workerThreads: {
    default: 1,
    oneOf: ["auto", { type: "number", min: 1, max: 64 }]
  },
  numThreads: {
    default: 0,
    type: "number",
    min: 0,
    max: 256
  },
  embeddingModel: {
    default: "Xenova/all-MiniLM-L6-v2",
    type: "string"
  },
  semanticWeight: {
    default: 0.7,
    type: "number",
    min: 0,
    max: 1
  },
  exactMatchBoost: {
    default: 1.5,
    type: "number",
    min: 0,
    max: 10
  },
  smartIndexing: {
    default: true,
    type: "boolean"
  },
  device: {
    default: "auto",
    type: "string",
    enum: ["auto", "cpu", "dml", "cuda", "webgpu"]
  },
  dtype: {
    default: "fp16",
    type: "string",
    enum: ["fp32", "fp16", "q8", "q4"]
  },
  embeddingBatchSize: {
    default: 32,
    type: "number",
    min: 1,
    max: 256,
    /** @deprecated Since v1.0.0. Will be removed in v2.0.0. Use maxTokensPerBatch instead. */
    deprecated: "embeddingBatchSize is unused - token batching (maxTokensPerBatch) is used instead. Will be removed in v2.0.0."
  },
  maxTokensPerBatch: {
    default: 4096,
    type: "number",
    min: 256,
    max: 32768
  },
  maxChunksPerBatch: {
    default: 64,
    type: "number",
    min: 1,
    max: 256
  },
  embeddingDimension: {
    default: null,
    oneOf: [null, { type: "number", min: 64, max: 4096 }]
  },
  gpuFailureThreshold: {
    default: DEFAULT_GPU_FAILURE_THRESHOLD,
    type: "number",
    min: 1,
    max: 20
  },
  gpuResetTimeout: {
    default: DEFAULT_GPU_RESET_TIMEOUT_MS,
    type: "number",
    min: 1e3,
    max: 6e5
  },
  maxVectors: {
    default: DEFAULT_MAX_VECTORS,
    type: "number",
    min: 1e3,
    max: 1e6
  },
  evictionRatio: {
    default: DEFAULT_EVICTION_RATIO,
    type: "number",
    min: 0.01,
    max: 0.5
  },
  keepWorkersAlive: {
    default: true,
    type: "boolean"
  },
  useQueryCache: {
    default: void 0,
    // Optional - when undefined, query caching is disabled
    type: "boolean",
    description: "Enable LRU cache for search queries. Default: disabled (undefined)."
  },
  queryCacheSize: {
    default: void 0,
    // Optional
    type: "number",
    min: 100,
    max: 1e4
  },
  useBM25: {
    default: void 0,
    // Optional - when undefined, BM25 is enabled (default hybrid search)
    type: "boolean",
    description: "Enable BM25 keyword search in hybrid mode. Default: enabled via hybrid search."
  },
  useCrossEncoder: {
    default: void 0,
    // Optional
    type: "boolean"
  },
  crossEncoderModel: {
    default: void 0,
    // Optional
    type: "string"
  },
  batchSize: {
    default: void 0,
    type: "number",
    min: 1,
    max: 1e3,
    /** @deprecated Since v1.0.0. Will be removed in v2.0.0. Use fileProcessingBatchSize instead. */
    deprecated: "batchSize is a legacy alias for fileProcessingBatchSize. Will be removed in v2.0.0."
  },
  gpuId: {
    default: void 0,
    // Optional
    type: "number",
    min: 0,
    max: 16
  },
  usePipeline: {
    default: true,
    // ADR-002: Pipeline decoupling for GPU utilization improvement
    type: "boolean"
  },
  pipelinePrefetchDepth: {
    default: 3,
    // ADR-002: Number of batches to pre-tokenize (increased for GPU utilization)
    type: "number",
    min: 1,
    max: 8
  }
};
var DEPRECATED_OPTIONS = {
  chunkSize: "chunkSize is no longer used - chunking is now model-based. Will be removed in v2.0.0.",
  chunkOverlap: "chunkOverlap is no longer used - chunking is now model-based. Will be removed in v2.0.0.",
  embeddingBatchSize: "embeddingBatchSize is unused - token batching (maxTokensPerBatch) is used instead. Will be removed in v2.0.0.",
  batchSize: "batchSize is a legacy alias for fileProcessingBatchSize. Will be removed in v2.0.0."
};
var DEFAULT_CONFIG = Object.fromEntries(
  Object.entries(SCHEMA).filter(([, schema]) => schema.default !== void 0).map(([key, schema]) => [key, schema.default])
);

// src/core/config-env.js
function parseEnvString(key, allowed = null) {
  const value = process.env[key];
  if (value === void 0) return void 0;
  const trimmed = value.trim();
  if (trimmed.length === 0) return void 0;
  if (allowed && !allowed.includes(trimmed)) {
    configLog.warn(`Invalid ${key}: "${trimmed}", must be one of [${allowed.join(", ")}]`);
    return void 0;
  }
  return trimmed;
}
function parseEnvInt(key, min = -Infinity, max = Infinity) {
  const value = process.env[key];
  if (value === void 0) return void 0;
  const num = parseInt(value, 10);
  if (isNaN(num)) {
    configLog.warn(`Invalid ${key}: "${value}" is not a number`);
    return void 0;
  }
  if (num < min || num > max) {
    configLog.warn(`Invalid ${key}: ${num} must be between ${min} and ${max}`);
    return void 0;
  }
  return num;
}
function parseEnvFloat(key, min = -Infinity, max = Infinity) {
  const value = process.env[key];
  if (value === void 0) return void 0;
  const num = parseFloat(value);
  if (isNaN(num)) {
    configLog.warn(`Invalid ${key}: "${value}" is not a number`);
    return void 0;
  }
  if (num < min || num > max) {
    configLog.warn(`Invalid ${key}: ${num} must be between ${min} and ${max}`);
    return void 0;
  }
  return num;
}
function parseEnvBoolean(key) {
  const value = process.env[key];
  if (value === void 0) return void 0;
  const lower = value.toLowerCase();
  if (["true", "1", "yes", "on"].includes(lower)) return true;
  if (["false", "0", "no", "off"].includes(lower)) return false;
  configLog.warn(`Invalid ${key}: "${value}" is not a boolean`);
  return void 0;
}
function parseEnvWorkers(key) {
  const value = process.env[key];
  if (value === void 0) return void 0;
  const trimmed = value.trim().toLowerCase();
  if (trimmed === "auto") return "auto";
  const num = parseInt(trimmed, 10);
  if (isNaN(num) || num < 1 || num > 64) {
    configLog.warn(`Invalid ${key}: must be 'auto' or number 1-64`);
    return void 0;
  }
  return num;
}
function loadEnvOverrides() {
  const overrides = {};
  const overriddenKeys = [];
  const verbose = parseEnvBoolean("SMART_CODING_VERBOSE");
  if (verbose !== void 0) {
    overrides.verbose = verbose;
    overriddenKeys.push("verbose");
  }
  const smartIndexing = parseEnvBoolean("SMART_CODING_SMART_INDEXING");
  if (smartIndexing !== void 0) {
    overrides.smartIndexing = smartIndexing;
    overriddenKeys.push("smartIndexing");
  }
  const watchFiles = parseEnvBoolean("SMART_CODING_WATCH_FILES");
  if (watchFiles !== void 0) {
    overrides.watchFiles = watchFiles;
    overriddenKeys.push("watchFiles");
  }
  const batchSize = parseEnvInt("SMART_CODING_BATCH_SIZE", 1, 1e3);
  if (batchSize !== void 0) {
    overrides.batchSize = batchSize;
    overriddenKeys.push("batchSize");
  }
  const maxFileSize = parseEnvInt("SMART_CODING_MAX_FILE_SIZE", 1024, 104857600);
  if (maxFileSize !== void 0) {
    overrides.maxFileSize = maxFileSize;
    overriddenKeys.push("maxFileSize");
  }
  const maxResults = parseEnvInt("SMART_CODING_MAX_RESULTS", 1, 100);
  if (maxResults !== void 0) {
    overrides.maxResults = maxResults;
    overriddenKeys.push("maxResults");
  }
  const semanticWeight = parseEnvFloat("SMART_CODING_SEMANTIC_WEIGHT", 0, 1);
  if (semanticWeight !== void 0) {
    overrides.semanticWeight = semanticWeight;
    overriddenKeys.push("semanticWeight");
  }
  const exactMatchBoost = parseEnvFloat("SMART_CODING_EXACT_MATCH_BOOST", 0, Infinity);
  if (exactMatchBoost !== void 0) {
    overrides.exactMatchBoost = exactMatchBoost;
    overriddenKeys.push("exactMatchBoost");
  }
  const embeddingModel = parseEnvString("SMART_CODING_EMBEDDING_MODEL");
  if (embeddingModel !== void 0) {
    overrides.embeddingModel = embeddingModel;
    overriddenKeys.push("embeddingModel");
  }
  const workerThreads = parseEnvWorkers("SMART_CODING_WORKER_THREADS");
  if (workerThreads !== void 0) {
    overrides.workerThreads = workerThreads;
    overriddenKeys.push("workerThreads");
  }
  return { overrides, overriddenKeys };
}

// src/core/config.js
function validateField(key, value, schema) {
  if (value === void 0) {
    return { value: schema.default };
  }
  if (schema.oneOf) {
    const valid = schema.oneOf.some((option) => {
      if (option === null) return value === null;
      if (typeof option === "string") return value === option;
      if (option.type === "number") {
        return typeof value === "number" && !isNaN(value) && (option.min === void 0 || value >= option.min) && (option.max === void 0 || value <= option.max);
      }
      return false;
    });
    if (!valid) {
      return {
        value: schema.default,
        warning: `${key}: "${value}" is invalid, using default ${schema.default}`
      };
    }
    return { value };
  }
  if (schema.type) {
    const actualType = Array.isArray(value) ? "array" : typeof value;
    if (actualType !== schema.type) {
      return {
        value: schema.default,
        warning: `${key}: expected ${schema.type}, got ${actualType}, using default ${JSON.stringify(schema.default)}`
      };
    }
  }
  if (schema.enum) {
    if (!schema.enum.includes(value)) {
      return {
        value: schema.default,
        warning: `${key}: "${value}" must be one of [${schema.enum.join(", ")}], using default "${schema.default}"`
      };
    }
  }
  if (schema.type === "number") {
    if (schema.min !== void 0 && value < schema.min) {
      return {
        value: schema.default,
        warning: `${key}: ${value} is below minimum ${schema.min}, using default ${schema.default}`
      };
    }
    if (schema.max !== void 0 && value > schema.max) {
      return {
        value: schema.default,
        warning: `${key}: ${value} is above maximum ${schema.max}, using default ${schema.default}`
      };
    }
  }
  if (schema.validate && typeof schema.validate === "function") {
    const result = schema.validate(value);
    if (result !== true) {
      return {
        value: schema.default,
        warning: `${key}: ${result || "validation failed"}, using default ${JSON.stringify(schema.default)}`
      };
    }
  }
  return { value };
}
function sanitizeConfigKeys(userConfig) {
  const dangerous = ["__proto__", "constructor", "prototype"];
  for (const key of dangerous) {
    if (Object.hasOwn(userConfig, key)) {
      configLog.warn(`Config: ignoring dangerous key "${key}"`);
      delete userConfig[key];
    }
  }
  return userConfig;
}
function validateConfig(userConfig) {
  const warnings = [];
  const validatedConfig = {};
  for (const [key, message] of Object.entries(DEPRECATED_OPTIONS)) {
    if (Object.hasOwn(userConfig, key)) {
      warnings.push(`DEPRECATED: ${message}`);
      delete userConfig[key];
    }
  }
  for (const key of Object.keys(userConfig)) {
    if (!SCHEMA[key]) {
      warnings.push(`Unknown config key: "${key}" (ignored)`);
    }
  }
  for (const [key, schema] of Object.entries(SCHEMA)) {
    const { value, warning } = validateField(key, userConfig[key], schema);
    if (value !== void 0) {
      validatedConfig[key] = value;
    }
    if (warning) {
      warnings.push(warning);
    }
  }
  return { config: validatedConfig, warnings };
}
var config = { ...DEFAULT_CONFIG };
async function loadConfig(workspaceDir = null) {
  const warnings = [];
  try {
    let baseDir;
    let configPath;
    if (workspaceDir) {
      baseDir = path2.resolve(workspaceDir);
      configPath = path2.join(baseDir, "config.json");
      configLog.info(`Workspace mode: ${baseDir}`);
    } else {
      baseDir = process.cwd();
      configPath = path2.join(baseDir, "config.json");
    }
    let userConfig = {};
    try {
      const configData = await fs2.readFile(configPath, "utf-8");
      userConfig = JSON.parse(configData);
      configLog.info("Loaded configuration from config.json");
    } catch (configError) {
      if (configError.code === "ENOENT") {
        if (workspaceDir) {
          configLog.info(`No config.json in workspace, using defaults`);
        } else {
          configLog.info(`No config.json found, using defaults`);
        }
      } else if (configError instanceof SyntaxError) {
        warnings.push(`config.json: Invalid JSON syntax - ${configError.message}`);
        configLog.warn(`Invalid JSON in config.json: ${configError.message}`);
      } else {
        warnings.push(`config.json: ${configError.message}`);
        configLog.warn(`Error reading config.json: ${configError.message}`);
      }
    }
    userConfig = sanitizeConfigKeys(userConfig);
    const mergedConfig = { ...DEFAULT_CONFIG, ...userConfig };
    const { config: validatedConfig, warnings: validationWarnings } = validateConfig(mergedConfig);
    warnings.push(...validationWarnings);
    config = validatedConfig;
    if (workspaceDir) {
      config.searchDirectory = baseDir;
      config.cacheDirectory = path2.join(baseDir, ".workspace-semantic-index-cache");
      configLog.info(`Workspace mode: forced searchDirectory to ${baseDir}`);
    } else {
      config.searchDirectory = path2.resolve(baseDir, config.searchDirectory);
      config.cacheDirectory = path2.resolve(baseDir, config.cacheDirectory);
    }
    if (config.smartIndexing !== false) {
      const detector = new ProjectDetector(config.searchDirectory);
      const detectedTypes = await detector.detectProjectTypes();
      if (detectedTypes.length > 0) {
        const smartPatterns = detector.getSmartIgnorePatterns();
        const userPatterns = userConfig.excludePatterns || [];
        config.excludePatterns = [
          ...smartPatterns,
          ...userPatterns
        ];
        configLog.info(`Smart indexing: ${detectedTypes.join(", ")}`);
        configLog.info(`Applied ${smartPatterns.length} smart ignore patterns`);
      } else {
        configLog.info("No project markers detected, using default patterns");
      }
    }
  } catch (error) {
    warnings.push(`Configuration error: ${error.message}`);
    configLog.warn("Using default configuration due to error");
    configLog.info(`Error: ${error.message}`);
    config = { ...DEFAULT_CONFIG };
  }
  const { overrides: envOverrides, overriddenKeys } = loadEnvOverrides();
  for (const key of overriddenKeys) {
    const oldValue = config[key];
    const newValue = envOverrides[key];
    if (oldValue !== newValue) {
      configLog.info(`Env override: ${key} = ${JSON.stringify(newValue)} (was ${JSON.stringify(oldValue)})`);
    }
  }
  Object.assign(config, envOverrides);
  const frozenConfig = Object.freeze(config);
  return {
    config: frozenConfig,
    warnings
  };
}

// src/core/cache.js
import fs5 from "fs/promises";
import path4 from "path";

// src/core/wal-manager.js
import fs3 from "fs/promises";
import { encode, decode } from "@msgpack/msgpack";
import { crc32 } from "zlib";
var WAL_ENTRY_TYPES = {
  ADD_EMBEDDING: 1,
  DELETE_FILE: 2,
  CHECKPOINT: 16
};
var WAL_COMPACT_SIZE_THRESHOLD = 10 * 1024 * 1024;
var WAL_COMPACT_ENTRY_THRESHOLD = 1e3;
var WAL_HANDLERS = {
  [WAL_ENTRY_TYPES.ADD_EMBEDDING]: {
    validate: (dataLen) => dataLen > 0,
    execute: (key, dataBuffer, vectorStore) => {
      const chunk = decode(dataBuffer);
      if (chunk.vector && !(chunk.vector instanceof Float32Array)) {
        chunk.vector = new Float32Array(chunk.vector);
      }
      if (chunk.norm === void 0 && chunk.vector) {
        chunk.norm = computeVectorNorm(chunk.vector);
      }
      vectorStore.addDirect(chunk);
      return true;
    }
  },
  [WAL_ENTRY_TYPES.DELETE_FILE]: {
    validate: () => true,
    execute: (key, dataBuffer, vectorStore) => {
      vectorStore.removeFileDirect(key);
      return true;
    }
  },
  [WAL_ENTRY_TYPES.CHECKPOINT]: {
    validate: () => true,
    execute: (key, dataBuffer, vectorStore, context) => {
      context.lastValidOffset = context.currentOffset;
      return false;
    }
  }
};
var WalManager = class {
  /**
   * Creates a new WalManager instance.
   * @param {string} walPath - Path to the WAL file
   * @param {string} cacheDirectory - Path to the cache directory
   */
  constructor(walPath, cacheDirectory) {
    this.walPath = walPath;
    this.cacheDirectory = cacheDirectory;
    this.walEntryCount = 0;
    this.walSizeBytes = 0;
    this.pendingWalWrites = [];
    this.flushTimer = null;
    this.flushDelayMs = 0;
    this.isCacheDirectoryEnsured = false;
    this.cacheDirectoryEnsurePromise = null;
    this.flushPromise = null;
    this.compactionPromise = null;
    this.onCompactionNeeded = null;
  }
  /**
   * Ensures the cache directory exists (cached).
   */
  async _ensureCacheDirectory() {
    if (this.isCacheDirectoryEnsured) return;
    if (!this.cacheDirectoryEnsurePromise) {
      this.cacheDirectoryEnsurePromise = fs3.mkdir(this.cacheDirectory, { recursive: true }).then(() => {
        this.isCacheDirectoryEnsured = true;
      }).catch((error) => {
        this.cacheDirectoryEnsurePromise = null;
        throw error;
      });
    }
    await this.cacheDirectoryEnsurePromise;
  }
  /**
   * Schedules a flush once per tick/short interval to batch appends.
   */
  _scheduleFlush() {
    if (!this.walPath) return;
    if (this.flushTimer) return;
    this.flushTimer = setTimeout(() => {
      this.flushTimer = null;
      void this.flush();
    }, this.flushDelayMs);
  }
  /**
   * Checks if compaction thresholds are exceeded.
   * @returns {boolean} True if compaction is needed
   */
  needsCompaction() {
    return this.walSizeBytes >= WAL_COMPACT_SIZE_THRESHOLD || this.walEntryCount >= WAL_COMPACT_ENTRY_THRESHOLD;
  }
  /**
   * Appends an entry to the WAL file.
   * Entry format: [type(1), keyLen(4), key, dataLen(4), data, crc32(4)]
   * 
   * @param {number} type - WAL_ENTRY_TYPES value
   * @param {string} key - File path
   * @param {object|null} data - Chunk data (for ADD_EMBEDDING) or null
   */
  append(type, key, data) {
    if (!this.walPath) return;
    try {
      const keyBuffer = Buffer.from(key, "utf-8");
      const keyLen = keyBuffer.length;
      const dataBuffer = data ? Buffer.from(encode(data)) : Buffer.alloc(0);
      const dataLen = dataBuffer.length;
      const entrySize = 1 + 4 + keyLen + 4 + dataLen + 4;
      const entryBuffer = Buffer.alloc(entrySize);
      let offset = 0;
      entryBuffer.writeUInt8(type, offset);
      offset += 1;
      entryBuffer.writeUInt32LE(keyLen, offset);
      offset += 4;
      keyBuffer.copy(entryBuffer, offset);
      offset += keyLen;
      entryBuffer.writeUInt32LE(dataLen, offset);
      offset += 4;
      if (dataLen > 0) {
        dataBuffer.copy(entryBuffer, offset);
        offset += dataLen;
      }
      const crcValue = crc32(entryBuffer.subarray(0, offset));
      entryBuffer.writeUInt32LE(crcValue, offset);
      this.pendingWalWrites.push(entryBuffer);
      this.walEntryCount++;
      this.walSizeBytes += entrySize;
      this._scheduleFlush();
      if (!this.compactionPromise && this.needsCompaction() && this.onCompactionNeeded) {
        this.compactionPromise = this.onCompactionNeeded().catch((err) => cacheLog.warn("WAL compaction failed:", err.message)).finally(() => {
          this.compactionPromise = null;
        });
      }
    } catch (error) {
      cacheLog.warn("Failed to append WAL entry:", error.message);
    }
  }
  /**
   * Flushes pending WAL writes asynchronously.
   * 
    * Uses a single-flight promise and an atomic queue swap to ensure
    * concurrent callers coalesce into one flush.
   */
  async flush() {
    if (!this.walPath) return;
    if (this.flushTimer) {
      clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }
    if (this.flushPromise) {
      await this.flushPromise;
      if (this.pendingWalWrites.length === 0) return;
    }
    if (this.pendingWalWrites.length === 0) return;
    this.flushPromise = (async () => {
      while (this.pendingWalWrites.length > 0 && this.walPath) {
        const writes = this.pendingWalWrites;
        this.pendingWalWrites = [];
        try {
          await this._ensureCacheDirectory();
          const combined = Buffer.concat(writes);
          await fs3.appendFile(this.walPath, combined);
        } catch (error) {
          if (error?.code === "ENOENT") {
            this.isCacheDirectoryEnsured = false;
            this.cacheDirectoryEnsurePromise = null;
          }
          cacheLog.warn("Failed to flush WAL:", error.message);
          this.pendingWalWrites = writes.concat(this.pendingWalWrites);
          break;
        }
      }
    })().catch((error) => {
      cacheLog.warn("WAL flush failed:", error.message);
    }).finally(() => {
      this.flushPromise = null;
    });
    await this.flushPromise;
  }
  /**
   * Clears the WAL file after a successful snapshot.
   * Writes a CHECKPOINT marker and resets counters.
   */
  async clear() {
    if (!this.walPath) return;
    try {
      if (this.flushTimer) {
        clearTimeout(this.flushTimer);
        this.flushTimer = null;
      }
      await this.flush();
      const checkpointBuffer = Buffer.alloc(1 + 4 + 0 + 4 + 0 + 4);
      let offset = 0;
      checkpointBuffer.writeUInt8(WAL_ENTRY_TYPES.CHECKPOINT, offset);
      offset += 1;
      checkpointBuffer.writeUInt32LE(0, offset);
      offset += 4;
      checkpointBuffer.writeUInt32LE(0, offset);
      offset += 4;
      const crcValue = crc32(checkpointBuffer.subarray(0, offset));
      checkpointBuffer.writeUInt32LE(crcValue, offset);
      await this._ensureCacheDirectory();
      await fs3.writeFile(this.walPath, checkpointBuffer);
      this.walEntryCount = 0;
      this.walSizeBytes = 0;
      this.isCacheDirectoryEnsured = false;
      this.cacheDirectoryEnsurePromise = null;
      cacheLog.info("WAL cleared after snapshot");
    } catch (error) {
      cacheLog.warn("Failed to clear WAL:", error.message);
    }
  }
  /**
   * Replays WAL entries and applies them to the vector store.
   * 
   * @param {object} vectorStore - VectorStore instance to apply entries to
   * @returns {Promise<number>} Number of entries replayed
   */
  async replay(vectorStore) {
    if (!this.walPath) return 0;
    try {
      const walData = await fs3.readFile(this.walPath).catch(() => null);
      if (!walData || walData.length === 0) return 0;
      let offset = 0;
      let entriesReplayed = 0;
      let lastValidOffset = 0;
      while (offset < walData.length) {
        const entryStart = offset;
        if (offset + 13 > walData.length) {
          cacheLog.warn(`WAL truncated at offset ${offset}, truncating to last valid entry`);
          break;
        }
        const type = walData.readUInt8(offset);
        offset += 1;
        const keyLen = walData.readUInt32LE(offset);
        offset += 4;
        if (offset + keyLen + 4 + 4 > walData.length) {
          cacheLog.warn(`WAL entry corrupted at offset ${entryStart}, truncating`);
          break;
        }
        const key = walData.subarray(offset, offset + keyLen).toString("utf-8");
        offset += keyLen;
        const dataLen = walData.readUInt32LE(offset);
        offset += 4;
        if (offset + dataLen + 4 > walData.length) {
          cacheLog.warn(`WAL entry corrupted at offset ${entryStart}, truncating`);
          break;
        }
        const dataBuffer = walData.subarray(offset, offset + dataLen);
        offset += dataLen;
        const storedCrc = walData.readUInt32LE(offset);
        offset += 4;
        const computedCrc = crc32(walData.subarray(entryStart, offset - 4));
        if (storedCrc !== computedCrc) {
          cacheLog.warn(`WAL CRC mismatch at offset ${entryStart}, truncating`);
          break;
        }
        const handler = WAL_HANDLERS[type];
        if (handler && handler.validate(dataLen)) {
          const context = { lastValidOffset, currentOffset: offset };
          const replayed = handler.execute(key, dataBuffer, vectorStore, context);
          if (replayed) entriesReplayed++;
          if (type === WAL_ENTRY_TYPES.CHECKPOINT) {
            lastValidOffset = context.lastValidOffset;
          }
        } else if (!handler) {
          cacheLog.warn(`Unknown WAL entry type: ${type} at offset ${entryStart}`);
        }
        lastValidOffset = offset;
      }
      if (lastValidOffset < walData.length && lastValidOffset > 0) {
        await fs3.writeFile(this.walPath, walData.subarray(0, lastValidOffset));
        cacheLog.info(`WAL truncated to ${lastValidOffset} bytes`);
      }
      if (entriesReplayed > 0) {
        cacheLog.info(`Replayed ${entriesReplayed} WAL entries`);
        this.walEntryCount = entriesReplayed;
        this.walSizeBytes = lastValidOffset;
      }
      return entriesReplayed;
    } catch (error) {
      cacheLog.warn("Failed to replay WAL:", error.message);
      return 0;
    }
  }
  /**
   * Resets WAL state (used when cache is cleared).
   */
  reset() {
    this.walEntryCount = 0;
    this.walSizeBytes = 0;
    this.pendingWalWrites = [];
    if (this.flushTimer) {
      clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }
    this.isCacheDirectoryEnsured = false;
    this.cacheDirectoryEnsurePromise = null;
  }
};

// src/core/cache-serializer.js
import fs4 from "fs/promises";
import { createWriteStream } from "fs";
import path3 from "path";
import { encode as encode2, decode as decode2 } from "@msgpack/msgpack";
var CHUNK_SIZE = STREAMING_CHUNK_SIZE;
var YIELD_INTERVAL = STREAMING_YIELD_INTERVAL;
var DANGEROUS_PATH_PATTERNS = [
  /[\x00-\x1f]/
  // Control characters (null bytes, etc.)
];
var CacheSerializer = class {
  /**
   * Creates a new CacheSerializer instance.
   * @param {string} cacheDirectory - Path to the cache directory
   * @param {string} projectRoot - Absolute path to the project root (for path validation)
   */
  constructor(cacheDirectory, projectRoot = null) {
    this.cacheDirectory = cacheDirectory;
    this.projectRoot = projectRoot;
    this.msgpackFile = path3.join(cacheDirectory, "embeddings.msgpack");
    this.jsonFile = path3.join(cacheDirectory, "embeddings.json");
    this.hashFile = path3.join(cacheDirectory, "file-hashes.json");
  }
  /**
   * Loads the vector store from disk.
   * Tries MessagePack first, falls back to JSON for backward compatibility.
   * 
   * @param {string[]} allowedExtensions - List of allowed file extensions (e.g., ['.js', '.ts'])
   * @returns {Promise<{vectors: object[], usedFormat: string|null}>} Loaded vectors and format used
   */
  async loadVectorStore(allowedExtensions) {
    const cacheData = await this._readCacheFile();
    if (!cacheData) {
      return { vectors: [], usedFormat: null };
    }
    const rawVectors = this._parseRawVectors(cacheData.data);
    if (!rawVectors) {
      this._log("warn", "Invalid cache data format");
      return { vectors: [], usedFormat: null };
    }
    const vectors = this._filterAndTransform(rawVectors, allowedExtensions);
    return { vectors, usedFormat: cacheData.format };
  }
  /**
   * Read cache file from disk.
   * Tries MessagePack first, falls back to JSON for backward compatibility.
   * @returns {Promise<{data: any, format: string}|null>} Cache data and format, or null if not found
   * @private
   */
  async _readCacheFile() {
    try {
      const msgpackData = await fs4.readFile(this.msgpackFile);
      return { data: decode2(msgpackData), format: "msgpack" };
    } catch (msgpackErr) {
      if (msgpackErr.code !== "ENOENT") {
        this._log("warn", `Failed to read msgpack cache: ${msgpackErr.message}`);
      }
    }
    try {
      const jsonData = await fs4.readFile(this.jsonFile, "utf-8");
      return { data: JSON.parse(jsonData), format: "json" };
    } catch (jsonErr) {
      if (jsonErr.code !== "ENOENT") {
        this._log("warn", `Failed to read json cache: ${jsonErr.message}`);
      }
    }
    return null;
  }
  /**
   * Parse and validate raw vector data from cache.
   * @param {any} data - Raw data from cache file
   * @returns {array|null} Array of raw vector objects, or null if invalid
   * @private
   */
  _parseRawVectors(data) {
    if (!Array.isArray(data)) {
      return null;
    }
    return data;
  }
  /**
   * Validate that a file path is safe (no path traversal).
   * Security: Prevents CWE-22 (Path Traversal)
   * 
   * Validation rules:
   * 1. Path must not contain control characters (null bytes, etc.)
   * 2. If projectRoot is set, path must be within projectRoot
   * 3. Relative paths must not traverse upward (..)
   * 
   * @param {string} filePath - File path to validate
   * @returns {boolean} True if path is safe, false otherwise
   * @private
   */
  _isPathSafe(filePath) {
    if (!filePath || typeof filePath !== "string") {
      return false;
    }
    for (const pattern of DANGEROUS_PATH_PATTERNS) {
      if (pattern.test(filePath)) {
        this._log("warn", `Security: Rejected path with control characters: ${filePath.slice(0, 50)}...`);
        return false;
      }
    }
    if (this.projectRoot) {
      const normalizedFile = path3.normalize(filePath);
      const normalizedRoot = path3.normalize(this.projectRoot);
      const relativePath = path3.relative(normalizedRoot, normalizedFile);
      const isAbsolute = path3.isAbsolute(relativePath);
      const traversesUp = relativePath.startsWith("..") || relativePath.startsWith(".." + path3.sep);
      if (isAbsolute || traversesUp) {
        this._log("warn", `Security: Rejected path outside project: ${filePath.slice(0, 50)}...`);
        return false;
      }
    } else {
      if (/\.\.[\\\/]/.test(filePath) || filePath === "..") {
        this._log("warn", `Security: Rejected path with traversal: ${filePath.slice(0, 50)}...`);
        return false;
      }
    }
    return true;
  }
  /**
   * Filter by extension and transform to final format.
   * Security: Validates file paths to prevent path traversal attacks
   * @param {array} rawVectors - Raw vector objects from cache
   * @param {string[]} allowedExtensions - List of allowed file extensions
   * @returns {array} Final vector store array with Float32Array vectors and norms
   * @private
   */
  _filterAndTransform(rawVectors, allowedExtensions) {
    const filtered = rawVectors.filter((chunk) => {
      if (!this._isPathSafe(chunk.file)) {
        return false;
      }
      const ext = path3.extname(chunk.file);
      return allowedExtensions.includes(ext);
    });
    const vectors = filtered.map((chunk) => {
      const vector = chunk.vector instanceof Float32Array ? chunk.vector : new Float32Array(chunk.vector);
      return {
        ...chunk,
        vector,
        norm: chunk.norm ?? computeVectorNorm(vector)
      };
    });
    const filteredCount = rawVectors.length - vectors.length;
    if (filteredCount > 0) {
      this._log("info", `Filtered ${filteredCount} outdated cache entries`);
    }
    return vectors;
  }
  /**
   * Internal logging helper for consistent log formatting.
   * @param {'info'|'warn'|'error'} level - Log level
   * @param {string} message - Log message
   * @private
   */
  _log(level, message) {
    cacheLog[level](message);
  }
  /**
   * Saves the vector store to disk in MessagePack format.
   * Uses streaming writes for large caches to reduce memory pressure.
   * 
   * @param {object[]} vectors - Array of vector store entries
   * @returns {Promise<void>}
   */
  async saveVectorStore(vectors) {
    await fs4.mkdir(this.cacheDirectory, { recursive: true });
    if (vectors.length <= STREAMING_THRESHOLD) {
      const msgpackBuffer = encode2(vectors);
      await fs4.writeFile(this.msgpackFile, msgpackBuffer);
      return;
    }
    this._log("info", `Streaming write for ${vectors.length} vectors`);
    await this._streamingWriteVectorStore(vectors);
  }
  /**
   * Performs streaming write of vector store in chunks.
   * Writes vectors in batches to avoid holding entire encoded buffer in memory.
   * 
   * Format: Single msgpack-encoded array (backward compatible)
   * We build the array incrementally by writing:
   * 1. Array header with total count
   * 2. Each vector encoded individually
   * 
   * @param {object[]} vectors - Array of vector store entries
   * @returns {Promise<void>}
   * @private
   */
  async _streamingWriteVectorStore(vectors) {
    const tempFile = this.msgpackFile + ".tmp";
    return new Promise((resolve, reject) => {
      const stream = createWriteStream(tempFile);
      let error = null;
      stream.on("error", (err) => {
        error = err;
        reject(err);
      });
      stream.on("finish", async () => {
        if (error) return;
        try {
          await fs4.rename(tempFile, this.msgpackFile);
          resolve();
        } catch (err) {
          reject(err);
        }
      });
      this._writeVectorChunks(stream, vectors).then(() => stream.end()).catch((err) => {
        error = err;
        stream.destroy(err);
        reject(err);
      });
    });
  }
  /**
   * Writes vector chunks to stream with periodic yielding.
   * Uses msgpack array header format for backward compatibility.
   * 
   * @param {WriteStream} stream - Writable stream
   * @param {object[]} vectors - Vectors to write
   * @returns {Promise<void>}
   * @private
   */
  async _writeVectorChunks(stream, vectors) {
    const totalCount = vectors.length;
    const header = this._createMsgpackArrayHeader(totalCount);
    stream.write(header);
    for (let i = 0; i < totalCount; i += CHUNK_SIZE) {
      const end = Math.min(i + CHUNK_SIZE, totalCount);
      for (let j = i; j < end; j++) {
        const encoded = encode2(vectors[j]);
        const canContinue = stream.write(encoded);
        if (!canContinue) {
          await new Promise((resolve) => stream.once("drain", resolve));
        }
      }
      if (i > 0 && i % YIELD_INTERVAL === 0) {
        await new Promise((resolve) => setImmediate(resolve));
      }
    }
  }
  /**
   * Creates a msgpack array header for the given count.
   * @param {number} count - Number of elements in array
   * @returns {Buffer} Msgpack array header bytes
   * @private
   */
  _createMsgpackArrayHeader(count) {
    if (count <= 15) {
      return Buffer.from([144 | count]);
    } else if (count <= 65535) {
      const buf = Buffer.alloc(3);
      buf[0] = 220;
      buf.writeUInt16BE(count, 1);
      return buf;
    } else {
      const buf = Buffer.alloc(5);
      buf[0] = 221;
      buf.writeUInt32BE(count, 1);
      return buf;
    }
  }
  /**
   * Loads file hashes from disk.
   * Security: Validates file paths to prevent path traversal
   * 
   * @param {string[]} allowedExtensions - List of allowed file extensions
   * @returns {Promise<Map<string, string>>} Map of file path to hash
   */
  async loadFileHashes(allowedExtensions) {
    const hashes = /* @__PURE__ */ new Map();
    try {
      const hashData = await fs4.readFile(this.hashFile, "utf-8");
      const rawHashes = new Map(Object.entries(JSON.parse(hashData)));
      for (const [file, hash] of rawHashes) {
        if (!this._isPathSafe(file)) {
          continue;
        }
        const ext = path3.extname(file);
        if (allowedExtensions.includes(ext)) {
          hashes.set(file, hash);
        }
      }
    } catch (error) {
      if (error.code !== "ENOENT") {
        cacheLog.warn(`Failed to read file hashes: ${error.message}`);
      }
    }
    return hashes;
  }
  /**
   * Saves file hashes to disk.
   * 
   * @param {Map<string, string>} hashes - Map of file path to hash
   * @returns {Promise<void>}
   */
  async saveFileHashes(hashes) {
    await fs4.mkdir(this.cacheDirectory, { recursive: true });
    await fs4.writeFile(this.hashFile, JSON.stringify(Object.fromEntries(hashes)));
  }
  /**
   * Deletes the legacy JSON cache file after migration.
   * 
   * @returns {Promise<void>}
   */
  async deleteLegacyJsonCache() {
    await fs4.unlink(this.jsonFile).catch((err) => {
      if (err.code !== "ENOENT") {
        cacheLog.warn("Failed to delete legacy JSON cache (non-critical)", {
          file: this.jsonFile,
          error: err.message
        });
      }
    });
  }
};

// src/core/vector-store.js
var VectorStore = class {
  constructor(options = {}) {
    this.vectors = [];
    this.fileIndex = /* @__PURE__ */ new Map();
    this.needsCompaction = false;
    this.maxVectors = options.maxVectors || DEFAULT_MAX_VECTORS;
    this.evictionRatio = options.evictionRatio || DEFAULT_EVICTION_RATIO;
  }
  /**
   * Gets the number of vectors in the store.
   * @returns {number} Vector count
   */
  get size() {
    return this.vectors.length;
  }
  /**
   * Gets all vectors in the store.
   * @returns {object[]} Array of vector entries
   */
  getAll() {
    return this.vectors;
  }
  /**
   * Sets all vectors in the store (used during load).
   * Also rebuilds the file index.
   * 
   * @param {object[]} vectors - Array of vector entries
   */
  setAll(vectors) {
    this.vectors = vectors;
    this.rebuildIndex();
  }
  /**
   * Adds a chunk to the store and updates the file index.
   * Triggers eviction if at capacity.
   * 
   * @param {object} chunk - Chunk object with file, vector, and metadata
   */
  add(chunk) {
    if (this.vectors.length >= this.maxVectors) {
      this._evictOldest();
    }
    const idx = this.vectors.length;
    this.vectors.push(chunk);
    if (!this.fileIndex.has(chunk.file)) {
      this.fileIndex.set(chunk.file, /* @__PURE__ */ new Set());
    }
    this.fileIndex.get(chunk.file).add(idx);
  }
  /**
   * Evicts oldest vectors using FIFO strategy when at capacity.
   * Marks vectors as null to preserve index stability.
   * @private
   */
  _evictOldest() {
    const evictCount = Math.ceil(this.maxVectors * this.evictionRatio);
    let evicted = 0;
    for (let i = 0; i < this.vectors.length && evicted < evictCount; i++) {
      const chunk = this.vectors[i];
      if (chunk === null) continue;
      const indices = this.fileIndex.get(chunk.file);
      if (indices) {
        indices.delete(i);
        if (indices.size === 0) {
          this.fileIndex.delete(chunk.file);
        }
      }
      this.vectors[i] = null;
      evicted++;
    }
    this.needsCompaction = true;
    cacheLog.info(`VectorStore: evicted ${evicted} oldest vectors (capacity: ${this.maxVectors})`);
  }
  /**
   * Adds a chunk directly without triggering WAL writes.
   * Used during WAL replay.
   * 
   * @param {object} chunk - Chunk object with file, vector, and metadata
   */
  addDirect(chunk) {
    this.add(chunk);
  }
  /**
   * Removes all chunks for a file using O(1) index lookup.
   * Marks chunks as null and sets compaction flag.
   * 
   * @param {string} file - File path to remove
   * @returns {boolean} True if file was found and removed
   */
  removeFile(file) {
    const indices = this.fileIndex.get(file);
    if (!indices || indices.size === 0) return false;
    for (const idx of indices) {
      this.vectors[idx] = null;
    }
    this.fileIndex.delete(file);
    this.needsCompaction = true;
    return true;
  }
  /**
   * Removes all chunks for a file directly without setting compaction flag.
   * Used during WAL replay where immediate compaction is needed.
   * 
   * @param {string} file - File path to remove
   */
  removeFileDirect(file) {
    const indices = this.fileIndex.get(file);
    if (!indices || indices.size === 0) return;
    for (const idx of indices) {
      this.vectors[idx] = null;
    }
    this.fileIndex.delete(file);
    this.compact();
  }
  /**
   * Compacts the vector store by removing null entries.
   * Rebuilds the file index after compaction.
   */
  compact() {
    this.vectors = this.vectors.filter((chunk) => chunk !== null);
    this.rebuildIndex();
    this.needsCompaction = false;
  }
  /**
   * Performs deferred compaction if needed.
   * Called before save operations.
   */
  compactIfNeeded() {
    if (this.needsCompaction) {
      this.compact();
    }
  }
  /**
   * Rebuilds the file index from the current vectors array.
   * Called after loading or compaction.
   */
  rebuildIndex() {
    this.fileIndex.clear();
    for (let i = 0; i < this.vectors.length; i++) {
      const chunk = this.vectors[i];
      if (chunk === null) continue;
      if (!this.fileIndex.has(chunk.file)) {
        this.fileIndex.set(chunk.file, /* @__PURE__ */ new Set());
      }
      this.fileIndex.get(chunk.file).add(i);
    }
  }
  /**
   * Clears all vectors and the file index.
   */
  clear() {
    this.vectors = [];
    this.fileIndex.clear();
    this.needsCompaction = false;
  }
  /**
   * Returns statistics about the vector store.
   * 
   * Provides insights into memory usage and vector storage efficiency,
   * useful for monitoring and capacity planning.
   * 
   * @returns {{totalSlots: number, activeVectors: number, evictedSlots: number, maxVectors: number, utilizationPercent: number}} Stats object containing:
   *   - `totalSlots`: Total array length including evicted (null) entries
   *   - `activeVectors`: Count of non-null vectors currently stored
   *   - `evictedSlots`: Number of slots marked as evicted (null)
   *   - `maxVectors`: Maximum capacity before eviction triggers
   *   - `utilizationPercent`: Percentage of capacity in use (0-100)
   * 
   * @example
   * const store = new VectorStore({ maxVectors: 10000 });
   * const stats = store.getStats();
   * console.log(`Using ${stats.utilizationPercent}% of capacity`);
   * // { totalSlots: 5000, activeVectors: 4800, evictedSlots: 200, maxVectors: 10000, utilizationPercent: 48 }
   */
  getStats() {
    const activeCount = this.vectors.filter((v) => v !== null).length;
    return {
      totalSlots: this.vectors.length,
      activeVectors: activeCount,
      evictedSlots: this.vectors.length - activeCount,
      maxVectors: this.maxVectors,
      utilizationPercent: Math.round(activeCount / this.maxVectors * 100)
    };
  }
  /**
   * Checks if a file exists in the store.
   * 
   * @param {string} file - File path to check
   * @returns {boolean} True if file has chunks in the store
   */
  hasFile(file) {
    const indices = this.fileIndex.get(file);
    return indices !== void 0 && indices.size > 0;
  }
  /**
   * Gets all chunks for a specific file.
   * 
   * @param {string} file - File path
   * @returns {object[]} Array of chunks for the file
   */
  getFileChunks(file) {
    const indices = this.fileIndex.get(file);
    if (!indices || indices.size === 0) return [];
    return Array.from(indices).map((idx) => this.vectors[idx]).filter((chunk) => chunk !== null);
  }
};

// src/core/cache.js
var EmbeddingsCache = class {
  /**
   * Creates a new EmbeddingsCache instance.
   * @param {object} config - Configuration object
   */
  constructor(config3) {
    this.config = config3;
    this.fileHashes = /* @__PURE__ */ new Map();
    this.isSaving = false;
    this.isCompacting = false;
    this.saveDebounceTimer = null;
    this.pendingSave = false;
    this.vectorStore = new VectorStore();
    if (config3.enableCache && config3.cacheDirectory) {
      const walPath = path4.join(config3.cacheDirectory, "embeddings.wal");
      this.serializer = new CacheSerializer(config3.cacheDirectory, config3.searchDirectory);
      this.walManager = new WalManager(walPath, config3.cacheDirectory);
      this.walManager.onCompactionNeeded = () => this.compactLog();
    } else {
      this.serializer = null;
      this.walManager = null;
    }
  }
  /**
   * Loads the cache from disk.
   * Loads the snapshot and replays WAL entries on top.
   */
  async load() {
    if (!this.config.enableCache || !this.serializer) return;
    try {
      await fs5.mkdir(this.config.cacheDirectory, { recursive: true });
      const allowedExtensions = this.config.fileExtensions.map((ext) => `.${ext}`);
      const { vectors, usedFormat } = await this.serializer.loadVectorStore(allowedExtensions);
      const hashes = await this.serializer.loadFileHashes(allowedExtensions);
      this.fileHashes = hashes;
      if (vectors.length > 0) {
        this.vectorStore.setAll(vectors);
        cacheLog.info(`Loaded ${vectors.length} cached embeddings (${usedFormat})`);
        if (usedFormat === "json") {
          cacheLog.info("Migrating cache to MessagePack format...");
          await this.save();
          await this.serializer.deleteLegacyJsonCache();
        }
      }
      if (this.walManager) {
        await this.walManager.replay(this.vectorStore);
      }
    } catch (error) {
      cacheLog.warn("Failed to load cache:", error.message);
    }
  }
  /**
   * Saves the cache to disk.
   * Creates a new snapshot and clears the WAL.
   */
  async save() {
    if (!this.config.enableCache || !this.serializer) return;
    if (this.isSaving) {
      cacheLog.debug("Save already in progress, skipping");
      return;
    }
    this.isSaving = true;
    try {
      this.vectorStore.compactIfNeeded();
      await Promise.all([
        this.serializer.saveVectorStore(this.vectorStore.getAll()),
        this.serializer.saveFileHashes(this.fileHashes)
      ]);
      if (this.walManager) {
        await this.walManager.clear();
      }
    } catch (error) {
      cacheLog.error("Failed to save cache:", error.message);
    } finally {
      this.isSaving = false;
    }
  }
  /**
   * Debounced save - batches rapid updates to reduce disk I/O.
   * @param {number} delayMs - Debounce delay in milliseconds (default: 5000)
   */
  saveDebounced(delayMs = 5e3) {
    if (!this.config.enableCache) return;
    this.pendingSave = true;
    if (this.saveDebounceTimer) {
      clearTimeout(this.saveDebounceTimer);
    }
    this.saveDebounceTimer = setTimeout(() => {
      if (this.pendingSave && !this.isSaving) {
        this.pendingSave = false;
        this.save().catch((err) => cacheLog.error("Debounced save failed:", err.message));
      }
    }, delayMs);
  }
  /**
   * Force save if there's a pending debounced save.
   */
  async flushPendingSave() {
    if (this.saveDebounceTimer) {
      clearTimeout(this.saveDebounceTimer);
      this.saveDebounceTimer = null;
    }
    if (this.pendingSave && !this.isSaving) {
      this.pendingSave = false;
      await this.save();
    }
  }
  /**
   * Gets the vector store array (for backward compatibility).
   * @returns {object[]} Array of vector entries
   */
  getVectorStore() {
    return this.vectorStore.getAll();
  }
  /**
   * Sets the vector store array (for backward compatibility).
   * @param {object[]} store - Array of vector entries
   */
  setVectorStore(store) {
    this.vectorStore.setAll(store);
  }
  /**
   * Gets the hash for a file.
   * @param {string} file - File path
   * @returns {string|undefined} File hash or undefined
   */
  getFileHash(file) {
    return this.fileHashes.get(file);
  }
  /**
   * Sets the hash for a file.
   * @param {string} file - File path
   * @param {string} hash - File hash
   */
  setFileHash(file, hash) {
    this.fileHashes.set(file, hash);
  }
  /**
   * Deletes the hash for a file.
   * @param {string} file - File path
   */
  deleteFileHash(file) {
    this.fileHashes.delete(file);
  }
  /**
   * Removes all chunks for a file from the store.
   * @param {string} file - File path to remove
   */
  removeFileFromStore(file) {
    const removed = this.vectorStore.removeFile(file);
    if (removed && this.walManager) {
      this.walManager.append(WAL_ENTRY_TYPES.DELETE_FILE, file, null);
    }
  }
  /**
   * Adds a chunk to the store.
   * @param {object} chunk - Chunk object with file, vector, and metadata
   */
  addToStore(chunk) {
    this.vectorStore.add(chunk);
    if (this.walManager) {
      this.walManager.append(WAL_ENTRY_TYPES.ADD_EMBEDDING, chunk.file, chunk);
    }
  }
  /**
   * Clears the entire cache.
   */
  async clear() {
    if (!this.config.enableCache) return;
    try {
      await fs5.rm(this.config.cacheDirectory, { recursive: true, force: true });
      this.vectorStore.clear();
      this.fileHashes = /* @__PURE__ */ new Map();
      if (this.walManager) {
        this.walManager.reset();
      }
      cacheLog.info(`Cache cleared successfully: ${this.config.cacheDirectory}`);
    } catch (error) {
      cacheLog.error("Failed to clear cache:", error.message);
      throw error;
    }
  }
  // ==================== WAL Delegate Methods ====================
  /**
   * Force flush all pending WAL entries.
   * Called during graceful shutdown.
   */
  async flushWAL() {
    if (!this.config.enableCache || !this.walManager) return;
    await this.walManager.flush();
  }
  /**
   * Compacts the WAL by creating a new snapshot.
   * Triggered when WAL exceeds size/entry thresholds.
   */
  async compactLog() {
    if (!this.config.enableCache || this.isSaving || this.isCompacting) return;
    this.isCompacting = true;
    try {
      if (this.walManager) {
        cacheLog.info(`Compacting WAL (${this.walManager.walEntryCount} entries, ${(this.walManager.walSizeBytes / 1024).toFixed(1)}KB)`);
      }
      if (this.walManager) {
        await this.walManager.flush();
      }
      await this.save();
      cacheLog.info("WAL compaction complete");
    } finally {
      this.isCompacting = false;
    }
  }
};

// src/embedding/detector.js
async function isDmlAvailable() {
  try {
    if (process.platform !== "win32") {
      return false;
    }
    await import("@huggingface/transformers");
    return true;
  } catch {
    return false;
  }
}
async function detectBestDevice() {
  if (await isDmlAvailable()) {
    gpuLog.info("DirectML detected - using Windows GPU acceleration");
    return DeviceType.GPU;
  }
  gpuLog.info("Using CPU");
  return DeviceType.CPU;
}
function validateDevice(device) {
  const validDevices = [DeviceType.AUTO, DeviceType.GPU, DeviceType.CPU];
  const normalized = String(device).toLowerCase().trim();
  if (normalized === "webgpu" || normalized === "cuda") {
    gpuLog.warn(`"${normalized}" not supported in Node.js, using "dml" for Windows GPU`);
    return DeviceType.GPU;
  }
  if (validDevices.includes(normalized)) {
    return normalized;
  }
  gpuLog.warn(`Invalid device "${device}", falling back to "auto"`);
  return DeviceType.AUTO;
}
async function resolveDevice(configuredDevice) {
  const device = validateDevice(configuredDevice);
  if (device === DeviceType.AUTO) {
    return await detectBestDevice();
  }
  return device;
}
function isWorkerCompatible(device) {
  return device === DeviceType.CPU;
}

// src/utils/async-queue.js
var AsyncBatchQueue = class {
  /**
   * @param {number} concurrency - Max operations in-flight simultaneously
   */
  constructor(concurrency = 2) {
    this.concurrency = Math.max(1, concurrency);
    this.queue = [];
    this.running = 0;
    this.results = /* @__PURE__ */ new Map();
    this.highestIndex = -1;
    this.allEnqueued = false;
    this._flushResolver = null;
  }
  /**
   * Enqueue an operation for execution
   * Starts immediately if under concurrency limit
   * 
   * @param {Function} operation - Async function to execute
   * @param {number} index - Index for result ordering
   * @returns {Promise} Resolves when this operation completes
   */
  enqueue(operation, index) {
    this.highestIndex = Math.max(this.highestIndex, index);
    return new Promise((resolve, reject) => {
      this.queue.push({ operation, index, resolve, reject });
      this._tryRunNext();
    });
  }
  /**
   * Try to start the next queued operation if under concurrency limit
   * @private
   */
  _tryRunNext() {
    while (this.running < this.concurrency && this.queue.length > 0) {
      const item = this.queue.shift();
      if (!item) break;
      this.running++;
      gpuLog.debug(`Starting batch ${item.index + 1} (${this.running} in-flight)`);
      this._executeOperation(item);
    }
  }
  /**
   * Execute a single operation and handle completion
   * @private
   * @param {QueuedOperation} item
   */
  async _executeOperation(item) {
    const { operation, index, resolve, reject } = item;
    try {
      const result = await operation();
      this.results.set(index, { result });
      gpuLog.debug(`Completed batch ${index + 1}`);
      resolve(result);
    } catch (error) {
      this.results.set(index, { error });
      gpuLog.debug(`Batch ${index + 1} failed: ${error.message}`);
      resolve(void 0);
    } finally {
      this.running--;
      this._tryRunNext();
      if (this.allEnqueued && this.running === 0 && this.queue.length === 0) {
        this._notifyFlushComplete();
      }
    }
  }
  /**
   * Notify that all queued operations have completed
   * @private
   */
  _notifyFlushComplete() {
    if (this._flushResolver) {
      const resolver = this._flushResolver;
      this._flushResolver = null;
      resolver();
    }
  }
  /**
   * Collect results in order after all operations complete
   * @private
   */
  _collectResults() {
    const orderedResults = [];
    const errors = /* @__PURE__ */ new Map();
    for (let i = 0; i <= this.highestIndex; i++) {
      const entry = this.results.get(i);
      if (!entry) {
        errors.set(i, new Error(`Missing result for batch ${i}`));
        orderedResults.push(null);
      } else if (entry.error) {
        errors.set(i, entry.error);
        orderedResults.push(null);
      } else {
        orderedResults.push(entry.result);
      }
    }
    return { results: orderedResults, errors };
  }
  /**
   * Mark that all operations have been enqueued and wait for completion
   * Returns results in original index order
   * 
   * FIX P1.1: Uses promise-based completion instead of spin-wait polling
   * 
   * @returns {Promise<{results: any[], errors: Map<number, Error>}>}
   */
  async flush() {
    this.allEnqueued = true;
    if (this.running === 0 && this.queue.length === 0) {
      return this._collectResults();
    }
    await new Promise((resolve) => {
      this._flushResolver = resolve;
    });
    return this._collectResults();
  }
  /**
   * Enqueue all operations and flush in one call
   * Convenience method for simpler usage pattern
   * 
   * @param {Function[]} operations - Array of async operations
   * @returns {Promise<{results: any[], errors: Map<number, Error>}>}
   */
  async processAll(operations) {
    const enqueuePromises = operations.map(
      (op, index) => this.enqueue(op, index)
    );
    return this.flush();
  }
};

// src/embedding/tokenization-stage.js
var TokenizationStage = class {
  /**
   * @param {object} tokenizer - HuggingFace tokenizer instance
   * @param {object} options - Configuration options
   * @param {number} [options.maxLength=512] - Maximum sequence length
   * @param {boolean} [options.verbose=false] - Enable verbose logging
   */
  constructor(tokenizer, options = {}) {
    if (!tokenizer) {
      throw new Error("TokenizationStage requires a tokenizer instance");
    }
    this.tokenizer = tokenizer;
    this.maxLength = options.maxLength || 512;
    this.verbose = options.verbose || false;
    this.stats = {
      tokensProcessed: 0,
      batchesProcessed: 0,
      totalTimeMs: 0
    };
  }
  /**
   * Tokenize a batch of texts asynchronously
   * 
   * @param {string[]} texts - Array of texts to tokenize
   * @returns {Promise<{input_ids: object, attention_mask: object}>} Tokenized tensors
   */
  async tokenize(texts) {
    if (!texts || texts.length === 0) {
      throw new Error("TokenizationStage.tokenize requires non-empty texts array");
    }
    const startTime = performance.now();
    try {
      const result = await this.tokenizer(texts, {
        padding: true,
        truncation: true,
        max_length: this.maxLength,
        return_tensors: "ort"
        // Direct ONNX runtime tensors for GPU
      });
      const elapsed = performance.now() - startTime;
      this.stats.tokensProcessed += texts.length;
      this.stats.batchesProcessed++;
      this.stats.totalTimeMs += elapsed;
      if (this.verbose) {
        gpuLog.debug(`[TokenizationStage] Tokenized ${texts.length} texts in ${elapsed.toFixed(1)}ms`);
      }
      return result;
    } catch (error) {
      gpuLog.error(`[TokenizationStage] Tokenization failed: ${error.message}`);
      throw error;
    }
  }
  /**
   * Get tokenization statistics
   * @returns {object} Statistics object
   */
  getStats() {
    return {
      ...this.stats,
      avgTimePerBatch: this.stats.batchesProcessed > 0 ? this.stats.totalTimeMs / this.stats.batchesProcessed : 0
    };
  }
  /**
   * Reset statistics
   */
  resetStats() {
    this.stats = {
      tokensProcessed: 0,
      batchesProcessed: 0,
      totalTimeMs: 0
    };
  }
};

// src/embedding/inference-stage.js
var InferenceStage = class {
  /**
   * @param {object} model - HuggingFace model instance
   * @param {object} options - Configuration options
   * @param {string} [options.pooling='mean'] - Pooling strategy
   * @param {boolean} [options.normalize=true] - Apply L2 normalization
   * @param {number} [options.embeddingDimension] - Target dimension for Matryoshka truncation
   * @param {boolean} [options.verbose=false] - Enable verbose logging
   */
  constructor(model, options = {}) {
    if (!model) {
      throw new Error("InferenceStage requires a model instance");
    }
    this.model = model;
    this.pooling = options.pooling || "mean";
    this.normalize = options.normalize !== false;
    this.embeddingDimension = options.embeddingDimension || null;
    this.verbose = options.verbose || false;
    this.stats = {
      inferencesRun: 0,
      totalTimeMs: 0,
      embeddingsGenerated: 0
    };
  }
  /**
   * Run inference with pre-tokenized input
   * 
   * @param {object} tokenized - Pre-tokenized tensors {input_ids, attention_mask}
   * @returns {Promise<{vector: Float32Array, norm: number}[]>} Array of embeddings
   */
  async infer(tokenized) {
    if (!tokenized || !tokenized.input_ids) {
      throw new Error("InferenceStage.infer requires tokenized input with input_ids");
    }
    const startTime = performance.now();
    try {
      const output = await this.model(tokenized);
      const embeddings = this._pool(output, tokenized.attention_mask);
      const elapsed = performance.now() - startTime;
      this.stats.inferencesRun++;
      this.stats.totalTimeMs += elapsed;
      this.stats.embeddingsGenerated += embeddings.length;
      if (this.verbose) {
        gpuLog.debug(`[InferenceStage] Generated ${embeddings.length} embeddings in ${elapsed.toFixed(1)}ms`);
      }
      return embeddings;
    } catch (error) {
      gpuLog.error(`[InferenceStage] Inference failed: ${error.message}`);
      throw error;
    }
  }
  /**
   * Apply pooling strategy to model output
   * 
   * @param {object} output - Model output with last_hidden_state
   * @param {object} attentionMask - Attention mask tensor
   * @returns {{vector: Float32Array, norm: number}[]} Pooled embeddings
   * @private
   */
  _pool(output, attentionMask) {
    const lastHiddenState = output.last_hidden_state || output;
    const data = lastHiddenState.data;
    const dims = lastHiddenState.dims;
    const batchSize = dims[0];
    const seqLength = dims[1];
    const hiddenSize = dims[2];
    const targetDim = this.embeddingDimension && this.embeddingDimension < hiddenSize ? this.embeddingDimension : hiddenSize;
    const results = [];
    const maskData = attentionMask?.data || null;
    for (let b = 0; b < batchSize; b++) {
      if (this.pooling === "mean") {
        const vector = this._meanPool(data, maskData, b, seqLength, hiddenSize, targetDim);
        const norm = this._normalizeVector(vector);
        results.push({ vector, norm });
      } else if (this.pooling === "cls") {
        const vector = this._clsPool(data, b, seqLength, hiddenSize, targetDim);
        const norm = this._normalizeVector(vector);
        results.push({ vector, norm });
      } else {
        throw new Error(`Unknown pooling strategy: ${this.pooling}`);
      }
    }
    return results;
  }
  /**
   * Mean pooling with attention mask
   * 
   * @param {Float32Array} data - Hidden state data
   * @param {Float32Array|null} maskData - Attention mask data
   * @param {number} batchIdx - Batch index
   * @param {number} seqLength - Sequence length
   * @param {number} hiddenSize - Hidden dimension size
   * @param {number} targetDim - Target output dimension
   * @returns {Float32Array} Mean-pooled vector
   * @private
   */
  _meanPool(data, maskData, batchIdx, seqLength, hiddenSize, targetDim) {
    const vector = new Float32Array(targetDim);
    let tokenCount = 0;
    for (let s = 0; s < seqLength; s++) {
      const maskIdx = batchIdx * seqLength + s;
      const isRealToken = maskData ? maskData[maskIdx] > 0 : true;
      if (isRealToken) {
        tokenCount++;
        const tokenStart = (batchIdx * seqLength + s) * hiddenSize;
        for (let h = 0; h < targetDim; h++) {
          vector[h] += data[tokenStart + h];
        }
      }
    }
    if (tokenCount > 0) {
      for (let h = 0; h < targetDim; h++) {
        vector[h] /= tokenCount;
      }
    }
    return vector;
  }
  /**
   * CLS token pooling (first token)
   * 
   * @param {Float32Array} data - Hidden state data
   * @param {number} batchIdx - Batch index
   * @param {number} seqLength - Sequence length
   * @param {number} hiddenSize - Hidden dimension size
   * @param {number} targetDim - Target output dimension
   * @returns {Float32Array} CLS token vector
   * @private
   */
  _clsPool(data, batchIdx, seqLength, hiddenSize, targetDim) {
    const vector = new Float32Array(targetDim);
    const clsStart = batchIdx * seqLength * hiddenSize;
    for (let h = 0; h < targetDim; h++) {
      vector[h] = data[clsStart + h];
    }
    return vector;
  }
  /**
   * L2 normalize vector in-place
   * 
   * @param {Float32Array} vector - Vector to normalize
   * @returns {number} The L2 norm before normalization
   * @private
   */
  _normalizeVector(vector) {
    const norm = computeVectorNorm(vector);
    if (this.normalize && norm > 0) {
      for (let i = 0; i < vector.length; i++) {
        vector[i] /= norm;
      }
    }
    return norm;
  }
  /**
   * Get inference statistics
   * @returns {object} Statistics object
   */
  getStats() {
    return {
      ...this.stats,
      avgTimePerInference: this.stats.inferencesRun > 0 ? this.stats.totalTimeMs / this.stats.inferencesRun : 0
    };
  }
  /**
   * Reset statistics
   */
  resetStats() {
    this.stats = {
      inferencesRun: 0,
      totalTimeMs: 0,
      embeddingsGenerated: 0
    };
  }
};

// src/embedding/pipeline-coordinator.js
var PipelineCoordinator = class {
  /**
   * @param {object} tokenizer - HuggingFace tokenizer instance
   * @param {object} model - HuggingFace model instance  
   * @param {object} options - Configuration options
   * @param {number} [options.prefetchDepth=2] - Number of batches to pre-tokenize
   * @param {string} [options.pooling='mean'] - Pooling strategy for embeddings
   * @param {number} [options.maxLength=512] - Maximum sequence length
   * @param {number} [options.embeddingDimension] - Target dimension for Matryoshka truncation
   * @param {boolean} [options.verbose=false] - Enable verbose logging
   */
  constructor(tokenizer, model, options = {}) {
    if (!tokenizer) {
      throw new Error("PipelineCoordinator requires a tokenizer instance");
    }
    if (!model) {
      throw new Error("PipelineCoordinator requires a model instance");
    }
    this.prefetchDepth = options.prefetchDepth || 2;
    this.verbose = options.verbose || false;
    this.tokenStage = new TokenizationStage(tokenizer, {
      maxLength: options.maxLength || 512,
      verbose: options.verbose
    });
    this.inferStage = new InferenceStage(model, {
      pooling: options.pooling || "mean",
      normalize: true,
      embeddingDimension: options.embeddingDimension,
      verbose: options.verbose
    });
    this.tokenQueue = [];
    this.stats = {
      batchesProcessed: 0,
      totalTimeMs: 0,
      overlapTimeMs: 0,
      // Time saved by overlapping
      pipelineEfficiency: 0
      // Ratio of overlap time to total time
    };
  }
  /**
   * Process multiple batches with pipeline overlap
   * 
   * @param {string[][]} batches - Array of text batches
   * @returns {Promise<{vector: Float32Array, norm: number}[][]>} Embeddings per batch
   */
  async processBatches(batches) {
    if (!batches || batches.length === 0) {
      return [];
    }
    const startTime = performance.now();
    const results = [];
    this.tokenQueue = new Array(batches.length);
    const prefetchCount = Math.min(this.prefetchDepth, batches.length);
    for (let i = 0; i < prefetchCount; i++) {
      this._prefetchTokenize(batches[i], i);
    }
    if (this.verbose) {
      gpuLog.debug(`[PipelineCoordinator] Processing ${batches.length} batches (prefetchDepth: ${this.prefetchDepth})`);
    }
    for (let i = 0; i < batches.length; i++) {
      const nextBatchIdx = i + this.prefetchDepth;
      if (nextBatchIdx < batches.length) {
        this._prefetchTokenize(batches[nextBatchIdx], nextBatchIdx);
      }
      const tokenized = await this.tokenQueue[i];
      const embeddings = await this.inferStage.infer(tokenized);
      results.push(embeddings);
      if (this.verbose && (i + 1) % 10 === 0) {
        gpuLog.debug(`[PipelineCoordinator] Processed ${i + 1}/${batches.length} batches`);
      }
    }
    const elapsed = performance.now() - startTime;
    this.stats.batchesProcessed += batches.length;
    this.stats.totalTimeMs += elapsed;
    const tokenStats = this.tokenStage.getStats();
    const inferStats = this.inferStage.getStats();
    if (tokenStats.totalTimeMs > 0 && inferStats.totalTimeMs > 0) {
      const serialTime = tokenStats.totalTimeMs + inferStats.totalTimeMs;
      this.stats.overlapTimeMs += Math.max(0, serialTime - elapsed);
      this.stats.pipelineEfficiency = this.stats.overlapTimeMs / this.stats.totalTimeMs;
    }
    return results;
  }
  /**
   * Start tokenization for a batch asynchronously (non-blocking)
   * 
   * @param {string[]} batch - Text batch to tokenize
   * @param {number} index - Batch index
   * @private
   */
  _prefetchTokenize(batch, index) {
    this.tokenQueue[index] = this.tokenStage.tokenize(batch);
  }
  /**
   * Get combined pipeline statistics
   * @returns {object} Statistics from all stages
   */
  getStats() {
    return {
      pipeline: { ...this.stats },
      tokenization: this.tokenStage.getStats(),
      inference: this.inferStage.getStats()
    };
  }
  /**
   * Reset all statistics
   */
  resetStats() {
    this.stats = {
      batchesProcessed: 0,
      totalTimeMs: 0,
      overlapTimeMs: 0,
      pipelineEfficiency: 0
    };
    this.tokenStage.resetStats();
    this.inferStage.resetStats();
  }
  /**
   * Get the underlying tokenization stage
   * @returns {TokenizationStage}
   */
  getTokenizationStage() {
    return this.tokenStage;
  }
  /**
   * Get the underlying inference stage
   * @returns {InferenceStage}
   */
  getInferenceStage() {
    return this.inferStage;
  }
};

// src/embedding/gpu-processor.js
import path5 from "path";
import fs6 from "fs/promises";
var CHARS_PER_TOKEN = 4;
var TOKEN_ESTIMATE_BUFFER = 1.1;
var CircuitBreaker = class {
  constructor(options = {}) {
    this.failureThreshold = options.threshold || 3;
    this.resetTimeout = options.resetTimeout || 6e4;
    this.halfOpenMaxAttempts = options.halfOpenAttempts || 1;
    this.failures = 0;
    this.successes = 0;
    this.state = "CLOSED";
    this.lastFailureTime = null;
    this.halfOpenAttempts = 0;
  }
  async execute(operation, fallback) {
    if (this.state === "OPEN") {
      if (Date.now() - this.lastFailureTime > this.resetTimeout) {
        this.state = "HALF_OPEN";
        this.halfOpenAttempts = 0;
        gpuLog.info("Circuit breaker: HALF_OPEN (attempting recovery)");
      } else {
        return fallback();
      }
    }
    try {
      const result = await operation();
      this._recordSuccess();
      return result;
    } catch (err) {
      this._recordFailure(err);
      return fallback();
    }
  }
  _recordSuccess() {
    if (this.state === "HALF_OPEN") {
      this.successes++;
      if (this.successes >= this.halfOpenMaxAttempts) {
        this.state = "CLOSED";
        this.failures = 0;
        this.successes = 0;
        gpuLog.info("Circuit breaker: CLOSED (recovered)");
      }
    } else {
      this.failures = Math.max(0, this.failures - 1);
    }
  }
  _recordFailure(err) {
    this.failures++;
    this.lastFailureTime = Date.now();
    if (this.state === "HALF_OPEN") {
      this.state = "OPEN";
      gpuLog.warn("Circuit breaker: OPEN (recovery failed)");
    } else if (this.failures >= this.failureThreshold) {
      this.state = "OPEN";
      gpuLog.warn(`Circuit breaker: OPEN after ${this.failures} failures - ${err.message}`);
    }
  }
  getState() {
    return {
      state: this.state,
      failures: this.failures,
      lastFailureTime: this.lastFailureTime
    };
  }
  reset() {
    this.state = "CLOSED";
    this.failures = 0;
    this.successes = 0;
    this.lastFailureTime = null;
  }
};
function estimateTokenCount(text) {
  if (!text) return 0;
  return Math.ceil(text.length / CHARS_PER_TOKEN * TOKEN_ESTIMATE_BUFFER);
}
var GpuEmbeddingProcessor = class extends EmbeddingProcessor {
  constructor(config3) {
    super(config3);
    this.device = null;
    this.deviceId = null;
    this.dtype = null;
    this.batchSize = null;
    this.batchConcurrency = null;
    this.usePipeline = null;
    this.pipelinePrefetchDepth = null;
    this.pipeline = null;
    this.tokenizer = null;
    this.model = null;
    this.device = config3.device || DeviceType.GPU;
    this.deviceId = config3.gpuId ?? 0;
    this.dtype = config3.dtype || (this.device === DeviceType.GPU ? "fp16" : "fp32");
    this.batchSize = config3.embeddingBatchSize || 32;
    this.batchConcurrency = config3.batchConcurrency || 3;
    this.usePipeline = config3.usePipeline !== false;
    this.pipelinePrefetchDepth = config3.pipelinePrefetchDepth || 3;
    this.maxTokensPerBatch = config3.maxTokensPerBatch || 4096;
    this.maxChunksPerBatch = config3.maxChunksPerBatch || 64;
    this._cacheDirectoryPromise = null;
    this.circuitBreaker = new CircuitBreaker({
      threshold: config3.gpuFailureThreshold || 3,
      resetTimeout: config3.gpuResetTimeout || 6e4
    });
    this.cpuFallback = null;
    this._cpuFallbackInitPromise = null;
    this._cpuPrewarmPromise = null;
  }
  // ============ Initialization Override ============
  /**
   * Initialize the GPU processor with CPU pre-warming and pipeline setup
   * Starts CPU module loading in background to reduce fallback latency
   * @returns {Promise<void>}
   */
  async initialize() {
    this._cpuPrewarmPromise = this._prewarmCpuFallback();
    await super.initialize();
    if (this.usePipeline) {
      await this._initializePipeline();
    }
  }
  /**
   * Initialize pipeline coordinator for decoupled tokenization/inference
   * Extracts tokenizer and model from the embedder for separate stage control
   * @private
   * @returns {Promise<void>}
   */
  async _initializePipeline() {
    try {
      if (!this.embedder.tokenizer || !this.embedder.model) {
        gpuLog.warn("Pipeline mode: tokenizer or model not accessible, falling back to serial mode");
        this.usePipeline = false;
        return;
      }
      this.tokenizer = this.embedder.tokenizer;
      this.model = this.embedder.model;
      this.pipeline = new PipelineCoordinator(this.tokenizer, this.model, {
        prefetchDepth: this.pipelinePrefetchDepth,
        pooling: "mean",
        maxLength: 512,
        embeddingDimension: this.config.embeddingDimension,
        verbose: this.config.verbose
      });
      gpuLog.info(`[GPU] Pipeline mode enabled (prefetchDepth: ${this.pipelinePrefetchDepth})`);
    } catch (error) {
      gpuLog.warn(`Pipeline initialization failed, using serial mode: ${error.message}`);
      this.usePipeline = false;
      this.pipeline = null;
    }
  }
  /**
   * Pre-warm CPU fallback module in background
   * Imports the CPU processor module to warm module cache and WASM compile
   * Best-effort only - errors are silently ignored
   * @private
   * @returns {Promise<void>}
   */
  async _prewarmCpuFallback() {
    try {
      await import("./cpu-processor-C4O3H3DB.js");
      gpuLog.debug("CPU fallback module pre-warmed");
    } catch (error) {
      gpuLog.warn("CPU fallback pre-warm failed (non-critical)", { error: error.message });
    }
  }
  /**
   * Sanitize model name for filesystem safety.
   * Removes or replaces characters that are invalid in filenames on Windows/Unix.
   * @param {string} modelName - Raw model name (e.g., "Xenova/all-MiniLM-L6-v2")
   * @returns {string} Filesystem-safe model name (e.g., "all-MiniLM-L6-v2")
   */
  _sanitizeModelName(modelName) {
    if (!modelName) return "unknown";
    const baseName = modelName.split("/").pop() || modelName;
    return baseName.replace(/[\\/:*?"<>|]/g, "-");
  }
  /**
   * Fix #4: Lazily ensure cache directory exists asynchronously.
   * Returns the optimized model file path or null if directory creation fails.
   * This replaces the sync fs.mkdirSync that blocked the event loop.
   * @returns {Promise<string|null>}
   */
  async _ensureCacheDirectory() {
    if (!this.config.cacheDirectory) return null;
    if (!this._cacheDirectoryPromise) {
      this._cacheDirectoryPromise = (async () => {
        try {
          await fs6.mkdir(this.config.cacheDirectory, { recursive: true });
          const sanitizedModel = this._sanitizeModelName(this.config.embeddingModel);
          return path5.join(
            this.config.cacheDirectory,
            `model_optimized_${sanitizedModel}_${this.device}_${this.dtype}.onnx`
          );
        } catch (err) {
          gpuLog.warn("Cache directory creation failed (non-critical)", {
            directory: this.config.cacheDirectory,
            error: err.message
          });
          return null;
        }
      })();
    }
    return this._cacheDirectoryPromise;
  }
  // ============ Protected Hooks ============
  /**
   * Configure environment for GPU.
   * Note: ORT_LOGGING_LEVEL is set in server.js entry point.
   */
  configureEnvironment() {
  }
  /**
   * GPU pipeline options: device, device_id, dtype, session_options
   * 
   * Note: optimizedModelFilePath tells ONNX Runtime to save the optimized graph
   * after graph optimization passes (fusion, constant folding, etc.).
   * This saves ~200-500ms on subsequent loads by avoiding re-optimization.
   * 
   * Limitation: ONNX Runtime saves the optimized model but doesn't auto-load it.
   * Transformers.js loads from HuggingFace cache, so the optimized model is
   * primarily useful for debugging or manual loading scenarios.
   * 
   * Fix #4: Made async to avoid blocking event loop with sync fs operations.
   * The optimizedModelFilePath is set asynchronously via _ensureCacheDirectory().
   */
  async getPipelineOptions() {
    const sessionOptions = {
      graphOptimizationLevel: "all",
      // Enable parallel execution for better GPU utilization unless explicitly disabled
      // ONNX_SEQUENTIAL=1 forces sequential mode for debugging or memory-constrained systems
      executionMode: process.env.ONNX_SEQUENTIAL ? "sequential" : "parallel",
      enableMemPattern: false
    };
    const optimizedModelPath = await this._ensureCacheDirectory();
    if (optimizedModelPath) {
      sessionOptions.optimizedModelFilePath = optimizedModelPath;
    }
    return {
      device: this.device,
      device_id: this.deviceId,
      dtype: this.dtype,
      session_options: sessionOptions
    };
  }
  /**
   * GPU warmup: multiple batched warmups for JIT compilation and thermal equilibrium
   */
  async performWarmup() {
    const warmupTexts = [
      // Short code
      "function example() { return 1; }",
      // Medium class
      "export class Example extends Base {\n  constructor(config) {\n    super(config);\n    this.value = 0;\n  }\n}",
      // Long handler (realistic)
      "const handler = async (req, res) => {\n  const data = await fetch(req.url);\n  const json = await data.json();\n  res.status(200).json(json);\n};"
    ];
    for (const size of [1, 4, 16, 32]) {
      const batch = [];
      for (let i = 0; i < size; i++) {
        batch.push(warmupTexts[i % warmupTexts.length]);
      }
      for (let round = 0; round < 3; round++) {
        await this.embedBatch(batch);
      }
    }
  }
  // ============ GPU-Specific Implementations ============
  /**
   * True batched inference - GPU processes all texts in parallel
   */
  async embedBatch(texts) {
    if (!this.initialized) throw new Error("Processor not initialized");
    if (texts.length === 0) return [];
    if (texts.length === 1) return [await this.embedSingle(texts[0])];
    const output = await this.embedder(texts, { pooling: "mean", normalize: true });
    const embedDim = output.dims[1];
    const targetDim = this.config.embeddingDimension;
    const results = [];
    const useTruncation = targetDim && targetDim < embedDim;
    const copyDim = useTruncation ? targetDim : embedDim;
    for (let i = 0; i < texts.length; i++) {
      const srcStart = i * embedDim;
      const vector = new Float32Array(copyDim);
      vector.set(output.data.subarray(srcStart, srcStart + copyDim));
      const norm = this.computeNorm(vector);
      results.push({ vector, norm });
    }
    return results;
  }
  /**
   * Process chunks in batches with optimal strategy
   * Uses pipeline mode (ADR-002) for improved GPU utilization when enabled
   * 
   * Chunks are sorted by estimated token length before batching to minimize
   * padding waste. Similar-length texts are grouped together, reducing the
   * amount of padding needed in each batch (87% → ~20% padding reduction).
   * 
   * Token-based batching: Instead of fixed chunk count per batch, we target
   * a token budget (default 4096 tokens) for uniform GPU load across batches.
   * This reduces batch timing variance significantly.
   * 
   * Original order is restored after processing.
   * 
   * @param {Array<{text: string, [key: string]: any}>} chunks - Chunks to process
   * @returns {Promise<Array>} Embeddings in original chunk order
   */
  async processChunks(chunks) {
    if (!this.initialized) throw new Error("Processor not initialized");
    if (chunks.length === 0) return [];
    if (chunks.length === 1) {
      if (this.usePipeline && this.pipeline) {
        return this._processWithPipelineBatches([[chunks[0]]]);
      }
      return this._processWithAsyncQueueBatches([[chunks[0]]]);
    }
    const indexedChunks = chunks.map((chunk, idx) => ({
      chunk,
      originalIndex: idx,
      estimatedTokens: estimateTokenCount(chunk.text || chunk.content || "")
    }));
    indexedChunks.sort((a, b) => a.estimatedTokens - b.estimatedTokens);
    const sortedChunks = indexedChunks.map((ic) => ic.chunk);
    const batches = this._createTokenBasedBatches(sortedChunks, indexedChunks);
    let embeddings;
    if (this.usePipeline && this.pipeline) {
      embeddings = await this._processWithPipelineBatches(batches);
    } else {
      embeddings = await this._processWithAsyncQueueBatches(batches);
    }
    return this._restoreOriginalOrder(embeddings.flat(), indexedChunks);
  }
  /**
   * Create batches based on token count, not chunk count.
   * This produces uniform GPU load per batch, reducing timing variance.
   * 
   * @param {Array} sortedChunks - Chunks already sorted by token length
   * @param {Array<{estimatedTokens: number}>} indexedChunks - Index mapping with token estimates
   * @returns {Array<Array>} Batches of chunks
   * @private
   */
  _createTokenBasedBatches(sortedChunks, indexedChunks) {
    const batches = [];
    let currentBatch = [];
    let currentTokens = 0;
    for (let i = 0; i < sortedChunks.length; i++) {
      const chunk = sortedChunks[i];
      const tokens = indexedChunks[i].estimatedTokens;
      const wouldExceedTokens = currentTokens + tokens > this.maxTokensPerBatch;
      const wouldExceedChunks = currentBatch.length >= this.maxChunksPerBatch;
      if (currentBatch.length > 0 && (wouldExceedTokens || wouldExceedChunks)) {
        batches.push(currentBatch);
        currentBatch = [];
        currentTokens = 0;
      }
      currentBatch.push(chunk);
      currentTokens += tokens;
    }
    if (currentBatch.length > 0) {
      batches.push(currentBatch);
    }
    gpuLog.debug(`[TokenBatch] Created ${batches.length} batches from ${sortedChunks.length} chunks (maxTokens: ${this.maxTokensPerBatch}, maxChunks: ${this.maxChunksPerBatch})`);
    return batches;
  }
  /**
   * Restore embeddings to original chunk order after sorted processing.
   * @private
   * @param {Array} embeddings - Embeddings in sorted order
   * @param {Array<{originalIndex: number}>} indexedChunks - Index mapping
   * @returns {Array} Embeddings in original chunk order
   */
  _restoreOriginalOrder(embeddings, indexedChunks) {
    const result = new Array(embeddings.length);
    for (let i = 0; i < indexedChunks.length; i++) {
      result[indexedChunks[i].originalIndex] = embeddings[i];
    }
    return result;
  }
  /**
   * Process pre-formed batches using pipeline-decoupled tokenization/inference (ADR-002)
   * Overlaps CPU tokenization with GPU inference for 70-85% GPU utilization
   * @param {Array<Array>} batches - Pre-formed batches of chunks
   * @returns {Promise<Array<Array>>} Array of batch results
   * @private
   */
  async _processWithPipelineBatches(batches) {
    const totalChunks = batches.reduce((sum, b) => sum + b.length, 0);
    gpuLog.debug(`[Pipeline] Processing ${totalChunks} chunks in ${batches.length} token-based batches`);
    const startTime = performance.now();
    const textBatches = batches.map((batch) => batch.map((c) => c.text));
    try {
      const embeddingBatches = await this.pipeline.processBatches(textBatches);
      const results = this._assignEmbeddingsToBatches(batches, embeddingBatches);
      const elapsed = performance.now() - startTime;
      const stats = this.pipeline.getStats();
      gpuLog.debug(`[Pipeline] Completed in ${elapsed.toFixed(0)}ms (efficiency: ${(stats.pipeline.pipelineEfficiency * 100).toFixed(1)}%)`);
      return results;
    } catch (error) {
      gpuLog.warn(`[Pipeline] Error: ${error.message}, falling back to async queue mode`);
      this.usePipeline = false;
      return this._processWithAsyncQueueBatches(batches);
    }
  }
  /**
   * Assign embeddings from pipeline to chunk result objects
   * Returns array of batch results (not flattened) for consistent handling
   * @param {Array<Array>} chunkBatches - Batches of chunks
   * @param {Array<Array>} embeddingBatches - Corresponding embedding batches
   * @returns {Array<Array>} Array of batch results
   * @private
   */
  _assignEmbeddingsToBatches(chunkBatches, embeddingBatches) {
    const batchResults = [];
    for (let batchIdx = 0; batchIdx < chunkBatches.length; batchIdx++) {
      const chunks = chunkBatches[batchIdx];
      const embeddings = embeddingBatches[batchIdx];
      const results = [];
      for (let i = 0; i < chunks.length; i++) {
        const chunk = chunks[i];
        const embedding = embeddings[i];
        if (embedding && embedding.vector) {
          results.push(this.buildSuccessResult(chunk, embedding.vector, embedding.norm));
        } else {
          results.push(this.buildErrorResult(chunk, new Error("Pipeline returned empty embedding")));
        }
      }
      batchResults.push(results);
    }
    return batchResults;
  }
  /**
   * Process pre-formed batches using async queue with circuit breaker
   * Allows 2-3 batches in-flight simultaneously for 15-20% throughput improvement
   * @param {Array<Array>} batches - Pre-formed batches of chunks
   * @returns {Promise<Array<Array>>} Array of batch results
   * @private
   */
  async _processWithAsyncQueueBatches(batches) {
    const queue = new AsyncBatchQueue(this.batchConcurrency);
    const totalChunks = batches.reduce((sum, b) => sum + b.length, 0);
    gpuLog.debug(`Processing ${totalChunks} chunks in ${batches.length} token-based batches (concurrency: ${this.batchConcurrency})`);
    for (let batchIndex = 0; batchIndex < batches.length; batchIndex++) {
      const batch = batches[batchIndex];
      queue.enqueue(async () => {
        return this._processSingleBatch(batch, batchIndex + 1, batches.length);
      }, batchIndex);
    }
    const { results: batchResults, errors } = await queue.flush();
    if (errors.size > 0) {
      gpuLog.warn(`${errors.size} batch(es) had errors during processing`);
    }
    return batchResults.map((result) => result || []);
  }
  /**
   * Process a single batch - hot path without try-catch 
   * @private
   */
  async _processSingleBatchCore(batch, texts) {
    const embeddings = await this.embedBatch(texts);
    const results = [];
    for (let j = 0; j < batch.length; j++) {
      results.push(this.buildSuccessResult(batch[j], embeddings[j].vector, embeddings[j].norm));
    }
    return results;
  }
  /**
   * Retry failed batch by processing chunks individually
   * @private
   */
  async _processSingleBatchFallback(batch, batchNum, totalBatches, batchError) {
    gpuLog.warn(`Batch ${batchNum}/${totalBatches} failed: ${batchError.message}, retrying individually`);
    const results = [];
    for (const chunk of batch) {
      try {
        const { vector, norm } = await this.embedSingle(chunk.text);
        results.push(this.buildSuccessResult(chunk, vector, norm));
      } catch (chunkError) {
        results.push(this.buildErrorResult(chunk, chunkError));
      }
    }
    return results;
  }
  /**
   * Process a single batch with circuit breaker protection
   * Falls back to CPU when GPU fails repeatedly
   * @private
   */
  async _processSingleBatch(batch, batchNum, totalBatches) {
    return this.circuitBreaker.execute(
      () => this._gpuProcessBatch(batch, batchNum, totalBatches),
      () => this._cpuFallbackBatch(batch, batchNum, totalBatches)
    );
  }
  /**
   * GPU batch processing - called by circuit breaker
   * @private
   */
  async _gpuProcessBatch(batch, batchNum, totalBatches) {
    const texts = batch.map((c) => c.text);
    try {
      return await this._processSingleBatchCore(batch, texts);
    } catch (batchError) {
      return await this._processSingleBatchFallback(batch, batchNum, totalBatches, batchError);
    }
  }
  /**
   * Ensure CPU fallback is initialized (concurrency-safe).
   * Best-effort awaits CPU prewarm, then initializes CPU processor.
   * @private
   */
  async _ensureCpuFallbackInitialized() {
    if (this.cpuFallback?.initialized) return;
    if (this._cpuFallbackInitPromise) {
      await this._cpuFallbackInitPromise;
      return;
    }
    this._cpuFallbackInitPromise = (async () => {
      try {
        await this._cpuPrewarmPromise;
      } catch {
      }
      if (!this.cpuFallback) {
        const { CpuEmbeddingProcessor: CpuEmbeddingProcessor2 } = await import("./cpu-processor-C4O3H3DB.js");
        this.cpuFallback = new CpuEmbeddingProcessor2(this.config);
      }
      await this.cpuFallback.initialize();
      gpuLog.info("CPU fallback processor initialized");
      this.cpuFallback.warmup().catch((error) => {
        gpuLog.warn("CPU fallback warmup failed (non-critical)", { error: error?.message || String(error) });
      });
    })();
    try {
      await this._cpuFallbackInitPromise;
    } finally {
      this._cpuFallbackInitPromise = null;
    }
  }
  /**
   * CPU fallback batch processing - lazy initializes CPU processor
   * @private
   */
  async _cpuFallbackBatch(batch, batchNum, totalBatches) {
    await this._ensureCpuFallbackInitialized();
    gpuLog.debug(`Batch ${batchNum}/${totalBatches}: using CPU fallback`);
    return this.cpuFallback.processChunks(batch);
  }
  /**
   * Get current circuit breaker state for monitoring
   * @returns {{ state: string, failures: number, lastFailureTime: number|null }}
   */
  getCircuitState() {
    return this.circuitBreaker.getState();
  }
  // ============ Metadata ============
  supportsBatching() {
    return true;
  }
  getProcessorName() {
    return "GPU Processor";
  }
  getDescription() {
    const pipelineInfo = this.usePipeline ? `, pipeline: prefetch=${this.pipelinePrefetchDepth}` : "";
    return `${this.device.toUpperCase()} (id: ${this.deviceId}, dtype: ${this.dtype}, batch: ${this.batchSize}, concurrency: ${this.batchConcurrency}${pipelineInfo})`;
  }
  /**
   * Get pipeline statistics for monitoring
   * @returns {object|null} Pipeline stats or null if not using pipeline mode
   */
  getPipelineStats() {
    if (!this.usePipeline || !this.pipeline) {
      return null;
    }
    return this.pipeline.getStats();
  }
};

// src/embedding/index.js
async function createProcessor(config3) {
  const device = await resolveDevice(config3.device || DeviceType.AUTO);
  const resolvedConfig = { ...config3, device };
  embeddingLog.info(`Creating ${device === DeviceType.CPU ? "CPU" : "GPU"} processor...`);
  let processor2;
  if (device === DeviceType.CPU) {
    processor2 = new CpuEmbeddingProcessor(resolvedConfig);
  } else {
    processor2 = new GpuEmbeddingProcessor(resolvedConfig);
  }
  await processor2.initialize();
  const warmupStart = Date.now();
  await processor2.warmup();
  embeddingLog.withTime("Warmup complete", Date.now() - warmupStart);
  return processor2;
}

// src/indexing/indexer.js
import path11 from "path";
import os2 from "os";

// src/text/chunker.js
import path7 from "path";

// src/text/tokenizer.js
var MODEL_TOKEN_LIMITS = {
  // Sentence Transformers / MiniLM family
  "Xenova/all-MiniLM-L6-v2": 256,
  "Xenova/all-MiniLM-L12-v2": 256,
  "Xenova/paraphrase-MiniLM-L6-v2": 128,
  "Xenova/paraphrase-MiniLM-L3-v2": 128,
  // MPNet models
  "Xenova/all-mpnet-base-v2": 384,
  "Xenova/paraphrase-mpnet-base-v2": 384,
  // Multilingual models
  "Xenova/paraphrase-multilingual-MiniLM-L12-v2": 128,
  "Xenova/paraphrase-multilingual-mpnet-base-v2": 256,
  // Code-specific models
  "Xenova/codebert-base": 512,
  "Xenova/graphcodebert-base": 512,
  // E5 models
  "Xenova/e5-small-v2": 512,
  "Xenova/e5-base-v2": 512,
  "Xenova/e5-large-v2": 512,
  // BGE models
  "Xenova/bge-small-en-v1.5": 512,
  "Xenova/bge-base-en-v1.5": 512,
  "Xenova/bge-large-en-v1.5": 512,
  // Default fallback
  "default": 256
};
function getModelTokenLimit(modelName) {
  if (!modelName) return MODEL_TOKEN_LIMITS["default"];
  if (MODEL_TOKEN_LIMITS[modelName] !== void 0) {
    return MODEL_TOKEN_LIMITS[modelName];
  }
  const normalizedName = modelName.toLowerCase();
  for (const [key, value] of Object.entries(MODEL_TOKEN_LIMITS)) {
    if (key.toLowerCase() === normalizedName) {
      return value;
    }
  }
  return MODEL_TOKEN_LIMITS["default"];
}
function getChunkingParams(modelName) {
  const maxTokens = getModelTokenLimit(modelName);
  const targetTokens = Math.floor(maxTokens * 0.85);
  const overlapTokens = Math.floor(targetTokens * 0.18);
  return {
    maxTokens,
    targetTokens,
    overlapTokens
  };
}
function estimateTokens(text) {
  if (!text || text.length === 0) return 0;
  let tokenCount = 2;
  let wordLength = 0;
  let inWord = false;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    const isWhitespace = code === 32 || code === 9 || code === 10 || code === 13;
    const isSpecial = code >= 33 && code <= 47 || code >= 58 && code <= 64 || code >= 91 && code <= 96 || code >= 123 && code <= 126;
    if (isWhitespace) {
      if (inWord) {
        if (wordLength <= 4) tokenCount += 1;
        else if (wordLength <= 10) tokenCount += 2;
        else tokenCount += Math.ceil(wordLength / 4);
        wordLength = 0;
        inWord = false;
      }
    } else if (isSpecial) {
      if (inWord) {
        if (wordLength <= 4) tokenCount += 1;
        else if (wordLength <= 10) tokenCount += 2;
        else tokenCount += Math.ceil(wordLength / 4);
        wordLength = 0;
        inWord = false;
      }
      if (i % 2 === 0) tokenCount++;
    } else {
      wordLength++;
      inWord = true;
    }
  }
  if (inWord) {
    if (wordLength <= 4) tokenCount += 1;
    else if (wordLength <= 10) tokenCount += 2;
    else tokenCount += Math.ceil(wordLength / 4);
  }
  return tokenCount;
}

// src/text/patterns/chunking-patterns.js
var CHUNKING_PATTERNS = {
  // JavaScript/TypeScript
  js: /^(export\s+)?(async\s+)?(function|class|const|let|var)\s+\w+/,
  jsx: /^(export\s+)?(async\s+)?(function|class|const|let|var)\s+\w+/,
  ts: /^(export\s+)?(async\s+)?(function|class|const|let|var|interface|type)\s+\w+/,
  tsx: /^(export\s+)?(async\s+)?(function|class|const|let|var|interface|type)\s+\w+/,
  mjs: /^(export\s+)?(async\s+)?(function|class|const|let|var)\s+\w+/,
  cjs: /^(export\s+)?(async\s+)?(function|class|const|let|var)\s+\w+/,
  // Python
  py: /^(class|def|async\s+def)\s+\w+/,
  pyw: /^(class|def|async\s+def)\s+\w+/,
  pyx: /^(cdef|cpdef|def|class)\s+\w+/,
  // Cython
  // Java/Kotlin/Scala
  java: /^(public|private|protected)?\s*(static\s+)?(class|interface|enum|void|int|String|boolean)\s+\w+/,
  kt: /^(class|interface|object|fun|val|var)\s+\w+/,
  kts: /^(class|interface|object|fun|val|var)\s+\w+/,
  scala: /^(class|object|trait|def|val|var)\s+\w+/,
  // C/C++
  c: /^(struct|enum|union|void|int|char|float|double)\s+\w+/,
  cpp: /^(class|struct|namespace|template|void|int|bool)\s+\w+/,
  cc: /^(class|struct|namespace|template|void|int|bool)\s+\w+/,
  cxx: /^(class|struct|namespace|template|void|int|bool)\s+\w+/,
  h: /^(class|struct|namespace|template|void|int|bool)\s+\w+/,
  hpp: /^(class|struct|namespace|template|void|int|bool)\s+\w+/,
  hxx: /^(class|struct|namespace|template|void|int|bool)\s+\w+/,
  // C#
  cs: /^(public|private|protected)?\s*(static\s+)?(class|interface|struct|enum|void|int|string|bool)\s+\w+/,
  csx: /^(public|private|protected)?\s*(static\s+)?(class|interface|struct|enum|void|int|string|bool)\s+\w+/,
  // Go
  go: /^(func|type|const|var)\s+\w+/,
  // Rust
  rs: /^(pub\s+)?(fn|struct|enum|trait|impl|const|static|mod)\s+\w+/,
  // PHP
  php: /^(class|interface|trait|function|const)\s+\w+/,
  phtml: /^(<\?php|class|interface|trait|function)\s*/,
  // Ruby
  rb: /^(class|module|def)\s+\w+/,
  rake: /^(class|module|def|task|namespace)\s+\w+/,
  // Swift
  swift: /^(class|struct|enum|protocol|func|var|let|extension)\s+\w+/,
  // R
  r: /^(\w+)\s*(<-|=)\s*function/,
  R: /^(\w+)\s*(<-|=)\s*function/,
  // Lua
  lua: /^(function|local\s+function)\s+\w+/,
  // Shell scripts
  sh: /^(\w+\s*\(\)|function\s+\w+)/,
  bash: /^(\w+\s*\(\)|function\s+\w+)/,
  zsh: /^(\w+\s*\(\)|function\s+\w+)/,
  fish: /^function\s+\w+/,
  // CSS/Styles
  css: /^(\.|#|@media|@keyframes|@font-face|\w+)\s*[{,]/,
  scss: /^(\$\w+:|@mixin|@function|@include|\.|#|@media)\s*/,
  sass: /^(\$\w+:|=\w+|\+\w+|\.|#|@media)\s*/,
  less: /^(@\w+:|\.|#|@media)\s*/,
  styl: /^(\$\w+\s*=|\w+\(|\.|#)\s*/,
  // Markup/HTML
  html: /^(<(div|section|article|header|footer|nav|main|aside|form|table|template|script|style)\b)/i,
  htm: /^(<(div|section|article|header|footer|nav|main|aside|form|table|template|script|style)\b)/i,
  xml: /^(<\w+|\s*<!\[CDATA\[)/,
  svg: /^(<svg|<g|<path|<defs|<symbol)\b/,
  // Config files
  json: /^(\s*"[\w-]+"\s*:\s*[\[{])/,
  yaml: /^(\w[\w-]*:\s*[|>]?$|\w[\w-]*:\s*$)/,
  yml: /^(\w[\w-]*:\s*[|>]?$|\w[\w-]*:\s*$)/,
  toml: /^(\[\[?\w+\]?\]?|\w+\s*=)/,
  ini: /^(\[\w+\]|\w+\s*=)/,
  env: /^[A-Z_][A-Z0-9_]*=/,
  // Documentation
  md: /^(#{1,6}\s+|```|\*{3}|_{3})/,
  mdx: /^(#{1,6}\s+|```|import\s+|export\s+)/,
  txt: /^.{50,}/,
  // Split on long paragraphs
  rst: /^(={3,}|-{3,}|~{3,}|\.\.\s+\w+::)/,
  // Database
  sql: /^(CREATE|ALTER|INSERT|UPDATE|DELETE|SELECT|DROP|GRANT|REVOKE|WITH|DECLARE|BEGIN|END)\s+/i,
  // Perl
  pl: /^(sub|package|use|require)\s+\w+/,
  pm: /^(sub|package|use|require)\s+\w+/,
  // Vim
  vim: /^(function|command|autocmd|let\s+g:)\s*/
};
function getChunkingPattern(ext) {
  return CHUNKING_PATTERNS[ext] || CHUNKING_PATTERNS.js;
}

// src/text/tree-sitter-pool.js
import { Parser, Language } from "web-tree-sitter";
import path6 from "path";
import fs7 from "fs";
import { fileURLToPath } from "url";
import { createRequire } from "module";
var log = createLogger("TreeSitter");
var __dirname = path6.dirname(fileURLToPath(import.meta.url));
var require2 = createRequire(import.meta.url);
var MAX_CACHED_LANGUAGES = 20;
function findGrammarDir() {
  const packageGrammarDir = path6.join(__dirname, "grammars");
  return packageGrammarDir;
}
var GRAMMAR_DIR = findGrammarDir();
var TreeSitterPool = class {
  constructor() {
    this.initialized = false;
    this.initPromise = null;
    this.languages = /* @__PURE__ */ new Map();
    this.unavailableGrammars = /* @__PURE__ */ new Set();
    this.loadingPromises = /* @__PURE__ */ new Map();
    this.backgroundDownloadQueue = /* @__PURE__ */ new Set();
    this.backgroundDownloadPromises = /* @__PURE__ */ new Map();
    this.maxCachedLanguages = MAX_CACHED_LANGUAGES;
    this._parserPool = /* @__PURE__ */ new Map();
  }
  /**
   * Evict least recently used language if cache is full
   * @private
   */
  _evictLRU() {
    if (this.languages.size <= this.maxCachedLanguages) return;
    let oldest = null;
    let oldestTime = Infinity;
    for (const [key, value] of this.languages) {
      if (value.lastUsed < oldestTime) {
        oldestTime = value.lastUsed;
        oldest = key;
      }
    }
    if (oldest) {
      this.languages.delete(oldest);
      log.debug(`Evicted LRU grammar: ${oldest}`);
    }
  }
  /**
   * Store language with LRU tracking
   * @private
   */
  _cacheLanguage(grammarFile, language) {
    this._evictLRU();
    this.languages.set(grammarFile, {
      language,
      lastUsed: Date.now()
    });
  }
  /**
   * Get cached language with LRU update
   * @private
   */
  _getCachedLanguage(grammarFile) {
    const entry = this.languages.get(grammarFile);
    if (entry) {
      entry.lastUsed = Date.now();
      return entry.language;
    }
    return null;
  }
  /**
   * Queue a grammar download in background (non-blocking)
   * File processing continues while download happens
   * @param {string} ext - File extension to download grammar for
   */
  queueBackgroundDownload(ext) {
    const normalized = normalizeExtension(ext);
    if (!normalized) return;
    const grammarFile = getGrammarFileForExtension(normalized);
    if (!grammarFile) return;
    if (this.languages.has(grammarFile)) return;
    if (this.unavailableGrammars.has(grammarFile)) return;
    if (this.backgroundDownloadQueue.has(normalized)) return;
    if (this.backgroundDownloadPromises.has(normalized)) return;
    this.backgroundDownloadQueue.add(normalized);
    log.debug(`Queuing background download: ${grammarFile}`);
    const downloadPromise = (async () => {
      try {
        if (!fs7.existsSync(GRAMMAR_DIR)) {
          fs7.mkdirSync(GRAMMAR_DIR, { recursive: true });
        }
        const { ensureGrammarForExtension } = await import("./download-grammars-K3GLU7SW.js");
        log.debug(`Starting download: ${grammarFile}`);
        const result = await ensureGrammarForExtension(normalized);
        if (result.success) {
          log.debug(`Download complete: ${grammarFile}`);
        } else {
          log.warn(`Download failed: ${grammarFile} - ${result.error}`);
          this.unavailableGrammars.add(grammarFile);
        }
      } catch (err) {
        log.warn(`Download error: ${grammarFile} - ${err.message}`);
        this.unavailableGrammars.add(grammarFile);
      } finally {
        this.backgroundDownloadQueue.delete(normalized);
        this.backgroundDownloadPromises.delete(normalized);
      }
    })();
    this.backgroundDownloadPromises.set(normalized, downloadPromise);
  }
  /**
   * Initialize the tree-sitter WASM runtime
   * @returns {Promise<void>}
   */
  async initialize() {
    if (this.initialized) return;
    if (this.initPromise) return this.initPromise;
    this.initPromise = (async () => {
      try {
        const wasmPath = await this._findTreeSitterWasm();
        await Parser.init({
          locateFile: () => wasmPath
        });
        this.initialized = true;
        log.debug("Initialized WASM runtime");
      } catch (err) {
        log.warn(`Failed to initialize: ${err.message}`);
        throw err;
      }
    })();
    return this.initPromise;
  }
  /**
   * Pre-download grammars for a list of extensions in parallel
   * Call this before processing files to avoid blocking during indexing
   * @param {string[]} extensions - Array of file extensions
   * @returns {Promise<{downloaded: string[], failed: string[], existing: string[]}>}
   */
  async prefetchGrammarsForExtensions(extensions) {
    await this.initialize();
    const grammarFiles = /* @__PURE__ */ new Map();
    for (const ext of extensions) {
      const normalized = normalizeExtension(ext);
      if (!normalized) continue;
      const grammarFile = getGrammarFileForExtension(normalized);
      if (grammarFile && !this.languages.has(grammarFile) && !this.unavailableGrammars.has(grammarFile)) {
        if (!grammarFiles.has(grammarFile)) {
          grammarFiles.set(grammarFile, []);
        }
        grammarFiles.get(grammarFile).push(normalized);
      }
    }
    if (grammarFiles.size === 0) {
      return { downloaded: [], failed: [], existing: [] };
    }
    log.info(`Preparing syntax parsers for ${grammarFiles.size} languages...`);
    const results = { downloaded: [], failed: [], existing: [] };
    const downloadPromises = Array.from(grammarFiles.entries()).map(async ([grammarFile, exts]) => {
      const ext = exts[0];
      const grammarPath = path6.join(GRAMMAR_DIR, grammarFile);
      if (fs7.existsSync(grammarPath)) {
        try {
          const language = await Language.load(grammarPath);
          this._cacheLanguage(grammarFile, language);
          results.existing.push(grammarFile);
          return;
        } catch {
        }
      }
      try {
        if (!fs7.existsSync(GRAMMAR_DIR)) {
          fs7.mkdirSync(GRAMMAR_DIR, { recursive: true });
        }
        const { ensureGrammarForExtension } = await import("./download-grammars-K3GLU7SW.js");
        const result = await ensureGrammarForExtension(ext);
        if (result.success) {
          const language = await Language.load(grammarPath);
          this._cacheLanguage(grammarFile, language);
          results.downloaded.push(grammarFile);
          log.debug(`Downloaded: ${grammarFile}`);
        } else {
          this.unavailableGrammars.add(grammarFile);
          results.failed.push(grammarFile);
          log.warn(`Failed to download: ${grammarFile}`);
        }
      } catch (err) {
        this.unavailableGrammars.add(grammarFile);
        results.failed.push(grammarFile);
        log.warn(`Download error: ${grammarFile} - ${err.message}`);
      }
    });
    await Promise.all(downloadPromises);
    log.info(`Prefetch complete: ${results.downloaded.length} downloaded, ${results.existing.length} cached, ${results.failed.length} failed`);
    return results;
  }
  /**
   * Find tree-sitter.wasm file location
   * Uses Node.js module resolution for bundle/global-install compatibility
   * @private
   */
  async _findTreeSitterWasm() {
    try {
      const webTreeSitterMain = require2.resolve("web-tree-sitter");
      const wasmPath = path6.join(path6.dirname(webTreeSitterMain), "web-tree-sitter.wasm");
      if (fs7.existsSync(wasmPath)) {
        return wasmPath;
      }
    } catch {
    }
    const nodeModulesPath = path6.join(
      __dirname,
      "..",
      "..",
      "node_modules",
      "web-tree-sitter",
      "web-tree-sitter.wasm"
    );
    if (fs7.existsSync(nodeModulesPath)) {
      return nodeModulesPath;
    }
    const grammarsDirPath = path6.join(GRAMMAR_DIR, "web-tree-sitter.wasm");
    if (fs7.existsSync(grammarsDirPath)) {
      return grammarsDirPath;
    }
    throw new Error("web-tree-sitter.wasm not found. Run: npm install web-tree-sitter");
  }
  /**
   * Load a language grammar (lazy, cached, auto-download)
   * @param {string} ext - File extension
   * @param {object} options - Options
   * @returns {Promise<Language|null>}
   */
  async loadLanguage(ext, options = {}) {
    const { autoDownload = true } = options;
    const normalized = normalizeExtension(ext);
    if (!normalized) return null;
    await this.initialize();
    const grammarFile = getGrammarFileForExtension(normalized);
    if (!grammarFile) return null;
    if (this.unavailableGrammars.has(grammarFile)) {
      return null;
    }
    const cachedLanguage = this._getCachedLanguage(grammarFile);
    if (cachedLanguage) {
      return cachedLanguage;
    }
    if (this.loadingPromises.has(grammarFile)) {
      return this.loadingPromises.get(grammarFile);
    }
    const loadingPromise = this._loadLanguageInternal(grammarFile, normalized, autoDownload);
    this.loadingPromises.set(grammarFile, loadingPromise);
    try {
      const result = await loadingPromise;
      return result;
    } finally {
      this.loadingPromises.delete(grammarFile);
    }
  }
  /**
   * Internal language loading logic (wrapped by loadLanguage for dedup)
   * @private
   */
  async _loadLanguageInternal(grammarFile, ext, autoDownload) {
    const grammarPath = path6.join(GRAMMAR_DIR, grammarFile);
    if (!fs7.existsSync(grammarPath)) {
      if (autoDownload && !this.unavailableGrammars.has(grammarFile)) {
        log.info(`Downloading grammar: ${grammarFile}`);
        try {
          if (!fs7.existsSync(GRAMMAR_DIR)) {
            fs7.mkdirSync(GRAMMAR_DIR, { recursive: true });
          }
          const { ensureGrammarForExtension } = await import("./download-grammars-K3GLU7SW.js");
          const result = await ensureGrammarForExtension(ext);
          if (!result.success) {
            log.warn(`Download failed: ${grammarFile} - ${result.error}`);
            this.unavailableGrammars.add(grammarFile);
            return null;
          }
          log.debug(`Downloaded: ${grammarFile}`);
        } catch (err) {
          log.warn(`Download error: ${grammarFile} - ${err.message}`);
          this.unavailableGrammars.add(grammarFile);
          return null;
        }
      } else {
        log.debug(`Grammar not found: ${grammarFile}`);
        return null;
      }
    }
    try {
      const language = await Language.load(grammarPath);
      this._cacheLanguage(grammarFile, language);
      log.debug(`Loaded grammar: ${grammarFile}`);
      return language;
    } catch (err) {
      log.warn(`Failed to load ${grammarFile}: ${err.message}`);
      this.unavailableGrammars.add(grammarFile);
      return null;
    }
  }
  /**
   * Get a parser for a language
   * 
   * P1.2 FIX: Reuses parsers from pool for sequential indexing (1 parser per language).
   * This is safe because indexing is single-threaded and sequential.
   * 
   * @param {string} ext - File extension
   * @returns {Promise<Parser|null>}
   */
  async getParser(ext) {
    const language = await this.loadLanguage(ext);
    if (!language) return null;
    const normalized = normalizeExtension(ext);
    const grammarEntry = getGrammarForExtension(normalized);
    const grammarFile = grammarEntry?.file || normalized;
    if (this._parserPool.has(grammarFile)) {
      return this._parserPool.get(grammarFile);
    }
    const parser = new Parser();
    parser.setLanguage(language);
    this._parserPool.set(grammarFile, parser);
    return parser;
  }
  /**
   * Get chunk node types for an extension
   * @param {string} ext - File extension
   * @returns {Set<string>}
   */
  getChunkNodeTypes(ext) {
    return getChunkTypesForExtension(ext);
  }
  /**
   * Get language family for an extension
   * @param {string} ext - File extension
   * @returns {string|undefined}
   */
  getLanguageFamily(ext) {
    return getLanguageFamilyForExtension(ext);
  }
  /**
   * Check if extension is supported
   * @param {string} ext - File extension
   * @returns {boolean}
   */
  isSupported(ext) {
    return isExtensionSupported(ext);
  }
  /**
   * Check if grammar file is available
   * @param {string} ext - File extension
   * @returns {boolean}
   */
  hasGrammar(ext) {
    const normalized = normalizeExtension(ext);
    if (!normalized) return false;
    const grammarFile = getGrammarFileForExtension(normalized);
    if (!grammarFile) return false;
    if (this.unavailableGrammars.has(grammarFile)) return false;
    if (this.languages.has(grammarFile)) return true;
    const grammarPath = path6.join(GRAMMAR_DIR, grammarFile);
    return fs7.existsSync(grammarPath);
  }
  /**
   * Get cache statistics
   * @returns {{cachedLanguages: number, maxLanguages: number, unavailableGrammars: number}}
   */
  getCacheStats() {
    return {
      cachedLanguages: this.languages.size,
      maxLanguages: this.maxCachedLanguages,
      unavailableGrammars: this.unavailableGrammars.size
    };
  }
  /**
   * Reset pool state (for testing)
   */
  reset() {
    this.languages.clear();
    this.unavailableGrammars.clear();
    this.loadingPromises.clear();
    this.backgroundDownloadQueue.clear();
    this.backgroundDownloadPromises.clear();
    this.initialized = false;
    this.initPromise = null;
  }
};
var treeSitterPool = new TreeSitterPool();
var GRAMMAR_MAP = {};
var LANG_FAMILY = {};
var CHUNK_NODE_TYPES = {};
for (const [name, grammar] of Object.entries(GRAMMAR_MANIFEST)) {
  for (const ext of grammar.extensions) {
    GRAMMAR_MAP[ext] = grammar.file;
    LANG_FAMILY[ext] = grammar.family;
  }
  if (!CHUNK_NODE_TYPES[grammar.family]) {
    CHUNK_NODE_TYPES[grammar.family] = new Set(grammar.chunkTypes);
  }
}

// src/text/ast-chunker.js
var log2 = createLogger("ASTChunker");
async function astChunk(code, ext, options = {}) {
  const { targetTokens = DEFAULT_TARGET_TOKENS } = options;
  if (!treeSitterPool.isSupported(ext)) {
    return null;
  }
  let parser;
  try {
    parser = await treeSitterPool.getParser(ext);
  } catch (err) {
    log2.debug(`Parser init failed for .${ext}: ${err.message}`);
    return null;
  }
  if (!parser) {
    return null;
  }
  const chunkNodeTypes = treeSitterPool.getChunkNodeTypes(ext);
  if (chunkNodeTypes.size === 0) {
    return null;
  }
  let tree;
  try {
    tree = parser.parse(code);
  } catch (err) {
    log2.debug(`Parse failed for .${ext}: ${err.message}`);
    return null;
  }
  if (!tree || !tree.rootNode) {
    return null;
  }
  try {
    const chunks = [];
    const family = treeSitterPool.getLanguageFamily(ext);
    walkTree(tree.rootNode, code, chunkNodeTypes, chunks, family, 0);
    if (chunks.length === 0) {
      return null;
    }
    return postProcessChunks(chunks, targetTokens);
  } finally {
    tree.delete();
  }
}
function walkTree(node, code, chunkNodeTypes, chunks, family, depth = 0) {
  if (!node) return;
  if (depth > MAX_AST_DEPTH) {
    return;
  }
  if (chunkNodeTypes.has(node.type)) {
    const chunk = extractChunk(node, code, family);
    if (chunk) {
      chunks.push(chunk);
    }
    return;
  }
  for (let i = 0; i < node.childCount; i++) {
    walkTree(node.child(i), code, chunkNodeTypes, chunks, family, depth + 1);
  }
}
function extractChunk(node, code, family) {
  const startPos = node.startPosition;
  const endPos = node.endPosition;
  if (!startPos || !endPos) return null;
  const startLine = startPos.row + 1;
  const endLine = endPos.row + 1;
  const text = code.slice(node.startIndex, node.endIndex);
  if (text.trim().length < 20) return null;
  const symbolName = extractSymbolName(node, family);
  const parentContext = extractParentContext(node, family);
  const docComment = extractDocComment(node, code);
  const signature = extractSignature(node, family);
  return {
    text,
    startLine,
    endLine,
    symbolName: symbolName || "anonymous",
    symbolType: node.type,
    tokenCount: estimateTokens(text),
    // Enhanced context fields
    parentName: parentContext.name,
    parentType: parentContext.type,
    docComment,
    signature
  };
}
function extractParentContext(node, family) {
  const result = { name: null, type: null };
  if (!node.parent) return result;
  let current = node.parent;
  let iterations = 0;
  while (current && iterations < MAX_PARENT_ITERATIONS) {
    iterations++;
    const type = current.type;
    if (type === "class_declaration" || type === "class_definition" || type === "class_specifier" || type === "impl_item" || type === "interface_declaration") {
      result.type = type;
      result.name = extractSymbolName(current, family);
      break;
    }
    if (type === "function_declaration" || type === "function_definition" || type === "method_declaration" || type === "method_definition") {
      if (node.type !== type) {
        result.type = type;
        result.name = extractSymbolName(current, family);
      }
      break;
    }
    current = current.parent;
  }
  return result;
}
function extractDocComment(node, code) {
  if (!node.parent) return null;
  let nodeIndex = -1;
  for (let i = 0; i < node.parent.childCount; i++) {
    if (node.parent.child(i) === node) {
      nodeIndex = i;
      break;
    }
  }
  if (nodeIndex <= 0) return null;
  const prevSibling = node.parent.child(nodeIndex - 1);
  if (!prevSibling) return null;
  const prevType = prevSibling.type;
  if (prevType === "comment" || prevType === "block_comment" || prevType === "line_comment" || prevType === "documentation_comment" || prevType === "string" || // Python docstrings
  prevType === "expression_statement") {
    const commentText = code.slice(prevSibling.startIndex, prevSibling.endIndex);
    if (commentText.startsWith("/**") || // JSDoc
    commentText.startsWith("'''") || // Python docstring
    commentText.startsWith('"""') || // Python docstring
    commentText.startsWith("///") || // Rust doc
    commentText.startsWith("//!") || // Rust crate doc
    commentText.includes("@param") || commentText.includes("@returns") || commentText.includes(":param") || commentText.includes(":return")) {
      return commentText.length > 500 ? commentText.slice(0, 500) + "..." : commentText;
    }
  }
  return null;
}
function extractSignature(node, family) {
  if (!["typescript", "java", "go", "rust", "cpp"].includes(family)) {
    return null;
  }
  const nodeText = node.text;
  if (!nodeText) return null;
  const lines = nodeText.split("\n");
  const signatureLine = lines[0];
  if (signatureLine && signatureLine.length > 5 && signatureLine.length < 200) {
    return signatureLine.replace(/\s*\{?\s*$/, "").trim();
  }
  return null;
}
function extractSymbolName(node, family) {
  try {
    const nameNode = node.childForFieldName("name");
    if (nameNode && nameNode.text) {
      return nameNode.text;
    }
  } catch {
  }
  for (let i = 0; i < node.childCount; i++) {
    const child = node.child(i);
    if (!child) continue;
    const childType = child.type;
    if (childType === "identifier" || childType === "property_identifier" || childType === "type_identifier") {
      return child.text;
    }
  }
  if (node.parent) {
    const parentType = node.parent.type;
    if (parentType === "variable_declarator" || parentType === "lexical_declaration") {
      try {
        const varName = node.parent.childForFieldName("name");
        if (varName && varName.text) return varName.text;
      } catch {
      }
      for (let i = 0; i < node.parent.childCount; i++) {
        const sibling = node.parent.child(i);
        if (sibling && sibling.type === "identifier") {
          return sibling.text;
        }
      }
    }
  }
  if (family === "markdown" && node.type === "atx_heading") {
    for (let i = 0; i < node.childCount; i++) {
      const child = node.child(i);
      if (child && child.type === "heading_content") {
        return child.text?.trim() || "heading";
      }
    }
  }
  return null;
}
function postProcessChunks(chunks, targetTokens) {
  const processed = [];
  for (const chunk of chunks) {
    if (chunk.tokenCount > targetTokens * 1.5) {
      const subChunks = splitOversizedChunk(chunk, targetTokens);
      processed.push(...subChunks);
    } else if (chunk.tokenCount < targetTokens * 0.2 && processed.length > 0) {
      const prev = processed[processed.length - 1];
      const combinedTokens = prev.tokenCount + chunk.tokenCount;
      if (combinedTokens <= targetTokens * 1.2) {
        prev.text = prev.text + "\n\n" + chunk.text;
        prev.endLine = chunk.endLine;
        prev.tokenCount = combinedTokens;
        continue;
      }
    }
    processed.push(chunk);
  }
  return processed;
}
function splitOversizedChunk(chunk, targetTokens) {
  const lines = chunk.text.split("\n");
  const subChunks = [];
  let currentLines = [];
  let currentTokens = 0;
  let chunkStartLine = chunk.startLine;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const lineTokens = estimateTokens(line);
    if (currentTokens + lineTokens > targetTokens && currentLines.length > 0) {
      subChunks.push({
        text: currentLines.join("\n"),
        startLine: chunkStartLine,
        endLine: chunkStartLine + currentLines.length - 1,
        symbolName: chunk.symbolName + ` (part ${subChunks.length + 1})`,
        symbolType: chunk.symbolType,
        tokenCount: currentTokens
      });
      currentLines = [];
      currentTokens = 0;
      chunkStartLine = chunk.startLine + i;
    }
    currentLines.push(line);
    currentTokens += lineTokens;
  }
  if (currentLines.length > 0) {
    subChunks.push({
      text: currentLines.join("\n"),
      startLine: chunkStartLine,
      endLine: chunk.endLine,
      symbolName: subChunks.length > 0 ? chunk.symbolName + ` (part ${subChunks.length + 1})` : chunk.symbolName,
      symbolType: chunk.symbolType,
      tokenCount: currentTokens
    });
  }
  return subChunks;
}

// src/text/chunker.js
var log3 = createLogger("Chunker");
var MIN_LINES_BEFORE_SPLIT = 3;
var MIN_CHUNK_LENGTH = 20;
var chunkingStats = {
  treeSitter: { total: 0, byExt: {} },
  regex: { total: 0, byExt: {} },
  reset() {
    this.treeSitter = { total: 0, byExt: {} };
    this.regex = { total: 0, byExt: {} };
  }
};
function getChunkingStats() {
  return {
    treeSitter: {
      total: chunkingStats.treeSitter.total,
      byExt: { ...chunkingStats.treeSitter.byExt }
    },
    regex: {
      total: chunkingStats.regex.total,
      byExt: { ...chunkingStats.regex.byExt }
    }
  };
}
function resetChunkingStats() {
  chunkingStats.reset();
}
async function smartChunk(content, file, config3) {
  const ext = path7.extname(file).slice(1).toLowerCase();
  const { targetTokens } = getChunkingParams(config3.embeddingModel);
  try {
    const astChunks = await astChunk(content, ext, { targetTokens });
    if (astChunks && astChunks.length > 0) {
      chunkingStats.treeSitter.total++;
      chunkingStats.treeSitter.byExt[ext] = (chunkingStats.treeSitter.byExt[ext] || 0) + 1;
      return astChunks.map((chunk) => enrichChunkWithContext(chunk, file, content));
    }
  } catch (err) {
    if (process.env.DEBUG) {
      log3.debug(`AST failed for ${file}: ${err.message}`);
    }
  }
  chunkingStats.regex.total++;
  chunkingStats.regex.byExt[ext] = (chunkingStats.regex.byExt[ext] || 0) + 1;
  return regexChunk(content, file, config3);
}
function enrichChunkWithContext(chunk, file, content) {
  const contextLines = [];
  const basename = path7.basename(file);
  contextLines.push(`// File: ${basename}`);
  const headerLines = content.split("\n").slice(0, 30);
  const imports = headerLines.filter((line) => /^(import|from|require|use|using|package|#include)/.test(line.trim())).slice(0, 3);
  if (imports.length > 0) {
    imports.forEach((i) => contextLines.push(`// ${i.trim()}`));
  }
  if (chunk.parentName && chunk.parentType) {
    const parentDesc = chunk.parentType.replace(/_/g, " ");
    contextLines.push(`// In ${parentDesc}: ${chunk.parentName}`);
  }
  if (chunk.symbolName && chunk.symbolName !== "anonymous") {
    if (chunk.signature) {
      contextLines.push(`// ${chunk.signature}`);
    } else {
      contextLines.push(`// ${chunk.symbolType}: ${chunk.symbolName}`);
    }
  }
  if (chunk.docComment) {
    const docLines = chunk.docComment.split("\n").slice(0, 2);
    const docSummary = docLines.map((l) => `// ${l.trim()}`).join("\n");
    contextLines.push(docSummary);
  }
  const contextHeader = contextLines.join("\n");
  return {
    ...chunk,
    text: contextHeader + "\n\n" + chunk.text,
    rawText: chunk.text,
    // Preserve enhanced metadata for diagnostics
    hasParentContext: !!chunk.parentName,
    hasDocComment: !!chunk.docComment,
    hasSignature: !!chunk.signature
  };
}
function regexChunk(content, file, config3) {
  const lines = content.split("\n");
  const chunks = [];
  const ext = path7.extname(file);
  const { targetTokens, overlapTokens } = getChunkingParams(config3.embeddingModel);
  const langPattern = getChunkingPattern(ext.slice(1));
  let currentChunk = [];
  let chunkStartLine = 0;
  let currentTokenCount = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const lineTokens = estimateTokens(line);
    const wouldExceedLimit = currentTokenCount + lineTokens > targetTokens;
    const isNaturalBoundary = langPattern.test(line.trim()) && currentChunk.length > MIN_LINES_BEFORE_SPLIT;
    const shouldSplit = wouldExceedLimit || isNaturalBoundary && currentTokenCount > targetTokens * 0.6;
    if (shouldSplit && currentChunk.length > 0) {
      const chunkText = currentChunk.join("\n");
      if (chunkText.trim().length > MIN_CHUNK_LENGTH) {
        chunks.push({
          text: chunkText,
          startLine: chunkStartLine + 1,
          endLine: i,
          tokenCount: currentTokenCount
        });
      }
      let overlapLines = [];
      let overlapTokensCount = 0;
      if (!isNaturalBoundary && wouldExceedLimit) {
        for (let j = currentChunk.length - 1; j >= 0 && overlapTokensCount < overlapTokens; j--) {
          const lineT = estimateTokens(currentChunk[j]);
          if (overlapTokensCount + lineT <= overlapTokens) {
            overlapLines.unshift(currentChunk[j]);
            overlapTokensCount += lineT;
          } else {
            break;
          }
        }
      }
      currentChunk = overlapLines;
      currentTokenCount = overlapTokensCount;
      chunkStartLine = i - overlapLines.length;
    }
    currentChunk.push(line);
    currentTokenCount += lineTokens;
  }
  if (currentChunk.length > 0) {
    const chunkText = currentChunk.join("\n");
    if (chunkText.trim().length > MIN_CHUNK_LENGTH) {
      chunks.push({
        text: chunkText,
        startLine: chunkStartLine + 1,
        endLine: lines.length,
        tokenCount: currentTokenCount
      });
    }
  }
  return chunks;
}

// src/search/symbol-patterns.js
var SYMBOL_PATTERNS = {
  // JavaScript/TypeScript
  js: [
    /(?:export\s+)?(?:async\s+)?function\s+(\w+)/g,
    /(?:export\s+)?class\s+(\w+)/g,
    /(?:export\s+)?const\s+(\w+)\s*=/g,
    /(?:export\s+)?let\s+(\w+)\s*=/g,
    /(?:export\s+)?(?:async\s+)?(\w+)\s*[=:]\s*(?:async\s+)?\([^)]*\)\s*=>/g,
    /(\w+)\s*:\s*(?:async\s+)?function/g,
    /(\w+)\s*:\s*\([^)]*\)\s*=>/g
  ],
  // Python
  py: [
    /def\s+(\w+)\s*\(/g,
    /class\s+(\w+)/g,
    /(\w+)\s*=\s*lambda/g
  ],
  // Java/Kotlin/C#
  java: [
    /(?:public|private|protected)?\s*(?:static\s+)?(?:final\s+)?(?:\w+\s+)+(\w+)\s*\(/g,
    /class\s+(\w+)/g,
    /interface\s+(\w+)/g,
    /enum\s+(\w+)/g
  ],
  // Go
  go: [
    /func\s+(?:\([^)]+\)\s+)?(\w+)/g,
    /type\s+(\w+)\s+(?:struct|interface)/g
  ],
  // Rust
  rs: [
    /fn\s+(\w+)/g,
    /struct\s+(\w+)/g,
    /enum\s+(\w+)/g,
    /trait\s+(\w+)/g,
    /impl\s+(?:<[^>]+>\s+)?(\w+)/g
  ],
  // Ruby
  rb: [
    /def\s+(\w+)/g,
    /class\s+(\w+)/g,
    /module\s+(\w+)/g
  ],
  // PHP
  php: [
    /function\s+(\w+)/g,
    /class\s+(\w+)/g,
    /interface\s+(\w+)/g,
    /trait\s+(\w+)/g
  ]
};
var EXTENSION_TO_PATTERN = {
  js: "js",
  jsx: "js",
  ts: "js",
  tsx: "js",
  mjs: "js",
  cjs: "js",
  py: "py",
  pyw: "py",
  java: "java",
  kt: "java",
  scala: "java",
  cs: "java",
  go: "go",
  rs: "rs",
  rb: "rb",
  rake: "rb",
  php: "php",
  phtml: "php"
};
function getPatternsForExtension(ext) {
  const key = EXTENSION_TO_PATTERN[ext] || "js";
  return SYMBOL_PATTERNS[key] || SYMBOL_PATTERNS.js;
}
function splitIdentifier(text) {
  return text.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2").replace(/_/g, " ").replace(/-/g, " ").toLowerCase().trim();
}
function extractSymbols(content, ext = "js") {
  if (!content || content.length > MAX_SYMBOL_CONTENT_LENGTH) {
    return [];
  }
  const patterns = getPatternsForExtension(ext);
  const symbolWords = /* @__PURE__ */ new Set();
  let symbolCount = 0;
  for (const pattern of patterns) {
    pattern.lastIndex = 0;
    let match;
    while ((match = pattern.exec(content)) !== null) {
      if (symbolCount >= MAX_SYMBOLS_PER_CHUNK) {
        break;
      }
      const symbolName = match[1];
      if (!symbolName || symbolName.length < 2 || symbolName.length > 100) continue;
      const words = splitIdentifier(symbolName).split(/\s+/);
      for (const word of words) {
        if (word.length >= 2 && word.length <= 50) {
          symbolWords.add(word);
          symbolCount++;
        }
      }
    }
    if (symbolCount >= MAX_SYMBOLS_PER_CHUNK) {
      break;
    }
  }
  return Array.from(symbolWords);
}

// src/indexing/indexer.js
import pLimit2 from "p-limit";

// src/indexing/worker-pool.js
import path8 from "path";
import fs8 from "fs";
import os from "os";
import { Worker } from "worker_threads";
import { fileURLToPath as fileURLToPath2 } from "url";
var __dirname2 = path8.dirname(fileURLToPath2(import.meta.url));
function findWorkerPath() {
  const candidates = [
    // Source: when running from src/indexing/worker-pool.js
    path8.join(__dirname2, "../embedding/worker.js"),
    // Bundled: worker might be in same directory as bundle
    path8.join(__dirname2, "worker.js"),
    // Bundled: worker might be relative to dist
    path8.join(__dirname2, "embedding", "worker.js")
  ];
  for (const candidate of candidates) {
    if (fs8.existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}
var WorkerPool = class {
  /**
   * @param {Object} config - Configuration object
   * @param {string} config.embeddingModel - Model name for workers
   * @param {string|number} config.workerThreads - 'auto' or number of workers
   * @param {string} [config.device] - Device type (cpu, cuda, etc.)
   * @param {boolean} [config.verbose] - Enable verbose logging
   */
  constructor(config3) {
    this.config = config3;
    this.workers = [];
    this.workerReady = [];
    this._initialized = false;
  }
  /**
   * Check if worker pool is available and has active workers
   * @returns {boolean}
   */
  get isAvailable() {
    return this._initialized && this.workers.length > 0;
  }
  /**
   * Get the number of active workers
   * @returns {number}
   */
  get workerCount() {
    return this.workers.length;
  }
  /**
   * Initialize worker thread pool for parallel embedding.
   * Skips initialization when GPU is active or single CPU.
   * @returns {Promise<void>}
   */
  async initialize() {
    if (this.config.device && this.config.device !== "cpu") {
      indexerLog.info(`GPU mode (${this.config.device}) - using main thread embedder`);
      this._initialized = true;
      return;
    }
    const numWorkers = this.config.workerThreads === "auto" ? Math.max(1, os.cpus().length - 1) : this.config.workerThreads || 1;
    if (numWorkers <= 1) {
      indexerLog.info("Single-threaded mode (1 CPU detected)");
      this._initialized = true;
      return;
    }
    const workerPath = findWorkerPath();
    if (!workerPath) {
      indexerLog.info("Worker file not found, falling back to single-threaded mode");
      this._initialized = true;
      return;
    }
    if (this.config.verbose) {
      indexerLog.info(`Worker config: workerThreads=${this.config.workerThreads}, resolved to ${numWorkers}`);
      indexerLog.info(`Worker path: ${workerPath}`);
    }
    indexerLog.info(`Initializing ${numWorkers} worker threads...`);
    for (let i = 0; i < numWorkers; i++) {
      try {
        const worker = new Worker(workerPath, {
          workerData: {
            embeddingModel: this.config.embeddingModel,
            dtype: this.config.dtype,
            verbose: this.config.verbose
          }
        });
        const readyPromise = new Promise((resolve, reject) => {
          const timeout = setTimeout(() => reject(new Error("Worker init timeout")), WORKER_INIT_TIMEOUT_MS);
          worker.once("message", (msg) => {
            clearTimeout(timeout);
            if (msg.type === "ready") {
              resolve(worker);
            } else if (msg.type === "error") {
              reject(new Error(msg.error));
            }
          });
          worker.once("error", (err) => {
            clearTimeout(timeout);
            reject(err);
          });
        });
        this.workers.push(worker);
        this.workerReady.push(readyPromise);
      } catch (err) {
        indexerLog.info(`Failed to create worker ${i}: ${err.message}`);
      }
    }
    try {
      await Promise.all(this.workerReady);
      indexerLog.info(`${this.workers.length} workers ready`);
      if (this.config.verbose) {
        indexerLog.info(`Each worker loaded model: ${this.config.embeddingModel}`);
      }
      this._initialized = true;
    } catch (err) {
      indexerLog.info(`Worker initialization failed: ${err.message}, falling back to single-threaded`);
      this.terminate();
    }
  }
  /**
   * Terminate all worker threads and clean up resources.
   */
  terminate() {
    for (const worker of this.workers) {
      worker.postMessage({ type: "shutdown" });
    }
    this.workers = [];
    this.workerReady = [];
    this._initialized = false;
  }
  /**
   * Process chunks using worker thread pool with timeout and error recovery.
   * Returns structured results with success/failure tracking.
   * 
   * @param {Array<Object>} allChunks - Chunks to process
   * @param {Object} processor - Fallback processor for failed batches
   * @returns {Promise<Array<Object>>} Processed results
   */
  async processChunks(allChunks, processor2) {
    if (this.workers.length === 0) {
      return processor2.processChunks(allChunks);
    }
    const results = [];
    const chunkSize = Math.ceil(allChunks.length / this.workers.length);
    const workerPromises = [];
    if (this.config.verbose) {
      indexerLog.info(`Distributing ${allChunks.length} chunks across ${this.workers.length} workers (~${chunkSize} chunks each)`);
    }
    for (let i = 0; i < this.workers.length; i++) {
      const workerChunks = allChunks.slice(i * chunkSize, (i + 1) * chunkSize);
      if (workerChunks.length === 0) continue;
      if (this.config.verbose) {
        indexerLog.info(`Worker ${i}: processing ${workerChunks.length} chunks`);
      }
      const promise = this._processWorkerBatch(i, workerChunks);
      workerPromises.push(promise);
    }
    const workerResults = await Promise.all(workerPromises);
    const failedChunks = [];
    for (let i = 0; i < workerResults.length; i++) {
      const result = workerResults[i];
      if (!result.failed && result.results.length > 0) {
        results.push(...result.results);
      } else if (result.failed && result.chunks && result.chunks.length > 0) {
        failedChunks.push(...result.chunks);
        if (result.error) {
          indexerLog.debug(`Worker batch ${i} failed: ${result.error}`);
        }
      }
    }
    if (failedChunks.length > 0) {
      indexerLog.info(`Retrying ${failedChunks.length} chunks with processor fallback...`);
      const retryResults = await processor2.processChunks(failedChunks);
      results.push(...retryResults);
    }
    return results;
  }
  /**
   * Process a batch of chunks on a single worker with timeout handling.
   * @private
   * @param {number} workerIndex - Index of the worker
   * @param {Array<Object>} workerChunks - Chunks to process
   * @returns {Promise<Object>} Structured result with success/failure info
   */
  _processWorkerBatch(workerIndex, workerChunks) {
    return new Promise((resolve) => {
      const worker = this.workers[workerIndex];
      const batchId = `batch-${workerIndex}-${Date.now()}`;
      let cleanedUp = false;
      const cleanup = () => {
        if (cleanedUp) return;
        cleanedUp = true;
        clearTimeout(timeout);
        worker.off("message", handler);
        worker.off("error", errorHandler);
      };
      const timeout = setTimeout(() => {
        cleanup();
        indexerLog.info(`Worker ${workerIndex} timed out, falling back to single-threaded for this batch`);
        resolve({ results: [], failed: true, error: "timeout", chunks: workerChunks });
      }, WORKER_BATCH_TIMEOUT_MS);
      const handler = (msg) => {
        if (msg.batchId === batchId) {
          cleanup();
          if (msg.type === "results") {
            resolve({ results: msg.results, failed: false, error: null, chunks: workerChunks });
          } else if (msg.type === "error") {
            indexerLog.info(`Worker ${workerIndex} error: ${msg.error}`);
            resolve({ results: [], failed: true, error: msg.error, chunks: workerChunks });
          }
        }
      };
      const errorHandler = (err) => {
        cleanup();
        indexerLog.info(`Worker ${workerIndex} crashed: ${err.message}`);
        resolve({ results: [], failed: true, error: err.message, chunks: workerChunks });
      };
      worker.once("error", errorHandler);
      worker.on("message", handler);
      worker.postMessage({ type: "process", chunks: workerChunks, batchId });
    });
  }
};

// src/indexing/file-discovery.js
import { fdir } from "fdir";
import fs9 from "fs/promises";
import path9 from "path";
import ignore from "ignore";
var FileDiscovery = class {
  /**
   * @param {Object} config - Configuration object
   * @param {string} config.searchDirectory - Root directory to search
   * @param {Array<string>} config.fileExtensions - File extensions to include
   * @param {Array<string>} config.excludePatterns - Gitignore-style exclude patterns
   * @param {boolean} [config.verbose] - Enable verbose logging
   */
  constructor(config3) {
    this.config = config3;
    this.ig = null;
    this.extensions = null;
    this.excludeDirs = null;
  }
  /**
   * Load and compile ignore patterns including .gitignore.
   * @returns {Promise<void>}
   */
  async loadIgnorePatterns() {
    this.extensions = new Set(this.config.fileExtensions.map((ext) => `.${ext}`));
    this.ig = ignore();
    this.ig.add(this.config.excludePatterns);
    this.ig.add(".workspace-semantic-index-cache/");
    try {
      const gitignorePath = path9.join(this.config.searchDirectory, ".gitignore");
      const gitignoreContent = await fs9.readFile(gitignorePath, "utf-8");
      this.ig.add(gitignoreContent);
      if (this.config.verbose) {
        indexerLog.info("Loaded .gitignore patterns");
      }
    } catch {
    }
    if (this.config.verbose) {
      indexerLog.info(`Using ${this.config.excludePatterns.length + 1} exclude patterns`);
    }
    this.excludeDirs = /* @__PURE__ */ new Set([
      "node_modules",
      ".git",
      ".next",
      "dist",
      "build",
      ".cache",
      ".workspace-semantic-index-cache",
      ".turbo",
      ".pnpm-store",
      "__pycache__",
      "venv",
      ".venv",
      "target",
      "bin",
      "obj",
      "out",
      "coverage",
      ".idea",
      ".vscode",
      ".vs",
      "vendor",
      "bower_components"
    ]);
    for (const pattern of this.config.excludePatterns) {
      const match = pattern.match(/^([^/*]+)\/?$/);
      if (match) {
        this.excludeDirs.add(match[1]);
      }
    }
  }
  /**
   * Check if a path should be ignored.
   * @param {string} relativePath - Path relative to search directory
   * @returns {boolean} True if path should be ignored
   */
  isIgnored(relativePath) {
    return this.ig ? this.ig.ignores(relativePath) : false;
  }
  /**
   * Discover all files matching the configured criteria.
   * Uses fdir for fast directory crawling with early directory exclusion.
   * 
   * @returns {Promise<Array<string>>} Array of absolute file paths
   */
  async discover() {
    const startTime = Date.now();
    if (!this.ig) {
      await this.loadIgnorePatterns();
    }
    const api = new fdir().withFullPaths().exclude((dirName) => this.excludeDirs.has(dirName)).filter((filePath) => {
      if (!this.extensions.has(path9.extname(filePath))) {
        return false;
      }
      const relativePath = path9.relative(this.config.searchDirectory, filePath);
      return !this.ig.ignores(relativePath);
    }).crawl(this.config.searchDirectory);
    const files = await api.withPromise();
    indexerLog.info(`File discovery: ${files.length} files in ${Date.now() - startTime}ms`);
    return files;
  }
};

// src/indexing/file-change-detector.js
import fs10 from "fs/promises";
import pLimit from "p-limit";

// src/utils/hash.js
import crypto from "crypto";
function hashContent(content) {
  return crypto.createHash("sha256").update(content).digest("hex");
}

// src/indexing/file-change-detector.js
var FILE_HANDLE_CONCURRENCY = 50;
var FileChangeDetector = class {
  /**
   * @param {Object} cache - Cache instance with getFileHash/setFileHash methods
   * @param {Object} config - Configuration object
   * @param {number} config.maxFileSize - Maximum file size to process
   * @param {boolean} [config.verbose] - Enable verbose logging
   */
  constructor(cache2, config3) {
    this.cache = cache2;
    this.config = config3;
  }
  /**
   * Check if a single file has changed using two-phase hash strategy.
   * Security: Uses file handle to prevent TOCTOU race condition (CWE-367)
   * 
   * @param {string} file - Absolute file path
   * @returns {Promise<Object|null>} File info if changed, null if unchanged
   */
  async checkFile(file) {
    let handle = null;
    try {
      handle = await fs10.open(file, "r");
      const stats = await handle.stat();
      if (stats.isDirectory()) {
        return null;
      }
      if (stats.size > this.config.maxFileSize) {
        return null;
      }
      const quickHash = `${stats.mtimeMs}:${stats.size}`;
      const cachedHash = this.cache.getFileHash(file);
      if (cachedHash && cachedHash.startsWith(quickHash + ":")) {
        return null;
      }
      const buffer = await handle.readFile("utf-8");
      const contentHash = hashContent(buffer);
      const fullHash = `${quickHash}:${contentHash}`;
      if (cachedHash) {
        const cachedContentHash = cachedHash.split(":")[2];
        if (cachedContentHash === contentHash) {
          this.cache.setFileHash(file, fullHash);
          return null;
        }
      }
      return { file, content: buffer, hash: fullHash };
    } catch {
      return null;
    } finally {
      if (handle) {
        await handle.close().catch(() => {
        });
      }
    }
  }
  /**
   * Update the hash for a file in the cache.
   * 
   * @param {string} file - Absolute file path
   * @param {string} hash - Hash to store
   */
  updateHash(file, hash) {
    this.cache.setFileHash(file, hash);
  }
  /**
   * Batch update hashes after successful indexing.
   * @param {Map<string, string>} fileHashMap - Map of file paths to hashes
   */
  updateHashes(fileHashMap) {
    for (const [file, hash] of fileHashMap) {
      this.cache.setFileHash(file, hash);
    }
  }
  /**
   * Delete a file's hash tracking.
   * @param {string} file - File path to remove
   */
  deleteHash(file) {
    this.cache.deleteFileHash(file);
  }
  /**
   * Clear all tracked hashes (for force reindex).
   */
  clearAll() {
    this.cache.fileHashes = /* @__PURE__ */ new Map();
  }
  /**
   * Get all tracked file paths.
   * @returns {string[]} Array of tracked file paths
   */
  getTrackedFiles() {
    return Array.from(this.cache.fileHashes.keys());
  }
  /**
   * Filter a list of files to only those that have changed.
   * Uses batch processing for efficiency with large file sets.
   * Security: Uses file handles to prevent TOCTOU race conditions (CWE-367)
   * 
   * @param {Array<string>} files - Array of file paths to check
   * @returns {Promise<Array<Object>>} Array of changed files with content and hash
   */
  async filterChanged(files) {
    const startTime = Date.now();
    const filesToProcess = [];
    const skippedCount = { unchanged: 0, tooLarge: 0, error: 0, quickSkip: 0 };
    const limit = pLimit(FILE_HANDLE_CONCURRENCY);
    for (let i = 0; i < files.length; i += HASH_BATCH_SIZE) {
      const batch = files.slice(i, i + HASH_BATCH_SIZE);
      const results = await Promise.all(
        batch.map((file) => limit(async () => {
          let handle = null;
          try {
            handle = await fs10.open(file, "r");
            const stats = await handle.stat();
            if (stats.isDirectory()) {
              return null;
            }
            if (stats.size > this.config.maxFileSize) {
              skippedCount.tooLarge++;
              return null;
            }
            const quickHash = `${stats.mtimeMs}:${stats.size}`;
            const cachedHash = this.cache.getFileHash(file);
            if (cachedHash && cachedHash.startsWith(quickHash + ":")) {
              skippedCount.quickSkip++;
              return null;
            }
            const content = await handle.readFile("utf-8");
            const contentHash = hashContent(content);
            const fullHash = `${quickHash}:${contentHash}`;
            if (cachedHash) {
              const cachedContentHash = cachedHash.split(":")[2];
              if (cachedContentHash === contentHash) {
                this.cache.setFileHash(file, fullHash);
                skippedCount.unchanged++;
                return null;
              }
            }
            return { file, content, hash: fullHash };
          } catch {
            skippedCount.error++;
            return null;
          } finally {
            if (handle) {
              await handle.close().catch(() => {
              });
            }
          }
        }))
      );
      for (const result of results) {
        if (result) filesToProcess.push(result);
      }
    }
    const totalSkipped = skippedCount.quickSkip + skippedCount.unchanged;
    indexerLog.info(`Pre-filter: ${filesToProcess.length} changed, ${totalSkipped} unchanged (${skippedCount.quickSkip} quick, ${skippedCount.unchanged} content-match), ${skippedCount.tooLarge} too large, ${skippedCount.error} errors (${Date.now() - startTime}ms)`);
    return filesToProcess;
  }
};

// src/indexing/file-watcher.js
import watcher from "@parcel/watcher";
import path10 from "path";
import ignore2 from "ignore";
var FileWatcher = class {
  /** @type {AbortController|null} */
  #abortController = null;
  /**
   * @param {Object} config - Configuration object
   * @param {string} config.searchDirectory - Directory to watch
   * @param {Array<string>} config.fileExtensions - Extensions to watch
   * @param {Array<string>} [config.excludePatterns] - Patterns to exclude
   * @param {boolean} [config.verbose] - Enable verbose logging
   */
  constructor(config3) {
    this.config = config3;
    this._subscription = null;
    this._active = false;
    this._error = null;
    this._pendingEvents = /* @__PURE__ */ new Map();
    this._validExtensions = new Set(config3.fileExtensions.map((ext) => `.${ext}`));
    this._ig = ignore2().add(config3.excludePatterns || []);
  }
  /**
   * Check if the watcher is currently active.
   * @returns {boolean}
   */
  get isActive() {
    return this._active;
  }
  /**
   * Get the last error that occurred, if any.
   * @returns {string|null}
   */
  get lastError() {
    return this._error;
  }
  /**
   * Start watching for file changes.
   * 
   * @param {Object} handlers - Event handlers
   * @param {Function} handlers.onFileChange - Called when file is created/updated (filePath, eventType)
   * @param {Function} handlers.onFileDelete - Called when file is deleted (filePath)
   * @param {Function} [handlers.shouldSkip] - Optional predicate to skip events (returns boolean)
   * @returns {Promise<void>}
   */
  async start(handlers) {
    const { onFileChange, onFileDelete, shouldSkip } = handlers;
    this.#abortController = new AbortController();
    const { signal } = this.#abortController;
    const handleFileChange = (filePath, eventType) => {
      if (this._pendingEvents.has(filePath)) {
        clearTimeout(this._pendingEvents.get(filePath));
      }
      this._pendingEvents.set(filePath, setTimeout(async () => {
        this._pendingEvents.delete(filePath);
        if (signal.aborted) return;
        if (shouldSkip && shouldSkip()) {
          if (this.config.verbose) {
            const relativePath2 = path10.relative(this.config.searchDirectory, filePath);
            indexerLog.debug(`Skipping file change during indexAll: ${relativePath2}`);
          }
          return;
        }
        const relativePath = path10.relative(this.config.searchDirectory, filePath);
        indexerLog.info(`File ${eventType}: ${relativePath}`);
        await onFileChange(filePath);
      }, 300));
    };
    try {
      const subscription = await watcher.subscribe(
        this.config.searchDirectory,
        (err, events) => {
          if (err) {
            this._error = err.message;
            indexerLog.error(`File watcher error: ${err.message}`);
            return;
          }
          for (const event of events) {
            const filePath = event.path;
            const ext = path10.extname(filePath);
            if (!this._validExtensions.has(ext)) continue;
            const relativePath = path10.relative(this.config.searchDirectory, filePath);
            if (this._ig.ignores(relativePath)) continue;
            if (event.type === "create" || event.type === "update") {
              handleFileChange(filePath, event.type === "create" ? "added" : "changed");
            } else if (event.type === "delete") {
              indexerLog.info(`File deleted: ${relativePath}`);
              onFileDelete(filePath);
            }
          }
        },
        {
          // Ignore patterns as globs
          ignore: this.config.excludePatterns || []
        }
      );
      this._subscription = subscription;
      this._active = true;
      this._error = null;
      indexerLog.info("File watcher enabled for incremental indexing");
    } catch (err) {
      this._active = false;
      this._error = err.message;
      indexerLog.error(`Failed to start file watcher: ${err.message}`);
    }
  }
  /**
   * Stop watching for file changes and clean up resources.
   * @returns {Promise<void>}
   */
  async stop() {
    if (this.#abortController) {
      this.#abortController.abort();
      this.#abortController = null;
    }
    for (const timeout of this._pendingEvents.values()) {
      clearTimeout(timeout);
    }
    this._pendingEvents.clear();
    if (this._subscription) {
      try {
        await this._subscription.unsubscribe();
      } catch (err) {
        indexerLog.error(`Error stopping file watcher: ${err.message}`);
      }
      this._subscription = null;
    }
    this._active = false;
    indexerLog.info("File watcher stopped");
  }
};

// src/indexing/progress-reporter.js
var ProgressReporter = class {
  /**
   * @param {Object} [server] - MCP server instance (optional)
   */
  constructor(server2 = null) {
    this._server = server2;
  }
  /**
   * Set or update the MCP server instance.
   * @param {Object} server - MCP server instance
   */
  setServer(server2) {
    this._server = server2;
  }
  /**
   * Get the current server instance.
   * @returns {Object|null}
   */
  get server() {
    return this._server;
  }
  /**
   * Send a progress notification to connected MCP clients.
   * Silently ignores errors if client doesn't support progress notifications.
   * 
   * @param {number} progress - Current progress value
   * @param {number} total - Total progress value (for percentage calculation)
   * @param {string} message - Human-readable progress message
   */
  send(progress, total, message) {
    if (this._server) {
      try {
        this._server.sendNotification("notifications/progress", {
          progressToken: "indexing",
          progress,
          total,
          message
        });
      } catch {
      }
    }
  }
  /**
   * Send a completion notification (100% progress).
   * 
   * @param {string} message - Completion message
   */
  complete(message) {
    this.send(100, 100, message);
  }
  /**
   * Send a discovery phase progress update.
   * 
   * @param {number} fileCount - Number of files discovered
   */
  sendDiscoveryComplete(fileCount) {
    this.send(5, 100, `Discovered ${fileCount} files`);
  }
  /**
   * Send a filtering phase progress update.
   * 
   * @param {number} changedCount - Number of changed files to process
   */
  sendFilteringComplete(changedCount) {
    this.send(10, 100, `Processing ${changedCount} changed files`);
  }
  /**
   * Send an indexing progress update.
   * 
   * @param {number} processed - Files processed so far
   * @param {number} total - Total files to process
   */
  sendIndexingProgress(processed, total) {
    const progressPercent = Math.floor(10 + processed / total * 85);
    this.send(progressPercent, 100, `Indexed ${processed}/${total} files`);
  }
};

// src/indexing/indexer.js
var CHUNK_CONCURRENCY = 8;
var CodebaseIndexer = class {
  /** @type {AbortController|null} */
  #abortController = null;
  /**
   * @param {Object} processor - EmbeddingProcessor instance
   * @param {Object} cache - Cache instance
   * @param {Object} config - Configuration object
   * @param {Object} [server] - MCP server instance (optional)
   */
  constructor(processor2, cache2, config3, server2 = null) {
    this.processor = processor2;
    this.cache = cache2;
    this.config = config3;
    this.isIndexing = false;
    this.workersInitialized = false;
    this.keepWorkersAlive = config3.keepWorkersAlive !== false;
    this.workerPool = new WorkerPool(config3);
    this.fileDiscovery = new FileDiscovery(config3);
    this.changeDetector = new FileChangeDetector(cache2, config3);
    this.fileWatcher = new FileWatcher(config3);
    this.progressReporter = new ProgressReporter(server2);
    this.watcher = null;
    this.workers = [];
    this.workerReady = [];
  }
  /**
   * Check watcher active status.
   * @returns {boolean}
   */
  get watcherActive() {
    return this.fileWatcher.isActive;
  }
  /**
   * Get watcher error.
   * @returns {string|null}
   */
  get watcherError() {
    return this.fileWatcher.lastError;
  }
  /**
   * Abort the current indexing operation.
   * @returns {void}
   */
  abort() {
    if (this.#abortController) {
      this.#abortController.abort();
      indexerLog.info("Indexing aborted by user");
    }
  }
  /**
   * Check if indexing was aborted.
   * @private
   * @throws {Error} If indexing was aborted
   */
  #checkAborted() {
    if (this.#abortController?.signal.aborted) {
      throw new Error("Indexing aborted");
    }
  }
  /**
   * Initialize worker thread pool for parallel embedding.
   * @returns {Promise<void>}
   */
  async initializeWorkers() {
    await this.workerPool.initialize();
    this.workers = this.workerPool.workers;
    this.workerReady = this.workerPool.workerReady;
  }
  /**
   * Terminate all worker threads.
   */
  terminateWorkers() {
    this.workerPool.terminate();
    this.workers = [];
    this.workerReady = [];
    this.workersInitialized = false;
  }
  /**
   * Initialize workers lazily (only once unless terminated).
   * @returns {Promise<void>}
   */
  async initializeWorkersOnce() {
    if (this.workersInitialized) return;
    await this.initializeWorkers();
    this.workersInitialized = true;
  }
  /**
   * Gracefully shutdown the indexer and all resources.
   * @returns {Promise<void>}
   */
  async shutdown() {
    indexerLog.info("Indexer: shutting down...");
    if (this.workersInitialized) {
      this.terminateWorkers();
    }
    if (this.fileWatcher) {
      this.fileWatcher.stop();
      this.fileWatcher = null;
    }
    if (this.watcher) {
      this.watcher = null;
    }
    if (this.cache) {
      await this.cache.shutdown();
    }
    indexerLog.info("Indexer: shutdown complete");
  }
  /**
   * Ensure the embedding processor is ready.
   * @returns {Promise<void>}
   */
  async ensureProcessorReady() {
    if (this.processor?.initialized) return;
    if (this.processor && !this.processor.initialized) {
      const startTime = Date.now();
      await this.processor.initialize();
      if (this.config.verbose) {
        indexerLog.info(`Processor initialized in ${Date.now() - startTime}ms`);
      }
    }
  }
  /**
   * Index a single file.
   * @param {string} file - Absolute file path
   * @returns {Promise<number>} Number of chunks added
   */
  async indexFile(file) {
    const fileName = path11.basename(file);
    try {
      const fileInfo = await this.changeDetector.checkFile(file);
      if (!fileInfo) {
        if (this.config.verbose) {
          indexerLog.info(`Skipped ${fileName} (unchanged or too large)`);
        }
        return 0;
      }
      const { content, hash } = fileInfo;
      this.cache.removeFileFromStore(file);
      const chunks = await smartChunk(content, file, this.config);
      let addedChunks = 0;
      if (chunks.length > 1 && this.processor.supportsBatching()) {
        try {
          const results = await this.processor.processChunks(chunks.map((c) => ({
            text: c.text,
            file,
            startLine: c.startLine,
            endLine: c.endLine
          })));
          const ext = path11.extname(file).slice(1);
          for (const result of results) {
            if (result.success) {
              this.cache.addToStore({
                file,
                startLine: result.startLine,
                endLine: result.endLine,
                content: result.content,
                vector: result.vector,
                norm: result.norm,
                symbols: extractSymbols(result.content, ext)
              });
              addedChunks++;
            } else {
              indexerLog.warn(`Failed to embed chunk in ${fileName}:`, result.error);
            }
          }
        } catch (batchError) {
          indexerLog.warn(`Batch failed for ${fileName}:`, batchError.message);
        }
      } else {
        const ext = path11.extname(file).slice(1);
        for (const chunk of chunks) {
          try {
            const { vector, norm } = await this.processor.embedSingle(chunk.text);
            this.cache.addToStore({
              file,
              startLine: chunk.startLine,
              endLine: chunk.endLine,
              content: chunk.text,
              vector,
              norm,
              symbols: extractSymbols(chunk.text, ext)
            });
            addedChunks++;
          } catch (embeddingError) {
            indexerLog.warn(`Failed to embed chunk in ${fileName}:`, embeddingError.message);
          }
        }
      }
      this.cache.setFileHash(file, hash);
      if (this.config.verbose) {
        indexerLog.info(`Completed ${fileName} (${addedChunks} chunks)`);
      }
      return addedChunks;
    } catch (error) {
      indexerLog.error(`Error indexing ${fileName}:`, error);
      return 0;
    }
  }
  /**
   * Index all files in the configured directory.
   * @param {boolean} [force=false] - Force reindex even if unchanged
   * @returns {Promise<Object>} Indexing result
   */
  async indexAll(force = false) {
    const preCheck = await this._preIndexChecks(force);
    if (preCheck.skip) return preCheck.result;
    this.#abortController = new AbortController();
    const startTime = Date.now();
    try {
      const files = await this._discoverFiles();
      if (files.length === 0) {
        return this._buildResult(0, 0, 0, 0, startTime, "No files found");
      }
      const { toProcess, unchanged, skipped } = await this._detectFileChanges(files, force);
      if (toProcess.length === 0) {
        await this.cache.save();
        return this._buildResult(0, unchanged, skipped, 0, startTime, "All files up to date");
      }
      this.#checkAborted();
      const { adaptiveBatchSize, useWorkers } = await this._setupProcessingMode(files.length);
      const { totalChunks, processedFiles } = await this._processFileBatches(
        toProcess,
        adaptiveBatchSize,
        useWorkers
      );
      this.#checkAborted();
      await this._postProcess(startTime, totalChunks, useWorkers);
      return this._buildResult(processedFiles, unchanged, skipped, totalChunks, startTime);
    } catch (error) {
      if (error.message === "Indexing aborted") {
        indexerLog.info("Indexing was aborted, partial results may exist");
        return {
          skipped: false,
          aborted: true,
          message: "Indexing aborted by user"
        };
      }
      throw error;
    } finally {
      this.isIndexing = false;
      this.#abortController = null;
    }
  }
  /**
   * Pre-flight checks before indexing.
   * @private
   * @param {boolean} force - Force reindex flag
   * @returns {Promise<{skip: boolean, result?: Object}>}
   */
  async _preIndexChecks(force) {
    if (this.isIndexing) {
      indexerLog.warn("Indexing already in progress, skipping concurrent request");
      return { skip: true, result: { skipped: true, reason: "Indexing already in progress" } };
    }
    this.isIndexing = true;
    if (force) {
      indexerLog.info("Force reindex requested: clearing cache");
      this.cache.setVectorStore([]);
      this.changeDetector.clearAll();
    }
    indexerLog.info(`Starting optimized indexing in ${this.config.searchDirectory}...`);
    resetChunkingStats();
    return { skip: false };
  }
  /**
   * Discover all indexable files.
   * @private
   * @returns {Promise<string[]>}
   */
  async _discoverFiles() {
    const processorReadyPromise = this.ensureProcessorReady();
    const files = await this.fileDiscovery.discover();
    await processorReadyPromise;
    if (files.length === 0) {
      indexerLog.warn("No files found to index");
      this.progressReporter.complete("No files found to index");
      return [];
    }
    this.progressReporter.sendDiscoveryComplete(files.length);
    const extensions = [...new Set(files.map((f) => path11.extname(f).slice(1).toLowerCase()))];
    await treeSitterPool.prefetchGrammarsForExtensions(extensions);
    return files;
  }
  /**
   * Detect which files need processing.
   * @private
   * @param {string[]} files - All discovered files
   * @param {boolean} force - Force reindex flag
   * @returns {Promise<{toProcess: Object[], unchanged: number, skipped: number}>}
   */
  async _detectFileChanges(files, force) {
    if (!force) {
      this._pruneDeletedFiles(files);
    }
    const toProcess = await this.changeDetector.filterChanged(files);
    const unchanged = files.length - toProcess.length;
    if (toProcess.length === 0) {
      indexerLog.info("All files unchanged, nothing to index");
      this.progressReporter.complete("All files up to date");
    } else {
      this.progressReporter.sendFilteringComplete(toProcess.length);
    }
    return { toProcess, unchanged, skipped: 0 };
  }
  /**
   * Process files in batches (renamed from _processFiles to avoid conflict).
   * @private
   * @param {Object[]} filesToProcess - Files to process
   * @param {number} batchSize - Batch size
   * @param {boolean} useWorkers - Whether to use worker threads
   * @returns {Promise<{totalChunks: number, processedFiles: number}>}
   */
  async _processFileBatches(filesToProcess, batchSize, useWorkers) {
    return this._processFiles(filesToProcess, batchSize, useWorkers);
  }
  /**
   * Post-processing after indexing.
   * @private
   * @param {number} startTime - Start timestamp
   * @param {number} totalChunks - Total chunks created
   * @param {boolean} useWorkers - Whether workers were used
   */
  async _postProcess(startTime, totalChunks, useWorkers) {
    if (useWorkers && !this.keepWorkersAlive) {
      this.terminateWorkers();
    }
    const totalTime = ((Date.now() - startTime) / 1e3).toFixed(1);
    this.progressReporter.send(100, 100, `Complete: ${totalChunks} chunks in ${totalTime}s`);
    this._logChunkingStats();
    await this.cache.save();
  }
  /**
   * Build the result object.
   * @private
   * @param {number} processed - Number of files processed
   * @param {number} unchanged - Number of unchanged files
   * @param {number} skipped - Number of skipped files
   * @param {number} chunksCreated - Number of chunks created in this run
   * @param {number} startTime - Start timestamp
   * @param {string} [message] - Optional message
   * @returns {Object}
   */
  _buildResult(processed, unchanged, skipped, chunksCreated, startTime, message) {
    const vectorStore = this.cache.getVectorStore();
    const totalTime = ((Date.now() - startTime) / 1e3).toFixed(1);
    const activeVectors = vectorStore.filter((v) => v !== null);
    const totalFiles = new Set(activeVectors.map((v) => v.file)).size;
    const totalChunks = activeVectors.length;
    return {
      skipped: false,
      filesProcessed: processed,
      chunksCreated,
      totalFiles,
      totalChunks,
      duration: totalTime,
      message: message || `Indexed ${processed} files (${chunksCreated} chunks) in ${totalTime}s`
    };
  }
  /**
   * Set up file watcher for incremental indexing.
   */
  setupFileWatcher() {
    if (!this.config.watchFiles) return;
    this.pendingFileEvents = /* @__PURE__ */ new Map();
    this.fileWatcher.start({
      onFileChange: async (filePath) => {
        await this.indexFile(filePath);
        this.cache.saveDebounced(2e3);
      },
      onFileDelete: (filePath) => {
        this.cache.removeFileFromStore(filePath);
        this.changeDetector.deleteHash(filePath);
        this.cache.saveDebounced(2e3);
      },
      shouldSkip: () => this.isIndexing
    }).then(() => {
      this.watcher = this.fileWatcher._subscription;
    });
  }
  /**
   * Prune deleted/excluded files from cache.
   * @private
   */
  _pruneDeletedFiles(currentFiles) {
    const currentFilesSet = new Set(currentFiles);
    const cachedFiles = this.changeDetector.getTrackedFiles();
    let prunedCount = 0;
    for (const cachedFile of cachedFiles) {
      if (!currentFilesSet.has(cachedFile)) {
        this.cache.removeFileFromStore(cachedFile);
        this.changeDetector.deleteHash(cachedFile);
        prunedCount++;
      }
    }
    if (prunedCount > 0 && this.config.verbose) {
      indexerLog.info(`Pruned ${prunedCount} deleted/excluded files from index`);
    }
  }
  /**
   * Determine processing mode (GPU/workers/single-threaded).
   * @private
   */
  async _setupProcessingMode(totalFiles) {
    const configBatchSize = this.config.fileProcessingBatchSize || this.config.batchSize || 100;
    const adaptiveBatchSize = totalFiles > 1e4 ? 512 : totalFiles > 1e3 ? 256 : configBatchSize;
    const isGpuMode = this.config.device && this.config.device !== "cpu";
    const deviceIsSafe = isWorkerCompatible(this.config.device || "cpu");
    const onnxThreading = this.config.numThreads !== void 0 && this.config.numThreads !== 1;
    const useWorkers = deviceIsSafe && !onnxThreading && os2.cpus().length > 1 && (this.config.workerThreads === "auto" || this.config.workerThreads > 1);
    if (isGpuMode) {
      indexerLog.info(`GPU mode (${this.config.device}) - using batched processor`);
    } else if (useWorkers) {
      await this.initializeWorkersOnce();
      indexerLog.info(`Multi-threaded mode: ${this.workerPool.workerCount} workers active`);
    } else if (onnxThreading) {
      indexerLog.info(`ONNX threading mode (${this.config.numThreads === 0 ? "auto" : this.config.numThreads} threads)`);
    } else {
      indexerLog.info(`Single-threaded mode`);
    }
    return { adaptiveBatchSize, useWorkers };
  }
  /**
   * Process files in batches.
   * @private
   */
  async _processFiles(filesToProcess, batchSize, useWorkers) {
    let totalChunks = 0;
    let processedFiles = 0;
    let discoveredChunks = 0;
    const progress = new ProgressBar("Indexer", { debounceMs: 500 });
    progress.start({
      totalFiles: filesToProcess.length,
      totalChunks: 0,
      filesProcessed: 0,
      chunksProcessed: 0,
      currentFile: "Starting..."
    });
    indexerLog.info(`Processing ${filesToProcess.length} files (batch size: ${batchSize})`);
    for (let i = 0; i < filesToProcess.length; i += batchSize) {
      this.#checkAborted();
      const batch = filesToProcess.slice(i, i + batchSize);
      const allChunks = await this._chunkBatch(batch);
      discoveredChunks = Math.max(discoveredChunks, progress.chunksProcessed + allChunks.length);
      let results;
      if (useWorkers && this.workerPool.isAvailable) {
        results = await this.workerPool.processChunks(allChunks, this.processor);
      } else {
        results = await this.processor.processChunks(allChunks);
      }
      totalChunks += this._storeResults(results, allChunks);
      processedFiles += batch.length;
      discoveredChunks = Math.max(discoveredChunks, totalChunks);
      progress.update({
        filesProcessed: processedFiles,
        chunksProcessed: totalChunks,
        totalChunks: discoveredChunks,
        currentFile: "Processing..."
      });
      this.progressReporter.sendIndexingProgress(processedFiles, filesToProcess.length);
    }
    progress.update({ filesProcessed: filesToProcess.length, chunksProcessed: totalChunks, totalChunks });
    progress.render();
    progress.complete(`Indexed ${filesToProcess.length} files, ${totalChunks} chunks`);
    return { totalChunks, processedFiles };
  }
  /**
   * Generate chunks for a batch of files.
   * @private
   * @returns {Promise<Array>}
   */
  async _chunkBatch(batch) {
    for (const { file } of batch) {
      this.cache.removeFileFromStore(file);
    }
    const limit = pLimit2(CHUNK_CONCURRENCY);
    const chunkResults = await Promise.all(
      batch.map(
        ({ file, content, hash }) => limit(async () => {
          const chunks = await smartChunk(content, file, this.config);
          return chunks.map((chunk) => ({
            file,
            text: chunk.text,
            startLine: chunk.startLine,
            endLine: chunk.endLine,
            hash
          }));
        })
      )
    );
    return chunkResults.flat();
  }
  /**
   * Store embedding results in cache.
   * @private
   */
  _storeResults(results, allChunks) {
    const fileToHash = /* @__PURE__ */ new Map();
    for (const chunk of allChunks) {
      if (!fileToHash.has(chunk.file)) {
        fileToHash.set(chunk.file, chunk.hash);
      }
    }
    const fileHashes = /* @__PURE__ */ new Map();
    let storedCount = 0;
    for (const result of results) {
      if (result.success) {
        this.cache.addToStore({
          file: result.file,
          startLine: result.startLine,
          endLine: result.endLine,
          content: result.content,
          vector: result.vector,
          norm: result.norm
        });
        storedCount++;
      }
      const hash = fileToHash.get(result.file);
      if (hash) {
        fileHashes.set(result.file, hash);
      }
    }
    this.changeDetector.updateHashes(fileHashes);
    return storedCount;
  }
  /**
   * Log chunking statistics showing tree-sitter vs regex usage
   * @private
   */
  _logChunkingStats() {
    const stats = getChunkingStats();
    const total = stats.treeSitter.total + stats.regex.total;
    if (total === 0) return;
    const tsPercent = (stats.treeSitter.total / total * 100).toFixed(1);
    indexerLog.info(`Chunking stats: Tree-sitter: ${stats.treeSitter.total}/${total} files (${tsPercent}%), Regex: ${stats.regex.total}/${total}`);
    if (this.config.verbose) {
      const tsLangs = Object.entries(stats.treeSitter.byExt).map(([ext, count]) => `${ext}:${count}`).join(", ");
      if (tsLangs) {
        indexerLog.info(`[Chunking] Tree-sitter langs: ${tsLangs}`);
      }
      const regexLangs = Object.entries(stats.regex.byExt).map(([ext, count]) => `${ext}:${count}`).join(", ");
      if (regexLangs) {
        indexerLog.info(`[Chunking] Regex fallback: ${regexLangs}`);
      }
    }
  }
};

// src/search/hybrid-search.js
import path12 from "path";

// src/search/query-preprocessor.js
var CODE_ABBREVIATIONS = {
  "req": "request",
  "res": "response",
  "ctx": "context",
  "cb": "callback",
  "fn": "function",
  "arr": "array",
  "obj": "object",
  "str": "string",
  "num": "number",
  "bool": "boolean",
  "idx": "index",
  "len": "length",
  "msg": "message",
  "pwd": "password",
  "usr": "user",
  "btn": "button",
  "img": "image",
  "src": "source",
  "dest": "destination",
  "tmp": "temporary",
  "prev": "previous",
  "curr": "current",
  "cfg": "config",
  "env": "environment",
  "err": "error",
  "auth": "authentication",
  "admin": "administrator",
  "db": "database",
  "api": "interface",
  "util": "utility",
  "init": "initialize",
  "del": "delete",
  "val": "value",
  "var": "variable",
  "param": "parameter",
  "args": "arguments",
  "opts": "options",
  "props": "properties",
  "desc": "description",
  "info": "information",
  "max": "maximum",
  "min": "minimum",
  "avg": "average",
  "cnt": "count",
  "vec": "vector",
  "elem": "element",
  "attr": "attribute",
  "ref": "reference",
  "ptr": "pointer",
  "buf": "buffer",
  "fmt": "format",
  "dir": "directory",
  "ext": "extension"
};
function splitCodeIdentifiers(text) {
  return text.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2").replace(/_/g, " ").replace(/-/g, " ").toLowerCase().trim();
}
function expandAbbreviations(text) {
  const words = text.split(/\s+/);
  return words.map((word) => {
    const lower = word.toLowerCase();
    return CODE_ABBREVIATIONS[lower] || word;
  }).join(" ");
}
function preprocessQuery(query, config3 = {}) {
  let processed = query;
  processed = splitCodeIdentifiers(processed);
  processed = expandAbbreviations(processed);
  const model = config3.embeddingModel || "";
  if (model.toLowerCase().includes("e5") || model.toLowerCase().includes("bge")) {
    processed = `query: ${processed}`;
  }
  return processed;
}
var QueryIntent = {
  EXACT_NAME: "exact_name",
  // getUserById, AuthService
  CONCEPTUAL: "conceptual",
  // "authentication logic", "database queries"
  MIXED: "mixed"
  // "login function", partial identifier
};
function detectQueryIntent(query) {
  const trimmed = query.trim();
  const isCamelCase = /^[a-z]+[A-Z][a-zA-Z0-9]*$/.test(trimmed);
  const isPascalCase = /^[A-Z][a-zA-Z0-9]*$/.test(trimmed);
  const isSnakeCase = /^[a-z]+(_[a-z]+)+$/.test(trimmed);
  const isKebabCase = /^[a-z]+(-[a-z]+)+$/.test(trimmed);
  const isSingleWord = /^[a-zA-Z0-9_]+$/.test(trimmed) && !trimmed.includes(" ");
  const hasSpaces = trimmed.includes(" ");
  const wordCount = trimmed.split(/\s+/).length;
  if ((isCamelCase || isPascalCase || isSnakeCase || isKebabCase) && !hasSpaces) {
    return {
      intent: QueryIntent.EXACT_NAME,
      confidence: 0.95,
      adjustments: {
        bm25Weight: 0.7,
        // Favor keyword matching
        semanticWeight: 0.3,
        // Reduce semantic
        exactMatchBoost: 2
        // Strong exact match boost
      }
    };
  }
  if (isSingleWord && trimmed.length < 15) {
    return {
      intent: QueryIntent.MIXED,
      confidence: 0.7,
      adjustments: {
        bm25Weight: 0.5,
        semanticWeight: 0.5,
        exactMatchBoost: 1.5
      }
    };
  }
  if (hasSpaces && wordCount >= 2) {
    const hasCodeTerms = /function|class|method|variable|const|let|var|import|export/i.test(trimmed);
    if (hasCodeTerms) {
      return {
        intent: QueryIntent.MIXED,
        confidence: 0.8,
        adjustments: {
          bm25Weight: 0.4,
          semanticWeight: 0.6,
          exactMatchBoost: 1.2
        }
      };
    }
    return {
      intent: QueryIntent.CONCEPTUAL,
      confidence: 0.9,
      adjustments: {
        bm25Weight: 0.3,
        semanticWeight: 0.7,
        exactMatchBoost: 1
      }
    };
  }
  return {
    intent: QueryIntent.MIXED,
    confidence: 0.5,
    adjustments: {
      bm25Weight: 0.5,
      semanticWeight: 0.5,
      exactMatchBoost: 1.5
    }
  };
}

// src/search/bm25.js
function tokenize(text) {
  const tokens = [];
  let tokenStart = -1;
  let prevWasLower = false;
  for (let i = 0; i <= text.length; i++) {
    const code = i < text.length ? text.charCodeAt(i) : 0;
    const isLower = code >= 97 && code <= 122;
    const isUpper = code >= 65 && code <= 90;
    const isDigit = code >= 48 && code <= 57;
    const isAlNum = isLower || isUpper || isDigit;
    const isUnderscore = code === 95;
    const isHyphen = code === 45;
    const isBoundary = !isAlNum || isUpper && prevWasLower || // camelCase boundary
    isUnderscore || isHyphen;
    if (isBoundary && tokenStart >= 0) {
      const len = i - tokenStart;
      if (len >= 1) {
        tokens.push(text.slice(tokenStart, i).toLowerCase());
      }
      tokenStart = -1;
    }
    if (isAlNum && tokenStart < 0) {
      tokenStart = i;
    }
    prevWasLower = isLower;
  }
  return tokens;
}
var BM25 = class {
  /**
   * @param {number} k1 - Term frequency saturation parameter (default: BM25_K1)
   * @param {number} b - Length normalization parameter (default: BM25_B)
   */
  constructor(k1 = BM25_K1, b = BM25_B) {
    this.k1 = k1;
    this.b = b;
    this.documents = [];
    this.docFrequency = /* @__PURE__ */ new Map();
    this.indexMap = /* @__PURE__ */ new Map();
    this.stringPool = /* @__PURE__ */ new Map();
    this.avgDocLength = 0;
    this.totalDocs = 0;
  }
  /**
   * Intern a string to deduplicate memory usage
   * Common tokens like "function", "return", "const" are stored once
   * @param {string} str - String to intern
   * @returns {string} Interned string reference
   */
  _intern(str) {
    let interned = this.stringPool.get(str);
    if (!interned) {
      this.stringPool.set(str, str);
      interned = str;
    }
    return interned;
  }
  /**
   * Intern all tokens in an array
   * @param {string[]} tokens - Tokens to intern
   * @returns {string[]} Interned tokens
   */
  _internTokens(tokens) {
    for (let i = 0; i < tokens.length; i++) {
      tokens[i] = this._intern(tokens[i]);
    }
    return tokens;
  }
  /**
   * Build BM25 index from documents
   * @param {string[]} documents - Array of document texts
   */
  index(documents) {
    this.documents = [];
    this.docFrequency.clear();
    this.indexMap.clear();
    this.stringPool.clear();
    let totalLength = 0;
    for (let i = 0; i < documents.length; i++) {
      const tokens = this._internTokens(tokenize(documents[i]));
      const tokenSet = new Set(tokens);
      const tf = /* @__PURE__ */ new Map();
      for (const token of tokens) {
        tf.set(token, (tf.get(token) || 0) + 1);
      }
      const docEntry = {
        tokens,
        length: tokens.length,
        originalIndex: i,
        tokenSet,
        tf
        // Pre-computed TF map
      };
      this.indexMap.set(i, this.documents.length);
      this.documents.push(docEntry);
      totalLength += tokens.length;
      for (const token of tokenSet) {
        this.docFrequency.set(token, (this.docFrequency.get(token) || 0) + 1);
      }
    }
    this.totalDocs = documents.length;
    this.avgDocLength = totalLength / (documents.length || 1);
  }
  /**
   * Add a single document to the index incrementally
   * O(m) where m is tokens in document
   * 
   * @param {string} text - Document text
   * @param {number} originalIndex - Original index for this document
   */
  addDocument(text, originalIndex) {
    const tokens = this._internTokens(tokenize(text));
    const tokenSet = new Set(tokens);
    const tf = /* @__PURE__ */ new Map();
    for (const token of tokens) {
      tf.set(token, (tf.get(token) || 0) + 1);
    }
    const doc = {
      tokens,
      length: tokens.length,
      originalIndex,
      tokenSet,
      tf
    };
    this.indexMap.set(originalIndex, this.documents.length);
    this.documents.push(doc);
    for (const token of tokenSet) {
      this.docFrequency.set(token, (this.docFrequency.get(token) || 0) + 1);
    }
    const oldTotalTokens = this.avgDocLength * this.totalDocs;
    this.totalDocs++;
    this.avgDocLength = (oldTotalTokens + tokens.length) / this.totalDocs;
  }
  /**
   * Remove a document by its original index
   * O(m) where m is tokens in the removed document
   * 
   * @param {number} originalIndex - Original index of document to remove
   * @returns {boolean} True if document was found and removed
   */
  removeDocument(originalIndex) {
    const docIdx = this.indexMap.get(originalIndex);
    if (docIdx === void 0) return false;
    const doc = this.documents[docIdx];
    for (const token of doc.tokenSet) {
      const newCount = (this.docFrequency.get(token) || 1) - 1;
      if (newCount <= 0) {
        this.docFrequency.delete(token);
      } else {
        this.docFrequency.set(token, newCount);
      }
    }
    const oldTotalTokens = this.avgDocLength * this.totalDocs;
    this.totalDocs--;
    this.avgDocLength = this.totalDocs > 0 ? (oldTotalTokens - doc.length) / this.totalDocs : 0;
    this.documents.splice(docIdx, 1);
    this.indexMap.delete(originalIndex);
    for (let i = docIdx; i < this.documents.length; i++) {
      this.indexMap.set(this.documents[i].originalIndex, i);
    }
    return true;
  }
  /**
   * Check if a document exists in the index
   * @param {number} originalIndex - Original index to check
   * @returns {boolean} True if document exists
   */
  hasDocument(originalIndex) {
    return this.indexMap.has(originalIndex);
  }
  /**
   * Calculate IDF (Inverse Document Frequency) for a term
   * @param {string} term - The term
   * @returns {number} IDF score
   */
  idf(term) {
    const df = this.docFrequency.get(term) || 0;
    return Math.log((this.totalDocs - df + 0.5) / (df + 0.5) + 1);
  }
  /**
   * Score a document against a query
   * @param {object} doc - Document object from index
   * @param {string[]} queryTokens - Tokenized query
   * @returns {number} BM25 score
   */
  scoreDocument(doc, queryTokens) {
    let score = 0;
    const tf = doc.tf;
    for (const term of queryTokens) {
      if (!doc.tokenSet.has(term)) continue;
      const termFreq = tf.get(term) || 0;
      const docLength = doc.length;
      const idf = this.idf(term);
      const numerator = termFreq * (this.k1 + 1);
      const denominator = termFreq + this.k1 * (1 - this.b + this.b * (docLength / this.avgDocLength));
      score += idf * (numerator / denominator);
    }
    return score;
  }
  /**
   * Search for documents matching query
   * @param {string} query - Search query
   * @param {number} topK - Number of results to return
   * @returns {Array<{index: number, score: number}>} Ranked results
   */
  search(query, topK = 100) {
    const queryTokens = tokenize(query);
    if (queryTokens.length === 0) {
      return [];
    }
    const scores = [];
    for (let i = 0; i < this.documents.length; i++) {
      const score = this.scoreDocument(this.documents[i], queryTokens);
      if (score > 0) {
        scores.push({ index: i, score });
      }
    }
    scores.sort((a, b) => b.score - a.score);
    return scores.slice(0, topK);
  }
};
function weightedScoreFusion(semanticResults, bm25Results, alpha = 0.6) {
  const scores = /* @__PURE__ */ new Map();
  for (const { index, score } of semanticResults) {
    scores.set(index, { semantic: score, bm25: 0 });
  }
  const maxBM25 = Math.max(...bm25Results.map((r) => r.score), 1e-3);
  for (const { index, score } of bm25Results) {
    if (!scores.has(index)) {
      scores.set(index, { semantic: 0, bm25: 0 });
    }
    scores.get(index).bm25 = score / maxBM25;
  }
  return Array.from(scores.entries()).map(([index, { semantic, bm25 }]) => ({
    index,
    score: alpha * semantic + (1 - alpha) * bm25,
    semantic,
    bm25
  })).sort((a, b) => b.score - a.score);
}

// src/search/cross-encoder.js
import { pipeline } from "@huggingface/transformers";
var log4 = createLogger("CrossEncoder");
var crossEncoder = null;
var loadPromise = null;
var modelLoaded = false;
var DEFAULT_MODEL = "Xenova/ms-marco-MiniLM-L-6-v2";
async function ensureCrossEncoder(modelId = DEFAULT_MODEL) {
  if (crossEncoder && modelLoaded) return crossEncoder;
  if (loadPromise) return loadPromise;
  loadPromise = (async () => {
    const startTime = Date.now();
    log4.info(`Loading ${modelId}...`);
    try {
      crossEncoder = await pipeline("text-classification", modelId, {
        dtype: "fp32",
        // 23MB model, FP32 is fine for quality
        device: "cpu"
        // Cross-encoder is CPU-only for now (fast enough)
      });
      modelLoaded = true;
      const loadTime = ((Date.now() - startTime) / 1e3).toFixed(1);
      log4.info(`Loaded in ${loadTime}s`);
      return crossEncoder;
    } catch (err) {
      log4.warn(`Failed to load: ${err.message}`);
      loadPromise = null;
      throw err;
    }
  })();
  return loadPromise;
}
function isCrossEncoderReady() {
  return modelLoaded && crossEncoder !== null;
}
async function rerankResults(query, candidates, topK = 10) {
  if (candidates.length <= topK) {
    return candidates.map((c) => ({
      ...c,
      crossEncoderScore: c.score,
      // Use original score
      _explanation: {
        ...c._explanation,
        crossEncoderUsed: false,
        reason: "Not enough candidates to rerank"
      }
    }));
  }
  const encoder = await ensureCrossEncoder();
  const startTime = Date.now();
  try {
    const pairs = candidates.map((c) => ({
      text: query,
      text_pair: (c.content || "").slice(0, MAX_CROSS_ENCODER_INPUT_LENGTH)
    }));
    const scores = await encoder(pairs, {
      batch_size: 64,
      // Increased from 32 for ~20-30% faster reranking
      top_k: null
      // Return all scores
    });
    const rerankTime = Date.now() - startTime;
    log4.debug(`Reranked ${candidates.length} results in ${rerankTime}ms`);
    const reranked = candidates.map((c, i) => {
      let rawScore = scores[i]?.score ?? 0;
      let ceScore;
      if (rawScore < 0 || rawScore > 1) {
        ceScore = 1 / (1 + Math.exp(-rawScore));
      } else {
        ceScore = rawScore;
      }
      ceScore = Math.max(0, Math.min(1, ceScore));
      return {
        ...c,
        crossEncoderScore: ceScore,
        // Blend original score with cross-encoder score
        // Cross-encoder gets 60% weight for precision
        score: c.score * 0.4 + ceScore * 0.6,
        _explanation: {
          ...c._explanation,
          crossEncoderScore: (ceScore * 100).toFixed(1),
          rawCEScore: rawScore.toFixed(3),
          originalScore: (c.score * 100).toFixed(1),
          crossEncoderUsed: true,
          rerankTimeMs: rerankTime
        }
      };
    });
    reranked.sort((a, b) => b.score - a.score);
    return reranked.slice(0, topK);
  } catch (err) {
    log4.warn(`Reranking failed: ${err.message}`);
    return candidates.slice(0, topK).map((c) => ({
      ...c,
      crossEncoderScore: null,
      _explanation: {
        ...c._explanation,
        crossEncoderUsed: false,
        crossEncoderError: err.message
      }
    }));
  }
}

// src/search/semantic-searcher.js
import { LRUCache } from "lru-cache";
var SemanticSearcher = class {
  #processor;
  #queryCache;
  #useQueryCache;
  /**
   * Creates a new SemanticSearcher instance.
   * 
   * @param {Object} processor - EmbeddingProcessor instance for computing embeddings
   * @param {Object} [options] - Configuration options
   * @param {number} [options.queryCacheSize] - Max cache entries (default: QUERY_CACHE_DEFAULT_SIZE)
   * @param {boolean} [options.useQueryCache=true] - Enable query embedding caching
   */
  constructor(processor2, options = {}) {
    this.#processor = processor2;
    this.#useQueryCache = options.useQueryCache !== false;
    this.#queryCache = new LRUCache({
      max: options.queryCacheSize || QUERY_CACHE_DEFAULT_SIZE,
      maxSize: QUERY_CACHE_MAX_SIZE_BYTES,
      sizeCalculation: (value) => {
        return value.vector?.length * 4 || 100;
      },
      ttl: 1e3 * 60 * 60,
      // 1 hour TTL
      allowStale: true,
      updateAgeOnGet: true
    });
  }
  /**
   * Performs semantic search using vector embeddings.
   * Uses cached query embeddings when available for performance.
   * 
   * @param {string} query - The raw search query (for logging/debugging)
   * @param {string} processedQuery - The preprocessed/expanded query for embedding
   * @param {Array<{filteredIdx: number, originalIdx: number, chunk: Object}>} indexMap - Index mappings with chunks
   * @returns {Promise<{results: Array, queryVector: Float32Array, queryNorm: number}>} Search results with query vector
   */
  async search(query, processedQuery, indexMap) {
    let queryVector = null;
    let queryNorm = null;
    if (this.#useQueryCache) {
      const cached = this.#queryCache.get(processedQuery);
      if (cached !== void 0) {
        queryVector = cached.vector;
        queryNorm = cached.norm;
        searchLog.debug(`Query cache hit: "${query.substring(0, 30)}${query.length > 30 ? "..." : ""}"`);
      }
    }
    if (!queryVector) {
      const result = await this.#processor.embedSingle(processedQuery);
      queryVector = result.vector;
      queryNorm = result.norm;
      if (this.#useQueryCache) {
        this.#queryCache.set(processedQuery, { vector: queryVector, norm: queryNorm });
      }
    }
    const results = indexMap.map(({ filteredIdx, originalIdx, chunk }) => {
      const score = chunk.norm ? cosineSimilarityWithNorm(queryVector, chunk.vector, queryNorm, chunk.norm) : cosineSimilarity(queryVector, chunk.vector);
      return { index: originalIdx, filteredIdx, score, semanticScore: score };
    }).sort((a, b) => b.score - a.score).slice(0, DEFAULT_SEMANTIC_CANDIDATES);
    return { results, queryVector, queryNorm };
  }
  /**
   * Clears the query embedding cache.
   * Call this when memory pressure is high or cache needs invalidation.
   */
  clearCache() {
    this.#queryCache.clear();
    searchLog.debug("Query cache cleared");
  }
  /**
   * Gets the current number of cached query embeddings.
   * @returns {number} Number of entries in the cache
   */
  get cacheSize() {
    return this.#queryCache.size;
  }
};

// src/search/result-fuser.js
var ResultFuser = class {
  #useCrossEncoder;
  /**
   * Creates a new ResultFuser instance.
   * 
   * @param {Object} [options] - Configuration options
   * @param {boolean} [options.useCrossEncoder=false] - Enable cross-encoder reranking
   */
  constructor(options = {}) {
    this.#useCrossEncoder = options.useCrossEncoder || false;
  }
  /**
   * Computes symbol boost for a chunk based on query term matches.
   * Boosts score when chunk contains symbols matching query terms.
   * 
   * @param {string[]} chunkSymbols - Array of symbol names extracted from the chunk
   * @param {string[]} queryTerms - Array of normalized query terms to match
   * @returns {{ hasSymbolMatch: boolean, symbolBoost: number }} Match result with boost value
   */
  computeSymbolBoost(chunkSymbols, queryTerms) {
    if (!chunkSymbols?.length || !queryTerms?.length) {
      return { hasSymbolMatch: false, symbolBoost: 0 };
    }
    for (const symbol of chunkSymbols) {
      for (const term of queryTerms) {
        if (symbol.includes(term) || term.includes(symbol)) {
          return { hasSymbolMatch: true, symbolBoost: SYMBOL_MATCH_BOOST };
        }
      }
    }
    return { hasSymbolMatch: false, symbolBoost: 0 };
  }
  /**
   * Fuses semantic and BM25 results with intent-aware scoring.
   * Applies RRF (Reciprocal Rank Fusion), exact match boosts, and symbol boosts.
   * 
   * @param {Array<{index: number, score: number, semanticScore: number}>} semanticResults - Results from semantic search
   * @param {Array<{index: number, score: number, bm25Score: number}>} bm25Filtered - Filtered BM25 results
   * @param {Array<{score: number}>} bm25Results - Raw BM25 results for maxBM25 normalization
   * @param {Object} adjustments - Intent-based weight adjustments
   * @param {number} adjustments.semanticWeight - Weight for semantic vs BM25 (0-1)
   * @param {number} adjustments.exactMatchBoost - Boost multiplier for exact matches
   * @param {Object} context - Additional context for scoring
   * @param {string} context.query - Original search query
   * @param {string[]} context.queryTerms - Normalized query terms for symbol matching
   * @param {Array} context.vectorStore - Full vector store with chunk data
   * @param {number} context.maxResults - Maximum results to return
   * @param {Object} context.intentResult - Intent detection result with intent type
   * @returns {Array} Fused and scored chunks with _explanation metadata
   */
  fuse(semanticResults, bm25Filtered, bm25Results, adjustments, context) {
    const { query, queryTerms, vectorStore, maxResults, intentResult } = context;
    const semanticWeight = adjustments.semanticWeight;
    const fusedResults = weightedScoreFusion(semanticResults, bm25Filtered, semanticWeight);
    const semResultMap = new Map(semanticResults.map((r) => [r.index, r]));
    const bm25ResultMap = new Map(bm25Filtered.map((r) => [r.index, r]));
    const semRankMap = new Map(semanticResults.map((r, i) => [r.index, i + 1]));
    const bm25RankMap = new Map(bm25Filtered.map((r, i) => [r.index, i + 1]));
    const maxBM25 = bm25Results.length > 0 ? Math.max(...bm25Results.map((r) => r.score)) : 1e-3;
    const lowerQuery = query.toLowerCase();
    const scoredChunks = fusedResults.slice(0, maxResults * 2).map(({ index, score: rrfScore }) => {
      const chunk = vectorStore[index];
      let score = rrfScore;
      const semResult = semResultMap.get(index);
      const bm25Result = bm25ResultMap.get(index);
      const semanticScore = semResult?.semanticScore || 0;
      const bm25ScoreNorm = bm25Result ? bm25Result.bm25Score / maxBM25 : 0;
      const lowerContent = chunk.content.toLowerCase();
      const matchReasons = [];
      let hasExactMatch = false;
      if (lowerContent.includes(lowerQuery)) {
        score += adjustments.exactMatchBoost * 0.05;
        hasExactMatch = true;
        matchReasons.push(`exact phrase "${query}"`);
      }
      const { hasSymbolMatch, symbolBoost } = this.computeSymbolBoost(
        chunk.symbols || [],
        queryTerms
      );
      if (hasSymbolMatch) {
        score += symbolBoost;
        matchReasons.push("symbol match");
      }
      const semRank = semRankMap.get(index) || 0;
      const bm25Rank = bm25RankMap.get(index) || 0;
      return {
        ...chunk,
        score,
        rrfScore,
        _explanation: {
          semanticScore: (semanticScore * 100).toFixed(1),
          semanticRank: semRank || "N/A",
          bm25Rank: bm25Rank || "N/A",
          bm25Score: (bm25ScoreNorm * 100).toFixed(1),
          hasExactMatch,
          hasSymbolMatch,
          matchReasons,
          intent: intentResult.intent
        }
      };
    });
    scoredChunks.sort((a, b) => b.score - a.score);
    return scoredChunks;
  }
  /**
   * Removes overlapping chunks from the same file.
   * Keeps higher-scored chunks when line ranges overlap.
   * 
   * @param {Array<{file: string, startLine: number, endLine: number, score: number}>} scoredChunks - Sorted chunks by score
   * @param {number} maxResults - Maximum results to return after deduplication
   * @returns {Array} Deduplicated results (at most maxResults)
   */
  deduplicate(scoredChunks, maxResults) {
    const deduped = [];
    const seenRanges = /* @__PURE__ */ new Map();
    for (const chunk of scoredChunks) {
      const fileRanges = seenRanges.get(chunk.file) || [];
      const overlaps = fileRanges.some(([start, end]) => {
        return !(chunk.endLine < start || chunk.startLine > end);
      });
      if (!overlaps) {
        deduped.push(chunk);
        fileRanges.push([chunk.startLine, chunk.endLine]);
        seenRanges.set(chunk.file, fileRanges);
        if (deduped.length >= maxResults) break;
      }
    }
    return deduped;
  }
  /**
   * Reranks results using cross-encoder if enabled.
   * Falls back to original ranking if cross-encoder fails.
   * 
   * @param {string} query - The search query for reranking
   * @param {Array} results - Pre-filtered results to rerank
   * @param {number} maxResults - Maximum results to return
   * @returns {Promise<{results: Array, usedCrossEncoder: boolean, rerankTimeMs: number}>} Reranked results with timing
   */
  async rerank(query, results, maxResults) {
    let finalResults = results;
    let usedCrossEncoder = false;
    let rerankTimeMs = 0;
    if (this.#useCrossEncoder && results.length > 1) {
      try {
        const rerankStart = Date.now();
        finalResults = await rerankResults(query, results, maxResults);
        rerankTimeMs = Date.now() - rerankStart;
        usedCrossEncoder = true;
        searchLog.debug(`Cross-encoder reranked ${results.length} results in ${rerankTimeMs}ms`);
      } catch (err) {
        searchLog.warn(`Cross-encoder failed, using original ranking: ${err.message}`);
        finalResults = results;
      }
    }
    return { results: finalResults, usedCrossEncoder, rerankTimeMs };
  }
  /**
   * Checks if the cross-encoder model is loaded and ready.
   * @returns {boolean} True if cross-encoder can be used for reranking
   */
  isCrossEncoderReady() {
    return isCrossEncoderReady();
  }
};

// src/search/hybrid-search.js
function isPathWithinDirectory(filePath, searchDirectory) {
  const normalizedFile = path12.normalize(filePath);
  const normalizedBase = path12.normalize(searchDirectory);
  const relativePath = path12.relative(normalizedBase, normalizedFile);
  const isAbsolute = path12.isAbsolute(relativePath);
  const traversesUp = relativePath.startsWith("..") || relativePath.startsWith(".." + path12.sep);
  return !isAbsolute && !traversesUp;
}
var HybridSearch = class {
  constructor(processor2, cache2, config3) {
    this.processor = null;
    this.cache = null;
    this.config = null;
    this.bm25 = null;
    this.lastVectorStoreSize = 0;
    this._indexingMutex = null;
    this._semanticSearcher = null;
    this._resultFuser = null;
    this.processor = processor2;
    this.cache = cache2;
    this.config = config3;
    this.bm25 = null;
    this.lastVectorStoreSize = 0;
    this._semanticSearcher = new SemanticSearcher(processor2, {
      queryCacheSize: config3.queryCacheSize,
      useQueryCache: config3.useQueryCache !== false
    });
    this._resultFuser = new ResultFuser({
      useCrossEncoder: config3.useCrossEncoder
    });
  }
  /**
   * Build/rebuild BM25 index if needed.
   * Uses a lock to prevent search operations from reading during rebuild.
   * @returns {Promise<void>}
   */
  async ensureBM25Index() {
    const vectorStore = this.cache.getVectorStore();
    if (!this.bm25 || vectorStore.length !== this.lastVectorStoreSize) {
      let unlock;
      this._indexingMutex = new Promise((resolve) => {
        unlock = resolve;
      });
      try {
        this.bm25 = new BM25();
        const activeVectors = vectorStore.filter((chunk) => chunk !== null);
        const documents = activeVectors.map((chunk) => chunk.content);
        this.bm25.index(documents);
        this.lastVectorStoreSize = vectorStore.length;
      } finally {
        unlock();
        this._indexingMutex = null;
      }
    }
  }
  /**
   * Wait for any in-progress BM25 rebuild to complete.
   * Blocks until the indexing mutex is released.
   * @returns {Promise<void>}
   */
  async _waitForRebuild() {
    if (this._indexingMutex) {
      await this._indexingMutex;
    }
  }
  /**
   * Validates the search input query
   * @param {string} query - The search query to validate
   * @returns {{ valid: boolean, response?: object }} Validation result
   */
  _validateSearchInput(query) {
    if (!query || typeof query !== "string" || !query.trim()) {
      return {
        valid: false,
        response: {
          results: [],
          message: "Please provide a search query.",
          diagnostics: null
        }
      };
    }
    if (query.length > MAX_QUERY_LENGTH) {
      return {
        valid: false,
        response: {
          results: [],
          message: `Query too long. Maximum length is ${MAX_QUERY_LENGTH} characters.`,
          diagnostics: null
        }
      };
    }
    return { valid: true };
  }
  /**
   * Prepares the searchable store by filtering the vector store
   * @param {object} options - Search options including fileTypes filter
   * @returns {{ empty: boolean, searchableStore?: array, filteredCount?: number, chunkToIndex?: Map, message?: string }}
   */
  _prepareSearchableStore(options) {
    const vectorStore = this.cache.getVectorStore();
    if (vectorStore.length === 0) {
      return {
        empty: true,
        message: "No code has been indexed yet. Please wait for initial indexing to complete."
      };
    }
    const activeVectors = vectorStore.filter((chunk) => chunk !== null);
    const chunkToIndex = /* @__PURE__ */ new Map();
    for (let i = 0; i < activeVectors.length; i++) {
      chunkToIndex.set(activeVectors[i], i);
    }
    const searchDirectory = this.config.searchDirectory;
    let searchableStore = activeVectors.filter(
      (chunk) => isPathWithinDirectory(chunk.file, searchDirectory)
    );
    let filteredCount = activeVectors.length - searchableStore.length;
    if (options.fileTypes && options.fileTypes.length > 0) {
      const validFileTypes = options.fileTypes.filter((ext) => typeof ext === "string" && ext.length > 0);
      const allowedExts = new Set(validFileTypes.map((ext) => ext.startsWith(".") ? ext : `.${ext}`));
      const beforeFilter = searchableStore.length;
      searchableStore = searchableStore.filter((chunk) => {
        const ext = path12.extname(chunk.file);
        return allowedExts.has(ext);
      });
      filteredCount += beforeFilter - searchableStore.length;
    }
    if (searchableStore.length === 0) {
      return {
        empty: true,
        message: `No code found matching file types: ${options.fileTypes?.join(", ")}`
      };
    }
    return {
      empty: false,
      searchableStore,
      filteredCount,
      chunkToIndex,
      vectorStore
    };
  }
  /**
   * Performs BM25 keyword search
   * @param {string} query - The search query
   * @param {Map} origToMapping - Map of original index to mapping object
   * @returns {{ results: array, bm25Results: array }}
   */
  _performBM25Search(query, origToMapping) {
    const bm25Results = this.bm25.search(query, 100);
    const bm25Filtered = bm25Results.filter((r) => origToMapping.has(r.index)).map((r) => {
      const mapping = origToMapping.get(r.index);
      return { ...r, filteredIdx: mapping.filteredIdx, bm25Score: r.score };
    });
    return { results: bm25Filtered, bm25Results };
  }
  /**
   * Builds search diagnostics object
   * @param {object} params - Diagnostic parameters
   * @returns {object} Diagnostics object
   */
  _buildDiagnostics(params) {
    const {
      query,
      processedQuery,
      intentResult,
      searchableStoreLength,
      filteredCount,
      searchTime,
      usedCrossEncoder,
      rerankTimeMs
    } = params;
    return {
      query,
      processedQuery,
      intent: intentResult.intent,
      intentConfidence: intentResult.confidence,
      chunksSearched: searchableStoreLength,
      chunksFiltered: filteredCount,
      searchTimeMs: searchTime,
      queryCacheSize: this._semanticSearcher.cacheSize,
      usedCrossEncoder,
      rerankTimeMs,
      crossEncoderReady: isCrossEncoderReady()
    };
  }
  /**
   * Performs hybrid semantic + keyword search across the indexed codebase.
   * 
   * Combines embedding-based semantic search with BM25 keyword matching,
   * using query intent detection to optimize ranking. Results are deduplicated
   * and optionally reranked using a cross-encoder model.
   * 
   * @param {string} query - Natural language or code-like search query (max 1000 chars)
   * @param {number} [maxResults=10] - Maximum number of results to return (clamped to 1-100)
   * @param {Object} [options={}] - Search options
   * @param {string[]} [options.fileTypes] - Filter by file extensions (e.g., ['.js', '.ts'])
   * 
   * @returns {Promise<{results: Object[], message: string|null, diagnostics: Object|null}>} Search response
   * 
   * @throws {AppError} When embedding generation fails or processor is unavailable
   * 
   * @example
   * const { results } = await hybridSearch.search('authentication middleware', 5);
   * results.forEach(r => console.log(`${r.file}:${r.startLine} - ${r.score}`));
   */
  async search(query, maxResults, options = {}) {
    const startTime = Date.now();
    const validationResult = this._validateSearchInput(query);
    if (!validationResult.valid) {
      return validationResult.response;
    }
    const max = Math.min(Math.max(1, maxResults || this.config.maxResults || 10), 100);
    const storeResult = this._prepareSearchableStore(options);
    if (storeResult.empty) {
      return { results: [], message: storeResult.message, diagnostics: null };
    }
    const { searchableStore, filteredCount, chunkToIndex, vectorStore } = storeResult;
    await this._waitForRebuild();
    await this.ensureBM25Index();
    const intentResult = detectQueryIntent(query);
    const { adjustments } = intentResult;
    const processedQuery = preprocessQuery(query, this.config);
    const queryTerms = splitCodeIdentifiers(query).split(/\s+/).filter((t) => t.length > 2);
    const indexMap = searchableStore.map((chunk, filteredIdx) => {
      const originalIdx = chunkToIndex.get(chunk);
      return { filteredIdx, originalIdx, chunk };
    });
    const origToMapping = /* @__PURE__ */ new Map();
    for (const m of indexMap) {
      origToMapping.set(m.originalIdx, m);
    }
    const [semanticSearch, bm25Search] = await Promise.all([
      this._semanticSearcher.search(query, processedQuery, indexMap),
      Promise.resolve(this._performBM25Search(query, origToMapping))
    ]);
    const semanticResults = semanticSearch.results;
    const bm25Filtered = bm25Search.results;
    const bm25Results = bm25Search.bm25Results;
    const scoredChunks = this._resultFuser.fuse(
      semanticResults,
      bm25Filtered,
      bm25Results,
      adjustments,
      { query, queryTerms, vectorStore, maxResults: max, intentResult }
    );
    const dedupedResults = this._resultFuser.deduplicate(scoredChunks, max);
    const rerankResult = await this._resultFuser.rerank(query, dedupedResults, max);
    const finalResults = rerankResult.results;
    const searchTime = Date.now() - startTime;
    return {
      results: finalResults,
      message: null,
      diagnostics: this._buildDiagnostics({
        query,
        processedQuery,
        intentResult,
        searchableStoreLength: searchableStore.length,
        filteredCount,
        searchTime,
        usedCrossEncoder: rerankResult.usedCrossEncoder,
        rerankTimeMs: rerankResult.rerankTimeMs
      })
    };
  }
  /**
   * Clear the query embedding cache
   * Call this when the index changes significantly
   */
  clearQueryCache() {
    this._semanticSearcher.clearCache();
  }
  formatResults(results, diagnostics = null) {
    if (results.length === 0) {
      return "No matching code found for your query.";
    }
    let output = "";
    if (diagnostics) {
      output += `> **Search:** ${diagnostics.chunksSearched} chunks in ${diagnostics.searchTimeMs}ms`;
      if (diagnostics.intent !== "mixed") {
        output += ` | Intent: ${diagnostics.intent}`;
      }
      output += "\n\n";
    }
    output += results.map((r, idx) => {
      const relPath = path12.relative(this.config.searchDirectory, r.file);
      const exp = r._explanation;
      let matchInfo = "";
      if (exp) {
        const parts = [];
        parts.push(`${exp.semanticScore}% semantic`);
        if (exp.bm25Rank !== "N/A") {
          parts.push(`BM25 #${exp.bm25Rank}`);
        }
        if (exp.hasExactMatch) {
          parts.push("exact match");
        }
        if (exp.hasSymbolMatch) {
          parts.push("symbol match");
        }
        matchInfo = `
> ${parts.join(" | ")}`;
      }
      return `## Result ${idx + 1} (Relevance: ${(r.score * 100).toFixed(1)}%)${matchInfo}
**File:** \`${relPath}\`
**Lines:** ${r.startLine}-${r.endLine}

\`\`\`` + path12.extname(r.file).slice(1) + "\n" + r.content + "\n```\n";
    }).join("\n");
    return output;
  }
};

// src/search/symbol-search.js
import path13 from "path";
var MAX_QUERY_LENGTH2 = MAX_SYMBOL_QUERY_LENGTH_SEARCH;
var MAX_CONTENT_LENGTH = MAX_SYMBOL_CONTENT_LENGTH;
var SymbolSearch = class {
  constructor(cache2, config3) {
    this.cache = cache2;
    this.config = config3;
    this.symbolIndex = null;
    this.lastBuildSize = 0;
  }
  /**
   * Build symbol index from vector store
   * Security: Limited iteration prevents CPU exhaustion on large codebases
   */
  buildSymbolIndex() {
    const vectorStore = this.cache.getVectorStore();
    if (this.symbolIndex && vectorStore.length === this.lastBuildSize) {
      return;
    }
    this.symbolIndex = /* @__PURE__ */ new Map();
    let totalSymbols = 0;
    for (let i = 0; i < vectorStore.length; i++) {
      const chunk = vectorStore[i];
      if (!chunk.content || chunk.content.length > MAX_CONTENT_LENGTH) {
        continue;
      }
      const ext = path13.extname(chunk.file).slice(1);
      const patterns = this.getPatternsForExt(ext);
      let fileSymbolCount = 0;
      for (const pattern of patterns) {
        pattern.lastIndex = 0;
        let match;
        while ((match = pattern.exec(chunk.content)) !== null) {
          if (fileSymbolCount >= MAX_SYMBOLS_PER_FILE) {
            break;
          }
          const symbolName = match[1];
          if (!symbolName || symbolName.length < 2 || symbolName.length > 100) continue;
          const key = symbolName.toLowerCase();
          if (!this.symbolIndex.has(key)) {
            this.symbolIndex.set(key, []);
          }
          const locations = this.symbolIndex.get(key);
          const isDuplicate = locations.some(
            (loc) => loc.file === chunk.file && loc.startLine === chunk.startLine
          );
          if (!isDuplicate) {
            locations.push({
              name: symbolName,
              file: chunk.file,
              startLine: chunk.startLine,
              endLine: chunk.endLine,
              content: chunk.content,
              chunkIndex: i
            });
            fileSymbolCount++;
            totalSymbols++;
          }
        }
        if (fileSymbolCount >= MAX_SYMBOLS_PER_FILE) {
          break;
        }
      }
      if (totalSymbols >= MAX_TOTAL_SYMBOLS) {
        break;
      }
    }
    this.lastBuildSize = vectorStore.length;
  }
  getPatternsForExt(ext) {
    return getPatternsForExtension(ext);
  }
  /**
   * Search for symbols by name pattern
   * @param {string} query - Symbol name or pattern to search for
   * @param {number} [maxResults=10] - Maximum results to return
   * @returns {Array<{name: string, file: string, startLine: number, endLine: number, content: string, matchType: string, score: number}>}
   */
  search(query, maxResults = 10) {
    if (!query || typeof query !== "string") {
      return [];
    }
    const sanitizedQuery = query.slice(0, MAX_QUERY_LENGTH2).trim();
    if (sanitizedQuery.length === 0) {
      return [];
    }
    const safeMaxResults = Math.max(1, Math.min(100, maxResults || 10));
    this.buildSymbolIndex();
    const queryLower = sanitizedQuery.toLowerCase();
    const queryTerms = splitCodeIdentifiers(sanitizedQuery).split(/\s+/).filter((t) => t.length > 1);
    const results = [];
    for (const [symbolKey, locations] of this.symbolIndex) {
      if (symbolKey === queryLower) {
        for (const loc of locations) {
          results.push({ ...loc, matchType: "exact", score: 1 });
        }
        continue;
      }
      if (symbolKey.startsWith(queryLower)) {
        for (const loc of locations) {
          results.push({ ...loc, matchType: "prefix", score: 0.8 });
        }
        continue;
      }
      if (symbolKey.includes(queryLower)) {
        for (const loc of locations) {
          results.push({ ...loc, matchType: "contains", score: 0.6 });
        }
        continue;
      }
      const symbolTerms = splitCodeIdentifiers(symbolKey).split(/\s+/);
      const matchedTerms = queryTerms.filter(
        (qt) => symbolTerms.some((st) => st.includes(qt) || qt.includes(st))
      );
      if (matchedTerms.length > 0) {
        const score = 0.4 * (matchedTerms.length / queryTerms.length);
        for (const loc of locations) {
          results.push({ ...loc, matchType: "partial", score });
        }
      }
    }
    results.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return a.name.length - b.name.length;
    });
    return results.slice(0, safeMaxResults);
  }
  formatResults(results) {
    if (results.length === 0) {
      return "No symbols found matching your query.";
    }
    return results.map((r, idx) => {
      const relPath = path13.relative(this.config.searchDirectory, r.file);
      const matchBadge = r.matchType === "exact" ? "\u2713 exact" : r.matchType === "prefix" ? "~ prefix" : r.matchType === "contains" ? "\u2283 contains" : "\u2202 partial";
      return `## ${r.name} (${matchBadge})
**File:** \`${relPath}\`
**Lines:** ${r.startLine}-${r.endLine}

\`\`\`` + path13.extname(r.file).slice(1) + "\n" + r.content + "\n```\n";
    }).join("\n");
  }
};

// src/tools/clear-cache.js
import fs11 from "fs/promises";
import path14 from "path";
var CacheClearer = class {
  constructor(processor2, cache2, config3, indexer2) {
    this.cache = cache2;
    this.config = config3;
    this.indexer = indexer2;
    this.isClearing = false;
  }
  async execute() {
    if (this.indexer && this.indexer.isIndexing) {
      throw new Error("Cannot clear cache while indexing is in progress. Please wait for indexing to complete.");
    }
    if (this.cache.isSaving || this.cache.pendingSave) {
      await this.cache.flushPendingSave();
      let retries = 10;
      while (this.cache.isSaving && retries > 0) {
        await new Promise((resolve) => setTimeout(resolve, 50));
        retries--;
      }
    }
    if (this.isClearing) {
      throw new Error("Cache clear operation already in progress. Please wait for it to complete.");
    }
    this.isClearing = true;
    try {
      const deletedOptimizedModels = await this.cleanupOptimizedModels();
      await this.cache.clear();
      const message = deletedOptimizedModels > 0 ? `Cache cleared successfully (including ${deletedOptimizedModels} optimized model file(s)). Next indexing will be a full rebuild.` : `Cache cleared successfully. Next indexing will be a full rebuild.`;
      return {
        success: true,
        message,
        cacheDirectory: this.config.cacheDirectory,
        deletedOptimizedModels
      };
    } finally {
      this.isClearing = false;
    }
  }
  /**
   * Clean up optimized ONNX model files from the cache directory
   * These files are created by ONNX Runtime when optimizedModelFilePath is set
   * @returns {Promise<number>} Number of deleted optimized model files
   */
  async cleanupOptimizedModels() {
    const cacheDir = this.config.cacheDirectory;
    let deletedCount = 0;
    try {
      await fs11.access(cacheDir);
      const files = await fs11.readdir(cacheDir);
      for (const file of files) {
        if (file.startsWith("model_optimized_") && file.endsWith(".onnx")) {
          const filePath = path14.join(cacheDir, file);
          try {
            await fs11.unlink(filePath);
            deletedCount++;
            if (cacheLog) {
              cacheLog.info(`Deleted optimized model: ${file}`);
            }
          } catch (unlinkError) {
            if (cacheLog) {
              cacheLog.warn(`Failed to delete optimized model ${file}: ${unlinkError.message}`);
            }
          }
        }
      }
    } catch (error) {
      if (error.code !== "ENOENT") {
        if (cacheLog) {
          cacheLog.warn(`Error accessing cache directory for optimized model cleanup: ${error.message}`);
        }
      }
    }
    return deletedCount;
  }
};

// src/tools/search-stats.js
import path15 from "path";
var SearchStats = class {
  constructor(cache2, config3) {
    this.cache = cache2;
    this.config = config3;
  }
  getStats() {
    const vectorStore = this.cache.getVectorStore();
    const fileHashes = this.cache.fileHashes;
    const fileStats = /* @__PURE__ */ new Map();
    const extensionStats = /* @__PURE__ */ new Map();
    for (const chunk of vectorStore) {
      const fileName = path15.basename(chunk.file);
      fileStats.set(chunk.file, (fileStats.get(chunk.file) || 0) + 1);
      const ext = path15.extname(chunk.file).slice(1) || "no-ext";
      extensionStats.set(ext, (extensionStats.get(ext) || 0) + 1);
    }
    const topFiles = Array.from(fileStats.entries()).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([file, count]) => ({
      file: path15.relative(this.config.searchDirectory, file),
      chunks: count
    }));
    const extensions = Array.from(extensionStats.entries()).sort((a, b) => b[1] - a[1]).map(([ext, count]) => ({ ext, chunks: count }));
    const vectorDimensions = vectorStore[0]?.vector?.length || 768;
    const vectorMemoryBytes = vectorStore.length * vectorDimensions * 4;
    const vectorMemoryMB = (vectorMemoryBytes / 1024 / 1024).toFixed(2);
    return {
      totalChunks: vectorStore.length,
      totalFiles: fileStats.size,
      indexedFilesCount: fileHashes.size,
      vectorDimensions,
      estimatedMemoryMB: vectorMemoryMB,
      topFiles,
      extensions,
      config: {
        embeddingModel: this.config.embeddingModel,
        device: this.config.device,
        maxResults: this.config.maxResults,
        semanticWeight: this.config.semanticWeight,
        exactMatchBoost: this.config.exactMatchBoost
      }
    };
  }
  formatStats(stats) {
    let output = `# Codebase Index Statistics

`;
    output += `## Overview
`;
    output += `| Metric | Value |
`;
    output += `|--------|-------|
`;
    output += `| Total Chunks | ${stats.totalChunks.toLocaleString()} |
`;
    output += `| Total Files | ${stats.totalFiles.toLocaleString()} |
`;
    output += `| Vector Dimensions | ${stats.vectorDimensions} |
`;
    output += `| Estimated Memory | ${stats.estimatedMemoryMB} MB |

`;
    output += `## File Types
`;
    output += `| Extension | Chunks |
`;
    output += `|-----------|--------|
`;
    for (const { ext, chunks } of stats.extensions.slice(0, 10)) {
      output += `| .${ext} | ${chunks.toLocaleString()} |
`;
    }
    output += `
`;
    output += `## Largest Files (by chunks)
`;
    output += `| File | Chunks |
`;
    output += `|------|--------|
`;
    for (const { file, chunks } of stats.topFiles) {
      output += `| \`${file}\` | ${chunks} |
`;
    }
    output += `
`;
    output += `## Configuration
`;
    output += `| Setting | Value |
`;
    output += `|---------|-------|
`;
    output += `| Model | ${stats.config.embeddingModel} |
`;
    output += `| Device | ${stats.config.device} |
`;
    output += `| Max Results | ${stats.config.maxResults} |
`;
    output += `| Semantic Weight | ${stats.config.semanticWeight} |
`;
    output += `| Exact Match Boost | ${stats.config.exactMatchBoost}x |
`;
    return output;
  }
};

// src/core/rate-limiter.js
var RateLimiter = class {
  /**
   * Creates a new rate limiter instance.
   * 
   * @param {number} [maxRequests=100] - Maximum requests allowed per window
   * @param {number} [windowMs=60000] - Time window size in milliseconds
   */
  constructor(maxRequests = 100, windowMs = 6e4) {
    this.maxRequests = maxRequests;
    this.windowMs = windowMs;
    this.requests = [];
  }
  /**
   * Checks if a request is allowed under the rate limit.
   * 
   * Implements sliding window: removes expired timestamps, checks capacity,
   * and records the current request if allowed. This method should be called
   * before processing each incoming request.
   * 
   * @returns {boolean} `true` if request is allowed, `false` if rate limited
   * 
   * @example
   * if (!rateLimiter.check()) {
   *   throw new AppError(ErrorCodes.RATE_LIMITED, 'Too many requests');
   * }
   * // Proceed with request handling
   */
  check() {
    const now = Date.now();
    const windowStart = now - this.windowMs;
    this.requests = this.requests.filter((ts) => ts > windowStart);
    if (this.requests.length >= this.maxRequests) {
      return false;
    }
    this.requests.push(now);
    return true;
  }
  /**
   * Gets the number of remaining requests allowed in the current window.
   * 
   * Useful for returning rate limit headers (e.g., `X-RateLimit-Remaining`)
   * or for client-side throttling decisions.
   * 
   * @returns {number} Number of requests remaining (0 if limit reached)
   * 
   * @example
   * const remaining = rateLimiter.remaining();
   * res.setHeader('X-RateLimit-Remaining', remaining);
   */
  remaining() {
    const now = Date.now();
    const windowStart = now - this.windowMs;
    this.requests = this.requests.filter((ts) => ts > windowStart);
    return Math.max(0, this.maxRequests - this.requests.length);
  }
};
function createRateLimiters() {
  return {
    // 100 requests/minute for search operations
    searchRateLimiter: new RateLimiter(100, 6e4),
    // 20 requests/minute for indexing operations
    indexRateLimiter: new RateLimiter(20, 6e4)
  };
}

// src/core/service-factory.js
var ServiceFactory = class {
  #config = null;
  #configWarnings = [];
  /**
   * Creates a new ServiceFactory instance.
   * 
   * @param {Object} [options] - Factory options
   * @param {string} [options.workspaceDir] - Override workspace directory
   * @param {Object} [options.configOverrides] - Config overrides for testing
   */
  constructor(options = {}) {
    this.options = options;
  }
  /**
   * Loads and caches the application configuration.
   * Configuration is loaded once and reused for all subsequent calls.
   * Applies any configOverrides provided in constructor.
   * 
   * @returns {Promise<Object>} Configuration object
   */
  async getConfig() {
    if (!this.#config) {
      const { config: config3, warnings } = await loadConfig(this.options.workspaceDir);
      this.#config = config3;
      this.#configWarnings = warnings;
      if (this.options.configOverrides) {
        Object.assign(this.#config, this.options.configOverrides);
      }
    }
    return this.#config;
  }
  /**
   * Get configuration warnings from loading.
   * @returns {string[]}
   */
  getConfigWarnings() {
    return this.#configWarnings;
  }
  /**
   * Creates the embedding processor (GPU or CPU based on config).
   * 
   * @returns {Promise<Object>} EmbeddingProcessor instance
   */
  async createEmbeddingProcessor() {
    const config3 = await this.getConfig();
    return createProcessor(config3);
  }
  /**
   * Creates and initializes the embeddings cache.
   * Automatically loads existing cache from disk.
   * 
   * @returns {Promise<EmbeddingsCache>} Initialized cache instance
   */
  async createCache() {
    const config3 = await this.getConfig();
    const cache2 = new EmbeddingsCache(config3);
    await cache2.load();
    return cache2;
  }
  /**
   * Create codebase indexer.
   * @param {Object} processor - Embedding processor
   * @param {Object} cache - Embeddings cache
   * @param {Object} [server] - Optional MCP server for progress reporting
   * @returns {Promise<CodebaseIndexer>}
   */
  async createIndexer(processor2, cache2, server2 = null) {
    const config3 = await this.getConfig();
    return new CodebaseIndexer(processor2, cache2, config3, server2);
  }
  /**
   * Create hybrid search instance.
   * @param {Object} processor - Embedding processor
   * @param {Object} cache - Embeddings cache
   * @returns {Promise<HybridSearch>}
   */
  async createSearch(processor2, cache2) {
    const config3 = await this.getConfig();
    return new HybridSearch(processor2, cache2, config3);
  }
  /**
   * Create symbol search instance.
   * @param {Object} cache - Embeddings cache
   * @returns {Promise<SymbolSearch>}
   */
  async createSymbolSearch(cache2) {
    const config3 = await this.getConfig();
    return new SymbolSearch(cache2, config3);
  }
  /**
   * Create cache clearer tool.
   * @param {Object} processor - Embedding processor
   * @param {Object} cache - Embeddings cache
   * @param {Object} indexer - Codebase indexer
   * @returns {Promise<CacheClearer>}
   */
  async createCacheClearer(processor2, cache2, indexer2) {
    const config3 = await this.getConfig();
    return new CacheClearer(processor2, cache2, config3, indexer2);
  }
  /**
   * Create search stats tool.
   * @param {Object} cache - Embeddings cache
   * @returns {Promise<SearchStats>}
   */
  async createSearchStats(cache2) {
    const config3 = await this.getConfig();
    return new SearchStats(cache2, config3);
  }
  /**
   * Create rate limiters.
   * @returns {{ searchRateLimiter: RateLimiter, indexRateLimiter: RateLimiter }}
   */
  createRateLimiters() {
    return createRateLimiters();
  }
  /**
   * Creates all services at once with proper dependency wiring.
   * This is the recommended way to initialize the application.
   * 
   * @param {Object} [server] - Optional MCP server for progress reporting
   * @returns {Promise<Object>} Object containing all initialized services
   * @example
   * const {
   *   config, processor, cache, indexer,
   *   hybridSearch, symbolSearch, cacheClearer,
   *   searchStats, searchRateLimiter, indexRateLimiter
   * } = await factory.createAll();
   */
  async createAll(server2 = null) {
    const config3 = await this.getConfig();
    const processor2 = await this.createEmbeddingProcessor();
    const cache2 = await this.createCache();
    const indexer2 = await this.createIndexer(processor2, cache2, server2);
    const hybridSearch2 = await this.createSearch(processor2, cache2);
    const symbolSearch2 = await this.createSymbolSearch(cache2);
    const cacheClearer2 = await this.createCacheClearer(processor2, cache2, indexer2);
    const searchStats2 = await this.createSearchStats(cache2);
    const { searchRateLimiter, indexRateLimiter } = this.createRateLimiters();
    return {
      config: config3,
      processor: processor2,
      cache: cache2,
      indexer: indexer2,
      hybridSearch: hybridSearch2,
      symbolSearch: symbolSearch2,
      cacheClearer: cacheClearer2,
      searchStats: searchStats2,
      searchRateLimiter,
      indexRateLimiter
    };
  }
};

// src/core/shutdown.js
var isShuttingDown = false;
function createShutdownHandler(deps) {
  const { indexer: indexer2, cache: cache2 } = deps;
  return async function gracefulShutdown(signal) {
    if (isShuttingDown) return;
    isShuttingDown = true;
    serverLog.info(`Received ${signal}, shutting down gracefully...`);
    try {
      if (indexer2?.watcher) {
        await indexer2.watcher.unsubscribe();
        indexer2.watcher = null;
        serverLog.info("File watcher stopped");
      }
      if (indexer2) {
        indexer2.terminateWorkers();
      }
      if (cache2) {
        await cache2.flushPendingSave?.();
      }
      serverLog.info("Cleanup complete");
    } catch (err) {
      serverLog.error(`Error during shutdown: ${err.message}`);
    }
    process.exit(0);
  };
}
function setupShutdown(deps) {
  const shutdownHandler = createShutdownHandler(deps);
  process.on("SIGTERM", () => shutdownHandler("SIGTERM"));
  process.on("SIGINT", () => shutdownHandler("SIGINT"));
  return shutdownHandler;
}

// src/cli.js
import { createRequire as createRequire2 } from "module";
var require3 = createRequire2(import.meta.url);
var packageJson = require3("../package.json");
function parseArgs() {
  const args = process.argv.slice(2);
  const workspaceIndex = args.findIndex((arg) => arg.startsWith("--workspace"));
  let workspaceDir = null;
  if (workspaceIndex !== -1) {
    const arg = args[workspaceIndex];
    let rawWorkspace = null;
    if (arg.includes("=")) {
      rawWorkspace = arg.split("=")[1];
    } else if (workspaceIndex + 1 < args.length) {
      rawWorkspace = args[workspaceIndex + 1];
    }
    if (rawWorkspace && rawWorkspace.includes("${")) {
      serverLog.warn(`IDE variable not expanded: ${rawWorkspace}, using cwd`);
      workspaceDir = process.cwd();
    } else if (rawWorkspace) {
      workspaceDir = rawWorkspace;
    }
    if (workspaceDir) {
      serverLog.info(`Workspace: ${workspaceDir}`);
    }
  }
  return { workspaceDir };
}
function printStartupSummary(config3, cacheSize, processorDesc) {
  const version = packageJson.version;
  const modelShort = config3.embeddingModel.split("/").pop().slice(-28);
  const device = processorDesc.split("(")[0].trim();
  const lines = [
    "",
    "+" + "\u2500".repeat(44) + "+",
    "\u2502  Semantic Search MCP Server v" + version.padEnd(12) + "\u2502",
    "+" + "\u2500".repeat(44) + "+",
    "\u2502  Device:  " + device.padEnd(33) + "\u2502",
    "\u2502  Model:   " + modelShort.padEnd(33) + "\u2502",
    "\u2502  Cached:  " + (cacheSize + " chunks").padEnd(33) + "\u2502",
    "+" + "\u2500".repeat(44) + "+",
    ""
  ];
  process.stderr.write(lines.join("\n") + "\n");
}
function getVersion() {
  return packageJson.version;
}

// src/core/errors.js
var ErrorCodes = Object.freeze({
  /** Configuration is invalid or missing required fields */
  INVALID_CONFIG: "INVALID_CONFIG",
  /** Indexing operation failed */
  INDEX_FAILED: "INDEX_FAILED",
  /** Search operation failed */
  SEARCH_FAILED: "SEARCH_FAILED",
  /** Embedding generation failed */
  EMBEDDING_FAILED: "EMBEDDING_FAILED",
  /** Cache file is corrupted or unreadable */
  CACHE_CORRUPTED: "CACHE_CORRUPTED",
  /** Rate limit exceeded */
  RATE_LIMITED: "RATE_LIMITED",
  /** File not found or inaccessible */
  FILE_NOT_FOUND: "FILE_NOT_FOUND",
  /** Tree-sitter grammar failed to load */
  GRAMMAR_LOAD_FAILED: "GRAMMAR_LOAD_FAILED"
});
var AppError = class _AppError extends Error {
  /**
   * Create an AppError instance.
   * @param {string} code - Error code from ErrorCodes enum
   * @param {string} message - Human-readable error message
   * @param {Error} [cause] - Original error that caused this error
   */
  constructor(code, message, cause = null) {
    super(message);
    this.code = code;
    this.name = "AppError";
    this.cause = cause;
    this.timestamp = (/* @__PURE__ */ new Date()).toISOString();
    if (Error.captureStackTrace) {
      Error.captureStackTrace(this, _AppError);
    }
  }
  /**
   * Convert error to a plain object for logging/serialization.
   * @returns {Object} Plain object representation
   */
  toJSON() {
    return {
      name: this.name,
      code: this.code,
      message: this.message,
      timestamp: this.timestamp,
      cause: this.cause ? {
        name: this.cause.name,
        message: this.cause.message
      } : null,
      stack: this.stack
    };
  }
  /**
   * Create a user-friendly error message.
   * @returns {string} Formatted error message
   */
  toUserMessage() {
    return `[${this.code}] ${this.message}`;
  }
};
function wrapError(error, code, message = null) {
  if (error instanceof AppError) {
    return error;
  }
  const errorMessage = message || (error instanceof Error ? error.message : String(error));
  const cause = error instanceof Error ? error : null;
  return new AppError(code, errorMessage, cause);
}

// src/tools/registry.js
function registerTools(server2, deps) {
  const {
    hybridSearch: hybridSearch2,
    symbolSearch: symbolSearch2,
    indexer: indexer2,
    cacheClearer: cacheClearer2,
    searchStats: searchStats2,
    searchRateLimiter,
    indexRateLimiter,
    config: config3
  } = deps;
  server2.registerTool(
    "smart_search",
    {
      title: "Semantic Search",
      description: `AI-powered hybrid code search combining semantic understanding with keyword matching.
Uses embeddings for conceptual search + BM25 for exact matches.
Best for: finding code by description, locating implementations, understanding codebase.
Returns: ranked code snippets with file locations and relevance scores.`,
      inputSchema: {
        type: "object",
        properties: {
          query: { type: "string", description: "Natural language or code-like search query" },
          maxResults: { type: "number", description: "Maximum results to return", default: config3?.maxResults || 10 }
        },
        required: ["query"]
      }
    },
    async ({ query, maxResults }) => {
      if (!searchRateLimiter.check()) {
        const err = new AppError(ErrorCodes.RATE_LIMITED, "Rate limit exceeded. Please wait before making more requests.");
        serverLog.warn(`Rate limit exceeded for search (${searchRateLimiter.remaining()} remaining)`);
        return {
          content: [{ type: "text", text: err.toUserMessage() }],
          isError: true
        };
      }
      try {
        const max = maxResults || config3?.maxResults || 10;
        const { results, message } = await hybridSearch2.search(query, max);
        const formatted = message || hybridSearch2.formatResults(results);
        return { content: [{ type: "text", text: formatted }] };
      } catch (error) {
        const appErr = wrapError(error, ErrorCodes.SEARCH_FAILED, `Search failed: ${error.message}`);
        serverLog.error(`Search error: ${appErr.message}`);
        return {
          content: [{ type: "text", text: `\u274C ${appErr.toUserMessage()}` }],
          isError: true
        };
      }
    }
  );
  server2.registerTool(
    "symbol_search",
    {
      title: "Symbol Search",
      description: `Search for code symbols (functions, classes, variables) by name pattern.
Uses regex matching against symbol definitions.
Best for: finding specific named symbols, navigating to definitions.`,
      inputSchema: {
        type: "object",
        properties: {
          query: { type: "string", description: "Symbol name or pattern to search for" },
          maxResults: { type: "number", description: "Maximum results to return", default: 10 },
          symbolTypes: {
            type: "array",
            items: { type: "string" },
            description: "Types of symbols: function, class, variable, method, interface, type, constant"
          }
        },
        required: ["query"]
      }
    },
    async ({ query, maxResults, symbolTypes }) => {
      if (!searchRateLimiter.check()) {
        const err = new AppError(ErrorCodes.RATE_LIMITED, "Rate limit exceeded. Please wait before making more requests.");
        serverLog.warn(`Rate limit exceeded for symbol search`);
        return {
          content: [{ type: "text", text: err.toUserMessage() }],
          isError: true
        };
      }
      try {
        const results = await symbolSearch2.search(query, maxResults || 10, symbolTypes);
        const formatted = symbolSearch2.formatResults(results);
        return { content: [{ type: "text", text: formatted }] };
      } catch (error) {
        const appErr = wrapError(error, ErrorCodes.SEARCH_FAILED, `Symbol search failed: ${error.message}`);
        serverLog.error(`Symbol search error: ${appErr.message}`);
        return {
          content: [{ type: "text", text: `\u274C ${appErr.toUserMessage()}` }],
          isError: true
        };
      }
    }
  );
  server2.registerTool(
    "reindex_codebase",
    {
      title: "Reindex Codebase",
      description: `Manually trigger a full reindex of the codebase.
Scans all files and updates the embeddings cache.
Useful after large code changes or if the index seems out of date.`,
      inputSchema: {
        type: "object",
        properties: {
          force: { type: "boolean", description: "Force reindex even if files haven't changed", default: false }
        }
      }
    },
    async ({ force }) => {
      if (!indexRateLimiter.check()) {
        const err = new AppError(ErrorCodes.RATE_LIMITED, "Rate limit exceeded. Please wait before triggering another reindex.");
        serverLog.warn(`Rate limit exceeded for indexing`);
        return {
          content: [{ type: "text", text: err.toUserMessage() }],
          isError: true
        };
      }
      try {
        const result = await indexer2.indexAll(force || false);
        if (result?.skipped) {
          return {
            content: [{
              type: "text",
              text: `\u23F3 Indexing skipped: ${result.reason}
Please wait for the current indexing to complete.`
            }]
          };
        }
        return {
          content: [{
            type: "text",
            text: `\u2705 Codebase reindexed successfully!

\u{1F4CA} **Results:**
- Files processed: ${result.filesProcessed}
- Chunks created: ${result.chunksCreated}
- Total files in index: ${result.totalFiles}
- Total code chunks: ${result.totalChunks}
- Duration: ${result.duration}s

${result.message}`
          }]
        };
      } catch (error) {
        const appErr = wrapError(error, ErrorCodes.INDEX_FAILED, `Indexing failed: ${error.message}`);
        serverLog.error(`Indexing error: ${appErr.message}`);
        return {
          content: [{ type: "text", text: `\u274C ${appErr.toUserMessage()}` }],
          isError: true
        };
      }
    }
  );
  server2.registerTool(
    "clear_index_cache",
    {
      title: "Clear Cache",
      description: `Clear the embeddings cache to free disk space or reset the index.
Warning: This will delete all cached embeddings and require a full reindex.`,
      inputSchema: {
        type: "object",
        properties: {}
      },
      annotations: {
        destructiveHint: true
      }
    },
    async () => {
      try {
        const result = await cacheClearer2.execute();
        return {
          content: [{
            type: "text",
            text: `\u2705 ${result.message}

Cache directory: ${result.cacheDirectory}`
          }]
        };
      } catch (error) {
        return {
          content: [{
            type: "text",
            text: `\u274C Failed to clear cache: ${error.message}`
          }]
        };
      }
    }
  );
  server2.registerTool(
    "search_stats",
    {
      title: "Search Statistics",
      description: `Get statistics about the current search index.
Shows file counts, chunk counts, cache size, and configuration.`,
      inputSchema: {
        type: "object",
        properties: {}
      }
    },
    async () => {
      const stats = searchStats2.getStats();
      return {
        content: [{
          type: "text",
          text: `\u{1F4CA} **Search Index Statistics**

**Index:**
- Total files: ${stats.totalFiles}
- Total chunks: ${stats.totalChunks}
- Cache directory: ${stats.cacheDirectory}

**Configuration:**
- Search directory: ${stats.searchDirectory}
- Embedding model: ${stats.embeddingModel}
- Device: ${stats.device || "auto"}
- Max results: ${stats.maxResults}
- Semantic weight: ${stats.semanticWeight}`
        }]
      };
    }
  );
}

// src/server.js
process.env.ORT_LOGGING_LEVEL = "ERROR";
var processor = null;
var cache = null;
var indexer = null;
var hybridSearch = null;
var cacheClearer = null;
var searchStats = null;
var symbolSearch = null;
var config2 = null;
var server = null;
var indexingComplete = false;
var indexingError = null;
function getIndexingState() {
  return { complete: indexingComplete, error: indexingError };
}
function createServer() {
  server = new McpServer({
    name: "smart-semantic-search-mcp",
    version: getVersion()
  });
  return server;
}
async function initialize(workspaceDir) {
  const initStart = Date.now();
  const factory = new ServiceFactory({ workspaceDir });
  config2 = await factory.getConfig();
  const warnings = factory.getConfigWarnings();
  if (warnings.length > 0) {
    for (const warning of warnings) {
      serverLog.warn(`Config: ${warning}`);
    }
  }
  initLogging(config2);
  try {
    await fs12.access(config2.searchDirectory);
  } catch {
    serverLog.error(`Search directory does not exist: ${config2.searchDirectory}`);
    process.exit(1);
  }
  const modelStart = Date.now();
  serverLog.info("Loading embedding model...");
  processor = await factory.createEmbeddingProcessor();
  serverLog.withTime(`Model ready: ${processor.getDescription()}`, Date.now() - modelStart);
  cache = await factory.createCache();
  printStartupSummary(config2, cache.size, processor.getDescription());
  indexer = await factory.createIndexer(processor, cache, null);
  hybridSearch = await factory.createSearch(processor, cache);
  cacheClearer = await factory.createCacheClearer(processor, cache, indexer);
  searchStats = await factory.createSearchStats(cache);
  symbolSearch = await factory.createSymbolSearch(cache);
  const { searchRateLimiter, indexRateLimiter } = factory.createRateLimiters();
  setupShutdown({ indexer, cache });
  serverLog.withTime("Initialization complete", Date.now() - initStart);
  return {
    config: config2,
    processor,
    cache,
    indexer,
    hybridSearch,
    cacheClearer,
    searchStats,
    symbolSearch,
    searchRateLimiter,
    indexRateLimiter
  };
}
function startBackgroundIndexing() {
  indexer.indexAll().then(() => {
    indexingComplete = true;
    if (config2.watchFiles) {
      indexer.setupFileWatcher();
    }
  }).catch((err) => {
    indexingComplete = true;
    indexingError = err;
    serverLog.error(`Background indexing failed: ${err.message}`);
  });
}
async function main() {
  const { workspaceDir } = parseArgs();
  createServer();
  const deps = await initialize(workspaceDir);
  registerTools(server, deps);
  const transport = new StdioServerTransport();
  await server.connect(transport);
  serverLog.info(`MCP server ready (${getElapsed()} total)`);
  startBackgroundIndexing();
}

// src/index.js
main().catch((err) => {
  console.error(`Fatal error: ${err.message}`);
  process.exit(1);
});
export {
  RateLimiter,
  getIndexingState
};
