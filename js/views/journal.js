// Journal: ein Eintrag pro Tag mit Bewertung (1–4) und kurzer Beschreibung.
// Eigene Collection 'journal' { id, date, rating, text } – getrennt von den Terminen.
// Die Ansicht sitzt im Kalender (calendar.js, Modus 'journal'); Home zeigt nur die Erinnerung.
import { store } from '../core/store.js';
import { esc, openSheet, confirmDialog, toast, haptic } from '../core/ui.js';
import { icon } from '../core/icons.js';
import { todayISO, isValidISO, addDays, startOfMonth, endOfMonth, daysBetween, fmtDate, weekdayShort } from '../core/date.js';
import { monthGridHtml, yearGridHtml } from '../components/yeargrid.js';
import { latestByDay, sleepEntry, sleepText, openSleepSheet, sleepPromptHtml, sleepViewHtml } from './sleep.js';

export const RATINGS = Object.freeze([
  { value: 1, label: 'Schlecht' },
  { value: 2, label: 'Okay' },
  { value: 3, label: 'Gut' },
  { value: 4, label: 'Super' }
]);
const REMIND_FROM_HOUR = 20;
const MAX_TEXT = 2000;
const drafts = new Map(); // Datum → { rating, text }: ungespeichertes, falls das Fenster zugewischt wird

const ratingOf = (e) => RATINGS.find((r) => r.value === Number(e && e.rating)) || null;

/** Einträge im Zeitraum als Map(Datum → Eintrag); je Tag zählt der zuletzt geänderte. */
const entriesByDay = (from, to) => latestByDay('journal', from, to, ratingOf);

export function journalEntry(iso) {
  return entriesByDay(iso, iso).get(iso) || null;
}

/** Offene Erinnerungen für Home: gestern vergessen (ganztags) und heute (ab 20 Uhr). */
export function journalReminders(now = new Date()) {
  const today = todayISO();
  const yesterday = addDays(today, -1);
  const since = store.settings().journalSince;
  const days = entriesByDay(yesterday, today);
  const out = [];
  if (isValidISO(since) && yesterday >= since && !days.has(yesterday)) out.push(yesterday);
  if (now.getHours() >= REMIND_FROM_HOUR && !days.has(today)) out.push(today);
  return out;
}

export function journalPromptHtml(day) {
  const isToday = day === todayISO();
  return `
    <button type="button" class="jr-prompt" data-act="jr-open" data-day="${esc(day)}">
      <span class="jr-prompt-ico" aria-hidden="true">${icon('book', { size: 19 })}</span>
      <span class="jr-prompt-main">
        <span class="jr-prompt-title">${isToday ? 'Heute noch Journal' : 'Gestern noch eintragen'}</span>
        <span class="jr-prompt-sub">${isToday ? 'Wie war dein Tag?' : `Journal für ${esc(fmtDate(day, 'long'))}`}</span>
      </span>
      ${icon('chevron-right', { size: 18 })}
    </button>`;
}

// ---------- Eintragen ----------

function sheetTitle(day) {
  const diff = daysBetween(day, todayISO());
  return diff === 0 || diff === 1 ? `${fmtDate(day, 'relative')}, ${fmtDate(day, 'medium')}` : `${weekdayShort(day)}, ${fmtDate(day, 'numeric')}`;
}

/** Sheet zum Bewerten und Beschreiben eines Tages (neu oder ändern). Zukünftige Tage: nichts. */
export function openJournalSheet(day) {
  if (!isValidISO(day) || day > todayISO()) return null;
  const entry = journalEntry(day);
  const draft = drafts.get(day);
  const saved = { rating: entry ? Number(entry.rating) : 0, text: entry ? String(entry.text || '') : '' };
  const st = { ...saved, ...draft };
  let closedByAction = false;

  const sheet = openSheet({
    title: sheetTitle(day),
    className: 'jr-sheet',
    body: `
      <div class="jr-q" id="jr-q">Wie war der Tag?</div>
      <div class="jr-rate" role="radiogroup" aria-labelledby="jr-q">
        ${RATINGS.map((r) => `<button type="button" role="radio" class="jr-rate-btn" data-rating="${r.value}" aria-checked="false"><i aria-hidden="true"></i><span>${r.label}</span></button>`).join('')}
      </div>
      <div class="list jr-sleep">
        <button type="button" class="list-item tappable" data-jr-sleep>
          <span class="li-icon">${icon('moon')}</span>
          <span class="li-main"><span class="li-title">Schlaf</span><span class="li-sub num"></span></span>
          <span class="li-end">${icon('chevron-right')}</span>
        </button>
      </div>
      <div class="field">
        <label for="jr-text">Kurz beschreiben (optional)</label>
        <textarea id="jr-text" class="textarea" rows="5" maxlength="${MAX_TEXT}" autocapitalize="sentences" placeholder="Was war los?">${esc(st.text)}</textarea>
      </div>`,
    footer: `
      ${entry ? '<button type="button" class="btn danger" data-jr="delete">Löschen</button>' : ''}
      <button type="button" class="btn primary" data-jr="save">Speichern</button>`,
    onClose: () => {
      offSleep();
      if (closedByAction) return;
      if (st.rating !== saved.rating || st.text !== saved.text) drafts.set(day, { rating: st.rating, text: st.text });
      else drafts.delete(day);
    }
  });
  const textarea = sheet.body.querySelector('textarea');
  // Schlaf wird für sich gespeichert und liegt als eigenes Fenster darüber; der Entwurf hier bleibt stehen.
  const paintSleep = () => { sheet.body.querySelector('.jr-sleep .li-sub').textContent = sleepText(sleepEntry(day)) || 'Eintragen'; };
  const offSleep = store.subscribe('sleep', paintSleep);
  paintSleep();
  const paint = () => sheet.body.querySelectorAll('[data-rating]').forEach((b) => {
    const active = Number(b.dataset.rating) === st.rating;
    b.classList.toggle('active', active);
    b.setAttribute('aria-checked', String(active));
  });
  const done = () => {
    closedByAction = true;
    drafts.delete(day);
    sheet.close();
  };
  paint();

  textarea.addEventListener('input', () => { st.text = textarea.value; });
  sheet.body.addEventListener('click', (e) => {
    const btn = e.target instanceof Element ? e.target.closest('[data-rating], [data-jr-sleep]') : null;
    if (!btn) return;
    if (!btn.dataset.rating) { haptic(6); openSleepSheet(day); return; }
    st.rating = Number(btn.dataset.rating);
    haptic();
    paint();
  });
  sheet.footer.addEventListener('click', async (e) => {
    const btn = e.target instanceof Element ? e.target.closest('[data-jr]') : null;
    if (!btn) return;
    if (btn.dataset.jr === 'save') {
      if (!st.rating) { toast('Wähl noch aus, wie der Tag war.'); return; }
      const data = { date: day, rating: st.rating, text: textarea.value.trim() };
      const current = journalEntry(day);
      done();
      if (current) store.update('journal', current.id, data);
      else store.add('journal', data);
      haptic(12);
      toast('Journal gespeichert');
      return;
    }
    const ok = await confirmDialog({ title: 'Eintrag löschen?', message: `Der Journal-Eintrag vom ${fmtDate(day, 'numeric')} wird gelöscht.`, confirmText: 'Löschen', danger: true });
    if (!ok) return;
    const removed = store.removeMany('journal', store.byDate('journal', day).map((x) => x.id));
    done();
    if (removed.length) toast('Eintrag gelöscht', { actionText: 'Rückgängig', onAction: () => store.restoreMany('journal', removed) });
  });
  return sheet;
}

// ---------- Ansicht im Kalender ----------

function legendHtml(days) {
  const n = { 1: 0, 2: 0, 3: 0, 4: 0 };
  days.forEach((e) => { n[Number(e.rating)]++; });
  return `
    <div class="jr-legend">
      ${RATINGS.map((r) => `<span data-rating="${r.value}"><i aria-hidden="true"></i>${r.label}<b class="num">${n[r.value]}</b></span>`).join('')}
    </div>`;
}

function dayCellHtml(d, days, today) {
  const e = days.get(d);
  const r = ratingOf(e);
  const cls = `cg-day${d === today ? ' today' : ''}${r ? ' on' : ''}`;
  const num = `<span class="cg-n num">${Number(d.slice(8, 10))}</span>`;
  if (d > today) return `<span class="${cls} future">${num}</span>`;
  return `<button type="button" class="${cls}" data-act="jr-open" data-day="${d}"${r ? ` data-rating="${r.value}"` : ''} aria-label="${esc(`${fmtDate(d, 'long')}: ${r ? r.label : 'noch kein Eintrag'}`)}">${num}</button>`;
}

function entryRowHtml(e) {
  const r = ratingOf(e);
  return `
    <button type="button" class="list-item tappable jr-row" data-act="jr-open" data-day="${esc(e.date)}" data-rating="${r.value}">
      <i class="jr-dot" aria-hidden="true"></i>
      <span class="li-main">
        <span class="li-title">${esc(`${weekdayShort(e.date)}, ${fmtDate(e.date, 'medium')}`)}<small>${r.label}</small></span>
        ${e.text ? `<span class="li-sub wrap jr-text">${esc(e.text)}</span>` : ''}
      </span>
    </button>`;
}

function viewSwitchHtml(view) {
  return `
    <div class="segmented sm" role="group" aria-label="Ansicht">
      ${[['month', 'Monat'], ['year', 'Jahr'], ['sleep', 'Schlaf']].map(([id, label]) => `<button type="button" class="${id === view ? 'active' : ''}" aria-pressed="${id === view}" data-act="jr-view" data-view="${id}">${label}</button>`).join('')}
    </div>`;
}

/**
 * Inhalt des Journal-Modus. view = 'month' | 'year' | 'sleep', month = 'JJJJ-MM-01', range/limit nur für Schlaf.
 * Die Klicks (data-act="jr-…", "sl-…", "trend-range") behandelt calendar.js.
 */
export function journalViewHtml({ today, weekStart, view, month, range, limit }) {
  if (view === 'sleep') return `${viewSwitchHtml(view)}<div class="sl-view">${sleepViewHtml({ today, weekStart, range, limit })}</div>`;
  const year = view === 'year';
  const y = month.slice(0, 4);
  const days = year ? entriesByDay(`${y}-01-01`, `${y}-12-31`) : entriesByDay(month, endOfMonth(month));
  const isLast = year ? y >= today.slice(0, 4) : month >= startOfMonth(today);
  const recent = entriesByDay(addDays(today, -1), today);
  const since = store.settings().journalSince;
  const prompts = [];
  if (!recent.has(today)) prompts.push(today);
  if (isValidISO(since) && addDays(today, -1) >= since && !recent.has(addDays(today, -1))) prompts.push(addDays(today, -1));
  const promptsHtml = prompts.map(journalPromptHtml).join('') + sleepPromptHtml(today);
  const count = days.size === 1 ? '1 Eintrag' : `${days.size} Einträge`;

  const main = year
    ? yearGridHtml(y, weekStart, {
      attrs: 'data-act="jr-month"',
      count: (list) => list.filter((d) => days.has(d)).length,
      countLabel: (n) => (n === 1 ? '1 Eintrag' : `${n} Einträge`),
      dayAttrs: (d) => {
        const r = ratingOf(days.get(d));
        return `class="${r ? 'on' : ''}${d === today ? ' today' : ''}"${r ? ` data-rating="${r.value}"` : ''}`;
      }
    })
    : monthGridHtml(month, weekStart, (d) => dayCellHtml(d, days, today));
  const list = Array.from(days.values()).sort((a, b) => b.date.localeCompare(a.date));

  return `
    ${promptsHtml ? `<div class="jr-prompts">${promptsHtml}</div>` : ''}
    ${viewSwitchHtml(view)}
    <div class="date-nav cg-nav">
      <button type="button" class="icon-btn" data-act="jr-step" data-step="-1" aria-label="${year ? 'Voriges Jahr' : 'Voriger Monat'}">${icon('chevron-left')}</button>
      <div aria-live="polite"><span class="dn-title">${esc(year ? y : fmtDate(month, 'month'))}</span><span class="dn-sub">${count}</span></div>
      <button type="button" class="icon-btn" data-act="jr-step" data-step="1" aria-label="${year ? 'Nächstes Jahr' : 'Nächster Monat'}"${isLast ? ' disabled' : ''}>${icon('chevron-right')}</button>
    </div>
    ${main}
    ${legendHtml(days)}
    ${year ? '' : (list.length
    ? `<div class="list jr-list">${list.map(entryRowHtml).join('')}</div>`
    : '<p class="small muted jr-hint">Tippe auf einen Tag, um ihn zu bewerten.</p>')}`;
}
