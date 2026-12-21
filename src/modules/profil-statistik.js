// src/modules/profil-statistik.js
// Profil-Statistik (Wunsch des Nutzers, 30.11.2026): Statt langer Listen je
// Sammlung zeigt das Profil zusammengefasste Werte über den ganzen Verlauf,
// also wie viel, wie gut und wie man lernt. Die Abschnitte lassen sich
// einklappen, die Zahlen zählen beim Öffnen hoch, die Ringe füllen sich.
// Die Details je Wort stehen weiter in der Deck-Statistik (Vokabeln → Sammlung
// → Statistik).
//
// Gelöschte Sammlungen zählen weiter: Beim Löschen wandern ihre Summen in
// SD.campaign.archiv (Gesamt-Zähler, keine Wörter, nur Zahlen). Das Feld steht
// in der Whitelist von sync.js (_campaignFrom).

import { wortScore, statKeyFor, SP_TEILE } from './stats.js';
import { iconHTML } from './pixel-icons.js';
import { uvLernstand, uvTrainProgress } from './irregular-game.js';
import { schuljahrVon, jahrZu } from './schuljahr.js';

const MODI = ['vocab', 'spelling', 'pronounce', 'mixed_vocab'];
const SUF = { vocab: '_mc', spelling: '_sp', pronounce: '_pr' };

// Fremde Stände (Freund-Ansicht) können über die API alles enthalten: nur Zahlen.
const _n = (v) => { const x = Math.round(Number(v)); return Number.isFinite(x) && x > 0 ? Math.min(x, 1e9) : 0; };
const _fmt = (n) => String(Math.round(n || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
const _mode = (d) => (d && d.mode) || 'free';

/** Archiv aus einem (auch fremden) campaign-Objekt, bereinigt auf Zahlen. */
export function archivLesen(c) {
  const a = (c && c.archiv && typeof c.archiv === 'object' && !Array.isArray(c.archiv)) ? c.archiv : {};
  const cp = (a.cp && typeof a.cp === 'object') ? a.cp : {};
  const si = (a.sicherJe && typeof a.sicherJe === 'object') ? a.sicherJe : {};
  return {
    decks: _n(a.decks), woerter: _n(a.woerter), sicher: _n(a.sicher), serie: _n(a.serie),
    trSicher: _n(a.trSicher),
    sicherJe: { vocab: _n(si.vocab), spelling: _n(si.spelling), pronounce: _n(si.pronounce) },
    cp: Object.fromEntries(MODI.map((m) => [m, { p: _n(cp[m] && cp[m].p), c: _n(cp[m] && cp[m].c) }])),
  };
}

// Welche Wortstände zu einer Übungsart gehören (Rechtschreibung: drei Aufgaben).
const STAENDE = { vocab: ['_mc'], spelling: SP_TEILE, pronounce: ['_pr'] };
const _anteil = (v) => { const x = Number(v); return Number.isFinite(x) && x > 0 ? x : 0; };

// Zahlen EINER Vokabel-Sammlung (für die Anzeige und fürs Archiv).
// U-18 (21.12.2026): Die Rundenzähler eigener Sammlungen gingen bis v4.0.683 bei jedem
// Neustart verloren, die Antworten je Wort nicht. Darum gilt je Übungsart die größere
// Zahl. Gespeichert wird nichts: Zwei Geräte zählten eine Nachbuchung sonst doppelt.
// gesehen: Vorlagen-Wörter teilen ihren Stand über alle Sammlungen, sie zählen einmal.
function _deckZahlen(deck, presetWs, gesehen = new Set()) {
  const z = { woerter: 0, sicher: 0, angefangen: 0, sicherJe: { vocab: 0, spelling: 0, pronounce: 0 }, cp: {}, serie: 0 };
  const cpd = (deck.categoryProgress && typeof deck.categoryProgress === 'object') ? deck.categoryProgress : {};
  for (const m of MODI) {
    const x = cpd[m] || {};
    z.cp[m] = { p: _n(x.played), c: Math.min(_n(x.correct), _n(x.played)) };
    z.serie = Math.max(z.serie, _n(x.bestStreak));
  }
  const summe = { vocab: { p: 0, c: 0 }, spelling: { p: 0, c: 0 }, pronounce: { p: 0, c: 0 } }, eigene = new Set();
  for (const v of (Array.isArray(deck.vocab) ? deck.vocab : [])) {
    if (!v || typeof v !== 'object') continue;
    const pid = v._presetId || null;
    const ws = pid ? presetWs : (deck.wordStats || {});
    const schon = pid ? gesehen : eigene;
    let alle = true, irgendwas = false;
    for (const m of Object.keys(SUF)) {
      for (const suf of STAENDE[m]) {
        const k = statKeyFor(v.de, v.en, suf, pid), s = ws[k];
        if (!s || schon.has(k)) continue;
        schon.add(k);
        summe[m].p += _anteil(s.asked); summe[m].c += _anteil(s.correct);
      }
      const w = wortScore(ws, v, SUF[m], pid);
      if (w.mastered) z.sicherJe[m]++; else alle = false;
      if (w.gefragt) irgendwas = true;
    }
    z.woerter++;
    if (alle) z.sicher++;
    else if (irgendwas) z.angefangen++;
  }
  for (const m of Object.keys(summe)) {
    const p = _n(summe[m].p);
    if (p > z.cp[m].p) z.cp[m] = { p, c: Math.min(_n(summe[m].c), p) };
  }
  return z;
}

/**
 * Vor dem Löschen einer Sammlung aufrufen (solange ihre Stände noch da sind):
 * ihre Summen wandern in SD.campaign.archiv. Gibt true zurück, wenn sich das
 * Archiv geändert hat (dann muss das Profil gespeichert werden).
 */
export function sammlungArchivieren(SD, deck) {
  if (!SD || !deck || SD._freundAnsicht) return false;
  const mode = _mode(deck);
  if (mode !== 'free' && mode !== 'training') return false;
  if (!SD.campaign || typeof SD.campaign !== 'object') SD.campaign = { claimed: [], talerSpent: 0, run: null };
  const a = archivLesen(SD.campaign);
  if (mode === 'training') {
    let sicher = 0;
    for (const d of ['erkennen', 'schmieden', 'verzaubern']) { try { sicher += _n(uvTrainProgress(deck, d).mastered); } catch (e) {} }
    if (!sicher) return false;
    a.trSicher += sicher;
  } else {
    const z = _deckZahlen(deck, SD.globalPresetStats?.wordStats || {});
    const leer = !z.woerter && MODI.every((m) => !z.cp[m].p);
    if (leer) return false;
    a.decks += 1;
    a.woerter += z.woerter;
    a.sicher += z.sicher;
    a.serie = Math.max(a.serie, z.serie);
    for (const m of Object.keys(SUF)) a.sicherJe[m] += z.sicherJe[m];
    for (const m of MODI) { a.cp[m].p += z.cp[m].p; a.cp[m].c += z.cp[m].c; }
  }
  SD.campaign.archiv = a;
  return true;
}

/**
 * Alle Kennzahlen eines Stands (eigener oder Freund) — nur Zahlen. jahr (14.12.2026):
 * nur Sammlungen und Probetests dieses Schuljahrs; Gelöschte (Archiv) haben kein Jahr
 * und zählen nur in der Gesamtsicht.
 */
export function statistikZahlen(SD, jahr = null) {
  const sj = jahr == null ? null : schuljahrVon(SD);
  const imJahr = (ts) => !sj || jahrZu(sj, ts) === jahr;
  const decks = Object.values((SD && SD.decks) || {}).filter((d) => d && typeof d === 'object' && imJahr(d.createdAt));
  const presetWs = SD?.globalPresetStats?.wordStats || {};
  const a = archivLesen(sj ? null : SD && SD.campaign);
  const z = {
    woerter: a.woerter, sicher: a.sicher, serie: a.serie,
    jetzt: { woerter: 0, sicher: 0, angefangen: 0 },
    sicherJe: { ...a.sicherJe },
    cp: Object.fromEntries(MODI.map((m) => [m, { ...a.cp[m] }])),
    sammlungen: a.decks, geloescht: a.decks, fertig: 0, offen: 0,
  };
  const gesehen = new Set();
  for (const d of decks) {
    if (_mode(d) !== 'free') continue;
    const dz = _deckZahlen(d, presetWs, gesehen);
    z.sammlungen++;
    if (dz.woerter && dz.sicher === dz.woerter) z.fertig++; else z.offen++;
    z.woerter += dz.woerter; z.sicher += dz.sicher; z.serie = Math.max(z.serie, dz.serie);
    z.jetzt.woerter += dz.woerter; z.jetzt.sicher += dz.sicher; z.jetzt.angefangen += dz.angefangen;
    for (const m of Object.keys(SUF)) z.sicherJe[m] += dz.sicherJe[m];
    for (const m of MODI) { z.cp[m].p += dz.cp[m].p; z.cp[m].c += dz.cp[m].c; }
  }
  z.fragen = MODI.reduce((s, m) => s + z.cp[m].p, 0);
  z.richtig = MODI.reduce((s, m) => s + z.cp[m].c, 0);
  z.quote = z.fragen ? Math.round(z.richtig / z.fragen * 100) : 0;

  // Probetests: Anzahl, beste Note, Schnitt, Fragen, die letzten 12 Noten.
  const tests = (Array.isArray(SD?.probetests) ? SD.probetests : [])
    .map((t) => ({ note: Math.round(Number(t && t.grade)), fragen: _n(t && t.questions), date: Number(t && t.date) || 0 }))
    .filter((t) => t.note >= 1 && t.note <= 6 && imJahr(t.date))
    .sort((x, y) => x.date - y.date);
  z.tests = {
    n: tests.length,
    beste: tests.length ? Math.min(...tests.map((t) => t.note)) : 0,
    schnitt: tests.length ? tests.reduce((s, t) => s + t.note, 0) / tests.length : 0,
    fragen: tests.reduce((s, t) => s + t.fragen, 0),
    verlauf: tests.slice(-12).map((t) => t.note),
  };

  // Unregelmäßige: Schmiede-Teile und Trainingsplatz-Formen (plus Archiv).
  // uvLernstand/uvTrainProgress lesen window.SD — in der Freund-Ansicht ist das der
  // Stand des Freundes (wie bisher auf dieser Seite).
  let L = null;
  try { L = uvLernstand(); } catch (e) {}
  let trSicher = a.trSicher, trGesamt = 0;
  for (const d of decks) {
    if (_mode(d) !== 'training') continue;
    for (const k of ['erkennen', 'schmieden', 'verzaubern']) {
      try { const p = uvTrainProgress(d, k); trSicher += _n(p.mastered); trGesamt += _n(p.total); } catch (e) {}
    }
  }
  z.uv = {
    teile: L ? _n(L.totalLit) : 0, teileMax: L ? _n(L.maxLit) : 0,
    fertig: L ? _n(L.complete) : 0, auftraege: L ? _n(L.total) : 0,
    trSicher, trGesamt,
  };
  return z;
}

// ── HTML ─────────────────────────────────────────────────────────────
// Neugestaltung 30.11.2026 (Nutzer: „Auswertung ok, Design passt nicht“): je
// Abschnitt EINE Tafel statt vieler umrandeter Kacheln, Ringe statt Balken,
// Begriffe wie im Spiel (Vokabeln, Rechtschreibung, Aussprache, Probetest).

/** Zahl, die beim Öffnen hochzählt (nur Zahlen — auch aus fremden Ständen). */
export const zahlHTML = (n) => `<span class="fs-z" data-zahl="${_n(n)}">${_fmt(n)}</span>`;
const _zahl = zahlHTML;
const _du = (ich, wert, einheit = '') => ich ? `<div class="fs-du">du ${_fmt(_n(wert))}${einheit}</div>` : '';
const _q = (c, p) => (p ? Math.round(c / p * 100) : 0);
const _plural = (n, eins, viele) => (n === 1 ? eins : viele);

/**
 * Ring (Kreisdiagramm): teile = [[Anteil 0…1, CSS-Farbe], …] ab 12 Uhr im
 * Uhrzeigersinn, der Rest bleibt Spur. mitte = HTML in der Mitte. gr = s|m|l.
 */
export function ringHTML(teile, mitte, gr = 'm') {
  let start = 0;
  const boegen = teile.map(([a, ton]) => {
    const len = Math.max(0, Math.min(100 - start, (Number(a) || 0) * 100));
    const s = start;
    start += len;
    if (len < 0.05) return '';
    return `<circle class="fs-ring-bogen" cx="50" cy="50" r="40" pathLength="100" style="stroke:${ton}"`
      + ` data-l="${len.toFixed(2)}" data-s="${s.toFixed(2)}" stroke-dasharray="${len.toFixed(2)} 100" stroke-dashoffset="${(-s).toFixed(2)}"/>`;
  }).join('');
  return `<div class="fs-ring fs-ring--${gr}"><svg viewBox="0 0 100 100" aria-hidden="true"><g transform="rotate(-90 50 50)">`
    + `<circle class="fs-ring-spur" cx="50" cy="50" r="40"/>${boegen}</g>`
    + `<circle class="fs-ring-rand" cx="50" cy="50" r="47"/><circle class="fs-ring-rand" cx="50" cy="50" r="33"/></svg>`
    + `<div class="fs-ring-mitte">${mitte}</div></div>`;
}

/** Kennzahl ohne eigenen Rahmen: Symbol, Zahl, Beschriftung (in einer Tafel).
 *  Symbol seit 16.12.2026 in 42 statt 28 px (Nutzer: „die Icons sind auch recht klein“). */
export function statHTML(icon, zahl, label, duHTML = '') {
  return `<div class="fs-stat">${iconHTML(icon, 42)}<span class="fs-stat-zahl">${zahl}</span>`
    + `<span class="fs-stat-lbl">${label}</span>${duHTML}</div>`;
}

/**
 * Wessen Werte gezeigt werden (16.12.2026, Nutzer: beim Freund nicht „Deine Bilanz“,
 * „So lernst du“): null = eigenes Profil, sonst der Name des Freundes. Liefert die
 * Titel in Du-Form oder mit seinem Namen („Mias Bilanz“, „So lernt Mia“). Der Name
 * kommt aus einem fremden Konto und wird darum maskiert.
 */
export function werTexte(name) {
  if (name == null) return { gen: 'Deine', lernt: 'So lernst du' };
  const n = String(name).trim() || 'Freund';
  const e = n.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  return { gen: /(s|ß|x|z|ce)$/i.test(n) ? `${e}’` : `${e}s`, lernt: `So lernt ${e}` };
}

/**
 * Waagerechter Balken (1.12.2026, Nutzer: Bilanz „nicht verständlich“): teile =
 * [[Anteil 0…1, CSS-Farbe], …] nebeneinander, der Rest bleibt Spur. Balken lassen
 * sich untereinander besser vergleichen als einzelne Ringe.
 */
export function balkenHTML(teile, klein = false) {
  const t = teile.filter(([a]) => Number(a) > 0.0005).map(([a, ton]) => {
    const b = (Math.min(1, Number(a)) * 100).toFixed(1);
    return `<i data-breite="${b}" style="width:${b}%;background:${ton}"></i>`;
  }).join('');
  return `<div class="fs-balken${klein ? ' fs-balken--s' : ''}">${t}</div>`;
}

/** Runder Knopf zum Auf- und Zuklappen: nur er sinkt beim Antippen ein (data-press). */
export const knopfHTML = () => '<span class="fs-knopf" data-press aria-hidden="true"></span>';

/**
 * Einklappbarer Abschnitt: Symbol, Titel, rechts der Knopf. kurz (14.12.2026): die
 * wichtigste Zahl, solange er zu ist — so sagt schon die Übersicht etwas.
 */
export function klappAbschnitt(id, icon, titel, inner, offen, kurz = '') {
  return `<details class="fs-klapp" data-klapp="${id}"${offen ? ' open' : ''}><summary class="fs-abschnitt">`
    + `<span class="fs-abschnitt-ic">${iconHTML(icon, 28)}</span><span class="fs-abschnitt-titel">${titel}</span>`
    + `${kurz ? `<span class="fs-abschnitt-kurz">${kurz}</span>` : ''}${knopfHTML()}</summary><div class="fs-klapp-inhalt">${inner}</div></details>`;
}

// Wörter: sicher gelernt · am Üben · noch neu als Balken mit Legende darunter.
// „Sicher“ zählt ein Wort erst, wenn es in allen drei Übungsarten sitzt (_deckZahlen).
function _woerterBlock(woerter, sicher, angefangen, duHTML = '', gen = 'Deine') {
  const neu = Math.max(0, woerter - sicher - angefangen);
  const a = (x) => (woerter ? x / woerter : 0);
  const eintrag = (cls, n, text) => `<div><span class="fs-legende3-z"><b class="fs-punkt${cls}"></b>${_zahl(n)}</span><span>${text}</span></div>`;
  return `<div class="fs-tafel-kopf"><span>${gen} Wörter</span><span>${_fmt(woerter)} insgesamt</span></div>`
    + balkenHTML([[a(sicher), 'var(--p-ok)'], [a(angefangen), 'var(--p-lila)']])
    + `<div class="fs-legende3">${eintrag(' fs-punkt--ok', sicher, 'sicher')}${eintrag(' fs-punkt--lila', angefangen, 'am Üben')}${eintrag('', neu, 'noch neu')}</div>`
    + duHTML
    + `<div class="fs-fuss">${iconHTML('star', 14)}<span>Sicher heißt: in allen drei Übungsarten gelernt.</span></div>`;
}

// Kopf der Bilanz (Profil und Deck-Statistik): drei Kennzahlen nebeneinander,
// darunter ein Balken richtig/falsch. Ersetzt Ring + Textspalte, die auf dem
// Handy eng umbrach (1.12.2026, Nutzer: „kein Space bei deiner Bilanz“).
function _antwortenBlock(fragen, richtig, serie, ich) {
  const falsch = Math.max(0, fragen - richtig);
  const quote = _q(richtig, fragen);
  const kz = `<div class="fs-stats">`
    + statHTML('chart', _zahl(fragen), _plural(fragen, 'Antwort', 'Antworten'), _du(ich, ich && ich.fragen))
    + statHTML('target', `${_zahl(quote)}%`, 'richtig', _du(ich, ich && ich.quote, '%'))
    + statHTML('flame', _zahl(serie), 'Beste Serie', _du(ich, ich && ich.serie))
    + `</div>`;
  if (!fragen) return kz;
  return kz + `<div class="fs-trenn"></div><div class="fs-tafel-kopf"><span>Richtig und falsch</span></div>`
    + balkenHTML([[richtig / fragen, 'var(--p-ok)'], [falsch / fragen, 'var(--p-falsch)']])
    + `<div class="fs-balken-lbl"><span><b class="fs-punkt fs-punkt--ok"></b><b>${_zahl(richtig)}</b> richtig</span>`
    + `<span><b>${_zahl(falsch)}</b> falsch<b class="fs-punkt fs-punkt--falsch"></b></span></div>`;
}

// Sammlungen als Reihe: je fertige eine Krone (golden wie in der Liste), je offene ein
// leerer Platz (14.12.2026). Sehr viele: der Rest als Zahl.
const KRONEN_MAX = 32;
function _sammlungenBlock(z) {
  const alle = z.fertig + z.offen;
  if (!alle) return '';
  const platz = (n, cls, inhalt) => `<span class="fs-krone${cls}">${inhalt}</span>`.repeat(n);
  const f = Math.min(z.fertig, KRONEN_MAX), o = Math.min(z.offen, KRONEN_MAX - f), rest = alle - f - o;
  return `<div class="fs-trenn"></div><div class="fs-tafel-kopf"><span>Sammlungen</span><span>${_fmt(z.fertig)} von ${_fmt(alle)} geschafft</span></div>`
    + `<div class="fs-kronen">${platz(f, ' fs-krone--da', iconHTML('crown', 14))}${platz(o, '', '')}${rest ? `<b>+${_fmt(rest)}</b>` : ''}</div>`;
}

/** Die Zahl hinter dem Titel zugeklappter Abschnitte. */
export function kurzWerte(z) {
  const best = _staerke(z);
  return {
    bilanz: z.fragen ? `${z.quote}% richtig` : '',
    lernen: best ? `Stärke: ${best.name}` : '',
    probetest: z.tests.n ? `Schnitt ${z.tests.schnitt.toFixed(1).replace('.', ',')}` : '',
    uv: z.uv.teileMax ? `${_fmt(z.uv.teile)} von ${_fmt(z.uv.teileMax)} Teilen` : '',
  };
}

/** „Deine Bilanz": wie viel, wie gut, wie viele Wörter sicher. gen: siehe werTexte. */
export function bilanzHTML(z, ich, gen = 'Deine') {
  const j = z.jetzt;
  const duW = ich ? `<div class="fs-du">du ${_fmt(ich.jetzt.sicher)} von ${_fmt(ich.jetzt.woerter)} sicher</div>` : '';
  const woerter = j.woerter
    ? `<div class="fs-trenn"></div>${_woerterBlock(j.woerter, j.sicher, j.angefangen, duW, gen)}`
    : `<div class="fs-trenn"></div><div class="fs-leer">Noch keine Wörter</div>`;
  const altW = Math.max(0, z.woerter - j.woerter), altS = Math.max(0, z.sicher - j.sicher);
  const archiv = z.geloescht
    ? `<div class="fs-fuss">${iconHTML('box', 14)}<span>Dazu ${_fmt(altW)} ${_plural(altW, 'Wort', 'Wörter')} aus ${_fmt(z.geloescht)} gelöschten ${_plural(z.geloescht, 'Sammlung', 'Sammlungen')}, ${_fmt(altS)} davon sicher</span></div>`
    : '';
  return `<div class="fs-tafel">${_antwortenBlock(z.fragen, z.richtig, z.serie, ich)}${woerter}${_sammlungenBlock(z)}${archiv}</div>`;
}

/** Eine Übungsart als Zeile: Name, Prozent rechts, Balken, Unterzeile. Seit 16.12.2026
 *  steht das Symbol groß in einer Kachel in der Farbe der Übungsart (Nutzer: Icons
 *  „recht klein“) — Vokabeln Mint, Rechtschreibung Flieder, Aussprache Rosa. */
const _ART_TON = { book: 'var(--p-mint)', pencil: 'var(--p-lila)', mic: 'var(--p-rosa)', test: 'var(--p-gold)' };
export function artZeileHTML(icon, name, anteil, prozentHTML, sub, extra = '') {
  return `<span class="fs-art-kachel" style="background:${_ART_TON[icon] || 'var(--p-lila)'}">${iconHTML(icon, 28)}</span>`
    + `<div class="fs-art-text"><div class="fs-art-kopf"><span class="fs-art-name"><span>${name}</span></span>`
    + `${extra}<b class="fs-art-pct">${prozentHTML}</b></div>`
    + balkenHTML(anteil == null ? [] : [[anteil, 'var(--p-ok)']], true)
    + `<div class="fs-art-sub">${sub}</div></div>`;
}

const ARTEN = [
  { m: 'vocab', icon: 'book', name: 'Vokabeln' },
  { m: 'spelling', icon: 'pencil', name: 'Rechtschreibung' },
  { m: 'pronounce', icon: 'mic', name: 'Aussprache' },
  { m: 'mixed_vocab', icon: 'test', name: 'Probetest' },
];
// „So lernst du“ neu (18.12.2026, Nutzer: „Vokabeln 100 %, 49 sicher. Und Rechtschreibung
// am besten, und da ist 90 % … so lernst du, das checkt man gar nicht … ein bisschen cooler
// … dass man es halt mehr versteht“). Vorher standen Prozent richtiger Antworten und sichere
// Wörter in einer Zeile, und „am besten“ zählte nur Arten ab 10 Antworten — eine Art mit
// 3 von 3 zeigte 100 %, war aber nicht „am besten“. Jetzt:
// - je Art zehn Kästchen: „9 von 10 richtig“ (abgerundet, 10 nur bei wirklich allen);
// - unter WERTUNG_AB Antworten steht „Noch wenig geübt“ statt einer Wertung;
// - „Stärke“ und „Mehr üben“ gibt es nur, wenn mindestens zwei Arten gewertet sind und
//   sie sich unterscheiden — dieselbe Zahl, die man sieht, entscheidet;
// - darunter klein die genauen Zahlen und wie viele Wörter in dieser Art gelernt sind.
const WERTUNG_AB = 10;
const _zehntel = (c, p) => (!p ? 0 : c >= p ? 10 : Math.floor(c / p * 10));
function _wertung(z) {
  const gewertet = ARTEN.filter((a) => a.m !== 'mixed_vocab' && z.cp[a.m].p >= WERTUNG_AB);
  if (gewertet.length < 2) return { staerke: null, ueben: null };
  const q = (a) => z.cp[a.m].c / z.cp[a.m].p;
  const reihe = [...gewertet].sort((x, y) => q(y) - q(x) || z.cp[y.m].p - z.cp[x.m].p);
  const oben = reihe[0], unten = reihe[reihe.length - 1];
  if (_zehntel(z.cp[oben.m].c, z.cp[oben.m].p) === _zehntel(z.cp[unten.m].c, z.cp[unten.m].p)) return { staerke: null, ueben: null };
  return { staerke: oben, ueben: unten };
}
const _staerke = (z) => _wertung(z).staerke;

/** „So lernst du": je Übungsart zehn Kästchen „x von 10 richtig“, Stärke und was noch geübt werden kann. */
export function faehigkeitenHTML(z) {
  const { staerke, ueben } = _wertung(z);
  // Probetests haben ihren eigenen Abschnitt; hier stehen sie nur, wenn es noch Zahlen
  // aus den früheren Prüfungen je Sammlung gibt (sonst stand immer „Noch nicht geübt“).
  const zeilen = ARTEN.filter((a) => a.m !== 'mixed_vocab' || z.cp[a.m].p).map((a) => {
    const { p, c } = z.cp[a.m];
    const zt = _zehntel(c, p);
    const wenig = p > 0 && p < WERTUNG_AB;
    const marke = staerke === a ? `<span class="fs-best fs-best--klein">${iconHTML('star', 14)}Stärke</span>`
      : ueben === a ? `<span class="fs-best fs-best--klein fs-best--ueben">${iconHTML('target', 14)}Mehr üben</span>`
      : wenig ? '<span class="fs-best fs-best--klein fs-best--wenig">Noch wenig geübt</span>' : '';
    const kaesten = `<div class="fs-zehn${wenig ? ' is-wenig' : ''}" aria-hidden="true">`
      + Array.from({ length: 10 }, (_, i) => `<i${i < zt ? ' class="an"' : ''}></i>`).join('') + '</div>';
    const gelernt = SUF[a.m] ? ` · ${_fmt(z.sicherJe[a.m])} ${_plural(z.sicherJe[a.m], 'Wort', 'Wörter')} gelernt` : '';
    const haupt = p ? `<b>${zt} von 10</b> richtig` : 'Noch nicht geübt';
    const sub = p ? `${_fmt(c)} von ${_fmt(p)} ${_plural(p, 'Antwort', 'Antworten')} richtig${gelernt}` : '';
    return `<div class="fs-art"><span class="fs-art-kachel" style="background:${_ART_TON[a.icon] || 'var(--p-lila)'}">${iconHTML(a.icon, 28)}</span>`
      + `<div class="fs-art-text"><div class="fs-art-kopf"><span class="fs-art-name"><span>${a.name}</span></span>${marke}</div>`
      + `<div class="fs-zehn-zeile">${p ? kaesten : ''}<span class="fs-zehn-text">${haupt}</span></div>`
      + `${sub ? `<div class="fs-art-sub">${sub}</div>` : ''}</div></div>`;
  }).join('');
  return `<div class="fs-tafel"><div class="fs-tafel-kopf"><span>Richtige Antworten je Übungsart</span></div>${zeilen}`
    + `<div class="fs-fuss">${iconHTML('star', 14)}<span>Ab ${WERTUNG_AB} Antworten zählt eine Übungsart für die Stärke.</span></div></div>`;
}

// Noten-Verlauf als Linie: oben Note 1, unten Note 6, je Test ein Punkt.
const _notenTon = (n) => (n <= 2 ? 'var(--p-ok)' : n <= 4 ? 'var(--p-gold-hell)' : 'var(--p-falsch)');
function _notenVerlauf(noten) {
  const y = (n) => 8 + (n - 1) / 5 * 84;
  const x = (i) => (noten.length === 1 ? 50 : 4 + i / (noten.length - 1) * 92);
  const linien = [1, 2, 3, 4, 5, 6].map((n) => `<div class="fs-verlauf-linie" style="top:${y(n)}%"><span>${n}</span></div>`).join('');
  const pfad = noten.length > 1
    ? `<svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><polyline points="${noten.map((n, i) => `${x(i).toFixed(2)},${y(n).toFixed(2)}`).join(' ')}"/></svg>`
    : '';
  const punkte = noten.map((n, i) => `<span class="fs-pkt" style="left:${x(i).toFixed(2)}%;top:${y(n).toFixed(2)}%;background:${_notenTon(n)}">${n}</span>`).join('');
  return `<div class="fs-verlauf">${linien}<div class="fs-verlauf-feld">${pfad}${punkte}</div></div>`
    + `<div class="fs-verlauf-achse"><span>älter</span><span>neuer</span></div>`;
}

/** Probetest: Anzahl, beste Note, Schnitt und der Verlauf der letzten Noten. gen: siehe werTexte. */
export function probetestZahlenHTML(z, gen = 'Deine') {
  const t = z.tests;
  if (!t.n) return '<div class="fs-tafel"><div class="fs-leer">Noch keine Probetests gemacht.</div></div>';
  const schnitt = t.schnitt.toFixed(1).replace('.', ',');
  return `<div class="fs-tafel"><div class="fs-stats">`
    + statHTML('trophy', String(t.beste), 'Beste Note')
    + statHTML('chart', schnitt, 'Schnitt')
    + statHTML('test', _zahl(t.n), _plural(t.n, 'Test', 'Tests'))
    + `</div><div class="fs-trenn"></div>`
    + `<div class="fs-tafel-kopf"><span>${gen} Noten</span><span>${_fmt(t.fragen)} ${_plural(t.fragen, 'Frage', 'Fragen')}</span></div>`
    + `${_notenVerlauf(t.verlauf)}</div>`;
}

/** Formen: geschmiedete Teile, fertige Werkstücke, sichere Formen. */
export function uvZahlenHTML(z) {
  const u = z.uv;
  if (!u.teile && !u.trSicher && !u.trGesamt) {
    return '<div class="fs-tafel"><div class="fs-leer">Noch nicht geübt</div></div>';
  }
  return `<div class="fs-tafel"><div class="fs-held">`
    + ringHTML([[u.teileMax ? u.teile / u.teileMax : 0, 'var(--p-lila)']], `<b>${_zahl(u.teile)}</b><small>von ${_fmt(u.teileMax)}</small>`, 'm')
    + `<div class="fs-held-text"><div class="fs-held-titel">Teile geschmiedet</div>`
    + `<div class="fs-held-lbl">in der Schmiede</div></div></div><div class="fs-trenn"></div>`
    + `<div class="fs-stats fs-stats--2">${statHTML('sword', _zahl(u.fertig), _plural(u.fertig, 'Werkstück fertig', 'Werkstücke fertig'))}`
    + `${statHTML('star', _zahl(u.trSicher), _plural(u.trSicher, 'Form trainiert', 'Formen trainiert'))}</div></div>`;
}

/** Deck-Statistik (Vokabeln → Sammlung → Statistik): Übersicht über eine Sammlung. */
export function deckUebersichtHTML(deck) {
  const d = _deckZahlen(deck || {}, window.SD?.globalPresetStats?.wordStats || {});
  const fragen = MODI.reduce((s, m) => s + d.cp[m].p, 0);
  const richtig = MODI.reduce((s, m) => s + d.cp[m].c, 0);
  return `<div class="fs-tafel vm-uebersicht">${_antwortenBlock(fragen, richtig, d.serie, null)}`
    + `<div class="fs-trenn"></div>${_woerterBlock(d.woerter, d.sicher, d.angefangen)}</div>`;
}

// ── Einklappen merken + Hochzählen ───────────────────────────────────

const _KEY = 'fs_offen_v1';
function _offenLesen() { try { return JSON.parse(localStorage.getItem(_KEY) || 'null'); } catch (e) { return null; } }
/** Ist ein Abschnitt offen? Ohne gemerkten Stand gilt der Standard. */
export function abschnittOffen(id, standard) {
  const o = _offenLesen();
  return o && typeof o === 'object' && id in o ? !!o[id] : standard;
}
function _offenMerken(id, offen) {
  try { const o = _offenLesen() || {}; o[id] = offen ? 1 : 0; localStorage.setItem(_KEY, JSON.stringify(o)); } catch (e) {}
}

// Hochzählen und Füllen der Ringe (30.11.2026, Nutzer: „ruckelt“): stufenlos per
// requestAnimationFrame statt in 8 Sprüngen, und jede Zahl behält von Anfang an
// die Breite ihres Endwerts — vorher wuchs der Text Ziffer für Ziffer und schob
// die Nachbarn bei jedem Schritt zur Seite.
const DAUER = 800;
const _aus = (x) => 1 - Math.pow(1 - x, 3);
const _laeufe = new Map();   // Element → { setze(f), t0 }
let _raf = 0;
const _ruhig = () => { try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return false; } };

function _bild(t) {
  for (const [el, l] of _laeufe) {
    if (l.t0 == null) l.t0 = t;
    const f = _aus(Math.min(1, (t - l.t0) / DAUER));
    if (!el.isConnected) { _laeufe.delete(el); continue; }
    l.setze(f);
    if (f >= 1) _laeufe.delete(el);
  }
  _raf = _laeufe.size ? requestAnimationFrame(_bild) : 0;
}

function _animieren(root) {
  if (_ruhig() || !root) return;
  const zahlen = [...root.querySelectorAll('[data-zahl]')].filter((el) => Number(el.dataset.zahl) > 0);
  // Erst alle Breiten messen, dann schreiben (sonst rechnet der Browser je Zahl neu).
  zahlen.forEach((el) => { el.style.minWidth = ''; });
  const breiten = zahlen.map((el) => el.getBoundingClientRect().width);
  zahlen.forEach((el, i) => {
    if (breiten[i]) el.style.minWidth = breiten[i].toFixed(1) + 'px';
    const zahl = Number(el.dataset.zahl);
    _laeufe.set(el, { setze: (f) => { el.textContent = _fmt(zahl * f); } });
  });
  root.querySelectorAll('.fs-ring-bogen').forEach((el) => {
    const l = Number(el.dataset.l) || 0, s = Number(el.dataset.s) || 0;
    _laeufe.set(el, { setze: (f) => {
      el.setAttribute('stroke-dasharray', `${(l * f).toFixed(2)} 100`);
      el.setAttribute('stroke-dashoffset', (-s * f).toFixed(2));
    } });
  });
  root.querySelectorAll('[data-breite]').forEach((el) => {
    const b = Number(el.dataset.breite) || 0;
    _laeufe.set(el, { setze: (f) => { el.style.width = (b * f).toFixed(2) + '%'; } });
  });
  root.querySelectorAll('[data-hoehe]').forEach((el) => {
    const h = Number(el.dataset.hoehe) || 0;
    _laeufe.set(el, { setze: (f) => { el.style.height = (h * f).toFixed(2) + '%'; } });
  });
  for (const l of _laeufe.values()) { if (l.t0 == null) l.setze(0); }
  if (!_raf && _laeufe.size) _raf = requestAnimationFrame(_bild);
}

/** Zahlen in root hochzählen (Deck-Statistik). */
export function zahlenAnimieren(root) { _animieren(root); }

/** Nach dem Einsetzen der Seite: offene Abschnitte zählen hoch, Klappen wird gemerkt. */
export function statistikBinden(host) {
  if (!host) return;
  host.querySelectorAll('details.fs-klapp').forEach((d) => {
    if (d.open) _animieren(d);
    d.addEventListener('toggle', () => {
      _offenMerken(d.dataset.klapp, d.open);
      if (d.open) _animieren(d);
    });
  });
}
