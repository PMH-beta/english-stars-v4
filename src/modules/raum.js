// src/modules/raum.js
// Pixel-Raum hinter der Figur in Profil und Charakter-Editor. Erst ein schlichter
// Steinsaal (Wunsch des Nutzers 15.10.2026: „neutraler Hintergrund … ganz schlicht“),
// seit 30.11.2026 wählbar (Wunsch: „verschiedene neue räume die dann auch im
// profilbild zu sehen sind … mach das sehr coole entwürfe“): avatar.raum = 0–7.
// Jeder Raum hat dieselbe Bühne — Rückwand, zwei Seitenwände im Schatten, Boden,
// Kante wo Wand und Boden sich treffen — und eigene Muster und Dinge darin.
// Gezeichnet im Maßstab der Figur (ganzzahlig, pixelated) und als <img> bzw.
// Hintergrundbild eingesetzt — ein Bild übersteht auch, dass Handys im Hintergrund
// Canvas-Inhalte verwerfen.

import { HERO_H, BUST_W, BUST_H } from './hero.js';

const _rgb = (h) => { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const _pal = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, Array.isArray(v) ? (typeof v[0] === 'string' ? v.map(_rgb) : v) : _rgb(v)]));
const _hash = (x, y) => { let h = (x * 374761393 + y * 668265263) | 0; h = (h ^ (h >>> 13)) * 1274126177; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const _BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const _bayer = (x, y) => (_BAYER[((y & 3) << 2) | (x & 3)] + 0.5) / 16;
// Stufe aus einer Farbreihe, t = 0…1, Übergänge als geordnetes Raster (kein Verlauf).
const _stufe = (farben, t, x, y) => farben[Math.max(0, Math.min(farben.length - 1, Math.floor(t * (farben.length - 1) + _bayer(x, y))))];
const _mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t].map(Math.round);
const _dunkel = (c, f) => c.map((v) => Math.round(v * f));

// Farben aus der Icon-Palette (ICON_PAL) für Feuer, Licht und Funken.
const IP = _pal({ K: '#1F1F24', W: '#F8F6EC', A: '#FFD66B', Y: '#FFE9A8', O: '#E0A82E', F: '#FF8A3D', E: '#D64545', D: '#8A97A3', G: '#C3CDD9' });

// ── Leinwand und Raumform ────────────────────────────────────────────────────
function _leinwand(w, h, fuss) {
  const px = new Uint8ClampedArray(w * h * 4);
  const G = { w, h, px };
  G.hy = Math.max(6, h - fuss - 14);          // Kante Wand/Boden, 14 hinter den Füßen
  G.a = Math.max(4, Math.round(w * 0.13)); G.b = w - 1 - G.a;   // Ecken der Rückwand
  G.schraeg = 0.8;                            // Bodenkante der Seitenwände
  G.mx = w / 2; G.my = G.hy * 0.55;
  G.linksBoden = (x) => G.hy + (G.a - x) * G.schraeg;
  G.rechtsBoden = (x) => G.hy + (x - G.b) * G.schraeg;
  G.set = (x, y, c) => {
    x = Math.floor(x); y = Math.floor(y);
    if (!c || x < 0 || y < 0 || x >= w || y >= h) return;
    const i = (y * w + x) * 4; px[i] = c[0]; px[i + 1] = c[1]; px[i + 2] = c[2]; px[i + 3] = 255;
  };
  G.get = (x, y) => { x = Math.floor(x); y = Math.floor(y); if (x < 0 || y < 0 || x >= w || y >= h) return null; const i = (y * w + x) * 4; return [px[i], px[i + 1], px[i + 2]]; };
  G.rect = (x, y, rw, rh, c) => { for (let j = 0; j < rh; j++) for (let i = 0; i < rw; i++) G.set(x + i, y + j, c); };
  // Licht: vorhandene Pixel in Richtung c ziehen, nach außen gerastert ausdünnen.
  G.schein = (cx, cy, r, c, st = 0.45, ry = r) => {
    for (let y = Math.floor(cy - ry); y <= cy + ry; y++) for (let x = Math.floor(cx - r); x <= cx + r; x++) {
      const d = Math.hypot((x - cx) / r, (y - cy) / ry);
      if (d >= 1 || d > 1 - _bayer(x, y) * 0.9) continue;
      const alt = G.get(x, y); if (alt) G.set(x, y, _mix(alt, c, st * (1 - d * 0.6)));
    }
  };
  G.stern = (x, y, c, k = IP.W) => { G.set(x, y, k); G.set(x - 1, y, c); G.set(x + 1, y, c); G.set(x, y - 1, c); G.set(x, y + 1, c); };
  return G;
}

// Grund: jedes Pixel gehört zur linken/rechten Seitenwand, zur Rückwand oder zum Boden.
function _grund(G, T) {
  for (let y = 0; y < G.h; y++) {
    for (let x = 0; x < G.w; x++) {
      let c;
      if (x < G.a && y < G.linksBoden(x)) c = T.seite(x, y, G, true);
      else if (x > G.b && y < G.rechtsBoden(x)) c = T.seite(x, y, G, false);
      else if (y < G.hy) c = T.wand(x, y, G);
      else c = T.boden(x, y - G.hy, y, G);
      G.set(x, y, c);
    }
  }
}

// Dielenboden (Steinsaal, Bibliothek, Baumhaus): Dielen werden zum Betrachter hin
// breiter, Stöße versetzt.
function _dielen(x, t, y, P) {
  const diele = Math.floor(Math.sqrt(t * 3.2));
  const fugeQ = Math.floor(Math.sqrt((t + 1) * 3.2)) !== diele;
  const laenge = 14 + diele * 3;
  const fugeL = (x + diele * 7) % laenge === 0;
  let c = (fugeQ || fugeL) ? P.bodenFuge : (_hash(x, diele) < 0.02 ? P.bodenHell : P.boden);
  if (t === 0) c = P.kante;
  else if (t === 1 && (x + y) % 2 === 0) c = P.bodenFuge;
  return c;
}

// Kristall: sechseckige Säule mit Spitze, Licht links, Schatten rechts.
function _kristall(G, x0, fussY, hoehe, breite, pal, { kopf = false, neig = 0 } = {}) {
  const [hell, mitte, dunkel, rand] = pal;
  const spitze = Math.ceil(breite / 2);
  for (let k = 0; k < hoehe; k++) {
    const y = kopf ? fussY + k : fussY - k;
    const vonOben = hoehe - 1 - k;
    let halb = breite / 2;
    if (vonOben < spitze) halb = (vonOben + 0.5) * (breite / 2) / spitze;
    const cx = x0 + k * neig;
    const l = Math.round(cx - halb), r = Math.round(cx + halb) - 1;
    for (let x = l; x <= r; x++) {
      let c = x - l < (r - l + 1) / 3 ? hell : x - l < (r - l + 1) * 2 / 3 ? mitte : dunkel;
      if (x === l || x === r) c = rand;
      if (x === l + 1 && vonOben > spitze && vonOben < hoehe * 0.8 && r - l > 2) c = IP.W;
      G.set(x, y, c);
    }
  }
}

// Wolke aus Kreisen: oben Licht, unten Schatten.
function _wolkenMaske(kreise) {
  return (x, y) => {
    let drin = false, unten = 0;
    for (const [cx, cy, r] of kreise) {
      const d = Math.hypot(x - cx, (y - cy) * 1.25);
      if (d < r) { drin = true; unten = Math.max(unten, (y - cy) / r); }
    }
    return drin ? unten : null;
  };
}

// ── 0 · Steinsaal (30.11.2026, Nutzer: neutral grau statt lila; gleiche Helligkeit je Ton) ─────────────────────────
const F = _pal({
  wand: [224, 224, 224], wandFuge: [215, 215, 215], wandHell: [232, 232, 232], wandHellFuge: [222, 222, 222],
  seite: [206, 206, 206], seiteFuge: [196, 196, 196],
  kante: [180, 180, 180], leiste: [189, 189, 189], leisteLicht: [237, 237, 237],
  boden: [199, 199, 199], bodenFuge: [186, 186, 186], bodenHell: [209, 209, 209],
});
const STEINSAAL = {
  seite(x, y, G) {
    const ecke = x === G.a - 1 || x === G.b + 1;
    const fuge = y % 6 === 5 || (Math.floor(y / 6) % 2 ? x % 9 === 0 : x % 9 === 4);
    return ecke ? F.kante : fuge ? F.seiteFuge : F.seite;
  },
  wand(x, y, G) {
    const reihe = Math.floor(y / 6);
    const fuge = y % 6 === 5 || ((x + (reihe % 2) * 6) % 12 === 0);
    const d = Math.hypot((x - G.mx) / (G.w * 0.42), (y - G.my) / (G.hy * 0.75));
    const hell = d < 0.7;
    let c = fuge ? (hell ? F.wandHellFuge : F.wandFuge) : hell ? F.wandHell : F.wand;
    if (!fuge && _hash(x, y) < 0.025) c = F.wandFuge;
    if (y >= G.hy - 3) c = y === G.hy - 3 ? F.leisteLicht : F.leiste;
    return c;
  },
  boden: (x, t, y) => _dielen(x, t, y, F),
};

// ── 1 · Schmiede: Ziegel im Glutschein, Esse in der Ecke, Amboss, Werkzeug ──
const S = _pal({
  wand: '#EBD3B9', fuge: '#DCBEA0', hell: '#F7E1C6', hellFuge: '#EECDA8', seite: '#D9B999', seiteFuge: '#C7A27F',
  kante: '#A88263', leiste: '#C29E7D', leisteLicht: '#F2E1CD',
  boden: '#CDB7A1', bodenFuge: '#B49A82', bodenHell: '#D8C3AE', glut: '#EBC79F', glutFuge: '#D6AC84',
  ziegel: '#CF957A', ziegelD: '#B07560', ziegelH: '#E2AE94', russ: '#5E4740', russH: '#7A5C50',
  eisen: '#77728C', eisenD: '#544F66', eisenH: '#AEA9C4', holz: '#B78560', holzD: '#916447', holzH: '#CFA07A',
});
const _esse = (G) => { const ew = Math.max(14, Math.min(24, Math.round(G.w * 0.19))); const ex = Math.max(1, Math.round(G.a * 0.35)); return { ex, ew, fx: ex + ew / 2, fy: G.hy - 6 }; };
const SCHMIEDE = {
  init(G) { G.esse = _esse(G); },
  seite(x, y, G, links) {
    const ecke = x === G.a - 1 || x === G.b + 1;
    const fuge = y % 5 === 4 || (Math.floor(y / 5) % 2 ? x % 8 === 0 : x % 8 === 4);
    const lit = links && Math.hypot(x - G.esse.fx, (y - G.esse.fy) * 1.2) + _bayer(x, y) * 8 < 30;
    return ecke ? S.kante : fuge ? (lit ? S.hellFuge : S.seiteFuge) : lit ? S.hell : S.seite;
  },
  wand(x, y, G) {
    const reihe = Math.floor(y / 5);
    const fuge = y % 5 === 4 || ((x + (reihe % 2) * 5) % 10 === 0);
    const lit = Math.hypot(x - G.esse.fx, (y - G.esse.fy) * 1.2) + _bayer(x, y) * 8 < 34;
    let c = fuge ? (lit ? S.hellFuge : S.fuge) : lit ? S.hell : S.wand;
    if (!fuge && _hash(x, y) < 0.03) c = S.fuge;
    if (y >= G.hy - 3) c = y === G.hy - 3 ? S.leisteLicht : S.leiste;
    return c;
  },
  boden(x, t, y, G) {
    const reihe = Math.floor(Math.sqrt(t * 2.2));
    const fugeQ = Math.floor(Math.sqrt((t + 1) * 2.2)) !== reihe;
    const fugeL = (x + reihe * 5) % (12 + reihe * 4) === 0;
    const lit = Math.hypot(x - G.esse.fx, (y - G.esse.fy) * 1.7) + _bayer(x, y) * 8 < 30;
    let c = (fugeQ || fugeL) ? (lit ? S.glutFuge : S.bodenFuge) : lit ? S.glut : (_hash(x, reihe) < 0.03 ? S.bodenHell : S.boden);
    if (t === 0) c = S.kante;
    return c;
  },
  deko(G) {
    const { ex, ew, fx } = G.esse;
    const unten = G.hy + 5, offen = G.hy - 12, haube = Math.max(6, G.hy - 36);
    const ziegel = (x, y, l, r) => {
      const fuge = (y % 4 === 3) || ((x + (Math.floor(y / 4) % 2) * 3) % 6 === 0);
      return x === l || x === r ? S.ziegelD : fuge ? S.ziegelD : _hash(x, y) < 0.1 ? S.ziegelH : S.ziegel;
    };
    // Schlot bis zur Decke, Haube wird nach unten breiter.
    for (let y = 0; y < haube; y++) for (let x = fx - 4; x <= fx + 4; x++) G.set(x, y, ziegel(x, y, Math.round(fx - 4), Math.round(fx + 4)));
    for (let y = haube; y < offen - 2; y++) {
      const f = (y - haube) / (offen - 2 - haube), halb = 4 + f * (ew / 2 - 3);
      const l = Math.round(fx - halb), r = Math.round(fx + halb);
      for (let x = l; x <= r; x++) G.set(x, y, ziegel(x, y, l, r));
    }
    G.rect(ex - 1, offen - 2, ew + 3, 2, S.ziegelD);
    G.rect(ex, offen - 2, ew + 1, 1, S.ziegelH);
    // Herd mit Feueröffnung.
    for (let y = offen; y <= unten; y++) for (let x = ex; x <= ex + ew; x++) G.set(x, y, ziegel(x, y, ex, ex + ew));
    const ol = ex + 3, or = ex + ew - 3, oo = offen + 2, ou = unten - 2;
    for (let x = ol; x <= or; x++) {
      const hf = 2 + Math.floor(_hash(x, 7) * (ou - oo - 1));
      for (let y = oo; y <= ou; y++) {
        const k = ou - y;
        let c = y === oo ? S.russ : S.russH;
        if (k < hf) { const t = k / hf; c = t < 0.25 ? IP.W : t < 0.45 ? IP.Y : t < 0.7 ? IP.A : t < 0.9 ? IP.F : IP.E; }
        if (k === 0) c = (x % 2) ? IP.E : IP.F;
        G.set(x, y, c);
      }
    }
    G.schein(fx, ou, ew * 0.9, IP.A, 0.35, 10);
    // Funken über dem Herd.
    [[-3, -5], [2, -8], [5, -4], [-6, -10], [0, -13]].forEach(([dx, dy], i) => G.set(fx + dx, offen + dy, i % 2 ? IP.Y : IP.A));
    // Amboss auf einem Holzklotz in der rechten Ecke.
    const ax = Math.round(G.b - 3), ay = G.hy + 6;
    for (let y = ay - 5; y <= ay; y++) for (let x = ax - 5; x <= ax + 5; x++) {
      let c = (x === ax - 5 || x === ax + 5) ? S.holzD : (y === ay - 5 ? S.holzH : S.holz);
      if (y > ay - 5 && x !== ax - 5 && x !== ax + 5 && (x + y * 3) % 7 === 0) c = S.holzD;
      G.set(x, y, c);
    }
    const amboss = [
      [-9, 6, 'H'], [-10, 7, 'M'], [-8, 7, 'M'], [-3, 3, 'M'], [-2, 2, 'D'], [-4, 4, 'D'], [-5, 5, 'D'],
    ];
    amboss.forEach(([l, r, f], k) => {
      for (let x = ax + l; x <= ax + r; x++) {
        let c = f === 'H' ? S.eisenH : f === 'D' ? S.eisenD : S.eisen;
        if (x === ax + l || x === ax + r) c = S.eisenD;
        G.set(x, ay - 12 + k, c);
      }
    });
    // Hammer auf dem Amboss.
    G.rect(ax - 1, ay - 15, 8, 1, S.holzD); G.rect(ax + 4, ay - 17, 3, 3, S.eisenD); G.set(ax + 5, ay - 17, S.eisenH);
    // Werkzeugleiste an der Rückwand rechts.
    const ry = Math.max(6, G.hy - 46), rl = Math.round(G.b - 20);
    G.rect(rl, ry, 20, 2, S.holz); G.rect(rl, ry + 1, 20, 1, S.holzD);
    const haken = (x) => G.set(x, ry + 2, S.eisenD);
    // Zange
    haken(rl + 4); for (let k = 0; k < 9; k++) { G.set(rl + 4 - (k > 4 ? 1 : 0), ry + 3 + k, S.eisenD); G.set(rl + 5 + (k > 4 ? 1 : 0), ry + 3 + k, S.eisen); }
    // Hammer
    haken(rl + 10); G.rect(rl + 10, ry + 3, 1, 8, S.holzD); G.rect(rl + 8, ry + 10, 5, 3, S.eisen); G.rect(rl + 8, ry + 10, 5, 1, S.eisenH);
    // Feile
    haken(rl + 15); G.rect(rl + 15, ry + 3, 2, 3, S.holz); G.rect(rl + 15, ry + 6, 2, 7, S.eisenD); G.set(rl + 15, ry + 7, S.eisenH); G.set(rl + 15, ry + 10, S.eisenH);
  },
};

// ── 2 · Bibliothek: Regale voller Bücher, Teppich, Leiter, Globus ───────────
const B = _pal({
  holz: '#C49673', holzH: '#DCB18C', holzD: '#9F7356', innen: '#7E5F4F', innenD: '#6A4E42',
  boden: '#CFA984', bodenFuge: '#B58F6C', bodenHell: '#DBB794', kante: '#8F6B52',
  teppich: '#E2879A', teppichD: '#C66B80', teppichM: '#F0AAB7', saum: '#F2C870', saumD: '#D9A84A',
  globus: '#9FD0F0', globusD: '#76AFD6', land: '#A6D99A', landD: '#7DBE78', messing: '#E3B75E', messingD: '#B88A3A',
  buch: ['#F2A7B5', '#A7D3F2', '#B7E3B0', '#F6D88A', '#C9B3F0', '#F7B98E', '#9FD9D0', '#E9B0D8', '#F4F0E4'],
});
const _REGAL = 15;
const BIBLIOTHEK = {
  init(G) {
    // Bücher je Regalbrett im Voraus legen: Breite, Höhe, Farbe, ab und zu eine Lücke.
    G.buecher = [];
    for (let r = 0; r * _REGAL < G.hy; r++) {
      const zeile = new Array(G.w).fill(null);
      let x = 0, n = 0;
      while (x < G.w) {
        const z = _hash(r * 31 + n, 3);
        if (z < 0.08) { x += 1 + Math.floor(z * 25); n++; continue; }
        const breite = 2 + Math.floor(_hash(n, r * 7) * 3), hoehe = 8 + Math.floor(_hash(n * 3, r) * 5);
        const farbe = B.buch[Math.floor(_hash(n * 5 + r, 11) * B.buch.length)];
        const band = _hash(n, r + 50) < 0.6;
        for (let k = 0; k < breite && x + k < G.w; k++) zeile[x + k] = { farbe, hoehe, k, breite, band };
        x += breite; n++;
      }
      G.buecher.push(zeile);
    }
  },
  regal(x, y, G) {
    const unten = G.hy - 9;
    if (y >= G.hy - 3) return y === G.hy - 3 ? B.holzH : B.holzD;
    if (y >= unten) {   // Schranksockel mit Türen
      const k = (x - Math.round(G.mx) + 1000) % 13;
      if (y === unten) return B.holzH;
      if (k === 0) return B.holzD;
      if (k === 2 && y === unten + 3) return B.messing;
      return (y === unten + 1 || k === 1) ? B.holzD : B.holz;
    }
    const s = (x - Math.round(G.mx) + 1013) % 26;
    if (s === 0) return B.holzH;
    if (s === 1) return B.holzD;
    const r = Math.floor(y / _REGAL), k = y % _REGAL;
    if (k === 0) return B.holzH;
    if (k === 1) return B.holzD;
    const buch = G.buecher[r] && G.buecher[r][x];
    const frei = _REGAL - 2;
    if (!buch || s === 2 || s === 25) return k === 2 ? B.innenD : B.innen;
    const oben = _REGAL - buch.hoehe;
    if (k < oben) return k === 2 ? B.innenD : B.innen;
    let c = buch.farbe;
    if (k === oben) c = _mix(c, IP.W, 0.35);
    if (buch.k === buch.breite - 1 && buch.breite > 2) c = _dunkel(c, 0.8);
    if (buch.band && (k === oben + 3 || k === frei - 1)) c = _dunkel(buch.farbe, 0.78);
    if (buch.band && k === oben + 3 && buch.k === 1) c = B.messing;
    return c;
  },
  seite(x, y, G) {
    const ecke = x === G.a - 1 || x === G.b + 1;
    return ecke ? B.kante : _dunkel(BIBLIOTHEK.regal(x, y, G), 0.86);
  },
  wand: (x, y, G) => BIBLIOTHEK.regal(x, y, G),
  boden(x, t, y, G) {
    let c = _dielen(x, t, y, B);
    const halb = G.w * 0.22 + t * 0.55, e = halb - Math.abs(x - G.mx);
    if (t >= 3 && e >= 0) {
      const tt = t - 3;
      if (tt === 0 || e < 1) c = (x + t) % 2 ? B.saumD : B.saum;
      else if (e < 3 || tt < 2) c = B.saum;
      else if (e < 4 || tt === 2) c = B.teppichD;
      else c = ((Math.abs(Math.round(x - G.mx)) + Math.floor(tt * 1.4)) % 7 === 0) ? B.teppichM : B.teppich;
    }
    return c;
  },
  deko(G) {
    // Leiter lehnt am Regal links.
    const x1 = G.a + 3, x2 = G.a + 9, bis = G.hy + 4;
    for (let y = 0; y <= bis; y++) {
      const x = Math.round(x1 + (x2 - x1) * y / bis);
      G.set(x, y, B.holzD); G.set(x + 1, y, B.holzH);
      G.set(x + 6, y, B.holzD); G.set(x + 7, y, B.holzH);
      if (y % 6 === 3) for (let k = 2; k < 6; k++) G.set(x + k, y, B.holz);
    }
    // Globus auf Messingfuß in der rechten Ecke.
    const gx = Math.round(G.b), gy = G.hy - 6, gr = 5;
    G.rect(gx - 4, G.hy + 6, 9, 2, B.messingD); G.rect(gx - 3, G.hy + 5, 7, 1, B.messing);
    G.rect(gx, gy + gr, 1, G.hy + 5 - gy - gr, B.messingD);
    for (let y = -gr; y <= gr; y++) for (let x = -gr; x <= gr; x++) {
      const d = Math.hypot(x, y); if (d > gr + 0.3) continue;
      let c = _hash(Math.floor((x + 9) / 2), Math.floor((y + 9) / 2)) < 0.45 ? B.land : B.globus;
      if (x > 1 && y > 0) c = c === B.land ? B.landD : B.globusD;
      if (x === -2 && y === -2) c = IP.W;
      G.set(gx + x, gy + y, c);
    }
    for (let y = -gr - 1; y <= gr + 1; y++) G.set(gx + Math.round(Math.sqrt(Math.max(0, (gr + 1) ** 2 - y * y))) , gy + y, B.messing);
    // Kerze auf dem Sockel links.
    const kx = Math.round(G.a * 0.5), ky = G.hy - 1;
    G.rect(kx - 1, ky - 6, 3, 6, IP.W); G.set(kx + 1, ky - 5, IP.G); G.set(kx, ky - 7, IP.K);
    G.set(kx, ky - 8, IP.F); G.set(kx, ky - 9, IP.A); G.set(kx, ky - 10, IP.Y);
    G.rect(kx - 2, ky, 5, 1, B.messingD);
    G.schein(kx, ky - 9, 9, IP.Y, 0.4);
  },
};

// ── 3 · Sternwarte: großes Bogenfenster in den Nachthimmel, Fernrohr ─────────
const N = _pal({
  stein: '#8A86C2', steinFuge: '#7671AE', steinHell: '#9C98D0', seite: '#726EA9', seiteFuge: '#625E98', kante: '#4E4A82',
  rahmen: '#B7B3E6', rahmenD: '#5F5B96', boden: '#5E5B96', boden2: '#6B68A5', bodenFuge: '#4F4C86',
  ring: '#C9B66E', ringH: '#E8D592',
  himmel: ['#262553', '#2D2C62', '#363572', '#403F82', '#4B4A92', '#5856A0'],
  milch: '#6A68AE', messing: '#E3B75E', messingD: '#AF8237', messingH: '#FFE3A1', rohr: '#3C3A6E',
});
const STERNWARTE = {
  init(G) {
    const l = G.a + 4, r = G.b - 4;
    G.fenster = { l, r, rad: (r - l) / 2, cx: (l + r) / 2, cy: (r - l) / 2 + 4, sims: G.hy - 7 };
  },
  imFenster(x, y, G, rand = 0) {
    const f = G.fenster;
    if (x < f.l - rand || x > f.r + rand || y > f.sims + rand) return false;
    if (y >= f.cy) return true;
    return Math.hypot(x - f.cx, y - f.cy) <= f.rad + rand;
  },
  seite(x, y, G) {
    const ecke = x === G.a - 1 || x === G.b + 1;
    const fuge = y % 6 === 5 || (Math.floor(y / 6) % 2 ? x % 9 === 0 : x % 9 === 4);
    return ecke ? N.kante : fuge ? N.seiteFuge : N.seite;
  },
  wand(x, y, G) {
    const f = G.fenster;
    if (STERNWARTE.imFenster(x, y, G)) {
      let c = _stufe(N.himmel, y / f.sims, x, y);
      // Milchstraße schräg durchs Fenster.
      const band = Math.abs((x - f.cx) * 0.55 + (y - f.sims * 0.45));
      if (band < 6 && _hash(x, y * 3) < 0.4 - band * 0.07) c = _mix(c, N.milch, 0.6);
      const z = _hash(x * 3 + 1, y * 5 + 2);
      if (z < 0.009) c = IP.W; else if (z < 0.016) c = IP.Y; else if (z < 0.02) c = IP.G;
      return c;
    }
    if (STERNWARTE.imFenster(x, y, G, 2)) return STERNWARTE.imFenster(x, y, G, 1) ? N.rahmenD : N.rahmen;
    if (y >= G.hy - 3) return y === G.hy - 3 ? N.rahmen : N.steinFuge;
    const reihe = Math.floor(y / 6);
    const fuge = y % 6 === 5 || ((x + (reihe % 2) * 6) % 12 === 0);
    return fuge ? N.steinFuge : _hash(x, y) < 0.04 ? N.steinHell : N.stein;
  },
  boden(x, t, y, G) {
    const reihe = Math.floor(Math.sqrt(t * 3));
    const spalte = Math.floor((x - G.mx) / (7 + t * 0.45) + 100);
    let c = (reihe + spalte) % 2 ? N.boden : N.boden2;
    if (Math.floor(Math.sqrt((t + 1) * 3)) !== reihe) c = N.bodenFuge;
    // Goldener Sternkreis um die Figur.
    const ry = (G.h - G.hy) * 0.32, cy = G.hy + (G.h - G.hy) * 0.55;
    const d = Math.hypot((x - G.mx) / (G.w * 0.34), (y - cy) / ry);
    if (Math.abs(d - 1) < 0.07) c = N.ring;
    else if (Math.abs(d - 0.86) < 0.05 && (x + y) % 3 === 0) c = N.ringH;
    if (t === 0) c = N.kante;
    return c;
  },
  deko(G) {
    const f = G.fenster;
    // Sims
    G.rect(f.l - 2, f.sims + 1, f.r - f.l + 5, 1, N.rahmen); G.rect(f.l - 2, f.sims + 2, f.r - f.l + 5, 1, N.rahmenD);
    // Mondsichel oben rechts, Ringplanet links.
    const mx = Math.round(f.l + Math.max(7, f.rad * 0.3)), my = Math.round(Math.max(10, f.cy - f.rad * 0.45));
    for (let y = -6; y <= 6; y++) for (let x = -6; x <= 6; x++) {
      if (Math.hypot(x, y) > 5.6 || Math.hypot(x - 3, y - 2) < 5) continue;
      G.set(mx + x, my + y, (x < -2 || y > 3) ? IP.A : IP.Y);
    }
    G.schein(mx, my, 11, N.milch, 0.35);
    const px = Math.round(f.cx + f.rad * 0.5), py = Math.round(Math.max(9, f.cy - f.rad * 0.55));
    for (let y = -3; y <= 3; y++) for (let x = -3; x <= 3; x++) if (Math.hypot(x, y) < 3.4) G.set(px + x, py + y, x + y > 1 ? _rgb('#D9879B') : _rgb('#F4A6BC'));
    for (let x = -6; x <= 6; x++) { const y = Math.round(x * 0.3); if (Math.abs(x) > 2 || y > 0) G.set(px + x, py + y, IP.Y); }
    G.stern(Math.round(f.cx - f.rad * 0.6), Math.round(f.cy - 4), IP.Y);
    G.stern(Math.round(f.cx + f.rad * 0.15), 9, IP.G);
    // Sternschnuppe
    for (let k = 0; k < 7; k++) G.set(Math.round(f.l + 14 + k), Math.round(f.cy + 6 + k * 0.5), k < 2 ? IP.W : k < 4 ? IP.Y : N.milch);
    // Fernrohr auf Dreibein, rechts vor dem Fenster, schaut nach links oben.
    const bx = Math.round(G.b - 7), by = G.hy + 7, ky = G.hy - 10;
    const bein = (zx) => { for (let k = 0; k <= by - ky; k++) G.set(Math.round(bx + (zx - bx) * k / (by - ky)), ky + k, N.rohr); };
    bein(bx - 5); bein(bx + 5); bein(bx);
    const rohr = 18;
    for (let k = 0; k < rohr; k++) {
      const x = bx + 5 - k, y = Math.round(ky + 1 - k * 0.6), ring = k === 6 || k === 12;
      for (let d = -1; d <= 1; d++) G.set(x, y + d, ring ? N.messingD : d < 0 ? N.messingH : d > 0 ? N.messingD : N.messing);
      if (k >= rohr - 3) { G.set(x, y - 2, N.messingD); G.set(x, y + 2, N.messingD); }
    }
    const ox = bx + 5 - rohr, oy = Math.round(ky + 1 - rohr * 0.6);
    G.set(ox, oy - 1, N.rahmen); G.set(ox, oy, IP.W); G.set(ox, oy + 1, N.rahmen);
    G.rect(bx + 6, ky + 3, 2, 2, N.rohr);
    G.rect(bx - 1, ky - 1, 3, 3, N.rohr);
  },
};

// ── 4 · Kristallhöhle: Fels, Tropfsteine, leuchtende Kristalle ──────────────
const H = _pal({
  fels: '#9CC6C3', felsD: '#86B2B0', felsH: '#B4D8D4', felsK: '#6E9B9A',
  seite: '#87B3B1', seiteD: '#739F9E', seiteK: '#5F8B8B',
  boden: '#91B4B2', bodenD: '#7D9F9D', bodenH: '#A8C9C6', kante: '#5F8B8B',
  rosa: ['#FBD3E4', '#F29DC4', '#D7709E', '#B4557F'], lila: ['#E2D3FB', '#C1A4F2', '#9B7AD8', '#7C5DB8'], cyan: ['#D2F6FA', '#93E0EA', '#5DBDCC', '#3F98A8'],
});
function _zellen(x, y, gx, gy, seed) {
  const cx = Math.floor(x / gx), cy = Math.floor(y / gy);
  let d1 = 1e9, d2 = 1e9, id = 0;
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    const X = cx + dx, Y = cy + dy;
    const px = (X + 0.15 + _hash(X * 7 + seed, Y * 13) * 0.7) * gx, py = (Y + 0.15 + _hash(X * 3, Y * 5 + seed) * 0.7) * gy;
    const d = Math.hypot(x - px, y - py);
    if (d < d1) { d2 = d1; d1 = d; id = _hash(X + seed, Y); } else if (d < d2) d2 = d;
  }
  return { kante: d2 - d1 < 1.1, id, oben: false };
}
const HOEHLE = {
  seite(x, y, G) {
    const z = _zellen(x, y, 8, 7, 5);
    return z.kante ? H.seiteK : z.id < 0.45 ? H.seiteD : H.seite;
  },
  wand(x, y, G) {
    const z = _zellen(x, y, 11, 8, 1);
    let c = z.kante ? H.felsK : z.id < 0.3 ? H.felsD : z.id < 0.8 ? H.fels : H.felsH;
    // Licht an der Oberkante jedes Steins
    if (!z.kante && _zellen(x, y - 1, 11, 8, 1).kante) c = H.felsH;
    if (y >= G.hy - 2) c = H.felsK;
    return c;
  },
  boden(x, t, y, G) {
    const z = _zellen(x, t * 2.2, 10 + t * 0.6, 9, 9);
    let c = z.kante ? H.bodenD : z.id < 0.5 ? H.boden : H.bodenH;
    if (t === 0) c = H.kante;
    return c;
  },
  deko(G) {
    // Tropfsteine von der Decke.
    for (let x = 1, n = 0; x < G.w - 1; n++) {
      const breite = 3 + Math.floor(_hash(n, 1) * 3), lang = 4 + Math.floor(_hash(n, 2) * (Math.abs(x - G.mx) < 20 ? 5 : 11));
      for (let k = 0; k < lang; k++) {
        const halb = (breite / 2) * (1 - k / lang);
        for (let d = -Math.floor(halb); d <= Math.floor(halb); d++) G.set(x + d, k, d === -Math.floor(halb) ? H.felsD : d === Math.floor(halb) || k === lang - 1 ? H.seiteK : H.felsK);
      }
      x += breite + 2 + Math.floor(_hash(n, 3) * 4);
    }
    // Hängende Kristalle an der Decke.
    _kristall(G, G.a + 6, 0, 9, 3, H.lila, { kopf: true });
    _kristall(G, G.b - 8, 0, 12, 4, H.cyan, { kopf: true });
    // Leuchten, dann die Kristallgruppen in den Ecken und an den Wänden.
    G.schein(G.a + 1, G.hy + 2, 18, H.rosa[0], 0.5, 16);
    G.schein(G.b, G.hy + 3, 18, H.cyan[0], 0.5, 16);
    G.schein(G.b - 1, G.hy - 28, 9, H.lila[0], 0.45);
    _kristall(G, G.a - 3, G.hy + 8, 22, 5, H.rosa, { neig: 0.12 });
    _kristall(G, G.a + 3, G.hy + 8, 15, 5, H.rosa, { neig: 0.25 });
    _kristall(G, G.a - 8, G.hy + 9, 12, 4, H.rosa, { neig: -0.2 });
    _kristall(G, G.a + 8, G.hy + 8, 8, 3, H.lila, { neig: 0.35 });
    _kristall(G, G.b + 2, G.hy + 8, 19, 5, H.cyan, { neig: -0.15 });
    _kristall(G, G.b - 4, G.hy + 8, 12, 4, H.cyan, { neig: -0.3 });
    _kristall(G, G.b + 7, G.hy + 9, 10, 4, H.cyan, { neig: 0.15 });
    _kristall(G, G.b - 1, G.hy - 22, 8, 3, H.lila, { neig: -0.2 });
    _kristall(G, G.b + 2, G.hy - 22, 6, 3, H.lila, { neig: 0.3 });
    // Glitzern in der Luft.
    [[0.2, 0.3, 'W'], [0.8, 0.18, 'Y'], [0.12, 0.6, 'Y'], [0.86, 0.5, 'W'], [0.3, 0.12, 'G']].forEach(([fx, fy, k]) => G.stern(Math.round(G.w * fx), Math.round(G.hy * fy), _mix(IP[k], H.fels, 0.4), IP[k]));
  },
};

// ── 5 · Thronsaal: Marmor, Goldborte, Banner, Säulen, roter Teppich ─────────
const T5 = _pal({
  marmor: '#F3EBDD', fuge: '#E2D5BF', ader: '#E6D9C6', sockel: '#EADDC8',
  gold: '#F2C45C', goldD: '#C9922C', goldH: '#FFE7A6',
  rot: '#E57C8E', rotD: '#C25E73', rotH: '#F4A3B1',
  saeule: '#FBF7EF', saeuleS: '#E6DCCB', saeuleK: '#CDBFA8', kante: '#B9A584',
  boden1: '#F0E8F6', boden2: '#DACEEA', bodenFuge: '#C5B8DA', teppich: '#D9667E', teppichD: '#B84F66', teppichH: '#E98496',
});
const THRON = {
  seite(x, y, G, links) {
    const ecke = x === G.a - 1 || x === G.b + 1;
    if (ecke) return T5.kante;
    const fussY = links ? G.linksBoden(x) : G.rechtsBoden(x);
    if (y < 3) return y === 2 ? T5.goldD : T5.gold;
    if (y < 5) return y === 4 ? T5.goldH : T5.saeuleS;
    if (y > fussY - 4) return y > fussY - 2 ? T5.goldD : T5.gold;
    const r = links ? G.a - 1 - x : x - G.b - 1;   // Abstand zur Ecke
    return r % 4 === 1 ? T5.saeuleS : r % 4 === 2 ? T5.saeuleK : T5.saeule;
  },
  wand(x, y, G) {
    if (y < 2) return T5.fuge;
    if (y < 4) return y === 2 ? T5.goldH : T5.goldD;
    if (y >= G.hy - 3) return y === G.hy - 3 ? T5.goldH : T5.goldD;
    if (y >= G.hy - 13) {
      if (y === G.hy - 13) return T5.gold;
      if (y === G.hy - 12) return T5.goldD;
      const k = (x - Math.round(G.mx) + 1001) % 14;
      return k === 0 || y === G.hy - 5 ? T5.fuge : k === 1 ? T5.marmor : T5.sockel;
    }
    const reihe = Math.floor((y - 4) / 10);
    const fuge = (y - 4) % 10 === 9 || ((x + (reihe % 2) * 8) % 16 === 0);
    if (fuge) return T5.fuge;
    const stein = _hash(Math.floor((x + (reihe % 2) * 8) / 16), reihe);
    if ((x + y * 2 + Math.floor(stein * 40)) % 19 === 0 && _hash(x, y) < 0.7) return T5.ader;
    return T5.marmor;
  },
  boden(x, t, y, G) {
    const u = (x - G.mx) / (6 + t * 0.4), v = Math.sqrt(t * 3.2) * 0.9;
    let c = (Math.floor(u + v) + Math.floor(u - v)) % 2 ? T5.boden1 : T5.boden2;
    const halb = G.w * 0.12 + t * 0.42, e = halb - Math.abs(x - G.mx);
    if (e >= 0) {
      c = e < 1.2 ? T5.gold : e < 2 ? T5.goldD : T5.teppich;
      if (e >= 2 && e < 3) c = T5.teppichD;
      if (e >= 4.5 && e < 5.3) c = T5.teppichH;
      if (e > 5.3 && Math.abs(x - G.mx) < 1 && Math.floor(t * 1.5) % 5 === 0) c = T5.gold;
    }
    if (t === 0) c = T5.kante;
    return c;
  },
  deko(G) {
    const banner = (bx, bw) => {
      const ende = Math.max(20, G.hy - 24), cx = bx + (bw - 1) / 2;
      for (let y = 6; y <= ende; y++) for (let x = bx; x < bx + bw; x++) {
        const k = ende - y;
        if (k < 4 && Math.abs(x - cx) < 4 - k) continue;     // Schwalbenschwanz
        let c = T5.rot;
        if (x === bx) c = T5.rotD; else if (x === bx + bw - 1) c = T5.rotD;
        else if (x === bx + 1 || x === bx + bw - 2) c = T5.gold;
        else if (x === bx + 2) c = T5.rotH;
        if (y === 8 || (k < 6 && k >= 4)) c = x === bx || x === bx + bw - 1 ? T5.goldD : T5.gold;
        G.set(x, y, c);
      }
      // Stange mit Knäufen
      G.rect(bx - 2, 5, bw + 4, 1, T5.goldD); G.rect(bx - 2, 4, bw + 4, 1, T5.gold);
      G.set(bx - 3, 4, T5.goldH); G.set(bx - 3, 5, T5.goldD); G.set(bx + bw + 2, 4, T5.goldH); G.set(bx + bw + 2, 5, T5.goldD);
      // Krone
      const krone = ['A..A..A', 'AA.A.AA', 'AAAAAAA', 'OOOOOOO'];
      const kx = Math.round(cx) - 3, ky = 13;
      krone.forEach((z, j) => [...z].forEach((ch, i) => { if (ch !== '.') G.set(kx + i, ky + j, ch === 'A' ? (i % 3 === 0 && j === 0 ? T5.goldH : T5.gold) : T5.goldD); }));
      G.set(kx + 3, ky + 2, T5.rotH);
    };
    const bw = 11;
    banner(G.a + 3, bw);
    banner(G.b - 2 - bw, bw);
    // Wandleuchter auf den Säulen
    [[Math.round(G.a / 2), true], [Math.round(G.b + 1 + G.a / 2), false]].forEach(([x]) => {
      const y = Math.round(G.hy * 0.42);
      G.rect(x - 1, y, 3, 2, T5.goldD); G.set(x, y + 2, T5.goldD); G.rect(x - 1, y - 1, 3, 1, T5.gold);
      G.set(x, y - 2, IP.F); G.set(x, y - 3, IP.A); G.set(x, y - 4, IP.Y); G.set(x - 1, y - 2, IP.A); G.set(x + 1, y - 2, IP.A);
      G.schein(x, y - 3, 8, IP.Y, 0.35);
    });
  },
};

// ── 6 · Baumhaus: Bretter, rundes Fenster ins Grüne, Lichterkette, Laterne ──
const BH = _pal({
  holz: '#E3BC92', holzFuge: '#C59669', holzH: '#EECBA4', holzD: '#D3A77B', ast: '#A8774F',
  seite: '#D2A779', seiteFuge: '#B88C60', seiteH: '#DDB58A',
  boden: '#D9AF84', bodenFuge: '#BB8E62', bodenHell: '#E6C29C', kante: '#9E7550',
  himmel: ['#D6F0FB', '#C3E7F8', '#B1DEF5'], blatt: ['#B9E39E', '#8FCB7E', '#6BAF67', '#4F9258'],
  kabel: '#7A6152', topf: '#E3967A', topfD: '#C47960', topfH: '#F0B49C',
  birne: ['#F7A1B5', '#FFD66B', '#9EE6F0', '#B7E3B0', '#C9B3F0'],
});
const BAUMHAUS = {
  init(G) {
    const r = Math.max(7, Math.min(10, Math.round(G.w * 0.075)));
    G.fenster = { r, cx: Math.round(G.a + r + 3), cy: Math.round(G.hy * 0.42) };
  },
  bretter(x, y, P, w) {
    const r = y % 6, p = Math.floor(y / 6);
    if (r === 5) return P.fuge;
    const off = Math.floor(_hash(p, 0) * 40);
    if ((x + off) % 31 === 0) return P.fuge;
    if (r === 0) return P.hell;
    if ((r === 2 || r === 3) && _hash(Math.floor((x + off) / 3) + p * 97, r) < 0.12) return P.dunkel;
    if (_hash(x, y) < 0.008) return P.dunkel;
    return P.grund;
  },
  seite(x, y, G) {
    const ecke = x === G.a - 1 || x === G.b + 1;
    return ecke ? BH.kante : BAUMHAUS.bretter(x, y, { fuge: BH.seiteFuge, hell: BH.seiteH, dunkel: BH.seiteFuge, grund: BH.seite });
  },
  wand(x, y, G) {
    const f = G.fenster, d = Math.hypot(x - f.cx, y - f.cy);
    if (d < f.r - 1) {
      // Blick nach draußen: Himmel, Blätterdach, ein Ast.
      let c = _stufe(BH.himmel, (y - f.cy + f.r) / (2 * f.r), x, y);
      const n = _hash(Math.floor(x / 2) * 3, Math.floor(y / 2) * 5) + (f.cy - y) / (f.r * 2.2);
      if (n > 0.85) c = BH.blatt[1 + Math.floor(_hash(x, y) * 3)];
      if (Math.abs((y - f.cy) - (x - f.cx) * 0.4 - 3) < 1 && x > f.cx - 2) c = BH.ast;
      if (x === Math.round(f.cx) || y === Math.round(f.cy)) c = BH.ast;
      return c;
    }
    if (d < f.r + 1) return d < f.r ? BH.ast : BH.holzD;
    if (y >= G.hy - 3) return y === G.hy - 3 ? BH.holzH : BH.holzFuge;
    return BAUMHAUS.bretter(x, y, { fuge: BH.holzFuge, hell: BH.holzH, dunkel: BH.holzD, grund: BH.holz });
  },
  boden: (x, t, y) => _dielen(x, t, y, BH),
  deko(G) {
    // Ranken von der Decke.
    for (let x = 0, n = 0; x < G.w; n++) {
      const mitte = Math.abs(x - G.mx) < 22;
      const lang = mitte ? 2 + Math.floor(_hash(n, 4) * 3) : 4 + Math.floor(_hash(n, 4) * 12);
      for (let k = 0; k < lang; k++) {
        const xx = x + (k % 4 === 2 ? 1 : 0);
        G.set(xx, k, BH.blatt[2 + (k % 2)]);
        if (k % 3 === 1) { G.set(xx - 1, k, BH.blatt[1]); G.set(xx + 1, k + 1, BH.blatt[0]); }
      }
      x += 3 + Math.floor(_hash(n, 5) * 4);
    }
    // Lichterkette quer über die Wand.
    const y0 = 4, durch = 7;
    for (let x = 0; x < G.w; x++) {
      const y = Math.round(y0 + durch * (1 - ((x - G.mx) / (G.w / 2)) ** 2));
      G.set(x, y, BH.kabel);
      if (x % 7 === 3) {
        const c = BH.birne[Math.floor(x / 7) % BH.birne.length];
        G.schein(x, y + 2, 4, c, 0.4);
        G.set(x, y + 1, BH.kabel); G.rect(x, y + 2, 1, 2, c); G.set(x + 1, y + 2, c); G.set(x, y + 2, _mix(c, IP.W, 0.6));
      }
    }
    // Laterne an der rechten Seitenwand.
    const lx = Math.round(G.b + Math.max(3, G.a / 2)), ly = Math.round(G.hy * 0.3);
    for (let y = 0; y < ly; y++) if (y > 10) G.set(lx, y, BH.kabel);
    G.schein(lx, ly + 5, 11, IP.Y, 0.45);
    G.rect(lx - 2, ly, 5, 1, BH.ast); G.rect(lx - 3, ly + 1, 7, 1, BH.ast);
    for (let y = ly + 2; y < ly + 9; y++) for (let x = lx - 2; x <= lx + 2; x++) {
      const rand = x === lx - 2 || x === lx + 2;
      G.set(x, y, rand ? BH.ast : y < ly + 4 ? IP.W : y < ly + 7 ? IP.Y : IP.A);
    }
    G.set(lx, ly + 5, IP.F); G.set(lx, ly + 4, IP.A);
    G.rect(lx - 3, ly + 9, 7, 1, BH.ast);
    // Topfpflanze in der linken Ecke.
    const tx = Math.round(G.a - 2), ty = G.hy + 8;
    for (let k = 0; k < 6; k++) { const halb = 3 + (k > 4 ? 0 : Math.floor(k / 3)); for (let d = -halb; d <= halb; d++) G.set(tx + d, ty - k, d === -halb ? BH.topfH : d === halb ? BH.topfD : k === 5 ? BH.topfH : BH.topf); }
    G.rect(tx - 5, ty - 6, 11, 1, BH.topfD);
    [[-5, 9, -1], [0, 13, 0], [4, 10, 1], [-2, 11, -0.4], [2, 12, 0.5], [6, 7, 1.2], [-7, 6, -1.3]].forEach(([dx, len, s]) => {
      for (let k = 0; k < len; k++) {
        const x = tx + dx * k / len * 1.1 + s * (k / len) ** 2 * 3, y = ty - 7 - k;
        G.set(x, y, BH.blatt[k > len - 3 ? 0 : 1 + (k % 2)]);
        if (k > 2 && k % 3 === 0) G.set(x + (s < 0 ? -1 : 1), y, BH.blatt[2]);
      }
    });
  },
};

// ── 7 · Wolkenschloss: Himmel mit Regenbogen, Marmorsäulen, Wolkenboden ─────
const W7 = _pal({
  himmel: ['#A6D4F5', '#B3DBF7', '#C2E3F9', '#D2EBFB', '#E3F3FD', '#F1F9FE'],
  wolke: '#FFFFFF', wolkeS: '#E1EEF9', wolkeS2: '#C9DEF1', wolkeK: '#B5CDE6',
  bogen: ['#F7A8A8', '#F9C993', '#FBE592', '#B9E5A6', '#A9D2F3', '#CBB6F1'],
  saeule: '#FBF8FF', saeuleS: '#E8E1F5', saeuleK: '#D2C8E8', kante: '#B9AED6',
});
const WOLKEN = {
  init(G) {
    const k = [];
    for (let x = -4, n = 0; x < G.w + 6; n++) { k.push([x, G.hy - 1 - _hash(n, 1) * 3, 4 + _hash(n, 2) * 5]); x += 5 + Math.floor(_hash(n, 3) * 4); }
    const wolke = (cx, cy, s) => [[cx, cy, 5 * s], [cx - 6 * s, cy + 2, 4 * s], [cx + 6 * s, cy + 2, 3.5 * s], [cx + 2 * s, cy - 3 * s, 4 * s]];
    G.wolkeWand = _wolkenMaske([...k,
      ...wolke(G.a + 9, Math.round(G.hy * 0.3), 1), ...wolke(G.b - 8, Math.round(G.hy * 0.5), 0.8), ...wolke(G.mx + 4, Math.round(G.hy * 0.12), 0.7)]);
  },
  seite(x, y, G, links) {
    const ecke = x === G.a - 1 || x === G.b + 1;
    if (ecke) return W7.kante;
    const fussY = links ? G.linksBoden(x) : G.rechtsBoden(x);
    if (y < 4) return y === 3 ? _rgb('#C9922C') : _rgb('#F2C45C');
    if (y === 4) return W7.saeuleK;
    if (y > fussY - 3) return W7.saeuleK;
    const r = links ? G.a - 1 - x : x - G.b - 1;
    return r % 4 === 1 ? W7.saeuleS : r % 4 === 2 ? W7.saeuleK : W7.saeule;
  },
  wand(x, y, G) {
    let c = _stufe(W7.himmel, y / G.hy, x, y);
    const d = Math.hypot(x - G.mx, (y - G.hy - 4) * 1.05), R = G.w * 0.44;
    if (d <= R && d > R - 12) c = W7.bogen[Math.min(5, Math.floor((R - d) / 2))];
    const u = G.wolkeWand(x, y);
    if (u !== null) c = u > 0.55 ? W7.wolkeS2 : u > 0.2 ? W7.wolkeS : W7.wolke;
    return c;
  },
  boden(x, t, y, G) {
    // Wolkenboden: Bäusche, die zum Betrachter hin größer werden.
    const gw = 7 + t * 0.5, gh = 3 + t * 0.3;
    const reihe = Math.floor(t / gh), off = (reihe % 2) * gw / 2;
    const cx = Math.floor((x + off) / gw), fx = ((x + off) % gw) / gw - 0.5, fy = (t % gh) / gh - 0.5;
    const d = Math.hypot(fx * 1.1, fy) + _hash(cx, reihe) * 0.15;
    let c = d < 0.32 ? (fy < 0 ? W7.wolke : W7.wolkeS) : d < 0.48 ? W7.wolkeS : W7.wolkeS2;
    if (t === 0) c = W7.wolkeS2;
    return c;
  },
  deko(G) {
    [[0.22, 0.2, 'W'], [0.78, 0.15, 'Y'], [0.12, 0.62, 'Y'], [0.9, 0.36, 'W'], [0.66, 0.06, 'W']].forEach(([fx, fy, k]) => G.stern(Math.round(G.w * fx), Math.round(G.hy * fy), IP.A, IP[k]));
    // Wolkenrand vor der Wandkante, damit der Boden in den Himmel übergeht.
    for (let x = 0, n = 0; x < G.w; n++) {
      const r = 3 + _hash(n, 9) * 3;
      for (let y = -r; y <= 0; y++) for (let dx = -r; dx <= r; dx++) if (Math.hypot(dx, y * 1.3) < r) G.set(x + dx, G.hy + 1 + y, y < -r * 0.5 ? W7.wolke : W7.wolkeS);
      x += 4 + Math.floor(_hash(n, 8) * 4);
    }
  },
};

export const RAEUME = [
  { name: 'Steinsaal', t: STEINSAAL },
  { name: 'Schmiede', t: SCHMIEDE },
  { name: 'Bibliothek', t: BIBLIOTHEK },
  { name: 'Sternwarte', t: STERNWARTE },
  { name: 'Kristallhöhle', t: HOEHLE },
  { name: 'Thronsaal', t: THRON },
  { name: 'Baumhaus', t: BAUMHAUS },
  { name: 'Wolkenschloss', t: WOLKEN },
];
export const RAUM_NAMEN = RAEUME.map((r) => r.name);
const _thema = (i) => RAEUME[Number.isInteger(i) && i >= 0 && i < RAEUME.length ? i : 0].t;

// Raum als Canvas (w × h logische Pixel), fuss = Abstand der Füße vom unteren Rand.
function _zeichnen(w, h, fuss, thema) {
  const T = _thema(thema);
  const G = _leinwand(w, h, fuss);
  if (T.init) T.init(G);
  _grund(G, T);
  if (T.deko) T.deko(G);
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  cv.getContext('2d').putImageData(new ImageData(G.px, w, h), 0, 0);
  return cv;
}
const _vergroessert = (cv, s, x = 0, y = 0, w = cv.width, h = cv.height) => {
  const out = document.createElement('canvas');
  out.width = w * s; out.height = h * s;
  const g = out.getContext('2d');
  g.imageSmoothingEnabled = false;
  g.drawImage(cv, x, y, w, h, 0, 0, w * s, h * s);
  return out.toDataURL('image/png');
};

const _bilder = new Map();
const _merk = (k, f) => { if (!_bilder.has(k)) _bilder.set(k, f()); return _bilder.get(k); };

/**
 * Raum in eine Bühne setzen (als erstes Kind, hinter allem). el = Bühnen-Element
 * (position:relative, overflow:hidden), fuss = Abstand der Füße vom unteren Rand in
 * CSS-Pixeln, s = Maßstab der Figur, thema = avatar.raum. Ohne thema bleibt der
 * zuletzt gesetzte Raum. Passt sich an, wenn sich die Bühne in der Größe ändert.
 */
export function raumMalen(el, { fuss = 0, s = 3, thema } = {}) {
  if (!el) return;
  el._raum = { fuss, s, thema: thema !== undefined ? thema : (el._raum ? el._raum.thema : 0) };
  const malen = () => {
    const o = el._raum;
    const W = el.clientWidth, H = el.clientHeight;
    if (!W || !H) return;
    const w = Math.ceil(W / o.s), h = Math.ceil(H / o.s), f = Math.round(o.fuss / o.s);
    const k = `${o.thema}:${w}x${h}:${f}`;
    const src = _merk(k, () => _zeichnen(w, h, f, o.thema).toDataURL('image/png'));
    let img = el.querySelector(':scope > .p-raum');
    if (!img) { img = document.createElement('img'); img.className = 'p-raum'; img.alt = ''; img.draggable = false; el.prepend(img); }
    if (img.dataset.k !== k) { img.dataset.k = k; img.src = src; }
    img.style.width = w * o.s + 'px';
    img.style.height = h * o.s + 'px';
  };
  malen();
  if (!_beobachtet.has(el) && window.ResizeObserver) {
    _beobachtet.add(el);
    new ResizeObserver(malen).observe(el);
  }
}
const _beobachtet = new WeakSet();

/** Kachel für die Raum-Auswahl im Editor (ohne Figur), 2× vergrößert. */
export function raumKachelURL(thema) {
  return _merk(`k:${thema}`, () => _vergroessert(_zeichnen(44, 46, 3, thema), 2));
}

/**
 * Raum hinter dem Brustbild (Profilbild): der Ausschnitt, der auf der Bühne hinter
 * Kopf und Schultern liegt. cw × ch = Fläche in logischen Pixeln, unten bündig mit
 * dem Brustbild, waagerecht mittig.
 */
export function raumBuesteURL(thema, cw, ch, s) {
  return _merk(`b:${thema}:${cw}x${ch}:${s}`, () => {
    const w = 128, h = 106, fuss = 9;
    const cv = _zeichnen(w, h, fuss, thema);
    const unten = h - fuss - HERO_H + 6 + BUST_H;     // Unterkante des Brustbilds (BUST_Y = 6)
    const x = Math.round(w / 2 - cw / 2), y = Math.max(0, unten - ch);
    return _vergroessert(cv, s, x, y, cw, Math.min(ch, h - y));
  });
}
