// Einstellungen: Darstellung, Profil & Ziele, Training, Daten, Info.
import { store, APP_VERSION } from '../core/store.js';
import { esc, openSheet, confirmDialog, toast, navigate, fmt, haptic, debounce } from '../core/ui.js';
import { icon } from '../core/icons.js';
import { todayISO, fmtDate, isoFromTs } from '../core/date.js';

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

const GOALS = [
  { id: 'bulk', label: 'Aufbauen', desc: 'Leichter Kalorienüberschuss (+300 kcal) für Muskelaufbau.', adj: 300 },
  { id: 'cut', label: 'Definieren', desc: 'Kaloriendefizit (−400 kcal), um Fett zu verlieren und Muskeln zu halten.', adj: -400 },
  { id: 'maintain', label: 'Halten', desc: 'Kalorien auf Erhaltung – Gewicht stabil halten.', adj: 0 },
  { id: 'recomp', label: 'Recomp', desc: 'Kalorien auf Erhaltung, viel Protein – Muskeln auf- und Fett abbauen.', adj: 0 }
];

const WEEK_STARTS = [
  { id: 1, label: 'Montag' },
  { id: 0, label: 'Sonntag' }
];

const SEXES = [
  { id: 'm', label: 'Männlich' },
  { id: 'f', label: 'Weiblich' }
];

const ACTIVITY_FACTOR = 1.55;
const PROTEIN_PER_KG = 2.0;
const FAT_PER_KG = 0.9;

/** Zahlenfelder: Schlüssel → Grenzen und Darstellung */
const NUM_FIELDS = {
  bodyweight: { min: 30, max: 300, digits: 1, label: 'Körpergewicht' },
  heightCm: { min: 100, max: 250, digits: 0, label: 'Größe' },
  age: { min: 10, max: 100, digits: 0, label: 'Alter' },
  kcalGoal: { min: 800, max: 8000, digits: 0, label: 'Kalorien' },
  proteinGoal: { min: 0, max: 500, digits: 0, label: 'Protein' },
  carbsGoal: { min: 0, max: 1000, digits: 0, label: 'Kohlenhydrate' },
  fatGoal: { min: 0, max: 400, digits: 0, label: 'Fett' },
  restTimer: { min: 15, max: 600, digits: 0, label: 'Pausen-Timer' },
  trainingGoal: { min: 1, max: 14, digits: 0, label: 'Wochenziel' }
};

const REST_PRESETS = [60, 90, 120, 180];

// Sheets hängen am <body>, nicht in der View: .v-settings am Sheet selbst, damit die View-Styles greifen.
const SHEET_CLASS = 'v-settings v-settings-sheet';

function safeIcon(name, opts) {
  try { return icon(name, opts); } catch (e) { return ''; }
}

function numStr(value, digits) {
  const n = Number(value);
  if (!Number.isFinite(n)) return '';
  const factor = 10 ** digits;
  return String(Math.round(n * factor) / factor).replace('.', ',');
}

function parseNum(str) {
  return fmt.parse(str);
}

// ---------- Berechnung ----------

/** Mifflin-St-Jeor × 1,55 + Ziel-Anpassung; Makros aus Körpergewicht. */
export function calcGoals(s) {
  const kg = Number(s.bodyweight) || 75;
  const cm = Number(s.heightCm) || 180;
  const age = Number(s.age) || 20;
  const sexAdj = s.sex === 'f' ? -161 : 5;
  const bmr = 10 * kg + 6.25 * cm - 5 * age + sexAdj;
  const tdee = bmr * ACTIVITY_FACTOR;
  const goal = GOALS.find((g) => g.id === s.goal) || GOALS[0];
  const kcal = Math.max(1200, Math.round((tdee + goal.adj) / 10) * 10);
  const protein = Math.round(PROTEIN_PER_KG * kg);
  const fat = Math.round(FAT_PER_KG * kg);
  const carbs = Math.max(0, Math.round((kcal - protein * 4 - fat * 9) / 4));
  return { bmr: Math.round(bmr), tdee: Math.round(tdee), adj: goal.adj, goal, kcal, protein, fat, carbs };
}

function macroKcal(p, c, f) {
  return Math.round((Number(p) || 0) * 4 + (Number(c) || 0) * 4 + (Number(f) || 0) * 9);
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
  if (bytes < 1024) return `${fmt.num(bytes)} B`;
  if (bytes < 1024 * 1024) return `${fmt.num(bytes / 1024, bytes < 10240 ? 1 : 0)} KB`;
  return `${fmt.num(bytes / (1024 * 1024), 1)} MB`;
}

function backupFileName() {
  return `life-backup-${todayISO()}.json`;
}

function backupJSON() {
  return JSON.stringify(store.exportAll(), null, 2);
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
  return `Backup vom ${date} · ${fmt.num(n)} ${n === 1 ? 'Eintrag' : 'Einträge'}`;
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

function segmented(name, options, current) {
  return `<div class="segmented" role="radiogroup" data-seg="${name}">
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

function dataRow(act, iconName, title, sub, danger = false) {
  return `
    <button type="button" class="list-item tappable${danger ? ' st-danger' : ''}" data-act="${act}">
      <span class="li-icon">${safeIcon(iconName)}</span>
      <span class="li-main"><span class="li-title">${esc(title)}</span>${sub ? `<span class="li-sub">${esc(sub)}</span>` : ''}</span>
      <span class="li-end">${safeIcon('chevron-right', { size: 18 })}</span>
    </button>`;
}

function template(s) {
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
            ${segmented('sex', SEXES, s.sex)}
          </div>
          <div>
            <div class="st-label small muted">Ziel</div>
            ${segmented('goal', GOALS, s.goal)}
            <p class="tiny muted mt-2" data-ref="goalDesc"></p>
          </div>
        </div>
      </section>

      <section class="section">
        <div class="section-head">
          <h2 class="section-title">Tagesziele</h2>
          <button type="button" data-act="calc">${safeIcon('sparkles', { size: 16 })}Berechnen</button>
        </div>
        <div class="grid-2">
          ${goalCard('kcalGoal', 'Kalorien', 'kcal', '--c-kcal')}
          ${goalCard('proteinGoal', 'Protein', 'g', '--c-protein')}
          ${goalCard('carbsGoal', 'Kohlenhydrate', 'g', '--c-carbs')}
          ${goalCard('fatGoal', 'Fett', 'g', '--c-fat')}
        </div>
        <p class="tiny muted mt-2" data-ref="macroHint"></p>
        <button type="button" class="btn block mt-3" data-act="calc">${safeIcon('target', { size: 18 })}Ziele aus Profil berechnen</button>
      </section>

      <section class="section">
        <div class="section-head"><h2 class="section-title">Training</h2></div>
        <div class="card pad vstack">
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
        <div class="list mt-3">
          ${numberRow('trainingGoal', 'Trainings pro Woche', 'Ziel', s, 'target')}
        </div>
        <div class="card pad mt-3">
          <div class="st-label small muted">Woche beginnt am</div>
          ${segmented('weekStart', WEEK_STARTS, Number(s.weekStart) === 0 ? 0 : 1)}
        </div>
      </section>

      <section class="section">
        <div class="section-head"><h2 class="section-title">Daten</h2></div>
        <div class="list">
          ${dataRow('export', 'download', 'Backup exportieren', 'Als JSON-Datei speichern')}
          ${dataRow('copy', 'copy', 'In Zwischenablage kopieren', 'Backup als Text')}
          ${dataRow('import-file', 'upload', 'Backup-Datei importieren', 'JSON-Datei auswählen')}
          ${dataRow('import-text', 'note', 'Backup aus Text einfügen', 'Kopierten Backup-Text einfügen')}
        </div>
        <input type="file" accept="application/json,.json,text/plain" class="hidden" data-ref="fileInput" tabindex="-1" aria-hidden="true">
        <p class="tiny muted mt-2" data-ref="usage"></p>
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
            <span class="li-icon">${safeIcon('book')}</span>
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

    const $ = (sel) => root.querySelector(sel);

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
        const current = s[seg.dataset.seg];
        seg.querySelectorAll('button').forEach((b) => {
          const on = b.dataset.value === String(current);
          b.classList.toggle('active', on);
          b.setAttribute('aria-checked', String(on));
        });
      });

      root.querySelectorAll('input[data-key]').forEach((input) => {
        if (document.activeElement === input) return;
        const key = input.dataset.key;
        if (key === 'name') input.value = s.name || '';
        else if (NUM_FIELDS[key]) input.value = numStr(s[key], NUM_FIELDS[key].digits);
      });

      const goal = GOALS.find((g) => g.id === s.goal) || GOALS[0];
      if (refs.goalDesc) refs.goalDesc.textContent = goal.desc;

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

    function updateStats() {
      if (refs.usage) {
        const { bytes, items } = store.usage();
        refs.usage.textContent = `${fmt.num(items)} ${items === 1 ? 'Eintrag' : 'Einträge'} gespeichert · ca. ${fmtBytes(bytes)}`;
      }
      if (refs.install) refs.install.innerHTML = installHTML();
      if (refs.offline) {
        const active = 'serviceWorker' in navigator && Boolean(navigator.serviceWorker.controller);
        refs.offline.textContent = active ? 'Aktiv' : 'Nicht aktiv';
      }
      if (refs.storage) refs.storage.textContent = store.persistent ? 'Gerät' : 'Nur temporär';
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
      if (value === Number(s[key])) return;
      // Eigene Tagesziele gesetzt → Willkommens-Karte auf Home ist erledigt.
      if (/^(kcal|protein|carbs|fat)Goal$/.test(key) && !s.onboarded) store.setSettings({ [key]: value, onboarded: true });
      else store.setSetting(key, value);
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

    // ---------- Ziele berechnen ----------

    function openCalc() {
      commitFocused();
      const s = store.settings();
      const r = calcGoals(s);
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
              <span class="li-main"><span class="li-title">Gesamtumsatz</span><span class="li-sub">× ${esc(fmt.num(ACTIVITY_FACTOR, 2))} (mäßig aktiv, 3–5× Training/Woche)</span></span>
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
              <div class="tiny dim">${esc(fmt.num(PROTEIN_PER_KG, 1))} g/kg</div>
            </div>
            <div class="card pad stat st-calc-stat" style="--goal-color: var(--c-carbs)">
              <div class="stat-value num">${esc(fmt.num(r.carbs))}<span class="stat-unit"> g</span></div>
              <div class="stat-label">Kohlenhydr.</div>
              <div class="tiny dim">Rest</div>
            </div>
            <div class="card pad stat st-calc-stat" style="--goal-color: var(--c-fat)">
              <div class="stat-value num">${esc(fmt.num(r.fat))}<span class="stat-unit"> g</span></div>
              <div class="stat-label">Fett</div>
              <div class="tiny dim">${esc(fmt.num(FAT_PER_KG, 1))} g/kg</div>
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

    function exportFile() {
      try {
        const json = backupJSON();
        const blob = new Blob([json], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = backupFileName();
        a.rel = 'noopener';
        a.style.display = 'none';
        document.body.append(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 10000);
        toast('Backup erstellt.');
      } catch (e) {
        toast('Backup konnte nicht erstellt werden.', { type: 'error' });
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
      const text = backupJSON();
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
        if (mode === 'replace') {
          toast(`Backup wiederhergestellt · ${fmt.num(res.items)} Einträge.`, { type: 'success' });
        } else {
          toast(`Zusammengeführt · ${fmt.num(res.added)} neu, ${fmt.num(res.updated)} aktualisiert.`, { type: 'success' });
        }
        render();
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
                <span class="li-main"><span class="li-title">Zusammenführen</span><span class="li-sub">Neue Einträge hinzufügen, vorhandene behalten. Einstellungen bleiben.</span></span>
              </button>
              <button type="button" class="list-item tappable st-danger" data-mode="replace">
                <span class="li-icon">${safeIcon('trash')}</span>
                <span class="li-main"><span class="li-title">Alles ersetzen</span><span class="li-sub">Aktuelle Daten und Einstellungen werden überschrieben.</span></span>
              </button>
            </div>
          </div>`
      });
      sheet.body.addEventListener('click', async (e) => {
        const btn = e.target instanceof Element ? e.target.closest('[data-mode]') : null;
        if (!btn) return;
        haptic();
        const done = await runImport(parsed, btn.dataset.mode);
        if (done) sheet.close();
      });
    }

    async function onFileChosen(e) {
      const input = e.target;
      const file = input.files && input.files[0];
      input.value = '';
      if (!file) return;
      if (file.size > 20 * 1024 * 1024) {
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
        message: 'Training, Ernährung, Kalender, Notizen und Einstellungen werden von diesem Gerät entfernt.\nTipp: Exportiere vorher ein Backup.',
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
      render();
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
        store.setSetting(key, key === 'weekStart' ? (Number(raw) === 0 ? 0 : 1) : raw);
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

    root.addEventListener('focusin', (e) => {
      const t = e.target;
      if (t instanceof HTMLInputElement && t.dataset.key && t.dataset.key !== 'name') {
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
      commitFocused();
      refreshStats.cancel();
      unsubs.forEach((u) => u());
      if (swListener) navigator.serviceWorker.removeEventListener('controllerchange', swListener);
    };
  }
};
