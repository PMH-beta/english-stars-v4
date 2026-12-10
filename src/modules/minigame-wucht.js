// src/modules/minigame-wucht.js
// Effekte der Kampf-Spiele im Stil der Feuerprobe (Entscheidung 10.12.2026 „Kampf-Spiele
// dynamisch“): Richtiges fliegt an sein Ziel, jeder Treffer in einer Welle klingt eine
// Stufe höher, Falsches verraucht mit „pff“, gelöste Wellen funkeln, in den letzten
// Sekunden pulsiert die Zeitleiste und tickt. Nur Aussehen und Töne; Regeln, Zeiten und
// Wertung bleiben in den Spielen selbst. „Bewegung reduzieren“: keine Bewegung (Töne bleiben).

import { tonJetzt, trefferTon, pff, plopp, tick } from './feuer-ton.js';
import { feuerTeilchen } from './campaign-feuer.js';
import { iconHTML } from './pixel-icons.js';

const FUNKEN = ['#F2A23C', '#FFD66B', '#FFFFFF'];
const RAUCH = ['#8E8A99', '#B9B5C4', '#D9D6E0'];
const EILE_AB_MS = 5000;

export const ruhig = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

// Eine Ebene über allem (auch über dem verkleinerten Kampf), in Bildschirm-Pixeln.
function _lage() {
  let l = document.getElementById('mgw-lage');
  if (!l) {
    l = document.createElement('div');
    l.id = 'mgw-lage';
    document.body.appendChild(l);
  }
  return l;
}
const _mitte = (el) => { const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height }; };

/** Ein Abbild von `quelle` fliegt in hohem Bogen zu `ziel`; danach `fertig`. */
export function flug(quelle, ziel, { html, ms = 360, fertig, groesse } = {}) {
  if (ruhig() || !quelle || !ziel || !quelle.isConnected || !ziel.isConnected) { fertig?.(); return; }
  const a = _mitte(quelle), b = _mitte(ziel);
  if (groesse) { a.w = groesse; a.h = groesse; }
  const f = document.createElement('div');
  f.className = 'mgw-flug';
  f.innerHTML = html ?? quelle.innerHTML;
  f.style.cssText = `left:${Math.round(a.x - a.w / 2)}px;top:${Math.round(a.y - a.h / 2)}px;width:${Math.round(a.w)}px;height:${Math.round(a.h)}px;`
    + `--dx:${Math.round(b.x - a.x)}px;--dy:${Math.round(b.y - a.y)}px;--s:${Math.max(0.35, Math.min(1.2, b.h / Math.max(1, a.h))).toFixed(2)};`
    + `animation-duration:${ms}ms`;
  // Größen, die das Spielfeld über Variablen vorgibt (Runensteine), mitnehmen.
  const feld = quelle.closest('.mg-feld');
  if (feld) for (const v of ['--rune', '--rune-schrift']) { const w = getComputedStyle(feld).getPropertyValue(v); if (w) f.style.setProperty(v, w); }
  _lage().appendChild(f);
  setTimeout(() => { f.remove(); fertig?.(); }, ms);
}

/** Ein Stern fliegt vom gelösten Element zum Gegner im Kampf (Antwort → Schlag). */
export function sternZumGegner(quelle) {
  const g = document.getElementById('cf-enemy');
  if (g) flug(quelle, g, { html: iconHTML('star', 28), groesse: 28, ms: 420 });
}

/** Funken um ein Element. */
export function funkeln(el, { n = 10, weit = 46 } = {}) {
  if (ruhig() || !el?.isConnected) return;
  const p = _mitte(el);
  feuerTeilchen(_lage(), p.x, p.y, { n, farben: FUNKEN, weit, groessen: [4, 6] });
}

/** Richtiger Schritt Nummer k (0 = erster) in dieser Welle: Ton steigt mit k. */
export function richtigTon(k) {
  trefferTon(Math.max(1, k + 1), false);
}

/** Falsch: „pff“ und Rauch am Element. */
export function verrauchen(el) {
  pff();
  if (ruhig() || !el?.isConnected) return;
  const p = _mitte(el);
  feuerTeilchen(_lage(), p.x, p.y, { n: 8, farben: RAUCH, weit: 22, hoch: 40, ms: 800, groessen: [6, 8], art: 'fp-rauch' });
}

/** Welle gelöst: das Ziel (z. B. die Wortleiste) glüht golden auf und funkelt. */
export function geloest(el, { stern = true } = {}) {
  plopp(tonJetzt() + 0.02, 4);
  if (!el?.isConnected) return;
  if (stern) sternZumGegner(el);
  if (!ruhig()) {
    el.classList.remove('mgw-geloest');
    void el.offsetWidth;
    el.classList.add('mgw-geloest');
  }
  funkeln(el, { n: 16, weit: 80 });
}

/**
 * Zeitdruck: aus dem Takt eines Spiels aufrufen (remain = Restzeit in ms). In den
 * letzten 5 s pulsiert die Zeitzeile rot und tickt jede volle Sekunde.
 */
export function eile(host, remain) {
  const zeile = host?.querySelector('.mg-zeit');
  if (!zeile) return;
  const an = remain > 0 && remain <= EILE_AB_MS;
  zeile.classList.toggle('mgw-eile', an);
  const s = Math.ceil(remain / 1000);
  if (an && zeile._sek !== s) { zeile._sek = s; tick(tonJetzt() + 0.01); }
  if (!an) zeile._sek = null;
}

/** Meteoriten: der richtige ist bald unten (remain in ms) — die Einschlaglinie pulsiert rot und tickt. */
export function einschlagNah(linie, remain) {
  if (!linie) return;
  const an = remain > 0 && remain <= 1500;
  linie.classList.toggle('mgw-nah', an);
  const s = Math.ceil(remain / 500);
  if (an && linie._sek !== s) { linie._sek = s; tick(tonJetzt() + 0.01); }
  if (!an) linie._sek = null;
}
