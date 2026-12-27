// Umsatz-PDF der Sparkasse („Umsätze - …“ aus dem Online-Banking) → Buchungen. Rein lokal.
//   parseBankPdf(rows von extractPdfRows) → { label, bank, txs, balance, count, balanced } | null (unbekannter Aufbau)
// Aufbau: links Empfänger (größere Schrift), darunter Verwendungszweck; rechts Buchung, Wertstellung, Betrag.
// Oben und unten steht je ein Kontostand: Differenz = Summe der Buchungen, damit prüft sich das Einlesen selbst.

import { parseAmount, parseDate, realMerchant, txBaseHash } from './csvimport.js';

const AMOUNT_RE = /(-?\d{1,3}(?:\.\d{3})*,\d{2})\s*(?:EUR|€)/;
const DATE_RE = /^\s*(\d{2}\.\d{2}\.\d{2,4})/;

const clean = (s) => String(s || '').normalize('NFKC').replace(/\s+/g, ' ').trim();
const cents = (n) => Math.round(n * 100);

function joinRuns(runs) {
  let out = '';
  let end = null;
  runs.forEach((r) => {
    if (end !== null && r.x - end > r.size * 0.18 && !/\s$/.test(out)) out += ' ';
    out += r.text;
    end = r.end;
  });
  return clean(out);
}

export function parseBankPdf(pages) {
  const all = pages.flat().map((r) => joinRuns(r.runs)).join('\n');
  if (!/sparkasse/i.test(all)) return null;
  const found = [];
  const balances = [];
  let count = 0;
  let col = null;      // linker Rand der Spalte „Buchung“
  for (const rows of pages) {
    let started = false;
    let cur = null;
    let lastY = null;
    const flush = () => {
      if (cur && cur.amount !== null) found.push(cur);
      cur = null;
    };
    for (const row of rows) {
      const line = joinRuns(row.runs);
      const bal = /Kontostand am\s*(\d{2}\.\d{2}\.\d{2,4})\s*:?\s*(-?[\d.]+,\d{2})/i.exec(line);
      if (bal) {
        flush();
        started = false;
        balances.push({ date: parseDate(bal[1]), value: parseAmount(bal[2], 'comma') });
        continue;
      }
      const n = /Ums(?:ä|a)tze\s*:?\s*(\d+)$/i.exec(line);
      if (n && !started) count = Number(n[1]);
      if (/^Buchung(?:stag)?\s+(?:Wertstellung|Valuta)/i.test(line)) {   // Tabellenkopf, auf jeder Seite
        flush();
        col = row.runs[0].x - 3;
        started = true;
        continue;
      }
      if (!started || col === null) continue;
      if (/^Seite \d+ von \d+$/i.test(line)) { flush(); continue; }
      const left = row.runs.filter((r) => r.x < col);
      const right = row.runs.filter((r) => r.x >= col);
      const text = joinRuns(left);
      const size = left.length ? Math.max(...left.map((r) => r.size)) : 0;
      const rightText = joinRuns(right);
      const amount = AMOUNT_RE.exec(rightText);
      const date = DATE_RE.exec(rightText);
      const isPayee = Boolean(text) && size > 8.2;
      const apart = lastY !== null && lastY - row.y > 18;   // Zeilen einer Buchung liegen höchstens 10 Punkte auseinander
      lastY = row.y;
      // Neuer Block: Abstand, oder Empfängerzeile, sobald der laufende schon Betrag oder Zweck hat
      if (!cur || (apart && cur.amount !== null) || (isPayee && (cur.amount !== null || cur.purpose.length)) || (amount && cur.amount !== null)) {
        flush();
        cur = { payee: [], purpose: [], date: '', amount: null };
      }
      if (text) (isPayee ? cur.payee : cur.purpose).push(text);
      if (amount && date) {
        cur.date = parseDate(date[1]);
        cur.amount = parseAmount(amount[1], 'comma');
      }
    }
    flush();
  }
  if (!found.length) return null;

  const seen = new Map();
  const txs = found.filter((t) => t.date && t.amount).map((t) => {
    const purpose = clean(t.purpose.join(' ')).slice(0, 300);
    const tx = { date: t.date, amount: t.amount, payee: realMerchant(clean(t.payee.join(' ')) || purpose, purpose).slice(0, 120), purpose, category: '', accountId: '', hash: '' };
    const base = txBaseHash(tx);
    const n = (seen.get(base) || 0) + 1;
    seen.set(base, n);
    tx.hash = n === 1 ? base : `${base}#${n}`;
    return tx;
  });

  // Welcher der beiden Kontostände ist der neue? Der spätere; am selben Tag entscheidet die Rechnung.
  let balance = null;
  let balanced = null;
  if (balances.length >= 2) {
    const [a, b] = [balances[0], balances[balances.length - 1]];
    const sum = txs.reduce((s, t) => s + cents(t.amount), 0);
    const aIsEnd = cents(a.value) - cents(b.value) === sum;
    const bIsEnd = cents(b.value) - cents(a.value) === sum;
    balanced = aIsEnd || bIsEnd;
    balance = a.date !== b.date ? (a.date > b.date ? a : b) : (bIsEnd ? b : a);
  } else if (balances.length) {
    balance = balances[0];
  }
  return { label: 'Sparkasse (PDF)', bank: 'sparkasse-pdf', txs, balance, count, read: found.length, balanced };
}

export default parseBankPdf;
