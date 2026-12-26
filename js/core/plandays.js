// Reihenfolge der Trainingsplan-Tage (Wochenplan in training.js, „Nächstes Training“ auf Home).

/**
 * Verteilt die Plan-Tage auf offene Einheiten (in Datumsreihenfolge). pins[i] = selbst festgelegter Tag oder ''.
 * Der Rest wird automatisch gefüllt: Es kommt dran, was am längsten her ist, aber nicht, was schon kurz danach
 * festgelegt ist. Ohne Festlegungen ergibt das die normale Reihenfolge. history = trainierte Tag-IDs, älteste zuerst.
 */
export function assignPlanDays(ids, history, pins) {
  const n = ids.length;
  const lastAt = new Map();
  let seq = 0;
  let prev = -1;
  const use = (id) => {
    lastAt.set(id, ++seq);
    prev = ids.indexOf(id);
  };
  history.forEach(use);
  return pins.map((pin, i) => {
    let id = pin;
    if (!id) {
      const soon = new Set(pins.slice(i + 1, i + n));
      const free = ids.filter((x) => !soon.has(x));
      const order = (x) => (ids.indexOf(x) - prev - 1 + n) % n;
      id = (free.length ? free : ids).slice().sort((a, b) => (lastAt.get(a) || 0) - (lastAt.get(b) || 0) || order(a) - order(b))[0];
    }
    use(id);
    return id;
  });
}
