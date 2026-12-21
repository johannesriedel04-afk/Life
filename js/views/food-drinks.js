// Essen-Insights: Alkohol – Tageskarte, Getränke-Auswahl (Sheet) und Bearbeiten von Getränke-Einträgen.
// Getränke landen als normale foodLog-Einträge (source 'alcohol', alcoholG, drinkType) und zählen zu den kcal.
//
// Exporte:
//   mountDrinksCard(el, { date })  → cleanup
//   openDrinkSheet(date, { meal } = {})       → Promise<Eintrag|null>
//   editDrinkEntry(entryOrId)                  → Promise<void>  (Menge/Mahlzeit ändern, löschen)
//   scaleDrinkEntry(entry, ml)                 → Patch { grams, kcal, carbs, sugar, alcoholG, … } für eine neue Menge
//   drinkTotals(entries)                       → { count, alcoholG, standard, kcal }
//   isDrinkEntry(entry)                        → Boolean
//   lastLogged(match)                          → ISO | null  (letzter Tag <= heute mit passendem foodLog-Eintrag)
//   lastLoggedText(iso, today?)                → 'vor 3 Tagen (12.12.)' | 'Noch nie eingetragen'  (auch von food.js genutzt)
import { store } from '../core/store.js';
import { esc, on, openSheet, toast, fmt, haptic } from '../core/ui.js';
import { icon } from '../core/icons.js';
import { todayISO, fmtDate, nowTime, timeToMin, isValidISO, daysBetween } from '../core/date.js';
import {
  DRINKS, DRINK_TYPES, findDrink, customDrink, drinkLogFields, standardDrinks, alcoholGrams, drinkKcal
} from '../data/drinks.js';
import { normalizeText } from '../data/foods.js';

const MEALS = [
  { id: 'breakfast', short: 'Frühstück' },
  { id: 'lunch', short: 'Mittag' },
  { id: 'dinner', short: 'Abend' },
  { id: 'snack', short: 'Snacks' }
];
const MEAL_IDS = MEALS.map((m) => m.id);
const DEFAULT_QUICK = ['beer-05', 'wine-white-02', 'aperol-spritz', 'longdrink'];
const QUICK_COUNT = 4;
const MAX_ML = 5000;

// ---------- Helfer ----------

function num(v) {
  if (v === null || v === undefined || v === '') return 0;
  const n = typeof v === 'number' ? v : Number(String(v).replace(',', '.'));
  return Number.isFinite(n) ? n : 0;
}

const r1 = (n) => Math.round(num(n) * 10) / 10;

export function isDrinkEntry(e) {
  return Boolean(e) && (e.source === 'alcohol' || (e.alcoholG !== undefined && e.alcoholG !== null && num(e.alcoholG) > 0));
}

/** Summe für eine Liste von foodLog-Einträgen (nur Alkohol-Einträge zählen). */
export function drinkTotals(entries) {
  const list = (Array.isArray(entries) ? entries : []).filter(isDrinkEntry);
  const alcoholG = r1(list.reduce((s, e) => s + num(e.alcoholG), 0));
  return {
    count: list.length,
    alcoholG,
    standard: standardDrinks(alcoholG),
    kcal: Math.round(list.reduce((s, e) => s + num(e.kcal), 0))
  };
}

/** Letzter Tag (nicht in der Zukunft), an dem match(eintrag) zutrifft. Liest ohne Kopien – match darf nichts ändern. */
export function lastLogged(match, today = todayISO()) {
  let last = null;
  store.where('foodLog', (e) => {
    if (typeof e.date === 'string' && e.date <= today && (last === null || e.date > last) && match(e) && isValidISO(e.date)) last = e.date;
    return false;
  });
  return last;
}

export function lastLoggedText(iso, today = todayISO()) {
  if (!iso) return 'Noch nie eingetragen';
  const n = daysBetween(iso, today);
  if (n <= 0) return 'heute';
  const day = fmtDate(iso, iso.slice(0, 4) === today.slice(0, 4) ? 'short' : 'numeric');
  let ago;
  if (n === 1) ago = 'gestern';
  else if (n < 14) ago = `vor ${n} Tagen`;
  else if (n < 62) ago = `vor ${Math.floor(n / 7)} Wochen`;
  else if (n < 365) ago = `vor ${Math.floor(n / 30.44)} Monaten`;
  else ago = n < 731 ? 'vor über 1 Jahr' : `vor über ${Math.floor(n / 365.25)} Jahren`;
  return `${ago} (${day})`;
}

const drinkNameKey = (name) => normalizeText(String(name || '').replace(/^\d+(?:[.,]\d+)?\s*×\s*/, ''));

/** „Zuletzt getrunken“ für ein Getränk: über ref, ersatzweise über den Namen. exceptId = gerade bearbeiteter Eintrag. */
function lastDrunkHTML(d, exceptId = '') {
  const id = d.id && d.id !== 'custom' ? d.id : '';
  const key = drinkNameKey(d.name);
  const last = lastLogged((e) => e.id !== exceptId && isDrinkEntry(e) && ((id && e.ref === id) || (!e.ref && drinkNameKey(e.name) === key)));
  if (!last && exceptId) return '';
  return `<div class="li-sub">${last ? 'Zuletzt getrunken: ' : ''}${esc(lastLoggedText(last))}</div>`;
}

/** Mahlzeit passend zur Uhrzeit – Getränke landen meist bei „Snacks“. */
function mealForDrink() {
  const m = timeToMin(nowTime());
  if (m >= 690 && m < 870) return 'lunch';     // 11:30–14:30
  if (m >= 1050 && m < 1290) return 'dinner';  // 17:30–21:30
  return 'snack';
}

function fmtStd(n) {
  const v = r1(n);
  return `${fmt.num(v, 1)} ${v === 1 ? 'Glas' : 'Gläser'}`;
}

function drinkSub(d) {
  return `${fmt.num(d.abv, 1)} % · ${fmt.num(d.alcoholG, 1)} g Alkohol · ${fmt.kcal(d.kcal)}`;
}

function typeIcon(type) {
  if (type === 'beer' || type === 'cider') return 'beer';
  if (type === 'shot' || type === 'longdrink') return 'glass-water';
  return 'wine';
}

/** Basis-Getränk eines Eintrags (Katalog oder aus den gespeicherten Werten rekonstruiert). */
function baseDrinkOf(e) {
  const d = e && e.ref ? findDrink(e.ref) : null;
  if (d) return d;
  const p = e && e.per100 ? e.per100 : {};
  const ml = num(e && e.grams) > 0 ? num(e.grams) : 100;
  const alc = num(p.alcohol) > 0 ? (num(p.alcohol) * ml) / 100 : num(e && e.alcoholG);
  const abv = ml > 0 ? (alc / 0.8 / ml) * 100 : 0;
  return customDrink({
    name: String((e && e.name) || 'Getränk').replace(/^\d+(?:[.,]\d+)?\s*×\s*/, ''),
    ml,
    abv: r1(abv),
    carbs: num(p.carbs) > 0 ? (num(p.carbs) * ml) / 100 : num(e && e.carbs),
    sugar: num(p.sugar) > 0 ? (num(p.sugar) * ml) / 100 : num(e && e.sugar),
    type: (e && e.drinkType) || 'other'
  });
}

/**
 * Patch für eine neue Menge (ml) eines Getränke-Eintrags. Alkohol, kcal, KH und Zucker
 * werden über per100 (bzw. die gespeicherten Werte) mitskaliert.
 */
export function scaleDrinkEntry(entry, ml) {
  const e = entry || {};
  const newMl = Math.max(0, Math.min(MAX_ML, num(ml)));
  const oldMl = num(e.grams);
  const p = e.per100 && typeof e.per100 === 'object' ? e.per100 : null;
  const f = oldMl > 0 ? newMl / oldMl : 0;
  const scaleField = (key, digits) => {
    let v;
    if (p && p[key] !== undefined && p[key] !== null && p[key] !== '') v = (num(p[key]) * newMl) / 100;
    else v = num(e[key]) * f;
    return digits === 0 ? Math.round(v) : r1(v);
  };
  const base = e.ref ? findDrink(e.ref) : null;
  const fromBase = Boolean(base && base.ml > 0 && e.source === 'alcohol');
  const fb = fromBase ? newMl / base.ml : 0;
  let alcoholG;
  if (fromBase) alcoholG = r1(base.alcoholG * fb);
  else if (p && num(p.alcohol) > 0) alcoholG = r1((num(p.alcohol) * newMl) / 100);
  else alcoholG = r1(num(e.alcoholG) * f);
  let name = e.name || 'Getränk';
  if (base && base.ml > 0) {
    const count = Math.round((newMl / base.ml) * 10) / 10;
    name = count === 1 ? base.name : `${String(count).replace('.', ',')} × ${base.name}`;
  }
  const carbs = fromBase ? r1(base.carbs * fb) : scaleField('carbs', 1);
  const isAlcohol = e.source === 'alcohol';
  const opt = (key, digits) => (e[key] === undefined || e[key] === null || e[key] === '' ? (isAlcohol ? 0 : e[key]) : scaleField(key, digits));
  return {
    name,
    grams: Math.round(newMl),
    kcal: isAlcohol ? drinkKcal(alcoholG, carbs) : scaleField('kcal', 0),
    carbs,
    sugar: fromBase ? r1(base.sugar * fb) : scaleField('sugar', 1),
    protein: isAlcohol ? 0 : scaleField('protein', 1),
    fat: isAlcohol ? 0 : scaleField('fat', 1),
    fiber: opt('fiber', 1),
    salt: opt('salt', 1),
    alcoholG
  };
}

/** Häufigste Getränke des Nutzers (nach Anzahl Einträge), aufgefüllt mit Standards. */
function frequentDrinks(limit = QUICK_COUNT) {
  const counts = new Map();
  store.where('foodLog', (e) => e.source === 'alcohol' && typeof e.ref === 'string' && e.ref).forEach((e) => {
    if (!findDrink(e.ref)) return;
    counts.set(e.ref, (counts.get(e.ref) || 0) + 1);
  });
  const ids = [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([id]) => id);
  DEFAULT_QUICK.forEach((id) => { if (!ids.includes(id)) ids.push(id); });
  return ids.slice(0, limit).map(findDrink).filter(Boolean);
}

function addDrink(drink, count, date, meal) {
  const fields = drinkLogFields(drink, count);
  const entry = store.add('foodLog', {
    ...fields,
    date: isValidISO(date) ? date : todayISO(),
    meal: MEAL_IDS.includes(meal) ? meal : mealForDrink(),
    time: nowTime()
  });
  haptic();
  toast(`${fields.name} eingetragen`, {
    actionText: 'Rückgängig',
    onAction: () => store.remove('foodLog', entry.id)
  });
  return entry;
}

function stepperHTML(value, label) {
  return `
    <div class="stepper fx-stepper" data-stepper>
      <button type="button" data-act="dec" aria-label="Weniger">${icon('minus', { size: 18 })}</button>
      <input type="text" inputmode="decimal" autocomplete="off" enterkeyhint="done" value="${esc(fmt.num(value, 1))}" aria-label="${esc(label)}">
      <button type="button" data-act="inc" aria-label="Mehr">${icon('plus', { size: 18 })}</button>
    </div>`;
}

function mealSeg(selected) {
  return `<div class="segmented fx-meal-seg" role="radiogroup" aria-label="Mahlzeit">
    ${MEALS.map((m) => `<button type="button" role="radio" aria-checked="${m.id === selected}" class="${m.id === selected ? 'active' : ''}" data-act="meal" data-meal="${m.id}">${esc(m.short)}</button>`).join('')}
  </div>`;
}

function setMealActive(root, meal) {
  root.querySelectorAll('[data-act="meal"]').forEach((b) => {
    const on = b.dataset.meal === meal;
    b.classList.toggle('active', on);
    b.setAttribute('aria-checked', String(on));
  });
}

// ---------- Tageskarte ----------

export function mountDrinksCard(el, { date } = {}) {
  const day = isValidISO(date) ? date : todayISO();
  let raf = 0;

  function render() {
    raf = 0;
    const entries = store.byDate('foodLog', day).filter(isDrinkEntry)
      .sort((a, b) => String(a.time || '').localeCompare(String(b.time || '')) || num(a.createdAt) - num(b.createdAt));
    const t = drinkTotals(entries);
    const isToday = day === todayISO();
    const quick = frequentDrinks();

    const stats = entries.length
      ? `<div class="fx-drink-stats">
          <div class="stat sm"><span class="stat-value num">${esc(fmt.num(t.standard, 1))}</span><span class="stat-label">Standardgläser</span></div>
          <div class="stat sm"><span class="stat-value num">${esc(fmt.num(t.alcoholG, 1))}<span class="stat-unit">g</span></span><span class="stat-label">Alkohol</span></div>
          <div class="stat sm"><span class="stat-value num">${esc(fmt.num(t.kcal))}<span class="stat-unit">kcal</span></span><span class="stat-label">Energie</span></div>
        </div>
        <div class="list fx-drink-list">
          ${entries.map((e) => `
            <button type="button" class="list-item tappable" data-act="edit" data-id="${esc(e.id)}">
              <span class="li-icon">${icon(typeIcon(e.drinkType), { size: 18 })}</span>
              <span class="li-main"><span class="li-title">${esc(e.name || 'Getränk')}</span>
                <span class="li-sub">${esc([e.time, `${fmt.num(e.alcoholG, 1)} g Alkohol`].filter(Boolean).join(' · '))}</span></span>
              <span class="li-end num">${esc(fmt.kcal(e.kcal))}</span>
            </button>`).join('')}
        </div>`
      : `<p class="fx-muted-line">${isToday ? 'Heute noch kein Alkohol eingetragen.' : 'An diesem Tag kein Alkohol eingetragen.'}</p>`;

    el.innerHTML = `
      <div class="card pad fx-card fx-drinks">
        <div class="card-title">
          <span class="fx-ct">${icon('wine', { size: 18 })}<span>Alkohol${isToday ? '' : ` · ${esc(fmtDate(day, 'short'))}`}</span></span>
          <button type="button" class="btn sm" data-act="add">${icon('plus', { size: 16 })}<span>Getränk</span></button>
        </div>
        ${stats}
        <div class="chips scroll fx-quick" aria-label="Schnell eintragen">
          ${quick.map((d) => `<button type="button" class="chip" data-act="quick" data-id="${esc(d.id)}">${icon('plus', { size: 14 })}${esc(d.name)}</button>`).join('')}
        </div>
      </div>`;
  }

  function schedule() {
    if (raf) return;
    raf = requestAnimationFrame(render);
  }

  const off = on(el, 'click', '[data-act]', (ev, btn) => {
    const act = btn.dataset.act;
    if (act === 'add') openDrinkSheet(day);
    else if (act === 'quick') {
      const d = findDrink(btn.dataset.id);
      if (d) addDrink(d, 1, day, mealForDrink());
    } else if (act === 'edit') editDrinkEntry(btn.dataset.id);
  });
  const unsub = store.subscribe('foodLog', schedule);
  render();

  return () => {
    off();
    unsub();
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
  };
}

// ---------- Getränk hinzufügen ----------

/** Sheet mit Getränke-Katalog, Menge und eigenem Getränk. → Promise<Eintrag|null> */
export function openDrinkSheet(date, { meal = null } = {}) {
  const day = isValidISO(date) ? date : todayISO();
  return new Promise((resolve) => {
    const st = {
      view: 'list',          // 'list' | 'amount' | 'custom'
      query: '',
      type: 'all',
      drink: null,
      count: 1,
      meal: MEAL_IDS.includes(meal) ? meal : mealForDrink(),
      custom: { name: '', ml: '', abv: '', carbs: '', type: 'beer' }
    };
    let result = null;

    const sheet = openSheet({
      title: 'Getränk eintragen',
      body: '<div class="fx-drink-sheet"></div>',
      footer: `<button type="button" class="btn primary block" data-act="save">Eintragen</button>`,
      full: true,
      onClose: () => resolve(result)
    });
    const root = sheet.body.querySelector('.fx-drink-sheet');

    function listHTML() {
      const q = normalizeText(st.query);
      const items = DRINKS.filter((d) => (st.type === 'all' || d.type === st.type) &&
        (!q || normalizeText([d.name, ...d.aliases].join(' ')).includes(q)));
      const types = DRINK_TYPES.filter((t) => DRINKS.some((d) => d.type === t.id));
      const frequent = !q && st.type === 'all' ? frequentDrinks() : [];
      const row = (d) => `
        <button type="button" class="list-item tappable" data-act="pick" data-id="${esc(d.id)}">
          <span class="li-icon">${icon(typeIcon(d.type), { size: 18 })}</span>
          <span class="li-main"><span class="li-title">${esc(d.name)}</span><span class="li-sub">${esc(drinkSub(d))}</span></span>
          <span class="li-end">${icon('chevron-right', { size: 18 })}</span>
        </button>`;
      return `
        <label class="search fx-drink-search">
          ${icon('search', { size: 18 })}
          <input type="search" inputmode="search" enterkeyhint="search" autocomplete="off" placeholder="Getränk suchen" value="${esc(st.query)}" data-input="query" aria-label="Getränk suchen">
        </label>
        <div class="chips scroll fx-type-chips">
          <button type="button" class="chip${st.type === 'all' ? ' active' : ''}" data-act="type" data-type="all">Alle</button>
          ${types.map((t) => `<button type="button" class="chip${st.type === t.id ? ' active' : ''}" data-act="type" data-type="${esc(t.id)}">${esc(t.label)}</button>`).join('')}
        </div>
        <div class="fx-drink-results">
          ${frequent.length ? `<div class="fx-sub-head">Häufig</div><div class="list">${frequent.map(row).join('')}</div>` : ''}
          ${items.length
            ? `${frequent.length ? '<div class="fx-sub-head">Alle Getränke</div>' : ''}<div class="list">${items.map(row).join('')}</div>`
            : '<p class="fx-muted-line">Nichts gefunden – trag es als eigenes Getränk ein.</p>'}
          <div class="list fx-mt">
            <button type="button" class="list-item tappable" data-act="custom">
              <span class="li-icon">${icon('edit', { size: 18 })}</span>
              <span class="li-main"><span class="li-title">Eigenes Getränk</span><span class="li-sub">Menge und Prozent selbst angeben</span></span>
              <span class="li-end">${icon('chevron-right', { size: 18 })}</span>
            </button>
          </div>
        </div>`;
    }

    function amountPreview() {
      const d = st.drink;
      const c = st.count > 0 ? st.count : 0;
      const alc = r1(d.alcoholG * c);
      return `
        <div class="fx-drink-preview">
          <div class="stat sm"><span class="stat-value num">${esc(fmt.num(standardDrinks(alc), 1))}</span><span class="stat-label">Standardgläser</span></div>
          <div class="stat sm"><span class="stat-value num">${esc(fmt.num(alc, 1))}<span class="stat-unit">g</span></span><span class="stat-label">Alkohol</span></div>
          <div class="stat sm"><span class="stat-value num">${esc(fmt.num(Math.round(d.kcal * c)))}<span class="stat-unit">kcal</span></span><span class="stat-label">Energie</span></div>
        </div>`;
    }

    function amountHTML() {
      const d = st.drink;
      return `
        <button type="button" class="link fx-back" data-act="back">${icon('chevron-left', { size: 16 })}Andere Auswahl</button>
        <div class="fx-drink-head">
          <span class="li-icon">${icon(typeIcon(d.type), { size: 20 })}</span>
          <div class="li-main"><div class="li-title wrap">${esc(d.name)}</div><div class="li-sub">${esc(`${fmt.num(d.ml)} ml · ${fmt.num(d.abv, 1)} % Vol.`)}</div>${lastDrunkHTML(d)}</div>
        </div>
        <div class="field fx-mt"><label>Anzahl</label>${stepperHTML(st.count, 'Anzahl')}</div>
        <div data-slot="preview">${amountPreview()}</div>
        <div class="field fx-mt"><label>Mahlzeit</label>${mealSeg(st.meal)}</div>
        ${day !== todayISO() ? `<p class="fx-muted-line">Wird am ${esc(fmtDate(day, 'long'))} eingetragen.</p>` : ''}`;
    }

    function customDrinkNow() {
      const c = st.custom;
      return customDrink({
        name: c.name || 'Eigenes Getränk',
        ml: fmt.parse(c.ml) || 0,
        abv: fmt.parse(c.abv) || 0,
        carbs: fmt.parse(c.carbs) || 0,
        sugar: fmt.parse(c.carbs) || 0,
        type: c.type
      });
    }

    function customPreview() {
      const d = customDrinkNow();
      return `
        <div class="fx-drink-preview">
          <div class="stat sm"><span class="stat-value num">${esc(fmt.num(d.standard, 1))}</span><span class="stat-label">Standardgläser</span></div>
          <div class="stat sm"><span class="stat-value num">${esc(fmt.num(d.alcoholG, 1))}<span class="stat-unit">g</span></span><span class="stat-label">Alkohol</span></div>
          <div class="stat sm"><span class="stat-value num">${esc(fmt.num(d.kcal))}<span class="stat-unit">kcal</span></span><span class="stat-label">Energie</span></div>
        </div>`;
    }

    function customHTML() {
      const c = st.custom;
      return `
        <button type="button" class="link fx-back" data-act="back">${icon('chevron-left', { size: 16 })}Zurück zur Liste</button>
        <div class="field"><label for="fx-cd-name">Name</label>
          <input id="fx-cd-name" class="input" type="text" autocomplete="off" enterkeyhint="done" placeholder="z. B. Craft Beer" value="${esc(c.name)}" data-input="name"></div>
        <div class="grid-2 fx-mt">
          <div class="field"><label for="fx-cd-ml">Menge (ml)</label>
            <input id="fx-cd-ml" class="input" type="text" inputmode="decimal" autocomplete="off" enterkeyhint="done" placeholder="330" value="${esc(c.ml)}" data-input="ml"></div>
          <div class="field"><label for="fx-cd-abv">Alkohol (% Vol.)</label>
            <input id="fx-cd-abv" class="input" type="text" inputmode="decimal" autocomplete="off" enterkeyhint="done" placeholder="5,0" value="${esc(c.abv)}" data-input="abv"></div>
        </div>
        <div class="field fx-mt"><label for="fx-cd-carbs">Kohlenhydrate gesamt (g, optional)</label>
          <input id="fx-cd-carbs" class="input" type="text" inputmode="decimal" autocomplete="off" enterkeyhint="done" placeholder="0" value="${esc(c.carbs)}" data-input="carbs">
          <div class="hint">Steht auf dem Etikett meist pro 100 ml – dann umrechnen. Wird auch als Zucker gezählt.</div></div>
        <div class="field fx-mt"><label>Art</label>
          <div class="chips">${DRINK_TYPES.map((t) => `<button type="button" class="chip${c.type === t.id ? ' active' : ''}" data-act="ctype" data-type="${esc(t.id)}">${esc(t.label)}</button>`).join('')}</div></div>
        <div data-slot="preview">${customPreview()}</div>
        <div class="field fx-mt"><label>Mahlzeit</label>${mealSeg(st.meal)}</div>`;
    }

    function render() {
      if (st.view === 'amount' && st.drink) root.innerHTML = amountHTML();
      else if (st.view === 'custom') root.innerHTML = customHTML();
      else root.innerHTML = listHTML();
      if (sheet.footer) sheet.footer.style.display = st.view === 'list' ? 'none' : '';
    }

    function renderList() {
      const wrap = root.querySelector('.fx-drink-results');
      if (!wrap) { render(); return; }
      const tmp = document.createElement('div');
      tmp.innerHTML = listHTML();
      const fresh = tmp.querySelector('.fx-drink-results');
      if (fresh) wrap.replaceWith(fresh);
      const chips = root.querySelector('.fx-type-chips');
      const freshChips = tmp.querySelector('.fx-type-chips');
      if (chips && freshChips) chips.replaceWith(freshChips);
    }

    function updatePreview() {
      const slot = root.querySelector('[data-slot="preview"]');
      if (!slot) return;
      slot.innerHTML = st.view === 'custom' ? customPreview() : amountPreview();
    }

    function readCount() {
      const input = root.querySelector('[data-stepper] input');
      const v = input ? fmt.parse(input.value) : st.count;
      return v === null ? 0 : Math.max(0, Math.min(20, v));
    }

    function save() {
      if (st.view === 'amount' && st.drink) {
        st.count = readCount();
        if (!(st.count > 0)) { toast('Bitte gib eine Anzahl größer als 0 ein.', { type: 'error' }); return; }
        result = addDrink(st.drink, st.count, day, st.meal);
        sheet.close();
      } else if (st.view === 'custom') {
        const ml = fmt.parse(st.custom.ml);
        const abv = fmt.parse(st.custom.abv);
        if (!(ml > 0) || ml > MAX_ML) { toast('Bitte gib eine Menge in ml ein.', { type: 'error' }); return; }
        if (abv === null || abv < 0 || abv > 100) { toast('Bitte gib den Alkoholgehalt in % ein.', { type: 'error' }); return; }
        result = addDrink(customDrinkNow(), 1, day, st.meal);
        sheet.close();
      }
    }

    root.addEventListener('click', (ev) => {
      const btn = ev.target instanceof Element ? ev.target.closest('[data-act]') : null;
      if (!btn) return;
      const act = btn.dataset.act;
      if (act === 'type') {
        st.type = btn.dataset.type;
        renderList();
      } else if (act === 'pick') {
        const d = findDrink(btn.dataset.id);
        if (!d) return;
        haptic();
        st.drink = d;
        st.count = 1;
        st.view = 'amount';
        render();
      } else if (act === 'custom') {
        st.view = 'custom';
        render();
      } else if (act === 'back') {
        st.view = 'list';
        render();
      } else if (act === 'dec' || act === 'inc') {
        const step = st.drink && st.drink.type === 'shot' ? 1 : 0.5;
        const cur = readCount();
        st.count = act === 'inc' ? Math.min(20, cur + step) : Math.max(step, cur - step);
        const input = root.querySelector('[data-stepper] input');
        if (input) input.value = fmt.num(st.count, 1);
        haptic();
        updatePreview();
      } else if (act === 'meal') {
        st.meal = btn.dataset.meal;
        setMealActive(root, st.meal);
        haptic();
      } else if (act === 'ctype') {
        st.custom.type = btn.dataset.type;
        root.querySelectorAll('[data-act="ctype"]').forEach((b) => b.classList.toggle('active', b === btn));
        updatePreview();
      }
    });

    root.addEventListener('input', (ev) => {
      const t = ev.target;
      if (!(t instanceof HTMLInputElement)) return;
      const key = t.dataset.input;
      if (key === 'query') {
        st.query = t.value;
        renderList();
      } else if (key && key in st.custom) {
        st.custom[key] = t.value;
        updatePreview();
      } else if (t.closest('[data-stepper]')) {
        st.count = readCount();
        updatePreview();
      }
    });

    root.addEventListener('keydown', (ev) => {
      if (ev.key !== 'Enter' || ev.isComposing) return;
      const t = ev.target;
      if (!(t instanceof HTMLInputElement)) return;
      if (t.dataset.input === 'query') {
        ev.preventDefault();
        t.blur();
      } else if (st.view !== 'list') {
        ev.preventDefault();
        save();
      }
    });

    if (sheet.footer) {
      sheet.footer.addEventListener('click', (ev) => {
        const btn = ev.target instanceof Element ? ev.target.closest('[data-act="save"]') : null;
        if (btn) save();
      });
    }

    render();
  });
}

// ---------- Eintrag bearbeiten ----------

/** Getränke-Eintrag bearbeiten (Anzahl bzw. ml, Mahlzeit) oder löschen. */
export function editDrinkEntry(entryOrId) {
  const entry = typeof entryOrId === 'string' ? store.get('foodLog', entryOrId) : entryOrId;
  if (!entry || !entry.id) return Promise.resolve();
  const base = baseDrinkOf(entry);
  const byCount = Boolean(entry.ref && findDrink(entry.ref) && base.ml > 0);
  const st = {
    value: byCount ? Math.round((num(entry.grams) / base.ml) * 10) / 10 || 1 : Math.round(num(entry.grams)) || base.ml || 100,
    meal: MEAL_IDS.includes(entry.meal) ? entry.meal : 'snack'
  };

  return new Promise((resolve) => {
    const sheet = openSheet({
      title: 'Getränk bearbeiten',
      body: '<div class="fx-drink-sheet"></div>',
      footer: `<button type="button" class="btn danger" data-act="delete">Löschen</button>
        <button type="button" class="btn primary" data-act="save">Speichern</button>`,
      onClose: () => resolve()
    });
    const root = sheet.body.querySelector('.fx-drink-sheet');

    function ml() {
      return byCount ? st.value * base.ml : st.value;
    }

    function preview() {
      const patch = scaleDrinkEntry(entry, ml());
      return `
        <div class="fx-drink-preview">
          <div class="stat sm"><span class="stat-value num">${esc(fmt.num(standardDrinks(patch.alcoholG), 1))}</span><span class="stat-label">Standardgläser</span></div>
          <div class="stat sm"><span class="stat-value num">${esc(fmt.num(patch.alcoholG, 1))}<span class="stat-unit">g</span></span><span class="stat-label">Alkohol</span></div>
          <div class="stat sm"><span class="stat-value num">${esc(fmt.num(patch.kcal))}<span class="stat-unit">kcal</span></span><span class="stat-label">Energie</span></div>
        </div>`;
    }

    root.innerHTML = `
      <div class="fx-drink-head">
        <span class="li-icon">${icon(typeIcon(entry.drinkType || base.type), { size: 20 })}</span>
        <div class="li-main"><div class="li-title wrap">${esc(base.name)}</div>
          <div class="li-sub">${esc(`${fmt.num(base.ml)} ml · ${fmt.num(base.abv, 1)} % Vol. · ${fmtDate(entry.date, 'relative')}`)}</div>
          ${lastDrunkHTML(base, entry.id)}</div>
      </div>
      <div class="field fx-mt"><label>${byCount ? 'Anzahl' : 'Menge (ml)'}</label>${stepperHTML(st.value, byCount ? 'Anzahl' : 'Menge in ml')}</div>
      <div data-slot="preview">${preview()}</div>
      <div class="field fx-mt"><label>Mahlzeit</label>${mealSeg(st.meal)}</div>`;

    const input = root.querySelector('[data-stepper] input');
    const step = byCount ? (base.type === 'shot' ? 1 : 0.5) : 50;
    const read = () => {
      const v = fmt.parse(input.value);
      return v === null ? 0 : Math.max(0, Math.min(byCount ? 20 : MAX_ML, v));
    };
    const refresh = () => { root.querySelector('[data-slot="preview"]').innerHTML = preview(); };

    root.addEventListener('click', (ev) => {
      const btn = ev.target instanceof Element ? ev.target.closest('[data-act]') : null;
      if (!btn) return;
      if (btn.dataset.act === 'dec' || btn.dataset.act === 'inc') {
        const cur = read();
        st.value = btn.dataset.act === 'inc' ? cur + step : Math.max(step, cur - step);
        input.value = fmt.num(st.value, 1);
        haptic();
        refresh();
      } else if (btn.dataset.act === 'meal') {
        st.meal = btn.dataset.meal;
        setMealActive(root, st.meal);
        haptic();
      }
    });
    input.addEventListener('input', () => { st.value = read(); refresh(); });
    input.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter' && !ev.isComposing) { ev.preventDefault(); input.blur(); }
    });

    sheet.footer.addEventListener('click', (ev) => {
      const btn = ev.target instanceof Element ? ev.target.closest('[data-act]') : null;
      if (!btn) return;
      if (btn.dataset.act === 'save') {
        st.value = read();
        if (!(st.value > 0)) { toast('Bitte gib eine Menge größer als 0 ein.', { type: 'error' }); return; }
        store.update('foodLog', entry.id, { ...scaleDrinkEntry(entry, ml()), meal: st.meal });
        haptic();
        sheet.close();
      } else if (btn.dataset.act === 'delete') {
        const removed = store.remove('foodLog', entry.id);
        sheet.close();
        if (removed) {
          toast(`${removed.name || 'Getränk'} gelöscht`, {
            actionText: 'Rückgängig',
            onAction: () => store.restore('foodLog', removed)
          });
        }
      }
    });
  });
}

// Für Statistik & Tests: kcal/Alkohol eines eigenen Getränks berechnen (gleiche Formel wie drinks.js).
export function drinkPreview(ml, abv, carbs = 0) {
  const alcoholG = alcoholGrams(ml, abv);
  return { alcoholG, standard: standardDrinks(alcoholG), kcal: drinkKcal(alcoholG, carbs) };
}
