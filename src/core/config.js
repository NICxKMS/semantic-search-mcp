/**
 * Configuration Module
 * 
 * Handles loading, validation, and merging of configuration from multiple sources.
 * 
 * Precedence (lowest to highest):
 * 1. Defaults (from SCHEMA)
 * 2. config.json
 * 3. Environment variables (SMART_CODING_*)
 * 4. Workspace mode overrides
 */

import fs from "fs/promises";
import path from "path";
import { ProjectDetector } from "../project/detector.js";
import { configLog as log } from "../utils/logger.js";

// Import schema and defaults from config-schema.js
import { SCHEMA, DEPRECATED_OPTIONS, DEFAULT_CONFIG } from "./config-schema.js";

// Import environment variable parsing from config-env.js
import { loadEnvOverrides } from "./config-env.js";

// ============================================================================
// Per-Field Validation
// ============================================================================

/**
 * Validate a single field value against its schema
 * @param {string} key - Field name
 * @param {*} value - Value to validate
 * @param {object} schema - Schema for this field
 * @returns {{ value: *, warning?: string }} - Validated value (may be default) and optional warning
 */
function validateField(key, value, schema) {
  // Handle undefined values
  if (value === undefined) {
    return { value: schema.default };
  }
  
  // Handle oneOf validation (multiple allowed types)
  if (schema.oneOf) {
    const valid = schema.oneOf.some(option => {
      if (option === null) return value === null;
      if (typeof option === 'string') return value === option;
      if (option.type === 'number') {
        return typeof value === 'number' && 
               !isNaN(value) &&
               (option.min === undefined || value >= option.min) &&
               (option.max === undefined || value <= option.max);
      }
      return false;
    });
    
    if (!valid) {
      return {
        value: schema.default,
        warning: `${key}: "${value}" is invalid, using default ${schema.default}`
      };
    }
    return { value };
  }
  
  // Type validation
  if (schema.type) {
    const actualType = Array.isArray(value) ? 'array' : typeof value;
    if (actualType !== schema.type) {
      return {
        value: schema.default,
        warning: `${key}: expected ${schema.type}, got ${actualType}, using default ${JSON.stringify(schema.default)}`
      };
    }
  }
  
  // Enum validation
  if (schema.enum) {
    if (!schema.enum.includes(value)) {
      return {
        value: schema.default,
        warning: `${key}: "${value}" must be one of [${schema.enum.join(', ')}], using default "${schema.default}"`
      };
    }
  }
  
  // Range validation (numbers)
  if (schema.type === 'number') {
    if (schema.min !== undefined && value < schema.min) {
      return {
        value: schema.default,
        warning: `${key}: ${value} is below minimum ${schema.min}, using default ${schema.default}`
      };
    }
    if (schema.max !== undefined && value > schema.max) {
      return {
        value: schema.default,
        warning: `${key}: ${value} is above maximum ${schema.max}, using default ${schema.default}`
      };
    }
  }
  
  // Custom validation function
  if (schema.validate && typeof schema.validate === 'function') {
    const result = schema.validate(value);
    if (result !== true) {
      return {
        value: schema.default,
        warning: `${key}: ${result || 'validation failed'}, using default ${JSON.stringify(schema.default)}`
      };
    }
  }
  
  return { value };
}

/**
 * Removes dangerous prototype pollution keys from config
 * @param {object} userConfig - User-provided configuration object
 * @returns {object} - Sanitized config object
 */
function sanitizeConfigKeys(userConfig) {
  const dangerous = ['__proto__', 'constructor', 'prototype'];
  for (const key of dangerous) {
    if (Object.hasOwn(userConfig, key)) {
      log.warn(`Config: ignoring dangerous key "${key}"`);
      delete userConfig[key];
    }
  }
  return userConfig;
}

/**
 * Validate full configuration object, field by field
 * Returns validated config with defaults applied for invalid fields
 * @param {object} userConfig - User-provided configuration object
 * @returns {{ config: object, warnings: string[] }} - Validated config and warnings
 */
function validateConfig(userConfig) {
  const warnings = [];
  const validatedConfig = {};
  
  // Check for deprecated options
  for (const [key, message] of Object.entries(DEPRECATED_OPTIONS)) {
    if (Object.hasOwn(userConfig, key)) {
      warnings.push(`DEPRECATED: ${message}`);
      delete userConfig[key];
    }
  }
  
  // Warn on unknown keys (but don't fail)
  for (const key of Object.keys(userConfig)) {
    if (!SCHEMA[key]) {
      warnings.push(`Unknown config key: "${key}" (ignored)`);
    }
  }
  
  // Validate each field against schema
  for (const [key, schema] of Object.entries(SCHEMA)) {
    const { value, warning } = validateField(key, userConfig[key], schema);
    if (value !== undefined) {
      validatedConfig[key] = value;
    }
    if (warning) {
      warnings.push(warning);
    }
  }
  
  return { config: validatedConfig, warnings };
}

// ============================================================================
// Module state
// ============================================================================

let config = { ...DEFAULT_CONFIG };

// ============================================================================
// Main loadConfig function
// ============================================================================

/**
 * Load and validate configuration from config.json, environment variables, and workspace overrides
 * 
 * Precedence (lowest to highest):
 * 1. Defaults (from SCHEMA)
 * 2. config.json
 * 3. Environment variables (SMART_CODING_*)
 * 4. Workspace mode overrides
 * 
 * @param {string|null} workspaceDir - Optional workspace directory
 * @returns {Promise<{config: Readonly<object>, warnings: string[]}>} - Frozen config and validation warnings
 */
export async function loadConfig(workspaceDir = null) {
  const warnings = [];
  
  try {
    // Determine the base directory for configuration
    let baseDir;
    let configPath;
    
    if (workspaceDir) {
      // Workspace mode: load config from workspace root
      baseDir = path.resolve(workspaceDir);
      configPath = path.join(baseDir, "config.json");
      log.info(`Workspace mode: ${baseDir}`);
    } else {
      // Server mode: use current working directory as base
      baseDir = process.cwd();
      configPath = path.join(baseDir, "config.json");
    }
    
    // Load user config from file
    let userConfig = {};
    try {
      const configData = await fs.readFile(configPath, "utf-8");
      userConfig = JSON.parse(configData);
      log.info("Loaded configuration from config.json");
    } catch (configError) {
      if (configError.code === 'ENOENT') {
        if (workspaceDir) {
          log.info(`No config.json in workspace, using defaults`);
        } else {
          log.info(`No config.json found, using defaults`);
        }
      } else if (configError instanceof SyntaxError) {
        warnings.push(`config.json: Invalid JSON syntax - ${configError.message}`);
        log.warn(`Invalid JSON in config.json: ${configError.message}`);
      } else {
        warnings.push(`config.json: ${configError.message}`);
        log.warn(`Error reading config.json: ${configError.message}`);
      }
    }
    
    // Sanitize user config (prototype pollution protection)
    userConfig = sanitizeConfigKeys(userConfig);
    
    // Merge with defaults
    const mergedConfig = { ...DEFAULT_CONFIG, ...userConfig };
    
    // Validate config field-by-field
    const { config: validatedConfig, warnings: validationWarnings } = validateConfig(mergedConfig);
    warnings.push(...validationWarnings);
    
    config = validatedConfig;
    
    // Set workspace-specific directories
    if (workspaceDir) {
      config.searchDirectory = baseDir;
      config.cacheDirectory = path.join(baseDir, ".workspace-semantic-index-cache");
      log.info(`Workspace mode: forced searchDirectory to ${baseDir}`);
    } else {
      config.searchDirectory = path.resolve(baseDir, config.searchDirectory);
      config.cacheDirectory = path.resolve(baseDir, config.cacheDirectory);
    }
    
    // Smart project detection
    if (config.smartIndexing !== false) {
      const detector = new ProjectDetector(config.searchDirectory);
      const detectedTypes = await detector.detectProjectTypes();
      
      if (detectedTypes.length > 0) {
        const smartPatterns = detector.getSmartIgnorePatterns();
        
        // Merge smart patterns with user patterns (user patterns take precedence)
        const userPatterns = userConfig.excludePatterns || [];
        config.excludePatterns = [
          ...smartPatterns,
          ...userPatterns
        ];
        
        log.info(`Smart indexing: ${detectedTypes.join(', ')}`);
        log.info(`Applied ${smartPatterns.length} smart ignore patterns`);
      } else {
        log.info("No project markers detected, using default patterns");
      }
    }
    
  } catch (error) {
    warnings.push(`Configuration error: ${error.message}`);
    log.warn("Using default configuration due to error");
    log.info(`Error: ${error.message}`);
    config = { ...DEFAULT_CONFIG };
  }
  
  // Apply environment variable overrides (prefix: SMART_CODING_*)
  const { overrides: envOverrides, overriddenKeys } = loadEnvOverrides();
  
  // Log when env vars override config
  for (const key of overriddenKeys) {
    const oldValue = config[key];
    const newValue = envOverrides[key];
    if (oldValue !== newValue) {
      log.info(`Env override: ${key} = ${JSON.stringify(newValue)} (was ${JSON.stringify(oldValue)})`);
    }
  }
  
  Object.assign(config, envOverrides);
  
  // Freeze config for V8 inline caching optimization
  const frozenConfig = Object.freeze(config);
  
  return {
    config: frozenConfig,
    warnings
  };
}

/**
 * Get the current configuration (for backward compatibility)
 * @returns {Readonly<object>}
 */
export function getConfig() {
  return config;
}

export { DEFAULT_CONFIG, SCHEMA };
