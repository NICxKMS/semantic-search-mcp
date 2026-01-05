import path from "path";
import { splitCodeIdentifiers } from "./query-preprocessor.js";
import { SYMBOL_PATTERNS, getPatternsForExtension } from "./symbol-patterns.js";
import {
  MAX_SYMBOL_QUERY_LENGTH_SEARCH,
  MAX_SYMBOLS_PER_FILE,
  MAX_TOTAL_SYMBOLS,
  MAX_SYMBOL_CONTENT_LENGTH
} from "../core/constants.js";

/**
 * Symbol Search Feature
 * 
 * Fast lookup of functions, classes, and other named symbols.
 * Uses regex-based extraction for speed (no embedding required).
 * 
 * Security: Includes iteration limits and input validation to prevent
 * CPU exhaustion attacks (CWE-400, CWE-20 mitigation)
 */

// Alias for backward compatibility within this module
const MAX_QUERY_LENGTH = MAX_SYMBOL_QUERY_LENGTH_SEARCH;
const MAX_CONTENT_LENGTH = MAX_SYMBOL_CONTENT_LENGTH;

export class SymbolSearch {
  constructor(cache, config) {
    this.cache = cache;
    this.config = config;
    this.symbolIndex = null;
    this.lastBuildSize = 0;
  }

  /**
   * Build symbol index from vector store
   * Security: Limited iteration prevents CPU exhaustion on large codebases
   */
  buildSymbolIndex() {
    const vectorStore = this.cache.getVectorStore();
    
    // Only rebuild if store changed
    if (this.symbolIndex && vectorStore.length === this.lastBuildSize) {
      return;
    }

    this.symbolIndex = new Map(); // symbol name -> array of locations
    let totalSymbols = 0;
    
    for (let i = 0; i < vectorStore.length; i++) {
      const chunk = vectorStore[i];
      
      // Security: Skip very large content chunks
      if (!chunk.content || chunk.content.length > MAX_CONTENT_LENGTH) {
        continue;
      }
      
      const ext = path.extname(chunk.file).slice(1);
      
      // Get patterns for this file type
      const patterns = this.getPatternsForExt(ext);
      let fileSymbolCount = 0;
      
      for (const pattern of patterns) {
        // Reset regex state
        pattern.lastIndex = 0;
        
        let match;
        while ((match = pattern.exec(chunk.content)) !== null) {
          // Security: Limit symbols per file
          if (fileSymbolCount >= MAX_SYMBOLS_PER_FILE) {
            break;
          }
          
          const symbolName = match[1];
          if (!symbolName || symbolName.length < 2 || symbolName.length > 100) continue;
          
          // Store symbol
          const key = symbolName.toLowerCase();
          if (!this.symbolIndex.has(key)) {
            this.symbolIndex.set(key, []);
          }
          
          // Avoid duplicates in same file
          const locations = this.symbolIndex.get(key);
          const isDuplicate = locations.some(
            loc => loc.file === chunk.file && 
                   loc.startLine === chunk.startLine
          );
          
          if (!isDuplicate) {
            locations.push({
              name: symbolName,
              file: chunk.file,
              startLine: chunk.startLine,
              endLine: chunk.endLine,
              content: chunk.content,
              chunkIndex: i
            });
            fileSymbolCount++;
            totalSymbols++;
          }
        }
        
        // Security: Exit pattern loop if file limit reached
        if (fileSymbolCount >= MAX_SYMBOLS_PER_FILE) {
          break;
        }
      }
      
      // Security: Exit if total limit reached
      if (totalSymbols >= MAX_TOTAL_SYMBOLS) {
        break;
      }
    }
    
    this.lastBuildSize = vectorStore.length;
  }

  getPatternsForExt(ext) {
    return getPatternsForExtension(ext);
  }

  /**
   * Search for symbols by name pattern
   * @param {string} query - Symbol name or pattern to search for
   * @param {number} [maxResults=10] - Maximum results to return
   * @returns {Array<{name: string, file: string, startLine: number, endLine: number, content: string, matchType: string, score: number}>}
   */
  search(query, maxResults = 10) {
    // Security: Validate and sanitize input (CWE-20)
    if (!query || typeof query !== 'string') {
      return [];
    }
    
    // Truncate long queries
    const sanitizedQuery = query.slice(0, MAX_QUERY_LENGTH).trim();
    if (sanitizedQuery.length === 0) {
      return [];
    }
    
    // Clamp maxResults
    const safeMaxResults = Math.max(1, Math.min(100, maxResults || 10));
    
    this.buildSymbolIndex();
    
    const queryLower = sanitizedQuery.toLowerCase();
    const queryTerms = splitCodeIdentifiers(sanitizedQuery).split(/\s+/).filter(t => t.length > 1);
    
    const results = [];
    
    for (const [symbolKey, locations] of this.symbolIndex) {
      // Exact match
      if (symbolKey === queryLower) {
        for (const loc of locations) {
          results.push({ ...loc, matchType: 'exact', score: 1.0 });
        }
        continue;
      }
      
      // Prefix match
      if (symbolKey.startsWith(queryLower)) {
        for (const loc of locations) {
          results.push({ ...loc, matchType: 'prefix', score: 0.8 });
        }
        continue;
      }
      
      // Contains match
      if (symbolKey.includes(queryLower)) {
        for (const loc of locations) {
          results.push({ ...loc, matchType: 'contains', score: 0.6 });
        }
        continue;
      }
      
      // Split term match (camelCase aware)
      const symbolTerms = splitCodeIdentifiers(symbolKey).split(/\s+/);
      const matchedTerms = queryTerms.filter(qt => 
        symbolTerms.some(st => st.includes(qt) || qt.includes(st))
      );
      
      if (matchedTerms.length > 0) {
        const score = 0.4 * (matchedTerms.length / queryTerms.length);
        for (const loc of locations) {
          results.push({ ...loc, matchType: 'partial', score });
        }
      }
    }
    
    // Sort by score, then by name length (shorter = more relevant)
    results.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return a.name.length - b.name.length;
    });
    
    return results.slice(0, safeMaxResults);
  }

  formatResults(results) {
    if (results.length === 0) {
      return "No symbols found matching your query.";
    }

    return results.map((r, idx) => {
      const relPath = path.relative(this.config.searchDirectory, r.file);
      const matchBadge = r.matchType === 'exact' ? '✓ exact' : 
                         r.matchType === 'prefix' ? '~ prefix' : 
                         r.matchType === 'contains' ? '⊃ contains' : '∂ partial';
      
      return `## ${r.name} (${matchBadge})\n` +
             `**File:** \`${relPath}\`\n` +
             `**Lines:** ${r.startLine}-${r.endLine}\n\n` +
             "```" + path.extname(r.file).slice(1) + "\n" +
             r.content + "\n" +
             "```\n";
    }).join("\n");
  }
}

// MCP Tool definition
export function getToolDefinition(config) {
  return {
    name: "find_symbol",
    description: "Fast lookup of functions, classes, and other named code symbols. Use this when you know the exact or partial name of what you're looking for (e.g., 'getUserById', 'Auth', 'handle'). Faster than semantic search for name-based lookups.",
    inputSchema: {
      type: "object",
      properties: {
        name: { 
          type: "string", 
          description: "Symbol name to search for (function, class, variable name)" 
        },
        maxResults: {
          type: "number",
          description: "Maximum number of results (default: 10)",
          default: 10
        }
      },
      required: ["name"]
    },
    annotations: {
      title: "Find Symbol",
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false
    }
  };
}

// Tool handler (sync - search() is synchronous)
export function handleToolCall(request, symbolSearch) {
  const name = request.params.arguments.name;
  const maxResults = request.params.arguments.maxResults || 10;
  
  const results = symbolSearch.search(name, maxResults);
  const formattedText = symbolSearch.formatResults(results);
  
  return {
    content: [{ type: "text", text: formattedText }]
  };
}
