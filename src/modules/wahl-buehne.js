// src/modules/wahl-buehne.js
// Bühne für das Spiel „Vokabeln“ (Wählen) — Probe WS-1/2/3 (Wunsch des Nutzers
// 10.12.2026: „wie bei der Feuerprobe“, Fokus auf das Visuelle: wie alles aufploppt
// und sich aufbaut, schöne motivierende Töne, ohne krass abzulenken).
//
// - Oben statt des Balkens eine Kästchen-Leiste mit Krone am Ende (WS-3); jedes
//   Kästchen ist eine Frage der Runde, richtig = Gold mit Stern, falsch = Rosa.
// - Unten ein Fenster mit Nacht-Lagerfeuer (Kampfplatz „abend“), der eigenen Figur
//   und funkelnden Sternen (WS-1). Bei richtig fliegt ein Stern vom Knopf ins Feuer,
//   das aufflammt und Funken sprüht; bei falsch steigt Rauch auf.
// - Serie (WS-2): jeder Treffer in Folge klingt einen Ton höher (Töne der Feuerprobe),
//   der Serien-Zähler hüpft, ab 5 in Folge glüht der Rand der Fragekarte.
// - Aufbau: beim Start fährt die Kamera auf das Lager, Karte und Antworten ploppen
//   nacheinander auf, mit leisen, steigenden Tönen. Der Warte-Kasten entfällt, die
//   Rückmeldung kommt als Band.
// Regeln, Punkte und Ablauf bleiben unverändert (game.js). Nur im Spiel „Vokabeln“
// aus einer Sammlung — nicht im Probetest, Schnellmodus, Formen-Training.

import { arenaTag, campfireTag, CAMPFIRE_FRAMES, CAMPFIRE_FPS } from './world.js';
import { renderAvatarInto } from './avatar.js';
import { iconHTML } from './pixel-icons.js';
import { tonJetzt, trefferTon, pff, zielTon, plopp, fauch } from './feuer-ton.js';

const FUNKEN_FARBEN = ['#F2A23C', '#FFD66B', '#FFFFFF'];
const RAUCH_FARBEN = ['#8E8A99', '#B9B5C4', '#D9D6E0'];
const FLUG_MS = 520;

let _an = false;
let _timer = null;
let _kaesten = { n: 0, retry: false };
let _ersteFrage = true;

const _ruhig = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const _screen = () => document.getElementById('game-screen');
function _nochmal(el, cls) {
  if (!el) return;
  el.classList.remove(cls);
  void el.offsetWidth;
  el.classList.add(cls);
}

/** Läuft gerade ein Spiel mit Bühne? (game.js nimmt dann die Bühnen-Töne.) */
export function buehneAktiv() { return _an; }

function _passt() {
  return window.mode === 'vocab' && !window.isUV && !window.isExamMode && !window.isProbetest && !window.isSchnellModus;
}

/** Beim Start einer Runde (game.js _launchGame). */
export function buehneStart() {
  buehneAus();
  const scr = _screen();
  if (!scr || !_passt()) return;
  _an = true;
  _ersteFrage = true;
  _kaesten = { n: 0, retry: false };
  scr.classList.add('is-buehne');

  if (!scr.querySelector('.sp-kaesten')) {
    const k = document.createElement('div');
    k.className = 'sp-kaesten';
    scr.querySelector('.sp-runde')?.after(k);
  }
  let b = document.getElementById('sp-buehne');
  if (!b) {
    b = document.createElement('div');
    b.id = 'sp-buehne';
    b.className = 'sp-buehne';
    b.setAttribute('aria-hidden', 'true');
    document.getElementById('mode-progress')?.before(b);
  }
  const funkeln = [[14, 12, 0, 21], [70, 26, 5, 14], [46, 8, 9, 14], [86, 10, 13, 21], [28, 34, 3, 14]]
    .map(([x, y, d, s]) => `<canvas data-ui="sparkle" data-d="${d}" width="7" height="7" class="sp-funkeln" style="left:${x}%;top:${y}%;width:${s}px;height:${s}px"></canvas>`).join('');
  b.innerHTML = `<div class="cf-scenery sp-kamera">${arenaTag('abend')}</div>
    <div class="sp-nacht"></div>
    <div class="sp-himmel">${funkeln}</div>
    <div class="sp-lager sp-kamera">
      <div class="sp-held" id="sp-held"></div>
      <div class="sp-feuer" id="sp-feuer">${campfireTag(0, 2)}</div>
    </div>`;
  renderAvatarInto('sp-held', window.SD, { shadow: true, scale: 2 });
  let bild = 0;
  _timer = setInterval(() => {
    const f = document.getElementById('sp-feuer');
    if (!f || !_an || !f.offsetParent) { if (!f || !_an) buehneAus(); return; }
    bild = (bild + 1) % CAMPFIRE_FRAMES.length;
    f.innerHTML = campfireTag(bild, 2);
  }, 1000 / CAMPFIRE_FPS);
  if (!_ruhig()) {
    _nochmal(scr, 'sp-auftakt');
    setTimeout(() => scr.classList.remove('sp-auftakt'), 1400);
  }
}

/** Bühne abbauen (Rundenende, Menü). */
export function buehneAus() {
  clearInterval(_timer); _timer = null;
  _an = false;
  const scr = _screen();
  if (!scr) return;
  scr.classList.remove('is-buehne', 'sp-auftakt');
  document.getElementById('sp-buehne')?.replaceChildren();
  const k = scr.querySelector('.sp-kaesten'); if (k) k.innerHTML = '';
  document.getElementById('game-card')?.classList.remove('sp-gluehen');
  document.getElementById('sp-effekte')?.remove();
}

function _kaestenBauen(n, retry) {
  const k = _screen()?.querySelector('.sp-kaesten');
  if (!k) return;
  _kaesten = { n, retry };
  const mitIcon = n <= 12;
  k.classList.toggle('mit-icon', mitIcon);
  k.classList.remove('geschafft');
  k.innerHTML = Array.from({ length: n }, () => '<i></i>').join('')
    + `<span class="sp-krone">${iconHTML('crown', 28)}</span>`;
}

/** Nach dem Zeichnen jeder Frage (game.js showQuestion). */
export function buehneFrage(index, total, retry) {
  if (!_an) return;
  if (_kaesten.n !== total || _kaesten.retry !== retry) _kaestenBauen(total, retry);
  const boxen = _screen()?.querySelectorAll('.sp-kaesten > i') || [];
  boxen.forEach((b, i) => b.classList.toggle('jetzt', i === index));
  const karte = document.querySelector('#game-card .p-fragekarte');
  if (!karte || _ruhig()) return;
  // Karte und Antworten ploppen nacheinander auf; beim ersten Mal nach der Kamerafahrt.
  const verzug = _ersteFrage ? 0.55 : 0;
  karte.style.setProperty('--sp-verzug', verzug + 's');
  _nochmal(karte, 'sp-neu');
  const t0 = tonJetzt() + verzug;
  karte.querySelectorAll('.choice-btn').forEach((_, i) => plopp(t0 + 0.12 + i * 0.07, i));
  _ersteFrage = false;
}

function _effektLage() {
  let l = document.getElementById('sp-effekte');
  if (!l) {
    l = document.createElement('div');
    l.id = 'sp-effekte';
    l.className = 'sp-effekte';
    document.body.appendChild(l);
  }
  return l;
}

// Pixel-Teilchen (Quadrate, nie gedreht), die vom Punkt (x, y) wegfliegen — wie in
// der Feuerprobe (gleiche CSS-Klassen und Keyframes, campaign-feuer.js).
function _teilchen(x, y, { n, farben, weit, hoch = 0, ms = 550, groessen = [4, 6], art = 'fp-flug' }) {
  const lage = _effektLage();
  for (let k = 0; k < n; k++) {
    const p = document.createElement('i');
    p.className = 'fp-teilchen';
    const s = groessen[k % groessen.length];
    const w = Math.random() * Math.PI * 2;
    const r = weit * (0.45 + Math.random() * 0.55);
    p.style.cssText = `left:${Math.round(x - s / 2)}px;top:${Math.round(y - s / 2)}px;width:${s}px;height:${s}px;`
      + `background:${farben[k % farben.length]};--dx:${Math.round(Math.cos(w) * r)}px;--dy:${Math.round(Math.sin(w) * r - hoch)}px;`
      + `animation:${art} ${ms}ms ease-out both`;
    lage.appendChild(p);
    setTimeout(() => p.remove(), ms + 60);
  }
}

function _feuerPunkt() {
  const f = document.getElementById('sp-feuer');
  const r = f?.getBoundingClientRect();
  if (!r || !r.width) return null;
  return { x: r.left + r.width / 2, y: r.top + r.height * 0.45 };
}

/** Nach der Antwort (game.js checkMC, nachdem Serie und Punkte gezählt sind). */
export function buehneAntwort(ok, btn, index, serie) {
  if (!_an) return;
  const scr = _screen();
  const box = scr?.querySelectorAll('.sp-kaesten > i')[index];
  if (box) {
    box.classList.remove('jetzt');
    box.classList.add(ok ? 'ja' : 'nein');
    box.innerHTML = iconHTML(ok ? 'star' : 'close', 14);
  }
  const karte = document.getElementById('game-card');
  karte?.classList.toggle('sp-gluehen', ok && serie >= 5);
  if (ok) _nochmal(document.getElementById('streak-display'), 'sp-hupf');

  const ruhig = _ruhig();
  const feuer = _feuerPunkt();
  if (ok) {
    trefferTon(serie, serie >= 5);
    if (!ruhig && btn && feuer) {
      const r = btn.getBoundingClientRect();
      const x = r.left + r.width / 2, y = r.top + r.height / 2;
      _teilchen(x, y, { n: 8, farben: FUNKEN_FARBEN, weit: 40, groessen: [4, 6] });
      const s = document.createElement('div');
      s.className = 'fp-flugstern sp-flugstern';
      s.style.cssText = `left:${x}px;top:${y}px;--dx:${Math.round(feuer.x - x)}px;--dy:${Math.round(feuer.y - y)}px;`
        + `animation:sp-flug ${FLUG_MS}ms cubic-bezier(.45,0,.75,.6) both`;
      s.innerHTML = iconHTML('star', 28);
      _effektLage().appendChild(s);
      setTimeout(() => {
        s.remove();
        const f = document.getElementById('sp-feuer');
        if (!f) return;
        const p = _feuerPunkt() || feuer;
        fauch();
        _nochmal(f, 'auf');
        _teilchen(p.x, p.y - 10, { n: serie >= 5 ? 18 : 12, farben: FUNKEN_FARBEN, weit: serie >= 5 ? 64 : 46, hoch: 38, ms: 700, groessen: [4, 6, 8] });
      }, FLUG_MS);
    }
  } else {
    pff();
    if (!ruhig && feuer) {
      _teilchen(feuer.x, feuer.y - 6, { n: 8, farben: RAUCH_FARBEN, weit: 16, hoch: 46, ms: 800, groessen: [6, 8], art: 'fp-rauch' });
    }
  }
  // Letzte Frage der Runde beantwortet: die Krone jubelt (alles richtig = Kästchen glühen).
  if (box && index === _kaesten.n - 1) {
    const alle = [...scr.querySelectorAll('.sp-kaesten > i')];
    const k = scr.querySelector('.sp-kaesten');
    setTimeout(() => {
      if (!_an) return;
      if (alle.every((b) => b.classList.contains('ja'))) k?.classList.add('geschafft');
      _nochmal(scr.querySelector('.sp-krone'), 'jubel');
      zielTon();
    }, ok ? FLUG_MS + 120 : 300);
  }
}
