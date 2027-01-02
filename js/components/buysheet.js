// Fenster „Auf die Einkaufsliste“: zeigt je Zutat Bedarf, Vorrat und was fehlt. Genutzt vom Gericht, vom Wochenplan und vom Vorrat.
import { esc, openSheet, toast, haptic } from '../core/ui.js';
import { icon } from '../core/icons.js';
import { needsOf, planBuy, applyBuy, buyText, shopName, amountText } from '../services/pantry.js';

const WHY = {
  stock: () => 'reicht',
  unknown: () => 'im Vorrat ohne Menge, schau kurz nach',
  listed: () => 'steht schon auf der Liste'
};

function rowSub(r) {
  const need = amountText(r.need, r.need.g);
  const have = r.have > 0 ? `${r.reserved > 0 ? 'im Vorrat bleiben' : 'im Vorrat'} ${amountText(r.need, r.have) || 'genug'}` : r.reserved > 0 ? 'der Vorrat geht vorher für andere Gerichte weg' : '';
  return [need ? `braucht ${need}` : '', have, r.others > 0 ? 'zählt mit, was schon drauf steht' : '', r.why ? WHY[r.why]() : ''].filter(Boolean).join(' · ');
}

/**
 * dishes: [Zutaten[]], src: Herkunft (siehe planBuy), before: Gerichte, die vorher noch aus dem Vorrat gekocht werden.
 * → Promise<Anzahl> (0 = nichts geändert)
 */
export function openBuySheet({ title = 'Auf die Einkaufsliste', dishes, src, before = [] }) {
  return new Promise((resolve) => {
    const rows = planBuy(needsOf(dishes), { src, reserved: needsOf(before) });
    let count = 0;
    if (!rows.length) {
      toast('Keine Zutaten mit Menge gefunden');
      resolve(0);
      return;
    }
    const rowHtml = (r) => `
      <button type="button" class="list-item tappable bs-row${r.on ? '' : ' off'}" role="checkbox" aria-checked="${r.on}" data-key="${esc(r.key)}">
        <span class="check${r.on ? ' on' : ''}" aria-hidden="true"></span>
        <span class="li-main">
          <span class="li-title">${esc(r.on ? buyText(r.need, r.buy || r.gross) : shopName(r.need))}</span>
          <span class="li-sub wrap">${esc(rowSub(r))}</span>
        </span>
      </button>`;
    const missing = rows.filter((r) => r.on);
    const there = rows.filter((r) => !r.on);
    const sheet = openSheet({
      title,
      body: `
        ${missing.length ? `<p class="bs-head">Fehlt</p><div class="list">${missing.map(rowHtml).join('')}</div>` : `<div class="bs-done">${icon('circle-check', { size: 20 })}<span>Alles da. Du musst nichts kaufen.</span></div>`}
        ${there.length ? `<p class="bs-head">Hast du schon</p><div class="list">${there.map(rowHtml).join('')}</div>` : ''}`,
      footer: '<button type="button" class="btn primary block" data-act="buy"></button>',
      className: 'bs-sheet',
      onClose: () => resolve(count)
    });
    const btn = sheet.footer.querySelector('[data-act="buy"]');
    const hadOwn = rows.some((r) => r.note && r.note.need && r.note.need[src]);
    const paint = () => {
      const n = rows.filter((r) => r.on).length;
      btn.textContent = n ? `${n} auf die Einkaufsliste` : hadOwn ? 'Liste anpassen' : 'Nichts ausgewählt';
      btn.disabled = !n && !hadOwn;
    };
    paint();
    sheet.body.addEventListener('click', (ev) => {
      const el = ev.target instanceof Element ? ev.target.closest('.bs-row') : null;
      const r = el && rows.find((x) => x.key === el.dataset.key);
      if (!r) return;
      r.on = !r.on;
      haptic();
      el.outerHTML = rowHtml(r);
      paint();
    });
    btn.addEventListener('click', () => {
      const res = applyBuy(rows, src);
      count = res.count;
      haptic();
      sheet.close();
      toast(count ? `${count === 1 ? '1 Zutat steht' : `${count} Zutaten stehen`} auf der Einkaufsliste` : 'Einkaufsliste angepasst', { actionText: 'Rückgängig', onAction: res.undo });
    });
  });
}
