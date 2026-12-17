// Datums-Helfer. Tagesdaten sind immer lokale ISO-Strings 'YYYY-MM-DD'.
// Niemals toISOString() für Tage verwenden (UTC-Verschiebung!).

export const WEEKDAYS_LONG = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];
export const WEEKDAYS_SHORT = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
/** Montag-zuerst, praktisch für Kalender-Kopfzeilen. */
export const WEEKDAYS_SHORT_MON = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
export const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
export const MONTHS_SHORT = ['Jan.', 'Feb.', 'März', 'Apr.', 'Mai', 'Juni', 'Juli', 'Aug.', 'Sep.', 'Okt.', 'Nov.', 'Dez.'];

const DAY_MS = 86400000;
const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})/;

const pad = (n) => String(n).padStart(2, '0');

function makeDate(y, m, d) {
  const dt = new Date(2000, 0, 1, 0, 0, 0, 0);
  dt.setFullYear(y, m, d);
  return dt;
}

/** Date → 'YYYY-MM-DD' (lokal). */
export function toISO(date) {
  const d = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(d.getTime())) return todayISO();
  return `${String(d.getFullYear()).padStart(4, '0')}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function todayISO() {
  return toISO(new Date());
}

/** 'YYYY-MM-DD' → Date (lokal 00:00). Ungültige Eingaben ergeben heute 00:00. */
export function parseISO(iso) {
  if (iso instanceof Date) return makeDate(iso.getFullYear(), iso.getMonth(), iso.getDate());
  const m = ISO_RE.exec(String(iso ?? ''));
  if (!m) {
    const now = new Date();
    return makeDate(now.getFullYear(), now.getMonth(), now.getDate());
  }
  return makeDate(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

export function isValidISO(iso) {
  const m = ISO_RE.exec(String(iso ?? ''));
  if (!m || String(iso).length !== 10) return false;
  const d = parseISO(iso);
  return d.getFullYear() === Number(m[1]) && d.getMonth() === Number(m[2]) - 1 && d.getDate() === Number(m[3]);
}

export function addDays(iso, n) {
  const d = parseISO(iso);
  d.setDate(d.getDate() + Number(n || 0));
  return toISO(d);
}

/** Monate addieren; Tag wird auf Monatsende begrenzt (31.01. + 1 → 28./29.02.). */
export function addMonths(iso, n) {
  const d = parseISO(iso);
  const day = d.getDate();
  const target = makeDate(d.getFullYear(), d.getMonth() + Number(n || 0), 1);
  const last = makeDate(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  target.setDate(Math.min(day, last));
  return toISO(target);
}

/** Wochenstart (Standard Montag = 1, Sonntag = 0). */
export function startOfWeek(iso, weekStart = 1) {
  const d = parseISO(iso);
  const diff = (d.getDay() - weekStart + 7) % 7;
  d.setDate(d.getDate() - diff);
  return toISO(d);
}

export function endOfWeek(iso, weekStart = 1) {
  return addDays(startOfWeek(iso, weekStart), 6);
}

export function startOfMonth(iso) {
  const d = parseISO(iso);
  return toISO(makeDate(d.getFullYear(), d.getMonth(), 1));
}

export function endOfMonth(iso) {
  const d = parseISO(iso);
  return toISO(makeDate(d.getFullYear(), d.getMonth() + 1, 0));
}

/** Anzahl Tage von a nach b (b − a), DST-sicher. */
export function daysBetween(a, b) {
  const da = parseISO(a);
  const db = parseISO(b);
  const ua = Date.UTC(da.getFullYear(), da.getMonth(), da.getDate());
  const ub = Date.UTC(db.getFullYear(), db.getMonth(), db.getDate());
  return Math.round((ub - ua) / DAY_MS);
}

/** Alle Tage von fromIso bis toIso (inklusiv). Leeres Array, wenn from > to. */
export function rangeDays(fromIso, toIso) {
  const n = daysBetween(fromIso, toIso);
  const out = [];
  if (n < 0) return out;
  const d = parseISO(fromIso);
  for (let i = 0; i <= n; i++) {
    out.push(toISO(d));
    d.setDate(d.getDate() + 1);
  }
  return out;
}

export function isToday(iso) {
  return String(iso) === todayISO();
}

export function weekdayShort(iso) {
  return WEEKDAYS_SHORT[parseISO(iso).getDay()];
}

export function weekdayLong(iso) {
  return WEEKDAYS_LONG[parseISO(iso).getDay()];
}

/** 0 = Montag … 6 = Sonntag */
export function weekdayIndexMon(iso) {
  return (parseISO(iso).getDay() + 6) % 7;
}

export function monthName(iso) {
  return MONTHS[parseISO(iso).getMonth()];
}

export function monthShort(iso) {
  return MONTHS_SHORT[parseISO(iso).getMonth()];
}

/**
 * Formate:
 *  'short'    → '17.12.'
 *  'medium'   → '17. Dez.'
 *  'long'     → 'Mittwoch, 17. Dezember'
 *  'full'     → 'Mittwoch, 17. Dezember 2026'
 *  'numeric'  → '17.12.2026'
 *  'month'    → 'Dezember 2026'
 *  'relative' → 'Heute' / 'Gestern' / 'Morgen' / sonst 'long'
 */
export function fmtDate(iso, style = 'short') {
  const d = parseISO(iso);
  const day = d.getDate();
  const month = d.getMonth();
  const year = d.getFullYear();
  switch (style) {
    case 'short':
      return `${pad(day)}.${pad(month + 1)}.`;
    case 'medium':
      return `${day}. ${MONTHS_SHORT[month]}`;
    case 'numeric':
      return `${pad(day)}.${pad(month + 1)}.${year}`;
    case 'month':
      return `${MONTHS[month]} ${year}`;
    case 'full':
      return `${WEEKDAYS_LONG[d.getDay()]}, ${day}. ${MONTHS[month]} ${year}`;
    case 'relative': {
      const diff = daysBetween(todayISO(), toISO(d));
      if (diff === 0) return 'Heute';
      if (diff === -1) return 'Gestern';
      if (diff === 1) return 'Morgen';
      return fmtDate(iso, 'long');
    }
    case 'long':
    default:
      return `${WEEKDAYS_LONG[d.getDay()]}, ${day}. ${MONTHS[month]}`;
  }
}

/** Aktuelle Uhrzeit 'HH:MM'. */
export function nowTime() {
  const d = new Date();
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** 'HH:MM' → Minuten seit Mitternacht. Ungültig/leer → 0. */
export function timeToMin(t) {
  const m = /^(\d{1,2}):(\d{2})/.exec(String(t ?? ''));
  if (!m) return 0;
  return Number(m[1]) * 60 + Number(m[2]);
}

/** Minuten → 'HH:MM' (modulo 24 h). */
export function minToTime(n) {
  const total = ((Math.round(Number(n) || 0) % 1440) + 1440) % 1440;
  return `${pad(Math.floor(total / 60))}:${pad(total % 60)}`;
}

/** Dauer in Minuten → '45 min' / '1 h 05 min' / '2 h'. */
export function fmtDuration(min) {
  const m = Math.max(0, Math.round(Number(min) || 0));
  if (m < 60) return `${m} min`;
  const hrs = Math.floor(m / 60);
  const rest = m % 60;
  return rest ? `${hrs} h ${pad(rest)} min` : `${hrs} h`;
}

/** ISO-8601-Kalenderwoche. */
export function isoWeek(iso) {
  const d = parseISO(iso);
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const dayNum = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
  return Math.ceil(((t - yearStart) / DAY_MS + 1) / 7);
}

/** Lokales Datum eines ms-Timestamps als ISO-Tag. */
export function isoFromTs(ms) {
  return toISO(new Date(Number(ms)));
}
