// Everything a player saves stays in this browser, kept apart per account ("guest" before sign-in).
import { store } from './lib.js';

export const owner = store('guest');

const prefix = () => `sf:${owner.get()}:`;
export function readLocal(key, fallback) {
  try {
    const text = localStorage.getItem(prefix() + key);
    return text == null ? fallback : JSON.parse(text);
  } catch { return fallback; }
}
export function writeLocal(key, value) {
  try { localStorage.setItem(prefix() + key, JSON.stringify(value)); return true; } catch { return false; }
}
/** Device-wide settings, the same for every account on this browser. */
export function readDevice(key, fallback) {
  try { const text = localStorage.getItem('sf:device:' + key); return text == null ? fallback : JSON.parse(text); } catch { return fallback; }
}
export function writeDevice(key, value) { try { localStorage.setItem('sf:device:' + key, JSON.stringify(value)); } catch {} }

/** A persisted value that follows the current account. */
export function persisted(key, initial) {
  // Saved fields win; fields added since it was saved start from their initial value.
  const load = () => {
    const base = structuredClone(initial), saved = readLocal(key, null);
    if (saved && typeof saved === 'object' && !Array.isArray(saved) && base && typeof base === 'object') return { ...base, ...saved };
    return saved ?? base;
  };
  const value = store(load());
  let current = owner.get();
  owner.subscribe(next => { if (next !== current) { current = next; value.set(load()); } });
  const set = value.set.bind(value);
  value.set = next => { set(next); writeLocal(key, value.get()); };
  value.patch = fields => value.set({ ...value.get(), ...fields });
  return value;
}

// IndexedDB: games and their reviews can be thousands of records.
const DB_NAME = 'square-force', DB_VERSION = 1;
let dbPromise = null;
function db() {
  dbPromise ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const base = request.result;
      for (const name of ['games', 'reviews']) {
        if (!base.objectStoreNames.contains(name)) {
          const objects = base.createObjectStore(name, { keyPath: 'key' });
          objects.createIndex('owner', 'owner');
        }
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return dbPromise;
}

function tx(name, mode, work) {
  return db().then(base => new Promise((resolve, reject) => {
    const transaction = base.transaction(name, mode);
    const objects = transaction.objectStore(name);
    let result;
    Promise.resolve(work(objects)).then(value => { result = value; });
    transaction.oncomplete = () => resolve(result);
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error ?? new Error('Save failed'));
  }));
}
const wrap = request => new Promise((resolve, reject) => { request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });

export const records = {
  async all(name, who = owner.get()) {
    return tx(name, 'readonly', objects => wrap(objects.index('owner').getAll(who)));
  },
  async get(name, id, who = owner.get()) {
    return tx(name, 'readonly', objects => wrap(objects.get(`${who}:${id}`)));
  },
  async put(name, record, who = owner.get()) {
    return tx(name, 'readwrite', objects => { objects.put({ ...record, owner: who, key: `${who}:${record.id}` }); });
  },
  async putMany(name, list, who = owner.get()) {
    return tx(name, 'readwrite', objects => { for (const record of list) objects.put({ ...record, owner: who, key: `${who}:${record.id}` }); });
  },
  async remove(name, id, who = owner.get()) {
    return tx(name, 'readwrite', objects => { objects.delete(`${who}:${id}`); });
  },
  async removeMany(name, ids, who = owner.get()) {
    return tx(name, 'readwrite', objects => { for (const id of ids) objects.delete(`${who}:${id}`); });
  },
  async clearOwner(who) {
    for (const name of ['games', 'reviews']) {
      const list = await records.all(name, who);
      await tx(name, 'readwrite', objects => { for (const record of list) objects.delete(record.key); });
    }
    for (const key of Object.keys(localStorage)) if (key.startsWith(`sf:${who}:`)) localStorage.removeItem(key);
  },
};
