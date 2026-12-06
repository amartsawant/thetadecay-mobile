// Plain on-phone storage for market data that is not secret (the day's contract list), in the
// webview's IndexedDB. Never the token: that lives only in the Keystore (native/secure.ts).
import type { DataCache } from '@optiq/adapters';

const STORE = 'cache';

function open(db: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(db, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('could not open the market cache'));
  });
}

function run<T>(
  db: string,
  mode: IDBTransactionMode,
  act: (s: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  return open(db).then(
    (conn) =>
      new Promise<T>((resolve, reject) => {
        const tx = conn.transaction(STORE, mode);
        const req = act(tx.objectStore(STORE));
        tx.oncomplete = () => {
          conn.close();
          resolve(req.result);
        };
        tx.onerror = () => {
          conn.close();
          reject(tx.error ?? new Error('market cache error'));
        };
      }),
  );
}

/** `db` names the IndexedDB database: market data and run records are kept apart. */
export function indexedDbCache(db = 'optiq-market'): DataCache {
  return {
    read: async (name) => {
      const v = await run(db, 'readonly', (s) => s.get(name) as IDBRequest<unknown>);
      return typeof v === 'string' ? v : null;
    },
    write: async (name, value) => {
      await run(db, 'readwrite', (s) => s.put(value, name));
    },
    remove: async (name) => {
      await run(db, 'readwrite', (s) => s.delete(name));
    },
    names: async () => (await run(db, 'readonly', (s) => s.getAllKeys())).map(String),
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
