// src/modules/profil-statistik.js
// Profil-Statistik (Wunsch des Nutzers, 30.11.2026): Statt langer Listen je
// Sammlung zeigt das Profil zusammengefasste Werte über den ganzen Verlauf,
// also wie viel, wie gut und wie man lernt. Die Abschnitte lassen sich
// einklappen, die Zahlen zählen beim Öffnen im 8-fps-Takt hoch.
// Die Details je Wort stehen weiter in der Deck-Statistik (Vokabeln → Sammlung
// → Statistik).
//
// Gelöschte Sammlungen zählen weiter: Beim Löschen wandern ihre Summen in
// SD.campaign.archiv (Gesamt-Zähler, keine Wörter, nur Zahlen). Das Feld steht
// in der Whitelist von sync.js (_campaignFrom).

import { wortScore } from './stats.js';
import { iconHTML } from './pixel-icons.js';
import { aufTakt } from './ui-takt.js';
import { uvLernstand, uvTrainProgress } from './irregular-game.js';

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

// Zahlen EINER Vokabel-Sammlung (für die Anzeige und fürs Archiv).
function _deckZahlen(deck, presetWs) {
  const z = { woerter: 0, sicher: 0, angefangen: 0, sicherJe: { vocab: 0, spelling: 0, pronounce: 0 }, cp: {}, serie: 0 };
  const cpd = (deck.categoryProgress && typeof deck.categoryProgress === 'object') ? deck.categoryProgress : {};
  for (const m of MODI) {
    const x = cpd[m] || {};
    z.cp[m] = { p: _n(x.played), c: Math.min(_n(x.correct), _n(x.played)) };
    z.serie = Math.max(z.serie, _n(x.bestStreak));
  }
  for (const v of (Array.isArray(deck.vocab) ? deck.vocab : [])) {
    if (!v || typeof v !== 'object') continue;
    const pid = v._presetId || null;
    const ws = pid ? presetWs : (deck.wordStats || {});
    let alle = true, irgendwas = false;
    for (const m of Object.keys(SUF)) {
      const w = wortScore(ws, v, SUF[m], pid);
      if (w.mastered) z.sicherJe[m]++; else alle = false;
      if (w.gefragt) irgendwas = true;
    }
    z.woerter++;
    if (alle) z.sicher++;
    else if (irgendwas) z.angefangen++;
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

/** Alle Kennzahlen eines Stands (eigener oder Freund) — nur Zahlen. */
export function statistikZahlen(SD) {
  const decks = Object.values((SD && SD.decks) || {}).filter((d) => d && typeof d === 'object');
  const presetWs = SD?.globalPresetStats?.wordStats || {};
  const a = archivLesen(SD && SD.campaign);
  const z = {
    woerter: a.woerter, sicher: a.sicher, serie: a.serie,
    jetzt: { woerter: 0, sicher: 0, angefangen: 0 },
    sicherJe: { ...a.sicherJe },
    cp: Object.fromEntries(MODI.map((m) => [m, { ...a.cp[m] }])),
    sammlungen: a.decks, geloescht: a.decks,
  };
  for (const d of decks) {
    if (_mode(d) !== 'free') continue;
    const dz = _deckZahlen(d, presetWs);
    z.sammlungen++;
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
    .filter((t) => t.note >= 1 && t.note <= 6)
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

const _zahl = (n) => `<span data-zahl="${_n(n)}">${_fmt(n)}</span>`;
const _du = (ich, wert, einheit = '') => ich ? `<div class="fs-du">du ${_fmt(wert)}${einheit}</div>` : '';
function _kachel(icon, n, label, gold, duHTML = '') {
  return `<div class="fs-kachel${gold ? ' is-gold' : ''}"><div class="fs-kachel-kopf">${iconHTML(icon, 28)}`
    + `<span class="fs-kachel-zahl">${_zahl(n)}</span></div><div class="fs-kachel-lbl">${label}</div>${duHTML}</div>`;
}
const _balken = (pct, ton) => `<div class="fs-balken"><i class="fs-balken--${ton}" data-breite="${Math.max(0, Math.min(100, Math.round(pct)))}" style="width:${Math.max(0, Math.min(100, Math.round(pct)))}%"></i></div>`;

/** Einklappbarer Abschnitt: Kopf wie bisher (Symbol, Titel, Linie) plus Pfeil. */
export function klappAbschnitt(id, icon, titel, inner, offen) {
  return `<details class="fs-klapp" data-klapp="${id}"${offen ? ' open' : ''}><summary class="fs-abschnitt">`
    + `<span class="fs-abschnitt-ic">${iconHTML(icon, 28)}</span><span class="fs-abschnitt-titel">${titel}</span>`
    + `<span class="fs-abschnitt-linie"></span><span class="fs-pfeil">${iconHTML('chevron', 14)}${iconHTML('chevronUpLight', 14)}</span>`
    + `</summary><div class="fs-klapp-inhalt">${inner}</div></details>`;
}

/** „Deine Bilanz": wie viel, wie gut, wie viele Wörter sicher. */
export function bilanzHTML(z, ich) {
  const j = z.jetzt;
  const neu = Math.max(0, j.woerter - j.sicher - j.angefangen);
  const anteil = (x) => (j.woerter ? x / j.woerter * 100 : 0);
  const wortstand = j.woerter
    ? `<div class="fs-lauf"><div class="fs-lauf-kopf"><span>Deine Wörter jetzt</span><span>${_fmt(j.woerter)}</span></div>`
      + `<div class="fs-stapel"><i class="fs-stapel--sicher" data-breite="${anteil(j.sicher).toFixed(2)}" style="width:${anteil(j.sicher)}%"></i>`
      + `<i class="fs-stapel--uebung" data-breite="${anteil(j.angefangen).toFixed(2)}" style="width:${anteil(j.angefangen)}%"></i></div>`
      + `<div class="fs-legende"><span><b class="fs-punkt fs-stapel--sicher"></b>${_zahl(j.sicher)} sicher</span>`
      + `<span><b class="fs-punkt fs-stapel--uebung"></b>${_zahl(j.angefangen)} in Übung</span>`
      + `<span><b class="fs-punkt"></b>${_zahl(neu)} neu</span></div></div>`
    : '';
  const archiv = z.geloescht
    ? `<div class="fs-gescheitert">${iconHTML('box', 14)}inklusive ${_fmt(z.geloescht)} gelöschter ${z.geloescht === 1 ? 'Sammlung' : 'Sammlungen'}</div>`
    : '';
  return `<div class="fs-rekord">
      <span class="fs-rekord-ic">${iconHTML('chart', 42)}</span>
      <div class="fs-rekord-text"><div class="fs-rekord-kicker">Fragen beantwortet</div>
        <div class="fs-rekord-wert">${_zahl(z.fragen)}</div>${_du(ich, ich && ich.fragen)}</div>
      <span class="fs-rekord-chip">${iconHTML('target', 14)}<span>${_zahl(z.quote)}% richtig</span></span>
    </div>
    <div class="fs-kacheln">
      ${_kachel('check', z.sicher, 'Wörter sicher', true, _du(ich, ich && ich.sicher))}${_kachel('flame', z.serie, 'Beste Serie', false, _du(ich, ich && ich.serie))}${_kachel('book', z.woerter, 'Wörter', false, _du(ich, ich && ich.woerter))}
    </div>${wortstand}${archiv}`;
}

/** „So lernst du": Trefferquote und sichere Wörter je Übungsart, dazu die Stärke. */
export function faehigkeitenHTML(z) {
  const ARTEN = [
    { m: 'vocab', icon: 'check', name: 'Wählen' },
    { m: 'spelling', icon: 'pencil', name: 'Schreiben' },
    { m: 'pronounce', icon: 'mic', name: 'Sprechen' },
    { m: 'mixed_vocab', icon: 'orb', name: 'Gemischt' },
  ];
  const q = (m) => (z.cp[m].p ? Math.round(z.cp[m].c / z.cp[m].p * 100) : 0);
  // Stärke: beste Quote unter den Übungsarten mit mindestens 10 Fragen.
  const kandidaten = ARTEN.filter((a) => a.m !== 'mixed_vocab' && z.cp[a.m].p >= 10);
  const staerke = kandidaten.sort((x, y) => q(y.m) - q(x.m))[0];
  const kopf = staerke
    ? `<div class="fs-staerke">${iconHTML('star', 14)}Deine Stärke: ${staerke.name}</div>` : '';
  const zeilen = ARTEN.map((a) => {
    const p = z.cp[a.m].p;
    const sub = `${_fmt(p)} ${p === 1 ? 'Frage' : 'Fragen'}` + (SUF[a.m] ? ` · ${_fmt(z.sicherJe[a.m])} Wörter sicher` : '');
    return `<div class="fs-karte"><div class="fs-karte-kopf"><span class="fs-art-ic">${iconHTML(a.icon, 28)}</span>`
      + `<div class="fs-karte-text"><div class="fs-karte-titel">${a.name}</div><div class="fs-karte-sub">${sub}</div></div>`
      + `<span class="fs-prozent">${_zahl(q(a.m))}%</span></div>${_balken(q(a.m), 'lila')}</div>`;
  }).join('');
  return (z.fragen ? kopf : '') + zeilen;
}

/** Probetest: Anzahl, beste Note, Schnitt und der Verlauf der letzten Noten. */
export function probetestZahlenHTML(z) {
  const t = z.tests;
  if (!t.n) return '<div class="fs-leer">Noch keine Probetests durchgeführt.</div>';
  const ton = (n) => (n <= 2 ? 'var(--p-ok)' : n <= 4 ? 'var(--p-gold-hell)' : 'var(--p-falsch)');
  const saeulen = t.verlauf.map((n) => `<div class="fs-note-saeule"><i data-hoehe="${(7 - n) / 6 * 78}" style="height:${(7 - n) / 6 * 78}%;background:${ton(n)}"></i><span>${n}</span></div>`).join('');
  const schnitt = t.schnitt.toFixed(1).replace('.', ',');
  return `<div class="fs-kacheln">
      <div class="fs-kachel is-gold"><div class="fs-kachel-kopf">${iconHTML('trophy', 28)}<span class="fs-kachel-zahl">${t.beste}</span></div><div class="fs-kachel-lbl">Beste Note</div></div>
      <div class="fs-kachel"><div class="fs-kachel-kopf">${iconHTML('chart', 28)}<span class="fs-kachel-zahl">${schnitt}</span></div><div class="fs-kachel-lbl">Schnitt</div></div>
      ${_kachel('test', t.n, t.n === 1 ? 'Test' : 'Tests', false)}
    </div>
    <div class="fs-lauf"><div class="fs-lauf-kopf"><span>Deine Noten</span><span>${_fmt(t.fragen)} Fragen</span></div>
      <div class="fs-noten">${saeulen}</div></div>`;
}

/** Unregelmäßige: geschmiedete Teile, fertige Werkstücke, sichere Formen. */
export function uvZahlenHTML(z) {
  const u = z.uv;
  if (!u.teile && !u.trSicher && !u.trGesamt) {
    return '<div class="fs-leer">Noch nicht geübt — leg im Tab „Unregelmäßige“ einen Schmiede-Auftrag an.</div>';
  }
  const pct = u.teileMax ? u.teile / u.teileMax * 100 : 0;
  return `<div class="fs-kacheln">
      ${_kachel('hammer', u.teile, 'Teile', true)}${_kachel('sword', u.fertig, 'Werkstücke', false)}${_kachel('check', u.trSicher, 'Formen sicher', false)}
    </div>
    <div class="fs-lauf"><div class="fs-lauf-kopf"><span>Die Schmiede</span><span>${_fmt(u.teile)} / ${_fmt(u.teileMax)}</span></div>${_balken(pct, 'lila')}</div>`;
}

/** Deck-Statistik (Vokabeln → Sammlung → Statistik): Übersicht über eine Sammlung. */
export function deckUebersichtHTML(deck) {
  const d = _deckZahlen(deck || {}, window.SD?.globalPresetStats?.wordStats || {});
  const fragen = MODI.reduce((s, m) => s + d.cp[m].p, 0);
  const richtig = MODI.reduce((s, m) => s + d.cp[m].c, 0);
  const quote = fragen ? Math.round(richtig / fragen * 100) : 0;
  const z = { jetzt: { woerter: d.woerter, sicher: d.sicher, angefangen: d.angefangen } };
  const neu = Math.max(0, d.woerter - d.sicher - d.angefangen);
  const anteil = (x) => (d.woerter ? x / d.woerter * 100 : 0);
  return `<div class="fs-kacheln vm-uebersicht">
      ${_kachel('chart', fragen, 'Fragen', false)}${_kachel('target', quote, '% richtig', true)}${_kachel('flame', d.serie, 'Beste Serie', false)}
    </div>
    <div class="fs-lauf"><div class="fs-lauf-kopf"><span>Wörter</span><span>${_fmt(z.jetzt.woerter)}</span></div>
      <div class="fs-stapel"><i class="fs-stapel--sicher" style="width:${anteil(d.sicher)}%"></i><i class="fs-stapel--uebung" style="width:${anteil(d.angefangen)}%"></i></div>
      <div class="fs-legende"><span><b class="fs-punkt fs-stapel--sicher"></b>${_zahl(d.sicher)} sicher</span>
      <span><b class="fs-punkt fs-stapel--uebung"></b>${_zahl(d.angefangen)} in Übung</span>
      <span><b class="fs-punkt"></b>${_zahl(neu)} neu</span></div></div>`;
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

const SCHRITTE = 8;            // 8 Takte à 125 ms = 1 s
const _laeufe = new Set();
let _taktDa = false;
const _ruhig = () => { try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return false; } };

function _tick() {
  for (const l of _laeufe) {
    l.i++;
    const f = 1 - Math.pow(1 - Math.min(1, l.i / SCHRITTE), 3);
    l.el.textContent = _fmt(l.zahl * f);
    if (l.i >= SCHRITTE || !l.el.isConnected) _laeufe.delete(l);
  }
}

function _animieren(root) {
  if (_ruhig() || !root) return;
  if (!_taktDa) { aufTakt(_tick); _taktDa = true; }
  root.querySelectorAll('[data-zahl]').forEach((el) => {
    const zahl = Number(el.dataset.zahl) || 0;
    if (!zahl) return;
    el.textContent = '0';
    _laeufe.add({ el, zahl, i: 0 });
  });
  // Balken füllen sich nicht (Wunsch 14.10.2026: „braucht man nicht“).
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
