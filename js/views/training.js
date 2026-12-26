// Training: Übersicht mit Wochenplan (wann) und Trainingsplan (was), aktives Workout, Workout-Detail,
// Übungs-Fortschritt, eigene Trainingspläne und Körpergewicht.
// Unteransichten laufen über Hash-Parameter
// (#training?workout=…, ?exercise=…, ?plan=…[&day=…], ?view=exercises|bodyweight|history|plans|steps,
//  ?view=calendar[&mode=year][&m=YYYY-MM] = trainierte Tage in Monat/Jahr).
// #training?start=1 öffnet direkt „Was trainierst du heute?“, #training?view=plans&create=1 „Neuer Plan“.

import { store } from '../core/store.js';
import { esc, h, on, openSheet, confirmDialog, toast, formSheet, actionSheet, navigate, buildHash, fmt, debounce, haptic } from '../core/ui.js';
import { setupReorder } from '../core/reorder.js';
import { icon } from '../core/icons.js';
import { line } from '../core/charts.js';
import {
  todayISO, addDays, addMonths, startOfWeek, startOfMonth, endOfMonth, rangeDays,
  weekdayShort, weekdayLong, fmtDate, daysBetween, fmtDuration, isValidISO, isoWeek,
  parseISO, weekdayIndexMon, isoFromTs, WEEKDAYS_SHORT_MON, WEEKDAYS_LONG
} from '../core/date.js';
import { assignPlanDays } from '../core/plandays.js';
import { monthGridHtml, yearGridHtml } from '../components/yeargrid.js';
import {
  MUSCLES, EQUIPMENT, TYPE_LABELS, UNIT_LABELS, LEVEL_LABELS, SPLIT_TEMPLATES,
  findExercise, searchExercises, suggestProgression, parseRepRange, estimateStartWeight, buildExerciseHistory
} from '../data/exercises.js';
import { bodyMap, bodyMapLegend, regionsText } from '../components/bodymap.js';
import { exerciseAnimation } from '../components/exanim.js';
import { stepsCardHtml, openStepsImport, mountSteps } from './steps.js';

const NBSP = ' ';
const SAVE_DELAY = 400;
const MAX_WEIGHT = 1000;
const MAX_REPS = 100000;
const DEFAULT_SETS = 3;
const MAX_PLAN_SETS = 10;
const HISTORY_PREVIEW = 5;
const CHART_SESSIONS = 30;
const EX_HISTORY_STEP = 15;
const BW_MIN = 20;
const BW_MAX = 400;
const SHEET_CLASS = 'v-training tr-sheet';
const SPARK_SESSIONS = 12;
const MAX_PLAN_DAYS = 7;
const MAX_DAY_EXERCISES = 15;
const MAX_WORKOUT_EVENT_MS = 12 * 3600 * 1000;
const QUICK_WORKOUT_MS = 3600 * 1000; // „Als erledigt eintragen“: 1 Stunde bis jetzt

// Modul-Zustand, der Routenwechsel überdauert
let pendingSummaryId = null;
let bwRange = '3m';
let weekTab = 0;                // 0 = diese Woche, 1 = nächste Woche
const libState = { q: '', muscle: 'Alle' };

// ---------------------------------------------------------------------------
// Kleine Helfer
// ---------------------------------------------------------------------------

const num = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const isNum = (v) => v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v));
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const round2 = (n) => Math.round(n * 100) / 100;
const round1 = (n) => Math.round(n * 10) / 10;
const pad2 = (n) => String(n).padStart(2, '0');

function plural(n, one, many) {
  return `${fmt.int(n)}${NBSP}${n === 1 ? one : many}`;
}

function inputVal(v) {
  return isNum(v) ? String(Number(v)).replace('.', ',') : '';
}

function kgText(v, digits = 2) {
  return `${fmt.num(v, digits)}${NBSP}kg`;
}

function volText(v) {
  return `${fmt.int(v)}${NBSP}kg`;
}

function href(params) {
  return buildHash('training', params);
}

function timeOf(ms) {
  const d = new Date(num(ms));
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

/** Relatives Datum für Listen: Heute, Gestern, vor 3 Tagen, 12. Dez., 03.11.2025 */
function relDay(iso) {
  if (!isValidISO(iso)) return '';
  const today = todayISO();
  const diff = daysBetween(iso, today);
  if (diff === 0) return 'Heute';
  if (diff === 1) return 'Gestern';
  if (diff > 1 && diff < 7) return `vor ${diff} Tagen`;
  return iso.slice(0, 4) === today.slice(0, 4) ? fmtDate(iso, 'medium') : fmtDate(iso, 'numeric');
}

/** Für Fließtext: 'heute', 'gestern', 'vor 3 Tagen', 'am 12. Dez.' */
function relAgo(iso) {
  if (!isValidISO(iso)) return '';
  const diff = daysBetween(iso, todayISO());
  if (diff === 0) return 'heute';
  if (diff === 1) return 'gestern';
  if (diff > 1 && diff < 60) return `vor ${diff} Tagen`;
  return `am ${relDay(iso)}`;
}

/** ISO-Wochentag 1 = Mo … 7 = So */
function isoWeekday(iso) {
  return weekdayIndexMon(iso) + 1;
}

function byRecent(a, b) {
  return String(b.date || '').localeCompare(String(a.date || '')) || num(b.startedAt) - num(a.startedAt);
}

function isBefore(a, ref) {
  return String(a.date) < String(ref.date) || (a.date === ref.date && num(a.startedAt) < num(ref.startedAt));
}

function vibrate(pattern) {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') navigator.vibrate(pattern);
  } catch (e) { /* nicht unterstützt */ }
}

function workoutMinutes(w) {
  // Ohne gültigen Start (z. B. unvollständig importierte Daten) keine absurde Dauer anzeigen
  if (!(num(w.startedAt) > 0)) return 0;
  const end = w.endedAt ? num(w.endedAt) : Date.now();
  return Math.max(0, (end - num(w.startedAt)) / 60000);
}

function defaultWorkoutName() {
  const hr = new Date().getHours();
  if (hr < 11) return 'Morgen-Training';
  if (hr < 14) return 'Mittags-Training';
  if (hr < 18) return 'Nachmittags-Training';
  return 'Abend-Training';
}

function cleanName(s, max = 60) {
  return String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
}

// ---------------------------------------------------------------------------
// Übungen (Bibliothek + eigene)
// ---------------------------------------------------------------------------

function customToDef(c) {
  const type = ['weight', 'bodyweight', 'cardio'].includes(c.type) ? c.type : 'weight';
  return {
    id: c.id,
    name: c.name || 'Eigene Übung',
    muscle: c.muscle || 'Ganzkörper',
    secondary: [],
    equipment: c.equipment || (type === 'cardio' ? 'Cardio-Gerät' : type === 'bodyweight' ? 'Körpergewicht' : 'Maschine'),
    type,
    level: 'anfaenger',
    repRange: type === 'cardio' ? '10-30' : '8-12',
    unit: type === 'cardio' ? 'min' : 'reps',
    aliases: [],
    tips: [],
    mistakes: [],
    startHint: '',
    custom: true
  };
}

function customDefs() {
  return store.all('customExercises').filter((c) => c && c.name).map(customToDef);
}

/** Übungsdefinition aus Bibliothek oder eigenen Übungen; nie null. */
function getDef(id, fallbackName = '') {
  const lib = findExercise(id);
  if (lib) return lib;
  const c = id ? store.get('customExercises', id) : null;
  if (c) return customToDef(c);
  return {
    id,
    name: fallbackName || 'Unbekannte Übung',
    muscle: '',
    secondary: [],
    equipment: '',
    type: 'weight',
    level: '',
    repRange: '8-12',
    unit: 'reps',
    aliases: [],
    tips: [],
    mistakes: [],
    startHint: '',
    missing: true
  };
}

/**
 * Eingabe für Körperkarte/Animation. Eigene Übungen bekommen ein sauberes Objekt ohne das
 * Text-Feld `secondary` (das würde sonst als Regionen-Liste gelesen).
 */
function motionInput(def) {
  if (def && !def.custom && !def.missing && findExercise(def.id)) return findExercise(def.id);
  return {
    id: def && def.id ? String(def.id) : '',
    name: (def && def.name) || '',
    muscle: (def && def.muscle) || '',
    equipment: (def && def.equipment) || '',
    type: (def && def.type) || 'weight',
    custom: true
  };
}

const unitOf = (def) => def.unit || (def.type === 'cardio' ? 'min' : 'reps');
const usesWeight = (def) => def.type !== 'cardio';
const weightHead = (def) => (def.assisted ? 'Hilfe' : def.type === 'bodyweight' ? '+kg' : 'kg');
const repsHead = (def) => UNIT_LABELS[unitOf(def)] || 'Wdh.';

function unitSuffix(def) {
  const u = unitOf(def);
  return u === 'reps' ? '' : `${NBSP}${UNIT_LABELS[u]}`;
}

/** Wert für ein nicht eingetragenes Gewicht: leer, wenn die Übung eins (oder Hilfe) braucht, sonst 0 (Körpergewicht, Cardio). */
function emptyWeight(def) {
  return def.type === 'weight' || def.assisted ? null : 0;
}

/** false, wenn zu diesen Sätzen gar kein Gewicht bekannt ist (ohne Verlauf als erledigt eingetragen). */
function knowsLoad(sets) {
  return sets.some((s) => isNum(s.weight));
}

function rangeText(range) {
  return String(range || '').replace('-', '–');
}

// ---------------------------------------------------------------------------
// Sätze, Statistiken, Verlauf
// ---------------------------------------------------------------------------

function workSets(ex) {
  return (Array.isArray(ex && ex.sets) ? ex.sets : []).filter((s) => s && num(s.reps) > 0 && s.done !== false);
}

function newWorkoutExercise(def, nSets = DEFAULT_SETS, repRange = '', done = false) {
  const count = clamp(Math.round(num(nSets)) || DEFAULT_SETS, 1, MAX_PLAN_SETS);
  return {
    uid: store.uid(),
    exerciseId: def.id,
    name: def.name,
    note: '',
    repRange: repRange || def.repRange || '',
    sets: Array.from({ length: count }, () => ({ weight: null, reps: null, done }))
  };
}

/** Kurzer Text eines Satzes: '40 × 10', '12', '45 s' */
function setShort(s, def) {
  const w = num(s.weight);
  const r = fmt.int(num(s.reps));
  if (usesWeight(def) && w > 0) return `${fmt.num(w, 2)} × ${r}${unitSuffix(def)}`;
  return `${r}${unitSuffix(def)}`;
}

/** Langer Text eines Satzes: '40 kg × 10', '10 Wdh.', '45 s' */
function setLong(s, def) {
  const w = num(s.weight);
  const r = fmt.int(num(s.reps));
  const u = unitOf(def) === 'reps' ? `${NBSP}Wdh.` : unitSuffix(def);
  if (usesWeight(def) && w > 0) return `${kgText(w)}${def.assisted ? ' Hilfe' : ''} × ${r}${unitOf(def) === 'reps' ? '' : unitSuffix(def)}`;
  return `${r}${u}`;
}

/** 'Letztes Mal'-Zusammenfassung: '3 × 10 · 40 kg', '10 / 10 / 8 · 40 kg', '40 kg × 10, 45 kg × 8' */
function setsSummary(sets, def) {
  if (!sets.length) return '';
  const showW = usesWeight(def);
  const ws = sets.map((s) => num(s.weight));
  const rs = sets.map((s) => num(s.reps));
  const sameW = ws.every((w) => w === ws[0]);
  const sameR = rs.every((r) => r === rs[0]);
  const suffix = unitSuffix(def);
  if (sameW || !showW) {
    const reps = sameR ? `${sets.length} × ${fmt.int(rs[0])}${suffix}` : `${rs.map((r) => fmt.int(r)).join(' / ')}${suffix}`;
    const w = showW && ws[0] > 0 ? `${kgText(ws[0])}${def.assisted ? ' Hilfe' : ''}` : '';
    return w ? `${reps} · ${w}` : reps;
  }
  return sets.map((s) => setLong(s, def)).join(', ');
}

function epley(w, r) {
  if (w <= 0 || r <= 0) return 0;
  return r === 1 ? w : w * (1 + r / 30);
}

function setsStats(sets) {
  let maxW = 0;
  let minW = Infinity;
  let maxReps = 0;
  let totalReps = 0;
  let vol = 0;
  let e1rm = 0;
  let heavy = null;
  let repsSet = null;
  let e1rmSet = null;
  sets.forEach((s) => {
    const w = Math.max(0, num(s.weight));
    const r = Math.max(0, num(s.reps));
    if (r <= 0) return;
    if (!heavy || w > num(heavy.weight) || (w === num(heavy.weight) && r > num(heavy.reps))) heavy = s;
    if (!repsSet || r > num(repsSet.reps) || (r === num(repsSet.reps) && w > num(repsSet.weight))) repsSet = s;
    maxW = Math.max(maxW, w);
    if (isNum(s.weight)) minW = Math.min(minW, w);
    maxReps = Math.max(maxReps, r);
    totalReps += r;
    vol += w * r;
    const e = epley(w, r);
    if (e > e1rm) { e1rm = e; e1rmSet = s; }
  });
  return { maxW, minW: minW === Infinity ? 0 : minW, maxReps, totalReps, vol, e1rm, heavy, repsSet, e1rmSet, count: sets.length };
}

/** Bewertungsart einer Übung: 'weight' | 'reps' | 'assisted' | 'time' */
function kindFor(def, sets) {
  if (unitOf(def) !== 'reps') return 'time';
  if (def.assisted) return 'assisted';
  if (def.type === 'cardio') return 'time';
  if (sets.length && sets.every((s) => num(s.weight) <= 0)) return 'reps';
  return 'weight';
}

/** Trainingsvolumen eines Workouts (nur Wiederholungsübungen mit Last). */
function workoutStats(w) {
  let sets = 0;
  let vol = 0;
  let exCount = 0;
  (w.exercises || []).forEach((ex) => {
    const ws = workSets(ex);
    if (!ws.length) return;
    exCount++;
    sets += ws.length;
    const def = getDef(ex.exerciseId, ex.name);
    if (unitOf(def) === 'reps' && !def.assisted) vol += setsStats(ws).vol;
  });
  return { sets, vol, exCount, minutes: workoutMinutes(w) };
}

function finishedWorkouts() {
  return store.where('workouts', (w) => Boolean(w.endedAt)).sort(byRecent);
}

/** Abgeschlossene Workouts im Zeitraum (inkl.), neueste zuerst. */
function trainedBetween(from, to) {
  return store.between('workouts', from, to).filter((w) => Boolean(w.endedAt)).sort(byRecent);
}

function runningWorkout() {
  return store.where('workouts', (w) => !w.endedAt).sort((a, b) => num(b.startedAt) - num(a.startedAt))[0] || null;
}

/**
 * exerciseId → [{ workout, sets }] (neueste Einheit zuerst).
 * exclude: Workout-ID überspringen; before: nur Workouts vor diesem Workout.
 */
function historyIndex({ exclude = null, before = null } = {}) {
  const map = new Map();
  finishedWorkouts().forEach((w) => {
    if (exclude && w.id === exclude) return;
    if (before && (w.id === before.id || !isBefore(w, before))) return;
    (w.exercises || []).forEach((ex) => {
      if (!ex || !ex.exerciseId) return;
      const sets = workSets(ex);
      if (!sets.length) return;
      let arr = map.get(ex.exerciseId);
      if (!arr) {
        arr = [];
        map.set(ex.exerciseId, arr);
      }
      const last = arr[arr.length - 1];
      if (last && last.workout.id === w.id) last.sets.push(...sets);
      else arr.push({ workout: w, sets: sets.slice(), name: ex.name });
    });
  });
  return map;
}

/** Neue Rekorde eines abgeschlossenen Workouts im Vergleich zu allen früheren. */
function workoutRecords(w) {
  const hist = historyIndex({ before: w });
  const grouped = new Map();
  (w.exercises || []).forEach((ex) => {
    const sets = workSets(ex);
    if (!sets.length || !ex.exerciseId) return;
    if (!grouped.has(ex.exerciseId)) grouped.set(ex.exerciseId, { name: ex.name, sets: [] });
    grouped.get(ex.exerciseId).sets.push(...sets);
  });
  const records = [];
  let firsts = 0;
  grouped.forEach((g, id) => {
    const def = getDef(id, g.name);
    const prior = hist.get(id);
    if (!prior || !prior.length) {
      firsts++;
      return;
    }
    const priorSets = prior.flatMap((p) => p.sets);
    const ps = setsStats(priorSets);
    const cs = setsStats(g.sets);
    const kind = kindFor(def, priorSets.concat(g.sets));
    const items = [];
    if (kind === 'weight') {
      const bestVol = Math.max(...prior.map((p) => setsStats(p.sets).vol));
      if (cs.maxW > ps.maxW) items.push({ label: 'Höchstgewicht', value: kgText(cs.maxW) });
      if (cs.e1rm > ps.e1rm + 0.05) items.push({ label: 'Geschätztes 1RM', value: kgText(cs.e1rm, 1) });
      if (cs.vol > bestVol + 0.05) items.push({ label: 'Volumen', value: volText(cs.vol) });
    } else if (kind === 'reps') {
      const bestTotal = Math.max(...prior.map((p) => setsStats(p.sets).totalReps));
      if (cs.maxReps > ps.maxReps) items.push({ label: 'Meiste Wdh.', value: `${fmt.int(cs.maxReps)}${NBSP}Wdh.` });
      if (cs.totalReps > bestTotal) items.push({ label: 'Wdh. gesamt', value: fmt.int(cs.totalReps) });
    } else if (kind === 'assisted') {
      if (cs.maxReps > ps.maxReps) items.push({ label: 'Meiste Wdh.', value: `${fmt.int(cs.maxReps)}${NBSP}Wdh.` });
      if (knowsLoad(g.sets) && cs.minW < ps.minW) items.push({ label: 'Wenigste Hilfe', value: kgText(cs.minW) });
    } else if (cs.maxReps > ps.maxReps) {
      items.push({ label: 'Längster Satz', value: `${fmt.int(cs.maxReps)}${unitSuffix(def)}` });
    }
    if (items.length) records.push({ exerciseId: id, name: def.missing ? g.name : def.name, items });
  });
  return { records, firsts };
}

// ---------------------------------------------------------------------------
// „Als erledigt eintragen“: Sätze aus dem Verlauf übernehmen
// ---------------------------------------------------------------------------

/** Sätze einer Übung aus ihrer letzten Einheit; nth: wievieltes Vorkommen im selben Workout. */
function lastSets(sessions, exerciseId, nth = 0) {
  if (!sessions || !sessions.length) return [];
  const own = (sessions[0].workout.exercises || [])
    .filter((ex) => ex && ex.exerciseId === exerciseId).map(workSets).filter((sets) => sets.length);
  return own[nth] || own[own.length - 1] || [];
}

/**
 * Übungen komplett erledigt machen. Eingetragene Werte bleiben, fehlende kommen vom letzten Mal;
 * ohne Verlauf: Wdh. = unterer Zielwert, Gewicht bleibt leer.
 * keepRows: vorhandene Satz-Zeilen behalten (laufendes Workout), sonst so viele Sätze wie letztes Mal.
 * → { exercises, noWeight } (noWeight = Anzahl Übungen, denen ein Gewicht fehlt)
 */
function completeExercises(list, hist, { keepRows = false } = {}) {
  const seen = new Map();
  let noWeight = 0;
  const exercises = list.map((ex) => {
    const def = getDef(ex.exerciseId, ex.name);
    const nth = seen.get(ex.exerciseId) || 0;
    seen.set(ex.exerciseId, nth + 1);
    const last = lastSets(hist.get(ex.exerciseId), ex.exerciseId, nth);
    const empty = { weight: emptyWeight(def), reps: Math.max(1, parseRepRange(ex.repRange || def.repRange).lo) };
    const rows = keepRows || !last.length ? ex.sets : last;
    const sets = rows.map((s, i) => {
      const prev = last[i] || last[last.length - 1] || empty;
      const weight = [s.weight, prev.weight, empty.weight].find(isNum);
      return {
        weight: weight === undefined ? null : Number(weight),
        reps: Math.round(num(s.reps) > 0 ? num(s.reps) : num(prev.reps)),
        done: true
      };
    });
    const needsLoad = def.type === 'weight' && !def.assisted;
    if (sets.length && (sets.some((s) => s.weight === null) || (needsLoad && sets.every((s) => s.weight <= 0)))) noWeight++;
    return { ...ex, sets };
  }).filter((ex) => ex.sets.length);
  return { exercises, noWeight };
}

/** Zeiten dafür: Ende jetzt, Dauer 1 h. Das Datum folgt dem Start, damit es kurz nach Mitternacht passt. */
function quickTimes(now = Date.now()) {
  const startedAt = now - QUICK_WORKOUT_MS;
  return { date: isoFromTs(startedAt), startedAt, endedAt: now };
}

// ---------------------------------------------------------------------------
// Pausen-Timer (modulweit, läuft auch beim Tab-Wechsel weiter)
// ---------------------------------------------------------------------------

const rest = { endAt: 0, total: 0, timeout: null, subs: new Set() };
let audioCtx = null;

function restRemaining() {
  return rest.endAt ? Math.max(0, rest.endAt - Date.now()) : 0;
}

function restEmit(type) {
  rest.subs.forEach((cb) => {
    try { cb(type); } catch (e) { setTimeout(() => { throw e; }, 0); }
  });
}

function scheduleRest() {
  clearTimeout(rest.timeout);
  if (!rest.endAt) return;
  rest.timeout = setTimeout(checkRest, restRemaining() + 30);
}

function checkRest() {
  if (!rest.endAt) return;
  if (restRemaining() > 0) {
    scheduleRest();
    return;
  }
  rest.endAt = 0;
  clearTimeout(rest.timeout);
  vibrate([220, 120, 220]);
  beep();
  toast('Pause vorbei – auf zum nächsten Satz!', { type: 'success', duration: 4000 });
  restEmit('done');
}

function startRest(sec) {
  const s = clamp(Math.round(num(sec)) || 90, 5, 1800);
  rest.total = s;
  rest.endAt = Date.now() + s * 1000;
  scheduleRest();
  restEmit('start');
}

function adjustRest(delta) {
  if (!rest.endAt) return;
  rest.endAt += delta * 1000;
  rest.total = Math.max(1, rest.total + delta);
  if (restRemaining() <= 0) {
    stopRest();
    return;
  }
  scheduleRest();
  restEmit('adjust');
}

function stopRest() {
  clearTimeout(rest.timeout);
  rest.endAt = 0;
  restEmit('stop');
}

/** Audio muss auf iOS durch eine Nutzergeste freigeschaltet werden. */
function primeAudio() {
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    if (!audioCtx) audioCtx = new AC();
    if (audioCtx.state !== 'running') {
      const p = audioCtx.resume();
      // Abgelehntes resume() darf keinen globalen Fehler-Toast (unhandledrejection) auslösen.
      if (p && typeof p.catch === 'function') p.catch(() => {});
    }
  } catch (e) { /* kein Audio */ }
}

function beep() {
  if (!audioCtx) return;
  try {
    // iOS setzt den Kontext nach Hintergrund/Anruf auf 'interrupted'/'suspended' – Fortsetzen versuchen.
    if (audioCtx.state !== 'running') {
      const p = audioCtx.resume();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    }
    const t0 = audioCtx.currentTime;
    [0, 0.2].forEach((off) => {
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'sine';
      osc.frequency.value = 880;
      gain.gain.setValueAtTime(0.0001, t0 + off);
      gain.gain.exponentialRampToValueAtTime(0.22, t0 + off + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + off + 0.16);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start(t0 + off);
      osc.stop(t0 + off + 0.18);
    });
  } catch (e) { /* ignorieren */ }
}

function restBarHTML() {
  return `
  <div class="tr-rest" data-ref="rest" role="timer" aria-label="Pausen-Timer">
    <div class="tr-rest-track"><div class="tr-rest-fill" data-ref="rest-fill"></div></div>
    <div class="tr-rest-row">
      <button type="button" class="tr-rest-btn" data-act="rest-minus" aria-label="15 Sekunden weniger">−15</button>
      <div class="tr-rest-mid">
        <span class="tr-rest-label">${icon('timer', { size: 14 })}Pause</span>
        <span class="tr-rest-time num" data-ref="rest-time">0:00</span>
      </div>
      <button type="button" class="tr-rest-btn" data-act="rest-plus" aria-label="15 Sekunden mehr">+15</button>
      <button type="button" class="btn sm tr-rest-skip" data-act="rest-skip">Überspringen</button>
    </div>
  </div>`;
}

// ---------------------------------------------------------------------------
// Workout-Sitzung: Speichern mit Debounce, ohne eigene Re-Renders auszulösen
// ---------------------------------------------------------------------------

function createSession(id) {
  const s = { w: store.get('workouts', id), selfWrite: false, disposed: false };
  const write = (patch) => {
    if (s.disposed || !s.w) return null;
    s.selfWrite = true;
    let res = null;
    try {
      res = store.update('workouts', s.w.id, patch);
    } finally {
      s.selfWrite = false;
    }
    if (res) s.w.updatedAt = res.updatedAt;
    return res;
  };
  const snapshot = () => ({ name: s.w.name, note: s.w.note || '', date: s.w.date, exercises: s.w.exercises });
  const later = debounce(() => write(snapshot()), SAVE_DELAY);
  s.saveSoon = () => later();
  s.saveNow = () => {
    later.cancel();
    return write(snapshot());
  };
  s.commit = (patch) => {
    later.cancel();
    Object.assign(s.w, patch);
    return write({ ...snapshot(), ...patch });
  };
  s.flush = () => later.flush();
  s.dispose = () => {
    later.cancel();
    s.disposed = true;
  };
  return s;
}

// ---------------------------------------------------------------------------
// Kalender-Einträge zu Workouts (events mit source:'workout')
// ---------------------------------------------------------------------------

function workoutEventTitle(w) {
  const name = cleanName(w && w.name) || 'Training';
  return /training|workout/i.test(name) ? name : `${name} – Training`;
}

/** Datum/Zeit-Felder eines abgeschlossenen Workouts für den Kalender. */
function workoutEventTimes(w) {
  const startMs = num(w.startedAt);
  const endMs = num(w.endedAt);
  const date = isValidISO(w.date) ? w.date : isoFromTs(startMs || endMs || Date.now());
  const sameDay = startMs > 0 && isoFromTs(startMs) === date;
  const start = sameDay ? timeOf(startMs) : '';
  let end = '';
  if (start && endMs > startMs && endMs - startMs <= MAX_WORKOUT_EVENT_MS && isoFromTs(endMs) === date) {
    end = timeOf(endMs);
    if (end <= start) end = '';
  }
  return { date, start, end, allDay: !start };
}

function workoutEvents(workoutId) {
  if (!workoutId) return [];
  return store.where('events', (e) => e && (e.workoutId === workoutId || e.id === `ev-w-${workoutId}`));
}

/**
 * Kalender-Eintrag eines Workouts anlegen bzw. aktualisieren.
 * create: anlegen, falls keiner existiert (nur beim Workout-Ende); title: Titel mitziehen (Umbenennen).
 */
function syncWorkoutEvent(w, { create = false, title = false } = {}) {
  if (!w || !w.endedAt) return;
  const times = workoutEventTimes(w);
  const existing = workoutEvents(w.id);
  if (existing.length) {
    store.updateMany('events', existing.map((e) => ({ id: e.id, ...times, ...(title ? { title: workoutEventTitle(w) } : {}) })));
    return;
  }
  if (!create) return;
  store.add('events', {
    id: `ev-w-${w.id}`,
    title: workoutEventTitle(w),
    cat: 'sport',
    ...times,
    endDate: '',
    repeat: 'none',
    until: '',
    location: '',
    note: '',
    source: 'workout',
    workoutId: w.id
  });
}

/** Workout inkl. Kalender-Eintrag löschen und Plan-Slot lösen. → undo() | null */
function deleteWorkout(id) {
  const removed = store.remove('workouts', id);
  if (!removed) return null;
  const evIds = workoutEvents(id).map((e) => e.id);
  const removedEvents = evIds.length ? store.removeMany('events', evIds) : [];
  const undoSlots = detachSlots(id);
  syncPlanSlots();
  return () => {
    store.restore('workouts', removed);
    if (removedEvents.length) store.restoreMany('events', removedEvents);
    undoSlots();
    syncPlanSlots();
  };
}

// ---------------------------------------------------------------------------
// Trainingspläne (trainingPlans) & Wochenplan (planSlots – NICHT im Kalender)
// ---------------------------------------------------------------------------

function planDays(plan) {
  return plan && Array.isArray(plan.days) ? plan.days.filter((d) => d && d.id) : [];
}

function dayExercises(day) {
  return day && Array.isArray(day.exercises) ? day.exercises.filter((e) => e && e.exerciseId) : [];
}

function allPlans() {
  return store.all('trainingPlans').filter((p) => p && p.id).sort((a, b) => num(a.createdAt) - num(b.createdAt));
}

function activePlan() {
  const id = store.settings().activePlanId;
  return id ? store.get('trainingPlans', id) : null;
}

function findDay(plan, dayId) {
  return planDays(plan).find((d) => d.id === dayId) || null;
}

function dayIndex(plan, dayId) {
  return planDays(plan).findIndex((d) => d.id === dayId);
}

function planName(plan) {
  return cleanName(plan && plan.name) || 'Mein Plan';
}

function dayName(day, i = 0) {
  return cleanName(day && day.name, 40) || `Tag ${i + 1}`;
}

function dayNameOf(planId, dayId) {
  const plan = planId ? store.get('trainingPlans', planId) : null;
  const i = plan ? dayIndex(plan, dayId) : -1;
  return i >= 0 ? dayName(planDays(plan)[i], i) : '';
}

/** Trainingstage aus den Einstellungen (1 = Mo … 7 = So), sortiert, ohne Duplikate. */
function trainingWeekdays() {
  const raw = store.settings().trainingWeekdays;
  const list = Array.isArray(raw) ? raw : [];
  return Array.from(new Set(list.map((n) => Math.round(Number(n))).filter((n) => n >= 1 && n <= 7))).sort((a, b) => a - b);
}

function weekdaysKey() {
  return trainingWeekdays().join(',');
}

function weekStartOf(iso) {
  return startOfWeek(iso, Number(store.settings().weekStart) === 0 ? 0 : 1);
}

function weekdayNames(list) {
  return list.map((n) => WEEKDAYS_SHORT_MON[n - 1]).join('/');
}

function setTrainingWeekdays(list) {
  const clean = Array.from(new Set(list.map(Number).filter((n) => n >= 1 && n <= 7))).sort((a, b) => a - b);
  if (!clean.length) return false;
  store.setSettings({ trainingWeekdays: clean, trainingGoal: clean.length });
  return true;
}

/** Trainierte Tage des Plans, älteste zuerst. */
function planHistory(plan) {
  const ids = new Set(planDays(plan).map((d) => d.id));
  return store.where('workouts', (w) => w.planId === plan.id && ids.has(w.dayId)).sort(byRecent).reverse().map((w) => w.dayId);
}

/** Nächster Plan-Tag (Index); ohne Verlauf Tag 1. */
function nextDayIndex(plan) {
  const ids = planDays(plan).map((d) => d.id);
  return ids.length ? ids.indexOf(assignPlanDays(ids, planHistory(plan), [''])[0]) : -1;
}

/** Fester Plan-Tag eines Trainingstags („mittwochs immer Beine“, plan.byWeekday) oder ''. */
function weekdayPin(plan, iso) {
  const id = plan && plan.byWeekday ? plan.byWeekday[isoWeekday(iso)] : '';
  return id && findDay(plan, id) && trainingWeekdays().includes(isoWeekday(iso)) ? id : '';
}

const slotOrder = (a, b) => String(a.date).localeCompare(String(b.date)) || num(a.createdAt) - num(b.createdAt);

let syncing = false;

/**
 * Hält die Wochenplanung aktuell:
 * – verwaiste Workout-Verknüpfungen lösen, offene Slots fremder/gelöschter Pläne entfernen,
 * – für diese und nächste Woche Einheiten an den Trainingstagen anlegen (einmal pro Woche),
 * – offene Einheiten ab heute auf die Plan-Tage verteilen; selbst gewählte (fixed) und feste Wochentage bleiben.
 * force: offene Einheiten ab heute neu planen (z. B. nach Planwechsel oder neuen Trainingstagen).
 */
function syncPlanSlots({ force = false } = {}) {
  if (syncing) return;
  syncing = true;
  try {
    runSlotSync(force);
  } catch (e) {
    setTimeout(() => { throw e; }, 0);
  } finally {
    syncing = false;
  }
}

function runSlotSync(force) {
  const today = todayISO();
  const plan = activePlan();
  const days = planDays(plan);
  const weekdays = trainingWeekdays();
  const key = weekdays.join(',');
  const planIds = new Set(allPlans().map((p) => p.id));
  const workouts = store.all('workouts');
  const workoutIds = new Set(workouts.map((w) => w.id));
  const removeIds = new Set();
  const patches = new Map();
  const patch = (s, p) => {
    Object.assign(s, p);
    patches.set(s.id, { ...(patches.get(s.id) || { id: s.id }), ...p });
  };

  let slots = store.all('planSlots').filter((s) => s && s.id);

  slots.forEach((s) => {
    if (!isValidISO(s.date)) {
      removeIds.add(s.id);
      return;
    }
    if (s.workoutId && !workoutIds.has(s.workoutId)) {
      if (s.extra) removeIds.add(s.id);
      else patch(s, { workoutId: null });
    }
  });
  slots = slots.filter((s) => !removeIds.has(s.id));

  // Offene Slots von gelöschten Plänen bzw. künftige Slots eines nicht (mehr) aktiven Plans entfernen
  const replan = force || (plan && slots.some((s) => s.planId === plan.id && !s.workoutId && !s.skipped && s.date >= today && s.wd !== undefined && s.wd !== key));
  slots.forEach((s) => {
    if (s.workoutId) return;
    const orphan = !planIds.has(s.planId);
    const otherFuture = s.date >= today && (!plan || s.planId !== plan.id);
    let replanned = replan && plan && s.planId === plan.id && s.date >= today;
    if (replanned && s.fixed && findDay(plan, s.dayId)) {   // selbst gewählt: bleibt, außer der Wochentag wurde abgewählt
      const wd = isoWeekday(s.date);
      replanned = String(s.wd || '').split(',').includes(String(wd)) && !weekdays.includes(wd);
      if (!replanned) patch(s, { wd: key });
    }
    if (orphan || otherFuture || replanned) removeIds.add(s.id);
  });
  slots = slots.filter((s) => !removeIds.has(s.id));

  const toAdd = [];
  if (plan && days.length && weekdays.length) {
    const trainedDates = new Set(workouts.filter((w) => w.endedAt || w.date === today).map((w) => w.date));
    const ws0 = weekStartOf(today);
    [ws0, addDays(ws0, 7)].forEach((ws) => {
      const generated = slots.some((s) => s.planId === plan.id && s.autoWeek === ws);
      if (generated && !replan) return;
      // Eine verschobene Einheit belegt auch ihren alten Tag, sonst käme dort eine zweite dazu.
      const taken = new Set(slots.filter((s) => s.planId === plan.id || s.workoutId).flatMap((s) => (s.movedFrom ? [s.date, s.movedFrom] : [s.date])));
      rangeDays(ws, addDays(ws, 6))
        .filter((d) => d >= today && weekdays.includes(isoWeekday(d)) && !taken.has(d) && !trainedDates.has(d))
        .forEach((d) => toAdd.push({ id: store.uid(), date: d, planId: plan.id, dayId: '', workoutId: null, autoWeek: ws, wd: key }));
    });
  }

  // Offene Einheiten ab heute in Datumsreihenfolge auf die Plan-Tage verteilen
  if (plan && days.length) {
    const open = slots.concat(toAdd)
      .filter((s) => s.planId === plan.id && !s.workoutId && !s.skipped && s.date >= today)
      .sort(slotOrder);
    // Selbst gewählter Tag aus dem Plan gelöscht → Wahl ruht (lostDay) und gilt wieder, wenn der Tag zurückkommt.
    open.forEach((s) => {
      if (s.fixed && !findDay(plan, s.dayId)) patch(s, { fixed: false, lostDay: s.dayId });
      else if (!s.fixed && s.lostDay && findDay(plan, s.lostDay)) patch(s, { fixed: true, dayId: s.lostDay, lostDay: '' });
    });
    const pins = open.map((s) => (s.fixed && findDay(plan, s.dayId) ? s.dayId : weekdayPin(plan, s.date)));
    const wants = assignPlanDays(days.map((d) => d.id), planHistory(plan), pins);
    open.forEach((s, i) => {
      const want = wants[i];
      if (s.dayId === want) return;
      if (toAdd.includes(s)) s.dayId = want;
      else patch(s, { dayId: want });
    });
  }

  if (removeIds.size) store.removeMany('planSlots', Array.from(removeIds));
  const patchList = Array.from(patches.values()).filter((p) => !removeIds.has(p.id));
  if (patchList.length) store.updateMany('planSlots', patchList);
  if (toAdd.length) store.addMany('planSlots', toAdd);
}

/** Slots im Zeitraum (inkl.), nach Datum sortiert. */
function slotsBetween(from, to) {
  return store.where('planSlots', (s) => s && isValidISO(s.date) && s.date >= from && s.date <= to).sort(slotOrder);
}

/** Offene (nicht erledigte, nicht übersprungene) Einheit des aktiven Plans für heute. */
function todaySlot() {
  const plan = activePlan();
  if (!plan) return null;
  const today = todayISO();
  return slotsBetween(today, today).find((s) => s.planId === plan.id && !s.workoutId && !s.skipped && findDay(plan, s.dayId)) || null;
}

/** Nächste offene Einheit nach heute. */
function nextOpenSlot() {
  const plan = activePlan();
  if (!plan) return null;
  const today = todayISO();
  return slotsBetween(addDays(today, 1), addDays(today, 21))
    .find((s) => s.planId === plan.id && !s.workoutId && !s.skipped && findDay(plan, s.dayId)) || null;
}

/** Workout mit Plan-Tag → passenden Slot von heute verknüpfen (oder Zusatz-Einheit anlegen). */
function linkSlot(w, slotId = null) {
  if (!w || !w.planId || !w.dayId) return;
  let slot = slotId ? store.get('planSlots', slotId) : null;
  if (slot && (slot.workoutId || slot.planId !== w.planId)) slot = null;
  if (!slot) {
    slot = store.where('planSlots', (s) => s.date === w.date && s.planId === w.planId && !s.workoutId)
      .sort((a, b) => Number(Boolean(a.skipped)) - Number(Boolean(b.skipped))
        || Number(b.dayId === w.dayId) - Number(a.dayId === w.dayId))[0] || null;
  }
  // Statt des selbst gewählten Tags etwas anderes trainiert: Wahl merken, falls das Workout wieder gelöscht wird.
  const chosen = slot && slot.fixed && slot.dayId !== w.dayId ? { chosenDay: slot.dayId } : {};
  if (slot) store.update('planSlots', slot.id, { workoutId: w.id, dayId: w.dayId, date: w.date, skipped: false, ...chosen });
  else store.add('planSlots', { date: w.date, planId: w.planId, dayId: w.dayId, workoutId: w.id, extra: true });
}

/** Verknüpfte Einheiten auf das (geänderte) Datum des Workouts ziehen. */
function moveLinkedSlots(workoutId, date) {
  const linked = store.where('planSlots', (s) => s.workoutId === workoutId && s.date !== date);
  if (linked.length) store.updateMany('planSlots', linked.map((s) => ({ id: s.id, date })));
}

/** Verknüpfte Slots eines Workouts lösen (Zusatz-Einheiten entfernen). → undo() */
function detachSlots(workoutId) {
  const linked = store.where('planSlots', (s) => s.workoutId === workoutId);
  if (!linked.length) return () => {};
  const extras = linked.filter((s) => s.extra).map((s) => s.id);
  const plain = linked.filter((s) => !s.extra);
  if (extras.length) store.removeMany('planSlots', extras);
  if (plain.length) store.updateMany('planSlots', plain.map((s) => ({ id: s.id, workoutId: null, ...(s.chosenDay ? { dayId: s.chosenDay, chosenDay: '' } : {}) })));
  return () => store.restoreMany('planSlots', linked);
}

function newDayId() {
  return `d${store.uid()}`;
}

function cloneDays(days) {
  return (Array.isArray(days) ? days : []).slice(0, MAX_PLAN_DAYS).map((d, i) => ({
    id: newDayId(),
    name: dayName(d, i),
    exercises: dayExercises(d).slice(0, MAX_DAY_EXERCISES).map((e) => ({
      exerciseId: e.exerciseId,
      sets: clamp(Math.round(num(e.sets)) || DEFAULT_SETS, 1, MAX_PLAN_SETS),
      reps: String(e.reps || '8-12')
    }))
  }));
}

/** Plan aktiv setzen und die offenen Einheiten neu planen. */
function activatePlan(id) {
  store.setSetting('activePlanId', id || null);
  syncPlanSlots({ force: true });
}

// ---------------------------------------------------------------------------
// Workout starten
// ---------------------------------------------------------------------------

function startWorkout({ name, exercises = [], planId = null, dayId = null, templateId = null, slotId = null }) {
  const linked = Boolean(planId && dayId);
  const w = store.add('workouts', {
    date: todayISO(),
    name: cleanName(name) || defaultWorkoutName(),
    startedAt: Date.now(),
    endedAt: null,
    note: '',
    exercises,
    ...(linked ? { planId, dayId } : {}),
    ...(templateId ? { templateId } : {})
  });
  if (linked) {
    linkSlot(w, slotId);
    syncPlanSlots();
  }
  haptic();
  navigate('training', { workout: w.id });
  return w;
}

/** Plan-/Vorlagen-Einträge → Workout-Übungen (unbekannte Übungen werden übersprungen). */
function buildExercises(items) {
  let skipped = 0;
  const list = (Array.isArray(items) ? items : []).map((it) => {
    const def = getDef(it && it.exerciseId);
    if (def.missing) {
      skipped++;
      return null;
    }
    return newWorkoutExercise(def, it.sets, it.reps);
  }).filter(Boolean);
  if (skipped) toast(`${plural(skipped, 'Übung gibt', 'Übungen gibt')} es nicht mehr – übersprungen.`);
  return list;
}

async function ensureNoRunning() {
  const running = runningWorkout();
  if (!running) return true;
  const go = await confirmDialog({
    title: 'Es läuft schon ein Workout',
    message: `„${running.name}“ ist noch nicht beendet. Mach dort weiter oder beende es zuerst.`,
    confirmText: 'Fortsetzen',
    cancelText: 'Abbrechen'
  });
  if (go) navigate('training', { workout: running.id });
  return false;
}

function startPlanDay(plan, dayId, slotId = null) {
  const i = dayIndex(plan, dayId);
  if (i < 0) return;
  const day = planDays(plan)[i];
  const exercises = buildExercises(dayExercises(day));
  if (!dayExercises(day).length) toast('Dieser Plan-Tag hat noch keine Übungen – füg sie im Workout hinzu.');
  startWorkout({ name: dayName(day, i), exercises, planId: plan.id, dayId: day.id, slotId });
}

let quickAt = 0; // Doppeltipp-Schutz

function quickToast(name, noWeight, onAction) {
  const hint = noWeight ? ` – ${plural(noWeight, 'Übung', 'Übungen')} ohne Gewicht, trag es über „Bearbeiten“ nach` : '';
  toast(`${name} eingetragen${hint}`, { type: 'success', duration: 8000, actionText: 'Rückgängig', onAction });
}

/** Plan-Tag mit den Werten vom letzten Mal als abgeschlossenes Workout eintragen (Ende jetzt, 1 h). */
function quickCompleteDay(plan, dayId, slotId = null) {
  if (Math.abs(Date.now() - quickAt) < 1500) return;
  const i = dayIndex(plan, dayId);
  if (i < 0) return;
  const name = dayName(planDays(plan)[i], i);
  const items = buildExercises(dayExercises(planDays(plan)[i]));
  if (!items.length) {
    toast(`„${name}“ hat noch keine Übungen – füg sie zuerst im Trainingsplan hinzu.`);
    return;
  }
  quickAt = Date.now();
  const { exercises, noWeight } = completeExercises(items, historyIndex());
  const slotsBefore = store.all('planSlots');
  const w = store.add('workouts', { ...quickTimes(), name, note: '', exercises, planId: plan.id, dayId });
  // Kurz nach Mitternacht gehört das Training zu gestern: eine dort noch offene Einheit hat Vorrang.
  const slot = slotsBefore.find((s) => s.id === slotId);
  const openThatDay = slotsBefore.some((s) => s.date === w.date && s.planId === plan.id && !s.workoutId && !s.skipped);
  linkSlot(w, slot && slot.date !== w.date && openThatDay ? null : slotId);
  syncWorkoutEvent(w, { create: true });
  syncPlanSlots();
  haptic(15);
  navigate('training', { workout: w.id });
  quickToast(name, noWeight, () => {
    const linked = new Set(store.where('planSlots', (s) => s.workoutId === w.id).map((s) => s.id));
    if (!deleteWorkout(w.id)) return;
    store.restoreMany('planSlots', slotsBefore.filter((s) => linked.has(s.id)));
    syncPlanSlots();
  });
}

/** Geplante Einheit starten (startPlanDay) oder direkt eintragen (quickCompleteDay). */
async function runSlot(slotId, action) {
  if (!(await ensureNoRunning())) return;
  const slot = store.get('planSlots', slotId);
  if (slot && slot.workoutId) return; // schon erledigt (Doppeltipp)
  const plan = slot ? store.get('trainingPlans', slot.planId) : null;
  if (plan && findDay(plan, slot.dayId)) action(plan, slot.dayId, slot.id);
  else openStartSheet();
}

function startSplitDay(tpl, dayIdx) {
  const day = tpl && tpl.days ? tpl.days[dayIdx] : null;
  if (!day) return;
  startWorkout({ name: day.name, exercises: buildExercises(day.exercises) });
}

function startTemplate(tpl) {
  const exercises = buildExercises(tpl.exercises);
  if (!exercises.length) {
    toast('Diese Vorlage enthält keine verfügbaren Übungen.');
    return;
  }
  startWorkout({ name: tpl.name, exercises, templateId: tpl.id });
}

async function saveAsTemplate(w) {
  const exercises = (w.exercises || []).filter((ex) => ex && ex.exerciseId).map((ex) => {
    const def = getDef(ex.exerciseId, ex.name);
    const done = workSets(ex).length;
    return { exerciseId: ex.exerciseId, sets: clamp(done || ex.sets.length || DEFAULT_SETS, 1, MAX_PLAN_SETS), reps: ex.repRange || def.repRange || '8-12' };
  });
  if (!exercises.length) {
    toast('Füg zuerst Übungen hinzu.');
    return null;
  }
  const v = await formSheet({
    title: 'Als Vorlage speichern',
    fields: [{ name: 'name', label: 'Name der Vorlage', type: 'text', value: w.name || '', required: true, maxlength: 60, placeholder: 'z. B. Push-Tag' }],
    submitText: 'Speichern'
  });
  if (!v) return null;
  const tpl = store.add('templates', { name: cleanName(v.name), exercises });
  toast('Vorlage gespeichert – du findest sie unter „Workout starten“.', { type: 'success' });
  return tpl;
}

// ---------------------------------------------------------------------------
// Sheet: „Was trainierst du heute?“
// ---------------------------------------------------------------------------

function exerciseNames(items, max = 3) {
  const list = Array.isArray(items) ? items : [];
  const names = list.slice(0, max).map((e) => getDef(e.exerciseId).name).join(', ');
  return `${names}${list.length > max ? ' …' : ''}`;
}

function dayRowHTML(attrs, title, items, { badge = '', extraCls = '', quick = false } = {}) {
  const list = Array.isArray(items) ? items : [];
  const sub = list.length ? `${plural(list.length, 'Übung', 'Übungen')} · ${exerciseNames(list)}` : 'Noch keine Übungen';
  if (quick) {
    return `
    <div class="list-item tr-tpl-row${extraCls ? ` ${extraCls}` : ''}">
      <button type="button" class="tr-tpl-main" ${attrs}>
        <span class="li-main">
          <span class="li-title">${esc(title)}${badge ? ` ${badge}` : ''}</span>
          <span class="li-sub">${esc(sub)}</span>
        </span>
      </button>
      ${list.length ? `<button type="button" class="btn sm tr-quick" data-quick ${attrs} aria-label="${esc(`${title} als erledigt eintragen`)}">${icon('check', { size: 16 })}Erledigt</button>` : ''}
    </div>`;
  }
  return `
    <button type="button" class="list-item tappable${extraCls ? ` ${extraCls}` : ''}" ${attrs}>
      <span class="li-main">
        <span class="li-title">${esc(title)}</span>
        <span class="li-sub">${esc(sub)}</span>
      </span>
      <span class="li-end">${badge}${icon('chevron-right', { size: 18 })}</span>
    </button>`;
}

function openStartSheet() {
  let unsub = () => {};
  const sheet = openSheet({ title: 'Was trainierst du heute?', body: '', full: true, className: SHEET_CLASS, onClose: () => unsub() });

  const render = () => {
    const plan = activePlan();
    const days = planDays(plan);
    const slot = todaySlot();
    const next = plan ? nextDayIndex(plan) : -1;
    const suggestedId = slot ? slot.dayId : next >= 0 && days[next] ? days[next].id : '';
    let html = '';

    if (plan && days.length) {
      html += `
        <p class="tr-hint">Tipp auf einen Tag, um loszulegen. Schon fertig? „Erledigt“ trägt ihn mit den Gewichten vom letzten Mal ein – 1${NBSP}Stunde, Ende jetzt.</p>
        <div class="tr-sheet-head">${esc(planName(plan))}</div><div class="list">`;
      html += days.map((d, i) => {
        const sugg = d.id === suggestedId;
        const badge = sugg ? `<span class="badge accent">${slot ? 'Heute geplant' : 'Als Nächstes'}</span>` : '';
        return dayRowHTML(`data-start-day="${esc(d.id)}"`, dayName(d, i), dayExercises(d), { badge, extraCls: sugg ? 'tr-suggest' : '', quick: true });
      }).join('');
      html += '</div>';
    } else {
      html += `
        <div class="card pad tr-cta">
          <div class="tr-cta-title">${icon('list-checks', { size: 20 })}Noch kein eigener Plan</div>
          <p class="tr-hint">Mit einem Plan weißt du immer, was dran ist – die Tage wechseln sich automatisch ab.</p>
          <button type="button" class="btn primary block" data-act="new-plan">${icon('plus', { size: 18 })}Plan erstellen</button>
        </div>`;
    }

    html += `
      <div class="tr-sheet-head">Ohne Plan</div>
      <div class="list">
        <button type="button" class="list-item tappable" data-act="start-free">
          <span class="li-icon">${icon('plus', { size: 18 })}</span>
          <span class="li-main"><span class="li-title">Freies Workout</span><span class="li-sub">Übungen selbst auswählen</span></span>
          <span class="li-end">${icon('chevron-right', { size: 18 })}</span>
        </button>
      </div>`;

    const templates = store.all('templates').sort((a, b) => num(b.createdAt) - num(a.createdAt));
    if (templates.length) {
      html += `<div class="tr-sheet-head">Eigene Vorlagen</div><div class="list">${templates.map((t) => {
        const ex = Array.isArray(t.exercises) ? t.exercises : [];
        return `
          <div class="list-item tr-tpl-row">
            <button type="button" class="tr-tpl-main" data-tpl="${esc(t.id)}">
              <span class="li-icon">${icon('bookmark', { size: 18 })}</span>
              <span class="li-main">
                <span class="li-title">${esc(t.name)}</span>
                <span class="li-sub">${esc(`${plural(ex.length, 'Übung', 'Übungen')}${ex.length ? ` · ${exerciseNames(ex)}` : ''}`)}</span>
              </span>
            </button>
            <button type="button" class="icon-btn plain sm" data-tpl-menu="${esc(t.id)}" aria-label="${esc(`Optionen für Vorlage ${t.name}`)}">${icon('more')}</button>
          </div>`;
      }).join('')}</div>`;
    }

    const others = allPlans().filter((p) => !plan || p.id !== plan.id).filter((p) => planDays(p).length);
    if (others.length) {
      html += '<div class="tr-sheet-head">Andere Pläne</div><div class="vstack gap-2">';
      html += others.map((p) => `
        <details class="card tr-details">
          <summary>${icon('list', { size: 18 })}<span>${esc(planName(p))}</span>${icon('chevron-down', { size: 18, cls: 'tr-details-chev' })}</summary>
          <div class="list tr-details-list">${planDays(p).map((d, i) => dayRowHTML(`data-other-plan="${esc(p.id)}" data-other-day="${esc(d.id)}"`, dayName(d, i), dayExercises(d), { quick: true })).join('')}</div>
        </details>`).join('');
      html += '</div>';
    }

    html += '<div class="tr-sheet-head">Vorlagen</div><div class="vstack gap-2">';
    html += SPLIT_TEMPLATES.map((t) => `
      <details class="card tr-details">
        <summary>${icon('book-open', { size: 18 })}<span>${esc(t.name)}</span>${icon('chevron-down', { size: 18, cls: 'tr-details-chev' })}</summary>
        <div class="list tr-details-list">${t.days.map((d, i) => dayRowHTML(`data-split="${esc(t.id)}" data-split-day="${i}"`, d.name, d.exercises)).join('')}</div>
      </details>`).join('');
    html += '</div>';

    sheet.body.innerHTML = `<div class="tr-plans">${html}</div>`;
  };

  render();
  const offs = [
    store.subscribe('templates', render),
    store.subscribe('trainingPlans', render),
    store.subscribe('planSlots', render)
  ];
  unsub = () => offs.forEach((off) => off());

  const go = (fn) => {
    sheet.close();
    fn();
  };

  sheet.body.addEventListener('click', async (e) => {
    const t = e.target instanceof Element ? e.target : null;
    if (!t) return;
    const run = t.closest('[data-quick]') ? quickCompleteDay : startPlanDay;
    const dayBtn = t.closest('[data-start-day]');
    if (dayBtn) {
      const plan = activePlan();
      if (!plan) return;
      const slot = todaySlot();
      go(() => run(plan, dayBtn.dataset.startDay, slot ? slot.id : null));
      return;
    }
    const otherBtn = t.closest('[data-other-plan]');
    if (otherBtn) {
      const plan = store.get('trainingPlans', otherBtn.dataset.otherPlan);
      if (plan) go(() => run(plan, otherBtn.dataset.otherDay));
      return;
    }
    const splitBtn = t.closest('[data-split]');
    if (splitBtn) {
      const tpl = SPLIT_TEMPLATES.find((x) => x.id === splitBtn.dataset.split);
      if (tpl) go(() => startSplitDay(tpl, Number(splitBtn.dataset.splitDay)));
      return;
    }
    if (t.closest('[data-act="start-free"]')) {
      go(() => startWorkout({ name: defaultWorkoutName(), exercises: [] }));
      return;
    }
    if (t.closest('[data-act="new-plan"]')) {
      sheet.close();
      createPlanFlow();
      return;
    }
    const tplBtn = t.closest('[data-tpl]');
    if (tplBtn) {
      const tpl = store.get('templates', tplBtn.dataset.tpl);
      if (tpl) go(() => startTemplate(tpl));
      return;
    }
    const menuBtn = t.closest('[data-tpl-menu]');
    if (menuBtn) {
      const tpl = store.get('templates', menuBtn.dataset.tplMenu);
      if (!tpl) return;
      const choice = await actionSheet({
        title: tpl.name,
        actions: [
          { label: 'Starten', value: 'start', icon: icon('play') },
          { label: 'Umbenennen', value: 'rename', icon: icon('edit') },
          { label: 'Vorlage löschen', value: 'delete', icon: icon('trash'), danger: true }
        ]
      });
      if (choice === 'start') go(() => startTemplate(tpl));
      if (choice === 'rename') {
        const v = await formSheet({
          title: 'Vorlage umbenennen',
          fields: [{ name: 'name', label: 'Name', type: 'text', value: tpl.name, required: true, maxlength: 60 }]
        });
        if (v) store.update('templates', tpl.id, { name: cleanName(v.name) || tpl.name });
      }
      if (choice === 'delete') {
        const removed = store.remove('templates', tpl.id);
        if (removed) {
          toast('Vorlage gelöscht', { actionText: 'Rückgängig', onAction: () => store.restore('templates', removed) });
        }
      }
    }
  });
}

async function openStartFlow() {
  if (await ensureNoRunning()) openStartSheet();
}

// ---------------------------------------------------------------------------
// Plan anlegen
// ---------------------------------------------------------------------------

function createPlanFlow() {
  const sheet = openSheet({
    title: 'Neuer Trainingsplan',
    full: true,
    className: SHEET_CLASS,
    body: `
      <div class="tr-plans">
        <p class="tr-hint">Starte mit einer Vorlage und pass sie an – oder bau deinen Plan von Grund auf.</p>
        <div class="tr-sheet-head">Vorlagen</div>
        <div class="list">${SPLIT_TEMPLATES.map((t) => `
          <button type="button" class="list-item tappable tr-tpl-pick" data-new-from="${esc(t.id)}">
            <span class="li-main">
              <span class="li-title">${esc(t.name)}${t.recommended ? ' <span class="badge accent">Empfohlen</span>' : ''}</span>
              <span class="li-sub wrap">${esc(`${t.daysPerWeek}× pro Woche · ${t.days.map((d) => d.name).join(' · ')}`)}</span>
              <span class="li-sub wrap tr-tpl-desc">${esc(t.description)}</span>
            </span>
            <span class="li-end">${icon('chevron-right', { size: 18 })}</span>
          </button>`).join('')}</div>
        <div class="tr-sheet-head">Selbst bauen</div>
        <div class="list">
          <button type="button" class="list-item tappable" data-new-empty>
            <span class="li-icon">${icon('plus', { size: 18 })}</span>
            <span class="li-main"><span class="li-title">Leerer Plan</span><span class="li-sub">Tage und Übungen selbst festlegen</span></span>
            <span class="li-end">${icon('chevron-right', { size: 18 })}</span>
          </button>
        </div>
      </div>`
  });

  sheet.body.addEventListener('click', async (e) => {
    const t = e.target instanceof Element ? e.target : null;
    if (!t) return;
    const fromBtn = t.closest('[data-new-from]');
    if (fromBtn) {
      const tpl = SPLIT_TEMPLATES.find((x) => x.id === fromBtn.dataset.newFrom);
      if (!tpl) return;
      sheet.close();
      const plan = store.add('trainingPlans', { name: tpl.name, templateId: tpl.id, days: cloneDays(tpl.days) });
      await afterPlanCreated(plan, tpl);
      return;
    }
    if (t.closest('[data-new-empty]')) {
      sheet.close();
      const v = await formSheet({
        title: 'Leerer Plan',
        fields: [
          { name: 'name', label: 'Name', type: 'text', value: 'Mein Plan', required: true, maxlength: 60 },
          { name: 'days', label: 'Wie viele verschiedene Trainingstage?', type: 'chips', value: '2', options: ['1', '2', '3', '4', '5'].map((n) => ({ value: n, label: n })) }
        ],
        submitText: 'Anlegen'
      });
      if (!v) return;
      const n = clamp(Math.round(Number(v.days)) || 2, 1, 5);
      const days = Array.from({ length: n }, (_, i) => ({ id: newDayId(), name: `Tag ${String.fromCharCode(65 + i)}`, exercises: [] }));
      const plan = store.add('trainingPlans', { name: cleanName(v.name) || 'Mein Plan', days });
      await afterPlanCreated(plan, null);
    }
  });
}

async function afterPlanCreated(plan, tpl) {
  if (!plan) return;
  const hadActive = Boolean(activePlan());
  if (!hadActive) activatePlan(plan.id);
  if (tpl && Array.isArray(tpl.weekdays) && tpl.weekdays.length && tpl.weekdays.join(',') !== weekdaysKey()) {
    const cur = trainingWeekdays();
    const ok = await confirmDialog({
      title: 'Trainingstage anpassen?',
      message: `„${tpl.name}“ ist für ${tpl.daysPerWeek}× pro Woche gedacht (${weekdayNames(tpl.weekdays)}). Deine Trainingstage: ${cur.length ? weekdayNames(cur) : 'keine'}.`,
      confirmText: `${weekdayNames(tpl.weekdays)} übernehmen`,
      cancelText: 'Beibehalten'
    });
    if (ok) {
      setTrainingWeekdays(tpl.weekdays);
      syncPlanSlots({ force: true });
    }
  }
  toast(hadActive ? 'Plan erstellt' : 'Plan erstellt und aktiviert', { type: 'success' });
  navigate('training', { plan: plan.id });
}

async function createCustomExercise(prefillName = '') {
  const v = await formSheet({
    title: 'Eigene Übung anlegen',
    fields: [
      { name: 'name', label: 'Name', type: 'text', value: cleanName(prefillName), required: true, maxlength: 60, placeholder: 'z. B. Hip Thrust (Maschine)' },
      { name: 'muscle', label: 'Muskelgruppe', type: 'select', value: 'Brust', options: MUSCLES.map((m) => ({ value: m, label: m })), half: true },
      { name: 'equipment', label: 'Equipment', type: 'select', value: 'Maschine', options: EQUIPMENT.map((m) => ({ value: m, label: m })), half: true },
      { name: 'type', label: 'Art', type: 'chips', value: 'weight', options: Object.keys(TYPE_LABELS).map((k) => ({ value: k, label: TYPE_LABELS[k] })) }
    ],
    submitText: 'Anlegen'
  });
  if (!v) return null;
  const name = cleanName(v.name);
  const lower = name.toLowerCase();
  const dupe = store.where('customExercises', (c) => String(c.name || '').toLowerCase() === lower)[0];
  if (dupe) {
    toast('Diese Übung hast du schon angelegt.');
    return dupe;
  }
  const created = store.add('customExercises', { name, muscle: v.muscle || 'Ganzkörper', equipment: v.equipment || 'Maschine', type: v.type || 'weight' });
  toast('Übung angelegt', { type: 'success' });
  return created;
}

async function editCustomExercise(id) {
  const c = store.get('customExercises', id);
  if (!c) return 'missing';
  const v = await formSheet({
    title: 'Übung bearbeiten',
    fields: [
      { name: 'name', label: 'Name', type: 'text', value: c.name, required: true, maxlength: 60 },
      { name: 'muscle', label: 'Muskelgruppe', type: 'select', value: c.muscle, options: MUSCLES.map((m) => ({ value: m, label: m })), half: true },
      { name: 'equipment', label: 'Equipment', type: 'select', value: c.equipment, options: EQUIPMENT.map((m) => ({ value: m, label: m })), half: true },
      { name: 'type', label: 'Art', type: 'chips', value: c.type || 'weight', options: Object.keys(TYPE_LABELS).map((k) => ({ value: k, label: TYPE_LABELS[k] })) }
    ],
    onDelete: true,
    deleteText: 'Löschen'
  });
  if (!v) return null;
  if (v.__delete) {
    const used = store.where('workouts', (w) => (w.exercises || []).some((ex) => ex.exerciseId === id)).length;
    const ok = await confirmDialog({
      title: 'Übung löschen?',
      message: used
        ? `„${c.name}“ kommt in ${plural(used, 'Workout', 'Workouts')} vor. Deine Sätze bleiben im Verlauf erhalten.`
        : `„${c.name}“ wird gelöscht.`,
      confirmText: 'Löschen',
      danger: true
    });
    if (!ok) return null;
    store.remove('customExercises', id);
    toast('Übung gelöscht');
    return 'deleted';
  }
  const name = cleanName(v.name) || c.name;
  store.update('customExercises', id, { name, muscle: v.muscle || c.muscle, equipment: v.equipment || c.equipment, type: v.type || c.type });
  // Namen in Workouts nachziehen, damit Verlauf und Vorlagen konsistent bleiben
  store.where('workouts', (w) => (w.exercises || []).some((ex) => ex.exerciseId === id && ex.name !== name)).forEach((w) => {
    store.update('workouts', w.id, { exercises: w.exercises.map((ex) => (ex.exerciseId === id ? { ...ex, name } : ex)) });
  });
  toast('Gespeichert', { type: 'success' });
  return 'updated';
}

/** Übungsauswahl → Promise<string[]> (IDs in Auswahlreihenfolge). */
function pickExercises({ title = 'Übung hinzufügen', multi = true, exclude = [], excludeLabel = 'schon im Workout' } = {}) {
  return new Promise((resolve) => {
    const picked = [];
    let result = [];
    let query = '';
    let muscle = 'Alle';
    const recentIds = Array.from(historyIndex().keys()).slice(0, 8);
    const excluded = new Set(exclude);

    const body = `
      <div class="tr-picker">
        <div class="tr-picker-top">
          <label class="search">${icon('search')}<input type="search" placeholder="Übung suchen …" enterkeyhint="search" autocomplete="off" autocapitalize="off" spellcheck="false" aria-label="Übung suchen" data-ref="q"></label>
          <div class="chips scroll tr-picker-chips" data-ref="muscles">
            ${['Alle', ...MUSCLES].map((m) => `<button type="button" class="chip${m === 'Alle' ? ' active' : ''}" data-muscle="${esc(m)}">${esc(m)}</button>`).join('')}
          </div>
        </div>
        <p class="tr-hint">Tipp auf eine Übung für Infos, auf das Plus zum Auswählen.</p>
        <div data-ref="results"></div>
      </div>`;
    const footer = multi ? '<button type="button" class="btn primary" data-act="confirm" disabled>Übung auswählen</button>' : null;
    const sheet = openSheet({ title, body, footer, full: true, className: SHEET_CLASS, onClose: () => resolve(result) });
    const resultsEl = sheet.body.querySelector('[data-ref="results"]');
    const qInput = sheet.body.querySelector('[data-ref="q"]');
    const confirmBtn = sheet.footer ? sheet.footer.querySelector('[data-act="confirm"]') : null;

    const itemHTML = (def) => {
      const sel = picked.includes(def.id);
      const inWorkout = excluded.has(def.id);
      const sub = [def.muscle, def.equipment, def.custom ? 'Eigene' : '', inWorkout ? excludeLabel : ''].filter(Boolean).join(' · ');
      return `
        <div class="list-item tr-tpl-row${sel ? ' tr-picked' : ''}">
          <button type="button" class="tr-tpl-main" data-info="${esc(def.id)}" aria-label="${esc(`${def.name}: Infos ansehen`)}">
            <span class="li-main"><span class="li-title">${esc(def.name)}</span><span class="li-sub">${esc(sub)}</span></span>
          </button>
          <button type="button" class="icon-btn plain tr-pick-mark" data-pick="${esc(def.id)}" aria-pressed="${sel}" aria-label="${esc(`${def.name} auswählen`)}">${icon(sel ? 'circle-check' : 'circle-plus', { size: 24 })}</button>
        </div>`;
    };

    const renderResults = () => {
      const customs = customDefs();
      const found = searchExercises(query, { muscle, extra: customs });
      let html = '';
      if (!query && muscle === 'Alle' && recentIds.length) {
        const recent = recentIds.map((id) => getDef(id)).filter((d) => !d.missing);
        if (recent.length) html += `<div class="tr-sheet-head">Zuletzt gemacht</div><div class="list">${recent.map(itemHTML).join('')}</div>`;
      }
      if (found.length) {
        const head = query ? plural(found.length, 'Treffer', 'Treffer') : muscle === 'Alle' ? 'Alle Übungen' : muscle;
        html += `<div class="tr-sheet-head">${esc(head)}</div><div class="list">${found.map(itemHTML).join('')}</div>`;
      } else {
        html += `
          <div class="empty">
            <div class="empty-icon">${icon('search')}</div>
            <div class="empty-title">Nichts gefunden</div>
            <div class="empty-text">Probier einen anderen Begriff oder leg die Übung selbst an.</div>
          </div>`;
      }
      html += `<button type="button" class="btn block tr-picker-new" data-act="new-custom">${icon('plus', { size: 18 })}${query ? esc(`„${cleanName(query, 40)}“ als eigene Übung anlegen`) : 'Eigene Übung anlegen'}</button>`;
      resultsEl.innerHTML = html;
    };

    const updateFooter = () => {
      if (!confirmBtn) return;
      confirmBtn.disabled = picked.length === 0;
      confirmBtn.textContent = picked.length === 0
        ? 'Übung auswählen'
        : picked.length === 1 ? '1 Übung hinzufügen' : `${picked.length} Übungen hinzufügen`;
    };

    const finish = (ids) => {
      result = ids;
      sheet.close();
    };

    const togglePick = (id) => {
      if (!multi) {
        finish([id]);
        return;
      }
      const i = picked.indexOf(id);
      if (i === -1) picked.push(id);
      else picked.splice(i, 1);
      const sel = picked.includes(id);
      resultsEl.querySelectorAll('[data-pick]').forEach((el) => {
        if (el.dataset.pick !== id) return;
        el.closest('.list-item').classList.toggle('tr-picked', sel);
        el.setAttribute('aria-pressed', String(sel));
        el.innerHTML = icon(sel ? 'circle-check' : 'circle-plus', { size: 24 });
      });
      haptic();
      updateFooter();
    };

    const search = debounce(() => {
      query = qInput.value.trim();
      renderResults();
    }, 120);
    qInput.addEventListener('input', search);
    qInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        search.flush();
        qInput.blur();
      }
    });

    sheet.body.addEventListener('click', async (e) => {
      const t = e.target instanceof Element ? e.target : null;
      if (!t) return;
      const chip = t.closest('[data-muscle]');
      if (chip) {
        muscle = chip.dataset.muscle;
        sheet.body.querySelectorAll('[data-muscle]').forEach((c) => c.classList.toggle('active', c === chip));
        renderResults();
        return;
      }
      const item = t.closest('[data-pick]');
      if (item) {
        togglePick(item.dataset.pick);
        return;
      }
      const info = t.closest('[data-info]');
      if (info) {
        const id = info.dataset.info;
        openExerciseDetail(id, '', { pick: { selected: picked.includes(id), toggle: () => togglePick(id) } });
        return;
      }
      if (t.closest('[data-act="new-custom"]')) {
        const created = await createCustomExercise(query);
        if (!created) return;
        if (!multi) {
          finish([created.id]);
          return;
        }
        if (!picked.includes(created.id)) picked.push(created.id);
        query = '';
        qInput.value = '';
        renderResults();
        updateFooter();
      }
    });

    if (confirmBtn) {
      confirmBtn.addEventListener('click', () => {
        if (picked.length) finish(picked.slice());
      });
    }

    renderResults();
    updateFooter();
  });
}

function infoHTML(def, { tags: showTags = true } = {}) {
  const tags = [];
  const addTag = (t) => { if (t && !tags.includes(t)) tags.push(t); };
  if (showTags) {
    addTag(def.muscle);
    (Array.isArray(def.secondary) ? def.secondary : []).forEach(addTag);
    addTag(def.equipment);
    addTag(LEVEL_LABELS[def.level] || '');
    if (def.custom) addTag('Eigene Übung');
  }
  const tips = Array.isArray(def.tips) ? def.tips : [];
  const mistakes = Array.isArray(def.mistakes) ? def.mistakes : [];
  return `
    <div class="tr-info">
      ${tags.length ? `<div class="tr-info-tags">${tags.map((t) => `<span class="tag">${esc(t)}</span>`).join('')}</div>` : ''}
      ${def.startHint ? `
        <div class="tr-info-block tr-info-start">
          <div class="tr-info-h">${icon('target', { size: 16 })}So startest du</div>
          <p>${esc(def.startHint)}</p>
        </div>` : ''}
      ${tips.length ? `
        <div class="tr-info-block">
          <div class="tr-info-h">${icon('check-square', { size: 16 })}Technik</div>
          <ol class="tr-info-list">${tips.map((t) => `<li>${esc(t)}</li>`).join('')}</ol>
        </div>` : ''}
      ${mistakes.length ? `
        <div class="tr-info-block">
          <div class="tr-info-h tr-info-bad">${icon('alert', { size: 16 })}Häufige Fehler</div>
          <ul class="tr-info-list">${mistakes.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>
        </div>` : ''}
      ${!tips.length && !def.startHint ? `<p class="tr-hint">${def.custom ? 'Eigene Übung – dafür sind keine Technik-Tipps hinterlegt.' : 'Für diese Übung sind keine Tipps hinterlegt.'}</p>` : ''}
    </div>`;
}

// ---------------------------------------------------------------------------
// Übungs-Detail: Animation, Muskeln, letztes Mal, Empfehlung, Verlauf, Rekorde, Technik
// ---------------------------------------------------------------------------

/** Animation + Körperkarte + Muskeltext. */
function exerciseVisualHTML(def, { size = 150 } = {}) {
  const input = motionInput(def);
  let anim = '';
  let map = '';
  let text = '';
  try { anim = exerciseAnimation(input, { size, label: `${def.name} – Bewegungsablauf` }); } catch (e) { anim = ''; }
  try { map = bodyMap(input, { size }); } catch (e) { map = ''; }
  try { text = regionsText(input); } catch (e) { text = ''; }
  return `
    <div class="tr-visual">
      ${anim ? `<div class="exa-wrap tr-visual-anim">${anim}</div>` : ''}
      ${map ? `<div class="bm-wrap tr-visual-map">${map}</div>` : ''}
    </div>
    ${text || map ? `<div class="tr-muscles">
      ${text ? `<p class="bm-text">${esc(text)}</p>` : ''}
      ${map ? bodyMapLegend() : ''}
    </div>` : ''}`;
}

function bodyweightSetting() {
  const kg = num(store.settings().bodyweight);
  return kg >= 30 && kg <= 300 ? kg : 75;
}

/** Startgewicht-Schätzung für Übungen ohne eigenen Verlauf (null bei Körpergewicht/Cardio/eigenen Übungen). */
function startEstimate(def, { excludeId = null, history = null } = {}) {
  if (!def || def.custom || def.missing || !findExercise(def.id)) return null;
  try {
    const hist = history || buildExerciseHistory(store.where('workouts', (w) => Boolean(w.endedAt)), { excludeId });
    const sex = store.settings().sex === 'f' ? 'f' : 'm';
    const est = estimateStartWeight(def.id, hist, bodyweightSetting(), { sex });
    return est && isNum(est.weight) ? est : null;
  } catch (e) {
    return null;
  }
}

function estimateBasisText(est) {
  if (!est) return '';
  if (est.source === 'history') return 'Basierend auf deinem letzten Training';
  if (est.source === 'related') return `Basierend auf ${est.basis}`;
  return 'Basierend auf deinem Körpergewicht (Anfänger-Faustwert)';
}

/** 'Letztes Mal'-Kurztext: bester Satz + wann. */
function lastTimeText(session, def) {
  if (!session) return '';
  const st = setsStats(session.sets);
  const kind = kindFor(def, session.sets);
  let main = '';
  if (kind === 'weight' && st.heavy) main = setLong(st.heavy, def);
  else if (kind === 'assisted') {
    const best = session.sets.reduce((a, b) => (num(b.weight) < num(a.weight) || (num(b.weight) === num(a.weight) && num(b.reps) > num(a.reps)) ? b : a), session.sets[0]);
    main = setLong(best, def);
  } else main = setsSummary(session.sets, def);
  const when = relAgo(session.workout.date);
  return when ? `${main} (${when})` : main;
}

/** Empfehlung für heute: Progression aus dem Verlauf, sonst geschätztes Startgewicht. */
function recommendation(def, sessions, { excludeId = null } = {}) {
  if (sessions.length && knowsLoad(sessions[0].sets)) {
    const s = suggestProgression(sessions[0].sets, def.repRange || '', def);
    return s && s.text ? { text: s.text, action: s.action, basis: 'Basierend auf deiner letzten Einheit', confidence: '' } : null;
  }
  const est = startEstimate(def, { excludeId });
  if (est) {
    return {
      text: est.text,
      action: 'start',
      basis: estimateBasisText(est),
      confidence: est.confidence || ''
    };
  }
  const s = suggestProgression([], def.repRange || '', def);
  return s && s.text ? { text: s.text, action: s.action || 'start', basis: '', confidence: '' } : null;
}

function chartOptions(kind, compact) {
  const opts = metricOptions(kind);
  return compact && kind === 'weight' ? opts.filter(([k]) => k !== 'volume') : opts;
}

function exerciseChartHTML(def, sessions, metric, height = 160) {
  const data = sessions.slice(0, CHART_SESSIONS).reverse()
    .map((s) => ({ label: fmtDate(s.workout.date, 'short'), value: metricValue(metric, setsStats(s.sets)) }));
  return line({ data, height, unit: metricUnit(metric, def) });
}

/** Rekorde einer Übung → [[label, value, sub]] */
function prItems(def, sessions) {
  if (!sessions.length) return [];
  const allSets = sessions.flatMap((s) => s.sets);
  const kind = kindFor(def, allSets);
  const st = setsStats(allSets);
  const prs = [];
  const dateOf = (set) => {
    const s = sessions.find((x) => x.sets.includes(set));
    return s ? relDay(s.workout.date) : '';
  };
  if (kind === 'weight') {
    if (st.heavy) prs.push(['Schwerstes Gewicht', setLong(st.heavy, def), dateOf(st.heavy)]);
    if (st.e1rmSet) prs.push(['Bestes 1RM (geschätzt)', kgText(st.e1rm, 1), `aus ${setLong(st.e1rmSet, def)}`]);
    if (st.repsSet) prs.push(['Meiste Wdh.', setLong(st.repsSet, def), dateOf(st.repsSet)]);
    let best = null;
    sessions.forEach((s) => {
      const v = setsStats(s.sets).vol;
      if (!best || v > best.v) best = { v, s };
    });
    if (best && best.v > 0) prs.push(['Bestes Volumen', volText(best.v), relDay(best.s.workout.date)]);
  } else {
    if (st.repsSet) prs.push([kind === 'time' ? 'Längster Satz' : 'Meiste Wdh.', setLong(st.repsSet, def), dateOf(st.repsSet)]);
    if (kind === 'assisted') {
      const known = allSets.filter((s) => isNum(s.weight));
      const least = known.reduce((a, b) => (num(b.weight) < num(a.weight) ? b : a), known[0]);
      if (least) prs.push(['Wenigste Hilfe', kgText(num(least.weight)), dateOf(least)]);
    }
    let best = null;
    sessions.forEach((s) => {
      const v = setsStats(s.sets).totalReps;
      if (!best || v > best.v) best = { v, s };
    });
    if (best) prs.push([kind === 'time' ? 'Meiste Zeit in einer Einheit' : 'Meiste Wdh. in einer Einheit', `${fmt.int(best.v)}${kind === 'time' ? unitSuffix(def) : `${NBSP}Wdh.`}`, relDay(best.s.workout.date)]);
  }
  return prs;
}

function prListHTML(prs) {
  return `<div class="list">${prs.map(([label, value, sub]) => `
    <div class="list-item">
      <span class="li-icon tr-pr-icon">${icon('trophy', { size: 18 })}</span>
      <span class="li-main"><span class="li-title">${esc(label)}</span>${sub ? `<span class="li-sub">${esc(sub)}</span>` : ''}</span>
      <span class="li-end tr-pr-value num">${esc(value)}</span>
    </div>`).join('')}</div>`;
}

function recoHTML(reco) {
  if (!reco) return '';
  return `
    <div class="tr-reco" data-action="${esc(reco.action || '')}">
      <div class="tr-reco-label">${icon(suggIcon(reco.action), { size: 15 })}Empfohlen heute</div>
      <p class="tr-reco-text">${esc(reco.text)}</p>
      ${reco.basis || reco.confidence ? `<div class="tr-reco-basis">${esc(reco.basis)}${reco.confidence ? `<span class="badge">${esc(`Sicherheit: ${reco.confidence}`)}</span>` : ''}</div>` : ''}
    </div>`;
}

/**
 * Übungs-Detail als Sheet (überall beim Antippen einer Übung).
 * excludeId: laufendes Workout, damit es nicht als „letztes Mal“ zählt.
 * pick: { selected, toggle() } – aus der Übungsauswahl geöffnet: Knopf wählt aus statt wegzunavigieren.
 */
function openExerciseDetail(exerciseId, fallbackName = '', { excludeId = null, allowAdd = true, pick = null } = {}) {
  const sessions = historyIndex({ exclude: excludeId }).get(exerciseId) || [];
  const def = getDef(exerciseId, fallbackName || (sessions[0] && sessions[0].name) || '');
  const name = def.missing ? (fallbackName || (sessions[0] && sessions[0].name) || def.name) : def.name;
  const allSets = sessions.flatMap((s) => s.sets);
  const kind = kindFor(def, allSets);
  const options = chartOptions(kind, true);
  let metric = options[0][0];
  const reco = def.missing ? null : recommendation(def, sessions, { excludeId });
  const prs = prItems(def, sessions).slice(0, 3);
  const meta = [def.equipment, LEVEL_LABELS[def.level] || '', def.custom ? 'Eigene Übung' : ''].filter(Boolean).join(' · ');
  const hasInfo = (def.tips && def.tips.length) || def.startHint || (def.mistakes && def.mistakes.length);
  const running = runningWorkout();
  const canAdd = allowAdd && running && running.id !== excludeId && !def.missing
    && !(running.exercises || []).some((ex) => ex.exerciseId === exerciseId);

  const body = `
    <div class="tr-detail">
      ${meta ? `<div class="tr-detail-meta">${esc(meta)}</div>` : ''}
      ${def.missing ? '' : exerciseVisualHTML(def)}
      <div class="tr-facts">
        <div class="tr-fact">
          <span class="tr-fact-label">${icon('history', { size: 15 })}Letztes Mal</span>
          <span class="tr-fact-value num">${sessions.length ? esc(lastTimeText(sessions[0], def)) : 'Noch nicht trainiert'}</span>
        </div>
      </div>
      ${recoHTML(reco)}
      ${sessions.length ? `
        <div class="tr-detail-sec">
          <div class="tr-detail-h">Verlauf</div>
          ${options.length > 1 ? `<div class="segmented sm" role="tablist" aria-label="Kennzahl">${options.map(([k, l]) => `<button type="button" role="tab" class="${metric === k ? 'active' : ''}" aria-selected="${metric === k}" data-metric="${k}">${esc(k === 'weight' ? 'Bestes Gewicht' : k === 'e1rm' ? 'Geschätztes 1RM' : l)}</button>`).join('')}</div>` : ''}
          <div class="tr-chart" data-ref="chart">${exerciseChartHTML(def, sessions, metric)}</div>
          ${sessions.length < 2 ? '<p class="tr-hint">Ab der zweiten Einheit siehst du hier, wie sich deine Werte entwickeln.</p>' : ''}
        </div>` : ''}
      ${prs.length ? `<div class="tr-detail-sec"><div class="tr-detail-h">Rekorde</div>${prListHTML(prs)}</div>` : ''}
      <details class="card tr-details tr-detail-tips">
        <summary>${icon('book', { size: 18 })}<span>Technik & Tipps</span>${icon('chevron-down', { size: 18, cls: 'tr-details-chev' })}</summary>
        <div class="tr-details-body">${hasInfo || def.custom ? infoHTML(def, { tags: false }) : '<p class="tr-hint">Für diese Übung sind keine Tipps hinterlegt.</p>'}</div>
      </details>
    </div>`;

  let footer = null;
  if (pick) footer = `<button type="button" class="btn ${pick.selected ? '' : 'primary '}block" data-act="detail-pick">${icon(pick.selected ? 'x' : 'plus', { size: 18 })}${pick.selected ? 'Auswahl entfernen' : 'Auswählen'}</button>`;
  else if (!def.missing || sessions.length) footer = `${canAdd ? `<button type="button" class="btn" data-act="detail-add">${icon('plus', { size: 18 })}Zum Workout</button>` : ''}<a class="btn${canAdd ? '' : ' block'}" href="${esc(href({ exercise: exerciseId }))}" data-act="detail-more">${icon('chart', { size: 18 })}Alle Sätze</a>`;

  const sheet = openSheet({ title: name, body, footer, full: true, className: SHEET_CLASS });
  sheet.el.addEventListener('click', (e) => {
    const t = e.target instanceof Element ? e.target : null;
    if (!t) return;
    const m = t.closest('[data-metric]');
    if (m) {
      metric = m.dataset.metric;
      sheet.body.querySelectorAll('[data-metric]').forEach((b) => {
        const on_ = b === m;
        b.classList.toggle('active', on_);
        b.setAttribute('aria-selected', String(on_));
      });
      const chart = sheet.body.querySelector('[data-ref="chart"]');
      if (chart) chart.innerHTML = exerciseChartHTML(def, sessions, metric);
      return;
    }
    if (t.closest('[data-act="detail-pick"]')) {
      sheet.close();
      pick.toggle();
      return;
    }
    if (t.closest('[data-act="detail-more"]')) {
      sheet.close();
      return;
    }
    if (t.closest('[data-act="detail-add"]')) {
      const cur = runningWorkout();
      if (!cur || def.missing) return;
      store.update('workouts', cur.id, { exercises: (cur.exercises || []).concat([newWorkoutExercise(def)]) });
      sheet.close();
      toast(`${def.name} hinzugefügt`, { type: 'success' });
      navigate('training', { workout: cur.id });
    }
  });
  return sheet;
}

/** Mini-Verlauf (Sparkline) des besten Gewichts bzw. der meisten Wdh. pro Einheit. */
function sparkHTML(def, sessions) {
  const list = sessions.slice(0, SPARK_SESSIONS).reverse();
  if (list.length < 2) return '';
  const kind = kindFor(def, sessions.flatMap((s) => s.sets));
  const metric = kind === 'weight' ? 'weight' : kind === 'assisted' ? 'assist' : 'reps';
  const vals = list.map((s) => metricValue(metric, setsStats(s.sets)));
  const lo = Math.min(...vals);
  const hi = Math.max(...vals);
  const span = hi - lo || 1;
  const W = 64;
  const H = 24;
  const pts = vals.map((v, i) => {
    const x = (i * W) / (vals.length - 1);
    const y = hi === lo ? H / 2 : H - 3 - ((v - lo) / span) * (H - 6);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  const better = metric === 'assist' ? vals[vals.length - 1] < vals[0] : vals[vals.length - 1] > vals[0];
  const last = pts[pts.length - 1].split(',');
  return `<svg class="tr-spark${better ? ' up' : ''}" viewBox="-2 -2 ${W + 4} ${H + 4}" width="${W}" height="${H}" aria-hidden="true" focusable="false"><polyline points="${pts.join(' ')}" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"/><circle cx="${last[0]}" cy="${last[1]}" r="2.4" fill="currentColor"/></svg>`;
}

// ---------------------------------------------------------------------------
// Satz-Editor (aktives Workout & Bearbeiten abgeschlossener Workouts)
// ---------------------------------------------------------------------------

function suggIcon(action) {
  switch (action) {
    case 'increase': return 'trending-up';
    case 'decrease': return 'trending-down';
    case 'start': return 'sparkles';
    case 'harder': return 'zap';
    default: return 'target';
  }
}

function createEditor({ root, session, mode, onStats = () => {} }) {
  const active = mode === 'active';
  const ctx = new Map();
  let hist = new Map();
  let estHist = null;
  const W = () => session.w;
  const estimateHistory = () => {
    if (!estHist) estHist = buildExerciseHistory(store.where('workouts', (w) => Boolean(w.endedAt) && w.id !== W().id));
    return estHist;
  };

  /** Ohne eigenen Verlauf: geschätztes Startgewicht als Vorschlag (sonst Progression aus exercises.js). */
  function startSuggestionFor(def, range) {
    const est = startEstimate(def, { history: estimateHistory() });
    if (!est) return suggestProgression([], range, def);
    const load = def.assisted
      ? `${kgText(est.weight)} Unterstützung`
      : `${kgText(est.weight)}${est.perHand ? ' pro Hand' : ''}`;
    return {
      weight: est.weight,
      reps: est.reps,
      action: 'start',
      text: `Vorschlag: ${load} × ${fmt.int(est.reps)} – ${estimateBasisText(est)}.`
    };
  }
  const listEl = () => root.querySelector('[data-ref="exlist"]');

  function placeholders(ex, i) {
    const c = ctx.get(ex.uid);
    if (!c) return { w: '', r: '' };
    const before = i > 0 ? ex.sets[i - 1] : null;
    const prev = c.prevSets[i] || c.prevSets[c.prevSets.length - 1] || null;
    let w = '';
    let r = '';
    if (before && isNum(before.weight)) w = Number(before.weight);
    else if (c.sugg && isNum(c.sugg.weight)) w = Number(c.sugg.weight);
    else if (prev && isNum(prev.weight)) w = Number(prev.weight);
    if (before && isNum(before.reps) && num(before.reps) > 0) r = Number(before.reps);
    else if (c.sugg && isNum(c.sugg.reps)) r = Number(c.sugg.reps);
    else if (prev && isNum(prev.reps)) r = Number(prev.reps);
    if (w === '' && (c.def.type === 'bodyweight' || unitOf(c.def) !== 'reps')) w = 0;
    return { w, r };
  }

  function rowHTML(ex, s, i) {
    const c = ctx.get(ex.uid);
    const def = c.def;
    const showW = usesWeight(def);
    const prev = c.prevSets[i] || null;
    const ph = placeholders(ex, i);
    const done = active && Boolean(s.done);
    const n = i + 1;
    return `
      <div class="tr-set${done ? ' done' : ''}" data-i="${i}">
        <button type="button" class="tr-set-no" data-act="set-menu" aria-label="Satz ${n}: Optionen">${n}</button>
        <button type="button" class="tr-prev" data-act="use-prev" ${prev ? `aria-label="${esc(`Letztes Mal: ${setLong(prev, def)} – übernehmen`)}"` : 'disabled aria-label="Kein Wert vom letzten Mal"'}>${prev ? esc(setShort(prev, def)) : '–'}</button>
        ${showW ? `<input class="tr-in num" data-f="weight" type="text" inputmode="decimal" enterkeyhint="next" autocomplete="off" maxlength="7" value="${esc(inputVal(s.weight))}" placeholder="${esc(inputVal(ph.w))}" aria-label="${esc(`${weightHead(def)} Satz ${n}`)}">` : ''}
        <input class="tr-in num" data-f="reps" type="text" inputmode="numeric" enterkeyhint="done" autocomplete="off" maxlength="6" value="${esc(inputVal(s.reps))}" placeholder="${esc(inputVal(ph.r))}" aria-label="${esc(`${repsHead(def)} Satz ${n}`)}">
        ${active ? `<button type="button" class="check${done ? ' on' : ''}" data-act="toggle" role="checkbox" aria-checked="${done}" aria-label="Satz ${n} erledigt"></button>` : ''}
      </div>`;
  }

  function cardHTML(ex) {
    const def = getDef(ex.exerciseId, ex.name);
    const sessions = hist.get(ex.exerciseId) || [];
    const last = sessions[0] || null;
    const prevSets = last ? last.sets : [];
    const range = ex.repRange || def.repRange || '';
    const sugg = active ? (last && knowsLoad(prevSets) ? suggestProgression(prevSets, range, def) : startSuggestionFor(def, range)) : null;
    ctx.set(ex.uid, { def, prevSets, sugg, last });
    const showW = usesWeight(def);
    const name = def.missing ? (ex.name || def.name) : def.name;
    const meta = [def.muscle, range ? `${rangeText(range)} ${repsHead(def)}` : ''].filter(Boolean).join(' · ');
    const cls = ['card', 'tr-ex', showW ? '' : 'no-weight', active ? '' : 'no-check'].filter(Boolean).join(' ');
    return `
      <article class="${cls}" data-uid="${esc(ex.uid)}">
        <div class="tr-ex-head">
          <button type="button" class="tr-ex-title" data-act="ex-info">
            <span class="tr-ex-name">${esc(name)}</span>
            ${meta ? `<span class="tr-ex-meta">${esc(meta)}</span>` : ''}
          </button>
          <button type="button" class="icon-btn plain sm" data-act="ex-menu" aria-label="${esc(`Optionen für ${name}`)}">${icon('more')}</button>
        </div>
        ${last ? `<div class="tr-ex-line tr-ex-last">${icon('history', { size: 15 })}<span>Letztes Mal (${esc(relDay(last.workout.date))}): ${esc(setsSummary(prevSets, def))}</span></div>` : ''}
        ${sugg && sugg.text ? `<div class="tr-ex-line tr-ex-sugg" data-action="${esc(sugg.action)}">${icon(suggIcon(sugg.action), { size: 15 })}<span>${esc(sugg.text)}</span></div>` : ''}
        ${ex.note ? `<button type="button" class="tr-ex-line tr-ex-note" data-act="ex-note">${icon('note', { size: 15 })}<span>${esc(ex.note)}</span></button>` : ''}
        <div class="tr-sets">
          <div class="tr-set tr-set-head" aria-hidden="true">
            <span>Satz</span><span>Vorher</span>${showW ? `<span>${esc(weightHead(def))}</span>` : ''}<span>${esc(repsHead(def))}</span>${active ? `<span>${icon('check', { size: 15 })}</span>` : ''}
          </div>
          <div class="tr-rows">${ex.sets.map((s, i) => rowHTML(ex, s, i)).join('')}</div>
        </div>
        <button type="button" class="btn ghost sm block tr-add-set" data-act="add-set">${icon('plus', { size: 18 })}Satz hinzufügen</button>
      </article>`;
  }

  function emptyHTML() {
    return `
      <div class="empty tr-ex-empty">
        <div class="empty-icon">${icon('dumbbell')}</div>
        <div class="empty-title">Noch keine Übungen</div>
        <div class="empty-text">Füg deine erste Übung hinzu – Gewicht und Wiederholungen trägst du direkt hier ein.</div>
      </div>`;
  }

  function refreshHistory() {
    hist = active ? historyIndex({ exclude: W().id }) : historyIndex({ before: W() });
    estHist = null;
  }

  function renderList() {
    const el = listEl();
    if (!el) return;
    refreshHistory();
    ctx.clear();
    const list = W().exercises || [];
    el.innerHTML = list.length ? list.map(cardHTML).join('') : emptyHTML();
    onStats();
  }

  function cardEl(uid) {
    return Array.from(root.querySelectorAll('.tr-ex[data-uid]')).find((c) => c.dataset.uid === uid) || null;
  }

  function rerenderCard(uid) {
    const ex = W().exercises.find((e) => e.uid === uid);
    const el = cardEl(uid);
    if (!ex || !el) {
      renderList();
      return;
    }
    el.replaceWith(h(cardHTML(ex)));
    onStats();
  }

  function locate(el) {
    const card = el.closest('.tr-ex[data-uid]');
    if (!card || !root.contains(card)) return null;
    const exIdx = W().exercises.findIndex((e) => e.uid === card.dataset.uid);
    if (exIdx === -1) return null;
    const ex = W().exercises[exIdx];
    const row = el.closest('.tr-set[data-i]');
    const i = row ? Number(row.dataset.i) : -1;
    return { card, ex, exIdx, row, i, set: i >= 0 ? ex.sets[i] || null : null, c: ctx.get(ex.uid) };
  }

  function refreshPlaceholders(L) {
    L.card.querySelectorAll('.tr-rows .tr-set[data-i]').forEach((row) => {
      const j = Number(row.dataset.i);
      if (j <= L.i) return;
      const ph = placeholders(L.ex, j);
      const wIn = row.querySelector('[data-f="weight"]');
      const rIn = row.querySelector('[data-f="reps"]');
      if (wIn) wIn.placeholder = inputVal(ph.w);
      if (rIn) rIn.placeholder = inputVal(ph.r);
    });
  }

  function setRowDone(row, done) {
    row.classList.toggle('done', done);
    const chk = row.querySelector('[data-act="toggle"]');
    if (chk) {
      chk.classList.toggle('on', done);
      chk.setAttribute('aria-checked', String(done));
    }
  }

  function parseField(field, raw) {
    if (raw === '') return { ok: true, value: null };
    const v = fmt.parse(raw);
    const max = field === 'weight' ? MAX_WEIGHT : MAX_REPS;
    if (v === null || v < 0 || v > max) return { ok: false };
    return { ok: true, value: field === 'reps' ? Math.round(v) : round2(v) };
  }

  function onInput(e, input) {
    const L = locate(input);
    if (!L || !L.set) return;
    const field = input.dataset.f;
    const res = parseField(field, input.value.trim());
    input.classList.toggle('invalid', !res.ok);
    if (!res.ok) return;
    L.set[field] = res.value;
    refreshPlaceholders(L);
    session.saveSoon();
    if (field === 'reps') onStats();
  }

  function onBlur(e, input) {
    const L = locate(input);
    if (!L || !L.set) return;
    const field = input.dataset.f;
    input.value = inputVal(L.set[field]);
    input.classList.remove('invalid');
    session.flush();
  }

  function onKeydown(e, input) {
    if (e.key !== 'Enter' || e.isComposing) return;
    e.preventDefault();
    const all = Array.from(root.querySelectorAll('.tr-in'));
    const next = all[all.indexOf(input) + 1];
    if (next) next.focus();
    else input.blur();
  }

  function toggleSet(L) {
    const s = L.set;
    const def = L.c.def;
    if (s.done) {
      s.done = false;
      setRowDone(L.row, false);
      session.saveNow();
      onStats();
      return;
    }
    const ph = placeholders(L.ex, L.i);
    const wIn = L.row.querySelector('[data-f="weight"]');
    const rIn = L.row.querySelector('[data-f="reps"]');
    let reps = isNum(s.reps) && num(s.reps) > 0 ? Number(s.reps) : (isNum(ph.r) && num(ph.r) > 0 ? Number(ph.r) : null);
    if (reps === null) {
      toast(unitOf(def) === 'reps' ? 'Trag zuerst die Wiederholungen ein.' : 'Trag zuerst die Dauer ein.');
      if (rIn) rIn.focus();
      return;
    }
    let weight = isNum(s.weight) ? Number(s.weight) : null;
    if (usesWeight(def) && weight === null) {
      if (isNum(ph.w)) weight = Number(ph.w);
      else if (def.type === 'weight' && !def.assisted && unitOf(def) === 'reps') {
        toast('Trag zuerst das Gewicht ein.');
        if (wIn) wIn.focus();
        return;
      } else weight = 0;
    }
    if (!usesWeight(def)) weight = isNum(s.weight) ? Number(s.weight) : 0;
    reps = Math.round(reps);
    s.reps = reps;
    s.weight = weight;
    s.done = true;
    if (wIn) wIn.value = inputVal(weight);
    if (rIn) rIn.value = inputVal(reps);
    setRowDone(L.row, true);
    refreshPlaceholders(L);
    haptic(15);
    primeAudio();
    session.saveNow();
    onStats();
    startRest(store.settings().restTimer);
  }

  function usePrev(L) {
    const prev = L.c && L.c.prevSets[L.i];
    if (!prev) return;
    if (usesWeight(L.c.def)) L.set.weight = isNum(prev.weight) ? Number(prev.weight) : null;
    L.set.reps = isNum(prev.reps) ? Number(prev.reps) : null;
    const wIn = L.row.querySelector('[data-f="weight"]');
    const rIn = L.row.querySelector('[data-f="reps"]');
    if (wIn) wIn.value = inputVal(L.set.weight);
    if (rIn) rIn.value = inputVal(L.set.reps);
    refreshPlaceholders(L);
    haptic();
    session.saveSoon();
  }

  function addSet(L) {
    const ex = L.ex;
    const last = ex.sets[ex.sets.length - 1];
    const s = {
      weight: last && isNum(last.weight) ? Number(last.weight) : null,
      reps: last && isNum(last.reps) && num(last.reps) > 0 ? Number(last.reps) : null,
      done: !active
    };
    ex.sets.push(s);
    const rows = L.card.querySelector('.tr-rows');
    if (rows && ctx.has(ex.uid)) rows.append(h(rowHTML(ex, s, ex.sets.length - 1)));
    else rerenderCard(ex.uid);
    haptic();
    session.saveNow();
    onStats();
  }

  async function setMenu(L) {
    const n = L.i + 1;
    const choice = await actionSheet({
      title: `Satz ${n}`,
      actions: [
        { label: 'Satz duplizieren', value: 'dup', icon: icon('copy') },
        { label: 'Satz löschen', value: 'del', icon: icon('trash'), danger: true }
      ]
    });
    const ex = W().exercises.find((e) => e.uid === L.ex.uid);
    if (!ex || !ex.sets[L.i]) return;
    if (choice === 'dup') {
      const src = ex.sets[L.i];
      ex.sets.splice(L.i + 1, 0, { weight: src.weight, reps: src.reps, done: active ? false : true });
    } else if (choice === 'del') {
      ex.sets.splice(L.i, 1);
    } else {
      return;
    }
    session.saveNow();
    rerenderCard(ex.uid);
  }

  async function editExNote(ex) {
    const v = await formSheet({
      title: 'Notiz zur Übung',
      fields: [{ name: 'note', label: 'Notiz', type: 'textarea', value: ex.note || '', rows: 3, maxlength: 300, placeholder: 'z. B. Sitz auf Stufe 4, Griff eng' }]
    });
    if (!v) return;
    ex.note = String(v.note || '').trim().slice(0, 300);
    session.saveNow();
    rerenderCard(ex.uid);
  }

  async function replaceExercise(ex) {
    const ids = await pickExercises({ title: 'Übung ersetzen', multi: false, exclude: W().exercises.map((e) => e.exerciseId) });
    if (!ids.length) return;
    const def = getDef(ids[0]);
    if (def.missing) return;
    ex.exerciseId = def.id;
    ex.name = def.name;
    ex.repRange = def.repRange || '';
    ex.sets = ex.sets.map(() => ({ weight: null, reps: null, done: !active }));
    if (!ex.sets.length) ex.sets = newWorkoutExercise(def, DEFAULT_SETS, '', !active).sets;
    session.saveNow();
    renderList();
  }

  function moveExercise(idx, dir) {
    const list = W().exercises;
    const j = idx + dir;
    if (j < 0 || j >= list.length) return;
    const [item] = list.splice(idx, 1);
    list.splice(j, 0, item);
    session.saveNow();
    renderList();
    const el = cardEl(item.uid);
    if (el) el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }

  function removeExercise(idx) {
    const list = W().exercises;
    const [removed] = list.splice(idx, 1);
    if (!removed) return;
    session.saveNow();
    renderList();
    const def = getDef(removed.exerciseId, removed.name);
    toast(`${def.missing ? removed.name : def.name} entfernt`, {
      actionText: 'Rückgängig',
      onAction: () => {
        if (session.disposed || !session.w) return;
        const cur = session.w.exercises;
        cur.splice(Math.min(idx, cur.length), 0, removed);
        session.saveNow();
        if (root.isConnected) renderList();
      }
    });
  }

  async function exMenu(L) {
    const total = W().exercises.length;
    const def = L.c ? L.c.def : getDef(L.ex.exerciseId, L.ex.name);
    const choice = await actionSheet({
      title: def.missing ? L.ex.name : def.name,
      actions: [
        { label: 'Details, Muskeln & Technik', value: 'info', icon: icon('info') },
        { label: 'Fortschritt ansehen', value: 'progress', icon: icon('chart') },
        { label: L.ex.note ? 'Notiz bearbeiten' : 'Notiz hinzufügen', value: 'note', icon: icon('note') },
        { label: 'Nach oben', value: 'up', icon: icon('arrow-up'), disabled: L.exIdx === 0 },
        { label: 'Nach unten', value: 'down', icon: icon('arrow-down'), disabled: L.exIdx >= total - 1 },
        { label: 'Übung ersetzen', value: 'replace', icon: icon('repeat') },
        { label: 'Übung entfernen', value: 'remove', icon: icon('trash'), danger: true }
      ]
    });
    const idx = W().exercises.findIndex((e) => e.uid === L.ex.uid);
    if (idx === -1) return;
    const ex = W().exercises[idx];
    switch (choice) {
      case 'info': openExerciseDetail(ex.exerciseId, ex.name, { excludeId: active ? W().id : null, allowAdd: false }); break;
      case 'progress': session.saveNow(); navigate('training', { exercise: ex.exerciseId }); break;
      case 'note': editExNote(ex); break;
      case 'up': moveExercise(idx, -1); break;
      case 'down': moveExercise(idx, 1); break;
      case 'replace': replaceExercise(ex); break;
      case 'remove': removeExercise(idx); break;
      default: break;
    }
  }

  async function addExercises() {
    const ids = await pickExercises({ exclude: W().exercises.map((e) => e.exerciseId) });
    if (!ids.length || session.disposed) return;
    const added = ids.map((id) => getDef(id)).filter((d) => !d.missing).map((def) => newWorkoutExercise(def, DEFAULT_SETS, '', !active));
    if (!added.length) return;
    W().exercises.push(...added);
    session.saveNow();
    renderList();
    const el = cardEl(added[0].uid);
    if (el) el.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }

  const offs = [
    on(root, 'input', '.tr-in', onInput),
    on(root, 'focusout', '.tr-in', onBlur),
    on(root, 'keydown', '.tr-in', onKeydown),
    on(root, 'click', '[data-act]', (e, el) => {
      const act = el.dataset.act;
      if (act === 'add-ex') {
        addExercises();
        return;
      }
      const L = locate(el);
      if (!L) return;
      switch (act) {
        case 'ex-info': openExerciseDetail(L.ex.exerciseId, L.ex.name, { excludeId: active ? W().id : null, allowAdd: false }); break;
        case 'ex-menu': exMenu(L); break;
        case 'ex-note': editExNote(L.ex); break;
        case 'add-set': addSet(L); break;
        case 'set-menu': if (L.set) setMenu(L); break;
        case 'use-prev': if (L.set) usePrev(L); break;
        case 'toggle': if (L.set && active) toggleSet(L); break;
        default: break;
      }
    })
  ];

  return {
    renderList,
    addExercises,
    destroy() { offs.forEach((off) => off()); }
  };
}

// ---------------------------------------------------------------------------
// Ansicht: aktives Workout
// ---------------------------------------------------------------------------

function setCounts(w) {
  let done = 0;
  let total = 0;
  (w.exercises || []).forEach((ex) => (ex.sets || []).forEach((s) => {
    total++;
    if (s && s.done) done++;
  }));
  return { done, total };
}

function mountActive(root, id) {
  const session = createSession(id);
  const W = () => session.w;

  root.innerHTML = `
    <header class="view-header compact tr-head">
      <a class="vh-back" href="#training">${icon('chevron-left')}<span>Training</span></a>
      <h1 class="vh-title"><button type="button" class="tr-title-btn" data-act="rename" data-ref="title">${esc(W().name)}</button></h1>
      <div class="vh-sub tr-head-sub"><span class="tr-live-dot" aria-hidden="true"></span><span class="num" data-ref="clock">0:00</span><span data-ref="progress"></span></div>
      <div class="vh-actions">
        <button type="button" class="icon-btn" data-act="w-menu" aria-label="Weitere Optionen">${icon('more')}</button>
        <button type="button" class="btn primary sm" data-act="finish">Beenden</button>
      </div>
    </header>
    <div class="view-body">
      <div data-ref="wnote"></div>
      <div class="tr-exlist" data-ref="exlist"></div>
      <button type="button" class="btn block lg tr-add-ex" data-act="add-ex">${icon('plus')}Übung hinzufügen</button>
      <div class="tr-finish-area">
        <button type="button" class="btn primary block lg" data-act="finish">${icon('check')}Workout beenden</button>
        <button type="button" class="btn block lg" data-act="quick-done">${icon('check-square')}Als erledigt eintragen</button>
        <p class="tr-hint center">Füllt offene Sätze mit den Werten vom letzten Mal – 1${NBSP}Stunde, Ende jetzt.</p>
        <button type="button" class="btn ghost block danger-text" data-act="discard">Workout verwerfen</button>
      </div>
    </div>
    ${restBarHTML()}`;

  const ref = (name) => root.querySelector(`[data-ref="${name}"]`);

  const updateStats = () => {
    const el = ref('progress');
    if (!el) return;
    const { done, total } = setCounts(W());
    el.textContent = total ? ` · ${done}/${total} Sätze` : '';
  };

  const updateClock = () => {
    const el = ref('clock');
    if (el) el.textContent = fmt.mmss((Date.now() - num(W().startedAt)) / 1000);
  };

  const renderNote = () => {
    const el = ref('wnote');
    if (!el) return;
    el.innerHTML = W().note
      ? `<button type="button" class="card pad tr-wnote" data-act="w-note">${icon('note', { size: 16 })}<span>${esc(W().note)}</span></button>`
      : '';
  };

  const updateRestBar = () => {
    const bar = ref('rest');
    if (!bar) return;
    const on_ = rest.endAt > 0;
    bar.classList.toggle('show', on_);
    root.classList.toggle('tr-resting', on_);
    if (!on_) return;
    const ms = restRemaining();
    ref('rest-time').textContent = fmt.mmss(Math.ceil(ms / 1000));
    const pct = rest.total ? clamp(ms / (rest.total * 1000), 0, 1) * 100 : 0;
    ref('rest-fill').style.width = `${pct.toFixed(2)}%`;
  };

  const editor = createEditor({ root, session, mode: 'active', onStats: updateStats });
  editor.renderList();
  renderNote();
  updateClock();
  updateRestBar();

  const tick = setInterval(() => {
    updateClock();
    if (rest.endAt) {
      if (restRemaining() <= 0) checkRest();
      updateRestBar();
    }
  }, 500);
  rest.subs.add(updateRestBar);

  async function rename() {
    const v = await formSheet({
      title: 'Workout umbenennen',
      fields: [{ name: 'name', label: 'Name', type: 'text', value: W().name, required: true, maxlength: 60 }]
    });
    if (!v || session.disposed) return;
    session.commit({ name: cleanName(v.name) || W().name });
    const t = ref('title');
    if (t) t.textContent = W().name;
  }

  async function editNote() {
    const v = await formSheet({
      title: 'Notiz zum Workout',
      fields: [{ name: 'note', label: 'Notiz', type: 'textarea', value: W().note || '', rows: 4, maxlength: 500, placeholder: 'z. B. Wie hast du dich gefühlt?' }]
    });
    if (!v || session.disposed) return;
    session.commit({ note: String(v.note || '').trim().slice(0, 500) });
    renderNote();
  }

  async function discard() {
    const ok = await confirmDialog({
      title: 'Workout verwerfen?',
      message: 'Alle Übungen und Sätze dieses Workouts werden gelöscht.',
      confirmText: 'Verwerfen',
      danger: true
    });
    if (!ok || session.disposed) return;
    session.dispose();
    const undo = deleteWorkout(id);
    stopRest();
    navigate('training', null, { replace: true });
    if (undo) {
      toast('Workout verworfen', {
        actionText: 'Rückgängig',
        onAction: () => {
          undo();
          navigate('training', { workout: id });
        }
      });
    }
  }

  async function finish() {
    session.saveNow();
    const w = W();
    let pending = 0;
    let empty = 0;
    let done = 0;
    w.exercises.forEach((ex) => ex.sets.forEach((s) => {
      if (s.done && num(s.reps) > 0) done++;
      else if (num(s.reps) > 0) pending++;
      else empty++;
    }));

    let countPending = false;
    if (pending) {
      const choice = await actionSheet({
        title: pending === 1 ? '1 Satz ist nicht abgehakt' : `${pending} Sätze sind nicht abgehakt`,
        actions: [
          { label: 'Als erledigt zählen', value: 'count', sub: 'Die eingetragenen Werte werden gespeichert.', icon: icon('circle-check') },
          { label: 'Nicht abgehakte verwerfen', value: 'drop', sub: 'Nur abgehakte Sätze werden gespeichert.', icon: icon('trash'), danger: true }
        ]
      });
      if (!choice || session.disposed) return;
      countPending = choice === 'count';
    } else if (done) {
      const ok = await confirmDialog({
        title: 'Workout beenden?',
        message: `${plural(done, 'Satz', 'Sätze')} erledigt${empty ? ` – ${plural(empty, 'leerer Satz wird', 'leere Sätze werden')} entfernt` : ''}.`,
        confirmText: 'Beenden',
        cancelText: 'Weiter trainieren'
      });
      if (!ok || session.disposed) return;
    }

    const exercises = w.exercises.map((ex) => ({
      ...ex,
      sets: ex.sets
        .filter((s) => num(s.reps) > 0 && (s.done || countPending))
        .map((s) => ({ weight: isNum(s.weight) ? Number(s.weight) : 0, reps: Math.round(num(s.reps)), done: true }))
    })).filter((ex) => ex.sets.length);

    if (!exercises.length) {
      const ok = await confirmDialog({
        title: 'Keine Sätze erfasst',
        message: 'Du hast noch keinen Satz abgeschlossen. Willst du das Workout verwerfen?',
        confirmText: 'Verwerfen',
        cancelText: 'Weiter trainieren',
        danger: true
      });
      if (!ok || session.disposed) return;
      session.dispose();
      deleteWorkout(id);
      stopRest();
      navigate('training', null, { replace: true });
      toast('Workout verworfen');
      return;
    }

    const res = session.commit({ exercises, endedAt: Date.now() });
    if (!res) {
      toast('Speichern fehlgeschlagen.', { type: 'error' });
      return;
    }
    session.dispose();
    stopRest();
    syncWorkoutEvent(res, { create: true });
    pendingSummaryId = id;
    navigate('training', { workout: id }, { replace: true });
  }

  /** Alles abhaken: Eingetragenes bleibt, offene Sätze wie letztes Mal, Ende jetzt, Dauer 1 h. */
  function quickDone() {
    if (session.disposed) return;
    session.saveNow();
    const before = store.get('workouts', id);
    const { exercises, noWeight } = completeExercises(W().exercises || [], historyIndex({ exclude: id }), { keepRows: true });
    if (!before || !exercises.length) {
      toast('Füg zuerst Übungen hinzu.');
      return;
    }
    const slotsBefore = store.where('planSlots', (s) => s.workoutId === id);
    const res = session.commit({ ...quickTimes(), exercises });
    if (!res) {
      toast('Speichern fehlgeschlagen.', { type: 'error' });
      return;
    }
    session.dispose();
    stopRest();
    moveLinkedSlots(id, res.date);
    syncWorkoutEvent(res, { create: true });
    syncPlanSlots();
    haptic(15);
    navigate('training', { workout: id }, { replace: true });
    quickToast(res.name, noWeight, () => {
      if (!store.get('workouts', id)) return;
      store.removeMany('events', workoutEvents(id).map((e) => e.id));
      store.restore('workouts', before);
      store.restoreMany('planSlots', slotsBefore);
      syncPlanSlots();
      navigate('training', { workout: id }, { replace: true });
    });
  }

  async function workoutMenu() {
    const choice = await actionSheet({
      title: W().name,
      actions: [
        { label: 'Als erledigt eintragen', value: 'quick', sub: 'Offene Sätze wie letztes Mal', icon: icon('check-square') },
        { label: 'Umbenennen', value: 'rename', icon: icon('edit') },
        { label: W().note ? 'Notiz bearbeiten' : 'Notiz hinzufügen', value: 'note', icon: icon('note') },
        { label: 'Pausen-Timer starten', value: 'rest', icon: icon('timer'), sub: fmt.mmss(num(store.settings().restTimer) || 90) },
        { label: 'Als Vorlage speichern', value: 'template', icon: icon('bookmark') },
        { label: 'Workout verwerfen', value: 'discard', icon: icon('trash'), danger: true }
      ]
    });
    if (session.disposed) return;
    switch (choice) {
      case 'quick': quickDone(); break;
      case 'rename': rename(); break;
      case 'note': editNote(); break;
      case 'rest': primeAudio(); startRest(store.settings().restTimer); break;
      case 'template': session.saveNow(); saveAsTemplate(W()); break;
      case 'discard': discard(); break;
      default: break;
    }
  }

  const offClick = on(root, 'click', '[data-act]', (e, el) => {
    switch (el.dataset.act) {
      case 'rename': rename(); break;
      case 'w-note': editNote(); break;
      case 'w-menu': workoutMenu(); break;
      case 'finish': finish(); break;
      case 'quick-done': quickDone(); break;
      case 'discard': discard(); break;
      case 'rest-minus': adjustRest(-15); haptic(); break;
      case 'rest-plus': adjustRest(15); haptic(); break;
      case 'rest-skip': stopRest(); haptic(); break;
      default: break;
    }
  });

  const unsub = store.subscribe('workouts', () => {
    if (session.selfWrite || session.disposed) return;
    const fresh = store.get('workouts', id);
    if (!fresh) {
      session.dispose();
      navigate('training', null, { replace: true });
      return;
    }
    if (fresh.endedAt) {
      session.dispose();
      navigate('training', { workout: id }, { replace: true });
      return;
    }
    if (num(fresh.updatedAt) === num(session.w.updatedAt)) return;
    const focused = document.activeElement;
    if (focused && root.contains(focused) && focused.matches('input, textarea')) return;
    session.w = fresh;
    const t = ref('title');
    if (t) t.textContent = fresh.name;
    renderNote();
    editor.renderList();
  });

  const onHide = () => session.flush();
  const onVis = () => {
    if (document.visibilityState === 'hidden') session.flush();
    else {
      checkRest();
      updateClock();
      updateRestBar();
    }
  };
  window.addEventListener('pagehide', onHide);
  document.addEventListener('visibilitychange', onVis);

  return () => {
    session.flush();
    session.dispose();
    clearInterval(tick);
    rest.subs.delete(updateRestBar);
    offClick();
    unsub();
    editor.destroy();
    window.removeEventListener('pagehide', onHide);
    document.removeEventListener('visibilitychange', onVis);
  };
}

// ---------------------------------------------------------------------------
// Ansicht: abgeschlossenes Workout (lesen / bearbeiten) + Zusammenfassung
// ---------------------------------------------------------------------------

function durationStat(minutes) {
  const m = Math.round(minutes);
  if (m < 60) return { value: fmt.int(m), unit: 'min' };
  return { value: `${Math.floor(m / 60)}:${pad2(m % 60)}`, unit: 'h' };
}

function statsGridHTML(w) {
  const st = workoutStats(w);
  const d = durationStat(st.minutes);
  return `
    <div class="card pad grid-3 tr-stats">
      <div class="stat sm"><span class="stat-label">Dauer</span><span class="stat-value num">${esc(d.value)}<span class="stat-unit">${esc(d.unit)}</span></span></div>
      <div class="stat sm"><span class="stat-label">Volumen</span><span class="stat-value num">${esc(fmt.int(st.vol))}<span class="stat-unit">kg</span></span></div>
      <div class="stat sm"><span class="stat-label">Sätze</span><span class="stat-value num">${esc(fmt.int(st.sets))}</span></div>
    </div>`;
}

function openSummary(w) {
  const { records, firsts } = workoutRecords(w);
  const recordsHTML = records.length
    ? `<div class="tr-sheet-head">${icon('trophy', { size: 16 })}Neue Rekorde</div>
       <div class="list">${records.map((r) => `
         <div class="list-item">
           <span class="li-icon tr-pr-icon">${icon('trophy', { size: 18 })}</span>
           <span class="li-main">
             <span class="li-title">${esc(r.name)}</span>
             <span class="li-sub wrap">${esc(r.items.map((i) => `${i.label}: ${i.value}`).join(' · '))}</span>
           </span>
         </div>`).join('')}</div>`
    : `<p class="tr-hint center">${firsts
      ? 'Erste Einheit für diese Übungen – ab jetzt hast du Vergleichswerte für nächstes Mal.'
      : 'Keine neuen Rekorde diesmal – dranbleiben zahlt sich aus.'}</p>`;
  const sheet = openSheet({
    title: 'Workout gespeichert',
    body: `
      <div class="tr-sum">
        <div class="tr-sum-hero">
          <div class="empty-icon tr-sum-icon">${icon(records.length ? 'trophy' : 'circle-check', { size: 30 })}</div>
          <div class="tr-sum-title">${records.length ? 'Neue Rekorde – stark!' : 'Gut gemacht!'}</div>
          <div class="tr-sum-sub">${esc(w.name)} · ${esc(fmtDate(w.date, 'long'))}</div>
        </div>
        ${statsGridHTML(w)}
        ${recordsHTML}
      </div>`,
    footer: `<button type="button" class="btn" data-act="sum-tpl">${icon('bookmark', { size: 18 })}Als Vorlage</button><button type="button" class="btn primary" data-act="sum-done">Fertig</button>`,
    className: SHEET_CLASS
  });
  if (records.length) vibrate([30, 60, 30]);
  sheet.el.addEventListener('click', async (e) => {
    const btn = e.target instanceof Element ? e.target.closest('[data-act]') : null;
    if (!btn) return;
    if (btn.dataset.act === 'sum-done') sheet.close();
    if (btn.dataset.act === 'sum-tpl') {
      const fresh = store.get('workouts', w.id) || w;
      const tpl = await saveAsTemplate(fresh);
      if (tpl) sheet.close();
    }
  });
}

function readCardHTML(ex, prIds) {
  const def = getDef(ex.exerciseId, ex.name);
  const sets = workSets(ex);
  const name = def.missing ? ex.name : def.name;
  const showE1rm = kindFor(def, sets) === 'weight';
  const rows = sets.map((s, i) => {
    const e = showE1rm ? epley(num(s.weight), num(s.reps)) : 0;
    return `
      <div class="tr-rset">
        <span class="tr-set-no">${i + 1}</span>
        <span class="tr-rset-val num">${esc(setLong(s, def))}</span>
        <span class="tr-rset-extra">${e > 0 && num(s.reps) > 1 ? esc(`1RM ≈ ${kgText(e, 1)}`) : ''}</span>
      </div>`;
  }).join('');
  return `
    <article class="card tr-rex">
      <button type="button" class="tr-rex-head" data-act="rex-detail" data-ex="${esc(ex.exerciseId)}" data-name="${esc(name)}">
        <span class="tr-ex-title">
          <span class="tr-ex-name">${esc(name)}${prIds.has(ex.exerciseId) ? `<span class="badge accent tr-pr-badge">${icon('trophy', { size: 12 })}PR</span>` : ''}</span>
          ${def.muscle ? `<span class="tr-ex-meta">${esc(def.muscle)}</span>` : ''}
        </span>
        ${icon('chevron-right', { size: 18 })}
      </button>
      ${rows ? `<div class="tr-rsets">${rows}</div>` : '<p class="tr-hint">Keine Sätze gespeichert.</p>'}
      ${ex.note ? `<div class="tr-ex-line tr-ex-note">${icon('note', { size: 15 })}<span>${esc(ex.note)}</span></div>` : ''}
    </article>`;
}

function mountFinished(root, id) {
  const session = createSession(id);
  const W = () => session.w;
  let editing = false;

  const editor = createEditor({ root, session, mode: 'edit' });

  function renderRead() {
    const w = W();
    const { records } = workoutRecords(w);
    const prIds = new Set(records.map((r) => r.exerciseId));
    const exs = (w.exercises || []).filter((ex) => workSets(ex).length || ex.note);
    root.innerHTML = `
      <header class="view-header compact">
        <a class="vh-back" href="#training">${icon('chevron-left')}<span>Training</span></a>
        <h1 class="vh-title">${esc(w.name)}</h1>
        <div class="vh-sub">${esc(fmtDate(w.date, 'full'))}${num(w.startedAt) > 0 ? ` · ${esc(timeOf(w.startedAt))} Uhr` : ''}</div>
        <div class="vh-actions"><button type="button" class="icon-btn" data-act="w-menu" aria-label="Weitere Optionen">${icon('more')}</button></div>
      </header>
      <div class="view-body">
        <section class="section">${statsGridHTML(w)}</section>
        ${w.note ? `<section class="section"><button type="button" class="card pad tr-wnote" data-act="w-note">${icon('note', { size: 16 })}<span>${esc(w.note)}</span></button></section>` : ''}
        <section class="section">
          <div class="section-head">
            <h2 class="section-title">Übungen</h2>
            <button type="button" data-act="edit">${icon('edit', { size: 16 })}Bearbeiten</button>
          </div>
          ${exs.length ? `<div class="vstack gap-3">${exs.map((ex) => readCardHTML(ex, prIds)).join('')}</div>`
            : `<div class="card"><div class="empty"><div class="empty-title">Keine Sätze</div><div class="empty-text">Tippe auf „Bearbeiten“, um Übungen und Sätze nachzutragen.</div></div></div>`}
        </section>
        <section class="section vstack gap-2">
          <button type="button" class="btn block" data-act="repeat">${icon('repeat', { size: 18 })}Nochmal trainieren</button>
          <button type="button" class="btn block" data-act="template">${icon('bookmark', { size: 18 })}Als Vorlage speichern</button>
          <button type="button" class="btn ghost block danger-text" data-act="delete">${icon('trash', { size: 18 })}Workout löschen</button>
        </section>
      </div>`;
  }

  function renderEdit() {
    root.innerHTML = `
      <header class="view-header compact">
        <h1 class="vh-title">${esc(W().name)}</h1>
        <div class="vh-sub">Bearbeiten · ${esc(fmtDate(W().date, 'medium'))}</div>
        <div class="vh-actions"><button type="button" class="btn primary sm" data-act="edit-done">Fertig</button></div>
      </header>
      <div class="view-body">
        <div class="tr-exlist" data-ref="exlist"></div>
        <button type="button" class="btn block lg tr-add-ex" data-act="add-ex">${icon('plus')}Übung hinzufügen</button>
      </div>`;
    editor.renderList();
  }

  function render() {
    if (editing) renderEdit();
    else renderRead();
  }

  function cleanupSets() {
    const w = W();
    w.exercises = (w.exercises || []).map((ex) => ({
      ...ex,
      sets: (ex.sets || []).filter((s) => s && num(s.reps) > 0).map((s) => ({ weight: isNum(s.weight) ? Number(s.weight) : emptyWeight(getDef(ex.exerciseId, ex.name)), reps: Math.round(num(s.reps)), done: true }))
    })).filter((ex) => ex.sets.length || ex.note);
  }

  function stopEditing() {
    session.flush();
    cleanupSets();
    session.saveNow();
    editing = false;
    render();
    window.scrollTo(0, 0);
  }

  async function changeDate() {
    const v = await formSheet({
      title: 'Datum ändern',
      fields: [{ name: 'date', label: 'Datum', type: 'date', value: W().date, max: todayISO(), required: true }]
    });
    if (!v || session.disposed) return;
    if (!isValidISO(v.date)) {
      toast('Bitte wähle ein gültiges Datum.');
      return;
    }
    // Uhrzeit auf den neuen Tag verschieben (lokal, damit Zeitumstellungen die Uhrzeit nicht verschieben);
    // die Dauer bleibt erhalten.
    const start = new Date(num(W().startedAt));
    const target = parseISO(v.date);
    start.setFullYear(target.getFullYear(), target.getMonth(), target.getDate());
    const duration = Math.max(0, num(W().endedAt) - num(W().startedAt));
    const res = session.commit({ date: v.date, startedAt: start.getTime(), endedAt: start.getTime() + duration });
    if (res) {
      syncWorkoutEvent(res);
      moveLinkedSlots(id, v.date);
    }
    render();
    toast('Datum geändert', { type: 'success' });
  }

  async function changeStartTime() {
    const w = W();
    const v = await formSheet({
      title: 'Startzeit ändern',
      fields: [{ name: 'time', label: 'Start', type: 'time', value: num(w.startedAt) > 0 ? timeOf(w.startedAt) : '18:00', required: true }]
    });
    if (!v || session.disposed) return;
    const m = /^(\d{1,2}):(\d{2})/.exec(String(v.time || ''));
    if (!m) {
      toast('Bitte wähle eine gültige Uhrzeit.');
      return;
    }
    const duration = Math.max(0, num(w.endedAt) - num(w.startedAt));
    const start = isValidISO(w.date) ? parseISO(w.date) : new Date(num(w.startedAt) || Date.now());
    start.setHours(Number(m[1]), Number(m[2]), 0, 0);
    const res = session.commit({ startedAt: start.getTime(), endedAt: start.getTime() + duration });
    if (res) syncWorkoutEvent(res);
    render();
  }

  async function changeDuration() {
    const cur = Math.max(1, Math.round(workoutMinutes(W())));
    const v = await formSheet({
      title: 'Dauer ändern',
      fields: [{ name: 'min', label: 'Dauer in Minuten', type: 'number', step: 1, value: cur, min: 1, max: 600, required: true }]
    });
    if (!v || session.disposed || !isNum(v.min)) return;
    const res = session.commit({ endedAt: num(W().startedAt) + Math.round(v.min) * 60000 });
    if (res) syncWorkoutEvent(res);
    render();
  }

  async function rename() {
    const v = await formSheet({
      title: 'Workout umbenennen',
      fields: [{ name: 'name', label: 'Name', type: 'text', value: W().name, required: true, maxlength: 60 }]
    });
    if (!v || session.disposed) return;
    const res = session.commit({ name: cleanName(v.name) || W().name });
    if (res) syncWorkoutEvent(res, { title: true });
    render();
  }

  async function editNote() {
    const v = await formSheet({
      title: 'Notiz zum Workout',
      fields: [{ name: 'note', label: 'Notiz', type: 'textarea', value: W().note || '', rows: 4, maxlength: 500 }]
    });
    if (!v || session.disposed) return;
    session.commit({ note: String(v.note || '').trim().slice(0, 500) });
    render();
  }

  function remove() {
    session.dispose();
    const undo = deleteWorkout(id);
    navigate('training', null, { replace: true });
    if (undo) {
      toast('Workout gelöscht', {
        actionText: 'Rückgängig',
        onAction: () => {
          undo();
          navigate('training', { workout: id });
        }
      });
    }
  }

  async function repeat() {
    if (!(await ensureNoRunning())) return;
    const exercises = (W().exercises || []).filter((ex) => ex && ex.exerciseId).map((ex) => {
      const def = getDef(ex.exerciseId, ex.name);
      const base = newWorkoutExercise(def, workSets(ex).length || DEFAULT_SETS, ex.repRange);
      return def.missing ? { ...base, name: ex.name } : base;
    });
    const plan = W().planId ? store.get('trainingPlans', W().planId) : null;
    const day = plan ? findDay(plan, W().dayId) : null;
    startWorkout({ name: W().name, exercises, planId: day ? plan.id : null, dayId: day ? day.id : null, templateId: W().templateId || null });
  }

  async function menu() {
    const choice = await actionSheet({
      title: W().name,
      actions: [
        { label: 'Bearbeiten', value: 'edit', icon: icon('edit') },
        { label: 'Umbenennen', value: 'rename', icon: icon('tag') },
        { label: 'Datum ändern', value: 'date', icon: icon('calendar') },
        { label: 'Startzeit ändern', value: 'time', icon: icon('clock'), sub: num(W().startedAt) > 0 ? `${timeOf(W().startedAt)} Uhr` : '' },
        { label: 'Dauer ändern', value: 'duration', icon: icon('timer'), sub: fmtDuration(workoutMinutes(W())) },
        { label: W().note ? 'Notiz bearbeiten' : 'Notiz hinzufügen', value: 'note', icon: icon('note') },
        { label: 'Als Vorlage speichern', value: 'template', icon: icon('bookmark') },
        { label: 'Nochmal trainieren', value: 'repeat', icon: icon('repeat') },
        { label: 'Workout löschen', value: 'delete', icon: icon('trash'), danger: true }
      ]
    });
    if (session.disposed) return;
    switch (choice) {
      case 'edit': editing = true; render(); break;
      case 'rename': rename(); break;
      case 'date': changeDate(); break;
      case 'time': changeStartTime(); break;
      case 'duration': changeDuration(); break;
      case 'note': editNote(); break;
      case 'template': saveAsTemplate(W()); break;
      case 'repeat': repeat(); break;
      case 'delete': remove(); break;
      default: break;
    }
  }

  const offClick = on(root, 'click', '[data-act]', (e, el) => {
    switch (el.dataset.act) {
      case 'w-menu': menu(); break;
      case 'w-note': editNote(); break;
      case 'rex-detail': openExerciseDetail(el.dataset.ex, el.dataset.name || ''); break;
      case 'edit': editing = true; render(); window.scrollTo(0, 0); break;
      case 'edit-done': stopEditing(); break;
      case 'repeat': repeat(); break;
      case 'template': saveAsTemplate(W()); break;
      case 'delete': remove(); break;
      default: break;
    }
  });

  const unsub = store.subscribe('workouts', () => {
    if (session.selfWrite || session.disposed) return;
    const fresh = store.get('workouts', id);
    if (!fresh) {
      session.dispose();
      navigate('training', null, { replace: true });
      return;
    }
    if (!fresh.endedAt) { // „Als erledigt eintragen“ rückgängig gemacht → läuft wieder
      session.dispose();
      navigate('training', { workout: id }, { replace: true });
      return;
    }
    if (num(fresh.updatedAt) === num(session.w.updatedAt)) return;
    if (editing) {
      const focused = document.activeElement;
      if (focused && root.contains(focused) && focused.matches('input, textarea')) return;
    }
    session.w = fresh;
    render();
  });

  const onHide = () => session.flush();
  const onVis = () => { if (document.visibilityState === 'hidden') session.flush(); };
  window.addEventListener('pagehide', onHide);
  document.addEventListener('visibilitychange', onVis);

  render();

  if (pendingSummaryId === id) {
    pendingSummaryId = null;
    requestAnimationFrame(() => {
      if (!session.disposed && root.isConnected) openSummary(W());
    });
  }

  return () => {
    if (editing) {
      session.flush();
      cleanupSets();
      session.saveNow();
    } else {
      session.flush();
    }
    session.dispose();
    editor.destroy();
    offClick();
    unsub();
    window.removeEventListener('pagehide', onHide);
    document.removeEventListener('visibilitychange', onVis);
  };
}

// ---------------------------------------------------------------------------
// Körpergewicht
// ---------------------------------------------------------------------------

function bodyweightEntries() {
  return store.all('bodyweight')
    .filter((b) => b && isValidISO(b.date) && num(b.kg) > 0)
    .sort((a, b) => a.date.localeCompare(b.date) || num(a.createdAt) - num(b.createdAt));
}

function signed(diff, digits = 1) {
  const sign = diff > 0.0001 ? '+' : diff < -0.0001 ? '−' : '±';
  return `${sign}${fmt.num(Math.abs(diff), digits)}`;
}

function bwTrend(list) {
  if (list.length < 2) return '';
  const latest = list[list.length - 1];
  const cutoff = addDays(latest.date, -30);
  let ref = null;
  for (let i = list.length - 2; i >= 0; i--) {
    if (list[i].date <= cutoff) { ref = list[i]; break; }
  }
  if (!ref) ref = list[0];
  if (ref.id === latest.id) return '';
  const diff = num(latest.kg) - num(ref.kg);
  return `${signed(diff)}${NBSP}kg seit ${fmtDate(ref.date, 'medium')}`;
}

async function addBodyweight(prefill = {}) {
  const list = bodyweightEntries();
  const last = list[list.length - 1];
  const fallbackKg = last ? num(last.kg) : num(store.settings().bodyweight) || null;
  const v = await formSheet({
    title: prefill.id ? 'Gewicht bearbeiten' : 'Gewicht eintragen',
    fields: [
      { name: 'kg', label: 'Gewicht (kg)', type: 'number', value: isNum(prefill.kg) ? Number(prefill.kg) : fallbackKg, min: BW_MIN, max: BW_MAX, required: true, placeholder: 'z. B. 75,4', half: true },
      { name: 'date', label: 'Datum', type: 'date', value: prefill.date || todayISO(), max: todayISO(), required: true, half: true }
    ],
    submitText: 'Speichern',
    onDelete: prefill.id ? true : null
  });
  if (!v) return;
  if (v.__delete) {
    const removed = store.remove('bodyweight', prefill.id);
    if (removed) toast('Eintrag gelöscht', { actionText: 'Rückgängig', onAction: () => store.restore('bodyweight', removed) });
    return;
  }
  if (!isValidISO(v.date)) {
    toast('Bitte wähle ein gültiges Datum.');
    return;
  }
  const kg = round2(Number(v.kg));
  let saved;
  let undo = null;
  // settings.bodyweight und die Tagesziele setzt der Store-Hook; bei angepassten Zielen zeigt app.js den Hinweis.
  let goalsToast = false;
  const onGoals = () => { goalsToast = true; };
  window.addEventListener('store:goals', onGoals);
  try {
    if (prefill.id) {
      // Nur ein Eintrag pro Tag: einen anderen Eintrag am Zieldatum ersetzen (mit Rückgängig)
      const clash = store.where('bodyweight', (b) => b.date === v.date && b.id !== prefill.id)[0];
      const removedClash = clash ? store.remove('bodyweight', clash.id) : null;
      const before = { kg: prefill.kg, date: prefill.date };
      saved = store.update('bodyweight', prefill.id, { kg, date: v.date });
      if (saved && removedClash) {
        undo = () => {
          store.update('bodyweight', prefill.id, before);
          store.restore('bodyweight', removedClash);
        };
      }
    } else {
      const existing = store.where('bodyweight', (b) => b.date === v.date)[0];
      if (existing) {
        const beforeKg = existing.kg;
        saved = store.update('bodyweight', existing.id, { kg });
        if (saved && num(beforeKg) !== kg) undo = () => store.update('bodyweight', existing.id, { kg: beforeKg });
      } else {
        saved = store.add('bodyweight', { date: v.date, kg });
      }
    }
  } finally {
    window.removeEventListener('store:goals', onGoals);
  }
  if (saved) {
    haptic();
    if (undo) {
      toast(`Eintrag vom ${fmtDate(v.date, 'medium')} ersetzt`, { actionText: 'Rückgängig', onAction: undo });
    } else if (!goalsToast) {
      toast('Gewicht gespeichert', { type: 'success' });
    }
  }
}

function bwChartHTML(list, height = 160) {
  return line({
    data: list.map((b) => ({ label: fmtDate(b.date, 'short'), value: round2(num(b.kg)) })),
    height,
    unit: 'kg',
    showDots: list.length <= 31
  });
}

function filterRange(list, range) {
  const days = { '1m': 30, '3m': 90, '1j': 365 }[range];
  if (!days) return list;
  const from = addDays(todayISO(), -days);
  return list.filter((b) => b.date >= from);
}

function mountBodyweight(root) {
  const render = () => {
    const list = bodyweightEntries();
    const latest = list[list.length - 1];
    let content;
    if (!list.length) {
      content = `
        <div class="card">
          <div class="empty">
            <div class="empty-icon">${icon('weight')}</div>
            <div class="empty-title">Noch kein Gewicht eingetragen</div>
            <div class="empty-text">Wieg dich am besten morgens nach dem Aufstehen – so sind die Werte gut vergleichbar. Beim Muskelaufbau sind +0,25–0,5 kg pro Woche ein gutes Tempo.</div>
            <button type="button" class="btn primary" data-act="bw-add">${icon('plus', { size: 18 })}Gewicht eintragen</button>
          </div>
        </div>`;
    } else {
      const ranged = filterRange(list, bwRange);
      const desc = list.slice().reverse();
      const rows = desc.map((b, i) => {
        const prev = desc[i + 1];
        const diff = prev ? num(b.kg) - num(prev.kg) : null;
        return `
          <button type="button" class="list-item tappable" data-bw="${esc(b.id)}">
            <span class="li-main">
              <span class="li-title num">${esc(kgText(b.kg))}</span>
              <span class="li-sub">${esc(fmtDate(b.date, 'full'))}</span>
            </span>
            <span class="li-end">${diff !== null ? `<span class="tr-diff num${diff > 0.0001 ? ' up' : diff < -0.0001 ? ' down' : ''}">${esc(`${signed(diff)} kg`)}</span>` : ''}${icon('chevron-right', { size: 18 })}</span>
          </button>`;
      }).join('');
      const trend = bwTrend(list);
      content = `
        <section class="section">
          <div class="card pad tr-bw-card">
            <div class="tr-bw-top">
              <div class="stat lg"><span class="stat-label">Aktuell · ${esc(relDay(latest.date))}</span><span class="stat-value num">${esc(fmt.num(latest.kg, 2))}<span class="stat-unit">kg</span></span></div>
              ${trend ? `<span class="tr-bw-trend">${esc(trend)}</span>` : ''}
            </div>
            <div class="segmented sm tr-range" role="tablist" aria-label="Zeitraum">
              ${[['1m', '1 Monat'], ['3m', '3 Monate'], ['1j', '1 Jahr'], ['all', 'Alle']].map(([k, l]) => `<button type="button" role="tab" class="${bwRange === k ? 'active' : ''}" aria-selected="${bwRange === k}" data-range="${k}">${esc(l)}</button>`).join('')}
            </div>
            <div class="tr-chart">${ranged.length ? bwChartHTML(ranged) : '<p class="tr-hint center">Keine Einträge in diesem Zeitraum.</p>'}</div>
          </div>
        </section>
        <section class="section">
          <div class="section-head"><h2 class="section-title">Einträge</h2><span class="small muted">${esc(plural(list.length, 'Eintrag', 'Einträge'))}</span></div>
          <div class="list">${rows}</div>
        </section>`;
    }
    root.innerHTML = `
      <header class="view-header">
        <a class="vh-back" href="#training">${icon('chevron-left')}<span>Training</span></a>
        <h1 class="vh-title">Körpergewicht</h1>
        <div class="vh-actions"><button type="button" class="icon-btn primary" data-act="bw-add" aria-label="Gewicht eintragen">${icon('plus')}</button></div>
      </header>
      <div class="view-body">${content}</div>`;
  };

  const offs = [
    on(root, 'click', '[data-act="bw-add"]', () => addBodyweight()),
    on(root, 'click', '[data-range]', (e, el) => {
      bwRange = el.dataset.range;
      render();
    }),
    on(root, 'click', '[data-bw]', (e, el) => {
      const entry = store.get('bodyweight', el.dataset.bw);
      if (entry) addBodyweight(entry);
    }),
    store.subscribe('bodyweight', render)
  ];
  render();
  return () => offs.forEach((off) => off());
}

// ---------------------------------------------------------------------------
// Übungen & Fortschritt
// ---------------------------------------------------------------------------

function doneExercises() {
  const hist = historyIndex();
  return Array.from(hist.entries()).map(([id, sessions]) => {
    const def = getDef(id, sessions[0].name);
    return { id, def: def.missing ? { ...def, name: sessions[0].name || def.name } : def, sessions };
  });
}

function mountLibrary(root) {
  root.innerHTML = `
    <header class="view-header">
      <a class="vh-back" href="#training">${icon('chevron-left')}<span>Training</span></a>
      <h1 class="vh-title">Übungen</h1>
      <div class="vh-actions"><button type="button" class="icon-btn" data-act="new-custom" aria-label="Eigene Übung anlegen">${icon('plus')}</button></div>
    </header>
    <div class="view-body">
      <label class="search">${icon('search')}<input type="search" placeholder="Bibliothek durchsuchen …" enterkeyhint="search" autocomplete="off" autocapitalize="off" spellcheck="false" aria-label="Übungen durchsuchen" data-ref="q"></label>
      <div class="chips scroll tr-lib-chips" data-ref="muscles">
        ${['Alle', ...MUSCLES].map((m) => `<button type="button" class="chip${libState.muscle === m ? ' active' : ''}" data-muscle="${esc(m)}">${esc(m)}</button>`).join('')}
      </div>
      <div data-ref="results"></div>
    </div>`;
  const qInput = root.querySelector('[data-ref="q"]');
  const resultsEl = root.querySelector('[data-ref="results"]');
  qInput.value = libState.q;

  const rowHTML = (def, info) => {
    const sub = info
      ? `${info.sessions.length}× · zuletzt ${relDay(info.sessions[0].workout.date)}: ${setsSummary(info.sessions[0].sets, def)}`
      : [def.muscle, def.equipment, def.custom ? 'Eigene' : ''].filter(Boolean).join(' · ');
    return `
      <button type="button" class="list-item tappable" data-detail="${esc(def.id)}" data-name="${esc(def.name)}">
        <span class="li-main"><span class="li-title">${esc(def.name)}</span><span class="li-sub">${esc(sub)}</span></span>
        <span class="li-end">${info ? sparkHTML(def, info.sessions) || `<span class="badge">${esc(fmt.int(info.sessions.length))}×</span>` : ''}${icon('chevron-right', { size: 18 })}</span>
      </button>`;
  };

  const render = () => {
    const done = doneExercises();
    const doneMap = new Map(done.map((d) => [d.id, d]));
    const customs = customDefs();
    const query = libState.q.trim();
    const muscle = libState.muscle;
    let html = '';

    if (!query && muscle === 'Alle') {
      html += `
        <section class="section">
          <div class="section-head"><h2 class="section-title">Deine Übungen</h2>${done.length ? `<span class="small muted">${esc(fmt.int(done.length))}</span>` : ''}</div>
          ${done.length
            ? `<div class="list">${done.map((d) => rowHTML(d.def, d)).join('')}</div>`
            : '<div class="card pad"><p class="tr-hint">Sobald du ein Workout beendest, siehst du hier deine Übungen mit letzter Leistung und Fortschritt.</p></div>'}
        </section>`;
      const all = searchExercises('', { extra: customs });
      const groups = MUSCLES.map((m) => ({ m, items: all.filter((d) => d.muscle === m) })).filter((g) => g.items.length);
      html += `<section class="section"><div class="section-head"><h2 class="section-title">Bibliothek</h2><span class="small muted">${esc(plural(all.length, 'Übung', 'Übungen'))}</span></div>`;
      html += groups.map((g) => `<div class="tr-group-title">${esc(g.m)}</div><div class="list">${g.items.map((d) => rowHTML(d, doneMap.get(d.id))).join('')}</div>`).join('');
      html += '</section>';
    } else {
      const found = searchExercises(query, { muscle, extra: customs });
      html += `<section class="section">`;
      if (found.length) {
        html += `<div class="section-head"><h2 class="section-title">${esc(query ? 'Treffer' : muscle)}</h2><span class="small muted">${esc(fmt.int(found.length))}</span></div>`;
        html += `<div class="list">${found.map((d) => rowHTML(d, doneMap.get(d.id))).join('')}</div>`;
      } else {
        html += `
          <div class="card">
            <div class="empty">
              <div class="empty-icon">${icon('search')}</div>
              <div class="empty-title">Keine Übung gefunden</div>
              <div class="empty-text">Probier einen anderen Begriff oder leg die Übung selbst an.</div>
              <button type="button" class="btn" data-act="new-custom">${icon('plus', { size: 18 })}Eigene Übung anlegen</button>
            </div>
          </div>`;
      }
      html += '</section>';
    }
    resultsEl.innerHTML = html;
  };

  const search = debounce(() => {
    libState.q = qInput.value;
    render();
  }, 120);

  const offs = [
    on(root, 'input', '[data-ref="q"]', search),
    on(root, 'keydown', '[data-ref="q"]', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        search.flush();
        qInput.blur();
      }
    }),
    on(root, 'click', '[data-muscle]', (e, el) => {
      libState.muscle = el.dataset.muscle;
      root.querySelectorAll('[data-muscle]').forEach((c) => c.classList.toggle('active', c === el));
      render();
    }),
    on(root, 'click', '[data-act="new-custom"]', async () => {
      const created = await createCustomExercise(libState.q);
      if (created) navigate('training', { exercise: created.id });
    }),
    on(root, 'click', '[data-detail]', (e, el) => openExerciseDetail(el.dataset.detail, el.dataset.name || '')),
    store.subscribe('customExercises', render),
    store.subscribe('workouts', render)
  ];
  render();
  return () => {
    search.cancel();
    offs.forEach((off) => off());
  };
}

function metricOptions(kind) {
  switch (kind) {
    case 'weight': return [['weight', 'Gewicht'], ['e1rm', '1RM'], ['volume', 'Volumen']];
    case 'assisted': return [['reps', 'Wdh.'], ['assist', 'Hilfe']];
    case 'reps': return [['reps', 'Wdh.'], ['total', 'Gesamt']];
    default: return [['reps', 'Längster Satz'], ['total', 'Gesamt']];
  }
}

function metricValue(metric, st) {
  switch (metric) {
    case 'weight': return st.maxW;
    case 'e1rm': return round1(st.e1rm);
    case 'volume': return Math.round(st.vol);
    case 'assist': return st.minW;
    case 'total': return st.totalReps;
    default: return st.maxReps;
  }
}

function metricUnit(metric, def) {
  if (['weight', 'e1rm', 'volume', 'assist'].includes(metric)) return 'kg';
  return unitOf(def) === 'reps' ? 'Wdh.' : UNIT_LABELS[unitOf(def)];
}

function mountExercise(root, id) {
  let metric = null;
  let limit = EX_HISTORY_STEP;

  const render = () => {
    const sessions = historyIndex().get(id) || [];
    const def = getDef(id, sessions[0] ? sessions[0].name : '');
    const name = def.missing ? (sessions[0] && sessions[0].name) || def.name : def.name;

    if (def.missing && !sessions.length) {
      root.innerHTML = `
        <header class="view-header compact">
          <a class="vh-back" href="${esc(href({ view: 'exercises' }))}">${icon('chevron-left')}<span>Übungen</span></a>
          <h1 class="vh-title">Übung nicht gefunden</h1>
        </header>
        <div class="view-body">
          <div class="card"><div class="empty">
            <div class="empty-icon">${icon('search')}</div>
            <div class="empty-title">Diese Übung gibt es nicht (mehr)</div>
            <div class="empty-text">Sie wurde vielleicht gelöscht.</div>
            <a class="btn" href="${esc(href({ view: 'exercises' }))}">Zur Übersicht</a>
          </div></div>
        </div>`;
      return;
    }

    const allSets = sessions.flatMap((s) => s.sets);
    const kind = kindFor(def, allSets);
    const options = metricOptions(kind);
    if (!metric || !options.some(([k]) => k === metric)) metric = options[0][0];
    const st = setsStats(allSets);
    const running = runningWorkout();
    const inRunning = running && (running.exercises || []).some((ex) => ex.exerciseId === id);

    let statsHTML = '';
    if (sessions.length) {
      const tiles = [];
      if (kind === 'weight') {
        tiles.push(['Bestes Gewicht', fmt.num(st.maxW, 2), 'kg'], ['1RM (geschätzt)', fmt.num(st.e1rm, 1), 'kg']);
      } else if (kind === 'assisted') {
        tiles.push(['Meiste Wdh.', fmt.int(st.maxReps), ''], ['Wenigste Hilfe', fmt.num(st.minW, 2), 'kg']);
      } else {
        tiles.push([kind === 'time' ? 'Längster Satz' : 'Meiste Wdh.', fmt.int(st.maxReps), kind === 'time' ? UNIT_LABELS[unitOf(def)] : '']);
        tiles.push(['Sätze gesamt', fmt.int(allSets.length), '']);
      }
      tiles.push(['Einheiten', fmt.int(sessions.length), '']);
      statsHTML = `
        <div class="card pad grid-3 tr-stats">
          ${tiles.map(([l, v, u]) => `<div class="stat sm"><span class="stat-label">${esc(l)}</span><span class="stat-value num">${esc(v)}${u ? `<span class="stat-unit">${esc(u)}</span>` : ''}</span></div>`).join('')}
        </div>`;
    }

    const chartSessions = sessions.slice(0, CHART_SESSIONS).reverse();
    const chartData = chartSessions.map((s) => ({ label: fmtDate(s.workout.date, 'short'), value: metricValue(metric, setsStats(s.sets)) }));
    const chartHTML = sessions.length ? `
      <section class="section">
        <div class="section-head"><h2 class="section-title">Verlauf</h2></div>
        <div class="card pad">
          ${options.length > 1 ? `<div class="segmented sm tr-range" role="tablist" aria-label="Kennzahl">${options.map(([k, l]) => `<button type="button" role="tab" class="${metric === k ? 'active' : ''}" aria-selected="${metric === k}" data-metric="${k}">${esc(l)}</button>`).join('')}</div>` : ''}
          <div class="tr-chart" data-ref="chart">${line({ data: chartData, height: 170, unit: metricUnit(metric, def) })}</div>
          ${kind === 'weight' && metric === 'e1rm' ? '<p class="tr-hint">1RM = geschätztes Maximalgewicht für eine Wiederholung (Epley-Formel).</p>' : ''}
        </div>
      </section>` : '';

    const reco = def.missing ? null : recommendation(def, sessions);
    const recoBlock = reco ? `<section class="section">${recoHTML(reco)}</section>` : '';

    const prs = prItems(def, sessions);
    const prHTML = prs.length ? `
      <section class="section">
        <div class="section-head"><h2 class="section-title">Rekorde</h2></div>
        ${prListHTML(prs)}
      </section>` : '';

    const visualHTML = def.missing ? '' : `
      <section class="section">
        <div class="card pad tr-visual-card">${exerciseVisualHTML(def, { size: 160 })}</div>
        ${sessions.length ? `<div class="tr-facts mt-2"><div class="tr-fact"><span class="tr-fact-label">${icon('history', { size: 15 })}Letztes Mal</span><span class="tr-fact-value num">${esc(lastTimeText(sessions[0], def))}</span></div></div>` : ''}
      </section>`;

    const histHTML = sessions.length ? `
      <section class="section">
        <div class="section-head"><h2 class="section-title">Alle Sätze</h2><span class="small muted">${esc(plural(sessions.length, 'Einheit', 'Einheiten'))}</span></div>
        <div class="list">${sessions.slice(0, limit).map((s) => `
          <a class="list-item tappable" href="${esc(href({ workout: s.workout.id }))}">
            <span class="li-main">
              <span class="li-title">${esc(`${relDay(s.workout.date)} · ${s.workout.name}`)}</span>
              <span class="li-sub wrap">${esc(s.sets.map((x) => setLong(x, def)).join(' · '))}</span>
            </span>
            <span class="li-end">${icon('chevron-right', { size: 18 })}</span>
          </a>`).join('')}</div>
        ${sessions.length > limit ? `<button type="button" class="btn ghost block mt-2" data-act="more-hist">Mehr anzeigen</button>` : ''}
      </section>` : `
      <section class="section">
        <div class="card"><div class="empty">
          <div class="empty-icon">${icon('chart')}</div>
          <div class="empty-title">Noch nicht trainiert</div>
          <div class="empty-text">Sobald du diese Übung in einem Workout abschließt, siehst du hier deinen Fortschritt.</div>
        </div></div>
      </section>`;

    const hasInfo = (def.tips && def.tips.length) || def.startHint || (def.mistakes && def.mistakes.length);
    const infoSection = `
      <section class="section">
        <details class="card tr-details"${sessions.length ? '' : ' open'}>
          <summary>${icon('book', { size: 18 })}<span>Technik & Tipps</span>${icon('chevron-down', { size: 18, cls: 'tr-details-chev' })}</summary>
          <div class="tr-details-body">${hasInfo || def.custom ? infoHTML(def) : '<p class="tr-hint">Für diese Übung sind keine Tipps hinterlegt.</p>'}</div>
        </details>
      </section>`;

    const meta = [def.muscle, def.equipment].filter(Boolean).join(' · ');
    root.innerHTML = `
      <header class="view-header compact">
        <a class="vh-back" href="${esc(href({ view: 'exercises' }))}">${icon('chevron-left')}<span>Übungen</span></a>
        <h1 class="vh-title">${esc(name)}</h1>
        ${meta ? `<div class="vh-sub">${esc(meta)}</div>` : ''}
        ${def.custom ? `<div class="vh-actions"><button type="button" class="icon-btn" data-act="edit-custom" aria-label="Übung bearbeiten">${icon('edit')}</button></div>` : ''}
      </header>
      <div class="view-body">
        ${running && !inRunning && !def.missing ? `
          <section class="section">
            <button type="button" class="btn primary block" data-act="add-running">${icon('plus', { size: 18 })}Zum laufenden Workout hinzufügen</button>
          </section>` : ''}
        ${visualHTML}
        ${recoBlock}
        ${statsHTML ? `<section class="section">${statsHTML}</section>` : ''}
        ${chartHTML}
        ${prHTML}
        ${histHTML}
        ${infoSection}
      </div>`;
  };

  const offs = [
    on(root, 'click', '[data-metric]', (e, el) => {
      metric = el.dataset.metric;
      render();
    }),
    on(root, 'click', '[data-act]', async (e, el) => {
      const act = el.dataset.act;
      if (act === 'more-hist') {
        limit += EX_HISTORY_STEP;
        render();
      } else if (act === 'edit-custom') {
        const res = await editCustomExercise(id);
        if (res === 'deleted' || res === 'missing') navigate('training', { view: 'exercises' }, { replace: true });
      } else if (act === 'add-running') {
        const running = runningWorkout();
        const def = getDef(id);
        if (!running || def.missing) return;
        const exercises = (running.exercises || []).concat([newWorkoutExercise(def)]);
        store.update('workouts', running.id, { exercises });
        toast(`${def.name} hinzugefügt`, { type: 'success' });
        navigate('training', { workout: running.id });
      }
    }),
    store.subscribe('workouts', render),
    store.subscribe('customExercises', render)
  ];
  render();
  return () => offs.forEach((off) => off());
}

// ---------------------------------------------------------------------------
// Verlauf (alle Workouts)
// ---------------------------------------------------------------------------

function workoutRowHTML(w) {
  const st = workoutStats(w);
  const sub = [relDay(w.date), fmtDuration(st.minutes), plural(st.exCount, 'Übung', 'Übungen'), plural(st.sets, 'Satz', 'Sätze')].join(' · ');
  return `
    <a class="list-item tappable" href="${esc(href({ workout: w.id }))}">
      <span class="li-icon">${icon('dumbbell', { size: 18 })}</span>
      <span class="li-main"><span class="li-title">${esc(w.name)}</span><span class="li-sub">${esc(sub)}</span></span>
      <span class="li-end">${st.vol > 0 ? `<span class="tr-vol num">${esc(volText(st.vol))}</span>` : ''}${icon('chevron-right', { size: 18 })}</span>
    </a>`;
}

function mountHistory(root) {
  const render = () => {
    const list = finishedWorkouts();
    const groups = [];
    list.forEach((w) => {
      const key = String(w.date).slice(0, 7);
      let g = groups[groups.length - 1];
      if (!g || g.key !== key) {
        g = { key, label: fmtDate(w.date, 'month'), items: [] };
        groups.push(g);
      }
      g.items.push(w);
    });
    root.innerHTML = `
      <header class="view-header">
        <a class="vh-back" href="#training">${icon('chevron-left')}<span>Training</span></a>
        <h1 class="vh-title">Verlauf</h1>
        <div class="vh-sub">${esc(plural(list.length, 'Workout', 'Workouts'))}</div>
      </header>
      <div class="view-body">
        ${groups.length ? groups.map((g) => {
          const vol = g.items.reduce((sum, w) => sum + workoutStats(w).vol, 0);
          return `
            <section class="section">
              <div class="section-head"><h2 class="section-title">${esc(g.label)}</h2><span class="small muted">${esc(`${plural(g.items.length, 'Training', 'Trainings')} · ${volText(vol)}`)}</span></div>
              <div class="list">${g.items.map(workoutRowHTML).join('')}</div>
            </section>`;
        }).join('') : `
          <div class="card"><div class="empty">
            <div class="empty-icon">${icon('history')}</div>
            <div class="empty-title">Noch keine Workouts</div>
            <div class="empty-text">Hier landen alle Trainings, die du beendest.</div>
            <a class="btn primary" href="#training">Training starten</a>
          </div></div>`}
      </div>`;
  };
  const unsub = store.subscribe('workouts', render);
  render();
  return () => unsub();
}

// ---------------------------------------------------------------------------
// Übersicht: laufendes Workout
// ---------------------------------------------------------------------------

function liveCardHTML(w) {
  const { done, total } = setCounts(w);
  const exCount = (w.exercises || []).length;
  return `
    <a class="card pad tr-live" href="${esc(href({ workout: w.id }))}">
      <span class="tr-live-dot" aria-hidden="true"></span>
      <span class="tr-live-main">
        <span class="tr-live-title">Workout läuft · <span data-ref="live-min">${esc(fmtDuration(workoutMinutes(w)))}</span></span>
        <span class="tr-live-sub">${esc(`${w.name} · ${plural(exCount, 'Übung', 'Übungen')} · ${done}/${total} Sätze`)}</span>
      </span>
      <span class="btn primary sm">Fortsetzen</span>
    </a>`;
}

// ---------------------------------------------------------------------------
// Wochenplan (Slots der aktuellen bzw. nächsten Woche)
// ---------------------------------------------------------------------------

/** Status einer geplanten Einheit: done | running | skipped | missed | today | planned */
function slotStatus(slot, today = todayISO()) {
  if (slot.workoutId) {
    const w = store.get('workouts', slot.workoutId);
    if (w) return w.endedAt ? 'done' : 'running';
  }
  if (slot.skipped) return 'skipped';
  if (slot.date < today) return 'missed';
  if (slot.date === today) return 'today';
  return 'planned';
}

const SLOT_STATUS_TEXT = {
  done: 'Erledigt',
  running: 'Läuft',
  skipped: 'Übersprungen',
  missed: 'Verpasst',
  today: 'Heute',
  planned: 'Geplant'
};

/** Anzeigename einer Einheit: Plan-Tag, sonst Name des verknüpften Workouts. */
function slotLabel(slot) {
  const name = dayNameOf(slot.planId, slot.dayId);
  if (name) return name;
  const w = slot.workoutId ? store.get('workouts', slot.workoutId) : null;
  return w ? cleanName(w.name, 40) || 'Training' : 'Training';
}

/** Slots einer Woche, die angezeigt werden: aktiver Plan + alle mit Workout verknüpften. */
function weekSlots(ws) {
  const plan = activePlan();
  return slotsBetween(ws, addDays(ws, 6)).filter((s) => s.workoutId || (plan && s.planId === plan.id));
}

/** Trainingstage einstellen (aufklappbar in der Wochenplan-Karte). */
function weekdaysHTML(open) {
  const weekdays = trainingWeekdays();
  const plan = activePlan();
  const days = planDays(plan);
  const pick = plan && days.length > 1 ? `
      <div class="tr-wd-days">
        ${weekdays.map((wd) => {
    const cur = plan.byWeekday && findDay(plan, plan.byWeekday[wd]) ? plan.byWeekday[wd] : '';
    return `
          <label class="tr-wd-day">
            <span>${esc(WEEKDAYS_LONG[wd % 7])}</span>
            <select class="select" data-wd-day="${wd}">
              <option value="">Automatisch</option>
              ${days.map((d, i) => `<option value="${esc(d.id)}"${d.id === cur ? ' selected' : ''}>${esc(dayName(d, i))}</option>`).join('')}
            </select>
          </label>`;
  }).join('')}
      </div>` : '';
  return `
    <details class="tr-details tr-wd-box" data-keep="weekdays"${open ? ' open' : ''}>
      <summary><span>Trainingstage</span><span class="tr-wd-cur">${esc(weekdays.length ? weekdayNames(weekdays) : 'keine')}</span>${icon('chevron-down', { size: 18, cls: 'tr-details-chev' })}</summary>
      <div class="tr-wd" role="group" aria-label="Trainingstage">
        ${WEEKDAYS_SHORT_MON.map((l, i) => {
    const on_ = weekdays.includes(i + 1);
    return `<button type="button" class="chip${on_ ? ' active' : ''}" data-wd="${i + 1}" aria-pressed="${on_}">${esc(l)}</button>`;
  }).join('')}
      </div>
      ${pick}
      <p class="tr-hint mt-2">An diesen Tagen plant die App deine Einheiten für diese und nächste Woche.${pick ? ' Leg pro Wochentag fest, was dran ist. „Automatisch“ nimmt, was am längsten her ist.' : ''} Im Kalender landet erst das fertige Training.</p>
    </details>`;
}

function weekPlanHTML(finished, keepOpen) {
  const today = todayISO();
  const plan = activePlan();
  const ws = addDays(weekStartOf(today), weekTab * 7);
  const days = rangeDays(ws, addDays(ws, 6));
  const slots = weekSlots(ws);
  const doneIn = finished.filter((w) => w.date >= days[0] && w.date <= days[6]);
  const trained = new Set(doneIn.map((w) => w.date));

  const cells = days.map((d) => {
    const daySlots = slots.filter((s) => s.date === d);
    const visible = daySlots.find((s) => !s.skipped) || daySlots[0] || null;
    const status = visible ? slotStatus(visible, today) : '';
    const on_ = trained.has(d) || status === 'done';
    const label = visible ? slotLabel(visible) : (trained.has(d) ? 'Training' : '');
    const cls = [
      'tr-day',
      on_ ? 'on' : '',
      visible && !on_ ? `slot ${status}` : '',
      d === today ? 'today' : '',
      d > today ? 'future' : ''
    ].filter(Boolean).join(' ');
    const aria = `${fmtDate(d, 'long')}${label ? `: ${label}` : ''}${visible ? ` (${SLOT_STATUS_TEXT[status]})` : on_ ? ' (trainiert)' : ''}`;
    return `
      <button type="button" class="${cls}" data-cell="${esc(d)}" aria-label="${esc(aria)}">
        <span class="tr-day-l">${esc(weekdayShort(d))}</span>
        <span class="tr-day-n">${on_ ? icon('check', { size: 15 }) : parseISO(d).getDate()}</span>
        <span class="tr-day-tag">${esc(label)}</span>
      </button>`;
  }).join('');

  const planned = slots.filter((s) => !s.skipped);
  const summary = planned.length
    ? planned.map((s) => `${weekdayShort(s.date)} ${slotLabel(s)}`).join(' · ')
    : plan
      ? (trainingWeekdays().length ? 'Keine Einheiten geplant' : 'Keine Trainingstage festgelegt')
      : '';
  const doneCount = doneIn.length;
  const goal = plan ? planned.length : trainingWeekdays().length;
  const vol = doneIn.reduce((sum, w) => sum + workoutStats(w).vol, 0);
  const countText = goal
    ? `<b class="num">${esc(fmt.int(doneCount))}</b> von ${esc(fmt.int(goal))} ${goal === 1 ? 'Einheit' : 'Einheiten'}`
    : `<b class="num">${esc(fmt.int(doneCount))}</b> ${doneCount === 1 ? 'Training' : 'Trainings'}`;

  return `
    <div class="card pad tr-week-card">
      <div class="segmented sm tr-week-tabs" role="tablist" aria-label="Woche">
        ${[[0, 'Diese Woche'], [1, 'Nächste Woche']].map(([k, l]) => `<button type="button" role="tab" class="${weekTab === k ? 'active' : ''}" aria-selected="${weekTab === k}" data-week="${k}">${esc(l)}</button>`).join('')}
      </div>
      <div class="tr-week">${cells}</div>
      ${summary ? `<p class="tr-week-sum">${esc(summary)}</p>` : ''}
      <div class="tr-week-foot">
        <span>${weekTab === 0 ? countText : esc(`KW ${isoWeek(ws)} · ${fmtDate(ws, 'medium')} – ${fmtDate(days[6], 'medium')}`)}</span>
        ${weekTab === 0 ? (vol > 0 ? `<span class="muted num">${esc(volText(vol))}</span>` : `<span class="muted">KW ${esc(String(isoWeek(ws)))}</span>`) : ''}
      </div>
      ${plan ? '<p class="tr-week-hint">Tipp auf einen Tag, um das Training zu wechseln, zu verschieben oder einzuplanen.</p>' : ''}
      ${weekdaysHTML(keepOpen.has('weekdays'))}
    </div>`;
}

/** Auswahl eines neuen Datums für eine Einheit (heute bis Ende nächster Woche). */
async function pickSlotDate(slot) {
  const today = todayISO();
  const last = addDays(weekStartOf(today), 13);
  const busy = new Set(store.where('planSlots', (s) => s.id !== slot.id && s.planId === slot.planId && !s.skipped).map((s) => s.date));
  const weekdays = trainingWeekdays();
  const actions = rangeDays(today, last).filter((d) => d !== slot.date).map((d) => {
    const diff = daysBetween(today, d);
    const tags = [diff === 0 ? 'Heute' : diff === 1 ? 'Morgen' : '', weekdays.includes(isoWeekday(d)) ? 'Trainingstag' : '', busy.has(d) ? 'schon belegt' : ''].filter(Boolean);
    return {
      label: `${weekdayShort(d)}, ${fmtDate(d, 'short')}`,
      sub: tags.join(' · '),
      value: d,
      icon: icon('calendar'),
      disabled: busy.has(d)
    };
  });
  return actionSheet({ title: 'Verschieben auf …', actions });
}

/** Plan-Tag auswählen → Tag-ID, 'auto' oder null. current = festgelegter Tag oder ''. */
function pickPlanDay(plan, title, date, current = null) {
  const mark = (on, name) => icon(on ? 'check' : name);
  const wdDay = weekdayPin(plan, date);   // „Automatisch“ heißt an einem festgelegten Wochentag: wie dort eingestellt
  return actionSheet({
    title,
    actions: planDays(plan).map((d, i) => ({
      label: dayName(d, i),
      sub: exerciseNames(dayExercises(d), 3),
      value: d.id,
      icon: mark(d.id === current, 'dumbbell')
    })).concat([{ label: wdDay ? 'Wie im Wochentag eingestellt' : 'Automatisch', sub: wdDay ? `${weekdayLong(date)}: ${dayNameOf(plan.id, wdDay)}` : 'Nimmt, was am längsten her ist.', value: 'auto', icon: mark(current === '', 'repeat') }])
  });
}

/** Fester Plan-Tag für einen Wochentag ('' = automatisch); gilt auch für schon geplante Einheiten dieses Wochentags. */
function setWeekdayDay(plan, wd, dayId) {
  const byWeekday = { ...(plan.byWeekday || {}) };
  if (dayId) byWeekday[wd] = dayId;
  else delete byWeekday[wd];
  const own = store.where('planSlots', (s) => s.fixed && s.planId === plan.id && !s.workoutId && s.date >= todayISO() && isoWeekday(s.date) === wd);
  if (own.length) store.updateMany('planSlots', own.map((s) => ({ id: s.id, fixed: false, lostDay: '' })));
  store.update('trainingPlans', plan.id, { byWeekday });
  syncPlanSlots();
}

async function slotMenu(slotId) {
  const slot = store.get('planSlots', slotId);
  if (!slot) return;
  if (slot.workoutId && store.get('workouts', slot.workoutId)) {
    navigate('training', { workout: slot.workoutId });
    return;
  }
  const plan = store.get('trainingPlans', slot.planId);
  const today = todayISO();
  const name = slotLabel(slot);
  const actions = [];
  if (slot.date === today && !slot.skipped && plan && findDay(plan, slot.dayId)) {
    actions.push({ label: `${name} jetzt starten`, value: 'start', icon: icon('play') });
    actions.push({ label: 'Als erledigt eintragen', value: 'done', sub: 'Mit den Gewichten vom letzten Mal', icon: icon('check-square') });
  }
  if (slot.skipped) {
    actions.push({ label: 'Wieder einplanen', value: 'unskip', icon: icon('repeat') });
  } else {
    if (slot.date >= today && planDays(plan).length > 1) {
      actions.push({ label: 'Training wechseln', value: 'change', sub: planDays(plan).map((d, i) => dayName(d, i)).join(' · '), icon: icon('repeat') });
    }
    actions.push({ label: 'Auf anderen Tag verschieben', value: 'move', icon: icon('calendar') });
    actions.push({ label: 'Überspringen', value: 'skip', sub: 'Automatisch geplante Trainings rücken nach.', icon: icon('chevrons-right') });
  }
  if (slot.manual) actions.push({ label: 'Einheit entfernen', value: 'remove', icon: icon('trash'), danger: true });

  const choice = await actionSheet({ title: `${weekdayLong(slot.date)}, ${fmtDate(slot.date, 'short')} · ${name}`, actions });
  const fresh = store.get('planSlots', slotId);
  if (!choice || !fresh) return;

  if (choice === 'start' || choice === 'done') {
    runSlot(fresh.id, choice === 'done' ? quickCompleteDay : startPlanDay);
    return;
  }
  if (choice === 'change') {
    const day = await pickPlanDay(plan, `${weekdayLong(fresh.date)}, ${fmtDate(fresh.date, 'short')}`, fresh.date, fresh.fixed ? fresh.dayId : '');
    if (!day || !store.get('planSlots', fresh.id)) return;
    const before = { dayId: fresh.dayId, fixed: Boolean(fresh.fixed) };
    store.update('planSlots', fresh.id, day === 'auto' ? { fixed: false, lostDay: '' } : { dayId: day, fixed: true, lostDay: '' });
    syncPlanSlots();
    haptic();
    toast(`${weekdayShort(fresh.date)}, ${fmtDate(fresh.date, 'short')}: ${slotLabel(store.get('planSlots', fresh.id))}`, {
      actionText: 'Rückgängig',
      onAction: () => {
        if (store.update('planSlots', fresh.id, before)) syncPlanSlots();
      }
    });
    return;
  }
  if (choice === 'move') {
    const date = await pickSlotDate(fresh);
    if (!date || !isValidISO(date)) return;
    const before = { date: fresh.date, skipped: Boolean(fresh.skipped), dayId: fresh.dayId, fixed: Boolean(fresh.fixed), movedFrom: fresh.movedFrom || '' };
    store.update('planSlots', fresh.id, { date, skipped: false, fixed: true, movedFrom: fresh.movedFrom || fresh.date });   // genau dieses Training zieht um
    syncPlanSlots();
    toast(`Verschoben auf ${weekdayShort(date)}, ${fmtDate(date, 'short')}`, {
      actionText: 'Rückgängig',
      onAction: () => {
        if (store.update('planSlots', fresh.id, before)) syncPlanSlots();
      }
    });
    return;
  }
  if (choice === 'skip' || choice === 'unskip') {
    const skipped = choice === 'skip';
    store.update('planSlots', fresh.id, { skipped });
    syncPlanSlots();
    if (skipped) {
      toast(`${name} übersprungen`, {
        actionText: 'Rückgängig',
        onAction: () => {
          if (store.update('planSlots', fresh.id, { skipped: false })) syncPlanSlots();
        }
      });
    }
    return;
  }
  if (choice === 'remove') {
    const removed = store.remove('planSlots', fresh.id);
    syncPlanSlots();
    if (removed) {
      toast('Einheit entfernt', {
        actionText: 'Rückgängig',
        onAction: () => {
          store.restore('planSlots', removed);
          syncPlanSlots();
        }
      });
    }
  }
}

/** Workout(s) eines Tages öffnen; bei mehreren mit Auswahl. */
async function openWorkoutsOf(list) {
  const id = list.length > 1
    ? await actionSheet({
      title: fmtDate(list[0].date, 'long'),
      actions: list.map((w) => ({ label: w.name, value: w.id, sub: num(w.startedAt) > 0 ? `${timeOf(w.startedAt)} Uhr` : '', icon: icon('dumbbell') }))
    })
    : list.length && list[0].id;
  if (id) navigate('training', { workout: id });
}

/** Tipp auf einen Tag der Wochenleiste. */
async function dayCellAction(date) {
  if (!isValidISO(date)) return;
  const today = todayISO();
  const ws = weekStartOf(date);
  const daySlots = weekSlots(ws).filter((s) => s.date === date);
  const slot = daySlots.find((s) => !s.skipped) || daySlots[0];
  if (slot) {
    slotMenu(slot.id);
    return;
  }
  const done = trainedBetween(date, date);
  if (done.length) {
    openWorkoutsOf(done);
    return;
  }
  const plan = activePlan();
  if (date < today) return;
  if (!plan) {
    toast('Mit einem aktiven Plan kannst du hier Einheiten einplanen.');
    return;
  }
  if (!planDays(plan).length) {
    toast('Leg in deinem Plan zuerst Trainingstage an.');
    return;
  }
  const day = await pickPlanDay(plan, `Training am ${weekdayLong(date)}, ${fmtDate(date, 'short')}`, date);
  if (!day) return;
  const own = day === 'auto' ? { dayId: '' } : { dayId: day, fixed: true };
  store.add('planSlots', { date, planId: plan.id, ...own, workoutId: null, manual: true, wd: weekdaysKey() });
  syncPlanSlots();
  toast('Training eingeplant', { type: 'success' });
}

// ---------------------------------------------------------------------------
// Übersicht
// ---------------------------------------------------------------------------

function todayCardHTML(running) {
  if (running) return liveCardHTML(running);
  const plan = activePlan();
  const today = todayISO();
  const slot = todaySlot();

  if (slot) {
    const i = dayIndex(plan, slot.dayId);
    const day = planDays(plan)[i];
    const items = dayExercises(day);
    return `
      <div class="card pad tr-today">
        <div class="tr-today-label">${icon('calendar-check', { size: 15 })}Heute · ${esc(planName(plan))}</div>
        <div class="tr-today-title">${esc(dayName(day, i))}</div>
        <div class="tr-today-sub">${esc(items.length ? `${plural(items.length, 'Übung', 'Übungen')} · ${exerciseNames(items, 4)}` : 'Noch keine Übungen – füg sie im Workout hinzu.')}</div>
        <button type="button" class="btn primary block lg" data-act="start-slot" data-slot="${esc(slot.id)}">${icon('play')}Starten</button>
        ${items.length ? `<button type="button" class="btn block lg tr-today-quick" data-act="quick-slot" data-slot="${esc(slot.id)}">${icon('check-square')}Als erledigt eintragen</button>` : ''}
        <div class="tr-today-more">
          <button type="button" class="btn ghost sm" data-act="slot-menu" data-slot="${esc(slot.id)}">Wechseln oder verschieben</button>
          <button type="button" class="btn ghost sm" data-act="start-sheet">Anderes Training</button>
        </div>
      </div>`;
  }

  const doneToday = plan
    ? slotsBetween(today, today).find((s) => s.planId === plan.id && s.workoutId && slotStatus(s, today) === 'done')
    : null;
  const next = nextOpenSlot();
  let info = '';
  if (doneToday) {
    info = `<a class="tr-today-label done" href="${esc(href({ workout: doneToday.workoutId }))}">${icon('circle-check', { size: 15 })}Heute erledigt: ${esc(slotLabel(doneToday))}${icon('chevron-right', { size: 15 })}</a>`;
  }
  if (next) {
    info += `<div class="tr-today-next">${icon('calendar', { size: 15 })}<span>Nächstes Training: <b>${esc(`${weekdayShort(next.date)}, ${fmtDate(next.date, 'short')}`)}</b> · ${esc(slotLabel(next))}</span></div>`;
  }

  if (plan) {
    return `
      <div class="card pad tr-today">
        ${info || `<div class="tr-today-next">${icon('calendar', { size: 15 })}<span>Heute ist kein Training geplant.</span></div>`}
        <button type="button" class="btn ${doneToday ? '' : 'primary '}block lg" data-act="start-sheet">${icon('plus')}${doneToday || next ? 'Zusätzlich trainieren' : 'Workout starten'}</button>
      </div>`;
  }

  return `<button type="button" class="btn primary block lg" data-act="start-sheet">${icon('play')}Workout starten</button>`;
}

// ---------------------------------------------------------------------------
// Übersicht: Trainingsplan (Tage des aktiven Plans mit Übungen)
// ---------------------------------------------------------------------------

function trainingPlanHTML(plan, keepOpen) {
  if (!plan) {
    const hasPlans = allPlans().length > 0;
    return `
      <a class="card pad tr-cta" href="${esc(href(hasPlans ? { view: 'plans' } : { view: 'plans', create: 1 }))}">
        <span class="tr-cta-title">${icon('list-checks', { size: 20 })}${hasPlans ? 'Plan auswählen' : 'Plan erstellen'}</span>
        <span class="tr-hint">${hasPlans
          ? 'Aktiviere einen deiner Pläne – dann plant die App deine Woche und sagt dir, was heute dran ist.'
          : 'Zum Beispiel Push/Pull/Beine. Die Tage wechseln sich automatisch ab.'}</span>
      </a>`;
  }
  const days = planDays(plan);
  if (!days.length) return `<a class="card pad tr-cta" href="${esc(href({ plan: plan.id }))}"><span class="tr-cta-title">${icon('plus', { size: 20 })}Ersten Tag anlegen</span></a>`;
  return `<div class="vstack gap-2">${days.map((d, i) => {
    const items = dayExercises(d);
    const name = dayName(d, i);
    return `
      <details class="card tr-details tr-plan-day" data-keep="${esc(d.id)}"${keepOpen.has(d.id) ? ' open' : ''}>
        <summary><span class="ellipsis">${esc(name)}</span><span class="tr-wd-cur">${esc(plural(items.length, 'Übung', 'Übungen'))}</span>${icon('chevron-down', { size: 18, cls: 'tr-details-chev' })}</summary>
        ${items.length
    ? `<div class="list tr-pday-list">${items.map((item, n) => `<button type="button" class="list-item tappable tr-pex" data-detail="${esc(item.exerciseId)}">${planExMainHTML(item, n)}</button>`).join('')}</div>`
    : '<p class="tr-hint">Noch keine Übungen an diesem Tag.</p>'}
        <a class="btn block" href="${esc(href({ plan: plan.id, day: d.id }))}">${icon('edit', { size: 18 })}${esc(name)} anpassen</a>
      </details>`;
  }).join('')}</div>`;
}

function exerciseProgressHTML(done) {
  return `
    <div class="list">
      ${done.slice(0, 3).map((d) => `
        <button type="button" class="list-item tappable" data-detail="${esc(d.id)}" data-name="${esc(d.def.name)}">
          <span class="li-main"><span class="li-title">${esc(d.def.name)}</span><span class="li-sub">${esc(`${relDay(d.sessions[0].workout.date)}: ${setsSummary(d.sessions[0].sets, d.def)}`)}</span></span>
          <span class="li-end">${sparkHTML(d.def, d.sessions)}${icon('chevron-right', { size: 18 })}</span>
        </button>`).join('')}
      <a class="list-item tappable" href="${esc(href({ view: 'exercises' }))}">
        <span class="li-icon">${icon('book', { size: 18 })}</span>
        <span class="li-main"><span class="li-title">${done.length ? 'Alle Übungen & Bibliothek' : 'Übungsbibliothek'}</span><span class="li-sub">${esc(done.length ? `${plural(done.length, 'Übung', 'Übungen')} trainiert · Fortschritt & Rekorde` : 'Mit Animation, Muskeln und Startgewicht')}</span></span>
        <span class="li-end">${icon('chevron-right', { size: 18 })}</span>
      </a>
    </div>`;
}

/** Re-Render gebündelt (mehrere Store-Events direkt hintereinander → ein Render). */
function renderScheduler(render) {
  let queued = false;
  let alive = true;
  const schedule = () => {
    if (queued || !alive) return;
    queued = true;
    Promise.resolve().then(() => {
      queued = false;
      if (alive) render();
    });
  };
  schedule.stop = () => { alive = false; };
  return schedule;
}

function mountOverview(root) {
  syncPlanSlots();

  const render = () => {
    const finished = finishedWorkouts();
    const running = runningWorkout();
    const today = todayISO();
    const plan = activePlan();
    const keepOpen = new Set(Array.from(root.querySelectorAll('details[data-keep][open]')).map((d) => d.dataset.keep));
    const calHref = esc(href({ view: 'calendar' }));

    const historyHTML = finished.length
      ? `<div class="list">${finished.slice(0, HISTORY_PREVIEW).map(workoutRowHTML).join('')}</div>`
      : `<div class="card"><div class="empty">
          <div class="empty-icon">${icon('dumbbell')}</div>
          <div class="empty-title">Noch kein Training</div>
          <div class="empty-text">Starte dein erstes Workout – Gewicht und Wiederholungen trägst du direkt beim Training ein.</div>
        </div></div>`;

    const bw = bodyweightEntries();
    const latest = bw[bw.length - 1];
    const trend = bwTrend(bw);
    const bwHTML = latest
      ? `<div class="card pad tr-bw-card">
          <div class="tr-bw-top">
            <div class="stat"><span class="stat-label">${esc(relDay(latest.date))}</span><span class="stat-value num">${esc(fmt.num(latest.kg, 2))}<span class="stat-unit">kg</span></span></div>
            <button type="button" class="btn sm" data-act="bw-add">${icon('plus', { size: 16 })}Eintragen</button>
          </div>
          ${trend ? `<div class="tr-bw-trend">${esc(trend)}</div>` : ''}
          ${bw.length >= 2 ? `<div class="tr-chart">${bwChartHTML(bw.slice(-30), 110)}</div>` : ''}
        </div>`
      : `<button type="button" class="card pad tr-tips-teaser" data-act="bw-add">${icon('weight', { size: 20 })}<span>Trag dein Gewicht ein, um deinen Aufbau zu verfolgen.</span>${icon('plus', { size: 18 })}</button>`;

    root.innerHTML = `
      <header class="view-header">
        <h1 class="vh-title">Training</h1>
        <div class="vh-sub">${esc(`KW ${isoWeek(today)} · ${fmtDate(today, 'medium')}`)}</div>
        <div class="vh-actions">
          <a class="icon-btn" href="${esc(href({ view: 'plans' }))}" aria-label="Meine Trainingspläne">${icon('list-checks')}</a>
          <a class="icon-btn" href="${esc(href({ view: 'exercises' }))}" aria-label="Übungen & Fortschritt">${icon('chart')}</a>
        </div>
      </header>
      <div class="view-body">
        <section class="section">${todayCardHTML(running)}</section>
        <section class="section">
          <div class="section-head tr-sec-head">
            <h2 class="section-title"><a href="${calHref}">Wochenplan</a></h2>
            <a href="${calHref}">Monat & Jahr${icon('chevron-right', { size: 16 })}</a>
          </div>
          ${weekPlanHTML(finished, keepOpen)}
        </section>
        <section class="section">
          <div class="section-head tr-sec-head">
            <h2 class="section-title">Trainingsplan</h2>
            ${plan ? `<a href="${esc(href({ plan: plan.id }))}"><span class="ellipsis">${esc(planName(plan))}</span>${icon('chevron-right', { size: 16 })}</a>` : ''}
          </div>
          ${trainingPlanHTML(plan, keepOpen)}
        </section>
        <section class="section">
          <div class="section-head">
            <h2 class="section-title">Schritte</h2>
            <a href="${esc(href({ view: 'steps' }))}">Verlauf${icon('chevron-right', { size: 16 })}</a>
          </div>
          ${stepsCardHtml()}
        </section>
        <section class="section">
          <div class="section-head">
            <h2 class="section-title">Verlauf</h2>
            ${finished.length > HISTORY_PREVIEW ? `<a href="${esc(href({ view: 'history' }))}">Alle${icon('chevron-right', { size: 16 })}</a>` : ''}
          </div>
          ${historyHTML}
        </section>
        <section class="section">
          <div class="section-head"><h2 class="section-title">Übungen & Fortschritt</h2></div>
          ${exerciseProgressHTML(doneExercises())}
        </section>
        <section class="section">
          <div class="section-head">
            <h2 class="section-title">Körpergewicht</h2>
            ${latest ? `<a href="${esc(href({ view: 'bodyweight' }))}">Verlauf${icon('chevron-right', { size: 16 })}</a>` : ''}
          </div>
          ${bwHTML}
        </section>
      </div>`;
  };

  const schedule = renderScheduler(render);
  const resync = () => {
    syncPlanSlots();
    schedule();
  };

  const updateLive = () => {
    const el = root.querySelector('[data-ref="live-min"]');
    if (!el) return;
    const running = runningWorkout();
    if (running) el.textContent = fmtDuration(workoutMinutes(running));
  };

  const offs = [
    on(root, 'click', '[data-act]', (e, el) => {
      switch (el.dataset.act) {
        case 'start-sheet':
          openStartFlow();
          break;
        case 'start-slot':
          runSlot(el.dataset.slot, startPlanDay);
          break;
        case 'quick-slot':
          runSlot(el.dataset.slot, quickCompleteDay);
          break;
        case 'slot-menu':
          slotMenu(el.dataset.slot);
          break;
        case 'bw-add':
          addBodyweight();
          break;
        case 'steps-import':
          openStepsImport();
          break;
        default:
          break;
      }
    }),
    on(root, 'click', '[data-week]', (e, el) => {
      weekTab = el.dataset.week === '1' ? 1 : 0;
      render();
    }),
    on(root, 'click', '[data-cell]', (e, el) => dayCellAction(el.dataset.cell)),
    on(root, 'change', '[data-wd-day]', (e, el) => {
      const plan = activePlan();
      if (!plan) return;
      haptic();
      setWeekdayDay(plan, Number(el.dataset.wdDay), el.value);
    }),
    on(root, 'click', '[data-wd]', (e, el) => {
      const n = Number(el.dataset.wd);
      const cur = trainingWeekdays();
      const next = cur.includes(n) ? cur.filter((x) => x !== n) : cur.concat([n]);
      if (!next.length) {
        toast('Mindestens ein Trainingstag muss bleiben.');
        return;
      }
      haptic();
      if (setTrainingWeekdays(next)) syncPlanSlots({ force: true });
    }),
    on(root, 'click', '[data-detail]', (e, el) => openExerciseDetail(el.dataset.detail, el.dataset.name || '')),
    store.subscribe('workouts', resync),
    store.subscribe('trainingPlans', resync),
    store.subscribe('settings', resync),
    store.subscribe('planSlots', schedule),
    store.subscribe('bodyweight', schedule),
    store.subscribe('steps', schedule),
    store.subscribe('customExercises', schedule)
  ];
  const timer = setInterval(updateLive, 20000);
  render();
  return () => {
    schedule.stop();
    clearInterval(timer);
    offs.forEach((off) => off());
  };
}

// ---------------------------------------------------------------------------
// Wochenplan → Monat & Jahr: trainierte Tage rot
// ---------------------------------------------------------------------------

/** Kurz fürs Monatsraster: Plan-Tag, sonst Workout-Name ohne „-Training“. */
function shortWorkoutLabel(w) {
  const name = cleanName(w.name, 40);
  return dayNameOf(w.planId, w.dayId) || name.replace(/[\s–-]+(training|workout)$/i, '') || 'Training';
}

function mountCalendar(root, { mode = 'month', month = '' } = {}) {
  const today = todayISO();
  let year = mode === 'year';
  let cur = startOfMonth(isValidISO(`${month}-01`) ? `${month}-01` : today);

  root.innerHTML = `
    <header class="view-header">
      <a class="vh-back" href="#training">${icon('chevron-left')}<span>Training</span></a>
      <h1 class="vh-title">Trainingstage</h1>
    </header>
    <div class="view-body" data-ref="cal"></div>`;
  const body = root.querySelector('[data-ref="cal"]');

  const monthHTML = (byDay, weekStart) => monthGridHtml(cur, weekStart, (d) => {
    const list = byDay.get(d);
    const day = `<span class="cg-n num">${parseISO(d).getDate()}</span>`;
    const cls = `cg-day${d === today ? ' today' : ''}`;
    if (!list) return `<span class="${cls}">${day}</span>`;
    const label = list.map(shortWorkoutLabel).join(', ');
    return `<button type="button" class="${cls} on" data-trained="${esc(d)}" aria-label="${esc(`${fmtDate(d, 'long')}: ${label}`)}">${day}<span class="cg-tag">${esc(shortWorkoutLabel(list[0]))}</span>${list.length > 1 ? `<span class="cg-tag">+${list.length - 1}</span>` : ''}</button>`;
  });

  const yearHTML = (byDay, weekStart) => yearGridHtml(cur.slice(0, 4), weekStart, {
    count: (days) => days.reduce((n, d) => n + (byDay.get(d) || []).length, 0),
    countLabel: (n) => plural(n, 'Training', 'Trainings'),
    dayAttrs: (d) => `class="${byDay.has(d) ? 'on' : ''}${d === today ? ' today' : ''}"`
  });

  const render = () => {
    const y = cur.slice(0, 4);
    const list = year ? trainedBetween(`${y}-01-01`, `${y}-12-31`) : trainedBetween(cur, endOfMonth(cur));
    const byDay = new Map();
    list.forEach((w) => byDay.set(w.date, (byDay.get(w.date) || []).concat([w])));
    const weekStart = Number(store.settings().weekStart) === 0 ? 0 : 1;
    const isLast = year ? y >= today.slice(0, 4) : cur >= startOfMonth(today);
    body.innerHTML = `
      <div class="segmented" role="tablist" aria-label="Ansicht">
        ${[['month', 'Monat'], ['year', 'Jahr']].map(([k, l]) => `<button type="button" role="tab" class="${(k === 'year') === year ? 'active' : ''}" aria-selected="${(k === 'year') === year}" data-mode="${k}">${l}</button>`).join('')}
      </div>
      <div class="date-nav cg-nav">
        <button type="button" class="icon-btn" data-step="-1" aria-label="${year ? 'Voriges Jahr' : 'Voriger Monat'}">${icon('chevron-left')}</button>
        <div aria-live="polite"><span class="dn-title">${esc(year ? y : fmtDate(cur, 'month'))}</span><span class="dn-sub">${esc(plural(list.length, 'Training', 'Trainings'))}</span></div>
        <button type="button" class="icon-btn" data-step="1" aria-label="${year ? 'Nächstes Jahr' : 'Nächster Monat'}"${isLast ? ' disabled' : ''}>${icon('chevron-right')}</button>
      </div>
      ${year ? yearHTML(byDay, weekStart) : monthHTML(byDay, weekStart)}`;
  };

  // Stand in der Adresse merken, damit „Zurück“ aus einem Workout wieder hier landet
  const show = () => {
    try { history.replaceState(history.state, '', href({ view: 'calendar', mode: year ? 'year' : '', m: cur.slice(0, 7) })); } catch (e) { /* ignorieren */ }
    render();
  };

  const offs = [
    on(root, 'click', '[data-mode]', (e, el) => {
      year = el.dataset.mode === 'year';
      show();
    }),
    on(root, 'click', '[data-step]', (e, el) => {
      const next = addMonths(cur, Number(el.dataset.step) * (year ? 12 : 1));
      cur = next > startOfMonth(today) ? startOfMonth(today) : next;
      show();
    }),
    on(root, 'click', '[data-month]', (e, el) => {
      cur = el.dataset.month;
      year = false;
      show();
      window.scrollTo(0, 0);
    }),
    on(root, 'click', '[data-trained]', (e, el) => openWorkoutsOf(trainedBetween(el.dataset.trained, el.dataset.trained))),
    store.subscribe('workouts', render)
  ];
  render();
  return () => offs.forEach((off) => off());
}

// ---------------------------------------------------------------------------
// Meine Pläne (Liste)
// ---------------------------------------------------------------------------

function planDaysText(plan) {
  const days = planDays(plan);
  return days.length ? days.map((d, i) => dayName(d, i)).join(' · ') : 'Noch keine Tage';
}

function mountPlans(root, { create = false } = {}) {
  syncPlanSlots();

  const render = () => {
    const plans = allPlans();
    const activeId = store.settings().activePlanId;

    const listHTML = plans.length
      ? `<div class="list">${plans.map((p) => {
        const isActive = p.id === activeId;
        return `
          <a class="list-item tappable" href="${esc(href({ plan: p.id }))}">
            <span class="li-icon">${icon(isActive ? 'calendar-check' : 'list', { size: 18 })}</span>
            <span class="li-main">
              <span class="li-title">${esc(planName(p))}</span>
              <span class="li-sub">${esc(planDaysText(p))}</span>
            </span>
            <span class="li-end">${isActive ? '<span class="badge accent">Aktiv</span>' : ''}${icon('chevron-right', { size: 18 })}</span>
          </a>`;
      }).join('')}</div>`
      : `<div class="card"><div class="empty">
          <div class="empty-icon">${icon('list-checks')}</div>
          <div class="empty-title">Noch kein eigener Plan</div>
          <div class="empty-text">Starte mit einer Vorlage wie Push/Pull/Beine oder bau deinen Plan selbst. Die Tage wechseln sich automatisch ab.</div>
          <button type="button" class="btn primary" data-act="new-plan">${icon('plus', { size: 18 })}Plan erstellen</button>
        </div></div>`;

    root.innerHTML = `
      <header class="view-header">
        <a class="vh-back" href="#training">${icon('chevron-left')}<span>Training</span></a>
        <h1 class="vh-title">Meine Pläne</h1>
        <div class="vh-actions"><button type="button" class="icon-btn" data-act="new-plan" aria-label="Neuen Plan erstellen">${icon('plus')}</button></div>
      </header>
      <div class="view-body">
        <section class="section">
          <div class="section-head"><h2 class="section-title">Pläne</h2>${plans.length ? `<button type="button" data-act="new-plan">${icon('plus', { size: 16 })}Neu</button>` : ''}</div>
          ${listHTML}
        </section>
      </div>`;
  };

  const schedule = renderScheduler(render);
  const offs = [
    on(root, 'click', '[data-act="new-plan"]', () => createPlanFlow()),
    store.subscribe('trainingPlans', schedule),
    store.subscribe('settings', schedule)
  ];
  render();
  if (create) {
    try { history.replaceState(history.state, '', href({ view: 'plans' })); } catch (e) { /* ignorieren */ }
    requestAnimationFrame(() => { if (root.isConnected) createPlanFlow(); });
  }
  return () => {
    schedule.stop();
    offs.forEach((off) => off());
  };
}

// ---------------------------------------------------------------------------
// Plan bearbeiten (Tage, Übungen, Sätze/Wdh.)
// ---------------------------------------------------------------------------

/** Plan-Tage kopieren, mutieren und speichern. fn(days, plan) → false bricht ab. */
function mutatePlan(planId, fn, { resync = false } = {}) {
  const plan = store.get('trainingPlans', planId);
  if (!plan) return null;
  const days = planDays(plan).map((d) => ({ ...d, exercises: dayExercises(d).map((e) => ({ ...e })) }));
  if (fn(days, plan) === false) return null;
  const saved = store.update('trainingPlans', planId, { days });
  if (saved && resync) syncPlanSlots();
  return saved;
}

function normalizeReps(raw) {
  const s = String(raw ?? '').replace(/\s+/g, '').replace(/[–—]/g, '-');
  const m = /^(\d{1,3})(?:-(\d{1,3}))?$/.exec(s);
  if (!m) return null;
  const lo = Number(m[1]);
  const hi = m[2] !== undefined ? Number(m[2]) : null;
  if (lo <= 0 || (hi !== null && hi < lo)) return null;
  return hi !== null && hi !== lo ? `${lo}-${hi}` : String(lo);
}

/** Inhalt einer Plan-Übung (Übersicht & Editor): Nummer, Name, Sätze × Wdh. */
function planExMainHTML(item, i) {
  const def = getDef(item.exerciseId);
  const sets = clamp(Math.round(num(item.sets)) || DEFAULT_SETS, 1, MAX_PLAN_SETS);
  const reps = rangeText(item.reps || def.repRange || '');
  const unit = unitOf(def) === 'reps' ? '' : unitSuffix(def);
  return `
      <span class="tr-pex-no num" aria-hidden="true">${i + 1}</span>
      <span class="li-main">
        <span class="li-title">${esc(def.missing ? 'Gelöschte Übung' : def.name)}</span>
        ${def.muscle ? `<span class="li-sub">${esc(def.muscle)}</span>` : ''}
      </span>
      <span class="tr-pex-sets num">${esc(`${sets} × ${reps || '–'}${unit}`)}</span>`;
}

/** Zeile im Editor: Tippen öffnet das Menü, der Griff rechts verschiebt. */
function planExRowHTML(item, i, list) {
  return `
    <div class="list-item ro-row tr-pex" data-id="${i}">
      <button type="button" class="tr-tpl-main" data-act="pex" data-i="${i}">${planExMainHTML(item, i)}</button>
      ${list.length > 1 ? `<span class="ro-grip" aria-hidden="true">${icon('grip', { size: 20 })}</span>` : ''}
    </div>`;
}

function mountPlanEditor(root, planId, { dayId = '' } = {}) {
  let sorters = [];
  let deferred = false; // Änderung während des Ziehens → danach neu zeichnen

  /** Übungen eines Tages per Griff sortieren; ids = bisherige Positionen in neuer Reihenfolge. */
  const setupDay = (listEl, day) => setupReorder(listEl, {
    indicator: 'line',
    onDrop: (ids) => mutatePlan(planId, (days) => {
      const d = days.find((x) => x.id === day.id);
      const same = d && d.exercises.map((e) => e.exerciseId).join() === dayExercises(day).map((e) => e.exerciseId).join();
      if (same) d.exercises = ids.map((i) => d.exercises[i]);
      return Boolean(same);
    }),
    onState: (active) => {
      if (active || !deferred) return;
      deferred = false;
      schedule();
    }
  });

  const render = () => {
    if (sorters.some((x) => x.active)) {
      deferred = true;
      return;
    }
    sorters.forEach((x) => x.destroy());
    sorters = [];
    const plan = store.get('trainingPlans', planId);
    if (!plan) {
      root.innerHTML = `
        <header class="view-header compact">
          <a class="vh-back" href="${esc(href({ view: 'plans' }))}">${icon('chevron-left')}<span>Pläne</span></a>
          <h1 class="vh-title">Plan nicht gefunden</h1>
        </header>
        <div class="view-body">
          <div class="card"><div class="empty">
            <div class="empty-icon">${icon('list-checks')}</div>
            <div class="empty-title">Diesen Plan gibt es nicht (mehr)</div>
            <div class="empty-text">Er wurde vielleicht gelöscht.</div>
            <a class="btn" href="${esc(href({ view: 'plans' }))}">Zu meinen Plänen</a>
          </div></div>
        </div>`;
      return;
    }
    const active = store.settings().activePlanId === plan.id;
    const days = planDays(plan);

    const statusHTML = active
      ? ''
      : `<section class="section"><div class="card pad tr-plan-status">
          <p class="tr-hint">Aktiviere den Plan, damit er deine Woche plant und dir zeigt, was heute dran ist.</p>
          <button type="button" class="btn primary block" data-act="plan-activate">${icon('check', { size: 18 })}Als aktiven Plan nutzen</button>
        </div></section>`;

    const daysHTML = days.map((d, di) => {
      const items = dayExercises(d);
      return `
        <article class="card tr-pday" data-day="${esc(d.id)}">
          <div class="tr-pday-head">
            <button type="button" class="tr-ex-title" data-act="day-rename">
              <span class="tr-ex-name">${esc(dayName(d, di))}</span>
              <span class="tr-ex-meta">${esc(`Tag ${di + 1} · ${plural(items.length, 'Übung', 'Übungen')}`)}</span>
            </button>
            <button type="button" class="icon-btn plain sm" data-act="day-menu" aria-label="${esc(`Optionen für ${dayName(d, di)}`)}">${icon('more')}</button>
          </div>
          ${items.length ? `<div class="list tr-pday-list">${items.map(planExRowHTML).join('')}</div>` : '<p class="tr-hint tr-pday-empty">Noch keine Übungen an diesem Tag.</p>'}
          ${items.length < MAX_DAY_EXERCISES ? `<button type="button" class="btn ghost sm block tr-add-set" data-act="day-add-ex">${icon('plus', { size: 18 })}Übung hinzufügen</button>` : ''}
        </article>`;
    }).join('');

    root.innerHTML = `
      <header class="view-header compact">
        <a class="vh-back" href="${esc(href({ view: 'plans' }))}">${icon('chevron-left')}<span>Pläne</span></a>
        <h1 class="vh-title"><button type="button" class="tr-title-btn" data-act="plan-rename">${esc(planName(plan))}</button></h1>
        <div class="vh-sub">${esc(`${active ? 'Aktiv' : 'Nicht aktiv'} · ${plural(days.length, 'Tag', 'Tage')}`)}</div>
        <div class="vh-actions"><button type="button" class="icon-btn" data-act="plan-menu" aria-label="Weitere Optionen">${icon('more')}</button></div>
      </header>
      <div class="view-body">
        ${statusHTML}
        <section class="section">
          <div class="section-head"><h2 class="section-title">Plan-Tage</h2><span class="small muted">in dieser Reihenfolge</span></div>
          <p class="tr-hint mb-2">Zieh eine Übung am Griff rechts, um sie zu verschieben.</p>
          <div class="vstack gap-3">${daysHTML || '<div class="card pad"><p class="tr-hint">Noch keine Tage – leg den ersten an.</p></div>'}</div>
          ${days.length < MAX_PLAN_DAYS ? `<button type="button" class="btn block lg tr-add-ex" data-act="day-add">${icon('plus')}Tag hinzufügen</button>` : ''}
        </section>
        <section class="section">
          <button type="button" class="btn ghost block danger-text" data-act="plan-delete">${icon('trash', { size: 18 })}Plan löschen</button>
        </section>
      </div>`;
    root.querySelectorAll('.tr-pday').forEach((card, i) => {
      const listEl = card.querySelector('.tr-pday-list');
      if (listEl) sorters.push(setupDay(listEl, days[i]));
    });
  };

  const getDay = (el) => {
    const card = el.closest('[data-day]');
    if (!card) return null;
    const plan = store.get('trainingPlans', planId);
    if (!plan) return null;
    const days = planDays(plan);
    const idx = days.findIndex((d) => d.id === card.dataset.day);
    return idx === -1 ? null : { plan, days, idx, day: days[idx] };
  };

  async function renamePlan() {
    const plan = store.get('trainingPlans', planId);
    if (!plan) return;
    const v = await formSheet({
      title: 'Plan umbenennen',
      fields: [{ name: 'name', label: 'Name', type: 'text', value: planName(plan), required: true, maxlength: 60 }]
    });
    if (!v) return;
    store.update('trainingPlans', planId, { name: cleanName(v.name) || planName(plan) });
  }

  async function deletePlan() {
    const plan = store.get('trainingPlans', planId);
    if (!plan) return;
    const ok = await confirmDialog({
      title: 'Plan löschen?',
      message: `„${planName(plan)}“ wird gelöscht. Deine bisherigen Workouts bleiben erhalten.`,
      confirmText: 'Löschen',
      danger: true
    });
    if (!ok) return;
    const wasActive = store.settings().activePlanId === planId;
    const removed = store.remove('trainingPlans', planId);
    if (!removed) return;
    if (wasActive) store.setSetting('activePlanId', null);
    syncPlanSlots();
    navigate('training', { view: 'plans' }, { replace: true });
    toast('Plan gelöscht', {
      actionText: 'Rückgängig',
      onAction: () => {
        store.restore('trainingPlans', removed);
        if (wasActive) activatePlan(removed.id);
        else syncPlanSlots();
      }
    });
  }

  async function planMenu() {
    const plan = store.get('trainingPlans', planId);
    if (!plan) return;
    const active = store.settings().activePlanId === planId;
    const choice = await actionSheet({
      title: planName(plan),
      actions: [
        { label: 'Umbenennen', value: 'rename', icon: icon('edit') },
        active
          ? { label: 'Nicht mehr als aktiven Plan nutzen', value: 'deactivate', icon: icon('x') }
          : { label: 'Als aktiven Plan nutzen', value: 'activate', icon: icon('check') },
        { label: 'Plan duplizieren', value: 'copy', icon: icon('copy') },
        { label: 'Plan löschen', value: 'delete', icon: icon('trash'), danger: true }
      ]
    });
    switch (choice) {
      case 'rename': renamePlan(); break;
      case 'activate':
        activatePlan(planId);
        toast('Plan aktiviert – deine Woche ist geplant.', { type: 'success' });
        break;
      case 'deactivate':
        activatePlan(null);
        toast('Kein Plan mehr aktiv');
        break;
      case 'copy': {
        const fresh = store.get('trainingPlans', planId);
        if (!fresh) break;
        const copy = store.add('trainingPlans', { name: cleanName(`${planName(fresh)} (Kopie)`), days: cloneDays(fresh.days) });
        toast('Plan dupliziert', { type: 'success' });
        navigate('training', { plan: copy.id });
        break;
      }
      case 'delete': deletePlan(); break;
      default: break;
    }
  }

  async function renameDay(L) {
    const v = await formSheet({
      title: 'Tag umbenennen',
      fields: [{ name: 'name', label: 'Name', type: 'text', value: dayName(L.day, L.idx), required: true, maxlength: 40, placeholder: 'z. B. Push' }]
    });
    if (!v) return;
    mutatePlan(planId, (days) => {
      const d = days.find((x) => x.id === L.day.id);
      if (!d) return false;
      d.name = cleanName(v.name, 40) || d.name;
      return true;
    });
  }

  async function addDay() {
    const plan = store.get('trainingPlans', planId);
    if (!plan || planDays(plan).length >= MAX_PLAN_DAYS) return;
    const n = planDays(plan).length;
    const v = await formSheet({
      title: 'Tag hinzufügen',
      fields: [{ name: 'name', label: 'Name', type: 'text', value: `Tag ${String.fromCharCode(65 + n)}`, required: true, maxlength: 40, placeholder: 'z. B. Beine' }],
      submitText: 'Hinzufügen'
    });
    if (!v) return;
    mutatePlan(planId, (days) => {
      if (days.length >= MAX_PLAN_DAYS) return false;
      days.push({ id: newDayId(), name: cleanName(v.name, 40) || `Tag ${days.length + 1}`, exercises: [] });
      return true;
    }, { resync: true });
  }

  async function dayMenu(L) {
    const total = L.days.length;
    const name = dayName(L.day, L.idx);
    const choice = await actionSheet({
      title: name,
      actions: [
        { label: 'Jetzt trainieren', value: 'start', icon: icon('play') },
        { label: 'Als erledigt eintragen', value: 'done', sub: 'Mit den Gewichten vom letzten Mal', icon: icon('check-square') },
        { label: 'Umbenennen', value: 'rename', icon: icon('edit') },
        { label: 'Nach oben', value: 'up', icon: icon('arrow-up'), disabled: L.idx === 0 },
        { label: 'Nach unten', value: 'down', icon: icon('arrow-down'), disabled: L.idx >= total - 1 },
        { label: 'Tag duplizieren', value: 'copy', icon: icon('copy'), disabled: total >= MAX_PLAN_DAYS },
        { label: 'Tag löschen', value: 'delete', icon: icon('trash'), danger: true, disabled: total <= 1 }
      ]
    });
    if (!choice) return;
    if (choice === 'start' || choice === 'done') {
      if (!(await ensureNoRunning())) return;
      const plan = store.get('trainingPlans', planId);
      if (plan) (choice === 'done' ? quickCompleteDay : startPlanDay)(plan, L.day.id);
      return;
    }
    if (choice === 'rename') {
      renameDay(L);
      return;
    }
    if (choice === 'up' || choice === 'down') {
      mutatePlan(planId, (days) => {
        const i = days.findIndex((d) => d.id === L.day.id);
        const j = i + (choice === 'up' ? -1 : 1);
        if (i === -1 || j < 0 || j >= days.length) return false;
        const [d] = days.splice(i, 1);
        days.splice(j, 0, d);
        return true;
      }, { resync: true });
      return;
    }
    if (choice === 'copy') {
      mutatePlan(planId, (days) => {
        const i = days.findIndex((d) => d.id === L.day.id);
        if (i === -1 || days.length >= MAX_PLAN_DAYS) return false;
        const src = days[i];
        days.splice(i + 1, 0, { id: newDayId(), name: cleanName(`${dayName(src, i)} (Kopie)`, 40), exercises: dayExercises(src).map((e) => ({ ...e })) });
        return true;
      }, { resync: true });
      return;
    }
    if (choice === 'delete') {
      const count = dayExercises(L.day).length;
      const ok = await confirmDialog({
        title: 'Tag löschen?',
        message: count ? `„${name}“ mit ${plural(count, 'Übung', 'Übungen')} wird aus dem Plan entfernt.` : `„${name}“ wird aus dem Plan entfernt.`,
        confirmText: 'Löschen',
        danger: true
      });
      if (!ok) return;
      const before = store.get('trainingPlans', planId);
      const saved = mutatePlan(planId, (days) => {
        const i = days.findIndex((d) => d.id === L.day.id);
        if (i === -1 || days.length <= 1) return false;
        days.splice(i, 1);
        return true;
      }, { resync: true });
      if (saved && before) {
        toast(`${name} gelöscht`, {
          actionText: 'Rückgängig',
          onAction: () => {
            if (store.get('trainingPlans', planId)) {
              store.update('trainingPlans', planId, { days: before.days });
              syncPlanSlots();
            }
          }
        });
      }
    }
  }

  async function addExercisesToDay(L) {
    const existing = dayExercises(L.day).map((e) => e.exerciseId);
    const ids = await pickExercises({ title: `Übungen für ${dayName(L.day, L.idx)}`, exclude: existing, excludeLabel: 'schon an diesem Tag' });
    if (!ids.length) return;
    let dropped = 0;
    mutatePlan(planId, (days) => {
      const d = days.find((x) => x.id === L.day.id);
      if (!d) return false;
      ids.map((id) => getDef(id)).filter((def) => !def.missing).forEach((def) => {
        if (d.exercises.length >= MAX_DAY_EXERCISES) {
          dropped++;
          return;
        }
        d.exercises.push({ exerciseId: def.id, sets: DEFAULT_SETS, reps: def.repRange || '8-12' });
      });
      return true;
    });
    if (dropped) toast(`Höchstens ${MAX_DAY_EXERCISES} Übungen pro Tag – ${plural(dropped, 'Übung wurde', 'Übungen wurden')} nicht hinzugefügt.`);
  }

  async function editSetsReps(L, i) {
    const item = dayExercises(L.day)[i];
    if (!item) return;
    const def = getDef(item.exerciseId);
    const v = await formSheet({
      title: def.missing ? 'Sätze & Ziel' : def.name,
      fields: [
        { name: 'sets', label: 'Sätze', type: 'number', step: 1, min: 1, max: MAX_PLAN_SETS, value: clamp(Math.round(num(item.sets)) || DEFAULT_SETS, 1, MAX_PLAN_SETS), required: true, half: true },
        { name: 'reps', label: `Ziel (${repsHead(def)})`, type: 'text', value: rangeText(item.reps || def.repRange || '').replace('–', '-'), required: true, maxlength: 7, placeholder: 'z. B. 8-12', half: true }
      ],
      submitText: 'Speichern'
    });
    if (!v) return;
    const reps = normalizeReps(v.reps);
    if (!reps) {
      toast('Gib das Ziel als Zahl oder Bereich an, z. B. „10“ oder „8-12“.');
      return;
    }
    const sets = clamp(Math.round(num(v.sets)) || DEFAULT_SETS, 1, MAX_PLAN_SETS);
    mutatePlan(planId, (days) => {
      const d = days.find((x) => x.id === L.day.id);
      const ex = d ? dayExercises(d)[i] : null;
      if (!ex || ex.exerciseId !== item.exerciseId) return false;
      ex.sets = sets;
      ex.reps = reps;
      return true;
    });
  }

  async function exMenu(L, i) {
    const items = dayExercises(L.day);
    const item = items[i];
    if (!item) return;
    const def = getDef(item.exerciseId);
    const choice = await actionSheet({
      title: def.missing ? 'Gelöschte Übung' : def.name,
      actions: [
        ...(def.missing ? [] : [{ label: 'Details, Muskeln & Technik', value: 'info', icon: icon('info') }]),
        { label: 'Sätze & Wiederholungen', value: 'sets', sub: `${clamp(Math.round(num(item.sets)) || DEFAULT_SETS, 1, MAX_PLAN_SETS)} × ${rangeText(item.reps || def.repRange || '')}`, icon: icon('edit') },
        { label: 'Nach oben', value: 'up', icon: icon('arrow-up'), disabled: i === 0 },
        { label: 'Nach unten', value: 'down', icon: icon('arrow-down'), disabled: i >= items.length - 1 },
        { label: 'Übung ersetzen', value: 'replace', icon: icon('repeat') },
        { label: 'Übung entfernen', value: 'remove', icon: icon('trash'), danger: true }
      ]
    });
    if (!choice) return;
    const sameItem = (d) => {
      const list = dayExercises(d);
      return list[i] && list[i].exerciseId === item.exerciseId ? list : null;
    };
    switch (choice) {
      case 'info':
        openExerciseDetail(item.exerciseId);
        break;
      case 'sets':
        editSetsReps(L, i);
        break;
      case 'up':
      case 'down':
        mutatePlan(planId, (days) => {
          const d = days.find((x) => x.id === L.day.id);
          if (!d || !sameItem(d)) return false;
          d.exercises = dayExercises(d);
          const j = i + (choice === 'up' ? -1 : 1);
          if (j < 0 || j >= d.exercises.length) return false;
          const [moved] = d.exercises.splice(i, 1);
          d.exercises.splice(j, 0, moved);
          return true;
        });
        break;
      case 'replace': {
        const ids = await pickExercises({ title: 'Übung ersetzen', multi: false, exclude: items.map((e) => e.exerciseId), excludeLabel: 'schon an diesem Tag' });
        const next = ids.length ? getDef(ids[0]) : null;
        if (!next || next.missing) return;
        mutatePlan(planId, (days) => {
          const d = days.find((x) => x.id === L.day.id);
          if (!d || !sameItem(d)) return false;
          d.exercises = dayExercises(d);
          d.exercises[i] = { exerciseId: next.id, sets: d.exercises[i].sets, reps: next.repRange || d.exercises[i].reps || '8-12' };
          return true;
        });
        break;
      }
      case 'remove': {
        const saved = mutatePlan(planId, (days) => {
          const d = days.find((x) => x.id === L.day.id);
          if (!d || !sameItem(d)) return false;
          d.exercises = dayExercises(d);
          d.exercises.splice(i, 1);
          return true;
        });
        if (saved) {
          toast(`${def.missing ? 'Übung' : def.name} entfernt`, {
            actionText: 'Rückgängig',
            onAction: () => mutatePlan(planId, (days) => {
              const d = days.find((x) => x.id === L.day.id);
              if (!d) return false;
              d.exercises = dayExercises(d);
              d.exercises.splice(Math.min(i, d.exercises.length), 0, { ...item });
              return true;
            })
          });
        }
        break;
      }
      default:
        break;
    }
  }

  const schedule = renderScheduler(render);
  const offs = [
    on(root, 'click', '[data-act]', (e, el) => {
      const act = el.dataset.act;
      switch (act) {
        case 'plan-rename': renamePlan(); return;
        case 'plan-menu': planMenu(); return;
        case 'plan-delete': deletePlan(); return;
        case 'plan-activate':
          activatePlan(planId);
          toast('Plan aktiviert – deine Woche ist geplant.', { type: 'success' });
          return;
        case 'day-add': addDay(); return;
        default: break;
      }
      const L = getDay(el);
      if (!L) return;
      switch (act) {
        case 'day-rename': renameDay(L); break;
        case 'day-menu': dayMenu(L); break;
        case 'day-add-ex': addExercisesToDay(L); break;
        case 'pex': exMenu(L, Number(el.dataset.i)); break;
        default: break;
      }
    }),
    store.subscribe('trainingPlans', schedule),
    store.subscribe('settings', schedule),
    store.subscribe('customExercises', schedule)
  ];
  render();
  if (dayId) {
    requestAnimationFrame(() => {
      const card = Array.from(root.querySelectorAll('.tr-pday')).find((c) => c.dataset.day === dayId);
      if (card) card.scrollIntoView({ block: 'start' });
    });
  }
  return () => {
    schedule.stop();
    sorters.forEach((x) => x.destroy());
    offs.forEach((off) => off());
  };
}

// ---------------------------------------------------------------------------
// View-Export
// ---------------------------------------------------------------------------

function resetHash() {
  try {
    history.replaceState(history.state, '', '#training');
  } catch (e) { /* ignorieren */ }
}

export default {
  id: 'training',
  title: 'Training',
  mount(root, params) {
    const get = (k) => (params && typeof params.get === 'function' ? params.get(k) : null);
    const workoutId = get('workout');
    const exerciseId = get('exercise');
    const planId = get('plan');
    const view = get('view');

    if (workoutId) {
      const w = store.get('workouts', workoutId);
      if (w) return w.endedAt ? mountFinished(root, workoutId) : mountActive(root, workoutId);
      toast('Dieses Workout gibt es nicht mehr.');
      resetHash();
      return mountOverview(root);
    }
    if (exerciseId) return mountExercise(root, exerciseId);
    if (planId) return mountPlanEditor(root, planId, { dayId: get('day') || '' });
    if (view === 'calendar') return mountCalendar(root, { mode: get('mode') || '', month: get('m') || '' });
    if (view === 'plans') return mountPlans(root, { create: get('create') === '1' });
    if (view === 'exercises') return mountLibrary(root);
    if (view === 'bodyweight') return mountBodyweight(root);
    if (view === 'steps') return mountSteps(root);
    if (view === 'history') return mountHistory(root);
    if (get('start') === '1') {
      try { history.replaceState(history.state, '', '#training'); } catch (e) { /* ignorieren */ }
      const cleanup = mountOverview(root);
      requestAnimationFrame(() => { if (root.isConnected) openStartFlow(); });
      return cleanup;
    }
    return mountOverview(root);
  }
};
