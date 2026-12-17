// Barcode-Scanner: Vollbild-Overlay mit Kamera, nativer BarcodeDetector oder ZXing-Fallback (iOS),
// manuelle Eingabe und Foto-Decodierung.
//
// export async function scanBarcode()   → Promise<string|null>  (EAN-13/EAN-8, UPC wird zu EAN-13 normalisiert)
// export function isValidEan(code)      → Boolean (EAN-13 / EAN-8 / UPC-A Prüfziffer)
// export function normalizeBarcode(code)→ String (nur Ziffern, UPC-A/UPC-E → EAN-13)

import { esc } from '../core/ui.js';
import { icon } from '../core/icons.js';

const ZXING_URL = 'https://unpkg.com/@zxing/library@0.21.3/umd/index.min.js';
const ZXING_SRI = 'sha384-BzBxP10ZE72aitqj5UMmUsbKFliP/DZqA8Wq+BNNhlIJDGoEd1tpkMYXOg9+n6sB';
const NATIVE_FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e'];
const SCAN_INTERVAL = 150;
const CONFIRM_WINDOW = 2500;

/* =========================================================================
   Prüfziffern & Normalisierung
   ========================================================================= */

function gtinCheckDigit(body) {
  let sum = 0;
  for (let i = 0; i < body.length; i++) {
    const d = body.charCodeAt(body.length - 1 - i) - 48;
    sum += d * (i % 2 === 0 ? 3 : 1);
  }
  return (10 - (sum % 10)) % 10;
}

/** Prüft EAN-13, EAN-8 und UPC-A (12-stellig) inkl. Prüfziffer. */
export function isValidEan(code) {
  const s = String(code ?? '').trim();
  if (!/^\d+$/.test(s)) return false;
  if (s.length !== 8 && s.length !== 12 && s.length !== 13) return false;
  return gtinCheckDigit(s.slice(0, -1)) === s.charCodeAt(s.length - 1) - 48;
}

// UPC-E (8 Ziffern, Nummernsystem 0/1) → UPC-A (12 Ziffern) oder null.
function expandUpcE(code) {
  const s = String(code ?? '');
  if (!/^[01]\d{7}$/.test(s)) return null;
  const ns = s[0];
  const d = s.slice(1, 7);
  const check = s[7];
  const last = d[5];
  let body;
  if (last <= '2') body = d[0] + d[1] + last + '0000' + d[2] + d[3] + d[4];
  else if (last === '3') body = d[0] + d[1] + d[2] + '00000' + d[3] + d[4];
  else if (last === '4') body = d[0] + d[1] + d[2] + d[3] + '00000' + d[4];
  else body = d[0] + d[1] + d[2] + d[3] + d[4] + '0000' + last;
  const upcA = ns + body + check;
  return isValidEan(upcA) ? upcA : null;
}

/** Nur Ziffern; UPC-A (12) → EAN-13 mit führender 0; gültige UPC-E → EAN-13. */
export function normalizeBarcode(code, format = '') {
  const digits = String(code ?? '').replace(/\D/g, '');
  if (digits.length === 8 && (format === 'upc_e' || !isValidEan(digits))) {
    const upcA = expandUpcE(digits);
    if (upcA) return '0' + upcA;
  }
  if (digits.length === 12 && isValidEan(digits)) return '0' + digits;
  return digits;
}

/* =========================================================================
   Decoder: nativ (BarcodeDetector) oder ZXing
   ========================================================================= */

let nativeSupportPromise = null;
let zxingPromise = null;

function nativeFormats() {
  if (!nativeSupportPromise) {
    nativeSupportPromise = (async () => {
      if (typeof window === 'undefined' || !('BarcodeDetector' in window)) return [];
      try {
        const supported = typeof window.BarcodeDetector.getSupportedFormats === 'function'
          ? await window.BarcodeDetector.getSupportedFormats()
          : [];
        const formats = NATIVE_FORMATS.filter((f) => supported.includes(f));
        return formats.includes('ean_13') ? formats : [];
      } catch {
        return [];
      }
    })();
  }
  return nativeSupportPromise;
}

async function createNativeDetector() {
  const formats = await nativeFormats();
  if (!formats.length) return null;
  try {
    const det = new window.BarcodeDetector({ formats });
    return {
      kind: 'native',
      async detect(source) {
        const res = await det.detect(source);
        return (res || []).map((r) => ({ text: String(r.rawValue || ''), format: r.format || '' }));
      }
    };
  } catch {
    return null;
  }
}

function loadZXing() {
  if (window.ZXing?.MultiFormatReader) return Promise.resolve(window.ZXing);
  if (zxingPromise) return zxingPromise;

  zxingPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    let settled = false;
    const fail = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      script.remove();
      zxingPromise = null;
      reject(new Error('Der Barcode-Scanner konnte nicht geladen werden.'));
    };
    const timer = setTimeout(fail, 20000);
    script.onload = () => {
      if (settled) return;
      if (!window.ZXing?.MultiFormatReader) return fail();
      settled = true;
      clearTimeout(timer);
      resolve(window.ZXing);
    };
    script.onerror = fail;
    script.async = true;
    script.crossOrigin = 'anonymous';
    script.integrity = ZXING_SRI;
    script.src = ZXING_URL;
    document.head.appendChild(script);
  });
  return zxingPromise;
}

function zxFormatName(Z, f) {
  const F = Z.BarcodeFormat;
  if (f === F.EAN_13) return 'ean_13';
  if (f === F.EAN_8) return 'ean_8';
  if (f === F.UPC_A) return 'upc_a';
  if (f === F.UPC_E) return 'upc_e';
  return '';
}

function createZXingDecoder(Z, { tryHarder = false } = {}) {
  const hints = new Map();
  hints.set(Z.DecodeHintType.POSSIBLE_FORMATS, [
    Z.BarcodeFormat.EAN_13, Z.BarcodeFormat.EAN_8, Z.BarcodeFormat.UPC_A, Z.BarcodeFormat.UPC_E
  ]);
  if (tryHarder) hints.set(Z.DecodeHintType.TRY_HARDER, true);
  const reader = new Z.MultiFormatReader();
  reader.setHints(hints);

  return {
    kind: 'zxing',
    decodeCanvas(canvas) {
      try {
        const source = new Z.HTMLCanvasElementLuminanceSource(canvas);
        const bitmap = new Z.BinaryBitmap(new Z.HybridBinarizer(source));
        const result = reader.decodeWithState(bitmap);
        if (!result) return null;
        return { text: String(result.getText() || ''), format: zxFormatName(Z, result.getBarcodeFormat()) };
      } catch {
        // NotFound-/Checksum-/FormatException: in diesem Frame kein lesbarer Code
        return null;
      } finally {
        try { reader.reset(); } catch { /* ignorieren */ }
      }
    }
  };
}

/* =========================================================================
   Bild-Hilfen
   ========================================================================= */

function create2dCanvas() {
  const canvas = document.createElement('canvas');
  // Kontext zuerst mit willReadFrequently anlegen – ZXing holt sich denselben Kontext.
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  return { canvas, ctx };
}

function sizeCanvas(canvas, w, h) {
  const W = Math.max(1, Math.round(w));
  const H = Math.max(1, Math.round(h));
  if (canvas.width !== W) canvas.width = W;
  if (canvas.height !== H) canvas.height = H;
}

async function loadImageSource(file) {
  if (typeof createImageBitmap === 'function') {
    try {
      const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
      return { source: bmp, width: bmp.width, height: bmp.height, release: () => bmp.close?.() };
    } catch { /* Fallback über <img> */ }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = 'async';
    await new Promise((resolve, reject) => {
      img.onload = resolve;
      img.onerror = () => reject(new Error('Bild konnte nicht gelesen werden.'));
      img.src = url;
    });
    return {
      source: img,
      width: img.naturalWidth,
      height: img.naturalHeight,
      release: () => URL.revokeObjectURL(url)
    };
  } catch (e) {
    URL.revokeObjectURL(url);
    throw e;
  }
}

/* =========================================================================
   Styles (einmalig injiziert)
   ========================================================================= */

const STYLE = `
html.scn-open, html.scn-open body { overflow: hidden; }
.scn { position: fixed; inset: 0; z-index: 2147483000; display: flex; flex-direction: column;
  background: #000; color: #fff; overscroll-behavior: contain; -webkit-user-select: none; user-select: none;
  -webkit-tap-highlight-color: transparent; font-family: inherit; outline: none;
  animation: scn-in .18s ease-out; }
.scn button { font: inherit; color: inherit; cursor: pointer; -webkit-tap-highlight-color: transparent; }
.scn-video { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; background: #000; }
.scn-top { position: relative; z-index: 3; display: flex; align-items: center; justify-content: space-between; gap: 12px;
  padding: calc(env(safe-area-inset-top, 0px) + 10px) 14px 12px;
  background: linear-gradient(rgba(0,0,0,.65), rgba(0,0,0,0)); }
.scn-title { font-size: 17px; font-weight: 600; letter-spacing: -.01em; }
.scn-btn { width: 44px; height: 44px; flex: none; border-radius: 50%; border: 0; display: grid; place-items: center;
  background: rgba(255,255,255,.16); -webkit-backdrop-filter: blur(14px); backdrop-filter: blur(14px);
  transition: background .15s, color .15s, transform .1s; }
.scn-btn:active, .scn-action:active { transform: scale(.96); }
.scn-btn.on { background: #fff; color: #000; }
.scn-btn.is-hidden { visibility: hidden; pointer-events: none; }
.scn-stage { position: relative; z-index: 2; flex: 1; min-height: 0; display: flex; flex-direction: column;
  align-items: center; justify-content: center; padding: 0 24px; }
.scn-frame { position: relative; width: min(80vw, 340px); aspect-ratio: 16 / 10; border-radius: 18px;
  box-shadow: 0 0 0 200vmax rgba(0,0,0,.55); transition: transform .2s ease, box-shadow .2s; }
.scn-c { position: absolute; width: 30px; height: 30px; border: 3px solid #fff; transition: border-color .15s; }
.scn-c.tl { top: 0; left: 0; border-right: 0; border-bottom: 0; border-top-left-radius: 18px; }
.scn-c.tr { top: 0; right: 0; border-left: 0; border-bottom: 0; border-top-right-radius: 18px; }
.scn-c.bl { bottom: 0; left: 0; border-right: 0; border-top: 0; border-bottom-left-radius: 18px; }
.scn-c.br { bottom: 0; right: 0; border-left: 0; border-top: 0; border-bottom-right-radius: 18px; }
.scn-line { position: absolute; left: 7%; right: 7%; top: 50%; height: 2px; border-radius: 2px;
  background: var(--accent, #fff); box-shadow: 0 0 12px 2px rgba(255,255,255,.55);
  animation: scn-sweep 2.2s ease-in-out infinite; }
html[data-accent="mono"] .scn-line { background: #fff; }
.scn-hint { margin: 22px 0 0; font-size: 15px; line-height: 1.35; text-align: center; color: rgba(255,255,255,.88);
  text-shadow: 0 1px 6px rgba(0,0,0,.6); min-height: 21px; }
.scn[data-state="starting"] .scn-line, .scn[data-state="paused"] .scn-line { display: none; }
.scn[data-state="error"] .scn-frame, .scn[data-state="error"] .scn-hint,
.scn[data-state="paused"] .scn-frame, .scn[data-state="paused"] .scn-hint { display: none; }
.scn-frame.is-found { transform: scale(1.03); }
.scn-frame.is-found .scn-c { border-color: var(--success, #30d158); }
.scn-frame.is-found .scn-line { display: none; }
.scn-msg { width: 100%; max-width: 340px; padding: 24px 22px; border-radius: 22px; text-align: center;
  background: rgba(28,28,30,.94); -webkit-backdrop-filter: blur(20px); backdrop-filter: blur(20px); }
.scn-msg[hidden], .scn-sheet[hidden], .scn-busy[hidden], .scn-err[hidden] { display: none; }
.scn-msg-icon { width: 52px; height: 52px; margin: 0 auto 14px; border-radius: 50%; display: grid; place-items: center;
  background: rgba(255,255,255,.1); }
.scn-msg-title { font-size: 17px; font-weight: 600; margin: 0 0 6px; }
.scn-msg-text { font-size: 15px; line-height: 1.4; color: rgba(255,255,255,.7); margin: 0; }
.scn-msg-btn { margin-top: 18px; min-height: 44px; padding: 0 20px; border: 0; border-radius: 12px;
  background: #fff; color: #000 !important; font-size: 15px; font-weight: 600; }
.scn-bottom { position: relative; z-index: 3; display: flex; gap: 10px;
  padding: 16px 16px calc(env(safe-area-inset-bottom, 0px) + 16px);
  background: linear-gradient(rgba(0,0,0,0), rgba(0,0,0,.7)); }
.scn-action { flex: 1; min-height: 52px; padding: 0 12px; border: 0; border-radius: 14px; display: flex;
  align-items: center; justify-content: center; gap: 8px; font-size: 15px; font-weight: 600;
  background: rgba(255,255,255,.16); -webkit-backdrop-filter: blur(14px); backdrop-filter: blur(14px);
  transition: transform .1s; white-space: nowrap; }
.scn-file { position: absolute; width: 1px; height: 1px; opacity: 0; pointer-events: none; }
.scn-note { position: absolute; z-index: 4; left: 50%; bottom: calc(env(safe-area-inset-bottom, 0px) + 96px);
  transform: translate(-50%, 8px); width: max-content; max-width: calc(100% - 32px); padding: 12px 16px;
  border-radius: 14px; background: rgba(28,28,30,.96); font-size: 14px; line-height: 1.35; text-align: center;
  opacity: 0; pointer-events: none; transition: opacity .2s, transform .2s; }
.scn-note.show { opacity: 1; transform: translate(-50%, 0); }
.scn-sheet { position: absolute; inset: 0; z-index: 5; background: rgba(0,0,0,.6); }
.scn-card { position: absolute; left: 12px; right: 12px; top: calc(env(safe-area-inset-top, 0px) + 66px);
  max-width: 420px; margin: 0 auto; padding: 18px; border-radius: 20px; background: #1c1c1e;
  box-shadow: 0 20px 60px rgba(0,0,0,.6); animation: scn-drop .2s ease-out; }
.scn-card label { display: block; font-size: 15px; font-weight: 600; margin-bottom: 10px; }
.scn-input { box-sizing: border-box; width: 100%; height: 54px; padding: 0 14px; border-radius: 12px;
  border: 1px solid rgba(255,255,255,.18); background: #000; color: #fff; font: inherit; font-size: 22px;
  letter-spacing: .08em; font-variant-numeric: tabular-nums; outline: none; -webkit-user-select: text; user-select: text; }
.scn-input:focus { border-color: rgba(255,255,255,.55); }
.scn-err { margin: 8px 2px 0; font-size: 14px; color: var(--danger, #ff453a); }
.scn-help { margin: 8px 2px 0; font-size: 13px; color: rgba(255,255,255,.5); }
.scn-row { display: flex; gap: 10px; margin-top: 16px; }
.scn-row button { flex: 1; min-height: 48px; border: 0; border-radius: 12px; font-size: 16px; font-weight: 600; }
.scn-ghost { background: rgba(255,255,255,.12); }
.scn-primary { background: #fff; color: #000 !important; }
.scn-busy { position: absolute; inset: 0; z-index: 6; display: grid; place-content: center; justify-items: center; gap: 14px;
  background: rgba(0,0,0,.72); font-size: 15px; }
.scn-spin { width: 30px; height: 30px; border-radius: 50%; border: 3px solid rgba(255,255,255,.25);
  border-top-color: #fff; animation: scn-rot .8s linear infinite; }
.scn-hint .scn-spin { display: inline-block; width: 14px; height: 14px; border-width: 2px; vertical-align: -2px; margin-right: 8px; }
@keyframes scn-sweep { 0% { top: 12%; } 50% { top: 88%; } 100% { top: 12%; } }
@keyframes scn-rot { to { transform: rotate(360deg); } }
@keyframes scn-in { from { opacity: 0; } to { opacity: 1; } }
@keyframes scn-drop { from { opacity: 0; transform: translateY(-8px); } to { opacity: 1; transform: none; } }
@media (prefers-reduced-motion: reduce) {
  .scn, .scn-card { animation: none; }
  .scn-line { animation: none; top: 50%; opacity: .8; }
}
`;

function injectStyle() {
  if (document.getElementById('scanner-style')) return;
  const style = document.createElement('style');
  style.id = 'scanner-style';
  style.textContent = STYLE;
  document.head.appendChild(style);
}

/* =========================================================================
   Overlay-Markup
   ========================================================================= */

function overlayHtml() {
  return `
  <div class="scn" role="dialog" aria-modal="true" aria-label="Barcode scannen" tabindex="-1" data-state="starting">
    <video class="scn-video" playsinline webkit-playsinline muted autoplay disablepictureinpicture></video>
    <div class="scn-top">
      <button type="button" class="scn-btn" data-act="close" aria-label="Schließen">${icon('x', { size: 22 })}</button>
      <div class="scn-title">Barcode scannen</div>
      <button type="button" class="scn-btn is-hidden" data-act="torch" aria-label="Taschenlampe" aria-pressed="false">${icon('sun', { size: 22 })}</button>
    </div>
    <div class="scn-stage">
      <div class="scn-frame">
        <span class="scn-c tl"></span><span class="scn-c tr"></span><span class="scn-c bl"></span><span class="scn-c br"></span>
        <div class="scn-line"></div>
      </div>
      <p class="scn-hint" aria-live="polite"></p>
      <div class="scn-msg" hidden role="alert">
        <div class="scn-msg-icon">${icon('camera', { size: 26 })}</div>
        <p class="scn-msg-title"></p>
        <p class="scn-msg-text"></p>
        <button type="button" class="scn-msg-btn" data-act="retry"></button>
      </div>
    </div>
    <div class="scn-bottom">
      <button type="button" class="scn-action" data-act="manual">${icon('edit', { size: 20 })}<span>Code eintippen</span></button>
      <button type="button" class="scn-action" data-act="photo">${icon('camera', { size: 20 })}<span>Foto verwenden</span></button>
    </div>
    <input class="scn-file" type="file" accept="image/*" capture="environment" tabindex="-1" aria-hidden="true">
    <div class="scn-note" role="status" aria-live="polite"></div>
    <div class="scn-sheet" hidden>
      <form class="scn-card" novalidate autocomplete="off">
        <label for="scn-code-input">Barcode eintippen</label>
        <input id="scn-code-input" class="scn-input" type="text" inputmode="numeric" pattern="[0-9]*"
          maxlength="16" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false"
          enterkeyhint="done" placeholder="z. B. 4012345678901">
        <p class="scn-err" hidden></p>
        <p class="scn-help">Die Ziffern stehen unter den Strichen (8, 12 oder 13 Stellen).</p>
        <div class="scn-row">
          <button type="button" class="scn-ghost" data-act="manual-cancel">Abbrechen</button>
          <button type="submit" class="scn-primary">Übernehmen</button>
        </div>
      </form>
    </div>
    <div class="scn-busy" hidden><div class="scn-spin"></div><div>Foto wird gelesen …</div></div>
  </div>`;
}

const ERRORS = {
  insecure: {
    title: 'Kamera braucht HTTPS',
    text: 'Der Kamera-Zugriff klappt nur, wenn die App über https:// geöffnet ist. Tipp den Code ein oder nimm ein Foto auf.',
    retry: false
  },
  unsupported: {
    title: 'Keine Kamera verfügbar',
    text: 'Dein Browser erlaubt hier keinen Kamera-Zugriff. Tipp den Code ein oder nimm ein Foto auf.',
    retry: false
  },
  denied: {
    title: 'Kein Kamera-Zugriff',
    text: 'Erlaube den Zugriff auf die Kamera (iPhone: Einstellungen › Safari › Kamera) und versuch es nochmal – oder tipp den Code ein.',
    retry: true
  },
  notfound: {
    title: 'Keine Kamera gefunden',
    text: 'Es wurde keine Kamera erkannt. Tipp den Code ein oder wähle ein Foto.',
    retry: true
  },
  busy: {
    title: 'Kamera ist belegt',
    text: 'Eine andere App nutzt gerade die Kamera. Schließ sie und versuch es nochmal.',
    retry: true
  },
  lib: {
    title: 'Scanner nicht geladen',
    text: 'Der Barcode-Scanner konnte nicht geladen werden – bist du offline? Tipp den Code einfach ein.',
    retry: true
  },
  generic: {
    title: 'Kamera-Fehler',
    text: 'Die Kamera ließ sich nicht starten. Versuch es nochmal oder tipp den Code ein.',
    retry: true
  },
  paused: {
    title: 'Kamera pausiert',
    text: 'Tippe auf „Kamera starten“, um weiter zu scannen.',
    retry: true,
    retryText: 'Kamera starten'
  }
};

function classifyCameraError(err) {
  switch (err?.name) {
    case 'NotAllowedError':
    case 'PermissionDeniedError':
    case 'SecurityError':
      return 'denied';
    case 'NotFoundError':
    case 'DevicesNotFoundError':
    case 'OverconstrainedError':
    case 'ConstraintNotSatisfiedError':
      return 'notfound';
    case 'NotReadableError':
    case 'TrackStartError':
    case 'AbortError':
      return 'busy';
    default:
      return 'generic';
  }
}

/* =========================================================================
   Scan-Session
   ========================================================================= */

let activeScan = null;

/**
 * Öffnet den Vollbild-Scanner.
 * @returns {Promise<string|null>} erkannter/eingegebener Barcode oder null bei Abbruch.
 */
export async function scanBarcode() {
  if (activeScan) return activeScan;
  activeScan = new Promise((resolve) => {
    try {
      runSession(resolve);
    } catch (err) {
      console.error('Scanner konnte nicht geöffnet werden', err);
      resolve(null);
    }
  }).finally(() => { activeScan = null; });
  return activeScan;
}

function runSession(resolve) {
  injectStyle();

  const tpl = document.createElement('template');
  tpl.innerHTML = overlayHtml().trim();
  const root = tpl.content.firstElementChild;
  const $ = (sel) => root.querySelector(sel);

  const video = $('.scn-video');
  const frame = $('.scn-frame');
  const hint = $('.scn-hint');
  const msg = $('.scn-msg');
  const msgTitle = $('.scn-msg-title');
  const msgText = $('.scn-msg-text');
  const msgBtn = $('.scn-msg-btn');
  const torchBtn = $('[data-act="torch"]');
  const fileInput = $('.scn-file');
  const note = $('.scn-note');
  const sheet = $('.scn-sheet');
  const form = $('.scn-card');
  const input = $('.scn-input');
  const errEl = $('.scn-err');
  const busyEl = $('.scn-busy');

  video.muted = true;
  video.defaultMuted = true;
  video.playsInline = true;
  video.autoplay = true;
  video.setAttribute('muted', '');

  const { canvas, ctx } = create2dCanvas();
  const prevFocus = document.activeElement;

  let state = 'starting';       // starting | running | paused | error | done
  let disposed = false;
  let settled = false;
  let stream = null;
  let track = null;
  let torchOn = false;
  let startToken = 0;
  let loopTimer = 0;
  let healthTimer = 0;
  let noteTimer = 0;
  let finishTimer = 0;
  let resumeTimer = 0;
  let scanning = false;
  let tick = 0;
  let nativeErrors = 0;
  let lastRead = { code: '', at: 0 };
  let liveDecoder = null;       // { kind:'native', detect } | { kind:'zxing', decodeCanvas }
  let photoDecoder = null;
  let photoPicking = false;
  let photoBusy = false;
  let pausedByVisibility = false;

  let liveDecoderPromise = null;

  function loadLiveDecoder() {
    if (!liveDecoderPromise) {
      liveDecoderPromise = (async () => {
        const native = await createNativeDetector();
        if (native) return native;
        return createZXingDecoder(await loadZXing());
      })();
      // Bei Fehler beim nächsten Versuch neu laden
      liveDecoderPromise.catch(() => { liveDecoderPromise = null; });
    }
    return liveDecoderPromise;
  }

  // Decoder schon laden, während die Kamera-Berechtigung abgefragt wird.
  loadLiveDecoder().catch(() => { /* wird beim Start behandelt */ });

  /* ---------- UI-Zustände ---------- */

  function setState(next) {
    state = next;
    root.dataset.state = next;
  }

  function setHint(text, spinner = false) {
    hint.innerHTML = (spinner ? '<span class="scn-spin"></span>' : '') + esc(text);
  }

  function showMessage(kind) {
    const m = ERRORS[kind] || ERRORS.generic;
    msgTitle.textContent = m.title;
    msgText.textContent = m.text;
    msgBtn.hidden = !m.retry;
    msgBtn.textContent = m.retryText || 'Nochmal versuchen';
    msg.hidden = false;
  }

  function hideMessage() {
    msg.hidden = true;
  }

  function showError(kind) {
    if (disposed) return;
    stopLoop();
    stopStream();
    setState(kind === 'paused' ? 'paused' : 'error');
    showMessage(kind);
  }

  function showNote(text, ms = 3500) {
    clearTimeout(noteTimer);
    note.textContent = text;
    note.classList.add('show');
    noteTimer = setTimeout(() => note.classList.remove('show'), ms);
  }

  /* ---------- Kamera ---------- */

  function stopStream() {
    const s = stream;
    stream = null;
    track = null;
    torchOn = false;
    torchBtn.classList.add('is-hidden');
    torchBtn.classList.remove('on');
    torchBtn.setAttribute('aria-pressed', 'false');
    if (s) {
      for (const t of s.getTracks()) {
        try { t.stop(); } catch { /* ignorieren */ }
      }
    }
    try { video.pause(); } catch { /* ignorieren */ }
    try { video.srcObject = null; } catch { /* ignorieren */ }
  }

  function waitForVideo() {
    return new Promise((resolve) => {
      if (video.readyState >= 2 && video.videoWidth) return resolve();
      const done = () => {
        clearTimeout(t);
        video.removeEventListener('loadeddata', done);
        video.removeEventListener('playing', done);
        resolve();
      };
      const t = setTimeout(done, 4000);
      video.addEventListener('loadeddata', done);
      video.addEventListener('playing', done);
    });
  }

  async function tuneTrack(t) {
    let caps = {};
    try { caps = t.getCapabilities ? t.getCapabilities() || {} : {}; } catch { caps = {}; }

    if (caps.torch) torchBtn.classList.remove('is-hidden');

    if (Array.isArray(caps.focusMode) && caps.focusMode.includes('continuous')) {
      try { await t.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }); } catch { /* optional */ }
    }
    // Leichter Zoom hilft Kameras mit großer Naheinstellgrenze (z. B. iPhone Pro), scharf zu stellen.
    if (caps.zoom && typeof caps.zoom.max === 'number' && caps.zoom.max >= 2 && (caps.zoom.min ?? 1) <= 1.5) {
      try { await t.applyConstraints({ advanced: [{ zoom: 1.5 }] }); } catch { /* optional */ }
    }
  }

  async function getStream() {
    try {
      return await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false
      });
    } catch (err) {
      if (err?.name === 'OverconstrainedError' || err?.name === 'ConstraintNotSatisfiedError') {
        return navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      }
      throw err;
    }
  }

  async function startCamera() {
    if (disposed) return;
    const token = ++startToken;
    stopLoop();
    stopStream();
    hideMessage();
    setState('starting');
    setHint('Kamera wird gestartet …', true);
    pausedByVisibility = false;

    if (!window.isSecureContext) return showError('insecure');
    if (!navigator.mediaDevices?.getUserMedia) return showError('unsupported');

    let s;
    try {
      s = await getStream();
    } catch (err) {
      if (disposed || token !== startToken) return;
      return showError(classifyCameraError(err));
    }
    if (disposed || token !== startToken) {
      s.getTracks().forEach((t) => { try { t.stop(); } catch { /* ignorieren */ } });
      return;
    }

    stream = s;
    track = s.getVideoTracks()[0] || null;
    video.srcObject = s;
    try {
      await Promise.race([video.play(), new Promise((r) => setTimeout(r, 3000))]);
    } catch { /* autoplay (muted) startet trotzdem, sobald Daten da sind */ }
    await waitForVideo();
    if (disposed || token !== startToken) return;

    if (track) tuneTrack(track);

    if (!liveDecoder) {
      setHint('Scanner wird geladen …', true);
      try {
        liveDecoder = await loadLiveDecoder();
      } catch {
        if (disposed || token !== startToken) return;
        return showError('lib');
      }
      if (disposed || token !== startToken) return;
    }

    setState('running');
    setHint('Barcode in den Rahmen halten');
    scheduleScan(60);
  }

  function pauseCamera() {
    startToken++;
    stopLoop();
    stopStream();
    if (state !== 'error') setState('paused');
  }

  /* ---------- Scan-Loop ---------- */

  function stopLoop() {
    clearTimeout(loopTimer);
    loopTimer = 0;
  }

  function scheduleScan(delay = SCAN_INTERVAL) {
    stopLoop();
    if (disposed || state !== 'running') return;
    loopTimer = setTimeout(scanTick, delay);
  }

  // Videobereich, der dem Zielrahmen auf dem Bildschirm entspricht (object-fit: cover).
  function frameRegion() {
    const vw = video.videoWidth;
    const vh = video.videoHeight;
    const vr = video.getBoundingClientRect();
    const fr = frame.getBoundingClientRect();
    if (!vr.width || !vr.height || !fr.width) return { sx: 0, sy: 0, sw: vw, sh: vh };
    const scale = Math.max(vr.width / vw, vr.height / vh);
    const ox = (vr.width - vw * scale) / 2;
    const oy = (vr.height - vh * scale) / 2;
    const padX = fr.width * 0.15;
    const padY = fr.height * 0.35;
    let sx = (fr.left - vr.left - padX - ox) / scale;
    let sy = (fr.top - vr.top - padY - oy) / scale;
    let sw = (fr.width + padX * 2) / scale;
    let sh = (fr.height + padY * 2) / scale;
    sx = Math.max(0, sx);
    sy = Math.max(0, sy);
    sw = Math.min(vw - sx, sw);
    sh = Math.min(vh - sy, sh);
    if (sw < 40 || sh < 20) return { sx: 0, sy: 0, sw: vw, sh: vh };
    return { sx, sy, sw, sh };
  }

  function decodeVideoFrame() {
    const vw = video.videoWidth;
    const vh = video.videoHeight;
    // Meist nur den Rahmenbereich, jeder dritte Durchlauf das ganze Bild.
    const full = tick++ % 3 === 2;
    const r = full ? { sx: 0, sy: 0, sw: vw, sh: vh } : frameRegion();
    const maxW = full ? 720 : 960;
    const scale = Math.min(1, maxW / r.sw);
    sizeCanvas(canvas, r.sw * scale, r.sh * scale);
    ctx.drawImage(video, r.sx, r.sy, r.sw, r.sh, 0, 0, canvas.width, canvas.height);
    const hit = liveDecoder.decodeCanvas(canvas);
    return hit ? [hit] : [];
  }

  async function scanTick() {
    loopTimer = 0;
    if (disposed || state !== 'running' || scanning || !liveDecoder) return;
    if (photoBusy) return scheduleScan(300);
    if (video.readyState < 2 || !video.videoWidth) return scheduleScan();

    scanning = true;
    let hits = [];
    try {
      if (liveDecoder.kind === 'native') {
        hits = await liveDecoder.detect(video);
        nativeErrors = 0;
      } else {
        hits = decodeVideoFrame();
      }
    } catch {
      if (liveDecoder.kind === 'native' && ++nativeErrors >= 5) {
        // Nativer Detector streikt → auf ZXing umsteigen
        try {
          liveDecoder = createZXingDecoder(await loadZXing());
        } catch {
          scanning = false;
          if (!disposed) showError('lib');
          return;
        }
      }
    }
    scanning = false;
    if (disposed || state !== 'running') return;

    for (const h of hits) {
      if (handleRead(h)) return;
    }
    scheduleScan();
  }

  // true = Code akzeptiert
  function handleRead({ text, format }) {
    const code = normalizeBarcode(text, format);
    if (!isValidEan(code)) return false;
    const now = Date.now();
    const repeated = lastRead.code === code && now - lastRead.at < CONFIRM_WINDOW;
    lastRead = { code, at: now };
    // 13-stellig mit gültiger Prüfziffer reicht einmal; kurze EAN-8 erst nach 2 gleichen Lesungen.
    if (code.length === 13 || repeated) {
      succeed(code, true);
      return true;
    }
    return false;
  }

  /* ---------- Abschluss ---------- */

  function succeed(code, animate) {
    if (settled || state === 'done') return;
    setState('done');
    stopLoop();
    stopStream();
    try { navigator.vibrate?.(40); } catch { /* ignorieren */ }
    if (animate) {
      frame.classList.add('is-found');
      setHint(`Erkannt: ${code}`);
      finishTimer = setTimeout(() => finish(code), 260);
    } else {
      finish(code);
    }
  }

  function finish(result) {
    if (settled) return;
    settled = true;
    cleanup();
    resolve(result);
  }

  function cleanup() {
    disposed = true;
    startToken++;
    stopLoop();
    clearInterval(healthTimer);
    clearTimeout(noteTimer);
    clearTimeout(finishTimer);
    clearTimeout(resumeTimer);
    try { stopStream(); } catch { /* ignorieren */ }
    document.removeEventListener('visibilitychange', onVisibility);
    document.removeEventListener('keydown', onKeydown, true);
    window.removeEventListener('focus', onWindowFocus);
    root.removeEventListener('click', onClick);
    form.removeEventListener('submit', onManualSubmit);
    input.removeEventListener('input', onManualInput);
    fileInput.removeEventListener('change', onFileChange);
    fileInput.removeEventListener('cancel', onFileCancel);
    sheet.removeEventListener('click', onSheetClick);
    document.documentElement.classList.remove('scn-open');
    try { canvas.width = 0; canvas.height = 0; } catch { /* ignorieren */ }
    root.remove();
    if (prevFocus && typeof prevFocus.focus === 'function' && document.contains(prevFocus)) {
      try { prevFocus.focus({ preventScroll: true }); } catch { /* ignorieren */ }
    }
  }

  /* ---------- Taschenlampe ---------- */

  async function toggleTorch() {
    if (!track) return;
    const next = !torchOn;
    try {
      await track.applyConstraints({ advanced: [{ torch: next }] });
      torchOn = next;
      torchBtn.classList.toggle('on', next);
      torchBtn.setAttribute('aria-pressed', String(next));
    } catch {
      torchBtn.classList.add('is-hidden');
      showNote('Taschenlampe wird hier nicht unterstützt.');
    }
  }

  /* ---------- Manuelle Eingabe ---------- */

  function openManual() {
    sheet.hidden = false;
    errEl.hidden = true;
    input.value = '';
    // synchron im Tap-Handler fokussieren, sonst öffnet iOS die Tastatur nicht
    try { input.focus({ preventScroll: true }); } catch { input.focus(); }
  }

  function closeManual() {
    sheet.hidden = true;
    input.blur();
    try { root.focus({ preventScroll: true }); } catch { /* ignorieren */ }
  }

  function manualError(text) {
    errEl.textContent = text;
    errEl.hidden = false;
    try { navigator.vibrate?.([20, 40, 20]); } catch { /* ignorieren */ }
  }

  function onManualInput() {
    const digits = input.value.replace(/\D/g, '');
    if (digits !== input.value) input.value = digits;
    errEl.hidden = true;
  }

  function onManualSubmit(e) {
    e.preventDefault();
    const digits = input.value.replace(/\D/g, '');
    if (!digits) return manualError('Gib die Ziffern unter dem Barcode ein.');
    if (digits.length !== 8 && digits.length !== 12 && digits.length !== 13) {
      return manualError(`Ein Barcode hat 8, 12 oder 13 Ziffern – du hast ${digits.length}.`);
    }
    const code = normalizeBarcode(digits);
    if (!isValidEan(code)) return manualError('Die Prüfziffer passt nicht – vertippt?');
    input.blur();
    succeed(code, false);
  }

  function onSheetClick(e) {
    if (e.target === sheet) closeManual();
  }

  /* ---------- Foto ---------- */

  function openPhotoPicker() {
    if (photoBusy) return;
    fileInput.value = '';
    photoPicking = true;
    // Kamera freigeben, damit iOS die System-Kamera öffnen kann.
    if (state === 'running' || state === 'starting') {
      pauseCamera();
      showMessage('paused');
    }
    try {
      fileInput.click();
    } catch {
      photoPicking = false;
      resumeAfterPhoto();
    }
  }

  function resumeAfterPhoto() {
    clearTimeout(resumeTimer);
    if (disposed || settled || photoBusy) return;
    if (state === 'paused') {
      if (document.visibilityState === 'hidden') {
        pausedByVisibility = true;
        return;
      }
      startCamera();
    }
  }

  function scheduleResumeCheck() {
    if (!photoPicking) return;
    clearTimeout(resumeTimer);
    // Falls kein 'change' kommt (Auswahl abgebrochen), Kamera wieder starten.
    resumeTimer = setTimeout(() => {
      if (!photoPicking || photoBusy) return;
      photoPicking = false;
      resumeAfterPhoto();
    }, 1200);
  }

  function onFileCancel() {
    photoPicking = false;
    resumeAfterPhoto();
  }

  async function getPhotoDecoders() {
    const list = [];
    const native = await createNativeDetector();
    if (native) list.push(native);
    try {
      if (!photoDecoder) photoDecoder = createZXingDecoder(await loadZXing(), { tryHarder: true });
      list.push(photoDecoder);
    } catch {
      if (!list.length) throw new Error('lib');
    }
    return list;
  }

  async function decodePhoto(file) {
    const decoders = await getPhotoDecoders();
    const img = await loadImageSource(file);
    const { canvas: pc, ctx: pctx } = create2dCanvas();
    try {
      const longSide = Math.max(img.width, img.height);
      const sizes = [1600, 1000, 2400].filter((s, i) => i === 0 || s < longSide * 1.05);
      for (const target of sizes) {
        const scale = Math.min(1, target / longSide);
        sizeCanvas(pc, img.width * scale, img.height * scale);
        pctx.drawImage(img.source, 0, 0, pc.width, pc.height);
        for (const dec of decoders) {
          if (disposed) return null;
          let hits = [];
          try {
            if (dec.kind === 'native') {
              hits = await dec.detect(pc);
            } else {
              const hit = dec.decodeCanvas(pc);
              hits = hit ? [hit] : [];
            }
          } catch {
            hits = [];
          }
          for (const h of hits) {
            const code = normalizeBarcode(h.text, h.format);
            if (isValidEan(code)) return code;
          }
          // Event-Loop kurz freigeben, damit der Spinner flüssig bleibt
          await new Promise((r) => setTimeout(r, 0));
        }
      }
      return null;
    } finally {
      try { img.release(); } catch { /* ignorieren */ }
      pc.width = 0;
      pc.height = 0;
    }
  }

  async function onFileChange() {
    photoPicking = false;
    clearTimeout(resumeTimer);
    const file = fileInput.files && fileInput.files[0];
    fileInput.value = '';
    if (!file) return resumeAfterPhoto();

    photoBusy = true;
    busyEl.hidden = false;
    let code = null;
    let failKind = '';
    try {
      code = await decodePhoto(file);
    } catch (err) {
      failKind = err?.message === 'lib' ? 'lib' : 'read';
    }
    photoBusy = false;
    if (disposed) return;
    busyEl.hidden = true;

    if (code) return succeed(code, false);

    if (failKind === 'lib') {
      showNote('Der Scanner konnte nicht geladen werden – bist du offline? Tipp den Code ein.', 5000);
    } else if (failKind === 'read') {
      showNote('Das Foto konnte nicht gelesen werden. Probier ein anderes.', 4500);
    } else {
      showNote('Kein Barcode im Foto erkannt. Geh näher ran, achte auf Schärfe – oder tipp den Code ein.', 5000);
    }
    resumeAfterPhoto();
  }

  /* ---------- Events ---------- */

  function onClick(e) {
    const btn = e.target.closest('[data-act]');
    if (!btn || !root.contains(btn)) return;
    switch (btn.dataset.act) {
      case 'close': finish(null); break;
      case 'torch': toggleTorch(); break;
      case 'manual': openManual(); break;
      case 'manual-cancel': closeManual(); break;
      case 'photo': openPhotoPicker(); break;
      case 'retry': startCamera(); break;
      default: break;
    }
  }

  function onKeydown(e) {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    if (!sheet.hidden) closeManual();
    else finish(null);
  }

  function onVisibility() {
    if (disposed) return;
    if (document.visibilityState === 'hidden') {
      if (state === 'running' || state === 'starting') {
        pausedByVisibility = true;
        pauseCamera();
      }
    } else {
      if (photoPicking) return scheduleResumeCheck();
      if (pausedByVisibility && !photoBusy) startCamera();
    }
  }

  function onWindowFocus() {
    if (photoPicking) scheduleResumeCheck();
  }

  function healthCheck() {
    if (disposed || state !== 'running') return;
    // iOS beendet den Track bei Unterbrechungen (Anruf, Kontrollzentrum …) → neu starten
    if (!track || track.readyState === 'ended') startCamera();
  }

  root.addEventListener('click', onClick);
  form.addEventListener('submit', onManualSubmit);
  input.addEventListener('input', onManualInput);
  fileInput.addEventListener('change', onFileChange);
  fileInput.addEventListener('cancel', onFileCancel);
  sheet.addEventListener('click', onSheetClick);
  document.addEventListener('visibilitychange', onVisibility);
  document.addEventListener('keydown', onKeydown, true);
  window.addEventListener('focus', onWindowFocus);
  healthTimer = setInterval(healthCheck, 1000);

  document.documentElement.classList.add('scn-open');
  document.body.appendChild(root);
  try { root.focus({ preventScroll: true }); } catch { /* ignorieren */ }

  startCamera().catch((err) => {
    console.error('Scanner-Start fehlgeschlagen', err);
    if (!disposed) showError('generic');
  });
}
