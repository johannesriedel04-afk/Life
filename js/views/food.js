// Ernährung: Segmente „Heute | Statistik | Vorrat“.
// Heute: Kalorien-Ring & Makros, ein aufklappbarer Tag mit den vier Mahlzeiten, Gerichte mit Zutaten,
// „Meine Gerichte“, Favoriten (Stern), Vorschläge, Getränke- & Supplement-Karte.
// Ein Gericht (Idee, eigenes Gericht, Favorit) öffnet immer dieselbe Ansicht: openDish → openDishEditor('cook').
// Statistik/Vorrat/Karten liegen in food-*.js (dynamisch geladen; fehlt eins, wird der Bereich ausgeblendet).
import { store } from '../core/store.js';
import { setupReorder } from '../core/reorder.js';
import {
  esc, on, openSheet, confirmDialog, toast, formSheet, actionSheet, fmt, debounce, haptic, buildHash
} from '../core/ui.js';
import { icon } from '../core/icons.js';
import { ring, progress } from '../core/charts.js';
import {
  todayISO, addDays, fmtDate, weekdayShort, weekdayLong, isValidISO, nowTime, timeToMin
} from '../core/date.js';
import { resolveGoals } from '../core/goals.js';
import { putImage, getImageURL, deleteImage, mediaSupported } from '../core/media.js';
import {
  searchFoods, findFood, calcNutrition, ideasFor, findIdea, normalizeText, fitsDiet, sumNutrition, per100From
} from '../data/foods.js';
import { lookupBarcode, searchOnline } from '../services/foodapi.js';
import { scanBarcode, normalizeBarcode } from '../services/scanner.js';
import { inStock, takeForDish, giveBack } from '../services/pantry.js';
import { openBuySheet } from '../components/buysheet.js';
import { lastLogged, lastLoggedText } from './food-drinks.js';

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
  { id: 'plan', label: 'Woche' },
  { id: 'stats', label: 'Statistik' },
  { id: 'pantry', label: 'Vorrat' }
];

const RECIPE_SORTS = [
  { id: 'recent', label: 'Zuletzt' },
  { id: 'rating', label: 'Beste' },
  { id: 'count', label: 'Oft' },
  { id: 'name', label: 'A–Z' }
];

const FACTORS = [0.5, 1, 1.5, 2];
const DAY_IDEAS = 6;          // Vorschläge auf der Tagesansicht
const QUICK_MINUTES = 15;
const MUCH_PROTEIN = 30;      // g pro Gericht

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
const DAY_FOLD = 'day';       // Klappzustand der Tageszeile, liegt neben den Mahlzeiten unter OPEN_KEY
const STOPWORDS = new Set(['mit', 'und', 'ohne', 'der', 'die', 'das', 'den', 'dem', 'ein', 'eine', 'vom', 'von', 'auf', 'aus', 'in', 'im', 'a', 'la', 'al']);

// Agent-6-Module (Statistik, Getränke, Supplements, Vorrat): lazy & fehlertolerant.
const MOD_LOADERS = {
  stats: () => import('./food-stats.js'),
  drinks: () => import('./food-drinks.js'),
  supps: () => import('./food-supps.js'),
  pantry: () => import('./food-pantry.js'),
  plan: () => import('./food-plan.js')
};
const MOD_CHECK = {
  stats: (m) => typeof m.mount === 'function',
  drinks: (m) => typeof m.mountDrinksCard === 'function',
  supps: (m) => typeof m.mountSuppsCard === 'function',
  pantry: (m) => typeof m.mount === 'function',
  plan: (m) => typeof m.mount === 'function'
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

/** Online gefundenes Produkt passt zur Ernährungsweise? '' = unbekannt → zeigen. */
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

/** Goldener Stern vor dem Namen eines Favoriten-Gerichts. */
function favBadgeHTML(active) {
  return active ? `<span class="fd-fav-badge" role="img" aria-label="Favorit">${icon('star-fill', { size: 14 })}</span>` : '';
}

/** Favorit (Stern) und Schnellauswahl (Knopf zum Eintragen, Feld quick) sind unabhängig.
 *  In V3.2 war beides ein Feld: Gerichte von damals ohne fav gelten weiter als Favorit, bis man es ändert. */
function dishFav(r) {
  return Boolean(r && (r.fav === undefined ? r.quick : r.fav));
}

function dishBadgesHTML(fav, quick) {
  return `${favBadgeHTML(fav)}${quick ? `<span class="fd-quick-badge" role="img" aria-label="Schnellauswahl">${icon('zap', { size: 14 })}</span>` : ''}`;
}

/** Stern-Knopf (Lebensmittel und Gerichte) auf den aktuellen Stand setzen. */
function setFavBtn(btn, active) {
  btn.classList.toggle('active', active);
  btn.setAttribute('aria-pressed', String(active));
  btn.innerHTML = icon(active ? 'star-fill' : 'star');
}

function favToast(active) {
  toast(active ? 'Zu Favoriten hinzugefügt' : 'Aus Favoriten entfernt');
}

function mealSegHTML(selected, cls = '') {
  return `<div class="segmented sm fd-meal-seg ${cls}" role="radiogroup" aria-label="Mahlzeit">${MEALS.map((m) => `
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
    onAction: () => list.forEach((e) => dropEntry(e.id))
  });
}

// ---------- Vorrat ----------
// Wer ein Gericht einträgt, hat es gekocht: Die Zutaten gehen aus dem Vorrat. foodLog.used merkt sich, was genommen wurde.

const canTake = (date) => date <= todayISO() && date >= addDays(todayISO(), -2);

/** Zutaten eines eingetragenen Gerichts verbrauchen → Hinweis für die Meldung ('' = nichts genommen) */
function cook(entry, take = true) {
  if (!take || !isDish(entry) || !canTake(entry.date)) return '';
  const used = takeForDish(entry.items);
  if (!used.length) return '';
  store.update('foodLog', entry.id, { used });
  const n = new Set(used.map((u) => u.n)).size;
  return ` · ${plural(n, 'Zutat', 'Zutaten')} aus dem Vorrat`;
}

/** Eintrag löschen; was er aus dem Vorrat genommen hat, kommt zurück. */
function dropEntry(id) {
  const removed = store.remove('foodLog', id);
  if (removed && removed.used && canTake(removed.date)) giveBack(removed.used);
  return removed;
}

/** Gelöschten Eintrag zurückholen (Rückgängig) */
function undropEntry(e) {
  store.restore('foodLog', e);
  if (e.used) cook(e);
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
  const alts = (Array.isArray(src.alts) ? src.alts : []).map((a) => normItem({ ...a, alts: null }));
  return {
    name: String(src.name || 'Zutat'),
    grams,
    per100,
    ...base,
    source: src.source || 'custom',
    ref: src.ref ?? null,
    ...(alts.length ? { alts } : {})   // Alternativen („Tofu oder Hack“): zählen nicht mit, bis man sie wählt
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
  if (it.alts && it.alts.length) out.alts = it.alts.map((a) => cleanItem({ ...a, alts: null }));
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

function dishEntry({ name, items, meal, date, recipeId = null, ideaId = null }) {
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
  if (ideaId) entry.ideaId = ideaId;
  return entry;
}

function recipeItems(r) {
  return (Array.isArray(r && r.items) ? r.items : []).map(normItem);
}

function recipeTotals(r) {
  return itemsTotals(recipeItems(r));
}

// ---------- Ideen, eigene Varianten & „Zuletzt gegessen“ ----------
// Ein Gericht in recipes mit ideaId ist an eine Idee aus foods.js geknüpft. Weichen seine Zutaten ab,
// ist es „Deine Variante“ und ersetzt in Vorschlägen und Detail die Originalwerte.

function ideaItems(idea) {
  return (idea && Array.isArray(idea.items) ? idea.items : []).map((it) => {
    const f = findFood(it.foodId);
    return f ? itemFromCand(candFromDb(f), it.g) : null;
  }).filter(Boolean);
}

const itemKey = (it) => (it.ref ? `${it.source}:${it.ref}` : normalizeText(it.name));

/** Fingerabdruck von Zutaten, Alternativen und Mengen – zum Vergleich „geändert?“. ordered: Reihenfolge zählt mit. */
export function itemsSignature(items, ordered = false) {
  const one = (it) => `${itemKey(it)}=${r1(it.grams) || Math.round(num(it.kcal))}${it.alts && it.alts.length ? `~${it.alts.map(one).join('~')}` : ''}`;
  const list = (Array.isArray(items) ? items : []).map(one);
  return (ordered ? list : list.sort()).join('|');
}

/** Aufbau eines Gerichts: welche Zutaten (samt Alternativen) in welcher Reihenfolge, ohne Mengen und ohne die gewählte Alternative. */
export function itemsStructure(items) {
  return items.map((it) => [it, ...(it.alts || [])].map(itemKey).sort().join('~')).join('|');
}

/** Mit welchem Faktor (0,5× … 2×) wurde ein Gericht eingetragen? 0 = nicht einfach skaliert. Rundung auf 0,1 g ist erlaubt. */
export function scaleOf(items, base) {
  const byKey = (list) => list.slice().sort((x, y) => itemKey(x).localeCompare(itemKey(y)));
  const same = (x, y, k) => {
    if (!y || itemKey(x) !== itemKey(y)) return false;
    const [v, w, tol] = num(y.grams) > 0 ? [num(x.grams), num(y.grams), 0.06] : [num(x.kcal), num(y.kcal), 0.51];
    const xs = x.alts || [];
    const ys = y.alts || [];
    return Math.abs(v - w * k) <= tol * (1 + k) && xs.length === ys.length && xs.every((a, i) => same(a, ys[i], k));
  };
  const sorted = byKey(items);
  const ref = byKey(base);
  if (!ref.length || sorted.length !== ref.length) return 0;
  return [1, 0.5, 1.5, 2].find((k) => sorted.every((x, i) => same(x, ref[i], k))) || 0;
}

function hasItems(r) {
  return Boolean(r) && Array.isArray(r.items) && r.items.length > 0;
}

/** Gericht aus Meine Gerichte, das zu einer Idee gehört (das neueste) | null */
function recipeForIdea(ideaId) {
  return ideaId ? store.where('recipes', (r) => r.ideaId === ideaId && hasItems(r)).pop() || null : null;
}

/** Gericht aus Meine Gerichte zu einem Eintrag: verknüpft, über die Idee oder gleicher Name mit gleichen Zutaten | null */
function recipeForEntry(e) {
  const linked = (e.recipeId && store.get('recipes', e.recipeId)) || recipeForIdea(e.ideaId);
  if (linked) return linked;
  const name = normalizeText(e.name);
  const sig = itemsSignature(recipeItems(e));
  return store.where('recipes', (r) => hasItems(r) && normalizeText(r.name) === name && itemsSignature(recipeItems(r)) === sig).pop() || null;
}

/** Neues Gericht anlegen. Pro Idee gibt es höchstens ein verknüpftes Gericht. */
function addRecipe(data) {
  const { ideaId, ...rest } = data;
  const link = ideaId && !recipeForIdea(ideaId) ? { ideaId } : {};
  return store.add('recipes', {
    rating: 0, photoId: '', note: '', timesCooked: 0, lastCooked: '', quick: false, fav: false, ...rest, ...link
  });
}

/** Einheitliche Zeile für Vorschläge. kcalLeft null = kein Budget. */
function dishView(base, items, totals, kcalLeft) {
  return {
    ...base,
    count: items.length,
    itemText: items.map((it) => it.name).join(' '),
    totals,
    fits: kcalLeft === null || totals.kcal <= Math.max(0, kcalLeft)
  };
}

/** Idee → Vorschlag; gibt es dazu eine eigene Variante, gelten deren Name, Zutaten und Nährwerte. */
export function ideaView(idea, recipe = null, kcalLeft = null) {
  const own = hasItems(recipe) ? recipeItems(recipe) : null;
  const variant = Boolean(own) && itemsSignature(own) !== itemsSignature(ideaItems(idea));
  return dishView({
    kind: 'idea',
    id: idea.id,
    name: variant ? recipe.name || idea.name : idea.name,
    meal: idea.meal,
    time: num(idea.time),
    cheap: (idea.tags || []).includes('günstig'),
    variant,
    saved: Boolean(own),
    fav: dishFav(recipe),
    quick: Boolean(recipe && recipe.quick),
    rating: recipe ? num(recipe.rating) : 0
  }, variant ? own : idea.items, variant ? itemsTotals(own) : idea.totals, kcalLeft);
}

function recipeView(r, meal, kcalLeft) {
  const items = recipeItems(r);
  return dishView({
    kind: 'recipe', id: r.id, name: r.name || 'Gericht', meal: meal || '', time: 0, cheap: false,
    variant: false, fav: dishFav(r), quick: Boolean(r.quick), rating: num(r.rating), timesCooked: num(r.timesCooked)
  }, items, itemsTotals(items), kcalLeft);
}

/** Nach je zwei Ideen ein eigenes Gericht einstreuen, solange welche da sind. */
export function interleave(ideas, own) {
  const out = [];
  const rest = own.slice();
  ideas.forEach((idea, i) => {
    out.push(idea);
    if (i % 2 === 1 && rest.length) out.push(rest.shift());
  });
  return out.concat(rest);
}

/** Seite einer Liste, die am Ende wieder von vorn beginnt („Andere zeigen“). */
export function pageOf(list, page, size) {
  const n = list.length;
  return Array.from({ length: Math.min(size, n) }, (_, i) => list[(page * size + i) % n]);
}

/**
 * Vorschläge: Ideen (ggf. als eigene Variante) und nicht verknüpfte eigene Gerichte.
 * → { ideas:[view], own:[view] }, own nach Favorit, Bewertung und Häufigkeit sortiert.
 */
function dishSuggestions({ left, diet, meal = null, rotate = null }) {
  const kcalLeft = Math.max(0, left.kcal);
  const recipes = store.where('recipes', hasItems);
  const linked = new Map(recipes.filter((r) => r.ideaId).map((r) => [r.ideaId, r]));
  const ideas = ideasFor({ proteinLeft: Math.max(0, left.protein), kcalLeft, meal, diet, rotate })
    .map((i) => ideaView(i, linked.get(i.id), kcalLeft));
  const lastMeal = new Map();
  store.where('foodLog', (e) => { if (e.recipeId) lastMeal.set(e.recipeId, mealOf(e)); return false; });
  const own = recipes
    .filter((r) => !(r.ideaId && findIdea(r.ideaId)))
    .map((r) => recipeView(r, lastMeal.get(r.id), kcalLeft))
    .filter((v) => !meal || !v.meal || v.meal === meal)
    .sort((a, b) => b.fav - a.fav || b.rating - a.rating || b.timesCooked - a.timesCooked);
  return { ideas, own };
}

/** Passt ein foodLog-Eintrag zu einem Gericht? Über recipeId/ideaId, bei alten Einträgen über den Namen.
 *  Einträge, die zu einem anderen vorhandenen Gericht gehören, zählen trotz gleichem Namen nicht. */
export function matchesDish(e, { recipeId = '', ideaId = '', names = [] }) {
  if (recipeId && e.recipeId === recipeId) return true;
  if (ideaId && e.ideaId === ideaId) return true;
  if (!names.length || !names.includes(normalizeText(e.name))) return false;
  return !(e.recipeId && store.get('recipes', e.recipeId)) && !(e.ideaId && findIdea(e.ideaId));
}

/** Freitext-Rezept (Notiz am Gericht) → Schritte; eigene Nummerierung wird entfernt. */
export function noteSteps(note) {
  return String(note || '').split('\n')
    .map((l) => l.trim().replace(/^(?:\d{1,2}[.)]|[-•*])\s+/, ''))
    .filter(Boolean);
}

/** Gerichte der Schnellauswahl; mit dishFav als Test die Favoriten. */
function quickRecipes(test = (r) => r.quick) {
  return store.where('recipes', (r) => test(r) && Array.isArray(r.items) && r.items.length)
    .sort((a, b) => num(b.timesCooked) - num(a.timesCooked) || String(a.name || '').localeCompare(String(b.name || ''), 'de'));
}

function sortRecipes(list, sort) {
  const byName = (a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'de', { sensitivity: 'base' });
  const arr = list.slice();
  if (sort === 'rating') arr.sort((a, b) => num(b.rating) - num(a.rating) || num(b.timesCooked) - num(a.timesCooked) || byName(a, b));
  else if (sort === 'count') arr.sort((a, b) => num(b.timesCooked) - num(a.timesCooked) || byName(a, b));
  else if (sort === 'name') arr.sort(byName);
  else arr.sort((a, b) => String(b.lastCooked || '').localeCompare(String(a.lastCooked || '')) || num(b.updatedAt) - num(a.updatedAt));
  return arr.sort((a, b) => dishFav(b) - dishFav(a));   // Favoriten oben, sonst Reihenfolge wie gewählt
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
    // Hat das Gericht inzwischen andere Zutaten, gilt das Gericht, sonst der letzte Eintrag (mit seinen Mengen).
    const newer = hasItems(recipe) && itemsStructure(recipeItems(recipe)) !== itemsStructure(e.items.map(normItem));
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
      entry: newer ? { ...e, ...dishFields(recipeItems(recipe)) } : e,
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
  store.where('foodLog', (e) => {   // nur lesen, ohne Kopien – läuft bei jeder Sucheingabe
    if (isDish(e)) {
      e.items.forEach((it) => {
        if (it && it.ref && num(it.grams) > 0) map.set(`${it.source}:${it.ref}`, num(it.grams));
      });
    } else if (e.source !== 'quick' && e.source !== 'alcohol' && num(e.grams)) {
      map.set(`${e.source}:${e.ref}`, num(e.grams));
    }
    return false;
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
  const logs = [];   // Verweise statt Kopien (nur lesen); Reihenfolge = createdAt aufsteigend
  store.where('foodLog', (e) => { logs.push(e); return false; });
  logs.reverse();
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
  const { id, createdAt, updatedAt, used, ...rest } = e;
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

/** Zeile für einen Vorschlag (Idee, eigene Variante oder eigenes Gericht). */
function suggestionRowHTML(v) {
  const own = v.kind === 'recipe';
  const parts = [
    v.variant ? 'Deine Variante' : own ? 'Eigenes Gericht' : '',
    v.meal ? mealInfo(v.meal).label : '',
    v.time ? `${fmt.int(v.time)} Min.` : '',
    v.variant || own || v.time ? '' : plural(v.count, 'Zutat', 'Zutaten')
  ].filter(Boolean).map(esc);
  if (!v.fits) parts.push('<span class="fd-over">über Budget</span>');
  return `<button type="button" class="list-item tappable fd-idea" data-act="open-dish" data-kind="${v.kind}" data-id="${esc(v.id)}">
    <span class="li-icon">${icon(own ? 'chef-hat' : mealInfo(v.meal).icon, { size: 18 })}</span>
    <span class="li-main">
      <span class="li-title wrap">${dishBadgesHTML(v.fav, v.quick)}${esc(v.name)}</span>
      <span class="li-sub">${v.rating ? `${starsHTML(v.rating)} · ` : ''}${parts.join(' · ')}</span>
    </span>
    <span class="li-end fd-two-line">
      <span class="num fd-strong">${esc(fmt.kcal(v.totals.kcal))}</span>
      <span class="num fd-p">${esc(protTxt(v.totals.protein))}</span>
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

/** Rückmeldung nach dem Eintragen – nennt die Mahlzeit, weil der Tag zugeklappt sein kann. */
function loggedText(entry) {
  return `„${entry.name}“ → ${mealInfo(mealOf(entry)).label} · ${fmt.kcal(entry.kcal)}`;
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
  };
  let disposed = false;
  let addSheet = null;
  let ideaPage = 0;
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
    if (st.tab === 'pantry' || st.tab === 'plan') {
      p = { tab: st.tab };
    } else if (st.tab === 'stats') {
      p = { tab: 'stats', date: st.date !== t ? st.date : '' };
    } else {
      p = { date: st.date !== t ? st.date : '' };
    }
    const hash = buildHash('food', p);
    if (location.hash === hash) return;
    history.replaceState(history.state, '', hash);
  }

  // ---------- Grundgerüst & Segmente ----------

  function visibleTabs() {
    return TABS.filter((t) => !['pantry', 'plan'].includes(t.id) || modState[t.id] !== false);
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
    else if (st.tab === 'plan') buildPlan(body);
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
    });
  }

  function setDate(iso) {
    if (!isValidISO(iso) || iso === st.date) return;
    st.date = iso;
    ideaPage = 0;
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
    if (top) {
      top.innerHTML = `${dateNavHTML()}${summaryHTML(tot, g, entries)}${plannedHTML()}${quickFavsDayHTML()}${entries.length ? '' : emptyDayHTML()}`;
    }
    if (meals) {
      const open = openFoldsFor(st.date);
      meals.innerHTML = dayBoxHTML(entries, tot, open);
    }
    renderIdeas({ kcal: Math.round(g.kcal - tot.kcal), protein: r1(g.protein - tot.protein) });
  }

  function renderIdeas(left = remaining()) {
    const box = root.querySelector('[data-part="ideas"]');
    if (box) box.innerHTML = st.date >= todayISO() ? ideasHTML(left) : '';
  }

  /** Aufgeklappte Bereiche eines Tages: DAY_FOLD und Mahlzeiten. Standard: Tag zu, darin die aktuelle Mahlzeit offen. */
  function openFoldsFor(date) {
    const known = [DAY_FOLD, ...MEAL_IDS];
    if (Array.isArray(openState[date])) return new Set(openState[date].filter((m) => known.includes(m)));
    return new Set([mealForNow()]);
  }

  function setFoldOpen(date, id, open) {
    const set = openFoldsFor(date);
    if (open) set.add(id);
    else set.delete(id);
    openState[date] = [...set];
    saveOpenState(openState);
  }

  /** Nach dem Eintragen: Mahlzeit innerhalb des Tages aufklappen (der Tag selbst bleibt, wie er ist). */
  function revealMeal(date, meal) {
    if (MEAL_IDS.includes(meal) && !openFoldsFor(date).has(meal)) setFoldOpen(date, meal, true);
  }

  function toggleFold(btn) {
    const sec = btn.closest('[data-fold]');
    if (!sec) return;
    const open = !sec.classList.contains('open');
    sec.classList.toggle('open', open);
    btn.setAttribute('aria-expanded', String(open));
    setFoldOpen(st.date, sec.dataset.fold, open);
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
        <div class="chips scroll fd-quick-row" aria-label="Schnellauswahl">
          ${quick.map((r) => `<button type="button" class="chip fd-quick-chip" data-act="quick-fav" data-id="${esc(r.id)}"><span class="ellipsis">${esc(r.name || 'Gericht')}</span><span class="fd-quick-plus">${icon('plus', { size: 16 })}</span></button>`).join('')}
        </div>
      </div>`;
    }
    if (store.settings().foodQuickHintHidden) return '';
    return `<div class="card pad fd-quick-hint">
      <span class="fd-quick-hint-ico">${icon('zap', { size: 20 })}</span>
      <div class="fd-quick-hint-text">
        <div class="bold">Schnellauswahl</div>
        <div class="small muted">Leg zum Beispiel deinen Shake als Gericht an und schalte „Schnellauswahl“ ein. Dann steht er hier als Knopf bereit.</div>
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
          ${recipe || findIdea(e.ideaId) ? `<button type="button" class="btn sm" data-act="open-dish" data-kind="${recipe ? 'recipe' : 'idea'}" data-id="${esc(recipe ? recipe.id : e.ideaId)}">${icon('book', { size: 16 })}Rezept</button>` : ''}
          ${recipe
            ? `<span class="fd-dish-saved small muted">${icon('chef-hat', { size: 14 })}In Meine Gerichte${recipe.rating ? ` · ${esc(starsText(recipe.rating))}` : ''}</span>`
            : `<button type="button" class="btn sm ghost" data-act="dish-remember" data-id="${esc(e.id)}">${icon('bookmark', { size: 16 })}Als Gericht merken</button>`}
        </div>
      </div>
    </div>`;
  }

  /** Kopfzeile eines aufklappbaren Bereichs (Tag oder Mahlzeit). */
  function foldHeadHTML({ id, open, ico, title, count, meta, meal = '', addLabel }) {
    return `
      <div class="fd-meal-head">
        <button type="button" class="fd-meal-toggle" data-act="toggle-fold" aria-expanded="${open}" aria-controls="fd-fold-${id}">
          <span class="fd-meal-ico">${icon(ico, { size: 18 })}</span>
          <span class="fd-meal-titles">
            <span class="fd-meal-name">${esc(title)}${count ? `<span class="fd-meal-count num">${count}</span>` : ''}</span>
            <span class="fd-meal-meta num">${esc(meta)}</span>
          </span>
          <span class="fd-meal-chev">${icon('chevron-down', { size: 18 })}</span>
        </button>
        <button type="button" class="icon-btn fd-meal-add" data-act="add"${meal ? ` data-meal="${meal}"` : ''} aria-label="${esc(addLabel)}">${icon('plus', { size: 18 })}</button>
      </div>`;
  }

  /** Eine Zeile für den ganzen Tag; aufgeklappt erscheinen die vier Mahlzeiten. */
  function dayBoxHTML(entries, tot, folds) {
    const open = folds.has(DAY_FOLD);
    const meta = entries.length
      ? `${fmt.kcal(tot.kcal)} · ${protTxt(tot.protein)} · ${plural(entries.length, 'Eintrag', 'Einträge')}`
      : 'Noch leer';
    return `
      <section class="fd-daybox${open ? ' open' : ''}" data-fold="${DAY_FOLD}">
        <div class="card fd-dayrow${entries.length ? '' : ' is-empty'}">
          ${foldHeadHTML({ id: DAY_FOLD, open, ico: 'utensils', title: dayTitle(st.date), meta, addLabel: 'Essen hinzufügen' })}
        </div>
        <div class="fd-day-meals" id="fd-fold-${DAY_FOLD}">
          ${MEALS.map((m) => mealHTML(m, entries.filter((e) => mealOf(e) === m.id), folds.has(m.id))).join('')}
        </div>
      </section>`;
  }

  function dayTitle(date) {
    return date === todayISO() ? 'Heute' : dayLabel(date);
  }

  function mealHTML(m, list, open) {
    const s = sumEntries(list);
    const meta = list.length ? `${fmt.kcal(s.kcal)} · ${protTxt(s.protein)}` : 'Noch leer';
    return `
      <section class="card fd-meal${open ? ' open' : ''}${list.length ? '' : ' is-empty'}" data-fold="${m.id}">
        ${foldHeadHTML({ id: m.id, open, ico: m.icon, title: m.label, count: list.length, meta, meal: m.id, addLabel: `Zu ${m.label} hinzufügen` })}
        <div class="fd-meal-body" id="fd-fold-${m.id}">
          ${list.length ? `<div class="fd-entries">${list.map(entryRowHTML).join('')}</div>` : '<p class="fd-meal-empty">Noch nichts eingetragen.</p>'}
          <div class="fd-meal-foot">
            <button type="button" class="btn sm ghost" data-act="add" data-meal="${m.id}">${icon('plus', { size: 16 })}Hinzufügen</button>
            <button type="button" class="icon-btn plain" data-act="meal-menu" data-meal="${m.id}" aria-label="Optionen für ${esc(m.label)}">${icon('more', { size: 18 })}</button>
          </div>
        </div>
      </section>`;
  }

  /** Vorschläge für den Tag: passende zuerst, gut bewertete eigene Gerichte eingestreut. */
  function dayIdeas(left, diet) {
    if (left.kcal <= 0) return { shown: [], more: false };
    const { ideas, own } = dishSuggestions({ left, diet, rotate: st.date });
    // Gerichte der Schnellauswahl stehen auf dem Tag schon als Knöpfe
    const good = own.filter((v) => !v.quick && v.fits && (v.rating >= 4 || (!v.rating && v.timesCooked >= 3)));
    const fitting = ideas.filter((v) => v.fits);
    const pool = interleave(fitting.length >= DAY_IDEAS ? fitting : ideas, good);
    return { shown: pageOf(pool, ideaPage, DAY_IDEAS), more: pool.length > DAY_IDEAS };
  }

  function ideasHTML(left) {
    const kcalLeft = left.kcal;
    const pLeft = left.protein;
    const diet = dietSetting();
    let content;
    if (kcalLeft <= 0 && pLeft <= 0) {
      content = `<div class="card pad fd-ideas-done">
        <div class="empty-icon">${icon('trophy')}</div>
        <div><div class="bold">Ziele für den Tag erreicht</div><div class="small muted">Kalorien und Protein sind drin – stark!</div></div>
      </div>`;
    } else {
      const { shown, more } = dayIdeas(left, diet);
      const boosters = pLeft > 0 ? boosterList(kcalLeft > 0 ? kcalLeft : 0, diet) : [];
      content = `
        <div class="fd-left-pills">
          <span class="fd-pill${kcalLeft <= 0 ? ' done' : ''}">${icon('flame', { size: 16 })}${kcalLeft > 0 ? `noch <b class="num">${esc(fmt.kcal(kcalLeft))}</b>` : 'kcal erreicht'}</span>
          <span class="fd-pill protein${pLeft <= 0 ? ' done' : ''}">${icon('target', { size: 16 })}${pLeft > 0 ? `noch <b class="num">${esc(fmt.g(pLeft))}</b> Protein` : 'Protein erreicht'}</span>
        </div>
        ${kcalLeft <= 0 ? '<p class="small muted fd-hint">Deine Kalorien sind voll. Wenn du noch Protein brauchst, nimm etwas Leichtes mit viel Eiweiß:</p>' : ''}
        ${shown.length ? `<div class="list">${shown.map(suggestionRowHTML).join('')}</div>` : ''}
        ${more ? `<button type="button" class="btn block fd-more-ideas" data-act="more-ideas">${icon('refresh', { size: 18 })}Andere zeigen</button>` : ''}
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
    body.innerHTML = loadingHTML();
    const tab = st.tab;
    loadMod('stats').then((m) => {
      if (disposed || st.tab !== tab || !body.isConnected) return;
      body.innerHTML = '<div class="fd-sub" data-slot="stats"></div>';
      try {
        subCleanup = m.mount(body.firstElementChild);
      } catch (e) {
        subCleanup = null;
        body.innerHTML = smallEmpty('chart', 'Statistik konnte nicht geladen werden', 'Schließ die App einmal ganz und öffne sie neu.');
      }
    });
  }

  // ---------- Woche (Plan) ----------

  const planApi = {
    meals: MEALS,
    goals,
    /** Eigene Gerichte (Favoriten und oft Gekochtes zuerst), dann Ideen ohne eigene Variante */
    dishes() {
      const diet = dietSetting();
      const own = store.where('recipes', hasItems).map((x) => recipeView(x, null, null))
        .sort((a, b) => Number(b.fav) - Number(a.fav) || b.timesCooked - a.timesCooked || a.name.localeCompare(b.name, 'de'));
      const ideas = ideasFor({ diet }).filter((i) => !recipeForIdea(i.id)).map((i) => ideaView(i));
      return [...own, ...ideas];
    },
    dishOf(kind, ref) {
      const own = kind === 'recipe' ? store.get('recipes', ref) : recipeForIdea(ref);
      if (hasItems(own)) return { name: own.name || 'Gericht', items: recipeItems(own) };
      const idea = kind === 'idea' ? findIdea(ref) : null;
      return idea ? { name: idea.name, items: ideaItems(idea) } : null;
    },
    isLogged(e, kind, ref, name) {
      if (!isDish(e)) return false;
      const own = kind === 'idea' ? recipeForIdea(ref) : store.get('recipes', ref);
      return Boolean((own && e.recipeId === own.id) || (e.ideaId && e.ideaId === (kind === 'idea' ? ref : own && own.ideaId)) || normalizeText(e.name) === normalizeText(name));
    },
    open(slot, items) {
      openDish({ [slot.kind === 'recipe' ? 'recipeId' : 'ideaId']: slot.ref, date: slot.date > todayISO() ? todayISO() : slot.date, meal: slot.meal, ...(items ? { items } : {}) });
    },
    log(slot, items) {
      const own = slot.kind === 'recipe' ? store.get('recipes', slot.ref) : recipeForIdea(slot.ref);
      if (own) {
        logRecipe(own, items, { meal: slot.meal, date: slot.date });
        return;
      }
      const entry = store.add('foodLog', dishEntry({ name: findIdea(slot.ref)?.name || slot.name, items, meal: slot.meal, date: slot.date, ideaId: slot.ref }));
      haptic();
      revealMeal(slot.date, slot.meal);
      undoToast(loggedText(entry) + cook(entry), [entry]);
    }
  };

  function buildPlan(body) {
    if (!body) return;
    body.innerHTML = loadingHTML();
    loadMod('plan').then((m) => {
      if (disposed || st.tab !== 'plan' || !body.isConnected) return;
      if (!m) { toast('Der Wochenplan ist gerade nicht verfügbar.'); setTab('today'); return; }
      body.innerHTML = '<div class="fd-sub fp" data-slot="plan"></div>';
      subCleanup = m.mount(body.firstElementChild, planApi);
    });
  }

  /** Heute-Ansicht: was für den Tag geplant und noch nicht eingetragen ist */
  function plannedHTML() {
    const m = modState.plan;
    if (!m || typeof m.daySlots !== 'function' || !store.where('mealPlan', (x) => x.date === st.date).length) return '';
    const open = m.daySlots(st.date, planApi).filter((x) => !x.eaten && !x.gone);
    if (!open.length || st.date < todayISO()) return '';
    return `<section class="card fp-today" aria-label="Geplant">
      ${open.map((x) => `<button type="button" class="list-item tappable" data-act="plan-open" data-id="${esc(x.slot.id)}">
        <span class="li-icon">${icon('calendar-check', { size: 18 })}</span>
        <span class="li-main"><span class="li-title">${esc(x.name)}</span><span class="li-sub num">Geplant: ${esc(mealInfo(x.slot.meal).label)} · ${esc(fmt.kcal(x.totals.kcal))}</span></span>
        <span class="li-end">${icon('chevron-right', { size: 18 })}</span>
      </button>`).join('')}
    </section>`;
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
        subCleanup = m.mount(body.firstElementChild, {
          onOpenDish: (kind, id) => openDish({ [kind === 'recipe' ? 'recipeId' : 'ideaId']: id, date: todayISO(), meal: mealForNow() })
        });
      } catch (e) {
        subCleanup = null;
        body.innerHTML = `<div class="empty"><div class="empty-icon">${icon('package')}</div><div class="empty-title">Vorrat konnte nicht geladen werden</div></div>`;
      }
    });
  }

  // ---------- Kopieren & Leeren ----------

  function copyFrom(srcDate, meal = null) {
    const src = sortEntries(store.byDate('foodLog', srcDate)).filter((e) => !meal || mealOf(e) === meal);
    if (!src.length) {
      toast(meal ? `${mealInfo(meal).label} war an dem Tag leer.` : 'An dem Tag ist nichts eingetragen.');
      return;
    }
    const added = src.map((e) => store.add('foodLog', copyEntry(e, st.date)));
    added.forEach((e) => cook(e));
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
    const removed = entries.map((e) => dropEntry(e.id)).filter(Boolean);
    haptic();
    toast(`${label} geleert`, {
      actionText: 'Rückgängig',
      onAction: () => removed.forEach(undropEntry)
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

  /**
   * Gericht öffnen: Zutaten, Nährwerte, Rezept, „Zuletzt gegessen“, anpassen und eintragen.
   * Eine Idee mit eigener Variante öffnet automatisch die Variante.
   */
  function openDish({ recipeId = null, ideaId = null, meal = null, date = st.date, ...rest }) {
    const recipe = recipeId ? store.get('recipes', recipeId) : recipeForIdea(ideaId);
    const idea = findIdea(ideaId || (recipe && recipe.ideaId) || '');
    if (!recipe && !idea) return;
    openDishEditor({ mode: 'cook', recipe, idea, meal: meal || (idea ? idea.meal : null), date, ...rest });
  }

  function openIdeasSheet({ date = st.date, meal = null, onAdded = null } = {}) {
    const left = remaining(date);
    const diet = dietSetting();
    const f = { meal: '', query: '', quick: false, protein: false, cheap: false, own: false };
    const chips = [
      ['quick', `Bis ${QUICK_MINUTES} Min.`], ['protein', `Viel Protein (ab ${MUCH_PROTEIN} g)`], ['cheap', 'Günstig'], ['own', 'Eigene']
    ];
    const sheet = openSheet({
      title: 'Gerichte & Ideen',
      body: `<div class="fd-ideas-sheet">
        <div class="fd-ideas-top">
          <label class="search">
            ${icon('search')}
            <input type="search" class="fd-q" placeholder="Gericht oder Zutat suchen" enterkeyhint="search" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" aria-label="Gericht oder Zutat suchen">
          </label>
          <div class="segmented" role="tablist" aria-label="Mahlzeit filtern">
            ${[['', 'Alle'], ...MEALS.map((m) => [m.id, m.short])].map(([id, l]) => `
              <button type="button" role="tab" aria-selected="${id === ''}" class="${id === '' ? 'active' : ''}" data-act="filter" data-filter="${id}">${esc(l)}</button>`).join('')}
          </div>
          <div class="chips scroll" aria-label="Filter">
            ${chips.map(([id, l]) => `<button type="button" class="chip" aria-pressed="false" data-act="flag" data-flag="${id}">${esc(l)}</button>`).join('')}
          </div>
        </div>
        <div data-part="list"></div>
      </div>`,
      full: true,
      className: 'v-food fd-sheet',
      onClose: () => { unsub(); drawSoon.cancel(); }
    });
    const listEl = sheet.body.querySelector('[data-part="list"]');
    const input = sheet.body.querySelector('.fd-q');

    const draw = () => {
      const toks = normalizeText(f.query).split(' ').filter(Boolean);
      const { ideas, own } = dishSuggestions({ left, diet, meal: f.meal || null });
      const list = interleave(ideas, own).filter((v) => {
        if (f.quick && !(v.time > 0 && v.time <= QUICK_MINUTES)) return false;
        if (f.protein && v.totals.protein < MUCH_PROTEIN) return false;
        if (f.cheap && !v.cheap) return false;
        if (f.own && v.kind !== 'recipe' && !v.saved) return false;
        if (!toks.length) return true;
        const hay = normalizeText(`${v.name} ${v.itemText}`);
        return toks.every((t) => hay.includes(t));
      });
      listEl.innerHTML = `
        <p class="small muted fd-hint">${esc(plural(list.length, 'Gericht', 'Gerichte'))}${diet === 'vegetarian' ? ', Ideen nur vegetarisch' : diet === 'vegan' ? ', Ideen nur vegan' : ''}. Oben steht, was am besten zu deinen restlichen ${esc(fmt.kcal(Math.max(0, left.kcal)))} und ${esc(fmt.g(Math.max(0, left.protein)))} Protein passt.</p>
        ${list.length ? `<div class="list">${list.map(suggestionRowHTML).join('')}</div>` : smallEmpty('search', 'Nichts gefunden', 'Nimm einen Filter heraus oder such nach einer anderen Zutat.')}`;
    };
    const drawSoon = debounce(draw, 90);
    const unsub = store.subscribe('recipes', () => drawSoon());
    draw();

    on(sheet.body, 'click', '[data-act]', (e, el) => {
      const act = el.dataset.act;
      if (act === 'filter') {
        f.meal = el.dataset.filter || '';
        setSegActive(sheet.body, 'filter', f.meal);
        haptic();
        draw();
      } else if (act === 'flag') {
        const k = el.dataset.flag;
        f[k] = !f[k];
        el.classList.toggle('active', f[k]);
        el.setAttribute('aria-pressed', String(f[k]));
        haptic();
        draw();
      } else if (act === 'open-dish') {
        openDish({
          [el.dataset.kind === 'recipe' ? 'recipeId' : 'ideaId']: el.dataset.id,
          meal,
          date,
          onAdded: (entry) => {
            sheet.close();
            if (typeof onAdded === 'function') onAdded(entry);
          }
        });
      }
    });
    input.addEventListener('input', () => { f.query = input.value; drawSoon(); });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); input.blur(); }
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
    undoToast(loggedText(added), [added]);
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
    const busy = toast('Suche Produkt online …', { duration: 20000 });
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
        message: `Zum Barcode ${code} gibt es online keinen Eintrag. Leg das Produkt einmal selbst an – beim nächsten Scan erkennt die App es sofort.`,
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
      toast(diet === 'vegan' ? 'Hinweis: Das Produkt ist laut Produktdaten nicht vegan.' : 'Hinweis: Das Produkt ist laut Produktdaten nicht vegetarisch.', { duration: 4500 });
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
    const removed = dropEntry(entry.id);
    if (!removed) return;
    haptic();
    toast(`„${removed.name}“ gelöscht`, {
      actionText: 'Rückgängig',
      onAction: () => undropEntry(removed)
    });
  }

  /** „Zuletzt gegessen/getrunken: …“ für ein Lebensmittel, auch als Zutat in einem Gericht. '' = noch nie. */
  function lastFoodText(c, exceptId) {
    const keys = new Set(candLogKeys(c));
    const hit = (x) => Boolean(x && x.ref) && keys.has(`${x.source}:${x.ref}`);
    const last = lastLogged((e) => e.id !== exceptId && (isDish(e) ? e.items.some(hit) : hit(e)));
    if (!last) return '';
    const food = c.kind === 'db' ? findFood(c.ref) : null;
    return `Zuletzt ${food && food.cat === 'Getränke' ? 'getrunken' : 'gegessen'}: ${lastLoggedText(last)}`;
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
    const metaParts = [c.brand, c.kind === 'custom' && c.source === 'custom' ? 'Eigenes Lebensmittel' : ''].filter(Boolean);
    const lastTxt = lastFoodText(c, ctx.entry ? ctx.entry.id : '');
    const perExtras = extrasLine(per);

    const body = `
      <div class="fd-amt">
        <div class="fd-amt-head">
          <div class="fd-amt-name">
            <div class="fd-amt-title">${esc(c.name)}</div>
            ${metaParts.length ? `<div class="small muted">${esc(metaParts.join(' · '))}</div>` : ''}
            ${lastTxt ? `<div class="small muted">${esc(lastTxt)}</div>` : ''}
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
      undoToast(loggedText(entry), [entry]);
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
        setFavBtn(btn, now);
        haptic();
        favToast(now);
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
  function logRecipe(recipe, items, { meal, date, name, take = true, onAdded = null }) {
    const before = store.get('recipes', recipe.id);
    const entry = store.add('foodLog', dishEntry({ name: name || recipe.name, items, meal, date, recipeId: recipe.id, ideaId: recipe.ideaId || null }));
    if (before) {
      const last = isValidISO(before.lastCooked) && before.lastCooked > date ? before.lastCooked : date;
      store.update('recipes', recipe.id, { timesCooked: num(before.timesCooked) + 1, lastCooked: last });
    }
    haptic();
    revealMeal(date, meal);
    toast(loggedText(entry) + cook(entry, take), {
      actionText: 'Rückgängig',
      onAction: () => {
        dropEntry(entry.id);
        const cur = before && store.get('recipes', before.id);
        if (cur) {   // nur den eigenen Schritt zurücknehmen, falls danach noch einmal eingetragen wurde
          const last = store.where('foodLog', (x) => x.recipeId === cur.id).map((x) => x.date).sort().pop();
          store.update('recipes', cur.id, { timesCooked: Math.max(0, num(cur.timesCooked) - 1), lastCooked: last || '' });
        }
      }
    });
    if (typeof onAdded === 'function') onAdded(entry);
    return entry;
  }

  function rememberDishEntry(id) {
    const e = store.get('foodLog', id);
    if (!isDish(e)) return;
    const own = recipeForEntry(e);
    if (own && itemsSignature(recipeItems(own)) === itemsSignature(recipeItems(e))) {   // schon gemerkt (z. B. über den Stern)
      store.update('foodLog', e.id, { recipeId: own.id });
      haptic();
      toast(`„${own.name}“ ist schon in Meine Gerichte`);
      return;
    }
    const r = addRecipe({
      name: e.name || 'Gericht',
      items: e.items.map(normItem).map(cleanItem),
      timesCooked: 1,
      lastCooked: e.date,
      ideaId: e.ideaId
    });
    store.update('foodLog', e.id, { recipeId: r.id });
    haptic();
    toast(`„${r.name}“ in Meine Gerichte gespeichert`, {
      actionText: 'Bearbeiten',
      onAction: () => { const cur = store.get('recipes', r.id); if (cur) openDishEditor({ mode: 'recipe', recipe: cur }); }
    });
  }

  function toggleRecipeFav(recipe) {
    const fav = !dishFav(recipe);
    store.update('recipes', recipe.id, { fav });
    haptic();
    favToast(fav);
    return fav;
  }

  function toggleRecipeQuick(recipe) {
    const quick = !recipe.quick;
    store.update('recipes', recipe.id, { quick, fav: dishFav(recipe) });   // fav mitschreiben: der Stern bleibt, wie er ist
    haptic();
    toast(quick ? 'Zur Schnellauswahl hinzugefügt' : 'Aus der Schnellauswahl entfernt');
    return quick;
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
        { label: 'Ansehen & eintragen', icon: icon('plus'), value: 'cook' },
        { label: 'Bearbeiten', icon: icon('edit'), value: 'edit' },
        { label: dishFav(recipe) ? 'Aus Favoriten entfernen' : 'Als Favorit merken', icon: icon(dishFav(recipe) ? 'star-fill' : 'star'), value: 'fav' },
        { label: recipe.quick ? 'Aus der Schnellauswahl entfernen' : 'Zur Schnellauswahl hinzufügen', sub: recipe.quick ? '' : 'Knopf ganz oben beim Essen', icon: icon('zap'), value: 'quick' },
        { label: 'Löschen', icon: icon('trash'), value: 'delete', danger: true }
      ]
    });
    if (!v || disposed) return;
    const cur = store.get('recipes', recipe.id);
    if (!cur) return;
    if (v === 'cook') openDish({ recipeId: cur.id, meal: ctx.meal, date: ctx.date, onAdded: ctx.onAdded });
    else if (v === 'edit') openDishEditor({ mode: 'recipe', recipe: cur });
    else if (v === 'fav') toggleRecipeFav(cur);
    else if (v === 'quick') toggleRecipeQuick(cur);
    else if (v === 'delete') {
      const ok = await confirmDialog({
        title: 'Gericht löschen?',
        message: `„${cur.name}“ wird aus Meine Gerichte entfernt. Bereits eingetragene Mahlzeiten bleiben erhalten.`,
        confirmText: 'Löschen',
        danger: true
      });
      if (ok) deleteRecipe(cur);
    }
  }

  function logAgain(e, { date = st.date, meal = null, onAdded = null } = {}) {
    if (isDish(e)) {
      const recipe = recipeForEntry(e);
      openDishEditor({
        mode: 'cook',
        title: 'Nochmal essen?',
        recipe,
        idea: findIdea(e.ideaId || (recipe && recipe.ideaId) || ''),
        name: e.name,
        items: e.items,
        meal: meal || mealOf(e),
        date,
        onAdded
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
   * opts: { mode:'new'|'edit'|'cook'|'recipe', title, name, items, meal, date, entry, recipe, idea, remember, quick, onAdded }
   *  new    – Gericht zusammenstellen: eintragen (optional in Meine Gerichte merken) oder nur in Meine Gerichte speichern
   *  edit   – eingetragenes Gericht bearbeiten
   *  cook   – Detail eines Gerichts/einer Idee: ansehen, Mengen anpassen, eintragen, als Variante merken
   *  recipe – Gericht in Meine Gerichte anlegen/bearbeiten (ohne Eintrag)
   * Der Stern im Kopf ist der Favorit (recipes.fav), der Schalter „Schnellauswahl“ recipes.quick. Stern: bei gespeicherten Gerichten sofort, sonst mit dem Speichern.
   */
  function openDishEditor(opts = {}) {
    const mode = ['new', 'edit', 'cook', 'recipe'].includes(opts.mode) ? opts.mode : 'new';
    const entry = mode === 'edit' ? opts.entry : null;
    let recipe = mode === 'cook' || mode === 'recipe' ? (opts.recipe || null) : null;
    const idea = mode === 'cook' ? (opts.idea || null) : null;
    let linked = entry ? recipeForEntry(entry) : null;
    const date = opts.date || (entry ? entry.date : st.date);
    const srcItems = opts.items || (entry ? entry.items : recipe ? recipe.items : ideaItems(idea));
    const ratingSrc = recipe || linked;
    // Eintrag mit 2× der Menge: Editor startet auf 2×, damit Änderungen als 1×-Menge ins Gericht gehen.
    const again = mode === 'cook' && Boolean(opts.items);   // „Nochmal essen?“: Mengen stammen vom alten Eintrag
    const dish = linked || (again ? recipe : null);
    const scale = dish ? scaleOf((srcItems || []).map(normItem), recipeItems(dish)) : 0;
    const s = {
      name: opts.name ?? (entry ? entry.name : recipe ? recipe.name : idea ? idea.name : '') ?? '',
      items: (srcItems || []).map(normItem).map((it) => toEditorItem(it, scale || 1)),
      factor: scale || 1,
      meal: MEAL_IDS.includes(opts.meal) ? opts.meal : entry ? mealOf(entry) : mealForNow(),
      remember: mode === 'new' && opts.remember !== false,
      keep: null,   // Änderungen ins gespeicherte Gericht übernehmen? null = noch nicht gefragt, siehe askKeep()
      take: true,   // Zutaten aus dem Vorrat nehmen
      rating: ratingSrc ? Math.max(0, Math.min(5, Math.round(num(ratingSrc.rating)))) : 0,
      photoId: recipe ? recipe.photoId || '' : '',
      note: recipe ? recipe.note || '' : '',
      quick: opts.quick !== undefined ? Boolean(opts.quick) : (recipe ? Boolean(recipe.quick) : false),
      fav: dishFav(recipe),
      uploading: false
    };
    const pending = new Set();   // in dieser Sitzung hochgeladene Fotos (noch nicht gespeichert)
    let saved = false;
    let closed = false;
    let upload = null;    // läuft gerade ein Foto-Upload? (Promise)
    let leaving = false;  // Fenster wird absichtlich geschlossen (Speichern, Löschen, Wechsel): nicht nachfragen
    const originalSig = itemsSignature(idea ? ideaItems(idea) : srcItems, true);
    const refSig = () => (recipe ? itemsSignature(recipeItems(recipe), true) : originalSig);
    const startMeal = s.meal;
    let startStruct = itemsStructure(s.items);   // Aufbau beim Öffnen: nur was man hier ändert, zählt als Änderung
    let savedMain = itemsSignature((recipe ? recipeItems(recipe) : (idea ? ideaItems(idea) : (srcItems || []).map(normItem))).map(({ alts, ...it }) => it));
    let savedSig = refSig();   // cook: gemerkter Stand, gegen den „geändert?“ geprüft wird
    const hasMeal = mode !== 'recipe';
    const showRecipeOpts = mode === 'new' || mode === 'recipe' || (mode === 'edit' && !linked);
    const titles = {
      new: 'Gericht zusammenstellen',
      edit: 'Gericht bearbeiten',
      cook: 'Gericht',
      recipe: recipe ? 'Gericht bearbeiten' : 'Neues Gericht'
    };

    const body = `
      <div class="fd-dish">
        ${mode === 'cook' ? '<div data-part="head"></div>' : `<div class="field">
          <label>Name</label>
          <input class="input fd-dish-name" type="text" maxlength="80" autocomplete="off" autocapitalize="sentences" enterkeyhint="done" placeholder="${s.quick && !s.name ? 'z. B. Masse-Shake' : 'z. B. Nudeln Bolognese mit Linsen'}" value="${esc(s.name)}" aria-label="Name des Gerichts">
        </div>`}
        <div class="fd-dish-sec-head">
          <span class="fd-sub-title">Zutaten</span>
          <div class="chips fd-factors" role="radiogroup" aria-label="Menge skalieren">
            ${FACTORS.map((f) => `<button type="button" class="chip${f === s.factor ? ' active' : ''}" role="radio" aria-checked="${f === s.factor}" data-act="factor" data-f="${f}">${esc(factorLabel(f))}</button>`).join('')}
          </div>
        </div>
        <div data-part="items"></div>
        <button type="button" class="btn block fd-dish-add" data-act="add-item">${icon('plus', { size: 18 })}Zutat hinzufügen</button>
        <div data-part="variant" class="fd-variant" hidden></div>
        <div data-part="stock"></div>
        <div data-part="sum"></div>
        ${hasMeal ? `<div class="field">
          <label>Mahlzeit</label>
          ${mealSegHTML(s.meal, 'fd-dish-meals')}
        </div>` : ''}
        <div data-part="steps"></div>
        <div data-part="opts"></div>
      </div>`;

    let footer;
    if (mode === 'edit' || (mode === 'recipe' && recipe)) {
      footer = `<button type="button" class="btn danger" data-act="delete">${icon('trash', { size: 18 })}Löschen</button>
        <button type="button" class="btn primary" data-act="save">Speichern</button>`;
    } else if (mode === 'recipe') {
      footer = '<button type="button" class="btn primary" data-act="save">Gericht speichern</button>';
    } else {
      footer = `${mode === 'new' ? '<button type="button" class="btn" data-act="save-only">Nur speichern</button>' : ''}<button type="button" class="btn primary" data-act="save">${mode === 'new' ? '' : icon('plus', { size: 18 })}<span data-part="save-label">Eintragen</span></button>`;
    }

    const sheet = openSheet({
      title: opts.title || titles[mode],
      body,
      footer,
      full: true,
      className: 'v-food fd-sheet fd-dish-sheet',
      onClose: () => {
        closed = true;
        closeUnsaved();
      }
    });
    const el = sheet.el;
    el.querySelector('.sheet-close').insertAdjacentHTML('beforebegin', '<button type="button" class="icon-btn fd-fav" data-act="fav" aria-label="Favorit"></button>');
    const favBtn = el.querySelector('.fd-fav');
    // Der Kopf dient auch zum Zuwischen: Ein leicht verrutschter Tipp auf den Stern soll das Fenster nicht bewegen.
    favBtn.addEventListener('touchstart', (e) => e.stopPropagation(), { passive: true });
    const nameInput = el.querySelector('.fd-dish-name');
    const itemsEl = el.querySelector('[data-part="items"]');
    const sumEl = el.querySelector('[data-part="sum"]');
    const optsEl = el.querySelector('[data-part="opts"]');
    const factorsEl = el.querySelector('.fd-factors');
    const headEl = el.querySelector('[data-part="head"]');
    const variantEl = el.querySelector('[data-part="variant"]');
    const stockEl = el.querySelector('[data-part="stock"]');
    const stepsEl = el.querySelector('[data-part="steps"]');
    const saveLabel = el.querySelector('[data-part="save-label"]');

    function toEditorItem(it, factor) {
      const f = factor > 0 ? factor : 1;
      const base = r1(num(it.grams) / f);
      const fixedBase = it.per100 ? null : {
        kcal: num(it.kcal) / f, protein: num(it.protein) / f, carbs: num(it.carbs) / f, fat: num(it.fat) / f,
        sugar: optNum(it.sugar) === null ? null : num(it.sugar) / f,
        fiber: optNum(it.fiber) === null ? null : num(it.fiber) / f,
        salt: optNum(it.salt) === null ? null : num(it.salt) / f
      };
      return { ...it, base, fixedBase, ...(it.alts ? { alts: it.alts.map((a) => toEditorItem(a, f)) } : {}) };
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
          <div class="fd-ing-row ro-row" data-id="${i}">
          <div class="list-item fd-ing" data-idx="${i}">
            ${s.items.length > 1 ? `<span class="ro-grip fd-ing-grip" aria-hidden="true">${icon('grip', { size: 18 })}</span>` : ''}
            <button type="button" class="li-main fd-ing-main" data-act="item-menu" data-idx="${i}" aria-label="${esc(it.name)}: ersetzen, Alternative oder Portion wählen">
              <span class="li-title">${esc(it.name)}</span>
              <span class="li-sub num" data-sub="${i}">${esc(itemSub(it))}</span>
            </button>
            ${it.per100 ? `<span class="fd-ing-qty">
              <input class="fd-ing-g" type="text" inputmode="decimal" enterkeyhint="done" autocomplete="off" data-idx="${i}" value="${esc(gramsInput(it.grams))}" aria-label="Menge ${esc(it.name)} in Gramm">
              <span class="fd-ing-unit">g</span>
            </span>` : `<span class="fd-ing-fixed small muted num">${it.grams > 0 ? esc(fmt.g(it.grams)) : 'Portion'}</span>`}
            <button type="button" class="icon-btn plain fd-ing-del" data-act="del-item" data-idx="${i}" aria-label="${esc(it.name)} entfernen">${icon('x', { size: 18 })}</button>
          </div>
          ${(it.alts || []).map((a, k) => `
          <div class="fd-ing-alt">
            <button type="button" class="fd-ing-alt-main" data-act="alt-use" data-idx="${i}" data-alt="${k}" aria-label="Stattdessen ${esc(a.name)} nehmen">
              <span class="fd-ing-alt-name">oder ${esc(a.name)}</span>
              <span class="num">${a.grams > 0 ? `${esc(fmt.g(a.grams))} · ` : ''}${esc(fmt.kcal(a.kcal))}</span>
            </button>
            <button type="button" class="icon-btn plain fd-ing-del" data-act="alt-del" data-idx="${i}" data-alt="${k}" aria-label="Alternative ${esc(a.name)} entfernen">${icon('x', { size: 16 })}</button>
          </div>`).join('')}
          </div>`).join('')}</div>
          <p class="small muted fd-ing-hint">Tipp auf eine Zutat, um sie zu ersetzen oder eine Alternative hinzuzufügen.${s.items.length > 1 ? ' Am Griff links verschiebst du sie.' : ''}${s.items.some((it) => it.alts && it.alts.length) ? ' Tipp auf eine Alternative, um sie zu nehmen.' : ''}</p>`;
      }
      factorsEl.classList.toggle('hidden', !s.items.length);
    }

    function renderSum() {
      renderVariant();
      renderStock();
      const tot = itemsTotals(s.items);
      if (saveLabel) saveLabel.textContent = s.items.length ? `Eintragen · ${fmt.kcal(tot.kcal)}` : 'Eintragen';
      if (!s.items.length) {
        sumEl.innerHTML = '';
        return;
      }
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

    function itemsChanged() {
      renderItems();
      renderSum();
    }

    /** Zutaten als 1×-Menge (unabhängig vom gewählten Faktor), fertig zum Speichern. */
    function baseItems() {
      // Werte sind nach jeder Änderung schon berechnet – unveränderte Zutaten behalten ihre exakten Werte.
      if (s.factor === 1) return s.items.map(cleanItem);
      const keep = s.factor;
      s.factor = 1;
      const at1 = (it) => compute({ ...it, grams: it.per100 ? r1(it.base) : it.grams, ...(it.alts ? { alts: it.alts.map(at1) } : {}) });
      const out = s.items.map((it) => cleanItem(at1(it)));
      s.factor = keep;
      return out;
    }

    // ----- Detail-Teile (mode cook) -----

    function renderHead() {
      if (!headEl) return;
      const last = lastLogged((e) => matchesDish(e, {
        recipeId: recipe ? recipe.id : '',
        ideaId: idea ? idea.id : (recipe && recipe.ideaId) || '',
        names: [...new Set([s.name, recipe && recipe.name, idea && idea.name].filter(Boolean).map(normalizeText))]
      }));
      const time = idea ? num(idea.time) : 0;
      const portions = idea ? num(idea.portions) : 0;
      const meta = [
        time ? `${fmt.int(time)} Min.` : '',
        portions ? plural(portions, 'Portion', 'Portionen') : '',
        recipe && num(recipe.timesCooked) ? `${fmt.int(recipe.timesCooked)}× gekocht` : ''
      ].filter(Boolean).join(' · ');
      const own = recipe && idea && itemsSignature(recipeItems(recipe), true) !== originalSig;
      headEl.innerHTML = `
        <div class="fd-prev-head">
          ${recipeThumbHTML(recipe, 'lg')}
          <div class="fd-prev-titles">
            <div class="fd-amt-title">${esc(s.name || 'Gericht')}</div>
            ${own ? '<div><span class="tag accent">Deine Variante</span></div>' : ''}
            ${meta ? `<div class="small muted">${esc(meta)}</div>` : ''}
            <div class="small muted">${last ? 'Zuletzt gegessen: ' : ''}${esc(lastLoggedText(last))}</div>
          </div>
        </div>`;
      hydratePhotos(headEl);
    }

    /**
     * Sollen Änderungen ins gespeicherte Gericht? Neue, entfernte, ersetzte oder verschobene Zutaten und Alternativen: ja.
     * Nur andere Mengen oder eine gewählte Alternative: gilt für dieses Eintragen. Der Schalter geht immer vor.
     */
    function keepOn() {
      if (!savedDish()) return false;
      if (s.keep !== null) return s.keep;
      if ((mode === 'edit' || again) && !scale) return false;   // Mengen passen nicht zum Gericht: nur auf Wunsch übernehmen
      return s.items.length > 0 && itemsStructure(s.items) !== startStruct;
    }

    /** Zutaten und 1×-Mengen ohne Reihenfolge und Alternativen: Was sich hier ändert, schmeckt man. */
    const mainSig = (items) => itemsSignature(items.map(({ alts, ...it }) => it));
    const mainChanged = () => mainSig(baseItems()) !== savedMain;

    /** Geändertes Gericht: nur dieses Mal oder dauerhaft? → 'once' | 'keep' | null (abgebrochen) */
    function askKeep(cancelText = 'Abbrechen') {
      const name = (savedDish() || s).name || 'Gericht';
      return actionSheet({
        title: `„${name}“ geändert`,
        cancelText,
        actions: [
          { label: 'Nur dieses Mal', sub: 'Das gespeicherte Gericht bleibt, wie es war', value: 'once', icon: icon('check') },
          { label: 'Dauerhaft ändern', sub: 'Gilt ab jetzt auch für die nächsten Male', value: 'keep', icon: icon('bookmark') }
        ]
      });
    }

    /** Einkaufen und Vorrat: Knopf für die Einkaufsliste, Schalter fürs Verbrauchen */
    function renderStock() {
      if (!s.items.length) { stockEl.innerHTML = ''; return; }
      const names = (mode === 'cook' || mode === 'new') && canTake(date) ? inStock(s.items) : [];
      stockEl.innerHTML = `
        <button type="button" class="btn block fd-dish-add" data-act="buy">${icon('cart', { size: 18 })}Zutaten auf die Einkaufsliste</button>
        ${names.length ? `<div class="card fd-opts fd-stock"><div class="fd-opt-row">
          <div class="fd-opt-text"><div class="fd-opt-title">Aus dem Vorrat nehmen</div><div class="small muted">${esc(names.slice(0, 4).join(', '))}${names.length > 4 ? ` und ${names.length - 4} weitere` : ''}</div></div>
          <button type="button" class="switch" role="switch" aria-checked="${s.take}" data-act="toggle-take" aria-label="Aus dem Vorrat nehmen"></button>
        </div></div>` : ''}`;
    }

    /** Hinweis bei Änderungen. Idee: „So merken“ / „Auf Original zurücksetzen“. */
    function renderVariant() {
      if (mode !== 'cook') return;
      const sig = itemsSignature(baseItems(), true);
      const changed = sig !== savedSig;
      const canReset = Boolean(idea) && sig !== originalSig;
      const own = Boolean(savedDish());
      const canSave = !own && s.items.length > 0;
      variantEl.hidden = !canSave && !canReset && !(changed && mainChanged());
      variantEl.innerHTML = `
        ${changed && mainChanged() ? '<p class="small muted">Geändert. Beim Eintragen wählst du, ob das nur dieses Mal gilt oder dauerhaft.</p>' : ''}
        <div class="fd-variant-btns">
          ${canSave ? `<button type="button" class="btn" data-act="variant-save">${icon('bookmark', { size: 18 })}${changed ? 'So merken' : 'In Meine Gerichte merken'}</button>` : ''}
          ${canReset ? `<button type="button" class="btn ghost" data-act="variant-reset">${icon('undo', { size: 18 })}Auf Original zurücksetzen</button>` : ''}
        </div>`;
    }

    function renderSteps() {
      if (mode !== 'cook') return;
      const lines = noteSteps(recipe && recipe.note);
      const hint = lines.length === 1 ? lines[0] : '';   // eine einzelne Zeile ist eine Notiz, kein Rezept
      const own = hint ? [] : lines;
      const steps = own.length ? own : (idea && Array.isArray(idea.steps) ? idea.steps : []);
      stepsEl.innerHTML = `
        <div class="fd-recipe">
          <span class="fd-sub-title">${hint && !steps.length ? 'Notiz' : 'Rezept'}</span>
          ${hint ? `<p class="small muted">${steps.length ? 'Notiz: ' : ''}${esc(hint)}</p>` : ''}
          ${steps.length
            ? `<ol class="fd-steps">${steps.map((t, i) => `<li><span class="fd-step-n" aria-hidden="true">${i + 1}</span><span>${esc(t)}</span></li>`).join('')}</ol>`
            : hint ? '' : `<p class="small muted">Noch kein Rezept hinterlegt.${recipe ? '' : ' Merk dir das Gericht, dann kannst du eins eintragen.'}</p>`}
        </div>`;
    }

    /** Nach dem Merken/Zurücksetzen (und deren Undo): Stand neu aus dem Speicher lesen. */
    function syncRecipe(id) {
      if (closed) return;
      recipe = store.get('recipes', id);
      savedSig = refSig();
      savedMain = mainSig(recipe ? recipeItems(recipe) : ideaItems(idea));
      if (recipe) startStruct = itemsStructure(recipeItems(recipe));
      renderHead();
      renderVariant();
      renderSteps();
      renderOpts();
      renderFav();
    }

    // ----- Favorit (Stern im Kopf) -----

    /** Das gespeicherte Gericht zu diesem Fenster | null */
    function savedDish() {
      const r = mode === 'edit' ? linked : recipe;
      return r ? store.get('recipes', r.id) : null;
    }

    function renderFav() {
      const r = savedDish();
      setFavBtn(favBtn, r ? dishFav(r) : s.fav);
    }

    function toggleFav() {
      const cur = savedDish();
      if (cur) {
        const fav = toggleRecipeFav(cur);
        if (mode === 'recipe') s.fav = fav;   // „Speichern“ schreibt den Stand mit
        if (entry && entry.recipeId !== cur.id) store.update('foodLog', entry.id, { recipeId: cur.id });
      } else if (mode === 'cook' || (mode === 'edit' && !s.remember)) {
        createFav();
      } else {
        s.fav = !s.fav;
        haptic();
        if (s.fav) toast('Wird mit dem Gericht als Favorit gemerkt');
        if (s.fav && mode === 'new' && !s.remember) {
          s.remember = true;
          renderOpts();
        }
      }
      renderFav();
    }

    /** Noch nicht gespeichertes Gericht mit den ursprünglichen Zutaten als Favorit anlegen (Anpassungen: „So merken“). */
    function createFav() {
      const before = entry ? entry.recipeId || null : null;
      const r = addRecipe({
        name: s.name || 'Gericht',
        items: srcItems.map(normItem).map(cleanItem),
        fav: true,
        ideaId: idea ? idea.id : entry ? entry.ideaId : null,
        ...(entry ? { timesCooked: 1, lastCooked: entry.date } : {})
      });
      const sync = (recipeId) => {
        if (!entry) {
          syncRecipe(r.id);
          return;
        }
        if (store.get('foodLog', entry.id)) store.update('foodLog', entry.id, { recipeId });
        if (closed) return;
        linked = store.get('recipes', r.id);
        s.keep = null;
        renderOpts();
        renderFav();
      };
      sync(r.id);
      haptic();
      toast('Als Favorit in Meine Gerichte gespeichert', {
        actionText: 'Rückgängig',
        onAction: () => {
          store.remove('recipes', r.id);
          sync(before);
        }
      });
    }

    /** Zutaten (1×-Menge) ins gespeicherte Gericht schreiben → undo() */
    function writeDish() {
      const cur = savedDish();
      store.update('recipes', cur.id, { items: baseItems() });
      return () => { if (store.get('recipes', cur.id)) store.update('recipes', cur.id, { items: cur.items }); };
    }

    /** Fenster ohne „Speichern“/„Eintragen“ geschlossen: Änderungen nicht still verlieren. */
    async function closeUnsaved() {
      const dropPhotos = () => { if (!saved) pending.forEach((id) => deleteImage(id).catch(() => {})); };
      const cur = savedDish();
      if (!leaving && !saved && s.items.length && (mode === 'new' || (mode === 'recipe' && !recipe))) {   // neues Gericht
        const ok = await confirmDialog({ title: 'Gericht speichern?', message: `„${finalName()}“ ist noch nicht gespeichert.`, confirmText: 'Speichern', cancelText: 'Verwerfen' });
        await upload;   // ein Foto, das noch gespeichert wird, gehört dazu
        if (ok) {
          saveNewDish(finalName());
          return;
        }
        dropPhotos();   // auch ein Tipp neben das Fenster verwirft: deshalb „Rückgängig“ (ein neues Foto ist dann weg)
        toast('Gericht verworfen', { actionText: 'Rückgängig', onAction: () => { s.photoId = ''; pending.clear(); saveNewDish(finalName()); } });
        return;
      }
      if (leaving || saved || !s.items.length || (mode !== 'edit' && !cur)) { dropPhotos(); return; }
      const name = nameInput ? nameInput.value.trim() : '';
      const itemsDirty = itemsSignature(baseItems(), true) !== (mode === 'edit' ? startSig1 : savedSig);
      if (mode === 'cook') {
        if (!itemsDirty || s.keep === false) return;
        // Nur verschoben oder eine Alternative ergänzt: ohne Nachfrage sichern
        if ((mainChanged() || !keepOn()) && !(await askSave(cur.name))) return;
        const undo = writeDish();
        toast(`„${cur.name}“ gespeichert`, { actionText: 'Rückgängig', onAction: undo });
        return;
      }
      const dirty = itemsDirty || (mode === 'edit'
        ? name !== String(entry.name || '').trim() || s.meal !== startMeal || s.factor !== (scale || 1) || (!linked && s.remember)
        : name !== String(cur.name || '').trim() || s.note.trim() !== String(cur.note || '').trim() || s.quick !== Boolean(cur.quick)
          || s.rating !== Math.round(num(cur.rating)) || s.photoId !== (cur.photoId || ''));
      let ok = dirty;
      if (dirty && mode === 'edit' && cur && mainChanged()) {
        const v = await askKeep('Verwerfen');
        ok = Boolean(v);
        s.keep = v === 'keep';
      } else if (dirty) ok = await askSave(name || (cur || entry).name);
      if (ok) {
        if (!name) nameInput.value = (cur || entry).name || '';
        itemsChanged();   // leeres Mengenfeld → letzte gültige Menge, sonst bricht save() ab
        await upload;
        save();
      }
      dropPhotos();
    }

    function askSave(name) {
      return confirmDialog({ title: 'Änderungen speichern?', message: `Du hast „${name || 'Gericht'}“ geändert.`, confirmText: 'Speichern', cancelText: 'Verwerfen' });
    }

    /** Leeres oder ungültiges Mengenfeld? Sonst würde still die vorherige Menge gespeichert. */
    function hasInvalidGrams() {
      const bad = Array.from(itemsEl.querySelectorAll('.fd-ing-g')).find((t) => {
        if (t.value === t.defaultValue) return false;
        const g = fmt.parse(t.value);
        const it = s.items[Number(t.dataset.idx)];
        return g === null || !it || !(r1(g) > 0) || r1(g) !== r1(it.grams);
      });
      if (!bad) return false;
      bad.classList.add('invalid');
      haptic(30);
      toast(`Bitte gib eine Menge zwischen 1 und ${fmt.num(MAX_GRAMS)} g ein oder entferne die Zutat.`, { type: 'error' });
      return true;
    }

    function saveVariant() {
      if (hasInvalidGrams()) return;
      const items = baseItems();
      const cur = recipe ? store.get('recipes', recipe.id) : null;
      let id;
      if (cur) {
        id = cur.id;
        store.update('recipes', id, { items });
      } else {
        id = addRecipe({ name: s.name || 'Gericht', items, ideaId: idea ? idea.id : null }).id;
      }
      haptic();
      toast(cur || idea ? 'Gemerkt. Gilt ab jetzt für dieses Gericht.' : 'In Meine Gerichte gespeichert', {
        actionText: 'Rückgängig',
        onAction: () => {
          if (cur) store.update('recipes', id, { items: cur.items });
          else store.remove('recipes', id);
          syncRecipe(id);
        }
      });
      syncRecipe(id);
    }

    function resetVariant() {
      const orig = ideaItems(idea);
      const cur = recipe ? store.get('recipes', recipe.id) : null;
      const before = s.items;
      const factor = s.factor;
      s.items = orig.map((it) => toEditorItem(it, 1));
      applyFactor(1);
      const stored = cur && itemsSignature(recipeItems(cur), true) !== originalSig;
      if (stored) {
        store.update('recipes', cur.id, { items: orig.map(cleanItem) });
        syncRecipe(cur.id);
      }
      haptic();
      toast('Auf Original zurückgesetzt', {
        actionText: 'Rückgängig',
        onAction: () => {
          if (stored) store.update('recipes', cur.id, { items: cur.items });
          if (closed) return;
          s.items = before;
          applyFactor(factor);
          if (stored) syncRecipe(cur.id);
        }
      });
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

    function quickRowHTML() {
      const cur = mode === 'cook' ? savedDish() : null;
      return `
        <div class="fd-opt-row">
          <div class="fd-opt-text"><div class="fd-opt-title">Schnellauswahl</div><div class="small muted">Steht als Knopf ganz oben beim Essen.</div></div>
          <button type="button" class="switch" role="switch" aria-checked="${Boolean(cur ? cur.quick : s.quick)}" data-act="toggle-quick" aria-label="Schnellauswahl"></button>
        </div>`;
    }

    function recipeDetailsHTML() {
      return `
        <div class="fd-opt-row">
          <div class="fd-opt-text"><div class="fd-opt-title">Bewertung</div></div>
          ${starsPickerHTML()}
        </div>
        ${photoRowHTML()}
        ${quickRowHTML()}
        <div class="fd-opt-row fd-opt-note">
          <div class="fd-opt-text">
            <label class="fd-opt-title" for="fd-dish-note">Rezept oder Notiz</label>
            <textarea id="fd-dish-note" class="textarea fd-note" rows="3" maxlength="2000" placeholder="${recipe && recipe.ideaId ? 'Leer lassen, um das Rezept der Idee zu behalten' : 'Optional – jede Zeile wird ein Schritt'}">${esc(s.note)}</textarea>
          </div>
        </div>`;
    }

    function renderOpts() {
      let html = '';
      if (mode === 'recipe') {
        html = recipeDetailsHTML();
      } else if (mode === 'cook') {
        html = recipe ? `
          <div class="fd-opt-row">
            <div class="fd-opt-text"><div class="fd-opt-title">Bewertung</div></div>
            ${starsPickerHTML()}
          </div>
          ${quickRowHTML()}
          <button type="button" class="fd-opt-row fd-opt-link" data-act="edit-recipe">
            <span class="fd-opt-text"><span class="fd-opt-title">Name, Foto und Rezept bearbeiten</span></span>${icon('chevron-right', { size: 18 })}
          </button>` : '';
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
      s.items.flatMap((it) => [it, ...(it.alts || [])]).forEach((it) => {
        if (it.per100) it.grams = r1(it.base * f);
        compute(it);
      });
      factorsEl.querySelectorAll('[data-f]').forEach((b) => {
        const active = Number(b.dataset.f) === f;
        b.classList.toggle('active', active);
        b.setAttribute('aria-checked', String(active));
      });
      itemsChanged();
    }

    function newItem(cand, grams) {
      const it = itemFromCand(cand, grams);
      return { ...it, base: it.grams / s.factor, fixedBase: null };
    }

    /** Zutat hinzufügen bzw. (mit index) an ihrer Stelle ersetzen; ihre Alternativen bleiben. */
    function putItem(cand, grams, index = -1) {
      const next = newItem(cand, grams);
      if (index >= 0 && index < s.items.length) s.items[index] = { ...next, ...(s.items[index].alts ? { alts: s.items[index].alts } : {}) };
      else s.items.push(next);
      itemsChanged();
    }

    /** Nach dem Entfernen: neu zeichnen und „Rückgängig“ anbieten. restore() nimmt nur diesen einen Schritt zurück. */
    function removedToast(name, restore) {
      haptic();
      itemsChanged();
      toast(`${name} entfernt`, {
        actionText: 'Rückgängig',
        onAction: () => {
          if (closed) return;
          restore();
          applyFactor(s.factor);
        }
      });
    }

    /** Zutat entfernen; gibt es eine Alternative, rückt die erste nach. */
    function removeItem(i) {
      const gone = s.items[i];
      if (!gone) return;
      const [first, ...rest] = gone.alts || [];
      const next = first ? { ...first, alts: rest } : null;
      s.items.splice(i, 1, ...(next ? [next] : []));
      removedToast(gone.name, () => {
        const at = next ? s.items.indexOf(next) : -1;
        if (at >= 0) s.items[at] = gone;
        else s.items.splice(Math.min(i, s.items.length), 0, next ? { ...gone, alts: [] } : gone);
      });
    }

    function removeAlt(i, k) {
      const it = s.items[i];
      const gone = it && it.alts && it.alts[k];
      if (!gone) return;
      s.items[i] = { ...it, alts: it.alts.filter((_, m) => m !== k) };
      removedToast(gone.name, () => {
        const at = s.items.findIndex((x) => [x, ...(x.alts || [])].some((y) => itemKey(y) === itemKey(it)));
        if (at < 0) return;
        const alts = (s.items[at].alts || []).slice();
        alts.splice(Math.min(k, alts.length), 0, gone);
        s.items[at] = { ...s.items[at], alts };
      });
    }

    /** Alternative nehmen: Sie tauscht den Platz mit der bisherigen Zutat. */
    function useAlt(i, k) {
      const it = s.items[i];
      if (!it || !it.alts || !it.alts[k]) return;
      const { alts, ...main } = it;
      s.items[i] = { ...alts[k], alts: alts.map((a, m) => (m === k ? main : a)) };
      haptic();
      itemsChanged();
    }

    async function itemMenu(i) {
      const it = s.items[i];
      if (!it) return;
      const actions = [
        { label: 'Ersetzen …', icon: icon('repeat'), value: 'replace' },
        { label: 'Alternative hinzufügen …', sub: 'Steht blass darunter, zum Tauschen antippen', icon: icon('plus'), value: 'alt' }
      ];
      if (it.per100) actions.push({ label: 'Portion wählen …', icon: icon('sliders'), value: 'amount' });
      actions.push({ label: 'Entfernen', icon: icon('trash'), value: 'remove', danger: true });
      const v = await actionSheet({ title: it.name, actions });
      if (!v || closed || disposed) return;
      const at = s.items.indexOf(it);
      if (at < 0) return;
      if (v === 'remove') removeItem(at);
      else if (v === 'alt') {
        openIngredientPicker({
          title: `Alternative zu ${it.name}`,
          replace: { name: it.name, grams: it.grams },
          onPick: (cand, grams) => {
            const n = s.items.indexOf(it);
            if (closed || n < 0) return;
            s.items[n] = { ...it, alts: [...(it.alts || []), newItem(cand, grams)] };
            itemsChanged();
          }
        });
      } else if (v === 'replace') {
        openIngredientPicker({
          replace: { name: it.name, grams: it.grams },
          onPick: (cand, grams) => { if (!closed) putItem(cand, grams, s.items.indexOf(it)); }
        });
      } else {
        const cand = { ...candFromItemLike(it), name: it.name, per100: it.per100 };
        openAmount(cand, {
          mode: 'pick',
          grams: it.grams,
          onPick: (c, grams) => {
            if (closed) return;
            it.grams = r1(grams);
            it.base = it.grams / s.factor;
            compute(it);
            itemsChanged();
          }
        });
      }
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
      const n = String(nameInput ? nameInput.value : s.name).trim().slice(0, 80);
      if (n) return n;
      if (!s.items.length) return '';
      return s.items.length === 1 ? s.items[0].name : `${s.items[0].name} & ${s.items.length - 1} weitere`;
    }

    function finishPhotos(keepId, oldId) {
      saved = true;
      pending.forEach((id) => { if (id !== keepId) deleteImage(id).catch(() => {}); });
      if (oldId && oldId !== keepId) deleteImage(oldId).catch(() => {});
    }

    function recipeData(name) {
      return { name, items: baseItems(), rating: s.rating, photoId: s.photoId || '', fav: s.fav, quick: s.quick, note: s.note.trim() };
    }

    /** Neues Gericht in Meine Gerichte ablegen, ohne etwas einzutragen. */
    function saveNewDish(name) {
      addRecipe(recipeData(name));
      finishPhotos(s.photoId, '');
      haptic();
      toast(s.fav ? `„${name}“ als Favorit gespeichert` : `„${name}“ in Meine Gerichte gespeichert`, { type: 'success' });
    }

    /** only: neues Gericht nur speichern, nicht eintragen */
    async function save(only = false) {
      const typed = String(nameInput ? nameInput.value : s.name).trim();
      const needsName = only || mode === 'recipe' || (showRecipeOpts && s.remember);
      if (!s.items.length) {
        haptic(30);
        toast('Füge mindestens eine Zutat hinzu.', { type: 'error' });
        return;
      }
      if (hasInvalidGrams()) return;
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
      if (s.keep === null && ((mode === 'cook' && (savedDish() || idea)) || (mode === 'edit' && savedDish())) && mainChanged()) {
        const v = await askKeep();
        if (!v || closed || disposed) return;
        s.keep = v === 'keep';
      }
      leaving = true;
      const name = finalName();
      const current = s.items.map(cleanItem);

      if (only) {
        saveNewDish(name);
        sheet.close();
        return;
      }

      if (mode === 'recipe') {
        if (recipe && store.get('recipes', recipe.id)) {
          const old = store.get('recipes', recipe.id);
          store.update('recipes', recipe.id, recipeData(name));
          finishPhotos(s.photoId, old.photoId || '');
          toast(`„${name}“ gespeichert`, { type: 'success' });
          haptic();
        } else {
          saveNewDish(name);
        }
        sheet.close();
        return;
      }

      if (mode === 'cook') {
        saved = true;
        let cur = recipe ? store.get('recipes', recipe.id) : null;
        if (cur && keepOn()) writeDish();
        else if (!cur && idea && s.keep) cur = addRecipe({ name, items: baseItems(), ideaId: idea.id });
        if (cur) {
          logRecipe(cur, current, { meal: s.meal, date, name, take: s.take, onAdded: opts.onAdded });
        } else {
          const added = store.add('foodLog', dishEntry({ name, items: current, meal: s.meal, date, ideaId: idea ? idea.id : null }));
          haptic();
          revealMeal(date, s.meal);
          undoToast(loggedText(added) + cook(added, s.take), [added]);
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
        if (keepOn()) {
          store.update('recipes', linked.id, { ...(s.keep ? { name } : {}), items: baseItems() });
          patch.recipeId = linked.id;
        } else if (!linked && s.remember) {
          const r = addRecipe({ ...recipeData(name), timesCooked: 1, lastCooked: cur.date, ideaId: cur.ideaId });
          patch.recipeId = r.id;
        }
        finishPhotos(s.remember ? s.photoId : '', '');
        if (cur.used && canTake(cur.date)) {   // Mengen geändert: altes zurück, neues nehmen
          giveBack(cur.used);
          patch.used = takeForDish(patch.items);
        }
        store.update('foodLog', entry.id, patch);
        haptic();
        sheet.close();
        return;
      }

      // new
      let recipeId = null;
      if (s.remember) {
        const r = addRecipe({ ...recipeData(name), timesCooked: 1, lastCooked: date });
        recipeId = r.id;
      }
      finishPhotos(s.remember ? s.photoId : '', '');
      const added = store.add('foodLog', dishEntry({ name, items: current, meal: s.meal, date, recipeId }));
      haptic();
      revealMeal(date, s.meal);
      toast(loggedText(added) + cook(added, s.take), {
        actionText: 'Rückgängig',
        onAction: () => {
          dropEntry(added.id);
          if (recipeId) {
            const r = store.remove('recipes', recipeId);
            if (r && r.photoId) deleteImage(r.photoId).catch(() => {});
          }
        }
      });
      if (typeof opts.onAdded === 'function') opts.onAdded(added);
      sheet.close();
    }

    const startSig1 = itemsSignature(baseItems(), true);
    if (again) savedSig = startSig1;
    if (again || mode === 'edit') savedMain = mainSig(baseItems());
    renderFav();
    renderHead();
    itemsChanged();
    renderSteps();
    renderOpts();
    setupReorder(itemsEl, {
      scroller: sheet.body,
      onDrop: (ids) => {
        s.items = ids.map((id) => s.items[Number(id)]);
        itemsChanged();
      }
    });

    on(el, 'click', '[data-act]', async (e, btn) => {
      const act = btn.dataset.act;
      if (act === 'add-item') openIngredientPicker({ onPick: (cand, grams) => { if (!closed) putItem(cand, grams); } });
      else if (act === 'del-item') removeItem(Number(btn.dataset.idx));
      else if (act === 'alt-use') useAlt(Number(btn.dataset.idx), Number(btn.dataset.alt));
      else if (act === 'alt-del') removeAlt(Number(btn.dataset.idx), Number(btn.dataset.alt));
      else if (act === 'item-menu') itemMenu(Number(btn.dataset.idx));
      else if (act === 'fav') toggleFav();
      else if (act === 'variant-save') saveVariant();
      else if (act === 'variant-reset') resetVariant();
      else if (act === 'edit-recipe') {
        const cur = recipe ? store.get('recipes', recipe.id) : null;
        if (!cur) return;
        // Noch nicht gespeicherte Zutaten mitnehmen, außer sie sollen nur für dieses Eintragen gelten.
        const take = s.items.length && s.keep !== false && itemsSignature(baseItems(), true) !== savedSig && (!again || keepOn());
        const items = take ? baseItems() : null;
        leaving = true;
        sheet.close();
        openDishEditor({ mode: 'recipe', recipe: cur, items });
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
        if (!s.remember) s.fav = s.quick = false;   // ohne Merken weder Favorit noch Schnellauswahl
        haptic();
        renderOpts();
        renderFav();
      } else if (act === 'toggle-quick') {
        const cur = mode === 'cook' ? savedDish() : null;   // Gericht-Ansicht: sofort; beim Bearbeiten mit „Speichern“
        s.quick = cur ? toggleRecipeQuick(cur) : !s.quick;
        if (!cur) haptic();
        btn.setAttribute('aria-checked', String(s.quick));
      } else if (act === 'toggle-take') {
        s.take = !s.take;
        haptic();
        btn.setAttribute('aria-checked', String(s.take));
      } else if (act === 'buy') {
        openBuySheet({ dishes: [s.items], src: `dish:${recipe ? recipe.id : idea ? idea.id : linked ? linked.id : normalizeText(finalName())}` });
      } else if (act === 'rate') {
        const v = Number(btn.dataset.v);
        s.rating = v === s.rating ? v - 1 : v;
        haptic();
        if (mode === 'cook' && recipe) store.update('recipes', recipe.id, { rating: s.rating });
        renderOpts();
      } else if (act === 'photo-remove') {
        s.photoId = '';
        haptic();
        renderOpts();
      } else if (act === 'save' || act === 'save-only') {
        save(act === 'save-only');
      } else if (act === 'delete') {
        if (mode === 'edit') {
          leaving = true;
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
          leaving = true;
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
      if (t instanceof HTMLTextAreaElement && t.classList.contains('fd-note')) {
        s.note = t.value;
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
      it.base = it.grams / s.factor;   // ungerundet, sonst wird aus 100 g nach 1,5× → 1× → 1,5× 100,1 g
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
        upload = handlePhoto(file);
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

  function rowHTML(cand, lastGrams, cands, { quickLabel = 'direkt hinzufügen', grams = 0 } = {}) {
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
      const g = grams || defaultGrams(cand, lastGrams);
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

  function onlineHTML(online, q, isCode, lastGrams, cands, rowOpts) {
    const o = online.state;
    if (isCode) {
      return `<button type="button" class="btn block fd-online-btn" data-act="lookup-code">${icon('barcode', { size: 18 })}Barcode ${esc(q)} nachschlagen</button>`;
    }
    if (q.length < 2) return '';
    if (o.query !== q || o.status === 'idle') {
      return `<button type="button" class="btn block fd-online-btn" data-act="online">${icon('search', { size: 18 })}Online suchen</button>`;
    }
    if (o.status === 'loading') {
      return `<div class="fd-online-state"><span class="spinner"></span><span class="grow">Suche online …</span>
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
        <span class="grow small">${hidden ? `Online nur ${esc(plural(hidden, 'Treffer', 'Treffer'))} mit Fleisch/Fisch.` : 'Online nichts gefunden.'}</span>
        ${hidden ? '<button type="button" class="btn sm" data-act="online-all">Trotzdem zeigen</button>' : '<button type="button" class="btn sm" data-act="manual">Selbst anlegen</button>'}
      </div>`;
    }
    return `<div class="fd-res-head">${icon('search', { size: 14 })}Online gefunden</div>
      <div class="list">${shown.map((it) => rowHTML(candFromOff(it), lastGrams, cands, rowOpts)).join('')}</div>
      ${hidden && !o.showAll ? `<div class="fd-res-foot"><button type="button" class="link small" data-act="online-all">${esc(plural(hidden, 'Treffer', 'Treffer'))} mit Fleisch/Fisch ausgeblendet – zeigen</button></div>` : ''}`;
  }

  function localSearchHTML(q, lastGrams, cands, online, rowOpts = {}) {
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
      ? `<div class="fd-res-head">${icon('list', { size: 14 })}Lokal</div><div class="list">${local.map((c) => rowHTML(c, lastGrams, cands, rowOpts)).join('')}</div>`
      : `<p class="small muted fd-noresult">Nichts in der lokalen Datenbank gefunden${isCode ? '' : ' – probier die Online-Suche'}.</p>`;
    return localHtml + onlineHTML(online, isCode ? digits : q, isCode, lastGrams, cands, rowOpts) +
      `<div class="fd-res-foot"><button type="button" class="link" data-act="manual">Nicht dabei? Selbst anlegen</button></div>`;
  }

  /** Eigene Gerichte und Ideen, deren Name zur Suche passt (eigene zuerst). */
  function dishMatches(q, limit = 5) {
    if (normalizeText(q).length < 3) return [];
    const { ideas, own } = dishSuggestions({ left: { kcal: 0, protein: 0 }, diet: dietSetting() });
    return [...own, ...ideas]
      .map((v) => ({ v: { ...v, fits: true }, score: recipeMatchScore(q, v.name) }))
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score || num(b.v.timesCooked) - num(a.v.timesCooked))
      .slice(0, limit)
      .map((x) => x.v);
  }

  function dishMatchesHTML(list) {
    if (!list.length) return '';
    return `<div class="fd-res-head">${icon('chef-hat', { size: 14 })}Gerichte</div>
      <div class="list fd-sugg">${list.map(suggestionRowHTML).join('')}</div>`;
  }

  /** onPick(cand, grams). replace:{ name, grams } → genau eine Zutat wählen, die bisherige Menge ist vorgewählt. */
  function openIngredientPicker({ onPick, replace = null, title = '' }) {
    const rowOpts = { quickLabel: 'übliche Menge übernehmen', grams: replace ? num(replace.grams) : 0 };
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
    const footer = replace ? null : `<div class="fd-tally" aria-live="polite"></div>
      <button type="button" class="btn primary fd-done" data-act="done">Fertig</button>`;
    const sheet = openSheet({
      title: title || (replace ? `Ersatz für ${replace.name}` : 'Zutat hinzufügen'),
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
      if (replace) {
        sheet.close();
        return;
      }
      state.count += 1;
      state.names.push(cand.name);
      renderTally();
    };
    const ctx = () => ({ mode: 'pick', grams: rowOpts.grams, onPick: picked });

    function renderTally() {
      if (!tallyEl) return;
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
        resultsEl.innerHTML = localSearchHTML(q, lastGrams, state.cands, online, rowOpts);
        return;
      }
      const recent = recentCands(30, { ingredients: true });
      const favs = favCands();
      resultsEl.innerHTML = `
        ${favs.length ? `<div class="fd-res-head">${icon('star', { size: 14 })}Favoriten</div><div class="list">${favs.slice(0, 12).map((c) => rowHTML(c, lastGrams, state.cands, rowOpts)).join('')}</div>` : ''}
        ${recent.length ? `<div class="fd-res-head">${icon('history', { size: 14 })}Zuletzt</div><div class="list">${recent.map((c) => rowHTML(c, lastGrams, state.cands, rowOpts)).join('')}</div>` : ''}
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
        const g = rowOpts.grams || defaultGrams(c, buildLastGrams());
        if (c.kind === 'off' || c.kind === 'log') c = ensureCustom(c);
        picked(c, g);
        haptic();
        toast(`${c.name} (${fmt.g(g)}) ${replace ? 'übernommen' : 'hinzugefügt'}`);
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
        ? `<div class="chips scroll fd-quick-row" aria-label="Schnellauswahl">
            ${quick.map((r) => `<button type="button" class="chip fd-quick-chip" data-act="quick-fav" data-id="${esc(r.id)}"><span class="ellipsis">${esc(r.name || 'Gericht')}</span><span class="fd-quick-plus">${icon('plus', { size: 16 })}</span></button>`).join('')}
          </div>`
        : '';
    }

    function recipeRowHTML(r) {
      const tot = recipeTotals(r);
      const meta = recipeMetaText(r);
      return `<div class="list-item fd-rec">
        <button type="button" class="fd-row-main fd-rec-main" data-act="open-dish" data-kind="recipe" data-id="${esc(r.id)}">
          ${recipeThumbHTML(r)}
          <span class="li-main">
            <span class="li-title">${dishBadgesHTML(dishFav(r), r.quick)}${esc(r.name || 'Gericht')}</span>
            <span class="li-sub">${starsHTML(r.rating)}${r.rating && meta ? ' · ' : ''}${esc(meta || (r.rating ? '' : 'Noch nicht gekocht'))}</span>
            <span class="li-sub num">${esc(fmt.kcal(tot.kcal))} · ${esc(protTxt(tot.protein))} · ${esc(plural(r.items.length, 'Zutat', 'Zutaten'))}</span>
          </span>
        </button>
        <button type="button" class="icon-btn sm plain" data-act="recipe-menu" data-id="${esc(r.id)}" aria-label="Optionen für ${esc(r.name || 'Gericht')}">${icon('more', { size: 18 })}</button>
      </div>`;
    }

    function recipesTabHTML() {
      const all = store.all('recipes').filter((r) => Array.isArray(r.items));
      const hasMark = all.some((r) => r.quick || dishFav(r));
      const head = `<div class="fd-rec-tools">
        <div class="chips scroll fd-rec-sort" role="radiogroup" aria-label="Sortierung">
          ${RECIPE_SORTS.map((s) => `<button type="button" class="chip${s.id === recipeSort ? ' active' : ''}" role="radio" aria-checked="${s.id === recipeSort}" data-act="rec-sort" data-sort="${s.id}">${esc(s.label)}</button>`).join('')}
        </div>
      </div>`;
      const ideasBtn = `<button type="button" class="btn block fd-own-new" data-act="ideas">${icon('sparkles', { size: 18 })}Ideen ansehen</button>`;
      if (!all.length) {
        return smallEmpty('chef-hat', 'Noch keine Gerichte', 'Stell ein Gericht aus Zutaten zusammen und merk es dir – dann trägst du es beim nächsten Mal mit wenigen Tipps ein.',
          `<button type="button" class="btn primary" data-act="new-recipe">${icon('plus', { size: 18 })}Gericht anlegen</button>${ideasBtn}`);
      }
      const rows = sortRecipes(all, recipeSort).map(recipeRowHTML).join('');
      return `${head}<div class="list fd-recs">${rows}</div>
        <button type="button" class="btn block fd-own-new" data-act="new-recipe">${icon('plus', { size: 18 })}Neues Gericht anlegen</button>
        ${ideasBtn}
        ${hasMark ? '' : '<p class="small muted fd-hint">Stern im Gericht oben rechts: Favorit, steht hier ganz oben. Schalter „Schnellauswahl“: Knopf ganz oben beim Essen.</p>'}`;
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
        const dishes = quickRecipes(dishFav);
        const items = favCands();
        list = [
          dishes.length ? `<div class="fd-res-head">${icon('chef-hat', { size: 14 })}Gerichte</div><div class="list fd-recs">${dishes.map(recipeRowHTML).join('')}</div>` : '',
          items.length ? `${dishes.length ? `<div class="fd-res-head">${icon('utensils', { size: 14 })}Lebensmittel</div>` : ''}<div class="list">${items.map((c) => rowHTML(c, lastGrams, state.cands)).join('')}</div>` : ''
        ].join('') || smallEmpty('star', 'Noch keine Favoriten', 'Öffne ein Gericht oder Lebensmittel und tippe oben rechts auf den Stern. Dann findest du es hier.');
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
        ? dishMatchesHTML(dishMatches(q)) + localSearchHTML(q, lastGrams, state.cands, online)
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
          const entry = store.add('foodLog', dishEntry({ name: e.name, items: e.items.map(normItem), meal: state.meal, date, ideaId: e.ideaId }));
          haptic();
          revealMeal(date, state.meal);
          undoToast(loggedText(entry) + cook(entry), [entry]);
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
      undoToast(loggedText(entry), [entry]);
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
        openDish({ recipeId: btn.dataset.id, title: 'Wie immer?', date, meal: state.meal, onAdded });
      } else if (act === 'open-dish') {
        openDish({ [btn.dataset.kind === 'recipe' ? 'recipeId' : 'ideaId']: btn.dataset.id, meal: state.meal, date, onAdded });
      } else if (act === 'ideas') {
        openIdeasSheet({ date, meal: state.meal, onAdded });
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
      } else if (q.length >= 2 && !resultsEl.querySelector('[data-act="pick"], [data-act="open-dish"]')) {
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
        if (state.query.trim() || state.tab !== 'own') renderResultsSoon();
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
      case 'toggle-fold': toggleFold(el); break;
      case 'toggle-dish': toggleDish(el); break;
      case 'dish-remember': rememberDishEntry(el.dataset.id); break;
      case 'add': openAddSheet({ meal: el.dataset.meal || mealForNow() }); break;
      case 'edit': editEntry(el.dataset.id); break;
      case 'repeat-prev': copyFrom(addDays(st.date, -1)); break;
      case 'copy-day': chooseSourceDay(null); break;
      case 'open-dish': openDish({ [el.dataset.kind === 'recipe' ? 'recipeId' : 'ideaId']: el.dataset.id }); break;
      case 'more-ideas': ideaPage += 1; haptic(); renderIdeas(); break;
      case 'all-ideas': openIdeasSheet(); break;
      case 'quick-fav': openDish({ recipeId: el.dataset.id, title: 'Wie immer?', meal: mealForNow() }); break;
      case 'plan-open': {
        const slot = store.get('mealPlan', el.dataset.id);
        const x = slot && modState.plan ? modState.plan.daySlots(slot.date, planApi).find((y) => y.slot.id === slot.id) : null;
        if (x) planApi.open(slot, x.factor !== 1 ? x.items : null);
        break;
      }
      case 'quick-setup': openDishEditor({ mode: 'recipe', quick: true }); break;
      case 'quick-hint-hide':
        store.setSetting('foodQuickHintHidden', true);
        toast('Hinweis ausgeblendet. Den Schalter „Schnellauswahl“ findest du in jedem gespeicherten Gericht.');
        break;
      case 'booster': {
        const food = findFood(el.dataset.food);
        if (food) openAmount(candFromDb(food), { mode: 'add', grams: Number(el.dataset.g) || 100, meal: mealForNow(), date: st.date });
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
  offs.push(store.subscribe('mealPlan', scheduleRefresh));

  // ---------- Start ----------

  render();
  syncUrl();

  // Module vorladen: Fehlt der Vorrat, verschwindet das Segment.
  Promise.all(Object.keys(MOD_LOADERS).map(loadMod)).then(() => {
    if (disposed) return;
    if (st.tab === 'today' && store.where('mealPlan', (x) => x.date === st.date).length) scheduleRefresh();
    if (modState.pantry === false || modState.plan === false) {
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
