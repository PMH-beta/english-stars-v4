// src/modules/screen-shell.js
import { inStoreApp } from './config.js';
// Grundton eines Screens setzen — Pastell-Redesign.
//
// Die Spezifikation erlaubt pro Screen genau EINEN Grundton. Er steckt in der
// Klasse .p-ton-<name>, die --p-ton setzt; Screen-Hintergrund, aktiver Tab und
// Akzent-Button lesen daraus (siehe style.css, Abschnitt Bausteine).
//
// Drei Dinge müssen dabei zusammen passieren, darum diese Funktion statt einem
// classList-Wechsel an jeder Stelle:
//   1. <body> bekommt den Ton, damit die Farbe den ganzen Bildschirm füllt —
//      der Body-Hintergrund färbt die Canvas-Fläche und damit auch die Bereiche
//      hinter Notch und Home-Leiste.
//   2. Der Screen selbst bekommt ihn, damit Tabs und Akzent-Buttons darin
//      denselben Ton erben.
//   3. <meta name="theme-color"> wird nachgezogen. Das ist der Hebel, mit dem
//      Android die Statusleiste und iOS ab 15 den Bereich um Uhrzeit und Akku
//      einfärbt — sonst bliebe oben ein fremdfarbener Streifen stehen.
//
// Seit 09.10.2026 (Wunsch des Nutzers) folgt die Statusleiste dem, was oben
// wirklich zu sehen ist: dem berechneten Hintergrund — mitten in der 0,25-s-
// Blende also dem Zwischenwert, die Leiste blendet mit — und darüber festen
// Ebenen wie dem abgedunkelten Grund eines Dialogs oder dem Kampf. Nach jeder
// Änderung im DOM wird ein paar Bilder lang nachgeführt (_nachfuehren).
// 18.12.2026 erst hart, am selben Tag wieder mit Verlauf (Nutzer: „der Header, der ändert
// sich schneller … dass du den Input-Lag damit einbaust und dann funktioniert es ja
// vielleicht auch mit diesem Verlauf“): Der Grundton blendet 0,25 s, Bild für Bild selbst
// gesetzt (_blende), die Leiste läuft im selben Takt ein Bild dahinter mit (_leisteFaerben),
// und ein neuer Ton blendet erst, wenn die Seite ruhig zeichnet (_ruhig).

export const GRUNDTOENE = ['lila', 'mint', 'amber', 'rosa', 'blau', 'pfirsich'];

const _rgba = (s) => {
  const m = (String(s).match(/[\d.]+/g) || []).map(Number);
  return [m[0] || 0, m[1] || 0, m[2] || 0, m.length > 3 ? m[3] : (m.length ? 1 : 0)];
};
function _deckkraft(el) {
  let o = 1;
  for (let e = el; e && e.nodeType === 1; e = e.parentElement) o *= parseFloat(getComputedStyle(e).opacity) || 0;
  return o;
}
// Der Kampfplatz ist ein Bild ohne Zeiger (pointer-events:none) — elementsFromPoint
// liefert ihn nicht. Seine Farbe am oberen Rand wird direkt gelesen: Mittel eines
// Streifens von 32 × 8 Bildpunkten (ein einzelner Punkt träfe leicht eine Fuge),
// je Stelle gemerkt — das Bild ändert sich nicht.
const _bildPunkte = new Map();
let _leinwand = null;
function _bildFarbe(img, x, y) {
  const r = img.getBoundingClientRect();
  // Kampfplatz noch nicht geladen: nachmessen, sobald er da ist.
  if (!img.complete) { img.addEventListener('load', _nachfuehren, { once: true }); return null; }
  if (!img.naturalWidth || x < r.left || x >= r.right || y < r.top || y >= r.bottom) return null;
  const W = 32, H = 8;
  const sx = Math.max(0, Math.min(img.naturalWidth - W, Math.floor((x - r.left) / r.width * img.naturalWidth) - W / 2));
  const sy = Math.max(0, Math.min(img.naturalHeight - H, Math.floor((y - r.top) / r.height * img.naturalHeight)));
  const k = img.src + '|' + sx + '|' + sy;
  if (!_bildPunkte.has(k)) {
    try {
      _leinwand = _leinwand || Object.assign(document.createElement('canvas'), { width: W, height: H });
      const ctx = _leinwand.getContext('2d', { willReadFrequently: true });
      ctx.clearRect(0, 0, W, H);
      ctx.drawImage(img, sx, sy, W, H, 0, 0, W, H);
      const d = ctx.getImageData(0, 0, W, H).data;
      const s = [0, 0, 0, 0];
      for (let i = 0; i < d.length; i += 4) { s[0] += d[i] * d[i + 3]; s[1] += d[i + 1] * d[i + 3]; s[2] += d[i + 2] * d[i + 3]; s[3] += d[i + 3]; }
      _bildPunkte.set(k, s[3] ? [s[0] / s[3], s[1] / s[3], s[2] / s[3], s[3] / (255 * W * H)] : null);
    } catch (e) { _bildPunkte.set(k, null); }
  }
  return _bildPunkte.get(k);
}
// Farbe am oberen Rand: Grundton des Body, darüber der Screen (er kann beim
// Screen-Wechsel einen Moment anders sein als der Body), darüber jede feste Ebene,
// die oben in der Mitte liegt, mit ihrer Deckkraft gemischt (von unten nach oben) —
// beim Kampf samt Kampfplatz.
// Im Handy-Browser (Android, App nicht installiert) steht oben Chromes Adresszeile —
// theme-color färbt dort nur die Leiste UNTEN. Im Kampf wird deshalb am unteren Rand
// gemessen, die Leiste passt dann zum Boden der Kampfarena (Wunsch des Nutzers
// 15.10.2026). Sonst und in der installierten App wie bisher oben.
const _handyBrowser = !inStoreApp() && /Android/i.test(navigator.userAgent) && !!window.matchMedia?.('(display-mode: browser)').matches;
function _obenFarbe() {
  const x = window.innerWidth / 2;
  const y = _handyBrowser && document.getElementById('cf-overlay') ? window.innerHeight - 2 : 1;
  let [r, g, b] = _rgba(getComputedStyle(document.body).backgroundColor);
  const misch = ([er, eg, eb], a) => { r += (er - r) * a; g += (eg - g) * a; b += (eb - b) * a; };
  const stapel = document.elementsFromPoint(x, y);
  const screen = stapel.find((e) => e.classList.contains('p-screen'));
  if (screen) { const f = _rgba(getComputedStyle(screen).backgroundColor); if (f[3] > 0) misch(f, f[3]); }
  const ebenen = stapel.filter((e) => getComputedStyle(e).position === 'fixed').reverse();
  for (const e of ebenen) {
    const f = _rgba(getComputedStyle(e).backgroundColor);
    const a = f[3] * _deckkraft(e);
    if (a > 0) misch(f, a);
    const kulisse = e.querySelector('.cf-kulisse');
    const p = kulisse && _bildFarbe(kulisse, x, y);
    if (p) misch(p, p[3]);
  }
  return '#' + [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
}
const _hex = ([r, g, b]) => '#' + [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
// Farbe des Screens (er liegt oben über dem body), sonst des body.
const _tonFarbe = (el) => {
  const f = el && el.isConnected ? _rgba(getComputedStyle(el).backgroundColor) : null;
  return _hex(f && f[3] > 0 ? f : _rgba(getComputedStyle(document.body).backgroundColor));
};

// ── Verlauf des Grundtons, Bild für Bild selbst gesetzt (18.12.2026 abends) ──
// Ein CSS-Farbverlauf läuft in Chrome an der Seite vorbei (Compositor): Im Test lief er
// gleichmäßig weiter, während das Programm 0,5 s stand. Die Leiste kann aber nur das
// Programm setzen — hakte es, stand die Leiste, und die Farbe darunter lief weiter
// (Handy-Aufnahme 17:25: bis drei Videobilder). Darum setzt der Verlauf die Farbe selbst,
// im selben Bild wie die Leiste: Hakt es, warten beide. body, Screen und der Reiter-
// Schieber des Menüs bekommen dieselbe Farbe (style.css: dort kein Farb-Übergang mehr).
const BLENDE_MS = 250;
// CSS „ease“ = cubic-bezier(.25, .1, .25, 1)
function _ease(p) {
  const bz = (t, a, b) => 3 * (1 - t) * (1 - t) * t * a + 3 * (1 - t) * t * t * b + t * t * t;
  let lo = 0, hi = 1, t = p;
  for (let i = 0; i < 18; i++) { t = (lo + hi) / 2; if (bz(t, 0.25, 0.25) < p) lo = t; else hi = t; }
  return bz(t, 0.1, 1);
}
// { ziele, von: [Farbe je Ziel], nach, los, start, dauer, vorab, fertig }
let _blende = null;
const _faerben = (ziele, farbe) => ziele.forEach((z) => { z.style.backgroundColor = farbe; });
const _mischen = (a, b, e) => _hex(a.map((v, i) => v + (b[i] - v) * e));
// Laufende Blende abbrechen (ein neuer Ton kommt): wer auf sie wartet (Knopf), darf los.
function _blendeAus() { const b = _blende; _blende = null; b?.fertig?.(); }
function _blendeSchritt(t) {
  const b = _blende;
  if (!b || !b.los) return;
  if (!b.start) b.start = t;
  const p = Math.min(1, (t - b.start) / b.dauer);
  if (p >= 1) {
    // Vorab-Farbe bleibt stehen, bis der neue Screen seinen Ton setzt; sonst gilt jetzt die Klasse.
    _faerben(b.ziele, b.vorab ? _hex(b.nach) : '');
    _blende = null;
    if (b.fertig) requestAnimationFrame(() => requestAnimationFrame(b.fertig));   // Leiste ist nach
    return;
  }
  const e = _ease(p);
  b.ziele.forEach((z, i) => { z.style.backgroundColor = _mischen(b.von[i], b.nach, e); });
}
const _tonWert = (ton) => {
  const s = getComputedStyle(document.documentElement).getPropertyValue('--p-' + ton).trim();
  const h = s.replace('#', '');
  if (/^[0-9a-f]{6}$/i.test(h)) return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
  if (/^[0-9a-f]{3}$/i.test(h)) return [0, 1, 2].map((i) => parseInt(h[i] + h[i], 16));
  return _rgba(s);
};
const _reduziert = () => document.hidden || !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

// ── Farbe im Knopfdruck (18.12.2026 spät, Nutzer: „wenn man am Anfang hakt, weil … er muss
// den ganzen Content laden, dann passt es nicht zusammen … Wahrscheinlich der Hintergrund
// zuerst kurz die Farbe und dann erst der andere Teil“; Auswahl „Farbe im Knopfdruck“) ──
// Ein Knopf, der Screen oder Reiter wechselt, ist nach dem Antippen noch ~0,2 s eingedrückt,
// bevor er auslöst (main.js). In der Zeit blendet der Grundton schon zur neuen Farbe (Seite,
// Screen und Reiter-Schieber) — die Seite zeichnet da nur Farbe, Leiste und Seite bleiben im
// Takt. Erst wenn die Farbe steht, löst der Knopf aus und der Inhalt wird gebaut; die schweren
// Bilder ändern die Farbe nicht mehr.
// Gibt ein Versprechen zurück, das erfüllt ist, wenn Seite und Leiste die Farbe haben.
const VORAB_MIN_MS = 150;
let _vorab = null;   // { ziele, fertig } — bis setGrundton kommt
export function tonVorab(ton, el, dauerMs = 0) {
  const body = document.body;
  if (!GRUNDTOENE.includes(ton) || !body.classList.contains('p-app')) return null;
  const nach = _tonWert(ton);
  const jetzt = _rgba(getComputedStyle(body).backgroundColor);
  if (_hex(jetzt) === _hex(nach)) return null;
  const screen = el?.classList.contains('p-screen') ? el : null;
  const ziele = [body, screen, screen?.querySelector('.p-tabs-schieber')].filter(Boolean);
  if (_blende) { _faerben(_blende.ziele.filter((z) => !ziele.includes(z)), ''); _blendeAus(); }
  const von = ziele.map((z) => _rgba(getComputedStyle(z).backgroundColor));
  const fertig = new Promise((r) => {
    if (_reduziert()) { _faerben(ziele, _hex(nach)); requestAnimationFrame(() => requestAnimationFrame(r)); return; }
    // Fertig, solange der Knopf noch unten ist: drei Bilder Luft (Start, Leiste dahinter, Bestätigung).
    _blende = { ziele, von, nach, los: true, start: 0, dauer: Math.max(dauerMs - 3 * _takt, VORAB_MIN_MS), vorab: true, fertig: r };
  });
  _vorab = { ziele, fertig };
  _nachfuehren(_ebeneOffen() ? null : { el: ziele[1] || body });
  return fertig;
}
// Kam nach der Vorab-Farbe doch kein neuer Ton (Knopf hat z. B. erst ein Fenster geöffnet)?
// Dann zurück zur Farbe, die zum Screen gehört. fertig: das Versprechen dieses Knopfdrucks —
// ein späterer Knopfdruck wird nicht zurückgedreht.
export function tonVorabEnde(fertig) {
  if (!_vorab || (fertig && _vorab.fertig !== fertig)) return;
  const { ziele } = _vorab;
  _vorab = null;
  if (_blende?.vorab) _blendeAus();
  const von = ziele.map((z) => _rgba(getComputedStyle(z).backgroundColor));
  _faerben(ziele, '');
  const nach = _rgba(getComputedStyle(document.body).backgroundColor);
  ziele.forEach((z, i) => { z.style.backgroundColor = _hex(von[i]); });
  _blende = { ziele, von, nach, los: true, start: 0, dauer: _reduziert() ? 1 : BLENDE_MS };
  _nachfuehren();
}

// nurTon: Es liegt nichts über dem Screen, nur der Grundton blendet — dann reicht je Bild
// die Farbe des Screens (billig), statt oben den ganzen Stapel zu messen (13.12.2026).
let _lauf = 0, _bis = 0, _farbe = '', _beob = null, _nurTon = null, _imBild = false;
function _nachfuehren(nurTon = null) {
  _bis = performance.now() + 400;   // Grundton-Verlauf 0,25 s, Kampf-Overlay und Dialoge
  _nurTon = nurTon && (!_lauf || _nurTon) ? nurTon : null;
  if (_lauf) return;
  const bild = (t) => {
    _blendeSchritt(t);
    if (document.body.classList.contains('p-app')) {
      const f = _nurTon ? _tonFarbe(_nurTon.el) : _obenFarbe();
      _imBild = true;
      if (f !== _farbe) { _farbe = f; _leisteFaerben(f); }
      _imBild = false;
    }
    _lauf = performance.now() < _bis || _blende ? requestAnimationFrame(bild) : 0;
    if (!_lauf) _nurTon = null;
  };
  _lauf = requestAnimationFrame(bild);
}

// Bildtakt des Geräts (60, 90, 120 Hz …): kürzester gemessener Abstand zweier Bilder.
let _takt = 1000 / 60;
// fn(t) erst, wenn die Seite wieder im Takt zeichnet: zwei Bilder hintereinander höchstens
// 2,5 Takte lang (ein einzelnes ausgelassenes Bild zählt noch als ruhig). Ein neuer Screen
// braucht für sein erstes Bild (und die Figur noch einige mehr) ein Vielfaches; begänne der
// Verlauf darin, zeigte die Leiste ihre Farbe, während die Seite noch zeichnet (Aufnahme
// 15.12.: 40–80 ms vorher). Spätestens nach maxMs.
function _ruhig(fn, maxMs = 250) {
  const t0 = performance.now();
  let vorher = 0, ruhig = 0;
  const bild = (t) => {
    if (vorher) {
      const dt = t - vorher;
      if (dt > 4) _takt = Math.min(_takt, dt);
      ruhig = dt <= _takt * 2.5 ? ruhig + 1 : 0;
    }
    vorher = t;
    if (ruhig >= 2 || t - t0 >= maxMs) fn(t); else requestAnimationFrame(bild);
  };
  requestAnimationFrame(bild);
}
// Nur was direkt am body hängt, kann die Farbe oben ändern: Screens, Dialoge,
// Overlays (und die Klassen des body). Vorher startete jede Klassenänderung
// irgendwo — jedes Drücken, jedes Neuzeichnen — 400 ms lang je Bild eine
// Farbmessung mitten in die Animationen (Ruckeln auf älteren iPhones, 13.10.2026).
const _amBody = (n) => n === document.body || n.parentNode === document.body;
function _beobachten() {
  if (_beob) return;
  _beob = new MutationObserver(_beiAenderung);
  _beob.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
}

const _beiAenderung = (liste) => { if (liste.some((m) => _amBody(m.target))) _nachfuehren(); };
// Liegt gerade etwas über dem Screen (Dialog, Kampf, Tour)? Nur dann muss die Farbe oben
// gemessen werden — ohne solche Ebene ist sie einfach der Grundton (13.12.2026: die
// Messung kostete bei jedem Reiterwechsel 0,4 s lang in jedem Bild Rechenzeit).
function _ebeneOffen() {
  for (const e of document.body.children) {
    if (e.classList.contains('p-screen')) continue;
    const s = getComputedStyle(e);
    if (s.position === 'fixed' && s.display !== 'none' && s.visibility !== 'hidden' && s.pointerEvents !== 'none' && e.id !== 'version-badge') return true;
  }
  return false;
}

function setThemeColor(hex) {
  if (!hex) return;
  let m = document.querySelector('meta[name="theme-color"]');
  if (!m) { m = document.createElement('meta'); m.name = 'theme-color'; document.head.appendChild(m); }
  m.setAttribute('content', hex);
}

// Die Leiste bekommt jede Farbe LEISTE_NACH_BILDER Bilder nach dem Bild, in dem die Seite
// sie zeichnet — gezählt in Bildern, nicht in ms, damit es bei 60, 90 und 120 Hz gleich
// passt. Handy-Aufnahmen 18.12.2026 (bugs/farbe-oben-2026-12-15/versatz.cjs): mit 70-ms-
// Timer 51–85 ms hinten (Timer werden beim Zeichnen hintangestellt, bis 240 ms), im selben
// Bild im Mittel 11 ms vorn — etwa ein Bild. Außerhalb eines Bildes gesetzt (Klick), zeigt
// die Seite die Farbe erst im nächsten Bild: dann eines mehr.
const LEISTE_NACH_BILDER = 1;
let _leisteKette = [];   // [{ hex, n }] — n = Bilder bis zum Setzen
function _leisteFaerben(hex) {
  const n = LEISTE_NACH_BILDER + (_imBild ? 0 : 1);
  if (document.hidden || (n <= 0 && !_leisteKette.length)) { _leisteKette = []; setThemeColor(hex); return; }
  _leisteKette.push({ hex, n });
  if (_leisteKette.length === 1) requestAnimationFrame(_leisteBild);
}
function _leisteBild() {
  let ab = -1;
  _leisteKette.forEach((e, i) => { if (--e.n <= 0) ab = i; });
  if (ab >= 0) { setThemeColor(_leisteKette[ab].hex); _leisteKette = _leisteKette.slice(ab + 1); }
  if (_leisteKette.length) requestAnimationFrame(_leisteBild);
}

// ton: einer aus GRUNDTOENE. el: das .p-screen-Element des Screens (optional).
export function setGrundton(ton, el) {
  if (!GRUNDTOENE.includes(ton)) { console.warn('[screen-shell] unbekannter Grundton "' + ton + '"'); return; }
  const body = document.body;
  // Farbe, die oben gerade steht — mitten in einem Verlauf dessen Zwischenwert, nach einer
  // Vorab-Farbe (Knopfdruck) schon die neue. Der Screen erscheint in ihr; der Reiter-Schieber
  // behält seine eigene und blendet beim Gleiten.
  const war = body.classList.contains('p-app');
  const oben = war ? _rgba(getComputedStyle(body).backgroundColor) : null;
  const schieber = el?.querySelector('.p-tabs-schieber');
  const ziele = [body, el, schieber].filter(Boolean);
  const von = war ? ziele.map((z) => (z === schieber ? _rgba(getComputedStyle(z).backgroundColor) : oben)) : null;
  if (_vorab) { _faerben(_vorab.ziele.filter((z) => !ziele.includes(z)), ''); _vorab = null; }
  if (_blende) { _faerben(_blende.ziele.filter((z) => !ziele.includes(z)), ''); _blendeAus(); }
  _faerben(ziele, '');
  for (const ziel of [body, el]) {
    if (!ziel) continue;
    GRUNDTOENE.forEach(t => ziel.classList.remove('p-ton-' + t));
    ziel.classList.add('p-ton-' + ton);
  }
  body.classList.add('p-app');
  const nach = _rgba(getComputedStyle(body).backgroundColor);
  // Neuer Ton: Der Screen erscheint in der bisherigen Farbe und blendet erst, wenn die Seite
  // ihn fertig gezeichnet hat und wieder im Takt läuft (_ruhig) — auch beim Reiterwechsel.
  // Bei „Bewegung reduzieren“ (oder App im Hintergrund) wechselt er dann hart.
  if (von && von.some((v) => _hex(v) !== _hex(nach))) {
    ziele.forEach((z, i) => { z.style.backgroundColor = _hex(von[i]); });
    const b = _blende = { ziele, von, nach, los: false, start: 0, dauer: BLENDE_MS };
    const hart = _reduziert();
    _ruhig((t) => {
      if (_blende !== b) return;   // inzwischen neu gesetzt: der spätere zählt
      if (hart) { _faerben(ziele, ''); _blende = null; } else { b.los = true; b.start = t; }
      _nachfuehren({ el });
    });
  }
  _beobachten();
  // Was vorher schon anstand (z. B. ein eben geschlossener Dialog), zählt weiter; die
  // Klassenwechsel von hier nicht.
  const eigene = (m) => m.type === 'attributes' && (m.target === body || m.target === el);
  const offen = _beob.takeRecords().filter((m) => !eigene(m));
  if (!offen.some((m) => _amBody(m.target)) && !_lauf && !_ebeneOffen()) {
    const f = _tonFarbe(el);
    if (f !== _farbe) { _farbe = f; _leisteFaerben(f); }
    _nachfuehren({ el });
    return;
  }
  const f = _obenFarbe();
  if (f !== _farbe) { _farbe = f; _leisteFaerben(f); }
  _nachfuehren();
}

// Zurück auf das alte Layout — für Screens, die noch nicht umgestellt sind.
export function clearGrundton() {
  if (_blende) { _faerben(_blende.ziele, ''); _blendeAus(); }
  if (_vorab) { _faerben(_vorab.ziele, ''); _vorab = null; }
  GRUNDTOENE.forEach(t => document.body.classList.remove('p-ton-' + t));
  document.body.classList.remove('p-app');
  _farbe = '';
  setThemeColor('#a86cdb');   // Theme-Color der Alt-Oberfläche
}
