# Design: File Split Refactor

> **Phase**: 3/5 - Design  
> **Input**: Code metrics analysis showing config.js (718 lines) and hybrid-search.js (710 lines)  
> **Created**: 2026-01-04  
> **Status**: 🟢 Approved

---

## Overview

Refactoring recommendation to reduce file sizes for improved maintainability. After analysis, **only config.js warrants splitting**. hybrid-search.js is already well-factored with cohesive orchestration logic.

### Design Principles

1. **Cohesion over metrics**: Split only when it improves logical grouping, not just line counts
2. **Preserve API stability**: No breaking changes to imports or exports
3. **Minimize churn**: Keep changes focused; don't split hybrid-search.js unnecessarily

---

## Architecture

### Current vs Proposed Structure

```mermaid
flowchart TB
    subgraph Current["Current (config.js 718 lines)"]
        ALL[config.js<br/>Schema + Env + Validation + Load]
    end
    
    subgraph Proposed["Proposed (~350 lines each)"]
        SCHEMA[config-schema.js<br/>SCHEMA constant + defaults]
        ENV[config-env.js<br/>Environment parsing]
        CONFIG[config.js<br/>Validation + loadConfig]
    end
    
    Current --> Proposed
    
    SCHEMA --> CONFIG
    ENV --> CONFIG
```

### Component Overview

| Component | Responsibility | File(s) | Est. Lines |
|-----------|---------------|---------|------------|
| Schema Definition | SCHEMA constant, defaults, deprecated options | `src/core/config-schema.js` | ~230 |
| Environment Parsing | parseEnv* helpers, loadEnvOverrides | `src/core/config-env.js` | ~150 |
| Config Loading | Validation, loadConfig, getConfig | `src/core/config.js` | ~340 |

---

## Analysis: hybrid-search.js (NO SPLIT RECOMMENDED)

### Current Structure Analysis

```mermaid
flowchart TB
    subgraph HybridSearch["hybrid-search.js (710 lines)"]
        CLASS[HybridSearch Class]
        CLASS --> VALIDATE[_validateSearchInput]
        CLASS --> PREPARE[_prepareSearchableStore]
        CLASS --> SEMANTIC[_performSemanticSearch]
        CLASS --> BM25[_performBM25Search]
        CLASS --> BOOST[_computeSymbolBoost]
        CLASS --> FUSE[_fuseAndRankResults]
        CLASS --> DEDUP[_deduplicateResults]
        CLASS --> RERANK[_rerankWithCrossEncoder]
        CLASS --> DIAG[_buildDiagnostics]
        CLASS --> SEARCH[search - main entry]
        CLASS --> FORMAT[formatResults]
    end
    
    subgraph External["Already Extracted"]
        BM25_MOD[bm25.js]
        CROSS[cross-encoder.js]
        QUERY[query-preprocessor.js]
    end
    
    BM25 -.->|uses| BM25_MOD
    RERANK -.->|uses| CROSS
    SEMANTIC -.->|uses| QUERY
```

**Why This Design**: hybrid-search.js is already well-factored:
- Heavy lifting delegated to bm25.js, cross-encoder.js, query-preprocessor.js
- Class methods are cohesive orchestration steps
- All methods share `this.processor`, `this.cache`, `this.config`, `this.bm25`
- Splitting would require passing these as parameters, adding complexity

**Decision**: ❌ DO NOT SPLIT hybrid-search.js

---

## Component Details: config.js Split

### 1. config-schema.js (NEW)

```javascript
// src/core/config-schema.js
import {
  DEFAULT_MAX_FILE_SIZE,
  DEFAULT_MAX_VECTORS,
  DEFAULT_EVICTION_RATIO,
  DEFAULT_GPU_FAILURE_THRESHOLD,
  DEFAULT_GPU_RESET_TIMEOUT_MS,
  DEFAULT_MAX_RESULTS
} from "./constants.js";

/**
 * Unified configuration schema defining defaults, types, and validation rules.
 */
export const SCHEMA = {
  searchDirectory: { default: ".", type: 'string' },
  fileExtensions: { default: [...], type: 'array' },
  // ... all schema fields (lines 29-215 of current config.js)
};

export const DEPRECATED_OPTIONS = {
  chunkSize: 'chunkSize is no longer used - chunking is now model-based',
  chunkOverlap: 'chunkOverlap is no longer used - chunking is now model-based'
};

export const DEFAULT_CONFIG = Object.fromEntries(
  Object.entries(SCHEMA)
    .filter(([_, schema]) => schema.default !== undefined)
    .map(([key, schema]) => [key, schema.default])
);
```

**Why This Design**: 
- SCHEMA is a pure data constant with no side effects
- Easily testable in isolation
- Frequently referenced but rarely modified
- Clean single-responsibility: "what config options exist and their constraints"

**Covers**: Code metrics goal (reduce config.js lines)

---

### 2. config-env.js (NEW)

```javascript
// src/core/config-env.js
import { configLog as log } from "../utils/logger.js";

export function parseEnvString(key, allowed = null) { /* ... */ }
export function parseEnvInt(key, min, max) { /* ... */ }
export function parseEnvFloat(key, min, max) { /* ... */ }
export function parseEnvBoolean(key) { /* ... */ }
export function parseEnvWorkers(key) { /* ... */ }

export function loadEnvOverrides() {
  // Returns { overrides, overriddenKeys }
}
```

**Why This Design**:
- Environment parsing is self-contained functionality
- All parseEnv* helpers are related and cohesive
- Can be tested without loading any files
- Clean single-responsibility: "read and validate environment variables"

**Covers**: Code metrics goal

---

### 3. config.js (MODIFY)

```javascript
// src/core/config.js - after refactor
import fs from "fs/promises";
import path from "path";
import { ProjectDetector } from "../project/detector.js";
import { configLog as log } from "../utils/logger.js";
import { SCHEMA, DEPRECATED_OPTIONS, DEFAULT_CONFIG } from "./config-schema.js";
import { loadEnvOverrides } from "./config-env.js";

function validateField(key, value, schema) { /* ... */ }
function sanitizeConfigKeys(userConfig) { /* ... */ }
function validateConfig(userConfig) { /* ... */ }

let config = { ...DEFAULT_CONFIG };

export async function loadConfig(workspaceDir = null) { /* ... */ }
export function getConfig() { return config; }
export { DEFAULT_CONFIG, SCHEMA };
```

**Why This Design**:
- Keeps validation and loading together (they're tightly coupled)
- Re-exports SCHEMA and DEFAULT_CONFIG for backward compatibility
- Reduces from ~718 to ~340 lines

**Covers**: Code metrics goal

---

## Design Decisions

### Decision 1: Split config.js only, not hybrid-search.js

**Context**: Both files exceed 700 lines, triggering code metrics concerns.

**Decision**: Split only config.js into 3 files.

**Why**: 
- config.js has 3 distinct concerns that can be cleanly separated
- hybrid-search.js is already well-factored with heavy logic in external modules
- Splitting orchestration classes reduces cohesion without reducing complexity

**Alternatives Rejected**:
| Alternative | Rejected Because |
|-------------|------------------|
| Split both files | hybrid-search.js would lose cohesion; methods share state |
| Split hybrid-search by search stage | Stages depend on each other; would require complex state passing |
| No split (keep both as-is) | config.js truly has separable concerns |

**Trade-offs**:
- ✅ config.js becomes 3 focused, testable modules
- ✅ hybrid-search.js remains cohesive orchestration
- ⚠️ config.js now has 2 more files to import

---

### Decision 2: Re-export from config.js for backward compatibility

**Context**: External code imports `SCHEMA` and `DEFAULT_CONFIG` from config.js.

**Decision**: config.js re-exports these from config-schema.js.

**Why**:
- Zero breaking changes for existing imports
- Gradual migration possible (imports can shift over time)

**Alternatives Rejected**:
| Alternative | Rejected Because |
|-------------|------------------|
| Update all imports | Higher churn, risk of breakage |
| No re-export | Breaks existing imports |

---

## Files Summary

### Files to CREATE

| File | Component | Purpose | Est. Lines |
|------|-----------|---------|------------|
| `src/core/config-schema.js` | Schema Definition | SCHEMA constant, DEPRECATED_OPTIONS, DEFAULT_CONFIG | ~230 |
| `src/core/config-env.js` | Environment Parsing | parseEnv* helpers, loadEnvOverrides | ~150 |

### Files to MODIFY

| File | Changes | Risk | Backup Plan |
|------|---------|------|-------------|
| `src/core/config.js` | Remove schema + env code, add imports from new files | 🟢 Low | Git revert |

### Files to LEAVE UNCHANGED

| File | Reason |
|------|--------|
| `src/search/hybrid-search.js` | Already well-factored; splitting would hurt cohesion |

---

## Line Count Before/After

| File | Before | After | Change |
|------|--------|-------|--------|
| `src/core/config.js` | 718 | ~340 | -378 |
| `src/core/config-schema.js` | N/A | ~230 | NEW |
| `src/core/config-env.js` | N/A | ~150 | NEW |
| `src/search/hybrid-search.js` | 710 | 710 | No change |

**Total config module**: 718 → 720 (slight increase due to imports/exports)
**Individual file max**: 718 → 340 ✅

---

## Quality Self-Check

- [x] Analysis covers both files requested
- [x] Justification for NOT splitting hybrid-search.js
- [x] Mermaid diagrams show architecture
- [x] Alternatives considered with rejection reasons
- [x] Trade-offs documented
- [x] File paths are specific
- [x] Line count estimates provided
- [x] Backward compatibility addressed

---

## → Implementation

**Recommended approach**:
1. Create `config-schema.js` with SCHEMA, DEPRECATED_OPTIONS, DEFAULT_CONFIG
2. Create `config-env.js` with all parseEnv* functions + loadEnvOverrides
3. Update `config.js` to import from new files, remove extracted code
4. Run tests: `npm test -- test/config.test.js`
5. No changes to hybrid-search.js
