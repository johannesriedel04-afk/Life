// Monats- und Jahresraster (Training: trainierte Tage, Journal: Tagesbewertung).
// Farbe je Tag: Klasse „on“ + CSS-Variablen --cg-c (Fläche) und --cg-t (Schrift).
import { esc } from '../core/ui.js';
import { startOfMonth, endOfMonth, startOfWeek, endOfWeek, rangeDays, addMonths, fmtDate, monthName, WEEKDAYS_SHORT_MON } from '../core/date.js';

/** Ganze Wochen eines Monats als ISO-Tage; Tage der Nachbarmonate sind null. */
export function monthCells(monthIso, weekStart = 1) {
  const first = startOfMonth(monthIso);
  const last = endOfMonth(monthIso);
  return rangeDays(startOfWeek(first, weekStart), endOfWeek(last, weekStart)).map((d) => (d >= first && d <= last ? d : null));
}

/** Großes Monatsraster; dayHtml(iso) liefert die Zelle (Klasse „cg-day“). */
export function monthGridHtml(monthIso, weekStart, dayHtml) {
  const heads = weekStart === 0 ? [6, 0, 1, 2, 3, 4, 5] : [0, 1, 2, 3, 4, 5, 6];
  return `
    <div class="cg-month">
      ${heads.map((i) => `<span class="cg-wd" aria-hidden="true">${WEEKDAYS_SHORT_MON[i]}</span>`).join('')}
      ${monthCells(monthIso, weekStart).map((d) => (d ? dayHtml(d) : '<span></span>')).join('')}
    </div>`;
}

/**
 * Zwölf Mini-Monate, jeder ein Button mit data-month="JJJJ-MM-01".
 * dayAttrs(iso) → Attribute eines Tages ('' = nichts), count(tage) → Zahl hinter dem Monatsnamen,
 * countLabel(n) → Text für die Vorlesehilfe, attrs = zusätzliche Attribute der Buttons.
 */
export function yearGridHtml(year, weekStart, { dayAttrs, count, countLabel, attrs = '' }) {
  return `
    <div class="cg-year">
      ${Array.from({ length: 12 }, (_, i) => {
    const m = addMonths(`${year}-01-01`, i);
    const days = monthCells(m, weekStart);
    const n = count(days.filter(Boolean));
    return `
      <button type="button" class="cg-mini" data-month="${esc(m)}" ${attrs} aria-label="${esc(`${fmtDate(m, 'month')}, ${countLabel(n)}`)}">
        <span class="cg-mini-head"><span>${esc(monthName(m))}</span>${n ? `<b class="num">${n}</b>` : ''}</span>
        <span class="cg-mini-grid num" aria-hidden="true">${days.map((d) => (d ? `<i ${dayAttrs(d)}>${Number(d.slice(8, 10))}</i>` : '<i></i>')).join('')}</span>
      </button>`;
  }).join('')}
    </div>`;
}
