// Übungs-Animationen: minimalistische Strichfigur + stilisiertes Gerät als SVG-String.
// Die Bewegung entsteht aus CSS-Keyframes (eindeutig präfixiert mit „exa-“), die einmalig in
// <style id="exa-style"> landen. Gleiche Animationen teilen sich ihre Keyframes – beliebig viele
// Instanzen auf einer Seite ohne ID-Kollision. prefers-reduced-motion → statische Endposition.

import { findExercise, exerciseMotion } from '../data/exercises.js';

const VB = 120;
const FLOOR = 106;
const DUR = 2.4;
const STOPS = 32;
const L = { T: 30, NECK: 4.5, HEAD: 11, HR: 6.5, UA: 17, FA: 15, TH: 24, SH: 23, FT: 8, HEEL: 2, SW: 10, HW: 5.5 };

// ───────────── Geometrie ─────────────

const R2D = 180 / Math.PI;
const rad = (d) => d / R2D;
const add = (p, a, l) => [p[0] + Math.cos(rad(a)) * l, p[1] + Math.sin(rad(a)) * l];
const ang = (a, b) => Math.atan2(b[1] - a[1], b[0] - a[0]) * R2D;
const dist = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);
const mix = (a, b, t) => a + (b - a) * t;
const mixP = (a, b, t) => [mix(a[0], b[0], t), mix(a[1], b[1], t)];
const clamp01 = (t) => Math.max(0, Math.min(1, t));
const ease = (t) => 0.5 - 0.5 * Math.cos(Math.PI * clamp01(t));
const seg = (p, a, b) => ease((p - a) / (b - a));
const off = (p, dx, dy) => [p[0] + dx, p[1] + dy];

// Zwei-Gelenk-IK: Basis → Ziel mit Längen l1/l2. bend wählt die Seite des Mittelgelenks.
function ik(base, target, l1, l2, bend = 1) {
  const d = Math.max(Math.abs(l1 - l2) + 0.01, Math.min(l1 + l2 - 0.01, dist(base, target)));
  const phi = ang(base, target);
  const c = (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d);
  const al = Math.acos(Math.max(-1, Math.min(1, c))) * R2D;
  const a1 = phi - bend * al;
  const end = add(base, phi, d);
  return [a1, ang(add(base, a1, l1), end)];
}

function limbAngles(base, spec, l1, l2, def) {
  if (!spec) return def;
  if (Array.isArray(spec)) return spec;
  return ik(base, spec.to, l1, l2, spec.bend ?? 1);
}

// Seitenansicht (Blick nach rechts). Winkel absolut in Grad, SVG-Konvention (0 = rechts, 90 = unten).
function side(o) {
  const t = o.torso ?? -90;
  const hip = o.hip;
  const sh = add(hip, t, L.T);
  const nk = o.neck ?? t;
  const p = { hip, sh, nk: add(sh, nk, L.NECK), head: add(sh, nk, L.HEAD) };
  const arm = (spec, s) => {
    const [a1, a2] = limbAngles(sh, spec, L.UA, L.FA, [90, 90]);
    p['el' + s] = add(sh, a1, L.UA);
    p['ha' + s] = add(p['el' + s], a2, L.FA);
  };
  const leg = (spec, s) => {
    const [a1, a2, a3] = limbAngles(hip, spec, L.TH, L.SH, [90, 90, 0]);
    p['kn' + s] = add(hip, a1, L.TH);
    p['an' + s] = add(p['kn' + s], a2, L.SH);
    const ft = (spec && !Array.isArray(spec) ? spec.ft : a3) ?? 0;
    p['he' + s] = add(p['an' + s], ft + 180, L.HEEL);
    p['to' + s] = add(p['an' + s], ft, L.FT);
  };
  arm(o.armN, 'N');
  arm(o.armF ?? o.armN, 'F');
  leg(o.legN, 'N');
  leg(o.legF ?? o.legN, 'F');
  return p;
}

// Frontansicht. Gliedmaßen-Angaben gelten für die rechte Bildseite und werden links gespiegelt.
// Arm/Bein: [a1, a2, k1, k2] (k = Verkürzung durch Perspektive) oder { rel: [[dx,dy],[dx,dy]] }.
function front(o) {
  const t = o.torso ?? -90;
  const pc = o.pc;
  const neck = add(pc, t, L.T);
  const p = { pc, neck, nk: add(neck, t, L.NECK), head: add(neck, t, L.HEAD) };
  const base = add(neck, t + 180, 2 - (o.lift || 0));
  p.sL = add(base, t - 90, L.SW);
  p.sR = add(base, t + 90, L.SW);
  p.hL = add(pc, t - 90, L.HW);
  p.hR = add(pc, t + 90, L.HW);
  const limb = (b, spec, l1, l2, jn, en, mirror, def) => {
    const s = spec || def;
    const m = mirror ? -1 : 1;
    if (s.rel) {
      p[jn] = [b[0] + m * s.rel[0][0], b[1] + s.rel[0][1]];
      p[en] = [b[0] + m * s.rel[1][0], b[1] + s.rel[1][1]];
      return;
    }
    const a1 = mirror ? 180 - s[0] : s[0];
    const a2 = mirror ? 180 - s[1] : s[1];
    p[jn] = add(b, a1, l1 * (s[2] ?? 1));
    p[en] = add(p[jn], a2, l2 * (s[3] ?? 1));
  };
  limb(p.sR, o.armR, L.UA, L.FA, 'elR', 'haR', false, [84, 88]);
  limb(p.sL, o.armL ?? o.armR, L.UA, L.FA, 'elL', 'haL', true, [84, 88]);
  limb(p.hR, o.legR, L.TH, L.SH, 'knR', 'anR', false, [88, 90]);
  limb(p.hL, o.legL ?? o.legR, L.TH, L.SH, 'knL', 'anL', true, [88, 90]);
  const fa = o.foot ?? 20;
  p.toR = add(p.anR, fa, 5);
  p.toL = add(p.anL, 180 - fa, 5);
  return p;
}

// ───────────── Zeichen-Bausteine ─────────────

const f1 = (n) => {
  const v = Math.round(n * 10) / 10;
  return Object.is(v, -0) ? '0' : String(v);
};
const ln = (x1, y1, x2, y2, c = 'exa-eq') =>
  `<line class="${c}" x1="${f1(x1)}" y1="${f1(y1)}" x2="${f1(x2)}" y2="${f1(y2)}"/>`;
const lnP = (a, b, c) => ln(a[0], a[1], b[0], b[1], c);
const rc = (x, y, w, h, r = 1.6, c = 'exa-pad') =>
  `<rect class="${c}" x="${f1(x)}" y="${f1(y)}" width="${f1(w)}" height="${f1(h)}" rx="${f1(r)}"/>`;
const ci = (x, y, r, c = 'exa-eq') => `<circle class="${c}" cx="${f1(x)}" cy="${f1(y)}" r="${f1(r)}"/>`;
const pl = (pts, c = 'exa-eq') => `<polyline class="${c}" points="${pts.map((q) => f1(q[0]) + ',' + f1(q[1])).join(' ')}"/>`;
// Polster entlang einer Strecke (gedreht)
function padAlong(a, b, w = 4.5) {
  const len = dist(a, b);
  const t = ang(a, b);
  return `<rect class="exa-pad" x="${f1(a[0])}" y="${f1(a[1] - w / 2)}" width="${f1(len)}" height="${f1(w)}" rx="${f1(w / 2)}" transform="rotate(${f1(t)} ${f1(a[0])} ${f1(a[1])})"/>`;
}

const floor = () => ln(4, FLOOR + 1, 116, FLOOR + 1, 'exa-floor');
const legsTo = (x1, x2, y) => ln(x1, y, x1, FLOOR) + ln(x2, y, x2, FLOOR);
const bench = (x1, x2, top) => rc(x1, top, x2 - x1, 4.5, 2) + legsTo(x1 + 5, x2 - 5, top + 4.5);
const pulley = (x, y) => ci(x, y, 2.4);
const column = (x, top) => ln(x, top, x, FLOOR) + ln(x - 6, FLOOR, x + 6, FLOOR);

const SHAPES = {
  plate: (r) => (x, y) => ci(x, y, r) + ci(x, y, 1.6, 'exa-eqf'),
  db: (x, y) => rc(x - 4.2, y - 4.2, 8.4, 8.4, 2.4, 'exa-eqf'),
  grip: (x, y) => ln(x - 3.2, y, x + 3.2, y, 'exa-eq exa-grip'),
  kb: (x, y, t) =>
    `<g transform="rotate(${f1(t)} ${f1(x)} ${f1(y)})">${ln(x, y, x + 3, y, 'exa-eq')}${ci(x + 7.5, y, 5, 'exa-eqf')}</g>`,
  pad: (w, h) => (x, y) => rc(x - w / 2, y - h / 2, w, h, Math.min(w, h) / 2)
};

function eqKind(equipment) {
  switch (equipment) {
    case 'Langhantel': return 'bar';
    case 'SZ-Stange': return 'ez';
    case 'Smith-Maschine': return 'smith';
    case 'Kurzhantel': return 'db';
    case 'Kettlebell': return 'kb';
    case 'Kabelzug': return 'cable';
    case 'Maschine': return 'machine';
    case 'Band': return 'band';
    case 'Cardio-Gerät': return 'cardio';
    default: return 'none';
  }
}

const obj = (at, svg, extra = {}) => ({ t: 'obj', at, svg, layer: 'front', ...extra });
const bone = (a, b, cls, layer = 'back') => ({ t: 'bone', a, b, cls, layer });

function handObj(eq, at = 'haN') {
  switch (eq) {
    case 'bar': return obj(at, SHAPES.plate(9));
    case 'ez': return obj(at, SHAPES.plate(6.5));
    case 'smith': return obj(at, SHAPES.plate(8));
    case 'db': return obj(at, SHAPES.db);
    case 'kb': return obj(at, SHAPES.kb, { rot: ['elN', at] });
    case 'cable':
    case 'machine': return obj(at, SHAPES.grip);
    default: return null;
  }
}
const hands2 = (eq) => [handObj(eq, 'haL'), handObj(eq, 'haR')].map((o) => (o && o.rot ? { ...o, rot: null } : o));

// ───────────── Bewegungen ─────────────
// Jede Animation: { view, pose(p) → Punkte, back, front (statisch), els (bewegte Zusatzteile),
//                   still (Phase der statischen Endposition), cycle (Endlosbewegung), timeline }
// p = 0 Start, p = 1 Endposition.

const STAND_HIP = [56, 56.5];
const standLegs = [90, 90, 0];

const A = {};

// Bankdrücken flach (Langhantel/Kurzhantel/Smith)
A.bench = (eq) => ({
  pose(p) {
    const hip = [72, 72.5];
    const torso = 181;
    const sh = add(hip, torso, L.T);
    const hand = mixP([sh[0] + 6, sh[1] - 9], [sh[0] + 1, sh[1] - 31], p);
    return side({ hip, torso, neck: 188, armN: { to: hand, bend: -1 }, legN: { to: [97, 103.5], bend: 1, ft: 0 } });
  },
  back: floor() + bench(22, 84, 76.5) + (eq === 'smith' ? ln(41, 8, 41, FLOOR) + ln(49, 8, 49, FLOOR) : ''),
  els: [handObj(eq)]
});

// Schrägbankdrücken (Langhantel/Kurzhantel)
A.incline = (eq) => ({
  pose(p) {
    const hip = [62, 78];
    const torso = 213;
    const sh = add(hip, torso, L.T);
    const hand = mixP(add(add(sh, torso + 180, 5), torso + 90, 9), [sh[0] + 2, sh[1] - 31], p);
    return side({ hip, torso, neck: 228, armN: { to: hand, bend: -1 }, legN: { to: [89, 103.5], bend: 1, ft: 0 } });
  },
  back: floor() + padAlong(add([62, 78], 123, 5.5), add(add([62, 78], 213, 34), 123, 5.5), 4.5) +
    rc(50, 80.5, 20, 4.5, 2) + ln(60, 85, 60, FLOOR) + ln(36, 74, 30, FLOOR),
  els: [handObj(eq)]
});

// Brustpresse sitzend (gerade oder schräg nach oben)
function chestMachine(eq, up) {
  const hip = [50, 76];
  const torso = -97;
  const sh = add(hip, torso, L.T);
  return {
    pose(p) {
      const hand = mixP([sh[0] + 6, sh[1] + 4], up ? [sh[0] + 26, sh[1] - 12] : [sh[0] + 29, sh[1] + 2], p);
      const q = side({ hip, torso, neck: -88, armN: { to: hand, bend: -1 }, legN: { to: [77, 103.5], bend: 1, ft: 0 } });
      return q;
    },
    back: floor() + padAlong(add(hip, torso - 90, 5.5), add(add(hip, torso, 32), torso - 90, 5.5), 5) +
      rc(36, 79, 26, 4.5, 2) + ln(48, 83.5, 48, FLOOR) + column(30, 10) + ln(30, 12, 46, 12),
    els: [bone([46, 12], 'haN', 'exa-eq exa-lever'), handObj('machine')]
  };
}
A['chest-machine'] = (eq) => chestMachine(eq, false);
A['incline-machine'] = (eq) => chestMachine(eq, true);

// Liegestütze (Boden oder erhöht)
function pushup(handY, extra) {
  const an = [14, 101];
  const bodyAt = (shY) => {
    const beta = Math.asin((shY - an[1]) / 77) * R2D;
    return beta;
  };
  const betaUp = bodyAt(handY - 31);
  const hx = add(an, betaUp, 77)[0];
  return {
    pose(p) {
      const beta = bodyAt(mix(handY - 9, handY - 31, p));
      const hip = add(an, beta, 47);
      return side({
        hip, torso: beta, neck: beta - 8,
        armN: { to: [hx + 1, handY], bend: 1 },
        legN: [beta + 180, beta + 180, 154]
      });
    },
    back: floor() + (extra || ''),
    els: []
  };
}
A.pushup = () => pushup(104.5);
A['pushup-incline'] = () => pushup(79.5, bench(78, 112, 80));

// Schulterdrücken sitzend (Kurzhantel / Maschine)
function ohpSeated(eq, machine) {
  const hip = [52, 76];
  const torso = -92;
  const sh = add(hip, torso, L.T);
  return {
    pose(p) {
      const hand = mixP([sh[0] + 5, sh[1] - 2], [sh[0] + 2, sh[1] - 31], p);
      return side({ hip, torso, armN: { to: hand, bend: -1 }, legN: { to: [79, 103.5], bend: 1, ft: 0 } });
    },
    back: floor() + rc(40, 30, 4.5, 48, 2) + rc(36, 79, 28, 4.5, 2) + ln(42, 83.5, 42, FLOOR) +
      (machine ? column(26, 14) : ''),
    els: machine ? [bone([26, 40], 'haN', 'exa-eq exa-lever'), handObj('machine')] : [handObj(eq)]
  };
}
A['ohp-seated'] = (eq) => ohpSeated(eq, false);
A['ohp-machine'] = (eq) => ohpSeated(eq, true);

// Schulterdrücken stehend (Langhantel)
A['ohp-standing'] = (eq) => ({
  vb: '0 -10 120 120',
  pose(p) {
    const sh = add(STAND_HIP, -90, L.T);
    const hand = mixP([sh[0] + 7, sh[1] - 1], [sh[0] + 1, sh[1] - 31], p);
    return side({ hip: STAND_HIP, armN: { to: hand, bend: -1 }, legN: standLegs });
  },
  back: floor(),
  els: [handObj(eq === 'none' ? 'bar' : eq)]
});

// Butterfly / Reverse Butterfly / Band Pull-Apart (Frontansicht, Arme verkürzt nach vorn)
function frontFly(eq, { seated, openAtEnd, band }) {
  const pc = seated ? [60, 72] : [60, 56.5];
  return {
    view: 'front',
    pose(p) {
      const q = openAtEnd ? 1 - p : p;
      const phi = mix(4, band ? 92 : 100, q);
      const c1 = Math.cos(rad(phi));
      const c2 = Math.cos(rad(phi + 14));
      const arm = { rel: [[L.UA * c1, 2.5], [L.UA * c1 + L.FA * c2, 3.5]] };
      const legs = seated ? { rel: [[2.5, 7], [3.5, 30]] } : [88, 90];
      return front({ pc, armR: arm, legR: legs });
    },
    back: floor() + (seated
      ? rc(52, 34, 16, 38, 3) + rc(46, 74.5, 28, 4.5, 2) + ln(60, 79, 60, FLOOR) +
        ln(22, 14, 22, FLOOR) + ln(98, 14, 98, FLOOR) + ln(22, 14, 98, 14)
      : ''),
    els: band ? [bone('haL', 'haR', 'exa-band', 'front')]
      : [obj('haL', (x, y) => ln(x, y - 4, x, y + 4, 'exa-eq exa-grip')), obj('haR', (x, y) => ln(x, y - 4, x, y + 4, 'exa-eq exa-grip'))]
  };
}
A['pec-deck'] = (eq) => frontFly(eq, { seated: true, openAtEnd: false });
A['rear-fly'] = (eq) => frontFly(eq, { seated: true, openAtEnd: true });
A['band-apart'] = (eq) => frontFly(eq, { seated: false, openAtEnd: true, band: true });
A['rear-fly-db'] = () => ({ ...frontFly('db', { seated: false, openAtEnd: true, band: true }), els: [obj('haL', SHAPES.db), obj('haR', SHAPES.db)] });

// Cable Crossover (Frontansicht, Arme schwingen von oben außen nach unten innen)
A['cable-fly'] = () => ({
  view: 'front',
  pose(p) {
    const a = mix(-38, 106, p);
    return front({ pc: STAND_HIP.map((v, i) => (i ? v : 60)), armR: [a, a + 14] });
  },
  back: floor() + column(104, 8) + column(16, 8) + pulley(102, 12) + pulley(18, 12),
  els: [bone([18, 12], 'haL', 'exa-cable'), bone([102, 12], 'haR', 'exa-cable'), ...hands2('cable')]
});

// Fliegende mit Kurzhanteln (Blick vom Kopfende der Bank)
A['db-fly'] = () => ({
  view: 'custom',
  bones: [['sL', 'sR', 'exa-fig exa-torso'], ['sL', 'elL', 'exa-fig exa-limb'], ['elL', 'haL', 'exa-fig exa-limb'],
    ['sR', 'elR', 'exa-fig exa-limb'], ['elR', 'haR', 'exa-fig exa-limb']],
  heads: ['head'],
  pose(p) {
    const sL = [49, 74];
    const sR = [71, 74];
    const a = mix(8, -88, p);
    const elR = add(sR, a, L.UA);
    const haR = add(elR, a - 14, L.FA);
    const elL = add(sL, 180 - a, L.UA);
    const haL = add(elL, 180 - (a - 14), L.FA);
    return { sL, sR, elR, haR, elL, haL, head: [60, 70.5] };
  },
  back: floor() + rc(42, 78.5, 36, 5, 2.5) + ln(60, 83.5, 60, FLOOR) + ln(48, FLOOR, 72, FLOOR),
  els: [obj('haL', SHAPES.db), obj('haR', SHAPES.db)]
});

// Dips am Barren
A.dip = () => ({
  pose(p) {
    const hand = [62, 52];
    const sh = mixP([66.5, 37], [61, 21.5], p);
    const torso = mix(-70, -82, p);
    const hip = add(sh, torso + 180, L.T);
    return side({ hip, torso, armN: { to: hand, bend: -1 }, legN: [102, 172, 100] });
  },
  back: floor() + ln(50, 54.5, 76, 54.5, 'exa-eq exa-bar') + ln(52, 54.5, 52, FLOOR) + ln(74, 54.5, 74, FLOOR),
  els: []
});

// Dip-Maschine sitzend
A['dip-machine'] = () => {
  const hip = [52, 76];
  const sh = add(hip, -90, L.T);
  return {
    pose(p) {
      const hand = mixP([sh[0] + 3, sh[1] + 9], [sh[0] + 1, sh[1] + 30.5], p);
      return side({ hip, armN: { to: hand, bend: -1 }, legN: { to: [79, 103.5], bend: 1, ft: 0 } });
    },
    back: floor() + rc(40, 32, 4.5, 46, 2) + rc(36, 79, 28, 4.5, 2) + ln(42, 83.5, 42, FLOOR) + column(96, 40),
    els: [bone([96, 44], 'haN', 'exa-eq exa-lever'), handObj('machine')]
  };
};

// Bankdips
A['bench-dip'] = () => ({
  pose(p) {
    const hand = [41, 70];
    const sh = mixP([48, 57], [44, 39.5], p);
    const torso = -86;
    const hip = add(sh, torso + 180, L.T);
    return side({ hip, torso, armN: { to: hand, bend: -1 }, legN: { to: [78, 103.5], bend: 1, ft: -10 } });
  },
  back: floor() + bench(14, 43, 72),
  els: []
});

// Latzug
A.pulldown = (eq) => {
  const hip = [50, 78];
  const torso = -100;
  const sh = add(hip, torso, L.T);
  const top = [sh[0] + 5, 6];
  const stackLen = (h) => 0.42 * (dist(top, h) - dist(top, [sh[0] + 5, sh[1] - 30]));
  return {
    pose(p) {
      const hand = mixP([sh[0] + 5, sh[1] - 30], [sh[0] + 7, sh[1] + 3], p);
      const q = side({ hip, torso, armN: { to: hand, bend: -1 }, legN: { to: [76, 103.5], bend: 1, ft: 0 } });
      q.stack = [100, 86 - stackLen(q.haN)];
      return q;
    },
    back: floor() + rc(36, 80.5, 26, 4.5, 2) + ln(49, 85, 49, FLOOR) + rc(62, 69, 18, 4.5, 2) +
      ln(top[0], 4, 108, 4) + column(108, 4) + pulley(top[0], top[1]) + pulley(100, 6),
    els: [bone(top, 'haN', 'exa-cable'), bone([100, 6], 'stack', 'exa-cable'),
      obj('stack', (x, y) => rc(x - 5, y, 10, 14, 1.5, 'exa-pad'), { layer: 'back' }), handObj('cable')]
  };
};

// Klimmzug (frei oder mit Unterstützung)
function pullup(assisted) {
  return {
    pose(p) {
      const hand = [60, 8];
      const sh = mixP([57.5, 39.5], [55, 19], p);
      const torso = mix(-92, -101, p);
      const hip = add(sh, torso + 180, L.T);
      return side({ hip, torso, armN: { to: hand, bend: -1 }, legN: assisted ? [96, 172, 175] : [98, 150, 80] });
    },
    back: ln(36, 8, 84, 8, 'exa-eq exa-bar') + (assisted ? column(22, 8) + ln(22, 8, 36, 8) : ''),
    els: assisted ? [bone([22, 96], 'knN', 'exa-eq exa-lever'), obj('knN', SHAPES.pad(12, 4.5), { layer: 'mid' })] : []
  };
}
A.pullup = () => pullup(false);
A['pullup-assisted'] = () => pullup(true);

// Rudern am Kabel sitzend
A['row-cable'] = () => {
  const hip = [36, 88];
  const pulleyAt = [98, 84];
  return {
    pose(p) {
      const torso = mix(-62, -95, seg(p, 0, 0.6));
      const sh = add(hip, torso, L.T);
      const reach = add(sh, 8, 31);
      const belly = [hip[0] + 15, hip[1] - 15];
      const hand = mixP(reach, belly, seg(p, 0.2, 1));
      return side({ hip, torso, armN: { to: hand, bend: -1 }, legN: { to: [80, 94], bend: 1, ft: -70 } });
    },
    back: floor() + rc(12, 92, 52, 4.5, 2) + legsTo(18, 58, 96.5) + ln(86, 84, 86, 102) + column(104, 30) + ln(98, 84, 104, 84) + pulley(98, 84),
    els: [bone(pulleyAt, 'haN', 'exa-cable'), handObj('cable')]
  };
};

// Rudermaschine mit Brustauflage
A['row-machine'] = () => {
  const hip = [46, 78];
  const torso = -84;
  const sh = add(hip, torso, L.T);
  return {
    pose(p) {
      const hand = mixP([sh[0] + 30, sh[1] + 6], [sh[0] + 9, sh[1] + 10], p);
      return side({ hip, torso, armN: { to: hand, bend: -1 }, legN: { to: [74, 103.5], bend: 1, ft: 0 } });
    },
    back: floor() + rc(32, 81, 26, 4.5, 2) + ln(45, 85.5, 45, FLOOR) + rc(56, 46, 5, 26, 2.5) + ln(58.5, 72, 58.5, FLOOR) + column(92, 16),
    els: [bone([92, 20], 'haN', 'exa-eq exa-lever'), handObj('machine')]
  };
};

// Vorgebeugtes Rudern (Langhantel / T-Bar)
A['row-bent'] = (eq) => {
  const hip = [42, 62];
  const torso = -28;
  const sh = add(hip, torso, L.T);
  const belly = add(add(hip, torso, 12), torso + 90, 6);
  return {
    pose(p) {
      const hand = mixP([sh[0] + 1, sh[1] + 31], belly, p);
      return side({ hip, torso, neck: -20, armN: { to: hand, bend: -1 }, legN: { to: [56, 103.5], bend: 1, ft: 0 } });
    },
    back: floor(),
    els: [handObj(eq === 'machine' ? 'bar' : eq)]
  };
};

// Einarmiges Kurzhantelrudern
A['row-db'] = () => {
  const hip = [44, 60];
  const torso = -6;
  const sh = add(hip, torso, L.T);
  return {
    pose(p) {
      const hand = mixP([sh[0] + 1, sh[1] + 30], [sh[0] - 16, sh[1] + 7], p);
      return side({
        hip, torso, neck: 0,
        armN: { to: hand, bend: -1 },
        armF: { to: [sh[0] + 2, 79], bend: 1 },
        legN: { to: [34, 103.5], bend: 1, ft: 0 },
        legF: [ang(hip, [53, 78]), ang([53, 78], [31, 79]), 180]
      });
    },
    back: floor() + bench(24, 96, 80.5),
    els: [handObj('db')]
  };
};

// Kreuzheben
A.deadlift = (eq) => ({
  pose(p) {
    const handY = mix(97, 58.5, p);
    const torso = mix(-27, -88, Math.pow(p, 1.15));
    const sh = [57, handY - 31];
    const hip = add(sh, torso + 180, L.T);
    const a = ang(sh, [58, handY]);
    return side({ hip, torso, neck: torso + 8, armN: [a, a], legN: { to: [52, 103.5], bend: 1, ft: 0 } });
  },
  back: floor(),
  els: [handObj(eq === 'none' ? 'bar' : eq)]
});

// Rumänisches Kreuzheben
A.rdl = (eq) => ({
  pose(p) {
    const hip = mixP([52, 57], [35, 66], p);
    const torso = mix(-87, -22, p);
    const sh = add(hip, torso, L.T);
    return side({ hip, torso, neck: torso + 10, armN: [91, 91], legN: { to: [54, 103.5], bend: 1, ft: 0 }, _sh: sh });
  },
  back: floor(),
  els: [handObj(eq === 'none' ? 'bar' : eq)]
});

// Hyperextension 45°
A.hyper = () => {
  const an = [16, 84];
  const hip = add(an, -35, 47);
  return {
    pose(p) {
      const torso = mix(64, -35, p);
      const chest = add(add(hip, torso, 20), torso + 90, 5);
      return side({ hip, torso, neck: torso + 6, armN: { to: chest, bend: 1 }, legN: [145, 145, 55] });
    },
    back: floor() + padAlong(add(hip, 55, 5.5), add(add(hip, 55, 5.5), -35, 12), 5) + rc(12, 86, 10, 4, 2) +
      ln(17, 90, 20, FLOOR) + ln(17, 90, 58, 66) + ln(58, 66, 64, FLOOR),
    els: []
  };
};

// Rückenstrecker-Maschine
A['back-machine'] = () => {
  const hip = [50, 78];
  return {
    pose(p) {
      const torso = mix(-48, -100, p);
      const q = side({
        hip, torso, neck: torso + 6,
        armN: { to: add(add(hip, torso, 20), torso + 90, 5), bend: 1 },
        legN: { to: [78, 103.5], bend: 1, ft: 0 }
      });
      q.pad = add(add(hip, torso, 25), torso - 90, 5);
      return q;
    },
    back: floor() + rc(36, 81, 28, 4.5, 2) + ln(48, 85.5, 48, FLOOR),
    els: [bone([40, 82], 'pad', 'exa-eq exa-lever'), obj('pad', SHAPES.pad(5, 12), { rot: ['hip', 'sh'], layer: 'back' })]
  };
};

// Kettlebell Swing
A.swing = () => ({
  pose(p) {
    const hip = mixP([38, 66], [52, 57], p);
    const torso = mix(-32, -88, p);
    const a = mix(108, -4, seg(p, 0.12, 1));
    return side({ hip, torso, neck: torso + 6, armN: [a, a], legN: { to: [56, 103.5], bend: 1, ft: 0 } });
  },
  back: floor(),
  els: [obj('haN', SHAPES.kb, { rot: ['elN', 'haN'] })]
});

// Überzüge am Kabel (gestreckte Arme)
A.pullover = () => {
  const hip = [48, 57];
  const torso = -72;
  const sh = add(hip, torso, L.T);
  return {
    pose(p) {
      const a = mix(-42, 92, p);
      return side({ hip, torso, armN: [a, a + 4], legN: { to: [54, 103.5], bend: 1, ft: 0 } });
    },
    back: floor() + column(110, 6) + ln(104, 8, 110, 8) + pulley(104, 8),
    els: [bone([104, 8], 'haN', 'exa-cable'), handObj('cable')],
    _sh: sh
  };
};

// Shrugs (Frontansicht)
A.shrug = (eq) => ({
  view: 'front',
  pose(p) {
    return front({ pc: [60, 56.5], lift: mix(0, 5, p), armR: [88, 90] });
  },
  back: floor(),
  els: eq === 'bar' ? [] : [obj('haL', SHAPES.db), obj('haR', SHAPES.db)]
});

// Seitheben (Frontansicht): Kurzhantel, Kabel (ein Arm), Maschine (sitzend)
function latRaise(variant) {
  const seated = variant === 'machine';
  const pc = seated ? [60, 72] : [60, 56.5];
  return {
    view: 'front',
    pose(p) {
      const a = mix(78, -4, p);
      const armR = [a, a - 10];
      const armL = variant === 'cable' ? [96, 76] : armR;
      const legs = seated ? { rel: [[2.5, 7], [3.5, 30]] } : [88, 90];
      return front({ pc, armR, armL, legR: legs });
    },
    back: floor() + (variant === 'cable' ? column(12, 70) + pulley(16, 100) : '') +
      (seated ? rc(52, 36, 16, 36, 3) + rc(46, 74.5, 28, 4.5, 2) + ln(60, 79, 60, FLOOR) : ''),
    els: variant === 'cable'
      ? [bone([16, 100], 'haR', 'exa-cable'), handObj('cable', 'haR')]
      : seated
        ? [obj('elL', SHAPES.pad(4.5, 10)), obj('elR', SHAPES.pad(4.5, 10))]
        : [obj('haL', SHAPES.db), obj('haR', SHAPES.db)]
  };
}
A['lat-raise'] = () => latRaise('db');
A['lat-raise-cable'] = () => latRaise('cable');
A['lat-raise-machine'] = () => latRaise('machine');

// Frontheben (Seitenansicht)
A['front-raise'] = (eq) => ({
  pose(p) {
    const a = mix(86, -6, p);
    return side({ hip: STAND_HIP, armN: [a, a - 2], legN: standLegs });
  },
  back: floor(),
  els: [handObj(eq === 'none' ? 'db' : eq)]
});

// Face Pulls (Ellbogen gehen seitlich nach außen → in der Seitenansicht verkürzt)
A['face-pull'] = () => {
  const hip = [44, 56.5];
  const sh = add(hip, -90, L.T);
  return {
    pose(p) {
      const q = side({ hip, legN: standLegs });
      q.elN = mixP(off(sh, 15, -2), off(sh, -4, -2), p);
      q.haN = mixP(off(sh, 30, -5), off(sh, 6, -12), p);
      return q;
    },
    back: floor() + column(110, 10) + ln(104, 22, 110, 22) + pulley(104, 22),
    els: [bone([104, 22], 'haN', 'exa-cable'), handObj('cable')]
  };
};

// Curls stehend (Langhantel/SZ/Kurzhantel/Kabel)
function curlStanding(eq, cable) {
  return {
    pose(p) {
      return side({ hip: STAND_HIP, armN: [mix(93, 84, p), mix(88, -62, p)], legN: standLegs });
    },
    back: floor() + (cable ? pulley(92, 102) + column(98, 60) : ''),
    els: cable ? [bone([92, 102], 'haN', 'exa-cable'), handObj('cable')] : [handObj(eq === 'none' ? 'db' : eq)]
  };
}
A.curl = (eq) => curlStanding(eq, false);
A['curl-cable'] = (eq) => curlStanding(eq, true);

// Scott-Curls (Bizepsmaschine)
A['curl-preacher'] = (eq) => {
  const hip = [40, 78];
  const torso = -78;
  const sh = add(hip, torso, L.T);
  const el = add(sh, 42, L.UA);
  return {
    pose(p) {
      return side({ hip, torso, armN: [42, mix(48, -96, p)], legN: { to: [70, 103.5], bend: 1, ft: 0 } });
    },
    back: floor() + rc(28, 81, 24, 4.5, 2) + ln(40, 85.5, 40, FLOOR) +
      padAlong(add(add(sh, 42, 1), 132, 4.5), add(add(el, 42, 3), 132, 4.5), 4.5) + ln(66, 72, 66, FLOOR),
    els: [handObj(eq === 'none' ? 'machine' : eq)]
  };
};

// Schrägbank-Curls
A['curl-incline'] = () => {
  const hip = [58, 80];
  const torso = -125;
  return {
    pose(p) {
      return side({ hip, torso, neck: -105, armN: [92, mix(92, -56, p)], legN: { to: [84, 103.5], bend: 1, ft: 0 } });
    },
    back: floor() + padAlong(add(hip, 145, 5.5), add(add(hip, torso, 32), 145, 5.5), 4.5) + rc(46, 82.5, 22, 4.5, 2) + ln(58, 87, 58, FLOOR),
    els: [handObj('db')]
  };
};

// Trizepsdrücken am Kabel
A.pushdown = () => {
  const hip = [48, 56.5];
  const torso = -84;
  return {
    pose(p) {
      return side({ hip, torso, armN: [98, mix(-28, 92, p)], legN: { to: [52, 103.5], bend: 1, ft: 0 } });
    },
    back: floor() + column(80, 4) + ln(72, 6, 80, 6) + pulley(72, 6),
    els: [bone([72, 6], 'haN', 'exa-cable'), handObj('cable')]
  };
};

// Trizeps-Überkopfstrecken am Kabel (vorgebeugt, Schrittstellung)
A['overhead-cable'] = () => {
  const hip = [46, 57];
  const torso = -55;
  return {
    pose(p) {
      return side({
        hip, torso, neck: -62,
        armN: [-40, mix(112, -35, p)],
        legN: { to: [70, 103.5], bend: 1, ft: 0 },
        legF: { to: [30, 103.5], bend: 1, ft: 20 }
      });
    },
    back: floor() + column(8, 20) + pulley(12, 26),
    els: [bone([12, 26], 'haN', 'exa-cable'), handObj('cable')]
  };
};

// Trizeps-Überkopfstrecken mit Kurzhantel (sitzend)
A['overhead-db'] = () => {
  const hip = [50, 76];
  return {
    pose(p) {
      return side({ hip, torso: -90, armN: [-82, mix(138, -84, p)], legN: { to: [77, 103.5], bend: 1, ft: 0 } });
    },
    back: floor() + rc(39, 34, 4.5, 44, 2) + rc(34, 79, 28, 4.5, 2) + ln(42, 83.5, 42, FLOOR),
    els: [handObj('db')]
  };
};

// Stirndrücken (liegend)
A.skull = (eq) => ({
  pose(p) {
    const hip = [72, 72.5];
    const torso = 181;
    return side({ hip, torso, neck: 188, armN: [-100, mix(168, -100, p)], legN: { to: [97, 103.5], bend: 1, ft: 0 } });
  },
  back: floor() + bench(22, 84, 76.5),
  els: [handObj(eq === 'none' ? 'ez' : eq)]
});

// Kniebeuge (Varianten)
function squat(eq, variant) {
  const an = [56, 103.5];
  const deep = { bar: [36, 80], goblet: [40, 82], bw: [39, 81], smith: [40, 80], machine: [42, 81] }[variant];
  const lean = { bar: -50, goblet: -66, bw: -58, smith: -62, machine: -62 }[variant];
  return {
    still: 1,
    pose(p) {
      const hip = mixP([52, 57], deep, p);
      const torso = mix(-87, lean, p);
      const sh = add(hip, torso, L.T);
      let armN;
      if (variant === 'bw') armN = [mix(84, -4, p), mix(84, -4, p)];
      else if (variant === 'goblet') armN = { to: add(add(sh, torso + 180, 9), torso + 90, 8), bend: -1 };
      else armN = { to: add(add(sh, torso - 90, 3.5), torso + 180, 1), bend: 1 };
      const q = side({ hip, torso, neck: torso + mix(3, 30, p), armN, legN: { to: an, bend: 1, ft: 0 } });
      q.bar = add(sh, torso - 90, 3.5);
      q.pad = add(add(hip, torso, 16), torso - 90, 5);
      return q;
    },
    back: floor() + (variant === 'smith' ? ln(52, 4, 52, FLOOR) + ln(58, 4, 58, FLOOR) : '') +
      (variant === 'machine' ? ln(30, FLOOR, 66, 99) : ''),
    els: variant === 'bar' ? [obj('bar', SHAPES.plate(9))]
      : variant === 'smith' ? [obj('bar', SHAPES.plate(7.5))]
        : variant === 'goblet' ? [handObj(eq === 'kb' ? 'kb' : 'db')]
          : variant === 'machine' ? [obj('pad', SHAPES.pad(5, 26), { rot: ['hip', 'sh'], layer: 'back' })]
            : []
  };
}
A.squat = (eq) => squat(eq, 'bar');
A['squat-goblet'] = (eq) => squat(eq, 'goblet');
A['squat-bw'] = (eq) => squat(eq, 'bw');
A['squat-smith'] = (eq) => squat(eq, 'smith');
A['squat-machine'] = (eq) => squat(eq, 'machine');

// Beinpresse 45°
function legPressBase() {
  const hip = [46, 86];
  const torso = -148;
  const u = -42;
  const E = add(hip, -30, 44);
  return { hip, torso, u, E, B: add(E, u + 180, 22) };
}
A['leg-press'] = () => {
  const { hip, torso, u, E, B } = legPressBase();
  return {
    pose(p) {
      const an = mixP(E, B, p);
      const q = side({ hip, torso, neck: -118, armN: { to: off(hip, 5, 3), bend: 1 }, legN: { to: an, bend: 1, ft: u - 90 } });
      q.plate = add(an, u, 2.5);
      return q;
    },
    back: floor() + padAlong(add(hip, torso + 90 + 180, 0), add(add(hip, torso, 34), torso - 90, 5.5), 5) +
      rc(36, 89.5, 22, 4.5, 2) + ln(47, 94, 47, FLOOR) + lnP(add(add(B, u, -2), u + 90, 9), add(add(E, u, 12), u + 90, 9)) +
      lnP(add(add(B, u, 4), u + 90, 9), [add(add(B, u, 4), u + 90, 9)[0], FLOOR]),
    els: [obj('plate', (x, y) => lnP(add([x, y], u - 90, 11), add([x, y], u + 90, 11), 'exa-eq exa-bar'), { layer: 'mid' })],
    still: 1
  };
};

// Beinstrecker
A['leg-ext'] = () => {
  const hip = [46, 74];
  return {
    pose(p) {
      const s = mix(96, -4, p);
      const q = side({ hip, torso: -95, armN: { to: [52, 78], bend: 1 }, legN: [0, s, s - 90] });
      q.pad = add(q.anN, s - 90, 3.5);
      return q;
    },
    back: floor() + rc(32, 77, 40, 4.5, 2) + rc(34, 40, 4.5, 38, 2) + ln(50, 81.5, 50, FLOOR),
    els: [bone([70, 74], 'pad', 'exa-eq exa-lever'), obj('pad', SHAPES.pad(5, 5), { layer: 'front' })]
  };
};

// Beinbeuger sitzend
A['leg-curl-seated'] = () => {
  const hip = [46, 74];
  return {
    pose(p) {
      const s = mix(-2, 118, p);
      const q = side({ hip, torso: -95, armN: { to: [52, 78], bend: 1 }, legN: [0, s, s - 90] });
      q.pad = add(q.anN, s + 90, 3.5);
      return q;
    },
    back: floor() + rc(32, 77, 40, 4.5, 2) + rc(34, 40, 4.5, 38, 2) + ln(50, 81.5, 50, FLOOR) + rc(56, 64.5, 18, 4.5, 2),
    els: [bone([70, 74], 'pad', 'exa-eq exa-lever'), obj('pad', SHAPES.pad(5, 5), { layer: 'front' })]
  };
};

// Beinbeuger liegend
A['leg-curl-lying'] = () => {
  const hip = [58, 72.5];
  return {
    pose(p) {
      const s = mix(180, 290, p);
      const q = side({ hip, torso: 0, neck: -12, armN: [70, 20], legN: [180, s, s - 90] });
      q.pad = add(q.anN, s + 90, 3.5);
      return q;
    },
    back: floor() + bench(16, 104, 76.5),
    els: [bone([34, 72.5], 'pad', 'exa-eq exa-lever'), obj('pad', SHAPES.pad(5, 5), { layer: 'front' })]
  };
};

// Ausfallschritte / Bulgarian Split Squat / Step-ups
A.lunge = (eq) => ({
  pose(p) {
    const hip = mixP([47, 60], [45, 80], p);
    return side({
      hip, torso: -88,
      armN: [91, 90],
      legN: { to: [70, 103.5], bend: 1, ft: 0 },
      legF: { to: [23, 99.5], bend: 1, ft: 30 }
    });
  },
  back: floor(),
  els: [handObj(eq === 'none' ? 'none' : 'db')]
});
A['split-squat'] = (eq) => ({
  pose(p) {
    const hip = mixP([46, 59], [45, 78], p);
    return side({
      hip, torso: -86,
      armN: [91, 90],
      legN: { to: [68, 103.5], bend: 1, ft: 0 },
      legF: { to: [22, 75.5], bend: 1, ft: 172 }
    });
  },
  back: floor() + bench(4, 30, 79),
  els: [handObj(eq === 'none' ? 'none' : 'db')]
});
A['step-up'] = (eq) => ({
  pose(p) {
    const hip = mixP([50, 63], [66, 49], p);
    return side({
      hip, torso: mix(-80, -89, p),
      armN: [91, 90],
      legN: { to: [72, 93.5], bend: 1, ft: 0 },
      legF: { to: mixP([42, 103.5], [56, 84], seg(p, 0.35, 1)), bend: 1, ft: mix(0, 40, p) }
    });
  },
  back: floor() + rc(60, 96, 34, 10, 1.5),
  els: [handObj(eq === 'none' ? 'none' : 'db')]
});

// Adduktoren / Abduktoren (Frontansicht, sitzend)
function hipMachine(adduct) {
  const pc = [60, 72];
  return {
    view: 'front',
    pose(p) {
      const q = adduct ? p : 1 - p;
      const x = mix(17, 3, q);
      const r = front({ pc, armR: [72, 98], legR: { rel: [[x, 5], [x * 0.85 + 1.5, 29]] } });
      r.pR = off(r.knR, adduct ? -4 : 4, 0);
      r.pL = off(r.knL, adduct ? 4 : -4, 0);
      return r;
    },
    back: floor() + rc(52, 34, 16, 38, 3) + rc(44, 74.5, 32, 4.5, 2) + ln(60, 79, 60, FLOOR),
    els: [obj('pR', SHAPES.pad(3.5, 9)), obj('pL', SHAPES.pad(3.5, 9))],
    still: adduct ? 1 : 1
  };
}
A.adduction = () => hipMachine(true);
A.abduction = () => hipMachine(false);

// Hip Thrust / Glute Bridge
function hipThrust(eq, bridge) {
  const sh = bridge ? [26, 100] : [28, 70];
  return {
    pose(p) {
      const th = bridge ? mix(0, -24, p) : mix(40, 2, p);
      const hip = add(sh, th, L.T);
      const torso = th + 180;
      const q = side({
        hip, torso, neck: bridge ? 180 : -128,
        armN: bridge ? [4, 2] : { to: off(hip, 2, -7), bend: -1 },
        legN: { to: bridge ? [80, 103.5] : [86, 103.5], bend: 1, ft: 0 }
      });
      q.bar = off(hip, 2, -7);
      return q;
    },
    back: floor() + (bridge ? '' : bench(4, 32, 74)),
    els: bridge ? [] : eq === 'machine' ? [obj('bar', SHAPES.pad(14, 4.5))] : [obj('bar', SHAPES.plate(9))]
  };
}
A['hip-thrust'] = (eq) => hipThrust(eq, false);
A['glute-bridge'] = (eq) => hipThrust(eq, true);

// Kickbacks am Kabel
A.kickback = () => {
  const hip = [46, 58];
  const torso = -68;
  const sh = add(hip, torso, L.T);
  return {
    pose(p) {
      const s = mix(98, 156, p);
      return side({
        hip, torso,
        armN: { to: [sh[0] + 14, sh[1] + 12], bend: -1 },
        legN: [mix(96, 150, p), s, s - 80],
        legF: { to: [50, 103.5], bend: 1, ft: 0 }
      });
    },
    back: floor() + column(92, 40) + pulley(88, 100) + ln(80, 45, 92, 45),
    els: [bone([88, 100], 'anN', 'exa-cable')]
  };
};

// Wadenheben stehend / sitzend / an der Beinpresse
A['calf-standing'] = (eq) => ({
  pose(p) {
    const ft = mix(-18, 38, p);
    const toe = [64, 96.5];
    const an = add(toe, ft + 180, L.FT);
    const hip = [an[0], an[1] - 47];
    const q = side({ hip, armN: eq === 'machine' ? { to: off(add(hip, -90, L.T), 6, -5), bend: -1 } : [92, 90], legN: [90, 90, ft] });
    q.pad = off(q.sh, 0, -4);
    return q;
  },
  back: floor() + rc(56, 97.5, 26, 8.5, 1.5) + (eq === 'machine' ? column(96, 14) : ''),
  els: eq === 'machine' ? [bone([96, 18], 'pad', 'exa-eq exa-lever'), obj('pad', SHAPES.pad(12, 4.5))] : []
});
A['calf-seated'] = () => {
  const hip = [44, 74];
  return {
    pose(p) {
      const ft = mix(-18, 38, p);
      const toe = [76, 96.5];
      const an = add(toe, ft + 180, L.FT);
      const q = side({ hip, torso: -92, armN: { to: [62, 70], bend: 1 }, legN: { to: an, bend: 1, ft } });
      q.pad = off(q.knN, -1, -5);
      return q;
    },
    back: floor() + rc(28, 77, 32, 4.5, 2) + ln(40, 81.5, 40, FLOOR) + rc(68, 97.5, 22, 8.5, 1.5) + column(96, 50),
    els: [bone([96, 60], 'pad', 'exa-eq exa-lever'), obj('pad', SHAPES.pad(12, 4.5))]
  };
};
A['calf-legpress'] = () => {
  const { hip, torso, u, E } = legPressBase();
  return {
    pose(p) {
      const ft = u - 90 + mix(-25, 25, p);
      const q = side({ hip, torso, neck: -118, armN: { to: off(hip, 5, 3), bend: 1 }, legN: { to: E, bend: 1, ft } });
      q.plate = add(q.toN, u, 1.5);
      return q;
    },
    back: floor() + padAlong(add(hip, torso + 90 + 180, 0), add(add(hip, torso, 34), torso - 90, 5.5), 5) +
      rc(36, 89.5, 22, 4.5, 2) + ln(47, 94, 47, FLOOR) + lnP(add(add(E, u, -12), u + 90, 9), add(add(E, u, 12), u + 90, 9)) +
      lnP(add(add(E, u, -8), u + 90, 9), [add(add(E, u, -8), u + 90, 9)[0], FLOOR]),
    els: [obj('plate', (x, y) => lnP(add([x, y], u - 90, 11), add([x, y], u + 90, 11), 'exa-eq exa-bar'), { layer: 'mid' })]
  };
};

// Crunches (Boden / Kabel kniend / Maschine)
A.crunch = () => {
  const hip = [62, 100];
  return {
    pose(p) {
      const torso = mix(181, 214, p);
      const sh = add(hip, torso, L.T);
      const head = add(sh, torso + 14, L.HEAD);
      return side({ hip, torso, neck: torso + 14, armN: { to: add(head, torso + 100, 2), bend: -1 }, legN: { to: [88, 103.5], bend: 1, ft: 0 } });
    },
    back: floor(),
    els: []
  };
};
A['cable-crunch'] = () => {
  const knee = [46, 102.5];
  const hip = add(knee, -92, L.TH);
  return {
    pose(p) {
      const torso = mix(-70, -4, p);
      const sh = add(hip, torso, L.T);
      const nk = torso + mix(6, 34, p);
      const head = add(sh, nk, L.HEAD);
      return side({ hip, torso, neck: nk, armN: { to: add(head, nk + 90, 4), bend: 1 }, legN: [88, 178, 180] });
    },
    back: floor() + column(94, 4) + ln(80, 6, 94, 6) + pulley(80, 6),
    els: [bone([80, 6], 'haN', 'exa-cable'), handObj('cable')]
  };
};
A['ab-machine'] = () => {
  const hip = [48, 78];
  return {
    pose(p) {
      const torso = mix(-95, -44, p);
      const q = side({
        hip, torso, neck: torso + mix(4, 20, p),
        armN: { to: add(add(hip, torso, 27), torso + 90, 4), bend: 1 },
        legN: { to: [74, 103.5], bend: 1, ft: 0 }
      });
      q.pad = add(add(hip, torso, 24), torso + 90, 5);
      return q;
    },
    back: floor() + rc(34, 81, 28, 4.5, 2) + ln(46, 85.5, 46, FLOOR) + column(30, 30),
    els: [bone([30, 36], 'pad', 'exa-eq exa-lever'), obj('pad', SHAPES.pad(5, 10), { rot: ['hip', 'sh'] })]
  };
};

// Unterarmstütz / Seitstütz (atmend)
function plank(sidePlank) {
  const an = [12, 100.5];
  const el = [86, 101.5];
  return {
    cycle: true,
    still: 0,
    pose(t) {
      const b = Math.sin(t * Math.PI * 2);
      const sh = [86, 84.5 - 0.7 * b];
      const beta = ang(an, sh);
      const hip = off(add(an, beta, 47), 0, -0.5 * b);
      const torso = ang(hip, sh);
      const legA = ang(hip, an);
      return side({
        hip, torso, neck: torso - 4,
        armN: [ang(sh, el), sidePlank ? 30 : 0],
        armF: sidePlank ? [-92, -92] : undefined,
        legN: [legA, legA, sidePlank ? 30 : 160]
      });
    },
    back: floor(),
    els: []
  };
}
A.plank = () => plank(false);
A['side-plank'] = () => plank(true);

// Beinheben liegend / Knieheben hängend / Dead Bug
A['leg-raise'] = () => ({
  pose(p) {
    const th = mix(-3, -86, p);
    return side({ hip: [56, 101], torso: 180, neck: 180, armN: [4, 2], legN: [th, th + 5, th + 85] });
  },
  back: floor(),
  els: []
});
A['knee-raise'] = () => ({
  vb: '-3 0 126 126',
  pose(p) {
    const sh = [56.5, 36.5];
    const hip = add(sh, 92, L.T);
    return side({ hip, torso: -88, armN: { to: [58, 5], bend: -1 }, legN: [mix(95, -4, p), mix(100, 82, p), mix(60, 20, p)] });
  },
  back: ln(36, 5, 84, 5, 'exa-eq exa-bar'),
  els: []
});
A['dead-bug'] = () => ({
  cycle: true,
  still: 0.25,
  pose(t) {
    const s = Math.sin(t * Math.PI * 2);
    const eN = Math.max(0, s);
    const eF = Math.max(0, -s);
    const arm = (e) => { const a = mix(-90, -172, e); return [a, a]; };
    const leg = (e) => [mix(-90, -10, e), mix(0, -6, e), mix(-90, -80, e)];
    return side({ hip: [64, 99.5], torso: 180, neck: 182, armN: arm(eN), armF: arm(eF), legN: leg(eF), legF: leg(eN) });
  },
  back: floor(),
  els: []
});

// Pallof Press
A.pallof = () => {
  const sh = add(STAND_HIP, -90, L.T);
  return {
    pose(p) {
      const hand = mixP([sh[0] + 8, sh[1] + 11], [sh[0] + 30, sh[1] + 9], p);
      return side({ hip: STAND_HIP, armN: { to: hand, bend: -1 }, legN: { to: [64, 103.5], bend: 1, ft: 0 }, legF: { to: [46, 103.5], bend: 1, ft: 0 } });
    },
    back: floor() + `<g class="exa-far">${column(14, 30)}${pulley(18, 38)}</g>`,
    els: [bone([18, 38], 'haN', 'exa-cable exa-far'), handObj('cable')]
  };
};

// Ab-Roller
A.rollout = () => {
  const knee = [34, 102.5];
  return {
    pose(p) {
      const w = [mix(66, 94, p), 98.5];
      const hip = add(knee, mix(-78, -28, p), L.TH);
      const [t, a] = ik(hip, w, L.T, L.UA + L.FA, 1);
      const q = side({ hip, torso: t, neck: t + 10, armN: [a, a], legN: [ang(hip, knee), 180, 180] });
      q.w = w;
      return q;
    },
    back: floor(),
    els: [obj('w', (x, y) => ci(x, y, 5) + ci(x, y, 1.4, 'exa-eqf'))]
  };
};

// Handgelenk-Curls
A['wrist-curl'] = () => {
  const hip = [40, 76];
  return {
    pose(p) {
      const q = side({ hip, torso: -52, neck: -30, armN: { to: [71, 72], bend: 1 }, legN: { to: [68, 103.5], bend: 1, ft: 0 } });
      q.hd = add(q.haN, mix(70, -45, p), 5);
      return q;
    },
    back: floor() + bench(18, 62, 79),
    els: [bone('haN', 'hd', 'exa-fig exa-limb', 'front'), obj('hd', SHAPES.db)]
  };
};

// Gehen / Laufen / Tragen / Stepper / Crosstrainer
function gait(kind) {
  const run = kind === 'run';
  const A1 = run ? 30 : kind === 'stairs' ? 26 : 21;
  const lift = kind === 'stairs' ? 26 : run ? 18 : 6;
  return {
    cycle: true,
    still: 0.125,
    pose(t) {
      const ph = t * Math.PI * 4;
      const legAt = (q) => {
        const th = 90 - A1 * Math.sin(q) - (kind === 'stairs' ? 12 * Math.max(0, Math.sin(q)) : 0);
        const flex = 6 + (run ? 85 : lift + 30) * Math.pow(Math.max(0, Math.sin(q - 1.3)), 1.6) + lift * 0.3 * Math.max(0, Math.sin(q));
        const sh = th + flex;
        return [th, sh, sh - 90 + (run ? 10 : 0)];
      };
      const armAt = (q) => {
        const sw = (run ? 34 : kind === 'carry' ? 4 : 20) * Math.sin(q);
        const ua = 92 + sw;
        return [ua, run ? ua - 95 : kind === 'elliptical' ? -2 : ua - 18];
      };
      const bob = (run ? 2.2 : 1.2) * Math.abs(Math.cos(ph));
      const hip = [56, STAND_HIP[1] - bob + (run ? 1.5 : 0)];
      const q = side({
        hip, torso: run ? -82 : kind === 'stairs' ? -84 : -88,
        armN: armAt(ph + Math.PI), armF: armAt(ph),
        legN: legAt(ph), legF: legAt(ph + Math.PI)
      });
      return q;
    },
    back: kind === 'stairs'
      ? floor() + ln(30, 92, 86, 92) + ln(86, 40, 86, FLOOR) + ln(86, 40, 80, 40)
      : kind === 'carry'
        ? floor()
        : floor() + ln(14, 104.5, 92, 104.5, 'exa-eq exa-belt') + ln(90, 104.5, 98, 54) + ln(98, 54, 88, 54),
    els: kind === 'carry' ? [obj('haN', SHAPES.db), obj('haF', SHAPES.db, { layer: 'back' })]
      : kind === 'elliptical' ? [bone([96, 30], 'haN', 'exa-eq exa-lever')] : []
  };
}
A.walk = () => gait('walk');
A.run = () => gait('run');
A.carry = () => gait('carry');
A.stairs = () => gait('stairs');
A.elliptical = () => gait('elliptical');

// Fahrradergometer
A.bike = () => {
  const hip = [42, 57];
  const c = [60, 90];
  return {
    cycle: true,
    still: 0.1,
    pose(t) {
      const a = t * 720;
      const pN = add(c, a, 8);
      const pF = add(c, a + 180, 8);
      const q = side({
        hip, torso: -38, neck: -22,
        armN: { to: [84, 47], bend: -1 },
        legN: { to: pN, bend: 1, ft: 8 },
        legF: { to: pF, bend: 1, ft: 8 }
      });
      q.pN = pN;
      q.pF = pF;
      return q;
    },
    back: floor() + ln(36, 59.5, 50, 59.5, 'exa-eq exa-bar') + ln(45, 61, 54, 96) + ln(54, 96, 82, 96) + ln(82, 96, 86, 46) +
      ln(80, 46, 90, 46, 'exa-eq exa-bar') + ci(92, 86, 10) + ci(c[0], c[1], 2.5) + ln(40, FLOOR, 100, FLOOR) +
      ln(54, 96, 50, FLOOR) + ln(82, 96, 88, FLOOR),
    els: [bone(c, 'pF', 'exa-eq exa-crank'), { ...bone(c, 'pN', 'exa-eq exa-crank'), layer: 'mid' }]
  };
};

// Rudergerät
A.erg = () => {
  const an = [88, 96];
  const fly = [104, 86];
  return {
    timeline: (t) => (t < 0.32 ? ease(t / 0.32) : t < 0.42 ? 1 : t < 0.94 ? 1 - ease((t - 0.42) / 0.52) : 0),
    still: 0,
    pose(p) {
      const legs = seg(p, 0, 0.55);
      const back = seg(p, 0.3, 0.78);
      const arms = seg(p, 0.55, 1);
      const hip = [mix(66, 36, legs), 93];
      const torso = mix(-58, -110, back);
      const sh = add(hip, torso, L.T);
      const hand = mixP(add(sh, 14, 31), [sh[0] + 8, sh[1] + 13], arms);
      const q = side({ hip, torso, neck: torso + 10, armN: { to: hand, bend: -1 }, legN: { to: an, bend: 1, ft: -60 } });
      q.seat = off(hip, 0, 4);
      return q;
    },
    back: floor() + ln(10, 100, 100, 100, 'exa-eq exa-rail') + ln(14, 100, 14, FLOOR) + ln(96, 100, 96, FLOOR) +
      ln(92, 88, 92, 100) + ci(fly[0], fly[1], 8),
    els: [bone(fly, 'haN', 'exa-cable'), obj('seat', SHAPES.pad(14, 4), { layer: 'back' }), handObj('cable')]
  };
};

// Mountain Climbers
A['mountain-climber'] = () => {
  const an = [20, 101];
  const hand = [90, 104.5];
  const sh = [89, 73.5];
  const beta = ang(an, sh);
  const hip = add(an, beta, 47);
  return {
    cycle: true,
    still: 0.25,
    pose(t) {
      const ph = t * Math.PI * 4;
      const legAt = (d) => ({ to: mixP(an, [54, 99], d), bend: 1, ft: 150 });
      return side({
        hip, torso: beta, neck: beta - 6,
        armN: { to: hand, bend: 1 },
        legN: legAt(0.5 + 0.5 * Math.sin(ph)),
        legF: legAt(0.5 - 0.5 * Math.sin(ph))
      });
    },
    back: floor(),
    els: []
  };
};

// Burpees (Schlüsselposen; Beine per IK zum interpolierten Fußpunkt → Füße bleiben am Boden)
A.burpee = () => {
  const an0 = [56, 103.5];
  const stand = { hip: [56, 56.5], torso: -90, neck: -90, arm: [90, 90], an: an0, ft: 0 };
  const crouch = { hip: [44, 84], torso: -42, neck: -30, arm: [80, 84], an: an0, ft: 0 };
  const anP = [16, 101];
  const beta = Math.asin((73.5 - anP[1]) / 77) * R2D;
  const plankHip = add(anP, beta, 47);
  const plankSh = add(plankHip, beta, L.T);
  const plankArm = ang(plankSh, [plankSh[0] + 1, 104.5]);
  const plank = { hip: plankHip, torso: beta, neck: beta - 8, arm: [plankArm, plankArm], an: anP, ft: 154 };
  const jump = { hip: [56, 53], torso: -90, neck: -90, arm: [-45, -50], an: [57, 99.5], ft: 40 };
  const keys = [[0, stand], [0.14, crouch], [0.28, plank], [0.42, plank], [0.56, crouch], [0.7, jump], [0.82, stand], [1, stand]];
  return {
    cycle: true,
    still: 0,
    pose(t) {
      let i = 0;
      while (i < keys.length - 2 && t >= keys[i + 1][0]) i++;
      const [t0, a] = keys[i];
      const [t1, b] = keys[i + 1];
      const k = ease((t - t0) / (t1 - t0));
      return side({
        hip: mixP(a.hip, b.hip, k), torso: mix(a.torso, b.torso, k), neck: mix(a.neck, b.neck, k),
        armN: a.arm.map((v, j) => mix(v, b.arm[j], k)),
        legN: { to: mixP(a.an, b.an, k), bend: 1, ft: mix(a.ft, b.ft, k) }
      });
    },
    back: floor(),
    els: []
  };
};

// Fallback: allgemeine Bewegung (leichte Kniebeuge mit Armheben)
A.generic = (eq) => ({
  pose(p) {
    const hip = mixP([56, 56.5], [50, 64], p);
    const a = mix(86, 0, p);
    return side({ hip, torso: mix(-90, -80, p), armN: [a, a - 6], legN: { to: [58, 103.5], bend: 1, ft: 0 } });
  },
  back: floor(),
  els: [handObj(eq)]
});

// ───────────── Zuordnung Muster/Gerät → Animation ─────────────

const PATTERN_ANIM = {
  'horizontal-press': (eq) => (eq === 'machine' ? 'chest-machine' : eq === 'none' ? 'pushup' : 'bench'),
  'incline-press': (eq) => (eq === 'machine' ? 'incline-machine' : 'incline'),
  'vertical-press': (eq) => (eq === 'machine' ? 'ohp-machine' : eq === 'bar' || eq === 'smith' ? 'ohp-standing' : 'ohp-seated'),
  fly: (eq) => (eq === 'cable' ? 'cable-fly' : eq === 'db' ? 'db-fly' : 'pec-deck'),
  dip: (eq) => (eq === 'machine' ? 'dip-machine' : 'dip'),
  pulldown: () => 'pulldown',
  pullup: (eq) => (eq === 'machine' ? 'pullup-assisted' : 'pullup'),
  row: (eq) => (eq === 'machine' ? 'row-machine' : eq === 'bar' || eq === 'smith' ? 'row-bent' : eq === 'db' ? 'row-db' : 'row-cable'),
  pullover: () => 'pullover',
  shrug: () => 'shrug',
  'lateral-raise': (eq) => (eq === 'cable' ? 'lat-raise-cable' : eq === 'machine' ? 'lat-raise-machine' : 'lat-raise'),
  raise: (eq) => (eq === 'cable' ? 'lat-raise-cable' : eq === 'machine' ? 'lat-raise-machine' : 'lat-raise'),
  'front-raise': () => 'front-raise',
  'rear-fly': (eq) => (eq === 'band' ? 'band-apart' : 'rear-fly'),
  'face-pull': () => 'face-pull',
  curl: (eq) => (eq === 'cable' ? 'curl-cable' : eq === 'machine' ? 'curl-preacher' : 'curl'),
  'triceps-extension': (eq) => (eq === 'db' ? 'overhead-db' : eq === 'ez' || eq === 'bar' ? 'skull' : 'pushdown'),
  'triceps-pushdown': () => 'pushdown',
  squat: (eq) => (eq === 'db' || eq === 'kb' ? 'squat-goblet' : eq === 'none' ? 'squat-bw' : eq === 'smith' ? 'squat-smith' : eq === 'machine' ? 'squat-machine' : 'squat'),
  'leg-press': () => 'leg-press',
  lunge: () => 'lunge',
  hinge: (eq) => (eq === 'db' ? 'rdl' : eq === 'kb' ? 'swing' : eq === 'machine' ? 'back-machine' : eq === 'none' ? 'hyper' : 'deadlift'),
  'hip-thrust': (eq) => (eq === 'none' ? 'glute-bridge' : 'hip-thrust'),
  'leg-extension': () => 'leg-ext',
  'leg-curl': () => 'leg-curl-seated',
  adduction: () => 'adduction',
  abduction: () => 'abduction',
  kickback: () => 'kickback',
  calf: (eq) => (eq === 'machine' ? 'calf-standing' : 'calf-standing'),
  crunch: (eq) => (eq === 'cable' ? 'cable-crunch' : eq === 'machine' ? 'ab-machine' : 'crunch'),
  'leg-raise': () => 'leg-raise',
  plank: () => 'plank',
  'anti-rotation': () => 'pallof',
  rollout: () => 'rollout',
  'wrist-curl': () => 'wrist-curl',
  carry: () => 'carry',
  cardio: () => 'walk',
  burpee: () => 'burpee',
  'mountain-climber': () => 'mountain-climber'
};

export const ANIMATIONS = Object.freeze(Object.keys(A));

/** Animations-Schlüssel für ein Muster (+ optional Variante, Equipment-Name). */
export function animationKey(pattern, anim, equipment) {
  if (anim && A[anim]) return anim;
  const eq = eqKind(equipment);
  const fn = PATTERN_ANIM[pattern];
  const key = fn ? fn(eq) : 'generic';
  return A[key] ? key : 'generic';
}

// ───────────── Renderer ─────────────

const SIDE_FAR_LEG = [['hip', 'knF'], ['knF', 'anF'], ['heF', 'toF']];
const SIDE_FAR_ARM = [['sh', 'elF'], ['elF', 'haF']];
const SIDE_NEAR_LEG = [['hip', 'knN'], ['knN', 'anN'], ['heN', 'toN']];
const SIDE_NEAR_ARM = [['sh', 'elN'], ['elN', 'haN']];
const FRONT_BONES = [
  ['hL', 'knL'], ['knL', 'anL'], ['anL', 'toL'], ['hR', 'knR'], ['knR', 'anR'], ['anR', 'toR'],
  ['pc', 'hL'], ['pc', 'hR'], ['pc', 'neck', 'exa-fig exa-torso'], ['neck', 'nk'], ['neck', 'sL'], ['neck', 'sR'],
  ['sL', 'elL'], ['elL', 'haL'], ['sR', 'elR'], ['elR', 'haR']
];
const LIMB = 'exa-fig exa-limb';

function defaultTimeline(t) {
  if (t < 0.1) return 0;
  if (t < 0.45) return ease((t - 0.1) / 0.35);
  if (t < 0.57) return 1;
  if (t < 0.93) return 1 - ease((t - 0.57) / 0.36);
  return 0;
}

function samePts(samples, pairs) {
  return samples.every((s) => pairs.every(([a, b]) => dist(s[a], s[b]) < 0.05));
}

function resolvePt(pts, ref) {
  return Array.isArray(ref) ? ref : pts[ref];
}

function elementList(spec, samples) {
  const list = [];
  const push = (e) => { if (e) list.push(e); };
  const els = (spec.els || []).filter(Boolean);
  els.filter((e) => e.layer === 'back').forEach(push);
  if (spec.view === 'custom') {
    spec.bones.forEach(([a, b, cls]) => push({ t: 'bone', a, b, cls }));
    (spec.heads || []).forEach((h) => push({ t: 'head', at: h }));
  } else if (spec.view === 'front') {
    FRONT_BONES.forEach(([a, b, cls]) => push({ t: 'bone', a, b, cls: cls || LIMB }));
    push({ t: 'head', at: 'head' });
  } else {
    const farLegSame = samePts(samples, [['knF', 'knN'], ['anF', 'anN'], ['toF', 'toN']]);
    const farArmSame = samePts(samples, [['elF', 'elN'], ['haF', 'haN']]);
    if (!farArmSame) SIDE_FAR_ARM.forEach(([a, b]) => push({ t: 'bone', a, b, cls: LIMB + ' exa-far' }));
    if (!farLegSame) SIDE_FAR_LEG.forEach(([a, b]) => push({ t: 'bone', a, b, cls: LIMB + ' exa-far' }));
    push({ t: 'bone', a: 'hip', b: 'sh', cls: 'exa-fig exa-torso' });
    push({ t: 'bone', a: 'sh', b: 'nk', cls: LIMB });
    push({ t: 'head', at: 'head' });
    SIDE_NEAR_LEG.forEach(([a, b]) => push({ t: 'bone', a, b, cls: LIMB }));
  }
  els.filter((e) => e.layer === 'mid').forEach(push);
  if (!spec.view || spec.view === 'side') SIDE_NEAR_ARM.forEach(([a, b]) => push({ t: 'bone', a, b, cls: LIMB }));
  els.filter((e) => e.layer === 'front' || !e.layer).forEach(push);
  return list;
}

function norm180(d) {
  let v = ((d + 180) % 360 + 360) % 360 - 180;
  if (v === -180) v = 180;
  return v;
}

// Transform-Folge eines Elements über alle Stichproben relativ zur Referenzpose
function track(el, samples, R) {
  if (el.t === 'bone') {
    const Ar = resolvePt(R, el.a);
    const Br = resolvePt(R, el.b);
    const thR = ang(Ar, Br);
    const lenR = Math.max(0.001, dist(Ar, Br));
    let prev = null;
    const rows = samples.map((s) => {
      const A0 = resolvePt(s, el.a);
      const B0 = resolvePt(s, el.b);
      let d = norm180(ang(A0, B0) - thR);
      if (prev !== null) while (d - prev > 180) d -= 360;
      if (prev !== null) while (prev - d > 180) d += 360;
      prev = d;
      return { dx: A0[0] - Ar[0], dy: A0[1] - Ar[1], d, s: dist(A0, B0) / lenR };
    });
    const scaled = rows.some((r) => Math.abs(r.s - 1) > 0.012);
    const origin = Ar;
    const tf = rows.map((r) => scaled
      ? `translate(${f1(r.dx)}px,${f1(r.dy)}px) rotate(${f1(thR + r.d)}deg) scale(${(Math.round(r.s * 1000) / 1000)},1) rotate(${f1(-thR)}deg)`
      : `translate(${f1(r.dx)}px,${f1(r.dy)}px) rotate(${f1(r.d)}deg)`);
    return { origin, tf };
  }
  const Pr = resolvePt(R, el.at);
  let rotR = 0;
  if (el.rot) rotR = ang(resolvePt(R, el.rot[0]), resolvePt(R, el.rot[1]));
  let prev = null;
  const tf = samples.map((s) => {
    const P = resolvePt(s, el.at);
    let d = 0;
    if (el.rot) {
      d = norm180(ang(resolvePt(s, el.rot[0]), resolvePt(s, el.rot[1])) - rotR);
      if (prev !== null) while (d - prev > 180) d -= 360;
      if (prev !== null) while (prev - d > 180) d += 360;
      prev = d;
    }
    return `translate(${f1(P[0] - Pr[0])}px,${f1(P[1] - Pr[1])}px) rotate(${f1(d)}deg)`;
  });
  return { origin: Pr, tf };
}

const IDENTITY = /^translate\(0px,0px\) rotate\(0deg\)$/;

function keyframes(name, tf) {
  const parts = [];
  const n = tf.length - 1;
  for (let i = 0; i <= n; i++) {
    if (i > 0 && i < n && tf[i] === tf[i - 1] && tf[i] === tf[i + 1]) continue;
    const pct = Math.round((i / n) * 10000) / 100;
    parts.push(`${pct}%{transform:${tf[i]}}`);
  }
  return `@keyframes ${name}{${parts.join('')}}`;
}

function drawEl(el, R, anim) {
  const st = anim ? ` style="transform-origin:${f1(anim.origin[0])}px ${f1(anim.origin[1])}px;animation:${anim.name} ${DUR}s linear infinite"` : '';
  const cls = anim ? ' exa-a' : '';
  if (el.t === 'bone') {
    const a = resolvePt(R, el.a);
    const b = resolvePt(R, el.b);
    return `<line class="${el.cls}${cls}" x1="${f1(a[0])}" y1="${f1(a[1])}" x2="${f1(b[0])}" y2="${f1(b[1])}"${st}/>`;
  }
  if (el.t === 'head') {
    const c = R[el.at];
    return `<circle class="exa-head${cls}" cx="${f1(c[0])}" cy="${f1(c[1])}" r="${L.HR}"${st}/>`;
  }
  const P = resolvePt(R, el.at);
  const rot = el.rot ? ang(resolvePt(R, el.rot[0]), resolvePt(R, el.rot[1])) : 0;
  return `<g class="exa-o${cls}"${st}>${el.svg(P[0], P[1], rot)}</g>`;
}

const CACHE = new Map();

function compile(key, eq, { phase = null, animate = true } = {}) {
  const ckey = `${key}|${eq}|${phase === null ? '' : phase}|${animate ? 1 : 0}`;
  if (CACHE.has(ckey)) return CACHE.get(ckey);
  const spec = A[key](eq);
  const timeline = spec.cycle ? (t) => t : spec.timeline || defaultTimeline;
  const still = phase === null ? (spec.still ?? 1) : phase;
  const R = spec.pose(still);
  const samples = [];
  for (let i = 0; i <= STOPS; i++) samples.push(spec.pose(timeline(i / STOPS)));
  const list = elementList(spec, samples);
  const name = `exa-${key}-${eq}`;
  let css = '';
  let body = typeof spec.back === 'function' ? spec.back(R) : (spec.back || '');
  list.forEach((el, i) => {
    let anim = null;
    if (animate) {
      const tr = track(el, samples, R);
      if (!tr.tf.every((t) => IDENTITY.test(t))) {
        anim = { name: `${name}-${i}`, origin: tr.origin };
        css += keyframes(anim.name, tr.tf);
      }
    }
    body += drawEl(el, R, anim);
  });
  body += typeof spec.front === 'function' ? spec.front(R) : (spec.front || '');
  const out = { body, css, name, vb: spec.vb || `0 0 ${VB} ${VB}` };
  CACHE.set(ckey, out);
  return out;
}

// ───────────── Styles ─────────────

const BASE_CSS =
  '.exa-svg{display:block;overflow:visible}' +
  '.exa-svg .exa-a{transform-box:view-box}' +
  '.exa-svg .exa-fig{fill:none;stroke:var(--text);stroke-linecap:round;stroke-linejoin:round}' +
  '.exa-svg .exa-limb{stroke-width:4.2}' +
  '.exa-svg .exa-torso{stroke-width:6.2}' +
  '.exa-svg .exa-far{opacity:.38}' +
  '.exa-svg .exa-head{fill:var(--text);stroke:none}' +
  '.exa-svg .exa-eq{fill:none;stroke:var(--text-3);stroke-width:2.2;stroke-linecap:round;stroke-linejoin:round}' +
  '.exa-svg .exa-bar,.exa-svg .exa-grip{stroke-width:3}' +
  '.exa-svg .exa-lever{stroke-width:2.4}' +
  '.exa-svg .exa-crank{stroke-width:2.6}' +
  '.exa-svg .exa-eqf{fill:var(--text-3);stroke:none}' +
  '.exa-svg .exa-pad{fill:var(--text-3);stroke:none;opacity:.6}' +
  '.exa-svg .exa-cable{fill:none;stroke:var(--text-3);stroke-width:1.1;stroke-linecap:round}' +
  '.exa-svg .exa-band{fill:none;stroke:var(--text-2);stroke-width:2;stroke-linecap:round}' +
  '.exa-svg .exa-floor{stroke:var(--border-strong);stroke-width:1.2;stroke-linecap:round}' +
  '@media (prefers-reduced-motion:reduce){.exa-svg .exa-a{animation:none!important}}';

const injected = new Set();

function ensureStyle(name, css) {
  if (typeof document === 'undefined' || !document.head) return;
  let el = document.getElementById('exa-style');
  if (!el) {
    el = document.createElement('style');
    el.id = 'exa-style';
    el.textContent = BASE_CSS;
    document.head.appendChild(el);
    injected.clear();
  }
  if (!css || injected.has(name)) return;
  injected.add(name);
  el.appendChild(document.createTextNode(css));
}

function prefersReducedMotion() {
  try {
    return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch (e) {
    return false;
  }
}

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escAttr = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]);

function resolveExercise(exerciseOrId) {
  if (!exerciseOrId) return null;
  if (typeof exerciseOrId === 'string') return findExercise(exerciseOrId) || { id: exerciseOrId, name: '' };
  return exerciseOrId;
}

/**
 * Animierte Übungsdarstellung als SVG-String.
 * exerciseOrId: Übungs-ID, Bibliotheks-Übung oder eigene Übung ({ name, muscle, equipment, type }).
 * Optionen: size (px, quadratisch), animate (false → statisch), phase (0–1, statische Pose für Vorschauen),
 *           label (aria-label; Standard: Übungsname).
 */
export function exerciseAnimation(exerciseOrId, { size = 200, animate = true, phase = null, label = '' } = {}) {
  const ex = resolveExercise(exerciseOrId) || {};
  const motion = exerciseMotion(ex);
  const key = animationKey(motion.pattern, motion.anim, ex.equipment);
  const eq = eqKind(ex.equipment);
  const still = phase !== null && Number.isFinite(Number(phase)) ? clamp01(Number(phase)) : null;
  const moving = animate !== false && still === null && !prefersReducedMotion();
  const { body, css, name, vb } = compile(key, eq, { phase: still, animate: moving });
  ensureStyle(name, moving ? css : '');
  const px = Number(size) > 0 ? Math.round(Number(size)) : 200;
  const aria = label || (ex.name ? `${ex.name} – Bewegungsablauf` : 'Bewegungsablauf');
  return `<svg class="exa-svg" data-anim="${escAttr(key)}" viewBox="${vb}" width="${px}" height="${px}" role="img" aria-label="${escAttr(aria)}" focusable="false">${body}</svg>`;
}

export default exerciseAnimation;
