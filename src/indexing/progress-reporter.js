/**
 * Progress Reporter Module
 * 
 * Sends MCP progress notifications to connected clients.
 * Handles graceful degradation when clients don't support notifications.
 */

/**
 * Reports progress to MCP clients via notifications.
 */
export class ProgressReporter {
  /**
   * @param {Object} [server] - MCP server instance (optional)
   */
  constructor(server = null) {
    this._server = server;
  }

  /**
   * Set or update the MCP server instance.
   * @param {Object} server - MCP server instance
   */
  setServer(server) {
    this._server = server;
  }

  /**
   * Get the current server instance.
   * @returns {Object|null}
   */
  get server() {
    return this._server;
  }

  /**
   * Send a progress notification to connected MCP clients.
   * Silently ignores errors if client doesn't support progress notifications.
   * 
   * @param {number} progress - Current progress value
   * @param {number} total - Total progress value (for percentage calculation)
   * @param {string} message - Human-readable progress message
   */
  send(progress, total, message) {
    if (this._server) {
      try {
        this._server.sendNotification("notifications/progress", {
          progressToken: "indexing",
          progress,
          total,
          message
        });
      } catch {
        // Silently ignore if client doesn't support progress notifications
      }
    }
  }

  /**
   * Send a completion notification (100% progress).
   * 
   * @param {string} message - Completion message
   */
  complete(message) {
    this.send(100, 100, message);
  }

  /**
   * Send a discovery phase progress update.
   * 
   * @param {number} fileCount - Number of files discovered
   */
  sendDiscoveryComplete(fileCount) {
    this.send(5, 100, `Discovered ${fileCount} files`);
  }

  /**
   * Send a filtering phase progress update.
   * 
   * @param {number} changedCount - Number of changed files to process
   */
  sendFilteringComplete(changedCount) {
    this.send(10, 100, `Processing ${changedCount} changed files`);
  }

  /**
   * Send an indexing progress update.
   * 
   * @param {number} processed - Files processed so far
   * @param {number} total - Total files to process
   */
  sendIndexingProgress(processed, total) {
    const progressPercent = Math.floor(10 + (processed / total) * 85);
    this.send(progressPercent, 100, `Indexed ${processed}/${total} files`);
  }
}
