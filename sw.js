/* Life – Service Worker
   App-Dateien: stale-while-revalidate (offline voll nutzbar).
   Update: neue VERSION → install (precache) → skipWaiting → activate (alte Caches weg) → clients.claim.
   app.js zeigt dann „Neue Version geladen“ mit „Neu laden“. Daten (localStorage/IndexedDB) bleiben unberührt.
   Open Food Facts & unpkg: network-first mit Laufzeit-Cache als Offline-Fallback. */

const VERSION = 'life-v13';
const CACHE = VERSION;
const RUNTIME = `${VERSION}-runtime`;
const RUNTIME_MAX_ENTRIES = 150;

// Alle App-Dateien. Nicht vorhandene Dateien sind optional (Installation bricht NICHT ab).
const APP_FILES = [
  './',
  'index.html',
  'manifest.webmanifest',
  // CSS
  'css/tokens.css',
  'css/base.css',
  'css/components.css',
  'css/views/home.css',
  'css/views/training.css',
  'css/views/exercise.css',
  'css/views/food.css',
  'css/views/food-extra.css',
  'css/views/calendar.css',
  'css/views/journal.css',
  'css/views/sleep.css',
  'css/views/steps.css',
  'css/views/notes.css',
  'css/views/finance.css',
  'css/views/settings.css',
  // Core
  'js/app.js',
  'js/core/store.js',
  'js/core/ui.js',
  'js/core/date.js',
  'js/core/holidays.js',
  'js/core/plandays.js',
  'js/core/icons.js',
  'js/core/charts.js',
  'js/core/media.js',
  'js/core/goals.js',
  'js/core/lz.js',
  'js/core/reorder.js',
  // Komponenten
  'js/components/bodymap.js',
  'js/components/exanim.js',
  'js/components/yeargrid.js',
  'js/components/trend.js',
  // Daten
  'js/data/exercises.js',
  'js/data/foods.js',
  'js/data/supplements.js',
  'js/data/nutrition-ref.js',
  'js/data/drinks.js',
  // Dienste
  'js/services/foodapi.js',
  'js/services/scanner.js',
  'js/services/csvimport.js',
  'js/services/pdftext.js',
  'js/services/bankpdf.js',
  'js/services/traderepublic.js',
  'js/services/finstats.js',
  'js/services/quotes.js',
  // Ansichten
  'js/views/home.js',
  'js/views/training.js',
  'js/views/food.js',
  'js/views/food-stats.js',
  'js/views/food-drinks.js',
  'js/views/food-supps.js',
  'js/views/food-pantry.js',
  'js/views/food-plan.js',
  'js/services/pantry.js',
  'js/components/buysheet.js',
  'js/views/calendar.js',
  'js/views/journal.js',
  'js/views/sleep.js',
  'js/views/steps.js',
  'js/views/notes.js',
  'js/views/finance.js',
  'js/views/finance-depot.js',
  'js/views/settings.js',
  // Icons
  'icons/apple-touch-icon.png',
  'icons/icon.svg',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/favicon-32.png'
];

// Zwingend nötig für den Offline-Start; schlägt einer fehl, wird die Installation abgebrochen.
// Alle übrigen Dateien sind optional: fehlen sie (404) oder schlägt der Abruf fehl, wird nur übersprungen.
const REQUIRED = ['index.html', 'js/app.js', 'js/core/store.js', 'js/core/ui.js', 'js/core/goals.js', 'js/core/lz.js'];

const scopeUrl = (path) => new URL(path, self.registration.scope).href;

async function cacheFile(cache, path) {
  const url = scopeUrl(path);
  const res = await fetch(new Request(url, { cache: 'reload' }));
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
  await cache.put(url, await cleanResponse(res));
}

/** Safari verweigert umgeleitete Antworten bei Navigationen → ohne Redirect-Flag kopieren. */
async function cleanResponse(res) {
  if (!res.redirected) return res;
  const body = await res.blob();
  return new Response(body, { status: res.status, statusText: res.statusText, headers: res.headers });
}

async function manifestIcons() {
  try {
    const res = await fetch(scopeUrl('manifest.webmanifest'), { cache: 'reload' });
    if (!res.ok) return [];
    const manifest = await res.json();
    const icons = Array.isArray(manifest.icons) ? manifest.icons : [];
    return icons
      .map((i) => i && i.src)
      .filter((src) => typeof src === 'string' && src)
      .map((src) => new URL(src, scopeUrl('manifest.webmanifest')).href)
      .filter((href) => href.startsWith(self.registration.scope));
  } catch (e) {
    return [];
  }
}

async function precache() {
  const cache = await caches.open(CACHE);
  await Promise.all(REQUIRED.map((p) => cacheFile(cache, p)));
  const optional = APP_FILES.filter((p) => !REQUIRED.includes(p));
  await Promise.all(optional.map((p) => cacheFile(cache, p).catch(() => null)));
  const icons = await manifestIcons();
  await Promise.all(icons.map((href) => cacheFile(cache, href).catch(() => null)));
}

/** Alle offenen App-Fenster neu laden (Daten liegen sicher im localStorage/IndexedDB). */
async function reloadWindows() {
  try {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: false });
    await Promise.all(wins.map((client) => {
      if (typeof client.navigate !== 'function') return null;
      return client.navigate(client.url).catch(() => null);
    }));
  } catch (e) { /* nicht unterstützt – app.js-Hinweis „Neu laden“ bleibt */ }
}

self.addEventListener('install', (event) => {
  event.waitUntil(precache().then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    // V1 (life-v1/-v2) hat kein „bei Ansichtswechsel neu laden“: Offene V1-Seiten würden sonst
    // neue Views mit alten Core-Modulen mischen. Die werden nach dem Wechsel einmal neu geladen.
    const fromLegacy = keys.some((k) => /^life-v[12](-runtime)?$/.test(k));
    await Promise.all(keys.filter((k) => k !== CACHE && k !== RUNTIME).map((k) => caches.delete(k)));
    if (self.registration.navigationPreload) {
      try { await self.registration.navigationPreload.disable(); } catch (e) { /* ignorieren */ }
    }
    await self.clients.claim();
    // Nicht abwarten: die Navigation braucht den bereits aktiven Worker (sonst Deadlock im activate).
    if (fromLegacy) setTimeout(reloadWindows, 0);
  })());
});

self.addEventListener('message', (event) => {
  if (event.data === 'SKIP_WAITING' || (event.data && event.data.type === 'SKIP_WAITING')) {
    self.skipWaiting();
  }
});

// ---------- Strategien ----------

function cacheable(res) {
  return res && (res.ok || res.type === 'opaque');
}

async function trimRuntime() {
  const cache = await caches.open(RUNTIME);
  const keys = await cache.keys();
  const excess = keys.length - RUNTIME_MAX_ENTRIES;
  if (excess > 0) {
    await Promise.all(keys.slice(0, excess).map((k) => cache.delete(k)));
  }
}

/** Netzwerk zuerst, bei Fehler aus dem Laufzeit-Cache. */
async function networkFirst(event) {
  const req = event.request;
  const cache = await caches.open(RUNTIME);
  try {
    const res = await fetch(req);
    if (cacheable(res)) {
      event.waitUntil(cache.put(req, res.clone()).then(trimRuntime).catch(() => null));
    }
    return res;
  } catch (err) {
    const cached = await cache.match(req);
    if (cached) return cached;
    throw err;
  }
}

/** Sofort aus dem Cache antworten, im Hintergrund aktualisieren. */
async function staleWhileRevalidate(event, cacheKey) {
  const cache = await caches.open(CACHE);
  const key = cacheKey || event.request;
  const cached = await cache.match(key, { ignoreSearch: true });

  // HTTP-Cache umgehen, sonst kommen Updates nie an
  const fresh = event.request.mode === 'navigate'
    ? fetch(typeof key === 'string' ? key : event.request.url, { cache: 'no-cache', credentials: 'same-origin' })
    : fetch(event.request.url, { cache: 'no-cache', credentials: 'same-origin' });
  const update = fresh
    .then(async (res) => {
      if (res && res.ok && res.type === 'basic') {
        await cache.put(key, await cleanResponse(res.clone()));
      }
      return res;
    });

  if (cached) {
    event.waitUntil(update.catch(() => null));
    return cached;
  }
  try {
    const res = await update;
    return event.request.mode === 'navigate' ? cleanResponse(res) : res;
  } catch (err) {
    if (event.request.mode === 'navigate') {
      const shell = await cache.match(scopeUrl('index.html'));
      if (shell) return shell;
    }
    return new Response('Offline – diese Datei ist noch nicht gespeichert.', {
      status: 503,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' }
    });
  }
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  let url;
  try {
    url = new URL(req.url);
  } catch (e) {
    return;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;

  const host = url.hostname;
  // OFF-API: immer live (keine veralteten/falschen Antworten aus dem Cache)
  if ((host === 'world.openfoodfacts.org' || host === 'search.openfoodfacts.org') ) return;
  if (host === 'openfoodfacts.org' || host.endsWith('.openfoodfacts.org') || host === 'unpkg.com') {
    event.respondWith(networkFirst(event));
    return;
  }

  if (url.origin !== self.location.origin) return;
  if (!url.href.startsWith(self.registration.scope)) return;

  if (req.mode === 'navigate') {
    event.respondWith(staleWhileRevalidate(event, scopeUrl('index.html')));
    return;
  }

  event.respondWith(staleWhileRevalidate(event));
});
