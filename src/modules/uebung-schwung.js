// src/modules/uebung-schwung.js
// Übungen mit Schwung (Entscheidung 10.12.2026 „Übungen mit Schwung“): Rechtschreibung,
// Aussprache, Formen (Schmiede + Trainingsplatz), Probetest und Schnellmodus laufen ab
// wie die Feuerprobe — ohne Lagerfeuer-Fenster; Aufbau und Aussehen der Screens bleiben
// (Nutzer: „Mir geht's eher so um die Animation, Interaktion, wie das halt so alles
// abläuft, Soundeffekte, dass es einfach motivierender ist“). Nur Bewegung und Töne:
// - Jede Frage: die Karte ploppt auf, danach Felder, Steine und Knöpfe nacheinander
//   mit leisen, steigenden Tönen.
// - Tippen federt (Antworten, Prüfen, Mikrofon, Weiter). Beim Sortieren ploppt jeder
//   Stein in sein Feld, jedes Feld eine Stufe höher (verrät nicht, ob es stimmt); ein
//   Buchstabe in der Lücke ploppt.
// - Richtig: Funken am Knopf bzw. Feld, ein Stern fliegt zu den Punkten, die aufhüpfen;
//   jeder Treffer in Folge klingt eine Stufe höher, ab 5 in Folge glüht die Karte.
// - Falsch: Rauch mit „pff“. Die Rückmeldung federt herein.
// - Weiter: die alte Frage geht kurz weg, dann ploppt die neue auf.
// Regeln, Punkte und Ablauf bleiben (game.js). „Bewegung reduzieren“: nur die Töne.
// Seit 10.12.2026 abends auch im Spiel „Vokabeln“ (Nutzer: kein Lagerfeuer mit Figur,
// keine Kästchen-Leiste mit Krone — „mir ging es eher so um die Interaktion, das
// Aufploppen, Animationen, wie es dann weitergeht“); die Bühne startet dort nicht mehr.

import { buehneAktiv } from './wahl-buehne.js';
import { iconHTML } from './pixel-icons.js';
import { tonJetzt, trefferTon, pff, plopp } from './feuer-ton.js';

const FUNKEN_FARBEN = ['#F2A23C', '#FFD66B', '#FFFFFF'];
const RAUCH_FARBEN = ['#8E8A99', '#B9B5C4', '#D9D6E0'];
const FLUG_MS = 520;
// Was beim Tippen federt.
const FEDERN = '.choice-btn, .submit-btn, .mic-btn, .next-btn, .sp-los, .sr-knopf, .speak-btn';

let _an = false;
let _druecker = false;
let _weiter = false;

const _ruhig = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const _screen = () => document.getElementById('game-screen');
function _nochmal(el, cls) {
  if (!el) return;
  el.classList.remove(cls);
  void el.offsetWidth;
  el.classList.add(cls);
}

/** Läuft gerade eine Übung mit Schwung? (game.js nimmt dann diese Töne statt der alten.) */
export function schwungAktiv() { return _an; }

/** Beim Start einer Runde (game.js _launchGame). */
export function schwungStart() {
  schwungAus();
  const scr = _screen();
  if (!scr || buehneAktiv()) return;
  _an = true;
  scr.classList.add('is-schwung');
  if (!_druecker) {
    _druecker = true;
    // Federn: gedrückt kurz kleiner, beim Loslassen schnellt es zurück. Eine der beiden
    // Klassen bleibt danach stehen, damit das Aufploppen nicht noch einmal anläuft.
    scr.addEventListener('pointerdown', (e) => {
      if (!_an || _ruhig()) return;
      const k = e.target.closest?.(FEDERN);
      if (!k || k.disabled || !scr.contains(k)) return;
      k.classList.remove('sw-feder');
      k.classList.add('sw-drueck');
      const los = () => {
        document.removeEventListener('pointerup', los);
        document.removeEventListener('pointercancel', los);
        k.classList.remove('sw-drueck');
        _nochmal(k, 'sw-feder');
      };
      document.addEventListener('pointerup', los);
      document.addEventListener('pointercancel', los);
    });
    // Ein Buchstabe in der Lücke ploppt.
    scr.addEventListener('input', (e) => {
      if (!_an || !e.target.classList?.contains('gap-eingabe') || !e.target.value) return;
      plopp(tonJetzt(), 2);
      if (!_ruhig()) _plopp(e.target);
    });
  }
}

/**
 * „Weiter“ (game.js nextQuestion): die alte Frage und die Rückmeldung gehen kurz weg,
 * dann ruft es `weiter` auf. Ein zweiter Aufruf in der Zwischenzeit zählt nicht.
 */
export function schwungWeiter(weiter) {
  if (_weiter) return;
  const scr = _screen();
  if (!_an || !scr || _ruhig()) { weiter(); return; }
  _weiter = true;
  scr.classList.add('sw-weiter');
  setTimeout(() => {
    _weiter = false;
    scr.classList.remove('sw-weiter');
    if (_an) weiter();
  }, 150);
}

/** Runde vorbei oder Menü. */
export function schwungAus() {
  _an = false;
  _weiter = false;
  _screen()?.classList.remove('is-schwung', 'sw-weiter');
  document.getElementById('game-card')?.classList.remove('sp-gluehen');
}

// Teile nacheinander aufploppen lassen; danach Klasse und Verzögerung wieder weg,
// damit spätere Bewegungen (Wackeln, Ploppen) nicht verzögert starten.
function _auf(els, ab, schritt) {
  if (!els.length) return;
  els.forEach((el, i) => {
    el.style.animationDelay = (ab + i * schritt).toFixed(3) + 's';
    el.classList.add('sw-auf');
  });
  setTimeout(() => els.forEach((el) => {
    el.classList.remove('sw-auf');
    el.style.animationDelay = '';
  }), (ab + els.length * schritt + 0.45) * 1000);
}

function _plopp(el) {
  if (!el) return;
  el.classList.remove('sw-auf');
  el.style.animationDelay = '';
  _nochmal(el, 'sw-plopp');
}

/** Nach dem Zeichnen jeder Frage und der Zwischenkarte „Jetzt nochmal“ (game.js showQuestion). */
export function schwungFrage() {
  if (!_an) return;
  const card = document.getElementById('game-card');
  if (!card) return;
  const ruhig = _ruhig();
  const t0 = tonJetzt();
  const nochmal = card.querySelector('.sp-nochmal');
  if (nochmal) {
    if (!ruhig) _auf([...nochmal.children], 0, 0.08);
    plopp(t0 + 0.05, 1);
    plopp(t0 + 0.37, 3);
    return;
  }
  const karte = card.querySelector('.p-fragekarte');
  if (!karte || ruhig) return;
  // Karte, Frage und Antwort-Knöpfe: gleiche Bewegung wie in der Wählen-Bühne (style.css).
  karte.style.setProperty('--sp-verzug', '0s');
  _nochmal(karte, 'sp-neu');
  karte.querySelectorAll('.choice-btn').forEach((_, i) => plopp(t0 + 0.12 + i * 0.07, i));
  // Übrige Teile der Reihe nach: Kopf der Formen, Buchstaben, Felder, Steine, Eingabe,
  // Mikrofon, Prüfen. Lange Wörter ploppen schneller, damit es nie lange dauert.
  const teile = [...karte.querySelectorAll('.uv-kopf, .gap-kachel, .order-slot, .order-tile, .type-input-wrap, .mic-rund-platz, .mic-label, .submit-btn')];
  const schritt = Math.min(0.07, 0.5 / Math.max(1, teile.length));
  _auf(teile, 0.12, schritt);
  // Töne nur für das, womit man etwas tut (höchstens 6, Stufe für Stufe höher).
  let n = 0;
  teile.forEach((el, i) => {
    if (n >= 6 || !el.matches('.order-tile, .gap-eingabe, .type-input-wrap, .mic-rund-platz')) return;
    plopp(t0 + 0.14 + i * schritt, n / 2);
    n++;
  });
}

/** Sortieren: ein Stein landet in Feld `feld` (Index) oder (null) wieder im Vorrat. */
export function schwungStein(stein, feld) {
  if (!_an || !stein) return;
  if (feld != null) plopp(tonJetzt(), Math.min(9, feld) / 2);
  if (!_ruhig()) _plopp(stein);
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

// Pixel-Teilchen wie in der Feuerprobe (gleiche Klassen und Keyframes, campaign-feuer.js).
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

const _mitte = (el) => {
  const r = el?.getBoundingClientRect();
  return r && r.width ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
};

// Wo die Antwort gegeben wurde: gewählter Knopf, Eingabe, Felder oder Mikrofon.
function _quelle(ok) {
  const card = document.getElementById('game-card');
  const typ = window.currentQ?.type;
  const el = typ === 'mc' ? card?.querySelector(ok ? '.choice-btn.correct' : '.choice-btn.wrong')
    : typ === 'type' ? document.getElementById('type-input')
    : typ === 'order' ? document.getElementById('order-slots')
    : typ === 'pronounce' ? document.getElementById('mic-btn')
    : null;
  return el || card?.querySelector('.p-fragekarte');
}

/** Nach der Antwort (game.js handleCorrect/handleWrong, nachdem Serie und Punkte gezählt sind). */
export function schwungAntwort(ok) {
  if (!_an) return;
  const serie = window.streak || 0;
  document.getElementById('game-card')?.classList.toggle('sp-gluehen', ok && serie >= 5);
  const ruhig = _ruhig();
  const von = _mitte(_quelle(ok));
  if (!ok) {
    pff();
    if (!ruhig && von) _teilchen(von.x, von.y - 6, { n: 8, farben: RAUCH_FARBEN, weit: 16, hoch: 46, ms: 800, groessen: [6, 8], art: 'fp-rauch' });
    return;
  }
  trefferTon(Math.max(1, serie), serie >= 5);
  if (ruhig) return;
  _nochmal(document.getElementById('streak-display'), 'sw-hupf');
  if (!von) return;
  _teilchen(von.x, von.y, { n: serie >= 5 ? 12 : 8, farben: FUNKEN_FARBEN, weit: serie >= 5 ? 52 : 40, groessen: [4, 6] });
  const punkte = document.getElementById('points-display');
  const ziel = _mitte(punkte);
  if (!ziel) return;
  const s = document.createElement('div');
  s.className = 'fp-flugstern sp-flugstern';
  s.style.cssText = `left:${von.x}px;top:${von.y}px;--dx:${Math.round(ziel.x - von.x)}px;--dy:${Math.round(ziel.y - von.y)}px;`
    + `animation:sp-flug ${FLUG_MS}ms cubic-bezier(.45,0,.75,.6) both`;
  s.innerHTML = iconHTML('star', 28);
  _effektLage().appendChild(s);
  setTimeout(() => {
    s.remove();
    if (!_an) return;
    _nochmal(punkte, 'sw-hupf');
    plopp(tonJetzt(), 3);
    const p = _mitte(punkte);
    if (p) _teilchen(p.x, p.y, { n: 6, farben: FUNKEN_FARBEN, weit: 26, groessen: [4] });
  }, FLUG_MS);
}
