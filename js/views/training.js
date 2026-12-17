// Training: Übersicht, aktives Workout, Workout-Detail, Übungs-Fortschritt, Körpergewicht.
// Unteransichten laufen über Hash-Parameter (#training?workout=…, ?exercise=…, ?view=exercises|bodyweight|history).

import { store } from '../core/store.js';
import { esc, h, on, openSheet, confirmDialog, toast, formSheet, actionSheet, navigate, buildHash, fmt, debounce, haptic } from '../core/ui.js';
import { icon } from '../core/icons.js';
import { line } from '../core/charts.js';
import {
  todayISO, addDays, startOfWeek, rangeDays, weekdayShort, fmtDate, daysBetween,
  fmtDuration, isValidISO, isoWeek, parseISO
} from '../core/date.js';
import {
  PLANS, BEGINNER_TIPS, MUSCLES, EQUIPMENT, TYPE_LABELS, UNIT_LABELS, LEVEL_LABELS,
  findExercise, searchExercises, suggestProgression
} from '../data/exercises.js';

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
const SETTINGS_BW_MIN = 30;
const SETTINGS_BW_MAX = 300;
const SHEET_CLASS = 'v-training tr-sheet';

// Modul-Zustand, der Routenwechsel überdauert
let pendingSummaryId = null;
let tipsOpen = null;            // null = automatisch (offen, solange noch kein Training gespeichert ist)
let bwRange = '3m';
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

const unitOf = (def) => def.unit || (def.type === 'cardio' ? 'min' : 'reps');
const usesWeight = (def) => def.type !== 'cardio';
const weightHead = (def) => (def.assisted ? 'Hilfe' : def.type === 'bodyweight' ? '+kg' : 'kg');
const repsHead = (def) => UNIT_LABELS[unitOf(def)] || 'Wdh.';

function unitSuffix(def) {
  const u = unitOf(def);
  return u === 'reps' ? '' : `${NBSP}${UNIT_LABELS[u]}`;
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
    minW = Math.min(minW, w);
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
      if (cs.minW < ps.minW) items.push({ label: 'Wenigste Hilfe', value: kgText(cs.minW) });
    } else if (cs.maxReps > ps.maxReps) {
      items.push({ label: 'Längster Satz', value: `${fmt.int(cs.maxReps)}${unitSuffix(def)}` });
    }
    if (items.length) records.push({ exerciseId: id, name: def.missing ? g.name : def.name, items });
  });
  return { records, firsts };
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

function startWorkout({ name, exercises = [], planId = null, planDay = null, templateId = null }) {
  const w = store.add('workouts', {
    date: todayISO(),
    name: cleanName(name) || defaultWorkoutName(),
    startedAt: Date.now(),
    endedAt: null,
    note: '',
    exercises,
    ...(planId ? { planId, planDay } : {}),
    ...(templateId ? { templateId } : {})
  });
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

function nextPlanDay(planId) {
  const plan = PLANS.find((p) => p.id === planId);
  if (!plan) return null;
  const last = store.where('workouts', (w) => w.planId === planId && Number.isInteger(w.planDay)).sort(byRecent)[0];
  return last ? (last.planDay + 1) % plan.days.length : null;
}

function startPlanDay(plan, dayIdx) {
  const day = plan.days[dayIdx];
  if (!day) return;
  const exercises = buildExercises(day.exercises);
  startWorkout({ name: day.name, exercises, planId: plan.id, planDay: dayIdx });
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
  toast('Vorlage gespeichert – du findest sie unter „Aus Plan starten“.', { type: 'success' });
  return tpl;
}

// ---------------------------------------------------------------------------
// Sheets: Plan wählen, Übung wählen, Übungsinfo, eigene Übung
// ---------------------------------------------------------------------------

function openPlanSheet() {
  let unsub = () => {};
  const sheet = openSheet({ title: 'Aus Plan starten', body: '', full: true, className: SHEET_CLASS, onClose: () => unsub() });

  const render = () => {
    const templates = store.all('templates').sort((a, b) => num(b.createdAt) - num(a.createdAt));
    const plans = PLANS.map((plan) => {
      const next = nextPlanDay(plan.id);
      const days = plan.days.map((day, i) => {
        const names = day.exercises.map((e) => getDef(e.exerciseId).name).slice(0, 3).join(', ');
        return `
          <button type="button" class="list-item tappable" data-plan="${esc(plan.id)}" data-day="${i}">
            <span class="li-main">
              <span class="li-title">${esc(day.name)}</span>
              <span class="li-sub">${esc(`${plural(day.exercises.length, 'Übung', 'Übungen')} · ${names}${day.exercises.length > 3 ? ' …' : ''}`)}</span>
            </span>
            <span class="li-end">${next === i ? '<span class="badge accent">Als Nächstes</span>' : ''}${icon('chevron-right', { size: 18 })}</span>
          </button>`;
      }).join('');
      return `
        <div class="tr-plan">
          <div class="tr-plan-head">
            <span class="tr-plan-name">${esc(plan.name)}</span>
            ${plan.recommended ? '<span class="badge accent">Empfohlen</span>' : ''}
          </div>
          <p class="tr-plan-desc">${esc(plan.description)}</p>
          <div class="list">${days}</div>
        </div>`;
    }).join('');

    const tplList = templates.length
      ? `<div class="list">${templates.map((t) => {
        const ex = Array.isArray(t.exercises) ? t.exercises : [];
        const names = ex.slice(0, 3).map((e) => getDef(e.exerciseId).name).join(', ');
        return `
          <div class="list-item tr-tpl-row">
            <button type="button" class="tr-tpl-main" data-tpl="${esc(t.id)}">
              <span class="li-icon">${icon('bookmark', { size: 18 })}</span>
              <span class="li-main">
                <span class="li-title">${esc(t.name)}</span>
                <span class="li-sub">${esc(`${plural(ex.length, 'Übung', 'Übungen')}${names ? ` · ${names}` : ''}${ex.length > 3 ? ' …' : ''}`)}</span>
              </span>
            </button>
            <button type="button" class="icon-btn plain sm" data-tpl-menu="${esc(t.id)}" aria-label="Optionen für Vorlage ${esc(t.name)}">${icon('more')}</button>
          </div>`;
      }).join('')}</div>`
      : `<p class="tr-hint">Beende ein Workout und tippe auf „Als Vorlage speichern“ – dann findest du es hier wieder.</p>`;

    sheet.body.innerHTML = `
      <div class="tr-plans">
        <div class="tr-sheet-head">Eigene Vorlagen</div>
        ${tplList}
        <div class="tr-sheet-head">Pläne für Einsteiger</div>
        ${plans}
      </div>`;
  };

  render();
  unsub = store.subscribe('templates', render);

  sheet.body.addEventListener('click', async (e) => {
    const t = e.target instanceof Element ? e.target : null;
    if (!t) return;
    const dayBtn = t.closest('[data-plan][data-day]');
    if (dayBtn) {
      const plan = PLANS.find((p) => p.id === dayBtn.dataset.plan);
      if (plan) startPlanDay(plan, Number(dayBtn.dataset.day));
      return;
    }
    const tplBtn = t.closest('[data-tpl]');
    if (tplBtn) {
      const tpl = store.get('templates', tplBtn.dataset.tpl);
      if (tpl) startTemplate(tpl);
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
      if (choice === 'start') startTemplate(tpl);
      if (choice === 'rename') {
        const v = await formSheet({
          title: 'Vorlage umbenennen',
          fields: [{ name: 'name', label: 'Name', type: 'text', value: tpl.name, required: true, maxlength: 60 }]
        });
        if (v) store.update('templates', tpl.id, { name: cleanName(v.name) });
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

async function createCustomExercise(prefillName = '') {
  const v = await formSheet({
    title: 'Eigene Übung anlegen',
    fields: [
      { name: 'name', label: 'Name', type: 'text', value: cleanName(prefillName), required: true, maxlength: 60, placeholder: 'z. B. Hip Thrust (Maschine)', autofocus: !prefillName },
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
function pickExercises({ title = 'Übung hinzufügen', multi = true, exclude = [] } = {}) {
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
      const sub = [def.muscle, def.equipment, def.custom ? 'Eigene' : '', inWorkout ? 'schon im Workout' : ''].filter(Boolean).join(' · ');
      return `
        <button type="button" class="list-item tappable${sel ? ' tr-picked' : ''}" data-pick="${esc(def.id)}" aria-pressed="${sel}">
          <span class="li-main"><span class="li-title">${esc(def.name)}</span><span class="li-sub">${esc(sub)}</span></span>
          <span class="li-end tr-pick-mark">${icon(sel ? 'circle-check' : 'circle-plus', { size: 22 })}</span>
        </button>`;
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
        el.classList.toggle('tr-picked', sel);
        el.setAttribute('aria-pressed', String(sel));
        const mark = el.querySelector('.tr-pick-mark');
        if (mark) mark.innerHTML = icon(sel ? 'circle-check' : 'circle-plus', { size: 22 });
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

function infoHTML(def) {
  const tags = [];
  const addTag = (t) => { if (t && !tags.includes(t)) tags.push(t); };
  addTag(def.muscle);
  (def.secondary || []).forEach(addTag);
  addTag(def.equipment);
  addTag(LEVEL_LABELS[def.level] || '');
  if (def.custom) addTag('Eigene Übung');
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

function openExerciseInfo(exerciseId, fallbackName = '') {
  const def = getDef(exerciseId, fallbackName);
  const sessions = historyIndex().get(exerciseId) || [];
  const last = sessions[0];
  const lastHTML = last
    ? `<div class="tr-info-last">
        <span class="tr-info-last-label">Letztes Mal · ${esc(relDay(last.workout.date))}</span>
        <span class="tr-info-last-value">${esc(setsSummary(last.sets, def))}</span>
      </div>`
    : '';
  openSheet({
    title: def.name,
    body: `${lastHTML}${infoHTML(def)}`,
    footer: `<a class="btn" href="${esc(href({ exercise: exerciseId }))}">${icon('chart', { size: 18 })}Fortschritt ansehen</a>`,
    className: SHEET_CLASS
  });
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
  const W = () => session.w;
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
    const sugg = active ? suggestProgression(prevSets, range, def) : null;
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
      fields: [{ name: 'note', label: 'Notiz', type: 'textarea', value: ex.note || '', rows: 3, maxlength: 300, placeholder: 'z. B. Sitz auf Stufe 4, Griff eng', autofocus: true }]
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
        { label: 'Infos & Technik', value: 'info', icon: icon('info') },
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
      case 'info': openExerciseInfo(ex.exerciseId, ex.name); break;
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
        case 'ex-info': openExerciseInfo(L.ex.exerciseId, L.ex.name); break;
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
      fields: [{ name: 'name', label: 'Name', type: 'text', value: W().name, required: true, maxlength: 60, autofocus: true }]
    });
    if (!v || session.disposed) return;
    session.commit({ name: cleanName(v.name) || W().name });
    const t = ref('title');
    if (t) t.textContent = W().name;
  }

  async function editNote() {
    const v = await formSheet({
      title: 'Notiz zum Workout',
      fields: [{ name: 'note', label: 'Notiz', type: 'textarea', value: W().note || '', rows: 4, maxlength: 500, placeholder: 'z. B. Wie hast du dich gefühlt?', autofocus: true }]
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
    const removed = store.remove('workouts', id);
    stopRest();
    navigate('training', null, { replace: true });
    if (removed) {
      toast('Workout verworfen', {
        actionText: 'Rückgängig',
        onAction: () => {
          store.restore('workouts', removed);
          navigate('training', { workout: removed.id });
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
      store.remove('workouts', id);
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
    pendingSummaryId = id;
    navigate('training', { workout: id }, { replace: true });
  }

  async function workoutMenu() {
    const choice = await actionSheet({
      title: W().name,
      actions: [
        { label: 'Umbenennen', value: 'rename', icon: icon('edit') },
        { label: W().note ? 'Notiz bearbeiten' : 'Notiz hinzufügen', value: 'note', icon: icon('note') },
        { label: 'Pausen-Timer starten', value: 'rest', icon: icon('timer'), sub: fmt.mmss(num(store.settings().restTimer) || 90) },
        { label: 'Als Vorlage speichern', value: 'template', icon: icon('bookmark') },
        { label: 'Workout verwerfen', value: 'discard', icon: icon('trash'), danger: true }
      ]
    });
    if (session.disposed) return;
    switch (choice) {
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
      <a class="tr-rex-head" href="${esc(href({ exercise: ex.exerciseId }))}">
        <span class="tr-ex-title">
          <span class="tr-ex-name">${esc(name)}${prIds.has(ex.exerciseId) ? `<span class="badge accent tr-pr-badge">${icon('trophy', { size: 12 })}PR</span>` : ''}</span>
          ${def.muscle ? `<span class="tr-ex-meta">${esc(def.muscle)}</span>` : ''}
        </span>
        ${icon('chevron-right', { size: 18 })}
      </a>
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
        <div class="vh-sub">${esc(fmtDate(w.date, 'full'))} · ${esc(timeOf(w.startedAt))} Uhr</div>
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
        <div class="vh-sub">Bearbeiten · ${esc(fmtDate(W().date, 'medium'))}</div>
        <h1 class="vh-title">${esc(W().name)}</h1>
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
      sets: (ex.sets || []).filter((s) => s && num(s.reps) > 0).map((s) => ({ weight: isNum(s.weight) ? Number(s.weight) : 0, reps: Math.round(num(s.reps)), done: true }))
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
    session.commit({ date: v.date, startedAt: start.getTime(), endedAt: start.getTime() + duration });
    render();
    toast('Datum geändert', { type: 'success' });
  }

  async function changeDuration() {
    const cur = Math.max(1, Math.round(workoutMinutes(W())));
    const v = await formSheet({
      title: 'Dauer ändern',
      fields: [{ name: 'min', label: 'Dauer in Minuten', type: 'number', step: 1, value: cur, min: 1, max: 600, required: true, autofocus: true }]
    });
    if (!v || session.disposed || !isNum(v.min)) return;
    session.commit({ endedAt: num(W().startedAt) + Math.round(v.min) * 60000 });
    render();
  }

  async function rename() {
    const v = await formSheet({
      title: 'Workout umbenennen',
      fields: [{ name: 'name', label: 'Name', type: 'text', value: W().name, required: true, maxlength: 60, autofocus: true }]
    });
    if (!v || session.disposed) return;
    session.commit({ name: cleanName(v.name) || W().name });
    render();
  }

  async function editNote() {
    const v = await formSheet({
      title: 'Notiz zum Workout',
      fields: [{ name: 'note', label: 'Notiz', type: 'textarea', value: W().note || '', rows: 4, maxlength: 500, autofocus: true }]
    });
    if (!v || session.disposed) return;
    session.commit({ note: String(v.note || '').trim().slice(0, 500) });
    render();
  }

  function remove() {
    session.dispose();
    const removed = store.remove('workouts', id);
    navigate('training', null, { replace: true });
    if (removed) {
      toast('Workout gelöscht', {
        actionText: 'Rückgängig',
        onAction: () => {
          store.restore('workouts', removed);
          navigate('training', { workout: removed.id });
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
    startWorkout({ name: W().name, exercises, planId: W().planId || null, planDay: W().planDay ?? null, templateId: W().templateId || null });
  }

  async function menu() {
    const choice = await actionSheet({
      title: W().name,
      actions: [
        { label: 'Bearbeiten', value: 'edit', icon: icon('edit') },
        { label: 'Umbenennen', value: 'rename', icon: icon('tag') },
        { label: 'Datum ändern', value: 'date', icon: icon('calendar') },
        { label: 'Dauer ändern', value: 'duration', icon: icon('clock'), sub: fmtDuration(workoutMinutes(W())) },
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

function syncSettingsWeight(entry) {
  const list = bodyweightEntries();
  const latest = list[list.length - 1];
  if (!latest || latest.id !== entry.id) return;
  const kg = round1(num(latest.kg));
  if (kg < SETTINGS_BW_MIN || kg > SETTINGS_BW_MAX) return;
  if (Math.abs(num(store.settings().bodyweight) - kg) < 0.05) return;
  store.setSetting('bodyweight', kg);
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
      { name: 'kg', label: 'Gewicht (kg)', type: 'number', value: isNum(prefill.kg) ? Number(prefill.kg) : fallbackKg, min: BW_MIN, max: BW_MAX, required: true, placeholder: 'z. B. 75,4', autofocus: true, half: true },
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
  if (saved) {
    syncSettingsWeight(saved);
    haptic();
    if (undo) {
      const revert = undo;
      toast(`Eintrag vom ${fmtDate(v.date, 'medium')} ersetzt`, {
        actionText: 'Rückgängig',
        onAction: () => {
          revert();
          const list = bodyweightEntries();
          if (list.length) syncSettingsWeight(list[list.length - 1]);
        }
      });
    } else {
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
      <a class="list-item tappable" href="${esc(href({ exercise: def.id }))}">
        <span class="li-main"><span class="li-title">${esc(def.name)}</span><span class="li-sub">${esc(sub)}</span></span>
        <span class="li-end">${info ? `<span class="badge">${esc(fmt.int(info.sessions.length))}×</span>` : ''}${icon('chevron-right', { size: 18 })}</span>
      </a>`;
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

    const next = sessions.length ? suggestProgression(sessions[0].sets, def.repRange, def) : null;
    const nextHTML = next && next.text ? `
      <div class="tr-ex-line tr-ex-sugg tr-next" data-action="${esc(next.action)}">${icon(suggIcon(next.action), { size: 16 })}<span><b>Nächstes Mal:</b> ${esc(next.text)}</span></div>` : '';

    let prHTML = '';
    if (sessions.length) {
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
          const least = allSets.reduce((a, b) => (num(b.weight) < num(a.weight) ? b : a), allSets[0]);
          prs.push(['Wenigste Hilfe', kgText(num(least.weight)), dateOf(least)]);
        }
        let best = null;
        sessions.forEach((s) => {
          const v = setsStats(s.sets).totalReps;
          if (!best || v > best.v) best = { v, s };
        });
        if (best) prs.push([kind === 'time' ? 'Meiste Zeit in einer Einheit' : 'Meiste Wdh. in einer Einheit', `${fmt.int(best.v)}${kind === 'time' ? unitSuffix(def) : `${NBSP}Wdh.`}`, relDay(best.s.workout.date)]);
      }
      prHTML = `
        <section class="section">
          <div class="section-head"><h2 class="section-title">Rekorde</h2></div>
          <div class="list">${prs.map(([label, value, sub]) => `
            <div class="list-item">
              <span class="li-icon tr-pr-icon">${icon('trophy', { size: 18 })}</span>
              <span class="li-main"><span class="li-title">${esc(label)}</span>${sub ? `<span class="li-sub">${esc(sub)}</span>` : ''}</span>
              <span class="li-end tr-pr-value num">${esc(value)}</span>
            </div>`).join('')}</div>
        </section>`;
    }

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
        ${statsHTML ? `<section class="section">${statsHTML}${nextHTML}</section>` : ''}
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
// Übersicht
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

function weekHTML(finished) {
  const ws = Number(store.settings().weekStart) === 0 ? 0 : 1;
  const today = todayISO();
  const from = startOfWeek(today, ws);
  const days = rangeDays(from, addDays(from, 6));
  const inWeek = finished.filter((w) => w.date >= days[0] && w.date <= days[6]);
  const trained = new Set(inWeek.map((w) => w.date));
  const vol = inWeek.reduce((sum, w) => sum + workoutStats(w).vol, 0);
  const cells = days.map((d) => {
    const on_ = trained.has(d);
    const cls = ['tr-day', on_ ? 'on' : '', d === today ? 'today' : '', d > today ? 'future' : ''].filter(Boolean).join(' ');
    return `
      <div class="${cls}">
        <span class="tr-day-l">${esc(weekdayShort(d))}</span>
        <span class="tr-day-n" aria-label="${esc(`${fmtDate(d, 'long')}${on_ ? ': trainiert' : ''}`)}">${on_ ? icon('check', { size: 15 }) : parseISO(d).getDate()}</span>
      </div>`;
  }).join('');
  const count = inWeek.length;
  return `
    <div class="card pad tr-week-card">
      <div class="tr-week">${cells}</div>
      <div class="tr-week-foot">
        <span><b class="num">${esc(fmt.int(count))}</b> ${count === 1 ? 'Training' : 'Trainings'} diese Woche</span>
        ${vol > 0 ? `<span class="muted num">${esc(volText(vol))}</span>` : `<span class="muted">KW ${esc(String(isoWeek(today)))}</span>`}
      </div>
    </div>`;
}

function tipsHTML(open) {
  return `
    <section class="section">
      <div class="section-head">
        <h2 class="section-title">Anfänger-Tipps</h2>
        <button type="button" data-act="toggle-tips" aria-expanded="${open}">${open ? 'Einklappen' : 'Anzeigen'}${icon(open ? 'chevron-up' : 'chevron-down', { size: 16 })}</button>
      </div>
      ${open ? `<div class="vstack gap-2">${BEGINNER_TIPS.map((t, i) => `
        <details class="card tr-details tr-tip">
          <summary><span class="tr-tip-no num">${i + 1}</span><span>${esc(t.title)}</span>${icon('chevron-down', { size: 18, cls: 'tr-details-chev' })}</summary>
          <div class="tr-details-body"><p>${esc(t.text)}</p></div>
        </details>`).join('')}</div>`
        : `<button type="button" class="card pad tr-tips-teaser" data-act="toggle-tips">${icon('book', { size: 20 })}<span>${esc(`${BEGINNER_TIPS.length} kurze Tipps zu Technik, Steigerung und Regeneration`)}</span>${icon('chevron-right', { size: 18 })}</button>`}
    </section>`;
}

function mountOverview(root) {
  const render = () => {
    const finished = finishedWorkouts();
    const running = runningWorkout();
    const today = todayISO();
    const open = tipsOpen === null ? finished.length === 0 : tipsOpen;
    const recommended = PLANS.find((p) => p.recommended) || PLANS[0];

    const startHTML = running
      ? liveCardHTML(running)
      : `<div class="vstack gap-2">
          <button type="button" class="btn primary block lg" data-act="start-empty">${icon('plus')}Leeres Workout starten</button>
          <button type="button" class="btn block lg" data-act="start-plan">${icon('list')}Aus Plan starten</button>
        </div>`;

    const historyHTML = finished.length
      ? `<div class="list">${finished.slice(0, HISTORY_PREVIEW).map(workoutRowHTML).join('')}</div>`
      : `<div class="card"><div class="empty">
          <div class="empty-icon">${icon('dumbbell')}</div>
          <div class="empty-title">Noch kein Training</div>
          <div class="empty-text">Starte mit dem Ganzkörper-Plan für Anfänger – ${esc(String(recommended.daysPerWeek))}× pro Woche, gut einstellbare Geräte, perfekt zum Reinkommen.</div>
          ${running ? '' : `<button type="button" class="btn primary" data-act="start-recommended">${icon('play', { size: 18 })}${esc(recommended.days[0].name)} starten</button>`}
        </div></div>`;

    const done = doneExercises();
    const exHTML = `
      <div class="list">
        ${done.slice(0, 3).map((d) => `
          <a class="list-item tappable" href="${esc(href({ exercise: d.id }))}">
            <span class="li-icon">${icon('trending-up', { size: 18 })}</span>
            <span class="li-main"><span class="li-title">${esc(d.def.name)}</span><span class="li-sub">${esc(`${relDay(d.sessions[0].workout.date)}: ${setsSummary(d.sessions[0].sets, d.def)}`)}</span></span>
            <span class="li-end">${icon('chevron-right', { size: 18 })}</span>
          </a>`).join('')}
        <a class="list-item tappable" href="${esc(href({ view: 'exercises' }))}">
          <span class="li-icon">${icon('book', { size: 18 })}</span>
          <span class="li-main"><span class="li-title">${done.length ? 'Alle Übungen & Bibliothek' : 'Übungsbibliothek'}</span><span class="li-sub">${esc(done.length ? `${plural(done.length, 'Übung', 'Übungen')} trainiert · Fortschritt & Rekorde` : 'Mit Technik-Tipps und Startgewichten')}</span></span>
          <span class="li-end">${icon('chevron-right', { size: 18 })}</span>
        </a>
      </div>`;

    const bw = bodyweightEntries();
    const latest = bw[bw.length - 1];
    const bwHTML = latest
      ? `<div class="card pad tr-bw-card">
          <div class="tr-bw-top">
            <div class="stat"><span class="stat-label">${esc(relDay(latest.date))}</span><span class="stat-value num">${esc(fmt.num(latest.kg, 2))}<span class="stat-unit">kg</span></span></div>
            <button type="button" class="btn sm" data-act="bw-add">${icon('plus', { size: 16 })}Eintragen</button>
          </div>
          ${bwTrend(bw) ? `<div class="tr-bw-trend">${esc(bwTrend(bw))}</div>` : ''}
          ${bw.length >= 2 ? `<div class="tr-chart">${bwChartHTML(bw.slice(-30), 110)}</div>` : ''}
        </div>`
      : `<button type="button" class="card pad tr-tips-teaser" data-act="bw-add">${icon('weight', { size: 20 })}<span>Trag dein Gewicht ein, um deinen Aufbau zu verfolgen.</span>${icon('plus', { size: 18 })}</button>`;

    root.innerHTML = `
      <header class="view-header">
        <div class="vh-sub">${esc(`KW ${isoWeek(today)} · ${fmtDate(today, 'medium')}`)}</div>
        <h1 class="vh-title">Training</h1>
        <div class="vh-actions">
          <a class="icon-btn" href="${esc(href({ view: 'exercises' }))}" aria-label="Übungen & Fortschritt">${icon('chart')}</a>
        </div>
      </header>
      <div class="view-body">
        <section class="section">${startHTML}</section>
        <section class="section">
          <div class="section-head"><h2 class="section-title">Diese Woche</h2></div>
          ${weekHTML(finished)}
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
          ${exHTML}
        </section>
        <section class="section">
          <div class="section-head">
            <h2 class="section-title">Körpergewicht</h2>
            ${latest ? `<a href="${esc(href({ view: 'bodyweight' }))}">Verlauf${icon('chevron-right', { size: 16 })}</a>` : ''}
          </div>
          ${bwHTML}
        </section>
        ${tipsHTML(open)}
      </div>`;
  };

  const updateLive = () => {
    const el = root.querySelector('[data-ref="live-min"]');
    if (!el) return;
    const running = runningWorkout();
    if (running) el.textContent = fmtDuration(workoutMinutes(running));
  };

  const offs = [
    on(root, 'click', '[data-act]', async (e, el) => {
      switch (el.dataset.act) {
        case 'start-empty':
          if (await ensureNoRunning()) startWorkout({ name: defaultWorkoutName(), exercises: [] });
          break;
        case 'start-plan':
          if (await ensureNoRunning()) openPlanSheet();
          break;
        case 'start-recommended': {
          if (!(await ensureNoRunning())) break;
          const plan = PLANS.find((p) => p.recommended) || PLANS[0];
          const next = nextPlanDay(plan.id);
          startPlanDay(plan, next === null ? 0 : next);
          break;
        }
        case 'toggle-tips': {
          const cur = tipsOpen === null ? finishedWorkouts().length === 0 : tipsOpen;
          tipsOpen = !cur;
          render();
          break;
        }
        case 'bw-add':
          addBodyweight();
          break;
        default:
          break;
      }
    }),
    store.subscribe('workouts', render),
    store.subscribe('bodyweight', render),
    store.subscribe('customExercises', render)
  ];
  const timer = setInterval(updateLive, 20000);
  render();
  return () => {
    clearInterval(timer);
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
    const view = get('view');

    if (workoutId) {
      const w = store.get('workouts', workoutId);
      if (w) return w.endedAt ? mountFinished(root, workoutId) : mountActive(root, workoutId);
      toast('Dieses Workout gibt es nicht mehr.');
      resetHash();
      return mountOverview(root);
    }
    if (exerciseId) return mountExercise(root, exerciseId);
    if (view === 'exercises') return mountLibrary(root);
    if (view === 'bodyweight') return mountBodyweight(root);
    if (view === 'history') return mountHistory(root);
    return mountOverview(root);
  }
};
