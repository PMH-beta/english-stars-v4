// src/modules/kampf-auftakt.js
// Kampf im Stil der Feuerprobe (Wunsch des Nutzers 10.12.2026: „viel dynamischer,
// schöner, mit Zoom wie bei der Feuerprobe, ein richtig schöner Übergang, der sich
// aufbaut“). Nur Aussehen und Töne — Regeln, Schaden und Zeiten bleiben gleich.
//
// - Auftakt: kurz dunkel, die Kamera steht nah am Gegner und zieht auf die ganze
//   Szene zurück, die Trommel schlägt dreimal, „Kampf!“ bzw. „Boss!“ mit dem Namen
//   des Gegners erscheint groß; Kopfleiste und Lebensleiste gleiten herein. Die erste
//   Welle (und ihre Zeit) startet erst danach.
// - Jede Welle: die Aufgabe ploppt auf (leises „Plopp“).
// - Gewonnene Wellen in Folge klingen Stufe für Stufe höher (Treffer-Töne der Feuerprobe).
// - Ende: Sieg mit Fanfare, Niederlage verglüht.
// „Bewegung reduzieren“: kein Auftakt, keine Animation (Töne bleiben).

import { tonJetzt, trommel, trefferTon, fanfare, verglueht, plopp } from './feuer-ton.js';

const AUFTAKT_MS = 1500;
const KAMERA_ZOOM = 1.55;
const _klemm = (v, a, b) => Math.max(a, Math.min(b, v));

// Kamera (Nutzer 10.12.2026: „versetzt reingezoomt“): Kulisse und Bühne bekommen
// denselben Bildschirm-Punkt als Mittelpunkt (den Gegner) und dieselbe Verschiebung,
// damit sie wie EIN Bild zoomen. Der Gegner steht zu Beginn in der Mitte; geklemmt,
// damit die vergrößerte Kulisse an keinem Rand eine Lücke lässt (wie die Feuerprobe).
function _kamera(ov) {
  const feind = ov.querySelector('#cf-enemy'), szene = ov.querySelector('.cf-scenery'), buehne = ov.querySelector('.cf-buehne');
  if (!feind || !szene || !buehne) return [];
  const z = ov.offsetWidth ? ov.getBoundingClientRect().width / ov.offsetWidth : 1;   // Verkleinerung kleiner Bildschirme
  const sR = szene.getBoundingClientRect(), fR = feind.getBoundingClientRect();
  const fx = fR.left + fR.width / 2, fy = fR.top + fR.height / 2;
  const W = sR.width / z, H = sR.height / z, S = KAMERA_ZOOM;
  const O = { x: (fx - sR.left) / z, y: (fy - sR.top) / z };
  const X = _klemm(W / 2, W - S * (W - O.x), S * O.x);
  const Y = _klemm(H * 0.45, H - S * (H - O.y), S * O.y);
  const els = [szene, buehne];
  for (const el of els) {
    const r = el.getBoundingClientRect();
    el.style.transformOrigin = `${Math.round((fx - r.left) / z)}px ${Math.round((fy - r.top) / z)}px`;
    el.style.setProperty('--cf-kx', Math.round(X - O.x) + 'px');
    el.style.setProperty('--cf-ky', Math.round(Y - O.y) + 'px');
  }
  return els;
}
const _ruhig = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
function _nochmal(el, cls) {
  if (!el) return;
  el.classList.remove(cls);
  void el.offsetWidth;
  el.classList.add(cls);
}

/**
 * Auftakt eines neuen Kampfes. Gibt zurück, wie viele ms die erste Welle warten soll
 * (0 bei „Bewegung reduzieren“ oder ohne Overlay).
 */
export function kampfAuftakt(ov, { boss = false, name = '' } = {}) {
  if (!ov || _ruhig()) return 0;
  const kamera = _kamera(ov);
  ov.classList.add('cf-auftakt');
  const ansage = document.createElement('div');
  ansage.className = 'cf-ansage';
  const esc = (s) => (window.escHtml ? window.escHtml(String(s)) : String(s));
  ansage.innerHTML = `<div class="cf-ansage-titel${boss ? ' boss' : ''}">${boss ? 'Boss!' : 'Kampf!'}</div>`
    + (name ? `<div class="cf-ansage-name">${esc(name)}</div>` : '');
  ov.appendChild(ansage);
  const t = tonJetzt();
  trommel(t + 0.2, 0.8);
  trommel(t + 0.5, 0.9);
  trommel(t + 0.8, boss ? 1.25 : 1);
  setTimeout(() => {
    ov.classList.remove('cf-auftakt');
    ansage.remove();
    kamera.forEach((el) => { el.style.transformOrigin = ''; el.style.removeProperty('--cf-kx'); el.style.removeProperty('--cf-ky'); });
  }, AUFTAKT_MS + 150);
  return AUFTAKT_MS;
}

/** Neue Welle: die Aufgabe in der Mitte ploppt auf. */
export function welleAuftritt(stage) {
  if (!stage || _ruhig()) return;
  _nochmal(stage, 'cf-neu');
  plopp(tonJetzt() + 0.04, 1);
}

/** Welle gewonnen: serie = gewonnene Wellen in Folge (1 = erste). */
export function welleGewonnenTon(serie) {
  trefferTon(Math.max(1, serie), serie >= 3);
}

/** Kampfende: Fanfare oder Verglühen. */
export function kampfEndeTon(sieg) {
  if (sieg) fanfare(); else verglueht();
}
