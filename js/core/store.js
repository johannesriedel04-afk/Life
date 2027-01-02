// Zentrale Datenhaltung über localStorage (mit In-Memory-Fallback).
// Einziger Ort, an dem localStorage benutzt werden darf.
import { computeGoals, splitMacros } from './goals.js';
import { compress, decompress } from './lz.js';

export const APP_VERSION = '4.2.0';
export const SCHEMA_VERSION = 2;
export const BACKUP_VERSION = 2;

const PREFIX = 'la.v1.';
const SETTINGS_KEY = PREFIX + 'settings';
const CORRUPT_SUFFIX = '.corrupt';
const COLL_RE = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;

/**
 * Jahres-Archive: Diese Collections wachsen jeden Tag. Alte Einträge liegen komprimiert unter
 * 'la.v1.<coll>@<JJJJ>', alles Aktuelle wie bisher unter 'la.v1.<coll>'. Im Speicher ist beides eine Liste.
 */
// Kleine zuerst: Ist fast alles voll, schaffen sie beim Umzug den Platz für die großen.
const ARCHIVE_COLLS = new Set(['planSlots', 'journal', 'sleep', 'steps', 'events', 'suppLog', 'transactions', 'workouts', 'foodLog']);
const ARCHIVE_KEY_RE = /^([A-Za-z][A-Za-z0-9_]{0,63})@(\d{4})$/;
const ARCHIVE_AFTER_DAYS = 120;
const ARCHIVE_AFTER_DAYS_TIGHT = 45;  // wenn der Platz knapp wird; nichts Jüngeres kommt je ins Archiv
const ARCHIVE_MIN_CHARS = 40000;      // erst umziehen, wenn sich das Neuschreiben lohnt
const TIGHT_SHARE = 0.6;
/** Vorsichtige Annahme: 5 MB bei 2 Byte pro Zeichen (Safari erlaubt mindestens das). */
const LIMIT_BYTES = 5 * 1024 * 1024;

/** Alle Collections aus dem Architektur-Vertrag (V1 + V2). */
export const COLLECTIONS = [
  // V1
  'workouts', 'customExercises', 'templates', 'bodyweight',
  'foodLog', 'customFoods', 'favorites',
  'events',
  'noteLists', 'notes',
  // V2 – Training
  'trainingPlans', 'planSlots',
  // V2 – Ernährung
  'recipes', 'supplements', 'suppLog', 'pantry',
  // V4.2 – Essensplan für die Woche
  'mealPlan',
  // V2 – Kalender
  'studyPlan',
  // V3.1 – Journal
  'journal',
  // V3.2 – Schlaf und Schritte (je ein Eintrag pro Tag)
  'sleep', 'steps',
  // V2 – Finanzen
  'finAccounts', 'transactions', 'finRules', 'finSnapshots', 'finBudgets',
  // V4 – Depot: Käufe/Verkäufe/Dividenden und zuletzt geholte Kurse
  'finTrades', 'finQuotes'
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
  onboarded: false,
  // V2
  diet: 'vegetarian',             // 'omnivore' | 'vegetarian' | 'vegan'
  autoGoals: true,                // neues Körpergewicht → Ziele neu berechnen
  activity: 1.55,                 // Aktivitätsfaktor (PAL)
  trainingWeekdays: Object.freeze([1, 3, 5]), // 1 = Mo … 7 = So
  activePlanId: null,
  fiberGoal: null,                // null = aus Referenzwerten (goals.js)
  sugarMax: null,
  saltMax: null,
  backupPhotos: false,            // Backup-Export mit Fotos
  journalSince: '',               // Tag, ab dem an vergessene Journal-Tage erinnert wird
  sleepStart: 0,                  // „Ich gehe jetzt schlafen“: Zeitstempel (ms), 0 = nicht aktiv
  stepsImportAt: 0                // zuletzt Schritte aus Health geholt (ms)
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
  let ls = null;
  try {
    ls = globalThis.localStorage;
    if (!ls) return { storage: createMemoryStorage(), persistent: false };
    const probe = PREFIX + '__probe';
    ls.setItem(probe, '1');
    ls.removeItem(probe);
    return { storage: ls, persistent: true };
  } catch (e) {
    // Randvoll, aber lesbar: Die Daten sind da – sonst stünde der Nutzer vor einer leeren App.
    try { if (ls && isQuotaError(e) && ls.length > 0) return { storage: ls, persistent: true }; } catch (e2) { /* nicht lesbar */ }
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

/**
 * Tiefe Kopie. Einfache JSON-Objekte (praktisch alles hier) werden direkt kopiert – bei zehntausenden
 * Einträgen um ein Vielfaches schneller als structuredClone; alles andere geht weiter dorthin.
 */
function clone(v) {
  if (typeof v !== 'object' || v === null) {
    if (typeof v === 'function' || typeof v === 'symbol') return cloneOther(v);
    return v;
  }
  if (Array.isArray(v)) {
    const out = new Array(v.length);
    for (let i = 0; i < v.length; i++) out[i] = clone(v[i]);
    return out;
  }
  const proto = Object.getPrototypeOf(v);
  if (proto !== Object.prototype && proto !== null) return cloneOther(v);
  const out = {};
  const keys = Object.keys(v);
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    if (k !== '__proto__') out[k] = clone(v[k]);
  }
  return out;
}

function cloneOther(v) {
  return typeof globalThis.structuredClone === 'function'
    ? globalThis.structuredClone(v)
    : JSON.parse(JSON.stringify(v));
}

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
  const detail = {
    type,
    coll,
    error,
    message: type === 'quota'
      ? 'Speicher voll – die letzte Änderung konnte nicht dauerhaft gespeichert werden.'
      : 'Speichern fehlgeschlagen – die Änderung gilt nur bis zum Neuladen.'
  };
  const now = Date.now();
  const quiet = now - lastErrorAt < 1500;
  if (!quiet) lastErrorAt = now;
  sendError(detail, quiet);
}

function sendError(detail, quiet = false) {
  errorListeners.forEach((cb) => { try { cb(detail); } catch (e) { /* Listener-Fehler ignorieren */ } });
  if (!quiet) emitWindowEvent('store:error', detail);
}

/** → null, wenn geschrieben, sonst der Fehler. */
function tryWrite(key, value) {
  try {
    storage.setItem(key, value);
    return null;
  } catch (e) {
    return e || new Error('Schreiben fehlgeschlagen');
  }
}

function reportWriteError(error, coll) {
  emitError(isQuotaError(error) ? 'quota' : 'write', coll, error);
}

function writeRaw(key, value, coll) {
  const error = tryWrite(key, value);
  if (error) reportWriteError(error, coll);
  return !error;
}

function removeRaw(key) {
  try { storage.removeItem(key); } catch (e) { /* ignorieren */ }
}

function sanitizeArray(arr) {
  return arr.filter((o) => isPlainObject(o) && typeof o.id === 'string' && o.id);
}

/** Aktueller Teil einer Collection (unkomprimiert), sortiert. */
function readCurrent(coll) {
  const key = PREFIX + coll;
  const raw = readRaw(key);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) throw new Error('Kein Array');
    return sanitizeArray(parsed).sort(byCreated);
  } catch (e) {
    // Kaputte Daten sichern statt still zu überschreiben.
    if (readRaw(key + CORRUPT_SUFFIX) === null) writeRaw(key + CORRUPT_SUFFIX, raw, coll);
    return [];
  }
}

function load(coll) {
  if (cache.has(coll)) return cache.get(coll);
  const list = ARCHIVE_COLLS.has(coll) ? loadWithArchives(coll) : readCurrent(coll);
  cache.set(coll, list);
  return list;
}

/**
 * Einträge ab einem Datum. Solange nur Aktuelles gefragt ist (Startseite, heutiger Tag), müssen die
 * Archive nicht entpackt werden. Maßgeblich ist das jüngste archivierte Datum, nicht die Uhr: Ging sie
 * beim Umzug falsch, liegen auch neuere Einträge im Archiv.
 */
function loadSince(coll, fromIso) {
  if (cache.has(coll) || !ARCHIVE_COLLS.has(coll)) return load(coll);
  return isISO(fromIso) && fromIso > archivedUntil(coll) ? diskState(coll).hot : load(coll);
}

/** → true, wenn dauerhaft gespeichert. */
function persist(coll) {
  if (!ARCHIVE_COLLS.has(coll)) return writeRaw(PREFIX + coll, JSON.stringify(cache.get(coll) || []), coll);
  const error = saveWithArchives(coll);
  if (error) reportWriteError(error, coll);
  return !error;
}

// ---------- Jahres-Archive ----------

/**
 * coll → was gerade wirklich im localStorage liegt:
 *   hot     Einträge im aktuellen Key
 *   years   Jahr → Einträge im Archiv           (null, solange die Archive nicht gelesen wurden)
 *   home    id → Jahr, in dem der gültige Eintrag liegt
 *   frozen  defekte Archivjahre – werden nie wieder angefasst
 *   maxDate jüngstes archiviertes Datum
 *   until   dasselbe, ohne die Archive zu entpacken (null = noch nicht ermittelt)
 * Einträge im Cache werden nie verändert, sondern ersetzt. Deshalb genügt der Vergleich der
 * Objekt-Referenzen, um zu wissen, welche Teile neu geschrieben werden müssen.
 */
const disk = new Map();

const archiveKey = (coll, year) => `${PREFIX}${coll}@${year}`;
const updatedOf = (o) => Number(o.updatedAt) || 0;
/** Zeitstempel für eine Änderung: immer neuer als der alte Stand, auch wenn die Uhr zurückgestellt wurde. */
const laterThan = (o) => Math.max(Date.now(), updatedOf(o) + 1);

function newDiskState(hot = []) {
  return { hot, years: null, home: new Map(), frozen: new Set(), maxDate: '', until: null };
}

function diskState(coll) {
  if (!disk.has(coll)) disk.set(coll, newDiskState(readCurrent(coll)));
  return disk.get(coll);
}

function forget(coll) {
  cache.delete(coll);
  disk.delete(coll);
}

/** Archivjahr eines Eintrags oder '' (zu neu, ohne Datum, laufendes Workout). */
function archiveYear(coll, o, limitIso) {
  if (!isISO(o.date) || o.date > limitIso) return '';
  if (coll === 'workouts' && !(Number(o.endedAt) > 0)) return '';
  return o.date.slice(0, 4);
}

function sameItems(a, b) {
  return a.length === b.length && a.every((o, i) => o === b[i]);
}

function pushTo(map, key, value) {
  if (map.has(key)) map.get(key).push(value);
  else map.set(key, [value]);
}

function archiveYearsOf(coll) {
  return allPrefixedKeys()
    .map((k) => ARCHIVE_KEY_RE.exec(k.slice(PREFIX.length)))
    .filter((m) => m && m[1] === coll)
    .map((m) => m[2])
    .sort();
}

// Aufbau eines Archivs: komprimierter Text + jüngstes Datum darin (JJJJ-MM-TT, unkomprimiert).
const packedDate = (raw) => (raw && isISO(raw.slice(-10)) ? raw.slice(-10) : '');
const unpackArchive = (raw) => decompress(packedDate(raw) ? raw.slice(0, -10) : raw);

/** Jüngstes Datum in den Archiven einer Collection ('' = keine Archive). */
function archivedUntil(coll) {
  const d = diskState(coll);
  if (d.until === null) {
    d.until = archiveYearsOf(coll)
      .map((year) => packedDate(readRaw(archiveKey(coll, year))) || '9999-99-99') // unbekannt → lieber alles laden
      .reduce((max, date) => (date > max ? date : max), '');
  }
  return d.until;
}

const ARCHIVE_LABELS = {
  journal: 'Journal', sleep: 'Schlaf', steps: 'Schritte',
  planSlots: 'Trainingsplan', events: 'Kalender', suppLog: 'Supplemente', transactions: 'Finanzen', workouts: 'Training', foodLog: 'Ernährung'
};
const damageReported = new Set();
const damageQueue = [];

/** Beschädigtes Archivjahr einmalig melden (gesammelt und erst, wenn die Oberfläche zuhört). */
function reportDamage(coll, year) {
  const label = `${ARCHIVE_LABELS[coll] || coll} ${year}`;
  if (damageReported.has(label)) return;
  damageReported.add(label);
  damageQueue.push(label);
  if (damageQueue.length > 1) return;
  setTimeout(() => {
    const what = damageQueue.splice(0).join(', ');
    sendError({
      type: 'archive',
      coll,
      error: null,
      message: `Ältere Einträge sind beschädigt und fehlen in der Anzeige (${what}). Wenn du ein Backup hast, importiere es mit „Zusammenführen“.`
    });
  }, 0);
}

/** → Einträge | null, wenn das Archiv defekt ist (Rohtext wird zusätzlich unter '.corrupt' gesichert). */
function readArchive(coll, year) {
  const key = archiveKey(coll, year);
  const raw = readRaw(key);
  try {
    const parsed = JSON.parse(unpackArchive(raw));
    if (!Array.isArray(parsed)) throw new Error('Kein Array');
    return sanitizeArray(parsed);
  } catch (e) {
    // Die Kopie ist nur eine zweite Sicherung: Das Original bleibt ohnehin unangetastet.
    // Sie merkt sich zugleich, dass der Nutzer schon Bescheid weiß.
    const copy = readRaw(key + CORRUPT_SUFFIX);
    if (raw === null || copy !== raw) reportDamage(coll, year);
    if (raw !== null && copy === null) tryWrite(key + CORRUPT_SUFFIX, raw);
    console.warn('Archiv beschädigt:', key);
    return null;
  }
}

/** Schreibt ein Jahr und prüft es (vorher Rundlauf, danach zurücklesen). → null | Fehler */
function writeArchive(coll, year, items) {
  const key = archiveKey(coll, year);
  let packed;
  try {
    const text = JSON.stringify(items);
    packed = compress(text);
    if (decompress(packed) !== text) throw new Error('Archiv-Prüfung fehlgeschlagen');
    packed += items.reduce((max, o) => (o.date > max ? o.date : max), '');
  } catch (e) {
    return e;
  }
  const before = readRaw(key);
  const error = tryWrite(key, packed);
  if (error) return error;
  if (readRaw(key) === packed) return null;
  if (before === null) removeRaw(key);
  else tryWrite(key, before);
  return new Error('Archiv konnte nicht zurückgelesen werden');
}

function setYear(d, year, items) {
  (d.years.get(year) || []).forEach((o) => { if (d.home.get(o.id) === year) d.home.delete(o.id); });
  if (items.length) d.years.set(year, items);
  else d.years.delete(year);
  items.forEach((o) => {
    d.home.set(o.id, year);
    if (o.date > d.maxDate) d.maxDate = o.date;
  });
}

function loadWithArchives(coll) {
  const d = diskState(coll);
  d.years = new Map();
  const years = archiveYearsOf(coll);
  if (!years.length) return d.hot.slice();

  // Doppelte (nach einem abgebrochenen Umzug): höheres updatedAt gewinnt, bei Gleichstand der aktuelle Key.
  const archived = new Map();
  years.forEach((year) => {
    const items = readArchive(coll, year);
    if (!items) { d.frozen.add(year); return; }
    d.years.set(year, items);
    items.forEach((o) => {
      if (o.date > d.maxDate) d.maxDate = o.date;
      const other = archived.get(o.id);
      if (other && updatedOf(other) > updatedOf(o)) return;
      archived.set(o.id, o);
      d.home.set(o.id, year);
    });
  });
  const current = d.hot.filter((o) => !(archived.has(o.id) && updatedOf(archived.get(o.id)) > updatedOf(o)));
  current.forEach((o) => { archived.delete(o.id); d.home.delete(o.id); });
  return Array.from(archived.values()).concat(current).sort(byCreated);
}

/**
 * Schreibt den aktuellen Teil und nur die geänderten Archivjahre. Reihenfolge: erst der aktuelle Key
 * (nimmt Einträge auf, die ein Archiv verlassen), dann die Archive. → null | Fehler
 */
function saveWithArchives(coll) {
  const list = load(coll);
  const d = diskState(coll);
  const tight = isoDaysAgo(ARCHIVE_AFTER_DAYS_TIGHT);
  const limit = d.maxDate > tight ? d.maxDate : tight; // auch bei falsch gestellter Uhr bleibt Archiviertes, wo es ist
  const hot = [];
  const next = new Map();
  list.forEach((o) => {
    const year = d.home.get(o.id);
    if (year !== undefined && archiveYear(coll, o, limit) === year) pushTo(next, year, o);
    else hot.push(o);
  });

  if (!sameItems(d.hot, hot)) {
    const error = tryWrite(PREFIX + coll, JSON.stringify(hot));
    if (error) return error;
    d.hot = hot;
  }
  // Was im aktuellen Key steht, darf ihn nur noch über archiveOld verlassen (erst Archiv, dann kürzen).
  hot.forEach((o) => d.home.delete(o.id));
  for (const year of new Set([...d.years.keys(), ...next.keys()])) {
    const items = next.get(year) || [];
    if (sameItems(d.years.get(year) || [], items)) continue;
    const error = items.length ? writeArchive(coll, year, items) : null;
    if (error) {
      // Archiv nicht schreibbar → Jahr zurück in den aktuellen Key, damit die Änderung trotzdem sicher ist.
      const merged = d.hot.concat(items).sort(byCreated);
      if (tryWrite(PREFIX + coll, JSON.stringify(merged))) return error;
      d.hot = merged;
      items.forEach((o) => d.home.delete(o.id));
    }
    if (error || !items.length) removeRaw(archiveKey(coll, year));
    setYear(d, year, error ? [] : items);
  }
  return null;
}

/**
 * Umzug alter Einträge aus dem aktuellen Key ins Archiv. Der aktuelle Key wird erst gekürzt, wenn das
 * Archiv geschrieben und geprüft ist; ein Abbruch dazwischen hinterlässt höchstens Doppelte.
 */
function archiveOld(coll, limitIso, minChars) {
  const d = diskState(coll);
  const old = d.hot.filter((o) => archiveYear(coll, o, limitIso));
  if (!old.length || (minChars && JSON.stringify(old).length < minChars)) return;
  load(coll); // Archive müssen bekannt sein

  const groups = new Map();
  old.forEach((o) => {
    const year = o.date.slice(0, 4);
    if (!d.frozen.has(year)) pushTo(groups, year, o);
  });
  groups.forEach((group, year) => {
    // Liegt im Archiv schon ein neuerer Stand (home), ist der im aktuellen Key überholt.
    const items = group.filter((o) => !d.home.has(o.id));
    // Überholte Doppelte (home zeigt woandershin) fallen hier weg, sonst gälten sie danach wieder als aktuell.
    const merged = (d.years.get(year) || []).filter((o) => d.home.get(o.id) === year).concat(items).sort(byCreated);
    if (items.length) {
      if (writeArchive(coll, year, merged)) return;
      setYear(d, year, merged);
    }
    const gone = new Set(group);
    const rest = d.hot.filter((o) => !gone.has(o));
    if (tryWrite(PREFIX + coll, JSON.stringify(rest))) return;
    d.hot = rest;
  });
}

/** Gebündelter Umzug nach dem Start: eine Collection nach der anderen, damit nichts ruckelt. */
function scheduleArchiving(delay) {
  const queue = Array.from(ARCHIVE_COLLS);
  const step = () => {
    const coll = queue.shift();
    if (!coll) return;
    try {
      const days = storageBytes() > LIMIT_BYTES * TIGHT_SHARE ? ARCHIVE_AFTER_DAYS_TIGHT : ARCHIVE_AFTER_DAYS;
      archiveOld(coll, isoDaysAgo(days), ARCHIVE_MIN_CHARS);
    } catch (e) {
      console.warn('Archivieren übersprungen:', coll, e);
    }
    setTimeout(step, 50);
  };
  setTimeout(step, delay);
}

/** Import: Liste übernehmen, neue alte Einträge gehen direkt ins Archiv (große Backups passen sonst nicht). */
function saveImported(coll, list) {
  if (ARCHIVE_COLLS.has(coll)) {
    const known = new Set(load(coll).map((o) => o.id));
    const d = diskState(coll);
    const limit = isoDaysAgo(ARCHIVE_AFTER_DAYS_TIGHT);
    list.forEach((o) => {
      const year = known.has(o.id) ? '' : archiveYear(coll, o, limit);
      if (year && !d.frozen.has(year)) d.home.set(o.id, year);
    });
  }
  cache.set(coll, list);
  return persist(coll);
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

/** Belegung in Bytes (UTF-16). */
function storageBytes() {
  return allPrefixedKeys().reduce((sum, k) => sum + (k.length + (readRaw(k) || '').length) * 2, 0);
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
  if (version > BACKUP_VERSION) throw new Error('Das Backup stammt aus einer neueren App-Version. Aktualisiere zuerst die App.');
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
  // Fotos (optional, base64-Data-URLs) – werden nicht hier, sondern über media.js importiert.
  const images = isPlainObject(data.images) ? data.images : null;
  return {
    app: 'lifeapp',
    version: Math.floor(version),
    exportedAt: data.exportedAt ?? null,
    data: out,
    settings,
    images,
    stats: { collections: Object.keys(out).length, items, images: images ? Object.keys(images).length : 0 }
  };
}

/** Keys defekter Archive in einem Schnappschuss (Key → Rohtext). */
function damagedArchives(snapshot) {
  return Array.from(snapshot.keys()).filter((k) => ARCHIVE_KEY_RE.test(k.slice(PREFIX.length)) && unpackArchive(snapshot.get(k)) === null);
}

// ---------- Settings-Patch (intern) ----------

function applySettingsPatch(patch) {
  loadSettings();
  settingsCache = { ...settingsCache, ...clone(patch) };
  const ok = persistSettings();
  notify('settings');
  return ok;
}

function storedSettingsRaw() {
  const raw = readRaw(SETTINGS_KEY);
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return isPlainObject(parsed) ? parsed : {};
  } catch (e) {
    return {};
  }
}

function emitWindowEvent(name, detail) {
  try {
    if (typeof globalThis.dispatchEvent === 'function' && typeof globalThis.CustomEvent === 'function') {
      globalThis.dispatchEvent(new CustomEvent(name, { detail }));
    }
  } catch (e) { /* Umgebung ohne Events */ }
}

// ---------- Datums-Helfer (lokal, ohne date.js-Abhängigkeit) ----------

const ISO_RE = /^\d{4}-\d{2}-\d{2}$/;
const pad2 = (n) => String(n).padStart(2, '0');

function isISO(v) {
  return typeof v === 'string' && ISO_RE.test(v);
}

function localISO(ms) {
  const d = new Date(Number(ms));
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function isoDaysAgo(days) {
  return localISO(Date.now() - days * 86400000);
}

function localHHMM(ms) {
  const d = new Date(Number(ms));
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

// ---------- Körpergewicht → Settings (+ automatische Ziele) ----------

const BW_MIN = 30;
const BW_MAX = 300;

function latestBodyweightEntry() {
  const list = load('bodyweight').filter((b) => isISO(b.date) && Number(b.kg) > 0);
  if (!list.length) return null;
  return list.reduce((best, b) => {
    if (b.date > best.date) return b;
    if (b.date === best.date && (Number(b.createdAt) || 0) >= (Number(best.createdAt) || 0)) return b;
    return best;
  });
}

/** Neuester Gewichtseintrag → settings.bodyweight; bei autoGoals Ziele neu berechnen (Event 'store:goals'). */
function syncBodyweight() {
  const latest = latestBodyweightEntry();
  if (!latest) return;
  const kg = Math.round(Number(latest.kg) * 10) / 10;
  if (!(kg >= BW_MIN && kg <= BW_MAX)) return;
  const s = loadSettings();
  if (Math.abs((Number(s.bodyweight) || 0) - kg) < 0.05) return;
  const patch = { bodyweight: kg };
  let goals = null;
  if (s.autoGoals) {
    goals = computeGoals({ ...s, bodyweight: kg });
    Object.assign(patch, { kcalGoal: goals.kcal, proteinGoal: goals.protein, carbsGoal: goals.carbs, fatGoal: goals.fat });
  }
  applySettingsPatch(patch);
  if (goals) {
    emitWindowEvent('store:goals', {
      kg,
      reason: 'bodyweight',
      goals: { kcal: goals.kcal, protein: goals.protein, carbs: goals.carbs, fat: goals.fat }
    });
  }
}

function afterChange(coll) {
  if (coll !== 'bodyweight') return;
  try { syncBodyweight(); } catch (e) { setTimeout(() => { throw e; }, 0); }
}

// ---------- Migration v1 → v2 ----------

const WEEKDAY_PRESETS = {
  1: [3], 2: [1, 4], 3: [1, 3, 5], 4: [1, 2, 4, 5], 5: [1, 2, 3, 4, 5], 6: [1, 2, 3, 4, 5, 6], 7: [1, 2, 3, 4, 5, 6, 7]
};
const MAX_WORKOUT_MS = 12 * 60 * 60 * 1000;

function settingsPatchV2(raw) {
  const patch = {};
  if (!('diet' in raw)) patch.diet = 'vegetarian';
  if (typeof raw.autoGoals !== 'boolean') patch.autoGoals = true;
  if (!(Number(raw.activity) >= 1)) patch.activity = 1.55;
  if (!Array.isArray(raw.trainingWeekdays)) {
    const n = Math.min(7, Math.max(1, Math.round(Number(raw.trainingGoal)) || 3));
    patch.trainingWeekdays = WEEKDAY_PRESETS[n].slice();
  }
  if (!('activePlanId' in raw)) patch.activePlanId = null;
  return patch;
}

/** Gleicher Titel wie training.js beim Workout-Ende: „Push – Training“. */
function workoutEventTitle(w) {
  const name = String((w && w.name) || '').replace(/\s+/g, ' ').trim() || 'Training';
  return /training|workout/i.test(name) ? name : `${name} – Training`;
}

function workoutEvent(w) {
  const startMs = Number(w.startedAt) || 0;
  const endMs = Number(w.endedAt) || 0;
  const date = isISO(w.date) ? w.date : localISO(startMs || endMs);
  // Wie training.js: Uhrzeit nur, wenn der Start auf dem Workout-Datum liegt.
  const start = startMs && localISO(startMs) === date ? localHHMM(startMs) : '';
  let end = '';
  if (start && endMs > startMs && endMs - startMs <= MAX_WORKOUT_MS && localISO(endMs) === date) {
    end = localHHMM(endMs);
    if (end <= start) end = '';
  }
  const ts = nextTimestamp();
  return {
    id: 'ev-w-' + w.id,
    title: workoutEventTitle(w),
    cat: 'sport',
    date,
    endDate: '',
    start,
    end,
    allDay: !start,
    repeat: 'none',
    until: '',
    location: '',
    note: '',
    source: 'workout',
    workoutId: w.id,
    createdAt: ts,
    updatedAt: ts
  };
}

/** Legt für abgeschlossene Workouts ohne Kalender-Eintrag einen an. → Anzahl | -1 bei Speicherfehler */
function addMissingWorkoutEvents() {
  const events = load('events');
  const linked = new Set(events.filter((e) => e.source === 'workout' && e.workoutId).map((e) => e.workoutId));
  const ids = new Set(events.map((e) => e.id));
  const missing = load('workouts').filter((w) => Number(w.endedAt) > 0 && (Number(w.startedAt) > 0 || isISO(w.date)) && !linked.has(w.id));
  if (!missing.length) return 0;
  const added = missing.map((w) => {
    const ev = workoutEvent(w);
    if (ids.has(ev.id)) ev.id = store.uid();
    ids.add(ev.id);
    return ev;
  });
  added.forEach((ev) => events.push(ev));
  if (!persist('events')) {
    const drop = new Set(added.map((e) => e.id));
    cache.set('events', events.filter((e) => !drop.has(e.id)));
    return -1;
  }
  notify('events');
  return added.length;
}

// Zucker/Ballaststoffe/Salz für alte DB-Einträge nachtragen (foods.js wird dynamisch geladen).
const NUTRIENT_KEYS = ['sugar', 'fiber', 'salt'];
let backfillRunning = null;

function needsNutrients(e) {
  return Boolean(e) && e.source === 'db' && typeof e.ref === 'string' && e.ref !== '' && !Array.isArray(e.items) &&
    NUTRIENT_KEYS.some((k) => e[k] === undefined || e[k] === null);
}

function roundTo(n, digits) {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
}

function backfillNutrients() {
  if (backfillRunning) return backfillRunning;
  if (!load('foodLog').some(needsNutrients)) {
    if (!loadSettings().nutrientBackfill) applySettingsPatch({ nutrientBackfill: SCHEMA_VERSION });
    return Promise.resolve(0);
  }
  backfillRunning = import('../data/foods.js')
    .then((mod) => {
      const findFood = mod && mod.findFood;
      const foods = mod && Array.isArray(mod.FOODS) ? mod.FOODS : [];
      if (typeof findFood !== 'function') return 0;
      const hasData = foods.some((f) => f && f.per100 && Number.isFinite(Number(f.per100.sugar)) && f.per100.sugar !== null);
      if (!hasData) return 0; // alte foods.js ohne neue Nährwerte → beim nächsten Start erneut versuchen
      const list = load('foodLog');
      const originals = new Map();
      list.forEach((e, i) => {
        if (!needsNutrients(e)) return;
        const food = findFood(e.ref);
        const p = food && food.per100;
        if (!p) return;
        const extra = {};
        NUTRIENT_KEYS.forEach((k) => {
          const v = Number(p[k]);
          if (p[k] !== null && p[k] !== undefined && p[k] !== '' && Number.isFinite(v) && v >= 0) extra[k] = v;
        });
        if (!Object.keys(extra).length) return;
        const grams = Number(e.grams);
        const per100 = isPlainObject(e.per100)
          ? { ...e.per100 }
          : { kcal: Number(p.kcal) || 0, protein: Number(p.protein) || 0, carbs: Number(p.carbs) || 0, fat: Number(p.fat) || 0 };
        const next = { ...e, per100 };
        Object.keys(extra).forEach((k) => {
          if (per100[k] === undefined || per100[k] === null) per100[k] = extra[k];
          if (next[k] === undefined || next[k] === null) {
            const val = Number.isFinite(grams) && grams > 0 ? (extra[k] * grams) / 100 : 0;
            next[k] = roundTo(val, k === 'salt' ? 2 : 1);
          }
        });
        originals.set(i, e);
        list[i] = next; // updatedAt bleibt: abgeleitete Werte, keine Nutzeränderung
      });
      if (originals.size) {
        if (!persist('foodLog')) {
          originals.forEach((e, i) => { list[i] = e; });
          return 0;
        }
        notify('foodLog');
      }
      applySettingsPatch({ nutrientBackfill: SCHEMA_VERSION });
      return originals.size;
    })
    .catch((e) => {
      console.warn('Nährwerte konnten nicht nachgetragen werden:', e);
      return 0;
    })
    .finally(() => { backfillRunning = null; });
  return backfillRunning;
}

/**
 * V3.5: Beim Ziel „Aufbauen“ gibt es weniger Kohlenhydrate und mehr Fett (goals.js, splitMacros).
 * Einmalig, und nur wenn die gespeicherten Werte noch die der alten Automatik sind. Kalorien und Protein bleiben.
 */
function updateMacroSplit() {
  const s = loadSettings();
  if (s.macroSplit) return;
  const patch = { macroSplit: 1 };
  const [kcal, protein, kg] = [s.kcalGoal, s.proteinGoal, s.bodyweight].map((v) => Number(v) || 0);
  const oldFat = Math.max(Math.round(0.9 * kg), Math.round((kcal * 0.25) / 9));
  const oldCarbs = Math.round((kcal - protein * 4 - oldFat * 9) / 4);
  if (s.goal === 'bulk' && s.autoGoals !== false && Number(s.fatGoal) === oldFat && Number(s.carbsGoal) === oldCarbs) {
    const { fat, carbs } = splitMacros({ kcal, protein, kg, goal: s.goal });
    Object.assign(patch, { fatGoal: fat, carbsGoal: carbs });
  }
  applySettingsPatch(patch);
}

/**
 * Einmalige Migration auf Schema 2 (idempotent). Nach einem Import erneut mit force:true,
 * damit importierte V1-Daten (Workouts ohne Termin, alte Settings) ebenfalls ergänzt werden.
 */
function runMigrations({ force = false } = {}) {
  const raw = storedSettingsRaw();
  const schema = Number(raw.schema) || 0;
  let events = 0;
  if (schema < SCHEMA_VERSION || force) {
    events = addMissingWorkoutEvents();
    if (events >= 0) {
      applySettingsPatch({ ...settingsPatchV2(raw), schema: SCHEMA_VERSION });
    }
  }
  updateMacroSplit();
  const backfillDue = force || !loadSettings().nutrientBackfill;
  return { events: Math.max(0, events), backfillDue };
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
    afterChange(coll);
    return clone(item);
  },

  /** Viele Einträge auf einmal (ein Schreibvorgang, ein Event) – z. B. CSV-Import. → neue Objekte */
  addMany(coll, objs = []) {
    assertColl(coll);
    const list = load(coll);
    const ids = new Set(list.map((o) => o.id));
    const added = [];
    (Array.isArray(objs) ? objs : []).forEach((obj) => {
      if (!isPlainObject(obj)) return;
      const ts = nextTimestamp();
      let id = typeof obj.id === 'string' && obj.id && !ids.has(obj.id) ? obj.id : store.uid();
      while (ids.has(id)) id = store.uid();
      ids.add(id);
      const item = { ...clone(obj), id, createdAt: ts, updatedAt: ts };
      list.push(item);
      added.push(item);
    });
    if (!added.length) return [];
    if (!persist(coll)) {
      const drop = new Set(added.map((o) => o.id));
      cache.set(coll, list.filter((o) => !drop.has(o.id)));
      return [];
    }
    notify(coll);
    afterChange(coll);
    return added.map(clone);
  },

  update(coll, id, patch = {}) {
    assertColl(coll);
    const list = load(coll);
    const idx = list.findIndex((o) => o.id === id);
    if (idx === -1) return null;
    const { id: _ignoredId, createdAt: _ignoredCreated, ...rest } = isPlainObject(patch) ? patch : {};
    const next = { ...list[idx], ...clone(rest), id: list[idx].id, createdAt: list[idx].createdAt, updatedAt: laterThan(list[idx]) };
    list[idx] = next;
    persist(coll);
    notify(coll);
    afterChange(coll);
    return clone(next);
  },

  /** Mehrere Patches [{ id, ...felder }] auf einmal. → aktualisierte Objekte */
  updateMany(coll, patches = []) {
    assertColl(coll);
    const list = load(coll);
    const index = new Map(list.map((o, i) => [o.id, i]));
    const out = [];
    (Array.isArray(patches) ? patches : []).forEach((p) => {
      if (!isPlainObject(p) || !index.has(p.id)) return;
      const i = index.get(p.id);
      const { id: _ignoredId, createdAt: _ignoredCreated, ...rest } = p;
      list[i] = { ...list[i], ...clone(rest), id: list[i].id, createdAt: list[i].createdAt, updatedAt: laterThan(list[i]) };
      out.push(list[i]);
    });
    if (!out.length) return [];
    persist(coll);
    notify(coll);
    afterChange(coll);
    return out.map(clone);
  },

  remove(coll, id) {
    assertColl(coll);
    const list = load(coll);
    const idx = list.findIndex((o) => o.id === id);
    if (idx === -1) return null;
    const [removed] = list.splice(idx, 1);
    persist(coll);
    notify(coll);
    afterChange(coll);
    return clone(removed);
  },

  /** Mehrere ids entfernen. → entfernte Objekte (für Undo per restoreMany) */
  removeMany(coll, ids = []) {
    assertColl(coll);
    const wanted = new Set(Array.isArray(ids) ? ids : []);
    if (!wanted.size) return [];
    const list = load(coll);
    const removed = list.filter((o) => wanted.has(o.id));
    if (!removed.length) return [];
    cache.set(coll, list.filter((o) => !wanted.has(o.id)));
    persist(coll);
    notify(coll);
    afterChange(coll);
    return removed.map(clone);
  },

  /** Gegenstück zu removeMany (Undo). */
  restoreMany(coll, objs = []) {
    assertColl(coll);
    const list = load(coll);
    let n = 0;
    (Array.isArray(objs) ? objs : []).forEach((obj) => {
      if (!isPlainObject(obj) || typeof obj.id !== 'string' || !obj.id) return;
      const item = clone(obj);
      if (!Number(item.createdAt)) item.createdAt = nextTimestamp();
      if (!Number(item.updatedAt)) item.updatedAt = item.createdAt;
      const idx = list.findIndex((o) => o.id === item.id);
      if (idx !== -1) list.splice(idx, 1);
      insertSorted(list, item);
      n++;
    });
    if (!n) return 0;
    persist(coll);
    notify(coll);
    afterChange(coll);
    return n;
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
    afterChange(coll);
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
    return loadSince(coll, iso).filter((o) => o.date === iso).map(clone);
  },

  between(coll, fromIso, toIso) {
    assertColl(coll);
    return loadSince(coll, fromIso)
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
      version: BACKUP_VERSION,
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
    const prevCache = new Map(cache);
    const prevSettings = settingsCache;

    if (mode === 'merge') ARCHIVE_COLLS.forEach((coll) => archiveOld(coll, isoDaysAgo(ARCHIVE_AFTER_DAYS_TIGHT), 0)); // Platz schaffen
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
      cache.clear();
      disk.clear();
      allPrefixedKeys().forEach((k) => {
        if (!k.endsWith(CORRUPT_SUFFIX)) removeRaw(k);
      });
      // Defekte Archive bleiben als '.corrupt' erhalten – auch wenn vorher kein Platz für die Kopie war.
      damagedArchives(previous).forEach((k) => {
        if (!previous.has(k + CORRUPT_SUFFIX) && tryWrite(k + CORRUPT_SUFFIX, previous.get(k))) ok = false;
      });
    }
    for (const coll of Object.keys(nextColls)) {
      if (!ok) break;
      ok = saveImported(coll, nextColls[coll]);
    }
    let nextSettings = loadSettings();
    if (ok && mode === 'replace') {
      // V1-Backup: neue Settings-Keys aus den Backup-Werten ableiten (z. B. Trainingstage aus trainingGoal),
      // nicht aus den Defaults – sonst sieht die Migration danach schon fertige V2-Keys.
      const bs = backup.settings || {};
      const v2patch = Number(bs.schema) >= SCHEMA_VERSION ? {} : settingsPatchV2(bs);
      nextSettings = { ...DEFAULT_SETTINGS, ...bs, ...v2patch };
      ok = writeRaw(SETTINGS_KEY, JSON.stringify(nextSettings), 'settings');
    }

    if (!ok) {
      // Aktuelle Keys vor den Archiven zurückschreiben und Platz nur freigeben, wenn es sonst nicht passt:
      // Wird die App mittendrin beendet, darf nichts fehlen.
      const isArchive = (k) => Number(ARCHIVE_KEY_RE.test(k.slice(PREFIX.length)));
      const order = Array.from(previous.keys()).filter((k) => previous.get(k) !== null).sort((a, b) => isArchive(a) - isArchive(b));
      const writeBack = () => order.every((k) => readRaw(k) === previous.get(k) || !tryWrite(k, previous.get(k)));
      let restored = writeBack();
      allPrefixedKeys().forEach((k) => { if (!previous.has(k)) removeRaw(k); });
      if (!restored) restored = writeBack();
      if (!restored) {
        allPrefixedKeys().forEach((k) => { if (readRaw(k) !== previous.get(k)) removeRaw(k); });
        writeBack();
      }
      cache.clear();
      disk.clear();
      prevCache.forEach((list, coll) => { load(coll); cache.set(coll, list); });
      settingsCache = prevSettings;
      throw new Error('Nicht genug Speicherplatz für dieses Backup.');
    }

    const touched = new Set([...prevCache.keys(), ...cache.keys()]);
    if (mode === 'replace') {
      COLLECTIONS.forEach((c) => touched.add(c));
    }
    settingsCache = nextSettings;

    touched.forEach((coll) => notify(coll));
    notify('settings');

    // Importierte V1-Daten auf Schema 2 heben (Workout-Termine, neue Settings, Nährwerte).
    try {
      const mig = runMigrations({ force: true });
      if (mig.backfillDue) backfillNutrients();
    } catch (e) {
      console.warn('Migration nach Import fehlgeschlagen:', e);
    }
    return { collections: backup.stats.collections, items: backup.stats.items, added, updated, images: backup.images || null };
  },

  /** Löscht alle App-Daten inkl. Settings. */
  clearAll() {
    const names = storedCollections();
    allPrefixedKeys().forEach((k) => removeRaw(k));
    cache.clear();
    disk.clear();
    settingsCache = null;
    names.forEach((coll) => notify(coll));
    notify('settings');
  },

  /** Migration v1→v2 erneut prüfen (idempotent). → Promise<{ events, nutrients }> */
  migrate({ force = false } = {}) {
    const res = runMigrations({ force });
    const p = res.backfillDue ? backfillNutrients() : Promise.resolve(0);
    return p.then((nutrients) => ({ events: res.events, nutrients }));
  },

  /** Zucker/Ballaststoffe/Salz für alte Ernährungs-Einträge aus foods.js nachtragen. → Promise<Anzahl> */
  backfillNutrients() {
    return backfillNutrients();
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

  /** Ungefähre Speicherbelegung: Bytes (UTF-16), Anzahl Einträge, angenommenes Limit und Prozent davon. */
  usage() {
    const bytes = storageBytes();
    const items = storedCollections().reduce((sum, coll) => sum + load(coll).length, 0);
    return { bytes, items, limitBytes: LIMIT_BYTES, percent: Math.min(100, Math.round((bytes / LIMIT_BYTES) * 100)) };
  },

  /** Cache verwerfen (z. B. nach Änderung in einem anderen Tab) und alle benachrichtigen. */
  reload() {
    const names = new Set([...cache.keys(), ...storedCollections()]);
    cache.clear();
    disk.clear();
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
        return;
      }
      const archive = ARCHIVE_KEY_RE.exec(name);
      const coll = archive ? archive[1] : name;
      if (COLL_RE.test(coll)) {
        forget(coll);
        notify(coll);
      }
    });
  }
} catch (e) { /* ignorieren */ }

// Migration auf Schema 2 beim Laden – läuft vor dem ersten Rendern; Nährwert-Nachtrag verzögert.
try {
  const mig = runMigrations();
  if (mig.backfillDue) setTimeout(() => { backfillNutrients(); }, 1200);
} catch (e) {
  console.error('Migration fehlgeschlagen:', e);
}

// Erst nach dem Nährwert-Nachtrag und wenn die erste Ansicht längst steht.
if (backend.persistent) scheduleArchiving(5000);

// Safari bitten, die Daten nicht automatisch aufzuräumen (ohne Rückfrage, best effort).
try {
  const sm = globalThis.navigator && globalThis.navigator.storage;
  if (backend.persistent && sm && typeof sm.persist === 'function') sm.persist().catch(() => {});
} catch (e) { /* nicht unterstützt */ }

export default store;
