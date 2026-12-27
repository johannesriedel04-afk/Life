// Zielberechnung (rein, ohne Imports): Mifflin-St-Jeor × Aktivitätsfaktor + Ziel-Anpassung.
// Wird von settings.js (Anzeige/Übernehmen) und store.js (autoGoals beim neuen Körpergewicht) genutzt.

/**
 * Ziel-Vorgaben: kcal-Anpassung und Protein je kg Körpergewicht.
 * fatShare: Fettanteil an der Energie (sonst FAT_MIN_SHARE). carbsPerKg: Liegen die Kohlenhydrate darüber, steigt Fett bis FAT_MAX_SHARE.
 */
export const GOAL_PRESETS = Object.freeze([
  Object.freeze({ id: 'bulk', label: 'Aufbauen', desc: 'Leichter Kalorienüberschuss (+300 kcal) für Muskelaufbau.', adj: 300, proteinPerKg: 2.0, fatShare: 0.30, carbsPerKg: 5 }),
  Object.freeze({ id: 'cut', label: 'Definieren', desc: 'Kaloriendefizit (−400 kcal), um Fett zu verlieren und Muskeln zu halten.', adj: -400, proteinPerKg: 2.2 }),
  Object.freeze({ id: 'maintain', label: 'Halten', desc: 'Kalorien auf Erhaltung – Gewicht stabil halten.', adj: 0, proteinPerKg: 1.8 }),
  Object.freeze({ id: 'recomp', label: 'Recomp', desc: 'Kalorien auf Erhaltung, viel Protein – Muskeln auf- und Fett abbauen.', adj: 0, proteinPerKg: 2.0 })
]);

/** Aktivitätsfaktoren (PAL) für den Gesamtumsatz. */
export const ACTIVITY_LEVELS = Object.freeze([
  Object.freeze({ value: 1.2, label: 'Kaum aktiv', desc: 'Sitzend, kaum Bewegung' }),
  Object.freeze({ value: 1.375, label: 'Leicht aktiv', desc: '1–3× Training pro Woche' }),
  Object.freeze({ value: 1.55, label: 'Mäßig aktiv', desc: '3–5× Training pro Woche' }),
  Object.freeze({ value: 1.725, label: 'Sehr aktiv', desc: '6–7× Training pro Woche' }),
  Object.freeze({ value: 1.9, label: 'Extrem aktiv', desc: 'Körperliche Arbeit plus Training' })
]);

export const DEFAULT_ACTIVITY = 1.55;
export const FAT_PER_KG = 0.9;
export const FAT_MIN_SHARE = 0.25;   // Fett mind. 25 % der Energie
export const FAT_MAX_SHARE = 0.35;   // und höchstens 35 % (EFSA/ACSM)
export const FIBER_GOAL = 30;        // g pro Tag (DGE: mind. 30 g)
export const SUGAR_MAX_SHARE = 0.10; // freier Zucker max. 10 % der Energie (WHO)
export const SALT_MAX = 6;           // g pro Tag (DGE)
const MIN_KCAL = 1200;

function num(v, fallback) {
  if (v === null || v === undefined || v === '') return fallback;
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

function round1(n) {
  return Math.round(n * 10) / 10;
}

export function goalPreset(id) {
  return GOAL_PRESETS.find((g) => g.id === id) || GOAL_PRESETS[0];
}

/** Nächstliegende Aktivitätsstufe zu einem Faktor. */
export function activityLevel(value) {
  const v = num(value, DEFAULT_ACTIVITY);
  return ACTIVITY_LEVELS.reduce((best, a) => (Math.abs(a.value - v) < Math.abs(best.value - v) ? a : best), ACTIVITY_LEVELS[0]);
}

/**
 * Energie nach Protein auf Fett und Kohlenhydrate verteilen → { fat, carbs } in g.
 * Aufbauen (V3.5): 30 % Fett (DGE), bis 35 %, solange die Kohlenhydrate sonst über 5 g/kg lägen. Für Muskelaufbau
 * reichen 3–5 g/kg (Iraki 2019, ISSN 2018); mehr brachte bei gleichem Protein nicht nachweisbar mehr Muskeln (Henselmans 2022, 2026).
 */
export function splitMacros({ kcal, protein, kg, goal }) {
  const { fatShare = FAT_MIN_SHARE, carbsPerKg = 0 } = goalPreset(goal);
  // Mindestens 0,9 g/kg, aber nie unter 25 % der Energie (DGE/EFSA) – sonst stuft
  // nutrition-ref.js das eigene Auto-Ziel als „zu wenig“ ein.
  const low = Math.max(Math.round(FAT_PER_KG * kg), Math.round((kcal * fatShare) / 9));
  const capped = carbsPerKg ? Math.min((kcal * FAT_MAX_SHARE) / 9, (kcal - protein * 4 - carbsPerKg * kg * 4) / 9) : 0;
  const fat = Math.max(low, Math.round(capped));
  return { fat, carbs: Math.max(0, Math.round((kcal - protein * 4 - fat * 9) / 4)) };
}

/**
 * Berechnet Tagesziele aus Profil-Settings.
 * → { kcal, protein, carbs, fat, fiber, sugarMax, saltMax, tdee, bmr, adj, activity, proteinPerKg, fatPerKg, goal }
 */
export function computeGoals(settings = {}) {
  const s = settings && typeof settings === 'object' ? settings : {};
  const kg = num(s.bodyweight, 75);
  const cm = num(s.heightCm, 180);
  const age = num(s.age, 20);
  const activity = Math.min(2.5, Math.max(1, num(s.activity, DEFAULT_ACTIVITY)));
  const sexAdj = s.sex === 'f' ? -161 : 5;
  const bmr = 10 * kg + 6.25 * cm - 5 * age + sexAdj;
  const tdee = bmr * activity;
  const preset = goalPreset(s.goal);
  const kcal = Math.max(MIN_KCAL, Math.round((tdee + preset.adj) / 10) * 10);
  const protein = Math.round(preset.proteinPerKg * kg);
  const { fat, carbs } = splitMacros({ kcal, protein, kg, goal: preset.id });
  const sugarMax = Math.round((kcal * SUGAR_MAX_SHARE) / 4);
  return {
    kcal,
    protein,
    carbs,
    fat,
    fiber: FIBER_GOAL,
    sugarMax,
    saltMax: SALT_MAX,
    tdee: Math.round(tdee),
    bmr: Math.round(bmr),
    adj: preset.adj,
    activity,
    proteinPerKg: preset.proteinPerKg,
    fatPerKg: round1(fat / kg),
    goal: preset.id
  };
}

/**
 * Aktive Tagesziele: gespeicherte Werte (kcalGoal …) plus optionale Overrides
 * (fiberGoal, sugarMax, saltMax), sonst berechnet. Nie NaN.
 * → { kcal, protein, carbs, fat, fiber, sugarMax, saltMax }
 */
export function resolveGoals(settings = {}) {
  const s = settings && typeof settings === 'object' ? settings : {};
  const calc = computeGoals(s);
  const kcal = num(s.kcalGoal, calc.kcal);
  return {
    kcal,
    protein: num(s.proteinGoal, calc.protein),
    carbs: num(s.carbsGoal, calc.carbs),
    fat: num(s.fatGoal, calc.fat),
    fiber: num(s.fiberGoal, calc.fiber),
    sugarMax: num(s.sugarMax, Math.round((kcal * SUGAR_MAX_SHARE) / 4)),
    saltMax: round1(num(s.saltMax, calc.saltMax))
  };
}

export default computeGoals;
