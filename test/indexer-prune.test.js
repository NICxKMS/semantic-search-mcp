import { describe, it, expect, vi } from 'vitest';
import { CodebaseIndexer } from '../src/indexing/indexer.js';

describe('Indexer pruning', () => {
  it('calls changeDetector.deleteHash for pruned files', () => {
    const cache = {
      removeFileFromStore: vi.fn()
    };

    const changeDetector = {
      getTrackedFiles: vi.fn(() => ['a.js', 'b.js']),
      deleteHash: vi.fn()
    };

    const indexer = {
      cache,
      changeDetector,
      config: { verbose: false }
    };

    CodebaseIndexer.prototype._pruneDeletedFiles.call(indexer, ['b.js']);

    expect(cache.removeFileFromStore).toHaveBeenCalledTimes(1);
    expect(cache.removeFileFromStore).toHaveBeenCalledWith('a.js');
    expect(changeDetector.deleteHash).toHaveBeenCalledTimes(1);
    expect(changeDetector.deleteHash).toHaveBeenCalledWith('a.js');
  });
});
