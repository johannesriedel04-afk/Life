// Verlauf über Zeiträume: Tageswerte zu Balken verdichten (Essen-Statistik, Schlaf, Schritte)
// und die fertige Karte „Zeitraum wählen · Durchschnitt · Balken“ für Schlaf und Schritte.
import { esc } from '../core/ui.js';
import { bars } from '../core/charts.js';
import { addDays, addMonths, daysBetween, fmtDate, weekdayShort, startOfWeek, endOfWeek, startOfMonth, monthName } from '../core/date.js';

export const TREND_RANGES = Object.freeze([
  { id: '7d', label: '7 Tage', unit: 'day' },
  { id: '30d', label: '30 Tage', unit: 'day' },
  { id: '3m', label: '3 Mon.', unit: 'week' },
  { id: '1y', label: '1 Jahr', unit: 'month' }
]);
const UNIT_NOTE = { week: 'Balken = Wochen-Ø', month: 'Balken = Monats-Ø' };

function optNum(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function round(n, digits) {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
}

/** Passende Verdichtung: höchstens rund 60 Balken, damit man auf dem iPhone noch etwas erkennt. */
export function bucketUnit(from, to) {
  const n = daysBetween(from, to) + 1;
  if (n <= 31) return 'day';
  if (n <= 371) return 'week';
  if (n <= 5 * 366) return 'month';
  return 'quarter';
}

function bucketStart(iso, unit, weekStart) {
  if (unit === 'week') return startOfWeek(iso, weekStart);
  if (unit === 'month') return `${iso.slice(0, 7)}-01`;
  if (unit === 'quarter') return `${iso.slice(0, 5)}${String(Math.floor((Number(iso.slice(5, 7)) - 1) / 3) * 3 + 1).padStart(2, '0')}-01`;
  return iso;
}

function nextBucket(iso, unit) {
  if (unit === 'week') return addDays(iso, 7);
  if (unit === 'month') return addMonths(iso, 1);
  if (unit === 'quarter') return addMonths(iso, 3);
  return addDays(iso, 1);
}

function bucketLabel(iso, unit, count) {
  if (unit === 'month') return `${iso.slice(5, 7)}/${iso.slice(2, 4)}`;
  if (unit === 'quarter') return `Q${(Number(iso.slice(5, 7)) + 2) / 3} ${iso.slice(2, 4)}`;
  if (unit === 'week' || count > 31) return fmtDate(iso, 'short');
  return count <= 7 ? weekdayShort(iso) : String(Number(iso.slice(8)));
}

/**
 * Tageswerte zu Balken verdichten. days: Map(iso → Zahl) oder mit key Map(iso → { [key]: Zahl }). Durchschnitt nur über Tage mit Wert;
 * Abschnitte ohne Wert bekommen 0 (n = 0).
 */
export function condense(days, from, to, { key, unit = 'day', weekStart = 1, digits = 0 }) {
  const groups = new Map();
  days.forEach((d, iso) => {
    const v = optNum(key ? d[key] : d);
    if (v === null || iso < from || iso > to) return;
    const b = bucketStart(iso, unit, weekStart);
    const g = groups.get(b);
    if (g) { g.sum += v; g.n++; } else groups.set(b, { sum: v, n: 1 });
  });
  const count = daysBetween(from, to) + 1;
  const out = [];
  for (let b = bucketStart(from, unit, weekStart); b <= to; b = nextBucket(b, unit)) {
    const g = groups.get(b);
    out.push({ label: bucketLabel(b, unit, count), value: g ? round(g.sum / g.n, digits) : 0, n: g ? g.n : 0 });
  }
  return out;
}

/** Zeitraum eines Reiters, endet immer heute: { id, unit, from, to }. */
export function trendPeriod(rangeId, today, weekStart = 1) {
  const r = TREND_RANGES.find((x) => x.id === rangeId) || TREND_RANGES[0];
  const from = r.id === '7d' ? addDays(today, -6)
    : r.id === '30d' ? addDays(today, -29)
      : r.id === '3m' ? addDays(endOfWeek(today, weekStart), -90)
        : addMonths(startOfMonth(today), -11);
  return { id: r.id, unit: r.unit, from, to: today };
}

/** Durchschnitt über die Tage mit Wert im Zeitraum: { avg|null, n }. */
export function averageBetween(days, from, to) {
  let sum = 0;
  let n = 0;
  days.forEach((v, iso) => {
    const x = optNum(v);
    if (x === null || iso < from || iso > to) return;
    sum += x;
    n++;
  });
  return { avg: n ? sum / n : null, n };
}

/**
 * Karte mit Zeitraum-Wahl, Durchschnitt und Balken. Klicks: data-act="trend-range" data-range="7d|30d|3m|1y".
 * getDays(from, to) → Map(iso → Zahl) nur mit erfassten Tagen (kein Eintrag ≠ 0).
 * format(wert) → Anzeigetext inkl. Einheit; dayWord = ['Nacht', 'Nächte'] bzw. ['Tag', 'Tage'].
 */
export function trendCardHtml({ range, today, weekStart = 1, getDays, format, color, digits = 0, dayWord = ['Tag', 'Tage'], emptyText = 'Keine Einträge in diesem Zeitraum.', label = 'Durchschnitt' }) {
  const p = trendPeriod(range, today, weekStart);
  const days = getDays(p.from, p.to);
  const { avg, n } = averageBetween(days, p.from, p.to);
  const data = condense(days, p.from, p.to, { unit: p.unit, weekStart, digits });
  if (p.unit === 'month') data.forEach((d, i) => { d.label = monthName(addMonths(p.from, i)).slice(0, 3); });   // „01/26“ passt nicht zwölfmal nebeneinander
  if (data.length) data[data.length - 1].highlight = data[data.length - 1].n > 0;
  return `
    <div class="card pad trend-card">
      <div class="segmented sm" role="group" aria-label="Zeitraum">
        ${TREND_RANGES.map((r) => `<button type="button" class="${r.id === p.id ? 'active' : ''}" aria-pressed="${r.id === p.id}" data-act="trend-range" data-range="${r.id}">${esc(r.label)}</button>`).join('')}
      </div>
      <div class="trend-head">
        <div class="stat lg"><span class="stat-label">${esc(label)}</span><span class="stat-value num">${avg === null ? '–' : esc(format(avg))}</span></div>
        <span class="small muted">${esc(`${n} ${n === 1 ? dayWord[0] : dayWord[1]} erfasst`)}${UNIT_NOTE[p.unit] ? `<br>${esc(UNIT_NOTE[p.unit])}` : ''}</span>
      </div>
      ${n ? bars({ data, height: 150, color, avg, format }) : `<p class="small muted trend-empty">${esc(emptyText)}</p>`}
    </div>`;
}
