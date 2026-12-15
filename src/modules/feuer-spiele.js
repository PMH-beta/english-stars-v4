// src/modules/feuer-spiele.js
// Zwei weitere Lagerfeuer-Spiele neben dem Funken-Takt (Entscheidung 10.12.2026):
// „Holzturm“ und „Glühwürmchen“. Am Rastplatz kommt zufällig eines der drei; bestanden
// gibt es dieselbe Belohnung wie beim Funken-Takt (campaign.js _feuerprobe).
//
// Rahmen wie die Feuerprobe (campaign-feuer.js): Kamera fährt aufs Feuer, Nacht,
// oben zehn Kästchen mit Krone beim Ziel, Zähler und Serie, Trommel zählt 3-2-1 an,
// Treffer-Töne steigen mit der Serie, am Ende Fanfare und Funkenregen mit Bonus (oder
// „Verglüht“), dann fährt die Kamera zurück. Gleiche CSS-Klassen (fp-…).
//
// Holzturm: ein Scheit pendelt über dem Feuer; Tippen lässt es fallen. Landet es nah
// genug über dem Stapel, zählt es (der Stapel wächst, das nächste Ziel ist das neue
// oberste Scheit); sonst fällt es daneben und verraucht.
// Glühwürmchen: vier Glühwürmchen, jedes mit eigenem Ton, leuchten ein Muster vor
// (GLUEH_FOLGEN); das Kind tippt es nach. Nur ein ganz richtiges Muster zählt, beim
// ersten falschen Ton ist es vorbei und das nächste kommt (15.12.2026).

import { FEUER_ARTEN, feuerChip, feuerTeilchen, feuerFontaene } from './campaign-feuer.js';
import { iconHTML } from './pixel-icons.js';
import { musikLeiser } from './audio.js';
import { tonJetzt, trommel, trefferTon, pff, zielTon, fanfare, verglueht, gluehTon, tock } from './feuer-ton.js';
import {
  HOLZ_ANZAHL, HOLZ_ZIEL, HOLZ_WEITE_PX, HOLZ_TREFFER_PX, HOLZ_PERFEKT_PX, HOLZ_PENDEL_MS, HOLZ_WARTE_MS,
  GLUEH_FOLGEN, GLUEH_ZIEL, GLUEH_ZEIGEN_MS, GLUEH_WARTE_MS,
} from './campaign-balance.js';

const ZOOM = 1.5;
const ZOOM_MS = 800;
const KURVE = 'cubic-bezier(.65,0,.35,1)';
const SCHLAG_MS = 750;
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

// ── Gemeinsamer Rahmen ──────────────────────────────────────────────────────────
function _rahmen(ov, { anzahl, ziel, einheit, hinweis, spielen, auswerten, fertig, onWertung }) {
  const ruhig = _ruhig();
  const feuer = ov.querySelector('#rest-feuer');
  const kopf = ov.querySelector('.rest-kopf');
  const kamera = [ov.querySelector('.cf-scenery'), ov.querySelector('.rest-buehne')].filter(Boolean);
  const oR = ov.getBoundingClientRect();
  const W = oR.width, H = oR.height;
  const fR = feuer.getBoundingClientRect();
  const F = { x: fR.left + fR.width / 2 - oR.left, y: fR.top + fR.height / 2 - oR.top };
  const T = {
    x: Math.round(_klemm(W / 2 + 30, W - ZOOM * (W - F.x), ZOOM * F.x)),
    y: Math.round(_klemm(H - 170, H - ZOOM * (H - F.y), ZOOM * F.y)),
  };
  const x0 = T.x, y0 = Math.round(T.y - fR.height * ZOOM * 0.2);
  const kU = kopf ? Math.round(kopf.getBoundingClientRect().bottom - oR.top) : 40;
  const hudO = kU + 26;
  const hudU = hudO + KASTEN + 6 + 26 + 22;
  const yMitte = Math.round((hudU + y0) / 2);
  const markeX = ziel * KASTEN + (ziel - 1) * KASTEN_LUECKE + Math.floor(KASTEN_LUECKE / 2);

  const nacht = document.createElement('div');
  nacht.className = 'fp-nacht';
  nacht.style.background = `radial-gradient(circle at ${T.x}px ${T.y}px, rgba(242,162,60,.2) 0, rgba(31,31,36,.08) 95px, rgba(31,31,36,.74) 215px, rgba(31,31,36,.88) 100%)`;
  const spiel = document.createElement('div');
  spiel.className = 'fp-spiel';
  spiel.innerHTML = `
    <div class="fp-leiste" style="top:${hudO}px">
      <div class="fp-kaesten">${'<i></i>'.repeat(anzahl)}<span class="fp-marke" style="left:${markeX}px">${iconHTML('crown', 14)}</span></div>
      <div class="fp-zaehler"></div>
      <div class="fp-serie"></div>
    </div>
    <div class="fp-hinweis" style="top:${hudU + 14}px">${hinweis}</div>`;
  const kaesten = [...spiel.querySelectorAll('.fp-kaesten > i')];
  const zaehler = spiel.querySelector('.fp-zaehler');
  const serieEl = spiel.querySelector('.fp-serie');
  let hinweisEl = spiel.querySelector('.fp-hinweis');

  let phase = 'fahrt';   // fahrt → start → spiel → feier → zurueck → aus
  let treffer = 0, serie = 0, feierSeit = 0, grossEl = null, urteilEl = null;
  let tippHandler = null;
  const timer = new Set();
  const spaeter = (fn, ms) => {
    const id = setTimeout(() => {
      timer.delete(id);
      if (!ov.isConnected) { aufraeumen(); return; }
      if (phase === 'aus') return;
      fn();
    }, ms);
    timer.add(id);
    return id;
  };
  const zeigeZaehler = (pop) => {
    const ok = treffer >= ziel;
    zaehler.innerHTML = ok ? `<b>${treffer}</b> ${einheit} · Bonus sicher!` : `<b>${treffer}</b> / ${ziel} ${einheit}`;
    zaehler.classList.toggle('geschafft', ok);
    if (pop) zaehler.querySelector('b')?.classList.add('pop');
  };
  const zeigeSerie = () => { serieEl.innerHTML = serie >= 2 ? `<b>${serie}er-Serie!</b>` : ''; };
  zeigeZaehler(false);

  const gross = (text, cls, ms, top = yMitte - 44) => {
    grossEl?.remove();
    const el = document.createElement('div');
    el.className = 'fp-gross ' + cls;
    el.style.top = top + 'px';
    el.textContent = text;
    spiel.appendChild(el);
    grossEl = el;
    if (ms) spaeter(() => { el.remove(); if (grossEl === el) grossEl = null; }, ms);
    return el;
  };
  const urteil = (text, cls, x, y) => {
    urteilEl?.remove();
    const el = document.createElement('div');
    el.className = 'fp-urteil ' + cls;
    el.style.left = Math.round(_klemm(x, 80, W - 80)) + 'px';
    el.style.top = Math.round(y) + 'px';
    el.textContent = text;
    spiel.appendChild(el);
    urteilEl = el;
    setTimeout(() => { el.remove(); if (urteilEl === el) urteilEl = null; }, 720);
  };
  const ruck = () => { if (!ruhig) kamera.forEach((el) => _nochmal(el, 'fp-ruck')); };
  const teilchen = (x, y, o) => feuerTeilchen(spiel, x, y, o);
  const hinweisWeg = () => { if (hinweisEl) { hinweisEl.classList.add('weg'); hinweisEl = null; } };

  const zielJubel = () => {
    zielTon();
    const m = spiel.querySelector('.fp-marke');
    _nochmal(m, 'jubel');
    spiel.querySelector('.fp-kaesten')?.classList.add('geschafft');
    const r = m.getBoundingClientRect();
    teilchen(r.left + r.width / 2 - oR.left, r.top + 7 - oR.top, { n: 14, farben: FUNKEN_FARBEN, weit: 60 });
  };
  // Ein Versuch ist gewertet: Kästchen i, richtig?, perfekt (nur Anzeige und Ton).
  const werte = (i, ok, perfekt, stumm = false) => {
    const k = kaesten[i];
    if (k) { k.className = ok ? 'ja' : 'nein'; k.innerHTML = iconHTML(ok ? 'star' : 'close', 14); }
    if (ok) { treffer++; serie++; if (!stumm) trefferTon(serie, perfekt); }
    else { serie = 0; pff(); }
    zeigeZaehler(ok);
    zeigeSerie();
    try { onWertung?.(i, ok); } catch (e) {}
    if (ok && treffer === ziel) zielJubel();
  };

  const ende = () => {
    if (phase !== 'spiel') return;
    phase = 'feier';
    hinweisWeg();
    let bonus = null;
    try { bonus = auswerten?.(treffer) || null; } catch (e) { console.warn('[Feuerspiel]', e); }
    const geschafft = treffer >= ziel;
    spiel.classList.add('ende');
    if (geschafft) {
      fanfare();
      gross('Bestanden!', 'sieg');
      feuerFontaene(spiel, x0, y0);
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
      u.textContent = `${treffer} von ${anzahl} ${einheit}`;
      spiel.appendChild(u);
      teilchen(x0, y0, { n: 10, farben: RAUCH_FARBEN, weit: 24, hoch: 70, ms: 1100, groessen: [6, 8], art: 'fp-rauch' });
    }
    feierSeit = performance.now();
    spaeter(zurueck, geschafft ? 2800 : 2000);
  };

  const tippen = (ev) => {
    if (phase === 'feier') { if (performance.now() - feierSeit > 700) zurueck(); return; }
    if (phase !== 'spiel' || !tippHandler) return;
    tippHandler({ x: ev.clientX - oR.left, y: ev.clientY - oR.top, ev });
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
    musikLeiser(false);
    try { fertig?.(treffer); } catch (e) { console.warn('[Feuerspiel]', e); }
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
    timer.forEach(clearTimeout);
    timer.clear();
    ov.removeEventListener('pointerdown', tippen);
    musikLeiser(false);
  }

  const api = {
    spiel, W, H, x0, y0, hudU, yMitte, ruhig,
    aktiv: () => phase === 'spiel' && ov.isConnected,
    spaeter, gross, urteil, teilchen, ruck, werte, ende, hinweisWeg,
    beiTipp: (fn) => { tippHandler = fn; },
    feuerAuf: () => { if (!ruhig) _nochmal(feuer, 'fs-auf'); },
  };

  ov.classList.add('fp-aktiv');
  ov.append(nacht, spiel);
  musikLeiser(true);
  void spiel.offsetWidth;
  kameraEin();
  nacht.classList.add('an');
  spiel.classList.add('an');
  ov.addEventListener('pointerdown', tippen);
  // Anzählen 3-2-1 mit der Trommel, dann „Los!“ und das Spiel beginnt.
  spaeter(() => {
    phase = 'start';
    const t0 = tonJetzt() + 0.05;
    [3, 2, 1].forEach((n, k) => {
      trommel(t0 + k * SCHLAG_MS / 1000, 1);
      spaeter(() => gross(String(n), 'zahl', 700), k * SCHLAG_MS);
    });
    spaeter(() => {
      trommel(tonJetzt(), 1.1);
      gross('Los!', 'los', 700);
      phase = 'spiel';
      spielen(api);
    }, 3 * SCHLAG_MS);
  }, ruhig ? 50 : ZOOM_MS);

  return { stopp: aufraeumen };
}

// ── Holzturm ────────────────────────────────────────────────────────────────────
const SCHEIT_B = 66, SCHEIT_H = 18, STAPEL_SICHTBAR = 6;

export function startHolzturm(ov, opts = {}) {
  return _rahmen(ov, {
    ...opts, anzahl: HOLZ_ANZAHL, ziel: HOLZ_ZIEL, einheit: 'Scheite',
    hinweis: 'Tippe, wenn das Scheit<br>über dem Stapel schwebt!',
    spielen: (api) => {
      const { spiel, W, x0, y0, hudU } = api;
      const ySchwing = hudU + 92;
      const basis = y0 - 22;              // Oberkante des ersten Scheits (auf dem Feuer)
      const weite = Math.min(HOLZ_WEITE_PX, Math.round(W / 2 - SCHEIT_B / 2 - 14));
      const stapel = document.createElement('div');
      stapel.className = 'fh-stapel';
      spiel.appendChild(stapel);
      const zielLinie = document.createElement('div');
      zielLinie.className = 'fh-ziel';
      spiel.appendChild(zielLinie);
      let n = 0, gelandet = 0, zielX = x0;
      let scheit = null, start = 0, fallen = false, raf = null, warte = null, zeigX = null;

      // Höchstens STAPEL_SICHTBAR Scheite stehen über dem Feuer; darüber rutscht der
      // Stapel nach unten (schon während das neue Scheit fällt).
      const landeY = () => basis - Math.min(gelandet + 1, STAPEL_SICHTBAR) * SCHEIT_H;
      const rutsche = (g) => {
        stapel.style.transform = `translateY(${Math.max(0, g - STAPEL_SICHTBAR) * SCHEIT_H}px)`;
        // Was unter die Oberkante des Feuers rutscht, verglüht darin.
        [...stapel.children].forEach((el, k) => { if (k < g - STAPEL_SICHTBAR) el.classList.add('brennt'); });
      };
      const zeigeZiel = () => {
        const oben = ySchwing + SCHEIT_H + 6, unten = landeY();
        zielLinie.style.cssText = `left:${Math.round(zielX - 1)}px;top:${oben}px;height:${Math.max(0, unten - oben)}px`;
      };
      const neuesScheit = () => {
        if (!api.aktiv()) return;
        if (n >= HOLZ_ANZAHL) { api.spaeter(() => api.ende(), 500); return; }
        scheit = document.createElement('div');
        scheit.className = 'fh-scheit';
        spiel.appendChild(scheit);
        start = performance.now();
        fallen = false;
        zeigX = null;
        zeigeZiel();
        raf = requestAnimationFrame(schwingen);
        warte = api.spaeter(() => { if (!fallen) loslassen(true); }, HOLZ_WARTE_MS);
      };
      const xJetzt = () => {
        const p = HOLZ_PENDEL_MS[Math.min(n, HOLZ_PENDEL_MS.length - 1)];
        // Startet links am Rand (nicht gleich über dem Stapel), schwingt dann hin und her.
        return x0 - Math.round(Math.cos(((performance.now() - start) / p) * Math.PI * 2) * weite);
      };
      const setze = (el, x, y) => { el.style.transform = `translate(${Math.round(x - SCHEIT_B / 2)}px, ${Math.round(y)}px)`; };
      function schwingen() {
        raf = null;
        if (!scheit || fallen || !api.aktiv()) return;
        zeigX = xJetzt();
        setze(scheit, zeigX, ySchwing);
        raf = requestAnimationFrame(schwingen);
      }
      const loslassen = (zuSpaet = false) => {
        if (!scheit || fallen) return;
        fallen = true;
        if (raf) cancelAnimationFrame(raf);
        raf = null;
        clearTimeout(warte);
        api.hinweisWeg();
        const i = n++;
        const x = zeigX ?? xJetzt();   // gewertet wird, was das Kind gerade sieht
        const abst = Math.abs(x - zielX);
        const ok = !zuSpaet && abst <= HOLZ_TREFFER_PX;
        const perfekt = ok && abst <= HOLZ_PERFEKT_PX;
        const el = scheit;
        scheit = null;
        const landX = perfekt ? zielX : x;
        const yZiel = landeY();
        if (ok) rutsche(gelandet + 1);
        el.classList.add('faellt');
        setze(el, landX, ok ? yZiel : yZiel + 30);
        api.spaeter(() => {
          if (ok) {
            tock(perfekt);
            gelandet++;
            // Das Scheit wandert in den Stapel; über STAPEL_SICHTBAR rutscht der Stapel nach unten.
            el.classList.remove('faellt');
            el.classList.add('liegt');
            el.style.left = `${Math.round(landX - SCHEIT_B / 2)}px`;
            el.style.transform = '';
            el.style.top = `${Math.round(basis - gelandet * SCHEIT_H)}px`;
            stapel.appendChild(el);
            zielX = Math.round(_klemm(landX, x0 - 70, x0 + 70));
            api.teilchen(landX, yZiel + SCHEIT_H / 2, { n: perfekt ? 14 : 9, farben: FUNKEN_FARBEN, weit: perfekt ? 60 : 40, hoch: 20, groessen: [4, 6] });
            api.urteil(perfekt ? 'PERFEKT!' : 'GUT!', perfekt ? 'perfekt' : 'gut', landX, yZiel - 10);
            api.feuerAuf();
            if (perfekt) api.ruck();
            api.werte(i, true, perfekt);
          } else {
            el.classList.add('weg');
            setze(el, landX + (x >= zielX ? 70 : -70), yZiel + 110);
            api.teilchen(x0, y0 - 6, { n: 8, farben: RAUCH_FARBEN, weit: 16, hoch: 46, ms: 800, groessen: [6, 8], art: 'fp-rauch' });
            api.urteil(zuSpaet ? 'Zu spät' : 'Daneben', 'daneben', landX, yZiel - 10);
            api.werte(i, false, false);
            api.spaeter(() => el.remove(), 600);
          }
          api.spaeter(neuesScheit, 420);
        }, api.ruhig ? 0 : 260);
      };
      api.beiTipp(() => loslassen(false));
      neuesScheit();
    },
  });
}

// ── Glühwürmchen ────────────────────────────────────────────────────────────────
const WURM_FARBEN = ['var(--p-gold)', 'var(--p-mint)', 'var(--p-rosa)', 'var(--p-lila)'];

export function startGluehwuermchen(ov, opts = {}) {
  const anzahl = GLUEH_FOLGEN.length;
  return _rahmen(ov, {
    ...opts, anzahl, ziel: GLUEH_ZIEL, einheit: 'Muster',
    hinweis: 'Schau zu und tippe das<br>ganze Muster nach!',
    spielen: (api) => {
      const { spiel, W, x0, y0, hudU } = api;
      const oben = hudU + 86, unten = Math.max(oben + 120, y0 - 150);
      const dx = Math.min(104, Math.round(W / 2 - 50));
      const lagen = [
        { x: x0 - dx, y: oben }, { x: x0 + dx, y: oben },
        { x: x0 - Math.round(dx * 0.62), y: unten }, { x: x0 + Math.round(dx * 0.62), y: unten },
      ].map((p) => ({ x: _klemm(p.x, 46, W - 46), y: p.y }));
      const wuermer = lagen.map((p, i) => {
        const w = document.createElement('div');
        w.className = 'fg-wurm';
        w.style.cssText = `left:${p.x}px;top:${p.y}px;--fg:${WURM_FARBEN[i]};animation-delay:${-i * 0.6}s`;
        w.innerHTML = '<span class="fg-licht"></span>';
        spiel.appendChild(w);
        return w;
      });
      let folge = [];
      let runde = 0, pos = 0, kasten = 0, dran = false, warte = null;
      const leuchte = (i, ms = 380, cls = 'an') => {
        const w = wuermer[i];
        w.classList.add(cls);
        api.spaeter(() => w.classList.remove(cls), ms);
      };
      const zeigen = () => {
        if (!api.aktiv()) return;
        if (runde >= GLUEH_FOLGEN.length) { api.spaeter(() => api.ende(), 500); return; }
        folge = [];   // jedes Muster neu
        while (folge.length < GLUEH_FOLGEN[runde]) {
          let z;
          do { z = Math.floor(Math.random() * 4); } while (folge.length && z === folge[folge.length - 1] && Math.random() < 0.7);
          folge.push(z);
        }
        dran = false;
        pos = 0;
        api.gross('Schau!', 'zahl klein', 700, oben + 40);
        const t0 = tonJetzt() + 0.75;
        folge.forEach((z, k) => {
          gluehTon(z, t0 + k * GLUEH_ZEIGEN_MS / 1000);
          api.spaeter(() => leuchte(z, GLUEH_ZEIGEN_MS - 140), 750 + k * GLUEH_ZEIGEN_MS);
        });
        api.spaeter(() => {
          dran = true;
          api.gross('Du!', 'los klein', 600, oben + 40);
          warteAuf();
        }, 750 + folge.length * GLUEH_ZEIGEN_MS + 120);
      };
      const warteAuf = () => {
        clearTimeout(warte);
        warte = api.spaeter(() => antwort(-1), GLUEH_WARTE_MS);
      };
      const antwort = (i) => {
        if (!dran) return;
        clearTimeout(warte);
        api.hinweisWeg();
        const soll = folge[pos];
        const ok = i === soll;
        if (i >= 0) leuchte(i, 300, ok ? 'an' : 'falsch');
        if (ok) {
          gluehTon(i);
          const p = lagen[i];
          api.teilchen(p.x, p.y, { n: 9, farben: FUNKEN_FARBEN, weit: 40, groessen: [4, 6] });
          pos++;
          if (pos < folge.length) { warteAuf(); return; }
          api.werte(kasten++, true, false);   // ganzes Muster richtig: ein Punkt
          api.feuerAuf();
        } else {
          api.spaeter(() => leuchte(soll, 420), 260);   // zeigt das richtige
          api.urteil(i < 0 ? 'Zu spät' : 'Daneben', 'daneben', lagen[soll].x, lagen[soll].y - 40);
          api.werte(kasten++, false, false);   // ein falscher Ton: das Muster zählt nicht
        }
        dran = false;
        runde++;
        api.spaeter(zeigen, ok ? 800 : 1200);
      };
      api.beiTipp(({ x, y }) => {
        if (!dran) return;
        let best = -1, abst = 52;
        lagen.forEach((p, i) => { const d = Math.hypot(p.x - x, p.y - y); if (d < abst) { abst = d; best = i; } });
        if (best >= 0) antwort(best);
      });
      zeigen();
    },
  });
}
