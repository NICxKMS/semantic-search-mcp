import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ProgressReporter } from '../src/indexing/progress-reporter.js';

describe('ProgressReporter', () => {
  let reporter;
  let mockServer;

  beforeEach(() => {
    mockServer = {
      sendNotification: vi.fn()
    };
    reporter = new ProgressReporter();
  });

  describe('constructor', () => {
    it('initializes with no server by default', () => {
      const r = new ProgressReporter();
      expect(r.server).toBeNull();
    });

    it('accepts server in constructor', () => {
      const r = new ProgressReporter(mockServer);
      expect(r.server).toBe(mockServer);
    });
  });

  describe('setServer', () => {
    it('sets the server instance', () => {
      reporter.setServer(mockServer);
      expect(reporter.server).toBe(mockServer);
    });

    it('allows updating server instance', () => {
      const anotherServer = { sendNotification: vi.fn() };
      reporter.setServer(mockServer);
      reporter.setServer(anotherServer);
      expect(reporter.server).toBe(anotherServer);
    });
  });

  describe('send', () => {
    it('sends notification when server is set', () => {
      reporter.setServer(mockServer);
      reporter.send(50, 100, 'Processing...');

      expect(mockServer.sendNotification).toHaveBeenCalledWith(
        'notifications/progress',
        {
          progressToken: 'indexing',
          progress: 50,
          total: 100,
          message: 'Processing...'
        }
      );
    });

    it('does nothing when server is not set', () => {
      reporter.send(50, 100, 'Processing...');
      expect(mockServer.sendNotification).not.toHaveBeenCalled();
    });

    it('silently ignores errors from sendNotification', () => {
      mockServer.sendNotification.mockImplementation(() => {
        throw new Error('Client does not support notifications');
      });
      reporter.setServer(mockServer);

      expect(() => reporter.send(50, 100, 'Processing...')).not.toThrow();
    });
  });

  describe('complete', () => {
    it('sends 100% progress notification', () => {
      reporter.setServer(mockServer);
      reporter.complete('All done!');

      expect(mockServer.sendNotification).toHaveBeenCalledWith(
        'notifications/progress',
        {
          progressToken: 'indexing',
          progress: 100,
          total: 100,
          message: 'All done!'
        }
      );
    });
  });

  describe('sendDiscoveryComplete', () => {
    it('sends 5% progress with file count', () => {
      reporter.setServer(mockServer);
      reporter.sendDiscoveryComplete(42);

      expect(mockServer.sendNotification).toHaveBeenCalledWith(
        'notifications/progress',
        {
          progressToken: 'indexing',
          progress: 5,
          total: 100,
          message: 'Discovered 42 files'
        }
      );
    });
  });

  describe('sendFilteringComplete', () => {
    it('sends 10% progress with changed file count', () => {
      reporter.setServer(mockServer);
      reporter.sendFilteringComplete(15);

      expect(mockServer.sendNotification).toHaveBeenCalledWith(
        'notifications/progress',
        {
          progressToken: 'indexing',
          progress: 10,
          total: 100,
          message: 'Processing 15 changed files'
        }
      );
    });
  });

  describe('sendIndexingProgress', () => {
    it('calculates progress percentage correctly at start', () => {
      reporter.setServer(mockServer);
      reporter.sendIndexingProgress(0, 100);

      // Progress = 10 + (0/100) * 85 = 10
      expect(mockServer.sendNotification).toHaveBeenCalledWith(
        'notifications/progress',
        expect.objectContaining({
          progress: 10,
          message: 'Indexed 0/100 files'
        })
      );
    });

    it('calculates progress percentage correctly at midpoint', () => {
      reporter.setServer(mockServer);
      reporter.sendIndexingProgress(50, 100);

      // Progress = 10 + (50/100) * 85 = 10 + 42.5 = 52 (floored)
      expect(mockServer.sendNotification).toHaveBeenCalledWith(
        'notifications/progress',
        expect.objectContaining({
          progress: 52,
          message: 'Indexed 50/100 files'
        })
      );
    });

    it('calculates progress percentage correctly at end', () => {
      reporter.setServer(mockServer);
      reporter.sendIndexingProgress(100, 100);

      // Progress = 10 + (100/100) * 85 = 95
      expect(mockServer.sendNotification).toHaveBeenCalledWith(
        'notifications/progress',
        expect.objectContaining({
          progress: 95,
          message: 'Indexed 100/100 files'
        })
      );
    });
  });
});
