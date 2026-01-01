/**
 * Tools Module Index
 * 
 * Re-exports all MCP tool handlers.
 */

export { getToolDefinition as getClearCacheToolDef, handleToolCall as handleClearCacheTool } from './clear-cache.js';
export { getToolDefinition as getSearchStatsToolDef, handleToolCall as handleSearchStatsTool } from './search-stats.js';
export { getToolDefinition as getIndexToolDef, handleToolCall as handleIndexTool } from './index-tool.js';
