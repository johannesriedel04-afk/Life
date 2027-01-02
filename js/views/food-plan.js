// Essen → Woche: Gerichte auf Tage legen, Nährwerte mit den Zielen vergleichen, Fehlendes auf die Einkaufsliste.
// Collection mealPlan: { id, date, meal, kind: 'recipe'|'idea', ref, name, factor }.
// Gegessen ist ein geplantes Gericht, sobald es an dem Tag eingetragen ist (kein eigener Haken, siehe daySlots).
//
// mount(el, api) → cleanup. api kommt aus food.js:
//   { meals, goals(), dishes(), dishOf(kind, ref), isLogged(entry, kind, ref), open(slot, items), log(slot, items) }
import { store } from '../core/store.js';
import { esc, on, openSheet, actionSheet, toast, haptic, fmt, debounce } from '../core/ui.js';
import { icon } from '../core/icons.js';
import { progress } from '../core/charts.js';
import { todayISO, addDays, startOfWeek, rangeDays, fmtDate, weekdayShort, weekdayLong, isoWeek, isValidISO } from '../core/date.js';
import { sumNutrition, normalizeText } from '../data/foods.js';
import { openBuySheet } from '../components/buysheet.js';

const FACTORS = [0.5, 1, 1.5, 2, 3];
const factorText = (f) => `${fmt.num(f)}×`;
const KEYS = ['kcal', 'protein', 'carbs', 'fat'];

const scale = (items, f) => (f === 1 ? items : items.map((it) => {
  const out = { ...it, grams: Math.round(it.grams * f * 10) / 10 };
  ['kcal', 'protein', 'carbs', 'fat', 'sugar', 'fiber', 'salt'].forEach((k) => { if (typeof it[k] === 'number') out[k] = it[k] * f; });
  return out;
}));

/** Geplante Gerichte eines Tages, mit „schon eingetragen?“. Zweimal geplant zählt erst nach zwei Einträgen doppelt. */
export function daySlots(date, api) {
  const order = api.meals.map((m) => m.id);
  const log = store.byDate('foodLog', date).slice();
  return store.where('mealPlan', (x) => x.date === date)
    .sort((a, b) => order.indexOf(a.meal) - order.indexOf(b.meal) || (a.createdAt || 0) - (b.createdAt || 0))
    .map((slot) => {
      const dish = api.dishOf(slot.kind, slot.ref);
      const factor = Number(slot.factor) > 0 ? Number(slot.factor) : 1;
      const items = dish ? scale(dish.items, factor) : [];
      const fits = (e) => api.isLogged(e, slot.kind, slot.ref, dish ? dish.name : slot.name);
      let i = log.findIndex((e) => e.meal === slot.meal && fits(e));
      if (i < 0) i = log.findIndex(fits);
      if (i >= 0) log.splice(i, 1);
      return { slot, name: dish ? dish.name : slot.name || 'Gericht', gone: !dish, factor, items, totals: sumNutrition(items), eaten: i >= 0 };
    });
}

export function mount(el, api) {
  const ws = () => (Number(store.settings().weekStart) === 0 ? 0 : 1);
  let start = startOfWeek(todayISO(), ws());
  let raf = 0;
  const days = () => rangeDays(start, addDays(start, 6));
  const mealShort = (id) => (api.meals.find((m) => m.id === id) || api.meals[1]).short;

  /** Vergangen: was gegessen wurde. Ab heute: gegessen + noch geplant. */
  function dayInfo(date) {
    const slots = daySlots(date, api);
    const logged = sumNutrition(store.byDate('foodLog', date));
    const open = date >= todayISO() ? slots.filter((x) => !x.eaten) : [];
    const plan = sumNutrition(open.map((x) => x.totals));
    const total = {};
    KEYS.forEach((k) => { total[k] = (Number(logged[k]) || 0) + (Number(plan[k]) || 0); });
    return { date, slots, open, total };
  }

  function verdict(avg, g) {
    const k = Math.round((g.kcal - avg.kcal) / 10) * 10;
    const p = Math.round(g.protein - avg.protein);
    const parts = [];
    if (k > g.kcal * 0.08) parts.push(`${fmt.int(k)} kcal`);
    if (p > g.protein * 0.08) parts.push(`${fmt.int(p)} g Protein`);
    if (parts.length) return { ok: false, text: `Pro Tag ${parts.length > 1 || k > 1 ? 'fehlen' : 'fehlt'} noch ${parts.join(' und ')}.` };
    if (-k > g.kcal * 0.1) return { ok: false, text: `Pro Tag ${fmt.int(-k)} kcal über deinem Ziel.` };
    return { ok: true, text: 'Kalorien und Protein passen zu deinen Zielen.' };
  }

  function summaryHtml(infos) {
    const g = api.goals();
    const full = infos.filter((d) => d.total.kcal > 0);
    if (!full.length) return '';
    const avg = {};
    KEYS.forEach((k) => { avg[k] = full.reduce((s, d) => s + d.total[k], 0) / full.length; });
    const v = verdict(avg, g);
    const bar = (label, k, unit, color) => `
      <div class="fp-bar">
        <span class="fp-bar-l">${label}</span>
        ${progress({ value: Math.min(avg[k], g[k]), max: g[k], color })}
        <span class="fp-bar-v num"><b>${esc(fmt.int(avg[k]))}</b> / ${esc(fmt.int(g[k]))}${unit}</span>
      </div>`;
    return `
      <section class="card pad fp-sum">
        <div class="fp-sum-head"><span class="fp-sum-title">Ø pro Tag</span><span class="small muted">${full.length === 1 ? '1 Tag' : `${full.length} Tage`} mit Essen</span></div>
        ${bar('Kalorien', 'kcal', '', 'var(--c-kcal)')}
        ${bar('Protein', 'protein', ' g', 'var(--c-protein)')}
        ${bar('Kohlenh.', 'carbs', ' g', 'var(--c-carbs)')}
        ${bar('Fett', 'fat', ' g', 'var(--c-fat)')}
        <p class="fp-verdict${v.ok ? ' ok' : ''}">${icon(v.ok ? 'circle-check' : 'info', { size: 16 })}<span>${esc(v.text)}</span></p>
      </section>`;
  }

  function slotHtml(x, date) {
    const canLog = date <= todayISO() && !x.eaten && !x.gone;
    const missed = date < todayISO() && !x.eaten;
    const sub = x.gone ? 'Gericht gibt es nicht mehr' : `${mealShort(x.slot.meal)}${x.factor !== 1 ? ` · ${factorText(x.factor)}` : ''} · ${fmt.kcal(x.totals.kcal)} · ${fmt.g(Math.round(x.totals.protein))} P`;
    return `
      <div class="fp-slot${missed || x.gone ? ' off' : ''}">
        ${x.eaten || canLog
    ? `<button type="button" class="check${x.eaten ? ' on' : ''}" role="checkbox" aria-checked="${x.eaten}" data-act="eat" data-id="${esc(x.slot.id)}" aria-label="${esc(`${x.name} gegessen`)}"></button>`
    : '<span class="fp-dot" aria-hidden="true"></span>'}
        <button type="button" class="fp-slot-main" data-act="slot" data-id="${esc(x.slot.id)}">
          <span class="fp-slot-name">${esc(x.name)}</span>
          <span class="fp-slot-sub num">${esc(sub)}</span>
        </button>
      </div>`;
  }

  function dayHtml(d) {
    const g = api.goals();
    const t = todayISO();
    const pct = Math.round((d.total.kcal / g.kcal) * 100);
    const label = d.date === t ? 'Heute' : weekdayLong(d.date);
    return `
      <section class="card fp-day${d.date === t ? ' today' : ''}${d.date < t ? ' past' : ''}">
        <div class="fp-day-head">
          <div class="fp-day-title"><b>${esc(label)}</b><span class="num">${esc(fmtDate(d.date, 'short'))}</span></div>
          ${d.total.kcal > 0 ? `<span class="fp-day-sum num${pct > 112 ? ' over' : ''}">${esc(fmt.kcal(d.total.kcal))} · ${esc(fmt.g(Math.round(d.total.protein)))} P</span>` : ''}
          <button type="button" class="icon-btn sm plain" data-act="add" data-date="${d.date}" aria-label="${esc(`Gericht für ${label} einplanen`)}">${icon('plus', { size: 20 })}</button>
        </div>
        ${d.total.kcal > 0 ? `<div class="fp-line" aria-hidden="true"><i style="width:${Math.min(100, pct)}%"></i></div>` : ''}
        ${d.slots.map((x) => slotHtml(x, d.date)).join('')}
      </section>`;
  }

  function render() {
    raf = 0;
    const t = todayISO();
    const infos = days().map(dayInfo);
    const count = infos.reduce((s, d) => s + d.slots.length, 0);
    const openCount = infos.reduce((s, d) => s + d.open.filter((x) => !x.gone).length, 0);
    const prev = store.where('mealPlan', (x) => x.date >= addDays(start, -7) && x.date < start).length;
    const thisWeek = startOfWeek(t, ws());
    const rel = start === thisWeek ? 'Diese Woche' : start === addDays(thisWeek, 7) ? 'Nächste Woche' : start === addDays(thisWeek, -7) ? 'Letzte Woche' : `KW ${isoWeek(addDays(start, 3))}`;
    el.innerHTML = `
      <div class="date-nav fp-nav">
        <button type="button" class="icon-btn" data-act="week" data-step="-7" aria-label="Vorige Woche">${icon('chevron-left')}</button>
        <div aria-live="polite"><span class="dn-title">${esc(rel)}</span><span class="dn-sub">${esc(`${fmtDate(start, 'short')} – ${fmtDate(addDays(start, 6), 'short')}`)}</span></div>
        <button type="button" class="icon-btn" data-act="week" data-step="7" aria-label="Nächste Woche">${icon('chevron-right')}</button>
      </div>
      ${summaryHtml(infos)}
      ${openCount ? `<button type="button" class="btn primary block fp-buy" data-act="buy">${icon('cart', { size: 18 })}Fehlende Zutaten einkaufen</button>` : ''}
      ${!count && addDays(start, 6) >= t ? `
        <div class="card pad fp-empty">
          <div class="bold">Noch nichts geplant</div>
          <div class="small muted">Tippe bei einem Tag auf +, um ein Gericht einzuplanen. Danach siehst du, ob die Nährwerte passen und was du einkaufen musst.</div>
          ${prev ? `<button type="button" class="btn sm" data-act="copy-week">${icon('repeat', { size: 16 })}Vorwoche übernehmen</button>` : ''}
        </div>` : ''}
      <div class="fp-days">${infos.map(dayHtml).join('')}</div>`;
  }
  const schedule = () => { if (!raf) raf = requestAnimationFrame(render); };

  const findSlot = (id) => {
    const slot = store.get('mealPlan', id);
    return slot ? daySlots(slot.date, api).find((x) => x.slot.id === id) || null : null;
  };

  function buy() {
    const t = todayISO();
    const open = (list) => list.flatMap((d) => daySlots(d, api).filter((x) => !x.eaten && !x.gone).map((x) => x.items));
    const from = start > t ? start : t;
    // Eine spätere Woche darf nicht mit dem Vorrat rechnen, den diese Woche noch aufbraucht.
    const before = start > t ? open(rangeDays(t, addDays(start, -1))) : [];
    openBuySheet({ title: 'Einkauf für die Woche', dishes: open(rangeDays(from, addDays(start, 6))), before, src: `week:${start}` });
  }

  function addSlot(date, meal, d) {
    store.add('mealPlan', { date, meal, kind: d.kind, ref: d.id, name: d.name, factor: 1 });
    haptic();
  }

  function openPicker(date) {
    const all = api.dishes();
    let meal = (() => {   // nächste Mahlzeit, die an dem Tag noch frei ist (Mittag und Abend zuerst)
      const used = new Set(daySlots(date, api).map((x) => x.slot.meal));
      return ['lunch', 'dinner', 'breakfast', 'snack'].find((m) => !used.has(m)) || 'dinner';
    })();
    const sheet = openSheet({
      title: `${weekdayLong(date)}, ${fmtDate(date, 'short')}`,
      full: true,
      className: 'v-food fp-pick',
      body: `
        <div class="segmented sm fp-meals" role="radiogroup" aria-label="Mahlzeit">${api.meals.map((m) => `<button type="button" role="radio" data-meal="${m.id}" class="${m.id === meal ? 'active' : ''}" aria-checked="${m.id === meal}">${esc(m.short)}</button>`).join('')}</div>
        <label class="search fp-search">${icon('search', { size: 18 })}<input type="search" placeholder="Gericht suchen" aria-label="Gericht suchen" autocomplete="off" enterkeyhint="search"></label>
        <div data-slot="list"></div>`
    });
    const slot = sheet.body.querySelector('[data-slot="list"]');
    const input = sheet.body.querySelector('input[type="search"]');
    const row = (d) => `
      <button type="button" class="list-item tappable" data-kind="${d.kind}" data-id="${esc(d.id)}">
        <span class="li-main"><span class="li-title">${esc(d.name)}</span><span class="li-sub num">${esc(fmt.kcal(d.totals.kcal))} · ${esc(fmt.g(Math.round(d.totals.protein)))} Protein</span></span>
        ${d.fav ? `<span class="li-end fp-fav">${icon('star-fill', { size: 16 })}</span>` : ''}
      </button>`;
    const paint = () => {
      const q = normalizeText(input.value);
      const hits = all.filter((d) => !q || normalizeText(`${d.name} ${d.itemText}`).includes(q));
      const own = hits.filter((d) => d.kind === 'recipe');
      const ideas = hits.filter((d) => d.kind === 'idea')
        .sort((a, b) => Number(b.meal === meal) - Number(a.meal === meal));
      slot.innerHTML = hits.length ? `
        ${own.length ? `<p class="bs-head">Meine Gerichte</p><div class="list">${own.map(row).join('')}</div>` : ''}
        ${ideas.length ? `<p class="bs-head">Ideen</p><div class="list">${ideas.slice(0, 40).map(row).join('')}</div>` : ''}`
        : '<p class="small muted fp-none">Nichts gefunden. Neue Gerichte legst du unter „Heute“ mit + an.</p>';
    };
    paint();
    input.addEventListener('input', debounce(paint, 100));
    sheet.body.addEventListener('click', (ev) => {
      const t = ev.target instanceof Element ? ev.target : null;
      const m = t && t.closest('[data-meal]');
      if (m) {
        meal = m.dataset.meal;
        sheet.body.querySelectorAll('[data-meal]').forEach((b) => { b.classList.toggle('active', b === m); b.setAttribute('aria-checked', String(b === m)); });
        haptic();
        paint();
        return;
      }
      const b = t && t.closest('[data-kind]');
      const d = b && all.find((x) => x.kind === b.dataset.kind && x.id === b.dataset.id);
      if (!d) return;
      addSlot(date, meal, d);
      sheet.close();
    });
  }

  async function slotMenu(id) {
    const x = findSlot(id);
    if (!x) return;
    const { slot } = x;
    const v = await actionSheet({
      title: x.name,
      actions: [
        ...(x.gone ? [] : [
          { label: slot.date <= todayISO() && !x.eaten ? 'Öffnen und eintragen' : 'Gericht ansehen', value: 'open', icon: icon('book-open') },
          { label: 'Menge', sub: factorText(x.factor), value: 'factor', icon: icon('sliders') },
          { label: 'Auch an einem anderen Tag', sub: 'Zum Beispiel beim Vorkochen', value: 'copy', icon: icon('copy') },
          { label: 'Zutaten auf die Einkaufsliste', value: 'buy', icon: icon('cart') }
        ]),
        { label: 'Verschieben', value: 'move', icon: icon('calendar') },
        { label: 'Aus dem Plan nehmen', value: 'remove', icon: icon('trash'), danger: true }
      ]
    });
    if (v === 'open') api.open(slot, x.factor !== 1 ? x.items : null);
    else if (v === 'buy') openBuySheet({ dishes: [x.items], src: `dish:${slot.ref}` });
    else if (v === 'factor') {
      const f = await actionSheet({ title: 'Wie viel?', actions: FACTORS.map((n) => ({ label: factorText(n), sub: fmt.kcal((x.totals.kcal / x.factor) * n), value: n })) });
      if (f) store.update('mealPlan', id, { factor: f });
    } else if (v === 'move' || v === 'copy') {
      const first = slot.date < start ? slot.date : start;
      const list = rangeDays(first, addDays(start, 13)).filter((d) => d >= todayISO() && d !== slot.date);
      const d = await actionSheet({ title: v === 'move' ? 'Auf welchen Tag?' : 'An welchem Tag noch?', actions: list.map((iso) => ({ label: `${weekdayLong(iso)}, ${fmtDate(iso, 'short')}`, value: iso })) });
      if (!isValidISO(d)) return;
      if (v === 'move') store.update('mealPlan', id, { date: d });
      else store.add('mealPlan', { date: d, meal: slot.meal, kind: slot.kind, ref: slot.ref, name: slot.name, factor: x.factor });
      haptic();
    } else if (v === 'remove') {
      const gone = store.remove('mealPlan', id);
      haptic();
      if (gone) toast(`${x.name} aus dem Plan genommen`, { actionText: 'Rückgängig', onAction: () => store.restore('mealPlan', gone) });
    }
  }

  const off = on(el, 'click', '[data-act]', (ev, b) => {
    const act = b.dataset.act;
    if (act === 'week') { start = addDays(start, Number(b.dataset.step)); haptic(); render(); }
    else if (act === 'add') openPicker(b.dataset.date);
    else if (act === 'slot') slotMenu(b.dataset.id);
    else if (act === 'buy') buy();
    else if (act === 'eat') {
      const x = findSlot(b.dataset.id);
      if (!x) return;
      if (x.eaten) toast('Steht schon in deinem Tag. Löschen kannst du es unter „Heute“.');
      else api.log(x.slot, x.items);
    } else if (act === 'copy-week') {
      const t = todayISO();
      const added = store.addMany('mealPlan', store.where('mealPlan', (x) => x.date >= addDays(start, -7) && x.date < start)
        .map((x) => ({ date: addDays(x.date, 7), meal: x.meal, kind: x.kind, ref: x.ref, name: x.name, factor: x.factor })).filter((x) => x.date >= t));
      haptic();
      toast(added.length === 1 ? '1 Gericht übernommen' : `${added.length} Gerichte übernommen`, { actionText: 'Rückgängig', onAction: () => store.removeMany('mealPlan', added.map((x) => x.id)) });
    }
  });
  const unsubs = ['mealPlan', 'foodLog', 'recipes', 'settings'].map((c) => store.subscribe(c, schedule));
  render();
  return () => {
    off();
    unsubs.forEach((u) => u());
    if (raf) cancelAnimationFrame(raf);
  };
}
