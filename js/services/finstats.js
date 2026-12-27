// Finanz-Auswertung ohne DOM: Fixkosten/variabel, Monatswerte, Durchschnitt, offene Zuordnungen, Reparaturen beim Import.

import { addMonths, endOfMonth, startOfMonth, daysBetween } from '../core/date.js';
import {
  categorize, isExpenseCategory, isIncomeCategory, isInvestCategory, isTransferCategory, normText, payeeKey, realMerchant, ruleMatches
} from './csvimport.js';

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

/** Kategorien, die von sich aus fix sind. Abos nur, wenn sie wiederkehren oder kein Einzelkauf digitaler Inhalte sind. */
const FIXED_CATS = new Set(['rent', 'utilities', 'phone', 'insurance']);
const DIGITAL_MCC = /^(581[5-8]|596[78])$/;

/** Beitrag einer Buchung → { inc, exp, inv }; Umbuchungen → null. Investieren (Sparplan, Wertpapierkauf) ist keine Ausgabe. */
export function flowOf(t) {
  if (isTransferCategory(t.category)) return null;
  const a = Number(t.amount) || 0;
  if (isInvestCategory(t.category)) return { inc: 0, exp: 0, inv: -a };
  if (isIncomeCategory(t.category)) return { inc: a, exp: 0, inv: 0 };
  if (isExpenseCategory(t.category)) return { inc: 0, exp: -a, inv: 0 };
  return a >= 0 ? { inc: a, exp: 0, inv: 0 } : { inc: 0, exp: -a, inv: 0 };
}

/** Schlüssel eines Händlers für Regeln und Fixkosten. */
export function merchantKey(t) {
  return payeeKey(t.payee) || normText(t.purpose).split(' ').filter((w) => !/\d/.test(w)).slice(0, 2).join(' ');
}

/** → (Buchung) => ist das eine Fixkosten-Buchung? overrides: { händler: true|false } vom Nutzer, hat Vorrang. */
export function fixedTest(recurring, overrides = {}) {
  const ids = new Set(recurring.flatMap((r) => (r.interval.id === 'weekly' ? [] : r.txIds)));
  return (t) => {
    const f = flowOf(t);
    if (!f || !f.exp) return false;
    const own = overrides[merchantKey(t)];
    if (own === true || own === false) return own;
    if (FIXED_CATS.has(t.category) || ids.has(t.id)) return true;
    return t.category === 'subscriptions' && !DIGITAL_MCC.test(String(t.mcc || ''));
  };
}

/** Summen eines Zeitraums: Einnahmen, Fixkosten, variable Kosten, investiert, übrig (= Einnahmen − Ausgaben). */
export function sums(txs, isFixed, from, to) {
  const s = { inc: 0, fix: 0, vari: 0, inv: 0, count: 0 };
  txs.forEach((t) => {
    if (t.date < from || t.date > to) return;
    s.count++;
    const f = flowOf(t);
    if (!f) return;
    s.inc += f.inc;
    s.inv += f.inv;
    if (f.exp) s[isFixed(t) ? 'fix' : 'vari'] += f.exp;
  });
  const out = { inc: r2(s.inc), fix: r2(s.fix), vari: r2(s.vari), inv: r2(s.inv), count: s.count };
  out.exp = r2(out.fix + out.vari);
  out.over = r2(out.inc - out.exp);
  return out;
}

/**
 * Zeitraum, für den die Daten vollständig sind → { start, end }.
 * Maßgeblich sind die Bankkonten: Trade Republic wird immer ganz exportiert, ein später erster Tag heißt dort nur, dass es das Konto noch nicht gab.
 * Bei mehreren Banken zählt der gemeinsame Zeitraum; ein Konto, das seit Monaten keine Umsätze hat, hält die anderen nicht auf.
 */
export function coverage(txs, accounts) {
  const per = new Map();
  txs.forEach((t) => {
    if (!t.hash) return;
    const o = per.get(t.accountId) || { first: t.date, last: t.date, n: 0, tr: 0 };
    if (t.date < o.first) o.first = t.date;
    if (t.date > o.last) o.last = t.date;
    o.n++;
    if (String(t.hash).startsWith('tr-')) o.tr++;
    per.set(t.accountId, o);
  });
  const all = accounts.filter((a) => !a.archived && a.type !== 'depot').map((a) => per.get(a.id)).filter((o) => o && o.n >= 10);
  const banks = all.filter((o) => o.tr < o.n / 2);
  let use = banks.length ? banks : all;
  if (!use.length) {
    if (!txs.length) return { start: '', end: '' };
    const days = txs.map((t) => t.date).sort();
    return { start: days[0], end: days[days.length - 1] };
  }
  const newest = use.map((o) => o.last).sort().pop();
  use = use.filter((o) => daysBetween(o.last, newest) <= 60);
  return { start: use.map((o) => o.first).sort().pop(), end: use.map((o) => o.last).sort()[0] };
}

/** Abgeschlossene Monate mit vollständigen Daten, neueste zuerst, höchstens max. An den Rändern dürfen ein paar Tage ohne Buchung fehlen. */
export function fullMonths({ start, end }, today, max = 6) {
  const out = [];
  if (!start) return out;
  let m = addMonths(startOfMonth(today), -1);
  while (m > start && daysBetween(end, endOfMonth(m)) > 5) m = addMonths(m, -1);
  while (out.length < max && daysBetween(end, endOfMonth(m)) <= 5 && (m >= start || daysBetween(m, start) <= 7)) {
    out.push(m);
    m = addMonths(m, -1);
  }
  return out;
}

/** Durchschnitt pro Monat über die vollen Monate → sums-Form + months, byCat: Map(Kategorie → Ø) */
export function average(txs, isFixed, months) {
  const n = months.length;
  if (!n) return null;
  const from = months[n - 1];
  const to = endOfMonth(months[0]);
  const s = sums(txs, isFixed, from, to);
  const byCat = new Map();
  txs.forEach((t) => {
    if (t.date < from || t.date > to) return;
    const f = flowOf(t);
    if (f && f.exp) byCat.set(t.category || 'other', (byCat.get(t.category || 'other') || 0) + f.exp / n);
  });
  return { inc: r2(s.inc / n), fix: r2(s.fix / n), vari: r2(s.vari / n), inv: r2(s.inv / n), exp: r2(s.exp / n), over: r2(s.over / n), months: n, byCat };
}

/** Fixkosten nach Händler: [{ key, name, category, monthly, last, count }] im Schnitt pro Monat. */
export function fixedList(txs, isFixed, months, nameOf) {
  if (!months.length) return [];
  const from = months[months.length - 1];
  const to = endOfMonth(months[0]);
  const map = new Map();
  txs.forEach((t) => {
    if (t.date < from || !isFixed(t)) return;
    const key = merchantKey(t) || '?';
    const o = map.get(key) || { key, name: nameOf(t), category: t.category, sum: 0, last: '', amount: 0, count: 0 };
    if (t.date <= to) { o.sum += flowOf(t).exp; o.count++; }
    if (t.date > o.last) { o.last = t.date; o.amount = -t.amount; o.name = nameOf(t); o.category = t.category; }
    map.set(key, o);
  });
  return [...map.values()].filter((o) => o.count).map((o) => ({ ...o, monthly: r2(o.sum / months.length) })).filter((o) => o.monthly > 0).sort((a, b) => b.monthly - a.monthly);
}

/** Ausgaben Tag für Tag aufaddiert → [Summe bis Tag 1, bis Tag 2, …]. */
export function cumulative(txs, month, isVar = () => true) {
  const days = Number(endOfMonth(month).slice(8, 10));
  const per = new Array(days).fill(0);
  txs.forEach((t) => {
    if (t.date.slice(0, 7) !== month.slice(0, 7) || !isVar(t)) return;
    const f = flowOf(t);
    if (f) per[Number(t.date.slice(8, 10)) - 1] += f.exp;
  });
  let sum = 0;
  return per.map((v) => { sum += v; return r2(sum); });
}

/** Noch nicht zugeordnet: „Sonstiges“, ohne Regel und nicht bewusst so gelassen. → Gruppen nach Händler, größte zuerst. */
export function openMerchants(txs, rules) {
  const map = new Map();
  txs.forEach((t) => {
    if (t.catOk || t.splitOf || (t.category && t.category !== 'other' && t.category !== 'income-other')) return;
    if (rules.some((r) => ruleMatches(r, t) && (t.amount < 0 || !isExpenseCategory(r.category)))) return;
    const key = `${t.amount >= 0 ? 'in' : 'out'}|${merchantKey(t) || t.id}`;
    if (!map.has(key)) map.set(key, { key, match: merchantKey(t), field: payeeKey(t.payee) ? 'payee' : 'purpose', type: t.amount >= 0 ? 'in' : 'out', items: [], sum: 0 });
    const g = map.get(key);
    g.items.push(t);
    g.sum += Math.abs(t.amount);
  });
  return [...map.values()].map((g) => ({ ...g, sum: r2(g.sum) })).sort((a, b) => b.sum - a.sum);
}

/* ---------- Reparaturen ---------- */

/**
 * Alte Importe aus einer Datei ohne Komma („-1299“ statt „-12,99“) → Änderungen „durch 100“. Geprüft wird je Import (Buchungen,
 * die kurz hintereinander angelegt wurden) und nur, was vor V4 importiert wurde (ohne imp). Einzelne von Hand korrigierte Beträge stören nicht.
 */
export function centRepairs(txs) {
  const old = txs.filter((t) => t.hash && !t.imp && !String(t.hash).startsWith('tr-')).sort((a, b) => (Number(a.createdAt) || 0) - (Number(b.createdAt) || 0));
  const batches = [];
  old.forEach((t) => {
    const last = batches[batches.length - 1];
    const at = Number(t.createdAt) || 0;
    if (last && last.acc === t.accountId && at - last.at < 60000) { last.items.push(t); last.at = at; } else batches.push({ acc: t.accountId, at, items: [t] });
  });
  return batches.flatMap(({ items }) => {
    const whole = items.filter((t) => Number.isInteger(t.amount));
    if (items.length < 15 || whole.length < items.length * 0.95) return [];
    // Ein Sparkonto mit lauter runden Überweisungen ist kein Fehler: Cent-Beträge enden meist krumm
    if (whole.filter((t) => Math.abs(t.amount) % 5 !== 0).length < whole.length * 0.25) return [];
    return whole.map((t) => ({ id: t.id, amount: r2(t.amount / 100) }));
  });
}

/** Ältere Importe nachziehen: Händler hinter PayPal zeigen, neue Kategorien (Drogerie, Alkohol) nutzen. Eigene Regeln gelten weiter. */
export function catRepairs(txs, rules) {
  const NEW = new Set(['drugstore', 'alcohol']);
  const out = [];
  txs.forEach((t) => {
    if (!t.hash || t.catOk) return;
    const payee = realMerchant(t.payee, t.purpose);
    const cat = categorize({ ...t, payee }, rules);
    const patch = {};
    if (payee !== t.payee) patch.payee = payee;
    const loose = !t.category || t.category === 'other' || t.category === 'income-other';
    if (cat !== t.category && ((loose && cat !== 'other' && cat !== 'income-other') || (NEW.has(cat) && ['groceries', 'leisure', 'restaurant'].includes(t.category)))) patch.category = cat;
    if (Object.keys(patch).length) out.push({ id: t.id, ...patch });
  });
  return out;
}

/**
 * Geld zwischen eigenen Konten: Zu jeder Umbuchung ohne Gegenbuchung die passende suchen (anderes Konto, gleicher Betrag mit anderem Vorzeichen,
 * höchstens 4 Tage Abstand). Schon gefundene Paare bleiben außen vor, und nur nicht zugeordnete Buchungen kommen infrage:
 * Sonst würde bei jedem Lauf eine weitere normale Ausgabe über denselben Betrag zur Umbuchung.
 */
export function transferRepairs(txs) {
  const fits = (k, t) => t.accountId && t.accountId !== k.accountId && Math.abs(t.amount + k.amount) < 0.005 && Math.abs(daysBetween(t.date, k.date)) <= 4;
  const nearest = (k, list) => list.sort((a, b) => Math.abs(daysBetween(a.date, k.date)) - Math.abs(daysBetween(b.date, k.date)))[0];
  const known = txs.filter((t) => t.category === 'transfer' && t.accountId);
  const done = new Set();
  known.forEach((k) => {
    if (done.has(k.id)) return;
    const m = nearest(k, known.filter((t) => t.id !== k.id && !done.has(t.id) && fits(k, t)));
    if (m) { done.add(k.id); done.add(m.id); }
  });
  const LOOSE = new Set(['', 'other', 'income-other', 'savings']);
  const out = [];
  known.filter((k) => !done.has(k.id)).forEach((k) => {
    const m = nearest(k, txs.filter((t) => !done.has(t.id) && !t.catOk && LOOSE.has(t.category || '') && fits(k, t)));
    if (!m) return;
    done.add(m.id);
    out.push({ id: m.id, category: 'transfer' });
  });
  return out;
}
