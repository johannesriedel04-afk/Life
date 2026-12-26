// Schlaf: höchstens ein Eintrag pro Nacht, eigene Collection 'sleep' { id, date, bed, wake, min }.
// date = Tag des Aufwachens, bed/wake = 'HH:MM'. Eingebaut ins Journal (journal.js), Klicks in calendar.js.
import { store } from '../core/store.js';
import { esc, openSheet, confirmDialog, toast, haptic } from '../core/ui.js';
import { icon } from '../core/icons.js';
import { todayISO, isValidISO, addDays, fmtDate, fmtDuration, weekdayShort, timeToMin, minToTime, isoFromTs } from '../core/date.js';
import { trendCardHtml, trendPeriod } from '../components/trend.js';

export const NIGHTS_STEP = 14;    // so viele Nächte zeigt die Liste, danach „Mehr anzeigen“
const DAY = 1440;
const SNAP = 5;                   // Minuten
const NIGHT_MAX_MS = 20 * 3600e3; // „Ich gehe jetzt schlafen“ gilt höchstens so lange
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

// Kreis: 24-Stunden-Uhr, 0 Uhr oben, im Uhrzeigersinn (Einheiten der viewBox 300 × 300)
const C = 150;
const R = 123;
const RING = 44;
let seq = 0;

const wrap = (min) => ((min % DAY) + DAY) % DAY;
const snap = (min) => wrap(Math.round(min / SNAP) * SNAP);
const hm = (min) => { const m = Math.round(min); return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`; };

export const sleepHours = (min) => `${hm(min)} h`;

/** Dauer in Minuten, auch über Mitternacht. Reine Uhrzeit: in den zwei Nächten der Zeitumstellung 1 h daneben. */
export function sleepDuration(bed, wake) {
  return wrap(timeToMin(wake) - timeToMin(bed));
}

/** Minuten seit Mitternacht → Punkt auf dem Kreis [x, y]. */
export function clockPoint(min, r = R) {
  const a = (min / DAY) * 2 * Math.PI;
  return [C + r * Math.sin(a), C - r * Math.cos(a)];
}

/** Abstand zum Mittelpunkt → Minuten seit Mitternacht. */
export function clockMinutes(dx, dy) {
  return wrap((Math.atan2(dx, -dy) / (2 * Math.PI)) * DAY);
}

/** Mittel von Uhrzeiten auf dem Kreis: 23:30 und 00:30 ergeben 00:00. Ohne eindeutiges Mittel null. */
export function meanTime(times) {
  let x = 0;
  let y = 0;
  times.forEach((t) => {
    const a = (timeToMin(t) / DAY) * 2 * Math.PI;
    x += Math.sin(a);
    y += Math.cos(a);
  });
  return Math.hypot(x, y) < 1e-6 ? null : minToTime(clockMinutes(x, -y));
}

/** Einträge im Zeitraum als Map(Datum → Eintrag); je Tag zählt der zuletzt geänderte (auch für 'journal'). */
export function latestByDay(coll, from, to, valid) {
  const map = new Map();
  store.between(coll, from, to).forEach((e) => {
    if (!e || !valid(e)) return;
    const prev = map.get(e.date);
    if (!prev || Number(e.updatedAt) > Number(prev.updatedAt)) map.set(e.date, e);
  });
  return map;
}

const isSleep = (e) => TIME_RE.test(e.bed) && TIME_RE.test(e.wake) && e.bed !== e.wake;
const nightsBetween = (from, to) => latestByDay('sleep', from, to, isSleep);

export function sleepEntry(iso) {
  return nightsBetween(iso, iso).get(iso) || null;
}

/** Map(iso → Minuten) für die Verlauf-Karte. */
export function sleepMinutes(from, to) {
  return new Map(Array.from(nightsBetween(from, to), ([iso, e]) => [iso, sleepDuration(e.bed, e.wake)]));
}

const spanText = (e) => `${e.bed}–${e.wake}`;

export function sleepText(e) {
  return e ? `${sleepHours(sleepDuration(e.bed, e.wake))} · ${spanText(e)}` : '';
}

// ---------- Eintragen ----------

/** Gemerkte Einschlafzeit (ms), 0 = keine oder zu alt. */
function rememberedStart() {
  const ts = Number(store.settings().sleepStart) || 0;
  const age = Date.now() - ts;
  return ts > 0 && age >= 0 && age < NIGHT_MAX_MS ? ts : 0;
}

/** true, wenn die gemerkte Zeit zur Nacht auf heute gehört; false bei „eben/heute Abend gedrückt“ (kommende Nacht). */
function startsTonight(ts, entry) {
  if (entry) return ts <= Number(entry.createdAt);
  return isoFromTs(ts) < todayISO() || (new Date(ts).getHours() < 18 && Date.now() - ts >= 3600e3);
}

function initialTimes(day, entry, start) {
  if (entry) return { bed: timeToMin(entry.bed), wake: timeToMin(entry.wake) };
  if (start && startsTonight(start, null)) {
    const clock = (ts) => { const d = new Date(ts); return snap(d.getHours() * 60 + d.getMinutes()); };
    const bed = clock(start);
    const wake = clock(Date.now());
    return { bed, wake: wake === bed ? wrap(bed + SNAP) : wake };
  }
  const last = Array.from(nightsBetween(addDays(day, -30), day).values()).sort((a, b) => b.date.localeCompare(a.date))[0];
  return last ? { bed: timeToMin(last.bed), wake: timeToMin(last.wake) } : { bed: 23 * 60, wake: 7 * 60 };
}

function dialHtml(gradId) {
  const ticks = Array.from({ length: 24 }, (_, h) => {
    const major = h % 6 === 0;
    const [x1, y1] = clockPoint(h * 60, major ? 88 : 91);
    const [x2, y2] = clockPoint(h * 60, 95);
    return `<line${major ? ' class="major"' : ''} x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}"/>`;
  }).join('');
  const hours = [0, 6, 12, 18].map((h) => {
    const [x, y] = clockPoint(h * 60, 75);
    return `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" dy=".35em">${h}</text>`;
  }).join('');
  const grip = (side, name, label) => `
    <g class="sl-grip" data-grab="${side}" role="slider" tabindex="0" aria-label="${label}" aria-valuemin="0" aria-valuemax="${DAY - 1}">
      <circle class="sl-hit" r="26"/><circle class="sl-knob" r="18"/>
      <g transform="translate(-10 -10)">${icon(name, { size: 20 })}</g>
    </g>`;
  return `
    <svg class="sl-dial" viewBox="0 0 300 300" role="group" aria-label="Schlafzeit einstellen">
      <defs><linearGradient id="${gradId}" gradientUnits="userSpaceOnUse"><stop class="sl-from" offset="0"/><stop class="sl-to" offset="1"/></linearGradient>
        <filter id="${gradId}-blur" filterUnits="userSpaceOnUse" x="-20" y="-20" width="340" height="340"><feGaussianBlur stdDeviation="7"/></filter></defs>
      <circle class="sl-track" cx="${C}" cy="${C}" r="${R}" stroke-width="${RING}"/>
      <path class="sl-glow" filter="url(#${gradId}-blur)" stroke="url(#${gradId})" stroke-width="${RING + 2}"/>
      <path class="sl-arc" data-grab="both" stroke="url(#${gradId})" stroke-width="${RING}"/>
      <g class="sl-face" aria-hidden="true">${ticks}${hours}</g>
      <text class="sl-sum" x="${C}" y="${C + 9}" aria-hidden="true"></text>
      <text class="sl-unit" x="${C}" y="${C + 30}" aria-hidden="true">Stunden</text>
      ${grip('bed', 'moon', 'Eingeschlafen')}${grip('wake', 'sun', 'Aufgewacht')}
    </svg>`;
}

/** Zeichnet Bogen, Griffe und Dauer neu – nur Attribute, damit das Ziehen flüssig bleibt. */
function paintDial(svg, st) {
  const q = (sel) => svg.querySelector(sel);
  const set = (el, attrs) => Object.entries(attrs).forEach(([k, v]) => el.setAttribute(k, typeof v === 'number' ? v.toFixed(2) : v));
  const dur = wrap(st.wake - st.bed);
  const [x1, y1] = clockPoint(st.bed);
  const [x2, y2] = clockPoint(st.wake);
  const d = `M${x1.toFixed(2)} ${y1.toFixed(2)}A${R} ${R} 0 ${dur > DAY / 2 ? 1 : 0} 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`;
  set(q('.sl-glow'), { d });
  set(q('.sl-arc'), { d });
  // Verlauf entlang der Sehne; ab 12 Stunden über die ganze Kreisbreite.
  const len = Math.hypot(x2 - x1, y2 - y1) || 1;
  const k = (dur > DAY / 2 ? R : len / 2) / len;
  const mx = (x1 + x2) / 2;
  const my = (y1 + y2) / 2;
  set(q('linearGradient'), { x1: mx - (x2 - x1) * k, y1: my - (y2 - y1) * k, x2: mx + (x2 - x1) * k, y2: my + (y2 - y1) * k });
  [['bed', x1, y1], ['wake', x2, y2]].forEach(([side, x, y]) => set(q(`[data-grab="${side}"]`), {
    transform: `translate(${x.toFixed(2)} ${y.toFixed(2)})`,
    'aria-valuenow': String(st[side]),
    'aria-valuetext': `${minToTime(st[side])} Uhr, ${fmtDuration(dur)} Schlaf`
  }));
  q('.sl-sum').textContent = hm(dur);
}

/** Ziehen und Pfeiltasten. st = { bed, wake } in Minuten, onChange nach jeder Änderung. */
function bindDial(svg, st, onChange) {
  let drag = null;
  const grabOf = (e) => (e.target instanceof Element ? e.target.closest('[data-grab]') : null);
  const pointerMin = (e) => {
    const r = svg.getBoundingClientRect();
    return clockMinutes(e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2);
  };
  const move = (what, min) => {
    const dur = wrap(st.wake - st.bed);
    const old = what === 'wake' ? st.wake : st.bed;
    if (min === old) return;
    if (what === 'both') {
      st.bed = min;
      st.wake = wrap(min + dur);
    } else {
      // Griffe nie aufeinander: mindestens 5 Minuten Abstand, egal von welcher Seite.
      const gap = wrap(min - st[what === 'bed' ? 'wake' : 'bed']);
      if (gap < SNAP || gap > DAY - SNAP) return;
      st[what] = min;
    }
    if (Math.floor(min / 60) !== Math.floor(old / 60)) haptic(4);
    onChange();
  };

  // Hält das Fenster still, während man am Ring zieht; daneben und in der Mitte scrollt es normal.
  svg.addEventListener('touchstart', (e) => { if (grabOf(e)) e.preventDefault(); }, { passive: false });
  svg.addEventListener('pointerdown', (e) => {
    const grab = grabOf(e);
    if (!grab || drag || e.button > 0) return;
    const what = grab.dataset.grab;
    // Bewegung ab dem Anfassen zählen, damit genaue Zeiten wie 23:07 beim Berühren nicht springen.
    drag = { id: e.pointerId, what, from: what === 'wake' ? st.wake : st.bed, p0: pointerMin(e) };
    try { svg.setPointerCapture(e.pointerId); } catch (err) { /* Finger schon wieder weg */ }
  });
  svg.addEventListener('pointermove', (e) => {
    if (drag && e.pointerId === drag.id) move(drag.what, wrap(drag.from + Math.round((pointerMin(e) - drag.p0) / SNAP) * SNAP));
  });
  const end = (e) => { if (drag && e.pointerId === drag.id) drag = null; };
  ['pointerup', 'pointercancel', 'lostpointercapture'].forEach((type) => svg.addEventListener(type, end));

  svg.addEventListener('keydown', (e) => {
    const by = { ArrowRight: SNAP, ArrowUp: SNAP, ArrowLeft: -SNAP, ArrowDown: -SNAP, PageUp: 60, PageDown: -60 }[e.key];
    const grab = grabOf(e);
    if (!by || !grab) return;
    e.preventDefault();
    move(grab.dataset.grab, wrap(st[grab.dataset.grab] + by));
  });
}

/** Fenster zum Eintragen der Nacht auf `day` (neu oder ändern). Zukünftige Tage: nichts. */
export function openSleepSheet(day) {
  if (!isValidISO(day) || day > todayISO()) return null;
  const isToday = day === todayISO();
  const entry = sleepEntry(day);
  const start = isToday ? rememberedStart() : 0;
  const usesStart = Boolean(start) && startsTonight(start, entry);   // beim Öffnen festhalten: um Mitternacht würde es kippen
  const st = initialTimes(day, entry, start);
  const note = start ? ` · Einschlafzeit ${minToTime(new Date(start).getHours() * 60 + new Date(start).getMinutes())} gemerkt` : '';
  const timeField = (side, name, label) => `
    <label class="sl-time">
      <span>${icon(name, { size: 16 })}${label}</span>
      <input type="time" class="num" data-side="${side}" aria-label="${label} um">
    </label>`;

  const sheet = openSheet({
    title: 'Schlaf',
    className: 'sl-sheet',
    body: `
      <p class="sl-night">${esc(isToday ? `Letzte Nacht, auf ${weekdayShort(day)}, ${fmtDate(day, 'medium')}${note}` : `Nacht auf ${fmtDate(day, 'long')}`)}</p>
      <div class="sl-times">${timeField('bed', 'moon', 'Eingeschlafen')}${timeField('wake', 'sun', 'Aufgewacht')}</div>
      ${dialHtml(`sl-grad-${++seq}`)}`,
    footer: `
      ${entry ? '<button type="button" class="btn danger" data-sl="delete">Löschen</button>' : ''}
      <button type="button" class="btn primary" data-sl="save">${entry ? 'Speichern' : 'Eintragen'}</button>
      ${isToday ? '<button type="button" class="btn sl-now" data-sl="now">Ich gehe jetzt schlafen</button>' : ''}`
  });
  const svg = sheet.body.querySelector('.sl-dial');
  const inputs = Array.from(sheet.body.querySelectorAll('[data-side]'));
  const paint = () => {
    paintDial(svg, st);
    inputs.forEach((i) => { const v = minToTime(st[i.dataset.side]); if (i.value !== v) i.value = v; });
  };
  /** Leere oder gleiche Zeiten übernimmt st nicht: dann zurück auf den letzten gültigen Stand. */
  const inputsOk = () => {
    if (inputs.every((i) => i.value === minToTime(st[i.dataset.side]))) return true;
    toast(inputs.every((i) => i.value) ? 'Einschlafen und Aufwachen dürfen nicht gleich sein.' : 'Es fehlt noch eine Uhrzeit.');
    paint();
    return false;
  };
  paint();
  bindDial(svg, st, paint);
  inputs.forEach((i) => {
    i.addEventListener('input', () => {
      const next = { ...st, [i.dataset.side]: timeToMin(i.value) };
      if (!TIME_RE.test(i.value) || next.bed === next.wake) return;
      Object.assign(st, next);
      paint();
    });
  });

  sheet.footer.addEventListener('click', async (e) => {
    const btn = e.target instanceof Element ? e.target.closest('[data-sl]') : null;
    if (!btn) return;
    if (btn.dataset.sl === 'now') {
      const before = Number(store.settings().sleepStart) || 0;
      sheet.close();
      store.setSetting('sleepStart', Date.now());
      haptic(12);
      toast('Gute Nacht. Morgen ist die Einschlafzeit schon eingetragen.', { actionText: 'Rückgängig', onAction: () => store.setSetting('sleepStart', before) });
      return;
    }
    if (btn.dataset.sl === 'save') {
      if (!inputsOk()) return;
      // Fenster über Nacht offen geblieben: nicht still die Nacht vom Vortag überschreiben.
      if (isToday && day !== todayISO() && !(await confirmDialog({ title: 'Inzwischen ist ein neuer Tag', message: `Als Nacht auf ${fmtDate(day, 'long')} speichern? Für die neue Nacht schließ das Fenster und öffne es noch einmal.`, confirmText: 'Speichern' }))) return;
      const data = { date: day, bed: minToTime(st.bed), wake: minToTime(st.wake), min: wrap(st.wake - st.bed) };
      const current = sleepEntry(day);
      sheet.close();
      if (current) store.update('sleep', current.id, data);
      else store.add('sleep', data);
      // Gemerkte Zeit ist verbraucht – außer sie gehört schon zur kommenden Nacht.
      if (usesStart) store.setSetting('sleepStart', 0);
      haptic(12);
      toast('Schlaf gespeichert');
      return;
    }
    const ok = await confirmDialog({ title: 'Schlaf löschen?', message: `Der Schlaf vom ${fmtDate(day, 'numeric')} wird gelöscht.`, confirmText: 'Löschen', danger: true });
    if (!ok) return;
    const removed = store.removeMany('sleep', store.byDate('sleep', day).map((x) => x.id));
    sheet.close();
    if (removed.length) toast('Schlaf gelöscht', { actionText: 'Rückgängig', onAction: () => store.restoreMany('sleep', removed) });
  });
  return sheet;
}

// ---------- Ansicht im Journal ----------

/** Karte „Schlaf eintragen“, solange die letzte Nacht fehlt; sonst ''. Stil wie journalPromptHtml. */
export function sleepPromptHtml(today) {
  if (sleepEntry(today)) return '';
  return `
    <button type="button" class="jr-prompt" data-act="sl-open" data-day="${esc(today)}">
      <span class="jr-prompt-ico" aria-hidden="true">${icon('moon', { size: 19 })}</span>
      <span class="jr-prompt-main">
        <span class="jr-prompt-title">Schlaf eintragen</span>
        <span class="jr-prompt-sub">Letzte Nacht fehlt noch</span>
      </span>
      ${icon('chevron-right', { size: 18 })}
    </button>`;
}

function lastNightHtml(today) {
  const e = sleepEntry(today);
  if (!e) return sleepPromptHtml(today);
  return `
    <div class="card pad sl-last">
      <div class="stat lg">
        <span class="stat-label">Letzte Nacht</span>
        <span class="stat-value num">${esc(sleepHours(sleepDuration(e.bed, e.wake)))}</span>
        <span class="stat-label num">${esc(spanText(e))}</span>
      </div>
      <button type="button" class="btn" data-act="sl-open" data-day="${esc(today)}">Ändern</button>
    </div>`;
}

function nightRowHtml(e) {
  return `
    <button type="button" class="list-item tappable" data-act="sl-open" data-day="${esc(e.date)}">
      <span class="li-main">
        <span class="li-title">${esc(`${weekdayShort(e.date)}, ${fmtDate(e.date, 'medium')}`)}</span>
        <span class="li-sub num">${esc(spanText(e))}</span>
      </span>
      <span class="li-end">${esc(sleepHours(sleepDuration(e.bed, e.wake)))}${icon('chevron-right')}</span>
    </button>`;
}

/** Schlaf-Teil der Journal-Ansicht. range = Reiter der Verlauf-Karte, limit = Nächte in der Liste. */
export function sleepViewHtml({ today, weekStart, range, limit }) {
  const p = trendPeriod(range, today, weekStart);
  const nights = Array.from(nightsBetween(p.from, p.to).values()).sort((a, b) => b.date.localeCompare(a.date));
  const mean = (side) => meanTime(nights.map((e) => e[side])) || '–';
  const rest = nights.length - limit;
  return `
    ${lastNightHtml(today)}
    ${trendCardHtml({
    range,
    today,
    weekStart,
    getDays: sleepMinutes,
    format: sleepHours,
    color: 'var(--c-sleep)',
    dayWord: ['Nacht', 'Nächte'],
    emptyText: 'Noch kein Schlaf in diesem Zeitraum.',
    label: 'Durchschnittlicher Schlaf'
  })}
    ${nights.length ? `
      <div class="card pad sl-means">
        <div class="stat"><span class="stat-label">Ø Eingeschlafen</span><span class="stat-value num">${mean('bed')}</span></div>
        <div class="stat"><span class="stat-label">Ø Aufgewacht</span><span class="stat-value num">${mean('wake')}</span></div>
      </div>
      <div class="list">${nights.slice(0, limit).map(nightRowHtml).join('')}</div>
      ${rest > 0 ? `<button type="button" class="btn ghost block" data-act="sl-more">Mehr anzeigen (noch ${rest})</button>` : ''}` : ''}`;
}
