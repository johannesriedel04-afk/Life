// Ziehen-zum-Sortieren per Griff (Pointer Events) – gemeinsam genutzt von Notizen und Trainingsplan.
//   setupReorder(container, { row, grip, indicator, onDrop, onState }) → { active, destroy() }
//     row / grip  CSS-Selektoren; jede Zeile braucht ein data-id
//     indicator   'shift' = andere Zeilen rücken auf, 'line' = dicke Linie zeigt die Einfügestelle
//     scroller    Element, das statt der Seite scrollt (z. B. der Inhalt eines Fensters)
//     onDrop(ids, { id, from, to })  neue Reihenfolge der data-ids (nur bei Änderung)
//     onState(active)                Start/Ende des Ziehens (z. B. um Re-Render aufzuschieben)
// Klassen: .ro-active am Container, .ro-dragging an der Zeile, .ro-line = Einfügelinie (components.css).
import { haptic } from './ui.js';

const EDGE = 90;        // px am Bildschirmrand, ab denen automatisch gescrollt wird
const MAX_SPEED = 14;   // px pro Frame

export function setupReorder(container, { row = '.ro-row', grip = '.ro-grip', indicator = 'shift', scroller = null, onDrop = () => {}, onState = () => {} } = {}) {
  let st = null;

  const scrollTop = () => (scroller ? scroller.scrollTop : window.scrollY || 0);

  // Einfügelinie zwischen die Zeilen setzen (Koordinaten relativ zum Container).
  const placeLine = () => {
    const { line, rects, from, to, contTop } = st;
    if (to === from) { line.style.display = 'none'; return; }
    const i = to > from ? to : to - 1; // Lücke hinter Zeile i
    const y = i < 0 ? rects[0].top : i >= rects.length - 1 ? rects[rects.length - 1].bottom : (rects[i].bottom + rects[i + 1].top) / 2;
    line.style.display = 'block';
    line.style.transform = `translateY(${y - contTop}px)`;
  };

  const update = () => {
    const { rows, rects, from, h } = st;
    const minDy = rects[0].top - rects[from].top;
    const maxDy = rects[rects.length - 1].bottom - rects[from].bottom;
    const raw = st.y - st.y0 + scrollTop() - st.scroll0;
    const dy = Math.max(minDy, Math.min(maxDy, raw));
    st.row.style.transform = `translateY(${dy}px)`;
    // Ziel nach dem Finger, nicht nach der begrenzten Zeile: die käme nie über die Mitte der ersten/letzten Zeile.
    const center = rects[from].top + rects[from].height / 2 + raw;
    let to = from;
    rects.forEach((r, i) => {
      const mid = r.top + r.height / 2;
      if (i < from && center < mid) to = Math.min(to, i);
      if (i > from && center > mid) to = Math.max(to, i);
    });
    if (to === st.to) return;
    st.to = to;
    haptic(5);
    if (indicator === 'line') { placeLine(); return; }
    rows.forEach((r, i) => {
      if (i === from) return;
      let shift = 0;
      if (from < to && i > from && i <= to) shift = -h;
      else if (from > to && i >= to && i < from) shift = h;
      r.style.transform = shift ? `translateY(${shift}px)` : '';
    });
  };

  // Lange Listen: am oberen/unteren Rand weiterscrollen.
  const autoScroll = () => {
    if (!st) return;
    const box = scroller ? scroller.getBoundingClientRect() : null;
    const top = box ? box.top + EDGE / 2 : EDGE + 60;
    const bottom = box ? box.bottom - EDGE / 2 : window.innerHeight - EDGE;
    const over = st.y < top ? st.y - top : st.y > bottom ? st.y - bottom : 0;
    if (over && st.moved) {
      const before = scrollTop();
      (scroller || window).scrollBy(0, Math.max(-MAX_SPEED, Math.min(MAX_SPEED, over / 5)));
      if (scrollTop() !== before) update();
    }
    st.raf = requestAnimationFrame(autoScroll);
  };

  const onDown = (e) => {
    const g = e.target instanceof Element ? e.target.closest(grip) : null;
    if (!g || st || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const el = g.closest(row);
    if (!el || !container.contains(el)) return;
    const rows = Array.from(container.querySelectorAll(row));
    const from = rows.indexOf(el);
    if (from === -1 || rows.length < 2) return;
    e.preventDefault();
    const rects = rows.map((r) => r.getBoundingClientRect());
    st = {
      row: el, rows, rects, from, to: from, y0: e.clientY, y: e.clientY, scroll0: scrollTop(), pid: e.pointerId,
      h: rects[from].height, contTop: container.getBoundingClientRect().top + container.clientTop, moved: false, raf: 0, line: null
    };
    if (indicator === 'line') {
      st.line = document.createElement('div');
      st.line.className = 'ro-line';
      st.line.setAttribute('aria-hidden', 'true');
      container.append(st.line);
    }
    try { g.setPointerCapture(e.pointerId); } catch (err) { /* ignorieren */ }
    el.classList.add('ro-dragging');
    container.classList.add('ro-active');
    onState(true);
    haptic();
    st.raf = requestAnimationFrame(autoScroll);
  };

  const onMove = (e) => {
    if (!st || e.pointerId !== st.pid) return;
    if (e.cancelable) e.preventDefault();
    st.y = e.clientY;
    if (Math.abs(st.y - st.y0) > 4) st.moved = true;
    update();
  };

  const finish = (e, commit) => {
    if (!st || (e && e.pointerId !== st.pid)) return;
    const { rows, from, to, row: el, line, raf } = st;
    st = null;
    cancelAnimationFrame(raf);
    if (line) line.remove();
    rows.forEach((r) => { r.style.transform = ''; });
    el.classList.remove('ro-dragging');
    container.classList.remove('ro-active');
    const ids = rows.map((r) => r.dataset.id);
    const changed = commit && from !== to;
    if (changed) {
      const [moved] = ids.splice(from, 1);
      ids.splice(to, 0, moved);
    }
    onState(false);
    if (changed) onDrop(ids, { id: ids[to], from, to });
  };
  const onUp = (e) => finish(e, true);
  const onCancel = (e) => finish(e, false);

  container.addEventListener('pointerdown', onDown);
  container.addEventListener('pointermove', onMove);
  container.addEventListener('pointerup', onUp);
  container.addEventListener('pointercancel', onCancel);
  container.addEventListener('lostpointercapture', onUp);

  return {
    get active() { return Boolean(st); },
    destroy() {
      finish(null, false);
      container.removeEventListener('pointerdown', onDown);
      container.removeEventListener('pointermove', onMove);
      container.removeEventListener('pointerup', onUp);
      container.removeEventListener('pointercancel', onCancel);
      container.removeEventListener('lostpointercapture', onUp);
    }
  };
}
