// Körperkarte: Silhouette vorne + hinten mit 19 Muskelregionen als eigene Flächen.
// Reiner SVG-String, Farben über CSS-Variablen (inline gesetzt → funktioniert auch ohne exercise.css).

import { MUSCLE_REGIONS, REGION_LABELS, exerciseRegions } from '../data/exercises.js';

export { MUSCLE_REGIONS, REGION_LABELS };

// ---------- Geometrie ----------
// Jede Figur: Mittelachse x = 0, Kopf oben bei y ≈ 4, Füße bei y ≈ 206.
// Formen werden für die rechte Bildhälfte (x ≥ 0) definiert und gespiegelt.

const r1 = (v) => Math.round(v * 10) / 10;

// Geschlossener Catmull-Rom-Spline als kubische Bézier-Kurve.
function smooth(pts, dx = 0, mirror = false) {
  const p = pts.map(([x, y]) => [dx + (mirror ? -x : x), y]);
  const n = p.length;
  const k = 1 / 6;
  let d = `M${r1(p[0][0])} ${r1(p[0][1])}`;
  for (let i = 0; i < n; i++) {
    const p0 = p[(i - 1 + n) % n];
    const p1 = p[i];
    const p2 = p[(i + 1) % n];
    const p3 = p[(i + 2) % n];
    const c1 = [p1[0] + (p2[0] - p0[0]) * k, p1[1] + (p2[1] - p0[1]) * k];
    const c2 = [p2[0] - (p3[0] - p1[0]) * k, p2[1] - (p3[1] - p1[1]) * k];
    d += `C${r1(c1[0])} ${r1(c1[1])} ${r1(c2[0])} ${r1(c2[1])} ${r1(p2[0])} ${r1(p2[1])}`;
  }
  return `${d}Z`;
}

// Silhouette (Teile überlappen, gleiche Füllung → wirkt wie eine Fläche)
const BODY = {
  neck: [[5.2, 25], [6.4, 33], [8, 39], [0, 40], [0, 25]],
  trunk: [
    [0, 35.5], [7, 35.5], [16, 38.2], [24, 40.6], [27.6, 46], [26.4, 57], [22.8, 65], [20.6, 78],
    [18, 95], [19.2, 105], [22.4, 115], [21.4, 126], [12, 129], [0, 128]
  ],
  leg: [
    [22.4, 113], [23.6, 128], [22.4, 143], [18.2, 155], [17.6, 166], [16.8, 180], [13, 194], [11.6, 199],
    [13.4, 204.5], [9, 206.5], [3.4, 205.6], [3.2, 198], [3.8, 186], [3, 172], [4, 160], [2.6, 148],
    [1.4, 133], [1.2, 124]
  ],
  upperArm: [[22, 41.5], [29, 41.8], [33.6, 48], [35.2, 60], [35.6, 74], [35, 87], [30.5, 90.5], [26.6, 88], [25.4, 74], [24.4, 60], [22.4, 50]],
  forearm: [[27, 86], [34.6, 85.5], [37.2, 96], [37, 109], [35.6, 118.5], [31.6, 119.5], [30.2, 110], [28.4, 99]],
  hand: [[31.4, 117.5], [35.8, 117.6], [37.4, 124], [36.6, 132], [33.6, 135.5], [31, 131], [30.4, 123.5]]
};

const HEAD = { cx: 0, cy: 15.6, rx: 8.6, ry: 11.6 };

// Muskelformen je Ansicht: [region, punkte]
const FRONT = [
  ['traps', [[6.4, 30.6], [12, 35.6], [19.6, 39.4], [12, 40.2], [7.6, 38.4]]],
  ['chest', [[1.4, 42.4], [9, 40.6], [17.2, 41.6], [21.6, 46.2], [22.4, 53], [20.6, 60.2], [14.6, 64.4], [6.4, 64.6], [1.4, 61.4]]],
  ['front-delts', [[21.4, 41.2], [26.2, 42.2], [29, 46.8], [29.2, 53.4], [27.4, 58.8], [25.6, 55.6], [24.4, 49.2]]],
  ['side-delts', [[28.2, 42.2], [31.8, 45.6], [34, 51.4], [33.8, 58], [31.4, 60.2], [30.8, 53.4], [30.2, 47]]],
  ['biceps', [[25.6, 61.8], [29.2, 60.6], [32.8, 63.4], [33.6, 72], [32.6, 81.6], [29.8, 86.4], [27.2, 83.6], [26, 74]]],
  ['forearms', [[27.8, 89.4], [31.6, 87.8], [34.8, 90.6], [36, 99], [35.2, 108.6], [33.4, 116], [31.6, 114], [30.4, 106], [28.6, 97]]],
  ['abs', [[1.3, 67.2], [5, 66.6], [8.4, 66.4], [8.8, 71], [8.8, 75], [5, 75.4], [1.3, 75.8]]],
  ['abs', [[1.3, 78.6], [5, 78.4], [9, 78.2], [9.3, 82.6], [9.3, 86.8], [5, 87.2], [1.3, 87.4]]],
  ['abs', [[1.3, 90.2], [5, 90], [9.5, 89.8], [9.6, 94.4], [9.4, 98.2], [5, 98.6], [1.3, 98.8]]],
  ['abs', [[1.3, 101.8], [5, 101.6], [9.2, 101.4], [8.6, 110], [5.4, 117.4], [1.3, 119.6]]],
  ['obliques', [[11.2, 67.2], [16.8, 66.6], [20.4, 70], [19.6, 82], [18, 94.6], [16.6, 103.4], [12.4, 108.6], [11.6, 99], [11.6, 86], [11.2, 76]]],
  ['abductors', [[17.6, 108.4], [21, 112.4], [22.2, 118.6], [21.4, 123.4], [19.8, 122.6], [18.4, 116.4]]],
  ['quads', [[17, 124.6], [20.2, 128.6], [21.6, 134], [21.2, 143.4], [18.6, 151.6], [16.6, 149.4], [15.8, 138], [15.6, 129]]],
  ['quads', [[7.6, 124.2], [12.4, 118.8], [13.8, 124], [13.8, 137], [14.4, 148.4], [13, 155.2], [9, 153.6], [6.8, 148.6], [7.4, 140], [7.6, 131]]],
  ['adductors', [[2, 125.6], [5.4, 123.4], [6.6, 130], [6.4, 139.6], [5.6, 147.4], [3.2, 142.4], [2, 134]]],
  ['calves', [[3.8, 163], [6.8, 159.4], [8.8, 165], [8.6, 175.4], [6.8, 186.6], [4.6, 184], [3.8, 174]]],
  ['calves', [[13.2, 160.4], [16.4, 163], [17, 170.4], [15.6, 180.4], [13.2, 186], [12.6, 175], [12.4, 166]]]
];

const BACK = [
  ['upper-back', [[12.6, 47.6], [18.6, 44.6], [22, 49], [22.6, 57.2], [17.8, 61.8], [12.4, 59.4], [11, 53]]],
  ['lats', [[9.8, 63.4], [17.4, 64.4], [23, 59.8], [24.8, 65.4], [23.2, 80.4], [19.4, 91.6], [14, 98.2], [11, 89.6], [9, 77]]],
  ['lower-back', [[1.3, 74], [6.2, 73.2], [7.8, 84.6], [10.4, 97.8], [10.6, 108], [6.4, 111], [1.3, 111.4]]],
  ['traps', [[1.3, 29.6], [6, 30], [9.4, 36.4], [20.4, 39.6], [11.4, 45], [8.2, 55], [4, 64.8], [1.3, 68.6]]],
  ['rear-delts', [[22.2, 42.4], [27.4, 43.6], [29.8, 49.8], [29.2, 57], [25.8, 56.2], [24, 50]]],
  ['side-delts', [[28.8, 42.6], [32.2, 46], [34.4, 52], [33.8, 58.8], [31.4, 60], [31, 52.6], [30.4, 47.4]]],
  ['triceps', [[26, 62.4], [29.4, 61.2], [33.8, 63.4], [34.8, 73], [33.6, 82.6], [30.2, 86.6], [27.4, 84], [26.6, 73]]],
  ['forearms', [[27.8, 89.4], [31.6, 87.8], [34.8, 90.6], [36, 99], [35.2, 108.6], [33.4, 116], [31.6, 114], [30.4, 106], [28.6, 97]]],
  ['obliques', [[14.6, 102], [19.2, 97], [18.8, 103.6], [19.4, 106.6], [15, 107.4]]],
  ['abductors', [[12.4, 110.8], [19.6, 109.6], [22, 113.8], [21.8, 118.2], [17, 114.4], [12.8, 113]]],
  ['glutes', [[1.4, 115.6], [11.4, 115.6], [20, 119.8], [22.4, 126.4], [19.8, 134.6], [11.4, 138.4], [4, 137.4], [1.4, 132]]],
  ['adductors', [[1.8, 139.8], [4.2, 140], [4.4, 147.4], [2.6, 147]]],
  ['hamstrings', [[6, 140.6], [10.6, 140.8], [11, 150.4], [10.4, 157.2], [7.4, 156.8], [5.8, 149.6]]],
  ['hamstrings', [[12.8, 140.6], [19.4, 138.6], [21.2, 144], [18.4, 154], [14.6, 157.4], [13, 150.6]]],
  ['calves', [[3.6, 162.4], [8.6, 160.2], [9.2, 168.4], [8.6, 178.6], [5.8, 183], [4, 172.4]]],
  ['calves', [[10.6, 160.2], [15.6, 161], [17, 167.6], [15.6, 177.6], [11.8, 182.6], [10.8, 170.4]]]
];

// ---------- Darstellung ----------
const VB_W = 220;
const VB_H = 232;
const FIG_FRONT = 55;
const FIG_BACK = 165;

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escAttr = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]);

function normList(list) {
  if (!list) return [];
  const arr = Array.isArray(list) ? list : [list];
  const out = [];
  for (const r of arr) {
    const id = typeof r === 'string' ? r.trim() : '';
    if (MUSCLE_REGIONS.includes(id) && !out.includes(id)) out.push(id);
  }
  return out;
}

// Akzeptiert { primary, secondary }, ein Übungsobjekt (mit .regions oder eigene Übung) oder eine Übungs-ID.
// Hinweis: Bibliotheks-Übungen haben zusätzlich ein Textfeld „secondary“ – deshalb zählt .regions zuerst.
function readRegions(input) {
  if (!input) return { primary: [], secondary: [] };
  if (typeof input === 'string') return exerciseRegions(input);
  if (typeof input !== 'object') return { primary: [], secondary: [] };
  if (input.regions && typeof input.regions === 'object') return input.regions;
  if (Array.isArray(input.primary) || Array.isArray(input.secondary) || typeof input.primary === 'string') return input;
  if (input.id || input.name) return exerciseRegions(input);
  return { primary: [], secondary: [] };
}

function area(pts) {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[(i + 1) % pts.length];
    a += x1 * y2 - x2 * y1;
  }
  return a / 2;
}

// Alle Körperteile als Teilpfade EINES Pfads mit gleichem Umlaufsinn (nonzero):
// Überlappungen werden nur einmal gefüllt, halbtransparente Füllung bleibt gleichmäßig.
function silhouette(dx) {
  let d = '';
  for (const part of ['neck', 'trunk', 'leg', 'upperArm', 'forearm', 'hand']) {
    const pts = BODY[part];
    for (const mirror of [false, true]) {
      const m = pts.map(([x, y]) => [mirror ? -x : x, y]);
      const ccw = area(m) > 0;
      const ordered = ccw ? m : m.slice().reverse();
      d += smooth(ordered, dx, false);
    }
  }
  const { cx, cy, rx, ry } = HEAD;
  const x = dx + cx;
  // Kopf als Ellipse aus zwei Bögen, gleicher Umlaufsinn wie die übrigen Teilpfade
  d += `M${r1(x + rx)} ${cy}A${rx} ${ry} 0 1 1 ${r1(x - rx)} ${cy}A${rx} ${ry} 0 1 1 ${r1(x + rx)} ${cy}Z`;
  return `<path class="bm-body" d="${d}" style="fill:var(--fill-2)"/>`;
}

function muscleStyle(region, prim, sec) {
  if (prim.has(region)) return 'fill:var(--danger)';
  if (sec.has(region)) return 'fill:var(--danger);fill-opacity:.45';
  return 'fill:var(--fill-3)';
}

function muscles(shapes, dx, prim, sec) {
  let s = '';
  for (const [region, pts] of shapes) {
    const state = prim.has(region) ? ' bm-primary' : sec.has(region) ? ' bm-secondary' : '';
    const st = muscleStyle(region, prim, sec);
    s += `<path class="bm-m${state}" data-region="${region}" d="${smooth(pts, dx, false)}" style="${st}"/>`;
    s += `<path class="bm-m${state}" data-region="${region}" d="${smooth(pts, dx, true)}" style="${st}"/>`;
  }
  return s;
}

/**
 * Körperkarte als SVG-String.
 * bodyMap({ primary:['chest'], secondary:['triceps'], size:160 })
 * Auch möglich: bodyMap(exercise) bzw. bodyMap('bench-press') – Regionen werden dann aus der Übung gelesen.
 * Optionen: size (Breite in px, Höhe proportional), labels (false → ohne „Vorne/Hinten“), title (aria-label).
 */
export function bodyMap(input = {}, opts = {}) {
  const src = readRegions(input) || {};
  const o = { ...(typeof input === 'object' && input ? input : {}), ...opts };
  const primary = normList(src.primary);
  const secondary = normList(src.secondary).filter((r) => !primary.includes(r));
  const prim = new Set(primary);
  const sec = new Set(secondary);
  const size = Number(o.size) > 0 ? Number(o.size) : 160;
  const showLabels = o.labels !== false;
  const vbH = showLabels ? VB_H : 210;
  const w = Math.round(size);
  const h = Math.round((size * vbH) / VB_W);
  const text = regionsText({ primary, secondary });
  const aria = o.title || (text ? `Beanspruchte Muskeln: ${text}` : 'Körperkarte');

  let body = `<g class="bm-front">${silhouette(FIG_FRONT)}${muscles(FRONT, FIG_FRONT, prim, sec)}</g>`;
  body += `<g class="bm-back">${silhouette(FIG_BACK)}${muscles(BACK, FIG_BACK, prim, sec)}</g>`;
  if (showLabels) {
    const ls = 'style="fill:var(--text-3);font-size:14px;font-weight:500"';
    body += `<text class="bm-label" x="${FIG_FRONT}" y="227" text-anchor="middle" ${ls}>Vorne</text>`;
    body += `<text class="bm-label" x="${FIG_BACK}" y="227" text-anchor="middle" ${ls}>Hinten</text>`;
  }
  return `<svg class="bm-svg" viewBox="0 0 ${VB_W} ${vbH}" width="${w}" height="${h}" role="img" aria-label="${escAttr(aria)}" focusable="false">${body}</svg>`;
}

/**
 * Lesbarer Text der beanspruchten Muskeln: erst Haupt-, dann Hilfsmuskeln.
 * regionsText({ primary:['chest','triceps'], secondary:['front-delts'] }) → 'Brust, Trizeps, vordere Schulter'
 * Optionen: { secondary:false } → nur Hauptmuskeln; { max:n } → höchstens n Einträge.
 */
export function regionsText(regions, { secondary = true, max = 0 } = {}) {
  const src = Array.isArray(regions) ? { primary: regions, secondary: [] } : readRegions(regions);
  if (!src) return '';
  const primary = normList(src.primary);
  const list = secondary ? [...primary, ...normList(src.secondary).filter((r) => !primary.includes(r))] : primary;
  const labels = (max > 0 ? list.slice(0, max) : list).map((r) => REGION_LABELS[r]).filter(Boolean);
  if (!labels.length) return '';
  const s = labels.join(', ');
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Kleine Legende (HTML) für Haupt- und Hilfsmuskeln. */
export function bodyMapLegend() {
  return '<div class="bm-legend">' +
    '<span class="bm-legend-item"><i class="bm-dot bm-dot-primary"></i>Hauptmuskel</span>' +
    '<span class="bm-legend-item"><i class="bm-dot bm-dot-secondary"></i>Mitbeansprucht</span>' +
    '</div>';
}

export default bodyMap;
