// Open Food Facts – Barcode-Lookup und Online-Suche (kein API-Key, CORS erlaubt).
//
// FoodItem:
// { name, brand, barcode, per100:{kcal,protein,carbs,fat,sugar,fiber,salt}, servingG:Number|null,
//   image:String|'', source:'off', incomplete:Boolean, diet:'vegan'|'vegetarian'|'meat'|'' }
// incomplete = true, wenn OFF keine Energieangabe hat (Werte bitte vom Nutzer prüfen lassen).
// sugar/fiber/salt sind null, wenn OFF sie nicht kennt („nicht erfasst“) – nie NaN.
//   salt = salt_100g, sonst sodium_100g × 2,5.
// diet laut OFF-Labels/Zutatenanalyse: 'meat' = nicht vegetarisch (Fleisch, Fisch, Gelatine …),
//   '' = unbekannt. Nur ein Hinweis – OFF-Daten können unvollständig sein.
//
// Fehler werden als Error mit deutscher Meldung geworfen; err.code ist einer von
// 'offline' | 'timeout' | 'network' | 'http' | 'busy' | 'aborted'.
// Bei Abbruch über ein übergebenes AbortSignal wird ein Error mit code 'aborted'
// und name 'AbortError' geworfen – Aufrufer können ihn still ignorieren.

const OFF_BASE = 'https://world.openfoodfacts.org';
const SAL_BASE = 'https://search.openfoodfacts.org';

const PRODUCT_FIELDS = [
  'code', 'product_name', 'product_name_de', 'generic_name', 'brands', 'nutriments',
  'serving_quantity', 'serving_size', 'image_front_small_url',
  'labels_tags', 'ingredients_analysis_tags'
].join(',');

const SEARCH_FIELDS = PRODUCT_FIELDS + ',countries_tags';

const LOOKUP_TIMEOUT = 10000;
const SEARCH_TIMEOUT = 12000;
const FALLBACK_TIMEOUT = 8000;
const CACHE_MAX = 200;

const barcodeCache = new Map();

/* ---------- Fehler ---------- */

function apiError(code, message, cause) {
  const err = new Error(message);
  err.code = code;
  if (code === 'aborted') err.name = 'AbortError';
  if (cause) err.cause = cause;
  return err;
}

function isOffline() {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

/* ---------- Netzwerk ---------- */

// Lädt JSON mit Timeout. Ergebnis: { status, data } – data ist null bei 404.
async function fetchJson(url, { signal, timeout }) {
  if (signal?.aborted) throw apiError('aborted', 'Abgebrochen.');
  if (isOffline()) {
    throw apiError('offline', 'Du bist offline. Online-Suche und Barcode-Lookup brauchen Internet.');
  }

  const ctrl = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; ctrl.abort(); }, timeout);
  const onOuterAbort = () => ctrl.abort();
  signal?.addEventListener('abort', onOuterAbort, { once: true });

  try {
    let res;
    try {
      res = await fetch(url, {
        signal: ctrl.signal,
        headers: { Accept: 'application/json' },
        credentials: 'omit',
        cache: 'default'
      });
    } catch (e) {
      if (timedOut) throw apiError('timeout', 'Zeitüberschreitung – Open Food Facts antwortet gerade nicht. Versuch es gleich nochmal.', e);
      if (signal?.aborted) throw apiError('aborted', 'Abgebrochen.', e);
      if (isOffline()) throw apiError('offline', 'Du bist offline. Online-Suche und Barcode-Lookup brauchen Internet.', e);
      throw apiError('network', 'Keine Verbindung zu Open Food Facts. Prüf deine Internetverbindung.', e);
    }

    if (res.status === 404) return { status: 404, data: null };
    if (res.status === 429) throw apiError('busy', 'Zu viele Anfragen an Open Food Facts – warte kurz und versuch es nochmal.');
    if (res.status >= 500) throw apiError('busy', 'Open Food Facts ist gerade überlastet. Versuch es gleich nochmal.');
    if (!res.ok) throw apiError('http', `Open Food Facts meldet einen Fehler (${res.status}).`);

    let data;
    try {
      data = await res.json();
    } catch (e) {
      if (timedOut) throw apiError('timeout', 'Zeitüberschreitung – Open Food Facts antwortet gerade nicht. Versuch es gleich nochmal.', e);
      if (signal?.aborted) throw apiError('aborted', 'Abgebrochen.', e);
      throw apiError('busy', 'Open Food Facts hat eine ungültige Antwort geschickt. Versuch es gleich nochmal.', e);
    }
    return { status: res.status, data };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onOuterAbort);
  }
}

/* ---------- Normalisierung ---------- */

function toNum(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : parseFloat(String(v).replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

function round(n, digits) {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
}

function cleanText(v) {
  if (Array.isArray(v)) v = v[0];
  if (typeof v !== 'string') return '';
  return v.replace(/\s+/g, ' ').trim();
}

function firstBrand(brands) {
  const list = Array.isArray(brands) ? brands : String(brands || '').split(',');
  for (const raw of list) {
    const s = String(raw || '').trim();
    // search-a-licious liefert teils Tags wie "xx:k-classic" → "K Classic"
    const tag = s.match(/^[a-z]{2}:(.+)$/i);
    const b = tag
      ? tag[1].replace(/-/g, ' ').replace(/(^|\s)\S/g, (c) => c.toUpperCase()).trim()
      : s;
    if (b) return b;
  }
  return '';
}

function macro(nutriments, key) {
  const v = toNum(nutriments[`${key}_100g`]);
  if (v === null || v < 0) return 0;
  return round(Math.min(v, 100), 1);
}

// Optionaler Nährwert pro 100 g: null, wenn nicht angegeben.
function optMacro(nutriments, key, digits = 1) {
  const v = toNum(nutriments[`${key}_100g`]);
  if (v === null || v < 0) return null;
  return round(Math.min(v, 100), digits);
}

function readSalt(nutriments) {
  const salt = optMacro(nutriments, 'salt', 2);
  if (salt !== null) return salt;
  const sodium = toNum(nutriments.sodium_100g); // in g pro 100 g
  if (sodium === null || sodium < 0) return null;
  return round(Math.min(sodium * 2.5, 100), 2);
}

function tagList(v) {
  return Array.isArray(v) ? v.map((t) => String(t).toLowerCase()) : [];
}

function readDiet(p) {
  const labels = tagList(p.labels_tags);
  const analysis = tagList(p.ingredients_analysis_tags);
  if (labels.includes('en:vegan')) return 'vegan';
  if (analysis.includes('en:non-vegetarian')) return 'meat';
  if (labels.includes('en:vegetarian')) return 'vegetarian';
  if (analysis.includes('en:vegan')) return 'vegan';
  if (analysis.includes('en:vegetarian')) return 'vegetarian';
  return '';
}

function readKcal(nutriments) {
  let kcal = toNum(nutriments['energy-kcal_100g']);
  // Fehlt kcal (oder steht dort 0, obwohl kJ angegeben sind), aus kJ umrechnen.
  // energy_100g ist bei OFF immer in kJ normalisiert.
  if (kcal === null || kcal === 0) {
    const kj = toNum(nutriments['energy-kj_100g']) ?? toNum(nutriments.energy_100g);
    if (kj !== null && (kcal === null || kj > 0)) kcal = kj / 4.184;
  }
  if (kcal === null || kcal < 0) return null;
  // Mehr als ~900 kcal/100 g ist physikalisch unmöglich → vermutlich kJ als kcal eingetragen.
  if (kcal > 950) kcal = kcal / 4.184;
  return Math.round(kcal);
}

function readServing(p) {
  let g = toNum(p.serving_quantity);
  if (g === null && typeof p.serving_size === 'string') {
    const m = p.serving_size.match(/(\d+(?:[.,]\d+)?)\s*(g|ml)\b/i);
    if (m) g = toNum(m[1]);
  }
  if (g === null || g <= 0 || g > 5000) return null;
  return round(g, 1);
}

function readImage(url) {
  if (typeof url !== 'string' || !url) return '';
  const u = url.replace(/^http:\/\//i, 'https://');
  return /^https:\/\//i.test(u) ? u : '';
}

function normalizeProduct(p, fallbackCode = '') {
  if (!p || typeof p !== 'object') return null;
  const n = p.nutriments && typeof p.nutriments === 'object' ? p.nutriments : {};
  const barcode = String(p.code || fallbackCode || '').replace(/\D/g, '');
  const brand = firstBrand(p.brands);
  const kcal = readKcal(n);
  const protein = macro(n, 'proteins');
  const carbs = macro(n, 'carbohydrates');
  const fat = macro(n, 'fat');
  const fiber = optMacro(n, 'fiber');
  const salt = readSalt(n);
  let sugar = optMacro(n, 'sugars');
  // Zucker ist Teil der Kohlenhydrate – offensichtliche Tippfehler in OFF abfangen.
  if (sugar !== null && carbs > 0 && sugar > carbs) sugar = carbs;

  let name = cleanText(p.product_name_de) || cleanText(p.product_name) || cleanText(p.generic_name);
  const hasMacros = protein > 0 || carbs > 0 || fat > 0;

  // Leere OFF-Datensätze (nur Code, keine Infos) gelten als "nicht gefunden".
  if (!name && !brand && kcal === null && !hasMacros) return null;
  if (!name) name = brand ? `${brand} Produkt` : `Produkt ${barcode}`;

  return {
    name,
    brand,
    barcode,
    per100: { kcal: kcal ?? 0, protein, carbs, fat, sugar, fiber, salt },
    servingG: readServing(p),
    image: readImage(p.image_front_small_url),
    source: 'off',
    incomplete: kcal === null,
    diet: readDiet(p)
  };
}

function copyItem(item) {
  return item ? { ...item, per100: { ...item.per100 } } : null;
}

function cacheSet(code, item) {
  if (barcodeCache.has(code)) barcodeCache.delete(code);
  barcodeCache.set(code, item);
  while (barcodeCache.size > CACHE_MAX) {
    barcodeCache.delete(barcodeCache.keys().next().value);
  }
}

/* ---------- Barcode ---------- */

/**
 * Produkt per Barcode nachschlagen.
 * @returns {Promise<FoodItem|null>} null = Produkt nicht in Open Food Facts.
 */
export async function lookupBarcode(code, { signal } = {}) {
  const clean = String(code ?? '').replace(/\D/g, '');
  if (clean.length < 6 || clean.length > 14) return null;

  if (barcodeCache.has(clean)) return copyItem(barcodeCache.get(clean));

  const url = `${OFF_BASE}/api/v2/product/${encodeURIComponent(clean)}.json?fields=${PRODUCT_FIELDS}`;
  const { status, data } = await fetchJson(url, { signal, timeout: LOOKUP_TIMEOUT });

  let item = null;
  if (status !== 404 && data && data.status !== 0 && data.product) {
    item = normalizeProduct(data.product, clean);
    if (item && !item.barcode) item.barcode = clean;
  }

  cacheSet(clean, item);
  return copyItem(item);
}

/** Barcode-Cache leeren (z. B. nach Datenimport). */
export function clearFoodApiCache() {
  barcodeCache.clear();
}

/* ---------- Online-Suche ---------- */

function isGerman(p) {
  const tags = p.countries_tags;
  return Array.isArray(tags) && tags.includes('en:germany');
}

function collectItems(products, limit) {
  const german = [];
  const other = [];
  const seen = new Set();

  for (const p of products) {
    const item = normalizeProduct(p);
    if (!item || item.incomplete) continue;
    const key = item.barcode || `${item.name.toLowerCase()}|${item.brand.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    (isGerman(p) ? german : other).push(item);
  }
  return german.concat(other).slice(0, limit);
}

async function searchClassic(query, size, signal) {
  const url = `${OFF_BASE}/cgi/search.pl?search_terms=${encodeURIComponent(query)}`
    + `&search_simple=1&action=process&json=1&page_size=${size}&fields=${SEARCH_FIELDS}`;
  const { data } = await fetchJson(url, { signal, timeout: SEARCH_TIMEOUT });
  return Array.isArray(data?.products) ? data.products : [];
}

// Ausweich-Endpunkt (search-a-licious), falls search.pl überlastet ist.
async function searchFallback(query, size, signal) {
  const url = `${SAL_BASE}/search?q=${encodeURIComponent(query)}&langs=de`
    + `&page_size=${size}&fields=${SEARCH_FIELDS}`;
  const { data } = await fetchJson(url, { signal, timeout: FALLBACK_TIMEOUT });
  return Array.isArray(data?.hits) ? data.hits : [];
}

/**
 * Online-Suche in Open Food Facts. Liefert nur Einträge mit kcal-Wert,
 * in Deutschland verkaufte Produkte zuerst.
 * @returns {Promise<FoodItem[]>}
 */
export async function searchOnline(query, { signal, limit = 20 } = {}) {
  const q = String(query ?? '').replace(/\s+/g, ' ').trim();
  if (q.length < 2) return [];
  const max = Math.max(1, Math.min(50, Math.floor(Number(limit) || 20)));
  const size = Math.min(100, max * 2);

  let products;
  try {
    products = await searchClassic(q, size, signal);
  } catch (err) {
    if (err.code !== 'busy' && err.code !== 'http') throw err;
    try {
      products = await searchFallback(q, size, signal);
    } catch (fallbackErr) {
      if (fallbackErr.code === 'aborted') throw fallbackErr;
      throw err;
    }
  }
  return collectItems(products, max);
}
