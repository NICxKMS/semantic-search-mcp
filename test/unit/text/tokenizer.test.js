/**
 * Unit tests for Tokenizer Module
 * 
 * Tests token estimation functions and model token limits:
 * - MODEL_TOKEN_LIMITS: Token limits for supported embedding models
 * - getModelTokenLimit(): Get maximum tokens for a model
 * - getChunkingParams(): Get chunking parameters based on model
 * - estimateTokens(): Estimate token count for text
 * - exceedsTokenLimit(): Check if text exceeds model limit
 * 
 * @module test/unit/text/tokenizer.test
 */

import { describe, it, expect } from "vitest";
import {
  MODEL_TOKEN_LIMITS,
  getModelTokenLimit,
  getChunkingParams,
  estimateTokens,
  exceedsTokenLimit,
} from "../../../src/text/tokenizer.js";

describe("Tokenizer", () => {
  // ========================================================================
  // MODEL_TOKEN_LIMITS
  // ========================================================================

  describe("MODEL_TOKEN_LIMITS", () => {
    it("should export model token limits object", () => {
      expect(MODEL_TOKEN_LIMITS).toBeDefined();
      expect(typeof MODEL_TOKEN_LIMITS).toBe("object");
    });

    it("should have default fallback limit", () => {
      expect(MODEL_TOKEN_LIMITS["default"]).toBe(256);
    });

    it("should have MiniLM model limits", () => {
      expect(MODEL_TOKEN_LIMITS["Xenova/all-MiniLM-L6-v2"]).toBe(256);
      expect(MODEL_TOKEN_LIMITS["Xenova/all-MiniLM-L12-v2"]).toBe(256);
      expect(MODEL_TOKEN_LIMITS["Xenova/paraphrase-MiniLM-L6-v2"]).toBe(128);
      expect(MODEL_TOKEN_LIMITS["Xenova/paraphrase-MiniLM-L3-v2"]).toBe(128);
    });

    it("should have MPNet model limits", () => {
      expect(MODEL_TOKEN_LIMITS["Xenova/all-mpnet-base-v2"]).toBe(384);
      expect(MODEL_TOKEN_LIMITS["Xenova/paraphrase-mpnet-base-v2"]).toBe(384);
    });

    it("should have multilingual model limits", () => {
      expect(MODEL_TOKEN_LIMITS["Xenova/paraphrase-multilingual-MiniLM-L12-v2"]).toBe(128);
      expect(MODEL_TOKEN_LIMITS["Xenova/paraphrase-multilingual-mpnet-base-v2"]).toBe(256);
    });

    it("should have code-specific model limits", () => {
      expect(MODEL_TOKEN_LIMITS["Xenova/codebert-base"]).toBe(512);
      expect(MODEL_TOKEN_LIMITS["Xenova/graphcodebert-base"]).toBe(512);
    });

    it("should have E5 model limits", () => {
      expect(MODEL_TOKEN_LIMITS["Xenova/e5-small-v2"]).toBe(512);
      expect(MODEL_TOKEN_LIMITS["Xenova/e5-base-v2"]).toBe(512);
      expect(MODEL_TOKEN_LIMITS["Xenova/e5-large-v2"]).toBe(512);
    });

    it("should have BGE model limits", () => {
      expect(MODEL_TOKEN_LIMITS["Xenova/bge-small-en-v1.5"]).toBe(512);
      expect(MODEL_TOKEN_LIMITS["Xenova/bge-base-en-v1.5"]).toBe(512);
      expect(MODEL_TOKEN_LIMITS["Xenova/bge-large-en-v1.5"]).toBe(512);
    });
  });

  // ========================================================================
  // getModelTokenLimit
  // ========================================================================

  describe("getModelTokenLimit", () => {
    it("should return correct limit for known model", () => {
      expect(getModelTokenLimit("Xenova/all-MiniLM-L6-v2")).toBe(256);
      expect(getModelTokenLimit("Xenova/all-mpnet-base-v2")).toBe(384);
      expect(getModelTokenLimit("Xenova/e5-base-v2")).toBe(512);
    });

    it("should return default limit for unknown model", () => {
      expect(getModelTokenLimit("unknown-model")).toBe(256);
      expect(getModelTokenLimit("some/random-model")).toBe(256);
    });

    it("should return default limit for null or undefined model", () => {
      expect(getModelTokenLimit(null)).toBe(256);
      expect(getModelTokenLimit(undefined)).toBe(256);
    });

    it("should return default limit for empty string", () => {
      expect(getModelTokenLimit("")).toBe(256);
    });

    it("should perform case-insensitive lookup", () => {
      expect(getModelTokenLimit("xenova/all-minilm-l6-v2")).toBe(256);
      expect(getModelTokenLimit("XENOVA/ALL-MINILM-L6-V2")).toBe(256);
      expect(getModelTokenLimit("Xenova/ALL-MPNET-BASE-V2")).toBe(384);
    });

    it("should prefer direct match over case-insensitive", () => {
      // Direct match is faster and should be used when available
      const directMatch = getModelTokenLimit("Xenova/all-MiniLM-L6-v2");
      const caseInsensitive = getModelTokenLimit("xenova/all-minilm-l6-v2");
      expect(directMatch).toBe(caseInsensitive);
    });
  });

  // ========================================================================
  // getChunkingParams
  // ========================================================================

  describe("getChunkingParams", () => {
    it("should return chunking parameters for known model", () => {
      const params = getChunkingParams("Xenova/all-MiniLM-L6-v2");
      
      expect(params).toHaveProperty("maxTokens");
      expect(params).toHaveProperty("targetTokens");
      expect(params).toHaveProperty("overlapTokens");
    });

    it("should calculate maxTokens from model limit", () => {
      const params = getChunkingParams("Xenova/all-MiniLM-L6-v2");
      expect(params.maxTokens).toBe(256);
      
      const paramsE5 = getChunkingParams("Xenova/e5-base-v2");
      expect(paramsE5.maxTokens).toBe(512);
    });

    it("should calculate targetTokens as 85% of maxTokens", () => {
      const params = getChunkingParams("Xenova/all-MiniLM-L6-v2");
      // 256 * 0.85 = 217.6 -> floor = 217
      expect(params.targetTokens).toBe(217);
      
      const paramsE5 = getChunkingParams("Xenova/e5-base-v2");
      // 512 * 0.85 = 435.2 -> floor = 435
      expect(paramsE5.targetTokens).toBe(435);
    });

    it("should calculate overlapTokens as 18% of targetTokens", () => {
      const params = getChunkingParams("Xenova/all-MiniLM-L6-v2");
      // 217 * 0.18 = 39.06 -> floor = 39
      expect(params.overlapTokens).toBe(39);
      
      const paramsE5 = getChunkingParams("Xenova/e5-base-v2");
      // 435 * 0.18 = 78.3 -> floor = 78
      expect(paramsE5.overlapTokens).toBe(78);
    });

    it("should use default limit for unknown model", () => {
      const params = getChunkingParams("unknown-model");
      expect(params.maxTokens).toBe(256);
    });

    it("should use default limit for null model", () => {
      const params = getChunkingParams(null);
      expect(params.maxTokens).toBe(256);
    });

    it("should maintain consistent ratios across models", () => {
      const models = [
        "Xenova/all-MiniLM-L6-v2",
        "Xenova/all-mpnet-base-v2",
        "Xenova/e5-base-v2",
      ];

      for (const model of models) {
        const params = getChunkingParams(model);
        
        // targetTokens should be approximately 85% of maxTokens
        const targetRatio = params.targetTokens / params.maxTokens;
        expect(targetRatio).toBeCloseTo(0.85, 1);
        
        // overlapTokens should be approximately 18% of targetTokens
        const overlapRatio = params.overlapTokens / params.targetTokens;
        expect(overlapRatio).toBeCloseTo(0.18, 1);
      }
    });
  });

  // ========================================================================
  // estimateTokens
  // ========================================================================

  describe("estimateTokens", () => {
    describe("edge cases", () => {
      it("should return 0 for empty string", () => {
        expect(estimateTokens("")).toBe(0);
      });

      it("should return 0 for null", () => {
        expect(estimateTokens(null)).toBe(0);
      });

      it("should return 0 for undefined", () => {
        expect(estimateTokens(undefined)).toBe(0);
      });
    });

    describe("special tokens", () => {
      it("should include CLS and SEP tokens (base count of 2)", () => {
        // Even a single character should have at least 2 + word tokens
        const tokens = estimateTokens("a");
        expect(tokens).toBeGreaterThanOrEqual(2);
      });
    });

    describe("word tokenization", () => {
      it("should estimate short words (<=4 chars) as 1 token", () => {
        // "hi" + CLS + SEP = at least 3
        const tokens = estimateTokens("hi");
        expect(tokens).toBe(3); // 2 special + 1 word
      });

      it("should estimate medium words (5-10 chars) as 2 tokens", () => {
        // "hello" (5 chars) + CLS + SEP
        const tokens = estimateTokens("hello");
        expect(tokens).toBe(4); // 2 special + 2 subwords
      });

      it("should estimate long words (>10 chars) based on length", () => {
        // "configuration" (13 chars) -> ceil(13/4) = 4 tokens + 2 special
        const tokens = estimateTokens("configuration");
        expect(tokens).toBe(6); // 2 special + 4 subwords
      });

      it("should handle multiple words", () => {
        // "hello world" - two words separated by space
        const tokens = estimateTokens("hello world");
        // "hello" (5 chars) = 2 tokens, "world" (5 chars) = 2 tokens + 2 special
        expect(tokens).toBe(6);
      });

      it("should handle multiple short words", () => {
        // "a b c" - three short words
        const tokens = estimateTokens("a b c");
        // 3 words * 1 token each + 2 special = 5
        expect(tokens).toBe(5);
      });
    });

    describe("whitespace handling", () => {
      it("should handle spaces", () => {
        const withSpace = estimateTokens("hello world");
        expect(withSpace).toBeGreaterThan(2);
      });

      it("should handle tabs", () => {
        const withTab = estimateTokens("hello\tworld");
        expect(withTab).toBeGreaterThan(2);
      });

      it("should handle newlines", () => {
        const withNewline = estimateTokens("hello\nworld");
        expect(withNewline).toBeGreaterThan(2);
      });

      it("should handle carriage returns", () => {
        const withCR = estimateTokens("hello\rworld");
        expect(withCR).toBeGreaterThan(2);
      });

      it("should handle mixed whitespace", () => {
        const mixed = estimateTokens("hello \t\n world");
        expect(mixed).toBeGreaterThan(2);
      });
    });

    describe("special character handling", () => {
      it("should count special characters", () => {
        // Special chars add ~0.5 tokens on average (alternating 0/1)
        const withBraces = estimateTokens("{}");
        expect(withBraces).toBeGreaterThanOrEqual(2);
      });

      it("should handle code-like special characters", () => {
        const codeChars = estimateTokens("(){}[];:,.=+-*/%&|^~@#$");
        expect(codeChars).toBeGreaterThan(2);
      });

      it("should split words on special characters", () => {
        // "foo.bar" should be treated as "foo" + "." + "bar"
        const dotNotation = estimateTokens("foo.bar");
        expect(dotNotation).toBeGreaterThan(3); // At least special + 2 words
      });

      it("should handle function-like syntax", () => {
        const funcCall = estimateTokens("foo()");
        expect(funcCall).toBeGreaterThan(2);
      });
    });

    describe("code snippets", () => {
      it("should estimate tokens for simple code", () => {
        const code = "const x = 1;";
        const tokens = estimateTokens(code);
        expect(tokens).toBeGreaterThan(4);
      });

      it("should estimate tokens for function declaration", () => {
        const code = "function hello() { return 42; }";
        const tokens = estimateTokens(code);
        expect(tokens).toBeGreaterThan(8);
      });

      it("should estimate tokens for class definition", () => {
        const code = `class MyClass {
  constructor() {
    this.value = 0;
  }
}`;
        const tokens = estimateTokens(code);
        expect(tokens).toBeGreaterThan(15);
      });

      it("should estimate tokens for import statement", () => {
        const code = "import { foo, bar } from './module';";
        const tokens = estimateTokens(code);
        expect(tokens).toBeGreaterThan(8);
      });

      it("should estimate tokens for arrow function", () => {
        const code = "const add = (a, b) => a + b;";
        const tokens = estimateTokens(code);
        expect(tokens).toBeGreaterThan(10);
      });
    });

    describe("estimation accuracy", () => {
      it("should be conservative (never underestimate significantly)", () => {
        // The estimator should err on the side of more tokens
        const samples = [
          "hello world",
          "function test() {}",
          "const x = { a: 1, b: 2 };",
          "if (condition) { doSomething(); }",
        ];

        for (const sample of samples) {
          const tokens = estimateTokens(sample);
          // Should produce reasonable estimates (not too low)
          expect(tokens).toBeGreaterThan(sample.split(/\s+/).length);
        }
      });

      it("should scale roughly with text length", () => {
        const short = estimateTokens("hello");
        const medium = estimateTokens("hello world how are you today");
        const long = estimateTokens("hello world how are you today I am doing well thank you for asking");

        expect(medium).toBeGreaterThan(short);
        expect(long).toBeGreaterThan(medium);
      });
    });
  });

  // ========================================================================
  // exceedsTokenLimit
  // ========================================================================

  describe("exceedsTokenLimit", () => {
    it("should return false for empty text", () => {
      expect(exceedsTokenLimit("", "Xenova/all-MiniLM-L6-v2")).toBe(false);
    });

    it("should return false for short text", () => {
      expect(exceedsTokenLimit("hello world", "Xenova/all-MiniLM-L6-v2")).toBe(false);
    });

    it("should return true for text exceeding limit", () => {
      // Create text that will exceed 256 tokens
      const longText = "word ".repeat(500);
      expect(exceedsTokenLimit(longText, "Xenova/all-MiniLM-L6-v2")).toBe(true);
    });

    it("should respect model-specific limits", () => {
      // Create text that exceeds 128 but not 512
      const mediumText = "word ".repeat(200);
      
      // Should exceed limit for paraphrase-MiniLM (128 tokens)
      expect(exceedsTokenLimit(mediumText, "Xenova/paraphrase-MiniLM-L6-v2")).toBe(true);
      
      // Should not exceed limit for e5-base (512 tokens)
      expect(exceedsTokenLimit(mediumText, "Xenova/e5-base-v2")).toBe(false);
    });

    it("should use default limit for unknown model", () => {
      const longText = "word ".repeat(500);
      expect(exceedsTokenLimit(longText, "unknown-model")).toBe(true);
    });

    it("should handle null model name", () => {
      expect(exceedsTokenLimit("hello", null)).toBe(false);
    });

    it("should handle edge case at exact limit", () => {
      // Create text that should be close to the limit
      // This is approximate since we're using estimation
      const text = "word ".repeat(50);
      const tokens = estimateTokens(text);
      const limit = getModelTokenLimit("Xenova/all-MiniLM-L6-v2");
      
      // Verify the function correctly compares tokens vs limit
      if (tokens > limit) {
        expect(exceedsTokenLimit(text, "Xenova/all-MiniLM-L6-v2")).toBe(true);
      } else {
        expect(exceedsTokenLimit(text, "Xenova/all-MiniLM-L6-v2")).toBe(false);
      }
    });
  });

  // ========================================================================
  // Integration scenarios
  // ========================================================================

  describe("integration scenarios", () => {
    it("should work together for chunk validation", () => {
      const modelName = "Xenova/all-MiniLM-L6-v2";
      const params = getChunkingParams(modelName);
      
      // Create a chunk within target tokens
      const smallChunk = "const x = 1;";
      const smallTokens = estimateTokens(smallChunk);
      
      expect(smallTokens).toBeLessThan(params.targetTokens);
      expect(exceedsTokenLimit(smallChunk, modelName)).toBe(false);
    });

    it("should detect when rechunking is needed", () => {
      const modelName = "Xenova/paraphrase-MiniLM-L6-v2"; // 128 token limit
      const params = getChunkingParams(modelName);
      
      // Create a chunk that exceeds the limit
      const largeChunk = `
        function processData(input) {
          const result = [];
          for (let i = 0; i < input.length; i++) {
            const item = input[i];
            if (item.valid) {
              result.push(transform(item));
            }
          }
          return result;
        }
        
        function transform(item) {
          return {
            id: item.id,
            name: item.name.toUpperCase(),
            value: item.value * 2,
            timestamp: Date.now()
          };
        }
        
        function validate(data) {
          return data && data.id && data.name;
        }
      `.repeat(3);
      
      const tokens = estimateTokens(largeChunk);
      expect(tokens).toBeGreaterThan(params.maxTokens);
      expect(exceedsTokenLimit(largeChunk, modelName)).toBe(true);
    });

    it("should provide consistent results for same input", () => {
      const text = "function test() { return true; }";
      const model = "Xenova/all-MiniLM-L6-v2";
      
      // Multiple calls should return same results
      const tokens1 = estimateTokens(text);
      const tokens2 = estimateTokens(text);
      const exceeds1 = exceedsTokenLimit(text, model);
      const exceeds2 = exceedsTokenLimit(text, model);
      
      expect(tokens1).toBe(tokens2);
      expect(exceeds1).toBe(exceeds2);
    });
  });
});
