// Barcode-Scanner: Vollbild-Overlay mit Kamera, nativer BarcodeDetector oder ZXing-Fallback (iOS),
// manuelle Eingabe und Foto-Decodierung.
//
// export async function scanBarcode()   → Promise<string|null>  (EAN-13/EAN-8, UPC wird zu EAN-13 normalisiert)
// export function isValidEan(code)      → Boolean (EAN-13 / EAN-8 / UPC-A Prüfziffer)
// export function normalizeBarcode(code)→ String (nur Ziffern, UPC-A/UPC-E → EAN-13)
//
// iOS/WebKit (Safari & Homescreen-PWA): keine applyConstraints (zoom/focus/torch frieren den Track ein),
// nur { facingMode: 'environment' }, Video-Element im Haupt-Dokument mit playsinline/muted/autoplay
// VOR srcObject, play() erst nach loadedmetadata, keine Animation/backdrop-filter über dem Video.
// Watchdog: kommt nach 3 s kein Bild, einmal mit neuem Stream versuchen, dann Foto-Weg anbieten.

import { esc } from '../core/ui.js';
import { icon } from '../core/icons.js';

const ZXING_URL = 'https://unpkg.com/@zxing/library@0.21.3/umd/index.min.js';
const ZXING_SRI = 'sha384-BzBxP10ZE72aitqj5UMmUsbKFliP/DZqA8Wq+BNNhlIJDGoEd1tpkMYXOg9+n6sB';
const NATIVE_FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e'];
const SCAN_INTERVAL = 150;
const CONFIRM_WINDOW = 2500;
const WATCHDOG_MS = 3000;
const MAX_AUTO_RESTARTS = 3;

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
   Plattform
   ========================================================================= */

function platformInfo() {
  const nav = typeof navigator !== 'undefined' ? navigator : {};
  const ua = String(nav.userAgent || '');
  const ios = /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && (nav.maxTouchPoints || 0) > 1);
  let standalone = nav.standalone === true;
  try {
    if (!standalone && typeof window !== 'undefined' && window.matchMedia) {
      standalone = window.matchMedia('(display-mode: standalone)').matches;
    }
  } catch { /* ignorieren */ }
  const m = ua.match(/OS (\d+)[_.](\d+)/) || ua.match(/Version\/(\d+)\.(\d+)/);
  return { ios, standalone, version: m ? `${m[1]}.${m[2]}` : '' };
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

// ZXing 0.21.3 (UMD): MultiFormatReader.setHints/decodeWithState/reset, BinaryBitmap,
// HybridBinarizer, GlobalHistogramBinarizer, HTMLCanvasElementLuminanceSource(canvas),
// RGBLuminanceSource(Uint8ClampedArray-Graustufen, width, height), DecodeHintType.TRY_HARDER.
function createZXingDecoder(Z, { tryHarder = false } = {}) {
  const hints = new Map();
  hints.set(Z.DecodeHintType.POSSIBLE_FORMATS, [
    Z.BarcodeFormat.EAN_13, Z.BarcodeFormat.EAN_8, Z.BarcodeFormat.UPC_A, Z.BarcodeFormat.UPC_E
  ]);
  if (tryHarder) hints.set(Z.DecodeHintType.TRY_HARDER, true);
  const reader = new Z.MultiFormatReader();
  reader.setHints(hints);

  function decodeBitmap(bitmap) {
    try {
      const result = reader.decodeWithState(bitmap);
      if (!result) return null;
      return { text: String(result.getText() || ''), format: zxFormatName(Z, result.getBarcodeFormat()) };
    } catch {
      // NotFound-/Checksum-/FormatException: kein lesbarer Code
      return null;
    } finally {
      try { reader.reset(); } catch { /* ignorieren */ }
    }
  }

  function decodeSource(source, both) {
    const hybrid = decodeBitmap(new Z.BinaryBitmap(new Z.HybridBinarizer(source)));
    if (hybrid || !both) return hybrid;
    return decodeBitmap(new Z.BinaryBitmap(new Z.GlobalHistogramBinarizer(source)));
  }

  return {
    kind: 'zxing',
    // binarizer: 'hybrid' | 'global' | 'both'
    decodeCanvas(canvas, binarizer = 'hybrid') {
      let source;
      try { source = new Z.HTMLCanvasElementLuminanceSource(canvas); } catch { return null; }
      if (binarizer === 'global') {
        return decodeBitmap(new Z.BinaryBitmap(new Z.GlobalHistogramBinarizer(source)));
      }
      return decodeSource(source, binarizer === 'both');
    },
    decodeLuminance(lum, width, height) {
      let source;
      try { source = new Z.RGBLuminanceSource(lum, width, height); } catch { return null; }
      return decodeSource(source, true);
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
    } catch { /* Fallback über <img> (berücksichtigt EXIF-Drehung in Safari) */ }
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

// Versuchsplan für Fotos: Größe (lange Seite), Ausschnitt (Mitte), Drehung, Kontrastverstärkung.
function photoPlans(width, height) {
  const long = Math.max(width, height);
  const plans = [
    { size: 1600, crop: 1, rot: 0, enhance: false },
    { size: 1400, crop: 0.6, rot: 0, enhance: false },
    { size: 1600, crop: 1, rot: 0, enhance: true },
    { size: 1000, crop: 1, rot: 0, enhance: false },
    { size: 1400, crop: 0.6, rot: 90, enhance: true },
    { size: 1400, crop: 0.6, rot: 0, enhance: true },
    { size: 1400, crop: 0.35, rot: 0, enhance: true },
    { size: 700, crop: 1, rot: 0, enhance: true }
  ];
  if (long > 1900) plans.push({ size: 2400, crop: 1, rot: 0, enhance: false });
  return plans;
}

function renderPlan(canvas, ctx, img, plan) {
  const cw = img.width * plan.crop;
  const ch = img.height * plan.crop;
  const sx = (img.width - cw) / 2;
  const sy = (img.height - ch) / 2;
  const scale = Math.min(2, plan.size / Math.max(cw, ch));
  const w = Math.max(1, Math.round(cw * scale));
  const h = Math.max(1, Math.round(ch * scale));
  const turned = plan.rot === 90;
  sizeCanvas(canvas, turned ? h : w, turned ? w : h);
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  if (turned) {
    ctx.translate(canvas.width, 0);
    ctx.rotate(Math.PI / 2);
  }
  ctx.drawImage(img.source, sx, sy, cw, ch, 0, 0, w, h);
  ctx.restore();
}

// Graustufen + Kontrast strecken (2.–98. Perzentil) → Uint8ClampedArray für RGBLuminanceSource.
function enhancedLuminance(ctx, width, height) {
  const data = ctx.getImageData(0, 0, width, height).data;
  const n = width * height;
  const lum = new Uint8ClampedArray(n);
  const hist = new Uint32Array(256);
  for (let i = 0, p = 0; p < n; i += 4, p++) {
    const v = (306 * data[i] + 601 * data[i + 1] + 117 * data[i + 2] + 512) >> 10;
    lum[p] = v;
    hist[v]++;
  }
  const cut = Math.floor(n * 0.02);
  let lo = 0;
  let acc = 0;
  while (lo < 255 && acc + hist[lo] <= cut) acc += hist[lo++];
  let hi = 255;
  acc = 0;
  while (hi > 0 && acc + hist[hi] <= cut) acc += hist[hi--];
  if (hi - lo < 16) return lum;
  const f = 255 / (hi - lo);
  for (let p = 0; p < n; p++) lum[p] = (lum[p] - lo) * f;
  return lum;
}

const delay = (ms) => new Promise((r) => setTimeout(r, ms));

/* =========================================================================
   Styles (einmalig injiziert)
   Wichtig für iOS: keine opacity-/transform-Animation und kein backdrop-filter auf
   dem Overlay bzw. über dem Video – sonst bleibt das Kamerabild auf manchen iPhones schwarz.
   ========================================================================= */

const STYLE = `
html.scn-open, html.scn-open body { overflow: hidden; }
.scn { position: fixed; inset: 0; z-index: 2147483000; display: flex; flex-direction: column;
  background: #000; color: #fff; overscroll-behavior: contain; -webkit-user-select: none; user-select: none;
  -webkit-tap-highlight-color: transparent; font-family: inherit; outline: none; }
.scn button { font: inherit; color: inherit; cursor: pointer; -webkit-tap-highlight-color: transparent; }
.scn-video { position: absolute; inset: 0; width: 100%; height: 100%; max-width: none; object-fit: cover;
  background: #000; display: block; }
.scn-top { position: relative; z-index: 3; display: flex; align-items: center; justify-content: space-between; gap: 12px;
  padding: calc(env(safe-area-inset-top, 0px) + 10px) 14px 12px;
  background: linear-gradient(rgba(0,0,0,.65), rgba(0,0,0,0)); }
.scn-title { font-size: 17px; font-weight: 600; letter-spacing: -.01em; }
.scn-btn { width: 44px; height: 44px; flex: none; border-radius: 50%; border: 0; display: grid; place-items: center;
  background: rgba(60,60,64,.82); transition: background .15s, color .15s; }
.scn-btn.on { background: #fff; color: #000; }
.scn-btn.is-hidden { visibility: hidden; pointer-events: none; }
.scn-stage { position: relative; z-index: 2; flex: 1; min-height: 0; display: flex; flex-direction: column;
  align-items: center; justify-content: center; padding: 0 20px; overflow-y: auto; }
.scn-frame { position: relative; width: min(80vw, 340px); aspect-ratio: 16 / 10; border-radius: 18px;
  box-shadow: 0 0 0 200vmax rgba(0,0,0,.5); }
.scn-c { position: absolute; width: 30px; height: 30px; border: 3px solid #fff; }
.scn-c.tl { top: 0; left: 0; border-right: 0; border-bottom: 0; border-top-left-radius: 18px; }
.scn-c.tr { top: 0; right: 0; border-left: 0; border-bottom: 0; border-top-right-radius: 18px; }
.scn-c.bl { bottom: 0; left: 0; border-right: 0; border-top: 0; border-bottom-left-radius: 18px; }
.scn-c.br { bottom: 0; right: 0; border-left: 0; border-top: 0; border-bottom-right-radius: 18px; }
.scn-line { position: absolute; left: 7%; right: 7%; top: 50%; height: 2px; border-radius: 2px;
  background: var(--accent, #fff); box-shadow: 0 0 12px 2px rgba(255,255,255,.55);
  animation: scn-sweep 2.2s ease-in-out infinite; }
html[data-accent="mono"] .scn-line { background: #fff; }
.scn-hint { margin: 22px 0 0; font-size: 15px; line-height: 1.35; text-align: center; color: rgba(255,255,255,.9);
  text-shadow: 0 1px 6px rgba(0,0,0,.6); min-height: 21px; }
.scn[data-state="starting"] .scn-line, .scn[data-state="paused"] .scn-line { display: none; }
.scn[data-state="error"] .scn-frame, .scn[data-state="error"] .scn-hint,
.scn[data-state="paused"] .scn-frame, .scn[data-state="paused"] .scn-hint,
.scn[data-state="error"] .scn-bottom { display: none; }
.scn-frame.is-found .scn-c { border-color: var(--success, #30d158); }
.scn-frame.is-found .scn-line { display: none; }
.scn-msg { width: 100%; max-width: 360px; margin: 12px 0; padding: 24px 20px 18px; border-radius: 22px; text-align: center;
  background: rgba(28,28,30,.97); }
.scn-msg[hidden], .scn-sheet[hidden], .scn-busy[hidden], .scn-err[hidden], .scn-diag[hidden],
.scn-msg-actions[hidden], .scn-msg-btn[hidden] { display: none; }
.scn-msg-icon { width: 52px; height: 52px; margin: 0 auto 14px; border-radius: 50%; display: grid; place-items: center;
  background: rgba(255,255,255,.1); }
.scn-msg-title { font-size: 18px; font-weight: 600; margin: 0 0 6px; }
.scn-msg-text { font-size: 15px; line-height: 1.4; color: rgba(255,255,255,.72); margin: 0; }
.scn-msg-actions { display: grid; gap: 10px; margin-top: 20px; }
.scn-big { min-height: 54px; padding: 0 16px; border: 0; border-radius: 14px; display: flex; align-items: center;
  justify-content: center; gap: 10px; font-size: 17px; font-weight: 600; }
.scn-msg-btn { margin-top: 18px; min-height: 44px; padding: 0 20px; border: 0; border-radius: 12px;
  background: #fff; color: #000 !important; font-size: 15px; font-weight: 600; }
.scn-msg.has-actions .scn-msg-btn { margin-top: 8px; background: transparent; color: rgba(255,255,255,.75) !important;
  font-weight: 500; }
.scn-diag { margin: 12px 0 0; font-size: 12px; line-height: 1.4; color: rgba(255,255,255,.45);
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace; word-break: break-word;
  -webkit-user-select: text; user-select: text; }
.scn-bottom { position: relative; z-index: 3; display: flex; gap: 10px;
  padding: 16px 16px calc(env(safe-area-inset-bottom, 0px) + 16px);
  background: linear-gradient(rgba(0,0,0,0), rgba(0,0,0,.75)); }
.scn-action { flex: 1; min-height: 52px; padding: 0 12px; border: 0; border-radius: 14px; display: flex;
  align-items: center; justify-content: center; gap: 8px; font-size: 15px; font-weight: 600;
  background: rgba(60,60,64,.85); white-space: nowrap; }
.scn-file { position: absolute; width: 1px; height: 1px; opacity: 0; pointer-events: none; }
.scn-note { position: absolute; z-index: 4; left: 16px; right: 16px; bottom: calc(env(safe-area-inset-bottom, 0px) + 96px);
  max-width: 420px; margin: 0 auto; padding: 12px 16px; border-radius: 14px; background: rgba(28,28,30,.97);
  font-size: 14px; line-height: 1.35; text-align: center; visibility: hidden; }
.scn-note.show { visibility: visible; }
.scn[data-state="error"] .scn-note { bottom: calc(env(safe-area-inset-bottom, 0px) + 16px); }
.scn-sheet { position: absolute; inset: 0; z-index: 5; background: rgba(0,0,0,.6); }
.scn-card { position: absolute; left: 12px; right: 12px; top: calc(env(safe-area-inset-top, 0px) + 66px);
  max-width: 420px; margin: 0 auto; padding: 18px; border-radius: 20px; background: #1c1c1e;
  box-shadow: 0 20px 60px rgba(0,0,0,.6); }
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
  background: rgba(0,0,0,.78); font-size: 15px; }
.scn-spin { width: 30px; height: 30px; border-radius: 50%; border: 3px solid rgba(255,255,255,.25);
  border-top-color: #fff; animation: scn-rot .8s linear infinite; }
.scn-hint .scn-spin { display: inline-block; width: 14px; height: 14px; border-width: 2px; vertical-align: -2px; margin-right: 8px; }
@keyframes scn-sweep { 0% { top: 12%; } 50% { top: 88%; } 100% { top: 12%; } }
@keyframes scn-rot { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) {
  .scn-line { animation: none; top: 50%; opacity: .8; }
}
`;

function injectStyle() {
  const old = document.getElementById('scanner-style');
  if (old && old.dataset.v === '2') return;
  if (old) old.remove();
  const style = document.createElement('style');
  style.id = 'scanner-style';
  style.dataset.v = '2';
  style.textContent = STYLE;
  document.head.appendChild(style);
}

/* =========================================================================
   Overlay-Markup
   ========================================================================= */

function overlayHtml() {
  return `
  <div class="scn" role="dialog" aria-modal="true" aria-label="Barcode scannen" data-state="starting">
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
        <div class="scn-msg-actions" hidden>
          <button type="button" class="scn-big scn-primary" data-act="photo">${icon('camera', { size: 22 })}<span>Foto aufnehmen</span></button>
          <button type="button" class="scn-big scn-ghost" data-act="manual">${icon('edit', { size: 20 })}<span>Code eintippen</span></button>
        </div>
        <button type="button" class="scn-msg-btn" data-act="retry"></button>
        <p class="scn-diag" hidden></p>
      </div>
    </div>
    <div class="scn-bottom">
      <button type="button" class="scn-action" data-act="manual">${icon('edit', { size: 20 })}<span>Code eintippen</span></button>
      <button type="button" class="scn-action" data-act="photo">${icon('camera', { size: 20 })}<span>Foto aufnehmen</span></button>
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

// Video-Element direkt im Haupt-Dokument erzeugen; Attribute VOR srcObject setzen (iOS).
function createVideo() {
  const v = document.createElement('video');
  v.className = 'scn-video';
  v.setAttribute('playsinline', '');
  v.setAttribute('webkit-playsinline', '');
  v.setAttribute('muted', '');
  v.setAttribute('autoplay', '');
  v.setAttribute('disablepictureinpicture', '');
  v.setAttribute('aria-hidden', 'true');
  v.muted = true;
  v.defaultMuted = true;
  v.playsInline = true;
  v.autoplay = true;
  return v;
}

const ERRORS = {
  insecure: {
    title: 'Kamera braucht HTTPS',
    text: 'Der Kamera-Zugriff klappt nur, wenn die App über https:// geöffnet ist. Nimm ein Foto vom Barcode auf oder tipp den Code ein.',
    retry: false, actions: true
  },
  unsupported: {
    title: 'Keine Live-Kamera',
    text: 'Dein Browser erlaubt hier keinen Kamera-Stream. Nimm ein Foto vom Barcode auf – das klappt immer.',
    retry: false, actions: true
  },
  denied: {
    title: 'Kein Kamera-Zugriff',
    text: 'Erlaube den Kamera-Zugriff (iPhone: Einstellungen › Safari › Kamera) – oder nimm einfach ein Foto vom Barcode auf.',
    retry: true, actions: true
  },
  notfound: {
    title: 'Keine Kamera gefunden',
    text: 'Es wurde keine Kamera erkannt. Nimm ein Foto vom Barcode auf oder tipp den Code ein.',
    retry: true, actions: true, diag: true
  },
  busy: {
    title: 'Kamera ist belegt',
    text: 'Eine andere App nutzt gerade die Kamera. Schließ sie und versuch es nochmal – oder nimm ein Foto auf.',
    retry: true, actions: true, diag: true
  },
  black: {
    title: 'Kamera bleibt schwarz',
    text: 'Dein Gerät liefert hier gerade kein Live-Bild. Nimm einfach ein Foto vom Barcode auf – das klappt immer.',
    retry: true, actions: true, diag: true
  },
  lib: {
    title: 'Scanner nicht geladen',
    text: 'Der Barcode-Scanner konnte nicht geladen werden – bist du offline? Tipp den Code einfach ein.',
    retry: true, actions: true, diag: true
  },
  generic: {
    title: 'Kamera-Fehler',
    text: 'Die Kamera ließ sich nicht starten. Nimm ein Foto vom Barcode auf oder versuch es nochmal.',
    retry: true, actions: true, diag: true
  },
  paused: {
    title: 'Kamera pausiert',
    text: 'Tippe auf „Kamera starten“, um weiter zu scannen.',
    retry: true, retryText: 'Kamera starten', actions: false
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
  const P = platformInfo();

  // Im Haupt-Dokument parsen (nicht im inerten <template>-Dokument).
  const holder = document.createElement('div');
  holder.innerHTML = overlayHtml().trim();
  const root = holder.firstElementChild;
  const $ = (sel) => root.querySelector(sel);

  const video = createVideo();
  root.insertBefore(video, root.firstChild);

  const frame = $('.scn-frame');
  const hint = $('.scn-hint');
  const msg = $('.scn-msg');
  const msgTitle = $('.scn-msg-title');
  const msgText = $('.scn-msg-text');
  const msgActions = $('.scn-msg-actions');
  const msgBtn = $('.scn-msg-btn');
  const diagEl = $('.scn-diag');
  const torchBtn = $('[data-act="torch"]');
  const fileInput = $('.scn-file');
  const note = $('.scn-note');
  const sheet = $('.scn-sheet');
  const form = $('.scn-card');
  const input = $('.scn-input');
  const errEl = $('.scn-err');
  const busyEl = $('.scn-busy');

  const { canvas, ctx } = create2dCanvas();
  const probe = create2dCanvas();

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
  let cameraBroken = false;     // Live-Kamera liefert kein Bild → Foto-Weg anbieten statt Neustart
  let restartTimes = [];       // automatische Neustarts (Track beendet) der letzten 30 s
  let attemptNo = 0;
  let lastError = '';
  let lastFrames = 0;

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

  /* ---------- Diagnose ---------- */

  function diagnostics() {
    const parts = [];
    parts.push(`track: ${track ? track.readyState + (track.muted ? ' (muted)' : '') : 'keiner'}`);
    parts.push(`video: ${video.videoWidth || 0}×${video.videoHeight || 0}`);
    parts.push(`rs ${video.readyState}`);
    parts.push(`frames ${lastFrames}`);
    const env = P.ios ? `iOS${P.version ? ' ' + P.version : ''}` : 'Browser';
    parts.push(env + (P.standalone ? ' standalone' : ''));
    if (attemptNo) parts.push(`Versuch ${attemptNo}`);
    if (lastError) parts.push(lastError);
    return parts.join(', ');
  }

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
    msgBtn.textContent = m.retryText || 'Kamera nochmal versuchen';
    msgActions.hidden = !m.actions;
    msg.classList.toggle('has-actions', !!m.actions);
    if (m.diag) {
      diagEl.textContent = diagnostics();
      diagEl.hidden = false;
    } else {
      diagEl.textContent = '';
      diagEl.hidden = true;
    }
    msg.hidden = false;
  }

  function hideMessage() {
    msg.hidden = true;
  }

  function showError(kind) {
    if (disposed) return;
    if (kind !== 'paused') console.warn('Scanner:', kind, diagnostics());
    stopLoop();
    // Diagnose vor dem Stoppen erfassen, damit der echte Track-Zustand angezeigt wird.
    if (kind === 'paused') {
      stopStream();
      setState('paused');
      showMessage(kind);
      return;
    }
    setState('error');
    showMessage(kind);
    stopStream();
  }

  function showNote(text, ms = 3500) {
    clearTimeout(noteTimer);
    note.textContent = text;
    note.classList.add('show');
    noteTimer = setTimeout(() => note.classList.remove('show'), ms);
  }

  /* ---------- Kamera ---------- */

  function stopTracks(s) {
    if (!s) return;
    for (const t of s.getTracks()) {
      try { t.stop(); } catch { /* ignorieren */ }
    }
  }

  function stopStream() {
    const s = stream;
    stream = null;
    track = null;
    torchOn = false;
    torchBtn.classList.add('is-hidden');
    torchBtn.classList.remove('on');
    torchBtn.setAttribute('aria-pressed', 'false');
    stopTracks(s);
    try { video.pause(); } catch { /* ignorieren */ }
    try { video.srcObject = null; } catch { /* ignorieren */ }
  }

  // Nur außerhalb von iOS: Fokus/Zoom/Taschenlampe (auf iOS friert applyConstraints den Track ein).
  async function tuneTrack(t) {
    if (P.ios) return;
    let caps = {};
    try { caps = t.getCapabilities ? t.getCapabilities() || {} : {}; } catch { caps = {}; }

    if (caps.torch) torchBtn.classList.remove('is-hidden');

    if (Array.isArray(caps.focusMode) && caps.focusMode.includes('continuous')) {
      try { await t.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }); } catch { /* optional */ }
    }
    if (caps.zoom && typeof caps.zoom.max === 'number' && caps.zoom.max >= 2 && (caps.zoom.min ?? 1) <= 1.5) {
      try { await t.applyConstraints({ advanced: [{ zoom: 1.5 }] }); } catch { /* optional */ }
    }
  }

  // Rückkamera per deviceId (Labels gibt es erst nach erteilter Berechtigung). Ultraweitwinkel meiden.
  async function backCameraId() {
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const cams = devices.filter((d) => d.kind === 'videoinput' && d.deviceId);
      const back = cams.filter((d) => /back|rück|rear|environment|hinten/i.test(d.label || ''));
      const plain = back.find((d) => !/ultra|tele|dual|triple/i.test(d.label));
      return (plain || back.find((d) => !/ultra/i.test(d.label)) || back[0] || {}).deviceId || '';
    } catch {
      return '';
    }
  }

  async function getStream(mode) {
    const gum = (video) => navigator.mediaDevices.getUserMedia({ video, audio: false });
    if (mode === 'preferred') {
      if (P.ios) return gum({ facingMode: 'environment' });
      try {
        return await gum({ facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } });
      } catch (err) {
        if (err?.name === 'OverconstrainedError' || err?.name === 'ConstraintNotSatisfiedError') return gum(true);
        throw err;
      }
    }
    // Zweiter Versuch: frischer Stream ohne Extras (Rückkamera, falls erkennbar).
    const id = await backCameraId();
    if (id) {
      try {
        return await gum({ deviceId: { exact: id } });
      } catch (err) {
        if (err?.name === 'NotAllowedError' || err?.name === 'SecurityError') throw err;
      }
    }
    return gum(true);
  }

  function waitForEvent(target, type, ms) {
    return new Promise((resolve) => {
      const done = () => {
        clearTimeout(t);
        target.removeEventListener(type, done);
        resolve();
      };
      const t = setTimeout(done, ms);
      target.addEventListener(type, done);
    });
  }

  // srcObject setzen, auf loadedmetadata warten (max. 2 s), dann play(). → verbrauchte Zeit in ms
  async function attachStream(s) {
    const t0 = performance.now();
    video.srcObject = s;
    if (video.readyState < 1) await waitForEvent(video, 'loadedmetadata', 2000);
    let p;
    try {
      p = Promise.resolve(video.play());
    } catch (e) {
      p = Promise.reject(e);
    }
    const safe = p.catch((e) => { lastError = `play: ${e?.name || 'Fehler'}`; });
    await Promise.race([safe, delay(1000)]);
    return performance.now() - t0;
  }

  // Stichprobe des aktuellen Videobilds → 'image' | 'black' | 'unknown'
  function probeFrame() {
    try {
      sizeCanvas(probe.canvas, 32, 24);
      probe.ctx.drawImage(video, 0, 0, 32, 24);
      const d = probe.ctx.getImageData(0, 0, 32, 24).data;
      let max = 0;
      for (let i = 0; i < d.length; i += 4) {
        const v = d[i] + d[i + 1] + d[i + 2];
        if (v > max) max = v;
      }
      return max < 30 ? 'black' : 'image';
    } catch {
      return 'unknown';
    }
  }

  function tryPlay() {
    try {
      Promise.resolve(video.play()).catch(() => { /* ignorieren */ });
    } catch { /* ignorieren */ }
  }

  // Watchdog: wartet bis zu `budget` ms (nur sichtbare Zeit) auf echte Videoframes.
  // → 'ok' | 'black' (Frames kommen, Bild schwarz) | 'dead' (kein Bild) | 'aborted'
  function watchVideo(token, budget = WATCHDOG_MS) {
    return new Promise((resolve) => {
      let frames = 0;
      let rvfcId = 0;
      let finished = false;
      let elapsed = 0;
      let last = performance.now();
      const startTime = video.currentTime || 0;
      const hasRvfc = typeof video.requestVideoFrameCallback === 'function';
      const onFrame = () => {
        frames++;
        if (!finished) rvfcId = video.requestVideoFrameCallback(onFrame);
      };
      if (hasRvfc) {
        try { rvfcId = video.requestVideoFrameCallback(onFrame); } catch { /* ignorieren */ }
      }
      const finish = (res) => {
        if (finished) return;
        finished = true;
        clearInterval(iv);
        lastFrames = frames;
        if (hasRvfc && rvfcId) {
          try { video.cancelVideoFrameCallback(rvfcId); } catch { /* ignorieren */ }
        }
        resolve(res);
      };
      const iv = setInterval(() => {
        if (disposed || token !== startToken) return finish('aborted');
        const now = performance.now();
        if (document.visibilityState !== 'hidden') elapsed += now - last;
        last = now;
        const live = !!track && track.readyState === 'live';
        const sized = video.videoWidth > 0 && video.videoHeight > 0;
        const moving = frames >= 2 || (video.currentTime || 0) > startTime + 0.05;
        if (live && sized && video.paused) tryPlay();
        if (live && sized) {
          const pix = probeFrame();
          // Echte Pixel im Bild → läuft. Ohne Pixelzugriff reichen fortlaufende Frames.
          if (pix === 'image' || (pix === 'unknown' && moving)) return finish('ok');
        }
        if (elapsed >= budget) {
          // Frames laufen, aber das Bild ist komplett schwarz → 'black'; sonst gar kein Bild → 'dead'
          return finish(live && sized && moving ? 'black' : 'dead');
        }
      }, 200);
    });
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
    lastError = '';

    if (!window.isSecureContext) return showError('insecure');
    if (!navigator.mediaDevices?.getUserMedia) return showError('unsupported');

    let blackImage = false;
    let ok = false;
    for (const mode of ['preferred', 'fresh']) {
      attemptNo = mode === 'preferred' ? 1 : 2;
      stopStream();
      if (mode === 'fresh') {
        await delay(200); // iOS braucht nach track.stop() einen Moment, bevor die Kamera neu öffnet
        if (disposed || token !== startToken) return;
      }
      let s;
      try {
        s = await getStream(mode);
      } catch (err) {
        if (disposed || token !== startToken) return;
        lastError = err?.name || 'getUserMedia-Fehler';
        const kind = classifyCameraError(err);
        if (kind === 'denied' || mode === 'fresh') return showError(kind);
        continue;
      }
      if (disposed || token !== startToken) {
        stopTracks(s);
        return;
      }
      stream = s;
      track = s.getVideoTracks()[0] || null;
      const spent = await attachStream(s);
      if (disposed || token !== startToken) return;

      // Insgesamt ca. 3 s pro Versuch (Metadaten + Frames), mindestens 1 s Frame-Prüfung.
      const health = await watchVideo(token, Math.max(1000, WATCHDOG_MS - spent));
      if (health === 'aborted' || disposed || token !== startToken) return;
      if (health === 'ok') { ok = true; break; }
      if (health === 'black' && mode === 'fresh') { ok = true; blackImage = true; break; }
      if (mode === 'fresh') {
        cameraBroken = true;
        return showError('black');
      }
      lastError = `1. Versuch: ${health === 'black' ? 'schwarz' : 'kein Bild'} (track ${track ? track.readyState : 'keiner'}, `
        + `${video.videoWidth || 0}×${video.videoHeight || 0}, frames ${lastFrames})`;
      setHint('Kamera wird neu gestartet …', true);
    }
    if (!ok) return;

    if (track) tuneTrack(track);

    if (!liveDecoder) {
      setHint('Scanner wird geladen …', true);
      try {
        liveDecoder = await loadLiveDecoder();
      } catch {
        if (disposed || token !== startToken) return;
        lastError = 'ZXing nicht geladen';
        return showError('lib');
      }
      if (disposed || token !== startToken) return;
    }

    setState('running');
    setHint(blackImage
      ? 'Bild bleibt schwarz? Tippe unten auf „Foto aufnehmen“.'
      : 'Barcode in den Rahmen halten (ca. 10–15 cm Abstand)');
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

  function scheduleScan(delayMs = SCAN_INTERVAL) {
    stopLoop();
    if (disposed || state !== 'running') return;
    loopTimer = setTimeout(scanTick, delayMs);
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
    // Meist nur den Rahmenbereich, jeder dritte Durchlauf das ganze Bild; Binarizer abwechseln.
    const n = tick++;
    const full = n % 3 === 2;
    const r = full ? { sx: 0, sy: 0, sw: vw, sh: vh } : frameRegion();
    const maxW = full ? 720 : 960;
    const scale = Math.min(1, maxW / r.sw);
    sizeCanvas(canvas, r.sw * scale, r.sh * scale);
    ctx.drawImage(video, r.sx, r.sy, r.sw, r.sh, 0, 0, canvas.width, canvas.height);
    const hit = liveDecoder.decodeCanvas(canvas, n % 2 ? 'global' : 'hybrid');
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
    try { probe.canvas.width = 0; probe.canvas.height = 0; } catch { /* ignorieren */ }
    try { input.blur(); } catch { /* ignorieren */ }
    root.remove();
    // Bewusst kein Fokus-Zurücksetzen: würde auf iOS die Tastatur eines vorherigen Feldes öffnen.
  }

  /* ---------- Taschenlampe (nicht auf iOS) ---------- */

  async function toggleTorch() {
    if (!track || P.ios) return;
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

  // Keine automatische Tastatur: Das Feld wird erst fokussiert, wenn du hineintippst.
  function openManual() {
    sheet.hidden = false;
    errEl.hidden = true;
    input.value = '';
  }

  function closeManual() {
    sheet.hidden = true;
    input.blur();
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
      if (cameraBroken) {
        showError('black');
        return;
      }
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
    // Falls kein 'change' kommt (Auswahl abgebrochen), Kamera wieder starten. Großzügig warten:
    // iOS liefert 'change' nach einem Kamera-Foto (HEIC → JPEG) teils erst nach 1–2 s.
    resumeTimer = setTimeout(() => {
      if (!photoPicking || photoBusy) return;
      photoPicking = false;
      resumeAfterPhoto();
    }, 3000);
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

  async function decodeOnCanvas(dec, pc, pctx, plan) {
    if (dec.kind === 'native') {
      if (plan.enhance) return [];
      return dec.detect(pc);
    }
    if (plan.enhance) {
      const lum = enhancedLuminance(pctx, pc.width, pc.height);
      const hit = dec.decodeLuminance(lum, pc.width, pc.height);
      return hit ? [hit] : [];
    }
    const hit = dec.decodeCanvas(pc, 'both');
    return hit ? [hit] : [];
  }

  async function decodePhoto(file) {
    const decoders = await getPhotoDecoders();
    const img = await loadImageSource(file);
    if (!img.width || !img.height) throw new Error('read');
    const { canvas: pc, ctx: pctx } = create2dCanvas();
    try {
      for (const plan of photoPlans(img.width, img.height)) {
        renderPlan(pc, pctx, img, plan);
        for (const dec of decoders) {
          if (disposed) return null;
          let hits = [];
          try {
            hits = await decodeOnCanvas(dec, pc, pctx, plan);
          } catch {
            hits = [];
          }
          for (const h of hits) {
            const code = normalizeBarcode(h.text, h.format);
            if (isValidEan(code)) return code;
          }
          // Event-Loop kurz freigeben, damit der Spinner flüssig bleibt
          await delay(0);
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
      showNote('Kein Barcode im Foto erkannt. Fotografier ihn gerade, scharf und formatfüllend – oder tipp den Code ein.', 6000);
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
      case 'retry':
        cameraBroken = false;
        restartTimes = [];
        startCamera();
        break;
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
      // Während des Starts (z. B. Berechtigungs-Dialog) nicht abbrechen – der Watchdog zählt nur sichtbare Zeit.
      if (state === 'running') {
        pausedByVisibility = true;
        pauseCamera();
      }
    } else {
      if (photoPicking) return scheduleResumeCheck();
      if (pausedByVisibility && !photoBusy && state === 'paused') startCamera();
    }
  }

  function onWindowFocus() {
    if (photoPicking) scheduleResumeCheck();
  }

  function healthCheck() {
    if (disposed || state !== 'running') return;
    // iOS beendet den Track bei Unterbrechungen (Anruf, Kontrollzentrum …) → neu starten, aber nicht endlos.
    if (!track || track.readyState === 'ended') {
      const now = Date.now();
      restartTimes = restartTimes.filter((t) => now - t < 30000);
      restartTimes.push(now);
      if (restartTimes.length > MAX_AUTO_RESTARTS) {
        lastError = 'Track wiederholt beendet';
        cameraBroken = true;
        showError('black');
        return;
      }
      startCamera();
    }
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

  // Offene Tastatur eines vorherigen Eingabefelds schließen.
  const active = document.activeElement;
  if (active && /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName)) {
    try { active.blur(); } catch { /* ignorieren */ }
  }

  document.documentElement.classList.add('scn-open');
  document.body.appendChild(root);

  // Kamera erst starten, wenn das Overlay (und damit das Video) im DOM ist.
  startCamera().catch((err) => {
    console.error('Scanner-Start fehlgeschlagen', err);
    lastError = err?.name || 'Startfehler';
    if (!disposed) showError('generic');
  });
}
