// Essen-Insights: Vorrat – Liste mit Schnell-Hinzufügen, Suche und Ablaufdatum,
// Kassenbon als PDF oder Text (Live Text) einlesen und „Was kann ich kochen?“ aus Meine Gerichte + Ideen.
// Wird von food.js als Unteransicht gemountet (food.js rendert den Seitenkopf). Alles offline.
//
// Exporte:
//   mount(el, { onOpenDish })     → cleanup   (onOpenDish(kind, id) öffnet Rezept & Eintragen in food.js)
//   openReceiptImport()           → Promise<Anzahl übernommener Artikel>
//   parseReceipt(text)            → [{ name, raw, qty, unit, count, nonFood }]   (rein, testbar)
//   parseQuickItem(text)          → { name, qty, unit }                           (rein, testbar)
//   matchFood(name)               → Food aus foods.js | null
//   cookSuggestions(pantry?, opts) → [{ kind:'recipe'|'idea', id, name, ingredients:[{name, g, have}], have, total, missing }]
//   addToShoppingList(texts)      → Anzahl neu angelegter Einträge
import { store } from '../core/store.js';
import { esc, on, openSheet, toast, fmt, haptic, formSheet, actionSheet, debounce } from '../core/ui.js';
import { icon } from '../core/icons.js';
import { todayISO, daysBetween, fmtDate, isValidISO } from '../core/date.js';
import { extractPdfText } from '../services/pdftext.js';
import { searchFoods, findFood, normalizeText, MEAL_IDEAS, fitsDiet } from '../data/foods.js';

const SOON_DAYS = 3;
const COOK_LIMIT = 12;
const MEAL_LABELS = { breakfast: 'Frühstück', lunch: 'Mittagessen', dinner: 'Abendessen', snack: 'Snack' };

// ---------- Kassenbon-Parser (rein) ----------

// Immer ignorieren (geprüft auf den normalisierten Namen ohne Preis).
const HARD_IGNORE = [
  'summe', 'zwischensumme', 'zu zahlen', 'gesamt', 'gesamtbetrag', 'total', 'gegeben', 'ruckgeld', 'wechselgeld',
  'mwst', 'ust', 'steuer', 'netto', 'brutto', 'pfand', 'leergut', 'rabatt', 'coupon', 'gutschein', 'preisvorteil',
  'ersparnis', 'sparen', 'nachlass', 'ec cash', 'girocard', 'kartenzahlung', 'kreditkarte', 'visa', 'mastercard',
  'maestro', 'debit', 'kontaktlos', 'terminal', 'trace', 'tse', 'signatur', 'seriennummer', 'kundenbeleg',
  'handlerbeleg', 'autorisierung', 'genehmigung', 'betrag', 'payback', 'punkte', 'zahlung', 'bezahlung',
  'transaktion', 'zahlart', 'zuruck', 'posten', 'artikel', 'kartennr', 'kasse', 'kassierer', 'kassen', 'bon nr',
  'beleg nr', 'belegnr', 'bonnr', 'steuernr', 'ust id', 'uid', 'vielen dank', 'danke', 'auf wiedersehen', 'bis bald',
  'offnungszeiten', 'kundenservice', 'mehrwertsteuer', 'gesamtsumme', 'endsumme', 'kunden', 'treuepunkte',
  'aktionsrabatt', 'sofortrabatt', 'mitarbeiterrabatt', 'gratis', 'storno', 'bonus', 'zahlbetrag'
];
// Nur ignorieren, wenn die Zeile keinen Preis hat (Kopf-/Fußzeilen).
const SOFT_IGNORE = [
  'markt', 'gmbh', 'ohg', 'filiale', 'strasse', 'str', 'tel', 'telefon', 'fax', 'www', 'http', 'https', 'de',
  'datum', 'uhrzeit', 'uhr', 'bon', 'beleg', 'nr', 'inh', 'e k', 'eur', 'euro', 'bar', 'karte', 'mo sa', 'mo fr',
  'zahlungsbeleg', 'kassenbon', 'kassenbeleg', 'rechnung', 'quittung', 'kopie'
];
const STORE_LINE = /^(rewe|edeka|e center|aldi|aldi sud|aldi nord|lidl|penny|netto|netto marken discount|kaufland|real|tegut|globus|norma|dm|rossmann|denns|denns biomarkt|alnatura|marktkauf|famila|combi|hit|nahkauf|budni)( markt| center| city| sagt danke)?$/;
const NON_FOOD = [
  'spul', 'reiniger', 'toilettenp', 'klopapier', 'kuchenrolle', 'zahnpasta', 'zahncreme', 'zahnburste', 'shampoo',
  'dusch', 'waschmittel', 'weichspuler', 'batterie', 'taschentuch', 'mullbeutel', 'mullsack', 'alufolie',
  'frischhaltefolie', 'backpapier', 'kerze', 'deo', 'rasier', 'seife', 'windel', 'tampon', 'binden', 'servietten',
  'schwamm', 'tute', 'tragetasche', 'tasche', 'blumen', 'zeitschrift', 'zigarett', 'tabak', 'feuerzeug', 'pflaster',
  'creme', 'lotion', 'wattepad', 'handseife', 'putz', 'glasreiniger', 'katzenfutter', 'hundefutter', 'katzenstreu'
];

// Abkürzungen auf Kassenbons (normalisiert, ohne Punkt) → Klartext
const ABBR = {
  jogh: 'Joghurt', jog: 'Joghurt', joghu: 'Joghurt', mozz: 'Mozzarella', mozzar: 'Mozzarella', tom: 'Tomaten',
  toma: 'Tomaten', kart: 'Kartoffeln', kartof: 'Kartoffeln', kartoff: 'Kartoffeln', scheib: 'Scheiben',
  haferfl: 'Haferflocken', haferfloc: 'Haferflocken', haferflock: 'Haferflocken', nat: 'Natur', magerqu: 'Magerquark',
  speisequ: 'Speisequark', zwieb: 'Zwiebeln', zwiebel: 'Zwiebeln', knobl: 'Knoblauch', vollk: 'Vollkorn', vk: 'Vollkorn',
  vollkornbr: 'Vollkornbrot', frischk: 'Frischkäse', huettenk: 'Hüttenkäse', huttenk: 'Hüttenkäse', gem: 'gemischt',
  geschn: 'geschnitten', gerieb: 'gerieben', emment: 'Emmentaler', erdbeer: 'Erdbeeren', heidelb: 'Heidelbeeren',
  himb: 'Himbeeren', zitr: 'Zitronen', champ: 'Champignons', brokk: 'Brokkoli', blumenk: 'Blumenkohl', spin: 'Spinat',
  kidneyb: 'Kidneybohnen', kichererb: 'Kichererbsen', spagh: 'Spaghetti', basmatir: 'Basmatireis', bodenh: 'Bodenhaltung',
  freil: 'Freiland', mineralw: 'Mineralwasser', orangens: 'Orangensaft', apfels: 'Apfelsaft', erdnussb: 'Erdnussbutter',
  sonnenbl: 'Sonnenblumen', weizenm: 'Weizenmehl', margar: 'Margarine', hafermi: 'Hafermilch', sojami: 'Sojamilch',
  sojaj: 'Sojajoghurt', vollmi: 'Vollmilch', schlags: 'Schlagsahne', schl: 'Schlag', gr: 'g', ltr: 'l', fl: 'Flasche',
  pck: 'Packung', pckg: 'Packung', tk: 'TK', bio: 'Bio', fr: 'frisch', paprik: 'Paprika', gurk: 'Gurke', bana: 'Bananen',
  banan: 'Bananen', aepf: 'Äpfel', apf: 'Äpfel', karot: 'Karotten', moehr: 'Möhren', mohr: 'Möhren', salatg: 'Salatgurke',
  eisbergs: 'Eisbergsalat', brotch: 'Brötchen', toastbr: 'Toastbrot', vollkorntoa: 'Vollkorntoast', nudel: 'Nudeln',
  linsen: 'Linsen', tofu: 'Tofu', eier: 'Eier', skyr: 'Skyr', quark: 'Quark', butter: 'Butter', gouda: 'Gouda'
};
// Umlaut-Ersatz in Großbuchstaben-Bons (Teilstrings in Kleinschreibung)
const UMLAUT_FIX = [
  [/kaese/g, 'käse'], [/gemuese/g, 'gemüse'], [/broetchen/g, 'brötchen'], [/muesli/g, 'müsli'],
  [/huetten/g, 'hütten'], [/aepfel/g, 'äpfel'], [/oel$/g, 'öl'], [/suess/g, 'süß'], [/weiss/g, 'weiß'],
  [/moehre/g, 'möhre'], [/fruecht/g, 'frücht'], [/huelsen/g, 'hülsen'], [/huehn/g, 'hühn'], [/haehn/g, 'hähn'],
  [/kraeuter/g, 'kräuter'], [/getraenk/g, 'getränk'], [/sosse/g, 'soße'], [/muell/g, 'müll'], [/nuesse/g, 'nüsse'],
  [/nuss/g, 'nuss'], [/kuerbis/g, 'kürbis'], [/gruen/g, 'grün'], [/spaetzle/g, 'spätzle'], [/koerner/g, 'körner']
];
const LOWER_WORDS = new Set(['mit', 'und', 'ohne', 'in', 'im', 'aus', 'vom', 'von', 'zum', 'zur', 'für', 'fur', 'g', 'kg', 'ml', 'l', 'gemischt', 'geschnitten', 'gerieben', 'frisch']);
const MATCH_STOP = new Set([
  'bio', 'rewe', 'ja', 'gut', 'gunstig', 'beste', 'wahl', 'classic', 'milbona', 'edeka', 'aldi', 'lidl', 'penny',
  'frisch', 'tk', 'stk', 'st', 'pck', 'packung', 'kg', 'ml', 'fl', 'flasche', 'dose', 'glas', 'becher', 'im', 'mit',
  'und', 'in', 'ohne', 'gemischt', 'scheiben', 'geschnitten', 'gerieben', 'xl', 'klasse', 'premium', 'original',
  'mini', 'maxi', 'family', 'vorteilspack', 'sorte', 'sortiert', 'versch', 'verschiedene', 'nr', 'gut&gunstig',
  'k classic', 'bodenhaltung', 'freiland', 'freilandhaltung', 'eur', 'stuck', 'beutel', 'netz', 'schale', 'regional'
]);

const PRICE_TAIL = /\s+(-?\s?\d{1,4}[,.]\d{2})\s*(?:€|eur)?\s*\*?\s*(?:[a-z]{1,2}\d?|\d)?\s*\*?\s*$/i;
const PRICE_ONLY = /^-?\s?\d{1,4}[,.]\d{2}\s*(?:€|eur)?\s*\*?\s*(?:[a-z]{1,2}\d?|\d)?\s*\*?$/i;
const COUNT_LINE = /^(\d{1,3})\s*(?:stk|st|stück|x|×)\.?\s*(?:[x×]\s*)?(?:\d{1,4}[,.]\d{2})?\s*(?:€|eur)?(?:\s*\/\s*(?:stk|st))?\s*(?:[a-z]{1,2})?\s*$/i;
const WEIGHT_LINE = /^(\d{1,3}[,.]\d{1,3})\s*kg\s*(?:[x×*]\s*\d{1,4}[,.]\d{2}\s*(?:€|eur)?\s*\/\s*kg)?.*$/i;
const SIZE_RE = /(?:^|\s)(\d+(?:[,.]\d+)?)\s?(kg|g|gr|l|ltr|ml)\.?(?=\s|$)/i;
const DATE_RE = /\b\d{1,2}\.\d{1,2}\.\d{2,4}\b/;
const TIME_RE = /\b\d{1,2}:\d{2}(?::\d{2})?\b/;

/** Einzel- oder Kilopreis einer Mengenzeile: „2 x 1,19“, „2 Stk x 0,89“, „0,512 kg x 1,99 EUR/kg“ → 1.19 | null */
function unitPrice(line) {
  const m = /[x×*]\s*(\d{1,4}[,.]\d{2})(?!\d)/i.exec(line);
  return m ? Number(m[1].replace(',', '.')) : null;
}

function linePrice(line) {
  const m = PRICE_TAIL.exec(` ${cleanSpaces(line)}`);
  return m ? Number(m[1].replace(/\s/g, '').replace(',', '.')) : null;
}

function hasWord(norm, words) {
  const padded = ` ${norm} `;
  return words.some((w) => padded.includes(` ${w} `));
}

function cleanSpaces(s) {
  return String(s ?? '').replace(/[\t ]+/g, ' ').trim();
}

function prettyToken(tok, upperLine) {
  const bare = tok.replace(/\.+$/, '');
  const key = normalizeText(bare).replace(/\s+/g, '');
  if (key && ABBR[key] && (tok.endsWith('.') || upperLine || bare.length <= 3)) return ABBR[key];
  if (!upperLine) return tok;
  if (/\d/.test(tok)) return tok.toLowerCase();
  let low = tok.toLowerCase();
  UMLAUT_FIX.forEach(([re, rep]) => { low = low.replace(re, rep); });
  if (LOWER_WORDS.has(low)) return low;
  return low.split('-').map((part) => (part ? part[0].toUpperCase() + part.slice(1) : part)).join('-');
}

/** Rohen Artikelnamen eines Bons lesbar machen (Großschreibung, Abkürzungen, Umlaute). */
export function prettifyName(raw) {
  const s = cleanSpaces(raw).replace(/^[*#+\s]+/, '').replace(/[*#]+$/, '').replace(/\bG&G\b/gi, 'Gut & Günstig').trim();
  if (!s) return '';
  const letters = s.replace(/[^A-Za-zÄÖÜäöüß]/g, '');
  const upperLine = letters.length > 0 && letters === letters.toUpperCase();
  return s.split(' ').map((t) => prettyToken(t, upperLine)).join(' ').replace(/\s+/g, ' ').trim();
}

function fmtQtyNum(v) {
  return String(Math.round(v * 1000) / 1000).replace('.', ',');
}

function normUnit(u) {
  const l = String(u || '').toLowerCase().replace(/\.$/, '');
  if (l === 'gr') return 'g';
  if (l === 'ltr') return 'l';
  if (['stk', 'st', 'stück', 'stuck', 'x', '×'].includes(l)) return 'Stk';
  return l;
}

/**
 * Text vom Kassenbon → Artikel. pdf: true, wenn der Text aus einem PDF stammt: Dort stehen Name und Preis
 * sicher in einer Zeile, Zeilen ohne Preis und Menge sind also Kopf- oder Fußzeilen.
 */
export function parseReceipt(text, { pdf = false } = {}) {
  const lines = String(text ?? '').replace(/\r/g, '').split('\n');
  const items = [];
  let pending = null;  // Mengenzeile vor dem Artikel (manche Bons)
  let lastIdx = -1;    // Index des zuletzt erkannten Artikels
  let lastLine = -10;  // Zeilennummer des zuletzt erkannten Artikels
  let ended = false;

  lines.forEach((rawLine, lineNo) => {
    if (ended) return;
    const line = cleanSpaces(rawLine);
    if (!line) return;

    // Mengen-/Gewichtszeilen
    const cm = COUNT_LINE.exec(line);
    const wm = cm ? null : WEIGHT_LINE.exec(line);
    if (cm || wm) {
      const q = cm ? { count: Number(cm[1]) } : { weight: Number(wm[1].replace(',', '.')) };
      // Manche Bons drucken die Menge vor dem Artikel, manche danach. Der Preis verrät, wozu sie gehört.
      const unit = unitPrice(line);
      const total = unit === null ? null : (q.count || q.weight) * unit;
      const fits = (price) => total !== null && price !== null && Math.abs(price - total) < 0.011;
      const nextLine = lines.slice(lineNo + 1).find((l) => l.trim());
      const belongsToNext = lastIdx >= 0 && !fits(items[lastIdx].price) && nextLine !== undefined && fits(linePrice(nextLine));
      if (lastIdx >= 0 && !belongsToNext && lineNo - lastLine <= 2 && !items[lastIdx].qtySet) {
        applyQty(items[lastIdx], q);
      } else {
        pending = q;
      }
      return;
    }
    if (PRICE_ONLY.test(line)) {                     // Preis in eigener Zeile (Live Text trennt Spalten)
      if (lastIdx >= 0 && lineNo - lastLine <= 2 && items[lastIdx].price === null) items[lastIdx].price = linePrice(line);
      return;
    }
    if (DATE_RE.test(line) || TIME_RE.test(line)) return;

    let name = line;
    let hasPrice = false;
    let price = null;
    const pm = PRICE_TAIL.exec(name);
    if (pm) {
      hasPrice = true;
      if (/^-/.test(pm[1].trim())) return;           // Rabatt / Storno
      price = Number(pm[1].replace(/\s/g, '').replace(',', '.'));
      name = name.slice(0, pm.index);
    }
    const norm0 = normalizeText(name);
    if (!norm0) return;
    if (/^(zwischen)?summe\b|^zu zahlen\b|^gesamt|^total\b|^endsumme\b/.test(norm0)) {
      if (items.length) ended = true;
      return;
    }
    if (hasWord(norm0, HARD_IGNORE) || /^(geg |gegeben )?bar\b/.test(norm0)) return;
    if (!hasPrice && (hasWord(norm0, SOFT_IGNORE) || STORE_LINE.test(norm0))) return;
    if (/^\d{5}\s+[a-z]/.test(norm0) && !hasPrice) return;   // PLZ + Ort
    if (!hasPrice && /(str|strasse|weg|platz|allee|gasse|ring|damm|ufer)\s*\d+\s*[a-z]?$/.test(norm0)) return; // Adresse

    // Inline-Mengen: „Joghurt 0,49 x 2“, „2 x Joghurt“, „2x Joghurt“
    let count = null;
    const inlineTail = /\s+\d{1,4}[,.]\d{2}\s*[x×*]\s*(\d{1,3})\s*$/i.exec(name) ||
      /\s+(\d{1,3})\s*(?:stk|st)?\.?\s*[x×*]\s*\d{1,4}[,.]\d{2}\s*(?:€|eur)?\s*$/i.exec(name) ||
      /\s+[x×]\s*(\d{1,3})\s*$/i.exec(name) ||
      /\s+(\d{1,3})\s*[x×]\s*$/i.exec(name);
    if (inlineTail) {
      count = Number(inlineTail[1]);
      name = name.slice(0, inlineTail.index);
    }
    const inlineHead = /^(\d{1,3})\s*[x×]\s+(.+)$/i.exec(name);
    if (inlineHead) {
      count = Number(inlineHead[1]);
      name = inlineHead[2];
    }
    name = name.replace(/^\d{4,}\s+/, '');           // Artikelnummer (ALDI)
    name = name.replace(/\s+\d{1,4}[,.]\d{2}\s*$/, ''); // Einzelpreis vor dem Gesamtpreis

    let size = null;
    const sm = SIZE_RE.exec(name);
    if (sm) {
      size = { value: Number(sm[1].replace(',', '.')), unit: normUnit(sm[2]) };
      name = (name.slice(0, sm.index) + name.slice(sm.index + sm[0].length)).trim();
    }
    const pieces = /\s+(\d{1,3})\s*(?:stk|st|stück)\.?$/i.exec(name);
    if (pieces) {
      if (!count && !size) size = { value: Number(pieces[1]), unit: 'Stk' };
      name = name.slice(0, pieces.index);
    }
    name = name.replace(/[\s,;:*#-]+$/, '').trim();

    const letters = name.replace(/[^A-Za-zÄÖÜäöüß]/g, '');
    if (letters.length < 3 || !/[A-Za-zÄÖÜäöüß]{2,}/.test(name)) return;
    const digits = name.replace(/[^0-9]/g, '').length;
    if (digits > letters.length) return;

    const pretty = prettifyName(name);
    const normName = normalizeText(pretty);
    if (!normName || hasWord(normName, HARD_IGNORE)) return;

    const item = { name: pretty, raw: line, qty: '', unit: '', count: 1, size, price, qtySet: false, nonFood: NON_FOOD.some((w) => normName.includes(w)) };
    if (count) applyQty(item, { count });
    if (pending) { applyQty(item, pending); pending = null; }
    if (!item.qtySet) applyQty(item, {});
    items.push(item);
    lastIdx = items.length - 1;
    lastLine = lineNo;
  });

  const priced = items.filter((it) => it.price !== null || it.qtySet);
  const found = pdf && priced.length * 2 >= items.length ? priced : items;

  // gleiche Artikel zusammenfassen
  const merged = [];
  const byKey = new Map();
  found.forEach((it) => {
    const key = `${normalizeText(it.name)}|${it.size ? `${it.size.value}${it.size.unit}` : ''}|${it.unit === 'kg' ? 'w' : ''}`;
    const prev = byKey.get(key);
    if (prev && it.unit !== 'kg' && prev.unit !== 'kg') {
      prev.count += it.count;
      formatQty(prev);
      return;
    }
    byKey.set(key, it);
    merged.push(it);
  });
  return merged.map(({ name, raw, qty, unit, count, nonFood }) => ({ name, raw, qty, unit, count, nonFood }));
}

function applyQty(item, q) {
  if (q.weight) {
    item.count = 1;
    item.weight = q.weight;
    item.qtySet = true;
  } else if (q.count) {
    item.count = q.count;
    item.qtySet = true;
  }
  formatQty(item);
}

function formatQty(item) {
  if (item.weight) {
    item.qty = fmtQtyNum(item.weight);
    item.unit = 'kg';
    return;
  }
  const c = item.count || 1;
  if (item.size) {
    const sizeTxt = `${fmtQtyNum(item.size.value)} ${item.size.unit}`;
    if (c > 1) { item.qty = `${c} × ${sizeTxt}`; item.unit = ''; }
    else { item.qty = fmtQtyNum(item.size.value); item.unit = item.size.unit; }
  } else if (c > 1) {
    item.qty = String(c);
    item.unit = 'Stk';
  } else {
    item.qty = '';
    item.unit = '';
  }
}

const QUICK_UNITS = 'kg|g|gr|l|ltr|ml|stk|stück|st|x|×|pck|packung|packungen|dose|dosen|glas|gläser|becher|bund|flasche|flaschen|beutel|netz|schale';

/** Schnell-Eingabe „Reis 1 kg“, „6 Eier“, „2x Milch“ → { name, qty, unit } */
export function parseQuickItem(text) {
  let s = cleanSpaces(text);
  let qty = '';
  let unit = '';
  const tail = new RegExp(`\\s+(\\d+(?:[.,]\\d+)?)\\s*(${QUICK_UNITS})?\\.?$`, 'i').exec(s);
  const head = new RegExp(`^(\\d+(?:[.,]\\d+)?)\\s*(${QUICK_UNITS})?\\.?\\s+(.+)$`, 'i').exec(s);
  if (tail && tail.index > 0) {
    qty = tail[1].replace('.', ',');
    unit = tail[2] || '';
    s = s.slice(0, tail.index);
  } else if (head) {
    qty = head[1].replace('.', ',');
    unit = head[2] || '';
    s = head[3];
  }
  unit = normUnit(unit);
  if (['pck', 'packung', 'packungen'].includes(unit)) unit = 'Pck';
  else if (!['g', 'kg', 'l', 'ml', 'Stk', ''].includes(unit)) unit = unit[0].toUpperCase() + unit.slice(1);
  return { name: s.trim(), qty, unit };
}

/** Bester Treffer in der lokalen Lebensmittel-Datenbank (ohne Netzwerk). */
export function matchFood(name) {
  const tokens = normalizeText(name).split(' ')
    .filter((t) => t.length >= 2 && !/^\d/.test(t) && !MATCH_STOP.has(t));
  if (!tokens.length) return null;
  // Einzahl/Mehrzahl gleich behandeln: „Bananen“ → Banane, „Tomaten“ → Tomate statt Tomatenmark
  const forms = (t) => (t === 'eier' ? [t, 'ei'] : t.length > 4 ? [t, t.replace(/(?:n|s)$/, ''), t.replace(/en$/, '')] : [t]);
  const wanted = new Set(tokens.flatMap(forms));
  const headIn = (f, ok) => forms(normalizeText(f.name).split(' ')[0]).some(ok);   // nur das erste Wort zählt
  const tryQ = (q) => {
    const res = searchFoods(q, { limit: 8 });
    return res.find((f) => headIn(f, (x) => wanted.has(x))) || res[0] || null;
  };
  let hit = tryQ(tokens.join(' '));
  if (hit) return hit;
  if (tokens.length > 2) {
    for (let i = 0; i < tokens.length - 1; i++) {
      hit = tryQ(`${tokens[i]} ${tokens[i + 1]}`);
      if (hit) return hit;
    }
  }
  const singles = tokens.filter((t) => t.length >= 4).sort((a, b) => b.length - a.length);
  for (const t of singles) {
    const hits = Array.from(new Set(forms(t))).map(tryQ).filter(Boolean);
    const exact = hits.find((f) => headIn(f, (x) => forms(t).includes(x)));
    if (exact || hits.length) return exact || hits[0];
  }
  return null;
}

// ---------- Kochvorschläge (rein) ----------

const FILLER = new Set([
  'roh', 'gekocht', 'gegart', 'gebraten', 'frisch', 'natur', 'light', 'fettarm', 'vollfett', 'tiefgekuhlt', 'gefroren',
  'dose', 'abgetropft', 'trocken', 'getrocknet', 'zart', 'kernig', 'gemahlen', 'ungesusst', 'gesusst', 'klassisch',
  'mild', 'scheiben', 'stuck', 'packung', 'glas', 'becher', 'wasser', 'eigenem', 'saft', 'griechischer', 'magerstufe',
  'vollkorn', 'fett', 'gekuhlt', 'bio', 'gemischt', 'tiefkuhl', 'pulver', 'sauce', 'sosse', 'ohne', 'mit', 'gerieben',
  'weiss', 'rot', 'gelb', 'grun', 'braun', 'schwarz', 'klein', 'gross', 'mittel', 'haltbar', 'ganz'
]);

function sigTokens(norm) {
  return norm.split(' ').filter((t) => t.length >= 4 && !FILLER.has(t) && !/^\d/.test(t));
}

function pantryIndex(pantry) {
  return (Array.isArray(pantry) ? pantry : []).map((p) => {
    const norm = normalizeText(p.name);
    const food = p.foodId ? findFood(p.foodId) : null;
    return { foodId: p.foodId || '', norm, tokens: sigTokens(norm), cat: food ? food.cat : '' };
  });
}

function haveIngredient(ing, index) {
  if (!index.length) return false;
  if (ing.foodId && index.some((p) => p.foodId && p.foodId === ing.foodId)) return true;
  const norm = normalizeText(ing.name);
  const toks = sigTokens(norm);
  if (index.some((p) => toks.some((t) => p.norm.includes(t)) || p.tokens.some((t) => norm.includes(t)))) return true;
  const food = ing.foodId ? findFood(ing.foodId) : null;
  return Boolean(food && food.cat === 'Fette & Öle' && index.some((p) => p.cat === 'Fette & Öle'));
}

/**
 * Gerichte nach Anteil vorhandener Zutaten.
 * opts: { diet, limit, minHave=1 } → [{ kind, id, name, meal, ingredients:[{name, g, foodId, have}], have, total, missing:[name] }]
 */
export function cookSuggestions(pantry = store.all('pantry'), { diet = store.settings().diet, limit = COOK_LIMIT, minHave = 1 } = {}) {
  const index = pantryIndex(pantry);
  const out = [];
  const asIngredient = (it) => ({
    name: it.name || (it.ref && findFood(it.ref) ? findFood(it.ref).name : 'Zutat'),
    g: Number(it.grams) || 0,
    foodId: it.source === 'db' && it.ref ? it.ref : (it.foodId || '')
  });
  store.all('recipes').forEach((r) => {
    const items = Array.isArray(r.items) ? r.items : [];
    if (!items.length) return;
    out.push({
      kind: 'recipe',
      id: r.id,
      name: r.name || 'Gericht',
      meal: '',
      ingredients: items.map((it) => ({ ...asIngredient(it), alts: (Array.isArray(it.alts) ? it.alts : []).map(asIngredient) }))
    });
  });
  // Ideen, die als eigene Variante gespeichert sind, stehen schon oben.
  const linked = new Set(store.where('recipes', (r) => r.ideaId && Array.isArray(r.items) && r.items.length).map((r) => r.ideaId));
  MEAL_IDEAS.filter((idea) => !linked.has(idea.id) && (!diet || fitsDiet(idea.diet, diet))).forEach((idea) => {
    out.push({
      kind: 'idea',
      id: idea.id,
      name: idea.name,
      meal: idea.meal,
      ingredients: idea.items.map((it) => {
        const f = findFood(it.foodId);
        return { name: f ? f.name : it.foodId, g: it.g, foodId: it.foodId };
      })
    });
  });
  const scored = out.map((c) => {
    const ingredients = c.ingredients.map(({ alts = [], ...ing }) => {
      const hit = [ing, ...alts].find((x) => haveIngredient(x, index));   // eine Alternative im Vorrat reicht auch
      return { ...(hit || ing), have: Boolean(hit) };
    });
    const have = ingredients.filter((i) => i.have).length;
    return { ...c, ingredients, have, total: ingredients.length, missing: ingredients.filter((i) => !i.have).map((i) => i.name) };
  }).filter((c) => c.have >= minHave);
  scored.sort((a, b) => (b.have / b.total) - (a.have / a.total) || a.missing.length - b.missing.length ||
    (a.kind === 'recipe' ? -1 : 0) - (b.kind === 'recipe' ? -1 : 0) || b.have - a.have);
  return Number.isFinite(limit) ? scored.slice(0, limit) : scored;
}

// ---------- Einkaufsliste ----------

function shoppingListId() {
  const lists = store.all('noteLists');
  const byId = lists.find((l) => l.id === 'l-shopping');
  if (byId) return byId.id;
  const byName = lists.find((l) => l.kind !== 'notes' && normalizeText(l.name).includes('einkauf'));
  if (byName) return byName.id;
  const created = store.add('noteLists', { id: 'l-shopping', name: 'Einkaufen', icon: 'cart', kind: 'checklist', order: lists.length });
  return created.id;
}

/** Texte auf die Einkaufsliste setzen (offene Duplikate werden übersprungen). → Anzahl neu */
export function addToShoppingList(texts) {
  const list = shoppingListId();
  const open = new Set(store.where('notes', (n) => n.list === list && !n.done).map((n) => normalizeText(n.text)));
  const fresh = [];
  (Array.isArray(texts) ? texts : [texts]).forEach((t) => {
    const text = cleanSpaces(t);
    const key = normalizeText(text);
    if (!text || open.has(key)) return;
    open.add(key);
    fresh.push({ list, text, done: false, note: '', pinned: false, due: '' });
  });
  if (!fresh.length) return 0;
  const added = store.addMany('notes', fresh);
  return added.length;
}

function shoppingToast(n, total) {
  if (n > 0) toast(n === 1 ? '1 Eintrag auf der Einkaufsliste' : `${n} Einträge auf der Einkaufsliste`, { type: 'success' });
  else if (total > 0) toast('Steht schon auf der Einkaufsliste');
}

// ---------- Darstellung ----------

function qtyText(p) {
  return cleanSpaces(`${p.qty || ''} ${p.unit || ''}`);
}

function expiryInfo(p) {
  if (!isValidISO(p.expires)) return null;
  const d = daysBetween(todayISO(), p.expires);
  if (d < 0) return { tone: 'high', text: d === -1 ? 'seit gestern abgelaufen' : `seit ${-d} Tagen abgelaufen`, d };
  if (d === 0) return { tone: 'low', text: 'läuft heute ab', d };
  if (d === 1) return { tone: 'low', text: 'läuft morgen ab', d };
  if (d <= SOON_DAYS) return { tone: 'low', text: `noch ${d} Tage`, d };
  return { tone: 'none', text: `bis ${fmtDate(p.expires, 'short')}`, d };
}

function pantryRow(p) {
  const exp = expiryInfo(p);
  const sub = [qtyText(p), p.note].filter(Boolean).join(' · ');
  return `
    <div class="list-item fx-pa-row" data-id="${esc(p.id)}">
      <button type="button" class="check" role="checkbox" aria-checked="false" data-act="used" data-id="${esc(p.id)}" aria-label="${esc(`${p.name} aufgebraucht`)}"></button>
      <button type="button" class="li-main fx-pa-main" data-act="item" data-id="${esc(p.id)}">
        <span class="li-title">${esc(p.name || 'Ohne Namen')}</span>
        ${sub ? `<span class="li-sub">${esc(sub)}</span>` : ''}
      </button>
      ${exp ? `<span class="li-end"><span class="fx-exp ${exp.tone}">${esc(exp.text)}</span></span>` : ''}
    </div>`;
}

function sortPantry(list) {
  return list.slice().sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'de', { sensitivity: 'base' }));
}

// ---------- Ansicht ----------

export function mount(el, { onOpenDish = null } = {}) {
  const st = { query: '' };
  let raf = 0;

  el.innerHTML = `
    <div class="fx-pantry">
      <form class="fx-pa-add" data-form="add" autocomplete="off">
        <input class="input" type="text" name="item" enterkeyhint="done" autocomplete="off" autocapitalize="sentences"
          placeholder="Hinzufügen, z. B. Haferflocken 500 g" aria-label="Zum Vorrat hinzufügen" maxlength="80">
        <button type="submit" class="btn primary fx-pa-add-btn" aria-label="Hinzufügen">${icon('plus', { size: 20 })}</button>
      </form>
      <div class="fx-pa-tools">
        <label class="search">
          ${icon('search', { size: 18 })}
          <input type="search" inputmode="search" enterkeyhint="search" autocomplete="off" placeholder="Vorrat durchsuchen" aria-label="Vorrat durchsuchen" data-input="search">
        </label>
        <button type="button" class="btn fx-pa-receipt" data-act="receipt" aria-label="Kassenbon hinzufügen">${icon('receipt', { size: 18 })}<span>Kassenbon</span></button>
      </div>
      <div data-slot="list"></div>
      <div data-slot="cook"></div>
    </div>`;
  const listSlot = el.querySelector('[data-slot="list"]');
  const cookSlot = el.querySelector('[data-slot="cook"]');
  const addForm = el.querySelector('[data-form="add"]');
  const addInput = addForm.querySelector('input');
  const searchInput = el.querySelector('[data-input="search"]');

  function renderList() {
    const all = store.all('pantry');
    const q = normalizeText(st.query);
    const filtered = q ? all.filter((p) => normalizeText(`${p.name} ${p.note || ''}`).includes(q)) : all;
    if (!all.length) {
      listSlot.innerHTML = `
        <div class="empty">
          <span class="empty-icon">${icon('package', { size: 28 })}</span>
          <div class="empty-title">Dein Vorrat ist leer</div>
          <div class="empty-text">Trag oben ein, was du zu Hause hast – oder füg einen Kassenbon als PDF hinzu.</div>
        </div>`;
      return;
    }
    if (!filtered.length) {
      listSlot.innerHTML = `<p class="fx-muted-line fx-mt">Nichts gefunden für „${esc(st.query)}“.</p>`;
      return;
    }
    const soon = filtered.filter((p) => { const e = expiryInfo(p); return e && e.d <= SOON_DAYS; })
      .sort((a, b) => String(a.expires).localeCompare(String(b.expires)));
    const soonIds = new Set(soon.map((p) => p.id));
    const rest = sortPantry(filtered.filter((p) => !soonIds.has(p.id)));
    listSlot.innerHTML = `
      ${soon.length ? `
        <section class="section">
          <div class="section-head"><h2 class="section-title">Bald aufbrauchen</h2><span class="fx-head-note">${soon.length}</span></div>
          <div class="list">${soon.map(pantryRow).join('')}</div>
        </section>` : ''}
      ${rest.length ? `
        <section class="section">
          <div class="section-head"><h2 class="section-title">Vorrat</h2><span class="fx-head-note">${q ? `${filtered.length} von ${all.length}` : `${all.length} ${all.length === 1 ? 'Artikel' : 'Artikel'}`}</span></div>
          <div class="list">${rest.map(pantryRow).join('')}</div>
        </section>` : ''}`;
  }

  function renderCook() {
    const pantry = store.all('pantry');
    if (!pantry.length) { cookSlot.innerHTML = ''; return; }
    const list = cookSuggestions(pantry);
    cookSlot.innerHTML = `
      <section class="section">
        <div class="section-head"><h2 class="section-title">Was kann ich kochen?</h2></div>
        ${list.length ? `<div class="list fx-cook">${list.map((c) => {
          const pct = Math.round((c.have / c.total) * 100);
          const sub = c.missing.length ? `Fehlt: ${c.missing.slice(0, 3).join(', ')}${c.missing.length > 3 ? ' …' : ''}` : 'Alles da';
          return `
            <button type="button" class="list-item tappable" data-act="cook" data-kind="${c.kind}" data-id="${esc(c.id)}">
              <span class="li-icon">${icon(c.kind === 'recipe' ? 'chef-hat' : 'cooking-pot', { size: 18 })}</span>
              <span class="li-main">
                <span class="li-title">${esc(c.name)}</span>
                <span class="li-sub">${esc(sub)}</span>
              </span>
              <span class="li-end fx-cook-end">
                <span class="fx-have${c.missing.length ? '' : ' full'} num">${c.have} von ${c.total}</span>
                <span class="fx-have-bar" aria-hidden="true"><i style="width:${pct}%"></i></span>
              </span>
            </button>`;
        }).join('')}</div>`
        : '<p class="fx-muted-line">Noch kein Gericht passt zu deinem Vorrat. Leg in „Meine Gerichte“ deine Rezepte an oder ergänz den Vorrat.</p>'}
        <p class="fx-source">Zutaten werden nach Namen abgeglichen – Gewürze und Mengen nicht.</p>
      </section>`;
  }

  function renderAll() {
    raf = 0;
    renderList();
    renderCook();
  }

  function schedule() {
    if (raf) return;
    raf = requestAnimationFrame(renderAll);
  }

  function addQuick() {
    const parsed = parseQuickItem(addInput.value);
    if (!parsed.name) return;
    const food = matchFood(parsed.name);
    store.add('pantry', {
      name: parsed.name,
      foodId: food ? food.id : '',
      qty: parsed.qty,
      unit: parsed.unit,
      addedAt: todayISO(),
      note: '',
      expires: ''
    });
    haptic();
    addInput.value = ''; // Fokus bleibt im Feld (Nutzer hat Enter gedrückt) – kein programmatischer Fokus.
  }

  async function editItem(p) {
    const values = await formSheet({
      title: 'Vorrat bearbeiten',
      fields: [
        { name: 'name', label: 'Name', type: 'text', value: p.name, required: true, maxlength: 80 },
        { name: 'qty', label: 'Menge', type: 'text', value: p.qty || '', placeholder: 'z. B. 500', half: true, maxlength: 20 },
        { name: 'unit', label: 'Einheit', type: 'text', value: p.unit || '', placeholder: 'g, Stk …', half: true, maxlength: 12 },
        { name: 'expires', label: 'Haltbar bis (optional)', type: 'date', value: isValidISO(p.expires) ? p.expires : '' },
        { name: 'note', label: 'Notiz', type: 'text', value: p.note || '', placeholder: 'z. B. Kühlschrank', maxlength: 120 }
      ],
      onDelete: true
    });
    if (!values) return;
    if (values.__delete) { removeItem(p, 'gelöscht'); return; }
    const nameChanged = values.name !== p.name;
    const food = nameChanged ? matchFood(values.name) : null;
    store.update('pantry', p.id, {
      name: values.name,
      qty: values.qty || '',
      unit: values.unit || '',
      expires: isValidISO(values.expires) ? values.expires : '',
      note: values.note || '',
      ...(nameChanged ? { foodId: food ? food.id : '' } : {})
    });
  }

  function removeItem(p, verb) {
    const removed = store.remove('pantry', p.id);
    if (!removed) return;
    haptic();
    toast(`${removed.name} ${verb}`, { actionText: 'Rückgängig', onAction: () => store.restore('pantry', removed) });
  }

  async function itemMenu(p) {
    const choice = await actionSheet({
      title: p.name,
      actions: [
        { label: 'Bearbeiten', value: 'edit', icon: icon('edit', { size: 18 }) },
        { label: 'Auf die Einkaufsliste', value: 'shop', icon: icon('cart', { size: 18 }) },
        { label: 'Aufgebraucht', value: 'used', icon: icon('check', { size: 18 }) },
        { label: 'Löschen', value: 'delete', danger: true, icon: icon('trash', { size: 18 }) }
      ]
    });
    if (choice === 'edit') editItem(p);
    else if (choice === 'shop') shoppingToast(addToShoppingList([p.name]), 1);
    else if (choice === 'used') removeItem(p, 'aufgebraucht');
    else if (choice === 'delete') removeItem(p, 'gelöscht');
  }

  const offs = [
    on(el, 'click', '[data-act]', (ev, btn) => {
      const act = btn.dataset.act;
      if (act === 'receipt') { openReceiptImport(); return; }
      if (act === 'cook') { openCookDetail(btn.dataset.kind, btn.dataset.id, onOpenDish); return; }
      const p = btn.dataset.id ? store.get('pantry', btn.dataset.id) : null;
      if (!p) return;
      if (act === 'used') {
        btn.classList.add('on');
        removeItem(p, 'aufgebraucht');
      } else if (act === 'item') itemMenu(p);
    })
  ];
  const onSubmit = (ev) => { ev.preventDefault(); addQuick(); };
  addForm.addEventListener('submit', onSubmit);
  const onSearch = debounce(() => { st.query = searchInput.value; renderList(); }, 120);
  searchInput.addEventListener('input', onSearch);
  const onSearchKey = (ev) => { if (ev.key === 'Enter' && !ev.isComposing) { ev.preventDefault(); searchInput.blur(); } };
  searchInput.addEventListener('keydown', onSearchKey);

  const unsubs = ['pantry', 'recipes', 'settings'].map((c) => store.subscribe(c, schedule));
  renderAll();

  return () => {
    offs.forEach((off) => off());
    addForm.removeEventListener('submit', onSubmit);
    searchInput.removeEventListener('input', onSearch);
    searchInput.removeEventListener('keydown', onSearchKey);
    onSearch.cancel();
    unsubs.forEach((u) => u());
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
  };
}

// ---------- Kochvorschlag-Detail ----------

function openCookDetail(kind, id, onOpenDish = null) {
  const c = cookSuggestions(store.all('pantry'), { limit: Infinity, minHave: 0 }).find((x) => x.kind === kind && x.id === id);
  if (!c) return;
  const sheet = openSheet({
    title: c.name,
    body: `
      <div class="fx-cook-detail">
        <div class="fx-detail-meta">
          <span class="tag">${c.kind === 'recipe' ? 'Meine Gerichte' : 'Idee'}</span>
          ${c.meal && MEAL_LABELS[c.meal] ? `<span class="tag">${esc(MEAL_LABELS[c.meal])}</span>` : ''}
          <span class="tag${c.missing.length ? '' : ' accent'}">${c.have} von ${c.total} Zutaten da</span>
        </div>
        <div class="list fx-mt">
          ${c.ingredients.map((i) => `
            <div class="list-item fx-ing${i.have ? ' have' : ''}">
              <span class="fx-ing-mark" aria-hidden="true">${icon(i.have ? 'circle-check' : 'circle', { size: 20 })}</span>
              <span class="li-main"><span class="li-title">${esc(i.name)}</span><span class="li-sub">${esc(i.have ? 'im Vorrat' : 'fehlt')}</span></span>
              ${i.g ? `<span class="li-end num">${esc(fmt.num(i.g))} g</span>` : ''}
            </div>`).join('')}
        </div>
      </div>`,
    footer: `
      ${c.missing.length ? `<button type="button" class="btn" data-act="shop">${icon('cart', { size: 18 })}<span>Fehlendes einkaufen</span></button>` : ''}
      ${onOpenDish ? `<button type="button" class="btn primary" data-act="open">${icon('book-open', { size: 18 })}<span>Rezept</span></button>` : ''}`.trim()
  });
  if (sheet.footer) {
    sheet.footer.addEventListener('click', (ev) => {
      const btn = ev.target instanceof Element ? ev.target.closest('[data-act]') : null;
      if (!btn) return;
      if (btn.dataset.act === 'shop') shoppingToast(addToShoppingList(c.missing), c.missing.length);
      sheet.close();
      if (btn.dataset.act === 'open') onOpenDish(kind, id);
    });
  }
}

// ---------- Kassenbon ----------

/** Sheet: Kassenbon-Text einfügen → Vorschau mit Haken → in den Vorrat übernehmen. → Promise<Anzahl> */
export function openReceiptImport() {
  return new Promise((resolve) => {
    let added = 0;
    let closed = false;
    const st = { step: 'input', text: '', items: [], busy: false, pdfText: null };
    const sheet = openSheet({
      title: 'Kassenbon hinzufügen',
      full: true,
      body: '<div class="fx-receipt"></div>',
      footer: '<button type="button" class="btn block" data-act="parse">Artikel aus Text erkennen</button>',
      onClose: () => { closed = true; resolve(added); }
    });
    const root = sheet.body.querySelector('.fx-receipt');
    const foot = sheet.footer;
    const canPaste = typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.readText === 'function';

    function inputHTML() {
      return `
        <label class="btn primary block fx-pdf-btn${st.busy ? ' busy' : ''}">
          ${icon('upload', { size: 18 })}<span>${st.busy ? 'PDF wird gelesen …' : 'PDF auswählen'}</span>
          <input type="file" accept="application/pdf,.pdf" data-input="pdf" aria-label="Kassenbon als PDF auswählen"${st.busy ? ' disabled' : ''}>
        </label>
        <p class="fx-source">Bon aus der EDEKA-App: PDF öffnen, auf „Teilen“ tippen, „In Dateien sichern“ wählen. Danach hier auswählen.</p>
        <div class="fx-note fx-mt">${icon('camera', { size: 16 })}<span><b>Papierbon:</b> Mit der Kamera-App fotografieren, auf das Live-Text-Symbol tippen, „Alle auswählen“ → „Kopieren“ und hier einfügen.</span></div>
        <div class="field fx-mt">
          <label for="fx-receipt-text">Text vom Kassenbon</label>
          <textarea id="fx-receipt-text" class="textarea fx-receipt-text" rows="10" placeholder="BIO H-MILCH 1,5%      1,19 B&#10;HAFERFLOCKEN ZART     0,89 A&#10;BANANE                1,78 B&#10;  2 Stk x 0,89" data-input="text">${esc(st.text)}</textarea>
        </div>
        ${canPaste ? `<button type="button" class="btn sm fx-mt" data-act="paste">${icon('copy', { size: 16 })}<span>Aus Zwischenablage einfügen</span></button>` : ''}
        <p class="fx-source fx-mt">PDF und Text werden nur auf deinem Gerät ausgewertet. Summen, Pfand, Rabatte und MwSt. werden übersprungen.</p>`;
    }

    function previewHTML() {
      const n = st.items.filter((i) => i.on).length;
      if (!st.items.length) {
        return `
          <div class="empty">
            <span class="empty-icon">${icon('receipt', { size: 28 })}</span>
            <div class="empty-title">Keine Artikel erkannt</div>
            <div class="empty-text">Prüf, ob der Text Artikelzeilen enthält – oder trag die Sachen einzeln ein.</div>
          </div>`;
      }
      return `
        <div class="fx-receipt-head">
          <span>${st.items.length} ${st.items.length === 1 ? 'Artikel' : 'Artikel'} erkannt · ${n} ausgewählt</span>
          <button type="button" class="link" data-act="all">${n === st.items.length ? 'Keine' : 'Alle'}</button>
        </div>
        <div class="list">
          ${st.items.map((it, i) => {
            const sub = [qtyText(it), it.food ? `≈ ${it.food.name}` : 'kein Treffer in der Datenbank', it.dup ? 'schon im Vorrat' : '', it.nonFood ? 'kein Lebensmittel?' : '']
              .filter(Boolean).join(' · ');
            return `
              <div class="list-item fx-rc-row${it.on ? '' : ' off'}">
                <button type="button" class="check${it.on ? ' on' : ''}" role="checkbox" aria-checked="${it.on}" data-act="toggle" data-idx="${i}" aria-label="${esc(it.name)} übernehmen"></button>
                <button type="button" class="li-main fx-pa-main" data-act="rename" data-idx="${i}">
                  <span class="li-title">${esc(it.name)}</span>
                  <span class="li-sub">${esc(sub)}</span>
                </button>
              </div>`;
          }).join('')}
        </div>
        <p class="fx-source fx-mt">Tipp: Tippe auf einen Artikel, um Name oder Menge zu korrigieren.</p>`;
    }

    function render() {
      if (st.step === 'input') {
        root.innerHTML = inputHTML();
        foot.innerHTML = '<button type="button" class="btn block" data-act="parse">Artikel aus Text erkennen</button>';
      } else {
        root.innerHTML = previewHTML();
        const n = st.items.filter((i) => i.on).length;
        foot.innerHTML = `
          <button type="button" class="btn" data-act="back">Zurück</button>
          <button type="button" class="btn primary" data-act="import"${n ? '' : ' disabled'}>${n === 1 ? '1 übernehmen' : `${n} übernehmen`}</button>`;
      }
    }

    function parse() {
      const ta = root.querySelector('[data-input="text"]');
      if (ta) st.text = ta.value;
      if (!st.text.trim()) { toast('Füg zuerst den Text vom Kassenbon ein.'); return; }
      const index = new Set(store.all('pantry').map((p) => normalizeText(p.name)));
      const foodIds = new Set(store.all('pantry').map((p) => p.foodId).filter(Boolean));
      st.items = parseReceipt(st.text, { pdf: st.text === st.pdfText }).map((it) => {
        const food = it.nonFood ? null : matchFood(it.name);
        const dup = index.has(normalizeText(it.name)) || Boolean(food && foodIds.has(food.id));
        return { ...it, food, dup, on: !dup && !it.nonFood };
      });
      st.step = 'preview';
      haptic();
      render();
      sheet.body.scrollTop = 0;
    }

    async function readPdf(file) {
      if (!file || st.busy) return;
      st.busy = true;
      render();
      let text = '';
      let problem = '';
      try {
        text = await extractPdfText(await file.arrayBuffer());
      } catch (e) {
        console.warn('Kassenbon-PDF', e && e.code, e);
        problem = {
          nopdf: 'Das ist keine PDF-Datei.',
          encrypted: 'Das PDF ist geschützt. Kopier den Text aus dem PDF und füg ihn unten ein.',
          notext: 'Das PDF enthält nur ein Bild. Öffne es in Dateien, markier den Text und füg ihn unten ein.'
        }[e && e.code] || 'Das PDF konnte nicht gelesen werden. Kopier den Text aus dem PDF und füg ihn unten ein.';
      }
      if (closed) return;
      st.busy = false;
      if (problem) {
        render();
        toast(problem, { type: 'error', duration: 7000 });
        return;
      }
      st.text = text;
      render();
      st.pdfText = root.querySelector('[data-input="text"]').value; // so, wie das Textfeld ihn zurückgibt
      parse();
    }

    async function rename(i) {
      const it = st.items[i];
      if (!it) return;
      const v = await formSheet({
        title: 'Artikel bearbeiten',
        fields: [
          { name: 'name', label: 'Name', type: 'text', value: it.name, required: true, maxlength: 80 },
          { name: 'qty', label: 'Menge', type: 'text', value: it.qty, half: true, maxlength: 20 },
          { name: 'unit', label: 'Einheit', type: 'text', value: it.unit, half: true, maxlength: 12 }
        ],
        submitText: 'Übernehmen'
      });
      if (!v) return;
      const food = v.name !== it.name ? matchFood(v.name) : it.food;
      st.items[i] = { ...it, name: v.name, qty: v.qty, unit: v.unit, food, on: true };
      render();
    }

    function doImport() {
      const chosen = st.items.filter((i) => i.on);
      if (!chosen.length) return;
      const today = todayISO();
      const created = store.addMany('pantry', chosen.map((it) => ({
        name: it.name,
        foodId: it.food ? it.food.id : '',
        qty: it.qty || '',
        unit: it.unit || '',
        addedAt: today,
        note: '',
        expires: ''
      })));
      added = created.length;
      sheet.close();
      if (created.length) {
        toast(created.length === 1 ? '1 Artikel im Vorrat' : `${created.length} Artikel im Vorrat`, {
          actionText: 'Rückgängig',
          onAction: () => store.removeMany('pantry', created.map((p) => p.id))
        });
      }
    }

    root.addEventListener('input', (ev) => {
      if (ev.target instanceof HTMLTextAreaElement) st.text = ev.target.value;
    });
    root.addEventListener('change', (ev) => {
      const input = ev.target instanceof HTMLInputElement && ev.target.dataset.input === 'pdf' ? ev.target : null;
      if (input) readPdf(input.files && input.files[0]);
    });
    root.addEventListener('click', async (ev) => {
      const btn = ev.target instanceof Element ? ev.target.closest('[data-act]') : null;
      if (!btn) return;
      const act = btn.dataset.act;
      if (act === 'paste') {
        try {
          const text = await navigator.clipboard.readText();
          if (text && text.trim()) {
            st.text = text;
            const ta = root.querySelector('[data-input="text"]');
            if (ta) ta.value = text;
          } else {
            toast('Die Zwischenablage ist leer.');
          }
        } catch (e) {
          toast('Einfügen nicht erlaubt – halte im Textfeld gedrückt und wähle „Einsetzen“.');
        }
      } else if (act === 'toggle') {
        const it = st.items[Number(btn.dataset.idx)];
        if (!it) return;
        it.on = !it.on;
        haptic();
        render();
      } else if (act === 'rename') {
        rename(Number(btn.dataset.idx));
      } else if (act === 'all') {
        const allOn = st.items.every((i) => i.on);
        st.items.forEach((i) => { i.on = !allOn; });
        render();
      }
    });
    foot.addEventListener('click', (ev) => {
      const btn = ev.target instanceof Element ? ev.target.closest('[data-act]') : null;
      if (!btn || btn.disabled) return;
      if (btn.dataset.act === 'parse') parse();
      else if (btn.dataset.act === 'back') { st.step = 'input'; render(); }
      else if (btn.dataset.act === 'import') doImport();
    });

    render();
  });
}
