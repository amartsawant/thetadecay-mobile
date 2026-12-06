// Plain on-phone storage for market data that is not secret (the day's contract list), in the
// webview's IndexedDB. Never the token: that lives only in the Keystore (native/secure.ts).
import type { DataCache } from '@optiq/adapters';

const DB = 'optiq-market';
const STORE = 'cache';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('could not open the market cache'));
  });
}

function run<T>(mode: IDBTransactionMode, act: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return open().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(STORE, mode);
        const req = act(tx.objectStore(STORE));
        tx.oncomplete = () => {
          db.close();
          resolve(req.result);
        };
        tx.onerror = () => {
          db.close();
          reject(tx.error ?? new Error('market cache error'));
        };
      }),
  );
}

export function indexedDbCache(): DataCache {
  return {
    read: async (name) => {
      const v = await run('readonly', (s) => s.get(name) as IDBRequest<unknown>);
      return typeof v === 'string' ? v : null;
    },
    write: async (name, value) => {
      await run('readwrite', (s) => s.put(value, name));
    },
    remove: async (name) => {
      await run('readwrite', (s) => s.delete(name));
    },
    names: async () => (await run('readonly', (s) => s.getAllKeys())).map(String),
  };
}

/** For tests and the browser without IndexedDB. */
export function memoryCache(): DataCache {
  const m = new Map<string, string>();
  return {
    read: async (n) => m.get(n) ?? null,
    write: async (n, v) => {
      m.set(n, v);
    },
    remove: async (n) => {
      m.delete(n);
    },
    names: async () => [...m.keys()],
  };
}
