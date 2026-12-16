// src/modules/irregular-game.js
// Gestaltwandler — eigenständige UV-Engine (unregelmäßige Verben) für den
// Schülermodus. KEIN Deck, KEINE Schulart/Klasse: die Verben werden vom Kind in
// Sternbilder/Stationen befüllt (irregular-verbs.js, SD.uvFills).
//
// Schmiede-Modell: jede Station hat zwei Waffen (Stahl = Simple Past, Gold = Past
// Participle). Jede Waffe = 5 TEILE (Slots). Zusammensetzung fest: Erkennen ×2,
// Schmieden ×2, Verzaubern ×1 — die Reihenfolge ist grob zufällig, aber FIX pro
// Waffe (deterministisch geseedet), mit der Regel: Verzaubern nur in Teil 3–5.
// Jeder Teil ist ein eigener „aufleuchtbarer" Slot mit eigenem Stat-Suffix
// (_past_s0 … _pp_s4) in SD.globalPresetStats (presetId 'irregular-verbs').

import { startGame } from './game.js';
import { effectivePct, statKeyFor } from './stats.js';
import { UV_MASTERY_MIN_ATTEMPTS, MASTERY_THRESHOLD } from './config.js';
import { irregularAsVocab, getConstellations, IRREGULAR_PRESET_ID, UV_TRAIN_SUF, verbsByEns, forgeObject, objektName, slotSuffix, VERB_MAX_NUTZUNG } from './irregular-verbs.js';

export const SLOTS_PER_FORM = 5;
// Die drei Disziplinen (Icon + Name) — von ui.js/game.js für Label/% genutzt.
export const FORGE_DISC = {
  erkennen:   { icon: '🔍', name: 'Erkennen' },
  schmieden:  { icon: '🔨', name: 'Schmieden' },
  verzaubern: { icon: '🪄', name: 'Verzaubern' },
};

function _ws() { return window.SD?.globalPresetStats?.wordStats || {}; }
function _slotSuf(which, i) { return `_${which}_s${i}`; }   // which = 'past' | 'pp'
// Stat-Schlüssel eines Verbs in einem Schmiede-Teil — mit der Nutzung dieser Station (Formen ×3:
// 2./3. Nutzung _n2/_n3). Trainings-Verben haben keine Nummer, ihr Suffix bleibt unverändert.
const _key = (v, suf) => statKeyFor(v.de, v.en, slotSuffix(v, suf), IRREGULAR_PRESET_ID);

// Kleiner deterministischer PRNG → stabile, aber je Waffe unterschiedliche Anordnung.
function _seeded(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Die 5 Disziplinen-Slots einer Waffe (deterministisch, jede Waffe anders).
// Erkennen ×2, Schmieden ×2, Verzaubern ×1. Feste Regeln: Teil 1 IMMER Erkennen
// (man erkennt die Form zuerst), Verzaubern nur in Slot 2–4 (= Teil 3–5), der Rest
// (1× Erkennen, 2× Schmieden) zufällig auf die übrigen Slots.
export function weaponSlots(cIdx, which) {
  const rnd = _seeded(((cIdx + 1) * 73856093) ^ (which === 'pp' ? 19349663 : 0));
  const slots = new Array(SLOTS_PER_FORM);
  slots[0] = 'erkennen';                       // Teil 1 immer Erkennen
  const vPos = 2 + Math.floor(rnd() * 3);      // Verzaubern nur Teil 3–5
  slots[vPos] = 'verzaubern';
  const rest = ['erkennen', 'schmieden', 'schmieden'];
  for (let i = rest.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [rest[i], rest[j]] = [rest[j], rest[i]]; }
  let r = 0;
  for (let i = 1; i < SLOTS_PER_FORM; i++) if (i !== vPos) slots[i] = rest[r++];
  return slots;
}

// ── Slot-Zustand ──────────────────────────────────────────────────────────────
// Gemeistert in der SCHMIEDE/im TRAINING: eigene, niedrigere Abfrage-Schwelle
// (UV_MASTERY_MIN_ATTEMPTS statt MASTERY_MIN_ATTEMPTS). Ein Waffenteil verlangt
// alle 10 Verben × 5 Teile — mit der Vokabel-Schwelle wären das ~150 richtige
// Antworten je Waffe; die Quote (EMA ≥ 90 %) bleibt unverändert streng.
function _uvMastered(s) {
  return !!s && Math.floor(s.asked || 0) >= UV_MASTERY_MIN_ATTEMPTS && effectivePct(s) >= MASTERY_THRESHOLD;
}

// Ein Slot „leuchtet", wenn jedes Verb der Gruppe in diesem Slot-Suffix sitzt.
export function starLit(verbs, suf) {
  const ws = _ws();
  return verbs.length > 0 && verbs.every((v) => _uvMastered(ws[_key(v, suf)]));
}
export function starProgress(verbs, suf) {
  const ws = _ws(); let m = 0;
  verbs.forEach((v) => { if (_uvMastered(ws[_key(v, suf)])) m++; });
  return { mastered: m, total: verbs.length };
}

// Hat das Kind diese Verbform schon geübt? Schmiede-Slots (_past_s0…) UND
// Trainingsplatz (_tr_…) zusammen — die Kampagne zieht ihre 🌀-Verben danach aus,
// damit der Kampf Wiederholung bleibt und keine Erstbegegnung ist.
export function uvFormPracticed(v, which, minAsked = 2) {
  const ws = _ws();
  for (let n = 1; n <= VERB_MAX_NUTZUNG; n++) for (let i = 0; i < SLOTS_PER_FORM; i++) {   // jede Nutzung zählt
    const s = ws[_key({ de: v.de, en: v.en, nr: n }, _slotSuf(which, i))];
    if (s && Math.floor(s.asked || 0) >= minAsked) return true;
  }
  // Trainingsplatz: der Stand liegt je Deck (deck.wordStats).
  for (const deck of Object.values(window.SD?.decks || {})) {
    if (deck.mode !== 'training' || !deck.wordStats) continue;
    for (const disc in UV_TRAIN_SUF) {
      const s = deck.wordStats[statKeyFor(v.de, v.en, UV_TRAIN_SUF[disc][which], IRREGULAR_PRESET_ID)];
      if (s && Math.floor(s.asked || 0) >= minAsked) return true;
    }
  }
  return false;
}

// Teilpunkte EINER Stat aus dem EMA (0..1) + ob sie als gemeistert gilt — die
// Kern-Rechnung hinter _slotScore, auch für Pro-Wort-Listen (uvTrainWords) genutzt.
function _itemScore(s) {
  if (!s || !s.asked) return { score: 0, mastered: false };
  const asked = s.asked;
  if (_uvMastered(s)) return { score: 1, mastered: true };
  const pct = effectivePct(s);
  if (asked >= 1) return { score: Math.max(0, (pct - 0.5) * 2) * Math.min(asked / UV_MASTERY_MIN_ATTEMPTS, 1) * 0.85, mastered: false };
  return { score: 0, mastered: false };
}

// Fortschritt eines Slots als SCORE (Teilpunkte je Verb aus dem EMA) — EXAKT die
// Rechnung wie der In-Game-Balken, damit Übersicht und Spiel denselben % zeigen.
function _slotScore(verbs, suf, ws = _ws()) {
  let score = 0, mastered = 0;
  for (const v of verbs) {
    const r = _itemScore(ws[_key(v, suf)]);
    score += r.score; if (r.mastered) mastered++;
  }
  return { score, mastered, total: verbs.length };
}

// Eine Form ist fertig, wenn alle 5 Slot-Teile leuchten.
export function formComplete(c, which) {
  return weaponSlots(c.idx, which).every((_, i) => starLit(c.verbs, _slotSuf(which, i)));
}

// Freischaltung: jede vom Kind SELBST angelegte Station (= jeder Befüll-Auftrag)
// ist sofort spielbar — kein Vorab-Freispielen der vorigen Station nötig. Innerhalb
// einer Form bleiben die Schritte trotzdem der Reihe nach gestaffelt (constellationStars).
export function constellationUnlocked(idx) {
  return idx >= 0 && idx < getConstellations().length;
}
export function formUnlocked(idx) { return constellationUnlocked(idx); }

// Zustand aller 10 Slot-Teile (5 je Form). Innerhalb einer Form werden die Teile
// der Reihe nach freigeschaltet (Teil i offen, wenn Teil i-1 fertig ist).
// ── Nur Gold (Nutzer 16.12.2026: „Stahl und Gold weglassen … einfach 5 Steps … beides
// abgefragt“, Auswahl „Gemischt in jeder Runde“, alter Stand „Niemand verliert was“) ──
// Eine Station schmiedet EIN goldenes Teil in 5 Schritten. Jede Runde fragt jedes Verb in
// einer der beiden Formen — gemischt: im einen Schritt Verb 1 Simple Past, Verb 2 Past
// Participle …, im nächsten umgekehrt, so kommt jedes Verb in beiden dran. Gespeichert wird
// wie bisher unter _past_s{i} bzw. _pp_s{i}. Ein Verb sitzt in Schritt i, wenn EINE der
// beiden Formen dort sitzt — so zählt alles, was früher als Stahl ODER Gold geschmiedet wurde.
export function schrittForm(c, i, en) {
  const j = Math.max(0, c.verbs.findIndex((v) => v.en === en));
  return (j + i + c.idx) % 2 ? 'pp' : 'past';
}
function _sitzt(ws, v, i) {
  return _uvMastered(ws[_key(v, _slotSuf('past', i))]) || _uvMastered(ws[_key(v, _slotSuf('pp', i))]);
}
export function schrittLit(verbs, i) {
  const ws = _ws();
  return verbs.length > 0 && verbs.every((v) => _sitzt(ws, v, i));
}
// Fortschritt eines Schritts (Teilpunkte je Verb, die bessere der beiden Formen).
function _schrittScore(verbs, i, ws = _ws()) {
  let score = 0, mastered = 0;
  for (const v of verbs) {
    const a = _itemScore(ws[_key(v, _slotSuf('past', i))]), b = _itemScore(ws[_key(v, _slotSuf('pp', i))]);
    score += Math.max(a.score, b.score);
    if (a.mastered || b.mastered) mastered++;
  }
  return { score, mastered, total: verbs.length };
}

// Die 5 Schritte einer Station, der Reihe nach freigeschaltet (Schritt i offen, wenn i-1 fertig).
export function constellationStars(c) {
  let prevLit = true;
  return weaponSlots(c.idx, 'past').map((disc, i) => {
    const lit = schrittLit(c.verbs, i);
    const st = { i, discipline: disc, lit, unlocked: formUnlocked(c.idx) && prevLit, prog: _schrittScore(c.verbs, i) };
    prevLit = lit;
    return st;
  });
}
export function constellationComplete(c) {
  return constellationStars(c).every((s) => s.lit);
}

export function uvMap() {
  return getConstellations().map((c) => ({
    c,
    unlocked: constellationUnlocked(c.idx),
    complete: constellationComplete(c),
    stars: constellationStars(c),
  }));
}

// ── Runde starten ───────────────────────────────────────────────────────────
function _enterUV(c) {
  window.isUV = true;
  window._uvConstellation = c;
  window._uvTrain = null;          // Stations-Runde ≠ Trainingsplatz (uvProgress-Routing)
  if (typeof window.VOCAB === 'undefined') window.VOCAB = [];
  window.VOCAB.length = 0;
  c.verbs.map(irregularAsVocab).forEach((v) => window.VOCAB.push(v));
}

// Alt-Pfad (Einzel-Stern-Tap) entfällt im Slot-Modell — Stub für Kompatibilität
// (window.startConstellationStar wird im Render nicht mehr verdrahtet).
export function startConstellationStar() {}

// Eine Waffe (Form) schmieden: spielt das AKTUELLE Teil (erstes offenes, noch nicht
// fertige; sonst das letzte offene → Wiederholung). Eine Runde = EINE Disziplin;
// die Aufgabentypen werden je Frage zufällig gewählt (game.js bDisc).
export function startConstellationForm(cIdx) {
  const c = getConstellations()[cIdx]; if (!c) return;
  const steps = constellationStars(c);
  let slot = steps.find((s) => s.unlocked && !s.lit);
  if (!slot) slot = [...steps].reverse().find((s) => s.unlocked) || steps[0];
  if (!slot) return;
  _enterUV(c);
  // plan: je Verb die Form dieses Schritts, ihr Stat-Suffix und ob das Verb hier schon sitzt
  // (auch über die andere Form — dann fällt es aus der Runde wie ein gemeistertes).
  const ws = _ws(), plan = {};
  for (const v of c.verbs) {
    const which = schrittForm(c, slot.i, v.en);
    plan[v.en] = { which, suf: _slotSuf(which, slot.i), fertig: _sitzt(ws, v, slot.i) };
  }
  // wdh = Teil war schon fertig (Wiederholung) → am Ende keine Teil-Meldung (uvTeilMeldung).
  window._uvStar = { slot: slot.i, discipline: slot.discipline, plan, wdh: !!slot.lit };
  startGame('uvslot');
}

// Meldung, wenn ein Schmiede-Teil 100 % erreicht (F-93): welches Teil von wie
// vielen und wann das Werkstück ins Profil kommt; mit dem letzten Teil „fertig“.
// Vorher stand nach JEDEM Teil „100 % erreicht! … gemeistert“ — bei 4 von 5 hielt
// man das Werkstück für fertig. null = keine Stations-Runde oder Wiederholung.
// Artikel und Mehrzahl je Objekt, damit der Satz stimmt.
const _ARTIKEL = { schwert: 'das', axt: 'die', ruestung: 'die', handschuhe: 'die', stiefel: 'die',
  // Formen ×3 (16.12.2026)
  umhangruestung: 'die', kettenhemd: 'das', armschienen: 'die', krallenhandschuhe: 'die', runenarmbaender: 'die',
  fluegelstiefel: 'die', beinschienen: 'die', spornstiefel: 'die', stachelstiefel: 'die',
  mondamulett: 'das', sonnenscheibe: 'die', wolfszahnkette: 'die', kristallherz: 'das',
  halsband: 'das', gloeckchen: 'das', pfeife: 'die' };
const _MEHRZAHL = new Set(['handschuhe', 'stiefel', 'armschienen', 'krallenhandschuhe', 'runenarmbaender', 'fluegelstiefel', 'beinschienen', 'spornstiefel', 'stachelstiefel']);
export function uvTeilMeldung() {
  const star = window._uvStar, c = window._uvConstellation;
  if (!star || !c || window._uvTrain || star.wdh) return null;
  const steps = constellationStars(c);
  const fertig = steps.filter((s) => s.lit).length;
  const ob = forgeObject(c.idx, 'pp');
  if (fertig >= steps.length && ob.type === 'gefaehrte') {
    return { icon: '🐾', title: 'Gefährte freigespielt!', body: `Alle ${steps.length} Teile geschafft! Dein Gefährte wartet jetzt im Profil unter Ausrüstung.`, ok: 'Super!', fertigIdx: c.idx };
  }
  const name = objektName(ob.type, 'pp');
  const art = _ARTIKEL[ob.type] || 'der', viele = _MEHRZAHL.has(ob.type);
  // Mit Artikel: „der Schillernde Gefährte" (nicht „der Schillernder …").
  const mitArtikel = `${art} ${name.replace(/^Schillernder /, 'Schillernde ')}`;
  if (fertig >= steps.length) {
    return { fertigIdx: c.idx, icon: '🏆', title: `${name} fertig!`, body: `Alle ${steps.length} Teile geschafft! ${mitArtikel[0].toUpperCase()}${mitArtikel.slice(1)} ${viele ? 'warten' : 'wartet'} jetzt im Profil unter Ausrüstung.`, ok: 'Super!' };
  }
  const rest = steps.length - fertig;
  return { icon: '⚒️', title: `Teil ${fertig} von ${steps.length} geschmiedet!`, body: `Noch ${rest} ${rest === 1 ? 'Teil' : 'Teile'}, dann ${viele ? 'kommen' : 'kommt'} ${mitArtikel} ins Profil.`, ok: 'Weiter' };
}

// ── Trainingsplatz: eine Disziplin über ALLE Verben eines Trainings-Decks ────
// (eigene _tr_-Stats — der Schmiede-Fortschritt bleibt unberührt). Seit 28.10.2026
// liegen sie JE DECK in deck.wordStats (Cloud: word_stats mit deck_id), nicht mehr
// global — ein neues Deck startet bei 0, Löschen/Zurücksetzen trifft nur dieses Deck.
function _trWs(deck) { return (deck && deck.wordStats) || {}; }
// Deck.vocab hält nur {de,en}; die Formen kommen aus IRREGULAR_VERBS (verbsByEns).
// deck.uvForms steuert die geübten Formen: 'past' = nur Simple Past, 'pp' = nur
// Past Participle, 'both' = beide, 'open' = nach Reset noch nicht gewählt,
// null/undefined = Legacy (beide).
export function uvTrainForms(deck) {
  if (deck && deck.uvForms === 'past') return ['past'];
  if (deck && deck.uvForms === 'pp') return ['pp'];
  return ['past', 'pp'];
}

export function startUvTraining(deckId, disc) {
  if (!UV_TRAIN_SUF[disc]) return;
  const deck = window.SD && window.SD.decks ? window.SD.decks[deckId] : null;
  if (!deck) return;
  if (deck.uvForms === 'open') {
    window.esAlert?.({ icon: '⏱', title: 'Erst Formen wählen', body: 'Wähl auf der Karte erst die Formen.' });
    return;
  }
  const verbs = verbsByEns((deck.vocab || []).map((v) => v.en));
  if (!verbs.length) {
    window.esAlert?.({ icon: '🎯', title: 'Keine Verben', body: 'In diesem Trainings-Deck stecken keine unregelmäßigen Verben.' });
    return;
  }
  window.isUV = true;
  window._uvConstellation = null;
  window._uvStar = null;
  window._uvTrain = { deckId, disc, forms: uvTrainForms(deck) };
  if (typeof window.VOCAB === 'undefined') window.VOCAB = [];
  window.VOCAB.length = 0;
  verbs.map(irregularAsVocab).forEach((v) => window.VOCAB.push(v));
  startGame('uvtrain');
}

// Trainings-Fortschritt eines Decks je Disziplin — in FORM-Einheiten gerechnet
// (total = Verben × gewählte Formen), damit die Prozente mathematisch stimmen:
// ein „Beide Formen"-Deck mit fertigem Past steht bei 50 %, nicht bei 0 %.
// score = Teilpunkte je Verb (EXAKT dieselbe _slotScore-Rechnung wie der Live-
// Balken im Spiel, s. uvProgress) statt nur ganz-oder-gar-nicht — sonst steht die
// Fortschritt-Seite nach ein paar Runden noch bei 0 %, obwohl schon geübt wurde.
export function uvTrainProgress(deck, disc) {
  const sufs = UV_TRAIN_SUF[disc];
  const forms = uvTrainForms(deck);
  const verbs = verbsByEns(((deck && deck.vocab) || []).map((v) => v.en));
  const ws = _trWs(deck);
  let score = 0, mastered = 0, total = 0;
  for (const w of forms) {
    const r = _slotScore(verbs, sufs[w], ws);
    score += r.score; mastered += r.mastered; total += r.total;
  }
  return { score, mastered, total };
}

// Pro-Verb-Liste für den Trainingsplatz (Fortschritt-Seite, aufklappbar): score
// (Teilpunkte, wie die Vokabel-Wortliste den Balken füllt) + gemeisterte Disziplinen
// (Erkennen/Schmieden/Verzaubern) über die gewählten Formen je Verb als x/y-Text.
export function uvTrainWords(deck) {
  const ws = _trWs(deck);
  const forms = uvTrainForms(deck);
  const verbs = verbsByEns(((deck && deck.vocab) || []).map((v) => v.en));
  const discs = Object.keys(FORGE_DISC);
  const total = discs.length * forms.length;
  return verbs.map((v) => {
    let score = 0, mastered = 0;
    for (const disc of discs) {
      const sufs = UV_TRAIN_SUF[disc];
      for (const w of forms) {
        const r = _itemScore(ws[statKeyFor(v.de, v.en, sufs[w], IRREGULAR_PRESET_ID)]);
        score += r.score; if (r.mastered) mastered++;
      }
    }
    return { de: v.de, en: v.en, score, mastered, total };
  });
}

// Ein Trainings-Deck braucht MINDESTENS so viele Verben, nach oben offen (Wunsch
// 28.10.2026 — vorher genau 10). Weniger ginge zu leicht: jedes Deck bringt je
// Disziplin einen Taler.
export const UV_TRAIN_MIN = 10;

/**
 * Einmal-Umstellung: Trainings-Stände von global (SD.globalPresetStats) in die
 * Decks (deck.wordStats) kopieren — eigener Stand je Deck.
 *
 * - Jedes Deck bekommt den bisherigen Stand seiner Verben × gewählten Formen.
 *   Steckt ein Verb in zwei Decks, bekommen beide ihn (nichts geht verloren).
 * - Decks im Zustand 'open' (nach Zurücksetzen) bekommen nichts — sie stehen auf 0.
 * - Nur Decks von VOR der Umstellung: ein später neu angelegtes Deck startet bei 0,
 *   auch wenn ein Gerät mit alter App-Version die globalen Keys zurückschreibt.
 * - Schon vorhandene Deck-Stände werden nie überschrieben → beliebig oft ausführbar.
 * - Die globalen _tr_-Keys löscht diese Funktion NICHT; das macht der Aufrufer erst,
 *   wenn die Deck-Stände sicher in der Cloud sind (ui.js _uvTrainStatsUmziehen).
 *
 * Rückgabe: { decks: Ids der Decks mit neu kopierten Ständen, globalKeys: alle
 * globalen _tr_-Keys (zum späteren Löschen) }.
 */
const _TR_GLOBAL = '|' + IRREGULAR_PRESET_ID + '_tr_';
const _TR_JE_DECK_SEIT = Date.UTC(2026, 9, 29);   // 29.10.2026
export function migrateUvTrainStats(sd) {
  sd = sd || window.SD;
  const gws = (sd && sd.globalPresetStats && sd.globalPresetStats.wordStats) || {};
  const globalKeys = Object.keys(gws).filter((k) => k.includes(_TR_GLOBAL));
  const decks = [];
  if (!globalKeys.length) return { decks, globalKeys };
  for (const deck of Object.values((sd && sd.decks) || {})) {
    if ((deck.mode || 'free') !== 'training' || deck.uvForms === 'open') continue;
    if ((deck.createdAt || 0) >= _TR_JE_DECK_SEIT) continue;
    if (!deck.wordStats) deck.wordStats = {};
    let n = 0;
    for (const v of verbsByEns((deck.vocab || []).map((x) => x.en))) {
      for (const disc in UV_TRAIN_SUF) {
        for (const w of uvTrainForms(deck)) {
          const key = statKeyFor(v.de, v.en, UV_TRAIN_SUF[disc][w], IRREGULAR_PRESET_ID);
          if (gws[key] && !deck.wordStats[key]) { deck.wordStats[key] = { ...gws[key] }; n++; }
        }
      }
    }
    if (n) decks.push(deck.id);
  }
  return { decks, globalKeys };
}

// ── Live-Fortschritt im Spiel (progressForCurrentMode in game.js) ────────────
// Slot-Runde → genau das aktive Teil-Suffix. Fallback: ganze Waffe.
export function uvProgress() {
  const verbs = (window.VOCAB || []).filter((v) => v.forms);
  const tr = window._uvTrain;
  if (tr && UV_TRAIN_SUF[tr.disc]) {   // Trainingsplatz: die gewählten Formen der Disziplin
    const sufs = UV_TRAIN_SUF[tr.disc];
    let score = 0, mastered = 0, total = 0;
    const ws = _trWs(window.SD?.decks?.[tr.deckId]);   // Stand des Trainings-Decks
    for (const w of (tr.forms || ['past', 'pp'])) {
      const r = _slotScore(verbs, sufs[w], ws);
      score += r.score; mastered += r.mastered; total += r.total;
    }
    return { score, mastered, total };
  }
  const star = window._uvStar;
  if (star && star.slot != null) return _schrittScore(verbs, star.slot);   // aktuelles Teil (= Amboss-%)
  return { score: 0, mastered: 0, total: 0 };
}

// Pro-Wort-Liste der Station: alle drei Formen und in wie vielen der 5 Teile das Verb sitzt.
export function constellationWords(c) {
  const ws = _ws();
  return c.verbs.map((v) => {
    let m = 0;
    for (let i = 0; i < SLOTS_PER_FORM; i++) if (_sitzt(ws, v, i)) m++;
    return { de: v.de, en: v.en, past: v.past, pp: v.pp, mastered: m, total: SLOTS_PER_FORM };
  });
}
// Die Verben des aktuellen Teils: Form dieses Teils und ob es schon sitzt (Amboss-Karte).
export function schrittVerben(c, i) {
  const ws = _ws();
  return c.verbs.map((v) => ({ en: v.en, which: schrittForm(c, i, v.en), sitzt: _sitzt(ws, v, i) }));
}

// ── Selbstheilung: verwaiste Stations-Slot-Stats ─────────────────────────────
// Slot-Stats (…|irregular-verbs_past_s0 … _pp_s4) von Verben, die in KEINER
// aktuellen Station stecken, sind Waisen: Beim Auftrag-Löschen älterer Versionen
// war der Cloud-Delete fire-and-forget — schlug er fehl, blieben gemeisterte
// Slots in der Cloud. Ein neuer Auftrag mit denselben Verben stünde sofort auf
// „fertig" (auch in der Freund-Ansicht). Räumt lokal auf und liefert die Keys
// für den Cloud-Delete. Trainingsplatz-Stats (_tr_…) bleiben unberührt.
export function uvPruneOrphanSlotStats() {
  const SD = window.SD;
  if (!SD || !Array.isArray(SD.uvFills)) return [];
  const ws = SD.globalPresetStats?.wordStats;
  if (!ws) return [];
  const valid = new Set();
  for (const c of getConstellations())
    for (const v of c.verbs)
      for (const which of ['past', 'pp'])
        for (let i = 0; i < SLOTS_PER_FORM; i++)
          valid.add(_key(v, _slotSuf(which, i)));
  const slotMuster = new RegExp('\\|' + IRREGULAR_PRESET_ID + '_(past|pp)_s\\d+(_n\\d+)?$');   // auch 2./3. Nutzung
  const orphans = Object.keys(ws).filter((k) => slotMuster.test(k) && !valid.has(k));
  for (const k of orphans) delete ws[k];
  return orphans;
}

// ── Lernstand-Übersicht (Kopfzeile der Schmiede) ─────────────────────────────
export function uvLernstand() {
  const map = uvMap();
  let complete = 0, totalLit = 0, scoreSum = 0, scoreMax = 0;
  const rows = map.map((m) => {
    const lit = m.stars.filter((s) => s.lit).length;   // 0..5
    totalLit += lit;
    if (m.complete) complete++;
    // %-Wert über die SCORE-Teilpunkte aller 5 Teile (wie die Deck-%): so wächst
    // die Anzeige mit jedem geübten Verb, statt erst zu springen, wenn ein ganzer
    // Schritt (= alle Verben gemeistert) fertig ist.
    const score = m.stars.reduce((s, st) => s + ((st.prog && st.prog.score) || 0), 0);
    const smax = m.stars.reduce((s, st) => s + ((st.prog && st.prog.total) || 0), 0);
    scoreSum += score; scoreMax += smax;
    const scorePct = smax > 0 ? Math.min(100, Math.round((score / smax) * 100)) : 0;
    return { idx: m.c.idx, name: m.c.name, cefr: m.c.cefr, count: m.c.verbs.length, lit, total: SLOTS_PER_FORM, scorePct, complete: m.complete, unlocked: m.unlocked, words: constellationWords(m.c) };
  });
  const scorePct = scoreMax > 0 ? Math.min(100, Math.round((scoreSum / scoreMax) * 100)) : 0;
  return { total: map.length, complete, totalLit, maxLit: map.length * SLOTS_PER_FORM, scorePct, rows };
}
