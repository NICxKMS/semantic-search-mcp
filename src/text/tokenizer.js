/**
 * Token estimation and limits for embedding models
 * 
 * This module provides token counting utilities and model-specific limits
 * to ensure text chunks don't exceed the model's maximum sequence length.
 */

/**
 * Token limits for supported embedding models
 * Each model has its own maximum sequence length
 */
export const MODEL_TOKEN_LIMITS = {
  // Sentence Transformers / MiniLM family
  "Xenova/all-MiniLM-L6-v2": 256,
  "Xenova/all-MiniLM-L12-v2": 256,
  "Xenova/paraphrase-MiniLM-L6-v2": 128,
  "Xenova/paraphrase-MiniLM-L3-v2": 128,
  
  // MPNet models
  "Xenova/all-mpnet-base-v2": 384,
  "Xenova/paraphrase-mpnet-base-v2": 384,
  
  // Multilingual models
  "Xenova/paraphrase-multilingual-MiniLM-L12-v2": 128,
  "Xenova/paraphrase-multilingual-mpnet-base-v2": 256,
  
  // Code-specific models
  "Xenova/codebert-base": 512,
  "Xenova/graphcodebert-base": 512,
  
  // E5 models
  "Xenova/e5-small-v2": 512,
  "Xenova/e5-base-v2": 512,
  "Xenova/e5-large-v2": 512,
  
  // BGE models
  "Xenova/bge-small-en-v1.5": 512,
  "Xenova/bge-base-en-v1.5": 512,
  "Xenova/bge-large-en-v1.5": 512,
  
  // Default fallback
  "default": 256
};

/**
 * Get the maximum token limit for a given model
 * Case-insensitive lookup for robustness
 * @param {string} modelName - The model name (e.g., "Xenova/all-MiniLM-L6-v2")
 * @returns {number} Maximum tokens supported by the model
 */
export function getModelTokenLimit(modelName) {
  if (!modelName) return MODEL_TOKEN_LIMITS["default"];
  
  // Direct match first (fastest)
  if (MODEL_TOKEN_LIMITS[modelName] !== undefined) {
    return MODEL_TOKEN_LIMITS[modelName];
  }
  
  // Case-insensitive search
  const normalizedName = modelName.toLowerCase();
  for (const [key, value] of Object.entries(MODEL_TOKEN_LIMITS)) {
    if (key.toLowerCase() === normalizedName) {
      return value;
    }
  }
  
  return MODEL_TOKEN_LIMITS["default"];
}

/**
 * Get chunking parameters for a model
 * Returns target and overlap tokens based on the model's limit
 * @param {string} modelName - The model name
 * @returns {{ maxTokens: number, targetTokens: number, overlapTokens: number }}
 */
export function getChunkingParams(modelName) {
  const maxTokens = getModelTokenLimit(modelName);
  
  // Target: 85% of max to leave safety buffer
  const targetTokens = Math.floor(maxTokens * 0.85);
  
  // Overlap: 15-20% of target for context continuity
  const overlapTokens = Math.floor(targetTokens * 0.18);
  
  return {
    maxTokens,
    targetTokens,
    overlapTokens
  };
}

/**
 * Estimate token count for text (conservative estimate for code)
 * Uses a simple heuristic: counts words, special characters, and estimates subwords
 * 
 * This is conservative - actual tokenizers may produce fewer tokens.
 * For most accurate results, use the actual tokenizer, but this is much faster.
 * 
 * @param {string} text - The text to estimate tokens for
 * @returns {number} Estimated token count
 */
export function estimateTokens(text) {
  if (!text || text.length === 0) return 0;
  
  let tokenCount = 2; // [CLS] and [SEP]
  let wordLength = 0;
  let inWord = false;
  
  // Single pass through string - zero allocation
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    
    // Check if whitespace (space, tab, newline, cr)
    // 32=space, 9=tab, 10=newline, 13=cr
    const isWhitespace = code === 32 || code === 9 || code === 10 || code === 13;
    
    // Check for special characters (approximate list)
    // {}()[]:;,.!=+-*/%&|^~@#$"'`\<>
    // Most special chars are between 33-47, 58-64, 91-96, 123-126
    const isSpecial = 
      (code >= 33 && code <= 47) || 
      (code >= 58 && code <= 64) || 
      (code >= 91 && code <= 96) || 
      (code >= 123 && code <= 126);
      
    if (isWhitespace) {
      if (inWord) {
        // End of word logic
        if (wordLength <= 4) tokenCount += 1;
        else if (wordLength <= 10) tokenCount += 2;
        else tokenCount += Math.ceil(wordLength / 4);
        wordLength = 0;
        inWord = false;
      }
    } else if (isSpecial) {
      if (inWord) {
        // End of word due to special char
        if (wordLength <= 4) tokenCount += 1;
        else if (wordLength <= 10) tokenCount += 2;
        else tokenCount += Math.ceil(wordLength / 4);
        wordLength = 0;
        inWord = false;
      }
      // Count the special char itself (approx 0.5 tokens on average)
      // We alternate adding 0 and 1 to average out to 0.5 without floats
      if (i % 2 === 0) tokenCount++; 
    } else {
      // Normal char
      wordLength++;
      inWord = true;
    }
  }
  
  // Handle last word
  if (inWord) {
    if (wordLength <= 4) tokenCount += 1;
    else if (wordLength <= 10) tokenCount += 2;
    else tokenCount += Math.ceil(wordLength / 4);
  }
  
  return tokenCount;
}

/**
 * Check if text exceeds the token limit for a model
 * @param {string} text - The text to check
 * @param {string} modelName - The model name
 * @returns {boolean} True if the text exceeds the limit
 */
export function exceedsTokenLimit(text, modelName) {
  const limit = getModelTokenLimit(modelName);
  const tokens = estimateTokens(text);
  return tokens > limit;
}
