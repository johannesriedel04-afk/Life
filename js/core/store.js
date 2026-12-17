// Zentrale Datenhaltung über localStorage (mit In-Memory-Fallback).
// Einziger Ort, an dem localStorage benutzt werden darf.

export const APP_VERSION = '1.0.0';

const PREFIX = 'la.v1.';
const SETTINGS_KEY = PREFIX + 'settings';
const CORRUPT_SUFFIX = '.corrupt';
const COLL_RE = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;

/** Alle Collections aus dem Architektur-Vertrag. */
export const COLLECTIONS = [
  'workouts', 'customExercises', 'templates', 'bodyweight',
  'foodLog', 'customFoods', 'favorites',
  'events',
  'noteLists', 'notes'
];

export const DEFAULT_SETTINGS = Object.freeze({
  theme: 'black',
  accent: 'mono',
  name: '',
  goal: 'bulk',
  kcalGoal: 2800,
  proteinGoal: 150,
  carbsGoal: 330,
  fatGoal: 85,
  bodyweight: 75,
  heightCm: 180,
  age: 20,
  sex: 'm',
  restTimer: 90,
  weekStart: 1,
  trainingGoal: 3,
  onboarded: false
});

/** Standard-Notizlisten (feste IDs, damit andere Views sie referenzieren können). */
export const DEFAULT_NOTE_LISTS = Object.freeze([
  { id: 'l-shopping', name: 'Einkaufen', icon: 'cart', kind: 'checklist', order: 0 },
  { id: 'l-todos', name: 'To-dos', icon: 'check', kind: 'checklist', order: 1 },
  { id: 'l-movies', name: 'Filme & Serien', icon: 'film', kind: 'checklist', order: 2 },
  { id: 'l-wishes', name: 'Wünsche', icon: 'gift', kind: 'checklist', order: 3 },
  { id: 'l-notes', name: 'Notizen', icon: 'note', kind: 'notes', order: 4 }
]);

// ---------- Speicher-Backend ----------

function createMemoryStorage() {
  const map = new Map();
  return {
    get length() { return map.size; },
    key: (i) => Array.from(map.keys())[i] ?? null,
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); }
  };
}

function detectStorage() {
  try {
    const ls = globalThis.localStorage;
    if (!ls) return { storage: createMemoryStorage(), persistent: false };
    const probe = PREFIX + '__probe';
    ls.setItem(probe, '1');
    ls.removeItem(probe);
    return { storage: ls, persistent: true };
  } catch (e) {
    return { storage: createMemoryStorage(), persistent: false };
  }
}

const backend = detectStorage();
const storage = backend.storage;

// ---------- interne Helfer ----------

const cache = new Map();        // coll → Array (sortiert nach createdAt)
let settingsCache = null;
const subscribers = new Map();  // coll|'*' → Set<cb>
const errorListeners = new Set();
let lastErrorAt = 0;

const clone = typeof globalThis.structuredClone === 'function'
  ? (v) => globalThis.structuredClone(v)
  : (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));

function assertColl(coll) {
  if (typeof coll !== 'string' || !COLL_RE.test(coll) || coll === 'settings') {
    throw new Error(`Ungültiger Collection-Name: ${coll}`);
  }
}

function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function byCreated(a, b) {
  return (Number(a.createdAt) || 0) - (Number(b.createdAt) || 0);
}

function readRaw(key) {
  try {
    return storage.getItem(key);
  } catch (e) {
    return null;
  }
}

function isQuotaError(e) {
  if (!e) return false;
  return e.name === 'QuotaExceededError' || e.name === 'NS_ERROR_DOM_QUOTA_REACHED' || e.code === 22 || e.code === 1014;
}

function emitError(type, coll, error) {
  const now = Date.now();
  const detail = {
    type,
    coll,
    error,
    message: type === 'quota'
      ? 'Speicher voll – die letzte Änderung konnte nicht dauerhaft gespeichert werden.'
      : 'Speichern fehlgeschlagen – die Änderung gilt nur bis zum Neuladen.'
  };
  errorListeners.forEach((cb) => { try { cb(detail); } catch (e) { /* Listener-Fehler ignorieren */ } });
  if (now - lastErrorAt < 1500) return;
  lastErrorAt = now;
  try {
    if (typeof globalThis.dispatchEvent === 'function' && typeof globalThis.CustomEvent === 'function') {
      globalThis.dispatchEvent(new CustomEvent('store:error', { detail }));
    }
  } catch (e) { /* Umgebung ohne Events */ }
}

function writeRaw(key, value, coll) {
  try {
    storage.setItem(key, value);
    return true;
  } catch (e) {
    emitError(isQuotaError(e) ? 'quota' : 'write', coll, e);
    return false;
  }
}

function removeRaw(key) {
  try { storage.removeItem(key); } catch (e) { /* ignorieren */ }
}

function sanitizeArray(arr) {
  return arr.filter((o) => isPlainObject(o) && typeof o.id === 'string' && o.id);
}

function load(coll) {
  if (cache.has(coll)) return cache.get(coll);
  const key = PREFIX + coll;
  const raw = readRaw(key);
  let list = [];
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        list = sanitizeArray(parsed);
      } else {
        throw new Error('Kein Array');
      }
    } catch (e) {
      // Kaputte Daten sichern statt still zu überschreiben.
      if (readRaw(key + CORRUPT_SUFFIX) === null) writeRaw(key + CORRUPT_SUFFIX, raw, coll);
      list = [];
    }
  }
  list.sort(byCreated);
  cache.set(coll, list);
  return list;
}

function persist(coll) {
  const list = cache.get(coll) || [];
  return writeRaw(PREFIX + coll, JSON.stringify(list), coll);
}

function notify(coll) {
  const fire = (set) => {
    if (!set) return;
    Array.from(set).forEach((cb) => {
      try { cb(coll); } catch (e) {
        setTimeout(() => { throw e; }, 0);
      }
    });
  };
  fire(subscribers.get(coll));
  fire(subscribers.get('*'));
}

function loadSettings() {
  if (settingsCache) return settingsCache;
  let stored = {};
  const raw = readRaw(SETTINGS_KEY);
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      if (isPlainObject(parsed)) stored = parsed;
    } catch (e) {
      stored = {};
    }
  }
  settingsCache = { ...DEFAULT_SETTINGS, ...stored };
  return settingsCache;
}

function persistSettings() {
  return writeRaw(SETTINGS_KEY, JSON.stringify(settingsCache), 'settings');
}

function storedCollections() {
  const names = new Set(COLLECTIONS);
  try {
    for (let i = 0; i < storage.length; i++) {
      const k = storage.key(i);
      if (!k || !k.startsWith(PREFIX)) continue;
      const name = k.slice(PREFIX.length);
      if (name === 'settings' || name.endsWith(CORRUPT_SUFFIX) || !COLL_RE.test(name)) continue;
      names.add(name);
    }
  } catch (e) { /* ignorieren */ }
  cache.forEach((_, name) => names.add(name));
  return Array.from(names);
}

function allPrefixedKeys() {
  const keys = [];
  try {
    for (let i = 0; i < storage.length; i++) {
      const k = storage.key(i);
      if (k && k.startsWith(PREFIX)) keys.push(k);
    }
  } catch (e) { /* ignorieren */ }
  return keys;
}

function randomPart(len) {
  const chars = '0123456789abcdefghijklmnopqrstuvwxyz';
  let out = '';
  const c = globalThis.crypto;
  if (c && typeof c.getRandomValues === 'function') {
    const buf = new Uint8Array(len);
    c.getRandomValues(buf);
    for (let i = 0; i < len; i++) out += chars[buf[i] % 36];
    return out;
  }
  for (let i = 0; i < len; i++) out += chars[Math.floor(Math.random() * 36)];
  return out;
}

let lastTs = 0;
function nextTimestamp() {
  // Streng monoton, damit createdAt-Reihenfolge eindeutig bleibt.
  const now = Date.now();
  lastTs = now > lastTs ? now : lastTs + 1;
  return lastTs;
}

function insertSorted(list, obj) {
  const t = Number(obj.createdAt) || 0;
  let i = list.length;
  while (i > 0 && (Number(list[i - 1].createdAt) || 0) > t) i--;
  list.splice(i, 0, obj);
}

// ---------- Backup-Validierung ----------

function parseBackup(input) {
  let data = input;
  if (typeof input === 'string') {
    const text = input.trim().replace(/^﻿/, '');
    if (!text) throw new Error('Die Datei ist leer.');
    try {
      data = JSON.parse(text);
    } catch (e) {
      throw new Error('Das ist kein gültiges JSON.');
    }
  }
  if (!isPlainObject(data)) throw new Error('Unbekanntes Backup-Format.');
  if (data.app !== 'lifeapp') throw new Error('Das ist kein Backup dieser App.');
  const version = Number(data.version);
  if (!Number.isFinite(version) || version < 1) throw new Error('Unbekannte Backup-Version.');
  if (version > 1) throw new Error('Das Backup stammt aus einer neueren App-Version.');
  if (!isPlainObject(data.data)) throw new Error('Das Backup enthält keine Daten.');
  const out = {};
  let items = 0;
  Object.keys(data.data).forEach((coll) => {
    if (!COLL_RE.test(coll) || coll === 'settings') throw new Error(`Ungültige Collection im Backup: ${coll}`);
    const arr = data.data[coll];
    if (!Array.isArray(arr)) throw new Error(`Collection „${coll}“ ist kein Array.`);
    const clean = sanitizeArray(arr).map((o) => ({
      ...o,
      createdAt: Number(o.createdAt) || 0,
      updatedAt: Number(o.updatedAt) || Number(o.createdAt) || 0
    }));
    if (clean.length !== arr.length) throw new Error(`Collection „${coll}“ enthält ungültige Einträge.`);
    out[coll] = clean;
    items += clean.length;
  });
  const settings = isPlainObject(data.settings) ? { ...data.settings } : null;
  return {
    app: 'lifeapp',
    version: 1,
    exportedAt: data.exportedAt ?? null,
    data: out,
    settings,
    stats: { collections: Object.keys(out).length, items }
  };
}

// ---------- öffentliche API ----------

export const store = {
  /** true, wenn localStorage verfügbar ist (sonst nur In-Memory). */
  get persistent() { return backend.persistent; },

  uid() {
    return Date.now().toString(36) + randomPart(6);
  },

  all(coll) {
    assertColl(coll);
    return load(coll).map(clone);
  },

  get(coll, id) {
    assertColl(coll);
    const found = load(coll).find((o) => o.id === id);
    return found ? clone(found) : null;
  },

  add(coll, obj = {}) {
    assertColl(coll);
    const list = load(coll);
    const ts = nextTimestamp();
    const wanted = typeof obj.id === 'string' && obj.id && !list.some((o) => o.id === obj.id) ? obj.id : null;
    const item = { ...clone(obj), id: wanted || store.uid(), createdAt: ts, updatedAt: ts };
    list.push(item);
    persist(coll);
    notify(coll);
    return clone(item);
  },

  update(coll, id, patch = {}) {
    assertColl(coll);
    const list = load(coll);
    const idx = list.findIndex((o) => o.id === id);
    if (idx === -1) return null;
    const { id: _ignoredId, createdAt: _ignoredCreated, ...rest } = isPlainObject(patch) ? patch : {};
    const next = { ...list[idx], ...clone(rest), id: list[idx].id, createdAt: list[idx].createdAt, updatedAt: Date.now() };
    list[idx] = next;
    persist(coll);
    notify(coll);
    return clone(next);
  },

  remove(coll, id) {
    assertColl(coll);
    const list = load(coll);
    const idx = list.findIndex((o) => o.id === id);
    if (idx === -1) return null;
    const [removed] = list.splice(idx, 1);
    persist(coll);
    notify(coll);
    return clone(removed);
  },

  restore(coll, obj) {
    assertColl(coll);
    if (!isPlainObject(obj) || typeof obj.id !== 'string' || !obj.id) return null;
    const list = load(coll);
    const item = clone(obj);
    if (!Number(item.createdAt)) item.createdAt = nextTimestamp();
    if (!Number(item.updatedAt)) item.updatedAt = item.createdAt;
    const idx = list.findIndex((o) => o.id === item.id);
    if (idx !== -1) list.splice(idx, 1);
    insertSorted(list, item);
    persist(coll);
    notify(coll);
    return clone(item);
  },

  /** fn bekommt das gespeicherte Objekt (nicht mutieren!), Rückgabe sind Kopien. */
  where(coll, fn) {
    assertColl(coll);
    return load(coll).filter((o, i) => {
      try { return Boolean(fn(o, i)); } catch (e) { return false; }
    }).map(clone);
  },

  byDate(coll, iso) {
    assertColl(coll);
    return load(coll).filter((o) => o.date === iso).map(clone);
  },

  between(coll, fromIso, toIso) {
    assertColl(coll);
    return load(coll)
      .filter((o) => typeof o.date === 'string' && o.date >= fromIso && o.date <= toIso)
      .map(clone);
  },

  count(coll) {
    assertColl(coll);
    return load(coll).length;
  },

  settings() {
    return clone(loadSettings());
  },

  setSetting(key, value) {
    if (typeof key !== 'string' || !key) return store.settings();
    loadSettings();
    settingsCache = { ...settingsCache, [key]: clone(value) };
    persistSettings();
    notify('settings');
    return store.settings();
  },

  /** Mehrere Settings auf einmal (ein einziges 'settings'-Event). */
  setSettings(patch) {
    if (!isPlainObject(patch)) return store.settings();
    loadSettings();
    settingsCache = { ...settingsCache, ...clone(patch) };
    persistSettings();
    notify('settings');
    return store.settings();
  },

  /** cb(coll) bei jeder Änderung; '*' empfängt alle. → unsubscribe() */
  subscribe(coll, cb) {
    if (typeof cb !== 'function') return () => {};
    if (!subscribers.has(coll)) subscribers.set(coll, new Set());
    subscribers.get(coll).add(cb);
    return () => {
      const set = subscribers.get(coll);
      if (set) set.delete(cb);
    };
  },

  /** Speicherfehler (Quota etc.) abonnieren: cb({ type, coll, message, error }). */
  onError(cb) {
    errorListeners.add(cb);
    return () => errorListeners.delete(cb);
  },

  collections() {
    return storedCollections();
  },

  exportAll() {
    const data = {};
    storedCollections().forEach((coll) => {
      data[coll] = load(coll).map(clone);
    });
    return {
      app: 'lifeapp',
      version: 1,
      exportedAt: new Date().toISOString(),
      appVersion: APP_VERSION,
      data,
      settings: clone(loadSettings())
    };
  },

  /** Prüft ein Backup (String oder Objekt) ohne es zu importieren. Wirft Error mit deutscher Meldung. */
  validateBackup(input) {
    return parseBackup(input);
  },

  /**
   * Importiert ein Backup. mode 'replace' ersetzt alles (inkl. Settings),
   * 'merge' fügt hinzu (bei gleicher id gewinnt der neuere updatedAt, Settings bleiben).
   * → { collections, items, added, updated }
   */
  importAll(json, { mode = 'merge' } = {}) {
    const backup = parseBackup(json);
    if (mode !== 'replace' && mode !== 'merge') throw new Error('Unbekannter Import-Modus.');

    const previous = new Map();
    allPrefixedKeys().forEach((k) => previous.set(k, readRaw(k)));
    const prevSettings = settingsCache;

    const nextColls = {};
    let added = 0;
    let updated = 0;

    if (mode === 'replace') {
      Object.keys(backup.data).forEach((coll) => {
        nextColls[coll] = backup.data[coll].slice().sort(byCreated);
        added += backup.data[coll].length;
      });
    } else {
      Object.keys(backup.data).forEach((coll) => {
        const current = load(coll).slice();
        const index = new Map(current.map((o, i) => [o.id, i]));
        backup.data[coll].forEach((item) => {
          if (index.has(item.id)) {
            const i = index.get(item.id);
            if ((Number(item.updatedAt) || 0) > (Number(current[i].updatedAt) || 0)) {
              current[i] = item;
              updated++;
            }
          } else {
            index.set(item.id, current.length);
            current.push(item);
            added++;
          }
        });
        nextColls[coll] = current.sort(byCreated);
      });
    }

    // Schreiben; bei Fehler alles zurückrollen.
    let ok = true;
    if (mode === 'replace') {
      allPrefixedKeys().forEach((k) => {
        if (!k.endsWith(CORRUPT_SUFFIX)) removeRaw(k);
      });
    }
    for (const coll of Object.keys(nextColls)) {
      if (!writeRaw(PREFIX + coll, JSON.stringify(nextColls[coll]), coll)) { ok = false; break; }
    }
    let nextSettings = loadSettings();
    if (ok && mode === 'replace') {
      nextSettings = { ...DEFAULT_SETTINGS, ...(backup.settings || {}) };
      ok = writeRaw(SETTINGS_KEY, JSON.stringify(nextSettings), 'settings');
    }

    if (!ok) {
      allPrefixedKeys().forEach((k) => { if (!previous.has(k)) removeRaw(k); });
      previous.forEach((v, k) => { if (v !== null) { try { storage.setItem(k, v); } catch (e) { /* ignorieren */ } } });
      settingsCache = prevSettings;
      throw new Error('Nicht genug Speicherplatz für dieses Backup.');
    }

    const touched = new Set([...cache.keys(), ...Object.keys(nextColls)]);
    cache.clear();
    if (mode === 'replace') {
      COLLECTIONS.forEach((c) => touched.add(c));
    }
    Object.keys(nextColls).forEach((coll) => cache.set(coll, nextColls[coll]));
    settingsCache = nextSettings;

    touched.forEach((coll) => notify(coll));
    notify('settings');
    return { collections: backup.stats.collections, items: backup.stats.items, added, updated };
  },

  /** Löscht alle App-Daten inkl. Settings. */
  clearAll() {
    const names = storedCollections();
    allPrefixedKeys().forEach((k) => removeRaw(k));
    cache.clear();
    settingsCache = null;
    names.forEach((coll) => notify(coll));
    notify('settings');
  },

  /** Legt beim ersten Start die Standard-Notizlisten an (idempotent). → true, wenn angelegt. */
  seedDefaults() {
    const s = loadSettings();
    if (s.seededLists) return false;
    const existing = load('noteLists');
    let created = false;
    if (existing.length === 0) {
      created = true;
      const ts = nextTimestamp();
      DEFAULT_NOTE_LISTS.forEach((l, i) => {
        existing.push({ ...l, createdAt: ts + i, updatedAt: ts + i });
      });
      lastTs = ts + DEFAULT_NOTE_LISTS.length;
      persist('noteLists');
      notify('noteLists');
    }
    store.setSetting('seededLists', true);
    return created;
  },

  /** Ungefähre Speicherbelegung in Bytes (UTF-16) und Anzahl Einträge. */
  usage() {
    let bytes = 0;
    allPrefixedKeys().forEach((k) => {
      const v = readRaw(k) || '';
      bytes += (k.length + v.length) * 2;
    });
    let items = 0;
    storedCollections().forEach((coll) => { items += load(coll).length; });
    return { bytes, items };
  },

  /** Cache verwerfen (z. B. nach Änderung in einem anderen Tab) und alle benachrichtigen. */
  reload() {
    const names = new Set([...cache.keys(), ...storedCollections()]);
    cache.clear();
    settingsCache = null;
    names.forEach((coll) => notify(coll));
    notify('settings');
  }
};

// Änderungen aus anderen Tabs/Fenstern übernehmen.
try {
  if (backend.persistent && typeof globalThis.addEventListener === 'function') {
    globalThis.addEventListener('storage', (e) => {
      if (e.storageArea && e.storageArea !== storage) return;
      if (e.key === null) { store.reload(); return; }
      if (!e.key.startsWith(PREFIX)) return;
      const name = e.key.slice(PREFIX.length);
      if (name === 'settings') {
        settingsCache = null;
        notify('settings');
      } else if (COLL_RE.test(name)) {
        cache.delete(name);
        notify(name);
      }
    });
  }
} catch (e) { /* ignorieren */ }

export default store;
