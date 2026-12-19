import { beforeEach, describe, expect, it } from 'vitest';
import { IndexedDbPersistence, MemoryPersistence } from './indexedDb';
import { BACKUP_KEY, SAVE_KEY, SaveService } from './saveService';
import { makeTestState, TEST_NOW } from '../../test/helpers';

describe('SaveService and persistence adapters', () => {
  beforeEach(async () => {
    const adapter = new MemoryPersistence();
    const service = new SaveService(adapter, () => TEST_NOW);
    await service.clear();
  });

  it('round-trips a validated save through the abstract adapter', async () => {
    const adapter = new MemoryPersistence();
    const service = new SaveService(adapter, () => TEST_NOW);
    const state = makeTestState();
    await service.save(state);
    const loaded = await service.load();
    expect(loaded.source).toBe('autosave');
    expect(loaded.state).toEqual(state);
  });

  it('falls back to the mirrored backup when the primary save is corrupt', async () => {
    const adapter = new MemoryPersistence();
    const service = new SaveService(adapter, () => TEST_NOW);
    const state = makeTestState();
    await service.save(state);
    await adapter.save(SAVE_KEY, {
      version: 1,
      savedAt: TEST_NOW,
      state: { version: 1, broken: true },
    });
    const loaded = await service.load();
    expect(loaded.source).toBe('backup');
    expect(loaded.state).toEqual(state);
  });

  it('returns no save when both slots are missing or unusable', async () => {
    const adapter = new MemoryPersistence();
    const service = new SaveService(adapter, () => TEST_NOW);
    await adapter.save(SAVE_KEY, { version: 99, savedAt: TEST_NOW, state: {} });
    await adapter.save(BACKUP_KEY, { version: 1, savedAt: TEST_NOW, state: null });
    const loaded = await service.load();
    expect(loaded.state).toBeNull();
    expect(loaded.source).toBe('none');
  });

  it('persists and restores through the IndexedDB adapter', async () => {
    const adapter = new IndexedDbPersistence();
    const service = new SaveService(adapter, () => TEST_NOW);
    await service.clear();
    const state = makeTestState();
    await service.save(state);
    const loaded = await service.load();
    expect(loaded.source).toBe('autosave');
    expect(loaded.state).toEqual(state);
    await service.clear();
    const empty = await service.load();
    expect(empty.state).toBeNull();
    expect(empty.source).toBe('none');
  });
});
