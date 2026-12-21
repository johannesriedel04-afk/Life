// Essen-Insights: Statistik – Nährstoff-Verlauf mit Empfehlungsbereich, Ampel-Übersicht,
// Makro-Verteilung, Alkohol-Auswertung, Top-Lebensmittel und Tagesliste.
// Wird von food.js als Unteransicht gemountet (food.js rendert den Seitenkopf).
//
// Exporte:
//   mount(el, { date })                    → cleanup
//   periodStats(fromIso, toIso)            → reine Auswertung (für Home/Tests), siehe unten
import { store } from '../core/store.js';
import { esc, on, fmt, navigate, haptic } from '../core/ui.js';
import { icon } from '../core/icons.js';
import { bars, donut } from '../core/charts.js';
import {
  todayISO, addDays, rangeDays, fmtDate, weekdayShort, isValidISO, startOfWeek, endOfWeek, parseISO
} from '../core/date.js';
import { referenceRanges, classify, rangeLabel, REFERENCE_KEYS } from '../data/nutrition-ref.js';
import { sumNutrition, findFood, normalizeText } from '../data/foods.js';
import { findDrink, standardDrinks, KCAL_PER_G_ALCOHOL } from '../data/drinks.js';

const RANGES = [
  { id: '7d', label: '7 Tage', days: 7 },
  { id: '30d', label: '30 Tage', days: 30 },
  { id: '3m', label: '3 Monate', days: 91 },
  { id: '1y', label: '1 Jahr', days: 364, weekly: true }
];

const NUTRIENTS = [
  { key: 'kcal', label: 'Kalorien', unit: 'kcal', color: 'var(--c-kcal)', digits: 0 },
  { key: 'protein', label: 'Protein', unit: 'g', color: 'var(--c-protein)', digits: 0 },
  { key: 'carbs', label: 'Kohlenhydrate', unit: 'g', color: 'var(--c-carbs)', digits: 0 },
  { key: 'sugar', label: 'Zucker', unit: 'g', color: 'var(--c-sugar)', digits: 0 },
  { key: 'fat', label: 'Fett', unit: 'g', color: 'var(--c-fat)', digits: 0 },
  { key: 'fiber', label: 'Ballaststoffe', unit: 'g', color: 'var(--c-fiber)', digits: 0 },
  { key: 'salt', label: 'Salz', unit: 'g', color: 'var(--c-salt)', digits: 1 },
  { key: 'alcohol', label: 'Alkohol', unit: 'g', color: 'var(--c-alcohol)', digits: 1 }
];
const NUTRIENT_MAP = Object.fromEntries(NUTRIENTS.map((n) => [n.key, n]));
const OPTIONAL = ['sugar', 'fiber', 'salt'];
const OPTIONAL_LABEL = { sugar: 'Zucker', fiber: 'Ballaststoff', salt: 'Salz' };
const DAYS_PAGE = 14;
const TOP_LIMIT = 8;

// Zustand bleibt erhalten, solange die App läuft (Zurück aus einem Tag → gleiche Auswahl).
const memory = { range: '7d', nutrient: 'kcal' };

// ---------- Helfer ----------

function num(v) {
  if (v === null || v === undefined || v === '') return 0;
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

function optNum(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function round(n, digits) {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
}

function fmtVal(v, nutrient) {
  if (v === null || v === undefined || !Number.isFinite(v)) return '–';
  return fmt.num(v, nutrient.digits);
}

function withUnit(v, nutrient) {
  if (v === null || v === undefined || !Number.isFinite(v)) return 'nicht erfasst';
  return `${fmtVal(v, nutrient)} ${nutrient.unit}`;
}

function alcoholOf(e) {
  const v = optNum(e && e.alcoholG);
  return v !== null && v > 0 ? v : 0;
}

/** Status für Anzeige: { cls, tone:'ok'|'low'|'high'|'info'|'none', text } */
function rating(value, range, key) {
  const cls = classify(value, range);
  if (!cls) return { cls: null, tone: 'none', text: 'nicht erfasst' };
  if (key === 'alcohol') {
    if (cls === 'high') return { cls, tone: 'high', text: 'über dem Orientierungswert' };
    return { cls, tone: 'ok', text: value > 0 ? 'unter dem Orientierungswert' : 'alkoholfrei' };
  }
  if (cls === 'ok') return { cls, tone: 'ok', text: 'im Normalbereich' };
  if (cls === 'low') return { cls, tone: 'low', text: 'zu wenig' };
  if (range && range.overOk) return { cls, tone: 'info', text: 'mehr als nötig' };
  return { cls, tone: 'high', text: 'zu viel' };
}

// ---------- Auswertung ----------

/**
 * Tagessummen eines Zeitraums. Tage ohne Einträge sind NICHT enthalten (zählen nicht als 0).
 * → { days: Map(iso → { n, kcal, protein, carbs, fat, sugar|null, fiber|null, salt|null, alcohol, missing:{sugar,fiber,salt} }),
 *     entries, missing:{sugar,fiber,salt}, foodEntries }
 */
function aggregate(fromIso, toIso) {
  const entries = store.between('foodLog', fromIso, toIso);
  const byDay = new Map();
  entries.forEach((e) => {
    if (!byDay.has(e.date)) byDay.set(e.date, []);
    byDay.get(e.date).push(e);
  });
  const missing = { sugar: 0, fiber: 0, salt: 0 };
  let foodEntries = 0;
  const days = new Map();
  byDay.forEach((list, iso) => {
    const sum = sumNutrition(list);
    const dayMissing = { sugar: 0, fiber: 0, salt: 0 };
    list.forEach((e) => {
      if (e.source === 'alcohol') return;
      foodEntries++;
      OPTIONAL.forEach((k) => {
        if (optNum(e[k]) === null) { dayMissing[k]++; missing[k]++; }
      });
    });
    days.set(iso, {
      n: list.length,
      kcal: sum.kcal,
      protein: sum.protein,
      carbs: sum.carbs,
      fat: sum.fat,
      sugar: sum.sugar,
      fiber: sum.fiber,
      salt: sum.salt,
      alcohol: round(list.reduce((s, e) => s + alcoholOf(e), 0), 1),
      missing: dayMissing
    });
  });
  return { days, entries, missing, foodEntries };
}

function averageOf(days, key) {
  let sum = 0;
  let n = 0;
  days.forEach((d) => {
    const v = optNum(d[key]);
    if (v === null) return;
    sum += v;
    n++;
  });
  return n ? sum / n : null;
}

/**
 * Reine Auswertung eines Zeitraums (inklusive).
 * → { from, to, totalDays, trackedDays, avg:{kcal,…,alcohol}, missing, entries:Number,
 *     alcohol:{ totalG, freeDays, drinkDays, perWeekG, standardPerDay, kcalTotal, kcalShare } }
 */
export function periodStats(fromIso, toIso) {
  const today = todayISO();
  const to = toIso > today ? today : toIso;
  return statsFromAgg(aggregate(fromIso, to), fromIso, to);
}

function statsFromAgg(agg, fromIso, to) {
  const { days, entries, missing, foodEntries } = agg;
  const totalDays = to >= fromIso ? rangeDays(fromIso, to).length : 0;
  const avg = {};
  NUTRIENTS.forEach((n) => { avg[n.key] = averageOf(days, n.key); });
  let totalG = 0;
  let freeDays = 0;
  let kcalTotal = 0;
  days.forEach((d) => {
    totalG += d.alcohol;
    kcalTotal += d.kcal;
    if (d.alcohol <= 0) freeDays++;
  });
  const tracked = days.size;
  const alcoholKcal = totalG * KCAL_PER_G_ALCOHOL;
  return {
    from: fromIso,
    to,
    totalDays,
    trackedDays: tracked,
    avg,
    missing,
    foodEntries,
    entries: entries.length,
    alcohol: {
      totalG: round(totalG, 1),
      freeDays,
      drinkDays: tracked - freeDays,
      perWeekG: tracked ? round((totalG / tracked) * 7, 1) : null,
      standardPerDay: tracked ? standardDrinks(totalG / tracked) : null,
      kcalTotal: Math.round(alcoholKcal),
      kcalShare: kcalTotal > 0 ? round((alcoholKcal / kcalTotal) * 100, 1) : null
    }
  };
}

function periodOf(rangeId, offset, anchor, weekStart) {
  const r = RANGES.find((x) => x.id === rangeId) || RANGES[0];
  let end;
  if (r.weekly) end = addDays(endOfWeek(anchor, weekStart), -offset * r.days);
  else end = addDays(anchor, -offset * r.days);
  const start = addDays(end, -(r.days - 1));
  return { range: r, start, end };
}

function periodLabel(start, end) {
  const yNow = parseISO(todayISO()).getFullYear();
  const ys = parseISO(start).getFullYear();
  const ye = parseISO(end).getFullYear();
  const withYear = ys !== ye || ye !== yNow;
  const f = (iso) => (withYear ? `${fmtDate(iso, 'medium')} ${parseISO(iso).getFullYear()}` : fmtDate(iso, 'medium'));
  return `${f(start)} – ${f(end)}`;
}

/** Top-Lebensmittel nach Beitrag zum Nährstoff. */
function topFoods(entries, key) {
  const groups = new Map();
  entries.forEach((e) => {
    const v = key === 'alcohol' ? alcoholOf(e) : optNum(e[key]);
    if (v === null || v <= 0) return;
    let gk;
    let name;
    if (e.source === 'alcohol' && e.ref && findDrink(e.ref)) {
      gk = `drink:${e.ref}`;
      name = findDrink(e.ref).name;
    } else if (e.source === 'db' && e.ref && findFood(e.ref)) {
      gk = `db:${e.ref}`;
      name = findFood(e.ref).name;
    } else {
      name = String(e.name || 'Ohne Namen').replace(/^\d+(?:[.,]\d+)?\s*×\s*/, '');
      gk = `n:${normalizeText(name)}|${normalizeText(e.brand || '')}`;
    }
    const g = groups.get(gk) || { name, brand: e.brand || '', value: 0, count: 0 };
    g.value += v;
    g.count++;
    groups.set(gk, g);
  });
  const total = [...groups.values()].reduce((s, g) => s + g.value, 0);
  return {
    total,
    list: [...groups.values()].sort((a, b) => b.value - a.value).slice(0, TOP_LIMIT)
  };
}

// ---------- Ansicht ----------

export function mount(el, { date } = {}) {
  const today = todayISO();
  const anchor = isValidISO(date) && date <= today ? date : today;
  const st = {
    range: RANGES.some((r) => r.id === memory.range) ? memory.range : '7d',
    nutrient: NUTRIENT_MAP[memory.nutrient] ? memory.nutrient : 'kcal',
    offset: 0,
    showAllDays: false
  };
  let raf = 0;

  function firstLogDate() {
    let min = null;
    store.all('foodLog').forEach((e) => {
      if (isValidISO(e.date) && (min === null || e.date < min)) min = e.date;
    });
    return min;
  }

  function controlsHTML(p, canPrev, canNext) {
    return `
      <div class="segmented fx-range" role="tablist" aria-label="Zeitraum">
        ${RANGES.map((r) => `<button type="button" role="tab" aria-selected="${r.id === st.range}" class="${r.id === st.range ? 'active' : ''}" data-act="range" data-range="${r.id}">${esc(r.label)}</button>`).join('')}
      </div>
      <div class="date-nav fx-period">
        <button type="button" class="icon-btn" data-act="prev" aria-label="Früherer Zeitraum"${canPrev ? '' : ' disabled'}>${icon('chevron-left', { size: 20 })}</button>
        <button type="button" data-act="reset"${st.offset ? '' : ' tabindex="-1"'}>
          <span class="dn-title">${esc(periodLabel(p.start, p.end))}</span>
          <span class="dn-sub">${st.offset ? 'Tippen für aktuellen Zeitraum' : (p.range.weekly ? 'pro Woche' : 'pro Tag')}</span>
        </button>
        <button type="button" class="icon-btn" data-act="next" aria-label="Späterer Zeitraum"${canNext ? '' : ' disabled'}>${icon('chevron-right', { size: 20 })}</button>
      </div>
      <div class="chips scroll fx-nutrients" role="tablist" aria-label="Nährstoff">
        ${NUTRIENTS.map((n) => `<button type="button" role="tab" aria-selected="${n.key === st.nutrient}" class="chip${n.key === st.nutrient ? ' active' : ''}" data-act="nutrient" data-key="${n.key}"><span class="dot" style="background:${n.color}"></span>${esc(n.label)}</button>`).join('')}
      </div>`;
  }

  function chartData(p, agg) {
    const nutrient = NUTRIENT_MAP[st.nutrient];
    const lastDay = p.end > today ? today : p.end;
    if (p.range.weekly) {
      const out = [];
      for (let ws = startOfWeek(p.start, weekStartSetting()); ws <= p.end; ws = addDays(ws, 7)) {
        let sum = 0;
        let n = 0;
        for (let i = 0; i < 7; i++) {
          const d = agg.days.get(addDays(ws, i));
          const v = d ? optNum(d[nutrient.key]) : null;
          if (v === null) continue;
          sum += v;
          n++;
        }
        const label = fmtDate(ws, 'short');
        out.push({ label, value: n ? round(sum / n, nutrient.digits) : 0 });
      }
      return out;
    }
    return rangeDays(p.start, lastDay).map((iso) => {
      const d = agg.days.get(iso);
      const v = d ? optNum(d[nutrient.key]) : null;
      let label;
      if (p.range.days <= 7) label = weekdayShort(iso);
      else if (p.range.days <= 31) label = String(parseISO(iso).getDate());
      else label = fmtDate(iso, 'short');
      return { label, value: v === null ? 0 : v, highlight: false };
    });
  }

  function weekStartSetting() {
    return Number(store.settings().weekStart) === 0 ? 0 : 1;
  }

  function nutrientCardHTML(p, stats, agg, ranges) {
    const nutrient = NUTRIENT_MAP[st.nutrient];
    const range = ranges[nutrient.key];
    const avg = stats.avg[nutrient.key];
    const rate = rating(avg, range, nutrient.key);
    const data = chartData(p, agg);
    const hasRange = range && (typeof range.min === 'number' || typeof range.max === 'number');
    const chart = bars({
      data,
      height: 170,
      unit: nutrient.unit,
      color: nutrient.color,
      rangeMin: hasRange && typeof range.min === 'number' ? range.min : null,
      rangeMax: hasRange && typeof range.max === 'number' ? range.max : null,
      avg: avg !== null ? round(avg, nutrient.digits) : null
    });
    const optionalMissing = OPTIONAL.includes(nutrient.key) ? stats.missing[nutrient.key] : 0;
    const tracked = stats.trackedDays;
    const targetLine = range && typeof range.target === 'number' && nutrient.key !== 'fiber'
      ? ` · dein Ziel ${fmt.num(range.target, nutrient.digits)} ${nutrient.unit}` : '';

    return `
      <section class="card pad fx-card fx-nutrient-card" aria-label="${esc(nutrient.label)}">
        <div class="fx-big">
          <div class="fx-big-val num"><span class="fx-big-o">Ø</span> ${esc(fmtVal(avg, nutrient))}<span class="stat-unit">${esc(nutrient.unit)}</span></div>
          <span class="fx-rate ${rate.tone}">${esc(rate.text)}</span>
        </div>
        <div class="fx-big-sub">
          ${esc(`pro getracktem Tag · ${tracked} von ${stats.totalDays} ${stats.totalDays === 1 ? 'Tag' : 'Tagen'} getrackt`)}
        </div>
        ${tracked ? chart : `<div class="empty fx-empty-sm"><div class="empty-title">Keine Einträge</div><div class="empty-text">In diesem Zeitraum hast du nichts eingetragen.</div></div>`}
        ${tracked && hasRange ? `
          <div class="chart-legend">
            <span class="cg-item"><span class="cg-swatch"></span>Empfehlung ${esc(rangeLabel(range))}</span>
            <span class="cg-item"><span class="cg-line"></span>Durchschnitt</span>
            ${p.range.weekly ? '<span class="cg-item">Balken = Wochen-Ø pro Tag</span>' : ''}
          </div>` : ''}
        ${optionalMissing ? `
          <div class="fx-note">${icon('info', { size: 16 })}<span>Für ${optionalMissing} von ${stats.foodEntries} ${stats.foodEntries === 1 ? 'Eintrag' : 'Einträgen'} fehlen ${esc(OPTIONAL_LABEL[nutrient.key])}-Daten – der Durchschnitt ist eher zu niedrig.</span></div>` : ''}
        ${range ? `
          <div class="fx-explain">
            <div class="fx-explain-head">Empfehlung: ${esc(rangeLabel(range))}${esc(targetLine)}</div>
            <p class="fx-text">${esc(range.info)}</p>
            <p class="fx-source">Quelle: ${esc(range.source)}</p>
          </div>` : ''}
        ${nutrient.key === 'alcohol' ? alcoholHTML(stats, range) : ''}
      </section>`;
  }

  function alcoholHTML(stats, range) {
    const a = stats.alcohol;
    if (!stats.trackedDays) return '';
    const dayMax = range && typeof range.max === 'number' ? range.max : 20;
    const freeTarget = range && range.alcoholFreeDays ? range.alcoholFreeDays : 2;
    const weekMax = dayMax * (7 - freeTarget);
    const freePerWeek = round((a.freeDays / stats.trackedDays) * 7, 1);
    const weekRate = a.perWeekG === null ? 'none' : a.perWeekG > weekMax ? 'high' : 'ok';
    const freeRate = freePerWeek >= freeTarget ? 'ok' : 'low';
    return `
      <div class="fx-sub-head">Alkohol im Zeitraum</div>
      <div class="fx-alc-grid">
        <div class="fx-alc-cell">
          <div class="fx-alc-val num">${esc(fmt.num(a.standardPerDay ?? 0, 1))}</div>
          <div class="fx-alc-label">Standardgläser pro Tag (Ø)</div>
        </div>
        <div class="fx-alc-cell">
          <div class="fx-alc-val num ${weekRate}">${esc(fmt.num(standardDrinks(a.perWeekG ?? 0), 1))}</div>
          <div class="fx-alc-label">Standardgläser pro Woche (Ø) · ${esc(fmt.num(a.perWeekG ?? 0, 0))} g, Orientierung max. ${esc(fmt.num(weekMax))} g</div>
        </div>
        <div class="fx-alc-cell">
          <div class="fx-alc-val num ${freeRate}">${a.freeDays} / ${stats.trackedDays}</div>
          <div class="fx-alc-label">Tage alkoholfrei · Ø ${esc(fmt.num(freePerWeek, 1))} pro Woche (Ziel mind. ${freeTarget})</div>
        </div>
        <div class="fx-alc-cell">
          <div class="fx-alc-val num">${esc(fmt.num(a.kcalTotal))} kcal</div>
          <div class="fx-alc-label">aus Alkohol${a.kcalShare !== null ? ` · ${esc(fmt.num(a.kcalShare, 1))} % deiner Energie` : ''}</div>
        </div>
      </div>
      <p class="fx-source">1 Standardglas = 10 g reiner Alkohol (z. B. 0,25 l Bier oder 0,1 l Wein). Gezählt werden nur getrackte Tage.</p>`;
  }

  function overviewHTML(stats, ranges) {
    const rows = REFERENCE_KEYS.filter((k) => NUTRIENT_MAP[k]).map((k) => {
      const n = NUTRIENT_MAP[k];
      const range = ranges[k];
      const avg = stats.avg[k];
      const rate = rating(avg, range, k);
      return `
        <button type="button" class="list-item tappable fx-ov-row${k === st.nutrient ? ' current' : ''}" data-act="nutrient" data-key="${k}">
          <span class="fx-light ${rate.tone}" aria-hidden="true"></span>
          <span class="li-main">
            <span class="li-title">${esc(n.label)}</span>
            <span class="li-sub">${esc(range ? rangeLabel(range) : '')}</span>
          </span>
          <span class="li-end fx-ov-end">
            <span class="fx-ov-val num">${avg === null ? '–' : `Ø ${esc(withUnit(avg, n))}`}</span>
            <span class="fx-ov-rate ${rate.tone}">${esc(rate.text)}</span>
          </span>
        </button>`;
    }).join('');
    const missTotal = Math.max(stats.missing.sugar, stats.missing.fiber, stats.missing.salt);
    return `
      <section class="section">
        <div class="section-head"><h2 class="section-title">Übersicht</h2><span class="fx-head-note">Ø vs. Empfehlung</span></div>
        <div class="list fx-ov">${rows}</div>
        ${missTotal ? `<p class="fx-muted-line">Für ${missTotal} ${missTotal === 1 ? 'Eintrag' : 'Einträge'} fehlen Zucker-, Ballaststoff- oder Salz-Daten (ältere oder eigene Einträge).</p>` : ''}
      </section>`;
  }

  function macroHTML(stats) {
    const a = stats.avg;
    if (!stats.trackedDays || a.kcal === null) return '';
    const parts = [
      { label: 'Protein', value: Math.round(num(a.protein) * 4), color: 'var(--c-protein)' },
      { label: 'Kohlenhydrate', value: Math.round(num(a.carbs) * 4), color: 'var(--c-carbs)' },
      { label: 'Fett', value: Math.round(num(a.fat) * 9), color: 'var(--c-fat)' }
    ];
    const alc = Math.round(num(a.alcohol) * KCAL_PER_G_ALCOHOL);
    if (alc > 0) parts.push({ label: 'Alkohol', value: alc, color: 'var(--c-alcohol)' });
    const total = parts.reduce((s, x) => s + x.value, 0);
    if (total <= 0) return '';
    const fatShare = Math.round((parts[2].value / total) * 100);
    const proteinPerKg = num(store.settings().bodyweight) > 0 ? num(a.protein) / num(store.settings().bodyweight) : null;
    return `
      <section class="section">
        <div class="section-head"><h2 class="section-title">Makro-Verteilung</h2><span class="fx-head-note">Ø pro Tag</span></div>
        <div class="card pad fx-card fx-macro">
          ${donut({ data: parts, size: 140, label: fmt.num(total), sublabel: 'kcal', unit: 'kcal', legend: true })}
          <p class="fx-muted-line">Fett liefert ${fatShare} % deiner Energie (empfohlen 25–35 %)${proteinPerKg !== null ? `, Protein ${esc(fmt.num(proteinPerKg, 1))} g pro kg Körpergewicht` : ''}.</p>
        </div>
      </section>`;
  }

  function topHTML(agg) {
    const nutrient = NUTRIENT_MAP[st.nutrient];
    const { total, list } = topFoods(agg.entries, nutrient.key);
    if (!list.length) return '';
    return `
      <section class="section">
        <div class="section-head"><h2 class="section-title">Top-Quellen · ${esc(nutrient.label)}</h2></div>
        <div class="list fx-top">
          ${list.map((g, i) => {
            const share = total > 0 ? Math.round((g.value / total) * 100) : 0;
            return `
              <div class="list-item fx-top-row">
                <span class="fx-rank num">${i + 1}</span>
                <span class="li-main">
                  <span class="li-title">${esc(g.name)}${g.brand ? ` <span class="dim">· ${esc(g.brand)}</span>` : ''}</span>
                  <span class="fx-bar" aria-hidden="true"><i style="width:${Math.max(2, share)}%;background:${nutrient.color}"></i></span>
                </span>
                <span class="li-end fx-top-end">
                  <span class="num">${esc(withUnit(round(g.value, nutrient.digits), nutrient))}</span>
                  <span class="fx-top-sub">${share} % · ${g.count}×</span>
                </span>
              </div>`;
          }).join('')}
        </div>
      </section>`;
  }

  function daysHTML(p, agg, ranges) {
    const nutrient = NUTRIENT_MAP[st.nutrient];
    const range = ranges[nutrient.key];
    const list = [...agg.days.keys()].sort().reverse();
    if (!list.length) return '';
    const shown = st.showAllDays ? list : list.slice(0, DAYS_PAGE);
    return `
      <section class="section">
        <div class="section-head"><h2 class="section-title">Tage</h2><span class="fx-head-note">${list.length} getrackt</span></div>
        <div class="list fx-days">
          ${shown.map((iso) => {
            const d = agg.days.get(iso);
            const v = nutrient.key === 'alcohol' ? d.alcohol : optNum(d[nutrient.key]);
            const rate = rating(v, range, nutrient.key);
            const sub = [fmt.kcal(d.kcal), `${fmt.num(d.protein)} g Protein`, `${d.n} ${d.n === 1 ? 'Eintrag' : 'Einträge'}`].join(' · ');
            return `
              <button type="button" class="list-item tappable" data-act="day" data-date="${esc(iso)}">
                <span class="li-main">
                  <span class="li-title">${esc(fmtDate(iso, 'relative') === fmtDate(iso, 'long') ? `${weekdayShort(iso)}, ${fmtDate(iso, 'medium')}` : fmtDate(iso, 'relative'))}</span>
                  <span class="li-sub">${esc(sub)}</span>
                </span>
                <span class="li-end">
                  <span class="fx-light ${rate.tone}" aria-hidden="true"></span>
                  <span class="num">${esc(v === null ? 'nicht erfasst' : withUnit(v, nutrient))}</span>
                  ${icon('chevron-right', { size: 18 })}
                </span>
              </button>`;
          }).join('')}
        </div>
        ${list.length > shown.length ? `<button type="button" class="btn block fx-mt" data-act="more">Alle ${list.length} Tage anzeigen</button>` : ''}
      </section>`;
  }

  function render() {
    raf = 0;
    const settings = store.settings();
    const ranges = referenceRanges(settings);
    const p = periodOf(st.range, st.offset, anchor, weekStartSetting());
    const first = firstLogDate();
    const canPrev = first !== null && p.start > first;
    const canNext = st.offset > 0;
    const lastDay = p.end > today ? today : p.end;
    const agg = aggregate(p.start, lastDay);
    const stats = statsFromAgg(agg, p.start, lastDay);

    el.innerHTML = `
      <div class="fx-stats">
        ${controlsHTML(p, canPrev, canNext)}
        ${nutrientCardHTML(p, stats, agg, ranges)}
        ${stats.trackedDays ? overviewHTML(stats, ranges) : ''}
        ${macroHTML(stats)}
        ${topHTML(agg)}
        ${daysHTML(p, agg, ranges)}
      </div>`;
  }

  function schedule() {
    if (raf) return;
    raf = requestAnimationFrame(render);
  }

  const off = on(el, 'click', '[data-act]', (ev, btn) => {
    if (btn.disabled) return;
    const act = btn.dataset.act;
    if (act === 'range') {
      if (st.range === btn.dataset.range) return;
      st.range = btn.dataset.range;
      memory.range = st.range;
      st.offset = 0;
      st.showAllDays = false;
      haptic();
      render();
    } else if (act === 'prev') {
      st.offset++;
      st.showAllDays = false;
      render();
    } else if (act === 'next') {
      st.offset = Math.max(0, st.offset - 1);
      st.showAllDays = false;
      render();
    } else if (act === 'reset') {
      if (!st.offset) return;
      st.offset = 0;
      render();
    } else if (act === 'nutrient') {
      const key = btn.dataset.key;
      if (!NUTRIENT_MAP[key]) return;
      const fromOverview = btn.classList.contains('fx-ov-row');
      st.nutrient = key;
      memory.nutrient = key;
      haptic();
      render();
      if (fromOverview) {
        const card = el.querySelector('.fx-nutrients');
        if (card) {
          try { card.scrollIntoView({ block: 'start', behavior: 'smooth' }); } catch (e) { card.scrollIntoView(); }
        }
      }
    } else if (act === 'more') {
      st.showAllDays = true;
      render();
    } else if (act === 'day') {
      const iso = btn.dataset.date;
      if (isValidISO(iso)) navigate('food', { date: iso });
    }
  });

  const unsubs = ['foodLog', 'settings'].map((c) => store.subscribe(c, schedule));
  render();
  // aktiven Nährstoff-Chip sichtbar machen (horizontale Leiste)
  const activeChip = el.querySelector('.fx-nutrients .chip.active');
  if (activeChip && activeChip.parentElement) {
    const bar = activeChip.parentElement;
    bar.scrollLeft = Math.max(0, activeChip.offsetLeft - bar.clientWidth / 2 + activeChip.clientWidth / 2);
  }

  return () => {
    off();
    unsubs.forEach((u) => u());
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
  };
}

export default { mount };
