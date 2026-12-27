// Preise in Euro pro kg (Getränke: pro Liter) für die Lebensmittel aus foods.js, Stand Dezember 2026.
// Richtwerte für die Kostenschätzung von Gerichten, keine tagesaktuellen Preise: rund 20 Grundprodukte
// sind an gefundenen Regalpreisen ausgerichtet (vor allem REWE/EDEKA-Eigenmarken), der Rest ist geschätzt.
// Bezug ist das Lebensmittel wie gelistet: Obst/Gemüse essbarer Anteil, Dosen abgetropft (falls so
// gelistet), Gegartes aus dem Rohpreis über die Ausbeute. Imbiss und Mensa: Portionspreis / Portionsgewicht
// (Mensa: Studierendenpreis in Bayern). Reines Datenmodul: keine Imports, kein DOM.

export const PRICE_PER_KG = Object.freeze({
  // Fleisch & Geflügel
  'chicken-breast-raw': 11.5, 'chicken-breast-cooked': 14.8, 'chicken-thigh-raw': 10, 'chicken-leg-roasted': 9,
  'chicken-half-grilled': 15, 'chicken-cold-cut': 14, 'turkey-breast-raw': 13.5, 'turkey-breast-cooked': 17,
  'turkey-cold-cut': 15, 'turkey-mince-raw': 11, 'beef-mince-raw': 12.4, 'beef-mince-lean-raw': 16,
  'mixed-mince-raw': 9, 'beef-mince-cooked': 17, 'beef-steak-raw': 28, 'beef-steak-cooked': 38,
  'beef-goulash-raw': 17, 'pork-fillet-raw': 13, 'pork-schnitzel-raw': 9.5, 'schnitzel-breaded': 10,
  'pork-neck-raw': 9, 'pork-belly-raw': 8.5, 'bacon': 13, 'ham-cooked': 12, 'ham-cured': 16, 'salami': 13,
  'fleischwurst': 7.5, 'wiener': 9, 'bratwurst': 9.5, 'leberwurst': 9, 'leberkaese': 9, 'frikadelle': 9,
  'kasseler': 11, 'gyros-raw': 10, 'lamb-leg-raw': 20, 'duck-breast-raw': 19, 'beef-jerky': 60,

  // Fisch
  'tuna-can-water': 9, 'tuna-can-oil': 9, 'tuna-steak-raw': 28, 'salmon-raw': 20, 'salmon-cooked': 24,
  'smoked-salmon': 28, 'pollock-raw': 9.5, 'cod-raw': 20, 'pangasius-raw': 10, 'trout-raw': 20,
  'fish-sticks': 7, 'schlemmerfilet': 7, 'shrimp-cooked': 20, 'mackerel-smoked': 15, 'herring-tomato': 7,
  'sardines-oil': 13, 'matjes': 13, 'surimi': 7, 'calamari-fried': 11,

  // Milchprodukte & Eier
  'magerquark': 2, 'quark-20': 2.4, 'quark-40': 2.6, 'kraeuterquark': 4.5, 'skyr': 2.5, 'skyr-fruit': 4.5,
  'greek-yogurt': 2.8, 'greek-yogurt-light': 3.5, 'yogurt-15': 1.4, 'yogurt-35': 1.5, 'fruit-yogurt': 2.4,
  'protein-pudding': 4.5, 'chocolate-pudding': 2.4, 'rice-pudding': 2.8, 'cottage-cheese': 4.5,
  'cottage-cheese-light': 4.7, 'harzer': 7, 'egg': 4.5, 'egg-boiled': 4.5, 'egg-fried': 4.4,
  'scrambled-eggs': 4.1, 'egg-white': 5.5, 'milk-15': 0.95, 'milk-35': 1.05, 'milk-skim': 0.95,
  'buttermilk': 1.3, 'kefir': 1.8, 'cream': 4.5, 'cooking-cream-15': 3.8, 'sour-cream': 2.8, 'schmand': 4,
  'creme-fraiche': 5, 'gouda': 6.5, 'gouda-light': 8, 'edamer': 6.8, 'emmentaler': 8.5, 'bergkaese': 14,
  'mozzarella': 6, 'mozzarella-light': 6.2, 'feta': 11.5, 'parmesan': 18, 'hard-cheese-veg': 15,
  'camembert': 8, 'cream-cheese': 5, 'cream-cheese-light': 5, 'grated-cheese': 7.5, 'halloumi': 12,
  'halloumi-light': 13, 'feta-light': 8, 'paneer': 13, 'ricotta': 5.2, 'protein-quark-fruit': 4.5,

  // Brot & Backwaren
  'wholegrain-bread': 2.4, 'mixed-bread': 2.4, 'spelt-bread': 3.8, 'multigrain-bread': 2.8, 'pumpernickel': 3,
  'protein-bread': 7, 'toast': 1.6, 'toast-wholegrain': 1.7, 'broetchen': 4.5, 'broetchen-wholegrain': 7,
  'broetchen-seeds': 7.5, 'laugen-broetchen': 7, 'brezel': 9, 'croissant': 13, 'baguette': 3.5, 'bagel': 6.5,
  'wrap': 4.5, 'flatbread': 4, 'burger-bun': 4.5, 'knaeckebrot': 4.5, 'rice-cakes': 7, 'zwieback': 5,
  'protein-roll': 9, 'protein-wrap': 9, 'pita': 4,

  // Getreide, Nudeln & Reis
  'oats': 1.4, 'oat-bran': 3, 'porridge-milk': 0.95, 'muesli': 4.5, 'granola': 4.5, 'cornflakes': 3.4,
  'rice-raw': 2.2, 'rice-cooked': 0.82, 'brown-rice-raw': 2.7, 'brown-rice-cooked': 0.91,
  'pasta-raw': 1.35, 'pasta-cooked': 0.57, 'pasta-wholegrain-raw': 1.7, 'pasta-wholegrain-cooked': 0.7,
  'lentil-pasta-raw': 8, 'couscous-raw': 3, 'couscous-cooked': 0.93, 'bulgur-raw': 3, 'bulgur-cooked': 0.71,
  'quinoa-raw': 7.5, 'quinoa-cooked': 2.45, 'millet-raw': 4, 'gnocchi': 3, 'tortellini-cheese': 6,
  'spaetzle-cooked': 2.2, 'rice-noodles-raw': 6, 'flour': 0.8, 'semolina-raw': 1.8, 'lasagne-sheets-raw': 2.4,
  'mie-noodles-raw': 4.5, 'protein-oats': 13, 'buckwheat-raw': 5, 'polenta-raw': 2.6, 'chickpea-pasta-raw': 8,
  'edamame-pasta-raw': 14,

  // Obst (essbarer Anteil)
  'banana': 2, 'apple': 2.3, 'pear': 2.9, 'orange': 2.8, 'mandarin': 3.2, 'kiwi': 4.9, 'grapes': 4.5,
  'strawberries': 6.5, 'blueberries': 13, 'raspberries': 16, 'berries-frozen': 5.5, 'mango': 5.5,
  'pineapple': 2.8, 'watermelon': 2.5, 'honeydew': 3.3, 'peach': 3.8, 'nectarine': 3.8, 'cherries': 9,
  'plum': 3.5, 'grapefruit': 3.2, 'lemon': 4.5, 'avocado': 8.5, 'dates-dried': 7, 'raisins': 5.5,
  'apricots-dried': 11, 'applesauce': 1.9,

  // Gemüse (essbarer Anteil)
  'potato-raw': 1.35, 'potato-boiled': 1.35, 'fried-potatoes': 2, 'mashed-potatoes': 1.5,
  'sweet-potato-raw': 2.7, 'sweet-potato-baked': 3, 'broccoli': 4, 'cauliflower': 3.2, 'spinach': 6,
  'creamed-spinach': 2.6, 'tomato': 3.5, 'cucumber': 2.2, 'bell-pepper': 5.3, 'carrot': 1.4, 'onion': 1.9,
  'garlic': 9, 'zucchini': 2.7, 'eggplant': 3.2, 'mushrooms': 5, 'iceberg': 2.8, 'lettuce': 6, 'rocket': 10,
  'corn-can': 3.1, 'peas-frozen': 2.6, 'green-beans': 3.5, 'veg-mix-frozen': 3, 'asparagus': 13,
  'kohlrabi': 3.6, 'leek': 3.4, 'red-cabbage': 2, 'sauerkraut': 1.8, 'pumpkin': 2.8, 'radish': 5.5,
  'canned-tomatoes': 1.5, 'kale': 3.5, 'brussels-sprouts': 4, 'red-beet': 2.4, 'white-cabbage': 1.4,
  'spring-onion': 6.5, 'ginger': 7, 'olives': 9,

  // Hülsenfrüchte & Tofu
  'lentils-red-raw': 3.3, 'lentils-raw': 3, 'lentils-cooked': 3.3, 'chickpeas-can': 2.6, 'chickpeas-dry': 3.2,
  'kidney-beans-can': 2.8, 'black-beans-can': 3.7, 'baked-beans': 2.2, 'tofu': 5.5, 'tofu-smoked': 8.5,
  'tempeh': 14, 'soy-granules': 8, 'edamame': 8.5, 'vegan-mince': 11, 'vegan-patty': 13, 'seitan': 13,
  'soy-chunks': 10, 'soy-chunks-cooked': 3.25, 'silken-tofu': 5.5, 'soy-yogurt': 2.4, 'tofu-firm': 9,
  'tofu-marinated': 12, 'tofu-nuggets': 12, 'seitan-gyros': 15, 'vegan-schnitzel': 12, 'veggie-patty': 9,
  'vegan-nuggets': 11, 'vegan-sausage': 12, 'vegan-cold-cut': 16, 'white-beans-can': 2.8,
  'lentils-beluga-raw': 6, 'tofu-scramble': 5.8,

  // Nüsse & Samen
  'peanuts': 5.5, 'almonds': 11.5, 'walnuts': 12.5, 'cashews': 13, 'hazelnuts': 15, 'pistachios': 24,
  'mixed-nuts': 13, 'trail-mix': 9, 'sunflower-seeds': 4.5, 'pumpkin-seeds': 11, 'chia': 8, 'flaxseed': 4,
  'sesame': 7, 'coconut-flakes': 7.5, 'peanut-butter': 7, 'almond-butter': 22, 'cashew-butter': 22,
  'hazelnut-butter': 26, 'peanut-powder': 18, 'tahini': 11, 'hemp-seeds': 17, 'nut-mix-salted': 11, 'nut-bar': 14,

  // Fette & Öle (pro kg, 1 Liter Öl wiegt rund 0,92 kg)
  'olive-oil': 8.7, 'sunflower-oil': 2, 'rapeseed-oil': 1.85, 'linseed-oil': 13, 'coconut-oil': 9,
  'butter': 5.5, 'margarine': 3.2, 'ghee': 11, 'lard': 4.5, 'coconut-milk': 3.2,

  // Snacks & Süßes
  'milk-chocolate': 9, 'dark-chocolate': 12, 'gummy-bears': 5.5, 'licorice': 6, 'chips': 7,
  'tortilla-chips': 6, 'peanut-flips': 5, 'pretzel-sticks': 3.6, 'popcorn-sweet': 8, 'butter-biscuits': 4.5,
  'sandwich-cookies': 4.5, 'spekulatius': 5, 'lebkuchen': 6, 'berliner': 15, 'muffin': 9, 'apple-cake': 9,
  'cheesecake': 9, 'ice-cream': 6, 'protein-bar': 33, 'granola-bar': 8, 'chocolate-bar': 13,
  'rice-cakes-choc': 11, 'sugar': 0.95, 'cocoa-powder': 14, 'protein-bar-vegan': 36,

  // Getränke (pro Liter; Kaffee, Tee und Kakao selbst gemacht)
  'water': 0.2, 'cola': 1.1, 'cola-zero': 1.1, 'orange-soda': 1, 'spezi': 1, 'energy-drink': 2.2,
  'energy-drink-zero': 2.2, 'iced-tea': 0.9, 'club-mate': 2.4, 'apple-spritzer': 0.9, 'orange-juice': 2.8,
  'apple-juice': 1.5, 'multivitamin-juice': 1.7, 'smoothie': 8, 'beer': 1.8, 'wheat-beer': 2, 'radler': 1.8,
  'beer-alcoholfree': 1.8, 'red-wine': 5, 'white-wine': 5, 'vodka': 11, 'coffee-black': 0.75, 'coffee-milk': 0.78,
  'cappuccino': 1.3, 'latte-macchiato': 1.3, 'cocoa': 1.5, 'tea': 0.15, 'oat-drink': 1.2, 'soy-drink': 1.2,
  'almond-drink': 1.6, 'ayran': 2.4, 'protein-drink': 5, 'oat-drink-barista': 1.8, 'soy-drink-vanilla': 1.5,
  'pea-drink': 2.2,

  // Fast Food & Gerichte (Imbiss/Restaurant, Portionspreis / Portionsgewicht)
  'doner': 19.5, 'durum': 18.9, 'doner-box': 16.7, 'lahmacun': 20, 'falafel': 13, 'falafel-wrap': 18.5,
  'pizza-margherita': 23.75, 'pizza-salami': 27, 'burger': 28, 'cheeseburger': 21, 'fries': 23,
  'oven-fries': 3.3, 'currywurst': 25, 'currywurst-fries': 21, 'chicken-nuggets': 40, 'hot-dog': 26.5,
  'bratwurst-roll': 25, 'leberkaese-roll': 25, 'cheese-roll': 25, 'sushi': 30, 'fried-noodles': 19,
  'fried-rice': 18.5, 'burrito': 30, 'gyros-plate': 30, 'veggie-burger': 28, 'pizza-veggie': 26,
  'halloumi-wrap': 25, 'veggie-doner': 18.5, 'fried-noodles-tofu': 18,

  // Supplements
  'whey-powder': 32, 'whey-isolate-powder': 42, 'whey-shake-water': 2.91, 'whey-shake-milk': 3.77,
  'casein-powder': 36, 'vegan-protein-powder': 30, 'creatine': 30, 'weight-gainer': 14, 'maltodextrin': 8,
  'omega3-capsule': 70, 'pea-protein-powder': 22, 'soy-protein-powder': 20, 'mass-gainer-high': 16,
  'weight-gainer-shake-milk': 3.56, 'mass-shake-homemade': 2.75, 'vegan-protein-shake': 3.82,
  'algae-oil-capsule': 190,

  // Saucen & Aufstriche
  'ketchup': 3, 'curry-ketchup': 3.5, 'mayonnaise': 4.5, 'mayonnaise-light': 4, 'mustard': 3, 'bbq-sauce': 5.5,
  'garlic-sauce': 6, 'tzatziki': 5, 'hummus': 5.2, 'pesto': 9, 'tomato-sauce': 3.5, 'passata': 1.3,
  'tomato-paste': 4.5, 'soy-sauce': 8, 'sweet-chili': 6, 'ajvar': 6, 'gravy': 1.5, 'hollandaise': 5,
  'yogurt-dressing': 4.5, 'vinaigrette': 5, 'honey': 8, 'jam': 4.5, 'nut-nougat': 6, 'maple-syrup': 16,
  'veg-broth': 0.15,

  // Fertiggerichte & Mensa (Tellergerichte: Mensapreis / Portionsgewicht)
  'spaghetti-bolognese': 7.6, 'chili-con-carne': 8.5, 'chili-con-carne-rice': 7.4, 'schnitzel-fries': 9.3,
  'schnitzel-potato-salad': 9.3, 'veg-curry-rice': 7.1, 'chicken-curry-rice': 8.7, 'pasta-bake': 8.3,
  'lasagne': 9, 'kaesespaetzle': 8, 'dal-rice': 6.4, 'goulash-pasta': 9.3, 'carbonara': 8.5,
  'pasta-pesto': 6.8, 'pasta-tomato': 5.3, 'baked-potato-quark': 6.2, 'fishsticks-mash': 7.1,
  'chicken-fricassee-rice': 8.7, 'roulade-dumplings': 10.4, 'kaiserschmarrn': 8.3,
  'lentil-bolognese-pasta': 6.4, 'veggie-chili': 7.2, 'veggie-chili-rice': 6.2, 'falafel-bowl': 10.5,
  'tofu-curry-rice': 7.3, 'chickpea-curry-rice': 6.9, 'veggie-lasagne': 8.2, 'veggie-pasta-bake': 7.5,
  'gemuese-bratling-plate': 6.7, 'veggie-schnitzel-fries': 8.2, 'shakshuka': 8, 'gnocchi-tomato-mozzarella': 8.2,
  'buddha-bowl': 9.8, 'spinach-feta-pasta': 8, 'tofu-stir-fry-rice': 7.3, 'vegan-mince-bolognese': 6.7,
  'kidney-bean-burrito': 11, 'halloumi-couscous': 9,
  // Restaurant
  'poke-bowl': 29,
  // Selbst gekocht (Zutatenkosten)
  'chicken-rice-veg': 5.2, 'pancakes': 2.2, 'semolina-pudding': 1.3,
  // Supermarkt: Fertiggerichte, Beilagen, Suppen
  'potato-dumplings': 2.9, 'potato-salad-mayo': 3.5, 'potato-salad-vinegar': 4, 'pasta-salad': 5,
  'couscous-salad': 7.5, 'lentil-stew': 3.2, 'potato-soup': 3, 'tomato-soup': 3, 'instant-noodles': 1.8,
  'ravioli-can': 2.3, 'frozen-pizza-salami': 6, 'flammkuchen': 7, 'lentil-bolognese-sauce': 7,
  'potato-gratin': 5.5
});
