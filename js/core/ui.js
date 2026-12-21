// UI-Grundbausteine: Escaping, Sheets, Dialoge, Formulare, Toasts, Formatierung.

const X_SVG = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>';
const ANIM_MS = 420;          // entspricht --dur-slow der Sheet-Transition
const Z_SHEET = 50;           // --z-sheet
const Z_DIALOG = 60;          // --z-dialog (Toasts liegen mit --z-toast: 70 darüber)
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"]), [contenteditable="true"]';

let seq = 0;

// ---------- Tastatur-Schutz ----------
// V2-Regel: Beim Öffnen von Sheets/Ansichten NIE automatisch ein Eingabefeld fokussieren
// (auf dem iPhone würde sonst die Tastatur aufspringen). Ein explizit angefordertes
// autofocus wird nur auf Geräten mit Maus/Trackpad (keine Bildschirmtastatur) ausgeführt.

/** true auf Geräten mit feinem Zeiger und Hover (Desktop) – dort gibt es keine Bildschirmtastatur. */
export function hasPhysicalKeyboard() {
  try {
    return window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  } catch (e) {
    return false;
  }
}

function isTextEntry(el) {
  if (!el || !(el instanceof Element)) return false;
  if (el instanceof HTMLTextAreaElement) return true;
  if (el.isContentEditable) return true;
  if (el instanceof HTMLInputElement) {
    return !['button', 'submit', 'reset', 'checkbox', 'radio', 'range', 'color', 'file', 'image', 'hidden'].includes(el.type);
  }
  return el instanceof HTMLSelectElement;
}

/** Fokus ohne Tastatur-Risiko: Text-Eingaben nur auf Desktop, sonst nichts tun. */
function safeFocus(el) {
  if (!el || typeof el.focus !== 'function') return;
  if (isTextEntry(el) && !hasPhysicalKeyboard()) return;
  try { el.focus({ preventScroll: true }); } catch (e) { /* ignorieren */ }
}

// ---------- Basis ----------

const ESC_MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

/** HTML-escape für Text in HTML-Strings. null/undefined → ''. */
export function esc(str) {
  if (str === null || str === undefined) return '';
  return String(str).replace(/[&<>"']/g, (c) => ESC_MAP[c]);
}

/** HTML-String → Element (bei genau einem Wurzelelement) bzw. DocumentFragment (bei mehreren Knoten). */
export function h(html) {
  const t = document.createElement('template');
  t.innerHTML = String(html ?? '').trim();
  const c = t.content;
  if (c.childNodes.length === 1 && c.firstChild.nodeType === 1) return c.firstChild;
  return c;
}

/** Event-Delegation: on(root, 'click', '[data-act]', (e, el) => …) → off() */
export function on(root, type, selector, handler, options) {
  const listener = (e) => {
    const target = e.target instanceof Element ? e.target.closest(selector) : null;
    if (target && root.contains(target)) handler(e, target);
  };
  root.addEventListener(type, listener, options);
  return () => root.removeEventListener(type, listener, options);
}

export function debounce(fn, ms = 250) {
  let timer = null;
  let lastArgs = null;
  const debounced = function (...args) {
    lastArgs = args;
    clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      fn.apply(this, lastArgs);
    }, ms);
  };
  debounced.cancel = () => { clearTimeout(timer); timer = null; };
  debounced.flush = () => {
    if (timer === null) return;
    clearTimeout(timer);
    timer = null;
    fn(...lastArgs);
  };
  return debounced;
}

export function haptic(ms = 10) {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') navigator.vibrate(ms);
  } catch (e) { /* nicht unterstützt */ }
}

// ---------- Formatierung ----------

const nfCache = new Map();
function nf(maxDigits, minDigits = 0) {
  const key = `${minDigits}|${maxDigits}`;
  if (!nfCache.has(key)) {
    nfCache.set(key, new Intl.NumberFormat('de-DE', {
      minimumFractionDigits: minDigits,
      maximumFractionDigits: Math.max(minDigits, maxDigits)
    }));
  }
  return nfCache.get(key);
}

function toNum(n) {
  if (n === null || n === undefined || n === '') return null;
  const v = typeof n === 'string' ? Number(n.replace(',', '.')) : Number(n);
  return Number.isFinite(v) ? v : null;
}

const NBSP = ' ';

export const fmt = {
  /** Zahl mit bis zu `digits` Nachkommastellen; ungültig → '–'. */
  num(n, digits = 0) {
    const v = toNum(n);
    if (v === null) return '–';
    const out = nf(digits).format(v);
    return out === '-0' ? '0' : out;
  },
  /** Zahl mit genau `digits` Nachkommastellen. */
  fixed(n, digits = 1) {
    const v = toNum(n);
    return v === null ? '–' : nf(digits, digits).format(v);
  },
  int(n) { return fmt.num(Math.round(toNum(n) ?? NaN), 0); },
  kcal(n) { return `${fmt.num(Math.round(toNum(n) ?? NaN), 0)}${NBSP}kcal`; },
  g(n) {
    const v = toNum(n);
    if (v === null) return `–${NBSP}g`;
    return `${fmt.num(v, Math.abs(v) < 10 ? 1 : 0)}${NBSP}g`;
  },
  kg(n) { return `${fmt.num(n, 2)}${NBSP}kg`; },
  pct(n, digits = 0) { return `${fmt.num(n, digits)}${NBSP}%`; },
  /** Sekunden → 'm:ss' (bzw. 'h:mm:ss'). */
  mmss(sec) {
    const s = Math.max(0, Math.round(toNum(sec) ?? 0));
    const hh = Math.floor(s / 3600);
    const mm = Math.floor((s % 3600) / 60);
    const ss = String(s % 60).padStart(2, '0');
    return hh ? `${hh}:${String(mm).padStart(2, '0')}:${ss}` : `${mm}:${ss}`;
  },
  /** Eingabe-String ('42,5' oder '42.5') → Number | null */
  parse(str) {
    if (typeof str === 'number') return Number.isFinite(str) ? str : null;
    let s = String(str ?? '').trim().replace(/\s/g, '');
    // deutsche Tausenderpunkte ('1.200' / '1.200,5') entfernen
    if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) s = s.replace(/\./g, '');
    s = s.replace(',', '.');
    if (s === '') return null;
    const v = Number(s);
    return Number.isFinite(v) ? v : null;
  }
};

// ---------- Navigation ----------

function paramsToString(params) {
  if (!params) return '';
  let sp;
  if (params instanceof URLSearchParams) {
    sp = new URLSearchParams(params);
  } else if (typeof params === 'string') {
    sp = new URLSearchParams(params.replace(/^\?/, ''));
  } else {
    sp = new URLSearchParams();
    Object.keys(params).forEach((k) => {
      const v = params[k];
      if (v === null || v === undefined || v === '' || v === false) return;
      sp.set(k, String(v));
    });
  }
  return sp.toString();
}

/** Baut '#route?param=…' */
export function buildHash(route, params) {
  const raw = String(route || 'home').replace(/^#/, '');
  const [path, query = ''] = raw.split('?');
  const merged = new URLSearchParams(query);
  const extra = new URLSearchParams(paramsToString(params));
  extra.forEach((v, k) => merged.set(k, v));
  const qs = merged.toString();
  return `#${path || 'home'}${qs ? `?${qs}` : ''}`;
}

/**
 * Setzt location.hash. Bei identischem Hash wird die View neu gemountet.
 * navigate('food', { date: '2026-12-01' }) → #food?date=2026-12-01
 * Option { replace:true } ersetzt den History-Eintrag.
 */
export function navigate(route, params, { replace = false } = {}) {
  const hash = buildHash(route, params);
  const fire = () => window.dispatchEvent(new Event('hashchange'));
  if (location.hash === hash) {
    fire();
  } else if (replace) {
    history.replaceState(history.state, '', hash);
    fire();
  } else {
    location.hash = hash;
  }
}

// ---------- Overlay-Verwaltung (Sheets & Dialoge) ----------

const layers = [];
let scrollLock = null;
let globalKeysBound = false;

function lockScroll() {
  if (scrollLock) return;
  const body = document.body;
  const y = window.scrollY || window.pageYOffset || 0;
  scrollLock = { y, style: body.getAttribute('style') };
  body.style.position = 'fixed';
  body.style.top = `-${y}px`;
  body.style.left = '0';
  body.style.right = '0';
  body.style.width = '100%';
  body.style.overflow = 'hidden';
  body.classList.add('sheet-open');
  document.documentElement.classList.add('has-overlay');
}

function unlockScroll() {
  if (!scrollLock) return;
  const body = document.body;
  const { y, style } = scrollLock;
  scrollLock = null;
  if (style === null) body.removeAttribute('style');
  else body.setAttribute('style', style);
  body.classList.remove('sheet-open');
  document.documentElement.classList.remove('has-overlay');
  window.scrollTo(0, y);
}

function focusables(root) {
  return Array.from(root.querySelectorAll(FOCUSABLE)).filter((el) => !el.closest('[hidden]') && el.getClientRects().length > 0);
}

function bindGlobalKeys() {
  if (globalKeysBound) return;
  globalKeysBound = true;
  document.addEventListener('keydown', (e) => {
    const top = layers[layers.length - 1];
    if (!top) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      top.dismiss();
    } else if (e.key === 'Tab') {
      const items = focusables(top.panel);
      if (!items.length) { e.preventDefault(); top.panel.focus({ preventScroll: true }); return; }
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (!top.panel.contains(active)) { e.preventDefault(); first.focus(); }
      else if (e.shiftKey && active === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && active === last) { e.preventDefault(); first.focus(); }
    }
  });
}

/** Erstellt eine Overlay-Ebene (Backdrop + Panel), animiert per Klasse .open. */
function createLayer({ backdrop, panel, onDismiss, onRemoved, dialog = false }) {
  bindGlobalKeys();
  const prevFocus = document.activeElement;
  const top = layers[layers.length - 1];
  const z = Math.max(dialog ? Z_DIALOG : Z_SHEET, top ? top.z + 1 : 0);
  backdrop.style.zIndex = String(z);
  panel.style.zIndex = String(z + 1);
  if (!panel.hasAttribute('tabindex')) panel.setAttribute('tabindex', '-1');

  let closed = false;
  const layer = {
    panel,
    backdrop,
    z: z + 1,
    dismiss: () => onDismiss(),
    close() {
      if (closed) return Promise.resolve();
      closed = true;
      const idx = layers.indexOf(layer);
      if (idx !== -1) layers.splice(idx, 1);
      backdrop.classList.remove('open');
      panel.classList.remove('open');
      panel.setAttribute('aria-hidden', 'true');
      if (!layers.length) unlockScroll();
      // Fokus zurückgeben – aber kein Eingabefeld auf Touch-Geräten (Tastatur würde aufspringen).
      if (prevFocus && prevFocus !== document.body && document.contains(prevFocus)) safeFocus(prevFocus);
      return new Promise((resolve) => {
        setTimeout(() => {
          backdrop.remove();
          panel.remove();
          if (onRemoved) onRemoved();
          resolve();
        }, ANIM_MS);
      });
    }
  };

  backdrop.addEventListener('click', () => layer.dismiss());
  backdrop.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });

  lockScroll();
  layers.push(layer);
  document.body.append(backdrop, panel);
  // Reflow erzwingen, damit die Einblend-Transition greift.
  void panel.offsetHeight;
  requestAnimationFrame(() => {
    if (closed) return;
    backdrop.classList.add('open');
    panel.classList.add('open');
  });
  return layer;
}

function fill(target, content) {
  if (content === null || content === undefined) return;
  if (typeof content === 'string') target.innerHTML = content;
  else if (content instanceof Node) target.append(content);
  else target.textContent = String(content);
}

function enableSwipeToClose(panel, handles, onClose) {
  let startY = 0;
  let startT = 0;
  let dy = 0;
  let dragging = false;

  const start = (e) => {
    if (e.touches.length !== 1) return;
    dragging = true;
    startY = e.touches[0].clientY;
    startT = Date.now();
    dy = 0;
  };
  const move = (e) => {
    if (!dragging) return;
    dy = Math.max(0, e.touches[0].clientY - startY);
    if (dy > 4) {
      e.preventDefault();
      panel.style.transition = 'none';
      panel.style.transform = `translateY(${dy}px)`;
    }
  };
  const end = () => {
    if (!dragging) return;
    dragging = false;
    panel.style.transition = '';
    const velocity = dy / Math.max(1, Date.now() - startT);
    if (dy > 90 || (dy > 30 && velocity > 0.5)) {
      requestAnimationFrame(() => { panel.style.transform = ''; });
      onClose();
    } else {
      panel.style.transform = '';
    }
  };

  handles.forEach((el) => {
    if (!el) return;
    el.addEventListener('touchstart', start, { passive: true });
    el.addEventListener('touchmove', move, { passive: false });
    el.addEventListener('touchend', end);
    el.addEventListener('touchcancel', end);
  });
}

/**
 * Bottom-Sheet. title ist Text (wird escaped), body/footer: HTML-String oder Element.
 * → { el, body, footer, close() }
 * Weitere Optionen: className, dismissible (Backdrop/Escape/Swipe schließen, Standard true),
 * autofocus (Selektor, Standard false/null): wird NUR auf Geräten mit physischer Tastatur ausgeführt –
 * auf dem iPhone bekommt immer nur das Sheet selbst den Fokus (kein Aufspringen der Tastatur).
 */
export function openSheet({ title = '', body = '', footer = null, onClose, full = false, className = '', dismissible = true, autofocus = false } = {}) {
  const id = `sheet-${++seq}`;
  const backdrop = document.createElement('div');
  backdrop.className = 'sheet-backdrop';

  const el = document.createElement('div');
  el.className = ['sheet', full ? 'full' : '', className].filter(Boolean).join(' ');
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  if (title) el.setAttribute('aria-labelledby', `${id}-title`);
  el.innerHTML = `
    <div class="sheet-handle" aria-hidden="true"></div>
    <div class="sheet-header">
      <h2 class="sheet-title" id="${id}-title">${esc(title)}</h2>
      <button type="button" class="icon-btn sheet-close" aria-label="Schließen">${X_SVG}</button>
    </div>
    <div class="sheet-body"></div>
    ${footer !== null && footer !== undefined && footer !== '' ? '<div class="sheet-footer"></div>' : ''}`;

  const bodyEl = el.querySelector('.sheet-body');
  const footerEl = el.querySelector('.sheet-footer');
  fill(bodyEl, body);
  if (footerEl) fill(footerEl, footer);

  let closedOnce = false;
  const api = { el, body: bodyEl, footer: footerEl, close: () => Promise.resolve() };

  const layer = createLayer({
    backdrop,
    panel: el,
    onDismiss: () => { if (dismissible) api.close(); }
  });

  api.close = () => {
    if (closedOnce) return Promise.resolve();
    closedOnce = true;
    const done = layer.close();
    if (typeof onClose === 'function') {
      try { onClose(); } catch (e) { setTimeout(() => { throw e; }, 0); }
    }
    return done;
  };
  layer.dismissForce = () => api.close();

  el.querySelector('.sheet-close').addEventListener('click', () => api.close());
  if (dismissible) {
    enableSwipeToClose(el, [el.querySelector('.sheet-handle'), el.querySelector('.sheet-header')], () => api.close());
  }

  // Barrierefreiheit: Fokus aufs Sheet (tabindex=-1) – öffnet keine Tastatur.
  // Ein evtl. noch aktives Eingabefeld darunter verliert dabei den Fokus (Tastatur schließt).
  try { el.focus({ preventScroll: true }); } catch (e) { /* ignorieren */ }
  if (typeof autofocus === 'string' && autofocus && hasPhysicalKeyboard()) {
    let target = null;
    try { target = el.querySelector(autofocus); } catch (e) { target = null; }
    if (target) safeFocus(target);
  }

  return api;
}

/** Schließt alle offenen Sheets/Dialoge (z. B. bei Routenwechsel). */
export function closeAllSheets() {
  layers.slice().reverse().forEach((layer) => layer.dismissForce ? layer.dismissForce() : layer.dismiss());
}

/** Anzahl offener Overlays. */
export function openLayerCount() {
  return layers.length;
}

/** Zentrierter Bestätigungsdialog → Promise<boolean> */
export function confirmDialog({ title = 'Bist du sicher?', message = '', confirmText = 'OK', cancelText = 'Abbrechen', danger = false } = {}) {
  return new Promise((resolve) => {
    const id = `dlg-${++seq}`;
    const backdrop = document.createElement('div');
    backdrop.className = 'sheet-backdrop dialog-backdrop';
    const panel = document.createElement('div');
    panel.className = 'dialog';
    panel.setAttribute('role', 'alertdialog');
    panel.setAttribute('aria-modal', 'true');
    panel.setAttribute('aria-labelledby', `${id}-title`);
    if (message) panel.setAttribute('aria-describedby', `${id}-msg`);
    panel.innerHTML = `
      <div class="dialog-body">
        <h2 class="dialog-title" id="${id}-title">${esc(title)}</h2>
        ${message ? `<p class="dialog-text" id="${id}-msg">${esc(message).replace(/\n/g, '<br>')}</p>` : ''}
      </div>
      <div class="dialog-actions">
        ${cancelText ? `<button type="button" class="btn" data-result="0">${esc(cancelText)}</button>` : ''}
        <button type="button" class="btn ${danger ? 'danger' : 'primary'}" data-result="1">${esc(confirmText)}</button>
      </div>`;

    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      layer.close();
      resolve(value);
    };
    const layer = createLayer({ backdrop, panel, dialog: true, onDismiss: () => finish(false) });
    layer.dismissForce = () => finish(false);

    panel.addEventListener('click', (e) => {
      const btn = e.target instanceof Element ? e.target.closest('[data-result]') : null;
      if (!btn) return;
      haptic();
      finish(btn.dataset.result === '1');
    });
    panel.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !(document.activeElement instanceof HTMLButtonElement)) {
        e.preventDefault();
        finish(true);
      }
    });

    const focusTarget = danger ? panel.querySelector('[data-result="0"]') : panel.querySelector('[data-result="1"]');
    try { (focusTarget || panel).focus({ preventScroll: true }); } catch (e) { /* ignorieren */ }
  });
}

/**
 * Auswahl-Sheet mit Aktionen → Promise<value|null>
 * actions: [{ label, value, sub?, icon? (SVG-String), danger?, disabled? }]
 */
export function actionSheet({ title = '', actions = [], cancelText = 'Abbrechen' } = {}) {
  return new Promise((resolve) => {
    let result = null;
    const list = actions.map((a, i) => `
      <button type="button" class="list-item tappable" data-idx="${i}" ${a.disabled ? 'disabled' : ''}${a.danger ? ' style="color:var(--danger)"' : ''}>
        ${a.icon ? `<span class="li-icon">${a.icon}</span>` : ''}
        <span class="li-main"><span class="li-title">${esc(a.label)}</span>${a.sub ? `<span class="li-sub">${esc(a.sub)}</span>` : ''}</span>
      </button>`).join('');
    const sheet = openSheet({
      title,
      body: `<div class="list action-list">${list}</div>`,
      footer: cancelText ? `<button type="button" class="btn block" data-cancel>${esc(cancelText)}</button>` : null,
      onClose: () => resolve(result)
    });
    sheet.el.addEventListener('click', (e) => {
      const t = e.target instanceof Element ? e.target : null;
      if (!t) return;
      const item = t.closest('[data-idx]');
      if (item && !item.disabled) {
        haptic();
        result = actions[Number(item.dataset.idx)].value;
        sheet.close();
      } else if (t.closest('[data-cancel]')) {
        sheet.close();
      }
    });
  });
}

// ---------- Formular-Sheet ----------

function displayValue(f) {
  const v = f.value;
  if (v === null || v === undefined) return '';
  if (f.type === 'number' && typeof v === 'number') return String(v).replace('.', ',');
  return String(v);
}

function optionIndex(options, value) {
  return options.findIndex((o) => String(o.value) === String(value));
}

function fieldHTML(f, i, fid) {
  const id = `${fid}-${i}`;
  const type = f.type || 'text';
  const req = f.required ? ' required aria-required="true"' : '';
  const ph = f.placeholder ? ` placeholder="${esc(f.placeholder)}"` : '';
  const label = f.label ? `<label for="${id}">${esc(f.label)}</label>` : '';
  const hint = f.hint ? `<div class="hint">${esc(f.hint)}</div>` : '';
  const common = `id="${id}" name="${esc(f.name)}" data-idx="${i}"${req}`;
  const options = Array.isArray(f.options) ? f.options : [];
  let control = '';

  switch (type) {
    case 'textarea':
      control = `<textarea class="textarea" ${common}${ph} rows="${Number(f.rows) || 4}"${f.maxlength ? ` maxlength="${Number(f.maxlength)}"` : ''}>${esc(displayValue(f))}</textarea>`;
      break;
    case 'select': {
      const sel = optionIndex(options, f.value);
      control = `<select class="select" ${common}>
        ${f.placeholder ? `<option value="" ${sel === -1 ? 'selected' : ''} disabled>${esc(f.placeholder)}</option>` : ''}
        ${options.map((o, oi) => `<option value="${oi}" ${oi === sel || (sel === -1 && !f.placeholder && oi === 0) ? 'selected' : ''}>${esc(o.label ?? o.value)}</option>`).join('')}
      </select>`;
      break;
    }
    case 'chips': {
      const sel = optionIndex(options, f.value);
      control = `<div class="chips" role="radiogroup" ${common.replace(`id="${id}"`, `id="${id}" aria-labelledby="${id}-l"`)}>
        ${options.map((o, oi) => `<button type="button" class="chip${oi === sel ? ' active' : ''}" role="radio" aria-checked="${oi === sel}" data-opt="${oi}">${esc(o.label ?? o.value)}</button>`).join('')}
      </div>`;
      return `<div class="field" data-field="${i}"><label id="${id}-l">${esc(f.label || '')}</label>${control}${hint}</div>`;
    }
    case 'checkbox': {
      const on = Boolean(f.value);
      return `<div class="field field-check" data-field="${i}">
        <div class="hstack gap-2">
          <button type="button" class="check${on ? ' on' : ''}" role="checkbox" aria-checked="${on}" ${common} aria-label="${esc(f.label || '')}"></button>
          <label for="${id}" class="grow">${esc(f.label || '')}</label>
        </div>${hint}</div>`;
    }
    case 'number': {
      const integer = f.step !== undefined && Number.isInteger(Number(f.step)) && !String(f.step).includes('.');
      control = `<input class="input" type="text" inputmode="${integer ? 'numeric' : 'decimal'}" autocomplete="off" enterkeyhint="done" ${common}${ph} value="${esc(displayValue(f))}">`;
      break;
    }
    case 'date':
    case 'time':
      control = `<input class="input" type="${type}" enterkeyhint="done" ${common} value="${esc(displayValue(f))}"${f.min ? ` min="${esc(f.min)}"` : ''}${f.max ? ` max="${esc(f.max)}"` : ''}>`;
      break;
    default:
      control = `<input class="input" type="text" autocomplete="off" enterkeyhint="done" ${common}${ph} value="${esc(displayValue(f))}"${f.maxlength ? ` maxlength="${Number(f.maxlength)}"` : ''}>`;
  }
  return `<div class="field" data-field="${i}">${label}${control}${hint}</div>`;
}

function setFieldError(form, idx, message) {
  const field = form.querySelector(`[data-field="${idx}"]`);
  if (!field) return;
  field.classList.add('has-error', 'invalid');
  const ctrl = field.querySelector('[data-idx]');
  if (ctrl) {
    ctrl.classList.add('invalid');
    ctrl.setAttribute('aria-invalid', 'true');
  }
  let err = field.querySelector('.field-error');
  if (!err) {
    err = document.createElement('div');
    err.className = 'field-error';
    err.setAttribute('role', 'alert');
    field.append(err);
  }
  err.textContent = message;
}

function clearFieldErrors(form) {
  form.querySelectorAll('.field.has-error').forEach((f) => f.classList.remove('has-error'));
  form.querySelectorAll('.invalid').forEach((c) => c.classList.remove('invalid'));
  form.querySelectorAll('[aria-invalid]').forEach((c) => c.removeAttribute('aria-invalid'));
  form.querySelectorAll('.field-error').forEach((e) => e.remove());
}

/**
 * Formular im Bottom-Sheet → Promise<values|null>
 * fields: [{ name, label, type, value, options, placeholder, step, min, max, required, hint, rows, maxlength, half, autofocus }]
 *   autofocus (Standard false) wirkt nur auf Geräten mit physischer Tastatur – nie auf dem iPhone.
 *   type: 'text'|'number'|'date'|'time'|'select'|'textarea'|'chips'|'checkbox'
 *   number → Number|null, select/chips → value der gewählten Option, checkbox → Boolean, text → getrimmter String
 *   half:true → zwei aufeinanderfolgende Felder nebeneinander
 * onDelete: true oder Funktion → zeigt „Löschen“; resolved mit { __delete: true } (Funktion wird vorher aufgerufen).
 */
export function formSheet({ title = '', fields = [], submitText = 'Speichern', onDelete = null, deleteText = 'Löschen', full = false } = {}) {
  return new Promise((resolve) => {
    const fid = `form-${++seq}`;
    let result = null;

    // Jede Zeile (Einzelfeld oder Zweierreihe) bekommt denselben Abstand nach oben.
    let html = '';
    for (let i = 0; i < fields.length; i++) {
      const f = fields[i];
      const spaced = i > 0 ? ' style="margin-top:14px"' : '';
      if (f.half && fields[i + 1] && fields[i + 1].half) {
        html += `<div class="grid-2 form-row"${spaced}>${fieldHTML(f, i, fid)}${fieldHTML(fields[i + 1], i + 1, fid)}</div>`;
        i++;
      } else {
        html += `<div class="form-row"${spaced}>${fieldHTML(f, i, fid)}</div>`;
      }
    }

    const form = document.createElement('form');
    form.className = 'form-sheet';
    form.id = fid;
    form.noValidate = true;
    form.setAttribute('autocomplete', 'off');
    form.innerHTML = html;

    // Buttons direkt im Footer (components.css: .sheet-footer > .btn teilt sich die Breite).
    const footer = `${onDelete ? `<button type="button" class="btn danger" data-act="delete">${esc(deleteText)}</button>` : ''}
      <button type="button" class="btn primary" data-act="submit">${esc(submitText)}</button>`;

    const autoIdx = fields.findIndex((f) => f.autofocus === true);
    const sheet = openSheet({
      title,
      body: form,
      footer,
      full,
      className: 'form-sheet-wrap',
      autofocus: autoIdx >= 0 ? `[data-idx="${autoIdx}"]` : null,
      onClose: () => resolve(result)
    });

    const state = fields.map((f) => {
      const options = Array.isArray(f.options) ? f.options : [];
      if (f.type === 'chips') return { chip: optionIndex(options, f.value) };
      if (f.type === 'checkbox') return { checked: Boolean(f.value) };
      return {};
    });

    form.addEventListener('click', (e) => {
      const t = e.target instanceof Element ? e.target : null;
      if (!t) return;
      const chip = t.closest('.chip[data-opt]');
      if (chip) {
        const group = chip.closest('[data-idx]');
        const idx = Number(group.dataset.idx);
        state[idx].chip = Number(chip.dataset.opt);
        group.querySelectorAll('.chip').forEach((c) => {
          const active = c === chip;
          c.classList.toggle('active', active);
          c.setAttribute('aria-checked', String(active));
        });
        haptic();
        return;
      }
      const check = t.closest('.check[data-idx]');
      if (check) {
        const idx = Number(check.dataset.idx);
        state[idx].checked = !state[idx].checked;
        check.classList.toggle('on', state[idx].checked);
        check.setAttribute('aria-checked', String(state[idx].checked));
        haptic();
      }
    });

    const collect = () => {
      clearFieldErrors(form);
      const values = {};
      let firstError = -1;
      const fail = (i, msg) => {
        setFieldError(form, i, msg);
        if (firstError === -1) firstError = i;
      };
      fields.forEach((f, i) => {
        const type = f.type || 'text';
        const options = Array.isArray(f.options) ? f.options : [];
        const ctrl = form.querySelector(`[data-idx="${i}"]`);
        if (type === 'chips') {
          const sel = state[i].chip;
          if (sel === -1 || sel === undefined) {
            if (f.required) fail(i, 'Bitte wähle eine Option.');
            values[f.name] = null;
          } else {
            values[f.name] = options[sel].value;
          }
          return;
        }
        if (type === 'checkbox') {
          values[f.name] = Boolean(state[i].checked);
          return;
        }
        if (type === 'select') {
          const sel = ctrl.value === '' ? -1 : Number(ctrl.value);
          if (sel === -1) {
            if (f.required) fail(i, 'Bitte wähle eine Option.');
            values[f.name] = null;
          } else {
            values[f.name] = options[sel].value;
          }
          return;
        }
        const raw = type === 'textarea' ? ctrl.value.replace(/\s+$/, '') : ctrl.value.trim();
        if (type === 'number') {
          if (raw === '') {
            if (f.required) fail(i, 'Bitte gib einen Wert ein.');
            values[f.name] = null;
            return;
          }
          const n = fmt.parse(raw);
          if (n === null) { fail(i, 'Bitte gib eine Zahl ein.'); return; }
          if (f.min !== undefined && f.min !== null && f.min !== '' && n < Number(f.min)) { fail(i, `Mindestens ${fmt.num(f.min, 2)}.`); return; }
          if (f.max !== undefined && f.max !== null && f.max !== '' && n > Number(f.max)) { fail(i, `Höchstens ${fmt.num(f.max, 2)}.`); return; }
          values[f.name] = n;
          return;
        }
        if (f.required && raw === '') fail(i, 'Dieses Feld ist erforderlich.');
        values[f.name] = raw;
      });
      if (firstError !== -1) {
        // Fehlerfeld nur in den Blick scrollen – kein Fokus, damit keine Tastatur aufspringt.
        const field = form.querySelector(`[data-field="${firstError}"]`);
        if (field) {
          try { field.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) { field.scrollIntoView(); }
        }
        haptic(30);
        return null;
      }
      return values;
    };

    const submit = () => {
      const values = collect();
      if (!values) return;
      result = values;
      sheet.close();
    };

    form.addEventListener('submit', (e) => { e.preventDefault(); submit(); });
    form.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.isComposing) return;
      const t = e.target;
      if (t instanceof HTMLTextAreaElement) {
        if (e.metaKey || e.ctrlKey) { e.preventDefault(); submit(); }
        return;
      }
      if (t instanceof HTMLInputElement) {
        e.preventDefault();
        submit();
      }
    });

    sheet.footer.addEventListener('click', (e) => {
      const btn = e.target instanceof Element ? e.target.closest('[data-act]') : null;
      if (!btn) return;
      if (btn.dataset.act === 'submit') {
        submit();
      } else if (btn.dataset.act === 'delete') {
        haptic();
        if (typeof onDelete === 'function') {
          try { onDelete(); } catch (err) { setTimeout(() => { throw err; }, 0); }
        }
        result = { __delete: true };
        sheet.close();
      }
    });
  });
}

// ---------- Toasts ----------
// components.css: .toast-host (fixed über der Tabbar, Flex-Spalte) enthält die .toast-Elemente.
// Sichtbar mit .open, ohne die Klasse animiert der Toast weich heraus. Typen: .toast-error / .toast-success.

const MAX_TOASTS = 3;
const TOAST_OUT_MS = 260;
const activeToasts = [];
let toastHost = null;

function getToastHost() {
  if (toastHost && document.body.contains(toastHost)) return toastHost;
  toastHost = document.querySelector('.toast-host');
  if (!toastHost) {
    toastHost = document.createElement('div');
    toastHost.className = 'toast-host';
    document.body.append(toastHost);
  }
  return toastHost;
}

/**
 * Kurze Meldung unten. → { close() }
 * Optionen: actionText + onAction (z. B. „Rückgängig“), duration (ms, Standard 3000; mit Aktion mind. 5000),
 * type: 'error' (roter Punkt) | 'success' (grüner Punkt) | ''.
 */
export function toast(message, { actionText = '', onAction = null, duration = 3000, type = '' } = {}) {
  const text = String(message ?? '');

  if (!actionText) {
    const same = activeToasts.find((t) => t.text === text && !t.hasAction);
    if (same) { same.restart(); return same.handle; }
  }
  while (activeToasts.length >= MAX_TOASTS) activeToasts[0].dismiss();

  const isError = type === 'error' || type === 'danger';
  const el = document.createElement('div');
  el.className = ['toast', isError ? 'toast-error' : '', type === 'success' ? 'toast-success' : ''].filter(Boolean).join(' ');
  el.setAttribute('role', isError ? 'alert' : 'status');
  el.setAttribute('aria-live', isError ? 'assertive' : 'polite');
  el.innerHTML = `<span class="toast-msg">${esc(text)}</span>${actionText ? `<button type="button" class="toast-action">${esc(actionText)}</button>` : ''}`;

  const life = actionText ? Math.max(duration, 5000) : duration;
  let timer = null;
  let gone = false;
  const entry = {
    el,
    text,
    hasAction: Boolean(actionText),
    dismiss() {
      if (gone) return;
      gone = true;
      clearTimeout(timer);
      const i = activeToasts.indexOf(entry);
      if (i !== -1) activeToasts.splice(i, 1);
      el.classList.remove('open');
      setTimeout(() => {
        el.remove();
        if (toastHost && !toastHost.childElementCount) {
          toastHost.remove();
          toastHost = null;
        }
      }, TOAST_OUT_MS);
    },
    restart() {
      clearTimeout(timer);
      timer = setTimeout(() => entry.dismiss(), life);
    },
    handle: null
  };
  entry.handle = { close: () => entry.dismiss() };

  const btn = el.querySelector('.toast-action');
  if (btn) {
    btn.addEventListener('click', () => {
      haptic();
      entry.dismiss();
      if (typeof onAction === 'function') {
        try { onAction(); } catch (err) { setTimeout(() => { throw err; }, 0); }
      }
    });
  }

  activeToasts.push(entry);
  getToastHost().append(el);
  // Reflow erzwingen, damit die Einblend-Transition greift.
  void el.offsetHeight;
  requestAnimationFrame(() => { if (!gone) el.classList.add('open'); });
  entry.restart();
  return entry.handle;
}
