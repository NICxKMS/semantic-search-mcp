import fs from 'node:fs';

/**
 * Asynchronously check if a file exists.
 * Replacement for deprecated fs.existsSync in async contexts.
 * @param {string} filePath - Path to check
 * @returns {Promise<boolean>} True if file exists
 */
export async function fileExists(filePath) {
  try {
    await fs.promises.access(filePath, fs.constants.F_OK);
    return true;
  } catch {
    return false;
  }
}

/**
 * Asynchronously check if a directory exists.
 * @param {string} dirPath - Path to check
 * @returns {Promise<boolean>} True if directory exists
 */
export async function directoryExists(dirPath) {
  try {
    const stat = await fs.promises.stat(dirPath);
    return stat.isDirectory();
  } catch {
    return false;
  }
}
