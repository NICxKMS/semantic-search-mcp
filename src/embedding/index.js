/**
 * Embedding Module Index
 * 
 * Factory and processor exports for embedding generation.
 * Supports CPU and GPU (DirectML) backends with automatic fallback.
 * 
 * @module embedding
 */

import { resolveDevice } from './detector.js';
import { CpuEmbeddingProcessor } from './cpu-processor.js';
import { GpuEmbeddingProcessor } from './gpu-processor.js';
import { embeddingLog as log } from '../utils/logger.js';

// Re-export classes for direct access if needed
export { EmbeddingProcessor, DeviceType } from './processor.js';
export { CpuEmbeddingProcessor } from './cpu-processor.js';
export { GpuEmbeddingProcessor } from './gpu-processor.js';

// Pipeline decoupling exports (ADR-002)
export { TokenizationStage } from './tokenization-stage.js';
export { InferenceStage } from './inference-stage.js';
export { PipelineCoordinator } from './pipeline-coordinator.js';

// Circuit breaker for fault tolerance
export { CircuitBreaker, CircuitState, CIRCUIT_BREAKER_DEFAULTS } from './circuit-breaker.js';

// Import DeviceType for internal use
import { DeviceType } from './processor.js';

/**
 * Factory function to create the appropriate embedding processor
 * Abstracts away all device detection and initialization differences
 * 
 * @param {object} config - Configuration object with device, embeddingModel, etc.
 * @returns {Promise<import('./embedding-processor.js').EmbeddingProcessor>} Initialized processor
 */
export async function createProcessor(config) {
  // Resolve device (auto → dml or cpu)
  const device = await resolveDevice(config.device || DeviceType.AUTO);
  
  // Create a local config copy with resolved device (don't mutate frozen config)
  const resolvedConfig = { ...config, device };
  
  log.info(`Creating ${device === DeviceType.CPU ? 'CPU' : 'GPU'} processor...`);
  
  // Create appropriate processor
  let processor;
  if (device === DeviceType.CPU) {
    processor = new CpuEmbeddingProcessor(resolvedConfig);
  } else {
    processor = new GpuEmbeddingProcessor(resolvedConfig);
  }
  
  // Initialize the model
  await processor.initialize();
  
  // Warmup to reduce first-query latency
  const warmupStart = Date.now();
  await processor.warmup();
  log.withTime('Warmup complete', Date.now() - warmupStart);
  
  return processor;
}
