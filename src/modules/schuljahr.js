// src/modules/schuljahr.js
// Schuljahre (Wunsch des Nutzers 14.12.2026): Wer die App für die Schule nutzt, sieht
// seine Sammlungen nach Schuljahr sortiert; ein neues Schuljahr beginnt mit einer
// leeren Liste, die alten Jahre bleiben zum Aufklappen darunter. „Einfach so“ = eine
// Liste ohne Jahre, wie bisher.
//
// Gespeichert wird nur SD.campaign.schuljahr (Whitelist: sync.js _campaignFrom):
//   { rolle: 'schueler' | 'frei', starts: [[ab, jahr], …] }
// ab = Zeitpunkt (ms), ab dem neue Sammlungen zu diesem Jahr gehören; jahr = Startjahr
// (2026 heißt 2026/27). Das Jahr einer Sammlung steht NICHT an der Sammlung, es folgt
// aus ihrem Anlegedatum — so braucht es keine neue Datenbank-Spalte, und alte
// App-Versionen machen nichts kaputt. Fehlt das Feld, wurde noch nicht gefragt.
//
// Diese Datei rechnet nur (ohne Oberfläche, in Node prüfbar); Fenster, Knopf und
// Jahres-Zeilen stehen in schuljahr-ansicht.js.

/** Startjahr des Schuljahrs, in dem t liegt: Wechsel am 1. August. */
export function schuljahrJetzt(t = Date.now()) {
  const d = new Date(t);
  return d.getFullYear() - (d.getMonth() < 7 ? 1 : 0);
}
const _2 = (n) => String(n % 100).padStart(2, '0');
export const jahrName = (j) => `${j}/${_2(j + 1)}`;     // 2026/27

/** Feld bereinigen (Cloud, fremde Stände): undefined = noch nicht gewählt. */
export function schuljahrBereinigt(x) {
  if (!x || typeof x !== 'object' || (x.rolle !== 'schueler' && x.rolle !== 'frei')) return undefined;
  const starts = (Array.isArray(x.starts) ? x.starts : [])
    .filter((s) => Array.isArray(s) && Number.isFinite(s[0]) && Number.isInteger(s[1]) && s[1] >= 2000 && s[1] <= 2200)
    .map((s) => [s[0], s[1]]).sort((a, b) => a[0] - b[0]).slice(-60);
  if (x.rolle === 'schueler' && !starts.length) return undefined;
  return { rolle: x.rolle, starts };
}

/** Schuljahre eines Stands, wenn sie gelten (Schüler) — sonst null. */
export function schuljahrVon(SD) {
  const s = schuljahrBereinigt(SD?.campaign?.schuljahr);
  return s && s.rolle === 'schueler' ? s : null;
}
/** Das Jahr, in das neue Sammlungen kommen. */
export const jahrAktiv = (sj) => sj.starts[sj.starts.length - 1][1];
/** Steht ein neues Schuljahr an? Erst, wenn das jetzige noch gar nicht angelegt ist
 *  (nicht schon, weil gerade ein früheres nachgeholt wird). */
export const neuesJahrSteht = (sj, t = Date.now()) => schuljahrJetzt(t) > Math.max(...sj.starts.map((s) => s[1]));
/** Zu welchem Schuljahr gehört ein Zeitpunkt (Anlegedatum, Testdatum)? */
export function jahrZu(sj, ts) {
  let jahr = sj.starts[0][1];
  for (const [ab, j] of sj.starts) { if (ab <= (Number(ts) || 0)) jahr = j; else break; }
  return jahr;
}

/**
 * Sammlungen (in ihrer Reihenfolge) nach Schuljahr: [{ jahr, aktiv, decks }], das
 * aktive Jahr zuerst (auch leer), dann die anderen, neuestes oben. Ohne Schuljahre
 * eine Gruppe mit jahr null.
 */
export function jahrGruppen(sj, decks) {
  if (!sj) return [{ jahr: null, aktiv: true, decks: [...decks] }];
  const jetzt = jahrAktiv(sj);
  const nach = new Map([[jetzt, []]]);
  for (const d of decks) {
    const j = jahrZu(sj, d.createdAt);
    if (!nach.has(j)) nach.set(j, []);
    nach.get(j).push(d);
  }
  return [...nach].map(([jahr, ds]) => ({ jahr, aktiv: jahr === jetzt, decks: ds }))
    .sort((a, b) => (b.aktiv - a.aktiv) || (b.jahr - a.jahr));
}

/**
 * Neue Wahl eintragen; gibt das neue Feld zurück. Beim ersten Mal gehören alle
 * vorhandenen Sammlungen zum gewählten Jahr. Danach gilt ein anderes Jahr nur für
 * neue Sammlungen — außer seit der letzten Wahl ist noch keine dazugekommen, dann
 * wird diese ersetzt (hin und her tippen hinterlässt keine Spuren).
 */
export function schuljahrWaehlen(alt, { rolle, jahr }, decks, jetzt = Date.now()) {
  const starts = (schuljahrBereinigt(alt)?.starts || []).map((s) => [...s]);
  if (rolle !== 'schueler') return { rolle: 'frei', starts };
  if (!starts.length) starts.push([0, jahr]);
  else {
    const letzter = starts[starts.length - 1];
    if (letzter[1] !== jahr) {
      if (Object.values(decks || {}).some((d) => (Number(d?.createdAt) || 0) >= letzter[0])) starts.push([jetzt, jahr]);
      else letzter[1] = jahr;
      const n = starts.length;
      if (n > 1 && starts[n - 2][1] === starts[n - 1][1]) starts.pop();
    }
  }
  return { rolle: 'schueler', starts };
}
