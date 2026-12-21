// Lokale Lebensmittel-Datenbank (Nährwerte pro 100 g, Orientierung an BLS/USDA und
// typischen deutschen Verpackungsangaben). Kohlenhydrate = verwertbare KH (ohne Ballaststoffe),
// wie auf deutschen Etiketten. Reines Datenmodul: keine Imports, kein DOM.

export const FOOD_CATEGORIES = [
  'Fleisch & Geflügel',
  'Fisch',
  'Milchprodukte & Eier',
  'Brot & Backwaren',
  'Getreide, Nudeln & Reis',
  'Obst',
  'Gemüse',
  'Hülsenfrüchte & Tofu',
  'Nüsse & Samen',
  'Fette & Öle',
  'Snacks & Süßes',
  'Getränke',
  'Fast Food & Gerichte',
  'Supplements',
  'Saucen & Aufstriche',
  'Fertiggerichte & Mensa'
];

// Zeilenformat: [id, name, kcal, protein, carbs, fat, sugar, fiber, salt, portions, tags, aliases]
// sugar = davon Zucker (g), fiber = Ballaststoffe (g), salt = Salz (g), jeweils pro 100 g.
// portions: 'Label:Gramm|Label:Gramm'; tags: Leerzeichen-getrennt, '-tag' entfernt einen
// Abschnitts-Standard-Tag (bzw. das berechnete 'highprotein', z. B. bei Würzsoßen);
// 'vegan' impliziert 'vegetarian'. 'highprotein' wird aus den Nährwerten berechnet.
// Ernährungsweise (diet): 'meat'/'fish' als Tag markiert Fleisch/Fisch (wird nicht als Tag
// exportiert), sonst 'vegan' bzw. 'vegetarian' aus den Tags. Ohne Angabe gilt vorsichtshalber 'meat'.
const SECTIONS = [
  ['Fleisch & Geflügel', 'meat', [
    ['chicken-breast-raw', 'Hähnchenbrustfilet, roh', 110, 23.5, 0, 1.5, 0, 0, 0.15, '1 Filet:150|1 Packung:400', '', 'Hähnchen, Hühnchen, Chicken, Hähnchenbrust, Hühnerbrust'],
    ['chicken-breast-cooked', 'Hähnchenbrust, gebraten', 150, 30, 0, 3, 0, 0, 0.2, '1 Filet:110|1 Portion:150', '', 'Hähnchen, Chicken, Hähnchenbrust gegart'],
    ['chicken-thigh-raw', 'Hähnchenoberkeule ohne Haut, roh', 121, 19.7, 0, 4.1, 0, 0, 0.22, '1 Oberkeule:100|1 Packung:500', '', 'Hähnchenschenkel, Chicken Thigh, Hähnchen'],
    ['chicken-leg-roasted', 'Hähnchenkeule mit Haut, gebraten', 230, 24, 0, 15, 0, 0, 0.5, '1 Keule (essbarer Anteil):170', '', 'Hähnchenschenkel, Hähnchen, Chicken'],
    ['chicken-half-grilled', 'Grillhähnchen mit Haut', 215, 24, 0.5, 13, 0.2, 0, 1.2, '1 halbes Hähnchen (essbar):350', '', 'Brathähnchen, Hendl, Broiler, Hähnchen'],
    ['chicken-cold-cut', 'Hähnchenbrust-Aufschnitt', 100, 21, 1.5, 1.2, 1, 0, 2.2, '1 Scheibe:20|1 Packung:100', 'breakfast', 'Hähnchenaufschnitt, Geflügelaufschnitt, Hähnchen'],
    ['turkey-breast-raw', 'Putenbrustfilet, roh', 105, 24, 0, 1, 0, 0, 0.13, '1 Schnitzel:150|1 Packung:400', '', 'Pute, Putenbrust, Truthahn, Putenschnitzel'],
    ['turkey-breast-cooked', 'Putenbrust, gebraten', 145, 30, 0, 2.5, 0, 0, 0.2, '1 Schnitzel:120', '', 'Pute, Putenschnitzel gebraten'],
    ['turkey-cold-cut', 'Putenbrust-Aufschnitt', 104, 21, 1, 1.8, 0.8, 0, 2, '1 Scheibe:20|1 Packung:100', 'breakfast', 'Putenaufschnitt, Pute, Geflügelwurst'],
    ['turkey-mince-raw', 'Putenhackfleisch, roh', 150, 20, 0, 7.5, 0, 0, 0.2, '1 Portion:125|1 Packung:400', '', 'Putenhack, Hackfleisch Pute, Hack'],
    ['beef-mince-raw', 'Rinderhackfleisch, roh (ca. 18 % Fett)', 220, 19, 0, 16, 0, 0, 0.17, '1 Portion:125|1 Packung:500', '', 'Rinderhack, Hackfleisch, Hack, Ground Beef'],
    ['beef-mince-lean-raw', 'Rinderhackfleisch mager (5 % Fett), roh', 121, 21, 0, 4, 0, 0, 0.17, '1 Portion:125|1 Packung:400', '', 'Rinderhack mager, Tatar, Beefsteakhack, Hackfleisch, Hack'],
    ['mixed-mince-raw', 'Hackfleisch gemischt (Rind/Schwein), roh', 260, 17, 0, 21, 0, 0, 0.17, '1 Portion:125|1 Packung:500', '', 'Hack, Gemischtes Hack, Halb und Halb'],
    ['beef-mince-cooked', 'Rinderhackfleisch, gebraten', 250, 26, 0, 16, 0, 0, 0.22, '1 Portion:100', '', 'Rinderhack gebraten, Hackfleisch, Hack'],
    ['beef-steak-raw', 'Rindersteak (Hüfte), roh', 120, 22, 0, 3.5, 0, 0, 0.15, '1 Steak:200', '', 'Steak, Rumpsteak, Hüftsteak, Rind'],
    ['beef-steak-cooked', 'Rindersteak, gebraten', 175, 30, 0, 6, 0, 0, 0.2, '1 Steak:160', '', 'Steak, Rind'],
    ['beef-goulash-raw', 'Rindergulasch, roh', 130, 21, 0, 5, 0, 0, 0.15, '1 Portion:150|1 Packung:500', '', 'Gulasch, Rind'],
    ['pork-fillet-raw', 'Schweinefilet, roh', 110, 22, 0, 2, 0, 0, 0.15, '1 Portion:150', '', 'Schwein, Filet, Schweinelende'],
    ['pork-schnitzel-raw', 'Schweineschnitzel, roh', 115, 22, 0, 3, 0, 0, 0.15, '1 Schnitzel:150', '', 'Schnitzel, Schwein'],
    ['schnitzel-breaded', 'Schnitzel paniert, gebraten (Wiener Art)', 235, 18, 12, 13, 0.5, 0.6, 0.9, '1 Schnitzel:180', '', 'Wiener Schnitzel, Schnitzel, Panade'],
    ['pork-neck-raw', 'Schweinenacken (Nackensteak), roh', 200, 18, 0, 14, 0, 0, 0.17, '1 Steak:180', '', 'Nackensteak, Grillsteak, Schwein'],
    ['pork-belly-raw', 'Schweinebauch, roh', 290, 17, 0, 25, 0, 0, 0.15, '1 Scheibe:100', '', 'Bauchfleisch, Schwein'],
    ['bacon', 'Frühstücksspeck (Bacon), roh', 330, 15, 0.5, 30, 0.5, 0, 2.8, '1 Scheibe:10|1 Packung:100', '', 'Bacon, Speck'],
    ['ham-cooked', 'Kochschinken', 110, 19, 1, 3.5, 1, 0, 2.2, '1 Scheibe:25|1 Packung:100', 'breakfast', 'Schinken, Hinterschinken, gekochter Schinken'],
    ['ham-cured', 'Schinken, roh geräuchert (Schwarzwälder Art)', 245, 27, 0.5, 15, 0.5, 0, 5, '1 Scheibe:15|1 Packung:100', 'breakfast', 'Rohschinken, Schwarzwälder Schinken, Serrano'],
    ['salami', 'Salami', 380, 22, 1, 32, 1, 0, 4, '1 Scheibe:10|1 Packung:100', '', 'Wurst, Pizzasalami'],
    ['fleischwurst', 'Fleischwurst (Lyoner)', 280, 12, 1, 25.5, 0.5, 0, 2, '1 Scheibe:20|1 Stück:100', '', 'Lyoner, Wurst, Gelbwurst'],
    ['wiener', 'Wiener Würstchen', 250, 13, 1, 22, 0.5, 0, 2, '1 Würstchen:50|1 Paar:100', '', 'Würstchen, Frankfurter, Wienerle'],
    ['bratwurst', 'Bratwurst, gebraten', 290, 14, 1, 26, 0.5, 0, 1.8, '1 Bratwurst:100', '', 'Rostbratwurst, Thüringer, Wurst'],
    ['leberwurst', 'Leberwurst', 320, 14, 1.5, 29, 1, 0, 1.8, '1 Portion (Brot):20', '', 'Wurst, Aufstrich'],
    ['leberkaese', 'Leberkäse', 290, 12, 1, 26.5, 0.5, 0, 1.9, '1 Scheibe:100', '', 'Fleischkäse, Leberkas'],
    ['frikadelle', 'Frikadelle', 240, 15, 8, 16.5, 1.5, 0.5, 1.4, '1 Frikadelle:80', '', 'Bulette, Fleischpflanzerl, Hackbällchen'],
    ['kasseler', 'Kasseler, gegart', 160, 22, 0.5, 8, 0.5, 0, 2.3, '1 Scheibe:100', '', 'Kassler, Schwein'],
    ['gyros-raw', 'Gyros (Schweinefleisch, gewürzt), roh', 190, 18, 1.5, 12.5, 1, 0.3, 1.6, '1 Portion:150', '', 'Gyros, Schwein'],
    ['lamb-leg-raw', 'Lammkeule, roh', 175, 20, 0, 10.5, 0, 0, 0.15, '1 Portion:150', '', 'Lamm, Lammfleisch'],
    ['duck-breast-raw', 'Entenbrust mit Haut, roh', 200, 19, 0, 13.5, 0, 0, 0.2, '1 Entenbrust:300', '', 'Ente'],
    ['beef-jerky', 'Beef Jerky', 251, 39, 18, 2.4, 14, 0.5, 4.5, '1 Packung klein:25|1 Packung:70', 'snack', 'Trockenfleisch, Jerky']
  ]],

  ['Fisch', 'fish', [
    ['tuna-can-water', 'Thunfisch im eigenen Saft (Dose), abgetropft', 110, 26, 0, 0.8, 0, 0, 0.9, '1 Dose (abgetropft):150', '', 'Thunfisch, Tuna, Thunfischdose'],
    ['tuna-can-oil', 'Thunfisch in Öl (Dose), abgetropft', 200, 25, 0, 11, 0, 0, 0.9, '1 Dose (abgetropft):150', '', 'Thunfisch, Tuna, Thunfischdose'],
    ['tuna-steak-raw', 'Thunfischsteak, roh', 109, 24.4, 0, 0.5, 0, 0, 0.1, '1 Steak:150', '', 'Thunfisch, Tuna'],
    ['salmon-raw', 'Lachsfilet, roh', 200, 20, 0, 13.5, 0, 0, 0.13, '1 Filet:125|1 Packung (2 Filets):250', '', 'Lachs, Salmon'],
    ['salmon-cooked', 'Lachsfilet, gebraten', 230, 24, 0, 15, 0, 0, 0.2, '1 Filet:110', '', 'Lachs, Salmon'],
    ['smoked-salmon', 'Räucherlachs', 180, 21, 0, 10.5, 0, 0, 3, '1 Scheibe:20|1 Packung:100', 'breakfast', 'Lachs, Stremellachs'],
    ['pollock-raw', 'Alaska-Seelachsfilet, roh (TK)', 75, 17, 0, 0.8, 0, 0, 0.25, '1 Filet:100|1 Packung:400', '', 'Seelachs, Pollack, Fischfilet'],
    ['cod-raw', 'Kabeljaufilet, roh', 77, 17.7, 0, 0.6, 0, 0, 0.2, '1 Filet:150', '', 'Kabeljau, Dorsch, Fischfilet'],
    ['pangasius-raw', 'Pangasiusfilet, roh', 90, 16, 0, 3, 0, 0, 0.25, '1 Filet:150', '', 'Pangasius, Fischfilet'],
    ['trout-raw', 'Forellenfilet, roh', 105, 19.5, 0, 3, 0, 0, 0.13, '1 Filet:120', '', 'Forelle'],
    ['fish-sticks', 'Fischstäbchen, zubereitet', 200, 12.5, 18, 8.5, 1.5, 1, 0.9, '1 Stück:30|5 Stück:150', '', 'Fish Sticks'],
    ['schlemmerfilet', 'Schlemmerfilet Bordelaise (TK)', 140, 11, 5, 8.5, 1.5, 0.5, 1.1, '1/2 Packung:190|1 Packung:380', '', 'Fischfilet überbacken, Ofenfisch'],
    ['shrimp-cooked', 'Garnelen, gekocht', 95, 20, 0.5, 1.2, 0, 0, 1.5, '1 Handvoll:50|1 Packung:150', '', 'Shrimps, Krabben, Scampi, Crevetten'],
    ['mackerel-smoked', 'Makrele, geräuchert', 300, 19, 0, 25, 0, 0, 2, '1 Filet:100', '', 'Makrele, Räucherfisch'],
    ['herring-tomato', 'Heringsfilets in Tomatensoße (Dose)', 190, 13, 4, 13.5, 3.5, 0.5, 1.2, '1 Dose:200', '', 'Hering, Fischdose, Tomatensauce'],
    ['sardines-oil', 'Sardinen in Öl (Dose), abgetropft', 210, 24, 0, 12.5, 0, 0, 0.9, '1 Dose (abgetropft):90', '', 'Sardinen, Ölsardinen'],
    ['matjes', 'Matjesfilet', 260, 16, 0, 22, 0, 0, 3.5, '1 Filet:50', '', 'Hering, Matjes'],
    ['surimi', 'Surimi (Krabbensticks)', 100, 8, 13, 1.5, 5, 0.3, 1.8, '1 Stick:17|1 Packung:250', 'snack', 'Krabbensticks, Crab Sticks'],
    ['calamari-fried', 'Tintenfischringe, frittiert', 195, 12, 15, 9.5, 0.8, 0.8, 1, '1 Portion:150', '', 'Calamari, Tintenfisch']
  ]],

  ['Milchprodukte & Eier', 'vegetarian', [
    ['magerquark', 'Magerquark', 67, 12, 4, 0.3, 4, 0, 0.1, '1 EL:30|1 Becher:250|1 Becher groß:500', 'breakfast', 'Quark, Speisequark mager, Low Fat Quark'],
    ['quark-20', 'Speisequark 20 % Fett i. Tr.', 109, 12.5, 3.5, 5, 3.5, 0, 0.1, '1 EL:30|1 Becher:250', 'breakfast', 'Quark, Halbfettquark'],
    ['quark-40', 'Speisequark 40 % Fett i. Tr.', 160, 11, 3.3, 11.4, 3.3, 0, 0.1, '1 EL:30|1 Becher:250', '', 'Quark, Sahnequark'],
    ['kraeuterquark', 'Kräuterquark (20 %)', 110, 9, 3.5, 6.5, 3, 0.3, 0.9, '1 EL:30|1 Becher:200', '', 'Quark, Kräuterquark, Dip'],
    ['skyr', 'Skyr natur', 63, 11, 4, 0.2, 4, 0, 0.1, '1 Becher klein:150|1 Portion:200|1 Becher groß:450', 'breakfast', 'Skyr, isländischer Joghurt'],
    ['skyr-fruit', 'Skyr mit Frucht', 85, 8.5, 11.5, 0.2, 11, 0.4, 0.1, '1 Becher:150', 'breakfast snack', 'Skyr Erdbeere, Skyr Heidelbeere, Fruchtskyr'],
    ['greek-yogurt', 'Joghurt griechischer Art 10 %', 120, 3.8, 4.3, 10, 4.3, 0, 0.1, '1 EL:20|1 Becher:150|1 Portion:200', 'breakfast', 'Griechischer Joghurt, Greek Yogurt'],
    ['greek-yogurt-light', 'Griechischer Joghurt 0,2 % (High Protein)', 57, 10, 3.5, 0.2, 3.5, 0, 0.1, '1 Becher:170|1 Portion:200', 'breakfast', 'Griechischer Joghurt fettarm, Greek Yogurt, Protein Joghurt'],
    ['yogurt-15', 'Naturjoghurt 1,5 %', 47, 3.6, 4.5, 1.5, 4.5, 0, 0.13, '1 EL:20|1 Becher:150|1 Becher groß:500', 'breakfast', 'Joghurt, Joghurt fettarm'],
    ['yogurt-35', 'Naturjoghurt 3,5 %', 66, 3.8, 4.5, 3.5, 4.5, 0, 0.13, '1 EL:20|1 Becher:150|1 Becher groß:500', 'breakfast', 'Joghurt, Vollmilchjoghurt'],
    ['fruit-yogurt', 'Fruchtjoghurt 3,5 %', 100, 3.4, 14, 3.2, 13, 0.3, 0.12, '1 Becher:150', 'breakfast snack', 'Joghurt mit Frucht, Erdbeerjoghurt'],
    ['protein-pudding', 'Proteinpudding (z. B. Schoko)', 76, 10, 6, 1.5, 4.5, 0.8, 0.25, '1 Becher:200', 'snack', 'High Protein Pudding, Protein Pudding, Eiweißpudding'],
    ['chocolate-pudding', 'Schokopudding (Becher)', 110, 3, 18, 3, 15, 0.8, 0.15, '1 Becher:125', 'snack', 'Pudding, Schokoladenpudding'],
    ['rice-pudding', 'Milchreis (Fertigbecher)', 110, 3.3, 18, 2.8, 10, 0.2, 0.1, '1 Becher:200', 'snack breakfast', 'Milchreis'],
    ['cottage-cheese', 'Hüttenkäse (körniger Frischkäse)', 98, 11.5, 2.6, 4.3, 2.6, 0, 0.8, '1 EL:30|1 Becher:200', 'breakfast', 'Cottage Cheese, körniger Frischkäse'],
    ['cottage-cheese-light', 'Hüttenkäse light', 70, 13, 2.5, 1, 2.5, 0, 0.8, '1 Becher:200', 'breakfast', 'Hüttenkäse fettarm, Cottage Cheese'],
    ['harzer', 'Harzer Käse', 112, 27, 0, 0.5, 0, 0, 4.5, '1 Taler:25|1 Rolle:200', '', 'Harzer Roller, Handkäse, Sauermilchkäse, Mainzer'],
    ['egg', 'Ei (Hühnerei), roh', 143, 12.6, 0.7, 9.5, 0.7, 0, 0.35, '1 Ei (S):45|1 Ei (M):55|1 Ei (L):63', 'breakfast', 'Ei, Eier, Hühnerei'],
    ['egg-boiled', 'Ei, hart gekocht', 150, 12.9, 1.1, 10.6, 1.1, 0, 0.35, '1 Ei (M):55|2 Eier:110', 'breakfast snack', 'Gekochtes Ei, Frühstücksei, Eier'],
    ['egg-fried', 'Spiegelei (in Öl gebraten)', 196, 13.6, 0.8, 15.3, 0.8, 0, 0.5, '1 Spiegelei:60', 'breakfast', 'Ei gebraten, Eier'],
    ['scrambled-eggs', 'Rührei (mit Milch & Butter)', 165, 11, 1.5, 12.5, 1.5, 0, 0.6, '1 Portion (2 Eier):130|1 Portion (3 Eier):190', 'breakfast', 'Rührei, Eier'],
    ['egg-white', 'Eiklar (Eiweiß, flüssig)', 48, 10.5, 0.7, 0.2, 0.7, 0, 0.45, '1 Eiklar:33|1 EL:15|1 Glas:250', '', 'Eiweiß, Eiklar, Egg White'],
    ['milk-15', 'Milch 1,5 % (fettarm)', 47, 3.4, 4.9, 1.5, 4.9, 0, 0.11, '1 Schuss:30|1 Tasse:150|1 Glas:250', 'breakfast', 'Milch, fettarme Milch, H-Milch'],
    ['milk-35', 'Vollmilch 3,5 %', 64, 3.3, 4.8, 3.5, 4.8, 0, 0.11, '1 Schuss:30|1 Tasse:150|1 Glas:250', 'breakfast', 'Milch, Vollmilch'],
    ['milk-skim', 'Magermilch 0,1 %', 34, 3.4, 4.9, 0.1, 4.9, 0, 0.11, '1 Glas:250', 'breakfast', 'Milch, entrahmte Milch'],
    ['buttermilk', 'Buttermilch', 37, 3.4, 4, 0.5, 4, 0, 0.1, '1 Glas:250|1 Becher:500', '', ''],
    ['kefir', 'Kefir 1,5 %', 50, 3.5, 4.5, 1.5, 4.5, 0, 0.1, '1 Glas:250|1 Becher:500', 'breakfast', ''],
    ['cream', 'Schlagsahne 30 %', 292, 2.4, 3.2, 30, 3.2, 0, 0.08, '1 EL:15|1 Becher:200', '', 'Sahne, Schlagsahne'],
    ['cooking-cream-15', 'Kochsahne 15 %', 162, 2.9, 4, 15, 4, 0, 0.1, '1 EL:15|1 Becher:200', '', 'Sahne, Kochcreme, Cuisine'],
    ['sour-cream', 'Saure Sahne 10 %', 115, 3, 3.6, 10, 3.6, 0, 0.1, '1 EL:20|1 Becher:200', '', 'Sauerrahm'],
    ['schmand', 'Schmand 24 %', 240, 2.6, 3.4, 24, 3.4, 0, 0.1, '1 EL:20|1 Becher:200', '', ''],
    ['creme-fraiche', 'Crème fraîche 30 %', 292, 2.4, 2.6, 30, 2.6, 0, 0.08, '1 EL:20|1 Becher:150', '', 'Creme fraiche'],
    ['gouda', 'Gouda (48 % Fett i. Tr.)', 356, 24.5, 0, 28.5, 0, 0, 2, '1 Scheibe:25|1 Packung:150', 'breakfast', 'Käse, Gouda'],
    ['gouda-light', 'Gouda light (30 % Fett i. Tr.)', 273, 30, 0, 17, 0, 0, 2.2, '1 Scheibe:25|1 Packung:150', 'breakfast', 'Käse light, leichter Käse, Gouda'],
    ['edamer', 'Edamer (40 % Fett i. Tr.)', 333, 26, 0, 25.5, 0, 0, 2, '1 Scheibe:25', 'breakfast', 'Käse'],
    ['emmentaler', 'Emmentaler', 384, 28.5, 0, 30, 0, 0, 0.4, '1 Scheibe:25', 'breakfast', 'Käse, Schweizer Käse'],
    ['bergkaese', 'Bergkäse', 400, 28, 0, 32, 0, 0, 1.6, '1 Scheibe:25', 'breakfast', 'Käse, Allgäuer Bergkäse'],
    ['mozzarella', 'Mozzarella', 250, 18.5, 1, 19, 1, 0, 0.5, '1 Scheibe:25|1 Kugel (abgetropft):125', '', 'Käse, Büffelmozzarella'],
    ['mozzarella-light', 'Mozzarella light', 160, 19, 1, 9, 1, 0, 0.5, '1 Kugel (abgetropft):125', '', 'Mozzarella fettarm, Käse'],
    ['feta', 'Feta', 264, 14.2, 4.1, 21.3, 0.7, 0, 2.8, '1 Portion:50|1 Packung:200', '', 'Schafskäse, Hirtenkäse, Käse'],
    ['parmesan', 'Parmesan', 392, 32, 0, 29, 0, 0, 1.6, '1 EL gerieben:6|1 Portion:20', '', 'Parmigiano, Grana Padano, Hartkäse, Käse'],
    ['hard-cheese-veg', 'Hartkäse gerieben (vegetarisch, ohne Tierlab)', 390, 32, 0, 29, 0, 0, 1.6, '1 EL gerieben:6|1 Portion:20', '', 'Vegetarischer Parmesan, Montello, Hartkäse, Käse'],
    ['camembert', 'Camembert (45 % Fett i. Tr.)', 290, 20, 0, 23.5, 0, 0, 1.7, '1 Ecke:30|1 Packung:125', '', 'Käse, Brie, Weichkäse'],
    ['cream-cheese', 'Frischkäse (Doppelrahmstufe)', 255, 5.5, 3, 24, 3, 0, 0.75, '1 EL:20|1 Packung:200', 'breakfast', 'Frischkäse, Cream Cheese'],
    ['cream-cheese-light', 'Frischkäse, fettreduziert (light)', 125, 8, 4, 8.5, 4, 0, 0.8, '1 EL:20|1 Packung:200', 'breakfast', 'Frischkäse light, Frischkäse leicht'],
    ['grated-cheese', 'Reibekäse (Pizzakäse)', 352, 25, 0, 28, 0, 0, 1.8, '1 Handvoll:30|1 Packung:200', '', 'Geriebener Käse, Pizzakäse, Gratinkäse, Käse'],
    ['halloumi', 'Halloumi', 320, 21, 2, 25.5, 2, 0, 2.8, '1 Scheibe:30|1 Packung:225', '', 'Grillkäse, Käse'],
    ['halloumi-light', 'Halloumi light', 250, 25, 1.5, 16, 1.5, 0, 2.6, '1 Scheibe:30|1 Packung:200', '', 'Grillkäse light, Halloumi leicht, Käse'],
    ['feta-light', 'Feta light (Hirtenkäse leicht)', 180, 17, 1, 12, 0.5, 0, 2.8, '1 Portion:50|1 Packung:200', '', 'Schafskäse light, Hirtenkäse, Feta leicht, Käse'],
    ['paneer', 'Paneer', 300, 19, 3, 24, 2.5, 0, 0.05, '1 Portion:100|1 Packung:200', '', 'Indischer Käse, Frischkäse, Käse'],
    ['ricotta', 'Ricotta', 140, 9, 3.5, 10, 3.5, 0, 0.25, '1 EL:30|1 Becher:250', '', 'Ricotta, Frischkäse'],
    ['protein-quark-fruit', 'High-Protein-Quark mit Frucht', 65, 10, 5, 0.3, 4.5, 0.3, 0.1, '1 Becher:200|1 Becher groß:450', 'breakfast snack', 'Proteinquark, Protein Quark, Eiweißquark']
  ]],

  ['Brot & Backwaren', 'vegan breakfast', [
    ['wholegrain-bread', 'Vollkornbrot', 205, 6.8, 38, 1.2, 3, 7.5, 1.1, '1 Scheibe dünn:35|1 Scheibe:50', '', 'Brot, Schwarzbrot, Roggenvollkornbrot, Vollkorn'],
    ['mixed-bread', 'Mischbrot (Roggen-Weizen)', 218, 6.5, 43, 1.2, 2, 5, 1.2, '1 Scheibe:45', '', 'Brot, Graubrot, Bauernbrot'],
    ['spelt-bread', 'Dinkelbrot', 230, 8, 44, 1.8, 2.5, 5, 1.2, '1 Scheibe:50', '', 'Brot, Dinkel'],
    ['multigrain-bread', 'Mehrkornbrot', 240, 8, 38, 4.5, 2.5, 7, 1.2, '1 Scheibe:50', '', 'Körnerbrot, Brot, Sonnenblumenbrot'],
    ['pumpernickel', 'Pumpernickel', 190, 5, 36, 1, 4, 8, 1.1, '1 Scheibe:40', '', 'Brot, Schwarzbrot'],
    ['protein-bread', 'Eiweißbrot (Low Carb)', 260, 22, 7, 15, 1.5, 10, 1.1, '1 Scheibe:50', '-vegan vegetarian', 'Proteinbrot, Low Carb Brot, Brot'],
    ['toast', 'Toastbrot (Weizen)', 260, 8, 48, 3.5, 4.5, 3, 1.2, '1 Scheibe:25', '', 'Toast, Weißbrot, Sandwichtoast'],
    ['toast-wholegrain', 'Vollkorntoast', 240, 9, 41, 3.6, 4.5, 6, 1.1, '1 Scheibe:28', '', 'Toast, Vollkorn'],
    ['broetchen', 'Brötchen (Weizen)', 270, 9, 53, 1.5, 2, 3, 1.3, '1 Brötchen:55', '', 'Semmel, Schrippe, Weckle, Wecken'],
    ['broetchen-wholegrain', 'Vollkornbrötchen', 245, 9.5, 42, 2.5, 2.5, 6, 1.2, '1 Brötchen:65', '', 'Vollkornsemmel, Brötchen'],
    ['broetchen-seeds', 'Körnerbrötchen', 285, 10.5, 42, 7.5, 2, 6.5, 1.2, '1 Brötchen:70', '', 'Mehrkornbrötchen, Brötchen'],
    ['laugen-broetchen', 'Laugenbrötchen', 270, 8.5, 52, 2.5, 1.5, 2.5, 1.8, '1 Brötchen:70', '', 'Laugensemmel, Brezelbrötchen, Brötchen'],
    ['brezel', 'Laugenbrezel', 270, 8.5, 54, 2, 1.5, 2.5, 2.2, '1 Brezel:80', 'snack', 'Brezel, Breze, Brezn'],
    ['croissant', 'Croissant (Butter)', 406, 8, 45, 21, 7, 2.5, 1, '1 Croissant:60', '-vegan vegetarian', 'Hörnchen, Gipfeli'],
    ['baguette', 'Baguette', 255, 8.5, 51, 1.2, 2, 2.5, 1.4, '1 Scheibe:20|1/4 Baguette:60|1 Baguette:250', '', 'Weißbrot, Stangenweißbrot'],
    ['bagel', 'Bagel', 260, 10, 50, 1.5, 6, 2.5, 1.1, '1 Bagel:85', '', ''],
    ['wrap', 'Weizen-Tortilla (Wrap)', 310, 8.5, 52, 7, 3, 2.5, 1.2, '1 Wrap:62', '', 'Tortilla, Wrap'],
    ['flatbread', 'Fladenbrot', 260, 8.5, 52, 1.5, 2, 2.5, 1.2, '1/4 Fladenbrot:100|1 Fladenbrot:400', '', 'Pide, Türkisches Brot'],
    ['burger-bun', 'Burgerbrötchen', 275, 9, 48, 4.5, 6, 2.5, 1, '1 Brötchen:75', '-vegan vegetarian -breakfast', 'Burger Bun, Hamburgerbrötchen'],
    ['knaeckebrot', 'Knäckebrot (Roggen)', 340, 9, 66, 1.5, 2, 15, 1.1, '1 Scheibe:10', 'snack', 'Knäcke'],
    ['rice-cakes', 'Reiswaffeln (natur)', 387, 8.1, 81, 2.8, 0.6, 3.5, 0.05, '1 Waffel:8', 'snack', 'Reiswaffel, Puffreis'],
    ['zwieback', 'Zwieback', 395, 10, 74, 5, 12, 3.5, 0.6, '1 Scheibe:10', '-vegan vegetarian', ''],
    ['protein-roll', 'Eiweißbrötchen (Low Carb)', 270, 24, 8, 14, 1.5, 10, 1.2, '1 Brötchen:70', '-vegan vegetarian', 'Proteinbrötchen, Eiweißbrot, Low Carb Brötchen'],
    ['protein-wrap', 'High-Protein-Wrap', 280, 20, 35, 6, 2, 9, 1.3, '1 Wrap:60', '-breakfast', 'Protein Tortilla, Eiweiß Wrap'],
    ['pita', 'Pita-Brot', 270, 9, 55, 1.2, 1.5, 2.5, 1, '1 Pita:80', '-breakfast', 'Pitabrot, Pita Tasche']
  ]],

  ['Getreide, Nudeln & Reis', 'vegan', [
    ['oats', 'Haferflocken', 372, 13.5, 58.7, 7, 1.1, 10, 0.01, '1 EL:10|1 Portion:50|1 Schüssel:80', 'breakfast', 'Hafer, Oats, Porridge, Haferflocken zart, kernig'],
    ['oat-bran', 'Haferkleie', 345, 17, 46, 7, 1.5, 15, 0.01, '1 EL:10|1 Portion:30', 'breakfast', 'Kleie'],
    ['porridge-milk', 'Porridge mit Milch 1,5 % (gekocht)', 101, 5.1, 13.9, 2.4, 4.2, 1.5, 0.1, '1 Schüssel:300', '-vegan vegetarian breakfast', 'Haferbrei, Porridge, Oatmeal'],
    ['muesli', 'Müsli ohne Zuckerzusatz', 360, 9.5, 60, 6.5, 15, 8, 0.05, '1 Portion:50|1 Schüssel:70', 'breakfast', 'Früchtemüsli, Bircher'],
    ['granola', 'Knuspermüsli (Crunchy)', 450, 8.5, 62, 17, 22, 6, 0.3, '1 Portion:50', 'breakfast', 'Crunchy, Granola, Müsli'],
    ['cornflakes', 'Cornflakes', 375, 7.5, 83, 0.9, 8, 3, 1.1, '1 Portion:30|1 Schüssel:45', 'breakfast', 'Frühstücksflocken'],
    ['rice-raw', 'Reis, roh (weiß)', 350, 7, 78, 0.6, 0.2, 1.4, 0.01, '1 Portion:75|1 Kochbeutel:125', '', 'Reis, Basmati, Jasminreis, Langkornreis'],
    ['rice-cooked', 'Reis, gekocht (weiß)', 130, 2.7, 28.2, 0.3, 0.1, 0.4, 0.01, '1 Tasse:160|1 Portion:200|1 Teller:300', '', 'Reis, Basmati gekocht, Beilage'],
    ['brown-rice-raw', 'Vollkornreis, roh', 355, 7.5, 74, 2.5, 0.7, 3.5, 0.01, '1 Portion:75', '', 'Naturreis, Brauner Reis, Reis'],
    ['brown-rice-cooked', 'Vollkornreis, gekocht', 120, 2.6, 24, 1, 0.3, 1.6, 0.01, '1 Portion:200', '', 'Naturreis gekocht, Reis'],
    ['pasta-raw', 'Nudeln, roh (Hartweizen)', 357, 12.5, 70, 1.5, 3.5, 3, 0.01, '1 Portion:100|1 Packung:500', '', 'Pasta, Spaghetti, Penne, Fusilli, Makkaroni'],
    ['pasta-cooked', 'Nudeln, gekocht', 150, 5.3, 29.5, 0.7, 0.6, 1.8, 0.01, '1 Portion:230|1 Teller:300', '', 'Pasta, Spaghetti gekocht, Penne'],
    ['pasta-wholegrain-raw', 'Vollkornnudeln, roh', 350, 13.5, 64, 2.5, 3, 8, 0.02, '1 Portion:100|1 Packung:500', '', 'Vollkornpasta, Vollkornspaghetti, Nudeln'],
    ['pasta-wholegrain-cooked', 'Vollkornnudeln, gekocht', 145, 5.5, 26, 1, 1, 3.5, 0.01, '1 Portion:230', '', 'Vollkornpasta, Nudeln'],
    ['lentil-pasta-raw', 'Linsennudeln, roh', 340, 25, 48, 2, 2, 8, 0.02, '1 Portion:100', '', 'Protein-Pasta, Linsenpasta, Hülsenfrucht-Nudeln'],
    ['couscous-raw', 'Couscous, roh', 360, 12, 72, 1.5, 1, 5, 0.02, '1 Portion:70', '', ''],
    ['couscous-cooked', 'Couscous, gekocht', 112, 3.8, 23, 0.2, 0.1, 1.4, 0.01, '1 Portion:200', '', ''],
    ['bulgur-raw', 'Bulgur, roh', 350, 12, 69, 1.5, 0.4, 8, 0.02, '1 Portion:70', '', ''],
    ['bulgur-cooked', 'Bulgur, gekocht', 83, 3.1, 15, 0.2, 0.1, 4.5, 0.01, '1 Portion:200', '', ''],
    ['quinoa-raw', 'Quinoa, roh', 368, 14, 58, 6, 3.5, 7, 0.01, '1 Portion:70', '', ''],
    ['quinoa-cooked', 'Quinoa, gekocht', 120, 4.4, 19, 1.9, 0.9, 2.8, 0.02, '1 Portion:185', '', ''],
    ['millet-raw', 'Hirse, roh', 355, 11, 69, 4, 0.5, 4, 0.01, '1 Portion:70', '', 'Goldhirse'],
    ['gnocchi', 'Gnocchi (Kühlregal)', 155, 3.8, 33, 0.4, 0.5, 2, 1.2, '1 Portion:200|1 Packung:400', '', ''],
    ['tortellini-cheese', 'Tortellini mit Käsefüllung (Kühlregal), ungekocht', 290, 11.5, 45, 7, 2, 2.5, 1, '1 Portion:125|1 Packung:250', '-vegan vegetarian', 'Tortellini, Frischepasta'],
    ['spaetzle-cooked', 'Eierspätzle, gekocht', 150, 5.5, 28, 1.8, 0.5, 1.2, 0.3, '1 Portion:200', '-vegan vegetarian', 'Spätzle, Knöpfle'],
    ['rice-noodles-raw', 'Reisnudeln, roh', 360, 6, 80, 0.6, 0.1, 1.6, 0.05, '1 Portion:75', '', 'Glasnudeln, Asia-Nudeln'],
    ['flour', 'Weizenmehl Type 405', 348, 10, 72, 1, 0.7, 4, 0.01, '1 EL:10|1 Tasse:120', '', 'Mehl'],
    ['semolina-raw', 'Weichweizengrieß, roh', 345, 10.5, 71, 1, 0.8, 4, 0.01, '1 EL:12|1 Portion:40', '', 'Grieß, Hartweizengrieß'],
    ['lasagne-sheets-raw', 'Lasagneplatten, roh', 355, 12, 71, 1.5, 3, 3, 0.02, '1 Platte:18|1 Portion:60', '', 'Lasagneblätter, Nudelplatten, Pasta'],
    ['mie-noodles-raw', 'Mie-Nudeln, roh (ohne Ei)', 355, 12, 71, 1.5, 2, 3.5, 1, '1 Portion:75|1 Packung:250', '', 'Mie Nudeln, Asia-Nudeln, Wok-Nudeln, Ramen-Nudeln'],
    ['protein-oats', 'Protein-Porridge-Mix (mit Milchprotein)', 380, 30, 45, 7, 4, 7, 0.2, '1 Portion:60|1 Schüssel:80', '-vegan vegetarian breakfast', 'Protein Oats, Protein Porridge, Proteinhaferflocken'],
    ['buckwheat-raw', 'Buchweizen, roh', 343, 10, 71, 1.7, 0.5, 3.7, 0.01, '1 Portion:70', '', 'Buchweizen'],
    ['polenta-raw', 'Polenta (Maisgrieß), roh', 350, 8, 74, 1.5, 0.6, 4, 0.01, '1 Portion:70', '', 'Maisgrieß, Polenta'],
    ['chickpea-pasta-raw', 'Kichererbsennudeln, roh', 350, 21, 50, 6, 3, 11, 0.05, '1 Portion:100|1 Packung:250', '', 'Protein-Pasta, Kichererbsenpasta, Hülsenfrucht-Nudeln'],
    ['edamame-pasta-raw', 'Edamame-Nudeln (Sojabohnen), roh', 340, 44, 9, 9, 3, 22, 0.05, '1 Portion:80|1 Packung:200', '', 'Sojanudeln, Edamame Spaghetti, Protein-Pasta']
  ]],

  ['Obst', 'vegan snack', [
    ['banana', 'Banane', 93, 1.2, 20, 0.2, 17, 1.7, 0, '1 kleine Banane:90|1 Banane:120|1 große Banane:150', 'breakfast', ''],
    ['apple', 'Apfel', 54, 0.3, 12, 0.2, 10, 2, 0, '1 kleiner Apfel:120|1 Apfel:150|1 großer Apfel:200', '', 'Äpfel'],
    ['pear', 'Birne', 55, 0.5, 12.4, 0.3, 10, 3, 0, '1 Birne:170', '', ''],
    ['orange', 'Orange', 47, 1, 9, 0.2, 8.5, 2, 0, '1 Orange (geschält):150', '', 'Apfelsine'],
    ['mandarin', 'Mandarine', 50, 0.7, 10, 0.3, 9.5, 1.7, 0, '1 Mandarine:60', '', 'Clementine'],
    ['kiwi', 'Kiwi', 51, 1, 9.1, 0.6, 9, 3, 0, '1 Kiwi:75', '', ''],
    ['grapes', 'Weintrauben', 70, 0.7, 15.6, 0.3, 15.5, 1.5, 0, '1 Handvoll:80|1 Schale:150', '', 'Trauben'],
    ['strawberries', 'Erdbeeren', 34, 0.8, 5.5, 0.4, 5, 1.6, 0, '1 Handvoll:80|1 Portion:150|1 Schale:500', 'breakfast', 'Beeren'],
    ['blueberries', 'Heidelbeeren', 42, 0.6, 7.4, 0.6, 7, 3, 0, '1 Handvoll:70|1 Schale:125', 'breakfast', 'Blaubeeren, Beeren'],
    ['raspberries', 'Himbeeren', 36, 1.3, 4.8, 0.3, 4.5, 6.5, 0, '1 Handvoll:60|1 Schale:125', 'breakfast', 'Beeren'],
    ['berries-frozen', 'Beerenmischung (TK)', 40, 1, 6.5, 0.4, 5.5, 4, 0, '1 Portion:100|1 Beutel:300', 'breakfast', 'Beeren, Waldbeeren, Tiefkühlbeeren, Frozen Berries'],
    ['mango', 'Mango', 62, 0.6, 13.5, 0.4, 13, 1.7, 0, '1 Portion:100|1 Mango (Fruchtfleisch):300', '', ''],
    ['pineapple', 'Ananas', 55, 0.5, 12.4, 0.2, 12, 1.2, 0, '1 Scheibe:85|1 Portion:150', '', ''],
    ['watermelon', 'Wassermelone', 30, 0.6, 7.5, 0.2, 7, 0.4, 0, '1 Stück:300', '', 'Melone'],
    ['honeydew', 'Honigmelone', 54, 0.9, 12.4, 0.1, 12, 0.9, 0.05, '1 Stück:200', '', 'Melone, Galiamelone'],
    ['peach', 'Pfirsich', 42, 0.8, 9, 0.1, 8.5, 1.7, 0, '1 Pfirsich:130', '', ''],
    ['nectarine', 'Nektarine', 44, 1, 9.5, 0.3, 9, 1.7, 0, '1 Nektarine:140', '', ''],
    ['cherries', 'Kirschen', 63, 0.9, 13.3, 0.3, 13, 1.3, 0, '1 Handvoll:80|1 Schale:250', '', ''],
    ['plum', 'Pflaume', 47, 0.6, 10, 0.2, 9.5, 1.6, 0, '1 Pflaume:35', '', 'Zwetschge'],
    ['grapefruit', 'Grapefruit', 38, 0.6, 7.4, 0.2, 7, 1.6, 0, '1/2 Grapefruit:150', '', 'Pampelmuse'],
    ['lemon', 'Zitrone', 29, 1.1, 6.5, 0.3, 2.5, 1.5, 0, '1 EL Saft:15|1 Zitrone:100', '-snack', 'Zitronensaft'],
    ['avocado', 'Avocado', 167, 2, 1.8, 15.4, 0.4, 6.5, 0.01, '1/2 Avocado:70|1 Avocado:140', '-snack', ''],
    ['dates-dried', 'Datteln, getrocknet', 282, 2.5, 65, 0.4, 63, 8, 0.01, '1 Dattel:8|1 Medjool-Dattel:24', '', 'Trockenobst'],
    ['raisins', 'Rosinen', 300, 2.5, 68, 0.5, 66, 3.7, 0.03, '1 EL:15|1 Handvoll:30', '', 'Sultaninen, Trockenobst'],
    ['apricots-dried', 'Aprikosen, getrocknet', 241, 3.4, 48, 0.5, 43, 7.5, 0.02, '1 Stück:8|1 Handvoll:40', '', 'Trockenaprikosen, Trockenobst'],
    ['applesauce', 'Apfelmus', 68, 0.2, 15.5, 0.1, 14, 1.2, 0, '1 EL:20|1 Portion:125|1 Glas:360', '', 'Apfelmark']
  ]],

  ['Gemüse', 'vegan', [
    ['potato-raw', 'Kartoffeln, roh', 75, 2, 15.6, 0.1, 0.8, 2, 0.01, '1 Kartoffel:100|1 Portion:250', '', 'Kartoffel, Erdäpfel'],
    ['potato-boiled', 'Kartoffeln, gekocht (Salz-/Pellkartoffeln)', 72, 2, 15, 0.1, 0.8, 1.8, 0.2, '1 Kartoffel:100|1 Portion:250', '', 'Salzkartoffeln, Pellkartoffeln, Kartoffel'],
    ['fried-potatoes', 'Bratkartoffeln', 140, 2.5, 17, 6.5, 0.8, 1.8, 0.8, '1 Portion:200', '', 'Röstkartoffeln, Kartoffel'],
    ['mashed-potatoes', 'Kartoffelpüree (mit Milch & Butter)', 95, 2, 12.5, 4, 2, 1.3, 0.6, '1 Portion:200', '-vegan vegetarian', 'Kartoffelbrei, Stampf, Püree'],
    ['sweet-potato-raw', 'Süßkartoffel, roh', 86, 1.6, 17.1, 0.1, 4.2, 3, 0.14, '1 Portion:200|1 Süßkartoffel:300', '', 'Batate, Sweet Potato'],
    ['sweet-potato-baked', 'Süßkartoffel, gebacken', 90, 2, 18.4, 0.2, 6.5, 3.3, 0.09, '1 Portion:200', '', 'Ofen-Süßkartoffel, Sweet Potato'],
    ['broccoli', 'Brokkoli', 34, 2.8, 4, 0.4, 2, 3, 0.05, '1 Portion:200|1 Kopf:400', '', 'Broccoli'],
    ['cauliflower', 'Blumenkohl', 25, 1.9, 3, 0.3, 2.4, 2.3, 0.04, '1 Portion:200|1 Kopf:800', '', ''],
    ['spinach', 'Spinat, roh', 23, 2.9, 1.4, 0.4, 0.4, 2.6, 0.17, '1 Handvoll:30|1 Portion:150', '', 'Babyspinat, Blattspinat'],
    ['creamed-spinach', 'Rahmspinat (TK)', 60, 2.8, 3, 4, 1.5, 2, 0.7, '1 Portion:200', '-vegan vegetarian', 'Spinat'],
    ['tomato', 'Tomate', 18, 0.9, 2.6, 0.2, 2.6, 1.3, 0.01, '1 Tomate:80|1 Handvoll Cherrytomaten:100', '', 'Tomaten, Cherrytomaten, Strauchtomaten'],
    ['cucumber', 'Gurke', 12, 0.6, 1.8, 0.1, 1.7, 0.6, 0.01, '1 Scheibe:10|1 Portion:100|1 Gurke:400', 'snack', 'Salatgurke, Snackgurke'],
    ['bell-pepper', 'Paprika', 30, 1, 5.2, 0.3, 4.5, 2, 0.01, '1/2 Paprika:75|1 Paprika:150', 'snack', 'Paprikaschote, Spitzpaprika'],
    ['carrot', 'Karotte', 36, 0.9, 6.8, 0.2, 4.7, 2.8, 0.1, '1 Karotte:80|1 Portion:150', 'snack', 'Möhre, Möhren, Karotten, Mohrrübe'],
    ['onion', 'Zwiebel', 40, 1.1, 7.6, 0.1, 5, 1.8, 0.01, '1 Zwiebel:80', '', 'Zwiebeln, Gemüsezwiebel'],
    ['garlic', 'Knoblauch', 149, 6.4, 28, 0.5, 1, 2.1, 0.04, '1 Zehe:4', '', ''],
    ['zucchini', 'Zucchini', 19, 1.6, 2.1, 0.4, 1.8, 1.1, 0.01, '1 Zucchini:250', '', ''],
    ['eggplant', 'Aubergine', 24, 1.2, 3.5, 0.2, 3, 2.8, 0.01, '1 Aubergine:300', '', ''],
    ['mushrooms', 'Champignons', 22, 3.1, 2.3, 0.3, 1.5, 1, 0.02, '1 Portion:150|1 Packung:250', '', 'Pilze, Champignon'],
    ['iceberg', 'Eisbergsalat', 14, 0.9, 2, 0.1, 1.8, 1.2, 0.03, '1 Portion:80|1 Kopf:500', '', 'Salat, Eisberg'],
    ['lettuce', 'Kopfsalat / Blattsalat', 15, 1.2, 1.5, 0.2, 1.2, 1.4, 0.02, '1 Portion:80', '', 'Salat, Blattsalat, Feldsalat, Römersalat'],
    ['rocket', 'Rucola', 25, 2.6, 2.1, 0.7, 2, 1.6, 0.07, '1 Handvoll:30|1 Packung:125', '', 'Rauke, Salat'],
    ['corn-can', 'Mais (Dose), abgetropft', 80, 2.9, 14, 1.2, 4.5, 3, 0.4, '1 EL:20|1 Portion:70|1 Dose (abgetropft):285', '', 'Mais, Zuckermais'],
    ['peas-frozen', 'Erbsen (TK)', 80, 5.4, 10.5, 0.4, 4.5, 5, 0.01, '1 Portion:150', '', 'Erbsen, Erbsen tiefgekühlt'],
    ['green-beans', 'Grüne Bohnen', 31, 1.8, 4.3, 0.2, 2.5, 2.7, 0.01, '1 Portion:150', '', 'Brechbohnen, Prinzessbohnen'],
    ['veg-mix-frozen', 'Gemüsemischung (TK)', 45, 2.5, 6, 0.4, 3, 3, 0.05, '1 Portion:200|1 Beutel:450', '', 'Wokgemüse, Pfannengemüse, Tiefkühlgemüse'],
    ['asparagus', 'Spargel (weiß)', 18, 1.9, 2, 0.1, 1.8, 1.5, 0.01, '1 Portion:400', '', ''],
    ['kohlrabi', 'Kohlrabi', 27, 1.7, 4, 0.1, 3.5, 1.5, 0.05, '1 Kohlrabi:250', 'snack', ''],
    ['leek', 'Lauch', 29, 1.5, 4.8, 0.3, 2.5, 2.3, 0.01, '1 Stange:200', '', 'Porree'],
    ['red-cabbage', 'Rotkohl (Glas)', 60, 1, 11, 0.7, 9.5, 2.5, 0.6, '1 Portion:150', '', 'Rotkraut, Blaukraut'],
    ['sauerkraut', 'Sauerkraut', 19, 1.5, 2, 0.3, 0.5, 2.2, 1.4, '1 Portion:150', '', ''],
    ['pumpkin', 'Kürbis (Hokkaido)', 49, 1.7, 9.5, 0.3, 4.5, 2.5, 0.01, '1 Portion:200', '', 'Hokkaido'],
    ['radish', 'Radieschen', 16, 1, 2.1, 0.1, 1.9, 1.6, 0.04, '1 Handvoll:50|1 Bund:150', 'snack', ''],
    ['canned-tomatoes', 'Gehackte Tomaten (Dose)', 22, 1.2, 3.5, 0.2, 3.2, 1, 0.05, '1 Dose:400', '', 'Tomaten Dose, Pizzatomaten, stückige Tomaten'],
    ['kale', 'Grünkohl', 40, 4.3, 2.5, 0.9, 2, 4.2, 0.1, '1 Portion:200', '', 'Kale, Braunkohl'],
    ['brussels-sprouts', 'Rosenkohl', 43, 4.5, 3.3, 0.3, 2.5, 4.4, 0.02, '1 Portion:200', '', 'Kohlsprossen'],
    ['red-beet', 'Rote Bete, vorgegart', 44, 1.5, 8.5, 0.1, 8, 2.5, 0.2, '1 Knolle:100|1 Packung:500', '', 'Rote Rüben, Rote Beete'],
    ['white-cabbage', 'Weißkohl', 29, 1.3, 4.2, 0.2, 3.9, 3, 0.03, '1 Portion:200|1 Kopf:1200', '', 'Weißkraut, Spitzkohl, Kohl'],
    ['spring-onion', 'Frühlingszwiebeln', 29, 1.6, 4, 0.3, 2.3, 2, 0.02, '1 Stück:20|1 Bund:120', '', 'Lauchzwiebeln, Frühlingszwiebel, Schnittzwiebel'],
    ['ginger', 'Ingwer, frisch', 61, 1.5, 11, 0.8, 1.7, 2, 0.03, '1 Scheibe:3|1 Stück (daumengroß):20', '', 'Ingwerwurzel'],
    ['olives', 'Oliven, abgetropft', 150, 1, 1, 15, 0.2, 3, 3.5, '5 Stück:20|1 Portion:40', '', 'Grüne Oliven, Schwarze Oliven']
  ]],

  ['Hülsenfrüchte & Tofu', 'vegan', [
    ['lentils-red-raw', 'Rote Linsen, roh', 345, 24, 52, 2.2, 1.6, 11, 0.02, '1 Portion:60|1 Packung:500', '', 'Linsen, Red Lentils'],
    ['lentils-raw', 'Linsen (Teller-/Berglinsen), roh', 320, 24, 45, 1.5, 1.8, 17, 0.02, '1 Portion:60', '', 'Linsen, Tellerlinsen, Berglinsen'],
    ['lentils-cooked', 'Linsen, gekocht', 110, 9, 14, 0.4, 0.8, 4.5, 0.2, '1 Portion:150|1 Dose (abgetropft):265', '', 'Linsen'],
    ['chickpeas-can', 'Kichererbsen (Dose), abgetropft', 120, 7, 16, 2.5, 0.5, 6, 0.5, '1 Portion:130|1 Dose (abgetropft):265', '', ''],
    ['chickpeas-dry', 'Kichererbsen, getrocknet', 340, 19, 44, 6, 3, 12, 0.05, '1 Portion:60', '', ''],
    ['kidney-beans-can', 'Kidneybohnen (Dose), abgetropft', 105, 7.5, 14, 0.5, 0.5, 6.5, 0.5, '1 Portion:125|1 Dose (abgetropft):250', '', 'Kidney, rote Bohnen'],
    ['black-beans-can', 'Schwarze Bohnen (Dose), abgetropft', 100, 7, 13, 0.5, 0.3, 7, 0.5, '1 Portion:125|1 Dose (abgetropft):240', '', 'Black Beans, Bohnen'],
    ['baked-beans', 'Weiße Bohnen in Tomatensoße (Baked Beans)', 85, 4.7, 12.5, 0.4, 4.5, 4, 0.6, '1/2 Dose:207|1 Dose:415', '', 'Baked Beans, Bohnen'],
    ['tofu', 'Tofu natur', 125, 13.5, 1.5, 7.5, 0.5, 1, 0.02, '1 Portion:100|1 Packung:200', '', ''],
    ['tofu-smoked', 'Räuchertofu', 160, 16.5, 2, 9.5, 0.7, 1.5, 0.9, '1 Portion:100|1 Packung:200', '', 'Tofu geräuchert'],
    ['tempeh', 'Tempeh', 192, 20.3, 7.6, 10.8, 0.5, 3, 0.02, '1 Portion:100|1 Packung:200', '', ''],
    ['soy-granules', 'Sojagranulat (trocken)', 330, 50, 18, 1.5, 7, 17, 0.03, '1 Portion:50', '', 'Sojahack, TVP, Sojaschnetzel'],
    ['edamame', 'Edamame (TK, geschält)', 121, 11.9, 3.7, 5.2, 2.2, 5.2, 0.02, '1 Portion:100', 'snack', 'Sojabohnen'],
    ['vegan-mince', 'Veganes Hack (Erbsen-/Sojaprotein)', 180, 18, 3.5, 10, 1.5, 5, 1.5, '1 Portion:125|1 Packung:180', '', 'Vegan Hack, Hackfleischersatz'],
    ['vegan-patty', 'Veganer Burger-Patty', 230, 17, 6, 15, 1.5, 4, 1.4, '1 Patty:113', '', 'Vegan Burger, Pflanzenburger'],
    ['seitan', 'Seitan', 140, 25, 4, 2, 0.5, 0.6, 1.2, '1 Portion:100', '', 'Weizeneiweiß'],
    ['soy-chunks', 'Sojaschnetzel, trocken', 340, 50, 15, 1.5, 7, 17, 0.03, '1 Portion:50|1 Packung:200', '', 'Sojaschnetzel grob, Soja Chunks, TVP, Sojafleisch'],
    ['soy-chunks-cooked', 'Sojaschnetzel, eingeweicht & gegart', 110, 16.5, 5, 0.5, 2.3, 5.6, 0.4, '1 Portion:150', '', 'Sojaschnetzel gekocht, Soja Chunks'],
    ['silken-tofu', 'Seidentofu', 55, 5.5, 1.5, 3, 0.5, 0.3, 0.02, '1 Packung:400', '', 'Silken Tofu, Tofu weich'],
    ['soy-yogurt', 'Sojajoghurt natur (ungesüßt)', 42, 4, 0.5, 2.3, 0.4, 1, 0.1, '1 EL:20|1 Becher:150|1 Becher groß:500', 'breakfast', 'Joghurt vegan, Veganer Joghurt, Sojaghurt, Joghurtalternative'],
    ['tofu-firm', 'Tofu extra fest (High Protein)', 150, 17, 1.5, 8.5, 0.5, 1, 0.02, '1 Portion:100|1 Packung:200', '', 'Tofu fest, Protein Tofu'],
    ['tofu-marinated', 'Tofu mariniert (Kräuter/Teriyaki)', 160, 15, 4, 9, 2.5, 1, 1.5, '1 Portion:100|1 Packung:175', '', 'Marinierter Tofu, Tofu Teriyaki'],
    ['tofu-nuggets', 'Tofu-Nuggets, paniert', 230, 13, 18, 11, 1.5, 3, 1.3, '1 Portion:125|1 Packung:250', '', 'Tofu Nuggets, Vegane Nuggets'],
    ['seitan-gyros', 'Seitan-Gyros (gewürzt)', 190, 24, 7, 7, 1.5, 1.5, 1.8, '1 Portion:150|1 Packung:200', '', 'Veganes Gyros, Seitan, Gyros vegan'],
    ['vegan-schnitzel', 'Veganes Schnitzel (paniert)', 230, 15, 16, 11, 1.5, 4, 1.4, '1 Schnitzel:100|1 Packung:180', '', 'Veggie Schnitzel, Soja Schnitzel'],
    ['veggie-patty', 'Vegetarisches Gemüse-Bratling-Patty', 200, 6, 20, 10, 2.5, 4, 1.2, '1 Patty:90', '-vegan vegetarian', 'Gemüsebratling, Veggie Patty, Gemüseburger'],
    ['vegan-nuggets', 'Vegane Nuggets (Soja/Weizen)', 220, 14, 17, 10, 1, 4, 1.4, '6 Stück:110|1 Packung:250', '', 'Veggie Nuggets, Chicken-Style Nuggets'],
    ['vegan-sausage', 'Vegane Bratwurst', 220, 16, 5, 15, 1, 3, 1.8, '1 Wurst:75|1 Packung:200', '', 'Veggie Wurst, Vegane Wurst'],
    ['vegan-cold-cut', 'Veganer Aufschnitt (Seitan/Erbse)', 180, 18, 6, 9, 1, 2, 2, '1 Scheibe:15|1 Packung:80', 'breakfast', 'Veggie Aufschnitt, Vegane Wurst'],
    ['white-beans-can', 'Weiße Bohnen (Dose), abgetropft', 95, 6.5, 13, 0.4, 0.5, 6, 0.5, '1 Portion:125|1 Dose (abgetropft):250', '', 'Cannellini, Bohnen'],
    ['lentils-beluga-raw', 'Belugalinsen, roh', 325, 25, 45, 1.5, 2, 17, 0.02, '1 Portion:60', '', 'Linsen, schwarze Linsen'],
    ['tofu-scramble', 'Tofu-Rührei (Scramble)', 120, 11, 2.5, 7.5, 1, 1, 0.8, '1 Portion:200', 'vegan breakfast', 'Rührtofu, Tofu Scramble, veganes Rührei']
  ]],

  ['Nüsse & Samen', 'vegan snack', [
    ['peanuts', 'Erdnüsse (geröstet)', 600, 25, 12, 50, 4.5, 8, 0.02, '1 Handvoll:30', '', 'Nüsse'],
    ['almonds', 'Mandeln', 590, 21, 9, 50, 4.4, 12.5, 0.01, '10 Stück:12|1 Handvoll:30', '', 'Nüsse'],
    ['walnuts', 'Walnüsse', 680, 15, 7, 67, 2.6, 6.5, 0.01, '1 Walnusskern:5|1 Handvoll:30', '', 'Nüsse'],
    ['cashews', 'Cashewkerne', 580, 18, 27, 44, 6, 3.3, 0.03, '1 Handvoll:30', '', 'Cashews, Nüsse'],
    ['hazelnuts', 'Haselnüsse', 650, 15, 6, 62, 4, 8, 0.01, '1 Handvoll:30', '', 'Nüsse'],
    ['pistachios', 'Pistazien (geröstet, gesalzen)', 590, 21, 18, 46, 7.5, 10, 1, '1 Handvoll:30', '', 'Nüsse'],
    ['mixed-nuts', 'Nussmischung (ungesalzen)', 620, 18, 10, 55, 4, 8, 0.02, '1 Handvoll:30', '', 'Nüsse, Nusskernmischung'],
    ['trail-mix', 'Studentenfutter', 480, 13, 32, 32, 25, 6, 0.03, '1 Handvoll:30|1 Beutel:200', '', 'Nüsse & Rosinen, Trail Mix'],
    ['sunflower-seeds', 'Sonnenblumenkerne', 584, 21, 12, 51, 2.6, 8.6, 0.01, '1 EL:10|1 Handvoll:30', '-snack', 'Kerne'],
    ['pumpkin-seeds', 'Kürbiskerne', 559, 30, 4.7, 49, 1.4, 6, 0.02, '1 EL:10|1 Handvoll:30', '', 'Kerne'],
    ['chia', 'Chiasamen', 450, 21, 5, 31, 0.5, 34, 0.04, '1 EL:12', '-snack breakfast', 'Chia'],
    ['flaxseed', 'Leinsamen (geschrotet)', 500, 24, 1.6, 37, 1.5, 27, 0.08, '1 EL:10', '-snack breakfast', ''],
    ['sesame', 'Sesam', 580, 18, 10, 50, 0.5, 11, 0.03, '1 EL:10', '-snack', ''],
    ['coconut-flakes', 'Kokosraspeln', 660, 6.5, 6.5, 64, 6, 16, 0.04, '1 EL:6', '-snack', 'Kokosflocken'],
    ['peanut-butter', 'Erdnussbutter (Erdnussmus)', 620, 25, 11, 52, 6, 6, 0.6, '1 TL:5|1 EL:15', '-snack breakfast', 'Erdnussmus, Peanut Butter'],
    ['almond-butter', 'Mandelmus', 620, 24, 7, 53, 4.5, 10, 0.02, '1 TL:5|1 EL:15', '-snack breakfast', 'Mandelbutter'],
    ['cashew-butter', 'Cashewmus', 600, 20, 25, 47, 6, 3.5, 0.03, '1 TL:5|1 EL:15', '-snack breakfast', 'Nussmus, Cashewbutter'],
    ['hazelnut-butter', 'Haselnussmus', 650, 15, 6, 62, 4.5, 9, 0.01, '1 TL:5|1 EL:15', '-snack breakfast', 'Nussmus, Haselnussbutter'],
    ['peanut-powder', 'Erdnusspulver, entölt (PB-Pulver)', 400, 50, 15, 12, 8, 15, 0.05, '1 EL:12|1 Portion:30', '-snack', 'PB2, Erdnussmehl, Erdnussprotein'],
    ['tahini', 'Tahin (Sesammus)', 620, 20, 6, 56, 0.5, 9.5, 0.1, '1 TL:5|1 EL:15', '-snack', 'Tahini, Sesampaste, Nussmus'],
    ['hemp-seeds', 'Hanfsamen, geschält', 580, 31, 2, 49, 1.5, 4, 0.01, '1 EL:10|1 Portion:30', '-snack breakfast', 'Hanfherzen, Hanf'],
    ['nut-mix-salted', 'Nussmischung, geröstet & gesalzen', 620, 20, 12, 53, 4, 7, 1.2, '1 Handvoll:30|1 Beutel:150', '', 'Nüsse gesalzen, Partynüsse'],
    ['nut-bar', 'Nussriegel', 500, 14, 30, 35, 20, 7, 0.3, '1 Riegel:35', '', 'Nuss Riegel, Nut Bar']
  ]],

  ['Fette & Öle', 'vegan', [
    ['olive-oil', 'Olivenöl', 884, 0, 0, 100, 0, 0, 0, '1 TL:4|1 EL:10', '', 'Öl'],
    ['sunflower-oil', 'Sonnenblumenöl', 884, 0, 0, 100, 0, 0, 0, '1 TL:4|1 EL:10', '', 'Öl, Bratöl'],
    ['rapeseed-oil', 'Rapsöl', 884, 0, 0, 100, 0, 0, 0, '1 TL:4|1 EL:10', '', 'Öl'],
    ['linseed-oil', 'Leinöl', 884, 0, 0, 100, 0, 0, 0, '1 TL:4|1 EL:10', '', 'Öl, Omega-3'],
    ['coconut-oil', 'Kokosöl', 884, 0, 0, 100, 0, 0, 0, '1 TL:4|1 EL:10', '', 'Kokosfett, Öl'],
    ['butter', 'Butter', 741, 0.7, 0.6, 83.2, 0.6, 0, 0.03, '1 TL:5|1 EL:12|1 Packung:250', '-vegan vegetarian breakfast', ''],
    ['margarine', 'Margarine', 720, 0.2, 0.4, 80, 0.4, 0, 0.3, '1 TL:5|1 EL:12', 'breakfast', 'Pflanzenmargarine, Streichfett'],
    ['ghee', 'Ghee (Butterschmalz)', 898, 0.3, 0, 99.5, 0, 0, 0, '1 TL:4|1 EL:10', '-vegan vegetarian', 'Butterschmalz'],
    ['lard', 'Schweineschmalz', 900, 0, 0, 99.7, 0, 0, 0, '1 TL:5|1 EL:12', '-vegan meat', 'Schmalz'],
    ['coconut-milk', 'Kokosmilch (Dose)', 197, 2, 2.8, 21, 2, 0.8, 0.03, '1 EL:15|1/2 Dose:200|1 Dose:400', '', '']
  ]],

  ['Snacks & Süßes', 'snack vegetarian', [
    ['milk-chocolate', 'Vollmilchschokolade', 535, 7, 56, 31, 55, 2, 0.25, '1 Stück:4|1 Reihe:17|1 Tafel:100', '', 'Schokolade, Schoki'],
    ['dark-chocolate', 'Zartbitterschokolade 70 %', 570, 9, 34, 42, 28, 11, 0.03, '1 Stück:5|1 Tafel:100', 'vegan', 'Schokolade, Bitterschokolade'],
    ['gummy-bears', 'Fruchtgummi (Gummibärchen)', 343, 6.9, 77, 0.5, 46, 0, 0.07, '1 Minitüte:10|1 Handvoll:25|1 Tüte:200', '-vegetarian meat', 'Gummibärchen, Weingummi'],
    ['licorice', 'Lakritz', 350, 4, 78, 0.5, 50, 0.5, 0.5, '1 Handvoll:25', '', 'Lakritze'],
    ['chips', 'Kartoffelchips', 536, 6, 50, 34, 0.5, 4.5, 1.3, '1 Handvoll:25|1 Tüte:175', 'vegan', 'Chips'],
    ['tortilla-chips', 'Tortilla-Chips', 490, 7, 60, 24, 1.5, 5.5, 1.2, '1 Handvoll:25|1 Tüte:200', 'vegan', 'Nachos, Chips'],
    ['peanut-flips', 'Erdnussflips', 520, 12, 50, 29, 3, 4, 1.1, '1 Handvoll:20|1 Tüte:200', '', 'Flips'],
    ['pretzel-sticks', 'Salzstangen', 375, 10, 76, 3, 2, 3.5, 4, '1 Handvoll:25|1 Tüte:250', 'vegan', 'Salzbrezeln'],
    ['popcorn-sweet', 'Popcorn (süß)', 450, 5, 74, 14, 40, 6, 0.4, '1 Handvoll:15|1 Tüte:100', '', ''],
    ['butter-biscuits', 'Butterkekse', 440, 7, 74, 12, 22, 2.5, 0.8, '1 Keks:8', '', 'Kekse'],
    ['sandwich-cookies', 'Doppelkekse mit Schokocreme', 480, 5.5, 69, 20, 38, 2.5, 0.75, '1 Keks:12', '', 'Kekse, Schokokekse'],
    ['spekulatius', 'Spekulatius', 470, 6, 70, 18, 30, 2, 0.7, '1 Keks:8', '', 'Kekse, Weihnachtsgebäck'],
    ['lebkuchen', 'Lebkuchen (mit Schokolade)', 390, 5.5, 68, 11, 40, 3.5, 0.3, '1 Stück:25', '', 'Pfefferkuchen, Weihnachtsgebäck'],
    ['berliner', 'Berliner (Krapfen)', 340, 6.5, 48, 13.5, 18, 1.8, 0.5, '1 Berliner:80', '', 'Krapfen, Pfannkuchen, Kreppel, Donut'],
    ['muffin', 'Schoko-Muffin', 420, 6, 52, 21, 30, 2.5, 0.7, '1 Muffin:90', '', 'Muffin'],
    ['apple-cake', 'Apfelkuchen (Blech)', 230, 3.5, 32, 9.5, 18, 1.5, 0.3, '1 Stück:120', '', 'Kuchen'],
    ['cheesecake', 'Käsekuchen', 232, 7, 24, 12, 16, 0.5, 0.4, '1 Stück:120', '', 'Kuchen, Quarkkuchen'],
    ['ice-cream', 'Vanilleeis', 200, 3.5, 24, 10, 22, 0.2, 0.18, '1 Kugel:60|1 Becher (500 ml):270', '', 'Eis, Speiseeis'],
    ['protein-bar', 'Proteinriegel', 360, 32, 30, 12, 5, 8, 0.6, '1 Riegel klein:45|1 Riegel:60', '', 'Eiweißriegel, Protein Bar'],
    ['granola-bar', 'Müsliriegel', 420, 6, 64, 14, 28, 5, 0.3, '1 Riegel:25', 'breakfast', 'Haferriegel'],
    ['chocolate-bar', 'Schokoriegel (Erdnuss-Karamell)', 490, 9, 58, 24, 47, 2, 0.6, '1 Riegel:50', '', 'Schokoriegel'],
    ['rice-cakes-choc', 'Reiswaffeln mit Schokolade', 485, 7, 62, 23, 30, 3, 0.15, '1 Waffel:17', '', 'Schokoreiswaffeln'],
    ['sugar', 'Zucker', 400, 0, 100, 0, 100, 0, 0, '1 TL:5|1 EL:15', 'vegan -snack', 'Haushaltszucker, Rohrzucker'],
    ['cocoa-powder', 'Backkakao (Pulver, ungesüßt)', 370, 20, 11, 21, 1, 30, 0.05, '1 TL:4|1 EL:8', 'vegan -snack', 'Kakaopulver, Kakao, Kakao pur'],
    ['protein-bar-vegan', 'Veganer Proteinriegel', 370, 30, 30, 13, 5, 10, 0.5, '1 Riegel:55', 'vegan', 'Proteinriegel vegan, Plant Protein Bar']
  ]],

  ['Getränke', 'vegan', [
    ['water', 'Wasser (Mineralwasser)', 0, 0, 0, 0, 0, 0, 0.02, '1 Glas:250|1 Flasche:500|1 Flasche groß:1500', '', 'Sprudel, Leitungswasser'],
    ['cola', 'Cola', 42, 0, 10.6, 0, 10.6, 0, 0.01, '1 Glas:250|1 Dose:330|1 Flasche:500', '', 'Coke'],
    ['cola-zero', 'Cola Zero (zuckerfrei)', 0.3, 0, 0, 0, 0, 0, 0.02, '1 Glas:250|1 Dose:330|1 Flasche:500', '', 'Cola light, Coke Zero'],
    ['orange-soda', 'Orangenlimonade', 38, 0, 9.2, 0, 9.2, 0, 0.02, '1 Glas:250|1 Dose:330|1 Flasche:500', '', 'Limo, Limonade'],
    ['spezi', 'Spezi (Cola-Mix)', 40, 0, 10, 0, 10, 0, 0.01, '1 Glas:250|1 Flasche:500', '', 'Cola-Mix'],
    ['energy-drink', 'Energydrink', 46, 0, 11, 0, 11, 0, 0.1, '1 Dose:250|1 Dose groß:500', '', 'Energy'],
    ['energy-drink-zero', 'Energydrink zuckerfrei', 3, 0, 0.5, 0, 0, 0, 0.1, '1 Dose:250|1 Dose groß:500', '', 'Energy, Sugarfree'],
    ['iced-tea', 'Eistee', 28, 0, 6.8, 0, 6.8, 0, 0.02, '1 Glas:250|1 Packung:500', '', 'Ice Tea, Pfirsich-Eistee'],
    ['club-mate', 'Mate-Limonade', 20, 0, 5, 0, 5, 0, 0.01, '1 Flasche:500', '', 'Mate, Club-Mate'],
    ['apple-spritzer', 'Apfelschorle', 24, 0.1, 5.6, 0, 5.5, 0, 0.01, '1 Glas:250|1 Flasche:500', '', 'Schorle, Saftschorle'],
    ['orange-juice', 'Orangensaft', 44, 0.7, 9, 0.2, 8.5, 0.2, 0, '1 Glas:200|1 Flasche:1000', 'breakfast', 'O-Saft, Saft'],
    ['apple-juice', 'Apfelsaft', 46, 0.1, 11, 0.1, 10.5, 0.1, 0, '1 Glas:200', '', 'Saft'],
    ['multivitamin-juice', 'Multivitaminsaft', 50, 0.4, 11, 0.1, 10.5, 0.2, 0, '1 Glas:200', '', 'ACE-Saft, Saft'],
    ['smoothie', 'Smoothie (Frucht)', 60, 0.6, 13, 0.2, 12, 1.5, 0.01, '1 Flasche:250', 'snack', ''],
    ['beer', 'Bier (Pils)', 42, 0.5, 3.1, 0, 0, 0, 0.01, '1 Flasche (0,33 l):330|1 Flasche (0,5 l):500|1 Maß:1000', '', 'Pils, Helles'],
    ['wheat-beer', 'Weißbier', 45, 0.5, 3.5, 0, 0, 0, 0.01, '1 Glas (0,5 l):500', '', 'Weizen, Hefeweizen, Bier'],
    ['radler', 'Radler', 38, 0.3, 6.5, 0, 5.5, 0, 0.01, '1 Flasche (0,33 l):330|1 Flasche (0,5 l):500', '', 'Alster, Alsterwasser, Bier'],
    ['beer-alcoholfree', 'Bier, alkoholfrei', 25, 0.4, 5.5, 0, 3, 0, 0.01, '1 Flasche (0,33 l):330|1 Flasche (0,5 l):500', '', 'Alkoholfreies Bier'],
    ['red-wine', 'Rotwein (trocken)', 85, 0.1, 2.6, 0, 0.6, 0, 0.01, '1 Glas (0,2 l):200|1 Flasche:750', '', 'Wein'],
    ['white-wine', 'Weißwein (trocken)', 82, 0.1, 2.6, 0, 0.8, 0, 0.01, '1 Glas (0,2 l):200|1 Flasche:750', '', 'Wein'],
    ['vodka', 'Wodka', 231, 0, 0, 0, 0, 0, 0, '1 Shot (2 cl):19', '', 'Schnaps, Vodka'],
    ['coffee-black', 'Kaffee, schwarz', 2, 0.1, 0.3, 0, 0, 0, 0, '1 Tasse:200|1 Becher:300', '', 'Kaffee, Filterkaffee, Americano, Espresso'],
    ['coffee-milk', 'Kaffee mit Milch (1,5 %)', 9, 0.6, 1, 0.2, 0.9, 0, 0.02, '1 Tasse:200|1 Becher:300', '-vegan vegetarian', 'Milchkaffee, Kaffee'],
    ['cappuccino', 'Cappuccino (Vollmilch)', 33, 1.7, 2.5, 1.8, 2.5, 0, 0.05, '1 Tasse:200|1 Becher (to go):300', '-vegan vegetarian', 'Flat White, Kaffee'],
    ['latte-macchiato', 'Latte Macchiato (Vollmilch)', 50, 2.7, 3.9, 2.8, 3.9, 0, 0.08, '1 Glas:300', '-vegan vegetarian', 'Latte, Caffè Latte, Kaffee'],
    ['cocoa', 'Kakao (mit Milch 1,5 %)', 75, 3.3, 11, 1.6, 10, 0.6, 0.12, '1 Tasse:250', '-vegan vegetarian', 'Heiße Schokolade'],
    ['tea', 'Tee (ungesüßt)', 1, 0, 0.2, 0, 0, 0, 0, '1 Tasse:250', '', 'Grüner Tee, Früchtetee, Kräutertee'],
    ['oat-drink', 'Haferdrink', 46, 1, 6.7, 1.5, 4, 0.8, 0.1, '1 Schuss:30|1 Glas:250', 'breakfast', 'Hafermilch, Oat Milk'],
    ['soy-drink', 'Sojadrink (ungesüßt)', 33, 3.3, 0.2, 1.8, 0.2, 0.6, 0.1, '1 Schuss:30|1 Glas:250', 'breakfast', 'Sojamilch'],
    ['almond-drink', 'Mandeldrink (ungesüßt)', 13, 0.4, 0, 1.1, 0, 0.3, 0.13, '1 Schuss:30|1 Glas:250', '', 'Mandelmilch'],
    ['ayran', 'Ayran', 36, 1.7, 2.3, 1.8, 2.3, 0, 0.4, '1 Becher:250', '-vegan vegetarian', 'Joghurtdrink'],
    ['protein-drink', 'Protein-Milchdrink (fertig)', 64, 7.6, 5.4, 1.2, 5, 0, 0.13, '1 Flasche:330', '-vegan vegetarian', 'Proteindrink, Protein Shake fertig'],
    ['oat-drink-barista', 'Haferdrink Barista', 59, 1, 6.6, 3, 4, 0.8, 0.1, '1 Schuss:30|1 Tasse:150|1 Glas:250', 'breakfast', 'Hafermilch Barista, Oat Milk'],
    ['soy-drink-vanilla', 'Sojadrink Vanille (gesüßt)', 52, 3, 6, 1.8, 5.8, 0.5, 0.1, '1 Glas:250', 'breakfast', 'Sojamilch Vanille'],
    ['pea-drink', 'Erbsendrink', 44, 2.5, 3.2, 2.3, 2.5, 0.3, 0.13, '1 Schuss:30|1 Glas:250', 'breakfast', 'Erbsenmilch, Pflanzendrink']
  ]],

  ['Fast Food & Gerichte', '', [
    ['doner', 'Döner Kebab (mit Soße & Salat)', 195, 11, 18.5, 8.5, 2.5, 1.5, 1.3, '1 Döner:400', 'meat', 'Döner, Kebab, Kebap, Dönerkebab'],
    ['durum', 'Dürüm Döner (Yufka-Rolle)', 205, 11, 20, 9, 2, 1.5, 1.3, '1 Dürüm:450', 'meat', 'Dürüm, Yufka, Döner Rolle'],
    ['doner-box', 'Dönerbox mit Pommes', 230, 9.5, 20, 12.5, 1, 2, 1, '1 Box:450', 'meat', 'Döner Box, Pommesbox'],
    ['lahmacun', 'Lahmacun (mit Salat)', 190, 8.5, 26, 5.5, 2.5, 2, 1.2, '1 Lahmacun:300', 'meat', 'Türkische Pizza'],
    ['falafel', 'Falafel (frittiert)', 333, 13.3, 31.8, 17.8, 1.5, 5.5, 1.2, '1 Bällchen:17|5 Stück:85', 'vegan', ''],
    ['falafel-wrap', 'Falafel im Brot / Falafel-Wrap', 220, 7, 27, 9.5, 2.5, 3.5, 1.1, '1 Stück:350', 'vegetarian', 'Falafel Dürüm'],
    ['pizza-margherita', 'Pizza Margherita', 240, 10, 30, 8.5, 3, 2, 1.2, '1 Stück (1/8):50|1 Pizza:400', 'vegetarian', 'Pizza'],
    ['pizza-salami', 'Pizza Salami', 265, 11, 28, 12, 3, 2, 1.6, '1 Stück (1/8):50|1 Pizza:400', 'meat', 'Pizza'],
    ['burger', 'Burger (Big-Mac-Art)', 230, 11.9, 19.2, 11.4, 4.5, 1.5, 1.1, '1 Burger:220', 'meat', 'Big Mac, Hamburger'],
    ['cheeseburger', 'Cheeseburger', 255, 13.1, 26.8, 10.3, 6, 1.5, 1.4, '1 Cheeseburger:118', 'meat', 'Burger'],
    ['fries', 'Pommes frites', 290, 3.4, 36, 14.5, 0.3, 3.5, 0.6, '1 Portion (mittel):115|1 Portion (groß):150|1 Schale (Imbiss):200', 'vegan', 'Pommes, Fritten, French Fries'],
    ['oven-fries', 'Backofen-Pommes, zubereitet', 200, 3, 28, 8, 0.5, 2.5, 0.5, '1 Portion:200', 'vegan', 'Ofenpommes, Pommes'],
    ['currywurst', 'Currywurst (mit Soße)', 230, 9, 10, 17, 7, 0.5, 2, '1 Portion:200', 'meat', ''],
    ['currywurst-fries', 'Currywurst mit Pommes', 260, 6.5, 23, 15.5, 4, 2, 1.2, '1 Portion:400', 'meat', 'Currywurst Pommes, Currypommes'],
    ['chicken-nuggets', 'Chicken Nuggets', 260, 15, 16, 15, 0.5, 1, 1.2, '6 Stück:105|9 Stück:155|20 Stück:345', 'meat', 'Nuggets, Hähnchen Nuggets'],
    ['hot-dog', 'Hot Dog', 250, 9, 25, 12.5, 4, 1.2, 1.5, '1 Hot Dog:150', 'meat', 'Hotdog'],
    ['bratwurst-roll', 'Bratwurst im Brötchen', 260, 10.5, 22, 14.5, 2, 1.5, 1.6, '1 Stück:180', 'meat', 'Rostbratwurst Brötchen, Bratwurstsemmel'],
    ['leberkaese-roll', 'Leberkäse im Brötchen', 275, 10.5, 26, 14.5, 2, 1.5, 1.7, '1 Stück:160', 'meat', 'Leberkässemmel, Leberkäsweck, Fleischkäsebrötchen'],
    ['cheese-roll', 'Käsebrötchen (Bäcker)', 270, 12, 30, 11, 2, 2.5, 1.4, '1 Brötchen:90', 'vegetarian breakfast', 'Belegtes Brötchen, Käsesemmel'],
    ['sushi', 'Sushi (Maki & Nigiri gemischt)', 150, 6, 28, 1.5, 4, 0.8, 0.8, '1 Stück:30|1 Box (8 Stück):240', 'fish', 'Maki, Nigiri'],
    ['fried-noodles', 'Gebratene Nudeln mit Hähnchen (Asia-Imbiss)', 170, 7.5, 22, 5.5, 3, 1.5, 1.3, '1 Box:450', 'meat', 'Asia Nudeln, Bami Goreng, Chow Mein'],
    ['fried-rice', 'Gebratener Reis mit Ei & Gemüse', 165, 4.5, 25, 5, 1.5, 1.2, 1, '1 Box:400', 'vegetarian', 'Nasi Goreng, Asia Reis'],
    ['burrito', 'Burrito (Rind, Bohnen, Reis)', 190, 9, 22, 7, 1.5, 2.5, 1, '1 Burrito:350', 'meat', ''],
    ['gyros-plate', 'Gyrosteller (mit Pommes & Tzatziki)', 210, 10, 15, 12, 1.5, 2, 0.9, '1 Teller:500', 'meat', 'Gyros Pommes, Gyros'],
    ['veggie-burger', 'Veggie-Burger (im Brötchen, mit Soße)', 230, 10, 26, 9.5, 5, 3, 1.3, '1 Burger:220', 'vegetarian', 'Vegetarischer Burger, Gemüseburger, Plant Burger'],
    ['pizza-veggie', 'Pizza Gemüse (Vegetaria)', 220, 9, 28, 7.5, 3, 2.2, 1.2, '1 Stück (1/8):50|1 Pizza:420', 'vegetarian', 'Pizza Vegetaria, Gemüsepizza, Pizza'],
    ['halloumi-wrap', 'Halloumi-Wrap', 230, 10, 22, 11, 2.5, 2, 1.4, '1 Wrap:300', 'vegetarian', 'Grillkäse Wrap, Halloumi Dürüm'],
    ['veggie-doner', 'Veggie-Döner (Halloumi oder Falafel)', 215, 9.5, 21, 10, 2.5, 2, 1.3, '1 Döner:380', 'vegetarian', 'Vegetarischer Döner, Gemüsedöner, Döner vegetarisch'],
    ['fried-noodles-tofu', 'Gebratene Nudeln mit Tofu (Asia-Imbiss)', 165, 6, 21, 6, 3, 1.8, 1.2, '1 Box:450', 'vegan', 'Asia Nudeln Tofu, Bami Goreng vegetarisch']
  ]],

  ['Supplements', '', [
    ['whey-powder', 'Whey-Proteinpulver', 380, 78, 6, 5.5, 5, 0, 0.5, '1 Messlöffel:30', 'vegetarian', 'Whey, Protein, Proteinpulver, Eiweißpulver'],
    ['whey-isolate-powder', 'Whey-Isolat (Pulver)', 370, 88, 1.5, 1, 1, 0, 0.4, '1 Messlöffel:30', 'vegetarian', 'Isolat, Iso Whey, Clear Whey, Protein'],
    ['whey-shake-water', 'Whey-Shake mit Wasser (30 g Pulver)', 34.5, 7.1, 0.5, 0.5, 0.45, 0, 0.06, '1 Shake (30 g + 300 ml):330', 'vegetarian', 'Proteinshake, Shake, Whey Wasser, Protein'],
    ['whey-shake-milk', 'Whey-Shake mit Milch 1,5 % (30 g Pulver)', 77, 10.2, 5, 1.9, 4.9, 0, 0.15, '1 Shake (30 g + 300 ml):330', 'vegetarian', 'Proteinshake, Shake Milch, Protein'],
    ['casein-powder', 'Casein-Proteinpulver', 360, 80, 5, 1.5, 2, 0, 0.6, '1 Messlöffel:30', 'vegetarian', 'Casein, Kasein, Nachtprotein, Protein'],
    ['vegan-protein-powder', 'Veganes Proteinpulver (Erbse/Reis)', 380, 75, 5, 6.5, 1, 3, 1.5, '1 Messlöffel:30', 'vegan', 'Erbsenprotein, Pflanzenprotein, Protein'],
    ['creatine', 'Kreatin (Monohydrat)', 0, 0, 0, 0, 0, 0, 0, '1 Portion:5', 'vegan', 'Creatin, Creatine'],
    ['weight-gainer', 'Weight Gainer (Pulver)', 380, 20, 70, 2.5, 15, 1, 0.4, '1 Portion:100', 'vegetarian', 'Mass Gainer, Gainer'],
    ['maltodextrin', 'Maltodextrin', 380, 0, 95, 0, 6, 0, 0.02, '1 EL:10|1 Portion:50', 'vegan', 'Malto, Kohlenhydratpulver'],
    ['omega3-capsule', 'Omega-3-Kapsel (Fischöl)', 900, 0, 0, 100, 0, 0, 0, '1 Kapsel:1', 'fish', 'Fischöl, Omega 3'],
    ['pea-protein-powder', 'Erbsenprotein-Isolat (Pulver)', 380, 80, 2, 6.5, 0.5, 1, 2.5, '1 Messlöffel:30', 'vegan', 'Erbsenprotein, Pea Protein, Pflanzenprotein, Protein'],
    ['soy-protein-powder', 'Sojaprotein-Isolat (Pulver)', 370, 85, 1, 3, 0, 0.5, 2.5, '1 Messlöffel:30', 'vegan', 'Sojaprotein, Soy Protein, Protein'],
    ['mass-gainer-high', 'Masse-Gainer (ca. 30 % Protein)', 390, 30, 58, 4.5, 12, 1.5, 0.5, '1 Portion:100|1 Portion groß:150', 'vegetarian', 'Mass Gainer, Masse Pulver, Weight Gainer, Gainer'],
    ['weight-gainer-shake-milk', 'Weight-Gainer-Shake mit Milch 1,5 % (100 g + 400 ml)', 114, 6.7, 17.9, 1.7, 6.9, 0.2, 0.16, '1 Shake:500', 'vegetarian', 'Gainer Shake, Masseshake, Weight Gainer'],
    ['mass-shake-homemade', 'Masse-Shake selbstgemacht (Hafer, Banane, Erdnussbutter, Milch, Whey)', 136, 8.6, 14.5, 4.4, 6.7, 1.8, 0.13, '1 Shake:660', 'vegetarian', 'Masseshake, Bulk Shake, Weight Gainer selbstgemacht'],
    ['vegan-protein-shake', 'Veganer Proteinshake mit Sojadrink (30 g + 300 ml)', 65, 9.8, 0.6, 2.2, 0.3, 0.3, 0.23, '1 Shake:330', 'vegan', 'Proteinshake vegan, Erbsenprotein Shake'],
    ['algae-oil-capsule', 'Omega-3-Kapsel (Algenöl)', 900, 0, 0, 100, 0, 0, 0, '1 Kapsel:1', 'vegan', 'Algenöl, Omega 3 vegan, DHA, EPA']
  ]],

  ['Saucen & Aufstriche', 'vegetarian', [
    ['ketchup', 'Ketchup', 102, 1.2, 23.2, 0.1, 22, 1, 1.8, '1 EL:15|1 Portion:20', 'vegan', 'Tomatenketchup'],
    ['curry-ketchup', 'Curry-Ketchup', 115, 1.2, 26, 0.4, 23, 1, 1.8, '1 EL:15|1 Portion:20', 'vegan', 'Currysoße, Currysauce'],
    ['mayonnaise', 'Mayonnaise (80 % Fett)', 720, 1.1, 1.4, 79, 1.1, 0, 1.2, '1 TL:5|1 EL:15', '', 'Mayo'],
    ['mayonnaise-light', 'Mayonnaise, leicht (ca. 25 % Fett)', 270, 0.9, 7.5, 26, 5, 0.3, 1.8, '1 EL:15', '', 'Mayo light, Salatcreme'],
    ['mustard', 'Senf (mittelscharf)', 90, 6, 5, 5, 2.5, 3, 3.5, '1 TL:5|1 EL:15', 'vegan', ''],
    ['bbq-sauce', 'Barbecue-Soße', 150, 1, 35, 0.3, 30, 0.8, 2, '1 EL:15', 'vegan', 'BBQ Sauce, Grillsoße, Grillsauce'],
    ['garlic-sauce', 'Knoblauchsoße (Döner-Art)', 380, 1.5, 6, 39, 4, 0.2, 1.5, '1 EL:15|1 Portion:40', '', 'Knoblauchsauce, Kräutersoße, Dönersoße'],
    ['tzatziki', 'Tzatziki', 115, 3.5, 4, 9.5, 3.5, 0.5, 0.8, '1 EL:20|1 Portion:60', '', 'Zaziki'],
    ['hummus', 'Hummus', 280, 7.5, 12, 22, 0.5, 5, 1, '1 EL:20|1 Becher:175', 'vegan', 'Humus'],
    ['pesto', 'Pesto Genovese', 500, 5, 5, 50, 2, 2, 2.8, '1 EL:15|1 Glas:190', '', 'Basilikumpesto'],
    ['tomato-sauce', 'Tomatensoße (Fertigsoße)', 50, 1.6, 7, 1.5, 5, 1.5, 0.9, '1 Portion:125|1 Glas:400', 'vegan', 'Tomatensauce, Nudelsoße, Arrabbiata'],
    ['passata', 'Passierte Tomaten', 30, 1.4, 4.5, 0.2, 3.8, 1.2, 0.1, '1 Portion:200|1 Packung:500', 'vegan', 'Passata, Tomatenpüree'],
    ['tomato-paste', 'Tomatenmark', 82, 4.3, 14.8, 0.5, 12, 3, 0.25, '1 TL:5|1 EL:15', 'vegan', ''],
    ['soy-sauce', 'Sojasoße', 53, 8.1, 4.9, 0.6, 1, 0.8, 15, '1 TL:5|1 EL:15', 'vegan -highprotein', 'Sojasauce, Shoyu'],
    ['sweet-chili', 'Sweet-Chili-Soße', 220, 0.5, 53, 0.3, 48, 0.8, 2, '1 EL:15', 'vegan', 'Chilisoße, Chilisauce'],
    ['ajvar', 'Ajvar', 75, 1.3, 8, 3.5, 6, 3, 1.4, '1 EL:20', 'vegan', 'Paprikamark'],
    ['gravy', 'Bratensoße', 40, 1, 5, 1.8, 1, 0.3, 1, '1 Portion:80', '-vegetarian meat', 'Soße, Jus, Bratensauce'],
    ['hollandaise', 'Sauce Hollandaise', 294, 1, 5, 30, 2, 0.3, 1, '1 Portion:60', '', 'Hollandaise'],
    ['yogurt-dressing', 'Joghurt-Dressing', 150, 1.5, 9, 12, 6, 0.2, 1.5, '1 EL:15|1 Portion:40', '', 'Salatdressing, Joghurtsoße'],
    ['vinaigrette', 'Vinaigrette (Essig & Öl)', 345, 0.3, 5, 36, 4, 0.2, 1.8, '1 EL:15', 'vegan', 'Essig-Öl-Dressing, Salatsoße'],
    ['honey', 'Honig', 304, 0.3, 80, 0, 78, 0, 0.01, '1 TL:8|1 EL:20', 'breakfast', ''],
    ['jam', 'Konfitüre / Marmelade', 250, 0.4, 60, 0.1, 58, 1, 0.02, '1 TL:10|1 EL:20', 'vegan breakfast', 'Marmelade, Konfitüre, Gelee'],
    ['nut-nougat', 'Nuss-Nougat-Creme', 539, 6.3, 57.5, 30.9, 56.3, 3.4, 0.1, '1 TL:7|1 Portion (Brot):15', 'breakfast', 'Nutella, Schokocreme, Schokoaufstrich'],
    ['maple-syrup', 'Ahornsirup', 260, 0, 67, 0, 60, 0, 0.02, '1 EL:20', 'vegan', 'Sirup'],
    ['veg-broth', 'Gemüsebrühe (zubereitet)', 5, 0.2, 0.6, 0.2, 0.3, 0, 0.9, '1 Tasse:250', 'vegan', 'Brühe, Bouillon']
  ]],

  ['Fertiggerichte & Mensa', '', [
    ['spaghetti-bolognese', 'Spaghetti Bolognese', 145, 6.8, 17.4, 5, 3, 1.8, 0.6, '1 kleiner Teller:350|1 Teller:450', 'meat', 'Bolo, Nudeln Bolognese, Mensa'],
    ['chili-con-carne', 'Chili con Carne', 110, 8, 8, 5, 3, 3.5, 0.8, '1 Schale:300|1 Teller:400', 'meat', 'Chili'],
    ['chili-con-carne-rice', 'Chili con Carne mit Reis', 130, 6, 17, 4, 2, 2.5, 0.6, '1 Teller:500', 'meat', 'Chili mit Reis, Mensa'],
    ['schnitzel-fries', 'Schnitzel mit Pommes', 245, 11, 22, 12.5, 0.5, 2, 0.8, '1 Teller:450', 'meat', 'Schnitzel Pommes, Mensa'],
    ['schnitzel-potato-salad', 'Schnitzel mit Kartoffelsalat', 200, 9, 15, 11.5, 1.5, 1.2, 0.9, '1 Teller:450', 'meat', 'Schnitzel, Mensa'],
    ['veg-curry-rice', 'Gemüsecurry mit Reis', 120, 2.8, 18, 4, 2.5, 1.8, 0.5, '1 Teller:450', 'vegan', 'Curry, Mensa'],
    ['chicken-curry-rice', 'Hähnchen-Curry mit Reis', 140, 8.5, 17, 4, 2, 1.2, 0.6, '1 Teller:450', 'meat', 'Chicken Curry, Curry, Mensa'],
    ['pasta-bake', 'Nudelauflauf (mit Schinken & Käse)', 165, 8, 16, 7.5, 2, 1.2, 0.8, '1 Teller:400', 'meat', 'Auflauf, Nudelgratin, Mensa'],
    ['lasagne', 'Lasagne Bolognese', 145, 7, 12, 7.5, 2.5, 1.2, 0.7, '1 Portion (TK):350|1 Teller:400', 'meat', ''],
    ['kaesespaetzle', 'Käsespätzle', 220, 9, 22, 10.5, 1, 1.2, 0.8, '1 Teller:400', 'vegetarian', 'Kässpätzle, Spätzle mit Käse, Mensa'],
    ['dal-rice', 'Linsen-Dal mit Reis', 125, 5, 20, 2.5, 1.5, 2.8, 0.5, '1 Teller:450', 'vegan', 'Dal, Linsencurry'],
    ['goulash-pasta', 'Rindergulasch mit Nudeln', 140, 9, 15, 4.8, 1.5, 1.5, 0.7, '1 Teller:450', 'meat', 'Gulasch, Mensa'],
    ['chicken-rice-veg', 'Hähnchen mit Reis & Gemüse (Meal Prep)', 115, 11, 13, 2, 1, 1.5, 0.4, '1 Box:400|1 Teller:450', 'meat', 'Meal Prep, Hähnchen Reis'],
    ['carbonara', 'Spaghetti Carbonara', 210, 8, 24, 9, 1.5, 1.5, 0.9, '1 Teller:400', 'meat', ''],
    ['pasta-pesto', 'Nudeln mit Pesto', 210, 6, 27, 8.5, 1.2, 1.8, 0.6, '1 Teller:400', 'vegetarian', 'Pesto Pasta'],
    ['pasta-tomato', 'Nudeln mit Tomatensoße', 120, 4, 22, 1.8, 3, 2, 0.5, '1 Teller:450', 'vegan', 'Pasta Pomodoro, Spaghetti Tomate'],
    ['baked-potato-quark', 'Ofenkartoffel mit Kräuterquark', 100, 4, 14, 3, 1.5, 1.5, 0.4, '1 Teller:450', 'vegetarian', 'Folienkartoffel, Mensa'],
    ['fishsticks-mash', 'Fischstäbchen mit Kartoffelpüree', 140, 7, 15, 5.5, 1.5, 1.2, 0.6, '1 Teller:450', 'fish', 'Mensa'],
    ['chicken-fricassee-rice', 'Hähnchengeschnetzeltes (Rahm) mit Reis', 145, 9, 16, 5, 1, 0.8, 0.6, '1 Teller:450', 'meat', 'Geschnetzeltes, Hühnerfrikassee, Mensa'],
    ['poke-bowl', 'Poke Bowl (Lachs)', 150, 7.5, 18, 5.5, 4, 1.8, 0.9, '1 Bowl:450', 'fish', 'Bowl, Poké'],
    ['roulade-dumplings', 'Rinderroulade mit Klößen & Rotkohl', 135, 8, 12, 6, 3, 1.5, 0.8, '1 Teller:500', 'meat', 'Roulade, Sonntagsbraten'],
    ['potato-dumplings', 'Kartoffelknödel', 110, 2, 23, 0.5, 0.5, 1.8, 1, '1 Knödel:100', 'vegan', 'Klöße, Knödel'],
    ['potato-salad-mayo', 'Kartoffelsalat (mit Mayo)', 145, 1.8, 13, 9.5, 2, 1.3, 0.9, '1 Portion:200', 'vegetarian', 'Kartoffelsalat'],
    ['potato-salad-vinegar', 'Kartoffelsalat (Essig & Öl)', 100, 1.8, 13, 4.5, 2.5, 1.5, 0.8, '1 Portion:200', 'vegan', 'Kartoffelsalat schwäbisch'],
    ['pasta-salad', 'Nudelsalat (mit Mayo)', 200, 4.5, 20, 11.5, 3, 1.2, 1, '1 Portion:200', 'meat', ''],
    ['couscous-salad', 'Couscous-Salat (Taboulé)', 140, 3.5, 20, 5, 2, 2.5, 0.6, '1 Portion:250', 'vegan', 'Taboulé, Tabouleh'],
    ['lentil-stew', 'Linseneintopf mit Würstchen', 105, 6, 10, 4.5, 1, 2.5, 0.8, '1 Teller:400', 'meat', 'Linsensuppe, Eintopf, Mensa'],
    ['potato-soup', 'Kartoffelsuppe', 70, 2, 8.5, 3, 1, 1.3, 0.8, '1 Teller:400', 'vegetarian', 'Eintopf, Suppe'],
    ['tomato-soup', 'Tomatensuppe', 45, 1, 6, 2, 4.5, 0.8, 0.8, '1 Teller:350', 'vegetarian', 'Suppe'],
    ['pancakes', 'Pfannkuchen (Eierpfannkuchen)', 200, 7, 25, 8, 6, 0.8, 0.3, '1 Pfannkuchen:100', 'vegetarian breakfast', 'Eierkuchen, Pancakes, Crêpes'],
    ['kaiserschmarrn', 'Kaiserschmarrn', 230, 6.5, 30, 9, 14, 0.8, 0.25, '1 Teller:350', 'vegetarian', 'Mensa'],
    ['semolina-pudding', 'Grießbrei (mit Milch)', 95, 3.8, 14, 2.6, 8, 0.3, 0.1, '1 Schüssel:300', 'vegetarian breakfast', 'Grießpudding'],
    ['instant-noodles', 'Instant-Nudeln, zubereitet', 90, 1.8, 12, 4, 0.8, 0.6, 1.2, '1 Packung (zubereitet):310', 'meat', 'Ramen, Instant Ramen, Fertignudeln'],
    ['ravioli-can', 'Ravioli in Tomatensoße (Dose)', 85, 3, 12.5, 2.5, 3.5, 1, 0.9, '1/2 Dose:400|1 Dose:800', 'meat', 'Dosenravioli'],
    ['frozen-pizza-salami', 'Tiefkühlpizza Salami', 260, 10, 27, 12, 3, 2, 1.3, '1/2 Pizza:160|1 Pizza:320', 'meat', 'TK-Pizza, Steinofenpizza, Pizza'],
    ['flammkuchen', 'Flammkuchen (Elsässer Art)', 245, 7.5, 25, 12.5, 2, 1.2, 1.2, '1 Flammkuchen:350', 'meat', 'Tarte flambée'],
    ['lentil-bolognese-pasta', 'Linsen-Bolognese mit Nudeln', 135, 6.5, 22, 2, 2.5, 3.5, 0.5, '1 Teller:450', 'vegan', 'Linsenbolognese, Vegane Bolognese, Mensa'],
    ['lentil-bolognese-sauce', 'Linsen-Bolognese (Soße)', 95, 6, 11, 2.2, 3.5, 3.5, 0.6, '1 Portion:250|1 Glas:350', 'vegan', 'Linsenbolognese, Linsensoße'],
    ['veggie-chili', 'Chili sin Carne (Bohnen & Soja)', 95, 6.5, 10, 2.2, 3, 4.5, 0.7, '1 Schale:300|1 Teller:400', 'vegan', 'Vegetarisches Chili, Veganes Chili, Chili sin Carne'],
    ['veggie-chili-rice', 'Chili sin Carne mit Reis', 115, 4.5, 19, 1.5, 2, 2.8, 0.5, '1 Teller:500', 'vegan', 'Vegetarisches Chili mit Reis, Mensa'],
    ['falafel-bowl', 'Falafel-Bowl mit Hummus', 170, 5.5, 17, 8.5, 2.5, 4, 0.8, '1 Bowl:400', 'vegan', 'Falafel Bowl, Mensa'],
    ['tofu-curry-rice', 'Tofu-Curry mit Reis', 125, 5, 16, 4.2, 2.5, 1.8, 0.6, '1 Teller:450', 'vegan', 'Tofu Curry, Mensa'],
    ['chickpea-curry-rice', 'Kichererbsen-Curry mit Reis', 135, 4.5, 20, 3.6, 2, 3, 0.5, '1 Teller:450', 'vegan', 'Chana Masala, Kichererbsencurry, Mensa'],
    ['veggie-lasagne', 'Gemüselasagne', 120, 5.5, 11, 5.8, 3, 1.5, 0.6, '1 Portion (TK):350|1 Teller:400', 'vegetarian', 'Lasagne vegetarisch, Mensa'],
    ['veggie-pasta-bake', 'Gemüse-Nudelauflauf mit Käse', 150, 6.5, 16, 6.5, 2.5, 1.6, 0.6, '1 Teller:400', 'vegetarian', 'Nudelauflauf vegetarisch, Mensa'],
    ['gemuese-bratling-plate', 'Gemüsebratling mit Kartoffeln & Kräuterdip (Mensa)', 140, 4, 15, 6.5, 2, 2.5, 0.7, '1 Teller:450', 'vegetarian', 'Bratling, Mensa vegetarisch'],
    ['veggie-schnitzel-fries', 'Veggie-Schnitzel mit Pommes', 225, 8, 24, 10.5, 0.8, 3, 0.9, '1 Teller:400', 'vegan', 'Veganes Schnitzel Pommes, Mensa'],
    ['shakshuka', 'Shakshuka (Eier in Tomatensoße)', 95, 5.5, 5, 5.5, 4, 1.5, 0.6, '1 Portion:350', 'vegetarian breakfast', 'Shakshouka, Eier Tomate'],
    ['gnocchi-tomato-mozzarella', 'Gnocchi mit Tomatensoße & Mozzarella', 150, 5.5, 20, 5, 3, 1.5, 0.8, '1 Teller:400', 'vegetarian', 'Gnocchi überbacken, Mensa'],
    ['buddha-bowl', 'Buddha-Bowl (Quinoa, Kichererbsen, Gemüse, Tahin)', 140, 5, 16, 5.5, 3, 4, 0.4, '1 Bowl:450', 'vegan', 'Bowl, Veggie Bowl, Mensa'],
    ['potato-gratin', 'Kartoffelgratin', 130, 4, 11, 7.5, 1.5, 1.3, 0.6, '1 Portion:250', 'vegetarian', 'Gratin, Mensa'],
    ['spinach-feta-pasta', 'Nudeln mit Spinat-Feta-Soße', 165, 7, 21, 5.5, 1.5, 2, 0.7, '1 Teller:400', 'vegetarian', 'Spinat Feta Pasta, Mensa'],
    ['tofu-stir-fry-rice', 'Tofu-Gemüse-Pfanne mit Reis', 115, 5.5, 15, 3.5, 2, 1.6, 0.7, '1 Teller:450', 'vegan', 'Wokgemüse Tofu, Mensa'],
    ['vegan-mince-bolognese', 'Spaghetti mit Soja-Bolognese', 140, 8, 19, 3.2, 2.5, 2.5, 0.6, '1 Teller:450', 'vegan', 'Vegane Bolognese, Sojabolognese, Mensa'],
    ['kidney-bean-burrito', 'Bohnen-Burrito (vegetarisch, mit Käse)', 185, 7.5, 24, 6, 2, 4, 0.9, '1 Burrito:350', 'vegetarian', 'Veggie Burrito, Burrito vegetarisch'],
    ['halloumi-couscous', 'Halloumi mit Couscous & Gemüse', 170, 7.5, 16, 8, 2.5, 2, 1, '1 Teller:400', 'vegetarian', 'Grillkäse Couscous, Mensa']
  ]]
];

// highprotein: >= 15 g/100 g bei mind. 25 % Energie aus Protein ODER >= 6 g/100 g bei mind. 35 % Energie aus Protein
function isHighProtein(p, kcal) {
  if (kcal <= 0) return false;
  const share = (p * 4) / kcal;
  return (p >= 15 && share >= 0.25) || (p >= 6 && share >= 0.35);
}

function parsePortions(str) {
  if (!str) return [];
  return str.split('|').map((part) => {
    const i = part.lastIndexOf(':');
    return { label: part.slice(0, i).trim(), g: Number(part.slice(i + 1)) };
  });
}

const DIET_MARKERS = new Set(['meat', 'fish']);

function tagSet(sectionTags, rowTags, p, kcal) {
  const tags = new Set(sectionTags.split(' ').filter(Boolean));
  if (isHighProtein(p, kcal)) tags.add('highprotein');
  for (const t of rowTags.split(' ').filter(Boolean)) {
    if (t.startsWith('-')) tags.delete(t.slice(1));
    else tags.add(t);
  }
  if (tags.has('vegan')) tags.add('vegetarian');
  return tags;
}

function dietFromTags(tags) {
  if (tags.has('meat')) return 'meat';
  if (tags.has('fish')) return 'fish';
  if (tags.has('vegan')) return 'vegan';
  if (tags.has('vegetarian')) return 'vegetarian';
  return 'meat'; // unbekannt → vorsichtshalber nicht vegetarisch
}

function exportTags(tags) {
  const order = ['highprotein', 'breakfast', 'snack', 'vegan', 'vegetarian'];
  return [...tags]
    .filter((t) => !DIET_MARKERS.has(t))
    .sort((a, b) => order.indexOf(a) - order.indexOf(b));
}

function buildFoods() {
  const out = [];
  for (const [cat, sectionTags, rows] of SECTIONS) {
    for (const [id, name, kcal, protein, carbs, fat, sugar, fiber, salt, portions, tags, aliases] of rows) {
      const set = tagSet(sectionTags, tags, protein, kcal);
      out.push({
        id,
        name,
        aliases: aliases ? aliases.split(',').map((a) => a.trim()).filter(Boolean) : [],
        cat,
        per100: { kcal, protein, carbs, fat, sugar, fiber, salt },
        portions: parsePortions(portions),
        tags: exportTags(set),
        diet: dietFromTags(set)
      });
    }
  }
  return out;
}

export const FOODS = buildFoods();

const FOOD_MAP = new Map(FOODS.map((f) => [f.id, f]));

// ---------- Ernährungsweise ----------

/** Ernährungsweisen eines Lebensmittels (strengste zuerst) und Nutzer-Einstellungen. */
export const FOOD_DIETS = ['vegan', 'vegetarian', 'fish', 'meat'];
export const DIET_LABELS = {
  vegan: 'Vegan',
  vegetarian: 'Vegetarisch',
  fish: 'Mit Fisch',
  meat: 'Mit Fleisch',
  omnivore: 'Alles',
  pescetarian: 'Pescetarisch'
};

/**
 * Passt ein Lebensmittel/Gericht (diet: 'vegan'|'vegetarian'|'fish'|'meat') zur Ernährungsweise
 * des Nutzers ('omnivore'|'pescetarian'|'vegetarian'|'vegan'; leer/unbekannt = kein Filter)?
 */
export function fitsDiet(itemDiet, userDiet) {
  const d = FOOD_DIETS.includes(itemDiet) ? itemDiet : 'meat';
  switch (userDiet) {
    case 'vegan': return d === 'vegan';
    case 'vegetarian': return d === 'vegan' || d === 'vegetarian';
    case 'pescetarian': return d !== 'meat';
    default: return true;
  }
}

// Gericht ist so streng wie seine „schlimmste“ Zutat: Fleisch > Fisch > vegetarisch > vegan.
function dietOfItems(items) {
  let rank = 0;
  for (const { foodId } of items) {
    const f = FOOD_MAP.get(foodId);
    const r = f ? FOOD_DIETS.indexOf(f.diet) : 3;
    if (r > rank) rank = r;
  }
  return FOOD_DIETS[rank];
}

// Muskelaufbau-taugliche, günstige & schnelle Ideen. Mengen in Gramm (roh, wo nicht anders angegeben).
// time = Minuten Zubereitung inkl. Kochen/Backen, ohne passives Kühlen oder Einfrieren.
// steps = Kurzrezept. Mengen der Zutaten stehen bewusst nicht drin (der Nutzer kann sie anpassen);
// Gewürze, Kräuter, Essig, Backpulver und Wasser sind nicht als Zutat erfasst.
const RAW_IDEAS = [
  // Frühstück
  { id: 'quark-berries-oats', name: 'Magerquark mit Beeren & Haferflocken', meal: 'breakfast',
    items: [{ foodId: 'magerquark', g: 250 }, { foodId: 'berries-frozen', g: 100 }, { foodId: 'oats', g: 40 }],
    tags: ['highprotein', 'schnell', 'günstig', 'vegetarisch'],
    time: 5,
    steps: [
      'Beeren mit 1 EL Wasser 2–3 Min. aufkochen (TK-Beeren immer erhitzen), kurz abkühlen lassen.',
      'Quark cremig rühren, Haferflocken unterheben.',
      'Beeren darübergeben und 2 Min. ziehen lassen.'
    ] },
  { id: 'overnight-oats-skyr', name: 'Overnight Oats mit Skyr & Blaubeeren', meal: 'breakfast',
    items: [{ foodId: 'oats', g: 60 }, { foodId: 'skyr', g: 150 }, { foodId: 'milk-15', g: 150 }, { foodId: 'blueberries', g: 70 }],
    tags: ['highprotein', 'günstig', 'mealprep', 'vegetarisch'],
    time: 5,
    steps: [
      'Haferflocken, Skyr und Milch in einem Glas verrühren.',
      'Abgedeckt über Nacht in den Kühlschrank stellen (mind. 4 Std.).',
      'Morgens umrühren, bei Bedarf mit einem Schluck Wasser lockern und die Blaubeeren daraufgeben.'
    ] },
  { id: 'scrambled-eggs-bread', name: 'Rührei (3 Eier) mit Vollkornbrot & Tomate', meal: 'breakfast',
    items: [{ foodId: 'egg', g: 165 }, { foodId: 'butter', g: 5 }, { foodId: 'wholegrain-bread', g: 100 }, { foodId: 'tomato', g: 80 }],
    tags: ['highprotein', 'schnell', 'günstig', 'vegetarisch'],
    time: 10,
    steps: [
      'Eier mit Salz und Pfeffer verquirlen, Tomate würfeln.',
      'Butter bei mittlerer Hitze schmelzen, Eier 3–4 Min. unter Rühren ganz stocken lassen.',
      'Mit Tomate und Brot servieren.'
    ] },
  { id: 'protein-porridge', name: 'Protein-Porridge mit Banane', meal: 'breakfast',
    items: [{ foodId: 'oats', g: 60 }, { foodId: 'milk-15', g: 250 }, { foodId: 'whey-powder', g: 30 }, { foodId: 'banana', g: 100 }],
    tags: ['highprotein', 'schnell', 'günstig', 'vegetarisch'],
    time: 10,
    steps: [
      'Haferflocken mit der Milch aufkochen und 5 Min. bei kleiner Hitze quellen lassen.',
      'Vom Herd nehmen, 2 Min. abkühlen lassen, dann das Whey einrühren (sonst klumpt es).',
      'Banane in Scheiben daraufgeben.'
    ] },
  { id: 'skyr-bowl-pb', name: 'Skyr-Bowl mit Banane & Erdnussbutter', meal: 'breakfast',
    items: [{ foodId: 'skyr', g: 250 }, { foodId: 'banana', g: 100 }, { foodId: 'peanut-butter', g: 15 }, { foodId: 'oats', g: 30 }],
    tags: ['highprotein', 'schnell', 'vegetarisch'],
    time: 5,
    steps: [
      'Skyr in einer Schüssel glatt rühren.',
      'Banane in Scheiben schneiden und mit den Haferflocken daraufgeben.',
      'Erdnussbutter darüber verteilen – kurz angewärmt läuft sie besser.'
    ] },
  { id: 'bread-cottage-tomato', name: 'Vollkornbrot mit Hüttenkäse & Tomate', meal: 'breakfast',
    items: [{ foodId: 'wholegrain-bread', g: 100 }, { foodId: 'cottage-cheese', g: 150 }, { foodId: 'tomato', g: 100 }],
    tags: ['highprotein', 'schnell', 'günstig', 'vegetarisch'],
    time: 5,
    steps: [
      'Brot nach Wunsch toasten.',
      'Hüttenkäse darauf verteilen, Tomate in Scheiben darüberlegen.',
      'Mit Pfeffer und Schnittlauch würzen.'
    ] },
  { id: 'rolls-turkey', name: 'Brötchen mit Putenbrust & Frischkäse light', meal: 'breakfast',
    items: [{ foodId: 'broetchen', g: 110 }, { foodId: 'cream-cheese-light', g: 30 }, { foodId: 'turkey-cold-cut', g: 80 }, { foodId: 'cucumber', g: 50 }],
    tags: ['highprotein', 'schnell'],
    time: 5,
    steps: [
      'Brötchen aufschneiden und mit Frischkäse bestreichen.',
      'Gurke in Scheiben schneiden.',
      'Mit Putenbrust und Gurke belegen.'
    ] },
  { id: 'protein-pancakes', name: 'Protein-Pancakes (Hafer, Ei, Quark) mit Beeren', meal: 'breakfast',
    items: [{ foodId: 'oats', g: 60 }, { foodId: 'egg', g: 110 }, { foodId: 'magerquark', g: 150 }, { foodId: 'rapeseed-oil', g: 5 }, { foodId: 'berries-frozen', g: 80 }],
    tags: ['highprotein', 'günstig', 'vegetarisch'],
    time: 20,
    steps: [
      'Beeren aufkochen und beiseitestellen.',
      'Haferflocken fein mixen, mit Eiern und Quark zu einem Teig rühren und 5 Min. quellen lassen.',
      'Öl in einer Pfanne erhitzen, kleine Pancakes bei mittlerer Hitze 2–3 Min. pro Seite durchbacken.',
      'Mit den Beeren servieren.'
    ] },
  { id: 'toast-egg-cheese', name: 'Vollkorntoast mit Spiegelei & Gouda light', meal: 'breakfast',
    items: [{ foodId: 'toast-wholegrain', g: 56 }, { foodId: 'egg', g: 110 }, { foodId: 'rapeseed-oil', g: 5 }, { foodId: 'gouda-light', g: 25 }],
    tags: ['highprotein', 'schnell', 'günstig', 'vegetarisch'],
    time: 10,
    steps: [
      'Toast rösten und sofort mit dem Käse belegen.',
      'Öl erhitzen und die Eier 3–4 Min. braten, bis das Eiweiß fest ist.',
      'Eier auf den Toast legen, salzen und pfeffern.'
    ] },

  // Mittag
  { id: 'chicken-rice-broccoli', name: 'Hähnchen mit Reis & Brokkoli', meal: 'lunch',
    items: [{ foodId: 'chicken-breast-raw', g: 150 }, { foodId: 'rice-raw', g: 80 }, { foodId: 'broccoli', g: 200 }, { foodId: 'olive-oil', g: 5 }],
    tags: ['highprotein', 'günstig', 'mealprep'],
    time: 25,
    steps: [
      'Reis in der doppelten Menge Salzwasser 12–15 Min. garen.',
      'Brokkoli in Röschen teilen und 5–6 Min. dämpfen.',
      'Hähnchen in Stücke schneiden, im Öl 6–8 Min. braten, bis es innen nicht mehr rosa ist.',
      'Alles würzen und zusammen anrichten.'
    ] },
  { id: 'tuna-pasta', name: 'Nudeln mit Thunfisch-Tomatensoße', meal: 'lunch',
    items: [{ foodId: 'pasta-raw', g: 100 }, { foodId: 'tuna-can-water', g: 150 }, { foodId: 'passata', g: 200 }, { foodId: 'onion', g: 40 }, { foodId: 'olive-oil', g: 5 }],
    tags: ['highprotein', 'schnell', 'günstig'],
    time: 20,
    steps: [
      'Nudeln nach Packung in Salzwasser kochen.',
      'Zwiebel würfeln und im Öl 3 Min. glasig braten.',
      'Passierte Tomaten zugeben, würzen und 8 Min. köcheln lassen.',
      'Thunfisch abtropfen lassen, kurz in der Soße erwärmen und mit den Nudeln mischen.'
    ] },
  { id: 'chili-homemade', name: 'Chili con Carne mit Reis (selbst gekocht)', meal: 'lunch',
    items: [{ foodId: 'beef-mince-lean-raw', g: 125 }, { foodId: 'kidney-beans-can', g: 125 }, { foodId: 'canned-tomatoes', g: 200 }, { foodId: 'corn-can', g: 70 }, { foodId: 'onion', g: 50 }, { foodId: 'rice-raw', g: 70 }],
    tags: ['highprotein', 'günstig', 'mealprep'],
    time: 35,
    steps: [
      'Zwiebel würfeln und mit dem Hack krümelig braten, bis nichts mehr rosa ist.',
      'Tomaten zugeben, mit Chili, Paprikapulver und Kreuzkümmel würzen und 15 Min. köcheln lassen.',
      'Bohnen und Mais abspülen und 5 Min. mitgaren.',
      'Reis in der doppelten Menge Salzwasser 12–15 Min. garen und dazu servieren.'
    ] },
  { id: 'lentil-bolognese', name: 'Linsen-Bolognese mit Vollkornnudeln', meal: 'lunch',
    items: [{ foodId: 'lentils-red-raw', g: 60 }, { foodId: 'pasta-wholegrain-raw', g: 90 }, { foodId: 'passata', g: 200 }, { foodId: 'carrot', g: 80 }, { foodId: 'olive-oil', g: 5 }, { foodId: 'parmesan', g: 10 }],
    tags: ['günstig', 'mealprep', 'vegetarisch'],
    time: 30,
    steps: [
      'Karotte fein reiben und im Öl 3 Min. anbraten.',
      'Linsen, passierte Tomaten und etwa 150 ml Wasser zugeben, mit Oregano würzen und 15 Min. köcheln lassen, bis die Linsen weich sind.',
      'Nudeln nach Packung in Salzwasser kochen.',
      'Soße salzen, über die Nudeln geben und mit Parmesan bestreuen (streng vegetarisch: Hartkäse ohne Tierlab).'
    ] },
  { id: 'chicken-hummus-wrap', name: 'Wraps mit Hähnchen & Hummus', meal: 'lunch',
    items: [{ foodId: 'wrap', g: 124 }, { foodId: 'chicken-breast-cooked', g: 120 }, { foodId: 'hummus', g: 40 }, { foodId: 'iceberg', g: 50 }, { foodId: 'tomato', g: 80 }],
    tags: ['highprotein', 'schnell'],
    time: 10,
    steps: [
      'Eisbergsalat in Streifen, Tomate in Scheiben schneiden.',
      'Wraps in der Pfanne 20 Sek. pro Seite erwärmen und mit Hummus bestreichen.',
      'Mit Hähnchen, Salat und Tomate belegen und fest einrollen.'
    ] },
  { id: 'potatoes-quark-egg', name: 'Pellkartoffeln mit Kräuterquark & Ei', meal: 'lunch',
    items: [{ foodId: 'potato-boiled', g: 350 }, { foodId: 'magerquark', g: 200 }, { foodId: 'egg-boiled', g: 110 }, { foodId: 'linseed-oil', g: 5 }],
    tags: ['highprotein', 'günstig', 'vegetarisch'],
    time: 30,
    steps: [
      'Kartoffeln mit Schale 20–25 Min. in Salzwasser weich kochen (vom Vortag geht auch).',
      'Eier 9–10 Min. hart kochen und abschrecken.',
      'Quark mit einem Schluck Wasser, Kräutern, Salz und Pfeffer verrühren.',
      'Alles anrichten und das Leinöl zum Schluss kalt über den Quark geben.'
    ] },
  { id: 'beef-rice-pepper', name: 'Hack-Reis-Pfanne mit Paprika', meal: 'lunch',
    items: [{ foodId: 'beef-mince-lean-raw', g: 150 }, { foodId: 'rice-raw', g: 80 }, { foodId: 'bell-pepper', g: 150 }, { foodId: 'onion', g: 50 }, { foodId: 'rapeseed-oil', g: 5 }],
    tags: ['highprotein', 'schnell', 'günstig', 'mealprep'],
    time: 25,
    steps: [
      'Reis in der doppelten Menge Salzwasser 12–15 Min. garen.',
      'Hack im Öl krümelig braten, bis nichts mehr rosa ist.',
      'Zwiebel und Paprika würfeln und 5 Min. mitbraten.',
      'Reis unterheben, mit Paprikapulver, Salz und Pfeffer würzen.'
    ] },
  { id: 'couscous-feta-chickpeas', name: 'Couscous-Salat mit Feta & Kichererbsen', meal: 'lunch',
    items: [{ foodId: 'couscous-raw', g: 70 }, { foodId: 'chickpeas-can', g: 130 }, { foodId: 'feta', g: 50 }, { foodId: 'cucumber', g: 100 }, { foodId: 'tomato', g: 100 }, { foodId: 'olive-oil', g: 5 }],
    tags: ['schnell', 'günstig', 'mealprep', 'vegetarisch'],
    time: 15,
    steps: [
      'Couscous mit der gleichen Menge kochendem Wasser übergießen, 5 Min. quellen lassen und auflockern.',
      'Kichererbsen abspülen, Gurke und Tomate würfeln.',
      'Alles mit dem Öl, etwas Essig, Salz und Pfeffer mischen.',
      'Feta darüberbröseln. Hält gekühlt 2 Tage.'
    ] },
  { id: 'tofu-veg-rice', name: 'Tofu-Gemüse-Pfanne mit Reis', meal: 'lunch',
    items: [{ foodId: 'tofu', g: 200 }, { foodId: 'veg-mix-frozen', g: 250 }, { foodId: 'rice-raw', g: 75 }, { foodId: 'soy-sauce', g: 15 }, { foodId: 'rapeseed-oil', g: 10 }],
    tags: ['highprotein', 'günstig', 'vegan'],
    time: 25,
    steps: [
      'Reis in der doppelten Menge Salzwasser 12–15 Min. garen.',
      'Tofu trocken tupfen, würfeln und im Öl 6–8 Min. knusprig braten.',
      'Gemüse zugeben und 6–8 Min. bei hoher Hitze mitbraten.',
      'Mit der Sojasoße ablöschen und auf dem Reis servieren.'
    ] },
  { id: 'turkey-mushroom-pasta', name: 'Puten-Champignon-Pfanne mit Nudeln', meal: 'lunch',
    items: [{ foodId: 'turkey-breast-raw', g: 150 }, { foodId: 'pasta-raw', g: 100 }, { foodId: 'mushrooms', g: 150 }, { foodId: 'sour-cream', g: 50 }, { foodId: 'rapeseed-oil', g: 5 }],
    tags: ['highprotein', 'schnell'],
    time: 25,
    steps: [
      'Nudeln nach Packung in Salzwasser kochen.',
      'Pute in Streifen schneiden und im Öl 5–6 Min. braten, bis sie innen nicht mehr rosa ist.',
      'Champignons in Scheiben zugeben und 5 Min. mitbraten.',
      'Saure Sahne bei kleiner Hitze einrühren, würzen und die Nudeln unterheben.'
    ] },
  { id: 'chicken-bean-bowl', name: 'Hähnchen-Bohnen-Bowl mit Reis & Mais', meal: 'lunch',
    items: [{ foodId: 'chicken-breast-raw', g: 125 }, { foodId: 'black-beans-can', g: 125 }, { foodId: 'rice-raw', g: 70 }, { foodId: 'corn-can', g: 50 }, { foodId: 'tomato', g: 80 }, { foodId: 'olive-oil', g: 5 }],
    tags: ['highprotein', 'günstig', 'mealprep'],
    time: 25,
    steps: [
      'Reis in der doppelten Menge Salzwasser 12–15 Min. garen.',
      'Hähnchen würfeln, mit Paprikapulver und Kreuzkümmel würzen und im Öl 6–8 Min. ganz durchbraten.',
      'Bohnen und Mais abspülen und 2 Min. mit erwärmen.',
      'Tomate würfeln und alles in einer Schüssel anrichten.'
    ] },

  // Abend
  { id: 'salmon-potatoes-beans', name: 'Lachs mit Kartoffeln & grünen Bohnen', meal: 'dinner',
    items: [{ foodId: 'salmon-raw', g: 125 }, { foodId: 'potato-raw', g: 300 }, { foodId: 'green-beans', g: 200 }],
    tags: ['highprotein'],
    time: 30,
    steps: [
      'Kartoffeln schälen und in Salzwasser etwa 20 Min. kochen.',
      'Bohnen putzen und mind. 10 Min. in Salzwasser garen (roh sind sie giftig).',
      'Lachs salzen und ohne Fett in einer beschichteten Pfanne 4 Min. pro Seite braten, bis er sich leicht zerteilen lässt.',
      'Mit Dill und Pfeffer anrichten.'
    ] },
  { id: 'pollock-rice-veg', name: 'Seelachs mit Reis & Gemüse', meal: 'dinner',
    items: [{ foodId: 'pollock-raw', g: 200 }, { foodId: 'rice-raw', g: 75 }, { foodId: 'veg-mix-frozen', g: 200 }, { foodId: 'rapeseed-oil', g: 5 }],
    tags: ['highprotein', 'günstig', 'schnell'],
    time: 20,
    steps: [
      'Reis in der doppelten Menge Salzwasser 12–15 Min. garen.',
      'Gemüse in der Hälfte des Öls 6–8 Min. braten.',
      'Seelachs würzen und im restlichen Öl 3–4 Min. pro Seite braten, bis er sich leicht zerteilen lässt.',
      'Zusammen anrichten.'
    ] },
  { id: 'omelette-spinach-feta', name: 'Omelett mit Spinat & Feta, dazu Brot', meal: 'dinner',
    items: [{ foodId: 'egg', g: 165 }, { foodId: 'egg-white', g: 100 }, { foodId: 'spinach', g: 100 }, { foodId: 'feta', g: 30 }, { foodId: 'rapeseed-oil', g: 5 }, { foodId: 'wholegrain-bread', g: 50 }],
    tags: ['highprotein', 'schnell', 'günstig', 'vegetarisch'],
    time: 15,
    steps: [
      'Spinat waschen und in der Pfanne 1–2 Min. zusammenfallen lassen, dann herausnehmen.',
      'Eier mit dem Eiklar verquirlen und würzen.',
      'Öl erhitzen, Eimasse bei mittlerer Hitze 4–5 Min. stocken lassen.',
      'Spinat und Feta daraufgeben, zuklappen und 1–2 Min. fertig garen. Mit Brot servieren.'
    ] },
  { id: 'baked-potato-cottage', name: 'Ofenkartoffel mit Hüttenkäse', meal: 'dinner',
    items: [{ foodId: 'potato-raw', g: 400 }, { foodId: 'cottage-cheese', g: 200 }, { foodId: 'rocket', g: 30 }],
    tags: ['highprotein', 'günstig', 'vegetarisch'],
    time: 60,
    steps: [
      'Backofen auf 200 °C (Umluft 180 °C) vorheizen.',
      'Kartoffeln waschen, einstechen und 45–55 Min. backen, bis sie weich sind.',
      'Kreuzweise einschneiden und mit Hüttenkäse füllen.',
      'Rucola daraufgeben, salzen und pfeffern.'
    ] },
  { id: 'abendbrot-harzer', name: 'Abendbrot mit Harzer & Gurke', meal: 'dinner',
    items: [{ foodId: 'wholegrain-bread', g: 100 }, { foodId: 'butter', g: 5 }, { foodId: 'harzer', g: 100 }, { foodId: 'cucumber', g: 100 }],
    tags: ['highprotein', 'schnell', 'günstig', 'vegetarisch'],
    time: 5,
    steps: [
      'Brot mit Butter bestreichen.',
      'Harzer in Scheiben darauflegen.',
      'Mit Gurke, Kümmel und Pfeffer servieren.'
    ] },
  { id: 'tuna-egg-salad', name: 'Thunfischsalat mit Ei & Kichererbsen', meal: 'dinner',
    items: [{ foodId: 'tuna-can-water', g: 150 }, { foodId: 'egg-boiled', g: 110 }, { foodId: 'chickpeas-can', g: 130 }, { foodId: 'iceberg', g: 100 }, { foodId: 'corn-can', g: 50 }, { foodId: 'olive-oil', g: 10 }],
    tags: ['highprotein', 'schnell', 'günstig'],
    time: 15,
    steps: [
      'Eier 9–10 Min. hart kochen, abschrecken und vierteln.',
      'Eisbergsalat in Streifen schneiden, Kichererbsen und Mais abspülen.',
      'Alles mit abgetropftem Thunfisch mischen.',
      'Mit Öl, Essig, Salz und Pfeffer anmachen.'
    ] },
  { id: 'turkey-burger', name: 'Puten-Burger selbstgemacht', meal: 'dinner',
    items: [{ foodId: 'turkey-mince-raw', g: 150 }, { foodId: 'burger-bun', g: 75 }, { foodId: 'gouda-light', g: 25 }, { foodId: 'iceberg', g: 30 }, { foodId: 'tomato', g: 50 }, { foodId: 'ketchup', g: 15 }],
    tags: ['highprotein', 'schnell'],
    time: 20,
    steps: [
      'Hack mit Salz, Pfeffer und Paprikapulver verkneten und zu einem flachen Patty formen.',
      'In einer beschichteten Pfanne 5–6 Min. pro Seite braten, bis es innen nicht mehr rosa ist.',
      'Käse in der letzten Minute darauf schmelzen lassen.',
      'Brötchen toasten und mit Ketchup, Salat, Tomate und Patty belegen.'
    ] },
  { id: 'egg-pasta-peas-ham', name: 'Nudelpfanne mit Ei, Erbsen & Schinken', meal: 'dinner',
    items: [{ foodId: 'pasta-raw', g: 100 }, { foodId: 'egg', g: 110 }, { foodId: 'ham-cooked', g: 60 }, { foodId: 'peas-frozen', g: 100 }, { foodId: 'rapeseed-oil', g: 5 }],
    tags: ['highprotein', 'schnell', 'günstig'],
    time: 20,
    steps: [
      'Nudeln nach Packung in Salzwasser kochen, Erbsen die letzten 3 Min. mitkochen, abgießen.',
      'Schinken würfeln und im Öl kurz anbraten.',
      'Nudeln und Erbsen zugeben.',
      'Verquirlte Eier darübergießen und 3–4 Min. rühren, bis sie ganz gestockt sind. Mit Pfeffer würzen.'
    ] },
  { id: 'steak-sweet-potato', name: 'Rindersteak mit Süßkartoffel & Brokkoli', meal: 'dinner',
    items: [{ foodId: 'beef-steak-raw', g: 200 }, { foodId: 'sweet-potato-raw', g: 250 }, { foodId: 'broccoli', g: 200 }, { foodId: 'olive-oil', g: 5 }],
    tags: ['highprotein'],
    time: 40,
    steps: [
      'Backofen auf 200 °C vorheizen. Süßkartoffel in Spalten schneiden, mit dem Öl und Salz mischen und 25–30 Min. backen.',
      'Brokkoli in Röschen 5–6 Min. dämpfen.',
      'Steak trocken tupfen und in einer heißen Pfanne 2–4 Min. pro Seite braten.',
      '5 Min. ruhen lassen, dann salzen und pfeffern.'
    ] },
  { id: 'lentil-dal-homemade', name: 'Rote-Linsen-Dal mit Reis', meal: 'dinner',
    items: [{ foodId: 'lentils-red-raw', g: 80 }, { foodId: 'rice-raw', g: 60 }, { foodId: 'canned-tomatoes', g: 200 }, { foodId: 'coconut-milk', g: 50 }, { foodId: 'onion', g: 50 }],
    tags: ['günstig', 'mealprep', 'vegan'],
    time: 30,
    steps: [
      'Zwiebel würfeln und mit 1 EL Kokosmilch glasig dünsten, 1–2 TL Currypulver kurz mitrösten.',
      'Linsen abspülen und mit Tomaten und etwa 200 ml Wasser zugeben.',
      '15 Min. köcheln lassen, bis die Linsen zerfallen, dann die restliche Kokosmilch einrühren und salzen.',
      'Reis in der doppelten Menge Salzwasser 12–15 Min. garen und dazu servieren.'
    ] },

  // Snacks
  { id: 'shake-banana', name: 'Proteinshake mit Milch & Banane', meal: 'snack',
    items: [{ foodId: 'whey-powder', g: 30 }, { foodId: 'milk-15', g: 300 }, { foodId: 'banana', g: 120 }],
    tags: ['highprotein', 'schnell', 'vegetarisch'],
    time: 3,
    steps: [
      'Banane in Stücke brechen.',
      'Mit Milch und Whey in den Mixer geben.',
      '30 Sek. mixen und gleich trinken.'
    ] },
  { id: 'skyr-honey-walnuts', name: 'Skyr mit Honig & Walnüssen', meal: 'snack',
    items: [{ foodId: 'skyr', g: 200 }, { foodId: 'honey', g: 10 }, { foodId: 'walnuts', g: 15 }],
    tags: ['highprotein', 'schnell', 'vegetarisch'],
    time: 3,
    steps: [
      'Skyr glatt rühren.',
      'Walnüsse grob hacken.',
      'Mit dem Honig über den Skyr geben.'
    ] },
  { id: 'cottage-apple', name: 'Hüttenkäse mit Apfel', meal: 'snack',
    items: [{ foodId: 'cottage-cheese', g: 200 }, { foodId: 'apple', g: 150 }],
    tags: ['highprotein', 'schnell', 'günstig', 'vegetarisch'],
    time: 3,
    steps: [
      'Apfel waschen und in kleine Würfel schneiden.',
      'Mit dem Hüttenkäse mischen.',
      'Nach Geschmack mit Zimt bestreuen.'
    ] },
  { id: 'harzer-knaecke', name: 'Harzer auf Knäckebrot', meal: 'snack',
    items: [{ foodId: 'harzer', g: 100 }, { foodId: 'knaeckebrot', g: 30 }, { foodId: 'radish', g: 50 }],
    tags: ['highprotein', 'schnell', 'günstig', 'vegetarisch'],
    time: 5,
    steps: [
      'Harzer in Scheiben schneiden und auf das Knäckebrot legen.',
      'Radieschen in Scheiben daraufgeben.',
      'Mit Pfeffer und Kümmel würzen.'
    ] },
  { id: 'protein-pudding-banana', name: 'Proteinpudding mit Banane', meal: 'snack',
    items: [{ foodId: 'protein-pudding', g: 200 }, { foodId: 'banana', g: 100 }],
    tags: ['highprotein', 'schnell', 'vegetarisch'],
    time: 2,
    steps: [
      'Banane in Scheiben schneiden.',
      'Auf den Pudding geben und genießen.'
    ] },
  { id: 'quark-pb-banana', name: 'Magerquark mit Erdnussbutter & Banane', meal: 'snack',
    items: [{ foodId: 'magerquark', g: 250 }, { foodId: 'peanut-butter', g: 15 }, { foodId: 'banana', g: 100 }],
    tags: ['highprotein', 'schnell', 'günstig', 'vegetarisch'],
    time: 5,
    steps: [
      'Quark mit einem Schluck Wasser cremig rühren.',
      'Erdnussbutter unterrühren.',
      'Banane in Scheiben daraufgeben.'
    ] },
  { id: 'tuna-bread', name: 'Thunfisch-Brot mit Frischkäse light', meal: 'snack',
    items: [{ foodId: 'wholegrain-bread', g: 50 }, { foodId: 'cream-cheese-light', g: 20 }, { foodId: 'tuna-can-water', g: 75 }],
    tags: ['highprotein', 'schnell', 'günstig'],
    time: 5,
    steps: [
      'Brot mit Frischkäse bestreichen.',
      'Thunfisch gut abtropfen lassen und darauf verteilen.',
      'Mit Pfeffer und einem Spritzer Essig würzen.'
    ] },
  { id: 'edamame-snack', name: 'Edamame mit Salz', meal: 'snack',
    items: [{ foodId: 'edamame', g: 200 }],
    tags: ['highprotein', 'schnell', 'vegan'],
    time: 7,
    steps: [
      'Edamame gefroren in kochendes Wasser geben und 4–5 Min. garen.',
      'Abgießen und kurz ausdampfen lassen.',
      'Mit grobem Salz bestreuen.'
    ] },
  { id: 'jerky-apple', name: 'Beef Jerky & Apfel', meal: 'snack',
    items: [{ foodId: 'beef-jerky', g: 50 }, { foodId: 'apple', g: 150 }],
    tags: ['highprotein', 'schnell'],
    time: 2,
    steps: [
      'Apfel waschen und in Spalten schneiden.',
      'Mit dem Beef Jerky zusammen essen – passt gut für unterwegs.'
    ] },
  { id: 'eggs-veggie-sticks', name: '3 gekochte Eier mit Gemüsesticks', meal: 'snack',
    items: [{ foodId: 'egg-boiled', g: 165 }, { foodId: 'carrot', g: 100 }, { foodId: 'bell-pepper', g: 75 }],
    tags: ['highprotein', 'günstig', 'vegetarisch'],
    time: 15,
    steps: [
      'Eier 9–10 Min. hart kochen und kalt abschrecken.',
      'Karotte und Paprika in Stifte schneiden.',
      'Eier halbieren, salzen und mit den Sticks servieren.'
    ] },
  { id: 'protein-bar-milk', name: 'Proteinriegel & Glas Milch', meal: 'snack',
    items: [{ foodId: 'protein-bar', g: 60 }, { foodId: 'milk-15', g: 250 }],
    tags: ['highprotein', 'schnell', 'vegetarisch'],
    time: 1,
    steps: [
      'Riegel auspacken, Milch einschenken.',
      'Zusammen als schnellen Snack nach dem Training nehmen.'
    ] },

  // ---------- Vegetarisch & vegan: High Protein für Muskelaufbau ----------
  // Frühstück
  { id: 'veg-tofu-scramble-bread', name: 'Tofu-Rührei mit Spinat & Vollkornbrot', meal: 'breakfast',
    items: [{ foodId: 'tofu', g: 200 }, { foodId: 'spinach', g: 50 }, { foodId: 'onion', g: 30 }, { foodId: 'rapeseed-oil', g: 5 }, { foodId: 'wholegrain-bread', g: 100 }],
    tags: ['highprotein', 'schnell', 'günstig', 'vegan'],
    time: 15,
    steps: [
      'Zwiebel fein würfeln und im Öl 2–3 Min. glasig braten.',
      'Tofu mit der Gabel zerbröseln, mit Kurkuma, Salz und Pfeffer würzen und 5–6 Min. braten.',
      'Spinat waschen, zugeben und zusammenfallen lassen.',
      'Mit dem Brot servieren.'
    ] },
  { id: 'veg-protein-bread-cottage-egg', name: 'Eiweißbrot mit Hüttenkäse, Ei & Tomate', meal: 'breakfast',
    items: [{ foodId: 'protein-bread', g: 100 }, { foodId: 'cottage-cheese', g: 100 }, { foodId: 'egg-boiled', g: 55 }, { foodId: 'tomato', g: 80 }],
    tags: ['highprotein', 'schnell', 'vegetarisch'],
    time: 12,
    steps: [
      'Ei 9–10 Min. hart kochen, abschrecken und in Scheiben schneiden.',
      'Brot nach Wunsch toasten und mit Hüttenkäse bestreichen.',
      'Mit Ei und Tomatenscheiben belegen, salzen und pfeffern.'
    ] },
  { id: 'veg-skyr-muesli-flax', name: 'Skyr mit Müsli, Leinsamen & Beeren', meal: 'breakfast',
    items: [{ foodId: 'skyr', g: 300 }, { foodId: 'muesli', g: 50 }, { foodId: 'flaxseed', g: 10 }, { foodId: 'berries-frozen', g: 100 }],
    tags: ['highprotein', 'schnell', 'günstig', 'vegetarisch'],
    time: 5,
    steps: [
      'Beeren 2–3 Min. aufkochen (TK-Beeren immer erhitzen) und kurz abkühlen lassen.',
      'Skyr mit den Leinsamen verrühren.',
      'Müsli und Beeren daraufgeben. Trink ein Glas Wasser dazu, Leinsamen quellen.'
    ] },
  { id: 'veg-vegan-protein-oats', name: 'Protein-Porridge mit Sojadrink & Erbsenprotein', meal: 'breakfast',
    items: [{ foodId: 'oats', g: 70 }, { foodId: 'soy-drink', g: 300 }, { foodId: 'pea-protein-powder', g: 30 }, { foodId: 'blueberries', g: 70 }],
    tags: ['highprotein', 'schnell', 'günstig', 'vegan'],
    time: 10,
    steps: [
      'Haferflocken mit dem Sojadrink aufkochen und 5 Min. bei kleiner Hitze quellen lassen.',
      'Vom Herd nehmen und das Erbsenprotein mit einem Schluck Wasser einrühren.',
      'Heidelbeeren daraufgeben.'
    ] },
  { id: 'veg-greek-yogurt-granola', name: 'Griechischer Joghurt 0,2 % mit Granola & Mango', meal: 'breakfast',
    items: [{ foodId: 'greek-yogurt-light', g: 300 }, { foodId: 'granola', g: 40 }, { foodId: 'mango', g: 100 }],
    tags: ['highprotein', 'schnell', 'vegetarisch'],
    time: 5,
    steps: [
      'Mango schälen und würfeln.',
      'Joghurt in eine Schüssel geben.',
      'Granola und Mango erst kurz vor dem Essen daraufgeben, damit es knusprig bleibt.'
    ] },
  { id: 'veg-egg-white-omelette-toast', name: 'Eiweiß-Omelett mit Gouda light & Vollkorntoast', meal: 'breakfast',
    items: [{ foodId: 'egg', g: 110 }, { foodId: 'egg-white', g: 150 }, { foodId: 'gouda-light', g: 30 }, { foodId: 'rapeseed-oil', g: 5 }, { foodId: 'toast-wholegrain', g: 56 }],
    tags: ['highprotein', 'schnell', 'günstig', 'vegetarisch'],
    time: 12,
    steps: [
      'Eier mit dem Eiklar verquirlen, salzen und pfeffern.',
      'Öl erhitzen und die Eimasse bei mittlerer Hitze 5 Min. stocken lassen.',
      'Käse darauflegen, zuklappen und 1–2 Min. schmelzen lassen.',
      'Toast rösten und dazu servieren.'
    ] },

  // Mittag
  { id: 'veg-lentil-bolognese-lentil-pasta', name: 'Linsen-Bolognese mit Linsennudeln & Parmesan', meal: 'lunch',
    items: [{ foodId: 'lentil-pasta-raw', g: 100 }, { foodId: 'lentils-red-raw', g: 50 }, { foodId: 'passata', g: 200 }, { foodId: 'carrot', g: 60 }, { foodId: 'onion', g: 40 }, { foodId: 'tomato-paste', g: 15 }, { foodId: 'olive-oil', g: 5 }, { foodId: 'parmesan', g: 15 }],
    tags: ['highprotein', 'mealprep', 'vegetarisch'],
    time: 30,
    steps: [
      'Zwiebel und Karotte fein würfeln und im Öl 4 Min. anbraten, Tomatenmark 1 Min. mitrösten.',
      'Rote Linsen, passierte Tomaten und etwa 150 ml Wasser zugeben, mit Oregano und Paprikapulver würzen.',
      '15 Min. köcheln lassen, bis die Linsen weich sind.',
      'Linsennudeln nach Packung kochen (meist 6–8 Min.), abgießen.',
      'Soße salzen, über die Nudeln geben und mit Parmesan bestreuen (streng vegetarisch: Hartkäse ohne Tierlab).'
    ] },
  { id: 'veg-chili-sin-carne', name: 'Chili sin Carne mit Sojaschnetzel & Reis', meal: 'lunch',
    items: [{ foodId: 'soy-chunks', g: 50 }, { foodId: 'kidney-beans-can', g: 125 }, { foodId: 'canned-tomatoes', g: 200 }, { foodId: 'corn-can', g: 70 }, { foodId: 'onion', g: 50 }, { foodId: 'rapeseed-oil', g: 5 }, { foodId: 'rice-raw', g: 70 }],
    tags: ['highprotein', 'günstig', 'mealprep', 'vegan'],
    time: 35,
    steps: [
      'Sojaschnetzel 10 Min. in heißer Brühe einweichen und gut ausdrücken.',
      'Zwiebel würfeln und mit den Schnetzeln im Öl 5 Min. kräftig anbraten.',
      'Tomaten zugeben, mit Chili, Paprikapulver und Kreuzkümmel würzen und 15 Min. köcheln lassen.',
      'Bohnen und Mais abspülen und 5 Min. mitgaren.',
      'Reis in der doppelten Menge Salzwasser 12–15 Min. garen und dazu servieren.'
    ] },
  { id: 'veg-tempeh-rice-broccoli', name: 'Tempeh mit Reis & Brokkoli', meal: 'lunch',
    items: [{ foodId: 'tempeh', g: 150 }, { foodId: 'rice-raw', g: 75 }, { foodId: 'broccoli', g: 200 }, { foodId: 'soy-sauce', g: 15 }, { foodId: 'rapeseed-oil', g: 5 }],
    tags: ['highprotein', 'mealprep', 'vegan'],
    time: 25,
    steps: [
      'Reis in der doppelten Menge Salzwasser 12–15 Min. garen.',
      'Tempeh in Scheiben schneiden und im Öl 3–4 Min. pro Seite goldbraun braten.',
      'Brokkoli in Röschen 5–6 Min. dämpfen.',
      'Alles mit der Sojasoße anrichten.'
    ] },
  { id: 'veg-seitan-gyros-rice', name: 'Seitan-Gyros mit Reis, Tzatziki & Salat', meal: 'lunch',
    items: [{ foodId: 'seitan-gyros', g: 150 }, { foodId: 'rice-raw', g: 70 }, { foodId: 'tzatziki', g: 60 }, { foodId: 'tomato', g: 80 }, { foodId: 'cucumber', g: 80 }],
    tags: ['highprotein', 'schnell', 'vegetarisch'],
    time: 20,
    steps: [
      'Reis in der doppelten Menge Salzwasser 12–15 Min. garen.',
      'Seitan-Gyros in einer beschichteten Pfanne 5–6 Min. knusprig braten.',
      'Tomate und Gurke würfeln, salzen.',
      'Alles mit dem Tzatziki anrichten.'
    ] },
  { id: 'veg-halloumi-couscous-bowl', name: 'Halloumi-Couscous-Bowl mit Kichererbsen', meal: 'lunch',
    items: [{ foodId: 'halloumi', g: 80 }, { foodId: 'couscous-raw', g: 60 }, { foodId: 'chickpeas-can', g: 130 }, { foodId: 'cucumber', g: 80 }, { foodId: 'tomato', g: 80 }],
    tags: ['highprotein', 'schnell', 'vegetarisch'],
    time: 15,
    steps: [
      'Couscous mit der gleichen Menge kochendem Wasser übergießen, 5 Min. quellen lassen und auflockern.',
      'Halloumi in Scheiben ohne Öl 2–3 Min. pro Seite goldbraun braten.',
      'Gurke und Tomate würfeln, Kichererbsen abspülen.',
      'Alles in einer Schüssel anrichten und mit Essig, Pfeffer und Minze würzen.'
    ] },
  { id: 'veg-tofu-chickpea-curry', name: 'Tofu-Kichererbsen-Curry mit Reis', meal: 'lunch',
    items: [{ foodId: 'tofu', g: 200 }, { foodId: 'chickpeas-can', g: 130 }, { foodId: 'coconut-milk', g: 50 }, { foodId: 'canned-tomatoes', g: 150 }, { foodId: 'spinach', g: 60 }, { foodId: 'rice-raw', g: 70 }],
    tags: ['highprotein', 'günstig', 'mealprep', 'vegan'],
    time: 30,
    steps: [
      'Reis in der doppelten Menge Salzwasser 12–15 Min. garen.',
      'Tofu würfeln und mit 1 EL Kokosmilch und Currypulver 5 Min. in einer beschichteten Pfanne anbraten.',
      'Tomaten, restliche Kokosmilch und abgespülte Kichererbsen zugeben und 10 Min. köcheln lassen.',
      'Spinat unterheben, zusammenfallen lassen, salzen und mit dem Reis servieren.'
    ] },
  { id: 'veg-edamame-noodles-peanut', name: 'Edamame-Nudeln mit Gemüse & Erdnusssoße', meal: 'lunch',
    items: [{ foodId: 'edamame-pasta-raw', g: 80 }, { foodId: 'veg-mix-frozen', g: 200 }, { foodId: 'peanut-butter', g: 15 }, { foodId: 'soy-sauce', g: 15 }],
    tags: ['highprotein', 'schnell', 'vegan'],
    time: 15,
    steps: [
      'Edamame-Nudeln nach Packung kochen (meist 4–6 Min.), etwas Kochwasser aufheben.',
      'Gemüse in einer beschichteten Pfanne mit einem Schluck Wasser 6–8 Min. garen.',
      'Erdnussbutter und Sojasoße mit etwas heißem Kochwasser glatt rühren.',
      'Alles vermengen und nach Geschmack mit Chili würzen.'
    ] },
  { id: 'veg-lentil-feta-salad', name: 'Linsensalat mit Feta, Paprika & Rucola', meal: 'lunch',
    items: [{ foodId: 'lentils-cooked', g: 250 }, { foodId: 'feta', g: 60 }, { foodId: 'bell-pepper', g: 100 }, { foodId: 'rocket', g: 30 }, { foodId: 'olive-oil', g: 10 }],
    tags: ['highprotein', 'schnell', 'günstig', 'mealprep', 'vegetarisch'],
    time: 10,
    steps: [
      'Linsen abspülen und abtropfen lassen (aus der Dose oder vorgekocht).',
      'Paprika würfeln, Rucola waschen.',
      'Mit Öl, Essig, Salz und Pfeffer mischen.',
      'Feta darüberbröseln. Hält gekühlt 2 Tage, Rucola dann frisch dazugeben.'
    ] },
  { id: 'veg-soy-burger-homemade', name: 'Veggie-Burger selbstgemacht (Soja-Patty & Käse)', meal: 'lunch',
    items: [{ foodId: 'vegan-patty', g: 113 }, { foodId: 'burger-bun', g: 75 }, { foodId: 'gouda-light', g: 25 }, { foodId: 'iceberg', g: 30 }, { foodId: 'tomato', g: 50 }, { foodId: 'ketchup', g: 15 }],
    tags: ['highprotein', 'schnell', 'vegetarisch'],
    time: 15,
    steps: [
      'Patty nach Packung in einer beschichteten Pfanne braten (meist 3–4 Min. pro Seite).',
      'Käse in der letzten Minute darauf schmelzen lassen.',
      'Brötchen toasten und mit Ketchup bestreichen.',
      'Mit Salat, Tomate und Patty belegen.'
    ] },
  { id: 'veg-soy-mince-pasta', name: 'Nudeln mit Soja-Hack-Bolognese', meal: 'lunch',
    items: [{ foodId: 'pasta-raw', g: 100 }, { foodId: 'vegan-mince', g: 125 }, { foodId: 'passata', g: 200 }, { foodId: 'onion', g: 40 }, { foodId: 'olive-oil', g: 5 }],
    tags: ['highprotein', 'schnell', 'vegan'],
    time: 25,
    steps: [
      'Nudeln nach Packung in Salzwasser kochen.',
      'Zwiebel würfeln und mit dem veganen Hack im Öl 5–6 Min. kräftig anbraten.',
      'Passierte Tomaten zugeben, mit Oregano, Salz und Pfeffer würzen und 10 Min. köcheln lassen.',
      'Mit den Nudeln mischen.'
    ] },
  { id: 'veg-palak-paneer-rice', name: 'Palak Paneer (Spinat & Paneer) mit Reis', meal: 'lunch',
    items: [{ foodId: 'paneer', g: 100 }, { foodId: 'spinach', g: 200 }, { foodId: 'cooking-cream-15', g: 50 }, { foodId: 'onion', g: 50 }, { foodId: 'rice-raw', g: 70 }],
    tags: ['highprotein', 'mealprep', 'vegetarisch'],
    time: 30,
    steps: [
      'Reis in der doppelten Menge Salzwasser 12–15 Min. garen.',
      'Paneer würfeln und in einer beschichteten Pfanne ohne Öl 4–5 Min. goldbraun braten, herausnehmen.',
      'Zwiebel würfeln und mit einem Schluck Wasser weich dünsten, Garam Masala zugeben.',
      'Spinat waschen, zugeben und zusammenfallen lassen, dann grob pürieren.',
      'Kochsahne und Paneer einrühren, 3 Min. köcheln lassen, salzen und mit dem Reis servieren.'
    ] },

  // Abend
  { id: 'veg-smoked-tofu-potatoes-quark', name: 'Räuchertofu-Bratkartoffeln mit Quark-Dip', meal: 'dinner',
    items: [{ foodId: 'potato-raw', g: 300 }, { foodId: 'tofu-smoked', g: 150 }, { foodId: 'magerquark', g: 150 }, { foodId: 'rapeseed-oil', g: 10 }],
    tags: ['highprotein', 'günstig', 'vegetarisch'],
    time: 35,
    steps: [
      'Kartoffeln in dünne Scheiben schneiden und im Öl mit Deckel 15 Min. bei mittlerer Hitze braten, ab und zu wenden.',
      'Räuchertofu würfeln, zugeben und ohne Deckel 8–10 Min. knusprig braten.',
      'Quark mit einem Schluck Wasser, Kräutern, Salz und Pfeffer verrühren.',
      'Kartoffeln würzen und mit dem Dip servieren.'
    ] },
  { id: 'veg-shakshuka-feta-bread', name: 'Shakshuka mit Feta & Vollkornbrot', meal: 'dinner',
    items: [{ foodId: 'egg', g: 110 }, { foodId: 'canned-tomatoes', g: 250 }, { foodId: 'bell-pepper', g: 100 }, { foodId: 'onion', g: 50 }, { foodId: 'olive-oil', g: 8 }, { foodId: 'feta', g: 40 }, { foodId: 'wholegrain-bread', g: 100 }],
    tags: ['highprotein', 'schnell', 'vegetarisch'],
    time: 25,
    steps: [
      'Zwiebel und Paprika würfeln und im Öl 5 Min. weich braten, mit Kreuzkümmel und Paprikapulver würzen.',
      'Tomaten zugeben, salzen und 8 Min. einkochen lassen.',
      'Mulden in die Soße drücken, Eier hineinschlagen und mit Deckel 6–8 Min. stocken lassen, bis auch das Eigelb fest wird.',
      'Feta darüberbröseln und mit dem Brot servieren.'
    ] },
  { id: 'veg-protein-wrap-cottage-beans', name: 'Protein-Wraps mit Hüttenkäse, Bohnen & Paprika', meal: 'dinner',
    items: [{ foodId: 'protein-wrap', g: 120 }, { foodId: 'cottage-cheese', g: 150 }, { foodId: 'black-beans-can', g: 100 }, { foodId: 'bell-pepper', g: 75 }],
    tags: ['highprotein', 'schnell', 'vegetarisch'],
    time: 10,
    steps: [
      'Bohnen abspülen und abtropfen lassen, Paprika in Streifen schneiden.',
      'Wraps in der Pfanne 20 Sek. pro Seite erwärmen.',
      'Mit Hüttenkäse bestreichen, Bohnen und Paprika darauf verteilen, mit Chili und Salz würzen.',
      'Fest einrollen.'
    ] },
  { id: 'veg-vegan-schnitzel-potatoes', name: 'Veganes Schnitzel mit Kartoffeln & grünen Bohnen', meal: 'dinner',
    items: [{ foodId: 'vegan-schnitzel', g: 150 }, { foodId: 'potato-boiled', g: 250 }, { foodId: 'green-beans', g: 150 }],
    tags: ['highprotein', 'schnell', 'vegan'],
    time: 20,
    steps: [
      'Bohnen putzen und mind. 10 Min. in Salzwasser garen (roh sind sie giftig).',
      'Schnitzel nach Packung in einer beschichteten Pfanne 3–4 Min. pro Seite braten.',
      'Gekochte Kartoffeln in der Pfanne oder Mikrowelle erwärmen; roh brauchen sie etwa 20 Min. in Salzwasser.',
      'Zusammen anrichten und würzen.'
    ] },
  { id: 'veg-seitan-stirfry-noodles', name: 'Seitan-Gemüse-Pfanne mit Reisnudeln', meal: 'dinner',
    items: [{ foodId: 'seitan', g: 150 }, { foodId: 'veg-mix-frozen', g: 250 }, { foodId: 'rice-noodles-raw', g: 70 }, { foodId: 'soy-sauce', g: 15 }, { foodId: 'rapeseed-oil', g: 10 }],
    tags: ['highprotein', 'schnell', 'vegan'],
    time: 20,
    steps: [
      'Reisnudeln nach Packung in heißem Wasser einweichen und abgießen.',
      'Seitan in Streifen schneiden und im Öl 4–5 Min. scharf anbraten.',
      'Gemüse zugeben und 6–8 Min. bei hoher Hitze mitbraten.',
      'Nudeln und Sojasoße unterheben und 1 Min. mitbraten.'
    ] },
  { id: 'veg-quinoa-tofu-edamame-bowl', name: 'Quinoa-Bowl mit Tofu & Edamame', meal: 'dinner',
    items: [{ foodId: 'quinoa-raw', g: 70 }, { foodId: 'tofu', g: 150 }, { foodId: 'edamame', g: 80 }, { foodId: 'carrot', g: 80 }, { foodId: 'soy-sauce', g: 10 }],
    tags: ['highprotein', 'mealprep', 'vegan'],
    time: 30,
    steps: [
      'Quinoa heiß abspülen und in der doppelten Menge Salzwasser 15 Min. garen, 5 Min. nachquellen lassen.',
      'Tofu würfeln und in einer beschichteten Pfanne 6–8 Min. knusprig braten, mit der Sojasoße ablöschen.',
      'Edamame 4–5 Min. in kochendem Wasser garen.',
      'Karotte raspeln und alles in einer Schüssel anrichten.'
    ] },

  // Snacks & Shakes
  { id: 'veg-mass-shake', name: 'Masse-Shake (Hafer, Banane, Erdnussbutter, Milch, Whey)', meal: 'snack',
    items: [{ foodId: 'oats', g: 80 }, { foodId: 'banana', g: 120 }, { foodId: 'peanut-butter', g: 30 }, { foodId: 'milk-15', g: 400 }, { foodId: 'whey-powder', g: 30 }],
    tags: ['highprotein', 'schnell', 'günstig', 'masse', 'vegetarisch'],
    time: 5,
    steps: [
      'Haferflocken und Milch zuerst in den Mixer geben und 2 Min. quellen lassen.',
      'Banane, Erdnussbutter und Whey zugeben.',
      '45–60 Sek. cremig mixen, bei Bedarf mit Wasser verdünnen.'
    ] },
  { id: 'veg-vegan-mass-shake', name: 'Veganer Masse-Shake (Hafer, Banane, Erdnussmus, Sojadrink, Erbsenprotein)', meal: 'snack',
    items: [{ foodId: 'oats', g: 80 }, { foodId: 'banana', g: 120 }, { foodId: 'peanut-butter', g: 30 }, { foodId: 'soy-drink', g: 400 }, { foodId: 'pea-protein-powder', g: 30 }],
    tags: ['highprotein', 'schnell', 'masse', 'vegan'],
    time: 5,
    steps: [
      'Haferflocken und Sojadrink zuerst in den Mixer geben und 2 Min. quellen lassen.',
      'Banane, Erdnussmus und Erbsenprotein zugeben.',
      '45–60 Sek. cremig mixen, bei Bedarf mit Wasser verdünnen.'
    ] },
  { id: 'veg-gainer-shake', name: 'Weight-Gainer-Shake mit Milch', meal: 'snack',
    items: [{ foodId: 'weight-gainer', g: 100 }, { foodId: 'milk-15', g: 400 }],
    tags: ['highprotein', 'schnell', 'masse', 'vegetarisch'],
    time: 3,
    steps: [
      'Milch in den Shaker füllen, dann das Gainer-Pulver zugeben.',
      '30 Sek. kräftig schütteln.',
      'Ist dir die Portion zu groß, trink sie auf zweimal.'
    ] },
  { id: 'veg-quark-chia-pudding', name: 'Quark-Chia-Pudding mit Himbeeren', meal: 'snack',
    items: [{ foodId: 'magerquark', g: 250 }, { foodId: 'chia', g: 15 }, { foodId: 'milk-15', g: 50 }, { foodId: 'raspberries', g: 100 }],
    tags: ['highprotein', 'günstig', 'mealprep', 'vegetarisch'],
    time: 5,
    steps: [
      'Chiasamen mit Milch und Quark gut verrühren.',
      'Nach 10 Min. noch einmal umrühren, damit nichts klumpt.',
      'Mind. 2 Std. oder über Nacht kühlen und mit den Himbeeren servieren.'
    ] },
  { id: 'veg-skyr-trail-mix', name: 'Skyr mit Studentenfutter', meal: 'snack',
    items: [{ foodId: 'skyr', g: 250 }, { foodId: 'trail-mix', g: 30 }],
    tags: ['highprotein', 'schnell', 'vegetarisch'],
    time: 2,
    steps: [
      'Skyr glatt rühren.',
      'Studentenfutter grob hacken und darüberstreuen.'
    ] },
  { id: 'veg-edamame-protein-bar', name: 'Edamame & veganer Proteinriegel', meal: 'snack',
    items: [{ foodId: 'edamame', g: 150 }, { foodId: 'protein-bar-vegan', g: 55 }],
    tags: ['highprotein', 'schnell', 'vegan'],
    time: 7,
    steps: [
      'Edamame gefroren in kochendes Wasser geben und 4–5 Min. garen, abgießen und salzen.',
      'Den Proteinriegel dazu oder danach essen.'
    ] },

  // ---------- Weitere vegetarische & vegane Ideen ----------
  // Frühstück
  { id: 'carrot-cake-porridge', name: 'Carrot-Cake-Porridge mit Walnüssen', meal: 'breakfast',
    items: [{ foodId: 'oats', g: 60 }, { foodId: 'milk-15', g: 250 }, { foodId: 'carrot', g: 60 }, { foodId: 'raisins', g: 15 }, { foodId: 'walnuts', g: 10 }, { foodId: 'whey-powder', g: 20 }],
    tags: ['highprotein', 'schnell', 'günstig'],
    time: 12,
    steps: [
      'Karotte fein raspeln.',
      'Mit Haferflocken, Rosinen und Milch aufkochen und 6–7 Min. bei kleiner Hitze quellen lassen.',
      'Vom Herd nehmen, 2 Min. abkühlen lassen, dann Whey und Zimt einrühren.',
      'Walnüsse hacken und darüberstreuen.'
    ] },
  { id: 'bircher-apple-hazelnut', name: 'Bircher Müsli mit Apfel & Haselnüssen', meal: 'breakfast',
    items: [{ foodId: 'oats', g: 50 }, { foodId: 'magerquark', g: 100 }, { foodId: 'yogurt-15', g: 150 }, { foodId: 'apple', g: 120 }, { foodId: 'hazelnuts', g: 15 }],
    tags: ['highprotein', 'schnell', 'günstig', 'mealprep'],
    time: 8,
    steps: [
      'Haferflocken mit Joghurt, Quark und einem Schluck Wasser verrühren.',
      'Abgedeckt über Nacht kühlen (mind. 1 Std.).',
      'Apfel grob reiben und unterheben.',
      'Haselnüsse hacken und darüberstreuen.'
    ] },
  { id: 'breakfast-burrito', name: 'Frühstücks-Wrap mit Rührei & schwarzen Bohnen', meal: 'breakfast',
    items: [{ foodId: 'wrap', g: 62 }, { foodId: 'egg', g: 110 }, { foodId: 'black-beans-can', g: 80 }, { foodId: 'tomato', g: 60 }, { foodId: 'grated-cheese', g: 20 }, { foodId: 'rapeseed-oil', g: 5 }],
    tags: ['highprotein', 'schnell', 'günstig'],
    time: 12,
    steps: [
      'Bohnen abspülen, Tomate würfeln.',
      'Eier verquirlen und im Öl 3–4 Min. unter Rühren ganz stocken lassen, Bohnen kurz mit erwärmen.',
      'Wrap in der Pfanne 20 Sek. pro Seite erwärmen.',
      'Mit Rührei, Bohnen, Tomate und Reibekäse füllen, mit Chili würzen und einrollen.'
    ] },
  { id: 'avocado-egg-bread', name: 'Avocado-Brot mit Ei', meal: 'breakfast',
    items: [{ foodId: 'wholegrain-bread', g: 100 }, { foodId: 'avocado', g: 70 }, { foodId: 'egg-boiled', g: 110 }, { foodId: 'lemon', g: 5 }],
    tags: ['schnell'],
    time: 12,
    steps: [
      'Eier 9–10 Min. hart kochen, abschrecken und in Scheiben schneiden.',
      'Avocado mit Zitronensaft, Salz und Pfeffer zerdrücken.',
      'Brot toasten, mit der Avocado bestreichen und mit Ei belegen.',
      'Nach Geschmack mit Chiliflocken bestreuen.'
    ] },
  { id: 'baked-oats-banana-choc', name: 'Baked Oats mit Banane & Schokolade', meal: 'breakfast',
    items: [{ foodId: 'oats', g: 60 }, { foodId: 'egg', g: 55 }, { foodId: 'banana', g: 100 }, { foodId: 'magerquark', g: 100 }, { foodId: 'milk-15', g: 80 }, { foodId: 'dark-chocolate', g: 10 }],
    tags: ['highprotein', 'günstig', 'mealprep'],
    time: 35,
    steps: [
      'Backofen auf 180 °C (Umluft 160 °C) vorheizen.',
      'Banane zerdrücken und mit Ei, Quark, Milch und Haferflocken verrühren, etwas Backpulver zugeben.',
      'In eine kleine Auflaufform füllen, Schokolade hacken und daraufgeben.',
      '25 Min. backen, bis die Mitte fest ist. Schmeckt auch kalt.'
    ] },
  { id: 'vegan-banana-pancakes', name: 'Vegane Bananen-Pancakes mit Erdnussbutter', meal: 'breakfast',
    items: [{ foodId: 'oats', g: 70 }, { foodId: 'banana', g: 120 }, { foodId: 'soy-drink', g: 150 }, { foodId: 'soy-protein-powder', g: 20 }, { foodId: 'peanut-butter', g: 15 }, { foodId: 'rapeseed-oil', g: 5 }],
    tags: ['highprotein', 'schnell', 'günstig'],
    time: 20,
    steps: [
      'Haferflocken, Banane, Sojadrink und Sojaprotein fein mixen, etwas Backpulver zugeben und 5 Min. quellen lassen.',
      'Öl in einer Pfanne erhitzen.',
      'Kleine Pancakes bei mittlerer Hitze 2–3 Min. pro Seite backen.',
      'Mit der Erdnussbutter servieren.'
    ] },
  { id: 'soy-yogurt-mango-hemp', name: 'Sojajoghurt-Bowl mit Mango & Hanfsamen', meal: 'breakfast',
    items: [{ foodId: 'soy-yogurt', g: 350 }, { foodId: 'mango', g: 100 }, { foodId: 'muesli', g: 50 }, { foodId: 'hemp-seeds', g: 20 }],
    tags: ['highprotein', 'schnell'],
    time: 5,
    steps: [
      'Mango schälen und würfeln.',
      'Sojajoghurt in eine Schüssel geben.',
      'Müsli, Mango und Hanfsamen darauf verteilen.'
    ] },
  { id: 'semolina-quark-cherries', name: 'Grießbrei mit Quark & Kirschen', meal: 'breakfast',
    items: [{ foodId: 'milk-15', g: 300 }, { foodId: 'semolina-raw', g: 40 }, { foodId: 'magerquark', g: 150 }, { foodId: 'cherries', g: 100 }],
    tags: ['highprotein', 'schnell', 'günstig'],
    time: 12,
    steps: [
      'Kirschen entsteinen.',
      'Milch mit einer Prise Salz aufkochen, Grieß unter Rühren einrieseln lassen.',
      'Bei kleiner Hitze 3–5 Min. rühren, bis der Brei dick wird.',
      '3 Min. abkühlen lassen, Quark und Zimt unterrühren und mit den Kirschen servieren.'
    ] },
  { id: 'toast-cottage-strawberry', name: 'Vollkorntoast mit Hüttenkäse, Erdbeeren & Honig', meal: 'breakfast',
    items: [{ foodId: 'toast-wholegrain', g: 84 }, { foodId: 'cottage-cheese-light', g: 200 }, { foodId: 'strawberries', g: 100 }, { foodId: 'honey', g: 10 }],
    tags: ['highprotein', 'schnell'],
    time: 7,
    steps: [
      'Toast rösten.',
      'Erdbeeren waschen und in Scheiben schneiden.',
      'Hüttenkäse auf dem Toast verteilen, Erdbeeren darauflegen und mit Honig beträufeln.'
    ] },
  { id: 'seed-roll-hummus-egg', name: 'Körnerbrötchen mit Hummus, Ei & Gurke', meal: 'breakfast',
    items: [{ foodId: 'broetchen-seeds', g: 70 }, { foodId: 'hummus', g: 40 }, { foodId: 'egg-boiled', g: 110 }, { foodId: 'cucumber', g: 60 }],
    tags: ['schnell'],
    time: 12,
    steps: [
      'Eier 9–10 Min. hart kochen, abschrecken und in Scheiben schneiden.',
      'Brötchen aufschneiden und mit Hummus bestreichen.',
      'Mit Gurkenscheiben und Ei belegen, salzen und pfeffern.'
    ] },
  { id: 'bagel-smoked-tofu', name: 'Bagel mit Frischkäse, Räuchertofu & Gurke', meal: 'breakfast',
    items: [{ foodId: 'bagel', g: 85 }, { foodId: 'cream-cheese-light', g: 40 }, { foodId: 'tofu-smoked', g: 100 }, { foodId: 'cucumber', g: 50 }, { foodId: 'rocket', g: 10 }],
    tags: ['highprotein', 'schnell'],
    time: 8,
    steps: [
      'Bagel aufschneiden und toasten.',
      'Räuchertofu in dünne Scheiben schneiden, nach Wunsch kurz in einer beschichteten Pfanne anbraten.',
      'Bagel mit Frischkäse bestreichen und mit Gurke, Rucola und Tofu belegen.',
      'Mit Dill und Pfeffer würzen.'
    ] },
  { id: 'blueberry-smoothie-bowl', name: 'Heidelbeer-Smoothie-Bowl mit Granola', meal: 'breakfast',
    items: [{ foodId: 'skyr', g: 250 }, { foodId: 'banana', g: 120 }, { foodId: 'blueberries', g: 100 }, { foodId: 'granola', g: 35 }],
    tags: ['highprotein', 'schnell'],
    time: 5,
    steps: [
      'Banane am Vorabend in Scheiben einfrieren, dann wird die Bowl schön dick (frisch geht auch).',
      'Mit Skyr und den meisten Heidelbeeren cremig mixen.',
      'In eine Schüssel füllen und mit Granola und den übrigen Heidelbeeren toppen.'
    ] },
  { id: 'egg-muffins-broccoli', name: 'Eier-Muffins mit Brokkoli & Feta', meal: 'breakfast',
    items: [{ foodId: 'egg', g: 165 }, { foodId: 'broccoli', g: 100 }, { foodId: 'bell-pepper', g: 50 }, { foodId: 'feta-light', g: 40 }, { foodId: 'wholegrain-bread', g: 50 }],
    tags: ['highprotein', 'günstig', 'mealprep'],
    time: 35,
    steps: [
      'Backofen auf 180 °C (Umluft 160 °C) vorheizen, Muffinform auslegen oder fetten.',
      'Brokkoli und Paprika klein schneiden, Brokkoli 3 Min. vorkochen und in die Form verteilen.',
      'Eier verquirlen, würzen, darübergießen und Feta daraufbröseln.',
      '20 Min. backen, bis das Ei ganz fest ist. Mit Brot essen; gekühlt 2–3 Tage haltbar.'
    ] },
  { id: 'herb-quark-bread-radish', name: 'Vollkornbrot mit Kräuterquark, Radieschen & Ei', meal: 'breakfast',
    items: [{ foodId: 'wholegrain-bread', g: 100 }, { foodId: 'kraeuterquark', g: 100 }, { foodId: 'radish', g: 60 }, { foodId: 'egg-boiled', g: 55 }],
    tags: ['schnell', 'günstig'],
    time: 12,
    steps: [
      'Ei 9–10 Min. hart kochen, abschrecken und in Scheiben schneiden.',
      'Brot dick mit Kräuterquark bestreichen.',
      'Radieschen in Scheiben schneiden und mit dem Ei darauflegen, pfeffern.'
    ] },
  { id: 'menemen-flatbread', name: 'Menemen (türkisches Tomaten-Rührei) mit Fladenbrot', meal: 'breakfast',
    items: [{ foodId: 'egg', g: 165 }, { foodId: 'tomato', g: 200 }, { foodId: 'bell-pepper', g: 100 }, { foodId: 'onion', g: 40 }, { foodId: 'olive-oil', g: 5 }, { foodId: 'flatbread', g: 80 }],
    tags: ['highprotein', 'schnell', 'günstig'],
    time: 18,
    steps: [
      'Zwiebel und Paprika fein würfeln und im Öl 5 Min. weich braten.',
      'Tomaten würfeln, zugeben, mit Paprikapulver und Salz würzen und 5 Min. einkochen lassen.',
      'Eier verquirlen, dazugießen und 3–4 Min. langsam rühren, bis sie gestockt sind.',
      'Mit warmem Fladenbrot servieren.'
    ] },
  { id: 'vegan-choc-overnight-oats', name: 'Vegane Schoko-Overnight-Oats mit Banane', meal: 'breakfast',
    items: [{ foodId: 'oats', g: 60 }, { foodId: 'soy-drink', g: 300 }, { foodId: 'pea-protein-powder', g: 25 }, { foodId: 'chia', g: 10 }, { foodId: 'cocoa-powder', g: 8 }, { foodId: 'banana', g: 80 }],
    tags: ['highprotein', 'schnell', 'günstig', 'mealprep'],
    time: 5,
    steps: [
      'Haferflocken, Erbsenprotein, Chiasamen und Kakao mischen.',
      'Sojadrink dazugießen und gründlich verrühren, nach 10 Min. noch einmal umrühren.',
      'Über Nacht kühlen (mind. 4 Std.).',
      'Mit Bananenscheiben servieren.'
    ] },
  { id: 'millet-apple-almond', name: 'Hirsebrei mit Apfel, Quark & Mandeln', meal: 'breakfast',
    items: [{ foodId: 'millet-raw', g: 55 }, { foodId: 'milk-15', g: 250 }, { foodId: 'apple', g: 120 }, { foodId: 'magerquark', g: 150 }, { foodId: 'almonds', g: 15 }],
    tags: ['highprotein', 'günstig'],
    time: 25,
    steps: [
      'Hirse in einem Sieb heiß abspülen, damit sie nicht bitter schmeckt.',
      'Mit der Milch aufkochen, 10 Min. bei kleiner Hitze köcheln und 5 Min. quellen lassen.',
      'Apfel würfeln und die letzten 5 Min. mitgaren.',
      'Quark und Zimt unterrühren, Mandeln hacken und darüberstreuen.'
    ] },
  { id: 'french-toast-skyr', name: 'Protein-French-Toast mit Skyr & Himbeeren', meal: 'breakfast',
    items: [{ foodId: 'toast-wholegrain', g: 84 }, { foodId: 'egg', g: 110 }, { foodId: 'milk-15', g: 60 }, { foodId: 'butter', g: 5 }, { foodId: 'skyr', g: 150 }, { foodId: 'raspberries', g: 80 }],
    tags: ['highprotein', 'schnell'],
    time: 15,
    steps: [
      'Eier mit Milch und Zimt verquirlen.',
      'Toast darin von beiden Seiten einweichen, bis die Flüssigkeit aufgesogen ist.',
      'Butter in der Pfanne schmelzen und den Toast bei mittlerer Hitze 3–4 Min. pro Seite goldbraun und durch braten.',
      'Mit Skyr und Himbeeren servieren.'
    ] },

  // Mittag
  { id: 'red-lentil-soup-flatbread', name: 'Rote-Linsen-Suppe mit Fladenbrot', meal: 'lunch',
    items: [{ foodId: 'lentils-red-raw', g: 80 }, { foodId: 'carrot', g: 80 }, { foodId: 'onion', g: 40 }, { foodId: 'tomato-paste', g: 15 }, { foodId: 'olive-oil', g: 5 }, { foodId: 'lemon', g: 10 }, { foodId: 'yogurt-15', g: 50 }, { foodId: 'flatbread', g: 80 }],
    tags: ['highprotein', 'günstig', 'mealprep'],
    time: 30,
    steps: [
      'Zwiebel und Karotte würfeln und im Öl 4 Min. anbraten, Tomatenmark kurz mitrösten.',
      'Linsen abspülen, mit etwa 500 ml Wasser zugeben, mit Kreuzkümmel und Paprikapulver würzen.',
      '15 Min. köcheln lassen, bis die Linsen weich sind, dann pürieren.',
      'Mit Zitronensaft und Salz abschmecken, einen Klecks Joghurt daraufgeben und mit Fladenbrot servieren.'
    ] },
  { id: 'soy-burrito-bowl', name: 'Vegane Burrito-Bowl mit Sojahack & Avocado', meal: 'lunch',
    items: [{ foodId: 'soy-granules', g: 40 }, { foodId: 'rice-raw', g: 65 }, { foodId: 'black-beans-can', g: 100 }, { foodId: 'corn-can', g: 50 }, { foodId: 'tomato', g: 80 }, { foodId: 'avocado', g: 50 }, { foodId: 'rapeseed-oil', g: 5 }],
    tags: ['highprotein', 'günstig', 'mealprep'],
    time: 25,
    steps: [
      'Reis in der doppelten Menge Salzwasser 12–15 Min. garen.',
      'Sojagranulat 5–10 Min. in heißer Brühe einweichen und gut ausdrücken.',
      'Im Öl 5 Min. kräftig anbraten, mit Paprikapulver, Kreuzkümmel und Chili würzen.',
      'Bohnen und Mais abspülen und kurz mit erwärmen.',
      'Mit Tomate und Avocado auf dem Reis anrichten.'
    ] },
  { id: 'greek-pasta-salad', name: 'Griechischer Nudelsalat mit Feta & Kichererbsen', meal: 'lunch',
    items: [{ foodId: 'pasta-raw', g: 70 }, { foodId: 'chickpeas-can', g: 120 }, { foodId: 'feta-light', g: 80 }, { foodId: 'cucumber', g: 100 }, { foodId: 'tomato', g: 100 }, { foodId: 'olives', g: 20 }, { foodId: 'olive-oil', g: 5 }],
    tags: ['highprotein', 'schnell', 'günstig', 'mealprep'],
    time: 20,
    steps: [
      'Nudeln nach Packung in Salzwasser kochen und kalt abspülen.',
      'Kichererbsen abspülen, Gurke und Tomate würfeln, Oliven halbieren.',
      'Alles mit Öl, Essig, Oregano und Pfeffer mischen.',
      'Feta darüberbröseln. Hält gekühlt 2–3 Tage.'
    ] },
  { id: 'falafel-protein-wrap', name: 'Falafel-Wraps mit Hummus & Skyr-Dip', meal: 'lunch',
    items: [{ foodId: 'protein-wrap', g: 120 }, { foodId: 'falafel', g: 100 }, { foodId: 'hummus', g: 30 }, { foodId: 'skyr', g: 80 }, { foodId: 'iceberg', g: 40 }, { foodId: 'tomato', g: 60 }],
    tags: ['highprotein', 'schnell'],
    time: 15,
    steps: [
      'Falafel im Backofen nach Packung oder in der Pfanne rundum heiß aufwärmen.',
      'Skyr mit Salz, Kreuzkümmel und Kräutern verrühren.',
      'Wraps in der Pfanne 20 Sek. pro Seite erwärmen und mit Hummus bestreichen.',
      'Mit Salat, Tomate, Falafel und Dip füllen und einrollen.'
    ] },
  { id: 'egg-fried-rice-tofu', name: 'Gebratener Reis mit Ei, Erbsen & Räuchertofu', meal: 'lunch',
    items: [{ foodId: 'rice-cooked', g: 250 }, { foodId: 'egg', g: 110 }, { foodId: 'tofu-smoked', g: 80 }, { foodId: 'peas-frozen', g: 80 }, { foodId: 'carrot', g: 50 }, { foodId: 'soy-sauce', g: 12 }, { foodId: 'rapeseed-oil', g: 8 }],
    tags: ['highprotein', 'schnell', 'günstig'],
    time: 15,
    steps: [
      'Am besten gekühlten Reis vom Vortag nehmen. Räuchertofu und Karotte klein würfeln.',
      'Beides im Öl 4 Min. bei hoher Hitze anbraten, Erbsen zugeben und 3 Min. mitbraten.',
      'Alles zur Seite schieben, Eier verquirlen und in der freien Fläche ganz stocken lassen.',
      'Reis und Sojasoße unterheben und 3–4 Min. braten, bis alles richtig heiß ist.'
    ] },
  { id: 'chickpea-sweet-potato-curry', name: 'Kichererbsen-Süßkartoffel-Curry mit Spinat', meal: 'lunch',
    items: [{ foodId: 'chickpeas-can', g: 200 }, { foodId: 'sweet-potato-raw', g: 200 }, { foodId: 'canned-tomatoes', g: 150 }, { foodId: 'coconut-milk', g: 60 }, { foodId: 'spinach', g: 80 }, { foodId: 'onion', g: 40 }],
    tags: ['günstig', 'mealprep'],
    time: 30,
    steps: [
      'Zwiebel würfeln und mit 1 EL Kokosmilch glasig dünsten, Currypulver kurz mitrösten.',
      'Süßkartoffel schälen, klein würfeln und mit Tomaten und etwa 100 ml Wasser zugeben.',
      'Mit Deckel 15 Min. köcheln lassen, bis die Süßkartoffel weich ist.',
      'Abgespülte Kichererbsen und restliche Kokosmilch 5 Min. mitgaren, Spinat unterheben und salzen.'
    ] },
  { id: 'bulgur-salad-halloumi', name: 'Bulgur-Salat (Kısır) mit Halloumi light', meal: 'lunch',
    items: [{ foodId: 'bulgur-raw', g: 70 }, { foodId: 'halloumi-light', g: 90 }, { foodId: 'tomato', g: 100 }, { foodId: 'cucumber', g: 100 }, { foodId: 'tomato-paste', g: 15 }, { foodId: 'lemon', g: 10 }, { foodId: 'olive-oil', g: 5 }],
    tags: ['highprotein', 'mealprep'],
    time: 25,
    steps: [
      'Bulgur mit der doppelten Menge kochendem Salzwasser übergießen und mit Deckel 15 Min. quellen lassen.',
      'Tomatenmark, Öl, Zitronensaft und Paprikapulver unterrühren.',
      'Gurke und Tomate fein würfeln und mit Petersilie untermischen.',
      'Halloumi in Scheiben ohne Öl 2–3 Min. pro Seite goldbraun braten und darauflegen.'
    ] },
  { id: 'gnocchi-spinach-cottage', name: 'Gnocchi-Pfanne mit Spinat, Tomaten & Hüttenkäse', meal: 'lunch',
    items: [{ foodId: 'gnocchi', g: 250 }, { foodId: 'spinach', g: 100 }, { foodId: 'tomato', g: 150 }, { foodId: 'cottage-cheese', g: 150 }, { foodId: 'olive-oil', g: 5 }, { foodId: 'garlic', g: 4 }],
    tags: ['highprotein', 'schnell', 'günstig'],
    time: 15,
    steps: [
      'Gnocchi im Öl 6–8 Min. goldbraun braten.',
      'Knoblauch hacken, Tomaten halbieren und 3 Min. mitbraten.',
      'Spinat waschen, zugeben und zusammenfallen lassen.',
      'Pfanne vom Herd nehmen, Hüttenkäse unterheben und mit Pfeffer und Muskat würzen.'
    ] },
  { id: 'potato-lentil-salad', name: 'Kartoffel-Linsen-Salat mit Räuchertofu', meal: 'lunch',
    items: [{ foodId: 'potato-boiled', g: 250 }, { foodId: 'lentils-cooked', g: 150 }, { foodId: 'tofu-smoked', g: 100 }, { foodId: 'onion', g: 30 }, { foodId: 'mustard', g: 10 }, { foodId: 'rapeseed-oil', g: 8 }],
    tags: ['highprotein', 'schnell', 'günstig', 'mealprep'],
    time: 20,
    steps: [
      'Gekochte Kartoffeln in Scheiben schneiden, Linsen abspülen.',
      'Räuchertofu würfeln und in einer beschichteten Pfanne 5 Min. knusprig braten.',
      'Zwiebel fein würfeln und mit Senf, Öl, Essig, Salz und einem Schluck heißem Wasser zu einem Dressing rühren.',
      'Alles mischen und 5 Min. ziehen lassen. Hält gekühlt 2–3 Tage.'
    ] },
  { id: 'rice-noodle-salad-edamame', name: 'Asia-Nudelsalat mit Edamame & Erdnussdressing', meal: 'lunch',
    items: [{ foodId: 'rice-noodles-raw', g: 65 }, { foodId: 'edamame', g: 150 }, { foodId: 'carrot', g: 80 }, { foodId: 'cucumber', g: 80 }, { foodId: 'peanut-butter', g: 20 }, { foodId: 'soy-sauce', g: 12 }, { foodId: 'lemon', g: 10 }],
    tags: ['highprotein', 'schnell', 'mealprep'],
    time: 15,
    steps: [
      'Reisnudeln nach Packung in heißem Wasser garen und kalt abspülen.',
      'Edamame 4–5 Min. in kochendem Wasser garen.',
      'Karotte raspeln, Gurke in Stifte schneiden.',
      'Erdnussbutter, Sojasoße und Zitronensaft mit etwas heißem Wasser glatt rühren und alles vermengen.'
    ] },
  { id: 'paneer-cauliflower-curry', name: 'Paneer-Curry mit Blumenkohl & Erbsen', meal: 'lunch',
    items: [{ foodId: 'paneer', g: 90 }, { foodId: 'cauliflower', g: 200 }, { foodId: 'peas-frozen', g: 100 }, { foodId: 'canned-tomatoes', g: 150 }, { foodId: 'onion', g: 40 }, { foodId: 'rice-raw', g: 55 }],
    tags: ['highprotein', 'mealprep'],
    time: 30,
    steps: [
      'Reis in der doppelten Menge Salzwasser 12–15 Min. garen.',
      'Paneer würfeln und in einer beschichteten Pfanne ohne Öl 4–5 Min. goldbraun braten, herausnehmen.',
      'Zwiebel würfeln, mit Currypulver kurz andünsten, Blumenkohl in kleinen Röschen, Tomaten und etwa 100 ml Wasser zugeben.',
      'Mit Deckel 12 Min. garen, dann Erbsen und Paneer 4 Min. mitköcheln lassen und salzen.'
    ] },
  { id: 'chickpea-pasta-ricotta', name: 'Kichererbsennudeln mit Zucchini & Zitronen-Ricotta', meal: 'lunch',
    items: [{ foodId: 'chickpea-pasta-raw', g: 90 }, { foodId: 'zucchini', g: 200 }, { foodId: 'ricotta', g: 80 }, { foodId: 'lemon', g: 15 }, { foodId: 'olive-oil', g: 5 }, { foodId: 'garlic', g: 4 }],
    tags: ['highprotein', 'schnell'],
    time: 18,
    steps: [
      'Nudeln nach Packung in Salzwasser kochen, etwas Kochwasser aufheben.',
      'Zucchini in dünne Scheiben schneiden und im Öl 6 Min. goldbraun braten, Knoblauch hacken und kurz mitbraten.',
      'Ricotta mit Zitronensaft und einem Schluck Kochwasser cremig rühren.',
      'Alles mischen und kräftig pfeffern.'
    ] },
  { id: 'beet-quinoa-feta-salad', name: 'Rote-Bete-Quinoa-Salat mit Feta & Walnüssen', meal: 'lunch',
    items: [{ foodId: 'quinoa-raw', g: 65 }, { foodId: 'red-beet', g: 150 }, { foodId: 'feta-light', g: 90 }, { foodId: 'rocket', g: 40 }, { foodId: 'walnuts', g: 10 }, { foodId: 'olive-oil', g: 5 }],
    tags: ['highprotein', 'mealprep'],
    time: 25,
    steps: [
      'Quinoa heiß abspülen und in der doppelten Menge Salzwasser 15 Min. garen, 5 Min. nachquellen lassen.',
      'Rote Bete würfeln (färbt stark ab).',
      'Quinoa mit Roter Bete, Öl, Essig, Salz und Pfeffer mischen.',
      'Rucola, zerbröselten Feta und gehackte Walnüsse daraufgeben.'
    ] },
  { id: 'seitan-doner-homemade', name: 'Seitan-Döner selbstgemacht', meal: 'lunch',
    items: [{ foodId: 'seitan-gyros', g: 130 }, { foodId: 'flatbread', g: 100 }, { foodId: 'yogurt-15', g: 80 }, { foodId: 'iceberg', g: 40 }, { foodId: 'tomato', g: 60 }, { foodId: 'onion', g: 20 }, { foodId: 'garlic', g: 2 }],
    tags: ['highprotein', 'schnell'],
    time: 15,
    steps: [
      'Seitan-Gyros in einer beschichteten Pfanne 5–6 Min. knusprig braten.',
      'Knoblauch fein reiben und mit Joghurt, Salz und Kräutern verrühren.',
      'Fladenbrot im Ofen oder auf dem Toaster kurz aufbacken und aufschneiden.',
      'Mit Soße, Salat, Tomate, Zwiebelringen und Seitan füllen.'
    ] },
  { id: 'roast-veg-white-beans', name: 'Ofengemüse mit weißen Bohnen & Quark-Dip', meal: 'lunch',
    items: [{ foodId: 'white-beans-can', g: 200 }, { foodId: 'bell-pepper', g: 150 }, { foodId: 'zucchini', g: 150 }, { foodId: 'carrot', g: 100 }, { foodId: 'olive-oil', g: 10 }, { foodId: 'magerquark', g: 150 }],
    tags: ['highprotein', 'günstig', 'mealprep'],
    time: 40,
    steps: [
      'Backofen auf 200 °C (Umluft 180 °C) vorheizen.',
      'Paprika, Zucchini und Karotte in Stücke schneiden, mit Öl, Rosmarin, Salz und Pfeffer mischen und 20 Min. backen.',
      'Bohnen abspülen, unterheben und weitere 8–10 Min. backen.',
      'Quark mit einem Schluck Wasser und Kräutern verrühren und dazu servieren.'
    ] },
  { id: 'teriyaki-tofu-bowl', name: 'Teriyaki-Tofu-Bowl mit Gurkensalat', meal: 'lunch',
    items: [{ foodId: 'tofu-marinated', g: 175 }, { foodId: 'rice-raw', g: 70 }, { foodId: 'cucumber', g: 150 }, { foodId: 'edamame', g: 50 }, { foodId: 'sesame', g: 5 }],
    tags: ['highprotein', 'schnell'],
    time: 20,
    steps: [
      'Reis in der doppelten Menge Salzwasser 12–15 Min. garen.',
      'Gurke in dünne Scheiben schneiden und mit Essig und Salz marinieren.',
      'Tofu würfeln und in einer beschichteten Pfanne 5–6 Min. knusprig braten.',
      'Edamame 4–5 Min. in kochendem Wasser garen, alles anrichten und mit Sesam bestreuen.'
    ] },
  { id: 'lentils-spaetzle-sausage', name: 'Linsen mit Spätzle & veganer Bratwurst', meal: 'lunch',
    items: [{ foodId: 'lentils-cooked', g: 200 }, { foodId: 'spaetzle-cooked', g: 180 }, { foodId: 'vegan-sausage', g: 75 }, { foodId: 'carrot', g: 60 }, { foodId: 'leek', g: 60 }, { foodId: 'tomato-paste', g: 10 }, { foodId: 'rapeseed-oil', g: 5 }],
    tags: ['highprotein', 'günstig'],
    time: 25,
    steps: [
      'Karotte und Lauch fein würfeln und im Öl 5 Min. anbraten, Tomatenmark kurz mitrösten.',
      'Linsen und etwa 100 ml Wasser zugeben und 8 Min. köcheln lassen.',
      'Mit Essig, Salz und Pfeffer süß-säuerlich abschmecken.',
      'Bratwurst nach Packung braten, Spätzle erwärmen und alles anrichten.'
    ] },
  { id: 'veggie-caesar-salad', name: 'Caesar-Salat mit veganen Nuggets', meal: 'lunch',
    items: [{ foodId: 'vegan-nuggets', g: 150 }, { foodId: 'lettuce', g: 150 }, { foodId: 'cucumber', g: 80 }, { foodId: 'yogurt-dressing', g: 30 }, { foodId: 'hard-cheese-veg', g: 15 }, { foodId: 'baguette', g: 40 }],
    tags: ['highprotein', 'schnell'],
    time: 20,
    steps: [
      'Nuggets nach Packung im Backofen oder in der Pfanne knusprig garen.',
      'Baguette würfeln und ohne Fett in der Pfanne zu Croutons rösten.',
      'Salat waschen und zerpflücken, Gurke in Scheiben schneiden, mit dem Dressing mischen.',
      'Nuggets und Croutons daraufgeben und den Hartkäse darüberhobeln.'
    ] },
  { id: 'tofu-pho', name: 'Reisnudelsuppe mit Tofu & Pilzen (Pho-Art)', meal: 'lunch',
    items: [{ foodId: 'rice-noodles-raw', g: 65 }, { foodId: 'tofu', g: 200 }, { foodId: 'veg-broth', g: 300 }, { foodId: 'mushrooms', g: 80 }, { foodId: 'carrot', g: 50 }, { foodId: 'spring-onion', g: 20 }, { foodId: 'ginger', g: 5 }, { foodId: 'soy-sauce', g: 5 }],
    tags: ['highprotein', 'schnell', 'günstig'],
    time: 20,
    steps: [
      'Ingwer in Scheiben schneiden und mit Brühe und etwa 200 ml Wasser 5 Min. köcheln lassen.',
      'Champignons und Karotte in dünne Scheiben schneiden, Tofu würfeln und alles 6 Min. in der Brühe garen.',
      'Reisnudeln nach Packung einweichen und in eine Schüssel geben.',
      'Mit der heißen Suppe übergießen, mit Sojasoße abschmecken und mit Frühlingszwiebel bestreuen.'
    ] },
  { id: 'protein-mac-cheese', name: 'Protein-Mac-and-Cheese mit Brokkoli', meal: 'lunch',
    items: [{ foodId: 'pasta-raw', g: 80 }, { foodId: 'broccoli', g: 200 }, { foodId: 'cottage-cheese', g: 150 }, { foodId: 'grated-cheese', g: 25 }, { foodId: 'milk-15', g: 50 }],
    tags: ['highprotein', 'schnell', 'günstig'],
    time: 20,
    steps: [
      'Nudeln nach Packung in Salzwasser kochen, Brokkoli in Röschen die letzten 5 Min. mitkochen.',
      'Hüttenkäse mit der Milch glatt pürieren.',
      'In einem Topf bei kleiner Hitze erwärmen und den Reibekäse darin schmelzen lassen, nicht kochen.',
      'Mit Paprikapulver und Pfeffer würzen und Nudeln und Brokkoli unterheben.'
    ] },
  { id: 'spanish-tortilla-salad', name: 'Spanische Tortilla mit Blattsalat', meal: 'lunch',
    items: [{ foodId: 'potato-raw', g: 250 }, { foodId: 'egg', g: 165 }, { foodId: 'onion', g: 60 }, { foodId: 'olive-oil', g: 8 }, { foodId: 'lettuce', g: 80 }],
    tags: ['highprotein', 'günstig', 'mealprep'],
    time: 35,
    steps: [
      'Kartoffeln und Zwiebel in dünne Scheiben schneiden und im Öl mit Deckel 15 Min. weich braten, nicht bräunen.',
      'Eier verquirlen, salzen und die Kartoffeln untermischen.',
      'Zurück in die Pfanne geben und bei kleiner Hitze 6–8 Min. stocken lassen.',
      'Mit einem Teller wenden und 3–4 Min. fertig garen, bis die Mitte fest ist.',
      'Mit dem Salat servieren, etwas Essig darübergeben.'
    ] },
  { id: 'buckwheat-mushroom-egg', name: 'Buchweizen-Pfanne mit Pilzen, Lauch & Ei', meal: 'lunch',
    items: [{ foodId: 'buckwheat-raw', g: 65 }, { foodId: 'mushrooms', g: 200 }, { foodId: 'leek', g: 80 }, { foodId: 'egg', g: 110 }, { foodId: 'rapeseed-oil', g: 8 }, { foodId: 'soy-sauce', g: 8 }],
    tags: ['highprotein', 'günstig'],
    time: 25,
    steps: [
      'Buchweizen heiß abspülen und in der doppelten Menge Salzwasser 12–15 Min. garen.',
      'Champignons und Lauch in Scheiben schneiden und in der Hälfte des Öls 7 Min. kräftig braten.',
      'Buchweizen und Sojasoße unterheben.',
      'Eier im restlichen Öl als Spiegeleier braten, bis das Eiweiß fest ist, und darauflegen.'
    ] },
  { id: 'pea-soup-smoked-tofu', name: 'Erbsensuppe mit Räuchertofu', meal: 'lunch',
    items: [{ foodId: 'peas-frozen', g: 300 }, { foodId: 'potato-raw', g: 150 }, { foodId: 'onion', g: 40 }, { foodId: 'tofu-smoked', g: 100 }, { foodId: 'rapeseed-oil', g: 5 }],
    tags: ['highprotein', 'günstig', 'mealprep'],
    time: 25,
    steps: [
      'Zwiebel und Kartoffel klein würfeln und in der Hälfte des Öls 3 Min. anbraten.',
      'Etwa 400 ml Wasser oder Brühe zugeben und 10 Min. kochen, Erbsen zugeben und weitere 5 Min. kochen.',
      'Suppe pürieren, mit Salz, Pfeffer und Minze abschmecken.',
      'Räuchertofu würfeln, im restlichen Öl 5 Min. knusprig braten und daraufgeben.'
    ] },
  { id: 'beluga-lentils-carrot-mash', name: 'Belugalinsen mit Karotten-Kartoffel-Stampf', meal: 'lunch',
    items: [{ foodId: 'lentils-beluga-raw', g: 80 }, { foodId: 'potato-raw', g: 200 }, { foodId: 'carrot', g: 150 }, { foodId: 'leek', g: 60 }, { foodId: 'rapeseed-oil', g: 8 }, { foodId: 'mustard', g: 10 }, { foodId: 'soy-drink', g: 50 }],
    tags: ['highprotein', 'günstig', 'mealprep'],
    time: 35,
    steps: [
      'Belugalinsen abspülen und in der dreifachen Menge Wasser 25 Min. weich kochen, erst danach salzen.',
      'Kartoffeln und Karotten schälen, würfeln und 15–18 Min. in Salzwasser weich kochen.',
      'Lauch in Ringe schneiden und im Öl 5 Min. braten, Linsen, Senf und einen Schuss Essig unterrühren.',
      'Gemüse abgießen, mit dem Sojadrink stampfen, mit Muskat würzen und mit den Linsen servieren.'
    ] },

  // Abend
  { id: 'baked-feta-pasta', name: 'Ofen-Feta-Pasta mit Tomaten', meal: 'dinner',
    items: [{ foodId: 'pasta-raw', g: 85 }, { foodId: 'feta-light', g: 100 }, { foodId: 'tomato', g: 250 }, { foodId: 'garlic', g: 4 }, { foodId: 'olive-oil', g: 8 }],
    tags: ['highprotein', 'günstig'],
    time: 35,
    steps: [
      'Backofen auf 200 °C (Umluft 180 °C) vorheizen.',
      'Tomaten mit Öl, gehacktem Knoblauch, Oregano und Pfeffer in eine Form geben, Feta in die Mitte setzen.',
      '25 Min. backen, bis die Tomaten platzen.',
      'Nudeln nach Packung kochen, etwas Kochwasser aufheben.',
      'Feta und Tomaten zerdrücken, mit Nudeln und einem Schluck Kochwasser cremig mischen.'
    ] },
  { id: 'stuffed-peppers-soy', name: 'Gefüllte Paprika mit Sojahack & Reis', meal: 'dinner',
    items: [{ foodId: 'bell-pepper', g: 300 }, { foodId: 'soy-granules', g: 35 }, { foodId: 'rice-raw', g: 45 }, { foodId: 'passata', g: 200 }, { foodId: 'onion', g: 40 }, { foodId: 'grated-cheese', g: 30 }, { foodId: 'rapeseed-oil', g: 5 }],
    tags: ['highprotein', 'günstig', 'mealprep'],
    time: 55,
    steps: [
      'Backofen auf 200 °C (Umluft 180 °C) vorheizen, Reis in der doppelten Menge Salzwasser 12 Min. garen.',
      'Sojagranulat 5–10 Min. in heißer Brühe einweichen, ausdrücken und mit gewürfelter Zwiebel im Öl 5 Min. anbraten.',
      'Reis und ein Drittel der passierten Tomaten untermischen, kräftig würzen.',
      'Paprika halbieren, entkernen, füllen und auf den restlichen Tomaten in eine Form setzen.',
      'Reibekäse daraufgeben und 30 Min. backen.'
    ] },
  { id: 'lentil-spinach-lasagne', name: 'Linsen-Spinat-Lasagne mit Ricotta', meal: 'dinner',
    items: [{ foodId: 'lasagne-sheets-raw', g: 60 }, { foodId: 'lentils-red-raw', g: 45 }, { foodId: 'passata', g: 300 }, { foodId: 'spinach', g: 120 }, { foodId: 'ricotta', g: 80 }, { foodId: 'grated-cheese', g: 30 }],
    tags: ['highprotein', 'günstig', 'mealprep'],
    time: 65,
    steps: [
      'Linsen abspülen und mit passierten Tomaten und etwa 150 ml Wasser 12 Min. köcheln lassen, mit Oregano und Salz würzen.',
      'Spinat zusammenfallen lassen, ausdrücken und mit Ricotta, Muskat und Pfeffer verrühren.',
      'Backofen auf 190 °C (Umluft 170 °C) vorheizen.',
      'Soße, Lasagneplatten und Spinat-Ricotta abwechselnd in eine kleine Form schichten, mit Soße abschließen.',
      'Reibekäse darüberstreuen, 35 Min. backen und 5 Min. ruhen lassen.'
    ] },
  { id: 'tofu-stroganoff', name: 'Tofu-Stroganoff mit Champignons', meal: 'dinner',
    items: [{ foodId: 'tofu-firm', g: 180 }, { foodId: 'mushrooms', g: 200 }, { foodId: 'onion', g: 50 }, { foodId: 'pasta-raw', g: 70 }, { foodId: 'sour-cream', g: 50 }, { foodId: 'mustard', g: 8 }, { foodId: 'rapeseed-oil', g: 5 }],
    tags: ['highprotein', 'günstig'],
    time: 25,
    steps: [
      'Nudeln nach Packung in Salzwasser kochen.',
      'Tofu in Streifen schneiden und im Öl 6 Min. goldbraun braten, herausnehmen.',
      'Zwiebel und Champignons in Scheiben schneiden und 7 Min. kräftig braten.',
      'Senf und einen Schluck Nudelwasser einrühren, vom Herd nehmen, Saure Sahne unterrühren.',
      'Tofu zugeben, mit Paprikapulver und Pfeffer würzen und über die Nudeln geben.'
    ] },
  { id: 'eggplant-chickpea-stew', name: 'Auberginen-Kichererbsen-Eintopf mit Couscous', meal: 'dinner',
    items: [{ foodId: 'eggplant', g: 250 }, { foodId: 'chickpeas-can', g: 180 }, { foodId: 'canned-tomatoes', g: 200 }, { foodId: 'onion', g: 50 }, { foodId: 'olive-oil', g: 10 }, { foodId: 'couscous-raw', g: 45 }],
    tags: ['günstig', 'mealprep'],
    time: 35,
    steps: [
      'Aubergine und Zwiebel würfeln und im Öl 8 Min. kräftig anbraten.',
      'Tomaten und etwa 100 ml Wasser zugeben, mit Kreuzkümmel, Zimt und Paprikapulver würzen.',
      'Mit Deckel 15 Min. köcheln lassen, bis die Aubergine ganz weich ist, Kichererbsen die letzten 5 Min. mitgaren.',
      'Couscous mit der gleichen Menge kochendem Wasser übergießen, 5 Min. quellen lassen und dazu servieren.'
    ] },
  { id: 'pumpkin-lentil-curry', name: 'Kürbis-Linsen-Curry', meal: 'dinner',
    items: [{ foodId: 'pumpkin', g: 250 }, { foodId: 'lentils-red-raw', g: 80 }, { foodId: 'coconut-milk', g: 60 }, { foodId: 'spinach', g: 60 }, { foodId: 'onion', g: 50 }, { foodId: 'ginger', g: 5 }, { foodId: 'rice-raw', g: 35 }],
    tags: ['günstig', 'mealprep'],
    time: 30,
    steps: [
      'Zwiebel und Ingwer fein würfeln und mit 1 EL Kokosmilch andünsten, Currypulver kurz mitrösten.',
      'Kürbis würfeln (Hokkaido mit Schale), Linsen abspülen und beides mit etwa 300 ml Wasser zugeben.',
      '15 Min. köcheln lassen, bis alles weich ist.',
      'Restliche Kokosmilch und Spinat unterrühren und salzen.',
      'Reis in der doppelten Menge Salzwasser 12–15 Min. garen und dazu servieren.'
    ] },
  { id: 'zucchini-fritters-skyr', name: 'Zucchini-Puffer mit Feta & Skyr-Dip', meal: 'dinner',
    items: [{ foodId: 'zucchini', g: 250 }, { foodId: 'egg', g: 110 }, { foodId: 'oats', g: 45 }, { foodId: 'feta-light', g: 40 }, { foodId: 'skyr', g: 150 }, { foodId: 'garlic', g: 4 }, { foodId: 'rapeseed-oil', g: 10 }],
    tags: ['highprotein', 'günstig'],
    time: 30,
    steps: [
      'Zucchini grob raspeln, salzen, 10 Min. ziehen lassen und kräftig ausdrücken.',
      'Mit Eiern, Haferflocken und zerbröseltem Feta mischen, pfeffern und 5 Min. quellen lassen.',
      'Öl erhitzen und kleine Puffer 4 Min. pro Seite goldbraun durchbraten.',
      'Knoblauch fein reiben, mit dem Skyr und Kräutern verrühren und dazu servieren.'
    ] },
  { id: 'frittata-pepper-peas', name: 'Frittata mit Paprika, Erbsen & Mozzarella', meal: 'dinner',
    items: [{ foodId: 'egg', g: 165 }, { foodId: 'egg-white', g: 100 }, { foodId: 'bell-pepper', g: 100 }, { foodId: 'peas-frozen', g: 80 }, { foodId: 'mozzarella-light', g: 60 }, { foodId: 'olive-oil', g: 5 }, { foodId: 'baguette', g: 60 }],
    tags: ['highprotein', 'günstig'],
    time: 25,
    steps: [
      'Backofen auf 180 °C (Umluft 160 °C) vorheizen.',
      'Paprika würfeln und in einer ofenfesten Pfanne im Öl 4 Min. braten, Erbsen 2 Min. mitbraten.',
      'Eier mit dem Eiklar verquirlen, würzen und darübergießen, 3 Min. auf dem Herd anstocken lassen.',
      'Mozzarella daraufzupfen und 10–12 Min. im Ofen backen, bis das Ei fest ist. Mit Baguette servieren.'
    ] },
  { id: 'bean-cheese-quesadillas', name: 'Quesadillas mit Bohnen, Mais & Käse', meal: 'dinner',
    items: [{ foodId: 'wrap', g: 124 }, { foodId: 'kidney-beans-can', g: 125 }, { foodId: 'grated-cheese', g: 40 }, { foodId: 'bell-pepper', g: 75 }, { foodId: 'corn-can', g: 40 }, { foodId: 'skyr', g: 100 }],
    tags: ['highprotein', 'schnell', 'günstig'],
    time: 15,
    steps: [
      'Bohnen und Mais abspülen, Bohnen grob zerdrücken und mit Chili und Kreuzkümmel würzen.',
      'Paprika fein würfeln.',
      'Je eine Wrap-Hälfte mit Bohnen, Mais, Paprika und Reibekäse belegen und zuklappen.',
      'In einer beschichteten Pfanne ohne Öl 3 Min. pro Seite knusprig braten.',
      'Skyr mit Salz und Paprikapulver verrühren und als Dip servieren.'
    ] },
  { id: 'halloumi-ajvar-burger', name: 'Halloumi-Burger mit Ajvar', meal: 'dinner',
    items: [{ foodId: 'halloumi-light', g: 100 }, { foodId: 'burger-bun', g: 75 }, { foodId: 'ajvar', g: 30 }, { foodId: 'tomato', g: 50 }, { foodId: 'rocket', g: 20 }],
    tags: ['highprotein', 'schnell'],
    time: 12,
    steps: [
      'Halloumi in Scheiben schneiden und in einer Pfanne ohne Öl 2–3 Min. pro Seite goldbraun braten.',
      'Brötchen aufschneiden und toasten.',
      'Mit Ajvar bestreichen und mit Tomate, Rucola und Halloumi belegen.'
    ] },
  { id: 'stuffed-sweet-potato-beans', name: 'Gefüllte Süßkartoffel mit Chili-Bohnen', meal: 'dinner',
    items: [{ foodId: 'sweet-potato-raw', g: 300 }, { foodId: 'kidney-beans-can', g: 150 }, { foodId: 'passata', g: 100 }, { foodId: 'skyr', g: 120 }, { foodId: 'grated-cheese', g: 20 }],
    tags: ['highprotein', 'günstig'],
    time: 55,
    steps: [
      'Backofen auf 200 °C (Umluft 180 °C) vorheizen, Süßkartoffel einstechen und 45 Min. backen, bis sie weich ist.',
      'Bohnen abspülen und mit den passierten Tomaten, Chili und Kreuzkümmel 8 Min. einkochen lassen.',
      'Süßkartoffel längs aufschneiden, Bohnen einfüllen und den Reibekäse darauf schmelzen lassen.',
      'Mit einem Klecks Skyr servieren.'
    ] },
  { id: 'wrap-pizza-mushroom', name: 'Schnelle Wrap-Pizza mit Champignons & Mozzarella', meal: 'dinner',
    items: [{ foodId: 'protein-wrap', g: 120 }, { foodId: 'passata', g: 80 }, { foodId: 'mozzarella-light', g: 125 }, { foodId: 'mushrooms', g: 80 }, { foodId: 'rocket', g: 20 }],
    tags: ['highprotein', 'schnell'],
    time: 18,
    steps: [
      'Backofen auf 200 °C (Umluft 180 °C) vorheizen.',
      'Wraps auf ein Blech legen, mit passierten Tomaten bestreichen und mit Oregano, Salz und Pfeffer würzen.',
      'Champignons in dünne Scheiben schneiden, mit dem Mozzarella darauf verteilen.',
      '8–10 Min. backen, bis der Rand knusprig ist, und mit Rucola belegen.'
    ] },
  { id: 'kale-potato-sausage', name: 'Grünkohl-Kartoffel-Pfanne mit veganer Bratwurst', meal: 'dinner',
    items: [{ foodId: 'kale', g: 200 }, { foodId: 'potato-boiled', g: 250 }, { foodId: 'vegan-sausage', g: 150 }, { foodId: 'onion', g: 50 }, { foodId: 'mustard', g: 10 }, { foodId: 'rapeseed-oil', g: 5 }],
    tags: ['highprotein', 'günstig'],
    time: 30,
    steps: [
      'Zwiebel würfeln und im Öl 3 Min. glasig braten.',
      'Grünkohl waschen, ohne Strunk klein schneiden und mit etwa 100 ml Wasser und Deckel 15 Min. weich garen.',
      'Bratwurst in Scheiben schneiden und in einer zweiten Pfanne 5 Min. anbraten.',
      'Gekochte Kartoffeln würfeln und mit Wurst und Senf unter den Kohl heben, heiß werden lassen und würzen.'
    ] },
  { id: 'sprouts-tempeh-tray', name: 'Rosenkohl-Ofenblech mit Tempeh & Kartoffeln', meal: 'dinner',
    items: [{ foodId: 'brussels-sprouts', g: 200 }, { foodId: 'tempeh', g: 130 }, { foodId: 'potato-raw', g: 250 }, { foodId: 'olive-oil', g: 10 }, { foodId: 'soy-sauce', g: 10 }, { foodId: 'mustard', g: 8 }],
    tags: ['highprotein'],
    time: 45,
    steps: [
      'Backofen auf 200 °C (Umluft 180 °C) vorheizen.',
      'Kartoffeln in kleine Spalten schneiden, Rosenkohl putzen und halbieren.',
      'Mit der Hälfte des Öls und Salz mischen und 20 Min. backen.',
      'Tempeh würfeln, mit restlichem Öl, Sojasoße und Senf mischen, dazugeben und weitere 15 Min. backen.'
    ] },
  { id: 'mapo-tofu', name: 'Mapo-Tofu mit Sojahack & Reis', meal: 'dinner',
    items: [{ foodId: 'silken-tofu', g: 350 }, { foodId: 'soy-granules', g: 25 }, { foodId: 'rice-raw', g: 70 }, { foodId: 'soy-sauce', g: 15 }, { foodId: 'tomato-paste', g: 10 }, { foodId: 'garlic', g: 4 }, { foodId: 'ginger', g: 5 }, { foodId: 'spring-onion', g: 20 }, { foodId: 'rapeseed-oil', g: 8 }],
    tags: ['highprotein', 'günstig'],
    time: 25,
    steps: [
      'Reis in der doppelten Menge Salzwasser 12–15 Min. garen.',
      'Sojagranulat 5–10 Min. in heißem Wasser einweichen und ausdrücken.',
      'Knoblauch und Ingwer hacken und mit dem Granulat im Öl 4 Min. scharf anbraten, Tomatenmark und Chili kurz mitrösten.',
      'Etwa 150 ml Wasser und die Sojasoße zugeben und aufkochen.',
      'Seidentofu in Würfeln vorsichtig 5 Min. mitköcheln lassen und mit Frühlingszwiebel bestreuen.'
    ] },
  { id: 'cheese-leek-soup-soy', name: 'Käse-Lauch-Suppe mit Sojahack', meal: 'dinner',
    items: [{ foodId: 'leek', g: 200 }, { foodId: 'soy-granules', g: 40 }, { foodId: 'potato-raw', g: 150 }, { foodId: 'cream-cheese-light', g: 80 }, { foodId: 'veg-broth', g: 250 }, { foodId: 'rapeseed-oil', g: 5 }],
    tags: ['highprotein', 'günstig', 'mealprep'],
    time: 30,
    steps: [
      'Sojagranulat 5–10 Min. in heißem Wasser einweichen und gut ausdrücken.',
      'Im Öl 5 Min. kräftig anbraten, mit Paprikapulver und Pfeffer würzen.',
      'Lauch in Ringe schneiden, Kartoffeln klein würfeln, zugeben und mit Brühe und etwa 150 ml Wasser 15 Min. kochen.',
      'Frischkäse einrühren, bis er geschmolzen ist, und mit Muskat abschmecken.'
    ] },
  { id: 'cold-plate-cottage-egg', name: 'Abendbrot-Teller mit Hüttenkäse, Ei & Kohlrabi', meal: 'dinner',
    items: [{ foodId: 'wholegrain-bread', g: 100 }, { foodId: 'cottage-cheese-light', g: 200 }, { foodId: 'egg-boiled', g: 55 }, { foodId: 'kohlrabi', g: 150 }, { foodId: 'radish', g: 50 }],
    tags: ['highprotein', 'schnell', 'günstig'],
    time: 12,
    steps: [
      'Ei 9–10 Min. hart kochen, abschrecken und halbieren.',
      'Kohlrabi schälen und in Stifte schneiden, Radieschen halbieren.',
      'Hüttenkäse mit Schnittlauch, Salz und Pfeffer würzen.',
      'Alles mit dem Brot auf einem Teller anrichten.'
    ] },
  { id: 'polenta-mushroom-tofu', name: 'Cremige Polenta mit Pilzragout & Räuchertofu', meal: 'dinner',
    items: [{ foodId: 'polenta-raw', g: 60 }, { foodId: 'milk-15', g: 200 }, { foodId: 'mushrooms', g: 250 }, { foodId: 'onion', g: 50 }, { foodId: 'tofu-smoked', g: 100 }, { foodId: 'olive-oil', g: 5 }],
    tags: ['highprotein', 'günstig'],
    time: 25,
    steps: [
      'Zwiebel, Champignons und Räuchertofu klein schneiden und im Öl 10 Min. kräftig braten, mit Thymian, Salz und Pfeffer würzen.',
      'Milch mit etwa 150 ml Wasser und Salz aufkochen, Polenta einrieseln lassen.',
      'Bei kleiner Hitze unter Rühren 5–10 Min. quellen lassen (Packung beachten).',
      'Pilze mit einem Schluck Wasser ablöschen und auf der Polenta servieren.'
    ] },
  { id: 'veggie-ramen-egg', name: 'Vegetarische Ramen mit Ei & Tofu', meal: 'dinner',
    items: [{ foodId: 'mie-noodles-raw', g: 65 }, { foodId: 'egg-boiled', g: 55 }, { foodId: 'tofu', g: 120 }, { foodId: 'mushrooms', g: 80 }, { foodId: 'spinach', g: 50 }, { foodId: 'veg-broth', g: 250 }, { foodId: 'soy-sauce', g: 8 }, { foodId: 'ginger', g: 5 }, { foodId: 'spring-onion', g: 20 }],
    tags: ['highprotein', 'schnell'],
    time: 20,
    steps: [
      'Ei 9–10 Min. hart kochen, abschrecken und halbieren.',
      'Ingwer hacken und mit Brühe, Sojasoße und etwa 250 ml Wasser aufkochen.',
      'Champignons in Scheiben und Tofu in Würfeln 6 Min. darin garen, Spinat kurz zusammenfallen lassen.',
      'Mie-Nudeln nach Packung separat garen und in eine Schüssel geben.',
      'Suppe darübergießen, Ei und Frühlingszwiebel daraufgeben.'
    ] },
  { id: 'fried-mie-tofu-broccoli', name: 'Gebratene Mie-Nudeln mit Tofu & Brokkoli', meal: 'dinner',
    items: [{ foodId: 'mie-noodles-raw', g: 75 }, { foodId: 'tofu-firm', g: 150 }, { foodId: 'broccoli', g: 150 }, { foodId: 'carrot', g: 60 }, { foodId: 'soy-sauce', g: 15 }, { foodId: 'garlic', g: 4 }, { foodId: 'rapeseed-oil', g: 8 }],
    tags: ['highprotein', 'schnell', 'günstig'],
    time: 20,
    steps: [
      'Mie-Nudeln nach Packung garen und abgießen.',
      'Tofu würfeln und im Öl 5–6 Min. knusprig braten.',
      'Brokkoli in kleinen Röschen und Karotte in Scheiben zugeben, mit einem Schluck Wasser 5 Min. bissfest garen.',
      'Knoblauch hacken, mit Nudeln und Sojasoße unterheben und 2 Min. bei hoher Hitze braten.'
    ] },
  { id: 'sweet-sour-tempeh', name: 'Süß-saurer Tempeh mit Ananas & Reis', meal: 'dinner',
    items: [{ foodId: 'tempeh', g: 130 }, { foodId: 'rice-raw', g: 60 }, { foodId: 'pineapple', g: 100 }, { foodId: 'bell-pepper', g: 150 }, { foodId: 'onion', g: 40 }, { foodId: 'ketchup', g: 20 }, { foodId: 'soy-sauce', g: 10 }, { foodId: 'rapeseed-oil', g: 8 }],
    tags: ['highprotein'],
    time: 25,
    steps: [
      'Reis in der doppelten Menge Salzwasser 12–15 Min. garen.',
      'Tempeh würfeln und im Öl 6 Min. goldbraun braten, herausnehmen.',
      'Paprika und Zwiebel in Stücke schneiden und 5 Min. bei hoher Hitze braten.',
      'Ananas, Ketchup, Sojasoße, einen Schuss Essig und etwas Wasser zugeben und 2 Min. einkochen.',
      'Tempeh unterheben und mit dem Reis servieren.'
    ] },
  { id: 'broccoli-potato-bake', name: 'Brokkoli-Kartoffel-Auflauf mit Käse', meal: 'dinner',
    items: [{ foodId: 'potato-raw', g: 250 }, { foodId: 'broccoli', g: 250 }, { foodId: 'egg', g: 110 }, { foodId: 'milk-15', g: 100 }, { foodId: 'gouda-light', g: 50 }],
    tags: ['highprotein', 'günstig', 'mealprep'],
    time: 50,
    steps: [
      'Backofen auf 200 °C (Umluft 180 °C) vorheizen.',
      'Kartoffeln in Scheiben schneiden und 8 Min. in Salzwasser vorkochen, Brokkoli in Röschen die letzten 3 Min. mitkochen.',
      'Abgießen und in eine Auflaufform geben.',
      'Eier mit Milch, Salz, Pfeffer und Muskat verquirlen und darübergießen, Käse darauf verteilen.',
      '25 Min. backen, bis die Eimasse fest und der Käse goldbraun ist.'
    ] },
  { id: 'okonomiyaki', name: 'Okonomiyaki (japanischer Kohl-Pfannkuchen)', meal: 'dinner',
    items: [{ foodId: 'white-cabbage', g: 200 }, { foodId: 'egg', g: 165 }, { foodId: 'flour', g: 45 }, { foodId: 'spring-onion', g: 20 }, { foodId: 'soy-sauce', g: 8 }, { foodId: 'mayonnaise-light', g: 15 }, { foodId: 'rapeseed-oil', g: 8 }],
    tags: ['highprotein', 'günstig'],
    time: 25,
    steps: [
      'Weißkohl sehr fein schneiden, Frühlingszwiebel in Ringe schneiden.',
      'Eier, Mehl, Sojasoße und einen Schluck Wasser glatt rühren, Kohl und Frühlingszwiebel unterheben.',
      'Öl erhitzen, Teig dick in die Pfanne geben und mit Deckel bei mittlerer Hitze 6–7 Min. braten.',
      'Wenden und weitere 5–6 Min. braten, bis die Mitte durch ist.',
      'Mit der Mayonnaise servieren.'
    ] },
  { id: 'peanut-stew-sweet-potato-tofu', name: 'Erdnuss-Eintopf mit Süßkartoffel & Tofu', meal: 'dinner',
    items: [{ foodId: 'sweet-potato-raw', g: 200 }, { foodId: 'tofu', g: 150 }, { foodId: 'canned-tomatoes', g: 200 }, { foodId: 'kale', g: 80 }, { foodId: 'peanut-butter', g: 25 }, { foodId: 'onion', g: 50 }, { foodId: 'ginger', g: 5 }],
    tags: ['highprotein', 'günstig', 'mealprep'],
    time: 35,
    steps: [
      'Zwiebel und Ingwer hacken und mit einem Schluck Wasser 3 Min. andünsten.',
      'Süßkartoffel würfeln und mit Tomaten und etwa 250 ml Wasser zugeben, mit Kreuzkümmel und Chili würzen und 10 Min. köcheln lassen.',
      'Grünkohl klein schneiden, Tofu würfeln und beides 10 Min. mitgaren.',
      'Erdnussbutter einrühren, 2 Min. ziehen lassen und salzen.'
    ] },

  // Snacks
  { id: 'hummus-veggie-sticks', name: 'Hummus mit Gemüsesticks & Knäckebrot', meal: 'snack',
    items: [{ foodId: 'hummus', g: 60 }, { foodId: 'carrot', g: 100 }, { foodId: 'bell-pepper', g: 75 }, { foodId: 'cucumber', g: 100 }, { foodId: 'knaeckebrot', g: 20 }],
    tags: ['schnell', 'günstig'],
    time: 7,
    steps: [
      'Karotte schälen, Paprika und Gurke waschen.',
      'Alles in Stifte schneiden.',
      'Mit Hummus und Knäckebrot servieren.'
    ] },
  { id: 'roasted-chickpeas', name: 'Knusprige Ofen-Kichererbsen', meal: 'snack',
    items: [{ foodId: 'chickpeas-can', g: 200 }, { foodId: 'olive-oil', g: 5 }],
    tags: ['günstig'],
    time: 40,
    steps: [
      'Backofen auf 200 °C (Umluft 180 °C) vorheizen.',
      'Kichererbsen abspülen und sehr gut trocken tupfen.',
      'Mit Öl, Salz und Paprikapulver mischen und auf einem Blech verteilen.',
      '30–35 Min. backen, zwischendurch wenden. Frisch sind sie am knusprigsten.'
    ] },
  { id: 'rice-cakes-pb-banana', name: 'Reiswaffeln mit Erdnussbutter & Banane', meal: 'snack',
    items: [{ foodId: 'rice-cakes', g: 24 }, { foodId: 'peanut-butter', g: 25 }, { foodId: 'banana', g: 100 }],
    tags: ['schnell', 'günstig'],
    time: 3,
    steps: [
      'Reiswaffeln mit Erdnussbutter bestreichen.',
      'Banane in Scheiben schneiden und darauflegen.',
      'Gut 1–2 Std. vor dem Training.'
    ] },
  { id: 'protein-energy-balls', name: 'Protein-Energyballs mit Datteln & Erdnuss', meal: 'snack',
    items: [{ foodId: 'oats', g: 30 }, { foodId: 'dates-dried', g: 30 }, { foodId: 'peanut-butter', g: 15 }, { foodId: 'whey-powder', g: 20 }],
    tags: ['highprotein', 'schnell', 'günstig', 'mealprep'],
    time: 15,
    steps: [
      'Datteln entsteinen, 5 Min. in warmem Wasser einweichen und abgießen.',
      'Mit Haferflocken, Erdnussbutter und Whey fein mixen, bei Bedarf teelöffelweise Wasser zugeben.',
      'Zu kleinen Kugeln rollen und 30 Min. kühlen. Halten gekühlt 5 Tage.'
    ] },
  { id: 'caprese-light', name: 'Tomate-Mozzarella light mit Basilikum', meal: 'snack',
    items: [{ foodId: 'mozzarella-light', g: 125 }, { foodId: 'tomato', g: 150 }, { foodId: 'olive-oil', g: 5 }],
    tags: ['highprotein', 'schnell'],
    time: 5,
    steps: [
      'Tomate und Mozzarella in Scheiben schneiden.',
      'Abwechselnd auf einen Teller legen.',
      'Mit Öl beträufeln, salzen, pfeffern und mit Basilikum bestreuen.'
    ] },
  { id: 'protein-iced-coffee', name: 'Protein-Eiskaffee', meal: 'snack',
    items: [{ foodId: 'coffee-black', g: 200 }, { foodId: 'milk-15', g: 200 }, { foodId: 'whey-powder', g: 30 }],
    tags: ['highprotein', 'schnell'],
    time: 5,
    steps: [
      'Kaffee kochen und ganz abkühlen lassen (in heißem Kaffee klumpt das Whey).',
      'Milch und Whey im Shaker 30 Sek. schütteln.',
      'Eiswürfel in ein Glas geben und mit Kaffee und Proteinmilch auffüllen.'
    ] },
  { id: 'skyr-dip-pita', name: 'Skyr-Knoblauch-Dip mit Gurke & Pita', meal: 'snack',
    items: [{ foodId: 'skyr', g: 200 }, { foodId: 'cucumber', g: 150 }, { foodId: 'pita', g: 60 }, { foodId: 'garlic', g: 2 }, { foodId: 'olive-oil', g: 5 }],
    tags: ['highprotein', 'schnell', 'günstig'],
    time: 8,
    steps: [
      'Ein Drittel der Gurke raspeln und ausdrücken, den Rest in Stifte schneiden.',
      'Knoblauch fein reiben und mit Skyr, geraspelter Gurke, Öl, Salz und Pfeffer verrühren.',
      'Pita toasten, in Streifen schneiden und mit den Gurkenstiften dippen.'
    ] },
  { id: 'choc-banana-nicecream', name: 'Schoko-Bananen-Eis mit Skyr', meal: 'snack',
    items: [{ foodId: 'banana', g: 150 }, { foodId: 'skyr', g: 150 }, { foodId: 'cocoa-powder', g: 8 }],
    tags: ['highprotein', 'schnell', 'günstig'],
    time: 5,
    steps: [
      'Banane in Scheiben schneiden und mind. 4 Std. einfrieren.',
      'Mit Skyr und Kakao im Mixer cremig pürieren, zwischendurch umrühren.',
      'Sofort essen oder 30 Min. nachfrieren.'
    ] },
  { id: 'protein-mug-cake', name: 'Protein-Tassenkuchen mit Kakao', meal: 'snack',
    items: [{ foodId: 'oats', g: 30 }, { foodId: 'egg', g: 55 }, { foodId: 'whey-powder', g: 20 }, { foodId: 'cocoa-powder', g: 8 }, { foodId: 'milk-15', g: 60 }],
    tags: ['highprotein', 'schnell', 'günstig'],
    time: 5,
    steps: [
      'Haferflocken fein mixen.',
      'In einer großen Tasse mit Ei, Whey, Kakao, Milch und einer Prise Backpulver glatt rühren.',
      'In der Mikrowelle bei 700 W etwa 90 Sek. garen, bis die Mitte gestockt ist, sonst 15 Sek. weitergaren.',
      '1 Min. abkühlen lassen.'
    ] },
  { id: 'smoked-tofu-mustard-bites', name: 'Räuchertofu-Würfel mit Senf & Radieschen', meal: 'snack',
    items: [{ foodId: 'tofu-smoked', g: 125 }, { foodId: 'mustard', g: 15 }, { foodId: 'radish', g: 100 }],
    tags: ['highprotein', 'schnell'],
    time: 5,
    steps: [
      'Räuchertofu in mundgerechte Würfel schneiden.',
      'Radieschen waschen und halbieren.',
      'Zusammen mit dem Senf zum Dippen servieren.'
    ] },
  { id: 'kefir-strawberry-smoothie', name: 'Kefir-Erdbeer-Smoothie mit Hafer', meal: 'snack',
    items: [{ foodId: 'kefir', g: 300 }, { foodId: 'strawberries', g: 150 }, { foodId: 'oats', g: 25 }, { foodId: 'whey-powder', g: 20 }],
    tags: ['highprotein', 'schnell'],
    time: 5,
    steps: [
      'Erdbeeren waschen und putzen.',
      'Haferflocken 2 Min. im Kefir quellen lassen.',
      'Erdbeeren und Whey zugeben und 45 Sek. cremig mixen.'
    ] },
  { id: 'protein-mango-lassi', name: 'Protein-Mango-Lassi', meal: 'snack',
    items: [{ foodId: 'yogurt-15', g: 250 }, { foodId: 'mango', g: 120 }, { foodId: 'whey-isolate-powder', g: 20 }],
    tags: ['highprotein', 'schnell'],
    time: 5,
    steps: [
      'Mango schälen und würfeln.',
      'Mit Joghurt, Whey-Isolat und einem Schluck kaltem Wasser cremig mixen.',
      'Nach Geschmack mit Kardamom würzen.'
    ] },
  { id: 'frozen-skyr-bark', name: 'Gefrorene Skyr-Platte mit Himbeeren & Schokolade', meal: 'snack',
    items: [{ foodId: 'skyr', g: 250 }, { foodId: 'honey', g: 10 }, { foodId: 'raspberries', g: 60 }, { foodId: 'dark-chocolate', g: 10 }],
    tags: ['highprotein', 'schnell', 'mealprep'],
    time: 8,
    steps: [
      'Skyr mit dem Honig verrühren und etwa 1 cm dick auf Backpapier streichen.',
      'Himbeeren und gehackte Schokolade darauf verteilen.',
      'Mind. 3 Std. einfrieren und in Stücke brechen. Vor dem Essen 5 Min. antauen lassen.'
    ] },
  { id: 'silken-choc-pudding', name: 'Veganer Schokopudding aus Seidentofu', meal: 'snack',
    items: [{ foodId: 'silken-tofu', g: 250 }, { foodId: 'cocoa-powder', g: 12 }, { foodId: 'maple-syrup', g: 20 }, { foodId: 'soy-protein-powder', g: 15 }],
    tags: ['highprotein', 'schnell', 'mealprep'],
    time: 5,
    steps: [
      'Seidentofu abtropfen lassen.',
      'Mit Kakao, Ahornsirup und Sojaprotein glatt pürieren.',
      'Mind. 1 Std. kühlen, dann wird er schön fest.'
    ] },
  { id: 'pear-cottage-walnut', name: 'Birne mit Hüttenkäse & Walnüssen', meal: 'snack',
    items: [{ foodId: 'pear', g: 170 }, { foodId: 'cottage-cheese', g: 150 }, { foodId: 'walnuts', g: 10 }],
    tags: ['highprotein', 'schnell'],
    time: 4,
    steps: [
      'Birne waschen und in Spalten schneiden.',
      'Hüttenkäse dazugeben.',
      'Walnüsse hacken, darüberstreuen und nach Geschmack mit Zimt würzen.'
    ] },
  { id: 'deviled-eggs-quark', name: 'Gefüllte Eier mit Senf-Quark', meal: 'snack',
    items: [{ foodId: 'egg-boiled', g: 110 }, { foodId: 'magerquark', g: 60 }, { foodId: 'mustard', g: 5 }, { foodId: 'bell-pepper', g: 75 }],
    tags: ['highprotein', 'schnell', 'günstig'],
    time: 18,
    steps: [
      'Eier 9–10 Min. hart kochen, abschrecken und halbieren.',
      'Eigelb herauslösen und mit Quark, Senf, Salz und Paprikapulver glatt rühren.',
      'Creme in die Eihälften füllen.',
      'Paprika in Streifen schneiden und dazu essen.'
    ] },
  { id: 'apple-peanut-quark-dip', name: 'Apfelspalten mit Erdnuss-Quark-Dip', meal: 'snack',
    items: [{ foodId: 'apple', g: 150 }, { foodId: 'magerquark', g: 150 }, { foodId: 'peanut-powder', g: 15 }],
    tags: ['highprotein', 'schnell', 'günstig'],
    time: 5,
    steps: [
      'Erdnusspulver mit Quark und einem Schluck Wasser cremig rühren.',
      'Apfel waschen und in Spalten schneiden.',
      'Mit dem Dip servieren, nach Geschmack Zimt darüberstreuen.'
    ] }
];

// Ernährungsweise der Gerichte wird aus den Zutaten berechnet (diet: 'vegan'|'vegetarian'|'fish'|'meat');
// die Tags 'vegetarisch'/'vegan' werden daran angeglichen.
export const MEAL_IDEAS = RAW_IDEAS.map((idea) => {
  const diet = dietOfItems(idea.items);
  const tags = idea.tags.filter((t) => t !== 'vegetarisch' && t !== 'vegan');
  if (diet === 'vegan') tags.push('vegan');
  else if (diet === 'vegetarian') tags.push('vegetarisch');
  return { portions: 1, ...idea, diet, tags };
});

// ---------- Hilfsfunktionen ----------

const round1 = (n) => Math.round(n * 10) / 10;
const round2 = (n) => Math.round(n * 100) / 100;

/** Alle Nährwert-Schlüssel; sugar/fiber/salt sind optional (alte Einträge haben sie nicht). */
export const NUTRIENT_KEYS = ['kcal', 'protein', 'carbs', 'fat', 'sugar', 'fiber', 'salt'];
export const OPTIONAL_NUTRIENTS = ['sugar', 'fiber', 'salt'];

// Kleinschreibung, Umlaute (auch ae/oe/ue-Schreibweise) und Akzente vereinheitlichen.
export function normalizeText(str) {
  return String(str ?? '')
    .toLowerCase()
    .replace(/ß/g, 'ss')
    .replace(/ä/g, 'a').replace(/ö/g, 'o').replace(/ü/g, 'u')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/ae/g, 'a').replace(/oe/g, 'o').replace(/ue/g, 'u')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

let searchIndex = null;
function getIndex() {
  if (!searchIndex) {
    searchIndex = FOODS.map((food) => ({
      food,
      name: ' ' + normalizeText(food.name),
      aliases: food.aliases.map((a) => ' ' + normalizeText(a)),
      cat: ' ' + normalizeText(food.cat)
    }));
  }
  return searchIndex;
}

// Bewertet ein Suchwort gegen einen (mit Leerzeichen beginnenden) normalisierten Text.
// 3 = ganzes Wort, 2 = Wortanfang, 1 = Teilstring, 0 = kein Treffer
function matchLevel(hay, tok) {
  const at = hay.indexOf(' ' + tok);
  if (at !== -1) {
    const end = at + 1 + tok.length;
    return end === hay.length || hay[end] === ' ' ? 3 : 2;
  }
  return hay.includes(tok) ? 1 : 0;
}

const NAME_SCORE = [0, 40, 100, 120];
const ALIAS_SCORE = [0, 30, 75, 90];

function scoreToken(entry, tok) {
  let best = NAME_SCORE[matchLevel(entry.name, tok)];
  for (const a of entry.aliases) {
    const s = ALIAS_SCORE[matchLevel(a, tok)];
    if (s > best) best = s;
  }
  if (best === 0 && matchLevel(entry.cat, tok) >= 2) best = 15;
  return best;
}

/**
 * Lokale Suche. diet: 'omnivore'|'pescetarian'|'vegetarian'|'vegan' (leer = alle).
 * vegetarian blendet Fleisch & Fisch aus, vegan zusätzlich Milch, Ei & Honig.
 */
export function searchFoods(query, { limit = 30, cat = null, diet = null } = {}) {
  const q = normalizeText(query);
  if (!q) return [];
  const tokens = q.split(' ');
  const results = [];
  for (const entry of getIndex()) {
    if (cat && entry.food.cat !== cat) continue;
    if (diet && !fitsDiet(entry.food.diet, diet)) continue;
    let score = 0;
    let ok = true;
    for (const tok of tokens) {
      const s = scoreToken(entry, tok);
      if (!s) { ok = false; break; }
      score += s;
    }
    if (!ok) continue;
    if (entry.name === ' ' + q) score += 60;
    else if (entry.name.startsWith(' ' + q)) score += 40;
    else if (entry.name.startsWith(' ' + tokens[0])) score += 20;
    if (entry.aliases.includes(' ' + q)) score += 45;
    score -= entry.name.length * 0.15;
    results.push({ food: entry.food, score });
  }
  results.sort((a, b) => b.score - a.score || a.food.name.localeCompare(b.food.name, 'de'));
  return results.slice(0, Math.max(0, limit)).map((r) => r.food);
}

export function findFood(id) {
  return FOOD_MAP.get(id) || null;
}

export function foodsByCategory(cat, { diet = null } = {}) {
  return FOODS.filter((f) => f.cat === cat && (!diet || fitsDiet(f.diet, diet)));
}

// Zahl oder null (fehlend/ungültig) – für optionale Nährwerte.
function optNum(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/**
 * Nährwerte für eine Menge. kcal/protein/carbs/fat sind immer Zahlen (fehlend → 0).
 * sugar/fiber/salt sind null, wenn per100 sie nicht enthält (alte Einträge) – nie NaN.
 */
export function calcNutrition(per100, grams) {
  const g = Number(grams);
  const factor = Number.isFinite(g) && g > 0 ? g / 100 : 0;
  const val = (k) => {
    const n = Number(per100 && per100[k]);
    return Number.isFinite(n) ? n * factor : 0;
  };
  const opt = (k, round) => {
    const n = optNum(per100 ? per100[k] : null);
    return n === null ? null : round(n * factor);
  };
  return {
    kcal: Math.round(val('kcal')),
    protein: round1(val('protein')),
    carbs: round1(val('carbs')),
    fat: round1(val('fat')),
    sugar: opt('sugar', round1),
    fiber: opt('fiber', round1),
    salt: opt('salt', round2)
  };
}

/**
 * Summe mehrerer Nährwert-Objekte (z. B. Zutaten eines Gerichts oder Einträge eines Tages).
 * sugar/fiber/salt: null, wenn KEIN Teil einen Wert hat; sonst Summe der bekannten Werte.
 * known = Anzahl Teile mit Wert, damit die UI „unvollständig“ anzeigen kann.
 */
export function sumNutrition(list) {
  const sum = { kcal: 0, protein: 0, carbs: 0, fat: 0, sugar: null, fiber: null, salt: null };
  const known = { sugar: 0, fiber: 0, salt: 0 };
  for (const n of Array.isArray(list) ? list : []) {
    if (!n) continue;
    for (const k of ['kcal', 'protein', 'carbs', 'fat']) {
      const v = Number(n[k]);
      if (Number.isFinite(v)) sum[k] += v;
    }
    for (const k of OPTIONAL_NUTRIENTS) {
      const v = optNum(n[k]);
      if (v === null) continue;
      sum[k] = (sum[k] || 0) + v;
      known[k]++;
    }
  }
  return {
    kcal: Math.round(sum.kcal),
    protein: round1(sum.protein),
    carbs: round1(sum.carbs),
    fat: round1(sum.fat),
    sugar: sum.sugar === null ? null : round1(sum.sugar),
    fiber: sum.fiber === null ? null : round1(sum.fiber),
    salt: sum.salt === null ? null : round2(sum.salt),
    known
  };
}

/** Werte pro 100 g aus Gesamtwerten und Gesamtgewicht (z. B. für ein Gericht). */
export function per100From(totals, grams) {
  const g = Number(grams);
  const f = Number.isFinite(g) && g > 0 ? 100 / g : 0;
  const out = {};
  for (const k of NUTRIENT_KEYS) {
    const v = optNum(totals ? totals[k] : null);
    if (v === null) {
      if (!OPTIONAL_NUTRIENTS.includes(k)) out[k] = 0;
      continue;
    }
    out[k] = k === 'kcal' ? Math.round(v * f) : k === 'salt' ? round2(v * f) : round1(v * f);
  }
  return out;
}

function ideaWithTotals(idea) {
  const items = idea.items.map(({ foodId, g }) => {
    const food = findFood(foodId);
    const n = calcNutrition(food ? food.per100 : null, g);
    return { foodId, g, name: food ? food.name : foodId, ...n };
  });
  const { known, ...totals } = sumNutrition(items);
  return { ...idea, items, tags: [...idea.tags], steps: [...idea.steps], totals };
}

/** Eine Idee per id: { id, name, meal, items (mit Nährwerten), tags, diet, time, portions, steps, totals } oder null. */
export function findIdea(id) {
  const idea = MEAL_IDEAS.find((i) => i.id === id);
  return idea ? ideaWithTotals(idea) : null;
}

// Stabile Zufallszahl 0–1 aus einem Text (FNV-1a mit Nachmischung).
function hash01(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 0x01000193);
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const ROTATE_SPREAD = 30; // Ideen bis zu so viele Punkte auseinander dürfen bei rotate die Plätze tauschen

/**
 * Bewertet Ideen danach, wie gut sie die Protein-Lücke füllen, ohne das kcal-Budget zu sprengen.
 * diet: 'omnivore'|'pescetarian'|'vegetarian'|'vegan' (leer = alle).
 * rotate: z. B. ISO-Datum – mischt ähnlich gut bewertete Ideen, pro Wert immer gleich (leer = streng nach Bewertung).
 */
export function ideasFor({ proteinLeft = null, kcalLeft = null, meal = null, limit = Infinity, diet = null, rotate = null } = {}) {
  const pLeft = proteinLeft == null || !Number.isFinite(Number(proteinLeft)) ? null : Number(proteinLeft);
  const kLeft = kcalLeft == null || !Number.isFinite(Number(kcalLeft)) ? null : Number(kcalLeft);

  const list = MEAL_IDEAS
    .filter((idea) => (!meal || idea.meal === meal) && (!diet || fitsDiet(idea.diet, diet)))
    .map((idea) => {
      const withTotals = ideaWithTotals(idea);
      const { kcal, protein } = withTotals.totals;
      const density = kcal > 0 ? (protein * 4) / kcal : 0; // Anteil Energie aus Protein
      let score = density * 40;

      if (pLeft != null && pLeft > 0) {
        score += (Math.min(protein, pLeft) / pLeft) * 100;
      } else if (pLeft != null) {
        score += 20; // Proteinziel erreicht → Protein egal, kcal-Passung zählt
      } else {
        score += Math.min(protein, 40) * 2;
      }

      let fits = true;
      if (kLeft != null) {
        if (kcal > kLeft) {
          fits = false;
          const over = kcal - Math.max(kLeft, 0);
          score -= 25 + (over / Math.max(kLeft, 150)) * 120;
        } else if (kLeft > 0) {
          score += (kcal / kLeft) * 15; // Budget sinnvoll nutzen
        }
      }
      return { ...withTotals, fits, score: Math.round(score * 10) / 10 };
    });

  const rank = new Map(list.map((i) => [i.id, i.score + (rotate ? hash01(`${rotate}|${i.id}`) * ROTATE_SPREAD : 0)]));
  list.sort((a, b) => rank.get(b.id) - rank.get(a.id) || a.totals.kcal - b.totals.kcal);
  return Number.isFinite(limit) ? list.slice(0, Math.max(0, limit)) : list;
}
