// Gesetzliche Feiertage in Bayern – berechnet, daher offline und für jedes Jahr gültig.
import { addDays } from './date.js';

const pad = (n) => String(n).padStart(2, '0');
const cache = new Map(); // Jahr → Map(iso → Feiertag)

/** Ostersonntag (gregorianischer Kalender, Meeus/Jones/Butcher). */
export function easterSunday(y) {
  const a = y % 19;
  const b = Math.floor(y / 100);
  const c = y % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return `${String(y).padStart(4, '0')}-${pad(month)}-${pad(day)}`;
}

function holidaysOf(y) {
  if (cache.has(y)) return cache.get(y);
  const map = new Map();
  const add = (iso, name, short, note = '') => map.set(iso, Object.freeze({ date: iso, name, short, note }));
  const fix = (md) => `${String(y).padStart(4, '0')}-${md}`;
  const easter = easterSunday(y);
  add(fix('01-01'), 'Neujahr', 'Neujahr');
  add(fix('01-06'), 'Heilige Drei Könige', '3 Könige');
  add(addDays(easter, -2), 'Karfreitag', 'Karfr.');
  add(addDays(easter, 1), 'Ostermontag', 'Ostern');
  add(fix('05-01'), 'Tag der Arbeit', '1. Mai');
  add(addDays(easter, 39), 'Christi Himmelfahrt', 'Himmelf.');
  add(addDays(easter, 50), 'Pfingstmontag', 'Pfingst.');
  add(addDays(easter, 60), 'Fronleichnam', 'Fronl.');
  add(fix('08-15'), 'Mariä Himmelfahrt', 'Mariä H.', 'nur in überwiegend katholischen Gemeinden');
  if (y >= 1990) add(fix('10-03'), 'Tag der Deutschen Einheit', '3. Okt.');
  add(fix('11-01'), 'Allerheiligen', 'Allerh.');
  add(fix('12-25'), '1. Weihnachtstag', 'Weihn.');
  add(fix('12-26'), '2. Weihnachtstag', 'Weihn.');
  cache.set(y, map);
  return map;
}

/** Feiertag an diesem Tag → { date, name, short, note } | null */
export function holidayOn(iso) {
  return holidaysOf(Number(String(iso).slice(0, 4))).get(iso) || null;
}
