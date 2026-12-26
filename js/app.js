// App-Einstieg: Router, Tabbar, Theme, Service Worker, Erst-Start.
import { store } from './core/store.js';
import { icon } from './core/icons.js';
import { todayISO } from './core/date.js';
import { esc, toast, fmt, navigate as uiNavigate, closeAllSheets } from './core/ui.js';

export const ROUTES = ['home', 'training', 'food', 'calendar', 'notes', 'finance', 'settings'];
const DEFAULT_ROUTE = 'home';

const TABS = [
  { route: 'home', icon: 'home', label: 'Home' },
  { route: 'training', icon: 'dumbbell', label: 'Training' },
  { route: 'food', icon: 'food', label: 'Essen' },
  { route: 'calendar', icon: 'calendar', label: 'Kalender' },
  { route: 'notes', icon: 'notes', label: 'Notizen' },
  { route: 'finance', icon: 'wallet', label: 'Finanzen' }
];

const THEMES = ['black', 'graphite', 'light'];
const ACCENTS = ['mono', 'blue', 'green', 'orange', 'red', 'violet', 'pink'];
const THEME_FALLBACK_COLOR = { black: '#000000', graphite: '#121214', light: '#f2f2f7' };

/** navigate('food', { date: '2026-12-01' }) → #food?date=2026-12-01 */
export function navigate(route, params, options) {
  uiNavigate(route, params, options);
}

function safeIcon(name, opts) {
  try {
    return icon(name, opts);
  } catch (e) {
    return '';
  }
}

// ---------- Theme ----------

function applyTheme(settings = store.settings()) {
  const root = document.documentElement;
  const theme = THEMES.includes(settings.theme) ? settings.theme : 'black';
  const accent = ACCENTS.includes(settings.accent) ? settings.accent : 'mono';
  if (root.dataset.theme !== theme) root.dataset.theme = theme;
  if (root.dataset.accent !== accent) root.dataset.accent = accent;
  root.style.colorScheme = theme === 'light' ? 'light' : 'dark';

  // Das Inline-Script im <head> setzt eine Hintergrundfarbe gegen Aufblitzen beim Start.
  // Sie überschreibt html { background: var(--bg) } – deshalb bei jedem Theme-Wechsel mitziehen.
  const bg = getComputedStyle(root).getPropertyValue('--bg').trim() || THEME_FALLBACK_COLOR[theme];
  root.style.backgroundColor = bg;

  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', bg);
}

// ---------- Tabbar ----------

function renderTabbar() {
  const nav = document.querySelector('.tabbar');
  if (!nav) return;
  nav.setAttribute('aria-label', 'Hauptnavigation');
  nav.innerHTML = TABS.map((t) => `
    <a class="tab" href="#${t.route}" data-route="${t.route}" aria-label="${esc(t.label)}">
      ${safeIcon(t.icon, { size: 24 })}
      <span>${esc(t.label)}</span>
    </a>`).join('');
  nav.addEventListener('click', (e) => {
    const tab = e.target instanceof Element ? e.target.closest('.tab[data-route]') : null;
    if (!tab) return;
    e.preventDefault();
    navigate(tab.dataset.route);
  });
}

function setActiveTab(route) {
  const activeRoute = route === 'settings' ? 'home' : route;
  document.querySelectorAll('.tabbar .tab').forEach((tab) => {
    const active = tab.dataset.route === activeRoute;
    tab.classList.toggle('active', active);
    if (active) tab.setAttribute('aria-current', 'page');
    else tab.removeAttribute('aria-current');
  });
}

// ---------- Router ----------

let renderToken = 0;
let currentCleanup = null;
let currentRoute = null;
// true, sobald ein neuer Service Worker aktiv ist: beim nächsten Ansichtswechsel neu laden,
// damit nie alte Core-Module mit neuen Views gemischt werden.
let updateReady = false;
let reloading = false;

function parseHash() {
  const raw = (location.hash || '').replace(/^#\/?/, '');
  const qIndex = raw.indexOf('?');
  const path = (qIndex === -1 ? raw : raw.slice(0, qIndex)).trim();
  const query = qIndex === -1 ? '' : raw.slice(qIndex + 1);
  const route = ROUTES.includes(path) ? path : DEFAULT_ROUTE;
  return { route, params: new URLSearchParams(query), valid: ROUTES.includes(path) };
}

function runCleanup() {
  const fn = currentCleanup;
  currentCleanup = null;
  if (typeof fn === 'function') {
    try { fn(); } catch (e) { console.error('Cleanup-Fehler', e); }
  }
}

function scrollToTop() {
  window.scrollTo(0, 0);
  const main = document.getElementById('main');
  if (main) main.scrollTop = 0;
}

function loadView(route) {
  switch (route) {
    case 'home': return import('./views/home.js');
    case 'training': return import('./views/training.js');
    case 'food': return import('./views/food.js');
    case 'calendar': return import('./views/calendar.js');
    case 'notes': return import('./views/notes.js');
    case 'finance': return import('./views/finance.js');
    case 'settings': return import('./views/settings.js');
    default: return import('./views/home.js');
  }
}

function showError(route, error) {
  const main = document.getElementById('main');
  if (!main) return;
  console.error(`Ansicht „${route}“ fehlgeschlagen:`, error);
  const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
  const detail = error && error.message ? error.message : String(error || 'Unbekannter Fehler');
  const section = document.createElement('section');
  section.className = 'view v-error';
  section.innerHTML = `
    <header class="view-header">
      <h1 class="vh-title">Hoppla</h1>
    </header>
    <div class="view-body">
      <div class="empty">
        ${safeIcon('info', { size: 40 })}
        <div class="empty-title">Diese Ansicht konnte nicht geladen werden</div>
        <div class="empty-text">${offline ? 'Du bist offline und die Ansicht ist noch nicht gespeichert. ' : ''}${esc(detail)}</div>
        <div class="hstack gap-2 mt-3" style="justify-content:center;flex-wrap:wrap">
          <button type="button" class="btn primary" data-act="retry">Erneut versuchen</button>
          ${route !== 'home' ? '<a class="btn ghost" href="#home">Zur Startseite</a>' : ''}
          <button type="button" class="btn ghost" data-act="reload">App neu laden</button>
        </div>
      </div>
    </div>`;
  section.addEventListener('click', (e) => {
    const btn = e.target instanceof Element ? e.target.closest('[data-act]') : null;
    if (!btn) return;
    if (btn.dataset.act === 'retry') render();
    if (btn.dataset.act === 'reload') location.reload();
  });
  main.replaceChildren(section);
  scrollToTop();
}

async function render() {
  if (updateReady && currentRoute !== null && !reloading) {
    reloading = true;
    location.reload();
    return;
  }
  const token = ++renderToken;
  const { route, params, valid } = parseHash();

  if (!valid && location.hash && location.hash !== '#') {
    history.replaceState(history.state, '', `#${DEFAULT_ROUTE}`);
  }

  closeAllSheets();
  runCleanup();
  setActiveTab(route);

  let mod;
  try {
    mod = await loadView(route);
  } catch (e) {
    if (token === renderToken) showError(route, e);
    return;
  }
  if (token !== renderToken) return;

  const view = mod && mod.default;
  if (!view || typeof view.mount !== 'function') {
    showError(route, new Error('Die Ansicht exportiert kein gültiges Modul.'));
    return;
  }

  const main = document.getElementById('main');
  const section = document.createElement('section');
  section.className = `view v-${route}`;
  section.dataset.route = route;
  main.replaceChildren(section);
  currentRoute = route;
  document.title = view.title ? `${view.title} · Life` : 'Life';
  scrollToTop();

  try {
    const result = view.mount(section, params);
    if (result && typeof result.then === 'function') {
      const cleanup = await result;
      if (token !== renderToken) {
        if (typeof cleanup === 'function') { try { cleanup(); } catch (e) { console.error(e); } }
        return;
      }
      currentCleanup = typeof cleanup === 'function' ? cleanup : null;
    } else {
      currentCleanup = typeof result === 'function' ? result : null;
    }
  } catch (e) {
    if (token === renderToken) showError(route, e);
  }
}

/** Aktuelle Route (z. B. für Views, die wissen wollen, ob sie sichtbar sind). */
export function currentView() {
  return currentRoute;
}

// ---------- Fehler & Events ----------

let lastErrorToast = 0;
function errorToast(msg) {
  const now = Date.now();
  if (now - lastErrorToast < 2500) return;
  lastErrorToast = now;
  toast(msg, { type: 'error', duration: 4000 });
}

function bindGlobalEvents() {
  window.addEventListener('hashchange', render);

  window.addEventListener('unhandledrejection', (e) => {
    const reason = e.reason;
    if (reason && (reason.name === 'AbortError' || reason.name === 'NotAllowedError' || reason.code === 'aborted')) return;
    console.error('Unbehandelter Fehler:', reason);
    const msg = reason && reason.message ? reason.message : 'Unbekannter Fehler';
    errorToast(`Etwas ist schiefgelaufen: ${msg}`);
  });

  window.addEventListener('error', (e) => {
    if (!e || !e.message) return;
    if (/ResizeObserver|^Script error/i.test(e.message)) return;
    console.error('Fehler:', e.error || e.message);
    errorToast(`Etwas ist schiefgelaufen: ${e.message}`);
  });

  window.addEventListener('store:error', (e) => {
    const detail = e.detail || {};
    toast(detail.message || 'Speichern fehlgeschlagen.', { type: 'error', duration: 5000 });
  });

  window.addEventListener('offline', () => toast('Du bist offline – alles Lokale funktioniert weiter.'));

  // store.js: neues Körpergewicht + „Ziele automatisch anpassen“ → Tagesziele neu berechnet.
  window.addEventListener('store:goals', (e) => {
    const detail = e.detail || {};
    if (!Number(detail.kg)) return;
    toast(`Ziele an ${fmt.num(detail.kg, 1)} kg angepasst`, {
      actionText: 'Ansehen',
      onAction: () => navigate('settings'),
      duration: 5000
    });
  });

  store.subscribe('settings', () => applyTheme(store.settings()));
}

// ---------- Service Worker ----------

function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  const localHosts = ['localhost', '127.0.0.1', '[::1]', '::1'];
  const allowed = location.protocol === 'https:' || localHosts.includes(location.hostname) || location.hostname.endsWith('.localhost');
  if (!allowed) return;

  // Neue Version: sw.js ruft skipWaiting() + clients.claim() auf → 'controllerchange'.
  // Dann Hinweis mit „Neu laden“, damit die neuen Dateien sofort sichtbar werden.
  const hadController = Boolean(navigator.serviceWorker.controller);
  let notified = false;
  const announceUpdate = () => {
    if (notified) return;
    notified = true;
    updateReady = true;
    toast('Neue Version geladen', { actionText: 'Neu laden', onAction: () => location.reload(), duration: 15000 });
  };
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController) return; // Erstinstallation: nichts anzukündigen
    announceUpdate();
  });

  let registration = null;
  let lastCheck = 0;
  const checkForUpdate = () => {
    if (!registration || Date.now() - lastCheck < 60 * 1000) return;
    lastCheck = Date.now();
    registration.update().catch(() => { /* offline – später erneut */ });
  };

  const doRegister = () => {
    navigator.serviceWorker.register('./sw.js', { scope: './', updateViaCache: 'none' })
      .then((reg) => {
        registration = reg;
        lastCheck = Date.now();
        // Wartet schon eine neue Version (z. B. aus früherer Sitzung)? → sofort aktivieren lassen.
        if (reg.waiting && navigator.serviceWorker.controller) reg.waiting.postMessage({ type: 'SKIP_WAITING' });
        reg.addEventListener('updatefound', () => {
          const worker = reg.installing;
          if (!worker) return;
          worker.addEventListener('statechange', () => {
            if (worker.state === 'installed' && navigator.serviceWorker.controller) {
              worker.postMessage({ type: 'SKIP_WAITING' });
            }
          });
        });
      })
      .catch((err) => {
        console.warn('Service Worker konnte nicht registriert werden:', err);
      });
  };
  // Home-Bildschirm-Apps bleiben oft tagelang im Hintergrund → beim Zurückkehren nach Updates schauen.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') checkForUpdate();
  });
  window.addEventListener('online', checkForUpdate);
  if (document.readyState === 'complete') doRegister();
  else window.addEventListener('load', doRegister, { once: true });
}

// ---------- iPhone: Safe-Area & Tastatur ----------

/** Safe-Area oben per Mess-Element prüfen (env() kann in manchen iOS-Versionen im Standalone-Modus 0 liefern). */
function measureSafeTop() {
  const probe = document.createElement('div');
  probe.style.cssText = 'position:fixed;top:0;left:0;width:0;height:env(safe-area-inset-top, 0px);visibility:hidden;pointer-events:none';
  document.body.append(probe);
  const h = probe.getBoundingClientRect().height;
  probe.remove();
  return Number.isFinite(h) ? h : 0;
}

/** Bekannte Statusleisten-Höhen (Punkte) nach Bildschirmhöhe im Hochformat. */
function guessStatusBarHeight() {
  const sh = Math.max(screen.width || 0, screen.height || 0);
  if (sh >= 956 || sh === 874) return 62;           // iPhone 16 Pro / Pro Max
  if (sh === 852 || sh === 932) return 59;          // iPhone 14 Pro – 16 / Plus / Pro Max (Dynamic Island)
  if (sh === 844 || sh === 926) return 47;          // iPhone 12 – 14 (Notch)
  if (sh === 812 || sh === 896) return 44;          // iPhone X – 11 (Notch)
  if (sh >= 1024) return 24;                        // iPad
  return 20;                                        // iPhone SE / 8 und kleiner
}

function applySafeAreaFallback() {
  const root = document.documentElement;
  const standalone = navigator.standalone === true ||
    (typeof window.matchMedia === 'function' && window.matchMedia('(display-mode: standalone)').matches);
  const isIOS = /iP(hone|od|ad)/.test(navigator.platform || '') ||
    (/Macintosh/.test(navigator.userAgent || '') && navigator.maxTouchPoints > 1);
  if (!standalone || !isIOS) {
    root.style.removeProperty('--safe-top-fallback');
    return;
  }
  const portrait = (window.innerHeight || 0) >= (window.innerWidth || 0);
  if (!portrait) {
    root.style.removeProperty('--safe-top-fallback');
    return;
  }
  if (measureSafeTop() < 1) root.style.setProperty('--safe-top-fallback', `${guessStatusBarHeight()}px`);
  else root.style.removeProperty('--safe-top-fallback');
}

/**
 * iOS-Standalone-Bug: Nach dem Schließen der Tastatur bleibt die Seite manchmal nach oben verschoben –
 * dann rutscht der (sticky) Header unter die Statusleiste. Sobald die Tastatur weg ist, Scroll-Position
 * neu setzen, damit iOS den Viewport wieder korrekt ausrichtet.
 */
function bindViewportFix() {
  const vv = window.visualViewport;
  if (!vv) return;
  let timer = null;
  const isEditing = () => {
    const a = document.activeElement;
    return Boolean(a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.tagName === 'SELECT' || a.isContentEditable));
  };
  const realign = () => {
    timer = null;
    if (isEditing()) return;
    if (Math.abs((vv.scale || 1) - 1) > 0.01) return; // Nutzer hat gezoomt
    if (document.body.classList.contains('sheet-open')) return; // ui.js sperrt gerade das Scrollen
    const max = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
    const y = Math.min(window.scrollY || 0, max);
    if (vv.offsetTop > 0.5 || (window.scrollY || 0) > max + 0.5) window.scrollTo(window.scrollX || 0, y);
  };
  const schedule = () => {
    clearTimeout(timer);
    timer = setTimeout(realign, 120);
  };
  vv.addEventListener('resize', schedule);
  document.addEventListener('focusout', schedule);
}

// ---------- Start ----------

function firstStart() {
  try {
    store.seedDefaults();
    if (!store.settings().journalSince) store.setSetting('journalSince', todayISO());
  } catch (e) {
    console.error('Standard-Listen konnten nicht angelegt werden', e);
  }
}

function init() {
  applyTheme(store.settings());
  applySafeAreaFallback();
  window.addEventListener('orientationchange', () => setTimeout(applySafeAreaFallback, 300));
  bindViewportFix();
  firstStart();
  renderTabbar();
  bindGlobalEvents();

  if (!store.persistent) {
    setTimeout(() => toast('Speichern nicht möglich (privater Modus?) – Daten gehen beim Schließen verloren.', { type: 'error', duration: 6000 }), 600);
  }

  if (!location.hash || location.hash === '#') {
    history.replaceState(history.state, '', `#${DEFAULT_ROUTE}`);
  }
  render();
  registerServiceWorker();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init, { once: true });
} else {
  init();
}
