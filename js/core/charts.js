// Life – Charts: reine String-Generatoren (SVG/HTML), Farben über CSS-Variablen.
// Rückgabe immer ein String zum Einfügen per innerHTML (nicht in ein <svg> verschachteln).
//   ring({ value, max, size=120, stroke=10, label='', sublabel='', color='var(--accent)' })  → <svg class="chart-ring">
//   bars({ data:[{label,value,highlight}], height=140, goal=null, unit='', color })            → <div class="chart chart-bars">
//   line({ data:[{label,value}], height=140, unit='', color, showDots=true, smooth=true })     → <div class="chart chart-line">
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
export function bars({ data = [], height = 140, goal = null, unit = '', color } = {}) {
  const items = Array.isArray(data) ? data.filter((d) => d && typeof d === 'object') : [];
  const h = posNum(height, 140);
  const col = safeColor(color);
  const goalVal = isNum(goal) && Number(goal) > 0 ? Number(goal) : null;
  const values = items.map((d) => Math.max(0, num(d.value)));
  const maxVal = Math.max(0, goalVal || 0, ...values);
  const scale = maxVal > 0 ? maxVal * 1.06 : 1;
  const anyHl = items.some((d) => d.highlight);
  const dense = items.length > 14;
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
      const val = d.highlight && !zero ? `<span class="cb-val">${esc(fmtNum(v))}</span>` : '';
      return (
        `<div class="cb-col${d.highlight ? ' hl' : ''}${dim ? ' dim' : ''}">` +
        `<div class="cb-bar${zero ? ' zero' : ''}" style="height:${zero ? 0 : pct}%;background:${esc(col)}">${val}</div>` +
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

  let goalHtml = '';
  if (goalVal) {
    const gp = r2(clamp((goalVal / scale) * 100, 0, 100));
    goalHtml =
      `<div class="cb-layer"><div class="cb-goal" style="bottom:${gp}%">` +
      `<span class="cb-goal-label">Ziel ${esc(withUnit(goalVal, unit))}</span></div></div>`;
  }

  const aria = items
    .slice(0, 40)
    .map((d, i) => `${d.label ?? ''} ${withUnit(values[i], unit)}`.trim())
    .join(', ');

  return (
    `<div class="chart chart-bars${dense ? ' dense' : ''}" style="--chart-h:${h}px" role="img" aria-label="${esc(aria)}">` +
    `<div class="cb-plot">${goalHtml}${cols}</div>` +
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

export function line({ data = [], height = 140, unit = '', color, showDots = true, smooth = true } = {}) {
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
  let lo = dataMin;
  let hi = dataMax;
  if (hi - lo < 1e-9) {
    const pad = Math.max(1, Math.abs(hi) * 0.05);
    lo -= pad;
    hi += pad;
  }
  const yOf = (v) => Y_BOT - ((v - lo) / (hi - lo)) * (Y_BOT - Y_TOP);
  const pts = valid.map((p) => ({ x: xOf(p.i), y: yOf(p.v), i: p.i, v: p.v }));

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
    `, Minimum ${minLabel}, Maximum ${maxLabel}`;

  return (
    `<div class="chart chart-line" style="--chart-h:${h}px" role="img" aria-label="${esc(aria)}">` +
    `<div class="cl-main"><div class="cl-plot">${grid}${svg}${dots}</div>` +
    (labels ? `<div class="cl-labels">${labels}</div>` : '') +
    `</div>${axis}</div>`
  );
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

export default { ring, bars, line, progress };
