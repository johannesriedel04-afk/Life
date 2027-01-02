// Notizen: Listen-Übersicht mit globaler Suche und Bearbeiten-Modus (umbenennen, Symbol, löschen,
// sortieren), Checklisten (schnelles Hinzufügen mit Datumserkennung, Abhaken, Fälligkeit,
// Swipe-to-delete, Vorschläge, Verschieben zwischen Listen) und freie Notizen mit Vollbild-Editor.

import { store } from '../core/store.js';
import { esc, on, openSheet, confirmDialog, toast, actionSheet, formSheet, navigate, buildHash, debounce, haptic, fmt } from '../core/ui.js';
import { setupReorder } from '../core/reorder.js';
import { icon } from '../core/icons.js';
import {
  todayISO, isoFromTs, daysBetween, fmtDate, weekdayLong, weekdayShort, addDays, startOfWeek,
  isValidISO, weekdayIndexMon
} from '../core/date.js';

const LIST_ICONS = [
  'cart', 'check-square', 'list-checks', 'film', 'gift', 'note', 'star', 'heart', 'book', 'book-open',
  'graduation-cap', 'briefcase', 'calendar', 'home', 'dumbbell', 'food', 'shopping-bag', 'flag',
  'bookmark', 'music', 'car', 'plane', 'perfume', 'tag', 'list', 'sparkles', 'map-pin'
];
const ICON_LABELS = {
  cart: 'Einkaufswagen',
  check: 'Haken',
  'check-square': 'Abhak-Kästchen',
  'list-checks': 'Checkliste',
  film: 'Film',
  gift: 'Geschenk',
  note: 'Notiz',
  star: 'Stern',
  heart: 'Herz',
  book: 'Buch',
  'book-open': 'Offenes Buch',
  'graduation-cap': 'Uni',
  briefcase: 'Arbeit',
  calendar: 'Kalender',
  home: 'Zuhause',
  dumbbell: 'Training',
  food: 'Essen',
  'shopping-bag': 'Einkaufstasche',
  flag: 'Fahne',
  bookmark: 'Lesezeichen',
  music: 'Musik',
  car: 'Auto',
  plane: 'Flugzeug (Urlaub)',
  perfume: 'Parfüm',
  tag: 'Etikett',
  list: 'Liste',
  sparkles: 'Funkeln',
  'map-pin': 'Ort'
};

const SHOPPING_ID = 'l-shopping';
const MAX_TEXT = 300;
const MAX_NOTE = 2000;
const MAX_LIST_NAME = 60;
const HISTORY_MAX = 80;
const SUGGEST_MAX = 10;
const PREVIEW_MAX = 3;
const SEARCH_GROUP_MAX = 30;
const CHECK_ANIM_MS = 380;
const SWIPE_REVEAL = 88;
const SAVE_DELAY = 600;

// ---------- Text-Helfer ----------

const numOr0 = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);

function cleanText(s, max = MAX_TEXT) {
  return String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
}

function shorten(s, max = 40) {
  const t = cleanText(s, 2000);
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
}

function plural(n, one, many) {
  return `${n} ${n === 1 ? one : many}`;
}

function foldChar(ch) {
  if (ch === 'ß' || ch === 'ẞ') return 'ss';
  return ch.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

/** Faltet Text (klein, ohne Akzente) und merkt sich, aus welchem Originalzeichen jedes Zeichen stammt. */
function foldMap(str) {
  let text = '';
  const starts = [];
  const ends = [];
  let i = 0;
  while (i < str.length) {
    const ch = String.fromCodePoint(str.codePointAt(i));
    const f = foldChar(ch);
    for (let k = 0; k < f.length; k++) {
      starts.push(i);
      ends.push(i + ch.length);
    }
    text += f;
    i += ch.length;
  }
  return { text, starts, ends };
}

function fold(s) {
  return foldMap(String(s ?? '')).text;
}

function normKey(s) {
  return fold(cleanText(s, 2000));
}

function searchTerms(q) {
  return fold(q).split(/\s+/).filter(Boolean);
}

function matchesAll(text, terms) {
  const f = fold(text);
  return terms.every((t) => f.includes(t));
}

/** Escaped Text mit <mark> um alle Treffer. */
function highlight(str, terms) {
  const text = String(str ?? '');
  if (!terms || !terms.length) return esc(text);
  const { text: f, starts, ends } = foldMap(text);
  const ranges = [];
  terms.forEach((t) => {
    let idx = f.indexOf(t);
    while (idx !== -1) {
      ranges.push([starts[idx], ends[idx + t.length - 1]]);
      idx = f.indexOf(t, idx + t.length);
    }
  });
  if (!ranges.length) return esc(text);
  ranges.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const merged = [];
  ranges.forEach((r) => {
    const last = merged[merged.length - 1];
    if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1]);
    else merged.push([r[0], r[1]]);
  });
  let out = '';
  let pos = 0;
  merged.forEach(([s, e]) => {
    out += `${esc(text.slice(pos, s))}<mark>${esc(text.slice(s, e))}</mark>`;
    pos = e;
  });
  return out + esc(text.slice(pos));
}

/** Kurzer Ausschnitt rund um den ersten Treffer. */
function excerpt(str, terms, len = 120) {
  const chars = Array.from(String(str ?? '').replace(/\s+/g, ' ').trim());
  if (chars.length <= len) return chars.join('');
  const text = chars.join('');
  let first = -1;
  if (terms && terms.length) {
    const { text: f, starts } = foldMap(text);
    terms.forEach((t) => {
      const i = f.indexOf(t);
      if (i !== -1 && (first === -1 || starts[i] < first)) first = starts[i];
    });
  }
  // Codeunit-Index → Zeichenindex
  const firstChar = first === -1 ? -1 : Array.from(text.slice(0, first)).length;
  if (firstChar <= len * 0.6) return `${chars.slice(0, len).join('').trimEnd()}…`;
  const start = Math.max(0, firstChar - Math.round(len * 0.3));
  const slice = chars.slice(start, start + len).join('').trim();
  return `…${slice}${start + len < chars.length ? '…' : ''}`;
}

function splitNote(text) {
  const lines = String(text ?? '').split('\n');
  const idx = lines.findIndex((l) => l.trim());
  if (idx === -1) return { title: '', body: '' };
  return {
    title: lines[idx].trim(),
    body: lines.slice(idx + 1).join('\n').trim().replace(/\n{3,}/g, '\n\n')
  };
}

function noteTitle(text) {
  return splitNote(text).title || 'Neue Notiz';
}

function findUrl(text) {
  const m = /\bhttps?:\/\/[^\s<>"']+/i.exec(String(text ?? ''));
  if (!m) return null;
  const raw = m[0].replace(/[.,;:!?)\]]+$/, '');
  try {
    const u = new URL(raw);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : null;
  } catch (e) {
    return null;
  }
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

/** Zeitstempel → 'Heute, 14:32' / 'Gestern' / 'Montag' / '3. Dez.' / '03.12.2025' */
function relTime(ts) {
  const t = Number(ts);
  if (!t) return '';
  const d = new Date(t);
  const iso = isoFromTs(t);
  const today = todayISO();
  const diff = daysBetween(iso, today);
  if (diff <= 0) return `Heute, ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  if (diff === 1) return 'Gestern';
  if (diff < 7) return weekdayLong(iso);
  if (iso.slice(0, 4) === today.slice(0, 4)) return fmtDate(iso, 'medium');
  return fmtDate(iso, 'numeric');
}

// ---------- Fälligkeit ----------

/** Gültiges Fälligkeitsdatum oder '' (alte Einträge ohne Feld, kaputte Werte). */
function dueOf(n) {
  const d = n && typeof n.due === 'string' ? n.due.trim() : '';
  return isValidISO(d) ? d : '';
}

/** 'Fr, 20.12.' bzw. mit Jahr, wenn nicht im aktuellen Jahr. */
function dueDateText(due, today = todayISO()) {
  const base = `${weekdayShort(due)}, ${fmtDate(due, 'short')}`;
  return due.slice(0, 4) === today.slice(0, 4) ? base : `${base}${due.slice(0, 4)}`;
}

/** → { level:'over'|'today'|'soon'|'later', text, label } | null */
function dueInfo(due, today = todayISO()) {
  if (!isValidISO(due)) return null;
  const diff = daysBetween(today, due);
  if (diff < 0) {
    const text = diff === -1 ? 'Überfällig seit gestern' : `Überfällig seit ${-diff} Tagen`;
    return { level: 'over', text, label: `${text} (${dueDateText(due, today)})` };
  }
  if (diff === 0) return { level: 'today', text: 'Heute', label: 'Heute fällig' };
  if (diff === 1) return { level: 'soon', text: 'Morgen', label: 'Morgen fällig' };
  const text = dueDateText(due, today);
  return { level: 'later', text, label: `Fällig am ${fmtDate(due, 'long')}` };
}

/** Kurzer Text für Hinweise: 'Heute', 'Morgen', 'Fr, 20.12.' */
function dueShort(due, today = todayISO()) {
  const diff = daysBetween(today, due);
  if (diff === 0) return 'Heute';
  if (diff === 1) return 'Morgen';
  if (diff === 2) return `Übermorgen (${dueDateText(due, today)})`;
  return dueDateText(due, today);
}

const nextWeekISO = (today = todayISO()) => addDays(startOfWeek(today, 1), 7);

const WEEKDAY_WORDS = {
  montag: 1, mo: 1, dienstag: 2, di: 2, mittwoch: 3, mi: 3, donnerstag: 4, do: 4,
  freitag: 5, fr: 5, samstag: 6, sa: 6, sonnabend: 6, sonntag: 7, so: 7
};

function nextWeekday(target, today, strict) {
  const cur = weekdayIndexMon(today) + 1;
  let diff = (target - cur + 7) % 7;
  if (diff === 0 && strict) diff = 7;
  return addDays(today, diff);
}

const DUE_PATTERNS = [
  // 'heute', 'morgen', 'übermorgen' – optional mit 'bis', 'für', 'am', 'spätestens'
  {
    re: /(?:^|\s)(?:(?:bis|für|fuer|spätestens|spaetestens)\s+)?(heute|morgen|übermorgen|uebermorgen)$/iu,
    // 'am Morgen', 'guten Morgen', 'jeden Morgen' meinen die Tageszeit, kein Datum.
    reject: /(?:^|\s)(?:am|jeden|den|guten|diesen|vom|zum|frühen|früh|heute|gestern)$/iu,
    due: (m, today) => {
      const w = m[1].toLowerCase();
      if (w === 'heute') return today;
      if (w === 'morgen') return addDays(today, 1);
      return addDays(today, 2);
    }
  },
  // 'nächste Woche', 'bis nächste Woche' → Montag der nächsten Woche
  {
    re: /(?:^|\s)(?:(?:bis|für|fuer)\s+)?(?:(?:zur|zum)\s+)?(?:nächste|naechste|nächsten|naechsten|kommende|kommenden)\s+woche$/iu,
    due: (m, today) => nextWeekISO(today)
  },
  // 'bis zum Wochenende', 'am Wochenende' → Samstag (am Wochenende selbst: heute)
  {
    re: /(?:^|\s)(?:(?:bis|am|übers|uebers|für|fuer)\s+)?(?:zum\s+)?wochenende$/iu,
    due: (m, today) => {
      const wd = weekdayIndexMon(today) + 1;
      return wd >= 6 ? today : nextWeekday(6, today, false);
    }
  },
  // 'bis Freitag', 'am Fr', 'bis nächsten Montag'
  {
    re: /(?:^|\s)(?:bis|am|für|fuer|spätestens|spaetestens)\s+(?:(?:zum|kommenden|nächsten|naechsten)\s+)?(montag|dienstag|mittwoch|donnerstag|freitag|samstag|sonnabend|sonntag|mo|di|mi|do|fr|sa|so)\.?$/iu,
    due: (m, today) => {
      const strict = /nächsten|naechsten|kommenden/i.test(m[0]);
      return nextWeekday(WEEKDAY_WORDS[m[1].toLowerCase()], today, strict);
    }
  },
  // 'bis 20.12.', 'am 3.1.2027', 'bis zum 20.12'
  {
    re: /(?:^|\s)(?:bis|am|für|fuer|spätestens|spaetestens)\s+(?:zum\s+)?(\d{1,2})\.(\d{1,2})\.?(\d{2}|\d{4})?$/iu,
    due: (m, today) => {
      const day = Number(m[1]);
      const month = Number(m[2]);
      const pad = (n) => String(n).padStart(2, '0');
      let year = m[3] ? Number(m[3].length === 2 ? `20${m[3]}` : m[3]) : Number(today.slice(0, 4));
      let iso = `${year}-${pad(month)}-${pad(day)}`;
      if (!isValidISO(iso)) return '';
      if (!m[3] && iso < today) {
        year += 1;
        iso = `${year}-${pad(month)}-${pad(day)}`;
        if (!isValidISO(iso)) return '';
      }
      return iso;
    }
  }
];

/**
 * Erkennt eine Fälligkeit am Ende eines Schnell-Eintrags.
 * 'Hausarbeit abgeben bis Freitag' → { text:'Hausarbeit abgeben', due:'2026-12-18', phrase:'bis Freitag' }
 * Ohne Treffer (oder wenn danach kein Text übrig bliebe) → null.
 */
export function parseDueSuffix(raw, today = todayISO()) {
  const src = cleanText(raw);
  if (!src) return null;
  const trimmed = src.replace(/[\s.,;:!?–-]+$/u, '');
  for (const p of DUE_PATTERNS) {
    const m = p.re.exec(trimmed);
    if (!m) continue;
    const due = p.due(m, today);
    if (!due || !isValidISO(due)) continue;
    const text = trimmed.slice(0, m.index).replace(/[\s,;:–-]+$/u, '').trim();
    if (p.reject && p.reject.test(text)) continue;
    if (!text) return null;
    return { text, due, phrase: src.slice(m.index).trim() };
  }
  return null;
}

// ---------- Daten-Helfer ----------

function getLists() {
  return store.all('noteLists').sort((a, b) =>
    numOr0(a.order) - numOr0(b.order) || numOr0(a.createdAt) - numOr0(b.createdAt));
}

function itemsOf(listId) {
  return store.where('notes', (n) => n.list === listId);
}

function groupByList(notes) {
  const map = new Map();
  notes.forEach((n) => {
    if (!map.has(n.list)) map.set(n.list, []);
    map.get(n.list).push(n);
  });
  return map;
}

const openTs = (n) => numOr0(n.openedAt) || numOr0(n.createdAt);
const doneTs = (n) => numOr0(n.doneAt) || numOr0(n.updatedAt);

/** Offene Einträge: Angeheftete zuerst; mit byDue danach nach Fälligkeit (ohne Datum ans Ende). */
function sortOpen(items, byDue = false) {
  return items.slice().sort((a, b) => {
    const pin = Number(Boolean(b.pinned)) - Number(Boolean(a.pinned));
    if (pin) return pin;
    if (byDue) {
      const da = dueOf(a);
      const db = dueOf(b);
      if (da !== db) {
        if (!da) return 1;
        if (!db) return -1;
        return da < db ? -1 : 1;
      }
    }
    return openTs(a) - openTs(b);
  });
}

function sortDone(items) {
  return items.slice().sort((a, b) => doneTs(b) - doneTs(a));
}

function sortNotes(items) {
  return items.slice().sort((a, b) =>
    (Number(Boolean(b.pinned)) - Number(Boolean(a.pinned))) || (numOr0(b.updatedAt) - numOr0(a.updatedAt)));
}

/** Liste zum Abhaken? (nicht: freie Notizen, Kosten) */
const isChecklist = (list) => Boolean(list) && list.kind !== 'notes' && list.kind !== 'costs';

const EUR = new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' });
const costTotal = (items) => Math.round(items.reduce((s, n) => s + numOr0(n.amount), 0) * 100) / 100;

function isShopping(list) {
  return isChecklist(list) && (list.id === SHOPPING_ID || list.icon === 'cart');
}

function listFlavor(list) {
  if (!list) return 'default';
  if (list.id === SHOPPING_ID || list.icon === 'cart') return 'shopping';
  if (list.id === 'l-todos') return 'todos';
  if (list.id === 'l-movies' || list.icon === 'film') return 'movies';
  if (list.id === 'l-wishes' || list.icon === 'gift') return 'wishes';
  return 'default';
}

function listMeta(list, items) {
  if (list.kind === 'notes') return items.length ? plural(items.length, 'Notiz', 'Notizen') : 'Noch leer';
  if (list.kind === 'costs') return items.length ? `${EUR.format(costTotal(items))} · ${plural(items.length, 'Ausgabe', 'Ausgaben')}` : 'Noch leer';
  const openItems = items.filter((n) => !n.done);
  const open = openItems.length;
  const done = items.length - open;
  if (open) {
    const today = todayISO();
    const due = openItems.filter((n) => { const d = dueOf(n); return d && d <= today; }).length;
    return `${open} offen${due ? ` · ${due} fällig` : ''}${done ? ` · ${done} erledigt` : ''}`;
  }
  return done ? 'Alles erledigt' : 'Noch leer';
}

/**
 * Offene Einträge mit Fälligkeit im Zeitraum (inklusiv), sortiert nach Datum.
 * dueItems('0000-01-01', todayISO()) liefert auch alle überfälligen.
 * → [{ id, text, due, listId, listName, listIcon, pinned }]
 */
export function dueItems(fromIso, toIso) {
  const from = typeof fromIso === 'string' && fromIso ? fromIso : '0000-01-01';
  const to = typeof toIso === 'string' && toIso ? toIso : '9999-12-31';
  const lists = new Map(store.all('noteLists').map((l) => [l.id, l]));
  return store.where('notes', (n) => {
    if (n.done) return false;
    const d = dueOf(n);
    return Boolean(d) && d >= from && d <= to && lists.has(n.list) && isChecklist(lists.get(n.list));
  })
    .sort((a, b) => (dueOf(a) < dueOf(b) ? -1 : dueOf(a) > dueOf(b) ? 1 : numOr0(a.createdAt) - numOr0(b.createdAt)))
    .map((n) => {
      const list = lists.get(n.list);
      return {
        id: n.id,
        text: String(n.text ?? ''),
        due: dueOf(n),
        listId: n.list,
        listName: String(list.name ?? ''),
        listIcon: list.icon || 'list',
        pinned: Boolean(n.pinned)
      };
    });
}

function notePlaceholder(list) {
  switch (listFlavor(list)) {
    case 'shopping': return 'z. B. Menge oder Marke';
    case 'movies': return 'z. B. Netflix, Staffel 2';
    case 'wishes': return 'z. B. Preis, Größe oder Link';
    case 'todos': return 'z. B. bis Freitag erledigen';
    default: return 'Details, Link …';
  }
}

// ---------- Verlauf für Vorschläge (Einkaufen) ----------

function histKey(text) {
  return `k:${normKey(text)}`;
}

function recordHistory(listId, text) {
  const list = store.get('noteLists', listId);
  if (!isShopping(list)) return;
  const hist = list.history && typeof list.history === 'object' && !Array.isArray(list.history) ? { ...list.history } : {};
  const key = histKey(text);
  const prev = hist[key];
  hist[key] = { text: cleanText(text), n: numOr0(prev && prev.n) + 1, t: Date.now() };
  const keys = Object.keys(hist);
  if (keys.length > HISTORY_MAX) {
    keys
      .sort((a, b) => numOr0(hist[a].n) - numOr0(hist[b].n) || numOr0(hist[a].t) - numOr0(hist[b].t))
      .slice(0, keys.length - HISTORY_MAX)
      .forEach((k) => { delete hist[k]; });
  }
  store.update('noteLists', listId, { history: hist });
}

function hasHistory(list) {
  return Boolean(list && list.history && typeof list.history === 'object' && Object.keys(list.history).length);
}

/** Häufigste früher eingetragene Texte, die gerade nicht offen sind. */
function suggestionsFor(list, items) {
  const openKeys = new Set(items.filter((n) => !n.done).map((n) => normKey(n.text)));
  const cand = new Map();
  if (hasHistory(list)) {
    Object.values(list.history).forEach((h) => {
      if (!h || typeof h.text !== 'string' || !h.text.trim()) return;
      cand.set(normKey(h.text), { text: h.text, n: Math.max(1, numOr0(h.n)), t: numOr0(h.t) });
    });
  }
  items.filter((n) => n.done).forEach((n) => {
    const k = normKey(n.text);
    if (k && !cand.has(k)) cand.set(k, { text: cleanText(n.text), n: 1, t: doneTs(n) });
  });
  return Array.from(cand.entries())
    .filter(([k]) => k && !openKeys.has(k))
    .map(([, v]) => v)
    .sort((a, b) => b.n - a.n || b.t - a.t)
    .slice(0, SUGGEST_MAX);
}

// ---------- HTML-Bausteine ----------

function emptyHTML({ iconName, title, text = '', action = '' }) {
  return `<div class="empty nt-empty">
    <div class="empty-icon">${icon(iconName)}</div>
    <div class="empty-title">${esc(title)}</div>
    ${text ? `<div class="empty-text">${esc(text)}</div>` : ''}
    ${action}
  </div>`;
}

/** Tag des Abhakens: 'Heute' / 'Gestern' / '21.12.' / '21.12.2025'; ohne gespeicherten Zeitpunkt ''. */
function doneDateText(ts) {
  if (!numOr0(ts)) return '';
  const iso = isoFromTs(ts);
  const today = todayISO();
  const diff = daysBetween(iso, today);
  if (diff === 0 || diff === 1) return fmtDate(iso, 'relative');
  return fmtDate(iso, iso.slice(0, 4) === today.slice(0, 4) ? 'short' : 'numeric');
}

/** Checklisten-Eintrag. opts: { terms, pending (Ziel-Zustand während der Animation), arrive } */
function itemHTML(n, opts = {}) {
  const terms = opts.terms || null;
  const isPending = typeof opts.pending === 'boolean';
  const on = isPending ? opts.pending : Boolean(n.done);
  const url = n.note ? findUrl(n.note) : null;
  const noteText = n.note ? (terms ? excerpt(n.note, terms, 90) : n.note) : '';
  const cls = ['list-item', 'nt-item'];
  if (n.done) cls.push('done');
  if (isPending) cls.push(opts.pending ? 'nt-checking' : 'nt-unchecking');
  if (opts.arrive) cls.push('nt-arrive');
  const doneAt = n.done ? doneDateText(n.doneAt) : '';
  const due = dueOf(n);
  let dueHTML = '';
  let dueLabel = '';
  if (due) {
    if (n.done) {
      dueLabel = `war fällig am ${fmtDate(due, 'long')}`;
      dueHTML = `<span class="nt-due nt-due-done">${icon('calendar', { size: 12 })}${esc(dueDateText(due))}</span>`;
    } else {
      const info = dueInfo(due);
      dueLabel = info.label;
      dueHTML = `<span class="nt-due nt-due-${info.level}">${icon(info.level === 'over' ? 'alert' : 'calendar', { size: 12 })}${esc(info.text)}</span>`;
    }
  }
  return `<div class="${cls.join(' ')}" data-id="${esc(n.id)}">
    <button type="button" class="nt-del" data-act="delete-item" tabindex="-1" aria-hidden="true">${icon('trash', { size: 20 })}<span>Löschen</span></button>
    <div class="nt-row">
      <button type="button" class="check${on ? ' on' : ''}" role="checkbox" aria-checked="${on}" data-act="toggle" aria-label="${esc(shorten(n.text, 60))}: ${on ? 'wieder öffnen' : 'abhaken'}"></button>
      <button type="button" class="li-main nt-main" data-act="edit" aria-label="${esc(shorten(n.text, 60))} bearbeiten${dueLabel ? `, ${esc(dueLabel)}` : ''}">
        <span class="li-title wrap">${highlight(n.text, terms)}</span>
        ${noteText ? `<span class="li-sub wrap nt-note">${highlight(noteText, terms)}</span>` : ''}
        ${dueHTML}
      </button>
      <span class="li-end">
        ${doneAt ? `<span class="nt-done-at num" aria-label="Erledigt: ${esc(doneAt)}">${esc(doneAt)}</span>` : ''}
        ${n.pinned ? `<span class="nt-pin" role="img" aria-label="Angeheftet">${icon('pin', { size: 16 })}</span>` : ''}
        ${url ? `<a class="icon-btn plain sm nt-link" href="${esc(url)}" target="_blank" rel="noopener noreferrer" aria-label="Link öffnen">${icon('external-link')}</a>` : ''}
        <button type="button" class="icon-btn plain sm nt-del-fallback" data-act="delete-item" aria-label="Löschen">${icon('trash')}</button>
      </span>
    </div>
  </div>`;
}

function noteCardHTML(n) {
  const { title, body } = splitNote(n.text);
  return `<button type="button" class="card nt-ncard" data-act="open-note" data-id="${esc(n.id)}">
    <span class="nt-ncard-title">${n.pinned ? `<span class="nt-pin" role="img" aria-label="Angeheftet">${icon('pin', { size: 14 })}</span>` : ''}${esc(title || 'Neue Notiz')}</span>
    ${body ? `<span class="nt-ncard-body">${esc(body)}</span>` : ''}
    <span class="nt-ncard-date">${esc(relTime(n.updatedAt))}</span>
  </button>`;
}

function noteRowHTML(n, terms) {
  const { title, body } = splitNote(n.text);
  return `<button type="button" class="list-item tappable nt-noterow" data-act="open-note" data-id="${esc(n.id)}">
    <span class="li-icon">${icon('note')}</span>
    <span class="li-main">
      <span class="li-title">${highlight(title || 'Neue Notiz', terms)}</span>
      ${body ? `<span class="li-sub wrap nt-clamp2">${highlight(excerpt(body, terms, 110), terms)}</span>` : ''}
    </span>
    <span class="li-end nt-noterow-date">${esc(relTime(n.updatedAt))}</span>
  </button>`;
}

/** Liste in der Übersicht: Name, darunter eine Zeile mit Anzahl und den ersten Einträgen. */
function listCardHTML(list, items) {
  const isNotes = list.kind === 'notes';
  const top = isNotes ? sortNotes(items) : list.kind === 'costs' ? sortCosts(items) : sortOpen(items.filter((n) => !n.done), Boolean(list.sortDue));
  const preview = top.slice(0, PREVIEW_MAX).map((n) => (isNotes ? noteTitle(n.text) : n.text)).filter(Boolean).join(', ');
  return `<div class="card nt-lcard">
    <button type="button" class="nt-lcard-main" data-act="open-list" data-id="${esc(list.id)}">
      <span class="li-icon nt-licon">${icon(list.icon)}</span>
      <span class="nt-lcard-text">
        <span class="nt-lcard-name">${esc(list.name)}</span>
        <span class="nt-lcard-meta">${esc(listMeta(list, items))}${preview ? `<span class="nt-lcard-preview"> · ${esc(preview)}</span>` : ''}</span>
      </span>
    </button>
    <button type="button" class="icon-btn plain sm nt-lcard-more" data-act="list-menu" data-id="${esc(list.id)}" aria-label="Optionen für ${esc(list.name)}">${icon('more')}</button>
  </div>`;
}

// ---------- Gemeinsame Aktionen ----------

function createScheduler(fn) {
  let queued = false;
  let alive = true;
  return {
    schedule() {
      if (queued || !alive) return;
      queued = true;
      Promise.resolve().then(() => {
        queued = false;
        if (alive) fn();
      });
    },
    stop() { alive = false; }
  };
}

function deleteItem(itemId) {
  const removed = itemId ? store.remove('notes', itemId) : null;
  if (!removed) return;
  haptic();
  toast(`„${shorten(removed.text, 32)}“ gelöscht`, {
    actionText: 'Rückgängig',
    onAction: () => store.restore('notes', removed)
  });
}

/** Einkaufsliste: Abgehakte Lebensmittel kommen in den Vorrat, Haken weg nimmt sie wieder heraus. */
function syncPantry(itemId, done) {
  const n = store.get('notes', itemId);
  if (!n || (done ? !isShopping(store.get('noteLists', n.list)) : !n.stock)) return;
  import('../services/pantry.js').then((m) => m.afterCheck(itemId, done)).catch(() => {});
}

function setDone(itemId, done) {
  const cur = itemId ? store.get('notes', itemId) : null;
  if (!cur) return;
  haptic();
  store.update('notes', itemId, done ? { done: true, doneAt: Date.now() } : { done: false, doneAt: null });
  syncPantry(itemId, done);
}

/** Eintrag-Sheet: Text, Notiz, Fälligkeit, Anheften, Verschieben nach …, Löschen. */
function editItem(itemId) {
  const item = itemId ? store.get('notes', itemId) : null;
  if (!item) return;
  const list = store.get('noteLists', item.list);
  const targets = getLists().filter(isChecklist);
  let due = dueOf(item);
  let pinned = Boolean(item.pinned);
  const uid = `nti-${store.uid()}`;
  const QUICK = [
    { key: 'today', label: 'Heute', date: () => todayISO() },
    { key: 'tomorrow', label: 'Morgen', date: () => addDays(todayISO(), 1) },
    { key: 'week', label: 'Nächste Woche', date: () => nextWeekISO() }
  ];

  const moveField = targets.length > 1 && targets.some((l) => l.id === item.list)
    ? `<div class="field">
        <label for="${uid}-list">Verschieben nach …</label>
        <select class="select" id="${uid}-list">
          ${targets.map((l) => `<option value="${esc(l.id)}"${l.id === item.list ? ' selected' : ''}>${esc(l.name)}${l.id === item.list ? ' (aktuelle Liste)' : ''}</option>`).join('')}
        </select>
      </div>`
    : '';

  const body = `<form class="nt-itemform" novalidate autocomplete="off">
    <div class="field">
      <label for="${uid}-text">Eintrag</label>
      <input class="input" id="${uid}-text" type="text" maxlength="${MAX_TEXT}" value="${esc(item.text || '')}" enterkeyhint="done" autocapitalize="sentences" autocomplete="off">
      <div class="field-error nt-text-err hidden" role="alert">Der Eintrag darf nicht leer sein.</div>
    </div>
    <div class="field">
      <label for="${uid}-note">Notiz</label>
      <textarea class="textarea" id="${uid}-note" rows="3" maxlength="${MAX_NOTE}" placeholder="${esc(notePlaceholder(list))}">${esc(item.note || '')}</textarea>
    </div>
    <div class="field">
      <div class="nt-due-head">
        <label for="${uid}-due">Fällig</label>
        <span class="nt-due-rel" aria-live="polite"></span>
      </div>
      <input class="input nt-due-input" id="${uid}-due" type="date" value="${esc(due)}">
      <div class="chips nt-due-chips" role="group" aria-label="Schnellauswahl Fälligkeit">
        ${QUICK.map((q) => `<button type="button" class="chip" data-due="${q.key}">${esc(q.label)}</button>`).join('')}
        <button type="button" class="chip nt-due-clear" data-due="clear">${icon('x')}Entfernen</button>
      </div>
    </div>
    <div class="nt-switchrow">
      <span class="nt-switchrow-text">
        <span class="nt-switchrow-title" id="${uid}-pinl">Oben anheften</span>
        <span class="nt-switchrow-sub">Bleibt über den anderen Einträgen</span>
      </span>
      <button type="button" class="switch" role="switch" aria-checked="${pinned}" aria-labelledby="${uid}-pinl" data-act="pin"></button>
    </div>
    ${moveField}
  </form>`;
  const footer = `<button type="button" class="btn danger" data-act="delete">Löschen</button>
    <button type="button" class="btn primary" data-act="save">Speichern</button>`;

  const sheet = openSheet({
    title: 'Eintrag bearbeiten',
    body,
    footer,
    className: 'v-notes nt-sheet nt-item-sheet'
  });

  const form = sheet.body.querySelector('form');
  const textIn = form.querySelector(`#${uid}-text`);
  const noteIn = form.querySelector(`#${uid}-note`);
  const dueIn = form.querySelector('.nt-due-input');
  const rel = form.querySelector('.nt-due-rel');
  const listSel = form.querySelector(`#${uid}-list`);
  const err = form.querySelector('.nt-text-err');
  const pinBtn = form.querySelector('[data-act="pin"]');

  const syncDue = () => {
    if (dueIn.value !== due) dueIn.value = due;
    form.querySelectorAll('[data-due]').forEach((c) => {
      const q = QUICK.find((x) => x.key === c.dataset.due);
      const active = Boolean(q && due && q.date() === due);
      c.classList.toggle('active', active);
      c.setAttribute('aria-pressed', String(active));
    });
    form.querySelector('[data-due="clear"]').disabled = !due;
    const info = due ? dueInfo(due) : null;
    rel.className = `nt-due-rel${info ? ` nt-due-${info.level}` : ''}`;
    rel.textContent = info ? (info.level === 'later' ? fmtDate(due, 'long') : info.text) : 'Kein Datum';
  };
  syncDue();

  dueIn.addEventListener('change', () => {
    due = isValidISO(dueIn.value) ? dueIn.value : '';
    syncDue();
  });
  dueIn.addEventListener('input', () => {
    if (isValidISO(dueIn.value) || !dueIn.value) {
      due = dueIn.value || '';
      syncDue();
    }
  });
  textIn.addEventListener('input', () => {
    if (!textIn.value.trim()) return;
    textIn.classList.remove('invalid');
    textIn.removeAttribute('aria-invalid');
    err.classList.add('hidden');
  });

  const save = () => {
    const text = cleanText(textIn.value);
    if (!text) {
      textIn.classList.add('invalid');
      textIn.setAttribute('aria-invalid', 'true');
      err.classList.remove('hidden');
      haptic(30);
      return;
    }
    const current = store.get('notes', itemId);
    if (!current) {
      sheet.close();
      toast('Der Eintrag wurde inzwischen gelöscht.');
      return;
    }
    const patch = {};
    if (text !== current.text) patch.text = text;
    const note = String(noteIn.value || '').trim().slice(0, MAX_NOTE);
    if (note !== String(current.note || '')) patch.note = note;
    if (pinned !== Boolean(current.pinned)) patch.pinned = pinned;
    if (due !== dueOf(current)) patch.due = due;
    const prevList = current.list;
    const target = listSel ? listSel.value : prevList;
    const targetList = target !== prevList ? store.get('noteLists', target) : null;
    if (isChecklist(targetList)) patch.list = target;
    sheet.close();
    if (!Object.keys(patch).length) return;
    store.update('notes', itemId, patch);
    haptic();
    if (patch.list) {
      toast(`Nach „${shorten(targetList.name, 28)}“ verschoben`, {
        actionText: 'Rückgängig',
        onAction: () => {
          if (store.get('notes', itemId) && store.get('noteLists', prevList)) store.update('notes', itemId, { list: prevList });
        }
      });
    }
  };

  textIn.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); save(); }
  });
  form.addEventListener('submit', (e) => { e.preventDefault(); save(); });

  sheet.el.addEventListener('click', (e) => {
    const t = e.target instanceof Element ? e.target : null;
    if (!t) return;
    const chip = t.closest('[data-due]');
    if (chip && !chip.disabled) {
      const q = QUICK.find((x) => x.key === chip.dataset.due);
      due = q ? q.date() : '';
      syncDue();
      haptic();
      return;
    }
    const act = t.closest('[data-act]');
    if (!act) return;
    if (act.dataset.act === 'pin') {
      pinned = !pinned;
      pinBtn.setAttribute('aria-checked', String(pinned));
      haptic();
    } else if (act.dataset.act === 'save') {
      save();
    } else if (act.dataset.act === 'delete') {
      sheet.close();
      deleteItem(itemId);
    }
  });
}

async function clearDone(listId) {
  const done = store.where('notes', (n) => n.list === listId && n.done);
  if (!done.length) return;
  const ok = await confirmDialog({
    title: 'Erledigte löschen?',
    message: done.length === 1 ? 'Der erledigte Eintrag wird gelöscht.' : `${done.length} erledigte Einträge werden gelöscht.`,
    confirmText: 'Löschen',
    danger: true
  });
  if (!ok) return;
  const removed = store.removeMany('notes', done.map((n) => n.id));
  if (!removed.length) return;
  haptic();
  toast(removed.length === 1 ? '1 Eintrag gelöscht' : `${removed.length} Einträge gelöscht`, {
    actionText: 'Rückgängig',
    onAction: () => store.restoreMany('notes', removed)
  });
}

/** Leert eine Liste: alle Einträge weg, die Liste selbst (Name, Symbol, Vorschläge) bleibt. */
async function clearList(listId) {
  const list = store.get('noteLists', listId);
  const items = itemsOf(listId);
  if (!list || !items.length) return;
  const ok = await confirmDialog({
    title: `„${shorten(list.name, 28)}“ leeren?`,
    message: `${items.length === 1 ? 'Der Eintrag wird' : `Alle ${items.length} Einträge werden`} entfernt. Die Liste selbst bleibt.`,
    confirmText: 'Leeren',
    danger: true
  });
  if (!ok) return;
  const removed = store.removeMany('notes', items.map((n) => n.id));
  if (!removed.length) return;
  haptic();
  toast(`„${shorten(list.name, 28)}“ geleert`, {
    actionText: 'Rückgängig',
    onAction: () => store.restoreMany('notes', removed)
  });
}

async function deleteList(listId) {
  const list = store.get('noteLists', listId);
  if (!list) return false;
  const items = itemsOf(listId);
  const ok = await confirmDialog({
    title: 'Liste löschen?',
    message: items.length
      ? `„${list.name}“ und ${items.length === 1 ? 'der Eintrag darin werden' : `alle ${items.length} Einträge darin werden`} gelöscht.`
      : `„${list.name}“ wird gelöscht.`,
    confirmText: 'Löschen',
    danger: true
  });
  if (!ok) return false;
  const removedItems = items.length ? store.removeMany('notes', items.map((n) => n.id)) : [];
  const removedList = store.remove('noteLists', listId);
  haptic();
  toast(`„${shorten(list.name, 28)}“ gelöscht`, {
    actionText: 'Rückgängig',
    onAction: () => {
      if (removedList) store.restore('noteLists', removedList);
      if (removedItems.length) store.restoreMany('notes', removedItems);
    }
  });
  return true;
}

/** Speichert eine neue Reihenfolge (ids in Wunschreihenfolge, fehlende hinten an). */
function saveListOrder(ids) {
  const lists = getLists();
  const known = new Map(lists.map((l) => [l.id, l]));
  const ordered = ids.filter((id) => known.has(id));
  lists.forEach((l) => { if (!ordered.includes(l.id)) ordered.push(l.id); });
  const patches = [];
  ordered.forEach((id, idx) => {
    const l = known.get(id);
    if (l.order !== idx) patches.push({ id, order: idx });
  });
  if (patches.length) store.updateMany('noteLists', patches);
}

function moveList(listId, dir) {
  const ids = getLists().map((l) => l.id);
  const i = ids.indexOf(listId);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= ids.length) return;
  [ids[i], ids[j]] = [ids[j], ids[i]];
  saveListOrder(ids);
  haptic();
}

/** Benennt eine Liste um. → true bei Erfolg (leer → false, Name bleibt). */
function renameList(listId, raw) {
  const list = store.get('noteLists', listId);
  if (!list) return false;
  const name = cleanText(raw, MAX_LIST_NAME);
  if (!name) return false;
  if (name !== list.name) store.update('noteLists', listId, { name });
  return true;
}

/** Symbol-Auswahl für eine Liste (Bearbeiten-Modus). */
function pickListIcon(listId) {
  const list = store.get('noteLists', listId);
  if (!list) return;
  const cur = list.icon || 'list';
  const icons = LIST_ICONS.includes(cur) ? LIST_ICONS : [cur, ...LIST_ICONS];
  const sheet = openSheet({
    title: `Symbol für „${shorten(list.name, 24)}“`,
    body: `<div class="nt-iconpick" role="radiogroup" aria-label="Symbol">
      ${icons.map((n) => `<button type="button" class="nt-iconopt${n === cur ? ' active' : ''}" role="radio" aria-checked="${n === cur}" data-icon="${esc(n)}" aria-label="${esc(ICON_LABELS[n] || n)}">${icon(n)}</button>`).join('')}
    </div>`,
    className: 'v-notes nt-sheet'
  });
  sheet.body.addEventListener('click', (e) => {
    const opt = e.target instanceof Element ? e.target.closest('.nt-iconopt') : null;
    if (!opt) return;
    haptic();
    if (opt.dataset.icon !== cur && store.get('noteLists', listId)) store.update('noteLists', listId, { icon: opt.dataset.icon });
    sheet.close();
  });
}

/** Formular für neue/bestehende Liste → Promise<{name, icon, kind}|null> */
function listFormSheet(existing) {
  return new Promise((resolve) => {
    let result = null;
    const kindLocked = Boolean(existing) && itemsOf(existing.id).length > 0;
    let selIcon = existing && existing.icon ? existing.icon : 'list';
    let kind = existing && ['notes', 'costs'].includes(existing.kind) ? existing.kind : 'checklist';
    const icons = LIST_ICONS.includes(selIcon) ? LIST_ICONS : [selIcon, ...LIST_ICONS];
    const uid = `ntf-${store.uid()}`;
    const kindHint = () => {
      if (kindLocked) return 'Der Typ lässt sich nur bei leeren Listen ändern.';
      if (kind === 'costs') return 'Ausgaben sammeln, z. B. für einen Urlaub. Die Summe steht immer oben.';
      return kind === 'notes' ? 'Freie Notizen – die erste Zeile wird zum Titel.' : 'Einträge zum Abhaken, z. B. Einkäufe oder Aufgaben.';
    };

    const body = `<form class="nt-listform" novalidate autocomplete="off">
      <div class="field">
        <label for="${uid}-name">Name</label>
        <input class="input" id="${uid}-name" type="text" maxlength="${MAX_LIST_NAME}" placeholder="z. B. Packliste" value="${esc(existing ? existing.name : '')}" enterkeyhint="done" autocapitalize="sentences" autocomplete="off">
        <div class="field-error nt-name-err hidden" role="alert">Gib der Liste einen Namen.</div>
      </div>
      <div class="field">
        <label id="${uid}-icl">Symbol</label>
        <div class="nt-iconpick" role="radiogroup" aria-labelledby="${uid}-icl">
          ${icons.map((n) => `<button type="button" class="nt-iconopt${n === selIcon ? ' active' : ''}" role="radio" aria-checked="${n === selIcon}" data-icon="${esc(n)}" aria-label="${esc(ICON_LABELS[n] || n)}">${icon(n)}</button>`).join('')}
        </div>
      </div>
      <div class="field">
        <label id="${uid}-kl">Typ</label>
        <div class="segmented" role="radiogroup" aria-labelledby="${uid}-kl">
          ${[['checklist', 'Checkliste'], ['notes', 'Notizen'], ['costs', 'Kosten']].map(([v, l]) => `<button type="button" role="radio" data-kind="${v}" class="${kind === v ? 'active' : ''}" aria-checked="${kind === v}"${kindLocked ? ' disabled' : ''}>${l}</button>`).join('')}
        </div>
        <div class="hint nt-kind-hint">${esc(kindHint())}</div>
      </div>
    </form>`;
    const footer = `<button type="button" class="btn" data-act="cancel">Abbrechen</button>
      <button type="button" class="btn primary" data-act="save">${existing ? 'Speichern' : 'Erstellen'}</button>`;

    const sheet = openSheet({
      title: existing ? 'Liste bearbeiten' : 'Neue Liste',
      body,
      footer,
      className: 'v-notes nt-sheet',
      onClose: () => resolve(result)
    });

    const form = sheet.body.querySelector('form');
    const input = form.querySelector('input.input');
    const err = form.querySelector('.nt-name-err');
    const hint = form.querySelector('.nt-kind-hint');

    const submit = () => {
      const name = cleanText(input.value, MAX_LIST_NAME);
      if (!name) {
        input.classList.add('invalid');
        input.setAttribute('aria-invalid', 'true');
        err.classList.remove('hidden');
        haptic(30);
        return;
      }
      result = { name, icon: selIcon, kind };
      sheet.close();
    };

    input.addEventListener('input', () => {
      if (!input.value.trim()) return;
      input.classList.remove('invalid');
      input.removeAttribute('aria-invalid');
      err.classList.add('hidden');
    });
    form.addEventListener('submit', (e) => { e.preventDefault(); submit(); });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); submit(); }
    });

    sheet.el.addEventListener('click', (e) => {
      const t = e.target instanceof Element ? e.target : null;
      if (!t) return;
      const opt = t.closest('.nt-iconopt');
      if (opt) {
        selIcon = opt.dataset.icon;
        form.querySelectorAll('.nt-iconopt').forEach((b) => {
          const active = b === opt;
          b.classList.toggle('active', active);
          b.setAttribute('aria-checked', String(active));
        });
        haptic();
        return;
      }
      const kb = t.closest('[data-kind]');
      if (kb && !kb.disabled) {
        kind = kb.dataset.kind;
        form.querySelectorAll('[data-kind]').forEach((b) => {
          const active = b === kb;
          b.classList.toggle('active', active);
          b.setAttribute('aria-checked', String(active));
        });
        hint.textContent = kindHint();
        haptic();
        return;
      }
      const act = t.closest('[data-act]');
      if (!act) return;
      if (act.dataset.act === 'save') submit();
      else if (act.dataset.act === 'cancel') sheet.close();
    });
  });
}

/** Neue Liste anlegen; open:false bleibt in der Übersicht (Bearbeiten-Modus). */
async function createList({ open = true } = {}) {
  const res = await listFormSheet(null);
  if (!res) return;
  const lists = getLists();
  const order = lists.length ? Math.max(...lists.map((l) => numOr0(l.order))) + 1 : 0;
  const created = store.add('noteLists', { name: res.name, icon: res.icon, kind: res.kind, order });
  haptic();
  if (open) navigate('notes', { list: created.id });
  else toast(`„${shorten(created.name, 28)}“ angelegt`, { type: 'success' });
}

async function editList(listId) {
  const list = store.get('noteLists', listId);
  if (!list) return;
  const res = await listFormSheet(list);
  if (!res) return;
  const current = store.get('noteLists', listId);
  if (!current) return;
  const patch = {};
  if (res.name !== current.name) patch.name = res.name;
  if (res.icon !== current.icon) patch.icon = res.icon;
  if (res.kind !== current.kind && itemsOf(listId).length === 0) patch.kind = res.kind;
  if (Object.keys(patch).length) store.update('noteLists', listId, patch);
}

function listAsText(list) {
  if (list.kind === 'costs') {
    const costs = sortCosts(itemsOf(list.id)).reverse();
    return [list.name, '', ...costs.map((n) => `${fmtDate(costDate(n), 'short')} ${n.text}: ${EUR.format(numOr0(n.amount))}`), '', `Summe: ${EUR.format(costTotal(costs))}`].join('\n');
  }
  const items = itemsOf(list.id);
  if (list.kind === 'notes') {
    const body = sortNotes(items).map((n) => String(n.text || '').trim()).filter(Boolean).join('\n\n———\n\n');
    return `${list.name}\n\n${body}`;
  }
  const open = sortOpen(items.filter((n) => !n.done), Boolean(list.sortDue));
  const line = (n) => {
    const due = dueOf(n);
    return `• ${n.text}${due ? ` – bis ${dueDateText(due)}` : ''}${n.note ? ` (${cleanText(n.note, MAX_NOTE)})` : ''}`;
  };
  const rows = (open.length ? open : sortDone(items)).map(line);
  return `${list.name}\n${rows.join('\n')}`;
}

async function shareList(listId) {
  const list = store.get('noteLists', listId);
  if (!list) return;
  const text = listAsText(list);
  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      await navigator.share({ title: list.name, text });
      return;
    } catch (e) {
      if (e && e.name === 'AbortError') return;
    }
  }
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      toast('In die Zwischenablage kopiert', { type: 'success' });
      return;
    }
  } catch (e) { /* Fallback unten */ }
  openSheet({
    title: list.name,
    body: `<textarea class="textarea" readonly rows="10" aria-label="Liste als Text">${esc(text)}</textarea>
      <p class="small muted mt-2">Markiere den Text und kopiere ihn.</p>`
  });
}

function toggleSortDue(listId) {
  const list = store.get('noteLists', listId);
  if (!list) return;
  const next = !list.sortDue;
  store.update('noteLists', listId, { sortDue: next });
  haptic();
  toast(next ? 'Sortiert nach Fälligkeit' : 'Sortiert wie hinzugefügt');
}

/** '…'-Menü einer Liste. inside: true innerhalb der Liste, false in der Übersicht. */
async function openListMenu(listId, { inside = false, onDeleted = null } = {}) {
  const list = store.get('noteLists', listId);
  if (!list) return;
  const lists = getLists();
  const idx = lists.findIndex((l) => l.id === listId);
  const items = itemsOf(listId);
  const isCheck = isChecklist(list);
  const doneCount = items.filter((n) => n.done).length;
  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  const actions = [{ label: 'Liste bearbeiten', sub: 'Name, Symbol und Typ', value: 'edit', icon: icon('edit') }];
  if (inside) {
    if (isCheck) {
      actions.push({
        label: 'Nach Fälligkeit sortieren',
        sub: list.sortDue ? 'An – Fällige stehen oben' : 'Aus – Reihenfolge wie hinzugefügt',
        value: 'sort-due',
        icon: icon('calendar')
      });
      actions.push({
        label: 'Erledigte löschen',
        sub: doneCount ? plural(doneCount, 'Eintrag', 'Einträge') : 'Keine erledigten Einträge',
        value: 'clear-done',
        icon: icon('check-square'),
        disabled: !doneCount
      });
    }
    actions.push({ label: canShare ? 'Teilen' : 'Als Text kopieren', value: 'share', icon: icon(canShare ? 'share' : 'copy'), disabled: !items.length });
    if (isShopping(list)) {
      actions.push({ label: 'Vorschläge zurücksetzen', sub: 'Gemerkte Artikel vergessen', value: 'reset-history', icon: icon('refresh'), disabled: !hasHistory(list) });
    }
  } else {
    actions.push(
      { label: 'Nach oben', value: 'up', icon: icon('arrow-up'), disabled: idx <= 0 },
      { label: 'Nach unten', value: 'down', icon: icon('arrow-down'), disabled: idx === -1 || idx >= lists.length - 1 }
    );
  }
  actions.push({
    label: 'Liste leeren',
    sub: items.length ? `${plural(items.length, 'Eintrag', 'Einträge')} entfernen, Liste behalten` : 'Die Liste ist schon leer',
    value: 'clear-all',
    icon: icon('refresh'),
    disabled: !items.length
  });
  actions.push({ label: 'Liste löschen', value: 'delete', icon: icon('trash'), danger: true });

  const choice = await actionSheet({ title: list.name, actions });
  switch (choice) {
    case 'edit': editList(listId); break;
    case 'up': moveList(listId, -1); break;
    case 'down': moveList(listId, 1); break;
    case 'clear-done': clearDone(listId); break;
    case 'clear-all': clearList(listId); break;
    case 'sort-due':
      toggleSortDue(listId);
      break;
    case 'share': shareList(listId); break;
    case 'reset-history':
      store.update('noteLists', listId, { history: {} });
      toast('Vorschläge zurückgesetzt');
      break;
    case 'delete':
      if (await deleteList(listId) && typeof onDeleted === 'function') onDeleted();
      break;
    default:
      break;
  }
}

// ---------- Notiz-Editor (Vollbild-Sheet) ----------

function openNoteEditor({ listId, noteId = null }) {
  const original = noteId ? store.get('notes', noteId) : null;
  if (noteId && !original) {
    toast('Diese Notiz gibt es nicht mehr.');
    return;
  }
  const list = store.get('noteLists', listId);
  let id = original ? original.id : null;
  let saved = original ? String(original.text || '') : '';
  let pinned = original ? Boolean(original.pinned) : false;
  let finished = false;

  const body = `
    <div class="nt-ed-bar">
      <span class="nt-ed-meta" aria-live="polite"></span>
      <button type="button" class="icon-btn sm nt-ed-pin${pinned ? ' active' : ''}" data-act="pin" aria-pressed="${pinned}" aria-label="Anheften">${icon('pin')}</button>
      <button type="button" class="icon-btn sm danger" data-act="delete" aria-label="Notiz löschen">${icon('trash')}</button>
      <button type="button" class="btn sm primary" data-act="done">Fertig</button>
    </div>
    <textarea class="textarea nt-editor" placeholder="Titel in die erste Zeile, darunter deine Notiz …" aria-label="Notiz" autocapitalize="sentences" maxlength="20000">${esc(saved)}</textarea>`;

  const sheet = openSheet({
    title: original ? (list ? list.name : 'Notiz') : 'Neue Notiz',
    body,
    full: true,
    className: 'v-notes nt-sheet nt-editor-sheet',
    onClose: () => finish()
  });

  const ta = sheet.body.querySelector('.nt-editor');
  const meta = sheet.body.querySelector('.nt-ed-meta');
  const pinBtn = sheet.body.querySelector('.nt-ed-pin');
  const setMeta = (t) => { meta.textContent = t; };
  setMeta(original ? `Bearbeitet: ${relTime(original.updatedAt)}` : (list ? list.name : ''));

  const grow = () => {
    const sc = sheet.body;
    const top = sc.scrollTop;
    ta.style.height = 'auto';
    ta.style.height = `${ta.scrollHeight}px`;
    sc.scrollTop = top;
  };
  requestAnimationFrame(grow);

  /** Speichert den aktuellen Text. → true, wenn etwas Gespeichertes existiert. */
  const persist = () => {
    const text = ta.value.replace(/\s+$/, '');
    if (!text.trim()) return false;
    if (id && store.get('notes', id)) {
      if (text !== saved) store.update('notes', id, { text });
    } else {
      const created = store.add('notes', { list: listId, text, done: false, note: '', pinned });
      id = created.id;
    }
    saved = text;
    return true;
  };

  const save = debounce(() => {
    if (finished) return;
    if (persist()) setMeta('Gespeichert');
  }, SAVE_DELAY);

  function finish() {
    if (finished) return;
    finished = true;
    save.cancel();
    if (ta.value.trim()) {
      persist();
      return;
    }
    // Leere Notiz → verwerfen (bestehende mit Undo)
    if (id) {
      const removed = store.remove('notes', id);
      id = null;
      if (removed && original && String(original.text || '').trim()) {
        toast('Leere Notiz gelöscht', {
          actionText: 'Rückgängig',
          onAction: () => store.restore('notes', { ...removed, text: original.text })
        });
      }
    }
  }

  ta.addEventListener('input', () => {
    grow();
    setMeta('Speichert …');
    save();
  });
  ta.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      sheet.close();
    }
  });

  sheet.body.addEventListener('click', (e) => {
    const btn = e.target instanceof Element ? e.target.closest('[data-act]') : null;
    if (!btn) return;
    const act = btn.dataset.act;
    if (act === 'done') {
      sheet.close();
    } else if (act === 'pin') {
      pinned = !pinned;
      pinBtn.classList.toggle('active', pinned);
      pinBtn.setAttribute('aria-pressed', String(pinned));
      haptic();
      if (id && store.get('notes', id)) store.update('notes', id, { pinned });
      setMeta(pinned ? 'Angeheftet' : 'Nicht mehr angeheftet');
    } else if (act === 'delete') {
      haptic();
      const hadText = Boolean(ta.value.trim());
      if (hadText) persist();
      finished = true;
      save.cancel();
      const removed = id ? store.remove('notes', id) : null;
      id = null;
      sheet.close();
      if (removed) {
        toast(`„${shorten(noteTitle(removed.text), 32)}“ gelöscht`, {
          actionText: 'Rückgängig',
          onAction: () => store.restore('notes', removed)
        });
      }
    }
  });
}

// ---------- Swipe-to-delete (Touch) ----------

function setupSwipe(container, onDelete) {
  let st = null;
  let openItem = null;
  let suppressUntil = 0;

  const setX = (item, x, animate) => {
    const row = item.querySelector('.nt-row');
    if (!row) return;
    row.style.transition = animate ? '' : 'none';
    row.style.transform = x ? `translateX(${x}px)` : '';
    item.classList.toggle('nt-swiped', x < 0);
  };
  const closeOpen = () => {
    if (openItem && openItem.isConnected) setX(openItem, 0, true);
    openItem = null;
  };

  const onStart = (e) => {
    st = null;
    if (e.touches.length !== 1) return;
    const target = e.target instanceof Element ? e.target : null;
    const item = target ? target.closest('.nt-item') : null;
    if (openItem) {
      if (item === openItem && target.closest('.nt-del')) return;
      closeOpen();
      suppressUntil = Date.now() + 450;
      return;
    }
    if (!item || !container.contains(item) || (target && target.closest('a'))) return;
    const t = e.touches[0];
    st = { item, x0: t.clientX, y0: t.clientY, x: 0, mode: null, width: item.offsetWidth || 320 };
  };

  const onMove = (e) => {
    if (!st) return;
    const t = e.touches[0];
    const dx = t.clientX - st.x0;
    const dy = t.clientY - st.y0;
    if (!st.mode) {
      if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
      st.mode = dx < 0 && Math.abs(dx) > Math.abs(dy) * 1.2 ? 'h' : 'v';
      if (st.mode === 'v') { st = null; return; }
    }
    if (e.cancelable) e.preventDefault();
    const x = Math.max(-st.width, Math.min(0, dx));
    st.x = x;
    setX(st.item, x, false);
    st.item.classList.toggle('nt-armed', x < -st.width * 0.5);
  };

  const onEnd = () => {
    if (!st) return;
    const { item, x, width, mode } = st;
    st = null;
    if (mode !== 'h') return;
    suppressUntil = Date.now() + 450;
    item.classList.remove('nt-armed');
    if (x < -width * 0.5) {
      setX(item, -width, true);
      item.classList.add('nt-removing');
      openItem = null;
      setTimeout(() => onDelete(item.dataset.id), 200);
    } else if (x < -SWIPE_REVEAL * 0.5) {
      setX(item, -SWIPE_REVEAL, true);
      openItem = item;
    } else {
      setX(item, 0, true);
    }
  };

  const onClickCapture = (e) => {
    if (Date.now() >= suppressUntil) return;
    const t = e.target instanceof Element ? e.target : null;
    if (t && t.closest('.nt-del')) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  };

  container.addEventListener('touchstart', onStart, { passive: true });
  container.addEventListener('touchmove', onMove, { passive: false });
  container.addEventListener('touchend', onEnd);
  container.addEventListener('touchcancel', onEnd);
  container.addEventListener('click', onClickCapture, true);

  return {
    reset() { st = null; openItem = null; },
    destroy() {
      container.removeEventListener('touchstart', onStart, { passive: true });
      container.removeEventListener('touchmove', onMove, { passive: false });
      container.removeEventListener('touchend', onEnd);
      container.removeEventListener('touchcancel', onEnd);
      container.removeEventListener('click', onClickCapture, true);
    }
  };
}

// ---------- Übersicht ----------

function overviewHTML(lists) {
  if (!lists.length) {
    return emptyHTML({
      iconName: 'notes',
      title: 'Noch keine Listen',
      text: 'Leg deine erste Liste an – zum Beispiel für den Einkauf oder deine To-dos.',
      action: `<button type="button" class="btn primary" data-act="new-list">${icon('plus')}Neue Liste</button>`
    });
  }
  const byList = groupByList(store.all('notes'));
  return `<div class="nt-lists">${lists.map((l) => listCardHTML(l, byList.get(l.id) || [])).join('')}</div>
    <button type="button" class="btn ghost block nt-newlist" data-act="new-list">${icon('plus')}Neue Liste</button>`;
}

function searchHTML(q) {
  const terms = searchTerms(q);
  if (!terms.length) return '';
  const lists = getLists();
  const byList = groupByList(store.all('notes'));
  const listHits = lists.filter((l) => matchesAll(l.name, terms));
  const groups = [];
  lists.forEach((l) => {
    const hits = (byList.get(l.id) || []).filter((n) => matchesAll(`${n.text || ''}\n${n.note || ''}`, terms));
    if (!hits.length) return;
    const sorted = l.kind === 'notes' ? sortNotes(hits) : l.kind === 'costs' ? sortCosts(hits)
      : [...sortOpen(hits.filter((n) => !n.done)), ...sortDone(hits.filter((n) => n.done))];
    groups.push({ list: l, items: sorted });
  });

  if (!listHits.length && !groups.length) {
    return emptyHTML({ iconName: 'search', title: 'Nichts gefunden', text: `Keine Einträge mit „${cleanText(q, 60)}“.` });
  }

  const hitCount = groups.reduce((s, g) => s + g.items.length, 0);
  let html = `<p class="small muted nt-hitcount">${esc(plural(hitCount, 'Treffer', 'Treffer'))}${listHits.length ? ` · ${esc(plural(listHits.length, 'Liste', 'Listen'))}` : ''}</p>`;

  if (listHits.length) {
    html += `<section class="section">
      <div class="section-head"><h2 class="section-title">Listen</h2></div>
      <div class="list">${listHits.map((l) => `<button type="button" class="list-item tappable" data-act="open-list" data-id="${esc(l.id)}">
        <span class="li-icon">${icon(l.icon)}</span>
        <span class="li-main"><span class="li-title">${highlight(l.name, terms)}</span><span class="li-sub">${esc(listMeta(l, byList.get(l.id) || []))}</span></span>
        <span class="li-end">${icon('chevron-right')}</span>
      </button>`).join('')}</div>
    </section>`;
  }

  groups.forEach(({ list, items }) => {
    const shown = items.slice(0, SEARCH_GROUP_MAX);
    const rows = list.kind === 'notes'
      ? shown.map((n) => noteRowHTML(n, terms)).join('')
      : list.kind === 'costs' ? shown.map((n) => costRowHTML(n, terms)).join('')
      : shown.map((n) => itemHTML(n, { terms })).join('');
    html += `<section class="section nt-sgroup">
      <div class="section-head">
        <h2 class="section-title nt-sg-title">${icon(list.icon, { size: 18 })}<span class="ellipsis">${esc(list.name)}</span></h2>
        <button type="button" data-act="open-list" data-id="${esc(list.id)}">Öffnen</button>
      </div>
      <div class="list">${rows}</div>
      ${items.length > shown.length ? `<p class="small muted mt-2">+ ${items.length - shown.length} weitere Treffer</p>` : ''}
    </section>`;
  });
  return html;
}

function overviewSub(lists) {
  if (!lists.length) return '';
  const checkIds = new Set(lists.filter(isChecklist).map((l) => l.id));
  const open = store.where('notes', (n) => !n.done && checkIds.has(n.list)).length;
  return `${plural(lists.length, 'Liste', 'Listen')}${open ? ` · ${open} offen` : ''}`;
}

// ---------- Bearbeiten-Modus der Übersicht ----------

function editListHTML(lists) {
  if (!lists.length) {
    return emptyHTML({
      iconName: 'notes',
      title: 'Keine Listen',
      text: 'Leg eine neue Liste an.',
      action: `<button type="button" class="btn primary" data-act="new-list-stay">${icon('plus')}Neue Liste</button>`
    });
  }
  const byList = groupByList(store.all('notes'));
  const rows = lists.map((l, i) => {
    const name = String(l.name ?? '');
    const label = shorten(name, 40) || 'Liste';
    return `<div class="list-item nt-edrow" data-id="${esc(l.id)}">
      <button type="button" class="nt-ed-del" data-act="ed-delete" aria-label="„${esc(label)}“ löschen">${icon('minus', { size: 16 })}</button>
      <button type="button" class="li-icon nt-licon nt-ed-icon" data-act="ed-icon" aria-label="Symbol von „${esc(label)}“ ändern">${icon(l.icon || 'list')}</button>
      <span class="nt-ed-main">
        <input class="nt-ed-name" type="text" value="${esc(name)}" maxlength="${MAX_LIST_NAME}" aria-label="Name der Liste" enterkeyhint="done" autocapitalize="sentences" autocomplete="off" spellcheck="false">
        <span class="nt-ed-meta">${esc(listMeta(l, byList.get(l.id) || []))}</span>
      </span>
      <span class="nt-ed-move">
        <button type="button" class="nt-ed-arrow" data-act="ed-up" aria-label="„${esc(label)}“ nach oben"${i === 0 ? ' disabled' : ''}>${icon('chevron-up', { size: 18 })}</button>
        <button type="button" class="nt-ed-arrow" data-act="ed-down" aria-label="„${esc(label)}“ nach unten"${i === lists.length - 1 ? ' disabled' : ''}>${icon('chevron-down', { size: 18 })}</button>
      </span>
      <span class="nt-grip" aria-hidden="true">${icon('grip-vertical', { size: 20 })}</span>
    </div>`;
  }).join('');
  return `<p class="nt-edit-hint">Tippe auf einen Namen zum Umbenennen oder auf ein Symbol zum Ändern. Zum Sortieren am Griff ziehen oder die Pfeile nutzen.</p>
    <div class="list nt-edlist">${rows}</div>
    <button type="button" class="btn ghost block nt-newlist" data-act="new-list-stay">${icon('plus')}Neue Liste</button>`;
}

function mountOverview(root) {
  let query = '';
  let editing = false;
  let deferred = false;

  root.innerHTML = `
    <header class="view-header">
      <h1 class="vh-title">Notizen</h1>
      <div class="vh-sub nt-sub"></div>
      <div class="vh-actions">
        <button type="button" class="nt-editbtn" data-act="toggle-edit" aria-pressed="false">Bearbeiten</button>
        <button type="button" class="icon-btn nt-addlist" data-act="new-list" aria-label="Neue Liste">${icon('plus')}</button>
      </div>
    </header>
    <div class="view-body">
      <form class="nt-searchform" role="search" novalidate autocomplete="off">
        <label class="search nt-search">
          ${icon('search')}
          <input type="search" class="nt-search-input" placeholder="Alle Listen durchsuchen" aria-label="Alle Listen durchsuchen" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" enterkeyhint="search" maxlength="100">
          <button type="button" class="icon-btn plain sm search-end hidden" data-act="clear-search" aria-label="Suche leeren">${icon('x')}</button>
        </label>
      </form>
      <div class="nt-content"></div>
    </div>`;

  const input = root.querySelector('.nt-search-input');
  const clearBtn = root.querySelector('[data-act="clear-search"]');
  const searchForm = root.querySelector('.nt-searchform');
  const editBtn = root.querySelector('.nt-editbtn');
  const addBtn = root.querySelector('.nt-addlist');
  const content = root.querySelector('.nt-content');
  const sub = root.querySelector('.nt-sub');

  const typingInContent = () => {
    const a = document.activeElement;
    return Boolean(a && a instanceof HTMLInputElement && content.contains(a));
  };

  let reorder = null;

  const render = () => {
    // Nicht neu zeichnen, während ein Name getippt oder gezogen wird (Fokus/Position bliebe sonst nicht erhalten).
    if (editing && ((reorder && reorder.active) || typingInContent())) {
      deferred = true;
      return;
    }
    deferred = false;
    const lists = getLists();
    editBtn.classList.toggle('hidden', !lists.length && !editing);
    editBtn.textContent = editing ? 'Fertig' : 'Bearbeiten';
    editBtn.classList.toggle('done', editing);
    editBtn.setAttribute('aria-pressed', String(editing));
    addBtn.classList.toggle('hidden', editing);
    searchForm.classList.toggle('hidden', editing);
    root.classList.toggle('nt-editing', editing);
    if (editing) {
      sub.textContent = 'Listen bearbeiten';
      content.innerHTML = editListHTML(lists);
      return;
    }
    sub.textContent = overviewSub(lists);
    content.innerHTML = query.trim() ? searchHTML(query) : overviewHTML(lists);
  };
  const sched = createScheduler(render);
  const flushDeferred = () => {
    if (!deferred) return;
    setTimeout(() => { if (deferred) sched.schedule(); }, 0);
  };

  reorder = setupReorder(content, {
    row: '.nt-edrow',
    grip: '.nt-grip',
    onDrop: (ids) => saveListOrder(ids),
    onState: (active) => { if (!active) flushDeferred(); }
  });

  const setQuery = (q) => {
    query = q;
    clearBtn.classList.toggle('hidden', !q);
    render();
  };

  const setEditing = (on) => {
    if (editing === on) return;
    if (!on && typingInContent()) document.activeElement.blur();
    editing = on;
    if (on && query) {
      input.value = '';
      query = '';
      clearBtn.classList.add('hidden');
    }
    haptic();
    render();
  };

  input.addEventListener('input', () => setQuery(input.value));
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && input.value) {
      e.preventDefault();
      input.value = '';
      setQuery('');
    }
  });
  searchForm.addEventListener('submit', (e) => {
    e.preventDefault();
    input.blur();
  });
  // Tippen auf „Suche leeren“ soll eine offene Tastatur nicht schließen (aber auch keine öffnen).
  clearBtn.addEventListener('mousedown', (e) => e.preventDefault());

  // Umbenennen im Bearbeiten-Modus: übernehmen beim Verlassen des Feldes bzw. mit Enter.
  const onNameChange = (e) => {
    const el = e.target;
    if (!(el instanceof HTMLInputElement) || !el.classList.contains('nt-ed-name')) return;
    const row = el.closest('.nt-edrow');
    const id = row ? row.dataset.id : null;
    const list = id ? store.get('noteLists', id) : null;
    if (!list) return;
    if (!renameList(id, el.value)) {
      el.value = list.name || '';
      toast('Eine Liste braucht einen Namen.');
    }
  };
  const onNameKey = (e) => {
    const el = e.target;
    if (!(el instanceof HTMLInputElement) || !el.classList.contains('nt-ed-name')) return;
    if (e.key === 'Enter' && !e.isComposing) {
      e.preventDefault();
      el.blur();
    } else if (e.key === 'Escape') {
      const list = store.get('noteLists', el.closest('.nt-edrow').dataset.id);
      if (list) el.value = list.name || '';
      e.stopPropagation();
      el.blur();
    }
  };
  const onFocusOut = () => flushDeferred();
  content.addEventListener('change', onNameChange);
  content.addEventListener('keydown', onNameKey);
  content.addEventListener('focusout', onFocusOut);

  const offClick = on(root, 'click', '[data-act]', (e, el) => {
    const act = el.dataset.act;
    const itemEl = el.closest('.nt-item');
    const itemId = itemEl ? itemEl.dataset.id : null;
    const rowEl = el.closest('.nt-edrow');
    const rowId = rowEl ? rowEl.dataset.id : null;
    switch (act) {
      case 'toggle-edit':
        setEditing(!editing);
        break;
      case 'new-list':
        createList();
        break;
      case 'new-list-stay':
        createList({ open: false });
        break;
      case 'open-list':
        navigate('notes', { list: el.dataset.id });
        break;
      case 'list-menu':
        openListMenu(el.dataset.id, { inside: false });
        break;
      case 'clear-search':
        input.value = '';
        setQuery('');
        break;
      case 'ed-delete':
        if (rowId) deleteList(rowId);
        break;
      case 'ed-icon':
        if (rowId) pickListIcon(rowId);
        break;
      case 'ed-up':
        if (rowId) moveList(rowId, -1);
        break;
      case 'ed-down':
        if (rowId) moveList(rowId, 1);
        break;
      case 'toggle': {
        const item = itemId ? store.get('notes', itemId) : null;
        if (item) setDone(itemId, !item.done);
        break;
      }
      case 'edit':
        editItem(itemId);
        break;
      case 'delete-item':
        deleteItem(itemId);
        break;
      case 'cost-edit':
        editCost(el.dataset.id);
        break;
      case 'open-note': {
        const note = store.get('notes', el.dataset.id);
        if (note) openNoteEditor({ listId: note.list, noteId: note.id });
        break;
      }
      default:
        break;
    }
  });

  const unsubs = [store.subscribe('noteLists', sched.schedule), store.subscribe('notes', sched.schedule)];
  render();

  return () => {
    sched.stop();
    offClick();
    reorder.destroy();
    content.removeEventListener('change', onNameChange);
    content.removeEventListener('keydown', onNameKey);
    content.removeEventListener('focusout', onFocusOut);
    unsubs.forEach((u) => u());
  };
}

// ---------- Checkliste ----------

function emptyChecklistHTML(list) {
  const texts = {
    shopping: ['Einkaufsliste ist leer', 'Tipp oben ein, was du brauchst. Enter fügt hinzu und das Feld bleibt offen für den nächsten Artikel.'],
    todos: ['Nichts zu tun', 'Schreib oben deine nächste Aufgabe rein.'],
    movies: ['Noch keine Filme oder Serien', 'Notier dir, was du schauen willst – wo es läuft, passt in die Notiz.'],
    wishes: ['Noch keine Wünsche', 'Sammle hier Ideen. Preis oder Link kannst du als Notiz ergänzen.'],
    default: ['Noch keine Einträge', 'Tipp oben ein und drück Enter.']
  };
  const [title, text] = texts[listFlavor(list)];
  return emptyHTML({ iconName: list.icon, title, text });
}

function mountChecklist(root, initialList, { autoAdd = false } = {}) {
  const listId = initialList.id;
  let leaving = false;
  const pending = new Map(); // itemId → { target, timer }
  const arrived = new Set();

  root.innerHTML = `
    <header class="view-header nt-head">
      <a class="vh-back" href="#notes">${icon('chevron-left')}<span>Notizen</span></a>
      <h1 class="vh-title nt-title"></h1>
      <div class="vh-sub nt-sub"></div>
      <div class="vh-actions">
        <button type="button" class="icon-btn" data-act="list-menu" aria-label="Listenoptionen">${icon('more')}</button>
      </div>
      <form class="nt-addbar" novalidate autocomplete="off">
        <label class="nt-addfield">
          ${icon('plus')}
          <input class="nt-addinput" type="text" placeholder="Hinzufügen…" aria-label="Neuen Eintrag hinzufügen" enterkeyhint="enter" autocomplete="off" autocapitalize="sentences" maxlength="${MAX_TEXT}">
        </label>
        <button type="submit" class="icon-btn primary nt-addbtn" aria-label="Hinzufügen" disabled>${icon('arrow-up')}</button>
      </form>
      <div class="nt-addhint hidden" aria-live="polite"></div>
    </header>
    <div class="view-body"><div class="nt-content"></div></div>`;

  const titleEl = root.querySelector('.nt-title');
  const subEl = root.querySelector('.nt-sub');
  const form = root.querySelector('.nt-addbar');
  const input = root.querySelector('.nt-addinput');
  const addBtn = root.querySelector('.nt-addbtn');
  const addField = root.querySelector('.nt-addfield');
  const hintEl = root.querySelector('.nt-addhint');
  const content = root.querySelector('.nt-content');
  let skipDue = false;

  const leave = () => {
    if (leaving) return;
    leaving = true;
    navigate('notes', null, { replace: true });
  };

  const swipe = setupSwipe(content, (id) => deleteItem(id));

  /** Kleiner Hinweis unter dem Eingabefeld, wenn am Ende ein Datum erkannt wird. */
  const updateHint = () => {
    const raw = input.value;
    const parsed = raw.includes('\n') ? null : parseDueSuffix(raw);
    if (!parsed) {
      hintEl.classList.add('hidden');
      hintEl.innerHTML = '';
      return;
    }
    hintEl.classList.remove('hidden');
    hintEl.classList.toggle('off', skipDue);
    hintEl.innerHTML = skipDue
      ? `${icon('calendar', { size: 14 })}<span class="nt-addhint-text">Ohne Fälligkeit</span>
        <button type="button" class="nt-addhint-btn" data-act="use-due">Datum übernehmen</button>`
      : `${icon('calendar', { size: 14 })}<span class="nt-addhint-text">Fällig: <strong>${esc(dueShort(parsed.due))}</strong> · „${esc(parsed.phrase)}“ wird entfernt</span>
        <button type="button" class="nt-addhint-btn" data-act="skip-due">Ignorieren</button>`;
  };

  const render = () => {
    if (leaving) return;
    const list = store.get('noteLists', listId);
    if (!list) { leave(); return; }
    if (!isChecklist(list)) {
      leaving = true;
      navigate('notes', { list: listId }, { replace: true });
      return;
    }
    titleEl.textContent = list.name;
    document.title = `${list.name} · Life`;

    const items = itemsOf(listId);
    const byDue = Boolean(list.sortDue);
    const open = sortOpen(items.filter((n) => !n.done), byDue);
    const done = sortDone(items.filter((n) => n.done));
    subEl.textContent = listMeta(list, items);
    const anyDue = open.some((n) => dueOf(n));

    const opts = (n) => ({
      pending: pending.has(n.id) ? pending.get(n.id).target : undefined,
      arrive: arrived.has(n.id)
    });

    let html = '';
    if (isShopping(list)) {
      const sug = suggestionsFor(list, items);
      if (sug.length) {
        html += `<div class="nt-suggest">
          <div class="nt-suggest-label">Schnell hinzufügen</div>
          <div class="chips scroll">${sug.map((s) => `<button type="button" class="chip nt-chip" data-act="suggest" data-text="${esc(s.text)}">${icon('plus')}${esc(s.text)}</button>`).join('')}</div>
        </div>`;
      }
    }

    if (!items.length) {
      html += emptyChecklistHTML(list);
    } else {
      if (open.length && (anyDue || byDue)) {
        html += `<div class="nt-sortbar">
          <span class="nt-sortbar-label">Sortierung</span>
          <div class="segmented sm" role="radiogroup" aria-label="Sortierung">
            <button type="button" role="radio" data-act="sort" data-mode="added" class="${byDue ? '' : 'active'}" aria-checked="${!byDue}">Hinzugefügt</button>
            <button type="button" role="radio" data-act="sort" data-mode="due" class="${byDue ? 'active' : ''}" aria-checked="${byDue}">Fälligkeit</button>
          </div>
        </div>`;
      }
      html += open.length
        ? `<div class="list nt-items">${open.map((n) => itemHTML(n, opts(n))).join('')}</div>`
        : `<div class="nt-alldone">${icon('circle-check')}<span>Alles erledigt</span></div>`;
      if (done.length) {
        const collapsed = Boolean(list.doneCollapsed);
        html += `<section class="section nt-done">
          <div class="section-head">
            <button type="button" class="nt-done-toggle" data-act="toggle-done" aria-expanded="${!collapsed}">
              ${icon(collapsed ? 'chevron-right' : 'chevron-down', { size: 18 })}<span>Erledigt</span><span class="badge">${done.length}</span>
            </button>
            <button type="button" class="nt-clear-done" data-act="clear-done">Erledigte löschen</button>
          </div>
          ${collapsed ? '' : `<div class="list nt-items">${done.map((n) => itemHTML(n, opts(n))).join('')}</div>`}
        </section>`;
      }
    }

    swipe.reset();
    content.innerHTML = html;
    arrived.clear();
  };
  const sched = createScheduler(render);

  const commitToggle = (itemId) => {
    const p = pending.get(itemId);
    if (!p) return;
    clearTimeout(p.timer);
    pending.delete(itemId);
    if (!store.get('notes', itemId)) return;
    arrived.add(itemId);
    store.update('notes', itemId, p.target ? { done: true, doneAt: Date.now() } : { done: false, doneAt: null });
    syncPantry(itemId, p.target);
  };

  const toggle = (itemId, itemEl) => {
    if (!itemId || pending.has(itemId)) return;
    const item = store.get('notes', itemId);
    if (!item) return;
    const target = !item.done;
    haptic(target ? 12 : 8);
    const timer = setTimeout(() => commitToggle(itemId), CHECK_ANIM_MS);
    pending.set(itemId, { target, timer });
    if (itemEl) {
      const check = itemEl.querySelector('.check');
      if (check) {
        check.classList.toggle('on', target);
        check.setAttribute('aria-checked', String(target));
      }
      itemEl.classList.add(target ? 'nt-checking' : 'nt-unchecking');
    }
  };

  const flashItem = (itemId) => {
    const el = Array.from(content.querySelectorAll('.nt-item')).find((n) => n.dataset.id === itemId);
    if (!el) return;
    el.classList.remove('nt-flash');
    void el.offsetWidth;
    el.classList.add('nt-flash');
    el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    setTimeout(() => el.classList.remove('nt-flash'), 1000);
  };

  /**
   * Fügt einen Eintrag hinzu (Duplikate werden erkannt, Erledigte wieder geöffnet).
   * due (optional) setzt bzw. aktualisiert die Fälligkeit. → true bei Erfolg
   */
  const addItem = (raw, due = '') => {
    const text = cleanText(raw);
    if (!text) return false;
    const key = normKey(text);
    const items = itemsOf(listId);
    const openDup = items.find((n) => !n.done && normKey(n.text) === key);
    if (openDup) {
      if (due && due !== dueOf(openDup)) {
        store.update('notes', openDup.id, { due });
        flashItem(openDup.id);
        toast(`„${shorten(text, 28)}“ jetzt fällig: ${dueShort(due)}`);
        return true;
      }
      flashItem(openDup.id);
      haptic(20);
      toast(`„${shorten(text, 32)}“ steht schon auf der Liste`);
      return false;
    }
    const doneDup = items.find((n) => n.done && normKey(n.text) === key);
    if (doneDup) {
      if (pending.has(doneDup.id)) {
        clearTimeout(pending.get(doneDup.id).timer);
        pending.delete(doneDup.id);
      }
      store.update('notes', doneDup.id, { done: false, doneAt: null, openedAt: Date.now(), due: due || '', stock: null, need: null, auto: '' });
    } else {
      store.add('notes', { list: listId, text, done: false, note: '', pinned: false, due: due || '' });
    }
    recordHistory(listId, text);
    return true;
  };

  /** Mehrzeiliger Text → mehrere Einträge; parse:true erkennt Fälligkeiten am Zeilenende. */
  const addFromText = (raw, { parse = true } = {}) => {
    const parts = String(raw ?? '').split(/\r?\n/).map((s) => cleanText(s)).filter(Boolean);
    let added = 0;
    parts.forEach((p) => {
      const parsed = parse ? parseDueSuffix(p) : null;
      if (parsed ? addItem(parsed.text, parsed.due) : addItem(p)) added++;
    });
    if (added) haptic();
    if (added > 1) toast(`${added} Einträge hinzugefügt`, { type: 'success' });
    return added;
  };

  const resetInput = () => {
    input.value = '';
    addBtn.disabled = true;
    skipDue = false;
    updateHint();
  };

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (input.value.trim()) addFromText(input.value, { parse: !skipDue });
    resetInput();
    // Nach Enter/Hinzufügen bleibt das Feld aktiv – schnelles Weitertippen (Nutzeraktion, kein Auto-Fokus).
    input.focus();
  });
  input.addEventListener('input', () => {
    addBtn.disabled = !input.value.trim();
    if (!input.value.trim()) skipDue = false;
    updateHint();
  });
  input.addEventListener('paste', (e) => {
    const data = e.clipboardData ? e.clipboardData.getData('text') : '';
    if (!data || !/\r?\n/.test(data.trim())) return;
    e.preventDefault();
    addFromText(data);
    resetInput();
  });
  // Fokus (und damit die Tastatur) beim Tippen auf Button/Chips/Hinweis behalten.
  const keepFocus = (e) => e.preventDefault();
  addBtn.addEventListener('mousedown', keepFocus);
  hintEl.addEventListener('mousedown', keepFocus);
  const offMouse = on(content, 'mousedown', '[data-act="suggest"]', keepFocus);

  const offClick = on(root, 'click', '[data-act]', (e, el) => {
    const act = el.dataset.act;
    const itemEl = el.closest('.nt-item');
    const itemId = itemEl ? itemEl.dataset.id : null;
    switch (act) {
      case 'toggle':
        toggle(itemId, itemEl);
        break;
      case 'edit':
        if (pending.has(itemId)) commitToggle(itemId);
        editItem(itemId);
        break;
      case 'delete-item':
        if (pending.has(itemId)) {
          clearTimeout(pending.get(itemId).timer);
          pending.delete(itemId);
        }
        deleteItem(itemId);
        break;
      case 'suggest':
        if (addItem(el.dataset.text || '')) haptic();
        break;
      case 'toggle-done': {
        const list = store.get('noteLists', listId);
        if (list) store.update('noteLists', listId, { doneCollapsed: !list.doneCollapsed });
        break;
      }
      case 'clear-done':
        clearDone(listId);
        break;
      case 'list-menu':
        openListMenu(listId, { inside: true, onDeleted: leave });
        break;
      case 'skip-due':
        skipDue = true;
        updateHint();
        break;
      case 'use-due':
        skipDue = false;
        updateHint();
        break;
      case 'sort': {
        const list = store.get('noteLists', listId);
        const want = el.dataset.mode === 'due';
        if (list && Boolean(list.sortDue) !== want) {
          haptic();
          store.update('noteLists', listId, { sortDue: want });
        }
        break;
      }
      default:
        break;
    }
  });

  const unsubs = [store.subscribe('noteLists', sched.schedule), store.subscribe('notes', sched.schedule)];
  render();
  // ?new=1 (Schnellaktion): Eingabefeld nur hervorheben – kein Auto-Fokus, damit keine Tastatur aufspringt.
  let attnTimer = null;
  if (autoAdd) {
    addField.classList.add('nt-attn');
    attnTimer = setTimeout(() => { attnTimer = null; addField.classList.remove('nt-attn'); }, 1600);
  }

  return () => {
    if (attnTimer) clearTimeout(attnTimer);
    sched.stop();
    offClick();
    offMouse();
    swipe.destroy();
    unsubs.forEach((u) => u());
    // Laufende Abhak-Animationen sofort übernehmen, damit nichts verloren geht.
    Array.from(pending.keys()).forEach((id) => commitToggle(id));
  };
}

// ---------- Notizen-Liste ----------

function mountNotes(root, initialList, { autoAdd = false } = {}) {
  const listId = initialList.id;
  let leaving = false;

  root.innerHTML = `
    <header class="view-header">
      <a class="vh-back" href="#notes">${icon('chevron-left')}<span>Notizen</span></a>
      <h1 class="vh-title nt-title"></h1>
      <div class="vh-sub nt-sub"></div>
      <div class="vh-actions">
        <button type="button" class="icon-btn" data-act="list-menu" aria-label="Listenoptionen">${icon('more')}</button>
      </div>
    </header>
    <div class="view-body"><div class="nt-content nt-notes-body"></div></div>
    <button type="button" class="fab" data-act="new-note" aria-label="Neue Notiz">${icon('plus')}</button>`;

  const titleEl = root.querySelector('.nt-title');
  const subEl = root.querySelector('.nt-sub');
  const content = root.querySelector('.nt-content');

  const leave = () => {
    if (leaving) return;
    leaving = true;
    navigate('notes', null, { replace: true });
  };

  const render = () => {
    if (leaving) return;
    const list = store.get('noteLists', listId);
    if (!list) { leave(); return; }
    if (list.kind !== 'notes') {
      leaving = true;
      navigate('notes', { list: listId }, { replace: true });
      return;
    }
    titleEl.textContent = list.name;
    document.title = `${list.name} · Life`;
    const notes = sortNotes(itemsOf(listId));
    subEl.textContent = listMeta(list, notes);

    if (!notes.length) {
      content.innerHTML = emptyHTML({
        iconName: list.icon || 'note',
        title: 'Noch keine Notizen',
        text: 'Halte Gedanken, Ideen oder Pläne fest. Die erste Zeile wird zum Titel.',
        action: `<button type="button" class="btn primary" data-act="new-note">${icon('plus')}Neue Notiz</button>`
      });
      return;
    }
    const pinned = notes.filter((n) => n.pinned);
    const rest = notes.filter((n) => !n.pinned);
    const grid = (arr) => `<div class="nt-ngrid">${arr.map(noteCardHTML).join('')}</div>`;
    if (pinned.length && rest.length) {
      content.innerHTML = `
        <section class="section"><div class="section-head"><h2 class="section-title">Angeheftet</h2></div>${grid(pinned)}</section>
        <section class="section"><div class="section-head"><h2 class="section-title">Weitere</h2></div>${grid(rest)}</section>`;
    } else {
      content.innerHTML = grid(notes);
    }
  };
  const sched = createScheduler(render);

  const offClick = on(root, 'click', '[data-act]', (e, el) => {
    switch (el.dataset.act) {
      case 'new-note':
        haptic();
        openNoteEditor({ listId });
        break;
      case 'open-note':
        openNoteEditor({ listId, noteId: el.dataset.id });
        break;
      case 'list-menu':
        openListMenu(listId, { inside: true, onDeleted: leave });
        break;
      default:
        break;
    }
  });

  const unsubs = [store.subscribe('noteLists', sched.schedule), store.subscribe('notes', sched.schedule)];
  render();
  let autoTimer = autoAdd ? setTimeout(() => { autoTimer = null; openNoteEditor({ listId }); }, 0) : null;

  return () => {
    if (autoTimer) clearTimeout(autoTimer);
    sched.stop();
    offClick();
    unsubs.forEach((u) => u());
  };
}

// ---------- Kosten (z. B. ein Urlaub) ----------
// Liste kind 'costs', Einträge in notes: { list, text, amount (€), date, note }. Negativ = Geld zurück.

const costDate = (n) => (isValidISO(n.date) ? n.date : isoFromTs(n.createdAt || Date.now()));

function sortCosts(items) {
  return items.slice().sort((a, b) => costDate(b).localeCompare(costDate(a)) || numOr0(b.createdAt) - numOr0(a.createdAt));
}

/** „Hotel 120“ → { text: 'Hotel', amount: 120 }; ein eigener Betrag geht vor */
export function parseCost(text, amount) {
  const own = fmt.parse(String(amount ?? '').replace(/€/g, ''));
  const s = cleanText(text);
  if (own !== null) return { text: s, amount: Math.round(own * 100) / 100 };
  const m = /^(.*?)\s*(-?\d[\d.]*(?:,\d{1,2})?)\s*(?:€|eur|euro)?$/i.exec(s);
  const v = m && m[1] ? fmt.parse(m[2]) : null;
  return v === null ? { text: s, amount: null } : { text: m[1].trim(), amount: Math.round(v * 100) / 100 };
}

function costRowHTML(n, terms = null) {
  return `<button type="button" class="list-item tappable nt-cost" data-act="cost-edit" data-id="${esc(n.id)}">
    <span class="li-main">
      <span class="li-title wrap">${highlight(n.text || 'Ausgabe', terms)}</span>
      ${terms || n.note ? `<span class="li-sub wrap">${[terms ? esc(fmtDate(costDate(n), 'medium')) : '', n.note ? highlight(n.note, terms) : ''].filter(Boolean).join(' · ')}</span>` : ''}
    </span>
    <span class="li-end num nt-cost-v">${esc(EUR.format(numOr0(n.amount)))}</span>
  </button>`;
}

async function editCost(id) {
  const n = id ? store.get('notes', id) : null;
  if (!n) return;
  const v = await formSheet({
    title: 'Ausgabe bearbeiten',
    fields: [
      { name: 'text', label: 'Wofür', type: 'text', value: n.text, required: true, maxlength: 120 },
      { name: 'amount', label: 'Betrag in €', type: 'number', value: n.amount, required: true, half: true },
      { name: 'date', label: 'Datum', type: 'date', value: costDate(n), half: true },
      { name: 'note', label: 'Notiz', type: 'text', value: n.note || '', maxlength: 200 }
    ],
    onDelete: true
  });
  if (!v) return;
  if (v.__delete) { deleteItem(id); return; }
  store.update('notes', id, { text: v.text, amount: Math.round(numOr0(v.amount) * 100) / 100, date: isValidISO(v.date) ? v.date : costDate(n), note: v.note || '' });
}

function mountCosts(root, initialList) {
  const listId = initialList.id;
  let leaving = false;
  root.innerHTML = `
    <header class="view-header nt-head">
      <a class="vh-back" href="#notes">${icon('chevron-left')}<span>Notizen</span></a>
      <h1 class="vh-title nt-title"></h1>
      <div class="vh-sub nt-sub"></div>
      <div class="vh-actions">
        <button type="button" class="icon-btn" data-act="list-menu" aria-label="Listenoptionen">${icon('more')}</button>
      </div>
      <form class="nt-addbar nt-costbar" novalidate autocomplete="off">
        <label class="nt-addfield">${icon('plus')}<input class="nt-addinput" name="text" type="text" placeholder="Wofür?" aria-label="Wofür" enterkeyhint="next" autocomplete="off" autocapitalize="sentences" maxlength="120"></label>
        <input class="nt-addinput nt-cost-in num" name="amount" type="text" inputmode="decimal" placeholder="0,00 €" aria-label="Betrag in Euro" enterkeyhint="done" autocomplete="off" maxlength="12">
        <button type="submit" class="icon-btn primary nt-addbtn" aria-label="Hinzufügen">${icon('arrow-up')}</button>
      </form>
    </header>
    <div class="view-body"><div class="nt-content"></div></div>`;
  const content = root.querySelector('.nt-content');
  const form = root.querySelector('.nt-costbar');
  const leave = () => {
    if (leaving) return;
    leaving = true;
    navigate('notes', null, { replace: true });
  };

  const render = () => {
    if (leaving) return;
    const list = store.get('noteLists', listId);
    if (!list) { leave(); return; }
    if (list.kind !== 'costs') { leaving = true; navigate('notes', { list: listId }, { replace: true }); return; }
    root.querySelector('.nt-title').textContent = list.name;
    document.title = `${list.name} · Life`;
    const items = sortCosts(itemsOf(listId));
    root.querySelector('.nt-sub').textContent = items.length ? plural(items.length, 'Ausgabe', 'Ausgaben') : 'Noch leer';
    if (!items.length) {
      content.innerHTML = emptyHTML({
        iconName: list.icon || 'receipt', title: 'Noch keine Ausgaben',
        text: 'Trag oben ein, wofür du bezahlt hast und wie viel. Die Summe rechnet sich von selbst.'
      });
      return;
    }
    const total = costTotal(items);
    const dates = [...new Set(items.map(costDate))].sort();
    const span = daysBetween(dates[0], dates[dates.length - 1]) + 1;
    const top = items.reduce((a, b) => (numOr0(b.amount) > numOr0(a.amount) ? b : a));
    content.innerHTML = `
      <section class="card pad nt-cost-sum">
        <span class="small muted">Insgesamt bezahlt</span>
        <span class="nt-cost-total num">${esc(EUR.format(total))}</span>
        ${items.length > 1 ? `<div class="nt-cost-facts">
          ${span > 1 ? `<span><span class="muted">Ø pro Tag (${span} Tage)</span><b class="num">${esc(EUR.format(total / span))}</b></span>` : ''}
          <span><span class="muted">Größter Posten</span><b class="ellipsis">${esc(`${shorten(top.text, 24)} ${EUR.format(numOr0(top.amount))}`)}</b></span>
        </div>` : ''}
      </section>
      ${dates.slice().reverse().map((d) => {
    const day = items.filter((n) => costDate(n) === d);
    return `<section class="nt-cost-day">
          <div class="nt-cost-dayhead"><span>${esc(`${weekdayShort(d)}, ${fmtDate(d, d.slice(0, 4) === todayISO().slice(0, 4) ? 'short' : 'numeric')}`)}</span>${day.length > 1 ? `<span class="num">${esc(EUR.format(costTotal(day)))}</span>` : ''}</div>
          <div class="list">${day.map((n) => costRowHTML(n)).join('')}</div>
        </section>`;
  }).join('')}`;
  };
  const sched = createScheduler(render);

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const c = parseCost(form.text.value, form.amount.value);
    if (!c.text && c.amount === null) return;
    if (c.amount === null) { form.amount.focus(); toast('Wie viel hast du bezahlt?'); return; }
    store.add('notes', { list: listId, text: c.text || 'Ausgabe', amount: c.amount, date: todayISO(), note: '', done: false, pinned: false, due: '' });
    haptic();
    form.reset();
    form.text.focus();
  });
  const offClick = on(root, 'click', '[data-act]', (e, el) => {
    if (el.dataset.act === 'cost-edit') editCost(el.dataset.id);
    else if (el.dataset.act === 'list-menu') openListMenu(listId, { inside: true, onDeleted: leave });
  });
  const unsubs = [store.subscribe('noteLists', sched.schedule), store.subscribe('notes', sched.schedule)];
  render();
  return () => {
    sched.stop();
    offClick();
    unsubs.forEach((u) => u());
  };
}

// ---------- View ----------

export default {
  id: 'notes',
  title: 'Notizen',
  mount(root, params) {
    const listId = params && typeof params.get === 'function' ? params.get('list') : null;
    const list = listId ? store.get('noteLists', listId) : null;
    if (list) {
      // ?new=1 (z. B. Schnellaktion auf Home): Notiz-Editor öffnen bzw. Eingabefeld hervorheben (ohne Auto-Fokus).
      // Parameter danach still aus der URL entfernen, damit Zurück/Neuladen nicht erneut auslöst.
      const autoAdd = params.get('new') === '1';
      if (autoAdd && typeof history !== 'undefined' && typeof history.replaceState === 'function') {
        history.replaceState(history.state, '', buildHash('notes', { list: list.id }));
      }
      if (list.kind === 'costs') return mountCosts(root, list);
      return list.kind === 'notes' ? mountNotes(root, list, { autoAdd }) : mountChecklist(root, list, { autoAdd });
    }
    const cleanup = mountOverview(root);
    if (listId) {
      toast('Diese Liste gibt es nicht mehr.');
      // Veralteten Parameter still entfernen, damit Neuladen nicht erneut die Meldung zeigt.
      if (typeof history !== 'undefined' && typeof history.replaceState === 'function') {
        history.replaceState(history.state, '', buildHash('notes'));
      }
    }
    return cleanup;
  }
};
