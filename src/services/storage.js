/**
 * Offline persistence. Trip data + the offline mutation queue live in
 * IndexedDB (async, large quota). If IndexedDB is unavailable (private mode in
 * some browsers, old WebViews) we transparently fall back to localStorage.
 * Small UI preferences (theme, currency) use localStorage directly.
 */

const DB_NAME = 'smart-trip-planner';
const DB_VERSION = 1;
const STORE = 'kv';
const TRIP_KEY = 'trip-state';
const LS_PREFIX = 'stp:';

let dbPromise = null;

function openDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB not supported'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('IndexedDB blocked'));
  }).catch((err) => {
    dbPromise = null;
    throw err;
  });
  return dbPromise;
}

function idbRequest(mode, fn) {
  return openDb().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(STORE, mode);
        const req = fn(tx.objectStore(STORE));
        tx.oncomplete = () => resolve(req.result);
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
      }),
  );
}

function lsGet(key) {
  try {
    const raw = localStorage.getItem(LS_PREFIX + key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function lsSet(key, value) {
  try {
    localStorage.setItem(LS_PREFIX + key, JSON.stringify(value));
  } catch (err) {
    console.warn('[storage] localStorage write failed', err);
  }
}

/** Which backend actually served the last read/write — shown in the UI. */
export let storageBackend = 'indexeddb';

/** Loads the persisted `{ data, pendingQueue, savedAt }` record (or null). */
export async function loadTripState() {
  try {
    const value = await idbRequest('readonly', (s) => s.get(TRIP_KEY));
    storageBackend = 'indexeddb';
    return value ?? lsGet(TRIP_KEY); // migrate from fallback if IDB is empty
  } catch {
    storageBackend = 'localstorage';
    return lsGet(TRIP_KEY);
  }
}

export async function saveTripState(record) {
  const value = { ...record, savedAt: new Date().toISOString() };
  try {
    await idbRequest('readwrite', (s) => s.put(value, TRIP_KEY));
    storageBackend = 'indexeddb';
  } catch {
    storageBackend = 'localstorage';
    lsSet(TRIP_KEY, value);
  }
}

export async function clearTripState() {
  try {
    await idbRequest('readwrite', (s) => s.delete(TRIP_KEY));
  } catch {
    /* ignore */
  }
  try {
    localStorage.removeItem(LS_PREFIX + TRIP_KEY);
  } catch {
    /* ignore */
  }
}

/* ------------------------------------------------------ UI preferences -- */

export function loadPreference(key, fallback) {
  try {
    const v = localStorage.getItem(LS_PREFIX + key);
    return v === null ? fallback : v;
  } catch {
    return fallback;
  }
}

export function savePreference(key, value) {
  try {
    localStorage.setItem(LS_PREFIX + key, value);
  } catch {
    /* storage full / disabled — preference simply won't persist */
  }
}
