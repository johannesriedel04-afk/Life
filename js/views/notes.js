// Notizen: Listen-Übersicht mit globaler Suche, Checklisten (schnelles Hinzufügen, Abhaken,
// Swipe-to-delete, Vorschläge) und freie Notizen mit Vollbild-Editor.

import { store } from '../core/store.js';
import { esc, on, openSheet, confirmDialog, toast, formSheet, actionSheet, navigate, buildHash, debounce, haptic } from '../core/ui.js';
import { icon } from '../core/icons.js';
import { todayISO, isoFromTs, daysBetween, fmtDate, weekdayLong } from '../core/date.js';

const LIST_ICONS = ['cart', 'check-square', 'film', 'gift', 'note', 'star', 'heart', 'book', 'list', 'sparkles', 'map-pin'];
const ICON_LABELS = {
  cart: 'Einkaufswagen',
  check: 'Haken',
  'check-square': 'Abhak-Kästchen',
  film: 'Film',
  gift: 'Geschenk',
  note: 'Notiz',
  star: 'Stern',
  heart: 'Herz',
  book: 'Buch',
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

function sortOpen(items) {
  return items.slice().sort((a, b) =>
    (Number(Boolean(b.pinned)) - Number(Boolean(a.pinned))) || (openTs(a) - openTs(b)));
}

function sortDone(items) {
  return items.slice().sort((a, b) => doneTs(b) - doneTs(a));
}

function sortNotes(items) {
  return items.slice().sort((a, b) =>
    (Number(Boolean(b.pinned)) - Number(Boolean(a.pinned))) || (numOr0(b.updatedAt) - numOr0(a.updatedAt)));
}

function isShopping(list) {
  return Boolean(list) && list.kind !== 'notes' && (list.id === SHOPPING_ID || list.icon === 'cart');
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
  const open = items.filter((n) => !n.done).length;
  const done = items.length - open;
  if (open) return `${open} offen${done ? ` · ${done} erledigt` : ''}`;
  return done ? 'Alles erledigt' : 'Noch leer';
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
  return `<div class="${cls.join(' ')}" data-id="${esc(n.id)}">
    <button type="button" class="nt-del" data-act="delete-item" tabindex="-1" aria-hidden="true">${icon('trash', { size: 20 })}<span>Löschen</span></button>
    <div class="nt-row">
      <button type="button" class="check${on ? ' on' : ''}" role="checkbox" aria-checked="${on}" data-act="toggle" aria-label="${esc(shorten(n.text, 60))}: ${on ? 'wieder öffnen' : 'abhaken'}"></button>
      <button type="button" class="li-main nt-main" data-act="edit" aria-label="${esc(shorten(n.text, 60))} bearbeiten">
        <span class="li-title wrap">${highlight(n.text, terms)}</span>
        ${noteText ? `<span class="li-sub wrap nt-note">${highlight(noteText, terms)}</span>` : ''}
      </button>
      <span class="li-end">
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

function listCardHTML(list, items) {
  const isNotes = list.kind === 'notes';
  let preview = [];
  let more = 0;
  if (isNotes) {
    const sorted = sortNotes(items);
    preview = sorted.slice(0, PREVIEW_MAX).map((n) => noteTitle(n.text));
    more = sorted.length - preview.length;
  } else {
    const open = sortOpen(items.filter((n) => !n.done));
    preview = open.slice(0, PREVIEW_MAX).map((n) => n.text);
    more = open.length - preview.length;
  }
  const rows = preview.map((p) => `<span class="nt-preview-row">${isNotes ? icon('note', { size: 14 }) : '<span class="nt-bullet" aria-hidden="true"></span>'}<span class="ellipsis">${esc(p)}</span></span>`).join('');
  return `<div class="card nt-lcard">
    <button type="button" class="nt-lcard-main" data-act="open-list" data-id="${esc(list.id)}">
      <span class="nt-lcard-head">
        <span class="li-icon nt-licon">${icon(list.icon)}</span>
        <span class="nt-lcard-text">
          <span class="nt-lcard-name">${esc(list.name)}</span>
          <span class="nt-lcard-meta">${esc(listMeta(list, items))}</span>
        </span>
      </span>
      ${rows ? `<span class="nt-preview">${rows}${more > 0 ? `<span class="nt-preview-more">+ ${more} weitere</span>` : ''}</span>` : ''}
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

function setDone(itemId, done) {
  const cur = itemId ? store.get('notes', itemId) : null;
  if (!cur) return;
  haptic();
  store.update('notes', itemId, done ? { done: true, doneAt: Date.now() } : { done: false, doneAt: null });
}

async function editItem(itemId) {
  const item = itemId ? store.get('notes', itemId) : null;
  if (!item) return;
  const list = store.get('noteLists', item.list);
  const res = await formSheet({
    title: 'Eintrag bearbeiten',
    fields: [
      { name: 'text', label: 'Eintrag', type: 'text', value: item.text || '', required: true, maxlength: MAX_TEXT },
      { name: 'note', label: 'Notiz', type: 'textarea', value: item.note || '', placeholder: notePlaceholder(list), rows: 3, maxlength: MAX_NOTE },
      { name: 'pinned', label: 'Oben anheften', type: 'checkbox', value: Boolean(item.pinned) }
    ],
    onDelete: true
  });
  if (!res) return;
  if (res.__delete) {
    deleteItem(itemId);
    return;
  }
  const current = store.get('notes', itemId);
  if (!current) {
    toast('Der Eintrag wurde inzwischen gelöscht.');
    return;
  }
  store.update('notes', itemId, {
    text: cleanText(res.text) || current.text,
    note: String(res.note || '').trim().slice(0, MAX_NOTE),
    pinned: Boolean(res.pinned)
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
  const removed = done.map((n) => store.remove('notes', n.id)).filter(Boolean);
  haptic();
  toast(removed.length === 1 ? '1 Eintrag gelöscht' : `${removed.length} Einträge gelöscht`, {
    actionText: 'Rückgängig',
    onAction: () => removed.forEach((n) => store.restore('notes', n))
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
  const removedItems = items.map((n) => store.remove('notes', n.id)).filter(Boolean);
  const removedList = store.remove('noteLists', listId);
  haptic();
  toast(`„${shorten(list.name, 28)}“ gelöscht`, {
    actionText: 'Rückgängig',
    onAction: () => {
      if (removedList) store.restore('noteLists', removedList);
      removedItems.forEach((n) => store.restore('notes', n));
    }
  });
  return true;
}

function moveList(listId, dir) {
  const lists = getLists();
  const i = lists.findIndex((l) => l.id === listId);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= lists.length) return;
  [lists[i], lists[j]] = [lists[j], lists[i]];
  lists.forEach((l, idx) => {
    if (numOr0(l.order) !== idx || l.order === undefined) store.update('noteLists', l.id, { order: idx });
  });
  haptic();
}

/** Formular für neue/bestehende Liste → Promise<{name, icon, kind}|null> */
function listFormSheet(existing) {
  return new Promise((resolve) => {
    let result = null;
    const kindLocked = Boolean(existing) && itemsOf(existing.id).length > 0;
    let selIcon = existing && existing.icon ? existing.icon : 'list';
    let kind = existing && existing.kind === 'notes' ? 'notes' : 'checklist';
    const icons = LIST_ICONS.includes(selIcon) ? LIST_ICONS : [selIcon, ...LIST_ICONS];
    const uid = `ntf-${store.uid()}`;
    const kindHint = () => {
      if (kindLocked) return 'Der Typ lässt sich nur bei leeren Listen ändern.';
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
          ${[['checklist', 'Checkliste'], ['notes', 'Notizen']].map(([v, l]) => `<button type="button" role="radio" data-kind="${v}" class="${kind === v ? 'active' : ''}" aria-checked="${kind === v}"${kindLocked ? ' disabled' : ''}>${l}</button>`).join('')}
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
      autofocus: existing ? null : 'input.input',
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
        input.focus();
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

async function createList() {
  const res = await listFormSheet(null);
  if (!res) return;
  const lists = getLists();
  const order = lists.length ? Math.max(...lists.map((l) => numOr0(l.order))) + 1 : 0;
  const created = store.add('noteLists', { name: res.name, icon: res.icon, kind: res.kind, order });
  haptic();
  navigate('notes', { list: created.id });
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
  const items = itemsOf(list.id);
  if (list.kind === 'notes') {
    const body = sortNotes(items).map((n) => String(n.text || '').trim()).filter(Boolean).join('\n\n———\n\n');
    return `${list.name}\n\n${body}`;
  }
  const open = sortOpen(items.filter((n) => !n.done));
  const line = (n) => `• ${n.text}${n.note ? ` (${cleanText(n.note, MAX_NOTE)})` : ''}`;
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
  const sheet = openSheet({
    title: list.name,
    body: `<textarea class="textarea" readonly rows="10" aria-label="Liste als Text">${esc(text)}</textarea>
      <p class="small muted mt-2">Markiere den Text und kopiere ihn.</p>`
  });
  const ta = sheet.body.querySelector('textarea');
  try { ta.focus({ preventScroll: true }); ta.select(); } catch (e) { /* ignorieren */ }
}

/** '…'-Menü einer Liste. inside: true innerhalb der Liste, false in der Übersicht. */
async function openListMenu(listId, { inside = false, onDeleted = null } = {}) {
  const list = store.get('noteLists', listId);
  if (!list) return;
  const lists = getLists();
  const idx = lists.findIndex((l) => l.id === listId);
  const items = itemsOf(listId);
  const isCheck = list.kind !== 'notes';
  const doneCount = items.filter((n) => n.done).length;
  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  const actions = [{ label: 'Liste bearbeiten', sub: 'Name, Symbol und Typ', value: 'edit', icon: icon('edit') }];
  if (inside) {
    if (isCheck) {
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
  actions.push({ label: 'Liste löschen', value: 'delete', icon: icon('trash'), danger: true });

  const choice = await actionSheet({ title: list.name, actions });
  switch (choice) {
    case 'edit': editList(listId); break;
    case 'up': moveList(listId, -1); break;
    case 'down': moveList(listId, 1); break;
    case 'clear-done': clearDone(listId); break;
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
    autofocus: original ? null : '.nt-editor',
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
    const sorted = l.kind === 'notes'
      ? sortNotes(hits)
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
  const checkIds = new Set(lists.filter((l) => l.kind !== 'notes').map((l) => l.id));
  const open = store.where('notes', (n) => !n.done && checkIds.has(n.list)).length;
  return `${plural(lists.length, 'Liste', 'Listen')}${open ? ` · ${open} offen` : ''}`;
}

function mountOverview(root) {
  let query = '';
  root.innerHTML = `
    <header class="view-header">
      <h1 class="vh-title">Notizen</h1>
      <div class="vh-sub nt-sub"></div>
      <div class="vh-actions">
        <button type="button" class="icon-btn" data-act="new-list" aria-label="Neue Liste">${icon('plus')}</button>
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
  const content = root.querySelector('.nt-content');
  const sub = root.querySelector('.nt-sub');

  const render = () => {
    const lists = getLists();
    sub.textContent = overviewSub(lists);
    content.innerHTML = query.trim() ? searchHTML(query) : overviewHTML(lists);
  };
  const sched = createScheduler(render);

  const setQuery = (q) => {
    query = q;
    clearBtn.classList.toggle('hidden', !q);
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
  root.querySelector('.nt-searchform').addEventListener('submit', (e) => {
    e.preventDefault();
    input.blur();
  });

  const offClick = on(root, 'click', '[data-act]', (e, el) => {
    const act = el.dataset.act;
    const itemEl = el.closest('.nt-item');
    const itemId = itemEl ? itemEl.dataset.id : null;
    switch (act) {
      case 'new-list':
        createList();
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
        input.focus();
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
    </header>
    <div class="view-body"><div class="nt-content"></div></div>`;

  const titleEl = root.querySelector('.nt-title');
  const subEl = root.querySelector('.nt-sub');
  const form = root.querySelector('.nt-addbar');
  const input = root.querySelector('.nt-addinput');
  const addBtn = root.querySelector('.nt-addbtn');
  const content = root.querySelector('.nt-content');

  const leave = () => {
    if (leaving) return;
    leaving = true;
    navigate('notes', null, { replace: true });
  };

  const swipe = setupSwipe(content, (id) => deleteItem(id));

  const render = () => {
    if (leaving) return;
    const list = store.get('noteLists', listId);
    if (!list) { leave(); return; }
    if (list.kind === 'notes') {
      leaving = true;
      navigate('notes', { list: listId }, { replace: true });
      return;
    }
    titleEl.textContent = list.name;
    document.title = `${list.name} · Life`;

    const items = itemsOf(listId);
    const open = sortOpen(items.filter((n) => !n.done));
    const done = sortDone(items.filter((n) => n.done));
    subEl.textContent = listMeta(list, items);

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

  /** Fügt einen Eintrag hinzu (Duplikate werden erkannt, Erledigte wieder geöffnet). → true bei Erfolg */
  const addItem = (raw) => {
    const text = cleanText(raw);
    if (!text) return false;
    const key = normKey(text);
    const items = itemsOf(listId);
    const openDup = items.find((n) => !n.done && normKey(n.text) === key);
    if (openDup) {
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
      store.update('notes', doneDup.id, { done: false, doneAt: null, openedAt: Date.now() });
    } else {
      store.add('notes', { list: listId, text, done: false, note: '', pinned: false });
    }
    recordHistory(listId, text);
    return true;
  };

  const addFromText = (raw) => {
    const parts = String(raw ?? '').split(/\r?\n/).map((s) => cleanText(s)).filter(Boolean);
    let added = 0;
    parts.forEach((p) => { if (addItem(p)) added++; });
    if (added) haptic();
    if (added > 1) toast(`${added} Einträge hinzugefügt`, { type: 'success' });
    return added;
  };

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (input.value.trim()) addFromText(input.value);
    input.value = '';
    addBtn.disabled = true;
    input.focus();
  });
  input.addEventListener('input', () => { addBtn.disabled = !input.value.trim(); });
  input.addEventListener('paste', (e) => {
    const data = e.clipboardData ? e.clipboardData.getData('text') : '';
    if (!data || !/\r?\n/.test(data.trim())) return;
    e.preventDefault();
    addFromText(data);
    input.value = '';
    addBtn.disabled = true;
  });
  // Fokus (und damit die Tastatur) beim Tippen auf Button/Chips behalten.
  const keepFocus = (e) => e.preventDefault();
  addBtn.addEventListener('mousedown', keepFocus);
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
      default:
        break;
    }
  });

  const unsubs = [store.subscribe('noteLists', sched.schedule), store.subscribe('notes', sched.schedule)];
  render();
  if (autoAdd) {
    try { input.focus({ preventScroll: true }); } catch (e) { /* ignorieren */ }
  }

  return () => {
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

// ---------- View ----------

export default {
  id: 'notes',
  title: 'Notizen',
  mount(root, params) {
    const listId = params && typeof params.get === 'function' ? params.get('list') : null;
    const list = listId ? store.get('noteLists', listId) : null;
    if (list) {
      // ?new=1 (z. B. Schnellaktion auf Home): sofort Notiz anlegen bzw. Eingabe fokussieren.
      // Parameter danach still aus der URL entfernen, damit Zurück/Neuladen nicht erneut auslöst.
      const autoAdd = params.get('new') === '1';
      if (autoAdd && typeof history !== 'undefined' && typeof history.replaceState === 'function') {
        history.replaceState(history.state, '', buildHash('notes', { list: list.id }));
      }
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
