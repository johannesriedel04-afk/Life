// Ernährung: Tagesansicht mit Kalorien-Ring & Makros, Hinzufügen (Suche, Scan, manuell, schnell),
// „Was kann ich noch essen?“, Tage/Mahlzeiten kopieren und Verlauf (Woche / Monat / 3 Monate).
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
import { searchFoods, findFood, calcNutrition, ideasFor, normalizeText } from '../data/foods.js';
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

const RANGES = [
  { id: 'week', label: 'Woche' },
  { id: 'month', label: 'Monat' },
  { id: '3m', label: '3 Monate' }
];

const SOURCE_LABELS = {
  db: 'Datenbank',
  off: 'Open Food Facts',
  custom: 'Eigenes Lebensmittel',
  quick: 'Schnell-Eintrag'
};

// Protein-Booster: typische proteinreiche Portionen aus der lokalen DB.
const BOOSTERS = [
  { id: 'skyr', g: 150, label: 'Skyr' },
  { id: 'magerquark', g: 250, label: 'Magerquark' },
  { id: 'whey-powder', g: 30, label: 'Whey-Shake' },
  { id: 'protein-pudding', g: 200, label: 'Proteinpudding' },
  { id: 'greek-yogurt-light', g: 170, label: 'Griech. Joghurt 0,2 %' },
  { id: 'cottage-cheese', g: 200, label: 'Hüttenkäse' },
  { id: 'tuna-can-water', g: 150, label: 'Thunfisch (Dose)' },
  { id: 'chicken-breast-cooked', g: 150, label: 'Hähnchenbrust' },
  { id: 'harzer', g: 100, label: 'Harzer Käse' },
  { id: 'egg', g: 110, label: '2 Eier' },
  { id: 'turkey-cold-cut', g: 100, label: 'Putenaufschnitt' },
  { id: 'beef-jerky', g: 25, label: 'Beef Jerky' },
  { id: 'protein-bar', g: 60, label: 'Proteinriegel' },
  { id: 'protein-drink', g: 330, label: 'Protein-Drink' },
  { id: 'tofu-smoked', g: 100, label: 'Räuchertofu' },
  { id: 'edamame', g: 100, label: 'Edamame' }
];

const MAX_GRAMS = 5000;

// ---------- kleine Helfer ----------

function num(v) {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
}

function r1(v) {
  return Math.round(num(v) * 10) / 10;
}

function per100Of(p) {
  return {
    kcal: num(p && p.kcal),
    protein: num(p && p.protein),
    carbs: num(p && p.carbs),
    fat: num(p && p.fat)
  };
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
  return {
    kcal: num(s.kcalGoal) > 0 ? num(s.kcalGoal) : 2800,
    protein: num(s.proteinGoal) > 0 ? num(s.proteinGoal) : 150,
    carbs: num(s.carbsGoal) > 0 ? num(s.carbsGoal) : 330,
    fat: num(s.fatGoal) > 0 ? num(s.fatGoal) : 85,
    weekStart: Number(s.weekStart) === 0 ? 0 : 1
  };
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

function plural(n, one, many) {
  return `${fmt.int(n)} ${n === 1 ? one : many}`;
}

function mealSegHTML(selected, cls = '') {
  return `<div class="segmented sm ${cls}" role="radiogroup" aria-label="Mahlzeit">${MEALS.map((m) => `
    <button type="button" role="radio" aria-checked="${m.id === selected}" class="${m.id === selected ? 'active' : ''}" data-act="meal" data-meal="${m.id}">${esc(m.short)}</button>`).join('')}
  </div>`;
}

function setSegActive(container, attr, value) {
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

// ---------- Lebensmittel-Kandidaten ----------
// Einheitliche Form für alles, was eingetragen werden kann:
// { key, kind:'db'|'custom'|'off'|'log'|'quick', source, ref, name, brand, barcode, per100, portions, customId, favKind, favRef, defaultG }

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

function candFromLog(e) {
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

function candLogKeys(c) {
  return [
    `${c.source}:${c.ref}`,
    c.customId ? `custom:${c.customId}` : null,
    c.barcode ? `off:${c.barcode}` : null
  ].filter(Boolean);
}

/** Map „source:ref“ → zuletzt gegessene Menge (g). */
function buildLastGrams() {
  const map = new Map();
  store.all('foodLog').forEach((e) => {
    if (e.source === 'quick' || !num(e.grams)) return;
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

function recentCands(limit = 30) {
  const logs = store.all('foodLog').sort((a, b) => num(b.createdAt) - num(a.createdAt));
  const seen = new Set();
  const out = [];
  for (const e of logs) {
    const c = candFromLog(e);
    if (seen.has(c.key)) continue;
    seen.add(c.key);
    if (c.kind !== 'quick' && num(e.grams) > 0) c.defaultG = num(e.grams);
    out.push(c);
    if (out.length >= limit) break;
  }
  return out;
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
  const n = calcNutrition(c.per100, g);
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
    per100: per100Of(c.per100),
    source: c.source,
    ref: c.ref ?? null,
    time: nowTime()
  };
}

function copyEntry(e, date) {
  const { id, createdAt, updatedAt, ...rest } = e;
  return { ...rest, date };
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

function boosterList(kcalLeft) {
  return BOOSTERS
    .map((b) => {
      const food = findFood(b.id);
      if (!food) return null;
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

// ---------- View ----------

export default {
  id: 'food',
  title: 'Essen',
  mount(root, params) {
    return mountFood(root, params);
  }
};

function mountFood(root, params) {
  const st = {
    view: params.get('view') === 'history' ? 'history' : 'day',
    date: isValidISO(params.get('date')) ? params.get('date') : todayISO(),
    range: RANGES.some((r) => r.id === params.get('range')) ? params.get('range') : 'week',
    at: isValidISO(params.get('at')) ? params.get('at') : todayISO(),
    pushed: false
  };
  let disposed = false;
  let addSheet = null;
  let topList = [];
  const offs = [];

  // ---------- URL & Rendering ----------

  function syncUrl(push = false) {
    const t = todayISO();
    const p = st.view === 'history'
      ? { view: 'history', range: st.range !== 'week' ? st.range : '', at: st.at !== t ? st.at : '' }
      : { date: st.date !== t ? st.date : '' };
    const hash = buildHash('food', p);
    if (location.hash === hash) return;
    if (push) {
      history.pushState(null, '', hash);
      st.pushed = true;
    } else {
      history.replaceState(history.state, '', hash);
    }
  }

  function render() {
    if (disposed) return;
    root.innerHTML = st.view === 'history' ? historyHTML() : dayHTML();
  }

  let queued = false;
  function scheduleRender() {
    if (queued || disposed) return;
    queued = true;
    queueMicrotask(() => {
      queued = false;
      render();
    });
  }

  function setDate(iso) {
    if (!isValidISO(iso) || iso === st.date) return;
    st.date = iso;
    syncUrl();
    render();
  }

  // ---------- Tagesansicht ----------

  function dayHTML() {
    const g = goals();
    const entries = sortEntries(store.byDate('foodLog', st.date));
    const tot = sumEntries(entries);
    const showIdeas = st.date >= todayISO();
    return `
      <header class="view-header">
        <h1 class="vh-title">Essen</h1>
        <div class="vh-actions">
          <button type="button" class="icon-btn" data-act="history" aria-label="Verlauf">${icon('chart')}</button>
          <button type="button" class="icon-btn" data-act="day-menu" aria-label="Weitere Aktionen">${icon('more')}</button>
        </div>
      </header>
      <div class="view-body">
        ${dateNavHTML()}
        ${summaryHTML(tot, g)}
        ${entries.length ? '' : emptyDayHTML()}
        ${MEALS.map((m) => mealHTML(m, entries.filter((e) => mealOf(e) === m.id))).join('')}
        ${showIdeas ? ideasHTML(tot, g) : ''}
      </div>
      <button type="button" class="fab" data-act="add" aria-label="Essen hinzufügen">${icon('plus')}</button>`;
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

  function summaryHTML(tot, g) {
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
      </section>`;
  }

  function emptyDayHTML() {
    const prev = addDays(st.date, -1);
    const prevCount = store.byDate('foodLog', prev).length;
    const isToday = st.date === todayISO();
    return `
      <div class="card pad fd-empty-day">
        <div class="empty-icon">${icon('food')}</div>
        <div class="fd-empty-text">
          <div class="bold">${isToday ? 'Heute noch nichts eingetragen' : 'An diesem Tag ist nichts eingetragen'}</div>
          <div class="small muted">Tippe bei einer Mahlzeit auf „Hinzufügen“, scanne einen Barcode oder übernimm einen anderen Tag.</div>
        </div>
        <div class="fd-empty-actions">
          ${prevCount ? `<button type="button" class="btn sm" data-act="repeat-prev">${icon('repeat', { size: 16 })}${isToday ? 'Gestern' : 'Vortag'} wiederholen</button>` : ''}
          <button type="button" class="btn sm" data-act="copy-day">${icon('copy', { size: 16 })}Anderen Tag kopieren</button>
        </div>
      </div>`;
  }

  function entryRowHTML(e) {
    const qty = e.source === 'quick' || !num(e.grams) ? 'Schnell-Eintrag' : fmt.g(e.grams);
    const sub = [e.brand, qty].filter(Boolean).map(esc).join(' · ');
    return `<button type="button" class="list-item tappable fd-entry" data-act="edit" data-id="${esc(e.id)}">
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

  function mealHTML(m, list) {
    const s = sumEntries(list);
    return `
      <section class="section fd-meal" data-meal="${m.id}">
        <div class="section-head">
          <h2 class="section-title">${esc(m.label)}</h2>
          <div class="fd-meal-head-end">
            ${list.length ? `<span class="fd-meal-sum num">${esc(fmt.kcal(s.kcal))} · ${esc(protTxt(s.protein))}</span>` : ''}
            <button type="button" class="icon-btn sm plain" data-act="meal-menu" data-meal="${m.id}" aria-label="Optionen für ${esc(m.label)}">${icon('more', { size: 18 })}</button>
          </div>
        </div>
        <div class="list">
          ${list.map(entryRowHTML).join('')}
          <button type="button" class="list-item tappable fd-add-row" data-act="add" data-meal="${m.id}">
            <span class="li-icon">${icon('plus', { size: 18 })}</span>
            <span class="li-main"><span class="li-title">Hinzufügen</span></span>
          </button>
        </div>
      </section>`;
  }

  function ideasHTML(tot, g) {
    const kcalLeft = Math.round(g.kcal - tot.kcal);
    const pLeft = r1(g.protein - tot.protein);
    let content;
    if (kcalLeft <= 0 && pLeft <= 0) {
      content = `<div class="card pad fd-ideas-done">
        <div class="empty-icon">${icon('trophy')}</div>
        <div><div class="bold">Ziele für den Tag erreicht</div><div class="small muted">Kalorien und Protein sind drin – stark!</div></div>
      </div>`;
    } else {
      const ideas = kcalLeft > 0
        ? ideasFor({ proteinLeft: Math.max(0, pLeft), kcalLeft, limit: 4 })
        : [];
      const boosters = pLeft > 0 ? boosterList(kcalLeft > 0 ? kcalLeft : 0) : [];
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
          <button type="button" data-act="all-ideas">Alle Ideen</button>
        </div>
        ${content}
      </section>`;
  }

  // ---------- Verlauf ----------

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
    render();
  }

  function historyHTML() {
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

    const seg = `<div class="segmented fd-range" role="tablist" aria-label="Zeitraum">${RANGES.map((r) => `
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

      // Am häufigsten gegessen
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

    return `
      <header class="view-header">
        <button type="button" class="vh-back" data-act="back">${icon('chevron-left')}Essen</button>
        <h1 class="vh-title">Verlauf</h1>
      </header>
      <div class="view-body">
        ${seg}
        ${nav}
        ${content}
      </div>`;
  }

  function goHistory() {
    st.view = 'history';
    st.at = st.date;
    syncUrl(true);
    render();
    window.scrollTo(0, 0);
  }

  function goBack() {
    if (st.pushed) {
      history.back();
      return;
    }
    st.view = 'day';
    syncUrl();
    render();
    window.scrollTo(0, 0);
  }

  function openDay(iso) {
    if (!isValidISO(iso)) return;
    st.view = 'day';
    st.date = iso;
    syncUrl(true);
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
    const days = [...byDay.keys()].sort().reverse().slice(0, 8);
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
    const v = await actionSheet({
      title: fmtDate(st.date, 'long'),
      actions: [
        {
          label: isToday ? 'Gestern wiederholen' : 'Vortag wiederholen',
          sub: prevCount ? `${plural(prevCount, 'Eintrag', 'Einträge')} vom ${fmtDate(prev, 'medium')}` : 'Am Vortag ist nichts eingetragen',
          icon: icon('repeat'),
          value: 'repeat',
          disabled: !prevCount
        },
        { label: 'Von anderem Tag kopieren …', icon: icon('copy'), value: 'copy' },
        { label: 'Verlauf ansehen', icon: icon('chart'), value: 'history' },
        { label: 'Tag leeren', icon: icon('trash'), value: 'clear', danger: true, disabled: !entries.length }
      ]
    });
    if (!v || disposed) return;
    if (v === 'repeat') copyFrom(prev);
    else if (v === 'copy') chooseSourceDay(null);
    else if (v === 'history') goHistory();
    else if (v === 'clear') {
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
    else if (v === 'prev') copyFrom(prev, meal);
    else if (v === 'copy') chooseSourceDay(meal);
    else if (v === 'clear') clearEntries(entries, m.label);
  }

  // ---------- Ideen ----------

  function remaining() {
    const g = goals();
    const tot = sumEntries(store.byDate('foodLog', st.date));
    return { kcal: Math.round(g.kcal - tot.kcal), protein: r1(g.protein - tot.protein) };
  }

  async function logIdea(id) {
    const idea = ideasFor().find((i) => i.id === id);
    if (!idea) return;
    const lines = idea.items.map((it) => `• ${it.name} – ${fmt.g(it.g)}`).join('\n');
    const ok = await confirmDialog({
      title: idea.name,
      message: `${lines}\n\nZusammen ${fmt.kcal(idea.totals.kcal)} · ${fmt.g(idea.totals.protein)} Protein. Wird bei „${mealInfo(idea.meal).label}“ eingetragen.`,
      confirmText: 'Eintragen'
    });
    if (!ok || disposed) return;
    const added = idea.items.map((it) => {
      const f = findFood(it.foodId);
      return f ? store.add('foodLog', makeEntry(candFromDb(f), it.g, idea.meal, st.date)) : null;
    }).filter(Boolean);
    haptic();
    undoToast(`${idea.name} eingetragen`, added);
  }

  function openIdeasSheet() {
    const left = remaining();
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
        meal: filter || null
      });
      box.innerHTML = `
        <div class="segmented sm" role="tablist" aria-label="Mahlzeit filtern">
          ${[['', 'Alle'], ...MEALS.map((m) => [m.id, m.short])].map(([id, l]) => `
            <button type="button" role="tab" aria-selected="${id === filter}" class="${id === filter ? 'active' : ''}" data-act="filter" data-filter="${id}">${esc(l)}</button>`).join('')}
        </div>
        <p class="small muted fd-hint">Sortiert danach, wie gut sie zu deinen restlichen ${esc(fmt.kcal(Math.max(0, left.kcal)))} und ${esc(fmt.g(Math.max(0, left.protein)))} Protein passen. Tippen trägt alle Zutaten ein.</p>
        <div class="list">${list.map(ideaRowHTML).join('')}</div>`;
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
        { name: 'kcal', label: 'Kalorien (kcal)', type: 'number', value: src.kcal ?? null, required: true, min: 0, max: 10000, step: 1, half: true, autofocus: !entry },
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
    const base = food ? { ...food, ...per100Of(food.per100) } : { ...prefill, ...per100Of(prefill.per100) };
    let draft = {
      name: base.name || '',
      brand: base.brand || '',
      kcal: food || num(base.kcal) > 0 ? num(base.kcal) : null,
      protein: food || prefill.per100 ? num(base.protein) : null,
      carbs: food || prefill.per100 ? num(base.carbs) : null,
      fat: food || prefill.per100 ? num(base.fat) : null,
      servingG: num(base.servingG) > 0 ? num(base.servingG) : null,
      barcode: base.barcode || ''
    };
    for (;;) {
      const v = await formSheet({
        title: food ? 'Lebensmittel bearbeiten' : (prefill.title || 'Lebensmittel anlegen'),
        fields: [
          { name: 'name', label: 'Name', value: draft.name, required: true, placeholder: 'z. B. Proteinriegel Cookie', maxlength: 80, autofocus: !food && !draft.name },
          { name: 'brand', label: 'Marke', value: draft.brand, placeholder: 'optional', maxlength: 60 },
          { name: 'kcal', label: 'kcal pro 100 g', type: 'number', value: draft.kcal, required: true, min: 0, max: 900, half: true, autofocus: !food && Boolean(draft.name) },
          { name: 'protein', label: 'Protein pro 100 g', type: 'number', value: draft.protein, min: 0, max: 100, half: true, placeholder: '0' },
          { name: 'carbs', label: 'Kohlenhydrate / 100 g', type: 'number', value: draft.carbs, min: 0, max: 100, half: true, placeholder: '0' },
          { name: 'fat', label: 'Fett pro 100 g', type: 'number', value: draft.fat, min: 0, max: 100, half: true, placeholder: '0' },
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
      const data = {
        name: v.name,
        brand: v.brand || '',
        barcode: digits ? normalizeBarcode(digits) : '',
        per100: { kcal: Math.round(num(v.kcal) * 10) / 10, protein: r1(v.protein), carbs: r1(v.carbs), fat: r1(v.fat) },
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
   * ctx: { mode:'add'|'edit', meal, date, grams, entry, onAdded(entry), onMeal(meal) }
   */
  function openAmount(cand, ctx = {}) {
    const mode = ctx.mode === 'edit' ? 'edit' : 'add';
    const date = ctx.date || st.date;
    let c = cand;
    const s = {
      grams: num(ctx.grams) > 0 ? num(ctx.grams) : defaultGrams(c, buildLastGrams()),
      meal: MEAL_IDS.includes(ctx.meal) ? ctx.meal : mealForNow()
    };
    const per = per100Of(c.per100);
    const portions = portionsFor(c);
    const canFav = mode === 'add' || c.kind === 'db' || c.kind === 'custom';
    const fav = isFav(c);
    const metaParts = [c.brand, SOURCE_LABELS[c.source] || ''].filter(Boolean);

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
        <div class="field">
          <label>Mahlzeit</label>
          ${mealSegHTML(s.meal, 'fd-amt-meals')}
        </div>
        ${c.kind === 'custom' ? `<button type="button" class="link fd-edit-food" data-act="edit-food">${icon('edit', { size: 16 })}Lebensmittel bearbeiten</button>` : ''}
      </div>`;

    const footer = mode === 'edit'
      ? `<button type="button" class="btn danger" data-act="delete">${icon('trash', { size: 18 })}Löschen</button>
         <button type="button" class="btn primary" data-act="save">Speichern</button>`
      : '<button type="button" class="btn primary" data-act="save">Hinzufügen</button>';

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
        try { input.focus(); } catch (e) { /* ignorieren */ }
        return;
      }
      if (mode === 'edit') {
        const n = calcNutrition(per, g);
        store.update('foodLog', ctx.entry.id, { grams: r1(g), meal: s.meal, ...n });
        haptic();
        sheet.close();
        return;
      }
      if (c.kind === 'off' || c.kind === 'log') c = ensureCustom(c);
      const entry = store.add('foodLog', makeEntry(c, g, s.meal, date));
      haptic();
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

  function editEntry(id) {
    const e = store.get('foodLog', id);
    if (!e) return;
    if (e.source === 'quick' || !e.per100) {
      quickForm({ entry: e });
      return;
    }
    const base = candFromLog(e);
    const cand = { ...base, name: e.name || base.name, brand: e.brand || '', per100: per100Of(e.per100) };
    openAmount(cand, { mode: 'edit', entry: e, meal: mealOf(e), grams: num(e.grams) || 100, date: e.date });
  }

  // ---------- Hinzufügen-Sheet ----------

  function openAddSheet({ meal = mealForNow() } = {}) {
    if (addSheet) return;
    const date = st.date;
    const state = {
      meal: MEAL_IDS.includes(meal) ? meal : mealForNow(),
      tab: 'recent',
      query: '',
      online: { status: 'idle', items: [], error: '', query: '' },
      added: [],
      cands: new Map()
    };
    let ctrl = null;
    let closed = false;
    const t = todayISO();

    const body = `
      <div class="fd-add">
        <div class="fd-add-top">
          <label class="search">
            ${icon('search')}
            <input type="search" class="fd-q" placeholder="Lebensmittel suchen" enterkeyhint="search" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" aria-label="Lebensmittel suchen">
            <button type="button" class="icon-btn sm plain search-end hidden" data-act="clear" aria-label="Suche leeren">${icon('x', { size: 18 })}</button>
          </label>
          <div class="fd-add-actions">
            <button type="button" class="btn fd-action" data-act="scan">${icon('barcode')}<span>Scannen</span></button>
            <button type="button" class="btn fd-action" data-act="manual">${icon('edit')}<span>Anlegen</span></button>
            <button type="button" class="btn fd-action" data-act="quick">${icon('zap')}<span>Schnell</span></button>
          </div>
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
      autofocus: finePointer() ? '.fd-q' : null,
      onClose: () => {
        closed = true;
        if (ctrl) ctrl.abort();
        ctrl = null;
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

    const ctxFor = () => ({
      mode: 'add',
      meal: state.meal,
      date,
      onAdded: (entry) => { state.added.push(entry.id); renderTally(); },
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

    function rowHTML(cand, lastGrams) {
      state.cands.set(cand.key, cand);
      let qty;
      let n;
      if (cand.kind === 'quick') {
        qty = 'Schnell-Eintrag';
        n = cand.quick;
      } else {
        const g = defaultGrams(cand, lastGrams);
        qty = fmt.g(g);
        n = calcNutrition(cand.per100, g);
      }
      const line = [cand.brand, qty, fmt.kcal(n.kcal), protTxt(n.protein)].filter(Boolean).map(esc).join(' · ');
      return `<div class="list-item fd-row">
        <button type="button" class="fd-row-main" data-act="pick" data-key="${esc(cand.key)}">
          <span class="li-main">
            <span class="li-title">${esc(cand.name)}</span>
            <span class="li-sub">${line}</span>
          </span>
        </button>
        <button type="button" class="icon-btn sm fd-row-add" data-act="quick-add" data-key="${esc(cand.key)}" aria-label="${esc(cand.name)}, ${esc(qty)} direkt hinzufügen">${icon('plus', { size: 18 })}</button>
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

    function tabHTML(lastGrams) {
      const tabs = `<div class="segmented sm fd-tabs" role="tablist" aria-label="Liste">${[['recent', 'Zuletzt'], ['fav', 'Favoriten'], ['own', 'Eigene']].map(([id, l]) => `
        <button type="button" role="tab" aria-selected="${state.tab === id}" class="${state.tab === id ? 'active' : ''}" data-act="tab" data-tab="${id}">${l}</button>`).join('')}</div>`;
      let list;
      if (state.tab === 'recent') {
        const items = recentCands(30);
        list = items.length
          ? `<div class="list">${items.map((c) => rowHTML(c, lastGrams)).join('')}</div>`
          : smallEmpty('history', 'Noch nichts gegessen', 'Such oben nach einem Lebensmittel oder scanne einen Barcode. Was du einträgst, landet hier für den schnellen Zugriff.');
      } else if (state.tab === 'fav') {
        const items = favCands();
        list = items.length
          ? `<div class="list">${items.map((c) => rowHTML(c, lastGrams)).join('')}</div>`
          : smallEmpty('star', 'Noch keine Favoriten', 'Tippe beim Hinzufügen auf den Stern, um ein Lebensmittel hier zu sammeln.');
      } else {
        const items = ownCands();
        list = items.length
          ? `<div class="list">${items.map((c) => rowHTML(c, lastGrams)).join('')}</div>
             <button type="button" class="btn block fd-own-new" data-act="manual">${icon('plus', { size: 18 })}Neues Lebensmittel anlegen</button>`
          : smallEmpty('note', 'Keine eigenen Lebensmittel', 'Leg Produkte selbst an oder scanne einen Barcode – sie werden hier gespeichert.',
            `<button type="button" class="btn primary" data-act="manual">${icon('plus', { size: 18 })}Lebensmittel anlegen</button>`);
      }
      return tabs + list;
    }

    function onlineHTML(q, isCode, lastGrams) {
      const o = state.online;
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
      if (!o.items.length) {
        return `<div class="fd-online-state muted">
          <span class="grow small">Bei Open Food Facts nichts gefunden.</span>
          <button type="button" class="btn sm" data-act="manual">Selbst anlegen</button>
        </div>`;
      }
      return `<div class="fd-res-head">${icon('external-link', { size: 14 })}Open Food Facts</div>
        <div class="list">${o.items.map((it) => rowHTML(candFromOff(it), lastGrams)).join('')}</div>`;
    }

    function searchHTML(q, lastGrams) {
      const toks = normalizeText(q).split(' ').filter(Boolean);
      const customs = toks.length
        ? store.all('customFoods').filter((cf) => {
          const hay = ` ${normalizeText(`${cf.name} ${cf.brand || ''} ${cf.barcode || ''}`)}`;
          return toks.every((tok) => hay.includes(tok));
        }).slice(0, 12)
        : [];
      const db = searchFoods(q, { limit: 25 });
      const local = [...customs.map(candFromCustom), ...db.map(candFromDb)];
      const digits = q.replace(/\s/g, '');
      const isCode = /^\d{6,14}$/.test(digits);
      const localHtml = local.length
        ? `<div class="fd-res-head">${icon('list', { size: 14 })}Lokal</div><div class="list">${local.map((c) => rowHTML(c, lastGrams)).join('')}</div>`
        : `<p class="small muted fd-noresult">Nichts in der lokalen Datenbank gefunden${isCode ? '' : ' – probier die Online-Suche'}.</p>`;
      return localHtml + onlineHTML(isCode ? digits : q, isCode, lastGrams) +
        `<div class="fd-res-foot"><button type="button" class="link" data-act="manual">Nicht dabei? Selbst anlegen</button></div>`;
    }

    function renderResults() {
      if (closed) return;
      state.cands.clear();
      const lastGrams = buildLastGrams();
      const q = state.query.trim();
      resultsEl.innerHTML = q ? searchHTML(q, lastGrams) : tabHTML(lastGrams);
    }
    const renderResultsSoon = debounce(renderResults, 90);

    async function runOnline() {
      const q = state.query.trim();
      if (q.length < 2) return;
      if (ctrl) ctrl.abort();
      const my = new AbortController();
      ctrl = my;
      state.online = { status: 'loading', items: [], error: '', query: q };
      renderResults();
      try {
        const items = await searchOnline(q, { signal: my.signal, limit: 25 });
        if (closed || ctrl !== my) return;
        state.online = { status: 'done', items, error: '', query: q };
      } catch (e) {
        if (closed || ctrl !== my) return;
        if (e && (e.code === 'aborted' || e.name === 'AbortError')) {
          state.online = { status: 'idle', items: [], error: '', query: '' };
        } else {
          state.online = { status: 'error', items: [], error: (e && e.message) || 'Unbekannter Fehler.', query: q };
        }
      }
      if (ctrl === my) ctrl = null;
      renderResults();
    }

    function quickAdd(cand) {
      let c = cand;
      if (c.kind === 'off' || c.kind === 'log') c = ensureCustom(c);
      const g = c.kind === 'quick' ? 0 : defaultGrams(cand, buildLastGrams());
      const entry = store.add('foodLog', makeEntry(c, g, state.meal, date));
      state.added.push(entry.id);
      haptic();
      undoToast(`„${entry.name}“${g ? ` (${fmt.g(g)})` : ''} → ${mealInfo(state.meal).short}`, [entry]);
      renderTally();
    }

    on(el, 'click', '[data-act]', (e, btn) => {
      const act = btn.dataset.act;
      if (act === 'done') {
        sheet.close();
      } else if (act === 'clear') {
        input.value = '';
        state.query = '';
        if (ctrl) ctrl.abort();
        clearBtn.classList.add('hidden');
        renderResults();
        try { input.focus(); } catch (err) { /* ignorieren */ }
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
          quickForm({ prefill: { name: c.name, ...c.quick }, meal: state.meal, date, onAdded: (entry) => { state.added.push(entry.id); renderTally(); } });
        } else {
          openAmount(c, ctxFor());
        }
      } else if (act === 'quick-add') {
        const c = state.cands.get(btn.dataset.key);
        if (c) quickAdd(c);
      } else if (act === 'online') {
        runOnline();
      } else if (act === 'online-cancel') {
        if (ctrl) ctrl.abort();
      } else if (act === 'lookup-code') {
        handleBarcode(state.query.replace(/\s/g, ''), ctxFor());
      } else if (act === 'scan') {
        scanFlow(ctxFor());
      } else if (act === 'manual') {
        const q = state.query.trim();
        const isCode = /^\d{6,14}$/.test(q.replace(/\s/g, ''));
        createThenAmount(isCode ? { barcode: q.replace(/\s/g, '') } : { name: q }, ctxFor());
      } else if (act === 'quick') {
        quickForm({ meal: state.meal, date, onAdded: (entry) => { state.added.push(entry.id); renderTally(); } });
      }
    });

    input.addEventListener('input', () => {
      state.query = input.value;
      clearBtn.classList.toggle('hidden', !input.value);
      if (state.online.query && state.online.query !== state.query.trim()) {
        if (ctrl) ctrl.abort();
        ctrl = null;
        state.online = { status: 'idle', items: [], error: '', query: '' };
      }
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
      } else if (q.length >= 2 && !resultsEl.querySelector('[data-act="pick"]')) {
        runOnline();
      }
      input.blur();
    });

    const unsubs = [
      store.subscribe('foodLog', () => {
        renderTally();
        if (!state.query.trim() && state.tab === 'recent') renderResultsSoon();
      }),
      store.subscribe('favorites', () => { if (!state.query.trim() && state.tab === 'fav') renderResultsSoon(); }),
      store.subscribe('customFoods', () => renderResultsSoon())
    ];

    const api = { sheet };
    addSheet = api;
    renderResults();
    renderTally();
  }

  // ---------- Events ----------

  offs.push(on(root, 'click', '[data-act]', (e, el) => {
    const act = el.dataset.act;
    switch (act) {
      case 'prev-day': haptic(); setDate(addDays(st.date, -1)); break;
      case 'next-day': haptic(); setDate(addDays(st.date, 1)); break;
      case 'today': setDate(todayISO()); break;
      case 'pick-date':
        if (finePointer() && typeof el.showPicker === 'function') {
          try { el.showPicker(); } catch (err) { /* Browser öffnet selbst */ }
        }
        break;
      case 'history': goHistory(); break;
      case 'back': goBack(); break;
      case 'day-menu': dayMenu(); break;
      case 'meal-menu': mealMenu(el.dataset.meal); break;
      case 'add': openAddSheet({ meal: el.dataset.meal || mealForNow() }); break;
      case 'edit': editEntry(el.dataset.id); break;
      case 'repeat-prev': copyFrom(addDays(st.date, -1)); break;
      case 'copy-day': chooseSourceDay(null); break;
      case 'idea': logIdea(el.dataset.idea); break;
      case 'all-ideas': openIdeasSheet(); break;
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
          render();
        }
        break;
      case 'prev-period': haptic(); shiftPeriod(-1); break;
      case 'next-period': if (!el.disabled) { haptic(); shiftPeriod(1); } break;
      case 'open-day': openDay(el.dataset.date); break;
      case 'top-add': {
        const item = topList[Number(el.dataset.idx)];
        if (!item) break;
        const t = todayISO();
        const last = item.last;
        if (last.source === 'quick' || !last.per100) {
          quickForm({ prefill: { name: last.name, kcal: last.kcal, protein: last.protein, carbs: last.carbs, fat: last.fat }, meal: mealOf(last), date: t });
        } else {
          openAmount(candFromLog(last), { mode: 'add', grams: num(last.grams) || null, meal: mealOf(last), date: t });
        }
        break;
      }
      default: break;
    }
  }));

  offs.push(on(root, 'change', '.fd-date-input', (e, el) => {
    if (isValidISO(el.value)) setDate(el.value);
  }));

  offs.push(store.subscribe('foodLog', scheduleRender));
  offs.push(store.subscribe('settings', scheduleRender));

  // ---------- Start ----------

  render();

  if (st.view === 'day' && params.get('add')) {
    const m = params.get('meal');
    syncUrl();
    openAddSheet({ meal: MEAL_IDS.includes(m) ? m : mealForNow() });
  }

  return () => {
    disposed = true;
    offs.forEach((off) => { try { off(); } catch (e) { /* ignorieren */ } });
    if (addSheet) addSheet.sheet.close();
  };
}
