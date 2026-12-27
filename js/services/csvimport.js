// Finanzen – CSV-Import & Kategorisierung (rein lokal, kein Netzwerk, kein DOM außer readFileText).
//
//   parseCsv(text, { delimiter }?)            → string[][]  (BOM, Anführungszeichen, ; , Tab, Zeilenumbrüche in Feldern)
//   detectDelimiter(text)                     → ';' | ',' | '\t'
//   detectFormat(rows)                        → Mapping (Bank, Kopfzeile, Spalten) | null
//   toTransactions(rows, mapping, accountId, report?) → [{ date, amount, payee, purpose, category, accountId, hash }]
//   extractBalance(rows, mapping)             → { date, value } | null   (Saldo-Spalte bzw. Kontostand in der Präambel)
//   readFileText(file)                        → Promise<string>  (UTF-8, bei kaputten Umlauten windows-1252)
//   categorize(tx, rules)                     → Kategorie-ID (eigene finRules haben Vorrang vor eingebauten Schlüsselwörtern)
//   CATEGORIES, categoryById(id), isTransferCategory(id), isIncomeCategory(id)
//   normText(s), payeeKey(payee), prettyPayee(payee), derivePayee(text), parseAmount(raw, decimal), parseDate(raw)

/* ------------------------------------------------------------------ */
/* Kategorien                                                          */
/* ------------------------------------------------------------------ */

export const CATEGORIES = Object.freeze([
  // Ausgaben
  { id: 'groceries', label: 'Lebensmittel', icon: 'cart', color: '#30d158', kind: 'expense' },
  { id: 'drugstore', label: 'Drogerie', icon: 'droplet', color: '#5ad1c8', kind: 'expense' },
  { id: 'restaurant', label: 'Restaurant & Café', icon: 'coffee', color: '#ff9f0a', kind: 'expense' },
  { id: 'mensa', label: 'Mensa', icon: 'utensils', color: '#ffb340', kind: 'expense' },
  { id: 'alcohol', label: 'Alkohol & Bars', icon: 'beer', color: '#e0a526', kind: 'expense' },
  { id: 'transport', label: 'Transport & ÖPNV', icon: 'map-pin', color: '#0a84ff', kind: 'expense' },
  { id: 'car', label: 'Auto & Tanken', icon: 'car', color: '#5e9eff', kind: 'expense' },
  { id: 'rent', label: 'Wohnen & Miete', icon: 'home', color: '#bf5af2', kind: 'expense' },
  { id: 'utilities', label: 'Nebenkosten & Strom', icon: 'zap', color: '#ffd60a', kind: 'expense' },
  { id: 'phone', label: 'Handy & Internet', icon: 'smartphone', color: '#64d2ff', kind: 'expense' },
  { id: 'subscriptions', label: 'Abos & Digitales', icon: 'film', color: '#ff375f', kind: 'expense' },
  { id: 'shopping', label: 'Shopping', icon: 'shopping-bag', color: '#ff6482', kind: 'expense' },
  { id: 'clothing', label: 'Kleidung', icon: 'shirt', color: '#da8fff', kind: 'expense' },
  { id: 'health', label: 'Gesundheit & Apotheke', icon: 'pill', color: '#ff453a', kind: 'expense' },
  { id: 'fitness', label: 'Fitness & Sport', icon: 'dumbbell', color: '#32d2a0', kind: 'expense' },
  { id: 'education', label: 'Bildung & Uni', icon: 'graduation-cap', color: '#6e7bff', kind: 'expense' },
  { id: 'leisure', label: 'Freizeit & Ausgehen', icon: 'music', color: '#ff8fab', kind: 'expense' },
  { id: 'travel', label: 'Reisen', icon: 'sun', color: '#40c8e0', kind: 'expense' },
  { id: 'insurance', label: 'Versicherungen', icon: 'shield-check', color: '#8e9bb0', kind: 'expense' },
  { id: 'savings', label: 'Sparen & Investieren', icon: 'piggy-bank', color: '#66d4cf', kind: 'expense' },
  { id: 'fees', label: 'Gebühren', icon: 'receipt', color: '#a2845e', kind: 'expense' },
  { id: 'gifts', label: 'Geschenke', icon: 'gift', color: '#ff7a5c', kind: 'expense' },
  { id: 'cash', label: 'Bargeld', icon: 'banknote', color: '#98a3ad', kind: 'expense' },
  { id: 'other', label: 'Sonstiges', icon: 'tag', color: '#8e8e93', kind: 'expense' },
  // Einnahmen
  { id: 'salary', label: 'Gehalt & Lohn', icon: 'briefcase', color: '#30d158', kind: 'income' },
  { id: 'bafoeg', label: 'BAföG', icon: 'landmark', color: '#34c3a0', kind: 'income' },
  { id: 'parents', label: 'Eltern', icon: 'heart', color: '#ff6482', kind: 'income' },
  { id: 'scholarship', label: 'Stipendium', icon: 'star', color: '#ffd60a', kind: 'income' },
  { id: 'refund', label: 'Erstattung', icon: 'undo', color: '#64d2ff', kind: 'income' },
  { id: 'interest', label: 'Zinsen & Dividenden', icon: 'trending-up', color: '#66d4cf', kind: 'income' },
  { id: 'income-other', label: 'Sonstige Einnahmen', icon: 'euro', color: '#7fd88f', kind: 'income' },
  // Neutral (zählt weder als Einnahme noch als Ausgabe)
  { id: 'transfer', label: 'Umbuchung', icon: 'repeat', color: '#8e8e93', kind: 'transfer' }
]);

const CAT_MAP = new Map(CATEGORIES.map((c) => [c.id, c]));
// Auch home.js wertet diese Namen als Umbuchung (zählen nicht als Ausgabe)
const TRANSFER_IDS = new Set(['transfer', 'umbuchung', 'umbuchungen', 'übertrag', 'uebertrag', 'internal', 'intern']);

/** Kategorie-Objekt; unbekannte IDs bleiben erhalten (Label = ID), leere → „Ohne Kategorie“. */
export function categoryById(id) {
  const key = String(id ?? '');
  if (CAT_MAP.has(key)) return CAT_MAP.get(key);
  if (TRANSFER_IDS.has(key.toLowerCase())) return CAT_MAP.get('transfer');
  return { id: key, label: key || 'Ohne Kategorie', icon: 'tag', color: '#8e8e93', kind: 'unknown' };
}

export function isTransferCategory(id) {
  return TRANSFER_IDS.has(String(id ?? '').toLowerCase());
}

export function isIncomeCategory(id) {
  const c = CAT_MAP.get(String(id ?? ''));
  return Boolean(c && c.kind === 'income');
}

/** Ausgaben ohne „Sparen & Investieren“: Das Geld ist ja nicht weg. */
export function isExpenseCategory(id) {
  const c = CAT_MAP.get(String(id ?? ''));
  return Boolean(c && c.kind === 'expense' && c.id !== 'savings');
}

export function isInvestCategory(id) {
  return String(id ?? '') === 'savings';
}

/* ------------------------------------------------------------------ */
/* Text-Normalisierung                                                 */
/* ------------------------------------------------------------------ */

/** Kleinbuchstaben, Umlaute → ae/oe/ue/ss, Akzente weg, Satzzeichen → Leerzeichen. */
export function normText(s) {
  let t = String(s ?? '').toLowerCase()
    .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss');
  try { t = t.normalize('NFKD').replace(/[\u0300-\u036f]/g, ''); } catch (e) { /* ältere Engines */ }
  return t.replace(/[^a-z0-9]+/g, ' ').trim();
}

const PAYEE_STOP = new Set([
  'gmbh', 'mbh', 'ag', 'se', 'kg', 'co', 'ohg', 'ug', 'ek', 'ev', 'e', 'v', 'gbr', 'kgaa', 'inc', 'ltd', 'llc', 'bv', 'b', 'nv',
  'sarl', 's', 'a', 'r', 'l', 'sa', 'sca', 'et', 'cie', 'plc', 'ab', 'as', 'oy', 'spa', 'srl', 'limited', 'holding', 'haftungsbeschraenkt',
  'und', 'the', 'der', 'die', 'das', 'fuer', 'von', 'zu', 'bei', 'mit', 'im', 'in', 'am', 'an', 'of', 'and',
  'sagt', 'danke', 'markt', 'maerkte', 'filiale', 'fil', 'nr', 'nummer', 'deutschland', 'germany', 'europe', 'eu', 'de', 'com', 'www',
  'international', 'payments', 'payment', 'services', 'service', 'digital', 'online', 'retail', 'marketplace', 'mktp', 'store', 'shop',
  'pp', 'paypal', 'sumup', 'zettle', 'izettle', 'stripe', 'kartenzahlung', 'lastschrift', 'ueberweisung', 'gutschrift', 'dauerauftrag',
  'sepa', 'basislastschrift', 'folgelastschrift', 'erstlastschrift', 'debitk', 'visa', 'mastercard', 'girocard', 'ec', 'pos', 'kauf',
  'zahlung', 'umsatz', 'end', 'to', 'ref', 'mref', 'cred', 'eref', 'kref', 'svwz', 'abwa', 'abwe', 'iban', 'bic', 'nicht', 'angegeben'
]);

/** Kurzer Schlüssel zum Gruppieren nach Empfänger: 'REWE Markt GmbH' → 'rewe'. */
export function payeeKey(payee) {
  let raw = String(payee ?? '');
  raw = raw.split('//')[0];
  const all = normText(raw).split(' ');
  if (all[0] === 'kartenzahlung' && /^\d{6,}$/.test(all[1] || '')) return all.slice(0, 2).join(' ');   // Händler ohne Namen: Nummer des Kartenlesers
  const words = all.filter((w) => w && !PAYEE_STOP.has(w) && !/\d/.test(w) && w.length > 1);
  // Bleibt nichts übrig (sehr kurze Namen), zählt der ganze Name ohne Ziffern
  return (words.length ? words : all.filter((w) => w && !/\d/.test(w))).slice(0, 2).join(' ');
}

/** Lesbarer Empfängername für Fragen/Listen: 'REWE SAGT DANKE. 4711' → 'Rewe'. */
export function prettyPayee(payee) {
  const raw = String(payee ?? '').split('//')[0].replace(/\s+/g, ' ').trim();
  if (!raw) return '';
  const cleaned = raw
    .replace(/\b(sagt danke|gmbh( & co\.? kg)?|mbh|ag|se|kg|e\.? ?k\.?|e\.? ?v\.?|s\.? ?a\.? ?r\.? ?l\.?|s\.c\.a\.?|b\.? ?v\.?|ltd\.?|inc\.?|llc|et cie)\b\.?/gi, ' ')
    .replace(/\b(fil(iale)?\.?\s*)?\d[\d\s./-]*$/i, '')
    .replace(/[.,;:\s\-–]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim() || raw;
  const short = cleaned.length > 32 ? `${cleaned.slice(0, 31).trim()}…` : cleaned;
  // GROSSBUCHSTABEN-Namen etwas freundlicher darstellen; kurze Akronyme (DB, MVV, H&M) bleiben.
  if (short === short.toUpperCase() && /[A-ZÄÖÜ]{5,}/.test(short)) {
    return short.toLowerCase().replace(/(^|[\s\-/&])([a-zäöü])/g, (m, a, b) => a + b.toUpperCase());
  }
  return short;
}

/**
 * Lesbarer Händler. Bei PayPal steht er nur im Verwendungszweck: „… Ihr Einkauf bei Spotify“ → 'Spotify'.
 * Manche Kartenzahlungen haben statt eines Namens nur einen Code: dann zählt die Nummer des Kartenlesers.
 */
export function realMerchant(payee, purpose) {
  const name = String(payee ?? '').trim();
  if (/^[A-Z]\d{8,}$/.test(name)) {
    const terminal = /\b\d{8}\b/.exec(String(purpose ?? ''));
    return `Kartenzahlung ${terminal ? terminal[0] : name.slice(1)}`;
  }
  if (!/paypal/i.test(name)) return name;
  const m = /Ihr Einkauf bei\s+(.+)$/i.exec(String(purpose ?? '').replace(/\s+/g, ' ').trim());
  const shop = m ? m[1].replace(/[\s,.;/-]+$/, '').trim() : '';
  return shop.length > 1 ? shop : name;
}

/** Empfänger aus einem Buchungstext ableiten (comdirect, Commerzbank, fehlende Empfängerspalte). */
export function derivePayee(text) {
  const t = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (!t) return '';
  const tagged = /(?:Auftraggeber|Empf(?:ä|ae)nger|Zahlungspflichtiger|Beg(?:ü|ue)nstigter|Glaeubiger|Gläubiger)\s*:\s*(.+?)(?=\s+(?:Kto\/IBAN|IBAN|BLZ\/BIC|BIC|Buchungstext|Ref\.|End-to-End|Mandat|Verwendungszweck)\b|$)/i.exec(t);
  if (tagged && tagged[1].trim()) return tagged[1].trim().slice(0, 80);
  let head = t.split('//')[0];
  head = head.split(/\s+(?:End-to-End|EREF|MREF|CRED|SVWZ|Mandatsref|Kundenreferenz|Kartenzahlung|Lastschrift|Gläubiger|Glaeubiger|IBAN|BIC|Ref\.|\d{4}-\d{2}-\d{2}|\d{2}\.\d{2}\.\d{2,4})/i)[0];
  head = head.replace(/^(SEPA[- ])?(Lastschrift|Überweisung|Ueberweisung|Gutschrift|Dauerauftrag|Kartenzahlung|Basislastschrift)\s*(von|an)?\s*/i, '');
  const words = head.trim().split(' ').slice(0, 5).join(' ');
  return words.slice(0, 60).trim();
}

/* ------------------------------------------------------------------ */
/* Automatische Kategorisierung                                        */
/* ------------------------------------------------------------------ */

// Reihenfolge ist wichtig: spezifische Treffer zuerst (z. B. „amazon prime“ vor „amazon“, „aldi talk“ vor „aldi“).
// Schlüsselwörter sind normText-normalisiert. Bis 4 Zeichen (oder mit '=') → ganzes Wort, länger → Teilstring.
const EXPENSE_KEYWORDS = [
  ['rent', ['miete', 'mietanteil', 'kaltmiete', 'warmmiete', 'wohnheim', 'mietzahlung', 'mietkaution']],
  ['subscriptions', ['netflix', 'spotify', 'disney', 'amazon prime', 'prime video', 'primevideo', 'apple com bill', 'itunes', 'icloud',
    'google one', 'google storage', 'youtube premium', 'youtubepremium', 'dazn', 'sky deutschland', 'wow tv', 'joyn', 'rtl plus', 'rtl',
    'paramount', 'audible', 'kindle unlimited', 'deezer', 'tidal', 'chatgpt', 'openai', 'patreon', 'twitch', 'playstation plus',
    'xbox game pass', 'nintendo switch online', 'adobe', 'microsoft 365', 'office 365', 'dropbox', 'notion', 'duolingo', 'headspace',
    'google play', 'google payment', 'claude', 'anthropic', 'canva', 'github', 'nordvpn', 'surfshark', 'soundcloud', 'tinder', 'bumble', 'zeit online', 'spiegel', 'crunchyroll', 'magenta tv', 'waipu', 'zattoo', 'readly', 'blinkist']],
  ['phone', ['aldi talk', 'lidl connect', 'telekom', 'vodafone', 'o2', 'telefonica', '1und1', '1 1 telecom', '1 1 versatel', 'congstar',
    'fraenk', 'freenet', 'mobilcom', 'drillisch', 'winsim', 'simyo', 'ay yildiz', 'lebara', 'netzclub', 'klarmobil', 'pyur',
    'unitymedia', 'm net', 'netcologne', 'kabel deutschland', 'mobilfunk', 'handyvertrag', 'dsl']],
  ['mensa', ['studierendenwerk', 'studentenwerk', 'mensa', 'stw', 'cafeteria', 'studierendenservice']],
  ['fitness', ['mcfit', 'fitx', 'urban sports', 'urbansports', 'clever fit', 'cleverfit', 'john reed', 'fitness first', 'kieser',
    'injoy', 'easyfit', 'fitstar', 'gym', 'fitness', 'tennis', 'fussballclub', 'sportclub', 'sportverein', 'hochschulsport', 'unisport', 'zhs', 'decathlon', 'sportscheck',
    'myprotein', 'esn', 'foodspring', 'bodylab', 'more nutrition', 'boulder', 'kletterhalle', 'schwimmbad', 'egym', 'gymondo']],
  ['health', ['apotheke', 'apo', 'docmorris', 'medpex', 'arzt', 'zahnarzt', 'aerzte', 'praxis', 'klinik', 'krankenhaus', 'optiker',
    'fielmann', 'apollo optik', 'physiotherapie', 'physio', 'labor', 'sanitaetshaus', 'zuzahlung']],
  ['insurance', ['versicherung', 'allianz', 'huk', 'axa', 'ergo', 'debeka', 'signal iduna', 'generali', 'r v', 'devk', 'gothaer', 'wgv',
    'cosmos direkt', 'cosmosdirekt', 'haftpflicht', 'hausrat', 'techniker krankenkasse', 'aok', 'barmer', 'dak', 'ikk', 'krankenkasse',
    'krankenversicherung', 'hansemerkur', 'hanse merkur', 'getsafe', 'wefox', 'arag', 'provinzial', 'lvm', 'continentale', 'zurich']],
  ['savings', ['sparplan', 'trade republic', 'traderepublic', 'scalable', 'flatex', 'smartbroker', 'justtrade', 'etf', 'wertpapier',
    'depot', 'tagesgeld', 'festgeld', 'bausparkasse', 'bausparen', 'vermoegenswirksam', 'raisin', 'weltsparen', 'bitpanda',
    'coinbase', 'sparkonto', 'sparbuch', 'finanzen net zero', 'quirion', 'whitebox', 'growney']],
  ['rent', ['vermieter', 'hausverwaltung', 'wohnungsbau', 'vonovia', 'deutsche wohnen',
    'leg wohnen', 'gewobag', 'degewo', 'howoge', 'gesobau', 'wbm', 'wohnungsgenossenschaft', 'untermiete', 'immobilien']],
  ['car', ['aral', 'shell', 'esso', 'jet', 'totalenergies', 'total tankstelle', 'agip', 'avia', 'star tankstelle', 'tankstelle', 'omv',
    'orlen', 'hem', 'adac', 'parkhaus', 'parken', 'parkster', 'easypark', 'apcoa', 'kfz', 'werkstatt', 'atu', 'reifen', 'autowasch',
    'carglass', 'tuev', 'dekra', 'kfz steuer']],
  ['utilities', ['stadtwerke', 'strom', 'gas', 'eon', 'e on', 'vattenfall', 'enbw', 'rwe', 'tibber', 'ostrom', 'octopus energy',
    'lichtblick', 'yello', 'polarstern', 'naturstrom', 'swm', 'rundfunk', 'beitragsservice', 'ard zdf', 'gez', 'nebenkosten',
    'wasserversorgung', 'abfall', 'energie']],
  ['education', ['semesterbeitrag', 'rueckmeldung', 'universitaet', 'uni', 'hochschule', 'lmu', 'rwth', 'studiengebuehr',
    'studienbeitrag', 'studienkolleg', 'bibliothek', 'udemy', 'coursera', 'studydrive', 'lehrbuch', 'springer', 'vhs', 'sprachkurs',
    'fernuni', 'copyshop', 'repetitorium', 'schulungen']],
  ['drugstore', ['dm', 'dm drogerie', 'dm fil', 'rossmann', 'mueller drogerie', 'budni', 'drogerie']],
  ['travel', ['booking com', 'airbnb', 'hotel', 'hostel', 'expedia', 'ryanair', 'easyjet', 'eurowings', 'lufthansa', 'condor', 'wizz',
    'tuifly', 'tui', 'opodo', 'hrs', 'trivago', 'ferienwohnung', 'jugendherberge', 'djh', 'flughafen', 'motel one', 'meininger', 'ibis',
    'a o hotels', 'hostelworld', 'omio', 'trainline', 'check24 reise']],
  ['restaurant', ['uber eats', 'ubereats', 'lieferando', 'wolt', 'deliveroo', 'mcdonalds', 'mc donalds', 'burger king', 'kfc', 'subway',
    'starbucks', 'vapiano', 'dominos', 'pizza', 'restaurant', 'ristorante', 'trattoria', 'cafe', 'caffe', 'coffee', 'kaffee', 'bistro',
    'imbiss', 'doener', 'kebab', 'sushi', 'backwerk', 'baeckerei', 'backhaus', 'bakery', 'kamps', 'ditsch', 'balzac', 'einstein',
    'tim hortons', 'five guys', 'hans im glueck', 'osteria', 'block house', 'nordsee', 'dean david', 'gastro', 'brauhaus', 'wirtshaus',
    'bubble tea', 'eiscafe', 'too good to go', 'burger', 'pizzeria', 'losteria', 'l osteria', 'enchilada', 'peter pane', 'asia', 'thai', 'grill',
    'ramen', 'pokebowl', 'gelato', 'gelateria', 'eisdiele', 'backstube', 'backfactory', 'le crobag', 'yormas', 'rischart', 'hofpfisterei', 'ihle', 'mcd',
    'selecta', 'kantine', 'gasthaus', 'gasthof', 'steakhouse', 'streetfood', 'food truck', 'espresso', 'sushibar', 'snackbar', 'saftbar']],
  ['alcohol', ['getraenkemarkt', 'getraenke', 'trinkgut', 'fristo', 'spirituosen', 'schnaps', 'whisky', 'weinhandlung', 'weinhandel', 'vinothek',
    'jacques wein', 'brauerei', 'brewery', 'brewdog', 'taproom', 'kneipe', 'pub', 'bar', 'irish pub', 'cocktail', 'shisha', 'nachtclub',
    'diskothek', 'disco', 'biergarten', 'bierhalle', 'oktoberfest', 'spaeti', 'spaetkauf']],
  ['transport', ['db vertrieb', 'db fernverkehr', 'db regio', 'deutsche bahn', 'bahn', 'db', 'mvv', 'mvg', 'bvg', 'hvv', 'vbb', 'kvb',
    'rmv', 'vrr', 'vvs', 'vgn', 'ssb', 'uestra', 'dvb', 'lvb', 'vrs', 'rnv', 'kvv', 'flixbus', 'flixtrain', 'flix', 'deutschlandticket',
    'd ticket', 'tier', 'lime', 'voi', 'bolt', 'uber', 'free now', 'freenow', 'taxi', 'nextbike', 'call a bike', 'miles', 'share now',
    'sixt share', 'oepnv', 'nahverkehr', 'verkehrsbetriebe', 'verkehrsverbund', 'fahrkarte', 'busticket', 'logpay', 'handyticket', 'hansecom', 'bahn de', 'blablacar',
    'avv', 'rvo', 'inselbahn', 'emmy', 'bird rides', 'dott']],
  ['groceries', ['rewe', 'edeka', 'aldi', 'lidl', 'netto', 'penny', 'kaufland', '=real', 'norma', 'tegut', 'globus', 'nahkauf',
    'denns', 'alnatura', 'bio company', 'marktkauf', 'famila', 'combi', 'konsum', 'nah und gut', 'flink', 'gorillas', 'getir',
    'picnic', 'knuspr', 'supermarkt', 'lebensmittel', 'asia markt', 'feneberg', 'v markt', 'hit markt', 'basic bio', 'dennree', 'wasgau', 'cap markt', 'frischemarkt', 'bioladen', 'wochenmarkt', 'metzgerei', 'hofladen']],
  ['clothing', ['h m', 'hm', 'zara', 'primark', 'c a', 'uniqlo', 'mango', 'bershka', 'pull bear', 'new yorker', 'snipes', 'foot locker',
    'jd sports', 'deichmann', 'tk maxx', 'peek cloppenburg', 'jack jones', 's oliver', 'tom tailor', 'esprit', 'adidas', 'nike', 'puma',
    'asos', 'about you', 'kik', 'takko', 'vinted', 'humana', 'bonprix', 'hollister', 'levis', 'calzedonia', 'hunkemoeller']],
  ['shopping', ['amazon', 'amzn', 'zalando', 'otto gmbh', 'otto versand', 'otto de', 'ebay', 'kleinanzeigen', 'mediamarkt', 'media markt',
    'saturn', 'ikea', 'temu', 'shein', 'aliexpress', 'galaxus', 'notebooksbilliger', 'cyberport', 'conrad', 'thalia', 'hugendubel',
    'tchibo', '=action', 'tedi', 'butlers', 'obi', 'hornbach', 'bauhaus', 'toom', 'hellweg', 'apple store', 'apple retail', 'douglas',
    'flaconi', 'galeria', 'karstadt', 'jysk', 'xxxl', 'poco', 'kaufhaus', 'woolworth', 'nanu nana', '=expert', 'euronics', 'klarna', 'notino', 'parfum', 'parfuem', 'etsy', 'alibaba', 'refurbed', 'back market',
    'rebuy', 'momox', 'medion', 'alternate', 'mindfactory', 'schuhe24', 'westwing', 'home24', 'depot online']],
  ['leisure', ['kino', 'cinemaxx', 'cineplex', 'uci', 'cinestar', 'yorck', 'theater', 'museum', 'konzert', 'eventim', 'ticketmaster',
    'reservix', 'bowling', 'escape', 'steam', 'valve', 'epic games', 'riot games', 'blizzard', 'xsolla', 'g2a', 'instant gaming', 'eneba', 'lotto', 'tipico', 'bwin', 'playstation store', 'nintendo eshop', 'freizeitpark', 'zoo', 'tierpark', 'festival',
    'lasertag', 'minigolf', 'therme', 'spielhalle', 'eintritt', 'tickets']],
  ['gifts', ['geschenk', 'spende', 'spenden', 'gofundme', 'betterplace', 'unicef', 'wwf', 'greenpeace', 'aerzte ohne grenzen', 'caritas',
    'brot fuer die welt', 'fleurop', 'blumen', 'gutschein']],
  ['fees', ['kontofuehrung', 'entgelt', 'gebuehr', 'gebuehren', 'sollzins', 'dispo', 'auslandseinsatz', 'fremdwaehrung', 'kartengebuehr',
    'jahresgebuehr', 'mahngebuehr', 'bearbeitungsgebuehr', 'rechnungsabschluss', 'abschlussposten', 'porto']],
  ['cash', ['bargeld', 'geldautomat', 'geldautomaten', 'atm', 'bargeldauszahlung', 'barauszahlung', 'auszahlung ga', 'ga', 'gaa', 'cash',
    'bargeldabhebung']]
];

const INCOME_KEYWORDS = [
  ['bafoeg', ['bafoeg', 'bafog', 'bundesausbildungsfoerderung', 'ausbildungsfoerderung', 'bafoeg amt']],
  ['scholarship', ['stipendium', 'deutschlandstipendium', 'studienstiftung', 'erasmus', 'daad', 'begabtenfoerderung', 'konrad adenauer',
    'friedrich ebert', 'hans boeckler', 'heinrich boell', 'rosa luxemburg', 'avicenna', 'cusanuswerk', 'studienwerk', 'stiftung']],
  ['salary', ['gehalt', 'lohn', 'bezuege', 'verguetung', 'minijob', 'werkstudent', 'hiwi', 'arbeitslohn', 'salary', 'payroll',
    'lohnabrechnung', 'entgeltabrechnung', 'aushilfe', 'honorar']],
  ['interest', ['zinsen', 'zins', 'zinsgutschrift', 'habenzins', 'dividende', 'ausschuettung', 'kapitalertrag', 'interest', 'dividend']],
  ['refund', ['erstattung', 'rueckerstattung', 'rueckzahlung', 'retoure', 'refund', 'storno', 'rueckbuchung', 'cashback', 'erstattet',
    'gutschrift retoure', 'rueckueberweisung', 'steuererstattung', 'finanzamt']],
  ['parents', ['mama', 'papa', 'eltern', 'taschengeld', 'unterhalt', 'kindergeld', 'familienkasse', 'mutter', 'vater', 'oma', 'opa']]
];

const TRANSFER_KEYWORDS = ['umbuchung', 'uebertrag', 'eigenes konto', 'eigene konten', 'kontouebertrag', 'eigenuebertrag',
  'transfer to own', 'own account', 'uebertrag auf', 'uebertrag von', 'kreditkartenabrechnung', 'kreditkarte ausgleich',
  'abrechnung kreditkarte', 'ausgleich kreditkarte', 'bankgutschrift auf paypal', 'paypal bankgutschrift', 'aufladung paypal'];

// Händlercode einer Kartenzahlung (MCC) → Kategorie, falls der Name nichts verrät.
const MCC = [
  [[5411, 5422, 5441, 5451, 5499], 'groceries'], [[5462, 5811, 5812, 5814], 'restaurant'], [[5813, 5921], 'alcohol'], [[5912, 8011, 8021, 8043, 8062, 8099, 5122], 'health'],
  [[4111, 4112, 4121, 4131, 4789], 'transport'], [[5541, 5542, 5532, 5533, 7523, 7538, 7542], 'car'], [[4814, 4816, 4899], 'phone'],
  [[5815, 5817, 5818, 5967, 5968, 7372, 7841], 'subscriptions'], [[5611, 5621, 5631, 5641, 5651, 5655, 5661, 5691, 5699, 7296], 'clothing'],
  [[5311, 5310, 5331, 5399, 5200, 5251, 5712, 5719, 5722, 5732, 5734, 5931, 5942, 5943, 5945, 5964, 5969, 5999, 5977], 'shopping'],
  [[5940, 5941, 7941, 7997, 7991], 'fitness'], [[5816, 7832, 7922, 7929, 7932, 7933, 7993, 7994, 7996, 7998, 7999], 'leisure'],
  [[4411, 4511, 4722, 7011, 7032, 7033, 7512, 7513], 'travel'], [[8211, 8220, 8241, 8244, 8249, 8299], 'education'], [[4900], 'utilities'],
  [[5960, 6300], 'insurance'], [[6010, 6011], 'cash'], [[9211, 9222, 9311, 9399, 9402], 'fees'], [[5947, 5992, 8398], 'gifts']
];
const MCC_MAP = new Map(MCC.flatMap(([codes, cat]) => codes.map((c) => [String(c), cat])));

// Eigene Einteilung der Sparkasse (CSV, Spalte „Kategorie“), nur als Hinweis, wenn sonst nichts passt.
const BANK_CATS = { bargeld: 'cash', bekleidung: 'clothing', einkaeufe: 'shopping', 'freiz unterh': 'leisure', 'gesund welln': 'health', 'lebensm drog': 'groceries',
  mobilitaet: 'transport', 'sport hobby': 'fitness', 'steuern geb': 'fees', telekommunik: 'phone' };

// '=wort' erzwingt Ganzwort-Treffer (z. B. '=action' trifft nicht 'transaction').
function kwMatch(hay, kw) {
  if (kw[0] === '=') return hay.includes(` ${kw.slice(1)} `);
  if (kw.length <= 4) return hay.includes(` ${kw} `);
  return hay.includes(kw);
}

function findIn(hay, list) {
  for (const [cat, kws] of list) {
    for (const kw of kws) if (kwMatch(hay, kw)) return cat;
  }
  return null;
}

/** Prüft eine eigene Regel { match, field:'payee'|'purpose'|'any', category } gegen eine Buchung. */
export function ruleMatches(rule, tx) {
  if (!rule || !rule.category) return false;
  const out = Number(tx && tx.amount) < 0;
  if (isIncomeCategory(rule.category) && out) return false;   // Regel für Einnahmen gilt nicht für Zahlungen an dieselbe Person
  if (rule.sign && (rule.sign === 'out') !== out) return false;
  if (rule.min && Math.abs(Number(tx && tx.amount) || 0) < Number(rule.min)) return false;
  const m = normText(rule.match);
  if (!m) return false;
  // WG-Miete: genau diese Person, nicht „Hotel Mariental“ bei einer Mitbewohnerin namens Marie
  if (rule.wg) return (payeeKey(tx && tx.payee) || normText(tx && tx.purpose).split(' ').filter((w) => !/\d/.test(w)).slice(0, 2).join(' ')) === m;
  const field = rule.field === 'purpose' || rule.field === 'any' ? rule.field : 'payee';
  const payee = ` ${normText(tx && tx.payee)} `;
  const purpose = ` ${normText(tx && tx.purpose)} `;
  const hay = field === 'payee' ? payee : field === 'purpose' ? purpose : `${payee}${purpose}`;
  if (hay.includes(` ${m} `) || (m.length > 4 && hay.includes(m))) return true;
  // Schlüssel-Vergleich (z. B. „rewe“ ↔ „REWE SAGT DANKE 4711“)
  return field !== 'purpose' && payeeKey(tx && tx.payee) === m;
}

/**
 * Kategorie einer Buchung bestimmen. Eigene Regeln (finRules) haben Vorrang – die zuletzt
 * geänderte Regel gewinnt –, danach eingebaute Schlüsselwörter, sonst Sonstiges / Sonstige Einnahmen.
 */
export function categorize(tx, rules = []) {
  const amount = Number(tx && tx.amount) || 0;
  const list = Array.isArray(rules) ? rules.slice().sort((a, b) => (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0)) : [];
  const hits = list.filter((r) => ruleMatches(r, tx));
  if (hits.some((r) => r.wg)) return 'rent';   // ausdrücklich eingerichtet und mit Mindestbetrag, geht vor
  if (amount > 0) {
    // Kommt Geld herein, gilt eine Ausgaben-Regel nur für Erstattungen (Retoure), nicht für Unterhalt von derselben Person.
    // net: ausdrücklich verrechnen, z. B. Mietanteil der Mitbewohner → senkt die Miete
    const own = hits.find((r) => r.net || isIncomeCategory(r.category) || isTransferCategory(r.category));
    if (own) return String(own.category);
    const auto = autoCategory(tx, amount);
    return auto === 'refund' && hits[0] ? String(hits[0].category) : auto;
  }
  if (hits[0]) return String(hits[0].category);
  return autoCategory(tx, amount);
}

/** Kategorie ohne eigene Regeln: Schlüsselwörter, Händlercode, Einteilung der Bank. */
function autoCategory(tx, amount) {
  const hay = ` ${normText(`${tx && tx.payee ? tx.payee : ''} ${tx && tx.purpose ? tx.purpose : ''}`)} `;
  if (TRANSFER_KEYWORDS.some((kw) => kwMatch(hay, kw))) return 'transfer';
  if (amount > 0) {
    const inc = findIn(hay, INCOME_KEYWORDS);
    if (inc) return inc;
    const exp = findIn(hay, EXPENSE_KEYWORDS);
    if (exp === 'savings') return 'transfer';
    if (exp === 'rent') return 'rent';   // Mietanteil von Mitbewohnern: senkt die eigene Miete
    if (exp) return 'refund';
    if (/^lohn|gehalt/.test(normText(tx && tx.kind))) return 'salary';
    return 'income-other';
  }
  const kind = normText(tx && tx.kind);
  if (kind.startsWith('bargeldauszahlung')) return 'cash';
  const exp = findIn(hay, EXPENSE_KEYWORDS);
  return exp || MCC_MAP.get(String((tx && tx.mcc) || '')) || BANK_CATS[normText(tx && tx.bankCat)] || (kind === 'abschluss' ? 'fees' : 'other');
}

/* ------------------------------------------------------------------ */
/* CSV-Parsing                                                         */
/* ------------------------------------------------------------------ */

export function stripBom(text) {
  return String(text ?? '').replace(/^\uFEFF/, '');
}

function countOutsideQuotes(line, ch) {
  let n = 0;
  let q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') q = !q;
    else if (c === ch && !q) n++;
  }
  return n;
}

/** Trennzeichen erkennen: das Zeichen mit der häufigsten gleichbleibenden Anzahl pro Zeile (Präambel egal). */
export function detectDelimiter(text) {
  const lines = stripBom(text).split(/\r\n|\n|\r/).filter((l) => l.trim()).slice(0, 60);
  let best = ';';
  let bestScore = -1;
  [';', '\t', ','].forEach((d) => {
    const counts = lines.map((l) => countOutsideQuotes(l, d)).filter((c) => c > 0);
    if (!counts.length) return;
    const freq = new Map();
    counts.forEach((c) => freq.set(c, (freq.get(c) || 0) + 1));
    let mode = 0;
    let modeN = 0;
    freq.forEach((n, c) => { if (n > modeN || (n === modeN && c > mode)) { mode = c; modeN = n; } });
    const score = modeN * 100 + Math.min(mode, 40);
    if (score > bestScore) { bestScore = score; best = d; }
  });
  return best;
}

/** CSV → Zeilen (Array von Zellen-Strings, getrimmt). Leere Zeilen entfallen. */
export function parseCsv(text, { delimiter } = {}) {
  const src = stripBom(text);
  const d = delimiter || detectDelimiter(src);
  const rows = [];
  let row = [];
  let cell = '';
  let q = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (q) {
      if (c === '"') {
        if (src[i + 1] === '"') { cell += '"'; i++; } else { q = false; }
      } else {
        cell += c;
      }
      continue;
    }
    if (c === '"') {
      q = true;
    } else if (c === d) {
      row.push(cell);
      cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += c;
    }
  }
  if (cell !== '' || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows
    .map((r) => r.map((x) => x.replace(/\u00a0/g, ' ').trim()))
    .filter((r) => r.some((x) => x !== ''));
}

/* ------------------------------------------------------------------ */
/* Zahlen & Daten                                                      */
/* ------------------------------------------------------------------ */

/**
 * Betrag parsen: '-1.234,56', '1.234,56 €', '+12,5', '-12.50', '1,234.56', '12,34-', '(12,00)'.
 * decimal: 'comma' | 'dot' | 'auto'. Ungültig → null.
 */
export function parseAmount(raw, decimal = 'auto') {
  if (typeof raw === 'number') return Number.isFinite(raw) ? Math.round(raw * 100) / 100 : null;
  let s = String(raw ?? '').trim();
  if (!s) return null;
  let neg = false;
  s = s.replace(/[\u2212\u2013]/g, '-');
  if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); }
  s = s.replace(/EUR|€|USD|\$|CHF|GBP|£/gi, '').replace(/[\s\u00a0\u202f']/g, '');
  if (s.endsWith('-')) { neg = !neg; s = s.slice(0, -1); }
  if (s.startsWith('+')) s = s.slice(1);
  if (s.startsWith('-')) { neg = !neg; s = s.slice(1); }
  if (!s || !/^[\d.,]+$/.test(s) || !/\d/.test(s)) return null;
  const lc = s.lastIndexOf(',');
  const ld = s.lastIndexOf('.');
  let num;
  if (lc >= 0 && ld >= 0) {
    num = lc > ld ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  } else if (lc >= 0) {
    const multi = s.indexOf(',') !== lc;
    const thousands = multi || (decimal === 'dot' && /^\d{1,3}(,\d{3})+$/.test(s));
    num = thousands ? s.replace(/,/g, '') : s.replace(',', '.');
  } else if (ld >= 0) {
    const multi = s.indexOf('.') !== ld;
    const threeAfter = /^\d{1,3}\.\d{3}$/.test(s);
    const thousands = multi || (decimal !== 'dot' && threeAfter);
    num = thousands ? s.replace(/\./g, '') : s;
  } else {
    num = s;
  }
  const v = Number(num);
  if (!Number.isFinite(v)) return null;
  return Math.round((neg ? -v : v) * 100) / 100;
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

function validYmd(y, m, d) {
  if (!(y >= 1970 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31)) return null;
  const dt = new Date(y, m - 1, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) return null;
  return `${y}-${pad2(m)}-${pad2(d)}`;
}

function fullYear(yy) {
  const n = Number(yy);
  if (String(yy).length === 4) return n;
  const nowYY = new Date().getFullYear() % 100;
  return n <= nowYY + 5 ? 2000 + n : 1900 + n;
}

/** Datum parsen: 'TT.MM.JJJJ', 'TT.MM.JJ', 'JJJJ-MM-TT' (auch mit Uhrzeit), 'TT/MM/JJJJ'. → ISO | null */
export function parseDate(raw) {
  const s = String(raw ?? '').trim();
  if (!s) return null;
  let m = /^(\d{1,2})\.(\d{1,2})\.(\d{4}|\d{2})(?!\d)/.exec(s);
  if (m) return validYmd(fullYear(m[3]), Number(m[2]), Number(m[1]));
  m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?!\d)/.exec(s);
  if (m) return validYmd(Number(m[1]), Number(m[2]), Number(m[3]));
  m = /^(\d{4})\/(\d{1,2})\/(\d{1,2})(?!\d)/.exec(s);
  if (m) return validYmd(Number(m[1]), Number(m[2]), Number(m[3]));
  m = /^(\d{1,2})\/(\d{1,2})\/(\d{4}|\d{2})(?!\d)/.exec(s);
  if (m) {
    const a = Number(m[1]);
    const b = Number(m[2]);
    const y = fullYear(m[3]);
    if (b > 12 && a <= 12) return validYmd(y, a, b); // MM/TT/JJJJ (US)
    return validYmd(y, b, a);
  }
  m = /^(\d{1,2})-(\d{1,2})-(\d{4})(?!\d)/.exec(s);
  if (m) return validYmd(Number(m[3]), Number(m[2]), Number(m[1]));
  return null;
}

/* ------------------------------------------------------------------ */
/* Bank-Erkennung                                                      */
/* ------------------------------------------------------------------ */

/** Kopfzeilen-Name normalisieren: 'Betrag (EUR)' → 'betrageur', 'Zahlungsempfänger*in' → 'zahlungsempfaengerin'. */
export function normHeader(s) {
  return normText(s).replace(/ /g, '');
}

const DATE_HEAD = /^(buchungstag|buchungsdatum|buchung|datum|date|bookingdate|valuta|valutadatum|wertstellung|belegdatum|transaktionsdatum|umsatztag|buchungsdatumvaluta)$/;
const AMOUNT_HEAD = /(betrag|umsatz|amount|brutto|netto|^soll$|^haben$|^summe$|^wert$|^value$)/;

function findIdx(heads, ...cands) {
  for (const c of cands) {
    const i = heads.indexOf(c);
    if (i >= 0) return i;
  }
  return -1;
}

function findIdxRe(heads, re, exclude = []) {
  for (let i = 0; i < heads.length; i++) {
    if (exclude.includes(i)) continue;
    if (re.test(heads[i])) return i;
  }
  return -1;
}

/** Kopfzeile finden (Präambel von Sparkasse/ING/DKB/comdirect überspringen). */
export function findHeaderRow(rows) {
  const limit = Math.min(rows.length, 60);
  for (let r = 0; r < limit; r++) {
    const heads = rows[r].map(normHeader);
    const filled = heads.filter(Boolean).length;
    if (filled < 3) continue;
    const hasDate = heads.some((x) => DATE_HEAD.test(x) || /datum|date|buchungstag/.test(x));
    const hasAmount = heads.some((x) => AMOUNT_HEAD.test(x));
    if (hasDate && hasAmount) return r;
  }
  // Fallback: erste Zeile mit der häufigsten Spaltenzahl
  const freq = new Map();
  rows.slice(0, 200).forEach((r) => freq.set(r.length, (freq.get(r.length) || 0) + 1));
  let mode = 0;
  let modeN = 0;
  freq.forEach((n, len) => { if (len >= 2 && (n > modeN || (n === modeN && len > mode))) { mode = len; modeN = n; } });
  const idx = rows.findIndex((r) => r.length === mode);
  return idx >= 0 ? idx : 0;
}

const EMPTY_COLS = () => ({
  date: -1, amount: -1, payee: -1, purpose: -1,
  payeeAlt: -1, sign: -1, debit: -1, credit: -1, balance: -1, status: -1, type: -1, currency: -1, kind: -1, bankCat: -1
});

// Bank-Signaturen: test(heads, preamble) → Spalten. Reihenfolge: spezifisch → allgemein.
const BANKS = [
  {
    id: 'sparkasse-camt', label: 'Sparkasse (CSV-CAMT)',
    test: (h) => h.includes('auftragskonto') && h.includes('beguenstigterzahlungspflichtiger') && h.some((x) => x.startsWith('glaeubigerid')),
    cols: (h) => ({ date: findIdx(h, 'buchungstag'), amount: findIdx(h, 'betrag'), payee: findIdx(h, 'beguenstigterzahlungspflichtiger'),
      purpose: findIdx(h, 'verwendungszweck'), status: findIdx(h, 'info'), currency: findIdx(h, 'waehrung'),
      kind: findIdx(h, 'buchungstext'), bankCat: findIdx(h, 'kategorie') }),
    decimal: 'comma'
  },
  {
    id: 'sparkasse-mt940', label: 'Sparkasse (MT940)',
    test: (h) => h.includes('auftragskonto') && h.includes('beguenstigterzahlungspflichtiger'),
    cols: (h) => ({ date: findIdx(h, 'buchungstag'), amount: findIdx(h, 'betrag'), payee: findIdx(h, 'beguenstigterzahlungspflichtiger'),
      purpose: findIdx(h, 'verwendungszweck'), status: findIdx(h, 'info'), currency: findIdx(h, 'waehrung') }),
    decimal: 'comma'
  },
  {
    id: 'ing', label: 'ING',
    test: (h, pre) => h.includes('auftraggeberempfaenger') && (h.includes('buchung') || pre.includes(' ing ')),
    cols: (h) => ({ date: findIdx(h, 'buchung', 'buchungstag'), amount: findIdx(h, 'betrag'), payee: findIdx(h, 'auftraggeberempfaenger'),
      purpose: findIdx(h, 'verwendungszweck'), balance: findIdx(h, 'saldo'), currency: findIdx(h, 'waehrung') }),
    extra: (h) => [findIdx(h, 'notiz')].filter((i) => i >= 0),
    decimal: 'comma'
  },
  {
    id: 'dkb', label: 'DKB',
    test: (h) => h.includes('buchungsdatum') && (h.includes('zahlungsempfaengerin') || h.includes('zahlungsempfaenger')) && h.some((x) => x.startsWith('zahlungspflichtige')),
    cols: (h) => ({ date: findIdx(h, 'buchungsdatum'), amount: findIdxRe(h, /^betrag/), payee: findIdx(h, 'zahlungsempfaengerin', 'zahlungsempfaenger'),
      payeeAlt: findIdxRe(h, /^zahlungspflichtige/), purpose: findIdx(h, 'verwendungszweck'), status: findIdx(h, 'status') }),
    decimal: 'comma'
  },
  {
    id: 'dkb-alt', label: 'DKB (alt)',
    test: (h) => h.includes('auftraggeberbeguenstigter') && h.includes('betrageur'),
    cols: (h) => ({ date: findIdx(h, 'buchungstag'), amount: findIdx(h, 'betrageur'), payee: findIdx(h, 'auftraggeberbeguenstigter'),
      purpose: findIdx(h, 'verwendungszweck') }),
    extra: (h) => [findIdx(h, 'buchungstext')].filter((i) => i >= 0),
    decimal: 'comma'
  },
  {
    id: 'dkb-visa', label: 'DKB Kreditkarte',
    test: (h) => h.includes('belegdatum') && h.includes('beschreibung') && h.includes('betrageur'),
    cols: (h) => ({ date: findIdx(h, 'belegdatum'), amount: findIdx(h, 'betrageur'), payee: findIdx(h, 'beschreibung'), purpose: -1 }),
    decimal: 'comma'
  },
  {
    id: 'n26', label: 'N26',
    test: (h) => h.includes('bookingdate') && h.includes('partnername'),
    cols: (h) => ({ date: findIdx(h, 'bookingdate'), amount: findIdxRe(h, /^amount/), payee: findIdx(h, 'partnername'),
      purpose: findIdx(h, 'paymentreference'), type: findIdx(h, 'type') }),
    decimal: 'dot'
  },
  {
    id: 'n26-alt', label: 'N26',
    test: (h) => h.includes('datum') && h.includes('empfaenger') && h.includes('transaktionstyp') && h.includes('betrageur'),
    cols: (h) => ({ date: findIdx(h, 'datum'), amount: findIdx(h, 'betrageur'), payee: findIdx(h, 'empfaenger'), purpose: findIdx(h, 'verwendungszweck') }),
    decimal: 'dot'
  },
  {
    id: 'comdirect', label: 'comdirect',
    test: (h) => h.includes('vorgang') && h.includes('buchungstext') && h.some((x) => x.startsWith('umsatzin')),
    cols: (h) => ({ date: findIdx(h, 'buchungstag'), amount: findIdxRe(h, /^umsatzin/), payee: -1, purpose: findIdx(h, 'buchungstext') }),
    payeeFromText: true,
    decimal: 'comma'
  },
  {
    id: 'commerzbank', label: 'Commerzbank',
    test: (h) => h.includes('umsatzart') && h.includes('buchungstext') && h.includes('betrag'),
    cols: (h) => ({ date: findIdx(h, 'buchungstag'), amount: findIdx(h, 'betrag'), payee: -1, purpose: findIdx(h, 'buchungstext'),
      currency: findIdx(h, 'waehrung') }),
    payeeFromText: true,
    decimal: 'comma'
  },
  {
    id: 'volksbank', label: 'Volksbank / Raiffeisenbank',
    test: (h) => h.includes('namezahlungsbeteiligter') && h.includes('betrag'),
    cols: (h) => ({ date: findIdx(h, 'buchungstag'), amount: findIdx(h, 'betrag'), payee: findIdx(h, 'namezahlungsbeteiligter'),
      purpose: findIdx(h, 'verwendungszweck'), balance: findIdx(h, 'saldonachbuchung'), currency: findIdx(h, 'waehrung') }),
    decimal: 'comma'
  },
  {
    id: 'volksbank-alt', label: 'Volksbank / Raiffeisenbank (alt)',
    test: (h) => h.includes('empfaengerzahlungspflichtiger') && h.includes('umsatz'),
    cols: (h) => {
      const amount = findIdx(h, 'umsatz');
      const sign = amount >= 0 && amount + 1 < h.length && !h[amount + 1] ? amount + 1 : -1;
      return { date: findIdx(h, 'buchungstag'), amount, sign, payee: findIdx(h, 'empfaengerzahlungspflichtiger'),
        purpose: findIdx(h, 'vorgangverwendungszweck', 'verwendungszweck'), currency: findIdx(h, 'waehrung') };
    },
    decimal: 'comma'
  },
  {
    id: 'c24', label: 'C24 Bank',
    test: (h) => h.includes('transaktionstyp') && h.includes('buchungsdatum') && (h.includes('karteneinsatz') || h.includes('unterkategorie')),
    cols: (h) => ({ date: findIdx(h, 'buchungsdatum'), amount: findIdx(h, 'betrag'), payee: findIdx(h, 'zahlungsempfaenger', 'zahlungsempfaengerin', 'empfaenger'),
      purpose: findIdx(h, 'verwendungszweck'), type: findIdx(h, 'transaktionstyp') }),
    decimal: 'comma'
  },
  {
    id: 'paypal', label: 'PayPal',
    test: (h) => (h.includes('brutto') && h.includes('netto') && h.some((x) => x.startsWith('transaktionscode'))) ||
      (h.includes('gross') && h.includes('net') && h.some((x) => x.startsWith('transactionid'))),
    cols: (h) => ({ date: findIdx(h, 'datum', 'date'), amount: findIdx(h, 'netto', 'net'), payee: findIdx(h, 'name'),
      purpose: findIdx(h, 'betreff', 'subject', 'artikelbezeichnung', 'itemtitle'), status: findIdx(h, 'status'),
      type: findIdx(h, 'typ', 'type', 'beschreibung', 'description'), currency: findIdx(h, 'waehrung', 'currency') }),
    extra: (h) => [findIdx(h, 'hinweis', 'note')].filter((i) => i >= 0),
    decimal: 'auto'
  },
  {
    id: 'traderepublic', label: 'Trade Republic',
    test: (h, pre) => pre.includes('trade republic') || (h.includes('typ') && h.includes('beschreibung') && h.includes('betrag') && h.length <= 8 && !h.includes('buchungstag')),
    cols: (h) => ({ date: findIdx(h, 'datum', 'date', 'buchungsdatum'), amount: findIdx(h, 'betrag', 'amount', 'betrageur'),
      payee: findIdx(h, 'beschreibung', 'description', 'name'), purpose: findIdx(h, 'typ', 'type'),
      balance: findIdx(h, 'saldo', 'kontostand', 'balance') }),
    decimal: 'auto'
  }
];

function guessDecimal(rows, start, col) {
  if (col < 0) return 'comma';
  let comma = 0;
  let dot = 0;
  for (let r = start; r < Math.min(rows.length, start + 200); r++) {
    const v = String(rows[r][col] ?? '').replace(/[^\d.,-]/g, '');
    if (/,\d{1,2}$/.test(v)) comma++;
    else if (/\.\d{1,2}$/.test(v)) dot++;
  }
  return dot > comma ? 'dot' : 'comma';
}

/** Hat kein einziger Betrag der Spalte Nachkommastellen? (Banken schreiben sonst auch 100,00.) */
function noDecimals(rows, start, col) {
  if (col < 0) return false;
  const vals = rows.slice(start).map((r) => String(r[col] ?? '').trim()).filter(Boolean);
  return vals.length > 0 && vals.every((v) => /^[+-]?\d+$/.test(v));
}

function genericCols(h) {
  const cols = EMPTY_COLS();
  cols.date = findIdxRe(h, /^(buchungstag|buchungsdatum|buchung|datum|date|bookingdate|transaktionsdatum|umsatztag)$/);
  if (cols.date < 0) cols.date = findIdxRe(h, /datum|date|buchungstag|valuta|wertstellung/);
  cols.amount = findIdxRe(h, /^(betrag|betrageur|amount|amounteur|umsatz|umsatzineur|betragineur|wert|summe)$/);
  if (cols.amount < 0) cols.amount = findIdxRe(h, /betrag|umsatz|amount/);
  if (cols.amount < 0) {
    cols.debit = findIdxRe(h, /^(soll|sollbetrag|ausgang|ausgaben|debit|lastschrift)/);
    cols.credit = findIdxRe(h, /^(haben|habenbetrag|eingang|einnahmen|credit|gutschrift)/);
  }
  const used = [cols.date, cols.amount, cols.debit, cols.credit];
  cols.payee = findIdxRe(h, /empfaenger|auftraggeber|beguenstigt|zahlungspflichtig|zahlungsbeteiligt|partner|haendler|payee|merchant|counterparty|^name$|gegenkonto(name|inhaber)/, used);
  used.push(cols.payee);
  cols.purpose = findIdxRe(h, /verwendungszweck|zweck|buchungstext|beschreibung|reference|referenz|description|memo|notiz|betreff|details|text/, used);
  cols.balance = findIdxRe(h, /^(saldo|kontostand|balance|saldonachbuchung)$/);
  cols.currency = findIdxRe(h, /^(waehrung|currency)$/);
  cols.status = findIdxRe(h, /^(status|info)$/);
  return cols;
}

/** Signatur der Kopfzeile (zum Merken eigener Zuordnungen). */
export function headerSignature(headers) {
  return (Array.isArray(headers) ? headers : []).map(normHeader).join('|');
}

/**
 * Format erkennen → { bank, label, headerRow, headers, columns, purposeExtra, decimal, payeeFromText, confidence, signature }
 * columns: date, amount, payee, purpose (Pflicht-Zuordnung, -1 = keine) + payeeAlt, sign, debit, credit, balance, status, type, currency.
 * null, wenn die Datei keine Tabelle enthält.
 */
export function detectFormat(rows) {
  if (!Array.isArray(rows) || !rows.length) return null;
  const headerRow = findHeaderRow(rows);
  const headers = (rows[headerRow] || []).map((x) => String(x ?? ''));
  const heads = headers.map(normHeader);
  const pre = ` ${normText(rows.slice(0, headerRow).map((r) => r.join(' ')).join(' '))} `;
  let bank = null;
  for (const b of BANKS) {
    try {
      if (b.test(heads, pre)) { bank = b; break; }
    } catch (e) { /* nächste Signatur */ }
  }
  let columns;
  let purposeExtra = [];
  let decimal;
  let payeeFromText = false;
  if (bank) {
    columns = { ...EMPTY_COLS(), ...bank.cols(heads) };
    purposeExtra = bank.extra ? bank.extra(heads) : [];
    payeeFromText = Boolean(bank.payeeFromText);
    decimal = bank.decimal === 'auto' ? guessDecimal(rows, headerRow + 1, columns.amount) : bank.decimal;
  } else {
    columns = genericCols(heads);
    decimal = guessDecimal(rows, headerRow + 1, columns.amount >= 0 ? columns.amount : (columns.debit >= 0 ? columns.debit : columns.credit));
    payeeFromText = columns.payee < 0;
  }
  // Manche Sparkassen-Dateien (vom iPhone geteilt) enthalten Beträge ohne Komma: „-1299“ statt „-12,99“.
  const cents = Boolean(bank) && bank.id.startsWith('sparkasse') && noDecimals(rows, headerRow + 1, columns.amount);
  const hasCore = columns.date >= 0 && (columns.amount >= 0 || columns.debit >= 0 || columns.credit >= 0);
  return {
    bank: bank ? bank.id : 'unknown',
    label: bank ? bank.label : 'Unbekanntes Format',
    headerRow,
    headers,
    columns,
    purposeExtra,
    decimal,
    cents,
    payeeFromText,
    confidence: bank && hasCore ? 'hoch' : hasCore ? 'mittel' : 'niedrig',
    signature: headerSignature(headers)
  };
}

/* ------------------------------------------------------------------ */
/* Umwandeln in Buchungen                                              */
/* ------------------------------------------------------------------ */

const PENDING_RE = /vorgemerkt|pending|ausstehend|offen|in bearbeitung|nicht gebucht|storniert|abgelehnt|denied|cancel/i;
const PAYPAL_FUNDING_RE = /bankgutschrift|abbuchung|bank deposit|transfer to bank|transfer from bank|auf paypal-konto|vom paypal-konto|guthaben aufladen|einzahlung|auszahlung auf bank|umbuchung|withdraw/i;

function cell(row, i) {
  return i >= 0 && i < row.length ? String(row[i] ?? '').trim() : '';
}

/** 32-Bit-FNV-1a → base36 */
function fnv1a(str) {
  let hsh = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    hsh ^= str.charCodeAt(i);
    hsh = Math.imul(hsh, 0x01000193) >>> 0;
  }
  return hsh.toString(36);
}

/** Basis-Hash einer Buchung (ohne Zähler für identische Buchungen am selben Tag). */
export function txBaseHash(tx) {
  const cents = Math.round((Number(tx.amount) || 0) * 100);
  return fnv1a(`${tx.date}|${cents}|${normText(tx.payee)}|${normText(tx.purpose).slice(0, 120)}`);
}

/**
 * Zeilen → Buchungen. report (optional) wird befüllt: { rows, ok, invalid, pending, foreign, zero }.
 * Identische Buchungen in derselben Datei bekommen fortlaufende Hash-Suffixe (#2, #3 …),
 * damit echte Mehrfachkäufe erhalten bleiben und ein erneuter Import trotzdem nichts doppelt anlegt.
 */
export function toTransactions(rows, mapping, accountId = '', report = null) {
  const rep = report && typeof report === 'object' ? report : {};
  Object.assign(rep, { rows: 0, ok: 0, invalid: 0, pending: 0, foreign: 0, zero: 0 });
  if (!Array.isArray(rows) || !mapping || !mapping.columns) return [];
  const c = { ...EMPTY_COLS(), ...mapping.columns };
  const extra = Array.isArray(mapping.purposeExtra) ? mapping.purposeExtra.filter((i) => i >= 0 && i !== c.purpose) : [];
  const decimal = mapping.decimal || 'auto';
  const start = (Number(mapping.headerRow) || 0) + 1;
  const seen = new Map();
  const out = [];
  for (let r = start; r < rows.length; r++) {
    const row = rows[r];
    if (!row || !row.some((x) => x)) continue;
    rep.rows++;
    const date = parseDate(cell(row, c.date));
    let amount = null;
    if (c.amount >= 0) {
      amount = parseAmount(cell(row, c.amount), decimal);
    } else if (c.debit >= 0 || c.credit >= 0) {
      const deb = parseAmount(cell(row, c.debit), decimal);
      const cre = parseAmount(cell(row, c.credit), decimal);
      if (deb !== null || cre !== null) amount = Math.round(((cre ? Math.abs(cre) : 0) - (deb ? Math.abs(deb) : 0)) * 100) / 100;
    }
    if (!date || amount === null) { rep.invalid++; continue; }
    if (mapping.cents && c.amount >= 0) amount = Math.round(amount) / 100;
    if (c.sign >= 0) {
      const sgn = cell(row, c.sign).toUpperCase();
      if (sgn === 'S' || sgn === 'D' || sgn === 'SOLL') amount = -Math.abs(amount);
      else if (sgn === 'H' || sgn === 'C' || sgn === 'HABEN') amount = Math.abs(amount);
    }
    if (amount === 0) { rep.zero++; continue; }
    if (c.status >= 0 && PENDING_RE.test(cell(row, c.status))) { rep.pending++; continue; }
    if (c.currency >= 0) {
      const cur = cell(row, c.currency).toUpperCase();
      if (cur && cur !== 'EUR' && cur !== '€') { rep.foreign++; continue; }
    }
    const purposeParts = [cell(row, c.purpose), ...extra.map((i) => cell(row, i))].filter(Boolean);
    let purpose = [...new Set(purposeParts)].join(' ').replace(/\s+/g, ' ').trim();
    let payee = cell(row, c.payee);
    if (amount > 0 && c.payeeAlt >= 0 && cell(row, c.payeeAlt)) payee = cell(row, c.payeeAlt);
    if (!payee && c.payeeAlt >= 0) payee = cell(row, c.payeeAlt);
    const typeText = cell(row, c.type);
    if (!payee && (mapping.payeeFromText || c.payee < 0)) payee = derivePayee(purpose);
    if (mapping.payeeFromText) {
      const bt = /Buchungstext:\s*(.+?)(?:\s+Ref\.\s.*)?$/i.exec(purpose);
      if (bt && bt[1].trim()) purpose = bt[1].trim();
    }
    if (!payee && typeText) payee = typeText;
    payee = realMerchant(payee.replace(/\s+/g, ' ').trim(), purpose).slice(0, 120);
    purpose = purpose.slice(0, 300);
    let category = '';
    if (mapping.bank === 'paypal' && PAYPAL_FUNDING_RE.test(typeText)) category = 'transfer';
    const tx = { date, amount, payee, purpose, category, accountId: String(accountId || ''), hash: '' };
    if (cell(row, c.kind)) tx.kind = cell(row, c.kind).slice(0, 40);
    if (cell(row, c.bankCat)) tx.bankCat = cell(row, c.bankCat).slice(0, 30);
    const base = txBaseHash(tx);
    const n = (seen.get(base) || 0) + 1;
    seen.set(base, n);
    tx.hash = n === 1 ? base : `${base}#${n}`;
    out.push(tx);
    rep.ok++;
  }
  return out;
}

/**
 * Kontostand aus der Datei: Saldo-Spalte (neueste Buchung) oder „Kontostand/Saldo“ in der Präambel.
 * → { date, value } | null
 */
export function extractBalance(rows, mapping) {
  if (!Array.isArray(rows) || !mapping) return null;
  const c = { ...EMPTY_COLS(), ...(mapping.columns || {}) };
  const decimal = mapping.decimal || 'auto';
  const start = (Number(mapping.headerRow) || 0) + 1;
  if (c.balance >= 0 && c.date >= 0) {
    const items = [];
    for (let r = start; r < rows.length; r++) {
      const d = parseDate(cell(rows[r], c.date));
      const v = parseAmount(cell(rows[r], c.balance), decimal);
      if (d && v !== null) items.push({ d, v, r });
    }
    if (items.length) {
      const descending = items.length > 1 && items[0].d > items[items.length - 1].d;
      const maxD = items.reduce((m, x) => (x.d > m ? x.d : m), items[0].d);
      const sameDay = items.filter((x) => x.d === maxD);
      const pick = descending ? sameDay[0] : sameDay[sameDay.length - 1];
      return { date: pick.d, value: pick.v };
    }
  }
  // Präambel: "Kontostand vom 21.12.2026:";"1.234,56 €"  bzw.  "Saldo";"1.234,56";"EUR"
  let periodEnd = null;
  let found = null;
  for (let r = 0; r < Math.min(start - 1, rows.length); r++) {
    const row = rows[r];
    const label = normText(row[0]);
    if (/zeitraum/.test(label)) {
      const dates = String(row.slice(1).join(' ')).match(/\d{1,2}\.\d{1,2}\.\d{2,4}/g);
      if (dates && dates.length) periodEnd = parseDate(dates[dates.length - 1]);
    }
    if (/^(kontostand|saldo|neuer kontostand|aktueller kontostand|kontostand vom)/.test(label)) {
      const val = row.slice(1).map((x) => parseAmount(x, 'comma')).find((x) => x !== null);
      if (val !== null && val !== undefined) {
        const dm = /(\d{1,2}\.\d{1,2}\.\d{2,4})/.exec(String(row[0]));
        found = { date: dm ? parseDate(dm[1]) : null, value: val };
      }
    }
  }
  if (found) {
    if (!found.date) {
      let maxD = periodEnd;
      if (!maxD && c.date >= 0) {
        for (let r = start; r < rows.length; r++) {
          const d = parseDate(cell(rows[r], c.date));
          if (d && (!maxD || d > maxD)) maxD = d;
        }
      }
      found.date = maxD;
    }
    return found.date ? found : null;
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* Datei lesen (Browser)                                               */
/* ------------------------------------------------------------------ */

function readAs(file, encoding) {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(String(fr.result ?? ''));
    fr.onerror = () => reject(fr.error || new Error('Datei konnte nicht gelesen werden.'));
    fr.readAsText(file, encoding);
  });
}

/** Liest eine CSV-Datei als Text: zuerst UTF-8, bei Ersatzzeichen (kaputte Umlaute) erneut als windows-1252. */
export async function readFileText(file) {
  const utf = await readAs(file, 'utf-8');
  if (!utf.includes('\uFFFD')) return utf;
  try {
    const win = await readAs(file, 'windows-1252');
    return win.includes('\uFFFD') ? utf : win;
  } catch (e) {
    return utf;
  }
}

export default { parseCsv, detectFormat, toTransactions, extractBalance, readFileText, categorize };
