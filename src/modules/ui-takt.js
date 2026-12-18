// src/modules/ui-takt.js
// Gemeinsamer 8-fps-Takt (125 ms) für die UI-Animationen des Pastell-Handoffs.
// Alles mit data-ui="…" (Flamme, Punkte, Wackeln, Wippen …) bewegt sich darüber
// in Stufen; Bewegungen blendet style.css seit 08.10.2026 weich über (Wunsch des
// Nutzers), Bilderfolgen bleiben gestuft. ui-anim.js selbst bleibt unverändert
// (Regel 5) — hier steht nur die Anbindung: Icon-Engine für "swap", der Takt,
// der Sofort-Start, Sprünge ohne Übergang.
//
// Sofort-Start: Der Animator sucht seine Elemente nur alle 16 Takte (2 s) neu.
// Was zur Laufzeit dazukommt (Dialog, gehaltene Karte, neu gezeichnete Liste),
// bewegte sich sonst erst bis zu 2 s später. Deshalb bekommt jeder neue Teilbaum
// mit data-ui für 17 Takte einen eigenen Animator, bis der große ihn gefunden
// hat. Beide rechnen mit demselben Takt t, liefern also dieselben Werte.
// prefers-reduced-motion behandelt ui-anim.js selbst: dann bewegt sich nichts.

import { createUiAnimator } from './ui-anim.js';
import { drawIcon } from './pixel-icons.js';
import { stageFrames } from './hero.js';

const TAKT_MS = 125;
const icon = (ctx, name, w, h) => drawIcon(ctx, name, w, h);
// Atem-Bilder der Menü-Bühne (data-ui="idle", Profil und Fortschritt).
// ui-anim.js zeigt fest Bild (Schritt % 4). Bühnen mit eigenem Ablauf
// (bilder.folge, 30.11.2026: ruhiges Atmen und Blinzeln) bekommen deshalb vier
// Verweise auf das Bild, das in diesem Schritt dran ist.
let _jetzt = 0;
const idleFrames = (el) => {
  const b = stageFrames(el);
  if (!b || !b.folge) return b;
  // bilder.acht (fliegende Gefährten, 18.12.2026): ein Schritt je Takt statt je zwei.
  const i = b.folge[Math.floor((_jetzt + (+el.dataset.d || 0)) / (b.acht ? 1 : 2)) % b.folge.length];
  const v = b._vier || (b._vier = []);
  return v[i] || (v[i] = [b[i], b[i], b[i], b[i]]);
};

let _t = 0;
let _timer = null;
let _haupt = null;
const _neu = new Map();   // Wurzel → { ui, bis }
const _hoerer = new Set();   // eigene Bilderfolgen im selben Takt (wochenfeuer.js)

/** fn läuft in jedem Takt mit (auch ohne data-ui-Elemente). */
export function aufTakt(fn) { _hoerer.add(fn); }

// Reaktionen laufen genau einmal und bleiben dann stehen (Nutzer 14.12.2026: „es soll
// einfach stehen bleiben“). Im Animator sind auch sie Schleifen: Der rote Kasten der
// Aussprache wackelte alle 3 s wieder los, Haken und Sterne verschwanden und ploppten neu,
// Zahlen und Balken liefen immer wieder von null hoch. Hier bekommen sie einen Umlauf, der
// nie zu Ende geht, und ihr Anfang liegt auf dem nächsten Takt.
const EINMAL = '[data-ui="shake"], [data-ui="pop"], [data-ui="count"], [data-ui="fill"]';
const NIE = 1e6;   // Takte = 34 Stunden
function _einmal(el) {
  if (!(+el.dataset.c >= NIE)) el._d0 = +(el.dataset.d || 0);
  el.dataset.c = NIE;
  // pop wartet d Takte, dann geht es los (gestaffelte Sterne); die anderen fangen gleich an.
  el.dataset.d = el.dataset.ui === 'pop' ? _t + el._d0 : NIE - _t;
}
function _sofort(root) {
  if (!root) return;
  _neu.set(root, { ui: createUiAnimator({ icon, idleFrames, root }), bis: _t + 17 });
}

// Weich überblendet (style.css, „UI-Animationen weich") liefe eine Animation, die
// von vorn anfängt, sichtbar rückwärts: der Ring schrumpft, der Balken leert sich,
// Scan-Linie und Konfetti fahren hoch. Solche Sprünge übernimmt der Takt ohne
// Übergang.
const SPRUNG = '[data-ui="ring"], [data-ui="fill"], [data-ui="scan"], [data-ui="confetti"] > span';
const _y = (el) => { const m = /translateY\((-?[\d.]+)px\)/.exec(el.style.transform); return m ? +m[1] : null; };
function _merke() {
  return [...document.querySelectorAll(SPRUNG)].map((el) => [el, el.style.opacity, parseFloat(el.style.width), _y(el)]);
}
function _ohneUebergang(vorher) {
  for (const [el, op, w, y] of vorher) {
    const k = el.dataset.ui;
    const sprung = k === 'ring' ? (op === '' || op === '0') && el.style.opacity !== '0'
      : k === 'fill' ? parseFloat(el.style.width) < w
      : y === null || _y(el) < y;
    if (!sprung) continue;
    const alt = el.style.transition;
    el.style.transition = 'none';
    void el.offsetWidth;   // Sprung übernehmen, bevor der Übergang wieder gilt
    el.style.transition = alt;
  }
}

function _tick() {
  for (const fn of _hoerer) { try { fn(); } catch (e) {} }
  // 5.2 (24.11.2026): Ohne ein einziges data-ui-Element gibt es nichts zu bewegen —
  // dann nicht das ganze Dokument durchsuchen. Neu eingefügte fängt der Sofort-Start.
  if (!_neu.size && !document.querySelector('[data-ui]')) return;
  const t = _t++;
  _jetzt = t;
  const vorher = _merke();
  _haupt.tick(t);
  for (const [root, e] of _neu) {
    if (!root.isConnected || t >= e.bis) { _neu.delete(root); continue; }
    e.ui.tick(t);
  }
  _ohneUebergang(vorher);
}

export function startUiTakt() {
  if (_timer) return;
  _haupt = createUiAnimator({ icon, idleFrames });
  _timer = setInterval(_tick, TAKT_MS);
  // 5.2: Im Hintergrund steht der Takt (vorher weckte er das Handy weiter 1×/s).
  document.addEventListener('visibilitychange', () => {
    clearInterval(_timer);
    _timer = document.hidden ? -1 : setInterval(_tick, TAKT_MS);
  });
  new MutationObserver((muts) => {
    for (const m of muts) {
      if (m.type === 'attributes') {
        if (m.target.matches(EINMAL)) _einmal(m.target);
        _sofort(m.target.parentElement);
        continue;
      }
      for (const n of m.addedNodes) {
        if (n.nodeType !== 1) continue;
        if (!n.matches('[data-ui]') && !n.querySelector('[data-ui]')) continue;
        if (n.matches(EINMAL)) _einmal(n);
        n.querySelectorAll(EINMAL).forEach(_einmal);
        _sofort(n.parentElement || n);
      }
    }
  }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-ui'] });
}
