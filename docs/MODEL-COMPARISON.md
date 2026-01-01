# Embedding Model Comparison Guide

> Comprehensive guide for selecting the optimal embedding model for your semantic search needs.

## Overview

The semantic-search-mcp project supports **15 embedding models** from various model families, each optimized for different use cases. This guide helps you choose the right model based on your performance requirements, quality expectations, and resource constraints.

### Quick Recommendation

| Priority | Recommended Model | Why |
|----------|-------------------|-----|
| ⚡ Speed | `all-MiniLM-L6-v2` | Fastest inference, smallest memory footprint |
| ⚖️ Balanced | `bge-small-en-v1.5` | +20% retrieval quality, 2× context window |
| 🎯 Quality | `bge-base-en-v1.5` | Best retrieval scores, production-grade |

---

## Supported Models

### Model Family Overview

| Family | Models | Best For |
|--------|--------|----------|
| **MiniLM** | 2 models | Speed-critical applications |
| **MPNet** | 2 models | General-purpose embeddings |
| **E5** | 3 models | Asymmetric retrieval (query→document) |
| **BGE** | 3 models | High-quality retrieval |
| **Code-specific** | 2 models | Source code understanding |

### Complete Model Reference

| Model | Parameters | Dimensions | Max Tokens | Notes |
|-------|------------|------------|------------|-------|
| `all-MiniLM-L6-v2` | 22.7M | 384 | 256 | Default model, fastest |
| `all-MiniLM-L12-v2` | 33.4M | 384 | 256 | Deeper MiniLM variant |
| `all-mpnet-base-v2` | 109M | 768 | 384 | Strong general embeddings |
| `paraphrase-mpnet-base-v2` | 109M | 768 | 384 | Optimized for paraphrase |
| `e5-small-v2` | 33.4M | 384 | 512 | Requires query prefix |
| `e5-base-v2` | 109M | 768 | 512 | Requires query prefix |
| `e5-large-v2` | 335M | 1024 | 512 | Requires query prefix |
| `bge-small-en-v1.5` | 33.4M | 384 | 512 | **Recommended balanced** |
| `bge-base-en-v1.5` | 109M | 768 | 512 | **Recommended quality** |
| `bge-large-en-v1.5` | 335M | 1024 | 512 | Maximum quality |
| `codebert-base` | 125M | 768 | 512 | Code understanding |
| `graphcodebert-base` | 125M | 768 | 512 | Code + data flow |

---

## MTEB Benchmark Comparison

[MTEB (Massive Text Embedding Benchmark)](https://huggingface.co/spaces/mteb/leaderboard) is the standard benchmark for evaluating embedding models.

### Performance Scores

| Model | MTEB Average | Retrieval Score | Relative Speed |
|-------|--------------|-----------------|----------------|
| `all-MiniLM-L6-v2` | ~56.26 | ~43.0 | ⚡⚡⚡⚡⚡ (1.0×) |
| `bge-small-en-v1.5` | 62.17 | 51.68 | ⚡⚡⚡⚡ (1.5×) |
| `e5-small-v2` | 59.93 | 49.04 | ⚡⚡⚡⚡ (1.5×) |
| `bge-base-en-v1.5` | 63.55 | 53.25 | ⚡⚡⚡ (3×) |
| `e5-base-v2` | 61.50 | 50.29 | ⚡⚡⚡ (3×) |
| `bge-large-en-v1.5` | 64.23 | 54.29 | ⚡⚡ (10×) |

### Key Insights

1. **BGE outperforms E5** at equivalent sizes
2. **bge-small-en-v1.5 vs all-MiniLM-L6-v2**:
   - +20% better retrieval quality (51.68 vs 43.0)
   - 2× longer context window (512 vs 256 tokens)
   - ~1.5× slower inference
3. **Diminishing returns**: Large models offer only marginal gains over base variants

---

## Use Case Recommendations

### 🚀 High-Throughput / Low-Latency

**Best Choice:** `all-MiniLM-L6-v2`

```json
{
  "embedding": {
    "model": "Xenova/all-MiniLM-L6-v2"
  }
}
```

**When to use:**
- Real-time search applications
- Resource-constrained environments
- Very large codebases (>100k files)
- Initial prototyping

---

### ⚖️ Balanced Performance (Recommended)

**Best Choice:** `bge-small-en-v1.5`

```json
{
  "embedding": {
    "model": "Xenova/bge-small-en-v1.5"
  }
}
```

**When to use:**
- Most production workloads
- Medium-sized codebases
- When search quality matters
- Best quality-per-compute ratio

---

### 🎯 Maximum Quality

**Best Choice:** `bge-base-en-v1.5`

```json
{
  "embedding": {
    "model": "Xenova/bge-base-en-v1.5"
  }
}
```

**When to use:**
- Quality-critical applications
- Smaller codebases where speed is less important
- Complex semantic queries
- Production systems with adequate resources

---

### 💻 Code-Specific Search

**Best Choice:** `codebert-base` or `graphcodebert-base`

```json
{
  "embedding": {
    "model": "Xenova/codebert-base"
  }
}
```

**When to use:**
- Pure source code search (no documentation)
- Code similarity detection
- Clone detection
- Understanding code semantics beyond text matching

**Note:** General models like BGE often perform well on code too, due to their training data diversity.

---

## Configuration Guide

### Changing the Default Model

Edit `src/core/config.js` or provide a custom `config.json`:

```json
{
  "embedding": {
    "model": "Xenova/bge-small-en-v1.5",
    "batchSize": 32,
    "useGpu": true
  },
  "chunking": {
    "maxChunkSize": 512,
    "overlap": 50
  }
}
```

### Adjusting Chunk Size for Model

Match your chunk size to the model's token limit:

| Model Family | Max Tokens | Recommended `maxChunkSize` |
|--------------|------------|---------------------------|
| MiniLM | 256 | 200-250 |
| MPNet | 384 | 300-350 |
| E5 / BGE / CodeBERT | 512 | 400-500 |

### GPU Acceleration

All models support GPU acceleration via WebGPU when available:

```json
{
  "embedding": {
    "useGpu": true
  }
}
```

---

## Query Prefix Notes

### E5 Models

E5 models are trained with specific prefixes for asymmetric retrieval:

| Context | Prefix | Example |
|---------|--------|---------|
| Query | `query: ` | `query: how to parse JSON` |
| Document | `passage: ` | `passage: The JSON.parse() method...` |

**Implementation:** The system automatically adds prefixes when E5 models are detected.

### BGE Models

BGE models can optionally use a query prefix for improved retrieval:

| Context | Prefix | Required |
|---------|--------|----------|
| Query | `Represent this sentence for searching relevant passages: ` | Optional |
| Document | (none) | N/A |

**Note:** BGE works well without prefixes. The prefix provides marginal improvement (~1-2%) for retrieval tasks.

---

## Migration Guide

### Switching from MiniLM to BGE

1. **Update configuration:**
   ```json
   {
     "embedding": {
       "model": "Xenova/bge-small-en-v1.5"
     },
     "chunking": {
       "maxChunkSize": 450
     }
   }
   ```

2. **Clear existing cache:**
   ```bash
   npm run clear-cache
   ```

3. **Re-index your codebase:**
   The system will automatically re-index on next search.

### Considerations

- **Cache invalidation:** Changing models invalidates the embedding cache
- **Index size:** Higher-dimension models (768 vs 384) produce ~2× larger indexes
- **First-run time:** Larger models take longer to download initially

---

## Performance Benchmarks

### Indexing Speed (10k files)

| Model | Time | Memory |
|-------|------|--------|
| `all-MiniLM-L6-v2` | ~2 min | ~500 MB |
| `bge-small-en-v1.5` | ~3 min | ~600 MB |
| `bge-base-en-v1.5` | ~6 min | ~1.2 GB |

### Search Latency (p95)

| Model | CPU | GPU |
|-------|-----|-----|
| `all-MiniLM-L6-v2` | ~15ms | ~5ms |
| `bge-small-en-v1.5` | ~25ms | ~8ms |
| `bge-base-en-v1.5` | ~50ms | ~15ms |

*Benchmarks on Apple M1 Pro, 16GB RAM. Results vary by hardware.*

---

## Summary

| If You Need... | Choose |
|----------------|--------|
| Fastest possible | `all-MiniLM-L6-v2` |
| Best value | `bge-small-en-v1.5` ⭐ |
| Best quality | `bge-base-en-v1.5` |
| Code-specific | `codebert-base` |
| Maximum context | `e5-large-v2` (512 tokens, 1024 dim) |

**Default recommendation:** Start with `bge-small-en-v1.5` for the best balance of speed and quality, then adjust based on your specific needs.
