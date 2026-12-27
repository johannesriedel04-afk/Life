// Liest den Text aus einem PDF (z. B. digitaler Kassenbon) – komplett auf dem Gerät, ohne Netz und ohne Bibliothek.
//   extractPdfText(ArrayBuffer | Uint8Array) → Promise<string>  (eine Zeile pro Druckzeile, von oben nach unten)
//   extractPdfRows(…) → Zeilen mit Positionen, für Tabellen (Kontoumsätze)
// Fehler tragen einen code: 'nopdf' | 'encrypted' | 'notext' | 'unsupported'.
// Umfang: Objekte und Objekt-Streams, Flate/ASCII85/ASCIIHex, ToUnicode-Tabellen, WinAnsi/MacRoman + Differences,
// Zeichenbreiten für Wort- und Spaltenabstände, Form-XObjects. Reine Bild-PDFs enthalten keinen Text → 'notext'.

const MAX_DEPTH = 8;

function fail(code, message) {
  const e = new Error(message);
  e.code = code;
  return e;
}

// ---------- Objekte lesen ----------

class Name { constructor(n) { this.n = n; } }
class Ref { constructor(id) { this.id = id; } }
class Op { constructor(op) { this.op = op; } }
class Stream { constructor(dict, bytes) { this.dict = dict; this.bytes = bytes; } }
const END = new Op('');

const isSpace = (c) => c === 32 || c === 10 || c === 13 || c === 9 || c === 12 || c === 0;
const isDelim = (c) => c === 40 || c === 41 || c === 60 || c === 62 || c === 91 || c === 93 || c === 123 || c === 125 || c === 47 || c === 37;

function latin1(bytes, from = 0, to = bytes.length) {
  let s = '';
  for (let i = from; i < to; i += 8192) s += String.fromCharCode.apply(null, bytes.subarray(i, Math.min(to, i + 8192)));
  return s;
}

/** Zerlegt PDF-Syntax. Strings werden zu Uint8Array-ähnlichen Zahlen-Arrays mit str = true. */
class Lexer {
  constructor(bytes, pos = 0) { this.b = bytes; this.p = pos; }

  skip() {
    const b = this.b;
    while (this.p < b.length) {
      if (isSpace(b[this.p])) this.p++;
      else if (b[this.p] === 37) { while (this.p < b.length && b[this.p] !== 10 && b[this.p] !== 13) this.p++; }
      else break;
    }
  }

  word() {
    const start = this.p;
    while (this.p < this.b.length && !isSpace(this.b[this.p]) && !isDelim(this.b[this.p])) this.p++;
    return latin1(this.b, start, this.p);
  }

  next(refs = true, depth = 0) {
    this.skip();
    const b = this.b;
    if (this.p >= b.length) return END;
    const c = b[this.p];
    if (c === 47) {
      this.p++;
      return new Name(this.word().replace(/#([0-9a-f]{2})/gi, (m, h) => String.fromCharCode(parseInt(h, 16))));
    }
    if (c === 40) return this.literal();
    if (c === 60 && b[this.p + 1] === 60) {
      this.p += 2;
      const dict = {};
      while (depth < 60) {
        const k = this.next(refs, depth + 1);
        if (!(k instanceof Name)) { if (k === END || (k instanceof Op && k.op === '>>')) break; continue; }
        const v = this.next(refs, depth + 1);
        if (v === END || (v instanceof Op && v.op === '>>')) break;
        dict[k.n] = v;
      }
      return dict;
    }
    if (c === 60) return this.hex();
    if (c === 62 && b[this.p + 1] === 62) { this.p += 2; return new Op('>>'); }
    if (c === 91) {
      this.p++;
      const arr = [];
      while (depth < 60) {
        const v = this.next(refs, depth + 1);
        if (v === END || (v instanceof Op && v.op === ']')) break;
        arr.push(v);
      }
      return arr;
    }
    if (isDelim(c)) { this.p++; return new Op(String.fromCharCode(c)); }
    const w = this.word();
    if (/^[+-]?(\d+\.?\d*|\.\d+)/.test(w)) {
      if (refs && /^\d+$/.test(w)) {
        const m = /^[\s\0]+\d+[\s\0]+R(?![A-Za-z0-9])/.exec(latin1(b, this.p, Math.min(b.length, this.p + 24)));
        if (m) { this.p += m[0].length; return new Ref(Number(w)); }
      }
      return parseFloat(w);
    }
    if (w === 'true') return true;
    if (w === 'false') return false;
    if (w === 'null') return null;
    return new Op(w);
  }

  literal() {
    const b = this.b;
    const out = [];
    let depth = 1;
    this.p++;
    while (this.p < b.length) {
      let c = b[this.p++];
      if (c === 40) depth++;
      else if (c === 41) { if (--depth === 0) break; }
      else if (c === 92) {
        c = b[this.p++];
        const esc = { 110: 10, 114: 13, 116: 9, 98: 8, 102: 12 }[c];
        if (esc !== undefined) { out.push(esc); continue; }
        if (c >= 48 && c <= 55) {
          let v = c - 48;
          for (let i = 0; i < 2 && b[this.p] >= 48 && b[this.p] <= 55; i++) v = v * 8 + b[this.p++] - 48;
          out.push(v & 255);
          continue;
        }
        if (c === 13) { if (b[this.p] === 10) this.p++; continue; }
        if (c === 10) continue;
      }
      out.push(c);
    }
    out.str = true;
    return out;
  }

  hex() {
    let h = '';
    this.p++;
    while (this.p < this.b.length && this.b[this.p] !== 62) h += String.fromCharCode(this.b[this.p++]);
    this.p++;
    h = h.replace(/[^0-9a-f]/gi, '');
    if (h.length % 2) h += '0';
    const out = [];
    for (let i = 0; i < h.length; i += 2) out.push(parseInt(h.substr(i, 2), 16));
    out.str = true;
    return out;
  }
}

// ---------- Filter ----------

/** zlib entpacken; bricht der Datenstrom am Ende ab, zählt, was bis dahin gelesen wurde. */
async function inflate(bytes) {
  if (typeof DecompressionStream !== 'function') throw fail('unsupported', 'Dieses Gerät kann das PDF nicht entpacken.');
  const run = async (format, data) => {
    const ds = new DecompressionStream(format);
    const writer = ds.writable.getWriter();
    writer.write(data).catch(() => {});
    writer.close().catch(() => {});
    const reader = ds.readable.getReader();
    const chunks = [];
    let size = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        size += value.length;
      }
    } catch (e) { /* abgeschnitten oder Müll am Ende: Gelesenes behalten */ }
    const out = new Uint8Array(size);
    let o = 0;
    chunks.forEach((c) => { out.set(c, o); o += c.length; });
    return out;
  };
  const out = await run('deflate', bytes);
  return out.length ? out : run('deflate-raw', bytes.subarray(2));
}

function ascii85(bytes) {
  const out = [];
  let group = [];
  for (let i = 0; i < bytes.length; i++) {
    const c = bytes[i];
    if (c === 126) break;
    if (c === 122 && !group.length) { out.push(0, 0, 0, 0); continue; }
    if (c < 33 || c > 117) continue;
    group.push(c - 33);
    if (group.length === 5) {
      const v = group.reduce((a, x) => a * 85 + x, 0);
      out.push((v / 16777216) & 255, (v >> 16) & 255, (v >> 8) & 255, v & 255);
      group = [];
    }
  }
  if (group.length > 1) {
    const n = group.length - 1;
    while (group.length < 5) group.push(84);
    const v = group.reduce((a, x) => a * 85 + x, 0);
    out.push(...[(v / 16777216) & 255, (v >> 16) & 255, (v >> 8) & 255, v & 255].slice(0, n));
  }
  return Uint8Array.from(out);
}

/** PNG-Prädiktoren (bei Objekt-Streams möglich). */
function unpredict(data, parms) {
  const predictor = Number(parms.Predictor) || 1;
  if (predictor < 10) return data;
  const bpp = Math.max(1, Math.ceil(((Number(parms.Colors) || 1) * (Number(parms.BitsPerComponent) || 8)) / 8));
  const row = Math.ceil(((Number(parms.Columns) || 1) * (Number(parms.Colors) || 1) * (Number(parms.BitsPerComponent) || 8)) / 8);
  const rows = Math.floor(data.length / (row + 1));
  const out = new Uint8Array(rows * row);
  for (let r = 0; r < rows; r++) {
    const type = data[r * (row + 1)];
    for (let i = 0; i < row; i++) {
      const raw = data[r * (row + 1) + 1 + i];
      const a = i >= bpp ? out[r * row + i - bpp] : 0;
      const b = r ? out[(r - 1) * row + i] : 0;
      const c = r && i >= bpp ? out[(r - 1) * row + i - bpp] : 0;
      let add = 0;
      if (type === 1) add = a;
      else if (type === 2) add = b;
      else if (type === 3) add = (a + b) >> 1;
      else if (type === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        add = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      out[r * row + i] = (raw + add) & 255;
    }
  }
  return out;
}

// ---------- Dokument ----------

class Doc {
  constructor(bytes) {
    this.bytes = bytes;
    this.objects = new Map();
    this.fonts = new Map();
  }

  get(v) {
    let guard = 0;
    while (v instanceof Ref && guard++ < 20) v = this.objects.get(v.id);
    return v === undefined ? null : v;
  }

  dict(v) {
    const x = this.get(v);
    if (x instanceof Stream) return x.dict;
    return x && typeof x === 'object' && !Array.isArray(x) && !(x instanceof Name) && !(x instanceof Op) ? x : {};
  }

  /** Liest alle „n g obj“ der Reihe nach – unabhängig von der Querverweis-Tabelle, spätere Fassungen gewinnen. */
  scan() {
    const b = this.bytes;
    const text = latin1(b);
    const re = /(?:^|[^\d])(\d{1,9})[\s\0]+\d{1,5}[\s\0]+obj(?![A-Za-z])/g;
    let m;
    while ((m = re.exec(text))) {
      const id = Number(m[1]);
      const lx = new Lexer(b, m.index + m[0].length);
      const value = lx.next();
      lx.skip();
      if (text.startsWith('stream', lx.p) && value && typeof value === 'object') {
        let start = lx.p + 6;
        if (b[start] === 13) start++;
        if (b[start] === 10) start++;
        const len = typeof value.Length === 'number' ? value.Length : -1;
        let end = start + len;
        if (len < 0 || !/^\s*endstream/.test(text.substr(end, 20))) end = text.indexOf('endstream', start);
        if (end < 0) end = b.length;
        this.objects.set(id, new Stream(value, b.subarray(start, end)));
        re.lastIndex = end;
      } else {
        if (value !== END) this.objects.set(id, value);
        re.lastIndex = Math.max(re.lastIndex, lx.p);
      }
    }
    return text;
  }

  async data(stream) {
    if (stream.plain) return stream.plain;
    const list = (v) => { const x = this.get(v); return Array.isArray(x) ? x.map((i) => this.get(i)) : x ? [x] : []; };
    const filters = list(stream.dict.Filter || stream.dict.F);
    const parms = list(stream.dict.DecodeParms || stream.dict.DP);
    let data = stream.bytes;
    for (let i = 0; i < filters.length; i++) {
      const f = filters[i] instanceof Name ? filters[i].n : '';
      if (f === 'FlateDecode' || f === 'Fl') data = unpredict(await inflate(data), this.dict(parms[i]));
      else if (f === 'ASCII85Decode' || f === 'A85') data = ascii85(data);
      else if (f === 'ASCIIHexDecode' || f === 'AHx') data = Uint8Array.from(new Lexer(Uint8Array.from([60, ...data])).hex());
      else return new Uint8Array(0); // Bilddaten o. Ä.
    }
    stream.plain = data;
    return data;
  }

  async expandObjectStreams() {
    for (const s of Array.from(this.objects.values())) {
      if (!(s instanceof Stream) || !(s.dict.Type instanceof Name) || s.dict.Type.n !== 'ObjStm') continue;
      const data = await this.data(s);
      const first = Number(this.get(s.dict.First)) || 0;
      const count = Number(this.get(s.dict.N)) || 0;
      const head = new Lexer(data);
      for (let i = 0; i < count; i++) {
        const id = head.next(false);
        const off = head.next(false);
        if (typeof id !== 'number' || typeof off !== 'number') break;
        const value = new Lexer(data, first + off).next();
        if (value !== END && !this.objects.has(id)) this.objects.set(id, value);
      }
    }
  }

  /** Seiten in Lesereihenfolge; Resources werden vererbt. */
  pages() {
    const out = [];
    const seen = new Set();
    const typeOf = (d) => (d.Type instanceof Name ? d.Type.n : '');
    const walk = (node, inherited) => {
      const d = this.dict(node);
      if (seen.has(d) || out.length > 200) return;
      seen.add(d);
      const res = d.Resources || inherited;
      const kids = this.get(d.Kids);
      if (Array.isArray(kids)) kids.forEach((k) => walk(k, res));
      else if (d.Contents) out.push({ dict: d, resources: res });
    };
    const all = Array.from(this.objects.values()).map((o) => this.dict(o));
    all.filter((d) => typeOf(d) === 'Catalog').slice(-1).forEach((c) => walk(c.Pages, null));
    if (!out.length) all.filter((d) => typeOf(d) === 'Page').forEach((p) => walk(p, null));
    return out;
  }

  async font(ref) {
    const d = this.dict(ref);
    if (!this.fonts.has(d)) this.fonts.set(d, await buildFont(this, d));
    return this.fonts.get(d);
  }
}

// ---------- Schriften ----------

const WIN_HIGH = '€\u0000‚ƒ„…†‡ˆ‰Š‹Œ\u0000Ž\u0000\u0000‘’“”•–—˜™š›œ\u0000žŸ';
const MAC_HIGH = 'ÄÅÇÉÑÖÜáàâäãåçéèêëíìîïñóòôöõúùûü†°¢£§•¶ß®©™´¨≠ÆØ∞±≤≥¥µ∂∑∏π∫ªºΩæø¿¡¬√ƒ≈∆«»…\u00a0ÀÃÕŒœ–—“”‘’÷◊ÿŸ⁄€‹›ﬁﬂ‡·‚„‰ÂÊÁËÈÍÎÏÌÓÔ\u0000ÒÚÛÙıˆ˜¯˘˙˚¸˝˛ˇ';
const GLYPHS = {
  space: ' ', exclam: '!', quotedbl: '"', numbersign: '#', dollar: '$', percent: '%', ampersand: '&', quotesingle: "'",
  parenleft: '(', parenright: ')', asterisk: '*', plus: '+', comma: ',', hyphen: '-', minus: '-', period: '.', slash: '/',
  zero: '0', one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9',
  colon: ':', semicolon: ';', less: '<', equal: '=', greater: '>', question: '?', at: '@', underscore: '_', bar: '|',
  bracketleft: '[', bracketright: ']', backslash: '\\', Euro: '€', euro: '€', section: '§', degree: '°', bullet: '•',
  endash: '–', emdash: '—', multiply: '×', nbspace: ' ', Adieresis: 'Ä', Odieresis: 'Ö', Udieresis: 'Ü', adieresis: 'ä',
  odieresis: 'ö', udieresis: 'ü', germandbls: 'ß', eacute: 'é', egrave: 'è', ecircumflex: 'ê', agrave: 'à', aacute: 'á',
  acircumflex: 'â', ccedilla: 'ç', ntilde: 'ñ', oacute: 'ó', ocircumflex: 'ô', Eacute: 'É', icircumflex: 'î', ucircumflex: 'û'
};

function glyphChar(name) {
  if (GLYPHS[name]) return GLYPHS[name];
  if (/^[A-Za-z]$/.test(name)) return name;
  const u = /^(?:uni|u)([0-9A-Fa-f]{4,6})/.exec(name);
  if (u) return String.fromCodePoint(Math.min(parseInt(u[1], 16), 0x10ffff));
  return '';
}

function baseChar(code, mac) {
  if (code < 32) return '';
  if (code < 128) return String.fromCharCode(code);
  if (mac) return (MAC_HIGH[code - 128] || '').replace('\u0000', '');
  if (code < 160) return (WIN_HIGH[code - 128] || '').replace('\u0000', '');
  return String.fromCharCode(code);
}

const codeOf = (bytes) => bytes.reduce((a, x) => a * 256 + x, 0);

function utf16(bytes) {
  let s = '';
  for (let i = 0; i + 1 < bytes.length; i += 2) s += String.fromCharCode(bytes[i] * 256 + bytes[i + 1]);
  return bytes.length === 1 ? String.fromCharCode(bytes[0]) : s;
}

/** ToUnicode-Tabelle → { map: Map(Code → Text), len: Bytes pro Zeichen } */
function parseCMap(data) {
  const lx = new Lexer(data);
  const map = new Map();
  let len = 0;
  let stack = [];
  for (let t = lx.next(false); t !== END; t = lx.next(false)) {
    if (!(t instanceof Op)) { stack.push(t); continue; }
    if (t.op === 'endcodespacerange') stack.filter((x) => x && x.str).forEach((x) => { len = Math.max(len, x.length); });
    else if (t.op === 'endbfchar') {
      for (let i = 0; i + 1 < stack.length; i += 2) if (stack[i].str && stack[i + 1].str) map.set(codeOf(stack[i]), utf16(stack[i + 1]));
    } else if (t.op === 'endbfrange') {
      for (let i = 0; i + 2 < stack.length; i += 3) {
        const [lo, hi, dst] = [stack[i], stack[i + 1], stack[i + 2]];
        if (!lo.str || !hi.str || !dst) continue;
        const from = codeOf(lo);
        const to = Math.min(codeOf(hi), from + 65535);
        for (let c = from; c <= to; c++) {
          if (!dst.str) { if (dst[c - from] && dst[c - from].str) map.set(c, utf16(dst[c - from])); continue; }
          const base = utf16(dst);
          map.set(c, base.slice(0, -1) + String.fromCharCode(base.charCodeAt(base.length - 1) + c - from));
        }
      }
    }
    stack = [];
  }
  return { map, len };
}

async function buildFont(doc, d) {
  const composite = d.Subtype instanceof Name && d.Subtype.n === 'Type0';
  const uni = doc.get(d.ToUnicode);
  const cmap = uni instanceof Stream ? parseCMap(await doc.data(uni)) : { map: new Map(), len: 0 };
  const widths = new Map();
  let fallback = 500;
  let scale = 0.001;
  if (composite) {
    const desc = doc.dict((doc.get(d.DescendantFonts) || [])[0]);
    fallback = Number(doc.get(desc.DW));
    if (!Number.isFinite(fallback) || desc.DW === undefined) fallback = 1000;
    const w = doc.get(desc.W) || [];
    for (let i = 0; i < w.length;) {
      const from = Number(doc.get(w[i]));
      const second = doc.get(w[i + 1]);
      if (Array.isArray(second)) { second.forEach((x, k) => widths.set(from + k, Number(doc.get(x)))); i += 2; }
      else {
        for (let c = from; c <= Math.min(Number(second), from + 65535); c++) widths.set(c, Number(doc.get(w[i + 2])));
        i += 3;
      }
    }
  } else {
    const first = Number(doc.get(d.FirstChar)) || 0;
    (doc.get(d.Widths) || []).forEach((x, i) => widths.set(first + i, Number(doc.get(x))));
    const base = d.BaseFont instanceof Name ? d.BaseFont.n : '';
    if (!widths.size) fallback = /courier|mono/i.test(base) ? 600 : 520;
    if (d.Subtype instanceof Name && d.Subtype.n === 'Type3') scale = Math.abs(Number((doc.get(d.FontMatrix) || [])[0])) || 0.001;
  }
  const enc = doc.get(d.Encoding);
  const encName = enc instanceof Name ? enc.n : enc && enc.BaseEncoding instanceof Name ? enc.BaseEncoding.n : '';
  const diff = new Map();
  if (enc && !(enc instanceof Name) && !composite) {
    let code = 0;
    (doc.get(enc.Differences) || []).forEach((x) => {
      if (typeof x === 'number') code = x;
      else if (x instanceof Name) diff.set(code++, glyphChar(x.n));
    });
  }
  const step = composite ? (cmap.len === 1 ? 1 : 2) : 1;
  return {
    step,
    width: (c) => { const w = widths.get(c); return (Number.isFinite(w) ? w : fallback) * scale; },
    char: (c) => {
      if (cmap.map.has(c)) return cmap.map.get(c);
      if (composite) return cmap.map.size ? '' : (c >= 32 ? String.fromCharCode(c) : '');
      return diff.has(c) ? diff.get(c) : baseChar(c, encName === 'MacRomanEncoding');
    }
  };
}

// ---------- Seiteninhalt ----------

const mul = (a, b) => [
  a[0] * b[0] + a[1] * b[2], a[0] * b[1] + a[1] * b[3],
  a[2] * b[0] + a[3] * b[2], a[2] * b[1] + a[3] * b[3],
  a[4] * b[0] + a[5] * b[2] + b[4], a[4] * b[1] + a[5] * b[3] + b[5]
];

/** Sammelt Textstücke { x, y, end, size, text } in Seitenkoordinaten. */
async function readContent(doc, data, resources, ctm0, runs, depth = 0) {
  const res = doc.dict(resources);
  const fonts = doc.dict(res.Font);
  const xobjects = doc.dict(res.XObject);
  const lx = new Lexer(data);
  const gs0 = { ctm: ctm0, font: null, size: 1, tc: 0, tw: 0, tz: 1, tl: 0, rise: 0 };
  let gs = gs0;
  const saved = [];
  let tm = [1, 0, 0, 1, 0, 0];
  let lm = tm;
  let args = [];
  const num = (i) => Number(args[i]) || 0;
  const newline = (x, y) => { lm = mul([1, 0, 0, 1, x, y], lm); tm = lm; };
  const show = (str) => {
    if (!str || !str.str || !gs.font) return;
    const start = mul([gs.size * gs.tz, 0, 0, gs.size, 0, gs.rise], mul(tm, gs.ctm));
    let text = '';
    let width = 0;
    const flush = () => {
      if (!text.trim()) return;
      const e = mul([1, 0, 0, 1, width, 0], mul(tm, gs.ctm));
      runs.push({ x: start[4], y: start[5], end: e[4], size: Math.hypot(start[2], start[3]) || 1, text });
    };
    for (let i = 0; i < str.length; i += gs.font.step) {
      const code = gs.font.step === 2 ? str[i] * 256 + (str[i + 1] || 0) : str[i];
      text += gs.font.char(code);
      width += (gs.font.width(code) * gs.size + gs.tc + (gs.font.step === 1 && code === 32 ? gs.tw : 0)) * gs.tz;
    }
    flush();
    tm = mul([1, 0, 0, 1, width, 0], tm);
  };

  for (let t = lx.next(false); t !== END; t = lx.next(false)) {
    if (!(t instanceof Op)) { args.push(t); if (args.length > 400) args = []; continue; }
    switch (t.op) {
      case 'q': saved.push(gs); gs = { ...gs }; break;
      case 'Q': gs = saved.pop() || gs; break;
      case 'cm': gs = { ...gs, ctm: mul(args.slice(-6).map(Number), gs.ctm) }; break;
      case 'BT': tm = [1, 0, 0, 1, 0, 0]; lm = tm; break;
      case 'Tf': {
        const name = args[args.length - 2];
        gs = { ...gs, size: num(args.length - 1), font: name instanceof Name && fonts[name.n] ? await doc.font(fonts[name.n]) : null };
        break;
      }
      case 'Tc': gs = { ...gs, tc: num(0) }; break;
      case 'Tw': gs = { ...gs, tw: num(0) }; break;
      case 'Tz': gs = { ...gs, tz: num(0) / 100 || 1 }; break;
      case 'TL': gs = { ...gs, tl: num(0) }; break;
      case 'Ts': gs = { ...gs, rise: num(0) }; break;
      case 'Td': newline(num(0), num(1)); break;
      case 'TD': gs = { ...gs, tl: -num(1) }; newline(num(0), num(1)); break;
      case 'Tm': lm = args.slice(-6).map(Number); tm = lm; break;
      case 'T*': newline(0, -gs.tl); break;
      case 'Tj': show(args[0]); break;
      case "'": newline(0, -gs.tl); show(args[0]); break;
      case '"': gs = { ...gs, tw: num(0), tc: num(1) }; newline(0, -gs.tl); show(args[2]); break;
      case 'TJ':
        (Array.isArray(args[0]) ? args[0] : []).forEach((x) => {
          if (typeof x === 'number') tm = mul([1, 0, 0, 1, (-x / 1000) * gs.size * gs.tz, 0], tm);
          else show(x);
        });
        break;
      case 'Do': {
        const x = args[0] instanceof Name ? doc.get(xobjects[args[0].n]) : null;
        if (x instanceof Stream && x.dict.Subtype instanceof Name && x.dict.Subtype.n === 'Form' && depth < MAX_DEPTH) {
          const m = doc.get(x.dict.Matrix);
          const ctm = Array.isArray(m) && m.length === 6 ? mul(m.map((v) => Number(doc.get(v))), gs.ctm) : gs.ctm;
          await readContent(doc, await doc.data(x), x.dict.Resources || resources, ctm, runs, depth + 1);
        }
        break;
      }
      case 'ID': {   // eingebettetes Bild überspringen
        let p = lx.p;
        while (p < data.length && !(data[p] === 69 && data[p + 1] === 73 && isSpace(data[p - 1]) && (p + 2 >= data.length || isSpace(data[p + 2])))) p++;
        lx.p = p + 2;
        break;
      }
      default: break;
    }
    args = [];
  }
}

/** Textstücke gleicher Höhe → Zeilen { y, size, runs } von oben nach unten. */
function toRows(runs) {
  const rows = [];
  runs.slice().sort((a, b) => b.y - a.y || a.x - b.x).forEach((r) => {
    const row = rows[rows.length - 1];
    if (row && Math.abs(row.y - r.y) <= Math.min(row.size, r.size) * 0.45) row.runs.push(r);
    else rows.push({ y: r.y, size: r.size, runs: [r] });
  });
  return rows;
}

/** Textstücke → Zeilen: gleiche Höhe gehört zusammen, Lücken werden zu Leerzeichen. */
function toLines(runs) {
  return toRows(runs).map((row) => {
    let line = '';
    let end = null;
    let last = null;
    row.runs.sort((a, b) => a.x - b.x).forEach((r) => {
      if (last && last.text === r.text && Math.abs(last.x - r.x) < r.size * 0.1) return; // Fettdruck durch doppeltes Zeichnen
      if (end !== null) {
        const gap = r.x - end;
        if (gap > r.size * 1.2) line += '   ';
        else if (gap > r.size * 0.18 && !/\s$/.test(line)) line += ' ';
      }
      line += r.text;
      end = Math.max(end === null ? r.end : end, r.end);
      last = r;
    });
    return line.replace(/\u00a0/g, ' ').replace(/[\u0000-\u0008\u000b-\u001f]/g, '').trimEnd();
  }).filter((l) => l.trim());
}

/** Textstücke je Seite: [[{ text, x, y, end, size }]] */
async function readPages(input) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (!latin1(bytes, 0, Math.min(bytes.length, 1024)).includes('%PDF')) throw fail('nopdf', 'Das ist keine PDF-Datei.');
  const doc = new Doc(bytes);
  const raw = doc.scan();
  await doc.expandObjectStreams();
  if (/\/Encrypt\s+\d+\s+\d+\s+R|\/Encrypt\s*<</.test(raw)) throw fail('encrypted', 'Das PDF ist geschützt.');
  const pages = [];
  for (const page of doc.pages()) {
    const contents = doc.get(page.dict.Contents);
    const streams = (Array.isArray(contents) ? contents : [contents]).map((c) => doc.get(c)).filter((c) => c instanceof Stream);
    const parts = [];
    for (const s of streams) parts.push(await doc.data(s));
    const data = new Uint8Array(parts.reduce((a, p) => a + p.length + 1, 0)).fill(32);
    let o = 0;
    parts.forEach((p) => { data.set(p, o); o += p.length + 1; });
    const runs = [];
    // Gedrehte Seiten so drehen, wie man sie liest
    const rot = (((Number(doc.get(page.dict.Rotate)) || 0) % 360) + 360) % 360;
    const base = { 90: [0, -1, 1, 0, 0, 0], 180: [-1, 0, 0, -1, 0, 0], 270: [0, 1, -1, 0, 0, 0] }[rot] || [1, 0, 0, 1, 0, 0];
    await readContent(doc, data, page.resources, base, runs);
    pages.push(runs);
  }
  return pages;
}

/**
 * Wie extractPdfText, aber mit Positionen, für Tabellen → [[{ y, size, runs: [{ x, end, size, text }] }]] je Seite, von oben nach unten.
 */
export async function extractPdfRows(input) {
  return (await readPages(input)).map((runs) => toRows(runs).map((row) => ({ ...row, runs: row.runs.sort((a, b) => a.x - b.x) })));
}

export async function extractPdfText(input) {
  const text = (await readPages(input)).flatMap(toLines).join('\n');
  if (text.replace(/[^A-Za-zÄÖÜäöüß]/g, '').length < 10) throw fail('notext', 'In dem PDF steht kein lesbarer Text.');
  return text;
}

export default extractPdfText;
