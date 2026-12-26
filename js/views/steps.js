// Schritte: Collection 'steps' { id, date, count }, höchstens ein Eintrag pro Tag.
// Eine Web-App darf nicht selbst auf Apple Health zugreifen. Der Kurzbefehl „Life Schritte“ (App „Kurzbefehle“)
// kopiert die Schritte pro Tag als Text in die Zwischenablage, hier werden sie eingefügt. Alles bleibt auf dem Gerät.
// Karte in der Trainings-Übersicht (stepsCardHtml) und eigene Seite #training?view=steps (mountSteps).

import { store } from '../core/store.js';
import { esc, on, openSheet, formSheet, toast, buildHash, fmt, haptic } from '../core/ui.js';
import { icon } from '../core/icons.js';
import { bars } from '../core/charts.js';
import { todayISO, toISO, addDays, daysBetween, fmtDate, isValidISO, isoFromTs } from '../core/date.js';
import { trendCardHtml, condense, averageBetween } from '../components/trend.js';

const MAX_STEPS = 200000;
const LIST_STEP = 14;
const RECENT_DAYS = 90; // so weit zurück bleiben die Jahres-Archive geschlossen
const SHORTCUT_NAME = 'Life Schritte';
const SHORTCUT_URL = `shortcuts://run-shortcut?name=${encodeURIComponent(SHORTCUT_NAME)}`;
const COLOR = 'var(--c-steps)';

let range = '7d'; // überdauert Routenwechsel

// ---------------------------------------------------------------------------
// Text aus dem Kurzbefehl lesen
// ---------------------------------------------------------------------------

const MONTHS = { jan: 1, jän: 1, feb: 2, mär: 3, mae: 3, mrz: 3, mar: 3, apr: 4, mai: 5, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, okt: 10, oct: 10, nov: 11, dez: 12, dec: 12 };
const MON = `(${Object.keys(MONTHS).join('|')})[a-zäöü]*\\.?`;
const DATE_RES = [
  { re: /(^|\D)(20\d\d)-(\d\d?)-(\d\d?)(?!\d)/g, pick: (y, m, d) => [y, m, d] },
  { re: /(^|\D)(\d\d?)\.(\d\d?)\.(20\d\d|\d\d)(?!\d)/g, pick: (d, m, y) => [y, m, d] },
  { re: new RegExp(`(^|\\D)(\\d\\d?)\\.? ?${MON},? (20\\d\\d)(?!\\d)`, 'gi'), pick: (d, m, y) => [y, m, d] },
  { re: new RegExp(`(^|[^a-zäöü])${MON} (\\d\\d?)(?:st|nd|rd|th)?,? (20\\d\\d)(?!\\d)`, 'gi'), pick: (m, d, y) => [y, m, d] }
];
const UTC_RE = /20\d\d-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d+)?)?Z/g;
const TIME_RE = /T?\d\d?:\d\d(?!\d)(?::[0-5]\d(?:\.\d+(?=[+-]\d)|(?!\d|\.\d)))?(?: ?(?:AM|PM|Uhr)\b)?(?: ?(?:GMT|UTC)?[+-](?:0\d|1[0-4]):?[0-5]\d(?!\d)| ?(?:GMT|UTC)[+-]\d\d?)?|\b\d\d? ?(?:AM|PM|Uhr)\b/gi;
// 8.432 · 8,432 · 8 432 · 8.432,5 – sonst 8432 · 8432,0 · 8432.57
const NUM_RE = /-?\d{1,3}(?:([., '])\d{3}(?:\1\d{3})*)(?:[.,]\d+)?(?!\d)|-?\d+(?:[.,]\d+)?/g;
const GROUPED_RE = /^-?\d{1,3}([., '])\d{3}(?:\1\d{3})*(?:[.,]\d+)?$/;

const pad2 = (n) => String(n).padStart(2, '0');

function readNumber(s) {
  const m = GROUPED_RE.exec(s);
  return Number((m ? s.split(m[1]).join('') : s).replace(',', '.'));
}

/** Eine Zeile → { dates: [iso], nums: [Zahl], odd }; Uhrzeiten werden vorher entfernt. */
function readLine(raw) {
  const dates = [];
  let line = raw.replace(UTC_RE, (s) => {
    const d = new Date(s);
    return Number.isNaN(d.getTime()) ? s : `${toISO(d)} `; // UTC → Tag hier
  });
  DATE_RES.forEach(({ re, pick }) => {
    line = line.replace(re, (all, before, a, b, c) => {
      const [y, m, d] = pick(a, b, c);
      const iso = `${y.length === 2 ? `20${y}` : y}-${pad2(MONTHS[m.toLowerCase()] || m)}-${pad2(d)}`;
      if (!isValidISO(iso)) return all;
      dates.push(iso);
      return `${before} `;
    });
  });
  const found = line.replace(TIME_RE, ' ').match(NUM_RE) || [];
  return { dates, nums: found.map(readNumber), odd: found.some((n) => /^-?0\d/.test(n)) }; // „001“ = Rest einer Uhrzeit
}

/**
 * Text des Kurzbefehls → { days: [{ date, count }], error? } (nach Datum sortiert).
 * Versteht erst alle Datumszeilen, dann alle Zahlenzeilen, sowie „Datum Zahl“ pro Zeile.
 * Mehrere Werte am selben Tag werden addiert. Passt etwas nicht zusammen: Fehler statt raten.
 */
export function parseStepsText(text, today = todayISO()) {
  const fail = (error) => ({ days: [], error });
  const dates = [];
  const nums = [];
  let shape = ''; // je Zeile: D = Datum, N = Zahl, P = beides
  const lines = String(text ?? '').normalize('NFC')
    .replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, '')
    .replace(/[\u00a0\u2000-\u200a\u202f]/g, ' ')
    .replace(/\u2212/g, '-')
    .split(/[\r\n\u2028\u2029]+/);
  for (const raw of lines) {
    const r = readLine(raw);
    if (!r.dates.length && !r.nums.length) continue;
    if (r.dates.length > 1 || r.nums.length > 1 || r.odd) {
      return fail(`Diese Zeile ist nicht eindeutig: „${raw.trim().slice(0, 60)}“. Pro Zeile darf nur ein Datum und eine Zahl stehen.`);
    }
    dates.push(...r.dates);
    nums.push(...r.nums);
    shape += r.dates.length ? (r.nums.length ? 'P' : 'D') : 'N';
  }
  if (!dates.length) return fail('Im Text steht kein Datum. Starte zuerst den Kurzbefehl und füge dann ein.');
  if (!nums.length) return fail('Im Text stehen nur Datumsangaben, aber keine Schritte. Prüf im Kurzbefehl, ob in der zweiten Zeile „Wert“ gewählt ist.');
  if (dates.length !== nums.length) {
    return fail(`Der Text passt nicht zusammen: ${dates.length}-mal Datum, aber ${nums.length}-mal Schritte. Prüf die Aktion „Text“ im Kurzbefehl und starte ihn noch einmal.`);
  }
  // Paare, zwei Blöcke, abwechselnde Zeilen – oder zwei Blöcke ohne Zeilenumbruch dazwischen
  if (!/^(?:P+|D+N+|N+D+|(?:DN)+|(?:ND)+|D+PN+)$/.test(shape)) {
    return fail('Die Reihenfolge im Text ist unklar. Erst müssen alle Datumszeilen kommen, darunter alle Schritte.');
  }

  const sums = new Map();
  dates.forEach((date, i) => {
    if (nums[i] > 0 && date <= today) sums.set(date, (sums.get(date) || 0) + nums[i]);
  });
  const days = Array.from(sums, ([date, sum]) => ({ date, count: Math.round(sum) }))
    .filter((d) => d.count > 0 && d.count <= MAX_STEPS)
    .sort((a, b) => a.date.localeCompare(b.date));
  return days.length ? { days } : fail('Im Text sind keine brauchbaren Schritte.');
}

// ---------------------------------------------------------------------------
// Lesen & Speichern
// ---------------------------------------------------------------------------

/** Einträge → Map(iso → Eintrag). Bei doppelten Tagen (z. B. nach einem Backup-Import) gilt der neueste. */
function byDay(list) {
  const map = new Map();
  list.forEach((e) => {
    if (!isValidISO(e.date) || !(Number(e.count) > 0)) return;
    const cur = map.get(e.date);
    if (!cur || (Number(e.updatedAt) || 0) >= (Number(cur.updatedAt) || 0)) map.set(e.date, e);
  });
  return map;
}

/** Schritte im Zeitraum (inkl.): Map(iso → Zahl), nur erfasste Tage. */
export function stepsBetween(from, to) {
  return new Map(Array.from(byDay(store.between('steps', from, to)), ([iso, e]) => [iso, Number(e.count)]));
}

const idsOn = (iso) => store.byDate('steps', iso).map((e) => e.id);

/**
 * Tage übernehmen: vorhandene ersetzen, andere bleiben. dropDate: Tag, der dabei wegfällt (Datum geändert).
 * → { changed, undo } oder null, wenn nicht gespeichert werden konnte (dann ist alles wie vorher).
 */
function saveDays(days, dropDate = '') {
  const dates = days.map((d) => d.date).sort();
  const current = byDay(store.between('steps', dates[0], dates[dates.length - 1]));
  const before = [];
  const patches = [];
  const fresh = [];
  days.forEach(({ date, count }) => {
    const old = current.get(date);
    if (!old) fresh.push({ date, count });
    else if (Number(old.count) !== count) {
      before.push(old);
      patches.push({ id: old.id, count });
    }
  });
  if (dropDate) before.push(...store.removeMany('steps', idsOn(dropDate)));
  if (patches.length) store.updateMany('steps', patches);
  const added = fresh.length ? store.addMany('steps', fresh) : [];
  const undo = () => {
    store.removeMany('steps', added.map((e) => e.id));
    store.restoreMany('steps', before);
  };
  if (added.length < fresh.length) {
    undo();
    return null;
  }
  return { changed: patches.length + fresh.length, undo };
}

/**
 * „In den letzten 14 Tagen“ beginnt im Kurzbefehl zur aktuellen Uhrzeit: Der älteste Tag ist dann nur ein halber.
 * Er darf einen gespeicherten Tag nicht verkleinern; ist er neu, bleibt er bei längeren Listen weg.
 */
function withoutPartialDay(days) {
  const [first, ...rest] = days;
  const old = stepsBetween(first.date, first.date).get(first.date) || 0;
  if (!old && days.length >= 7) return rest;
  return [{ ...first, count: Math.max(first.count, old) }, ...rest];
}

const dayText = (n) => `${fmt.int(n)} ${n === 1 ? 'Tag' : 'Tage'}`;

function dayLabel(iso) {
  const diff = daysBetween(iso, todayISO());
  return diff === 0 ? 'Heute' : diff === 1 ? 'Gestern' : fmtDate(iso, 'medium');
}

async function editDay(entry = null) {
  const v = await formSheet({
    title: entry ? 'Schritte ändern' : 'Schritte eintragen',
    fields: [
      { name: 'count', label: 'Schritte', type: 'number', value: entry ? entry.count : null, min: 1, max: MAX_STEPS, required: true, placeholder: 'z. B. 8.000', half: true },
      { name: 'date', label: 'Datum', type: 'date', value: entry ? entry.date : todayISO(), max: todayISO(), required: true, half: true }
    ],
    onDelete: entry ? true : null
  });
  if (!v) return;
  if (v.__delete) {
    const removed = store.removeMany('steps', idsOn(entry.date));
    if (removed.length) toast('Eintrag gelöscht', { actionText: 'Rückgängig', onAction: () => store.restoreMany('steps', removed) });
    return;
  }
  if (!isValidISO(v.date) || v.date > todayISO()) {
    toast('Bitte wähle ein gültiges Datum.');
    return;
  }
  const replaces = !(entry && entry.date === v.date) && idsOn(v.date).length > 0;
  const saved = saveDays([{ date: v.date, count: Math.round(v.count) }], entry && entry.date !== v.date ? entry.date : '');
  if (!saved) return;
  haptic();
  if (replaces) toast(`Schritte vom ${fmtDate(v.date, 'medium')} ersetzt`, { actionText: 'Rückgängig', onAction: saved.undo });
  else toast('Schritte gespeichert', { type: 'success' });
}

// ---------------------------------------------------------------------------
// Aus Health holen
// ---------------------------------------------------------------------------

/** Fenster: Kurzbefehl starten → einfügen, darunter die Anleitung (beim ersten Mal aufgeklappt). */
export function openStepsImport() {
  const firstTime = !store.settings().stepsImportAt;
  const canPaste = typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.readText === 'function';
  let closed = false;
  const sheet = openSheet({
    title: 'Schritte aus Health',
    full: true,
    className: 'v-training st-sheet',
    onClose: () => { closed = true; },
    body: `
      <p class="tr-hint">Life darf nicht selbst auf Health zugreifen. Der Kurzbefehl „${esc(SHORTCUT_NAME)}“ kopiert deine Schritte, du fügst sie hier ein. Alles bleibt auf deinem iPhone.</p>
      <div class="card pad st-step">
        <div class="st-step-title"><span class="st-n">1</span>Schritte kopieren</div>
        <a class="btn block" href="${esc(SHORTCUT_URL)}">${icon('play', { size: 18 })}Kurzbefehl starten</a>
        <p class="tr-hint">Danach kommst du oben links über „Life“ zurück.</p>
      </div>
      <div class="card pad st-step">
        <div class="st-step-title"><span class="st-n">2</span>Hier einfügen</div>
        <button type="button" class="btn primary block${canPaste ? '' : ' hidden'}" data-act="paste">${icon('copy', { size: 18 })}Einfügen</button>
        <p class="tr-hint${canPaste ? '' : ' hidden'}">Fragt das iPhone nach, tippe auf „Einsetzen“.</p>
        <div class="st-manual${canPaste ? ' hidden' : ''}" data-ref="manual">
          <div class="field">
            <label for="st-text">Text aus dem Kurzbefehl</label>
            <textarea id="st-text" class="textarea" rows="5" autocomplete="off" placeholder="Gedrückt halten und „Einsetzen“ wählen"></textarea>
          </div>
          <button type="button" class="btn block" data-act="take">Übernehmen</button>
        </div>
        <p class="field-error st-error hidden" role="alert" data-ref="error"></p>
      </div>
      <details class="card tr-details"${firstTime ? ' open' : ''}>
        <summary><span>Kurzbefehl einmalig einrichten</span>${icon('chevron-down', { size: 18, cls: 'tr-details-chev' })}</summary>
        <div class="tr-details-body">
          <ol class="st-guide">
            <li>Öffne die Apple-App <b>Kurzbefehle</b> und tippe oben rechts auf <b>+</b>. Nenne den Kurzbefehl genau <b>${esc(SHORTCUT_NAME)}</b>.</li>
            <li>Such die Aktion <b>Health-Messungen suchen</b> und füge sie hinzu. Stell den Filter ein: <b>Typ</b> ist <b>Schritte</b>, <b>Startdatum</b> ist in den letzten <b>365 Tagen</b>. Klapp die Aktion auf und wähl bei <b>Gruppieren nach</b> den <b>Tag</b>.</li>
            <li>Füge die Aktion <b>Text</b> hinzu. Setz darin die Variable <b>Health-Messungen</b> ein, tippe sie an und wähl <b>Startdatum</b>. Geh in eine neue Zeile, setz <b>Health-Messungen</b> noch einmal ein und wähl diesmal <b>Wert</b>.</li>
            <li>Füge die Aktion <b>In die Zwischenablage kopieren</b> hinzu und tippe auf <b>Fertig</b>.</li>
            <li>Starte ihn oben mit Schritt 1. Beim ersten Mal fragt das iPhone nach dem Zugriff auf Health: Erlaube ihn.</li>
          </ol>
          <p><b>Nach dem ersten Mal:</b> Stell die 365 Tage auf 14, dann geht es schneller. Hast du länger nichts geholt, nimm mehr Tage. Schon geholte Tage werden ersetzt, nicht doppelt gezählt.</p>
          <p><b>Mit Apple Watch:</b> Sind die Schritte etwa doppelt so hoch wie in Health, zählen iPhone und Uhr beide. Füge dann in der ersten Aktion den Filter <b>Quelle</b> hinzu und wähl nur ein Gerät.</p>
          <p>Je nach iOS-Version heißen die Aktionen etwas anders, zum Beispiel „Health-Samples“ statt „Health-Messungen“.</p>
        </div>
      </details>`
  });
  const ref = (name) => sheet.body.querySelector(`[data-ref="${name}"]`);

  const showError = (text) => {
    const el = ref('error');
    el.textContent = text;
    el.classList.toggle('hidden', !text);
  };
  const take = (text) => {
    if (!text.trim()) {
      showError('Da ist noch nichts zum Einfügen. Starte zuerst den Kurzbefehl.');
      return;
    }
    const { days, error } = parseStepsText(text);
    if (error) {
      showError(error);
      return;
    }
    const saved = saveDays(withoutPartialDay(days));
    if (!saved) return; // Meldung kommt vom Store
    store.setSetting('stepsImportAt', Date.now());
    haptic();
    sheet.close();
    if (saved.changed) toast(`Schritte für ${dayText(saved.changed)} übernommen`, { actionText: 'Rückgängig', onAction: saved.undo });
    else toast('Deine Schritte sind schon aktuell.');
  };

  on(sheet.body, 'click', '[data-act]', async (e, el) => {
    showError('');
    if (el.dataset.act === 'take') {
      take(sheet.body.querySelector('#st-text').value);
      return;
    }
    let text;
    try {
      text = await navigator.clipboard.readText();
    } catch (err) {
      if (closed) return;
      ref('manual').classList.remove('hidden');
      showError('Einfügen hat nicht geklappt. Halte im Textfeld gedrückt und wähle „Einsetzen“.');
      return;
    }
    if (!closed) take(String(text || ''));
  });
}

// ---------------------------------------------------------------------------
// Karte in der Trainings-Übersicht
// ---------------------------------------------------------------------------

/** Heute (oder letzter Tag), 7-Tage-Schnitt und Balken. Knopf data-act="steps-import" → openStepsImport(). */
export function stepsCardHtml() {
  const today = todayISO();
  const days = stepsBetween(addDays(today, -RECENT_DAYS), today);
  if (!days.size) {
    return `<a class="card pad tr-tips-teaser" href="${esc(buildHash('training', { view: 'steps' }))}">${icon('activity', { size: 20 })}<span>Hol deine Schritte aus Apple Health und sieh sie als Grafik.</span>${icon('chevron-right', { size: 18 })}</a>`;
  }
  const last = Array.from(days.keys()).sort().pop();
  const from = addDays(today, -6);
  const { avg } = averageBetween(days, from, today);
  return `
    <div class="card pad">
      <div class="tr-bw-top">
        <div class="stat"><span class="stat-label">${esc(dayLabel(last))}</span><span class="stat-value num">${esc(fmt.int(days.get(last)))}</span></div>
        <button type="button" class="btn sm st-get" data-act="steps-import">${icon('download', { size: 16 })}Aus Health holen</button>
      </div>
      ${avg === null
    ? '<div class="tr-bw-trend">In den letzten 7 Tagen ist nichts erfasst.</div>'
    : `<div class="tr-bw-trend">${esc(`Ø ${fmt.int(avg)} pro Tag in den letzten 7 Tagen`)}</div>
      <div class="tr-chart">${bars({ data: condense(days, from, today, {}), height: 100, color: COLOR, format: fmt.int })}</div>`}
    </div>`;
}

// ---------------------------------------------------------------------------
// Eigene Seite
// ---------------------------------------------------------------------------

export function mountSteps(root) {
  let limit = LIST_STEP;

  const render = () => {
    const today = todayISO();
    const { weekStart, stepsImportAt } = store.settings();
    // Archive nur öffnen, wenn die Liste sie wirklich braucht
    let entries = byDay(store.between('steps', addDays(today, -RECENT_DAYS), today));
    if (entries.size <= limit) entries = byDay(store.all('steps'));
    const list = Array.from(entries.values()).sort((a, b) => b.date.localeCompare(a.date));

    const content = !list.length ? `
        <div class="card">
          <div class="empty">
            <div class="empty-icon">${icon('activity')}</div>
            <div class="empty-title">Noch keine Schritte</div>
            <div class="empty-text">Hol sie mit einem Kurzbefehl aus Apple Health oder trag sie oben rechts von Hand ein.</div>
            <button type="button" class="btn primary" data-act="steps-import">${icon('download', { size: 18 })}Aus Health holen</button>
          </div>
        </div>` : `
        <section class="section">
          ${trendCardHtml({ range, today, weekStart, getDays: stepsBetween, format: fmt.int, color: COLOR, label: 'Durchschnitt pro Tag' })}
          <button type="button" class="btn block st-import" data-act="steps-import">${icon('download', { size: 18 })}Aus Health holen</button>
          ${stepsImportAt ? `<p class="small muted st-last">${esc(`Zuletzt geholt: ${dayLabel(isoFromTs(stepsImportAt))}`)}</p>` : ''}
        </section>
        <section class="section">
          <div class="section-head"><h2 class="section-title">Tage</h2></div>
          <div class="list">${list.slice(0, limit).map((e) => `
            <button type="button" class="list-item tappable" data-step="${esc(e.id)}">
              <span class="li-main">
                <span class="li-title num">${esc(fmt.int(e.count))}</span>
                <span class="li-sub">${esc(fmtDate(e.date, 'full'))}</span>
              </span>
              <span class="li-end">${icon('chevron-right', { size: 18 })}</span>
            </button>`).join('')}
          </div>
          ${list.length > limit ? '<button type="button" class="btn ghost block st-more" data-act="steps-more">Mehr zeigen</button>' : ''}
        </section>`;

    root.innerHTML = `
      <header class="view-header">
        <a class="vh-back" href="#training">${icon('chevron-left')}<span>Training</span></a>
        <h1 class="vh-title">Schritte</h1>
        <div class="vh-actions"><button type="button" class="icon-btn primary" data-act="steps-add" aria-label="Schritte eintragen">${icon('plus')}</button></div>
      </header>
      <div class="view-body">${content}</div>`;
  };

  const offs = [
    on(root, 'click', '[data-act]', (e, el) => {
      const act = el.dataset.act;
      if (act === 'steps-import') openStepsImport();
      else if (act === 'steps-add') editDay();
      else if (act === 'steps-more') {
        limit += 30;
        render();
      } else if (act === 'trend-range') {
        range = el.dataset.range;
        render();
      }
    }),
    on(root, 'click', '[data-step]', (e, el) => {
      const entry = store.get('steps', el.dataset.step);
      if (entry) editDay(entry);
    }),
    store.subscribe('steps', render),
    store.subscribe('settings', render)
  ];
  render();
  return () => offs.forEach((off) => off());
}
