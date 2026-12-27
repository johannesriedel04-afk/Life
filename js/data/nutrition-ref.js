// Referenzbereiche für die Tagesbilanz (DGE, WHO, EFSA, DHS, Sporternährung).
// Reines Datenmodul ohne DOM. Alle Mengen pro Tag.
//
// referenceRanges(settings) → { kcal, protein, carbs, fat, sugar, fiber, salt, alcohol }
//   jeder Eintrag: { key, label, unit, min?, max?, target?, ideal?, overOk, info, source, perKg? }
//   source ist nur Dokumentation und wird in der App nicht angezeigt; info ohne Quellen-/Behördennamen schreiben
//   - min/max: Grenzen für classify(); fehlt eine Seite, gibt es dort keine Grenze
//   - target: dein Ziel aus den Einstellungen (falls sinnvoll), ideal: strengere Empfehlung
//   - overOk: true = über max ist unbedenklich (z. B. Protein), nur „mehr als nötig“
// classify(value, range) → 'low' | 'ok' | 'high' (null, wenn value fehlt oder kein range)

import { computeGoals } from '../core/goals.js';

const DEFAULT_WEIGHT = 75;

// Protein in g pro kg Körpergewicht je Ziel (Krafttraining vorausgesetzt).
const PROTEIN_PER_KG = {
  bulk: { min: 1.6, max: 2.2 },
  recomp: { min: 1.6, max: 2.2 },
  cut: { min: 1.8, max: 2.7 },
  maintain: { min: 1.4, max: 2.0 }
};

const FAT_SHARE = { floor: 0.20, min: 0.25, max: 0.35 };
const SUGAR_SHARE = { max: 0.10, ideal: 0.05 };
const FIBER_MIN = 30;
const SALT = { max: 6, ideal: 5 };
const CARBS_FLOOR = 130; // Mindestbedarf des Gehirns an Glukose (g/Tag)
const CARBS_BULK = { min: 3, max: 5 }; // g pro kg: genug für Muskelaufbau mit Krafttraining
const ALCOHOL_MAX = { m: 20, f: 10 }; // g/Tag = 2 bzw. 1 Standardglas à 10 g

function pos(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
}

const r0 = (n) => Math.round(n);
const r1 = (n) => Math.round(n * 10) / 10;

function de(n, digits = 0) {
  const f = 10 ** digits;
  const v = Math.round(n * f) / f;
  return String(digits ? v.toFixed(digits) : v).replace('.', ',');
}

/**
 * Referenzbereiche passend zu Gewicht, Ziel, Geschlecht und Kalorienziel des Nutzers.
 * Überschreibungen aus den Settings: kcalGoal, proteinGoal, carbsGoal, fatGoal, fiberGoal, sugarMax, saltMax.
 */
export function referenceRanges(settings = {}) {
  const s = settings && typeof settings === 'object' ? settings : {};
  const calc = computeGoals(s);
  const kg = pos(s.bodyweight) || DEFAULT_WEIGHT;
  const goal = PROTEIN_PER_KG[s.goal] ? s.goal : 'bulk';
  const sex = s.sex === 'f' ? 'f' : 'm';

  // Energie
  const kcalTarget = pos(s.kcalGoal) || calc.kcal;
  const kcal = {
    key: 'kcal',
    label: 'Kalorien',
    unit: 'kcal',
    min: r0(kcalTarget * 0.9),
    max: r0(kcalTarget * 1.1),
    target: r0(kcalTarget),
    overOk: false,
    info: goal === 'bulk'
      ? 'Dein Ziel = Grundumsatz × Aktivität + ca. 300 kcal Überschuss für den Muskelaufbau. ±10 % sind im grünen Bereich – entscheidend ist der Wochenschnitt.'
      : 'Dein Ziel = Grundumsatz × Aktivität, angepasst an dein Ziel. ±10 % sind im grünen Bereich – entscheidend ist der Wochenschnitt.',
    source: 'Mifflin-St-Jeor-Formel (1990); DGE-Referenzwerte Energie'
  };

  // Protein
  const pk = PROTEIN_PER_KG[goal];
  const pMin = r0(pk.min * kg);
  const pMax = r0(pk.max * kg);
  const protein = {
    key: 'protein',
    label: 'Protein',
    unit: 'g',
    min: pMin,
    max: pMax,
    target: r0(pos(s.proteinGoal) || calc.protein),
    perKg: { min: pk.min, max: pk.max },
    overOk: true,
    info: `Mit Krafttraining ${de(pk.min, 1)}–${de(pk.max, 1)} g pro kg Körpergewicht (bei dir ${pMin}–${pMax} g). `
      + 'Mehr schadet Gesunden nicht, bringt aber kaum zusätzliche Muskeln. Verteil es auf 3–5 Mahlzeiten mit je 20–40 g. '
      + 'Vegetarisch gut: Quark, Skyr, Eier, Tofu, Tempeh, Seitan, Linsen, Bohnen.',
    source: 'Morton et al. 2018 (Meta-Analyse, BJSM); ISSN Position Stand Protein 2017; DGE: 0,8 g/kg ohne Training'
  };

  // Fett: Empfehlung 25–35 % der Energie. Liegt dein eigenes Fettziel etwas darunter,
  // gilt es bis 20 % (EFSA-Untergrenze) noch als „im Rahmen“.
  const fatTarget = r0(pos(s.fatGoal) || calc.fat);
  const fRecMin = r0((kcalTarget * FAT_SHARE.min) / 9);
  const fFloor = r0((kcalTarget * FAT_SHARE.floor) / 9);
  const fMin = Math.max(fFloor, Math.min(fRecMin, fatTarget));
  const fMax = r0((kcalTarget * FAT_SHARE.max) / 9);
  const fat = {
    key: 'fat',
    label: 'Fett',
    unit: 'g',
    min: fMin,
    max: fMax,
    target: fatTarget,
    overOk: false,
    info: `Empfohlen sind 25–35 % deiner Energie (${fRecMin}–${fMax} g). Fett brauchst du für Hormone und fettlösliche Vitamine (A, D, E, K) – nicht dauerhaft unter 20 % (${fFloor} g) gehen. `
      + 'Am besten Raps-, Lein- und Olivenöl, Nüsse, Samen.',
    source: 'DGE-Referenzwerte Fett (30 %, bis 35 % bei hoher Aktivität); EFSA 20–35 % der Energie'
  };

  // Kohlenhydrate = Rest nach Protein und Fett (dein eigenes Ziel liegt immer im Bereich)
  const carbsTarget = r0(pos(s.carbsGoal) || calc.carbs);
  const restMin = (kcalTarget - pMax * 4 - fMax * 9) / 4;
  const restMax = (kcalTarget - pMin * 4 - fMin * 9) / 4;
  const cMax = Math.max(CARBS_FLOOR, r0(restMax), carbsTarget);
  const bulkMin = goal === 'bulk' ? r0(CARBS_BULK.min * kg) : Infinity;
  const cMin = Math.min(cMax, carbsTarget, Math.max(CARBS_FLOOR, Math.min(bulkMin, r0(restMin))));
  const carbs = {
    key: 'carbs',
    label: 'Kohlenhydrate',
    unit: 'g',
    min: cMin,
    max: cMax,
    target: carbsTarget,
    overOk: false,
    info: 'Der Rest deiner Energie nach Protein und Fett – Treibstoff fürs Training und die Regeneration. '
      + (goal === 'bulk'
        ? `Für den Muskelaufbau reichen ${CARBS_BULK.min}–${CARBS_BULK.max} g pro kg Körpergewicht${carbsTarget >= r0(CARBS_BULK.min * kg) ? ` (bei dir ${r0(CARBS_BULK.min * kg)}–${r0(CARBS_BULK.max * kg)} g), ` : ', auch etwas weniger ist in Ordnung, '}solange Kalorien und Protein stimmen. `
        : '')
      + 'Am besten aus Vollkorn, Haferflocken, Kartoffeln, Hülsenfrüchten, Obst und Gemüse.',
    source: 'Iraki et al. 2019 (≥ 3–5 g/kg im Aufbau); Henselmans et al. 2022 und 2026; ISSN Review 2018; ACSM 2016; DGE-Richtwert > 50 % der Energie'
  };

  // Zucker
  const sugarMax = r0(pos(s.sugarMax) || (kcalTarget * SUGAR_SHARE.max) / 4);
  const sugarIdeal = Math.min(sugarMax, r0((kcalTarget * SUGAR_SHARE.ideal) / 4));
  const sugar = {
    key: 'sugar',
    label: 'Zucker',
    unit: 'g',
    max: sugarMax,
    ideal: sugarIdeal,
    overOk: false,
    info: `Empfohlen: freier Zucker unter 10 % der Energie (bei dir max. ${sugarMax} g), besser unter 5 % (${sugarIdeal} g). `
      + 'Die App zählt „davon Zucker“ vom Etikett – also auch Zucker aus Obst und Milch. Nimm den Wert als Orientierung.',
    source: 'WHO Guideline Sugars Intake 2015; DGE/DAG/DDG-Konsensuspapier Zucker 2018'
  };

  // Ballaststoffe
  const fiberMin = r0(pos(s.fiberGoal) || FIBER_MIN);
  const fiber = {
    key: 'fiber',
    label: 'Ballaststoffe',
    unit: 'g',
    min: fiberMin,
    target: fiberMin,
    overOk: true,
    info: `Mindestens ${fiberMin} g pro Tag – aus Vollkorn, Hülsenfrüchten, Gemüse, Obst und Nüssen. `
      + 'Gut für Verdauung, Sättigung und Blutzucker. Steigere langsam und trink genug.',
    source: 'DGE-Referenzwert Ballaststoffe (mind. 30 g/Tag)'
  };

  // Salz
  const saltMax = r1(pos(s.saltMax) || SALT.max);
  const salt = {
    key: 'salt',
    label: 'Salz',
    unit: 'g',
    max: saltMax,
    ideal: Math.min(saltMax, SALT.ideal),
    overOk: false,
    info: `Höchstens ${de(saltMax, saltMax % 1 ? 1 : 0)} g Salz pro Tag, besser unter 5 g. `
      + 'Das meiste steckt in Brot, Käse, Fertiggerichten, Soßen und Fleischersatz – nicht im Salzstreuer.',
    source: 'DGE-Orientierungswert Speisesalz (6 g/Tag); WHO Guideline Sodium Intake 2012'
  };

  // Alkohol
  const aMax = ALCOHOL_MAX[sex];
  const alcohol = {
    key: 'alcohol',
    label: 'Alkohol',
    unit: 'g',
    max: aMax,
    ideal: 0,
    alcoholFreeDays: 2,
    overOk: false,
    info: 'Es gibt keine gesundheitlich unbedenkliche Menge – weniger ist besser. '
      + `Wenn du trinkst: höchstens ${aMax / 10} Standardgl${aMax === 10 ? 'as' : 'äser'} (${aMax} g Alkohol) am Tag und mindestens 2 alkoholfreie Tage pro Woche. `
      + 'Alkohol bremst Muskelaufbau, Regeneration und Schlaf und hat 7 kcal pro Gramm.',
    source: 'DHS – Empfehlungen zum Umgang mit Alkohol; DGE-Positionspapier Alkohol 2024; Parr et al. 2014 (Muskelproteinsynthese)'
  };

  return { kcal, protein, carbs, fat, sugar, fiber, salt, alcohol };
}

/** Reihenfolge für Anzeigen. */
export const REFERENCE_KEYS = ['kcal', 'protein', 'carbs', 'fat', 'sugar', 'fiber', 'salt', 'alcohol'];

/**
 * Einordnung eines Tageswerts. → 'low' | 'ok' | 'high'
 * null, wenn value fehlt/ungültig ist (z. B. Zucker „nicht erfasst“) oder kein range übergeben wurde.
 */
export function classify(value, range) {
  if (!range || value === null || value === undefined || value === '') return null;
  const v = Number(value);
  if (!Number.isFinite(v)) return null;
  if (typeof range.min === 'number' && v < range.min) return 'low';
  if (typeof range.max === 'number' && v > range.max) return 'high';
  return 'ok';
}

/** Kurzer Bereichstext, z. B. „120–165 g“, „max. 60 g“, „mind. 30 g“. */
export function rangeLabel(range) {
  if (!range) return '';
  const u = range.unit ? ` ${range.unit}` : '';
  const f = (n) => de(n, n % 1 ? 1 : 0);
  const hasMin = typeof range.min === 'number';
  const hasMax = typeof range.max === 'number';
  if (hasMin && hasMax) return `${f(range.min)}–${f(range.max)}${u}`;
  if (hasMax) return `max. ${f(range.max)}${u}`;
  if (hasMin) return `mind. ${f(range.min)}${u}`;
  return '';
}

/** Kurze Statusbeschreibung für ein classify()-Ergebnis. */
export function statusText(range, cls) {
  if (!cls) return 'nicht erfasst';
  if (cls === 'ok') return 'im Rahmen';
  const isKcal = range && range.key === 'kcal';
  if (cls === 'low') return isKcal ? 'unter Ziel' : 'zu wenig';
  if (isKcal) return 'über Ziel';
  return range && range.overOk ? 'mehr als nötig' : 'zu viel';
}
