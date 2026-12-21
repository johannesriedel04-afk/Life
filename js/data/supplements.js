// Nahrungsergänzungsmittel mit Referenz- und Höchstwerten (EFSA, BfR, DGE). Reines Datenmodul ohne DOM.
// Keine Therapieempfehlung – nur Orientierung für Erwachsene.
//
// SUPPLEMENTS: [{
//   id, name, aliases:[], defaultDose, unit, units:[erlaubte Einheiten], timing:'morgens'|'abends'|'Training',
//   rda:   { value, unit, note } | null   // Tagesbedarf/Referenzwert (DGE, gesamt aus Essen + Supplement)
//   ul:    { value, unit, note } | null   // tolerierbare Obergrenze (EFSA-UL, gesamt) bzw. Sicherheitsgrenze
//   suppMax: { value, unit, note } | null // BfR-Höchstmenge pro Tag für Nahrungsergänzungsmittel
//   hint, veg:'vegetarian'|'vegan'|null (für wen besonders relevant), vegNote, isFood, foodId,
//   limits:[{ above, unit, level, text }] (intern für checkDose), checkNote, source
// }]
// checkDose(suppId, dailyTotal, unit) → { level:'ok'|'warn'|'high', text }

/** Einheiten wie im Datenmodell (supplements.unit). µg = Mikro-Zeichen U+00B5. */
export const SUPP_UNITS = ['g', 'mg', 'µg', 'IE', 'Kapsel'];
export const SUPP_TIMINGS = ['morgens', 'abends', 'Training'];

const MASS = { g: 1e6, mg: 1e3, 'µg': 1 }; // in µg
const IU_PER_UG = { 'vitamin-d3': 40 };    // 40 IE = 1 µg Vitamin D

// limits: aufsteigend; checkDose nimmt die höchste überschrittene Grenze.
const LIST = [
  {
    id: 'creatine', name: 'Kreatin', aliases: ['Kreatin-Monohydrat', 'Creatin', 'Creatine'],
    defaultDose: 5, unit: 'g', units: ['g'], timing: 'Training',
    rda: null,
    ul: { value: 5, unit: 'g', note: 'Kein offizieller UL. 3–5 g/Tag sind gut untersucht und sicher; mehr bringt keinen Zusatznutzen.' },
    suppMax: null,
    limits: [
      { above: 5, unit: 'g', level: 'warn', text: 'Mehr als 5 g/Tag bringt keinen Zusatznutzen – eine Ladephase ist unnötig.' },
      { above: 20, unit: 'g', level: 'high', text: 'Sehr hohe Dosis – mehr als 20 g/Tag ist nicht sinnvoll und belastet den Magen.' }
    ],
    hint: 'Täglich 3–5 g, Zeitpunkt egal – Hauptsache regelmäßig, auch an trainingsfreien Tagen. Mit Wasser oder im Shake.',
    veg: 'vegetarian',
    vegNote: 'Kreatin steckt fast nur in Fleisch und Fisch – Vegetarier haben niedrigere Speicher und profitieren besonders.',
    source: 'ISSN Position Stand Kreatin 2017; EFSA 2004'
  },
  {
    id: 'magnesium', name: 'Magnesium', aliases: ['Magnesiumcitrat', 'Mg'],
    defaultDose: 200, unit: 'mg', units: ['mg', 'g', 'Kapsel'], timing: 'abends',
    rda: { value: 350, unit: 'mg', note: 'DGE-Schätzwert Männer (Frauen 300 mg), gesamt aus Essen.' },
    ul: { value: 250, unit: 'mg', note: 'EFSA-UL gilt nur für Magnesium aus Supplementen und angereicherten Lebensmitteln.' },
    suppMax: { value: 250, unit: 'mg', note: 'BfR-Höchstmenge pro Tag, am besten auf 2 Portionen verteilt.' },
    limits: [
      { above: 250, unit: 'mg', level: 'high', text: 'Über 250 mg aus Supplementen (EFSA-UL/BfR) – kann Durchfall auslösen. Lieber reduzieren.' }
    ],
    hint: 'Abends nehmen. Mehr als 250 mg am Tag aus Supplementen nicht nötig – den Rest liefern Vollkorn, Nüsse, Hülsenfrüchte.',
    veg: null, vegNote: '',
    source: 'EFSA-UL Magnesium; BfR-Höchstmengenvorschläge 2021; DGE'
  },
  {
    id: 'zinc', name: 'Zink', aliases: ['Zinkgluconat', 'Zn'],
    defaultDose: 5, unit: 'mg', units: ['mg', 'Kapsel'], timing: 'abends',
    rda: { value: 14, unit: 'mg', note: 'DGE Männer bei mittlerer Phytatzufuhr (11–16 mg; Frauen 7–10 mg), gesamt aus Essen.' },
    ul: { value: 25, unit: 'mg', note: 'EFSA-UL für die gesamte Zufuhr.' },
    suppMax: { value: 6.5, unit: 'mg', note: 'BfR-Höchstmenge pro Tag für Nahrungsergänzungsmittel.' },
    limits: [
      { above: 6.5, unit: 'mg', level: 'warn', text: 'Über der BfR-Höchstmenge für Supplemente (6,5 mg). Zusammen mit dem Essen wird es schnell viel.' },
      { above: 25, unit: 'mg', level: 'high', text: 'Über dem EFSA-UL von 25 mg/Tag – dauerhaft hemmt das die Kupferaufnahme. Bitte reduzieren.' }
    ],
    hint: 'Nicht zusammen mit Eisen oder Calcium nehmen (konkurrieren um die Aufnahme) – 2 Stunden Abstand. Nüchtern kann es Übelkeit machen.',
    veg: 'vegetarian',
    vegNote: 'Phytat aus Vollkorn und Hülsenfrüchten hemmt die Zinkaufnahme – Vegetarier brauchen etwas mehr. Einweichen, Keimen und Sauerteig helfen.',
    source: 'EFSA-UL Zink; BfR 2021; DGE-Referenzwerte Zink 2019'
  },
  {
    id: 'vitamin-d3', name: 'Vitamin D3', aliases: ['Vitamin D', 'Cholecalciferol', 'D3'],
    defaultDose: 20, unit: 'µg', units: ['µg', 'IE', 'Kapsel'], timing: 'morgens',
    rda: { value: 20, unit: 'µg', note: 'DGE-Schätzwert (800 IE) bei fehlender Eigenbildung über die Sonne.' },
    ul: { value: 100, unit: 'µg', note: 'EFSA-UL = 4000 IE pro Tag, gesamt.' },
    suppMax: { value: 20, unit: 'µg', note: 'BfR-Empfehlung für tägliche Supplemente (800 IE).' },
    limits: [
      { above: 20, unit: 'µg', level: 'warn', text: 'Mehr als die BfR-Empfehlung von 20 µg (800 IE). Ohne ärztlich festgestellten Mangel reichen 20 µg; bis 100 µg gilt als sicher.' },
      { above: 100, unit: 'µg', level: 'high', text: 'Über dem EFSA-UL von 100 µg (4000 IE) – auf Dauer Risiko für zu viel Calcium im Blut. Bitte reduzieren.' }
    ],
    hint: 'Mit einer fetthaltigen Mahlzeit nehmen. Vor allem von Oktober bis März sinnvoll; im Sommer bildet die Haut genug, wenn du oft draußen bist. 40 IE = 1 µg.',
    veg: 'vegetarian',
    vegNote: 'Pflanzliche Lebensmittel enthalten kaum Vitamin D, und Fisch fällt weg – im Winter fast immer sinnvoll.',
    source: 'EFSA-UL Vitamin D 2012/2023; BfR; DGE-Referenzwerte Vitamin D'
  },
  {
    id: 'vitamin-b12', name: 'Vitamin B12', aliases: ['Cobalamin', 'Methylcobalamin', 'Cyanocobalamin', 'B12'],
    defaultDose: 25, unit: 'µg', units: ['µg', 'mg', 'Kapsel'], timing: 'morgens',
    rda: { value: 4, unit: 'µg', note: 'DGE-Schätzwert für Erwachsene, gesamt.' },
    ul: null,
    suppMax: { value: 25, unit: 'µg', note: 'BfR-Höchstmenge pro Tag für Supplemente. Kein UL – Überschuss wird ausgeschieden.' },
    limits: [
      { above: 25, unit: 'µg', level: 'ok', text: 'Über der BfR-Höchstmenge (25 µg), aber ohne bekannte Risiken. Hohe Einzeldosen (z. B. 1000 µg) werden oft 1–2× pro Woche genommen.' }
    ],
    hint: 'Für Vegetarier wichtig: Milch und Eier decken den Bedarf oft nicht. Täglich 25–50 µg oder 1–2× pro Woche 1000 µg. Einmal im Jahr Holo-TC beim Arzt prüfen lassen.',
    veg: 'vegetarian',
    vegNote: 'B12 kommt fast nur in tierischen Lebensmitteln vor – für Vegetarier und Veganer das wichtigste Supplement.',
    source: 'DGE-Referenzwerte Vitamin B12; BfR 2021; DGE-Position vegetarische/vegane Ernährung 2024'
  },
  {
    id: 'b-complex', name: 'Vitamin-B-Komplex', aliases: ['B-Komplex', 'B Vitamine', 'B-Vitamine'],
    defaultDose: 1, unit: 'Kapsel', units: ['Kapsel'], timing: 'morgens',
    rda: null,
    ul: { value: 12, unit: 'mg', note: 'Gilt für den Bestandteil Vitamin B6 (EFSA-UL 2023). BfR-Höchstmenge B6: 3,5 mg.' },
    suppMax: null,
    limits: [],
    checkNote: 'Prüf den B6-Gehalt auf der Packung: insgesamt max. 12 mg/Tag (EFSA), aus Supplementen besser unter 3,5 mg (BfR).',
    hint: 'Prüf auf der Packung den Vitamin-B6-Gehalt: zusammen mit Multivitamin und Essen max. 12 mg/Tag (EFSA), aus Supplementen besser unter 3,5 mg (BfR). Zu viel B6 kann Nerven schädigen.',
    veg: null, vegNote: '',
    source: 'EFSA-UL Vitamin B6 2023; BfR 2021'
  },
  {
    id: 'vitamin-b6', name: 'Vitamin B6', aliases: ['Pyridoxin', 'B6'],
    defaultDose: 1.4, unit: 'mg', units: ['mg', 'Kapsel'], timing: 'morgens',
    rda: { value: 1.6, unit: 'mg', note: 'DGE-Referenzwert Männer (Frauen 1,4 mg), gesamt.' },
    ul: { value: 12, unit: 'mg', note: 'EFSA-UL 2023 für die gesamte Zufuhr.' },
    suppMax: { value: 3.5, unit: 'mg', note: 'BfR-Höchstmenge pro Tag für Supplemente.' },
    limits: [
      { above: 3.5, unit: 'mg', level: 'warn', text: 'Über der BfR-Höchstmenge für Supplemente (3,5 mg).' },
      { above: 12, unit: 'mg', level: 'high', text: 'Über dem EFSA-UL von 12 mg/Tag – Risiko für Nervenschäden (Kribbeln, Taubheit). Bitte reduzieren.' }
    ],
    hint: 'Meist unnötig – B6 steckt in Vollkorn, Hülsenfrüchten, Nüssen, Kartoffeln. Achte auf B6 in Multivitamin- und B-Komplex-Präparaten.',
    veg: null, vegNote: '',
    source: 'EFSA-UL Vitamin B6 2023; BfR 2021; DGE'
  },
  {
    id: 'vitamin-c', name: 'Vitamin C', aliases: ['Ascorbinsäure', 'C'],
    defaultDose: 100, unit: 'mg', units: ['mg', 'g', 'Kapsel'], timing: 'morgens',
    rda: { value: 110, unit: 'mg', note: 'DGE-Referenzwert Männer (Frauen 95 mg), gesamt.' },
    ul: null,
    suppMax: { value: 250, unit: 'mg', note: 'BfR-Höchstmenge pro Tag für Supplemente. Kein EFSA-UL.' },
    limits: [
      { above: 250, unit: 'mg', level: 'warn', text: 'Über der BfR-Höchstmenge (250 mg) – dein Körper scheidet den Überschuss einfach aus.' },
      { above: 1000, unit: 'mg', level: 'high', text: 'Über 1 g/Tag: Magen-Darm-Beschwerden möglich, bei Männern höheres Nierenstein-Risiko.' }
    ],
    hint: 'Meist unnötig: eine Paprika oder 2 Kiwis decken den Tagesbedarf. Verbessert die Eisenaufnahme aus Pflanzen.',
    veg: null, vegNote: '',
    source: 'DGE-Referenzwerte Vitamin C; BfR 2021; EFSA 2004'
  },
  {
    id: 'omega3-algae', name: 'Omega-3 (Algenöl)', aliases: ['Algenöl', 'DHA', 'EPA', 'Omega 3', 'Fischöl'],
    defaultDose: 250, unit: 'mg', units: ['mg', 'g', 'Kapsel'], timing: 'morgens',
    rda: { value: 250, unit: 'mg', note: 'EFSA: 250 mg EPA + DHA pro Tag für Erwachsene.' },
    ul: { value: 5000, unit: 'mg', note: 'EFSA: bis 5 g EPA + DHA pro Tag gelten als sicher.' },
    suppMax: { value: 1500, unit: 'mg', note: 'BfR-Empfehlung: max. 1,5 g EPA + DHA pro Tag aus Supplementen.' },
    limits: [
      { above: 1500, unit: 'mg', level: 'warn', text: 'Über der BfR-Empfehlung von 1,5 g EPA + DHA für Supplemente.' },
      { above: 5000, unit: 'mg', level: 'high', text: 'Über 5 g EPA + DHA (EFSA) – kann die Blutgerinnung beeinflussen. Bitte reduzieren.' }
    ],
    hint: 'Gib die Menge EPA + DHA an (steht auf der Packung), nicht das Kapselgewicht. Mit einer Mahlzeit nehmen.',
    veg: 'vegetarian',
    vegNote: 'Ohne Fisch fehlen EPA und DHA fast komplett – Algenöl ist die pflanzliche Quelle. Leinöl liefert nur die Vorstufe ALA.',
    source: 'EFSA 2012 (EPA/DHA); BfR 2009'
  },
  {
    id: 'iron', name: 'Eisen', aliases: ['Eisenpräparat', 'Fe', 'Ferro'],
    defaultDose: 10, unit: 'mg', units: ['mg', 'Kapsel'], timing: 'morgens',
    rda: { value: 11, unit: 'mg', note: 'DGE Männer (Frauen 14–16 mg), gesamt aus Essen.' },
    ul: { value: 40, unit: 'mg', note: 'EFSA 2024: sichere Zufuhr bis 40 mg/Tag (gesamt).' },
    suppMax: { value: 6, unit: 'mg', note: 'BfR-Höchstmenge pro Tag; für Männer ohne Mangel keine Supplemente empfohlen.' },
    limits: [
      { above: 6, unit: 'mg', level: 'warn', text: 'Mehr als die BfR-Höchstmenge (6 mg). Eisen nur bei nachgewiesenem Mangel (Ferritin) und nach ärztlicher Rücksprache.' },
      { above: 40, unit: 'mg', level: 'high', text: 'Über 40 mg/Tag – nur unter ärztlicher Kontrolle. Zu viel Eisen schadet Darm und Leber.' }
    ],
    hint: 'Nur bei nachgewiesenem Mangel (Blutwert Ferritin) – zu viel Eisen schadet. Mit Vitamin C nehmen, nicht mit Kaffee, Tee, Milch, Calcium oder Zink.',
    veg: 'vegetarian',
    vegNote: 'Eisen aus Pflanzen wird schlechter aufgenommen. Hülsenfrüchte, Haferflocken, Kürbiskerne + Vitamin C helfen – Supplemente nur nach Bluttest.',
    source: 'EFSA 2024 (Eisen); BfR 2021; DGE-Referenzwerte Eisen 2023'
  },
  {
    id: 'iodine', name: 'Jod', aliases: ['Iod', 'Kaliumjodid'],
    defaultDose: 100, unit: 'µg', units: ['µg', 'mg', 'Kapsel'], timing: 'morgens',
    rda: { value: 200, unit: 'µg', note: 'DGE-Referenzwert für Erwachsene (150–200 µg), gesamt.' },
    ul: { value: 600, unit: 'µg', note: 'EFSA-UL für die gesamte Zufuhr.' },
    suppMax: { value: 100, unit: 'µg', note: 'BfR-Höchstmenge pro Tag für Supplemente.' },
    limits: [
      { above: 100, unit: 'µg', level: 'warn', text: 'Über der BfR-Höchstmenge für Supplemente (100 µg). Jodsalz liefert zusätzlich Jod.' },
      { above: 600, unit: 'µg', level: 'high', text: 'Über dem EFSA-UL von 600 µg – kann die Schilddrüse stören. Bitte reduzieren.' }
    ],
    hint: 'Erst Jodsalz nutzen. Bei Schilddrüsenerkrankungen vorher ärztlich abklären. Vorsicht bei Algen – manche enthalten extrem viel Jod.',
    veg: 'vegetarian',
    vegNote: 'Ohne Seefisch fehlt eine wichtige Jodquelle – Jodsalz verwenden, ggf. ergänzen.',
    source: 'EFSA-UL Jod; BfR 2021; DGE-Referenzwerte Jod'
  },
  {
    id: 'calcium', name: 'Calcium', aliases: ['Kalzium', 'Ca'],
    defaultDose: 500, unit: 'mg', units: ['mg', 'g', 'Kapsel'], timing: 'abends',
    rda: { value: 1000, unit: 'mg', note: 'DGE-Referenzwert für Erwachsene, gesamt.' },
    ul: { value: 2500, unit: 'mg', note: 'EFSA-UL für die gesamte Zufuhr.' },
    suppMax: { value: 500, unit: 'mg', note: 'BfR-Höchstmenge pro Tag für Supplemente.' },
    limits: [
      { above: 500, unit: 'mg', level: 'warn', text: 'Über der BfR-Höchstmenge für Supplemente (500 mg). Milchprodukte liefern meist genug.' },
      { above: 2500, unit: 'mg', level: 'high', text: 'Über dem EFSA-UL von 2500 mg – Risiko für Nierensteine. Bitte reduzieren.' }
    ],
    hint: 'Höchstens 500 mg auf einmal (bessere Aufnahme). Nicht zusammen mit Eisen oder Zink. Als Vegetarier mit Milchprodukten meist unnötig.',
    veg: 'vegan',
    vegNote: 'Für Veganer relevant: calciumreiches Mineralwasser (> 150 mg/l), angereicherte Pflanzendrinks, Tofu mit Calciumsulfat.',
    source: 'EFSA-UL Calcium; BfR 2021; DGE'
  },
  {
    id: 'protein', name: 'Whey / Proteinpulver', aliases: ['Whey', 'Protein', 'Proteinpulver', 'Eiweißpulver', 'Erbsenprotein', 'Casein'],
    defaultDose: 30, unit: 'g', units: ['g'], timing: 'Training',
    rda: null, ul: null, suppMax: null,
    limits: [],
    hint: 'Zählt als Essen: trag Proteinpulver im Ernährungstagebuch ein, damit Kalorien und Protein stimmen. 20–40 g pro Portion reichen.',
    veg: null, vegNote: '',
    isFood: true, foodId: 'whey-powder',
    source: 'ISSN Position Stand Protein 2017'
  },
  {
    id: 'caffeine', name: 'Koffein', aliases: ['Coffein', 'Pre-Workout', 'Booster'],
    defaultDose: 200, unit: 'mg', units: ['mg', 'g', 'Kapsel'], timing: 'Training',
    rda: null,
    ul: { value: 400, unit: 'mg', note: 'EFSA: bis 400 mg pro Tag (200 mg pro Einzeldosis) für gesunde Erwachsene unbedenklich.' },
    suppMax: null,
    limits: [
      { above: 400, unit: 'mg', level: 'high', text: 'Über 400 mg/Tag (EFSA) – Herzrasen, Unruhe und schlechter Schlaf möglich. Kaffee und Energydrinks zählen mit.' }
    ],
    hint: 'Kaffee zählt mit (1 Tasse ≈ 80–100 mg, Energydrink 250 ml ≈ 80 mg). Einzeldosis max. 200 mg, 3–6 mg/kg wirken leistungssteigernd. Ab ca. 14 Uhr lieber nicht mehr (Schlaf).',
    veg: null, vegNote: '',
    source: 'EFSA 2015 (Koffein); ISSN Position Stand Koffein 2021'
  },
  {
    id: 'ashwagandha', name: 'Ashwagandha', aliases: ['Withania', 'Schlafbeere'],
    defaultDose: 300, unit: 'mg', units: ['mg', 'Kapsel'], timing: 'abends',
    rda: null,
    ul: null,
    suppMax: { value: 600, unit: 'mg', note: 'Übliche Extraktmenge in Studien: 300–600 mg/Tag. Keine offizielle Höchstmenge.' },
    limits: [
      { above: 0, unit: 'mg', level: 'ok', text: 'Das BfR sieht mögliche Risiken (Leber, Schilddrüse). Nicht in Schwangerschaft oder mit Schilddrüsenmedikamenten.' },
      { above: 600, unit: 'mg', level: 'warn', text: 'Mehr als in Studien üblich (600 mg). Das BfR rät wegen möglicher Leber- und Schilddrüsenrisiken zur Vorsicht.' }
    ],
    hint: 'Nutzen für Muskelaufbau nur schwach belegt. Das BfR sieht mögliche Risiken (Leber, Schilddrüse) – nicht in der Schwangerschaft, nicht mit Schilddrüsen- oder Beruhigungsmitteln.',
    veg: null, vegNote: '',
    source: 'BfR-Stellungnahme Ashwagandha 2024'
  },
  {
    id: 'multivitamin', name: 'Multivitamin', aliases: ['Multi', 'A-Z', 'Multivitamintablette'],
    defaultDose: 1, unit: 'Kapsel', units: ['Kapsel'], timing: 'morgens',
    rda: null, ul: null, suppMax: null,
    limits: [],
    checkNote: 'Mengen aus Multivitamin und Einzelpräparaten addieren sich – v. a. Zink, Vitamin D, B6 und Jod.',
    hint: 'Bei abwechslungsreichem Essen meist unnötig. Vorsicht beim Kombinieren mit Einzelpräparaten (Zink, D3, B6, Jod) – die Mengen addieren sich.',
    veg: null, vegNote: '',
    source: 'BfR 2021'
  },
  {
    id: 'vitamin-k2', name: 'Vitamin K2', aliases: ['K2', 'MK-7', 'Menachinon'],
    defaultDose: 80, unit: 'µg', units: ['µg', 'Kapsel'], timing: 'morgens',
    rda: { value: 80, unit: 'µg', note: 'DGE-Schätzwert Vitamin K Männer (Frauen 65 µg), gesamt.' },
    ul: null,
    suppMax: { value: 80, unit: 'µg', note: 'BfR-Höchstmenge pro Tag für Supplemente. Kein EFSA-UL.' },
    limits: [
      { above: 80, unit: 'µg', level: 'warn', text: 'Über der BfR-Höchstmenge (80 µg). Bei Blutverdünnern (z. B. Marcumar) nur nach ärztlicher Rücksprache.' }
    ],
    hint: 'Wichtig: Bei Blutverdünnern (Vitamin-K-Antagonisten wie Marcumar) nur nach ärztlicher Rücksprache. Oft mit D3 kombiniert, Nutzen für Gesunde wenig belegt.',
    veg: null, vegNote: '',
    source: 'BfR 2021; DGE-Referenzwerte Vitamin K'
  },
  {
    id: 'selenium', name: 'Selen', aliases: ['Selenium', 'Se', 'Natriumselenit'],
    defaultDose: 45, unit: 'µg', units: ['µg', 'mg', 'Kapsel'], timing: 'morgens',
    rda: { value: 70, unit: 'µg', note: 'DGE-Schätzwert Männer (Frauen 60 µg), gesamt.' },
    ul: { value: 255, unit: 'µg', note: 'EFSA-UL 2023 für die gesamte Zufuhr.' },
    suppMax: { value: 45, unit: 'µg', note: 'BfR-Höchstmenge pro Tag für Supplemente.' },
    limits: [
      { above: 45, unit: 'µg', level: 'warn', text: 'Über der BfR-Höchstmenge für Supplemente (45 µg).' },
      { above: 255, unit: 'µg', level: 'high', text: 'Über dem EFSA-UL von 255 µg – Haarausfall und brüchige Nägel möglich. Bitte reduzieren.' }
    ],
    hint: 'Schon 1–2 Paranüsse liefern 50–100 µg Selen. Supplement selten nötig.',
    veg: null, vegNote: '',
    source: 'EFSA-UL Selen 2023; BfR 2021; DGE'
  },
  {
    id: 'folic-acid', name: 'Folsäure', aliases: ['Folat', 'Vitamin B9', 'B9'],
    defaultDose: 200, unit: 'µg', units: ['µg', 'mg', 'Kapsel'], timing: 'morgens',
    rda: { value: 300, unit: 'µg', note: 'DGE-Referenzwert Folat-Äquivalente für Erwachsene, gesamt.' },
    ul: { value: 1000, unit: 'µg', note: 'EFSA-UL für synthetische Folsäure aus Supplementen und angereicherten Lebensmitteln.' },
    suppMax: { value: 200, unit: 'µg', note: 'BfR-Höchstmenge pro Tag (außerhalb von Kinderwunsch/Schwangerschaft).' },
    limits: [
      { above: 200, unit: 'µg', level: 'warn', text: 'Über der BfR-Höchstmenge (200 µg). Sinnvoll v. a. bei Kinderwunsch/Schwangerschaft (400 µg).' },
      { above: 1000, unit: 'µg', level: 'high', text: 'Über dem EFSA-UL von 1000 µg – kann einen B12-Mangel verschleiern. Bitte reduzieren.' }
    ],
    hint: 'Mit Gemüse, Hülsenfrüchten und Vollkorn meist gut gedeckt. Wichtig bei Kinderwunsch/Schwangerschaft (400 µg).',
    veg: null, vegNote: '',
    source: 'EFSA-UL Folsäure; BfR 2021; DGE'
  },
  {
    id: 'electrolytes', name: 'Elektrolyte', aliases: ['Elektrolytpulver', 'Iso-Drink', 'Natrium'],
    defaultDose: 1, unit: 'Kapsel', units: ['Kapsel', 'mg'], timing: 'Training',
    rda: null,
    ul: { value: 2400, unit: 'mg', note: 'Angabe in mg Natrium: 2400 mg Natrium = 6 g Salz (DGE-Orientierungswert für den ganzen Tag).' },
    suppMax: null,
    limits: [
      { above: 1000, unit: 'mg', level: 'warn', text: 'Viel Natrium (= über 2,5 g Salz). Zählt zu deinem Salz-Limit von 6 g pro Tag.' },
      { above: 2400, unit: 'mg', level: 'high', text: 'Über 2400 mg Natrium = 6 g Salz – das ist schon dein ganzes Tageslimit.' }
    ],
    hint: 'Nur bei langem, schweißtreibendem Training (> 60–90 min) oder Hitze nötig. In mg angeben = Natrium (Salz = Natrium × 2,5). Zählt zu deinem Salz-Limit.',
    veg: null, vegNote: '',
    source: 'DGE-Orientierungswert Speisesalz; ACSM Fluid Replacement'
  }
];

export const SUPPLEMENTS = LIST.map((s) => ({
  isFood: false,
  foodId: '',
  checkNote: '',
  ...s,
  aliases: [...s.aliases],
  units: [...s.units]
}));

const SUPP_MAP = new Map(SUPPLEMENTS.map((s) => [s.id, s]));

export function findSupplement(id) {
  return SUPP_MAP.get(id) || null;
}

/** Für die Ernährungsweise besonders relevante Supplemente (diet: 'vegetarian'|'vegan'). */
export function supplementsForDiet(diet) {
  if (diet !== 'vegetarian' && diet !== 'vegan') return [];
  return SUPPLEMENTS.filter((s) => s.veg === 'vegetarian' || (diet === 'vegan' && s.veg === 'vegan'));
}

/** Einheit vereinheitlichen: 'ug', 'mcg', 'μg' (griech. My) → 'µg'; 'ie'/'iu' → 'IE'; 'Tablette' → 'Kapsel'. */
export function normalizeUnit(unit) {
  const u = String(unit ?? '').trim();
  const l = u.toLowerCase();
  if (l === 'ug' || l === 'mcg' || l === 'μg' || l === 'µg') return 'µg';
  if (l === 'ie' || l === 'iu' || l === 'i.e.') return 'IE';
  if (l === 'mg') return 'mg';
  if (l === 'g') return 'g';
  if (['kapsel', 'kapseln', 'tablette', 'tabletten', 'tab', 'stück', 'portion', 'beutel'].includes(l)) return 'Kapsel';
  return u;
}

function toNumber(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : parseFloat(String(v).replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

/**
 * Dosis umrechnen: g ↔ mg ↔ µg, für Vitamin D zusätzlich IE ↔ µg (40 IE = 1 µg).
 * → Zahl oder null, wenn nicht umrechenbar (z. B. Kapsel → mg).
 */
export function convertDose(value, fromUnit, toUnit, suppId = '') {
  const v = toNumber(value);
  if (v === null) return null;
  const from = normalizeUnit(fromUnit);
  const to = normalizeUnit(toUnit);
  if (from === to) return v;
  const iuFactor = IU_PER_UG[suppId];
  let ug;
  if (from in MASS) ug = v * MASS[from];
  else if (from === 'IE' && iuFactor) ug = v / iuFactor;
  else return null;
  if (to in MASS) return ug / MASS[to];
  if (to === 'IE' && iuFactor) return ug * iuFactor;
  return null;
}

function fmtNum(n) {
  const abs = Math.abs(n);
  const digits = abs >= 100 ? 0 : abs >= 10 ? 1 : 2;
  const f = 10 ** digits;
  return String(Math.round(n * f) / f).replace('.', ',');
}

/** Dosis als Text, z. B. „20 µg“, „2,5 g“, „1 Kapsel“, „2 Kapseln“. */
export function formatDose(value, unit) {
  const v = toNumber(value);
  if (v === null) return '';
  const u = normalizeUnit(unit);
  if (u === 'Kapsel') return `${fmtNum(v)} ${v === 1 ? 'Kapsel' : 'Kapseln'}`;
  return `${fmtNum(v)} ${u}`;
}

function rdaText(s) {
  if (!s.rda) return '';
  return ` Tagesbedarf ca. ${formatDose(s.rda.value, s.rda.unit)} (inkl. Essen).`;
}

/**
 * Tagesmenge prüfen. dailyTotal = Summe aller Einnahmen des Tages in `unit`.
 * → { level:'ok'|'warn'|'high', text }  (text kann leer sein)
 */
export function checkDose(suppId, dailyTotal, unit) {
  const s = findSupplement(suppId);
  const total = toNumber(dailyTotal);
  if (!s) return { level: 'ok', text: '' };
  if (total === null || total <= 0) return { level: 'ok', text: '' };
  if (s.isFood) return { level: 'ok', text: 'Zählt als Essen – trag es im Ernährungstagebuch ein.' };

  const u = normalizeUnit(unit || s.unit);
  if (u === 'Kapsel' && s.limits.length) {
    const massUnit = s.units.find((x) => x in MASS) || s.limits[0].unit;
    return { level: 'ok', text: `Für Kapseln ist keine Prüfung möglich – gib die Menge in ${massUnit} an (steht auf der Packung).` };
  }
  if (!s.limits.length) {
    return { level: 'ok', text: s.checkNote };
  }

  let hit = null;
  for (const lim of s.limits) {
    const amount = convertDose(total, u, lim.unit, s.id);
    if (amount === null) return { level: 'ok', text: `Die Einheit ${u} lässt sich hier nicht umrechnen – nutze ${s.unit}.` };
    if (amount > lim.above + 1e-9) hit = lim;
  }
  if (hit) return { level: hit.level, text: hit.text };
  return { level: 'ok', text: `Im empfohlenen Bereich.${rdaText(s)}` };
}
