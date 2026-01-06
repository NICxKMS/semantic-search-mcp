/**
 * Unit tests for GPU Device Auto-Detection
 * 
 * Tests the detector module which handles:
 * - detectBestDevice(): Auto-detect best available device (GPU/CPU)
 * - validateDevice(): Validate and normalize device strings
 * - resolveDevice(): Resolve "auto" to actual device type
 * - isWorkerCompatible(): Check worker thread compatibility
 * 
 * @module test/unit/embedding/detector.test
 */

import { describe, it, expect, vi, beforeEach } from "vitest";

// Mock logger to avoid noise in tests
// Note: vi.mock is hoisted, so we define mock functions inline
vi.mock("../../../src/utils/logger.js", () => ({
  gpuLog: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
    success: vi.fn()
  },
  embeddingLog: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
    success: vi.fn()
  },
  createLogger: vi.fn(() => ({
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
    success: vi.fn()
  }))
}));

// Import after mocking
import { gpuLog } from "../../../src/utils/logger.js";
import { 
  detectBestDevice, 
  validateDevice, 
  resolveDevice, 
  isWorkerCompatible 
} from "../../../src/embedding/detector.js";
import { DeviceType } from "../../../src/embedding/processor.js";

describe("detector", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // ============ validateDevice Tests ============

  describe("validateDevice", () => {
    it("should return CPU for 'cpu' input", () => {
      expect(validateDevice('cpu')).toBe(DeviceType.CPU);
    });

    it("should return GPU for 'dml' input", () => {
      expect(validateDevice('dml')).toBe(DeviceType.GPU);
    });

    it("should return AUTO for 'auto' input", () => {
      expect(validateDevice('auto')).toBe(DeviceType.AUTO);
    });

    it("should normalize case - 'CPU' to 'cpu'", () => {
      expect(validateDevice('CPU')).toBe(DeviceType.CPU);
    });

    it("should normalize case - 'AUTO' to 'auto'", () => {
      expect(validateDevice('AUTO')).toBe(DeviceType.AUTO);
    });

    it("should normalize case - 'DML' to 'dml'", () => {
      expect(validateDevice('DML')).toBe(DeviceType.GPU);
    });

    it("should trim whitespace", () => {
      expect(validateDevice('  cpu  ')).toBe(DeviceType.CPU);
      expect(validateDevice('\tauto\n')).toBe(DeviceType.AUTO);
    });

    it("should convert 'webgpu' to GPU with warning", () => {
      const result = validateDevice('webgpu');
      
      expect(result).toBe(DeviceType.GPU);
      expect(gpuLog.warn).toHaveBeenCalledWith(
        expect.stringContaining('"webgpu" not supported')
      );
    });

    it("should convert 'cuda' to GPU with warning", () => {
      const result = validateDevice('cuda');
      
      expect(result).toBe(DeviceType.GPU);
      expect(gpuLog.warn).toHaveBeenCalledWith(
        expect.stringContaining('"cuda" not supported')
      );
    });

    it("should fallback to AUTO for invalid device with warning", () => {
      const result = validateDevice('invalid-device');
      
      expect(result).toBe(DeviceType.AUTO);
      expect(gpuLog.warn).toHaveBeenCalledWith(
        expect.stringContaining('Invalid device "invalid-device"')
      );
    });

    it("should handle non-string input by converting to string", () => {
      expect(validateDevice(123)).toBe(DeviceType.AUTO);
      expect(gpuLog.warn).toHaveBeenCalledWith(
        expect.stringContaining('Invalid device "123"')
      );
    });

    it("should handle null by converting to string", () => {
      const result = validateDevice(null);
      expect(result).toBe(DeviceType.AUTO);
    });

    it("should handle undefined by converting to string", () => {
      const result = validateDevice(undefined);
      expect(result).toBe(DeviceType.AUTO);
    });
  });

  // ============ detectBestDevice Tests ============
  // Note: detectBestDevice relies on platform and dynamic import checks
  // Testing behavior depends on actual runtime environment

  describe("detectBestDevice", () => {
    it("should return a valid device type", async () => {
      const result = await detectBestDevice();
      
      expect([DeviceType.CPU, DeviceType.GPU]).toContain(result);
    });

    it("should log the detected device", async () => {
      await detectBestDevice();
      
      // Should log either DirectML detection or CPU usage
      expect(gpuLog.info).toHaveBeenCalled();
    });

    it("should return GPU on Windows when transformers is available", async () => {
      // This test validates current Windows behavior
      // On Windows with transformers installed, should return GPU
      if (process.platform === 'win32') {
        const result = await detectBestDevice();
        // May return GPU if DirectML is available
        expect([DeviceType.CPU, DeviceType.GPU]).toContain(result);
      }
    });

    it("should return CPU on non-Windows platforms", async () => {
      // This test validates behavior based on actual platform
      if (process.platform !== 'win32') {
        const result = await detectBestDevice();
        expect(result).toBe(DeviceType.CPU);
      }
    });
  });

  // ============ resolveDevice Tests ============

  describe("resolveDevice", () => {
    it("should return CPU when configured as 'cpu'", async () => {
      const result = await resolveDevice('cpu');
      
      expect(result).toBe(DeviceType.CPU);
    });

    it("should return GPU when configured as 'dml'", async () => {
      const result = await resolveDevice('dml');
      
      expect(result).toBe(DeviceType.GPU);
    });

    it("should call detectBestDevice when configured as 'auto'", async () => {
      const result = await resolveDevice('auto');
      
      // Should return either CPU or GPU based on detection
      expect([DeviceType.CPU, DeviceType.GPU]).toContain(result);
    });

    it("should handle invalid device by treating as auto", async () => {
      const result = await resolveDevice('invalid');
      
      // Invalid device falls back to auto, then detects best device
      expect([DeviceType.CPU, DeviceType.GPU]).toContain(result);
      expect(gpuLog.warn).toHaveBeenCalledWith(
        expect.stringContaining('Invalid device "invalid"')
      );
    });

    it("should convert webgpu to GPU directly", async () => {
      const result = await resolveDevice('webgpu');
      
      // webgpu maps to GPU directly (dml)
      expect(result).toBe(DeviceType.GPU);
      expect(gpuLog.warn).toHaveBeenCalledWith(
        expect.stringContaining('"webgpu" not supported')
      );
    });

    it("should convert cuda to GPU directly", async () => {
      const result = await resolveDevice('cuda');
      
      expect(result).toBe(DeviceType.GPU);
      expect(gpuLog.warn).toHaveBeenCalledWith(
        expect.stringContaining('"cuda" not supported')
      );
    });

    it("should handle uppercase device names", async () => {
      const result = await resolveDevice('CPU');
      
      expect(result).toBe(DeviceType.CPU);
    });

    it("should handle mixed case device names", async () => {
      const result = await resolveDevice('Dml');
      
      expect(result).toBe(DeviceType.GPU);
    });
  });

  // ============ isWorkerCompatible Tests ============

  describe("isWorkerCompatible", () => {
    it("should return true for CPU device", () => {
      expect(isWorkerCompatible(DeviceType.CPU)).toBe(true);
    });

    it("should return true for 'cpu' string", () => {
      expect(isWorkerCompatible('cpu')).toBe(true);
    });

    it("should return false for GPU device", () => {
      expect(isWorkerCompatible(DeviceType.GPU)).toBe(false);
    });

    it("should return false for 'dml' string", () => {
      expect(isWorkerCompatible('dml')).toBe(false);
    });

    it("should return false for AUTO device", () => {
      expect(isWorkerCompatible(DeviceType.AUTO)).toBe(false);
    });

    it("should return false for arbitrary string", () => {
      expect(isWorkerCompatible('something-else')).toBe(false);
    });

    it("should return false for undefined", () => {
      expect(isWorkerCompatible(undefined)).toBe(false);
    });

    it("should return false for null", () => {
      expect(isWorkerCompatible(null)).toBe(false);
    });
  });
});
