// Life – Charts: reine String-Generatoren (SVG/HTML), Farben über CSS-Variablen.
// Rückgabe immer ein String zum Einfügen per innerHTML (nicht in ein <svg> verschachteln).
//   ring({ value, max, size=120, stroke=10, label='', sublabel='', color='var(--accent)' })  → <svg class="chart-ring">
//   bars({ data:[{label,value,highlight,color?}], height=140, goal=null, unit='', color,
//          rangeMin=null, rangeMax=null, avg=null, avgLabel='Ø', format=null })               → <div class="chart chart-bars">
//        format(wert) → Text statt Zahl + unit (z. B. „7:30 h“)
//        rangeMin/rangeMax: schattierte Zielzone (nur min → bis oben, nur max → ab 0); avg: Durchschnittslinie
//   line({ data:[{label,value}], height=140, unit='', color, showDots=true, smooth=true,
//          rangeMin=null, rangeMax=null, avg=null, avgLabel='Ø' })                            → <div class="chart chart-line">
//   donut({ data:[{label,value,color}], size=140, stroke, label='', sublabel='', unit='', legend=false })
//        → <svg class="chart-donut"> bzw. mit legend:true <div class="chart-donut-wrap"> (SVG + Legende)
//   progress({ value, max, color })                                                             → <div class="progress">

const DEFAULT_COLOR = 'var(--accent)';
let uidCounter = 0;

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

function num(value, fallback = 0) {
  if (value === null || value === undefined || value === '') return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function posNum(value, fallback) {
  const n = num(value, fallback);
  return n > 0 ? n : fallback;
}

function isNum(value) {
  return value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value));
}

function clamp(n, lo, hi) {
  return Math.min(hi, Math.max(lo, n));
}

// Nur harmlose Farbausdrücke zulassen (Hex, Namen, var(), rgb(), hsl(), color-mix …)
function safeColor(color, fallback = DEFAULT_COLOR) {
  if (typeof color !== 'string') return fallback;
  const c = color.trim();
  return c && /^[\w#(),.%\s-]+$/.test(c) ? c : fallback;
}

function r2(n) {
  return Math.round(n * 100) / 100;
}

function fmtNum(n) {
  const v = num(n);
  const digits = Math.abs(v) < 1000 && Math.round(v * 10) % 10 !== 0 ? 1 : 0;
  try {
    return new Intl.NumberFormat('de-DE', { minimumFractionDigits: 0, maximumFractionDigits: digits }).format(v);
  } catch (e) {
    const fixed = v.toFixed(digits).replace('.', ',');
    return fixed.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  }
}

function withUnit(n, unit) {
  return unit ? `${fmtNum(n)} ${unit}` : fmtNum(n);
}

function rangeText(range, unit) {
  if (range.lo !== null && range.hi !== null) return `Zielbereich ${withUnit(range.lo, unit)} bis ${withUnit(range.hi, unit)}`;
  if (range.lo !== null) return `Zielbereich ab ${withUnit(range.lo, unit)}`;
  return `Zielbereich bis ${withUnit(range.hi, unit)}`;
}

/* ------------------------------------------------------------------ */
/* Ring                                                                */
/* ------------------------------------------------------------------ */
export function ring({
  value = 0,
  max = 100,
  size = 120,
  stroke = 10,
  label = '',
  sublabel = '',
  color = DEFAULT_COLOR
} = {}) {
  const v = Math.max(0, num(value));
  const m = num(max);
  const s = posNum(size, 120);
  const sw = clamp(posNum(stroke, 10), 1, s / 2 - 1);
  const c = s / 2;
  const r = (s - sw) / 2;
  const circ = 2 * Math.PI * r;
  const over = m > 0 && v > m;
  const pct = m > 0 ? Math.min(v / m, 1) : 0;
  const arcColor = over ? 'var(--danger)' : safeColor(color);
  const dash = r2(pct * circ);

  const track = `<circle cx="${c}" cy="${c}" r="${r2(r)}" fill="none" stroke-width="${sw}" style="stroke:var(--track)"/>`;
  const arc =
    dash > 0.01
      ? `<circle class="ring-arc" cx="${c}" cy="${c}" r="${r2(r)}" fill="none" stroke-width="${sw}" ` +
        `stroke-linecap="round" stroke-dasharray="${dash} ${r2(circ + 1)}" transform="rotate(-90 ${c} ${c})" ` +
        `style="stroke:${esc(arcColor)}"/>`
      : '';

  const labelText = String(label ?? '');
  const subText = String(sublabel ?? '');
  const labelFs = Math.max(12, Math.round(s * 0.2));
  const subFs = Math.max(10, Math.round(s * 0.095));
  let texts = '';
  if (labelText) {
    const y = subText ? r2(c - subFs * 0.6) : c;
    texts +=
      `<text x="${c}" y="${y}" text-anchor="middle" dominant-baseline="central" ` +
      `style="font-size:${labelFs}px;font-weight:700;letter-spacing:-0.02em;font-variant-numeric:tabular-nums;fill:var(--text)">` +
      `${esc(labelText)}</text>`;
  }
  if (subText) {
    const y = labelText ? r2(c + labelFs * 0.58) : c;
    texts +=
      `<text x="${c}" y="${y}" text-anchor="middle" dominant-baseline="central" ` +
      `style="font-size:${subFs}px;font-weight:500;fill:var(--text-2)">${esc(subText)}</text>`;
  }

  const aria = [labelText, subText].filter(Boolean).join(' ') || `${fmtNum(v)} von ${fmtNum(m)}`;
  return (
    `<svg class="chart-ring${over ? ' over' : ''}" viewBox="0 0 ${s} ${s}" width="${s}" height="${s}" ` +
    `role="img" aria-label="${esc(aria)}">${track}${arc}${texts}</svg>`
  );
}

/* ------------------------------------------------------------------ */
/* Säulen                                                              */
/* ------------------------------------------------------------------ */
function rangeOf(rangeMin, rangeMax) {
  let lo = isNum(rangeMin) ? Number(rangeMin) : null;
  let hi = isNum(rangeMax) ? Number(rangeMax) : null;
  if (lo !== null && hi !== null && lo > hi) [lo, hi] = [hi, lo];
  return { lo, hi, has: lo !== null || hi !== null };
}

export function bars({
  data = [],
  height = 140,
  goal = null,
  unit = '',
  color,
  rangeMin = null,
  rangeMax = null,
  avg = null,
  avgLabel = 'Ø',
  format = null
} = {}) {
  const text = (v) => (typeof format === 'function' ? String(format(v)) : withUnit(v, unit));
  const items = Array.isArray(data) ? data.filter((d) => d && typeof d === 'object') : [];
  const h = posNum(height, 140);
  const col = safeColor(color);
  const goalVal = isNum(goal) && Number(goal) > 0 ? Number(goal) : null;
  const range = rangeOf(rangeMin, rangeMax);
  const avgVal = isNum(avg) && Number(avg) > 0 ? Number(avg) : null;
  const values = items.map((d) => Math.max(0, num(d.value)));
  const maxVal = Math.max(0, goalVal || 0, range.lo || 0, range.hi || 0, avgVal || 0, ...values);
  const scale = maxVal > 0 ? maxVal * 1.06 : 1;
  const anyHl = items.some((d) => d.highlight);
  const dense = items.length > 14;
  const xdense = items.length > 40; // z. B. 91 Tage / 52 Wochen: Lücken minimal, sonst bleiben keine Balken übrig
  const labelStep = items.length > 12 ? Math.ceil(items.length / 7) : 1;

  if (!items.length) {
    return (
      `<div class="chart chart-bars" style="--chart-h:${h}px" role="img" aria-label="Keine Daten">` +
      `<div class="cb-plot"><div class="chart-empty">Noch keine Daten</div></div></div>`
    );
  }

  const cols = items
    .map((d, i) => {
      const v = values[i];
      const pct = r2(clamp((v / scale) * 100, 0, 100));
      const zero = v <= 0;
      const dim = anyHl && !d.highlight;
      const val = d.highlight && !zero ? `<span class="cb-val">${esc(typeof format === 'function' ? format(v) : fmtNum(v))}</span>` : '';
      return (
        `<div class="cb-col${d.highlight ? ' hl' : ''}${dim ? ' dim' : ''}">` +
        `<div class="cb-bar${zero ? ' zero' : ''}" style="height:${zero ? 0 : pct}%;background:${esc(d.color ? safeColor(d.color, col) : col)}">${val}</div>` +
        `</div>`
      );
    })
    .join('');

  const labels = items
    .map((d, i) => {
      const show = labelStep === 1 || i % labelStep === 0 || d.highlight;
      const text = show ? esc(d.label ?? '') : '';
      return `<span class="cb-label${d.highlight ? ' hl' : ''}">${text}</span>`;
    })
    .join('');

  const pctOf = (v) => r2(clamp((v / scale) * 100, 0, 100));
  let layer = '';
  if (range.has) {
    const lo = range.lo !== null ? pctOf(range.lo) : 0;
    const hi = range.hi !== null ? pctOf(range.hi) : 100;
    layer += `<div class="cb-range${range.hi === null ? ' open-top' : ''}" style="bottom:${lo}%;height:${r2(Math.max(0, hi - lo))}%"></div>`;
  }
  if (avgVal) {
    layer +=
      `<div class="cb-avg" style="bottom:${pctOf(avgVal)}%">` +
      `<span class="cb-avg-label">${esc(avgLabel)} ${esc(text(avgVal))}</span></div>`;
  }
  if (goalVal) {
    layer +=
      `<div class="cb-goal" style="bottom:${pctOf(goalVal)}%">` +
      `<span class="cb-goal-label">Ziel ${esc(withUnit(goalVal, unit))}</span></div>`;
  }
  const layerHtml = layer ? `<div class="cb-layer">${layer}</div>` : '';

  let aria = items
    .slice(0, 40)
    .map((d, i) => `${d.label ?? ''} ${values[i] > 0 || typeof format !== 'function' ? text(values[i]) : 'kein Eintrag'}`.trim())
    .join(', ');
  if (avgVal) aria += `. Durchschnitt ${text(avgVal)}`;
  if (range.has) aria += `. ${rangeText(range, unit)}`;

  return (
    `<div class="chart chart-bars${dense ? ' dense' : ''}${xdense ? ' xdense' : ''}" style="--chart-h:${h}px" role="img" aria-label="${esc(aria)}">` +
    `<div class="cb-plot">${layerHtml}${cols}</div>` +
    `<div class="cb-labels">${labels}</div>` +
    `</div>`
  );
}

/* ------------------------------------------------------------------ */
/* Linie                                                               */
/* ------------------------------------------------------------------ */
const PAD_X = 3;   // % links/rechts
const Y_TOP = 12;  // % oben (Platz für Punkte)
const Y_BOT = 88;  // % unten

// Monotone kubische Interpolation (Fritsch–Carlson) → kein Überschwingen
function smoothPath(pts) {
  const n = pts.length;
  if (n < 3) return straightPath(pts);
  const dx = [];
  const m = [];
  for (let i = 0; i < n - 1; i++) {
    dx[i] = pts[i + 1].x - pts[i].x;
    m[i] = dx[i] === 0 ? 0 : (pts[i + 1].y - pts[i].y) / dx[i];
  }
  const t = new Array(n);
  t[0] = m[0];
  t[n - 1] = m[n - 2];
  for (let i = 1; i < n - 1; i++) {
    t[i] = m[i - 1] * m[i] <= 0 ? 0 : (m[i - 1] + m[i]) / 2;
  }
  for (let i = 0; i < n - 1; i++) {
    if (m[i] === 0) {
      t[i] = 0;
      t[i + 1] = 0;
      continue;
    }
    const a = t[i] / m[i];
    const b = t[i + 1] / m[i];
    const s = a * a + b * b;
    if (s > 9) {
      const tau = 3 / Math.sqrt(s);
      t[i] = tau * a * m[i];
      t[i + 1] = tau * b * m[i];
    }
  }
  let d = `M${r2(pts[0].x)} ${r2(pts[0].y)}`;
  for (let i = 0; i < n - 1; i++) {
    const h = dx[i] / 3;
    const c1x = pts[i].x + h;
    const c1y = pts[i].y + t[i] * h;
    const c2x = pts[i + 1].x - h;
    const c2y = pts[i + 1].y - t[i + 1] * h;
    d += `C${r2(c1x)} ${r2(c1y)} ${r2(c2x)} ${r2(c2y)} ${r2(pts[i + 1].x)} ${r2(pts[i + 1].y)}`;
  }
  return d;
}

function straightPath(pts) {
  return pts.map((p, i) => `${i ? 'L' : 'M'}${r2(p.x)} ${r2(p.y)}`).join('');
}

export function line({
  data = [],
  height = 140,
  unit = '',
  color,
  showDots = true,
  smooth = true,
  rangeMin = null,
  rangeMax = null,
  avg = null,
  avgLabel = 'Ø'
} = {}) {
  const items = Array.isArray(data) ? data.map((d) => (d && typeof d === 'object' ? d : {})) : [];
  const h = posNum(height, 140);
  const col = safeColor(color);
  const n = items.length;
  const xOf = (i) => (n <= 1 ? 50 : PAD_X + (i * (100 - 2 * PAD_X)) / (n - 1));

  const valid = [];
  items.forEach((d, i) => {
    if (isNum(d.value)) valid.push({ i, v: Number(d.value) });
  });

  const grid =
    `<div class="cl-grid" style="top:${Y_TOP}%"></div>` +
    `<div class="cl-grid" style="top:${(Y_TOP + Y_BOT) / 2}%"></div>` +
    `<div class="cl-grid" style="top:${Y_BOT}%"></div>`;

  if (!valid.length) {
    return (
      `<div class="chart chart-line" style="--chart-h:${h}px" role="img" aria-label="Keine Daten">` +
      `<div class="cl-main"><div class="cl-plot">${grid}<div class="chart-empty">Noch keine Daten</div></div></div>` +
      `</div>`
    );
  }

  const vals = valid.map((p) => p.v);
  const dataMin = Math.min(...vals);
  const dataMax = Math.max(...vals);
  const range = rangeOf(rangeMin, rangeMax);
  const avgVal = isNum(avg) ? Number(avg) : null;
  const extra = [range.lo, range.hi, avgVal].filter((v) => v !== null);
  let lo = Math.min(dataMin, ...extra);
  let hi = Math.max(dataMax, ...extra);
  if (hi - lo < 1e-9) {
    const pad = Math.max(1, Math.abs(hi) * 0.05);
    lo -= pad;
    hi += pad;
  }
  const yOf = (v) => Y_BOT - ((v - lo) / (hi - lo)) * (Y_BOT - Y_TOP);
  const pts = valid.map((p) => ({ x: xOf(p.i), y: yOf(p.v), i: p.i, v: p.v }));

  let refs = '';
  if (range.has) {
    const top = range.hi !== null ? r2(clamp(yOf(range.hi), 0, 100)) : 0;
    const bottom = range.lo !== null ? r2(clamp(yOf(range.lo), 0, 100)) : 100;
    refs += `<div class="cl-range" style="top:${top}%;height:${r2(Math.max(0, bottom - top))}%"></div>`;
  }
  if (avgVal !== null) {
    refs +=
      `<div class="cl-avg" style="top:${r2(clamp(yOf(avgVal), 0, 100))}%">` +
      `<span class="cl-avg-label">${esc(avgLabel)} ${esc(withUnit(avgVal, unit))}</span></div>`;
  }

  const gid = `lg${(++uidCounter).toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;
  const safe = esc(col);
  let svg = '';
  if (pts.length >= 2) {
    const d = smooth ? smoothPath(pts) : straightPath(pts);
    const first = pts[0];
    const last = pts[pts.length - 1];
    const area = `${d}L${r2(last.x)} 100L${r2(first.x)} 100Z`;
    svg =
      `<svg class="cl-svg" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">` +
      `<defs><linearGradient id="${gid}" x1="0" y1="0" x2="0" y2="1">` +
      `<stop offset="0" style="stop-color:${safe};stop-opacity:0.26"/>` +
      `<stop offset="1" style="stop-color:${safe};stop-opacity:0"/>` +
      `</linearGradient></defs>` +
      `<path d="${area}" fill="url(#${gid})" stroke="none"/>` +
      `<path d="${d}" fill="none" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round" ` +
      `vector-effect="non-scaling-stroke" style="stroke:${safe}"/>` +
      `</svg>`;
  }

  let dots = '';
  const lastIdx = pts.length - 1;
  if (showDots || pts.length === 1) {
    const showAll = pts.length <= 31;
    dots = pts
      .map((p, k) => {
        const isLast = k === lastIdx;
        if (!showAll && !isLast) return '';
        const bg = isLast ? `;background:${safe}` : '';
        return `<span class="cl-dot${isLast ? ' last' : ''}" style="left:${r2(p.x)}%;top:${r2(p.y)}%;border-color:${safe}${bg}"></span>`;
      })
      .join('');
  }

  // X-Beschriftungen
  let labelIdx;
  if (n <= 7) {
    labelIdx = items.map((_, i) => i);
  } else {
    labelIdx = [...new Set([0, Math.round((n - 1) / 3), Math.round((2 * (n - 1)) / 3), n - 1])];
  }
  const labels = labelIdx
    .filter((i) => items[i] && items[i].label !== undefined && items[i].label !== null && items[i].label !== '')
    .map((i) => {
      const pos = n <= 1 ? 'center' : i === 0 ? 'first' : i === n - 1 ? 'last' : '';
      const cls = pos ? ` class="${pos}"` : '';
      return `<span${cls} style="left:${r2(xOf(i))}%">${esc(items[i].label)}</span>`;
    })
    .join('');

  // Y-Achse (Min/Max dezent)
  const maxLabel = withUnit(dataMax, unit);
  const minLabel = withUnit(dataMin, unit);
  const axisItems =
    dataMax - dataMin < 1e-9
      ? [{ y: yOf(dataMax), t: maxLabel }]
      : [
          { y: yOf(dataMax), t: maxLabel },
          { y: yOf(dataMin), t: minLabel }
        ];
  const axisWidth = Math.max(...axisItems.map((a) => a.t.length)) + 0.5;
  const axis =
    `<div class="cl-axis" style="width:${axisWidth}ch">` +
    axisItems.map((a) => `<span style="top:${r2(a.y)}%">${esc(a.t)}</span>`).join('') +
    `</div>`;

  const lastP = pts[lastIdx];
  const lastItem = items[lastP.i] || {};
  const aria =
    `Verlauf: ${valid.length} ${valid.length === 1 ? 'Wert' : 'Werte'}, zuletzt ${withUnit(lastP.v, unit)}` +
    (lastItem.label ? ` (${lastItem.label})` : '') +
    `, Minimum ${minLabel}, Maximum ${maxLabel}` +
    (avgVal !== null ? `, Durchschnitt ${withUnit(avgVal, unit)}` : '') +
    (range.has ? `, ${rangeText(range, unit)}` : '');

  return (
    `<div class="chart chart-line" style="--chart-h:${h}px" role="img" aria-label="${esc(aria)}">` +
    `<div class="cl-main"><div class="cl-plot">${grid}${refs}${svg}${dots}</div>` +
    (labels ? `<div class="cl-labels">${labels}</div>` : '') +
    `</div>${axis}</div>`
  );
}

/* ------------------------------------------------------------------ */
/* Donut                                                               */
/* ------------------------------------------------------------------ */
const DONUT_PALETTE = [
  'var(--c-protein)', 'var(--c-carbs)', 'var(--c-fat)', 'var(--c-kcal)',
  'var(--c-sugar)', 'var(--c-fiber)', 'var(--c-alcohol)', 'var(--c-salt)', 'var(--accent)'
];

export function donut({
  data = [],
  size = 140,
  stroke = null,
  label = '',
  sublabel = '',
  unit = '',
  legend = false
} = {}) {
  const items = (Array.isArray(data) ? data : [])
    .filter((d) => d && typeof d === 'object')
    .map((d, i) => ({
      label: String(d.label ?? ''),
      value: Math.max(0, num(d.value)),
      color: safeColor(d.color, DONUT_PALETTE[i % DONUT_PALETTE.length])
    }));
  const s = posNum(size, 140);
  const sw = clamp(posNum(stroke, Math.round(s * 0.13)), 2, s / 2 - 1);
  const c = s / 2;
  const r = (s - sw) / 2;
  const circ = 2 * Math.PI * r;
  const total = items.reduce((a, d) => a + d.value, 0);
  const visible = items.filter((d) => d.value > 0);
  const gap = visible.length > 1 ? Math.min(circ * 0.012 + sw * 0.35, circ / (visible.length * 4)) : 0;

  let segs = `<circle cx="${c}" cy="${c}" r="${r2(r)}" fill="none" stroke-width="${sw}" style="stroke:var(--track)"/>`;
  if (total > 0) {
    let offset = 0;
    visible.forEach((d) => {
      const len = (d.value / total) * circ;
      const dash = Math.max(0.01, len - gap);
      segs +=
        `<circle class="donut-seg" cx="${c}" cy="${c}" r="${r2(r)}" fill="none" stroke-width="${sw}" ` +
        `stroke-linecap="${gap > 0 ? 'butt' : 'round'}" stroke-dasharray="${r2(dash)} ${r2(circ - dash + 1)}" ` +
        `stroke-dashoffset="${r2(-offset)}" transform="rotate(-90 ${c} ${c})" style="stroke:${esc(d.color)}"/>`;
      offset += len;
    });
  }

  const labelText = String(label ?? '');
  const subText = String(sublabel ?? '');
  const labelFs = Math.max(12, Math.round(s * 0.17));
  const subFs = Math.max(10, Math.round(s * 0.09));
  let texts = '';
  if (labelText) {
    const y = subText ? r2(c - subFs * 0.6) : c;
    texts +=
      `<text x="${c}" y="${y}" text-anchor="middle" dominant-baseline="central" ` +
      `style="font-size:${labelFs}px;font-weight:700;letter-spacing:-0.02em;font-variant-numeric:tabular-nums;fill:var(--text)">` +
      `${esc(labelText)}</text>`;
  }
  if (subText) {
    const y = labelText ? r2(c + labelFs * 0.62) : c;
    texts +=
      `<text x="${c}" y="${y}" text-anchor="middle" dominant-baseline="central" ` +
      `style="font-size:${subFs}px;font-weight:500;fill:var(--text-2)">${esc(subText)}</text>`;
  }

  const pctOf = (v) => (total > 0 ? Math.round((v / total) * 100) : 0);
  const aria = total > 0
    ? items.map((d) => `${d.label} ${withUnit(d.value, unit)} (${pctOf(d.value)} %)`).join(', ')
    : 'Keine Daten';
  const svg =
    `<svg class="chart-donut" viewBox="0 0 ${s} ${s}" width="${s}" height="${s}" role="img" aria-label="${esc(aria)}">` +
    `${segs}${texts}</svg>`;
  if (!legend) return svg;

  const rows = items
    .map((d) =>
      `<li><span class="dl-dot" style="background:${esc(d.color)}"></span>` +
      `<span class="dl-label">${esc(d.label)}</span>` +
      `<span class="dl-value">${esc(withUnit(d.value, unit))}${total > 0 ? ` <span class="dim">· ${pctOf(d.value)} %</span>` : ''}</span></li>`)
    .join('');
  return `<div class="chart-donut-wrap">${svg}<ul class="donut-legend">${rows}</ul></div>`;
}

/* ------------------------------------------------------------------ */
/* Fortschrittsbalken                                                  */
/* ------------------------------------------------------------------ */
export function progress({ value = 0, max = 100, color } = {}) {
  const v = Math.max(0, num(value));
  const m = num(max);
  const over = m > 0 && v > m;
  const pct = m > 0 ? clamp((v / m) * 100, 0, 100) : 0;
  const bg = !over && color ? `;background:${esc(safeColor(color))}` : '';
  return (
    `<div class="progress${over ? ' over' : ''}" role="progressbar" aria-valuemin="0" ` +
    `aria-valuemax="${r2(Math.max(0, m))}" aria-valuenow="${r2(v)}">` +
    `<div class="progress-bar" style="width:${r2(pct)}%${bg}"></div></div>`
  );
}

export default { ring, bars, line, donut, progress };
