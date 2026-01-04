# Design: Config System V2

> **Phase**: Architecture Design  
> **Input**: Analysis of current `src/core/config.js` (462 lines)  
> **Created**: 2026-01-04  
> **Status**: 🟢 Approved

---

## Overview

A complete redesign of the configuration system to replace the current all-or-nothing validation approach with a graceful, per-field validation strategy. Invalid values fall back to defaults with clear user feedback, while maintaining backward compatibility with existing `config.json` files.

### Design Principles

1. **Fail Gracefully**: Invalid values use defaults, never reject the entire config
2. **Transparent Feedback**: User knows exactly what was applied vs ignored vs defaulted
3. **Predictable Precedence**: Clear hierarchy: defaults → file → env → runtime
4. **Immutable After Load**: Frozen config object prevents runtime mutation bugs

---

## Architecture

### Precedence Model (Critical)

```mermaid
flowchart TB
    subgraph Layer1["Layer 1: Built-in Defaults"]
        D[DEFAULT_CONFIG<br/>Hardcoded in constants.js]
    end
    
    subgraph Layer2["Layer 2: Config File"]
        F[config.json<br/>User's workspace config]
    end
    
    subgraph Layer3["Layer 3: Environment Variables"]
        E[SMART_CODING_*<br/>Process env overrides]
    end
    
    subgraph Layer4["Layer 4: Runtime Override"]
        R[loadConfig options<br/>Programmatic overrides]
    end
    
    D -->|"merge"| F
    F -->|"merge"| E
    E -->|"merge"| R
    R -->|"freeze"| FINAL[Immutable Config Object]
    
    style D fill:#e8f5e9
    style F fill:#e3f2fd
    style E fill:#fff3e0
    style R fill:#fce4ec
    style FINAL fill:#f3e5f5
```

**Precedence Rule**: Later layers override earlier layers. Environment variables ALWAYS beat config.json.

### Validation Flow

```mermaid
flowchart LR
    subgraph Input
        RAW[Raw Config Value]
    end
    
    subgraph Validation
        CHECK{Schema<br/>Valid?}
        RAW --> CHECK
        CHECK -->|Yes| ACCEPT[Use Value]
        CHECK -->|No| DEFAULT[Use Default]
    end
    
    subgraph Feedback
        ACCEPT --> LOG_OK[Log: Applied]
        DEFAULT --> LOG_WARN[Log: Ignored + Reason]
    end
    
    LOG_OK --> RESULT[Final Value]
    LOG_WARN --> RESULT
```

### Component Overview

| Component | Responsibility | File(s) | Covers |
|-----------|---------------|---------|--------|
| ConfigSchema | Schema definitions with validators | `src/core/config-schema.js` | REQ-SCHEMA |
| ConfigLoader | Load, merge, validate, freeze | `src/core/config.js` | REQ-LOAD |
| ConfigReport | Feedback on what was applied/ignored | `src/core/config.js` | REQ-FEEDBACK |
| Constants | Default values only | `src/core/constants.js` | REQ-DEFAULTS |

---

## Sequence Diagrams

### Happy Path: Config Load with Mixed Valid/Invalid Values

```mermaid
sequenceDiagram
    participant App as Application
    participant CL as ConfigLoader
    participant CS as ConfigSchema
    participant Log as Logger
    
    App->>CL: loadConfig(workspaceDir)
    CL->>CL: Read config.json
    CL->>CL: Parse JSON
    
    loop For each config key
        CL->>CS: validate(key, value)
        alt Value is valid
            CS-->>CL: { valid: true, value }
        else Value is invalid
            CS-->>CL: { valid: false, error, default }
            CL->>Log: warn(key + " ignored: " + error)
        end
    end
    
    CL->>CL: Apply env overrides
    CL->>CL: Object.freeze(config)
    CL->>Log: info(ConfigReport)
    CL-->>App: Frozen Config
```

### Error Path: Malformed JSON

```mermaid
sequenceDiagram
    participant App as Application
    participant CL as ConfigLoader
    participant Log as Logger
    
    App->>CL: loadConfig(workspaceDir)
    CL->>CL: Read config.json
    CL->>CL: JSON.parse() throws
    CL->>Log: warn("Invalid JSON, using defaults")
    CL->>CL: Use DEFAULT_CONFIG
    CL->>CL: Apply env overrides
    CL->>CL: Object.freeze(config)
    CL-->>App: Frozen Config (all defaults)
```

---

## State Diagram

```mermaid
stateDiagram-v2
    [*] --> Unloaded
    Unloaded --> Loading: loadConfig()
    Loading --> Loaded: validation complete
    Loading --> Loaded: JSON parse error (use defaults)
    Loaded --> [*]: config frozen
    
    note right of Loading
        Per-field validation
        Invalid → default + warn
        Valid → use value
    end note
    
    note right of Loaded
        Object.freeze()
        Immutable forever
    end note
```

| State | Description | Transitions |
|-------|-------------|-------------|
| Unloaded | Config not yet loaded | → Loading |
| Loading | Reading file, validating fields | → Loaded |
| Loaded | Config frozen, ready for use | Terminal state |

---

## Component Details

### 1. CONFIG_SCHEMA (NEW)

```javascript
// src/core/config-schema.js

/**
 * Field validator factory - creates validators for each type
 */
const validators = {
  number: (min, max) => (v) => typeof v === 'number' && v >= min && v <= max,
  boolean: () => (v) => typeof v === 'boolean',
  string: () => (v) => typeof v === 'string' && v.length > 0,
  enum: (allowed) => (v) => allowed.includes(v),
  array: () => (v) => Array.isArray(v),
  oneOf: (options) => (v) => options.some(opt => 
    opt === null ? v === null : 
    typeof opt === 'function' ? opt(v) : v === opt
  ),
};

/**
 * Schema definition with per-field validation
 * Each field defines: default, validate fn, error message
 */
export const CONFIG_SCHEMA = {
  // === CORE SETTINGS ===
  searchDirectory: {
    default: '.',
    validate: validators.string(),
    error: 'must be a non-empty string',
    envVar: null, // Not overridable via env
  },
  
  maxResults: {
    default: 10,
    validate: validators.number(1, 100),
    error: 'must be a number between 1 and 100',
    envVar: 'SMART_CODING_MAX_RESULTS',
  },
  
  maxFileSize: {
    default: 1048576, // 1MB
    validate: validators.number(1024, 104857600),
    error: 'must be a number between 1KB and 100MB',
    envVar: 'SMART_CODING_MAX_FILE_SIZE',
  },
  
  // === EMBEDDING SETTINGS ===
  embeddingModel: {
    default: 'Xenova/all-MiniLM-L6-v2',
    validate: validators.string(),
    error: 'must be a non-empty string',
    envVar: 'SMART_CODING_EMBEDDING_MODEL',
  },
  
  device: {
    default: 'auto',
    validate: validators.enum(['auto', 'cpu', 'dml', 'cuda', 'webgpu']),
    error: 'must be one of: auto, cpu, dml, cuda, webgpu',
    envVar: null,
  },
  
  dtype: {
    default: 'fp32',
    validate: validators.enum(['fp32', 'fp16', 'q8', 'q4']),
    error: 'must be one of: fp32, fp16, q8, q4',
    envVar: null,
  },
  
  // === WORKER SETTINGS ===
  workerThreads: {
    default: 1,
    validate: validators.oneOf(['auto', validators.number(1, 64)]),
    error: 'must be "auto" or a number between 1 and 64',
    envVar: 'SMART_CODING_WORKER_THREADS',
  },
  
  numThreads: {
    default: 0, // 0 = auto
    validate: validators.number(0, 256),
    error: 'must be a number between 0 and 256 (0 = auto)',
    envVar: null,
  },
  
  // === SEARCH SETTINGS ===
  semanticWeight: {
    default: 0.7,
    validate: validators.number(0, 1),
    error: 'must be a number between 0 and 1',
    envVar: 'SMART_CODING_SEMANTIC_WEIGHT',
  },
  
  exactMatchBoost: {
    default: 1.5,
    validate: validators.number(0, 10),
    error: 'must be a number between 0 and 10',
    envVar: 'SMART_CODING_EXACT_MATCH_BOOST',
  },
  
  // === CACHING SETTINGS ===
  enableCache: {
    default: true,
    validate: validators.boolean(),
    error: 'must be a boolean',
    envVar: null,
  },
  
  cacheDirectory: {
    default: '.workspace-semantic-index-cache',
    validate: validators.string(),
    error: 'must be a non-empty string',
    envVar: null,
  },
  
  // === FLAGS ===
  verbose: {
    default: false,
    validate: validators.boolean(),
    error: 'must be a boolean',
    envVar: 'SMART_CODING_VERBOSE',
  },
  
  watchFiles: {
    default: false,
    validate: validators.boolean(),
    error: 'must be a boolean',
    envVar: 'SMART_CODING_WATCH_FILES',
  },
  
  smartIndexing: {
    default: true,
    validate: validators.boolean(),
    error: 'must be a boolean',
    envVar: 'SMART_CODING_SMART_INDEXING',
  },
};
```

**Why This Design**: Schema-as-data allows introspection (e.g., generating docs, CLI help). Each field is self-documenting with default, validator, and error message co-located. Environment variable mapping is explicit, eliminating hidden precedence.

**Covers**: REQ-SCHEMA, REQ-FEEDBACK

---

### 2. ConfigLoader (MODIFY)

```javascript
// src/core/config.js - Refactored loadConfig function

/**
 * Validation result for a single field
 * @typedef {Object} FieldResult
 * @property {string} key - Config key name
 * @property {*} value - Final value used
 * @property {'default'|'file'|'env'|'runtime'} source - Where value came from
 * @property {string|null} warning - Warning message if value was rejected
 */

/**
 * Config load report
 * @typedef {Object} ConfigReport
 * @property {FieldResult[]} applied - Successfully applied values
 * @property {FieldResult[]} ignored - Invalid values that were ignored
 * @property {FieldResult[]} defaulted - Values using defaults
 */

/**
 * Load configuration with per-field validation
 * @param {string|null} workspaceDir - Workspace directory
 * @param {Object} runtimeOverrides - Runtime overrides (Layer 4)
 * @returns {Promise<{config: Object, report: ConfigReport}>}
 */
export async function loadConfig(workspaceDir = null, runtimeOverrides = {}) {
  const report = { applied: [], ignored: [], defaulted: [] };
  const finalConfig = {};
  
  // Layer 1: Start with defaults
  for (const [key, schema] of Object.entries(CONFIG_SCHEMA)) {
    finalConfig[key] = schema.default;
    report.defaulted.push({ key, value: schema.default, source: 'default' });
  }
  
  // Layer 2: Apply config.json values
  const fileConfig = await loadConfigFile(workspaceDir);
  for (const [key, value] of Object.entries(fileConfig)) {
    const result = validateField(key, value, 'file');
    applyFieldResult(finalConfig, report, result);
  }
  
  // Layer 3: Apply environment overrides
  for (const [key, schema] of Object.entries(CONFIG_SCHEMA)) {
    if (schema.envVar && process.env[schema.envVar] !== undefined) {
      const parsed = parseEnvValue(schema, process.env[schema.envVar]);
      const result = validateField(key, parsed, 'env');
      applyFieldResult(finalConfig, report, result);
    }
  }
  
  // Layer 4: Apply runtime overrides
  for (const [key, value] of Object.entries(runtimeOverrides)) {
    const result = validateField(key, value, 'runtime');
    applyFieldResult(finalConfig, report, result);
  }
  
  // Log report summary
  logConfigReport(report);
  
  // Freeze and return
  return {
    config: Object.freeze(finalConfig),
    report
  };
}

/**
 * Validate a single field against schema
 */
function validateField(key, value, source) {
  const schema = CONFIG_SCHEMA[key];
  
  if (!schema) {
    return { key, value, source, warning: `Unknown config key "${key}" ignored` };
  }
  
  if (schema.validate(value)) {
    return { key, value, source, warning: null };
  }
  
  return { 
    key, 
    value: schema.default, 
    source: 'default',
    warning: `"${key}": ${schema.error} (got: ${JSON.stringify(value)})`
  };
}
```

**Why This Design**: Returning both `config` and `report` allows callers to inspect what happened. The report enables diagnostics, testing, and user feedback without affecting the hot path.

**Covers**: REQ-LOAD, REQ-FEEDBACK, REQ-PRECEDENCE

---

## Config Options Audit

### Options to KEEP ✅

| Option | Type | Default | Why Keep |
|--------|------|---------|----------|
| `searchDirectory` | string | `'.'` | Core functionality |
| `fileExtensions` | string[] | [js,ts,...] | Core functionality |
| `excludePatterns` | string[] | [node_modules,...] | Core functionality |
| `maxFileSize` | number | 1MB | Prevents OOM on large files |
| `maxResults` | number | 10 | Search result limit |
| `enableCache` | boolean | true | Performance critical |
| `cacheDirectory` | string | `.workspace-semantic-index-cache` | Cache location |
| `watchFiles` | boolean | false | File watcher toggle |
| `verbose` | boolean | false | Debug logging |
| `workerThreads` | number\|'auto' | 1 | Worker pool size |
| `numThreads` | number | 0 | ONNX thread count |
| `embeddingModel` | string | `Xenova/all-MiniLM-L6-v2` | Model selection |
| `semanticWeight` | number | 0.7 | Hybrid search tuning |
| `exactMatchBoost` | number | 1.5 | Search relevance |
| `smartIndexing` | boolean | true | Project detection |
| `device` | enum | 'auto' | GPU/CPU selection |
| `dtype` | enum | 'fp32' | Precision selection |
| `embeddingBatchSize` | number | 32 | GPU batch size |
| `embeddingDimension` | number\|null | null | Matryoshka dimension |
| `gpuFailureThreshold` | number | 3 | Circuit breaker |
| `gpuResetTimeout` | number | 60000 | Circuit breaker reset |
| `maxVectors` | number | 100000 | Memory limit |
| `evictionRatio` | number | 0.1 | LRU eviction |
| `keepWorkersAlive` | boolean | true | Worker reuse |
| `useBM25` | boolean | - | BM25 toggle |
| `useCrossEncoder` | boolean | false | Reranker toggle |
| `crossEncoderModel` | string | - | Reranker model |

### Options to REMOVE ❌

| Option | Current Default | Why Remove |
|--------|-----------------|------------|
| `chunkSize` | 25 | **VESTIGIAL** - Not used anywhere. AST chunker uses token-based chunking from `tokenizer.js` (`getChunkingParams`), not this config value. |
| `chunkOverlap` | 5 | **VESTIGIAL** - Same as chunkSize. Overlap is calculated dynamically based on embedding model's token limit. |
| `fileProcessingBatchSize` | 128 | **RENAME** → `batchSize` (already exists, duplicated) |
| `batchSize` | - | **MERGE** with fileProcessingBatchSize → keep only `batchSize` |
| `gpuId` | 0 | **VESTIGIAL** - DirectML auto-selects GPU. Option never used. |
| `useQueryCache` | - | **VESTIGIAL** - Query cache removed in recent refactor |
| `queryCacheSize` | - | **VESTIGIAL** - Same reason |

### Options to ADD ➕

| Option | Type | Default | Why Add |
|--------|------|---------|---------|
| `configVersion` | number | 2 | Schema versioning for migrations |

### Backward Compatibility Plan

```javascript
// Migration logic in loadConfig()
const DEPRECATED_OPTIONS = {
  'chunkSize': { removed: true, message: 'chunkSize is no longer used - chunking is automatic based on embedding model' },
  'chunkOverlap': { removed: true, message: 'chunkOverlap is no longer used - overlap is automatic' },
  'fileProcessingBatchSize': { renamed: 'batchSize', message: 'fileProcessingBatchSize renamed to batchSize' },
  'gpuId': { removed: true, message: 'gpuId is no longer used - GPU selection is automatic' },
  'useQueryCache': { removed: true, message: 'useQueryCache removed - query cache is always enabled' },
  'queryCacheSize': { removed: true, message: 'queryCacheSize removed - cache size is automatic' },
};

// In validateField():
if (DEPRECATED_OPTIONS[key]) {
  const dep = DEPRECATED_OPTIONS[key];
  if (dep.removed) {
    log.warn(`Config: "${key}" is deprecated and ignored. ${dep.message}`);
    return null; // Skip this field
  }
  if (dep.renamed) {
    log.warn(`Config: "${key}" renamed to "${dep.renamed}". ${dep.message}`);
    key = dep.renamed; // Use new name
  }
}
```

---

## Data Models

### ConfigReport Interface

```typescript
interface FieldResult {
  key: string;
  value: unknown;
  source: 'default' | 'file' | 'env' | 'runtime';
  warning: string | null;
}

interface ConfigReport {
  applied: FieldResult[];   // Values successfully applied from file/env/runtime
  ignored: FieldResult[];   // Invalid values that were rejected
  defaulted: FieldResult[]; // Values using defaults (not specified)
}

interface LoadConfigResult {
  config: Readonly<Config>;  // The frozen config object
  report: ConfigReport;      // What happened during load
}
```

### Schema Field Definition

```typescript
interface SchemaField<T> {
  default: T;
  validate: (value: unknown) => boolean;
  error: string;
  envVar: string | null;
  deprecated?: {
    removed?: boolean;
    renamed?: string;
    message: string;
  };
}
```

---

## Security Considerations

| Concern | Mitigation | Implementation |
|---------|------------|----------------|
| Prototype Pollution | Sanitize dangerous keys | `sanitizeConfigKeys()` - KEEP existing |
| Path Traversal | Resolve paths within workspace | `path.resolve(baseDir, value)` |
| Env Var Injection | Validate all env values | Per-field validation in schema |
| Log Injection | Sanitize values in logs | JSON.stringify() values |

### Sensitive Data Handling

| Data Type | Storage | Transmission | Access |
|-----------|---------|--------------|--------|
| Config values | Memory only | N/A | Read-only after freeze |
| File paths | Resolved to absolute | N/A | Validated against workspace |

---

## Design Decisions (ADR-style)

### Decision 1: Per-Field Validation vs All-or-Nothing

**Context**: Current system throws and rejects entire config if ANY field is invalid. Users with one typo lose all their config.

**Decision**: Per-field validation with fallback to defaults.

**Why**: 
- Single invalid field shouldn't break entire config
- Users get partial config working instead of nothing
- Clear feedback on exactly what was rejected

**Alternatives Rejected**:
| Alternative | Rejected Because |
|-------------|------------------|
| Keep current all-or-nothing | Too harsh, poor UX, users don't know what's wrong |
| Strict mode (fail) / Loose mode (warn) | Complexity - two modes to maintain, confusing |
| JSON Schema validation (ajv) | Overkill dependency for ~30 fields. Current approach is <50 lines. |

**Trade-offs**:
- ✅ Graceful degradation - partial config always works
- ✅ Clear feedback - user knows exactly what was ignored
- ⚠️ Silent fallback risk - invalid value might go unnoticed (mitigated by always logging)

---

### Decision 2: Schema-as-Data vs Schema-as-Code

**Context**: Current schema is declarative but separate from defaults and env var mappings.

**Decision**: Unified schema object with default, validator, error message, and env var mapping co-located.

**Why**: 
- Single source of truth - no sync issues between defaults and schema
- Self-documenting - can generate docs from schema
- Env var mapping is explicit, not hidden in separate function

**Alternatives Rejected**:
| Alternative | Rejected Because |
|-------------|------------------|
| Keep separate DEFAULT_CONFIG and CONFIG_SCHEMA | Sync issues, env vars hidden separately |
| Use Zod/Yup | External dependency for simple use case |
| TypeScript types only | No runtime validation |

**Trade-offs**:
- ✅ Single source of truth
- ✅ Can generate CLI help, docs from schema
- ⚠️ More verbose schema definition (acceptable for clarity)

---

### Decision 3: Return ConfigReport vs Log-Only

**Context**: Users need to know what config was applied, ignored, or defaulted.

**Decision**: Return both frozen config AND report object.

**Why**: 
- Enables programmatic inspection (tests, diagnostics)
- Verbose mode can print full report
- Doesn't affect production hot path if ignored

**Alternatives Rejected**:
| Alternative | Rejected Because |
|-------------|------------------|
| Log only | Can't test, can't inspect programmatically |
| Throw on any warning | Too strict, defeats graceful degradation |
| Store report in config object | Pollutes config with metadata |

**Trade-offs**:
- ✅ Full visibility into config loading
- ✅ Testable behavior
- ⚠️ Slightly more complex return type (worth it)

---

### Decision 4: Remove chunkSize/chunkOverlap

**Context**: `chunkSize: 25` and `chunkOverlap: 5` exist in config.json but are never used. The chunker uses `getChunkingParams(embeddingModel)` which calculates token-based chunk sizes dynamically.

**Decision**: Remove these options, log deprecation warning if found.

**Why**: 
- Dead code causes confusion ("why isn't my chunkSize working?")
- Token-based chunking is model-aware and superior
- Values 25/5 don't even make sense (25 what? characters? tokens?)

**Alternatives Rejected**:
| Alternative | Rejected Because |
|-------------|------------------|
| Keep but document as unused | Confusing, users expect config to work |
| Implement the option | Token-based chunking is better, would be regression |
| Silently ignore | Users deserve to know their config is obsolete |

**Trade-offs**:
- ✅ Cleaner config, less confusion
- ✅ Deprecation warning helps migration
- ⚠️ Breaking change for users who set these (mitigated: they never worked anyway)

---

## Error Handling

| Error Type | Behavior | User Feedback |
|------------|----------|---------------|
| JSON parse error | Use all defaults | `warn: Invalid JSON in config.json, using defaults` |
| Invalid field value | Use default for that field | `warn: "maxResults": must be 1-100 (got: 999)` |
| Unknown field | Ignore | `warn: Unknown config key "foo" ignored` |
| Deprecated field | Skip/migrate | `warn: "chunkSize" is deprecated and ignored` |
| Missing config.json | Use all defaults | `info: No config.json found, using defaults` |

### Log Output Examples

```
[Config] Loading config from /workspace/config.json
[Config] warn: "maxResults": must be between 1 and 100 (got: 999) - using default: 10
[Config] warn: "chunkSize" is deprecated and ignored - chunking is automatic
[Config] info: Applied 15 values from config.json, 2 ignored, 10 defaulted
[Config] info: Environment override: SMART_CODING_VERBOSE=true
```

---

## Testing Strategy

### Test Plan

| Component | Test Type | Framework | Location |
|-----------|-----------|-----------|----------|
| CONFIG_SCHEMA validators | Unit | Vitest | `test/config.test.js` |
| Per-field validation | Unit | Vitest | `test/config.test.js` |
| Precedence order | Integration | Vitest | `test/config.test.js` |
| ConfigReport structure | Unit | Vitest | `test/config.test.js` |
| Deprecation warnings | Unit | Vitest | `test/config.test.js` |
| Env var overrides | Integration | Vitest | `test/config.test.js` |

### Test Cases

| Scenario | Test Case | Type |
|----------|-----------|------|
| Valid config | All valid values applied correctly | Unit |
| Mixed valid/invalid | Invalid fields use defaults, valid fields applied | Unit |
| Precedence | Env vars override file config | Integration |
| Deprecated options | chunkSize logs warning, is ignored | Unit |
| Unknown options | Unknown keys logged as warning, ignored | Unit |
| Empty config.json | All defaults used | Unit |
| Malformed JSON | All defaults used, warning logged | Unit |
| Report structure | Report has correct applied/ignored/defaulted arrays | Unit |

---

## Files Summary

### Files to CREATE

| File | Component | Purpose | Est. Lines |
|------|-----------|---------|------------|
| `src/core/config-schema.js` | CONFIG_SCHEMA | Schema definitions with validators | ~150 |

### Files to MODIFY

| File | Changes | Risk | Backup Plan |
|------|---------|------|-------------|
| `src/core/config.js` | Replace validateConfig(), update loadConfig() | 🟡 Medium | Git revert, existing tests |
| `src/core/constants.js` | Remove DEFAULT_CHUNK_SIZE/OVERLAP if unused elsewhere | 🟢 Low | Check usages first |
| `config.json` | Remove chunkSize, chunkOverlap | 🟢 Low | Backward compat handles it |
| `test/config.test.js` | Update tests for new return type | 🟡 Medium | Keep old tests, add new |

---

## Integration Architecture

### Entry Point Diagram

```mermaid
flowchart LR
    subgraph Existing["Existing System"]
        INDEX[src/index.js] -->|"loadConfig()"| CONFIG[src/core/config.js]
        CONFIG -->|"getConfig()"| CONSUMERS[indexer, search, etc.]
    end
    subgraph New["New Components"]
        SCHEMA[src/core/config-schema.js]
    end
    CONFIG -->|"imports"| SCHEMA
```

### Integration Points

| Integration Type | File to Modify | Specific Change | Location |
|------------------|----------------|-----------------|----------|
| Schema Import | `src/core/config.js` | `import { CONFIG_SCHEMA } from './config-schema.js'` | Top of file |
| Return Type | `src/core/config.js` | Return `{ config, report }` instead of just config | `loadConfig()` |
| Callers | `src/index.js` | Destructure `{ config }` from loadConfig result | Line ~257 |
| Tests | `test/config.test.js` | Update assertions for new return type | Throughout |

### Migration Plan

**Phase 1: Non-Breaking (Week 1)**
1. Create `config-schema.js` with new schema
2. Update `validateConfig()` to use per-field validation
3. Keep existing function signatures - wrap new return in compat layer
4. Add deprecation warnings for chunkSize/chunkOverlap

**Phase 2: API Update (Week 2)**
1. Update `loadConfig()` to return `{ config, report }`
2. Update all callers to destructure config
3. Update tests for new structure

**Phase 3: Cleanup (Week 3)**
1. Remove deprecated options from DEFAULT_CONFIG
2. Remove chunkSize/chunkOverlap from config.json
3. Update documentation

---

## Requirements Traceability

| REQ ID | Requirement | Component | Implementation |
|--------|-------------|-----------|----------------|
| REQ-GRACEFUL | Fail gracefully on invalid values | ConfigLoader | Per-field validation with default fallback |
| REQ-FEEDBACK | Clear feedback on what was applied | ConfigReport | Report object with applied/ignored/defaulted |
| REQ-PRECEDENCE | Predictable precedence hierarchy | ConfigLoader | Layer 1→2→3→4 merge strategy |
| REQ-DEAD | Remove dead options | CONFIG_SCHEMA | Deprecation warnings + removal |
| REQ-TYPESAFE | Type-safe validation | CONFIG_SCHEMA | Validators with error messages |
| REQ-IMMUTABLE | Immutable after load | ConfigLoader | Object.freeze() |
| REQ-COMPAT | Backward compatible | ConfigLoader | Deprecation warnings, not errors |

---

## Quality Self-Check

Before marking complete, verify:

- [x] All REQ-XXX are mapped to components
- [x] Sequence diagrams show happy path AND error path
- [x] State diagram included (config loading states)
- [x] N/A - No API contract (internal module)
- [x] Security considerations documented
- [x] At least 2 alternatives were considered for major decisions
- [x] Trade-offs are documented (both pros and cons)
- [x] Mermaid diagrams render correctly
- [x] File paths are specific (not generic)
- [x] Error handling is defined with log examples

---

## → Next Phase

**Output**: This design.md  
**Next**: Implementation  
**Handoff**: Ready for `ouroboros-coder` agent
