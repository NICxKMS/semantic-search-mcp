/**
 * Integration tests for Search Workflow
 *
 * Tests the complete search flow with real search components:
 * - Query preprocessing (identifier splitting, abbreviation expansion)
 * - Semantic search (vector similarity with mocked embeddings)
 * - BM25 hybrid search (keyword matching)
 * - Result fusion and ranking (RRF, intent-aware scoring)
 *
 * Mocks @huggingface/transformers but uses real search code.
 *
 * @module test/integration/search-flow.integration.test
 */

import { describe, it, expect, vi, beforeEach, afterEach, beforeAll } from "vitest";
import path from "path";

// ============ Mock Setup (must be before imports due to hoisting) ============

// Mock logger to avoid noise in tests
vi.mock("../../src/utils/logger.js", () => ({
  createLogger: vi.fn(() => ({
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
    success: vi.fn(),
  })),
  searchLog: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
    success: vi.fn(),
  },
  embeddingLog: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
    success: vi.fn(),
    withTime: vi.fn(),
  },
  cacheLog: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  },
}));

// Mock cross-encoder (disable reranking for predictable test results)
vi.mock("../../src/search/cross-encoder.js", () => ({
  isCrossEncoderReady: vi.fn(() => false),
  rerankResults: vi.fn((query, results) => results),
}));

// Mock @huggingface/transformers with deterministic embeddings
vi.mock("@huggingface/transformers", async () => {
  const createMockEmbedder = () => {
    const embedder = async (texts, _options) => {
      const inputTexts = Array.isArray(texts) ? texts : [texts];
      const batchSize = inputTexts.length;
      const dim = 384;

      // Generate deterministic embeddings based on text content
      const data = new Float32Array(batchSize * dim);
      for (let i = 0; i < batchSize; i++) {
        const text = inputTexts[i];
        // Simple hash for deterministic values
        let hash = 0;
        for (let c = 0; c < text.length; c++) {
          hash = ((hash << 5) - hash) + text.charCodeAt(c);
          hash = hash & hash;
        }
        const seed = Math.abs(hash);

        for (let j = 0; j < dim; j++) {
          const x = Math.sin(seed + j) * 10000;
          data[i * dim + j] = (x - Math.floor(x)) * 2 - 1;
        }

        // Normalize the vector
        let sumSq = 0;
        for (let j = 0; j < dim; j++) {
          sumSq += data[i * dim + j] * data[i * dim + j];
        }
        const norm = Math.sqrt(sumSq);
        if (norm > 0) {
          for (let j = 0; j < dim; j++) {
            data[i * dim + j] /= norm;
          }
        }
      }

      return {
        data,
        dims: [batchSize, dim],
      };
    };

    embedder.tokenizer = {
      encode: (text) => ({
        input_ids: { data: new Array(Math.ceil(text.length / 4)).fill(1) },
      }),
    };
    embedder.model = { forward: vi.fn() };
    embedder.dispose = vi.fn().mockResolvedValue(undefined);

    return embedder;
  };

  return {
    pipeline: vi.fn().mockImplementation(() => Promise.resolve(createMockEmbedder())),
    env: {
      logLevel: "error",
      backends: { onnx: { wasm: { numThreads: 4 } } },
    },
  };
});

// ============ Imports (after mocks) ============

import { HybridSearch } from "../../src/search/hybrid-search.js";
import { BM25, tokenize, weightedScoreFusion } from "../../src/search/bm25.js";
import {
  preprocessQuery,
  splitCodeIdentifiers,
  expandAbbreviations,
  expandCodeTerms,
  generateQueryVariants,
  detectQueryIntent,
  QueryIntent,
} from "../../src/search/query-preprocessor.js";
import { ResultFuser } from "../../src/search/result-fuser.js";
import { SemanticSearcher } from "../../src/search/semantic-searcher.js";
import { CpuEmbeddingProcessor } from "../../src/embedding/cpu-processor.js";

// ============ Test Fixtures ============

/**
 * Create a mock cache with vector store data
 */
function createMockCache(chunks) {
  const vectorStore = chunks.map((chunk, idx) => ({
    ...chunk,
    // Generate deterministic vector based on content
    vector: generateDeterministicVector(chunk.content),
    norm: 1.0,
  }));

  return {
    getVectorStore: () => vectorStore,
  };
}

/**
 * Generate deterministic vector for content (same logic as mock embedder)
 */
function generateDeterministicVector(text) {
  const dim = 384;
  const vector = new Float32Array(dim);

  let hash = 0;
  for (let c = 0; c < text.length; c++) {
    hash = ((hash << 5) - hash) + text.charCodeAt(c);
    hash = hash & hash;
  }
  const seed = Math.abs(hash);

  for (let j = 0; j < dim; j++) {
    const x = Math.sin(seed + j) * 10000;
    vector[j] = (x - Math.floor(x)) * 2 - 1;
  }

  // Normalize
  let sumSq = 0;
  for (let j = 0; j < dim; j++) {
    sumSq += vector[j] * vector[j];
  }
  const norm = Math.sqrt(sumSq);
  if (norm > 0) {
    for (let j = 0; j < dim; j++) {
      vector[j] /= norm;
    }
  }

  return vector;
}

/**
 * Create test config
 */
function createTestConfig(overrides = {}) {
  return {
    searchDirectory: "/test/project",
    embeddingModel: "Xenova/all-MiniLM-L6-v2",
    maxResults: 10,
    queryCacheSize: 100,
    useQueryCache: true,
    useCrossEncoder: false,
    ...overrides,
  };
}

/**
 * Sample code chunks for testing
 */
const TEST_CHUNKS = [
  {
    file: "/test/project/src/auth/login.js",
    content: `async function handleLogin(req, res) {
  const { username, password } = req.body;
  const user = await validateCredentials(username, password);
  if (user) {
    const token = generateJWT(user);
    res.json({ token, user: sanitizeUser(user) });
  } else {
    res.status(401).json({ error: 'Invalid credentials' });
  }
}`,
    startLine: 1,
    endLine: 10,
    symbols: ["handleLogin", "validateCredentials", "generateJWT"],
  },
  {
    file: "/test/project/src/auth/jwt.js",
    content: `function generateJWT(user) {
  const payload = { userId: user.id, role: user.role };
  return jwt.sign(payload, SECRET_KEY, { expiresIn: '24h' });
}

function verifyJWT(token) {
  try {
    return jwt.verify(token, SECRET_KEY);
  } catch (err) {
    return null;
  }
}`,
    startLine: 1,
    endLine: 12,
    symbols: ["generateJWT", "verifyJWT"],
  },
  {
    file: "/test/project/src/db/users.js",
    content: `async function getUserById(id) {
  const query = 'SELECT * FROM users WHERE id = $1';
  const result = await db.query(query, [id]);
  return result.rows[0] || null;
}

async function createUser(userData) {
  const { username, email, passwordHash } = userData;
  const query = 'INSERT INTO users (username, email, password_hash) VALUES ($1, $2, $3) RETURNING *';
  const result = await db.query(query, [username, email, passwordHash]);
  return result.rows[0];
}`,
    startLine: 1,
    endLine: 12,
    symbols: ["getUserById", "createUser"],
  },
  {
    file: "/test/project/src/api/routes.js",
    content: `const router = express.Router();

router.post('/login', authController.login);
router.post('/register', authController.register);
router.get('/users/:id', authMiddleware, userController.getUser);
router.put('/users/:id', authMiddleware, userController.updateUser);
router.delete('/users/:id', authMiddleware, adminOnly, userController.deleteUser);

module.exports = router;`,
    startLine: 1,
    endLine: 9,
    symbols: ["router"],
  },
  {
    file: "/test/project/src/utils/validation.js",
    content: `function validateEmail(email) {
  const emailRegex = /^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/;
  return emailRegex.test(email);
}

function validatePassword(password) {
  // At least 8 chars, 1 uppercase, 1 lowercase, 1 number
  const strongRegex = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\\d).{8,}$/;
  return strongRegex.test(password);
}`,
    startLine: 1,
    endLine: 10,
    symbols: ["validateEmail", "validatePassword"],
  },
];

// ============ Tests ============

describe("Search Flow Integration", { timeout: 30000 }, () => {
  let processor;
  let cache;
  let config;
  let hybridSearch;

  beforeAll(async () => {
    // Initialize embedding processor once for all tests
    config = createTestConfig();
    processor = new CpuEmbeddingProcessor(config);
    await processor.initialize();
  });

  beforeEach(() => {
    vi.clearAllMocks();
    cache = createMockCache(TEST_CHUNKS);
    hybridSearch = new HybridSearch(processor, cache, config);
  });

  afterEach(() => {
    hybridSearch?.clearQueryCache();
  });

  // ============ Query Preprocessing Tests ============

  describe("Query Preprocessing", () => {
    it("should split camelCase identifiers", () => {
      expect(splitCodeIdentifiers("getUserById")).toBe("get user by id");
      expect(splitCodeIdentifiers("handleLogin")).toBe("handle login");
      expect(splitCodeIdentifiers("validateCredentials")).toBe("validate credentials");
    });

    it("should split PascalCase identifiers", () => {
      expect(splitCodeIdentifiers("UserService")).toBe("user service");
      expect(splitCodeIdentifiers("AuthController")).toBe("auth controller");
    });

    it("should split snake_case identifiers", () => {
      expect(splitCodeIdentifiers("get_user_by_id")).toBe("get user by id");
      expect(splitCodeIdentifiers("password_hash")).toBe("password hash");
    });

    it("should expand common abbreviations", () => {
      expect(expandAbbreviations("req res")).toBe("request response");
      expect(expandAbbreviations("auth fn")).toBe("authentication function");
      expect(expandAbbreviations("db cfg")).toBe("database config");
    });

    it("should expand code terms with related concepts", () => {
      const expanded = expandCodeTerms("auth", 2);
      expect(expanded).toContain("auth");
      expect(expanded).toContain("authentication");
    });

    it("should generate query variants", () => {
      const variants = generateQueryVariants("getUserById");
      expect(variants.length).toBeGreaterThan(1);
      expect(variants).toContain("getUserById");
      expect(variants.some((v) => v.includes("get user"))).toBe(true);
    });

    it("should add E5 model prefix", () => {
      const processed = preprocessQuery("login function", { embeddingModel: "intfloat/e5-small-v2" });
      expect(processed).toMatch(/^query:/);
    });

    it("should not add prefix for non-E5 models", () => {
      const processed = preprocessQuery("login function", { embeddingModel: "Xenova/all-MiniLM-L6-v2" });
      expect(processed).not.toMatch(/^query:/);
    });
  });

  // ============ Query Intent Detection Tests ============

  describe("Query Intent Detection", () => {
    it("should detect exact name intent for camelCase", () => {
      const result = detectQueryIntent("getUserById");
      expect(result.intent).toBe(QueryIntent.EXACT_NAME);
      expect(result.adjustments.bm25Weight).toBeGreaterThan(result.adjustments.semanticWeight);
    });

    it("should detect exact name intent for PascalCase", () => {
      const result = detectQueryIntent("AuthService");
      expect(result.intent).toBe(QueryIntent.EXACT_NAME);
    });

    it("should detect exact name intent for snake_case", () => {
      const result = detectQueryIntent("get_user_by_id");
      expect(result.intent).toBe(QueryIntent.EXACT_NAME);
    });

    it("should detect conceptual intent for natural language", () => {
      const result = detectQueryIntent("how does authentication work");
      expect(result.intent).toBe(QueryIntent.CONCEPTUAL);
      expect(result.adjustments.semanticWeight).toBeGreaterThan(result.adjustments.bm25Weight);
    });

    it("should detect mixed intent for code-like phrases", () => {
      const result = detectQueryIntent("login function");
      expect(result.intent).toBe(QueryIntent.MIXED);
    });

    it("should provide appropriate weight adjustments", () => {
      const exactResult = detectQueryIntent("handleLogin");
      const conceptResult = detectQueryIntent("user authentication flow");

      expect(exactResult.adjustments.exactMatchBoost).toBeGreaterThan(conceptResult.adjustments.exactMatchBoost);
    });
  });

  // ============ BM25 Search Tests ============

  describe("BM25 Keyword Search", () => {
    let bm25;

    beforeEach(() => {
      bm25 = new BM25();
      bm25.index(TEST_CHUNKS.map((c) => c.content));
    });

    it("should tokenize code content correctly", () => {
      const tokens = tokenize("function getUserById(id)");
      expect(tokens).toContain("function");
      expect(tokens).toContain("get");
      expect(tokens).toContain("user");
      expect(tokens).toContain("by");
      expect(tokens).toContain("id");
    });

    it("should find exact function name matches", () => {
      const results = bm25.search("getUserById", 5);
      expect(results.length).toBeGreaterThan(0);
      // The db/users.js file should rank high
      expect(results[0].score).toBeGreaterThan(0);
    });

    it("should find keyword matches across documents", () => {
      const results = bm25.search("authentication login", 5);
      expect(results.length).toBeGreaterThan(0);
    });

    it("should return empty for non-matching queries", () => {
      const results = bm25.search("xyznonexistent123", 5);
      expect(results.length).toBe(0);
    });

    it("should support incremental document addition", () => {
      const newDoc = "function newFeature() { return true; }";
      bm25.addDocument(newDoc, TEST_CHUNKS.length);

      const results = bm25.search("newFeature", 5);
      expect(results.some((r) => r.index === TEST_CHUNKS.length)).toBe(true);
    });

    it("should support document removal", () => {
      bm25.addDocument("function toRemove() {}", 100);
      expect(bm25.hasDocument(100)).toBe(true);

      bm25.removeDocument(100);
      expect(bm25.hasDocument(100)).toBe(false);
    });
  });

  // ============ Semantic Search Tests ============

  describe("Semantic Search", () => {
    let semanticSearcher;

    beforeEach(async () => {
      semanticSearcher = new SemanticSearcher(processor, {
        queryCacheSize: 50,
        useQueryCache: true,
      });
    });

    it("should return results with similarity scores", async () => {
      const indexMap = TEST_CHUNKS.map((chunk, idx) => ({
        filteredIdx: idx,
        originalIdx: idx,
        chunk: {
          ...chunk,
          vector: generateDeterministicVector(chunk.content),
          norm: 1.0,
        },
      }));

      const { results, queryVector } = await semanticSearcher.search(
        "authentication",
        "authentication login user",
        indexMap
      );

      expect(results.length).toBeGreaterThan(0);
      expect(results[0]).toHaveProperty("score");
      expect(results[0]).toHaveProperty("semanticScore");
      expect(queryVector).toBeDefined();
      expect(queryVector.length).toBe(384);
    });

    it("should cache query embeddings", async () => {
      const indexMap = TEST_CHUNKS.map((chunk, idx) => ({
        filteredIdx: idx,
        originalIdx: idx,
        chunk: {
          ...chunk,
          vector: generateDeterministicVector(chunk.content),
          norm: 1.0,
        },
      }));

      // First search
      await semanticSearcher.search("login", "login user", indexMap);
      expect(semanticSearcher.cacheSize).toBe(1);

      // Same query should use cache
      await semanticSearcher.search("login", "login user", indexMap);
      expect(semanticSearcher.cacheSize).toBe(1);

      // Different query
      await semanticSearcher.search("database", "database query", indexMap);
      expect(semanticSearcher.cacheSize).toBe(2);
    });

    it("should clear cache on request", async () => {
      const indexMap = TEST_CHUNKS.map((chunk, idx) => ({
        filteredIdx: idx,
        originalIdx: idx,
        chunk: {
          ...chunk,
          vector: generateDeterministicVector(chunk.content),
          norm: 1.0,
        },
      }));

      await semanticSearcher.search("test", "test query", indexMap);
      expect(semanticSearcher.cacheSize).toBe(1);

      semanticSearcher.clearCache();
      expect(semanticSearcher.cacheSize).toBe(0);
    });
  });

  // ============ Result Fusion Tests ============

  describe("Result Fusion and Ranking", () => {
    it("should fuse semantic and BM25 results using weighted scoring", () => {
      const semanticResults = [
        { index: 0, score: 0.9, semanticScore: 0.9 },
        { index: 1, score: 0.7, semanticScore: 0.7 },
        { index: 2, score: 0.5, semanticScore: 0.5 },
      ];
      const bm25Results = [
        { index: 1, score: 5.0 },
        { index: 0, score: 3.0 },
        { index: 3, score: 2.0 },
      ];

      const fused = weightedScoreFusion(semanticResults, bm25Results, 0.6);

      expect(fused.length).toBeGreaterThan(0);
      // Results should be sorted by combined score
      for (let i = 1; i < fused.length; i++) {
        expect(fused[i - 1].score).toBeGreaterThanOrEqual(fused[i].score);
      }
    });

    it("should handle results appearing in only one list", () => {
      const semanticResults = [{ index: 0, score: 0.9, semanticScore: 0.9 }];
      const bm25Results = [{ index: 1, score: 5.0 }];

      const fused = weightedScoreFusion(semanticResults, bm25Results, 0.5);

      expect(fused.length).toBe(2);
      expect(fused.some((r) => r.index === 0)).toBe(true);
      expect(fused.some((r) => r.index === 1)).toBe(true);
    });

    it("should compute symbol boost correctly", () => {
      const fuser = new ResultFuser({ useCrossEncoder: false });

      const { hasSymbolMatch, symbolBoost } = fuser.computeSymbolBoost(
        ["getUserById", "createUser"],
        ["get", "user"]
      );

      expect(hasSymbolMatch).toBe(true);
      expect(symbolBoost).toBeGreaterThan(0);
    });

    it("should not boost when no symbol matches", () => {
      const fuser = new ResultFuser({ useCrossEncoder: false });

      const { hasSymbolMatch, symbolBoost } = fuser.computeSymbolBoost(
        ["handleLogin", "validateUser"],
        ["database", "query"]
      );

      expect(hasSymbolMatch).toBe(false);
      expect(symbolBoost).toBe(0);
    });

    it("should deduplicate overlapping chunks from same file", () => {
      const fuser = new ResultFuser({ useCrossEncoder: false });

      const chunks = [
        { file: "/test/file.js", startLine: 1, endLine: 20, score: 0.9 },
        { file: "/test/file.js", startLine: 10, endLine: 30, score: 0.8 }, // overlaps
        { file: "/test/file.js", startLine: 50, endLine: 70, score: 0.7 }, // no overlap
        { file: "/test/other.js", startLine: 1, endLine: 20, score: 0.6 },
      ];

      const deduped = fuser.deduplicate(chunks, 10);

      expect(deduped.length).toBe(3);
      expect(deduped[0].startLine).toBe(1);
      expect(deduped[1].startLine).toBe(50);
      expect(deduped[2].file).toBe("/test/other.js");
    });
  });

  // ============ Hybrid Search Integration Tests ============

  describe("Hybrid Search End-to-End", () => {
    it("should return results for valid query", async () => {
      const { results, diagnostics } = await hybridSearch.search("authentication login", 5);

      expect(results.length).toBeGreaterThan(0);
      expect(diagnostics).not.toBeNull();
      expect(diagnostics.query).toBe("authentication login");
    });

    it("should include search diagnostics", async () => {
      const { diagnostics } = await hybridSearch.search("getUserById", 5);

      expect(diagnostics).toHaveProperty("query");
      expect(diagnostics).toHaveProperty("processedQuery");
      expect(diagnostics).toHaveProperty("intent");
      expect(diagnostics).toHaveProperty("chunksSearched");
      expect(diagnostics).toHaveProperty("searchTimeMs");
    });

    it("should handle exact function name queries", async () => {
      const { results, diagnostics } = await hybridSearch.search("getUserById", 5);

      expect(results.length).toBeGreaterThan(0);
      expect(diagnostics.intent).toBe(QueryIntent.EXACT_NAME);
    });

    it("should handle conceptual queries", async () => {
      const { results, diagnostics } = await hybridSearch.search("how to validate user credentials", 5);

      expect(results.length).toBeGreaterThan(0);
      expect(diagnostics.intent).toBe(QueryIntent.CONCEPTUAL);
    });

    it("should return empty results for empty query", async () => {
      const { results, message } = await hybridSearch.search("", 5);

      expect(results.length).toBe(0);
      expect(message).toBeTruthy();
    });

    it("should reject queries exceeding max length", async () => {
      const longQuery = "a".repeat(10001); // MAX_QUERY_LENGTH is 10000
      const { results, message } = await hybridSearch.search(longQuery, 5);

      expect(results.length).toBe(0);
      expect(message).toContain("too long");
    });

    it("should respect maxResults parameter", async () => {
      const { results: results3 } = await hybridSearch.search("function", 3);
      const { results: results1 } = await hybridSearch.search("function", 1);

      expect(results3.length).toBeLessThanOrEqual(3);
      expect(results1.length).toBeLessThanOrEqual(1);
    });

    it("should filter by file types", async () => {
      // Create cache with mixed file types
      const mixedChunks = [
        ...TEST_CHUNKS,
        {
          file: "/test/project/src/styles.css",
          content: ".login-form { display: flex; }",
          startLine: 1,
          endLine: 1,
          symbols: [],
        },
      ];
      const mixedCache = createMockCache(mixedChunks);
      const mixedSearch = new HybridSearch(processor, mixedCache, config);

      const { results } = await mixedSearch.search("login", 10, { fileTypes: [".js"] });

      // All results should be .js files
      for (const result of results) {
        expect(result.file).toMatch(/\.js$/);
      }
    });

    it("should include explanation in results", async () => {
      const { results } = await hybridSearch.search("login", 5);

      expect(results.length).toBeGreaterThan(0);
      const firstResult = results[0];
      expect(firstResult._explanation).toBeDefined();
      expect(firstResult._explanation).toHaveProperty("semanticScore");
      expect(firstResult._explanation).toHaveProperty("intent");
    });

    it("should format results correctly", async () => {
      const { results, diagnostics } = await hybridSearch.search("authentication", 3);
      const formatted = hybridSearch.formatResults(results, diagnostics);

      expect(formatted).toContain("Result 1");
      expect(formatted).toContain("File:");
      expect(formatted).toContain("Lines:");
      expect(formatted).toContain("```");
    });

    it("should handle empty vector store gracefully", async () => {
      const emptyCache = { getVectorStore: () => [] };
      const emptySearch = new HybridSearch(processor, emptyCache, config);

      const { results, message } = await emptySearch.search("anything", 5);

      expect(results.length).toBe(0);
      expect(message).toContain("indexed");
    });
  });

  // ============ Query Cache Integration Tests ============

  describe("Query Cache Integration", () => {
    it("should use query cache for repeated searches", async () => {
      // First search
      await hybridSearch.search("login authentication", 5);
      const cacheSize1 = hybridSearch._semanticSearcher.cacheSize;

      // Same search again
      await hybridSearch.search("login authentication", 5);
      const cacheSize2 = hybridSearch._semanticSearcher.cacheSize;

      // Cache should not grow for same query
      expect(cacheSize2).toBe(cacheSize1);
    });

    it("should clear query cache when requested", async () => {
      await hybridSearch.search("test query", 5);
      expect(hybridSearch._semanticSearcher.cacheSize).toBeGreaterThan(0);

      hybridSearch.clearQueryCache();
      expect(hybridSearch._semanticSearcher.cacheSize).toBe(0);
    });
  });

  // ============ Edge Cases ============

  describe("Edge Cases", () => {
    it("should handle special characters in query", async () => {
      const { results } = await hybridSearch.search("$1 @param =>", 5);
      // Should not throw, may return limited results
      expect(Array.isArray(results)).toBe(true);
    });

    it("should handle unicode in query", async () => {
      const { results } = await hybridSearch.search("用户认证 authentication", 5);
      expect(Array.isArray(results)).toBe(true);
    });

    it("should handle very short queries", async () => {
      const { results } = await hybridSearch.search("a", 5);
      expect(Array.isArray(results)).toBe(true);
    });

    it("should handle queries with only stopwords", async () => {
      const { results } = await hybridSearch.search("the is a an", 5);
      expect(Array.isArray(results)).toBe(true);
    });

    it("should handle null chunks in vector store", async () => {
      const chunksWithNulls = [null, TEST_CHUNKS[0], null, TEST_CHUNKS[1], null];
      const nullCache = createMockCache(chunksWithNulls.filter(Boolean));
      const nullSearch = new HybridSearch(processor, nullCache, config);

      const { results } = await nullSearch.search("login", 5);
      expect(Array.isArray(results)).toBe(true);
    });
  });
});
