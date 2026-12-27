// Live-Kurse direkt aus dem Browser, ohne Anmeldung: Aktien und ETFs von Tradegate (ISIN), Krypto von CoinGecko.
// Gesendet wird nur, WELCHES Wertpapier gefragt ist, nie Stückzahl, Wert oder Name.
// Beide Dienste sind frei erreichbar, aber ohne Zusage: Fällt einer aus, gilt der zuletzt geholte Kurs.
//   fetchQuotes([{ isin, asset }]) → { isin: { price, prev, at, src } }  (nur gefundene)

const TIMEOUT = 10000;
const PARALLEL = 3;

const COINS = {
  BTC: 'bitcoin', ETH: 'ethereum', SOL: 'solana', XRP: 'ripple', ADA: 'cardano', DOGE: 'dogecoin', DOT: 'polkadot', LTC: 'litecoin',
  LINK: 'chainlink', AVAX: 'avalanche-2', SHIB: 'shiba-inu', UNI: 'uniswap', ATOM: 'cosmos', XLM: 'stellar', TRX: 'tron', BCH: 'bitcoin-cash',
  ETC: 'ethereum-classic', ALGO: 'algorand', AAVE: 'aave', NEAR: 'near', POL: 'polygon-ecosystem-token', MATIC: 'polygon-ecosystem-token',
  XTZ: 'tezos', EOS: 'eos', FIL: 'filecoin', PEPE: 'pepe', SUI: 'sui', APT: 'aptos', ARB: 'arbitrum', OP: 'optimism', BNB: 'binancecoin'
};

const toNum = (v) => {
  const n = typeof v === 'number' ? v : Number(String(v ?? '').replace(/\s/g, '').replace(/\.(?=\d{3}(?:\D|$))/g, (m, i, s) => (s.includes(',') ? '' : m)).replace(',', '.'));
  return Number.isFinite(n) && n > 0 ? n : null;
};

async function getJson(url) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT);
  try {
    const res = await fetch(url, { signal: ctl.signal, credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store' });
    if (!res.ok) return null;
    return await res.json();
  } catch (e) {
    return null;   // offline, blockiert oder keine JSON-Antwort
  } finally {
    clearTimeout(timer);
  }
}

async function tradegate(isin) {
  const d = await getJson(`https://www.tradegatebsx.com/refresh.php?isin=${encodeURIComponent(isin)}`);
  if (!d) return null;
  const bid = toNum(d.bid);
  const ask = toNum(d.ask);
  const price = toNum(d.last) || (bid && ask ? (bid + ask) / 2 : bid);
  return price ? { price, prev: toNum(d.close), at: Date.now(), src: 'Tradegate' } : null;
}

async function coins(symbols) {
  const ids = symbols.filter((s) => COINS[s]).map((s) => COINS[s]);
  if (!ids.length) return {};
  const d = await getJson(`https://api.coingecko.com/api/v3/simple/price?ids=${ids.join(',')}&vs_currencies=eur&include_24hr_change=true`);
  const out = {};
  symbols.forEach((s) => {
    const q = d && d[COINS[s]];
    const price = q && toNum(q.eur);
    if (!price) return;
    const ch = Number(q.eur_24h_change);
    out[s] = { price, prev: Number.isFinite(ch) ? price / (1 + ch / 100) : null, at: Date.now(), src: 'CoinGecko' };
  });
  return out;
}

export async function fetchQuotes(items) {
  const crypto = items.filter((i) => i.asset === 'crypto').map((i) => i.isin.toUpperCase());
  const rest = items.filter((i) => i.asset !== 'crypto' && /^[A-Z]{2}[A-Z0-9]{9}\d$/.test(i.isin)).map((i) => i.isin);
  const out = {};
  const worker = async () => {
    while (rest.length) {
      const isin = rest.shift();
      const q = await tradegate(isin);
      if (q) out[isin] = q;
    }
  };
  const [c] = await Promise.all([coins(crypto), ...Array.from({ length: PARALLEL }, worker)]);
  return { ...out, ...c };
}
