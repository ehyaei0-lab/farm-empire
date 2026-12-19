/** A versioned save file envelope written to any persistence backend. */
export interface SaveEnvelope {
  version: number;
  savedAt: number;
  state: unknown;
}

/**
 * Abstract persistence boundary. Game economy and production rules never know
 * whether saves live in IndexedDB, a cloud database or memory.
 */
export interface PersistenceAdapter {
  save(key: string, value: SaveEnvelope): Promise<void>;
  load(key: string): Promise<SaveEnvelope | null>;
  remove(key: string): Promise<void>;
}
