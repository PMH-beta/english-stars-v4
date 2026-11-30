// src/modules/wochenfeuer.js
// Kalender-Knopf im Spielerbanner (29.11.2026, neu 30.11.2026 auf Wunsch des Nutzers):
// Kein Flammengebilde mehr um den Knopf — der Knopf selbst brennt. Von unten füllt
// er sich mit Feuer, so hoch wie die Woche geschafft ist; am Rahmen glimmt Glut bis
// zur selben Höhe, und von dort springen Funken ab. Bei 0 schläft er (Zzz steigt
// ruhig auf), bei geschafftem Wochenziel brennt er ganz und glitzert.
//
// Gezeichnet wird im 2-px-Raster (ganzzahlig, pixelated) mit den Farben der
// Icon-Palette. Zwei Flächen: die Füllung IM Knopf (vom runden Knopf beschnitten,
// unter dem Kalender) und darüber eine etwas größere für Glut am Rahmen, Funken,
// Glitzern und Zzz. Bewegt wird im gemeinsamen 8-fps-Takt (ui-takt.js), das Zzz
// mit 4 fps. Bei „Bewegung reduzieren“ steht ein Bild.
import { ICON_PAL, iconHTML } from './pixel-icons.js';
import { aufTakt } from './ui-takt.js';

// Knopf 22 × 22 Zellen (= 44 CSS-px bei 2×), Radius 7,5 Zellen (= 15 px wie im CSS).
export const KN = 22;
const RADIUS = 7.5;
// Äußere Fläche: Rand links/rechts/unten 3 Zellen, oben 8 (Platz fürs Zzz).
export const RAND = { l: 3, r: 3, o: 8, u: 3 };
export const AUSSEN_W = KN + RAND.l + RAND.r, AUSSEN_H = KN + RAND.o + RAND.u;

// Hitze 0–HMAX → Farbe: dunkelrot an den Spitzen, orange, gold, hellgelb, weißer Kern.
const HMAX = 36;
const FARBE = [ICON_PAL.E, ICON_PAL.E, ICON_PAL.F, ICON_PAL.F, ICON_PAL.F, ICON_PAL.A, ICON_PAL.A, ICON_PAL.Y, ICON_PAL.W];
const _farbe = (h) => FARBE[Math.min(FARBE.length - 1, Math.floor(h / HMAX * FARBE.length))];

/** Wie voll der Knopf ist: null = kein Stand (Laden, Tour) · 0 schläft · bis 1 geschafft. */
export function feuerAnteil(st) {
  if (!st) return null;
  if (!st.laeuft || !(st.summe > 0)) return 0;
  if (st.ok) return 1;
  return Math.max(0.05, Math.min(0.95, st.summe / Math.max(1, st.ziel)));
}

// Liegt die Zellmitte im runden Knopf?
function _imKnopf(x, y) {
  if (x < 0 || y < 0 || x >= KN || y >= KN) return false;
  const cx = x + 0.5, cy = y + 0.5;
  const dx = Math.max(RADIUS - cx, 0, cx - (KN - RADIUS));
  const dy = Math.max(RADIUS - cy, 0, cy - (KN - RADIUS));
  return dx * dx + dy * dy <= RADIUS * RADIUS;
}
// Randzellen des Knopfs (innen, mit Nachbar außen), einmal berechnet.
const RANDZELLEN = [];
for (let y = 0; y < KN; y++) for (let x = 0; x < KN; x++) {
  if (!_imKnopf(x, y)) continue;
  if (!_imKnopf(x + 1, y) || !_imKnopf(x - 1, y) || !_imKnopf(x, y + 1) || !_imKnopf(x, y - 1)) RANDZELLEN.push([x, y]);
}

// Zzz: ein Z wandert in drei Schritten schräg nach oben und wird dabei größer.
const Z_FORM = {
  4: ['####', '..#.', '.#..', '####'],
  5: ['#####', '...#.', '..#..', '.#...', '#####'],
};
const Z_WEG = [[15, 0, 4], [17, -4, 4], [19, -8, 5]];   // [x, y im Knopf, Größe], je 3 Schritte

/** Neuer Zustand. rnd = Zufallsquelle (für Proben festlegbar). */
export function feuerNeu(anteil, rnd = Math.random) {
  return { anteil, rnd, funken: [], glitzer: [], zett: [], schritt: 0,
    hitze: new Uint8Array(KN * KN), neu: new Uint8Array(KN * KN), glut: new Uint8Array(RANDZELLEN.length) };
}

/** Einen Takt (125 ms) weiterrechnen. */
export function feuerSchritt(f) {
  const r = f.rnd, a = f.anteil;
  f.schritt++;
  f.glut.fill(0);
  if (a === null) return;
  // Schlafend: nur das Zzz, und das im halben Takt.
  if (a === 0) {
    if (f.schritt % 2) return;
    f.zett = f.zett.map((z) => z + 1).filter((z) => z < Z_WEG.length * 3);
    if ((f.schritt / 2) % 4 === 0) f.zett.push(0);
    return;
  }
  const voll = a >= 1;
  // 1) Füllung als Flammenfeld: unten glüht es, nach oben kühlt jede Zelle ab und
  //    weht zufällig zur Seite. Die mittlere Abkühlung je Zeile legt fest, wie
  //    hoch das Feuer reicht (= Füllstand). Beim Vollbrand schlägt es oben hinaus.
  const stand = voll ? KN + 6 : Math.max(3, Math.round(a * KN));
  const kuehl = HMAX / stand;
  const h = f.hitze;
  for (let x = 0; x < KN; x++) h[(KN - 1) * KN + x] = HMAX - ((r() * 3) | 0);
  for (let y = 0; y < KN - 1; y++) {
    for (let x = 0; x < KN; x++) {
      const qx = Math.max(0, Math.min(KN - 1, x + ((r() * 3) | 0) - 1));
      const ab = Math.floor(r() * 2 * kuehl + 0.5);
      f.neu[y * KN + x] = Math.max(0, h[(y + 1) * KN + qx] - ab);
    }
  }
  for (let i = 0; i < KN * (KN - 1); i++) h[i] = f.neu[i];
  // 2) Glut am Rahmen: bis knapp über den Füllstand, flackert.
  const bis = KN - stand - 2;
  RANDZELLEN.forEach(([x, y], i) => {
    if (y < bis) return;
    const z = r();
    f.glut[i] = z < 0.15 ? 0 : z < 0.45 ? 1 : z < 0.8 ? 2 : 3;
  });
  // 3) Funken: springen oben am Rand der Glut ab, steigen und verglühen.
  f.funken = f.funken.filter((s) => {
    s.y -= 1; s.x += s.dx;
    if (r() < 0.3) s.x += r() < 0.5 ? -1 : 1;
    return --s.leben > 0 && s.y >= -RAND.o;
  });
  const maxFunken = voll ? 6 : Math.ceil(a * 4);
  if (f.funken.length < maxFunken && r() < (voll ? 0.7 : 0.45)) {
    const oben = voll ? 0 : Math.max(0, bis);
    const links = r() < 0.5;
    const kandidaten = RANDZELLEN.filter(([x, y]) => y >= oben && y <= oben + 2 && (links ? x < KN / 2 : x >= KN / 2));
    const k = kandidaten[(r() * kandidaten.length) | 0];
    if (k) f.funken.push({ x: k[0] + (links ? -1 : 1), y: k[1], dx: voll ? 0 : (links ? -1 : 1) * (r() < 0.4 ? 1 : 0), leben: 3 + ((r() * 4) | 0) });
  }
  // 4) Glitzern (nur geschafft): kleine Sterne, die auf- und wieder zugehen.
  f.glitzer = f.glitzer.filter((g) => ++g.alter < 4);
  if (voll && f.glitzer.length < 3 && r() < 0.35) {
    f.glitzer.push({ x: -2 + ((r() * (KN + 4)) | 0), y: -4 + ((r() * (KN + 6)) | 0), alter: 0 });
  }
}

/** Füllung im Knopf als Pixelliste [x, y, farbe] (Knopf-Zellen 0–21). */
export function fuellPixel(f) {
  const aus = [];
  for (let y = 0; y < KN; y++) for (let x = 0; x < KN; x++) {
    const v = f.hitze[y * KN + x];
    if (v > 1 && _imKnopf(x, y)) aus.push([x, y, _farbe(v)]);
  }
  return aus;
}

/** Glut, Funken, Glitzern und Zzz als Pixelliste [x, y, farbe] (Zellen der äußeren Fläche). */
export function aussenPixel(f) {
  const aus = [];
  const setz = (x, y, farbe) => {
    const ax = x + RAND.l, ay = y + RAND.o;
    if (ax >= 0 && ax < AUSSEN_W && ay >= 0 && ay < AUSSEN_H) aus.push([ax, ay, farbe]);
  };
  const GLUT = [null, ICON_PAL.E, ICON_PAL.F, ICON_PAL.A];
  RANDZELLEN.forEach(([x, y], i) => { if (f.glut[i]) setz(x, y, GLUT[f.glut[i]]); });
  for (const s of f.funken) setz(s.x, s.y, s.leben > 3 ? ICON_PAL.A : ICON_PAL.F);
  for (const g of f.glitzer) {
    setz(g.x, g.y, ICON_PAL.W);
    if (g.alter === 1 || g.alter === 2) {
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) setz(g.x + dx, g.y + dy, ICON_PAL.A);
    }
    if (g.alter === 2) {
      for (const [dx, dy] of [[2, 0], [-2, 0], [0, 2], [0, -2]]) setz(g.x + dx, g.y + dy, ICON_PAL.Y);
    }
  }
  for (const alter of f.zett) {
    const [zx, zy, gr] = Z_WEG[Math.floor(alter / 3)];
    Z_FORM[gr].forEach((zeile, dy) => {
      for (let dx = 0; dx < zeile.length; dx++) if (zeile[dx] === '#') setz(zx + dx, zy + dy, ICON_PAL.D);
    });
  }
  return aus;
}

// ── Anzeige ─────────────────────────────────────────────────────────────────

/** Kalender-Knopf für das Spielerbanner. anteil wie feuerAnteil(). */
export function wochenKnopfHTML(anteil, text) {
  const t = String(text).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const an = anteil !== null && anteil !== undefined;
  const klasse = !an ? '' : anteil === 0 ? ' p-woche-schlaeft' : anteil >= 1 ? ' p-woche-voll' : ' p-woche-brennt';
  return `<button type="button" class="p-woche-knopf${klasse}" aria-label="${t}" title="${t}"`
    + ` onclick="event.stopPropagation();zeigeWochenkarte()"${an ? ` data-anteil="${anteil}"` : ''}>`
    + `<span class="p-woche-kern">`
    + (an && anteil > 0 ? `<canvas class="p-woche-fuell" width="${KN}" height="${KN}" aria-hidden="true"></canvas>` : '')
    + iconHTML('calendar', 28) + `</span>`
    + (an ? `<canvas class="p-woche-aussen" width="${AUSSEN_W}" height="${AUSSEN_H}" aria-hidden="true"></canvas>` : '')
    + `</button>`;
}

function _malen(knopf) {
  const f = knopf._feuer;
  const fuell = knopf.querySelector('canvas.p-woche-fuell');
  if (fuell) {
    const ctx = fuell.getContext('2d');
    ctx.clearRect(0, 0, KN, KN);
    for (const [x, y, farbe] of fuellPixel(f)) { ctx.fillStyle = farbe; ctx.fillRect(x, y, 1, 1); }
  }
  const aussen = knopf.querySelector('canvas.p-woche-aussen');
  if (aussen) {
    const ctx = aussen.getContext('2d');
    ctx.clearRect(0, 0, AUSSEN_W, AUSSEN_H);
    for (const [x, y, farbe] of aussenPixel(f)) { ctx.fillStyle = farbe; ctx.fillRect(x, y, 1, 1); }
  }
}

const _ruhig = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

function _vorbereiten(knopf) {
  const anteil = Number(knopf.dataset.anteil);
  if (knopf._feuer && knopf._feuer.anteil === anteil) return;
  knopf._feuer = feuerNeu(anteil);
  // Einmal anlaufen lassen, damit Feuer und Zzz nicht erst aus dem Nichts kommen.
  for (let i = 0; i < 30; i++) feuerSchritt(knopf._feuer);
  _malen(knopf);
}

/** Neu eingesetzte Knöpfe sofort bemalen (sonst erst beim nächsten Takt). */
export function feuerAnmalen(root = document) {
  root.querySelectorAll('.p-woche-knopf[data-anteil]').forEach(_vorbereiten);
}

if (typeof document !== 'undefined') {
  aufTakt(() => {
    if (_ruhig()) return;   // Bewegung reduzieren: das erste Bild bleibt stehen
    document.querySelectorAll('.p-woche-knopf[data-anteil]').forEach((k) => {
      if (!k.offsetParent) return;   // Menü nicht sichtbar → nichts rechnen
      _vorbereiten(k);
      feuerSchritt(k._feuer);
      _malen(k);
    });
  });
}
