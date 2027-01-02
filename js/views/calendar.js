// Kalender: Tag, Monat (endlos scrollbar), Journal (journal.js), Lernplan. Dazu die Feiertage in Bayern.
// Mehrtägige Termine, Wiederholung (jede Woche, alle zwei Wochen, jedes Jahr), Geburtstage, Klausuren (Deadlines),
// Trainings als echte Termine (source 'workout').
import { yearGridHtml } from '../components/yeargrid.js';
import { store } from '../core/store.js';
import { esc, on, openSheet, actionSheet, confirmDialog, toast, navigate, fmt, haptic, debounce, buildHash } from '../core/ui.js';
import { icon } from '../core/icons.js';
import {
  todayISO, isValidISO, addDays, addMonths, endOfMonth,
  daysBetween, rangeDays, weekdayShort, weekdayLong, weekdayIndexMon, fmtDate, timeToMin, minToTime, isoWeek,
  MONTHS, MONTHS_SHORT, WEEKDAYS_SHORT_MON
} from '../core/date.js';
import { holidayOn } from '../core/holidays.js';
import { journalViewHtml, openJournalSheet } from './journal.js';
import { openSleepSheet, NIGHTS_STEP } from './sleep.js';

// ---------- Konstanten ----------

/** Kategorien – dur = Standarddauer in Minuten für neue Termine. */
export const CATEGORIES = Object.freeze([
  { id: 'uni', label: 'Uni', icon: 'book', dur: 90 },
  { id: 'work', label: 'Arbeit', icon: 'briefcase', dur: 60 },
  { id: 'free', label: 'Freizeit', icon: 'sun', dur: 60 },
  { id: 'sport', label: 'Sport', icon: 'dumbbell', dur: 60 },
  { id: 'appt', label: 'Termin', icon: 'calendar', dur: 60 },
  { id: 'birthday', label: 'Geburtstag', icon: 'cake', dur: 60 },
  { id: 'exam', label: 'Klausur', icon: 'graduation-cap', dur: 120 },
  { id: 'other', label: 'Sonstiges', icon: 'circle', dur: 60 }
].map((c) => Object.freeze(c)));
const CAT_IDS = CATEGORIES.map((c) => c.id);
const CAT = Object.fromEntries(CATEGORIES.map((c) => [c.id, c]));
const SPECIAL_CATS = ['birthday', 'exam'];

const REPEATS = ['none', 'weekly', 'biweekly', 'yearly'];
const WEEK_STEP = { weekly: 7, biweekly: 14 };   // Tage zwischen zwei Terminen einer Serie
const MODES = ['day', 'month', 'year', 'journal', 'study'];   // 'year' hat keinen Reiter: Monat herauszoomen
const MODE_LABELS = { day: 'Tag', month: 'Monat', journal: 'Journal', study: 'Lernplan' };
const PAGE_MODES = ['journal', 'study'];   // eigene Seiten ohne Datums-Navigation im Kopf
const DEFAULT_MODE = 'month';
const JOURNAL_VIEWS = ['month', 'year', 'sleep'];

const DAY_START_H = 7;          // Standard-Sichtbereich 7–23 Uhr
const DAY_END_H = 23;
const HOUR_H = 60;              // px pro Stunde in der Tagesansicht
const MIN_BLOCK_MIN = 22;       // Mindesthöhe eines Blocks (in Minuten)
const LANES_MONTH = 3;          // Termin-Zeilen pro Woche in der Monatsansicht
const YEARS_AROUND = 30;        // Monatsliste: so viele Jahre vor/nach dem angesprungenen Monat
const MAX_SPAN = 366;           // max. Dauer eines Termins in Tagen (Ende − Start)
const MAX_RANGE_DAYS = 92;      // max. Tage pro Bereich beim Lernplan
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;
const NBSP = '\u00a0';

/** Fach-Farben (ohne Rot – das ist für Klausuren reserviert); funktionieren auf dunkel und hell. */
const SUBJ_COLORS = ['#5b9cff', '#f0a030', '#34c08a', '#a77bf3', '#ec5fa6', '#2fb7c9', '#cfae1f', '#ef7d4f', '#7fae3a', '#8f8ff7'];

let lastCat = 'uni';            // zuletzt gewählte (normale) Kategorie für neue Termine
let formSeq = 0;

// ---------- Hilfsfunktionen ----------

const pad = (n) => String(n).padStart(2, '0');
const validTime = (t) => TIME_RE.test(String(t ?? ''));
const ic = (name, size = 18, cls = '') => icon(name, { size, cls });

function nowMinutes() {
  const d = new Date();
  return d.getHours() * 60 + d.getMinutes();
}

function uniq(arr) {
  return Array.from(new Set(arr));
}

function isLeap(y) {
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}

function monthKey(iso) {
  return String(iso).slice(0, 7);
}

function monthOffset(key, n) {
  return monthKey(addMonths(`${key}-01`, n));
}

/** Spalte eines Tages in einer Woche (0 … 6) je nach Wochenstart. */
function colOf(iso, ws) {
  const mon = weekdayIndexMon(iso);
  return ws === 0 ? (mon + 1) % 7 : mon;
}

function weekdayHeads(ws) {
  return ws === 0 ? ['So', ...WEEKDAYS_SHORT_MON.slice(0, 6)] : WEEKDAYS_SHORT_MON.slice();
}

/** 'Heute, 18. Dezember' / 'Montag, 21. Dezember 2027' */
function dayTitle(day, today = todayISO()) {
  const rel = daysBetween(today, day);
  const head = rel === 0 ? 'Heute' : rel === 1 ? 'Morgen' : rel === -1 ? 'Gestern' : weekdayLong(day);
  const [y, m, d] = day.split('-').map(Number);
  return `${head}, ${d}. ${MONTHS[m - 1]}${String(y) !== today.slice(0, 4) ? ` ${y}` : ''}`;
}

/** 'Fr, 18.12.' */
function shortDay(day) {
  return `${weekdayShort(day)}, ${fmtDate(day, 'short')}`;
}

function countdownText(days) {
  if (days === 0) return 'heute';
  if (days === 1) return 'morgen';
  if (days === 2) return 'übermorgen';
  if (days === -1) return 'gestern';
  if (days < 0) return `vor ${-days} Tagen`;
  return `in ${days} Tagen`;
}

function countLabel(n) {
  if (!n) return 'Keine Termine';
  return n === 1 ? '1 Termin' : `${n} Termine`;
}

function hashStr(s) {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0;
  return h;
}

/** Normalisierter Schlüssel für Fächer (Duplikate, Farben). */
function subjectKey(s) {
  return String(s ?? '').toLowerCase().replace(/\s+/g, ' ').trim();
}

const EXAM_WORD_RE = /[-\s]?(?:klausur(?:en)?|prüfung(?:en)?|pruefung(?:en)?|examen|exam)\b/gi;

/** Kern eines Klausur-Titels ohne „Klausur/Prüfung“ (für Duplikat-Erkennung). */
function examCore(title) {
  return subjectKey(String(title ?? '').replace(EXAM_WORD_RE, ' '));
}

/** 'Analysis' → 'Analysis-Klausur', 'Lineare Algebra' → 'Klausur Lineare Algebra'. */
export function examLabel(title) {
  const t = String(title ?? '').trim();
  if (!t) return 'Klausur';
  if (/(klausur|prüfung|pruefung|examen|\bexam\b)/i.test(t)) return t;
  return /\s/.test(t) ? `Klausur ${t}` : `${t}-Klausur`;
}

function isWorkoutEv(it) {
  return Boolean(it) && it.source === 'workout' && it.workoutId !== undefined && it.workoutId !== null && String(it.workoutId) !== '';
}

function displayTitle(it) {
  return it.cat === 'exam' ? examLabel(it.title) : it.title;
}

// ---------- Termine: Normalisierung & Expansion ----------

/** Endminute (ohne/ungültiges Ende: +60 min, Ende ≤ Start: Mitternacht). */
function endMinOf(ev) {
  const s = timeToMin(ev.start);
  if (!validTime(ev.end)) return Math.min(s + 60, 1440);
  const e = timeToMin(ev.end);
  return e > s ? e : 1440;
}

function spanDays(ev) {
  return ev.endDate ? Math.min(Math.max(daysBetween(ev.date, ev.endDate), 0), MAX_SPAN) : 0;
}

/** Normalisiert einen gespeicherten Termin (robust gegen alte/kaputte Daten). */
function normEvent(e) {
  if (!e || typeof e !== 'object' || !isValidISO(e.date)) return null;
  const start = validTime(e.start) ? e.start : '';
  let end = validTime(e.end) ? e.end : '';
  const allDay = Boolean(e.allDay) || !start;
  let endDate = isValidISO(e.endDate) && e.endDate > e.date ? e.endDate : '';
  if (endDate && daysBetween(e.date, endDate) > MAX_SPAN) endDate = addDays(e.date, MAX_SPAN);
  // Zeitgebunden bis 00:00 am Folgetag = bis 23:59 am Vortag (keine leeren Segmente)
  if (endDate && !allDay && end === '00:00') {
    const prev = addDays(endDate, -1);
    endDate = prev > e.date ? prev : '';
    end = '23:59';
  }
  const by = Number(e.birthYear);
  return {
    ...e,
    title: String(e.title ?? '').trim() || 'Ohne Titel',
    cat: CAT_IDS.includes(e.cat) ? e.cat : 'other',
    start,
    end,
    endDate,
    allDay,
    repeat: REPEATS.includes(e.repeat) ? e.repeat : 'none',
    until: isValidISO(e.until) ? e.until : '',
    urgent: Boolean(e.urgent) && !SPECIAL_CATS.includes(e.cat),
    location: String(e.location ?? ''),
    note: String(e.note ?? ''),
    exceptions: Array.isArray(e.exceptions) ? e.exceptions.filter(isValidISO) : [],
    birthYear: Number.isInteger(by) && by >= 1900 && by <= 2200 ? by : null
  };
}

/** Dringende Termine sehen im Kalender aus wie Klausuren: rot. */
function isHot(it) {
  return it.cat === 'exam' || Boolean(it.urgent);
}

/** Kategorie, nach der sich die Farbe richtet (data-cat). */
function lookCat(it) {
  return isHot(it) ? 'exam' : it.cat;
}

function compareOcc(a, b) {
  if (a.date !== b.date) return a.date < b.date ? -1 : 1;
  if (a.allDay !== b.allDay) return a.allDay ? -1 : 1;
  if (a.allDay && a._multi !== b._multi) return a._multi ? -1 : 1;
  return timeToMin(a.start) - timeToMin(b.start)
    || endMinOf(a) - endMinOf(b)
    || a.title.localeCompare(b.title, 'de');
}

/** Startdaten einer Serie „jede Woche“ oder „alle zwei Wochen“ in [fromIso, toIso]. */
function weeklyDates(ev, fromIso, toIso) {
  const step = WEEK_STEP[ev.repeat];
  const out = [];
  let d = ev.date;
  if (d < fromIso) d = addDays(d, Math.ceil(daysBetween(d, fromIso) / step) * step);
  let guard = 0;
  while (d <= toIso && (!ev.until || d <= ev.until) && guard < 2000) {
    out.push(d);
    d = addDays(d, step);
    guard++;
  }
  return out;
}

/** Jahrestag im Jahr y (29.02. → 28.02. in Nicht-Schaltjahren). */
function yearlyDateIn(y, m, d) {
  if (m === 2 && d === 29 && !isLeap(y)) return `${String(y).padStart(4, '0')}-02-28`;
  return `${String(y).padStart(4, '0')}-${pad(m)}-${pad(d)}`;
}

/** Startdaten einer jährlichen Serie in [fromIso, toIso]. */
function yearlyDates(ev, fromIso, toIso) {
  const out = [];
  const [y0, m, d] = ev.date.split('-').map(Number);
  const yFrom = Math.max(y0, Number(fromIso.slice(0, 4)));
  const yTo = Number(toIso.slice(0, 4));
  for (let y = yFrom; y <= yTo && y - yFrom < 400; y++) {
    const iso = yearlyDateIn(y, m, d);
    if (iso < ev.date || iso < fromIso || iso > toIso) continue;
    if (ev.until && iso > ev.until) break;
    out.push(iso);
  }
  return out;
}

/** Alle Startdaten (Vorkommen) eines Termins in [fromIso, toIso] – ohne Ausnahmen. */
function occurrenceStarts(ev, fromIso, toIso) {
  if (fromIso > toIso) return [];
  if (WEEK_STEP[ev.repeat]) return weeklyDates(ev, fromIso, toIso);
  if (ev.repeat === 'yearly') return yearlyDates(ev, fromIso, toIso);
  return ev.date >= fromIso && ev.date <= toIso ? [ev.date] : [];
}

/** Tages-Segment eines (evtl. mehrtägigen) Vorkommens. */
function segmentOf(ev, s, e, d, span) {
  const idx = daysBetween(s, d);
  const base = {
    ...ev,
    date: d,
    seriesStart: ev.date,
    _occ: ev.repeat !== 'none',
    _spanStart: s,
    _spanEnd: e,
    _multi: span > 0,
    _day: idx + 1,
    _days: span + 1,
    _seg: 'single',
    _start: ev.start,
    _end: ev.end
  };
  if (ev.cat === 'birthday' && ev.birthYear) {
    const age = Number(s.slice(0, 4)) - ev.birthYear;
    if (age > 0) base._age = age;
  }
  if (!span) return base;
  const seg = idx === 0 ? 'start' : d === e ? 'end' : 'middle';
  base._seg = seg;
  if (ev.allDay) return base;
  if (seg === 'start') return { ...base, end: '23:59' };
  if (seg === 'end') {
    if (!validTime(ev.end)) return { ...base, allDay: true, start: '', end: '' };
    return { ...base, start: '00:00' };
  }
  return { ...base, allDay: true, start: '', end: '' };
}

/**
 * Expandiert alle Termine im Zeitraum (inklusiv): einfache, wiederkehrende und mehrtägige.
 * → [{ ...event, date: Tag des Vorkommens, seriesStart, _occ, _spanStart, _spanEnd, _multi, _day, _days, _seg,
 *      _start, _end (Originalzeiten), _age? (Geburtstag mit Jahr) }] sortiert nach Datum/Start.
 * Mehrtägige Termine liefern ein Objekt pro Tag. Zeitgebundene mehrtägige Termine:
 * 1. Tag start…'23:59', mittlere Tage allDay:true, letzter Tag '00:00'…end.
 * id bleibt die id des gespeicherten Events (bei Serien: die Serien-id). Ausnahmen (exceptions) beziehen
 * sich auf das Startdatum eines Vorkommens. Trainings-Termine (source 'workout') werden pro workoutId nur einmal geliefert.
 */
export function eventsBetween(fromIso, toIso) {
  if (!isValidISO(fromIso) || !isValidISO(toIso) || fromIso > toIso) return [];
  const raw = store.where('events', (e) => e && typeof e.date === 'string' && e.date <= toIso);
  const out = [];
  const seenWorkouts = new Set();
  raw.forEach((r) => {
    const ev = normEvent(r);
    if (!ev) return;
    if (ev.repeat === 'none' && ev.date < fromIso && (!ev.endDate || ev.endDate < fromIso)) return;
    if (isWorkoutEv(ev)) {
      const wid = String(ev.workoutId);
      if (seenWorkouts.has(wid)) return;
      seenWorkouts.add(wid);
    }
    const span = spanDays(ev);
    const ex = new Set(ev.exceptions);
    occurrenceStarts(ev, addDays(fromIso, -span), toIso).forEach((s) => {
      if (ex.has(s)) return;
      const e = span ? addDays(s, span) : s;
      if (e < fromIso) return;
      const segFrom = s < fromIso ? fromIso : s;
      const segTo = e > toIso ? toIso : e;
      rangeDays(segFrom, segTo).forEach((d) => out.push(segmentOf(ev, s, e, d, span)));
    });
  });
  return out.sort(compareOcc);
}

function normStudy(s) {
  return {
    ...s,
    subject: String(s.subject ?? '').trim(),
    note: String(s.note ?? ''),
    done: Boolean(s.done)
  };
}

function validStudy(s) {
  return Boolean(s) && typeof s.date === 'string' && isValidISO(s.date) && String(s.subject ?? '').trim() !== '';
}

/** Lernplan-Einträge im Zeitraum (inklusiv), sortiert nach Datum (innerhalb des Tages in Eintragsreihenfolge). */
export function studyBetween(fromIso, toIso) {
  if (!isValidISO(fromIso) || !isValidISO(toIso) || fromIso > toIso) return [];
  return store.where('studyPlan', (s) => validStudy(s) && s.date >= fromIso && s.date <= toIso)
    .map(normStudy)
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

function allStudy() {
  return store.where('studyPlan', validStudy)
    .map(normStudy)
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

/**
 * Klausuren (cat 'exam') im Zeitraum – ein Eintrag pro Vorkommen (bei mehrtägigen der erste Tag im Zeitraum).
 * Zusätzlich: label (z. B. 'Analysis-Klausur').
 */
export function examsBetween(fromIso, toIso) {
  const seen = new Set();
  return eventsBetween(fromIso, toIso).filter((e) => {
    if (e.cat !== 'exam') return false;
    const k = `${e.id}|${e._spanStart}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  }).map((e) => ({ ...e, label: examLabel(e.title) }));
}

/** Nächste Geburtstage ab heute (ein Eintrag pro Person), sortiert nach Datum. */
export function upcomingBirthdays(days = 366, fromIso = todayISO()) {
  const seen = new Set();
  return eventsBetween(fromIso, addDays(fromIso, Math.max(0, days))).filter((e) => {
    if (e.cat !== 'birthday' || seen.has(e.id)) return false;
    seen.add(e.id);
    return true;
  });
}

function examCountdown(ex, today) {
  const n = daysBetween(today, ex._spanStart || ex.date);
  const label = examLabel(ex.title);
  return n === 0 ? `${label} ist heute` : `${label} ${countdownText(n)}`;
}

// ---------- Fach-Farben ----------

let colorCache = { key: null, map: new Map(), fresh: false };

function subjectColorMap() {
  // Innerhalb eines synchronen Render-Durchlaufs nur einmal aus dem Store lesen.
  if (colorCache.fresh) return colorCache.map;
  colorCache.fresh = true;
  Promise.resolve().then(() => { colorCache.fresh = false; });
  const names = uniq(store.where('studyPlan', validStudy).map((s) => subjectKey(s.subject))).sort();
  const key = names.join('\n');
  if (key === colorCache.key) return colorCache.map;
  const used = new Set();
  const map = new Map();
  names.forEach((n) => {
    let i = hashStr(n) % SUBJ_COLORS.length;
    let tries = 0;
    while (used.has(i) && tries < SUBJ_COLORS.length) {
      i = (i + 1) % SUBJ_COLORS.length;
      tries++;
    }
    if (tries < SUBJ_COLORS.length) used.add(i);
    map.set(n, SUBJ_COLORS[i]);
  });
  colorCache.key = key;
  colorCache.map = map;
  return map;
}

/** Automatische Farbe eines Fachs (stabil, Kollisionen werden möglichst vermieden). */
export function subjectColor(subject) {
  const k = subjectKey(subject);
  return subjectColorMap().get(k) || SUBJ_COLORS[hashStr(k) % SUBJ_COLORS.length];
}

// ---------- Anzeige-Texte ----------

/** Zeit-Text eines Vorkommens (segmentbewusst). */
function timeText(it) {
  if (it._multi) {
    if (it._seg === 'start' && !it.allDay) return `ab ${it._start}`;
    if (it._seg === 'end' && !it.allDay) return `bis ${it._end}`;
    return 'Ganztägig';
  }
  if (it.allDay) return 'Ganztägig';
  const e = endMinOf(it);
  return `${it.start}–${e >= 1440 ? '24:00' : minToTime(e)}`;
}

/** '18. Dez. – 22. Dez.' bzw. mit Uhrzeiten. */
function multiRangeText(it) {
  const s = it._spanStart || it.date;
  const e = it._spanEnd || it.date;
  const timed = validTime(it._start) && validTime(it._end) && !(it._seg === 'middle' && !validTime(it._start));
  if (timed && !(it.allDay && it._seg !== 'middle')) {
    return `${fmtDate(s, 'medium')}, ${it._start} – ${fmtDate(e, 'medium')}, ${it._end}`;
  }
  return `${fmtDate(s, 'medium')} – ${fmtDate(e, 'medium')}`;
}

function weekdayRepeatHint(iso) {
  return isValidISO(iso) ? `Jeden ${weekdayLong(iso)}` : 'Jede Woche';
}

function biweeklyRepeatHint(iso) {
  return isValidISO(iso) ? `Alle zwei Wochen am ${weekdayLong(iso)}` : 'Alle zwei Wochen';
}

function yearlyRepeatHint(iso) {
  if (!isValidISO(iso)) return 'Jedes Jahr';
  const [, m, d] = iso.split('-').map(Number);
  return `Jedes Jahr am ${d}. ${MONTHS[m - 1]}`;
}

function repeatHint(repeat, iso) {
  if (repeat === 'weekly') return weekdayRepeatHint(iso);
  if (repeat === 'biweekly') return biweeklyRepeatHint(iso);
  if (repeat === 'yearly') return yearlyRepeatHint(iso);
  return '';
}

function isPast(it, today, nowMin) {
  if (it.date < today) return true;
  if (it.date > today || it.allDay) return false;
  return endMinOf(it) <= nowMin;
}

// ---------- Lernplan-Import (Text → Einträge) ----------

const WD_SRC = 'Montag|Dienstag|Mittwoch|Donnerstag|Freitag|Samstag|Sonntag|Mo|Di|Mi|Do|Fr|Sa|So';
const MONTH_SRC = 'Januar|Jänner|Jan|Jän|Februar|Feb|März|Mär|Maerz|Mrz|April|Apr|Mai|Juni|Jun|Juli|Jul|August|Aug|September|Sept|Sep|Oktober|Okt|November|Nov|Dezember|Dez';
const MONTH_LOOKUP = { jan: 1, 'jän': 1, feb: 2, 'mär': 3, mae: 3, mrz: 3, apr: 4, mai: 5, jun: 6, jul: 7, aug: 8, sep: 9, okt: 10, nov: 11, dez: 12 };
const DASH_SRC = '(?:-|–|—|bis)';
const EXAM_LINE_RE = /(klausur|prüfung|pruefung|examen|\bexam\b)/i;
const PRACTICE_RE = /(probe|alt|übungs|uebungs|test)\s*-?\s*klausur|klausur\s*-?\s*(vorbereitung|training|übung|uebung|lernen)|(prüfungs|pruefungs)\s*-?\s*vorbereitung/i;
const SKIP_SUBJECT_RE = /^(frei|pause|ruhetag|off|puffer|puffertag|kein lernen|-+|–+)$/i;
const EDGE_RE = /^[\s:;,|–—\-·•*>#.]+|[\s:;,|–—\-·•*]+$/g;

function monthFromName(name) {
  const k = String(name).toLowerCase();
  return MONTH_LOOKUP[k.slice(0, 3)] || 0;
}

function fullYear(y) {
  if (y === undefined || y === null || y === '') return null;
  const n = Number(y);
  if (!Number.isFinite(n)) return null;
  return n < 100 ? 2000 + n : n;
}

/** Jahr ergänzen: aktuelles Jahr, außer das Datum läge mehr als 60 Tage zurück → nächstes Jahr. */
function inferYear(m, d, today) {
  const y = Number(today.slice(0, 4));
  const iso = `${y}-${pad(m)}-${pad(d)}`;
  if (isValidISO(iso) && daysBetween(iso, today) > 60) return y + 1;
  if (!isValidISO(iso) && m === 2 && d === 29) {
    for (let k = 1; k <= 4; k++) if (isLeap(y + k)) return y + k;
  }
  return y;
}

function mkIso(y, m, d) {
  const iso = `${String(y).padStart(4, '0')}-${pad(m)}-${pad(d)}`;
  return isValidISO(iso) ? iso : '';
}

/** Findet alle Datumsangaben einer Zeile. → [{ start, end, a:{d,m,y}, b?:{d,m,y}, noDot }] */
function findDateTokens(line) {
  const found = [];
  const add = (start, end, tok) => found.push({ start, end, ...tok });
  const scan = (re, fn) => {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(line))) {
      const lead = m[1] !== undefined && /^(?:|[^\d.])$/.test(m[1]) ? m[1].length : 0;
      fn(m, m.index + lead, m.index + m[0].length);
      if (m[0].length === 0) re.lastIndex++;
    }
  };
  // ISO 2026-12-18
  scan(/()(\d{4})-(\d{1,2})-(\d{1,2})(?!\d)/g, (m, s, e) => add(s, e, { a: { y: +m[2], m: +m[3], d: +m[4] } }));
  // Bereich mit gemeinsamem Monat: 18.-20.12.(2026)
  scan(new RegExp(`(^|[^\\d.])(\\d{1,2})\\.?\\s*${DASH_SRC}\\s*(\\d{1,2})\\.(\\d{1,2})(?:\\.((?:\\d{4}|\\d{2})(?!\\d|:\\d))?)?(?!\\d|:\\d)(?!\\s*Uhr)`, 'gi'),
    (m, s, e) => add(s, e, { a: { d: +m[2], m: +m[4], y: fullYear(m[5]) }, b: { d: +m[3], m: +m[4], y: fullYear(m[5]) } }));
  // Bereich mit Monatsnamen: 18.–20. Dezember (2026)
  scan(new RegExp(`(^|[^\\d.])(\\d{1,2})\\.?\\s*${DASH_SRC}\\s*(\\d{1,2})\\.?\\s*(${MONTH_SRC})\\.?(?![a-zäöü])(?:\\s*(\\d{4}))?`, 'gi'),
    (m, s, e) => {
      const mo = monthFromName(m[4]);
      add(s, e, { a: { d: +m[2], m: mo, y: fullYear(m[5]) }, b: { d: +m[3], m: mo, y: fullYear(m[5]) } });
    });
  // 18.12.(2026|26) bzw. 18.12
  scan(/(^|[^\d.])(\d{1,2})\.(\d{1,2})(\.((?:\d{4}|\d{2})(?!\d|:\d))?)?(?!\d|:\d)(?!\s*Uhr)/gi,
    (m, s, e) => add(s, e, { a: { d: +m[2], m: +m[3], y: fullYear(m[5]) }, noDot: !m[4] }));
  // „18. 12.“ bzw. „18. 12. 2026“ (mit Leerzeichen) – nur am Zeilenanfang/nach Wochentag (siehe unten)
  scan(/(^|[^\d.])(\d{1,2})\.\s+(\d{1,2})\.(?:\s*(\d{4})(?!\d|:\d))?(?!\d|:\d)(?!\s*Uhr)/gi,
    (m, s, e) => add(s, e, { a: { d: +m[2], m: +m[3], y: fullYear(m[4]) }, noDot: true }));
  // 18. Dezember (2026)
  scan(new RegExp(`(^|[^\\d.])(\\d{1,2})\\.?\\s*(${MONTH_SRC})\\.?(?![a-zäöü])(?:\\s*(\\d{4}))?`, 'gi'),
    (m, s, e) => add(s, e, { a: { d: +m[2], m: monthFromName(m[3]), y: fullYear(m[4]) } }));

  found.sort((x, y) => x.start - y.start || (y.end - y.start) - (x.end - x.start));
  const out = [];
  let lastEnd = -1;
  found.forEach((t) => {
    if (t.start < lastEnd) return;
    out.push(t);
    lastEnd = t.end;
  });
  // „18.12“ ohne Punkt nur am Zeilenanfang bzw. nach einem Wochentag (sonst z. B. „Kapitel 3.2“) –
  // oder als Bereichsende direkt nach einem gültigen Datum („14.01 - 16.01“).
  const leadRe = new RegExp(`^(?:(?:${WD_SRC})\\.?,?)?$`, 'i');
  const dashRe = new RegExp(`^\\s*${DASH_SRC}\\s*$`, 'i');
  const kept = [];
  out.forEach((t) => {
    if (!t.noDot) { kept.push(t); return; }
    const prev = kept[kept.length - 1];
    if (leadRe.test(line.slice(0, t.start).trim()) || (prev && dashRe.test(line.slice(prev.end, t.start)))) kept.push(t);
  });
  return kept;
}

/** Löst Tokens in ISO-Daten auf; benachbarte Tokens mit „-“/„bis“ dazwischen werden zum Bereich. */
function resolveTokens(line, tokens, today) {
  const merged = [];
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    const n = tokens[i + 1];
    if (!t.b && n && !n.b && new RegExp(`^\\s*${DASH_SRC}\\s*$`, 'i').test(line.slice(t.end, n.start))) {
      merged.push({ start: t.start, end: n.end, a: { ...t.a }, b: { ...n.a } });
      i++;
    } else {
      merged.push({ ...t, a: { ...t.a }, b: t.b ? { ...t.b } : null });
    }
  }
  return merged.map((t) => {
    const a = t.a;
    const b = t.b;
    if (!b) {
      if (!a.m || !a.d) return { ...t, dates: [] };
      const y = a.y || inferYear(a.m, a.d, today);
      const iso = mkIso(y, a.m, a.d);
      return { ...t, dates: iso ? [iso] : [] };
    }
    if (!a.m || !a.d || !b.m || !b.d) return { ...t, dates: [] };
    if (!a.y && b.y) {
      a.y = b.y;
      if (mkIso(a.y, a.m, a.d) > mkIso(b.y, b.m, b.d)) a.y -= 1;
    } else if (!a.y) {
      a.y = inferYear(a.m, a.d, today);
    }
    if (!b.y) {
      b.y = a.y;
      if (mkIso(b.y, b.m, b.d) && mkIso(b.y, b.m, b.d) < mkIso(a.y, a.m, a.d)) b.y += 1;
    }
    const from = mkIso(a.y, a.m, a.d);
    const to = mkIso(b.y, b.m, b.d);
    if (!from || !to || to < from) return { ...t, dates: [] };
    const days = rangeDays(from, to);
    return { ...t, dates: days.slice(0, MAX_RANGE_DAYS) };
  });
}

function takeTime(h, m) {
  const H = Number(h);
  const M = Number(m || 0);
  return Number.isInteger(H) && H >= 0 && H <= 23 && M >= 0 && M <= 59 ? `${pad(H)}:${pad(M)}` : '';
}

function cleanEdges(s) {
  return String(s).replace(/\s+/g, ' ').replace(EDGE_RE, '').trim();
}

/** Eine Zeile → { dates, subjects, note, exam, start, end } | null */
function parseStudyLine(rawLine, today) {
  let line = String(rawLine)
    .replace(/[\u2010\u2011\u2012]/g, '-')
    .replace(/\*\*|__|`/g, '')
    .replace(/\t/g, ' – ')
    .trim();
  if (!line) return null;
  if (/^\|?\s*:?-{2,}/.test(line)) return null;                       // Markdown-Tabellen-Trennzeile
  line = line.replace(/^#+\s*/, '').replace(/^>\s*/, '');
  if (line.includes('|')) line = line.replace(/^\|/, '').replace(/\|$/, '').replace(/\|/g, ' – ');
  line = line.replace(/^\s*[-*•·▪◦]\s+/, '').replace(/^\[[ xX]?\]\s+/, '');   // „- [ ] …“ (Markdown-Checkliste)
  const bullet = /^(\d{1,2})[.)]\s+(?=\S)/.exec(line);
  if (bullet && !new RegExp(`^\\d{1,2}[.)]\\s+(?:${MONTH_SRC})(?![a-zäöü])`, 'i').test(line)) {
    // „1. 18.12. Analysis“ (nummerierte Liste) – aber nicht „18. 12. Analysis“
    const restTokens = findDateTokens(line.slice(bullet[0].length));
    if (restTokens.length && (restTokens[0].start === 0 || !/^\d{1,2}\.\s*\d{1,2}\./.test(line))) {
      line = line.slice(bullet[0].length);
    }
  }

  const tokens = resolveTokens(line, findDateTokens(line), today).filter((t) => t.dates.length);
  if (!tokens.length) return null;
  const dates = uniq(tokens.flatMap((t) => t.dates)).sort();

  let rest = '';
  let pos = 0;
  tokens.forEach((t) => {
    rest += `${line.slice(pos, t.start)} `;
    pos = t.end;
  });
  rest += line.slice(pos);

  const exam = EXAM_LINE_RE.test(line) && !PRACTICE_RE.test(line);

  // Uhrzeiten (für Klausuren), sonst nur entfernen
  let start = '';
  let end = '';
  const timeHit = (all, h1, m1, h2, m2) => {
    const s = takeTime(h1, m1);
    if (!s) return all;
    if (!start) {
      start = s;
      if (h2 !== undefined) end = takeTime(h2, m2);
    }
    return ' ';
  };
  rest = rest.replace(new RegExp(`(?:\\b(?:um|ab|von)\\s+)?(\\d{1,2}):(\\d{2})(?:\\s*(?:Uhr|h)\\b)?(?:\\s*${DASH_SRC}\\s*(\\d{1,2})[:.](\\d{2})(?:\\s*(?:Uhr|h)\\b)?)?`, 'gi'), timeHit);
  rest = rest.replace(new RegExp(`(?:\\b(?:um|ab|von)\\s+)?(\\d{1,2})(?:\\.(\\d{2}))?\\s*Uhr\\b(?:\\s*${DASH_SRC}\\s*(\\d{1,2})(?:[:.](\\d{2}))?\\s*Uhr\\b)?`, 'gi'), timeHit);

  // Wochentage in Klammern, leere Klammern
  rest = rest.replace(new RegExp(`\\(\\s*(?:${WD_SRC})\\.?\\s*\\)`, 'gi'), ' ').replace(/\(\s*[–\-,]*\s*\)/g, ' ');
  if (exam) rest = rest.replace(EXAM_WORD_RE, ' ');

  // Notizen aus Klammern
  const notes = [];
  rest = rest.replace(/\(([^)]*)\)/g, (all, inner) => {
    const n = cleanEdges(inner);
    if (n) notes.push(n);
    return ' ';
  });

  rest = cleanEdges(rest);
  for (let i = 0; i < 3; i++) {
    rest = rest
      .replace(new RegExp(`^(?:${WD_SRC})\\.?(?![a-zäöüß])[\\s,:]*`, 'i'), '')
      .replace(/^(?:KW|Woche|Tag)\s*\d+\s*[:.\-–]?\s*/i, '')
      .replace(/^(?:am|ab|bis|vom|um|in|im|für)\s+/i, '');
    rest = cleanEdges(rest);
  }
  rest = cleanEdges(rest.replace(/\s+(?:am|um|ab|bis|vom|von)$/i, ''));

  let subjectPart = rest;
  const split = /^(.*?)(?:\s+[–—-]\s+|:\s+)(.+)$/.exec(rest);
  if (split && cleanEdges(split[1])) {
    subjectPart = split[1];
    notes.unshift(cleanEdges(split[2]));
  }
  let subjects = subjectPart
    .split(/\s*[,;]\s*|\s+\/\s+|\s+\+\s+/)
    .map((s) => cleanEdges(s).slice(0, 60))
    .filter((s) => s && !SKIP_SUBJECT_RE.test(s));
  subjects = uniq(subjects);
  if (exam && !subjects.length) subjects = [''];
  if (!subjects.length) return null;
  return { dates, subjects, note: notes.filter(Boolean).join(' · ').slice(0, 200), exam, start, end };
}

/**
 * Lernplan-Text → { items:[{ kind:'study', date, subject, note } | { kind:'exam', date, title, start, end, note }], skipped:[Zeilen] }
 * Versteht u. a. '18.12. Analysis', '18.12.2026 – Analysis', 'Mo 18.12: Analysis, Lineare Algebra',
 * 'Analysis: 18.12.-20.12.', '18.–20.12. Physik', 'Klausur Analysis 15.02. 10:00'. Ohne Jahr: nächstes passendes Datum.
 */
export function parseStudyText(text, today = todayISO()) {
  const items = [];
  const skipped = [];
  String(text ?? '').split(/\r?\n/).forEach((raw) => {
    const trimmed = raw.trim();
    if (!trimmed) return;
    let res = null;
    try { res = parseStudyLine(trimmed, today); } catch (e) { res = null; }
    if (!res) {
      if (/[a-zäöüß]/i.test(trimmed)) skipped.push(trimmed.slice(0, 120));
      return;
    }
    res.dates.forEach((date) => {
      res.subjects.forEach((subject) => {
        if (res.exam) items.push({ kind: 'exam', date, title: subject, start: res.start, end: res.end, note: res.note });
        else items.push({ kind: 'study', date, subject, note: res.note });
      });
    });
  });
  return { items, skipped };
}

// ---------- Layout: Balken/Zeilen (Monat & Ganztags-Leiste) ----------

/**
 * Verteilt Vorkommen auf Zeilen (lanes). days: Array der Spalten-Tage (null = leere Spalte).
 * Mehrtägige Vorkommen werden zu Balken über mehrere Spalten zusammengefasst.
 * → { placed:[{ it, c0, c1, len, lane, contL, contR }], hidden:[Anzahl je Spalte], lanes }
 */
function layoutLanes(days, items, maxLanes) {
  const col = new Map();
  days.forEach((d, i) => { if (d) col.set(d, i); });
  const groups = new Map();
  items.forEach((it) => {
    if (!col.has(it.date)) return;
    const key = `${it.id}|${it._spanStart || it.date}`;
    const c = col.get(it.date);
    const g = groups.get(key);
    if (!g) {
      groups.set(key, { key, it, c0: c, c1: c });
    } else {
      if (c < g.c0) { g.c0 = c; g.it = it; }
      if (c > g.c1) g.c1 = c;
    }
  });
  const list = Array.from(groups.values()).map((g) => ({ ...g, len: g.c1 - g.c0 + 1, multi: g.it._multi ? 1 : 0 }));
  list.sort((a, b) => ((b.it._holiday ? 1 : 0) - (a.it._holiday ? 1 : 0))   // Feiertage nie hinter „+n“ verstecken
    || ((isHot(b.it) ? 1 : 0) - (isHot(a.it) ? 1 : 0))                      // Klausuren und Dringendes auch nicht
    || (b.multi - a.multi)
    || (a.c0 - b.c0)
    || (b.len - a.len)
    || (a.it.allDay === b.it.allDay ? 0 : a.it.allDay ? -1 : 1)
    || (timeToMin(a.it.start) - timeToMin(b.it.start))
    || a.it.title.localeCompare(b.it.title, 'de'));
  const lanes = [];
  const hidden = new Array(days.length).fill(0);
  const placed = [];
  list.forEach((g) => {
    let lane = -1;
    for (let l = 0; l < maxLanes; l++) {
      if (!lanes[l]) lanes[l] = new Array(days.length).fill(false);
      let free = true;
      for (let c = g.c0; c <= g.c1; c++) {
        if (lanes[l][c]) { free = false; break; }
      }
      if (free) { lane = l; break; }
    }
    if (lane === -1) {
      for (let c = g.c0; c <= g.c1; c++) hidden[c]++;
      return;
    }
    for (let c = g.c0; c <= g.c1; c++) lanes[lane][c] = true;
    const first = days[g.c0];
    const last = days[g.c1];
    placed.push({
      ...g,
      lane,
      contL: Boolean(g.it._multi) && (g.it._spanStart || first) < first,
      contR: Boolean(g.it._multi) && (g.it._spanEnd || last) > last
    });
  });
  const used = placed.reduce((m, p) => Math.max(m, p.lane + 1), 0);
  return { placed, hidden, lanes: used };
}

// ---------- Datenänderungen ----------

/** Entfernt eine Serie, wenn alle Vorkommen bis „until“ ausgenommen sind. → entferntes Objekt | null */
function pruneSeries(id) {
  const ev = normEvent(store.get('events', id));
  if (!ev || ev.repeat === 'none' || !ev.until) return null;
  const dates = occurrenceStarts(ev, ev.date, ev.until);
  const ex = new Set(ev.exceptions);
  if (dates.length && dates.every((d) => ex.has(d))) return store.remove('events', id);
  return null;
}

function addException(id, occDate) {
  const cur = store.get('events', id);
  if (!cur) return null;
  const exceptions = uniq([...(Array.isArray(cur.exceptions) ? cur.exceptions : []), occDate]).sort();
  return store.update('events', id, { exceptions });
}

/** Rückgängig für „nur diesen Termin löschen“. */
function undoException(original, occDate) {
  const cur = store.get('events', original.id);
  if (cur) {
    const exceptions = (Array.isArray(cur.exceptions) ? cur.exceptions : []).filter((d) => d !== occDate);
    store.update('events', original.id, { exceptions });
  } else {
    store.restore('events', original);
  }
}

function askScope(kind, occDate) {
  const del = kind === 'delete';
  return actionSheet({
    title: del ? 'Wiederkehrenden Termin löschen' : 'Wiederkehrenden Termin ändern',
    actions: [
      { label: 'Nur dieser Termin', sub: fmtDate(occDate, 'full'), value: 'one', icon: ic('calendar') },
      { label: 'Alle Termine', sub: del ? 'Die ganze Serie wird gelöscht' : 'Gilt für die ganze Serie', value: 'all', icon: ic('repeat'), danger: del }
    ]
  });
}

// ---------- Formular-Helfer ----------

function formErrors(form) {
  const clear = () => {
    form.querySelectorAll('.field-error').forEach((e) => e.remove());
    form.querySelectorAll('.invalid').forEach((e) => { e.classList.remove('invalid'); e.removeAttribute('aria-invalid'); });
  };
  const fail = (fieldName, msg) => {
    const field = form.querySelector(`[data-f="${fieldName}"]`);
    if (!field) return;
    const input = field.querySelector(`[data-in="${fieldName}"]`) || field.querySelector('input, textarea');
    if (input) { input.classList.add('invalid'); input.setAttribute('aria-invalid', 'true'); }
    if (field.querySelector('.field-error')) return;
    const err = document.createElement('div');
    err.className = 'field-error';
    err.setAttribute('role', 'alert');
    err.textContent = msg;
    field.append(err);
  };
  // Kein .focus() (würde auf dem iPhone die Tastatur öffnen) – nur sichtbar machen.
  const reveal = () => {
    haptic(30);
    const first = form.querySelector('.field-error');
    if (first && typeof first.scrollIntoView === 'function') {
      try { first.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) { /* ignorieren */ }
    }
  };
  return { clear, fail, reveal };
}

function bindEnterToSave(form, save) {
  form.addEventListener('submit', (e) => { e.preventDefault(); save(); });
  form.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.isComposing) return;
    if (e.target instanceof HTMLTextAreaElement) {
      if (e.metaKey || e.ctrlKey) { e.preventDefault(); save(); }
      return;
    }
    if (e.target instanceof HTMLInputElement) { e.preventDefault(); save(); }
  });
}

function setChecked(btn, on) {
  btn.classList.toggle('on', on);
  btn.setAttribute('aria-checked', String(on));
}

function setRadio(group, active) {
  group.forEach((b) => {
    const isOn = b === active;
    b.classList.toggle('active', isOn);
    b.setAttribute('aria-checked', String(isOn));
  });
}

function birthYearError(v, mmdd) {
  if (v === '') return '';
  const n = Number(v);
  const cur = Number(todayISO().slice(0, 4));
  if (!Number.isInteger(n) || n < 1900 || n > cur) return `Gib ein Jahr zwischen 1900 und ${cur} ein.`;
  if (mmdd && !isValidISO(`${n}-${mmdd}`)) return 'Den 29. Februar gab es in diesem Jahr nicht.';
  return '';
}

// ---------- Termin-Sheet ----------

/**
 * Öffnet das Termin-Sheet.
 * opts: { occ?: Vorkommen aus eventsBetween (bearbeiten), date?, endDate?, start?, preset?: {cat, repeat, allDay} }
 */
function openEventSheet(opts = {}) {
  const occ = opts.occ || null;
  const isNew = !occ;
  const series = occ ? normEvent(store.get('events', occ.id)) : null;
  if (occ && !series) {
    toast('Dieser Termin existiert nicht mehr.', { type: 'error' });
    return;
  }
  const span0 = series ? spanDays(series) : 0;
  const occDate = occ ? (isValidISO(occ._spanStart) ? occ._spanStart : (isValidISO(occ.date) ? occ.date : series.date)) : '';
  const preset = opts.preset || {};

  const cat0 = series ? series.cat : (CAT_IDS.includes(preset.cat) ? preset.cat : lastCat);
  const date0 = isNew ? (isValidISO(opts.date) ? opts.date : todayISO()) : occDate;
  const endDate0 = isNew
    ? (isValidISO(opts.endDate) && opts.endDate >= date0 ? opts.endDate : date0)
    : addDays(occDate, span0);
  const startDefault = validTime(opts.start) ? opts.start : '09:00';
  const st = {
    cat: cat0,
    allDay: series ? series.allDay : (typeof preset.allDay === 'boolean' ? preset.allDay : cat0 === 'birthday'),
    repeat: series ? series.repeat : (REPEATS.includes(preset.repeat) ? preset.repeat : (cat0 === 'birthday' ? 'yearly' : 'none')),
    autoYearly: isNew && cat0 === 'birthday' && !REPEATS.includes(preset.repeat),
    urgent: Boolean(series && series.urgent),
    endTouched: !isNew
  };
  const start0 = series && !series.allDay ? series.start : startDefault;
  const end0 = series && !series.allDay && validTime(series.end) && (span0 > 0 || timeToMin(series.end) > timeToMin(series.start))
    ? series.end
    : minToTime(Math.min(timeToMin(start0) + CAT[cat0].dur, 1439));
  let lastStart = start0;
  let lastDate = date0;
  const fid = `cal-f-${++formSeq}`;
  const isBday = () => st.cat === 'birthday';
  const isSpecial = () => SPECIAL_CATS.includes(st.cat);   // ohne „Dringend“: Klausuren sind es schon

  const chips = CATEGORIES.map((c) => `
    <button type="button" class="chip${c.id === st.cat ? ' active' : ''}" data-cat="${c.id}" role="radio" aria-checked="${c.id === st.cat}">${esc(c.label)}</button>`).join('');
  const repBtn = (v, label) => `<button type="button" role="radio" data-repeat="${v}" class="${st.repeat === v ? 'active' : ''}" aria-checked="${st.repeat === v}">${label}</button>`;

  const body = `
    <form class="cal-form${st.allDay ? ' is-allday' : ''}${isBday() ? ' is-bday' : ''}${isSpecial() ? ' is-special' : ''}" novalidate autocomplete="off">
      <div class="field" data-f="title">
        <label for="${fid}-title" class="cal-title-label">${isBday() ? 'Name' : 'Titel'}</label>
        <input class="input" id="${fid}-title" name="title" type="text" maxlength="120" enterkeyhint="done"
          placeholder="${isBday() ? 'z. B. Anna' : 'z. B. Analysis-Vorlesung'}" value="${esc(series ? series.title : '')}">
      </div>
      <div class="field">
        <label id="${fid}-cat">Kategorie</label>
        <div class="chips cal-cats" role="radiogroup" aria-labelledby="${fid}-cat">${chips}</div>
      </div>
      <div class="field field-check cal-allday-field">
        <div class="hstack gap-2">
          <button type="button" class="check${st.allDay ? ' on' : ''}" id="${fid}-allday" role="checkbox" aria-checked="${st.allDay}" data-f-act="allday"></button>
          <label for="${fid}-allday" class="grow">Ganztägig</label>
        </div>
      </div>
      <div class="field field-check cal-urgent-field">
        <div class="hstack gap-2">
          <button type="button" class="check${st.urgent ? ' on' : ''}" id="${fid}-urgent" role="checkbox" aria-checked="${st.urgent}" data-f-act="urgent"></button>
          <label for="${fid}-urgent" class="grow">Dringend</label>
        </div>
        <div class="hint">Rot im Kalender und ab 3 Tage vorher oben auf Home.</div>
      </div>
      <div class="field" data-f="date">
        <label for="${fid}-date" class="cal-start-label">${isBday() ? 'Datum' : 'Beginn'}</label>
        <div class="cal-dt">
          <input class="input" id="${fid}-date" name="date" data-in="date" type="date" value="${esc(date0)}">
          <input class="input cal-t" name="start" data-in="start" type="time" step="300" value="${esc(start0)}" aria-label="Startzeit">
        </div>
      </div>
      <div class="field cal-end-field" data-f="endDate">
        <label for="${fid}-enddate">Ende</label>
        <div class="cal-dt">
          <input class="input" id="${fid}-enddate" name="endDate" data-in="endDate" type="date" value="${esc(endDate0)}">
          <input class="input cal-t" name="end" data-in="end" type="time" step="300" value="${esc(end0)}" aria-label="Endzeit">
        </div>
      </div>
      <div class="field cal-by-field" data-f="birthYear">
        <label for="${fid}-by">Geburtsjahr (optional)</label>
        <input class="input" id="${fid}-by" name="birthYear" type="number" inputmode="numeric" min="1900" max="2200" step="1"
          placeholder="z. B. 2001" value="${series && series.birthYear ? esc(series.birthYear) : ''}">
        <div class="hint">Dann siehst du, wie alt die Person wird.</div>
      </div>
      <div class="field">
        <label id="${fid}-rep">Wiederholung</label>
        <div class="segmented sm cal-rep" role="radiogroup" aria-labelledby="${fid}-rep">
          ${repBtn('none', 'Nie')}${repBtn('weekly', 'Wöchentlich')}${repBtn('biweekly', 'Alle 2 Wochen')}${repBtn('yearly', 'Jährlich')}
        </div>
        <div class="hint cal-rep-hint${st.repeat === 'none' ? ' hidden' : ''}">${esc(repeatHint(st.repeat, date0))}</div>
      </div>
      <div class="field cal-until${st.repeat === 'none' || isBday() ? ' hidden' : ''}" data-f="until">
        <label for="${fid}-until">Wiederholen bis (optional)</label>
        <input class="input" id="${fid}-until" name="until" type="date" value="${esc(series ? series.until : '')}">
        <div class="hint">Leer lassen = ohne Ende. Praktisch fürs Semester- oder Schichtende.</div>
      </div>
      <div class="field">
        <label for="${fid}-loc">Ort</label>
        <input class="input" id="${fid}-loc" name="location" type="text" maxlength="120" enterkeyhint="done"
          placeholder="z. B. Hörsaal 3" value="${esc(series ? series.location : '')}">
      </div>
      <div class="field">
        <label for="${fid}-note">Notiz</label>
        <textarea class="textarea" id="${fid}-note" name="note" rows="3" maxlength="2000" placeholder="Optional">${esc(series ? series.note : '')}</textarea>
      </div>
      ${series && series.repeat !== 'none' && series.cat !== 'birthday' ? `<div class="cal-form-info tiny muted">${ic('repeat', 14)}<span>Teil einer ${{ yearly: 'jährlichen', biweekly: 'zweiwöchentlichen' }[series.repeat] || 'wöchentlichen'} Serie seit ${esc(fmtDate(series.date, 'numeric'))}</span></div>` : ''}
      ${series && isWorkoutEv(series) ? `<div class="cal-form-info tiny muted">${ic('dumbbell', 14)}<span>Automatisch aus einem Training erstellt</span></div>` : ''}
    </form>`;

  const footer = `
    ${isNew ? '' : `<button type="button" class="btn danger" data-f-act="delete">${ic('trash')}Löschen</button>`}
    <button type="button" class="btn primary" data-f-act="save">${isNew ? 'Hinzufügen' : 'Speichern'}</button>`;

  const sheet = openSheet({
    title: isNew ? 'Neuer Termin' : (series.cat === 'birthday' ? 'Geburtstag bearbeiten' : 'Termin bearbeiten'),
    body,
    footer,
    className: 'v-calendar cal-sheet'
  });
  const form = sheet.body.querySelector('form');
  const $ = (name) => form.querySelector(`[name="${name}"]`);
  const untilEl = form.querySelector('.cal-until');
  const repHint = form.querySelector('.cal-rep-hint');
  const repBtns = Array.from(form.querySelectorAll('[data-repeat]'));
  const allDayBtn = form.querySelector('[data-f-act="allday"]');
  const errs = formErrors(form);
  let busy = false;

  const setEnd = (min) => { $('end').value = minToTime(Math.min(Math.max(min, 0), 1439)); };
  const sameDay = () => !isValidISO($('endDate').value) || $('endDate').value === $('date').value;

  const syncRepeatUi = () => {
    setRadio(repBtns, repBtns.find((b) => b.dataset.repeat === st.repeat));
    untilEl.classList.toggle('hidden', st.repeat === 'none' || isBday());
    repHint.classList.toggle('hidden', st.repeat === 'none');
    repHint.textContent = repeatHint(st.repeat, $('date').value);
  };
  const syncAllDayUi = () => {
    setChecked(allDayBtn, st.allDay);
    form.classList.toggle('is-allday', st.allDay);
    if (!st.allDay && !validTime($('start').value)) {
      $('start').value = startDefault;
      lastStart = startDefault;
      setEnd(timeToMin(startDefault) + CAT[st.cat].dur);
    }
  };
  const syncCatUi = () => {
    form.classList.toggle('is-bday', isBday());
    form.classList.toggle('is-special', isSpecial());
    form.querySelector('.cal-title-label').textContent = isBday() ? 'Name' : 'Titel';
    form.querySelector('.cal-start-label').textContent = isBday() ? 'Datum' : 'Beginn';
    $('title').placeholder = isBday() ? 'z. B. Anna' : (st.cat === 'exam' ? 'z. B. Analysis' : 'z. B. Analysis-Vorlesung');
  };

  const onStartChange = () => {
    const v = $('start').value;
    if (!validTime(v)) return;
    if (sameDay()) {
      if (!st.endTouched) {
        setEnd(timeToMin(v) + CAT[st.cat].dur);
      } else {
        const dur = timeToMin($('end').value) - timeToMin(lastStart);
        if (validTime($('end').value) && validTime(lastStart) && dur > 0) setEnd(timeToMin(v) + dur);
        else if (!validTime($('end').value) || timeToMin($('end').value) <= timeToMin(v)) setEnd(timeToMin(v) + CAT[st.cat].dur);
      }
    }
    lastStart = v;
  };
  const onDateChange = () => {
    const v = $('date').value;
    if (!isValidISO(v)) return;
    const endV = $('endDate').value;
    if (isValidISO(lastDate) && isValidISO(endV)) {
      const len = Math.max(0, daysBetween(lastDate, endV));
      $('endDate').value = addDays(v, len);
    } else {
      $('endDate').value = v;
    }
    lastDate = v;
    repHint.textContent = repeatHint(st.repeat, v);
  };

  form.addEventListener('input', (e) => {
    const name = e.target && e.target.name;
    if (name === 'start') onStartChange();
    else if (name === 'end') st.endTouched = true;
    else if (name === 'date') onDateChange();
  });
  form.addEventListener('change', (e) => {
    const name = e.target && e.target.name;
    if (name === 'start') onStartChange();
    else if (name === 'date') onDateChange();
  });

  form.addEventListener('click', (e) => {
    const t = e.target instanceof Element ? e.target : null;
    if (!t) return;
    const chip = t.closest('.chip[data-cat]');
    if (chip) {
      const prev = st.cat;
      st.cat = chip.dataset.cat;
      setRadio(Array.from(form.querySelectorAll('.cal-cats .chip')), chip);
      if (st.cat === 'birthday' && prev !== 'birthday') {
        st.allDay = true;
        if (st.repeat !== 'yearly') { st.repeatBefore = st.repeat; st.repeat = 'yearly'; st.autoYearly = true; }
        $('endDate').value = $('date').value;
      } else if (prev === 'birthday' && st.cat !== 'birthday' && st.autoYearly) {
        st.repeat = st.repeatBefore || 'none';
        st.autoYearly = false;
      }
      if (!st.endTouched && validTime($('start').value) && sameDay()) setEnd(timeToMin($('start').value) + CAT[st.cat].dur);
      syncCatUi();
      syncAllDayUi();
      syncRepeatUi();
      haptic();
      return;
    }
    const rep = t.closest('[data-repeat]');
    if (rep) {
      st.repeat = rep.dataset.repeat;
      st.autoYearly = false;
      syncRepeatUi();
      haptic();
      return;
    }
    const urgentBtn = t.closest('[data-f-act="urgent"]');
    if (urgentBtn) {
      st.urgent = !st.urgent;
      setChecked(urgentBtn, st.urgent);
      haptic();
      return;
    }
    if (t.closest('[data-f-act="allday"]')) {
      st.allDay = !st.allDay;
      syncAllDayUi();
      haptic();
    }
  });

  const collectValues = () => {
    errs.clear();
    let ok = true;
    const bday = isBday();
    const title = $('title').value.trim();
    const dateV = $('date').value;
    const endDateV = bday ? dateV : ($('endDate').value || dateV);
    const startV = $('start').value;
    const endV = $('end').value;
    const untilV = $('until').value;
    const byV = bday ? String($('birthYear').value || '').trim() : '';
    if (!title) { errs.fail('title', bday ? 'Gib einen Namen ein.' : 'Gib dem Termin einen Titel.'); ok = false; }
    if (!isValidISO(dateV)) { errs.fail('date', 'Bitte wähle ein gültiges Datum.'); ok = false; }
    let span = 0;
    if (!bday && isValidISO(dateV)) {
      if (!isValidISO(endDateV)) { errs.fail('endDate', 'Bitte wähle ein gültiges Enddatum.'); ok = false; }
      else if (endDateV < dateV) { errs.fail('endDate', 'Das Ende liegt vor dem Beginn.'); ok = false; }
      else {
        span = daysBetween(dateV, endDateV);
        if (span > MAX_SPAN) { errs.fail('endDate', 'Ein Termin kann höchstens ein Jahr dauern.'); ok = false; }
        else if (st.repeat === 'weekly' && span >= 7) { errs.fail('endDate', 'Wöchentliche Termine dürfen höchstens 7 Tage dauern.'); ok = false; }
        else if (st.repeat === 'biweekly' && span >= 14) { errs.fail('endDate', 'Termine alle zwei Wochen dürfen höchstens 14 Tage dauern.'); ok = false; }
        else if (st.repeat === 'yearly' && span >= 365) { errs.fail('endDate', 'Jährliche Termine dürfen höchstens 364 Tage dauern.'); ok = false; }
      }
    }
    if (!st.allDay) {
      if (!validTime(startV)) { errs.fail('date', 'Startzeit fehlt.'); ok = false; }
      if (!validTime(endV)) { errs.fail('endDate', 'Endzeit fehlt.'); ok = false; }
      if (ok && span === 0 && timeToMin(endV) <= timeToMin(startV)) { errs.fail('endDate', 'Das Ende muss nach dem Beginn liegen.'); ok = false; }
    }
    if (st.repeat !== 'none' && untilV && !bday) {
      if (!isValidISO(untilV)) { errs.fail('until', 'Bitte wähle ein gültiges Datum.'); ok = false; }
      else if (isValidISO(dateV) && untilV < dateV) { errs.fail('until', 'Das Enddatum liegt vor dem ersten Termin.'); ok = false; }
    }
    const byErr = bday ? birthYearError(byV, isValidISO(dateV) ? dateV.slice(5) : '') : '';
    if (byErr) { errs.fail('birthYear', byErr); ok = false; }
    if (!ok) { errs.reveal(); return null; }
    return {
      title,
      cat: st.cat,
      urgent: st.urgent && !isSpecial(),
      date: dateV,
      endDate: span > 0 ? endDateV : '',
      allDay: st.allDay,
      start: st.allDay ? '' : startV,
      end: st.allDay ? '' : endV,
      repeat: st.repeat,
      until: st.repeat !== 'none' && !bday ? untilV : '',
      location: $('location').value.trim(),
      note: $('note').value.replace(/\s+$/, ''),
      birthYear: bday && byV ? Number(byV) : null
    };
  };

  /** Geburtstage: Serienstart = Geburtsdatum (mit Jahr) bzw. das gewählte Datum. */
  const birthdayDate = (v, fallbackYear) => {
    const mmdd = v.date.slice(5);
    const y = v.birthYear || fallbackYear;
    const iso = y ? `${String(y).padStart(4, '0')}-${mmdd}` : '';
    return isValidISO(iso) ? iso : v.date;
  };

  const save = async () => {
    if (busy) return;
    const v = collectValues();
    if (!v) return;
    busy = true;
    try {
      if (!SPECIAL_CATS.includes(v.cat)) lastCat = v.cat;
      if (v.cat === 'birthday') v.date = birthdayDate(v, isNew ? null : (series.cat === 'birthday' ? Number(series.date.slice(0, 4)) : null));
      if (isNew) {
        store.add('events', { ...v, exceptions: [] });
        toast(v.cat === 'birthday' ? 'Geburtstag gespeichert' : v.repeat === 'weekly' ? 'Wöchentlicher Termin angelegt' : v.repeat === 'biweekly' ? 'Termin alle zwei Wochen angelegt' : 'Termin angelegt', { type: 'success' });
        sheet.close();
        return;
      }
      const cur = normEvent(store.get('events', series.id));
      if (!cur) {
        toast('Dieser Termin existiert nicht mehr.', { type: 'error' });
        sheet.close();
        return;
      }
      if (cur.repeat !== 'none' && cur.cat !== 'birthday' && v.cat !== 'birthday') {
        const scope = await askScope('edit', occDate);
        if (!scope) return;
        if (scope === 'one') {
          addException(cur.id, occDate);
          store.add('events', { ...v, repeat: 'none', until: '', exceptions: [] });
          pruneSeries(cur.id);
        } else if (v.repeat !== 'none') {
          const shift = daysBetween(occDate, v.date);
          // Neuer Rhythmus: Der geöffnete Termin bleibt in der Serie, der erste rückt dafür nach hinten (jährlich: auf den geöffneten).
          const step = v.repeat !== cur.repeat ? WEEK_STEP[v.repeat] : 0;
          const first = addDays(cur.date, shift);
          const newDate = step ? addDays(first, daysBetween(first, v.date) % step)
            : v.repeat === 'yearly' && cur.repeat !== 'yearly' ? v.date : first;
          const len = v.endDate ? daysBetween(v.date, v.endDate) : 0;
          store.update('events', cur.id, {
            ...v,
            date: newDate,
            endDate: len > 0 ? addDays(newDate, len) : '',
            exceptions: cur.exceptions.map((d) => addDays(d, shift))
          });
          pruneSeries(cur.id);
        } else {
          store.update('events', cur.id, { ...v, exceptions: [] });
        }
      } else {
        store.update('events', cur.id, { ...v, exceptions: v.repeat !== 'none' ? cur.exceptions : [] });
      }
      toast(v.cat === 'birthday' ? 'Geburtstag gespeichert' : 'Termin gespeichert', { type: 'success' });
      sheet.close();
    } finally {
      busy = false;
    }
  };

  const remove = async () => {
    if (busy) return;
    const cur = store.get('events', series.id);
    if (!cur) { sheet.close(); return; }
    busy = true;
    try {
      if (REPEATS.includes(cur.repeat) && cur.repeat !== 'none' && cur.cat !== 'birthday') {
        const scope = await askScope('delete', occDate);
        if (!scope) return;
        if (scope === 'one') {
          addException(cur.id, occDate);
          pruneSeries(cur.id);
          sheet.close();
          toast('Termin entfernt', { actionText: 'Rückgängig', onAction: () => undoException(cur, occDate) });
          return;
        }
        const removed = store.remove('events', cur.id);
        sheet.close();
        if (removed) toast('Serie gelöscht', { actionText: 'Rückgängig', onAction: () => store.restore('events', removed) });
        return;
      }
      const removed = store.remove('events', cur.id);
      sheet.close();
      if (removed) toast(cur.cat === 'birthday' ? 'Geburtstag gelöscht' : 'Termin gelöscht', { actionText: 'Rückgängig', onAction: () => store.restore('events', removed) });
    } finally {
      busy = false;
    }
  };

  bindEnterToSave(form, save);
  sheet.footer.addEventListener('click', (e) => {
    const btn = e.target instanceof Element ? e.target.closest('[data-f-act]') : null;
    if (!btn) return;
    if (btn.dataset.fAct === 'save') save();
    else if (btn.dataset.fAct === 'delete') { haptic(); remove(); }
  });
}

/** Termin zum Bearbeiten öffnen (id + ein Tag, an dem das Vorkommen liegt). */
function openEdit(id, date) {
  const day = isValidISO(date) ? date : null;
  const occ = day ? eventsBetween(day, day).find((e) => e.id === id) : null;
  if (occ) {
    openEventSheet({ occ });
    return;
  }
  const ev = normEvent(store.get('events', id));
  if (ev) openEventSheet({ occ: { ...ev, _spanStart: ev.date } });
  else toast('Dieser Termin existiert nicht mehr.', { type: 'error' });
}

/** Training öffnen; existiert das Workout nicht mehr, kann der Eintrag bearbeitet/gelöscht werden. */
function openWorkout(workoutId, eventId, date) {
  if (workoutId && store.get('workouts', workoutId)) {
    navigate('training', { workout: workoutId });
    return;
  }
  toast('Dieses Training gibt es nicht mehr. Du kannst den Eintrag löschen.');
  if (eventId) openEdit(eventId, date);
}

// ---------- Schnell-Sheets: Geburtstag, Klausur ----------

function openBirthdaySheet() {
  const fid = `cal-b-${++formSeq}`;
  const body = `
    <form class="cal-form" novalidate autocomplete="off">
      <div class="field" data-f="title">
        <label for="${fid}-name">Name</label>
        <input class="input" id="${fid}-name" name="title" type="text" maxlength="80" enterkeyhint="done" placeholder="z. B. Anna">
      </div>
      <div class="field" data-f="date">
        <label for="${fid}-date">Geburtstag</label>
        <input class="input" id="${fid}-date" name="date" type="date" value="${esc(todayISO())}">
      </div>
      <div class="field" data-f="birthYear">
        <label for="${fid}-by">Geburtsjahr (optional)</label>
        <input class="input" id="${fid}-by" name="birthYear" type="number" inputmode="numeric" min="1900" max="2200" step="1" placeholder="z. B. 2001">
        <div class="hint">Dann zeigt dir der Kalender, wie alt die Person wird.</div>
      </div>
    </form>`;
  const sheet = openSheet({
    title: 'Geburtstag hinzufügen',
    body,
    footer: `<button type="button" class="btn primary" data-f-act="save">${ic('cake')}Speichern</button>`,
    className: 'v-calendar cal-sheet'
  });
  const form = sheet.body.querySelector('form');
  const $ = (n) => form.querySelector(`[name="${n}"]`);
  const errs = formErrors(form);
  const save = () => {
    errs.clear();
    const title = $('title').value.trim();
    const date = $('date').value;
    const by = String($('birthYear').value || '').trim();
    let ok = true;
    if (!title) { errs.fail('title', 'Gib einen Namen ein.'); ok = false; }
    if (!isValidISO(date)) { errs.fail('date', 'Bitte wähle ein Datum.'); ok = false; }
    const byErr = birthYearError(by, isValidISO(date) ? date.slice(5) : '');
    if (byErr) { errs.fail('birthYear', byErr); ok = false; }
    if (!ok) { errs.reveal(); return; }
    const start = by ? `${by}-${date.slice(5)}` : date;
    store.add('events', {
      title, cat: 'birthday', date: start, endDate: '', allDay: true, start: '', end: '',
      repeat: 'yearly', until: '', location: '', note: '', exceptions: [], birthYear: by ? Number(by) : null
    });
    toast('Geburtstag gespeichert', { type: 'success' });
    sheet.close();
  };
  bindEnterToSave(form, save);
  sheet.footer.addEventListener('click', (e) => {
    if (e.target instanceof Element && e.target.closest('[data-f-act="save"]')) save();
  });
}

function knownSubjects(limit = 12) {
  const list = store.where('studyPlan', validStudy).map(normStudy)
    .sort((a, b) => (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0));
  const seen = new Set();
  const out = [];
  list.forEach((s) => {
    const k = subjectKey(s.subject);
    if (seen.has(k) || out.length >= limit) return;
    seen.add(k);
    out.push(s.subject);
  });
  return out.sort((a, b) => a.localeCompare(b, 'de'));
}

function subjectChipsHtml(subjects) {
  if (!subjects.length) return '';
  return `<div class="chips cal-subj-chips">${subjects.map((s) => `
    <button type="button" class="chip cal-subj-chip" data-subj="${esc(s)}" style="--subj-c:${subjectColor(s)}">${esc(s)}</button>`).join('')}</div>`;
}

function openExamSheet({ date = '' } = {}) {
  const fid = `cal-x-${++formSeq}`;
  const subjects = knownSubjects();
  const body = `
    <form class="cal-form" novalidate autocomplete="off">
      <div class="field" data-f="title">
        <label for="${fid}-t">Fach</label>
        <input class="input" id="${fid}-t" name="title" type="text" maxlength="80" enterkeyhint="done" placeholder="z. B. Analysis">
        ${subjectChipsHtml(subjects)}
      </div>
      <div class="grid-2 cal-pair">
        <div class="field" data-f="date">
          <label for="${fid}-d">Datum</label>
          <input class="input" id="${fid}-d" name="date" type="date" value="${esc(isValidISO(date) ? date : addDays(todayISO(), 14))}">
        </div>
        <div class="field" data-f="start">
          <label for="${fid}-s">Uhrzeit (optional)</label>
          <input class="input" id="${fid}-s" name="start" type="time" step="300" value="">
        </div>
      </div>
      <div class="field">
        <label for="${fid}-l">Ort (optional)</label>
        <input class="input" id="${fid}-l" name="location" type="text" maxlength="120" enterkeyhint="done" placeholder="z. B. Audimax">
      </div>
      <p class="tiny muted cal-form-info">${ic('graduation-cap', 14)}<span>Klausuren erscheinen rot im Kalender und mit Countdown im Lernplan.</span></p>
    </form>`;
  const sheet = openSheet({
    title: 'Klausur hinzufügen',
    body,
    footer: '<button type="button" class="btn primary" data-f-act="save">Speichern</button>',
    className: 'v-calendar cal-sheet'
  });
  const form = sheet.body.querySelector('form');
  const $ = (n) => form.querySelector(`[name="${n}"]`);
  const errs = formErrors(form);
  form.addEventListener('click', (e) => {
    const chip = e.target instanceof Element ? e.target.closest('[data-subj]') : null;
    if (!chip) return;
    $('title').value = chip.dataset.subj;
    haptic();
  });
  const save = () => {
    errs.clear();
    const title = $('title').value.trim();
    const d = $('date').value;
    const s = $('start').value;
    let ok = true;
    if (!title) { errs.fail('title', 'Für welches Fach?'); ok = false; }
    if (!isValidISO(d)) { errs.fail('date', 'Bitte wähle ein Datum.'); ok = false; }
    if (s && !validTime(s)) { errs.fail('start', 'Ungültige Uhrzeit.'); ok = false; }
    if (!ok) { errs.reveal(); return; }
    store.add('events', {
      title, cat: 'exam', date: d, endDate: '', allDay: !s, start: s || '',
      end: s ? minToTime(Math.min(timeToMin(s) + CAT.exam.dur, 1439)) : '',
      repeat: 'none', until: '', location: $('location').value.trim(), note: '', exceptions: []
    });
    toast(`${examLabel(title)} eingetragen`, { type: 'success' });
    sheet.close();
  };
  bindEnterToSave(form, save);
  sheet.footer.addEventListener('click', (e) => {
    if (e.target instanceof Element && e.target.closest('[data-f-act="save"]')) save();
  });
}

function openBirthdayList() {
  const today = todayISO();
  const list = upcomingBirthdays(366, today);
  const rows = list.map((b) => {
    const n = daysBetween(today, b.date);
    const sub = [shortDay(b.date), b._age ? `wird ${b._age}` : ''].filter(Boolean).join(' · ');
    return `
      <button type="button" class="list-item tappable cal-bd" data-act="edit" data-id="${esc(b.id)}" data-date="${esc(b.date)}">
        <span class="li-icon" data-cat="birthday">${ic('cake')}</span>
        <span class="li-main"><span class="li-title">${esc(b.title)}</span><span class="li-sub">${esc(sub)}</span></span>
        <span class="li-end"><span class="cal-cd-txt${n <= 7 ? ' soon' : ''}">${esc(countdownText(n))}</span></span>
      </button>`;
  }).join('');
  const sheet = openSheet({
    title: 'Nächste Geburtstage',
    body: list.length
      ? `<div class="list">${rows}</div>`
      : `<div class="empty"><div class="empty-icon">${ic('cake', 28)}</div><div class="empty-title">Noch keine Geburtstage</div><div class="empty-text">Trag Geburtstage einmal ein – sie wiederholen sich jedes Jahr.</div></div>`,
    footer: `<button type="button" class="btn primary" data-f-act="add">${ic('plus')}Geburtstag hinzufügen</button>`,
    className: 'v-calendar cal-sheet'
  });
  sheet.el.addEventListener('click', (e) => {
    const t = e.target instanceof Element ? e.target : null;
    if (!t) return;
    const row = t.closest('[data-act="edit"]');
    if (row) { sheet.close(); openEdit(row.dataset.id, row.dataset.date); return; }
    if (t.closest('[data-f-act="add"]')) { sheet.close(); openBirthdaySheet(); }
  });
}

// ---------- Lernplan: Eintrag & Import ----------

function openStudySheet({ entry = null, date = '' } = {}) {
  const isNew = !entry;
  const cur = entry ? normStudy(entry) : null;
  const fid = `cal-s-${++formSeq}`;
  const date0 = cur ? cur.date : (isValidISO(date) ? date : todayISO());
  const body = `
    <form class="cal-form" novalidate autocomplete="off">
      <div class="field" data-f="subject">
        <label for="${fid}-s">Fach</label>
        <input class="input" id="${fid}-s" name="subject" type="text" maxlength="60" enterkeyhint="done" placeholder="z. B. Analysis" value="${esc(cur ? cur.subject : '')}">
        ${subjectChipsHtml(knownSubjects())}
      </div>
      <div class="${isNew ? 'grid-2 cal-pair' : ''}">
        <div class="field" data-f="date">
          <label for="${fid}-d">${isNew ? 'Am' : 'Datum'}</label>
          <input class="input" id="${fid}-d" name="date" type="date" value="${esc(date0)}">
        </div>
        ${isNew ? `
        <div class="field" data-f="to">
          <label for="${fid}-to">Bis (optional)</label>
          <input class="input" id="${fid}-to" name="to" type="date" value="">
        </div>` : ''}
      </div>
      <div class="field">
        <label for="${fid}-n">Notiz</label>
        <input class="input" id="${fid}-n" name="note" type="text" maxlength="200" enterkeyhint="done" placeholder="z. B. Kapitel 3, Übungsblatt 5" value="${esc(cur ? cur.note : '')}">
      </div>
      ${cur ? `
      <div class="field field-check">
        <div class="hstack gap-2">
          <button type="button" class="check${cur.done ? ' on' : ''}" id="${fid}-done" role="checkbox" aria-checked="${cur.done}" data-f-act="done"></button>
          <label for="${fid}-done" class="grow">Erledigt</label>
        </div>
      </div>` : '<p class="tiny muted">Mit „Bis“ trägst du das Fach für mehrere Tage am Stück ein.</p>'}
    </form>`;
  const footer = `
    ${isNew ? '' : `<button type="button" class="btn danger" data-f-act="delete">${ic('trash')}Löschen</button>`}
    <button type="button" class="btn primary" data-f-act="save">${isNew ? 'Hinzufügen' : 'Speichern'}</button>`;
  const sheet = openSheet({ title: isNew ? 'Fach eintragen' : 'Lerneintrag', body, footer, className: 'v-calendar cal-sheet' });
  const form = sheet.body.querySelector('form');
  const $ = (n) => form.querySelector(`[name="${n}"]`);
  const errs = formErrors(form);
  let done = cur ? cur.done : false;

  form.addEventListener('click', (e) => {
    const t = e.target instanceof Element ? e.target : null;
    if (!t) return;
    const chip = t.closest('[data-subj]');
    if (chip) { $('subject').value = chip.dataset.subj; haptic(); return; }
    const d = t.closest('[data-f-act="done"]');
    if (d) { done = !done; setChecked(d, done); haptic(); }
  });

  const save = () => {
    errs.clear();
    const subject = $('subject').value.trim().replace(/\s+/g, ' ');
    const d = $('date').value;
    const to = isNew ? $('to').value : '';
    let ok = true;
    if (!subject) { errs.fail('subject', 'Welches Fach?'); ok = false; }
    if (!isValidISO(d)) { errs.fail('date', 'Bitte wähle ein Datum.'); ok = false; }
    if (to && (!isValidISO(to) || (isValidISO(d) && to < d))) { errs.fail('to', 'Das Ende liegt vor dem Beginn.'); ok = false; }
    if (to && isValidISO(d) && isValidISO(to) && daysBetween(d, to) >= MAX_RANGE_DAYS) { errs.fail('to', `Höchstens ${MAX_RANGE_DAYS} Tage am Stück.`); ok = false; }
    if (!ok) { errs.reveal(); return; }
    const note = $('note').value.trim();
    if (!isNew) {
      store.update('studyPlan', cur.id, { subject, date: d, note, done });
      toast('Gespeichert', { type: 'success' });
      sheet.close();
      return;
    }
    const days = to ? rangeDays(d, to) : [d];
    const existing = new Set(store.where('studyPlan', validStudy).map((s) => `${s.date}|${subjectKey(s.subject)}`));
    const fresh = days.filter((day) => !existing.has(`${day}|${subjectKey(subject)}`));
    if (!fresh.length) {
      toast('Steht schon im Plan.');
      sheet.close();
      return;
    }
    const added = store.addMany('studyPlan', fresh.map((day) => ({ date: day, subject, note, done: false })));
    if (!added.length) return;
    toast(added.length === 1 ? `${subject} eingetragen` : `${subject} an ${added.length} Tagen eingetragen`, {
      actionText: 'Rückgängig',
      onAction: () => store.removeMany('studyPlan', added.map((o) => o.id))
    });
    sheet.close();
  };
  const remove = () => {
    const removed = store.remove('studyPlan', cur.id);
    sheet.close();
    if (removed) toast('Eintrag gelöscht', { actionText: 'Rückgängig', onAction: () => store.restore('studyPlan', removed) });
  };
  bindEnterToSave(form, save);
  sheet.footer.addEventListener('click', (e) => {
    const btn = e.target instanceof Element ? e.target.closest('[data-f-act]') : null;
    if (!btn) return;
    if (btn.dataset.fAct === 'save') save();
    else if (btn.dataset.fAct === 'delete') { haptic(); remove(); }
  });
}

const IMPORT_PLACEHOLDER = [
  '18.12. Analysis',
  'Mo 21.12.: Analysis, Lineare Algebra',
  'Physik: 22.12.–23.12.',
  'Klausur Analysis 15.02. 10:00'
].join('\n');

function openStudyImportSheet() {
  const fid = `cal-i-${++formSeq}`;
  let text = '';
  let preview = null;   // { rows:[{...item, key, dup, sel}], skipped }
  const canPaste = typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.readText === 'function';

  const sheet = openSheet({
    title: 'Lernplan einfügen',
    body: '',
    footer: '<span></span>',
    full: true,
    className: 'v-calendar cal-sheet cal-import'
  });

  const inputHtml = () => `
    <div class="cal-imp">
      <p class="small muted cal-imp-intro">Füg deinen Plan als Text ein – eine Zeile pro Tag, z. B. von Claude erstellt. Zeilen mit „Klausur“ oder „Prüfung“ werden zu Klausur-Terminen.</p>
      <div class="field">
        <label for="${fid}-text">Plan</label>
        <textarea class="textarea cal-imp-text" id="${fid}-text" rows="11" spellcheck="false" placeholder="${esc(IMPORT_PLACEHOLDER)}">${esc(text)}</textarea>
      </div>
      ${canPaste ? `<button type="button" class="btn ghost sm cal-imp-paste" data-i-act="paste">${ic('copy', 16)}Aus Zwischenablage einfügen</button>` : ''}
      <details class="cal-imp-help">
        <summary>Welche Formate verstehe ich?</summary>
        <ul class="small muted">
          <li>18.12. Analysis · 18.12.2026 – Analysis</li>
          <li>Mo 18.12: Analysis, Lineare Algebra (mehrere Fächer)</li>
          <li>Analysis: 18.12.-20.12. · 18.–20.12. Physik (Bereiche)</li>
          <li>18. Dezember: Statistik (Kapitel 4) → Klammer wird Notiz</li>
          <li>Klausur Analysis 15.02. 10:00 → Klausur-Termin</li>
        </ul>
        <p class="tiny dim">Ohne Jahr nehme ich das nächste passende Datum. Doppelte Einträge überspringe ich.</p>
      </details>
    </div>`;

  const previewHtml = () => {
    const rows = preview.rows;
    const nStudy = rows.filter((r) => r.kind === 'study').length;
    const nExam = rows.filter((r) => r.kind === 'exam').length;
    const parts = [];
    if (nStudy) parts.push(nStudy === 1 ? '1 Lerneintrag' : `${nStudy} Lerneinträge`);
    if (nExam) parts.push(nExam === 1 ? '1 Klausur' : `${nExam} Klausuren`);
    const dups = rows.filter((r) => r.dup).length;
    const list = rows.map((r, i) => {
      const color = r.kind === 'exam' ? '' : `style="--subj-c:${subjectColor(r.subject)}"`;
      const title = r.kind === 'exam' ? examLabel(r.title) : r.subject;
      const sub = [shortDay(r.date), r.kind === 'exam' && r.start ? `${r.start} Uhr` : '', r.note, r.dup ? 'schon im Plan' : ''].filter(Boolean).join(' · ');
      return `
        <div class="list-item cal-imp-row${r.sel ? '' : ' off'}${r.kind === 'exam' ? ' exam' : ''}" ${color}>
          <button type="button" class="check${r.sel ? ' on' : ''}" role="checkbox" aria-checked="${r.sel}" data-i-row="${i}" aria-label="${esc(title)} übernehmen"></button>
          <span class="li-main">
            <span class="li-title">${r.kind === 'exam' ? `<span class="tag" data-cat="exam">Klausur</span> ` : '<i class="cal-st-dot"></i>'}${esc(title)}</span>
            <span class="li-sub">${esc(sub)}</span>
          </span>
        </div>`;
    }).join('');
    const skipped = preview.skipped;
    return `
      <div class="cal-imp">
        ${rows.length ? `
          <p class="cal-imp-sum"><strong>${esc(parts.join(' · '))}</strong> erkannt${dups ? ` <span class="muted">· ${dups} schon vorhanden</span>` : ''}</p>
          <div class="list cal-imp-list">${list}</div>`
        : `<div class="empty"><div class="empty-icon">${ic('info', 28)}</div><div class="empty-title">Nichts erkannt</div><div class="empty-text">Ich habe keine Zeile mit Datum und Fach gefunden. Schreib z. B. „18.12. Analysis“ – eine Zeile pro Tag.</div></div>`}
        ${skipped.length ? `
          <details class="cal-imp-help">
            <summary>${skipped.length === 1 ? '1 Zeile' : `${skipped.length} Zeilen`} übersprungen</summary>
            <ul class="small muted">${skipped.slice(0, 30).map((l) => `<li>${esc(l)}</li>`).join('')}</ul>
          </details>` : ''}
      </div>`;
  };

  const selCount = () => (preview ? preview.rows.filter((r) => r.sel).length : 0);

  const draw = () => {
    if (!preview) {
      sheet.body.innerHTML = inputHtml();
      sheet.footer.innerHTML = `<button type="button" class="btn primary block" data-i-act="preview">Vorschau</button>`;
      return;
    }
    sheet.body.innerHTML = previewHtml();
    const n = selCount();
    sheet.footer.innerHTML = `
      <button type="button" class="btn" data-i-act="back">${ic('chevron-left')}Bearbeiten</button>
      <button type="button" class="btn primary" data-i-act="apply"${n ? '' : ' disabled'}>${n ? `${n} übernehmen` : 'Nichts ausgewählt'}</button>`;
  };

  const buildPreview = () => {
    const today = todayISO();
    const { items, skipped } = parseStudyText(text, today);
    const studyKeys = new Set(store.where('studyPlan', validStudy).map((s) => `${s.date}|${subjectKey(s.subject)}`));
    const examKeys = new Set(store.where('events', (e) => e && e.cat === 'exam' && isValidISO(e.date)).map((e) => `${e.date}|${examCore(e.title)}`));
    const seen = new Set();
    const rows = [];
    items.forEach((it) => {
      const key = it.kind === 'exam' ? `x|${it.date}|${examCore(it.title)}` : `s|${it.date}|${subjectKey(it.subject)}`;
      if (seen.has(key)) return;
      seen.add(key);
      const dup = it.kind === 'exam' ? examKeys.has(`${it.date}|${examCore(it.title)}`) : studyKeys.has(`${it.date}|${subjectKey(it.subject)}`);
      rows.push({ ...it, key, dup, sel: !dup });
    });
    rows.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
    preview = { rows, skipped };
  };

  const apply = () => {
    if (!preview) return;
    const sel = preview.rows.filter((r) => r.sel);
    if (!sel.length) return;
    const studies = sel.filter((r) => r.kind === 'study').map((r) => ({ date: r.date, subject: r.subject, note: r.note || '', done: false }));
    const exams = sel.filter((r) => r.kind === 'exam').map((r) => {
      const s = validTime(r.start) ? r.start : '';
      const e = s && validTime(r.end) && timeToMin(r.end) > timeToMin(s) ? r.end : (s ? minToTime(Math.min(timeToMin(s) + CAT.exam.dur, 1439)) : '');
      return {
        title: r.title || 'Klausur', cat: 'exam', date: r.date, endDate: '', allDay: !s, start: s, end: e,
        repeat: 'none', until: '', location: '', note: r.note || '', exceptions: []
      };
    });
    const addedS = studies.length ? store.addMany('studyPlan', studies) : [];
    const addedE = exams.length ? store.addMany('events', exams) : [];
    const n = addedS.length + addedE.length;
    if (!n) {
      toast('Konnte nicht speichern.', { type: 'error' });
      return;
    }
    sheet.close();
    const parts = [];
    if (addedS.length) parts.push(addedS.length === 1 ? '1 Lerneintrag' : `${addedS.length} Lerneinträge`);
    if (addedE.length) parts.push(addedE.length === 1 ? '1 Klausur' : `${addedE.length} Klausuren`);
    toast(`${parts.join(' und ')} übernommen`, {
      actionText: 'Rückgängig',
      duration: 5000,
      onAction: () => {
        if (addedS.length) store.removeMany('studyPlan', addedS.map((o) => o.id));
        if (addedE.length) store.removeMany('events', addedE.map((o) => o.id));
      }
    });
  };

  sheet.el.addEventListener('input', (e) => {
    if (e.target instanceof HTMLTextAreaElement && e.target.classList.contains('cal-imp-text')) text = e.target.value;
  });
  sheet.el.addEventListener('click', async (e) => {
    const t = e.target instanceof Element ? e.target : null;
    if (!t) return;
    const row = t.closest('[data-i-row]');
    if (row && preview) {
      const r = preview.rows[Number(row.dataset.iRow)];
      if (!r) return;
      r.sel = !r.sel;
      setChecked(row, r.sel);
      row.closest('.cal-imp-row').classList.toggle('off', !r.sel);
      const n = selCount();
      const btn = sheet.footer.querySelector('[data-i-act="apply"]');
      if (btn) { btn.disabled = !n; btn.textContent = n ? `${n} übernehmen` : 'Nichts ausgewählt'; }
      haptic();
      return;
    }
    const act = t.closest('[data-i-act]');
    if (!act) return;
    const a = act.dataset.iAct;
    if (a === 'paste') {
      try {
        const clip = await navigator.clipboard.readText();
        if (clip && clip.trim()) {
          text = text.trim() ? `${text.replace(/\s+$/, '')}\n${clip}` : clip;
          const ta = sheet.body.querySelector('.cal-imp-text');
          if (ta) ta.value = text;
        } else {
          toast('Die Zwischenablage ist leer.');
        }
      } catch (err) {
        toast('Kein Zugriff auf die Zwischenablage – füg den Text direkt ins Feld ein.');
      }
    } else if (a === 'preview') {
      const ta = sheet.body.querySelector('.cal-imp-text');
      if (ta) text = ta.value;
      if (!text.trim()) { toast('Füg zuerst deinen Plan ein.'); return; }
      buildPreview();
      haptic();
      draw();
      sheet.body.scrollTop = 0;
    } else if (a === 'back') {
      preview = null;
      draw();
    } else if (a === 'apply') {
      haptic();
      apply();
    }
  });
  draw();
}

// ---------- Tages-Agenda (Sheet) ----------

function agendaItemHtml(it, today, nowMin) {
  const workout = isWorkoutEv(it);
  const past = isPast(it, today, nowMin);
  const sub = [];
  if (it.cat === 'birthday') {
    sub.push(it._age ? `Geburtstag · wird ${it._age}` : 'Geburtstag');
  } else if (it._multi) {
    sub.push(`Tag ${it._day} von ${it._days}`);
    sub.push(multiRangeText(it));
  } else {
    sub.push(timeText(it));
  }
  if (it.location) sub.push(it.location);
  const attrs = workout
    ? `data-act="workout" data-wid="${esc(it.workoutId)}" data-id="${esc(it.id)}" data-date="${esc(it.date)}"`
    : `data-act="edit" data-id="${esc(it.id)}" data-date="${esc(it.date)}"`;
  return `
    <button type="button" class="list-item tappable cal-ag${past ? ' past' : ''}${isHot(it) ? ' exam' : ''}" ${attrs}>
      <span class="li-icon" data-cat="${esc(lookCat(it))}">${ic(workout ? 'dumbbell' : CAT[it.cat].icon)}</span>
      <span class="li-main">
        <span class="li-title">${esc(displayTitle(it))}</span>
        <span class="li-sub">${esc(sub.join(' · '))}</span>
      </span>
      <span class="li-end">${it._occ && it.cat !== 'birthday' ? ic('repeat', 16) : ''}${workout ? '<span class="tag" data-cat="sport">Training</span>' : ''}${ic('chevron-right', 16)}</span>
    </button>`;
}

function studyRowHtml(s, { showDate = false } = {}) {
  const color = subjectColor(s.subject);
  const sub = [showDate ? shortDay(s.date) : '', s.note].filter(Boolean).join(' · ');
  return `
    <div class="list-item cal-st-row${s.done ? ' done' : ''}" style="--subj-c:${color}">
      <button type="button" class="check${s.done ? ' on' : ''}" role="checkbox" aria-checked="${s.done}" data-act="study-toggle" data-id="${esc(s.id)}" aria-label="${esc(s.subject)} erledigt"></button>
      <button type="button" class="li-main cal-st-main" data-act="study-edit" data-id="${esc(s.id)}">
        <span class="li-title"><i class="cal-st-dot"></i>${esc(s.subject)}</span>
        ${sub ? `<span class="li-sub">${esc(sub)}</span>` : ''}
      </button>
    </div>`;
}

function dayAgendaHtml(day) {
  const today = todayISO();
  const nowMin = nowMinutes();
  const events = eventsBetween(day, day);
  const study = studyBetween(day, day);
  const exams = events.filter((e) => e.cat === 'exam');
  const examBanner = exams.length ? `
    <div class="cal-ag-exam" data-cat="exam">${ic('graduation-cap', 18)}<span>${esc(exams.map((x) => examLabel(x.title) + (x.allDay ? '' : ` · ${x._start || x.start} Uhr`)).join(' · '))}</span></div>` : '';
  const evHtml = events.length
    ? `<div class="list">${events.map((it) => agendaItemHtml(it, today, nowMin)).join('')}</div>`
    : '<p class="cal-ag-none muted small">Keine Termine.</p>';
  const stHtml = study.length ? `
    <div class="cal-ag-sec">
      <div class="cal-ag-h">${ic('book-open', 14)}Lernplan</div>
      <div class="list">${study.map((s) => studyRowHtml(s)).join('')}</div>
    </div>` : '';
  const urgent = events.filter((e) => e.urgent);
  const urgentBanner = urgent.length ? `
    <div class="cal-ag-exam" data-cat="exam">${ic('alert-triangle', 18)}<span>${esc(`Dringend: ${urgent.map((x) => x.title + (x.allDay ? '' : ` · ${x._multi ? timeText(x) : `${x.start} Uhr`}`)).join(' · ')}`)}</span></div>` : '';
  return `${holidayBannerHtml(day)}${examBanner}${urgentBanner}${evHtml}${stHtml}`;
}

function openDayAgenda(day, { onOpenDay } = {}) {
  const sheet = openSheet({
    title: dayTitle(day),
    body: '',
    footer: `
      <button type="button" class="btn" data-a-act="day">${ic('clock')}Tagesansicht</button>
      <button type="button" class="btn primary" data-a-act="new">${ic('plus')}Termin</button>`,
    className: 'v-calendar cal-sheet cal-agenda-sheet',
    onClose: () => { unsubs.forEach((u) => u()); draw.cancel(); }
  });
  const paint = () => { sheet.body.innerHTML = dayAgendaHtml(day); };
  const draw = debounce(paint, 40);
  const unsubs = [store.subscribe('events', draw), store.subscribe('studyPlan', draw)];
  paint();
  sheet.el.addEventListener('click', (e) => {
    const t = e.target instanceof Element ? e.target : null;
    if (!t) return;
    const el = t.closest('[data-act], [data-a-act]');
    if (!el) return;
    const act = el.dataset.act || el.dataset.aAct;
    switch (act) {
      case 'edit': openEdit(el.dataset.id, el.dataset.date); break;
      case 'workout': openWorkout(el.dataset.wid, el.dataset.id, el.dataset.date); break;
      case 'study-toggle': toggleStudy(el.dataset.id); break;
      case 'study-edit': { const s = store.get('studyPlan', el.dataset.id); if (s) openStudySheet({ entry: s }); break; }
      case 'day': sheet.close(); if (typeof onOpenDay === 'function') onOpenDay(day); break;
      case 'new': openEventSheet({ date: day, start: nextFullHour() }); break;
      default: break;
    }
  });
  return sheet;
}

function toggleStudy(id) {
  const s = store.get('studyPlan', id);
  if (!s) return;
  haptic(12);
  store.update('studyPlan', id, { done: !s.done });
}

function nextFullHour() {
  const h = new Date().getHours() + 1;
  return `${pad(Math.min(Math.max(h, 0), 23))}:00`;
}

// ---------- Rendering: Kopf ----------

function headerHtml(state, info) {
  const shown = state.mode === 'year' ? 'month' : state.mode;
  const seg = MODES.filter((m) => m !== 'year').map((m) => `
    <button type="button" data-mode="${m}" class="${shown === m ? 'active' : ''}" aria-pressed="${shown === m}">${MODE_LABELS[m]}</button>`).join('');
  const nav = PAGE_MODES.includes(state.mode) ? '' : `
      <div class="date-nav${state.mode === 'month' ? ' cal-mnav' : ''}">
        <button type="button" class="icon-btn" data-act="prev" aria-label="${esc(info.prevLabel)}">${ic('chevron-left', 22)}</button>
        <div class="cal-dn">
          <span class="dn-title">${esc(info.title)}</span>
          ${info.sub ? `<span class="dn-sub">${esc(info.sub)}</span>` : ''}
          <input type="date" class="cal-dn-input" value="${esc(state.cursor)}" aria-label="Datum wählen">
        </div>
        <button type="button" class="icon-btn" data-act="next" aria-label="${esc(info.nextLabel)}">${ic('chevron-right', 22)}</button>
      </div>`;
  const wd = state.mode === 'month'
    ? `<div class="cal-wdh" aria-hidden="true">${weekdayHeads(state.weekStart).map((d) => `<span>${d}</span>`).join('')}</div>`
    : '';
  return `
    <h1 class="vh-title">Kalender</h1>
    <div class="vh-actions">
      ${state.mode === 'month' ? `<button type="button" class="icon-btn" data-act="zoom-out" aria-label="Jahresansicht">${ic('grid', 20)}</button>` : ''}
      <button type="button" class="btn sm${info.showsToday ? ' hidden' : ''}" data-act="today">Heute</button>
      <button type="button" class="icon-btn" data-act="menu" aria-label="Weitere Aktionen">${ic('more', 22)}</button>
    </div>
    <div class="cal-controls">
      <div class="segmented sm cal-modes" role="group" aria-label="Ansicht">${seg}</div>
      ${nav}
    </div>
    ${wd}`;
}

function distinctCount(occs) {
  return new Set(occs.map((o) => `${o.id}|${o._spanStart || o.date}`)).size;
}

function navInfo(state, today, count) {
  const d = state.cursor;
  const rel = daysBetween(today, d);
  const relLabel = rel === 0 ? 'Heute' : rel === 1 ? 'Morgen' : rel === -1 ? 'Gestern' : `KW ${isoWeek(d)}`;
  return {
    title: `${weekdayLong(d)}, ${fmtDate(d, 'medium')}`,
    sub: `${relLabel} · ${countLabel(count)}`,
    prevLabel: 'Vorheriger Tag',
    nextLabel: 'Nächster Tag',
    showsToday: d === today
  };
}

// ---------- Rendering: Zeitraster (Tag) ----------

function hourRange(days, byDay, includeNow, nowMin) {
  let lo = DAY_START_H;
  let hi = DAY_END_H;
  days.forEach((d) => {
    (byDay.get(d) || []).forEach((it) => {
      if (it.allDay) return;
      lo = Math.min(lo, Math.floor(timeToMin(it.start) / 60));
      hi = Math.max(hi, Math.ceil(Math.max(endMinOf(it), timeToMin(it.start) + MIN_BLOCK_MIN) / 60));
    });
  });
  if (includeNow) {
    lo = Math.min(lo, Math.floor(nowMin / 60));
    hi = Math.max(hi, Math.ceil((nowMin + 1) / 60));
  }
  return { lo: Math.max(0, lo), hi: Math.min(24, Math.max(hi, lo + 1)) };
}

function actAttrs(it) {
  return isWorkoutEv(it)
    ? `data-act="workout" data-wid="${esc(it.workoutId)}" data-id="${esc(it.id)}" data-date="${esc(it.date)}"`
    : `data-act="edit" data-id="${esc(it.id)}" data-date="${esc(it.date)}"`;
}

function blockHtml(x, hh, range, today, nowMin) {
  const it = x.it;
  const top = ((x.s - range.lo * 60) / 60) * hh;
  const height = Math.max(((x.e - x.s) / 60) * hh - 2, 18);
  const left = (x.col / x.cols) * 100;
  const width = 100 / x.cols;
  const past = isPast(it, today, nowMin);
  const short = height < 34;
  const workout = isWorkoutEv(it);
  const tText = timeText(it);
  const title = displayTitle(it);
  const label = `${title}, ${tText}${it.location ? `, ${it.location}` : ''}${workout ? ', Training' : ''}`;
  const style = `top:${top.toFixed(1)}px;height:${height.toFixed(1)}px;left:calc(${left.toFixed(3)}% + 1px);width:calc(${width.toFixed(3)}% - 2px)`;
  const cls = ['cal-ev', workout ? 'workout' : '', past ? 'past' : '', short ? 'short' : '', x.cols > 1 ? 'split' : '',
    it._seg === 'start' ? 'cont-b' : '', it._seg === 'end' ? 'cont-t' : ''].filter(Boolean).join(' ');

  const firstNote = it.note ? it.note.split('\n').find((l) => l.trim()) || '' : '';
  const inner = `
      <span class="cal-ev-t">${workout ? ic('dumbbell', 13, 'cal-ev-ic') : it.urgent ? ic('alert-triangle', 13, 'cal-ev-ic') : ''}${esc(title)}</span>
      <span class="cal-ev-time">${esc(tText)}${it._occ ? ` ${ic('repeat', 11, 'cal-ev-rep')}` : ''}</span>
      ${it.location ? `<span class="cal-ev-meta">${ic('map-pin', 12)}<span>${esc(it.location)}</span></span>` : ''}
      ${firstNote ? `<span class="cal-ev-note">${esc(firstNote.slice(0, 140))}</span>` : ''}`;
  return `<button type="button" class="${cls}" data-cat="${esc(lookCat(it))}" ${actAttrs(it)} style="${style}" aria-label="${esc(label)}">${inner}</button>`;
}

function alldayBarHtml(p) {
  const it = p.it;
  const workout = isWorkoutEv(it);
  const title = displayTitle(it) + (it.cat === 'birthday' && it._age ? ` (${it._age})` : '');
  const cls = ['cal-ad', workout ? 'workout' : '', p.contL ? 'cont-l' : '', p.contR ? 'cont-r' : ''].filter(Boolean).join(' ');
  const style = `grid-column:${p.c0 + 2} / span ${p.len};grid-row:${p.lane + 1}`;
  const label = `${title}, ${it._multi ? multiRangeText(it) : 'ganztägig'}`;
  const ico = workout ? ic('dumbbell', 11, 'cal-ev-ic') : it.cat === 'birthday' ? ic('cake', 11, 'cal-ev-ic') : it.cat === 'exam' ? ic('graduation-cap', 11, 'cal-ev-ic') : it.urgent ? ic('alert-triangle', 11, 'cal-ev-ic') : '';
  return `<button type="button" class="${cls}" data-cat="${esc(lookCat(it))}" ${actAttrs(it)} style="${style}" aria-label="${esc(label)}">${ico}<span>${esc(title)}</span></button>`;
}

function gridHtml(day, byDay, today) {
  const hh = HOUR_H;
  const days = [day];
  const nowMin = nowMinutes();
  const isT = day === today;
  const items = byDay.get(day) || [];
  const range = hourRange(days, byDay, isT, nowMin);
  const bodyH = (range.hi - range.lo) * hh;

  const heads = `
      <div class="cal-dh${isT ? ' today' : ''}${items.some(isHot) ? ' exam' : ''}">
        <span class="cal-dh-wd">${esc(weekdayLong(day))}</span>
        <span class="cal-dh-n">${Number(day.slice(8, 10))}</span>
      </div>`;

  const adItems = items.filter((it) => it.allDay);
  let allday = '';
  if (adItems.length) {
    const lay = layoutLanes(days, adItems, 99);
    const rows = Math.max(1, lay.lanes);
    allday = `
      <div class="cal-allday" style="--ad-rows:${rows}">
        <div class="cal-gutter cal-ad-label" style="grid-row:1 / span ${rows}">ganzt.</div>
        ${lay.placed.map(alldayBarHtml).join('')}
      </div>`;
  }

  const labels = [];
  for (let h = range.lo; h <= range.hi; h++) {
    labels.push(`<span class="cal-hl${h === range.lo ? ' first' : ''}" style="top:${(h - range.lo) * hh}px">${pad(h)}:00</span>`);
  }

  const cols = days.map((d) => {
    const timed = (byDay.get(d) || []).filter((it) => !it.allDay);
    const blocks = layoutDay(timed).map((x) => blockHtml(x, hh, range, today, nowMin)).join('');
    const nowLine = d === today && nowMin >= range.lo * 60 && nowMin <= range.hi * 60
      ? `<div class="cal-now" style="top:${(((nowMin - range.lo * 60) / 60) * hh).toFixed(1)}px" aria-hidden="true"></div>`
      : '';
    return `<div class="cal-col${d === today ? ' today' : ''}${d < today ? ' past' : ''}" data-day="${d}" aria-label="${esc(fmtDate(d, 'long'))}">${blocks}${nowLine}</div>`;
  }).join('');

  return {
    range,
    hh,
    html: `
      <div class="cal-grid is-day" style="--hh:${hh}px;--cols:${days.length}">
        <div class="cal-scroll">
          <div class="cal-top">
            <div class="cal-head"><div class="cal-gutter"></div>${heads}</div>
            ${allday}
          </div>
          <div class="cal-body">
            <div class="cal-gutter cal-hours" style="height:${bodyH}px" aria-hidden="true">${labels.join('')}</div>
            <div class="cal-cols" style="height:${bodyH}px">${cols}</div>
          </div>
        </div>
      </div>`
  };
}

/** Überlappende Blöcke nebeneinander: liefert {it, s, e, col, cols}. */
function layoutDay(items) {
  const sorted = items
    .map((it) => {
      const s = timeToMin(it.start);
      return { it, s, e: Math.max(endMinOf(it), s + MIN_BLOCK_MIN) };
    })
    .sort((a, b) => a.s - b.s || b.e - a.e);
  const result = [];
  let cluster = [];
  let columns = [];
  let clusterEnd = -1;
  const flush = () => {
    const n = columns.length;
    cluster.forEach((x) => { x.cols = n; });
    cluster = [];
    columns = [];
    clusterEnd = -1;
  };
  sorted.forEach((x) => {
    if (cluster.length && x.s >= clusterEnd) flush();
    let col = columns.findIndex((end) => end <= x.s);
    if (col === -1) {
      col = columns.length;
      columns.push(x.e);
    } else {
      columns[col] = x.e;
    }
    x.col = col;
    cluster.push(x);
    result.push(x);
    clusterEnd = Math.max(clusterEnd, x.e);
  });
  flush();
  return result;
}

// ---------- Rendering: Wochenübersicht ----------

function countdownBadge(n) {
  if (n <= 0) return '<span class="cal-cd today"><span class="cal-cd-n">Heute</span></span>';
  if (n === 1) return '<span class="cal-cd soon"><span class="cal-cd-n">Morgen</span></span>';
  return `<span class="cal-cd${n <= 7 ? ' soon' : ''}"><span class="cal-cd-n num">${n}</span><span class="cal-cd-l">Tage</span></span>`;
}

// ---------- Feiertage ----------

/** Feiertag als Anzeige-Balken fürs Monatsraster – kein Termin, taucht in eventsBetween() nicht auf. */
function holidayOccs(day) {
  const h = holidayOn(day);
  return h ? [{ id: `holiday-${day}`, date: day, title: h.short, cat: 'holiday', allDay: true, start: '', end: '', _holiday: true, _multi: false }] : [];
}

function holidayBannerHtml(day) {
  const h = holidayOn(day);
  if (!h) return '';
  return `
    <div class="cal-holiday" data-cat="holiday">${ic('sun', 18)}<span><b>${esc(h.name)}</b>${h.note ? `<small>${esc(h.note)}</small>` : ''}</span></div>`;
}

// ---------- Rendering: Monat (endlos) ----------

/** Leerer Monat mit fester Höhe (--rows). Tage und Termine kommen erst beim Annähern (fillMonth). */
function monthSectionHtml(key, ws, today) {
  const first = `${key}-01`;
  const rows = Math.ceil((colOf(first, ws) + Number(endOfMonth(first).slice(8, 10))) / 7);
  const [y, m] = key.split('-').map(Number);
  const isCur = key === monthKey(today);
  const showYear = String(y) !== today.slice(0, 4);
  return `
    <section class="cal-ms${isCur ? ' current' : ''}" data-month="${key}" style="--rows:${rows}" aria-label="${esc(`${MONTHS[m - 1]} ${y}`)}">
      <h2 class="cal-ms-title"><span>${MONTHS[m - 1]}</span>${showYear ? ` <span class="cal-ms-y">${y}</span>` : ''}</h2>
      <div class="cal-ms-grid"></div>
    </section>`;
}

function monthGridHtml(key, ws, today, sel) {
  const first = `${key}-01`;
  const lead = colOf(first, ws);
  const rows = Math.ceil((lead + Number(endOfMonth(first).slice(8, 10))) / 7);
  let html = '';
  for (let r = 0; r < rows; r++) {
    const rowStart = addDays(first, r * 7 - lead);
    let cells = '';
    for (let c = 0; c < 7; c++) {
      const d = addDays(rowStart, c);
      if (d.slice(0, 7) !== key) continue;
      const cls = ['cal-md', d === today ? 'today' : '', d === sel ? 'sel' : '', d < today ? 'past' : ''].filter(Boolean).join(' ');
      cells += `<button type="button" class="${cls}" data-act="day" data-day="${d}" style="grid-column:${c + 1}" aria-label="${esc(fmtDate(d, 'long'))}"><span class="cal-mdn">${Number(d.slice(8, 10))}</span></button>`;
    }
    html += `<div class="cal-wk" data-from="${rowStart}">${cells}<div class="cal-wk-fill" aria-hidden="true"></div></div>`;
  }
  return html;
}

function monthsHtml(fromKey, toKey, ws, today) {
  let html = '';
  for (let k = fromKey; k <= toKey; k = monthOffset(k, 1)) html += monthSectionHtml(k, ws, today);
  return html;
}

/** Füllt eine Monats-Section mit Tagen, Balken, Termin-Labels und Lernplan-Fächern. */
function fillMonth(section, { ws, today, sel }) {
  const key = section.dataset.month;
  if (!section.dataset.filled) section.querySelector('.cal-ms-grid').innerHTML = monthGridHtml(key, ws, today, sel);
  const first = `${key}-01`;
  const last = endOfMonth(first);
  const occs = eventsBetween(first, last);
  const study = studyBetween(first, last);
  const byDay = new Map();
  occs.forEach((o) => {
    if (!byDay.has(o.date)) byDay.set(o.date, []);
    byDay.get(o.date).push(o);
  });
  const studyByDay = new Map();
  study.forEach((s) => {
    if (!studyByDay.has(s.date)) studyByDay.set(s.date, []);
    studyByDay.get(s.date).push(s);
  });

  section.querySelectorAll('.cal-wk').forEach((row) => {
    const rowStart = row.dataset.from;
    const days = [];
    for (let c = 0; c < 7; c++) {
      const d = addDays(rowStart, c);
      days.push(d.slice(0, 7) === key ? d : null);
    }
    const rowOccs = days.filter(Boolean).flatMap((d) => holidayOccs(d).concat(byDay.get(d) || []));
    const lay = layoutLanes(days, rowOccs, LANES_MONTH);
    let html = lay.placed.map((p) => {
      const it = p.it;
      const bar = it.allDay || it._multi;
      const cls = ['cal-mb', bar ? 'bar' : 'ev', p.contL ? 'cont-l' : '', p.contR ? 'cont-r' : '', isWorkoutEv(it) ? 'workout' : ''].filter(Boolean).join(' ');
      return `<span class="${cls}" data-cat="${esc(lookCat(it))}" style="grid-column:${p.c0 + 1} / span ${p.len};grid-row:${p.lane + 2}">${esc(displayTitle(it))}</span>`;
    }).join('');
    html += lay.hidden.map((n, c) => (n > 0 ? `<span class="cal-mmore" style="grid-column:${c + 1};grid-row:1">+${n}</span>` : '')).join('');
    days.forEach((d, c) => {
      if (!d) return;
      const list = studyByDay.get(d);
      if (!list || !list.length) return;
      const firstS = list[0];
      const allDone = list.every((s) => s.done);
      html += `<span class="cal-mst${allDone ? ' done' : ''}" style="grid-column:${c + 1};grid-row:${LANES_MONTH + 2};--subj-c:${subjectColor(firstS.subject)}">${esc(firstS.subject)}${list.length > 1 ? `<b>+${list.length - 1}</b>` : ''}</span>`;
    });
    const fill = row.querySelector('.cal-wk-fill');
    if (fill) fill.innerHTML = html;

    row.querySelectorAll('.cal-md').forEach((btn) => {
      const d = btn.dataset.day;
      const items = byDay.get(d) || [];
      const sCount = (studyByDay.get(d) || []).length;
      btn.classList.toggle('exam', items.some(isHot));
      btn.classList.toggle('has-ev', items.length > 0);
      const holiday = holidayOn(d);
      btn.classList.toggle('holiday', Boolean(holiday));
      const parts = [fmtDate(d, 'long'), holiday ? `Feiertag: ${holiday.name}` : '', countLabel(distinctCount(items))].filter(Boolean);
      if (sCount) parts.push(sCount === 1 ? '1 Fach im Lernplan' : `${sCount} Fächer im Lernplan`);
      btn.setAttribute('aria-label', parts.join(', '));
    });
  });
  section.dataset.filled = '1';
}

// ---------- Rendering: Lernplan ----------

function studyViewHtml(today, showPast) {
  const all = allStudy();
  const exams = examsBetween(today, addDays(today, 730)).filter((x) => (x._spanStart || x.date) >= today);
  const todays = all.filter((s) => s.date === today);
  const upcoming = all.filter((s) => s.date >= today);
  const past = all.filter((s) => s.date < today);
  const nextExam = exams[0] || null;

  // Heute lernen
  let heroMain;
  if (todays.length) {
    heroMain = `<div class="cal-st-today">${todays.map((s) => `
      <div class="cal-st-trow${s.done ? ' done' : ''}" style="--subj-c:${subjectColor(s.subject)}">
        <button type="button" class="check${s.done ? ' on' : ''}" role="checkbox" aria-checked="${s.done}" data-act="study-toggle" data-id="${esc(s.id)}" aria-label="${esc(s.subject)} erledigt"></button>
        <button type="button" class="cal-st-big" data-act="study-edit" data-id="${esc(s.id)}">
          <span class="cal-st-subj-name">${esc(s.subject)}</span>
          ${s.note ? `<span class="cal-st-note">${esc(s.note)}</span>` : ''}
        </button>
      </div>`).join('')}</div>`;
  } else {
    const next = all.find((s) => s.date > today);
    heroMain = `
      <div class="cal-st-none">${all.length ? 'Heute ist nichts geplant.' : 'Noch kein Lernplan.'}</div>
      ${next ? `<div class="cal-st-next" style="--subj-c:${subjectColor(next.subject)}"><i class="cal-st-dot"></i>Als Nächstes: <strong>${esc(next.subject)}</strong> · ${esc(dayTitle(next.date, today))}</div>` : ''}`;
  }
  const doneToday = todays.length && todays.every((s) => s.done);
  const hero = `
    <section class="section">
      <div class="card pad cal-st-hero${doneToday ? ' all-done' : ''}">
        <div class="cal-st-kicker">${doneToday ? `${ic('circle-check', 14)}Heute geschafft` : 'Heute lernen'}</div>
        ${heroMain}
        ${nextExam ? `
          <button type="button" class="cal-st-examline" data-act="edit" data-id="${esc(nextExam.id)}" data-date="${esc(nextExam.date)}" data-cat="exam">
            ${ic('graduation-cap', 16)}<span>${esc(examCountdown(nextExam, today))}</span>
          </button>` : ''}
      </div>
    </section>`;

  // Klausuren
  const examList = exams.length
    ? `<div class="list">${exams.slice(0, 12).map((x) => {
      const d = x._spanStart || x.date;
      const n = daysBetween(today, d);
      const sub = [dayTitle(d, today), x.allDay ? '' : `${x._start} Uhr`, x.location].filter(Boolean).join(' · ');
      return `
        <button type="button" class="list-item tappable cal-exam" data-act="edit" data-id="${esc(x.id)}" data-date="${esc(x.date)}">
          <span class="li-icon" data-cat="exam">${ic('graduation-cap')}</span>
          <span class="li-main"><span class="li-title">${esc(examLabel(x.title))}</span><span class="li-sub">${esc(sub)}</span></span>
          <span class="li-end">${countdownBadge(n)}</span>
        </button>`;
    }).join('')}</div>`
    : '<p class="small muted cal-st-hint">Trag deine Klausuren ein – dann siehst du hier den Countdown.</p>';
  const examSec = `
    <section class="section">
      <div class="section-head">
        <h2 class="section-title">Klausuren</h2>
        <button type="button" data-act="exam-add">${ic('plus', 16)}Klausur</button>
      </div>
      ${examList}
    </section>`;

  if (!all.length) {
    return `${hero}${examSec}
      <section class="section">
        <div class="card pad cal-empty">
          <div class="empty">
            <div class="empty-icon">${ic('book-open', 28)}</div>
            <div class="empty-title">Lernplan anlegen</div>
            <div class="empty-text">Trag pro Tag ein Fach ein – oder füg einen fertigen Plan als Text ein, z. B. von Claude erstellt.</div>
            <div class="hstack gap-2 mt-3 cal-empty-actions">
              <button type="button" class="btn primary" data-act="study-import">${ic('upload')}Plan einfügen</button>
              <button type="button" class="btn ghost" data-act="study-add">${ic('plus')}Fach eintragen</button>
            </div>
          </div>
        </div>
      </section>`;
  }

  // Fächer-Übersicht
  const stats = new Map();
  all.forEach((s) => {
    const k = subjectKey(s.subject);
    if (!stats.has(k)) stats.set(k, { name: s.subject, total: 0, done: 0 });
    const st = stats.get(k);
    st.total++;
    if (s.done) st.done++;
  });
  const subjHtml = `<div class="cal-st-subjects">${Array.from(stats.values())
    .sort((a, b) => a.name.localeCompare(b.name, 'de'))
    .map((s) => `<span class="cal-st-subj" style="--subj-c:${subjectColor(s.name)}"><i class="cal-st-dot"></i>${esc(s.name)}<span class="num">${s.done}/${s.total}</span></span>`).join('')}</div>`;

  const group = (list, reverse) => {
    const days = uniq(list.map((s) => s.date));
    if (reverse) days.reverse();
    return days.map((d) => `
      <div class="cal-st-day${d === today ? ' today' : ''}">
        <div class="cal-st-dh">${esc(dayTitle(d, today))}</div>
        <div class="list">${list.filter((s) => s.date === d).map((s) => studyRowHtml(s)).join('')}</div>
      </div>`).join('');
  };

  const planSec = `
    <section class="section">
      <div class="section-head">
        <h2 class="section-title">Plan</h2>
        <button type="button" data-act="study-import">${ic('upload', 16)}Einfügen</button>
      </div>
      ${subjHtml}
      ${upcoming.length ? group(upcoming, false) : '<p class="small muted cal-st-hint">Keine kommenden Einträge.</p>'}
      ${past.length ? `
        <button type="button" class="btn ghost sm cal-st-pastbtn" data-act="study-past" aria-expanded="${showPast}">
          ${ic(showPast ? 'chevron-up' : 'chevron-down', 16)}${showPast ? 'Vergangene ausblenden' : `Vergangene anzeigen (${past.length})`}
        </button>
        ${showPast ? `<div class="cal-st-past">${group(past, true)}</div>` : ''}` : ''}
    </section>`;

  return `${hero}${examSec}${planSec}`;
}

// ---------- View ----------

function readMode(v) {
  if (v === 'lernplan') return 'study';
  return MODES.includes(v) ? v : DEFAULT_MODE;
}

function weekStartSetting() {
  const ws = Number(store.settings().weekStart);
  return ws === 0 ? 0 : 1;
}

export default {
  id: 'calendar',
  title: 'Kalender',
  mount(root, params) {
    const p = params && typeof params.get === 'function' ? params : new URLSearchParams();
    const today0 = todayISO();
    const state = {
      mode: readMode(p.get('view')),
      cursor: isValidISO(p.get('date')) ? p.get('date') : today0,
      weekStart: weekStartSetting(),
      autoScroll: true,
      anim: '',
      showPast: false,
      journal: {
        view: JOURNAL_VIEWS.includes(p.get('mode')) ? p.get('mode') : 'month',
        month: `${(isValidISO(p.get('date')) ? p.get('date') : today0).slice(0, 7)}-01`,
        range: '7d',            // Schlaf: Reiter der Verlauf-Karte
        limit: NIGHTS_STEP      // Schlaf: Nächte in der Liste
      }
    };
    let alive = true;
    let lastToday = today0;
    let gridMeta = null;

    // Monats-Zustand (endloses Scrollen)
    const M = { root: null, sections: [], first: '', last: '', io: null, ws: 1, today: '', visible: '', raf: 0 };
    // Solange ein Sheet offen ist, sperrt ui.js das Scrollen (body fixed → scrollY = 0): Position dann nicht auswerten.
    const scrollLocked = () => document.body.classList.contains('sheet-open');

    root.innerHTML = `
      <header class="view-header cal-header"></header>
      <div class="view-body cal-main"></div>
      <button type="button" class="fab" data-act="fab" aria-label="Neuer Termin">${ic('plus', 26)}</button>`;
    const headerEl = root.querySelector('.cal-header');
    const mainEl = root.querySelector('.cal-main');
    const fabEl = root.querySelector('.fab');

    const syncHash = () => {
      const showDate = !PAGE_MODES.includes(state.mode) && state.cursor !== todayISO();
      const hash = buildHash('calendar', {
        date: showDate ? state.cursor : '',
        view: state.mode !== DEFAULT_MODE ? state.mode : '',
        mode: state.mode === 'journal' && state.journal.view !== 'month' ? state.journal.view : ''
      });
      if (location.hash !== hash) {
        try { history.replaceState(history.state, '', hash); } catch (e) { /* ignorieren */ }
      }
    };

    // ----- Monat -----

    const headerHeight = () => headerEl.getBoundingClientRect().height || 0;

    const fill = (section) => fillMonth(section, { ws: M.ws, today: M.today, sel: state.cursor });

    const teardownMonth = () => {
      if (M.io) { M.io.disconnect(); M.io = null; }
      if (M.raf) { cancelAnimationFrame(M.raf); M.raf = 0; }
      M.root = null;
      M.sections = [];
      M.visible = '';
    };

    /**
     * Alle Monate stehen von Anfang an als leere Blöcke mit fester Höhe da. So muss beim Scrollen nie
     * etwas darüber eingefügt werden – das hat die Position früher um Jahre verschoben.
     */
    const buildMonths = (anchorKey) => {
      teardownMonth();
      const today = todayISO();
      mainEl.innerHTML = '<div class="cal-months"></div>';
      M.root = mainEl.firstElementChild;
      M.ws = state.weekStart;
      M.today = today;
      M.first = monthOffset(anchorKey, -12 * YEARS_AROUND);
      M.last = monthOffset(anchorKey, 12 * YEARS_AROUND);
      M.root.innerHTML = monthsHtml(M.first, M.last, M.ws, today);
      M.sections = Array.from(M.root.children);
      M.io = new IntersectionObserver((entries) => {
        entries.forEach((en) => {
          const sec = en.target;
          if (en.isIntersecting) {
            if (!sec.dataset.filled) fill(sec);
          } else if (sec.dataset.filled) {
            sec.querySelector('.cal-ms-grid').innerHTML = '';
            delete sec.dataset.filled;
          }
        });
      }, { rootMargin: '1200px 0px 1200px 0px' });
      M.sections.forEach((sec) => M.io.observe(sec));
    };

    const monthSection = (key) => M.sections.find((sec) => sec.dataset.month === key) || null;

    const visibleMonthKey = () => {
      if (!M.sections.length) return '';
      const limit = headerEl.getBoundingClientRect().bottom + 80;
      let lo = 0;
      let hi = M.sections.length - 1;
      while (lo < hi) {
        const mid = Math.ceil((lo + hi) / 2);
        if (M.sections[mid].getBoundingClientRect().top <= limit) lo = mid;
        else hi = mid - 1;
      }
      return M.sections[lo].dataset.month;
    };

    const updateMonthHeader = () => {
      if (state.mode !== 'month' || !M.root || scrollLocked()) return;
      const key = visibleMonthKey();
      if (!key) return;
      const todayBtn = headerEl.querySelector('[data-act="today"]');
      if (todayBtn) todayBtn.classList.toggle('hidden', key === monthKey(todayISO()));
      if (key === M.visible) return;
      M.visible = key;
      const first = `${key}-01`;
      const titleEl = headerEl.querySelector('.dn-title');
      const subEl = headerEl.querySelector('.dn-sub');
      if (titleEl) titleEl.textContent = fmtDate(first, 'month');
      if (subEl) subEl.textContent = countLabel(distinctCount(eventsBetween(first, endOfMonth(first)).filter((e) => e.date.slice(0, 7) === key)));
    };

    const scrollToMonth = (key, smooth = false) => {
      if (!M.root) return;
      if (key < M.first || key > M.last) buildMonths(key);
      const idx = M.sections.indexOf(monthSection(key));
      if (idx === -1) return;
      // Ziel sofort füllen, damit beim Öffnen und Springen kein leerer Monat aufblitzt.
      M.sections.slice(Math.max(0, idx - 1), idx + 3).forEach((sec) => { if (!sec.dataset.filled) fill(sec); });
      const top = M.sections[idx].getBoundingClientRect().top;
      const y = window.scrollY + top - headerHeight() + 1;
      const near = Math.abs(top) < window.innerHeight * 2.5;
      window.scrollTo({ top: Math.max(0, y), behavior: smooth && near ? 'smooth' : 'auto' });
      updateMonthHeader(); // nach einem Neuaufbau kann die Position gleich bleiben → kein scroll-Ereignis
    };

    const selectDay = (day) => {
      if (!M.root) return;
      M.root.querySelectorAll('.cal-md.sel').forEach((b) => b.classList.remove('sel'));
      const btn = M.root.querySelector(`.cal-md[data-day="${day}"]`);
      if (btn) btn.classList.add('sel');
    };

    const onScroll = () => {
      if (M.raf || state.mode !== 'month' || !M.root || scrollLocked()) return;
      M.raf = requestAnimationFrame(() => {
        M.raf = 0;
        if (alive && !scrollLocked()) updateMonthHeader();
      });
    };
    window.addEventListener('scroll', onScroll, { passive: true });

    const renderMonthMode = () => {
      const today = todayISO();
      const stale = M.ws !== state.weekStart || M.today !== today;
      const needBuild = !M.root || !M.root.isConnected || (stale && !scrollLocked());
      const anchor = M.root && M.visible ? M.visible : monthKey(state.cursor);
      headerEl.innerHTML = headerHtml(state, {
        title: fmtDate(`${anchor}-01`, 'month'),
        sub: '',
        prevLabel: 'Vorheriger Monat',
        nextLabel: 'Nächster Monat',
        showsToday: anchor === monthKey(today)
      });
      if (needBuild) {
        buildMonths(anchor);
        scrollToMonth(anchor);
      } else {
        M.root.querySelectorAll('.cal-ms[data-filled]').forEach(fill);
        selectDay(state.cursor);
      }
      if (!scrollLocked()) M.visible = '';
      updateMonthHeader();
    };

    // ----- Allgemeines Rendern -----

    const render = () => {
      if (!alive) return;
      const today = todayISO();
      lastToday = today;
      state.weekStart = weekStartSetting();
      root.dataset.calMode = state.mode;
      fabEl.setAttribute('aria-label', state.mode === 'study' ? 'Fach eintragen' : 'Neuer Termin');
      fabEl.classList.toggle('hidden', state.mode === 'journal');   // dort trägt man über die Karte oben oder den Tag ein

      if (state.mode === 'month') {
        gridMeta = null;
        renderMonthMode();
        syncHash();
        return;
      }
      if (M.root) teardownMonth();

      if (state.mode === 'year') {
        gridMeta = null;
        const y = state.cursor.slice(0, 4);
        const byDay = new Map();
        eventsBetween(`${y}-01-01`, `${y}-12-31`).forEach((ev) => byDay.set(ev.date, byDay.get(ev.date) === 'exam' || lookCat(ev) === 'exam' ? 'exam' : 'on'));
        const n = byDay.size;
        headerEl.innerHTML = headerHtml(state, {
          title: y,
          sub: n ? `${n} ${n === 1 ? 'Tag' : 'Tage'} mit Terminen` : 'Keine Termine',
          prevLabel: 'Voriges Jahr',
          nextLabel: 'Nächstes Jahr',
          showsToday: y === today.slice(0, 4)
        });
        mainEl.innerHTML = `<div class="cal-content cal-year${state.anim ? ` ${state.anim}` : ''}">${yearGridHtml(y, state.weekStart, {
          attrs: 'data-act="year-month"',
          count: (list) => list.filter((d) => byDay.has(d)).length,
          countLabel: (k) => (k === 1 ? '1 Tag mit Terminen' : `${k} Tage mit Terminen`),
          dayAttrs: (d) => `class="${byDay.has(d) ? `on${byDay.get(d) === 'exam' ? ' hot' : ''}` : ''}${d === today ? ' today' : ''}"`
        })}</div>`;
        state.anim = '';
        syncHash();
        return;
      }

      if (state.mode === 'study') {
        gridMeta = null;
        headerEl.innerHTML = headerHtml(state, { showsToday: true });
        mainEl.innerHTML = `<div class="cal-content cal-study">${studyViewHtml(today, state.showPast)}</div>`;
        syncHash();
        return;
      }

      if (state.mode === 'journal') {
        gridMeta = null;
        headerEl.innerHTML = headerHtml(state, { showsToday: true });
        mainEl.innerHTML = `<div class="cal-content">${journalViewHtml({ today, weekStart: state.weekStart, ...state.journal })}</div>`;
        syncHash();
        return;
      }

      // Tag
      const oldScroll = mainEl.querySelector('.cal-scroll');
      const keepHour = oldScroll && gridMeta && !state.autoScroll
        ? gridMeta.range.lo + oldScroll.scrollTop / gridMeta.hh
        : null;

      const day = state.cursor;
      const events = eventsBetween(day, day).filter((it) => it.date === day);
      const study = studyBetween(day, day);
      headerEl.innerHTML = headerHtml(state, navInfo(state, today, distinctCount(events)));

      const grid = gridHtml(day, new Map([[day, events]]), today);
      gridMeta = grid;
      let html = holidayBannerHtml(day) + grid.html;
      if (study.length) {
        html += `
            <section class="section">
              <div class="section-head"><h2 class="section-title">Lernplan</h2></div>
              <div class="list">${study.map((s) => studyRowHtml(s)).join('')}</div>
            </section>`;
      }
      if (!events.length && !study.length) {
        html += `<p class="cal-day-empty small muted">${ic('sparkles', 16)}<span>Nichts geplant. Tippe ins Raster, um einen Termin anzulegen.</span></p>`;
      }
      mainEl.innerHTML = `<div class="cal-content${state.anim ? ` ${state.anim}` : ''}">${html}</div>`;
      state.anim = '';

      const scroller = mainEl.querySelector('.cal-scroll');
      if (scroller && gridMeta) {
        let targetHour;
        if (state.autoScroll) {
          if (day === today) {
            targetHour = nowMinutes() / 60 - 1;
          } else {
            const timed = events.filter((it) => !it.allDay);
            const earliest = timed.length ? Math.min(...timed.map((it) => timeToMin(it.start))) / 60 : 8;
            targetHour = Math.min(8, earliest - 0.5);
          }
          targetHour = Math.max(gridMeta.range.lo, targetHour);
        } else {
          targetHour = keepHour;
        }
        if (targetHour !== null && targetHour !== undefined) {
          scroller.scrollTop = Math.max(0, (targetHour - gridMeta.range.lo) * gridMeta.hh);
        }
      }
      state.autoScroll = false;
      syncHash();
    };
    const scheduleRender = debounce(render, 40);

    const step = (dir) => {
      if (state.mode === 'month') {
        const key = monthOffset(M.visible || monthKey(state.cursor), dir);
        haptic(6);
        scrollToMonth(key, true);
        return;
      }
      if (state.mode === 'day') state.cursor = addDays(state.cursor, dir);
      else if (state.mode === 'year') state.cursor = `${Number(state.cursor.slice(0, 4)) + dir}-01-01`;
      else return;
      state.anim = dir > 0 ? 'anim-next' : 'anim-prev';
      haptic(6);
      render();
    };

    const setMode = (mode) => {
      if (!MODES.includes(mode) || mode === state.mode) return;
      const wasMonth = state.mode === 'month';
      state.mode = mode;
      state.autoScroll = true;
      if (wasMonth) teardownMonth();
      window.scrollTo(0, 0);
      render();
    };

    /** Zoomen: Jahr ↔ Monat ↔ Tag. day = Tag oder Monat unter den Fingern. */
    const zoom = (out, day = '') => {
      if (state.mode === 'month') {
        const key = M.visible || monthKey(state.cursor);
        if (out) {
          if (monthKey(state.cursor) !== key) state.cursor = `${key}-01`;
          state.anim = 'anim-out';
          setMode('year');
        } else {
          state.anim = 'anim-in';
          openDay(isValidISO(day) ? day : monthKey(state.cursor) === key ? state.cursor : `${key}-01`);
        }
      } else if (state.mode === 'day' && out) setMode('month');
      else if (state.mode === 'year' && !out) openMonth(isValidISO(day) ? day : state.cursor);
      else return;
      haptic(8);
    };

    const openMonth = (first) => {
      const t = todayISO();
      state.cursor = monthKey(first) === monthKey(t) ? t : first;
      setMode('month');
    };

    const openDay = (day) => {
      if (!isValidISO(day)) return;
      state.cursor = day;
      if (state.mode === 'month') teardownMonth();
      state.mode = 'day';
      state.autoScroll = true;
      window.scrollTo(0, 0);
      haptic(6);
      render();
    };

    const goToday = () => {
      const today = todayISO();
      const before = state.cursor;
      state.cursor = today;
      haptic(6);
      if (state.mode === 'month') {
        selectDay(today);
        scrollToMonth(monthKey(today), true);
        syncHash();
        return;
      }
      state.autoScroll = true;
      state.anim = before < today ? 'anim-next' : before > today ? 'anim-prev' : '';
      render();
    };

    const openMenu = async () => {
      const pastCount = state.mode === 'study' ? store.where('studyPlan', (s) => validStudy(s) && s.date < todayISO()).length : 0;
      const actions = [
        { label: 'Geburtstag hinzufügen', value: 'bday-add', icon: ic('cake') },
        { label: 'Nächste Geburtstage', value: 'bday-list', icon: ic('gift') },
        { label: 'Klausur hinzufügen', value: 'exam-add', icon: ic('graduation-cap') },
        { label: 'Fach in den Lernplan', value: 'study-add', icon: ic('book-open') },
        { label: 'Lernplan einfügen', sub: 'Text mit Daten und Fächern', value: 'study-import', icon: ic('upload') }
      ];
      if (pastCount) actions.push({ label: 'Vergangene Lerneinträge löschen', sub: `${pastCount} ${pastCount === 1 ? 'Eintrag' : 'Einträge'}`, value: 'study-clear', icon: ic('trash'), danger: true });
      const v = await actionSheet({ title: 'Kalender', actions });
      if (!alive || !v) return;
      runAction(v);
    };

    const clearPastStudy = async () => {
      const ids = store.where('studyPlan', (s) => validStudy(s) && s.date < todayISO()).map((s) => s.id);
      if (!ids.length) return;
      const ok = await confirmDialog({
        title: 'Vergangene Einträge löschen?',
        message: `${ids.length} ${ids.length === 1 ? 'Lerneintrag vor heute wird' : 'Lerneinträge vor heute werden'} entfernt.`,
        confirmText: 'Löschen',
        danger: true
      });
      if (!ok) return;
      const removed = store.removeMany('studyPlan', ids);
      if (removed.length) toast(`${removed.length} gelöscht`, { actionText: 'Rückgängig', onAction: () => store.restoreMany('studyPlan', removed) });
    };

    const runAction = (v) => {
      switch (v) {
        case 'bday-add': openBirthdaySheet(); break;
        case 'bday-list': openBirthdayList(); break;
        case 'exam-add': openExamSheet(); break;
        case 'study-add': openStudySheet({ date: state.mode === 'study' ? todayISO() : state.cursor }); break;
        case 'study-import': openStudyImportSheet(); break;
        case 'study-clear': clearPastStudy(); break;
        default: break;
      }
    };

    const offs = [];

    offs.push(on(root, 'click', '[data-mode]', (e, el) => {
      haptic(6);
      setMode(el.dataset.mode);
    }));

    offs.push(on(root, 'click', '[data-act]', (e, el) => {
      const act = el.dataset.act;
      switch (act) {
        case 'prev': step(-1); break;
        case 'next': step(1); break;
        case 'today': goToday(); break;
        case 'menu': haptic(6); openMenu(); break;
        case 'zoom-out': zoom(true); break;
        case 'year-month': haptic(6); openMonth(el.dataset.month); break;
        case 'day': {
          const day = el.dataset.day;
          if (!isValidISO(day)) break;
          state.cursor = day;
          selectDay(day);
          syncHash();
          haptic(6);
          openDayAgenda(day, { onOpenDay: openDay });
          break;
        }
        case 'fab':
          if (state.mode === 'study') openStudySheet({ date: todayISO() });
          else openEventSheet({ date: state.cursor, start: nextFullHour() });
          break;
        case 'jr-open':
          haptic(6);
          openJournalSheet(el.dataset.day);
          break;
        case 'jr-view':
          haptic(6);
          state.journal.view = JOURNAL_VIEWS.includes(el.dataset.view) ? el.dataset.view : 'month';
          render();
          break;
        case 'jr-step': {
          const thisMonth = `${monthKey(todayISO())}-01`;
          const next = addMonths(state.journal.month, Number(el.dataset.step) * (state.journal.view === 'year' ? 12 : 1));
          state.journal.month = next > thisMonth ? thisMonth : next;
          haptic(6);
          render();
          break;
        }
        case 'jr-month':
          haptic(6);
          state.journal.month = el.dataset.month;
          state.journal.view = 'month';
          window.scrollTo(0, 0);
          render();
          break;
        case 'sl-open':
          haptic(6);
          openSleepSheet(el.dataset.day);
          break;
        case 'sl-more':
          state.journal.limit += NIGHTS_STEP;
          render();
          break;
        case 'trend-range':
          haptic(6);
          state.journal.range = el.dataset.range;
          state.journal.limit = NIGHTS_STEP;
          render();
          break;
        case 'new':
          openEventSheet({ date: isValidISO(el.dataset.day) ? el.dataset.day : state.cursor, start: nextFullHour() });
          break;
        case 'edit':
          openEdit(el.dataset.id, el.dataset.date);
          break;
        case 'workout':
          openWorkout(el.dataset.wid, el.dataset.id, el.dataset.date);
          break;
        case 'study-toggle':
          toggleStudy(el.dataset.id);
          break;
        case 'study-edit': {
          const s = store.get('studyPlan', el.dataset.id);
          if (s) openStudySheet({ entry: s });
          break;
        }
        case 'study-past':
          state.showPast = !state.showPast;
          render();
          break;
        case 'bday-list':
        case 'exam-add':
        case 'study-add':
        case 'study-import':
          runAction(act);
          break;
        default:
          break;
      }
    }));

    // Tap auf leeren Slot → neuer Termin zur vollen Stunde.
    offs.push(on(root, 'click', '.cal-col', (e, col) => {
      if (e.target instanceof Element && e.target.closest('.cal-ev, [data-act]')) return;
      if (!gridMeta || !isValidISO(col.dataset.day)) return;
      const rect = col.getBoundingClientRect();
      const y = e.clientY - rect.top;
      const hour = Math.min(Math.max(gridMeta.range.lo + Math.floor(y / gridMeta.hh), 0), 23);
      haptic(6);
      openEventSheet({ date: col.dataset.day, start: `${pad(hour)}:00` });
    }));

    // Datum direkt wählen (natives Datumsfeld über dem Titel).
    offs.push(on(root, 'change', '.cal-dn-input', (e, input) => {
      if (!isValidISO(input.value)) return;
      const v = input.value;
      if (state.mode === 'month') {
        state.cursor = v;
        selectDay(v);
        scrollToMonth(monthKey(v));
        syncHash();
        return;
      }
      state.anim = v > state.cursor ? 'anim-next' : v < state.cursor ? 'anim-prev' : '';
      state.cursor = v;
      state.autoScroll = true;
      render();
    }));
    offs.push(on(root, 'click', '.cal-dn-input', (e, input) => {
      const finePointer = typeof matchMedia === 'function' && matchMedia('(pointer: fine)').matches;
      if (finePointer && typeof input.showPicker === 'function') {
        try { input.showPicker(); } catch (err) { /* iOS öffnet den Picker selbst */ }
      }
    }));

    // Wischen links/rechts → vor/zurück (nur Tag).
    let touch = null;
    // Zwei Finger: auseinander = hinein, zusammen = heraus. iOS zoomt sonst die ganze Seite, daher preventDefault.
    let pinch = null;
    const spread = (e) => Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
    const canZoom = () => !PAGE_MODES.includes(state.mode) && !scrollLocked();
    const onPinchStart = (e) => {
      if (e.touches.length !== 2 || !canZoom()) { pinch = null; return; }
      if (e.cancelable) e.preventDefault();
      const x = (e.touches[0].clientX + e.touches[1].clientX) / 2;
      const y = (e.touches[0].clientY + e.touches[1].clientY) / 2;
      const under = document.elementFromPoint(x, y);
      const hit = under && mainEl.contains(under) ? under.closest('[data-day], [data-month]') : null;
      pinch = { d: Math.max(40, spread(e)), day: hit ? hit.dataset.day || (hit.dataset.month.length === 7 ? `${hit.dataset.month}-01` : hit.dataset.month) : '' };
    };
    const onPinchMove = (e) => {
      if (e.touches.length !== 2 || !canZoom()) return;
      if (e.cancelable) e.preventDefault();
      if (!pinch) return;
      const k = spread(e) / pinch.d;
      if (k > 0.75 && k < 1.35) return;
      const { day } = pinch;
      pinch = null;   // eine Stufe pro Geste
      zoom(k < 1, day);
    };
    const onPinchEnd = (e) => { if (e.touches.length < 2) pinch = null; };
    const onGesture = (e) => { if (canZoom()) e.preventDefault(); };
    root.addEventListener('touchstart', onPinchStart, { passive: false });
    root.addEventListener('touchmove', onPinchMove, { passive: false });
    root.addEventListener('touchend', onPinchEnd, { passive: true });
    root.addEventListener('touchcancel', onPinchEnd, { passive: true });
    root.addEventListener('gesturestart', onGesture);
    root.addEventListener('gesturechange', onGesture);

    const onTouchStart = (e) => {
      if (e.touches.length !== 1 || !['day', 'year'].includes(state.mode)) { touch = null; return; }
      const t = e.touches[0];
      touch = { x: t.clientX, y: t.clientY, t: Date.now() };
    };
    const onTouchEnd = (e) => {
      if (!touch) return;
      const t = e.changedTouches[0];
      const dx = t.clientX - touch.x;
      const dy = t.clientY - touch.y;
      const dt = Date.now() - touch.t;
      touch = null;
      if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.6 && dt < 700) step(dx < 0 ? 1 : -1);
    };
    const onTouchCancel = () => { touch = null; };
    mainEl.addEventListener('touchstart', onTouchStart, { passive: true });
    mainEl.addEventListener('touchend', onTouchEnd, { passive: true });
    mainEl.addEventListener('touchcancel', onTouchCancel, { passive: true });

    offs.push(store.subscribe('events', scheduleRender));
    offs.push(store.subscribe('studyPlan', scheduleRender));
    offs.push(store.subscribe('journal', scheduleRender));
    offs.push(store.subscribe('sleep', scheduleRender));
    offs.push(store.subscribe('settings', scheduleRender));

    // Jetzt-Linie & Tageswechsel aktuell halten (ohne laufendes Scrollen zu stören).
    const tick = setInterval(() => {
      if (!alive || document.hidden) return;
      if (todayISO() !== lastToday) { state.autoScroll = true; render(); return; }
      const line = mainEl.querySelector('.cal-now');
      if (!line || !gridMeta) return;
      const nowMin = nowMinutes();
      if (nowMin > gridMeta.range.hi * 60) { render(); return; }
      line.style.top = `${(((nowMin - gridMeta.range.lo * 60) / 60) * gridMeta.hh).toFixed(1)}px`;
    }, 60000);
    const onVisible = () => {
      if (!alive || document.hidden) return;
      if (todayISO() !== lastToday) state.autoScroll = true;
      render();
    };
    document.addEventListener('visibilitychange', onVisible);

    render();

    // Deep-Links: #calendar?new=1 (neuer Termin), #calendar?event=<id>&date=… (bearbeiten)
    const evParam = p.get('event');
    if (evParam) {
      openEdit(evParam, isValidISO(p.get('date')) ? p.get('date') : (normEvent(store.get('events', evParam)) || {}).date || state.cursor);
    } else if (p.get('new')) {
      if (state.mode === 'study') openStudySheet({ date: todayISO() });
      else if (state.mode === 'journal') openJournalSheet(state.cursor);
      else openEventSheet({ date: state.cursor, start: nextFullHour() });
    }

    return () => {
      alive = false;
      scheduleRender.cancel();
      clearInterval(tick);
      teardownMonth();
      window.removeEventListener('scroll', onScroll);
      document.removeEventListener('visibilitychange', onVisible);
      root.removeEventListener('touchstart', onPinchStart);
      root.removeEventListener('touchmove', onPinchMove);
      root.removeEventListener('touchend', onPinchEnd);
      root.removeEventListener('touchcancel', onPinchEnd);
      root.removeEventListener('gesturestart', onGesture);
      root.removeEventListener('gesturechange', onGesture);
      mainEl.removeEventListener('touchstart', onTouchStart);
      mainEl.removeEventListener('touchend', onTouchEnd);
      mainEl.removeEventListener('touchcancel', onTouchCancel);
      offs.forEach((off) => off());
    };
  }
};

/** Für andere Module: lesbares Label einer Kategorie. */
export function categoryLabel(cat) {
  return (CAT[cat] || CAT.other).label;
}

/** 'Jeden Mittwoch', 'Alle zwei Wochen am Mittwoch' bzw. 'Jedes Jahr am 14. März', sonst ''. */
export function repeatLabel(ev) {
  if (!ev) return '';
  const start = ev.seriesStart || ev.date;
  if (!isValidISO(start)) return '';
  return repeatHint(ev.repeat, start);
}
