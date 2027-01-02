// Vorrat, Einkaufsliste und Gerichte: gemeinsame Rechnung.
// Ein Lebensmittel heißt überall gleich (keyOf), Mengen werden in Gramm verglichen (ml = g).
// Roh und gekocht werden umgerechnet: 300 g gekochter Reis brauchen gut 110 g rohen.
//
//   strictFood(name)        → Lebensmittel, das wirklich so heißt | null (matchFood rät großzügiger)
//   isEdible(name)          → Lebensmittel? (kein Klopapier, kein Spülmittel)
//   pantryCat(p)            → Kategorie im Vorrat (CATS)
//   amountOf(p)             → Menge in Gramm | null (unbekannt)
//   needsOf(dishes)         → Bedarf aus Gerichten, zusammengezählt
//   planBuy(needs, opts)    → was davon fehlt: Bedarf − Vorrat − schon auf der Liste
//   applyBuy(rows, src)     → auf die Einkaufsliste setzen → undo()
//   takeForDish(items)      → verbraucht Zutaten aus dem Vorrat → { used, names, unknown }
//   giveBack(used)          → legt sie zurück
//   stockNote(id)           → abgehakter Einkauf kommt in den Vorrat; unstockNote(id) nimmt ihn zurück
import { store } from '../core/store.js';
import { toast } from '../core/ui.js';
import { todayISO, isValidISO } from '../core/date.js';
import { searchFoods, findFood, normalizeText } from '../data/foods.js';

export const NON_FOOD = [
  'spul', 'reiniger', 'toilettenp', 'klopapier', 'kuchenrolle', 'zahnpasta', 'zahncreme', 'zahnburste', 'shampoo',
  'dusch', 'waschmittel', 'weichspuler', 'batterie', 'taschentuch', 'mullbeutel', 'mullsack', 'alufolie',
  'frischhaltefolie', 'backpapier', 'kerze', 'deo', 'rasier', 'seife', 'windel', 'tampon', 'binden', 'servietten',
  'schwamm', 'tute', 'tragetasche', 'tasche', 'blumen', 'zeitschrift', 'zigarett', 'tabak', 'feuerzeug', 'pflaster',
  'creme', 'lotion', 'wattepad', 'handseife', 'putz', 'glasreiniger', 'katzenfutter', 'hundefutter', 'katzenstreu'
];

const MATCH_STOP = new Set([
  'bio', 'rewe', 'ja', 'gut', 'gunstig', 'beste', 'wahl', 'classic', 'milbona', 'edeka', 'aldi', 'lidl', 'penny',
  'frisch', 'tk', 'stk', 'st', 'pck', 'packung', 'kg', 'ml', 'fl', 'flasche', 'dose', 'glas', 'becher', 'im', 'mit',
  'und', 'in', 'ohne', 'gemischt', 'scheiben', 'geschnitten', 'gerieben', 'xl', 'klasse', 'premium', 'original',
  'mini', 'maxi', 'family', 'vorteilspack', 'sorte', 'sortiert', 'versch', 'verschiedene', 'nr', 'gut&gunstig',
  'k classic', 'bodenhaltung', 'freiland', 'freilandhaltung', 'eur', 'stuck', 'beutel', 'netz', 'schale', 'regional'
]);

export function cleanSpaces(s) {
  return String(s ?? '').replace(/[\t ]+/g, ' ').trim();
}

export function fmtQtyNum(v) {
  return String(Math.round(v * 1000) / 1000).replace('.', ',');
}

export function normUnit(u) {
  const l = String(u || '').toLowerCase().replace(/\.$/, '');
  if (l === 'gr') return 'g';
  if (l === 'ltr') return 'l';
  if (['stk', 'st', 'stück', 'stuck', 'x', '×'].includes(l)) return 'Stk';
  return l;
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

/** Einkaufsliste? (feste Liste oder eigene mit Einkaufswagen) */
export function isShoppingList(list) {
  return Boolean(list) && list.kind !== 'notes' && list.kind !== 'costs' && (list.id === 'l-shopping' || list.icon === 'cart');
}

// ---------- Lebensmittel erkennen ----------

// Gleiche Sachen in verschiedenen Ausführungen. dry: Trockenware, roh/gekocht wird über die Kalorien umgerechnet.
// Der erste Eintrag ist das, was man einkauft.
const SAME = [
  { dry: true, ids: ['rice-raw', 'rice-cooked', 'brown-rice-raw', 'brown-rice-cooked'] },
  { dry: true, ids: ['pasta-raw', 'pasta-cooked', 'pasta-wholegrain-raw', 'pasta-wholegrain-cooked'] },
  { dry: true, ids: ['couscous-raw', 'couscous-cooked'] },
  { dry: true, ids: ['bulgur-raw', 'bulgur-cooked'] },
  { dry: true, ids: ['quinoa-raw', 'quinoa-cooked'] },
  { dry: true, ids: ['lentils-raw', 'lentils-cooked', 'lentils-beluga-raw'] },
  { dry: true, ids: ['chickpeas-can', 'chickpeas-dry'] },
  { dry: true, ids: ['soy-chunks', 'soy-chunks-cooked', 'soy-granules'] },
  { ids: ['potato-raw', 'potato-boiled', 'fried-potatoes', 'mashed-potatoes'] },
  { ids: ['sweet-potato-raw', 'sweet-potato-baked'] },
  { ids: ['egg', 'egg-boiled', 'egg-fried', 'scrambled-eggs'] },
  { ids: ['milk-15', 'milk-35', 'milk-skim'] },
  { ids: ['yogurt-35', 'yogurt-15'] },
  { ids: ['greek-yogurt', 'greek-yogurt-light'] },
  { ids: ['quark-20', 'quark-40'] },
  { ids: ['cottage-cheese', 'cottage-cheese-light'] },
  { ids: ['gouda', 'gouda-light'] },
  { ids: ['mozzarella', 'mozzarella-light'] },
  { ids: ['feta', 'feta-light'] },
  { ids: ['halloumi', 'halloumi-light'] },
  { ids: ['cream-cheese', 'cream-cheese-light'] },
  { ids: ['parmesan', 'hard-cheese-veg'] },
  { ids: ['tofu', 'tofu-firm'] },
  { ids: ['wholegrain-bread', 'mixed-bread', 'spelt-bread', 'multigrain-bread'] },
  { ids: ['toast', 'toast-wholegrain'] },
  { ids: ['broetchen', 'broetchen-wholegrain', 'broetchen-seeds'] },
  { ids: ['wrap', 'protein-wrap'] },
  { ids: ['oat-drink', 'oat-drink-barista'] },
  { ids: ['soy-drink', 'soy-drink-vanilla'] },
  { ids: ['mayonnaise', 'mayonnaise-light'] },
  { ids: ['chicken-breast-raw', 'chicken-breast-cooked'] },
  { ids: ['turkey-breast-raw', 'turkey-breast-cooked'] },
  { ids: ['beef-mince-raw', 'beef-mince-cooked', 'beef-mince-lean-raw'] },
  { ids: ['beef-steak-raw', 'beef-steak-cooked'] },
  { ids: ['salmon-raw', 'salmon-cooked'] }
];
const SAME_OF = new Map(SAME.flatMap((g) => g.ids.map((id) => [id, g])));

// So heißen Sachen im Alltag (normalisiert, ohne Marken und Mengen)
const WORDS = {
  milch: 'milk-15', vollmilch: 'milk-35', 'h milch': 'milk-15', reis: 'rice-raw', basmatireis: 'rice-raw', basmati: 'rice-raw',
  jasminreis: 'rice-raw', risottoreis: 'rice-raw', risotto: 'rice-raw', naturreis: 'brown-rice-raw', nudel: 'pasta-raw',
  nudeln: 'pasta-raw', pasta: 'pasta-raw', spaghetti: 'pasta-raw', penne: 'pasta-raw', fusilli: 'pasta-raw', rigatoni: 'pasta-raw',
  tagliatelle: 'pasta-raw', farfalle: 'pasta-raw', makkaroni: 'pasta-raw', linguine: 'pasta-raw', spirelli: 'pasta-raw',
  eier: 'egg', ei: 'egg', joghurt: 'yogurt-35', jogurt: 'yogurt-35', naturjoghurt: 'yogurt-35', quark: 'magerquark', kase: 'gouda',
  brot: 'wholegrain-bread', toast: 'toast', ol: 'sunflower-oil', linsen: 'lentils-raw', kichererbsen: 'chickpeas-can',
  kidneybohnen: 'kidney-beans-can', mais: 'corn-can', erbsen: 'peas-frozen', kartoffel: 'potato-raw', kartoffeln: 'potato-raw',
  tomaten: 'tomato', tomate: 'tomato', cherrytomaten: 'tomato', paprika: 'bell-pepper', tofu: 'tofu', wraps: 'wrap', wrap: 'wrap',
  tortillas: 'wrap', sahne: 'cream', frischkase: 'cream-cheese', streukase: 'grated-cheese', reibekase: 'grated-cheese',
  mehl: 'flour', chips: 'chips', schokolade: 'milk-chocolate', schoki: 'milk-chocolate', hafer: 'oats', salat: 'lettuce',
  pizza: 'pizza-margherita', beeren: 'berries-frozen', 'gehackte tomaten': 'canned-tomatoes', dosentomaten: 'canned-tomatoes',
  saft: 'orange-juice', bohnen: 'green-beans', pommes: 'oven-fries', eis: 'ice-cream', kekse: 'butter-biscuits', nusse: 'mixed-nuts',
  whey: 'whey-powder', proteinpulver: 'whey-powder', hafermilch: 'oat-drink', sojamilch: 'soy-drink', mandelmilch: 'almond-drink',
  zwiebel: 'onion', zwiebeln: 'onion', karotten: 'carrot', mohren: 'carrot', bananen: 'banana', apfel: 'apple', marmelade: 'jam',
  hack: 'beef-mince-raw', hackfleisch: 'beef-mince-raw', fisch: 'pollock-raw', lachs: 'salmon-raw', wasser: 'water', bier: 'beer', kaffeebohnen: 'coffee-black', philadelphia: 'cream-cheese', exquisa: 'cream-cheese'
};

// Lebensmittel ohne Nährwerte in der Datenbank, mit Kategorie (Wortende)
const MORE_FOOD = [
  [/(gewurz|gewurze|salz|pfeffer|essig|paprikapulver|currypulver|curry|kurkuma|zimt|oregano|basilikum|krauter|petersilie|schnittlauch|thymian|rosmarin|muskat|kummel|chiliflocken|vanillezucker|backpulver|natron|hefe|speisestarke|starke|bruhe|bruhwurfel|aroma|sirup|sauce|sosse|sossen|dressing|ol|aufstrich|senf|relish|sriracha|tabasco|sojasauce|nutella|creme)$/, 'sauce'],
  [/(saft|schorle|limo|limonade|cola|bier|wein|sekt|tee|kaffee|espresso|kakao|drink|wasser|sprudel|energy)$/, 'drink'],
  [/(mehl|flocken|nudel|nudeln|pasta|reis|brot|brotchen|semmel|semmeln|breze|brezen|toast|musli|cornflakes|griess|couscous|bulgur|teig|wraps|knodel|spatzle|gnocchi)$/, 'grain'],
  [/(kase|joghurt|jogurt|quark|milch|sahne|butter|skyr|pudding|margarine|ayran|kefir|mascarpone|burrata)$/, 'dairy'],
  [/(salat|gemuse|obst|beeren|kohl|ruben|bohnen|pilze|fruchte|apfel|trauben|melone|feigen|sellerie|fenchel|mangold|pak choi|chili|peperoni|limette|limetten|zitronen|granatapfel|sprossen)$/, 'veg'],
  [/(schokolade|schoko|kekse|keks|riegel|chips|flips|bonbon|bonbons|gummibarchen|nusse|nuss|mandeln|kerne|cracker|popcorn|kuchen|waffeln|pralinen|sussigkeiten|snack|snacks)$/, 'snack'],
  [/(tofu|linsen|wurst|wurstchen|schinken|salami|fisch|hack|falafel|aufschnitt|filet|schnitzel|patty|patties)$/, 'protein'],
  [/(pizza|suppe|eintopf|lasagne|ravioli|maultaschen|fertiggericht)$/, 'other'],
  [/(eis|pommes|fischstabchen|rostis|rosti|wedges)$/, 'frozen']
];
const NOT_FOOD_MORE = [
  'klo', 'wc ', 'sonnenmilch', 'korpermilch', 'reinigungs', 'haarol', 'babyol', 'badesalz', 'streusalz', 'gluhbirne', 'teelicht',
  'geschirr', 'filter', 'papier', 'folie', 'lappen', 'besen', 'eimer', 'kabel', 'watte', 'kondom', 'zahn', 'haar', 'nagel',
  'entkalker', 'medikament', 'ibuprofen', 'tablette', 'blumenerde', 'dunger', 'kocher', 'schaumer', 'waschpulver', 'wasche',
  'desinfektion', 'handschuh', 'streichholz', 'grillkohle', 'kohletablette', 'maschine', 'pfanne', 'stift', 'klebe', 'lampe',
  'sonnencreme', 'gesicht', 'parfum', 'hygiene', 'einlagen', 'pads', 'drogerie', 'deckel', 'brotdose', 'flaschenoffner', 'futter'
];
const FOOD_ANYWAY = /blumenkohl\w*|sonnenblumen\w*|kabeljau\w*|erdnusspulver|klosse\w*|(gemuse|reis|asia|nudel) ?pfanne|pfannengemuse|pfannkuchen|(maul|teig|apfel|quark|pizza)tasch\w*|studentenfutter|eiscreme|(schoko|nuss|nougat|kokos|erdnuss|eis)\s?creme|creme fraiche|creme leicht|cremefine|cremig\w*|tuten? |tute$|haarwild|videos?/g;

function isNotFood(norm) {
  const left = ` ${norm.replace(FOOD_ANYWAY, ' ')} `;
  return NON_FOOD.some((w) => left.includes(w === 'deo' ? ' deo' : w)) || NOT_FOOD_MORE.some((w) => left.includes(w));
}

const wordsOf = (name) => normalizeText(name).split(' ').filter((t) => t.length >= 2 && !/^\d/.test(t) && !MATCH_STOP.has(t));
const stem = (w) => (w.length > 4 ? w.replace(/(en|n|s|e)$/, '') : w);

/** Steht das Wort für dieses Lebensmittel? Gleich oder zusammengesetzt mit ihm am Ende: „Bergbauernmilch“ → Milch */
function namesFood(word, food) {
  const w = stem(word);
  return [food.name.replace(/\(.*?\)/g, ''), ...(food.aliases || [])].some((n) => normalizeText(n).split(' ')
    .some((x) => x.length >= 3 && !FILLER.has(x) && (stem(x) === w || (x.length >= 4 && w.endsWith(stem(x))))));
}

const FILLER = new Set([
  'roh', 'gekocht', 'gegart', 'gebraten', 'frisch', 'natur', 'light', 'fettarm', 'trocken', 'getrocknet', 'mit', 'ohne', 'und', 'der',
  'rot', 'rote', 'weiss', 'weisse', 'grun', 'grune', 'braun', 'schwarz', 'schwarze', 'fett', 'high', 'protein', 'veganes', 'vegane', 'veganer',
  'vollkorn', 'mager', 'dose', 'glas', 'becher', 'halb', 'ganz', 'light', 'zero', 'art', 'pulver', 'gemahlen', 'extra', 'fest', 'mini'
]);

const foodCache = new Map();

/** Lebensmittel, das wirklich so heißt | null */
export function strictFood(name) {
  const key = normalizeText(name);
  if (!foodCache.has(key)) foodCache.set(key, key ? lookup(key) : null);
  return foodCache.get(key);
}

function lookup(norm) {
  const words = wordsOf(norm);
  const core = words.filter((w) => !FILLER.has(w));
  const phrase = words.join(' ');
  if (isNotFood(norm)) return null;
  if (WORDS[phrase]) return findFood(WORDS[phrase]);
  const same = searchFoods(phrase, { limit: 12 }).find((f) => wordsOf(f.name.replace(/\(.*?\)|,.*$/g, '')).join(' ') === phrase);
  if (same) return same;
  if (core.length === 1 && words.length > 1 && !/rot|weiss|grun|schwarz/.test(phrase)) {
    const all = searchFoods(phrase, { limit: 1 })[0];
    if (all && namesFood(core[0], all)) return all;
    if (WORDS[core[0]]) return findFood(WORDS[core[0]]);
  }
  if (!core.length) return null;
  const last = core[core.length - 1];
  const hit = searchFoods(phrase, { limit: 6 }).find((f) => core.every((w) => namesFood(w, f)) || (normalizeText(f.name).split(' ')[0] === stem(last)));
  if (hit) return hit;
  for (const w of core.slice().reverse()) {
    if (WORDS[w]) return findFood(WORDS[w]);
    const one = [w, stem(w)].flatMap((q) => searchFoods(q, { limit: 6 })).find((f) => namesFood(w, f));
    if (one) return one;
    const tail = Object.keys(WORDS).filter((x) => x.length >= 4 && w.endsWith(x)).sort((a, b) => b.length - a.length)[0];
    if (tail) return findFood(WORDS[tail]);
  }
  return null;
}

const learned = () => (Array.isArray(store.settings().pantryWords) ? store.settings().pantryWords : []);

/** Lebensmittel? true/false, null = unbekanntes Wort */
export function isEdible(name) {
  const norm = normalizeText(name);
  if (!norm) return false;
  if (learned().includes(norm)) return true;
  if (isNotFood(norm)) return false;
  if (strictFood(name) || MORE_FOOD.some(([re]) => wordsOf(norm).some((w) => re.test(w)))) return true;
  if (store.all('customFoods').some((f) => normalizeText(f.name) === norm)) return true;
  return null;
}

// ---------- Kategorien ----------

export const CATS = [
  { id: 'veg', label: 'Obst & Gemüse' },
  { id: 'dairy', label: 'Milch, Käse & Eier' },
  { id: 'grain', label: 'Nudeln, Reis & Brot' },
  { id: 'protein', label: 'Tofu & Hülsenfrüchte' },
  { id: 'frozen', label: 'Tiefkühl' },
  { id: 'snack', label: 'Snacks & Nüsse' },
  { id: 'sauce', label: 'Soßen, Öl & Gewürze' },
  { id: 'drink', label: 'Getränke' },
  { id: 'other', label: 'Sonstiges' }
];
const CAT_OF = {
  'Fleisch & Geflügel': 'protein', Fisch: 'protein', 'Milchprodukte & Eier': 'dairy', 'Brot & Backwaren': 'grain',
  'Getreide, Nudeln & Reis': 'grain', Obst: 'veg', Gemüse: 'veg', 'Hülsenfrüchte & Tofu': 'protein', 'Nüsse & Samen': 'snack',
  'Fette & Öle': 'sauce', 'Snacks & Süßes': 'snack', Getränke: 'drink', 'Saucen & Aufstriche': 'sauce'
};
const CAT_FIX = {
  butter: 'dairy', margarine: 'dairy', 'ice-cream': 'frozen', sugar: 'sauce', 'cocoa-powder': 'sauce', 'rice-cakes': 'snack',
  'peanut-butter': 'sauce', 'almond-butter': 'sauce', 'cashew-butter': 'sauce', 'hazelnut-butter': 'sauce', tahini: 'sauce',
  applesauce: 'snack', 'oven-fries': 'frozen', edamame: 'frozen', fries: 'frozen'
};
const FROZEN = /\btk\b|tiefkuhl|tiefgekuhlt|gefroren|gefrier/;

export function pantryCat(p) {
  if (CATS.some((c) => c.id === p.cat)) return p.cat;   // selbst gewählt
  const norm = normalizeText(p.name);
  if (isNotFood(norm)) return 'other';
  if (FROZEN.test(norm)) return 'frozen';
  const more = (own) => { const hit = MORE_FOOD.find(([re]) => wordsOf(norm).some((w) => re.test(w))); return hit ? hit[1] : own; };
  const food = pantryFood(p);
  if (!food) return more('other');
  if (FROZEN.test(normalizeText(food.name)) && !/erbsen/.test(norm)) return 'frozen';
  return CAT_FIX[food.id] || CAT_OF[food.cat] || more('other');
}

// ---------- Mengen ----------

/** Lebensmittel zu einem Vorrats-Artikel: gespeichert, wenn der Name noch passt, sonst nach Namen. */
export function pantryFood(p) {
  const saved = p.foodId ? findFood(p.foodId) : null;
  if (saved && (p.sure || wordsOf(p.name).some((w) => namesFood(w, saved)))) {
    const own = strictFood(p.name);
    return own && !p.sure ? own : saved;
  }
  return strictFood(p.name);
}

/** Lebensmittel zu einer Zutat eines Gerichts */
function itemFood(it) {
  return (it.source === 'db' && it.ref && findFood(it.ref)) || (it.foodId && findFood(it.foodId)) || strictFood(it.name);
}

export function keyOf(food, name) {
  if (!food) return `n:${normalizeText(name)}`;
  const g = SAME_OF.get(food.id);
  return `f:${g ? g.ids[0] : food.id}`;
}

/** 1 g dieses Lebensmittels = x g der gemeinsamen Einkaufsform (gekochter Reis → roher Reis) */
function baseFactor(food) {
  const g = food && SAME_OF.get(food.id);
  if (!g || !g.dry) return 1;
  const base = findFood(g.ids[0]);
  const r = base && base.per100 && base.per100.kcal > 0 ? food.per100.kcal / base.per100.kcal : 1;
  return r < 0.6 || r > 1.7 ? r : 1;
}

// Übliche Packungen in Gramm, wo die Datenbank keine nennt
const PACK = {
  'milk-15': 1000, 'milk-35': 1000, 'milk-skim': 1000, 'oat-drink': 1000, 'oat-drink-barista': 1000, 'soy-drink': 1000, 'soy-drink-vanilla': 1000,
  'almond-drink': 1000, 'pea-drink': 1000, egg: 550, oats: 500, 'oat-bran': 400, muesli: 500, granola: 500, cornflakes: 375, 'rice-raw': 1000, 'brown-rice-raw': 500,
  'pasta-raw': 500, 'couscous-raw': 500, 'bulgur-raw': 500, 'quinoa-raw': 400, 'millet-raw': 500, 'lentils-raw': 500, 'lentils-beluga-raw': 500,
  'lentil-pasta-raw': 250, 'rice-noodles-raw': 250, 'lasagne-sheets-raw': 500, flour: 1000, 'semolina-raw': 500, 'polenta-raw': 500,
  'chickpeas-dry': 500, 'soy-granules': 300, edamame: 400, 'peas-frozen': 750, 'creamed-spinach': 450, 'yogurt-15': 500, 'yogurt-35': 500, 'greek-yogurt': 400,
  'soy-yogurt': 500, parmesan: 200, 'hard-cheese-veg': 150, edamer: 150, emmentaler: 150, 'wholegrain-bread': 500, 'mixed-bread': 750, 'spelt-bread': 500,
  'multigrain-bread': 500, 'protein-bread': 250, toast: 500, 'toast-wholegrain': 500, 'rice-cakes': 100, knaeckebrot: 250, wrap: 370, 'protein-wrap': 240,
  peanuts: 200, almonds: 200, walnuts: 200, cashews: 200, hazelnuts: 200, pistachios: 150, 'mixed-nuts': 200, 'sunflower-seeds': 250, 'pumpkin-seeds': 250,
  chia: 250, flaxseed: 250, sesame: 200, 'coconut-flakes': 200, 'peanut-butter': 350, 'almond-butter': 250, 'cashew-butter': 250, tahini: 300,
  'olive-oil': 500, 'sunflower-oil': 1000, 'rapeseed-oil': 750, 'linseed-oil': 250, 'coconut-oil': 300, margarine: 500, ghee: 250, ketchup: 500, mustard: 200,
  mayonnaise: 250, 'soy-sauce': 150, 'tomato-paste': 200, honey: 500, jam: 340, 'nut-nougat': 400, 'maple-syrup': 250, sugar: 1000, 'cocoa-powder': 250,
  seitan: 200, 'white-wine': 750, 'red-wine': 750, 'orange-juice': 1000, 'apple-juice': 1000, 'multivitamin-juice': 1000, 'whey-powder': 1000
};
const NO_PIECE = /\b(el|tl|portion|packung|becher|glas|dose|scheibe|handvoll|tasse|teller|schussel|schuss|beutel|flasche|tute|schale|box|tasche|kochbeutel|zehe|1 2|1 4|saft)\b/;

function portionG(food, re, not = null) {
  const hits = (food && food.portions ? food.portions : []).filter((p) => { const l = normalizeText(p.label); return re.test(l) && (!not || !not.test(l)); });
  return hits.length ? Math.max(...hits.map((p) => p.g)) : 0;
}

/** Gramm pro Stück (Ei, Zwiebel, Banane) oder 0 */
function pieceG(food) {
  if (!food) return 0;
  if (food.id === 'egg') return 55;
  const list = (food.portions || []).filter((p) => /^1 /.test(p.label) && !NO_PIECE.test(normalizeText(p.label)));
  const plain = list.find((p) => !/klein|gro(ß|ss)/i.test(p.label)) || list[0];
  return plain ? plain.g : 0;
}

/** Gramm pro Packung oder 0 */
function packG(food) {
  if (!food) return 0;
  if (PACK[food.id]) return PACK[food.id];
  const sauce = food.cat === 'Saucen & Aufstriche' || food.id === 'applesauce';
  return portionG(food, sauce ? /packung|becher|dose|beutel|flasche|schale|kugel|rolle|glas/ : /packung|becher|dose|beutel|flasche|schale|kugel|rolle/, /^1 2 /);
}

const MASS = { g: 1, ml: 1, kg: 1000, l: 1000, cl: 10 };
const numDe = (s) => { const v = Number(String(s).replace(',', '.')); return Number.isFinite(v) ? v : null; };

/** Gramm pro Einheit bei gezählten Sachen („2 Dosen“, „6 Stk“) oder 0 */
function unitG(food, unit) {
  const u = normalizeText(unit);
  if (!u || u === 'stk') return pieceG(food) || packG(food);
  const word = { pck: 'packung', packungen: 'packung', dosen: 'dose', glaser: 'glas', flaschen: 'flasche' }[u] || u;
  const own = word === 'glas' && food && /milk|drink|juice/.test(food.id) ? 0 : portionG(food, new RegExp(`\\b${word}\\b`), /^1 2 /);
  return own || packG(food);
}

/** „2 × 500 g“, „1 kg“, „6 Stk“ → { g, per, mass } | null, wenn die Menge fehlt oder nicht umrechenbar ist */
function parseAmount(p, food) {
  const s = cleanSpaces(`${p.qty || ''} ${p.unit || ''}`).toLowerCase();
  let m = /^([\d.,]+)\s*[×x]\s*([\d.,]+)\s*(kg|g|ml|cl|l)$/.exec(s);
  if (m) { const a = numDe(m[1]); const b = numDe(m[2]); return a === null || b === null ? null : { g: a * b * MASS[m[3]], mass: m[3] }; }
  m = /^(\d+\/\d+|[\d.,]+)\s*([a-zäöüß]*)\.?$/.exec(s);
  if (!m) return null;
  const n = m[1].includes('/') ? Number(m[1].split('/')[0]) / Number(m[1].split('/')[1]) : numDe(m[1]);
  if (n === null || !Number.isFinite(n)) return null;
  const unit = normUnit(m[2]);
  if (MASS[unit]) return { g: n * MASS[unit], mass: unit };
  if (!unit && n >= 20) return { g: n, mass: 'g' };   // „500“ ohne Einheit
  const per = unitG(food, unit);
  return per > 0 ? { g: n * per, per, unit: m[2] ? p.unit : 'Stk' } : null;
}

/** Menge eines Artikels in Gramm | null = unbekannt */
export function amountOf(p) {
  const a = parseAmount(p, pantryFood(p));
  return a ? a.g : null;
}

const round2 = (v) => Math.round(v * 100) / 100;

/** Neue Grammzahl in der Schreibweise des Artikels: aus „1 kg“ wird „920 g“, aus „6 Stk“ „4 Stk“. */
function writeAmount(p, g) {
  const a = parseAmount(p, pantryFood(p));
  if (a && a.per) return { qty: fmtQtyNum(round2(g / a.per)), unit: a.unit || 'Stk' };
  const ml = a && ['ml', 'l', 'cl'].includes(a.mass);
  if (g >= 1000) return { qty: fmtQtyNum(round2(g / 1000)), unit: ml ? 'l' : 'kg' };
  return { qty: fmtQtyNum(Math.round(g)), unit: ml ? 'ml' : 'g' };
}

// ---------- Bestand ----------

/** Vorrat nach Lebensmittel: Map key → [{ p, food, g (Einkaufsform) | null }], was bald abläuft zuerst */
function stockIndex() {
  const map = new Map();
  const late = (p) => (isValidISO(p.expires) ? p.expires : '9999');
  store.all('pantry').slice().sort((a, b) => late(a).localeCompare(late(b))).forEach((p) => {
    const food = pantryFood(p);
    const a = parseAmount(p, food);
    const key = keyOf(food, p.name);
    if (!map.has(key)) map.set(key, []);
    map.get(key).push({ p, food, g: a ? a.g * baseFactor(food) : null });
  });
  return map;
}

const isWater = (food, name) => (food && food.id === 'water') || /^(leitungs)?wasser\b/.test(normalizeText(name));

/** Bedarf mehrerer Gerichte. dishes: [Zutaten[]] → Map key → { key, food, name, g } */
export function needsOf(dishes) {
  const stock = stockIndex();
  const out = new Map();
  dishes.forEach((items) => (items || []).forEach((it) => {
    const have = (x) => stock.has(keyOf(itemFood(x), x.name));
    const pick = !have(it) && Array.isArray(it.alts) ? it.alts.find(have) || it : it;   // eine Alternative im Vorrat geht auch
    const food = itemFood(pick);
    const g = Number(pick.grams) || 0;
    if (!(g > 0) || isWater(food, pick.name)) return;
    const key = keyOf(food, pick.name);
    const cur = out.get(key) || { key, food: food ? shopFood(food) : null, name: pick.name, g: 0 };
    cur.g += g * baseFactor(food);
    out.set(key, cur);
  }));
  return out;
}

// ---------- Einkaufen ----------

/** Was man kauft: gekocht → roh, sonst dasselbe */
function shopFood(food) {
  const g = SAME_OF.get(food.id);
  if (!g) return food;
  const cooked = /(cooked|boiled|baked|fried|mashed|scrambled)/.test(food.id);
  return cooked ? findFood(g.ids[0]) : food;
}

const SHOP_NAME = {
  egg: 'Eier', tomato: 'Tomaten', 'potato-raw': 'Kartoffeln', carrot: 'Karotten', onion: 'Zwiebeln', banana: 'Bananen', apple: 'Äpfel',
  'milk-15': 'Milch', 'milk-35': 'Vollmilch', 'yogurt-35': 'Naturjoghurt', 'yogurt-15': 'Naturjoghurt 1,5 %', wrap: 'Wraps', 'bell-pepper': 'Paprika',
  'greek-yogurt': 'Griechischer Joghurt', 'greek-yogurt-light': 'Griechischer Joghurt 0,2 %', broetchen: 'Brötchen', 'hard-cheese-veg': 'Hartkäse gerieben',
  'sweet-potato-raw': 'Süßkartoffeln', cucumber: 'Gurke', 'whey-powder': 'Whey-Proteinpulver', 'veg-broth': 'Gemüsebrühe', lettuce: 'Salat'
};

export function shopName(need) {
  const f = need.food;
  if (!f) return need.name;
  if (SHOP_NAME[f.id]) return SHOP_NAME[f.id];
  return cleanSpaces(f.name
    .replace(/,?\s*(roh|ungekocht|abgetropft|trocken|frisch|getrocknet|geschrotet|geschält|ungekühlt)\b/gi, '')
    .replace(/\((?!Dose|TK|Glas)[^)]*\)/g, '').replace(/\s*,\s*$/, '').replace(/\s+,/g, ','));
}

const LIQUID = /^(milk|oat-drink|soy-drink|almond-drink|pea-drink|buttermilk|cream$|cooking-cream|coconut-milk)|juice/;
const SMALL = new Set(['Fette & Öle', 'Saucen & Aufstriche']);

/** Menge zum Draufschreiben: „4 Stk“, „2 Dosen“, „250 g“; kleine Mengen Öl oder Senf ohne Zahl */
function buyAmount(food, g) {
  if (food && SMALL.has(food.cat) && g < 60 && food.id !== 'butter') return '';
  const can = food && /\(Dose\)/.test(food.name) ? packG(food) : 0;
  if (can) { const n = Math.max(1, Math.ceil(g / can - 0.05)); return n === 1 ? '1 Dose' : `${n} Dosen`; }
  const piece = food && food.cat !== 'Nüsse & Samen' ? pieceG(food) : 0;
  if (piece >= 30 && g / piece > 0.2) return `${Math.max(1, Math.ceil(g / piece - 0.1))} Stk`;
  const r = g >= 100 ? Math.ceil(g / 10 - 0.05) * 10 : Math.ceil(g / 5 - 0.05) * 5;
  const ml = food && LIQUID.test(food.id);
  return r >= 1000 ? `${fmtQtyNum(round2(r / 1000))} ${ml ? 'l' : 'kg'}` : `${Math.max(5, r)} ${ml ? 'ml' : 'g'}`;
}

export function buyText(need, g) {
  const name = shopName(need);
  const amount = buyAmount(need.food, g / baseFactor(need.food));
  return cleanSpaces(`${amount.includes('Dose') ? name.replace(/\s*\(Dose\)/, '') : name} ${amount}`);
}

/** Lesbare Menge für Hinweise („im Vorrat 400 g“) */
export function amountText(need, g) {
  const v = g / baseFactor(need.food);
  return buyAmount(need.food && !/\(Dose\)/.test(need.food.name) && !SMALL.has(need.food.cat) ? need.food : null, v);
}

const isAuto = (n) => Boolean(n.auto) && n.auto === n.text && n.need && typeof n.need === 'object';
const noteFood = (n) => (isAuto(n) && n.food ? findFood(n.food) : null) || strictFood(parseQuickItem(n.text).name);

function openShopping() {
  const list = shoppingListId();
  return store.where('notes', (n) => n.list === list && !n.done).map((n) => {
    const food = noteFood(n);
    const q = parseQuickItem(n.text);
    const a = parseAmount(q, food);
    return { n, key: isAuto(n) && n.key ? n.key : keyOf(food, q.name), g: a ? a.g * baseFactor(food) : null };
  });
}

/**
 * Was fehlt? → [{ need, key, buy (g), on, gross, have, why }]
 * src: Herkunft ('week:2027-01-04', 'dish:<id>'). Dieselbe Herkunft noch einmal ersetzt ihren Anteil, statt ihn zu verdoppeln.
 * reserved: Map key → g, die der Vorrat vorher noch hergeben muss (geplante Gerichte bis dahin).
 */
export function planBuy(needs, { src, reserved = new Map() } = {}) {
  const stock = stockIndex();
  const listed = openShopping();
  return Array.from(needs.values()).map((need) => {
    const rows = stock.get(need.key) || [];
    const all = rows.reduce((s, r) => s + (r.g || 0), 0);
    const taken = Math.min(all, (reserved.get(need.key) || {}).g || 0);
    const have = all - taken;
    const unknown = rows.some((r) => r.g === null);
    const notes = listed.filter((x) => x.key === need.key);
    const auto = notes.find((x) => isAuto(x.n));
    const others = auto ? Object.entries(auto.n.need).reduce((s, [k, v]) => s + (k === src ? 0 : Number(v) || 0), 0) : 0;
    const gross = need.g + others;
    const tiny = Math.max(5, need.g * 0.04);
    const buy = gross - have > tiny ? gross - have : 0;
    const manual = notes.find((x) => !isAuto(x.n));
    const row = { need, key: need.key, gross, have, reserved: taken, others, buy, unknown, note: (auto || manual || {}).n || null, auto: Boolean(auto) };
    if (!buy) return { ...row, on: false, why: 'stock' };
    if (unknown) return { ...row, on: false, why: 'unknown' };
    if (!auto && manual && (manual.g === null || manual.g >= buy - tiny)) return { ...row, on: false, why: 'listed' };
    return { ...row, on: true, why: '' };
  }).sort((a, b) => Number(b.on) - Number(a.on) || shopName(a.need).localeCompare(shopName(b.need), 'de'));
}

/** Auswahl auf die Einkaufsliste setzen → { count, undo } */
export function applyBuy(rows, src) {
  const list = shoppingListId();
  const before = [];
  const added = [];
  const keep = new Map(rows.filter((r) => r.on).map((r) => [r.key, r]));
  const save = (n) => { const c = store.get('notes', n.id); if (c) before.push({ ...c }); return c; };
  // Was diese Herkunft früher gebraucht hat und jetzt nicht mehr braucht, kommt wieder runter.
  openShopping().filter((x) => isAuto(x.n) && x.n.need[src] && !keep.has(x.key)).forEach((x) => {
    const c = save(x.n);
    const need = { ...c.need };
    delete need[src];
    const left = Object.values(need).reduce((s, v) => s + (Number(v) || 0), 0);
    const row = rows.find((r) => r.key === x.key);
    const food = c.food ? findFood(c.food) : null;
    const g = left - (row ? row.have : 0);
    if (left > 0 && g > 0) { const text = buyText({ food, name: c.name || c.text }, g); store.update('notes', c.id, { need, text, auto: text }); } else store.remove('notes', c.id);
  });
  keep.forEach((r) => {
    const g = r.buy || r.gross;
    const text = buyText(r.need, g);
    const data = { text, auto: text, key: r.key, food: r.need.food ? r.need.food.id : '', name: r.need.name };
    const cur = r.note ? store.get('notes', r.note.id) : null;
    if (cur && !cur.done) {
      save(cur);
      store.update('notes', cur.id, { ...data, need: { ...(r.auto ? cur.need : {}), [src]: r.need.g } });
    } else {
      added.push(store.add('notes', { list, done: false, note: '', pinned: false, due: '', ...data, need: { [src]: r.need.g } }).id);
    }
  });
  return {
    count: keep.size,
    undo: () => {
      store.removeMany('notes', added.filter((id) => store.get('notes', id)));
      before.forEach((n) => { if (store.get('notes', n.id)) store.update('notes', n.id, n); else store.restore('notes', n); });
    }
  };
}

// ---------- Einkauf erledigt → Vorrat ----------

/** Abgehakten Eintrag der Einkaufsliste in den Vorrat legen. Nur Lebensmittel. → { name, text } | { unknown } | null */
export function stockNote(id, { force = false } = {}) {
  const n = store.get('notes', id);
  if (!n || n.stock || !isShoppingList(store.get('noteLists', n.list))) return null;
  const q = parseQuickItem(n.text);
  const auto = isAuto(n);
  const edible = auto || force ? true : isEdible(q.name);
  if (edible === null) return { unknown: q.name };
  if (!edible || !q.name) return null;
  const food = noteFood(n);
  if (isWater(food, q.name)) return null;
  let qty = q.qty;
  let unit = q.unit;
  let approx = false;
  const pack = packG(food);
  const a = parseAmount(q, food);
  if (pack && !a && !qty) {   // ohne Menge: übliche Packung annehmen
    ({ qty, unit } = gramsText(food, pack));
    approx = true;
  } else if (pack && auto && a && a.mass) {   // die App schreibt den Bedarf auf, gekauft werden ganze Packungen
    const full = Math.ceil(a.g / pack - 0.02) * pack;
    approx = full !== a.g;
    ({ qty, unit } = gramsText(food, full));
  } else if (!qty && pieceG(food) && stem(normalizeText(q.name)) === stem(normalizeText(food.name.split(/[ ,(]/)[0])) && !/(en|ln|rn)$/.test(q.name)) {
    qty = '1';
    unit = 'Stk';
  }
  const fresh = { qty, unit, approx };
  const key = keyOf(food, q.name);
  const same = store.all('pantry').find((p) => !isValidISO(p.expires) && keyOf(pantryFood(p), p.name) === key);
  let stock;
  let item;
  if (same) {
    const was = { qty: same.qty || '', unit: same.unit || '', approx: Boolean(same.approx) };
    const old = parseAmount(same, pantryFood(same));
    const add = parseAmount(fresh, food);
    const sum = old && add ? { ...writeAmount(same, old.g + add.g * baseFactor(food) / baseFactor(pantryFood(same))), approx: was.approx || approx } : (qty ? fresh : was);
    item = store.update('pantry', same.id, { ...sum, addedAt: todayISO() });
    stock = { id: same.id, qty: item.qty, unit: item.unit, was };
  } else {
    item = store.add('pantry', {
      name: auto ? shopName({ food, name: n.name || q.name }).replace(/\s*\(Dose\)/, '') : q.name[0].toUpperCase() + q.name.slice(1),
      foodId: food ? food.id : '', sure: auto && Boolean(food), ...fresh, addedAt: todayISO(), note: '', expires: ''
    });
    stock = { id: item.id, qty: item.qty || '', unit: item.unit || '', was: null };
  }
  store.update('notes', id, { stock });
  return { name: item.name, text: pantryQty(item) };
}

function gramsText(food, g) {
  const ml = food && (LIQUID.test(food.id) || food.cat === 'Getränke');
  if (food && food.id === 'egg') return { qty: fmtQtyNum(Math.round(g / 55)), unit: 'Stk' };
  return g >= 1000 ? { qty: fmtQtyNum(round2(g / 1000)), unit: ml ? 'l' : 'kg' } : { qty: fmtQtyNum(Math.round(g)), unit: ml ? 'ml' : 'g' };
}

/** Haken wieder weg: Der Einkauf geht aus dem Vorrat zurück, solange dort nichts geändert wurde. */
export function unstockNote(id) {
  const n = store.get('notes', id);
  if (!n || !n.stock) return;
  const p = store.get('pantry', n.stock.id);
  if (p && (p.qty || '') === n.stock.qty && (p.unit || '') === n.stock.unit) {
    if (n.stock.was) store.update('pantry', p.id, n.stock.was);
    else store.remove('pantry', p.id);
  }
  store.update('notes', id, { stock: null });
}

/** Nach dem Abhaken: einräumen und kurz Bescheid sagen. quiet: nur der Text, ohne Meldung */
export function afterCheck(id, done, { quiet = false } = {}) {
  if (!done) { unstockNote(id); return ''; }
  const r = stockNote(id);
  if (!r) return '';
  if (r.unknown) {
    toast(`„${r.unknown}“ kenne ich nicht, steht nicht im Vorrat`, {
      actionText: 'Ist Essen',
      onAction: () => {
        store.setSetting('pantryWords', [...new Set([...learned(), normalizeText(r.unknown)])]);
        const n = store.get('notes', id);
        if (n && n.done) stockNote(id, { force: true });
      }
    });
    return '';
  }
  const text = `Im Vorrat: ${r.name}${r.text ? `, ${r.text}` : ''}`;
  if (!quiet) toast(text, { duration: 2000 });
  return text;
}

/** „≈ 500 g“, „6 Stk“, '' ohne Menge */
export function pantryQty(p) {
  const t = cleanSpaces(`${p.qty || ''} ${p.unit || ''}`);
  return t && p.approx ? `ca. ${t}` : t;
}

// ---------- Kochen ----------

/** Welche Zutaten sind da? → Namen im Vorrat (für den Hinweis im Gericht-Fenster) */
export function inStock(items) {
  const stock = stockIndex();
  const names = (items || []).map((it) => (stock.get(keyOf(itemFood(it), it.name)) || []).find((r) => r.g !== null)).filter(Boolean).map((r) => r.p.name);
  return [...new Set(names)];
}

/** Zutaten eines gegessenen Gerichts aus dem Vorrat nehmen. used: [{ p: Artikel-ID, g, n: Name }] (g in der Form des Artikels) */
export function takeForDish(items) {
  const needs = new Map();
  (items || []).forEach((it) => {
    const food = itemFood(it);
    const g = (Number(it.grams) || 0) * baseFactor(food);
    const key = keyOf(food, it.name);
    if (g > 0) needs.set(key, (needs.get(key) || 0) + g);
  });
  const stock = stockIndex();
  const used = [];
  needs.forEach((need, key) => {
    let left = need;
    (stock.get(key) || []).forEach((r) => {
      if (r.g === null || left <= 0.5) return;
      const take = Math.min(left, r.g);
      left -= take;
      const f = baseFactor(r.food);
      const rest = (r.g - take) / f;
      used.push({ p: r.p.id, g: Math.round(take / f * 10) / 10, n: r.p.name });
      if (rest < Math.max(3, (r.g / f) * 0.01)) store.remove('pantry', r.p.id);
      else store.update('pantry', r.p.id, writeAmount(r.p, rest));
    });
  });
  return used;
}

/** Verbrauchtes zurücklegen (Rückgängig, Eintrag gelöscht oder geändert). */
export function giveBack(used) {
  (Array.isArray(used) ? used : []).forEach(({ p: id, g, n }) => {
    const p = store.get('pantry', id);
    if (p) {
      const a = amountOf(p);
      if (a !== null) store.update('pantry', id, writeAmount(p, a + g));
      return;
    }
    const food = strictFood(n);
    store.restore('pantry', { id, name: n, foodId: food ? food.id : '', ...gramsText(food, g), addedAt: todayISO(), note: '', expires: '' });
  });
}
