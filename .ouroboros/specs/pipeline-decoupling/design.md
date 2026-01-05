# Design: Pipeline Decoupling for GPU Utilization

> **Phase**: 3/5 - Design  
> **Input**: Profiling data from `test/profiling/utilization-profile.js`  
> **Created**: 2026-01-05  
> **Status**: 🟡 Draft

---

## Overview

Decouple tokenization from GPU inference to enable pipeline parallelism. Currently, the embedding pipeline runs tokenization and inference serially within `embedBatch()`, resulting in ~40% GPU utilization. By pre-tokenizing batch N+1 on CPU while GPU processes batch N, we can achieve 70-85% GPU utilization through true parallel execution.

### Design Principles

1. **Pipeline Parallelism**: Overlap CPU tokenization with GPU inference — never let GPU wait for CPU
2. **Zero Breaking Changes**: Maintain 100% backward compatibility — existing API unchanged
3. **Graceful Degradation**: Fall back to serial execution if pipeline fails — never worse than current
4. **Minimal Memory Overhead**: Reuse tensor buffers — avoid double memory for queued batches

---

## Architecture

### System Diagram

```mermaid
flowchart TB
    subgraph Current["Current Architecture (Serial)"]
        direction LR
        C1[Batch N] --> T1[Tokenize] --> I1[Inference] --> P1[Post-process]
        C2[Batch N+1] --> T2[Tokenize] --> I2[Inference] --> P2[Post-process]
    end
    
    subgraph Proposed["Proposed Architecture (Pipeline)"]
        direction TB
        subgraph CPU["CPU Thread"]
            TK1[Tokenize N] --> TK2[Tokenize N+1] --> TK3[Tokenize N+2]
        end
        subgraph GPU["GPU Thread"]
            INF1[Inference N] --> INF2[Inference N+1] --> INF3[Inference N+2]
        end
        TK1 -->|Feed| INF1
        TK2 -->|Feed| INF2
        TK3 -->|Feed| INF3
    end
    
    Current -->|"Transforms to"| Proposed
```

### Pipeline Timeline (Visual)

```
Time →  |  0ms  |  50ms |  100ms | 150ms | 200ms | 250ms | 300ms |
--------|-------|-------|--------|-------|-------|-------|-------|
CPU     | [TOK1]| [TOK2]| [TOK3] | [TOK4]| [TOK5]|  ...  |       |
GPU     |       | [INF1]| [INF2] | [INF3]| [INF4]| [INF5]|  ...  |
--------|-------|-------|--------|-------|-------|-------|-------|
         ↑ GPU idle      ↑ Full pipeline utilization achieved
```

### Component Overview

| Component | Responsibility | File(s) | Covers REQs |
|-----------|---------------|---------|-------------|
| `TokenizationStage` (NEW) | Pre-tokenize batches, manage token buffer | `src/embedding/tokenization-stage.js` | REQ-001 |
| `InferenceStage` (NEW) | Run model on pre-tokenized tensors | `src/embedding/inference-stage.js` | REQ-002 |
| `PipelineCoordinator` (NEW) | Orchestrate stages, manage backpressure | `src/embedding/pipeline-coordinator.js` | REQ-003 |
| `GpuEmbeddingProcessor` (MODIFY) | Add pipeline mode, maintain serial fallback | `src/embedding/gpu-processor.js` | REQ-004 |

---

## Sequence Diagrams

<!-- Showing key interaction flows for pipeline parallelism -->

### Happy Path: Pipeline Execution

```mermaid
sequenceDiagram
    participant C as Coordinator
    participant T as TokenizationStage
    participant Q as TokenQueue
    participant I as InferenceStage
    participant GPU as GPU/ONNX
    
    Note over C: Start processing N batches
    
    C->>T: tokenize(batch1)
    T->>Q: push(tokens1)
    C->>T: tokenize(batch2)
    
    par CPU tokenizes batch2
        T->>Q: push(tokens2)
        C->>T: tokenize(batch3)
    and GPU processes batch1
        C->>I: infer(tokens1)
        I->>GPU: session.run(tokens1)
        GPU-->>I: embeddings1
        I-->>C: results1
    end
    
    par CPU tokenizes batch3
        T->>Q: push(tokens3)
    and GPU processes batch2
        C->>I: infer(tokens2)
        I->>GPU: session.run(tokens2)
        GPU-->>I: embeddings2
        I-->>C: results2
    end
    
    Note over C: Pipeline continues until all batches done
```

### Error Path: GPU Failure with Fallback

```mermaid
sequenceDiagram
    participant C as Coordinator
    participant T as TokenizationStage
    participant I as InferenceStage
    participant CB as CircuitBreaker
    participant CPU as CpuFallback
    
    C->>T: tokenize(batch)
    T-->>C: tokens
    C->>I: infer(tokens)
    I->>CB: execute(gpuInference)
    CB-->>I: ❌ GPU Error (3rd failure)
    CB->>CB: state = OPEN
    I-->>C: fallback triggered
    
    C->>CPU: processChunks(batch)
    CPU-->>C: embeddings
    
    Note over CB: After 60s timeout
    CB->>CB: state = HALF_OPEN
    C->>I: infer(nextBatch)
    I->>CB: execute(gpuInference)
    Note over CB: If success: CLOSED
```

---

## State Diagram

<!-- Pipeline state machine for managing execution modes -->

```mermaid
stateDiagram-v2
    [*] --> Idle
    Idle --> Priming: startPipeline()
    Priming --> Running: tokenQueueReady
    Running --> Draining: allBatchesTokenized
    Draining --> Idle: allBatchesProcessed
    Running --> Fallback: gpuCircuitOpen
    Draining --> Fallback: gpuCircuitOpen
    Fallback --> Running: circuitHalfOpen & gpuSuccess
    Running --> Error: fatalError
    Error --> Idle: reset()
```

| State | Description | Transitions |
|-------|-------------|-------------|
| Idle | No batches in flight, pipeline empty | → Priming (on startPipeline) |
| Priming | Tokenizing first 1-2 batches to fill queue | → Running (queue has tokens) |
| Running | CPU tokenizing, GPU inferring in parallel | → Draining, Fallback, Error |
| Draining | No more batches to tokenize, GPU finishing | → Idle (complete) |
| Fallback | GPU failed, using CPU processor | → Running (GPU recovered) |
| Error | Fatal error, pipeline halted | → Idle (after reset) |

---

## Component Details

### 1. TokenizationStage (NEW)

<!-- Separate tokenization from inference using transformers.js internals -->

```javascript
// src/embedding/tokenization-stage.js
import { gpuLog as log } from '../utils/logger.js';

/**
 * @typedef {Object} TokenizedBatch
 * @property {number} batchIndex - Original batch index for ordering
 * @property {Object} inputIds - Tensor: {data: BigInt64Array, dims: [batchSize, seqLen]}
 * @property {Object} attentionMask - Tensor: {data: BigInt64Array, dims: [batchSize, seqLen]}
 * @property {string[]} texts - Original texts (for error recovery)
 * @property {number} tokenizeTimeMs - Tokenization duration
 */

export class TokenizationStage {
  /**
   * @param {Object} tokenizer - pipeline.tokenizer from transformers.js
   * @param {Object} options
   * @param {number} options.maxLength - Max sequence length (default: 512)
   * @param {boolean} options.padding - Pad to max length in batch (default: true)
   * @param {boolean} options.truncation - Truncate long sequences (default: true)
   */
  constructor(tokenizer, options = {}) {
    this.tokenizer = tokenizer;
    this.maxLength = options.maxLength ?? 512;
    this.padding = options.padding ?? true;
    this.truncation = options.truncation ?? true;
  }

  /**
   * Tokenize a batch of texts into tensors ready for model inference
   * @param {string[]} texts - Batch of texts to tokenize
   * @param {number} batchIndex - Index for result ordering
   * @returns {Promise<TokenizedBatch>}
   */
  async tokenize(texts, batchIndex) {
    const start = performance.now();
    
    // Use tokenizer directly (bypasses full pipeline)
    // This returns {input_ids, attention_mask} tensors
    const encoded = await this.tokenizer(texts, {
      padding: this.padding,
      truncation: this.truncation,
      max_length: this.maxLength,
      return_tensors: 'onnx'  // Returns ONNX-compatible tensors
    });
    
    const tokenizeTimeMs = performance.now() - start;
    log.debug(`Batch ${batchIndex}: tokenized ${texts.length} texts in ${tokenizeTimeMs.toFixed(1)}ms`);
    
    return {
      batchIndex,
      inputIds: encoded.input_ids,
      attentionMask: encoded.attention_mask,
      texts,  // Keep for error recovery
      tokenizeTimeMs
    };
  }

  /**
   * Dispose of tokenizer resources
   */
  dispose() {
    // Tokenizer doesn't need explicit disposal in transformers.js
    this.tokenizer = null;
  }
}
```

**Why This Design**: 
- Accessing `pipeline.tokenizer` directly is supported in transformers.js v3.x
- The tokenizer's `__call__` method accepts batch inputs and returns padded tensors
- Using `return_tensors: 'onnx'` gives us tensors compatible with `session.run()`
- Keeping original texts enables graceful fallback if inference fails

**Covers**: REQ-001

---

### 2. InferenceStage (NEW)

```javascript
// src/embedding/inference-stage.js
import { gpuLog as log } from '../utils/logger.js';

/**
 * @typedef {Object} InferenceResult
 * @property {number} batchIndex
 * @property {Float32Array} embeddings - Raw embeddings [batchSize * embeddingDim]
 * @property {number[]} dims - Tensor dimensions [batchSize, embeddingDim]
 * @property {number} inferenceTimeMs
 */

export class InferenceStage {
  /**
   * @param {Object} model - pipeline.model from transformers.js (ONNX session wrapper)
   * @param {Object} options
   * @param {string} options.pooling - Pooling strategy: 'mean' | 'cls' (default: 'mean')
   * @param {boolean} options.normalize - L2 normalize output (default: true)
   */
  constructor(model, options = {}) {
    this.model = model;
    this.pooling = options.pooling ?? 'mean';
    this.normalize = options.normalize ?? true;
  }

  /**
   * Run model inference on pre-tokenized batch
   * @param {TokenizedBatch} tokenizedBatch
   * @returns {Promise<InferenceResult>}
   */
  async infer(tokenizedBatch) {
    const { batchIndex, inputIds, attentionMask } = tokenizedBatch;
    const start = performance.now();
    
    // Run ONNX model directly with pre-tokenized tensors
    // Model expects {input_ids, attention_mask} and returns {last_hidden_state}
    const outputs = await this.model({
      input_ids: inputIds,
      attention_mask: attentionMask
    });
    
    // Apply pooling (mean pooling with attention mask)
    const pooled = this._applyPooling(outputs.last_hidden_state, attentionMask);
    
    // Normalize if configured
    const embeddings = this.normalize ? this._l2Normalize(pooled) : pooled;
    
    const inferenceTimeMs = performance.now() - start;
    log.debug(`Batch ${batchIndex}: inference in ${inferenceTimeMs.toFixed(1)}ms`);
    
    return {
      batchIndex,
      embeddings: embeddings.data,
      dims: embeddings.dims,
      inferenceTimeMs
    };
  }

  /**
   * Mean pooling with attention mask
   * @private
   */
  _applyPooling(hiddenStates, attentionMask) {
    // hiddenStates: [batch, seq, hidden]
    // attentionMask: [batch, seq]
    const [batchSize, seqLen, hiddenSize] = hiddenStates.dims;
    const result = new Float32Array(batchSize * hiddenSize);
    
    for (let b = 0; b < batchSize; b++) {
      let tokenCount = 0;
      for (let s = 0; s < seqLen; s++) {
        if (attentionMask.data[b * seqLen + s] === 1n) {
          tokenCount++;
          for (let h = 0; h < hiddenSize; h++) {
            result[b * hiddenSize + h] += hiddenStates.data[b * seqLen * hiddenSize + s * hiddenSize + h];
          }
        }
      }
      // Divide by token count for mean
      if (tokenCount > 0) {
        for (let h = 0; h < hiddenSize; h++) {
          result[b * hiddenSize + h] /= tokenCount;
        }
      }
    }
    
    return { data: result, dims: [batchSize, hiddenSize] };
  }

  /**
   * L2 normalization
   * @private
   */
  _l2Normalize(tensor) {
    const [batchSize, hiddenSize] = tensor.dims;
    const result = new Float32Array(tensor.data.length);
    
    for (let b = 0; b < batchSize; b++) {
      let norm = 0;
      const offset = b * hiddenSize;
      for (let h = 0; h < hiddenSize; h++) {
        norm += tensor.data[offset + h] ** 2;
      }
      norm = Math.sqrt(norm);
      for (let h = 0; h < hiddenSize; h++) {
        result[offset + h] = norm > 0 ? tensor.data[offset + h] / norm : 0;
      }
    }
    
    return { data: result, dims: tensor.dims };
  }

  dispose() {
    // Model disposal handled by parent processor
    this.model = null;
  }
}
```

**Why This Design**:
- `pipeline.model` in transformers.js v3.x exposes the underlying ONNX session
- Calling `model({ input_ids, attention_mask })` runs inference directly
- Manual pooling and normalization match the pipeline's default behavior
- Separating inference allows GPU to run while CPU tokenizes next batch

**Covers**: REQ-002

---

### 3. PipelineCoordinator (NEW)

```javascript
// src/embedding/pipeline-coordinator.js
import { gpuLog as log } from '../utils/logger.js';
import { TokenizationStage } from './tokenization-stage.js';
import { InferenceStage } from './inference-stage.js';

/**
 * Orchestrates pipeline parallelism between tokenization and inference.
 * Maintains a bounded queue of pre-tokenized batches to prevent memory bloat.
 */
export class PipelineCoordinator {
  /**
   * @param {Object} pipeline - transformers.js pipeline instance
   * @param {Object} options
   * @param {number} options.queueDepth - Max pre-tokenized batches to buffer (default: 2)
   * @param {Function} options.onBatchComplete - Callback for completed batches
   */
  constructor(pipeline, options = {}) {
    // Extract tokenizer and model from pipeline
    this.tokenizer = new TokenizationStage(pipeline.tokenizer);
    this.inference = new InferenceStage(pipeline.model);
    
    this.queueDepth = options.queueDepth ?? 2;
    this.onBatchComplete = options.onBatchComplete ?? (() => {});
    
    /** @type {TokenizedBatch[]} */
    this.tokenQueue = [];
    
    /** @type {Promise<void>|null} */
    this.inferenceInFlight = null;
    
    this.state = 'Idle';
    this.stats = { tokenizeTimeTotal: 0, inferenceTimeTotal: 0, batchesProcessed: 0 };
  }

  /**
   * Process all batches with pipeline parallelism
   * @param {string[][]} batches - Array of text batches
   * @returns {Promise<InferenceResult[]>}
   */
  async processBatches(batches) {
    if (batches.length === 0) return [];
    
    this.state = 'Priming';
    const results = new Array(batches.length);
    let tokenizeIndex = 0;
    let inferIndex = 0;
    
    // Prime the queue: tokenize first N batches
    while (tokenizeIndex < batches.length && this.tokenQueue.length < this.queueDepth) {
      const tokenized = await this.tokenizer.tokenize(batches[tokenizeIndex], tokenizeIndex);
      this.tokenQueue.push(tokenized);
      this.stats.tokenizeTimeTotal += tokenized.tokenizeTimeMs;
      tokenizeIndex++;
    }
    
    this.state = 'Running';
    
    // Main pipeline loop
    while (inferIndex < batches.length) {
      // Start inference on front of queue
      const tokenized = this.tokenQueue.shift();
      const inferencePromise = this.inference.infer(tokenized);
      
      // While GPU is busy, tokenize next batch (if any)
      if (tokenizeIndex < batches.length && this.tokenQueue.length < this.queueDepth) {
        const tokenized = await this.tokenizer.tokenize(batches[tokenizeIndex], tokenizeIndex);
        this.tokenQueue.push(tokenized);
        this.stats.tokenizeTimeTotal += tokenized.tokenizeTimeMs;
        tokenizeIndex++;
      }
      
      // Wait for inference to complete
      const result = await inferencePromise;
      results[result.batchIndex] = result;
      this.stats.inferenceTimeTotal += result.inferenceTimeMs;
      this.stats.batchesProcessed++;
      
      this.onBatchComplete(result);
      inferIndex++;
    }
    
    this.state = 'Idle';
    return results;
  }

  /**
   * Get pipeline statistics
   */
  getStats() {
    return {
      ...this.stats,
      avgTokenizeTime: this.stats.batchesProcessed > 0 
        ? this.stats.tokenizeTimeTotal / this.stats.batchesProcessed 
        : 0,
      avgInferenceTime: this.stats.batchesProcessed > 0 
        ? this.stats.inferenceTimeTotal / this.stats.batchesProcessed 
        : 0
    };
  }

  dispose() {
    this.tokenizer.dispose();
    this.inference.dispose();
    this.tokenQueue = [];
  }
}
```

**Why This Design**:
- Bounded queue (default: 2) prevents memory bloat from pre-tokenized tensors
- Simple producer-consumer pattern: tokenize fills queue, inference consumes
- Stats tracking enables profiling to verify utilization improvement
- State machine enables clean shutdown and error recovery

**Covers**: REQ-003

---

### 4. GpuEmbeddingProcessor (MODIFY)

```javascript
// src/embedding/gpu-processor.js - Changes only, existing code preserved

export class GpuEmbeddingProcessor extends EmbeddingProcessor {
  constructor(config) {
    super(config);
    // ... existing properties ...
    
    // NEW: Pipeline mode flag
    this.usePipeline = config.usePipeline ?? true;  // Default enabled
    
    // NEW: Pipeline coordinator (lazy init)
    /** @type {PipelineCoordinator|null} */
    this.pipelineCoordinator = null;
  }

  async initialize() {
    await super.initialize();
    
    // NEW: Initialize pipeline coordinator if enabled
    if (this.usePipeline) {
      try {
        const { PipelineCoordinator } = await import('./pipeline-coordinator.js');
        this.pipelineCoordinator = new PipelineCoordinator(this.embedder, {
          queueDepth: this.batchConcurrency,
          onBatchComplete: (result) => {
            log.debug(`Pipeline batch ${result.batchIndex} complete`);
          }
        });
        log.info('[GPU Processor] Pipeline mode enabled');
      } catch (err) {
        log.warn('[GPU Processor] Pipeline init failed, using serial mode', { error: err.message });
        this.usePipeline = false;
      }
    }
  }

  /**
   * Process chunks - routes to pipeline or serial based on config
   * @param {Array} chunks
   * @returns {Promise<Array>}
   */
  async processChunks(chunks) {
    // Use pipeline if available and enabled
    if (this.pipelineCoordinator && this.usePipeline) {
      return this._processChunksPipeline(chunks);
    }
    // Fallback to existing serial implementation
    return this._processChunksSerial(chunks);
  }

  /**
   * NEW: Pipeline-parallel chunk processing
   * @private
   */
  async _processChunksPipeline(chunks) {
    const totalBatches = Math.ceil(chunks.length / this.batchSize);
    log.debug(`Processing ${chunks.length} chunks via pipeline (${totalBatches} batches)`);
    
    // Split chunks into batches of texts
    const batches = [];
    const batchChunks = [];
    for (let i = 0; i < chunks.length; i += this.batchSize) {
      const batch = chunks.slice(i, i + this.batchSize);
      batches.push(batch.map(c => c.text));
      batchChunks.push(batch);
    }
    
    try {
      // Process via pipeline coordinator
      const inferenceResults = await this.circuitBreaker.execute(
        () => this.pipelineCoordinator.processBatches(batches),
        () => this._cpuFallbackAllChunks(chunks)
      );
      
      // Map inference results back to chunk results
      const results = [];
      for (let i = 0; i < inferenceResults.length; i++) {
        const ir = inferenceResults[i];
        const batch = batchChunks[i];
        const embedDim = ir.dims[1];
        
        for (let j = 0; j < batch.length; j++) {
          const start = j * embedDim;
          const vector = new Float32Array(ir.embeddings.slice(start, start + embedDim));
          const norm = this.computeNorm(vector);
          results.push(this.buildSuccessResult(batch[j], vector, norm));
        }
      }
      
      return results;
    } catch (err) {
      log.warn('Pipeline processing failed, falling back to serial', { error: err.message });
      return this._processChunksSerial(chunks);
    }
  }

  /**
   * Renamed from processChunks - existing serial implementation
   * @private
   */
  async _processChunksSerial(chunks) {
    // ... existing processChunks implementation unchanged ...
    const queue = new AsyncBatchQueue(this.batchConcurrency);
    // ... rest of existing code ...
  }

  async dispose() {
    if (this.pipelineCoordinator) {
      this.pipelineCoordinator.dispose();
      this.pipelineCoordinator = null;
    }
    await super.dispose();
  }
}
```

**Why This Design**:
- Feature flag `usePipeline` enables gradual rollout and easy rollback
- Lazy initialization of coordinator delays cost until first use
- Fallback chain: Pipeline → Serial → CPU ensures reliability
- No API changes — `processChunks()` signature unchanged

**Covers**: REQ-004

---

## API Contract

<!-- No HTTP endpoints - this is internal embedding API -->

### Public API Changes: None

The external API remains unchanged. All changes are internal implementation details.

```javascript
// BEFORE and AFTER - identical API surface
const processor = new GpuEmbeddingProcessor(config);
await processor.initialize();
const results = await processor.processChunks(chunks);  // Same signature
await processor.dispose();
```

### New Configuration Options

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `usePipeline` | boolean | `true` | Enable pipeline parallelism |
| `pipelineQueueDepth` | number | `2` | Max pre-tokenized batches to buffer |

### Internal Method Signatures (New)

| Method | Signature | Description |
|--------|-----------|-------------|
| `TokenizationStage.tokenize` | `(texts: string[], index: number) → Promise<TokenizedBatch>` | Pre-tokenize a batch |
| `InferenceStage.infer` | `(batch: TokenizedBatch) → Promise<InferenceResult>` | Run inference on tokens |
| `PipelineCoordinator.processBatches` | `(batches: string[][]) → Promise<InferenceResult[]>` | Process all batches |

---

## Data Models

### TokenizedBatch

```typescript
interface TokenizedBatch {
  batchIndex: number;              // For result ordering
  inputIds: {
    data: BigInt64Array;           // Token IDs
    dims: [number, number];        // [batchSize, seqLen]
  };
  attentionMask: {
    data: BigInt64Array;           // 1 for real tokens, 0 for padding
    dims: [number, number];
  };
  texts: string[];                 // Original texts for error recovery
  tokenizeTimeMs: number;          // Profiling metric
}
```

### InferenceResult

```typescript
interface InferenceResult {
  batchIndex: number;
  embeddings: Float32Array;        // Flattened [batchSize * embeddingDim]
  dims: [number, number];          // [batchSize, embeddingDim]
  inferenceTimeMs: number;
}
```

### Relationships

```mermaid
erDiagram
    CHUNKS ||--o{ TOKENIZED_BATCH : "tokenize"
    TOKENIZED_BATCH ||--|| INFERENCE_RESULT : "infer"
    INFERENCE_RESULT ||--o{ EMBEDDING_RESULT : "unpack"
```

---

## Security Considerations

<!-- Security is minimal for this internal component -->

| Concern | Mitigation | Implementation |
|---------|------------|----------------|
| Memory exhaustion | Bounded queue depth | `queueDepth` config limits pre-tokenized tensors |
| Tensor data leakage | No external exposure | All tensors internal, disposed after use |
| Error message leakage | Generic error messages | Wrap internal errors before logging |
| Resource cleanup | Explicit disposal | `dispose()` method cleans all stages |

### Sensitive Data Handling

| Data Type | Storage | Transmission | Access |
|-----------|---------|--------------|--------|
| Input texts | Memory only | N/A (internal) | Discarded after tokenization |
| Embeddings | Memory only | N/A (internal) | Returned to caller |
| Tensors | GPU/CPU memory | N/A (internal) | Disposed after inference |

---

## Design Decisions (ADR-style)

### Decision 1: Direct Tokenizer/Model Access vs Worker Threads

**Context**: We need to run tokenization in parallel with GPU inference. Two approaches: (1) Access `pipeline.tokenizer` and `pipeline.model` separately in the main thread, or (2) Move tokenization to a worker thread.

**Decision**: Use direct tokenizer/model access in main thread with async coordination

**Why**: 
- transformers.js v3.x exposes `pipeline.tokenizer` and `pipeline.model` as documented APIs
- Worker threads add IPC overhead (~5-10ms per batch for tensor serialization)
- Main thread async is sufficient since tokenization doesn't block GPU
- Simpler implementation with fewer failure modes

**Alternatives Rejected**:
| Alternative | Rejected Because |
|-------------|------------------|
| Worker thread tokenization | IPC serialization of tensors adds 5-10ms overhead per batch; complexity not justified for 30-50ms tokenization time |
| Web Workers (via workerize) | Node.js worker_threads preferred; Web Worker polyfills have compatibility issues |
| Shared memory tensors | SharedArrayBuffer requires CORS headers; not applicable in MCP server context |

**Trade-offs**:
- ✅ Simple async coordination, no IPC overhead
- ✅ Direct tensor handoff (zero-copy potential)
- ⚠️ Tokenization still runs on main thread (but doesn't block GPU)
- ⚠️ Very long tokenization could delay inference start

---

### Decision 2: Queue Depth 2 vs Dynamic Sizing

**Context**: How many pre-tokenized batches should we buffer? Too few = GPU starvation, too many = memory bloat.

**Decision**: Fixed queue depth of 2 (configurable via `pipelineQueueDepth`)

**Why**:
- Tokenization takes ~30-50ms per batch, inference takes ~100-150ms
- Queue of 2 means: while GPU processes batch N, CPU tokenizes N+1, N+2 ready when N finishes
- Memory overhead: 2 × batchSize × seqLen × 8 bytes ≈ 2 × 32 × 512 × 8 = 256KB per buffer
- Fixed depth is predictable; dynamic sizing adds complexity for marginal gain

**Alternatives Rejected**:
| Alternative | Rejected Because |
|-------------|------------------|
| Queue depth 1 | GPU may idle waiting for tokenization; defeats pipeline purpose |
| Queue depth 4+ | Diminishing returns; memory overhead grows; 2 is sufficient for timing ratio |
| Dynamic (inference_time / tokenize_time) | Adds complexity; timing varies; fixed depth simpler |

**Trade-offs**:
- ✅ Predictable memory usage
- ✅ Simple implementation
- ⚠️ May not be optimal for all hardware (configurable mitigates)

---

### Decision 3: Tensor Format - ONNX Direct vs Reconstruct

**Context**: `pipeline.tokenizer` returns tensors. What format should we pass to `pipeline.model`?

**Decision**: Use `return_tensors: 'onnx'` and pass directly to model

**Why**:
- transformers.js tokenizer supports `return_tensors: 'onnx'` which returns tensors compatible with ONNX session
- Model's `__call__` accepts `{input_ids, attention_mask}` object
- Avoids tensor reconstruction/conversion overhead
- Matches internal pipeline implementation

**Alternatives Rejected**:
| Alternative | Rejected Because |
|-------------|------------------|
| Return arrays, reconstruct tensors | Extra allocation and conversion; unnecessary overhead |
| Use pt (PyTorch) format | Not supported in ONNX runtime; would need conversion |
| Custom tensor class | Would need to match ONNX expected format anyway |

**Trade-offs**:
- ✅ Zero conversion overhead
- ✅ Consistent with internal pipeline behavior
- ⚠️ Coupled to transformers.js tensor format (low risk - stable API)

---

## Error Handling

| Error Type | Code | Error Code | Handling Strategy |
|------------|------|------------|-------------------|
| Tokenization failure | N/A | `TOKENIZE_ERROR` | Fall back to serial mode for affected batch |
| Inference failure | N/A | `INFERENCE_ERROR` | Circuit breaker → CPU fallback |
| Memory exhaustion | N/A | `OOM_ERROR` | Reduce batch size, retry |
| Pipeline init failure | N/A | `PIPELINE_INIT_ERROR` | Disable pipeline, use serial mode |
| Invalid tensor shape | N/A | `TENSOR_SHAPE_ERROR` | Log warning, skip batch |

---

## Testing Strategy

### By Requirement Priority

| Priority | Test Type | Coverage |
|----------|-----------|----------|
| P1 (Correctness) | Unit + Integration | 100% |
| P2 (Performance) | Benchmark | Verify >60% utilization |
| P3 (Edge cases) | Unit | All error paths |

### Test Plan

| Component | Test Type | Framework | Location |
|-----------|-----------|-----------|----------|
| TokenizationStage | Unit | Vitest | `test/tokenization-stage.test.js` |
| InferenceStage | Unit | Vitest | `test/inference-stage.test.js` |
| PipelineCoordinator | Integration | Vitest | `test/pipeline-coordinator.test.js` |
| GpuProcessor (modified) | Integration | Vitest | `test/gpu-processor.test.js` (extend) |
| End-to-end pipeline | E2E | Vitest | `test/embedding-pipeline.test.js` |

### Test Cases from Requirements

| REQ ID | Test Case | Type | Automated |
|--------|-----------|------|-----------|
| REQ-001 | Tokenizer produces valid ONNX tensors | Unit | ✅ |
| REQ-001 | Tokenizer handles empty batch | Unit | ✅ |
| REQ-001 | Tokenizer handles max length truncation | Unit | ✅ |
| REQ-002 | Inference produces correct embedding dims | Unit | ✅ |
| REQ-002 | Mean pooling matches pipeline output | Integration | ✅ |
| REQ-003 | Pipeline overlaps tokenization and inference | Integration | ✅ |
| REQ-003 | Pipeline handles GPU failure gracefully | Integration | ✅ |
| REQ-004 | processChunks output identical serial vs pipeline | Integration | ✅ |
| REQ-004 | usePipeline=false uses serial mode | Unit | ✅ |

### Performance Verification

```javascript
// test/profiling/pipeline-benchmark.js
// Verify GPU utilization improvement
test('pipeline achieves >60% GPU utilization', async () => {
  const timeline = new UtilizationTimeline();
  // ... run pipeline processing ...
  const utilization = timeline.calculateUtilization();
  expect(utilization.gpuUtilization).toBeGreaterThan(60);
});
```

---

## Files Summary

### Files to CREATE

| File | Component | Purpose | Est. Lines |
|------|-----------|---------|------------|
| `src/embedding/tokenization-stage.js` | TokenizationStage | Pre-tokenize batches using pipeline.tokenizer | ~80 |
| `src/embedding/inference-stage.js` | InferenceStage | Run ONNX model on pre-tokenized tensors | ~120 |
| `src/embedding/pipeline-coordinator.js` | PipelineCoordinator | Orchestrate parallel tokenization/inference | ~150 |
| `test/tokenization-stage.test.js` | Tests | Unit tests for TokenizationStage | ~100 |
| `test/inference-stage.test.js` | Tests | Unit tests for InferenceStage | ~100 |
| `test/pipeline-coordinator.test.js` | Tests | Integration tests for pipeline | ~150 |

### Files to MODIFY

| File | Changes | Risk | Backup Plan |
|------|---------|------|-------------|
| `src/embedding/gpu-processor.js` | Add pipeline mode, route processChunks | 🟡 Medium | `usePipeline=false` disables |
| `src/core/config.js` | Add `usePipeline`, `pipelineQueueDepth` options | 🟢 Low | Defaults maintain current behavior |
| `test/profiling/utilization-profile.js` | Add pipeline-specific instrumentation | 🟢 Low | Profiling only, not production |

---

## Integration Architecture

<!-- How this feature integrates with existing codebase -->

### Entry Point Diagram

```mermaid
flowchart LR
    subgraph Existing["Existing System"]
        CONFIG[config.js] --> GPU[GpuProcessor]
        GPU --> QUEUE[AsyncBatchQueue]
        GPU --> EMBEDDER[pipeline.embedder]
    end
    subgraph New["Pipeline Components"]
        COORD[PipelineCoordinator]
        TOK[TokenizationStage]
        INF[InferenceStage]
    end
    GPU -->|"if usePipeline"| COORD
    COORD --> TOK
    COORD --> INF
    TOK -->|"uses"| EMBEDDER
    INF -->|"uses"| EMBEDDER
```

### Integration Points

| Integration Type | File to Modify | Specific Change | Location/Line |
|------------------|----------------|-----------------|---------------|
| Feature Flag | `src/core/config.js` | Add `usePipeline: true` default | `embedding` config section |
| Processor Init | `src/embedding/gpu-processor.js` | Import and init PipelineCoordinator | `initialize()` method |
| Process Routing | `src/embedding/gpu-processor.js` | Route to pipeline or serial | `processChunks()` method |
| Disposal | `src/embedding/gpu-processor.js` | Dispose coordinator | `dispose()` method |

### Integration Dependencies

| This Feature Needs | From Existing | How to Access |
|--------------------|---------------|---------------|
| Tokenizer instance | `this.embedder.tokenizer` | transformers.js pipeline property |
| Model instance | `this.embedder.model` | transformers.js pipeline property |
| CircuitBreaker | `this.circuitBreaker` | Existing GPU processor property |
| Logger | `gpuLog` | Import from `../utils/logger.js` |
| Config | `this.config` | Passed to constructor |

---

## Requirements Traceability

<!-- Every requirement mapped to implementation -->

| REQ ID | Requirement | Component | API | Test Strategy |
|--------|-------------|-----------|-----|---------------|
| REQ-001 | Separate tokenization from inference | TokenizationStage | `tokenize(texts, index)` | Unit + Integration |
| REQ-002 | Feed pre-tokenized tensors to GPU | InferenceStage | `infer(tokenizedBatch)` | Unit + Integration |
| REQ-003 | Enable pipeline overlap (parallel execution) | PipelineCoordinator | `processBatches(batches)` | Integration + Benchmark |
| REQ-004 | Maintain backward compatibility | GpuProcessor (modified) | `processChunks()` unchanged | Integration |
| REQ-005 | CpuProcessor unchanged | N/A | N/A | Regression test |

---

## Risk Assessment

### What Could Break?

| Risk | Likelihood | Impact | Mitigation |
|------|------------|--------|------------|
| transformers.js doesn't expose tokenizer/model | 🟢 Low | 🔴 High | Verified in v3.x; fallback to serial mode |
| Tensor format mismatch | 🟡 Medium | 🟡 Medium | Unit tests verify tensor shapes; fallback |
| Memory leak from tensor accumulation | 🟡 Medium | 🟡 Medium | Bounded queue; explicit disposal |
| Pipeline slower than serial (overhead) | 🟢 Low | 🟢 Low | Benchmark before enabling by default |
| CircuitBreaker state corruption | 🟢 Low | 🟡 Medium | Existing battle-tested implementation |

### Rollback Strategy

1. **Immediate**: Set `usePipeline: false` in config — reverts to serial mode
2. **Code rollback**: Revert changes to `gpu-processor.js` — new files unused
3. **Full rollback**: Delete new files, revert all changes

### Validation Before Merge

- [ ] All existing tests pass
- [ ] Pipeline produces identical embeddings to serial mode
- [ ] GPU utilization >60% (up from ~40%)
- [ ] No memory leaks in 1000+ chunk processing
- [ ] Performance regression test: pipeline not slower than serial

---

## Questions Answered

### 1. Can we access transformers.js tokenizer and model separately?

**Yes.** In transformers.js v3.x, the pipeline object exposes:
- `pipeline.tokenizer` — The tokenizer instance with `__call__(texts, options)`
- `pipeline.model` — The ONNX model wrapper with `__call__({input_ids, attention_mask})`

### 2. What tensor format does the model expect?

The model expects an object with:
```javascript
{
  input_ids: { data: BigInt64Array, dims: [batchSize, seqLen] },
  attention_mask: { data: BigInt64Array, dims: [batchSize, seqLen] }
}
```
Use `return_tensors: 'onnx'` in tokenizer options to get this format.

### 3. How to handle variable-length tokenization in pre-batch?

The tokenizer's `padding: true` option pads all sequences to the longest in the batch. The `attention_mask` tensor indicates real tokens (1) vs padding (0). Mean pooling uses the attention mask to ignore padding.

### 4. Should we use worker threads for tokenization?

**No.** Worker threads add IPC overhead for tensor serialization (~5-10ms). Since tokenization (~30-50ms) is shorter than inference (~100-150ms), main thread async coordination is sufficient. The GPU doesn't wait for CPU; it processes while tokenization happens asynchronously.

---

## Quality Self-Check

Before marking complete, verify:

- [x] All REQ-XXX are mapped to components
- [x] Sequence diagrams show happy path AND error path
- [x] State diagram included (pipeline state machine)
- [x] API contract defined (internal methods documented)
- [x] Security considerations documented
- [x] At least 2 alternatives were considered for major decisions (3 ADRs)
- [x] Trade-offs are documented (both pros and cons)
- [x] Mermaid diagrams render correctly
- [x] File paths are specific (not generic)
- [x] Error handling is defined

---

## → Next Phase

**Output**: This design.md  
**Next**: tasks.md (Phase 4)  
**Handoff**: Ready for `ouroboros-tasks` agent
