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
import { feuerTeilchen } from './campaign-feuer.js';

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

// ── Countdown vor der ersten Aufgabe (Entscheidung 10.12.2026 „Kampf-Countdown“) ───
// Nach der Ansage „Kampf!“/„Boss!“ (und beim Fortsetzen eines Kampfes ohne Ansage)
// zählt es groß 3 – 2 – 1 – Los! mit Trommel. Erst danach erscheint die Aufgabe und
// läuft ihre Zeit; die Zeiten selbst bleiben gleich. „Bewegung reduzieren“: dieselben
// Zahlen und Pausen, nur ohne Bewegung (style.css).
const ZAEHL_MS = 650;
const LOS_MS = 420;

/**
 * Startet den Countdown nach `ab` ms. Gibt zurück, nach wie vielen ms (ab jetzt) die
 * erste Welle starten soll.
 */
export function kampfCountdown(ov, ab = 0) {
  if (!ov) return ab;
  ['3', '2', '1', 'Los!'].forEach((text, i) => {
    setTimeout(() => {
      if (!ov.isConnected) return;
      ov.querySelector('.cf-zaehler')?.remove();
      const el = document.createElement('div');
      el.className = 'cf-zaehler' + (i === 3 ? ' los' : '');
      el.setAttribute('aria-live', 'assertive');
      el.innerHTML = `<b>${text}</b>`;
      ov.appendChild(el);
      const t = tonJetzt();
      if (i < 3) trommel(t, 0.55 + i * 0.15);
      else { trommel(t, 1.15); plopp(t + 0.03, 4); }
      setTimeout(() => el.remove(), i < 3 ? ZAEHL_MS : LOS_MS + 380);
    }, ab + i * ZAEHL_MS);
  });
  return ab + 3 * ZAEHL_MS + LOS_MS;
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

// ── Wucht im Kampf (Entscheidung 10.12.2026 „Kampf-Spiele dynamisch“) ─────────────
// Gilt für alle Kampf-Spiele, nur Aussehen: Nahkämpfer springen zum Gegner, der
// Getroffene wird zurückgestoßen, die Kamera stößt kurz auf ihn zu (mit der Serie
// stärker), ab 3 gewonnenen Wellen in Folge glüht der Rand, der Boss bebt und wird
// bei halbem Leben sichtbar wütend, der letzte Schlag blitzt und sprüht Funken.
// Regeln, Schaden und Zeiten bleiben gleich. „Bewegung reduzieren“: nichts davon.
const FUNKEN = ['#F2A23C', '#FFD66B', '#FFFFFF'];
const _ov = () => document.getElementById('cf-overlay');
const _zoomVon = (ov) => (ov && ov.offsetWidth ? ov.getBoundingClientRect().width / ov.offsetWidth : 1);
// Klasse kurz setzen und danach wieder weg (sonst überdeckt sie die nächste Bewegung).
function _kurz(el, cls, ms) {
  _nochmal(el, cls);
  clearTimeout(el['_t' + cls]);
  el['_t' + cls] = setTimeout(() => el.classList.remove(cls), ms);
}
const _mitte = (el) => { const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; };

/** Angriff beginnt. Gibt eine Funktion zurück, die den Angreifer zurück auf seinen Platz holt. */
export function angriffSprung(wer, { fern = false } = {}) {
  if (_ruhig() || fern) return null;
  const held = document.getElementById('cf-hero'), feind = document.querySelector('.cf-feind-platz');
  if (!held || !feind) return null;
  const luecke = (feind.getBoundingClientRect().left - held.getBoundingClientRect().right) / _zoomVon(_ov());
  const vorHeld = wer === 'hero';
  const el = vorHeld ? held : feind;
  const weit = Math.round(Math.max(18, luecke * (vorHeld ? 0.75 : 0.6))) * (vorHeld ? 1 : -1);
  el.style.setProperty('--cf-weit', weit + 'px');
  el.classList.remove('cf-her');
  _nochmal(el, 'cf-hin');
  return () => {
    el.classList.remove('cf-hin');
    _kurz(el, 'cf-her', 340);
  };
}

// Kamera-Stoß: Kulisse und Bühne zoomen kurz auf den Getroffenen (gleicher Mittelpunkt).
function _stoss(ov, ziel, staerke) {
  const szene = ov.querySelector('.cf-scenery'), buehne = ov.querySelector('.cf-buehne');
  if (!szene || !buehne || !ziel || ov.classList.contains('cf-auftakt')) return;
  const z = _zoomVon(ov), p = _mitte(ziel);
  for (const e of [szene, buehne]) {
    const r = e.getBoundingClientRect();
    e.style.transformOrigin = `${Math.round((p.x - r.left) / z)}px ${Math.round((p.y - r.top) / z)}px`;
    e.style.setProperty('--cf-stoss', String(1 + 0.025 * staerke));
    _kurz(e, 'cf-stoss', 380);
  }
}
function _blitz(ov, art) {
  const d = document.createElement('div');
  d.className = 'cf-blitz ' + art;
  ov.appendChild(d);
  setTimeout(() => d.remove(), 560);
}

/** Treffer (im onHit des Angriffs): held = der Held hat getroffen; kill = letzter Schlag. */
export function trefferWucht({ held, serie = 0, kill = false }) {
  const ov = _ov();
  if (!ov || _ruhig()) return;
  const ziel = held ? ov.querySelector('.cf-feind-platz') : ov.querySelector('#cf-hero');
  if (!ziel) return;
  _kurz(ziel, 'cf-weg', 420);
  if (held) {
    _stoss(ov, ziel, kill ? 3.2 : serie >= 5 ? 2.2 : serie >= 3 ? 1.6 : 1);
    if (kill) {
      _blitz(ov, 'gold');
      const b = ov.querySelector('.cf-buehne');
      if (b) {
        const z = _zoomVon(ov), r = b.getBoundingClientRect(), p = _mitte(ziel);
        feuerTeilchen(b, (p.x - r.left) / z, (p.y - r.top) / z, { n: 28, farben: FUNKEN, weit: 130, hoch: 30, ms: 950, groessen: [4, 6, 8] });
      }
    }
  } else {
    _blitz(ov, 'rot');
    _stoss(ov, ziel, 1.2);
  }
}

/** Fehlgriff im Minispiel: roter Rand, schwächer als ein echter Treffer. */
export function fehlgriffWucht() {
  const ov = _ov();
  if (!ov || _ruhig()) return;
  _blitz(ov, 'rot leicht');
  const held = ov.querySelector('#cf-hero');
  if (held) _kurz(held, 'cf-weg', 420);
}

/** Serie der gewonnenen Wellen: Zähler über der Bühne, ab 3 glüht der Rand (stärker ab 5 und 7). */
export function serieAnzeige(serie) {
  const ov = _ov();
  const b = ov?.querySelector('.cf-buehne');
  if (!b) return;
  let chip = b.querySelector('.cf-serie');
  if (serie >= 2) {
    if (!chip) { chip = document.createElement('div'); chip.className = 'cf-serie'; b.appendChild(chip); }
    chip.innerHTML = `<b>${serie}er-Serie!</b>`;
    if (!_ruhig()) _nochmal(chip, 'pop');
  } else chip?.remove();
  ov.classList.toggle('cf-glut1', serie >= 3 && serie < 5);
  ov.classList.toggle('cf-glut2', serie >= 5 && serie < 7);
  ov.classList.toggle('cf-glut3', serie >= 7);
}

/** Boss: bebt immer; bei höchstens halbem Leben wird er wütend (einmal mit Ansage). */
export function bossZustand(anteil) {
  const ov = _ov();
  const platz = ov?.querySelector('.cf-feind-platz.boss');
  if (!platz) return;
  platz.classList.add('cf-bebt');
  const wuetend = anteil > 0 && anteil <= 0.5;
  if (!ov.dataset.bz) {   // erster Blick auf diesen Kampf: Zustand still übernehmen
    ov.dataset.bz = wuetend ? 'w' : 'n';
    platz.classList.toggle('wuetend', wuetend);
    return;
  }
  if (ov.dataset.bz !== 'n' || !wuetend) return;
  ov.dataset.bz = 'w';
  platz.classList.add('wuetend');
  if (_ruhig()) return;
  const a = document.createElement('div');
  a.className = 'cf-ansage cf-ansage--wut';
  a.innerHTML = '<div class="cf-ansage-titel boss">Wütend!</div>';
  ov.appendChild(a);
  setTimeout(() => a.remove(), 1500);
  const t = tonJetzt();
  trommel(t + 0.05, 1.2);
  trommel(t + 0.22, 1.35);
  _blitz(ov, 'rot');
  _stoss(ov, platz, 2.4);
}
