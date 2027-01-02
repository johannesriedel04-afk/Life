// Home-Dashboard: Journal-Erinnerung, Deadlines, Termine heute, Ernährung, Training, Lernplan, To-dos, Finanzen, Rückblick.
import { store } from '../core/store.js';
import { esc, on, fmt, debounce, haptic, toast, buildHash } from '../core/ui.js';
import { icon } from '../core/icons.js';
import { ring, progress } from '../core/charts.js';
import { resolveGoals } from '../core/goals.js';
import { assignPlanDays } from '../core/plandays.js';
import { journalReminders, journalPromptHtml, openJournalSheet } from './journal.js';
import { accounted, dayOf, flowOf, shiftOf } from '../services/finstats.js';
import {
  todayISO, isValidISO, addDays, addMonths, startOfWeek, startOfMonth, endOfMonth, rangeDays,
  fmtDate, daysBetween, weekdayShort, weekdayIndexMon, nowTime, timeToMin, minToTime,
  fmtDuration, isoFromTs
} from '../core/date.js';

const NBSP = '\u00a0';
const DEFAULT_TRAINING_GOAL = 3;
const CATS = ['uni', 'work', 'free', 'sport', 'appt', 'other', 'birthday', 'exam'];
const TODO_LIMIT = 4;
const EVENT_LIMIT = 6;
const BANNER_LIMIT = 3;
const URGENT_DAYS = 3;            // dringende Termine: so viele Tage vorher gelb, am Tag selbst rot
const EXAM_HORIZON = 7;           // Klausur-Countdown: so viele Tage im Voraus
const CHECK_DELAY = 320;
const MODULE_TIMEOUT = 300;       // danach mit Fallback rendern; die Module ersetzen ihn, sobald geladen
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;
const OVERDUE_FROM = '0000-01-01';

// ---------- kleine Helfer ----------

function n(v) {
  const x = typeof v === 'string' ? fmt.parse(v) : Number(v);
  return Number.isFinite(x) ? x : 0;
}

function href(route, params) {
  return esc(buildHash(route, params));
}

function ic(name, size = 20, cls = '') {
  return icon(name, { size, cls });
}

function validTime(t) {
  return TIME_RE.test(String(t ?? ''));
}

function plural(count, one, many) {
  return `${count} ${count === 1 ? one : many}`;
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

/** 'Heute' / 'Morgen' / 'Mi' (diese Woche) / 'Mi, 24.12.' */
function dayLabel(iso, today) {
  const diff = daysBetween(today, iso);
  if (diff === 0) return 'Heute';
  if (diff === 1) return 'Morgen';
  if (diff > 1 && diff < 7) return weekdayShort(iso);
  return `${weekdayShort(iso)}, ${fmtDate(iso, 'short')}`;
}

function signed(v, digits = 1) {
  if (Math.abs(v) < 0.05) return `±0${NBSP}kg`;
  return `${v > 0 ? '+' : '−'}${fmt.num(Math.abs(v), digits)}${NBSP}kg`;
}

function euro(v) {
  const abs = Math.abs(n(v));
  return `${abs >= 100 ? fmt.int(abs) : fmt.fixed(abs, 2)}${NBSP}€`;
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

function safeList(fn, ...args) {
  if (typeof fn !== 'function') return null;
  try {
    const res = fn(...args);
    return Array.isArray(res) ? res : null;
  } catch (e) {
    console.warn('Home: Modul-Funktion fehlgeschlagen', e);
    return null;
  }
}

// ---------- Module anderer Views (lazy, mit Fallback) ----------

let calPromise = null;
let notesPromise = null;

function loadCalendarModule() {
  if (!calPromise) {
    calPromise = import('./calendar.js').then((m) => {
      if (!m) return null;
      // V1-Kalender kennt weder yearly noch endDate → dann lieber der eigene Fallback.
      const v2 = typeof m.examsBetween === 'function' || typeof m.studyBetween === 'function';
      return {
        eventsBetween: v2 && typeof m.eventsBetween === 'function' ? m.eventsBetween : null,
        examsBetween: typeof m.examsBetween === 'function' ? m.examsBetween : null,
        studyBetween: typeof m.studyBetween === 'function' ? m.studyBetween : null
      };
    }).catch(() => null);
  }
  return calPromise;
}

function loadNotesModule() {
  if (!notesPromise) {
    notesPromise = import('./notes.js')
      .then((m) => (m && typeof m.dueItems === 'function' ? { dueItems: m.dueItems } : null))
      .catch(() => null);
  }
  return notesPromise;
}

// ---------- Termine ----------

function normRawEvent(e) {
  if (!e || !isValidISO(e.date)) return null;
  return {
    ...e,
    endDate: isValidISO(e.endDate) && e.endDate > e.date ? e.endDate : '',
    repeat: ['weekly', 'biweekly', 'yearly'].includes(e.repeat) ? e.repeat : 'none',
    until: isValidISO(e.until) ? e.until : '',
    exceptions: Array.isArray(e.exceptions) ? e.exceptions : []
  };
}

/** Startdaten aller Vorkommen, deren Zeitspanne [from, to] berührt. */
function occurrenceStarts(ev, from, to) {
  const len = ev.endDate ? Math.max(0, daysBetween(ev.date, ev.endDate)) : 0;
  const lo = addDays(from, -len);
  const out = [];
  if (ev.repeat === 'weekly' || ev.repeat === 'biweekly') {
    const step = ev.repeat === 'weekly' ? 7 : 14;
    let k = Math.max(0, Math.ceil(daysBetween(ev.date, lo) / step));
    let d = addDays(ev.date, k * step);
    let guard = 0;
    while (d <= to && (!ev.until || d <= ev.until) && guard < 600) {
      out.push(d);
      k++;
      d = addDays(ev.date, k * step);
      guard++;
    }
  } else if (ev.repeat === 'yearly') {
    const y0 = Number(ev.date.slice(0, 4));
    const yFrom = Math.max(y0, Number(lo.slice(0, 4)));
    const yTo = Number(to.slice(0, 4));
    for (let y = yFrom; y <= yTo; y++) {
      const d = addMonths(ev.date, (y - y0) * 12);
      if (d >= lo && d <= to && d >= ev.date && (!ev.until || d <= ev.until)) out.push(d);
    }
  } else if (ev.date >= lo && ev.date <= to) {
    out.push(ev.date);
  }
  const ex = new Set(ev.exceptions);
  return { len, starts: out.filter((d) => !ex.has(d)) };
}

/** Fallback ohne Kalender-Modul: expandiert wiederkehrende und mehrtägige Termine (ein Eintrag pro Tag). */
function fallbackEventsBetween(from, to) {
  const out = [];
  store.where('events', (e) => e && typeof e.date === 'string' && e.date <= to).forEach((raw) => {
    const ev = normRawEvent(raw);
    if (!ev) return;
    const { len, starts } = occurrenceStarts(ev, from, to);
    starts.forEach((s) => {
      const end = addDays(s, len);
      rangeDays(s < from ? from : s, end > to ? to : end).forEach((day) => {
        out.push({ ...ev, date: day, _spanStart: s, _spanEnd: end });
      });
    });
  });
  return out;
}

function spanOf(item) {
  const start = isValidISO(item._spanStart) ? item._spanStart : item.date;
  let end = isValidISO(item._spanEnd) ? item._spanEnd : '';
  if (!end) end = isValidISO(item.endDate) && item.endDate > start ? item.endDate : start;
  return { start, end: end < start ? start : end };
}

/** Termine eines Tages, normalisiert für die Anzeige (Mehrtägige werden je Tag zugeschnitten). */
function eventsOn(iso, cal, nowMin) {
  let list = cal && cal.eventsBetween ? safeList(cal.eventsBetween, iso, iso) : null;
  if (!list) list = fallbackEventsBetween(iso, iso);
  const seen = new Set();
  const out = [];
  list.forEach((item) => {
    if (!item || !isValidISO(item.date || item._spanStart)) return;
    const span = spanOf({ ...item, date: item.date || item._spanStart });
    if (iso < span.start || iso > span.end) return;
    const key = `${item.id}|${span.start}`;
    if (seen.has(key)) return;
    seen.add(key);

    const multi = span.start !== span.end;
    let start = validTime(item.start) ? item.start : '';
    let end = validTime(item.end) ? item.end : '';
    let allDay = Boolean(item.allDay) || !start;
    let note = '';
    if (multi) {
      const dayNo = daysBetween(span.start, iso) + 1;
      const total = daysBetween(span.start, span.end) + 1;
      note = `Tag ${dayNo}/${total}`;
      if (!allDay) {
        if (iso === span.start) end = '';
        else if (iso === span.end) start = '00:00';
        else allDay = true;
      }
    }
    const sMin = allDay ? 0 : timeToMin(start);
    let eMin;
    if (allDay) eMin = 1440;
    else if (multi && iso === span.start && iso !== span.end) eMin = 1440;
    else if (!end) eMin = Math.min(sMin + 60, 1440);
    else eMin = timeToMin(end) > sMin ? timeToMin(end) : 1440;

    let status = 'allday';
    if (!allDay) {
      if (nowMin === null) status = 'next';
      else if (nowMin >= eMin) status = 'past';
      else if (nowMin >= sMin) status = 'now';
      else status = 'next';
    }

    out.push({
      id: item.id,
      date: iso,
      title: String(item.title ?? '').trim() || 'Ohne Titel',
      cat: isUrgent(item) ? 'exam' : CATS.includes(item.cat) ? item.cat : 'other',   // Farbe: dringend = rot wie Klausuren
      location: String(item.location ?? '').trim(),
      allDay,
      start,
      end,
      sMin,
      eMin,
      multi,
      endsToday: multi && !allDay && iso === span.end && iso !== span.start,
      note,
      status
    });
  });
  return out.sort((a, b) => {
    if (a.allDay !== b.allDay) return a.allDay ? -1 : 1;
    return a.sMin - b.sMin || a.eMin - b.eMin || a.title.localeCompare(b.title, 'de');
  });
}

/** Klausuren im Zeitraum, je Vorkommen einmal (Datum = Beginn). */
function examsBetween(from, to, cal) {
  let list = cal && cal.examsBetween ? safeList(cal.examsBetween, from, to) : null;
  if (!list) {
    const base = cal && cal.eventsBetween ? safeList(cal.eventsBetween, from, to) : null;
    list = (base || fallbackEventsBetween(from, to)).filter((e) => e && e.cat === 'exam');
  }
  return occurrences(list, from, to, 'Klausur');
}

function isUrgent(e) {
  return Boolean(e && e.urgent) && e.cat !== 'exam' && e.cat !== 'birthday';
}

/** Dringende Termine im Zeitraum, je Vorkommen einmal. Was heute schon vorbei ist, fällt weg. */
function urgentBetween(from, to, cal, nowMin) {
  const list = (cal && cal.eventsBetween ? safeList(cal.eventsBetween, from, to) : null) || fallbackEventsBetween(from, to);
  return occurrences(list.filter(isUrgent), from, to, 'Ohne Titel')
    .filter((x) => x.date > from || x.endMin === null || x.endMin > nowMin)
    .map((x) => ({ ...x, urgent: true }));
}

/** Vorkommen aus einer Terminliste, je eines (Datum = Beginn, bei laufenden mehrtägigen der erste Tag im Zeitraum). */
function occurrences(list, from, to, noTitle) {
  const map = new Map();
  list.forEach((item) => {
    if (!item || !isValidISO(item.date || item._spanStart)) return;
    const span = spanOf({ ...item, date: item.date || item._spanStart });
    if (span.end < from || span.start > to) return;
    const key = `${item.id}|${span.start}`;
    if (map.has(key)) return;
    const running = span.start < from;
    const timed = !item.allDay && validTime(item.start);
    const startMin = timed && !running ? timeToMin(item.start) : 0;
    const endMin = validTime(item.end) && timeToMin(item.end) > startMin ? timeToMin(item.end) : startMin + 60;
    map.set(key, {
      id: item.id,
      date: running ? from : span.start,
      title: String(item.title ?? '').trim() || noTitle,
      start: timed && !running ? item.start : '',
      endMin: timed && span.end === (running ? from : span.start) ? endMin : null,   // Ende am selben Tag, sonst null
      location: String(item.location ?? '').trim()
    });
  });
  return Array.from(map.values()).sort((a, b) => a.date.localeCompare(b.date) || timeToMin(a.start) - timeToMin(b.start));
}

// ---------- Lernplan & fällige To-dos ----------

function studyOn(iso, cal) {
  let list = cal && cal.studyBetween ? safeList(cal.studyBetween, iso, iso) : null;
  if (!list) list = store.between('studyPlan', iso, iso);
  return list
    .filter((x) => x && x.id && x.date === iso)
    .map((x) => ({
      id: x.id,
      subject: String(x.subject ?? '').trim() || 'Lernen',
      note: firstLine(x.note),
      done: Boolean(x.done)
    }))
    .sort((a, b) => Number(a.done) - Number(b.done) || a.subject.localeCompare(b.subject, 'de'));
}

function dueTodos(toIso, notesApi, lists) {
  const names = new Map(lists.map((l) => [l.id, String(l.name || '').trim()]));
  let list = notesApi ? safeList(notesApi.dueItems, OVERDUE_FROM, toIso) : null;
  if (!list) {
    list = store.where('notes', (x) => x && !x.done && isValidISO(x.due) && x.due <= toIso)
      .map((x) => ({ id: x.id, text: x.text, due: x.due, listId: x.list, listName: names.get(x.list) || '' }));
  }
  return list
    .filter((x) => x && x.id && isValidISO(x.due) && x.due <= toIso && !x.done)
    .map((x) => {
      const listId = x.listId || x.list || '';
      return {
        id: x.id,
        text: firstLine(x.text) || 'Ohne Titel',
        due: x.due,
        listId,
        listName: String(x.listName || names.get(listId) || '').trim()
      };
    })
    .sort((a, b) => a.due.localeCompare(b.due) || a.text.localeCompare(b.text, 'de'));
}

// ---------- Training ----------

function validWeekdays(arr) {
  if (!Array.isArray(arr)) return [];
  return Array.from(new Set(arr.map(Number).filter((d) => Number.isInteger(d) && d >= 1 && d <= 7))).sort((a, b) => a - b);
}

function isoWeekday(iso) {
  return weekdayIndexMon(iso) + 1; // 1 = Mo … 7 = So
}

function planDayName(plan, dayId) {
  const days = plan && Array.isArray(plan.days) ? plan.days : [];
  const day = days.find((d) => d && d.id === dayId);
  return day ? String(day.name || '').trim() || 'Training' : 'Training';
}

/** Nächste geplante Einheit: zuerst planSlots, sonst aktiver Plan + Trainingstage. */
function nextTraining({ s, today, finished, plans, weekdays, workoutIds }) {
  const planById = new Map(plans.map((p) => [p.id, p]));
  const trainedOn = new Set(finished.map((w) => w.date));
  // training.js verknüpft den Slot schon beim START (workoutId) – ein laufendes oder beendetes
  // Workout ist also keine offene Einheit mehr. Übersprungene Slots und Slots ohne Plan zählen nicht.
  const slotPending = (slot) => !slot.skipped
    && planById.has(slot.planId)
    && !(slot.workoutId && workoutIds.has(slot.workoutId))
    && !finished.some((w) => w.date === slot.date && w.planId && w.planId === slot.planId && w.dayId === slot.dayId);

  const slots = store.where('planSlots', (x) => x && isValidISO(x.date) && x.date >= today)
    .sort((a, b) => a.date.localeCompare(b.date) || Number(a.createdAt || 0) - Number(b.createdAt || 0));
  const slot = slots.find(slotPending);
  if (slot) {
    const plan = planById.get(slot.planId) || null;
    return {
      date: slot.date,
      name: planDayName(plan, slot.dayId),
      planName: plan ? String(plan.name || '').trim() : '',
      fromSlot: true
    };
  }

  const plan = planById.get(s.activePlanId) || null;
  const days = plan && Array.isArray(plan.days) ? plan.days.filter((d) => d && d.id) : [];
  if (!plan || !days.length) return null;

  const ids = days.map((d) => d.id);
  const history = finished.filter((w) => w.planId === plan.id && ids.includes(w.dayId)).map((w) => w.dayId).reverse();   // älteste zuerst
  const idx = ids.indexOf(assignPlanDays(ids, history, [''])[0]);
  let date = null;
  for (let i = 0; i < 14; i++) {
    const d = addDays(today, i);
    if (i === 0 && trainedOn.has(today)) continue;
    if (!weekdays.length || weekdays.includes(isoWeekday(d))) { date = d; break; }
  }
  if (!date) return null;
  const fixed = plan.byWeekday && days.find((d) => d.id === plan.byWeekday[isoWeekday(date)]);   // „mittwochs immer Beine“
  return {
    date,
    name: String((fixed || days[idx]).name || '').trim() || 'Training',
    planName: String(plan.name || '').trim(),
    fromSlot: false
  };
}

// ---------- Finanzen ----------

/**
 * Ausgegebener Betrag einer Buchung – gleiche Logik wie flowOf() in finance.js:
 * Umbuchungen zählen nicht, Einnahme-Kategorien nie als Ausgabe,
 * Erstattungen mit Ausgaben-Kategorie verringern die Ausgaben (negativer Wert).
 */
function expenseOf(t) {
  if (!t || !isValidISO(t.date)) return 0;
  const f = flowOf(t);
  return f ? f.exp : 0;
}

function sumExpenses(list, from, to) {
  const sum = list.reduce((acc, t) => (dayOf(t) >= from && dayOf(t) <= to ? acc + expenseOf(t) : acc), 0);
  return Math.max(0, Math.round(sum * 100) / 100);
}

function financeModel(today) {
  const s = store.settings();
  const raw = store.all('transactions').filter((t) => t && isValidISO(t.date));
  if (!raw.length) return null;
  const all = accounted(raw, shiftOf(raw, s), Boolean(s.finRent));   // gleiche Rechnung wie in den Finanzen
  const expenses = all.filter((t) => expenseOf(t) !== 0);
  const monthFrom = startOfMonth(today);
  const monthTo = endOfMonth(today);
  const prevRef = addMonths(today, -1);
  const prevFrom = startOfMonth(prevRef);
  const prevTo = endOfMonth(prevRef);
  const spent = sumExpenses(expenses, monthFrom, monthTo);
  const prevSame = sumExpenses(expenses, prevFrom, prevRef);
  const prevTotal = sumExpenses(expenses, prevFrom, prevTo);
  const count = expenses.filter((t) => dayOf(t) >= monthFrom && dayOf(t) <= monthTo && expenseOf(t) > 0).length;

  const budgets = store.all('finBudgets').filter((b) => b && String(b.category || '').trim() && n(b.monthly) > 0);
  let budget = null;
  if (budgets.length) {
    const cats = new Set(budgets.map((b) => String(b.category).trim()));
    const total = budgets.reduce((a, b) => a + n(b.monthly), 0);
    const used = expenses
      .filter((t) => dayOf(t) >= monthFrom && dayOf(t) <= monthTo && cats.has(String(t.category || '').trim()))
      .reduce((a, t) => a + expenseOf(t), 0)
      + (cats.has('savings') ? all.filter((t) => t.category === 'savings' && dayOf(t) >= monthFrom && dayOf(t) <= monthTo).reduce((a, t) => a - n(t.amount), 0) : 0);
    budget = { total, used: Math.max(0, Math.round(used * 100) / 100) };
  }
  return { spent, prevSame, prevTotal, count, budget, monthLabel: fmtDate(today, 'month').split(' ')[0] };
}

// ---------- Datenmodell ----------

function findList(lists, id, { name, iconName, kind }) {
  return lists.find((l) => l.id === id)
    || lists.find((l) => String(l.name || '').toLowerCase() === name)
    || lists.find((l) => l.icon === iconName && (!kind || l.kind === kind))
    || null;
}

function buildModel(cal, notesApi) {
  const s = store.settings();
  const today = todayISO();
  const tomorrow = addDays(today, 1);
  const now = new Date();
  const nowMin = timeToMin(nowTime());
  const weekStart = Number(s.weekStart) === 0 ? 0 : 1;

  // Ernährung heute (Ziele zentral aus goals.js – nie NaN)
  const eaten = sumNutrition(store.byDate('foodLog', today));
  const g = resolveGoals(s);
  const goals = { kcal: n(g.kcal), protein: n(g.protein), carbs: n(g.carbs), fat: n(g.fat) };

  // Training
  const workouts = store.all('workouts');
  const running = workouts
    .filter((w) => !isFinished(w))
    .sort((a, b) => n(b.startedAt) - n(a.startedAt))[0] || null;
  const finished = workouts
    .filter((w) => isFinished(w) && isValidISO(w.date))
    .sort((a, b) => b.date.localeCompare(a.date) || n(b.endedAt) - n(a.endedAt));
  const wkFrom = startOfWeek(today, weekStart);
  const weekDays = rangeDays(wkFrom, addDays(wkFrom, 6));
  const weekWorkouts = finished.filter((w) => w.date >= weekDays[0] && w.date <= weekDays[6]);
  const trainedDays = new Set(weekWorkouts.map((w) => w.date));
  const weekdays = validWeekdays(s.trainingWeekdays);
  const goalSetting = Math.round(n(s.trainingGoal));
  const trainingGoal = weekdays.length || (goalSetting > 0 ? Math.min(goalSetting, 14) : DEFAULT_TRAINING_GOAL);
  const plans = store.all('trainingPlans').filter((p) => p && p.id);
  const planIds = new Set(plans.map((p) => p.id));
  const weekSlots = store.where('planSlots', (x) => x && isValidISO(x.date) && x.date >= weekDays[0] && x.date <= weekDays[6]
    && planIds.has(x.planId));
  const plannedDays = new Set(weekSlots.length
    ? weekSlots.filter((x) => !x.skipped).map((x) => x.date)
    : weekDays.filter((d) => weekdays.includes(isoWeekday(d))));
  const workoutIds = new Set(workouts.map((w) => w.id));
  const next = nextTraining({ s, today, finished, plans, weekdays, workoutIds });

  // Kalender
  const todayEvents = eventsOn(today, cal, nowMin);
  const tomorrowEvents = eventsOn(tomorrow, cal, null);
  const exams = examsBetween(today, addDays(today, EXAM_HORIZON), cal);
  const urgent = urgentBetween(today, addDays(today, URGENT_DAYS), cal, nowMin);

  // Notizen
  const lists = store.all('noteLists');
  const todoList = findList(lists, 'l-todos', { name: 'to-dos', iconName: 'check', kind: 'checklist' });
  const shopList = findList(lists, 'l-shopping', { name: 'einkaufen', iconName: 'cart', kind: 'checklist' });
  const openTodos = todoList
    ? store.where('notes', (x) => x.list === todoList.id && !x.done)
      .sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0)
        || (isValidISO(a.due) ? a.due : '9999').localeCompare(isValidISO(b.due) ? b.due : '9999')
        || n(a.createdAt) - n(b.createdAt))
    : [];
  const shopOpen = shopList ? store.where('notes', (x) => x.list === shopList.id && !x.done).length : 0;
  const due = dueTodos(tomorrow, notesApi, lists);

  // Deadlines
  const deadlines = {
    red: {
      todos: due.filter((x) => x.due <= today),
      exams: exams.filter((x) => x.date === today),
      urgent: urgent.filter((x) => x.date === today)
    },
    yellow: {
      todos: due.filter((x) => x.due === tomorrow),
      exams: exams.filter((x) => x.date === tomorrow),
      urgent: urgent.filter((x) => x.date > today)
    },
    soon: exams.filter((x) => x.date > tomorrow)
  };

  // Lernplan
  const study = studyOn(today, cal);

  // Finanzen
  const finance = financeModel(today);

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
    .filter((b) => isValidISO(b.date) && n(b.kg) > 0)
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
    weight = { kg: n(latest.kg), date: latest.date, diff: ref ? n(latest.kg) - n(ref.kg) : null, refLabel };
  }

  return {
    s, today, tomorrow, now, nowMin, weekStart,
    eaten, goals,
    running, lastWorkout: finished[0] || null,
    weekDays, trainedDays, plannedDays, weekCount: weekWorkouts.length, trainingGoal, next, hasPlans: plans.length > 0,
    todayEvents, tomorrowEvents, deadlines, study, finance,
    todoList, openTodos, shopList, shopOpen,
    avgKcal, avgProtein, loggedDays, workouts7, weight
  };
}

// ---------- Templates: Kopf & Status ----------

function headerHtml(m) {
  const name = String(m.s.name || '').trim();
  return `
    <header class="view-header">
      <h1 class="vh-title">${esc(greeting(m.now))}${name ? `, <span class="hm-name">${esc(name)}</span>` : ''}</h1>
      <div class="vh-sub">${esc(fmtDate(m.today, 'long'))}</div>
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
    plural(exercises.length, 'Übung', 'Übungen'),
    plural(doneSets, 'Satz', 'Sätze')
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
      <p class="hm-onboard-text">Hier siehst du jeden Tag auf einen Blick: Termine, Deadlines, Essen, Training und To-dos. Stell kurz deine Ziele ein – Kalorien und Protein werden dann für dich berechnet.</p>
      <div class="hm-onboard-actions">
        <a class="btn primary" href="#settings">${ic('target', 18)}Ziele einrichten</a>
        <button type="button" class="btn ghost" data-act="dismiss-onboarding">Ausblenden</button>
      </div>
    </div>`;
}

// ---------- Templates: Deadlines ----------

function overdueText(due, today) {
  const d = daysBetween(due, today);
  if (d <= 0) return 'heute fällig';
  if (d === 1) return 'seit gestern überfällig';
  return `seit ${d} Tagen überfällig`;
}

function todoTitle(todos, today, tomorrow) {
  const count = todos.length;
  const overdue = todos.filter((x) => x.due < today).length;
  const dueToday = todos.filter((x) => x.due === today).length;
  const word = count === 1 ? 'To-do' : 'To-dos';
  if (todos.every((x) => x.due === tomorrow)) return `${count} ${word} morgen fällig`;
  if (overdue && dueToday) return `${count} ${word} fällig · ${overdue} überfällig`;
  if (overdue) return `${count} ${word} überfällig`;
  return `${count} ${word} heute fällig`;
}

function bannerTarget(todos, events, m) {
  if (todos.length) {
    const ids = Array.from(new Set(todos.map((x) => x.listId).filter(Boolean)));
    return ids.length === 1 ? href('notes', { list: ids[0] }) : href('notes');
  }
  return href('calendar', { date: events.length ? events[0].date : m.today });
}

/** 'Analysis' → 'Klausur: Analysis'; Titel mit „Klausur“/„Prüfung“ bleiben unverändert. */
function examLabel(title) {
  return /klausur|prüfung|pruefung|exam/i.test(title) ? title : `Klausur: ${title}`;
}

/** 'heute' · 'morgen' · 'in 2 Tagen' */
function whenText(date, m) {
  const d = daysBetween(m.today, date);
  return d <= 0 ? 'heute' : d === 1 ? 'morgen' : `in ${d} Tagen`;
}

function eventDueRowHtml(x, m) {
  return `
    <a class="hm-dl-row" href="${href('calendar', { date: x.date })}">
      <span class="hm-dl-ico" aria-hidden="true">${ic(x.urgent ? 'alert-triangle' : 'graduation-cap', 18)}</span>
      <span class="hm-dl-main">
        <span class="hm-dl-text">${esc(x.urgent ? x.title : examLabel(x.title))}</span>
        <span class="hm-dl-meta">${esc([whenText(x.date, m), x.start ? `${x.start} Uhr` : '', x.location].filter(Boolean).join(' · '))}</span>
      </span>
      ${ic('chevron-right', 16, 'hm-dl-chev')}
    </a>`;
}

function todoDueRowHtml(x, m) {
  const meta = [x.due < m.today ? overdueText(x.due, m.today) : '', x.listName].filter(Boolean).join(' · ');
  return `
    <div class="hm-dl-row">
      <button type="button" class="check sm" data-act="todo-done" data-id="${esc(x.id)}" aria-label="${esc(`„${x.text}“ abhaken`)}"></button>
      <a class="hm-dl-main" href="${x.listId ? href('notes', { list: x.listId }) : href('notes')}">
        <span class="hm-dl-text">${esc(x.text)}</span>
        ${meta ? `<span class="hm-dl-meta">${esc(meta)}</span>` : ''}
      </a>
    </div>`;
}

function bannerHtml(tone, { todos, exams, urgent }, m) {
  if (!todos.length && !exams.length && !urgent.length) return '';
  const urgentText = plural(urgent.length, 'dringender Termin', 'dringende Termine');
  let title;
  if (todos.length) title = todoTitle(todos, m.today, m.tomorrow);
  else if (exams.length === 1) title = tone === 'red' ? 'Heute Klausur' : 'Morgen Klausur';
  else if (exams.length) title = `${exams.length} Klausuren ${tone === 'red' ? 'heute' : 'morgen'}`;
  else if (urgent.length === 1) title = `Dringend: ${whenText(urgent[0].date, m)}`;
  else title = tone === 'red' ? `${urgentText} heute` : urgentText;
  if (todos.length && exams.length) title += ` · ${plural(exams.length, 'Klausur', 'Klausuren')}`;
  if (urgent.length && (todos.length || exams.length)) title += ` · ${urgentText}`;

  const events = [...exams, ...urgent];
  const rows = [
    ...events.map((x) => ({ kind: 'event', x })),
    ...todos.map((x) => ({ kind: 'todo', x }))
  ];
  const shown = rows.slice(0, BANNER_LIMIT);
  const more = rows.length - shown.length;
  const target = bannerTarget(todos, events, m);

  return `
    <section class="hm-banner ${tone}" aria-label="${tone === 'red' ? 'Heute fällig' : 'Bald fällig'}">
      <a class="hm-banner-head" href="${target}">
        <span class="hm-banner-ico" aria-hidden="true">${ic(tone === 'red' ? 'alert-triangle' : 'clock', 18)}</span>
        <span class="hm-banner-title">${esc(title)}</span>
        ${ic('chevron-right', 16, 'hm-dl-chev')}
      </a>
      <div class="hm-dl-list">
        ${shown.map((r) => (r.kind === 'event' ? eventDueRowHtml(r.x, m) : todoDueRowHtml(r.x, m))).join('')}
      </div>
      ${more > 0 ? `<a class="hm-banner-more" href="${rows[BANNER_LIMIT].kind === 'event' ? bannerTarget([], [rows[BANNER_LIMIT].x], m) : target}">${esc(`+${more} weitere`)}</a>` : ''}
    </section>`;
}

function examCountdownHtml(m) {
  const soon = m.deadlines.soon;
  if (!soon.length) return '';
  const shown = soon.slice(0, BANNER_LIMIT);
  return `
    <div class="hm-countdown">
      ${shown.map((x) => {
    const days = daysBetween(m.today, x.date);
    return `
        <a class="hm-cd-row" href="${href('calendar', { date: x.date })}" data-cat="exam">
          <span class="hm-cd-days num"><b>${esc(String(days))}</b><span>${days === 1 ? 'Tag' : 'Tage'}</span></span>
          <span class="hm-cd-main">
            <span class="hm-cd-title">${esc(examLabel(x.title))}</span>
            <span class="hm-cd-meta">${esc([`${weekdayShort(x.date)}, ${fmtDate(x.date, 'short')}`, x.start ? `${x.start} Uhr` : ''].filter(Boolean).join(' · '))}</span>
          </span>
          ${ic('chevron-right', 16, 'hm-dl-chev')}
        </a>`;
  }).join('')}
      ${soon.length > shown.length ? `<a class="hm-banner-more" href="${href('calendar', { date: soon[shown.length].date })}">${esc(`+${soon.length - shown.length} weitere Klausuren`)}</a>` : ''}
    </div>`;
}

function deadlinesHtml(m) {
  const html = [
    bannerHtml('red', m.deadlines.red, m),
    bannerHtml('yellow', m.deadlines.yellow, m),
    examCountdownHtml(m)
  ].join('');
  return html.trim() ? `<div class="hm-deadlines">${html}</div>` : '';
}

// ---------- Templates: Termine heute ----------

function inText(min) {
  if (min < 1) return 'gleich';
  return `in ${fmtDuration(min)}`;
}

function endLabel(ev) {
  return ev.eMin >= 1440 ? '24:00' : minToTime(ev.eMin);
}

function todaySummary(m) {
  const evs = m.todayEvents;
  if (!evs.length) return { title: 'Heute keine Termine', sub: '' };
  const title = `${plural(evs.length, 'Termin', 'Termine')} heute`;
  const timed = evs.filter((e) => !e.allDay);
  const nextEv = timed.find((e) => e.status === 'next');
  const nowEv = timed.find((e) => e.status === 'now');
  let sub = '';
  if (nextEv) sub = `nächster: ${nextEv.title} ${nextEv.start} (${inText(nextEv.sMin - m.nowMin)})`;
  else if (nowEv) sub = `jetzt: ${nowEv.title} bis ${endLabel(nowEv)}`;
  else if (timed.length) sub = timed.length === evs.length ? 'alle vorbei' : 'nur noch ganztägige';
  else sub = 'alle ganztägig';
  return { title, sub };
}

function timelineHtml(m) {
  const timed = m.todayEvents.filter((e) => !e.allDay);
  if (!timed.length) return '';
  const minS = Math.min(...timed.map((e) => e.sMin));
  const maxE = Math.max(...timed.map((e) => e.eMin));
  const fromH = Math.max(0, Math.min(8, Math.floor(minS / 60)));
  const toH = Math.min(24, Math.max(20, Math.ceil(maxE / 60)));
  const range = (toH - fromH) * 60;
  const pos = (min) => Math.max(0, Math.min(100, ((min - fromH * 60) / range) * 100));
  const segs = timed.map((e) => {
    const left = pos(e.sMin);
    const width = Math.max(1.5, pos(e.eMin) - left);
    return `<span class="hm-tl-seg${e.status === 'past' ? ' past' : ''}" data-cat="${esc(e.cat)}" style="left:${left.toFixed(2)}%;width:${width.toFixed(2)}%"></span>`;
  }).join('');
  const showNow = m.nowMin >= fromH * 60 && m.nowMin <= toH * 60;
  return `
    <div class="hm-tl" aria-hidden="true">
      <div class="hm-tl-track">
        ${segs}
        ${showNow ? `<span class="hm-tl-now" style="left:${pos(m.nowMin).toFixed(2)}%"></span>` : ''}
      </div>
      <div class="hm-tl-scale num"><span>${esc(minToTime(fromH * 60))}</span><span>${esc(toH >= 24 ? '24:00' : minToTime(toH * 60))}</span></div>
    </div>`;
}

function eventRowHtml(ev, m) {
  let time;
  if (ev.allDay) time = '<span class="hm-ev-start">ganztg.</span>';
  else if (ev.endsToday) time = `<span class="hm-ev-start num">bis ${esc(ev.end || endLabel(ev))}</span>`;
  else time = `<span class="hm-ev-start num">${esc(ev.start)}</span>`;
  const sub = [ev.note, ev.location].filter(Boolean).join(' · ');
  return `
    <a class="hm-ev ${esc(ev.status)}" data-cat="${esc(ev.cat)}" href="${href('calendar', { date: m.today })}">
      <span class="hm-ev-time">${time}</span>
      <span class="hm-ev-bar" aria-hidden="true"></span>
      <span class="hm-ev-main">
        <span class="hm-ev-title">${esc(ev.title)}</span>
        ${sub ? `<span class="hm-ev-sub">${esc(sub)}</span>` : ''}
      </span>
      ${ev.status === 'now' ? '<span class="badge accent hm-now">jetzt</span>' : ''}
    </a>`;
}

function tomorrowLineHtml(m) {
  const evs = m.tomorrowEvents;
  if (!evs.length) return '';
  const firstTimed = evs.find((e) => !e.allDay && !e.endsToday);
  const text = [
    `Morgen: ${plural(evs.length, 'Termin', 'Termine')}`,
    firstTimed ? `ab ${firstTimed.start} ${firstTimed.title}` : evs[0].title
  ].join(' · ');
  return `
    <a class="hm-tomorrow" href="${href('calendar', { date: m.tomorrow })}">
      ${ic('calendar', 15)}<span class="ellipsis">${esc(text)}</span>
    </a>`;
}

function todayHtml(m) {
  const sum = todaySummary(m);
  const evs = m.todayEvents;
  let shown = evs;
  let more = 0;
  if (evs.length > EVENT_LIMIT) {
    const open = evs.filter((e) => e.status !== 'past');
    shown = (open.length ? open : evs).slice(0, EVENT_LIMIT);
    more = evs.length - shown.length;
  }
  return `
    <section class="hm-today card">
      <a class="hm-today-head" href="${href('calendar', { date: m.today })}">
        <span class="hm-today-ico" aria-hidden="true">${ic(evs.length ? 'calendar' : 'calendar-check', 19)}</span>
        <span class="hm-today-text">
          <span class="hm-today-title">${esc(sum.title)}</span>
          ${sum.sub ? `<span class="hm-today-sub">${esc(sum.sub)}</span>` : ''}
        </span>
        ${ic('chevron-right', 18, 'hm-dl-chev')}
      </a>
      ${evs.length ? `
        ${timelineHtml(m)}
        <div class="hm-evs">${shown.map((e) => eventRowHtml(e, m)).join('')}</div>
        ${more > 0 ? `<a class="hm-today-more" href="${href('calendar', { date: m.today })}">${esc(`+${more} weitere`)}</a>` : ''}` : ''}
      ${tomorrowLineHtml(m)}
    </section>`;
}

// ---------- Templates: Ernährung ----------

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
    size: 108,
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

// ---------- Templates: Training ----------

function weekDotsHtml(m) {
  return `
    <div class="hm-week" role="list" aria-label="Trainingstage diese Woche">
      ${m.weekDays.map((d) => {
    const done = m.trainedDays.has(d);
    const isToday = d === m.today;
    const future = d > m.today;
    const planned = !done && m.plannedDays.has(d);
    const cls = ['hm-day', done ? 'done' : '', isToday ? 'today' : '', future ? 'future' : '', planned ? 'planned' : ''].filter(Boolean).join(' ');
    let state = done ? 'trainiert' : (future ? 'kommt noch' : 'kein Training');
    if (planned) state = future || isToday ? 'geplant' : 'geplant, ausgelassen';
    return `
          <div class="${cls}" role="listitem" aria-label="${esc(`${weekdayShort(d)}: ${state}`)}">
            <span class="hm-day-dot">${done ? ic('check', 14) : ''}</span>
            <span class="hm-day-label">${esc(weekdayShort(d))}</span>
          </div>`;
  }).join('')}
    </div>`;
}

function nextTrainingHtml(m) {
  const nx = m.next;
  if (!nx) {
    const hasPlans = m.hasPlans;
    return `
      <div class="hm-next">
        <div class="hm-next-kicker">Nächstes Training</div>
        <div class="hm-next-title">${hasPlans ? 'Kein Plan aktiv' : 'Noch kein Plan'}</div>
        <div class="hm-next-sub">${hasPlans ? 'Wähle im Training einen aktiven Plan.' : 'Leg im Training einen Plan an – 3× pro Woche reicht.'}</div>
      </div>`;
  }
  const isToday = nx.date === m.today;
  const kicker = isToday ? 'Heute' : 'Nächstes Training';
  const title = isToday ? nx.name : `${dayLabel(nx.date, m.today)} – ${nx.name}`;
  return `
    <div class="hm-next${isToday ? ' today' : ''}">
      <div class="hm-next-kicker">${esc(kicker)}</div>
      <div class="hm-next-title ellipsis">${esc(title)}</div>
      ${nx.planName ? `<div class="hm-next-sub ellipsis">${esc(nx.planName)}</div>` : ''}
    </div>`;
}

function trainingHtml(m) {
  const reached = m.weekCount >= m.trainingGoal;
  const last = m.lastWorkout;
  let lastHtml = '';
  if (last) {
    const exCount = Array.isArray(last.exercises) ? last.exercises.length : 0;
    const dur = n(last.startedAt) && n(last.endedAt) > n(last.startedAt)
      ? Math.round((n(last.endedAt) - n(last.startedAt)) / 60000)
      : null;
    const meta = [
      relativeDay(last.date, m.today),
      exCount ? plural(exCount, 'Übung', 'Übungen') : '',
      dur ? fmtDuration(dur) : ''
    ].filter(Boolean).join(' · ');
    lastHtml = `
      <a class="hm-last" href="${href('training', { workout: last.id })}">
        <span class="li-icon">${ic('history', 18)}</span>
        <span class="li-main">
          <span class="li-title">${esc(last.name || 'Workout')}</span>
          <span class="li-sub">${esc(`Zuletzt · ${meta}`)}</span>
        </span>
        <span class="li-end">${ic('chevron-right', 18)}</span>
      </a>`;
  }

  let btn;
  if (m.running) btn = `<a class="btn block hm-train-btn" href="${href('training', { workout: m.running.id })}">${ic('play', 18)}Workout fortsetzen</a>`;
  else if (!m.next || m.next.date === m.today) btn = `<a class="btn primary block hm-train-btn" href="${href('training', { start: 1 })}">${ic('dumbbell', 18)}Training starten</a>`;
  else btn = '';

  return `
    <section class="section">
      <div class="section-head">
        <h2 class="section-title">Training</h2>
        <a href="${href('training')}">Übersicht${ic('chevron-right', 16)}</a>
      </div>
      <div class="card pad hm-train">
        <div class="hm-train-head">
          ${nextTrainingHtml(m)}
          <div class="hm-week-count${reached ? ' reached' : ''}">
            <span class="hm-wc-val num">${esc(fmt.int(m.weekCount))}<span>/${esc(fmt.int(m.trainingGoal))}</span></span>
            <span class="hm-wc-label">${reached ? `${ic('trophy', 12)}Woche geschafft` : 'diese Woche'}</span>
          </div>
        </div>
        ${weekDotsHtml(m)}
        ${lastHtml ? `<div class="divider"></div>${lastHtml}` : ''}
        ${btn}
      </div>
    </section>`;
}

// ---------- Templates: Lernplan ----------

function studyRowHtml(x, title) {
  return `
    <div class="hm-study-row${x.done ? ' done' : ''}">
      <button type="button" class="check sm${x.done ? ' on' : ''}" data-act="study-toggle" data-id="${esc(x.id)}" aria-pressed="${x.done ? 'true' : 'false'}" aria-label="${esc(`${x.subject} ${x.done ? 'wieder öffnen' : 'abhaken'}`)}"></button>
      <span class="hm-study-main">
        <span class="hm-study-subject">${esc(title)}</span>
        ${x.note ? `<span class="hm-study-note">${esc(x.note)}</span>` : ''}
      </span>
    </div>`;
}

function studyHtml(m) {
  const items = m.study;
  if (!items.length) return '';
  const calHref = href('calendar', { view: 'study' });
  if (items.length === 1) {
    const x = items[0];
    return `
    <section class="section">
      <div class="card hm-study single${x.done ? ' done' : ''}">
        ${studyRowHtml(x, x.done ? `Gelernt: ${x.subject}` : `Heute lernen: ${x.subject}`)}
        <a class="hm-study-link" href="${calHref}" aria-label="Lernplan im Kalender öffnen">${ic('chevron-right', 16, 'hm-dl-chev')}</a>
      </div>
    </section>`;
  }
  const open = items.filter((x) => !x.done).length;
  return `
    <section class="section">
      <div class="card hm-study${open ? '' : ' done'}">
        <a class="hm-study-head" href="${calHref}">
          <span class="hm-study-ico" aria-hidden="true">${ic(open ? 'book-open' : 'circle-check', 18)}</span>
          <span class="hm-study-title">${esc(open ? `Heute lernen · ${open} offen` : 'Heute alles gelernt')}</span>
          ${ic('chevron-right', 16, 'hm-dl-chev')}
        </a>
        <div class="hm-study-list">
          ${items.map((x) => studyRowHtml(x, x.subject)).join('')}
        </div>
      </div>
    </section>`;
}

// ---------- Templates: To-dos ----------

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
        ${shown.map((t) => {
    const due = isValidISO(t.due) ? t.due : '';
    let dueTag = '';
    if (due) {
      const cls = due <= m.today ? 'danger' : (due === m.tomorrow ? 'warning' : '');
      const label = due < m.today ? 'überfällig' : dayLabel(due, m.today);
      dueTag = `<span class="hm-due ${cls}">${ic('flag', 11)}${esc(label)}</span>`;
    }
    return `
          <div class="list-item hm-todo">
            <button type="button" class="check" data-act="todo-done" data-id="${esc(t.id)}" aria-label="${esc(`„${firstLine(t.text) || 'To-do'}“ abhaken`)}"></button>
            <a class="li-main" href="${listHref}">
              <span class="li-title">${esc(firstLine(t.text) || 'Ohne Titel')}</span>
              ${dueTag ? `<span class="li-sub">${dueTag}</span>` : ''}
            </a>
            ${t.pinned ? `<span class="li-end hm-pin">${ic('pin', 15)}</span>` : ''}
          </div>`;
  }).join('')}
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

// ---------- Templates: Finanzen ----------

function financeHtml(m) {
  const f = m.finance;
  if (!f) return '';
  let compare = '';
  if (f.prevSame > 0) {
    const pct = Math.round(((f.spent - f.prevSame) / f.prevSame) * 100);
    const tone = pct > 5 ? 'up' : (pct < -5 ? 'down' : 'flat');
    const ico = tone === 'up' ? 'trending-up' : (tone === 'down' ? 'trending-down' : 'trending-flat');
    const word = pct === 0 ? 'gleich wie' : `${pct > 0 ? '+' : '−'}${fmt.int(Math.abs(pct))}${NBSP}% ggü.`;
    compare = `<span class="hm-fin-cmp ${tone}">${ic(ico, 14)}${esc(`${word} Vormonat bis heute`)}</span>`;
  } else if (f.spent > 0) {
    compare = `<span class="hm-fin-cmp flat">${esc('Im Vormonat bis heute keine Ausgaben')}</span>`;
  }
  const prev = f.prevTotal > 0 ? `Vormonat gesamt: ${euro(f.prevTotal)}` : 'Vormonat: keine Ausgaben';
  let budgetHtml = '';
  if (f.budget) {
    const over = f.budget.used > f.budget.total;
    budgetHtml = `
      <div class="hm-fin-budget">
        <div class="hm-fin-budget-head"><span>Budget</span><span class="num${over ? ' danger-text' : ''}">${esc(`${euro(f.budget.used)} / ${euro(f.budget.total)}`)}</span></div>
        ${progress({ value: f.budget.used, max: f.budget.total, color: over ? 'var(--danger)' : 'var(--accent)' }).replace('class="progress', 'class="progress thin')}
      </div>`;
  }
  return `
    <section class="section">
      <div class="section-head">
        <h2 class="section-title">Finanzen</h2>
        <a href="${href('finance')}">Öffnen${ic('chevron-right', 16)}</a>
      </div>
      <a class="card pad hm-fin" href="${href('finance')}" aria-label="Finanzen öffnen">
        <div class="hm-fin-top">
          <span class="hm-fin-ico" aria-hidden="true">${ic('wallet', 20)}</span>
          <div class="hm-fin-main">
            <div class="hm-fin-label">${esc(`Ausgaben im ${f.monthLabel}`)}</div>
            <div class="hm-fin-val num">${esc(euro(f.spent))}</div>
          </div>
        </div>
        ${compare ? `<div class="hm-fin-sub">${compare}</div>` : ''}
        <div class="hm-fin-prev">${esc(prev)}</div>
        ${budgetHtml}
      </a>
    </section>`;
}

// ---------- Templates: Rückblick ----------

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
    to: href('food', { tab: 'stats' }),
    label: 'Ø Kalorien',
    value: m.avgKcal !== null ? fmt.int(m.avgKcal) : '–',
    unit: m.avgKcal !== null ? 'kcal' : '',
    sub: kcalSub,
    ico: 'flame'
  })}
        ${tileHtml({
    to: href('food', { tab: 'stats' }),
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

function journalHtml() {
  const days = journalReminders();
  return days.length ? `<div class="jr-prompts">${days.map(journalPromptHtml).join('')}</div>` : '';
}

function pageHtml(m) {
  // Dringende Termine sind oben angeheftet, sonst steht die Übersicht von heute zuerst.
  const pinned = m.deadlines.red.urgent.length + m.deadlines.yellow.urgent.length > 0;
  const top = pinned ? [deadlinesHtml(m), todayHtml(m)] : [todayHtml(m), deadlinesHtml(m)];
  return `
    ${headerHtml(m)}
    <div class="view-body">
      ${journalHtml()}
      ${top.join('')}
      ${runningHtml(m)}
      ${onboardingHtml(m)}
      ${nutritionHtml(m)}
      ${trainingHtml(m)}
      ${studyHtml(m)}
      ${todosHtml(m)}
      ${financeHtml(m)}
      ${reviewHtml(m)}
    </div>`;
}

// ---------- View ----------

export default {
  id: 'home',
  title: 'Home',
  async mount(root) {
    let alive = true;
    let cal = null;
    let notesApi = null;
    let lastMinute = '';
    const pendingChecks = new Set();

    const render = () => {
      if (!alive) return;
      let model;
      try {
        model = buildModel(cal, notesApi);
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
        root.querySelectorAll(`.check[data-act="todo-done"][data-id="${CSS.escape(id)}"]`).forEach((btn) => btn.classList.add('on'));
      });
    };
    const scheduleRender = debounce(render, 120);

    // Kalender- und Notizen-Modul laden – mit Timeout, danach ggf. neu rendern.
    const calP = loadCalendarModule();
    const notesP = loadNotesModule();
    const both = Promise.all([calP, notesP]);
    const timeout = new Promise((resolve) => setTimeout(() => resolve(undefined), MODULE_TIMEOUT));
    const first = await Promise.race([both, timeout]);
    if (!alive) return () => {};
    if (first) {
      [cal, notesApi] = first;
    } else {
      calP.then((api) => { if (api && alive) { cal = api; scheduleRender(); } });
      notesP.then((api) => { if (api && alive) { notesApi = api; scheduleRender(); } });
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
      } else if (act === 'jr-open') {
        haptic();
        openJournalSheet(el.dataset.day);
      } else if (act === 'todo-done') {
        e.preventDefault();
        e.stopPropagation();
        const id = el.dataset.id;
        if (!id || pendingChecks.has(id)) return;
        pendingChecks.add(id);
        root.querySelectorAll(`.check[data-act="todo-done"][data-id="${CSS.escape(id)}"]`).forEach((b) => b.classList.add('on'));
        haptic();
        // Auch wenn die Ansicht inzwischen verlassen wurde: der Haken wurde gesetzt und wird gespeichert.
        setTimeout(() => {
          pendingChecks.delete(id);
          const updated = store.update('notes', id, { done: true, doneAt: Date.now() });
          if (!updated) { if (alive) scheduleRender(); return; }
          const title = firstLine(updated.text) || 'To-do';
          const list = store.get('noteLists', updated.list);
          const shopping = list && (list.id === 'l-shopping' || list.icon === 'cart');   // Einkauf: Lebensmittel kommen in den Vorrat
          (shopping ? import('../services/pantry.js').catch(() => null) : Promise.resolve(null)).then((m) => {
            const stocked = m ? m.afterCheck(id, true, { quiet: true }) : '';
            toast(stocked || `„${title}“ erledigt`, {
              actionText: 'Rückgängig',
              onAction: () => {
                store.update('notes', id, { done: false, doneAt: null });
                if (m) m.afterCheck(id, false);
              }
            });
          });
        }, CHECK_DELAY);
      } else if (act === 'study-toggle') {
        e.preventDefault();
        e.stopPropagation();
        const id = el.dataset.id;
        const cur = id ? store.get('studyPlan', id) : null;
        if (!cur) { scheduleRender(); return; }
        const done = !cur.done;
        el.classList.toggle('on', done);
        haptic();
        setTimeout(() => {
          const updated = store.update('studyPlan', id, { done });
          if (!updated) { if (alive) scheduleRender(); return; }
          if (done) {
            const subject = String(updated.subject ?? '').trim() || 'Lernen';
            toast(`${subject} erledigt`, {
              actionText: 'Rückgängig',
              onAction: () => store.update('studyPlan', id, { done: false })
            });
          }
        }, done ? CHECK_DELAY : 0);
      }
    }));

    // Uhrzeit-abhängige Teile (Begrüßung, „nächster Termin in …“, Workout-Dauer, Tageswechsel) aktuell halten.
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
