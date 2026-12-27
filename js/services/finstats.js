// Finanz-Auswertung ohne DOM: Fixkosten/variabel, Monatswerte, Durchschnitt, offene Zuordnungen, Reparaturen beim Import.

import { addDays, addMonths, endOfMonth, startOfMonth, daysBetween } from '../core/date.js';
import {
  categorize, isExpenseCategory, isIncomeCategory, isInvestCategory, isTransferCategory, normText, payeeKey, realMerchant, ruleMatches
} from './csvimport.js';

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

/** Kategorien, die von sich aus fix sind. Abos nur, wenn sie wiederkehren oder kein Einzelkauf digitaler Inhalte sind. */
const FIXED_CATS = new Set(['rent', 'utilities', 'phone', 'insurance']);
const DIGITAL_MCC = /^(581[5-8]|596[78])$/;

/** Tag, an dem eine Buchung in der Auswertung zählt (siehe accounted), sonst der Buchungstag. */
export const dayOf = (t) => t.m || t.date;

/**
 * Beitrag einer Buchung → { inc, exp, inv }; Umbuchungen → null. Investieren (Sparplan, Wertpapierkauf) ist keine Ausgabe.
 * Geld zurück (Erstattung, Mietanteil der Mitbewohner, Freund zahlt sein Essen) ist keine Einnahme, sondern senkt die Ausgaben.
 */
export function flowOf(t) {
  if (isTransferCategory(t.category)) return null;
  const a = Number(t.amount) || 0;
  if (isInvestCategory(t.category)) return { inc: 0, exp: 0, inv: -a };
  if (t.category === 'refund') return { inc: 0, exp: -a, inv: 0 };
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

/* ---------- Zu welchem Monat gehört das? ---------- */

const REGULAR = new Set(['salary', 'bafoeg', 'parents', 'scholarship']);
const isRegular = (t) => t.amount > 0 && (REGULAR.has(t.category) || (t.category === 'income-other' && t.amount >= 200));
const dom = (iso) => Number(iso.slice(8, 10));

/** Wann kommt das (Haupt-)Gehalt? → { key (Absender), day (Median), late: fast immer erst am Monatsende, from: ab diesem Tag gilt es als Monatsende } | null */
export function payday(txs) {
  // Der Absender mit dem meisten Geld zählt: Ein Minijob in der Monatsmitte ändert nichts am Hauptgehalt
  const main = (list, minMonths) => {
    const by = new Map();
    list.forEach((t) => by.set(merchantKey(t), (by.get(merchantKey(t)) || []).concat(t)));
    return [...by.entries()].filter(([, l]) => new Set(l.map((t) => t.date.slice(0, 7))).size >= minMonths)
      .sort((a, b) => b[1].reduce((s, t) => s + t.amount, 0) - a[1].reduce((s, t) => s + t.amount, 0))[0] || null;
  };
  const top = main(txs.filter((t) => t.amount > 0 && t.category === 'salary'), 1) || main(txs.filter(isRegular), 2);
  if (!top) return null;
  const [key, list] = top;
  const days = list.map((t) => dom(t.date)).sort((a, b) => a - b);
  const late = days.filter((d) => d >= 24);
  return { key, day: days[Math.floor(days.length / 2)], late: late.length >= days.length * 0.6, from: Math.min(25, late[0] || 25) };
}

/** Einstellung „Gehalt am Monatsende zählt für den nächsten Monat“ → { on, day, auto }. Ohne Einstellung entscheidet der übliche Zahltag. */
export function shiftOf(txs, settings = {}) {
  const own = settings.finShift;
  if (own && typeof own === 'object') return { on: Boolean(own.on), day: Number(own.day) || 25, auto: false };
  const p = payday(txs);
  return { on: Boolean(p && p.late), day: p ? p.from : 25, auto: true };
}

/** Buchungen mit dem Tag, an dem sie zählen (m): regelmäßige Einnahmen und Miete vom Monatsende gehören zum nächsten Monat. */
export function accounted(txs, shift, rent = false) {
  const next = (t) => ({ ...t, m: addMonths(startOfMonth(t.date), 1) });
  const out = txs.map((t) => (dom(t.date) >= shift.day && ((shift.on && isRegular(t)) || (t.category === 'rent' && (shift.on || rent))) ? next(t) : t));
  const main = shift.on ? payday(txs) : null;
  if (!main) return out;
  // Dezembergehalt am 23.: Hat der Monat sein Gehalt schon (vom Ende des Vormonats), gehört das zweite zum nächsten
  const paid = new Set(out.filter((t) => t.m && isRegular(t) && merchantKey(t) === main.key).map((t) => t.m.slice(0, 7)));
  return out.map((t) => (!t.m && isRegular(t) && dom(t.date) >= 18 && merchantKey(t) === main.key && paid.has(t.date.slice(0, 7)) ? next(t) : t));
}

/* ---------- WG-Miete ---------- */

/** Betrag, der in den meisten Monaten vorkommt (auf ganze Euro); bei Gleichstand der höhere. */
function typical(list) {
  const by = new Map();
  list.forEach((t) => {
    const k = Math.round(Math.abs(t.amount));
    if (!by.has(k)) by.set(k, { months: new Set(), last: 0 });
    by.get(k).months.add(t.date.slice(0, 7));
    by.get(k).last = Math.abs(t.amount);
  });
  const best = [...by.entries()].sort((a, b) => b[1].months.size - a[1].months.size || b[0] - a[0])[0];
  return best ? r2(best[1].last) : 0;
}

/** Wer könnte zur Miete gehören? Alle, bei denen „Miete“ steht, und wer regelmäßig Geld schickt oder größere Beträge bekommt. → wahrscheinlichste zuerst */
export function rentPeople(txs, nameOf) {
  // Wer am häufigsten aufs Trade-Republic-Konto einzahlt, bin ich selbst
  const pays = new Map();
  txs.forEach((t) => { if (String(t.hash || '').startsWith('tr-') && t.category === 'transfer' && t.amount > 0) pays.set(merchantKey(t), (pays.get(merchantKey(t)) || 0) + 1); });
  const me = [...pays.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k)[0];
  const map = new Map();
  txs.forEach((t) => {
    const key = merchantKey(t);
    if (key === me) return;
    if (!key || t.splitOf || (isTransferCategory(t.category) && !t.catOk) || isInvestCategory(t.category) || t.category === 'salary') return;
    const o = map.get(key) || { key, field: payeeKey(t.payee) ? 'payee' : 'purpose', name: nameOf(t), in: [], out: [], rent: false };
    o[t.amount > 0 ? 'in' : 'out'].push(t);
    if (t.category === 'rent' || /\b(kalt|warm)?miete|mietanteil|\bwg\b/i.test(`${t.payee} ${t.purpose}`)) o.rent = true;
    map.set(key, o);
  });
  const months = (l) => new Set(l.map((t) => t.date.slice(0, 7))).size;
  return [...map.values()]
    .filter((o) => o.rent || (months(o.in) >= 2 && typical(o.in) >= 50)
      || (months(o.out) >= 2 && typical(o.out) >= 100 && o.out.some((t) => !t.category || t.category === 'other' || t.category === 'transfer')))
    .map((o) => ({ key: o.key, field: o.field, name: o.name, rent: o.rent, inN: o.in.length, outN: o.out.length, typIn: typical(o.in), typOut: typical(o.out) }))
    .sort((a, b) => Number(b.rent) - Number(a.rent) || (b.typIn + b.typOut) - (a.typIn + a.typOut));
}

/** Gehört die Buchung zur verrechneten Miete? keys: Personen aus der Einrichtung, null = noch nicht eingerichtet, dann alles unter „Miete“. */
export const isShare = (t, keys) => t.category === 'rent' && (!keys || keys.has(merchantKey(t)));

/** Miete eines Monats: { paid, got, net, rows: [{ key, name, dir:'out'|'in', amount, last }] } */
export function rentMonth(txs, month, nameOf, keys = null) {
  const rows = new Map();
  txs.forEach((t) => {
    if (!isShare(t, keys) || dayOf(t).slice(0, 7) !== month.slice(0, 7)) return;
    const dir = t.amount > 0 ? 'in' : 'out';
    const key = `${dir}|${merchantKey(t)}`;
    const o = rows.get(key) || { key: merchantKey(t), name: nameOf(t), dir, amount: 0, last: '' };
    o.amount = r2(o.amount + Math.abs(t.amount));
    if (t.date > o.last) o.last = t.date;
    rows.set(key, o);
  });
  const list = [...rows.values()];
  const sum = (d) => r2(list.filter((r) => r.dir === d).reduce((s, r) => s + r.amount, 0));
  return { paid: sum('out'), got: sum('in'), net: r2(sum('out') - sum('in')), rows: list };
}

/** Was ist an Mietzahlungen üblich? Kommt in mindestens der Hälfte der vollen Monate vor. → [{ key, name, dir, amount }] */
export function rentUsual(txs, months, nameOf, keys = null) {
  const by = new Map();
  months.forEach((m) => rentMonth(txs, m, nameOf, keys).rows.forEach((r) => {
    const k = `${r.dir}|${r.key}`;
    by.set(k, (by.get(k) || []).concat({ ...r, date: m }));
  }));
  return [...by.values()].filter((l) => l.length >= Math.max(2, months.length / 2)).map((l) => ({ key: l[0].key, name: l[0].name, dir: l[0].dir, amount: typical(l) }))
    .sort((a, b) => (a.dir === b.dir ? b.amount - a.amount : a.dir === 'out' ? -1 : 1));
}

/** Summen eines Zeitraums: Einnahmen, Fixkosten, variable Kosten, investiert, übrig (= Einnahmen − Ausgaben). */
export function sums(txs, isFixed, from, to) {
  const s = { inc: 0, fix: 0, vari: 0, inv: 0, count: 0 };
  txs.forEach((t) => {
    if (dayOf(t) < from || dayOf(t) > to) return;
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

/**
 * Abgeschlossene Monate mit vollständigen Daten, neueste zuerst, höchstens max. An den Rändern dürfen ein paar Tage ohne Buchung fehlen.
 * payday: Zählt das Gehalt vom Monatsende für den nächsten Monat, muss auch der Zahltag davor in den Daten liegen.
 */
export function fullMonths({ start, end }, today, max = 6, payday = 0) {
  if (payday) return fullMonths({ start, end }, today, max).filter((m) => start <= addDays(addMonths(m, -1), Math.min(payday, 28) - 1));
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
    if (dayOf(t) < from || dayOf(t) > to) return;
    const f = flowOf(t);
    if (f && f.exp) byCat.set(t.category || 'other', (byCat.get(t.category || 'other') || 0) + f.exp / n);
  });
  return { inc: r2(s.inc / n), fix: r2(s.fix / n), vari: r2(s.vari / n), inv: r2(s.inv / n), exp: r2(s.exp / n), over: r2(s.over / n), months: n, byCat };
}

/** Alle Zahlungen rund um die Miete unter einem Namen, sobald auch jemand etwas dazugibt. */
export const RENT_KEY = '__rent';
export const sharedRent = (txs, keys = null) => txs.some((t) => t.amount > 0 && isShare(t, keys));

/** Fixkosten nach Händler: [{ key, name, category, monthly, last, count }] im Schnitt pro Monat. */
export function fixedList(txs, isFixed, months, nameOf, keys = null) {
  if (!months.length) return [];
  const from = months[months.length - 1];
  const to = endOfMonth(months[0]);
  const shared = sharedRent(txs, keys);
  const map = new Map();
  txs.forEach((t) => {
    if (dayOf(t) < from || !isFixed(t)) return;
    const key = shared && isShare(t, keys) ? RENT_KEY : merchantKey(t) || '?';
    const o = map.get(key) || { key, name: key === RENT_KEY ? 'Miete (dein Anteil)' : nameOf(t), category: t.category, sum: 0, last: '', amount: 0, count: 0 };
    if (dayOf(t) <= to) { o.sum += flowOf(t).exp; o.count++; }
    if (t.date > o.last) { o.last = t.date; o.amount = -t.amount; o.category = t.category; if (key !== RENT_KEY) o.name = nameOf(t); }
    map.set(key, o);
  });
  return [...map.values()].filter((o) => o.count).map((o) => ({ ...o, monthly: r2(o.sum / months.length) })).filter((o) => o.monthly > 0).sort((a, b) => b.monthly - a.monthly);
}

/** Ausgaben Tag für Tag aufaddiert → [Summe bis Tag 1, bis Tag 2, …]. */
export function cumulative(txs, month, isVar = () => true) {
  const days = Number(endOfMonth(month).slice(8, 10));
  const per = new Array(days).fill(0);
  txs.forEach((t) => {
    if (dayOf(t).slice(0, 7) !== month.slice(0, 7) || !isVar(t)) return;
    const f = flowOf(t);
    if (f) per[Number(dayOf(t).slice(8, 10)) - 1] += f.exp;
  });
  let sum = 0;
  return per.map((v) => { sum += v; return r2(sum); });
}

/** Noch nicht zugeordnet: „Sonstiges“, ohne Regel und nicht bewusst so gelassen. → Gruppen nach Händler, größte zuerst. */
export function openMerchants(txs, rules) {
  const map = new Map();
  txs.forEach((t) => {
    if (t.catOk || t.splitOf || (t.category && t.category !== 'other' && t.category !== 'income-other')) return;
    if (rules.some((r) => ruleMatches(r, t) && (t.amount < 0 || r.net || !isExpenseCategory(r.category)))) return;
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
    if (t.amount > 0 && t.category === 'refund' && cat === 'rent') patch.category = 'rent';   // Mietanteil zählte bis V4.0 als Einnahme
    if (Object.keys(patch).length) out.push({ id: t.id, ...patch });
  });
  return out;
}

/**
 * Geld zwischen eigenen Konten: Zu jeder Umbuchung ohne Gegenbuchung die passende suchen (anderes Konto, gleicher Betrag mit anderem Vorzeichen,
 * höchstens 4 Tage Abstand). Schon gefundene Paare bleiben außen vor, sonst würde bei jedem Lauf eine weitere normale Ausgabe zur Umbuchung.
 * Sicher ist ein Treffer, wenn auf beiden Seiten derselbe Name steht (ich) oder Trade Republic genannt wird. Nur dann wird auch eine von Hand als
 * „Sparen“ zugeordnete Buchung zur Umbuchung: Investiert zählt erst der Kauf. Geld von Freunden an Trade Republic bleibt so außen vor.
 * sure: nur sichere Treffer (beim Öffnen der App); sonst bei anderen Konten auch nicht zugeordnete Buchungen (nach einem Import, mit Rückgängig).
 */
export function transferRepairs(txs, { sure = false } = {}) {
  const fits = (k, t) => t.accountId && t.accountId !== k.accountId && Math.abs(t.amount + k.amount) < 0.005 && Math.abs(daysBetween(t.date, k.date)) <= 4;
  const words = (t) => new Set(normText(t.payee).split(' ').filter((w) => w.length > 1));
  const sameName = (a, b) => {
    const [x, y] = [words(a), words(b)].sort((p, q) => p.size - q.size);
    return x.size >= 2 && [...x].every((w) => y.has(w));
  };
  const broker = (k) => String(k.hash || '').startsWith('tr-');
  const certain = (k, t) => sameName(k, t) || (broker(k) && /trade ?republic/i.test(`${t.payee} ${t.purpose}`));
  const pick = (k, list) => list.sort((a, b) => Number(certain(k, b)) - Number(certain(k, a)) || Math.abs(daysBetween(a.date, k.date)) - Math.abs(daysBetween(b.date, k.date)))[0];
  const known = txs.filter((t) => t.category === 'transfer' && t.accountId);
  const done = new Set();
  known.forEach((k) => {
    if (done.has(k.id)) return;
    const m = pick(k, known.filter((t) => t.id !== k.id && !done.has(t.id) && fits(k, t)));
    if (m) { done.add(k.id); done.add(m.id); }
  });
  const LOOSE = new Set(['', 'other', 'income-other', 'savings']);
  const out = [];
  known.filter((k) => !done.has(k.id)).forEach((k) => {
    const m = pick(k, txs.filter((t) => {
      if (done.has(t.id) || t.noLink || !fits(k, t)) return false;
      if (certain(k, t)) return t.category === 'savings' || (!t.catOk && LOOSE.has(t.category || ''));
      return !sure && !broker(k) && !t.catOk && LOOSE.has(t.category || '');
    }));
    if (!m) return;
    done.add(m.id);
    out.push({ id: m.id, category: 'transfer' });
  });
  return out;
}
