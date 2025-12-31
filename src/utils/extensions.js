/**
 * Extension normalization utility
 * 
 * Centralizes file extension handling to avoid duplicate logic across codebase.
 */

/**
 * Normalize a file extension to include leading dot
 * @param {string} ext - Extension with or without leading dot
 * @returns {string} Extension with leading dot (e.g., ".js")
 */
export function normalizeExtension(ext) {
  if (!ext) return '';
  return ext.startsWith('.') ? ext : `.${ext}`;
}

/**
 * Build a Set of normalized extensions from config
 * @param {string[]} extensions - Array of extensions (with or without dots)
 * @returns {Set<string>} Set of normalized extensions
 */
export function buildExtensionSet(extensions) {
  return new Set(extensions.map(normalizeExtension));
}
