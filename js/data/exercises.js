// Übungsbibliothek, Anfänger-Pläne, Tipps und Progressionslogik.
// Reines Datenmodul: keine Imports, kein DOM.

export const MUSCLES = ['Brust', 'Rücken', 'Schultern', 'Bizeps', 'Trizeps', 'Beine', 'Po', 'Waden', 'Bauch', 'Unterarme', 'Ganzkörper', 'Cardio'];

export const EQUIPMENT = ['Langhantel', 'Kurzhantel', 'Maschine', 'Kabelzug', 'Körpergewicht', 'Kettlebell', 'SZ-Stange', 'Smith-Maschine', 'Cardio-Gerät', 'Band'];

export const LEVEL_LABELS = { anfaenger: 'Anfänger', fortgeschritten: 'Fortgeschritten' };

export const TYPE_LABELS = { weight: 'Gewicht', bodyweight: 'Körpergewicht', cardio: 'Cardio' };

// unit: 'reps' = Wiederholungen, 'sec' = Sekunden (Halteübungen), 'min' = Minuten (Cardio).
// Bei 'sec'/'min' steht der Wert im Satz-Feld `reps` des Workouts.
export const UNIT_LABELS = { reps: 'Wdh.', sec: 's', min: 'min' };

const RAW_EXERCISES = [
  // ───────────── BRUST ─────────────
  {
    id: 'bench-press', name: 'Bankdrücken (Langhantel)', muscle: 'Brust', secondary: ['Trizeps', 'Schultern'],
    equipment: 'Langhantel', type: 'weight', level: 'anfaenger', repRange: '6-10',
    aliases: ['Bench Press', 'Flachbank'],
    tips: [
      'Schulterblätter zusammen- und nach unten ziehen, leichtes Hohlkreuz, Po bleibt auf der Bank.',
      'Füße fest in den Boden drücken – Spannung im ganzen Körper.',
      'Stange kontrolliert zur unteren Brust (Höhe Brustbein) senken, Ellbogen etwa 45–70° vom Körper.',
      'Kraftvoll nach oben drücken, Handgelenke gerade über den Ellbogen.'
    ],
    mistakes: ['Ellbogen 90° abgespreizt – belastet die Schultern.', 'Stange auf der Brust abfedern lassen.'],
    startHint: 'Starte mit der leeren Stange (20 kg) und steigere in 2,5-kg-Schritten. Bei schweren Sätzen Safety-Pins oder Spotter nutzen.'
  },
  {
    id: 'incline-bench-press', name: 'Schrägbankdrücken (Langhantel)', muscle: 'Brust', secondary: ['Schultern', 'Trizeps'],
    equipment: 'Langhantel', type: 'weight', level: 'anfaenger', repRange: '6-10',
    aliases: ['Incline Bench Press', 'Schrägbank'],
    tips: [
      'Bank auf ca. 30° stellen – steiler verlagert die Arbeit auf die Schultern.',
      'Schulterblätter zurück und unten, Brust raus.',
      'Stange zur oberen Brust knapp unter dem Schlüsselbein senken.',
      'Unterarme senkrecht halten, Handgelenke stabil.'
    ],
    mistakes: ['Bank zu steil (45°+) eingestellt.', 'Po hebt beim Drücken von der Bank ab.'],
    startHint: 'Starte mit der leeren Stange (20 kg) – du wirst hier etwas weniger schaffen als auf der Flachbank. Steigere in 2,5-kg-Schritten.'
  },
  {
    id: 'db-bench-press', name: 'Bankdrücken (Kurzhantel)', muscle: 'Brust', secondary: ['Trizeps', 'Schultern'],
    equipment: 'Kurzhantel', type: 'weight', level: 'anfaenger', repRange: '8-12',
    aliases: ['Dumbbell Bench Press', 'KH Bankdrücken'],
    tips: [
      'Hanteln auf den Oberschenkeln aufsetzen, mit Schwung der Knie in Position bringen.',
      'Schulterblätter zusammen, Hanteln auf Brusthöhe absenken, Ellbogen leicht angelegt.',
      'In einem leichten Bogen nach oben drücken, oben nicht zusammenschlagen.',
      'Tiefer als mit der Langhantel gehen – aber nur so weit, wie es in der Schulter angenehm bleibt.'
    ],
    mistakes: ['Hanteln unkontrolliert fallen lassen.', 'Ellbogen zu weit nach außen.'],
    startHint: 'Starte mit 2 × 8–10 kg und gehe zur nächstschwereren Hantel (meist +2 kg), sobald alle Sätze am oberen Ende der Wdh.-Spanne sitzen.'
  },
  {
    id: 'incline-db-press', name: 'Schrägbankdrücken (Kurzhantel)', muscle: 'Brust', secondary: ['Schultern', 'Trizeps'],
    equipment: 'Kurzhantel', type: 'weight', level: 'anfaenger', repRange: '8-12',
    aliases: ['Incline Dumbbell Press'],
    tips: [
      'Bank auf 30° stellen, Rücken und Kopf fest auf der Lehne.',
      'Hanteln seitlich der oberen Brust absenken, bis du eine Dehnung spürst.',
      'Nach oben und leicht zur Mitte drücken.',
      'Langsam absenken (2–3 Sekunden).'
    ],
    mistakes: ['Hohlkreuz so stark, dass es zur Flachbank wird.', 'Zu schwer und dadurch halbe Bewegung.'],
    startHint: 'Starte mit 2 × 6–8 kg und steigere zur nächstschwereren Kurzhantel (+2 kg).'
  },
  {
    id: 'chest-press-machine', name: 'Brustpresse (Maschine)', muscle: 'Brust', secondary: ['Trizeps', 'Schultern'],
    equipment: 'Maschine', type: 'weight', level: 'anfaenger', repRange: '8-12',
    aliases: ['Chest Press', 'Brustdrückmaschine'],
    tips: [
      'Sitz so einstellen, dass die Griffe auf Höhe der mittleren Brust sind.',
      'Rücken bleibt an der Lehne, Schulterblätter leicht zurückgezogen.',
      'Kraftvoll nach vorne drücken, Arme nicht komplett durchschlagen.',
      'Langsam zurückführen, bis du eine Dehnung in der Brust spürst.'
    ],
    mistakes: ['Sitz zu hoch oder zu tief eingestellt.', 'Schultern ziehen beim Drücken nach vorn oben.'],
    startHint: 'Starte mit einer leichten Stufe, bei der 12 saubere Wdh. gehen und noch 2–3 im Tank sind. Steigere um eine Stufe bzw. +2,5 kg.'
  },
  {
    id: 'incline-chest-press-machine', name: 'Schrägbank-Brustpresse (Maschine)', muscle: 'Brust', secondary: ['Schultern', 'Trizeps'],
    equipment: 'Maschine', type: 'weight', level: 'anfaenger', repRange: '8-12',
    aliases: ['Incline Chest Press', 'Obere Brust Maschine'],
    tips: [
      'Sitz so einstellen, dass die Griffe auf Höhe der oberen Brust starten.',
      'Rücken fest an der Lehne, Brust raus.',
      'Nach vorne oben drücken, Ellbogen leicht unter Schulterhöhe.',
      'Gewicht kontrolliert zurückführen, nicht in den Stapel krachen lassen.'
    ],
    mistakes: ['Schultern hochziehen.', 'Teilbewegungen mit zu viel Gewicht.'],
    startHint: 'Starte leicht mit 12 sauberen Wdh. und 2–3 Wdh. Reserve, dann Stufe für Stufe steigern.'
  },
  {
    id: 'smith-bench-press', name: 'Bankdrücken (Smith-Maschine)', muscle: 'Brust', secondary: ['Trizeps', 'Schultern'],
    equipment: 'Smith-Maschine', type: 'weight', level: 'anfaenger', repRange: '8-12',
    aliases: ['Smith Machine Bench Press', 'Multipresse'],
    tips: [
      'Bank so positionieren, dass die Stange über der unteren Brust läuft.',
      'Sicherheitsstopper knapp über Brusthöhe einstellen.',
      'Schulterblätter zusammen, Füße fest am Boden.',
      'Zum Einhängen die Stange nach vorne drehen.'
    ],
    mistakes: ['Bank falsch positioniert – Stange landet am Hals oder Bauch.'],
    startHint: 'Viele Smith-Stangen wiegen weniger als 20 kg (oft 7–15 kg) – frag im Studio nach. Starte nur mit der Stange und steigere in 2,5-kg-Schritten.'
  },
  {
    id: 'pec-deck', name: 'Butterfly (Maschine)', muscle: 'Brust', secondary: ['Schultern'],
    equipment: 'Maschine', type: 'weight', level: 'anfaenger', repRange: '10-15',
    aliases: ['Pec Deck', 'Butterfly', 'Chest Fly'],
    tips: [
      'Sitz so einstellen, dass die Griffe auf Brusthöhe sind.',
      'Arme leicht gebeugt lassen – der Winkel bleibt die ganze Bewegung gleich.',
      'Vor der Brust zusammenführen und kurz anspannen.',
      'Langsam öffnen, bis eine Dehnung in der Brust kommt – nicht weiter.'
    ],
    mistakes: ['Zu weit nach hinten öffnen und die Schulter überdehnen.', 'Mit Schwung arbeiten.'],
    startHint: 'Isolationsübung: lieber leicht starten (15 saubere Wdh.) und in kleinen Stufen steigern.'
  },
  {
    id: 'cable-crossover', name: 'Cable Crossover (Kabelzug)', muscle: 'Brust', secondary: ['Schultern'],
    equipment: 'Kabelzug', type: 'weight', level: 'anfaenger', repRange: '10-15',
    aliases: ['Kabelzug Fliegende', 'Cable Fly', 'Crossover'],
    tips: [
      'Rollen etwa auf Schulterhöhe, ein Schritt nach vorn in Schrittstellung.',
      'Oberkörper leicht nach vorn geneigt, Arme leicht gebeugt.',
      'Griffe in einem Bogen vor dem Körper zusammenführen.',
      'Kontrolliert öffnen, bis die Brust gedehnt ist.'
    ],
    mistakes: ['Arme beugen und strecken – dann wird es Drücken statt Fliegen.'],
    startHint: 'Starte mit 5–10 kg pro Seite und steigere um die kleinste Stufe.'
  },
  {
    id: 'db-fly', name: 'Fliegende (Kurzhantel)', muscle: 'Brust', secondary: ['Schultern'],
    equipment: 'Kurzhantel', type: 'weight', level: 'anfaenger', repRange: '10-15',
    aliases: ['Dumbbell Fly', 'Flys'],
    tips: [
      'Auf der Flachbank liegen, Hanteln über der Brust, Handflächen zueinander.',
      'Arme leicht gebeugt in einem weiten Bogen absenken.',
      'Nur so tief, wie du eine angenehme Dehnung spürst.',
      'Über die Brust wieder zusammenführen.'
    ],
    mistakes: ['Zu schwer und zu tief – Stress für die Schulter.'],
    startHint: 'Leicht starten: 2 × 4–6 kg reichen am Anfang völlig.'
  },
  {
    id: 'push-up', name: 'Liegestütze', muscle: 'Brust', secondary: ['Trizeps', 'Schultern', 'Bauch'],
    equipment: 'Körpergewicht', type: 'bodyweight', level: 'anfaenger', repRange: '8-15',
    aliases: ['Push-up', 'Liegestütz'],
    tips: [
      'Hände etwas breiter als schulterbreit, Körper bildet eine gerade Linie.',
      'Bauch und Po anspannen – keine durchhängende Hüfte.',
      'Brust bis knapp über den Boden senken, Ellbogen schräg nach hinten.',
      'Zu schwer? Mach sie erhöht an einer Bank.'
    ],
    mistakes: ['Hüfte hängt durch oder Po ragt nach oben.', 'Nur halbe Bewegung.'],
    startHint: 'Schaffst du keine 8 sauberen, starte mit erhöhten Liegestützen an der Bank.'
  },
  {
    id: 'incline-push-up', name: 'Liegestütze erhöht (an der Bank)', muscle: 'Brust', secondary: ['Trizeps', 'Schultern'],
    equipment: 'Körpergewicht', type: 'bodyweight', level: 'anfaenger', repRange: '10-15',
    aliases: ['Incline Push-up', 'Schräge Liegestütze'],
    tips: [
      'Hände auf eine Bank oder Box, Körper gerade.',
      'Je höher die Hände, desto leichter.',
      'Brust zur Kante führen, Ellbogen schräg nach hinten.',
      'Wenn 15 locker gehen: niedrigere Erhöhung wählen.'
    ],
    mistakes: ['Hüfte knickt ein.'],
    startHint: 'Starte an einer hohen Erhöhung (z. B. Hantelablage) und arbeite dich nach unten.'
  },
  {
    id: 'dips-chest', name: 'Dips (Brust-Fokus)', muscle: 'Brust', secondary: ['Trizeps', 'Schultern'],
    equipment: 'Körpergewicht', type: 'bodyweight', level: 'fortgeschritten', repRange: '6-12',
    aliases: ['Dips', 'Barrenstütz'],
    tips: [
      'Oberkörper leicht nach vorn lehnen.',
      'Absenken, bis die Oberarme etwa parallel zum Boden sind.',
      'Schultern unten halten, nicht zu den Ohren ziehen.',
      'Kontrolliert hochdrücken.'
    ],
    mistakes: ['Zu tief gehen – unnötiger Stress für die Schulter.', 'Schultern ziehen nach oben.'],
    startHint: 'Noch keine 6 sauberen Dips? Nutze die Dip-Maschine oder die unterstützte Dip-Station.'
  },

  // ───────────── RÜCKEN ─────────────
  {
    id: 'lat-pulldown', name: 'Latzug (breit)', muscle: 'Rücken', secondary: ['Bizeps', 'Schultern'],
    equipment: 'Maschine', type: 'weight', level: 'anfaenger', repRange: '8-12',
    aliases: ['Lat Pulldown', 'Latziehen', 'Latissimus'],
    tips: [
      'Knie fest unter das Polster klemmen, Stange etwas breiter als schulterbreit greifen.',
      'Brust raus, leicht zurücklehnen (ca. 10–20°).',
      'Stange zur oberen Brust ziehen – Ellbogen nach unten Richtung Hüfte.',
      'Oben die Arme fast strecken und den Lat dehnen lassen.'
    ],
    mistakes: ['Mit dem ganzen Oberkörper nach hinten schwingen.', 'Stange in den Nacken ziehen.'],
    startHint: 'Starte mit einer Stufe, bei der 12 saubere Wdh. mit 2–3 Wdh. Reserve gehen (oft 25–35 kg). Steigere um eine Stufe.'
  },
  {
    id: 'lat-pulldown-close', name: 'Latzug eng (V-Griff)', muscle: 'Rücken', secondary: ['Bizeps'],
    equipment: 'Maschine', type: 'weight', level: 'anfaenger', repRange: '8-12',
    aliases: ['Close Grip Pulldown', 'Enger Latzug'],
    tips: [
      'V-Griff einhängen, Handflächen zeigen zueinander.',
      'Brust zum Griff ziehen, Ellbogen eng am Körper.',
      'Unten Schulterblätter zusammendrücken.',
      'Langsam nach oben führen, bis die Arme gestreckt sind.'
    ],
    mistakes: ['Aus den Armen statt aus dem Rücken ziehen.'],
    startHint: 'Ähnliches Gewicht wie beim breiten Latzug – starte leicht und taste dich heran.'
  },
  {
    id: 'assisted-pull-up', name: 'Klimmzug-Maschine (unterstützt)', muscle: 'Rücken', secondary: ['Bizeps'],
    equipment: 'Maschine', type: 'bodyweight', level: 'anfaenger', repRange: '6-10', assisted: true,
    aliases: ['Assisted Pull-up', 'Gravitron', 'Klimmzughilfe'],
    tips: [
      'Eingestelltes Gewicht = Unterstützung: Mehr Gewicht macht die Übung leichter.',
      'Knie auf das Polster, Griff etwas breiter als schulterbreit.',
      'Brust zur Stange ziehen, Ellbogen nach unten.',
      'Langsam ablassen, bis die Arme fast gestreckt sind.'
    ],
    mistakes: ['Fortschritt falsch verstehen – das Ziel ist, die Unterstützung zu reduzieren.'],
    startHint: 'Starte mit viel Unterstützung (z. B. 50–60 % deines Körpergewichts) und reduziere sie in 2,5–5-kg-Schritten.'
  },
  {
    id: 'pull-up', name: 'Klimmzüge', muscle: 'Rücken', secondary: ['Bizeps', 'Unterarme'],
    equipment: 'Körpergewicht', type: 'bodyweight', level: 'fortgeschritten', repRange: '5-10',
    aliases: ['Pull-up', 'Klimmzug'],
    tips: [
      'Obergriff etwas breiter als schulterbreit.',
      'Aus dem Hang Schultern nach unten ziehen, dann die Brust zur Stange.',
      'Kinn über die Stange, ohne Schwung.',
      'Kontrolliert bis in den fast gestreckten Hang ablassen.'
    ],
    mistakes: ['Kippen und Schwung holen.', 'Nur halbe Wiederholungen.'],
    startHint: 'Noch keine 5 sauberen Klimmzüge? Trainiere mit der Klimmzug-Maschine oder langsamen Negativen (5 s ablassen).'
  },
  {
    id: 'chin-up', name: 'Klimmzüge Untergriff (Chin-ups)', muscle: 'Rücken', secondary: ['Bizeps'],
    equipment: 'Körpergewicht', type: 'bodyweight', level: 'fortgeschritten', repRange: '5-10',
    aliases: ['Chin-up', 'Untergriff Klimmzug'],
    tips: [
      'Untergriff etwa schulterbreit, Handflächen zu dir.',
      'Brust zur Stange ziehen, Ellbogen eng nach unten.',
      'Bizeps arbeitet stärker mit – meist etwas leichter als Obergriff.',
      'Unten fast komplett strecken.'
    ],
    mistakes: ['Beine hochziehen und schwingen.'],
    startHint: 'Ideal als erster freier Klimmzug. Alternativ mit Band oder Maschine unterstützen.'
  },
  {
    id: 'seated-cable-row', name: 'Rudern am Kabelzug (sitzend)', muscle: 'Rücken', secondary: ['Bizeps', 'Schultern'],
    equipment: 'Kabelzug', type: 'weight', level: 'anfaenger', repRange: '8-12',
    aliases: ['Seated Cable Row', 'Kabelrudern', 'Low Row'],
    tips: [
      'Füße auf die Plattform, Knie leicht gebeugt, Rücken gerade.',
      'Griff zum Bauchnabel ziehen, Ellbogen eng am Körper.',
      'Hinten Schulterblätter zusammendrücken, Brust raus.',
      'Nach vorne strecken und die Schultern leicht mitgehen lassen – Rücken bleibt gerade.'
    ],
    mistakes: ['Mit dem Oberkörper stark vor und zurück schaukeln.', 'Runder Rücken.'],
    startHint: 'Starte mit einem Gewicht für 12 saubere Wdh. und steigere um eine Stufe.'
  },
  {
    id: 'seated-row-machine', name: 'Rudern an der Maschine (Brustauflage)', muscle: 'Rücken', secondary: ['Bizeps', 'Schultern'],
    equipment: 'Maschine', type: 'weight', level: 'anfaenger', repRange: '8-12',
    aliases: ['Rudermaschine', 'Seated Row Machine', 'Chest Supported Row'],
    tips: [
      'Sitz so einstellen, dass die Griffe auf Brust- bis Bauchhöhe sind.',
      'Brust fest am Polster lassen.',
      'Ellbogen nach hinten ziehen, Schulterblätter zusammen.',
      'Langsam nach vorne, bis die Arme gestreckt sind.'
    ],
    mistakes: ['Brust löst sich vom Polster, Schwung aus dem Oberkörper.'],
    startHint: 'Sehr anfängerfreundlich: Starte mit 12 sauberen Wdh. und 2–3 Wdh. Reserve, dann stufenweise steigern.'
  },
  {
    id: 'db-row', name: 'Einarmiges Kurzhantelrudern', muscle: 'Rücken', secondary: ['Bizeps', 'Schultern'],
    equipment: 'Kurzhantel', type: 'weight', level: 'anfaenger', repRange: '8-12',
    aliases: ['Dumbbell Row', 'KH Rudern', 'One Arm Row'],
    tips: [
      'Knie und Hand derselben Seite auf die Bank, Rücken gerade und parallel zum Boden.',
      'Hantel zur Hüfte ziehen, Ellbogen nah am Körper.',
      'Oben kurz halten, nicht den Oberkörper aufdrehen.',
      'Unten Arm strecken und den Rücken dehnen lassen.'
    ],
    mistakes: ['Oberkörper rotiert mit.', 'Hantel zur Schulter statt zur Hüfte ziehen.'],
    startHint: 'Starte mit 10–14 kg und gehe zur nächstschwereren Hantel (+2 kg), wenn alle Sätze am oberen Ende sind.'
  },
  {
    id: 'barbell-row', name: 'Langhantelrudern (vorgebeugt)', muscle: 'Rücken', secondary: ['Bizeps', 'Schultern', 'Unterarme'],
    equipment: 'Langhantel', type: 'weight', level: 'anfaenger', repRange: '6-10',
    aliases: ['Barbell Row', 'Vorgebeugtes Rudern'],
    tips: [
      'Hüftbreit stehen, Knie leicht gebeugt, Oberkörper aus der Hüfte ca. 45° nach vorn.',
      'Rücken gerade, Bauch fest.',
      'Stange zum Bauchnabel ziehen, Ellbogen nach hinten.',
      'Kontrolliert ablassen, ohne dass der Oberkörper hochkommt.'
    ],
    mistakes: ['Runder unterer Rücken.', 'Oberkörper richtet sich bei jeder Wdh. auf.'],
    startHint: 'Starte mit der leeren Stange (20 kg) oder 30 kg und steigere in 2,5-kg-Schritten.'
  },
  {
    id: 't-bar-row', name: 'T-Bar-Rudern', muscle: 'Rücken', secondary: ['Bizeps', 'Schultern'],
    equipment: 'Maschine', type: 'weight', level: 'fortgeschritten', repRange: '8-12',
    aliases: ['T-Bar Row', 'T-Stange'],
    tips: [
      'Wenn vorhanden: Variante mit Brustauflage nutzen.',
      'Rücken gerade, Brust raus.',
      'Griffe Richtung Bauch ziehen, Schulterblätter zusammen.',
      'Gewicht kontrolliert ablassen.'
    ],
    mistakes: ['Ruckartiges Hochreißen mit Rundrücken.'],
    startHint: 'Starte mit einer Scheibe (10 kg) und steigere in 2,5-kg-Schritten.'
  },
  {
    id: 'deadlift', name: 'Kreuzheben (Langhantel)', muscle: 'Rücken', secondary: ['Po', 'Beine', 'Unterarme'],
    equipment: 'Langhantel', type: 'weight', level: 'anfaenger', repRange: '5-8',
    aliases: ['Deadlift', 'Kreuzheben'],
    tips: [
      'Stange über der Fußmitte, hüftbreit stehen, schulterbreit greifen.',
      'Rücken gerade, Brust raus, Stange vor dem Heben „vorspannen“.',
      'Mit den Beinen den Boden wegdrücken, Stange nah am Körper führen.',
      'Oben Hüfte strecken – nicht nach hinten überlehnen.'
    ],
    mistakes: ['Runder unterer Rücken.', 'Hüfte schießt zuerst hoch, die Stange bleibt liegen.'],
    startHint: 'Starte mit 40 kg (Stange + 2 × 10-kg-Scheiben auf Bodenhöhe) und steigere in 2,5–5-kg-Schritten. Technik zuerst mit wenig Gewicht festigen.'
  },
  {
    id: 'back-extension', name: 'Rückenstrecker (Hyperextension)', muscle: 'Rücken', secondary: ['Po', 'Beine'],
    equipment: 'Körpergewicht', type: 'bodyweight', level: 'anfaenger', repRange: '10-15',
    aliases: ['Hyperextension', 'Back Extension', 'Rückenstrecken'],
    tips: [
      'Polster knapp unter dem Hüftknochen einstellen.',
      'Oberkörper mit geradem Rücken nach unten senken.',
      'Bis zur geraden Linie aufrichten – nicht überstrecken.',
      'Später: Hantelscheibe vor der Brust halten.'
    ],
    mistakes: ['Oben ins Hohlkreuz schnellen.'],
    startHint: 'Starte ohne Zusatzgewicht. Wenn 15 locker gehen, eine 5-kg-Scheibe vor die Brust nehmen.'
  },
  {
    id: 'back-extension-machine', name: 'Rückenstrecker-Maschine', muscle: 'Rücken', secondary: ['Po'],
    equipment: 'Maschine', type: 'weight', level: 'anfaenger', repRange: '10-15',
    aliases: ['Lower Back Machine', 'Rückenmaschine'],
    tips: [
      'Polster auf Höhe der Schulterblätter einstellen.',
      'Langsam nach hinten drücken, bis der Oberkörper gerade ist.',
      'Kontrolliert zurück, ohne Schwung.',
      'Moderates Gewicht – hier geht es um saubere Bewegung.'
    ],
    mistakes: ['Zu schwer und ruckartig.'],
    startHint: 'Starte sehr leicht und steigere langsam in kleinen Stufen.'
  },
  {
    id: 'straight-arm-pulldown', name: 'Überzüge am Kabel (gestreckte Arme)', muscle: 'Rücken', secondary: ['Trizeps'],
    equipment: 'Kabelzug', type: 'weight', level: 'anfaenger', repRange: '10-15',
    aliases: ['Straight Arm Pulldown', 'Pullover Kabel'],
    tips: [
      'Stange oder Seil am oberen Kabel, leicht nach vorn gebeugt stehen.',
      'Arme fast gestreckt, in einem Bogen zu den Oberschenkeln ziehen.',
      'Spür den Lat – nicht den Trizeps drücken lassen.',
      'Langsam zurück, bis die Arme auf Kopfhöhe sind.'
    ],
    mistakes: ['Ellbogen beugen und strecken.'],
    startHint: 'Leicht starten (10–15 kg), Gefühl für den Lat ist wichtiger als Gewicht.'
  },
  {
    id: 'shrug', name: 'Shrugs (Kurzhantel)', muscle: 'Rücken', secondary: ['Unterarme'],
    equipment: 'Kurzhantel', type: 'weight', level: 'anfaenger', repRange: '10-15',
    aliases: ['Schulterheben', 'Nacken', 'Trapez'],
    tips: [
      'Aufrecht stehen, Hanteln seitlich am Körper.',
      'Schultern gerade nach oben Richtung Ohren ziehen.',
      'Oben 1 Sekunde halten.',
      'Langsam absenken – nicht mit den Schultern kreisen.'
    ],
    mistakes: ['Schultern rollen statt gerade heben.'],
    startHint: 'Starte mit 2 × 14–16 kg und steigere zur nächsten Hantel (+2 kg).'
  },

  // ───────────── SCHULTERN ─────────────
  {
    id: 'shoulder-press-machine', name: 'Schulterpresse (Maschine)', muscle: 'Schultern', secondary: ['Trizeps'],
    equipment: 'Maschine', type: 'weight', level: 'anfaenger', repRange: '8-12',
    aliases: ['Shoulder Press', 'Schulterdrückmaschine'],
    tips: [
      'Sitz so einstellen, dass die Griffe etwa auf Schulterhöhe starten.',
      'Rücken fest an der Lehne, Bauch angespannt.',
      'Nach oben drücken, Arme nicht ganz durchstrecken.',
      'Kontrolliert ablassen bis etwa Kinnhöhe.'
    ],
    mistakes: ['Hohlkreuz und Rücken löst sich von der Lehne.'],
    startHint: 'Starte leicht mit 12 sauberen Wdh. und 2–3 Wdh. Reserve, dann um eine Stufe steigern.'
  },
  {
    id: 'db-shoulder-press', name: 'Schulterdrücken (Kurzhantel, sitzend)', muscle: 'Schultern', secondary: ['Trizeps'],
    equipment: 'Kurzhantel', type: 'weight', level: 'anfaenger', repRange: '8-12',
    aliases: ['Dumbbell Shoulder Press', 'KH Schulterdrücken'],
    tips: [
      'Lehne fast senkrecht (ca. 80°), Rücken fest angelehnt.',
      'Hanteln auf Schulterhöhe, Ellbogen leicht vor dem Körper.',
      'Über den Kopf drücken, oben nicht zusammenschlagen.',
      'Langsam bis Ohrhöhe oder etwas tiefer ablassen.'
    ],
    mistakes: ['Hohlkreuz, um das Gewicht hochzubekommen.'],
    startHint: 'Starte mit 2 × 6–10 kg und steigere zur nächstschwereren Hantel (+2 kg).'
  },
  {
    id: 'overhead-press', name: 'Schulterdrücken stehend (Langhantel)', muscle: 'Schultern', secondary: ['Trizeps', 'Bauch'],
    equipment: 'Langhantel', type: 'weight', level: 'anfaenger', repRange: '6-10',
    aliases: ['Overhead Press', 'Military Press', 'OHP'],
    tips: [
      'Stange auf der oberen Brust, Griff knapp schulterbreit, Unterarme senkrecht.',
      'Po und Bauch fest anspannen – Rumpf bleibt stabil.',
      'Stange gerade nach oben drücken, Kopf kurz nach hinten nehmen und dann „durch das Fenster“.',
      'Oben Stange über der Fußmitte.'
    ],
    mistakes: ['Starkes Hohlkreuz.', 'Schwung aus den Beinen holen.'],
    startHint: 'Starte mit der leeren Stange (20 kg). Hier gehen die Fortschritte langsamer – auch 1,25-kg-Scheiben pro Seite sind okay.'
  },
  {
    id: 'lateral-raise', name: 'Seitheben (Kurzhantel)', muscle: 'Schultern', secondary: [],
    equipment: 'Kurzhantel', type: 'weight', level: 'anfaenger', repRange: '12-15',
    aliases: ['Lateral Raise', 'Seitheben'],
    tips: [
      'Leicht nach vorn geneigt stehen, Ellbogen minimal gebeugt.',
      'Arme seitlich bis etwa Schulterhöhe heben.',
      'Führe mit den Ellbogen, nicht mit den Händen.',
      'Langsam absenken (2–3 Sekunden).'
    ],
    mistakes: ['Zu schwer und mit Schwung aus dem Oberkörper.', 'Schultern hochziehen.'],
    startHint: 'Klein anfangen: 2 × 4–6 kg sind für die meisten Anfänger richtig. Lieber sauber als schwer.'
  },
  {
    id: 'cable-lateral-raise', name: 'Seitheben am Kabelzug', muscle: 'Schultern', secondary: [],
    equipment: 'Kabelzug', type: 'weight', level: 'anfaenger', repRange: '12-15',
    aliases: ['Cable Lateral Raise', 'Seitheben Kabel'],
    tips: [
      'Rolle ganz unten, seitlich zum Kabelzug stehen.',
      'Griff mit der vom Kabel abgewandten Hand nehmen.',
      'Arm seitlich bis Schulterhöhe heben, Ellbogen leicht gebeugt.',
      'Gleichmäßige Spannung – langsam zurück.'
    ],
    mistakes: ['Mit dem Oberkörper wegkippen, um Schwung zu holen.'],
    startHint: 'Starte mit der kleinsten Stufe (oft 2,5–5 kg).'
  },
  {
    id: 'lateral-raise-machine', name: 'Seitheben-Maschine', muscle: 'Schultern', secondary: [],
    equipment: 'Maschine', type: 'weight', level: 'anfaenger', repRange: '12-15',
    aliases: ['Lateral Raise Machine'],
    tips: [
      'Sitz so einstellen, dass die Drehachse auf Schulterhöhe liegt.',
      'Arme gegen die Polster seitlich nach oben drücken.',
      'Bis etwa Schulterhöhe heben.',
      'Schultern unten lassen, langsam zurück.'
    ],
    mistakes: ['Sitz falsch eingestellt.'],
    startHint: 'Leicht starten und in kleinen Stufen steigern.'
  },
  {
    id: 'reverse-pec-deck', name: 'Reverse Butterfly (Maschine)', muscle: 'Schultern', secondary: ['Rücken'],
    equipment: 'Maschine', type: 'weight', level: 'anfaenger', repRange: '12-15',
    aliases: ['Reverse Fly', 'Reverse Pec Deck', 'Hintere Schulter'],
    tips: [
      'Mit der Brust zum Polster sitzen, Griffe auf Schulterhöhe.',
      'Arme leicht gebeugt nach hinten außen führen.',
      'Hintere Schulter arbeiten lassen, nicht die Schulterblätter maximal zusammenziehen.',
      'Kontrolliert zurück.'
    ],
    mistakes: ['Zu schwer, dadurch Schwung und Teilbewegung.'],
    startHint: 'Leicht starten – die hintere Schulter ist ein kleiner Muskel.'
  },
  {
    id: 'face-pull', name: 'Face Pulls (Kabelzug)', muscle: 'Schultern', secondary: ['Rücken'],
    equipment: 'Kabelzug', type: 'weight', level: 'anfaenger', repRange: '12-15',
    aliases: ['Face Pull', 'Seil zum Gesicht'],
    tips: [
      'Seil auf Kopf- bis Brusthöhe einhängen.',
      'Seil Richtung Stirn ziehen, Hände dabei auseinander.',
      'Ellbogen hoch, am Ende Daumen nach hinten drehen.',
      'Kurz halten, dann langsam zurück.'
    ],
    mistakes: ['Zu schwer – Oberkörper lehnt sich weit zurück.'],
    startHint: 'Starte leicht (10–15 kg). Super für Schultergesundheit und Haltung.'
  },
  {
    id: 'front-raise', name: 'Frontheben (Kurzhantel)', muscle: 'Schultern', secondary: [],
    equipment: 'Kurzhantel', type: 'weight', level: 'anfaenger', repRange: '10-15',
    aliases: ['Front Raise', 'Frontheben'],
    tips: [
      'Hanteln vor den Oberschenkeln, Ellbogen leicht gebeugt.',
      'Arme nach vorne bis Schulterhöhe heben.',
      'Kein Schwung aus dem Oberkörper.',
      'Langsam absenken.'
    ],
    mistakes: ['Weit über Schulterhöhe heben und zurücklehnen.'],
    startHint: 'Leicht starten (2 × 4–6 kg). Die vordere Schulter wird beim Drücken schon viel trainiert.'
  },
  {
    id: 'rear-delt-fly', name: 'Vorgebeugtes Seitheben (Kurzhantel)', muscle: 'Schultern', secondary: ['Rücken'],
    equipment: 'Kurzhantel', type: 'weight', level: 'anfaenger', repRange: '12-15',
    aliases: ['Rear Delt Fly', 'Reverse Fly Kurzhantel'],
    tips: [
      'Oberkörper fast parallel zum Boden, Rücken gerade.',
      'Arme leicht gebeugt seitlich nach außen heben.',
      'Bewegung aus der hinteren Schulter.',
      'Langsam absenken.'
    ],
    mistakes: ['Oberkörper richtet sich auf und es wird Rudern.'],
    startHint: 'Leicht starten: 2 × 3–5 kg.'
  },
  {
    id: 'band-pull-apart', name: 'Band Pull-Aparts', muscle: 'Schultern', secondary: ['Rücken'],
    equipment: 'Band', type: 'bodyweight', level: 'anfaenger', repRange: '15-20',
    aliases: ['Pull Apart', 'Band auseinanderziehen'],
    tips: [
      'Band schulterbreit greifen, Arme gestreckt auf Brusthöhe.',
      'Band auseinanderziehen, bis es die Brust berührt.',
      'Schultern unten halten.',
      'Gute Aufwärmübung vor Drück-Übungen.'
    ],
    mistakes: ['Schultern Richtung Ohren ziehen.'],
    startHint: 'Mit einem leichten Band starten. Enger greifen macht es schwerer.'
  },

  // ───────────── BIZEPS ─────────────
  {
    id: 'barbell-curl', name: 'Langhantel-Curls', muscle: 'Bizeps', secondary: ['Unterarme'],
    equipment: 'Langhantel', type: 'weight', level: 'anfaenger', repRange: '8-12',
    aliases: ['Barbell Curl', 'Bizepscurls'],
    tips: [
      'Schulterbreiter Untergriff, Ellbogen seitlich am Körper.',
      'Stange in einem Bogen bis vor die Schultern curlen.',
      'Oberkörper bleibt ruhig – kein Schwung.',
      'Langsam absenken bis die Arme gestreckt sind.'
    ],
    mistakes: ['Mit dem Rücken schwingen.', 'Ellbogen wandern nach vorne.'],
    startHint: 'Leere Stange (20 kg) kann am Anfang schon schwer sein – sonst SZ-Stange oder Kurzhanteln nutzen.'
  },
  {
    id: 'ez-bar-curl', name: 'SZ-Curls', muscle: 'Bizeps', secondary: ['Unterarme'],
    equipment: 'SZ-Stange', type: 'weight', level: 'anfaenger', repRange: '8-12',
    aliases: ['EZ Bar Curl', 'SZ Stange Curl'],
    tips: [
      'An den inneren Schrägen der SZ-Stange greifen – schont die Handgelenke.',
      'Ellbogen am Körper fixiert.',
      'Hoch curlen und oben kurz anspannen.',
      'Kontrolliert ablassen.'
    ],
    mistakes: ['Halbe Bewegung unten.'],
    startHint: 'SZ-Stangen wiegen meist 7–10 kg. Starte mit der Stange plus kleinen Scheiben und steigere in 2,5-kg-Schritten.'
  },
  {
    id: 'db-curl', name: 'Kurzhantel-Curls', muscle: 'Bizeps', secondary: ['Unterarme'],
    equipment: 'Kurzhantel', type: 'weight', level: 'anfaenger', repRange: '8-12',
    aliases: ['Dumbbell Curl', 'Bizeps Kurzhantel'],
    tips: [
      'Hanteln seitlich, Handflächen zeigen nach vorn.',
      'Abwechselnd oder gleichzeitig curlen, Ellbogen bleiben am Körper.',
      'Oben die kleine Finger leicht nach außen drehen.',
      'Langsam bis zur Streckung absenken.'
    ],
    mistakes: ['Schwung aus der Hüfte.'],
    startHint: 'Starte mit 2 × 6–10 kg und gehe zur nächstschwereren Hantel (+2 kg).'
  },
  {
    id: 'hammer-curl', name: 'Hammer-Curls (Kurzhantel)', muscle: 'Bizeps', secondary: ['Unterarme'],
    equipment: 'Kurzhantel', type: 'weight', level: 'anfaenger', repRange: '8-12',
    aliases: ['Hammer Curl', 'Hammercurls'],
    tips: [
      'Neutraler Griff: Handflächen zeigen zueinander.',
      'Ellbogen fest am Körper.',
      'Hantel bis vor die Schulter heben.',
      'Kontrolliert absenken.'
    ],
    mistakes: ['Ellbogen schieben nach vorne.'],
    startHint: 'Meist etwas schwerer als normale Curls möglich – starte mit 2 × 8–10 kg.'
  },
  {
    id: 'cable-curl', name: 'Bizeps-Curls am Kabelzug', muscle: 'Bizeps', secondary: ['Unterarme'],
    equipment: 'Kabelzug', type: 'weight', level: 'anfaenger', repRange: '10-15',
    aliases: ['Cable Curl', 'Kabelcurls'],
    tips: [
      'Gerade Stange oder SZ-Griff an der unteren Rolle.',
      'Ellbogen seitlich am Körper fixieren.',
      'Hoch curlen, oben kurz anspannen.',
      'Langsam ablassen – das Kabel hält die Spannung konstant.'
    ],
    mistakes: ['Zu nah am Kabelzug stehen und mit dem Körper ziehen.'],
    startHint: 'Starte mit 10–15 kg und steigere um die kleinste Stufe.'
  },
  {
    id: 'preacher-curl-machine', name: 'Bizepsmaschine (Scott-Curl)', muscle: 'Bizeps', secondary: [],
    equipment: 'Maschine', type: 'weight', level: 'anfaenger', repRange: '10-12',
    aliases: ['Preacher Curl', 'Scottcurl', 'Bizeps Maschine'],
    tips: [
      'Sitz so einstellen, dass die Achsel fest am oberen Polsterrand liegt.',
      'Oberarme komplett auf dem Polster.',
      'Hoch curlen und kurz halten.',
      'Langsam bis fast zur Streckung zurück.'
    ],
    mistakes: ['Unten ruckartig ins Gewicht fallen lassen.'],
    startHint: 'Starte leicht mit 12 sauberen Wdh., dann um eine Stufe steigern.'
  },
  {
    id: 'incline-db-curl', name: 'Schrägbank-Curls (Kurzhantel)', muscle: 'Bizeps', secondary: [],
    equipment: 'Kurzhantel', type: 'weight', level: 'fortgeschritten', repRange: '8-12',
    aliases: ['Incline Curl'],
    tips: [
      'Bank auf ca. 45–60°, Arme hängen senkrecht nach unten.',
      'Ellbogen bleiben hinter dem Körper.',
      'Hoch curlen, ohne die Schultern nach vorne zu bringen.',
      'Unten volle Dehnung.'
    ],
    mistakes: ['Ellbogen wandern nach vorne.'],
    startHint: 'Leichter als normale Curls – starte mit 2 × 6–8 kg.'
  },

  // ───────────── TRIZEPS ─────────────
  {
    id: 'triceps-pushdown', name: 'Trizepsdrücken am Kabel', muscle: 'Trizeps', secondary: [],
    equipment: 'Kabelzug', type: 'weight', level: 'anfaenger', repRange: '10-15',
    aliases: ['Triceps Pushdown', 'Trizeps Seil', 'Pushdown'],
    tips: [
      'Seil oder Stange an der oberen Rolle, aufrecht stehen.',
      'Ellbogen seitlich am Körper fixieren.',
      'Nach unten drücken, bis die Arme gestreckt sind – mit Seil unten auseinanderziehen.',
      'Langsam bis etwa 90° zurück.'
    ],
    mistakes: ['Ellbogen wandern nach vorne und hinten.', 'Mit dem Oberkörper mitdrücken.'],
    startHint: 'Starte mit 10–20 kg und steigere um die kleinste Stufe.'
  },
  {
    id: 'overhead-cable-extension', name: 'Trizeps-Überkopfstrecken am Kabel', muscle: 'Trizeps', secondary: [],
    equipment: 'Kabelzug', type: 'weight', level: 'anfaenger', repRange: '10-15',
    aliases: ['Overhead Triceps Extension', 'Überkopf Trizeps'],
    tips: [
      'Seil an der unteren oder mittleren Rolle, mit dem Rücken zum Kabelzug.',
      'Ellbogen zeigen nach vorne/oben und bleiben fixiert.',
      'Seil über den Kopf nach vorne oben strecken.',
      'Langsam zurück in die Dehnung.'
    ],
    mistakes: ['Ellbogen gehen weit auseinander.'],
    startHint: 'Starte leicht (10–15 kg) – die gedehnte Position ist ungewohnt.'
  },
  {
    id: 'skull-crusher', name: 'Stirndrücken (SZ-Stange)', muscle: 'Trizeps', secondary: [],
    equipment: 'SZ-Stange', type: 'weight', level: 'anfaenger', repRange: '8-12',
    aliases: ['Skull Crusher', 'French Press', 'Stirndrücken'],
    tips: [
      'Auf der Flachbank liegen, SZ-Stange über der Brust.',
      'Nur die Unterarme bewegen: Stange zur Stirn bzw. knapp hinter den Kopf senken.',
      'Ellbogen zeigen nach oben und bleiben schulterbreit.',
      'Kraftvoll zurück nach oben strecken.'
    ],
    mistakes: ['Ellbogen fallen nach außen.', 'Zu schwer und unkontrolliert.'],
    startHint: 'Starte mit der leeren SZ-Stange und steigere in 2,5-kg-Schritten.'
  },
  {
    id: 'db-overhead-extension', name: 'Trizeps-Überkopfstrecken (Kurzhantel)', muscle: 'Trizeps', secondary: [],
    equipment: 'Kurzhantel', type: 'weight', level: 'anfaenger', repRange: '10-12',
    aliases: ['Dumbbell Overhead Extension'],
    tips: [
      'Sitzend mit Lehne, eine Hantel mit beiden Händen über dem Kopf.',
      'Hinter den Kopf absenken, Ellbogen zeigen nach vorne.',
      'Wieder nach oben strecken.',
      'Rumpf fest, kein Hohlkreuz.'
    ],
    mistakes: ['Ellbogen weit nach außen.'],
    startHint: 'Starte mit 8–12 kg und steigere zur nächsten Hantel (+2 kg).'
  },
  {
    id: 'dips-machine', name: 'Dip-Maschine (Trizeps)', muscle: 'Trizeps', secondary: ['Brust', 'Schultern'],
    equipment: 'Maschine', type: 'weight', level: 'anfaenger', repRange: '8-12',
    aliases: ['Dip Machine', 'Trizepsmaschine', 'Seated Dip'],
    tips: [
      'Sitz so einstellen, dass die Griffe auf Höhe der unteren Brust starten.',
      'Oberkörper aufrecht, Ellbogen nah am Körper.',
      'Nach unten drücken bis die Arme fast gestreckt sind.',
      'Kontrolliert zurück.'
    ],
    mistakes: ['Schultern ziehen nach vorne oben.'],
    startHint: 'Starte mit 12 sauberen Wdh. und 2–3 Wdh. Reserve.'
  },
  {
    id: 'bench-dips', name: 'Bankdips', muscle: 'Trizeps', secondary: ['Brust', 'Schultern'],
    equipment: 'Körpergewicht', type: 'bodyweight', level: 'anfaenger', repRange: '8-15',
    aliases: ['Bench Dips', 'Dips an der Bank'],
    tips: [
      'Hände schulterbreit hinter dir auf der Bank, Finger nach vorn.',
      'Po nah an der Bank, Beine gebeugt (leichter) oder gestreckt (schwerer).',
      'Absenken, bis die Oberarme fast parallel zum Boden sind.',
      'Nicht zu tief – Schultern schonen.'
    ],
    mistakes: ['Zu tief gehen.', 'Po entfernt sich von der Bank.'],
    startHint: 'Mit gebeugten Beinen starten, später Beine strecken.'
  },
  {
    id: 'close-grip-bench', name: 'Enges Bankdrücken (Langhantel)', muscle: 'Trizeps', secondary: ['Brust', 'Schultern'],
    equipment: 'Langhantel', type: 'weight', level: 'fortgeschritten', repRange: '6-10',
    aliases: ['Close Grip Bench Press'],
    tips: [
      'Griff etwa schulterbreit – nicht enger.',
      'Ellbogen nah am Körper führen.',
      'Stange zur unteren Brust senken.',
      'Schulterblätter zurück wie beim normalen Bankdrücken.'
    ],
    mistakes: ['Zu enger Griff – belastet die Handgelenke.'],
    startHint: 'Starte mit der leeren Stange (20 kg) und steigere in 2,5-kg-Schritten.'
  },

  // ───────────── BEINE ─────────────
  {
    id: 'squat', name: 'Kniebeugen (Langhantel)', muscle: 'Beine', secondary: ['Po', 'Rücken', 'Bauch'],
    equipment: 'Langhantel', type: 'weight', level: 'anfaenger', repRange: '6-10',
    aliases: ['Squat', 'Kniebeuge', 'Back Squat'],
    tips: [
      'Stange auf dem oberen Rücken (nicht auf dem Nacken), schulterbreit stehen, Zehen leicht nach außen.',
      'Tief einatmen und Bauch fest machen, bevor du runtergehst.',
      'Hüfte nach hinten unten, Knie folgen der Richtung der Zehen.',
      'So tief, wie der Rücken gerade bleibt – ideal Oberschenkel mindestens parallel.'
    ],
    mistakes: ['Knie fallen nach innen.', 'Fersen heben ab oder der Rücken rundet sich unten.'],
    startHint: 'Starte mit der leeren Stange (20 kg) und steigere in 2,5-kg-Schritten. Safety-Stangen im Rack auf passende Höhe stellen.'
  },
  {
    id: 'goblet-squat', name: 'Goblet Squat (Kurzhantel)', muscle: 'Beine', secondary: ['Po', 'Bauch'],
    equipment: 'Kurzhantel', type: 'weight', level: 'anfaenger', repRange: '8-12',
    aliases: ['Goblet Kniebeuge'],
    tips: [
      'Hantel senkrecht vor der Brust halten, Ellbogen nach unten.',
      'Schulterbreit stehen, aufrecht bleiben.',
      'Zwischen die Knie runter setzen, Knie nach außen drücken.',
      'Über die ganze Fußsohle hochdrücken.'
    ],
    mistakes: ['Oberkörper kippt nach vorne.', 'Fersen heben ab.'],
    startHint: 'Perfekt zum Lernen der Kniebeuge. Starte mit 10–16 kg und steigere zur nächsten Hantel (+2 kg).'
  },
  {
    id: 'leg-press', name: 'Beinpresse', muscle: 'Beine', secondary: ['Po'],
    equipment: 'Maschine', type: 'weight', level: 'anfaenger', repRange: '10-12',
    aliases: ['Leg Press', 'Beinpresse 45°'],
    tips: [
      'Füße schulterbreit mittig auf die Platte, Rücken und Po fest am Polster.',
      'Platte langsam absenken, bis die Knie ca. 90° gebeugt sind (oder tiefer, solange der Po unten bleibt).',
      'Über die ganze Fußsohle wegdrücken.',
      'Oben Knie nicht komplett durchstrecken.'
    ],
    mistakes: ['Po hebt sich unten vom Polster ab (runder Rücken).', 'Knie durchschlagen oder nach innen fallen lassen.'],
    startHint: 'Starte mit einem Gewicht für 12 saubere Wdh. mit 2–3 Wdh. Reserve und steigere in 5-kg-Schritten – die Beine werden schnell stärker.'
  },
  {
    id: 'hack-squat', name: 'Hackenschmidt-Kniebeuge (Maschine)', muscle: 'Beine', secondary: ['Po'],
    equipment: 'Maschine', type: 'weight', level: 'anfaenger', repRange: '8-12',
    aliases: ['Hack Squat', 'Hackenschmidt'],
    tips: [
      'Schultern unter die Polster, Rücken fest an der Lehne.',
      'Füße schulterbreit, etwa mittig auf der Platte.',
      'Tief absenken, Knie folgen den Zehen.',
      'Kraftvoll über die ganze Fußsohle hochdrücken.'
    ],
    mistakes: ['Fersen heben ab.', 'Nur viertel Bewegungen.'],
    startHint: 'Der Schlitten hat ein Eigengewicht. Starte nur mit dem Schlitten und steigere in 5-kg-Schritten.'
  },
  {
    id: 'smith-squat', name: 'Kniebeugen (Smith-Maschine)', muscle: 'Beine', secondary: ['Po'],
    equipment: 'Smith-Maschine', type: 'weight', level: 'anfaenger', repRange: '8-12',
    aliases: ['Smith Machine Squat', 'Multipresse Kniebeuge'],
    tips: [
      'Füße etwas vor der Stange platzieren.',
      'Sicherheitsstopper knapp unter der tiefsten Position einstellen.',
      'Kontrolliert tief gehen, Rücken gerade.',
      'Über die ganze Fußsohle hochdrücken.'
    ],
    mistakes: ['Füße direkt unter der Stange – das stresst die Knie.'],
    startHint: 'Nur mit der Stange starten (Gewicht im Studio erfragen) und in 2,5-kg-Schritten steigern.'
  },
  {
    id: 'leg-extension', name: 'Beinstrecker (Maschine)', muscle: 'Beine', secondary: [],
    equipment: 'Maschine', type: 'weight', level: 'anfaenger', repRange: '10-15',
    aliases: ['Leg Extension', 'Quadrizeps Maschine'],
    tips: [
      'Rückenlehne so einstellen, dass die Knie an der Drehachse der Maschine liegen.',
      'Fußpolster knapp über dem Sprunggelenk.',
      'Beine strecken und oben kurz anspannen.',
      'Langsam absenken, Gewicht nicht aufschlagen lassen.'
    ],
    mistakes: ['Mit Schwung arbeiten und den Po anheben.'],
    startHint: 'Starte leicht mit 15 sauberen Wdh. und steigere um eine Stufe.'
  },
  {
    id: 'lying-leg-curl', name: 'Beinbeuger liegend (Maschine)', muscle: 'Beine', secondary: ['Waden'],
    equipment: 'Maschine', type: 'weight', level: 'anfaenger', repRange: '10-12',
    aliases: ['Lying Leg Curl', 'Leg Curl', 'Beinbeuger'],
    tips: [
      'Knie knapp unterhalb der Polsterkante, Polster über den Fersen/Achillessehne.',
      'Hüfte fest auf das Polster drücken.',
      'Fersen Richtung Po ziehen, oben kurz halten.',
      'Langsam strecken.'
    ],
    mistakes: ['Hüfte hebt sich ab und der Rücken macht Hohlkreuz.'],
    startHint: 'Starte leicht mit 12 sauberen Wdh. und steigere um eine Stufe.'
  },
  {
    id: 'seated-leg-curl', name: 'Beinbeuger sitzend (Maschine)', muscle: 'Beine', secondary: ['Waden'],
    equipment: 'Maschine', type: 'weight', level: 'anfaenger', repRange: '10-12',
    aliases: ['Seated Leg Curl', 'Beinbeuger'],
    tips: [
      'Knie an der Drehachse, Oberschenkelpolster fest einstellen.',
      'Oberkörper leicht nach vorne lehnen – verstärkt die Dehnung.',
      'Fersen nach unten hinten ziehen.',
      'Langsam zurück bis zur Streckung.'
    ],
    mistakes: ['Oberschenkelpolster zu locker.'],
    startHint: 'Starte leicht mit 12 sauberen Wdh. und steigere um eine Stufe.'
  },
  {
    id: 'romanian-deadlift', name: 'Rumänisches Kreuzheben (Langhantel)', muscle: 'Beine', secondary: ['Po', 'Rücken'],
    equipment: 'Langhantel', type: 'weight', level: 'anfaenger', repRange: '8-10',
    aliases: ['Romanian Deadlift', 'RDL', 'Rumänisches Kreuzheben'],
    tips: [
      'Hüftbreit stehen, Knie leicht gebeugt und fixiert.',
      'Hüfte nach hinten schieben, Stange nah an den Beinen nach unten gleiten lassen.',
      'Runter bis du eine starke Dehnung hinten im Oberschenkel spürst (meist Mitte Schienbein).',
      'Mit dem Po nach vorne zurück in den Stand.'
    ],
    mistakes: ['Runder Rücken.', 'Knie beugen immer mehr – dann wird es normales Kreuzheben.'],
    startHint: 'Starte mit der leeren Stange (20 kg) bis 30 kg und steigere in 2,5-kg-Schritten.'
  },
  {
    id: 'db-romanian-deadlift', name: 'Rumänisches Kreuzheben (Kurzhantel)', muscle: 'Beine', secondary: ['Po', 'Rücken'],
    equipment: 'Kurzhantel', type: 'weight', level: 'anfaenger', repRange: '8-12',
    aliases: ['Dumbbell RDL', 'KH Kreuzheben'],
    tips: [
      'Hanteln vor den Oberschenkeln, Knie leicht gebeugt.',
      'Hüfte nach hinten, Hanteln nah an den Beinen nach unten.',
      'Rücken bleibt gerade, Blick leicht nach unten.',
      'Po anspannen und aufrichten.'
    ],
    mistakes: ['Hanteln weit vor dem Körper.', 'Rundrücken.'],
    startHint: 'Starte mit 2 × 10–14 kg und steigere zur nächsten Hantel (+2 kg).'
  },
  {
    id: 'walking-lunge', name: 'Ausfallschritte (Kurzhantel)', muscle: 'Beine', secondary: ['Po'],
    equipment: 'Kurzhantel', type: 'weight', level: 'anfaenger', repRange: '8-12',
    aliases: ['Lunges', 'Ausfallschritt', 'Walking Lunges'],
    tips: [
      'Großer Schritt nach vorne, Oberkörper aufrecht.',
      'Hinteres Knie Richtung Boden senken.',
      'Vorderes Knie bleibt stabil über dem Fuß.',
      'Wdh. pro Bein zählen.'
    ],
    mistakes: ['Zu kleine Schritte – Ferse hebt ab.', 'Knie kippt nach innen.'],
    startHint: 'Erst ohne Gewicht üben, dann mit 2 × 6–10 kg.'
  },
  {
    id: 'bulgarian-split-squat', name: 'Bulgarian Split Squat', muscle: 'Beine', secondary: ['Po'],
    equipment: 'Kurzhantel', type: 'weight', level: 'fortgeschritten', repRange: '8-12',
    aliases: ['Bulgarische Kniebeuge', 'Split Squat'],
    tips: [
      'Hinterer Fuß auf der Bank, vorderer Fuß ein gutes Stück vor der Bank.',
      'Senkrecht nach unten gehen, bis das hintere Knie fast den Boden berührt.',
      'Über das vordere Bein hochdrücken.',
      'Wdh. pro Bein zählen.'
    ],
    mistakes: ['Vorderer Fuß zu nah an der Bank.'],
    startHint: 'Zuerst ohne Gewicht, dann mit leichten Kurzhanteln (2 × 6–8 kg).'
  },
  {
    id: 'bodyweight-squat', name: 'Kniebeugen (Körpergewicht)', muscle: 'Beine', secondary: ['Po'],
    equipment: 'Körpergewicht', type: 'bodyweight', level: 'anfaenger', repRange: '15-20',
    aliases: ['Air Squat', 'Kniebeuge ohne Gewicht'],
    tips: [
      'Schulterbreit stehen, Arme nach vorne zum Ausbalancieren.',
      'Hüfte nach hinten unten, Brust raus.',
      'So tief wie möglich mit geradem Rücken.',
      'Super zum Aufwärmen vor Kniebeugen oder Beinpresse.'
    ],
    mistakes: ['Knie fallen nach innen.'],
    startHint: 'Wenn 20 locker gehen, wechsle zum Goblet Squat.'
  },
  {
    id: 'step-up', name: 'Step-ups (Kurzhantel)', muscle: 'Beine', secondary: ['Po'],
    equipment: 'Kurzhantel', type: 'weight', level: 'anfaenger', repRange: '8-12',
    aliases: ['Step Up', 'Aufsteiger'],
    tips: [
      'Ganzen Fuß auf eine stabile Bank oder Box stellen.',
      'Mit dem oberen Bein hochdrücken, hinteres Bein nur wenig abstoßen.',
      'Kontrolliert wieder absteigen.',
      'Wdh. pro Bein zählen.'
    ],
    mistakes: ['Vom unteren Bein abspringen.'],
    startHint: 'Ohne Gewicht starten, dann 2 × 6–10 kg.'
  },
  {
    id: 'adductor-machine', name: 'Adduktorenmaschine', muscle: 'Beine', secondary: [],
    equipment: 'Maschine', type: 'weight', level: 'anfaenger', repRange: '12-15',
    aliases: ['Adduktoren', 'Hip Adduction', 'Innenschenkel'],
    tips: [
      'Startweite so wählen, dass du eine angenehme Dehnung spürst.',
      'Beine kontrolliert zusammendrücken.',
      'Oberkörper aufrecht an der Lehne.',
      'Langsam öffnen, nicht zurückfedern lassen.'
    ],
    mistakes: ['Startweite zu groß eingestellt.'],
    startHint: 'Leicht starten mit 15 sauberen Wdh. und steigere um eine Stufe.'
  },

  // ───────────── PO ─────────────
  {
    id: 'hip-thrust', name: 'Hip Thrust (Langhantel)', muscle: 'Po', secondary: ['Beine'],
    equipment: 'Langhantel', type: 'weight', level: 'anfaenger', repRange: '8-12',
    aliases: ['Hip Thrust', 'Hüftstoß'],
    tips: [
      'Oberer Rücken an einer Bank, Stange mit Polster über der Hüfte.',
      'Füße hüftbreit, so dass die Schienbeine oben senkrecht sind.',
      'Hüfte nach oben drücken, bis Oberkörper und Oberschenkel eine Linie bilden.',
      'Oben Po fest anspannen, Kinn leicht zur Brust.'
    ],
    mistakes: ['Oben ins Hohlkreuz überstrecken statt den Po anzuspannen.'],
    startHint: 'Starte mit der leeren Stange (20 kg) plus Polster und steigere in 2,5–5-kg-Schritten.'
  },
  {
    id: 'glute-bridge', name: 'Glute Bridge (Körpergewicht)', muscle: 'Po', secondary: ['Beine'],
    equipment: 'Körpergewicht', type: 'bodyweight', level: 'anfaenger', repRange: '12-20',
    aliases: ['Beckenheben', 'Glute Bridge'],
    tips: [
      'Auf dem Rücken liegen, Füße aufgestellt.',
      'Hüfte hochdrücken, bis Knie, Hüfte und Schultern eine Linie bilden.',
      'Oben 1–2 Sekunden Po anspannen.',
      'Langsam absenken.'
    ],
    mistakes: ['Aus dem unteren Rücken statt aus dem Po drücken.'],
    startHint: 'Wenn 20 leicht gehen: einbeinig oder mit Hantel auf der Hüfte.'
  },
  {
    id: 'glute-machine', name: 'Glute-Maschine (Hip Thrust)', muscle: 'Po', secondary: ['Beine'],
    equipment: 'Maschine', type: 'weight', level: 'anfaenger', repRange: '10-12',
    aliases: ['Glute Drive', 'Hip Thrust Maschine', 'Po Maschine'],
    tips: [
      'Gurt bzw. Polster über der Hüfte, Rücken an der Lehne.',
      'Füße hüftbreit aufstellen.',
      'Hüfte nach oben strecken, Po maximal anspannen.',
      'Kontrolliert absenken.'
    ],
    mistakes: ['Überstrecken im unteren Rücken.'],
    startHint: 'Starte leicht mit 12 sauberen Wdh. und steigere um eine Stufe.'
  },
  {
    id: 'abductor-machine', name: 'Abduktorenmaschine', muscle: 'Po', secondary: ['Beine'],
    equipment: 'Maschine', type: 'weight', level: 'anfaenger', repRange: '12-15',
    aliases: ['Abduktoren', 'Hip Abduction', 'Außenschenkel'],
    tips: [
      'Polster an der Außenseite der Knie.',
      'Beine kontrolliert nach außen drücken.',
      'Leicht nach vorne lehnen betont den Po stärker.',
      'Langsam schließen, Gewicht nicht aufschlagen lassen.'
    ],
    mistakes: ['Mit Schwung und zu viel Gewicht arbeiten.'],
    startHint: 'Leicht starten mit 15 sauberen Wdh. und steigere um eine Stufe.'
  },
  {
    id: 'cable-kickback', name: 'Kickbacks am Kabelzug', muscle: 'Po', secondary: ['Beine'],
    equipment: 'Kabelzug', type: 'weight', level: 'anfaenger', repRange: '12-15',
    aliases: ['Glute Kickback', 'Po Kickback'],
    tips: [
      'Fußschlaufe an der unteren Rolle, Oberkörper leicht nach vorne, festhalten.',
      'Bein gestreckt bzw. leicht gebeugt nach hinten führen.',
      'Oben Po anspannen, kein Hohlkreuz.',
      'Wdh. pro Bein zählen.'
    ],
    mistakes: ['Bein zu hoch reißen und ins Hohlkreuz gehen.'],
    startHint: 'Mit der kleinsten Stufe starten.'
  },

  // ───────────── WADEN ─────────────
  {
    id: 'standing-calf-raise', name: 'Wadenheben stehend (Maschine)', muscle: 'Waden', secondary: [],
    equipment: 'Maschine', type: 'weight', level: 'anfaenger', repRange: '10-15',
    aliases: ['Standing Calf Raise', 'Wadenmaschine'],
    tips: [
      'Fußballen auf die Kante, Fersen frei.',
      'Fersen tief absenken und unten 1 Sekunde dehnen.',
      'So hoch wie möglich auf die Zehenspitzen drücken.',
      'Knie bleiben gestreckt, aber nicht durchgedrückt.'
    ],
    mistakes: ['Wippen statt voller Bewegung.'],
    startHint: 'Starte mit einem Gewicht für 15 saubere Wdh. mit voller Bewegung und steigere um eine Stufe.'
  },
  {
    id: 'seated-calf-raise', name: 'Wadenheben sitzend (Maschine)', muscle: 'Waden', secondary: [],
    equipment: 'Maschine', type: 'weight', level: 'anfaenger', repRange: '12-15',
    aliases: ['Seated Calf Raise'],
    tips: [
      'Knie unter dem Polster, Fußballen auf der Kante.',
      'Fersen tief absenken, kurz halten.',
      'Maximal hochdrücken und oben anspannen.',
      'Trainiert vor allem den tiefen Wadenmuskel (Soleus).'
    ],
    mistakes: ['Zu schnell und nur halbe Bewegung.'],
    startHint: 'Leicht starten mit 15 sauberen Wdh. und steigere um eine Stufe.'
  },
  {
    id: 'leg-press-calf-raise', name: 'Wadenheben an der Beinpresse', muscle: 'Waden', secondary: [],
    equipment: 'Maschine', type: 'weight', level: 'anfaenger', repRange: '12-15',
    aliases: ['Calf Press', 'Wadendrücken'],
    tips: [
      'Fußballen auf den unteren Rand der Platte, Fersen frei.',
      'Beine gestreckt halten, Sicherung beachten.',
      'Platte mit den Fußballen wegdrücken und tief absenken.',
      'Langsam und kontrolliert.'
    ],
    mistakes: ['Füße rutschen von der Platte – immer sicher aufsetzen.'],
    startHint: 'Deutlich weniger Gewicht als bei der Beinpresse wählen und vorsichtig steigern.'
  },
  {
    id: 'bodyweight-calf-raise', name: 'Wadenheben an der Stufe', muscle: 'Waden', secondary: [],
    equipment: 'Körpergewicht', type: 'bodyweight', level: 'anfaenger', repRange: '15-25',
    aliases: ['Calf Raise', 'Wadenheben'],
    tips: [
      'Fußballen auf eine Stufe, irgendwo festhalten.',
      'Fersen tief absenken.',
      'So hoch wie möglich auf die Zehen.',
      'Schwerer: einbeinig oder mit Kurzhantel.'
    ],
    mistakes: ['Nur halbe Bewegung.'],
    startHint: 'Beidbeinig starten, später einbeinig.'
  },

  // ───────────── BAUCH ─────────────
  {
    id: 'crunch', name: 'Crunches', muscle: 'Bauch', secondary: [],
    equipment: 'Körpergewicht', type: 'bodyweight', level: 'anfaenger', repRange: '12-20',
    aliases: ['Crunch', 'Bauchpresse'],
    tips: [
      'Auf dem Rücken, Füße aufgestellt, Hände an den Schläfen.',
      'Oberkörper einrollen – Rippen Richtung Becken.',
      'Unterer Rücken bleibt am Boden.',
      'Langsam abrollen.'
    ],
    mistakes: ['Am Kopf ziehen.'],
    startHint: 'Wenn 20 locker gehen: Kabel-Crunches oder Bauchmaschine.'
  },
  {
    id: 'plank', name: 'Unterarmstütz (Plank)', muscle: 'Bauch', secondary: ['Schultern'],
    equipment: 'Körpergewicht', type: 'bodyweight', level: 'anfaenger', repRange: '20-60', unit: 'sec',
    aliases: ['Plank', 'Unterarmstütz'],
    tips: [
      'Ellbogen unter den Schultern, Körper eine gerade Linie.',
      'Po und Bauch fest anspannen, Becken leicht einrollen.',
      'Ruhig weiteratmen.',
      'Beenden, sobald die Hüfte durchhängt.'
    ],
    mistakes: ['Hüfte hängt durch oder Po ragt nach oben.'],
    startHint: 'Starte mit 3 × 20 Sekunden und steigere in 5-Sekunden-Schritten.'
  },
  {
    id: 'side-plank', name: 'Seitstütz', muscle: 'Bauch', secondary: ['Schultern'],
    equipment: 'Körpergewicht', type: 'bodyweight', level: 'anfaenger', repRange: '15-45', unit: 'sec',
    aliases: ['Side Plank', 'Seitlicher Unterarmstütz'],
    tips: [
      'Ellbogen unter der Schulter, Füße übereinander.',
      'Hüfte hoch, Körper bildet eine Linie.',
      'Zeit pro Seite zählen.',
      'Leichter: unteres Knie ablegen.'
    ],
    mistakes: ['Hüfte sackt ab.'],
    startHint: 'Starte mit 15–20 Sekunden pro Seite.'
  },
  {
    id: 'dead-bug', name: 'Dead Bug', muscle: 'Bauch', secondary: [],
    equipment: 'Körpergewicht', type: 'bodyweight', level: 'anfaenger', repRange: '8-12',
    aliases: ['Toter Käfer'],
    tips: [
      'Rückenlage, Arme senkrecht nach oben, Knie 90° über der Hüfte.',
      'Unteren Rücken aktiv in den Boden drücken.',
      'Gegenüberliegenden Arm und Bein langsam strecken.',
      'Wdh. pro Seite zählen, ruhig ausatmen.'
    ],
    mistakes: ['Rücken hebt sich ins Hohlkreuz.'],
    startHint: 'Langsam und sauber – Tempo macht es nicht besser.'
  },
  {
    id: 'hanging-knee-raise', name: 'Knieheben hängend', muscle: 'Bauch', secondary: ['Unterarme'],
    equipment: 'Körpergewicht', type: 'bodyweight', level: 'anfaenger', repRange: '8-15',
    aliases: ['Hanging Knee Raise', 'Knieheben', 'Captain’s Chair'],
    tips: [
      'An der Stange hängen oder Unterarme in die Knieheben-Station.',
      'Knie Richtung Brust ziehen und das Becken einrollen.',
      'Ohne Schwung absenken.',
      'Schwerer: gestreckte Beine.'
    ],
    mistakes: ['Schaukeln und Schwung holen.'],
    startHint: 'In der Knieheben-Station (Unterarmstütz) ist es leichter als frei hängend.'
  },
  {
    id: 'leg-raise', name: 'Beinheben liegend', muscle: 'Bauch', secondary: [],
    equipment: 'Körpergewicht', type: 'bodyweight', level: 'anfaenger', repRange: '10-15',
    aliases: ['Lying Leg Raise', 'Beinheben'],
    tips: [
      'Rückenlage, Hände unter dem Po oder seitlich.',
      'Unteren Rücken in den Boden drücken.',
      'Beine leicht gebeugt anheben bis ca. 90°.',
      'Langsam absenken, ohne dass der Rücken abhebt.'
    ],
    mistakes: ['Hohlkreuz beim Absenken.'],
    startHint: 'Mit stärker gebeugten Knien ist es leichter.'
  },
  {
    id: 'cable-crunch', name: 'Kabel-Crunches (kniend)', muscle: 'Bauch', secondary: [],
    equipment: 'Kabelzug', type: 'weight', level: 'anfaenger', repRange: '10-15',
    aliases: ['Cable Crunch', 'Kabelcrunch'],
    tips: [
      'Seil an der oberen Rolle, kniend, Seil neben dem Kopf halten.',
      'Hüfte bleibt fixiert – der Oberkörper rollt sich ein.',
      'Ellbogen Richtung Knie bringen.',
      'Langsam zurück in die Streckung.'
    ],
    mistakes: ['Aus der Hüfte nach unten ziehen statt einzurollen.'],
    startHint: 'Starte mit 15–25 kg und steigere um eine Stufe.'
  },
  {
    id: 'ab-machine', name: 'Bauchmaschine (Crunch)', muscle: 'Bauch', secondary: [],
    equipment: 'Maschine', type: 'weight', level: 'anfaenger', repRange: '10-15',
    aliases: ['Ab Crunch Machine', 'Bauchtrainer'],
    tips: [
      'Sitz so einstellen, dass die Polster auf Brusthöhe sind.',
      'Oberkörper einrollen, nicht nur nach vorne kippen.',
      'Unten kurz anspannen.',
      'Kontrolliert zurück.'
    ],
    mistakes: ['Mit den Armen ziehen.'],
    startHint: 'Starte leicht mit 15 sauberen Wdh. und steigere um eine Stufe.'
  },
  {
    id: 'pallof-press', name: 'Pallof Press (Kabelzug)', muscle: 'Bauch', secondary: ['Schultern'],
    equipment: 'Kabelzug', type: 'weight', level: 'anfaenger', repRange: '10-12',
    aliases: ['Pallof', 'Anti-Rotation'],
    tips: [
      'Seitlich zum Kabelzug, Griff auf Brusthöhe mit beiden Händen.',
      'Griff gerade nach vorne drücken – der Körper darf sich nicht verdrehen.',
      'Kurz halten, dann zurück zur Brust.',
      'Wdh. pro Seite zählen.'
    ],
    mistakes: ['Oberkörper dreht zum Kabel hin.'],
    startHint: 'Leicht starten (5–10 kg). Trainiert Rumpfstabilität.'
  },
  {
    id: 'ab-wheel', name: 'Ab-Roller', muscle: 'Bauch', secondary: ['Schultern'],
    equipment: 'Körpergewicht', type: 'bodyweight', level: 'fortgeschritten', repRange: '6-12',
    aliases: ['Ab Wheel', 'Bauchroller'],
    tips: [
      'Kniend starten, Rad unter den Schultern.',
      'Langsam nach vorne rollen, Bauch fest, Becken eingerollt.',
      'Nur so weit, wie kein Hohlkreuz entsteht.',
      'Aus dem Bauch zurückziehen.'
    ],
    mistakes: ['Hüfte hängt durch – belastet den unteren Rücken.'],
    startHint: 'Erst kurze Strecken rollen, z. B. gegen eine Wand als Stopper.'
  },

  // ───────────── UNTERARME ─────────────
  {
    id: 'wrist-curl', name: 'Handgelenk-Curls (Kurzhantel)', muscle: 'Unterarme', secondary: [],
    equipment: 'Kurzhantel', type: 'weight', level: 'anfaenger', repRange: '12-20',
    aliases: ['Wrist Curl', 'Unterarmcurls'],
    tips: [
      'Unterarme auf Oberschenkeln oder Bank ablegen, Handflächen nach oben.',
      'Hantel nur mit dem Handgelenk nach oben rollen.',
      'Unten die Hantel bis in die Finger rollen lassen.',
      'Langsam und kontrolliert.'
    ],
    mistakes: ['Unterarme heben mit ab.'],
    startHint: 'Leicht starten mit 4–8 kg pro Hand.'
  },
  {
    id: 'reverse-curl', name: 'Reverse Curls (SZ-Stange)', muscle: 'Unterarme', secondary: ['Bizeps'],
    equipment: 'SZ-Stange', type: 'weight', level: 'anfaenger', repRange: '10-15',
    aliases: ['Reverse Curl', 'Obergriff Curls'],
    tips: [
      'Obergriff schulterbreit, Handrücken zeigen nach vorn.',
      'Ellbogen am Körper, Stange hoch curlen.',
      'Handgelenke gerade halten.',
      'Langsam ablassen.'
    ],
    mistakes: ['Handgelenke knicken ab.'],
    startHint: 'Deutlich leichter als normale Curls – starte mit der leeren SZ-Stange.'
  },
  {
    id: 'farmers-walk', name: 'Farmer’s Walk (Kurzhantel)', muscle: 'Unterarme', secondary: ['Ganzkörper', 'Bauch'],
    equipment: 'Kurzhantel', type: 'weight', level: 'anfaenger', repRange: '30-60', unit: 'sec',
    aliases: ['Farmers Walk', 'Bauernlauf', 'Griffkraft'],
    tips: [
      'Schwere Hanteln greifen, aufrecht stehen, Schultern unten.',
      'Mit kurzen, kontrollierten Schritten gehen.',
      'Bauch fest, Blick nach vorne.',
      'Zeit messen – Ziel ist die obere Grenze.'
    ],
    mistakes: ['Schultern hängen nach vorne.'],
    startHint: 'Starte mit 2 × 16–20 kg für 30 Sekunden.'
  },

  // ───────────── GANZKÖRPER ─────────────
  {
    id: 'kettlebell-swing', name: 'Kettlebell Swing', muscle: 'Ganzkörper', secondary: ['Po', 'Beine', 'Rücken'],
    equipment: 'Kettlebell', type: 'weight', level: 'anfaenger', repRange: '12-20',
    aliases: ['KB Swing', 'Swing'],
    tips: [
      'Bewegung kommt aus der Hüfte (Hip Hinge), nicht aus den Armen oder einer Kniebeuge.',
      'Kettlebell zwischen den Beinen nach hinten schwingen, Rücken gerade.',
      'Hüfte explosiv nach vorne strecken, Po anspannen – Kettlebell schwebt bis Brusthöhe.',
      'Arme sind nur „Seile“.'
    ],
    mistakes: ['Mit den Armen heben.', 'Runder Rücken unten.'],
    startHint: 'Männer meist 12–16 kg, Frauen 8–12 kg zum Start. Steigere zur nächsten Kettlebell (+4 kg).'
  },
  {
    id: 'burpee', name: 'Burpees', muscle: 'Ganzkörper', secondary: ['Brust', 'Beine', 'Cardio'],
    equipment: 'Körpergewicht', type: 'bodyweight', level: 'anfaenger', repRange: '8-15',
    aliases: ['Burpee'],
    tips: [
      'Aus dem Stand in die Hocke, Hände auf den Boden.',
      'Beine in den Liegestütz zurückspringen.',
      'Beine wieder vor, aufrichten, kleiner Sprung.',
      'Lieber gleichmäßiges Tempo als Hektik.'
    ],
    mistakes: ['Hüfte hängt im Liegestütz durch.'],
    startHint: 'Leichter: ohne Sprung und Liegestütz.'
  },
  {
    id: 'mountain-climber', name: 'Mountain Climbers', muscle: 'Ganzkörper', secondary: ['Bauch', 'Schultern', 'Cardio'],
    equipment: 'Körpergewicht', type: 'bodyweight', level: 'anfaenger', repRange: '20-45', unit: 'sec',
    aliases: ['Bergsteiger'],
    tips: [
      'Hoher Liegestütz, Hände unter den Schultern.',
      'Knie abwechselnd zügig zur Brust ziehen.',
      'Hüfte bleibt tief und stabil.',
      'Gleichmäßig atmen.'
    ],
    mistakes: ['Po ragt hoch.'],
    startHint: 'Starte mit 20 Sekunden in ruhigem Tempo.'
  },

  // ───────────── CARDIO ─────────────
  {
    id: 'treadmill', name: 'Laufband', muscle: 'Cardio', secondary: ['Beine'],
    equipment: 'Cardio-Gerät', type: 'cardio', level: 'anfaenger', repRange: '15-30', unit: 'min',
    aliases: ['Treadmill', 'Laufen', 'Joggen', 'Gehen'],
    tips: [
      'Mit 5 Minuten zügigem Gehen aufwärmen.',
      'Tempo so wählen, dass du dich noch unterhalten kannst (Zone 2).',
      'Nicht am Geländer festhalten.',
      '1 % Steigung simuliert Laufen draußen besser.'
    ],
    mistakes: ['Zu schnell starten und nach 5 Minuten platt sein.'],
    startHint: 'Starte mit 15–20 Minuten lockerem Tempo nach dem Krafttraining oder an freien Tagen.'
  },
  {
    id: 'incline-walk', name: 'Schräggehen (Laufband)', muscle: 'Cardio', secondary: ['Beine', 'Po', 'Waden'],
    equipment: 'Cardio-Gerät', type: 'cardio', level: 'anfaenger', repRange: '15-30', unit: 'min',
    aliases: ['Incline Walk', 'Bergauf gehen', '12-3-30'],
    tips: [
      'Steigung 8–12 %, Tempo 4–5,5 km/h.',
      'Aufrecht gehen und nicht festhalten.',
      'Gelenkschonend und gut nach dem Krafttraining.',
      'Steigung langsam erhöhen.'
    ],
    mistakes: ['Am Geländer hängen – das nimmt den Effekt weg.'],
    startHint: 'Starte mit 15 Minuten bei 6–8 % Steigung.'
  },
  {
    id: 'elliptical', name: 'Crosstrainer', muscle: 'Cardio', secondary: ['Beine', 'Ganzkörper'],
    equipment: 'Cardio-Gerät', type: 'cardio', level: 'anfaenger', repRange: '15-30', unit: 'min',
    aliases: ['Elliptical', 'Ellipsentrainer'],
    tips: [
      'Aufrecht stehen, ganzer Fuß bleibt auf den Pedalen.',
      'Arme aktiv mitarbeiten lassen.',
      'Widerstand so wählen, dass es nicht nur „Leerlauf“ ist.',
      'Sehr gelenkschonend.'
    ],
    mistakes: ['Widerstand zu niedrig, nur schnelles Strampeln.'],
    startHint: 'Starte mit 15–20 Minuten bei mittlerem Widerstand.'
  },
  {
    id: 'stationary-bike', name: 'Fahrradergometer', muscle: 'Cardio', secondary: ['Beine'],
    equipment: 'Cardio-Gerät', type: 'cardio', level: 'anfaenger', repRange: '15-30', unit: 'min',
    aliases: ['Bike', 'Ergometer', 'Fahrrad', 'Spinning'],
    tips: [
      'Sattelhöhe: Bein unten fast gestreckt.',
      'Trittfrequenz ca. 70–90 Umdrehungen pro Minute.',
      'Widerstand moderat, gleichmäßige Atmung.',
      'Ideal zum Aufwärmen (5–10 Minuten).'
    ],
    mistakes: ['Sattel zu tief – belastet die Knie.'],
    startHint: 'Starte mit 15 Minuten in lockerem Tempo.'
  },
  {
    id: 'rowing-machine', name: 'Rudergerät', muscle: 'Cardio', secondary: ['Rücken', 'Beine', 'Ganzkörper'],
    equipment: 'Cardio-Gerät', type: 'cardio', level: 'anfaenger', repRange: '10-20', unit: 'min',
    aliases: ['Rower', 'Concept2', 'Rudern Cardio'],
    tips: [
      'Reihenfolge beim Zug: Beine – Oberkörper – Arme.',
      'Zurück umgekehrt: Arme – Oberkörper – Beine.',
      'Rücken gerade, Griff zur unteren Brust ziehen.',
      'Kraft kommt zu ca. 60 % aus den Beinen.'
    ],
    mistakes: ['Nur aus den Armen ziehen.', 'Runder Rücken.'],
    startHint: 'Starte mit 10 Minuten in ruhigem Tempo, Dämpfer (Damper) auf 4–6.'
  },
  {
    id: 'stair-climber', name: 'Stepper / Treppensteiger', muscle: 'Cardio', secondary: ['Beine', 'Po', 'Waden'],
    equipment: 'Cardio-Gerät', type: 'cardio', level: 'anfaenger', repRange: '10-20', unit: 'min',
    aliases: ['Stairmaster', 'Stepper', 'Treppen'],
    tips: [
      'Aufrecht bleiben, Geländer nur leicht berühren.',
      'Ganzen Fuß auf die Stufe setzen.',
      'Gleichmäßiges Tempo halten.',
      'Fordert Po und Beine zusätzlich.'
    ],
    mistakes: ['Auf das Geländer stützen und nach vorne hängen.'],
    startHint: 'Starte mit 10 Minuten auf niedriger Stufe – das ist anstrengender, als es aussieht.'
  }
];

// ───────────── ANATOMIE & BEWEGUNGSMUSTER ─────────────

// Muskel-Regionen der Body-Map (js/components/bodymap.js)
export const MUSCLE_REGIONS = [
  'chest', 'front-delts', 'side-delts', 'rear-delts', 'biceps', 'triceps', 'forearms', 'abs', 'obliques',
  'traps', 'lats', 'upper-back', 'lower-back', 'glutes', 'quads', 'hamstrings', 'adductors', 'abductors', 'calves'
];

export const REGION_LABELS = {
  chest: 'Brust',
  'front-delts': 'vordere Schulter',
  'side-delts': 'seitliche Schulter',
  'rear-delts': 'hintere Schulter',
  biceps: 'Bizeps',
  triceps: 'Trizeps',
  forearms: 'Unterarme',
  abs: 'Bauch',
  obliques: 'seitliche Bauchmuskeln',
  traps: 'Trapez',
  lats: 'Latissimus',
  'upper-back': 'oberer Rücken',
  'lower-back': 'unterer Rücken',
  glutes: 'Po',
  quads: 'Quadrizeps',
  hamstrings: 'Beinbeuger',
  adductors: 'Adduktoren',
  abductors: 'Abduktoren',
  calves: 'Waden'
};

// Bewegungsmuster (steuern u. a. die Übungs-Animation in js/components/exanim.js)
export const PATTERN_LABELS = {
  'horizontal-press': 'Drücken (horizontal)',
  'incline-press': 'Schrägdrücken',
  'vertical-press': 'Drücken über Kopf',
  fly: 'Fliegende',
  dip: 'Dips',
  pulldown: 'Ziehen von oben',
  pullup: 'Klimmzug',
  row: 'Rudern',
  pullover: 'Überzug',
  shrug: 'Schulterheben',
  'lateral-raise': 'Seitheben',
  'front-raise': 'Frontheben',
  'rear-fly': 'Reverse Fly',
  'face-pull': 'Face Pull',
  curl: 'Curl',
  'triceps-extension': 'Trizepsstrecken',
  squat: 'Kniebeuge',
  'leg-press': 'Beinpresse',
  lunge: 'Ausfallschritt',
  hinge: 'Hüftbeuge',
  'hip-thrust': 'Hüftstrecken',
  'leg-extension': 'Beinstrecken',
  'leg-curl': 'Beinbeugen',
  adduction: 'Adduktion',
  abduction: 'Abduktion',
  kickback: 'Kickback',
  calf: 'Wadenheben',
  crunch: 'Crunch',
  'leg-raise': 'Bein-/Knieheben',
  plank: 'Stütz',
  'anti-rotation': 'Anti-Rotation',
  rollout: 'Rollout',
  'wrist-curl': 'Handgelenk-Curl',
  carry: 'Tragen',
  cardio: 'Cardio',
  burpee: 'Burpee',
  'mountain-climber': 'Mountain Climber'
};

export const PATTERNS = Object.keys(PATTERN_LABELS);

// id: [pattern, primary, secondary, anim?]  – anim = Variante der Animation (exanim.js)
const MOTION_TABLE = {
  'bench-press': ['horizontal-press', ['chest'], ['triceps', 'front-delts'], 'bench'],
  'incline-bench-press': ['incline-press', ['chest'], ['front-delts', 'triceps'], 'incline'],
  'db-bench-press': ['horizontal-press', ['chest'], ['triceps', 'front-delts'], 'bench'],
  'incline-db-press': ['incline-press', ['chest'], ['front-delts', 'triceps'], 'incline'],
  'chest-press-machine': ['horizontal-press', ['chest'], ['triceps', 'front-delts'], 'chest-machine'],
  'incline-chest-press-machine': ['incline-press', ['chest'], ['front-delts', 'triceps'], 'incline-machine'],
  'smith-bench-press': ['horizontal-press', ['chest'], ['triceps', 'front-delts'], 'bench'],
  'pec-deck': ['fly', ['chest'], ['front-delts'], 'pec-deck'],
  'cable-crossover': ['fly', ['chest'], ['front-delts'], 'cable-fly'],
  'db-fly': ['fly', ['chest'], ['front-delts'], 'db-fly'],
  'push-up': ['horizontal-press', ['chest'], ['triceps', 'front-delts', 'abs'], 'pushup'],
  'incline-push-up': ['horizontal-press', ['chest'], ['triceps', 'front-delts'], 'pushup-incline'],
  'dips-chest': ['dip', ['chest'], ['triceps', 'front-delts'], 'dip'],

  'lat-pulldown': ['pulldown', ['lats'], ['biceps', 'upper-back', 'rear-delts'], 'pulldown'],
  'lat-pulldown-close': ['pulldown', ['lats'], ['biceps', 'upper-back'], 'pulldown'],
  'assisted-pull-up': ['pullup', ['lats'], ['biceps', 'upper-back'], 'pullup-assisted'],
  'pull-up': ['pullup', ['lats'], ['biceps', 'upper-back', 'forearms'], 'pullup'],
  'chin-up': ['pullup', ['lats'], ['biceps', 'upper-back'], 'pullup'],
  'seated-cable-row': ['row', ['upper-back', 'lats'], ['biceps', 'rear-delts'], 'row-cable'],
  'seated-row-machine': ['row', ['upper-back', 'lats'], ['biceps', 'rear-delts'], 'row-machine'],
  'db-row': ['row', ['lats', 'upper-back'], ['biceps', 'rear-delts'], 'row-db'],
  'barbell-row': ['row', ['upper-back', 'lats'], ['biceps', 'rear-delts', 'lower-back'], 'row-bent'],
  't-bar-row': ['row', ['upper-back', 'lats'], ['biceps', 'rear-delts', 'lower-back'], 'row-bent'],
  deadlift: ['hinge', ['lower-back', 'glutes', 'hamstrings'], ['quads', 'traps', 'forearms', 'adductors'], 'deadlift'],
  'back-extension': ['hinge', ['lower-back'], ['glutes', 'hamstrings'], 'hyper'],
  'back-extension-machine': ['hinge', ['lower-back'], ['glutes'], 'back-machine'],
  'straight-arm-pulldown': ['pullover', ['lats'], ['triceps', 'rear-delts'], 'pullover'],
  shrug: ['shrug', ['traps'], ['forearms'], 'shrug'],

  'shoulder-press-machine': ['vertical-press', ['front-delts'], ['side-delts', 'triceps'], 'ohp-machine'],
  'db-shoulder-press': ['vertical-press', ['front-delts'], ['side-delts', 'triceps'], 'ohp-seated'],
  'overhead-press': ['vertical-press', ['front-delts'], ['side-delts', 'triceps', 'abs'], 'ohp-standing'],
  'lateral-raise': ['lateral-raise', ['side-delts'], ['traps'], 'lat-raise'],
  'cable-lateral-raise': ['lateral-raise', ['side-delts'], ['traps'], 'lat-raise-cable'],
  'lateral-raise-machine': ['lateral-raise', ['side-delts'], ['traps'], 'lat-raise-machine'],
  'reverse-pec-deck': ['rear-fly', ['rear-delts'], ['upper-back', 'traps'], 'rear-fly'],
  'face-pull': ['face-pull', ['rear-delts'], ['upper-back', 'traps'], 'face-pull'],
  'front-raise': ['front-raise', ['front-delts'], ['side-delts'], 'front-raise'],
  'rear-delt-fly': ['rear-fly', ['rear-delts'], ['upper-back', 'traps'], 'rear-fly-db'],
  'band-pull-apart': ['rear-fly', ['rear-delts'], ['upper-back', 'traps'], 'band-apart'],

  'barbell-curl': ['curl', ['biceps'], ['forearms'], 'curl'],
  'ez-bar-curl': ['curl', ['biceps'], ['forearms'], 'curl'],
  'db-curl': ['curl', ['biceps'], ['forearms'], 'curl'],
  'hammer-curl': ['curl', ['biceps', 'forearms'], [], 'curl'],
  'cable-curl': ['curl', ['biceps'], ['forearms'], 'curl-cable'],
  'preacher-curl-machine': ['curl', ['biceps'], ['forearms'], 'curl-preacher'],
  'incline-db-curl': ['curl', ['biceps'], ['forearms'], 'curl-incline'],

  'triceps-pushdown': ['triceps-extension', ['triceps'], [], 'pushdown'],
  'overhead-cable-extension': ['triceps-extension', ['triceps'], [], 'overhead-cable'],
  'skull-crusher': ['triceps-extension', ['triceps'], [], 'skull'],
  'db-overhead-extension': ['triceps-extension', ['triceps'], [], 'overhead-db'],
  'dips-machine': ['dip', ['triceps'], ['chest', 'front-delts'], 'dip-machine'],
  'bench-dips': ['dip', ['triceps'], ['chest', 'front-delts'], 'bench-dip'],
  'close-grip-bench': ['horizontal-press', ['triceps', 'chest'], ['front-delts'], 'bench'],

  squat: ['squat', ['quads', 'glutes'], ['adductors', 'lower-back', 'hamstrings'], 'squat'],
  'goblet-squat': ['squat', ['quads', 'glutes'], ['adductors', 'abs'], 'squat-goblet'],
  'leg-press': ['leg-press', ['quads', 'glutes'], ['adductors', 'hamstrings'], 'leg-press'],
  'hack-squat': ['squat', ['quads'], ['glutes', 'adductors'], 'squat-machine'],
  'smith-squat': ['squat', ['quads', 'glutes'], ['adductors'], 'squat-smith'],
  'leg-extension': ['leg-extension', ['quads'], [], 'leg-ext'],
  'lying-leg-curl': ['leg-curl', ['hamstrings'], ['calves'], 'leg-curl-lying'],
  'seated-leg-curl': ['leg-curl', ['hamstrings'], ['calves'], 'leg-curl-seated'],
  'romanian-deadlift': ['hinge', ['hamstrings', 'glutes'], ['lower-back', 'forearms'], 'rdl'],
  'db-romanian-deadlift': ['hinge', ['hamstrings', 'glutes'], ['lower-back', 'forearms'], 'rdl'],
  'walking-lunge': ['lunge', ['quads', 'glutes'], ['adductors', 'hamstrings'], 'lunge'],
  'bulgarian-split-squat': ['lunge', ['quads', 'glutes'], ['adductors', 'hamstrings'], 'split-squat'],
  'bodyweight-squat': ['squat', ['quads', 'glutes'], ['adductors'], 'squat-bw'],
  'step-up': ['lunge', ['quads', 'glutes'], ['hamstrings', 'adductors'], 'step-up'],
  'adductor-machine': ['adduction', ['adductors'], [], 'adduction'],
  'hip-thrust': ['hip-thrust', ['glutes'], ['hamstrings', 'quads'], 'hip-thrust'],
  'glute-bridge': ['hip-thrust', ['glutes'], ['hamstrings'], 'glute-bridge'],
  'glute-machine': ['hip-thrust', ['glutes'], ['hamstrings'], 'hip-thrust'],
  'abductor-machine': ['abduction', ['abductors'], ['glutes'], 'abduction'],
  'cable-kickback': ['kickback', ['glutes'], ['hamstrings'], 'kickback'],

  'standing-calf-raise': ['calf', ['calves'], [], 'calf-standing'],
  'seated-calf-raise': ['calf', ['calves'], [], 'calf-seated'],
  'leg-press-calf-raise': ['calf', ['calves'], [], 'calf-legpress'],
  'bodyweight-calf-raise': ['calf', ['calves'], [], 'calf-standing'],

  crunch: ['crunch', ['abs'], ['obliques'], 'crunch'],
  plank: ['plank', ['abs'], ['obliques', 'front-delts'], 'plank'],
  'side-plank': ['plank', ['obliques'], ['abs', 'abductors'], 'side-plank'],
  'dead-bug': ['leg-raise', ['abs'], ['obliques'], 'dead-bug'],
  'hanging-knee-raise': ['leg-raise', ['abs'], ['obliques', 'forearms'], 'knee-raise'],
  'leg-raise': ['leg-raise', ['abs'], ['obliques'], 'leg-raise'],
  'cable-crunch': ['crunch', ['abs'], ['obliques'], 'cable-crunch'],
  'ab-machine': ['crunch', ['abs'], ['obliques'], 'ab-machine'],
  'pallof-press': ['anti-rotation', ['obliques'], ['abs'], 'pallof'],
  'ab-wheel': ['rollout', ['abs'], ['lats', 'obliques', 'front-delts'], 'rollout'],

  'wrist-curl': ['wrist-curl', ['forearms'], [], 'wrist-curl'],
  'reverse-curl': ['curl', ['forearms'], ['biceps'], 'curl'],
  'farmers-walk': ['carry', ['forearms', 'traps'], ['abs', 'obliques', 'glutes'], 'carry'],

  'kettlebell-swing': ['hinge', ['glutes', 'hamstrings'], ['lower-back', 'abs', 'forearms'], 'swing'],
  burpee: ['burpee', ['quads', 'glutes', 'chest'], ['triceps', 'front-delts', 'abs', 'calves'], 'burpee'],
  'mountain-climber': ['mountain-climber', ['abs'], ['front-delts', 'obliques', 'quads'], 'mountain-climber'],

  treadmill: ['cardio', ['quads', 'calves'], ['hamstrings', 'glutes'], 'run'],
  'incline-walk': ['cardio', ['glutes', 'calves'], ['quads', 'hamstrings'], 'walk'],
  elliptical: ['cardio', ['quads', 'glutes'], ['hamstrings', 'calves'], 'elliptical'],
  'stationary-bike': ['cardio', ['quads'], ['glutes', 'hamstrings', 'calves'], 'bike'],
  'rowing-machine': ['cardio', ['lats', 'upper-back', 'quads'], ['glutes', 'hamstrings', 'biceps', 'lower-back'], 'erg'],
  'stair-climber': ['cardio', ['quads', 'glutes'], ['calves', 'hamstrings'], 'stairs']
};

function motionFor(id) {
  const m = MOTION_TABLE[id];
  if (!m) return { pattern: 'generic', anim: '', regions: { primary: [], secondary: [] } };
  return { pattern: m[0], anim: m[3] || '', regions: { primary: m[1].slice(), secondary: m[2].slice() } };
}

export const EXERCISES = RAW_EXERCISES.map((e) => ({ unit: 'reps', aliases: [], ...e, ...motionFor(e.id) }));

const BY_ID = new Map(EXERCISES.map((e) => [e.id, e]));

// ───────────── PLÄNE ─────────────

export const PLANS = [
  {
    id: 'fullbody-ab', name: 'Ganzkörper A/B (3×/Woche)', level: 'anfaenger', daysPerWeek: 3, recommended: true,
    description: 'Der empfohlene Einstieg: Du trainierst jeden Muskel 3× pro Woche, also oft genug, um Technik schnell zu lernen und stetig stärker zu werden. Maschinen sind leicht einzustellen und sicher, so kannst du dich voll auf saubere Wiederholungen und Steigerung konzentrieren. Abwechselnd Tag A und B, z. B. Mo/Mi/Fr.',
    days: [
      {
        name: 'Tag A – Ganzkörper',
        exercises: [
          { exerciseId: 'leg-press', sets: 3, reps: '10-12' },
          { exerciseId: 'chest-press-machine', sets: 3, reps: '8-12' },
          { exerciseId: 'lat-pulldown', sets: 3, reps: '8-12' },
          { exerciseId: 'seated-leg-curl', sets: 3, reps: '10-12' },
          { exerciseId: 'lateral-raise', sets: 2, reps: '12-15' },
          { exerciseId: 'cable-curl', sets: 2, reps: '10-15' },
          { exerciseId: 'plank', sets: 2, reps: '20-45' }
        ]
      },
      {
        name: 'Tag B – Ganzkörper',
        exercises: [
          { exerciseId: 'goblet-squat', sets: 3, reps: '8-12' },
          { exerciseId: 'seated-row-machine', sets: 3, reps: '8-12' },
          { exerciseId: 'shoulder-press-machine', sets: 3, reps: '8-12' },
          { exerciseId: 'db-romanian-deadlift', sets: 3, reps: '8-12' },
          { exerciseId: 'pec-deck', sets: 2, reps: '12-15' },
          { exerciseId: 'triceps-pushdown', sets: 2, reps: '10-15' },
          { exerciseId: 'ab-machine', sets: 2, reps: '10-15' }
        ]
      }
    ]
  },
  {
    id: 'fullbody-freeweight', name: 'Ganzkörper Freihantel (3×/Woche)', level: 'anfaenger', daysPerWeek: 3,
    description: 'Die klassischen Grundübungen mit Lang- und Kurzhantel bauen Kraft und Muskeln im ganzen Körper auf. Wenig Übungen, dafür sauber und mit klarer Steigerung – ideal, wenn du die großen Lifts von Anfang an lernen willst. Starte leicht und feile an der Technik, bevor das Gewicht steigt.',
    days: [
      {
        name: 'Tag A – Ganzkörper',
        exercises: [
          { exerciseId: 'squat', sets: 3, reps: '6-10' },
          { exerciseId: 'bench-press', sets: 3, reps: '6-10' },
          { exerciseId: 'db-row', sets: 3, reps: '8-12' },
          { exerciseId: 'romanian-deadlift', sets: 2, reps: '8-10' },
          { exerciseId: 'lateral-raise', sets: 2, reps: '12-15' },
          { exerciseId: 'plank', sets: 2, reps: '20-45' }
        ]
      },
      {
        name: 'Tag B – Ganzkörper',
        exercises: [
          { exerciseId: 'deadlift', sets: 3, reps: '5-8' },
          { exerciseId: 'overhead-press', sets: 3, reps: '6-10' },
          { exerciseId: 'barbell-row', sets: 3, reps: '6-10' },
          { exerciseId: 'goblet-squat', sets: 2, reps: '10-12' },
          { exerciseId: 'ez-bar-curl', sets: 2, reps: '8-12' },
          { exerciseId: 'skull-crusher', sets: 2, reps: '8-12' }
        ]
      }
    ]
  },
  {
    id: 'upper-lower', name: 'Oberkörper/Unterkörper (4×/Woche)', level: 'anfaenger', daysPerWeek: 4,
    description: 'Der logische nächste Schritt nach 2–3 Monaten Ganzkörper: Jeder Muskel wird weiterhin 2× pro Woche trainiert, aber mit mehr Sätzen pro Einheit. Die Einheiten bleiben kurz und überschaubar. Gut machbar z. B. Mo/Di/Do/Fr.',
    days: [
      {
        name: 'Tag 1 – Oberkörper A',
        exercises: [
          { exerciseId: 'bench-press', sets: 3, reps: '6-10' },
          { exerciseId: 'lat-pulldown', sets: 3, reps: '8-12' },
          { exerciseId: 'shoulder-press-machine', sets: 3, reps: '8-12' },
          { exerciseId: 'seated-cable-row', sets: 3, reps: '8-12' },
          { exerciseId: 'lateral-raise', sets: 2, reps: '12-15' },
          { exerciseId: 'triceps-pushdown', sets: 2, reps: '10-15' },
          { exerciseId: 'db-curl', sets: 2, reps: '8-12' }
        ]
      },
      {
        name: 'Tag 2 – Unterkörper A',
        exercises: [
          { exerciseId: 'squat', sets: 3, reps: '6-10' },
          { exerciseId: 'romanian-deadlift', sets: 3, reps: '8-10' },
          { exerciseId: 'leg-extension', sets: 2, reps: '10-15' },
          { exerciseId: 'seated-leg-curl', sets: 2, reps: '10-12' },
          { exerciseId: 'standing-calf-raise', sets: 3, reps: '10-15' },
          { exerciseId: 'cable-crunch', sets: 2, reps: '10-15' }
        ]
      },
      {
        name: 'Tag 3 – Oberkörper B',
        exercises: [
          { exerciseId: 'incline-db-press', sets: 3, reps: '8-12' },
          { exerciseId: 'assisted-pull-up', sets: 3, reps: '6-10' },
          { exerciseId: 'db-shoulder-press', sets: 3, reps: '8-12' },
          { exerciseId: 'db-row', sets: 3, reps: '8-12' },
          { exerciseId: 'reverse-pec-deck', sets: 2, reps: '12-15' },
          { exerciseId: 'hammer-curl', sets: 2, reps: '8-12' },
          { exerciseId: 'overhead-cable-extension', sets: 2, reps: '10-15' }
        ]
      },
      {
        name: 'Tag 4 – Unterkörper B',
        exercises: [
          { exerciseId: 'leg-press', sets: 3, reps: '10-12' },
          { exerciseId: 'hip-thrust', sets: 3, reps: '8-12' },
          { exerciseId: 'lying-leg-curl', sets: 3, reps: '10-12' },
          { exerciseId: 'walking-lunge', sets: 2, reps: '8-12' },
          { exerciseId: 'seated-calf-raise', sets: 3, reps: '12-15' },
          { exerciseId: 'hanging-knee-raise', sets: 2, reps: '8-15' }
        ]
      }
    ]
  },
  {
    id: 'push-pull-legs', name: 'Push/Pull/Beine (3–6×/Woche)', level: 'fortgeschritten', daysPerWeek: 3,
    description: 'Klar strukturiert: Drücken, Ziehen und Beine an getrennten Tagen – jede Einheit ist fokussiert und gut planbar. Mit 3 Tagen pro Woche ein guter Start; wenn du nach einigen Monaten mehr Zeit hast, läufst du den Zyklus 2× pro Woche durch (6 Tage), damit jeder Muskel wieder 2× pro Woche dran ist.',
    days: [
      {
        name: 'Push – Brust, Schultern, Trizeps',
        exercises: [
          { exerciseId: 'bench-press', sets: 3, reps: '6-10' },
          { exerciseId: 'shoulder-press-machine', sets: 3, reps: '8-12' },
          { exerciseId: 'incline-db-press', sets: 3, reps: '8-12' },
          { exerciseId: 'lateral-raise', sets: 3, reps: '12-15' },
          { exerciseId: 'triceps-pushdown', sets: 3, reps: '10-15' },
          { exerciseId: 'overhead-cable-extension', sets: 2, reps: '10-15' }
        ]
      },
      {
        name: 'Pull – Rücken, Bizeps',
        exercises: [
          { exerciseId: 'lat-pulldown', sets: 3, reps: '8-12' },
          { exerciseId: 'seated-row-machine', sets: 3, reps: '8-12' },
          { exerciseId: 'seated-cable-row', sets: 2, reps: '10-12' },
          { exerciseId: 'face-pull', sets: 3, reps: '12-15' },
          { exerciseId: 'ez-bar-curl', sets: 3, reps: '8-12' },
          { exerciseId: 'hammer-curl', sets: 2, reps: '8-12' }
        ]
      },
      {
        name: 'Beine – Beine, Po, Waden, Bauch',
        exercises: [
          { exerciseId: 'squat', sets: 3, reps: '6-10' },
          { exerciseId: 'romanian-deadlift', sets: 3, reps: '8-10' },
          { exerciseId: 'leg-press', sets: 3, reps: '10-12' },
          { exerciseId: 'seated-leg-curl', sets: 3, reps: '10-12' },
          { exerciseId: 'standing-calf-raise', sets: 3, reps: '10-15' },
          { exerciseId: 'cable-crunch', sets: 3, reps: '10-15' }
        ]
      }
    ]
  }
];

// ───────────── ANFÄNGER-TIPPS ─────────────

export const BEGINNER_TIPS = [
  {
    title: 'Progressive Überlastung',
    text: 'Muskeln wachsen, wenn du ihnen über Wochen etwas mehr abverlangst – mehr Gewicht oder mehr Wiederholungen. Ohne Steigerung kein Fortschritt. Die App zeigt dir dafür, was du letztes Mal geschafft hast.'
  },
  {
    title: 'Double Progression – so steigerst du',
    text: 'Jede Übung hat eine Wdh.-Spanne, z. B. 8–12. Bleib beim Gewicht und hol jedes Training 1 Wdh. mehr raus. Schaffst du in allen Sätzen 12, erhöhst du das Gewicht (+2,5 kg bzw. nächste Kurzhantel) und startest wieder bei 8.'
  },
  {
    title: 'Startgewicht finden',
    text: 'Wähle ein Gewicht, mit dem du die Wdh.-Spanne sauber schaffst und am Ende noch 2–3 Wdh. „im Tank“ hast. Lieber zu leicht als zu schwer anfangen – nach 2–3 Einheiten weißt du, wo du stehst.'
  },
  {
    title: 'Technik vor Gewicht',
    text: 'Saubere, kontrollierte Wiederholungen mit voller Bewegung bauen mehr Muskeln auf als schwere, abgehackte. Senke das Gewicht langsam (ca. 2 Sekunden) ab. Wenn die Form bricht, ist der Satz vorbei.'
  },
  {
    title: 'Kurz aufwärmen',
    text: '5 Minuten lockeres Cardio, dann vor der ersten Übung 1–2 leichte Aufwärmsätze (z. B. 50 % und 75 % des Arbeitsgewichts). Langes statisches Dehnen vorher ist nicht nötig.'
  },
  {
    title: 'Genug Pause zwischen den Sätzen',
    text: 'Bei Grundübungen 2–3 Minuten, bei Maschinen und kleinen Muskeln 1,5–2 Minuten. Zu kurze Pausen kosten Wiederholungen – und damit Fortschritt. Der Pausen-Timer hilft dir dabei.'
  },
  {
    title: 'Nah ans Limit – aber nicht drüber',
    text: 'Arbeitssätze sollten anstrengend sein: Beende sie mit etwa 1–3 Wdh. Reserve. Komplettes Muskelversagen ist für Anfänger nicht nötig und erhöht nur Ermüdung und Verletzungsrisiko.'
  },
  {
    title: 'Protein: ca. 1,6–2 g pro kg',
    text: 'Für Muskelaufbau sind etwa 1,6–2 g Protein pro kg Körpergewicht am Tag sinnvoll – bei 75 kg also ca. 120–150 g. Verteilt auf 3–5 Mahlzeiten. Dazu ein leichter Kalorienüberschuss von ca. 200–300 kcal.'
  },
  {
    title: 'Schlaf ist Training',
    text: 'Muskeln wachsen in der Erholung, nicht im Gym. 7–9 Stunden Schlaf verbessern Kraft, Regeneration und Appetitregulation spürbar.'
  },
  {
    title: 'Konsistenz schlägt Perfektion',
    text: 'Drei solide Einheiten pro Woche über Monate bringen mehr als eine perfekte Woche und dann Pause. Ein kurzes Training ist besser als keins. Sichtbare Ergebnisse brauchen meist 8–12 Wochen – dranbleiben!'
  },
  {
    title: 'Muskelkater ist kein Maßstab',
    text: 'Am Anfang ist Muskelkater normal und wird schnell weniger. Er sagt nichts darüber aus, wie gut das Training war. Leichte Bewegung hilft – bei starkem Kater den Muskel einen Tag länger schonen.'
  },
  {
    title: 'Deload: geplante Pause',
    text: 'Wenn du über 2 Wochen bei mehreren Übungen stagnierst oder dich ausgelaugt fühlst, mach eine leichtere Woche: gleiche Übungen, ca. halbe Satzzahl und etwas weniger Gewicht. Danach geht es meist stärker weiter.'
  }
];

// ───────────── SUCHE ─────────────

function norm(str) {
  return String(str ?? '')
    .toLowerCase()
    .replace(/ä/g, 'a').replace(/ö/g, 'o').replace(/ü/g, 'u').replace(/ß/g, 'ss')
    .replace(/ae/g, 'a').replace(/oe/g, 'o').replace(/ue/g, 'u')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function findExercise(id) {
  return BY_ID.get(id) || null;
}

const words = (s) => s.split(' ').filter(Boolean);
const wordStarts = (list, t) => list.some((w) => w.startsWith(t));

// Wortanfänge zählen mehr als Treffer mitten im Wort („rucken“ soll Rücken-Übungen
// vor „Bankdrücken“ liefern). Jeder Suchbegriff muss irgendwo treffen.
function scoreExercise(ex, tokens, fullQuery) {
  const name = norm(ex.name);
  const nameWords = words(name);
  const aliases = (ex.aliases || []).map(norm);
  const aliasWords = aliases.flatMap(words);
  const muscleWords = words(norm(ex.muscle));
  const equipWords = words(norm(ex.equipment));
  let score = 0;
  for (const t of tokens) {
    let s = 0;
    if (wordStarts(nameWords, t)) s = 10;
    else if (wordStarts(muscleWords, t)) s = 7;
    else if (wordStarts(aliasWords, t)) s = 6;
    else if (wordStarts(equipWords, t)) s = 5;
    else if (name.includes(t)) s = 3;
    else if (aliases.some((a) => a.includes(t))) s = 2;
    else if (muscleWords.concat(equipWords).some((w) => w.includes(t))) s = 1;
    if (!s) return 0;
    score += s;
  }
  if (name.startsWith(fullQuery)) score += 20;
  else if (tokens.length > 1 && name.includes(fullQuery)) score += 8;
  return score;
}

// query: Suchtext (Groß-/Kleinschreibung & Umlaute egal, Teilwörter ok)
// muscle: optionaler Filter auf den Hauptmuskel ('' / 'Alle' = kein Filter)
// extra: optionale zusätzliche Übungen (z. B. customExercises aus dem Store)
export function searchExercises(query, { muscle = '', extra = [] } = {}) {
  const pool = (Array.isArray(extra) && extra.length ? [...EXERCISES, ...extra] : EXERCISES)
    .filter((ex) => ex && (!muscle || muscle === 'Alle' || ex.muscle === muscle));
  const fullQuery = norm(query);
  if (!fullQuery) return pool.slice();
  const tokens = fullQuery.split(' ').filter(Boolean);
  return pool
    .map((ex, i) => ({ ex, i, score: scoreExercise(ex, tokens, fullQuery) }))
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score || a.i - b.i)
    .map((r) => r.ex);
}

// ───────────── PROGRESSION ─────────────

export function parseRepRange(range) {
  const nums = String(range ?? '').match(/\d+/g);
  if (!nums) return { lo: 8, hi: 12 };
  const a = Number(nums[0]);
  const b = nums.length > 1 ? Number(nums[1]) : a;
  return { lo: Math.min(a, b), hi: Math.max(a, b) };
}

// Gewichtssprung in kg je Equipment (0 = keine Gewichtssteigerung möglich)
export function weightIncrement(equipment) {
  switch (equipment) {
    case 'Kurzhantel': return 2;
    case 'Kettlebell': return 4;
    case 'Band':
    case 'Cardio-Gerät': return 0;
    default: return 2.5;
  }
}

function round2(n) {
  return Math.round(n * 100) / 100;
}

function fmtKg(n) {
  return `${String(round2(n)).replace('.', ',')} kg`;
}

function resolveExercise(exercise) {
  if (!exercise) return {};
  if (typeof exercise === 'string') {
    const found = findExercise(exercise);
    if (found) return found;
    return EQUIPMENT.includes(exercise) ? { equipment: exercise } : {};
  }
  return exercise;
}

// Zahl aus Number oder Eingabe-String ('42,5' wie '42.5'); ungültig → 0
function toNum(v) {
  const n = typeof v === 'string' ? Number(v.trim().replace(',', '.')) : Number(v);
  return Number.isFinite(n) ? n : 0;
}

function usableSets(lastSets) {
  const valid = (Array.isArray(lastSets) ? lastSets : [])
    .filter((s) => s && toNum(s.reps) > 0)
    .map((s) => ({ weight: Math.max(0, toNum(s.weight)), reps: Math.round(toNum(s.reps)), done: !!s.done }));
  const done = valid.filter((s) => s.done);
  return done.length ? done : valid;
}

// lastSets: Sätze der letzten Einheit [{ weight, reps, done }]
// repRange: z. B. '8-12'
// exercise (optional): Übungsobjekt, Übungs-ID oder Equipment-Name – bestimmt Gewichtssprung, Typ und Einheit
// → { weight:Number|null, reps:Number|null, text:String, action:'start'|'increase'|'more'|'hold'|'decrease'|'harder' }
export function suggestProgression(lastSets, repRange, exercise) {
  const ex = resolveExercise(exercise);
  const { lo, hi } = parseRepRange(repRange || ex.repRange);
  const type = ex.type || 'weight';
  const unit = ex.unit || (type === 'cardio' ? 'min' : 'reps');
  const sets = usableSets(lastSets);

  if (!sets.length) return startSuggestion(type, unit, lo, hi, ex);

  // Arbeitssätze: schwerstes Gewicht – bei Unterstützung (assisted) die wenigste Hilfe,
  // denn dort sind die Aufwärmsätze die mit MEHR Unterstützung.
  const weights = sets.map((s) => s.weight);
  const top = ex.assisted ? Math.min(...weights) : Math.max(...weights);
  const work = sets.filter((s) => s.weight === top);
  const minR = Math.min(...work.map((s) => s.reps));
  const maxR = Math.max(...work.map((s) => s.reps));
  const allAtTop = minR >= hi;

  if (unit === 'min' || unit === 'sec') return timeSuggestion(unit, top, minR, maxR, lo, hi, allAtTop);

  const inc = weightIncrement(ex.equipment);

  if (ex.assisted) return assistedSuggestion(top, minR, maxR, lo, hi, allAtTop, inc || 2.5);

  if (top === 0 || inc === 0) {
    if (allAtTop) {
      const harder = ex.equipment === 'Band'
        ? 'nimm ein stärkeres Band oder greif enger'
        : 'nimm Zusatzgewicht (z. B. 2,5 kg) oder eine schwerere Variante';
      return {
        weight: top, reps: maxR + 1, action: 'harder',
        text: `Alle Sätze mit ${hi}+ Wdh. – ${harder}. Sonst Ziel heute: ${maxR + 1} Wdh.`
      };
    }
    const target = Math.min(hi, minR + 1);
    return {
      weight: top, reps: target, action: 'more',
      text: `Ziel heute: ${target} Wdh. – versuch 1 Wdh. mehr als letztes Mal`
    };
  }

  if (allAtTop) {
    const w = round2(top + inc);
    return {
      weight: w, reps: lo, action: 'increase',
      text: `Ziel heute: ${fmtKg(w)} × ${lo} – alle Sätze am oberen Ende geschafft, Gewicht rauf!`
    };
  }

  if (maxR < lo - 1) {
    let w = round2(Math.round((top * 0.9) / inc) * inc);
    if (w >= top) w = round2(top - inc);
    if (w <= 0) w = top;
    if (w < top) {
      return {
        weight: w, reps: lo, action: 'decrease',
        text: `Letztes Mal unter ${lo} Wdh. – nimm heute ${fmtKg(w)} × ${lo} und arbeite dich wieder hoch`
      };
    }
  }

  if (maxR < lo) {
    return {
      weight: top, reps: lo, action: 'hold',
      text: `Ziel heute: ${fmtKg(top)} × ${lo} – gleiches Gewicht, die Wdh. kommen`
    };
  }

  const target = Math.min(hi, Math.max(lo, minR + 1));
  return {
    weight: top, reps: target, action: 'more',
    text: `Ziel heute: ${fmtKg(top)} × ${target} – versuch 1 Wdh. mehr als letztes Mal`
  };
}

function startSuggestion(type, unit, lo, hi, ex) {
  if (unit === 'min') {
    return { weight: null, reps: lo, action: 'start', text: `Erstes Mal: ${lo}–${hi} min in einem Tempo, bei dem du dich noch unterhalten kannst` };
  }
  if (unit === 'sec') {
    return { weight: null, reps: lo, action: 'start', text: `Erstes Mal: Halte ${lo}–${hi} s, solange die Technik sauber bleibt` };
  }
  if (ex.assisted) {
    return { weight: null, reps: lo, action: 'start', text: `Erstes Mal: Wähle so viel Unterstützung, dass ${lo}–${hi} saubere Wdh. gehen` };
  }
  if (type === 'bodyweight') {
    return { weight: 0, reps: lo, action: 'start', text: `Erstes Mal: Schaff ${lo}–${hi} saubere Wdh. und hör 1–2 vor dem Versagen auf` };
  }
  return { weight: null, reps: lo, action: 'start', text: `Erstes Mal: Wähle ein Gewicht für ${lo}–${hi} saubere Wdh. mit 2–3 Wdh. Reserve` };
}

function timeSuggestion(unit, top, minR, maxR, lo, hi, allAtTop) {
  const u = unit === 'min' ? 'min' : 's';
  const step = unit === 'min' ? 2 : 5;
  const weight = top > 0 ? top : null;
  if (allAtTop) {
    const more = unit === 'min'
      ? 'steigere jetzt Tempo, Steigung oder Widerstand'
      : 'mach es schwerer (Zusatzgewicht oder schwerere Variante)';
    return { weight, reps: hi, action: 'harder', text: `Ziel heute: ${hi} ${u} – ${more}` };
  }
  const target = Math.min(hi, Math.max(lo, minR + step));
  return { weight, reps: target, action: 'more', text: `Ziel heute: ${target} ${u} – etwas länger als letztes Mal` };
}

function assistedSuggestion(top, minR, maxR, lo, hi, allAtTop, inc) {
  if (top <= 0) {
    // Schon ohne Unterstützung trainiert
    const target = allAtTop ? maxR + 1 : Math.min(hi, Math.max(lo, minR + 1));
    return {
      weight: 0, reps: target, action: allAtTop ? 'harder' : 'more',
      text: allAtTop
        ? `Alle Sätze mit ${hi}+ Wdh. ohne Unterstützung – Zeit für freie Klimmzüge. Sonst Ziel heute: ${target} Wdh.`
        : `Ziel heute: ${target} Wdh. ohne Unterstützung – versuch 1 Wdh. mehr`
    };
  }
  if (allAtTop) {
    const w = round2(top - inc);
    if (w <= 0) {
      return { weight: 0, reps: lo, action: 'increase', text: 'Stark! Versuch heute freie Klimmzüge ohne Unterstützung' };
    }
    return {
      weight: w, reps: lo, action: 'increase',
      text: `Ziel heute: ${fmtKg(w)} Unterstützung × ${lo} – weniger Hilfe, mehr Kraft!`
    };
  }
  if (maxR < lo - 1) {
    const w = round2(top + inc);
    return {
      weight: w, reps: lo, action: 'decrease',
      text: `Letztes Mal unter ${lo} Wdh. – nimm heute ${fmtKg(w)} Unterstützung × ${lo}`
    };
  }
  const target = Math.min(hi, Math.max(lo, minR + 1));
  return {
    weight: top, reps: target, action: 'more',
    text: `Ziel heute: ${fmtKg(top)} Unterstützung × ${target} – versuch 1 Wdh. mehr`
  };
}

// ───────────── BEWEGUNGSMUSTER & REGIONEN (auch für eigene Übungen) ─────────────

const MUSCLE_DEFAULT_REGIONS = {
  Brust: [['chest'], ['front-delts', 'triceps']],
  'Rücken': [['lats', 'upper-back'], ['biceps', 'rear-delts']],
  Schultern: [['front-delts', 'side-delts'], ['triceps']],
  Bizeps: [['biceps'], ['forearms']],
  Trizeps: [['triceps'], []],
  Beine: [['quads', 'glutes'], ['hamstrings', 'adductors']],
  Po: [['glutes'], ['hamstrings']],
  Waden: [['calves'], []],
  Bauch: [['abs'], ['obliques']],
  Unterarme: [['forearms'], []],
  'Ganzkörper': [['quads', 'glutes'], ['chest', 'lats', 'abs', 'front-delts']],
  Cardio: [['quads'], ['glutes', 'hamstrings', 'calves']]
};

const PATTERN_DEFAULT_REGIONS = {
  'horizontal-press': [['chest'], ['triceps', 'front-delts']],
  'incline-press': [['chest'], ['front-delts', 'triceps']],
  'vertical-press': [['front-delts'], ['side-delts', 'triceps']],
  fly: [['chest'], ['front-delts']],
  dip: [['triceps', 'chest'], ['front-delts']],
  pulldown: [['lats'], ['biceps', 'upper-back']],
  pullup: [['lats'], ['biceps', 'upper-back']],
  row: [['upper-back', 'lats'], ['biceps', 'rear-delts']],
  pullover: [['lats'], ['triceps']],
  shrug: [['traps'], ['forearms']],
  'lateral-raise': [['side-delts'], ['traps']],
  'front-raise': [['front-delts'], ['side-delts']],
  'rear-fly': [['rear-delts'], ['upper-back', 'traps']],
  'face-pull': [['rear-delts'], ['upper-back', 'traps']],
  curl: [['biceps'], ['forearms']],
  'triceps-extension': [['triceps'], []],
  squat: [['quads', 'glutes'], ['adductors']],
  'leg-press': [['quads', 'glutes'], ['adductors']],
  lunge: [['quads', 'glutes'], ['adductors', 'hamstrings']],
  hinge: [['hamstrings', 'glutes'], ['lower-back']],
  'hip-thrust': [['glutes'], ['hamstrings']],
  'leg-extension': [['quads'], []],
  'leg-curl': [['hamstrings'], ['calves']],
  adduction: [['adductors'], []],
  abduction: [['abductors'], ['glutes']],
  kickback: [['glutes'], ['hamstrings']],
  calf: [['calves'], []],
  crunch: [['abs'], ['obliques']],
  'leg-raise': [['abs'], ['obliques']],
  plank: [['abs'], ['obliques']],
  'anti-rotation': [['obliques'], ['abs']],
  rollout: [['abs'], ['lats', 'obliques']],
  'wrist-curl': [['forearms'], []],
  carry: [['forearms', 'traps'], ['abs', 'obliques']]
};

// Schlüsselwörter für eigene Übungen (normalisiert, ohne Umlaute) → Bewegungsmuster
const PATTERN_KEYWORDS = [
  ['leg-curl', ['beinbeug', 'leg curl']],
  ['wrist-curl', ['handgelenk', 'wrist']],
  ['calf', ['wade', 'calf']],
  ['curl', ['curl', 'bizeps']],
  ['rear-fly', ['reverse butterfly', 'reverse fly', 'rear delt', 'pull apart']],
  ['face-pull', ['face pull', 'facepull']],
  ['incline-press', ['schragbank', 'schrag bank', 'incline press', 'incline bench', 'obere brust']],
  ['horizontal-press', ['bankdruck', 'bench', 'brustpresse', 'chest press', 'liegestutz', 'push up', 'pushup', 'brustdruck']],
  ['vertical-press', ['schulterdruck', 'schulterpresse', 'overhead press', 'military', 'shoulder press', 'arnold']],
  ['fly', ['butterfly', 'fliegend', 'fly', 'flys', 'crossover', 'pec deck']],
  ['dip', ['dip']],
  ['pulldown', ['latzug', 'pulldown', 'lat pull', 'latziehen']],
  ['pullup', ['klimmzug', 'pull up', 'pullup', 'chin up', 'chinup']],
  ['pullover', ['pullover', 'uberzug', 'straight arm']],
  ['row', ['rudern', 'row']],
  ['shrug', ['shrug', 'schulterheben']],
  ['lateral-raise', ['seitheb', 'lateral raise', 'seitliches heben']],
  ['front-raise', ['frontheb', 'front raise']],
  ['triceps-extension', ['trizeps', 'triceps', 'pushdown', 'stirndruck', 'french press', 'skull', 'kickback trizeps']],
  ['leg-press', ['beinpresse', 'leg press']],
  ['leg-extension', ['beinstreck', 'leg extension']],
  ['hip-thrust', ['hip thrust', 'hipthrust', 'glute bridge', 'beckenheben', 'bridge']],
  ['adduction', ['adduktor']],
  ['abduction', ['abduktor']],
  ['kickback', ['kickback']],
  ['lunge', ['ausfall', 'lunge', 'split squat', 'step up', 'stepup']],
  ['squat', ['kniebeug', 'squat', 'hackenschmidt']],
  ['hinge', ['kreuzheb', 'deadlift', 'rdl', 'hyperextension', 'ruckenstreck', 'swing', 'good morning']],
  ['crunch', ['crunch', 'sit up', 'situp', 'bauchmaschine']],
  ['leg-raise', ['beinheb', 'knieheb', 'leg raise', 'knee raise', 'dead bug']],
  ['plank', ['plank', 'stutz', 'seitstutz', 'unterarmstutz']],
  ['anti-rotation', ['pallof']],
  ['rollout', ['ab roller', 'rollout', 'ab wheel']],
  ['carry', ['farmer', 'tragen', 'carry']],
  ['burpee', ['burpee']],
  ['mountain-climber', ['mountain climber']]
];

const CARDIO_KEYWORDS = [
  ['bike', ['rad', 'bike', 'ergometer', 'spinning', 'cycling']],
  ['run', ['lauf', 'jogg', 'run', 'sprint']],
  ['erg', ['ruder', 'rowing']],
  ['stairs', ['stepper', 'treppe', 'stair']],
  ['elliptical', ['crosstrainer', 'ellipt']]
];

const MUSCLE_DEFAULT_PATTERN = {
  Brust: 'horizontal-press', 'Rücken': 'row', Schultern: 'vertical-press', Bizeps: 'curl', Trizeps: 'triceps-extension',
  Beine: 'squat', Po: 'hip-thrust', Waden: 'calf', Bauch: 'crunch', Unterarme: 'wrist-curl', Cardio: 'cardio'
};

function hasKeyword(text, list) {
  const padded = ` ${text}`;
  return list.some((k) => padded.includes(` ${k}`));
}

function validRegionList(list) {
  return Array.isArray(list) ? [...new Set(list.filter((r) => MUSCLE_REGIONS.includes(r)))] : [];
}

function cleanRegions(regions) {
  if (!regions || typeof regions !== 'object') return null;
  const primary = validRegionList(regions.primary);
  const secondary = validRegionList(regions.secondary).filter((r) => !primary.includes(r));
  return primary.length || secondary.length ? { primary, secondary } : null;
}

function guessPattern(ex) {
  if (ex.type === 'cardio' || ex.muscle === 'Cardio') return 'cardio';
  const text = norm(`${ex.name || ''} ${(ex.aliases || []).join(' ')}`);
  if (text) {
    for (const [pattern, keys] of PATTERN_KEYWORDS) if (hasKeyword(text, keys)) return pattern;
  }
  return MUSCLE_DEFAULT_PATTERN[ex.muscle] || 'generic';
}

function guessAnim(ex, pattern) {
  const text = norm(ex.name || '');
  if (pattern === 'cardio') {
    for (const [anim, keys] of CARDIO_KEYWORDS) if (hasKeyword(text, keys)) return anim;
    return 'walk';
  }
  if (pattern === 'plank' && text.includes('seit')) return 'side-plank';
  if (pattern === 'calf' && hasKeyword(text, ['sitz', 'seated'])) return 'calf-seated';
  if (pattern === 'curl' && hasKeyword(text, ['schrag', 'incline'])) return 'curl-incline';
  if (pattern === 'curl' && hasKeyword(text, ['scott', 'preacher'])) return 'curl-preacher';
  if (pattern === 'horizontal-press' && ex.equipment === 'Körpergewicht') return 'pushup';
  if (pattern === 'lunge' && hasKeyword(text, ['bulgar', 'split'])) return 'split-squat';
  if (pattern === 'lunge' && hasKeyword(text, ['step'])) return 'step-up';
  if (pattern === 'hinge' && hasKeyword(text, ['rumän', 'ruman', 'rdl', 'romanian'])) return 'rdl';
  if (pattern === 'hinge' && hasKeyword(text, ['hyperext', 'ruckenstreck'])) return ex.equipment === 'Maschine' ? 'back-machine' : 'hyper';
  if (pattern === 'leg-curl' && hasKeyword(text, ['liegend', 'lying'])) return 'leg-curl-lying';
  if (pattern === 'leg-raise' && hasKeyword(text, ['hang', 'knie'])) return 'knee-raise';
  return '';
}

/**
 * Bewegungsmuster, Animations-Variante und Muskel-Regionen einer Übung.
 * Funktioniert für Bibliotheks-Übungen (ID oder Objekt) und eigene Übungen ({ name, muscle, equipment, type }).
 * → { pattern, anim, regions:{ primary:[], secondary:[] } } – nie null.
 */
export function exerciseMotion(exerciseOrId) {
  const ex = typeof exerciseOrId === 'string'
    ? (findExercise(exerciseOrId) || { id: exerciseOrId })
    : (exerciseOrId || {});
  if (!ex.custom && ex.id && MOTION_TABLE[ex.id]) return motionFor(ex.id);
  const pattern = PATTERNS.includes(ex.pattern) ? ex.pattern : guessPattern(ex);
  const regions = cleanRegions(ex.regions) || (() => {
    const d = PATTERN_DEFAULT_REGIONS[pattern] || MUSCLE_DEFAULT_REGIONS[ex.muscle] || [[], []];
    return { primary: d[0].slice(), secondary: d[1].slice() };
  })();
  return { pattern, anim: typeof ex.anim === 'string' && ex.anim ? ex.anim : guessAnim(ex, pattern), regions };
}

/** Muskel-Regionen einer Übung → { primary, secondary } (nie null, ggf. leere Arrays). */
export function exerciseRegions(exerciseOrId) {
  return exerciseMotion(exerciseOrId).regions;
}

// ───────────── STARTGEWICHT SCHÄTZEN ─────────────

// Geschätzte Maximalkraft (1RM) relativ zum 1RM im Bankdrücken mit der Langhantel.
// Kurzhantel-/Kabelwerte gelten je Hand bzw. Seite. [Familie, Faktor]
// Gleiche Familie = gut übertragbar (Konfidenz „mittel“), andere Familie = grobe Schätzung („niedrig“).
const STRENGTH = {
  'bench-press': ['press', 1],
  'smith-bench-press': ['press', 0.95],
  'db-bench-press': ['press', 0.4],
  'chest-press-machine': ['press', 1.1],
  'incline-bench-press': ['press', 0.8],
  'incline-db-press': ['press', 0.33],
  'incline-chest-press-machine': ['press', 0.95],
  'close-grip-bench': ['press', 0.88],
  'dips-machine': ['press', 1],
  'pec-deck': ['fly', 0.55],
  'cable-crossover': ['fly', 0.18],
  'db-fly': ['fly', 0.16],
  'overhead-press': ['ohp', 0.65],
  'shoulder-press-machine': ['ohp', 0.62],
  'db-shoulder-press': ['ohp', 0.26],
  'lateral-raise': ['raise', 0.12],
  'cable-lateral-raise': ['raise', 0.08],
  'lateral-raise-machine': ['raise', 0.35],
  'front-raise': ['raise', 0.12],
  'reverse-pec-deck': ['rear', 0.45],
  'face-pull': ['rear', 0.35],
  'rear-delt-fly': ['rear', 0.1],
  'lat-pulldown': ['pull', 1.15],
  'lat-pulldown-close': ['pull', 1.15],
  'straight-arm-pulldown': ['pull', 0.4],
  'seated-cable-row': ['pull', 1.05],
  'seated-row-machine': ['pull', 1.1],
  'db-row': ['pull', 0.45],
  'barbell-row': ['pull', 0.85],
  't-bar-row': ['pull', 0.8],
  deadlift: ['hinge', 1.55],
  'romanian-deadlift': ['hinge', 1.15],
  'db-romanian-deadlift': ['hinge', 0.5],
  'back-extension-machine': ['hinge', 0.9],
  'kettlebell-swing': ['hinge', 0.35],
  squat: ['squat', 1.25],
  'smith-squat': ['squat', 1.2],
  'hack-squat': ['squat', 1.35],
  'leg-press': ['squat', 2.6],
  'goblet-squat': ['squat', 0.4],
  'walking-lunge': ['squat', 0.25],
  'bulgarian-split-squat': ['squat', 0.25],
  'step-up': ['squat', 0.22],
  'leg-extension': ['legs', 0.75],
  'lying-leg-curl': ['legs', 0.55],
  'seated-leg-curl': ['legs', 0.6],
  'adductor-machine': ['legs', 0.9],
  'abductor-machine': ['legs', 0.9],
  'hip-thrust': ['glute', 1.4],
  'glute-machine': ['glute', 1.2],
  'cable-kickback': ['glute', 0.2],
  'standing-calf-raise': ['calf', 1.3],
  'seated-calf-raise': ['calf', 0.7],
  'leg-press-calf-raise': ['calf', 2],
  'barbell-curl': ['arms', 0.45],
  'ez-bar-curl': ['arms', 0.45],
  'db-curl': ['arms', 0.2],
  'hammer-curl': ['arms', 0.22],
  'cable-curl': ['arms', 0.45],
  'preacher-curl-machine': ['arms', 0.4],
  'incline-db-curl': ['arms', 0.16],
  'reverse-curl': ['arms', 0.33],
  'triceps-pushdown': ['arms', 0.5],
  'overhead-cable-extension': ['arms', 0.42],
  'skull-crusher': ['arms', 0.42],
  'db-overhead-extension': ['arms', 0.3],
  shrug: ['grip', 0.6],
  'farmers-walk': ['grip', 0.55],
  'wrist-curl': ['grip', 0.12],
  'cable-crunch': ['core', 0.55],
  'ab-machine': ['core', 0.55],
  'pallof-press': ['core', 0.18]
};

// Familien, aus denen sich die Grundkraft gut ablesen lässt (für familienfremde Schätzungen bevorzugt)
const ANCHOR_FAMILIES = ['press', 'pull', 'squat', 'hinge', 'ohp'];
const LOWER_FAMILIES = ['squat', 'hinge', 'legs', 'glute', 'calf'];
const KB_SIZES = [4, 6, 8, 10, 12, 14, 16, 20, 24, 28, 32, 36, 40, 48];
const MAX_EST_REPS = 15;
const TARGET_RIR = 2;

const epley = (w, r) => w * (1 + Math.min(r, MAX_EST_REPS) / 30);
const loadFor = (oneRm, reps) => oneRm / (1 + (Math.min(reps, MAX_EST_REPS) + TARGET_RIR) / 30);
const kgText = (n) => `${String(round2(n)).replace('.', ',')} kg`;

/** Gewicht auf übliche Abstufungen runden (Langhantel 2,5 kg ab 20 kg, Kurzhantel 1 kg bis 10 kg, dann 2 kg …). */
export function roundLoad(weight, equipment, mode = 'nearest') {
  const w = Math.max(0, toNum(weight));
  const r = mode === 'down' ? Math.floor : Math.round;
  switch (equipment) {
    case 'Kurzhantel':
      return w < 9.5 ? Math.max(1, r(w)) : Math.max(10, r(w / 2) * 2);
    case 'Kettlebell': {
      const fit = mode === 'down' ? KB_SIZES.filter((k) => k <= w) : KB_SIZES;
      const pool = fit.length ? fit : [KB_SIZES[0]];
      return pool.reduce((best, k) => (Math.abs(k - w) < Math.abs(best - w) ? k : best), pool[0]);
    }
    case 'Langhantel':
      return Math.max(20, r(w / 2.5) * 2.5);
    case 'SZ-Stange':
      return Math.max(10, r(w / 2.5) * 2.5);
    default:
      return Math.max(2.5, r(w / 2.5) * 2.5);
  }
}

function sessionDate(s) {
  return typeof s?.date === 'string' ? s.date : '';
}

// Bester Satz (höchstes geschätztes 1RM) der letzten Einheiten einer Übung
function bestRecent(sessions, count = 3) {
  const list = (Array.isArray(sessions) ? sessions : [])
    .filter((s) => s && Array.isArray(s.sets))
    .sort((a, b) => sessionDate(b).localeCompare(sessionDate(a)))
    .slice(0, count);
  let best = null;
  for (const s of list) {
    for (const set of usableSets(s.sets)) {
      if (set.weight <= 0 || set.reps <= 0) continue;
      const e = epley(set.weight, set.reps);
      if (!best || e > best.e1rm) best = { e1rm: e, weight: set.weight, reps: set.reps, date: sessionDate(s) };
    }
  }
  return best;
}

function median(nums) {
  const s = nums.slice().sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

function shortName(ex) {
  return String(ex.name || '').trim();
}

/**
 * Startgewicht für eine Übung schätzen.
 * historyByExercise: { exerciseId: [{ date, sets:[{weight, reps, done}] }] } (z. B. aus buildExerciseHistory)
 * bodyweight: kg; options.sex: 'm' | 'f' (für Anfänger-Faustwerte)
 * → { weight, reps, basis, confidence:'hoch'|'mittel'|'niedrig', text, source:'history'|'related'|'bodyweight', perHand }
 *   oder null (Übung ohne Zusatzgewicht, Cardio, unbekannte Übung).
 */
export function estimateStartWeight(exerciseId, historyByExercise = {}, bodyweight = 75, options = {}) {
  const ex = typeof exerciseId === 'string' ? findExercise(exerciseId) : exerciseId && exerciseId.id ? findExercise(exerciseId.id) : null;
  if (!ex) return null;
  const target = STRENGTH[ex.id];
  const assisted = !!ex.assisted;
  if (!assisted && (!target || ex.type !== 'weight')) return null;

  const { lo, hi } = parseRepRange(ex.repRange);
  const reps = ex.unit === 'reps' ? Math.max(lo, Math.min(hi, Math.round((lo + hi) / 2))) : 12;
  const bwRaw = toNum(bodyweight);
  const bwKnown = bwRaw >= 30 && bwRaw <= 300;
  const bw = bwKnown ? bwRaw : 75;
  const female = options && options.sex === 'f';
  const perHand = (ex.equipment === 'Kurzhantel' && !['db-overhead-extension', 'goblet-squat'].includes(ex.id)) ||
    ['cable-crossover', 'cable-lateral-raise'].includes(ex.id);

  const hist = historyByExercise && typeof historyByExercise === 'object' ? historyByExercise : {};
  const fam = assisted ? 'pull' : target[0];
  const factor = assisted ? STRENGTH['lat-pulldown'][1] : target[1];

  // Quellen sammeln
  const sources = [];
  for (const id of Object.keys(hist)) {
    const st = STRENGTH[id];
    const src = findExercise(id);
    if (!st || !src || src.assisted || src.type !== 'weight') continue;
    const best = bestRecent(hist[id]);
    if (best) sources.push({ id, ex: src, fam: st[0], f: st[1], anchor: best.e1rm / st[1], ...best });
  }
  const byRecent = (a, b) => b.date.localeCompare(a.date) || b.e1rm - a.e1rm;
  const own = sources.find((s) => s.id === ex.id);
  const sameFam = sources.filter((s) => s.fam === fam && s.id !== ex.id).sort(byRecent);
  // Anker derselben Körperhälfte zuerst (Oberkörper-Übung → Bank/Rudern/Schulterdrücken, Beine → Kniebeuge/Kreuzheben)
  const half = (f) => (LOWER_FAMILIES.includes(f) ? 'lower' : 'upper');
  const anchorAll = sources.filter((s) => s.fam !== fam && ANCHOR_FAMILIES.includes(s.fam));
  const anchorNear = anchorAll.filter((s) => half(s.fam) === half(fam)).sort(byRecent);
  const anchorFam = anchorNear.length ? anchorNear : anchorAll.sort(byRecent);
  const otherFam = sources.filter((s) => s.fam !== fam && !ANCHOR_FAMILIES.includes(s.fam)).sort(byRecent);

  let oneRm;
  let confidence;
  let source;
  let ref = null;
  if (own && !assisted) {
    oneRm = own.e1rm;
    confidence = 'hoch';
    source = 'history';
    ref = own;
  } else {
    const tier = sameFam.length ? sameFam : anchorFam.length ? anchorFam : otherFam;
    if (tier.length) {
      const pick = tier.slice(0, 3);
      oneRm = median(pick.map((s) => s.anchor)) * factor;
      confidence = tier === sameFam ? 'mittel' : 'niedrig';
      source = 'related';
      ref = pick[0];
    } else {
      oneRm = bw * (female ? 0.35 : 0.6) * 0.9 * factor;
      confidence = 'niedrig';
      source = 'bodyweight';
    }
  }

  const basis = ref
    ? `${shortName(ref.ex)} ${kgText(ref.weight)} × ${ref.reps}`
    : `Körpergewicht ${kgText(bw)} (Anfänger-Faustwert)`;
  const machineNote = ['Maschine', 'Kabelzug', 'Smith-Maschine'].includes(ex.equipment)
    ? ' Gewichte an Maschinen unterscheiden sich je nach Gerät – nimm die nächstliegende Stufe.'
    : '';

  if (assisted) {
    if (!bwKnown && source === 'bodyweight') return null;
    const capacity = loadFor(oneRm, reps);
    const assist = Math.max(0, Math.ceil((bw * 0.95 - capacity) / 5) * 5);
    const text = assist > 0
      ? `Startwert: ${kgText(assist)} Unterstützung für ${reps} Wdh. – geschätzt aus ${basis}.${machineNote} Weniger Unterstützung = schwerer.`
      : `Du bist vermutlich stark genug für freie Klimmzüge – starte mit wenig Unterstützung und taste dich heran.`;
    return { weight: assist, reps, basis, confidence: source === 'bodyweight' ? 'niedrig' : confidence, text, source, perHand: false };
  }

  const raw = loadFor(oneRm, reps);
  const weight = roundLoad(raw, ex.equipment, source === 'history' ? 'nearest' : 'down');
  const hand = perHand ? ' pro Hand' : '';
  const why = source === 'history'
    ? `aus deinem letzten Training (${basis}, ca. ${kgText(Math.round(oneRm))} Maximalkraft)`
    : source === 'related'
      ? `aus ${basis} (ca. ${kgText(Math.round(oneRm))} Maximalkraft hier)`
      : `aus deinem Körpergewicht – ein vorsichtiger Anfänger-Faustwert`;
  const text = `Startgewicht: ${kgText(weight)}${hand} × ${reps}, geschätzt ${why}. Ziel: ${TARGET_RIR} Wdh. Reserve – war es zu leicht, nimm im nächsten Satz mehr.${machineNote}`;
  return { weight, reps, basis, confidence, text, source, perHand };
}

// ───────────── VERLAUF-HELFER ─────────────

function workoutSortKey(w) {
  return `${typeof w.date === 'string' ? w.date : ''}|${String(Number(w.startedAt) || Number(w.createdAt) || 0).padStart(15, '0')}`;
}

function cleanSets(sets) {
  return usableSets(sets);
}

/**
 * Letzte Leistung einer Übung aus der Workout-Liste.
 * options.excludeId: Workout-ID überspringen (z. B. das laufende); options.before: nur Workouts vor diesem Datum.
 * → { date, workoutId, sets:[{weight, reps, done}], bestSet:{weight, reps, done}, e1rm } oder null
 */
export function lastPerformance(exerciseId, workouts, { excludeId = null, before = '' } = {}) {
  if (!exerciseId || !Array.isArray(workouts)) return null;
  const list = workouts
    .filter((w) => w && w.id !== excludeId && Array.isArray(w.exercises) && (!before || (typeof w.date === 'string' && w.date < before)))
    .sort((a, b) => workoutSortKey(b).localeCompare(workoutSortKey(a)));
  for (const w of list) {
    const raw = w.exercises
      .filter((e) => e && e.exerciseId === exerciseId && Array.isArray(e.sets))
      .flatMap((e) => e.sets);
    const sets = cleanSets(raw);
    if (!sets.length) continue;
    let bestSet = sets[0];
    let bestScore = -1;
    for (const s of sets) {
      const score = s.weight > 0 ? epley(s.weight, s.reps) : s.reps / 1000;
      if (score > bestScore) { bestScore = score; bestSet = s; }
    }
    return {
      date: typeof w.date === 'string' ? w.date : '',
      workoutId: w.id ?? null,
      sets,
      bestSet,
      e1rm: bestSet.weight > 0 ? Math.round(epley(bestSet.weight, bestSet.reps) * 10) / 10 : null
    };
  }
  return null;
}

/** Workouts → { exerciseId: [{ date, sets }] } (neueste zuerst) – passend für estimateStartWeight. */
export function buildExerciseHistory(workouts, { excludeId = null } = {}) {
  const out = {};
  const list = (Array.isArray(workouts) ? workouts : [])
    .filter((w) => w && w.id !== excludeId && Array.isArray(w.exercises))
    .sort((a, b) => workoutSortKey(b).localeCompare(workoutSortKey(a)));
  for (const w of list) {
    for (const e of w.exercises) {
      if (!e || !e.exerciseId || !Array.isArray(e.sets)) continue;
      const sets = cleanSets(e.sets);
      if (!sets.length) continue;
      (out[e.exerciseId] = out[e.exerciseId] || []).push({ date: typeof w.date === 'string' ? w.date : '', sets });
    }
  }
  return out;
}

// ───────────── SPLIT-VORLAGEN (für Trainingspläne) ─────────────

const planEx = (exerciseId, sets, reps) => ({ exerciseId, sets, reps });

export const SPLIT_TEMPLATES = [
  {
    id: 'fullbody-ab', name: 'Ganzkörper A/B', short: 'Ganzkörper', daysPerWeek: 3, weekdays: [1, 3, 5], level: 'anfaenger', recommended: true,
    description: 'Der beste Einstieg: Jeder Muskel kommt 3× pro Woche dran – du lernst die Technik schnell und wirst stetig stärker. Tag A und B im Wechsel, z. B. Mo/Mi/Fr.',
    days: [
      {
        id: 'a', name: 'Ganzkörper A', focus: 'Beine, Brust, Rücken',
        exercises: [
          planEx('leg-press', 3, '10-12'), planEx('chest-press-machine', 3, '8-12'), planEx('lat-pulldown', 3, '8-12'),
          planEx('seated-leg-curl', 2, '10-12'), planEx('lateral-raise', 2, '12-15'), planEx('cable-curl', 2, '10-15'), planEx('plank', 2, '20-45')
        ]
      },
      {
        id: 'b', name: 'Ganzkörper B', focus: 'Beine, Schultern, Rücken',
        exercises: [
          planEx('goblet-squat', 3, '8-12'), planEx('seated-row-machine', 3, '8-12'), planEx('shoulder-press-machine', 3, '8-12'),
          planEx('db-romanian-deadlift', 3, '8-12'), planEx('pec-deck', 2, '12-15'), planEx('triceps-pushdown', 2, '10-15'), planEx('ab-machine', 2, '10-15')
        ]
      }
    ]
  },
  {
    id: 'upper-lower', name: 'Oberkörper/Unterkörper', short: 'OK/UK', daysPerWeek: 4, weekdays: [1, 2, 4, 5], level: 'anfaenger',
    description: 'Vier kurze Einheiten pro Woche, jeder Muskel 2× – ideal nach den ersten 2–3 Monaten Ganzkörper. Z. B. Mo/Di/Do/Fr.',
    days: [
      {
        id: 'upper-a', name: 'Oberkörper A', focus: 'Brust, Rücken, Schultern, Arme',
        exercises: [
          planEx('bench-press', 3, '6-10'), planEx('lat-pulldown', 3, '8-12'), planEx('shoulder-press-machine', 3, '8-12'),
          planEx('seated-cable-row', 3, '8-12'), planEx('lateral-raise', 2, '12-15'), planEx('triceps-pushdown', 2, '10-15'), planEx('db-curl', 2, '8-12')
        ]
      },
      {
        id: 'lower-a', name: 'Unterkörper A', focus: 'Beine, Po, Waden, Bauch',
        exercises: [
          planEx('leg-press', 3, '10-12'), planEx('romanian-deadlift', 3, '8-10'), planEx('leg-extension', 2, '10-15'),
          planEx('seated-leg-curl', 3, '10-12'), planEx('standing-calf-raise', 3, '10-15'), planEx('cable-crunch', 2, '10-15')
        ]
      },
      {
        id: 'upper-b', name: 'Oberkörper B', focus: 'Brust, Rücken, Schultern, Arme',
        exercises: [
          planEx('incline-chest-press-machine', 3, '8-12'), planEx('seated-row-machine', 3, '8-12'), planEx('db-shoulder-press', 3, '8-12'),
          planEx('assisted-pull-up', 3, '6-10'), planEx('reverse-pec-deck', 2, '12-15'), planEx('hammer-curl', 2, '8-12'), planEx('overhead-cable-extension', 2, '10-15')
        ]
      },
      {
        id: 'lower-b', name: 'Unterkörper B', focus: 'Beine, Po, Waden, Bauch',
        exercises: [
          planEx('squat', 3, '6-10'), planEx('hip-thrust', 3, '8-12'), planEx('lying-leg-curl', 3, '10-12'),
          planEx('walking-lunge', 2, '8-12'), planEx('seated-calf-raise', 3, '12-15'), planEx('hanging-knee-raise', 2, '8-15')
        ]
      }
    ]
  },
  {
    id: 'ppl', name: 'Push/Pull/Beine', short: 'PPL', daysPerWeek: 3, weekdays: [1, 3, 5], level: 'anfaenger',
    description: 'Drücken, Ziehen und Beine an getrennten Tagen – klar strukturiert. 3× pro Woche als Einstieg, später 6× (jeder Muskel 2× pro Woche).',
    days: [
      {
        id: 'push', name: 'Push', focus: 'Brust, Schultern, Trizeps',
        exercises: [
          planEx('bench-press', 3, '6-10'), planEx('shoulder-press-machine', 3, '8-12'), planEx('incline-chest-press-machine', 3, '8-12'),
          planEx('lateral-raise', 3, '12-15'), planEx('triceps-pushdown', 3, '10-15'), planEx('overhead-cable-extension', 2, '10-15')
        ]
      },
      {
        id: 'pull', name: 'Pull', focus: 'Rücken, hintere Schulter, Bizeps',
        exercises: [
          planEx('lat-pulldown', 3, '8-12'), planEx('seated-row-machine', 3, '8-12'), planEx('seated-cable-row', 2, '10-12'),
          planEx('face-pull', 3, '12-15'), planEx('ez-bar-curl', 3, '8-12'), planEx('hammer-curl', 2, '8-12')
        ]
      },
      {
        id: 'legs', name: 'Beine', focus: 'Beine, Po, Waden, Bauch',
        exercises: [
          planEx('leg-press', 3, '10-12'), planEx('db-romanian-deadlift', 3, '8-12'), planEx('leg-extension', 2, '10-15'),
          planEx('seated-leg-curl', 3, '10-12'), planEx('standing-calf-raise', 3, '10-15'), planEx('ab-machine', 2, '10-15')
        ]
      }
    ]
  }
];
