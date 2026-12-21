// Essen-Insights: Supplements – Tageskarte zum Abhaken, Verwaltung (Katalog oder frei),
// Dosis-Prüfung (EFSA/BfR) und 30-Tage-Einnahme-Kalender.
//
// Exporte:
//   mountSuppsCard(el, { date })  → cleanup
//   openSuppsManager()            → Promise<void>
//   openSupplementDetail(id)      → Promise<void>
//   dailySuppTotals(date)         → [{ suppId, name, total, unit, level, text }]  (Summen je Katalog-Supplement)
import { store } from '../core/store.js';
import { esc, on, openSheet, toast, fmt, haptic, formSheet, actionSheet, confirmDialog } from '../core/ui.js';
import { icon } from '../core/icons.js';
import { todayISO, addDays, rangeDays, fmtDate, isValidISO, weekdayIndexMon, parseISO } from '../core/date.js';
import {
  SUPPLEMENTS, SUPP_UNITS, SUPP_TIMINGS, findSupplement, supplementsForDiet, convertDose, normalizeUnit,
  formatDose, checkDose
} from '../data/supplements.js';
import { normalizeText } from '../data/foods.js';

const TIMING_LABELS = { morgens: 'Morgens', abends: 'Abends', Training: 'Training' };
const TIMING_ORDER = { morgens: 0, Training: 1, abends: 2 };
const DIET_WORD = { vegetarian: 'Vegetarier', vegan: 'Veganer' };
const HISTORY_DAYS = 30;

// ---------- Helfer ----------

function num(v) {
  if (v === null || v === undefined || v === '') return 0;
  const n = typeof v === 'number' ? v : Number(String(v).replace(',', '.'));
  return Number.isFinite(n) ? n : 0;
}

function unitOf(s) {
  const u = normalizeUnit(s && s.unit);
  return u || 'Kapsel';
}

function timingLabel(t) {
  return TIMING_LABELS[t] || '';
}

function sortSupps(list) {
  return list.slice().sort((a, b) =>
    (TIMING_ORDER[a.timing] ?? 3) - (TIMING_ORDER[b.timing] ?? 3) ||
    String(a.name || '').localeCompare(String(b.name || ''), 'de'));
}

function isActive(s) {
  return s && s.active !== false;
}

function doseText(dose, unit) {
  return num(dose) > 0 ? formatDose(dose, unit) : '';
}

function suppSub(s) {
  return [doseText(s.dose, unitOf(s)), timingLabel(s.timing)].filter(Boolean).join(' · ');
}

/** Summe der Einnahmen eines Supplements an einem Tag in dessen Einheit (nicht umrechenbare werden ignoriert). */
function totalFor(s, logs) {
  const unit = unitOf(s);
  return logs.reduce((sum, l) => {
    const v = convertDose(num(l.dose), l.unit || unit, unit, s.suppId || '');
    return sum + (v === null ? 0 : v);
  }, 0);
}

/**
 * Tagessummen je Katalog-Supplement (mehrere eigene Einträge mit gleicher suppId werden addiert)
 * inkl. Dosis-Prüfung. → [{ suppId, name, total, unit, level, text }]
 */
export function dailySuppTotals(date) {
  const day = isValidISO(date) ? date : todayISO();
  const supps = new Map(store.all('supplements').map((s) => [s.id, s]));
  const groups = new Map();
  store.byDate('suppLog', day).forEach((l) => {
    const s = supps.get(l.supplementId);
    const suppId = s && s.suppId ? s.suppId : '';
    const cat = suppId ? findSupplement(suppId) : null;
    if (!cat) return;
    const g = groups.get(suppId) || { suppId, name: cat.name, unit: cat.unit, total: 0, other: new Map() };
    const v = convertDose(num(l.dose), l.unit || unitOf(s), cat.unit, suppId);
    if (v !== null) g.total += v;
    else {
      const u = normalizeUnit(l.unit || unitOf(s));
      g.other.set(u, (g.other.get(u) || 0) + num(l.dose));
    }
    groups.set(suppId, g);
  });
  return [...groups.values()].map((g) => {
    let res;
    if (g.total > 0) res = checkDose(g.suppId, g.total, g.unit);
    else {
      const [u, v] = [...g.other.entries()][0] || [g.unit, 0];
      res = checkDose(g.suppId, v, u);
      g.total = v;
      g.unit = u;
    }
    return { suppId: g.suppId, name: g.name, total: Math.round(g.total * 1000) / 1000, unit: g.unit, level: res.level, text: res.text };
  });
}

function addLog(s, date, dose = s.dose, unit = unitOf(s)) {
  const entry = store.add('suppLog', {
    date,
    supplementId: s.id,
    dose: num(dose) > 0 ? num(dose) : 1,
    unit: normalizeUnit(unit) || unitOf(s)
  });
  haptic();
  return entry;
}

function takenDates(suppId) {
  const set = new Set();
  store.where('suppLog', (l) => l.supplementId === suppId).forEach((l) => { if (l.date) set.add(l.date); });
  return set;
}

function dotsStrip(suppId, days = HISTORY_DAYS) {
  const today = todayISO();
  const taken = takenDates(suppId);
  const list = rangeDays(addDays(today, -(days - 1)), today);
  const n = list.filter((d) => taken.has(d)).length;
  return `<span class="fx-dots" role="img" aria-label="An ${n} von ${days} Tagen genommen">
    ${list.map((d) => `<i class="${taken.has(d) ? 'on' : ''}${d === today ? ' today' : ''}"></i>`).join('')}
  </span>`;
}

function calendarHTML(suppId) {
  const today = todayISO();
  const first = addDays(today, -(HISTORY_DAYS - 1));
  const taken = takenDates(suppId);
  const days = rangeDays(first, today);
  const lead = weekdayIndexMon(first);
  const n = days.filter((d) => taken.has(d)).length;
  const cells = [];
  for (let i = 0; i < lead; i++) cells.push('<span class="fx-cal-cell empty" aria-hidden="true"></span>');
  days.forEach((d) => {
    const on = taken.has(d);
    cells.push(`<span class="fx-cal-cell${on ? ' on' : ''}${d === today ? ' today' : ''}" aria-label="${esc(`${fmtDate(d, 'medium')}: ${on ? 'genommen' : 'nicht genommen'}`)}">${parseISO(d).getDate()}</span>`);
  });
  return `
    <div class="fx-cal">
      <div class="fx-cal-head">${['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'].map((w) => `<span>${w}</span>`).join('')}</div>
      <div class="fx-cal-grid">${cells.join('')}</div>
      <p class="fx-muted-line">An ${n} von ${HISTORY_DAYS} Tagen genommen.</p>
    </div>`;
}

function catalogInfoHTML(cat, diet) {
  if (!cat) {
    return '<p class="fx-muted-line">Eigenes Supplement – für freie Einträge gibt es keine Dosis-Prüfung.</p>';
  }
  const rows = [];
  if (cat.rda) rows.push(['Tagesbedarf', formatDose(cat.rda.value, cat.rda.unit), cat.rda.note]);
  if (cat.ul) rows.push(['Obergrenze', formatDose(cat.ul.value, cat.ul.unit), cat.ul.note]);
  if (cat.suppMax) rows.push(['Höchstmenge Supplemente', formatDose(cat.suppMax.value, cat.suppMax.unit), cat.suppMax.note]);
  const vegRelevant = cat.vegNote && (cat.veg === 'vegetarian' || (cat.veg === 'vegan' && diet === 'vegan')) &&
    (diet === 'vegetarian' || diet === 'vegan');
  return `
    ${cat.hint ? `<p class="fx-text">${esc(cat.hint)}</p>` : ''}
    ${vegRelevant ? `<div class="fx-note">${icon('leaf', { size: 16 })}<span><b>Für ${esc(DIET_WORD[diet])}:</b> ${esc(cat.vegNote)}</span></div>` : ''}
    ${rows.length ? `<div class="fx-ref-rows">${rows.map(([k, v, note]) => `
      <div class="fx-ref-row"><div class="fx-ref-k">${esc(k)}</div><div class="fx-ref-v num">${esc(v)}</div>${note ? `<div class="fx-ref-note">${esc(note)}</div>` : ''}</div>`).join('')}</div>` : ''}
    ${cat.source ? `<p class="fx-source">Quelle: ${esc(cat.source)}</p>` : ''}`;
}

// ---------- Tageskarte ----------

export function mountSuppsCard(el, { date } = {}) {
  const day = isValidISO(date) ? date : todayISO();
  let raf = 0;

  function render() {
    raf = 0;
    const supps = sortSupps(store.all('supplements').filter(isActive));
    const logs = store.byDate('suppLog', day);
    const isToday = day === todayISO();

    if (!supps.length) {
      el.innerHTML = `
        <div class="card pad fx-card fx-supps">
          <div class="card-title"><span class="fx-ct">${icon('pill', { size: 18 })}<span>Supplements</span></span></div>
          <p class="fx-muted-line">Leg an, was du regelmäßig nimmst – dann hakst du es hier täglich ab und bekommst einen Hinweis, wenn die Dosis zu hoch ist.</p>
          <button type="button" class="btn sm fx-mt" data-act="manage">${icon('plus', { size: 16 })}<span>Supplements einrichten</span></button>
        </div>`;
      return;
    }

    const takenCount = supps.filter((s) => logs.some((l) => l.supplementId === s.id)).length;
    const warnings = dailySuppTotals(day).filter((t) => t.level === 'warn' || t.level === 'high');

    const rows = supps.map((s) => {
      const mine = logs.filter((l) => l.supplementId === s.id);
      const taken = mine.length > 0;
      let sub = suppSub(s);
      if (mine.length > 1) {
        const total = totalFor(s, mine);
        sub = `${mine.length}× genommen${total > 0 ? ` · zusammen ${formatDose(total, unitOf(s))}` : ''}`;
      }
      return `
        <div class="list-item fx-supp-row${taken ? ' done' : ''}">
          <button type="button" class="check${taken ? ' on' : ''}" role="checkbox" aria-checked="${taken}" data-act="toggle" data-id="${esc(s.id)}" aria-label="${esc(`${s.name} ${taken ? 'nicht genommen' : 'genommen'}`)}"></button>
          <button type="button" class="li-main fx-supp-main" data-act="row" data-id="${esc(s.id)}">
            <span class="li-title">${esc(s.name || 'Supplement')}</span>
            <span class="li-sub">${esc(sub)}</span>
          </button>
        </div>`;
    }).join('');

    el.innerHTML = `
      <div class="card pad fx-card fx-supps">
        <div class="card-title">
          <span class="fx-ct">${icon('pill', { size: 18 })}<span>Supplements${isToday ? '' : ` · ${esc(fmtDate(day, 'short'))}`}</span></span>
          <span class="fx-ct-end">
            <span class="badge${takenCount === supps.length ? ' success' : ''} num">${takenCount}/${supps.length}</span>
            <button type="button" class="icon-btn sm plain" data-act="manage" aria-label="Supplements verwalten">${icon('sliders', { size: 18 })}</button>
          </span>
        </div>
        <div class="list fx-supp-list">${rows}</div>
        ${warnings.map((w) => `
          <div class="fx-warn ${w.level === 'high' ? 'high' : 'warn'}" role="note">
            ${icon('alert-triangle', { size: 16 })}
            <span><b>${esc(w.name)}:</b> ${esc(formatDose(w.total, w.unit))} ${isToday ? 'heute' : 'an diesem Tag'} – ${esc(w.text)}</span>
          </div>`).join('')}
      </div>`;
  }

  function schedule() {
    if (raf) return;
    raf = requestAnimationFrame(render);
  }

  async function rowMenu(s) {
    const mine = store.byDate('suppLog', day).filter((l) => l.supplementId === s.id);
    const choice = await actionSheet({
      title: s.name,
      actions: [
        { label: mine.length ? 'Noch eine Einnahme' : 'Als genommen abhaken', sub: doseText(s.dose, unitOf(s)), value: 'again', icon: icon('plus', { size: 18 }) },
        { label: 'Andere Menge eintragen', value: 'amount', icon: icon('edit', { size: 18 }) },
        ...(mine.length ? [{ label: mine.length > 1 ? 'Einnahmen entfernen' : 'Einnahme entfernen', value: 'clear', danger: true, icon: icon('x', { size: 18 }) }] : []),
        { label: 'Details & Verlauf', value: 'detail', icon: icon('history', { size: 18 }) }
      ]
    });
    if (choice === 'again') addLog(s, day);
    else if (choice === 'amount') {
      const cat = s.suppId ? findSupplement(s.suppId) : null;
      const units = cat ? cat.units : SUPP_UNITS;
      const unit = unitOf(s);
      const v = await formSheet({
        title: `${s.name}: Menge`,
        submitText: 'Eintragen',
        fields: [
          { name: 'dose', label: 'Menge', type: 'number', value: num(s.dose) || null, required: true, min: 0, half: true },
          { name: 'unit', label: 'Einheit', type: 'select', value: units.includes(unit) ? unit : units[0], options: units.map((u) => ({ value: u, label: u })), half: true }
        ]
      });
      if (v && num(v.dose) > 0) addLog(s, day, v.dose, v.unit);
      else if (v) toast('Bitte gib eine Menge größer als 0 ein.', { type: 'error' });
    } else if (choice === 'clear') {
      const removed = store.removeMany('suppLog', mine.map((l) => l.id));
      if (removed.length) {
        toast(`${s.name}: Einnahme entfernt`, { actionText: 'Rückgängig', onAction: () => store.restoreMany('suppLog', removed) });
      }
    } else if (choice === 'detail') openSupplementDetail(s.id);
  }

  const off = on(el, 'click', '[data-act]', (ev, btn) => {
    const act = btn.dataset.act;
    if (act === 'manage') { openSuppsManager(); return; }
    const s = btn.dataset.id ? store.get('supplements', btn.dataset.id) : null;
    if (!s) return;
    if (act === 'toggle') {
      const mine = store.byDate('suppLog', day).filter((l) => l.supplementId === s.id);
      if (mine.length) {
        const removed = store.removeMany('suppLog', mine.map((l) => l.id));
        haptic();
        if (removed.length > 1) {
          toast(`${s.name}: ${removed.length} Einnahmen entfernt`, { actionText: 'Rückgängig', onAction: () => store.restoreMany('suppLog', removed) });
        }
      } else {
        addLog(s, day);
      }
    } else if (act === 'row') {
      rowMenu(s);
    }
  });
  const unsubs = ['supplements', 'suppLog'].map((c) => store.subscribe(c, schedule));
  render();

  return () => {
    off();
    unsubs.forEach((u) => u());
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
  };
}

// ---------- Formular ----------

async function supplementForm({ cat = null, supp = null } = {}) {
  const units = cat ? cat.units : SUPP_UNITS;
  const unitNow = supp ? unitOf(supp) : (cat ? cat.unit : 'mg');
  const unitOptions = units.includes(unitNow) ? units : [unitNow, ...units];
  const hintParts = [];
  if (cat) {
    hintParts.push(`Üblich: ${formatDose(cat.defaultDose, cat.unit)}`);
    if (cat.suppMax) hintParts.push(`Höchstmenge Supplemente: ${formatDose(cat.suppMax.value, cat.suppMax.unit)}`);
    else if (cat.ul) hintParts.push(`Obergrenze: ${formatDose(cat.ul.value, cat.ul.unit)}`);
  }
  const fields = [
    { name: 'name', label: 'Name', type: 'text', value: supp ? supp.name : (cat ? cat.name : ''), required: true, maxlength: 60, placeholder: 'z. B. Vitamin D3' },
    { name: 'dose', label: 'Dosis pro Einnahme', type: 'number', value: supp ? num(supp.dose) || null : (cat ? cat.defaultDose : null), required: true, min: 0, half: true },
    { name: 'unit', label: 'Einheit', type: 'select', value: unitNow, options: unitOptions.map((u) => ({ value: u, label: u })), half: true },
    { name: 'timing', label: 'Zeitpunkt', type: 'chips', value: supp ? (SUPP_TIMINGS.includes(supp.timing) ? supp.timing : 'morgens') : (cat ? cat.timing : 'morgens'), options: SUPP_TIMINGS.map((t) => ({ value: t, label: timingLabel(t) })) }
  ];
  if (hintParts.length) fields[1].hint = `${hintParts.join(' · ')}.`;
  if (supp) fields.push({ name: 'active', label: 'Aktiv (in der Tagesliste anzeigen)', type: 'checkbox', value: isActive(supp) });

  const values = await formSheet({
    title: supp ? 'Supplement bearbeiten' : (cat ? cat.name : 'Eigenes Supplement'),
    submitText: supp ? 'Speichern' : 'Hinzufügen',
    fields
  });
  if (!values) return null;
  if (!(num(values.dose) > 0)) {
    toast('Bitte gib eine Dosis größer als 0 ein.', { type: 'error' });
    return null;
  }
  const data = {
    name: values.name || (cat ? cat.name : 'Supplement'),
    dose: num(values.dose),
    unit: normalizeUnit(values.unit) || 'mg',
    timing: SUPP_TIMINGS.includes(values.timing) ? values.timing : 'morgens'
  };
  if (supp) {
    const updated = store.update('supplements', supp.id, { ...data, active: values.active !== false });
    toast('Gespeichert');
    return updated;
  }
  const added = store.add('supplements', { suppId: cat ? cat.id : '', ...data, active: true });
  haptic();
  toast(`${added.name} hinzugefügt`);
  return added;
}

/** Katalog-Auswahl → Promise<Katalog-Eintrag | 'custom' | null> */
function pickCatalog() {
  return new Promise((resolve) => {
    let result = null;
    const diet = store.settings().diet;
    const relevant = new Set(supplementsForDiet(diet).map((s) => s.id));
    const owned = new Set(store.all('supplements').map((s) => s.suppId).filter(Boolean));
    const sorted = SUPPLEMENTS.slice().sort((a, b) =>
      Number(relevant.has(b.id)) - Number(relevant.has(a.id)) || a.name.localeCompare(b.name, 'de'));

    const sheet = openSheet({
      title: 'Supplement hinzufügen',
      full: true,
      body: `
        <label class="search fx-mb">
          ${icon('search', { size: 18 })}
          <input type="search" inputmode="search" enterkeyhint="search" autocomplete="off" placeholder="Suchen, z. B. Zink" aria-label="Supplement suchen" data-input="q">
        </label>
        <div class="fx-cat-list"></div>`,
      onClose: () => resolve(result)
    });
    const listEl = sheet.body.querySelector('.fx-cat-list');

    function render(q = '') {
      const nq = normalizeText(q);
      const items = sorted.filter((s) => !nq || normalizeText([s.name, ...s.aliases].join(' ')).includes(nq));
      listEl.innerHTML = `
        ${items.length ? `<div class="list">${items.map((s) => `
          <button type="button" class="list-item tappable" data-id="${esc(s.id)}">
            <span class="li-icon">${icon(s.isFood ? 'food' : 'pill', { size: 18 })}</span>
            <span class="li-main">
              <span class="li-title">${esc(s.name)}</span>
              <span class="li-sub">${esc([formatDose(s.defaultDose, s.unit), timingLabel(s.timing), owned.has(s.id) ? 'schon in deiner Liste' : ''].filter(Boolean).join(' · '))}</span>
            </span>
            ${relevant.has(s.id) ? `<span class="li-end"><span class="tag accent">Für ${esc(DIET_WORD[diet] || 'dich')}</span></span>` : ''}
          </button>`).join('')}</div>` : '<p class="fx-muted-line">Nichts im Katalog gefunden.</p>'}
        <div class="list fx-mt">
          <button type="button" class="list-item tappable" data-id="__custom">
            <span class="li-icon">${icon('edit', { size: 18 })}</span>
            <span class="li-main"><span class="li-title">Eigenes Supplement</span><span class="li-sub">Name, Dosis und Einheit frei wählen</span></span>
          </button>
        </div>`;
    }

    listEl.addEventListener('click', (ev) => {
      const btn = ev.target instanceof Element ? ev.target.closest('[data-id]') : null;
      if (!btn) return;
      haptic();
      result = btn.dataset.id === '__custom' ? 'custom' : findSupplement(btn.dataset.id);
      sheet.close();
    });
    const input = sheet.body.querySelector('[data-input="q"]');
    input.addEventListener('input', () => render(input.value));
    input.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter' && !ev.isComposing) { ev.preventDefault(); input.blur(); }
    });
    render();
  });
}

async function addFlow(preset = null) {
  const pick = preset || await pickCatalog();
  if (!pick) return null;
  return supplementForm({ cat: pick === 'custom' ? null : pick });
}

// ---------- Verwaltung ----------

export function openSuppsManager() {
  return new Promise((resolve) => {
    let raf = 0;
    const sheet = openSheet({
      title: 'Supplements',
      full: true,
      body: '<div class="fx-supps-mgr"></div>',
      footer: `<button type="button" class="btn primary block" data-act="add">${icon('plus', { size: 18 })}<span>Supplement hinzufügen</span></button>`,
      onClose: () => {
        unsubs.forEach((u) => u());
        if (raf) cancelAnimationFrame(raf);
        resolve();
      }
    });
    const root = sheet.body.querySelector('.fx-supps-mgr');

    function row(s) {
      return `
        <button type="button" class="list-item tappable fx-mgr-row" data-act="detail" data-id="${esc(s.id)}">
          <span class="li-main">
            <span class="li-title">${esc(s.name || 'Supplement')}</span>
            <span class="li-sub">${esc(suppSub(s) || 'ohne Dosis')}</span>
            ${dotsStrip(s.id)}
          </span>
          <span class="li-end">${icon('chevron-right', { size: 18 })}</span>
        </button>`;
    }

    function render() {
      raf = 0;
      const diet = store.settings().diet;
      const all = store.all('supplements');
      const active = sortSupps(all.filter(isActive));
      const paused = sortSupps(all.filter((s) => !isActive(s)));
      const owned = new Set(all.map((s) => s.suppId).filter(Boolean));
      const recs = supplementsForDiet(diet).filter((s) => !owned.has(s.id));

      root.innerHTML = `
        ${active.length ? `
          <div class="fx-sub-head">Aktiv · letzte ${HISTORY_DAYS} Tage</div>
          <div class="list">${active.map(row).join('')}</div>` : `
          <div class="empty">
            <span class="empty-icon">${icon('pill', { size: 28 })}</span>
            <div class="empty-title">Noch keine Supplements</div>
            <div class="empty-text">Füg hinzu, was du nimmst. Die App prüft die Tagesmenge gegen offizielle Höchstwerte.</div>
          </div>`}
        ${paused.length ? `
          <div class="fx-sub-head">Pausiert</div>
          <div class="list fx-dim-list">${paused.map(row).join('')}</div>` : ''}
        ${recs.length ? `
          <div class="fx-sub-head">Für dich als ${esc(DIET_WORD[diet] || 'Vegetarier')} interessant</div>
          <div class="list">${recs.map((s) => `
            <div class="list-item fx-rec-row">
              <span class="li-icon">${icon('leaf', { size: 18 })}</span>
              <span class="li-main"><span class="li-title">${esc(s.name)}</span><span class="li-sub wrap">${esc(s.vegNote || s.hint)}</span></span>
              <button type="button" class="btn sm" data-act="add-cat" data-cat="${esc(s.id)}" aria-label="${esc(`${s.name} hinzufügen`)}">${icon('plus', { size: 16 })}</button>
            </div>`).join('')}</div>` : ''}
        <p class="fx-source fx-mt">Orientierung nach EFSA, BfR und DGE – keine Therapieempfehlung. Bei Beschwerden oder Medikamenten ärztlich abklären.</p>`;
    }

    function schedule() {
      if (raf) return;
      raf = requestAnimationFrame(render);
    }

    const unsubs = ['supplements', 'suppLog', 'settings'].map((c) => store.subscribe(c, schedule));

    root.addEventListener('click', (ev) => {
      const btn = ev.target instanceof Element ? ev.target.closest('[data-act]') : null;
      if (!btn) return;
      if (btn.dataset.act === 'detail') openSupplementDetail(btn.dataset.id);
      else if (btn.dataset.act === 'add-cat') {
        const cat = findSupplement(btn.dataset.cat);
        if (cat) addFlow(cat);
      }
    });
    sheet.footer.addEventListener('click', (ev) => {
      if (ev.target instanceof Element && ev.target.closest('[data-act="add"]')) addFlow();
    });

    render();
  });
}

/** Detail eines eigenen Supplements: Hinweise, Referenzwerte, 30-Tage-Kalender, Aktionen. */
export function openSupplementDetail(id) {
  const first = store.get('supplements', id);
  if (!first) return Promise.resolve();
  return new Promise((resolve) => {
    let raf = 0;
    const sheet = openSheet({
      title: first.name || 'Supplement',
      full: true,
      body: '<div class="fx-supp-detail"></div>',
      footer: `<button type="button" class="btn" data-act="toggle-active"></button>
        <button type="button" class="btn primary" data-act="edit">Bearbeiten</button>`,
      onClose: () => {
        unsub();
        if (raf) cancelAnimationFrame(raf);
        resolve();
      }
    });
    const root = sheet.body.querySelector('.fx-supp-detail');
    const toggleBtn = sheet.footer.querySelector('[data-act="toggle-active"]');

    function render() {
      raf = 0;
      const s = store.get('supplements', id);
      if (!s) { sheet.close(); return; }
      const cat = s.suppId ? findSupplement(s.suppId) : null;
      const diet = store.settings().diet;
      const titleEl = sheet.el.querySelector('.sheet-title');
      if (titleEl) titleEl.textContent = s.name || 'Supplement';
      toggleBtn.textContent = isActive(s) ? 'Pausieren' : 'Fortsetzen';
      root.innerHTML = `
        <div class="fx-detail-meta">
          <span class="tag">${esc(suppSub(s) || 'ohne Dosis')}</span>
          ${isActive(s) ? '' : '<span class="tag">Pausiert</span>'}
          ${cat && cat.name !== s.name ? `<span class="tag">${esc(cat.name)}</span>` : ''}
        </div>
        <div class="fx-sub-head">Einnahme · letzte ${HISTORY_DAYS} Tage</div>
        ${calendarHTML(s.id)}
        <div class="fx-sub-head">Wissenswertes</div>
        ${catalogInfoHTML(cat, diet)}
        <button type="button" class="btn danger block fx-mt" data-act="delete">${icon('trash', { size: 18 })}<span>Supplement löschen</span></button>`;
    }

    function schedule() {
      if (raf) return;
      raf = requestAnimationFrame(render);
    }
    const unsub = store.subscribe('*', (coll) => {
      if (coll === 'supplements' || coll === 'suppLog' || coll === 'settings') schedule();
    });

    root.addEventListener('click', async (ev) => {
      const btn = ev.target instanceof Element ? ev.target.closest('[data-act="delete"]') : null;
      if (!btn) return;
      const s = store.get('supplements', id);
      if (!s) return;
      const ok = await confirmDialog({
        title: `${s.name} löschen?`,
        message: 'Dein Einnahme-Verlauf bleibt gespeichert. Wenn du es nur gerade nicht nimmst, kannst du es auch pausieren.',
        confirmText: 'Löschen',
        danger: true
      });
      if (!ok) return;
      const removed = store.remove('supplements', id);
      sheet.close();
      if (removed) toast(`${removed.name} gelöscht`, { actionText: 'Rückgängig', onAction: () => store.restore('supplements', removed) });
    });

    sheet.footer.addEventListener('click', (ev) => {
      const btn = ev.target instanceof Element ? ev.target.closest('[data-act]') : null;
      if (!btn) return;
      const s = store.get('supplements', id);
      if (!s) return;
      if (btn.dataset.act === 'toggle-active') {
        store.update('supplements', id, { active: !isActive(s) });
        haptic();
        toast(isActive(s) ? `${s.name} pausiert` : `${s.name} wieder aktiv`);
      } else if (btn.dataset.act === 'edit') {
        supplementForm({ cat: s.suppId ? findSupplement(s.suppId) : null, supp: s });
      }
    });

    render();
  });
}
