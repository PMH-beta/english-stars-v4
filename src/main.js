// src/main.js
// Einstiegspunkt - lädt die Legacy-App und ergänzt sie schrittweise mit Modulen
import { APP_VERSION, inStoreApp, isIOS, isStandalone } from './modules/config.js';
import { persist, loadData, freshData } from './modules/storage.js';
import { _initTTS, speakWord, speakWordOnce, ensureMicStream, releaseMicStream, startVisualizer, stopVisualizer, voskStart, voskStop, _shouldUseVosk, startRecording, startVoskRecognition } from './modules/speech.js';
import { startMusicSync } from './modules/audio.js';
import { effectivePct, isMastered } from './modules/stats.js';
import { buildPool, startGame, testFortsetzen, confirmHome, goHomeSaving, nextQuestion, restartSame, checkMC, submitType, checkOrder, showSelfRateButtons, retryPronounce, evaluateWithClaude, setMicFinalStatus, _sfx, playSfx } from './modules/game.js';
import { syncMirrorFromActiveDeck, activeDeck, switchDeck, createDeck, deleteDeck, renameDeck, deckProgress, renderDecks, deckIdGetauscht, toggleDeck, toggleSchuljahr, activateDeck, startGameWithDeck, newDeckPrompt, renameDeckPrompt, confirmDeleteDeck, resetDeckProgress, vmDeleteWord, vmEditWord, vmAddManual, vmAddEingabe, vmAddVerlassen, vmAddRueckgaengig, openDeckStats } from './modules/decks.js';
import { charReiter, charOption, charSchritt, charFarbe } from './modules/avatar.js';
import { tourAnsehen } from './modules/tour.js';
import { mailAendern, passwortAendern } from './modules/konto.js';
import { zielTon, showScreen, saveName, showMenu, showProfile, showEinstellungen, editPlayerName, showCharacter, showCharacterOnboarding, finishCharacterOnboarding, closeCharacter, charSpeichern, charNameBearbeiten, charZurSchmiede, showStats, showFriendStats, closeFriendStats, confirmReset, showFeedback, hideFeedback, exportData, importData, showAuth, authToggleMode, authSubmit, authResend, authLogout, kontoLoeschen, authGoogleSignIn, authAppleSignIn, handleLogin, handleLogout, showPasswordReset, submitPasswordReset, showNewPasswordScreen, submitNewPassword, cancelNewPassword, setActiveMode, renderModeContent, openProbetestPicker, toggleProbetestHistory, deleteProbetestEntry, uvFlip, uvInfo, uvWaffenInfo, uvTeilFertig, uvOpenFill, uvTestForge, uvTestForgeRandom, toggleUvTraining, uvTrainOpenCreate, uvTrainDelete, uvTrainToggleDeck, uvTrainChooseForms, uvTrainReset, uvTrainOpenStats, uvTrainRename, onAppResume, resumeNachholen, checkForRemoteChange, softRefresh, softRefreshMoeglich } from './modules/ui.js';
import { pwaInstall } from './modules/pwa.js';
import { tonVorab, tonVorabEnde } from './modules/screen-shell.js';
import { zeigeWochenkarte } from './modules/lernwoche.js';
import { renderWochenBanner, fortschrittJahr, schuljahrWechseln, schuljahrEinstellen, kapitelNeu, kapitelStift, deckVerschieben, startProbetestWeiter, deleteProbetestPause } from './modules/ui.js';
import { startConstellationStar, startConstellationForm, startUvTraining, uvProgress, uvTeilMeldung } from './modules/irregular-game.js';
import { openVocabManager, openPresetDeckStats, vmTab, renderVocabList, parsePastedText, onScanFile, scanBildWeg, scanZsLos, scanBildTipp, scanPlus, rvBildOeffnen, rvBildPlus, rvZurueck, showReview, renderReviewList, removeReviewItem, addReviewItem, confirmAddVocab, rvEingabe, rvGeaendert, rvRueckgaengig, renderPresetsTab, togglePresetCategory, vmBack, vmRenameActiveDeck, newDeckFlow, newDeckPreset, newDeckCustom, confirmAbortDraft } from './modules/vocab.js';
import { onFriendSearchInput, onFriendSearchEnter, sendFriendRequest, respondFriendRequest, cancelFriendRequest, confirmRemoveFriend, openFriendStats, sucheSchalten, refreshFriendBadge, refreshFriendsLive, friendRealtimeOrt } from './modules/friends.js';
import { startCampaignRun, campaignNode, campPotionInfo, talerTest, talerDeckTest } from './modules/campaign.js';
import './modules/dialog.js'; // registriert window.esAlert/esConfirm/esPrompt (App-Overlays statt nativer Dialoge)
import { startupSequence, finishStartup, showStartGate } from './modules/startup.js';
import { supabase, testConnection } from './modules/supabase.js';
import { flushPendingSync } from './modules/sync.js';
import { startIconAutoPaint, iconHTML } from './modules/pixel-icons.js';
import { startUiTakt, aufTakt } from './modules/ui-takt.js';
import { startKlappAnim } from './modules/klapp-anim.js';
import { startUnschaerfe } from './modules/unschaerfe.js';
import { startBilderWache } from './modules/bilder-wache.js';
import { startKlappen } from './modules/klappen.js';

console.log('[main] English Stars', APP_VERSION, 'startet…');

// Hinweis: Früher löschte ein preBoot() hier bei JEDEM Boot den kompletten
// SW-Cache (clearSWCache) + temporäre localStorage-Keys (cleanupStorage).
// Entfernt — der Service Worker verwaltet Caching jetzt korrekt (network-first
// für App-Code, cache-first für Modell/Statik). Der Wipe kostete einen Vosk-
// Re-Download pro Kaltstart und löschte pending_sync (Offline-Queue).
// clearSWCache/cleanupStorage bleiben in storage.js für bewusste Aufräum-Aktionen.

// Module global verfügbar machen für die Legacy-App (damit alte Funktionen darauf zugreifen können)
import * as storage from './modules/storage.js';
import * as config from './modules/config.js';
window.ESModules = { storage, config };
window.APP_VERSION = APP_VERSION;
const _vb = document.getElementById('version-badge');
if (_vb) _vb.textContent = APP_VERSION;
// Die Pastell-Screens tragen die Version selbst am unteren Rand.
document.querySelectorAll('.p-version').forEach(el => { el.textContent = APP_VERSION; });

// window.persist: liest window.SD als Fallback, kompatibel mit Legacy-Calls ohne Argument
window.persist = (state = window.SD) => persist(state);
// window.loadData: gibt rohe Storage-Daten zurück (ohne App-Logik wie migrateData)
window.loadData = loadData;
window.freshData = freshData;

// TTS: shared state auf window (Index.html liest/schreibt diese direkt)
window._ttsVoices = [];
window._spokenForQuestion = false;
// TTS-Funktionen via window für Legacy-Code
window._initTTS = _initTTS;
window.speakWord = speakWord;
window.speakWordOnce = speakWordOnce;

// Spracherkennung via window für Legacy-Code
window.ensureMicStream = ensureMicStream;
window.releaseMicStream = releaseMicStream;
window.startVisualizer = startVisualizer;
window.stopVisualizer = stopVisualizer;
window.voskStart = voskStart;
window.voskStop = voskStop;
window._shouldUseVosk = _shouldUseVosk;
window.startRecording = startRecording;
window.startVoskRecognition = startVoskRecognition;

// Stats via window für Legacy-Code
window.effectivePct = effectivePct;
window.isMastered = isMastered;
window.buildPool = buildPool;

// Game via window für Legacy-Code
window.startGame = startGame;
window.confirmHome = confirmHome;
window.goHomeSaving = goHomeSaving;
window.nextQuestion = nextQuestion;
window.restartSame = restartSame;
window.checkMC = checkMC;
window.submitType = submitType;
window.checkOrder = checkOrder;
window.showSelfRateButtons = showSelfRateButtons;
window.retryPronounce = retryPronounce;
window.evaluateWithClaude = evaluateWithClaude;
window.setMicFinalStatus = setMicFinalStatus;
window._sfx = _sfx;
window.playSfx = playSfx;

// Gestaltwandler (UV-Engine): Sternbild-Sterne starten + Live-Fortschritt.
// _uvProgress wird von game.js (progressForCurrentMode) im UV-Zweig genutzt,
// _uvTeilMeldung beim Rundenende (Teil x von 5 bzw. Werkstück fertig, F-93).
window.startConstellationStar = startConstellationStar;
window.startConstellationForm = startConstellationForm;
window._uvProgress = uvProgress;
window._uvTeilMeldung = uvTeilMeldung;

// Decks via window für Legacy-Code
window.syncMirrorFromActiveDeck = syncMirrorFromActiveDeck;
// Nach loadData() (index.html, inline) Spiegel synchronisieren — Modul läuft deferred nach inline-Script
syncMirrorFromActiveDeck();
window.activeDeck = activeDeck;
window.switchDeck = switchDeck;
window.createDeck = createDeck;
window.deleteDeck = deleteDeck;
window.renameDeck = renameDeck;
window.deckProgress = deckProgress;
window.renderDecks = renderDecks;
window.deckIdGetauscht = deckIdGetauscht;
window.toggleDeck = toggleDeck;
window.toggleSchuljahr = toggleSchuljahr;
window.fortschrittJahr = fortschrittJahr;
window.schuljahrWechseln = schuljahrWechseln;
window.schuljahrEinstellen = schuljahrEinstellen;
window.kapitelNeu = kapitelNeu;
window.kapitelStift = kapitelStift;
window.deckVerschieben = deckVerschieben;
window.startProbetestWeiter = startProbetestWeiter;
window.testFortsetzen = testFortsetzen;
window.deleteProbetestPause = deleteProbetestPause;
window.activateDeck = activateDeck;
window.startGameWithDeck = startGameWithDeck;
window.newDeckPrompt = newDeckPrompt;
window.renameDeckPrompt = renameDeckPrompt;
window.openDeckStats = openDeckStats;
window.confirmDeleteDeck = confirmDeleteDeck;
window.resetDeckProgress = resetDeckProgress;
window.vmDeleteWord = vmDeleteWord;
window.vmEditWord = vmEditWord;
window.vmAddManual = vmAddManual;
window.vmAddEingabe = vmAddEingabe;
window.vmAddVerlassen = vmAddVerlassen;
window.vmAddRueckgaengig = vmAddRueckgaengig;

// UI via window für Legacy-Code
window.isIOS = isIOS;
window.isStandalone = isStandalone;
window.pwaInstall = pwaInstall;
window.exportData = exportData;
window.importData = importData;
window.showScreen = showScreen;
window.saveName = saveName;
window.showMenu = showMenu;
window.showProfile = showProfile;
window.showEinstellungen = showEinstellungen;
window.editPlayerName = editPlayerName;
window.showCharacter = showCharacter;
window.showCharacterOnboarding = showCharacterOnboarding;
window.finishCharacterOnboarding = finishCharacterOnboarding;
window.closeCharacter = closeCharacter;
window.charSpeichern = charSpeichern;
window.charNameBearbeiten = charNameBearbeiten;
window.charZurSchmiede = charZurSchmiede;
window.showFriendStats = showFriendStats;
window.closeFriendStats = closeFriendStats;
window.onFriendSearchInput = onFriendSearchInput;
window.onFriendSearchEnter = onFriendSearchEnter;
window.sendFriendRequest = sendFriendRequest;
window.respondFriendRequest = respondFriendRequest;
window.cancelFriendRequest = cancelFriendRequest;
window.confirmRemoveFriend = confirmRemoveFriend;
window.startCampaignRun = startCampaignRun;
window.campaignNode = campaignNode;
window.campPotionInfo = campPotionInfo;
// Test-Helfer nur am Rechner (localhost), nicht in der Live-App (W-4, 24.11.2026).
// Auch die Store-Apps laufen intern unter „localhost“, dort gibt es sie nicht.
const _testHelfer = !inStoreApp() && /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
if (_testHelfer) {
  window.talerTest = talerTest;   // Debug: Test-Taler in der Konsole (talerTest(50))
  window.talerDeckTest = talerDeckTest;   // Debug: Taler aus „fertigen" Deck-Übungsarten (talerDeckTest(4))
  window.uvTestForge = uvTestForge;
  window.uvTestForgeRandom = uvTestForgeRandom;   // Debug: Aufträge mit Zufalls-Teilfortschritt (uvTestForgeRandom(3))
}
window.openFriendStats = openFriendStats;
window.refreshFriendBadge = refreshFriendBadge;
window.charReiter = charReiter;
window.tourAnsehen = tourAnsehen;
window.charOption = charOption;
window.charSchritt = charSchritt;
window.charFarbe = charFarbe;
window.showStats = showStats;
window.zeigeWochenkarte = zeigeWochenkarte;   // LU-14
window.renderWochenBanner = renderWochenBanner;
window.confirmReset = confirmReset;
window.showFeedback = showFeedback;
window.hideFeedback = hideFeedback;

// Auth via window für HTML onclick-Handler
window.setActiveMode = setActiveMode;
window.renderModeContent = renderModeContent;
window.openProbetestPicker = openProbetestPicker;
window.toggleProbetestHistory = toggleProbetestHistory;
window.deleteProbetestEntry = deleteProbetestEntry;
window.uvFlip = uvFlip;
window.uvInfo = uvInfo;
window.uvWaffenInfo = uvWaffenInfo;
window.uvTeilFertig = uvTeilFertig;
window.uvOpenFill = uvOpenFill;
window.toggleUvTraining = toggleUvTraining;
window.uvTrainOpenCreate = uvTrainOpenCreate;
window.uvTrainDelete = uvTrainDelete;
window.uvTrainToggleDeck = uvTrainToggleDeck;
window.uvTrainChooseForms = uvTrainChooseForms;
window.uvTrainReset = uvTrainReset;
window.uvTrainOpenStats = uvTrainOpenStats;
window.uvTrainRename = uvTrainRename;
window.startUvTraining = startUvTraining;
window.showAuth = showAuth;
window.authToggleMode = authToggleMode;
window.authSubmit = authSubmit;
window.authResend = authResend;
window.authLogout = authLogout;
window.kontoLoeschen = kontoLoeschen;
window.sucheSchalten = sucheSchalten;
window.mailAendern = mailAendern;
window.passwortAendern = passwortAendern;
window.authGoogleSignIn = authGoogleSignIn;
window.authAppleSignIn = authAppleSignIn;
window.handleLogin = handleLogin;
window.handleLogout = handleLogout;
window.showPasswordReset = showPasswordReset;
window.submitPasswordReset = submitPasswordReset;
window.showNewPasswordScreen = showNewPasswordScreen;
window.submitNewPassword = submitNewPassword;
window.cancelNewPassword = cancelNewPassword;

// Startup via window für Legacy-Code (finishStartup: onclick="finishStartup()" im HTML)
window.startupSequence = startupSequence;
window.finishStartup = finishStartup;
// ui.js (authSubmit) ruft den Gate nach erfolgreicher Anmeldung über window auf —
// ein direkter Import waere ein Zyklus, weil startup.js seinerseits ui.js importiert.
window.showStartGate = showStartGate;

// Vocab via window für Legacy-Code
window.openVocabManager = openVocabManager;
window.openPresetDeckStats = openPresetDeckStats;
window.vmTab = vmTab;
window.renderVocabList = renderVocabList;
window.parsePastedText = parsePastedText;
window.onScanFile = onScanFile;
window.scanBildWeg = scanBildWeg;
window.scanBildTipp = scanBildTipp;
window.scanPlus = scanPlus;
window.rvBildOeffnen = rvBildOeffnen;
window.rvBildPlus = rvBildPlus;
window.rvZurueck = rvZurueck;
window.scanZsLos = scanZsLos;
window.showReview = showReview;
window.renderReviewList = renderReviewList;
window.removeReviewItem = removeReviewItem;
window.addReviewItem = addReviewItem;
window.confirmAddVocab = confirmAddVocab;
window.rvEingabe = rvEingabe;
window.rvGeaendert = rvGeaendert;
window.rvRueckgaengig = rvRueckgaengig;
window.renderPresetsTab = renderPresetsTab;
window.togglePresetCategory = togglePresetCategory;
window.vmBack = vmBack;
window.vmRenameActiveDeck = vmRenameActiveDeck;
window.confirmAbortDraft = confirmAbortDraft;
window.newDeckFlow = newDeckFlow;
window.newDeckPreset = newDeckPreset;
window.newDeckCustom = newDeckCustom;

// Musik via window für Legacy-Code
window.startMusicSync = startMusicSync;

// Offline-Queue bei Wiederverbindung leeren
window.addEventListener('online', () => { if (window.currentUser) flushPendingSync().catch(() => {}); });

// Foreground-Resume: war die App länger als 2 Min im Hintergrund, beim Zurückkommen
// HART neu aus der Cloud laden (onAppResume, nur auf Menü-Ebene). Beim Verstecken
// Zeitstempel merken + offene Nachzügler sichern.
const RESUME_RELOAD_MS = 2 * 60 * 1000;   // 2 Minuten
let _hiddenAt = 0;
document.addEventListener('visibilitychange', () => {
  friendRealtimeOrt();   // 4.6: im Hintergrund keine Live-Verbindung
  if (document.visibilityState === 'hidden') {
    _hiddenAt = Date.now();
    if (window.currentUser) flushPendingSync().catch(() => {});
    return;
  }
  if (document.visibilityState === 'visible' && window.currentUser) {
    // Sicherheitsnetz: war die WebSocket im Hintergrund getrennt, könnten Anfragen
    // verpasst worden sein → einmalig nachladen (ein Fetch, kein Dauer-Poll).
    refreshFriendsLive().catch(() => {});
    if (_hiddenAt && (Date.now() - _hiddenAt) > RESUME_RELOAD_MS) {
      onAppResume().catch(() => {});
    }
  }
});

// Minuten-Check: hat ein anderes Gerät die Cloud geändert? → Reload-Hinweis (ui.js).
// Begrenzt den „last-write-wins"-Worst-Case auf ~1 Min. Läuft nur im Menü/sichtbar.
setInterval(() => { checkForRemoteChange().catch(() => {}); }, 60 * 1000);

// ── Pixel-Icons ─────────────────────────────────────────────────────
// Die App rendert überall per innerHTML — ein MutationObserver füllt jedes neu
// aufgetauchte Icon-Canvas, damit kein Aufrufer ans Nachmalen denken muss.
startIconAutoPaint();
startKlappen();       // Statistik-Abschnitte weich auf- und zuklappen
startBilderWache();   // nach der Rückkehr in die App: verworfene Symbole/Figuren neu malen

// ── Kein Scrollen hinter Popups ─────────────────────────────────────────────
// Solange ein Dialog oder ein Vollbild-Overlay offen ist, steht die Seite dahinter
// still (Wunsch des Nutzers 14.10.2026) — html.popup-offen in style.css. Erkannt
// werden die direkten Kinder von body mit Abdunklung bzw. Vollbild.
(function scrollSperre() {
  const SEL = 'body > .p-dlg-grund, body > .uv-fill-overlay, body > .rest-ov, body > .p-sperrt';
  const pruefe = () => {
    const offen = document.documentElement.classList.toggle('popup-offen', !!document.querySelector(SEL));
    if (!offen) resumeNachholen();   // D-6: nach dem Overlay das verschobene Laden nachholen
    friendRealtimeOrt();   // 4.6: Kampf (#cf-overlay) auf/zu → Freunde-Live trennen/verbinden
  };
  new MutationObserver(pruefe).observe(document.body, { childList: true });
  pruefe();
})();

// ── UI-Animationen ──────────────────────────────────────────────────
// Ein gemeinsamer 8-fps-Takt für alles mit data-ui="…" (Handoff-Regel 6).
startUiTakt();
startKlappAnim();   // Klappkarten (<details>) weich auf und zu
startUnschaerfe();  // Bewegungsunschärfe beim Gleiten (Schieber, Schmiede, Verbliste)

// ── Hochformat-Sperre ────────────────────────────────────────────────────────
// Das Manifest (orientation: portrait) sperrt die installierte PWA; hier
// zusätzlich best effort per API (greift z.B. im Standalone-Fenster auf
// Android). Im Browser-Tab erlauben Browser kein Sperren — dort dreht die
// Seite weiterhin mit (bewusst kein Hinweis-Overlay).
try { screen.orientation?.lock?.('portrait').catch(() => {}); } catch (e) {}

// Langes Drücken auf ein Bild (Waffe in der Tasche, Figur, Gegner) öffnete auf dem
// Handy „Bild speichern / herunterladen“ statt die Waffe zu packen (Nutzer 30.11.2026).
// Bilder und Pixel-Leinwände bekommen deshalb kein Kontextmenü und kein Browser-Ziehen.
// Eingabefelder bleiben unberührt (Einfügen, Auswählen).
document.addEventListener('contextmenu', (e) => {
  const t = e.target;
  if (t && (t.tagName === 'IMG' || t.tagName === 'CANVAS' || t.tagName === 'svg' || t.closest?.('svg'))) e.preventDefault();
});
document.addEventListener('dragstart', (e) => { if (e.target && e.target.tagName === 'IMG') e.preventDefault(); });

// ── Ziehen zum Neuladen ──────────────────────────────────────────────────────
// overscroll-behavior:none (style.css) schaltet das Neuladen des Browsers ab →
// eigenes: ganz oben nach unten ziehen holt den Stand frisch (softRefresh).
// Nicht im Spiel, nicht über Dialogen, nicht wenn eine innere Liste gescrollt ist.
//
// Seit 30.11.2026 (Nutzer: „springt … nicht intuitiv … Text über dem Inhalt“)
// wie bei Chrome: ein runder Knopf rutscht über den Inhalt herunter, der Screen
// selbst bleibt stehen. Früher wurde der Screen per transform verschoben — das
// machte ihn zum Bezugsrahmen für alles mit position:fixed darin, und genau das
// sprang beim Ziehen und Loslassen. Der Weg ist gedämpft (Gummiband), der Pfeil
// dreht sich mit dem Finger in 90°-Schritten (Pixel-Regel: keine Zwischenwinkel)
// und beim Laden im gemeinsamen 8-fps-Takt. Ab der Schwelle wird der Knopf gold:
// jetzt loslassen lädt neu. Danach zeigt er kurz das Ergebnis und fährt hoch.
(function initPullToRefresh() {
  const MAX = 96;          // weiter rutscht der Knopf nicht (px unter der Statusleiste)
  const DAEMPF = 90;       // Gummiband: y = MAX · (1 − e^(−Weg/DAEMPF))
  const SCHWELLE = 64;     // ab hier löst Loslassen aus (≈ 100 px Fingerweg)
  const RAST = 68;         // hier wartet der Knopf, solange geladen wird
  const MIN_LADEN = 650;   // so lange dreht er mindestens (sonst nur ein Zucken)
  const knopf = document.createElement('div');
  knopf.id = 'ptr-knopf';
  knopf.setAttribute('aria-hidden', 'true');
  knopf.innerHTML = '<span class="ptr-ic"></span><span class="ptr-text"></span>';
  document.body.appendChild(knopf);
  const icEl = knopf.querySelector('.ptr-ic'), txtEl = knopf.querySelector('.ptr-text');
  const ruhig = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  let icName = '';
  const symbol = (name) => { if (icName !== name) { icName = name; icEl.innerHTML = iconHTML(name, 28); } };
  let viertel = 0;
  const dreh = (n) => { viertel = n; icEl.style.transform = (n % 4) ? `rotate(${(n % 4) * 90}deg)` : ''; };
  const stelle = (y, weich) => {
    knopf.classList.toggle('weich', !!weich);
    knopf.style.transform = `translate(-50%, ${Math.round(y)}px)`;
    knopf.style.opacity = String(Math.min(1, y / 36));
  };
  const text = (t) => { txtEl.textContent = t; knopf.classList.toggle('mit-text', !!t); };
  let phase = 'ruhe';      // ruhe | zieht | laedt | fertig
  let startX = 0, startY = 0, weg = 0, aktiv = false, entschieden = false;
  const innerScrolled = (t) => {
    for (let n = t; n && n !== document.body; n = n.parentElement) if (n.scrollTop > 0) return true;
    return false;
  };
  const weg2y = (d) => MAX * (1 - Math.exp(-Math.max(0, d) / DAEMPF));
  const zurueck = () => {
    phase = 'ruhe';
    stelle(0, true);
    knopf.classList.remove('bereit');
    setTimeout(() => { if (phase === 'ruhe') { knopf.classList.remove('an'); text(''); dreh(0); } }, 260);
  };
  aufTakt(() => { if (phase === 'laedt' && !ruhig()) dreh(viertel + 1); });

  document.addEventListener('touchstart', (e) => {
    aktiv = phase === 'ruhe' && e.touches.length === 1 && window.scrollY <= 0
      && !document.body.classList.contains('in-game')
      && !document.documentElement.classList.contains('popup-offen')
      && !innerScrolled(e.target) && softRefreshMoeglich();
    entschieden = false;
    startX = e.touches[0].clientX;
    startY = e.touches[0].clientY;
    weg = 0;
  }, { passive: true });

  document.addEventListener('touchmove', (e) => {
    if (!aktiv) return;
    const dx = e.touches[0].clientX - startX, dy = e.touches[0].clientY - startY;
    // Richtung erst nach ein paar Pixeln festlegen: seitlich (Schieber, Schmiede)
    // oder nach oben (Scrollen) gehört nicht zur Geste.
    if (!entschieden) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      entschieden = true;
      if (dy <= 0 || Math.abs(dx) > Math.abs(dy)) { aktiv = false; return; }
      phase = 'zieht';
      symbol('refresh'); text(''); dreh(0);
      knopf.classList.add('an');
      startY = e.touches[0].clientY;   // ab hier zählt der Weg (kein Sprung um die 8 px)
    }
    if (window.scrollY > 0) { aktiv = false; zurueck(); return; }
    weg = e.touches[0].clientY - startY;
    const y = weg2y(weg);
    stelle(y, false);
    knopf.classList.toggle('bereit', y >= SCHWELLE);
    if (!ruhig()) dreh(Math.max(0, Math.floor(weg / 26)));
  }, { passive: true });

  const ende = () => {
    if (!aktiv) return;
    aktiv = false;
    if (phase !== 'zieht') return;
    if (weg2y(weg) < SCHWELLE) { zurueck(); return; }
    phase = 'laedt';
    knopf.classList.remove('bereit');
    stelle(RAST, true);
    const t0 = Date.now();
    softRefresh().catch(() => 'failed').then((r) => new Promise((ok) =>
      setTimeout(() => ok(r), Math.max(0, MIN_LADEN - (Date.now() - t0))))).then((r) => {
      phase = 'fertig';
      dreh(0);
      if (r === 'ok') { symbol('check'); text('Aktueller Stand'); }
      else if (r === 'failed') { symbol('cloud'); text('Keine Verbindung'); }
      else { zurueck(); return; }   // 'new'/'skipped': stumm
      setTimeout(zurueck, 1100);
    });
  };
  document.addEventListener('touchend', ende, { passive: true });
  document.addEventListener('touchcancel', () => { if (aktiv && phase === 'zieht') { aktiv = false; zurueck(); } }, { passive: true });
})();

// Gedrückt-Zustand (Update 1 „Stil A", Fragmente A.1/A.2): alles Antippbare sinkt
// beim Drücken ein — harter Schatten links oben nach innen, die Fläche wird leicht
// dunkler; Rahmen und Größe bleiben gleich. Ersetzt den Wackelpudding-Effekt.
// Anders als im Entwurf (sofort umschalten) gleitet der Zustand kurz hinein und
// wieder heraus, damit es wie echtes Eindrücken aussieht (Wunsch des Nutzers) —
// stufenlos per CSS-Übergang, nicht im 8-fps-Takt. Läuft delegiert am document,
// damit auch alles mitmacht, was später per innerHTML nachgerendert wird. Das
// Aussehen steckt in style.css (.es-press/.es-press-weich).
(function pressOnTap() {
  // Fokus-Rahmen nur, wer mit der Tastatur bedient (Tab, Pfeile). Nach einem Tipp
  // blieb sonst mitunter ein Rahmen um Knopf oder Regler stehen — etwa wenn ein Fenster
  // den Fokus selbst auf seinen Knopf setzt (Nutzer 18.12.2026, „Viereck“). Textfelder
  // behalten ihre Fokus-Anzeige (style.css, html.tastatur).
  const tastatur = (an) => document.documentElement.classList.toggle('tastatur', an);
  // Füllt der Passwort-Manager die Anmeldung aus, schickt Chrome je Feld ein keydown OHNE
  // key — daher das ?. (Nutzer 21.12.2026: roter Fehlerkasten oben).
  document.addEventListener('keydown', (e) => { if (e.key === 'Tab' || e.key?.startsWith('Arrow')) tastatur(true); }, true);
  document.addEventListener('pointerdown', () => tastatur(false), true);
  const SEL = 'button, a[href], summary, [onclick], [role="button"]';
  const MOVE_TOL = 10;              // ab so vielen px gilt die Geste als Ziehen/Scrollen
  // Seit 13.10.2026 rund ein Viertel schneller (Wunsch des Nutzers: Bedienung „ein Tick schneller“).
  const MIN_MS = 140;               // so lange bleibt auch ein ganz kurzer Tipp eingedrückt
  const AUS_MS = 200;               // Zurückgleiten (Dauer wie .es-press-weich in style.css)
  // Seit 08.10.2026 deutlicher (Wunsch des Nutzers: am Handy sah man nichts):
  // tieferer Schatten, Fläche ×0,9, und der Inhalt wird kleiner (siehe groesse).
  const HELL = 'inset 5px 6px 0 rgba(31,31,36,.34)';
  // Dunkle Knöpfe (z. B. „Zum Menü“) seit 13.10.2026 mit halb so dunklem Schatten:
  // mit .66 blitzte beim Drücken ein fast schwarzer Streifen auf (Nutzer: „blinkt schwarz“).
  const DUNKEL = 'inset 4px 5px 0 rgba(0,0,0,.32)';
  let pressed = null, pressedAt = 0, startX = 0, startY = 0, spaet = 0;
  let letzter = null;               // { quelle, at } des letzten Drückens (für die Verzögerung)

  // Antippbar ist, was als Knopf gebaut ist — oder wo im CSS der Zeiger-Cursor
  // beginnt (Kacheln/Karten mit Klick-Listener). Ererbtes cursor:pointer zählt nicht.
  // Klappkarten drücken über ihren Kopf immer als ganze Karte — zu wie A.2
  // („Probetest", „Farben"), seit 08.10.2026 auch offen (Wunsch des Nutzers; A.2
  // zeigte offen nur den Pfeil, „Tiere und Natur").
  const KOPF = '.p-sammlung-kopf, .p-zeilenkarte-kopf, .tp-deck-kopf, .fs-karte > summary';
  const zeiger = (el) => getComputedStyle(el).cursor === 'pointer';
  // Knopf ohne eigene Fläche um genau eine Kachel herum (Ausrüstungsfach: Kachel +
  // Beschriftung): eingedrückt wird die sichtbare Kachel. Reiter ohne Fläche
  // bleiben selbst das Ziel (A.2: „Kampagne", „Formen").
  // Pixel-Steine im Kampf markieren ihre Fläche wie die Fragmente mit data-press.
  const hatFlaeche = (el) => { const c = getComputedStyle(el); return c.backgroundColor !== 'rgba(0, 0, 0, 0)' || parseFloat(c.borderTopWidth) > 0; };
  function flaeche(el) {
    if (!el) return el;
    const dp = el.matches('[data-press]') ? el : el.querySelector('[data-press]');
    if (dp) return dp;
    if (hatFlaeche(el)) return el;
    const k = [...el.children].filter(hatFlaeche);
    return k.length === 1 ? k[0] : el;
  }
  function ziel(start) {
    for (let el = start; el && el.nodeType === 1 && el !== document.body; el = el.parentElement) {
      // Schieberegler (Ton) sinken nicht ein: ihr unsichtbares Feld ist 40 px hoch und
      // so breit wie der Balken — eingedrückt wurde ein ganzes Rechteck (Nutzer 16.12.2026).
      if (el.matches('input[type="range"]')) return null;
      if (el.matches(KOPF)) return el.parentElement;
      // Ausdrücklich ohne Zeiger (Kampagnen-Knoten, die gerade nicht erreichbar sind).
      if (el.matches(SEL)) return el.style.cursor === 'default' ? null : flaeche(el);
      if (zeiger(el) && !(el.parentElement && zeiger(el.parentElement))) {
        return el.classList.contains('is-offen') ? null : flaeche(el);
      }
    }
    return null;
  }

  // Farben aus der Fläche ableiten: hell → ×0,94; dunkel (Helligkeit < 60) → #34343C
  // mit dunklerem Schatten; durchsichtig → Hauch Tinte. Ein vorhandener Schatten
  // (z. B. Auswahlring) bleibt stehen, der innere kommt dazu.
  function einfaerben(el) {
    if (el.classList.contains('es-press-weich')) return;   // gleitet noch zurück: Werte stehen
    const cs = getComputedStyle(el);
    const m = (cs.backgroundColor.match(/[\d.]+/g) || []).map(Number);
    const [r = 0, g = 0, b = 0, a = m.length ? (m[3] ?? 1) : 0] = m;
    // Ohne eigene Fläche (weder Farbe noch Rahmen: Textknöpfe wie „Abbrechen“, Links)
    // sinkt nur der Inhalt ein. Vorher bekam das unsichtbare Feld Tönung und Schatten —
    // ein eingedrücktes Rechteck, das es sonst nirgends gibt (Nutzer 18.12.2026: „auf einmal
    // hat er so ein Viereck, der so eingedrückt wurde … dass es alles schön sauber ist“).
    if (a === 0 && !(parseFloat(cs.borderTopWidth) > 0)) {
      el.style.setProperty('--es-press-bg', 'transparent');
      el.style.setProperty('--es-press-sh', cs.boxShadow || 'none');
      groesse(el);
      return;
    }
    let bg, sh = HELL;
    if (a === 0) bg = 'rgba(31,31,36,.05)';
    else if (0.299 * r + 0.587 * g + 0.114 * b < 60) { bg = '#34343C'; sh = DUNKEL; }
    else bg = `rgba(${Math.round(r * 0.9)},${Math.round(g * 0.9)},${Math.round(b * 0.9)},${a})`;
    const alt = cs.boxShadow && cs.boxShadow !== 'none' ? cs.boxShadow + ', ' : '';
    el.style.setProperty('--es-press-bg', bg);
    el.style.setProperty('--es-press-sh', alt + sh);
    groesse(el);
  }

  // Der Inhalt sinkt mit ein: er wird um rund 4 px je Seite kleiner — bei kleinen
  // und großen Knöpfen gleich tief. In der Bedienung bleibt der Rahmen stehen und
  // nur der Inhalt schrumpft (08.10.2026): Text direkt im Knopf bekommt dafür eine
  // eigene Hülle, Inline-Kinder werden für die Dauer des Drückens inline-block
  // (sonst greift scale nicht). Frei schwebende Teile im Kampf schrumpfen als
  // Ganzes, Pixel-Steine samt Kante (style.css, :has).
  // Faktor und Versatz: Der Inhalt schrumpft als EINE Gruppe zur rechten unteren
  // Ecke hin (der Schatten fällt von links oben). Ein gemeinsamer Faktor aus der
  // Größe des ganzen Inhalts; jedes Teil rückt um seinen Abstand zu dieser Ecke
  // mal (1 − Faktor) nach rechts unten — Icon und Text wandern so zusammen.
  const faktor = (w, h) => Math.max(0.9, Math.min(0.985, 1 - 8 / Math.max(w, h, 1)));
  function setze(k, s, dx, dy) {
    k.style.setProperty('--es-press-scale', s.toFixed(3));
    k.style.setProperty('--es-press-dx', dx.toFixed(1) + 'px');
    k.style.setProperty('--es-press-dy', dy.toFixed(1) + 'px');
  }
  const loesche = (k) => ['--es-press-scale', '--es-press-dx', '--es-press-dy'].forEach((v) => k.style.removeProperty(v));
  function groesse(el) {
    const frei = !el.matches('[data-press]') && !!el.closest('#cf-overlay');
    el.classList.toggle('es-press-ganz', frei);
    if (el.matches('[data-press]')) return;
    if (frei) {   // ganzes Teil: schrumpft zu seiner eigenen rechten unteren Ecke
      const w = el.offsetWidth, h = el.offsetHeight, f = faktor(w, h);
      setze(el, f, (1 - f) * w / 2, (1 - f) * h / 2);
      return;
    }
    for (const n of [...el.childNodes]) {
      if (n.nodeType !== 3 || !n.textContent.trim()) continue;
      const h = document.createElement('span');
      h.className = 'es-press-txt';
      n.replaceWith(h);
      h.appendChild(n);
    }
    const kinder = [];
    for (const k of el.children) {
      if (getComputedStyle(k).display === 'inline') k.classList.add('es-press-inline');
      const r = k.getBoundingClientRect();
      if (r.width || r.height) kinder.push([k, r]);
    }
    if (!kinder.length) return;
    const L = Math.min(...kinder.map(([, r]) => r.left)), T = Math.min(...kinder.map(([, r]) => r.top));
    const R = Math.max(...kinder.map(([, r]) => r.right)), B = Math.max(...kinder.map(([, r]) => r.bottom));
    const f = faktor(R - L, B - T);
    for (const [k, r] of kinder) {
      setze(k, f, (R - (r.left + r.width / 2)) * (1 - f), (B - (r.top + r.height / 2)) * (1 - f));
    }
  }

  function aufraeumen(el) {
    el.classList.remove('es-press', 'es-press-weich', 'es-press-ganz');
    for (const k of el.children) { k.classList.remove('es-press-inline'); loesche(k); }
    el.style.removeProperty('--es-press-bg');
    el.style.removeProperty('--es-press-sh');
    loesche(el);
  }

  // Finger beim Scrollen (08.10.2026, Wunsch des Nutzers: beim Scrollen sanken die
  // Knöpfe ein, über die der Finger fuhr): Wo die Seite scrollen kann, sinkt ein
  // Knopf erst ein, wenn der Finger WARTE_MS lang nicht scrollt — wie bei Android
  // und iOS. Ein schneller Tipp sinkt beim Loslassen ein und bleibt MIN_MS unten;
  // wann die Aktion kommt (F-69), ändert sich dadurch nicht. Beginnt das Scrollen
  // (pointercancel), verschwindet der Zustand sofort statt zurückzugleiten.
  const WARTE_MS = 120;
  let kandidat = null, warte = 0;
  function kannScrollen(el) {
    for (let p = el; p && p !== document.body && p !== document.documentElement; p = p.parentElement) {
      const c = getComputedStyle(p);
      if ((/auto|scroll/.test(c.overflowY) && p.scrollHeight > p.clientHeight + 1)
        || (/auto|scroll/.test(c.overflowX) && p.scrollWidth > p.clientWidth + 1)) return true;
      if (c.position === 'fixed') return false;   // Overlay: die Seite dahinter zählt nicht
    }
    const d = document.scrollingElement || document.documentElement;
    return d.scrollHeight > d.clientHeight + 1;
  }
  function druecke(el) {
    clearTimeout(warte);
    kandidat = null;
    einfaerben(el);
    pressed = el;
    pressedAt = performance.now();
    el.classList.add('es-press', 'es-press-weich');
  }

  // Abbruch ohne Zurückgleiten: beim Karten-Ziehen soll die Karte sofort ohne
  // Druckschatten am Finger hängen. window.esPressCancel ruft decks.js, wenn der
  // Long-Press-Drag startet (der beginnt ohne Fingerbewegung).
  const cancel = () => {
    clearTimeout(spaet);
    clearTimeout(warte);
    kandidat = null;
    if (!pressed) return;
    aufraeumen(pressed);
    pressed = null;
  };
  window.esPressCancel = cancel;

  const release = () => {
    clearTimeout(spaet);
    if (!pressed) return;
    const el = pressed;
    pressed = null;
    el.classList.remove('es-press');
    setTimeout(() => { if (el !== pressed && !el.classList.contains('es-press')) aufraeumen(el); }, AUS_MS + 30);
  };
  // Loslassen: ein ganz kurzer Tipp bleibt noch bis MIN_MS unten, sonst sähe man
  // vom Eindrücken nichts.
  const loslassen = () => {
    if (kandidat) druecke(kandidat);   // schneller Tipp: jetzt einsinken
    if (!pressed) return;
    const rest = MIN_MS - (performance.now() - pressedAt);
    if (rest > 0) { clearTimeout(spaet); spaet = setTimeout(release, rest); } else release();
  };

  document.addEventListener('pointerdown', (e) => {
    if (e.button > 0) return;       // nur die Haupttaste
    letzter = null;                 // ein Tipp auf etwas nicht Drückbares verzögert nichts
    clearTimeout(warte);
    kandidat = null;
    const el = ziel(e.target);
    if (!el || el.closest(':disabled, [aria-disabled="true"], [inert]')) return;
    release();                      // ein noch offenes Drücken sauber beenden
    letzter = { quelle: e.target, at: performance.now() };
    startX = e.clientX; startY = e.clientY;
    if (e.pointerType === 'mouse' || !kannScrollen(el)) druecke(el);
    else { kandidat = el; warte = setTimeout(() => druecke(el), WARTE_MS); }
  }, true);

  // Aktion erst nach dem Drücken (08.10.2026, F-69 A): Ein Tipp öffnet sonst oft
  // sofort einen anderen Screen oder zeichnet die Liste neu — der gedrückte Knopf
  // ist weg, bevor man ihn einsinken sieht. Deshalb kommt der Klick erst, wenn der
  // Knopf ganz unten war und ein Stück zurückgeglitten ist (NACH_MS). Ausnahmen:
  // Kampf und Übungs-Screen (Tempo), Formularfelder, und alles, wofür der Browser
  // einen direkten Tipp verlangt (Musik, Installieren, Kamera/Datei; Mikrofon und
  // Vorlesen liegen im Übungs-Screen). data-sofort nimmt weitere Knöpfe aus.
  const NACH_MS = 90;
  const SOFORT = '#cf-overlay, #game-screen, input, select, textarea, label, [data-sofort], '
    + '[onclick*="pwaInstall"], [onclick*="scan-file"], .p-ih-btn--ok';
  const restZeit = () => (letzter && performance.now() - letzter.at < 1500)
    ? Math.max(0, letzter.at + MIN_MS + NACH_MS - performance.now()) : 0;
  // Für Gesten ohne click-Event (Deck-Karten reagieren auf touchend).
  window.esNachDruck = (fn) => { const w = restZeit(); if (w > 0) setTimeout(fn, w); else fn(); };
  document.addEventListener('click', (e) => {
    if (!e.isTrusted || !letzter) return;
    const t = e.target;
    if (!(t === letzter.quelle || t.contains(letzter.quelle) || letzter.quelle.contains(t))) return;
    if (t.closest(SOFORT)) return;
    const w = restZeit();
    if (w <= 0) return;
    e.stopPropagation();
    e.preventDefault();
    const { clientX, clientY } = e;
    // Farbe im Knopfdruck (18.12.2026): Wechselt der Knopf Screen oder Reiter, blendet der
    // Grundton schon jetzt, solange der Knopf unten ist; die Aktion (und damit das Bauen des
    // Inhalts) kommt erst, wenn die Farbe oben und in der Leiste steht — höchstens 0,4 s.
    const ton = zielTon(t);
    const farbe = ton ? tonVorab(ton, t.closest('.p-screen'), w) : null;
    setTimeout(async () => {
      if (farbe) await Promise.race([farbe, new Promise((r) => setTimeout(r, 400))]);
      if (!t.isConnected) { if (farbe) tonVorabEnde(farbe); return; }
      // Der Klickton kam schon beim echten Klick (index.html); der nachgereichte
      // löst nur die Aktion aus — sonst klang jeder verzögerte Knopf doppelt.
      const nach = new MouseEvent('click', { bubbles: true, cancelable: true, view: window, detail: 1, clientX, clientY });
      nach.esNachDruck = true;
      t.dispatchEvent(nach);
      if (farbe) setTimeout(() => tonVorabEnde(farbe), 500);   // kein neuer Ton gekommen: zurück
    }, w);
  }, true);
  const OPTS = { capture: true, passive: true };
  window.addEventListener('pointermove', (e) => {
    if (!pressed && !kandidat) return;
    if (Math.abs(e.clientX - startX) > MOVE_TOL || Math.abs(e.clientY - startY) > MOVE_TOL) {
      if (kandidat) { clearTimeout(warte); kandidat = null; } else release();
    }
  }, OPTS);
  window.addEventListener('pointerup', loslassen, OPTS);
  window.addEventListener('pointercancel', cancel, OPTS);
})();

// Supabase-Verbindung testen (kann später raus)
testConnection();
window.supabase = supabase; // temporär für Debugging in DevTools