// src/modules/test-pause.js
// Angefangener Probetest (Wunsch des Nutzers 14.12.2026): Nach jeder Antwort steht der
// Stand auf diesem Gerät, auch wenn die App mitten im Test geschlossen wird. Es gibt
// höchstens einen; fertig gemacht oder durch einen neuen ersetzt, ist er weg.
// Nur lokal, nicht in der Cloud; beim Abmelden räumt clearStorage (storage.js) ihn weg.
//
// { decks: [{name,count}], woerter: [Vokabel], fragen: [[Platz in woerter, 'm'|'s'|'p']],
//   i (beantwortet), richtig, punkte, serie, beste }
// Gespeichert sind Wort und Aufgabenart, nicht die fertige Frage: So läuft der Test auch
// nach einem App-Update weiter, und auch wenn die Sammlung inzwischen gelöscht ist.

const KEY = 'es_test_pause';
const _zahl = (n) => Number.isFinite(n) && n >= 0;

/** Der angefangene Test oder null (fehlt oder ist unbrauchbar). */
export function pauseLesen() {
  let p = null;
  try { p = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) {}
  if (!p || !Array.isArray(p.decks) || !Array.isArray(p.woerter) || !Array.isArray(p.fragen)) return null;
  if (!p.woerter.every((v) => v && typeof v.de === 'string' && typeof v.en === 'string')) return null;
  if (!p.fragen.length || !p.fragen.every((f) => Array.isArray(f) && p.woerter[f[0]] && 'msp'.includes(f[1]))) return null;
  if (!Number.isInteger(p.i) || p.i < 1 || p.i > p.fragen.length) return null;
  return [p.richtig, p.punkte, p.serie, p.beste].every(_zahl) ? p : null;
}
export function pauseMerken(p) { try { localStorage.setItem(KEY, JSON.stringify(p)); } catch (e) {} }
export function pauseLoeschen() { try { localStorage.removeItem(KEY); } catch (e) {} }
