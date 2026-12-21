// Verlustfreie Text-Kompression für die Jahres-Archive in store.js (synchron, ohne Abhängigkeiten).
//   compress(text)   → String aus gültigen UTF-16-Zeichen (U+0020 … U+801F, nie Surrogate), 15 Bit pro Zeichen
//   decompress(text) → Originaltext | null (kein/defektes Archiv, Prüfsumme falsch)
// Verfahren: LZ77 (Wiederholungen als „Länge + Abstand“) mit adaptiver Bit-Kodierung. Bei Tagebuch-JSON
// etwa doppelt so dicht wie das bekannte LZ-String, weil lange Wiederholungen sofort gefunden werden.
// Aufbau: 1 Zeichen Formatkennung, danach 4 Byte Länge + 4 Byte Prüfsumme + Daten.

const FORMAT = 'A';
const CHAR_BASE = 32;
const MAX_BYTES = 256 * 1024 * 1024; // Schutz vor Unsinn in defekten Archiven

const MIN_MATCH = 4;
const MAX_MATCH = MIN_MATCH + 511;
const HASH_BITS = 16;
const MAX_CHAIN = 48;   // Suchtiefe: höher = dichter, aber langsamer
const GOOD_MATCH = 96;  // ab dieser Länge nicht weitersuchen

// ---------- Text ↔ Bytes (UTF-8, einzelne Surrogate bleiben als 3 Byte erhalten) ----------

function toBytes(text) {
  let out = new Uint8Array(text.length + (text.length >> 3) + 16);
  let n = 0;
  for (let i = 0; i < text.length; i++) {
    if (n + 3 > out.length) {
      const bigger = new Uint8Array(out.length * 2);
      bigger.set(out);
      out = bigger;
    }
    const c = text.charCodeAt(i);
    if (c < 0x80) {
      out[n++] = c;
    } else if (c < 0x800) {
      out[n++] = 0xc0 | (c >> 6);
      out[n++] = 0x80 | (c & 63);
    } else {
      out[n++] = 0xe0 | (c >> 12);
      out[n++] = 0x80 | ((c >> 6) & 63);
      out[n++] = 0x80 | (c & 63);
    }
  }
  return out.subarray(0, n);
}

function unitsToString(units, count) {
  const parts = [];
  for (let i = 0; i < count; i += 8192) {
    parts.push(String.fromCharCode.apply(null, units.subarray(i, Math.min(count, i + 8192))));
  }
  return parts.join('');
}

function fromBytes(bytes) {
  const units = new Uint16Array(bytes.length);
  let n = 0;
  for (let i = 0; i < bytes.length;) {
    const b = bytes[i++];
    if (b < 0x80) units[n++] = b;
    else if (b < 0xe0) units[n++] = ((b & 31) << 6) | (bytes[i++] & 63);
    else units[n++] = ((b & 15) << 12) | ((bytes[i++] & 63) << 6) | (bytes[i++] & 63);
  }
  return unitsToString(units, n);
}

function checksum(bytes) {
  let h = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i++) h = Math.imul(h ^ bytes[i], 0x01000193);
  return h >>> 0;
}

// ---------- Bytes ↔ 15-Bit-Zeichen ----------

function pack(bytes) {
  const units = new Uint16Array(Math.ceil((bytes.length * 8) / 15));
  let n = 0;
  let acc = 0;
  let bits = 0;
  for (let i = 0; i < bytes.length; i++) {
    acc = (acc << 8) | bytes[i];
    bits += 8;
    if (bits >= 15) {
      bits -= 15;
      units[n++] = (acc >> bits) + CHAR_BASE;
      acc &= (1 << bits) - 1;
    }
  }
  if (bits) units[n++] = (acc << (15 - bits)) + CHAR_BASE;
  return unitsToString(units, n);
}

function unpack(text, from) {
  const bytes = new Uint8Array(((text.length - from) * 15) >> 3);
  let n = 0;
  let acc = 0;
  let bits = 0;
  for (let i = from; i < text.length; i++) {
    const v = text.charCodeAt(i) - CHAR_BASE;
    if (v < 0 || v > 0x7fff) return null;
    acc = (acc << 15) | v;
    bits += 15;
    while (bits >= 8) {
      bits -= 8;
      bytes[n++] = (acc >> bits) & 255;
    }
    acc &= (1 << bits) - 1;
  }
  return bytes.subarray(0, n);
}

// ---------- Adaptive Bit-Kodierung (binärer arithmetischer Kodierer) ----------
// p[i] = geschätzte Wahrscheinlichkeit für eine 1 (16 Bit), passt sich nach jedem Bit an.

function split(lo, hi, prob) {
  const range = hi - lo;
  const p = (prob >>> 4) || 1;
  return lo + (range >>> 12) * p + (((range & 4095) * p) >>> 12);
}

function createEncoder() {
  let out = new Uint8Array(65536);
  let n = 0;
  let lo = 0;
  let hi = 0xffffffff;
  function put(b) {
    if (n === out.length) {
      const bigger = new Uint8Array(out.length * 2);
      bigger.set(out);
      out = bigger;
    }
    out[n++] = b;
  }
  return {
    bit(p, i, bit) {
      const mid = split(lo, hi, p[i]);
      if (bit) { hi = mid; p[i] += (65535 - p[i]) >> RATE; } else { lo = mid + 1; p[i] -= p[i] >> RATE; }
      while (((lo ^ hi) >>> 24) === 0) {
        put(hi >>> 24);
        lo = (lo << 8) >>> 0;
        hi = ((hi << 8) | 255) >>> 0;
      }
    },
    finish() {
      for (let s = 24; s >= 0; s -= 8) put((lo >>> s) & 255);
      return out.subarray(0, n);
    }
  };
}

/** tree() liest gleich mehrere Bits mit lokalen Variablen – der Dekodierer läuft bei jedem App-Start. */
function createDecoder(bytes, start) {
  let pos = start;
  let lo = 0;
  let hi = -1; // 0xffffffff als Int32; lo/hi/x werden vorzeichenlos (>>> 0) verglichen
  let x = 0;
  for (let i = 0; i < 4; i++) x = (x << 8) | bytes[pos++];

  function tree(p, base, width) {
    let l = lo;
    let h = hi;
    let v = x;
    let node = 1;
    for (let b = 0; b < width; b++) {
      const i = base + node;
      const prob = p[i];
      const range = (h - l) >>> 0;
      const q = (prob >>> 4) || 1;
      const mid = (l + (range >>> 12) * q + (((range & 4095) * q) >>> 12)) | 0;
      if ((v >>> 0) <= (mid >>> 0)) {
        h = mid;
        p[i] = prob + ((65535 - prob) >> RATE);
        node = (node << 1) | 1;
      } else {
        l = (mid + 1) | 0;
        p[i] = prob - (prob >> RATE);
        node <<= 1;
      }
      while (((l ^ h) & 0xff000000) === 0) {
        l <<= 8;
        h = (h << 8) | 255;
        v = (v << 8) | (pos < bytes.length ? bytes[pos++] : 0);
      }
    }
    lo = l;
    hi = h;
    x = v;
    return node - (1 << width);
  }
  return { tree, bit: (p, i) => tree(p, i - 1, 1) };
}

const RATE = 4;

/** Wahrscheinlichkeits-Tabellen; Kodierer und Dekodierer starten identisch. */
function createModel() {
  const table = (size) => new Uint16Array(size).fill(32768);
  return {
    isMatch: table(3 * 256),    // Kontext: letzter Schritt × voriges Byte
    isRep: table(3),            // gleicher Abstand wie zuletzt?
    literal: table(256 * 256),  // Kontext: voriges Byte
    length: table(2 * 512),
    slot: table(4 * 64),        // Größenordnung des Abstands
    extra: table(32 * 32)       // obere Zusatzbits des Abstands
  };
}

/** Zahl mit `width` Bits als Binärbaum kodieren (häufige Werte werden billig). */
function putTree(enc, probs, base, width, value) {
  let node = 1;
  for (let b = width - 1; b >= 0; b--) {
    const bit = (value >> b) & 1;
    enc.bit(probs, base + node, bit);
    node = (node << 1) | bit;
  }
}

const EVEN = new Uint16Array(1);
function putRaw(enc, width, value) {
  for (let b = width - 1; b >= 0; b--) { EVEN[0] = 32768; enc.bit(EVEN, 0, (value >>> b) & 1); }
}
function getRaw(dec, width) {
  let v = 0;
  for (let b = 0; b < width; b++) { EVEN[0] = 32768; v = (v << 1) | dec.bit(EVEN, 0); }
  return v;
}

// Abstand = 2^slot + Zusatzbits; die obersten 5 Zusatzbits werden gelernt, der Rest roh geschrieben.
function putDistance(enc, m, lengthClass, dist) {
  const slot = 31 - Math.clz32(dist);
  putTree(enc, m.slot, lengthClass * 64, 5, slot);
  const rest = dist - (1 << slot);
  const top = Math.min(4, slot);
  if (top) putTree(enc, m.extra, slot * 32, top, rest >> (slot - top));
  if (slot > top) putRaw(enc, slot - top, rest & ((1 << (slot - top)) - 1));
}

function getDistance(dec, m, lengthClass) {
  const slot = dec.tree(m.slot, lengthClass * 64, 5);
  const top = Math.min(4, slot);
  let rest = top ? dec.tree(m.extra, slot * 32, top) : 0;
  if (slot > top) rest = (rest << (slot - top)) | getRaw(dec, slot - top);
  return (1 << slot) + rest;
}

const lengthClassOf = (len) => (len < 6 ? 0 : len < 10 ? 1 : len < 20 ? 2 : 3);

// ---------- LZ77 ----------

function encode(src) {
  const enc = createEncoder();
  const m = createModel();
  const n = src.length;
  const head = new Int32Array(1 << HASH_BITS).fill(-1);
  const prev = new Int32Array(n);
  let hashed = 0;
  let foundDist = 0;

  const hashAt = (i) => Math.imul(src[i] | (src[i + 1] << 8) | (src[i + 2] << 16) | (src[i + 3] << 24), 0x9e3779b1) >>> (32 - HASH_BITS);
  const insertUpTo = (end) => {
    const last = Math.min(end, n - 3);
    for (; hashed < last; hashed++) {
      const h = hashAt(hashed);
      prev[hashed] = head[h];
      head[h] = hashed;
    }
  };
  const matchLength = (a, b) => {
    const max = Math.min(MAX_MATCH, n - b);
    let l = 0;
    while (l < max && src[a + l] === src[b + l]) l++;
    return l;
  };
  /** Längste Wiederholung ab i; Abstand steht danach in foundDist. */
  const search = (i) => {
    insertUpTo(i);
    if (i + MIN_MATCH > n) return 0;
    let best = 0;
    let chain = MAX_CHAIN;
    for (let c = head[hashAt(i)]; c >= 0 && chain > 0; c = prev[c], chain--) {
      if (best && src[c + best] !== src[i + best]) continue;
      const l = matchLength(c, i);
      if (l > best) {
        best = l;
        foundDist = i - c;
        if (l >= GOOD_MATCH || i + l >= n) break;
      }
    }
    return best >= MIN_MATCH ? best : 0;
  };

  let i = 0;
  let last = 0;      // 0 = Zeichen, 1 = Wiederholung, 2 = Wiederholung mit gleichem Abstand
  let repDist = 1;
  let len = 0;       // vorausberechneter Treffer an Position i
  let dist = 0;
  let known = false;
  while (i < n) {
    if (!known) { len = search(i); dist = foundDist; }
    known = false;
    const before = i ? src[i - 1] : 0;
    const repLen = i >= repDist ? matchLength(i - repDist, i) : 0;
    const useRep = repLen >= MIN_MATCH && repLen + 3 >= len;
    if (!useRep && len) {
      // Ein Zeichen warten, wenn direkt danach ein deutlich längerer Treffer kommt.
      if (len < GOOD_MATCH && i + 1 < n) {
        const nextLen = search(i + 1);
        if (nextLen > len) {
          enc.bit(m.isMatch, last * 256 + before, 0);
          putTree(enc, m.literal, before * 256, 8, src[i]);
          last = 0;
          i++;
          len = nextLen;
          dist = foundDist;
          known = true;
          continue;
        }
      }
    }
    if (useRep || len) {
      const l = useRep ? repLen : len;
      enc.bit(m.isMatch, last * 256 + before, 1);
      enc.bit(m.isRep, last, useRep ? 1 : 0);
      putTree(enc, m.length, useRep ? 512 : 0, 9, l - MIN_MATCH);
      if (!useRep) {
        putDistance(enc, m, lengthClassOf(l), dist);
        repDist = dist;
      }
      last = useRep ? 2 : 1;
      i += l;
    } else {
      enc.bit(m.isMatch, last * 256 + before, 0);
      putTree(enc, m.literal, before * 256, 8, src[i]);
      last = 0;
      i++;
    }
  }
  return enc.finish();
}

function decode(bytes, start, n) {
  const dec = createDecoder(bytes, start);
  const m = createModel();
  const out = new Uint8Array(n);
  let i = 0;
  let last = 0;
  let dist = 1;
  while (i < n) {
    const before = i ? out[i - 1] : 0;
    if (!dec.bit(m.isMatch, last * 256 + before)) {
      out[i++] = dec.tree(m.literal, before * 256, 8);
      last = 0;
      continue;
    }
    const rep = dec.bit(m.isRep, last);
    const len = dec.tree(m.length, rep ? 512 : 0, 9) + MIN_MATCH;
    if (!rep) dist = getDistance(dec, m, lengthClassOf(len));
    if (dist > i || dist < 1 || i + len > n) return null;
    for (let k = 0; k < len; k++, i++) out[i] = out[i - dist];
    last = rep ? 2 : 1;
  }
  return out;
}

// ---------- öffentlich ----------

export function compress(text) {
  const src = toBytes(String(text));
  const body = encode(src);
  const all = new Uint8Array(8 + body.length);
  const view = new DataView(all.buffer);
  view.setUint32(0, src.length);
  view.setUint32(4, checksum(src));
  all.set(body, 8);
  return FORMAT + pack(all);
}

export function decompress(packed) {
  if (typeof packed !== 'string' || packed[0] !== FORMAT) return null;
  try {
    const all = unpack(packed, 1);
    if (!all || all.length < 8) return null;
    const view = new DataView(all.buffer, all.byteOffset, all.length);
    const n = view.getUint32(0);
    if (n > MAX_BYTES) return null;
    const src = decode(all, 8, n);
    return src && checksum(src) === view.getUint32(4) ? fromBytes(src) : null;
  } catch (e) {
    return null;
  }
}
