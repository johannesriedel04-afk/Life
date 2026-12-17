// Home-Dashboard: wie läuft mein Tag – Ernährung, Training, Termine, To-dos, Wochenrückblick.
import { store } from '../core/store.js';
import { esc, on, fmt, debounce, haptic, toast, buildHash } from '../core/ui.js';
import { icon } from '../core/icons.js';
import { ring, progress } from '../core/charts.js';
import {
  todayISO, addDays, startOfWeek, rangeDays, fmtDate, daysBetween, weekdayShort,
  weekdayIndexMon, nowTime, timeToMin, fmtDuration, isoFromTs
} from '../core/date.js';

const NBSP = ' ';
const DEFAULT_TRAINING_GOAL = 3;
const CATS = ['uni', 'work', 'free', 'sport', 'appt', 'other'];
const TODO_LIMIT = 4;
const EVENT_LIMIT = 4;
const CHECK_DELAY = 320;
const CAL_IMPORT_TIMEOUT = 300; // danach erst mit Fallback rendern, Kalender-Modul ersetzt ihn sobald geladen

// ---------- kleine Helfer ----------

function n(v) {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
}

function href(route, params) {
  return esc(buildHash(route, params));
}

function ic(name, size = 20, cls = '') {
  return icon(name, { size, cls });
}

function greeting(date = new Date()) {
  const hr = date.getHours();
  if (hr >= 5 && hr < 11) return 'Guten Morgen';
  if (hr >= 11 && hr < 18) return 'Guten Tag';
  return 'Guten Abend';
}

function firstLine(text) {
  const line = String(text ?? '').split('\n').find((l) => l.trim()) || '';
  return line.trim();
}

function relativeDay(iso, today) {
  const diff = daysBetween(iso, today);
  if (diff === 0) return 'Heute';
  if (diff === 1) return 'Gestern';
  if (diff > 1 && diff < 14) return `vor ${diff} Tagen`;
  return fmtDate(iso, 'medium');
}

function signed(v, digits = 1) {
  if (Math.abs(v) < 0.05) return `±0${NBSP}kg`;
  return `${v > 0 ? '+' : '−'}${fmt.num(Math.abs(v), digits)}${NBSP}kg`;
}

function isFinished(w) {
  return Boolean(w && w.endedAt);
}

function sumNutrition(entries) {
  return entries.reduce((acc, e) => {
    acc.kcal += n(e.kcal);
    acc.protein += n(e.protein);
    acc.carbs += n(e.carbs);
    acc.fat += n(e.fat);
    return acc;
  }, { kcal: 0, protein: 0, carbs: 0, fat: 0 });
}

// ---------- Kalender ----------

let calModulePromise = null;

/** Lädt eventsBetween aus der Kalender-View (falls vorhanden). Nie rejected. */
function loadCalendarModule() {
  if (!calModulePromise) {
    calModulePromise = import('./calendar.js')
      .then((m) => (m && typeof m.eventsBetween === 'function' ? m.eventsBetween : null))
      .catch(() => null);
  }
  return calModulePromise;
}

/** Fallback: einfache Termine + wöchentliche Wiederholungen direkt aus dem Store. */
function fallbackEventsOn(iso) {
  const wd = weekdayIndexMon(iso);
  return store.where('events', (e) => {
    if (!e || typeof e.date !== 'string') return false;
    if (e.date === iso) return true;
    if (e.repeat !== 'weekly' || e.date > iso) return false;
    if (e.until && e.until < iso) return false;
    if (Array.isArray(e.exceptions) && e.exceptions.includes(iso)) return false;
    return weekdayIndexMon(e.date) === wd;
  }).map((e) => ({ ...e, date: iso }));
}

function eventsOn(iso, eventsBetween) {
  let list = null;
  if (eventsBetween) {
    try {
      const res = eventsBetween(iso, iso);
      if (Array.isArray(res)) list = res.filter((e) => e && (e.date === iso || !e.date));
    } catch (e) {
      list = null;
    }
  }
  if (!list) list = fallbackEventsOn(iso);
  return list
    .map((e) => ({
      ...e,
      title: String(e.title ?? '').trim() || 'Ohne Titel',
      cat: CATS.includes(e.cat) ? e.cat : 'other',
      allDay: Boolean(e.allDay) || !e.start,
      start: e.start || '',
      end: e.end || ''
    }))
    .sort((a, b) => {
      if (a.allDay !== b.allDay) return a.allDay ? -1 : 1;
      return timeToMin(a.start) - timeToMin(b.start) || a.title.localeCompare(b.title, 'de');
    });
}

/** Endzeit in Minuten (ohne Ende: 60 min nach Start; Ende ≤ Start: bis Mitternacht). */
function endMin(ev) {
  const s = timeToMin(ev.start);
  if (!ev.end) return s + 60;
  const e = timeToMin(ev.end);
  return e > s ? e : 1440;
}

function eventStatus(ev, nowMin) {
  if (ev.allDay) return 'allday';
  const s = timeToMin(ev.start);
  if (nowMin >= endMin(ev)) return 'past';
  if (nowMin >= s) return 'now';
  return 'next';
}

// ---------- Datenmodell ----------

function findList(lists, id, { name, iconName, kind }) {
  return lists.find((l) => l.id === id)
    || lists.find((l) => String(l.name || '').toLowerCase() === name)
    || lists.find((l) => l.icon === iconName && (!kind || l.kind === kind))
    || null;
}

function buildModel(eventsBetween) {
  const s = store.settings();
  const today = todayISO();
  const now = new Date();
  const nowMin = timeToMin(nowTime());
  const weekStart = Number(s.weekStart) === 0 ? 0 : 1;

  // Ernährung heute
  const eaten = sumNutrition(store.byDate('foodLog', today));
  const goals = {
    kcal: Math.max(0, n(s.kcalGoal)),
    protein: Math.max(0, n(s.proteinGoal)),
    carbs: Math.max(0, n(s.carbsGoal)),
    fat: Math.max(0, n(s.fatGoal))
  };

  // Training
  const workouts = store.all('workouts');
  const running = workouts
    .filter((w) => !isFinished(w))
    .sort((a, b) => n(b.startedAt) - n(a.startedAt))[0] || null;
  const finished = workouts
    .filter(isFinished)
    .sort((a, b) => String(b.date).localeCompare(String(a.date)) || n(b.endedAt) - n(a.endedAt));
  const wkFrom = startOfWeek(today, weekStart);
  const weekDays = rangeDays(wkFrom, addDays(wkFrom, 6));
  const weekWorkouts = finished.filter((w) => w.date >= weekDays[0] && w.date <= weekDays[6]);
  const trainedDays = new Set(weekWorkouts.map((w) => w.date));
  const goalSetting = Math.round(n(s.trainingGoal));
  const trainingGoal = goalSetting > 0 ? Math.min(goalSetting, 14) : DEFAULT_TRAINING_GOAL;

  // Kalender
  const todayEvents = eventsOn(today, eventsBetween).map((e) => ({ ...e, status: eventStatus(e, nowMin) }));
  const tomorrowEvents = eventsOn(addDays(today, 1), eventsBetween);

  // Notizen
  const lists = store.all('noteLists');
  const todoList = findList(lists, 'l-todos', { name: 'to-dos', iconName: 'check', kind: 'checklist' });
  const shopList = findList(lists, 'l-shopping', { name: 'einkaufen', iconName: 'cart', kind: 'checklist' });
  const notesList = findList(lists, 'l-notes', { name: 'notizen', iconName: 'note', kind: 'notes' });
  const openTodos = todoList
    ? store.where('notes', (x) => x.list === todoList.id && !x.done)
      .sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || n(a.createdAt) - n(b.createdAt))
    : [];
  const shopOpen = shopList ? store.where('notes', (x) => x.list === shopList.id && !x.done).length : 0;

  // Wochenrückblick: Ø über die abgeschlossenen letzten 7 Tage (ohne heute)
  const revFrom = addDays(today, -7);
  const revTo = addDays(today, -1);
  const byDay = new Map();
  store.between('foodLog', revFrom, revTo).forEach((e) => {
    const cur = byDay.get(e.date) || [];
    cur.push(e);
    byDay.set(e.date, cur);
  });
  const dayTotals = Array.from(byDay.values()).map(sumNutrition);
  const loggedDays = dayTotals.length;
  const avgKcal = loggedDays ? dayTotals.reduce((a, d) => a + d.kcal, 0) / loggedDays : null;
  const avgProtein = loggedDays ? dayTotals.reduce((a, d) => a + d.protein, 0) / loggedDays : null;
  const last7From = addDays(today, -6);
  const workouts7 = finished.filter((w) => w.date >= last7From && w.date <= today).length;

  // Körpergewicht
  const weights = store.all('bodyweight')
    .filter((b) => typeof b.date === 'string' && n(b.kg) > 0)
    .sort((a, b) => a.date.localeCompare(b.date) || n(a.createdAt) - n(b.createdAt));
  let weight = null;
  if (weights.length) {
    const latest = weights[weights.length - 1];
    const refDate = addDays(latest.date, -7);
    const before = weights.filter((b) => b.date <= refDate);
    let ref = before.length ? before[before.length - 1] : null;
    let refLabel = 'ggü. Vorwoche';
    if (!ref) {
      const earlier = weights.filter((b) => b.date < latest.date);
      if (earlier.length) {
        ref = earlier[0];
        refLabel = `seit ${fmtDate(ref.date, 'short')}`;
      }
    }
    weight = {
      kg: n(latest.kg),
      date: latest.date,
      diff: ref ? n(latest.kg) - n(ref.kg) : null,
      refLabel
    };
  }

  return {
    s, today, now, nowMin, weekStart,
    eaten, goals,
    running, lastWorkout: finished[0] || null,
    weekDays, trainedDays, weekCount: weekWorkouts.length, trainingGoal,
    todayEvents, tomorrowEvents,
    todoList, openTodos, shopList, shopOpen, notesList,
    avgKcal, avgProtein, loggedDays, workouts7, weight
  };
}

// ---------- Templates ----------

function headerHtml(m) {
  const name = String(m.s.name || '').trim();
  return `
    <header class="view-header">
      <div class="vh-sub">${esc(fmtDate(m.today, 'long'))}</div>
      <h1 class="vh-title">${esc(greeting(m.now))}${name ? `, <span class="hm-name">${esc(name)}</span>` : ''}</h1>
      <div class="vh-actions">
        <a class="icon-btn" href="#settings" aria-label="Einstellungen">${ic('settings', 22)}</a>
      </div>
    </header>`;
}

function runningHtml(m) {
  const w = m.running;
  if (!w) return '';
  const exercises = Array.isArray(w.exercises) ? w.exercises : [];
  const doneSets = exercises.reduce((a, ex) => a + (Array.isArray(ex.sets) ? ex.sets.filter((st) => st && st.done).length : 0), 0);
  const started = n(w.startedAt);
  const mins = started ? Math.max(0, Math.floor((Date.now() - started) / 60000)) : null;
  let since = '';
  if (started && isoFromTs(started) !== m.today) since = `gestartet ${fmtDate(isoFromTs(started), 'medium')}`;
  else if (mins !== null) since = mins < 1 ? 'gerade gestartet' : `seit ${fmtDuration(mins)}`;
  const parts = [
    since,
    `${exercises.length} ${exercises.length === 1 ? 'Übung' : 'Übungen'}`,
    `${doneSets} ${doneSets === 1 ? 'Satz' : 'Sätze'}`
  ].filter(Boolean);
  return `
    <a class="card pad hm-live" href="${href('training', { workout: w.id })}">
      <span class="hm-live-pulse" aria-hidden="true"></span>
      <div class="hm-live-main">
        <div class="hm-live-kicker">Workout läuft</div>
        <div class="hm-live-title ellipsis">${esc(w.name || 'Workout')}</div>
        <div class="hm-live-sub">${esc(parts.join(' · '))}</div>
      </div>
      <span class="btn primary sm hm-live-btn">${ic('play', 16)}Fortsetzen</span>
    </a>`;
}

function onboardingHtml(m) {
  if (m.s.onboarded) return '';
  return `
    <div class="card pad hm-onboard">
      <div class="hm-onboard-icon">${ic('sparkles', 22)}</div>
      <div class="hm-onboard-title">Willkommen bei Life</div>
      <p class="hm-onboard-text">Hier siehst du jeden Tag auf einen Blick: Essen, Training, Termine und To-dos. Stell kurz deine Ziele ein – Kalorien und Protein werden dann für dich berechnet.</p>
      <div class="hm-onboard-actions">
        <a class="btn primary" href="#settings">${ic('target', 18)}Ziele einrichten</a>
        <button type="button" class="btn ghost" data-act="dismiss-onboarding">Ausblenden</button>
      </div>
    </div>`;
}

function quickActionsHtml(m) {
  const notesTarget = m.notesList ? { list: m.notesList.id, new: 1 } : null;
  const actions = [
    { label: 'Essen', ico: 'food', to: href('food', { date: m.today, add: 1 }) },
    { label: 'Training', ico: 'dumbbell', to: m.running ? href('training', { workout: m.running.id }) : href('training') },
    { label: 'Termin', ico: 'calendar', to: href('calendar', { date: m.today, new: 1 }) },
    { label: 'Notiz', ico: 'note', to: href('notes', notesTarget) }
  ];
  return `
    <nav class="hm-quick" aria-label="Schnellaktionen">
      ${actions.map((a) => `
        <a class="hm-qa" href="${a.to}">
          <span class="hm-qa-icon">${ic(a.ico, 22)}<span class="hm-qa-plus">${ic('plus', 12)}</span></span>
          <span class="hm-qa-label">${esc(a.label)}</span>
        </a>`).join('')}
    </nav>`;
}

function macroHtml(label, value, goal, color) {
  return `
    <div class="hm-macro">
      <div class="hm-macro-head">
        <span class="hm-macro-label"><span class="dot" style="background:${color}"></span>${esc(label)}</span>
        <span class="hm-macro-val num">${esc(fmt.int(value))}<span class="dim">${goal > 0 ? ` / ${esc(fmt.int(goal))}` : ''}${NBSP}g</span></span>
      </div>
      ${progress({ value, max: goal, color }).replace('class="progress', 'class="progress thin')}
    </div>`;
}

function nutritionHtml(m) {
  const { eaten, goals } = m;
  const kcalLeft = goals.kcal - eaten.kcal;
  const protLeft = goals.protein - eaten.protein;
  let kcalNote;
  if (goals.kcal <= 0) kcalNote = 'Kein Kalorienziel gesetzt';
  else if (eaten.kcal <= 0) kcalNote = 'Noch nichts eingetragen';
  else if (kcalLeft >= 0) kcalNote = `Noch ${fmt.kcal(kcalLeft)}`;
  else kcalNote = `${fmt.kcal(-kcalLeft)} drüber`;

  let protNote;
  if (goals.protein <= 0) protNote = 'Kein Proteinziel gesetzt';
  else if (protLeft > 0) protNote = `Noch ${fmt.int(protLeft)}${NBSP}g bis zum Ziel`;
  else protNote = 'Ziel erreicht – stark!';

  const protPct = goals.protein > 0 ? Math.round((eaten.protein / goals.protein) * 100) : 0;

  return `
    <section class="section">
      <div class="section-head">
        <h2 class="section-title">Ernährung heute</h2>
        <a href="${href('food', { date: m.today, add: 1 })}">${ic('plus', 16)}Essen</a>
      </div>
      <a class="card pad hm-nutri" href="${href('food', { date: m.today })}" aria-label="Ernährung heute öffnen">
        <div class="hm-nutri-top">
          <div class="hm-ring">
            ${ring({
    value: eaten.kcal,
    max: goals.kcal,
    size: 116,
    stroke: 10,
    label: fmt.int(eaten.kcal),
    sublabel: goals.kcal > 0 ? `von ${fmt.int(goals.kcal)}` : 'kcal',
    color: 'var(--c-kcal)'
  })}
            <div class="hm-ring-note${kcalLeft < 0 && goals.kcal > 0 ? ' danger-text' : ''}">${esc(kcalNote)}</div>
          </div>
          <div class="hm-protein">
            <div class="hm-protein-label">${ic('target', 15)}Protein</div>
            <div class="hm-protein-value num">${esc(fmt.int(eaten.protein))}<span class="hm-protein-goal">${goals.protein > 0 ? ` / ${esc(fmt.int(goals.protein))}` : ''}${NBSP}g</span></div>
            ${progress({ value: eaten.protein, max: goals.protein, color: 'var(--c-protein)' }).replace('class="progress', 'class="progress thick hm-protein-bar')}
            <div class="hm-protein-note${protLeft <= 0 && goals.protein > 0 ? ' success-text' : ''}">${esc(protNote)}${goals.protein > 0 && protLeft > 0 ? ` <span class="dim">· ${esc(fmt.pct(protPct))}</span>` : ''}</div>
          </div>
        </div>
        <div class="hm-macros">
          ${macroHtml('Kohlenhydrate', eaten.carbs, goals.carbs, 'var(--c-carbs)')}
          ${macroHtml('Fett', eaten.fat, goals.fat, 'var(--c-fat)')}
        </div>
      </a>
    </section>`;
}

function weekDotsHtml(m) {
  return `
    <div class="hm-week" role="list" aria-label="Trainingstage diese Woche">
      ${m.weekDays.map((d) => {
    const done = m.trainedDays.has(d);
    const isToday = d === m.today;
    const future = d > m.today;
    const cls = ['hm-day', done ? 'done' : '', isToday ? 'today' : '', future ? 'future' : ''].filter(Boolean).join(' ');
    const state = done ? 'trainiert' : (future ? 'kommt noch' : 'kein Training');
    return `
          <div class="${cls}" role="listitem" aria-label="${esc(`${weekdayShort(d)}: ${state}`)}">
            <span class="hm-day-dot">${done ? ic('check', 14) : ''}</span>
            <span class="hm-day-label">${esc(weekdayShort(d))}</span>
          </div>`;
  }).join('')}
    </div>`;
}

function trainingHtml(m) {
  const reached = m.weekCount >= m.trainingGoal;
  const last = m.lastWorkout;
  let lastHtml;
  if (last) {
    const exCount = Array.isArray(last.exercises) ? last.exercises.length : 0;
    const dur = n(last.startedAt) && n(last.endedAt) > n(last.startedAt)
      ? Math.round((n(last.endedAt) - n(last.startedAt)) / 60000)
      : null;
    const meta = [
      relativeDay(last.date, m.today),
      exCount ? `${exCount} ${exCount === 1 ? 'Übung' : 'Übungen'}` : '',
      dur ? fmtDuration(dur) : ''
    ].filter(Boolean).join(' · ');
    lastHtml = `
      <a class="hm-last" href="${href('training', { workout: last.id })}">
        <span class="li-icon">${ic('history', 18)}</span>
        <span class="li-main">
          <span class="li-sub">Letztes Training</span>
          <span class="li-title">${esc(last.name || 'Workout')}</span>
          <span class="li-sub">${esc(meta)}</span>
        </span>
        <span class="li-end">${ic('chevron-right', 18)}</span>
      </a>`;
  } else {
    lastHtml = `
      <div class="hm-last hm-last-empty">
        <span class="li-icon">${ic('dumbbell', 18)}</span>
        <span class="li-main">
          <span class="li-title">Noch kein Training</span>
          <span class="li-sub">Starte mit dem Anfänger-Ganzkörperplan – 3× pro Woche reicht.</span>
        </span>
      </div>`;
  }

  const startBtn = m.running
    ? `<a class="btn block hm-train-btn" href="${href('training', { workout: m.running.id })}">${ic('play', 18)}Workout fortsetzen</a>`
    : `<a class="btn primary block hm-train-btn" href="${href('training')}">${ic('dumbbell', 18)}Training starten</a>`;

  return `
    <section class="section">
      <div class="section-head">
        <h2 class="section-title">Training</h2>
        <a href="${href('training')}">Übersicht${ic('chevron-right', 16)}</a>
      </div>
      <div class="card pad hm-train">
        <div class="hm-train-head">
          <div class="stat">
            <div class="stat-value num">${esc(fmt.int(m.weekCount))}<span class="stat-unit">/ ${esc(fmt.int(m.trainingGoal))}</span></div>
            <div class="stat-label">Trainings diese Woche</div>
          </div>
          ${reached
    ? `<span class="badge success">${ic('trophy', 13)}Ziel erreicht</span>`
    : `<span class="badge">${esc(`noch ${m.trainingGoal - m.weekCount}`)}</span>`}
        </div>
        ${weekDotsHtml(m)}
        <div class="divider"></div>
        ${lastHtml}
        ${startBtn}
      </div>
    </section>`;
}

function eventRowHtml(ev, m, { compact = false } = {}) {
  const time = ev.allDay
    ? '<span class="hm-ev-start">Ganztägig</span>'
    : `<span class="hm-ev-start num">${esc(ev.start)}</span>${ev.end ? `<span class="hm-ev-end num">${esc(ev.end)}</span>` : ''}`;
  const sub = [ev.location ? String(ev.location) : ''].filter(Boolean).join(' · ');
  const isNow = ev.status === 'now';
  return `
    <a class="list-item hm-ev${isNow ? ' now' : ''}${ev.status === 'past' ? ' past' : ''}${compact ? ' compact' : ''}" data-cat="${esc(ev.cat)}" href="${href('calendar', { date: ev.date || m.today })}">
      <span class="hm-ev-time">${time}</span>
      <span class="hm-ev-bar" aria-hidden="true"></span>
      <span class="li-main">
        <span class="li-title">${esc(ev.title)}</span>
        ${sub && !compact ? `<span class="li-sub">${ic('map-pin', 12)} ${esc(sub)}</span>` : ''}
      </span>
      ${isNow ? '<span class="badge accent hm-now">jetzt</span>' : ''}
    </a>`;
}

function calendarHtml(m) {
  const all = m.todayEvents;
  const pastCount = all.filter((e) => e.status === 'past').length;
  const remaining = all.filter((e) => e.status !== 'past');
  const shown = remaining.slice(0, EVENT_LIMIT);
  const more = remaining.length - shown.length;

  let body;
  if (!all.length) {
    body = `
      <a class="card hm-cal-empty" href="${href('calendar', { date: m.today })}">
        <span class="hm-cal-empty-icon">${ic('calendar', 20)}</span>
        <span class="li-main">
          <span class="li-title">Keine Termine heute</span>
          <span class="li-sub">Freier Tag – Zeit für Training oder Uni-Kram.</span>
        </span>
        <span class="li-end">${ic('chevron-right', 18)}</span>
      </a>`;
  } else if (!remaining.length) {
    body = `
      <a class="card hm-cal-empty" href="${href('calendar', { date: m.today })}">
        <span class="hm-cal-empty-icon">${ic('circle-check', 20)}</span>
        <span class="li-main">
          <span class="li-title">Für heute alles erledigt</span>
          <span class="li-sub">${esc(`${pastCount} ${pastCount === 1 ? 'Termin' : 'Termine'} heute – keine mehr offen.`)}</span>
        </span>
        <span class="li-end">${ic('chevron-right', 18)}</span>
      </a>`;
  } else {
    const foot = [];
    if (more > 0) foot.push(`${more} weitere${more === 1 ? 'r' : ''}`);
    if (pastCount > 0) foot.push(`${pastCount} bereits vorbei`);
    body = `
      <div class="list hm-events">
        ${shown.map((e) => eventRowHtml(e, m)).join('')}
      </div>
      ${foot.length ? `<div class="hm-foot tiny dim">${esc(foot.join(' · '))}</div>` : ''}`;
  }

  const tomorrow = m.tomorrowEvents.slice(0, 2);
  const tomorrowMore = m.tomorrowEvents.length - tomorrow.length;
  const tomorrowHtml = tomorrow.length
    ? `
      <div class="hm-subhead">
        <span>Morgen</span>
        ${tomorrowMore > 0 ? `<span class="dim">+${esc(String(tomorrowMore))}</span>` : ''}
      </div>
      <div class="list hm-events hm-tomorrow">
        ${tomorrow.map((e) => eventRowHtml({ ...e, status: 'next' }, m, { compact: true })).join('')}
      </div>`
    : '';

  return `
    <section class="section">
      <div class="section-head">
        <h2 class="section-title">Heute im Kalender</h2>
        <a href="${href('calendar', { date: m.today })}">Kalender${ic('chevron-right', 16)}</a>
      </div>
      ${body}
      ${tomorrowHtml}
    </section>`;
}

function todosHtml(m) {
  const list = m.todoList;
  const listHref = list ? href('notes', { list: list.id }) : href('notes');
  const shown = m.openTodos.slice(0, TODO_LIMIT);
  const total = m.openTodos.length;

  let body;
  if (!list) {
    body = `
      <a class="card hm-cal-empty" href="${href('notes')}">
        <span class="hm-cal-empty-icon">${ic('check-square', 20)}</span>
        <span class="li-main">
          <span class="li-title">Keine To-do-Liste</span>
          <span class="li-sub">Leg in den Notizen eine Liste „To-dos“ an.</span>
        </span>
        <span class="li-end">${ic('chevron-right', 18)}</span>
      </a>`;
  } else if (!total) {
    body = `
      <a class="card hm-cal-empty" href="${listHref}">
        <span class="hm-cal-empty-icon">${ic('circle-check', 20)}</span>
        <span class="li-main">
          <span class="li-title">Alles erledigt</span>
          <span class="li-sub">Keine offenen To-dos. Tippe, um etwas hinzuzufügen.</span>
        </span>
        <span class="li-end">${ic('chevron-right', 18)}</span>
      </a>`;
  } else {
    body = `
      <div class="list hm-todos">
        ${shown.map((t) => `
          <div class="list-item hm-todo">
            <button type="button" class="check" data-act="todo-done" data-id="${esc(t.id)}" aria-label="${esc(`„${firstLine(t.text) || 'To-do'}“ abhaken`)}"></button>
            <a class="li-main" href="${listHref}">
              <span class="li-title">${esc(firstLine(t.text) || 'Ohne Titel')}</span>
            </a>
            ${t.pinned ? `<span class="li-end hm-pin">${ic('pin', 15)}</span>` : ''}
          </div>`).join('')}
        ${total > shown.length ? `
          <a class="list-item tappable hm-more" href="${listHref}">
            <span class="li-main"><span class="li-title">${esc(`Alle ${total} anzeigen`)}</span></span>
            <span class="li-end">${ic('chevron-right', 18)}</span>
          </a>` : ''}
      </div>`;
  }

  const shop = m.shopList ? `
    <a class="list hm-shop" href="${href('notes', { list: m.shopList.id })}">
      <span class="list-item">
        <span class="li-icon">${ic('cart', 18)}</span>
        <span class="li-main">
          <span class="li-title">${esc(m.shopList.name || 'Einkaufen')}</span>
          <span class="li-sub">${m.shopOpen ? esc(`${m.shopOpen} Artikel offen`) : 'Nichts auf der Liste'}</span>
        </span>
        <span class="li-end">${m.shopOpen ? `<span class="badge">${esc(String(m.shopOpen))}</span>` : ''}${ic('chevron-right', 18)}</span>
      </span>
    </a>` : '';

  return `
    <section class="section">
      <div class="section-head">
        <h2 class="section-title">Offene To-dos${total ? ` <span class="badge hm-count">${esc(String(total))}</span>` : ''}</h2>
        <a href="${listHref}">Alle${ic('chevron-right', 16)}</a>
      </div>
      ${body}
      ${shop}
    </section>`;
}

function tileHtml({ to, label, value, unit = '', sub = '', ico }) {
  return `
    <a class="card pad hm-tile" href="${to}">
      <div class="hm-tile-label">${ic(ico, 15)}${esc(label)}</div>
      <div class="stat sm">
        <div class="stat-value num">${esc(value)}${unit ? `<span class="stat-unit">${esc(unit)}</span>` : ''}</div>
      </div>
      <div class="hm-tile-sub">${sub}</div>
    </a>`;
}

function reviewHtml(m) {
  const daysNote = m.loggedDays
    ? esc(`Ø an ${m.loggedDays} ${m.loggedDays === 1 ? 'Tag' : 'Tagen'}`)
    : 'Noch keine Daten';
  const kcalSub = m.avgKcal !== null && m.goals.kcal > 0
    ? esc(`${Math.round((m.avgKcal / m.goals.kcal) * 100)}${NBSP}% vom Ziel`)
    : daysNote;
  const protSub = m.avgProtein !== null && m.goals.protein > 0
    ? esc(`${Math.round((m.avgProtein / m.goals.protein) * 100)}${NBSP}% vom Ziel`)
    : daysNote;

  let weightTile;
  if (m.weight) {
    const w = m.weight;
    let sub;
    if (w.diff === null) {
      sub = esc(`gemessen ${relativeDay(w.date, m.today)}`);
    } else {
      const trend = Math.abs(w.diff) < 0.05 ? 'minus' : (w.diff > 0 ? 'trending-up' : 'trending-down');
      sub = `${ic(trend, 14)}<span>${esc(`${signed(w.diff)} ${w.refLabel}`)}</span>`;
    }
    weightTile = tileHtml({ to: href('training', { view: 'bodyweight' }), label: 'Gewicht', value: fmt.num(w.kg, 1), unit: 'kg', sub, ico: 'weight' });
  } else {
    weightTile = tileHtml({ to: href('training', { view: 'bodyweight' }), label: 'Gewicht', value: '–', sub: 'Noch nicht erfasst', ico: 'weight' });
  }

  return `
    <section class="section">
      <div class="section-head">
        <h2 class="section-title">Letzte 7 Tage</h2>
      </div>
      <div class="grid-2 hm-tiles">
        ${tileHtml({
    to: href('food', { view: 'history' }),
    label: 'Ø Kalorien',
    value: m.avgKcal !== null ? fmt.int(m.avgKcal) : '–',
    unit: m.avgKcal !== null ? 'kcal' : '',
    sub: kcalSub,
    ico: 'flame'
  })}
        ${tileHtml({
    to: href('food', { view: 'history' }),
    label: 'Ø Protein',
    value: m.avgProtein !== null ? fmt.int(m.avgProtein) : '–',
    unit: m.avgProtein !== null ? 'g' : '',
    sub: protSub,
    ico: 'target'
  })}
        ${tileHtml({
    to: href('training', { view: 'history' }),
    label: 'Trainings',
    value: fmt.int(m.workouts7),
    sub: m.workouts7 ? esc(m.workouts7 === 1 ? 'Einheit absolviert' : 'Einheiten absolviert') : 'Noch keine Einheit',
    ico: 'dumbbell'
  })}
        ${weightTile}
      </div>
      <p class="hm-review-note tiny dim">Ernährung: Durchschnitt der Tage mit Einträgen, ohne heute.</p>
    </section>`;
}

function pageHtml(m) {
  return `
    ${headerHtml(m)}
    <div class="view-body">
      ${runningHtml(m)}
      ${onboardingHtml(m)}
      ${quickActionsHtml(m)}
      ${nutritionHtml(m)}
      ${trainingHtml(m)}
      ${calendarHtml(m)}
      ${todosHtml(m)}
      ${reviewHtml(m)}
    </div>`;
}

// ---------- View ----------

export default {
  id: 'home',
  title: 'Home',
  async mount(root) {
    let alive = true;
    let eventsBetween = null;
    let lastMinute = '';
    const pendingChecks = new Set();

    const render = () => {
      if (!alive) return;
      let model;
      try {
        model = buildModel(eventsBetween);
      } catch (e) {
        console.error('Home: Daten konnten nicht gelesen werden', e);
        root.innerHTML = `
          ${headerHtml({ s: store.settings(), today: todayISO(), now: new Date() })}
          <div class="view-body">
            <div class="empty">
              <div class="empty-icon">${ic('info', 28)}</div>
              <div class="empty-title">Übersicht nicht verfügbar</div>
              <div class="empty-text">Beim Lesen deiner Daten ist etwas schiefgelaufen.</div>
            </div>
          </div>`;
        return;
      }
      lastMinute = `${model.today} ${nowTime()}`;
      root.innerHTML = pageHtml(model);
      pendingChecks.forEach((id) => {
        const btn = root.querySelector(`.check[data-id="${CSS.escape(id)}"]`);
        if (btn) btn.classList.add('on');
      });
    };
    const scheduleRender = debounce(render, 120);

    // Kalender-Modul (Wiederholungen) laden – mit Timeout, danach ggf. neu rendern.
    const calPromise = loadCalendarModule();
    const timeout = new Promise((resolve) => setTimeout(() => resolve(undefined), CAL_IMPORT_TIMEOUT));
    const first = await Promise.race([calPromise, timeout]);
    if (first) eventsBetween = first;
    else if (first === undefined) {
      calPromise.then((fn) => {
        if (fn && alive) { eventsBetween = fn; scheduleRender(); }
      });
    }

    render();

    const offs = [];
    offs.push(store.subscribe('*', () => scheduleRender()));

    offs.push(on(root, 'click', '[data-act]', (e, el) => {
      const act = el.dataset.act;
      if (act === 'dismiss-onboarding') {
        e.preventDefault();
        haptic();
        store.setSetting('onboarded', true);
        toast('Ausgeblendet – Ziele findest du jederzeit in den Einstellungen.');
      } else if (act === 'todo-done') {
        e.preventDefault();
        e.stopPropagation();
        const id = el.dataset.id;
        if (!id || pendingChecks.has(id)) return;
        pendingChecks.add(id);
        el.classList.add('on');
        haptic();
        // Auch wenn die Ansicht inzwischen verlassen wurde: der Haken wurde gesetzt und wird gespeichert.
        setTimeout(() => {
          pendingChecks.delete(id);
          const updated = store.update('notes', id, { done: true, doneAt: Date.now() });
          if (!updated) { if (alive) scheduleRender(); return; }
          const title = firstLine(updated.text) || 'To-do';
          toast(`„${title}“ erledigt`, {
            actionText: 'Rückgängig',
            onAction: () => store.update('notes', id, { done: false, doneAt: null })
          });
        }, CHECK_DELAY);
      }
    }));

    // Uhrzeit-abhängige Teile (Begrüßung, „jetzt“, Workout-Dauer, Tageswechsel) aktuell halten.
    const tick = () => {
      if (document.visibilityState === 'hidden') return;
      if (`${todayISO()} ${nowTime()}` !== lastMinute) scheduleRender();
    };
    const interval = setInterval(tick, 30000);
    const onVisible = () => { if (document.visibilityState === 'visible') tick(); };
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      alive = false;
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisible);
      scheduleRender.cancel();
      offs.forEach((off) => off());
    };
  }
};
