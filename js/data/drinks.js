// Alkoholische Getränke (typische Portionen in Deutschland). Reines Datenmodul ohne DOM.
//
// Alkohol (g) = ml × Vol.-% / 100 × 0,8 (Dichte von Ethanol). 1 Standardglas = 10 g Alkohol.
// kcal = Alkohol × 7 + Kohlenhydrate × 4 (Fett/Protein vernachlässigbar).
//
// DRINKS: [{ id, name, type, ml, abv, kcal, alcoholG, carbs, sugar, standard }]
//   abv in Vol.-% (z. B. 5 für Bier), carbs/sugar in g für die ganze Portion,
//   standard = Anzahl Standardgläser (1 Nachkommastelle).

export const STANDARD_DRINK_G = 10;
export const ETHANOL_DENSITY = 0.8;
export const KCAL_PER_G_ALCOHOL = 7;

export const DRINK_TYPES = [
  { id: 'beer', label: 'Bier' },
  { id: 'wine', label: 'Wein & Sekt' },
  { id: 'cocktail', label: 'Cocktails' },
  { id: 'longdrink', label: 'Longdrinks' },
  { id: 'shot', label: 'Shots & Spirituosen' },
  { id: 'cider', label: 'Cider' },
  { id: 'other', label: 'Sonstiges' }
];

const r1 = (n) => Math.round(n * 10) / 10;

function toNum(v) {
  if (v === null || v === undefined || v === '') return 0;
  const n = typeof v === 'number' ? v : parseFloat(String(v).replace(',', '.'));
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/** Alkohol in Gramm. ml = Menge in Millilitern, abv = Vol.-% (5 = 5 %). */
export function alcoholGrams(ml, abv) {
  return r1((toNum(ml) * toNum(abv)) / 100 * ETHANOL_DENSITY);
}

/** Anzahl Standardgläser (10 g Alkohol) für eine Alkoholmenge in Gramm. */
export function standardDrinks(g) {
  return r1(toNum(g) / STANDARD_DRINK_G);
}

/** kcal aus Alkohol (g) und Kohlenhydraten (g). */
export function drinkKcal(alcoholG, carbs = 0) {
  return Math.round(toNum(alcoholG) * KCAL_PER_G_ALCOHOL + toNum(carbs) * 4);
}

// [id, name, type, ml, abv, carbs g (Portion), sugar g (Portion), aliases]
const ROWS = [
  ['beer-033', 'Bier (Pils) 0,33 l', 'beer', 330, 4.9, 10.2, 0, 'Pils, Helles, Flasche'],
  ['beer-05', 'Bier (Pils) 0,5 l', 'beer', 500, 4.9, 15.5, 0, 'Pils, Helles, Halbe'],
  ['beer-1l', 'Maß Bier 1 l', 'beer', 1000, 5.5, 33, 0, 'Maß, Wiesn, Festbier'],
  ['weizen-05', 'Weizenbier 0,5 l', 'beer', 500, 5.4, 17.5, 0, 'Weißbier, Hefeweizen'],
  ['radler-033', 'Radler 0,33 l', 'beer', 330, 2.5, 21.5, 18, 'Alster, Alsterwasser'],
  ['radler-05', 'Radler 0,5 l', 'beer', 500, 2.5, 32.5, 27.5, 'Alster, Alsterwasser'],
  ['beer-free-05', 'Bier alkoholfrei 0,5 l', 'beer', 500, 0.4, 27.5, 15, 'Alkoholfreies Bier, 0,0'],
  ['wine-red-02', 'Rotwein 0,2 l', 'wine', 200, 13, 5.2, 1.2, 'Wein, Rotwein trocken'],
  ['wine-white-02', 'Weißwein 0,2 l', 'wine', 200, 12, 5.2, 1.6, 'Wein, Weißwein trocken'],
  ['wine-rose-02', 'Roséwein 0,2 l', 'wine', 200, 11.5, 7, 5, 'Rosé, Wein'],
  ['wine-spritzer-025', 'Weinschorle 0,25 l', 'wine', 250, 6, 3.3, 1, 'Schorle, Gespritzter'],
  ['sekt-01', 'Sekt / Prosecco 0,1 l', 'wine', 100, 11, 4, 3.5, 'Sekt, Prosecco, Champagner, Schaumwein'],
  ['gluehwein-02', 'Glühwein 0,2 l', 'wine', 200, 9, 21, 20, 'Glühwein, Weihnachtsmarkt'],
  ['aperol-spritz', 'Aperol Spritz', 'cocktail', 180, 9.2, 17.4, 17, 'Spritz, Aperol'],
  ['hugo', 'Hugo', 'cocktail', 200, 5.5, 20, 19.5, 'Holunder Spritz'],
  ['cocktail-sweet', 'Cocktail, süß (z. B. Sex on the Beach)', 'cocktail', 300, 6.3, 30, 28, 'Cocktail, Fruchtcocktail, Tequila Sunrise'],
  ['caipirinha', 'Caipirinha', 'cocktail', 120, 16.7, 15, 15, 'Caipi, Cachaça'],
  ['mojito', 'Mojito', 'cocktail', 200, 9.4, 12, 12, 'Rum, Minze'],
  ['gin-tonic', 'Gin Tonic (4 cl + 0,2 l)', 'longdrink', 240, 6.7, 17, 17, 'Gin, GT, Gin Tonic'],
  ['cuba-libre', 'Cuba Libre (4 cl Rum + 0,2 l Cola)', 'longdrink', 240, 6.7, 21.2, 21.2, 'Rum Cola, Cuba'],
  ['longdrink', 'Longdrink (4 cl + 0,2 l Softdrink)', 'longdrink', 240, 6.7, 20, 20, 'Wodka Energy, Wodka O, Whisky Cola, Mischgetränk'],
  ['shot-vodka', 'Shot Wodka 2 cl', 'shot', 20, 37.5, 0, 0, 'Wodka, Vodka, Kurzer, Schnaps'],
  ['shot-jaeger', 'Shot Jägermeister 2 cl', 'shot', 20, 35, 2.2, 2.2, 'Jägermeister, Kräuterlikör, Kurzer'],
  ['shot-tequila', 'Shot Tequila 2 cl', 'shot', 20, 38, 0, 0, 'Tequila, Kurzer'],
  ['shot-liqueur', 'Likör-Shot 2 cl (süß)', 'shot', 20, 18, 6, 6, 'Pfeffi, Sauer, Likör, Kurzer'],
  ['spirit-4cl', 'Whisky / Rum / Gin pur 4 cl', 'shot', 40, 40, 0, 0, 'Whisky, Rum, Gin, Spirituose'],
  ['cider-033', 'Cider 0,33 l', 'cider', 330, 4.5, 15, 13, 'Cidre, Apfelwein'],
  ['cider-05', 'Cider 0,5 l', 'cider', 500, 4.5, 22.5, 20, 'Cidre, Apfelwein']
];

function buildDrink([id, name, type, ml, abv, carbs, sugar, aliases]) {
  const alcoholG = alcoholGrams(ml, abv);
  return {
    id,
    name,
    type,
    ml,
    abv,
    kcal: drinkKcal(alcoholG, carbs),
    alcoholG,
    carbs: r1(carbs),
    sugar: r1(sugar),
    standard: standardDrinks(alcoholG),
    aliases: aliases ? aliases.split(',').map((a) => a.trim()).filter(Boolean) : []
  };
}

export const DRINKS = ROWS.map(buildDrink);

const DRINK_MAP = new Map(DRINKS.map((d) => [d.id, d]));

export function findDrink(id) {
  return DRINK_MAP.get(id) || null;
}

export function drinksByType(type) {
  return DRINKS.filter((d) => d.type === type);
}

/**
 * Eigenes Getränk berechnen (z. B. „Bier 0,4 l, 5,2 %“).
 * → gleiche Form wie ein DRINKS-Eintrag (id 'custom').
 */
export function customDrink({ name = 'Getränk', ml = 0, abv = 0, carbs = 0, sugar = 0, type = 'other' } = {}) {
  const m = toNum(ml);
  const alcoholG = alcoholGrams(m, abv);
  const c = toNum(carbs);
  return {
    id: 'custom',
    name: String(name || 'Getränk').trim() || 'Getränk',
    type: DRINK_TYPES.some((t) => t.id === type) ? type : 'other',
    ml: m,
    abv: toNum(abv),
    kcal: drinkKcal(alcoholG, c),
    alcoholG,
    carbs: r1(c),
    sugar: r1(Math.min(toNum(sugar), c)),
    standard: standardDrinks(alcoholG),
    aliases: []
  };
}

/**
 * Felder für einen foodLog-Eintrag (date, meal, time setzt der Aufrufer).
 * count = Anzahl Portionen (z. B. 2 Bier). Menge in ml wird als grams gespeichert (Dichte ≈ 1).
 * per100.alcohol = Alkohol-g pro 100 ml, damit alcoholG beim Ändern der Menge mitskaliert werden kann.
 */
export function drinkLogFields(drink, count = 1) {
  const d = drink || customDrink();
  const n = toNum(count) || 1;
  const ml = d.ml * n;
  const per = (v) => (d.ml > 0 ? r1((v / d.ml) * 100) : 0);
  const alcoholG = r1(d.alcoholG * n);
  const carbs = r1(d.carbs * n);
  return {
    name: n === 1 ? d.name : `${String(n).replace('.', ',')} × ${d.name}`,
    brand: '',
    grams: Math.round(ml),
    kcal: Math.round(d.kcal * n),
    protein: 0,
    carbs,
    fat: 0,
    sugar: r1(d.sugar * n),
    fiber: 0,
    salt: 0,
    per100: {
      kcal: d.ml > 0 ? Math.round((d.kcal / d.ml) * 100) : 0,
      protein: 0,
      carbs: per(d.carbs),
      fat: 0,
      sugar: per(d.sugar),
      fiber: 0,
      salt: 0,
      alcohol: per(d.alcoholG)
    },
    source: 'alcohol',
    ref: d.id === 'custom' ? null : d.id,
    alcoholG,
    drinkType: d.type
  };
}
