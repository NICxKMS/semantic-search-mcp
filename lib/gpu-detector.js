/**
 * GPU Device Auto-Detection
 * 
 * Strategy:
 * - CPU: Use @xenova/transformers (works with worker threads)
 * - DML: DirectML for Windows GPU via @huggingface/transformers
 */

/**
 * Check if DirectML (Windows GPU) is available
 */
async function isDmlAvailable() {
  try {
    if (process.platform !== 'win32') {
      return false;
    }
    await import('@huggingface/transformers');
    return true;
  } catch {
    return false;
  }
}

/**
 * Detect the best available device
 */
export async function detectBestDevice() {
  if (await isDmlAvailable()) {
    console.error('[GPU] DirectML detected - using Windows GPU acceleration');
    return 'dml';
  }
  
  console.error('[GPU] Using CPU');
  return 'cpu';
}

/**
 * Validate device string
 */
export function validateDevice(device) {
  const validDevices = ['auto', 'dml', 'cpu'];
  const normalized = String(device).toLowerCase().trim();
  
  if (normalized === 'webgpu' || normalized === 'cuda') {
    console.error(`[GPU] "${normalized}" not supported in Node.js, using "dml" for Windows GPU`);
    return 'dml';
  }
  
  if (validDevices.includes(normalized)) {
    return normalized;
  }
  
  console.error(`[GPU] Invalid device "${device}", falling back to "auto"`);
  return 'auto';
}

/**
 * Resolve "auto" to actual device
 */
export async function resolveDevice(configuredDevice) {
  const device = validateDevice(configuredDevice);
  
  if (device === 'auto') {
    return await detectBestDevice();
  }
  
  return device;
}

/**
 * Check if device is compatible with worker threads
 */
export function isWorkerCompatible(device) {
  return device === 'cpu';
}

/**
 * Get the appropriate pipeline function based on device
 */
export async function getPipeline(device) {
  if (device === 'cpu') {
    const { pipeline } = await import('@xenova/transformers');
    return pipeline;
  } else {
    const { pipeline } = await import('@huggingface/transformers');
    return { pipeline };
  }
}
