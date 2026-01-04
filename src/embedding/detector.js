/**
 * GPU Device Auto-Detection
 * 
 * Strategy:
 * - CPU: Use @huggingface/transformers with ONNX WASM backend
 * - DML: DirectML for Windows GPU via @huggingface/transformers
 */

import { gpuLog as log } from "../utils/logger.js";
import { DeviceType } from './processor.js';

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
    log.info('DirectML detected - using Windows GPU acceleration');
    return DeviceType.GPU;
  }
  
  log.info('Using CPU');
  return DeviceType.CPU;
}

/**
 * Validate device string
 */
export function validateDevice(device) {
  const validDevices = [DeviceType.AUTO, DeviceType.GPU, DeviceType.CPU];
  const normalized = String(device).toLowerCase().trim();
  
  if (normalized === 'webgpu' || normalized === 'cuda') {
    log.warn(`"${normalized}" not supported in Node.js, using "dml" for Windows GPU`);
    return DeviceType.GPU;
  }
  
  if (validDevices.includes(normalized)) {
    return normalized;
  }
  
  log.warn(`Invalid device "${device}", falling back to "auto"`);
  return DeviceType.AUTO;
}

/**
 * Resolve "auto" to actual device
 */
export async function resolveDevice(configuredDevice) {
  const device = validateDevice(configuredDevice);
  
  if (device === DeviceType.AUTO) {
    return await detectBestDevice();
  }
  
  return device;
}

/**
 * Check if device is compatible with worker threads
 */
export function isWorkerCompatible(device) {
  return device === DeviceType.CPU;
}
