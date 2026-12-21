// Ernährung (V2): Segmente „Heute | Statistik | Vorrat“.
// Heute: Kalorien-Ring & Makros, einklappbare Mahlzeiten, Gerichte mit Zutaten, „Meine Gerichte“,
// Ein-Tipp-Favoriten, Foto-Schätzung über die Claude-App (ohne KI in der App), Getränke- & Supplement-Karte.
// Statistik/Vorrat kommen aus den Modulen von Agent 6 (dynamisch geladen; fehlt eins, wird der Bereich ausgeblendet).
import { store } from '../core/store.js';
import {
  esc, on, openSheet, confirmDialog, toast, formSheet, actionSheet, fmt, debounce, haptic, buildHash
} from '../core/ui.js';
import { icon } from '../core/icons.js';
import { ring, bars, progress } from '../core/charts.js';
import {
  todayISO, addDays, addMonths, startOfWeek, startOfMonth, endOfMonth, rangeDays, fmtDate,
  weekdayShort, weekdayLong, isValidISO, nowTime, timeToMin, isoWeek, monthShort
} from '../core/date.js';
import { resolveGoals } from '../core/goals.js';
import { putImage, getImageURL, deleteImage, mediaSupported } from '../core/media.js';
import {
  searchFoods, findFood, calcNutrition, ideasFor, normalizeText, fitsDiet, sumNutrition, per100From
} from '../data/foods.js';
import { lookupBarcode, searchOnline } from '../services/foodapi.js';
import { scanBarcode, normalizeBarcode } from '../services/scanner.js';

// ---------- Konstanten ----------

const MEALS = [
  { id: 'breakfast', label: 'Frühstück', short: 'Frühstück', icon: 'coffee' },
  { id: 'lunch', label: 'Mittagessen', short: 'Mittag', icon: 'food' },
  { id: 'dinner', label: 'Abendessen', short: 'Abend', icon: 'moon' },
  { id: 'snack', label: 'Snacks', short: 'Snacks', icon: 'apple' }
];
const MEAL_IDS = MEALS.map((m) => m.id);

const TABS = [
  { id: 'today', label: 'Heute' },
  { id: 'stats', label: 'Statistik' },
  { id: 'pantry', label: 'Vorrat' }
];

const RANGES = [
  { id: 'week', label: 'Woche' },
  { id: 'month', label: 'Monat' },
  { id: '3m', label: '3 Monate' }
];

const SOURCE_LABELS = {
  db: 'Datenbank',
  off: 'Open Food Facts',
  custom: 'Eigenes Lebensmittel',
  quick: 'Schnell-Eintrag',
  dish: 'Gericht',
  estimate: 'Foto-Schätzung',
  alcohol: 'Getränk'
};

const RECIPE_SORTS = [
  { id: 'recent', label: 'Zuletzt' },
  { id: 'rating', label: 'Beste' },
  { id: 'count', label: 'Oft' },
  { id: 'name', label: 'A–Z' }
];

const FACTORS = [0.5, 1, 1.5, 2];

// Protein-Booster: typische proteinreiche Portionen aus der lokalen DB (werden nach Ernährungsweise gefiltert).
const BOOSTERS = [
  { id: 'skyr', g: 150, label: 'Skyr' },
  { id: 'magerquark', g: 250, label: 'Magerquark' },
  { id: 'whey-powder', g: 30, label: 'Whey-Shake' },
  { id: 'pea-protein-powder', g: 30, label: 'Erbsenprotein-Shake' },
  { id: 'protein-pudding', g: 200, label: 'Proteinpudding' },
  { id: 'greek-yogurt-light', g: 170, label: 'Griech. Joghurt 0,2 %' },
  { id: 'cottage-cheese', g: 200, label: 'Hüttenkäse' },
  { id: 'harzer', g: 100, label: 'Harzer Käse' },
  { id: 'egg', g: 110, label: '2 Eier' },
  { id: 'protein-bar', g: 60, label: 'Proteinriegel' },
  { id: 'protein-drink', g: 330, label: 'Protein-Drink' },
  { id: 'tofu-smoked', g: 100, label: 'Räuchertofu' },
  { id: 'tempeh', g: 100, label: 'Tempeh' },
  { id: 'seitan', g: 100, label: 'Seitan' },
  { id: 'soy-chunks-cooked', g: 150, label: 'Sojaschnetzel' },
  { id: 'edamame', g: 100, label: 'Edamame' },
  { id: 'tuna-can-water', g: 150, label: 'Thunfisch (Dose)' },
  { id: 'chicken-breast-cooked', g: 150, label: 'Hähnchenbrust' },
  { id: 'turkey-cold-cut', g: 100, label: 'Putenaufschnitt' },
  { id: 'beef-jerky', g: 25, label: 'Beef Jerky' }
];

const MAX_GRAMS = 5000;
const OPT_KEYS = ['sugar', 'fiber', 'salt'];
const OPEN_KEY = 'la.food.openMeals';
const STOPWORDS = new Set(['mit', 'und', 'ohne', 'der', 'die', 'das', 'den', 'dem', 'ein', 'eine', 'vom', 'von', 'auf', 'aus', 'in', 'im', 'a', 'la', 'al']);

// Agent-6-Module (Statistik, Getränke, Supplements, Vorrat): lazy & fehlertolerant.
const MOD_LOADERS = {
  stats: () => import('./food-stats.js'),
  drinks: () => import('./food-drinks.js'),
  supps: () => import('./food-supps.js'),
  pantry: () => import('./food-pantry.js')
};
const MOD_CHECK = {
  stats: (m) => typeof m.mount === 'function',
  drinks: (m) => typeof m.mountDrinksCard === 'function',
  supps: (m) => typeof m.mountSuppsCard === 'function',
  pantry: (m) => typeof m.mount === 'function'
};
const modState = {};      // key → Modul | false (fehlt) | undefined (noch nicht geladen)
const modPromises = {};

function loadMod(key) {
  if (!modPromises[key]) {
    modPromises[key] = MOD_LOADERS[key]()
      .then((m) => {
        const ok = m && MOD_CHECK[key](m);
        modState[key] = ok ? m : false;
        return ok ? m : null;
      })
      .catch(() => {
        modState[key] = false;
        return null;
      });
  }
  return modPromises[key];
}

// ---------- kleine Helfer ----------

function num(v) {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
}

function optNum(v) {
  if (v === null || v === undefined || v === '') return null;
  const x = Number(v);
  return Number.isFinite(x) ? x : null;
}

function r1(v) {
  return Math.round(num(v) * 10) / 10;
}

function r2(v) {
  return Math.round(num(v) * 100) / 100;
}

/** per100 bereinigen: kcal/protein/carbs/fat immer Zahl, sugar/fiber/salt/alcohol nur wenn vorhanden. */
function per100Of(p) {
  const out = {
    kcal: num(p && p.kcal),
    protein: num(p && p.protein),
    carbs: num(p && p.carbs),
    fat: num(p && p.fat)
  };
  if (p && typeof p === 'object') {
    OPT_KEYS.forEach((k) => {
      const v = optNum(p[k]);
      if (v !== null && v >= 0) out[k] = v;
    });
    const a = optNum(p.alcohol);
    if (a !== null && a >= 0) out.alcohol = a;
  }
  return out;
}

/** Nur die bekannten optionalen Nährwerte (sugar/fiber/salt) – fehlende werden weggelassen. */
function optFields(n) {
  const o = {};
  OPT_KEYS.forEach((k) => {
    const v = optNum(n && n[k]);
    if (v !== null) o[k] = k === 'salt' ? r2(v) : r1(v);
  });
  return o;
}

function sumEntries(list) {
  return list.reduce((s, e) => {
    s.kcal += num(e.kcal);
    s.protein += num(e.protein);
    s.carbs += num(e.carbs);
    s.fat += num(e.fat);
    return s;
  }, { kcal: 0, protein: 0, carbs: 0, fat: 0 });
}

function goals() {
  const s = store.settings();
  let r = {};
  try { r = resolveGoals(s) || {}; } catch (e) { r = {}; }
  const pos = (v, d) => (num(v) > 0 ? num(v) : d);
  return {
    kcal: pos(r.kcal ?? s.kcalGoal, 2800),
    protein: pos(r.protein ?? s.proteinGoal, 150),
    carbs: pos(r.carbs ?? s.carbsGoal, 330),
    fat: pos(r.fat ?? s.fatGoal, 85),
    fiber: pos(r.fiber, 30),
    sugarMax: pos(r.sugarMax, 70),
    saltMax: pos(r.saltMax, 6),
    weekStart: Number(s.weekStart) === 0 ? 0 : 1
  };
}

/** Ernährungsweise aus den Einstellungen; 'omnivore'/unbekannt → kein Filter (null). */
function dietSetting() {
  const d = store.settings().diet;
  return d === 'vegetarian' || d === 'vegan' || d === 'pescetarian' ? d : null;
}

/** Online-Produkt (Open Food Facts) passt zur Ernährungsweise? '' = unbekannt → zeigen. */
function offFitsDiet(item, diet) {
  const d = item && item.diet;
  if (!diet || !d) return true;
  if (diet === 'vegan') return d === 'vegan';
  if (diet === 'vegetarian') return d !== 'meat';
  return true;
}

function mealOf(e) {
  return MEAL_IDS.includes(e.meal) ? e.meal : 'snack';
}

function mealInfo(id) {
  return MEALS.find((m) => m.id === id) || MEALS[3];
}

function mealForNow() {
  const m = timeToMin(nowTime());
  if (m < 630) return 'breakfast';   // bis 10:30
  if (m < 900) return 'lunch';       // bis 15:00
  if (m < 1050) return 'snack';      // bis 17:30
  if (m < 1290) return 'dinner';     // bis 21:30
  return 'snack';
}

function sortEntries(list) {
  return list.slice().sort((a, b) => {
    const ta = a.time || '';
    const tb = b.time || '';
    if (ta !== tb) return ta < tb ? -1 : 1;
    return num(a.createdAt) - num(b.createdAt);
  });
}

function protTxt(n) {
  return `${fmt.g(n)} P`;
}

function saltTxt(v) {
  return `${fmt.num(v, 1)} g`;
}

function dayLabel(iso) {
  const rel = fmtDate(iso, 'relative');
  if (rel === 'Heute' || rel === 'Gestern' || rel === 'Morgen') return `${rel}, ${fmtDate(iso, 'medium')}`;
  const yr = iso.slice(0, 4) !== todayISO().slice(0, 4) ? ` ${iso.slice(0, 4)}` : '';
  return `${weekdayShort(iso)}, ${fmtDate(iso, 'medium')}${yr}`;
}

function finePointer() {
  try {
    return window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  } catch (e) {
    return false;
  }
}

/** Menge fürs Eingabefeld: ohne Tausenderpunkt (sonst liest fmt.parse '1.500' als 1,5). */
function gramsInput(g) {
  return String(r1(g)).replace('.', ',');
}

function factorLabel(f) {
  return `${String(f).replace('.', ',')}×`;
}

function plural(n, one, many) {
  return `${fmt.int(n)} ${n === 1 ? one : many}`;
}

function starsText(n) {
  const v = Math.max(0, Math.min(5, Math.round(num(n))));
  return v ? '★'.repeat(v) : '';
}

function starsHTML(n, cls = '') {
  const v = Math.max(0, Math.min(5, Math.round(num(n))));
  if (!v) return '';
  return `<span class="fd-stars ${cls}" aria-label="${v} von 5 Sternen">${'★'.repeat(v)}<span class="fd-stars-off">${'★'.repeat(5 - v)}</span></span>`;
}

function mealSegHTML(selected, cls = '') {
  return `<div class="segmented sm ${cls}" role="radiogroup" aria-label="Mahlzeit">${MEALS.map((m) => `
    <button type="button" role="radio" aria-checked="${m.id === selected}" class="${m.id === selected ? 'active' : ''}" data-act="meal" data-meal="${m.id}">${esc(m.short)}</button>`).join('')}
  </div>`;
}

function setSegActive(container, attr, value) {
  if (!container) return;
  container.querySelectorAll(`[data-${attr}]`).forEach((b) => {
    const on_ = b.dataset[attr] === value;
    b.classList.toggle('active', on_);
    if (b.hasAttribute('aria-checked')) b.setAttribute('aria-checked', String(on_));
    if (b.hasAttribute('aria-selected')) b.setAttribute('aria-selected', String(on_));
  });
}

function undoToast(message, entries) {
  const list = entries.filter(Boolean);
  if (!list.length) return;
  toast(message, {
    actionText: 'Rückgängig',
    onAction: () => list.forEach((e) => store.remove('foodLog', e.id))
  });
}

function isDish(e) {
  return Boolean(e) && Array.isArray(e.items) && e.items.length > 0;
}

/** Fotos asynchron in Platzhalter [data-photo] laden. */
function hydratePhotos(container) {
  if (!container || !mediaSupported()) return;
  container.querySelectorAll('[data-photo]').forEach((ph) => {
    const id = ph.dataset.photo;
    if (!id || ph.dataset.loaded) return;
    ph.dataset.loaded = '1';
    getImageURL(id).then((url) => {
      if (!url || !ph.isConnected) return;
      const img = document.createElement('img');
      img.alt = '';
      img.decoding = 'async';
      img.src = url;
      ph.replaceChildren(img);
      ph.classList.add('has-img');
    }).catch(() => { /* Foto fehlt – Icon bleibt */ });
  });
}

// ---------- Session-Zustand: aufgeklappte Mahlzeiten pro Tag ----------

function loadOpenState() {
  try {
    const raw = sessionStorage.getItem(OPEN_KEY);
    const o = raw ? JSON.parse(raw) : {};
    return o && typeof o === 'object' && !Array.isArray(o) ? o : {};
  } catch (e) {
    return {};
  }
}

function saveOpenState(map) {
  try {
    const keys = Object.keys(map).sort().slice(-20);
    const o = {};
    keys.forEach((k) => { o[k] = map[k]; });
    sessionStorage.setItem(OPEN_KEY, JSON.stringify(o));
  } catch (e) { /* privater Modus o. Ä. – nur nicht merken */ }
}

// ---------- Foto-Schätzung: Prompt & Antwort-Parser ----------

/** Fertige deutsche Frage für die Claude-App. */
export function buildEstimatePrompt(description = '', diet = null) {
  const desc = String(description || '').trim();
  const dietLine = diet === 'vegan'
    ? 'Hinweis: Ich esse vegan – Fleisch-, Fisch- oder Milchersatz ist also pflanzlich.\n'
    : diet === 'vegetarian'
      ? 'Hinweis: Ich esse vegetarisch (kein Fleisch, kein Fisch) – „Hack“, „Wurst“ o. Ä. ist also ein Veggie-Ersatz.\n'
      : '';
  return `Schätze bitte die Nährwerte für das Essen auf dem Foto, das ich dir mitschicke.
Meine Beschreibung: ${desc || '(keine)'}
${dietLine}Zerlege das Gericht in seine Zutaten. Schätze für jede Zutat die Menge in Gramm und die Nährwerte für genau diese Menge.
Antworte NUR mit JSON, ohne weiteren Text und ohne Erklärungen, genau in diesem Format:
{"name": "Name des Gerichts", "items": [{"name": "Zutat", "grams": 0, "kcal": 0, "protein": 0, "carbs": 0, "fat": 0, "sugar": 0, "fiber": 0, "salt": 0}]}
Alle Zahlen als reine Zahlen mit Punkt als Dezimaltrenner (keine Einheiten). kcal in Kilokalorien, alle anderen Werte in Gramm.`;
}

function looseNum(v) {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const m = String(v).replace(/\s/g, '').match(/-?\d+(?:[.,]\d+)?/);
  if (!m) return null;
  const n = Number(m[0].replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

function pick(obj, keys) {
  if (!obj || typeof obj !== 'object') return undefined;
  for (const k of keys) {
    if (obj[k] !== undefined && obj[k] !== null && obj[k] !== '') return obj[k];
  }
  const lower = {};
  Object.keys(obj).forEach((k) => { lower[normalizeText(k).replace(/\s/g, '')] = obj[k]; });
  for (const k of keys) {
    const v = lower[normalizeText(k).replace(/\s/g, '')];
    if (v !== undefined && v !== null && v !== '') return v;
  }
  return undefined;
}

/** Alle ausgeglichenen {…}/[…]-Blöcke eines Textes (String-sicher), größte zuerst. */
function jsonBlocks(text) {
  const out = [];
  const s = String(text);
  for (let i = 0; i < s.length; i++) {
    const open = s[i];
    if (open !== '{' && open !== '[') continue;
    const close = open === '{' ? '}' : ']';
    let depth = 0;
    let inStr = false;
    let escNext = false;
    for (let j = i; j < s.length; j++) {
      const ch = s[j];
      if (inStr) {
        if (escNext) escNext = false;
        else if (ch === '\\') escNext = true;
        else if (ch === '"') inStr = false;
        continue;
      }
      if (ch === '"') inStr = true;
      else if (ch === open) depth++;
      else if (ch === close) {
        depth--;
        if (depth === 0) {
          out.push(s.slice(i, j + 1));
          break;
        }
      }
    }
    if (out.length >= 12) break;
  }
  return out.sort((a, b) => b.length - a.length);
}

function tryJSON(str) {
  try {
    return JSON.parse(str);
  } catch (e) { /* weiter mit Reparatur */ }
  let s = str
    .replace(/\/\/[^\n"]*$/gm, '')                       // Zeilenkommentare
    .replace(/,\s*([}\]])/g, '$1')                       // Kommas vor Klammern
    .replace(/(:\s*-?\d+),(\d+)(?=\s*[,}\]\n])/g, '$1.$2') // deutsche Dezimalkommas
    .replace(/([{,]\s*)([A-Za-zÄÖÜäöüß_][\wÄÖÜäöüß]*)\s*:/g, '$1"$2":'); // Schlüssel ohne Anführungszeichen
  try {
    return JSON.parse(s);
  } catch (e) { /* noch ein Versuch */ }
  s = s.replace(/'([^'\n]*)'/g, '"$1"');
  try {
    return JSON.parse(s);
  } catch (e) {
    return undefined;
  }
}

function normalizeEstimate(obj) {
  if (!obj || typeof obj !== 'object') return null;
  let name = '';
  let rawItems;
  if (Array.isArray(obj)) {
    rawItems = obj;
  } else {
    name = String(pick(obj, ['name', 'gericht', 'title', 'titel', 'dish']) || '').trim();
    rawItems = pick(obj, ['items', 'zutaten', 'ingredients', 'bestandteile', 'komponenten']);
    if (!Array.isArray(rawItems)) {
      rawItems = looseNum(pick(obj, ['kcal', 'calories', 'kalorien', 'energie', 'energy'])) !== null ? [obj] : [];
    }
  }
  const clamp = (v, max) => (v === null ? null : Math.max(0, Math.min(max, v)));
  const items = rawItems.map((it) => {
    if (!it || typeof it !== 'object') return null;
    const itemName = String(pick(it, ['name', 'zutat', 'ingredient', 'lebensmittel', 'bezeichnung']) || '').trim();
    const grams = clamp(looseNum(pick(it, ['grams', 'gramm', 'g', 'menge', 'amount', 'weight', 'gewicht', 'grams_g'])), MAX_GRAMS);
    const kcal = clamp(looseNum(pick(it, ['kcal', 'calories', 'kalorien', 'energie', 'energy'])), 10000);
    const val = (keys) => clamp(looseNum(pick(it, keys)), 1000);
    const out = {
      name: itemName.slice(0, 80),
      grams: grams === null ? 0 : r1(grams),
      kcal: kcal === null ? null : Math.round(kcal),
      protein: val(['protein', 'eiweiss', 'eiweiß', 'proteine']),
      carbs: val(['carbs', 'kohlenhydrate', 'kh', 'carbohydrates']),
      fat: val(['fat', 'fett', 'fette']),
      sugar: val(['sugar', 'zucker', 'sugars']),
      fiber: val(['fiber', 'ballaststoffe', 'fibre', 'ballaststoff']),
      salt: val(['salt', 'salz'])
    };
    if (!out.name && rawItems.length === 1) out.name = name || 'Gericht';
    if (!out.name) return null;
    if (out.kcal === null && !out.grams && out.protein === null) return null;
    return out;
  }).filter(Boolean);
  if (!items.length) return null;
  return { name: name.slice(0, 80), items };
}

/** Robust: JSON aus Claude-Antwort lesen (auch im Markdown-Codeblock / mit Text drumherum). → { name, items } | null */
export function parseEstimate(text) {
  const raw = String(text || '')
    .replace(/[\u201C\u201D\u201E\u201F\u2033\u00AB\u00BB]/g, '"')
    .replace(/[\u2018\u2019\u201A\u201B\u2032]/g, "'")
    .replace(/\u00A0/g, ' ');
  if (!raw.trim()) return null;
  const candidates = [];
  const fence = /```[a-zA-Z]*\s*([\s\S]*?)```/g;
  let m;
  while ((m = fence.exec(raw)) !== null) candidates.push(m[1]);
  candidates.push(raw);
  for (const c of candidates) {
    const direct = tryJSON(c.trim());
    const fromDirect = direct !== undefined ? normalizeEstimate(direct) : null;
    if (fromDirect) return fromDirect;
    for (const block of jsonBlocks(c)) {
      const parsed = tryJSON(block);
      const res = parsed !== undefined ? normalizeEstimate(parsed) : null;
      if (res) return res;
    }
  }
  return null;
}

// ---------- Gerichte: Zutaten-Modell ----------
// Gespeicherte Zutat (foodLog.items / recipes.items):
// { name, grams, per100:{kcal,protein,carbs,fat,(sugar,fiber,salt)} | null, kcal, protein, carbs, fat, (sugar, fiber, salt), source, ref }

/** Gespeicherte (evtl. alte/unvollständige) Zutat → saubere Zutat. Ohne per100 aber mit Menge wird per100 abgeleitet. */
function normItem(it) {
  const src = it && typeof it === 'object' ? it : {};
  const grams = Math.max(0, r1(src.grams));
  const base = {
    kcal: Math.round(num(src.kcal)),
    protein: r1(src.protein),
    carbs: r1(src.carbs),
    fat: r1(src.fat),
    ...optFields(src)
  };
  let per100 = src.per100 && typeof src.per100 === 'object' ? per100Of(src.per100) : null;
  if (!per100 && grams > 0) per100 = per100From(base, grams);
  return {
    name: String(src.name || 'Zutat'),
    grams,
    per100,
    ...base,
    source: src.source || 'custom',
    ref: src.ref ?? null
  };
}

/** Zutat aus einem Kandidaten und einer Menge. */
function itemFromCand(c, grams) {
  const g = r1(grams);
  const per = per100Of(c.per100);
  const n = calcNutrition(per, g);
  return {
    name: c.name,
    grams: g,
    per100: per,
    kcal: n.kcal,
    protein: n.protein,
    carbs: n.carbs,
    fat: n.fat,
    ...optFields(n),
    source: c.source || 'custom',
    ref: c.ref ?? null
  };
}

/** Zutat aus der Foto-Schätzung. */
function itemFromEstimate(e) {
  const values = {
    kcal: Math.round(num(e.kcal)),
    protein: r1(e.protein),
    carbs: r1(e.carbs),
    fat: r1(e.fat),
    ...optFields(e)
  };
  const grams = r1(e.grams);
  return {
    name: e.name,
    grams,
    per100: grams > 0 ? per100From(values, grams) : null,
    ...values,
    source: 'estimate',
    ref: null
  };
}

/** Zutat für die Speicherung (ohne Editor-Felder). */
function cleanItem(it) {
  const out = {
    name: it.name,
    grams: r1(it.grams),
    per100: it.per100 ? per100Of(it.per100) : null,
    kcal: Math.round(num(it.kcal)),
    protein: r1(it.protein),
    carbs: r1(it.carbs),
    fat: r1(it.fat),
    ...optFields(it),
    source: it.source || 'custom',
    ref: it.ref ?? null
  };
  return out;
}

function itemsTotals(items) {
  const tot = sumNutrition(items);
  const grams = r1(items.reduce((s, it) => s + num(it.grams), 0));
  return { ...tot, grams };
}

/** foodLog-Felder eines Gerichts (Summen stehen auf dem Eintrag selbst). */
function dishFields(items) {
  const clean = items.map(cleanItem);
  const tot = itemsTotals(clean);
  return {
    items: clean,
    grams: tot.grams,
    kcal: tot.kcal,
    protein: tot.protein,
    carbs: tot.carbs,
    fat: tot.fat,
    sugar: tot.sugar,
    fiber: tot.fiber,
    salt: tot.salt,
    per100: tot.grams > 0 ? per100From(tot, tot.grams) : null
  };
}

function dishEntry({ name, items, meal, date, recipeId = null }) {
  const f = dishFields(items);
  const entry = {
    date,
    meal,
    name: name || 'Gericht',
    brand: '',
    grams: f.grams,
    kcal: f.kcal,
    protein: f.protein,
    carbs: f.carbs,
    fat: f.fat,
    ...optFields(f),
    per100: f.per100,
    source: 'dish',
    ref: null,
    items: f.items,
    time: nowTime()
  };
  if (recipeId) entry.recipeId = recipeId;
  return entry;
}

function recipeItems(r) {
  return (Array.isArray(r && r.items) ? r.items : []).map(normItem);
}

function recipeTotals(r) {
  return itemsTotals(recipeItems(r));
}

function quickRecipes() {
  return store.where('recipes', (r) => r.quick && Array.isArray(r.items) && r.items.length)
    .sort((a, b) => num(b.timesCooked) - num(a.timesCooked) || String(a.name || '').localeCompare(String(b.name || ''), 'de'));
}

function sortRecipes(list, sort) {
  const byName = (a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'de', { sensitivity: 'base' });
  const arr = list.slice();
  if (sort === 'rating') arr.sort((a, b) => num(b.rating) - num(a.rating) || num(b.timesCooked) - num(a.timesCooked) || byName(a, b));
  else if (sort === 'count') arr.sort((a, b) => num(b.timesCooked) - num(a.timesCooked) || byName(a, b));
  else if (sort === 'name') arr.sort(byName);
  else arr.sort((a, b) => String(b.lastCooked || '').localeCompare(String(a.lastCooked || '')) || num(b.updatedAt) - num(a.updatedAt));
  return arr;
}

function editDistance(a, b) {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > 1) return 2;
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j];
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = tmp;
    }
  }
  return prev[b.length];
}

/** Ähnlichkeit Suchtext ↔ Gerichtname ('nudeln bolo' → 'Nudeln Bolognese mit Linsen'). 0 = kein Treffer. */
export function recipeMatchScore(query, name) {
  const qt = normalizeText(query).split(' ').filter((t) => t.length >= 2 && !STOPWORDS.has(t));
  if (!qt.length) return 0;
  const nt = normalizeText(name).split(' ').filter(Boolean);
  if (!nt.length) return 0;
  let score = 0;
  let missing = 0;
  qt.forEach((t) => {
    let best = 0;
    nt.forEach((w) => {
      let s = 0;
      if (w === t) s = 4;
      else if (w.startsWith(t)) s = 3;
      else if (t.length >= 3 && w.includes(t)) s = 2;
      else if (t.length >= 4 && editDistance(t, w.slice(0, t.length)) <= 1) s = 1;
      if (s > best) best = s;
    });
    if (!best) missing++;
    score += best;
  });
  if (missing > (qt.length >= 3 ? 1 : 0)) {
    // Zusammengeschrieben/getrennt: „proteinshake“ ↔ „Protein-Shake“, „chilisin“ ↔ „Chili sin Carne“
    const qc = qt.join('');
    return qc.length >= 4 && nt.join('').includes(qc) ? 2 : 0;
  }
  return score;
}

// ---------- Lebensmittel-Kandidaten ----------
// { key, kind:'db'|'custom'|'off'|'log'|'quick'|'dish', source, ref, name, brand, barcode, per100, portions, customId, favKind, favRef, defaultG }

function candFromDb(food) {
  return {
    key: `db:${food.id}`,
    kind: 'db',
    source: 'db',
    ref: food.id,
    name: food.name,
    brand: '',
    barcode: '',
    per100: per100Of(food.per100),
    portions: (food.portions || []).filter((p) => num(p.g) > 0).map((p) => ({ label: p.label, g: num(p.g) })),
    favKind: 'db',
    favRef: food.id
  };
}

function candFromCustom(cf) {
  const isOff = cf.origin === 'off' && cf.barcode;
  return {
    key: `custom:${cf.id}`,
    kind: 'custom',
    source: isOff ? 'off' : 'custom',
    ref: isOff ? cf.barcode : cf.id,
    customId: cf.id,
    name: cf.name || 'Ohne Namen',
    brand: cf.brand || '',
    barcode: cf.barcode || '',
    per100: per100Of(cf.per100),
    portions: num(cf.servingG) > 0 ? [{ label: '1 Portion', g: num(cf.servingG) }] : [],
    favKind: 'custom',
    favRef: cf.id
  };
}

function candFromOff(item) {
  const id = item.barcode || normalizeText(`${item.name} ${item.brand}`);
  return {
    key: `off:${id}`,
    kind: 'off',
    source: 'off',
    ref: item.barcode || null,
    name: item.name || 'Unbenanntes Produkt',
    brand: item.brand || '',
    barcode: item.barcode || '',
    per100: per100Of(item.per100),
    portions: num(item.servingG) > 0 ? [{ label: '1 Portion', g: num(item.servingG) }] : [],
    favKind: null,
    favRef: null,
    offItem: item
  };
}

function findCustomByBarcode(code) {
  if (!code) return null;
  return store.where('customFoods', (f) => f.barcode && normalizeBarcode(String(f.barcode)) === code)[0] || null;
}

function findCustomForRef(ref) {
  if (!ref) return null;
  return store.get('customFoods', ref) || store.where('customFoods', (f) => f.barcode && f.barcode === ref)[0] || null;
}

/** Kandidat aus einer gespeicherten Zutat bzw. einem Eintrag mit per100. */
function candFromItemLike(e) {
  if (e.source === 'db') {
    const f = findFood(e.ref);
    if (f) return candFromDb(f);
  }
  if (e.source === 'custom' || e.source === 'off') {
    const cf = findCustomForRef(e.ref);
    if (cf) return candFromCustom(cf);
  }
  return {
    key: `log:${normalizeText(e.name)}|${normalizeText(e.brand)}`,
    kind: 'log',
    source: e.source === 'db' || e.source === 'off' ? e.source : 'custom',
    ref: e.ref ?? null,
    name: e.name || 'Ohne Namen',
    brand: e.brand || '',
    barcode: '',
    per100: per100Of(e.per100),
    portions: [],
    favKind: null,
    favRef: null
  };
}

function candFromLog(e) {
  if (isDish(e)) {
    const recipe = e.recipeId ? store.get('recipes', e.recipeId) : null;
    return {
      key: recipe ? `recipe:${recipe.id}` : `dish:${normalizeText(e.name)}`,
      kind: 'dish',
      source: 'dish',
      ref: null,
      name: recipe ? recipe.name || e.name : e.name || 'Gericht',
      brand: '',
      barcode: '',
      per100: null,
      portions: [],
      entry: e,
      recipe,
      favKind: null,
      favRef: null
    };
  }
  if (e.source === 'quick' || !e.per100) {
    return {
      key: `quick:${normalizeText(e.name)}|${num(e.kcal)}|${num(e.protein)}`,
      kind: 'quick',
      source: 'quick',
      ref: null,
      name: e.name || 'Schnell-Eintrag',
      brand: '',
      barcode: '',
      per100: null,
      portions: [],
      quick: { kcal: Math.round(num(e.kcal)), protein: r1(e.protein), carbs: r1(e.carbs), fat: r1(e.fat) },
      favKind: null,
      favRef: null
    };
  }
  return candFromItemLike(e);
}

function candLogKeys(c) {
  return [
    `${c.source}:${c.ref}`,
    c.customId ? `custom:${c.customId}` : null,
    c.barcode ? `off:${c.barcode}` : null
  ].filter(Boolean);
}

/** Map „source:ref“ → zuletzt gegessene Menge (g), inkl. Zutaten von Gerichten. */
function buildLastGrams() {
  const map = new Map();
  store.all('foodLog').forEach((e) => {
    if (isDish(e)) {
      e.items.forEach((it) => {
        if (it && it.ref && num(it.grams) > 0) map.set(`${it.source}:${it.ref}`, num(it.grams));
      });
      return;
    }
    if (e.source === 'quick' || e.source === 'alcohol' || !num(e.grams)) return;
    map.set(`${e.source}:${e.ref}`, num(e.grams));
  });
  return map;
}

function defaultGrams(c, lastGrams) {
  if (num(c.defaultG) > 0) return num(c.defaultG);
  if (lastGrams) {
    for (const k of candLogKeys(c)) {
      if (lastGrams.has(k)) return lastGrams.get(k);
    }
  }
  if (c.portions && c.portions.length) return c.portions[0].g;
  return 100;
}

function cacheOffItem(item) {
  const code = item.barcode ? normalizeBarcode(String(item.barcode)) : '';
  const existing = findCustomByBarcode(code);
  if (existing) return existing;
  return store.add('customFoods', {
    name: item.name || 'Unbenanntes Produkt',
    brand: item.brand || '',
    barcode: code,
    per100: per100Of(item.per100),
    servingG: num(item.servingG) > 0 ? num(item.servingG) : null,
    fav: false,
    origin: 'off'
  });
}

/** Wandelt Online-/verwaiste Kandidaten in ein gespeichertes customFood um. */
function ensureCustom(c) {
  if (c.kind === 'off') {
    const cf = cacheOffItem(c.offItem || c);
    return { ...candFromCustom(cf), defaultG: c.defaultG };
  }
  if (c.kind === 'log') {
    const cf = store.add('customFoods', {
      name: c.name, brand: c.brand || '', barcode: '', per100: per100Of(c.per100), servingG: null, fav: false, origin: 'manual'
    });
    return { ...candFromCustom(cf), defaultG: c.defaultG };
  }
  return c;
}

function isFav(c) {
  if (!c.favKind) return false;
  return store.where('favorites', (f) => f.kind === c.favKind && f.ref === c.favRef).length > 0;
}

function setFav(c, wanted) {
  const existing = store.where('favorites', (f) => f.kind === c.favKind && f.ref === c.favRef);
  if (wanted && !existing.length) store.add('favorites', { ref: c.favRef, kind: c.favKind });
  if (!wanted) existing.forEach((f) => store.remove('favorites', f.id));
  if (c.favKind === 'custom' && store.get('customFoods', c.favRef)) {
    store.update('customFoods', c.favRef, { fav: Boolean(wanted) });
  }
}

function favCands() {
  const out = [];
  store.all('favorites').slice().reverse().forEach((f) => {
    if (f.kind === 'db') {
      const food = findFood(f.ref);
      if (food) out.push(candFromDb(food));
    } else if (f.kind === 'custom') {
      const cf = store.get('customFoods', f.ref);
      if (cf) out.push(candFromCustom(cf));
    }
  });
  const seen = new Set();
  return out.filter((c) => (seen.has(c.key) ? false : seen.add(c.key)));
}

/** Zuletzt gegessen. ingredients:true → nur Lebensmittel mit Nährwerten (auch Zutaten aus Gerichten). */
function recentCands(limit = 30, { ingredients = false } = {}) {
  const logs = store.all('foodLog').sort((a, b) => num(b.createdAt) - num(a.createdAt));
  const seen = new Set();
  const out = [];
  const push = (c, grams) => {
    if (seen.has(c.key)) return;
    seen.add(c.key);
    if (c.kind !== 'quick' && c.kind !== 'dish' && num(grams) > 0) c.defaultG = num(grams);
    out.push(c);
  };
  for (const e of logs) {
    if (out.length >= limit) break;
    if (e.source === 'alcohol') continue;
    if (ingredients) {
      if (isDish(e)) {
        e.items.forEach((it) => {
          if (it && it.per100 && it.source !== 'estimate') push(candFromItemLike({ ...it, brand: '' }), it.grams);
        });
        continue;
      }
      if (e.source === 'quick' || !e.per100) continue;
      push(candFromItemLike(e), e.grams);
      continue;
    }
    push(candFromLog(e), e.grams);
  }
  return out.slice(0, limit);
}

function ownCands() {
  return store.all('customFoods')
    .sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'de'))
    .map(candFromCustom);
}

function makeEntry(c, grams, meal, date) {
  if (c.kind === 'quick') {
    return {
      date, meal, name: c.name, brand: '', grams: 0,
      kcal: c.quick.kcal, protein: c.quick.protein, carbs: c.quick.carbs, fat: c.quick.fat,
      per100: null, source: 'quick', ref: null, time: nowTime()
    };
  }
  const g = r1(grams);
  const per = per100Of(c.per100);
  const n = calcNutrition(per, g);
  return {
    date,
    meal,
    name: c.name,
    brand: c.brand || '',
    grams: g,
    kcal: n.kcal,
    protein: n.protein,
    carbs: n.carbs,
    fat: n.fat,
    ...optFields(n),
    per100: per,
    source: c.source,
    ref: c.ref ?? null,
    time: nowTime()
  };
}

function copyEntry(e, date) {
  const { id, createdAt, updatedAt, ...rest } = e;
  return { ...rest, date, time: rest.time || nowTime() };
}

function portionsFor(c) {
  const out = [];
  const seen = new Set();
  (c.portions || []).forEach((p) => {
    const k = `${p.label}|${p.g}`;
    if (seen.has(k)) return;
    seen.add(k);
    out.push(p);
  });
  if (!out.some((p) => p.g === 100)) out.push({ label: '100 g', g: 100 });
  return out;
}

function boosterList(kcalLeft, diet) {
  return BOOSTERS
    .map((b) => {
      const food = findFood(b.id);
      if (!food || (diet && !fitsDiet(food.diet, diet))) return null;
      const n = calcNutrition(food.per100, b.g);
      const fits = kcalLeft === null || n.kcal <= Math.max(0, kcalLeft);
      const density = n.kcal > 0 ? (n.protein * 4) / n.kcal : 0;
      return { ...b, food, n, score: fits ? 1000 + n.protein : density * 100 };
    })
    .filter(Boolean)
    .sort((a, b) => b.score - a.score)
    .slice(0, 8);
}

function ideaRowHTML(idea) {
  const m = mealInfo(idea.meal);
  const over = idea.fits === false ? ' · <span class="fd-over">über Budget</span>' : '';
  return `<button type="button" class="list-item tappable fd-idea" data-act="idea" data-idea="${esc(idea.id)}">
    <span class="li-icon">${icon(m.icon, { size: 18 })}</span>
    <span class="li-main">
      <span class="li-title wrap">${esc(idea.name)}</span>
      <span class="li-sub">${esc(m.label)} · ${esc(plural(idea.items.length, 'Zutat', 'Zutaten'))}${over}</span>
    </span>
    <span class="li-end fd-two-line">
      <span class="num fd-strong">${esc(fmt.kcal(idea.totals.kcal))}</span>
      <span class="num fd-p">${esc(protTxt(idea.totals.protein))}</span>
    </span>
  </button>`;
}

function extrasLine(n) {
  const parts = [];
  if (optNum(n.sugar) !== null) parts.push(`Zucker ${fmt.g(n.sugar)}`);
  if (optNum(n.fiber) !== null) parts.push(`Ballaststoffe ${fmt.g(n.fiber)}`);
  if (optNum(n.salt) !== null) parts.push(`Salz ${saltTxt(n.salt)}`);
  return parts.join(' · ');
}

function recipeThumbHTML(r, size = 'md') {
  const photo = r && r.photoId && mediaSupported() ? ` data-photo="${esc(r.photoId)}"` : '';
  return `<span class="fd-thumb ${size}"${photo} aria-hidden="true">${icon('chef-hat', { size: size === 'lg' ? 28 : 20 })}</span>`;
}

function recipeMetaText(r) {
  const parts = [];
  const n = num(r.timesCooked);
  if (n > 0) parts.push(`${fmt.int(n)}× gekocht`);
  if (isValidISO(r.lastCooked)) parts.push(`zuletzt ${fmtDate(r.lastCooked, 'short')}`);
  return parts.join(' · ');
}

// ---------- View ----------

export default {
  id: 'food',
  title: 'Essen',
  mount(root, params) {
    return mountFood(root, params);
  }
};

function mountFood(root, params) {
  const tabParam = params.get('tab');
  const st = {
    tab: TABS.some((t) => t.id === tabParam) ? tabParam : (params.get('view') === 'history' ? 'stats' : 'today'),
    date: isValidISO(params.get('date')) ? params.get('date') : todayISO(),
    range: RANGES.some((r) => r.id === params.get('range')) ? params.get('range') : 'week',
    at: isValidISO(params.get('at')) ? params.get('at') : todayISO(),
    legacyStats: false
  };
  let disposed = false;
  let addSheet = null;
  let topList = [];
  let recipeSort = 'recent';
  const offs = [];
  let cardCleanups = [];
  let subCleanup = null;
  const openState = loadOpenState();
  const openDishes = new Set();

  // ---------- URL ----------

  function syncUrl() {
    const t = todayISO();
    let p;
    if (st.tab === 'stats') {
      p = st.legacyStats
        ? { tab: 'stats', range: st.range !== 'week' ? st.range : '', at: st.at !== t ? st.at : '' }
        : { tab: 'stats', date: st.date !== t ? st.date : '' };
    } else if (st.tab === 'pantry') {
      p = { tab: 'pantry' };
    } else {
      p = { date: st.date !== t ? st.date : '' };
    }
    const hash = buildHash('food', p);
    if (location.hash === hash) return;
    history.replaceState(history.state, '', hash);
  }

  // ---------- Grundgerüst & Segmente ----------

  function visibleTabs() {
    return TABS.filter((t) => t.id !== 'pantry' || modState.pantry !== false);
  }

  function segHTML() {
    return `<div class="segmented fd-seg" role="tablist" aria-label="Bereich">
      ${visibleTabs().map((t) => `<button type="button" role="tab" aria-selected="${t.id === st.tab}" class="${t.id === st.tab ? 'active' : ''}" data-act="tab" data-tab="${t.id}">${esc(t.label)}</button>`).join('')}
    </div>`;
  }

  function headerHTML() {
    const actions = st.tab === 'today'
      ? `<button type="button" class="icon-btn" data-act="day-menu" aria-label="Weitere Aktionen">${icon('more')}</button>`
      : '';
    return `
      <header class="view-header fd-header">
        <h1 class="vh-title">Essen</h1>
        <div class="vh-actions">${actions}</div>
        ${segHTML()}
      </header>`;
  }

  function unmountSubs() {
    cardCleanups.forEach((c) => { try { if (typeof c === 'function') c(); } catch (e) { /* ignorieren */ } });
    cardCleanups = [];
    if (typeof subCleanup === 'function') {
      try { subCleanup(); } catch (e) { /* ignorieren */ }
    }
    subCleanup = null;
  }

  function render() {
    if (disposed) return;
    unmountSubs();
    root.innerHTML = `${headerHTML()}<div class="view-body fd-body" data-part="body"></div>${st.tab === 'today' ? `<button type="button" class="fab" data-act="add" aria-label="Essen hinzufügen">${icon('plus')}</button>` : ''}`;
    const body = root.querySelector('[data-part="body"]');
    if (st.tab === 'today') buildDay(body);
    else if (st.tab === 'stats') buildStats(body);
    else buildPantry(body);
  }

  function setTab(tab) {
    if (tab === st.tab || !TABS.some((t) => t.id === tab)) return;
    st.tab = tab;
    syncUrl();
    render();
    window.scrollTo(0, 0);
  }

  let queued = false;
  function scheduleRefresh() {
    if (queued || disposed) return;
    queued = true;
    queueMicrotask(() => {
      queued = false;
      if (disposed) return;
      if (st.tab === 'today') renderDayParts();
      else if (st.tab === 'stats' && st.legacyStats) renderLegacyStats();
    });
  }

  function setDate(iso) {
    if (!isValidISO(iso) || iso === st.date) return;
    st.date = iso;
    syncUrl();
    if (st.tab === 'today') {
      unmountSubs();
      buildDay(root.querySelector('[data-part="body"]'));
    }
  }

  // ---------- Heute ----------

  function buildDay(body) {
    if (!body) return;
    body.innerHTML = `
      <div data-part="top"></div>
      <div data-part="meals" class="fd-meals"></div>
      <div class="fd-cards">
        <div data-slot="drinks" class="fd-slot"></div>
        <div data-slot="supps" class="fd-slot"></div>
      </div>
      <div data-part="ideas"></div>`;
    renderDayParts();
    mountCards(body);
  }

  function mountCards(body) {
    const date = st.date;
    [['drinks', 'mountDrinksCard'], ['supps', 'mountSuppsCard']].forEach(([key, fn]) => {
      const slot = body.querySelector(`[data-slot="${key}"]`);
      if (!slot) return;
      if (modState[key] === false) {
        slot.hidden = true;
        return;
      }
      loadMod(key).then((m) => {
        if (disposed || st.tab !== 'today' || st.date !== date || !slot.isConnected) return;
        if (!m) {
          slot.hidden = true;
          return;
        }
        try {
          const cleanup = m[fn](slot, { date });
          cardCleanups.push(cleanup);
          slot.hidden = false;
        } catch (e) {
          slot.innerHTML = '';
          slot.hidden = true;
        }
      });
    });
  }

  function renderDayParts() {
    const body = root.querySelector('[data-part="body"]');
    if (!body || st.tab !== 'today') return;
    const g = goals();
    const entries = sortEntries(store.byDate('foodLog', st.date));
    const tot = sumNutrition(entries);
    const top = body.querySelector('[data-part="top"]');
    const meals = body.querySelector('[data-part="meals"]');
    const ideas = body.querySelector('[data-part="ideas"]');
    if (top) {
      top.innerHTML = `${dateNavHTML()}${summaryHTML(tot, g, entries)}${quickFavsDayHTML()}${entries.length ? '' : emptyDayHTML()}`;
    }
    if (meals) {
      const open = openMealsFor(st.date);
      meals.innerHTML = MEALS.map((m) => mealHTML(m, entries.filter((e) => mealOf(e) === m.id), open.has(m.id))).join('');
    }
    if (ideas) ideas.innerHTML = st.date >= todayISO() ? ideasHTML(tot, g) : '';
  }

  function openMealsFor(date) {
    if (Array.isArray(openState[date])) return new Set(openState[date].filter((m) => MEAL_IDS.includes(m)));
    return new Set([mealForNow()]);
  }

  function setMealOpen(date, meal, open) {
    const set = openMealsFor(date);
    if (open) set.add(meal);
    else set.delete(meal);
    openState[date] = [...set];
    saveOpenState(openState);
  }

  /** Nach dem Eintragen: Mahlzeit aufklappen, damit man den Eintrag sieht. */
  function revealMeal(date, meal) {
    if (!MEAL_IDS.includes(meal)) return;
    if (!openMealsFor(date).has(meal)) setMealOpen(date, meal, true);
  }

  function toggleMeal(btn) {
    const sec = btn.closest('.fd-meal');
    if (!sec) return;
    const meal = sec.dataset.meal;
    const open = !sec.classList.contains('open');
    sec.classList.toggle('open', open);
    btn.setAttribute('aria-expanded', String(open));
    setMealOpen(st.date, meal, open);
    haptic();
  }

  function toggleDish(btn) {
    const wrap = btn.closest('.fd-dish-entry');
    if (!wrap) return;
    const id = wrap.dataset.id;
    const open = !wrap.classList.contains('open');
    wrap.classList.toggle('open', open);
    btn.setAttribute('aria-expanded', String(open));
    if (open) openDishes.add(id);
    else openDishes.delete(id);
    haptic();
  }

  function dateNavHTML() {
    const d = st.date;
    const t = todayISO();
    const rel = fmtDate(d, 'relative');
    const isRel = rel === 'Heute' || rel === 'Gestern' || rel === 'Morgen';
    const yr = d.slice(0, 4) !== t.slice(0, 4) ? ` ${d.slice(0, 4)}` : '';
    const title = isRel ? rel : weekdayLong(d);
    const sub = `${isRel ? `${weekdayShort(d)}, ` : ''}${fmtDate(d, 'medium')}${yr}`;
    return `
      <div class="date-nav fd-datenav">
        <button type="button" class="icon-btn" data-act="prev-day" aria-label="Vorheriger Tag">${icon('chevron-left')}</button>
        <label class="fd-datepick">
          <span class="dn-title">${esc(title)}</span>
          <span class="dn-sub">${esc(sub)}</span>
          <input type="date" class="fd-date-input" data-act="pick-date" value="${esc(d)}" aria-label="Datum wählen">
        </label>
        <button type="button" class="icon-btn" data-act="next-day" aria-label="Nächster Tag">${icon('chevron-right')}</button>
      </div>
      ${d !== t ? '<div class="fd-today-wrap"><button type="button" class="link" data-act="today">Zu heute springen</button></div>' : ''}`;
  }

  function macroBar(label, value, goal, color) {
    return `<div class="fd-macro">
      <div class="fd-macro-head">
        <span class="fd-macro-name"><span class="dot" style="background:${color}"></span>${esc(label)}</span>
        <span class="num"><span class="fd-strong">${esc(fmt.num(Math.round(value)))}</span> / ${esc(fmt.g(goal))}</span>
      </div>
      ${progress({ value: Math.min(value, goal), max: goal, color })}
    </div>`;
  }

  function extraCellHTML(label, value, target, kind, color) {
    const v = optNum(value);
    let cls = '';
    let goalTxt = '';
    if (kind === 'max') {
      goalTxt = `max. ${label === 'Salz' ? saltTxt(target) : fmt.g(target)}`;
      if (v !== null && v > target) cls = ' warn';
    } else {
      goalTxt = `Ziel ${fmt.g(target)}`;
      if (v !== null && v >= target) cls = ' ok';
    }
    const valTxt = v === null ? '' : (label === 'Salz' ? saltTxt(v) : fmt.g(v));
    return `<div class="fd-ex${cls}">
      <span class="fd-ex-l"><span class="dot" style="background:${color}"></span>${esc(label)}</span>
      ${v === null ? '<span class="fd-ex-v na">nicht erfasst</span>' : `<span class="fd-ex-v num">${esc(valTxt)}</span>`}
      <span class="fd-ex-g">${esc(goalTxt)}</span>
    </div>`;
  }

  function summaryHTML(tot, g, entries) {
    const left = Math.round(g.kcal - tot.kcal);
    const pLeft = r1(g.protein - tot.protein);
    const ringHtml = ring({
      value: tot.kcal,
      max: g.kcal,
      size: 136,
      stroke: 12,
      label: fmt.int(tot.kcal),
      sublabel: `von ${fmt.int(g.kcal)} kcal`,
      color: 'var(--c-kcal)'
    });
    const foodCount = entries.filter((e) => e.source !== 'alcohol' && e.source !== 'quick').length;
    const partial = entries.length > 0 && OPT_KEYS.some((k) => tot.known && tot.known[k] > 0 && tot.known[k] < foodCount);
    return `
      <section class="card pad fd-summary" aria-label="Tagesübersicht">
        <div class="fd-sum-top">
          <div class="fd-ring">${ringHtml}</div>
          <div class="fd-sum-side">
            <div class="fd-kcal-left${left < 0 ? ' over' : ''}">
              <div><span class="fd-big num">${esc(fmt.int(Math.abs(left)))}</span><span class="fd-big-unit">kcal</span></div>
              <div class="fd-cap">${left < 0 ? 'über deinem Ziel' : 'noch übrig'}</div>
            </div>
            <div class="fd-protein">
              <div class="fd-macro-head">
                <span class="fd-macro-name">${icon('target', { size: 16 })}Protein</span>
                <span class="num"><span class="fd-strong">${esc(fmt.num(Math.round(tot.protein)))}</span> / ${esc(fmt.g(g.protein))}</span>
              </div>
              ${progress({ value: Math.min(tot.protein, g.protein), max: g.protein, color: 'var(--c-protein)' })}
              <div class="fd-cap">${pLeft > 0 ? `noch ${esc(fmt.g(pLeft))}` : `${icon('check', { size: 14 })} Ziel erreicht`}</div>
            </div>
          </div>
        </div>
        <div class="fd-macros">
          ${macroBar('Kohlenhydrate', tot.carbs, g.carbs, 'var(--c-carbs)')}
          ${macroBar('Fett', tot.fat, g.fat, 'var(--c-fat)')}
        </div>
        ${entries.length ? `
          <div class="fd-extras">
            ${extraCellHTML('Zucker', tot.sugar, g.sugarMax, 'max', 'var(--c-sugar)')}
            ${extraCellHTML('Ballaststoffe', tot.fiber, g.fiber, 'min', 'var(--c-fiber)')}
            ${extraCellHTML('Salz', tot.salt, g.saltMax, 'max', 'var(--c-salt)')}
          </div>
          ${partial ? '<p class="fd-extras-note">Zucker, Ballaststoffe und Salz zählen nur Einträge mit Angaben.</p>' : ''}` : ''}
      </section>`;
  }

  function quickFavsDayHTML() {
    const quick = quickRecipes();
    if (quick.length) {
      return `<div class="fd-quick-wrap">
        <div class="chips scroll fd-quick-row" aria-label="Ein-Tipp-Favoriten">
          ${quick.map((r) => `<button type="button" class="chip fd-quick-chip" data-act="quick-fav" data-id="${esc(r.id)}">${esc(r.name || 'Favorit')}<span class="fd-quick-plus">${icon('plus', { size: 16 })}</span></button>`).join('')}
        </div>
      </div>`;
    }
    if (store.settings().foodQuickHintHidden) return '';
    return `<div class="card pad fd-quick-hint">
      <span class="fd-quick-hint-ico">${icon('zap', { size: 20 })}</span>
      <div class="fd-quick-hint-text">
        <div class="bold">Ein-Tipp-Favoriten</div>
        <div class="small muted">Lege deinen Shake einmal als Gericht an und markiere ihn als Schnell-Favorit – dann trägst du ihn hier mit einem Tipp ein.</div>
        <button type="button" class="btn sm fd-quick-hint-btn" data-act="quick-setup">${icon('plus', { size: 16 })}Shake anlegen</button>
      </div>
      <button type="button" class="icon-btn sm plain fd-quick-hint-x" data-act="quick-hint-hide" aria-label="Hinweis ausblenden">${icon('x', { size: 18 })}</button>
    </div>`;
  }

  function emptyDayHTML() {
    const prev = addDays(st.date, -1);
    const prevCount = store.byDate('foodLog', prev).length;
    const isToday = st.date === todayISO();
    return `
      <div class="card pad fd-empty-day">
        <div class="fd-empty-text">
          <div class="bold">${isToday ? 'Heute noch nichts eingetragen' : 'An diesem Tag ist nichts eingetragen'}</div>
          <div class="small muted">Tippe auf +, scanne einen Barcode oder übernimm einen anderen Tag.</div>
        </div>
        <div class="fd-empty-actions">
          ${prevCount ? `<button type="button" class="btn sm" data-act="repeat-prev">${icon('repeat', { size: 16 })}${isToday ? 'Gestern' : 'Vortag'} wiederholen</button>` : ''}
          <button type="button" class="btn sm" data-act="copy-day">${icon('copy', { size: 16 })}Anderen Tag kopieren</button>
        </div>
      </div>`;
  }

  function entryRowHTML(e) {
    if (isDish(e)) return dishRowHTML(e);
    const isDrink = e.source === 'alcohol';
    const qty = e.source === 'quick' || !num(e.grams) ? 'Schnell-Eintrag' : (isDrink ? `${fmt.num(e.grams)} ml` : fmt.g(e.grams));
    const sub = [e.brand, qty].filter(Boolean).map(esc).join(' · ');
    return `<button type="button" class="list-item tappable fd-entry" data-act="edit" data-id="${esc(e.id)}">
      ${isDrink ? `<span class="fd-entry-ico">${icon('wine', { size: 16 })}</span>` : ''}
      <span class="li-main">
        <span class="li-title">${esc(e.name || 'Ohne Namen')}</span>
        <span class="li-sub">${sub}</span>
      </span>
      <span class="li-end fd-two-line">
        <span class="num fd-strong">${esc(fmt.kcal(e.kcal))}</span>
        <span class="num fd-p">${esc(protTxt(e.protein))}</span>
      </span>
    </button>`;
  }

  function dishRowHTML(e) {
    const open = openDishes.has(e.id);
    const items = e.items.map(normItem);
    const recipe = e.recipeId ? store.get('recipes', e.recipeId) : null;
    const sub = [`${plural(items.length, 'Zutat', 'Zutaten')}`, num(e.grams) > 0 ? fmt.g(e.grams) : ''].filter(Boolean).join(' · ');
    const extras = extrasLine(e);
    return `<div class="fd-dish-entry${open ? ' open' : ''}" data-id="${esc(e.id)}">
      <button type="button" class="list-item tappable fd-entry fd-dish-row" data-act="toggle-dish" aria-expanded="${open}">
        <span class="fd-entry-ico">${icon('chef-hat', { size: 16 })}</span>
        <span class="li-main">
          <span class="li-title">${esc(e.name || 'Gericht')}</span>
          <span class="li-sub">${esc(sub)}</span>
        </span>
        <span class="li-end fd-two-line">
          <span class="num fd-strong">${esc(fmt.kcal(e.kcal))}</span>
          <span class="num fd-p">${esc(protTxt(e.protein))}</span>
        </span>
        <span class="fd-dish-chev">${icon('chevron-down', { size: 16 })}</span>
      </button>
      <div class="fd-dish-detail">
        <div class="fd-dish-items">
          ${items.map((it) => `<div class="fd-di">
            <span class="fd-di-name">${esc(it.name)}</span>
            <span class="fd-di-g num">${it.grams > 0 ? esc(fmt.g(it.grams)) : ''}</span>
            <span class="fd-di-v num">${esc(fmt.kcal(it.kcal))} · <span class="fd-p">${esc(protTxt(it.protein))}</span></span>
          </div>`).join('')}
        </div>
        <div class="fd-dish-meta small muted num">KH ${esc(fmt.g(e.carbs))} · Fett ${esc(fmt.g(e.fat))}${extras ? ` · ${esc(extras)}` : ''}</div>
        <div class="fd-dish-actions">
          <button type="button" class="btn sm" data-act="edit" data-id="${esc(e.id)}">${icon('edit', { size: 16 })}Bearbeiten</button>
          ${recipe
            ? `<span class="fd-dish-saved small muted">${icon('chef-hat', { size: 14 })}In Meine Gerichte${recipe.rating ? ` · ${esc(starsText(recipe.rating))}` : ''}</span>`
            : `<button type="button" class="btn sm ghost" data-act="dish-remember" data-id="${esc(e.id)}">${icon('star', { size: 16 })}Als Gericht merken</button>`}
        </div>
      </div>
    </div>`;
  }

  function mealHTML(m, list, open) {
    const s = sumEntries(list);
    const meta = list.length ? `${fmt.kcal(s.kcal)} · ${protTxt(s.protein)}` : 'Noch leer';
    return `
      <section class="card fd-meal${open ? ' open' : ''}${list.length ? '' : ' is-empty'}" data-meal="${m.id}">
        <div class="fd-meal-head">
          <button type="button" class="fd-meal-toggle" data-act="toggle-meal" aria-expanded="${open}" aria-controls="fd-meal-${m.id}">
            <span class="fd-meal-ico">${icon(m.icon, { size: 18 })}</span>
            <span class="fd-meal-titles">
              <span class="fd-meal-name">${esc(m.label)}${list.length ? `<span class="fd-meal-count num">${list.length}</span>` : ''}</span>
              <span class="fd-meal-meta num">${esc(meta)}</span>
            </span>
            <span class="fd-meal-chev">${icon('chevron-down', { size: 18 })}</span>
          </button>
          <button type="button" class="icon-btn sm fd-meal-add" data-act="add" data-meal="${m.id}" aria-label="Zu ${esc(m.label)} hinzufügen">${icon('plus', { size: 18 })}</button>
        </div>
        <div class="fd-meal-body" id="fd-meal-${m.id}">
          ${list.length ? `<div class="fd-entries">${list.map(entryRowHTML).join('')}</div>` : '<p class="fd-meal-empty">Noch nichts eingetragen.</p>'}
          <div class="fd-meal-foot">
            <button type="button" class="btn sm ghost" data-act="add" data-meal="${m.id}">${icon('plus', { size: 16 })}Hinzufügen</button>
            <button type="button" class="icon-btn sm plain" data-act="meal-menu" data-meal="${m.id}" aria-label="Optionen für ${esc(m.label)}">${icon('more', { size: 18 })}</button>
          </div>
        </div>
      </section>`;
  }

  function ideasHTML(tot, g) {
    const kcalLeft = Math.round(g.kcal - tot.kcal);
    const pLeft = r1(g.protein - tot.protein);
    const diet = dietSetting();
    let content;
    if (kcalLeft <= 0 && pLeft <= 0) {
      content = `<div class="card pad fd-ideas-done">
        <div class="empty-icon">${icon('trophy')}</div>
        <div><div class="bold">Ziele für den Tag erreicht</div><div class="small muted">Kalorien und Protein sind drin – stark!</div></div>
      </div>`;
    } else {
      const ideas = kcalLeft > 0
        ? ideasFor({ proteinLeft: Math.max(0, pLeft), kcalLeft, limit: 4, diet })
        : [];
      const boosters = pLeft > 0 ? boosterList(kcalLeft > 0 ? kcalLeft : 0, diet) : [];
      content = `
        <div class="fd-left-pills">
          <span class="fd-pill${kcalLeft <= 0 ? ' done' : ''}">${icon('flame', { size: 16 })}${kcalLeft > 0 ? `noch <b class="num">${esc(fmt.kcal(kcalLeft))}</b>` : 'kcal erreicht'}</span>
          <span class="fd-pill protein${pLeft <= 0 ? ' done' : ''}">${icon('target', { size: 16 })}${pLeft > 0 ? `noch <b class="num">${esc(fmt.g(pLeft))}</b> Protein` : 'Protein erreicht'}</span>
        </div>
        ${kcalLeft <= 0 ? '<p class="small muted fd-hint">Deine Kalorien sind voll. Wenn du noch Protein brauchst, nimm etwas Leichtes mit viel Eiweiß:</p>' : ''}
        ${ideas.length ? `<div class="list">${ideas.map(ideaRowHTML).join('')}</div>` : ''}
        ${boosters.length ? `
          <div class="fd-booster-head">${icon('zap', { size: 16 })}Protein-Booster</div>
          <div class="chips scroll fd-boosters">
            ${boosters.map((b) => `<button type="button" class="chip" data-act="booster" data-food="${esc(b.id)}" data-g="${b.g}">
              ${esc(b.label)}<span class="fd-chip-p">+${esc(fmt.g(b.n.protein))}</span></button>`).join('')}
          </div>` : ''}`;
    }
    return `
      <section class="section fd-ideas">
        <div class="section-head">
          <h2 class="section-title">Was kann ich noch essen?</h2>
          <button type="button" class="link" data-act="all-ideas">Alle Ideen</button>
        </div>
        ${content}
      </section>`;
  }

  // ---------- Statistik & Vorrat (Agent-6-Module) ----------

  function loadingHTML() {
    return '<div class="fd-sub-loading"><span class="spinner"></span><span class="small muted">Wird geladen …</span></div>';
  }

  function buildStats(body) {
    if (!body) return;
    if (st.legacyStats || modState.stats === false) {
      st.legacyStats = true;
      renderLegacyStats();
      return;
    }
    body.innerHTML = loadingHTML();
    const tab = st.tab;
    loadMod('stats').then((m) => {
      if (disposed || st.tab !== tab || !body.isConnected) return;
      if (!m) {
        st.legacyStats = true;
        syncUrl();
        renderLegacyStats();
        return;
      }
      body.innerHTML = '<div class="fd-sub" data-slot="stats"></div>';
      try {
        subCleanup = m.mount(body.firstElementChild, { date: st.date });
      } catch (e) {
        subCleanup = null;
        st.legacyStats = true;
        renderLegacyStats();
      }
    });
  }

  function buildPantry(body) {
    if (!body) return;
    if (modState.pantry === false) {
      st.tab = 'today';
      syncUrl();
      render();
      return;
    }
    body.innerHTML = loadingHTML();
    loadMod('pantry').then((m) => {
      if (disposed || st.tab !== 'pantry' || !body.isConnected) return;
      if (!m) {
        toast('Der Vorrat ist gerade nicht verfügbar.');
        st.tab = 'today';
        syncUrl();
        render();
        return;
      }
      body.innerHTML = '<div class="fd-sub" data-slot="pantry"></div>';
      try {
        subCleanup = m.mount(body.firstElementChild, {});
      } catch (e) {
        subCleanup = null;
        body.innerHTML = `<div class="empty"><div class="empty-icon">${icon('package')}</div><div class="empty-title">Vorrat konnte nicht geladen werden</div></div>`;
      }
    });
  }

  // ---------- Verlauf (Ersatz, falls das Statistik-Modul fehlt) ----------

  function periodBounds() {
    const g = goals();
    if (st.range === 'week') {
      const from = startOfWeek(st.at, g.weekStart);
      const to = addDays(from, 6);
      return { from, to, label: `KW ${isoWeek(from)}`, sub: `${fmtDate(from, 'medium')} – ${fmtDate(to, 'medium')}` };
    }
    if (st.range === 'month') {
      const from = startOfMonth(st.at);
      return { from, to: endOfMonth(st.at), label: fmtDate(st.at, 'month'), sub: '' };
    }
    const from = startOfMonth(addMonths(st.at, -2));
    const to = endOfMonth(st.at);
    const sameYear = from.slice(0, 4) === to.slice(0, 4);
    return {
      from,
      to,
      label: `${monthShort(from)}${sameYear ? '' : ` ${from.slice(0, 4)}`} – ${monthShort(to)} ${to.slice(0, 4)}`,
      sub: ''
    };
  }

  function shiftPeriod(dir) {
    if (st.range === 'week') st.at = addDays(st.at, 7 * dir);
    else if (st.range === 'month') st.at = addMonths(st.at, dir);
    else st.at = addMonths(st.at, 3 * dir);
    syncUrl();
    renderLegacyStats();
  }

  function renderLegacyStats() {
    const body = root.querySelector('[data-part="body"]');
    if (!body || st.tab !== 'stats') return;
    body.innerHTML = legacyStatsHTML();
  }

  function legacyStatsHTML() {
    const g = goals();
    const t = todayISO();
    const { from, to, label, sub } = periodBounds();
    const last = to < t ? to : t;
    const days = rangeDays(from, to);
    const pastDays = days.filter((d) => d <= last);
    const logs = store.between('foodLog', from, to);
    const byDay = new Map();
    logs.forEach((e) => {
      let d = byDay.get(e.date);
      if (!d) {
        d = { kcal: 0, protein: 0, carbs: 0, fat: 0, count: 0 };
        byDay.set(e.date, d);
      }
      d.kcal += num(e.kcal);
      d.protein += num(e.protein);
      d.carbs += num(e.carbs);
      d.fat += num(e.fat);
      d.count += 1;
    });
    const tracked = days.filter((d) => byDay.has(d));
    const nTracked = tracked.length;
    const avg = (k) => (nTracked ? tracked.reduce((s, d) => s + byDay.get(d)[k], 0) / nTracked : null);
    const avgKcal = avg('kcal');
    const avgProtein = avg('protein');
    const inGoal = tracked.filter((d) => {
      const k = byDay.get(d).kcal;
      return k >= g.kcal * 0.9 && k <= g.kcal * 1.1;
    }).length;
    const proteinHit = tracked.filter((d) => byDay.get(d).protein >= g.protein).length;
    const nextDisabled = to >= t;

    const nav = `
      <div class="date-nav fd-period">
        <button type="button" class="icon-btn" data-act="prev-period" aria-label="Vorheriger Zeitraum">${icon('chevron-left')}</button>
        <div>
          <span class="dn-title">${esc(label)}</span>
          <span class="dn-sub">${esc(sub ? `${sub} · ` : '')}${esc(plural(nTracked, 'Tag', 'Tage'))} getrackt</span>
        </div>
        <button type="button" class="icon-btn${nextDisabled ? ' disabled' : ''}" data-act="next-period" aria-label="Nächster Zeitraum" ${nextDisabled ? 'disabled' : ''}>${icon('chevron-right')}</button>
      </div>`;

    const seg = `<div class="segmented sm fd-range" role="tablist" aria-label="Zeitraum">${RANGES.map((r) => `
      <button type="button" role="tab" aria-selected="${r.id === st.range}" class="${r.id === st.range ? 'active' : ''}" data-act="range" data-range="${r.id}">${esc(r.label)}</button>`).join('')}</div>`;

    let content;
    if (!nTracked) {
      content = `<div class="empty">
        <div class="empty-icon">${icon('history')}</div>
        <div class="empty-title">Keine Einträge in diesem Zeitraum</div>
        <div class="empty-text">Sobald du Essen einträgst, siehst du hier Durchschnitt, Ziel-Tage und deine Lieblingsessen.</div>
        <button type="button" class="btn primary" data-act="open-day" data-date="${esc(t)}">Heute eintragen</button>
      </div>`;
    } else {
      const chartData = (key) => {
        if (st.range !== '3m') {
          return days.map((d) => ({
            label: st.range === 'week' ? weekdayShort(d) : String(Number(d.slice(8))),
            value: byDay.has(d) ? Math.round(byDay.get(d)[key] * 10) / 10 : 0
          }));
        }
        const out = [];
        let ws = startOfWeek(from, g.weekStart);
        while (ws <= to) {
          const we = addDays(ws, 6);
          const ds = rangeDays(ws < from ? from : ws, we > to ? to : we).filter((d) => byDay.has(d));
          const v = ds.length ? ds.reduce((s, d) => s + byDay.get(d)[key], 0) / ds.length : 0;
          out.push({ label: `KW${isoWeek(ws)}`, value: Math.round(v * 10) / 10 });
          ws = addDays(ws, 7);
        }
        return out;
      };
      const per = st.range === '3m' ? 'Ø pro Woche' : 'pro Tag';

      const stats = `
        <div class="grid-2 fd-stats">
          <div class="card pad fd-stat">
            <div class="fd-stat-l">${icon('flame', { size: 16 })}Ø Kalorien</div>
            <div class="fd-stat-v num">${esc(fmt.int(avgKcal))}<span>kcal</span></div>
            <div class="fd-stat-s">Ziel ${esc(fmt.kcal(g.kcal))}</div>
          </div>
          <div class="card pad fd-stat protein">
            <div class="fd-stat-l">${icon('target', { size: 16 })}Ø Protein</div>
            <div class="fd-stat-v num">${esc(fmt.int(avgProtein))}<span>g</span></div>
            <div class="fd-stat-s">Ziel ${esc(fmt.g(g.protein))}</div>
          </div>
          <div class="card pad fd-stat">
            <div class="fd-stat-l">${icon('check-square', { size: 16 })}Tage im Ziel</div>
            <div class="fd-stat-v num">${esc(fmt.int(inGoal))}<span>/ ${esc(fmt.int(nTracked))}</span></div>
            <div class="fd-stat-s">kcal ±10 % · Protein-Ziel ${esc(fmt.int(proteinHit))}×</div>
          </div>
          <div class="card pad fd-stat">
            <div class="fd-stat-l">${icon('calendar', { size: 16 })}Getrackte Tage</div>
            <div class="fd-stat-v num">${esc(fmt.int(nTracked))}<span>/ ${esc(fmt.int(pastDays.length || days.length))}</span></div>
            <div class="fd-stat-s">${esc(fmt.pct(pastDays.length ? Math.min(100, (nTracked / pastDays.length) * 100) : 0))} vom Zeitraum</div>
          </div>
        </div>`;

      const charts = `
        <section class="section">
          <div class="section-head"><h2 class="section-title">Kalorien ${esc(per)}</h2></div>
          <div class="card pad">${bars({ data: chartData('kcal'), height: 150, goal: g.kcal, unit: 'kcal', color: 'var(--c-kcal)' })}</div>
        </section>
        <section class="section">
          <div class="section-head"><h2 class="section-title">Protein ${esc(per)}</h2></div>
          <div class="card pad">${bars({ data: chartData('protein'), height: 150, goal: g.protein, unit: 'g', color: 'var(--c-protein)' })}</div>
        </section>`;

      const dayRows = pastDays.slice().reverse().map((d) => {
        const v = byDay.get(d);
        const rel = fmtDate(d, 'relative');
        const title = rel === 'Heute' || rel === 'Gestern' ? `${rel}, ${fmtDate(d, 'medium')}` : `${weekdayShort(d)}, ${fmtDate(d, 'medium')}`;
        if (!v) {
          return `<button type="button" class="list-item tappable fd-day empty-day" data-act="open-day" data-date="${esc(d)}">
            <span class="li-main"><span class="li-title">${esc(title)}</span><span class="li-sub">Nichts eingetragen</span></span>
            <span class="li-end">${icon('chevron-right', { size: 18 })}</span>
          </button>`;
        }
        const pOk = v.protein >= g.protein;
        return `<button type="button" class="list-item tappable fd-day" data-act="open-day" data-date="${esc(d)}">
          <span class="li-main">
            <span class="li-title">${esc(title)}</span>
            <span class="li-sub"><span class="${pOk ? 'fd-p-ok' : ''}">${esc(fmt.g(v.protein))} Protein</span> · ${esc(plural(v.count, 'Eintrag', 'Einträge'))}</span>
          </span>
          <span class="li-end fd-day-end">
            <span class="num fd-strong">${esc(fmt.kcal(v.kcal))}</span>
            <span class="fd-mini">${progress({ value: v.kcal, max: g.kcal, color: 'var(--c-kcal)' })}</span>
          </span>
        </button>`;
      }).join('');

      const counts = new Map();
      logs.slice().sort((a, b) => num(a.createdAt) - num(b.createdAt)).forEach((e) => {
        const key = `${normalizeText(e.name)}|${normalizeText(e.brand)}`;
        let c = counts.get(key);
        if (!c) {
          c = { name: e.name, brand: e.brand || '', n: 0, grams: 0, gramsN: 0, kcal: 0, protein: 0, last: e };
          counts.set(key, c);
        }
        c.n += 1;
        if (num(e.grams) > 0) { c.grams += num(e.grams); c.gramsN += 1; }
        c.kcal += num(e.kcal);
        c.protein += num(e.protein);
        c.last = e;
      });
      topList = [...counts.values()].sort((a, b) => b.n - a.n || b.kcal - a.kcal).slice(0, 10);
      const topRows = topList.map((c, i) => {
        const subParts = [c.brand, c.gramsN ? `Ø ${fmt.g(c.grams / c.gramsN)}` : 'Schnell-Eintrag', `${fmt.kcal(c.kcal)} gesamt`].filter(Boolean);
        return `<button type="button" class="list-item tappable fd-top" data-act="top-add" data-idx="${i}" aria-label="${esc(c.name)} heute erneut eintragen">
          <span class="li-icon fd-rank num">${i + 1}</span>
          <span class="li-main"><span class="li-title">${esc(c.name || 'Ohne Namen')}</span><span class="li-sub">${esc(subParts.join(' · '))}</span></span>
          <span class="li-end"><span class="badge">${esc(fmt.int(c.n))}×</span>${icon('plus', { size: 18 })}</span>
        </button>`;
      }).join('');

      content = `${stats}${charts}
        <section class="section">
          <div class="section-head"><h2 class="section-title">Tage</h2></div>
          <div class="list">${dayRows}</div>
        </section>
        <section class="section">
          <div class="section-head"><h2 class="section-title">Am häufigsten gegessen</h2></div>
          <p class="small muted fd-hint">Tippen trägt es heute erneut ein.</p>
          <div class="list">${topRows}</div>
        </section>`;
    }
    return `${seg}${nav}${content}`;
  }

  function openDay(iso) {
    if (!isValidISO(iso)) return;
    st.date = iso;
    st.tab = 'today';
    syncUrl();
    render();
    window.scrollTo(0, 0);
  }

  // ---------- Kopieren & Leeren ----------

  function copyFrom(srcDate, meal = null) {
    const src = sortEntries(store.byDate('foodLog', srcDate)).filter((e) => !meal || mealOf(e) === meal);
    if (!src.length) {
      toast(meal ? `${mealInfo(meal).label} war an dem Tag leer.` : 'An dem Tag ist nichts eingetragen.');
      return;
    }
    const added = src.map((e) => store.add('foodLog', copyEntry(e, st.date)));
    haptic();
    const s = sumEntries(added);
    undoToast(`${plural(added.length, 'Eintrag', 'Einträge')} übernommen (${fmt.kcal(s.kcal)})`, added);
  }

  async function chooseSourceDay(meal = null) {
    const all = store.where('foodLog', (e) => e.date !== st.date && (!meal || mealOf(e) === meal));
    const byDay = new Map();
    all.forEach((e) => {
      const d = byDay.get(e.date) || { n: 0, kcal: 0, protein: 0 };
      d.n += 1;
      d.kcal += num(e.kcal);
      d.protein += num(e.protein);
      byDay.set(e.date, d);
    });
    const days = [...byDay.keys()].filter(isValidISO).sort().reverse().slice(0, 8);
    const actions = days.map((d) => {
      const v = byDay.get(d);
      return {
        label: dayLabel(d),
        sub: `${plural(v.n, 'Eintrag', 'Einträge')} · ${fmt.kcal(v.kcal)} · ${protTxt(v.protein)}`,
        value: d,
        icon: icon('calendar')
      };
    });
    actions.push({ label: 'Anderes Datum …', value: '__pick', icon: icon('clock') });
    const choice = await actionSheet({
      title: meal ? `${mealInfo(meal).label} kopieren von …` : 'Tag kopieren von …',
      actions
    });
    if (!choice || disposed) return;
    let src = choice;
    if (choice === '__pick') {
      const r = await formSheet({
        title: 'Datum wählen',
        fields: [{ name: 'date', label: 'Von welchem Tag?', type: 'date', value: addDays(st.date, -1), required: true }],
        submitText: 'Kopieren'
      });
      if (!r || !isValidISO(r.date) || disposed) return;
      if (r.date === st.date) {
        toast('Das ist derselbe Tag.');
        return;
      }
      src = r.date;
    }
    copyFrom(src, meal);
  }

  function clearEntries(entries, label) {
    if (!entries.length) return;
    const removed = entries.map((e) => store.remove('foodLog', e.id)).filter(Boolean);
    haptic();
    toast(`${label} geleert`, {
      actionText: 'Rückgängig',
      onAction: () => removed.forEach((e) => store.restore('foodLog', e))
    });
  }

  async function dayMenu() {
    const entries = store.byDate('foodLog', st.date);
    const prev = addDays(st.date, -1);
    const prevCount = store.byDate('foodLog', prev).length;
    const isToday = st.date === todayISO();
    const actions = [
      {
        label: isToday ? 'Gestern wiederholen' : 'Vortag wiederholen',
        sub: prevCount ? `${plural(prevCount, 'Eintrag', 'Einträge')} vom ${fmtDate(prev, 'medium')}` : 'Am Vortag ist nichts eingetragen',
        icon: icon('repeat'),
        value: 'repeat',
        disabled: !prevCount
      },
      { label: 'Von anderem Tag kopieren …', icon: icon('copy'), value: 'copy' },
      { label: 'Meine Gerichte', icon: icon('chef-hat'), value: 'recipes' }
    ];
    if (modState.supps !== false) actions.push({ label: 'Supplements verwalten', icon: icon('pill'), value: 'supps' });
    actions.push({ label: 'Tag leeren', icon: icon('trash'), value: 'clear', danger: true, disabled: !entries.length });
    const v = await actionSheet({ title: fmtDate(st.date, 'long'), actions });
    if (!v || disposed) return;
    if (v === 'repeat') copyFrom(prev);
    else if (v === 'copy') chooseSourceDay(null);
    else if (v === 'recipes') openAddSheet({ meal: mealForNow(), tab: 'recipes' });
    else if (v === 'supps') {
      const m = await loadMod('supps');
      if (m && typeof m.openSuppsManager === 'function') m.openSuppsManager();
      else toast('Supplements sind gerade nicht verfügbar.');
    } else if (v === 'clear') {
      const ok = await confirmDialog({
        title: 'Tag leeren?',
        message: `Alle ${plural(entries.length, 'Eintrag', 'Einträge')} vom ${fmtDate(st.date, 'medium')} werden entfernt.`,
        confirmText: 'Leeren',
        danger: true
      });
      if (ok) clearEntries(entries, 'Tag');
    }
  }

  async function mealMenu(meal) {
    const m = mealInfo(meal);
    const entries = store.byDate('foodLog', st.date).filter((e) => mealOf(e) === meal);
    const prev = addDays(st.date, -1);
    const prevCount = store.byDate('foodLog', prev).filter((e) => mealOf(e) === meal).length;
    const v = await actionSheet({
      title: m.label,
      actions: [
        { label: 'Hinzufügen', icon: icon('plus'), value: 'add' },
        { label: 'Gericht zusammenstellen', icon: icon('chef-hat'), value: 'dish' },
        {
          label: `${m.label} vom Vortag`,
          sub: prevCount ? `${plural(prevCount, 'Eintrag', 'Einträge')} vom ${fmtDate(prev, 'medium')}` : 'Am Vortag leer',
          icon: icon('repeat'),
          value: 'prev',
          disabled: !prevCount
        },
        { label: 'Von anderem Tag kopieren …', icon: icon('copy'), value: 'copy' },
        { label: `${m.label} leeren`, icon: icon('trash'), value: 'clear', danger: true, disabled: !entries.length }
      ]
    });
    if (!v || disposed) return;
    if (v === 'add') openAddSheet({ meal });
    else if (v === 'dish') openDishEditor({ mode: 'new', meal, date: st.date });
    else if (v === 'prev') copyFrom(prev, meal);
    else if (v === 'copy') chooseSourceDay(meal);
    else if (v === 'clear') clearEntries(entries, m.label);
  }

  // ---------- Ideen ----------

  function remaining(date = st.date) {
    const g = goals();
    const tot = sumEntries(store.byDate('foodLog', date));
    return { kcal: Math.round(g.kcal - tot.kcal), protein: r1(g.protein - tot.protein) };
  }

  function ideaItems(idea) {
    return idea.items.map((it) => {
      const f = findFood(it.foodId);
      return f ? itemFromCand(candFromDb(f), it.g) : null;
    }).filter(Boolean);
  }

  function logIdea(id, date = st.date) {
    const idea = ideasFor().find((i) => i.id === id);
    if (!idea) return;
    const items = ideaItems(idea);
    if (!items.length) return;
    openDishPreview({
      title: 'Essensidee',
      name: idea.name,
      items,
      meal: idea.meal,
      date,
      onAdjust: (meal) => openDishEditor({ mode: 'new', name: idea.name, items, meal, date, remember: false })
    });
  }

  function openIdeasSheet() {
    const left = remaining();
    const diet = dietSetting();
    let filter = '';
    const sheet = openSheet({
      title: 'Essensideen',
      body: '<div class="fd-ideas-sheet"></div>',
      full: true,
      className: 'v-food fd-sheet'
    });
    const box = sheet.body.firstElementChild;
    const draw = () => {
      const list = ideasFor({
        proteinLeft: Math.max(0, left.protein),
        kcalLeft: Math.max(0, left.kcal),
        meal: filter || null,
        diet
      });
      box.innerHTML = `
        <div class="segmented sm" role="tablist" aria-label="Mahlzeit filtern">
          ${[['', 'Alle'], ...MEALS.map((m) => [m.id, m.short])].map(([id, l]) => `
            <button type="button" role="tab" aria-selected="${id === filter}" class="${id === filter ? 'active' : ''}" data-act="filter" data-filter="${id}">${esc(l)}</button>`).join('')}
        </div>
        <p class="small muted fd-hint">Sortiert danach, wie gut sie zu deinen restlichen ${esc(fmt.kcal(Math.max(0, left.kcal)))} und ${esc(fmt.g(Math.max(0, left.protein)))} Protein passen${diet === 'vegetarian' ? ' – nur vegetarisch' : diet === 'vegan' ? ' – nur vegan' : ''}.</p>
        ${list.length ? `<div class="list">${list.map(ideaRowHTML).join('')}</div>` : '<p class="small muted fd-hint">Keine passenden Ideen gefunden.</p>'}`;
    };
    draw();
    on(box, 'click', '[data-act]', (e, el) => {
      if (el.dataset.act === 'filter') {
        filter = el.dataset.filter || '';
        haptic();
        draw();
      } else if (el.dataset.act === 'idea') {
        sheet.close();
        logIdea(el.dataset.idea);
      }
    });
  }

  // ---------- Formulare: Schnell-Eintrag & eigenes Lebensmittel ----------

  async function quickForm({ entry = null, prefill = null, meal = mealForNow(), date = st.date, onAdded = null } = {}) {
    const src = entry || prefill || {};
    const values = await formSheet({
      title: entry ? 'Schnell-Eintrag bearbeiten' : 'Schnell-Eintrag',
      fields: [
        { name: 'name', label: 'Bezeichnung', type: 'text', value: src.name || '', placeholder: 'z. B. Mensa-Essen', maxlength: 80 },
        { name: 'kcal', label: 'Kalorien (kcal)', type: 'number', value: src.kcal ?? null, required: true, min: 0, max: 10000, step: 1, half: true },
        { name: 'protein', label: 'Protein (g)', type: 'number', value: src.protein ?? null, min: 0, max: 1000, half: true, placeholder: 'optional' },
        { name: 'carbs', label: 'Kohlenhydrate (g)', type: 'number', value: src.carbs || null, min: 0, max: 1000, half: true, placeholder: 'optional' },
        { name: 'fat', label: 'Fett (g)', type: 'number', value: src.fat || null, min: 0, max: 1000, half: true, placeholder: 'optional' },
        { name: 'meal', label: 'Mahlzeit', type: 'chips', value: entry ? mealOf(entry) : meal, options: MEALS.map((m) => ({ value: m.id, label: m.short })) }
      ],
      submitText: entry ? 'Speichern' : 'Hinzufügen',
      onDelete: entry ? true : null
    });
    if (!values || disposed) return null;
    if (values.__delete) {
      deleteEntry(entry);
      return null;
    }
    const data = {
      name: values.name || 'Schnell-Eintrag',
      kcal: Math.round(num(values.kcal)),
      protein: r1(values.protein),
      carbs: r1(values.carbs),
      fat: r1(values.fat),
      meal: values.meal || meal
    };
    if (entry) {
      store.update('foodLog', entry.id, data);
      return null;
    }
    const added = store.add('foodLog', {
      date, ...data, brand: '', grams: 0, per100: null, source: 'quick', ref: null, time: nowTime()
    });
    haptic();
    revealMeal(date, added.meal);
    undoToast(`„${added.name}“ eingetragen`, [added]);
    if (onAdded) onAdded(added);
    return added;
  }

  function deleteCustomFood(food) {
    const removed = store.remove('customFoods', food.id);
    if (!removed) return;
    const favs = store.where('favorites', (f) => f.kind === 'custom' && f.ref === food.id);
    favs.forEach((f) => store.remove('favorites', f.id));
    toast(`„${removed.name}“ gelöscht`, {
      actionText: 'Rückgängig',
      onAction: () => {
        store.restore('customFoods', removed);
        favs.forEach((f) => store.restore('favorites', f));
      }
    });
  }

  function validateFood(v, ownId) {
    const sum = num(v.protein) + num(v.carbs) + num(v.fat);
    if (sum > 100.5) return 'Protein, Kohlenhydrate und Fett zusammen können nicht über 100 g pro 100 g liegen.';
    if (num(v.kcal) > 0 && num(v.protein) * 4 + num(v.carbs) * 4 + num(v.fat) * 9 > num(v.kcal) * 1.6 + 30) {
      return 'Die Makros passen nicht zu den Kalorien – bitte prüfe die Werte pro 100 g.';
    }
    if (optNum(v.sugar) !== null && num(v.sugar) > num(v.carbs) + 0.5) {
      return 'Zucker gehört zu den Kohlenhydraten und kann nicht mehr sein als diese.';
    }
    const digits = String(v.barcode || '').replace(/\s/g, '');
    if (digits) {
      if (!/^\d{6,14}$/.test(digits)) return 'Der Barcode darf nur aus 6 bis 14 Ziffern bestehen.';
      const code = normalizeBarcode(digits);
      const other = findCustomByBarcode(code);
      if (other && other.id !== ownId) return `Diesen Barcode hat schon „${other.name}“.`;
    }
    return '';
  }

  /** → gespeichertes customFood | { deleted:true } | null */
  async function customFoodForm({ food = null, prefill = {} } = {}) {
    const p = food ? per100Of(food.per100) : per100Of(prefill.per100);
    const base = food || prefill;
    const hasPer = Boolean(food || prefill.per100);
    let draft = {
      name: base.name || '',
      brand: base.brand || '',
      kcal: food || num(p.kcal) > 0 ? num(p.kcal) : null,
      protein: hasPer ? num(p.protein) : null,
      carbs: hasPer ? num(p.carbs) : null,
      fat: hasPer ? num(p.fat) : null,
      sugar: optNum(p.sugar),
      fiber: optNum(p.fiber),
      salt: optNum(p.salt),
      servingG: num(base.servingG) > 0 ? num(base.servingG) : null,
      barcode: base.barcode || ''
    };
    for (;;) {
      const v = await formSheet({
        title: food ? 'Lebensmittel bearbeiten' : (prefill.title || 'Lebensmittel anlegen'),
        fields: [
          { name: 'name', label: 'Name', value: draft.name, required: true, placeholder: 'z. B. Proteinriegel Cookie', maxlength: 80 },
          { name: 'brand', label: 'Marke', value: draft.brand, placeholder: 'optional', maxlength: 60 },
          { name: 'kcal', label: 'kcal pro 100 g', type: 'number', value: draft.kcal, required: true, min: 0, max: 900, half: true },
          { name: 'protein', label: 'Protein pro 100 g', type: 'number', value: draft.protein, min: 0, max: 100, half: true, placeholder: '0' },
          { name: 'carbs', label: 'Kohlenhydrate / 100 g', type: 'number', value: draft.carbs, min: 0, max: 100, half: true, placeholder: '0' },
          { name: 'fat', label: 'Fett pro 100 g', type: 'number', value: draft.fat, min: 0, max: 100, half: true, placeholder: '0' },
          { name: 'sugar', label: 'davon Zucker / 100 g', type: 'number', value: draft.sugar, min: 0, max: 100, half: true, placeholder: 'optional' },
          { name: 'fiber', label: 'Ballaststoffe / 100 g', type: 'number', value: draft.fiber, min: 0, max: 100, half: true, placeholder: 'optional' },
          { name: 'salt', label: 'Salz pro 100 g', type: 'number', value: draft.salt, min: 0, max: 100, step: 0.01, placeholder: 'optional' },
          { name: 'servingG', label: 'Portionsgröße (g)', type: 'number', value: draft.servingG, min: 1, max: MAX_GRAMS, placeholder: 'optional', hint: 'z. B. 1 Riegel = 45 g' },
          { name: 'barcode', label: 'Barcode', value: draft.barcode, placeholder: 'optional', maxlength: 20, hint: 'EAN von der Verpackung – dann erkennt der Scanner das Produkt.' }
        ],
        submitText: food ? 'Speichern' : 'Anlegen',
        onDelete: food ? true : null
      });
      if (!v || disposed) return null;
      if (v.__delete) {
        deleteCustomFood(food);
        return { deleted: true };
      }
      const err = validateFood(v, food ? food.id : null);
      if (err) {
        toast(err, { type: 'error', duration: 4500 });
        draft = { ...v };
        continue;
      }
      const digits = String(v.barcode || '').replace(/\s/g, '');
      const per100 = { kcal: Math.round(num(v.kcal) * 10) / 10, protein: r1(v.protein), carbs: r1(v.carbs), fat: r1(v.fat) };
      if (optNum(v.sugar) !== null) per100.sugar = r1(v.sugar);
      if (optNum(v.fiber) !== null) per100.fiber = r1(v.fiber);
      if (optNum(v.salt) !== null) per100.salt = r2(v.salt);
      const keepAlcohol = food && food.per100 && optNum(food.per100.alcohol) !== null ? { alcohol: num(food.per100.alcohol) } : {};
      const data = {
        name: v.name,
        brand: v.brand || '',
        barcode: digits ? normalizeBarcode(digits) : '',
        per100: { ...per100, ...keepAlcohol },
        servingG: num(v.servingG) > 0 ? r1(v.servingG) : null
      };
      if (food) return store.update('customFoods', food.id, data);
      const saved = store.add('customFoods', { ...data, fav: false, origin: prefill.origin === 'off' ? 'off' : 'manual' });
      toast(`„${saved.name}“ gespeichert`, { type: 'success' });
      return saved;
    }
  }

  // ---------- Barcode ----------

  async function createThenAmount(prefill, ctx) {
    const cf = await customFoodForm({ prefill });
    if (cf && cf.id && !disposed) openAmount(candFromCustom(cf), ctx);
  }

  async function handleBarcode(rawCode, ctx) {
    const code = normalizeBarcode(String(rawCode || ''));
    if (!code) return;
    const local = findCustomByBarcode(code);
    if (local) {
      openAmount(candFromCustom(local), ctx);
      return;
    }
    const busy = toast('Suche Produkt bei Open Food Facts …', { duration: 20000 });
    let item = null;
    let error = null;
    try {
      item = await lookupBarcode(code);
    } catch (e) {
      error = e;
    } finally {
      busy.close();
    }
    if (disposed) return;
    if (error) {
      if (error.code === 'aborted') return;
      const ok = await confirmDialog({
        title: 'Nachschlagen nicht möglich',
        message: `${error.message || 'Unbekannter Fehler.'}\n\nMöchtest du das Produkt selbst anlegen? Der Barcode wird gespeichert.`,
        confirmText: 'Selbst anlegen'
      });
      if (ok) createThenAmount({ barcode: code }, ctx);
      return;
    }
    if (!item) {
      const ok = await confirmDialog({
        title: 'Produkt nicht gefunden',
        message: `Den Barcode ${code} kennt Open Food Facts nicht. Leg das Produkt einmal selbst an – beim nächsten Scan erkennt die App es sofort.`,
        confirmText: 'Selbst anlegen'
      });
      if (ok) createThenAmount({ barcode: code }, ctx);
      return;
    }
    if (item.incomplete) {
      toast('Zu diesem Produkt fehlen Nährwerte – bitte ergänze sie von der Verpackung.');
      createThenAmount({
        title: 'Nährwerte ergänzen',
        name: item.name,
        brand: item.brand,
        barcode: code,
        per100: item.per100,
        servingG: item.servingG,
        origin: 'off'
      }, ctx);
      return;
    }
    const diet = dietSetting();
    if (!offFitsDiet(item, diet)) {
      toast(diet === 'vegan' ? 'Hinweis: Laut Open Food Facts ist das Produkt nicht vegan.' : 'Hinweis: Laut Open Food Facts ist das Produkt nicht vegetarisch.', { duration: 4500 });
    }
    const cf = cacheOffItem({ ...item, barcode: code });
    openAmount(candFromCustom(cf), ctx);
  }

  async function scanFlow(ctx) {
    let code = null;
    try {
      code = await scanBarcode();
    } catch (e) {
      toast('Der Scanner konnte nicht gestartet werden.', { type: 'error' });
      return;
    }
    if (!code || disposed) return;
    handleBarcode(code, ctx);
  }

  // ---------- Mengen-Schritt ----------

  function deleteEntry(entry) {
    const removed = store.remove('foodLog', entry.id);
    if (!removed) return;
    haptic();
    toast(`„${removed.name}“ gelöscht`, {
      actionText: 'Rückgängig',
      onAction: () => store.restore('foodLog', removed)
    });
  }

  /**
   * ctx: { mode:'add'|'edit'|'pick', meal, date, grams, entry, onAdded(entry), onMeal(meal), onPick(cand, grams) }
   */
  function openAmount(cand, ctx = {}) {
    const mode = ctx.mode === 'edit' || ctx.mode === 'pick' ? ctx.mode : 'add';
    const date = ctx.date || st.date;
    let c = cand;
    const s = {
      grams: num(ctx.grams) > 0 ? num(ctx.grams) : defaultGrams(c, buildLastGrams()),
      meal: MEAL_IDS.includes(ctx.meal) ? ctx.meal : mealForNow()
    };
    const per = per100Of(c.per100);
    const portions = portionsFor(c);
    const canFav = mode !== 'edit' || c.kind === 'db' || c.kind === 'custom';
    const fav = isFav(c);
    const metaParts = [c.brand, SOURCE_LABELS[c.source] || ''].filter(Boolean);
    const perExtras = extrasLine(per);

    const body = `
      <div class="fd-amt">
        <div class="fd-amt-head">
          <div class="fd-amt-name">
            <div class="fd-amt-title">${esc(c.name)}</div>
            <div class="small muted">${esc(metaParts.join(' · '))}</div>
          </div>
          ${canFav ? `<button type="button" class="icon-btn fd-fav${fav ? ' active' : ''}" data-act="fav" aria-pressed="${fav}" aria-label="Als Favorit merken">${icon(fav ? 'star-fill' : 'star')}</button>` : ''}
        </div>
        <div class="fd-per100 small">
          <span class="muted">Pro 100 g:</span>
          ${esc(fmt.kcal(per.kcal))} · P ${esc(fmt.g(per.protein))} · KH ${esc(fmt.g(per.carbs))} · F ${esc(fmt.g(per.fat))}
          ${perExtras ? `<div class="fd-per100-ex muted">${esc(perExtras)}</div>` : ''}
        </div>
        <div class="fd-amt-input">
          <div class="stepper block">
            <button type="button" data-act="minus" aria-label="Weniger">${icon('minus')}</button>
            <input class="fd-grams" type="text" inputmode="decimal" enterkeyhint="done" autocomplete="off" value="${esc(gramsInput(s.grams))}" aria-label="Menge in Gramm">
            <button type="button" data-act="plus" aria-label="Mehr">${icon('plus')}</button>
          </div>
          <span class="fd-unit">g</span>
        </div>
        <div class="chips scroll fd-portions">
          ${portions.map((p) => `<button type="button" class="chip${p.g === s.grams ? ' active' : ''}" data-act="portion" data-g="${p.g}">${esc(p.label === '100 g' ? '100 g' : `${p.label} · ${fmt.g(p.g)}`)}</button>`).join('')}
        </div>
        <div class="fd-live" aria-live="polite">
          <div class="fd-live-cell kcal"><span class="fd-live-v num" data-live="kcal">0</span><span class="fd-live-l">kcal</span></div>
          <div class="fd-live-cell protein"><span class="fd-live-v num" data-live="protein">0</span><span class="fd-live-l">Protein</span></div>
          <div class="fd-live-cell carbs"><span class="fd-live-v num" data-live="carbs">0</span><span class="fd-live-l">Kohlenh.</span></div>
          <div class="fd-live-cell fat"><span class="fd-live-v num" data-live="fat">0</span><span class="fd-live-l">Fett</span></div>
        </div>
        ${perExtras ? '<div class="fd-live-ex small muted num" data-live="extras"></div>' : ''}
        ${mode === 'pick' ? '' : `<div class="field">
          <label>Mahlzeit</label>
          ${mealSegHTML(s.meal, 'fd-amt-meals')}
        </div>`}
        ${c.kind === 'custom' ? `<button type="button" class="link fd-edit-food" data-act="edit-food">${icon('edit', { size: 16 })}Lebensmittel bearbeiten</button>` : ''}
      </div>`;

    const footer = mode === 'edit'
      ? `<button type="button" class="btn danger" data-act="delete">${icon('trash', { size: 18 })}Löschen</button>
         <button type="button" class="btn primary" data-act="save">Speichern</button>`
      : `<button type="button" class="btn primary" data-act="save">${mode === 'pick' ? 'Als Zutat übernehmen' : 'Hinzufügen'}</button>`;

    const sheet = openSheet({
      title: mode === 'edit' ? 'Eintrag bearbeiten' : 'Menge wählen',
      body,
      footer,
      className: 'v-food fd-sheet fd-amount-sheet'
    });
    const el = sheet.el;
    const input = el.querySelector('.fd-grams');
    const liveEls = {};
    el.querySelectorAll('[data-live]').forEach((x) => { liveEls[x.dataset.live] = x; });

    const readGrams = () => {
      const v = fmt.parse(input.value);
      return v !== null && v > 0 && v <= MAX_GRAMS ? v : null;
    };

    const updateLive = () => {
      const g = readGrams();
      input.classList.toggle('invalid', g === null && input.value.trim() !== '');
      const n = g === null ? null : calcNutrition(per, g);
      liveEls.kcal.textContent = n ? fmt.int(n.kcal) : '–';
      liveEls.protein.textContent = n ? fmt.g(n.protein) : '–';
      liveEls.carbs.textContent = n ? fmt.g(n.carbs) : '–';
      liveEls.fat.textContent = n ? fmt.g(n.fat) : '–';
      if (liveEls.extras) liveEls.extras.textContent = n ? extrasLine(n) : '';
      el.querySelectorAll('.fd-portions .chip').forEach((chip) => chip.classList.toggle('active', g !== null && Number(chip.dataset.g) === g));
    };

    const setGrams = (g) => {
      const v = Math.min(MAX_GRAMS, Math.max(1, r1(g)));
      input.value = gramsInput(v);
      updateLive();
    };

    const step = (dir) => {
      const g = readGrams() ?? 0;
      const size = g < 20 || (dir < 0 && g <= 20) ? 5 : 10;
      let next = dir > 0 ? Math.floor(g / size) * size + size : Math.ceil(g / size) * size - size;
      if (next < 1) next = 1;
      setGrams(next);
      haptic();
    };

    const save = () => {
      const g = readGrams();
      if (g === null) {
        input.classList.add('invalid');
        input.setAttribute('aria-invalid', 'true');
        haptic(30);
        toast(`Bitte gib eine Menge zwischen 1 und ${fmt.num(MAX_GRAMS)} g ein.`, { type: 'error' });
        return;
      }
      if (mode === 'edit') {
        const n = calcNutrition(per, g);
        const patch = { grams: r1(g), meal: s.meal, kcal: n.kcal, protein: n.protein, carbs: n.carbs, fat: n.fat };
        OPT_KEYS.forEach((k) => { if (n[k] !== null || optNum(ctx.entry[k]) !== null) patch[k] = n[k]; });
        if (optNum(per.alcohol) !== null && ctx.entry.alcoholG !== undefined) patch.alcoholG = r1((per.alcohol * g) / 100);
        store.update('foodLog', ctx.entry.id, patch);
        haptic();
        sheet.close();
        return;
      }
      if (c.kind === 'off' || c.kind === 'log') c = ensureCustom(c);
      if (mode === 'pick') {
        if (typeof ctx.onPick === 'function') ctx.onPick(c, g);
        haptic();
        sheet.close();
        return;
      }
      const entry = store.add('foodLog', makeEntry(c, g, s.meal, date));
      haptic();
      revealMeal(date, s.meal);
      undoToast(`„${entry.name}“ hinzugefügt · ${fmt.kcal(entry.kcal)}`, [entry]);
      if (typeof ctx.onAdded === 'function') ctx.onAdded(entry);
      sheet.close();
    };

    updateLive();

    on(el, 'click', '[data-act]', async (e, btn) => {
      const act = btn.dataset.act;
      if (act === 'minus') step(-1);
      else if (act === 'plus') step(1);
      else if (act === 'portion') { setGrams(Number(btn.dataset.g)); haptic(); }
      else if (act === 'meal') {
        s.meal = btn.dataset.meal;
        setSegActive(el.querySelector('.fd-amt-meals'), 'meal', s.meal);
        if (typeof ctx.onMeal === 'function') ctx.onMeal(s.meal);
        haptic();
      } else if (act === 'save') save();
      else if (act === 'delete') {
        sheet.close();
        deleteEntry(ctx.entry);
      } else if (act === 'fav') {
        if (c.kind === 'off' || c.kind === 'log') c = ensureCustom(c);
        const now = !isFav(c);
        setFav(c, now);
        btn.classList.toggle('active', now);
        btn.setAttribute('aria-pressed', String(now));
        btn.innerHTML = icon(now ? 'star-fill' : 'star');
        haptic();
        toast(now ? 'Zu Favoriten hinzugefügt' : 'Aus Favoriten entfernt');
      } else if (act === 'edit-food') {
        const cf = store.get('customFoods', c.customId);
        if (!cf) return;
        await sheet.close();
        const r = await customFoodForm({ food: cf });
        if (disposed || !r || r.deleted) return;
        openAmount({ ...candFromCustom(r), defaultG: readGrams() || s.grams }, { ...ctx, meal: s.meal, grams: readGrams() || s.grams });
      }
    });

    input.addEventListener('input', () => {
      input.removeAttribute('aria-invalid');
      updateLive();
    });
    input.addEventListener('focus', () => {
      try { input.select(); } catch (e) { /* ignorieren */ }
    });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.isComposing) {
        e.preventDefault();
        save();
      }
    });

    return sheet;
  }

  async function editEntry(id) {
    const e = store.get('foodLog', id);
    if (!e) return;
    if (isDish(e)) {
      openDishEditor({ mode: 'edit', entry: e, date: e.date });
      return;
    }
    if (e.source === 'alcohol') {
      const m = await loadMod('drinks');
      if (disposed) return;
      if (m && typeof m.editDrinkEntry === 'function') {
        m.editDrinkEntry(e.id);
        return;
      }
    }
    if (e.source === 'quick' || !e.per100) {
      quickForm({ entry: e });
      return;
    }
    const base = e.source === 'alcohol' ? null : candFromItemLike(e);
    const cand = base
      ? { ...base, name: e.name || base.name, brand: e.brand || '', per100: per100Of(e.per100) }
      : { key: `log:${e.id}`, kind: 'log', source: 'alcohol', ref: e.ref ?? null, name: e.name || 'Getränk', brand: '', barcode: '', per100: per100Of(e.per100), portions: [], favKind: null, favRef: null };
    openAmount(cand, { mode: 'edit', entry: e, meal: mealOf(e), grams: num(e.grams) || 100, date: e.date });
  }

  // ---------- Gerichte: Rezept-Helfer ----------

  /** Gericht aus einem Rezept eintragen (Zähler aktualisieren, Undo stellt alles zurück). */
  function logRecipe(recipe, items, { meal, date, name, onAdded = null, updateRecipe = null }) {
    const before = store.get('recipes', recipe.id);
    const entry = store.add('foodLog', dishEntry({ name: name || recipe.name, items, meal, date, recipeId: recipe.id }));
    if (before) {
      const last = isValidISO(before.lastCooked) && before.lastCooked > date ? before.lastCooked : date;
      store.update('recipes', recipe.id, { timesCooked: num(before.timesCooked) + 1, lastCooked: last, ...(updateRecipe || {}) });
    }
    haptic();
    revealMeal(date, meal);
    toast(`„${entry.name}“ eingetragen · ${fmt.kcal(entry.kcal)}`, {
      actionText: 'Rückgängig',
      onAction: () => {
        store.remove('foodLog', entry.id);
        if (before && store.get('recipes', before.id)) {
          store.update('recipes', before.id, {
            timesCooked: num(before.timesCooked),
            lastCooked: before.lastCooked || '',
            name: before.name,
            items: before.items,
            rating: before.rating ?? 0
          });
        }
      }
    });
    if (typeof onAdded === 'function') onAdded(entry);
    return entry;
  }

  function rememberDishEntry(id) {
    const e = store.get('foodLog', id);
    if (!isDish(e)) return;
    const r = store.add('recipes', {
      name: e.name || 'Gericht',
      items: e.items.map(normItem).map(cleanItem),
      rating: 0,
      photoId: '',
      note: '',
      timesCooked: 1,
      lastCooked: e.date,
      quick: false
    });
    store.update('foodLog', e.id, { recipeId: r.id });
    haptic();
    toast(`„${r.name}“ in Meine Gerichte gespeichert`, {
      actionText: 'Bearbeiten',
      onAction: () => { const cur = store.get('recipes', r.id); if (cur) openDishEditor({ mode: 'recipe', recipe: cur }); }
    });
  }

  function deleteRecipe(recipe) {
    const removed = store.remove('recipes', recipe.id);
    if (!removed) return;
    let undone = false;
    haptic();
    toast(`„${removed.name}“ gelöscht`, {
      actionText: 'Rückgängig',
      onAction: () => {
        undone = true;
        store.restore('recipes', removed);
      }
    });
    if (removed.photoId) {
      setTimeout(() => {
        if (!undone && !store.get('recipes', removed.id)) deleteImage(removed.photoId).catch(() => {});
      }, 7000);
    }
  }

  async function recipeMenu(recipe, ctx = {}) {
    const v = await actionSheet({
      title: recipe.name || 'Gericht',
      actions: [
        { label: 'Eintragen …', icon: icon('plus'), value: 'cook' },
        { label: 'Bearbeiten', icon: icon('edit'), value: 'edit' },
        { label: recipe.quick ? 'Kein Schnell-Favorit mehr' : 'Als Schnell-Favorit', sub: 'Großer Button zum Eintragen mit einem Tipp', icon: icon('zap'), value: 'quick' },
        { label: 'Löschen', icon: icon('trash'), value: 'delete', danger: true }
      ]
    });
    if (!v || disposed) return;
    const cur = store.get('recipes', recipe.id);
    if (!cur) return;
    if (v === 'cook') openDishEditor({ mode: 'cook', recipe: cur, meal: ctx.meal, date: ctx.date || st.date, onAdded: ctx.onAdded });
    else if (v === 'edit') openDishEditor({ mode: 'recipe', recipe: cur });
    else if (v === 'quick') {
      store.update('recipes', cur.id, { quick: !cur.quick });
      haptic();
      toast(cur.quick ? 'Kein Schnell-Favorit mehr' : `„${cur.name}“ ist jetzt Schnell-Favorit`);
    } else if (v === 'delete') {
      const ok = await confirmDialog({
        title: 'Gericht löschen?',
        message: `„${cur.name}“ wird aus Meine Gerichte entfernt. Bereits eingetragene Mahlzeiten bleiben erhalten.`,
        confirmText: 'Löschen',
        danger: true
      });
      if (ok) deleteRecipe(cur);
    }
  }

  // ---------- „Wie immer?“ – kleine Vorschau zum Eintragen mit einem Tipp ----------

  /**
   * opts: { title, name, items, meal, date, recipe?, onAdded?, onAdjust?(meal) }
   */
  function openDishPreview(opts) {
    const recipe = opts.recipe || null;
    const items = (opts.items || []).map(normItem);
    const tot = itemsTotals(items);
    const date = opts.date || st.date;
    const s = { meal: MEAL_IDS.includes(opts.meal) ? opts.meal : mealForNow() };
    const extras = extrasLine(tot);
    const body = `
      <div class="fd-prev">
        <div class="fd-prev-head">
          ${recipe ? recipeThumbHTML(recipe, 'lg') : `<span class="fd-thumb lg" aria-hidden="true">${icon('chef-hat', { size: 28 })}</span>`}
          <div class="fd-prev-titles">
            <div class="fd-amt-title">${esc(opts.name || 'Gericht')}</div>
            <div class="small muted">${recipe ? `${starsHTML(recipe.rating)} ${esc(recipeMetaText(recipe))}` : esc(plural(items.length, 'Zutat', 'Zutaten'))}</div>
          </div>
        </div>
        <div class="fd-prev-items">
          ${items.map((it) => `<div class="fd-di">
            <span class="fd-di-name">${esc(it.name)}</span>
            <span class="fd-di-g num">${it.grams > 0 ? esc(fmt.g(it.grams)) : ''}</span>
            <span class="fd-di-v num">${esc(fmt.kcal(it.kcal))}</span>
          </div>`).join('')}
        </div>
        <div class="fd-live">
          <div class="fd-live-cell kcal"><span class="fd-live-v num">${esc(fmt.int(tot.kcal))}</span><span class="fd-live-l">kcal</span></div>
          <div class="fd-live-cell protein"><span class="fd-live-v num">${esc(fmt.g(tot.protein))}</span><span class="fd-live-l">Protein</span></div>
          <div class="fd-live-cell carbs"><span class="fd-live-v num">${esc(fmt.g(tot.carbs))}</span><span class="fd-live-l">Kohlenh.</span></div>
          <div class="fd-live-cell fat"><span class="fd-live-v num">${esc(fmt.g(tot.fat))}</span><span class="fd-live-l">Fett</span></div>
        </div>
        ${extras ? `<div class="fd-live-ex small muted num">${esc(extras)}</div>` : ''}
        <div class="field">
          <label>Mahlzeit</label>
          ${mealSegHTML(s.meal, 'fd-prev-meals')}
        </div>
      </div>`;
    const footer = `<button type="button" class="btn" data-act="adjust">${icon('edit', { size: 18 })}Anpassen</button>
      <button type="button" class="btn primary" data-act="add">${icon('plus', { size: 18 })}Hinzufügen</button>`;
    const sheet = openSheet({
      title: opts.title || 'Wie immer?',
      body,
      footer,
      className: 'v-food fd-sheet fd-preview-sheet'
    });
    hydratePhotos(sheet.el);
    on(sheet.el, 'click', '[data-act]', (e, btn) => {
      const act = btn.dataset.act;
      if (act === 'meal') {
        s.meal = btn.dataset.meal;
        setSegActive(sheet.el.querySelector('.fd-prev-meals'), 'meal', s.meal);
        haptic();
      } else if (act === 'add') {
        if (recipe && store.get('recipes', recipe.id)) {
          logRecipe(store.get('recipes', recipe.id), items, { meal: s.meal, date, name: opts.name, onAdded: opts.onAdded });
        } else {
          const entry = store.add('foodLog', dishEntry({ name: opts.name, items, meal: s.meal, date }));
          haptic();
          revealMeal(date, s.meal);
          undoToast(`„${entry.name}“ eingetragen · ${fmt.kcal(entry.kcal)}`, [entry]);
          if (typeof opts.onAdded === 'function') opts.onAdded(entry);
        }
        sheet.close();
      } else if (act === 'adjust') {
        sheet.close();
        if (typeof opts.onAdjust === 'function') opts.onAdjust(s.meal);
      }
    });
    return sheet;
  }

  function openQuickFav(recipeId, { date = st.date, meal = mealForNow(), onAdded = null } = {}) {
    const recipe = store.get('recipes', recipeId);
    if (!recipe) return;
    openDishPreview({
      title: 'Wie immer?',
      name: recipe.name,
      items: recipeItems(recipe),
      meal,
      date,
      recipe,
      onAdded,
      onAdjust: (m) => {
        const cur = store.get('recipes', recipeId);
        if (cur) openDishEditor({ mode: 'cook', recipe: cur, meal: m, date, onAdded });
      }
    });
  }

  function logAgain(e, { date = st.date, meal = null, onAdded = null } = {}) {
    if (isDish(e)) {
      const recipe = e.recipeId ? store.get('recipes', e.recipeId) : null;
      openDishPreview({
        title: 'Nochmal essen?',
        name: e.name,
        items: e.items,
        meal: meal || mealOf(e),
        date,
        recipe,
        onAdded,
        onAdjust: (m) => (recipe
          ? openDishEditor({ mode: 'cook', recipe, items: e.items, name: e.name, meal: m, date, onAdded })
          : openDishEditor({ mode: 'new', name: e.name, items: e.items, meal: m, date, remember: false, onAdded }))
      });
      return;
    }
    if (e.source === 'alcohol') {
      loadMod('drinks').then((m) => {
        if (disposed) return;
        if (m && typeof m.openDrinkSheet === 'function') {
          Promise.resolve(m.openDrinkSheet(date, { meal: meal || mealOf(e) }))
            .then((added) => { if (added && added.id && typeof onAdded === 'function') onAdded(added); })
            .catch(() => {});
        } else {
          quickForm({ prefill: { name: e.name, kcal: e.kcal, carbs: e.carbs }, meal: meal || mealOf(e), date, onAdded });
        }
      });
      return;
    }
    if (e.source === 'quick' || !e.per100) {
      quickForm({ prefill: { name: e.name, kcal: e.kcal, protein: e.protein, carbs: e.carbs, fat: e.fat }, meal: meal || mealOf(e), date, onAdded });
      return;
    }
    openAmount(candFromLog(e), { mode: 'add', grams: num(e.grams) || null, meal: meal || mealOf(e), date, onAdded });
  }

  // ---------- Gericht-Editor ----------

  /**
   * opts: { mode:'new'|'photo'|'edit'|'cook'|'recipe', name, items, meal, date, entry, recipe, remember, quick, onAdded }
   *  new    – Gericht zusammenstellen & eintragen (optional in Meine Gerichte merken)
   *  photo  – wie new, Zutaten aus der Foto-Schätzung
   *  edit   – eingetragenes Gericht bearbeiten
   *  cook   – „Wie letztes Mal?“: Rezept eintragen (Mengen anpassen, skalieren)
   *  recipe – Rezept in Meine Gerichte anlegen/bearbeiten (ohne Eintrag)
   */
  function openDishEditor(opts = {}) {
    const mode = ['new', 'photo', 'edit', 'cook', 'recipe'].includes(opts.mode) ? opts.mode : 'new';
    const entry = mode === 'edit' ? opts.entry : null;
    const recipe = mode === 'cook' || mode === 'recipe' ? (opts.recipe || null) : null;
    const linked = entry && entry.recipeId ? store.get('recipes', entry.recipeId) : null;
    const date = opts.date || (entry ? entry.date : st.date);
    const srcItems = opts.items || (entry ? entry.items : recipe ? recipe.items : []);
    const ratingSrc = recipe || linked;
    const s = {
      name: opts.name ?? (entry ? entry.name : recipe ? recipe.name : '') ?? '',
      items: (srcItems || []).map(normItem).map((it) => toEditorItem(it, 1)),
      factor: 1,
      meal: MEAL_IDS.includes(opts.meal) ? opts.meal : entry ? mealOf(entry) : mealForNow(),
      remember: mode === 'new' || mode === 'photo' ? opts.remember !== false : false,
      updateRecipe: false,
      rating: ratingSrc ? Math.max(0, Math.min(5, Math.round(num(ratingSrc.rating)))) : 0,
      photoId: recipe ? recipe.photoId || '' : '',
      quick: opts.quick !== undefined ? Boolean(opts.quick) : (recipe ? Boolean(recipe.quick) : false),
      uploading: false
    };
    const pending = new Set();   // in dieser Sitzung hochgeladene Fotos (noch nicht gespeichert)
    let saved = false;
    const hasMeal = mode !== 'recipe';
    const showRecipeOpts = mode === 'new' || mode === 'photo' || mode === 'recipe' || (mode === 'edit' && !linked);
    const titles = {
      new: 'Gericht zusammenstellen',
      photo: 'Foto-Schätzung prüfen',
      edit: 'Gericht bearbeiten',
      cook: 'Wie letztes Mal?',
      recipe: recipe ? 'Gericht bearbeiten' : 'Neues Gericht'
    };

    const headHTML = mode === 'cook' && recipe ? `
      <div class="fd-prev-head">
        ${recipeThumbHTML(recipe, 'lg')}
        <div class="fd-prev-titles">
          <div class="small muted">Schon mal gekocht${recipe.rating ? ` – ${esc(starsText(recipe.rating))}` : ''}</div>
          <div class="small muted">${esc(recipeMetaText(recipe))}</div>
        </div>
      </div>` : '';

    const body = `
      <div class="fd-dish">
        ${headHTML}
        ${mode === 'photo' ? `<p class="fd-dish-note small">${icon('info', { size: 16 })}<span>Geschätzte Werte – prüf die Mengen kurz und pass sie an, falls nötig.</span></p>` : ''}
        <div class="field">
          <label>Name</label>
          <input class="input fd-dish-name" type="text" maxlength="80" autocomplete="off" autocapitalize="sentences" enterkeyhint="done" placeholder="${s.quick && !s.name ? 'z. B. Masse-Shake' : 'z. B. Nudeln Bolognese mit Linsen'}" value="${esc(s.name)}" aria-label="Name des Gerichts">
        </div>
        <div class="fd-dish-sec-head">
          <span class="fd-sub-title">Zutaten</span>
          <div class="chips fd-factors" role="radiogroup" aria-label="Menge skalieren">
            ${FACTORS.map((f) => `<button type="button" class="chip${f === 1 ? ' active' : ''}" role="radio" aria-checked="${f === 1}" data-act="factor" data-f="${f}">${esc(factorLabel(f))}</button>`).join('')}
          </div>
        </div>
        <div data-part="items"></div>
        <button type="button" class="btn block fd-dish-add" data-act="add-item">${icon('plus', { size: 18 })}Zutat hinzufügen</button>
        <div data-part="sum"></div>
        ${hasMeal ? `<div class="field">
          <label>Mahlzeit</label>
          ${mealSegHTML(s.meal, 'fd-dish-meals')}
        </div>` : ''}
        <div data-part="opts"></div>
      </div>`;

    let footer;
    if (mode === 'edit' || (mode === 'recipe' && recipe)) {
      footer = `<button type="button" class="btn danger" data-act="delete">${icon('trash', { size: 18 })}Löschen</button>
        <button type="button" class="btn primary" data-act="save">Speichern</button>`;
    } else if (mode === 'recipe') {
      footer = '<button type="button" class="btn primary" data-act="save">Gericht speichern</button>';
    } else {
      footer = `<button type="button" class="btn primary" data-act="save">${icon('plus', { size: 18 })}Eintragen</button>`;
    }

    const sheet = openSheet({
      title: titles[mode],
      body,
      footer,
      full: true,
      className: 'v-food fd-sheet fd-dish-sheet',
      onClose: () => {
        if (!saved) pending.forEach((id) => deleteImage(id).catch(() => {}));
      }
    });
    const el = sheet.el;
    const nameInput = el.querySelector('.fd-dish-name');
    const itemsEl = el.querySelector('[data-part="items"]');
    const sumEl = el.querySelector('[data-part="sum"]');
    const optsEl = el.querySelector('[data-part="opts"]');
    const factorsEl = el.querySelector('.fd-factors');
    hydratePhotos(el);

    function toEditorItem(it, factor) {
      const f = factor > 0 ? factor : 1;
      const base = r1(num(it.grams) / f);
      const fixedBase = it.per100 ? null : {
        kcal: num(it.kcal) / f, protein: num(it.protein) / f, carbs: num(it.carbs) / f, fat: num(it.fat) / f,
        sugar: optNum(it.sugar) === null ? null : num(it.sugar) / f,
        fiber: optNum(it.fiber) === null ? null : num(it.fiber) / f,
        salt: optNum(it.salt) === null ? null : num(it.salt) / f
      };
      return { ...it, base, fixedBase };
    }

    function compute(it) {
      if (it.per100) {
        const n = calcNutrition(it.per100, it.grams);
        it.kcal = n.kcal;
        it.protein = n.protein;
        it.carbs = n.carbs;
        it.fat = n.fat;
        OPT_KEYS.forEach((k) => { if (n[k] === null) delete it[k]; else it[k] = n[k]; });
      } else if (it.fixedBase) {
        const f = s.factor;
        it.kcal = Math.round(it.fixedBase.kcal * f);
        it.protein = r1(it.fixedBase.protein * f);
        it.carbs = r1(it.fixedBase.carbs * f);
        it.fat = r1(it.fixedBase.fat * f);
        OPT_KEYS.forEach((k) => {
          if (it.fixedBase[k] === null) delete it[k];
          else it[k] = k === 'salt' ? r2(it.fixedBase[k] * f) : r1(it.fixedBase[k] * f);
        });
        it.grams = r1(it.base * f);
      }
      return it;
    }

    function itemSub(it) {
      return `${fmt.kcal(it.kcal)} · ${protTxt(it.protein)}`;
    }

    function renderItems() {
      if (!s.items.length) {
        itemsEl.innerHTML = `<div class="fd-dish-empty small muted">${icon('cooking-pot', { size: 20 })}<span>Noch keine Zutaten. Füge hinzu, was drin ist – z. B. Nudeln, Linsen, Tomatensoße.</span></div>`;
      } else {
        itemsEl.innerHTML = `<div class="list fd-ings">${s.items.map((it, i) => `
          <div class="list-item fd-ing" data-idx="${i}">
            <span class="li-main">
              <span class="li-title">${esc(it.name)}</span>
              <span class="li-sub num" data-sub="${i}">${esc(itemSub(it))}</span>
            </span>
            ${it.per100 ? `<span class="fd-ing-qty">
              <input class="fd-ing-g" type="text" inputmode="decimal" enterkeyhint="done" autocomplete="off" data-idx="${i}" value="${esc(gramsInput(it.grams))}" aria-label="Menge ${esc(it.name)} in Gramm">
              <span class="fd-ing-unit">g</span>
            </span>` : `<span class="fd-ing-fixed small muted num">${it.grams > 0 ? esc(fmt.g(it.grams)) : 'Portion'}</span>`}
            <button type="button" class="icon-btn sm plain fd-ing-del" data-act="del-item" data-idx="${i}" aria-label="${esc(it.name)} entfernen">${icon('x', { size: 18 })}</button>
          </div>`).join('')}</div>`;
      }
      factorsEl.classList.toggle('hidden', !s.items.length);
    }

    function renderSum() {
      if (!s.items.length) {
        sumEl.innerHTML = '';
        return;
      }
      const tot = itemsTotals(s.items);
      const extras = extrasLine(tot);
      sumEl.innerHTML = `
        <div class="fd-dish-sum">
          <div class="fd-dish-sum-head"><span class="fd-sub-title">Summe</span><span class="small muted num">${tot.grams > 0 ? esc(fmt.g(tot.grams)) : ''}${s.factor !== 1 ? ` · ${esc(factorLabel(s.factor))}` : ''}</span></div>
          <div class="fd-live">
            <div class="fd-live-cell kcal"><span class="fd-live-v num">${esc(fmt.int(tot.kcal))}</span><span class="fd-live-l">kcal</span></div>
            <div class="fd-live-cell protein"><span class="fd-live-v num">${esc(fmt.g(tot.protein))}</span><span class="fd-live-l">Protein</span></div>
            <div class="fd-live-cell carbs"><span class="fd-live-v num">${esc(fmt.g(tot.carbs))}</span><span class="fd-live-l">Kohlenh.</span></div>
            <div class="fd-live-cell fat"><span class="fd-live-v num">${esc(fmt.g(tot.fat))}</span><span class="fd-live-l">Fett</span></div>
          </div>
          ${extras ? `<div class="fd-live-ex small muted num">${esc(extras)}</div>` : ''}
        </div>`;
    }

    function starsPickerHTML() {
      return `<div class="fd-rate" role="radiogroup" aria-label="Bewertung">
        ${[1, 2, 3, 4, 5].map((n) => `<button type="button" class="fd-rate-star${n <= s.rating ? ' on' : ''}" role="radio" aria-checked="${n === s.rating}" data-act="rate" data-v="${n}" aria-label="${n} ${n === 1 ? 'Stern' : 'Sterne'}">${icon(n <= s.rating ? 'star-fill' : 'star', { size: 24 })}</button>`).join('')}
      </div>`;
    }

    function photoRowHTML() {
      if (!mediaSupported()) return '';
      return `<div class="fd-opt-row fd-opt-photo">
        <div class="fd-opt-text"><div class="fd-opt-title">Foto</div><div class="small muted">Optional – hilft beim Wiederfinden.</div></div>
        <div class="fd-photo-ctrl">
          ${s.photoId ? `<span class="fd-thumb md" data-photo="${esc(s.photoId)}">${icon('image', { size: 20 })}</span>` : ''}
          <label class="btn sm fd-photo-btn${s.uploading ? ' disabled' : ''}">
            ${s.uploading ? '<span class="spinner"></span>' : icon('camera', { size: 16 })}${s.photoId ? 'Ändern' : 'Foto wählen'}
            <input type="file" accept="image/*" class="fd-photo-input" aria-label="Foto für das Gericht wählen">
          </label>
          ${s.photoId ? `<button type="button" class="icon-btn sm plain" data-act="photo-remove" aria-label="Foto entfernen">${icon('trash', { size: 18 })}</button>` : ''}
        </div>
      </div>`;
    }

    function recipeDetailsHTML() {
      return `
        <div class="fd-opt-row">
          <div class="fd-opt-text"><div class="fd-opt-title">Bewertung</div></div>
          ${starsPickerHTML()}
        </div>
        ${photoRowHTML()}
        <div class="fd-opt-row">
          <div class="fd-opt-text"><div class="fd-opt-title">Schnell-Favorit</div><div class="small muted">Erscheint als großer Button – Eintragen mit einem Tipp.</div></div>
          <button type="button" class="switch" role="switch" aria-checked="${s.quick}" data-act="toggle-quick" aria-label="Schnell-Favorit"></button>
        </div>`;
    }

    function renderOpts() {
      let html = '';
      if (mode === 'recipe') {
        html = recipeDetailsHTML();
      } else if (mode === 'cook') {
        html = `
          <div class="fd-opt-row">
            <div class="fd-opt-text"><div class="fd-opt-title">Bewertung</div></div>
            ${starsPickerHTML()}
          </div>
          <div class="fd-opt-row">
            <div class="fd-opt-text"><div class="fd-opt-title">Änderungen merken</div><div class="small muted">Zutaten und Name in Meine Gerichte übernehmen${s.factor !== 1 ? ' (als 1×-Menge)' : ''}.</div></div>
            <button type="button" class="switch" role="switch" aria-checked="${s.updateRecipe}" data-act="toggle-update" aria-label="Änderungen in Meine Gerichte übernehmen"></button>
          </div>`;
      } else if (mode === 'edit' && linked) {
        html = `
          <div class="fd-opt-row">
            <div class="fd-opt-text"><div class="fd-opt-title">Auch in Meine Gerichte ändern</div><div class="small muted">„${esc(linked.name)}“ bekommt die neuen Zutaten${s.factor !== 1 ? ' (als 1×-Menge)' : ''}.</div></div>
            <button type="button" class="switch" role="switch" aria-checked="${s.updateRecipe}" data-act="toggle-update" aria-label="Auch in Meine Gerichte ändern"></button>
          </div>`;
      } else if (showRecipeOpts) {
        html = `
          <div class="fd-opt-row">
            <div class="fd-opt-text"><div class="fd-opt-title">In „Meine Gerichte“ merken</div><div class="small muted">Beim nächsten Mal schlägt die App es dir vor.</div></div>
            <button type="button" class="switch" role="switch" aria-checked="${s.remember}" data-act="toggle-remember" aria-label="In Meine Gerichte merken"></button>
          </div>
          ${s.remember ? recipeDetailsHTML() : ''}`;
      }
      optsEl.innerHTML = html ? `<div class="card fd-opts">${html}</div>` : '';
      hydratePhotos(optsEl);
    }

    function applyFactor(f) {
      s.factor = f;
      s.items.forEach((it) => {
        if (it.per100) it.grams = r1(it.base * f);
        compute(it);
      });
      factorsEl.querySelectorAll('[data-f]').forEach((b) => {
        const active = Number(b.dataset.f) === f;
        b.classList.toggle('active', active);
        b.setAttribute('aria-checked', String(active));
      });
      renderItems();
      renderSum();
      if (mode === 'cook' || (mode === 'edit' && linked)) renderOpts();
    }

    function addItem(cand, grams) {
      const it = itemFromCand(cand, grams);
      s.items.push({ ...it, base: r1(it.grams / s.factor), fixedBase: null });
      renderItems();
      renderSum();
    }

    function openPicker() {
      openIngredientPicker({
        onPick: (cand, grams) => {
          if (disposed) return;
          addItem(cand, grams);
        }
      });
    }

    async function handlePhoto(file) {
      if (!file) return;
      s.uploading = true;
      renderOpts();
      try {
        const id = await putImage(file, { maxSize: 1024, quality: 0.8 });
        pending.add(id);
        s.photoId = id;
      } catch (e) {
        toast((e && e.message) || 'Das Foto konnte nicht gespeichert werden.', { type: 'error' });
      }
      s.uploading = false;
      renderOpts();
    }

    function finalName() {
      const n = String(nameInput.value || '').trim().slice(0, 80);
      if (n) return n;
      if (!s.items.length) return '';
      return s.items.length === 1 ? s.items[0].name : `${s.items[0].name} & ${s.items.length - 1} weitere`;
    }

    function finishPhotos(keepId, oldId) {
      saved = true;
      pending.forEach((id) => { if (id !== keepId) deleteImage(id).catch(() => {}); });
      if (oldId && oldId !== keepId) deleteImage(oldId).catch(() => {});
    }

    function save() {
      const typed = String(nameInput.value || '').trim();
      const needsName = mode === 'recipe' || (showRecipeOpts && s.remember);
      if (!s.items.length) {
        haptic(30);
        toast('Füge mindestens eine Zutat hinzu.', { type: 'error' });
        return;
      }
      if (needsName && !typed) {
        haptic(30);
        nameInput.classList.add('invalid');
        try { nameInput.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) { /* ignorieren */ }
        toast('Gib dem Gericht einen Namen.', { type: 'error' });
        return;
      }
      if (s.uploading) {
        toast('Foto wird noch gespeichert …');
        return;
      }
      const name = finalName();
      // Werte sind nach jeder Änderung schon berechnet – unveränderte Zutaten behalten ihre exakten Werte.
      const current = s.items.map((it) => cleanItem(it));
      const baseItems = s.factor === 1 ? current : s.items.map((it) => {
        const copy = { ...it };
        if (copy.per100) copy.grams = copy.base;
        const keep = s.factor;
        s.factor = 1;
        compute(copy);
        s.factor = keep;
        return cleanItem(copy);
      });
      const recipeData = { name, items: baseItems, rating: s.rating, photoId: s.photoId || '', quick: s.quick };

      if (mode === 'recipe') {
        if (recipe && store.get('recipes', recipe.id)) {
          const old = store.get('recipes', recipe.id);
          store.update('recipes', recipe.id, recipeData);
          finishPhotos(s.photoId, old.photoId || '');
          toast(`„${name}“ gespeichert`, { type: 'success' });
        } else {
          store.add('recipes', { ...recipeData, note: '', timesCooked: 0, lastCooked: '' });
          finishPhotos(s.photoId, '');
          toast(s.quick ? `„${name}“ ist jetzt Schnell-Favorit` : `„${name}“ in Meine Gerichte gespeichert`, { type: 'success' });
        }
        haptic();
        sheet.close();
        return;
      }

      if (mode === 'cook' && recipe) {
        const cur = store.get('recipes', recipe.id);
        if (cur) {
          const patch = { rating: s.rating };
          if (s.updateRecipe) Object.assign(patch, { name, items: baseItems });
          finishPhotos(cur.photoId || '', '');
          logRecipe(cur, current, { meal: s.meal, date, name, onAdded: opts.onAdded, updateRecipe: patch });
        } else {
          saved = true;
          const added = store.add('foodLog', dishEntry({ name, items: current, meal: s.meal, date }));
          revealMeal(date, s.meal);
          undoToast(`„${added.name}“ eingetragen · ${fmt.kcal(added.kcal)}`, [added]);
          if (typeof opts.onAdded === 'function') opts.onAdded(added);
        }
        sheet.close();
        return;
      }

      if (mode === 'edit') {
        const cur = store.get('foodLog', entry.id);
        if (!cur) {
          sheet.close();
          return;
        }
        const f = dishFields(current);
        const patch = {
          name, meal: s.meal, items: f.items, grams: f.grams,
          kcal: f.kcal, protein: f.protein, carbs: f.carbs, fat: f.fat,
          sugar: f.sugar, fiber: f.fiber, salt: f.salt, per100: f.per100, source: 'dish'
        };
        if (linked && s.updateRecipe && store.get('recipes', linked.id)) {
          store.update('recipes', linked.id, { name, items: baseItems });
        } else if (!linked && s.remember) {
          const r = store.add('recipes', { ...recipeData, note: '', timesCooked: 1, lastCooked: cur.date });
          patch.recipeId = r.id;
        }
        finishPhotos(s.remember ? s.photoId : '', '');
        store.update('foodLog', entry.id, patch);
        haptic();
        sheet.close();
        return;
      }

      // new / photo
      let recipeId = null;
      if (s.remember) {
        const r = store.add('recipes', { ...recipeData, note: '', timesCooked: 1, lastCooked: date });
        recipeId = r.id;
      }
      finishPhotos(s.remember ? s.photoId : '', '');
      const added = store.add('foodLog', dishEntry({ name, items: current, meal: s.meal, date, recipeId }));
      haptic();
      revealMeal(date, s.meal);
      toast(`„${added.name}“ eingetragen · ${fmt.kcal(added.kcal)}`, {
        actionText: 'Rückgängig',
        onAction: () => {
          store.remove('foodLog', added.id);
          if (recipeId) {
            const r = store.remove('recipes', recipeId);
            if (r && r.photoId) deleteImage(r.photoId).catch(() => {});
          }
        }
      });
      if (typeof opts.onAdded === 'function') opts.onAdded(added);
      sheet.close();
    }

    renderItems();
    renderSum();
    renderOpts();

    on(el, 'click', '[data-act]', async (e, btn) => {
      const act = btn.dataset.act;
      if (act === 'add-item') openPicker();
      else if (act === 'del-item') {
        const i = Number(btn.dataset.idx);
        if (s.items[i]) {
          s.items.splice(i, 1);
          haptic();
          renderItems();
          renderSum();
        }
      } else if (act === 'factor') {
        const f = Number(btn.dataset.f);
        if (FACTORS.includes(f) && f !== s.factor) {
          haptic();
          applyFactor(f);
        }
      } else if (act === 'meal') {
        s.meal = btn.dataset.meal;
        setSegActive(el.querySelector('.fd-dish-meals'), 'meal', s.meal);
        haptic();
      } else if (act === 'toggle-remember') {
        s.remember = !s.remember;
        haptic();
        renderOpts();
      } else if (act === 'toggle-quick') {
        s.quick = !s.quick;
        btn.setAttribute('aria-checked', String(s.quick));
        haptic();
      } else if (act === 'toggle-update') {
        s.updateRecipe = !s.updateRecipe;
        btn.setAttribute('aria-checked', String(s.updateRecipe));
        haptic();
      } else if (act === 'rate') {
        const v = Number(btn.dataset.v);
        s.rating = v === s.rating ? v - 1 : v;
        haptic();
        renderOpts();
      } else if (act === 'photo-remove') {
        s.photoId = '';
        haptic();
        renderOpts();
      } else if (act === 'save') {
        save();
      } else if (act === 'delete') {
        if (mode === 'edit') {
          sheet.close();
          deleteEntry(entry);
        } else if (mode === 'recipe' && recipe) {
          const ok = await confirmDialog({
            title: 'Gericht löschen?',
            message: `„${recipe.name}“ wird aus Meine Gerichte entfernt. Bereits eingetragene Mahlzeiten bleiben erhalten.`,
            confirmText: 'Löschen',
            danger: true
          });
          if (!ok) return;
          sheet.close();
          const cur = store.get('recipes', recipe.id);
          if (cur) deleteRecipe(cur);
        }
      }
    });

    el.addEventListener('input', (e) => {
      const t = e.target;
      if (t === nameInput) {
        nameInput.classList.remove('invalid');
        return;
      }
      if (!(t instanceof HTMLInputElement) || !t.classList.contains('fd-ing-g')) return;
      const i = Number(t.dataset.idx);
      const it = s.items[i];
      if (!it) return;
      const g = fmt.parse(t.value);
      const ok = g !== null && g > 0 && g <= MAX_GRAMS;
      t.classList.toggle('invalid', !ok && t.value.trim() !== '');
      if (!ok) return;
      it.grams = r1(g);
      it.base = r1(g / s.factor);
      compute(it);
      const sub = itemsEl.querySelector(`[data-sub="${i}"]`);
      if (sub) sub.textContent = itemSub(it);
      renderSum();
    });

    el.addEventListener('keydown', (e) => {
      const t = e.target;
      if (e.key !== 'Enter' || e.isComposing) return;
      if (t === nameInput || (t instanceof HTMLInputElement && t.classList.contains('fd-ing-g'))) {
        e.preventDefault();
        t.blur();
      }
    });

    el.addEventListener('change', (e) => {
      const t = e.target;
      if (t instanceof HTMLInputElement && t.classList.contains('fd-photo-input')) {
        const file = t.files && t.files[0];
        t.value = '';
        handlePhoto(file);
      }
    });

    return sheet;
  }

  // ---------- Zutaten-Auswahl (für Gerichte) ----------

  function createOnline(onChange) {
    const o = { status: 'idle', items: [], error: '', query: '', showAll: false };
    let ctrl = null;
    let closed = false;
    return {
      get state() { return o; },
      async run(q) {
        if (q.length < 2) return;
        if (ctrl) ctrl.abort();
        const my = new AbortController();
        ctrl = my;
        Object.assign(o, { status: 'loading', items: [], error: '', query: q, showAll: false });
        onChange();
        try {
          const items = await searchOnline(q, { signal: my.signal, limit: 25 });
          if (closed || ctrl !== my) return;
          Object.assign(o, { status: 'done', items: Array.isArray(items) ? items : [], error: '', query: q });
        } catch (e) {
          if (closed || ctrl !== my) return;
          if (e && (e.code === 'aborted' || e.name === 'AbortError')) {
            Object.assign(o, { status: 'idle', items: [], error: '', query: '' });
          } else {
            Object.assign(o, { status: 'error', items: [], error: (e && e.message) || 'Unbekannter Fehler.', query: q });
          }
        }
        if (ctrl === my) ctrl = null;
        onChange();
      },
      cancel() {
        if (ctrl) ctrl.abort();
        ctrl = null;
      },
      resetIfStale(q) {
        if (o.query && o.query !== q) {
          if (ctrl) ctrl.abort();
          ctrl = null;
          Object.assign(o, { status: 'idle', items: [], error: '', query: '', showAll: false });
        }
      },
      close() {
        closed = true;
        if (ctrl) ctrl.abort();
        ctrl = null;
      }
    };
  }

  function rowHTML(cand, lastGrams, cands, { quickLabel = 'direkt hinzufügen' } = {}) {
    cands.set(cand.key, cand);
    let qty;
    let n;
    let sub;
    if (cand.kind === 'quick') {
      qty = 'Schnell-Eintrag';
      n = cand.quick;
    } else if (cand.kind === 'dish') {
      const e = cand.entry;
      qty = `Gericht · ${plural(e.items.length, 'Zutat', 'Zutaten')}`;
      n = { kcal: e.kcal, protein: e.protein };
    } else {
      const g = defaultGrams(cand, lastGrams);
      qty = fmt.g(g);
      n = calcNutrition(cand.per100, g);
    }
    sub = [cand.brand, qty, fmt.kcal(n.kcal), protTxt(n.protein)].filter(Boolean).map(esc).join(' · ');
    return `<div class="list-item fd-row">
      ${cand.kind === 'dish' ? `<span class="fd-row-ico">${icon('chef-hat', { size: 16 })}</span>` : ''}
      <button type="button" class="fd-row-main" data-act="pick" data-key="${esc(cand.key)}">
        <span class="li-main">
          <span class="li-title">${esc(cand.name)}</span>
          <span class="li-sub">${sub}</span>
        </span>
      </button>
      <button type="button" class="icon-btn sm fd-row-add" data-act="quick-add" data-key="${esc(cand.key)}" aria-label="${esc(cand.name)}, ${esc(qty)} ${esc(quickLabel)}">${icon('plus', { size: 18 })}</button>
    </div>`;
  }

  function smallEmpty(ico, title, text, btn = '') {
    return `<div class="empty fd-small-empty">
      <div class="empty-icon">${icon(ico)}</div>
      <div class="empty-title">${esc(title)}</div>
      <div class="empty-text">${esc(text)}</div>
      ${btn}
    </div>`;
  }

  function onlineHTML(online, q, isCode, lastGrams, cands) {
    const o = online.state;
    if (isCode) {
      return `<button type="button" class="btn block fd-online-btn" data-act="lookup-code">${icon('barcode', { size: 18 })}Barcode ${esc(q)} nachschlagen</button>`;
    }
    if (q.length < 2) return '';
    if (o.query !== q || o.status === 'idle') {
      return `<button type="button" class="btn block fd-online-btn" data-act="online">${icon('search', { size: 18 })}Online suchen (Open Food Facts)</button>`;
    }
    if (o.status === 'loading') {
      return `<div class="fd-online-state"><span class="spinner"></span><span class="grow">Suche bei Open Food Facts …</span>
        <button type="button" class="btn sm ghost" data-act="online-cancel">Abbrechen</button></div>`;
    }
    if (o.status === 'error') {
      return `<div class="card pad fd-online-error">
        <span class="fd-online-error-ico">${icon('alert', { size: 20 })}</span>
        <div class="grow"><div class="bold">Online-Suche fehlgeschlagen</div><div class="small muted">${esc(o.error)}</div></div>
        <button type="button" class="btn sm" data-act="online">Nochmal</button>
      </div>`;
    }
    const diet = dietSetting();
    const fitting = o.items.filter((it) => offFitsDiet(it, diet));
    const hidden = o.items.length - fitting.length;
    const shown = o.showAll ? o.items : fitting;
    if (!shown.length) {
      return `<div class="fd-online-state muted">
        <span class="grow small">${hidden ? `Bei Open Food Facts nur ${esc(plural(hidden, 'Treffer', 'Treffer'))} mit Fleisch/Fisch.` : 'Bei Open Food Facts nichts gefunden.'}</span>
        ${hidden ? '<button type="button" class="btn sm" data-act="online-all">Trotzdem zeigen</button>' : '<button type="button" class="btn sm" data-act="manual">Selbst anlegen</button>'}
      </div>`;
    }
    return `<div class="fd-res-head">${icon('external-link', { size: 14 })}Open Food Facts</div>
      <div class="list">${shown.map((it) => rowHTML(candFromOff(it), lastGrams, cands)).join('')}</div>
      ${hidden && !o.showAll ? `<div class="fd-res-foot"><button type="button" class="link small" data-act="online-all">${esc(plural(hidden, 'Treffer', 'Treffer'))} mit Fleisch/Fisch ausgeblendet – zeigen</button></div>` : ''}`;
  }

  function localSearchHTML(q, lastGrams, cands, online) {
    const toks = normalizeText(q).split(' ').filter(Boolean);
    const customs = toks.length
      ? store.all('customFoods').filter((cf) => {
        const hay = ` ${normalizeText(`${cf.name} ${cf.brand || ''} ${cf.barcode || ''}`)}`;
        return toks.every((tok) => hay.includes(tok));
      }).slice(0, 12)
      : [];
    const db = searchFoods(q, { limit: 25, diet: dietSetting() });
    const local = [...customs.map(candFromCustom), ...db.map(candFromDb)];
    const digits = q.replace(/\s/g, '');
    const isCode = /^\d{6,14}$/.test(digits);
    const localHtml = local.length
      ? `<div class="fd-res-head">${icon('list', { size: 14 })}Lokal</div><div class="list">${local.map((c) => rowHTML(c, lastGrams, cands)).join('')}</div>`
      : `<p class="small muted fd-noresult">Nichts in der lokalen Datenbank gefunden${isCode ? '' : ' – probier die Online-Suche'}.</p>`;
    return localHtml + onlineHTML(online, isCode ? digits : q, isCode, lastGrams, cands) +
      `<div class="fd-res-foot"><button type="button" class="link" data-act="manual">Nicht dabei? Selbst anlegen</button></div>`;
  }

  function recipeSuggestions(q, limit = 3) {
    if (normalizeText(q).length < 3) return [];
    return store.all('recipes')
      .map((r) => ({ r, score: recipeMatchScore(q, r.name || '') }))
      .filter((x) => x.score > 0 && Array.isArray(x.r.items) && x.r.items.length)
      .sort((a, b) => b.score - a.score || num(b.r.timesCooked) - num(a.r.timesCooked))
      .slice(0, limit)
      .map((x) => x.r);
  }

  function recipeSuggestHTML(list) {
    if (!list.length) return '';
    return `<div class="fd-res-head">${icon('chef-hat', { size: 14 })}Schon mal gekocht</div>
      <div class="list fd-sugg">${list.map((r) => {
        const tot = recipeTotals(r);
        const line = `Schon mal gekocht${r.rating ? ` – ${starsText(r.rating)}` : ''}${num(r.timesCooked) ? ` · ${fmt.int(r.timesCooked)}×` : ''}`;
        return `<button type="button" class="list-item tappable fd-sugg-row" data-act="recipe-cook" data-id="${esc(r.id)}">
          ${recipeThumbHTML(r)}
          <span class="li-main">
            <span class="li-title">${esc(r.name || 'Gericht')}</span>
            <span class="li-sub">${esc(line)}</span>
          </span>
          <span class="li-end fd-two-line">
            <span class="num fd-strong">${esc(fmt.kcal(tot.kcal))}</span>
            <span class="num fd-p">${esc(protTxt(tot.protein))}</span>
          </span>
        </button>`;
      }).join('')}</div>`;
  }

  function openIngredientPicker({ onPick }) {
    const state = { query: '', count: 0, names: [], cands: new Map() };
    let closed = false;
    const online = createOnline(() => renderResults());

    const body = `
      <div class="fd-add fd-picker">
        <div class="fd-add-top">
          <label class="search">
            ${icon('search')}
            <input type="search" class="fd-q" placeholder="Zutat suchen" enterkeyhint="search" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" aria-label="Zutat suchen">
            <button type="button" class="icon-btn sm plain search-end hidden" data-act="clear" aria-label="Suche leeren">${icon('x', { size: 18 })}</button>
          </label>
          <div class="fd-add-actions">
            <button type="button" class="btn fd-action" data-act="scan">${icon('barcode')}<span>Scannen</span></button>
            <button type="button" class="btn fd-action" data-act="manual">${icon('edit')}<span>Anlegen</span></button>
          </div>
        </div>
        <div class="fd-add-results"></div>
      </div>`;
    const footer = `<div class="fd-tally" aria-live="polite"></div>
      <button type="button" class="btn primary fd-done" data-act="done">Fertig</button>`;
    const sheet = openSheet({
      title: 'Zutat hinzufügen',
      body,
      footer,
      full: true,
      className: 'v-food fd-sheet fd-add-sheet fd-picker-sheet',
      onClose: () => {
        closed = true;
        online.close();
        renderSoon.cancel();
      }
    });
    const el = sheet.el;
    const input = el.querySelector('.fd-q');
    const clearBtn = el.querySelector('[data-act="clear"]');
    const resultsEl = el.querySelector('.fd-add-results');
    const tallyEl = el.querySelector('.fd-tally');

    const picked = (cand, grams) => {
      onPick(cand, grams);
      state.count += 1;
      state.names.push(cand.name);
      renderTally();
    };
    const ctx = () => ({ mode: 'pick', onPick: picked });

    function renderTally() {
      tallyEl.innerHTML = state.count
        ? `<span class="bold">${esc(plural(state.count, 'Zutat', 'Zutaten'))} hinzugefügt</span><span class="small muted">${esc(state.names.slice(-3).join(', '))}</span>`
        : '<span class="small muted">Tippe eine Zutat an, um die Menge zu wählen – oder + für die übliche Menge.</span>';
    }

    function renderResults() {
      if (closed) return;
      state.cands.clear();
      const lastGrams = buildLastGrams();
      const q = state.query.trim();
      if (q) {
        resultsEl.innerHTML = localSearchHTML(q, lastGrams, state.cands, online);
        return;
      }
      const recent = recentCands(30, { ingredients: true });
      const favs = favCands();
      resultsEl.innerHTML = `
        ${favs.length ? `<div class="fd-res-head">${icon('star', { size: 14 })}Favoriten</div><div class="list">${favs.slice(0, 12).map((c) => rowHTML(c, lastGrams, state.cands, { quickLabel: 'übliche Menge übernehmen' })).join('')}</div>` : ''}
        ${recent.length ? `<div class="fd-res-head">${icon('history', { size: 14 })}Zuletzt</div><div class="list">${recent.map((c) => rowHTML(c, lastGrams, state.cands, { quickLabel: 'übliche Menge übernehmen' })).join('')}</div>` : ''}
        ${!favs.length && !recent.length ? smallEmpty('search', 'Zutat suchen', 'Such oben nach einer Zutat – lokal, online oder per Barcode.') : ''}`;
    }
    const renderSoon = debounce(renderResults, 90);

    on(el, 'click', '[data-act]', (e, btn) => {
      const act = btn.dataset.act;
      if (act === 'done') sheet.close();
      else if (act === 'clear') {
        input.value = '';
        state.query = '';
        online.cancel();
        clearBtn.classList.add('hidden');
        renderResults();
      } else if (act === 'pick') {
        const c = state.cands.get(btn.dataset.key);
        if (c) openAmount(c, ctx());
      } else if (act === 'quick-add') {
        let c = state.cands.get(btn.dataset.key);
        if (!c) return;
        const g = defaultGrams(c, buildLastGrams());
        if (c.kind === 'off' || c.kind === 'log') c = ensureCustom(c);
        picked(c, g);
        haptic();
        toast(`${c.name} (${fmt.g(g)}) hinzugefügt`);
      } else if (act === 'online') online.run(state.query.trim());
      else if (act === 'online-cancel') online.cancel();
      else if (act === 'online-all') {
        online.state.showAll = true;
        renderResults();
      } else if (act === 'lookup-code') handleBarcode(state.query.replace(/\s/g, ''), ctx());
      else if (act === 'scan') scanFlow(ctx());
      else if (act === 'manual') {
        const q = state.query.trim();
        const isCode = /^\d{6,14}$/.test(q.replace(/\s/g, ''));
        createThenAmount(isCode ? { barcode: q.replace(/\s/g, '') } : { name: q }, ctx());
      }
    });

    input.addEventListener('input', () => {
      state.query = input.value;
      clearBtn.classList.toggle('hidden', !input.value);
      online.resetIfStale(state.query.trim());
      renderSoon();
    });
    input.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.isComposing) return;
      e.preventDefault();
      renderSoon.flush();
      const q = state.query.trim();
      const digits = q.replace(/\s/g, '');
      if (/^\d{6,14}$/.test(digits)) handleBarcode(digits, ctx());
      else if (q.length >= 2 && !resultsEl.querySelector('[data-act="pick"]')) online.run(q);
      input.blur();
    });

    renderResults();
    renderTally();
    return sheet;
  }

  // ---------- Foto-Schätzung (über die Claude-App, ohne KI in der App) ----------

  function openPhotoEstimate({ meal = mealForNow(), date = st.date, onAdded = null } = {}) {
    const canRead = typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.readText === 'function';
    const body = `
      <div class="fd-photo">
        <ol class="fd-steps">
          <li><span class="fd-step-n">1</span><span>Beschreib kurz, was auf dem Foto ist (optional, macht die Schätzung genauer).</span></li>
          <li><span class="fd-step-n">2</span><span>Tippe auf „Frage kopieren“, öffne die Claude-App, füge die Frage ein und häng dein Foto an.</span></li>
          <li><span class="fd-step-n">3</span><span>Kopiere Claudes Antwort und tippe hier auf „Antwort einfügen“.</span></li>
        </ol>
        <div class="field">
          <label for="fd-photo-desc">Was ist drauf?</label>
          <textarea id="fd-photo-desc" class="textarea fd-photo-desc" rows="2" maxlength="400" placeholder="z. B. Linsen-Bolognese mit Vollkornnudeln, große Portion"></textarea>
        </div>
        <button type="button" class="btn block fd-copy-btn" data-act="copy">${icon('copy', { size: 18 })}Frage kopieren</button>
        <div class="fd-copy-fallback hidden" data-part="fallback">
          <p class="small muted">Kopieren hat nicht geklappt – markiere den Text und kopiere ihn selbst:</p>
          <textarea class="textarea fd-prompt-text" rows="6" readonly aria-label="Frage für Claude"></textarea>
        </div>
        <div class="divider"></div>
        <div class="field">
          <label for="fd-photo-answer">Antwort von Claude</label>
          <textarea id="fd-photo-answer" class="textarea fd-photo-answer" rows="4" placeholder="Antwort hier einfügen"></textarea>
        </div>
        <div class="fd-photo-actions">
          ${canRead ? `<button type="button" class="btn" data-act="paste">${icon('download', { size: 18 })}Antwort einfügen</button>` : ''}
          <button type="button" class="btn primary" data-act="parse">Auswerten</button>
        </div>
        <p class="fd-privacy small muted">${icon('lock', { size: 14 })}<span>Die App sendet nichts – nur was du selbst in der Claude-App abschickst, verlässt dein Handy.</span></p>
      </div>`;
    const sheet = openSheet({
      title: 'Foto schätzen lassen',
      body,
      full: true,
      className: 'v-food fd-sheet fd-photo-sheet'
    });
    const el = sheet.el;
    const descEl = el.querySelector('.fd-photo-desc');
    const answerEl = el.querySelector('.fd-photo-answer');
    const fallbackEl = el.querySelector('[data-part="fallback"]');
    const promptEl = el.querySelector('.fd-prompt-text');
    const copyBtn = el.querySelector('[data-act="copy"]');

    const showFallback = (text) => {
      promptEl.value = text;
      fallbackEl.classList.remove('hidden');
    };

    const evaluate = () => {
      const res = parseEstimate(answerEl.value);
      if (!res) {
        haptic(30);
        toast('Darin habe ich keine Nährwerte gefunden. Kopiere bitte Claudes komplette Antwort.', { type: 'error', duration: 4500 });
        return;
      }
      const items = res.items.map(itemFromEstimate);
      sheet.close();
      openDishEditor({ mode: 'photo', name: res.name, items, meal, date, onAdded });
    };

    on(el, 'click', '[data-act]', async (e, btn) => {
      const act = btn.dataset.act;
      if (act === 'copy') {
        const text = buildEstimatePrompt(descEl.value, dietSetting());
        let ok = false;
        try {
          if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
            await navigator.clipboard.writeText(text);
            ok = true;
          }
        } catch (err) {
          ok = false;
        }
        if (ok) {
          haptic();
          fallbackEl.classList.add('hidden');
          copyBtn.innerHTML = `${icon('check', { size: 18 })}Kopiert – jetzt in Claude einfügen`;
          toast('Frage kopiert');
        } else {
          showFallback(text);
        }
      } else if (act === 'paste') {
        try {
          const text = await navigator.clipboard.readText();
          if (text && text.trim()) {
            answerEl.value = text;
            evaluate();
          } else {
            toast('Die Zwischenablage ist leer. Kopiere zuerst Claudes Antwort.');
          }
        } catch (err) {
          toast('Einfügen nicht erlaubt – füge die Antwort bitte ins Feld ein.');
        }
      } else if (act === 'parse') {
        if (!answerEl.value.trim()) {
          toast('Füge zuerst Claudes Antwort ins Feld ein.');
          return;
        }
        evaluate();
      }
    });
    return sheet;
  }

  // ---------- Hinzufügen-Sheet ----------

  function openAddSheet({ meal = mealForNow(), tab = 'recent' } = {}) {
    if (addSheet) return;
    const date = st.date;
    const state = {
      meal: MEAL_IDS.includes(meal) ? meal : mealForNow(),
      tab: ['recent', 'fav', 'recipes', 'own'].includes(tab) ? tab : 'recent',
      query: '',
      added: [],
      cands: new Map()
    };
    let closed = false;
    const t = todayISO();
    const online = createOnline(() => renderResults());
    const showDrinks = modState.drinks !== false;

    const body = `
      <div class="fd-add">
        <div class="fd-add-top">
          <label class="search">
            ${icon('search')}
            <input type="search" class="fd-q" placeholder="Lebensmittel oder Gericht suchen" enterkeyhint="search" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" aria-label="Lebensmittel oder Gericht suchen">
            <button type="button" class="icon-btn sm plain search-end hidden" data-act="clear" aria-label="Suche leeren">${icon('x', { size: 18 })}</button>
          </label>
          <div class="fd-add-actions">
            <button type="button" class="btn fd-action" data-act="scan">${icon('barcode')}<span>Scannen</span></button>
            <button type="button" class="btn fd-action" data-act="dish">${icon('chef-hat')}<span>Gericht</span></button>
            <button type="button" class="btn fd-action" data-act="photo">${icon('camera')}<span>Foto</span></button>
            ${showDrinks ? `<button type="button" class="btn fd-action" data-act="drink">${icon('wine')}<span>Getränk</span></button>` : ''}
            <button type="button" class="btn fd-action" data-act="quick">${icon('zap')}<span>Schnell</span></button>
          </div>
          <div data-part="quickfavs"></div>
          <div class="fd-add-meal">
            <span class="small muted">Eintragen bei</span>
            ${mealSegHTML(state.meal, 'fd-add-meals')}
          </div>
        </div>
        <div class="fd-add-results"></div>
      </div>`;

    const footer = `<div class="fd-tally" aria-live="polite"></div>
      <button type="button" class="btn primary fd-done" data-act="done">Fertig</button>`;

    const sheet = openSheet({
      title: date === t ? 'Essen hinzufügen' : `Hinzufügen · ${fmtDate(date, 'medium')}`,
      body,
      footer,
      full: true,
      className: 'v-food fd-sheet fd-add-sheet',
      onClose: () => {
        closed = true;
        online.close();
        unsubs.forEach((u) => u());
        renderResultsSoon.cancel();
        if (addSheet === api) addSheet = null;
      }
    });

    const el = sheet.el;
    const input = el.querySelector('.fd-q');
    const clearBtn = el.querySelector('[data-act="clear"]');
    const resultsEl = el.querySelector('.fd-add-results');
    const tallyEl = el.querySelector('.fd-tally');
    const quickEl = el.querySelector('[data-part="quickfavs"]');

    const onAdded = (entry) => {
      if (!entry || !entry.id) return;
      state.added.push(entry.id);
      renderTally();
    };
    const ctxFor = () => ({
      mode: 'add',
      meal: state.meal,
      date,
      onAdded,
      onMeal: (m) => {
        state.meal = m;
        setSegActive(el.querySelector('.fd-add-meals'), 'meal', m);
      }
    });

    function renderTally() {
      const live = state.added.map((id) => store.get('foodLog', id)).filter(Boolean);
      const day = sumEntries(store.byDate('foodLog', date));
      const g = goals();
      const head = live.length
        ? `<span class="bold">${esc(plural(live.length, 'Eintrag', 'Einträge'))} hinzugefügt</span>`
        : `<span class="bold">${esc(date === t ? 'Heute' : fmtDate(date, 'medium'))}</span>`;
      tallyEl.innerHTML = `${head}<span class="small muted num">${esc(fmt.int(day.kcal))} / ${esc(fmt.kcal(g.kcal))} · ${esc(protTxt(day.protein))}</span>`;
    }

    function renderQuickFavs() {
      const quick = quickRecipes();
      quickEl.innerHTML = quick.length
        ? `<div class="chips scroll fd-quick-row" aria-label="Ein-Tipp-Favoriten">
            ${quick.map((r) => `<button type="button" class="chip fd-quick-chip" data-act="quick-fav" data-id="${esc(r.id)}">${esc(r.name || 'Favorit')}<span class="fd-quick-plus">${icon('plus', { size: 16 })}</span></button>`).join('')}
          </div>`
        : '';
    }

    function recipesTabHTML() {
      const all = store.all('recipes').filter((r) => Array.isArray(r.items));
      const hasQuick = all.some((r) => r.quick);
      const head = `<div class="fd-rec-tools">
        <div class="chips scroll fd-rec-sort" role="radiogroup" aria-label="Sortierung">
          ${RECIPE_SORTS.map((s) => `<button type="button" class="chip${s.id === recipeSort ? ' active' : ''}" role="radio" aria-checked="${s.id === recipeSort}" data-act="rec-sort" data-sort="${s.id}">${esc(s.label)}</button>`).join('')}
        </div>
      </div>`;
      if (!all.length) {
        return smallEmpty('chef-hat', 'Noch keine Gerichte', 'Stell ein Gericht aus Zutaten zusammen und merk es dir – dann trägst du es beim nächsten Mal mit wenigen Tipps ein.',
          `<button type="button" class="btn primary" data-act="new-recipe">${icon('plus', { size: 18 })}Gericht anlegen</button>`);
      }
      const rows = sortRecipes(all, recipeSort).map((r) => {
        const tot = recipeTotals(r);
        const meta = recipeMetaText(r);
        return `<div class="list-item fd-rec">
          <button type="button" class="fd-row-main fd-rec-main" data-act="recipe-cook" data-id="${esc(r.id)}">
            ${recipeThumbHTML(r)}
            <span class="li-main">
              <span class="li-title">${r.quick ? `<span class="fd-quick-badge" aria-label="Schnell-Favorit">${icon('zap', { size: 12 })}</span>` : ''}${esc(r.name || 'Gericht')}</span>
              <span class="li-sub">${starsHTML(r.rating)}${r.rating && meta ? ' · ' : ''}${esc(meta || (r.rating ? '' : 'Noch nicht gekocht'))}</span>
              <span class="li-sub num">${esc(fmt.kcal(tot.kcal))} · ${esc(protTxt(tot.protein))} · ${esc(plural(r.items.length, 'Zutat', 'Zutaten'))}</span>
            </span>
          </button>
          <button type="button" class="icon-btn sm plain" data-act="recipe-menu" data-id="${esc(r.id)}" aria-label="Optionen für ${esc(r.name || 'Gericht')}">${icon('more', { size: 18 })}</button>
        </div>`;
      }).join('');
      return `${head}<div class="list fd-recs">${rows}</div>
        <button type="button" class="btn block fd-own-new" data-act="new-recipe">${icon('plus', { size: 18 })}Neues Gericht anlegen</button>
        ${hasQuick ? '' : '<p class="small muted fd-hint">Tipp: Lege deinen Shake einmal als Gericht an und markiere ihn als Schnell-Favorit – dann trägst du ihn mit einem Tipp ein.</p>'}`;
    }

    function tabHTML(lastGrams) {
      const tabs = `<div class="segmented sm fd-tabs" role="tablist" aria-label="Liste">${[['recent', 'Zuletzt'], ['fav', 'Favoriten'], ['recipes', 'Gerichte'], ['own', 'Eigene']].map(([id, l]) => `
        <button type="button" role="tab" aria-selected="${state.tab === id}" class="${state.tab === id ? 'active' : ''}" data-act="tab" data-tab="${id}">${l}</button>`).join('')}</div>`;
      let list;
      if (state.tab === 'recent') {
        const items = recentCands(30);
        list = items.length
          ? `<div class="list">${items.map((c) => rowHTML(c, lastGrams, state.cands)).join('')}</div>`
          : smallEmpty('history', 'Noch nichts gegessen', 'Such oben nach einem Lebensmittel oder scanne einen Barcode. Was du einträgst, landet hier für den schnellen Zugriff.');
      } else if (state.tab === 'fav') {
        const items = favCands();
        list = items.length
          ? `<div class="list">${items.map((c) => rowHTML(c, lastGrams, state.cands)).join('')}</div>`
          : smallEmpty('star', 'Noch keine Favoriten', 'Tippe beim Hinzufügen auf den Stern, um ein Lebensmittel hier zu sammeln.');
      } else if (state.tab === 'recipes') {
        list = recipesTabHTML();
      } else {
        const items = ownCands();
        list = items.length
          ? `<div class="list">${items.map((c) => rowHTML(c, lastGrams, state.cands)).join('')}</div>
             <button type="button" class="btn block fd-own-new" data-act="manual">${icon('plus', { size: 18 })}Neues Lebensmittel anlegen</button>`
          : smallEmpty('note', 'Keine eigenen Lebensmittel', 'Leg Produkte selbst an oder scanne einen Barcode – sie werden hier gespeichert.',
            `<button type="button" class="btn primary" data-act="manual">${icon('plus', { size: 18 })}Lebensmittel anlegen</button>`);
      }
      return tabs + list;
    }

    function renderResults() {
      if (closed) return;
      state.cands.clear();
      const lastGrams = buildLastGrams();
      const q = state.query.trim();
      resultsEl.innerHTML = q
        ? recipeSuggestHTML(recipeSuggestions(q)) + localSearchHTML(q, lastGrams, state.cands, online)
        : tabHTML(lastGrams);
      hydratePhotos(resultsEl);
    }
    const renderResultsSoon = debounce(renderResults, 90);

    function quickAdd(cand) {
      if (cand.kind === 'dish') {
        const e = cand.entry;
        if (cand.recipe && store.get('recipes', cand.recipe.id)) {
          logRecipe(store.get('recipes', cand.recipe.id), e.items.map(normItem), { meal: state.meal, date, name: e.name, onAdded });
        } else {
          const entry = store.add('foodLog', dishEntry({ name: e.name, items: e.items.map(normItem), meal: state.meal, date }));
          haptic();
          revealMeal(date, state.meal);
          undoToast(`„${entry.name}“ → ${mealInfo(state.meal).short}`, [entry]);
          onAdded(entry);
        }
        return;
      }
      let c = cand;
      if (c.kind === 'off' || c.kind === 'log') c = ensureCustom(c);
      const g = c.kind === 'quick' ? 0 : defaultGrams(cand, buildLastGrams());
      const entry = store.add('foodLog', makeEntry(c, g, state.meal, date));
      haptic();
      revealMeal(date, state.meal);
      undoToast(`„${entry.name}“${g ? ` (${fmt.g(g)})` : ''} → ${mealInfo(state.meal).short}`, [entry]);
      onAdded(entry);
    }

    on(el, 'click', '[data-act]', async (e, btn) => {
      const act = btn.dataset.act;
      if (act === 'done') {
        sheet.close();
      } else if (act === 'clear') {
        input.value = '';
        state.query = '';
        online.cancel();
        clearBtn.classList.add('hidden');
        renderResults();
      } else if (act === 'tab') {
        state.tab = btn.dataset.tab;
        haptic();
        renderResults();
      } else if (act === 'meal') {
        state.meal = btn.dataset.meal;
        setSegActive(el.querySelector('.fd-add-meals'), 'meal', state.meal);
        haptic();
      } else if (act === 'pick') {
        const c = state.cands.get(btn.dataset.key);
        if (!c) return;
        if (c.kind === 'quick') {
          quickForm({ prefill: { name: c.name, ...c.quick }, meal: state.meal, date, onAdded });
        } else if (c.kind === 'dish') {
          logAgain(c.entry, { date, meal: state.meal, onAdded });
        } else {
          openAmount(c, ctxFor());
        }
      } else if (act === 'quick-add') {
        const c = state.cands.get(btn.dataset.key);
        if (c) quickAdd(c);
      } else if (act === 'online') {
        online.run(state.query.trim());
      } else if (act === 'online-cancel') {
        online.cancel();
      } else if (act === 'online-all') {
        online.state.showAll = true;
        renderResults();
      } else if (act === 'lookup-code') {
        handleBarcode(state.query.replace(/\s/g, ''), ctxFor());
      } else if (act === 'scan') {
        scanFlow(ctxFor());
      } else if (act === 'manual') {
        const q = state.query.trim();
        const isCode = /^\d{6,14}$/.test(q.replace(/\s/g, ''));
        createThenAmount(isCode ? { barcode: q.replace(/\s/g, '') } : { name: q }, ctxFor());
      } else if (act === 'quick') {
        quickForm({ meal: state.meal, date, onAdded });
      } else if (act === 'dish') {
        const q = state.query.trim();
        openDishEditor({ mode: 'new', name: /^\d+$/.test(q) ? '' : q, meal: state.meal, date, onAdded });
      } else if (act === 'photo') {
        openPhotoEstimate({ meal: state.meal, date, onAdded });
      } else if (act === 'drink') {
        const m = await loadMod('drinks');
        if (closed || disposed) return;
        if (!m || typeof m.openDrinkSheet !== 'function') {
          toast('Getränke sind gerade nicht verfügbar.');
          return;
        }
        try {
          const entry = await m.openDrinkSheet(date, { meal: state.meal });
          if (entry && entry.id) onAdded(entry);
        } catch (err) {
          toast('Getränk konnte nicht eingetragen werden.', { type: 'error' });
        }
      } else if (act === 'quick-fav') {
        openQuickFav(btn.dataset.id, { date, meal: state.meal, onAdded });
      } else if (act === 'recipe-cook') {
        const r = store.get('recipes', btn.dataset.id);
        if (r) openDishEditor({ mode: 'cook', recipe: r, meal: state.meal, date, onAdded });
      } else if (act === 'recipe-menu') {
        const r = store.get('recipes', btn.dataset.id);
        if (r) recipeMenu(r, { meal: state.meal, date, onAdded });
      } else if (act === 'rec-sort') {
        recipeSort = btn.dataset.sort;
        haptic();
        renderResults();
      } else if (act === 'new-recipe') {
        openDishEditor({ mode: 'recipe' });
      }
    });

    input.addEventListener('input', () => {
      state.query = input.value;
      clearBtn.classList.toggle('hidden', !input.value);
      online.resetIfStale(state.query.trim());
      renderResultsSoon();
    });
    input.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.isComposing) return;
      e.preventDefault();
      renderResultsSoon.flush();
      const q = state.query.trim();
      const digits = q.replace(/\s/g, '');
      if (/^\d{6,14}$/.test(digits)) {
        handleBarcode(digits, ctxFor());
      } else if (q.length >= 2 && !resultsEl.querySelector('[data-act="pick"], [data-act="recipe-cook"]')) {
        online.run(q);
      }
      input.blur();
    });

    const unsubs = [
      store.subscribe('foodLog', () => {
        renderTally();
        if (!state.query.trim() && state.tab === 'recent') renderResultsSoon();
      }),
      store.subscribe('favorites', () => { if (!state.query.trim() && state.tab === 'fav') renderResultsSoon(); }),
      store.subscribe('customFoods', () => renderResultsSoon()),
      store.subscribe('recipes', () => {
        renderQuickFavs();
        if (state.query.trim() || state.tab === 'recipes' || state.tab === 'recent') renderResultsSoon();
      })
    ];

    const api = { sheet };
    addSheet = api;
    renderQuickFavs();
    renderResults();
    renderTally();
  }

  // ---------- Events ----------

  offs.push(on(root, 'click', '[data-act]', (e, el) => {
    // Klicks in eingebundenen Agent-6-Modulen (Karten, Statistik, Vorrat) behandeln diese selbst.
    if (el.closest('[data-slot]')) return;
    const act = el.dataset.act;
    switch (act) {
      case 'tab': haptic(); setTab(el.dataset.tab); break;
      case 'prev-day': haptic(); setDate(addDays(st.date, -1)); break;
      case 'next-day': haptic(); setDate(addDays(st.date, 1)); break;
      case 'today': setDate(todayISO()); break;
      case 'pick-date':
        if (finePointer() && typeof el.showPicker === 'function') {
          try { el.showPicker(); } catch (err) { /* Browser öffnet selbst */ }
        }
        break;
      case 'day-menu': dayMenu(); break;
      case 'meal-menu': mealMenu(el.dataset.meal); break;
      case 'toggle-meal': toggleMeal(el); break;
      case 'toggle-dish': toggleDish(el); break;
      case 'dish-remember': rememberDishEntry(el.dataset.id); break;
      case 'add': openAddSheet({ meal: el.dataset.meal || mealForNow() }); break;
      case 'edit': editEntry(el.dataset.id); break;
      case 'repeat-prev': copyFrom(addDays(st.date, -1)); break;
      case 'copy-day': chooseSourceDay(null); break;
      case 'idea': logIdea(el.dataset.idea); break;
      case 'all-ideas': openIdeasSheet(); break;
      case 'quick-fav': openQuickFav(el.dataset.id, { date: st.date, meal: mealForNow() }); break;
      case 'quick-setup': openDishEditor({ mode: 'recipe', quick: true }); break;
      case 'quick-hint-hide':
        store.setSetting('foodQuickHintHidden', true);
        toast('Hinweis ausgeblendet. Schnell-Favoriten findest du unter „Gerichte“ beim Hinzufügen.');
        break;
      case 'booster': {
        const food = findFood(el.dataset.food);
        if (food) openAmount(candFromDb(food), { mode: 'add', grams: Number(el.dataset.g) || 100, meal: mealForNow(), date: st.date });
        break;
      }
      case 'range':
        if (el.dataset.range !== st.range) {
          st.range = el.dataset.range;
          haptic();
          syncUrl();
          renderLegacyStats();
        }
        break;
      case 'prev-period': haptic(); shiftPeriod(-1); break;
      case 'next-period': if (!el.disabled) { haptic(); shiftPeriod(1); } break;
      case 'open-day': openDay(el.dataset.date); break;
      case 'top-add': {
        const item = topList[Number(el.dataset.idx)];
        if (item) logAgain(item.last, { date: todayISO(), meal: mealOf(item.last) });
        break;
      }
      default: break;
    }
  }));

  offs.push(on(root, 'change', '.fd-date-input', (e, el) => {
    if (isValidISO(el.value)) setDate(el.value);
  }));

  offs.push(store.subscribe('foodLog', scheduleRefresh));
  offs.push(store.subscribe('settings', scheduleRefresh));
  offs.push(store.subscribe('recipes', scheduleRefresh));

  // ---------- Start ----------

  render();
  syncUrl();

  // Module vorladen: Fehlt der Vorrat, verschwindet das Segment.
  Promise.all(Object.keys(MOD_LOADERS).map(loadMod)).then(() => {
    if (disposed) return;
    if (modState.pantry === false) {
      const seg = root.querySelector('.fd-seg');
      if (seg) seg.outerHTML = segHTML();
    }
  });

  if (st.tab === 'today' && params.get('add')) {
    const m = params.get('meal');
    openAddSheet({ meal: MEAL_IDS.includes(m) ? m : mealForNow() });
  }

  return () => {
    disposed = true;
    offs.forEach((off) => { try { off(); } catch (e) { /* ignorieren */ } });
    unmountSubs();
    if (addSheet) addSheet.sheet.close();
  };
}
