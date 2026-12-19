import type { PersistenceAdapter, SaveEnvelope } from './types';

const DB_NAME = 'farm-empire';
const DB_VERSION = 1;
const STORE_NAME = 'saves';

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed.'));
  });
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is not available.'));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Could not open IndexedDB.'));
    request.onblocked = () => reject(new Error('IndexedDB upgrade was blocked.'));
  });
}

/** IndexedDB persistence; the only module that knows about browser storage. */
export class IndexedDbPersistence implements PersistenceAdapter {
  private dbPromise: Promise<IDBDatabase> | null = null;

  private getDb(): Promise<IDBDatabase> {
    if (!this.dbPromise) {
      this.dbPromise = openDatabase().catch((error: unknown) => {
        // Allow a later retry if the first open failed (for example a blocked upgrade).
        this.dbPromise = null;
        throw error;
      });
    }
    return this.dbPromise;
  }

  async save(key: string, value: SaveEnvelope): Promise<void> {
    const db = await this.getDb();
    await new Promise<void>((resolve, reject) => {
      try {
        const transaction = db.transaction(STORE_NAME, 'readwrite');
        transaction.objectStore(STORE_NAME).put(value, key);
        transaction.oncomplete = () => resolve();
        transaction.onerror = () =>
          reject(transaction.error ?? new Error('IndexedDB save failed.'));
        transaction.onabort = () =>
          reject(transaction.error ?? new Error('IndexedDB save was aborted.'));
      } catch (error) {
        reject(error instanceof Error ? error : new Error('IndexedDB save failed.'));
      }
    });
  }

  async load(key: string): Promise<SaveEnvelope | null> {
    const db = await this.getDb();
    return new Promise<SaveEnvelope | null>((resolve, reject) => {
      try {
        const transaction = db.transaction(STORE_NAME, 'readonly');
        const request = transaction.objectStore(STORE_NAME).get(key);
        request.onsuccess = () => {
          const result = request.result as SaveEnvelope | undefined;
          resolve(result ?? null);
        };
        request.onerror = () =>
          reject(request.error ?? new Error('IndexedDB load failed.'));
      } catch (error) {
        reject(error instanceof Error ? error : new Error('IndexedDB load failed.'));
      }
    });
  }

  async remove(key: string): Promise<void> {
    const db = await this.getDb();
    await new Promise<void>((resolve, reject) => {
      try {
        const transaction = db.transaction(STORE_NAME, 'readwrite');
        transaction.objectStore(STORE_NAME).delete(key);
        transaction.oncomplete = () => resolve();
        transaction.onerror = () =>
          reject(transaction.error ?? new Error('IndexedDB delete failed.'));
        transaction.onabort = () =>
          reject(transaction.error ?? new Error('IndexedDB delete was aborted.'));
      } catch (error) {
        reject(error instanceof Error ? error : new Error('IndexedDB delete failed.'));
      }
    });
  }
}

/** Last-resort browser fallback for environments without IndexedDB. */
export class LocalStoragePersistence implements PersistenceAdapter {
  private getStorage(): Storage | null {
    try {
      return typeof localStorage !== 'undefined' ? localStorage : null;
    } catch {
      return null;
    }
  }

  async save(key: string, value: SaveEnvelope): Promise<void> {
    const storage = this.getStorage();
    if (!storage) throw new Error('Browser storage is unavailable.');
    storage.setItem(key, JSON.stringify(value));
  }

  async load(key: string): Promise<SaveEnvelope | null> {
    const storage = this.getStorage();
    if (!storage) return null;
    const raw = storage.getItem(key);
    if (!raw) return null;
    try {
      return JSON.parse(raw) as SaveEnvelope;
    } catch {
      return null;
    }
  }

  async remove(key: string): Promise<void> {
    this.getStorage()?.removeItem(key);
  }
}

export class MemoryPersistence implements PersistenceAdapter {
  private readonly store = new Map<string, SaveEnvelope>();

  async save(key: string, value: SaveEnvelope): Promise<void> {
    this.store.set(key, value);
  }

  async load(key: string): Promise<SaveEnvelope | null> {
    return this.store.get(key) ?? null;
  }

  async remove(key: string): Promise<void> {
    this.store.delete(key);
  }
}

export function createBrowserPersistence(): PersistenceAdapter {
  if (typeof indexedDB !== 'undefined') return new IndexedDbPersistence();
  if (typeof localStorage !== 'undefined') return new LocalStoragePersistence();
  return new MemoryPersistence();
}
