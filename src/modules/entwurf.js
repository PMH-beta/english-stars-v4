// src/modules/entwurf.js
// Angefangene neue Sammlung bzw. Prüfliste (21.12.2026, U-06): Sie lebte nur im
// Arbeitsspeicher. Verwirft das Handy die Seite (z. B. während die Kamera offen ist),
// waren alle Wörter weg. Jetzt steht der Stand auf diesem Gerät, und beim nächsten
// Öffnen fragt die App, ob es weitergehen soll (vocab.js entwurfAnbieten).
// Nur lokal, nicht in der Cloud; beim Abmelden räumt clearStorage (storage.js) ihn weg.
//
// { uid, draft: Sammlung oder null, deckId: vorhandene Sammlung oder null, liste: [{de,en}] }

const KEY = 'es_entwurf';
const _wort = (v) => v && typeof v.de === 'string' && typeof v.en === 'string';

/** Der angefangene Stand dieses Kontos oder null (fehlt, leer oder unbrauchbar). */
export function entwurfLesen(uid) {
  let e = null;
  try { e = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (x) {}
  if (!e || e.uid !== uid || !Array.isArray(e.liste) || !e.liste.every(_wort)) return null;
  if (e.draft && !(Array.isArray(e.draft.vocab) && e.draft.vocab.every(_wort) && Array.isArray(e.draft.presetCategories))) return null;
  if (!e.draft && !e.deckId) return null;
  return e.liste.length || e.draft?.vocab.length ? e : null;
}
export function entwurfSchreiben(e) { try { localStorage.setItem(KEY, JSON.stringify(e)); } catch (x) {} }
export function entwurfLoeschen() { try { localStorage.removeItem(KEY); } catch (x) {} }
