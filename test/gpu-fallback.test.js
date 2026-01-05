import { describe, it, expect, vi } from 'vitest';
import { GpuEmbeddingProcessor } from '../src/embedding/gpu-processor.js';

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function createBatch(text = 'hello') {
  return [{ text, file: 'file.js', startLine: 1, endLine: 1 }];
}

describe('GPU CPU fallback', () => {
  it('initializes CPU fallback via initialize() (not initializeModel)', async () => {
    const processor = new GpuEmbeddingProcessor({
      embeddingModel: 'Xenova/all-MiniLM-L6-v2'
    });

    processor._cpuPrewarmPromise = Promise.resolve();

    const cpuFallback = {
      initialized: false,
      initialize: vi.fn(async () => {
        cpuFallback.initialized = true;
      }),
      warmup: vi.fn(async () => {}),
      processChunks: vi.fn(async () => [{ success: true }]),
      initializeModel: vi.fn(async () => {
        throw new Error('initializeModel should not be called');
      })
    };

    processor.cpuFallback = cpuFallback;

    const result = await processor._cpuFallbackBatch(createBatch(), 1, 1);

    expect(cpuFallback.initialize).toHaveBeenCalledTimes(1);
    expect(cpuFallback.initializeModel).not.toHaveBeenCalled();
    expect(cpuFallback.processChunks).toHaveBeenCalledTimes(1);
    expect(result).toEqual([{ success: true }]);
  });

  it('guards concurrent fallback initialization to a single initialize()', async () => {
    const processor = new GpuEmbeddingProcessor({
      embeddingModel: 'Xenova/all-MiniLM-L6-v2'
    });

    processor._cpuPrewarmPromise = Promise.resolve();

    const cpuFallback = {
      initialized: false,
      initialize: vi.fn(async () => {
        await delay(10);
        cpuFallback.initialized = true;
      }),
      warmup: vi.fn(async () => {}),
      processChunks: vi.fn(async () => [])
    };

    processor.cpuFallback = cpuFallback;

    const batch = createBatch('concurrent');
    await Promise.all([
      processor._cpuFallbackBatch(batch, 1, 2),
      processor._cpuFallbackBatch(batch, 2, 2)
    ]);

    expect(cpuFallback.initialize).toHaveBeenCalledTimes(1);
    expect(cpuFallback.processChunks).toHaveBeenCalledTimes(2);
  });
});