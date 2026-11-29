// src/modules/wochenfeuer.js
// Kalender-Knopf im Spielerbanner mit Pixel-Feuer (29.11.2026, Wunsch des Nutzers):
// Je weiter die Woche ist, desto stärker brennt es um den Knopf — erst ein Glühen
// am Rand, dann Flammen an den Seiten, zuletzt (Wochenziel geschafft) ein Vollbrand
// über den Knopf hinaus mit Funken.
//
// Gezeichnet wird im 2-px-Raster (ganzzahlig, pixelated) mit den Farben der
// Icon-Palette und derselben 1-px-Tintenkontur wie die Pixel-Icons. Bewegt wird im
// gemeinsamen 8-fps-Takt (ui-takt.js). Bei „Bewegung reduzieren" steht ein Bild.
//
// Feuer-Rechnung: Flammenzungen, die am Rand des Knopfs sitzen (an den Seiten
// und ab Stufe 4 auch oben). Jede Zunge ist unten breit und heiß und läuft nach
// oben spitz und kühler aus; im Takt ändert sie ihre Höhe und wiegt die Spitze
// hin und her. Wo Zungen sich überlappen, gilt die größere Hitze — so wachsen
// sie zu einem Feuer zusammen. Dazu kommt ab Stufe 1 die Glut am Rand.
import { ICON_PAL, iconHTML } from './pixel-icons.js';
import { aufTakt } from './ui-takt.js';

// Raster: Knopf 22 × 22 (= 44 CSS-px bei 2×), links/rechts 9 Zellen Luft,
// darüber 12 für die Flammen (mehr ragte im Browser über den Bildschirmrand), darunter 3.
export const FEUER_W = 40, FEUER_H = 37;
export const KNOPF = { x: 9, y: 12, w: 22, h: 22 };
// Hitze → Farbe: dunkelrot außen, orange, gold, hellgelb, weißer Kern.
const FARBE = [null, ICON_PAL.E, ICON_PAL.F, ICON_PAL.F, ICON_PAL.A, ICON_PAL.A, ICON_PAL.Y, ICON_PAL.W];

// Stufe aus dem Wochenstand: 0 nichts · 1 Glut (bis 24 %) · 2 kleine Flammen ·
// 3 Flammen an den Seiten · 4 lodert (ab 75 %) · 5 Vollbrand (geschafft).
export function feuerStufe(st) {
  if (!st || !st.laeuft || !(st.summe > 0)) return 0;
  if (st.ok) return 5;
  const p = st.summe / Math.max(1, st.ziel);
  return p < 0.25 ? 1 : p < 0.5 ? 2 : p < 0.75 ? 3 : 4;
}

// Je Stufe: glut = wie weit die Glut an den Seiten hochreicht (Anteil) ·
// heiss = Hitze im Kern der Zungen (1–7) · seite = Zungen je Seite als
// [Fuß-Höhe von unten (Anteil), Höhe, Breite] · oben = Zungen über dem Knopf als
// [x im Knopf, Höhe, Breite] · funken = höchstens so viele gleichzeitig.
const STUFEN = [
  null,
  { glut: 0.3, heiss: 4, seite: [], oben: [], funken: 0 },
  { glut: 0.5, heiss: 5, seite: [[0.9, 6, 4], [0.6, 4, 3]], oben: [], funken: 0 },
  { glut: 0.8, heiss: 6, seite: [[0.95, 9, 5], [0.7, 8, 4], [0.45, 6, 3]], oben: [], funken: 1 },
  { glut: 1, heiss: 7, seite: [[0.97, 12, 5], [0.74, 11, 4], [0.5, 10, 4], [0.26, 9, 4]],
    oben: [[4, 5, 4], [11, 7, 5], [18, 5, 4]], funken: 2 },
  { glut: 1, heiss: 7, seite: [[0.97, 15, 6], [0.76, 14, 5], [0.54, 13, 5], [0.3, 13, 5], [0.08, 12, 4]],
    oben: [[2, 7, 5], [6, 9, 6], [11, 11, 7], [16, 9, 6], [20, 7, 5]], funken: 5 },
];

const _imKnopf = (x, y) => x >= KNOPF.x && x < KNOPF.x + KNOPF.w && y >= KNOPF.y && y < KNOPF.y + KNOPF.h;

/** Neuer Feuer-Zustand. rnd = Zufallsquelle (für die Vorschau festlegbar). */
export function feuerNeu(stufe, rnd = Math.random) {
  const p = STUFEN[stufe];
  const zungen = [];
  if (p) {
    const unten = KNOPF.y + KNOPF.h;
    for (const [fuss, h, b] of p.seite) {
      const y = Math.round(unten - 1 - (KNOPF.h - 2) * (1 - fuss));
      // Mitte so weit außen, dass gut die Hälfte neben dem Knopf zu sehen ist.
      const off = Math.floor(b / 2) - 1;
      zungen.push({ x: KNOPF.x - 1 - off, y, h, b, lehnt: -1 });
      zungen.push({ x: KNOPF.x + KNOPF.w + off, y, h, b, lehnt: 1 });
    }
    for (const [x, h, b] of p.oben) zungen.push({ x: KNOPF.x + x, y: KNOPF.y + 1, h, b, lehnt: 0 });
    for (const z of zungen) { z.jetzt = z.h; z.wiegt = 0; }
  }
  return { stufe, rnd, zungen, glut: [], funken: [], hitze: new Uint8Array(FEUER_W * FEUER_H) };
}

/** Einen Takt weiterrechnen. */
export function feuerSchritt(f) {
  const p = STUFEN[f.stufe];
  const h = f.hitze, W = FEUER_W, H = FEUER_H, r = f.rnd;
  h.fill(0);
  if (!p) { f.funken.length = 0; return; }
  const setz = (x, y, v) => { if (x >= 0 && x < W && y >= 0 && y < H && v > h[y * W + x]) h[y * W + x] = v; };
  // 1) Zungen: Höhe springt um bis zu ±2 (bleibt bei 70–115 %), Spitze wiegt.
  for (const z of f.zungen) {
    z.jetzt = Math.max(Math.ceil(z.h * 0.7), Math.min(Math.floor(z.h * 1.15), z.jetzt + ((r() * 5) | 0) - 2));
    if (r() < 0.5) z.wiegt = Math.max(-1, Math.min(1, z.wiegt + (r() < 0.5 ? -1 : 1)));
    const hoch = z.jetzt;
    for (let i = 0; i < hoch; i++) {
      const t = i / hoch;                                  // 0 = Fuß, 1 = Spitze
      const halb = (z.b / 2) * Math.pow(1 - t, 0.7);      // läuft spitz zu
      const mitte = z.x + z.wiegt * t * t * 2 + z.lehnt * t * t * 3;   // Seiten: Spitze nach außen
      const x0 = Math.round(mitte - halb), x1 = Math.round(mitte + halb - (z.b % 2 ? 0 : 1));
      for (let x = x0; x <= Math.max(x0, x1); x++) {
        const d = halb > 0.5 ? Math.abs(x + 0.5 - mitte - 0.5) / (halb + 0.5) : 0;   // 0 Mitte, 1 Rand
        const v = Math.round(p.heiss * (1.1 - 0.75 * t - 0.75 * d));
        setz(x, z.y - i, Math.max(1, Math.min(7, v)));
      }
    }
  }
  // 2) Glut am Rand: unten durchgehend, an den Seiten bis zur Glut-Höhe; flackert.
  const unten = KNOPF.y + KNOPF.h, oben = Math.round(unten - KNOPF.h * p.glut);
  const glimm = () => { const z = r(); return z < 0.12 ? 0 : z < 0.5 ? 2 : z < 0.85 ? 3 : 4; };
  for (let x = KNOPF.x - 1; x <= KNOPF.x + KNOPF.w; x++) setz(x, unten, glimm());
  for (let y = oben; y < unten; y++) { setz(KNOPF.x - 1, y, glimm()); setz(KNOPF.x + KNOPF.w, y, glimm()); }
  if (p.glut >= 1) for (let x = KNOPF.x - 1; x <= KNOPF.x + KNOPF.w; x++) setz(x, KNOPF.y - 1, glimm());
  // 3) Funken: einzelne Pixel, die aus den Spitzen aufsteigen und verglühen.
  f.funken = f.funken.filter((s) => {
    s.y -= 1;
    if (r() < 0.4) s.x += r() < 0.5 ? -1 : 1;
    return --s.leben > 0 && s.y >= 0;
  });
  if (f.zungen.length && f.funken.length < p.funken && r() < 0.4) {
    const z = f.zungen[(r() * f.zungen.length) | 0];
    f.funken.push({ x: z.x + z.wiegt, y: z.y - z.jetzt - 1, leben: 4 + ((r() * 5) | 0) });
  }
}

/** Den Zustand als Pixelliste: [x, y, farbe]. Kontur wie die Pixel-Icons. */
export function feuerPixel(f) {
  const W = FEUER_W, H = FEUER_H, h = f.hitze, aus = [];
  const an = (x, y) => x >= 0 && x < W && y >= 0 && y < H && h[y * W + x] > 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (an(x, y) || _imKnopf(x, y)) continue;
    if (an(x + 1, y) || an(x - 1, y) || an(x, y + 1) || an(x, y - 1)) aus.push([x, y, ICON_PAL.K]);
  }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const v = h[y * W + x];
    if (v > 0 && !_imKnopf(x, y)) aus.push([x, y, FARBE[Math.min(7, v)]]);
  }
  for (const s of f.funken) {
    if (_imKnopf(s.x, s.y) || an(s.x, s.y)) continue;
    aus.push([s.x, s.y, s.leben > 5 ? ICON_PAL.A : ICON_PAL.F]);   // auf heller Karte sichtbar
  }
  return aus;
}

// ── Anzeige ─────────────────────────────────────────────────────────────────

/** Kalender-Knopf samt Feuer-Fläche für das Spielerbanner. */
export function wochenKnopfHTML(stufe, text) {
  const t = String(text).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  return `<button type="button" class="p-woche-knopf p-woche-stufe-${stufe}" aria-label="${t}" title="${t}"`
    + ` onclick="event.stopPropagation();zeigeWochenkarte()">`
    + (stufe ? `<canvas class="p-woche-feuer" data-stufe="${stufe}" width="${FEUER_W}" height="${FEUER_H}" aria-hidden="true"></canvas>` : '')
    + `<span class="p-woche-kern">${iconHTML('calendar', 28)}</span></button>`;
}

function _malen(c) {
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, c.width, c.height);
  for (const [x, y, farbe] of feuerPixel(c._feuer)) { ctx.fillStyle = farbe; ctx.fillRect(x, y, 1, 1); }
}

const _ruhig = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

function _vorbereiten(c) {
  const stufe = Number(c.dataset.stufe) || 0;
  if (c._feuer && c._feuer.stufe === stufe) return;
  c._feuer = feuerNeu(stufe);
  // Einmal anlaufen lassen, damit das Feuer nicht erst aus dem Nichts wächst.
  for (let i = 0; i < 24; i++) feuerSchritt(c._feuer);
  _malen(c);
}

/** Neu eingesetzte Knöpfe sofort bemalen (sonst erst beim nächsten Takt). */
export function feuerAnmalen(root = document) {
  root.querySelectorAll('canvas.p-woche-feuer').forEach(_vorbereiten);
}

if (typeof document !== 'undefined') {
  aufTakt(() => {
    if (_ruhig()) return;   // Bewegung reduzieren: das erste Bild bleibt stehen
    document.querySelectorAll('canvas.p-woche-feuer').forEach((c) => {
      if (!c.offsetParent) return;   // Menü nicht sichtbar → nichts rechnen
      _vorbereiten(c);
      feuerSchritt(c._feuer);
      _malen(c);
    });
  });
}
