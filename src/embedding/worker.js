/**
 * Embedding Worker Thread
 * 
 * ARCHITECTURE NOTE: This worker duplicates some logic from EmbeddingProcessor.
 * This is INTENTIONAL — worker threads must be self-contained and cannot share
 * objects with the main thread. The embedder and processing logic cannot be
 * imported from the processor classes because:
 * 1. Workers run in isolated V8 contexts
 * 2. Complex objects (like the embedder) cannot be serialized via postMessage
 * 3. Each worker must initialize its own model instance
 */
import { parentPort, workerData } from "worker_threads";
import { pipeline } from "@huggingface/transformers";
import { computeVectorNorm } from "../utils/vector-math.js";

let embedder = null;

// Initialize the embedding model once when worker starts
async function initializeEmbedder() {
  if (!embedder) {
    const options = {};
    if (workerData.dtype) {
      options.dtype = workerData.dtype;
    }
    embedder = await pipeline("feature-extraction", workerData.embeddingModel, options);
  }
  return embedder;
}

/**
 * Process chunks with optimized single-text embedding
 * Note: Batch processing with transformers.js WASM backend doesn't improve speed
 * because it loops internally. Single calls are actually faster.
 */
async function processChunks(chunks) {
  const embedder = await initializeEmbedder();
  const results = [];

  for (const chunk of chunks) {
    try {
      const output = await embedder(chunk.text, { pooling: "mean", normalize: true });
      const vector = new Float32Array(output.data);
      
      // Use shared utility for norm computation
      const norm = computeVectorNorm(vector);
      
      results.push({
        file: chunk.file,
        startLine: chunk.startLine,
        endLine: chunk.endLine,
        content: chunk.text,
        vector,
        norm,  // Pre-computed L2 norm
        success: true
      });
    } catch (error) {
      results.push({
        file: chunk.file,
        startLine: chunk.startLine,
        endLine: chunk.endLine,
        error: error.message,
        success: false
      });
    }
  }

  return results;
}

// Listen for messages from main thread
parentPort.on("message", async (message) => {
  if (message.type === "process") {
    try {
      const results = await processChunks(message.chunks);
      parentPort.postMessage({ type: "results", results, batchId: message.batchId });
    } catch (error) {
      parentPort.postMessage({ type: "error", error: error.message, batchId: message.batchId });
    }
  } else if (message.type === "shutdown") {
    // Issue 9: Dispose embedder to prevent GPU memory leak
    await embedder?.dispose?.();
    process.exit(0);
  }
});

// Signal that worker is ready
initializeEmbedder().then(() => {
  parentPort.postMessage({ type: "ready" });
}).catch((error) => {
  parentPort.postMessage({ type: "error", error: error.message });
});
