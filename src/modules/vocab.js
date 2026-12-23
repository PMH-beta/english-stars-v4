// src/modules/vocab.js
import { switchDeck, activeDeck, syncMirrorFromActiveDeck, createDeck, presetProgressPct } from './decks.js';
import { showScreen, wordStatus } from './ui.js';
import { persist } from './storage.js';
import { markDirty } from './sync.js';
import { commitDirty } from './dialog.js';
import { supabase } from './supabase.js';
import { statKeyFor, wortScore, spellingStand, SP_TEILE } from './stats.js';
import { MAX_PRESET_CATEGORIES } from './config.js';
import { iconHTML } from './pixel-icons.js';
import { deckUebersichtHTML, zahlenAnimieren, artZeileHTML, zahlHTML, knopfHTML } from './profil-statistik.js';
import { ensureTesseract } from './lazyload.js';
import { paddleLaden, paddleErkennen } from './scan-paddle.js';
import { vokabelZeilen } from './scan-bild.js';
import { MAX_BILDER, bilder, aktiverIndex, beiAenderung, bilderHinzufuegen, zuschnittAnzeigen, bildWaehlen, bildEntfernen, bilderVerwerfen, zuschnittBild } from './scan-zuschnitt.js';
import { vorwaermen, pruefeEintrag, fehlerSatz, namenPrompt, nameErlaubt, liveUebersetzen } from './pruefen.js';
import { entwurfLesen, entwurfSchreiben, entwurfLoeschen } from './entwurf.js';

function _vmDeck() { return window._draftDeck || activeDeck(); }

// ── Angefangenes merken und wieder anbieten (U-06, 21.12.2026; entwurf.js) ──
// Gemerkt wird, was gerade in „Vokabeln verwalten“ oder der Prüfliste offen ist: kurz
// nach jeder Änderung und sofort, wenn die App in den Hintergrund geht (Kamera).
// Ist dort nichts offen, fliegt der gemerkte Stand weg — aber erst, nachdem beim
// Start gefragt wurde, sonst wäre er vor der Frage schon gelöscht.
let _entwurfGefragt = false, _entwurfTimer = 0;
function _entwurfMerken() {
  clearTimeout(_entwurfTimer); _entwurfTimer = 0;
  const uid = window.currentUser?.id;
  if (!uid || window._tourDemoAktiv) return;
  const offen = ['scan-screen', 'review-screen'].some((id) => document.getElementById(id)?.offsetWidth);
  const draft = offen && window._draftDeck || null;
  const liste = !offen ? [] : window._reviewItems.filter((i) => (i.de || '').trim() || (i.en || '').trim())
    .map((i) => ({ de: i.de || '', en: i.en || '' }));
  if (liste.length || draft?.vocab.length) {
    _entwurfGefragt = true;
    entwurfSchreiben({ uid, draft, deckId: draft ? null : activeDeck()?.id || null, liste });
  } else if (_entwurfGefragt) entwurfLoeschen();
}
function _entwurfBald() { if (!_entwurfTimer) _entwurfTimer = setTimeout(_entwurfMerken, 400); }
document.addEventListener('visibilitychange', () => { if (document.hidden) _entwurfMerken(); });
window.addEventListener('pagehide', _entwurfMerken);

/** Nach dem Start: liegt noch etwas Angefangenes da, fragen (ui.js _finishLoginUI). */
export async function entwurfAnbieten() {
  if (_entwurfGefragt) return;
  const e = entwurfLesen(window.currentUser?.id);
  const deck = e?.deckId ? window.SD.decks[e.deckId] : null;
  if (!e || (e.deckId && !deck)) { _entwurfGefragt = true; entwurfLoeschen(); return; }
  if (document.querySelector('.p-dlg-grund')) return;   // z. B. Schuljahr-Frage: nächstes Mal
  // Schon übernommene Wörter nicht noch einmal zeigen.
  const drin = new Set((e.draft || deck).vocab.map((v) => v.en.trim().toLowerCase()));
  const liste = e.liste.filter((i) => !drin.has(i.en.trim().toLowerCase()));
  const n = liste.length + (e.draft ? e.draft.vocab.length : 0);
  if (!n) { _entwurfGefragt = true; entwurfLoeschen(); return; }
  const woerter = n === 1 ? '1 Wort' : n + ' Wörter';
  const ok = await window.esConfirm({
    icon: '✏️', title: 'Weitermachen?',
    body: e.draft ? `Deine neue Sammlung ist noch nicht fertig: ${woerter}.` : `Für »${deck.name}« warten noch ${woerter} in der Prüfliste.`,
    ok: 'Weitermachen', cancel: 'Verwerfen',
  });
  _entwurfGefragt = true;
  if (!ok) { entwurfLoeschen(); return; }
  if (e.draft) { window._draftDeck = e.draft; window.VOCAB = e.draft.vocab; openVocabManager(); }
  else openVocabManager(e.deckId);
  if (liste.length) {
    window._reviewItems = liste.map((i, id) => ({ id, de: i.de, en: i.en, isDuplicate: false }));
    showReview();
  } else if (document.querySelector('.vm-tab[data-tab="list"]')) vmTab('list');
}

// Sammlungsname + kompakter „Umbenennen"-Button direkt darunter (Custom-Decks, 3.3)
function _deckNameWithRename(name) {
  return '<div>' + window.escHtml(name) + '</div>' +
    '<button class="vm-rename-btn" onclick="vmRenameActiveDeck()">' + iconHTML('pencil', 14) + 'Umbenennen</button>';
}

// Titel im Kopf: „Vokabeln verwalten" mit Buch, die Statistik-Seiten ohne Symbol.
function _vmTitel(text, mitSymbol) {
  const title = document.getElementById('vm-title');
  if (title) title.textContent = text;
  const ic = document.getElementById('vm-title-icon');
  if (ic) ic.style.display = mitSymbol ? '' : 'none';
}

export function vmRenameActiveDeck() {
  const id = window.SD?.activeDeckId;
  if (!id || !window.SD.decks[id]) return;
  namenPrompt({ icon: '✏️', title: 'Sammlung umbenennen', value: window.SD.decks[id].name, ok: 'Speichern' }).then(name => {
    if (!name) return;
    window.renameDeck(id, name);
    const dn = document.getElementById('vm-deck-name');
    if (dn) dn.innerHTML = _deckNameWithRename(name);
    window.renderDecks();
  });
}

// window._reviewItems: muss global sein damit inline onchange-Handler ("_reviewItems[i].de=...") funktionieren
window._reviewItems = [];
let _lastOCRText = '';

export function openVocabManager(deckId) {
  bilderVerwerfen();
  if (deckId && !window._draftDeck) switchDeck(deckId);
  showScreen('scan-screen');
  const deck = _vmDeck();
  if (!deck) return;
  _vmTitel('Vokabeln verwalten', true);
  const dn = document.getElementById('vm-deck-name');
  if (dn) {
    if (window._draftDeck) dn.textContent = 'Neue Sammlung';
    else if (deck.deckPath === 'custom') dn.innerHTML = _deckNameWithRename(deck.name);
    else dn.textContent = deck.name;
  }
  const backArea = document.getElementById('vm-back-area');
  if (backArea) {
    // In einer neuen, noch nicht bestätigten Sammlung wirkt Zurück wie
    // „Abbrechen" (F-44, Fragment 3.2) — mit derselben Rückfrage.
    backArea.innerHTML = '<button class="p-back" aria-label="Zurück" onclick="' + (window._draftDeck ? 'confirmAbortDraft()' : 'vmBack()')
      + '"><canvas data-icon="back" width="14" height="14" style="width:28px;height:28px;image-rendering:pixelated;flex:none"></canvas></button>';
  }
  if (window.SD?.activeMode === 'free' && (!deck.deckPath || deck.deckPath === 'none')) {
    if (!window._draftDeck) _showPathChoiceDialog();
  } else {
    _renderVmTabsForMode();
  }
}

// Startreiter: die Liste, sobald eine Sammlung Wörter hat (U-22, Nutzer 21.12.2026);
// leer oder neu angelegt weiter der Scan (10.11.2026).
const _startReiter = () => (!window._draftDeck && (_vmDeck()?.vocab || []).some((v) => !v._presetId) ? 'list' : 'scan');

function _renderVmTabsForMode() {
  const mode = window.SD?.activeMode || 'free';
  const tabsEl = document.querySelector('.vm-tabs');
  if (!tabsEl) return;
  if (mode === 'free') {
    const dp = _vmDeck()?.deckPath || 'none';
    if (dp === 'preset') {
      tabsEl.innerHTML = `
        <button class="vm-tab" data-tab="presets" onclick="vmTab('presets')">Vorlagen</button>
        <button class="vm-tab" data-tab="list" onclick="vmTab('list')">Liste<span id="vm-count" class="vm-count">0</span></button>
        <button class="vm-tab" data-tab="deck-stats" onclick="vmTab('deck-stats')">Statistik</button>
      `;
      vmTab('presets');
    } else if (dp === 'custom') {
      tabsEl.innerHTML = `
        <button class="vm-tab" data-tab="scan" onclick="vmTab('scan')">Scan</button>
        <button class="vm-tab" data-tab="paste" onclick="vmTab('paste')">Text</button>
        <button class="vm-tab" data-tab="add" onclick="vmTab('add')">Hinzufügen</button>
        <button class="vm-tab" data-tab="list" onclick="vmTab('list')">Liste<span id="vm-count" class="vm-count">0</span></button>
      `;
      vmTab(_startReiter());
    } else {
      tabsEl.innerHTML = '';
    }
  } else {
    // Schülermodus: nur Custom-Decks. Reihenfolge Scan, Text, Hinzufügen, Liste.
    tabsEl.innerHTML = `
      <button class="vm-tab" data-tab="scan" onclick="vmTab('scan')">Scan</button>
      <button class="vm-tab" data-tab="paste" onclick="vmTab('paste')">Text</button>
      <button class="vm-tab" data-tab="add" onclick="vmTab('add')">Hinzufügen</button>
      <button class="vm-tab" data-tab="list" onclick="vmTab('list')">Liste<span id="vm-count" class="vm-count">0</span></button>
    `;
    vmTab(_startReiter());
  }
  _updateVmCount();
  // Umbenennen sitzt direkt unter dem Sammlungsnamen (siehe openVocabManager).
  const actionArea = document.getElementById('vm-action-area');
  if (actionArea) actionArea.innerHTML = '';
  // Draft-Buttons (Abbrechen/Bestätigen) liegen UNTEN, damit der Inhalt (Liste,
  // Hinzufügen, Vorlagen) immer erreichbar bleibt.
  const bottomArea = document.getElementById('vm-bottom-area');
  if (!bottomArea) return;
  if (!window._draftDeck) { bottomArea.innerHTML = ''; return; }
  bottomArea.innerHTML = '';
  const row = document.createElement('div');
  row.className = 'vm-bottom-bar';
  // Knöpfe nach 3.2: „Abbrechen" hell mit Kreuz, „Bestätigen" in Tinte.
  const abortBtn = document.createElement('button');
  abortBtn.className = 'vm-abbrechen';
  abortBtn.innerHTML = iconHTML('close', 14) + 'Abbrechen';
  abortBtn.addEventListener('click', () => confirmAbortDraft());
  const confirmBtn = document.createElement('button');
  confirmBtn.className = 'vm-confirm';
  confirmBtn.id = 'vm-draft-confirm';
  confirmBtn.textContent = 'Bestätigen';
  confirmBtn.addEventListener('click', () => {
    const d = _vmDeck();
    if (!d || (d.vocab?.length || 0) < 1) {
      window.esAlert({ icon: 'ℹ️', title: 'Noch nichts drin',
        body: d?.deckPath === 'preset'
          ? 'Bitte wähle zuerst mindestens 1 Vorlage aus.'
          : 'Bitte füge zuerst mindestens 1 Wort hinzu.' });
      return;
    }
    vmBack();
  });
  row.appendChild(abortBtn);
  bottomArea.appendChild(row);
  if (_vmDeck()?.deckPath !== 'preset') {
    // Eigene Sammlung (10.11.2026): „Abbrechen | Bestätigen“ nebeneinander, fest am
    // unteren Rand (style.css .unten-fest), nur im Reiter Liste (vmTab blendet den
    // Bereich sonst aus). Darunter im Inhalt Platz zum Ausscrollen.
    row.classList.add('vm-bottom-bar--zwei', 'unten-fest');
    row.appendChild(confirmBtn);
    const platz = document.createElement('div');
    platz.className = 'unten-fest-platz';
    bottomArea.appendChild(platz);
  } else {
    // Vorlagen: „Bestätigen" schwebt seit 14.10.2026 unten mittig (style.css
    // .vm-confirm--schwebt), „Abbrechen" bleibt unter dem Inhalt; darunter Platz zum Ausscrollen.
    confirmBtn.classList.add('vm-confirm--schwebt');
    bottomArea.appendChild(confirmBtn);
    const platz = document.createElement('div');
    platz.className = 'vm-schwebe-platz';
    bottomArea.appendChild(platz);
  }
  _syncDraftConfirm();
}

// Bestätigen-Button im Draft ausgrauen, solange noch kein Wort/Vorlage drin ist.
// Vorlagen: bleibt klickbar → der Klick zeigt den Hinweis. Eigene Sammlung:
// wirklich gesperrt, bis mindestens 1 Wort drin ist.
function _syncDraftConfirm() {
  const btn = document.getElementById('vm-draft-confirm');
  if (!btn) return;
  const d = _vmDeck();
  const ready = !!d && (d.vocab?.length || 0) >= 1;
  btn.classList.toggle('is-disabled', !ready);
  if (!btn.classList.contains('vm-confirm--schwebt')) btn.disabled = !ready;
}

// „Abbrechen" / Android-Zurück im Draft: erst nachfragen, dann verwerfen.
export function confirmAbortDraft() {
  if (!window._draftDeck) return;
  window.esConfirm({
    icon: '🤔', title: 'Wirklich abbrechen?',
    body: 'Die neue Sammlung wird nicht gespeichert.',
    ok: 'Ja, abbrechen', cancel: 'Weiter bearbeiten', danger: true,
  }).then(ok => { if (ok) _abortDraft(); });
}

// Dialog „Wie soll diese Sammlung aufgebaut werden?" (Fragment 2.8). Zwei Aufrufer
// mit eigenen Knopf-IDs: der Pfad-Dialog im Verwalten und der beim Neuanlegen.
function _pfadDialog(praefix) {
  const overlay = document.createElement('div');
  overlay.className = 'p-dlg-grund p-pfad-grund';
  overlay.innerHTML = `
    <div class="p-dlg-karte p-pfad-karte">
      <div class="p-pfad-symbol">${iconHTML('book', 42)}</div>
      <div class="p-pfad-titel">Wie soll diese Sammlung aufgebaut werden?</div>
      <div class="p-pfad-sub">Das lässt sich später nicht ändern.</div>
      <button id="${praefix}-preset" class="p-leerwahl-karte">
        <span class="p-leerwahl-kachel p-ton-pfirsich">${iconHTML('box', 28)}</span>
        <span class="p-wachs">
          <span class="p-leerwahl-name">Vorlage nutzen</span>
          <span class="p-leerwahl-sub">Fertige Wortlisten</span>
        </span>
      </button>
      <button id="${praefix}-custom" class="p-leerwahl-karte">
        <span class="p-leerwahl-kachel p-ton-blau">${iconHTML('pencil', 28)}</span>
        <span class="p-wachs">
          <span class="p-leerwahl-name">Selbst zusammenstellen</span>
          <span class="p-leerwahl-sub">Scannen, tippen oder einfügen</span>
        </span>
      </button>
      <button id="${praefix}-cancel" class="p-pfad-abbrechen">Abbrechen</button>
    </div>
  `;
  return overlay;
}

function _showPathChoiceDialog() {
  const overlay = _pfadDialog('_path');
  document.body.appendChild(overlay);

  function _setPath(path) {
    overlay.remove();
    const deck = activeDeck();
    if (!deck) return;
    deck.deckPath = path;
    persist();
    if (window.currentUser) { markDirty('deck', deck.id); commitDirty(); }
    _renderVmTabsForMode();
  }
  overlay.querySelector('#_path-preset').addEventListener('click', () => _setPath('preset'));
  overlay.querySelector('#_path-custom').addEventListener('click', () => _setPath('custom'));
  overlay.querySelector('#_path-cancel').addEventListener('click', () => { overlay.remove(); showMenu(); });
}

export function vmTab(tabName) {
  document.querySelectorAll('.vm-tab').forEach(t => {
    t.classList.toggle('active', t.dataset.tab === tabName);
  });
  ['list','add','scan','paste','presets','deck-stats'].forEach(name => {
    const el = document.getElementById('vm-pane-' + name);
    if (el) el.style.display = (name === tabName) ? 'block' : 'none';
  });
  if (tabName === 'list') renderVocabList();
  if (tabName === 'scan') { _paddleVorbereiten().catch(() => {}); _scanAnsicht(); }
  if (tabName === 'paste') {   // Kopier-Anleitung nur fürs eigene Gerät, am Rechner beide
    const hier = window.isIOS() ? 'ios' : /Android/i.test(navigator.userAgent) ? 'android' : null;
    document.querySelectorAll('.vm-handy-zeile').forEach(z => { z.style.display = !hier || z.dataset.geraet === hier ? '' : 'none'; });
  }
  if (tabName === 'add' || tabName === 'paste' || tabName === 'scan') vorwaermen();
  if (tabName === 'presets') renderPresetsTab();
  if (tabName === 'deck-stats') _renderDeckStatsPane();
  // Entwurf einer eigenen Sammlung: Abbrechen/Bestätigen nur im Reiter Liste.
  const unten = document.getElementById('vm-bottom-area');
  if (unten) unten.style.display = window._draftDeck && _vmDeck()?.deckPath !== 'preset' && tabName !== 'list' ? 'none' : '';
  _updateVmCount();
}

// Die drei Wort-Tabellen (Vokabeln/Rechtschreibung/Aussprache) als HTML.
// Geteilt von Custom-Deck-Statistik (_renderDeckStatsPane) und Vorlagen-Deck-
// Statistik (openPresetDeckStats).
// Aussehen nach 3.7: Kicker mit Symbol, darunter eine Karte mit Kopfzeile und
// einer Zeile je Wort; „Stand" als farbiger Chip, „R / F" = richtig / falsch.
const _STAND_TON = { 'ws-green': 'var(--p-ok)', 'ws-yellow': 'var(--p-gold)', 'ws-red': 'var(--p-falsch)', 'ws-gray': 'var(--p-inaktiv)' };
function _wordTablesHtml(deck) {
  const vocab = deck.vocab || [];
  const presetWs = window.SD?.globalPresetStats?.wordStats || {};
  // Rechtschreibung (F-71): Stand = geschaffte Aufgaben „n/3", R / F über alle drei.
  function spStat(ws, v) {
    const sum = { asked: 0, correct: 0, wrong: 0 };
    for (const suf of SP_TEILE) {
      const s = ws[statKeyFor(v.de, v.en, suf, v._presetId || null)];
      if (s) { sum.asked += s.asked || 0; sum.correct += s.correct || 0; sum.wrong += s.wrong || 0; }
    }
    const stand = spellingStand(ws, v, v._presetId || null);
    const cls = stand.fertig ? 'ws-green' : stand.geschafft ? 'ws-yellow' : sum.asked ? 'ws-red' : 'ws-gray';
    return { s: sum.asked || stand.fertig ? sum : null, st: { cls, label: stand.geschafft + '/3' } };
  }
  // 30.11.2026 (Wunsch „ein Ticken schöner, weniger listenhaft“): jede Übungsart
  // als einklappbare Tafel mit Ring und „x von N sicher“; die Wörter stehen darin.
  function makeTable(suf, icon, title) {
    let sicher = 0, punkte = 0;
    const rows = vocab.map(v => {
      const ws = (v._presetId ? presetWs : deck.wordStats) || {};   // neue Sammlung: noch keine wordStats
      punkte += wortScore(ws, v, suf, v._presetId || null).score;
      const sp = suf === '_sp' ? spStat(ws, v) : null;
      const s = sp ? sp.s : ws[statKeyFor(v.de, v.en, suf, v._presetId || null)];
      const st = sp ? sp.st : wordStatus(s, 3);
      const gefragt = !!(s && (s.asked || sp));
      if (gefragt && st.cls === 'ws-green') sicher++;
      // Im Entwurf ist nur der grüne Chip ein inline-flex (Zeile 3 px höher).
      const stand = !gefragt
        ? '<span class="vm-st-leer">–</span>'
        : `<span class="vm-st-chip${st.cls === 'ws-green' ? ' vm-st-chip--ok' : ''}" style="background:${_STAND_TON[st.cls]}">${st.label}</span>`;
      const rf = gefragt
        ? `<span class="vm-st-rf">${Math.floor(s.correct || 0)} / ${Math.floor(s.wrong || 0)}</span>`
        : '<span class="vm-st-rf is-leer">– / –</span>';
      return `<div class="vm-st-zeile"><span class="vm-st-en">${window.escHtml(v.en)}</span><span class="vm-st-de">${window.escHtml(v.de)}</span><span>${stand}</span>${rf}</div>`;
    }).join('');
    // U-19 (Nutzer 21.12.2026): dieselbe Zahl wie auf der Karte im Menü (_modusZeile); wie viele
    // Wörter sicher sind, steht darunter. Vorher 50 % hier und 79 % dort.
    const pct = vocab.length ? Math.min(100, Math.round(punkte / vocab.length * 100)) : 0;
    // 1.12.2026 (Nutzer: Deck-Statistik „noch schöner“): wie „So lernst du“ im
    // Profil — Name, Prozent, Balken; nur der runde Knopf rechts sinkt beim Antippen ein.
    return `<details class="fs-tafel vm-st-klapp"><summary class="vm-st-sum">`
      + artZeileHTML(icon, title, pct / 100, `${zahlHTML(pct)}%`, `${sicher} von ${vocab.length} Wörtern sicher`)
      + `${knopfHTML()}</summary>`
      + `<div class="vm-st-karte"><div class="vm-st-kopf"><span>Englisch</span><span>Deutsch</span><span>Stand</span><span>R / F</span></div>${rows}</div></details>`;
  }
  return makeTable('_mc', 'book', 'Vokabeln') + makeTable('_sp', 'pencil', 'Rechtschreibung') + makeTable('_pr', 'mic', 'Aussprache');
}

function _renderDeckStatsPane() {
  const pane = document.getElementById('vm-pane-deck-stats');
  if (!pane) return;
  const deck = _vmDeck();
  if (!deck) { pane.innerHTML = '<div class="vm-empty">Keine Sammlung ausgewählt.</div>'; return; }
  if (!(deck.vocab || []).length) { pane.innerHTML = '<div class="vm-empty">Noch keine Wörter.</div>'; return; }
  pane.innerHTML = deckUebersichtHTML(deck) + _wordTablesHtml(deck);
  zahlenAnimieren(pane);
}

// BEREICH 1 — Vorlagen-Deck-Statistik: tablos, eine durchgehende Ansicht.
// Oben aktive Vorlagen-Kacheln (Balken+%), darunter die drei Wort-Tabellen.
export async function openPresetDeckStats(deckId) {
  if (deckId) switchDeck(deckId);
  showScreen('scan-screen');
  const deck = activeDeck();
  if (!deck) return;
  _vmTitel('Statistik', false);
  const dn = document.getElementById('vm-deck-name');
  if (dn) dn.textContent = deck.name;
  const ba = document.getElementById('vm-back-area');
  if (ba) ba.innerHTML = '<button class="p-back" aria-label="Zurück" onclick="vmBack()"><canvas data-icon="back" width="14" height="14" style="width:28px;height:28px;image-rendering:pixelated;flex:none"></canvas></button>';
  const tabsEl = document.querySelector('.vm-tabs');
  if (tabsEl) tabsEl.innerHTML = '';
  const aa = document.getElementById('vm-action-area');
  if (aa) aa.innerHTML = '';
  const ba2 = document.getElementById('vm-bottom-area');
  if (ba2) ba2.innerHTML = '';
  ['list','add','scan','paste','presets'].forEach(name => {
    const el = document.getElementById('vm-pane-' + name);
    if (el) el.style.display = 'none';
  });
  const pane = document.getElementById('vm-pane-deck-stats');
  if (!pane) return;
  pane.style.display = 'block';
  pane.innerHTML = '<div class="vm-empty">Lade Statistik…</div>';

  const categories = await _loadPresetCategories();
  const catById = Object.fromEntries(categories.map(c => [c.id, c]));
  const activeIds = deck.presetCategories || [];

  // Je aktive Vorlage eine Übersichtskarte wie in 5.5: Name, Wörter, Prozent, Balken.
  let tilesHtml = '';
  if (activeIds.length) {
    tilesHtml = '<div class="vm-gesamt-liste">' + activeIds.map(pid => {
      const cat = catById[pid];
      const name = cat ? cat.name : 'Vorlage';
      const wordCount = deck.vocab.filter(v => v._presetId === pid).length;
      const pct = presetProgressPct(deck, pid);
      return `<div class="vm-gesamt">
        <div class="vm-gesamt-kopf">
          <div class="p-wachs"><div class="vm-gesamt-name">${window.escHtml(name)}</div><div class="vm-gesamt-sub">${wordCount} Wörter</div></div>
          <div class="vm-gesamt-pct">${pct}%</div>
        </div>
        <div class="p-balken vm-gesamt-balken"><i style="width:${pct}%"></i></div>
      </div>`;
    }).join('') + '</div>';
  }

  const tablesHtml = (deck.vocab || []).length
    ? deckUebersichtHTML(deck) + _wordTablesHtml(deck)
    : '<div class="vm-empty">Noch keine Wörter.</div>';

  pane.innerHTML = tilesHtml + tablesHtml;
  zahlenAnimieren(pane);
}

function _updateVmCount() {
  _entwurfBald();
  _syncDraftConfirm();
  const cntEl = document.getElementById('vm-count');
  if (!cntEl) return;
  const deck = _vmDeck();
  if (!deck) return;
  const isPresetPath = deck.deckPath === 'preset' && (window.SD?.activeMode || 'free') === 'free';
  cntEl.textContent = isPresetPath
    ? deck.vocab.length
    : deck.vocab.filter(v => !v._presetId).length;
}

// Lernstand eines einzelnen Wortes in Prozent — Mittel ueber die drei
// Uebungsarten, dieselbe Rechnung wie in deckProgress.
function _wortStand(deck, v) {
  const presetWs = window.SD?.globalPresetStats?.wordStats || {};
  const ws = (v._presetId ? presetWs : deck.wordStats) || {};   // neue Sammlung: noch keine wordStats
  let summe = 0;
  for (const suffix of ['_mc', '_sp', '_pr']) summe += wortScore(ws, v, suffix, v._presetId || null).score;   // U-19: vorher Quote statt Punkte
  return Math.round(summe / 3 * 100);
}

export function renderVocabList() {
  const listEl = document.getElementById('vm-list');
  if (!listEl) return;
  const deck = _vmDeck();
  const isPresetPath = deck.deckPath === 'preset' && (window.SD?.activeMode || 'free') === 'free';
  const vocabToShow = isPresetPath ? deck.vocab : deck.vocab.filter(v => !v._presetId);
  const items = vocabToShow;   // Suchfeld entfällt seit 10.11.2026
  _updateVmCount();
  if (items.length === 0) {
    const emptyMsg = isPresetPath ? 'Noch keine Vorlage gewählt' : 'Noch keine Wörter';
    listEl.innerHTML = '<div class="vm-empty">' + emptyMsg + '</div>';
    return;
  }
  listEl.innerHTML = items.map(v => {
    const pct = _wortStand(deck, v);
    // Balkenfarbe nach Lernstand wie in 3.1: sicher mint, auf dem Weg gold, wenig rosa.
    const farbe = pct >= 80 ? 'var(--p-ok)' : pct >= 30 ? 'var(--p-gold)' : 'var(--p-falsch)';
    const stand = `<div class="vm-row-stand">
        <div class="p-balken" style="width:60px"><i style="width:${pct}%;background:${farbe}"></i></div>
        <span class="vm-row-pct">${pct}%</span>
      </div>`;
    const woerter = `<div class="vm-row-wort">
        <div class="vm-row-en">${window.escHtml(v.en)}</div>
        <div class="vm-row-de">${window.escHtml(v.de)}</div>
      </div>`;
    if (isPresetPath) return `<div class="vm-row">${woerter}${stand}</div>`;
    const realIdx = deck.vocab.indexOf(v);
    return `<div class="vm-row">${woerter}${stand}
      <button class="vm-row-edit" onclick="vmEditWord(${realIdx})" title="Bearbeiten">${iconHTML('pencil', 14)}</button>
      <button class="vm-row-del" onclick="vmDeleteWord(${realIdx})" title="Löschen">${iconHTML('trash', 14)}</button>
    </div>`;
  }).join('');
}

export function parsePastedText() {
  const ta = document.getElementById('paste-text');
  const text = (ta && ta.value || '').trim();
  if (!text) { window.esAlert({ icon: '⚠️', title: 'Kein Text', body: 'Bitte erst Text einfügen.' }); return; }
  window._reviewItems = []; _lastOCRText = text;
  bilderVerwerfen();   // eingefügter Text ersetzt eine Liste aus Bildern
  // B-10: Im Text-Reiter trennen auch „ - “, „,“ „;“ „=“ „:“ EN und DE — nur in Zeilen
  // ohne Tab oder 2+ Leerzeichen (der Scan bleibt beim bisherigen Parser).
  const zeilen = text.split('\n').map(z => z.trim()).filter(Boolean)
    .map(z => (/\t|\s{2,}/.test(z) ? z
      : /\s[-–—]\s/.test(z) ? z.replace(/\s[-–—]\s/, '\t') : z.replace(/\s*[,;=:]\s*/, '\t')));
  const items = parseVocabFromOCR(zeilen.join('\n'));
  const unerkannt = zeilen.filter(z => !parseVocabFromOCR(z).length).length;
  const existing = new Set(window.VOCAB.map(v => v.en.toLowerCase()));
  window._reviewItems = items.filter(i => i.de && i.en).map((i, idx) => ({
    id: idx, de: i.de.trim(), en: i.en.trim(),
    isDuplicate: existing.has(i.en.toLowerCase())
  }));
  if (window._reviewItems.length === 0) {
    window.esAlert({ icon: '🤔', title: 'Nichts erkannt', body: 'Keine Vokabeln im Text erkannt. Format: pro Zeile ein Vokabelpaar, getrennt durch 2+ Leerzeichen, Tab, Komma, „=“ oder „:“.\n\nBeispiel:\ncafeteria   Cafeteria\nplace, Platz' });
    return;
  }
  showReview();
  if (unerkannt) window.esToast?.(unerkannt === 1 ? '1 Zeile nicht erkannt' : `${unerkannt} Zeilen nicht erkannt`);
}

// ── Scan mit 1 bis 5 Bildern ─────────────────────────────────────────────────
// Kamera (ein Foto je Druck) oder Galerie (mehrere auf einmal). Unter dem aktiven
// Bild liegt die Bildleiste; „+“ klappt Kamera/Galerie auf. Erkannt werden nur
// Bilder, die neu sind oder seit dem letzten Erkennen verändert wurden; ihre
// Wörter ersetzen in der Prüfliste nur die Wörter desselben Bildes.
// Weg für „+“: id des Datei-Felds, mit dem das erste Bild kam (Kamera bleibt Kamera,
// Galerie bleibt Galerie).
let _plusWeg = 'scan-file';
export async function onScanFile(event) {
  const files = Array.from(event.target.files || []);
  event.target.value = '';
  if (!files.length) return;
  if (!bilder().length) _plusWeg = event.target.id === 'scan-file-galerie' ? 'scan-file-galerie' : 'scan-file';
  const status = document.getElementById('scan-status');
  status.innerHTML = '';
  const { neu, zuviel, fehler } = await bilderHinzufuegen(files);
  _scanAnsicht();
  if (!neu) status.innerHTML = _scanFehler(fehler > 1 ? 'Bilder konnten nicht geöffnet werden.' : 'Bild konnte nicht geöffnet werden.');
  else if (zuviel) status.innerHTML = _scanInfo(`Höchstens ${MAX_BILDER} Bilder – ${zuviel} ${zuviel === 1 ? 'Bild wurde' : 'Bilder wurden'} nicht übernommen.`);
  else if (fehler) status.innerHTML = _scanFehler(`${fehler} ${fehler === 1 ? 'Bild konnte' : 'Bilder konnten'} nicht geöffnet werden.`);
}

// Zuschnitt neu zeichnen und Kopf, Leisten und Knopf auffrischen.
function _scanAnsicht() {
  zuschnittAnzeigen();
  _scanTeileAuffrischen();
}
function _scanTeileAuffrischen() {
  const liste = bilder(), i = aktiverIndex();
  const titel = document.getElementById('scan-zs-titel');
  if (titel && liste.length) titel.textContent = liste.length === 1 ? 'Dein Bild' : `Bild ${i + 1} von ${liste.length}`;
  const leiste = document.getElementById('scan-leiste');
  if (leiste) leiste.innerHTML = _leisteHTML('scan');
  const info = document.getElementById('scan-leiste-info');
  if (info) info.textContent = liste.length < MAX_BILDER
    ? `${liste.length} von ${MAX_BILDER} · weitere Seite mit „+“`
    : `${MAX_BILDER} von ${MAX_BILDER} · Bild antippen zum Anpassen`;
  const los = document.getElementById('scan-zs-los-text');
  if (los) los.textContent = _losText();
  const rv = document.getElementById('rv-bilder');
  if (rv) {
    rv.style.display = liste.length ? '' : 'none';
    const rl = document.getElementById('rv-leiste-bilder');
    if (rl) rl.innerHTML = _leisteHTML('review');
  }
}
beiAenderung(_scanTeileAuffrischen);

// Bilder, die (neu) erkannt werden müssen.
function _offeneBilder() { return bilder().filter(b => b.stand !== 'ok' || b.geaendert); }

function _losText() {
  const liste = bilder(), offen = _offeneBilder();
  if (_scanAktiv) return 'Erkennung läuft …';
  if (!offen.length) return 'Weiter zur Prüfliste';
  const schonErkannt = liste.some(b => b.stand === 'ok' || b.stand === 'fehler');
  if (offen.length === 1 && (schonErkannt || liste.length > 1)) {
    const nr = liste.indexOf(offen[0]) + 1;
    return offen[0].stand === 'neu' ? `Bild ${nr} erkennen` : `Bild ${nr} neu erkennen`;
  }
  return offen.length === 1 ? 'Bild erkennen' : `${offen.length} Bilder erkennen`;
}

// Bildleiste: kleine Vorschau je Bild (aktives umrahmt, erkannte zusätzlich mit
// grünem Ring), Zustand als Abzeichen, „✕“ zum Entfernen, „+“-Kachel solange
// weniger als 5 Bilder da sind. „+“ öffnet direkt Kamera bzw. Galerie — das
// „scan-file“ im onclick lässt main.js den Klick ohne Verzögerung durch (Nutzergeste).
// Wortzahl als Abzeichen; 0 (alles doppelt oder gelöscht) neutral statt grün.
function _standZahl(n) { return `<span class="scan-kachel-stand ${n ? 'is-ok' : 'is-leer'}">${n}</span>`; }
function _leisteHTML(ort) {
  const liste = bilder(), aktiv = aktiverIndex();
  const kacheln = liste.map((b, i) => {
    const stand = b.stand === 'laeuft' ? '<span class="scan-kachel-stand is-laeuft"><span class="scan-dots" data-ui="dots">…</span></span>'
      : b.stand === 'fehler' && !b.geaendert ? `<span class="scan-kachel-stand is-fehler">${iconHTML('close', 14)}</span>`
      : b.stand === 'ok' && b.geaendert ? `<span class="scan-kachel-stand is-geaendert">${iconHTML('refresh', 14)}</span>`
      : b.stand === 'ok' ? _standZahl(window._reviewItems.filter(it => it.bild === b.id).length) : '';
    const ist = ort === 'scan' && i === aktiv;
    const erkannt = b.stand === 'ok' && !b.geaendert;
    return `<span class="scan-kachel-platz"><button class="scan-kachel${ist ? ' is-aktiv' : ''}${erkannt ? ' is-erkannt' : ''}" onclick="${ort === 'scan' ? 'scanBildTipp' : 'rvBildOeffnen'}(${i})"`
      + ` aria-label="Bild ${i + 1}${ist ? ' (ausgewählt)' : ''}"${ist ? ' aria-current="true"' : ''}>`
      + `<img src="${b.vorschau}" alt="">${stand}</button>`
      + `<button class="scan-kachel-weg" onclick="scanBildWeg(${i},'${ort}')" aria-label="Bild ${i + 1} entfernen">${iconHTML('close', 14)}</button></span>`;
  }).join('');
  const plus = liste.length < MAX_BILDER
    ? `<button class="scan-kachel scan-kachel--plus" onclick="${ort === 'scan' ? 'scanPlus' : 'rvBildPlus'}('${_plusWeg}')" aria-label="Weiteres Bild hinzufügen">${iconHTML('plus', 28)}</button>`
    : '';
  return kacheln + plus;
}

export function scanBildTipp(i) {
  if (_scanAktiv) return;
  bildWaehlen(i);
  _scanTeileAuffrischen();
}
// „+“: gleich Kamera bzw. Galerie öffnen (weg = id des Datei-Felds).
export function scanPlus(weg) {
  if (_scanAktiv) return;
  document.getElementById(weg === 'scan-file-galerie' ? 'scan-file-galerie' : 'scan-file')?.click();
}

// „✕“ an der Kachel: Bild entfernen. Stehen von ihm schon Wörter in der Prüfliste,
// erst nachfragen. ort: 'scan' oder 'review' (dort die Liste neu zeichnen).
export async function scanBildWeg(i, ort) {
  if (_scanAktiv) return;
  const b = bilder()[i];
  if (!b) return;
  const woerter = window._reviewItems.filter(it => it.bild === b.id).length;
  if (woerter) {
    const ok = await window.esConfirm({ icon: '🗑️', title: `Bild ${i + 1} entfernen?`,
      body: `${woerter} ${woerter === 1 ? 'Wort' : 'Wörter'} von diesem Bild ${woerter === 1 ? 'wird' : 'werden'} aus der Prüfliste genommen.`,
      ok: 'Entfernen', cancel: 'Behalten', danger: true });
    if (!ok) return;
  }
  bildEntfernen(i);
  window._reviewItems = window._reviewItems.filter(it => it.bild !== b.id).map((it, idx) => ({ ...it, id: idx }));
  document.getElementById('scan-status').innerHTML = '';
  if (ort === 'review') {
    if (!bilder().length && !window._reviewItems.length) { rvZurueck(); return; }
    renderReviewList();
  } else _scanAnsicht();
}
export function scanZsLos() {
  if (_scanAktiv) return;
  if (!_offeneBilder().length) { showReview(); return; }
  startScan();
}

// Aus der Prüfliste: Bild antippen → Zuschnitt dieses Bildes; „+“ → weitere Seite.
export function rvBildOeffnen(i) {
  showScreen('scan-screen');
  vmTab('scan');
  bildWaehlen(i);
  _scanTeileAuffrischen();
  document.getElementById('scan-zuschnitt')?.scrollIntoView({ block: 'start' });
}
export function rvBildPlus(weg) {
  showScreen('scan-screen');
  vmTab('scan');
  scanPlus(weg);
}
// Zurück aus der Prüfliste: Scan-Fläche neu zeichnen (war ausgeblendet).
export function rvZurueck() {
  showScreen('scan-screen');
  if (document.getElementById('vm-pane-scan')?.style.display !== 'none') _scanAnsicht();
}

// Zustandszeile unter der Scan-Fläche (3.4): gelbe Pille mit drei Punkten,
// solange es läuft; rosa Pille mit Kreuz bei einem Fehler.
const _SCAN_PUNKTE = { a: [1, .55, .25], b: [.25, 1, .55] };
function _scanLaeuft(text, muster, wartet) {
  const punkte = _SCAN_PUNKTE[muster].map(o => `<span style="opacity:${o}"></span>`).join('');
  const dots = wartet ? '<span class="scan-dots" data-ui="dots">…</span>' : '';
  return `<div class="scan-zustand"><span class="scan-punkte">${punkte}</span><span>${text}${dots}</span></div>`;
}
function _scanFehler(text) {
  return `<div class="scan-zustand scan-zustand--fehler"><span class="scan-kreuz">${iconHTML('close', 14)}</span><span>${text}</span></div>`;
}
// Neutraler Hinweis (gelbe Pille ohne Punkte), z. B. „höchstens 5 Bilder“.
function _scanInfo(text) {
  return `<div class="scan-zustand scan-zustand--info"><span>${text}</span></div>`;
}

// PaddleOCR (PP-OCRv5) lokal aus vendor/ und models/: wird beim ersten Öffnen des
// Scan-Tabs im Hintergrund geladen; der Service Worker hält die Dateien danach
// dauerhaft (STATIC_CACHE). Klappt das nicht (z. B. Browser ohne WASM-SIMD),
// erkennt Tesseract wie bisher.
const _PADDLE = {
  ort: 'vendor/ort-1.31.1/ort.wasm.bundle.min.mjs',
  wasm: 'vendor/ort-1.31.1/ort-wasm-simd-threaded.wasm',
  det: 'models/paddle-v5/ch_PP-OCRv5_det_mobile.onnx',
  rec: 'models/paddle-v5/latin_PP-OCRv5_rec_mobile.onnx',
  zeichen: 'models/paddle-v5/latin_PP-OCRv5_rec_mobile.dict.json',
};
// Englische Wortliste (SCOWL, wie die Wortprüfung): korrigiert unsichere Buchstaben.
// Optional — fehlt sie, läuft der Scan ohne Korrektur.
let _woerterLaeuft = null;
function _woerterbuch() {
  if (!_woerterLaeuft) {
    _woerterLaeuft = (async () => {
      const { WOERTER_ORDNER, entpacken } = await import('./wortpruefung-daten.js');
      const datei = WOERTER_ORDNER + 'en.txt';
      const r = await fetch(new URL(datei, document.baseURI).href);
      if (!r.ok) throw new Error(datei + ': ' + r.status);
      return new Set(entpacken(await r.text(), true).woerter.map(w => w.toLowerCase()));
    })().catch(e => { console.warn('[scan] Wortliste nicht verfügbar:', e?.message); _woerterLaeuft = null; return null; });
  }
  return _woerterLaeuft;
}
let _paddleLaeuft = null;
function _paddleVorbereiten() {
  _woerterbuch();
  if (!_paddleLaeuft) {
    const url = p => new URL(p, document.baseURI).href;
    const holen = async p => { const r = await fetch(url(p)); if (!r.ok) throw new Error(p + ': ' + r.status); return r; };
    _paddleLaeuft = (async () => {
      const ort = await import(url(_PADDLE.ort));
      ort.env.wasm.numThreads = 1;
      ort.env.wasm.wasmPaths = { wasm: url(_PADDLE.wasm) };
      const [det, rec, zeichen] = await Promise.all([
        holen(_PADDLE.det).then(r => r.arrayBuffer()),
        holen(_PADDLE.rec).then(r => r.arrayBuffer()),
        holen(_PADDLE.zeichen).then(r => r.json()),
      ]);
      await paddleLaden(ort, { det: new Uint8Array(det), rec: new Uint8Array(rec) }, zeichen);
    })();
    _paddleLaeuft.catch(e => { console.warn('[scan] PaddleOCR nicht verfügbar:', e?.message); _paddleLaeuft = null; });
  }
  return _paddleLaeuft;
}

let _scanAktiv = false;
async function startScan() {
  if (_scanAktiv) return;
  const status = document.getElementById('scan-status');
  const knoepfe = document.querySelectorAll('#scan-zuschnitt button');
  const liste = bilder();
  // Erster Lauf dieser Bilder: Prüfliste neu (wie bisher). Danach ersetzt jedes
  // Bild nur seine eigenen Wörter.
  if (!liste.some(b => b.stand === 'ok' || b.stand === 'fehler')) { window._reviewItems = []; _lastOCRText = ''; }
  const offen = _offeneBilder();
  _scanAktiv = true;
  knoepfe.forEach(b => b.disabled = true);
  let letzterRoh = '', fehlerText = '';
  try {
    for (const b of offen) {
      b.stand = 'laeuft';
      _scanTeileAuffrischen();
      document.querySelectorAll('#scan-zuschnitt button').forEach(k => k.disabled = true);
      const vor = offen.length > 1 || liste.length > 1 ? `Bild ${liste.indexOf(b) + 1}: ` : '';
      const erg = await _bildLauf(b, (text, muster, wartet) => { status.innerHTML = _scanLaeuft(vor + text, muster, wartet); });
      b.geaendert = false;
      if (erg.fehler) { b.stand = 'fehler'; b.anzahl = 0; fehlerText = erg.fehler; }
      else { b.stand = 'ok'; b.anzahl = _bildWoerterEinsetzen(b, erg.items); }
      if (erg.roh) { letzterRoh = erg.roh; _lastOCRText = erg.roh; }
    }
  } finally {
    _scanAktiv = false;
    _scanTeileAuffrischen();
    document.querySelectorAll('#scan-zuschnitt button').forEach(k => k.disabled = false);
  }
  // H4: Hat das Kind den Scan inzwischen verlassen (Zurück, Menü, Spiel), öffnet
  // sich die Prüfliste nicht mehr über dem fremden Screen.
  if (document.getElementById('scan-screen')?.style.display === 'none') return;
  if (window._reviewItems.length) { status.innerHTML = ''; showReview(); return; }
  // Gar keine Wörter: Hinweis wie bisher, mit Rohtext des letzten Bildes.
  if (!letzterRoh || letzterRoh.trim().length < 5) {
    status.innerHTML = _scanFehler(fehlerText || 'Kein Text erkannt. Bitte ein klareres Foto versuchen.');
    return;
  }
  status.innerHTML = _scanFehler('Keine Vokabeln automatisch erkannt.') + `
      <div class="scan-tipp">Tipps: Foto gerade halten, gute Beleuchtung, klare Schrift.</div>
      <details class="scan-roh">
        <summary>${iconHTML('lupe', 14)}Erkannter Rohtext anzeigen</summary>
        <pre>${letzterRoh.slice(0, 1500).replace(/&/g, '&amp;').replace(/</g, '&lt;')}</pre>
      </details>
      <button onclick="_reviewItems=[];showReview()" class="scan-manuell">${iconHTML('pencil', 14)}Wörter manuell eingeben</button>`;
}

// Setzt die Wörter von Bild b in die Prüfliste: alte Wörter dieses Bildes raus,
// Wörter, die schon von einem anderen Bild drinstehen, nicht doppelt. Reihenfolge
// wie die Bilder, von Hand ergänzte Zeilen bleiben am Ende. Liefert die Anzahl.
function _bildWoerterEinsetzen(b, items) {
  const andere = window._reviewItems.filter(i => i.bild !== b.id);
  const schon = new Set(andere.map(i => (i.en || '').trim().toLowerCase()));
  const existing = new Set(window.VOCAB.map(v => v.en.toLowerCase()));
  const neu = [];
  for (const i of items) {
    if (!i.de || !i.en) continue;
    const en = i.en.trim(), k = en.toLowerCase();
    if (schon.has(k)) continue;
    schon.add(k);
    neu.push({ de: i.de.trim(), en, bild: b.id, isDuplicate: existing.has(k) });
  }
  const ids = bilder().map(x => x.id);
  const liste = [];
  for (const id of ids) liste.push(...(id === b.id ? neu : andere.filter(i => i.bild === id)));
  liste.push(...andere.filter(i => !ids.includes(i.bild)));
  liste.forEach((it, idx) => { it.id = idx; });
  window._reviewItems = liste;
  return neu.length;
}

// Ein Bild erkennen. Liefert { items, roh } oder { fehler, roh }.
async function _bildLauf(b, melden) {
  melden('Bild wird vorbereitet', 'a', true);
  // Zeichnen lassen, bevor das Rechnen den Hauptthread blockiert.
  await new Promise(r => setTimeout(r, 30));

  let bild = null, px = null;
  try {
    px = await zuschnittBild(b);
    if (px) {
      bild = document.createElement('canvas');
      bild.width = px.width; bild.height = px.height;
      bild.getContext('2d').putImageData(new ImageData(px.data, px.width, px.height), 0, 0);
    }
  } catch(e) { console.warn('[scan] Zuschnitt fehlgeschlagen:', e?.message); }
  if (!bild) return { fehler: 'Bild konnte nicht vorbereitet werden.' };

  let rawText = '', woerter = [];
  // Erst PaddleOCR; beim allerersten Scan werden hier ggf. noch die Modelle geladen.
  try {
    melden('Texterkennung wird geladen', 'b', true);
    await _paddleVorbereiten();
    const erg = await paddleErkennen(px, async anteil => {
      melden(`Texterkennung: ${Math.round(anteil * 100)} %`, 'b', false);
      await new Promise(r => setTimeout(r, 0));
    });
    rawText = erg.text || '';
    woerter = erg.woerter;
  } catch(e) {
    console.warn('[scan] PaddleOCR fehlgeschlagen, nehme Tesseract:', e?.message);
    rawText = ''; woerter = [];
  }

  let worker = null;
  if (!rawText) try {
    // OCR-Library erst hier laden (vorher blockierte sie jeden App-Start)
    await ensureTesseract();
    worker = await Tesseract.createWorker('eng+deu', 1, {
      logger: m => {
        if (m.status === 'recognizing text') {
          const pct = Math.round((m.progress || 0) * 100);
          melden(`Texterkennung: ${pct} %`, 'b', false);
        }
      }
    });
    // Seitenlayout automatisch (PSM 3): erkennt die Spalten der Vokabelliste.
    await worker.setParameters({ tessedit_pageseg_mode: '3' });
    const { data } = await worker.recognize(bild);
    rawText = data.text || '';
    woerter = (data.words || []).map(w => ({ text: w.text, bbox: w.bbox }));
  } catch(e) {
    console.warn('[scan] Texterkennung fehlgeschlagen:', e?.message);
    return { fehler: 'Texterkennung fehlgeschlagen' };
  } finally {
    worker?.terminate().catch(() => {});
  }

  if (!rawText || rawText.trim().length < 5) return { fehler: 'Kein Text erkannt. Bitte ein klareres Foto versuchen.', roh: rawText };

  // Erst über die Lage der Wörter (Spalten Englisch | Deutsch), sonst wie bisher.
  let items = [];
  try { const zeilen = vokabelZeilen(woerter, await _woerterbuch()); if (zeilen) items = parseVocabFromOCR(zeilen); }
  catch(e) { console.warn('[scan] Spaltenerkennung fehlgeschlagen:', e?.message); }
  if (items.length === 0) items = parseVocabFromOCR(rawText);
  if (items.length === 0) return { fehler: 'Keine Vokabeln automatisch erkannt.', roh: rawText };
  return { items, roh: rawText };
}

function parseVocabFromOCR(rawText) {
  const deChars = /[äöüÄÖÜßẞ]/;

  function clean(s) {
    return s
      .replace(/[’‘´`]/g, "'")
      .replace(/\s*[\[|({]\s*[^\]\|)}]{1,40}[\]|)}]\s*/g, ' ')
      .replace(/\s*\([^)]*\)\s*/g, ' ')
      .replace(/^[•·\-\*~«»"""'„_—–]+\s*/, '')
      .replace(/[•·~«»"""„_]+|'(?![A-Za-z])|(?<![A-Za-z])'/g, ' ')
      .replace(/[;,/].*$/, '')
      .replace(/\s{2,}/g, ' ')
      .replace(/^\s*\d+\s*/, '')
      .replace(/[\.:]+$/, '')
      .replace(/^[—–\-]+\s*/, '')
      .trim();
  }
  function isEnglishLike(s) {
    if (!s || deChars.test(s)) return false;
    return /^[a-zA-Z][a-zA-Z'\s\-]*$/.test(s) && s.length >= 2 && s.length <= 30;
  }
  function looksGerman(s) {
    if (!s) return false;
    if (deChars.test(s)) return true;
    if (/^[A-ZÄÖÜ][a-zäöüß]/.test(s)) return true;
    if (/\b(der|die|das|ein|eine|nicht|sich|werden|haben|sein|machen|in der|am|im|auf|bei|zu|von|mit|für|sprechen|kaufen|reden|essen|mag|gefällt|gefallt|viel)\b/i.test(s)) return true;
    if (/\w(ung|heit|keit|schaft|tum|chen|lein)\b/i.test(s)) return true;
    return false;
  }

  const pairs = [];
  for (let line of rawText.split('\n')) {
    line = line.trim();
    if (!line || line.length < 3) continue;
    if (/^\d+$/.test(line)) continue;
    if (!/[a-zA-ZäöüÄÖÜß]/.test(line)) continue;
    line = line.replace(/\bp\.?\s*\d+\s*/gi, ' ').trim();

    let s = line.replace(/\s*[\[|({]\s*[^\]\|)}]{1,40}[\]|)}]\s*/g, '\t');
    s = s.replace(/[\[|]\s*['ːə:ɪæɑɔʊʃʒθðŋʌɛɒʔ`_a-z\.\s]{1,30}/g, '\t');
    s = s.replace(/\s{2,}/g, '\t');

    let parts = s.split('\t').map(p => p.trim()).filter(p => p);
    if (parts.length < 2 && line.length >= 5) {
      const m = line.match(/^([a-zA-Z][a-zA-Z'\s\-]+?)\s+(.+)$/);
      if (m) parts = [m[1].trim(), m[2].trim()];
      else continue;
    }
    if (parts.length < 2) continue;

    let enPart = clean(parts[0]);
    let dePart = clean(parts.slice(1).join(' '));

    if (!isEnglishLike(enPart) && isEnglishLike(dePart) && (deChars.test(enPart) || looksGerman(enPart))) {
      [enPart, dePart] = [dePart, enPart];
    }
    if (!enPart || !dePart) continue;
    if (enPart.length < 2 || dePart.length < 2) continue;
    if (enPart.split(/\s+/).length > 5 || dePart.split(/\s+/).length > 6) continue;
    if (/^\d+$/.test(enPart) || /^\d+$/.test(dePart)) continue;
    if (!isEnglishLike(enPart)) {
      const c2 = enPart.replace(/[^a-zA-Z'\s\-]/g, '').replace(/\s{2,}/g, ' ').trim();
      if (c2 && isEnglishLike(c2)) enPart = c2;
      else continue;
    }
    pairs.push({ en: enPart, de: dePart });
  }

  const seen = new Set();
  return pairs.filter(p => {
    const k = p.en.toLowerCase();
    if (seen.has(k)) return false;
    seen.add(k); return true;
  });
}

export function showReview() {
  showScreen('review-screen');
  _scanTeileAuffrischen();
  renderReviewList();
  _rvAllePruefen();
}

// ── Wortprüfung in der Prüfliste ────────────────────────────────────────────
// Jede Zeile wird im Hintergrund geprüft (pruefen.js). Eindeutige Tippfehler werden
// korrigiert und markiert (rückgängig machbar), Unsinn wird rot markiert und
// blockiert „Zur Vokabelliste hinzufügen“. Hinweise (deutsche Zusammensetzungen)
// sperren nicht. Lassen sich die Wortlisten nicht laden, wird nichts gesperrt.
let _rvLaeuft = 0;
function _rvPruefen(item) {
  const de = (item.de || '').trim(), en = (item.en || '').trim();
  const nr = item._nr = (item._nr || 0) + 1;
  if (!de || !en) { item.pr = null; item._p = null; return Promise.resolve(); }
  _rvLaeuft++;
  item._p = pruefeEintrag(de, en).then(e => {
    if (nr !== item._nr) return;
    if (!e) { item.pr = null; return; }
    const pr = {};
    for (const s of ['de', 'en']) {
      const x = e.seiten[s], wert = s === 'de' ? de : en;
      if (item.frei?.[s] === wert) { pr[s] = null; continue; }      // „rückgängig“: so gewollt
      pr[s] = { fehler: x.fehler, hinweise: x.hinweise, korr: x.korr };
      if (!x.fehler.length && e[s] !== wert) {
        if (x.korr.length) (item.vorher ||= {})[s] = wert;
        item[s] = e[s];
      }
    }
    item.pr = pr;
  }).finally(() => { _rvLaeuft--; });
  return item._p;
}
function _rvFehler(item) { return !!item.pr && ['de', 'en'].some(s => item.pr[s]?.fehler.length); }

async function _rvAllePruefen() {
  const items = window._reviewItems;
  _rvZaehler();
  for (const item of items) {
    if (window._reviewItems !== items) return;
    await _rvPruefen(item);
    _rvZeileAktualisieren(item);
  }
  _rvZaehler();
}

function _rvZaehler() {
  _entwurfBald();
  const count = document.getElementById('review-count');
  if (!count || !window._reviewItems.length) return;
  const offen = window._reviewItems.filter(_rvFehler).length;
  count.textContent = `${window._reviewItems.length} erkannt`
    + (_rvLaeuft ? ' · wird geprüft …' : offen ? ` · ${offen} prüfen` : '');
}

// Meldungen unter einer Zeile: rot (gesperrt), mint (korrigiert). Keine Auswahl
// „meintest du …“ mehr — beim Tippen übersetzt die andere Seite live (10.11.2026).
function _rvMeldungen(item, i) {
  const pr = item.pr;
  if (!pr) return '';
  const h = [];
  for (const s of ['en', 'de']) {
    const x = pr[s];
    if (!x) continue;
    for (const f of x.fehler) h.push(`<div class="rv-meldung rv-meldung--fehler"><span>${window.escHtml(fehlerSatz(s, f))}</span></div>`);
    if (x.fehler.length) continue;
    for (const k of x.korr) h.push(`<div class="rv-meldung rv-meldung--korr"><span>korrigiert: ${window.escHtml(k.von)} → <b>${window.escHtml(k.zu)}</b></span><button class="rv-chip" onclick="rvRueckgaengig(${i},'${s}')">Rückgängig</button></div>`);
  }
  return h.join('');
}

function _rvZeile(item, i) {
  const feld = s => {
    const fehler = item.pr?.[s]?.fehler.length;
    return `<label class="rv-feld-zeile"><span class="rv-sprache">${s.toUpperCase()}</span>`
      + `<textarea rows="1" class="rv-feld${fehler ? ' is-fehler' : ''}" data-s="${s}" placeholder="${s === 'de' ? 'Deutsch' : 'Englisch'}"`
      + ` oninput="rvEingabe(${i},'${s}',this)" onchange="rvGeaendert(${i})" onkeydown="if(event.key==='Enter'){event.preventDefault();this.blur()}">${window.escHtml(item[s])}</textarea></label>`;
  };
  return `<div class="review-item${item.isDuplicate ? ' is-doppelt' : ''}${_rvFehler(item) ? ' is-fehler' : ''}" id="ritem-${i}">
      <div class="rv-felder">${feld('en')}${feld('de')}</div>
      <div class="rv-rechts">
        ${item.isDuplicate ? `<span class="review-doppelt" title="Bereits vorhanden">${iconHTML('check', 14)}</span>` : ''}
        <button class="review-del" onclick="removeReviewItem(${i})" title="Entfernen">${iconHTML('trash', 14)}</button>
      </div>
      <div class="rv-meldungen">${_rvMeldungen(item, i)}</div>
    </div>`;
}

function _rvHoehe(el) { el.style.height = 'auto'; el.style.height = (el.scrollHeight + el.offsetHeight - el.clientHeight) + 'px'; }

// Nur Meldungen, Rahmen und Feldwerte einer Zeile neu setzen — das Feld mit dem
// Cursor bleibt erhalten.
function _rvZeileAktualisieren(item) {
  const i = window._reviewItems.indexOf(item);
  const row = document.getElementById('ritem-' + i);
  if (!row) return;
  row.classList.toggle('is-fehler', _rvFehler(item));
  row.querySelectorAll('textarea').forEach(ta => {
    const s = ta.dataset.s;
    if (ta.value !== item[s] && document.activeElement !== ta) { ta.value = item[s]; _rvHoehe(ta); }
    ta.classList.toggle('is-fehler', !!item.pr?.[s]?.fehler.length);
  });
  row.querySelector('.rv-meldungen').innerHTML = _rvMeldungen(item, i);
  _rvZaehler();
}

// ── Live-Übersetzung beim Tippen (10.11.2026) ──
// Kurz nach dem Tippen auf einer Seite: Passt die andere Seite schon (oder ist die
// Eingabe Buchstabe für Buchstabe auf dem Weg zu einer ihrer Übersetzungen), bleibt
// sie stehen; sonst kommt die beste Übersetzung aus dem Wörterbuch hinein. Was kein
// Wort ist, wird rot. Beim Tippen wird nichts automatisch korrigiert — das gibt es
// nur beim ersten Prüfen nach dem Scan.
// Schutz (10.11.2026): Die andere Seite wird nur gefüllt, wenn sie leer ist, selbst
// aus der Übersetzung stammt (item.auto) oder rot markiert ist. Was aus dem Scan
// kommt oder getippt wurde, gilt — das Buch übersetzt oft anders als das Wörterbuch
// („well | nun“), und zwei solche Seiten überschrieben sich sonst gegenseitig.
const LIVE_MS = 600;
function _rvLivePlanen(item, s) {
  if (item._lt && item._ls !== s) _rvLive(item);   // andere Seite noch offen → zuerst
  clearTimeout(item._lt);
  item._ls = s;
  item._lt = setTimeout(() => _rvLive(item), LIVE_MS);
}
function _rvLive(item) {
  clearTimeout(item._lt); item._lt = 0;
  const s = item._ls;
  if (!s) return;
  item._ls = null;
  const t = s === 'de' ? 'en' : 'de';
  item._nr = (item._nr || 0) + 1;                    // laufende Gesamtprüfung verwerfen
  const ln = item._ln ||= {}, nr = ln[s] = (ln[s] || 0) + 1;
  const lp = item._lp ||= {};
  const text = (item[s] || '').trim(), alt = item[t] || '';
  const pr = item.pr ||= {};
  if (!text) { pr[s] = null; lp[s] = null; item._p = Promise.all([lp.de, lp.en]); _rvZeileAktualisieren(item); return; }
  _rvLaeuft++;
  _rvZaehler();
  lp[s] = liveUebersetzen(s, text, alt).then(r => {
    if (nr !== ln[s]) return;
    if (!r) { pr[s] = null; return; }
    pr[s] = r.fehler.length ? { fehler: r.fehler, hinweise: [], korr: [] } : null;
    const darf = !alt.trim() || item.auto?.[t] === alt || !!pr[t]?.fehler.length;
    if (r.neu && darf && item[t] === alt) {
      item[t] = r.neu; pr[t] = null;
      (item.auto ||= {})[t] = r.neu;
      if (item.vorher) delete item.vorher[t];
      // Steht der Cursor schon im anderen Feld (noch unverändert), auch dort einsetzen.
      const ta = document.querySelector(`#ritem-${window._reviewItems.indexOf(item)} textarea[data-s="${t}"]`);
      if (ta && ta === document.activeElement && ta.value === alt) { ta.value = r.neu; _rvHoehe(ta); }
    }
  }).finally(() => { _rvLaeuft--; _rvZeileAktualisieren(item); });
  item._p = Promise.all([lp.de, lp.en]);
}

export function rvEingabe(i, s, el) {
  const item = window._reviewItems[i];
  if (!item) return;
  item[s] = el.value.replace(/\n/g, ' ');
  _rvHoehe(el);
  if (item.vorher) delete item.vorher[s];
  if (item.auto) delete item.auto[s];   // selbst getippt: wird nicht mehr überschrieben
  _rvLivePlanen(item, s);
}
// Feld verlassen: nicht erst auf die Tipp-Pause warten.
export function rvGeaendert(i) {
  const item = window._reviewItems[i];
  if (item?._lt) _rvLive(item);
}
export function rvRueckgaengig(i, s) {
  const item = window._reviewItems[i];
  if (!item?.vorher?.[s]) return;
  item[s] = item.vorher[s];
  (item.frei ||= {})[s] = item[s];
  delete item.vorher[s];
  if (item.pr) item.pr[s] = null;
  _rvZeileAktualisieren(item);
}

export function renderReviewList() {
  const list = document.getElementById('review-list');
  const count = document.getElementById('review-count');
  if (window._reviewItems.length === 0) {
    list.innerHTML = '<div class="vm-empty">Keine Wörter – füge welche manuell hinzu!</div>';
    count.textContent = '';
    return;
  }
  // Zeilen als Karten wie in 3.6; die Felder bleiben direkt bearbeitbar (F-39).
  // Englisch und Deutsch untereinander, lange Einträge brechen um.
  list.innerHTML = window._reviewItems.map(_rvZeile).join('');
  list.querySelectorAll('textarea').forEach(_rvHoehe);
  // Kopfzeile kurz wie 3.6 (F-42); bereits vorhandene Wörter bleiben grau.
  _rvZaehler();
}

export function removeReviewItem(i) {
  window._reviewItems.splice(i, 1);
  window._reviewItems = window._reviewItems.map((item, idx) => ({ ...item, id: idx }));
  renderReviewList();
}

// „+ Wort manuell ergänzen" (3.6, F-41): hängt eine leere Zeile an und setzt
// den Cursor ins erste Feld. Vorher gab es hier keine Felder — nach einem
// Fehlscan führte „Wörter manuell eingeben" auf eine leere Liste.
export function addReviewItem() {
  window._reviewItems.push({ id: window._reviewItems.length, de: '', en: '', isDuplicate: false });
  renderReviewList();
  const row = document.getElementById('review-list').lastElementChild;
  row?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  row?.querySelector('textarea')?.focus();
}

export async function confirmAddVocab() {
  // Erst die Wortprüfung abwarten (Feld eben verlassen, Liste lädt noch).
  for (const i of window._reviewItems) if (i._lt) _rvLive(i);
  const offen = window._reviewItems.filter(i => (i.de || '').trim() && (i.en || '').trim() && (i._p === undefined || i._p));
  for (const i of offen) { if (i._p === undefined) _rvPruefen(i); }
  await Promise.all(offen.map(i => i._p));
  window._reviewItems.forEach(_rvZeileAktualisieren);
  const erster = window._reviewItems.findIndex(_rvFehler);
  if (erster >= 0) {
    document.getElementById('ritem-' + erster)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    window.esAlert({ icon: '⚠️', title: 'Bitte noch prüfen', body: 'Rot markierte Wörter gibt es so nicht. Bitte korrigieren oder die Zeile löschen.' });
    return;
  }
  // Bereits vorhandene Wörter kommen nicht doppelt hinein — auch nicht aus
  // einer von Hand ergänzten Zeile (die wird erst beim Hinzufügen geprüft).
  const vorhanden = new Set(window.VOCAB.map(v => v.en.toLowerCase()));
  const toAdd = window._reviewItems.filter(i => i.de.trim() && i.en.trim() && !i.isDuplicate
    && !vorhanden.has(i.en.trim().toLowerCase()));
  if (toAdd.length === 0) {
    window.esAlert({ icon: 'ℹ️', title: 'Nichts hinzuzufügen', body: 'Keine neuen Wörter zum Hinzufügen (alle bereits vorhanden oder leer).' });
    return;
  }
  const deck = _vmDeck();
  toAdd.forEach(i => {
    const v = { de: i.de.trim(), en: i.en.trim() };
    // In draft mode window.VOCAB IS deck.vocab — skip double-push
    if (!window._draftDeck) window.VOCAB.push(v);
    deck.vocab.push(v);
  });
  if (!window._draftDeck) {
    persist();
    if (window.currentUser) { markDirty('deck', deck.id); commitDirty(); }
  }
  // T2/H3: Geräte-Zurück = OK (sonst fehlte der Folgeschritt).
  window.esAlert({ icon: '✅', title: 'Hinzugefügt', body: `${toAdd.length} neue Vokabel${toAdd.length === 1 ? '' : 'n'} zur Lernliste hinzugefügt!`, zurueck: '.p-dlg-btn' }).then(() => {
    window._reviewItems = [];
    openVocabManager();
    // In den Reiter Liste (10.11.2026): dort stehen die neuen Wörter und im Entwurf
    // „Bestätigen“ — im Startreiter Scan sah man beides nicht.
    if (document.querySelector('.vm-tab[data-tab="list"]')) vmTab('list');
  });
}

// ════════════════════════════════════════════════
//  PRESET CATEGORIES
// ════════════════════════════════════════════════
let _presetCache = null;
let _presetLoading = false;
// S-6 (24.11.2026): Die Vorlagen lebten nur im Arbeitsspeicher — offline blieben
// Vorlagen-Reiter, Fortschritt und der Wort-Nachschub im Kampf leer. Jetzt liegt die
// zuletzt geladene Liste (≈ 40 kB, öffentliche Daten) auch lokal. Kommt sie von
// dort, fragt die App höchstens einmal je Minute erneut beim Server nach.
const PRESET_LS = 'es_presets_v1';
let _presetAusKopie = 0;   // Zeitpunkt, seit dem die lokale Kopie gilt (0 = Server)

function _presetKopieLesen() {
  try { const d = JSON.parse(localStorage.getItem(PRESET_LS) || 'null'); return Array.isArray(d) && d.length ? d : null; }
  catch (e) { return null; }
}

async function _loadPresetCategories() {
  // null = noch nicht (erfolgreich) geladen
  if (_presetCache !== null && (!_presetAusKopie || Date.now() - _presetAusKopie < 60000)) return _presetCache;
  // 30.11.2026: Liegt eine lokale Kopie vor, sofort mit ihr antworten und den Server
  // im Hintergrund fragen. Vorher wartete der erste Blick nach jedem App-Start
  // (Profil-Fortschritt, Deck-Statistik, Vorlagen) auf das Netz — am Handy oft Sekunden.
  if (_presetCache === null) {
    const kopie = _presetKopieLesen();
    if (kopie) { _presetCache = kopie; _presetAusKopie = Date.now(); }
  }
  if (_presetCache !== null) {
    if (!_presetLoading) _presetVomServer().catch(() => {});
    return _presetCache;
  }
  return _presetVomServer();
}

async function _presetVomServer() {
  if (_presetLoading) {
    while (_presetLoading) await new Promise(r => setTimeout(r, 80));
    return _presetCache || [];
  }
  _presetLoading = true;
  try {
    const { data, error } = await supabase
      .from('preset_categories')
      .select('id, name, slug, sort_order, words, difficulty')
      .order('sort_order');
    if (error) throw error;
    // B-02: Eine leere Antwort (Netz wackelt, Tabelle kurz leer) nicht für die ganze
    // Sitzung merken — der nächste Tab-Click fragt erneut.
    if (data && data.length) {
      _presetCache = data; _presetAusKopie = 0;
      try { localStorage.setItem(PRESET_LS, JSON.stringify(data)); } catch (e) {}
      console.log('[presets] geladen:', data.length, 'Kategorien');
      _presetLoading = false;
      return data;
    }
    throw new Error('leere Antwort');
  } catch(e) {
    // Bei Fehler: lokale Kopie (sonst leer) — der nächste Aufruf fragt wieder an.
    const kopie = _presetKopieLesen();
    _presetCache = kopie; _presetAusKopie = kopie ? Date.now() : 0;
    console.warn('[presets] Laden fehlgeschlagen:', e.message, kopie ? '→ lokale Kopie (' + kopie.length + ')' : '');
  }
  _presetLoading = false;
  return _presetCache || [];
}

// Öffentlicher Zugriff auf die (gecachten) Vorlagen-Kategorien — für Aggregationen
// außerhalb dieses Moduls (z.B. Fortschritt-Seite, Vorlagen-Namen-Lookup).
export async function getPresetCategories() {
  return _loadPresetCategories();
}
/** Alle Vorlagen-Wörter, soweit schon geladen (ohne zu warten). */
export const vorlagenWoerterSofort = () => (_presetCache || []).flatMap((c) => c.words || []);

// Globaler Fortschritt einer Vorlage — deck-unabhängig.
// Gibt null zurück wenn die Vorlage noch nie irgendwo gespielt wurde,
// sonst { mastered, total, pct }.
// Wörter kommen aus cat.words (Preset-Cache), nicht aus einem Deck.
function _presetProgress(cat, isActive = false) {
  const globalCp = window.SD?.globalPresetStats?.categoryProgress?.[cat.id];
  if (!isActive && !(globalCp?.played > 0)) return null;
  const deck = _vmDeck();
  const words = (deck?.vocab || []).filter(v => v._presetId === cat.id);
  if (words.length === 0) return isActive ? { pct: 0 } : null;
  const ws = window.SD?.globalPresetStats?.wordStats || {};
  let totalScore = 0;
  for (const suf of ['_mc', '_sp', '_pr']) {
    for (const v of words) totalScore += wortScore(ws, v, suf, v._presetId).score;
  }
  const pct = words.length > 0 ? Math.min(100, Math.round((totalScore / 3 / words.length) * 100)) : 0;
  return { pct };
}

// Fortschrittsbalken für Vorlagen, die in einem anderen Deck aktiv sind.
// Nutzt cat.words (DB-Quelle, identisch mit dem was in das andere Deck übernommen wurde).
function _claimedBarPct(cat) {
  const words = Array.isArray(cat.words) ? cat.words : [];
  if (!words.length) return 0;
  const ws = window.SD?.globalPresetStats?.wordStats || {};
  let totalScore = 0;
  for (const suf of ['_mc', '_sp', '_pr']) {
    for (const v of words) totalScore += wortScore(ws, v, suf, cat.id).score;
  }
  return words.length > 0 ? Math.min(100, Math.round((totalScore / 3 / words.length) * 100)) : 0;
}

function _showPresetIntroModal(onDone) {
  // Aussehen nach Fragment 2.9: Truhe 4×, große Überschrift, Knopf über die Breite.
  const overlay = document.createElement('div');
  overlay.className = 'p-dlg-grund p-lv-grund';
  overlay.innerHTML = `
    <div class="p-dlg-karte p-lv-karte">
      <div class="p-pfad-symbol">${iconHTML('box', 56)}</div>
      <div class="p-lv-titel">Lernvorlagen</div>
      <div class="p-lv-text">Am besten 1 Vorlage, höchstens ${MAX_PRESET_CATEGORIES}.</div>
      <button id="_preset-intro-ok" class="p-lv-ok">Verstanden</button>
    </div>
  `;
  document.body.appendChild(overlay);
  overlay.querySelector('#_preset-intro-ok').addEventListener('click', () => {
    overlay.remove();
    if (window.SD) window.SD.presetIntroSeen = true;
    if (typeof window.persist === 'function') window.persist(window.SD);
    onDone();
  });
}

export async function renderPresetsTab() {
  const pane = document.getElementById('vm-pane-presets');
  if (!pane) return;
  pane.innerHTML = '<div class="vm-empty">Lade Vorlagen…</div>';
  const categories = await _loadPresetCategories();
  const deck = _vmDeck();
  if (!deck) return;
  const activeSet = new Set(deck.presetCategories || []);
  const atLimit = activeSet.size >= MAX_PRESET_CATEGORIES;
  const locked = deck.presetsLocked || false;
  const claimed = _getClaimedPresets();

  if (categories.length === 0) {
    pane.innerHTML = '<div class="vm-empty">Keine Verbindung. Bitte Internet prüfen.</div>';
    return;
  }

  // Aussehen nach 3.2: Stufe als farbiger Chip, rechts AN/AUS, aktive Vorlage
  // hell mit Balken darunter.
  const _DIFF_TON = { leicht: 'var(--p-ok)', mittel: 'var(--p-pfirsich)', schwer: 'var(--p-falsch)' };
  const _diffBadge = d => _DIFF_TON[d]
    ? `<span class="vm-vl-stufe" style="background:${_DIFF_TON[d]}">${d}</span>` : '';

  let headerNote = locked
    ? `<div class="vm-vl-text vm-vl-text--hinweis">${iconHTML('lock', 14)}Vorlagen sind fest gewählt</div>` : '';
  headerNote += `<div class="vm-vl-kopf"><div class="vm-vl-kicker">${categories.length} Wortgruppen</div>
    <span class="vm-vl-zahl">${activeSet.size} von ${MAX_PRESET_CATEGORIES} an</span></div>`;

  // Gesperrte Sammlung: aktive Vorlagen zuerst, inaktive dahinter
  const sortedCategories = locked
    ? [...categories.filter(c => activeSet.has(c.id)), ...categories.filter(c => !activeSet.has(c.id))]
    : categories;

  pane.innerHTML = headerNote + '<div class="vm-vl-liste">' + sortedCategories.map(cat => {
    const isOn = activeSet.has(cat.id);
    const isClaimed = !isOn && claimed.has(cat.id);
    const wordCount = Array.isArray(cat.words) ? cat.words.length : 0;

    // Karte klickbar: aktiv+nicht gesperrt (deaktivieren) ODER inaktiv+nicht claimed+nicht am Limit+nicht gesperrt (aktivieren)
    const isSelectableCard = !locked && !isOn && !isClaimed && !atLimit;
    const isClickableCard = isOn ? !locked : isSelectableCard;
    // Ausgrauung: inaktiv + (gesperrt ODER claimed ODER Limit erreicht)
    const greyOut = !isOn && (locked || isClaimed || atLimit);

    // Fortschritt: aktive Vorlage → deck.vocab-gefiltert; claimed → cat.words-Näherung
    const ownProg = _presetProgress(cat, isOn);
    const ownPct = ownProg?.pct ?? 0;
    const barPct = isOn ? ownPct : (isClaimed ? _claimedBarPct(cat) : 0);

    const kls = 'vm-vl-zeile' + (isOn ? ' is-an' : '') + (greyOut ? ' is-grau' : '') + (isClickableCard ? ' is-klickbar' : '');
    // B-03: klickbare Karten sind auch per Tastatur (Tab, Enter/Leertaste) erreichbar.
    const rowClick = isClickableCard
      ? `onclick="togglePresetCategory('${cat.id}')" role="button" tabindex="0" aria-pressed="${isOn}" aria-label="${window.escHtml(cat.name)}, ${wordCount} Wörter, ${isOn ? 'an' : 'aus'}" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();window._vlFokus='${cat.id}';togglePresetCategory('${cat.id}')}"`
      : (greyOut ? `aria-disabled="true"` : '');
    // AUS ist nur Anzeige — getippt wird die ganze Karte (wie bisher).
    const btnHtml = isOn
      ? `<button class="vm-vl-schalter is-an" ${locked ? 'disabled' : `tabindex="-1" onclick="event.stopPropagation();togglePresetCategory('${cat.id}')"`}>${iconHTML('check', 14)}AN</button>`
      : '<span class="vm-vl-schalter">AUS</span>';
    const balken = (isOn || barPct > 0)
      ? `<div class="p-balken p-balken--mittel vm-vl-balken"><i style="width:${barPct}%"></i></div>` : '';

    return `<div class="${kls}" data-vl="${cat.id}" ${rowClick}>
      <div class="vm-vl-reihe">
        <div class="vm-vl-wort">
          <div class="vm-vl-name">${window.escHtml(cat.name)}</div>
          <div class="vm-vl-anzahl">${wordCount} Wörter</div>
        </div>
        ${_diffBadge(cat.difficulty)}
        ${btnHtml}
      </div>
      ${balken}
    </div>`;
  }).join('') + '</div>';
  // B-03: Nach Umschalten per Tastatur bleibt der Fokus auf derselben Zeile.
  if (window._vlFokus) {
    pane.querySelector(`[data-vl="${window._vlFokus}"][tabindex="0"]`)?.focus();
    window._vlFokus = null;
  }
}

export function togglePresetCategory(categoryId) {
  const deck = _vmDeck();
  if (deck?.presetsLocked) return; // Sicherheits-Guard — Button ist bereits disabled
  if (!window.SD?.presetIntroSeen && !window._draftDeck) {
    _showPresetIntroModal(() => _doTogglePresetCategory(categoryId));
    return;
  }
  _doTogglePresetCategory(categoryId);
}

export function vmBack() {
  if (window._draftDeck) { _handleDraftBack(); return; }
  const deck = activeDeck();
  const hasActivePresets = (deck?.presetCategories?.length || 0) > 0;
  // Keine aktiven Vorlagen, oder bereits gesperrt → direkt weg
  if (!hasActivePresets || deck.presetsLocked) { showMenu(); return; }
  // Erste Bestätigung: erklärt den dauerhaften Lock
  const overlay = document.createElement('div');
  overlay.className = 'p-dlg-grund';
  overlay.innerHTML = _dlgHtml({
    icon: 'lock', titel: 'Sammlung sperren?',
    text: 'Danach kannst du die Vorlagen dieser Sammlung nicht mehr wechseln.',
    abId: '_vmback-cancel', ab: 'Abbrechen', okId: '_vmback-ok', ok: 'Bestätigen',
  });
  document.body.appendChild(overlay);
  overlay.querySelector('#_vmback-cancel').addEventListener('click', () => overlay.remove());
  overlay.querySelector('#_vmback-ok').addEventListener('click', () => {
    overlay.remove();
    deck.presetsLocked = true;
    syncMirrorFromActiveDeck();
    persist();
    if (window.currentUser) { markDirty('deck', deck.id); commitDirty(); }
    showMenu();
  });
}

// ════════════════════════════════════════════════
//  NEUES DECK — DRAFT-FLOW
// ════════════════════════════════════════════════

export function newDeckFlow(mode = 'free') {
  if (mode === 'student') {
    // Schülermodus: keine Vorlagen → direkt Custom-Draft, kein Pfad-Dialog.
    window._draftDeck = { id: '_draft', name: 'Neue Sammlung', vocab: [], presetCategories: [], deckPath: 'custom', presetsLocked: false, mode: 'student' };
    window.VOCAB = window._draftDeck.vocab;
    openVocabManager();
    return;
  }
  _showNewDeckPathDialog();
}

// Direkter Einstieg in die zwei Sammlungs-Wege (genutzt vom Pfad-Dialog UND vom
// Auswahl-Leerzustand im Vokabeln-Tab).
export function newDeckPreset() {
  window._draftDeck = { id: '_draft', name: 'Neue Sammlung', vocab: [], presetCategories: [], deckPath: 'preset', presetsLocked: false, mode: 'free' };
  window.VOCAB = window._draftDeck.vocab;
  openVocabManager();
}
export function newDeckCustom() {
  window._draftDeck = { id: '_draft', name: 'Neue Sammlung', vocab: [], presetCategories: [], deckPath: 'custom', presetsLocked: false, mode: 'free' };
  window.VOCAB = window._draftDeck.vocab;
  openVocabManager();
}

function _showNewDeckPathDialog() {
  const overlay = _pfadDialog('_ndp');
  document.body.appendChild(overlay);
  overlay.querySelector('#_ndp-preset').addEventListener('click', () => { overlay.remove(); newDeckPreset(); });
  overlay.querySelector('#_ndp-custom').addEventListener('click', () => { overlay.remove(); newDeckCustom(); });
  overlay.querySelector('#_ndp-cancel').addEventListener('click', () => overlay.remove());
}

function _getClaimedPresets() {
  const claimed = new Map(); // presetId → deckName
  const currentDeckId = window._draftDeck ? null : window.SD?.activeDeckId;
  for (const deck of Object.values(window.SD?.decks || {})) {
    if (!deck.presetsLocked) continue;
    if (deck.id === currentDeckId) continue;
    for (const pid of (deck.presetCategories || [])) {
      claimed.set(pid, deck.name);
    }
  }
  return claimed;
}

function _handleDraftBack() {
  const draft = window._draftDeck;
  if (!draft) return;
  if (draft.deckPath === 'preset') {
    if (!draft.presetCategories.length) { _abortDraft(); return; }
    _showDraftLockDialog(draft);
  } else {
    if (!draft.vocab.length) { _abortDraft(); return; }
    _showCustomNameDialog(draft);
  }
}

function _abortDraft() {
  delete window._draftDeck;
  syncMirrorFromActiveDeck(); // restores window.VOCAB to active deck
  showMenu();
  _entwurfMerken();
}

function _confirmDraftDeck(draft, name) {
  const id = createDeck(name, draft.mode || 'free');
  const deck = window.SD.decks[id];
  // Spread-copy: window.VOCAB points to draft.vocab's same array; syncMirrorFromActiveDeck
  // would call window.VOCAB.length=0 and wipe deck.vocab if they shared the reference.
  deck.vocab = [...draft.vocab];
  deck.presetCategories = [...draft.presetCategories];
  deck.deckPath = draft.deckPath;
  deck.presetsLocked = draft.presetsLocked;
  delete window._draftDeck;
  switchDeck(id); // calls syncMirrorFromActiveDeck + persist
  if (window.currentUser) { markDirty('deck', id); commitDirty(); }
  showMenu();
  _entwurfMerken();
}

// Dialog-Gerüst wie esConfirm in dialog.js (Emblem, Titel, Vondu-Kasten,
// Knöpfe) für die drei Dialoge dieses Moduls mit eigenen Knopf-IDs.
function _dlgHtml({ icon, titel, text, feld = '', abId, ab, okId, ok }) {
  const vondu = text ? `<div class="p-dlg-vondu"><img src="vondu-logo.svg" alt="Vondu" width="48" height="46" data-ui="bob" data-a="1"><div class="p-dlg-text">${text}</div></div>` : '';
  return `<div class="p-dlg-karte">
    <div class="p-dlg-emblem p-ton-lila">${iconHTML(icon, 28)}</div>
    <div class="p-dlg-titel">${titel}</div>
    ${vondu}${feld}
    <div class="p-dlg-knoepfe"><button id="${abId}" class="p-dlg-btn p-dlg-btn--ab">${ab}</button><button id="${okId}" class="p-dlg-btn p-dlg-btn--ok">${ok}</button></div>
  </div>`;
}

function _showDraftLockDialog(draft) {
  const overlay = document.createElement('div');
  overlay.className = 'p-dlg-grund';
  overlay.innerHTML = _dlgHtml({
    icon: 'lock', titel: 'Sammlung abschließen?',
    text: 'Danach kannst du die Vorlagen dieser Sammlung nicht mehr wechseln.',
    abId: '_dld-cancel', ab: 'Weiter wählen', okId: '_dld-ok', ok: 'Bestätigen',
  });
  document.body.appendChild(overlay);
  overlay.querySelector('#_dld-cancel').addEventListener('click', () => overlay.remove());
  overlay.querySelector('#_dld-ok').addEventListener('click', () => {
    overlay.remove();
    draft.presetsLocked = true;
    const cats = (_presetCache || []).filter(c => draft.presetCategories.includes(c.id));
    const name = cats.map(c => c.name).join(' + ') || 'Neue Sammlung';
    _confirmDraftDeck(draft, name);
  });
}

function _showCustomNameDialog(draft) {
  const overlay = document.createElement('div');
  overlay.className = 'p-dlg-grund';
  overlay.innerHTML = _dlgHtml({
    icon: 'pencil', titel: 'Name der Sammlung',
    feld: '<input id="_cnd-name" type="text" class="p-dlg-feld" placeholder="z.B. Schule Klasse 3" maxlength="50">',
    abId: '_cnd-cancel', ab: 'Weiter bearbeiten', okId: '_cnd-ok', ok: 'Fertig',
  });
  document.body.appendChild(overlay);
  const input = overlay.querySelector('#_cnd-name');
  input.focus();
  overlay.querySelector('#_cnd-cancel').addEventListener('click', () => overlay.remove());
  overlay.querySelector('#_cnd-ok').addEventListener('click', async () => {
    const name = input.value.trim();
    if (!name) { input.style.borderColor = 'var(--red)'; return; }
    if (!await nameErlaubt(name)) { input.style.borderColor = 'var(--red)'; input.focus(); return; }
    if (!overlay.isConnected) return;
    overlay.remove();
    _confirmDraftDeck(draft, name);
  });
  input.addEventListener('keydown', e => { if (e.key === 'Enter') overlay.querySelector('#_cnd-ok').click(); });
}

function _doTogglePresetCategory(categoryId) {
  const deck = _vmDeck();
  if (!deck) return;
  if (!Array.isArray(deck.presetCategories)) deck.presetCategories = [];

  const cat = (_presetCache || []).find(c => c.id === categoryId);
  if (!cat) return;

  const isOn = deck.presetCategories.includes(categoryId);

  if (!isOn) {
    if (deck.presetCategories.length >= MAX_PRESET_CATEGORIES) return; // Sicherheits-Guard
    // Beanspruchte Vorlage nicht aktivieren
    if (_getClaimedPresets().has(categoryId)) return;
    // Ein: Wörter der Kategorie ins Deck aufnehmen (Duplikate überspringen)
    const existingEn = new Set(deck.vocab.map(v => v.en.toLowerCase()));
    for (const w of (cat.words || [])) {
      if (!existingEn.has(w.en.toLowerCase())) {
        deck.vocab.push({ de: w.de, en: w.en, _presetId: categoryId });
        existingEn.add(w.en.toLowerCase());
      }
    }
    deck.presetCategories.push(categoryId);
  } else {
    // Aus: nur Wörter mit _presetId dieser Kategorie entfernen; wordStats bleiben erhalten
    deck.vocab = deck.vocab.filter(v => v._presetId !== categoryId);
    deck.presetCategories = deck.presetCategories.filter(id => id !== categoryId);
  }

  syncMirrorFromActiveDeck(); // no-op in draft mode (guarded)
  if (!window._draftDeck) {
    persist();
    if (window.currentUser) { markDirty('deck', deck.id); commitDirty(); }
  }
  renderPresetsTab();
  _updateVmCount();
}
