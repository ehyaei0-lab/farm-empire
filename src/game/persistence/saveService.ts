import type { GameState } from '../core/types';
import { CURRENT_SCHEMA_VERSION, migrateEnvelope } from './migrations';
import type { PersistenceAdapter, SaveEnvelope } from './types';
import { validateGameState } from './validation';

export const SAVE_KEY = 'farm-empire.autosave';
export const BACKUP_KEY = 'farm-empire.backup';

export type SaveSource = 'autosave' | 'backup' | 'none';

export interface LoadOutcome {
  state: GameState | null;
  source: SaveSource;
}

/**
 * Coordinates versioned serialization, validation and backup recovery.
 * Economy and production modules never import this file.
 */
export class SaveService {
  constructor(
    private readonly persistence: PersistenceAdapter,
    private readonly now: () => number = Date.now,
  ) {}

  /**
   * Load the autosave, falling back to the mirrored backup slot if the primary
   * save is missing, malformed or fails validation.
   */
  async load(): Promise<LoadOutcome> {
    const slots: Array<{ source: SaveSource; key: string }> = [
      { source: 'autosave', key: SAVE_KEY },
      { source: 'backup', key: BACKUP_KEY },
    ];
    for (const slot of slots) {
      try {
        const raw = await this.persistence.load(slot.key);
        if (!raw) continue;
        const envelope = migrateEnvelope(raw);
        if (!envelope) continue;
        const state = validateGameState(envelope.state, this.now());
        if (state) return { state, source: slot.source };
      } catch {
        // Try the next slot; a storage failure should never crash the game.
      }
    }
    return { state: null, source: 'none' };
  }

  /** Save the current state to the primary slot and mirror it as a backup. */
  async save(state: GameState): Promise<void> {
    const envelope: SaveEnvelope = {
      version: CURRENT_SCHEMA_VERSION,
      savedAt: Math.floor(this.now()),
      state,
    };
    await this.persistence.save(SAVE_KEY, envelope);
    try {
      await this.persistence.save(BACKUP_KEY, envelope);
    } catch {
      // The primary save succeeded; a stale backup is acceptable and reported
      // nowhere because the game already has a durable current save.
    }
  }

  async clear(): Promise<void> {
    await this.persistence.remove(SAVE_KEY);
    await this.persistence.remove(BACKUP_KEY);
  }
}
