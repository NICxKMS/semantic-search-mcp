/**
 * Search context encapsulates search parameters.
 * Immutable value object that validates and normalizes search configuration.
 * 
 * @typedef {Object} SearchContextOptions
 * @property {string} query - The search query string
 * @property {number} [limit=10] - Maximum number of results (clamped to 1-100)
 * @property {number} [threshold=0.5] - Minimum similarity threshold (clamped to 0-1)
 * @property {Object} [filters] - Optional filters (e.g., file type, path pattern)
 * @property {boolean} [includeContent=true] - Whether to include chunk content in results
 * 
 * @example
 * // Create a basic search context
 * const ctx = new SearchContext({ query: 'authentication handler' });
 * 
 * // Create with custom options
 * const ctx = new SearchContext({
 *   query: 'database connection',
 *   limit: 20,
 *   threshold: 0.7,
 *   filters: { fileType: 'ts' }
 * });
 */
export class SearchContext {
  #query;
  #limit;
  #threshold;
  #filters;
  #includeContent;

  /**
   * Creates a new SearchContext instance.
   * 
   * @param {SearchContextOptions} options - Search configuration options
   * @throws {Error} If query is missing or not a valid string
   */
  constructor({ query, limit = 10, threshold = 0.5, filters = {}, includeContent = true }) {
    if (!query || typeof query !== 'string') {
      throw new Error('SearchContext requires a valid query string');
    }
    this.#query = query.trim();
    this.#limit = Math.max(1, Math.min(100, limit));
    this.#threshold = Math.max(0, Math.min(1, threshold));
    this.#filters = Object.freeze({ ...filters });
    this.#includeContent = includeContent;
  }

  /** @returns {string} The search query string (trimmed) */
  get query() { return this.#query; }
  
  /** @returns {number} Maximum results limit (1-100) */
  get limit() { return this.#limit; }
  
  /** @returns {number} Minimum similarity threshold (0-1) */
  get threshold() { return this.#threshold; }
  
  /** @returns {Object} Frozen filter options object */
  get filters() { return this.#filters; }
  
  /** @returns {boolean} Whether to include content in results */
  get includeContent() { return this.#includeContent; }

  /**
   * Creates a new SearchContext with modified values.
   * Original context remains unchanged (immutable pattern).
   * 
   * @param {Partial<SearchContextOptions>} overrides - Values to override
   * @returns {SearchContext} New context with merged values
   * @example
   * const newCtx = ctx.with({ limit: 50 });
   */
  with(overrides) {
    return new SearchContext({
      query: this.#query,
      limit: this.#limit,
      threshold: this.#threshold,
      filters: this.#filters,
      includeContent: this.#includeContent,
      ...overrides
    });
  }
}
