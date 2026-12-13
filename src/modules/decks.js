// src/modules/decks.js
import { effectivePct, statKeyFor, wortScore } from './stats.js';
import { markDirty, deleteCloudDeck, deleteCloudWordStats, deleteCloudPresetStats, saveDeck } from './sync.js';
import { commitDirty } from './dialog.js';
import { iconHTML } from './pixel-icons.js';
import { schuljahrVon, jahrGruppen } from './schuljahr.js';
import { schuljahrKnopfHTML, jahrZeileHTML } from './schuljahr-ansicht.js';
import { TALER_MIN_WOERTER } from './campaign-balance.js';
import { weichUmbauen } from './klapp-anim.js';
import { sammlungArchivieren } from './profil-statistik.js';
import { namenPrompt, pruefeEintrag, eintragFehlerText, fehlerSatz, liveUebersetzen } from './pruefen.js';

// ────────────────────────────────────────────────
//  UI STATE
// ────────────────────────────────────────────────
let _expandedDeckId = null;
// Schuljahre auf- oder zugeklappt ({ 2026: true }) — nur für diese Sitzung, kein
// gespeichertes Feld. Ohne Eintrag: das aktive Jahr offen, die anderen zu.
const _jahrOffen = {};
let _dragState = null;

// ────────────────────────────────────────────────
//  CORE DECK OPERATIONS
// ────────────────────────────────────────────────
export function activeDeck() {
  const SD = window.SD;
  return SD.activeDeckId ? SD.decks[SD.activeDeckId] : null;
}

// Modus eines Decks (altes Deck ohne Feld = 'free').
export function deckMode(deck) {
  return (deck && deck.mode) || 'free';
}

// Aktives Deck für einen Modus: gemerktes Deck (SD.activeDeckByMode), sonst das
// erste Deck dieses Modus, sonst null. Lazy — übersteht Cloud-Load 1:1 (das Feld
// wird dort nicht mitgeladen und hier bei Bedarf neu aufgebaut).
export function activeDeckIdForMode(mode) {
  const SD = window.SD;
  const remembered = SD.activeDeckByMode && SD.activeDeckByMode[mode];
  if (remembered && SD.decks[remembered] && deckMode(SD.decks[remembered]) === mode) return remembered;
  const ids = _getSortedDeckIds(mode);
  return ids.length ? ids[0] : null;
}

// Synchronisiert die Compatibility-Spiegel (SD.wordStats etc.) mit dem aktiven Deck
export function syncMirrorFromActiveDeck(sd) {
  if (window._draftDeck) return;
  sd = sd || window.SD;
  if (typeof window.VOCAB !== 'undefined') window.VOCAB.length = 0;
  const deck = sd.activeDeckId ? sd.decks[sd.activeDeckId] : null;
  if (!deck) {
    sd.wordStats = {};
    sd.categoryProgress = {vocab:{played:0,correct:0,bestStreak:0},spelling:{played:0,correct:0,bestStreak:0},pronounce:{played:0,correct:0,bestStreak:0},mixed_vocab:{played:0,correct:0,bestStreak:0}};
    return;
  }
  sd.wordStats = deck.wordStats;
  sd.categoryProgress = deck.categoryProgress;
  if (typeof window.VOCAB !== 'undefined') {
    for (const v of deck.vocab) window.VOCAB.push(v);
  }
}

export function switchDeck(deckId) {
  const SD = window.SD;
  if (!SD.decks[deckId]) return;
  SD.activeDeckId = deckId;
  if (!SD.activeDeckByMode) SD.activeDeckByMode = {};
  SD.activeDeckByMode[deckMode(SD.decks[deckId])] = deckId;
  syncMirrorFromActiveDeck();
  window.persist();
}

export function createDeck(name, mode = 'free') {
  const id = 'deck_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7);
  // Sortier-Minimum nur über Decks desselben Modus → neues Deck oben in seiner Liste.
  const sameMode = Object.values(window.SD.decks).filter(d => deckMode(d) === mode);
  const minSort = sameMode.length
    ? Math.min(...sameMode.map(d => d.sortOrder != null ? d.sortOrder : (d.createdAt || 0)))
    : 10;
  window.SD.decks[id] = {
    id, name: name || 'Neue Vokabelsammlung', createdAt: Date.now(),
    vocab: [], wordStats: {},
    categoryProgress: {
      vocab: {played:0,correct:0,bestStreak:0},
      spelling: {played:0,correct:0,bestStreak:0},
      pronounce: {played:0,correct:0,bestStreak:0},
      mixed_vocab: {played:0,correct:0,bestStreak:0},
    },
    presetCategories: [],
    presetsLocked: false,
    deckPath: 'none',
    mode,
    sortOrder: minSort - 10,
    lastExam: null,
  };
  window.persist();
  return id;
}

export function deleteDeck(deckId) {
  const SD = window.SD;
  const mode = deckMode(SD.decks[deckId]);
  if (window.currentUser) deleteCloudDeck(deckId, window.currentUser.id).catch(() => {});
  delete SD.decks[deckId];
  if (SD.activeDeckByMode && SD.activeDeckByMode[mode] === deckId) SD.activeDeckByMode[mode] = null;
  if (SD.activeDeckId === deckId) {
    // Nachfolger im selben Modus wählen (sonst null → Mirror leert).
    SD.activeDeckId = activeDeckIdForMode(mode);
    if (!SD.activeDeckByMode) SD.activeDeckByMode = {};
    SD.activeDeckByMode[mode] = SD.activeDeckId;
    syncMirrorFromActiveDeck();
  }
  window.persist();
  return true;
}

export function renameDeck(deckId, newName) {
  const SD = window.SD;
  if (!SD.decks[deckId] || !newName) return;
  SD.decks[deckId].name = newName;
  window.persist();
  if (window.currentUser) {
    console.log('[decks] renameDeck', deckId, '→', newName, '| cloud-sync queued');
    markDirty('deck', deckId);
    commitDirty();
  }
}

// ────────────────────────────────────────────────
//  DECK RENDERING
// ────────────────────────────────────────────────
export function deckProgress(deck) {
  const presetWs = window.SD?.globalPresetStats?.wordStats || {};
  // Je Wort über wortScore (stats.js) — Rechtschreibung zählt dort ihre drei
  // Aufgaben (F-74), die anderen Arten wie bisher.
  function pf(suffix) {
    let score = 0, mastered = 0;
    deck.vocab.forEach(v => {
      const w = wortScore(v._presetId ? presetWs : deck.wordStats, v, suffix, v._presetId || null);
      score += w.score;
      if (w.mastered) mastered += 1;
    });
    return {score, mastered, total: deck.vocab.length};
  }
  const a = pf('_mc'), b = pf('_sp'), c = pf('_pr');
  const totalScore = (a.score + b.score + c.score) / 3;
  const totalMastered = Math.min(a.mastered, b.mastered, c.mastered);
  return {
    overallPct: deck.vocab.length > 0 ? Math.min(100, Math.round((totalScore / deck.vocab.length) * 100)) : 0,
    overallMastered: totalMastered,
    total: deck.vocab.length,
    perMode: {vocab: a, spelling: b, pronounce: c},
  };
}

// Fortschritt einer einzelnen aktiven Vorlage innerhalb eines Decks (0–100).
// Nutzt dieselbe Score-Formel wie deckProgress, aber nur über die Wörter dieser
// Vorlage (v._presetId === presetId), Stat-Quelle = globalPresetStats.
export function presetProgressPct(deck, presetId) {
  const presetWs = window.SD?.globalPresetStats?.wordStats || {};
  const words = (deck.vocab || []).filter(v => v._presetId === presetId);
  if (!words.length) return 0;
  let totalScore = 0;
  for (const suffix of ['_mc', '_sp', '_pr']) {
    for (const v of words) totalScore += wortScore(presetWs, v, suffix, presetId).score;
  }
  return Math.min(100, Math.round((totalScore / 3 / words.length) * 100));
}

// Modus-Zeile der aufgeklappten Sammlung: Name, Prozent, Balken und darunter
// „x/y gemeistert" mit dem Taler-Chip. Der Chip wechselt bei 100 % von
// grau-gestrichelt auf gold-durchgezogen — das ist der sichtbare Lohn.
// Auch für die Trainings-Decks im Reiter Formen (ui.js, seit 15.10.2026).
// Ist der Taler für deckId|art schon gebucht? Gebucht wird einmal und dauerhaft
// (campaign.claimed) — der Chip richtet sich danach, nicht nach dem schwankenden
// Live-Stand (F-C): sonst wird er nach einem Fehler wieder grau „+1 Taler", obwohl
// es keinen zweiten gibt.
export function talerGeholt(key) {
  return (window.SD?.campaign?.claimed || []).includes(key);
}

// zuKlein (W-3): Sammlung unter TALER_MIN_WOERTER — der Chip sagt „Taler ab 10 Wörtern".
export function _modusZeile(name, mod, klasse, onclick, geholt = false, zuKlein = false) {
  const total = mod.total || 0;
  const pct = total > 0 ? Math.min(100, Math.round((mod.score / total) * 100)) : 0;
  const verdient = geholt || (!zuKlein && total > 0 && mod.mastered === total);
  const chip = verdient
    ? `<span class="p-chip p-chip--gold p-chip--icon" style="flex:none">${iconHTML('coin', 14)}+1 Taler</span>`
    : `<span class="p-chip p-chip--unverdient p-chip--icon" style="flex:none">${iconHTML('coinOff', 14)}${zuKlein ? `Taler ab ${TALER_MIN_WOERTER} Wörtern` : '+1 Taler'}</span>`;
  return `<button class="p-moduszeile p-moduszeile--${klasse}" onclick="${onclick}">
    <span class="p-moduszeile-kopf">
      <span class="p-moduszeile-name">${name}</span><span class="p-moduszeile-pct">${pct}%</span>
    </span>
    <span class="p-balken p-balken--modus" style="display:block"><i style="width:${pct}%"></i></span>
    <span class="p-taler-zeile"><span>${mod.mastered}/${total} gemeistert</span>${chip}</span>
  </button>`;
}

export function renderModeSubBy(p) {
  const total = p.total || 0;
  const pct = total > 0 ? Math.min(100, Math.round((p.score / total) * 100)) : 0;
  // Taler-Marker: 100 % (alle gemeistert) = Taler freigespielt, sonst Hinweis zum Freischalten.
  const earned = total > 0 && p.mastered === total;
  const coin = earned
    ? '<span style="color:#c99700;font-weight:800;">🪙 Taler!</span>'
    : '<span style="color:#aaa;font-weight:700;">🪙 bei 100 %</span>';
  return '<span class="btn-progress-text">' + pct + '% · ' + p.mastered + '/' + total + ' gemeistert &nbsp;·&nbsp; ' + coin + '</span>' +
         '<span class="btn-progress"><span class="btn-progress-fill" style="width:' + pct + '%"></span></span>';
}

// Leerzustand im Vokabeln-Tab (keine Sammlung vorhanden): zwei große Kacheln —
// Vorlage auswählen oder eigene Sammlung anlegen. Startet direkt den jeweiligen Weg.
function _renderEmptyChooser(c) {
  const wrap = document.createElement('div');
  wrap.className = 'p-leerwahl';
  wrap.innerHTML = `
    <div class="p-leerwahl-titel">Womit möchtest du starten?</div>
    <button id="empty-preset" class="p-leerwahl-karte">
      <span class="p-leerwahl-kachel p-ton-pfirsich">${iconHTML('box', 28)}</span>
      <span class="p-wachs">
        <span class="p-leerwahl-name">Vorlage auswählen</span>
        <span class="p-leerwahl-sub">Fertige Wortgruppen nehmen und sofort starten</span>
      </span>
    </button>
    <button id="empty-custom" class="p-leerwahl-karte">
      <span class="p-leerwahl-kachel p-ton-blau">${iconHTML('pencil', 28)}</span>
      <span class="p-wachs">
        <span class="p-leerwahl-name">Eigene Sammlung anlegen</span>
        <span class="p-leerwahl-sub">Wörter selbst eingeben, einfügen oder scannen</span>
      </span>
    </button>
  `;
  c.appendChild(wrap);
  wrap.querySelector('#empty-preset').addEventListener('click', () => { if (window.newDeckPreset) window.newDeckPreset(); });
  wrap.querySelector('#empty-custom').addEventListener('click', () => { if (window.newDeckCustom) window.newDeckCustom(); });
}

// App-Tour (1.12): die Demo-Sammlung aufgeklappt zeichnen, ohne den echten
// Klappzustand zu verlieren. Gibt den bisherigen Wert zurück.
export function tourAufgeklappt(id) {
  const alt = _expandedDeckId;
  _expandedDeckId = id;
  return alt;
}

export function renderDecks(mode) {
  _ensureDocListeners();
  const SD = window.SD;
  mode = mode || SD.activeMode || 'free';
  const c = document.getElementById(mode === 'student' ? 'student-decks-container' : 'decks-container');
  if (!c) return;
  c.innerHTML = '';

  const ids = _getSortedDeckIds(mode);
  // Kopfzeile (Überschrift + Schuljahr) nur zeigen, wenn Sammlungen da sind.
  if (mode === 'free') {
    const hdr = document.getElementById('free-decks-header');
    if (hdr) hdr.style.display = (ids.length === 0) ? 'none' : 'flex';
    const sjp = document.getElementById('schuljahr-platz');
    if (sjp) sjp.innerHTML = schuljahrKnopfHTML();
  }
  // Neu/leer (Vokabeln): nur die Auswahl Vorlage / eigene Sammlung zeigen.
  if (mode === 'free' && ids.length === 0) { _renderEmptyChooser(c); return; }

  // «+ Neue Sammlung» — immer erstes Element, nicht verschiebbar
  const newBtn = document.createElement('button');
  newBtn.className = 'p-neu';
  newBtn.textContent = '+ Neue Vokabelsammlung';
  newBtn.addEventListener('click', () => window.newDeckFlow(mode));
  c.appendChild(newBtn);

  // Fertige Sammlungen (100 %) bleiben an ihrem Platz und werden golden mit Krone
  // (Nutzer 14.12.2026, ersetzt das Fach „Geschafft“ SA-1). Gibt es mehr als ein
  // Schuljahr, steht je Jahr eine Zeile zum Auf- und Zuklappen darüber: das aktive
  // offen, die anderen zu. Kampf und Probetest nutzen weiter alle Wörter.
  const prog = {};
  for (const id of ids) prog[id] = deckProgress(SD.decks[id]);
  const gruppen = jahrGruppen(mode === 'free' ? schuljahrVon(SD) : null, ids.map(id => ({ id, createdAt: SD.decks[id].createdAt })));
  const karten = (g, ziel) => g.decks.forEach(({ id }) => {
    const k = _deckKarte(id, prog[id]);
    if (g.jahr) k.dataset.jahr = g.jahr;
    ziel.appendChild(k);
  });
  if (gruppen.length === 1) { karten(gruppen[0], c); return; }
  for (const g of gruppen) {
    const offen = g.decks.some(d => d.id === _expandedDeckId) || (_jahrOffen[g.jahr] ?? g.aktiv);
    const huelle = document.createElement('div');
    huelle.className = 'sj-gruppe';
    huelle.dataset.jahr = g.jahr;
    huelle.innerHTML = jahrZeileHTML(g.jahr, offen, g.decks.length, g.decks.filter(d => istFertig(prog[d.id])).length,
      ['Sammlung', 'Sammlungen'], `toggleSchuljahr(${g.jahr})`);
    if (offen) karten(g, huelle);
    c.appendChild(huelle);
  }
}

// Eine Sammlung ist fertig, wenn alle drei Übungsarten auf 100 % stehen (nicht nach
// der gerundeten Gesamtzahl: bei vielen Wörtern stünde dort schon vorher 100 %).
const istFertig = (p) => p.total > 0 && Object.values(p.perMode).every(m => m.mastered >= p.total);

// Schuljahr auf- und zuklappen (weich wie die Karten).
export function toggleSchuljahr(jahr) {
  const alle = '#' + _activeDecksContainerId() + ' .sj-gruppe', sel = alle + '[data-jahr="' + Number(jahr) + '"]';
  weichUmbauen(alle, () => {
    const zu = document.querySelector(sel + ' > .sj-zeile')?.getAttribute('aria-expanded') === 'true';
    _jahrOffen[jahr] = !zu;
    if (zu && _expandedDeckId && document.querySelector(sel + ' [data-deck-id="' + CSS.escape(_expandedDeckId) + '"]')) _expandedDeckId = null;
    renderDecks();
  }, sel);
}

// Siegel statt „100%“ auf fertigen Karten (Vokabeln und Trainingsplatz).
export const FERTIG_SIEGEL = `<div class="p-siegel" role="img" aria-label="100 %, geschafft">${iconHTML('crown', 28)}</div>`;

// Eine Sammlungskarte (vorher direkt in renderDecks).
function _deckKarte(id, p) {
  const SD = window.SD;
  {
    const deck = SD.decks[id];
    // Freigespielte Taler dieses Decks (MC/Schreiben/Sprechen je 100 %).
    const zuKlein = deck.vocab.length < TALER_MIN_WOERTER;   // W-3: keine Taler unter 10 Wörtern
    const talerEarned = [[p.perMode.vocab, 'mc'], [p.perMode.spelling, 'sp'], [p.perMode.pronounce, 'pr']]
      .filter(([m, k]) => talerGeholt(id + '|' + k) || (!zuKlein && m.total > 0 && m.mastered === m.total)).length;
    const isActive = id === SD.activeDeckId;
    const isExpanded = id === _expandedDeckId;
    const fertig = istFertig(p);
    const pct = fertig ? 100 : Math.min(99, p.overallPct);
    const dt = new Date(deck.createdAt);
    const dateStr = dt.toLocaleDateString('de-DE', {day: '2-digit', month: '2-digit', year: 'numeric'});
    const card = document.createElement('div');
    card.className = 'p-sammlung' + (isExpanded ? ' is-offen' : '') + (isActive ? ' is-aktiv' : '') + (fertig ? ' is-fertig' : '');
    card.dataset.deckId = id;
    const artChip = deck.deckPath === 'preset'
      ? '<span class="p-chip p-chip--vorlage">Vorlage</span>'
      : deck.deckPath === 'custom' ? '<span class="p-chip p-chip--eigene">Eigene</span>' : '';
    const talerChip = talerEarned === 3
      ? `<span class="p-chip p-chip--gold p-chip--icon">${iconHTML('coin', 14)}3/3 Taler</span>`
      : zuKlein && !talerEarned
        ? `<span class="p-chip p-chip--unverdient p-chip--icon">${iconHTML('coinOff', 14)}Taler ab ${TALER_MIN_WOERTER} Wörtern</span>`
        : `<span class="p-chip p-chip--unverdient p-chip--icon">${iconHTML('coinOff', 14)}${talerEarned}/3 Taler</span>`;
    card.innerHTML = `
      <div class="p-sammlung-kopf">
        <div class="p-wachs">
          <div class="p-sammlung-name">${window.escHtml(deck.name)}</div>
          <div class="p-sammlung-meta"><span class="p-sammlung-datum">${dateStr} · </span>${deck.vocab.length} Wörter</div>
          <div class="p-sammlung-chips">${artChip}${talerChip}</div>
        </div>
        <div class="p-sammlung-rechts">
          ${fertig ? FERTIG_SIEGEL : `<div class="p-sammlung-pct">${pct}%</div>`}
          <div class="p-chevron">${iconHTML('chevron', 14)}${iconHTML('chevronUpLight', 14)}</div>
        </div>
      </div>
      <div class="p-balken"><i style="width:${pct}%"></i></div>
      ${isExpanded ? `
      <div class="p-modi">
        ${_modusZeile('Vokabeln', p.perMode.vocab, 'vokabeln', `startGameWithDeck('${id}','vocab')`, talerGeholt(id + '|mc'), zuKlein)}
        ${_modusZeile('Rechtschreibung', p.perMode.spelling, 'rechtschreibung', `startGameWithDeck('${id}','spelling')`, talerGeholt(id + '|sp'), zuKlein)}
        ${_modusZeile('Aussprache', p.perMode.pronounce, 'aussprache', `startGameWithDeck('${id}','pronounce')`, talerGeholt(id + '|pr'), zuKlein)}
        ${deck.deckPath !== 'preset' ? `<button class="p-moduszeile p-moduszeile--verwalten" onclick="openVocabManager('${id}')">
          <span class="p-moduszeile-name" style="display:block">Vokabeln verwalten</span>
          <span class="p-zeilensub" style="display:block;font-size:10px;margin-top:1px;color:var(--p-text-3)">Hinzufügen, scannen, löschen</span>
        </button>` : ''}
      </div>
      <div class="p-aktionen">
        <button class="p-aktion" onclick="${deck.deckPath === 'preset' ? `openPresetDeckStats('${id}')` : `openDeckStats('${id}')`}">Statistik</button>
        <button class="p-aktion" onclick="resetDeckProgress('${id}')">Zurücksetzen</button>
        <button class="p-aktion p-aktion--gefahr" onclick="confirmDeleteDeck('${id}')">Löschen</button>
      </div>` : ''}
    `;
    _attachCardListeners(card, id);
    return card;
  }
}

// ────────────────────────────────────────────────
//  DECK INTERACTION (Tap + Long-Press Drag)
// ────────────────────────────────────────────────
let _docListenersInit = false;
function _ensureDocListeners() {
  if (_docListenersInit) return;
  _docListenersInit = true;
  document.addEventListener('touchmove', e => {
    if (!_dragState) return;
    _moveDrag(e.touches[0].clientY);
    e.preventDefault();
  }, { passive: false });
  document.addEventListener('touchend', () => { if (_dragState) _endDrag(); });
  document.addEventListener('mousemove', e => { if (_dragState) _moveDrag(e.clientY); });
  document.addEventListener('mouseup', () => { if (_dragState) _endDrag(); });
}

function _getSortedDeckIds(mode) {
  const SD = window.SD;
  mode = mode || SD.activeMode || 'free';
  return Object.keys(SD.decks).filter(id => deckMode(SD.decks[id]) === mode).sort((a, b) => {
    const da = SD.decks[a], db = SD.decks[b];
    const sa = da.sortOrder != null ? da.sortOrder : (da.createdAt || 0);
    const sb = db.sortOrder != null ? db.sortOrder : (db.createdAt || 0);
    return sa - sb;
  });
}

// Container des aktuell sichtbaren Modus (Drag rendert in diesen).
function _activeDecksContainerId() {
  return (window.SD?.activeMode === 'student') ? 'student-decks-container' : 'decks-container';
}

// Auf- und Zuklappen weich (klapp-anim.js, Wunsch des Nutzers 09.10.2026); die
// angetippte Karte bleibt dabei stehen (10.10.2026).
const _weichDecks = (fn, deckId) => {
  const liste = '#' + _activeDecksContainerId() + ' .p-sammlung';
  weichUmbauen(liste, fn, deckId ? liste + '[data-deck-id="' + CSS.escape(deckId) + '"]' : null);
};

function _handleTap(deckId) {
  _weichDecks(() => {
    if (_expandedDeckId === deckId) {
      _expandedDeckId = null;
    } else {
      _expandedDeckId = deckId;
      if (window.SD.activeDeckId !== deckId) {
        switchDeck(deckId);
      }
    }
    renderDecks();
  }, deckId);
}

function _attachCardListeners(cardEl, deckId) {
  const header = cardEl.querySelector('.p-sammlung-kopf');
  if (!header) return;
  let longPressTimer = null, startY = 0, startX = 0, tapBlocked = false;

  function onStart(e) {
    const pt = e.touches ? e.touches[0] : e;
    startY = pt.clientY; startX = pt.clientX; tapBlocked = false;
    longPressTimer = setTimeout(() => {
      longPressTimer = null; tapBlocked = true;
      _initDrag(cardEl, deckId, startY);
    }, 450);
  }
  function onMove(e) {
    if (_dragState) return;
    const pt = e.touches ? e.touches[0] : e;
    if (Math.abs(pt.clientY - startY) > 12 || Math.abs(pt.clientX - startX) > 12) {
      clearTimeout(longPressTimer); longPressTimer = null; tapBlocked = true;
    }
  }
  function onEnd() {
    clearTimeout(longPressTimer); longPressTimer = null;
    // Sound am echten Auslöser: das Auf-/Zuklappen läuft über touch/mouse-Gesten,
    // nicht über ein click-Event (touchend preventDefault unterdrückt das click).
    // Umklappen erst nach dem Gedrückt-Zustand (esNachDruck, main.js), sonst ist die
    // Karte neu gezeichnet, bevor man sie einsinken sieht.
    if (!tapBlocked) {
      try { window.playSfx && window.playSfx('click'); } catch(e) {}
      if (window.esNachDruck) window.esNachDruck(() => _handleTap(deckId)); else _handleTap(deckId);
    }
  }

  header.addEventListener('touchstart', onStart, { passive: true });
  header.addEventListener('touchmove', onMove, { passive: true });
  // preventDefault verhindert synthetische mousedown/mouseup-Events nach Touch
  header.addEventListener('touchend', e => { e.preventDefault(); onEnd(); }, { passive: false });
  header.addEventListener('mousedown', e => { if (e.button === 0) onStart(e); });
  header.addEventListener('mousemove', onMove);
  header.addEventListener('mouseup', e => { if (e.button === 0) onEnd(); });
}

function _initDrag(cardEl, deckId, clientY) {
  // Der Long-Press-Drag startet ohne Fingerbewegung — den Gedrückt-Zustand deshalb
  // hier aktiv abbrechen, sonst hängt die Karte mit Druckschatten am Finger.
  window.esPressCancel?.();

  // Finger-Offset VOR DOM-Änderungen berechnen — sonst verschiebt sich der Offset
  // wenn eine aufgeklappte Karte oberhalb beim Collapse die Position ändert.
  const preTop = cardEl.getBoundingClientRect().top;
  const offsetY = clientY - preTop;

  if (_expandedDeckId) {
    _expandedDeckId = null;
    document.querySelectorAll('.p-sammlung.is-offen').forEach(el => el.classList.remove('is-offen'));
  }
  // Post-Collapse-Rect für Breite/Links (Höhe kann sich geändert haben)
  const rect = cardEl.getBoundingClientRect();
  // Aussehen nach Fragment 2.5: Ablage „Hier ablegen", die gehaltene Karte leicht
  // versetzt und gedreht, mit hartem Schatten, und sie wackelt (data-ui="wiggle").
  const ph = document.createElement('div');
  ph.className = 'p-ablage';
  ph.textContent = 'Hier ablegen';
  cardEl.after(ph);
  cardEl.parentElement.classList.add('is-sortieren');
  Object.assign(cardEl.style, {
    position: 'fixed', top: preTop + 'px', left: rect.left + 'px',
    width: rect.width + 'px', zIndex: '1000', margin: '0',
    boxShadow: '8px 12px 0 rgba(31,31,36,.28)',
    transform: 'translateX(8px) rotate(-1.5deg)', transition: 'none', pointerEvents: 'none',
  });
  cardEl.dataset.a = '1';
  cardEl.dataset.ui = 'wiggle';
  // Die Pose sitzt sofort, danach wackelt die Karte weich (style.css, „UI-Animationen weich").
  void cardEl.offsetWidth;
  cardEl.style.transition = '';
  _dragState = { deckId, el: cardEl, ph, offsetY };
  document.body.style.userSelect = 'none';
  document.body.style.webkitUserSelect = 'none';
}

function _moveDrag(clientY) {
  if (!_dragState) return;
  const { el, ph, offsetY } = _dragState;
  el.style.top = (clientY - offsetY) + 'px';
  const container = document.getElementById(_activeDecksContainerId());
  // Nur im eigenen Schuljahr verschieben: das Jahr folgt aus dem Anlegedatum.
  const cards = [...container.querySelectorAll('.p-sammlung')].filter(c => c !== el && c.dataset.jahr === el.dataset.jahr);
  let insertBefore = null;
  for (const c of cards) {
    const r = c.getBoundingClientRect();
    if (clientY < r.top + r.height / 2) { insertBefore = c; break; }
  }
  if (insertBefore) insertBefore.before(ph);   // die Karte kann in einem Schuljahr liegen
  else if (cards.length) cards[cards.length - 1].after(ph);
  else container.appendChild(ph);
}

function _endDrag() {
  if (!_dragState) return;
  const { el, ph } = _dragState;
  ph.before(el);
  ph.remove();
  delete el.dataset.ui;
  delete el.dataset.a;
  el.removeAttribute('style');
  const container = document.getElementById(_activeDecksContainerId());
  container.classList.remove('is-sortieren');
  const newOrder = [...container.querySelectorAll('.p-sammlung')].map(c => c.dataset.deckId).filter(Boolean);
  const geaendert = [];   // S-7: nur Sammlungen, deren Platz sich wirklich geändert hat
  newOrder.forEach((id, i) => {
    const d = window.SD.decks[id];
    if (d && d.sortOrder !== (i + 1) * 10) { d.sortOrder = (i + 1) * 10; geaendert.push(id); }
  });
  document.body.style.userSelect = '';
  document.body.style.webkitUserSelect = '';
  _dragState = null;
  window.persist();
  if (window.currentUser && geaendert.length) { geaendert.forEach(id => markDirty('deck_sort', id)); commitDirty(); }
  renderDecks();
}

// ────────────────────────────────────────────────
//  DECK UI ACTIONS
// ────────────────────────────────────────────────
// B-01: Die Cloud hat einer neuen Sammlung ihre Id gegeben (sync.js). Aufgeklappte
// Karte und gemerktes Deck je Modus mitziehen und neu zeichnen — sonst trug die
// Karte noch die alte Id und der erste Tipp ging ins Leere.
export function deckIdGetauscht(alt, neu) {
  if (_expandedDeckId === alt) _expandedDeckId = neu;
  const m = window.SD?.activeDeckByMode;
  if (m) for (const k in m) if (m[k] === alt) m[k] = neu;
  renderDecks();
}

export function toggleDeck(id) {
  _weichDecks(() => {
    _expandedDeckId = (_expandedDeckId === id) ? null : id;
    renderDecks();
  });
}

export function activateDeck(id) {
  _handleTap(id);
}

export function startGameWithDeck(deckId, modeName) {
  window.isUV = false;   // Deck-Spiel ist nie UV (Sicherheitsnetz beim Moduswechsel)
  switchDeck(deckId);
  window.startGame(modeName);
}

export function newDeckPrompt() {
  namenPrompt({ icon: '📚', title: 'Neue Vokabelsammlung', placeholder: 'Name der Sammlung', ok: 'Erstellen' }).then(name => {
    if (!name) return;
    const id = createDeck(name);
    if (window.currentUser) { markDirty('deck', id); commitDirty(); }
    _expandedDeckId = id;
    switchDeck(id);
    renderDecks();
  });
}

export function openDeckStats(id) {
  if (id) switchDeck(id);
  window.showScreen('scan-screen');
  const deck = activeDeck();
  if (!deck) return;
  // Kopf wie die übrigen Statistik-Seiten: Titel ohne Symbol, kein einzelner Reiter.
  const title = document.getElementById('vm-title');
  if (title) title.textContent = 'Statistik';
  const ic = document.getElementById('vm-title-icon');
  if (ic) ic.style.display = 'none';
  const dn = document.getElementById('vm-deck-name');
  if (dn) dn.textContent = 'Statistik: ' + deck.name;
  const ba = document.getElementById('vm-back-area');
  if (ba) ba.innerHTML = '<button class="p-back" aria-label="Zurück" onclick="vmBack()"><canvas data-icon="back" width="14" height="14" style="width:28px;height:28px;image-rendering:pixelated;flex:none"></canvas></button>';
  const tabsEl = document.querySelector('.vm-tabs');
  if (tabsEl) tabsEl.innerHTML = '';
  const aa = document.getElementById('vm-action-area');
  if (aa) aa.innerHTML = '';
  window.vmTab('deck-stats');
}

export function renameDeckPrompt(id) {
  const cur = window.SD.decks[id];
  if (!cur) return;
  namenPrompt({ icon: '✏️', title: 'Sammlung umbenennen', value: cur.name, ok: 'Speichern' }).then(name => {
    if (!name) return;
    renameDeck(id, name);
    renderDecks();
  });
}

export function resetDeckProgress(id) {
  const deck = window.SD.decks[id];
  if (!deck) return;
  const isPreset = deck.deckPath === 'preset';
  // esConfirm setzt den Text als Text ein (textContent) — der Name deshalb ohne escHtml.
  const bodyText = isPreset
    ? `Der gesamte Lernfortschritt von »${deck.name}« wird gelöscht. Die Sammlung bleibt bestehen — alle Wörter und Vorlagen bleiben erhalten.`
    : `Der Lernfortschritt von »${deck.name}« wird gelöscht. Die Wörter bleiben erhalten.`;
  // Dialog wie „Sammlung löschen?“ (Fragment 2.12): Symbol auf Rosa, Vondu trägt den Text.
  window.esConfirm({ icon: '🔄', danger: true, title: 'Fortschritt zurücksetzen?', body: bodyText, ok: 'Zurücksetzen', cancel: 'Abbrechen' }).then(async (ok) => {
    if (!ok) return;
    deck.wordStats = {};
    deck.categoryProgress = {
      vocab:       { played: 0, correct: 0, bestStreak: 0 },
      spelling:    { played: 0, correct: 0, bestStreak: 0 },
      pronounce:   { played: 0, correct: 0, bestStreak: 0 },
      mixed_vocab: { played: 0, correct: 0, bestStreak: 0 },
    };
    deck.lastExam = null;
    if (isPreset && deck.presetCategories?.length) {
      const SUFFIXES = ['_mc', '_sp', '_pr', '_sp_lu', '_sp_so'];   // mit den Rechtschreib-Teilen (F-71)
      const statKeys = [];
      for (const v of deck.vocab) {
        if (!v._presetId) continue;
        for (const suf of SUFFIXES) {
          const key = statKeyFor(v.de, v.en, suf, v._presetId);
          statKeys.push(key);
          delete window.SD.globalPresetStats.wordStats[key];
        }
      }
      for (const pid of deck.presetCategories) {
        delete window.SD.globalPresetStats.categoryProgress[pid];
      }
      if (window.currentUser) {
        try {
          await deleteCloudPresetStats(statKeys, deck.presetCategories, window.currentUser.id);
        } catch (e) {
          console.error('[resetDeckProgress] Cloud-Delete fehlgeschlagen — kein Retry:', window.currentUser.id, statKeys, e.message);
        }
      }
    }
    syncMirrorFromActiveDeck();
    window.persist();
    if (window.currentUser) {
      const userId = window.currentUser.id;
      console.log('[decks] resetDeckProgress', id, '| cloud-sync');
      deleteCloudWordStats(id, userId).catch(e => console.error('[resetDeckProgress] deleteWordStats:', e));
      saveDeck(deck, userId).catch(e => console.error('[resetDeckProgress] saveDeck:', e));
      await commitDirty();
    }
    renderDecks();
  });
}

export function confirmDeleteDeck(id) {
  const cur = window.SD.decks[id];
  if (!cur) return;
  const isPreset = cur.deckPath === 'preset' && (cur.presetCategories?.length > 0);
  const bodyText = isPreset
    ? `»${cur.name}« wird gelöscht und der Fortschritt entfernt. Die Vorlagen werden wieder frei und können in einer neuen Sammlung verwendet werden.`
    : `Vondu sagt: alle ${cur.vocab.length} Wörter und der Fortschritt sind danach weg. Zurückholen kann ich sie nicht.`;
  // Dialog wie Fragment 2.12: Papierkorb auf Rosa, Vondu trägt den Text.
  window.esConfirm({ icon: '🗑️', danger: true, title: 'Sammlung löschen?', body: bodyText, ok: 'Löschen', cancel: 'Abbrechen' }).then(async (ok) => {
    if (!ok) return;
    // Gesamt-Zähler (30.11.2026): Summen der Sammlung bleiben in der Profil-Statistik.
    // Vor dem Löschen der Stände, sonst zählen die Vorlagen-Wörter nicht mehr.
    const archiviert = sammlungArchivieren(window.SD, cur);
    if (isPreset) {
      const SUFFIXES = ['_mc', '_sp', '_pr', '_sp_lu', '_sp_so'];   // mit den Rechtschreib-Teilen (F-71)
      const statKeys = [];
      for (const v of cur.vocab) {
        if (!v._presetId) continue;
        for (const suf of SUFFIXES) {
          const key = statKeyFor(v.de, v.en, suf, v._presetId);
          statKeys.push(key);
          if (window.SD.globalPresetStats?.wordStats) delete window.SD.globalPresetStats.wordStats[key];
        }
      }
      for (const pid of cur.presetCategories) {
        if (window.SD.globalPresetStats?.categoryProgress) delete window.SD.globalPresetStats.categoryProgress[pid];
      }
      if (window.currentUser) {
        try {
          await deleteCloudPresetStats(statKeys, cur.presetCategories, window.currentUser.id);
        } catch (e) {
          console.error('[confirmDeleteDeck] Cloud-Delete fehlgeschlagen — kein Retry:', window.currentUser.id, statKeys, e.message);
        }
      }
    }
    deleteDeck(id);
    if (archiviert && window.currentUser) markDirty('profile');
    if ((isPreset || archiviert) && window.currentUser) {
      await commitDirty();
    }
    if (_expandedDeckId === id) _expandedDeckId = null;
    renderDecks();
  });
}

// ────────────────────────────────────────────────
//  VOCAB MANAGEMENT
// ────────────────────────────────────────────────
export function vmDeleteWord(idx) {
  const deck = window._draftDeck || activeDeck();
  const v = deck.vocab[idx];
  if (!v) return;
  window.esConfirm({ icon: '🗑️', title: 'Wort löschen?', body: '"' + v.en + ' → ' + v.de + '" wirklich löschen?', ok: 'Löschen', danger: true }).then(ok => {
    if (!ok) return;
    deck.vocab.splice(idx, 1);
    if (!window._draftDeck) {
      syncMirrorFromActiveDeck();
      window.persist();
      if (window.currentUser) {
        markDirty('deck', deck.id);
        markDirty('word_stats', deck.id);
        commitDirty();
      }
    }
    window.renderVocabList();
  });
}

// Wort bearbeiten (eigene Vokabel, kein _presetId). Zieht die wordStats aller drei
// Modi auf die neuen Keys um, damit der Fortschritt — auch der „fertig"-Status —
// erhalten bleibt (statKeyFor hängt an de+en, ändert sich also beim Umbenennen).
export function vmEditWord(idx, vorgabe) {
  const deck = window._draftDeck || activeDeck();
  const v = deck.vocab[idx];
  if (!v) return;
  const oldDe = v.de, oldEn = v.en;
  window.esPrompt2({
    icon: '✏️', title: 'Wort bearbeiten', ok: 'Speichern',
    label1: 'Englisch', value1: vorgabe ? vorgabe.en : oldEn,
    label2: 'Deutsch', value2: vorgabe ? vorgabe.de : oldDe,
  }).then(async res => {
    if (!res) return;
    // esPrompt2 gibt Feld 1 als .de, Feld 2 als .en zurück — hier steht Englisch oben.
    let de = (res.en || '').trim();
    let en = (res.de || '').trim();
    if (!de || !en) { window.esAlert({ icon: '⚠️', title: 'Eingabe fehlt', body: 'Bitte Englisch UND Deutsch eingeben.' }); return; }
    // Wortprüfung nur, wenn sich etwas geändert hat (alte Wörter bleiben unangetastet).
    if (de !== oldDe || en !== oldEn) {
      const e = await pruefeEintrag(de, en);
      if (e && !e.ok) {
        await window.esAlert({ icon: '⚠️', title: 'Bitte noch prüfen', body: eintragFehlerText(e) });
        vmEditWord(idx, { de, en });
        return;
      }
      if (e) {
        const korr = ['de', 'en'].filter(s => e.seiten[s].korr.length);
        if (korr.length) {
          const passt = await window.esConfirm({ icon: '💡', title: 'Tippfehler korrigiert',
            body: korr.map(s => `„${e.seiten[s].vorher}“ → „${e[s]}“`).join('\n'), ok: 'Passt', cancel: 'Rückgängig' });
          if (passt) { de = e.de; en = e.en; }
        } else { de = e.de; en = e.en; }
      }
    }
    if (deck.vocab.some((w, i) => i !== idx && w.en.toLowerCase() === en.toLowerCase())) {
      window.esAlert({ icon: 'ℹ️', title: 'Schon vorhanden', body: '"' + en + '" ist bereits in der Sammlung.' });
      return;
    }
    if (de === oldDe && en === oldEn) return; // nichts geändert
    // wordStats auf neue Keys umziehen (Fortschritt + „fertig" bleiben erhalten).
    // Im Draft existiert noch keine wordStats — dann nur de/en setzen.
    const ws = deck.wordStats;
    if (ws) {
      for (const suf of ['_mc', '_sp', '_pr', '_sp_lu', '_sp_so']) {
        const oldKey = statKeyFor(oldDe, oldEn, suf);
        const newKey = statKeyFor(de, en, suf);
        if (oldKey === newKey) continue;
        if (ws[oldKey]) { ws[newKey] = ws[oldKey]; delete ws[oldKey]; }
      }
    }
    v.de = de; v.en = en;
    if (!window._draftDeck) {
      syncMirrorFromActiveDeck();
      window.persist();
      if (window.currentUser) {
        markDirty('deck', deck.id);
        markDirty('word_stats', deck.id);
        commitDirty();
      }
    }
    window.renderVocabList();
  });
}

// Migration beim Login: wandelt alte statKeys (de+suffix) in das neue
// Format (normDE|normEN+suffix) um. Gibt true zurück wenn etwas geändert wurde.
// Pass 1: aktuelle Vokabeln — kennt DE+EN, kann präzise konvertieren.
// Pass 2: verwaiste Altformat-Keys (z.B. nach Cloud-Reload) — DE-only-Matching
//   sofern eindeutig (genau ein Vokabel-Eintrag mit gleichem normDE), sonst überspringen.
export function migrateStatKeys(sd) {
  sd = sd || window.SD;
  let changed = false;
  const SUFFIXES = ['_mc', '_sp', '_pr'];

  for (const deck of Object.values(sd.decks || {})) {
    const stats = deck.wordStats;
    if (!stats) continue;
    const vocab = deck.vocab || [];

    // Pass 1: für jeden aktuellen Vokabel-Eintrag den alten Key migrieren
    for (const v of vocab) {
      for (const suf of SUFFIXES) {
        const oldKey = v.de + suf;
        const newKey = statKeyFor(v.de, v.en, suf);
        if (stats[oldKey] && !stats[newKey]) {
          stats[newKey] = stats[oldKey];
          delete stats[oldKey];
          changed = true;
        } else if (stats[oldKey] && stats[newKey]) {
          // Neuer Key existiert bereits (nach Cloud-Reload) — alten Orphan entfernen
          delete stats[oldKey];
          changed = true;
        }
      }
    }

    // Pass 2: verwaiste Altformat-Keys (kein '|') per eindeutigem DE-Match konvertieren.
    // Notwendig wenn z.B. nach Logout/Login der Cloud-State alte Keys zurückbringt,
    // die nicht mehr durch Pass 1 aufgelöst werden (Wort zwischenzeitlich gelöscht).
    const normDEToVocab = {};
    for (const v of vocab) {
      const nd = (v.de || '').trim().toLowerCase();
      if (!normDEToVocab[nd]) normDEToVocab[nd] = [];
      normDEToVocab[nd].push(v);
    }
    for (const key of Object.keys(stats)) {
      if (key.includes('|')) continue; // bereits neues Format
      for (const suf of SUFFIXES) {
        if (!key.endsWith(suf)) continue;
        const de = key.slice(0, -suf.length);
        const nd = de.trim().toLowerCase();
        const matches = normDEToVocab[nd] || [];
        if (matches.length === 1) {
          const newKey = statKeyFor(matches[0].de, matches[0].en, suf);
          if (!stats[newKey]) {
            stats[newKey] = stats[key];
            delete stats[key];
            changed = true;
          } else {
            delete stats[key]; // neuer Key existiert schon → Orphan entfernen
            changed = true;
          }
        }
        break;
      }
    }
  }
  return changed;
}

// Einmalige Migration: ehemalige Schüler-Vokabelsammlungen (mode 'student')
// wandern in „Vokabeln" (Freier Modus) und werden wie selbst angelegte Decks
// behandelt. Flippt mode 'student' → 'free' und markiert die Decks für den
// Cloud-Write. Idempotent (greift nur, solange noch 'student'-Decks da sind).
export function migrateDeckModes(sd) {
  sd = sd || window.SD;
  let changed = false;
  for (const deck of Object.values(sd.decks || {})) {
    if (deck.mode === 'student') {
      deck.mode = 'free';
      if (window.currentUser) markDirty('deck', deck.id);
      changed = true;
    }
  }
  return changed;
}

// Letztes von Hand hinzugefügtes Wort (für „Rückgängig“ und Vorschläge danach).
let _vmLetzter = null;

function _vmSpeichern(deck) {
  if (window._draftDeck) return;
  syncMirrorFromActiveDeck();
  window.persist();
  if (window.currentUser) { markDirty('deck', deck.id); commitDirty(); }
}

function _vmMeldung(klasse, text, knoepfe = '') {
  return `<div class="rv-meldung rv-meldung--${klasse}"><span>${text}</span>${knoepfe}</div>`;
}

export async function vmAddManual() {
  const btn = window.event?.target?.closest?.('button');
  const deIn = document.getElementById('vm-add-de'), enIn = document.getElementById('vm-add-en');
  const box = document.getElementById('vm-add-pruef');
  let de = (deIn?.value || '').trim();
  let en = (enIn?.value || '').trim();
  if (!de || !en) { window.esAlert({ icon: '⚠️', title: 'Eingabe fehlt', body: 'Bitte Englisch UND Deutsch eingeben.' }); return; }
  _vmLiveStopp();
  const deck = window._draftDeck || activeDeck();
  const schonDa = w => deck.vocab.some(v => v.en.toLowerCase() === w.toLowerCase());
  if (schonDa(en)) {
    window.esAlert({ icon: 'ℹ️', title: 'Schon vorhanden', body: '"' + en + '" ist bereits in der Sammlung.' });
    return;
  }
  _vmLetzter = null;
  if (box) box.innerHTML = '';
  deIn.classList.remove('is-fehler'); enIn.classList.remove('is-fehler');
  if (btn) btn.disabled = true;
  let e;
  try { e = await pruefeEintrag(de, en); } finally { if (btn) btn.disabled = false; }
  // Gesperrt: rot markieren — nichts wird hinzugefügt.
  if (e && !e.ok) {
    const h = [];
    for (const s of ['en', 'de']) for (const f of e.seiten[s].fehler) {
      (s === 'de' ? deIn : enIn).classList.add('is-fehler');
      h.push(_vmMeldung('fehler', window.escHtml(fehlerSatz(s, f))));
    }
    if (box) box.innerHTML = h.join('');
    return;
  }
  if (e) { de = e.de; en = e.en; }
  if (schonDa(en)) {
    window.esAlert({ icon: 'ℹ️', title: 'Schon vorhanden', body: '"' + en + '" ist bereits in der Sammlung.' });
    return;
  }
  const v = { de, en };
  deck.vocab.push(v);
  _vmSpeichern(deck);
  window.renderVocabList();
  // Korrekturen bleiben unter den Feldern stehen, bis zum nächsten Wort.
  if (e && box) {
    _vmLetzter = { v, deck, vorher: {} };
    const h = [];
    for (const s of ['en', 'de']) {
      const x = e.seiten[s];
      if (x.korr.length) {
        _vmLetzter.vorher[s] = x.vorher;
        for (const k of x.korr) h.push(_vmMeldung('korr', `korrigiert: ${window.escHtml(k.von)} → <b>${window.escHtml(k.zu)}</b>`,
          `<button class="rv-chip" onclick="vmAddRueckgaengig('${s}')">Rückgängig</button>`));
      }
    }
    box.innerHTML = h.join('');
  }
  deIn.value = '';
  enIn.value = '';
  enIn.focus();
  if (btn) {
    const orig = btn.textContent;
    btn.textContent = '✅ Hinzugefügt: ' + en + ' → ' + de;
    setTimeout(() => { btn.textContent = orig; }, 1400);
  }
}

// Live-Übersetzung im Hinzufügen-Reiter (wie in der Prüfliste, vocab.js _rvLive):
// kurz nach dem Tippen die andere Seite aus dem Wörterbuch füllen, wenn sie nicht
// schon passt; was kein Wort ist, wird rot. Gefüllt wird die andere Seite nur, wenn
// sie leer ist, selbst aus der Übersetzung stammt (_vmAuto) oder rot markiert ist —
// was getippt wurde, bleibt stehen (sonst überschrieben sich „well“ und „nun“ endlos).
const _VM_LIVE_MS = 600;
let _vmLt = 0, _vmLs = null, _vmLnr = 0;
const _vmLiveFehler = { de: [], en: [] };
const _vmAuto = { de: null, en: null };
function _vmLiveStopp() { clearTimeout(_vmLt); _vmLt = 0; _vmLs = null; _vmLnr++; _vmAuto.de = _vmAuto.en = null; }
export function vmAddEingabe(s) {
  _vmAuto[s] = null;   // selbst getippt: wird nicht mehr überschrieben
  if (_vmLt && _vmLs !== s) _vmAddLive();
  clearTimeout(_vmLt);
  _vmLs = s;
  _vmLt = setTimeout(_vmAddLive, _VM_LIVE_MS);
}
// Feld verlassen: nicht auf die Tipp-Pause warten.
export function vmAddVerlassen() { if (_vmLt) _vmAddLive(); }
async function _vmAddLive() {
  clearTimeout(_vmLt); _vmLt = 0;
  const s = _vmLs; _vmLs = null;
  if (!s) return;
  const t = s === 'de' ? 'en' : 'de';
  const quelle = document.getElementById('vm-add-' + s), ziel = document.getElementById('vm-add-' + t);
  if (!quelle || !ziel) return;
  const nr = ++_vmLnr;
  const text = quelle.value.trim(), alt = ziel.value;
  let r = null;
  if (text) r = await liveUebersetzen(s, text, alt);
  if (nr !== _vmLnr) return;
  _vmLiveFehler[s] = r ? r.fehler : [];
  quelle.classList.toggle('is-fehler', !!_vmLiveFehler[s].length);
  const darf = !alt.trim() || _vmAuto[t] === alt || !!_vmLiveFehler[t].length;
  if (r?.neu && darf && ziel.value === alt) {
    ziel.value = r.neu;
    _vmAuto[t] = r.neu;
    _vmLiveFehler[t] = [];
    ziel.classList.remove('is-fehler');
  }
  const box = document.getElementById('vm-add-pruef');
  if (box) {
    _vmLetzter = null;
    box.innerHTML = ['en', 'de'].flatMap(x => _vmLiveFehler[x].map(f => _vmMeldung('fehler', window.escHtml(fehlerSatz(x, f))))).join('');
  }
}

export function vmAddRueckgaengig(s) {
  if (!_vmLetzter?.vorher[s]) return;
  const { v, deck } = _vmLetzter;
  v[s] = _vmLetzter.vorher[s];
  delete _vmLetzter.vorher[s];
  _vmSpeichern(deck);
  window.renderVocabList();
  const box = document.getElementById('vm-add-pruef');
  if (box) box.innerHTML = '';
}
