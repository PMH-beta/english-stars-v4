// src/modules/hero.js
// Anbindung der neuen Figur (pixel-hero-fine.js) an die App. Das Handoff-Modul
// selbst bleibt unangetastet (Regel 5); hier stehen nur Umrechnung, Maßstab und
// Zwischenspeicher.
//
// Zwei Dinge, die das Modul anders macht als avatar.js:
//   1. Es liefert <canvas>, nicht SVG-Text. Für die vorhandenen Aufrufstellen,
//      die einen String in ein Template setzen, gibt es imgTag() — ein <img> mit
//      Data-URL, das sich genauso einsetzen lässt.
//   2. Pixel dürfen nur GANZZAHLIG skaliert werden (Regel 6). Deshalb wird der
//      Maßstab am Container gemessen (fitScale) statt die Grafik per width:100%
//      in eine beliebige Fläche zu ziehen.
//
// Gezeichnet wird nicht bei jedem Aufruf: eine Figur kostet rund 20 ms, und das
// Menü zeichnet sie bei jedem Render neu. Der Zwischenspeicher hat als Schlüssel
// Avatar + Ausrüstung + Maßstab, genau wie im Handoff verlangt.

import { hero, pet, crop, shadowed, toCanvas, renderPet, renderPetSilhouette, petBattleFrames, petBattleSequence, petMenuImage, PET_BATTLE, PETS, PET_FLUG, FLUG_RUHE } from './pixel-hero-fine.js';

// Maße der Rohgrafik: ganze Figur und Kopf-Ausschnitt (34 × 34 ab (10, 0)).
// hero().render() ist immer 54 × 81 — mit jeder Statur und Ausrüstung. Mit
// Pixel-Schatten darunter (shadowed, Sprite „H…_s" der Referenz) 54 × 87.
export const HERO_W = 54, HERO_H = 81, HERO_SCHATTEN_H = 87;
export const HEAD_W = 34, HEAD_H = 34;
// Brustbild (Kopf + Schultern) für Spielerbanner und Freundesliste: 32 × 32 ab
// (11, 6). Pixelgleich mit den Büsten-Sprites Hb0–Hb9 der Referenz; ab y = 6,
// weil die Figur ohne Helm erst in Zeile 6 beginnt.
export const BUST_W = 32, BUST_H = 32;
const BUST_X = 11, BUST_Y = 6;

// ── Ausrüstung: Item-Objekte der App → Form, die hero() versteht ─────────────
// campaign-equipment.equippedGearMap() liefert ganze Items mit { slot, which,
// tier, … }. hero() will je Körperteil nur 'past' (Stahl) oder 'pp' (Gold), und
// bei der Waffe { type, which }.
// Talisman und Ring kennt die neue Figur nicht (F-07 A): ihre Wirkung im Kampf
// und ihr Fach im Profil bleiben, die Figur trägt sie nur nicht mehr sichtbar.
// Der Gefährte ist kein Verlust — er steht als eigene Figur daneben (heroWithPet).
const _mat = (it) => (it && it.which === 'pp' ? 'pp' : 'past');
const _GRUNDTEIL = { head: 'helm', body: 'ruestung', arms: 'handschuhe', legs: 'stiefel' };

/**
 * Farbe des Gefährten mit seinem Zubehör (Formen ×3, 16.12.2026): Halsband, Glöckchen, Pfeife
 * oder Futterbeutel hängt am Hals des Tiers ('#hex|typ:which', pixel-hero-fine.js petZubehoer).
 * Holo-Fell gibt es seit 18.12.2026 nicht mehr (Nutzer: „das Schillernde kann man entfernen“).
 */
export function gefaehrteFarbe(hex, comp) {
  return comp && comp.type && comp.type !== 'gefaehrte' ? `${hex}|${comp.type}:${_mat(comp)}` : hex;
}

export function gearFor(map) {
  if (!map) return undefined;
  const g = {};
  // Grundteile als 'past'|'pp' wie bisher, die Teile von Formen ×3 (16.12.2026) mit ihrer Art.
  for (const teil of ['head', 'body', 'arms', 'legs']) {
    const it = map[teil];
    if (it) g[teil] = it.type && it.type !== _GRUNDTEIL[teil] ? { type: it.type, which: _mat(it) } : _mat(it);
  }
  if (map.weapon && map.weapon.type) g.weapon = { type: map.weapon.type, which: _mat(map.weapon) };
  return Object.keys(g).length ? g : undefined;
}

// ── Zwischenspeicher ────────────────────────────────────────────────────────
const _cache = new Map();
const CACHE_MAX = 160;

function _key(cfg, gear, art, scale) {
  return JSON.stringify([cfg, gear || 0, art, scale]);
}

function _merken(k, url) {
  if (_cache.size >= CACHE_MAX) _cache.delete(_cache.keys().next().value);
  _cache.set(k, url);
  return url;
}

// ── Zeichnen ────────────────────────────────────────────────────────────────

/** Ausschnitt einer Figur: ganze Figur (mit oder ohne Schatten), Brustbild oder nur der Kopf. */
export function ausschnitt(opts) {
  return opts.bust ? 'bust' : opts.headOnly ? 'head' : opts.shadow ? 'schatten' : 'voll';
}
export const MASSE = {
  voll: [HERO_W, HERO_H], schatten: [HERO_W, HERO_SCHATTEN_H],
  bust: [BUST_W, BUST_H], head: [HEAD_W, HEAD_H],
};

/** Figur (ganz, mit Schatten, Brustbild oder Kopf) als Data-URL, ganzzahlig skaliert. */
export function heroURL(cfg, { gear, headOnly = false, bust = false, shadow = false, scale = 2 } = {}) {
  const s = Math.max(1, Math.round(scale));
  const art = ausschnitt({ bust, headOnly, shadow });
  const k = _key(cfg, gear, art, s);
  const da = _cache.get(k);
  if (da) return da;
  const voll = hero(gear ? { ...cfg, gear } : cfg).render();
  const img = art === 'bust' ? crop(voll, BUST_X, BUST_Y, BUST_W, BUST_H)
    : art === 'head' ? crop(voll, 10, 0, HEAD_W, HEAD_H)
    : art === 'schatten' ? shadowed(voll) : voll;
  return _merken(k, toCanvas(img, s).toDataURL('image/png'));
}

/** Dasselbe als fertiges <img>-Tag für Aufrufstellen, die einen String einsetzen. */
export function imgTag(cfg, opts = {}) {
  const s = Math.max(1, Math.round(opts.scale ?? 2));
  const b = MASSE[ausschnitt(opts)];
  return `<img src="${heroURL(cfg, { ...opts, scale: s })}" width="${b[0] * s}" height="${b[1] * s}"`
    + ` alt="" style="image-rendering:pixelated;display:block;flex:none">`;
}

// ── Menü-Bühne (8.1–8.3) ────────────────────────────────────────────────────
// Figur und Gefährte als EIN Bild (START-HERE „Menü-Bühne“: dx 26, dy 3, ein
// gemeinsamer Schatten), ohne Gefährten shadowed(hero). Die Figur atmet
// (data-ui="idle", 4 fps, Ablauf siehe STEH_SCHRITTE): Zeilen oberhalb der Taille (Figur Zeile 50,
// Gefährte Fußzeile − 6) rutschen 1 px nach unten, Schatten und Beine bleiben
// stehen, der Gefährte atmet einen Takt versetzt. Nachgebaut nach der Methode
// uiIdle der Referenzdatei — alle vier Bilder mit dem Zuschnitt von Bild 0,
// damit nichts springt.
// Stehen (30.11.2026, Wunsch: natürlicher, mit Blinzeln): statt vier Bildern ein
// Ablauf aus 60 Schritten zu 4 fps (15 s). Die Figur atmet ruhig (2,5 s je
// Atemzug, oben und unten gehalten), der Gefährte schneller (1,5 s), und die
// Figur blinzelt ab und zu (ein Schritt = 250 ms, einmal doppelt). Gleiche
// Bilder werden nur einmal gebaut; bilder.folge sagt, welches Bild je Schritt
// dran ist (ui-takt.js). Bild 0 = Ruhe, so steht sie bei reduzierter Bewegung.
const STEH_SCHRITTE = 60;
const _hAtem = (q) => (q % 10 < 5 ? 0 : 1);
const _pAtem = (q) => ((q + 2) % 6 < 3 ? 0 : 1);
const _BLINZELN = new Set([1, 21, 23, 44]);
function _ablauf(teil, acht = false) {
  // acht: Ablauf im 8-fps-Takt (Flügelschlag), doppelt so viele Schritte; ui-takt.js liest bilder.acht.
  const bilder = [], nr = new Map(), folge = [];
  for (let q = 0; q < STEH_SCHRITTE * (acht ? 2 : 1); q++) {
    const [k, mach] = teil(q);
    if (!nr.has(k)) { nr.set(k, bilder.length); bilder.push(mach()); }
    folge.push(nr.get(k));
  }
  bilder.folge = folge;
  if (acht) bilder.acht = true;
  return bilder;
}
const _buehnen = new Map();   // Schlüssel → Canvas-Bilder + .folge (60 Schritte, der Takt malt daraus)
// Schlüssel → die 4 Pixelbilder dazu. Handys verwerfen im Hintergrund manchmal den
// Inhalt von Canvas-Bildern (13.10.2026: Figur weg bis zum Neustart) — dann baut
// _bilderZu die Canvas-Bilder hieraus neu (buehnenVerwerfen).
const _buehnenQuelle = new Map();

function _merkeBuehne(k, quelle) {
  if (_buehnenQuelle.size >= 24) {
    const alt = _buehnenQuelle.keys().next().value;
    _buehnenQuelle.delete(alt);
    _buehnen.delete(alt);
  }
  _buehnenQuelle.set(k, quelle);
  return _bilderZu(k);
}
function _bilderZu(k) {
  let b = _buehnen.get(k);
  if (!b) {
    const q = _buehnenQuelle.get(k);
    if (!q) return null;
    b = q.map((img) => toCanvas(img, 1));
    if (q.folge) b.folge = q.folge;
    if (q.acht) b.acht = true;
    _buehnen.set(k, b);
  }
  return b;
}

/** Sind gemerkte Bühnen-Bilder leer geworden? Prüft je Bühne ein deckendes Pixel von Bild 0. */
export function buehnenVerloren() {
  for (const [k, b] of _buehnen) {
    const img = _buehnenQuelle.get(k)?.[0];
    const i = img ? img.col.findIndex(Boolean) : -1;
    if (i < 0) continue;
    const a = b[0].getContext('2d').getImageData(i % img.w, Math.floor(i / img.w), 1, 1).data[3];
    if (a === 0) return true;
  }
  return false;
}
/** Canvas-Bilder aller Bühnen verwerfen; sie entstehen beim nächsten Zugriff neu aus den Pixelbildern. */
export function buehnenVerwerfen() { _buehnen.clear(); }

function _unterkante(img) {
  for (let y = img.h - 1; y >= 0; y--) for (let x = 0; x < img.w; x++) {
    const c = img.col[y * img.w + x];
    if (c && c.length < 9) return y;   // Schattenton (#RRGGBBAA) zählt nicht
  }
  return img.h - 1;
}
function _senken(img, s, f) {
  if (!f) return img;
  const col = new Array(img.w * img.h).fill(null);
  for (let y = 0; y < img.h; y++) {
    const sy = y < s + f ? y - f : y;
    if (sy < 0) continue;
    for (let x = 0; x < img.w; x++) col[y * img.w + x] = img.col[sy * img.w + x];
  }
  return { w: img.w, h: img.h, col };
}
function _fuss({ w, h, col }) {
  let b = -1;
  for (let y = h - 1; y >= 0 && b < 0; y--) for (let x = 0; x < w; x++) if (col[y * w + x]) { b = y; break; }
  let mn = w, mx = 0;
  for (let y = Math.max(0, b - 3); y <= b; y++) for (let x = 0; x < w; x++) if (col[y * w + x]) { mn = Math.min(mn, x); mx = Math.max(mx, x); }
  return { yb: b, mn, mx, fl: b < h - 8 };
}

// Fliegende Gefährten (18.12.2026): auf der Bühne fliegen sie neben der Figur, FLUG_BUEHNE Pixel
// höher als ihr Flugbild ohnehin schwebt; die Flügel schlagen im 8-fps-Takt (PET_FLUG.folge), beim
// Abschlag hebt sich das Tier 1 px. Die Figur atmet und blinzelt dabei wie sonst (jeder Schritt zweimal).
const FLUG_BUEHNE = 10;
function _atemBilder(cfg, gear, gefaehrte) {
  const c2 = gear ? { ...cfg, gear } : cfg, H = hero(c2).render(), Hz = hero({ ...c2, zu: 1 }).render();
  if (!gefaehrte) return _figurAblauf(H, Hz);
  const flug = PET_FLUG[gefaehrte.kind];
  const PB = flug ? [0, 1, 2].map((f) => pet(gefaehrte.kind, gefaehrte.color, f).render()) : null;
  const Pt = flug ? PB[FLUG_RUHE] : pet(gefaehrte.kind, gefaehrte.color).render();
  // Flieger stehen mit ausgebreiteten Flügeln neben der Figur statt halb davor: der linke Flügel endet 1 px rechts neben ihr.
  const dx = flug ? _rechts(H) + 2 - Math.min(...PB.map(_links)) : 26, dy = 3, ps = _unterkante(Pt) - 6;
  const fh = _fuss(H), fp = _fuss(Pt), gH = fh.yb + 1, gP = gH + dy, oy = (fp.fl ? gP - Pt.h : gP - (fp.yb + 1)) - (flug ? FLUG_BUEHNE : 0);
  const E = [
    { cx: (fh.mn + fh.mx + 1) / 2, cy: gH + 0.5, rx: Math.max(4, (fh.mx - fh.mn + 1) * 0.58), ry: 2.6 },
    { cx: dx + (fp.mn + fp.mx + 1) / 2, cy: gP + 0.5, rx: Math.max(4, (fp.mx - fp.mn + 1) * (fp.fl ? 0.36 : 0.58)), ry: fp.fl ? 1.8 : 2.6 },
  ];
  const X0 = Math.floor(Math.min(0, dx, ...E.map((e) => e.cx - e.rx)));
  const X1 = Math.ceil(Math.max(H.w, dx + Pt.w, ...E.map((e) => e.cx + e.rx)));
  const Y0 = Math.min(0, oy - 1);
  const Y1 = Math.ceil(Math.max(H.h, oy + Pt.h, ...E.map((e) => e.cy + e.ry)));
  const W = X1 - X0, HH = Y1 - Y0;
  // pf = Atem des Gefährten (stehend), w/b = Flügelstellung und Hub (fliegend).
  const baue = (hf, pf, zu = 0, w = FLUG_RUHE, b = 0) => {
    const col = new Array(W * HH).fill(null);
    for (let y = 0; y < HH; y++) for (let x = 0; x < W; x++) {
      const px = x + X0 + 0.5, py = y + Y0 + 0.5;
      if (E.some((e) => ((px - e.cx) / e.rx) ** 2 + ((py - e.cy) / e.ry) ** 2 <= 1)) col[y * W + x] = '#1F1F2461';
    }
    const setze = (img, ox, o2) => {
      for (let y = 0; y < img.h; y++) for (let x = 0; x < img.w; x++) {
        const v = img.col[y * img.w + x];
        if (v) col[(y + o2 - Y0) * W + x + ox - X0] = v;
      }
    };
    setze(_senken(zu ? Hz : H, 50, hf), 0, 0);
    if (flug) setze(PB[w], dx, oy + b); else setze(_senken(Pt, ps, pf), dx, oy);
    return col;
  };
  // Zuschnitt über alle Bilder (Flügel oben und unten ragen weiter als in Bild 0), damit nichts springt.
  const alle = flug ? [baue(0, 0, 0, 0, 0), baue(0, 0, 0, 2, -1), baue(0, 0, 0, 1, 0)] : [baue(0, 0)];
  let x0 = W, x1 = -1, y0 = HH, y1 = -1;
  for (const c of alle) for (let y = 0; y < HH; y++) for (let x = 0; x < W; x++) if (c[y * W + x]) {
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  const w2 = x1 - x0 + 1, h2 = y1 - y0 + 1;
  const schneide = (col) => {
    const o = new Array(w2 * h2);
    for (let y = 0; y < h2; y++) for (let x = 0; x < w2; x++) o[y * w2 + x] = col[(y + y0) * W + x + x0];
    return { w: w2, h: h2, col: o };
  };
  if (flug) {
    const folge = flug.folge;
    return _ablauf((q) => {
      const h = q >> 1, hf = _hAtem(h), zu = _BLINZELN.has(h) ? 1 : 0, w = folge[q % folge.length], b = w === 2 ? -1 : 0;
      return [`${hf}${zu}${w}${b}`, () => schneide(baue(hf, 0, zu, w, b))];
    }, true);
  }
  return _ablauf((q) => {
    const hf = _hAtem(q), pf = _pAtem(q), zu = _BLINZELN.has(q) ? 1 : 0;
    return [`${hf}${pf}${zu}`, () => schneide(q ? baue(hf, pf, zu) : alle[0])];
  });
}
// Figur allein (Bühne ohne Gefährten, Editor): Atmen ab Zeile 50 und Blinzeln.
function _figurAblauf(H, Hz) {
  const a = shadowed(H), z = shadowed(Hz);
  return _ablauf((q) => {
    const hf = _hAtem(q), zu = _BLINZELN.has(q) ? 1 : 0;
    return [`${hf}${zu}`, () => _senken(zu ? z : a, 50, hf)];
  });
}

/**
 * Bühnen-Figur als <canvas data-ui="idle">. `gefaehrte` = { kind, color } oder
 * null. Das Canvas trägt die Rohgröße, gezeigt wird es ganzzahlig vergrößert.
 * Nach dem Einsetzen paintStages() aufrufen, damit Bild 0 auch ohne Bewegung
 * (prefers-reduced-motion) steht.
 */
export function stageHTML(cfg, { gear, gefaehrte = null, scale = 2 } = {}) {
  const s = Math.max(1, Math.round(scale));
  const k = JSON.stringify([cfg, gear || 0, gefaehrte || 0]);
  const bilder = _bilderZu(k) || _merkeBuehne(k, _atemBilder(cfg, gear, gefaehrte));
  const { width: w, height: h } = bilder[0];
  return `<canvas data-ui="idle" data-idle="${encodeURIComponent(k)}" width="${w}" height="${h}"`
    + ` style="width:${w * s}px;height:${h * s}px;image-rendering:pixelated;display:block;flex:none"></canvas>`;
}

// ── Charakter-Editor (1.9, 1.10, 8.4–8.12) ──────────────────────────────────
// Bühne: Figur mit Pixel-Schatten und Gefährte (Menü-Ansicht mit Schatten), je
// 3×, beide atmend — die Figur ab Zeile 50, der Gefährte ab Fußzeile − 6
// (wie uiIdle der Referenz für E_st…/E_pet…).
function _canvasAtem(k, bilder, scale, d) {
  const { width: w, height: h } = (_bilderZu(k) || _merkeBuehne(k, bilder()))[0];
  return `<canvas data-ui="idle"${d ? ` data-d="${d}"` : ''} data-idle="${encodeURIComponent(k)}" width="${w}" height="${h}"`
    + ` style="width:${w * scale}px;height:${h * scale}px;image-rendering:pixelated;display:block;flex:none"></canvas>`;
}
/**
 * Vier Bilder im Takt des Stehens (4 fps über data-ui="idle"), z. B. Vondu und
 * das glühende Werkstück in der App-Tour. bilder() liefert vier {w,h,col}.
 */
export function atemBilderHTML(k, bilder, scale = 2) {
  return _canvasAtem(JSON.stringify(['ab', k]), bilder, scale, 0);
}
export function editorFigurHTML(cfg, scale = 3) {
  return _canvasAtem(JSON.stringify(['ef', cfg]), () => _figurAblauf(hero(cfg).render(), hero({ ...cfg, zu: 1 }).render()), scale, 0);
}
export function editorPetHTML(petIdx, colorIdx, scale = 3) {
  const kind = petKind(petIdx), farbe = petColorHex(petIdx, colorIdx), flug = PET_FLUG[kind];
  return _canvasAtem(JSON.stringify(['ep', kind, farbe]), () => {
    if (flug) {   // fliegt: Flügelschlag im 8-fps-Takt, beim Abschlag 1 px höher (der Schatten bleibt)
      const B = [0, 1, 2].map((f) => petMenuImage(kind, farbe, f));
      return _ablauf((q) => { const w = flug.folge[q % flug.folge.length]; return [`${w}`, () => _heben(B[w], w === 2 ? 1 : 0)]; }, true);
    }
    const img = petMenuImage(kind, farbe), s = _unterkante(img) - 6;
    return _ablauf((q) => {
      const pf = _pAtem(q);
      return [`${pf}`, () => _senken(img, s, pf)];
    });
  }, scale, 2);
}
// Äußerste belegte Spalte eines Bildes (Schatten mit Deckkraft zählen nicht).
const _spalten = (img) => { const x = []; img.col.forEach((c, i) => { if (c && c.length === 7) x.push(i % img.w); }); return x; };
const _links = (img) => Math.min(..._spalten(img));
const _rechts = (img) => Math.max(..._spalten(img));
// Tier um d Pixel anheben, der Schatten (#RRGGBBAA) bleibt liegen.
function _heben(img, d) {
  if (!d) return img;
  const col = img.col.map((c) => (c && c.length > 7 ? c : null));
  for (let y = d; y < img.h; y++) for (let x = 0; x < img.w; x++) {
    const c = img.col[y * img.w + x];
    if (c && c.length === 7) col[(y - d) * img.w + x] = c;
  }
  return { w: img.w, h: img.h, col };
}

// Kacheln: Ausschnitte der Figur mit allen aktuellen Einstellungen (START-HERE):
// Kopf 34 × 34 ab (10, 0), Gesicht 26 × 24 ab (14, 9), Oberkörper 38 × 36 ab
// (8, 31), Beine 34 × 31 ab (10, 50), ganze Figur 54 × 81.
export const KACHEL_AUSSCHNITT = {
  kopf: [10, 0, 34, 34], gesicht: [14, 9, 26, 24], oberkoerper: [8, 31, 38, 36], beine: [10, 50, 34, 31], voll: [0, 0, 54, 81],
};
export function kachelURL(cfg, art, scale) {
  const s = Math.max(1, Math.round(scale));
  const k = JSON.stringify(['k', cfg, art, s]);
  const da = _cache.get(k);
  if (da) return da;
  const [x, y, w, h] = KACHEL_AUSSCHNITT[art];
  return _merken(k, toCanvas(crop(hero(cfg).render(), x, y, w, h), s).toDataURL('image/png'));
}

/** Atem-Bilder zu einem Bühnen-Canvas (für den UI-Takt, ui-anim „idle“). */
export function stageFrames(el) {
  const k = el && el.dataset && el.dataset.idle;
  return k ? _bilderZu(decodeURIComponent(k)) : null;
}

/** Bild 0 in alle Bühnen-Canvases unter root malen. */
export function paintStages(root) {
  (root || document).querySelectorAll('canvas[data-idle]').forEach((el) => {
    const b = stageFrames(el);
    if (!b) return;
    const x = el.getContext('2d');
    x.clearRect(0, 0, el.width, el.height);
    x.drawImage(b[0], 0, 0);
  });
}

/** Farbwert eines Gefährten aus PETS (kind-Index, Farb-Index). */
export function petColorHex(petIdx, colorIdx) {
  const p = PETS[((petIdx | 0) % PETS.length + PETS.length) % PETS.length];
  const f = p[2];
  return f[((colorIdx | 0) % f.length + f.length) % f.length];
}

/** Schlüssel (Tier-Name) eines Gefährten-Index. */
export function petKind(petIdx) {
  return PETS[((petIdx | 0) % PETS.length + PETS.length) % PETS.length][0];
}

/** Anzeigename eines Gefährten-Index, z. B. „Wolf". */
export function petLabel(petIdx) {
  return PETS[((petIdx | 0) % PETS.length + PETS.length) % PETS.length][1];
}

/**
 * Gefährte als <img>-Tag. `locked` zeigt die graue Silhouette für
 * „noch nicht freigespielt" (Screen 8.10).
 */
export function petURL(petIdx, colorIdx, { scale = 2, locked = false, farbe = null } = {}) {
  // farbe: Farbe mit Zubehör am Hals ('#hex|typ:which', gefaehrteFarbe), sonst die Fellfarbe.
  const s = Math.max(1, Math.round(scale));
  const kind = petKind(petIdx), hex = farbe || petColorHex(petIdx, colorIdx);
  const k = 'pet:' + kind + ':' + (locked ? 'x' : hex) + ':' + s;
  return _cache.get(k) || _merken(k, (locked ? renderPetSilhouette(kind, s) : renderPet(kind, hex, s)).toDataURL('image/png'));
}
export function petTag(petIdx, colorIdx, opts = {}) {
  return `<img src="${petURL(petIdx, colorIdx, opts)}" alt="" style="image-rendering:pixelated;display:block;flex:none">`;
}

// ── Gefährte im Kampf ───────────────────────────────────────────────────────
/**
 * Spielt die Bildfolgen eines Gefährten in einem Element ab, synchron zum
 * Helden. `petBattleSequence(kind, farbe, 'attack@4')` liefert den gemeinsamen
 * 16er-Takt: die ersten vier Schritte steht der Gefährte noch, ab Schritt 4
 * springt er mit — also genau dann, wenn der Angriff des Helden trifft.
 * Stehen läuft mit 4 fps, alles andere mit 8 fps (Handoff-Regel 6).
 */
export function createPetPlayer(el, kind, color, scale = 2) {
  const s = Math.max(1, Math.round(scale));
  const zeig = (img) => {
    const cv = toCanvas(img, s);
    Object.assign(cv.style, { imageRendering: 'pixelated', display: 'block' });
    el.replaceChildren(cv);
  };
  // Stehen (30.11.2026, ruhiger): je 3 Takte unten und oben wie auf der Menü-Bühne
  // (_pAtem) statt des schnellen 1-s-Wippens aus idle[0..3].
  // Fliegende Gefährten schlagen dabei mit den Flügeln: ihre Stehbilder laufen der Reihe nach mit 8 fps.
  let timer = null;
  const flug = !!PET_FLUG[kind];
  const idle = petBattleFrames(kind, color, 'idle'), RUHE = flug ? idle.map((_, i) => i) : [0, 0, 0, 1, 1, 1];
  const ruhe = () => {
    clearInterval(timer);
    let i = 0;
    zeig(idle[0]);
    timer = setInterval(() => { i = (i + 1) % RUHE.length; zeig(idle[RUHE[i]]); }, 1000 / (flug ? PET_BATTLE.actionFps : PET_BATTLE.idleFps));
  };
  ruhe();
  return {
    /** name: 'attack' | 'hurt' | 'win' | 'die' | 'ko'. Danach zurück ins Stehen. */
    play(name) {
      clearInterval(timer);
      if (name === 'win' || name === 'ko') {
        const f = petBattleFrames(kind, color, name);
        let i = 0;
        zeig(f[0]);
        timer = setInterval(() => { i = (i + 1) % f.length; zeig(f[i]); },
          1000 / (name === 'ko' ? PET_BATTLE.idleFps : PET_BATTLE.actionFps));
        return;
      }
      if (name === 'die') {
        const f = petBattleFrames(kind, color, 'die');
        let i = 0;
        zeig(f[0]);
        timer = setInterval(() => {
          i++;
          if (i >= f.length) { clearInterval(timer); this.play('ko'); return; }
          zeig(f[i]);
        }, 1000 / PET_BATTLE.actionFps);
        return;
      }
      // Angriff und Treffer laufen im gemeinsamen Takt mit dem Helden.
      const folge = petBattleSequence(kind, color, name + '@4').slice(0, 8);
      let i = 0;
      zeig(folge[0]);
      timer = setInterval(() => {
        i++;
        if (i >= folge.length) { clearInterval(timer); ruhe(); return; }
        zeig(folge[i]);
      }, 1000 / PET_BATTLE.actionFps);
    },
    destroy() { clearInterval(timer); },
  };
}

/**
 * Größter GANZZAHLIGER Maßstab, mit dem die Grafik noch in den Container passt.
 * Ist der Container noch nicht vermessen (display:none), greift `fallback`.
 */
export function fitScale(el, w, h, fallback = 2) {
  if (!el) return fallback;
  const b = el.getBoundingClientRect();
  if (!b.width || !b.height) return fallback;
  const s = Math.floor(Math.min(b.width / w, b.height / h));
  return Math.max(1, s);
}
