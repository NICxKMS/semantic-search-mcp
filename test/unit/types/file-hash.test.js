/**
 * Unit tests for FileHash Value Object
 * 
 * Tests the FileHash class for SHA-256 hash validation:
 * - PATTERN: Static regex for hash validation
 * - constructor: Creates validated hash instance
 * - isValid(): Static validation method
 * - tryCreate(): Safe construction (returns null on invalid)
 * - equals(): Compare two FileHash instances
 * - toString()/value: Get hash string
 * - toJSON(): JSON serialization
 * 
 * @module test/unit/types/file-hash.test
 */

import { describe, it, expect } from "vitest";
import { FileHash } from "../../../src/types/file-hash.js";

describe("FileHash", () => {
  // Valid SHA-256 hash (64 hex characters)
  const validHash = "a".repeat(64);
  const validHashMixed = "AbCdEf0123456789".repeat(4);
  const validHashUppercase = "A".repeat(64);

  // ========================================================================
  // PATTERN
  // ========================================================================

  describe("PATTERN", () => {
    it("should export a RegExp pattern", () => {
      expect(FileHash.PATTERN).toBeInstanceOf(RegExp);
    });

    it("should match valid 64-character hex strings", () => {
      expect(FileHash.PATTERN.test(validHash)).toBe(true);
      expect(FileHash.PATTERN.test(validHashMixed)).toBe(true);
      expect(FileHash.PATTERN.test(validHashUppercase)).toBe(true);
    });

    it("should not match invalid strings", () => {
      expect(FileHash.PATTERN.test("a".repeat(63))).toBe(false);  // Too short
      expect(FileHash.PATTERN.test("a".repeat(65))).toBe(false);  // Too long
      expect(FileHash.PATTERN.test("g".repeat(64))).toBe(false);  // Invalid hex
      expect(FileHash.PATTERN.test("")).toBe(false);               // Empty
    });
  });

  // ========================================================================
  // Constructor
  // ========================================================================

  describe("constructor", () => {
    it("should create FileHash from valid hash string", () => {
      const hash = new FileHash(validHash);
      expect(hash).toBeInstanceOf(FileHash);
    });

    it("should normalize hash to lowercase", () => {
      const hash = new FileHash(validHashUppercase);
      expect(hash.value).toBe(validHashUppercase.toLowerCase());
    });

    it("should freeze the instance", () => {
      const hash = new FileHash(validHash);
      expect(Object.isFrozen(hash)).toBe(true);
    });

    it("should throw on invalid hash - too short", () => {
      expect(() => new FileHash("a".repeat(63))).toThrow("Invalid hash format");
    });

    it("should throw on invalid hash - too long", () => {
      expect(() => new FileHash("a".repeat(65))).toThrow("Invalid hash format");
    });

    it("should throw on invalid hash - non-hex characters", () => {
      expect(() => new FileHash("g".repeat(64))).toThrow("Invalid hash format");
    });

    it("should throw on invalid hash - empty string", () => {
      expect(() => new FileHash("")).toThrow("Invalid hash format");
    });

    it("should throw on null/undefined", () => {
      expect(() => new FileHash(null)).toThrow("Invalid hash format");
      expect(() => new FileHash(undefined)).toThrow("Invalid hash format");
    });

    it("should throw on non-string types", () => {
      expect(() => new FileHash(123)).toThrow();
      expect(() => new FileHash({})).toThrow();
      expect(() => new FileHash([])).toThrow();
    });
  });

  // ========================================================================
  // isValid (static)
  // ========================================================================

  describe("isValid", () => {
    it("should return true for valid hash strings", () => {
      expect(FileHash.isValid(validHash)).toBe(true);
      expect(FileHash.isValid(validHashMixed)).toBe(true);
      expect(FileHash.isValid(validHashUppercase)).toBe(true);
    });

    it("should return false for invalid hash strings", () => {
      expect(FileHash.isValid("a".repeat(63))).toBe(false);
      expect(FileHash.isValid("a".repeat(65))).toBe(false);
      expect(FileHash.isValid("xyz")).toBe(false);
      expect(FileHash.isValid("")).toBe(false);
    });

    it("should return false for non-string types", () => {
      expect(FileHash.isValid(null)).toBe(false);
      expect(FileHash.isValid(undefined)).toBe(false);
      expect(FileHash.isValid(123)).toBe(false);
      expect(FileHash.isValid({})).toBe(false);
      expect(FileHash.isValid([])).toBe(false);
    });
  });

  // ========================================================================
  // tryCreate (static)
  // ========================================================================

  describe("tryCreate", () => {
    it("should return FileHash for valid input", () => {
      const hash = FileHash.tryCreate(validHash);
      expect(hash).toBeInstanceOf(FileHash);
      expect(hash.value).toBe(validHash);
    });

    it("should return null for invalid input", () => {
      expect(FileHash.tryCreate("invalid")).toBe(null);
      expect(FileHash.tryCreate("")).toBe(null);
      expect(FileHash.tryCreate("a".repeat(63))).toBe(null);
    });

    it("should return null for non-string types", () => {
      expect(FileHash.tryCreate(null)).toBe(null);
      expect(FileHash.tryCreate(undefined)).toBe(null);
      expect(FileHash.tryCreate(123)).toBe(null);
    });

    it("should not throw on invalid input", () => {
      expect(() => FileHash.tryCreate("invalid")).not.toThrow();
      expect(() => FileHash.tryCreate(null)).not.toThrow();
    });
  });

  // ========================================================================
  // equals
  // ========================================================================

  describe("equals", () => {
    it("should return true for equal hashes", () => {
      const hash1 = new FileHash(validHash);
      const hash2 = new FileHash(validHash);
      expect(hash1.equals(hash2)).toBe(true);
    });

    it("should return true for same hash with different case input", () => {
      const hash1 = new FileHash(validHash);
      const hash2 = new FileHash(validHashUppercase);
      // Both should be normalized to lowercase
      expect(validHash.toLowerCase()).toBe(validHashUppercase.toLowerCase());
      expect(hash1.equals(hash2)).toBe(true);
    });

    it("should return false for different hashes", () => {
      const hash1 = new FileHash("a".repeat(64));
      const hash2 = new FileHash("b".repeat(64));
      expect(hash1.equals(hash2)).toBe(false);
    });

    it("should return false for non-FileHash comparisons", () => {
      const hash = new FileHash(validHash);
      expect(hash.equals(validHash)).toBe(false);
      expect(hash.equals(null)).toBe(false);
      expect(hash.equals(undefined)).toBe(false);
      expect(hash.equals({})).toBe(false);
    });
  });

  // ========================================================================
  // toString
  // ========================================================================

  describe("toString", () => {
    it("should return the hash string", () => {
      const hash = new FileHash(validHash);
      expect(hash.toString()).toBe(validHash);
    });

    it("should return lowercase hash", () => {
      const hash = new FileHash(validHashUppercase);
      expect(hash.toString()).toBe(validHashUppercase.toLowerCase());
    });
  });

  // ========================================================================
  // value getter
  // ========================================================================

  describe("value", () => {
    it("should return the hash string", () => {
      const hash = new FileHash(validHash);
      expect(hash.value).toBe(validHash);
    });

    it("should return same value as toString()", () => {
      const hash = new FileHash(validHash);
      expect(hash.value).toBe(hash.toString());
    });
  });

  // ========================================================================
  // toJSON
  // ========================================================================

  describe("toJSON", () => {
    it("should return the hash string for JSON serialization", () => {
      const hash = new FileHash(validHash);
      expect(hash.toJSON()).toBe(validHash);
    });

    it("should serialize correctly with JSON.stringify", () => {
      const hash = new FileHash(validHash);
      expect(JSON.stringify({ hash })).toBe(`{"hash":"${validHash}"}`);
    });

    it("should serialize in array correctly", () => {
      const hash = new FileHash(validHash);
      expect(JSON.stringify([hash])).toBe(`["${validHash}"]`);
    });
  });

  // ========================================================================
  // Immutability
  // ========================================================================

  describe("immutability", () => {
    it("should not allow adding properties", () => {
      const hash = new FileHash(validHash);
      expect(() => {
        hash.newProp = "test";
      }).toThrow();
    });

    it("should not allow modifying prototype", () => {
      const hash = new FileHash(validHash);
      expect(Object.isFrozen(hash)).toBe(true);
    });
  });
});
