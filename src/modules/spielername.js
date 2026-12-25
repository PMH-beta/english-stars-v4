// src/modules/spielername.js
// Jeder Spielername gehört genau einem Konto (Nutzer 25.12.2026: „einen Namen darf es immer
// nur einmal geben“, höchstens 20 Zeichen, beim Tippen sagen, ob er vergeben ist).
// Entscheiden tut der Server (name_pruefen, name_nehmen); hier stehen Feld, Texte und Ablauf.
import { supabase } from './supabase.js';
import { pruefeNamen, vorwaermen } from './pruefen.js';

export const NAME_MAX = 20;
const TEXT = {
  leer: 'Bitte gib einen Namen ein.',
  kurz: 'Der Name braucht mindestens 2 Zeichen.',
  ungueltig: 'Bitte keine Telefonnummer, kein Datum und keine Adresse.',
  schimpf: 'Dieser Name enthält ein Wort, das hier nicht erlaubt ist.',
  vergeben: 'Dieser Name ist schon vergeben.',
  netz: 'Keine Verbindung. Bitte Internet prüfen.',
  fehler: 'Das hat nicht geklappt. Versuch es gleich noch einmal.',
};

/** Wie name_sauber() in der Datenbank: unsichtbare Zeichen weg, Leerzeichen zusammen, höchstens 20. */
export const nameSauber = (t) => [...String(t || '').normalize('NFC')
  .replace(/[\u0001-\u001F\u007F-\u009F\u00AD\u034F\u115F\u1160\u17B4\u17B5\u180B-\u180E\u200B-\u200F\u2028-\u202E\u2060-\u206F\u2800\u3164\uFEFF\uFFA0\u{E0000}-\u{E007F}]/gu, '')
  .replace(/\s+/g, ' ').trim()].slice(0, NAME_MAX).join('').trim();

/** Was sich ohne Server sagen lässt: 'leer' | 'kurz' | 'ungueltig' | null (in Ordnung). */
export function nameForm(name) {
  if (!name) return 'leer';
  if ([...name].length < 2) return 'kurz';
  return /@|:\/\/|www[.]|([0-9][^a-z]*){6,}/i.test(name) ? 'ungueltig' : null;
}

const _frist = (p, ms, dann) => Promise.race([p, new Promise((r) => setTimeout(r, ms, dann))]);

async function _rpc(fn, n) {
  try {
    const { data, error, status } = await _frist(supabase.rpc(fn, { n }), 12000, { error: { message: 'keine Antwort' } });
    if (!error) return { data };
    if (error.code === 'PGRST202') return { alt: true };   // Datenbank kennt die Regel noch nicht
    console.warn('[name]', fn, error.message);
    return { fehler: status ? 'fehler' : 'netz' };
  } catch (e) { return { fehler: 'netz' }; }
}

/** Beim Tippen: { grund: 'ok' | 'vergeben' | … , ideen: [] } oder null (gerade nicht prüfbar). */
export async function namePruefen(roh) {
  const name = nameSauber(roh), form = nameForm(name);
  if (form) return { grund: form, ideen: [] };
  const [wort, r] = await Promise.all([pruefeNamen(name), window.currentUser ? _rpc('name_pruefen', name) : { alt: true }]);
  if (!wort.ok) return { grund: 'schimpf', ideen: [] };
  if (r.data) return r.data;
  return r.alt ? { grund: 'ok', ideen: [] } : null;
}

/** Name für dieses Konto festmachen. → { name } oder { fehler: Text, vergeben } */
export async function nameNehmen(roh) {
  const name = nameSauber(roh), form = nameForm(name);
  if (form) return { fehler: TEXT[form] };
  // Kommen die Wortlisten nicht, wird durchgelassen (pruefen.js), hier schon nach 10 s
  if (!(await _frist(pruefeNamen(name), 10000, { ok: true })).ok) return { fehler: TEXT.schimpf };
  if (!window.currentUser) return { name };
  const r = await _rpc('name_nehmen', name);
  if (r.alt || r.data === 'ok') return { name };
  return { fehler: TEXT[r.fehler || r.data] || TEXT.fehler, vergeben: r.data === 'vergeben' };
}

/**
 * Hängt die Prüfung beim Tippen an ein Namensfeld. Unter dem Feld steht, ob der Name frei ist;
 * bei einem vergebenen Namen stehen dort freie Vorschläge zum Antippen.
 * eigener = heutiger Name (für ihn kommt keine Meldung). → { fehler(text), sagen() }
 */
export function nameFeld(input, eigener = '') {
  input.maxLength = NAME_MAX;
  vorwaermen();   // Wortlisten laden, damit die erste Antwort nicht auf sich warten lässt
  let zeile = input.parentNode.querySelector('.p-name-lage');
  if (!zeile) {
    zeile = document.createElement('div');
    zeile.className = 'p-name-lage';
    zeile.setAttribute('aria-live', 'polite');
    input.after(zeile);
  }
  const zeigen = (art, text, ideen = []) => {
    zeile.className = 'p-name-lage' + (art ? ` is-${art}` : '');
    zeile.textContent = text;
    if (!ideen.length) return;
    const reihe = document.createElement('div');
    reihe.className = 'p-name-ideen';
    for (const i of ideen) {
      const k = document.createElement('button');
      k.type = 'button'; k.className = 'p-chip'; k.textContent = i;
      k.addEventListener('click', () => { input.value = i; pruefen(true); });
      reihe.append(k);
    }
    zeile.append(reihe);
  };
  let uhr = null, nr = 0;
  const pruefen = (sofort) => {
    clearTimeout(uhr);
    const meine = ++nr, name = nameSauber(input.value);
    if (!name || name === eigener) { zeigen('', ''); return; }
    if (nameForm(name) === 'kurz') { zeigen('', ''); return; }   // tippt noch
    zeigen('', 'Schaue nach …');
    uhr = setTimeout(async () => {
      const r = await namePruefen(name);
      if (meine !== nr || !input.isConnected) return;   // inzwischen weitergetippt
      if (!r) zeigen('', '');
      else if (r.grund === 'ok') zeigen('gut', 'Der Name ist frei.');
      else zeigen('schlecht', TEXT[r.grund] || TEXT.fehler, r.ideen);
    }, sofort ? 0 : 400);
  };
  input.oninput = () => pruefen(false);
  zeigen('', '');
  return {
    fehler(text) { clearTimeout(uhr); nr++; zeigen('schlecht', text); },
    async ideen(text) {   // beim Speichern vergeben: gleich Vorschläge dazu
      const meine = ++nr; clearTimeout(uhr); zeigen('schlecht', text);
      const r = await namePruefen(input.value);
      if (meine === nr && r?.ideen?.length) zeigen('schlecht', text, r.ideen);
    },
  };
}
