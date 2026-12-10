// src/modules/campaign-feuer.js
// Feuerprobe am Lagerfeuer (LU-03, 24.11.2026): das Geschicklichkeitsspiel
// „Funken-Takt" und der Bonus, den es bis zum Ende der Karte gibt.
//
// Spiel: Funken steigen im Takt (FUNKEN_TAKT) aus dem Lagerfeuer. Tippt das Kind,
// während ein Funke die goldene Linie kreuzt (± FUNKEN_FENSTER_MS), ist er getroffen.
// Mind. FUNKEN_ZIEL von FUNKEN_ANZAHL = bestanden. Bewegung über requestAnimationFrame
// mit einer eigenen Uhr (je Bild höchstens 50 ms weiter) — ist die App kurz im
// Hintergrund, springen die Funken nicht.
// Bonus: run.feuer = { art: 'staerke'|'schutz'|'zeit', wert } — liegt im Lauf, endet
// also mit der Karte (Boss-Sieg oder Niederlage setzen c.run = null).

import { FUNKEN_ANZAHL, FUNKEN_ZIEL, FUNKEN_STEIG_MS, FUNKEN_FENSTER_MS, FUNKEN_TAKT, FEUER_BONUS, feuerMult } from './campaign-balance.js';
import { iconHTML } from './pixel-icons.js';
import { musikLeiser } from './audio.js';
import { tonJetzt, tonVorlauf, trommel, tick, trefferTon, pff, zielTon, fanfare, verglueht } from './feuer-ton.js';

export const FEUER_ARTEN = {
  staerke: { icon: 'sword',     name: 'Stärke', text: (w) => `+${w} Schaden` },
  schutz:  { icon: 'shield',    name: 'Schutz', text: (w) => `−${w} Schaden vom Gegner` },
  zeit:    { icon: 'hourglass', name: 'Zeit',   text: (w) => `+${w / 1000} s je Welle` },
};

// Wirkung im Kampf (campaign-fight.js): Schaden des Helden, Schaden des Gegners, Zeit.
export function feuerBonus(run) {
  const out = { staerke: 0, schutz: 0, zeitMs: 0 };
  const f = run?.feuer;
  if (!f || !FEUER_ARTEN[f.art]) return out;
  const w = Math.max(0, Number(f.wert) || 0);
  if (f.art === 'staerke') out.staerke = w;
  else if (f.art === 'schutz') out.schutz = w;
  else out.zeitMs = w;
  return out;
}

// Art zufällig, Höhe nach Runde (1-basiert, wie „Runde N" auf der Karte).
export function feuerWuerfeln(runde) {
  const arten = Object.keys(FEUER_ARTEN);
  const art = arten[Math.floor(Math.random() * arten.length)];
  const m = feuerMult(runde);
  const wert = (art === 'staerke' ? FEUER_BONUS.staerke : art === 'schutz' ? FEUER_BONUS.schutz : FEUER_BONUS.zeitMs) * m;
  return { art, wert };
}

// Chip „Icon + Wirkung" für Karte und Ergebnis.
export function feuerChip(feuer, cls = 'rest-chip') {
  const a = feuer && FEUER_ARTEN[feuer.art];
  if (!a) return '';
  return `<span class="${cls}">${iconHTML(a.icon, 14)}${a.text(feuer.wert)}</span>`;
}

// ── Funken-Takt im Vollbild (Wunsch des Nutzers 05.12.2026) ─────────────────────
// Nach „Los!“ fährt die Kamera weich aufs Feuer zu (Kulisse und Bühne × 1,5 — Feuer
// und Figur stehen danach im Maßstab 3), die Szene wird Nacht und das Spiel füllt den
// Bildschirm: oben zehn Kästchen mit Krone beim Ziel und Zähler, in der Mitte die
// goldene Linie mit Trefferzone, die Funken steigen aus dem Feuer. Eine Trommel zählt
// 3-2-1 an und schlägt dann im Takt; jeder Treffer in Folge klingt einen Ton höher.
// Treffer: Stern platzt, „PERFEKT!“ oder „GUT!“, Linie blitzt, Kästchen füllt sich.
// Daneben: Funke verpufft als Rauch. Am Ende Fanfare und Funkenregen mit dem Bonus
// (oder „Verglüht“), dann fährt die Kamera zurück und die Ergebniskarte erscheint.
// Regeln unverändert (campaign-balance.js). „Perfekt“ ist nur Anzeige.
//
// ov = Rastplatz-Overlay (#camp-rest) mit .cf-scenery, .rest-buehne, #rest-feuer.
// onWertung(i, treffer) nach jedem Funken; auswerten(treffer) am Ende → Bonus
// { art, wert } oder null (speichert selbst); fertig(treffer) während der Rückfahrt
// (Ergebniskarte in #rest-mitte, wird mit der Rückfahrt sichtbar).

const ZOOM = 1.5;
const ZOOM_MS = 800;
const KURVE = 'cubic-bezier(.65,0,.35,1)';
const PERFEKT_MS = 60;      // nur Anzeige: „PERFEKT!“ statt „GUT!“
const SCHLAG_MS = 750;      // Trommeltakt = Grundabstand in FUNKEN_TAKT
const VORZAEHLEN = 3;       // „3 – 2 – 1“, dann „Los!“
const KASTEN = 24, KASTEN_LUECKE = 5;   // wie .fp-kaesten im CSS
const FUNKEN_FARBEN = ['#F2A23C', '#FFD66B', '#FFFFFF'];
const RAUCH_FARBEN = ['#8E8A99', '#B9B5C4', '#D9D6E0'];

const _ruhig = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const _klemm = (v, a, b) => Math.max(a, Math.min(b, v));
function _nochmal(el, cls) {
  if (!el) return;
  el.classList.remove(cls);
  void el.offsetWidth;
  el.classList.add(cls);
}

// Pixel-Teilchen (Quadrate, nie gedreht), die vom Punkt (x, y) wegfliegen.
function _teilchen(lage, x, y, { n, farben, weit, hoch = 0, ms = 550, groessen = [4, 6], art = 'fp-flug' }) {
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

// Funkenregen beim Bestehen: Fontäne aus dem Feuer, dazu fliegende Sterne.
function _fontaene(lage, x, y) {
  for (let k = 0; k < 40; k++) {
    const p = document.createElement('i');
    p.className = 'fp-teilchen';
    const s = [4, 6, 8][k % 3];
    const dx = Math.round((Math.random() - 0.5) * 340);
    const dy = -Math.round(200 + Math.random() * 260);
    const ms = 1100 + Math.round(Math.random() * 400), d = Math.round(Math.random() * 350);
    p.style.cssText = `left:${x - s / 2}px;top:${y - s / 2}px;width:${s}px;height:${s}px;background:${FUNKEN_FARBEN[k % 3]};`
      + `--dx:${dx}px;--dy:${dy}px;--dx2:${Math.round(dx * 1.25)}px;--dy2:${dy + 170}px;`
      + `animation:fp-fontaene ${ms}ms cubic-bezier(.2,.7,.4,1) ${d}ms both`;
    lage.appendChild(p);
    setTimeout(() => p.remove(), ms + d + 60);
  }
  for (let k = 0; k < 6; k++) {
    const s = document.createElement('div');
    s.className = 'fp-flugstern';
    const w = -Math.PI * (0.15 + 0.7 * (k / 5));
    s.style.cssText = `left:${x}px;top:${y}px;--dx:${Math.round(Math.cos(w) * 170)}px;--dy:${Math.round(Math.sin(w) * 230)}px;`
      + `animation:fp-flug 1000ms ease-out ${k * 60}ms both`;
    s.innerHTML = iconHTML('star', 28);
    lage.appendChild(s);
    setTimeout(() => s.remove(), 1100 + k * 60);
  }
}

export function startFunkenTakt(ov, { onWertung, auswerten, fertig } = {}) {
  const ruhig = _ruhig();
  const feuer = ov.querySelector('#rest-feuer');
  const kopf = ov.querySelector('.rest-kopf');
  const kamera = [ov.querySelector('.cf-scenery'), ov.querySelector('.rest-buehne')].filter(Boolean);
  const oR = ov.getBoundingClientRect();
  const W = oR.width, H = oR.height;
  const fR = feuer.getBoundingClientRect();
  const F = { x: fR.left + fR.width / 2 - oR.left, y: fR.top + fR.height / 2 - oR.top };
  // Ziel des Feuers: unten, knapp rechts der Mitte (links bleibt die Figur im Bild).
  // Geklemmt, damit die vergrößerte Kulisse an keinem Rand eine Lücke lässt.
  const T = {
    x: Math.round(_klemm(W / 2 + 30, W - ZOOM * (W - F.x), ZOOM * F.x)),
    y: Math.round(_klemm(H - 170, H - ZOOM * (H - F.y), ZOOM * F.y)),
  };
  const x0 = T.x, y0 = Math.round(T.y - fR.height * ZOOM * 0.2);   // Funken starten in der Flamme
  const kU = kopf ? Math.round(kopf.getBoundingClientRect().bottom - oR.top) : 40;
  const hudO = kU + 26;                       // Platz für die Krone über den Kästchen
  const hudU = hudO + KASTEN + 6 + 26 + 22;   // Kästchen, Zähler, Serie
  const yL = Math.round(_klemm(H * 0.38, hudU + 70, y0 - 170));
  const weg = y0 - yL;
  const zone = Math.max(8, Math.round(FUNKEN_FENSTER_MS / FUNKEN_STEIG_MS * weg));
  const yMitte = Math.round((yL + y0) / 2);
  const markeX = FUNKEN_ZIEL * KASTEN + (FUNKEN_ZIEL - 1) * KASTEN_LUECKE + Math.floor(KASTEN_LUECKE / 2);

  const nacht = document.createElement('div');
  nacht.className = 'fp-nacht';
  nacht.style.background = `radial-gradient(circle at ${T.x}px ${T.y}px, rgba(242,162,60,.2) 0, rgba(31,31,36,.08) 95px, rgba(31,31,36,.74) 215px, rgba(31,31,36,.88) 100%)`;
  const spiel = document.createElement('div');
  spiel.className = 'fp-spiel';
  spiel.innerHTML = `
    <div class="fp-leiste" style="top:${hudO}px">
      <div class="fp-kaesten">${'<i></i>'.repeat(FUNKEN_ANZAHL)}<span class="fp-marke" style="left:${markeX}px">${iconHTML('crown', 14)}</span></div>
      <div class="fp-zaehler"></div>
      <div class="fp-serie"></div>
    </div>
    <div class="fp-zone" style="top:${yL - zone}px;height:${zone * 2}px"></div>
    <div class="fp-linie" style="top:${yL}px"></div>
    <div class="fp-hinweis" style="top:${yL - 86}px">Tippe, wenn ein Funke<br>die goldene Linie trifft!</div>`;
  const kaesten = [...spiel.querySelectorAll('.fp-kaesten > i')];
  const zaehler = spiel.querySelector('.fp-zaehler');
  const serieEl = spiel.querySelector('.fp-serie');
  const linie = spiel.querySelector('.fp-linie');
  let hinweis = spiel.querySelector('.fp-hinweis');

  const funken = FUNKEN_TAKT.slice(0, FUNKEN_ANZAHL).map((start) => ({
    start, linie: start + FUNKEN_STEIG_MS, dx: Math.round(Math.random() * 36 - 18),
    el: null, urteil: null, x: 0, y: 0, jetzt: false,
  }));
  const letzteLinie = funken[funken.length - 1].linie;
  // Trommel auf jedem Schlag (vom Anzählen bis zum letzten Funken), Tick für Funken
  // zwischen zwei Schlägen. Die Funken kreuzen die Linie genau auf diesen Zeiten.
  const toene = [];
  for (let b = -VORZAEHLEN * SCHLAG_MS; b <= letzteLinie; b += SCHLAG_MS) toene.push({ t: b, laut: b <= 0 ? 1 : 0.75 });
  for (const f of funken) if (f.linie % SCHLAG_MS) toene.push({ t: f.linie, tick: true });
  toene.sort((a, b) => a.t - b.t);
  const ansagen = [];
  for (let k = VORZAEHLEN; k >= 1; k--) ansagen.push({ t: -k * SCHLAG_MS, text: String(k) });
  ansagen.push({ t: 0, text: 'Los!' });

  let phase = 'fahrt';   // fahrt → spiel → feier → zurueck → aus
  let t = -VORZAEHLEN * SCHLAG_MS - 400, last = 0, raf = null;
  let treffer = 0, serie = 0, feierSeit = 0, grossEl = null;
  const timer = new Set();
  const spaeter = (fn, ms) => {
    const id = setTimeout(() => {
      timer.delete(id);
      if (!ov.isConnected) { aufraeumen(); return; }
      fn();
    }, ms);
    timer.add(id);
  };

  const zeigeZaehler = (pop) => {
    const ok = treffer >= FUNKEN_ZIEL;
    zaehler.innerHTML = ok ? `<b>${treffer}</b> Treffer · Bonus sicher!` : `<b>${treffer}</b> / ${FUNKEN_ZIEL} Treffer`;
    zaehler.classList.toggle('geschafft', ok);
    if (pop) zaehler.querySelector('b')?.classList.add('pop');
  };
  const zeigeSerie = () => { serieEl.innerHTML = serie >= 2 ? `<b>${serie}er-Serie!</b>` : ''; };
  zeigeZaehler(false);

  const gross = (text, cls, ms) => {
    grossEl?.remove();
    const el = document.createElement('div');
    el.className = 'fp-gross ' + cls;
    el.style.top = (yMitte - 44) + 'px';
    el.textContent = text;
    spiel.appendChild(el);
    grossEl = el;
    if (ms) spaeter(() => { el.remove(); if (grossEl === el) grossEl = null; }, ms);
    return el;
  };
  let urteilEl = null;
  const urteil = (text, cls, x) => {
    // Immer nur eine Meldung: bei zwei Funken kurz hintereinander ersetzt die neue die alte.
    urteilEl?.remove();
    const el = document.createElement('div');
    el.className = 'fp-urteil ' + cls;
    el.style.left = Math.round(_klemm(x, 80, W - 80)) + 'px';
    el.style.top = (yL - 18) + 'px';
    el.textContent = text;
    spiel.appendChild(el);
    urteilEl = el;
    setTimeout(() => { el.remove(); if (urteilEl === el) urteilEl = null; }, 720);
  };
  let blitzTimer = null;
  const blitz = (cls) => {
    linie.classList.remove('blitz', 'rot', 'tipp');
    void linie.offsetWidth;
    linie.classList.add(cls);
    clearTimeout(blitzTimer);
    blitzTimer = setTimeout(() => linie.classList.remove(cls), 160);
  };
  const ruck = () => { if (!ruhig) kamera.forEach((el) => _nochmal(el, 'fp-ruck')); };

  const ziel = () => {
    zielTon();
    const m = spiel.querySelector('.fp-marke');
    _nochmal(m, 'jubel');
    spiel.querySelector('.fp-kaesten')?.classList.add('geschafft');
    const r = m.getBoundingClientRect();
    _teilchen(spiel, r.left + r.width / 2 - oR.left, r.top + 7 - oR.top, { n: 14, farben: FUNKEN_FARBEN, weit: 60 });
  };

  const werte = (f, ok, perfekt, wie) => {
    f.urteil = ok ? 'ja' : 'nein';
    const i = funken.indexOf(f);
    const x = f.el ? f.x : x0 + f.dx, y = f.el ? f.y : y0;
    if (f.el) { f.el.remove(); f.el = null; }
    if (ok) {
      treffer++; serie++;
      _teilchen(spiel, x, y, { n: perfekt ? 16 : 10, farben: FUNKEN_FARBEN, weit: perfekt ? 72 : 48, groessen: [4, 6, 8] });
      const stern = document.createElement('div');
      stern.className = 'fp-stern';
      stern.style.transform = `translate(${x}px, ${y}px)`;
      stern.innerHTML = iconHTML('star', 56);
      spiel.appendChild(stern);
      setTimeout(() => stern.remove(), 250);
      urteil(perfekt ? 'PERFEKT!' : 'GUT!', perfekt ? 'perfekt' : 'gut', x);
      blitz('blitz');
      if (perfekt) ruck();
      trefferTon(serie, perfekt);
    } else {
      serie = 0;
      _teilchen(spiel, x, y, { n: 7, farben: RAUCH_FARBEN, weit: 16, hoch: 42, ms: 700, groessen: [6, 8], art: 'fp-rauch' });
      urteil(wie === 'daneben' ? 'Daneben' : 'Verpasst', 'daneben', x);
      blitz('rot');
      pff();
    }
    const k = kaesten[i];
    if (k) { k.className = ok ? 'ja' : 'nein'; k.innerHTML = iconHTML(ok ? 'star' : 'close', 14); }
    zeigeZaehler(ok);
    zeigeSerie();
    onWertung?.(i, ok);
    if (ok && treffer === FUNKEN_ZIEL) ziel();
  };

  const tippen = (ev) => {
    if (ev.type === 'keydown') { if (ev.code !== 'Space') return; ev.preventDefault(); }
    if (phase === 'feier') { if (performance.now() - feierSeit > 700) zurueck(); return; }
    if (phase !== 'spiel' || t < 0) return;
    const tt = t + Math.min(50, performance.now() - last);   // genauer als der letzte Bildtakt
    let best = null, abst = Infinity;
    for (const f of funken) {
      if (f.urteil) continue;
      const a = Math.abs(tt - f.linie);
      if (a < abst) { best = f; abst = a; }
    }
    if (!best) return;
    if (abst <= FUNKEN_FENSTER_MS) werte(best, true, abst <= PERFEKT_MS);
    else if (abst <= 400) werte(best, false, false, 'daneben');   // daneben getippt kostet den Funken
    else blitz('tipp');
  };

  const bild = () => {
    raf = null;
    if (phase !== 'spiel') return;
    if (!ov.isConnected) { aufraeumen(); return; }   // Overlay von außen geschlossen
    const jetzt = performance.now();
    t += Math.min(50, jetzt - last);
    last = jetzt;
    // Töne bis 0,25 s im Voraus auf die Ton-Uhr legen: so liegen sie genau auf dem Schlag.
    const ctxT = tonJetzt(), vor = tonVorlauf();
    while (toene.length && toene[0].t <= t + 250) {
      const e = toene.shift();
      if (e.t < t - 120) continue;   // nach einer Pause verpasst: nicht nachholen
      const wann = ctxT + (e.t - t) / 1000 - vor;
      if (e.tick) tick(wann); else trommel(wann, e.laut);
    }
    while (ansagen.length && ansagen[0].t <= t) {
      const a = ansagen.shift();
      if (a.t > t - 300) gross(a.text, a.t === 0 ? 'los' : 'zahl', 700);
    }
    if (hinweis && t > FUNKEN_STEIG_MS + 300) { hinweis.classList.add('weg'); hinweis = null; }
    for (const f of funken) {
      if (!f.urteil && t > f.linie + FUNKEN_FENSTER_MS) { werte(f, false, false, 'verpasst'); continue; }
      if (f.urteil || t < f.start) continue;
      if (!f.el) {
        f.el = document.createElement('div');
        f.el.className = 'fp-funke';
        f.el.innerHTML = `<span class="k">${iconHTML('star', 28)}</span><span class="g">${iconHTML('star', 42)}</span>`;
        spiel.appendChild(f.el);
      }
      const lauf = t - f.start;
      f.x = x0 + f.dx + Math.round(Math.sin(lauf / 170 + f.dx) * 3);
      f.y = Math.round(y0 - lauf / FUNKEN_STEIG_MS * weg);
      f.el.style.transform = `translate(${f.x}px, ${f.y}px)`;
      const drin = Math.abs(t - f.linie) <= FUNKEN_FENSTER_MS;
      if (drin !== f.jetzt) { f.jetzt = drin; f.el.classList.toggle('jetzt', drin); }
    }
    if (funken.every((f) => f.urteil) && t > letzteLinie + FUNKEN_FENSTER_MS + 500) { ende(); return; }
    raf = requestAnimationFrame(bild);
  };

  const ende = () => {
    phase = 'feier';
    let bonus = null;
    try { bonus = auswerten?.(treffer) || null; } catch (e) { console.warn('[Feuerprobe]', e); }
    const geschafft = treffer >= FUNKEN_ZIEL;
    spiel.classList.add('ende');
    if (geschafft) {
      fanfare();
      gross('Bestanden!', 'sieg');
      _fontaene(spiel, x0, y0);
      ruck();
      if (bonus && FEUER_ARTEN[bonus.art]) spaeter(() => {
        const b = document.createElement('div');
        b.className = 'fp-bonus';
        b.style.top = (yMitte + 22) + 'px';
        b.innerHTML = `<span class="fp-bonus-icon">${iconHTML(FEUER_ARTEN[bonus.art].icon, 56)}</span>${feuerChip(bonus)}`;
        spiel.appendChild(b);
      }, 350);
    } else {
      verglueht();
      gross('Verglüht', 'aus');
      const u = document.createElement('div');
      u.className = 'fp-unter';
      u.style.top = (yMitte + 22) + 'px';
      u.textContent = `${treffer} von ${FUNKEN_ANZAHL} Funken getroffen`;
      spiel.appendChild(u);
      _teilchen(spiel, x0, y0, { n: 10, farben: RAUCH_FARBEN, weit: 24, hoch: 70, ms: 1100, groessen: [6, 8], art: 'fp-rauch' });
    }
    feierSeit = performance.now();
    spaeter(zurueck, geschafft ? 2800 : 2000);
  };

  const kameraEin = () => kamera.forEach((el) => {
    const r = el.getBoundingClientRect();
    el.style.transformOrigin = `${F.x - (r.left - oR.left)}px ${F.y - (r.top - oR.top)}px`;
    el.style.transition = ruhig ? 'none' : `transform ${ZOOM_MS}ms ${KURVE}`;
    el.style.transform = `translate(${T.x - F.x}px, ${T.y - F.y}px) scale(${ZOOM})`;
  });
  const kameraAus = () => kamera.forEach((el) => {
    el.style.transition = ruhig ? 'none' : `transform ${ZOOM_MS}ms ${KURVE}`;
    el.style.transform = '';
  });

  const zurueck = () => {
    if (phase !== 'feier') return;
    phase = 'zurueck';
    ov.removeEventListener('pointerdown', tippen);
    document.removeEventListener('keydown', tippen);
    musikLeiser(false);
    try { fertig?.(treffer); } catch (e) { console.warn('[Feuerprobe]', e); }
    spiel.classList.remove('an');
    nacht.classList.remove('an');
    kameraAus();
    spaeter(() => ov.classList.remove('fp-aktiv'), ruhig ? 0 : Math.round(ZOOM_MS / 2));
    spaeter(() => {
      spiel.remove(); nacht.remove();
      kamera.forEach((el) => { el.style.transition = ''; el.style.transformOrigin = ''; el.classList.remove('fp-ruck'); });
      aufraeumen();
    }, ruhig ? 0 : ZOOM_MS);
  };

  function aufraeumen() {
    if (phase === 'aus') return;
    phase = 'aus';
    if (raf) cancelAnimationFrame(raf);
    raf = null;
    timer.forEach(clearTimeout);
    timer.clear();
    clearTimeout(blitzTimer);
    ov.removeEventListener('pointerdown', tippen);
    document.removeEventListener('keydown', tippen);
    musikLeiser(false);
  }

  ov.classList.add('fp-aktiv');
  ov.append(nacht, spiel);
  musikLeiser(true);
  void spiel.offsetWidth;   // Ausgangslage festhalten, damit die Übergänge greifen
  kameraEin();
  nacht.classList.add('an');
  spiel.classList.add('an');
  spaeter(() => {
    phase = 'spiel';
    last = performance.now();
    ov.addEventListener('pointerdown', tippen);
    document.addEventListener('keydown', tippen);
    raf = requestAnimationFrame(bild);
  }, ruhig ? 50 : ZOOM_MS);

  return { stopp: aufraeumen };
}

// Für die weiteren Lagerfeuer-Spiele (feuer-spiele.js, 10.12.2026): dieselben Teilchen.
export { _teilchen as feuerTeilchen, _fontaene as feuerFontaene };
