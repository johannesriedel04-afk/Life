// Depot in den Finanzen: Bestand aus dem Trade-Republic-Export (finTrades), Live-Kurse nach Zustimmung (quotes.js).
// mountDepot(root, { onImport }) → Aufräumfunktion. Kurse werden jede Minute geholt, solange das Depot sichtbar ist.

import { store } from '../core/store.js';
import { esc, on, openSheet, toast, haptic } from '../core/ui.js';
import { icon } from '../core/icons.js';
import { bars, donut, line } from '../core/charts.js';
import { todayISO, addMonths, startOfMonth, fmtDate, MONTHS_SHORT, isoFromTs } from '../core/date.js';
import { portfolio } from '../services/traderepublic.js';
import { fetchQuotes } from '../services/quotes.js';

const REFRESH = 60000;
const PALETTE = ['#5e9eff', '#30d158', '#ff9f0a', '#bf5af2', '#ff6482', '#64d2ff', '#ffd60a', '#66d4cf', '#ff8f5c', '#a3a9ff', '#8fd14f', '#d98fff'];
const ASSETS = { stock: 'Aktien', fund: 'ETFs & Fonds', crypto: 'Krypto', bond: 'Anleihen', derivative: 'Derivate', other: 'Sonstiges' };
const EUR = new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' });
const PCT = new Intl.NumberFormat('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const SHARES = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 6 });

const r2 = (n) => Math.round(n * 100) / 100;
const eur = (n, sign = false) => `${n <= -0.005 ? '−' : sign && n >= 0.005 ? '+' : ''}${EUR.format(Math.abs(n))}`;
const pct = (n) => `${n < 0 ? '−' : '+'}${PCT.format(Math.abs(n))}\u00a0%`;
const tone = (n) => (n > 0.004 ? 'pos' : n < -0.004 ? 'neg' : '');
const ic = (name, size = 18) => icon(name, { size });

/** Bestand mit Kursen: live = heute geholt. Sonst zählt der letzte bekannte Kurs (known = Zeitpunkt), sonst der letzte Kaufkurs. */
function valued(trades, quotes) {
  const pf = portfolio(trades);
  const positions = pf.positions.map((p) => {
    const q = quotes.get(p.isin);
    const price = q ? q.price : p.lastPrice || p.avg;
    const value = p.shares * price;
    const live = Boolean(q) && isoFromTs(q.at) === todayISO();
    const prev = live && q.prev ? q.prev : null;
    return { ...p, price, live, known: q ? q.at : 0, value, gain: value - p.cost, day: prev ? p.shares * (price - prev) : null, dayPct: prev ? (price / prev - 1) * 100 : null };
  }).sort((a, b) => b.value - a.value).map((p, i) => ({ ...p, color: PALETTE[i % PALETTE.length] }));
  const value = positions.reduce((s, p) => s + p.value, 0);
  const day = positions.some((p) => p.day !== null) ? positions.reduce((s, p) => s + (p.day || 0), 0) : null;
  return { ...pf, positions, value, gain: value - pf.invested, day };
}

function months12(today) {
  return Array.from({ length: 12 }, (_, i) => addMonths(startOfMonth(today), i - 11).slice(0, 7));
}

const quoteMap = () => new Map(store.all('finQuotes').map((q) => [q.isin, q]));
const allTrades = () => store.all('finTrades');

/**
 * Tageswert merken: So entsteht der Verlauf, und das Vermögen unter „Konten“ stimmt auch ohne Netz.
 * Einen von Hand eingetragenen Stand lässt das in Ruhe. → undo()
 */
export function rememberDepot() {
  const trades = allTrades();
  if (!trades.length) return () => {};
  const d = valued(trades, quoteMap());
  const accountId = trades[0].accountId;
  const same = store.where('finSnapshots', (s) => s.accountId === accountId && s.date === todayISO())[0];
  if (same && !same.auto) return () => {};
  const rec = { accountId, date: todayISO(), value: r2(d.value), invested: d.invested, auto: true };
  if (same) {
    store.update('finSnapshots', same.id, rec);
    return () => store.restore('finSnapshots', same);
  }
  const added = store.add('finSnapshots', rec);
  return () => store.remove('finSnapshots', added.id);
}

export function mountDepot(root, { onImport } = {}) {
  let alive = true;
  let busy = false;
  let failed = false;
  let timer = 0;
  let shown = '';

  function html() {
    const trades = allTrades();
    if (!trades.length) {
      return `
        <div class="fin-intro">
          <div class="fin-intro-art" aria-hidden="true"><span class="fin-intro-ring">${ic('trending-up', 30)}</span></div>
          <h2 class="fin-intro-title">Dein Depot</h2>
          <p class="fin-intro-text">Lade deine Transaktionen aus Trade Republic. Die App rechnet daraus deinen Bestand, Gewinn und Dividenden aus und holt auf Wunsch Live-Kurse.</p>
          <ol class="fin-steps">
            <li><span class="fin-step-n">1</span><span><b>Trade Republic öffnen</b> – Profil → Kontoauszüge → Transaktionsexport.</span></li>
            <li><span class="fin-step-n">2</span><span><b>Alle Transaktionen</b> wählen und die CSV-Datei sichern.</span></li>
            <li><span class="fin-step-n">3</span><span><b>Hier importieren.</b> Nach neuen Käufen einfach wiederholen, doppelt wird nichts.</span></li>
          </ol>
          <button type="button" class="btn primary block" data-dep="import">${ic('upload')} Export importieren</button>
        </div>`;
    }
    const today = todayISO();
    const quotes = quoteMap();
    const d = valued(trades, quotes);
    const liveOn = store.settings().finLive === true;
    const newest = Math.max(0, ...d.positions.map((p) => p.known));
    const missing = d.positions.filter((p) => !p.live);
    const gainPct = d.invested > 0 ? (d.gain / d.invested) * 100 : null;
    const dayPct = d.day !== null && d.value - d.day > 0 ? (d.day / (d.value - d.day)) * 100 : null;
    const stamp = newest ? `${isoFromTs(newest) === today ? '' : `${fmtDate(isoFromTs(newest), 'short')}, `}${new Date(newest).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })} Uhr` : '';

    const kinds = new Map();
    d.positions.forEach((p) => kinds.set(p.asset, (kinds.get(p.asset) || 0) + p.value));
    const depotIds = new Set(trades.map((t) => t.accountId));
    const hist = store.where('finSnapshots', (s) => depotIds.has(s.accountId)).sort((a, b) => (a.date < b.date ? -1 : 1)).slice(-60);
    const m12 = months12(today);
    const bought = new Map();
    trades.forEach((t) => { if (t.kind === 'buy') bought.set(t.date.slice(0, 7), (bought.get(t.date.slice(0, 7)) || 0) + t.amount); });
    const monthBars = (map, color) => bars({ data: m12.map((m) => ({ label: MONTHS_SHORT[Number(m.slice(5)) - 1].replace('.', '').slice(0, 1), value: r2(map.get(m) || 0) })), height: 110, color, format: (v) => eur(v) });

    return `
      <div class="card fin-hero">
        <div class="fin-hero-label">Depotwert</div>
        <div class="fin-hero-value num">${esc(eur(d.value))}</div>
        <div class="fin-tiles">
          <div class="fin-tile"><span class="fin-tile-l">Gewinn gesamt</span><span class="fin-tile-v num ${tone(d.gain)}">${esc(eur(d.gain, true))}</span>${gainPct === null ? '' : `<span class="fin-tile-a num">${esc(pct(gainPct))}</span>`}</div>
          <div class="fin-tile"><span class="fin-tile-l">Zum Vortag</span><span class="fin-tile-v num ${d.day === null ? '' : tone(d.day)}">${d.day === null ? '–' : esc(eur(d.day, true))}</span>${dayPct === null ? '' : `<span class="fin-tile-a num">${esc(pct(dayPct))}</span>`}</div>
        </div>
        ${liveOn ? `
          <div class="fin-live">
            <span>${failed && !newest ? 'Kurse sind gerade nicht erreichbar.' : `<i class="fin-live-dot${failed ? ' off' : ''}"></i>${failed ? 'Letzter Stand' : 'Abgerufen um'} ${esc(stamp)}`}</span>
            <button type="button" class="icon-btn sm plain" data-dep="refresh" aria-label="Kurse neu laden">${ic('refresh')}</button>
          </div>` : ''}
      </div>
      ${liveOn ? '' : `
        <div class="card pad fin-livecard">
          <b>Live-Kurse einschalten?</b>
          <p class="fin-note">Dafür fragt die App bei Tradegate (Aktien, ETFs) und CoinGecko (Krypto) die Kurse ab. Die beiden erfahren dabei, um welche Wertpapiere es geht und deine Internet-Adresse, aber nicht, wie viel du davon hast oder wer du bist. Bis dahin rechnet die App mit den Kursen deiner letzten Käufe.</p>
          <button type="button" class="btn primary block" data-dep="live-on">${ic('zap')} Einschalten</button>
        </div>`}
      <section class="section">
        <div class="section-head"><h2 class="section-title">Aufteilung</h2></div>
        <div class="card pad fin-donut-card">
          ${donut({ data: d.positions.map((p) => ({ label: p.name, value: r2(p.value), color: p.color })), size: 176 })}
          <div class="fin-legend">${[...kinds.entries()].sort((a, b) => b[1] - a[1]).map(([k, v]) => `<span>${esc(ASSETS[k] || ASSETS.other)} <b class="num">${Math.round((v / (d.value || 1)) * 100)}\u00a0%</b></span>`).join('')}</div>
        </div>
      </section>
      <section class="section">
        <div class="section-head"><h2 class="section-title">Positionen</h2><span class="fin-head-note">${d.positions.length}</span></div>
        <div class="list">${d.positions.map((p) => `
          <button type="button" class="list-item fin-pos" data-dep="pos" data-isin="${esc(p.isin)}">
            <i class="fin-pos-c" style="background:${p.color}"></i>
            <span class="li-main"><span class="li-title">${esc(p.name)}</span><span class="li-sub num">${esc(`${SHARES.format(p.shares)} × ${eur(p.price)}`)}${p.live ? (p.dayPct === null ? '' : ` · <span class="fin-${tone(p.dayPct)}">${esc(pct(p.dayPct))}</span>`) : p.known ? ` · Stand ${esc(fmtDate(isoFromTs(p.known), 'short'))}` : liveOn ? ' · kein Live-Kurs' : ''}</span></span>
            <span class="li-end fin-pos-v"><b class="num">${esc(eur(p.value))}</b><span class="num fin-${tone(p.gain)}">${esc(eur(p.gain, true))}</span></span>
          </button>`).join('')}</div>
        ${liveOn && missing.length ? `<p class="fin-note">${esc(`Für ${missing.length === 1 ? `„${missing[0].name}“` : `${missing.length} Positionen`} kam heute kein Live-Kurs. Dort zählt der letzte bekannte Kurs oder dein letzter Kaufkurs.`)}</p>` : ''}
      </section>
      ${hist.length > 1 ? `
        <section class="section">
          <div class="section-head"><h2 class="section-title">Wertverlauf</h2></div>
          <div class="card pad">${line({ data: hist.map((s) => ({ label: fmtDate(s.date, 'short'), value: Number(s.value) })), unit: '€', height: 140, color: '#5e9eff', showDots: hist.length < 15 })}</div>
        </section>` : ''}
      <section class="section">
        <div class="section-head"><h2 class="section-title">Dividenden</h2><span class="fin-head-note num">${esc(eur(d.dividends))} gesamt</span></div>
        <div class="card pad">${m12.some((m) => d.byMonth.get(m)) ? monthBars(d.byMonth, '#30d158') : '<p class="fin-note">In den letzten 12 Monaten gab es keine.</p>'}</div>
      </section>
      <section class="section">
        <div class="section-head"><h2 class="section-title">Gekauft pro Monat</h2></div>
        <div class="card pad">${m12.some((m) => bought.get(m)) ? monthBars(bought, '#66d4cf') : '<p class="fin-note">In den letzten 12 Monaten hast du nichts gekauft.</p>'}</div>
      </section>
      <section class="section">
        <div class="list">
          <div class="list-item"><span class="li-main"><span class="li-title">Investiert</span><span class="li-sub">Kaufpreis der jetzigen Positionen</span></span><span class="li-end num">${esc(eur(d.invested))}</span></div>
          <div class="list-item"><span class="li-main"><span class="li-title">Durch Verkäufe verdient</span><span class="li-sub">Vor Steuern</span></span><span class="li-end num ${d.realized < 0 ? 'fin-neg' : ''}">${esc(eur(d.realized, true))}</span></div>
          <div class="list-item"><span class="li-main"><span class="li-title">Gebühren</span></span><span class="li-end num">${esc(eur(d.fees))}</span></div>
        </div>
        <button type="button" class="btn block mt-3" data-dep="import">${ic('upload')} Neuen Export importieren</button>
        ${liveOn ? '<button type="button" class="btn ghost block mt-2" data-dep="live-off">Live-Kurse ausschalten</button>' : ''}
        <p class="fin-note">Kurse ohne Gewähr. Trade Republic handelt an einer anderen Börse, deshalb sind kleine Abweichungen normal. Aktiensplits stehen nicht immer im Export.</p>
      </section>`;
  }

  function draw() {
    if (!alive) return;
    const next = html();
    if (next === shown) return;   // nichts Neues: Fokus und Vorlesen nicht stören
    shown = next;
    const y = window.scrollY;
    const f = document.activeElement && root.contains(document.activeElement) ? document.activeElement.closest('[data-dep]') : null;
    const again = f && { dep: f.dataset.dep, isin: f.dataset.isin || '' };
    root.innerHTML = next;
    if (again) {
      const el = [...root.querySelectorAll('[data-dep]')].find((x) => x.dataset.dep === again.dep && (x.dataset.isin || '') === again.isin);
      if (el) el.focus({ preventScroll: true });
    }
    if (Math.abs(window.scrollY - y) > 1) window.scrollTo(0, y);
  }

  async function refresh() {
    if (busy || !alive || store.settings().finLive !== true || document.visibilityState === 'hidden') return;
    const pos = portfolio(allTrades()).positions;
    if (!pos.length) return;
    busy = true;
    const line_ = root.querySelector('.fin-live > span');
    if (line_) line_.innerHTML = '<span class="spinner"></span>Kurse werden geholt …';
    shown = '';
    const got = await fetchQuotes(pos.map((p) => ({ isin: p.isin, asset: p.asset })));
    busy = false;
    const isins = Object.keys(got);
    failed = !isins.length;
    if (isins.length && store.settings().finLive === true) {
      const known = new Map(store.all('finQuotes').map((q) => [q.isin, q.id]));
      store.updateMany('finQuotes', isins.filter((i) => known.has(i)).map((i) => ({ id: known.get(i), ...got[i] })));
      const fresh = isins.filter((i) => !known.has(i)).map((i) => ({ isin: i, ...got[i] }));
      if (fresh.length) store.addMany('finQuotes', fresh);
      rememberDepot();
    }
    draw();
  }

  function openPosition(isin) {
    const trades = allTrades().filter((t) => t.isin === isin).sort((a, b) => (a.at < b.at ? 1 : -1));
    const p = valued(allTrades(), quoteMap()).positions.find((x) => x.isin === isin);
    if (!p) return;
    const kind = { buy: 'Kauf', sell: 'Verkauf', dividend: 'Dividende' };
    const row = (l, v, cls = '') => `<div class="list-item"><span class="li-main"><span class="li-title">${l}</span></span><span class="li-end num ${cls}">${esc(v)}</span></div>`;
    openSheet({
      title: p.name,
      className: 'v-finance fin-sheet',
      body: `
        <div class="fin-rec-detail"><div class="fin-rec-big num">${esc(eur(p.value))}</div><div class="fin-rec-sub num">${esc(`${eur(p.gain, true)}${p.cost > 0 ? ` · ${pct((p.gain / p.cost) * 100)}` : ''}`)}</div></div>
        <div class="list mt-3">
          ${row('Stück', SHARES.format(p.shares))}
          ${row(p.live ? 'Kurs' : p.known ? `Kurs vom ${esc(fmtDate(isoFromTs(p.known), 'short'))}` : 'Letzter Kaufkurs', eur(p.price))}
          ${row('Kaufkurs im Schnitt', eur(p.avg))}
          ${p.dividends ? row('Dividenden', eur(p.dividends)) : ''}
          ${row(p.asset === 'crypto' ? 'Kürzel' : 'ISIN', p.isin)}
        </div>
        <div class="fin-imp-head mt-3">Verlauf</div>
        <div class="list">${trades.slice(0, 60).map((t) => `
          <div class="list-item"><span class="li-main"><span class="li-title">${kind[t.kind] || ''}</span><span class="li-sub num">${esc(fmtDate(t.date, 'numeric'))}${t.kind === 'dividend' ? '' : esc(` · ${SHARES.format(t.shares)} × ${eur(t.price)}`)}</span></span><span class="li-end num">${esc(eur(t.net, true))}</span></div>`).join('')}</div>`
    });
  }

  const off = on(root, 'click', '[data-dep]', (e, el) => {
    const act = el.dataset.dep;
    if (act === 'import') onImport && onImport();
    else if (act === 'pos') openPosition(el.dataset.isin);
    else if (act === 'refresh') { haptic(); refresh(); }
    else if (act === 'live-on') { haptic(); store.setSetting('finLive', true); draw(); refresh(); }
    else if (act === 'live-off') {
      store.setSetting('finLive', false);
      draw();
      toast('Live-Kurse sind aus. Es zählt der letzte geholte Stand.');
    }
  });
  const unsub = store.subscribe('finTrades', () => { draw(); refresh(); });
  const onVisible = () => { if (document.visibilityState === 'visible') refresh(); };
  document.addEventListener('visibilitychange', onVisible);
  timer = setInterval(refresh, REFRESH);
  draw();
  refresh();

  return () => {
    alive = false;
    clearInterval(timer);
    document.removeEventListener('visibilitychange', onVisible);
    unsub();
    off();
  };
}

export default mountDepot;
