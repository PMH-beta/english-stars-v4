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
// Kapitel (Nutzer 23.12.2026: „wenn man frei wählt … irgendwie einen anderen Begriff
// dafür“, Auswahl „Kapitel mit Namen“): dasselbe für „Einfach so“, mit eigenen Namen statt
// Jahren und erst, wenn jemand eines anlegt. Dazu im selben Feld:
//   kapitel:  [[ab, nr, name], …]   name '' = „Kapitel nr“
//   jahrOrte: { anlegedatum: jahr }, kapOrte: { anlegedatum: nr }   von Hand verschoben
// Auch das Verschieben hängt am Anlegedatum (ms, geht unverändert durch die Cloud), nicht an
// der Kennung der Sammlung: die ändert sich beim ersten Hochladen.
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
  const aus = { rolle: x.rolle, starts };
  const kapitel = (Array.isArray(x.kapitel) ? x.kapitel : [])
    .filter((k) => Array.isArray(k) && Number.isFinite(k[0]) && Number.isInteger(k[1]) && k[1] >= 1 && k[1] < 1000)
    .map((k) => [k[0], k[1], kapitelText(k[2])]).sort((a, b) => a[0] - b[0]).slice(-200);
  if (kapitel.length) aus.kapitel = kapitel;
  for (const f of ['jahrOrte', 'kapOrte']) {
    const orte = Object.entries(x[f] && typeof x[f] === 'object' && !Array.isArray(x[f]) ? x[f] : {})
      .filter(([ts, j]) => /^\d{1,15}$/.test(ts) && Number.isInteger(j) && j > 0 && j <= 2200).slice(-1000);
    if (orte.length) aus[f] = Object.fromEntries(orte);
  }
  return aus;
}
export const KAPITEL_LAENGE = 40;
const kapitelText = (t) => String(t ?? '').trim().slice(0, KAPITEL_LAENGE);

/** Schuljahre eines Stands, wenn sie gelten (Schüler) — sonst null. */
export function schuljahrVon(SD) {
  const s = schuljahrBereinigt(SD?.campaign?.schuljahr);
  return s && s.rolle === 'schueler' ? { ...s, art: 'jahr', orte: s.jahrOrte } : null;
}
/** Womit die Sammlungen gegliedert sind: Schuljahre, eigene Kapitel oder nichts (null). */
export function gruppenVon(SD) {
  const s = schuljahrBereinigt(SD?.campaign?.schuljahr);
  if (!s || s.rolle === 'schueler') return schuljahrVon(SD);
  if (!s.kapitel) return null;
  return { ...s, art: 'kapitel', starts: s.kapitel.map((k) => [k[0], k[1]]), orte: s.kapOrte };
}
/** Name einer Gruppe (roh, vor dem Einsetzen maskieren); kurz: ohne „Schuljahr“. */
export const gruppenName = (sj, j, kurz = false) => sj?.art === 'kapitel'
  ? (sj.kapitel.find((k) => k[1] === j)?.[2] || `Kapitel ${j}`) : (kurz ? '' : 'Schuljahr ') + jahrName(j);
/** Das Jahr, in das neue Sammlungen kommen. */
export const jahrAktiv = (sj) => sj.starts[sj.starts.length - 1][1];
/** Steht ein neues Schuljahr an? Erst, wenn das jetzige noch gar nicht angelegt ist
 *  (nicht schon, weil gerade ein früheres nachgeholt wird). */
export const neuesJahrSteht = (sj, t = Date.now()) => schuljahrJetzt(t) > Math.max(...sj.starts.map((s) => s[1]));
/** Zu welchem Schuljahr gehört ein Zeitpunkt (Anlegedatum, Testdatum)? */
export function jahrZu(sj, ts) {
  const hand = sj.orte?.[Number(ts) || 0];
  if (hand != null && (sj.art !== 'kapitel' || sj.starts.some((s) => s[1] === hand))) return hand;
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
  const rest = schuljahrBereinigt(alt) || {};   // Kapitel und Verschobenes bleiben bei jedem Wechsel
  const starts = (rest.starts || []).map((s) => [...s]);
  if (rolle !== 'schueler') return { ...rest, rolle: 'frei', starts };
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
  return { ...rest, rolle: 'schueler', starts };
}

// ── Kapitel und Verschieben: geben je das neue Feld zurück ──

/** Neues Kapitel; beim ersten Mal wird aus den vorhandenen Sammlungen „Kapitel 1“. */
export function kapitelDazu(alt, name, hatSammlungen, jetzt = Date.now()) {
  const s = schuljahrBereinigt(alt) || { rolle: 'frei', starts: [] };
  const kapitel = [...(s.kapitel || [])];
  if (!kapitel.length && hatSammlungen) kapitel.push([0, 1, '']);
  const nr = kapitelNummer(alt, hatSammlungen);
  kapitel.push([kapitel.length ? jetzt : 0, nr, name === `Kapitel ${nr}` ? '' : kapitelText(name)]);
  return { ...s, kapitel };
}
/** Die Nummer, die das nächste Kapitel bekommt. */
export function kapitelNummer(alt, hatSammlungen) {
  const k = schuljahrBereinigt(alt)?.kapitel;
  return k ? Math.max(...k.map((x) => x[1])) + 1 : hatSammlungen ? 2 : 1;
}
export function kapitelNennen(alt, nr, name) {
  const s = schuljahrBereinigt(alt);
  return { ...s, kapitel: s.kapitel.map((k) => (k[1] === nr ? [k[0], nr, name === `Kapitel ${nr}` ? '' : kapitelText(name)] : k)) };
}
/** Wohin die Sammlungen kommen, wenn Kapitel nr aufgelöst wird: ins vorige, beim ersten ins nächste. */
export function kapitelNachbar(alt, nr) {
  const k = schuljahrBereinigt(alt)?.kapitel || [], i = k.findIndex((x) => x[1] === nr);
  return (k[i - 1] || k[i + 1])?.[1] ?? null;
}
export function kapitelWeg(alt, nr) {
  const s = schuljahrBereinigt(alt), ziel = kapitelNachbar(alt, nr), aus = { ...s };
  if (ziel == null) { delete aus.kapitel; delete aus.kapOrte; return aus; }   // das letzte: wieder eine Liste
  aus.kapitel = s.kapitel.filter((k) => k[1] !== nr).map((k, i) => (i ? k : [0, k[1], k[2]]));
  if (s.kapOrte) aus.kapOrte = Object.fromEntries(Object.entries(s.kapOrte).map(([ts, n]) => [ts, n === nr ? ziel : n]));
  return aus;
}
/** Sammlung (Anlegedatum ts) von Hand in Gruppe j; decks: alle, damit Gelöschtes nicht liegen bleibt. */
export function verschoben(alt, ts, j, decks) {
  const s = schuljahrBereinigt(alt), f = s.rolle === 'schueler' ? 'jahrOrte' : 'kapOrte';
  const da = new Set(Object.values(decks || {}).map((d) => String(d?.createdAt)));
  const orte = Object.fromEntries(Object.entries({ ...s[f], [ts]: j }).filter(([k]) => da.has(k)));
  return { ...s, [f]: orte };
}
