// src/modules/feuer-ton.js
// Töne der Feuerprobe (05.12.2026): Trommel im Takt (zählt 3-2-1 an und schlägt
// dann, wenn ein Funke die Linie kreuzt), leiser Tick für Funken zwischen den
// Schlägen, Treffer-Töne, die bei einer Serie Stufe für Stufe steigen (so entsteht
// eine kleine Melodie), „pff“ bei daneben, Jubel beim Ziel, Fanfare oder Verglühen
// am Ende. Alles im Gerät erzeugt (Web Audio), keine Dateien. Lautstärke: Regler
// „Gesamt“ im Profil (0 = aus), wie bei den übrigen Effekten.

import { _sfx } from './game.js';
import { tonWert } from './audio.js';

function _aus() {
  const ctx = _sfx();
  if (!ctx) return null;
  const g = tonWert('gesamt');
  if (g <= 0) return null;
  if (ctx.state === 'suspended') { try { ctx.resume(); } catch (e) {} }
  const out = ctx.createGain();
  out.gain.value = g;
  out.connect(ctx.destination);
  return { ctx, out };
}

/** Jetzige Zeit der Ton-Uhr in Sekunden (für Töne genau auf dem Schlag). */
export function tonJetzt() { return _sfx()?.currentTime ?? 0; }

/**
 * Verzug bis zum Lautsprecher in Sekunden (Bluetooth-Kopfhörer bis ~0,3 s). Töne im
 * Takt werden um so viel früher angestoßen, damit man sie genau auf dem Schlag hört.
 */
export function tonVorlauf() {
  const ctx = _sfx();
  if (!ctx) return 0;
  const l = ctx.outputLatency || ctx.baseLatency || 0;
  return Math.max(0, Math.min(0.3, l));
}

let _rausch = null;
function _rauschen(ctx) {
  if (_rausch && _rausch.sampleRate === ctx.sampleRate) return _rausch;
  const n = Math.floor(ctx.sampleRate * 0.5);
  const b = ctx.createBuffer(1, n, ctx.sampleRate);
  const d = b.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
  return (_rausch = b);
}

// Ein Ton: Form, Frequenz (fest oder [von, bis]), Lautstärke, Dauer, Start (s).
function _ton(a, { form = 'triangle', f, laut, dauer, start }) {
  const { ctx, out } = a;
  const t = Math.max(ctx.currentTime, start);
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = form;
  if (Array.isArray(f)) { o.frequency.setValueAtTime(f[0], t); o.frequency.exponentialRampToValueAtTime(f[1], t + dauer * 0.7); }
  else o.frequency.value = f;
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(laut, t + 0.006);
  g.gain.exponentialRampToValueAtTime(0.001, t + dauer);
  o.connect(g); g.connect(out);
  o.start(t); o.stop(t + dauer + 0.02);
}
// Rauschen durch einen Filter: Art, Frequenz (fest oder [von, bis]), Lautstärke, Dauer.
function _zisch(a, { filter, f, q = 1, laut, dauer, start }) {
  const { ctx, out } = a;
  const t = Math.max(ctx.currentTime, start);
  const n = ctx.createBufferSource();
  n.buffer = _rauschen(ctx);
  const fi = ctx.createBiquadFilter();
  fi.type = filter; fi.Q.value = q;
  if (Array.isArray(f)) { fi.frequency.setValueAtTime(f[0], t); fi.frequency.exponentialRampToValueAtTime(f[1], t + dauer); }
  else fi.frequency.value = f;
  const g = ctx.createGain();
  g.gain.setValueAtTime(laut, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dauer);
  n.connect(fi); fi.connect(g); g.connect(out);
  n.start(t); n.stop(t + dauer + 0.02);
}

/**
 * Trommelschlag (wie eine Lagerfeuer-Trommel). Bewusst nicht zu tief: Handy-
 * Lautsprecher geben unter ~150 Hz kaum etwas wieder. wann = Ton-Uhr in s.
 */
export function trommel(wann, laut = 1) {
  const a = _aus(); if (!a) return;
  _ton(a, { form: 'sine', f: [250, 118], laut: 0.85 * laut, dauer: 0.24, start: wann });
  _ton(a, { form: 'triangle', f: [500, 236], laut: 0.22 * laut, dauer: 0.09, start: wann });
  _zisch(a, { filter: 'lowpass', f: 2800, laut: 0.3 * laut, dauer: 0.045, start: wann });
}

/** Leiser Tick für einen Funken, der zwischen zwei Schlägen die Linie kreuzt. */
export function tick(wann) {
  const a = _aus(); if (!a) return;
  _zisch(a, { filter: 'highpass', f: 5200, laut: 0.32, dauer: 0.04, start: wann });
  _ton(a, { form: 'sine', f: 1760, laut: 0.07, dauer: 0.035, start: wann });
}

// Pentatonik ab c'' — jeder Treffer in Folge eine Stufe höher.
const LEITER = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66, 1318.51, 1567.98, 1760];

/** Treffer: Ton nach Länge der Serie (1 = erster), „perfekt“ mit hellem Glanz darüber. */
export function trefferTon(serie, perfekt) {
  const a = _aus(); if (!a) return;
  const f = LEITER[Math.max(0, Math.min(LEITER.length - 1, serie - 1))];
  const t = a.ctx.currentTime;
  _ton(a, { form: 'triangle', f, laut: 0.34, dauer: 0.22, start: t });
  _ton(a, { form: 'sine', f: f * 1.5, laut: 0.08, dauer: 0.16, start: t + 0.01 });
  if (perfekt) _ton(a, { form: 'sine', f: f * 2, laut: 0.14, dauer: 0.2, start: t + 0.045 });
}

/** Daneben oder verpasst: der Funke verpufft. */
export function pff() {
  const a = _aus(); if (!a) return;
  const t = a.ctx.currentTime;
  _zisch(a, { filter: 'bandpass', f: [1400, 320], q: 1.1, laut: 0.4, dauer: 0.3, start: t });
  _ton(a, { form: 'sine', f: [210, 85], laut: 0.12, dauer: 0.24, start: t });
}

/** Ziel erreicht (der Bonus ist sicher): schneller Aufstieg mit Glitzern. */
export function zielTon() {
  const a = _aus(); if (!a) return;
  const t = a.ctx.currentTime + 0.08;
  [783.99, 987.77, 1174.66, 1567.98].forEach((f, i) => _ton(a, { form: 'triangle', f, laut: 0.26, dauer: 0.28, start: t + i * 0.07 }));
  _zisch(a, { filter: 'highpass', f: 6000, laut: 0.12, dauer: 0.5, start: t + 0.28 });
}

/** Bestanden: kleine Fanfare mit Schlussakkord. */
export function fanfare() {
  const a = _aus(); if (!a) return;
  const t = a.ctx.currentTime + 0.05;
  [523.25, 659.25, 783.99].forEach((f, i) => {
    _ton(a, { form: 'triangle', f, laut: 0.26, dauer: 0.2, start: t + i * 0.12 });
    _ton(a, { form: 'square', f, laut: 0.05, dauer: 0.16, start: t + i * 0.12 });
  });
  [523.25, 659.25, 783.99, 1046.5].forEach((f) => {
    _ton(a, { form: 'triangle', f, laut: 0.16, dauer: 0.9, start: t + 0.38 });
    _ton(a, { form: 'square', f, laut: 0.03, dauer: 0.6, start: t + 0.38 });
  });
  _zisch(a, { filter: 'highpass', f: 5500, laut: 0.1, dauer: 0.8, start: t + 0.38 });
}

/** Nicht bestanden: das Feuer verglüht (leise fallende Töne). */
export function verglueht() {
  const a = _aus(); if (!a) return;
  const t = a.ctx.currentTime + 0.05;
  [392, 329.63, 261.63].forEach((f, i) => _ton(a, { form: 'sine', f, laut: 0.22, dauer: 0.34, start: t + i * 0.2 }));
  _zisch(a, { filter: 'lowpass', f: [1800, 300], laut: 0.12, dauer: 0.7, start: t + 0.1 });
}

// ── Wählen-Bühne (wahl-buehne.js, 10.12.2026) ───────────────────────────────────
/** Leises „Plopp“, wenn eine Antwort aufploppt; stufe 0–3 klingt Stufe für Stufe höher. */
export function plopp(wann, stufe = 0) {
  const a = _aus(); if (!a) return;
  const f = LEITER[Math.max(0, Math.min(LEITER.length - 1, stufe * 2))];
  _ton(a, { form: 'sine', f: [f * 0.6, f], laut: 0.11, dauer: 0.08, start: wann });
  _ton(a, { form: 'triangle', f: f * 2, laut: 0.025, dauer: 0.05, start: wann + 0.01 });
}

/** Der Stern fällt ins Feuer: kurzes Auflodern. */
export function fauch() {
  const a = _aus(); if (!a) return;
  const t = a.ctx.currentTime;
  _zisch(a, { filter: 'lowpass', f: [500, 2600], q: 0.8, laut: 0.26, dauer: 0.34, start: t });
  _ton(a, { form: 'sine', f: [150, 270], laut: 0.07, dauer: 0.22, start: t });
}

/** Glühwürmchen (feuer-spiele.js): jedes der vier hat seinen eigenen Ton. */
const GLUEH_TOENE = [523.25, 659.25, 783.99, 1046.5];
export function gluehTon(i, wann) {
  const a = _aus(); if (!a) return;
  const f = GLUEH_TOENE[((i % 4) + 4) % 4];
  const t = wann ?? a.ctx.currentTime;
  _ton(a, { form: 'triangle', f, laut: 0.3, dauer: 0.34, start: t });
  _ton(a, { form: 'sine', f: f * 2, laut: 0.06, dauer: 0.22, start: t + 0.01 });
}

/** Holzscheit landet (feuer-spiele.js): dumpfes „Tock“, bei perfekt mit hellem Glanz. */
export function tock(perfekt) {
  const a = _aus(); if (!a) return;
  const t = a.ctx.currentTime;
  _ton(a, { form: 'sine', f: [330, 160], laut: 0.5, dauer: 0.12, start: t });
  _zisch(a, { filter: 'bandpass', f: 1800, q: 2, laut: 0.18, dauer: 0.05, start: t });
}
