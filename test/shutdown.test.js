import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  getShutdownState,
  setShutdownState,
  createShutdownHandler,
  setupShutdown
} from '../src/core/shutdown.js';

// Mock logger to avoid noise in tests
vi.mock('../src/utils/logger.js', () => ({
  serverLog: {
    info: vi.fn(),
    error: vi.fn()
  }
}));

describe('Shutdown Module', () => {
  beforeEach(() => {
    setShutdownState(false);
    vi.clearAllMocks();
  });

  afterEach(() => {
    setShutdownState(false);
  });

  describe('getShutdownState / setShutdownState', () => {
    it('returns false initially', () => {
      expect(getShutdownState()).toBe(false);
    });

    it('returns true after setting to true', () => {
      setShutdownState(true);
      expect(getShutdownState()).toBe(true);
    });

    it('can toggle shutdown state', () => {
      setShutdownState(true);
      expect(getShutdownState()).toBe(true);
      setShutdownState(false);
      expect(getShutdownState()).toBe(false);
    });
  });

  describe('createShutdownHandler', () => {
    let mockIndexer;
    let mockCache;
    let mockExit;

    beforeEach(() => {
      mockIndexer = {
        watcher: {
          unsubscribe: vi.fn().mockResolvedValue(undefined)
        },
        terminateWorkers: vi.fn()
      };
      mockCache = {
        flushPendingSave: vi.fn().mockResolvedValue(undefined)
      };
      mockExit = vi.spyOn(process, 'exit').mockImplementation(() => {});
    });

    afterEach(() => {
      mockExit.mockRestore();
    });

    it('creates a shutdown handler function', () => {
      const handler = createShutdownHandler({});
      expect(typeof handler).toBe('function');
    });

    it('sets shutdown state to true when called', async () => {
      const handler = createShutdownHandler({});
      await handler('SIGTERM');
      expect(getShutdownState()).toBe(true);
    });

    it('only runs once (idempotent)', async () => {
      const handler = createShutdownHandler({ indexer: mockIndexer, cache: mockCache });
      
      await handler('SIGTERM');
      await handler('SIGINT');
      
      expect(mockIndexer.terminateWorkers).toHaveBeenCalledTimes(1);
    });

    it('unsubscribes file watcher', async () => {
      const unsubscribeMock = mockIndexer.watcher.unsubscribe;
      const handler = createShutdownHandler({ indexer: mockIndexer });
      await handler('SIGTERM');

      expect(unsubscribeMock).toHaveBeenCalled();
      expect(mockIndexer.watcher).toBeNull();
    });

    it('terminates workers', async () => {
      const handler = createShutdownHandler({ indexer: mockIndexer });
      await handler('SIGTERM');

      expect(mockIndexer.terminateWorkers).toHaveBeenCalled();
    });

    it('flushes cache', async () => {
      const handler = createShutdownHandler({ cache: mockCache });
      await handler('SIGTERM');

      expect(mockCache.flushPendingSave).toHaveBeenCalled();
    });

    it('handles missing indexer gracefully', async () => {
      const handler = createShutdownHandler({ cache: mockCache });
      await expect(handler('SIGTERM')).resolves.not.toThrow();
    });

    it('handles missing cache gracefully', async () => {
      const handler = createShutdownHandler({ indexer: mockIndexer });
      await expect(handler('SIGTERM')).resolves.not.toThrow();
    });

    it('handles missing watcher gracefully', async () => {
      const indexerNoWatcher = { terminateWorkers: vi.fn() };
      const handler = createShutdownHandler({ indexer: indexerNoWatcher });
      await expect(handler('SIGTERM')).resolves.not.toThrow();
    });

    it('handles cache without flushPendingSave method', async () => {
      const cacheNoFlush = {};
      const handler = createShutdownHandler({ cache: cacheNoFlush });
      await expect(handler('SIGTERM')).resolves.not.toThrow();
    });

    it('calls process.exit(0) after cleanup', async () => {
      const handler = createShutdownHandler({});
      await handler('SIGTERM');
      expect(mockExit).toHaveBeenCalledWith(0);
    });

    it('handles errors during cleanup', async () => {
      mockIndexer.watcher.unsubscribe.mockRejectedValue(new Error('Cleanup failed'));
      const handler = createShutdownHandler({ indexer: mockIndexer });
      
      await handler('SIGTERM');
      expect(mockExit).toHaveBeenCalledWith(0);
    });
  });

  describe('setupShutdown', () => {
    let processOnSpy;
    let registeredHandlers;

    beforeEach(() => {
      registeredHandlers = {};
      processOnSpy = vi.spyOn(process, 'on').mockImplementation((signal, handler) => {
        registeredHandlers[signal] = handler;
        return process;
      });
    });

    afterEach(() => {
      processOnSpy.mockRestore();
    });

    it('registers SIGTERM handler', () => {
      setupShutdown({});
      expect(processOnSpy).toHaveBeenCalledWith('SIGTERM', expect.any(Function));
    });

    it('registers SIGINT handler', () => {
      setupShutdown({});
      expect(processOnSpy).toHaveBeenCalledWith('SIGINT', expect.any(Function));
    });

    it('returns the shutdown handler', () => {
      const handler = setupShutdown({});
      expect(typeof handler).toBe('function');
    });

    it('SIGTERM handler triggers graceful shutdown', async () => {
      const mockExit = vi.spyOn(process, 'exit').mockImplementation(() => {});
      setupShutdown({});

      await registeredHandlers['SIGTERM']();
      
      expect(getShutdownState()).toBe(true);
      mockExit.mockRestore();
    });

    it('SIGINT handler triggers graceful shutdown', async () => {
      setShutdownState(false);
      const mockExit = vi.spyOn(process, 'exit').mockImplementation(() => {});
      setupShutdown({});

      await registeredHandlers['SIGINT']();
      
      expect(getShutdownState()).toBe(true);
      mockExit.mockRestore();
    });
  });
});
