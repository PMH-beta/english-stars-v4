// src/modules/klappen.js
// Weiches Auf- und Zuklappen der Statistik-Abschnitte (30.11.2026, Nutzer: „schaut
// abgehakt aus, wie es aufgeht und zugeht“). Betrifft die Klapp-Abschnitte im
// Profil (Bilanz, So lernst du, Wochenziel …) und die Übungsarten der
// Deck-Statistik. Ohne das sprang der Inhalt in einem Bild auf bzw. weg.
//
// Animiert wird nur der Inhalt unter der Kopfzeile (Höhe 0 ↔ natürliche Höhe,
// overflow:hidden), nicht das <details> selbst: So kollabieren die Außenabstände
// davor und danach wie ohne Animation, und am Ende springt nichts. Ein Tippen
// mitten im Lauf kehrt ihn von der aktuellen Höhe aus um.
// „Bewegung reduzieren“: wie bisher sofort (der Browser klappt selbst).

const KOPF = 'details.fs-klapp > summary, details.vm-st-klapp > summary';
const DAUER = 280;
const KURVE = 'cubic-bezier(.25,.8,.3,1)';
const _laeufe = new WeakMap();   // details → { anim, auf }

function _ruhig() {
  return !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

function _inhalt(d) {
  return d.querySelector(':scope > .fs-klapp-inhalt, :scope > .vm-st-karte');
}

function _klappen(d) {
  const el = _inhalt(d);
  if (!el || !el.animate) { d.open = !d.open; return; }
  const alt = _laeufe.get(d);
  const auf = alt ? !alt.auf : !d.open;
  // Start: aktuelle Höhe (mitten im Lauf) bzw. 0 / volle Höhe.
  el.style.overflow = 'hidden';
  let von;
  if (alt) { von = el.getBoundingClientRect().height; alt.anim.cancel(); }
  if (auf) {
    d.open = true;                    // „toggle“ startet Ringe und Zahlen (statistikBinden)
    if (!alt) von = 0;
  } else if (!alt) {
    von = el.getBoundingClientRect().height;
  }
  el.style.height = el.style.paddingBottom = el.style.paddingTop = el.style.borderTopWidth = '';
  el.style.boxSizing = 'border-box';   // Höhe 0 heißt wirklich 0 (samt Innenabstand und Trennlinie)
  const nach = auf ? el.scrollHeight : 0;
  const k = (h) => (h ? { height: h + 'px' } : { height: '0px', paddingTop: '0px', paddingBottom: '0px', borderTopWidth: '0px' });
  const anim = el.animate([k(von), k(nach)],
    { duration: DAUER * Math.min(1, Math.abs(nach - von) / Math.max(1, nach || von) + 0.35), easing: KURVE });
  const lauf = { anim, auf };
  _laeufe.set(d, lauf);
  anim.onfinish = () => {
    if (_laeufe.get(d) !== lauf) return;
    _laeufe.delete(d);
    if (!auf) d.open = false;
    el.style.overflow = '';
    el.style.height = '';
    el.style.boxSizing = '';
    el.style.paddingBottom = el.style.paddingTop = el.style.borderTopWidth = '';
  };
  // Während des Zuklappens muss die Endhöhe bis zum Schließen stehen bleiben.
  if (!auf) { el.style.height = '0px'; el.style.paddingBottom = el.style.paddingTop = el.style.borderTopWidth = '0px'; }
}

export function startKlappen() {
  document.addEventListener('click', (e) => {
    const kopf = e.target?.closest?.(KOPF);
    if (!kopf || _ruhig()) return;
    e.preventDefault();
    _klappen(kopf.parentElement);
  });
}
