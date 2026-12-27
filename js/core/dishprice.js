// Geschätzter Preis eines Gerichts: Menge jeder Zutat × typischer Supermarktpreis (data/prices.js).
// Eigene und gescannte Lebensmittel stehen nicht in der Preisliste. Für sie zählt das ähnlichste Lebensmittel
// aus der Datenbank: gleiches Wort im Namen und ähnliche Nährwerte. Findet sich keins, bleibt die Zutat ohne Preis.

import { findFood, normalizeText, searchFoods } from '../data/foods.js';
import { PRICE_PER_KG } from '../data/prices.js';

const EUR = new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' });
const SKIP = new Set(['mit', 'und', 'ohne', 'aus', 'der', 'die', 'das', 'bio', 'natur', 'fein', 'frisch', 'pro', 'high', 'protein']);
const SHOP_FOOD = new Set(['falafel', 'oven-fries']);   // stehen beim Fast Food, haben aber einen Ladenpreis
const cache = new Map();   // Name + Nährwerte → €/kg | null

const n = (v) => Number(v) || 0;

/** Wie weit liegen zwei Lebensmittel je 100 g auseinander? 0 = gleich, über 1 = zu verschieden. */
function distance(a, b) {
  const part = (key, tol) => Math.abs(n(a[key]) - n(b[key])) / Math.max(tol, n(b[key]) * 0.3);
  return Math.max(part('kcal', 25), part('protein', 3), part('carbs', 6), part('fat', 4));
}

/** Gescannte Produkte kommen aus dem Laden: Imbiss- und Restaurantpreise und Kapseln taugen nicht zum Vergleich. */
function shopPrice(food) {
  if (food.cat === 'Fast Food & Gerichte' && !SHOP_FOOD.has(food.id)) return undefined;
  return food.id === 'poke-bowl' || food.id.endsWith('-capsule') ? undefined : PRICE_PER_KG[food.id];
}

function similarPrice(it) {
  if (!it.per100) return null;
  const name = normalizeText(it.name);
  const key = `${name}|${n(it.per100.kcal)}|${n(it.per100.protein)}|${n(it.per100.carbs)}|${n(it.per100.fat)}`;
  if (cache.has(key)) return cache.get(key);
  const words = [...new Set(name.split(' '))].filter((w) => w.length >= 3 && !/^\d/.test(w) && !SKIP.has(w));
  const hits = new Map();   // Lebensmittel → passende Wörter (ganzes Wort im Namen zählt am meisten)
  words.forEach((w) => searchFoods(w, { limit: 40 }).forEach((f) => {
    const whole = normalizeText(f.name).split(' ').includes(w);
    hits.set(f, (hits.get(f) || 0) + (whole ? 1 : 0.6));
  }));
  let best = null;
  hits.forEach((count, food) => {
    const d = distance(it.per100, food.per100);
    const price = shopPrice(food);
    if (d > 1 || price === undefined) return;
    const score = count - d;
    if (!best || score > best.score) best = { score, price };
  });
  const price = best ? best.price : null;
  cache.set(key, price);
  return price;
}

/** Preis einer Zutat in € | null, wenn keiner bekannt ist. */
export function itemPrice(it) {
  const grams = n(it && (it.grams ?? it.g));   // g: Zutat einer Idee
  if (!(grams > 0)) return null;
  const id = it.foodId || (it.source === 'db' && findFood(it.ref) ? it.ref : ''); 
  const known = id ? PRICE_PER_KG[id] : undefined;
  const perKg = known === undefined ? similarPrice(it) : known;
  return perKg === null ? null : (perKg * grams) / 1000;
}

/** Summe über die Zutaten → { eur: Zahl | null, missing: [Namen ohne Preis] } */
export function estimatePrice(items) {
  const missing = [];
  let eur = null;
  (Array.isArray(items) ? items : []).forEach((it) => {
    const p = itemPrice(it);
    if (p === null) missing.push(it.name || 'Zutat');
    else eur = (eur || 0) + p;
  });
  return { eur, missing };
}

/** Geschätzte Beträge auf 10 Cent gerundet: „≈ 2,40 €“. Genauer wäre nur Schein. */
export function priceText(eur) {
  return `≈\u00a0${EUR.format(Math.max(0.1, Math.round(eur * 10) / 10))}`;
}

export const eurText = (eur) => EUR.format(eur);
