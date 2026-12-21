// Einstellungen: Darstellung, Profil & Ernährung, Ziele, Training, Daten & Datenschutz, Info.
import { store, APP_VERSION } from '../core/store.js';
import { esc, openSheet, confirmDialog, actionSheet, toast, navigate, fmt, haptic, debounce } from '../core/ui.js';
import { icon } from '../core/icons.js';
import { progress } from '../core/charts.js';
import { todayISO, fmtDate, isoFromTs } from '../core/date.js';
import { computeGoals, GOAL_PRESETS, ACTIVITY_LEVELS, activityLevel, FIBER_GOAL, SALT_MAX } from '../core/goals.js';
import { exportImages, importImages, imageUsage, clearImages, mediaSupported } from '../core/media.js';

const THEMES = [
  { id: 'black', label: 'Schwarz' },
  { id: 'graphite', label: 'Graphit' },
  { id: 'light', label: 'Hell' }
];

const ACCENTS = [
  { id: 'mono', label: 'Neutral' },
  { id: 'blue', label: 'Blau' },
  { id: 'green', label: 'Grün' },
  { id: 'orange', label: 'Orange' },
  { id: 'red', label: 'Rot' },
  { id: 'violet', label: 'Violett' },
  { id: 'pink', label: 'Pink' }
];

const GOALS = GOAL_PRESETS;

const DIETS = [
  { id: 'omnivore', label: 'Alles', desc: 'Vorschläge mit Fleisch, Fisch und pflanzlichen Lebensmitteln.' },
  { id: 'vegetarian', label: 'Vegetarisch', desc: 'Kein Fleisch, kein Fisch – Vorschläge und Suche filtern danach.' },
  { id: 'vegan', label: 'Vegan', desc: 'Rein pflanzlich – keine tierischen Produkte in Vorschlägen.' }
];

const WEEK_STARTS = [
  { id: 1, label: 'Montag' },
  { id: 0, label: 'Sonntag' }
];

const SEXES = [
  { id: 'm', label: 'Männlich' },
  { id: 'f', label: 'Weiblich' }
];

const WEEKDAYS = [
  { id: 1, short: 'Mo', long: 'Montag' },
  { id: 2, short: 'Di', long: 'Dienstag' },
  { id: 3, short: 'Mi', long: 'Mittwoch' },
  { id: 4, short: 'Do', long: 'Donnerstag' },
  { id: 5, short: 'Fr', long: 'Freitag' },
  { id: 6, short: 'Sa', long: 'Samstag' },
  { id: 7, short: 'So', long: 'Sonntag' }
];

/** Zahlenfelder: Schlüssel → Grenzen und Darstellung. optional:true → leer = automatisch (null). */
const NUM_FIELDS = {
  bodyweight: { min: 30, max: 300, digits: 1, label: 'Körpergewicht' },
  heightCm: { min: 100, max: 250, digits: 0, label: 'Größe' },
  age: { min: 10, max: 100, digits: 0, label: 'Alter' },
  kcalGoal: { min: 800, max: 8000, digits: 0, label: 'Kalorien' },
  proteinGoal: { min: 0, max: 500, digits: 0, label: 'Protein' },
  carbsGoal: { min: 0, max: 1000, digits: 0, label: 'Kohlenhydrate' },
  fatGoal: { min: 0, max: 400, digits: 0, label: 'Fett' },
  fiberGoal: { min: 0, max: 150, digits: 0, label: 'Ballaststoffe', optional: true },
  sugarMax: { min: 0, max: 500, digits: 0, label: 'Zucker', optional: true },
  saltMax: { min: 0, max: 30, digits: 1, label: 'Salz', optional: true },
  restTimer: { min: 15, max: 600, digits: 0, label: 'Pausen-Timer' },
  trainingGoal: { min: 1, max: 14, digits: 0, label: 'Wochenziel' }
};

const PROFILE_KEYS = ['bodyweight', 'heightCm', 'age'];
const MACRO_KEYS = ['kcalGoal', 'proteinGoal', 'carbsGoal', 'fatGoal'];

const REST_PRESETS = [60, 90, 120, 180];

// Sheets hängen am <body>, nicht in der View: .v-settings am Sheet selbst, damit die View-Styles greifen.
const SHEET_CLASS = 'v-settings v-settings-sheet';

function safeIcon(name, opts) {
  try { return icon(name, opts); } catch (e) { return ''; }
}

function numStr(value, digits) {
  if (value === null || value === undefined || value === '') return '';
  const n = Number(value);
  if (!Number.isFinite(n)) return '';
  const factor = 10 ** digits;
  return String(Math.round(n * factor) / factor).replace('.', ',');
}

function parseNum(str) {
  return fmt.parse(str);
}

// ---------- Berechnung ----------

/** Kompatibel zu V1: Ziele aus dem Profil (Formel in core/goals.js). goal = Ziel-Objekt. */
export function calcGoals(s) {
  const r = computeGoals(s);
  const goal = GOALS.find((g) => g.id === r.goal) || GOALS[0];
  return { ...r, goal };
}

function macroKcal(p, c, f) {
  return Math.round((Number(p) || 0) * 4 + (Number(c) || 0) * 4 + (Number(f) || 0) * 9);
}

function weekdaysOf(s) {
  const raw = Array.isArray(s.trainingWeekdays) ? s.trainingWeekdays : [];
  const days = Array.from(new Set(raw.map(Number).filter((d) => Number.isInteger(d) && d >= 1 && d <= 7)));
  return days.sort((a, b) => a - b);
}

function weekdaysText(days) {
  if (!days.length) return 'Keine Trainingstage gewählt';
  const names = days.map((d) => (WEEKDAYS.find((w) => w.id === d) || {}).short).filter(Boolean);
  return `${days.length}× pro Woche · ${names.join(', ')}`;
}

// ---------- Hilfen ----------

function isStandalone() {
  try {
    return navigator.standalone === true || window.matchMedia('(display-mode: standalone)').matches;
  } catch (e) {
    return false;
  }
}

function latestBodyweight() {
  const list = store.all('bodyweight').filter((b) => b && b.date && Number(b.kg) > 0);
  if (!list.length) return null;
  list.sort((a, b) => (a.date === b.date ? (b.createdAt || 0) - (a.createdAt || 0) : (a.date < b.date ? 1 : -1)));
  return list[0];
}

function fmtBytes(bytes) {
  const b = Number(bytes) || 0;
  if (b < 1024) return `${fmt.num(b)} B`;
  if (b < 1024 * 1024) return `${fmt.num(b / 1024, b < 10240 ? 1 : 0)} KB`;
  return `${fmt.num(b / (1024 * 1024), 1)} MB`;
}

const STORAGE_WARN_PERCENT = 80;

/** Inhalt der Zeile „Speicher“. Fotos liegen in einem eigenen Speicher und zählen nicht zum Balken. */
function usageHTML({ bytes, items, limitBytes, percent }, media) {
  const low = percent >= STORAGE_WARN_PERCENT;
  const photos = media && media.count
    ? `<div class="li-sub wrap num">Fotos getrennt: ${esc(fmt.num(media.count))} · ${esc(fmtBytes(media.bytes))}</div>`
    : '';
  return `
    <div class="st-usage-head">
      <span class="li-title">Speicher</span>
      <span class="small muted num">${percent < 1 ? 'unter 1' : esc(fmt.num(percent))} % belegt</span>
    </div>
    <div class="st-usage-bar">${progress({ value: percent, max: 100, color: low ? 'var(--warning)' : 'var(--accent)' })}</div>
    <div class="li-sub wrap num">${esc(fmt.num(items))} ${items === 1 ? 'Eintrag' : 'Einträge'} · ${esc(fmtBytes(bytes))} von ${esc(fmtBytes(limitBytes))}</div>
    ${photos}
    ${low ? '<div class="li-sub wrap st-usage-warn">Der Platz wird knapp. Exportiere ein Backup und lösche Einträge, die du nicht mehr brauchst.</div>' : ''}`;
}

function backupFileName(withPhotos) {
  return `life-backup-${todayISO()}${withPhotos ? '-mit-fotos' : ''}.json`;
}

async function buildBackup(withPhotos) {
  const backup = store.exportAll();
  if (withPhotos && mediaSupported()) {
    const images = await exportImages();
    if (Object.keys(images).length) backup.images = images;
  }
  return JSON.stringify(backup, null, withPhotos ? 0 : 2);
}

async function copyText(text) {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch (e) { /* Fallback unten */ }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;font-size:16px';
    document.body.append(ta);
    ta.select();
    ta.setSelectionRange(0, text.length);
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch (e) {
    return false;
  }
}

function backupSummary(parsed) {
  const when = parsed.exportedAt ? new Date(parsed.exportedAt) : null;
  const date = when && !Number.isNaN(when.getTime()) ? fmtDate(isoFromTs(when.getTime()), 'numeric') : 'unbekanntem Datum';
  const n = parsed.stats.items;
  const photos = Number(parsed.stats.images) || 0;
  return `Backup vom ${date} · ${fmt.num(n)} ${n === 1 ? 'Eintrag' : 'Einträge'}${photos ? ` · ${fmt.num(photos)} ${photos === 1 ? 'Foto' : 'Fotos'}` : ''}`;
}

// ---------- Rendering ----------

function themeTiles(s) {
  return THEMES.map((t) => {
    const active = s.theme === t.id;
    return `
      <button type="button" class="st-theme${active ? ' active' : ''}" data-theme-opt="${t.id}" role="radio" aria-checked="${active}">
        <span class="st-theme-preview" data-preview="${t.id}" aria-hidden="true">
          <span class="stp-head"></span>
          <span class="stp-card"><span class="stp-line"></span><span class="stp-line short"></span></span>
          <span class="stp-card small"><span class="stp-dot"></span><span class="stp-line short"></span></span>
          <span class="stp-tabbar"><i></i><i></i><i></i></span>
        </span>
        <span class="st-theme-label">${esc(t.label)}</span>
      </button>`;
  }).join('');
}

function accentDots(s) {
  return ACCENTS.map((a) => {
    const active = s.accent === a.id;
    return `
      <button type="button" class="st-accent${active ? ' active' : ''}" data-accent-opt="${a.id}" role="radio" aria-checked="${active}" aria-label="${esc(a.label)}" title="${esc(a.label)}">
        <span class="st-swatch">${safeIcon('check', { size: 16 })}</span>
      </button>`;
  }).join('');
}

function segmented(name, options, current, label) {
  return `<div class="segmented" role="radiogroup" data-seg="${name}"${label ? ` aria-label="${esc(label)}"` : ''}>
    ${options.map((o) => {
    const on = String(o.id) === String(current);
    return `<button type="button" class="${on ? 'active' : ''}" data-value="${esc(String(o.id))}" role="radio" aria-checked="${on}">${esc(o.label)}</button>`;
  }).join('')}
  </div>`;
}

function numberRow(key, label, unit, s, iconName) {
  const f = NUM_FIELDS[key];
  return `
    <label class="list-item st-field">
      ${iconName ? `<span class="li-icon">${safeIcon(iconName)}</span>` : ''}
      <span class="li-main"><span class="li-title">${esc(label)}</span></span>
      <span class="li-end st-input-wrap">
        <input class="st-input num" type="text" inputmode="${f.digits ? 'decimal' : 'numeric'}" enterkeyhint="done" autocomplete="off"
          data-key="${key}" value="${esc(numStr(s[key], f.digits))}" aria-label="${esc(label)}">
        <span class="st-unit">${esc(unit)}</span>
      </span>
    </label>`;
}

function limitRow(key, label, unit, iconName, colorVar, sub) {
  const f = NUM_FIELDS[key];
  return `
    <label class="list-item st-field" style="--goal-color: var(${colorVar})">
      <span class="li-icon st-limit-icon">${safeIcon(iconName)}</span>
      <span class="li-main"><span class="li-title">${esc(label)}</span><span class="li-sub">${esc(sub)}</span></span>
      <span class="li-end st-input-wrap">
        <input class="st-input num" type="text" inputmode="${f.digits ? 'decimal' : 'numeric'}" enterkeyhint="done" autocomplete="off"
          data-key="${key}" aria-label="${esc(label)}">
        <span class="st-unit">${esc(unit)}</span>
      </span>
    </label>`;
}

function goalCard(key, label, unit, colorVar) {
  return `
    <label class="card pad st-goal" style="--goal-color: var(${colorVar})">
      <span class="st-goal-label small muted"><span class="st-goal-dot"></span>${esc(label)}</span>
      <span class="st-goal-input">
        <input class="st-input num" type="text" inputmode="numeric" enterkeyhint="done" autocomplete="off" data-key="${key}" aria-label="${esc(label)}">
        <span class="st-unit">${esc(unit)}</span>
      </span>
    </label>`;
}

function switchRow(key, iconName, title, sub, on) {
  return `
    <div class="list-item st-switch-row">
      <span class="li-icon">${safeIcon(iconName)}</span>
      <span class="li-main"><span class="li-title wrap">${esc(title)}</span>${sub ? `<span class="li-sub wrap" data-ref="${key}Sub">${esc(sub)}</span>` : ''}</span>
      <span class="li-end">
        <button type="button" class="switch" role="switch" data-switch="${key}" aria-checked="${on ? 'true' : 'false'}" aria-label="${esc(title)}"></button>
      </span>
    </div>`;
}

function dataRow(act, iconName, title, sub, danger = false) {
  return `
    <button type="button" class="list-item tappable${danger ? ' st-danger' : ''}" data-act="${act}">
      <span class="li-icon">${safeIcon(iconName)}</span>
      <span class="li-main"><span class="li-title">${esc(title)}</span>${sub ? `<span class="li-sub">${esc(sub)}</span>` : ''}</span>
      <span class="li-end">${safeIcon('chevron-right', { size: 18 })}</span>
    </button>`;
}

function weekdayChips(s) {
  const days = weekdaysOf(s);
  return WEEKDAYS.map((d) => {
    const on = days.includes(d.id);
    return `<button type="button" class="chip st-wd${on ? ' active' : ''}" data-wd="${d.id}" role="checkbox" aria-checked="${on}" aria-label="${esc(d.long)}">${esc(d.short)}</button>`;
  }).join('');
}

function template(s) {
  const act = activityLevel(s.activity);
  return `
    <header class="view-header">
      <a class="vh-back" href="#home" data-act="back">${safeIcon('chevron-left')}<span>Home</span></a>
      <h1 class="vh-title">Einstellungen</h1>
    </header>

    <div class="view-body">
      <section class="section">
        <div class="section-head"><h2 class="section-title">Darstellung</h2></div>
        <div class="st-themes" role="radiogroup" aria-label="Theme">${themeTiles(s)}</div>
        <div class="card pad mt-3">
          <div class="st-label small muted">Akzentfarbe</div>
          <div class="st-accents" role="radiogroup" aria-label="Akzentfarbe">${accentDots(s)}</div>
        </div>
      </section>

      <section class="section">
        <div class="section-head"><h2 class="section-title">Profil</h2></div>
        <div class="list">
          <label class="list-item st-field">
            <span class="li-icon">${safeIcon('user')}</span>
            <span class="li-main"><span class="li-title">Name</span></span>
            <span class="li-end st-input-wrap">
              <input class="st-input st-input-text" type="text" enterkeyhint="done" autocomplete="given-name" maxlength="40"
                data-key="name" placeholder="Dein Name" aria-label="Name">
            </span>
          </label>
          ${numberRow('bodyweight', 'Körpergewicht', 'kg', s, 'weight')}
          ${numberRow('heightCm', 'Größe', 'cm', s, 'arrow-up')}
          ${numberRow('age', 'Alter', 'Jahre', s, 'user')}
        </div>
        <div class="st-bw-hint mt-2" data-ref="bwHint"></div>
        <div class="card pad mt-3 vstack">
          <div>
            <div class="st-label small muted">Geschlecht</div>
            ${segmented('sex', SEXES, s.sex, 'Geschlecht')}
          </div>
          <div>
            <div class="st-label small muted">Ziel</div>
            ${segmented('goal', GOALS, s.goal, 'Ziel')}
            <p class="tiny muted mt-2" data-ref="goalDesc"></p>
          </div>
          <div>
            <div class="st-label small muted">Ernährungsweise</div>
            ${segmented('diet', DIETS, s.diet, 'Ernährungsweise')}
            <p class="tiny muted mt-2" data-ref="dietDesc"></p>
          </div>
        </div>
        <div class="list mt-3">
          <button type="button" class="list-item tappable" data-act="activity">
            <span class="li-icon">${safeIcon('activity')}</span>
            <span class="li-main"><span class="li-title">Aktivität</span><span class="li-sub" data-ref="activitySub">${esc(act.desc)}</span></span>
            <span class="li-end muted"><span data-ref="activityLabel">${esc(act.label)}</span>${safeIcon('chevron-right', { size: 18 })}</span>
          </button>
        </div>
      </section>

      <section class="section">
        <div class="section-head">
          <h2 class="section-title">Tagesziele</h2>
          <button type="button" data-act="calc">${safeIcon('sparkles', { size: 16 })}Berechnen</button>
        </div>
        <div class="list mb-3">
          ${switchRow('autoGoals', 'refresh', 'Ziele automatisch an Gewicht anpassen', 'Neues Körpergewicht oder Profil → Kalorien und Makros werden neu berechnet.', s.autoGoals)}
        </div>
        <div class="grid-2">
          ${goalCard('kcalGoal', 'Kalorien', 'kcal', '--c-kcal')}
          ${goalCard('proteinGoal', 'Protein', 'g', '--c-protein')}
          ${goalCard('carbsGoal', 'Kohlenhydrate', 'g', '--c-carbs')}
          ${goalCard('fatGoal', 'Fett', 'g', '--c-fat')}
        </div>
        <p class="tiny muted mt-2" data-ref="macroHint"></p>
        <div class="list mt-3">
          ${limitRow('fiberGoal', 'Ballaststoffe', 'g', 'leaf', '--c-fiber', 'Mindestens · leer = automatisch')}
          ${limitRow('sugarMax', 'Zucker', 'g', 'droplet', '--c-sugar', 'Höchstens · leer = automatisch')}
          ${limitRow('saltMax', 'Salz', 'g', 'alert', '--c-salt', 'Höchstens · leer = automatisch')}
        </div>
        <p class="tiny muted mt-2">Richtwerte pro Tag: mind. ${esc(fmt.num(FIBER_GOAL))} g Ballaststoffe, Zucker max. 10 % der Kalorien, Salz max. ${esc(fmt.num(SALT_MAX))} g.</p>
        <button type="button" class="btn block mt-3" data-act="calc">${safeIcon('target', { size: 18 })}Ziele aus Profil berechnen</button>
      </section>

      <section class="section">
        <div class="section-head"><h2 class="section-title">Training</h2></div>
        <div class="card pad">
          <div class="st-label small muted">Trainingstage</div>
          <div class="st-weekdays" role="group" aria-label="Trainingstage" data-ref="weekdays">${weekdayChips(s)}</div>
          <p class="tiny muted mt-2 num" data-ref="weekdaysText"></p>
        </div>
        <div class="card pad vstack mt-3">
          <div class="hstack">
            <span class="st-rest-icon">${safeIcon('timer')}</span>
            <div class="spacer">
              <div class="bold">Pausen-Timer</div>
              <div class="tiny muted">Standard nach jedem Satz</div>
            </div>
            <div class="stepper st-rest-stepper">
              <button type="button" data-act="rest-dec" aria-label="15 Sekunden weniger">${safeIcon('minus', { size: 18 })}</button>
              <input class="num" type="text" inputmode="numeric" enterkeyhint="done" data-key="restTimer" aria-label="Pausen-Timer in Sekunden">
              <button type="button" data-act="rest-inc" aria-label="15 Sekunden mehr">${safeIcon('plus', { size: 18 })}</button>
            </div>
          </div>
          <div class="hstack">
            <div class="chips" data-ref="restChips">
              ${REST_PRESETS.map((sec) => `<button type="button" class="chip" data-rest="${sec}">${fmt.mmss(sec)}</button>`).join('')}
            </div>
            <span class="spacer"></span>
            <span class="small muted num" data-ref="restText"></span>
          </div>
        </div>
        <div class="card pad mt-3">
          <div class="st-label small muted">Woche beginnt am</div>
          ${segmented('weekStart', WEEK_STARTS, Number(s.weekStart) === 0 ? 0 : 1, 'Woche beginnt am')}
        </div>
      </section>

      <section class="section">
        <div class="section-head"><h2 class="section-title">Daten & Datenschutz</h2></div>
        <div class="card pad st-privacy">
          <span class="st-install-icon ok">${safeIcon('shield-check')}</span>
          <div>
            <div class="bold">Alle Daten bleiben auf diesem Gerät</div>
            <p class="small muted mt-1">Kein Konto, keine Cloud, kein Tracking. Nur die Online-Suche und der Barcode-Scan fragen Open Food Facts nach Produktdaten – deine Einträge werden dabei nie gesendet. Sichere regelmäßig ein Backup.</p>
          </div>
        </div>
        <div class="list mt-3">
          ${dataRow('export', 'download', 'Backup exportieren', 'Als JSON-Datei speichern')}
          ${dataRow('copy', 'copy', 'In Zwischenablage kopieren', 'Backup als Text (ohne Fotos)')}
          ${dataRow('import-file', 'upload', 'Backup-Datei importieren', 'JSON-Datei auswählen')}
          ${dataRow('import-text', 'note', 'Backup aus Text einfügen', 'Kopierten Backup-Text einfügen')}
        </div>
        <div class="list mt-3${mediaSupported() ? '' : ' hidden'}">
          ${switchRow('backupPhotos', 'image', 'Fotos ins Backup aufnehmen', 'Fotos deiner Gerichte werden mitgesichert – die Datei wird größer.', s.backupPhotos)}
        </div>
        <input type="file" accept="application/json,.json,text/plain" class="hidden" data-ref="fileInput" tabindex="-1" aria-hidden="true">
        <div class="list mt-3">
          <div class="list-item">
            <span class="li-icon">${safeIcon('smartphone')}</span>
            <div class="li-main" data-ref="usage"></div>
          </div>
        </div>
        <div class="list mt-3">
          ${dataRow('wipe', 'trash', 'Alle Daten löschen', 'Entfernt alles von diesem Gerät', true)}
        </div>
      </section>

      <section class="section">
        <div class="section-head"><h2 class="section-title">Info</h2></div>
        <div class="card pad st-install" data-ref="install"></div>
        <div class="list mt-3">
          <div class="list-item">
            <span class="li-icon">${safeIcon('info')}</span>
            <span class="li-main"><span class="li-title">Version</span></span>
            <span class="li-end muted num">${esc(APP_VERSION)}</span>
          </div>
          <div class="list-item">
            <span class="li-icon">${safeIcon('download')}</span>
            <span class="li-main"><span class="li-title">Offline-Modus</span></span>
            <span class="li-end muted" data-ref="offline"></span>
          </div>
          <div class="list-item">
            <span class="li-icon">${safeIcon('smartphone')}</span>
            <span class="li-main"><span class="li-title">Speicherort</span><span class="li-sub">Deine Daten bleiben nur auf diesem Gerät.</span></span>
            <span class="li-end muted" data-ref="storage"></span>
          </div>
        </div>
        <p class="tiny dim center mt-4">Life · mit Fokus gebaut</p>
      </section>
    </div>`;
}

function installHTML() {
  if (isStandalone()) {
    return `
      <div class="hstack">
        <span class="st-install-icon ok">${safeIcon('circle-check')}</span>
        <div>
          <div class="bold">Läuft als App</div>
          <div class="small muted">Life ist auf deinem Home-Bildschirm installiert.</div>
        </div>
      </div>`;
  }
  return `
    <div class="hstack mb-2">
      <span class="st-install-icon">${safeIcon('grid')}</span>
      <div>
        <div class="bold">Zum Home-Bildschirm hinzufügen</div>
        <div class="small muted">Dann startet Life wie eine echte App – im Vollbild und offline.</div>
      </div>
    </div>
    <ol class="st-steps">
      <li><span class="st-step-num">1</span><span>Öffne diese Seite in <b>Safari</b> auf deinem iPhone.</span></li>
      <li><span class="st-step-num">2</span><span>Tippe unten auf <b>Teilen</b> <span class="st-inline-icon">${safeIcon('upload', { size: 16 })}</span>.</span></li>
      <li><span class="st-step-num">3</span><span>Scrolle runter und wähle <b>„Zum Home-Bildschirm“</b>.</span></li>
      <li><span class="st-step-num">4</span><span>Tippe oben rechts auf <b>Hinzufügen</b> – fertig.</span></li>
    </ol>`;
}

// ---------- View ----------

export default {
  id: 'settings',
  title: 'Einstellungen',

  mount(root) {
    const unsubs = [];
    let refs = {};
    let alive = true;
    let busy = false;

    function collectRefs() {
      refs = {};
      root.querySelectorAll('[data-ref]').forEach((el) => { refs[el.dataset.ref] = el; });
    }

    function render() {
      root.innerHTML = template(store.settings());
      collectRefs();
      sync();
      updateStats();
    }

    // Werte & Zustände aus den Settings übernehmen, ohne fokussierte Felder zu überschreiben.
    function sync() {
      const s = store.settings();
      const calc = computeGoals(s);

      root.querySelectorAll('[data-theme-opt]').forEach((b) => {
        const on = b.dataset.themeOpt === s.theme;
        b.classList.toggle('active', on);
        b.setAttribute('aria-checked', String(on));
      });
      root.querySelectorAll('[data-accent-opt]').forEach((b) => {
        const on = b.dataset.accentOpt === s.accent;
        b.classList.toggle('active', on);
        b.setAttribute('aria-checked', String(on));
      });
      root.querySelectorAll('[data-seg]').forEach((seg) => {
        const key = seg.dataset.seg;
        const current = key === 'weekStart' ? (Number(s.weekStart) === 0 ? 0 : 1) : s[key];
        seg.querySelectorAll('button').forEach((b) => {
          const on = b.dataset.value === String(current);
          b.classList.toggle('active', on);
          b.setAttribute('aria-checked', String(on));
        });
      });
      root.querySelectorAll('[data-switch]').forEach((sw) => {
        sw.setAttribute('aria-checked', s[sw.dataset.switch] ? 'true' : 'false');
      });

      const placeholders = { fiberGoal: calc.fiber, sugarMax: calc.sugarMax, saltMax: calc.saltMax };
      root.querySelectorAll('input[data-key]').forEach((input) => {
        const key = input.dataset.key;
        if (placeholders[key] !== undefined) input.placeholder = numStr(placeholders[key], NUM_FIELDS[key].digits);
        if (document.activeElement === input) return;
        if (key === 'name') input.value = s.name || '';
        else if (NUM_FIELDS[key]) input.value = numStr(s[key], NUM_FIELDS[key].digits);
      });

      const goal = GOALS.find((g) => g.id === s.goal) || GOALS[0];
      if (refs.goalDesc) refs.goalDesc.textContent = goal.desc;
      const diet = DIETS.find((d) => d.id === s.diet) || DIETS[1];
      if (refs.dietDesc) refs.dietDesc.textContent = diet.desc;
      const act = activityLevel(s.activity);
      if (refs.activityLabel) refs.activityLabel.textContent = act.label;
      if (refs.activitySub) refs.activitySub.textContent = `${act.desc} · Faktor ${fmt.num(act.value, 3)}`;

      if (refs.weekdays) {
        const days = weekdaysOf(s);
        refs.weekdays.querySelectorAll('[data-wd]').forEach((c) => {
          const on = days.includes(Number(c.dataset.wd));
          c.classList.toggle('active', on);
          c.setAttribute('aria-checked', String(on));
        });
        if (refs.weekdaysText) refs.weekdaysText.textContent = weekdaysText(days);
      }

      if (refs.restText) refs.restText.textContent = `${fmt.mmss(s.restTimer)} min`;
      if (refs.restChips) {
        refs.restChips.querySelectorAll('.chip').forEach((c) => c.classList.toggle('active', Number(c.dataset.rest) === Number(s.restTimer)));
      }

      updateMacroHint();
      updateBodyweightHint(s);
    }

    function currentGoalValue(key) {
      const input = root.querySelector(`input[data-key="${key}"]`);
      const v = input ? parseNum(input.value) : null;
      return v === null ? Number(store.settings()[key]) || 0 : v;
    }

    function updateMacroHint() {
      if (!refs.macroHint) return;
      const kcal = currentGoalValue('kcalGoal');
      const sum = macroKcal(currentGoalValue('proteinGoal'), currentGoalValue('carbsGoal'), currentGoalValue('fatGoal'));
      const diff = sum - kcal;
      let text = `Deine Makros ergeben ${fmt.kcal(sum)}`;
      if (Math.abs(diff) <= 50) text += ' – passt zu deinem Kalorienziel.';
      else text += ` – das sind ${fmt.num(Math.abs(diff))} kcal ${diff > 0 ? 'mehr' : 'weniger'} als dein Kalorienziel.`;
      refs.macroHint.textContent = text;
      refs.macroHint.classList.toggle('st-warn', Math.abs(diff) > 50);
    }

    function updateBodyweightHint(s) {
      if (!refs.bwHint) return;
      const last = latestBodyweight();
      if (!last || Math.abs(Number(last.kg) - Number(s.bodyweight)) < 0.05) {
        refs.bwHint.innerHTML = '';
        refs.bwHint.classList.add('hidden');
        return;
      }
      refs.bwHint.classList.remove('hidden');
      refs.bwHint.innerHTML = `
        <div class="hstack small">
          <span class="muted">Letzte Messung: <b class="num">${esc(fmt.kg(last.kg))}</b> (${esc(fmtDate(last.date, 'relative'))})</span>
          <span class="spacer"></span>
          <button type="button" class="btn sm" data-act="use-bw" data-kg="${esc(String(last.kg))}">Übernehmen</button>
        </div>`;
    }

    async function updateStats() {
      if (refs.install) refs.install.innerHTML = installHTML();
      if (refs.offline) {
        const active = 'serviceWorker' in navigator && Boolean(navigator.serviceWorker.controller);
        refs.offline.textContent = active ? 'Aktiv' : 'Nicht aktiv';
      }
      if (refs.storage) refs.storage.textContent = store.persistent ? 'Gerät' : 'Nur temporär';
      if (!refs.usage) return;
      const usage = store.usage();
      refs.usage.innerHTML = usageHTML(usage);
      if (!mediaSupported()) return;
      const media = await imageUsage();
      if (alive && refs.usage && media.count) refs.usage.innerHTML = usageHTML(usage, media);
    }

    // ---------- Automatische Ziele ----------

    /** Bei aktivem autoGoals Ziele aus dem Profil neu berechnen. */
    function autoRecalc() {
      const s = store.settings();
      if (!s.autoGoals) return;
      const r = computeGoals(s);
      const patch = { kcalGoal: r.kcal, proteinGoal: r.protein, carbsGoal: r.carbs, fatGoal: r.fat };
      const changed = Object.keys(patch).some((k) => Number(s[k]) !== patch[k]);
      if (!changed) return;
      store.setSettings(patch);
      toast(`Ziele neu berechnet: ${fmt.kcal(r.kcal)}, ${fmt.num(r.protein)} g Protein`);
    }

    // ---------- Speichern ----------

    function saveInput(input) {
      const key = input.dataset.key;
      const s = store.settings();
      if (key === 'name') {
        const name = input.value.trim().slice(0, 40);
        if (name !== s.name) store.setSetting('name', name);
        return;
      }
      const f = NUM_FIELDS[key];
      if (!f) return;
      if (f.optional && input.value.trim() === '') {
        if (s[key] !== null && s[key] !== undefined) store.setSetting(key, null);
        return;
      }
      const v = parseNum(input.value);
      if (v === null || v < f.min || v > f.max) {
        input.value = numStr(s[key], f.digits);
        toast(`${f.label}: bitte einen Wert zwischen ${fmt.num(f.min)} und ${fmt.num(f.max)} eingeben.`, { type: 'error' });
        updateMacroHint();
        return;
      }
      const factor = 10 ** f.digits;
      const value = Math.round(v * factor) / factor;
      input.value = numStr(value, f.digits);
      if (value === Number(s[key]) && s[key] !== null) return;
      if (MACRO_KEYS.includes(key)) {
        // Eigene Tagesziele gesetzt → Willkommens-Karte auf Home ist erledigt.
        store.setSettings(s.onboarded ? { [key]: value } : { [key]: value, onboarded: true });
        if (s.autoGoals) {
          toast('Eigenes Ziel gespeichert. Die Automatik rechnet beim nächsten Wiegen neu.', {
            actionText: 'Automatik aus',
            onAction: () => store.setSetting('autoGoals', false)
          });
        }
        return;
      }
      store.setSetting(key, value);
      if (PROFILE_KEYS.includes(key)) autoRecalc();
    }

    function commitFocused() {
      const active = document.activeElement;
      if (active instanceof HTMLInputElement && root.contains(active) && active.dataset.key) {
        saveInput(active);
      }
    }

    function setRest(sec) {
      const f = NUM_FIELDS.restTimer;
      const value = Math.min(f.max, Math.max(f.min, Math.round(sec / 5) * 5));
      store.setSetting('restTimer', value);
      haptic();
    }

    function toggleWeekday(day) {
      const s = store.settings();
      const days = weekdaysOf(s);
      const next = days.includes(day) ? days.filter((d) => d !== day) : [...days, day].sort((a, b) => a - b);
      if (!next.length) {
        toast('Mindestens ein Trainingstag bleibt ausgewählt.');
        return;
      }
      haptic();
      store.setSettings({ trainingWeekdays: next, trainingGoal: next.length });
    }

    async function chooseActivity() {
      commitFocused();
      const s = store.settings();
      const current = activityLevel(s.activity);
      const value = await actionSheet({
        title: 'Wie aktiv bist du?',
        actions: ACTIVITY_LEVELS.map((a) => ({
          label: a.label,
          sub: `${a.desc} · Faktor ${fmt.num(a.value, 3)}`,
          icon: safeIcon(a.value === current.value ? 'circle-check' : 'circle', { size: 18 }),
          value: a.value
        }))
      });
      if (value === null || value === undefined || !alive) return;
      if (Number(value) === Number(s.activity)) return;
      store.setSetting('activity', Number(value));
      autoRecalc();
    }

    // ---------- Ziele berechnen ----------

    function openCalc() {
      commitFocused();
      const s = store.settings();
      const r = calcGoals(s);
      const act = activityLevel(r.activity);
      const sexLabel = (SEXES.find((x) => x.id === s.sex) || SEXES[0]).label.toLowerCase();
      const adjText = r.adj === 0 ? '± 0 kcal' : `${r.adj > 0 ? '+' : '−'} ${fmt.num(Math.abs(r.adj))} kcal`;
      const body = `
        <div class="vstack">
          <div class="list">
            <div class="list-item">
              <span class="li-main"><span class="li-title">Grundumsatz</span><span class="li-sub">Mifflin-St-Jeor</span></span>
              <span class="li-end num">${esc(fmt.kcal(r.bmr))}</span>
            </div>
            <div class="list-item">
              <span class="li-main"><span class="li-title">Gesamtumsatz</span><span class="li-sub">× ${esc(fmt.num(r.activity, 3))} (${esc(act.label.toLowerCase())}, ${esc(act.desc)})</span></span>
              <span class="li-end num">${esc(fmt.kcal(r.tdee))}</span>
            </div>
            <div class="list-item">
              <span class="li-main"><span class="li-title">Ziel: ${esc(r.goal.label)}</span></span>
              <span class="li-end num">${esc(adjText)}</span>
            </div>
            <div class="list-item">
              <span class="li-main"><span class="li-title bold">Tagesziel</span></span>
              <span class="li-end num bold accent-text">${esc(fmt.kcal(r.kcal))}</span>
            </div>
          </div>
          <div class="grid-3">
            <div class="card pad stat st-calc-stat" style="--goal-color: var(--c-protein)">
              <div class="stat-value num">${esc(fmt.num(r.protein))}<span class="stat-unit"> g</span></div>
              <div class="stat-label">Protein</div>
              <div class="tiny dim">${esc(fmt.num(r.proteinPerKg, 1))} g/kg</div>
            </div>
            <div class="card pad stat st-calc-stat" style="--goal-color: var(--c-carbs)">
              <div class="stat-value num">${esc(fmt.num(r.carbs))}<span class="stat-unit"> g</span></div>
              <div class="stat-label">Kohlenhydr.</div>
              <div class="tiny dim">Rest</div>
            </div>
            <div class="card pad stat st-calc-stat" style="--goal-color: var(--c-fat)">
              <div class="stat-value num">${esc(fmt.num(r.fat))}<span class="stat-unit"> g</span></div>
              <div class="stat-label">Fett</div>
              <div class="tiny dim">${esc(fmt.num(r.fatPerKg, 1))} g/kg</div>
            </div>
          </div>
          <div class="list">
            <div class="list-item">
              <span class="li-main"><span class="li-title">Ballaststoffe</span><span class="li-sub">Mindestens</span></span>
              <span class="li-end num">${esc(fmt.num(r.fiber))} g</span>
            </div>
            <div class="list-item">
              <span class="li-main"><span class="li-title">Zucker</span><span class="li-sub">Höchstens 10 % der Kalorien</span></span>
              <span class="li-end num">${esc(fmt.num(r.sugarMax))} g</span>
            </div>
            <div class="list-item">
              <span class="li-main"><span class="li-title">Salz</span><span class="li-sub">Höchstens</span></span>
              <span class="li-end num">${esc(fmt.num(r.saltMax, 1))} g</span>
            </div>
          </div>
          <p class="tiny muted">
            Basis: ${esc(fmt.kg(s.bodyweight))}, ${esc(fmt.num(s.heightCm))} cm, ${esc(fmt.num(s.age))} Jahre, ${esc(sexLabel)}.
            Das sind Richtwerte: Wiege dich regelmäßig und passe die Kalorien an, wenn sich dein Gewicht über 2–3 Wochen nicht wie geplant entwickelt.
          </p>
        </div>`;
      const sheet = openSheet({
        title: 'Ziele berechnen',
        className: SHEET_CLASS,
        body,
        footer: '<button type="button" class="btn primary block" data-act="apply">Ziele übernehmen</button>'
      });
      sheet.footer.querySelector('[data-act="apply"]').addEventListener('click', () => {
        store.setSettings({ kcalGoal: r.kcal, proteinGoal: r.protein, carbsGoal: r.carbs, fatGoal: r.fat, onboarded: true });
        haptic();
        sheet.close();
        toast('Neue Tagesziele gespeichert.');
      });
    }

    // ---------- Backup ----------

    async function exportFile() {
      if (busy) return;
      busy = true;
      const withPhotos = Boolean(store.settings().backupPhotos) && mediaSupported();
      try {
        const json = await buildBackup(withPhotos);
        const blob = new Blob([json], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = backupFileName(withPhotos);
        a.rel = 'noopener';
        a.style.display = 'none';
        document.body.append(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 10000);
        toast(withPhotos ? `Backup mit Fotos erstellt (${fmtBytes(blob.size)}).` : 'Backup erstellt.');
      } catch (e) {
        toast('Backup konnte nicht erstellt werden.', { type: 'error' });
      } finally {
        busy = false;
      }
    }

    function showManualCopy(text) {
      const sheet = openSheet({
        title: 'Backup-Text',
        className: SHEET_CLASS,
        body: `
          <p class="small muted mb-2">Kopieren hat nicht automatisch geklappt. Markiere den Text und kopiere ihn manuell.</p>
          <textarea class="textarea st-backup-text" readonly rows="10"></textarea>`,
        footer: '<button type="button" class="btn block" data-act="close">Fertig</button>'
      });
      const ta = sheet.body.querySelector('textarea');
      ta.value = text;
      ta.addEventListener('focus', () => ta.select());
      sheet.footer.querySelector('[data-act="close"]').addEventListener('click', () => sheet.close());
    }

    async function copyBackup() {
      const text = JSON.stringify(store.exportAll());
      const ok = await copyText(text);
      if (ok) toast('Backup in die Zwischenablage kopiert.');
      else showManualCopy(text);
    }

    async function runImport(parsed, mode) {
      if (mode === 'replace') {
        const ok = await confirmDialog({
          title: 'Alles ersetzen?',
          message: 'Alle aktuellen Daten und Einstellungen auf diesem Gerät werden durch das Backup ersetzt.',
          confirmText: 'Ersetzen',
          danger: true
        });
        if (!ok) return false;
      }
      try {
        const res = store.importAll(parsed, { mode });
        store.seedDefaults();
        let photos = 0;
        if (parsed.images && mediaSupported()) {
          try {
            photos = await importImages(parsed.images);
          } catch (err) {
            toast('Fotos konnten nicht importiert werden – die Daten schon.', { type: 'error', duration: 5000 });
          }
        }
        const photoText = photos ? ` · ${fmt.num(photos)} ${photos === 1 ? 'Foto' : 'Fotos'}` : '';
        if (mode === 'replace') {
          toast(`Backup wiederhergestellt · ${fmt.num(res.items)} Einträge${photoText}.`, { type: 'success' });
        } else {
          toast(`Zusammengeführt · ${fmt.num(res.added)} neu, ${fmt.num(res.updated)} aktualisiert${photoText}.`, { type: 'success' });
        }
        if (alive) render();
        return true;
      } catch (e) {
        toast(e.message || 'Import fehlgeschlagen.', { type: 'error', duration: 5000 });
        return false;
      }
    }

    function chooseImportMode(input) {
      let parsed;
      try {
        parsed = store.validateBackup(input);
      } catch (e) {
        toast(e.message || 'Ungültiges Backup.', { type: 'error', duration: 5000 });
        return;
      }
      const sheet = openSheet({
        title: 'Backup importieren',
        className: SHEET_CLASS,
        body: `
          <div class="vstack">
            <div class="card pad hstack">
              <span class="st-install-icon">${safeIcon('book')}</span>
              <div class="small">${esc(backupSummary(parsed))}</div>
            </div>
            <div class="list">
              <button type="button" class="list-item tappable" data-mode="merge">
                <span class="li-icon">${safeIcon('repeat')}</span>
                <span class="li-main"><span class="li-title">Zusammenführen</span><span class="li-sub wrap">Neue Einträge hinzufügen, vorhandene behalten. Einstellungen bleiben.</span></span>
              </button>
              <button type="button" class="list-item tappable st-danger" data-mode="replace">
                <span class="li-icon">${safeIcon('trash')}</span>
                <span class="li-main"><span class="li-title">Alles ersetzen</span><span class="li-sub wrap">Aktuelle Daten und Einstellungen werden überschrieben.</span></span>
              </button>
            </div>
          </div>`
      });
      let running = false;
      sheet.body.addEventListener('click', async (e) => {
        const btn = e.target instanceof Element ? e.target.closest('[data-mode]') : null;
        if (!btn || running) return;
        running = true;
        haptic();
        const done = await runImport(parsed, btn.dataset.mode);
        running = false;
        if (done) sheet.close();
      });
    }

    async function onFileChosen(e) {
      const input = e.target;
      const file = input.files && input.files[0];
      input.value = '';
      if (!file) return;
      if (file.size > 120 * 1024 * 1024) {
        toast('Die Datei ist zu groß für ein Backup.', { type: 'error' });
        return;
      }
      try {
        const text = await file.text();
        chooseImportMode(text);
      } catch (err) {
        toast('Datei konnte nicht gelesen werden.', { type: 'error' });
      }
    }

    function importFromText() {
      const sheet = openSheet({
        title: 'Backup einfügen',
        className: SHEET_CLASS,
        body: `
          <div class="field">
            <label for="st-import-text">Backup-Text</label>
            <textarea id="st-import-text" class="textarea st-backup-text" rows="10" placeholder="Hier den kopierten Backup-Text einfügen …" spellcheck="false" autocapitalize="off" autocomplete="off"></textarea>
          </div>`,
        footer: '<button type="button" class="btn primary block" data-act="next">Weiter</button>'
      });
      sheet.footer.querySelector('[data-act="next"]').addEventListener('click', () => {
        const text = sheet.body.querySelector('textarea').value;
        if (!text.trim()) {
          toast('Bitte füge zuerst den Backup-Text ein.', { type: 'error' });
          return;
        }
        sheet.close();
        chooseImportMode(text);
      });
    }

    async function wipeAll() {
      const first = await confirmDialog({
        title: 'Alle Daten löschen?',
        message: 'Training, Ernährung, Kalender, Notizen, Finanzen, Fotos und Einstellungen werden von diesem Gerät entfernt.\nTipp: Exportiere vorher ein Backup.',
        confirmText: 'Weiter',
        danger: true
      });
      if (!first) return;
      const second = await confirmDialog({
        title: 'Wirklich alles löschen?',
        message: 'Das kann nicht rückgängig gemacht werden.',
        confirmText: 'Endgültig löschen',
        danger: true
      });
      if (!second) return;
      store.clearAll();
      store.seedDefaults();
      if (mediaSupported()) await clearImages();
      if (alive) render();
      toast('Alle Daten wurden gelöscht.');
    }

    // ---------- Events ----------

    root.addEventListener('click', (e) => {
      const t = e.target instanceof Element ? e.target : null;
      if (!t) return;

      const themeBtn = t.closest('[data-theme-opt]');
      if (themeBtn) {
        haptic();
        store.setSetting('theme', themeBtn.dataset.themeOpt);
        return;
      }
      const accentBtn = t.closest('[data-accent-opt]');
      if (accentBtn) {
        haptic();
        store.setSetting('accent', accentBtn.dataset.accentOpt);
        return;
      }
      const segBtn = t.closest('[data-seg] button[data-value]');
      if (segBtn) {
        haptic();
        const key = segBtn.closest('[data-seg]').dataset.seg;
        const raw = segBtn.dataset.value;
        const value = key === 'weekStart' ? (Number(raw) === 0 ? 0 : 1) : raw;
        if (String(store.settings()[key]) === String(value)) return;
        store.setSetting(key, value);
        if (key === 'sex' || key === 'goal') autoRecalc();
        return;
      }
      const sw = t.closest('[data-switch]');
      if (sw) {
        haptic();
        const key = sw.dataset.switch;
        const next = !store.settings()[key];
        store.setSetting(key, next);
        if (key === 'autoGoals' && next) autoRecalc();
        return;
      }
      const wd = t.closest('[data-wd]');
      if (wd) {
        toggleWeekday(Number(wd.dataset.wd));
        return;
      }
      const restChip = t.closest('[data-rest]');
      if (restChip) {
        setRest(Number(restChip.dataset.rest));
        return;
      }

      const actEl = t.closest('[data-act]');
      if (!actEl) return;
      const act = actEl.dataset.act;
      switch (act) {
        case 'back':
          e.preventDefault();
          commitFocused();
          navigate('home');
          break;
        case 'calc':
          haptic();
          openCalc();
          break;
        case 'activity':
          haptic();
          chooseActivity();
          break;
        case 'rest-dec':
          setRest(Number(store.settings().restTimer) - 15);
          break;
        case 'rest-inc':
          setRest(Number(store.settings().restTimer) + 15);
          break;
        case 'use-bw': {
          const kg = Number(actEl.dataset.kg);
          if (kg >= NUM_FIELDS.bodyweight.min && kg <= NUM_FIELDS.bodyweight.max) {
            store.setSetting('bodyweight', Math.round(kg * 10) / 10);
            haptic();
            toast('Körpergewicht übernommen.');
            autoRecalc();
          }
          break;
        }
        case 'export':
          exportFile();
          break;
        case 'copy':
          copyBackup();
          break;
        case 'import-file':
          if (refs.fileInput) refs.fileInput.click();
          break;
        case 'import-text':
          importFromText();
          break;
        case 'wipe':
          wipeAll();
          break;
        default:
          break;
      }
    });

    root.addEventListener('change', (e) => {
      const t = e.target;
      if (t instanceof HTMLInputElement && t.type === 'file') { onFileChosen(e); return; }
      if (t instanceof HTMLInputElement && t.dataset.key) saveInput(t);
    });

    root.addEventListener('input', (e) => {
      const t = e.target;
      if (t instanceof HTMLInputElement && /Goal$/.test(t.dataset.key || '')) updateMacroHint();
    });

    root.addEventListener('keydown', (e) => {
      const t = e.target;
      if (e.key === 'Enter' && t instanceof HTMLInputElement && t.dataset.key) {
        e.preventDefault();
        t.blur();
      }
    });

    // Nach Antippen eines Zahlenfelds (Nutzeraktion) den Inhalt markieren.
    root.addEventListener('focusin', (e) => {
      const t = e.target;
      if (t instanceof HTMLInputElement && t.dataset.key && t.dataset.key !== 'name' && t.value) {
        setTimeout(() => { try { t.select(); } catch (err) { /* ignorieren */ } }, 0);
      }
    });

    const refreshStats = debounce(updateStats, 300);
    unsubs.push(store.subscribe('settings', sync));
    unsubs.push(store.subscribe('bodyweight', () => updateBodyweightHint(store.settings())));
    unsubs.push(store.subscribe('*', refreshStats));

    let swListener = null;
    if ('serviceWorker' in navigator) {
      swListener = () => updateStats();
      navigator.serviceWorker.addEventListener('controllerchange', swListener);
    }

    render();

    return () => {
      alive = false;
      commitFocused();
      refreshStats.cancel();
      unsubs.forEach((u) => u());
      if (swListener) navigator.serviceWorker.removeEventListener('controllerchange', swListener);
    };
  }
};
