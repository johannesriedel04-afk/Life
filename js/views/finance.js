// Finanzen: Übersicht mit Grafiken (Fixkosten, variabel, übrig), Buchungen, Depot (finance-depot.js), Konten, Import (PDF, CSV, Trade Republic).
// Alles bleibt lokal (store.js); nur Live-Kurse holen Daten aus dem Netz (quotes.js). Route #finance (?tab=overview|transactions|depot|accounts, ?month=YYYY-MM, ?import=1).

import { store } from '../core/store.js';
import { esc, on, openSheet, confirmDialog, actionSheet, formSheet, toast, debounce, haptic } from '../core/ui.js';
import { icon } from '../core/icons.js';
import { line as lineChart, bars as barsChart } from '../core/charts.js';
import { todayISO, addDays, addMonths, startOfMonth, endOfMonth, fmtDate, daysBetween, isValidISO, MONTHS, MONTHS_SHORT, parseISO } from '../core/date.js';
import {
  CATEGORIES, categoryById, categorize, isTransferCategory, isIncomeCategory, isExpenseCategory, isInvestCategory,
  normText, payeeKey, prettyPayee, ruleMatches, parseCsv, detectFormat, toTransactions, extractBalance, readFileText, parseAmount
} from '../services/csvimport.js';
import { extractPdfRows } from '../services/pdftext.js';
import { parseBankPdf } from '../services/bankpdf.js';
import { isTradeRepublic, parseTradeRepublic, portfolio } from '../services/traderepublic.js';
import {
  RENT_KEY, isShare, accounted, dayOf, payday, rentMonth, rentPeople, rentUsual, sharedRent, shiftOf, flowOf, merchantKey, fixedTest, sums, coverage, fullMonths, average, fixedList, cumulative, openMerchants, centRepairs, catRepairs, transferRepairs
} from '../services/finstats.js';
import { mountDepot, rememberDepot } from './finance-depot.js';

/* ------------------------------------------------------------------ */
/* Konstanten                                                          */
/* ------------------------------------------------------------------ */

const ACCOUNT_TYPES = [
  { id: 'giro', label: 'Girokonto', icon: 'landmark' },
  { id: 'savings', label: 'Tagesgeld', icon: 'piggy-bank' },
  { id: 'depot', label: 'Depot', icon: 'trending-up' },
  { id: 'cash', label: 'Bargeld', icon: 'banknote' },
  { id: 'credit', label: 'Kreditkarte', icon: 'credit-card' }
];
const TYPE_MAP = new Map(ACCOUNT_TYPES.map((t) => [t.id, t]));

const ACCOUNT_COLORS = [
  { value: '#0a84ff', label: 'Blau' },
  { value: '#30d158', label: 'Grün' },
  { value: '#ff9f0a', label: 'Orange' },
  { value: '#ff453a', label: 'Rot' },
  { value: '#bf5af2', label: 'Violett' },
  { value: '#ff375f', label: 'Pink' },
  { value: '#64d2ff', label: 'Türkis' },
  { value: '#ffd60a', label: 'Gelb' },
  { value: '#8e8e93', label: 'Grau' }
];

const COLLS = ['transactions', 'finAccounts', 'finRules', 'finSnapshots', 'finBudgets', 'settings'];
const COL = { fix: '#5e9eff', vari: '#ff9f0a', inv: '#66d4cf', over: '#30d158' };
const PAGE = 120;
const NO_RECURRING_CATS = new Set(['groceries', 'restaurant', 'mensa', 'cash', 'transfer', 'shopping', 'clothing', 'alcohol', 'drugstore', 'savings']);
const EUR = new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' });
const EUR0 = new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR', minimumFractionDigits: 0, maximumFractionDigits: 0 });
const PCT = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 1 });

/* ------------------------------------------------------------------ */
/* Kleine Helfer                                                       */
/* ------------------------------------------------------------------ */

const ic = (name, size = 20) => icon(name, { size });

function toAmount(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  const p = parseAmount(v, 'comma');
  return p === null ? 0 : p;
}

/** '1.234,56 €' / '−12,99 €' / '+5,00 €' (sign:true) */
function eur(n, { sign = false, round = false } = {}) {
  const v = Number(n);
  if (!Number.isFinite(v)) return '–';
  const f = (round ? EUR0 : EUR).format(Math.abs(v));
  if (v <= -0.005) return `−${f}`;
  if (sign && v >= 0.005) return `+${f}`;
  return f;
}

function pctText(v) {
  return `${PCT.format(v)}\u00a0%`;
}

function safeColor(c, fallback = '#8e8e93') {
  return typeof c === 'string' && /^#[0-9a-f]{3,8}$/i.test(c.trim()) ? c.trim() : fallback;
}

function monthLabel(iso) {
  const d = parseISO(iso);
  return `${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

function monthShort(iso) {
  return MONTHS_SHORT[parseISO(iso).getMonth()].replace('.', '');
}

function monthName(iso) {
  return MONTHS[parseISO(iso).getMonth()];
}

function dayLabel(iso, today) {
  const rel = fmtDate(iso, 'relative');
  if (rel === 'Heute' || rel === 'Gestern' || rel === 'Morgen') return `${rel} · ${fmtDate(iso, 'medium')}`;
  const sameYear = iso.slice(0, 4) === today.slice(0, 4);
  return sameYear ? fmtDate(iso, 'long') : fmtDate(iso, 'full');
}

function shortDate(iso) {
  const d = parseISO(iso);
  return `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getFullYear()).slice(2)}`;
}

function capitalize(s) {
  return String(s || '').replace(/(^|\s)([a-zäöü])/g, (m, a, c) => a + c.toUpperCase());
}

function plural(n, one, many) {
  return `${n.toLocaleString('de-DE')} ${n === 1 ? one : many}`;
}

function getParam(params, key) {
  try {
    if (params && typeof params.get === 'function') return params.get(key) || '';
    if (params && typeof params === 'object') return params[key] ? String(params[key]) : '';
  } catch (e) { /* ignorieren */ }
  return '';
}

function txTitle(t) {
  return prettyPayee(t.payee) || String(t.purpose || '').slice(0, 48) || 'Buchung';
}

function catIcon(cat, size = 18) {
  return `<span class="li-icon fin-ci" style="--fc:${safeColor(cat.color)}">${ic(cat.icon, size)}</span>`;
}

/* ------------------------------------------------------------------ */
/* Daten & Berechnungen (ohne DOM)                                     */
/* ------------------------------------------------------------------ */

function normalizeTx(t) {
  const date = typeof t.date === 'string' ? t.date.slice(0, 10) : '';
  if (!isValidISO(date)) return null;
  return {
    ...t,
    date,
    amount: toAmount(t.amount),
    payee: t.payee == null ? '' : String(t.payee),
    purpose: t.purpose == null ? '' : String(t.purpose),
    category: t.category == null ? '' : String(t.category),
    accountId: t.accountId == null ? '' : String(t.accountId)
  };
}

function normalizeAccount(a) {
  return {
    ...a,
    name: String(a.name || '').trim() || 'Konto',
    type: TYPE_MAP.has(a.type) ? a.type : 'giro',
    color: safeColor(a.color, '#0a84ff'),
    archived: Boolean(a.archived)
  };
}

function byDateAsc(a, b) {
  return a.date < b.date ? -1 : a.date > b.date ? 1 : (Number(a.createdAt) || 0) - (Number(b.createdAt) || 0);
}

function loadData() {
  const raw = store.all('transactions').map(normalizeTx).filter(Boolean);
  const shift = shiftOf(raw, store.settings());
  const txs = accounted(raw, shift, Boolean(store.settings().finRent));
  txs.sort((a, b) => -byDateAsc(a, b));
  const accounts = store.all('finAccounts').map(normalizeAccount);
  const snaps = store.all('finSnapshots')
    .filter((s) => s && isValidISO(String(s.date || '').slice(0, 10)))
    .map((s) => ({ ...s, date: String(s.date).slice(0, 10), value: toAmount(s.value) }))
    .sort(byDateAsc);
  const budgets = store.all('finBudgets').map((b) => ({ ...b, monthly: toAmount(b.monthly) })).filter((b) => b.category);
  const rules = store.all('finRules');
  const settings = store.settings();
  const accById = new Map(accounts.map((a) => [a.id, a]));
  const txByAcc = new Map();
  for (let i = txs.length - 1; i >= 0; i--) {
    const t = txs[i];
    if (!t.accountId) continue;
    if (!txByAcc.has(t.accountId)) txByAcc.set(t.accountId, []);
    txByAcc.get(t.accountId).push(t); // aufsteigend
  }
  const snapsByAcc = new Map();
  snaps.forEach((s) => {
    const id = String(s.accountId || '');
    if (!snapsByAcc.has(id)) snapsByAcc.set(id, []);
    snapsByAcc.get(id).push(s);
  });
  const trades = new Map();
  store.all('finTrades').forEach((t) => trades.set(t.accountId, (trades.get(t.accountId) || []).concat(t)));
  const today = todayISO();
  const recurring = detectRecurring(txs, today, settings.finRecurringIgnore);
  const isFixed = fixedTest(recurring, settings.finFixed || {});
  const { start, end } = coverage(txs, accounts);
  const pay = payday(txs);
  const months = fullMonths({ start, end }, today, 6, shift.on && pay ? pay.day : settings.finRent ? shift.day : 0);
  const rentKeys = settings.finRent ? new Set(settings.finRent.people.map((p) => p.key)) : null;
  return {
    txs, accounts, accById, snaps, snapsByAcc, txByAcc, budgets, rules, settings, today, trades,
    recurring, isFixed, start, end, months, shift, pay, rentKeys, avg: average(txs, isFixed, months)
  };
}

/** Ausgaben-Kategorie einer Buchung (für Donut/Budgets) – unbekannte IDs bleiben erhalten. */
function spendCat(t) {
  if (t.category && (t.category === 'refund' || !isIncomeCategory(t.category))) return t.category;
  return 'other';
}

/** Summen eines Zeitraums. */
export function periodStats(txs, from, to) {
  let inc = 0;
  let exp = 0;
  let count = 0;
  const byCat = new Map();
  const incByCat = new Map();
  for (const t of txs) {
    if (dayOf(t) < from || dayOf(t) > to) continue;
    count++;
    const f = flowOf(t);
    if (!f) continue;
    inc += f.inc;
    exp += f.exp;
    if (f.exp) {
      const c = spendCat(t);
      byCat.set(c, (byCat.get(c) || 0) + f.exp);
    }
    if (f.inc) {
      const c = t.category || 'income-other';
      incByCat.set(c, (incByCat.get(c) || 0) + f.inc);
    }
  }
  return { inc: round2(inc), exp: round2(exp), net: round2(inc - exp), byCat, incByCat, count };
}

function round2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

/** Kontostand am Ende von iso: nächster Kontostand-Eintrag ± Buchungen dazwischen. null = unbekannt. */
export function balanceAt(acc, iso, data) {
  const snaps = data.snapsByAcc.get(acc.id) || [];
  const txs = data.txByAcc.get(acc.id) || [];
  let base = null;
  for (const s of snaps) {
    if (s.date <= iso) base = s;
    else break;
  }
  if (base) {
    let v = base.value;
    for (const t of txs) if (t.date > base.date && t.date <= iso) v += t.amount;
    return round2(v);
  }
  if (acc.type === 'depot' && data.trades && data.trades.has(acc.id)) {   // vor dem ersten Kursstand zählt der Kaufpreis
    const until = data.trades.get(acc.id).filter((t) => t.date <= iso);
    return until.length ? portfolio(until).invested : null;
  }
  if (snaps.length) {
    if (acc.type === 'depot') return null;
    const first = snaps[0];
    let v = first.value;
    for (const t of txs) if (t.date > iso && t.date <= first.date) v -= t.amount;
    return round2(v);
  }
  if (!txs.length) return null;
  if (txs[0].date > iso) return null;
  let v = 0;
  for (const t of txs) if (t.date <= iso) v += t.amount;
  return round2(v);
}

function netWorthAt(iso, data, { includeArchived = false } = {}) {
  let sum = 0;
  let known = false;
  data.accounts.forEach((a) => {
    if (a.archived && !includeArchived) return;
    const b = balanceAt(a, iso, data);
    if (b !== null) { sum += b; known = true; }
  });
  return known ? round2(sum) : null;
}

const INTERVALS = [
  { id: 'weekly', label: 'wöchentlich', min: 5, max: 9, months: 0, days: 7, perMonth: 52 / 12, minCount: 4 },
  { id: 'monthly', label: 'monatlich', min: 25, max: 36, months: 1, perMonth: 1, minCount: 2 },
  { id: 'quarterly', label: 'vierteljährlich', min: 80, max: 100, months: 3, perMonth: 1 / 3, minCount: 2 },
  { id: 'halfyear', label: 'halbjährlich', min: 170, max: 200, months: 6, perMonth: 1 / 6, minCount: 2 },
  { id: 'yearly', label: 'jährlich', min: 340, max: 395, months: 12, perMonth: 1 / 12, minCount: 2 }
];

function median(arr) {
  if (!arr.length) return 0;
  const s = arr.slice().sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/**
 * Wiederkehrende Zahlungen erkennen: gleicher Empfänger, ähnlicher Betrag (±20 %), regelmäßiger Abstand.
 * → [{ key, name, category, amount, interval:{id,label}, monthly, count, last, next, txIds }] (nur aktive)
 */
export function detectRecurring(txs, today = todayISO(), ignored = []) {
  const ignore = new Set(Array.isArray(ignored) ? ignored : []);
  const groups = new Map();
  for (const t of txs) {
    if (!(t.amount < 0) || NO_RECURRING_CATS.has(t.category) || isTransferCategory(t.category)) continue;
    const k = payeeKey(t.payee) || payeeKey(String(t.purpose || '').slice(0, 40));
    if (!k) continue;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(t);
  }
  const out = [];
  groups.forEach((list, gk) => {
    if (list.length < 2) return;
    // Nach Betrag clustern (mehrere Abos beim selben Empfänger, z. B. Apple)
    const sorted = list.slice().sort((a, b) => Math.abs(a.amount) - Math.abs(b.amount));
    const clusters = [];
    sorted.forEach((t) => {
      const v = Math.abs(t.amount);
      const c = clusters[clusters.length - 1];
      if (c && v <= c.ref * 1.2 + 0.5) c.items.push(t);
      else clusters.push({ ref: v, items: [t] });
    });
    clusters.forEach((c) => {
      if (c.items.length < 2) return;
      const items = c.items.slice().sort(byDateAsc);
      const dates = [...new Set(items.map((t) => t.date))];
      if (dates.length < 2) return;
      const diffs = [];
      for (let i = 1; i < dates.length; i++) diffs.push(daysBetween(dates[i - 1], dates[i]));
      const md = median(diffs);
      const iv = INTERVALS.find((x) => md >= x.min && md <= x.max);
      if (!iv || dates.length < iv.minCount) return;
      const regular = diffs.filter((d) => d >= iv.min * 0.8 && d <= iv.max * 1.15).length;
      if (regular / diffs.length < 0.6) return;
      // höchstens ein Treffer pro Zeitraum (sonst eher Einkäufe als Abo)
      if (items.length > dates.length * 1.3) return;
      const last = dates[dates.length - 1];
      const period = iv.months ? iv.months * 30.4 : iv.days;
      if (daysBetween(last, today) > period * 1.5 + 6) return;
      const key = `${gk}|${iv.id}`;
      if (ignore.has(key)) return;
      const lastTx = items[items.length - 1];
      const amount = round2(median(items.slice(-6).map((t) => Math.abs(t.amount))));
      let next = iv.months ? addMonths(last, iv.months) : addDays(last, iv.days);
      while (next < today) next = iv.months ? addMonths(next, iv.months) : addDays(next, iv.days);
      out.push({
        key,
        name: prettyPayee(lastTx.payee) || gk,
        payee: lastTx.payee,
        category: lastTx.category || 'other',
        amount,
        interval: { id: iv.id, label: iv.label },
        monthly: round2(amount * iv.perMonth),
        count: items.length,
        last,
        next,
        txIds: items.map((t) => t.id)
      });
    });
  });
  return out.sort((a, b) => b.monthly - a.monthly);
}

function topMerchants(txs, from, to, limit = 5, keys = null) {
  const shared = sharedRent(txs, keys);
  const map = new Map();
  for (const t of txs) {
    if (dayOf(t) < from || dayOf(t) > to) continue;
    const f = flowOf(t);
    const rent = shared && isShare(t, keys);   // Miete netto: der eigene Anteil
    if (!f || (f.exp <= 0 && !rent)) continue;
    const k = rent ? RENT_KEY : payeeKey(t.payee) || normText(t.purpose).split(' ').slice(0, 2).join(' ') || '?';
    if (!map.has(k)) map.set(k, { key: k, sum: 0, count: 0, names: new Map(), cat: spendCat(t) });
    const m = map.get(k);
    m.sum += f.exp;
    m.count++;
    const nm = rent ? 'Miete (dein Anteil)' : txTitle(t);
    m.names.set(nm, (m.names.get(nm) || 0) + 1);
  }
  return [...map.values()]
    .map((m) => ({ ...m, sum: round2(m.sum), name: [...m.names.entries()].sort((a, b) => b[1] - a[1])[0][0] }))
    .filter((m) => m.sum > 0)
    .sort((a, b) => b.sum - a.sum)
    .slice(0, limit);
}

function depotStats(acc, data) {
  const snaps = data.snapsByAcc.get(acc.id) || [];
  const txs = data.txByAcc.get(acc.id) || [];
  const last = snaps[snaps.length - 1] || null;
  const value = balanceAt(acc, data.today, data);
  let invested = null;
  for (let i = snaps.length - 1; i >= 0; i--) {
    const v = snaps[i].invested;
    if (v !== undefined && v !== null && v !== '' && Number.isFinite(Number(v))) {
      invested = Number(v);
      const since = txs.filter((t) => t.date > snaps[i].date).reduce((a, t) => a + t.amount, 0);
      invested = round2(invested + since);
      break;
    }
  }
  if (invested === null && txs.length) invested = round2(txs.reduce((a, t) => a + t.amount, 0));
  const gain = value !== null && invested !== null && invested > 0 ? round2(value - invested) : null;
  const gainPct = gain !== null ? (gain / invested) * 100 : null;
  return { value, invested, gain, gainPct, last };
}

/* ------------------------------------------------------------------ */
/* Grafiken (SVG/HTML-Strings)                                         */
/* ------------------------------------------------------------------ */

function donutHtml(items, total, centerValue, centerLabel) {
  const size = 188;
  const sw = 24;
  const c = size / 2;
  const r = (size - sw) / 2;
  const circ = 2 * Math.PI * r;
  const visible = items.filter((d) => d.value > 0);
  const gap = visible.length > 1 ? 2.2 : 0;
  let off = 0;
  const segs = total > 0 ? visible.map((d) => {
    const len = (d.value / total) * circ;
    const dash = Math.max(0.6, len - gap);
    const act = d.id ? ` data-act="open-cat" data-cat="${esc(d.id)}"` : '';
    const s = `<circle class="fin-seg"${act} cx="${c}" cy="${c}" r="${r.toFixed(2)}" fill="none" stroke-width="${sw}" ` +
      `stroke-dasharray="${dash.toFixed(2)} ${(circ + 2).toFixed(2)}" stroke-dashoffset="${(-off).toFixed(2)}" ` +
      `transform="rotate(-90 ${c} ${c})" style="stroke:${safeColor(d.color)}"><title>${esc(d.label)}: ${esc(eur(d.value))}</title></circle>`;
    off += len;
    return s;
  }).join('') : '';
  const aria = visible.map((d) => `${d.label} ${eur(d.value)}`).join(', ') || 'Keine Ausgaben';
  return `
    <div class="fin-donut">
      <svg viewBox="0 0 ${size} ${size}" role="img" aria-label="${esc(aria)}">
        <circle cx="${c}" cy="${c}" r="${r.toFixed(2)}" fill="none" stroke-width="${sw}" style="stroke:var(--track)"/>
        ${segs}
      </svg>
      <div class="fin-donut-center" aria-hidden="true">
        <div class="fin-donut-value num">${esc(centerValue)}</div>
        <div class="fin-donut-label">${esc(centerLabel)}</div>
      </div>
    </div>`;
}

function flowBarsHtml(months, selected) {
  const max = Math.max(1, ...months.map((m) => Math.max(m.inc, m.exp)));
  const pct = (v) => (v > 0 ? Math.max(1.5, Math.round((v / max) * 1000) / 10) : 0);
  const cols = months.map((m) => `
    <button type="button" class="fin-bcol${m.start === selected ? ' active' : ''}" data-act="pick-month" data-month="${m.start}"
      aria-label="${esc(`${monthLabel(m.start)}: Einnahmen ${eur(m.inc)}, Fixkosten ${eur(m.fix)}, variabel ${eur(m.vari)}`)}">
      <span class="fin-bpair">
        <span class="fin-b in" style="height:${pct(m.inc)}%"></span>
        <span class="fin-bstack" style="height:${pct(m.exp)}%">
          <span style="flex:${Math.max(0, m.vari)};background:${COL.vari}"></span>
          <span style="flex:${Math.max(0, m.fix)};background:${COL.fix}"></span>
        </span>
      </span>
      <span class="fin-blabel">${esc(monthShort(m.start))}</span>
    </button>`).join('');
  return `<div class="fin-bars" style="--cols:${months.length}">${cols}</div>`;
}

/** Zwei Linien über die Tage eines Monats: dieser Monat (bis heute) und der Vergleich (gestrichelt). */
function racePathHtml(cur, base, days) {
  const w = 320;
  const h = 132;
  const max = Math.max(1, ...cur, ...base) * 1.05;
  const path = (list) => list.map((v, i) => `${i ? 'L' : 'M'}${((i / Math.max(1, days - 1)) * w).toFixed(1)} ${(h - (v / max) * h).toFixed(1)}`).join('');
  const lastX = ((cur.length - 1) / Math.max(1, days - 1)) * w;
  const lastY = h - ((cur[cur.length - 1] || 0) / max) * h;
  return `
    <div class="fin-race">
      <svg viewBox="0 -6 ${w} ${h + 12}" role="img" aria-label="Ausgaben im Monatsverlauf">
        ${[0.25, 0.5, 0.75, 1].map((p) => `<line x1="0" x2="${w}" y1="${(h * p).toFixed(1)}" y2="${(h * p).toFixed(1)}" class="fin-race-grid"/>`).join('')}
        ${base.length ? `<path d="${path(base)}" class="fin-race-base"/>` : ''}
        <path d="${path(cur)}L${lastX.toFixed(1)} ${h}L0 ${h}Z" class="fin-race-fill"/>
        <path d="${path(cur)}" class="fin-race-cur"/>
        <circle cx="${lastX.toFixed(1)}" cy="${lastY.toFixed(1)}" r="4" class="fin-race-dot"/>
      </svg>
      <div class="fin-race-x num"><span>1.</span><span>${Math.round(days / 2)}.</span><span>${days}.</span></div>
    </div>`;
}

/** Anteile als eine Leiste: [{ label, value, color }] */
function splitBarHtml(parts) {
  const total = parts.reduce((s, p) => s + Math.max(0, p.value), 0);
  if (!(total > 0)) return '';
  return `<div class="fin-split" role="img" aria-label="${esc(parts.map((p) => `${p.label} ${eur(p.value, { round: true })}`).join(', '))}">${parts.filter((p) => p.value > 0)
    .map((p) => `<span style="flex:${p.value};background:${p.color}"></span>`).join('')}</div>`;
}

/* ------------------------------------------------------------------ */
/* Category-Picker                                                     */
/* ------------------------------------------------------------------ */

function pickCategory(current, type = 'out') {
  return new Promise((resolve) => {
    let result = null;
    const group = (kind) => CATEGORIES.filter((c) => c.kind === kind).map((c) => `
      <button type="button" class="fin-catopt${c.id === current ? ' active' : ''}" data-cat="${c.id}">
        <span class="fin-catopt-ic" style="--fc:${c.color}">${ic(c.icon, 20)}</span>
        <span class="fin-catopt-label">${esc(c.label)}</span>
      </button>`).join('');
    const exp = `<div class="fin-catgroup"><div class="fin-catgroup-title">Ausgaben</div><div class="fin-catgrid">${group('expense')}</div></div>`;
    const inc = `<div class="fin-catgroup"><div class="fin-catgroup-title">Einnahmen</div><div class="fin-catgrid">${group('income')}</div></div>`;
    const tr = `<div class="fin-catgroup"><div class="fin-catgroup-title">Neutral</div><div class="fin-catgrid">${group('transfer')}</div>
      <p class="fin-note">Umbuchungen zwischen deinen eigenen Konten zählen weder als Einnahme noch als Ausgabe.</p></div>`;
    const sheet = openSheet({
      title: 'Kategorie wählen',
      body: type === 'in' ? inc + exp + tr : exp + inc + tr,
      className: 'v-finance fin-sheet',
      onClose: () => resolve(result)
    });
    sheet.body.addEventListener('click', (e) => {
      const b = e.target instanceof Element ? e.target.closest('[data-cat]') : null;
      if (!b) return;
      haptic();
      result = b.dataset.cat;
      sheet.close();
    });
  });
}

/* ------------------------------------------------------------------ */
/* Regeln: „Für alle Buchungen von … merken?“                          */
/* ------------------------------------------------------------------ */

function sameMerchant(t, key) {
  return payeeKey(t.payee) === key || ruleMatches({ match: key, field: 'payee', category: '_' }, t);
}

/** Regel „Händler → Kategorie“ anlegen oder ändern → undo(). Je Händler höchstens eine für Einnahmen, Ausgaben und Umbuchungen. */
function saveRule(key, category, { field = 'payee', sign = '', net = false } = {}) {
  const kind = (c, n) => (n ? 'net' : isIncomeCategory(c) ? 'in' : isTransferCategory(c) ? 'transfer' : 'out');
  const existing = store.all('finRules').find((r) => normText(r.match) === key && (r.field || 'payee') === field && kind(r.category, r.net) === kind(category, net) && (r.sign || '') === sign);
  if (existing) {
    store.update('finRules', existing.id, { category });
    return () => store.restore('finRules', existing);
  }
  const r = store.add('finRules', { match: key, field, category, ...(sign ? { sign } : {}), ...(net ? { net } : {}) });
  return () => store.remove('finRules', r.id);
}

async function askRule(tx, newCat) {
  const key = payeeKey(tx.payee);
  if (!key) return;
  const name = prettyPayee(tx.payee) || key;
  const label = categoryById(newCat).label;
  const wg = store.where('finRules', (r) => r.wg);
  if (wg.some((r) => ruleMatches(r, tx))) {
    toast(`Gilt nur für diese Buchung. ${name} gehört zu deiner WG-Miete, ändern kannst du das unter „Konten“.`);
    return;
  }
  const affected = store.where('transactions', (t) => t.id !== tx.id && String(t.category || '') !== newCat && sameMerchant(t, key)
    && !t.splitOf && !t.catOk && !wg.some((r) => ruleMatches(r, t)) && (isTransferCategory(newCat) || (t.amount > 0) === (tx.amount > 0)));   // bewusst Zugeordnetes und Aufgeteiltes bleibt
  const ok = await confirmDialog({
    title: `Für alle Buchungen von ${name} merken?`,
    message: affected.length
      ? `${plural(affected.length, 'weitere Buchung wird', 'weitere Buchungen werden')} auf „${label}“ gesetzt. Neue Importe landen automatisch dort.`
      : `Neue Buchungen von ${name} landen dann automatisch in „${label}“.`,
    confirmText: 'Merken',
    cancelText: 'Nur diese'
  });
  if (!ok) return;
  const offset = tx.amount > 0 && isExpenseCategory(newCat);   // Geld zurück: senkt die Ausgaben dieser Kategorie
  const undoRule = saveRule(key, newCat, offset ? { sign: 'in', net: true } : {});
  const prevCats = affected.map((t) => ({ id: t.id, category: t.category == null ? '' : t.category }));
  if (affected.length) store.updateMany('transactions', affected.map((t) => ({ id: t.id, category: newCat })));
  toast(affected.length ? `Gemerkt – ${plural(affected.length, 'Buchung', 'Buchungen')} angepasst` : `Gemerkt für ${name}`, {
    actionText: 'Rückgängig',
    onAction: () => {
      undoRule();
      if (prevCats.length) store.updateMany('transactions', prevCats);
    }
  });
}

/* ------------------------------------------------------------------ */
/* Buchung hinzufügen / bearbeiten                                     */
/* ------------------------------------------------------------------ */

function accountOptions(accounts, selected, { allowNone = true } = {}) {
  const list = accounts.filter((a) => !a.archived || a.id === selected);
  return `${allowNone ? `<option value=""${!selected ? ' selected' : ''}>Ohne Konto</option>` : ''}` +
    list.map((a) => `<option value="${esc(a.id)}"${a.id === selected ? ' selected' : ''}>${esc(a.name)}</option>`).join('');
}

function openTxSheet(existing = null, preset = {}) {
  const data = loadData();
  const orig = existing ? normalizeTx(existing) : null;
  let type = orig ? (orig.amount >= 0 ? 'in' : 'out') : (preset.type === 'in' ? 'in' : 'out');
  const firstAcc = data.accounts.find((a) => !a.archived && a.type === 'giro') || data.accounts.find((a) => !a.archived);
  const accountId = orig ? orig.accountId : (preset.accountId !== undefined ? preset.accountId : (firstAcc ? firstAcc.id : ''));
  let cat = orig && orig.category ? orig.category : (type === 'in' ? 'income-other' : 'other');
  let catTouched = Boolean(orig && orig.category);
  const amountStr = orig ? String(Math.abs(orig.amount).toFixed(2)).replace('.', ',') : '';

  const body = `
    <form class="fin-form" autocomplete="off" novalidate>
      <div class="segmented fin-type" role="tablist">
        <button type="button" data-type="out" class="${type === 'out' ? 'active' : ''}">Ausgabe</button>
        <button type="button" data-type="in" class="${type === 'in' ? 'active' : ''}">Einnahme</button>
      </div>
      <div class="field">
        <label for="fin-amt">Betrag</label>
        <div class="fin-amount-input"><input id="fin-amt" class="input num" name="amount" type="text" inputmode="decimal" enterkeyhint="done" placeholder="0,00" value="${esc(amountStr)}"><span aria-hidden="true">€</span></div>
      </div>
      <div class="field">
        <label for="fin-payee">${type === 'in' ? 'Von' : 'Empfänger'}</label>
        <input id="fin-payee" class="input" name="payee" type="text" maxlength="120" enterkeyhint="next" placeholder="z. B. REWE" value="${esc(orig ? orig.payee : '')}">
      </div>
      <div class="field">
        <label>Kategorie</label>
        <button type="button" class="fin-catbtn" data-pick-cat></button>
      </div>
      <div class="grid-2">
        <div class="field"><label for="fin-date">Datum</label><input id="fin-date" class="input" name="date" type="date" value="${esc(orig ? orig.date : (preset.date || data.today))}"></div>
        <div class="field"><label for="fin-acc">Konto</label><select id="fin-acc" class="select" name="accountId">${accountOptions(data.accounts, accountId)}</select></div>
      </div>
      <div class="field">
        <label for="fin-purpose">Verwendungszweck</label>
        <textarea id="fin-purpose" class="textarea fin-purpose" name="purpose" rows="2" maxlength="300" placeholder="optional">${esc(orig ? orig.purpose : '')}</textarea>
      </div>
      ${orig && orig.amount < 0 ? `
        <div class="fin-opt">
          <span class="fin-opt-main"><b>Fixkosten</b><span>Gilt für alle Zahlungen an diesen Händler.</span></span>
          <button type="button" class="switch" role="switch" aria-checked="${data.isFixed(orig)}" data-fixed aria-label="Fixkosten"></button>
        </div>
        ${orig.splitOf ? '<p class="fin-note">Teil einer aufgeteilten Buchung. Löschst du ihn, geht der Betrag zurück an die ursprüngliche.</p>' : `<button type="button" class="btn block" data-split>${ic('sliders', 18)} Betrag aufteilen</button>
        <p class="fin-note">Zum Beispiel ein Einkauf, bei dem ein Teil Alkohol war.</p>`}` : ''}
      <div class="field-error" data-err hidden></div>
    </form>`;
  const footer = `${orig ? '<button type="button" class="btn danger" data-act="delete">Löschen</button>' : ''}
    <button type="button" class="btn primary" data-act="save">${orig ? 'Speichern' : 'Hinzufügen'}</button>`;
  const sheet = openSheet({ title: orig ? 'Buchung bearbeiten' : 'Neue Buchung', body, footer, className: 'v-finance fin-sheet' });
  const form = sheet.body.querySelector('form');
  const catBtn = form.querySelector('[data-pick-cat]');
  const err = form.querySelector('[data-err]');

  const drawCat = () => {
    const c = categoryById(cat);
    catBtn.innerHTML = `${catIcon(c)}<span class="fin-catbtn-label">${esc(c.label)}</span>${ic('chevron-right', 18)}`;
  };
  const autoCat = () => {
    if (catTouched) return;
    const size = Math.abs(parseAmount(form.amount.value, 'comma') || 0) || 1;
    const probe = { payee: form.payee.value, purpose: form.purpose.value, amount: type === 'in' ? size : -size };
    cat = form.payee.value.trim() || form.purpose.value.trim() ? categorize(probe, data.rules) : (type === 'in' ? 'income-other' : 'other');
    drawCat();
  };
  drawCat();

  form.addEventListener('submit', (e) => e.preventDefault());
  form.addEventListener('click', async (e) => {
    const t = e.target instanceof Element ? e.target : null;
    if (!t) return;
    const seg = t.closest('[data-type]');
    if (seg) {
      type = seg.dataset.type;
      form.querySelectorAll('[data-type]').forEach((b) => b.classList.toggle('active', b === seg));
      form.querySelector('label[for="fin-payee"]').textContent = type === 'in' ? 'Von' : 'Empfänger';
      const c = categoryById(cat);
      if (!catTouched || (type === 'in' && c.kind === 'expense') || (type === 'out' && c.kind === 'income')) {
        catTouched = false;
        autoCat();
      }
      haptic();
      return;
    }
    const fix = t.closest('[data-fixed]');
    if (fix) {
      const on_ = fix.getAttribute('aria-checked') !== 'true';
      fix.setAttribute('aria-checked', String(on_));
      setFixed(merchantKey(orig), on_);
      haptic();
      return;
    }
    if (t.closest('[data-split]')) {
      sheet.close();
      openSplitSheet(orig);
      return;
    }
    if (t.closest('[data-pick-cat]')) {
      const picked = await pickCategory(cat, type);
      if (picked) {
        cat = picked;
        catTouched = true;
        drawCat();
      }
    }
  });
  form.addEventListener('change', (e) => {
    if (e.target && ['payee', 'purpose', 'amount'].includes(e.target.name)) autoCat();
  });
  form.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target instanceof HTMLInputElement) {
      e.preventDefault();
      e.target.blur();
    }
  });

  const fail = (msg) => {
    err.textContent = msg;
    err.hidden = false;
    haptic(30);
  };

  sheet.footer.addEventListener('click', async (e) => {
    const b = e.target instanceof Element ? e.target.closest('[data-act]') : null;
    if (!b) return;
    if (b.dataset.act === 'delete' && orig) {
      sheet.close();
      const parent = orig.splitOf ? store.get('transactions', orig.splitOf) : null;
      const parts = store.where('transactions', (t) => t.splitOf === orig.id);
      if (parent) {   // Teil gelöscht: Der Betrag geht zurück an die ursprüngliche Buchung
        const more = store.where('transactions', (t) => t.splitOf === parent.id && t.id !== orig.id).length;
        store.update('transactions', parent.id, { amount: round2(toAmount(parent.amount) + orig.amount), ...(more ? {} : { origAmount: null }) });
      }
      const removed = store.removeMany('transactions', [orig.id, ...parts.map((t) => t.id)]);
      if (removed.length) {
        toast(parent ? 'Aufteilung aufgehoben' : parts.length ? 'Buchung mit ihren Teilen gelöscht' : 'Buchung gelöscht', {
          actionText: 'Rückgängig',
          onAction: () => { store.restoreMany('transactions', removed); if (parent) store.restore('transactions', parent); }
        });
      }
      return;
    }
    if (b.dataset.act !== 'save') return;
    const raw = parseAmount(form.amount.value, 'comma');
    if (raw === null || Math.abs(raw) < 0.005) { fail('Bitte gib einen Betrag ein.'); return; }
    const date = form.date.value;
    if (!isValidISO(date)) { fail('Bitte wähle ein gültiges Datum.'); return; }
    const amount = round2(type === 'out' ? -Math.abs(raw) : Math.abs(raw));
    const values = {
      date,
      amount,
      payee: form.payee.value.trim().slice(0, 120),
      purpose: form.purpose.value.trim().slice(0, 300),
      category: cat,
      accountId: form.accountId.value || ''
    };
    haptic();
    if (orig) {
      store.update('transactions', orig.id, {
        ...values,
        ...(orig.category !== cat ? { catOk: true } : {}),
        ...(orig.category === 'transfer' && cat !== 'transfer' ? { noLink: true } : {}),   // bewusst keine Umbuchung
        // Betrag der Bank merken, damit ein erneuter Import die Buchung wiedererkennt
        ...(orig.hash && amount !== orig.amount && (orig.origAmount === undefined || orig.origAmount === null) ? { origAmount: orig.amount } : {})
      });
      const whole = orig.splitOf && amount !== orig.amount ? store.get('transactions', orig.splitOf) : null;
      if (whole) store.update('transactions', whole.id, { amount: round2(toAmount(whole.amount) + orig.amount - amount) });   // Summe bleibt gleich
      const kids = store.where('transactions', (t) => t.splitOf === orig.id);
      if (kids.length) store.updateMany('transactions', kids.map((t) => ({ id: t.id, date: values.date, accountId: values.accountId })));
      sheet.close();
      if (orig.category !== cat && values.payee) {
        await askRule({ ...orig, ...values }, cat);
      } else {
        toast('Gespeichert');
      }
    } else {
      const added = store.add('transactions', { ...values, hash: '' });
      sheet.close();
      toast('Buchung hinzugefügt', { actionText: 'Rückgängig', onAction: () => store.remove('transactions', added.id) });
    }
  });
}

/** Händler von Hand als Fixkosten oder variabel festlegen (Vorrang vor der Automatik). */
function setFixed(key, value) {
  if (key) store.setSetting('finFixed', { ...(store.settings().finFixed || {}), [key]: value });
}

/** Einen Teil einer Ausgabe in eine andere Kategorie legen. Die Summe bleibt gleich. */
async function openSplitSheet(tx) {
  const whole = Math.abs(tx.amount);
  const v = await formSheet({
    title: 'Betrag aufteilen',
    fields: [
      { name: 'part', label: `Wie viel von ${eur(whole)}?`, type: 'number', required: true, placeholder: '0,00' },
      { name: 'category', label: 'Kategorie für diesen Teil', type: 'select', value: 'alcohol', options: CATEGORIES.filter((c) => c.kind === 'expense').map((c) => ({ value: c.id, label: c.label })) }
    ],
    submitText: 'Aufteilen'
  });
  if (!v || v.__delete) return;
  const part = round2(v.part);
  if (!(part > 0) || part >= whole) { toast(`Gib einen Betrag zwischen 0 und ${eur(whole)} ein.`, { type: 'error' }); return; }
  const cur = store.get('transactions', tx.id);
  if (!cur) return;
  store.update('transactions', tx.id, { amount: round2(tx.amount + part), origAmount: cur.origAmount ?? tx.amount });
  const child = store.add('transactions', { date: tx.date, amount: -part, payee: tx.payee, purpose: tx.purpose, category: v.category, accountId: tx.accountId, hash: '', splitOf: tx.id, catOk: true });
  toast(`${eur(part)} zu „${categoryById(v.category).label}“ verschoben`, {
    actionText: 'Rückgängig',
    onAction: () => { store.remove('transactions', child.id); store.restore('transactions', cur); }
  });
}

/* ------------------------------------------------------------------ */
/* Einstellungen: Gehalt am Monatsende, WG-Miete                       */
/* ------------------------------------------------------------------ */

async function openShiftSheet(data) {
  const v = await formSheet({
    title: 'Gehalt am Monatsende',
    fields: [
      { name: 'on', label: 'Geld, das am Monatsende kommt, zählt …', type: 'chips', value: data.shift.on ? 'next' : 'same', options: [{ value: 'next', label: 'für den nächsten Monat' }, { value: 'same', label: 'für denselben Monat' }], hint: 'Beim nächsten Monat lebst du im Dezember vom Gehalt, das am 30. November kam. Dann bist du nicht den ganzen Monat im Minus.' },
      { name: 'day', label: 'Ab welchem Tag?', type: 'number', value: data.shift.day, min: 15, max: 31, required: true, hint: `${data.pay ? `Dein Gehalt kommt meist am ${data.pay.day}. ` : ''}Gilt für Gehalt, Eltern, BAföG und Stipendium, nicht für kleine Beträge von Freunden. Die Miete vom Monatsende zählt dann auch für den nächsten Monat.` }
    ],
    submitText: 'Speichern'
  });
  if (!v || v.__delete) return;
  const prev = store.settings().finShift ?? null;
  store.setSetting('finShift', { on: v.on === 'next', day: Math.min(31, Math.max(15, Math.round(v.day))) });
  toast('Gespeichert', { actionText: 'Rückgängig', onAction: () => store.setSetting('finShift', prev) });
}

/** Wer gehört zur Miete? Alles mit diesen Personen wird verrechnet; übrig bleibt der eigene Anteil. */
function openRentSheet(data) {
  const cfg = store.settings().finRent || null;
  const people = rentPeople(data.txs, txTitle);
  const known = new Map((cfg ? cfg.people : []).map((p) => [p.key, p]));
  (cfg ? cfg.people : []).forEach((p) => { if (!people.some((x) => x.key === p.key)) people.push({ ...p, rent: true, inN: 0, outN: 0, typIn: 0, typOut: 0 }); });
  if (!people.length) {
    toast('Dafür braucht es erst Buchungen mit Mietzahlungen.');
    return;
  }
  const on_ = new Set(people.filter((p) => (cfg ? known.has(p.key) : p.rent)).map((p) => p.key));
  const amounts = people.flatMap((p) => [p.typIn, p.typOut]).filter((x) => x >= 50);
  const minStart = cfg && Number.isFinite(Number(cfg.min)) ? Number(cfg.min) : Math.max(0, Math.floor(Math.min(...amounts, 400) / 20) * 10);
  const show = (n_) => (n_ ? String(n_).replace('.', ',') : '');
  const sheet = openSheet({
    title: 'WG-Miete',
    full: true,
    className: 'v-finance fin-sheet',
    body: `
      <p class="fin-imp-text">Wer gehört zu deiner Miete? Was du an diese Personen überweist und von ihnen bekommst, wird verrechnet. Übrig bleibt dein Anteil.</p>
      <div class="list mt-3">${people.map((p, i) => `
        <div class="list-item">
          <span class="li-main"><span class="li-title">${esc(p.name)}</span><span class="li-sub">${esc([p.inN ? `du bekommst meist ${eur(p.typIn, { round: true })}` : '', p.outN ? `du zahlst meist ${eur(p.typOut, { round: true })}` : ''].filter(Boolean).join(', ') || 'zurzeit keine Buchungen')}</span></span>
          <button type="button" class="switch" role="switch" aria-checked="${on_.has(p.key)}" data-person="${i}" aria-label="${esc(p.name)} gehört zur Miete"></button>
        </div>`).join('')}</div>
      <div class="field mt-3"><label for="fin-rent-min">Nur Überweisungen ab (€)</label><input id="fin-rent-min" class="input" type="text" inputmode="decimal" autocomplete="off" value="${esc(show(minStart))}" placeholder="0"><div class="hint">Damit zählt ein geteilter Einkauf mit denselben Leuten nicht als Miete.</div></div>
      <div class="field"><label for="fin-rent-share">Dein Anteil pro Monat (optional)</label><input id="fin-rent-share" class="input" type="text" inputmode="decimal" autocomplete="off" value="${esc(show(cfg && cfg.share))}" placeholder="z. B. 410"><div class="hint">Dann prüft die App jeden Monat, ob es aufgeht.</div></div>`,
    footer: `${cfg ? '<button type="button" class="btn danger" data-rent="off">Ausschalten</button>' : ''}<button type="button" class="btn primary" data-rent="save">Speichern</button>`
  });
  sheet.body.addEventListener('click', (e) => {
    const b = e.target instanceof Element ? e.target.closest('[data-person]') : null;
    if (!b) return;
    const key = people[Number(b.dataset.person)].key;
    if (on_.has(key)) on_.delete(key); else on_.add(key);
    b.setAttribute('aria-checked', String(on_.has(key)));
    haptic();
  });
  sheet.footer.addEventListener('click', (e) => {
    const b = e.target instanceof Element ? e.target.closest('[data-rent]') : null;
    if (!b) return;
    const read = (id) => { const s = sheet.body.querySelector(id).value.trim(); return s ? parseAmount(s, 'comma') : 0; };
    const min = read('#fin-rent-min');
    const share = read('#fin-rent-share');
    if (min === null || min < 0 || share === null || share < 0) { haptic(30); toast('Bitte gib Beträge als Zahl ein, zum Beispiel 410.', { type: 'error' }); return; }
    const chosen = b.dataset.rent === 'off' ? [] : people.filter((p) => on_.has(p.key));
    if (b.dataset.rent === 'save' && !chosen.length) { toast('Wähl mindestens eine Person aus.', { type: 'error' }); return; }
    haptic();
    sheet.close();
    applyRent(chosen.length ? { min, share: share || null, people: chosen.map(({ key, field, name }) => ({ key, field: field || 'payee', name })) } : null);
  });
}

/** WG-Miete speichern: Regeln für die Personen anlegen und vorhandene Buchungen neu zuordnen. */
function applyRent(cfg) {
  const before = { cfg: store.settings().finRent || null, rules: store.where('finRules', (r) => r.wg) };
  store.removeMany('finRules', before.rules.map((r) => r.id));
  const now = cfg ? store.addMany('finRules', cfg.people.map((p) => ({ match: p.key, field: p.field, category: 'rent', net: true, wg: true, ...(cfg.min ? { min: cfg.min } : {}) }))) : [];
  const rules = store.all('finRules');
  const keys = new Set([...(cfg ? cfg.people : []), ...(before.cfg ? before.cfg.people : [])].map((p) => p.key));
  const patches = [];
  const KEEP = new Set(['salary', 'interest', 'bafoeg', 'scholarship', 'savings']);
  /** Darf das zur Miete werden? Bewusst anders Zugeordnetes (z. B. „Reisen“) bleibt. Rückzahlungen, die bisher als Einnahme oder Umbuchung liefen, schon. */
  const may = (t) => {
    if (!t.catOk) return !isTransferCategory(t.category) && !KEEP.has(t.category);
    return t.amount > 0 ? (isIncomeCategory(t.category) && !KEEP.has(t.category)) || isTransferCategory(t.category) : ['', 'other', 'transfer'].includes(t.category || '');
  };
  loadTxs().forEach((t) => {
    if (t.splitOf || !keys.has(merchantKey(t))) return;
    if (now.some((r) => ruleMatches(r, t))) {
      if (t.category !== 'rent' && may(t)) patches.push({ id: t.id, category: 'rent', preRent: t.category || 'other' });
      return;
    }
    if (t.category !== 'rent') return;   // zählt nicht (mehr) zur WG: frühere Kategorie zurück, sonst neu einordnen
    const category = t.preRent || (t.catOk ? 'rent' : categorize(t, rules));
    if (category !== 'rent' || t.preRent) patches.push({ id: t.id, category, preRent: '' });
  });
  const undo = patchTxs(patches, ['category', 'preRent']);
  store.setSetting('finRent', cfg);
  toast(cfg ? 'WG-Miete wird jetzt verrechnet' : 'WG-Miete ausgeschaltet', {
    actionText: 'Rückgängig',
    onAction: () => {
      undo();
      store.removeMany('finRules', now.map((r) => r.id));
      if (before.rules.length) store.restoreMany('finRules', before.rules);
      store.setSetting('finRent', before.cfg);
    }
  });
}

/* ------------------------------------------------------------------ */
/* Offene Zahlungen der Reihe nach zuordnen                            */
/* ------------------------------------------------------------------ */

function openAskSheet() {
  const groups = openMerchants(store.all('transactions').map(normalizeTx).filter(Boolean), store.all('finRules'))
    .sort((a, b) => Number(a.match.startsWith('kartenzahlung')) - Number(b.match.startsWith('kartenzahlung')) || b.sum - a.sum);   // ohne Namen zuletzt
  if (!groups.length) return;
  let i = 0;
  const undos = [];
  const sheet = openSheet({
    title: 'Wohin gehört das?',
    onClose: () => linkTransfers(true),
    body: '<div class="fin-ask"></div>',
    footer: '<button type="button" class="btn" data-ask="back" disabled>Zurück</button><button type="button" class="btn" data-ask="skip">Überspringen</button>',
    full: true,
    className: 'v-finance fin-sheet'
  });
  const box = sheet.body.querySelector('.fin-ask');
  const draw = () => {
    if (i >= groups.length) {
      sheet.close();
      toast(undos.filter(Boolean).length ? 'Fertig. Neue Importe landen gleich richtig.' : 'Du kannst das später nachholen.');
      return;
    }
    const g = groups[i];
    const t = g.items[0];
    const nameless = g.match.startsWith('kartenzahlung');
    const opts = (kind, skip = '') => CATEGORIES.filter((c) => c.kind === kind && c.id !== skip).map((c) => `
      <button type="button" class="fin-catopt" data-cat="${c.id}"><span class="fin-catopt-ic" style="--fc:${c.color}">${ic(c.icon, 20)}</span><span class="fin-catopt-label">${esc(c.label)}</span></button>`).join('');
    box.innerHTML = `
      <div class="fin-ask-bar"><span style="width:${((i / groups.length) * 100).toFixed(1)}%"></span></div>
      <div class="fin-ask-count">${i + 1} von ${groups.length}</div>
      <div class="fin-ask-name">${esc(nameless ? 'Kartenzahlung ohne Namen' : txTitle(t))}</div>
      <div class="fin-ask-sum">${plural(g.items.length, g.type === 'in' ? 'Eingang' : 'Zahlung', g.type === 'in' ? 'Eingänge' : 'Zahlungen')} · ${g.items.length > 1 ? 'zusammen ' : ''}${esc(eur(g.sum))}</div>
      <div class="fin-ask-items">${g.items.slice(0, 3).map((x) => `<div><span class="num">${esc(shortDate(x.date))}</span><span class="ellipsis">${esc(x.purpose || x.payee)}</span><b class="num">${esc(eur(x.amount, { sign: true }))}</b></div>`).join('')}</div>
      <div class="fin-catgrid">${opts(g.type === 'in' ? 'income' : 'expense')}${opts('transfer')}</div>
      ${g.type === 'in' ? `<div class="fin-catgroup-title fin-ask-back">Oder Geld zurück für …</div><p class="fin-note">Zum Beispiel der Mietanteil eines Mitbewohners. Zählt nicht als Einnahme, sondern senkt diese Ausgabe.</p><div class="fin-catgrid">${opts('expense', 'savings')}</div>` : ''}
      <p class="fin-note">Umbuchung = Geld zwischen deinen eigenen Konten. Die App merkt sich deine Wahl für diesen ${g.type === 'in' ? 'Absender' : 'Händler'}.</p>`;
    sheet.footer.querySelector('[data-ask="back"]').disabled = i === 0;
    sheet.body.scrollTop = 0;
  };
  box.addEventListener('click', (e) => {
    const b = e.target instanceof Element ? e.target.closest('[data-cat]') : null;
    if (!b || !groups[i]) return;
    haptic();
    const g = groups[i];
    const category = b.dataset.cat;
    const back = g.type === 'in' && isExpenseCategory(category);
    const undoRule = g.match ? saveRule(g.match, category, { field: g.field, sign: category === 'transfer' ? g.type : back ? 'in' : '', net: back }) : () => {};
    const before = g.items.map((t) => ({ id: t.id, category: t.category, catOk: Boolean(t.catOk) }));
    store.updateMany('transactions', g.items.map((t) => ({ id: t.id, category, catOk: true })));
    undos[i] = () => { undoRule(); store.updateMany('transactions', before); };
    i++;
    draw();
  });
  sheet.footer.addEventListener('click', (e) => {
    const b = e.target instanceof Element ? e.target.closest('[data-ask]') : null;
    if (!b) return;
    if (b.dataset.ask === 'back' && i > 0) {
      i--;
      if (undos[i]) { undos[i](); undos[i] = null; }
    } else if (b.dataset.ask === 'skip') i++;
    draw();
  });
  draw();
}

/* ------------------------------------------------------------------ */
/* Ältere Importe in Ordnung bringen                                   */
/* ------------------------------------------------------------------ */

const loadTxs = () => store.all('transactions').map(normalizeTx).filter(Boolean);
const REPAIR = 5;       // hochzählen, wenn neue Kategorien oder Schlüsselwörter auf alte Buchungen wirken sollen
let centsAsked = false;  // höchstens einmal pro App-Start fragen

/** Vorher-Werte der Buchungen merken → undo() */
function patchTxs(patches, keys) {
  if (!patches.length) return () => {};
  const by = new Map(store.all('transactions').map((t) => [t.id, t]));
  const before = patches.map((p) => ({ id: p.id, ...Object.fromEntries(keys.map((k) => [k, by.get(p.id)[k] ?? ''])) }));
  store.updateMany('transactions', patches);
  return () => store.updateMany('transactions', before);
}

/** Nach einem Import: Geld zwischen eigenen Konten als Umbuchung erkennen → undo() */
function linkTransfers(sure = false) {
  return patchTxs(transferRepairs(loadTxs(), { sure }), ['category']);
}

/** Beim Öffnen: alte Importe ohne Komma (nach Rückfrage) und einmalig Händler hinter PayPal und neue Kategorien. */
async function repairImports() {
  if ((Number(store.settings().finRepair) || 0) < REPAIR) {
    const patches = catRepairs(loadTxs(), store.all('finRules'));
    const moved = patches.filter((p) => p.category === 'alcohol' || p.category === 'drugstore').length;
    const undo = patchTxs(patches, ['payee', 'category']);
    store.setSetting('finRepair', REPAIR);
    if (moved) toast(`Neu: ${plural(moved, 'Buchung liegt', 'Buchungen liegen')} jetzt bei „Drogerie“ oder „Alkohol & Bars“.`, { actionText: 'Rückgängig', duration: 7000, onAction: undo });
  }
  linkTransfers(true);
  if (!centsAsked) await repairCents();
}

/** Ohne Korrektur würde ein neuer Import dieselben Umsätze doppelt anlegen, deshalb auch vor jedem Import. */
async function repairCents() {
  if (store.settings().finCentsSkip) return;
  const cents = centRepairs(loadTxs());
  if (!cents.length) return;
  centsAsked = true;
  const first = store.get('transactions', cents.reduce((m, c) => (Math.abs(c.amount) > Math.abs(m.amount) && Math.abs(c.amount) < 100 ? c : m), cents[0]).id);
  const ok = await confirmDialog({
    title: 'Beträge korrigieren?',
    message: `Bei ${plural(cents.length, 'importierten Buchung', 'importierten Buchungen')} fehlt offenbar das Komma. Aus ${eur(first.amount)} wird zum Beispiel ${eur(first.amount / 100)}.`,
    confirmText: 'Korrigieren',
    cancelText: 'Später'
  });
  if (!ok) return;
  const undo = patchTxs(cents, ['amount']);
  linkTransfers();
  toast('Beträge korrigiert', { actionText: 'Rückgängig', duration: 8000, onAction: () => { store.setSetting('finCentsSkip', true); undo(); } });
}

/* ------------------------------------------------------------------ */
/* Konten, Kontostände, Budgets                                        */
/* ------------------------------------------------------------------ */

async function openAccountSheet(existing = null) {
  const isNew = !existing;
  const fields = [
    { name: 'name', label: 'Name', type: 'text', value: existing ? existing.name : '', placeholder: 'z. B. Sparkasse Giro', required: true, maxlength: 40 },
    { name: 'type', label: 'Art', type: 'chips', value: existing ? existing.type : 'giro', options: ACCOUNT_TYPES.map((t) => ({ value: t.id, label: t.label })) },
    { name: 'color', label: 'Farbe', type: 'chips', value: existing ? safeColor(existing.color, '#0a84ff') : '#0a84ff', options: ACCOUNT_COLORS }
  ];
  if (isNew) {
    fields.push({ name: 'balance', label: 'Aktueller Stand (optional)', type: 'number', placeholder: '0,00', hint: 'Damit stimmt dein Vermögen. Du kannst ihn jederzeit aktualisieren.' });
  }
  const v = await formSheet({ title: isNew ? 'Neues Konto' : 'Konto bearbeiten', fields, submitText: isNew ? 'Anlegen' : 'Speichern' });
  if (!v || v.__delete) return null;
  const patch = { name: v.name.slice(0, 40), type: v.type || 'giro', color: safeColor(v.color, '#0a84ff') };
  if (isNew) {
    const acc = store.add('finAccounts', { ...patch, archived: false });
    if (v.balance !== null && v.balance !== undefined) {
      store.add('finSnapshots', { accountId: acc.id, date: todayISO(), value: round2(v.balance) });
    }
    toast('Konto angelegt');
    return acc;
  }
  store.update('finAccounts', existing.id, patch);
  toast('Gespeichert');
  return null;
}

async function openSnapshotSheet(acc, data) {
  const isDepot = acc.type === 'depot';
  const snaps = data.snapsByAcc.get(acc.id) || [];
  const lastInv = [...snaps].reverse().find((s) => s.invested !== undefined && s.invested !== null && s.invested !== '');
  const current = balanceAt(acc, data.today, data);
  const fields = [
    { name: 'value', label: isDepot ? 'Aktueller Depotwert' : 'Kontostand', type: 'number', required: true, value: current !== null ? current : null, placeholder: '0,00' },
    { name: 'date', label: 'Stand vom', type: 'date', value: data.today, required: true }
  ];
  if (isDepot) {
    fields.push({ name: 'invested', label: 'Eingezahlt insgesamt (optional)', type: 'number', value: lastInv ? toAmount(lastInv.invested) : null, placeholder: '0,00', hint: 'Summe deiner Einzahlungen – daraus ergibt sich Gewinn bzw. Verlust.' });
  }
  const v = await formSheet({ title: isDepot ? 'Depotwert aktualisieren' : 'Kontostand aktualisieren', fields, submitText: 'Speichern' });
  if (!v || v.__delete) return;
  if (!isValidISO(v.date)) { toast('Ungültiges Datum', { type: 'error' }); return; }
  const rec = { accountId: acc.id, date: v.date, value: round2(v.value) };
  if (isDepot && v.invested !== null && v.invested !== undefined) rec.invested = round2(v.invested);
  const same = snaps.find((s) => s.date === v.date);
  if (same) {
    const prev = store.get('finSnapshots', same.id);
    store.update('finSnapshots', same.id, rec);
    toast('Stand aktualisiert', { actionText: 'Rückgängig', onAction: () => prev && store.restore('finSnapshots', prev) });
  } else {
    const added = store.add('finSnapshots', rec);
    toast('Stand gespeichert', { actionText: 'Rückgängig', onAction: () => store.remove('finSnapshots', added.id) });
  }
}

async function openBudgetSheet(existing = null, presetCat = '') {
  const budgets = store.all('finBudgets');
  const opts = CATEGORIES.filter((c) => c.kind === 'expense').map((c) => ({ value: c.id, label: c.label }));
  const v = await formSheet({
    title: existing ? 'Budget bearbeiten' : 'Neues Budget',
    fields: [
      { name: 'category', label: 'Kategorie', type: 'select', value: existing ? existing.category : (presetCat || 'groceries'), options: opts },
      { name: 'monthly', label: 'Betrag pro Monat (€)', type: 'number', required: true, min: 1, value: existing ? toAmount(existing.monthly) : null, placeholder: 'z. B. 250' }
    ],
    submitText: 'Speichern',
    onDelete: existing ? true : null
  });
  if (!v) return;
  if (v.__delete && existing) {
    const removed = store.remove('finBudgets', existing.id);
    if (removed) toast('Budget gelöscht', { actionText: 'Rückgängig', onAction: () => store.restore('finBudgets', removed) });
    return;
  }
  const rec = { category: v.category, monthly: round2(v.monthly) };
  const clash = budgets.find((b) => b.category === v.category && (!existing || b.id !== existing.id));
  if (existing) {
    store.update('finBudgets', existing.id, rec);
    if (clash) store.remove('finBudgets', clash.id);
  } else if (clash) {
    store.update('finBudgets', clash.id, rec);
  } else {
    store.add('finBudgets', rec);
  }
  toast('Budget gespeichert');
}

/* ------------------------------------------------------------------ */
/* CSV-Import                                                          */
/* ------------------------------------------------------------------ */

const MAP_FIELDS = [
  { key: 'date', label: 'Datum', required: true },
  { key: 'amount', label: 'Betrag', required: true },
  { key: 'payee', label: 'Empfänger', none: 'aus Verwendungszweck ableiten' },
  { key: 'purpose', label: 'Verwendungszweck', none: 'keine' }
];

function suggestAccount(mapping, accounts) {
  const label = mapping && mapping.bank !== 'unknown' ? mapping.label.replace(/\s*\(.*\)\s*/, '').split(' / ')[0].trim() : '';
  const type = mapping && mapping.bank === 'dkb-visa' ? 'credit' : 'giro';
  let name = label ? (mapping.bank === 'paypal' || mapping.bank === 'traderepublic' || type === 'credit' ? label : `${label} Girokonto`) : 'Girokonto';
  const taken = new Set(accounts.map((a) => a.name.toLowerCase()));
  if (taken.has(name.toLowerCase())) {
    let n = 2;
    while (taken.has(`${name} ${n}`.toLowerCase())) n++;
    name = `${name} ${n}`;
  }
  const key = normText(label).split(' ')[0];
  const match = key ? accounts.find((a) => !a.archived && a.type !== 'depot' && normText(a.name).split(' ').includes(key)) : null;
  return { name, type, matchId: match ? match.id : '' };
}

/**
 * Schon vorhandene Buchungen erkennen: erst gleicher Fingerabdruck, dann gleicher Tag und Betrag (mit gleichem Händler zuerst).
 * Der Name allein zählt nicht, weil PDF und CSV derselben Bank ihn verschieden schreiben. Zwei gleiche Zahlungen am selben Tag bleiben zwei.
 * → { fresh, dupIdx, pairs: [{ old, neu }] }
 */
function splitDuplicates(txs, accountId) {
  const dupIdx = new Set();
  const pairs = [];
  const tr = txs.length > 0 && String(txs[0].hash).startsWith('tr-');   // Kennung von Trade Republic ist eindeutig, egal in welchem Konto
  if (!tr && (!accountId || accountId === '__new__')) return { fresh: txs.slice(), dupIdx, pairs };
  const left = store.where('transactions', (t) => (tr ? String(t.hash || '').startsWith('tr-') : String(t.accountId || '') === accountId) && !t.splitOf).map((t) => ({ ...t, amount: toAmount(t.origAmount ?? t.amount) }));
  const byHash = new Map(left.filter((t) => t.hash).map((t) => [t.hash, t]));
  const used = new Set();
  const take = (i, old) => { dupIdx.add(i); used.add(old.id); pairs.push({ old, neu: txs[i] }); };
  txs.forEach((t, i) => { const o = byHash.get(t.hash); if (o && !used.has(o.id)) take(i, o); });
  const dayKey = (t) => `${t.date}|${Math.round((Number(t.amount) || 0) * 100)}`;
  const pool = new Map();
  left.forEach((t) => { if (!used.has(t.id)) pool.set(dayKey(t), (pool.get(dayKey(t)) || []).concat(t)); });
  [true, false].forEach((sameName) => txs.forEach((t, i) => {
    if (dupIdx.has(i) || String(t.hash).startsWith('tr-')) return;
    const o = (pool.get(dayKey(t)) || []).find((x) => !used.has(x.id) && (!sameName || payeeKey(x.payee) === payeeKey(t.payee)));
    if (o) take(i, o);
  }));
  return { fresh: txs.filter((_, i) => !dupIdx.has(i)), dupIdx, pairs };
}

/** Depot-Konto für neue Käufe: das mit den bisherigen Käufen, sonst eines namens Trade Republic, sonst das einzige vorhandene. */
function depotFor(accounts) {
  const trade = store.all('finTrades').find((t) => accounts.some((a) => a.id === t.accountId));
  if (trade) return trade.accountId;
  const depots = accounts.filter((a) => a.type === 'depot' && !a.archived);
  const named = depots.find((a) => /trade republic/i.test(a.name));
  return named ? named.id : depots.length === 1 ? depots[0].id : '__new__';
}

function openImportSheet({ presetAccountId = '', onDone } = {}) {
  const imp = {
    name: '', rows: null, mapping: null, parsed: null, depotId: '', error: '', busy: false,
    accountId: presetAccountId, useBalance: true, changed: false, remembered: false
  };
  const sheet = openSheet({
    title: 'Umsätze importieren',
    body: '<div class="fin-import"></div>',
    footer: '<button type="button" class="btn" data-imp="cancel">Abbrechen</button><button type="button" class="btn primary" data-imp="go" disabled>Importieren</button>',
    full: true,
    className: 'v-finance fin-sheet fin-import-sheet'
  });
  const box = sheet.body.querySelector('.fin-import');
  const goBtn = sheet.footer.querySelector('[data-imp="go"]');

  const fileBtn = (label, primary) => `
    <label class="btn ${primary ? 'primary' : ''} block fin-file">
      ${ic('upload', 18)}<span>${esc(label)}</span>
      <input type="file" accept=".pdf,application/pdf,.csv,.txt,text/csv,text/comma-separated-values,application/csv,text/plain,application/vnd.ms-excel" data-imp-file>
    </label>`;

  const compute = () => {
    const report = {};
    const accounts = store.all('finAccounts').map(normalizeAccount);
    const sugg = suggestAccount(imp.mapping, accounts);
    const trTx = imp.parsed && imp.parsed.trades ? store.where('transactions', (t) => String(t.hash || '').startsWith('tr-'))[0] : null;
    if (!imp.accountId) imp.accountId = (trTx && accounts.some((a) => a.id === trTx.accountId) && trTx.accountId) || sugg.matchId || '__new__';
    if (!imp.depotId) imp.depotId = depotFor(accounts);
    if (imp.accountId !== '__new__' && !accounts.some((a) => a.id === imp.accountId)) imp.accountId = '__new__';
    const txs = imp.parsed ? imp.parsed.txs : toTransactions(imp.rows, imp.mapping, imp.accountId === '__new__' ? '' : imp.accountId, report);
    const { fresh, dupIdx, pairs } = splitDuplicates(txs, imp.accountId);
    const balance = imp.parsed ? imp.parsed.balance || null : extractBalance(imp.rows, imp.mapping);
    const known = new Set(store.all('finTrades').map((t) => t.hash));
    const trades = imp.parsed && imp.parsed.trades ? imp.parsed.trades.filter((t) => !known.has(t.hash)) : [];
    return { report, txs, fresh, dupIdx, pairs, accounts, sugg, balance, trades };
  };

  /** Schon vorhandene, aber noch nicht zugeordnete Buchungen, über die diese Datei mehr weiß (z. B. Kategorie der Sparkasse). */
  const hints = (pairs) => {
    const rules = store.all('finRules');
    return pairs.map(({ old, neu }) => {
      if (old.catOk || (old.category && old.category !== 'other' && old.category !== 'income-other')) return null;
      const category = neu.category || categorize(neu, rules);
      if (category === 'other' || category === 'income-other') return null;
      return { id: old.id, category, ...(neu.kind ? { kind: neu.kind } : {}), ...(neu.bankCat ? { bankCat: neu.bankCat } : {}) };
    }).filter(Boolean);
  };

  const drawStart = () => {
    goBtn.disabled = true;
    box.innerHTML = `
      <div class="fin-imp-hero">
        <div class="fin-imp-icon">${ic('upload', 28)}</div>
        <div class="fin-imp-title">Umsätze aus deiner Bank</div>
        <p class="fin-imp-text">Lade im Online-Banking deine Umsätze als PDF oder CSV herunter und wähle die Datei hier aus. Die Bank wird automatisch erkannt.</p>
      </div>
      ${fileBtn('PDF oder CSV wählen', true)}
      ${imp.error ? `<div class="fin-imp-error" role="alert">${ic('alert-triangle', 18)}<span>${esc(imp.error)}</span></div>` : ''}
      <div class="fin-imp-banks"><b>PDF:</b> Umsätze der Sparkasse. <b>CSV:</b> Sparkasse, ING, DKB, N26, comdirect, Commerzbank, Volksbank, C24, PayPal und andere. <b>Trade Republic:</b> in der App unter Profil → Kontoauszüge → Transaktionsexport, damit kommen auch dein Depot und deine Kartenzahlungen mit.</div>
      <div class="fin-imp-banks">Tipp für die Sparkasse: Lade erst das PDF und danach die CSV mit denselben Umsätzen. Doppelt wird nichts, aber die App ordnet mehr automatisch zu.</div>
      <div class="fin-privacy">${ic('lock', 16)}<span>Die Datei wird nur auf diesem Gerät gelesen – nichts wird hochgeladen.</span></div>`;
  };

  const colOptions = (sel, none) => {
    const headers = imp.mapping.headers;
    const width = Math.max(headers.length, ...imp.rows.slice(imp.mapping.headerRow, imp.mapping.headerRow + 20).map((r) => r.length));
    let html = none ? `<option value="-1"${sel < 0 ? ' selected' : ''}>– ${esc(none)} –</option>` : (sel < 0 ? '<option value="-1" selected>– bitte wählen –</option>' : '');
    for (let i = 0; i < width; i++) {
      const name = String(headers[i] || '').trim() || `Spalte ${i + 1}`;
      html += `<option value="${i}"${i === sel ? ' selected' : ''}>${esc(name.length > 40 ? `${name.slice(0, 39)}…` : name)}</option>`;
    }
    return html;
  };

  const drawMain = () => {
    const r = compute();
    const m = imp.mapping;
    const cols = m.columns;
    const amountSel = cols.amount;
    const preview = r.txs.slice(0, 10).map((t, i) => `
      <div class="fin-prev-row${r.dupIdx.has(i) ? ' dup' : ''}">
        <span class="fin-prev-date num">${esc(shortDate(t.date))}</span>
        <span class="fin-prev-main"><span class="fin-prev-title">${esc(txTitle(t))}</span>${t.purpose ? `<span class="fin-prev-sub">${esc(t.purpose.slice(0, 80))}</span>` : ''}</span>
        <span class="fin-prev-amt num ${t.amount < 0 ? 'neg' : 'pos'}">${esc(eur(t.amount, { sign: true }))}</span>
      </div>`).join('');
    const rawRows = imp.rows.slice(m.headerRow, m.headerRow + 11);
    const rawTable = `<div class="fin-raw"><table>${rawRows.map((row, ri) => `<tr>${row.map((c) => `<${ri === 0 ? 'th' : 'td'}>${esc(String(c).slice(0, 32))}</${ri === 0 ? 'th' : 'td'}>`).join('')}</tr>`).join('')}</table></div>`;
    const skipped = r.report.invalid + r.report.pending + r.report.foreign + r.report.zero;
    const skippedParts = [
      r.report.pending ? `${r.report.pending} vorgemerkt` : '',
      r.report.foreign ? `${r.report.foreign} in Fremdwährung` : '',
      r.report.invalid ? `${r.report.invalid} ohne gültiges Datum/Betrag` : '',
      r.report.zero ? `${r.report.zero} mit 0 €` : ''
    ].filter(Boolean).join(', ');
    const dups = r.txs.length - r.fresh.length;
    const isNew = imp.accountId === '__new__';
    const accOpts = r.accounts.filter((a) => !a.archived || a.id === imp.accountId)
      .map((a) => `<option value="${esc(a.id)}"${a.id === imp.accountId ? ' selected' : ''}>${esc(a.name)}</option>`).join('') +
      `<option value="__new__"${isNew ? ' selected' : ''}>Neues Konto: ${esc(r.sugg.name)}</option>`;
    const bal = r.balance;
    const known = m.bank !== 'unknown';
    const missing = !imp.parsed && (cols.date < 0 || (amountSel < 0 && cols.debit < 0 && cols.credit < 0));

    box.innerHTML = `
      <div class="card pad fin-imp-file">
        <div class="fin-imp-bank">
          <span class="fin-imp-bank-ic${known ? ' ok' : ''}">${ic(known ? 'check' : 'info', 18)}</span>
          <span class="fin-imp-bank-main">
            <span class="fin-imp-bank-name">${known ? `Erkannt: ${esc(m.label)}` : 'Format nicht erkannt'}</span>
            <span class="fin-imp-bank-sub">${esc(imp.name)} · ${plural(imp.parsed ? r.txs.length : r.report.rows, imp.parsed ? 'Buchung' : 'Zeile', imp.parsed ? 'Buchungen' : 'Zeilen')}</span>
          </span>
        </div>
        ${imp.parsed ? checkHtml(r) : ''}
        ${m.cents ? '<p class="fin-note">In dieser Datei fehlt bei den Beträgen das Komma, die App hat es ergänzt.</p>' : ''}
        ${!known ? '<p class="fin-note">Ordne unten die Spalten zu – die Vorschau zeigt dir sofort, ob es passt.</p>' : ''}
        ${imp.remembered ? '<p class="fin-note">Deine gespeicherte Zuordnung für dieses Format wird verwendet.</p>' : ''}
      </div>

      ${imp.parsed ? '' : `<div class="fin-imp-section">
        <div class="fin-imp-head">Spalten</div>
        <div class="fin-map">
          ${MAP_FIELDS.map((f) => `
            <label class="fin-map-row">
              <span class="fin-map-label">${esc(f.label)}</span>
              <select class="select fin-map-sel" data-map="${f.key}">${colOptions(f.key === 'payee' && m.payeeFromText && cols.payee < 0 ? -1 : cols[f.key], f.none)}</select>
            </label>`).join('')}
        </div>
        ${cols.sign >= 0 ? '<p class="fin-note">Soll/Haben-Spalte erkannt (S = Ausgabe, H = Einnahme).</p>' : ''}
        ${amountSel < 0 && (cols.debit >= 0 || cols.credit >= 0) ? '<p class="fin-note">Getrennte Soll- und Haben-Spalten erkannt.</p>' : ''}
      </div>`}

      <div class="fin-imp-section">
        <div class="fin-imp-head">Vorschau <span class="dim">(erste 10)</span></div>
        ${missing ? '<div class="fin-imp-error">Bitte ordne mindestens Datum und Betrag zu.</div>' : ''}
        ${r.txs.length ? `<div class="fin-prev">${preview}</div>` : (!missing ? '<div class="fin-imp-error">Mit dieser Zuordnung wurde keine Buchung erkannt.</div>' : '')}
        ${imp.parsed ? '' : `<details class="fin-details"><summary>Rohdaten ansehen</summary>${rawTable}</details>`}
      </div>

      <div class="fin-imp-section">
        <label class="field">
          <span class="fin-imp-head">In welches Konto?</span>
          <select class="select" data-imp-acc>${accOpts}</select>
        </label>
        ${imp.parsed && imp.parsed.trades && !store.all('finTrades').length && r.accounts.some((a) => a.type === 'depot') ? `
          <label class="field">
            <span class="fin-imp-head">In welches Depot?</span>
            <select class="select" data-imp-depot>${r.accounts.filter((a) => a.type === 'depot' && !a.archived).map((a) => `<option value="${esc(a.id)}"${a.id === imp.depotId ? ' selected' : ''}>${esc(a.name)}</option>`).join('')}<option value="__new__"${imp.depotId === '__new__' ? ' selected' : ''}>Neues Depot: Trade Republic</option></select>
          </label>` : ''}
        ${bal ? `
          <label class="fin-check-row">
            <button type="button" class="check${imp.useBalance ? ' on' : ''}" role="checkbox" aria-checked="${imp.useBalance}" data-imp-bal></button>
            <span>Kontostand übernehmen: <b class="num">${esc(eur(bal.value))}</b> am ${esc(fmtDate(bal.date, 'numeric'))}</span>
          </label>` : ''}
      </div>

      <div class="fin-imp-summary">
        <div class="fin-imp-sum-main"><b class="num">${r.fresh.length.toLocaleString('de-DE')}</b> neue Buchungen${dups ? `, <b class="num">${dups.toLocaleString('de-DE')}</b> Duplikate übersprungen` : ''}</div>
        ${skipped ? `<div class="fin-imp-sum-sub">${esc(`${skipped} Zeilen ignoriert (${skippedParts})`)}</div>` : ''}
      </div>

      ${fileBtn('Andere Datei wählen', false)}`;
    const better = hints(r.pairs).length;
    const newBal = Boolean(bal && imp.useBalance && !store.where('finSnapshots', (s) => s.accountId === imp.accountId && s.date === bal.date).length);
    goBtn.disabled = imp.busy || (!r.fresh.length && !r.trades.length && !better && !newBal);
    goBtn.textContent = r.fresh.length ? `${r.fresh.length.toLocaleString('de-DE')} importieren` : r.trades.length ? 'Depot aktualisieren' : better ? `${better} besser zuordnen` : newBal ? 'Kontostand übernehmen' : 'Nichts Neues';
  };

  /** PDF und Trade Republic: Aufbau ist bekannt, es gibt keine Spalten zuzuordnen. */
  const checkHtml = (r) => {
    const p = imp.parsed;
    if (p.trades) return `<p class="fin-note">${esc(`${plural(p.txs.length, 'Buchung', 'Buchungen')} vom Konto und ${plural(p.trades.length, 'Eintrag', 'Einträge')} fürs Depot. ${r.trades.length ? `${r.trades.length} davon sind neu.` : 'Im Depot ist nichts neu.'}`)}</p>`;
    const complete = !p.count || p.count === p.read;
    if (complete && p.balanced) return `<p class="fin-note">${esc(`Alle ${p.read} Buchungen gelesen, die Kontostände im PDF gehen genau auf.`)}</p>`;
    return `<div class="fin-imp-error">${ic('alert-triangle', 18)}<span>${esc(complete ? 'Die Kontostände im PDF passen nicht genau zur Summe der Buchungen. Schau die Vorschau bitte genau an.' : `Im PDF stehen ${p.count} Buchungen, gelesen wurden ${p.read}. Es könnten welche fehlen.`)}</span></div>`;
  };

  const draw = () => (imp.rows && imp.mapping ? drawMain() : drawStart());

  const takeParsed = (file, parsed, mapping) => {
    imp.parsed = parsed;
    imp.rows = [];
    imp.mapping = { headerRow: 0, headers: [], columns: {}, purposeExtra: [], ...mapping };
    imp.name = file.name || 'Datei';
    imp.changed = false;
    imp.remembered = false;
    if (!presetAccountId) imp.accountId = '';
  };

  const handleFile = async (input) => {
    const file = input.files && input.files[0];
    input.value = '';
    if (!file) return;
    imp.error = '';
    imp.parsed = null;
    try {
      const bytes = new Uint8Array(await file.slice(0, 1024).arrayBuffer());
      if (String.fromCharCode(...bytes).includes('%PDF')) {
        const p = parseBankPdf(await extractPdfRows(await file.arrayBuffer()));
        if (!p) throw new Error('layout');
        takeParsed(file, p, { bank: p.bank, label: p.label });
        draw();
        return;
      }
      const text = await readFileText(file);
      const rows = parseCsv(text);
      if (isTradeRepublic(rows)) {
        takeParsed(file, { ...parseTradeRepublic(rows), balance: null }, { bank: 'traderepublic', label: 'Trade Republic' });
        draw();
        return;
      }
      const mapping = rows.length >= 2 ? detectFormat(rows) : null;
      if (!mapping || rows.length - mapping.headerRow < 2) throw new Error('empty');
      const saved = (store.settings().finCsvMappings || {})[mapping.signature];
      imp.remembered = false;
      if (saved && saved.columns) {
        ['date', 'amount', 'payee', 'purpose'].forEach((k) => {
          const v = Number(saved.columns[k]);
          if (Number.isInteger(v) && v >= -1 && v < 200) mapping.columns[k] = v;
        });
        if (Array.isArray(saved.purposeExtra)) mapping.purposeExtra = saved.purposeExtra.filter((x) => Number.isInteger(x));
        if (saved.decimal === 'comma' || saved.decimal === 'dot') mapping.decimal = saved.decimal;
        mapping.payeeFromText = mapping.columns.payee < 0;
        imp.remembered = true;
      }
      imp.rows = rows;
      imp.mapping = mapping;
      imp.name = file.name || 'Datei';
      imp.changed = false;
      if (!presetAccountId) imp.accountId = '';
    } catch (e) {
      imp.rows = null;
      imp.mapping = null;
      const code = e && (e.code || e.message);
      imp.error = {
        empty: 'In der Datei wurde keine Tabelle mit Umsätzen gefunden. Ist es wirklich eine CSV-Datei?',
        layout: 'Dieses PDF kenne ich noch nicht. Bisher klappt das Umsatz-PDF der Sparkasse, bei anderen Banken nimm bitte die CSV.',
        encrypted: 'Das PDF ist geschützt und lässt sich nicht lesen. Nimm bitte die CSV.',
        notext: 'In dem PDF steht kein lesbarer Text. Nimm bitte die CSV.'
      }[code] || 'Die Datei konnte nicht gelesen werden.';
    }
    draw();
  };

  box.addEventListener('change', (e) => {
    const t = e.target;
    if (!(t instanceof Element)) return;
    if (t.matches('[data-imp-file]')) { handleFile(t); return; }
    if (t.matches('[data-map]')) {
      const key = t.dataset.map;
      const v = Number(t.value);
      const cols = imp.mapping.columns;
      cols[key] = v;
      if (key === 'amount') { cols.sign = -1; cols.debit = -1; cols.credit = -1; }
      if (key === 'payee') { cols.payeeAlt = -1; imp.mapping.payeeFromText = v < 0; }
      if (key === 'purpose') imp.mapping.purposeExtra = [];
      if (key === 'amount' && v >= 0) {
        let comma = 0;
        let dot = 0;
        imp.rows.slice(imp.mapping.headerRow + 1, imp.mapping.headerRow + 200).forEach((row) => {
          const s = String(row[v] || '');
          if (/,\d{1,2}\s*(€|EUR)?$/.test(s)) comma++;
          else if (/\.\d{1,2}\s*(€|EUR)?$/.test(s)) dot++;
        });
        imp.mapping.decimal = dot > comma ? 'dot' : 'comma';
      }
      imp.changed = true;
      draw();
      return;
    }
    if (t.matches('[data-imp-depot]')) { imp.depotId = t.value; return; }
    if (t.matches('[data-imp-acc]')) {
      imp.accountId = t.value;
      draw();
    }
  });
  box.addEventListener('click', (e) => {
    const b = e.target instanceof Element ? e.target.closest('[data-imp-bal]') : null;
    if (!b) return;
    imp.useBalance = !imp.useBalance;
    haptic();
    draw();
  });

  sheet.footer.addEventListener('click', (e) => {
    const b = e.target instanceof Element ? e.target.closest('[data-imp]') : null;
    if (!b) return;
    if (b.dataset.imp === 'cancel') { sheet.close(); return; }
    if (b.dataset.imp !== 'go' || imp.busy || !imp.rows) return;
    imp.busy = true;
    goBtn.disabled = true;
    const r = compute();
    let accountId = imp.accountId;
    let createdAcc = null;
    if (accountId === '__new__') {
      const color = ACCOUNT_COLORS[r.accounts.length % ACCOUNT_COLORS.length].value;
      createdAcc = store.add('finAccounts', { name: r.sugg.name, type: r.sugg.type, color, archived: false });
      accountId = createdAcc.id;
    }
    const rules = store.all('finRules');
    const items = r.fresh.map((t) => ({ ...t, imp: 4, accountId, category: t.category || categorize(t, rules) }));
    const better = hints(r.pairs);
    const beforeBetter = better.map((b) => { const o = store.get('transactions', b.id); return { id: b.id, category: o.category, kind: o.kind || '', bankCat: o.bankCat || '' }; });
    const added = items.length ? store.addMany('transactions', items) : [];
    if (items.length && !added.length) {
      if (createdAcc) store.remove('finAccounts', createdAcc.id);
      imp.busy = false;
      goBtn.disabled = false;
      toast('Speichern fehlgeschlagen – ist der Speicher voll?', { type: 'error' });
      return;
    }
    if (better.length) store.updateMany('transactions', better);
    let depotAcc = null;
    let trades = [];
    if (r.trades.length) {
      const depot = r.accounts.find((a) => a.id === imp.depotId);
      depotAcc = depot ? null : store.add('finAccounts', { name: 'Trade Republic Depot', type: 'depot', color: ACCOUNT_COLORS[1].value, archived: false });
      const depotId = depot ? depot.id : depotAcc.id;
      trades = store.addMany('finTrades', r.trades.map((t) => ({ ...t, accountId: depotId })));
    }
    let snap = null;
    if (imp.useBalance && r.balance) {
      const exists = store.where('finSnapshots', (s) => s.accountId === accountId && s.date === r.balance.date);
      if (!exists.length) snap = store.add('finSnapshots', { accountId, date: r.balance.date, value: r.balance.value });
    }
    if (imp.changed && imp.mapping.signature) {
      const all = { ...(store.settings().finCsvMappings || {}) };
      const c = imp.mapping.columns;
      all[imp.mapping.signature] = {
        columns: { date: c.date, amount: c.amount, payee: c.payee, purpose: c.purpose },
        purposeExtra: imp.mapping.purposeExtra || [],
        decimal: imp.mapping.decimal,
        savedAt: Date.now()
      };
      const keys = Object.keys(all).sort((a, b) => (all[b].savedAt || 0) - (all[a].savedAt || 0));
      keys.slice(20).forEach((k) => delete all[k]);
      store.setSetting('finCsvMappings', all);
    }
    sheet.close();
    const latest = added.reduce((m, t) => (t.date > m ? t.date : m), '');
    const undoAfter = typeof onDone === 'function' ? onDone({ latest, accountId, depot: !added.length && trades.length > 0 }) : null;
    toast(added.length ? `${plural(added.length, 'Buchung', 'Buchungen')} importiert` : trades.length ? 'Depot aktualisiert' : !better.length ? 'Kontostand übernommen' : `${plural(better.length, 'Buchung', 'Buchungen')} zugeordnet`, {
      actionText: 'Rückgängig',
      onAction: () => {
        if (undoAfter) undoAfter();
        if (added.length) store.removeMany('transactions', added.map((t) => t.id));
        if (beforeBetter.length) store.updateMany('transactions', beforeBetter);
        if (trades.length) store.removeMany('finTrades', trades.map((t) => t.id));
        if (depotAcc) store.remove('finAccounts', depotAcc.id);
        if (snap) store.remove('finSnapshots', snap.id);
        if (createdAcc) store.remove('finAccounts', createdAcc.id);
      }
    });
  });

  draw();
  return sheet;
}

/* ------------------------------------------------------------------ */
/* View                                                                */
/* ------------------------------------------------------------------ */

export default {
  id: 'finance',
  title: 'Finanzen',

  mount(root, params) {
    const today = todayISO();
    const tabParam = getParam(params, 'tab');
    const monthParam = getParam(params, 'month');
    const st = {
      tab: ['overview', 'transactions', 'depot', 'accounts'].includes(tabParam) ? tabParam : 'overview',
      month: /^\d{4}-\d{2}$/.test(monthParam) && isValidISO(`${monthParam}-01`) ? `${monthParam}-01` : startOfMonth(today),
      detail: null,
      range: 6,
      q: getParam(params, 'q'),
      ftype: 'all',
      facc: '',
      fcat: '',
      limit: PAGE,
      stack: [],   // Berichte, aus denen man kam
      showArchived: false
    };
    let data = null;
    let alive = true;
    let frame = 0;
    let depot = null;   // Aufräumfunktion, solange das Depot offen ist

    const scrollTop = (y = 0) => {
      try { window.scrollTo(0, y); } catch (e) { /* ignorieren */ }
    };

    /* ---------- Header ---------- */
    const mainHeader = () => `
      <header class="view-header">
        <h1 class="vh-title">Finanzen</h1>
        <div class="vh-actions">
          <button type="button" class="icon-btn" data-act="import" aria-label="Umsätze importieren">${ic('upload', 21)}</button>
          <button type="button" class="icon-btn" data-act="add-tx" aria-label="Buchung hinzufügen">${ic('plus', 22)}</button>
        </div>
      </header>`;

    const detailHeader = (backLabel, title, actions = '') => `
      <header class="view-header compact">
        <button type="button" class="vh-back" data-act="back">${ic('chevron-left', 22)}<span>${esc(backLabel)}</span></button>
        <h1 class="vh-title">${esc(title)}</h1>
        ${actions ? `<div class="vh-actions">${actions}</div>` : ''}
      </header>`;

    const tabsHtml = () => `
      <div class="segmented fin-tabs" role="tablist">
        ${[['overview', 'Übersicht'], ['transactions', 'Buchungen'], ['depot', 'Depot'], ['accounts', 'Konten']].map(([id, label]) =>
          `<button type="button" role="tab" aria-selected="${st.tab === id}" class="${st.tab === id ? 'active' : ''}" data-act="tab" data-v="${id}">${label}</button>`).join('')}
      </div>`;

    const monthNav = () => {
      const minMonth = data.txs.length ? startOfMonth(data.txs[data.txs.length - 1].date) : startOfMonth(today);
      const maxTx = data.txs.length ? startOfMonth(data.txs.reduce((m, t) => (dayOf(t) > m ? dayOf(t) : m), '')) : startOfMonth(today);
      const maxMonth = maxTx > startOfMonth(today) ? maxTx : startOfMonth(today);
      const isCurrent = st.month === startOfMonth(today);
      const stats = periodStats(data.txs, st.month, endOfMonth(st.month));
      return `
        <div class="date-nav fin-monthnav">
          <button type="button" class="icon-btn" data-act="month-prev" aria-label="Vorheriger Monat"${st.month <= minMonth ? ' disabled' : ''}>${ic('chevron-left', 22)}</button>
          <button type="button" class="dn-label" data-act="month-today" aria-label="Zum aktuellen Monat">
            <span class="dn-title">${esc(monthLabel(st.month))}</span>
            <span class="dn-sub">${isCurrent ? 'Aktueller Monat · ' : ''}${plural(stats.count, 'Buchung', 'Buchungen')}${isCurrent ? '' : ' · zurück zu heute'}</span>
          </button>
          <button type="button" class="icon-btn" data-act="month-next" aria-label="Nächster Monat"${st.month >= maxMonth ? ' disabled' : ''}>${ic('chevron-right', 22)}</button>
        </div>`;
    };

    /* ---------- Leerer Zustand ---------- */
    const introHtml = () => `
      <div class="fin-intro">
        <div class="fin-intro-art" aria-hidden="true">
          <span class="fin-intro-ring">${ic('wallet', 30)}</span>
        </div>
        <h2 class="fin-intro-title">Dein Geld im Blick</h2>
        <p class="fin-intro-text">Lade im Online-Banking deine Umsätze als PDF oder CSV herunter und importiere sie hier. Die App sortiert alles in Kategorien, trennt Fixkosten von variablen Ausgaben und zeigt dir, was übrig bleibt.</p>
        <ol class="fin-steps">
          <li><span class="fin-step-n">1</span><span><b>Online-Banking öffnen</b> – am besten im Browser (Safari), nicht in der Banking-App.</span></li>
          <li><span class="fin-step-n">2</span><span><b>Umsätze exportieren</b> – Zeitraum wählen (ideal: die letzten 6 Monate) und „Export“ als PDF oder CSV antippen.</span></li>
          <li><span class="fin-step-n">3</span><span><b>Hier importieren</b> – „Umsätze importieren“ tippen und die Datei aus „Dateien“ → „Downloads“ wählen.</span></li>
        </ol>
        <div class="fin-intro-actions">
          <button type="button" class="btn primary block" data-act="import">${ic('upload', 18)} Umsätze importieren</button>
          <button type="button" class="btn block" data-act="add-tx">${ic('plus', 18)} Buchung von Hand erfassen</button>
          <button type="button" class="btn ghost block" data-act="add-account">Nur ein Konto anlegen</button>
        </div>
        <details class="fin-details fin-banks">
          <summary>Wo finde ich den Export?</summary>
          <ul>
            <li><b>Sparkasse:</b> Umsätze → Export → PDF oder „CSV-CAMT-Format“</li>
            <li><b>Trade Republic:</b> Profil → Kontoauszüge → Transaktionsexport (CSV)</li>
            <li><b>ING:</b> Umsätze → Download-Symbol → CSV</li>
            <li><b>DKB:</b> Umsätze → Export → CSV</li>
            <li><b>N26:</b> Web-App → Kontoauszüge → CSV</li>
            <li><b>comdirect / Commerzbank:</b> Umsätze → Exportieren → CSV</li>
            <li><b>Volksbank:</b> Umsätze → Export → CSV</li>
            <li><b>PayPal:</b> Aktivitäten → Berichte → Aktivitätsdownload (CSV)</li>
          </ul>
          <p class="fin-note">Menüs heißen je nach Bank etwas anders – meist steckt der Export bei den Umsätzen.</p>
        </details>
        <div class="fin-privacy">${ic('lock', 16)}<span>Deine Finanzdaten bleiben nur auf diesem Gerät. Kein Bank-Login, keine Cloud, kein Upload.</span></div>
      </div>`;

    /* ---------- Übersicht ---------- */
    const askCard = () => {
      const open = openMerchants(data.txs, data.rules);
      if (!open.length) return '';
      const n = open.reduce((a, g) => a + g.items.length, 0);
      return `
        <button type="button" class="card pad fin-empty-card fin-askcard" data-act="ask">
          <span class="fin-empty-ic">${ic('tag', 20)}</span>
          <span><b>${esc(plural(open.length, 'Händler kenne ich nicht', 'Händler und Personen kenne ich nicht'))}</b><br><span class="muted">${esc(`${plural(n, 'Buchung', 'Buchungen')} zuordnen, dann stimmen deine Statistiken.`)}</span></span>
          ${ic('chevron-right', 18)}
        </button>`;
    };

    const parts = (s) => [
      { label: 'Fixkosten', value: s.fix, color: COL.fix },
      { label: 'Variabel', value: s.vari, color: COL.vari },
      { label: 'Investiert', value: Math.max(0, s.inv), color: COL.inv },
      { label: 'Übrig', value: Math.max(0, s.over - Math.max(0, s.inv)), color: COL.over }
    ];

    const heroHtml = () => {
      const s = sums(data.txs, data.isFixed, st.month, endOfMonth(st.month));
      const a = data.avg;
      const isCurrent = st.month === startOfMonth(today);
      const tile = (kind, label, value, color, avg) => `
        <button type="button" class="fin-tile" data-act="flow" data-v="${kind}">
          <span class="fin-tile-l"><i style="background:${color}"></i>${label}${ic('chevron-right', 14)}</span>
          <span class="fin-tile-v num">${esc(eur(value))}</span>
          ${avg ? `<span class="fin-tile-a num">Ø ${esc(eur(avg, { round: true }))}</span>` : ''}
        </button>`;
      // Bis Monatsende: üblicher Eingang, übliche Fixkosten, die noch kommen, und was schon ausgegeben ist
      const lines = [];
      const note = (icon_, cls, text, act = '') => lines.push(`<${act ? `button type="button" data-act="${act}"` : 'div'} class="fin-compare ${cls}">${ic(icon_, 18)}<span>${esc(text)}</span>${act ? ic('chevron-right', 16) : ''}</${act ? 'button' : 'div'}>`);
      if (isCurrent && a && a.inc > 0) {
        const dim = Number(endOfMonth(today).slice(8, 10));
        const left = dim - Number(today.slice(8, 10));
        // Miete getrennt: Haben die Mitbewohner noch nicht überwiesen, kommt ihr Anteil noch
        const shared = sharedRent(data.txs, data.rentKeys);
        const cur = rentMonth(data.txs, st.month, txTitle, data.rentKeys);
        const usual = shared ? rentUsual(data.txs, data.months, txTitle, data.rentKeys) : [];
        const seen = (u) => { const r = cur.rows.find((x) => x.dir === u.dir && x.key === u.key); return r ? r.amount : 0; };
        const rentOpen = usual.reduce((x, u) => x + (u.dir === 'out' ? 1 : -1) * Math.max(0, u.amount - seen(u)), 0);
        const usualNet = usual.reduce((x, u) => x + (u.dir === 'out' ? u.amount : -u.amount), 0);
        const fixOpen = shared ? Math.max(0, (a.fix - usualNet) - (s.fix - cur.net)) + rentOpen : Math.max(0, a.fix - s.fix);
        const free = round2(Math.max(s.inc, a.inc) - s.exp - fixOpen);
        const end = free - a.vari * (left / dim);
        note(end >= 0 ? 'trending-up' : 'trending-down', end >= 0 ? 'good' : 'bad', end >= 0
          ? `Voraussichtlich bleiben dir am Monatsende etwa ${eur(end, { round: true })}.`
          : `Gibst du weiter so viel aus wie sonst, fehlen am Monatsende etwa ${eur(-end, { round: true })}.`);
        const daily = (free - Math.max(0, s.inv)) / (left + 1);   // Investiertes ist nicht mehr zum Ausgeben da
        if (daily > 0) note('wallet', 'good', `Bis dahin kannst du bis zu ${eur(daily, { round: true })} pro Tag ausgeben, ohne ins Minus zu kommen.`);
      }
      const early = data.txs.filter((t) => t.m && dayOf(t).slice(0, 7) === st.month.slice(0, 7) && flowOf(t) && flowOf(t).inc > 0).sort((x, y) => y.amount - x.amount)[0];
      if (early) note('calendar', '', `Dein Geld vom ${fmtDate(early.date, 'medium')} zählt schon für ${monthName(st.month)}.`, 'shift');
      if (!early && data.shift.on && st.month < startOfMonth(today) && s.count && !data.months.includes(st.month) && st.month <= addMonths(startOfMonth(data.start || st.month), 1)) note('info', '', 'Das Gehalt vom Ende des Vormonats fehlt in deinen Daten. Deshalb sieht dieser Monat schlechter aus, als er war.');
      if (!isCurrent && s.inv > Math.max(0, s.over) + 1) note('piggy-bank', '', `Investiert hast du ${eur(s.inv - Math.max(0, s.over), { round: true })} mehr, als übrig war. Das kam aus deinem Ersparten.`);
      const rest = lines.join('');
      return `
        <div class="card fin-hero">
          <div class="fin-hero-label">${s.over < 0 ? 'Zu viel ausgegeben' : 'Übrig'} im ${esc(monthName(st.month))}</div>
          <div class="fin-hero-value num ${s.over < 0 ? 'neg' : s.over > 0 ? 'pos' : ''}">${esc(eur(s.over, { sign: true }))}</div>
          ${splitBarHtml(parts(s))}
          <div class="fin-tiles">
            ${tile('inc', 'Einnahmen', s.inc, 'var(--text-3)', a && a.inc)}
            ${tile('fix', 'Fixkosten', s.fix, COL.fix, a && a.fix)}
            ${tile('vari', 'Variabel', s.vari, COL.vari, a && a.vari)}
            ${tile('inv', 'Investiert', s.inv, COL.inv, a && a.inv)}
          </div>
          ${s.count ? rest : `<div class="fin-compare">${ic('info', 18)}<span>Keine Buchungen in diesem Monat.</span></div>`}
        </div>`;
    };

    /** Durchschnitt über die vollen Monate: Was kommt rein, was geht fix und variabel raus, was bleibt? */
    const avgSection = () => {
      const a = data.avg;
      if (!a) return '';
      const max = Math.max(1, a.inc, a.exp);
      const row = (label, value, color, strong = false) => `
        <div class="fin-avg${strong ? ' strong' : ''}">
          <span class="fin-avg-l">${label}</span>
          <span class="fin-avg-b"><span style="width:${Math.min(100, Math.max(value > 0 ? 1.5 : 0, (value / max) * 100)).toFixed(1)}%;background:${color}"></span></span>
          <span class="fin-avg-v num">${esc(eur(value, { round: true }))}</span>
        </div>`;
      const rate = a.inc > 0 ? Math.round((a.over / a.inc) * 100) : null;
      const old = data.end && daysBetween(data.end, today) > 14 ? `Deine letzten Umsätze sind vom ${fmtDate(data.end, 'medium')}. Importiere neue, damit alles aktuell bleibt.` : '';
      return `
        <section class="section">
          <div class="section-head"><h2 class="section-title">Dein normaler Monat</h2><span class="fin-head-note">Ø aus ${plural(a.months, 'Monat', 'Monaten')}</span></div>
          <div class="card pad">
            ${row('Einnahmen', a.inc, 'var(--text-3)')}
            ${row('Fixkosten', a.fix, COL.fix)}
            ${row('Variabel', a.vari, COL.vari)}
            ${row('Übrig', a.over, COL.over, true)}
            ${a.inv > 0 ? row('davon investiert', a.inv, COL.inv) : ''}
            ${rate === null ? '' : `<p class="fin-note mt-3">${esc(rate >= 0 ? `Von 100 € bleiben dir ${rate} €.` : 'Im Schnitt gibst du mehr aus, als hereinkommt.')}${a.inc > 0 ? esc(` Fixkosten nehmen ${Math.round((a.fix / a.inc) * 100)} % deiner Einnahmen.`) : ''}</p>`}
            ${old ? `<p class="fin-note">${esc(old)}</p>` : ''}
          </div>
        </section>`;
    };

    /** Übrig je Monat als Balken nach oben (grün) oder unten (rot), mit Durchschnitt. */
    const leftSection = () => {
      const a = data.avg;
      if (!a || a.months < 2) return '';
      const list = data.months.slice().reverse().map((m) => ({ m, v: sums(data.txs, data.isFixed, m, endOfMonth(m)).over }));
      const up = Math.max(1, a.over, ...list.map((x) => x.v));
      const down = Math.max(0, -a.over, ...list.map((x) => -x.v));
      const span = up + down;
      const best = list.reduce((x, y) => (y.v > x.v ? y : x));
      const worst = list.reduce((x, y) => (y.v < x.v ? y : x));
      const tile = (label, value, sub) => `<div class="fin-tile"><span class="fin-tile-l">${label}</span><span class="fin-tile-v num ${value < 0 ? 'neg' : ''}">${esc(eur(value, { round: true }))}</span><span class="fin-tile-a">${esc(sub)}</span></div>`;
      // Kontostand am Tag vor dem Gehalt: Das ist wörtlich, was am Ende des Monats noch da ist
      const accs = data.accounts.filter((x) => !x.archived && (x.type === 'giro' || x.type === 'cash'));
      const pays = data.txs.filter((t) => t.category === 'salary' && t.amount > 0 && data.months.some((m) => dayOf(t).slice(0, 7) === m.slice(0, 7)));
      const before = pays.map((t) => accs.map((x) => balanceAt(x, addDays(t.date, -1), data)).filter((v) => v !== null)).filter((l) => l.length).map((l) => l.reduce((x, y) => x + y, 0));
      const beforeAvg = before.length >= 2 ? before.reduce((x, y) => x + y, 0) / before.length : null;
      return `
        <section class="section">
          <div class="section-head"><h2 class="section-title">Am Monatsende übrig</h2><span class="fin-head-note">Ø aus ${plural(a.months, 'Monat', 'Monaten')}</span></div>
          <div class="card pad">
            <div class="fin-left-top"><b class="num ${a.over < 0 ? 'fin-neg' : ''}">${esc(eur(a.over, { round: true }))}</b><span>im Mittel</span></div>
            <div class="fin-left" style="--zero:${(up / span).toFixed(3)}">
              <i class="fin-left-avg" style="--at:${((up - a.over) / span).toFixed(3)}"></i>
              ${list.map((x) => `
                <button type="button" class="fin-left-col${x.m === st.month ? ' active' : ''}" data-act="pick-month" data-month="${x.m}" aria-label="${esc(`${monthLabel(x.m)}: ${eur(x.v, { sign: true })}`)}">
                  <span class="fin-left-plot"><i class="${x.v < 0 ? 'down' : 'up'}" style="top:${(((up - Math.max(0, x.v)) / span) * 100).toFixed(1)}%;height:${Math.max(0.8, (Math.abs(x.v) / span) * 100).toFixed(1)}%"></i></span>
                  <span class="fin-left-v num">${esc(eur(x.v, { round: true }).replace(/\s?€/, ''))}</span>
                  <span class="fin-blabel">${esc(monthShort(x.m))}</span>
                </button>`).join('')}
            </div>
            <div class="fin-tiles">
              ${tile('Bester Monat', best.v, monthName(best.m))}
              ${tile('Schwächster Monat', worst.v, monthName(worst.m))}
              ${a.inv > 0 ? tile('Nach dem Investieren', a.over - a.inv, `Ø ${eur(a.inv, { round: true })} investiert`) : ''}
              ${beforeAvg !== null ? tile('Kontostand vor dem Gehalt', beforeAvg, 'Ø am Tag davor') : ''}
            </div>
            <p class="fin-note">Einnahmen minus alle Ausgaben. Die gestrichelte Linie ist dein Durchschnitt.</p>
          </div>
        </section>`;
    };

    /** Woher das Geld kommt: Absender im Schnitt pro Monat. */
    const incomeSection = () => {
      if (!data.avg) return '';
      const list = flowGroups('inc', data.months).slice(0, 4);
      if (!list.length) return '';
      const max = list[0].sum;
      return `
        <section class="section">
          <div class="section-head"><h2 class="section-title">Einnahmen</h2><button type="button" data-act="flow" data-v="inc">Alle</button></div>
          <div class="list">${list.map((g) => `
            <button type="button" class="list-item" data-act="merchant" data-q="${esc(g.name)}">
              ${catIcon(categoryById(g.category || 'income-other'))}
              <span class="li-main">
                <span class="fin-catrow-top"><span class="li-title">${esc(g.name)}</span><span class="fin-catrow-amt num">${esc(eur(g.sum / data.months.length, { round: true }))}</span></span>
                <span class="fin-catrow-bar"><span style="width:${Math.max(2, (g.sum / max) * 100).toFixed(1)}%;background:var(--success)"></span></span>
                <span class="li-sub">${esc(categoryById(g.category || 'income-other').label)} · in ${g.months} von ${data.months.length} Monaten</span>
              </span>
            </button>`).join('')}</div>
          <p class="fin-note">Schnitt pro Monat.</p>
        </section>`;
    };

    const rentCard = () => {
      if (data.settings.finRent || data.settings.finRentHide || !sharedRent(data.txs)) return '';
      return `
        <div class="card pad fin-rentcard">
          <b>Wohnst du in einer WG?</b>
          <p class="fin-note">Bei dir kommt auch Geld für die Miete herein. Sag der App, wer dazugehört, dann rechnet sie nur mit deinem Anteil und zeigt, wer schon überwiesen hat.</p>
          <div class="fin-row2"><button type="button" class="btn" data-act="rent-hide">Nein danke</button><button type="button" class="btn primary" data-act="rent-setup">Einrichten</button></div>
        </div>`;
    };

    const categorySection = () => {
      const s = periodStats(data.txs, st.month, endOfMonth(st.month));
      const items = [...s.byCat.entries()]
        .filter(([, v]) => v > 0.004)
        .map(([id, v]) => ({ id, value: round2(v), cat: categoryById(id) }))
        .sort((a, b) => b.value - a.value);
      const total = items.reduce((a, b) => a + b.value, 0);
      if (!items.length) {
        return `
          <section class="section">
            <div class="section-head"><h2 class="section-title">Ausgaben nach Kategorie</h2></div>
            <div class="card pad fin-muted-card">Keine Ausgaben in ${esc(monthLabel(st.month))}.</div>
          </section>`;
      }
      const back = [...s.byCat.entries()].filter(([, v]) => v < -0.004);
      let donutItems = items.map((it) => ({ id: it.id, label: it.cat.label, value: it.value, color: it.cat.color }));
      if (donutItems.length > 8) {
        const rest = donutItems.slice(7).reduce((a, b) => a + b.value, 0);
        donutItems = donutItems.slice(0, 7).concat([{ id: '', label: 'Weitere', value: rest, color: '#636366' }]);
      }
      const isCurrent = st.month === startOfMonth(today);
      const rows = items.map((it) => {
        const pct = total > 0 ? (it.value / total) * 100 : 0;
        const avg = data.avg ? data.avg.byCat.get(it.id) || 0 : 0;
        const diff = avg >= 1 ? Math.round(((it.value - avg) / avg) * 100) : null;
        const cmp = avg >= 1 ? `Ø ${eur(avg, { round: true })}${isCurrent && it.value < avg ? '' : diff === null || Math.abs(diff) < 5 ? ' · wie üblich' : ` · ${diff > 0 ? '+' : '−'}${Math.abs(diff)} %`}` : '';
        return `
          <button type="button" class="list-item fin-catrow" data-act="open-cat" data-cat="${esc(it.id)}">
            ${catIcon(it.cat)}
            <span class="li-main">
              <span class="fin-catrow-top"><span class="li-title">${esc(it.cat.label)}</span><span class="fin-catrow-amt num">${esc(eur(it.value))}</span></span>
              <span class="fin-catrow-bar"><span style="width:${Math.max(1.5, pct).toFixed(1)}%;background:${safeColor(it.cat.color)}"></span></span>
              ${cmp ? `<span class="li-sub num">${esc(cmp)}</span>` : ''}
            </span>
            <span class="fin-catrow-pct num">${Math.round(pct)}&nbsp;%</span>
          </button>`;
      }).join('');
      return `
        <section class="section">
          <div class="section-head"><h2 class="section-title">Ausgaben nach Kategorie</h2></div>
          <div class="card pad fin-donut-card">
            ${donutHtml(donutItems, total, eur(total, { round: total >= 1000 }), 'Ausgaben')}
            <p class="fin-hint">Tippe auf eine Kategorie für alle Buchungen.</p>
            ${back.length ? `<p class="fin-note">${esc(`Davon geht noch ab, was zurückkam: ${back.map(([id, v]) => `${id === 'refund' ? 'Erstattungen' : categoryById(id).label} ${eur(-v)}`).join(', ')}. Macht zusammen ${eur(s.exp)}.`)}</p>` : ''}
          </div>
          <div class="list fin-catlist">${rows}</div>
        </section>`;
    };

    const flowSection = () => {
      const months = [];
      for (let i = st.range - 1; i >= 0; i--) {
        const start = addMonths(st.month, -i);
        months.push({ start, ...sums(data.txs, data.isFixed, start, endOfMonth(start)) });
      }
      const partial = data.start && months.some((m) => m.exp && endOfMonth(m.start) < data.start);
      return `
        <section class="section">
          <div class="section-head">
            <h2 class="section-title">Verlauf</h2>
            <div class="segmented sm fin-range">
              <button type="button" class="${st.range === 6 ? 'active' : ''}" data-act="range" data-v="6">6 M</button>
              <button type="button" class="${st.range === 12 ? 'active' : ''}" data-act="range" data-v="12">12 M</button>
            </div>
          </div>
          <div class="card pad">
            ${flowBarsHtml(months, st.month)}
            <div class="fin-legend">
              <span><i class="fin-dot in"></i>Einnahmen</span>
              <span><i class="fin-dot" style="background:${COL.fix}"></i>Fixkosten</span>
              <span><i class="fin-dot" style="background:${COL.vari}"></i>Variabel</span>
            </div>
            ${partial ? `<p class="fin-note">Vor ${esc(fmtDate(data.start, 'month'))} fehlen Umsätze eines Kontos. Diese Monate zählen nicht in den Schnitt.</p>` : ''}
          </div>
        </section>`;
    };

    /** Ausgaben im Laufe des Monats, verglichen mit dem Schnitt der vollen Monate. */
    const raceSection = () => {
      const isCurrent = st.month === startOfMonth(today);
      const all = cumulative(data.txs, st.month);
      const days = all.length;
      const cur = isCurrent ? all.slice(0, Number(today.slice(8, 10))) : all;
      if (!cur.length || !(cur[cur.length - 1] > 0)) return '';
      const others = data.months.filter((m) => m !== st.month).map((m) => cumulative(data.txs, m));
      const base = others.length ? all.map((_, i) => others.reduce((s, c) => s + c[Math.min(i, c.length - 1)], 0) / others.length) : [];
      const now = cur[cur.length - 1];
      const diff = base.length ? round2(now - base[cur.length - 1]) : null;
      return `
        <section class="section">
          <div class="section-head"><h2 class="section-title">Ausgaben im ${esc(monthName(st.month))}</h2></div>
          <div class="card pad">
            ${racePathHtml(cur, base, days)}
            <div class="fin-legend"><span><i class="fin-dot" style="background:${COL.vari}"></i>${esc(monthName(st.month))}</span>${base.length ? '<span><i class="fin-dot dash"></i>Normaler Monat</span>' : ''}</div>
            ${diff === null ? '' : `<p class="fin-note">${esc(Math.abs(diff) < 5 ? 'Du liegst genau im Schnitt.' : `${isCurrent ? 'Bis heute' : 'Am Monatsende'} ${eur(Math.abs(diff), { round: true })} ${diff > 0 ? 'mehr' : 'weniger'} als sonst.`)}</p>`}
          </div>
        </section>`;
    };

    /** Kategorien × Monate: je kräftiger das Feld, desto mehr Geld im Vergleich zum teuersten Monat dieser Kategorie. */
    const heatSection = () => {
      const months = [];
      for (let i = 5; i >= 0; i--) months.push(addMonths(st.month, -i));
      const per = months.map((m) => periodStats(data.txs, m, endOfMonth(m)).byCat);
      const cats = [...new Set(per.flatMap((p) => [...p.keys()]))]
        .map((id) => ({ id, cat: categoryById(id), vals: per.map((p) => Math.max(0, p.get(id) || 0)) }))
        .map((c) => ({ ...c, sum: c.vals.reduce((a, b) => a + b, 0) })).filter((c) => c.sum > 0).sort((a, b) => b.sum - a.sum).slice(0, 10);
      if (cats.length < 2 || per.filter((p) => p.size).length < 2) return '';
      return `
        <section class="section">
          <div class="section-head"><h2 class="section-title">Kategorien im Vergleich</h2></div>
          <div class="card pad fin-heat">
            <div class="fin-heat-row head"><span></span>${months.map((m) => `<span>${esc(monthShort(m))}</span>`).join('')}</div>
            ${cats.map((c) => {
              const max = Math.max(...c.vals, 1);
              return `<button type="button" class="fin-heat-row" data-act="open-cat" data-cat="${esc(c.id)}"><span class="ellipsis">${esc(c.cat.label.split(' & ')[0])}</span>${c.vals.map((v) =>
                `<span class="num" style="background:color-mix(in srgb, ${safeColor(c.cat.color)} ${v > 0 ? Math.round(14 + (v / max) * 56) : 0}%, transparent)">${v > 0 ? Math.round(v).toLocaleString('de-DE') : ''}</span>`).join('')}</button>`;
            }).join('')}
            <p class="fin-note">Beträge in Euro. Kräftige Farbe = teurer Monat für diese Kategorie.</p>
          </div>
        </section>`;
    };

    const weekdaySection = () => {
      const from = data.months.length ? data.months[data.months.length - 1] : data.start;
      if (!from) return '';
      const sum = new Array(7).fill(0);
      data.txs.forEach((t) => {
        if (t.date < from || t.date > today || data.isFixed(t)) return;
        const f = flowOf(t);
        if (f && f.exp) sum[(parseISO(t.date).getDay() + 6) % 7] += f.exp;
      });
      const weeks = Math.max(1, daysBetween(from, today) / 7);
      const vals = sum.map((v) => Math.max(0, round2(v / weeks)));
      const max = Math.max(...vals);
      if (!(max > 0) || weeks < 3) return '';
      const names = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
      return `
        <section class="section">
          <div class="section-head"><h2 class="section-title">Wann du Geld ausgibst</h2></div>
          <div class="card pad">
            ${barsChart({ data: vals.map((v, i) => ({ label: names[i], value: Math.round(v), highlight: v === max })), unit: '€', height: 120, color: COL.vari })}
            <p class="fin-note">Variable Ausgaben im Schnitt pro Wochentag, nach Buchungstag. Die Bank bucht Einkäufe vom Wochenende oft erst am Montag.</p>
          </div>
        </section>`;
    };

    const budgetRows = (budgets, from, to, compact = false) => {
      const s = periodStats(data.txs, from, to);
      const isCurrent = from === startOfMonth(today);
      const daysLeft = isCurrent ? daysBetween(today, to) + 1 : 0;
      return budgets.map((b) => {
        const cat = categoryById(b.category);
        const spent = isInvestCategory(b.category) ? Math.max(0, sums(data.txs, data.isFixed, from, to).inv) : round2(s.byCat.get(b.category) || 0);
        const limit = Math.max(0, b.monthly);
        const pct = limit > 0 ? (spent / limit) * 100 : 0;
        const over = spent > limit;
        const warn = !over && pct >= 85;
        let sub;
        if (over) sub = `${eur(spent - limit)} überschritten`;
        else if (isCurrent) sub = `noch ${eur(limit - spent)} · ${plural(daysLeft, 'Tag', 'Tage')} übrig`;
        else sub = `${eur(limit - spent)} übrig geblieben`;
        return `
          <button type="button" class="list-item fin-budget${over ? ' over' : warn ? ' warn' : ''}" data-act="${compact ? 'open-cat' : 'edit-budget'}" data-cat="${esc(b.category)}" data-id="${esc(b.id)}">
            ${catIcon(cat)}
            <span class="li-main">
              <span class="fin-catrow-top"><span class="li-title">${esc(cat.label)}</span><span class="fin-budget-amt num">${esc(eur(spent, { round: true }))} <span class="dim">/ ${esc(eur(limit, { round: true }))}</span></span></span>
              <span class="fin-budget-bar"><span style="width:${Math.min(100, Math.max(pct > 0 ? 2 : 0, pct)).toFixed(1)}%"></span></span>
              <span class="li-sub">${esc(sub)}</span>
            </span>
          </button>`;
      }).join('');
    };

    const budgetSection = () => {
      const budgets = data.budgets.slice().sort((a, b) => categoryById(a.category).label.localeCompare(categoryById(b.category).label, 'de'));
      return `
        <section class="section">
          <div class="section-head">
            <h2 class="section-title">Budgets</h2>
            <button type="button" data-act="${budgets.length ? 'budgets' : 'add-budget'}">${budgets.length ? 'Bearbeiten' : 'Hinzufügen'}</button>
          </div>
          ${budgets.length
            ? `<div class="list">${budgetRows(budgets, st.month, endOfMonth(st.month), true)}</div>`
            : `<button type="button" class="card pad fin-empty-card" data-act="add-budget">
                <span class="fin-empty-ic">${ic('target', 20)}</span>
                <span><b>Lege ein Monatsbudget fest</b><br><span class="muted">z. B. 250 € für Lebensmittel – du siehst sofort, wie viel noch übrig ist.</span></span>
              </button>`}
        </section>`;
    };

    const fixedItems = () => fixedList(data.txs, data.isFixed, data.months, txTitle, data.rentKeys);

    const fixedRow = (f) => {
      const cat = categoryById(f.category);
      return `
        <button type="button" class="list-item" data-act="open-fixed" data-key="${esc(f.key)}">
          ${catIcon(cat)}
          <span class="li-main"><span class="li-title">${esc(f.name)}</span><span class="li-sub">${esc(f.key === RENT_KEY ? 'Verrechnet mit deinen Mitbewohnern' : `${cat.label} · zuletzt ${eur(f.amount)} am ${fmtDate(f.last, 'short')}`)}</span></span>
          <span class="li-end fin-amt num">${esc(eur(f.monthly, { round: f.monthly >= 100 }))}</span>
        </button>`;
    };

    const fixedSection = () => {
      const list = fixedItems();
      if (!data.avg) {
        return `
          <section class="section">
            <div class="section-head"><h2 class="section-title">Fixkosten</h2></div>
            <div class="card pad fin-muted-card">Sobald ein ganzer Monat importiert ist, siehst du hier deine Fixkosten.</div>
          </section>`;
      }
      return `
        <section class="section">
          <div class="section-head"><h2 class="section-title">Fixkosten</h2>${list.length ? '<button type="button" data-act="fixed">Alle</button>' : ''}</div>
          ${list.length ? `
            <div class="card pad fin-rec-head">
              <div class="fin-rec-total"><span class="num">${esc(eur(data.avg.fix))}</span><span class="fin-rec-unit">pro Monat</span></div>
              <div class="fin-rec-sub">${esc(`${eur(data.avg.fix * 12, { round: true })} im Jahr`)}</div>
            </div>
            <div class="list mt-2">${list.slice(0, 5).map(fixedRow).join('')}</div>`
          : '<div class="card pad fin-muted-card">Keine Fixkosten erkannt. In jeder Buchung kannst du „Fixkosten“ einschalten.</div>'}
        </section>`;
    };

    const recRow = (r) => {
      const cat = categoryById(r.category);
      return `
        <button type="button" class="list-item" data-act="open-rec" data-key="${esc(r.key)}">
          ${catIcon(cat)}
          <span class="li-main">
            <span class="li-title">${esc(r.name)}</span>
            <span class="li-sub">${esc(r.interval.label)} · nächste ca. ${esc(fmtDate(r.next, 'medium'))}</span>
          </span>
          <span class="li-end fin-amt num">${esc(eur(r.amount))}</span>
        </button>`;
    };

    const merchantSection = () => {
      const top = topMerchants(data.txs, st.month, endOfMonth(st.month), 5, data.rentKeys);
      if (!top.length) return '';
      const max = top[0].sum || 1;
      return `
        <section class="section">
          <div class="section-head"><h2 class="section-title">Top-Händler</h2></div>
          <div class="list">
            ${top.map((m, i) => {
              const cat = categoryById(m.cat);
              return `
                <button type="button" class="list-item fin-merchant" data-act="merchant" data-q="${esc(m.name)}">
                  <span class="fin-rank num">${i + 1}</span>
                  <span class="li-main">
                    <span class="fin-catrow-top"><span class="li-title">${esc(m.name)}</span><span class="fin-catrow-amt num">${esc(eur(m.sum))}</span></span>
                    <span class="fin-catrow-bar"><span style="width:${Math.max(2, (m.sum / max) * 100).toFixed(1)}%;background:${safeColor(cat.color)}"></span></span>
                    <span class="li-sub">${plural(m.count, 'Einkauf', 'Einkäufe')} · ${esc(cat.label)}</span>
                  </span>
                </button>`;
            }).join('')}
          </div>
        </section>`;
    };

    const netWorthSeries = (n = 12) => {
      const pts = [];
      const cur = startOfMonth(today);
      for (let i = n - 1; i >= 0; i--) {
        const m = addMonths(cur, -i);
        const end = i === 0 ? today : endOfMonth(m);
        pts.push({ label: monthShort(m), value: netWorthAt(end, data), end });
      }
      const firstIdx = pts.findIndex((p) => p.value !== null);
      return firstIdx < 0 ? [] : pts.slice(firstIdx);
    };

    const wealthCard = ({ link = false } = {}) => {
      if (!data.accounts.some((a) => !a.archived)) return '';
      const now = netWorthAt(today, data);
      const series = netWorthSeries(12);
      const first = series.length ? series[0] : null;
      const change = first && now !== null && series.length > 1 ? round2(now - first.value) : null;
      return `
        <div class="card pad fin-wealth">
          <div class="fin-wealth-top">
            <div>
              <div class="fin-hero-label">Vermögen</div>
              <div class="fin-wealth-value num">${now === null ? '–' : esc(eur(now))}</div>
              ${change !== null ? `<div class="fin-kpi-delta ${change >= 0 ? 'good' : 'bad'}">${esc(eur(change, { sign: true, round: true }))} seit ${esc(fmtDate(first.end, 'month'))}</div>` : ''}
            </div>
            ${link ? `<button type="button" class="link" data-act="tab" data-v="accounts">Konten ${ic('chevron-right', 16)}</button>` : ''}
          </div>
          ${series.length > 1 ? lineChart({ data: series.map((p) => ({ label: p.label, value: p.value })), unit: '€', height: 130, color: 'var(--success)' })
            : `<p class="fin-note">${now === null ? 'Trage unter „Konten“ deinen aktuellen Kontostand ein, dann siehst du hier dein Vermögen.' : 'Der Verlauf erscheint, sobald Daten aus mehreren Monaten da sind.'}</p>`}
        </div>`;
    };

    const overviewHtml = () => `
      ${monthNav()}
      ${askCard()}
      ${rentCard()}
      ${heroHtml()}
      ${leftSection()}
      ${avgSection()}
      ${flowSection()}
      ${incomeSection()}
      ${categorySection()}
      ${raceSection()}
      ${fixedSection()}
      ${heatSection()}
      ${weekdaySection()}
      ${merchantSection()}
      ${budgetSection()}
      ${data.accounts.some((a) => !a.archived) ? `<section class="section"><div class="section-head"><h2 class="section-title">Kontostand & Vermögen</h2></div>${wealthCard({ link: true })}</section>` : ''}
      <div class="fin-privacy mt-4">${ic('lock', 16)}<span>Deine Finanzdaten bleiben nur auf diesem Gerät.</span></div>`;

    /* ---------- Buchungen ---------- */
    const filteredTxs = () => {
      const q = normText(st.q);
      const qNum = st.q.trim() ? parseAmount(st.q.trim(), 'comma') : null;
      return data.txs.filter((t) => {
        if (st.ftype === 'out' && !(t.amount < 0)) return false;
        if (st.ftype === 'in' && !(t.amount > 0)) return false;
        if (st.facc === '__none__' && t.accountId) return false;
        if (st.facc && st.facc !== '__none__' && t.accountId !== st.facc) return false;
        if (st.fcat && t.category !== st.fcat && !(st.fcat === 'other' && !t.category && t.amount < 0)) return false;
        if (!q) return true;
        if (qNum !== null && Math.abs(Math.abs(t.amount) - Math.abs(qNum)) < 0.005) return true;
        const acc = data.accById.get(t.accountId);
        const hay = normText(`${t.payee} ${t.purpose} ${categoryById(t.category).label} ${acc ? acc.name : ''}`);
        return q.split(' ').every((w) => hay.includes(w));
      });
    };

    const txRow = (t, { showAccount = true } = {}) => {
      const cat = categoryById(t.category || (t.amount < 0 ? 'other' : 'income-other'));
      const acc = data.accById.get(t.accountId);
      const sub = [cat.label, showAccount && acc ? acc.name : '', !prettyPayee(t.payee) ? '' : String(t.purpose || '').slice(0, 60)].filter(Boolean).join(' · ');
      const transfer = isTransferCategory(t.category);
      return `
        <button type="button" class="list-item fin-tx" data-act="edit-tx" data-id="${esc(t.id)}">
          ${catIcon(cat)}
          <span class="li-main">
            <span class="li-title">${esc(txTitle(t))}</span>
            <span class="li-sub">${esc(sub)}</span>
          </span>
          <span class="li-end fin-amt num ${transfer ? 'neutral' : t.amount < 0 ? 'neg' : 'pos'}">${esc(eur(t.amount, { sign: true }))}</span>
        </button>`;
    };

    const groupedList = (list, limit, opts = {}) => {
      if (!list.length) return '';
      const shown = list.slice(0, limit);
      const days = [];
      shown.forEach((t) => {
        const last = days[days.length - 1];
        if (last && last.date === t.date) last.items.push(t);
        else days.push({ date: t.date, items: [t] });
      });
      const html = days.map((d) => {
        const sum = d.items.reduce((a, t) => a + (isTransferCategory(t.category) ? 0 : t.amount), 0);
        return `
          <div class="fin-day">
            <div class="fin-day-head"><span>${esc(dayLabel(d.date, today))}</span><span class="num">${Math.abs(sum) >= 0.005 ? esc(eur(sum, { sign: true })) : ''}</span></div>
            <div class="list">${d.items.map((t) => txRow(t, opts)).join('')}</div>
          </div>`;
      }).join('');
      const more = list.length > limit
        ? `<button type="button" class="btn block fin-more" data-act="more">${esc(`Mehr anzeigen (noch ${(list.length - limit).toLocaleString('de-DE')})`)}</button>`
        : '';
      return html + more;
    };

    const txListInner = () => {
      const list = filteredTxs();
      const sum = list.reduce((a, t) => a + (isTransferCategory(t.category) ? 0 : t.amount), 0);
      const filtered = st.q || st.ftype !== 'all' || st.facc || st.fcat;
      const summary = list.length
        ? `${plural(list.length, 'Buchung', 'Buchungen')}${filtered ? ` · Summe ${eur(sum, { sign: true })}` : ''}`
        : '';
      const empty = !list.length
        ? `<div class="empty"><div class="empty-icon">${ic('search', 28)}</div><div class="empty-title">Nichts gefunden</div><div class="empty-text">Probier einen anderen Suchbegriff oder Filter.</div></div>`
        : '';
      return `<div class="fin-txsum">${esc(summary)}</div>${empty}${groupedList(list, st.limit)}`;
    };

    const transactionsHtml = () => {
      const accOpts = data.accounts.length
        ? `<select class="select fin-sel" data-filter="facc" aria-label="Konto filtern">
            <option value="">Alle Konten</option>
            ${data.accounts.map((a) => `<option value="${esc(a.id)}"${st.facc === a.id ? ' selected' : ''}>${esc(a.name)}${a.archived ? ' (archiviert)' : ''}</option>`).join('')}
            <option value="__none__"${st.facc === '__none__' ? ' selected' : ''}>Ohne Konto</option>
          </select>` : '';
      const usedCats = new Set(data.txs.map((t) => t.category).filter(Boolean));
      const catList = CATEGORIES.filter((c) => usedCats.has(c.id) || c.id === st.fcat);
      [...usedCats].filter((id) => !CATEGORIES.some((c) => c.id === id)).forEach((id) => catList.push(categoryById(id)));
      const catOpts = `<select class="select fin-sel" data-filter="fcat" aria-label="Kategorie filtern">
          <option value="">Alle Kategorien</option>
          ${catList.map((c) => `<option value="${esc(c.id)}"${st.fcat === c.id ? ' selected' : ''}>${esc(c.label)}</option>`).join('')}
        </select>`;
      return `
        <div class="fin-filters">
          <label class="search">
            ${ic('search', 18)}
            <input type="search" data-filter="q" placeholder="Händler, Zweck oder Betrag" value="${esc(st.q)}" autocomplete="off" autocorrect="off" spellcheck="false" enterkeyhint="search" aria-label="Buchungen durchsuchen">
            ${st.q ? `<button type="button" class="icon-btn plain search-end" data-act="clear-q" aria-label="Suche leeren">${ic('x', 18)}</button>` : ''}
          </label>
          <div class="segmented sm">
            ${[['all', 'Alle'], ['out', 'Ausgaben'], ['in', 'Einnahmen']].map(([id, l]) => `<button type="button" class="${st.ftype === id ? 'active' : ''}" data-act="ftype" data-v="${id}">${l}</button>`).join('')}
          </div>
          <div class="fin-filter-row">${accOpts}${catOpts}</div>
        </div>
        <div class="fin-txlist" data-ref="txlist">${txListInner()}</div>
        <button type="button" class="fab" data-act="add-tx" aria-label="Buchung hinzufügen">${ic('plus', 26)}</button>`;
    };

    const updateTxList = () => {
      const el = root.querySelector('[data-ref="txlist"]');
      if (el) el.innerHTML = txListInner();
      const lab = root.querySelector('.fin-filters .search');
      if (lab) {
        const btn = lab.querySelector('[data-act="clear-q"]');
        if (st.q && !btn) lab.insertAdjacentHTML('beforeend', `<button type="button" class="icon-btn plain search-end" data-act="clear-q" aria-label="Suche leeren">${ic('x', 18)}</button>`);
        if (!st.q && btn) btn.remove();
      }
    };
    const debouncedList = debounce(updateTxList, 160);

    /* ---------- Konten ---------- */
    const accountRow = (a) => {
      const t = TYPE_MAP.get(a.type);
      const bal = balanceAt(a, today, data);
      const snaps = data.snapsByAcc.get(a.id) || [];
      const lastSnap = snaps[snaps.length - 1];
      let sub = t.label;
      if (a.type === 'depot') {
        const ds = depotStats(a, data);
        if (ds.gainPct !== null) sub += ` · ${ds.gain >= 0 ? '+' : '−'}${pctText(Math.abs(Math.round(ds.gainPct * 10) / 10))}`;
        else if (lastSnap) sub += ` · Stand ${fmtDate(lastSnap.date, 'short')}`;
      } else if (lastSnap) {
        sub += ` · Stand ${fmtDate(lastSnap.date, 'short')}`;
      } else if ((data.txByAcc.get(a.id) || []).length) {
        sub += ' · aus Buchungen';
      }
      return `
        <button type="button" class="list-item fin-acc" data-act="open-account" data-id="${esc(a.id)}">
          <span class="li-icon fin-ci" style="--fc:${a.color}">${ic(t.icon, 18)}</span>
          <span class="li-main"><span class="li-title">${esc(a.name)}</span><span class="li-sub">${esc(sub)}</span></span>
          <span class="li-end num ${bal !== null && bal < 0 ? 'fin-neg' : ''}">${bal === null ? '–' : esc(eur(bal))}${ic('chevron-right', 18)}</span>
        </button>`;
    };

    const accountsHtml = () => {
      const active = data.accounts.filter((a) => !a.archived);
      const archived = data.accounts.filter((a) => a.archived);
      const ignored = Array.isArray(data.settings.finRecurringIgnore) ? data.settings.finRecurringIgnore.length : 0;
      return `
        ${wealthCard()}
        <section class="section">
          <div class="section-head"><h2 class="section-title">Konten</h2><button type="button" data-act="add-account">Hinzufügen</button></div>
          ${active.length ? `<div class="list">${active.map(accountRow).join('')}</div>`
            : `<button type="button" class="card pad fin-empty-card" data-act="add-account">
                <span class="fin-empty-ic">${ic('landmark', 20)}</span>
                <span><b>Lege dein erstes Konto an</b><br><span class="muted">Girokonto, Tagesgeld, Depot, Bargeld oder Kreditkarte.</span></span>
              </button>`}
          ${archived.length ? `
            <button type="button" class="link mt-2" data-act="toggle-archived">${st.showArchived ? 'Archivierte ausblenden' : `Archivierte Konten (${archived.length})`}</button>
            ${st.showArchived ? `<div class="list mt-2 fin-archived">${archived.map(accountRow).join('')}</div>` : ''}` : ''}
        </section>
        <section class="section">
          <div class="section-head"><h2 class="section-title">Verwalten</h2></div>
          <div class="list">
            <button type="button" class="list-item" data-act="import"><span class="li-icon">${ic('upload', 18)}</span><span class="li-main"><span class="li-title">Umsätze importieren</span><span class="li-sub">PDF oder CSV der Bank, Trade Republic</span></span><span class="li-end">${ic('chevron-right', 18)}</span></button>
            <button type="button" class="list-item" data-act="rent"><span class="li-icon">${ic('home', 18)}</span><span class="li-main"><span class="li-title">WG-Miete</span><span class="li-sub">${data.settings.finRent ? 'Anteile verrechnen und prüfen' : 'Mieten hin und her verrechnen'}</span></span><span class="li-end">${ic('chevron-right', 18)}</span></button>
            <button type="button" class="list-item" data-act="shift"><span class="li-icon">${ic('calendar', 18)}</span><span class="li-main"><span class="li-title">Gehalt am Monatsende</span><span class="li-sub">${data.shift.on ? `Zählt ab dem ${data.shift.day}. für den nächsten Monat` : 'Zählt für denselben Monat'}</span></span><span class="li-end">${ic('chevron-right', 18)}</span></button>
            <button type="button" class="list-item" data-act="budgets"><span class="li-icon">${ic('target', 18)}</span><span class="li-main"><span class="li-title">Budgets</span><span class="li-sub">${data.budgets.length ? plural(data.budgets.length, 'Budget', 'Budgets') : 'Noch keine'}</span></span><span class="li-end">${ic('chevron-right', 18)}</span></button>
            <button type="button" class="list-item" data-act="rules"><span class="li-icon">${ic('tag', 18)}</span><span class="li-main"><span class="li-title">Kategorie-Regeln</span><span class="li-sub">${data.rules.length ? plural(data.rules.length, 'Regel', 'Regeln') : 'Entstehen, wenn du Kategorien änderst'}</span></span><span class="li-end">${ic('chevron-right', 18)}</span></button>
            <button type="button" class="list-item" data-act="recurring"><span class="li-icon">${ic('repeat', 18)}</span><span class="li-main"><span class="li-title">Abos & Verträge</span><span class="li-sub">${ignored ? `${ignored} ausgeblendet` : 'Automatisch erkannt'}</span></span><span class="li-end">${ic('chevron-right', 18)}</span></button>
          </div>
        </section>
        <div class="fin-privacy mt-4">${ic('lock', 16)}<span>Deine Finanzdaten bleiben nur auf diesem Gerät – sie sind aber im Backup unter Einstellungen enthalten.</span></div>`;
    };

    /* ---------- Detail: Kategorie ---------- */
    const categoryDetailHtml = (catId) => {
      const cat = categoryById(catId);
      const income = isIncomeCategory(catId);
      const from = st.month;
      const to = endOfMonth(st.month);
      const inCat = (t) => (catId === 'other' ? (t.category === 'other' || (!t.category && t.amount < 0)) : t.category === catId);
      const list = data.txs.filter((t) => dayOf(t) >= from && dayOf(t) <= to && inCat(t));
      const sumOf = (a, b) => {
        let s = 0;
        data.txs.forEach((t) => {
          if (dayOf(t) < a || dayOf(t) > b || !inCat(t)) return;
          const f = flowOf(t);
          if (f) s += catId === 'refund' ? -f.exp : income ? f.inc : isInvestCategory(catId) ? f.inv : f.exp;
        });
        return round2(s);
      };
      const total = sumOf(from, to);
      const months = [];
      for (let i = 5; i >= 0; i--) {
        const m = addMonths(st.month, -i);
        months.push({ label: monthShort(m), value: sumOf(m, endOfMonth(m)), highlight: i === 0 });
      }
      const prior = months.slice(0, 5).filter((m) => m.value > 0);
      const avg = prior.length ? prior.reduce((a, m) => a + m.value, 0) / prior.length : 0;
      const budget = data.budgets.find((b) => b.category === catId);
      const budgetHtml = budget ? `
        <div class="list mt-3">${budgetRows([budget], from, to)}</div>` : (!income && isExpenseCategory(catId) ? `
        <button type="button" class="btn sm ghost mt-3" data-act="add-budget" data-cat="${esc(catId)}">${ic('target', 16)} Budget festlegen</button>` : '');
      return `
        ${detailHeader('Zurück', cat.label)}
        <div class="view-body">
          ${monthNav()}
          <div class="card pad fin-cat-hero mt-3" style="--fc:${safeColor(cat.color)}">
            <div class="fin-cat-hero-top">
              <span class="fin-catopt-ic lg" style="--fc:${safeColor(cat.color)}">${ic(cat.icon, 24)}</span>
              <div>
                <div class="fin-hero-label">${catId === 'refund' ? 'Zurückbekommen im' : income ? 'Einnahmen' : isInvestCategory(catId) ? 'Investiert im' : 'Ausgaben'} ${esc(monthName(st.month))}</div>
                <div class="fin-wealth-value num">${esc(eur(total))}</div>
                ${avg > 0 ? `<div class="fin-kpi-delta">Ø ${esc(eur(avg, { round: true }))} in den 5 Monaten davor</div>` : ''}
              </div>
            </div>
            ${barsChart({ data: months, unit: '€', height: 110, color: safeColor(cat.color) })}
            ${budgetHtml}
          </div>
          <section class="section">
            <div class="section-head"><h2 class="section-title">Buchungen</h2></div>
            ${list.length ? groupedList(list, 1000) : `<div class="card pad fin-muted-card">Keine Buchungen in ${esc(monthLabel(st.month))}.</div>`}
          </section>
        </div>`;
    };

    /* ---------- Detail: Konto ---------- */
    const accountDetailHtml = (id) => {
      const a = data.accById.get(id);
      if (!a) { st.detail = null; return null; }
      const t = TYPE_MAP.get(a.type);
      const bal = balanceAt(a, today, data);
      const snaps = data.snapsByAcc.get(a.id) || [];
      const txs = data.txs.filter((x) => x.accountId === a.id);
      const isDepot = a.type === 'depot';
      let chart = '';
      if (isDepot) {
        const pts = snaps.slice(-24).map((s) => ({ label: fmtDate(s.date, 'short'), value: s.value }));
        chart = pts.length > 1 ? lineChart({ data: pts, unit: '€', height: 140, color: a.color })
          : '<p class="fin-note">Aktualisiere den Depotwert regelmäßig (z. B. monatlich) – dann entsteht hier deine Wertentwicklung.</p>';
      } else {
        const pts = [];
        for (let i = 11; i >= 0; i--) {
          const m = addMonths(startOfMonth(today), -i);
          const end = i === 0 ? today : endOfMonth(m);
          const v = balanceAt(a, end, data);
          if (v !== null) pts.push({ label: monthShort(m), value: v });
        }
        chart = pts.length > 1 ? lineChart({ data: pts, unit: '€', height: 140, color: a.color }) : '';
      }
      let depot = '';
      if (isDepot) {
        const ds = depotStats(a, data);
        depot = `
          <div class="fin-depot">
            <div><span class="fin-fs-label">Eingezahlt</span><span class="fin-fs-value num">${ds.invested === null ? '–' : esc(eur(ds.invested))}</span></div>
            <div><span class="fin-fs-label">Gewinn/Verlust</span><span class="fin-fs-value num ${ds.gain === null ? '' : ds.gain >= 0 ? 'pos' : 'neg'}">${ds.gain === null ? '–' : esc(eur(ds.gain, { sign: true }))}</span></div>
            <div><span class="fin-fs-label">Rendite</span><span class="fin-fs-value num ${ds.gainPct === null ? '' : ds.gainPct >= 0 ? 'pos' : 'neg'}">${ds.gainPct === null ? '–' : esc(`${ds.gainPct >= 0 ? '+' : '−'}${pctText(Math.abs(Math.round(ds.gainPct * 10) / 10))}`)}</span></div>
          </div>
          ${ds.invested === null ? '<p class="fin-note">Gib beim Aktualisieren an, wie viel du insgesamt eingezahlt hast – dann siehst du Gewinn bzw. Verlust in € und %.</p>' : ''}`;
      }
      const snapList = snaps.slice().reverse().slice(0, 24).map((s) => `
        <div class="list-item fin-snap">
          <span class="li-main"><span class="li-title num">${esc(eur(s.value))}</span><span class="li-sub">${esc(fmtDate(s.date, 'numeric'))}${s.invested !== undefined && s.invested !== null && s.invested !== '' ? ` · eingezahlt ${esc(eur(toAmount(s.invested)))}` : ''}</span></span>
          <button type="button" class="icon-btn plain" data-act="del-snapshot" data-id="${esc(s.id)}" aria-label="Eintrag löschen">${ic('trash', 18)}</button>
        </div>`).join('');
      return `
        ${detailHeader('Konten', a.name, `<button type="button" class="icon-btn" data-act="account-menu" data-id="${esc(a.id)}" aria-label="Konto-Optionen">${ic('more', 22)}</button>`)}
        <div class="view-body">
          <div class="card pad fin-acc-hero" style="--fc:${a.color}">
            <div class="fin-acc-type"><span class="fin-catopt-ic" style="--fc:${a.color}">${ic(t.icon, 18)}</span>${esc(t.label)}${a.archived ? ' · archiviert' : ''}</div>
            <div class="fin-hero-label mt-3">${isDepot ? 'Aktueller Wert' : 'Kontostand'}</div>
            <div class="fin-hero-value num ${bal !== null && bal < 0 ? 'neg' : ''}">${bal === null ? '–' : esc(eur(bal))}</div>
            ${depot}
            ${chart}
            <button type="button" class="btn primary block mt-3" data-act="add-snapshot" data-id="${esc(a.id)}">${ic('refresh', 18)} ${isDepot ? 'Wert aktualisieren' : 'Kontostand aktualisieren'}</button>
            <button type="button" class="btn block mt-2" data-act="import-into" data-id="${esc(a.id)}">${ic('upload', 18)} Umsätze in dieses Konto importieren</button>
          </div>
          ${snaps.length ? `
            <section class="section">
              <div class="section-head"><h2 class="section-title">${isDepot ? 'Wertverlauf' : 'Kontostände'}</h2></div>
              <div class="list">${snapList}</div>
            </section>` : ''}
          <section class="section">
            <div class="section-head">
              <h2 class="section-title">Letzte Buchungen</h2>
              ${txs.length > 20 ? `<button type="button" data-act="acc-all" data-id="${esc(a.id)}">Alle</button>` : ''}
            </div>
            ${txs.length ? groupedList(txs, 20, { showAccount: false }) : `<div class="card pad fin-muted-card">Noch keine Buchungen in diesem Konto.</div>`}
          </section>
        </div>`;
    };

    /* ---------- Detail: Bericht hinter einer Kachel ---------- */
    const FLOW = {
      inc: { title: 'Einnahmen', color: '#30d158', val: (t, f) => f.inc, how: 'Alles, was hereinkommt: Gehalt, Eltern, BAföG, Zinsen. Nicht dabei sind Umbuchungen zwischen deinen Konten, Erstattungen und Geld, das dir jemand zurückgibt (z. B. Mietanteile). Das senkt stattdessen deine Ausgaben.' },
      fix: { title: 'Fixkosten', color: COL.fix, val: (t, f) => (f.exp && data.isFixed(t) ? f.exp : 0), how: 'Miete, Strom, Handy, Versicherungen und alles, was regelmäßig in ähnlicher Höhe abgeht. Mietanteile deiner Mitbewohner sind abgezogen. In jeder Buchung kannst du „Fixkosten“ umschalten.' },
      vari: { title: 'Variabel', color: COL.vari, val: (t, f) => (f.exp && !data.isFixed(t) ? f.exp : 0), how: 'Alle Ausgaben, die keine Fixkosten sind. Erstattungen und Geld, das dir jemand zurückgibt, sind abgezogen.' },
      inv: { title: 'Investiert', color: COL.inv, val: (t, f) => f.inv, how: 'Käufe minus Verkäufe, mit Gebühren. Die Überweisung an Trade Republic zählt als Umbuchung, erst der Kauf als investiert.' }
    };
    const flowVal = (kind, t) => { const f = flowOf(t); return f ? FLOW[kind].val(t, f) : 0; };
    const inMonth = (t, m) => dayOf(t).slice(0, 7) === m.slice(0, 7);

    /** Buchungen einer Kachel nach Händler/Absender: [{ key, name, category, sum, count, months, items }] */
    const flowGroups = (kind, months) => {
      const shared = sharedRent(data.txs, data.rentKeys);
      const map = new Map();
      data.txs.forEach((t) => {
        const v = flowVal(kind, t);
        if (!v || !months.some((m) => inMonth(t, m))) return;
        const rent = shared && isShare(t, data.rentKeys);
        const name = rent ? 'Miete (dein Anteil)' : kind === 'inv' ? txTitle({ ...t, payee: t.payee.replace(/^(Kauf|Verkauf) /, '') }) : txTitle(t);
        const key = rent ? RENT_KEY : kind === 'inv' ? name : merchantKey(t) || name;
        const o = map.get(key) || { key, name, category: t.category, sum: 0, count: 0, m: new Set() };
        o.sum += v;
        o.count++;
        o.m.add(dayOf(t).slice(0, 7));
        map.set(key, o);
      });
      return [...map.values()].map((o) => ({ ...o, sum: round2(o.sum), months: o.m.size })).sort((a, b) => b.sum - a.sum);
    };

    const flowDetailHtml = (kind) => {
      const def = FLOW[kind];
      if (!def) return null;
      const items = data.txs.filter((t) => inMonth(t, st.month) && flowVal(kind, t));
      const total = round2(items.reduce((s, t) => s + flowVal(kind, t), 0));
      const groups = flowGroups(kind, [st.month]);
      const n = data.months.length;
      const usual = new Map(n ? flowGroups(kind, data.months).map((g) => [g.key, g]) : []);
      const avg = data.avg ? data.avg[kind] : 0;
      const bars_ = Array.from({ length: 6 }, (_, i) => addMonths(st.month, i - 5)).map((m) => ({ label: monthShort(m), value: Math.max(0, Math.round(sums(data.txs, data.isFixed, m, endOfMonth(m))[kind])), highlight: m === st.month }));
      const isCurrent = st.month === startOfMonth(today);
      // Fixkosten und Einnahmen, die diesen Monat noch fehlen
      const open = isCurrent && n && (kind === 'fix' || kind === 'inc') ? [...usual.values()].filter((g) => g.months >= Math.max(2, n / 2) && g.sum > 0 && !groups.some((x) => x.key === g.key)) : [];
      // Ringe: Einnahmen nach Absender, Investiert nach Wertpapier, Ausgaben nach Kategorie
      let slices;
      if (kind === 'inc' || kind === 'inv') {
        const pal = ['#30d158', '#5e9eff', '#ffd60a', '#bf5af2', '#ff9f0a', '#64d2ff', '#ff6482', '#66d4cf'];
        slices = groups.filter((g) => g.sum > 0).slice(0, 8).map((g, i) => ({ id: '', label: g.name, value: g.sum, color: pal[i] }));
      } else {
        const by = new Map();
        items.forEach((t) => by.set(spendCat(t), (by.get(spendCat(t)) || 0) + flowVal(kind, t)));
        slices = [...by.entries()].filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([id, v]) => ({ id, label: categoryById(id).label, value: v, color: categoryById(id).color }));
      }
      const sliceSum = slices.reduce((s, x) => s + x.value, 0);
      let split = '';
      if (kind === 'inc' && n) {
        const all = [...usual.values()];
        const steady = all.filter((g) => g.months >= n * 0.6).reduce((s, g) => s + g.sum, 0) / n;
        split = `<div class="fin-tiles"><div class="fin-tile"><span class="fin-tile-l">Regelmäßig</span><span class="fin-tile-v num">${esc(eur(steady, { round: true }))}</span><span class="fin-tile-a">Ø pro Monat</span></div><div class="fin-tile"><span class="fin-tile-l">Ab und zu</span><span class="fin-tile-v num">${esc(eur(Math.max(0, avg - steady), { round: true }))}</span><span class="fin-tile-a">Ø pro Monat</span></div></div>`;
      }
      const row = (g) => {
        const u = usual.get(g.key);
        const sub = [g.count > 1 ? plural(g.count, 'Buchung', 'Buchungen') : categoryById(g.category || 'income-other').label, u && n ? `Ø ${eur(u.sum / n, { round: true })} im Monat` : 'sonst nicht dabei'].join(' · ');
        return `
          <button type="button" class="list-item" data-act="${g.key === RENT_KEY ? 'rent' : 'merchant'}" data-q="${esc(g.name)}">
            ${catIcon(categoryById(g.category || 'income-other'))}
            <span class="li-main"><span class="li-title">${esc(g.name)}</span><span class="li-sub">${esc(sub)}</span></span>
            <span class="li-end fin-amt num">${esc(eur(g.sum))}</span>
          </button>`;
      };
      return `
        ${detailHeader('Übersicht', def.title)}
        <div class="view-body">
          ${monthNav()}
          <div class="card pad fin-cat-hero mt-3">
            <div class="fin-hero-label">${def.title} im ${esc(monthName(st.month))}</div>
            <div class="fin-wealth-value num">${esc(eur(total))}</div>
            ${avg ? `<div class="fin-kpi-delta">${esc(`Ø ${eur(avg, { round: true })} im Monat${Math.abs(total - avg) < 1 ? '' : isCurrent && total < avg ? ', der Monat läuft noch' : `, also ${eur(Math.abs(total - avg), { round: true })} ${total > avg ? 'mehr' : 'weniger'} als sonst`}`)}</div>` : ''}
            ${barsChart({ data: bars_, unit: '€', height: 120, color: def.color })}
            ${split}
          </div>
          ${slices.length > 1 ? `
            <section class="section">
              <div class="section-head"><h2 class="section-title">${kind === 'inc' ? 'Woher' : kind === 'inv' ? 'Worin' : 'Wofür'}</h2></div>
              <div class="card pad fin-donut-card">
                ${donutHtml(slices, sliceSum, eur(sliceSum, { round: sliceSum >= 1000 }), def.title)}
                <div class="fin-legend">${slices.map((x) => `<span><i class="fin-dot" style="background:${safeColor(x.color)}"></i>${esc(x.label)} <b class="num">${Math.round((x.value / (sliceSum || 1)) * 100)}\u00a0%</b></span>`).join('')}</div>
              </div>
            </section>` : ''}
          <section class="section">
            <div class="section-head"><h2 class="section-title">${kind === 'inc' ? 'Absender' : kind === 'inv' ? 'Wertpapiere' : 'Händler'}</h2></div>
            ${groups.length ? `<div class="list">${groups.map(row).join('')}</div>` : `<div class="card pad fin-muted-card">Nichts in ${esc(monthLabel(st.month))}.</div>`}
          </section>
          ${open.length ? `
            <section class="section">
              <div class="section-head"><h2 class="section-title">Kommt noch</h2></div>
              <div class="list">${open.map((g) => `<div class="list-item fin-soon">${catIcon(categoryById(g.category || 'income-other'))}<span class="li-main"><span class="li-title">${esc(g.name)}</span><span class="li-sub">In ${g.months} von ${n} Monaten</span></span><span class="li-end num">etwa ${esc(eur(g.sum / g.months, { round: true }))}</span></div>`).join('')}</div>
            </section>` : ''}
          <section class="section">
            <div class="section-head"><h2 class="section-title">Alle Buchungen</h2></div>
            ${items.length ? groupedList(items, 1000) : ''}
            <p class="fin-note"><b>So rechnet die App:</b> ${esc(def.how)}</p>
            ${data.txs.some((t) => t.m) && kind !== 'inv' ? `<button type="button" class="btn block mt-3" data-act="shift">${ic('calendar', 18)} Gehalt am Monatsende: Einstellung</button>` : ''}
            ${kind === 'fix' ? `<button type="button" class="btn block mt-2" data-act="fixed">${ic('list', 18)} Fixkosten im Durchschnitt</button>` : ''}
          </section>
        </div>`;
    };

    /* ---------- Detail: WG-Miete ---------- */
    const rentDetailHtml = () => {
      const cfg = data.settings.finRent || null;
      const cur = rentMonth(data.txs, st.month, txTitle, data.rentKeys);
      const share = cfg && Number(cfg.share) > 0 ? Number(cfg.share) : null;
      const past = data.months.filter((m) => m !== st.month);
      const usual = rentUsual(data.txs, past.length >= 2 ? past : data.months, txTitle, data.rentKeys);
      const running = st.month >= startOfMonth(today);
      const keys = new Set([...usual.map((u) => `${u.dir}|${u.key}`), ...cur.rows.map((r) => `${r.dir}|${r.key}`)]);
      const checks = [...keys].map((k) => {
        const u = usual.find((x) => `${x.dir}|${x.key}` === k);
        const r = cur.rows.find((x) => `${x.dir}|${x.key}` === k);
        const want = u ? u.amount : null;
        const got = r ? r.amount : 0;
        const state = !r ? (running ? 'wait' : 'miss') : want === null || Math.abs(got - want) < 1 ? 'ok' : 'diff';
        const text = !r ? (running ? `Kommt noch, sonst ${eur(want)}` : `Fehlt, sonst ${eur(want)}`)
          : `${r.dir === 'in' ? 'Bekommen' : 'Überwiesen'} am ${fmtDate(r.last, 'short')}${state === 'diff' ? `, sonst ${eur(want)}` : ''}`;
        return { dir: (r || u).dir, name: (r || u).name, amount: got, state, text };
      }).sort((a, b) => (a.dir === b.dir ? 0 : a.dir === 'out' ? -1 : 1));
      const off = checks.filter((c) => c.state !== 'ok');
      const table = Array.from({ length: 6 }, (_, i) => addMonths(st.month, -i)).map((m) => ({ m, ...rentMonth(data.txs, m, txTitle, data.rentKeys) })).filter((x) => x.paid || x.got);
      let verdict = '';
      if (cur.rows.length) {
        const d = share === null ? null : round2(cur.net - share);
        if (d !== null && Math.abs(d) < 1) verdict = `<div class="fin-compare good">${ic('circle-check', 18)}<span>Passt genau zu deinem Anteil.</span></div>`;
        else if (d !== null) verdict = `<div class="fin-compare bad">${ic('alert-triangle', 18)}<span>${esc(`${eur(Math.abs(d))} ${d > 0 ? 'mehr' : 'weniger'} als dein Anteil von ${eur(share)}.${d > 0 && off.some((c) => c.dir === 'in') ? ' Es fehlt noch Geld von deinen Mitbewohnern.' : ''}`)}</span></div>`;
        else if (!off.length) verdict = `<div class="fin-compare good">${ic('circle-check', 18)}<span>Alles da wie sonst.</span></div>`;
      }
      const mark = { ok: ['circle-check', 'ok'], diff: ['alert-triangle', 'diff'], wait: ['clock', 'wait'], miss: ['alert-triangle', 'diff'] };
      return `
        ${detailHeader('Zurück', 'WG-Miete')}
        <div class="view-body">
          ${monthNav()}
          <div class="card pad fin-cat-hero mt-3">
            <div class="fin-hero-label">Dein Anteil im ${esc(monthName(st.month))}</div>
            <div class="fin-wealth-value num">${esc(eur(cur.net))}</div>
            <div class="fin-kpi-delta">${esc(`${eur(cur.paid)} überwiesen, ${eur(cur.got)} bekommen`)}</div>
            ${verdict}
          </div>
          ${cfg ? '' : `<div class="card pad fin-rentcard mt-3"><b>Wer gehört zu deiner Miete?</b><p class="fin-note">Wähl Vermieter und Mitbewohner aus. Dann verrechnet die App alles, was hin und her geht, und prüft jeden Monat, ob es aufgeht.</p></div>`}
          ${checks.length ? `
            <section class="section">
              <div class="section-head"><h2 class="section-title">${esc(monthName(st.month))} geprüft</h2></div>
              <div class="list">${checks.map((c) => `
                <div class="list-item">
                  <span class="fin-check ${mark[c.state][1]}">${ic(mark[c.state][0], 22)}</span>
                  <span class="li-main"><span class="li-title">${esc(c.name)}</span><span class="li-sub wrap">${esc(c.text)}</span></span>
                  <span class="li-end fin-amt num ${c.dir === 'in' && c.amount ? 'pos' : ''}">${c.amount ? esc(eur(c.dir === 'in' ? c.amount : -c.amount, { sign: true })) : '–'}</span>
                </div>`).join('')}</div>
            </section>` : '<div class="card pad fin-muted-card mt-3">In diesem Monat gibt es keine Mietzahlungen.</div>'}
          ${table.length ? `
            <section class="section">
              <div class="section-head"><h2 class="section-title">Die letzten Monate</h2></div>
              <div class="card pad fin-table">
                <div class="head"><span></span><span>Überwiesen</span><span>Bekommen</span><span>Dein Anteil</span></div>
                ${table.map((x) => `<div><span>${esc(monthShort(x.m))}</span><span class="num">${esc(eur(x.paid, { round: true }))}</span><span class="num">${esc(eur(x.got, { round: true }))}</span><b class="num ${share !== null && Math.abs(x.net - share) >= 1 ? 'fin-neg' : ''}">${esc(eur(x.net, { round: true }))}</b></div>`).join('')}
              </div>
              ${data.shift.on || cfg ? `<p class="fin-note">Mietzahlungen ab dem ${data.shift.day}. zählen für den nächsten Monat.</p>` : ''}
            </section>` : ''}
          <button type="button" class="btn ${cfg ? '' : 'primary'} block mt-3" data-act="rent-setup">${ic('settings', 18)} ${cfg ? 'Personen und Anteil ändern' : 'Einrichten'}</button>
        </div>`;
    };

    /* ---------- Detail: Fixkosten ---------- */
    const fixedDetailHtml = () => {
      const list = fixedItems();
      const total = list.reduce((a, f) => a + f.monthly, 0);
      const byCat = new Map();
      list.forEach((f) => byCat.set(f.category, (byCat.get(f.category) || 0) + f.monthly));
      const items = [...byCat.entries()].sort((a, b) => b[1] - a[1]).map(([id, v]) => ({ id: '', label: categoryById(id).label, value: v, color: categoryById(id).color }));
      return `
        ${detailHeader('Zurück', 'Fixkosten')}
        <div class="view-body">
          ${list.length ? `
            <div class="card pad fin-donut-card">
              ${donutHtml(items, total, eur(total), 'pro Monat')}
              <div class="fin-legend">${items.map((i) => `<span><i class="fin-dot" style="background:${safeColor(i.color)}"></i>${esc(i.label)}</span>`).join('')}</div>
            </div>
            <div class="list mt-3">${list.map(fixedRow).join('')}</div>
            <p class="fin-note">Schnitt aus ${plural(data.months.length, 'vollen Monat', 'vollen Monaten')}. Fix sind Miete, Strom, Handy, Versicherungen und alles, was regelmäßig in ähnlicher Höhe abgeht. Tippe auf einen Eintrag, um ihn umzustellen.</p>`
          : '<div class="card pad fin-muted-card">Keine Fixkosten erkannt.</div>'}
          <button type="button" class="btn block mt-3" data-act="recurring">${ic('repeat', 18)} Abos & Verträge mit nächstem Termin</button>
        </div>`;
    };

    const openFixed = async (key) => {
      if (key === RENT_KEY) { openDetail({ type: 'rent' }); return; }
      const f = fixedItems().find((x) => x.key === key);
      if (!f) return;
      const choice = await actionSheet({
        title: f.name,
        actions: [
          { label: 'Buchungen ansehen', value: 'show', icon: ic('list', 18) },
          { label: 'Zählt nicht zu den Fixkosten', value: 'vari', icon: ic('x', 18), sub: 'Alle Zahlungen an diesen Händler gelten dann als variabel' }
        ]
      });
      if (choice === 'vari') {
        const prev = data.settings.finFixed || {};
        setFixed(key, false);
        toast(`${f.name} zählt jetzt als variabel`, { actionText: 'Rückgängig', onAction: () => store.setSetting('finFixed', prev) });
      } else if (choice === 'show') showTxs(f.name);
    };

    const showTxs = (q) => {
      Object.assign(st, { detail: null, tab: 'transactions', q, ftype: 'all', facc: '', fcat: '', limit: PAGE });
      render();
      scrollTop(0);
    };

    /* ---------- Detail: Abos ---------- */
    const recurringDetailHtml = () => {
      const ignored = Array.isArray(data.settings.finRecurringIgnore) ? data.settings.finRecurringIgnore : [];
      const shared = sharedRent(data.txs, data.rentKeys);
      const rec = detectRecurring(data.txs, today, ignored).filter((r) => !(shared && r.category === 'rent' && (!data.rentKeys || data.rentKeys.has(payeeKey(r.payee)))));   // steht als eigener Anteil unter WG-Miete
      const total = rec.reduce((a, r) => a + r.monthly, 0);
      const byCat = new Map();
      rec.forEach((r) => byCat.set(r.category, (byCat.get(r.category) || 0) + r.monthly));
      const donutItems = [...byCat.entries()].map(([id, v]) => ({ id: '', label: categoryById(id).label, value: v, color: categoryById(id).color }));
      return `
        ${detailHeader('Zurück', 'Abos & Verträge')}
        <div class="view-body">
          ${rec.length ? `
            <div class="card pad fin-donut-card">
              ${donutHtml(donutItems, total, eur(total), 'pro Monat')}
              <div class="fin-rec-sub center">${esc(eur(total * 12, { round: true }))} im Jahr · ${plural(rec.length, 'Zahlung', 'Zahlungen')}</div>
            </div>
            <div class="list mt-3">${rec.map(recRow).join('')}</div>
            <p class="fin-note">Erkannt an gleichem Empfänger, ähnlichem Betrag und regelmäßigem Abstand. Tippe auf einen Eintrag, um ihn auszublenden, falls es kein Abo ist.</p>`
          : `<div class="empty"><div class="empty-icon">${ic('repeat', 28)}</div><div class="empty-title">Keine Abos erkannt</div><div class="empty-text">Importiere Umsätze aus mindestens zwei Monaten, dann findet die App wiederkehrende Zahlungen automatisch.</div></div>`}
          ${ignored.length ? `
            <section class="section">
              <div class="section-head"><h2 class="section-title">Ausgeblendet</h2></div>
              <div class="list">${ignored.map((k) => `
                <div class="list-item">
                  <span class="li-main"><span class="li-title">${esc(capitalize(k.split('|')[0]) || k)}</span><span class="li-sub">${esc((INTERVALS.find((x) => x.id === k.split('|')[1]) || { label: '' }).label)}</span></span>
                  <button type="button" class="btn sm" data-act="unignore" data-key="${esc(k)}">Wieder zeigen</button>
                </div>`).join('')}</div>
            </section>` : ''}
        </div>`;
    };

    /* ---------- Detail: Regeln ---------- */
    const rulesDetailHtml = () => {
      const rules = data.rules.slice().sort((a, b) => String(a.match).localeCompare(String(b.match), 'de'));
      const fieldLabel = { payee: 'Empfänger', purpose: 'Verwendungszweck', any: 'Empfänger oder Zweck' };
      return `
        ${detailHeader('Konten', 'Kategorie-Regeln')}
        <div class="view-body">
          <p class="fin-note mb-3">Regeln entstehen, wenn du bei einer Buchung die Kategorie änderst und „Merken“ wählst. Sie haben Vorrang vor der automatischen Erkennung.</p>
          ${rules.length ? `<div class="list">${rules.map((r) => {
            const cat = categoryById(r.category);
            return `
              <button type="button" class="list-item" data-act="edit-rule" data-id="${esc(r.id)}">
                ${catIcon(cat)}
                <span class="li-main"><span class="li-title">„${esc(r.match)}“</span><span class="li-sub">${esc(fieldLabel[r.field] || fieldLabel.payee)} → ${esc(cat.label)}</span></span>
                <span class="li-end">${ic('chevron-right', 18)}</span>
              </button>`;
          }).join('')}</div>`
          : `<div class="empty"><div class="empty-icon">${ic('tag', 28)}</div><div class="empty-title">Noch keine Regeln</div><div class="empty-text">Ändere bei einer Buchung die Kategorie – die App fragt dann, ob sie sich das für den Händler merken soll.</div></div>`}
        </div>`;
    };

    /* ---------- Detail: Budgets ---------- */
    const budgetsDetailHtml = () => {
      const budgets = data.budgets.slice().sort((a, b) => categoryById(a.category).label.localeCompare(categoryById(b.category).label, 'de'));
      const total = budgets.reduce((a, b) => a + Math.max(0, b.monthly), 0);
      return `
        ${detailHeader('Zurück', 'Budgets')}
        <div class="view-body">
          ${monthNav()}
          ${budgets.length ? `
            <div class="fin-txsum mt-3">${plural(budgets.length, 'Budget', 'Budgets')} · zusammen ${esc(eur(total, { round: true }))} pro Monat</div>
            <div class="list">${budgetRows(budgets, st.month, endOfMonth(st.month))}</div>`
          : `<div class="empty"><div class="empty-icon">${ic('target', 28)}</div><div class="empty-title">Noch keine Budgets</div><div class="empty-text">Lege fest, wie viel du pro Monat für eine Kategorie ausgeben willst.</div></div>`}
          <button type="button" class="btn primary block mt-3" data-act="add-budget">${ic('plus', 18)} Budget hinzufügen</button>
        </div>`;
    };

    /* ---------- Render ---------- */
    const render = () => {
      if (!alive) return;
      frame = 0;
      if (st.tab === 'depot' && !st.detail && depot) return;   // das Depot zeichnet sich selbst
      if (depot) { depot(); depot = null; }
      data = loadData();
      const active = document.activeElement;
      const searchFocused = active && active.matches && active.matches('[data-filter="q"]') && root.contains(active);
      if (!st.detail) st.stack = [];
      if (st.detail) {
        let html = null;
        if (st.detail.type === 'category') html = categoryDetailHtml(st.detail.id);
        else if (st.detail.type === 'account') html = accountDetailHtml(st.detail.id);
        else if (st.detail.type === 'recurring') html = recurringDetailHtml();
        else if (st.detail.type === 'fixed') html = fixedDetailHtml();
        else if (st.detail.type === 'flow') html = flowDetailHtml(st.detail.id);
        else if (st.detail.type === 'rent') html = rentDetailHtml();
        else if (st.detail.type === 'rules') html = rulesDetailHtml();
        else if (st.detail.type === 'budgets') html = budgetsDetailHtml();
        if (html) { root.innerHTML = html; return; }
        st.detail = null;
      }
      if (!data.txs.length && !data.accounts.length) {
        root.innerHTML = `${mainHeader()}<div class="view-body">${introHtml()}</div>`;
        return;
      }
      let body = '';
      if (st.tab === 'depot') {
        root.innerHTML = `${mainHeader()}<div class="view-body">${tabsHtml()}<div class="fin-tabbody"></div></div>`;
        depot = mountDepot(root.querySelector('.fin-tabbody'), { onImport: () => startImport() });
        return;
      }
      if (st.tab === 'transactions') body = transactionsHtml();
      else if (st.tab === 'accounts') body = accountsHtml();
      else body = overviewHtml();
      root.innerHTML = `${mainHeader()}<div class="view-body">${tabsHtml()}<div class="fin-tabbody">${body}</div></div>`;
      if (searchFocused) {
        // Fokus nur behalten, wenn der Nutzer gerade tippt (Daten änderten sich währenddessen)
        const input = root.querySelector('[data-filter="q"]');
        if (input) {
          try { input.focus({ preventScroll: true }); input.setSelectionRange(input.value.length, input.value.length); } catch (e) { /* ignorieren */ }
        }
      }
    };

    const schedule = () => {
      if (!alive || frame) return;
      frame = requestAnimationFrame(render);
    };

    const openDetail = (detail) => {
      st.stack.push({ detail: st.detail, y: window.scrollY || 0 });
      st.detail = detail;
      render();
      scrollTop(0);
    };

    const goBack = () => {
      const last = st.stack.pop() || { detail: null, y: 0 };
      st.detail = last.detail;
      render();
      scrollTop(last.y);
    };

    const startImport = async (presetAccountId = '') => {
      await repairCents();
      if (!alive) return;
      openImportSheet({
        presetAccountId,
        onDone: ({ latest, depot: toDepot }) => {
          const undos = [linkTransfers(), rememberDepot()];
          st.detail = null;
          st.tab = toDepot ? 'depot' : 'overview';
          if (latest) st.month = startOfMonth(latest);
          schedule();
          scrollTop(0);
          return () => undos.forEach((u) => u());
        }
      });
    };

    const openRecurring = (key) => {
      const ignored = Array.isArray(data.settings.finRecurringIgnore) ? data.settings.finRecurringIgnore : [];
      const r = detectRecurring(data.txs, today, ignored).find((x) => x.key === key);
      if (!r) return;
      const cat = categoryById(r.category);
      const ids = new Set(r.txIds);
      const hist = data.txs.filter((t) => ids.has(t.id)).slice(0, 12);
      const sheet = openSheet({
        title: r.name,
        className: 'v-finance fin-sheet',
        body: `
          <div class="fin-rec-detail">
            <div class="fin-rec-big num">${esc(eur(r.amount))}</div>
            <div class="fin-rec-sub">${esc(r.interval.label)} · ${esc(cat.label)}${r.interval.id !== 'monthly' ? ` · ≈ ${esc(eur(r.monthly))} pro Monat` : ''}</div>
            <div class="fin-rec-next">${ic('calendar', 16)}<span>Nächste Abbuchung ca. ${esc(fmtDate(r.next, 'long'))}</span></div>
          </div>
          <div class="fin-imp-head mt-3">Bisherige Zahlungen</div>
          <div class="list">${hist.map((t) => `
            <div class="list-item"><span class="li-main"><span class="li-title">${esc(fmtDate(t.date, 'numeric'))}</span><span class="li-sub">${esc(String(t.purpose || '').slice(0, 60))}</span></span><span class="li-end num">${esc(eur(t.amount))}</span></div>`).join('')}</div>`,
        footer: '<button type="button" class="btn" data-rec="ignore">Kein Abo</button><button type="button" class="btn primary" data-rec="show">Buchungen</button>'
      });
      sheet.footer.addEventListener('click', (e) => {
        const b = e.target instanceof Element ? e.target.closest('[data-rec]') : null;
        if (!b) return;
        if (b.dataset.rec === 'ignore') {
          const list = [...new Set([...ignored, key])];
          store.setSetting('finRecurringIgnore', list);
          sheet.close();
          toast(`${r.name} ausgeblendet`, { actionText: 'Rückgängig', onAction: () => store.setSetting('finRecurringIgnore', ignored) });
        } else {
          sheet.close();
          st.detail = null;
          st.tab = 'transactions';
          st.q = r.name;
          st.ftype = 'all';
          st.facc = '';
          st.fcat = '';
          st.limit = PAGE;
          render();
          scrollTop(0);
        }
      });
    };

    const accountMenu = async (id) => {
      const a = data.accById.get(id);
      if (!a) return;
      const txCount = (data.txByAcc.get(id) || []).length;
      const choice = await actionSheet({
        title: a.name,
        actions: [
          { label: 'Bearbeiten', value: 'edit', icon: ic('edit', 18) },
          { label: a.archived ? 'Wieder aktivieren' : 'Archivieren', value: 'archive', icon: ic('package', 18), sub: a.archived ? '' : 'Ausblenden, Buchungen bleiben erhalten' },
          { label: 'Konto löschen', value: 'delete', icon: ic('trash', 18), danger: true, sub: txCount ? `inkl. ${plural(txCount, 'Buchung', 'Buchungen')}` : '' }
        ]
      });
      if (choice === 'edit') {
        await openAccountSheet(a);
      } else if (choice === 'archive') {
        store.update('finAccounts', id, { archived: !a.archived });
        toast(a.archived ? 'Konto wieder aktiv' : 'Konto archiviert');
      } else if (choice === 'delete') {
        const snapCount = (data.snapsByAcc.get(id) || []).length;
        const tradeCount = (data.trades.get(id) || []).length;
        const ok = await confirmDialog({
          title: `„${a.name}“ löschen?`,
          message: txCount || snapCount || tradeCount
            ? `Dabei werden auch ${[txCount ? plural(txCount, 'Buchung', 'Buchungen') : '', snapCount ? plural(snapCount, 'Kontostand', 'Kontostände') : '', tradeCount ? plural(tradeCount, 'Depot-Eintrag', 'Depot-Einträge') : ''].filter(Boolean).join(', ')} gelöscht.`
            : 'Das Konto wird entfernt.',
          confirmText: 'Löschen',
          danger: true
        });
        if (!ok) return;
        const remTx = store.removeMany('transactions', store.where('transactions', (t) => t.accountId === id).map((t) => t.id));
        const remTrades = store.removeMany('finTrades', store.where('finTrades', (t) => t.accountId === id).map((t) => t.id));
        const remSnaps = store.removeMany('finSnapshots', store.where('finSnapshots', (s) => s.accountId === id).map((s) => s.id));
        const remAcc = store.remove('finAccounts', id);
        st.detail = null;
        st.tab = 'accounts';
        if (st.facc === id) st.facc = '';
        render();
        scrollTop(0);
        toast('Konto gelöscht', {
          actionText: 'Rückgängig',
          onAction: () => {
            if (remAcc) store.restore('finAccounts', remAcc);
            if (remTx.length) store.restoreMany('transactions', remTx);
            if (remSnaps.length) store.restoreMany('finSnapshots', remSnaps);
            if (remTrades.length) store.restoreMany('finTrades', remTrades);
          }
        });
      }
    };

    const editRule = async (id) => {
      const r = store.get('finRules', id);
      if (!r) return;
      const choice = await actionSheet({
        title: `Regel „${r.match}“`,
        actions: [
          { label: 'Kategorie ändern', value: 'cat', icon: ic('tag', 18) },
          { label: 'Regel löschen', value: 'delete', icon: ic('trash', 18), danger: true }
        ]
      });
      if (choice === 'cat') {
        const picked = await pickCategory(r.category, isIncomeCategory(r.category) ? 'in' : 'out');
        if (picked && picked !== r.category) {
          store.update('finRules', id, { category: picked });
          toast('Regel geändert');
        }
      } else if (choice === 'delete') {
        const removed = store.remove('finRules', id);
        if (removed) toast('Regel gelöscht', { actionText: 'Rückgängig', onAction: () => store.restore('finRules', removed) });
      }
    };

    const delSnapshot = (id) => {
      const removed = store.remove('finSnapshots', id);
      if (removed) toast('Eintrag gelöscht', { actionText: 'Rückgängig', onAction: () => store.restore('finSnapshots', removed) });
    };

    /* ---------- Events ---------- */
    const onAction = async (e, el) => {
      const act = el.dataset.act;
      switch (act) {
        case 'tab':
          if (st.tab !== el.dataset.v || st.detail) {
            st.tab = el.dataset.v;
            st.detail = null;
            haptic();
            render();
            scrollTop(0);
          }
          break;
        case 'month-prev':
          st.month = addMonths(st.month, -1);
          render();
          break;
        case 'month-next':
          st.month = addMonths(st.month, 1);
          render();
          break;
        case 'month-today':
          if (st.month !== startOfMonth(today)) { st.month = startOfMonth(today); render(); }
          break;
        case 'pick-month':
          if (el.dataset.month && isValidISO(el.dataset.month)) { st.month = el.dataset.month; haptic(); render(); }
          break;
        case 'range':
          st.range = el.dataset.v === '12' ? 12 : 6;
          render();
          break;
        case 'open-cat':
          if (el.dataset.cat) openDetail({ type: 'category', id: el.dataset.cat });
          break;
        case 'open-account':
          openDetail({ type: 'account', id: el.dataset.id });
          break;
        case 'recurring':
          openDetail({ type: 'recurring' });
          break;
        case 'fixed':
          openDetail({ type: 'fixed' });
          break;
        case 'flow':
          openDetail({ type: 'flow', id: el.dataset.v });
          break;
        case 'rent':
          openDetail({ type: 'rent' });
          break;
        case 'rent-setup':
          openRentSheet(data);
          break;
        case 'rent-hide':
          store.setSetting('finRentHide', true);
          toast('Du findest die WG-Miete unter „Konten“.');
          break;
        case 'shift':
          openShiftSheet(data);
          break;
        case 'open-fixed':
          openFixed(el.dataset.key);
          break;
        case 'ask':
          openAskSheet();
          break;
        case 'rules':
          openDetail({ type: 'rules' });
          break;
        case 'budgets':
          openDetail({ type: 'budgets' });
          break;
        case 'back':
          goBack();
          break;
        case 'open-rec':
          openRecurring(el.dataset.key);
          break;
        case 'unignore': {
          const prev = Array.isArray(data.settings.finRecurringIgnore) ? data.settings.finRecurringIgnore : [];
          store.setSetting('finRecurringIgnore', prev.filter((k) => k !== el.dataset.key));
          break;
        }
        case 'merchant':
          st.detail = null;
          st.tab = 'transactions';
          st.q = el.dataset.q || '';
          st.ftype = 'all';
          st.facc = '';
          st.fcat = '';
          st.limit = PAGE;
          render();
          scrollTop(0);
          break;
        case 'acc-all':
          st.detail = null;
          st.tab = 'transactions';
          st.facc = el.dataset.id || '';
          st.q = '';
          st.fcat = '';
          st.ftype = 'all';
          st.limit = PAGE;
          render();
          scrollTop(0);
          break;
        case 'import':
          startImport();
          break;
        case 'import-into':
          startImport(el.dataset.id || '');
          break;
        case 'add-tx': {
          const preset = {};
          if (st.detail && st.detail.type === 'account') preset.accountId = st.detail.id;
          if (st.tab === 'transactions' && st.facc && st.facc !== '__none__') preset.accountId = st.facc;
          openTxSheet(null, preset);
          break;
        }
        case 'edit-tx': {
          const t = store.get('transactions', el.dataset.id);
          if (t) openTxSheet(t);
          break;
        }
        case 'add-account':
          await openAccountSheet(null);
          break;
        case 'account-menu':
          accountMenu(el.dataset.id);
          break;
        case 'add-snapshot': {
          const a = data.accById.get(el.dataset.id);
          if (a) openSnapshotSheet(a, data);
          break;
        }
        case 'del-snapshot':
          delSnapshot(el.dataset.id);
          break;
        case 'add-budget':
          openBudgetSheet(null, el.dataset.cat || (st.detail && st.detail.type === 'category' ? st.detail.id : ''));
          break;
        case 'edit-budget': {
          const b = store.get('finBudgets', el.dataset.id);
          if (b) openBudgetSheet(b);
          break;
        }
        case 'edit-rule':
          editRule(el.dataset.id);
          break;
        case 'toggle-archived':
          st.showArchived = !st.showArchived;
          render();
          break;
        case 'ftype':
          st.ftype = el.dataset.v || 'all';
          st.limit = PAGE;
          root.querySelectorAll('[data-act="ftype"]').forEach((b) => b.classList.toggle('active', b === el));
          updateTxList();
          break;
        case 'clear-q': {
          st.q = '';
          st.limit = PAGE;
          const input = root.querySelector('[data-filter="q"]');
          if (input) { input.value = ''; input.blur(); }
          updateTxList();
          break;
        }
        case 'more':
          st.limit += PAGE * 2;
          updateTxList();
          break;
        default:
          break;
      }
    };

    const offClick = on(root, 'click', '[data-act]', (e, el) => {
      if (el.disabled) return;
      onAction(e, el);
    });

    const onInput = (e) => {
      const t = e.target;
      if (!(t instanceof Element) || t.dataset.filter !== 'q') return;
      st.q = t.value;
      st.limit = PAGE;
      debouncedList();
    };
    const onChange = (e) => {
      const t = e.target;
      if (!(t instanceof Element)) return;
      const f = t.dataset.filter;
      if (f === 'facc' || f === 'fcat') {
        st[f] = t.value;
        st.limit = PAGE;
        updateTxList();
      }
    };
    const onKey = (e) => {
      const t = e.target;
      if (e.key === 'Enter' && t instanceof HTMLInputElement && t.dataset.filter === 'q') {
        e.preventDefault();
        debouncedList.flush();
        t.blur();
      }
    };
    root.addEventListener('input', onInput);
    root.addEventListener('change', onChange);
    root.addEventListener('keydown', onKey);

    const unsubs = COLLS.map((c) => store.subscribe(c, schedule));

    repairImports();
    render();
    if (getParam(params, 'import') === '1') startImport();

    return () => {
      alive = false;
      if (depot) depot();
      if (frame) cancelAnimationFrame(frame);
      debouncedList.cancel();
      unsubs.forEach((u) => u());
      offClick();
      root.removeEventListener('input', onInput);
      root.removeEventListener('change', onChange);
      root.removeEventListener('keydown', onKey);
    };
  }
};
