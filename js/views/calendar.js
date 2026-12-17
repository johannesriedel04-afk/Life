// Kalender: Tag / Woche / Monat, wöchentliche Wiederholungen, Stunden pro Kategorie.
import { store } from '../core/store.js';
import { esc, on, openSheet, actionSheet, toast, navigate, fmt, haptic, debounce, buildHash } from '../core/ui.js';
import { icon } from '../core/icons.js';
import {
  todayISO, isValidISO, addDays, addMonths, startOfWeek, endOfWeek, startOfMonth, endOfMonth,
  daysBetween, rangeDays, weekdayShort, weekdayLong, fmtDate, timeToMin, minToTime, isoWeek,
  isoFromTs, MONTHS_SHORT
} from '../core/date.js';

// ---------- Konstanten ----------

/** Kategorien laut Vertrag – dur = Standarddauer in Minuten für neue Termine. */
export const CATEGORIES = Object.freeze([
  { id: 'uni', label: 'Uni', icon: 'book', dur: 90 },
  { id: 'work', label: 'Arbeit', icon: 'briefcase', dur: 60 },
  { id: 'free', label: 'Freizeit', icon: 'sun', dur: 60 },
  { id: 'sport', label: 'Sport', icon: 'dumbbell', dur: 60 },
  { id: 'appt', label: 'Termin', icon: 'calendar', dur: 60 },
  { id: 'other', label: 'Sonstiges', icon: 'circle', dur: 60 }
]);
const CAT_IDS = CATEGORIES.map((c) => c.id);
const CAT = Object.fromEntries(CATEGORIES.map((c) => [c.id, c]));

const MODES = ['day', 'week', 'month'];
const MODE_LABELS = { day: 'Tag', week: 'Woche', month: 'Monat' };
const DAY_START_H = 7;          // Standard-Sichtbereich 7–23 Uhr
const DAY_END_H = 23;
const HOUR_H = { week: 48, day: 60 };
const MIN_BLOCK_MIN = 22;       // Mindesthöhe eines Blocks (in Minuten) für Layout & Darstellung
const MAX_ALLDAY_WEEK = 2;      // Ganztags-Chips pro Tag in der Wochenansicht
const MAX_DOTS = 4;
const DOUBLE_TAP_MS = 380;
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;
const NBSP = '\u00a0';

let lastCat = 'uni';            // zuletzt gewählte Kategorie (für neue Termine)
let formSeq = 0;

// ---------- Hilfsfunktionen ----------

const pad = (n) => String(n).padStart(2, '0');
const validTime = (t) => TIME_RE.test(String(t ?? ''));
const ic = (name, size = 18, cls = '') => icon(name, { size, cls });

function tsToTime(ms) {
  const d = new Date(Number(ms));
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function nowMinutes() {
  const d = new Date();
  return d.getHours() * 60 + d.getMinutes();
}

function uniq(arr) {
  return Array.from(new Set(arr));
}

/** Minuten → '14,5 h' */
function fmtHours(min) {
  return `${fmt.num(min / 60, 1)}${NBSP}h`;
}

/** '14.–20. Dez.' bzw. '29. Dez. – 4. Jan.' */
function rangeLabel(from, to) {
  const [fy, fm, fd] = from.split('-').map(Number);
  const [ty, tm, td] = to.split('-').map(Number);
  if (fy === ty && fm === tm) return `${fd}.–${td}.${NBSP}${MONTHS_SHORT[tm - 1]}`;
  return `${fd}.${NBSP}${MONTHS_SHORT[fm - 1]} – ${td}.${NBSP}${MONTHS_SHORT[tm - 1]}`;
}

/** Endminute eines Termins (ohne/ungültiges Ende: +60 min, Ende ≤ Start: Mitternacht). */
function endMinOf(ev) {
  const s = timeToMin(ev.start);
  if (!validTime(ev.end)) return Math.min(s + 60, 1440);
  const e = timeToMin(ev.end);
  return e > s ? e : 1440;
}

function timeRange(ev) {
  if (ev.allDay) return 'Ganztägig';
  const e = endMinOf(ev);
  return `${ev.start}–${e >= 1440 ? '24:00' : minToTime(e)}`;
}

/** Normalisiert einen gespeicherten Termin (robust gegen alte/kaputte Daten). */
function normEvent(e) {
  if (!e || !isValidISO(e.date)) return null;
  const start = validTime(e.start) ? e.start : '';
  const end = validTime(e.end) ? e.end : '';
  return {
    ...e,
    title: String(e.title ?? '').trim() || 'Ohne Titel',
    cat: CAT_IDS.includes(e.cat) ? e.cat : 'other',
    start,
    end,
    allDay: Boolean(e.allDay) || !start,
    repeat: e.repeat === 'weekly' ? 'weekly' : 'none',
    until: isValidISO(e.until) ? e.until : '',
    location: String(e.location ?? ''),
    note: String(e.note ?? ''),
    exceptions: Array.isArray(e.exceptions) ? e.exceptions.filter(isValidISO) : []
  };
}

function compareOcc(a, b) {
  if (a.date !== b.date) return a.date < b.date ? -1 : 1;
  if (a.allDay !== b.allDay) return a.allDay ? -1 : 1;
  return timeToMin(a.start) - timeToMin(b.start)
    || endMinOf(a) - endMinOf(b)
    || a.title.localeCompare(b.title, 'de');
}

/** Alle Termine eines wöchentlichen Serie im Zeitraum (ohne Ausnahmen). */
function seriesDates(ev, fromIso, toIso) {
  const out = [];
  let d = ev.date;
  if (d < fromIso) d = addDays(d, Math.ceil(daysBetween(d, fromIso) / 7) * 7);
  let guard = 0;
  while (d <= toIso && (!ev.until || d <= ev.until) && guard < 1200) {
    out.push(d);
    d = addDays(d, 7);
    guard++;
  }
  return out;
}

/**
 * Expandiert einfache + wöchentliche Termine im Zeitraum (inklusiv).
 * → [{ ...event, date: Termin-Datum, seriesStart, _occ }] sortiert nach Datum/Start.
 * _occ: true = Vorkommen einer wöchentlichen Serie, false = Einzeltermin.
 * id bleibt die id des gespeicherten Events (bei Serien: die Serien-id).
 */
export function eventsBetween(fromIso, toIso) {
  if (!isValidISO(fromIso) || !isValidISO(toIso) || fromIso > toIso) return [];
  const raw = store.where('events', (e) => e && typeof e.date === 'string' && e.date <= toIso
    && (e.date >= fromIso || e.repeat === 'weekly'));
  const out = [];
  raw.forEach((r) => {
    const ev = normEvent(r);
    if (!ev) return;
    if (ev.repeat !== 'weekly') {
      if (ev.date >= fromIso) out.push({ ...ev, seriesStart: ev.date, _occ: false });
      return;
    }
    if (ev.until && ev.until < fromIso) return;
    const ex = new Set(ev.exceptions);
    seriesDates(ev, fromIso, toIso).forEach((d) => {
      if (!ex.has(d)) out.push({ ...ev, date: d, seriesStart: ev.date, _occ: true });
    });
  });
  return out.sort(compareOcc);
}

/** Abgeschlossene Workouts als (nicht editierbare) Kalender-Einträge. */
function workoutsBetween(fromIso, toIso) {
  return store.where('workouts', (w) => w && w.endedAt && typeof w.date === 'string' && w.date >= fromIso && w.date <= toIso)
    .filter((w) => isValidISO(w.date))
    .map((w) => {
      const startedAt = Number(w.startedAt);
      const endedAt = Number(w.endedAt);
      let start = '';
      let end = '';
      if (startedAt && isoFromTs(startedAt) === w.date) {
        start = tsToTime(startedAt);
        if (endedAt > startedAt) end = isoFromTs(endedAt) === w.date ? tsToTime(endedAt) : '23:59';
        if (!end || timeToMin(end) <= timeToMin(start)) end = minToTime(Math.min(timeToMin(start) + 60, 1439));
      }
      const durMin = startedAt && endedAt > startedAt ? Math.min((endedAt - startedAt) / 60000, 360) : 0;
      return {
        kind: 'workout',
        id: w.id,
        title: String(w.name ?? '').trim() || 'Training',
        cat: 'sport',
        date: w.date,
        start,
        end,
        allDay: !start,
        durMin,
        exCount: Array.isArray(w.exercises) ? w.exercises.length : 0
      };
    })
    .sort(compareOcc);
}

/** Termine + Workouts eines Zeitraums, gruppiert nach Tag. */
function collect(fromIso, toIso) {
  const events = eventsBetween(fromIso, toIso).map((e) => ({ ...e, kind: 'event' }));
  const workouts = workoutsBetween(fromIso, toIso);
  const byDay = new Map();
  rangeDays(fromIso, toIso).forEach((d) => byDay.set(d, []));
  events.concat(workouts).forEach((it) => {
    if (byDay.has(it.date)) byDay.get(it.date).push(it);
  });
  byDay.forEach((list) => list.sort(compareOcc));
  return { events, workouts, byDay };
}

/** Überlappende Blöcke nebeneinander: liefert {item, s, e, col, cols}. */
function layoutDay(items) {
  const sorted = items
    .map((it) => {
      const s = timeToMin(it.start);
      return { it, s, e: Math.max(endMinOf(it), s + MIN_BLOCK_MIN) };
    })
    .sort((a, b) => a.s - b.s || b.e - a.e);
  const result = [];
  let cluster = [];
  let columns = [];
  let clusterEnd = -1;
  const flush = () => {
    const n = columns.length;
    cluster.forEach((x) => { x.cols = n; });
    cluster = [];
    columns = [];
    clusterEnd = -1;
  };
  sorted.forEach((x) => {
    if (cluster.length && x.s >= clusterEnd) flush();
    let col = columns.findIndex((end) => end <= x.s);
    if (col === -1) {
      col = columns.length;
      columns.push(x.e);
    } else {
      columns[col] = x.e;
    }
    x.col = col;
    cluster.push(x);
    result.push(x);
    clusterEnd = Math.max(clusterEnd, x.e);
  });
  flush();
  return result;
}

function isPast(it, today, nowMin) {
  if (it.date < today) return true;
  if (it.date > today || it.allDay) return false;
  return endMinOf(it) <= nowMin;
}

function weekdayRepeatHint(iso) {
  return isValidISO(iso) ? `Jeden ${weekdayLong(iso)}` : 'Jede Woche';
}

// ---------- Datenänderungen ----------

/** Entfernt eine Serie, wenn alle Vorkommen bis „until“ ausgenommen sind. → entferntes Objekt | null */
function pruneSeries(id) {
  const ev = normEvent(store.get('events', id));
  if (!ev || ev.repeat !== 'weekly' || !ev.until) return null;
  const dates = seriesDates(ev, ev.date, ev.until);
  const ex = new Set(ev.exceptions);
  if (dates.length && dates.every((d) => ex.has(d))) return store.remove('events', id);
  return null;
}

function addException(id, occDate) {
  const cur = store.get('events', id);
  if (!cur) return null;
  const exceptions = uniq([...(Array.isArray(cur.exceptions) ? cur.exceptions : []), occDate]).sort();
  return store.update('events', id, { exceptions });
}

/** Rückgängig für „nur diesen Termin löschen“. */
function undoException(original, occDate) {
  const cur = store.get('events', original.id);
  if (cur) {
    const exceptions = (Array.isArray(cur.exceptions) ? cur.exceptions : []).filter((d) => d !== occDate);
    store.update('events', original.id, { exceptions });
  } else {
    store.restore('events', original);
  }
}

function askScope(kind, occDate) {
  const del = kind === 'delete';
  return actionSheet({
    title: del ? 'Wiederkehrenden Termin löschen' : 'Wiederkehrenden Termin ändern',
    actions: [
      { label: 'Nur dieser Termin', sub: fmtDate(occDate, 'full'), value: 'one', icon: ic('calendar') },
      { label: 'Alle Termine', sub: del ? 'Die ganze Serie wird gelöscht' : 'Gilt für die ganze Serie', value: 'all', icon: ic('repeat'), danger: del }
    ]
  });
}

// ---------- Termin-Sheet ----------

/**
 * Öffnet das Termin-Sheet.
 * opts: { occ?: Vorkommen aus eventsBetween (bearbeiten), date?, start?, preset?: {cat, repeat, allDay} }
 */
function openEventSheet(opts = {}) {
  const occ = opts.occ || null;
  const isNew = !occ;
  const series = occ ? normEvent(store.get('events', occ.id)) : null;
  if (occ && !series) {
    toast('Dieser Termin existiert nicht mehr.', { type: 'error' });
    return;
  }
  const occDate = occ ? occ.date : '';
  const preset = opts.preset || {};

  const cat = series ? series.cat : (CAT_IDS.includes(preset.cat) ? preset.cat : lastCat);
  const date = isNew ? (isValidISO(opts.date) ? opts.date : todayISO()) : occDate;
  const startDefault = validTime(opts.start) ? opts.start : '09:00';
  const st = {
    cat,
    allDay: series ? series.allDay : Boolean(preset.allDay),
    repeat: series ? series.repeat : (preset.repeat === 'weekly' ? 'weekly' : 'none'),
    endTouched: !isNew
  };
  const start = series && !series.allDay ? series.start : startDefault;
  const end = series && !series.allDay && validTime(series.end) && timeToMin(series.end) > timeToMin(series.start)
    ? series.end
    : minToTime(Math.min(timeToMin(start) + CAT[cat].dur, 1439));
  let lastStart = start;
  const fid = `cal-f-${++formSeq}`;

  const chips = CATEGORIES.map((c) => `
    <button type="button" class="chip${c.id === st.cat ? ' active' : ''}" data-cat="${c.id}" role="radio" aria-checked="${c.id === st.cat}">${esc(c.label)}</button>`).join('');

  const body = `
    <form class="cal-form" novalidate autocomplete="off">
      <div class="field" data-f="title">
        <label for="${fid}-title">Titel</label>
        <input class="input" id="${fid}-title" name="title" type="text" maxlength="120" enterkeyhint="done"
          placeholder="z. B. Analysis-Vorlesung" value="${esc(series ? series.title : '')}">
      </div>
      <div class="field">
        <label id="${fid}-cat">Kategorie</label>
        <div class="chips cal-cats" role="radiogroup" aria-labelledby="${fid}-cat">${chips}</div>
      </div>
      <div class="field" data-f="date">
        <label for="${fid}-date">Datum</label>
        <input class="input" id="${fid}-date" name="date" type="date" value="${esc(date)}">
      </div>
      <div class="field field-check">
        <div class="hstack gap-2">
          <button type="button" class="check${st.allDay ? ' on' : ''}" id="${fid}-allday" role="checkbox" aria-checked="${st.allDay}" data-f-act="allday"></button>
          <label for="${fid}-allday" class="grow">Ganztägig</label>
        </div>
      </div>
      <div class="grid-2 cal-times${st.allDay ? ' hidden' : ''}">
        <div class="field" data-f="start">
          <label for="${fid}-start">Start</label>
          <input class="input" id="${fid}-start" name="start" type="time" step="300" value="${esc(start)}">
        </div>
        <div class="field" data-f="end">
          <label for="${fid}-end">Ende</label>
          <input class="input" id="${fid}-end" name="end" type="time" step="300" value="${esc(end)}">
        </div>
      </div>
      <div class="field">
        <label id="${fid}-rep">Wiederholung</label>
        <div class="segmented sm" role="radiogroup" aria-labelledby="${fid}-rep">
          <button type="button" role="radio" data-repeat="none" class="${st.repeat === 'none' ? 'active' : ''}" aria-checked="${st.repeat === 'none'}">Nie</button>
          <button type="button" role="radio" data-repeat="weekly" class="${st.repeat === 'weekly' ? 'active' : ''}" aria-checked="${st.repeat === 'weekly'}">Wöchentlich</button>
        </div>
        <div class="hint cal-rep-hint${st.repeat === 'weekly' ? '' : ' hidden'}">${esc(weekdayRepeatHint(date))}</div>
      </div>
      <div class="field cal-until${st.repeat === 'weekly' ? '' : ' hidden'}" data-f="until">
        <label for="${fid}-until">Wiederholen bis (optional)</label>
        <input class="input" id="${fid}-until" name="until" type="date" value="${esc(series ? series.until : '')}">
        <div class="hint">Leer lassen = ohne Ende. Praktisch fürs Semester- oder Schichtende.</div>
      </div>
      <div class="field">
        <label for="${fid}-loc">Ort</label>
        <input class="input" id="${fid}-loc" name="location" type="text" maxlength="120" enterkeyhint="done"
          placeholder="z. B. Hörsaal 3" value="${esc(series ? series.location : '')}">
      </div>
      <div class="field">
        <label for="${fid}-note">Notiz</label>
        <textarea class="textarea" id="${fid}-note" name="note" rows="3" maxlength="2000" placeholder="Optional">${esc(series ? series.note : '')}</textarea>
      </div>
      ${series && series.repeat === 'weekly' ? `<div class="cal-form-info tiny muted">${ic('repeat', 14)}<span>Teil einer wöchentlichen Serie seit ${esc(fmtDate(series.date, 'numeric'))}</span></div>` : ''}
    </form>`;

  const footer = `
    ${isNew ? '' : `<button type="button" class="btn danger" data-f-act="delete">${ic('trash')}Löschen</button>`}
    <button type="button" class="btn primary" data-f-act="save">${isNew ? 'Hinzufügen' : 'Speichern'}</button>`;

  const sheet = openSheet({
    title: isNew ? 'Neuer Termin' : 'Termin bearbeiten',
    body,
    footer,
    className: 'v-calendar cal-sheet',
    autofocus: isNew ? `#${fid}-title` : null
  });
  const form = sheet.body.querySelector('form');
  const $ = (name) => form.querySelector(`[name="${name}"]`);
  const timesEl = form.querySelector('.cal-times');
  const untilEl = form.querySelector('.cal-until');
  const repHint = form.querySelector('.cal-rep-hint');
  let busy = false;

  const setEnd = (min) => { $('end').value = minToTime(Math.min(Math.max(min, 0), 1439)); };

  const clearErrors = () => {
    form.querySelectorAll('.field-error').forEach((e) => e.remove());
    form.querySelectorAll('.invalid').forEach((e) => { e.classList.remove('invalid'); e.removeAttribute('aria-invalid'); });
  };
  const fail = (fieldName, msg) => {
    const field = form.querySelector(`[data-f="${fieldName}"]`);
    if (!field) return;
    const input = field.querySelector('input, textarea');
    if (input) { input.classList.add('invalid'); input.setAttribute('aria-invalid', 'true'); }
    const err = document.createElement('div');
    err.className = 'field-error';
    err.setAttribute('role', 'alert');
    err.textContent = msg;
    field.append(err);
  };

  const onStartChange = () => {
    const v = $('start').value;
    if (!validTime(v)) return;
    if (!st.endTouched) {
      setEnd(timeToMin(v) + CAT[st.cat].dur);
    } else {
      const dur = timeToMin($('end').value) - timeToMin(lastStart);
      if (validTime($('end').value) && validTime(lastStart) && dur > 0) setEnd(timeToMin(v) + dur);
      else if (!validTime($('end').value) || timeToMin($('end').value) <= timeToMin(v)) setEnd(timeToMin(v) + CAT[st.cat].dur);
    }
    lastStart = v;
  };

  form.addEventListener('input', (e) => {
    const name = e.target && e.target.name;
    if (name === 'start') onStartChange();
    else if (name === 'end') st.endTouched = true;
    else if (name === 'date' && repHint) repHint.textContent = weekdayRepeatHint($('date').value);
  });
  form.addEventListener('change', (e) => {
    if (e.target && e.target.name === 'start') onStartChange();
  });

  form.addEventListener('click', (e) => {
    const t = e.target instanceof Element ? e.target : null;
    if (!t) return;
    const chip = t.closest('.chip[data-cat]');
    if (chip) {
      st.cat = chip.dataset.cat;
      form.querySelectorAll('.cal-cats .chip').forEach((c) => {
        const active = c === chip;
        c.classList.toggle('active', active);
        c.setAttribute('aria-checked', String(active));
      });
      if (!st.endTouched && validTime($('start').value)) setEnd(timeToMin($('start').value) + CAT[st.cat].dur);
      haptic();
      return;
    }
    const rep = t.closest('[data-repeat]');
    if (rep) {
      st.repeat = rep.dataset.repeat;
      form.querySelectorAll('[data-repeat]').forEach((b) => {
        const active = b === rep;
        b.classList.toggle('active', active);
        b.setAttribute('aria-checked', String(active));
      });
      untilEl.classList.toggle('hidden', st.repeat !== 'weekly');
      repHint.classList.toggle('hidden', st.repeat !== 'weekly');
      repHint.textContent = weekdayRepeatHint($('date').value);
      haptic();
      return;
    }
    const allDayBtn = t.closest('[data-f-act="allday"]');
    if (allDayBtn) {
      st.allDay = !st.allDay;
      allDayBtn.classList.toggle('on', st.allDay);
      allDayBtn.setAttribute('aria-checked', String(st.allDay));
      timesEl.classList.toggle('hidden', st.allDay);
      if (!st.allDay && !validTime($('start').value)) {
        $('start').value = startDefault;
        lastStart = startDefault;
        setEnd(timeToMin(startDefault) + CAT[st.cat].dur);
      }
      haptic();
    }
  });

  const collectValues = () => {
    clearErrors();
    let ok = true;
    const title = $('title').value.trim();
    const dateV = $('date').value;
    const startV = $('start').value;
    const endV = $('end').value;
    const untilV = $('until').value;
    if (!title) { fail('title', 'Gib dem Termin einen Titel.'); ok = false; }
    if (!isValidISO(dateV)) { fail('date', 'Bitte wähle ein gültiges Datum.'); ok = false; }
    if (!st.allDay) {
      if (!validTime(startV)) { fail('start', 'Startzeit fehlt.'); ok = false; }
      if (!validTime(endV)) { fail('end', 'Endzeit fehlt.'); ok = false; }
      if (ok && timeToMin(endV) <= timeToMin(startV)) { fail('end', 'Das Ende muss nach dem Start liegen.'); ok = false; }
    }
    if (st.repeat === 'weekly' && untilV) {
      if (!isValidISO(untilV)) { fail('until', 'Bitte wähle ein gültiges Datum.'); ok = false; }
      else if (isValidISO(dateV) && untilV < dateV) { fail('until', 'Das Enddatum liegt vor dem ersten Termin.'); ok = false; }
    }
    if (!ok) {
      haptic(30);
      const first = form.querySelector('.invalid');
      if (first) { try { first.focus({ preventScroll: false }); } catch (err) { /* ignorieren */ } }
      return null;
    }
    return {
      title,
      cat: st.cat,
      date: dateV,
      allDay: st.allDay,
      start: st.allDay ? '' : startV,
      end: st.allDay ? '' : endV,
      repeat: st.repeat,
      until: st.repeat === 'weekly' ? untilV : '',
      location: $('location').value.trim(),
      note: $('note').value.replace(/\s+$/, '')
    };
  };

  const save = async () => {
    if (busy) return;
    const v = collectValues();
    if (!v) return;
    busy = true;
    try {
      lastCat = v.cat;
      if (isNew) {
        store.add('events', { ...v, exceptions: [] });
        toast(v.repeat === 'weekly' ? 'Wöchentlicher Termin angelegt' : 'Termin angelegt', { type: 'success' });
        sheet.close();
        return;
      }
      const cur = normEvent(store.get('events', series.id));
      if (!cur) {
        toast('Dieser Termin existiert nicht mehr.', { type: 'error' });
        sheet.close();
        return;
      }
      if (cur.repeat === 'weekly') {
        const scope = await askScope('edit', occDate);
        if (!scope) return;
        if (scope === 'one') {
          addException(cur.id, occDate);
          store.add('events', { ...v, repeat: 'none', until: '', exceptions: [] });
          pruneSeries(cur.id);
        } else if (v.repeat === 'weekly') {
          const shift = daysBetween(occDate, v.date);
          store.update('events', cur.id, {
            ...v,
            date: addDays(cur.date, shift),
            exceptions: cur.exceptions.map((d) => addDays(d, shift))
          });
          pruneSeries(cur.id);
        } else {
          store.update('events', cur.id, { ...v, exceptions: [] });
        }
      } else {
        store.update('events', cur.id, { ...v, exceptions: v.repeat === 'weekly' ? cur.exceptions : [] });
      }
      toast('Termin gespeichert', { type: 'success' });
      sheet.close();
    } finally {
      busy = false;
    }
  };

  const remove = async () => {
    if (busy) return;
    const cur = store.get('events', series.id);
    if (!cur) { sheet.close(); return; }
    busy = true;
    try {
      if (cur.repeat === 'weekly') {
        const scope = await askScope('delete', occDate);
        if (!scope) return;
        if (scope === 'one') {
          addException(cur.id, occDate);
          pruneSeries(cur.id);
          sheet.close();
          toast('Termin entfernt', { actionText: 'Rückgängig', onAction: () => undoException(cur, occDate) });
          return;
        }
        const removed = store.remove('events', cur.id);
        sheet.close();
        if (removed) toast('Serie gelöscht', { actionText: 'Rückgängig', onAction: () => store.restore('events', removed) });
        return;
      }
      const removed = store.remove('events', cur.id);
      sheet.close();
      if (removed) toast('Termin gelöscht', { actionText: 'Rückgängig', onAction: () => store.restore('events', removed) });
    } finally {
      busy = false;
    }
  };

  form.addEventListener('submit', (e) => { e.preventDefault(); save(); });
  form.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.isComposing) return;
    if (e.target instanceof HTMLTextAreaElement) {
      if (e.metaKey || e.ctrlKey) { e.preventDefault(); save(); }
      return;
    }
    if (e.target instanceof HTMLInputElement) { e.preventDefault(); save(); }
  });
  sheet.footer.addEventListener('click', (e) => {
    const btn = e.target instanceof Element ? e.target.closest('[data-f-act]') : null;
    if (!btn) return;
    if (btn.dataset.fAct === 'save') save();
    else if (btn.dataset.fAct === 'delete') { haptic(); remove(); }
  });
}

// ---------- Rendering: Kopf ----------

function headerHtml(state, today, info) {
  const seg = MODES.map((m) => `
    <button type="button" data-mode="${m}" class="${state.mode === m ? 'active' : ''}" aria-pressed="${state.mode === m}">${MODE_LABELS[m]}</button>`).join('');
  return `
    <h1 class="vh-title">Kalender</h1>
    <div class="vh-actions">
      <button type="button" class="btn sm" data-act="today">Heute</button>
    </div>
    <div class="cal-controls">
      <div class="segmented sm" role="group" aria-label="Ansicht">${seg}</div>
      <div class="date-nav">
        <button type="button" class="icon-btn" data-act="prev" aria-label="${esc(info.prevLabel)}">${ic('chevron-left', 22)}</button>
        <div class="cal-dn">
          <span class="dn-title">${esc(info.title)}</span>
          <span class="dn-sub">${esc(info.sub)}</span>
          <input type="date" class="cal-dn-input" value="${esc(state.cursor)}" aria-label="Datum wählen" tabindex="0">
        </div>
        <button type="button" class="icon-btn" data-act="next" aria-label="${esc(info.nextLabel)}">${ic('chevron-right', 22)}</button>
      </div>
    </div>`;
}

function countLabel(n) {
  if (!n) return 'Keine Termine';
  return n === 1 ? '1 Termin' : `${n} Termine`;
}

function navInfo(state, today, range, counts) {
  const ws = state.weekStart;
  if (state.mode === 'day') {
    const d = state.cursor;
    const rel = daysBetween(today, d);
    const relLabel = rel === 0 ? 'Heute' : rel === 1 ? 'Morgen' : rel === -1 ? 'Gestern' : `KW ${isoWeek(d)}`;
    return {
      title: `${weekdayLong(d)}, ${fmtDate(d, 'medium')}`,
      sub: `${relLabel} · ${countLabel(counts)}`,
      prevLabel: 'Vorheriger Tag',
      nextLabel: 'Nächster Tag',
      showsToday: d === today
    };
  }
  if (state.mode === 'week') {
    const diff = Math.round(daysBetween(startOfWeek(today, ws), range.from) / 7);
    const rel = diff === 0 ? 'Diese Woche' : diff === 1 ? 'Nächste Woche' : diff === -1 ? 'Letzte Woche' : String(range.to.slice(0, 4));
    return {
      title: `KW ${isoWeek(addDays(range.from, ws === 0 ? 1 : 0))} · ${rangeLabel(range.from, range.to)}`,
      sub: `${rel} · ${countLabel(counts)}`,
      prevLabel: 'Vorherige Woche',
      nextLabel: 'Nächste Woche',
      showsToday: today >= range.from && today <= range.to
    };
  }
  const monthStart = startOfMonth(state.cursor);
  return {
    title: fmtDate(monthStart, 'month'),
    sub: countLabel(counts),
    prevLabel: 'Vorheriger Monat',
    nextLabel: 'Nächster Monat',
    showsToday: startOfMonth(today) === monthStart
  };
}

// ---------- Rendering: Zeitraster (Tag & Woche) ----------

function hourRange(days, byDay, includeNow, nowMin) {
  let lo = DAY_START_H;
  let hi = DAY_END_H;
  days.forEach((d) => {
    (byDay.get(d) || []).forEach((it) => {
      if (it.allDay) return;
      lo = Math.min(lo, Math.floor(timeToMin(it.start) / 60));
      hi = Math.max(hi, Math.ceil(Math.max(endMinOf(it), timeToMin(it.start) + MIN_BLOCK_MIN) / 60));
    });
  });
  if (includeNow) {
    lo = Math.min(lo, Math.floor(nowMin / 60));
    hi = Math.max(hi, Math.ceil((nowMin + 1) / 60));
  }
  return { lo: Math.max(0, lo), hi: Math.min(24, Math.max(hi, lo + 1)) };
}

function blockHtml(x, mode, hh, range, today, nowMin) {
  const it = x.it;
  const top = ((x.s - range.lo * 60) / 60) * hh;
  const height = Math.max(((x.e - x.s) / 60) * hh - 2, 18);
  const left = (x.col / x.cols) * 100;
  const width = 100 / x.cols;
  const past = isPast(it, today, nowMin);
  const short = height < 34;
  const isWorkout = it.kind === 'workout';
  const timeText = isWorkout && !it.end ? it.start : timeRange(it);
  const label = `${it.title}, ${timeText}${it.location ? `, ${it.location}` : ''}${isWorkout ? ', Training' : ''}`;
  const attrs = isWorkout
    ? `data-act="workout" data-id="${esc(it.id)}"`
    : `data-act="edit" data-id="${esc(it.id)}" data-date="${esc(it.date)}"`;
  const style = `top:${top.toFixed(1)}px;height:${height.toFixed(1)}px;left:calc(${left.toFixed(3)}% + 1px);width:calc(${width.toFixed(3)}% - 2px)`;
  const cls = ['cal-ev', isWorkout ? 'workout' : '', past ? 'past' : '', short ? 'short' : '', x.cols > 1 ? 'split' : ''].filter(Boolean).join(' ');

  let inner;
  if (mode === 'day') {
    const firstNote = it.note ? it.note.split('\n').find((l) => l.trim()) || '' : '';
    inner = `
      <span class="cal-ev-t">${isWorkout ? ic('dumbbell', 13, 'cal-ev-ic') : ''}${esc(it.title)}</span>
      <span class="cal-ev-time">${esc(timeText)}${it._occ ? ` ${ic('repeat', 11, 'cal-ev-rep')}` : ''}</span>
      ${it.location ? `<span class="cal-ev-meta">${ic('map-pin', 12)}<span>${esc(it.location)}</span></span>` : ''}
      ${isWorkout && it.exCount ? `<span class="cal-ev-meta">${esc(`${it.exCount} ${it.exCount === 1 ? 'Übung' : 'Übungen'}`)}</span>` : ''}
      ${firstNote ? `<span class="cal-ev-note">${esc(firstNote.slice(0, 140))}</span>` : ''}`;
  } else {
    inner = `
      <span class="cal-ev-t">${isWorkout ? ic('dumbbell', 11, 'cal-ev-ic') : ''}${esc(it.title)}</span>
      ${short ? '' : `<span class="cal-ev-time">${esc(it.start)}</span>`}`;
  }
  return `<button type="button" class="${cls}" data-cat="${esc(it.cat)}" ${attrs} style="${style}" aria-label="${esc(label)}">${inner}</button>`;
}

function alldayChip(it, compact) {
  const isWorkout = it.kind === 'workout';
  const attrs = isWorkout
    ? `data-act="workout" data-id="${esc(it.id)}"`
    : `data-act="edit" data-id="${esc(it.id)}" data-date="${esc(it.date)}"`;
  return `<button type="button" class="cal-ad${isWorkout ? ' workout' : ''}${compact ? ' compact' : ''}" data-cat="${esc(it.cat)}" ${attrs} aria-label="${esc(`${it.title}, ganztägig`)}">${isWorkout ? ic('dumbbell', 11, 'cal-ev-ic') : ''}<span>${esc(it.title)}</span></button>`;
}

function gridHtml(state, days, byDay, today) {
  const mode = state.mode;
  const hh = HOUR_H[mode];
  const nowMin = nowMinutes();
  const showsToday = days.includes(today);
  const range = hourRange(days, byDay, showsToday, nowMin);
  const hours = range.hi - range.lo;
  const bodyH = hours * hh;

  const heads = days.map((d) => {
    const isT = d === today;
    const isSel = mode === 'week' && d === state.cursor && !isT;
    return `
      <button type="button" class="cal-dh${isT ? ' today' : ''}${isSel ? ' sel' : ''}" data-act="open-day" data-day="${d}" aria-label="${esc(fmtDate(d, 'long'))} – Tagesansicht öffnen">
        <span class="cal-dh-wd">${mode === 'day' ? esc(weekdayLong(d)) : esc(weekdayShort(d))}</span>
        <span class="cal-dh-n">${Number(d.slice(8, 10))}</span>
      </button>`;
  }).join('');

  const hasAllday = days.some((d) => (byDay.get(d) || []).some((it) => it.allDay));
  const allday = hasAllday ? `
    <div class="cal-allday">
      <div class="cal-gutter cal-ad-label">ganzt.</div>
      ${days.map((d) => {
        const list = (byDay.get(d) || []).filter((it) => it.allDay);
        const max = mode === 'week' ? MAX_ALLDAY_WEEK : list.length;
        const shown = list.length > max ? list.slice(0, max - 1) : list;
        const more = list.length - shown.length;
        return `<div class="cal-ad-col">${shown.map((it) => alldayChip(it, mode === 'week')).join('')}${more > 0 ? `<button type="button" class="cal-ad more" data-act="open-day" data-day="${d}" aria-label="${more} weitere – Tag öffnen">+${more}</button>` : ''}</div>`;
      }).join('')}
    </div>` : '';

  const labels = [];
  for (let h = range.lo; h <= range.hi; h++) {
    labels.push(`<span class="cal-hl${h === range.lo ? ' first' : ''}" style="top:${(h - range.lo) * hh}px">${pad(h)}:00</span>`);
  }

  const cols = days.map((d) => {
    const timed = (byDay.get(d) || []).filter((it) => !it.allDay);
    const blocks = layoutDay(timed).map((x) => blockHtml(x, mode, hh, range, today, nowMin)).join('');
    const nowLine = d === today && nowMin >= range.lo * 60 && nowMin <= range.hi * 60
      ? `<div class="cal-now" style="top:${(((nowMin - range.lo * 60) / 60) * hh).toFixed(1)}px" aria-hidden="true"></div>`
      : '';
    return `<div class="cal-col${d === today ? ' today' : ''}${d < today ? ' past' : ''}" data-day="${d}" aria-label="${esc(fmtDate(d, 'long'))}">${blocks}${nowLine}</div>`;
  }).join('');

  return {
    range,
    hh,
    html: `
      <div class="cal-grid ${mode === 'day' ? 'is-day' : 'is-week'}" style="--hh:${hh}px;--cols:${days.length}">
        <div class="cal-scroll">
          <div class="cal-top">
            <div class="cal-head"><div class="cal-gutter"></div>${heads}</div>
            ${allday}
          </div>
          <div class="cal-body">
            <div class="cal-gutter cal-hours" style="height:${bodyH}px" aria-hidden="true">${labels.join('')}</div>
            <div class="cal-cols" style="height:${bodyH}px">${cols}</div>
          </div>
        </div>
      </div>`
  };
}

// ---------- Rendering: Wochenübersicht ----------

function weekSummaryHtml(events, workouts) {
  if (!events.length && !workouts.length) {
    return `
      <section class="section">
        <div class="card pad cal-empty">
          <div class="empty">
            <div class="empty-icon">${ic('calendar', 28)}</div>
            <div class="empty-title">Noch nichts geplant</div>
            <div class="empty-text">Trag deine Vorlesungen als wöchentliche Termine ein – dann siehst du hier, wie sich deine Woche verteilt.</div>
            <div class="hstack gap-2 mt-3 cal-empty-actions">
              <button type="button" class="btn primary" data-act="new-uni">${ic('book')}Vorlesung eintragen</button>
              <button type="button" class="btn ghost" data-act="new">${ic('plus')}Termin</button>
            </div>
          </div>
        </div>
      </section>`;
  }

  const mins = Object.fromEntries(CAT_IDS.map((c) => [c, 0]));
  events.forEach((e) => {
    if (e.allDay) return;
    mins[e.cat] += Math.max(0, endMinOf(e) - timeToMin(e.start));
  });
  const rows = CATEGORIES.filter((c) => mins[c.id] > 0).sort((a, b) => mins[b.id] - mins[a.id]);
  const trainMin = workouts.reduce((s, w) => s + (w.durMin || 0), 0);
  const total = rows.reduce((s, c) => s + mins[c.id], 0);
  const maxMin = Math.max(1, ...rows.map((c) => mins[c.id]), trainMin);
  const allDayCount = events.filter((e) => e.allDay).length;

  const line = rows.map((c) => `${c.label} ${fmtHours(mins[c.id])}`).join(' · ');
  const rowHtml = rows.map((c) => `
    <div class="cal-sum-row" data-cat="${c.id}">
      <span class="cal-sum-label"><span class="cat-dot" data-cat="${c.id}"></span>${esc(c.label)}</span>
      <span class="cal-sum-bar"><span style="width:${((mins[c.id] / maxMin) * 100).toFixed(1)}%"></span></span>
      <span class="cal-sum-val num">${fmtHours(mins[c.id])}</span>
    </div>`).join('');
  const trainHtml = workouts.length ? `
    <div class="cal-sum-row workout" data-cat="sport">
      <span class="cal-sum-label">${ic('dumbbell', 14)}Training</span>
      <span class="cal-sum-bar"><span style="width:${((trainMin / maxMin) * 100).toFixed(1)}%"></span></span>
      <span class="cal-sum-val num">${trainMin ? fmtHours(trainMin) : `${workouts.length}×`}</span>
    </div>` : '';

  const notes = [];
  if (workouts.length) notes.push(`${workouts.length} ${workouts.length === 1 ? 'Workout' : 'Workouts'} geloggt`);
  if (allDayCount) notes.push(`${allDayCount} ganztägig`);

  return `
    <section class="section">
      <div class="section-head">
        <h2 class="section-title">Wochenübersicht</h2>
        <span class="muted small num">${total ? `${fmtHours(total)} verplant` : ''}</span>
      </div>
      <div class="card pad cal-sum">
        ${line ? `<p class="cal-sum-line">${esc(line)}</p>` : '<p class="cal-sum-line muted">Keine Termine mit Uhrzeit diese Woche.</p>'}
        ${rowHtml || trainHtml ? `<div class="cal-sum-rows">${rowHtml}${trainHtml}</div>` : ''}
        ${notes.length ? `<p class="tiny dim cal-sum-foot">${esc(notes.join(' · '))}</p>` : ''}
      </div>
    </section>`;
}

// ---------- Rendering: Monat ----------

function agendaItemHtml(it, today, nowMin) {
  const isWorkout = it.kind === 'workout';
  const past = isPast(it, today, nowMin);
  const sub = [isWorkout ? (it.start ? `${it.start}–${it.end}` : 'Training') : timeRange(it)];
  if (!isWorkout && it.location) sub.push(it.location);
  if (isWorkout && it.exCount) sub.push(`${it.exCount} ${it.exCount === 1 ? 'Übung' : 'Übungen'}`);
  const attrs = isWorkout
    ? `data-act="workout" data-id="${esc(it.id)}"`
    : `data-act="edit" data-id="${esc(it.id)}" data-date="${esc(it.date)}"`;
  return `
    <button type="button" class="list-item tappable cal-ag${past ? ' past' : ''}" ${attrs}>
      <span class="li-icon" data-cat="${esc(it.cat)}">${ic(isWorkout ? 'dumbbell' : CAT[it.cat].icon)}</span>
      <span class="li-main">
        <span class="li-title">${esc(it.title)}</span>
        <span class="li-sub">${esc(sub.join(' · '))}</span>
      </span>
      <span class="li-end">${it._occ ? ic('repeat', 16) : ''}${isWorkout ? '<span class="tag" data-cat="sport">Training</span>' : ''}${ic('chevron-right', 16)}</span>
    </button>`;
}

function monthHtml(state, byDay, today) {
  const ws = state.weekStart;
  const first = startOfMonth(state.cursor);
  const last = endOfMonth(state.cursor);
  const gridFrom = startOfWeek(first, ws);
  const gridTo = endOfWeek(last, ws);
  const days = rangeDays(gridFrom, gridTo);
  const month = first.slice(0, 7);
  const nowMin = nowMinutes();

  const wdHead = days.slice(0, 7).map((d) => `<span>${esc(weekdayShort(d))}</span>`).join('');
  const cells = days.map((d) => {
    const items = byDay.get(d) || [];
    const cats = uniq(items.map((it) => it.cat)).slice(0, MAX_DOTS);
    const out = d.slice(0, 7) !== month;
    const cls = ['cal-md', out ? 'out' : '', d === today ? 'today' : '', d === state.cursor ? 'sel' : '', d < today ? 'past' : ''].filter(Boolean).join(' ');
    const label = `${fmtDate(d, 'long')}, ${countLabel(items.length)}`;
    return `
      <button type="button" class="${cls}" data-act="pick" data-day="${d}" aria-label="${esc(label)}" aria-pressed="${d === state.cursor}">
        <span class="cal-mdn">${Number(d.slice(8, 10))}</span>
        <span class="cal-mdots">${cats.map((c) => `<i data-cat="${c}"></i>`).join('')}</span>
      </button>`;
  }).join('');

  const sel = state.cursor;
  const list = byDay.get(sel) || [];
  const agenda = list.length
    ? `<div class="list">${list.map((it) => agendaItemHtml(it, today, nowMin)).join('')}</div>`
    : `<div class="card pad cal-ag-empty">
        <span class="muted">Keine Termine an diesem Tag.</span>
        <button type="button" class="btn sm" data-act="new" data-day="${sel}">${ic('plus', 16)}Termin</button>
      </div>`;

  return `
    <div class="card cal-month">
      <div class="cal-mh" aria-hidden="true">${wdHead}</div>
      <div class="cal-mgrid">${cells}</div>
    </div>
    <section class="section cal-agenda">
      <div class="section-head">
        <h2 class="section-title">${esc(fmtDate(sel, 'relative'))}</h2>
        <button type="button" data-act="open-day" data-day="${sel}">Tagesansicht${ic('chevron-right', 16)}</button>
      </div>
      ${agenda}
      <p class="tiny dim cal-hint">Doppeltippen auf einen Tag öffnet die Tagesansicht.</p>
    </section>`;
}

// ---------- View ----------

function readMode(v) {
  return MODES.includes(v) ? v : 'week';
}

function weekStartSetting() {
  const ws = Number(store.settings().weekStart);
  return ws === 0 ? 0 : 1;
}

export default {
  id: 'calendar',
  title: 'Kalender',
  mount(root, params) {
    const p = params && typeof params.get === 'function' ? params : new URLSearchParams();
    const today0 = todayISO();
    const state = {
      mode: readMode(p.get('view')),
      cursor: isValidISO(p.get('date')) ? p.get('date') : today0,
      weekStart: weekStartSetting(),
      autoScroll: true,
      anim: ''
    };
    let alive = true;
    let lastToday = today0;
    let lastTap = { day: '', t: 0 };
    let gridMeta = null;

    root.innerHTML = `
      <header class="view-header cal-header"></header>
      <div class="view-body cal-main"></div>
      <button type="button" class="fab" data-act="new" aria-label="Neuer Termin">${ic('plus', 26)}</button>`;
    const headerEl = root.querySelector('.cal-header');
    const mainEl = root.querySelector('.cal-main');

    const range = () => {
      if (state.mode === 'day') return { from: state.cursor, to: state.cursor };
      if (state.mode === 'week') {
        const from = startOfWeek(state.cursor, state.weekStart);
        return { from, to: addDays(from, 6) };
      }
      return {
        from: startOfWeek(startOfMonth(state.cursor), state.weekStart),
        to: endOfWeek(endOfMonth(state.cursor), state.weekStart)
      };
    };

    const syncHash = () => {
      const hash = buildHash('calendar', {
        date: state.cursor !== todayISO() ? state.cursor : '',
        view: state.mode !== 'week' ? state.mode : ''
      });
      if (location.hash !== hash) {
        try { history.replaceState(history.state, '', hash); } catch (e) { /* ignorieren */ }
      }
    };

    const render = () => {
      if (!alive) return;
      const today = todayISO();
      lastToday = today;
      state.weekStart = weekStartSetting();

      // Scroll-Position (als Stunde) merken, damit Re-Render nicht springt.
      const oldScroll = mainEl.querySelector('.cal-scroll');
      const keepHour = oldScroll && gridMeta && !state.autoScroll
        ? gridMeta.range.lo + oldScroll.scrollTop / gridMeta.hh
        : null;

      const r = range();
      const data = collect(r.from, r.to);
      let counts;
      if (state.mode === 'month') {
        const m = state.cursor.slice(0, 7);
        counts = data.events.filter((e) => e.date.slice(0, 7) === m).length;
      } else {
        counts = data.events.length;
      }
      const info = navInfo(state, today, r, counts);
      headerEl.innerHTML = headerHtml(state, today, info);

      let html = '';
      gridMeta = null;
      if (state.mode === 'month') {
        html = monthHtml(state, data.byDay, today);
      } else {
        const days = rangeDays(r.from, r.to);
        const grid = gridHtml(state, days, data.byDay, today);
        gridMeta = grid;
        html = grid.html;
        if (state.mode === 'week') {
          html += weekSummaryHtml(data.events, data.workouts);
        } else if (!(data.byDay.get(state.cursor) || []).length) {
          html += `<p class="cal-day-empty small muted">${ic('sparkles', 16)}<span>Nichts geplant. Tippe ins Raster, um einen Termin anzulegen.</span></p>`;
        }
      }
      mainEl.innerHTML = `<div class="cal-content${state.anim ? ` ${state.anim}` : ''}">${html}</div>`;
      state.anim = '';

      const scroller = mainEl.querySelector('.cal-scroll');
      if (scroller && gridMeta) {
        let targetHour;
        if (state.autoScroll) {
          const r2 = gridMeta.range;
          const days = rangeDays(r.from, r.to);
          if (days.includes(today)) {
            targetHour = nowMinutes() / 60 - 1;
          } else {
            const timed = data.events.concat(data.workouts).filter((it) => !it.allDay);
            const earliest = timed.length ? Math.min(...timed.map((it) => timeToMin(it.start))) / 60 : 8;
            targetHour = Math.min(8, earliest - 0.5);
          }
          targetHour = Math.max(r2.lo, targetHour);
        } else {
          targetHour = keepHour;
        }
        if (targetHour !== null && targetHour !== undefined) {
          scroller.scrollTop = Math.max(0, (targetHour - gridMeta.range.lo) * gridMeta.hh);
        }
      }
      state.autoScroll = false;
      syncHash();
    };
    const scheduleRender = debounce(render, 40);

    const step = (dir) => {
      if (state.mode === 'day') state.cursor = addDays(state.cursor, dir);
      else if (state.mode === 'week') state.cursor = addDays(state.cursor, dir * 7);
      else {
        const target = startOfMonth(addMonths(startOfMonth(state.cursor), dir));
        const today = todayISO();
        state.cursor = startOfMonth(today) === target ? today : target;
      }
      state.anim = dir > 0 ? 'anim-next' : 'anim-prev';
      haptic(6);
      render();
    };

    const setMode = (mode) => {
      if (!MODES.includes(mode) || mode === state.mode) return;
      state.mode = mode;
      state.autoScroll = true;
      render();
    };

    const defaultNewDate = () => state.cursor;
    const nextFullHour = () => {
      const h = new Date().getHours() + 1;
      return `${pad(Math.min(Math.max(h, 0), 23))}:00`;
    };

    const openEdit = (id, date) => {
      const occ = eventsBetween(date, date).find((e) => e.id === id);
      if (occ) openEventSheet({ occ });
      else {
        const ev = normEvent(store.get('events', id));
        if (ev) openEventSheet({ occ: { ...ev, date: ev.date } });
        else toast('Dieser Termin existiert nicht mehr.', { type: 'error' });
      }
    };

    const offs = [];

    offs.push(on(root, 'click', '[data-mode]', (e, el) => {
      haptic(6);
      setMode(el.dataset.mode);
    }));

    offs.push(on(root, 'click', '[data-act]', (e, el) => {
      const act = el.dataset.act;
      switch (act) {
        case 'prev': step(-1); break;
        case 'next': step(1); break;
        case 'today': {
          const before = state.cursor;
          state.cursor = todayISO();
          state.autoScroll = true;
          state.anim = before < state.cursor ? 'anim-next' : before > state.cursor ? 'anim-prev' : '';
          haptic(6);
          render();
          break;
        }
        case 'open-day':
          if (isValidISO(el.dataset.day)) {
            state.cursor = el.dataset.day;
            state.mode = 'day';
            state.autoScroll = true;
            haptic(6);
            render();
          }
          break;
        case 'pick': {
          const day = el.dataset.day;
          if (!isValidISO(day)) break;
          const now = Date.now();
          if (lastTap.day === day && now - lastTap.t < DOUBLE_TAP_MS) {
            lastTap = { day: '', t: 0 };
            state.cursor = day;
            state.mode = 'day';
            state.autoScroll = true;
            haptic(6);
            render();
            break;
          }
          lastTap = { day, t: now };
          if (day !== state.cursor) {
            const monthChanged = day.slice(0, 7) !== state.cursor.slice(0, 7);
            if (monthChanged) state.anim = day > state.cursor ? 'anim-next' : 'anim-prev';
            state.cursor = day;
            haptic(6);
            render();
          }
          break;
        }
        case 'new':
          openEventSheet({ date: isValidISO(el.dataset.day) ? el.dataset.day : defaultNewDate(), start: nextFullHour() });
          break;
        case 'new-uni':
          openEventSheet({ date: defaultNewDate(), start: '10:00', preset: { cat: 'uni', repeat: 'weekly' } });
          break;
        case 'edit':
          openEdit(el.dataset.id, el.dataset.date);
          break;
        case 'workout':
          navigate('training', { workout: el.dataset.id });
          break;
        default:
          break;
      }
    }));

    // Tap auf leeren Slot → neuer Termin zur vollen Stunde.
    offs.push(on(root, 'click', '.cal-col', (e, col) => {
      if (e.target instanceof Element && e.target.closest('.cal-ev, [data-act]')) return;
      if (!gridMeta || !isValidISO(col.dataset.day)) return;
      const rect = col.getBoundingClientRect();
      const y = e.clientY - rect.top;
      const hour = Math.min(Math.max(gridMeta.range.lo + Math.floor(y / gridMeta.hh), 0), 23);
      haptic(6);
      openEventSheet({ date: col.dataset.day, start: `${pad(hour)}:00` });
    }));

    // Datum direkt wählen (natives Datumsfeld über dem Titel).
    offs.push(on(root, 'change', '.cal-dn-input', (e, input) => {
      if (!isValidISO(input.value)) return;
      state.anim = input.value > state.cursor ? 'anim-next' : input.value < state.cursor ? 'anim-prev' : '';
      state.cursor = input.value;
      state.autoScroll = true;
      render();
    }));
    offs.push(on(root, 'click', '.cal-dn-input', (e, input) => {
      const finePointer = typeof matchMedia === 'function' && matchMedia('(pointer: fine)').matches;
      if (finePointer && typeof input.showPicker === 'function') {
        try { input.showPicker(); } catch (err) { /* iOS öffnet den Picker selbst */ }
      }
    }));

    // Wischen links/rechts → vor/zurück.
    let touch = null;
    const onTouchStart = (e) => {
      if (e.touches.length !== 1) { touch = null; return; }
      const t = e.touches[0];
      touch = { x: t.clientX, y: t.clientY, t: Date.now() };
    };
    const onTouchEnd = (e) => {
      if (!touch) return;
      const t = e.changedTouches[0];
      const dx = t.clientX - touch.x;
      const dy = t.clientY - touch.y;
      const dt = Date.now() - touch.t;
      touch = null;
      if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.6 && dt < 700) step(dx < 0 ? 1 : -1);
    };
    const onTouchCancel = () => { touch = null; };
    mainEl.addEventListener('touchstart', onTouchStart, { passive: true });
    mainEl.addEventListener('touchend', onTouchEnd, { passive: true });
    mainEl.addEventListener('touchcancel', onTouchCancel, { passive: true });

    offs.push(store.subscribe('events', scheduleRender));
    offs.push(store.subscribe('workouts', scheduleRender));
    offs.push(store.subscribe('settings', scheduleRender));

    // Jetzt-Linie & Tageswechsel aktuell halten (ohne laufendes Scrollen zu stören).
    const tick = setInterval(() => {
      if (!alive || document.hidden) return;
      if (todayISO() !== lastToday) { state.autoScroll = true; render(); return; }
      const line = mainEl.querySelector('.cal-now');
      if (!line || !gridMeta) return;
      const nowMin = nowMinutes();
      if (nowMin > gridMeta.range.hi * 60) { render(); return; }
      line.style.top = `${(((nowMin - gridMeta.range.lo * 60) / 60) * gridMeta.hh).toFixed(1)}px`;
    }, 60000);
    const onVisible = () => {
      if (!alive || document.hidden) return;
      if (todayISO() !== lastToday) state.autoScroll = true;
      render();
    };
    document.addEventListener('visibilitychange', onVisible);

    render();

    // Deep-Links: #calendar?new=1 (neuer Termin), #calendar?event=<id>&date=… (bearbeiten)
    const evParam = p.get('event');
    if (evParam) {
      openEdit(evParam, isValidISO(p.get('date')) ? p.get('date') : (normEvent(store.get('events', evParam)) || {}).date || state.cursor);
    } else if (p.get('new')) {
      openEventSheet({ date: state.cursor, start: nextFullHour() });
    }

    return () => {
      alive = false;
      scheduleRender.cancel();
      clearInterval(tick);
      document.removeEventListener('visibilitychange', onVisible);
      mainEl.removeEventListener('touchstart', onTouchStart);
      mainEl.removeEventListener('touchend', onTouchEnd);
      mainEl.removeEventListener('touchcancel', onTouchCancel);
      offs.forEach((off) => off());
    };
  }
};

/** Für andere Module: lesbares Label einer Kategorie. */
export function categoryLabel(cat) {
  return (CAT[cat] || CAT.other).label;
}

/** 'Jeden Mittwoch' für wöchentliche Termine, sonst ''. */
export function repeatLabel(ev) {
  if (!ev || ev.repeat !== 'weekly' || !isValidISO(ev.seriesStart || ev.date)) return '';
  return weekdayRepeatHint(ev.seriesStart || ev.date);
}
