// Transaktionsexport von Trade Republic (CSV, seit April 2026: Profil → Kontoauszüge → Transaktionsexport). Rein lokal.
//   isTradeRepublic(rows)     → Boolean
//   parseTradeRepublic(rows)  → { txs, trades }   txs = Verrechnungskonto (auch Karte), trades = Depot
//   portfolio(trades)         → Bestände, realisierte Gewinne, Dividenden, Gebühren
// Der Kontostand ergibt sich aus der Summe aller Buchungen, weil der Export bei null beginnt.

import { normText } from './csvimport.js';

const num = (v) => {
  const n = Number(String(v ?? '').trim());
  return Number.isFinite(n) ? n : 0;
};
const r2 = (n) => Math.round(n * 100) / 100;

const NEEDED = ['date', 'type', 'asset_class', 'symbol', 'shares', 'amount', 'transaction_id'];

export function isTradeRepublic(rows) {
  const head = (Array.isArray(rows) && rows[0] ? rows[0] : []).map((h) => String(h).trim().toLowerCase());
  return NEEDED.every((k) => head.includes(k));
}

const ASSET = { STOCK: 'stock', FUND: 'fund', CRYPTO: 'crypto', BOND: 'bond', DERIVATIVE: 'derivative' };

export function parseTradeRepublic(rows) {
  const head = rows[0].map((h) => String(h).trim().toLowerCase());
  const list = rows.slice(1).filter((r) => r.length >= head.length - 1).map((r) => Object.fromEntries(head.map((h, i) => [h, String(r[i] ?? '').trim()])));
  // Einzahlungen kommen vom eigenen Konto: Wer dort als Absender steht, bin ich selbst.
  const me = new Set(list.filter((x) => /INBOUND/.test(x.type)).map((x) => normText(x.counterparty_name || x.name)).filter(Boolean));
  const txs = [];
  const trades = [];
  list.forEach((x) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(x.date) || !x.transaction_id) return;
    if (x.currency && x.currency !== 'EUR') return;
    const type = x.type.toUpperCase();
    const amount = num(x.amount);
    const fee = num(x.fee);
    const tax = num(x.tax);
    const net = r2(amount + fee + tax);
    const shares = num(x.shares);
    const hash = `tr-${x.transaction_id}`;
    const dividend = type === 'DIVIDEND';
    const moves = Boolean(x.symbol) && shares !== 0 && !dividend;

    if (x.symbol && (moves || dividend)) {
      trades.push({
        date: x.date, at: x.datetime || x.date, hash,
        kind: dividend ? 'dividend' : shares < 0 || type === 'SELL' ? 'sell' : 'buy',
        isin: x.symbol, name: x.name || x.symbol, asset: ASSET[x.asset_class] || 'other',
        shares: Math.abs(shares), price: num(x.price) || (shares ? Math.abs(amount / shares) : 0),
        amount: Math.abs(amount), fee: Math.abs(fee), tax: -tax, net
      });
    }
    if (!net) return;
    let category = '';
    let payee = x.counterparty_name || x.name || x.description;
    if (moves) {
      category = 'savings';
      payee = `${net < 0 ? 'Kauf' : 'Verkauf'} ${x.name || x.symbol}`;
    } else if (dividend) {
      category = 'interest';
      payee = `Dividende ${x.name || x.symbol}`;
    } else if (/INTEREST/.test(type)) {
      category = 'interest';
      payee = 'Zinsen Trade Republic';
    } else if (/TAX/.test(type)) {
      category = net > 0 ? 'refund' : 'fees';
      payee = 'Steuerausgleich Trade Republic';
    } else if (/TRANSFER|CUSTOMER/.test(type)) {
      if (net > 0 || me.has(normText(x.counterparty_name || x.name))) category = 'transfer';
    }
    const purpose = [x.payment_reference, payee === x.description || category === 'interest' ? '' : x.description].filter(Boolean).join(' ').slice(0, 200);
    txs.push({ date: x.date, amount: net, payee: String(payee || 'Trade Republic').slice(0, 120), purpose, category, accountId: '', hash, ...(x.mcc_code ? { mcc: x.mcc_code } : {}) });
  });
  return { txs, trades };
}

/**
 * Bestände aus den Käufen und Verkäufen (Durchschnittspreis ohne Gebühren, wie in der Trade-Republic-App).
 * → { positions: [{ isin, name, asset, shares, cost, avg, lastPrice, dividends }], realized, dividends, fees, invested, byMonth: Map(YYYY-MM → Dividenden) }
 */
export function portfolio(trades) {
  const map = new Map();
  let realized = 0;
  let dividends = 0;
  let fees = 0;
  const byMonth = new Map();
  trades.slice().sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0)).forEach((t) => {
    if (!map.has(t.isin)) map.set(t.isin, { isin: t.isin, name: t.name, asset: t.asset, shares: 0, cost: 0, lastPrice: 0, dividends: 0 });
    const p = map.get(t.isin);
    p.name = t.name || p.name;
    fees += t.fee || 0;
    if (t.kind === 'dividend') {
      p.dividends += t.net;
      dividends += t.net;
      const m = t.date.slice(0, 7);
      byMonth.set(m, (byMonth.get(m) || 0) + t.net);
      return;
    }
    if (t.price > 0) p.lastPrice = t.price;
    if (t.kind === 'buy') {
      p.shares += t.shares;
      p.cost += t.amount;
      return;
    }
    const part = p.shares > 0 ? Math.min(1, t.shares / p.shares) : 1;
    realized += t.amount - p.cost * part;
    p.cost -= p.cost * part;
    p.shares -= t.shares;
    if (p.shares < 1e-7) { p.shares = 0; p.cost = 0; }
  });
  const positions = [...map.values()].filter((p) => p.shares > 0).map((p) => ({ ...p, avg: p.cost / p.shares }));
  return { positions, realized: r2(realized), dividends: r2(dividends), fees: r2(fees), invested: r2(positions.reduce((s, p) => s + p.cost, 0)), byMonth };
}
