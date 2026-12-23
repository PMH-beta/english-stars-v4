// src/modules/ui.js
import { persist, freshData, clearStorage, standFuerKonto } from './storage.js';
import { effectivePct, istSicher, statKeyFor } from './stats.js';
import { syncMirrorFromActiveDeck, renderDecks, renderModeSubBy, migrateStatKeys, migrateDeckModes, deckMode, activeDeckIdForMode, createDeck, deleteDeck, tourAufgeklappt, _modusZeile, renameDeck, talerGeholt, FERTIG_SIEGEL, deckProgress, istFertig } from './decks.js';
import { getPresetCategories, entwurfAnbieten } from './vocab.js';
import { releaseMicStream, stopVisualizer, voskStop, speakWord, aufnahmeBeenden, _shouldUseVosk } from './speech.js';
import { signIn, signUp, signOut, deleteAccount, resendConfirmation, requestPasswordReset, updatePassword, signInWithGoogle } from './auth.js';
import { cloudLoad, cloudReset, saveDeck, saveWordStats, saveExam, markDirty, flushPendingSync, setCloudConfirmed, getPendingCount, setKnownSig, cloudChangedRemotely, queuePresetStatDelete, mitGeraetZusammenfuehren, beiNeuerCloud, isUUID, isCloudConfirmed } from './sync.js';
import { commitDirty } from './dialog.js';
import { isIOS, isStandalone, probetestFragen } from './config.js';
import { vorleseWort } from './aussprache-pruefen.js';
import { setGrundton, clearGrundton } from './screen-shell.js';
import { weichUmbauen } from './klapp-anim.js';
import { iconHTML, paintIcons } from './pixel-icons.js';
import { namenPrompt, nameErlaubt } from './pruefen.js';
import { uvMap, uvLernstand, constellationWords, FORGE_DISC, SLOTS_PER_FORM, uvTrainProgress, uvTrainForms, uvPruneOrphanSlotStats, UV_TRAIN_MIN, migrateUvTrainStats } from './irregular-game.js';
import { raumMalen } from './raum.js';
import { statistikZahlen, sammlungArchivieren, klappAbschnitt, abschnittOffen, bilanzHTML, kurzWerte, faehigkeitenHTML, probetestZahlenHTML, uvZahlenHTML, statistikBinden, ringHTML, statHTML, zahlHTML, werTexte } from './profil-statistik.js';
import { renderAvatarInto, renderCharacter, resetCharacterFeature, setCharacterCompanion, stageHTMLFor, charEditorOeffnen, charEditorGeaendert, charEditorUebernehmen, charAenderungenFragen } from './avatar.js';
import { paintStages } from './hero.js';
import { installHinweisEinmal, installMoeglich } from './pwa.js';
import { IRREGULAR_PRESET_ID, uvAvailableVerbs, CONSTELLATION_SIZE, cefrOf, forgeObject, FORGE_OBJECTS, usedForgeObjects, allVerbsSorted, verbsByEns, UV_TRAIN_SUF, objektName, getConstellations, neuerFill, slotSuffix, verbNutzungen, VERB_MAX_NUTZUNG, IRREGULAR_VERBS } from './irregular-verbs.js';
import { objectPerkText, renderEquipmentPanel, resetEquipmentSelection, forgedItems, equippedGearMap, objectInfoRows, ohneEmoji, SLOTS, vorschauGearMap, teilWerte, teilAnlegen, bonusBild, GEFAEHRTE_FEHLT } from './campaign-equipment.js';
import { renderFriendsSection, refreshFriendBadge, friendProgress, subscribeFriendRealtime, unsubscribeFriendRealtime, friendRealtimeOrt } from './friends.js';
import { renderCampaign, renderCampaignDemo, updateTalerBadge, refreshClaimedTaler } from './campaign.js';
import { tourStarten, tourLaeuft, tourZurueck, tourAbbrechen, TOUR_SCHRITTE } from './tour.js';
import { itemTag, forgeTag, forgeGrauTag, forgeScale, PART_ANIM } from './world.js';
import { jahrGruppen, gruppenVon, gruppenName } from './schuljahr.js';
import { schuljahrFenster, schuljahrGewaehlt, schuljahrKarteZeigen, kapitelAnlegen, kapitelBearbeiten, sammlungVerschieben } from './schuljahr-ansicht.js';
import { pauseLesen, pauseLoeschen } from './test-pause.js';
import { wochenStand, wochenKnopfText, lernTageFrom, frischGeschafftAbholen, wochenNeuText, WOCHE_TALER, TAG_SCHWELLE } from './lernwoche.js';
import { wochenKnopfHTML, feuerAnteil, feuerAnmalen } from './wochenfeuer.js';

// ────────────────────────────────────────────────
//  AUTH UI STATE
// ────────────────────────────────────────────────
let _authMode = 'login';
let _pendingConfirmEmail = '';
let _authInFlight = false;
let _loginInFlight = false;

// ────────────────────────────────────────────────
//  SCREEN ROUTING
// ────────────────────────────────────────────────
// Grundton je Screen — die Spezifikation erlaubt genau einen pro Screen.
// Was hier nicht steht, laeuft noch im alten Design und bekommt clearGrundton().
// Das Hauptmenue hat keinen festen Ton — er folgt dem aktiven Tab.
const MENU_TON = { campaign: 'amber', free: 'mint', student: 'lila' };

const P_TON = {
  'loading-screen': 'lila',
  'auth-screen': 'lila',
  'name-screen': 'lila',
  'password-reset-screen': 'amber',
  'password-reset-sent-screen': 'mint',
  'new-password-screen': 'pfirsich',
  'email-confirm-screen': 'blau',
  // Das Spiel setzt den Ton gleich danach genauer (renderQuestion, je Modus);
  // hier steht nur der Anfangswert, damit die Schale nicht kurz alt aussieht.
  'game-screen': 'mint',
  'profile-screen': 'blau',
  'settings-screen': 'blau',
  'character-screen': 'rosa',
  'stats-screen': 'lila',
  'scan-screen': 'mint',
  'review-screen': 'pfirsich',
  'end-screen': 'amber',
};

// Welchen Grundton steuert ein Knopf an? Für die Farbe im Knopfdruck (main.js →
// screen-shell.js tonVorab, 18.12.2026): nur die Wege, die sicher sofort den Screen oder
// Reiter wechseln. Alles andere (Fenster, Spiele, Rückfragen) färbt wie bisher erst danach.
export function zielTon(el) {
  const k = el?.closest?.('[onclick]');
  const a = k?.getAttribute('onclick') || '';
  const modus = /\bsetActiveMode\(\s*'(\w+)'/.exec(a);
  if (modus) return MENU_TON[modus[1]] || null;
  if (/\bshowMenu\(\)/.test(a)) return MENU_TON[window.SD?.activeMode || 'free'] || 'mint';
  if (/\bshowProfile\(\)/.test(a)) return P_TON['profile-screen'];
  if (/\bshowEinstellungen\(\)/.test(a)) return P_TON['settings-screen'];
  if (/\bshowCharacter\(\)/.test(a)) return P_TON['character-screen'];
  // Figur-Editor zu: ohne Änderungen sofort ins Profil, sonst kommt erst die Rückfrage.
  if (/\bcloseCharacter\(\)/.test(a)) return charEditorGeaendert() ? null : P_TON['profile-screen'];
  return null;
}

export function showScreen(id) {
  window.stopConfetti?.();   // Konfetti fällt, bis weitergetippt wird (index.html)
  // App-Tour läuft nur auf dem Menü: übernimmt ein anderer Screen (z. B. die
  // Anmeldung), räumt sie sich ab — ohne tourSeen, sie kommt dann wieder.
  if (id !== 'menu-screen' && tourLaeuft()) tourAbbrechen();
  // Freund-Fortschritt zeigt fremde Daten über einen temporären window.SD-Tausch.
  // Verlässt man die Fortschritt-Seite auf IRGENDEINEM Weg (auch Hardware-Zurück),
  // hier den eigenen Stand zurückholen — sonst rendert/persistiert das Menü fremde Daten.
  if (_statsFriendMode && id !== 'stats-screen') {
    _statsFriendMode = false;
    if (_friendSDBackup) { window.SD = _friendSDBackup; _friendSDBackup = null; try { syncMirrorFromActiveDeck(); } catch (e) {} }
  }
  // Mic/Audio-Session freigeben wenn Spieler den Game-Screen verlässt (z.B. ← Zurück)
  if (id !== 'game-screen' && document.body.classList.contains('in-game')) {
    try { aufnahmeBeenden(); } catch(e) {}   // beendet auch Vosk und seine Timer (T1/H2)
    try { stopVisualizer(); } catch(e) {}
  }
  ['loading-screen','name-screen','menu-screen','game-screen','end-screen','stats-screen','profile-screen','settings-screen','character-screen','scan-screen','review-screen','auth-screen','email-confirm-screen','password-reset-screen','password-reset-sent-screen','new-password-screen'].forEach(s => {
    const el = document.getElementById(s); if (el) el.style.display = 'none';
  });
  const el = document.getElementById(id);
  // Grundton setzen, bevor der Screen sichtbar wird — sonst blitzt die alte
  // Flaeche auf. Faerbt auch die Statusleiste (theme-color) mit.
  const ton = id === 'menu-screen'
    ? (MENU_TON[window.SD?.activeMode || 'free'] || 'mint')
    : P_TON[id];
  if (ton) setGrundton(ton, el); else clearGrundton();
  // Immer 'flex': die .screen-Karten (Auth, Passwort-Reset, End-Screen …) zentrieren
  // ihre Kinder per flex-Column; ein Inline-'block' hebelte das aus (Emoji-Kreis,
  // Buttons und Trenner hingen linksbündig).
  el.style.display = 'flex';
  // Tastatur zu, wenn das Textfeld mit seinem Screen verschwindet (iPhone: sie blieb
  // sonst stehen und der Bereich darüber wurde nicht neu gezeichnet, 13.12.2026).
  const feld = document.activeElement;
  if (feld && /^(INPUT|TEXTAREA)$/.test(feld.tagName) && !el.contains(feld)) feld.blur();
  window.scrollTo(0, 0);
  el.scrollTop = 0;
  if (id === 'game-screen') document.body.classList.add('in-game');
  else document.body.classList.remove('in-game');
  const ft = document.getElementById('menu-footer');
  if (ft) ft.style.display = (id === 'menu-screen') ? 'flex' : 'none';
  // Screens mit eigener Versionszeile (.p-version) zeigen das globale Etikett
  // nicht — sonst stand die Nummer dort doppelt (N54, Wunsch des Nutzers).
  const versionBadge = document.getElementById('version-badge');
  if (versionBadge) versionBadge.style.display = el.querySelector('.p-version') ? 'none' : '';
  // Letzten "wiederherstellbaren" Screen merken — ein Relaunch landet so näher dran.
  // Bewusst nur Menü/Profil/Einstellungen (kein mitten-im-Spiel/Scan/Review-Restore).
  // Die Fortschritt-Seite zeigt seit 29.11.2026 nur noch Freunde — nicht merken.
  if (['menu-screen','profile-screen','settings-screen'].includes(id)) {
    try { localStorage.setItem('es_last_screen', id); } catch(e) {}
  }
  _currentScreen = id; // aktuellen Screen merken (Android-Back-Layer)
  if (id === 'menu-screen') resumeNachholen();   // D-6
  if (id === 'game-screen') _spielWaechterAn(); else _spielWaechterAus();
  friendRealtimeOrt();   // 4.6: Freunde-Live nur außerhalb des Spiels
  // Echte VORWÄRTS-Navigation zu einem In-App-Screen (nicht Menü, nicht Pre-Login)
  // bekommt einen eigenen History-Eintrag, damit der Zurück erst zum Menü navigiert
  // (Branch 3) statt sofort den Menü-Exit (Branch 4) auszulösen. NICHT aus dem
  // popstate-Handler heraus (= Zurück-Navigation) und nicht doppelt stapeln.
  const _isInAppScreen = id !== 'menu-screen' && !NAV_IGNORE.includes(id);
  if (!OHNE_VERLAUF && !_inPopstate && _isInAppScreen && !(history.state && history.state.esScreen)) {
    try { history.pushState({ esScreen: true }, ''); } catch (e) {}
  }
}

// ────────────────────────────────────────────────
//  ANDROID ZURÜCK-BUTTON — Back-Layer (In-App-Back)
// ────────────────────────────────────────────────
// Ein History-Wächter (pushState) + popstate-Listener fangen den Hardware-/Gesten-
// Zurück ab, solange ein Wächter liegt. showScreen merkt nur _currentScreen.
//
// Grundregel (wegen Chromes Anti-Trap): ein pushState zählt nur, wenn er WÄHREND
// einer echten Nutzer-Geste passiert — gestenlos erzeugte Einträge markiert Chrome
// als „skippable" und überspringt sie beim nächsten Zurück. Darum:
//   • Re-Push nur dort, wo wir BLEIBEN wollen (Overlay offen / Spiel) — best effort.
//   • Beim VERLASSEN (Screen→Menü, Menü→Exit) KEIN Re-Push: der nächste Zurück soll
//     ja durchgehen. Der Menü-Wächter liegt schon darunter bzw. _refreshGuardOnGesture
//     armt ihn beim nächsten Tap gesten-gedeckt neu. (Das gestenlose Nachlegen beim
//     Verlassen war die Ursache der „mal 2, mal 3 Klicks"-Inkonsistenz.)
//
// Zurück-Logik (popstate): (1) offenes Overlay schließen; (2) Spiel → confirmHome
// (Speichern-Nachfrage); (3) nicht im Menü → Menü; (4) im Menü → Toast-Hinweis,
// nächster Zurück verlässt die PWA durch reine Propagation. Den finalen Exit
// erzwingen wir nicht (Plattformgrenze, s. TWA-To-do).
//
// iPhone/iPad (13.12.2026, Meldung mit drei Bildern): In der installierten App gibt es
// keinen Zurück-Knopf, nur das Wischen vom Rand — und das bietet iOS genau dann an, wenn
// Verlaufseinträge da sind. Es soll dort nichts tun, also legen wir keine an. Im
// Safari-Tab (und falls doch Verlauf da ist, z. B. nach der Google-Anmeldung) wird das
// Wischen am Rand abgefangen (_randSperreIos); der Wächter bleibt dort als zweites Netz.
const IST_IOS = isIOS();
const OHNE_VERLAUF = IST_IOS && isStandalone();
let _currentScreen = 'loading-screen';
let _navActive = false;
// Freund-Fortschritt: window.SD wird temporär durch den Stand des Freundes ersetzt.
let _statsFriendMode = false;
let _friendSDBackup = null;
let _inPopstate = false;    // true während _onBackNavPop läuft → unterdrückt Screen-Push in showScreen

// Pre-Login/Transient-Screens: hier führt „zurück" NICHT ins Menü (kein Login),
// sondern direkt zum Toast-Hinweis (Branch 4).
const NAV_IGNORE = ['loading-screen','auth-screen','email-confirm-screen',
  'password-reset-screen','password-reset-sent-screen','new-password-screen',
  'name-screen'];

function initBackNav() {
  if (_navActive) return;
  _navActive = true;
  window.addEventListener('popstate', _onBackNavPop);
  if (IST_IOS) _randSperreIos();
  // Verlauf hat die App nur nach der Google-Anmeldung: dann ein Wächter, sonst führte das
  // Wischen zurück auf die Google-Seite.
  if (OHNE_VERLAUF) { if (history.length > 1) _armGuard(); return; }
  // Gestengedeckter Re-Arm: stellt den Wächter nach App-Wechsel beim nächsten Tap
  // wieder her (capture, konsumiert nichts; touchstart passive → Scroll ungestört).
  document.addEventListener('pointerdown', _refreshGuardOnGesture, true);
  document.addEventListener('click', _refreshGuardOnGesture, true);
  document.addEventListener('touchstart', _refreshGuardOnGesture, { capture: true, passive: true });
  _armGuard();
}

// Wer am äußersten Rand ansetzt, will auf dem iPhone „zurück“ wischen: die Berührung
// wird dort verbraucht. Ein Tipp ohne Wischen löst seinen Klick trotzdem aus.
const RAND_PX = 22;
function _randSperreIos() {
  let start = null;
  document.addEventListener('touchstart', (e) => {
    start = null;
    if (history.length < 2 || e.touches.length !== 1 || !e.cancelable) return;
    const t = e.touches[0];
    if (t.clientX > RAND_PX && t.clientX < window.innerWidth - RAND_PX) return;
    e.preventDefault();
    start = { x: t.clientX, y: t.clientY, ziel: e.target };
  }, { capture: true, passive: false });
  document.addEventListener('touchend', (e) => {
    const s = start, t = e.changedTouches[0];
    start = null;
    if (!s || !t || Math.hypot(t.clientX - s.x, t.clientY - s.y) > 10) return;
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(s.ziel.tagName)) s.ziel.focus();
    s.ziel.click?.();
  }, true);
  document.addEventListener('touchcancel', () => { start = null; }, true);
}

// Einen Wächter-Eintrag legen — gleiche URL (kein Hash-Wechsel!), damit die
// Passwort-Recovery-Erkennung (location.hash type=recovery in startup.js) bleibt.
function _armGuard() {
  try { history.pushState({ esBackGuard: true }, ''); } catch(e) {}
}

// Liegt oben ein abfangbarer Back-Eintrag? Das ist ENTWEDER der Menü-Wächter
// (esBackGuard) ODER ein Screen-Eintrag (esScreen, von showScreen gepusht). Beide
// lösen beim Zurück ein popstate aus, das wir abfangen — ein zweiter darf NICHT
// drauf (sonst Stapel-Aufbau).
function _hasBackEntry() {
  return !!(history.state && (history.state.esBackGuard || history.state.esScreen));
}

// Genau einen Back-Eintrag oben sicherstellen — nur pushen, wenn keiner liegt.
function _ensureGuard() {
  if (!_hasBackEntry()) _armGuard();
}

// Zurück im Spiel ohne Verlaufswechsel (Versuch 13.10.2026, Wunsch des Nutzers):
// beim Zurück-Wischen spielte Chrome für den Wächter-Eintrag seine eigene
// Zurück-Animation und blitzte dabei schwarz. Ein CloseWatcher fängt Zurück ab,
// ohne dass der Verlauf wechselt — der Ablauf bleibt derselbe (_onBackNavPop:
// Overlay schließen bzw. „Zurück zum Menü?“, am Dialog nochmal Zurück = Menü).
// Nach jedem Zurück kommt ein neuer Wächter, solange das Spiel läuft. Ohne
// CloseWatcher (iOS, ältere Browser) bleibt es beim Verlauf wie bisher.
let _spielWaechter = null;
function _spielWaechterAn() {
  if (_spielWaechter || typeof window.CloseWatcher !== 'function') return;
  try {
    const w = new window.CloseWatcher();
    w.onclose = () => {
      if (_spielWaechter === w) _spielWaechter = null;
      _onBackNavPop();
      if (_currentScreen === 'game-screen') _spielWaechterAn();
    };
    _spielWaechter = w;
  } catch (e) { _spielWaechter = null; }
}
function _spielWaechterAus() {
  const w = _spielWaechter;
  _spielWaechter = null;
  if (w) { try { w.destroy(); } catch (e) {} }
}

// Bei echter Nutzer-Geste den Wächter wiederherstellen, wenn keiner liegt (z.B. nach
// App-Wechsel, wo der Eintrag verlorenging) — gestengedeckt, von Chrome akzeptiert.
function _refreshGuardOnGesture() {
  _ensureGuard();
}

// Oberstes offenes Overlay finden — generisch über die gemeinsame Kennung der
// dynamischen Dialoge (position:fixed + z-index:9999) bzw. optional .es-overlay.
// Letztes Body-Kind = zuletzt geöffnet = oberstes.
function _topOverlay() {
  const kids = document.body ? document.body.children : [];
  for (let i = kids.length - 1; i >= 0; i--) {
    const el = kids[i];
    if (el.nodeType !== 1) continue;
    const s = el.style;
    // Versteckte Dauer-Elemente ignorieren (z.B. #init-overlay, das nach dem
    // Laden nur display:none gesetzt, nicht entfernt wird) — sonst „schluckt"
    // der erste Back dieses tote Overlay statt das Schließen-Popup zu öffnen.
    if (s && s.display === 'none') continue;
    if (el.dataset && el.dataset.zurueck) return el;   // T2: Fenster mit eigener Zurück-Regel
    if (el.classList && (el.classList.contains('es-overlay') || el.classList.contains('p-dlg-grund'))) return el;
    if (s && s.position === 'fixed' && s.zIndex === '9999') return el;
  }
  return null;
}

function _onBackNavPop() {
  // _inPopstate unterdrückt den Screen-Push in showScreen, wenn showMenu/confirmHome
  // aus diesem Handler heraus (= Zurück-Navigation) gerufen werden. finally stellt
  // sicher, dass das Flag auch bei frühem return / Fehler zurückgesetzt wird.
  _inPopstate = true;
  try {
    // 0) iPhone/iPad: Wischen vom Rand soll nichts tun (13.12.2026) — in der installierten
    //    App nirgends, im Safari-Tab nicht mitten im Spiel oder Kampf.
    if (IST_IOS && (OHNE_VERLAUF || _currentScreen === 'game-screen' || _topOverlay()?.dataset?.zurueck)) {
      _armGuard();
      return;
    }
    // 1) Modal zuerst: oberstes Overlay schließen.
    const ov = _topOverlay();
    // T2 (24.11.2026): Fenster mit eigener Zurück-Regel (data-zurueck). „bleibt" =
    // offen bis zur Wahl (Schatz, Rastplatz, „Keine Verbindung"); sonst der Knopf,
    // den Zurück tippt (Kampf: ✕ → „Zurückgehen?"). Ist er nicht sichtbar
    // (Kampf-Ende), bleibt das Fenster.
    const regel = ov && ov.dataset && ov.dataset.zurueck;
    if (regel) {
      if (regel !== 'bleibt') {
        const knopf = ov.querySelector(regel);
        if (knopf && knopf.getClientRects().length) { try { knopf.click(); } catch(e) {} }
      }
      _ensureGuard();
      return;
    }
    if (ov) {
      try { ov.remove(); } catch(e) {}
      // Sonderfall Spiel-Dialog: zweiter Zurück am „Zurück zum Menü?"-Popup nimmt
      // dessen Wert „Zum Menü" (echte Navigation, kein skippable-Wächter-Glücksspiel).
      if (window._gameConfirmOpen) {
        window._gameConfirmOpen = false;
        try { (window.goHomeSaving || function(){})(); } catch(e) {}
        return;   // VERLASSEN des Spiels → kein Re-Push
      }
      _ensureGuard();   // sonst: Overlay geschlossen, im Screen bleiben → Wächter sichern
      return;
    }

    // 1b) App-Tour: einen Schritt zurück (im ersten Schritt nichts) — die Tour
    //     selbst schließt nur „Überspringen" bzw. „Los geht's!".
    if (tourLaeuft()) {
      try { tourZurueck(); } catch(e) {}
      _ensureGuard();
      return;
    }

    // 2) Spiel → Menü mit Speichern-Nachfrage. BLEIBEN (Dialog) → Wächter sicherstellen.
    if (_currentScreen === 'game-screen') {
      try { (window.confirmHome || function(){})(); } catch(e) {}
      _ensureGuard();   // Back-Eintrag IMMER sicherstellen, egal wie confirmHome ausgeht
      return;
    }
    // 2a) Charakter-Editor im Profil → wie der Zurück-Pfeil (F-16): verwirft,
    //     bei Änderungen erst die Rückfrage 8.12. BLEIBEN → Wächter sichern.
    if (_currentScreen === 'character-screen' && document.getElementById('character-screen')?.classList.contains('ist-profil')) {
      try { closeCharacter(); } catch(e) {}
      _ensureGuard();
      return;
    }
    // 2b) Draft „neue Sammlung" → wie „Abbrechen": Rückfrage statt direkt ins Menü.
    //     BLEIBEN (Dialog offen) → Wächter sicherstellen.
    if (_currentScreen === 'scan-screen' && window._draftDeck) {
      try { (window.confirmAbortDraft || function(){})(); } catch(e) {}
      _ensureGuard();
      return;
    }
    // 2c) T2 (24.11.2026): Screen mit sichtbarem Zurück-Pfeil (.p-back) → genau
    //     der (Prüfliste → Scan, Vorlagen-Sperre, Freund → Profil …). Führt er
    //     nicht ins Menü (Rückfrage, anderer Screen) → Wächter sichern.
    const pfeil = _currentScreen !== 'menu-screen' && document.getElementById(_currentScreen)?.querySelector('.p-back');
    if (pfeil && pfeil.getClientRects().length) {
      try { pfeil.click(); } catch(e) {}
      if (_currentScreen !== 'menu-screen') _ensureGuard();
      return;
    }
    // 3) Sonst nicht im Menü (und kein Pre-Login-Screen) → Menü. VERLASSEN → KEIN
    //    Re-Push (Menü-Wächter liegt schon darunter; gestenloses Nachlegen wäre
    //    skippable → die „3 Klicks"-Lotterie).
    if (_currentScreen !== 'menu-screen' && !NAV_IGNORE.includes(_currentScreen)) {
      try { showMenu(); } catch(e) {}
      return;
    }

    // 4) Im Menü (oder Pre-Login): erster Zurück = Hinweis-Toast (verbraucht den
    //    Wächter), nächster Zurück verlässt die PWA durch reine Propagation. Tippt
    //    der Nutzer nach dem Hinweis irgendwo, armt _refreshGuardOnGesture den
    //    Wächter gesten-gedeckt neu → nächster Zurück zeigt wieder den Hinweis.
    _showExitToast();                  // (hat eigenen Auto-Hide)
  } finally {
    _inPopstate = false;
  }
}

// Sofort beim Laden aktivieren — entkoppelt von jedem Screen-Flow.
if (typeof window !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initBackNav);
  } else {
    initBackNav();
  }
}

// Hinweis-Toast beim ersten Menü-Back — z-index 10000 (NICHT 9999), damit
// _topOverlay ihn nicht als Modal greift. Blendet sich nach kurzer Zeit selbst aus.
let _toastTimer = null;
function _showExitToast() {
  let t = document.getElementById('_es-exit-toast');
  if (!t) {
    t = document.createElement('div');
    t.id = '_es-exit-toast';
    t.className = 'p-toast';   // Aussehen wie der Toast 9.3 (oben, mint)
    t.textContent = 'Zum Schließen erneut zurück';
    (document.body || document.documentElement).appendChild(t);
  }
  void t.offsetWidth; // reflow → fade-in greift
  t.style.opacity = '1';
  if (_toastTimer) clearTimeout(_toastTimer);
  _toastTimer = setTimeout(_hideExitToast, 2000);   // Auto-Hide (reine Kosmetik)
}

function _hideExitToast() {
  const t = document.getElementById('_es-exit-toast');
  if (!t) return;
  t.style.opacity = '0';
  setTimeout(() => { if (t && t.parentNode) t.remove(); }, 250);
}

// ────────────────────────────────────────────────
//  NAME SCREEN
// ────────────────────────────────────────────────
export async function saveName() {
  const v = document.getElementById('name-input').value.trim();
  if (!v) { document.getElementById('name-input').style.borderColor = 'var(--red)'; return; }
  if (!await nameErlaubt(v)) { document.getElementById('name-input').style.borderColor = 'var(--red)'; return; }
  window.SD.playerName = v;
  persist(window.SD);
  if (window.currentUser) { markDirty('profile'); await commitDirty(); }
  // Erst-Login: direkt in die Charakter-Anpassung (Onboarding-Variante).
  showCharacterOnboarding();
}

// ────────────────────────────────────────────────
//  MODUS-TOGGLE
// ────────────────────────────────────────────────

// Reiter + Schieber (billig, ohne Neuzeichnen des Inhalts).
function _reiterSetzen(mode) {
  ['free', 'student', 'campaign'].forEach(m => {
    const btn = document.getElementById('mode-btn-' + m);
    if (btn) btn.classList.toggle('is-aktiv', m === mode);
  });
  // Schieber unter den Tabs: gleitet zum Platz des aktiven Tabs (style.css).
  const leiste = document.getElementById('mode-toggle');
  if (leiste) leiste.style.setProperty('--i', [...leiste.querySelectorAll('.p-tab')].findIndex(b => b.id === 'mode-btn-' + mode));
}

function _renderModeToggle(mode) {
  _reiterSetzen(mode);
  // Der Grundton des ganzen Screens folgt dem aktiven Tab — Kampagne Amber,
  // Vokabeln Mint, Formen Flieder. Der aktive Tab erbt ihn ueber --p-ton.
  setGrundton(MENU_TON[mode] || 'mint', document.getElementById('menu-screen'));
}

// Reiter bleiben stehen (13.12.2026, Nutzer: „lädt richtig nach“ beim Durchschalten):
// Jeder Reiter merkt sich, für welchen Stand er gezeichnet wurde. Beim Umschalten wird
// er nur neu gezeichnet, wenn sich daran etwas geändert hat — sonst bloß gezeigt. Alle
// anderen Wege (Menü öffnen, nach Cloud-Laden, Dialoge) zeichnen wie bisher neu.
const REITER_EL = { free: 'mode-free', student: 'mode-student', campaign: 'mode-campaign' };
let _reiterStand = {};
function _standJetzt() {
  // Nicht dabei: was der Reiterwechsel selbst ändert, und der Spiegel des aktiven
  // Decks (wordStats/categoryProgress stehen ohnehin im Deck).
  const { activeMode, activeDeckId, activeDeckByMode, wordStats, categoryProgress, ...rest } = window.SD;
  return { decks: { ...activeDeckByMode }, alles: JSON.stringify([window.innerWidth, new Date().toDateString(),
    !!window.currentUser, rest]) };
}
function _reiterSteht(mode, jetzt) {
  const s = _reiterStand[mode];
  return !!s && s.decks[mode] === jetzt.decks[mode] && s.alles === jetzt.alles;
}
function _reiterZeichnen(mode) {
  if (mode === 'free') { renderProbetestSection(); renderDecks('free'); }
  else if (mode === 'student') renderStudentMode();
  else if (mode === 'campaign') renderCampaign();
  _reiterStand[mode] = _standJetzt();
}

export function renderModeContent(mode, steht = false) {
  for (const m in REITER_EL) {
    const el = document.getElementById(REITER_EL[m]);
    if (el) el.style.display = (m === mode) ? '' : 'none';
  }
  _renderModeToggle(mode);
  if (!steht) _reiterZeichnen(mode);
  else if (mode === 'campaign') renderCampaign(false);   // Nachzählen und Runden-Popup wie bisher
}

// Die zwei anderen Reiter zeichnet das Menü in Ruhe im Voraus, einen nach dem anderen:
// unsichtbar, aber in voller Breite, damit Schieber und Wege der Karte richtig messen.
// Solange getippt oder gescrollt wird, wartet es.
let _vorabTimer = null, _zuletztBeruehrt = 0;
for (const e of ['pointerdown', 'touchmove', 'scroll', 'wheel']) window.addEventListener(e, () => { _zuletztBeruehrt = performance.now(); }, { passive: true });
function _vorabPlanen(ms = 400) {
  clearTimeout(_vorabTimer);
  _vorabTimer = setTimeout(_vorabZeichnen, ms);
}
const _werkDa = new Set();
function _werkeOffen() {   // Bilder der Schmiede, die noch zu rechnen sind
  const offen = [];
  const dazu = (k, bauen) => { if (!_werkDa.has(k)) offen.push(() => { _werkDa.add(k); bauen(); }); };
  for (const m of uvMap()) for (const which of ['pp']) {   // nur Gold (16.12.2026)
    const type = forgeObject(m.c.idx, which)?.type, n = m.stars.filter((s) => s.lit).length;
    if (type) dazu(`${type}:${which}:${n}`, () => forgeTag(type, which, n, _forgeBild));
    if (type) dazu(`${type}:${which}:${n}:1`, () => forgeTag(type, which, n, _forgeBild, 1));   // Fach im Inventar
  }
  FORGE_OBJECTS.forEach((o) => dazu(o.type, () => forgeGrauTag(o.type, 1)));
  return offen;
}
const _atempause = () => new Promise((r) => setTimeout(r, 0));
/** Schmiede-Bilder in kleinen Häppchen rechnen (Ladebalken, startup.js). */
export async function werkeVorbereiten() {
  let t = performance.now();
  for (const bauen of _werkeOffen()) {
    bauen();
    if (performance.now() - t > 12) { await _atempause(); t = performance.now(); }
  }
}
// Darf dieser Reiter im Voraus gezeichnet werden? Formen: der erste Besuch stellt um
// (_uvEnsureInit); Kampagne: ein verlorener Lauf wird erst beim Öffnen abgerechnet.
function _vorabErlaubt(m) {
  return !(m === 'student' && !Array.isArray(window.SD.uvFills)) && !(m === 'campaign' && window.SD.campaign?.run?.hp <= 0);
}
function _vorabReiter(mode, el) {
  // Aktives Deck wie beim Antippen (_applyModeActiveDeck), sonst gälte der Reiter gleich als veraltet.
  (window.SD.activeDeckByMode ??= {})[mode] = activeDeckIdForMode(mode);
  if (mode === 'campaign') renderCampaignDemo();   // nur zeichnen: kein Popup, kein Nachzählen
  else if (mode === 'student') renderStudentMode();
  else { renderProbetestSection(); renderDecks('free'); }
  paintIcons(el);
  _reiterStand[mode] = _standJetzt();
}
/**
 * Alle drei Reiter schon hinter dem Ladebalken zeichnen (14.12.2026, Nutzer: „wenn man das
 * erste Mal durch die drei Tabs schaltet, hängt es extrem“): Vorher kamen sie erst einige
 * Sekunden nach dem Menü dran, und wer eher tippte, wartete auf alles auf einmal. Das Menü
 * liegt dafür je Schritt kurz unsichtbar in voller Breite da; gemalt wird es nicht.
 */
let _vorbereitet = false;
export async function reiterVorbereiten() {
  const menue = document.getElementById('menu-screen');
  if (!menue || !window.SD?.playerName) return;
  await werkeVorbereiten();
  for (const mode in REITER_EL) {
    const el = document.getElementById(REITER_EL[mode]);
    if (_currentScreen !== 'loading-screen' || !el || !_vorabErlaubt(mode)) continue;
    menue.classList.add('p-vorab');
    menue.style.display = 'flex';
    for (const m in REITER_EL) document.getElementById(REITER_EL[m]).style.display = m === mode ? '' : 'none';
    try { _vorabReiter(mode, el); } finally {
      menue.style.display = 'none';
      menue.classList.remove('p-vorab');
    }
    await _atempause();
  }
  _vorbereitet = true;
}
function _vorabZeichnen() {
  if (_currentScreen !== 'menu-screen' || document.hidden || tourLaeuft() || document.documentElement.classList.contains('popup-offen')) return;
  if (performance.now() - _zuletztBeruehrt < 400) { _vorabPlanen(); return; }
  const aktiv = window.SD?.activeMode || 'free';
  const jetzt = _standJetzt();
  const mode = ['free', 'student', 'campaign'].find((m) => m !== aktiv && !_reiterSteht(m, jetzt) && _vorabErlaubt(m));
  if (!mode) return;
  const el = document.getElementById(REITER_EL[mode]), da = document.getElementById(REITER_EL[aktiv]);
  if (!el || !da) return;
  // Schmiede: erst die Bilder der Werkstücke einzeln rechnen (danach aus dem Zwischenspeicher).
  const bild = mode === 'student' && _werkeOffen()[0];
  if (bild) { bild(); _vorabPlanen(30); return; }
  el.style.width = da.getBoundingClientRect().width + 'px';
  el.classList.add('p-vorab');
  el.style.display = '';
  try {
    _vorabReiter(mode, el);
  } finally {
    el.style.display = 'none';
    el.classList.remove('p-vorab');
    el.style.width = '';
  }
  _vorabPlanen(150);
}

// App-Tour (1.11–1.15, F-14): das Menü mit einem Demo-Stand zeichnen. window.SD
// zeigt nur für die Dauer dieses SYNCHRONEN Aufrufs auf den Demo-Stand (wie die
// Freund-Ansicht, aber ohne dass etwas davon den Aufruf überlebt); Speichern und
// Sync sind so lange gesperrt (window._tourDemoAktiv, storage.js/sync.js). Darum
// nur Renderer ohne Nachlauf: kein renderCampaign (Taler-Nachzählen per Promise),
// kein Freundes-Zähler, kein Installier-Hinweis. Klappzustände (Probetest,
// Trainingsplatz, Sammlung) gelten nur für die Demo und kommen danach zurück.
export function renderMenuDemo(sd, mode, aufgeklappt = null) {
  const echt = window.SD;
  const klapp = [_probetestExpanded, _uvTrainExpanded];
  window._tourDemoAktiv = true;
  window.SD = sd;
  _probetestExpanded = false;
  _uvTrainExpanded = false;
  const deckVorher = tourAufgeklappt(aufgeklappt);
  try {
    if (_currentScreen !== 'menu-screen') showScreen('menu-screen');
    document.getElementById('menu-player-name').textContent = sd.playerName;
    document.getElementById('menu-avatar')?.classList.remove('is-leer');
    renderAvatarInto('menu-avatar', sd, { bust: true, scale: 2 });
    updateTalerBadge();
    renderWochenBanner();   // Demo-Stand: Kalender ohne Feuer
    const bereiche = { free: 'mode-free', student: 'mode-student', campaign: 'mode-campaign' };
    for (const m in bereiche) {
      const el = document.getElementById(bereiche[m]);
      if (el) el.style.display = m === mode ? '' : 'none';
    }
    _renderModeToggle(mode);
    if (mode === 'free') { renderProbetestSection(); renderDecks('free'); }
    else if (mode === 'student') renderStudentMode();
    else renderCampaignDemo();
  } finally {
    tourAufgeklappt(deckVorher);
    [_probetestExpanded, _uvTrainExpanded] = klapp;
    window.SD = echt;
    window._tourDemoAktiv = false;
    _reiterStand = {};   // steht jetzt der Demo-Stand drin
  }
}

// Aktives Deck des Modus in den Spiegel übernehmen. SD.activeDeckByMode überlebt
// den Cloud-Load 1:1 nicht (Feld nicht in der Cloud) → activeDeckIdForMode baut es
// bei Bedarf neu auf (gemerktes Deck, sonst erstes Deck des Modus).
function _applyModeActiveDeck(mode) {
  const SD = window.SD;
  const id = activeDeckIdForMode(mode);
  SD.activeDeckId = id;
  if (!SD.activeDeckByMode) SD.activeDeckByMode = {};
  SD.activeDeckByMode[mode] = id;
  syncMirrorFromActiveDeck();
}

// S-8 (24.11.2026): Jeder Reitertipp war ein Cloud-Speichern (ganzes Profil samt
// campaign-JSON + 5 Signatur-Abfragen). Der Merker steht sofort (übersteht auch das
// Schließen der App), hochgeladen wird gebündelt 3 s nach dem letzten Wechsel.
let _modusSpeichern = null;
// 30.11.2026 (Nutzer: „oben hakt“, „oben färbt sich schneller als unten“): Neu-
// zeichnen des Reiters (Formen am Handy um 100 ms) lief im selben Bild wie der
// Start des Schiebers — der stand so lange und sprang dann los. Jetzt gleitet der
// Schieber sofort los; Grundton und Inhalt wechseln gemeinsam im nächsten Schritt
// (ein Bild später), oben und unten also im selben Bild.
// 13.12.2026: Steht der Reiter schon fertig da, wechselt alles im selben Bild.
let _modusWechsel = 0;
let _modusMerken = null;
function _modusJetztMerken() {
  if (!_modusMerken) return;
  clearTimeout(_modusMerken);
  _modusMerken = null;
  persist(window.SD);
}
document.addEventListener('visibilitychange', () => { if (document.hidden) _modusJetztMerken(); });
window.addEventListener('pagehide', _modusJetztMerken);
export async function setActiveMode(mode) {
  const valid = ['free', 'student', 'campaign'];
  if (!valid.includes(mode)) mode = 'free';
  window.SD.activeMode = mode;
  _applyModeActiveDeck(mode);   // aktives Deck des Modus in den Spiegel
  _reiterSetzen(mode);
  const nr = ++_modusWechsel;
  const zeigen = (steht) => {
    renderModeContent(mode, steht);
    // Den ganzen Stand schreiben kostet am Handy mehrere Bilder: erst wenn der Schieber steht.
    clearTimeout(_modusMerken);
    _modusMerken = setTimeout(_modusJetztMerken, 600);
    _vorabPlanen();
  };
  if (_reiterSteht(mode, _standJetzt())) zeigen(true);
  else requestAnimationFrame(() => setTimeout(() => {
    if (nr === _modusWechsel) zeigen(false);   // schneller weitergetippt: nur der letzte zählt
  }, 0));
  if (window.currentUser) {
    markDirty('profile');
    clearTimeout(_modusSpeichern);
    _modusSpeichern = setTimeout(() => { commitDirty(); }, 3000);
  }
}

// ── Unregelmäßige: Trainingsplatz (oben, aufklappbar) + die Schmiede ──
function renderStudentMode() {
  const uv = document.getElementById('student-uv');
  if (uv) uv.style.display = 'block';
  renderUvTrainingSection();
  renderStudentUV();
}

// ── Trainingsplatz: aufklappbare Sektion ÜBER der Schmiede (wie Probetest) ──
// Trainings-Decks sind ECHTE Decks (SD.decks) mit mode 'training' → Sync läuft
// über die decks-Tabelle wie bei Vokabelsammlungen. Die drei Spiel-Sektionen
// sind die Schmiede-Disziplinen mit eigenen _tr_-Stats — der Schmiede-Stations-
// fortschritt bleibt unberührt. Hier heißen sie seit F-96 (14.10.2026) wie bei den
// Vokabeln: Erkennen · Rechtschreibung · Aussprache (TP_DISZ); die Schmiede behält
// Erkennen · Schmieden · Verzaubern.
// Achtung: mode 'training' (nicht 'student') — migrateDeckModes räumt 'student' weg.
// Deckgröße: mindestens UV_TRAIN_MIN (irregular-game.js), nach oben offen. Fortschritt je
// Deck in deck.wordStats. Seit 14.12.2026 ganz frei (Nutzer: „weil es ja Training ist“):
// beliebig viele Decks, auch immer wieder mit denselben Verben, und ohne Schuljahre.
export const TP_DISZ = {
  erkennen:   { name: 'Erkennen',        icon: 'target' },
  schmieden:  { name: 'Rechtschreibung', icon: 'pencil' },
  verzaubern: { name: 'Aussprache',      icon: 'mic' },
};
let _uvTrainExpanded = false;
export function toggleUvTraining() {
  weichUmbauen('#uv-training-section .tp-platz', () => { _uvTrainExpanded = !_uvTrainExpanded; renderUvTrainingSection(); });
}

function _trainingDecks() {
  return Object.values(window.SD?.decks || {})
    .filter((d) => deckMode(d) === 'training')
    .sort((a, b) => ((a.sortOrder ?? a.createdAt ?? 0) - (b.sortOrder ?? b.createdAt ?? 0)));
}

// Optik je Auswahl-Topf: Icon + Farben (Stahl-Blau = SP, Gold = PP, Verlauf =
// beide) — für Icon-Kachel und Label-Badge der Deck-Karte.
const UV_TRACK_STYLE = {
  past: { icon: '⏱',  label: 'Nur Simple Past', color: '#3a6ea8', bg: 'rgba(58,110,168,.14)' },
  pp:   { icon: '✓',  label: 'Nur Participle',  color: '#a67c00', bg: 'rgba(202,160,74,.20)' },
  both: { icon: '⏱✓', label: 'Beide Formen',    color: '#7a3aac', bg: 'var(--p-violett)' },
  open: { icon: '❓',  label: 'Formen wählen',   color: '#8a83a5', bg: '#efedf5' },
};
function _uvTrack(deck) {
  return (deck.uvForms === 'past' || deck.uvForms === 'pp' || deck.uvForms === 'open') ? deck.uvForms : 'both';
}

// Die drei Formen-Chips (Anlege-Popup + Deck-Karte nach Reset) wie in 5.4:
// drei gleich breite Kacheln, die gewählte in Flieder.
function _uvFormChipsHtml(attrs) {
  return `<button class="uv-form-chip past" ${attrs('past')}><span class="fc-title">Simple Past</span></button>
    <button class="uv-form-chip pp" ${attrs('pp')}><span class="fc-title">Participle</span></button>
    <button class="uv-form-chip both" ${attrs('both')}><span class="fc-title">Beide</span></button>`;
}

// Ein Trainings-Deck als auf-/zuklappbare Karte (wie Vokabelsammlungen): Kopf
// tippen klappt auf; im Body die drei Disziplin-Buttons + die drei Funktionen
// (Statistik / Zurücksetzen / Löschen). Nach einem Reset (uvForms 'open')
// erscheinen oben zwei Chips zur neuen Formen-Wahl.
let _uvTrainExpandedId = null;
export function uvTrainToggleDeck(id) {
  weichUmbauen('#uv-training-section .tp-deck', () => {
    _uvTrainExpandedId = (_uvTrainExpandedId === id) ? null : id;
    renderUvTrainingSection();
  }, '#uv-training-section .tp-deck[data-deck-id="' + CSS.escape(id) + '"]');
}

// Fertig (golden mit Krone) wie bei den Vokabeln: alle drei Disziplinen auf 100 %.
const _trainFertig = (per) => per.some((p) => p.total > 0) && per.every((p) => p.mastered >= p.total);

function _trainDeckCardHtml(deck) {
  const per = ['erkennen', 'schmieden', 'verzaubern'].map((d) => uvTrainProgress(deck, d));
  const total = per.reduce((s, p) => s + p.total, 0);
  const score = per.reduce((s, p) => s + p.score, 0);
  const fertig = _trainFertig(per);
  const pct = !total ? 0 : fertig ? 100 : Math.min(99, Math.round(score / total * 100));   // gerundet nie 100, solange etwas fehlt
  // Taler wie bei Vokabel-Decks: 1 pro Disziplin, sobald sie 100 % erreicht (bleibt
  // ganz-oder-gar-nicht — Taler gibt's erst bei voller Meisterung, wie in der Kampagne).
  const id = deck.id;
  const tk = { erkennen: 'er', schmieden: 'sc', verzaubern: 'vz' };   // Taler-Schlüssel deckId|er … (F-C)
  const talerEarned = ['erkennen', 'schmieden', 'verzaubern']
    .filter((d, i) => talerGeholt(id + '|' + tk[d]) || (per[i].total > 0 && per[i].mastered === per[i].total)).length;
  const open = id === _uvTrainExpandedId;
  const formsChips = deck.uvForms === 'open'
    ? `<div class="uv-form-choice">
        ${_uvFormChipsHtml((f) => `onclick="uvTrainChooseForms('${id}','${f}')"`)}
      </div>`
    : '';
  // Karte wie die Vokabelsammlungen (Wunsch des Nutzers 15.10.2026, „1 zu 1 wie die
  // Vorlagendecks“; vorher 5.3 mit Symbol-Kacheln und Trennlinie): Name, „N Verben ·
  // Formen“ (ohne Datum, sonst zwei Zeilen), Taler-Chip, Prozent und Chevron, Balken; offen die drei
  // Disziplinen als farbige Modus-Zeilen (Erkennen blau wie Vokabeln, Rechtschreibung
  // flieder, Aussprache rosa) und Statistik / Zurücksetzen / Löschen.
  const ts = UV_TRACK_STYLE[_uvTrack(deck)];
  const talerChip = talerEarned === 3
    ? `<span class="p-chip p-chip--gold p-chip--icon">${iconHTML('coin', 14)}3/3 Taler</span>`
    : `<span class="p-chip p-chip--unverdient p-chip--icon">${iconHTML('coinOff', 14)}${talerEarned}/3 Taler</span>`;
  const zeile = (disc, klasse, p) => _modusZeile(TP_DISZ[disc].name, p, klasse, `startUvTraining('${id}','${disc}')`, talerGeholt(id + '|' + tk[disc]));
  return `<div class="p-sammlung tp-deck${open ? ' is-offen' : ''}${fertig ? ' is-fertig' : ''}" data-deck-id="${window.escHtml(id)}">
    <div class="p-sammlung-kopf tp-deck-kopf" onclick="uvTrainToggleDeck('${id}')">
      <div class="p-wachs">
        <div class="p-sammlung-name">${window.escHtml(deck.name)}</div>
        <div class="p-sammlung-meta">${(deck.vocab || []).length} Verben · ${ts.label}</div>
        <div class="p-sammlung-chips">${talerChip}</div>
      </div>
      <div class="p-sammlung-rechts">
        ${fertig ? FERTIG_SIEGEL : `<div class="p-sammlung-pct">${pct}%</div>`}
        <div class="p-chevron">${iconHTML('chevron', 14)}${iconHTML('chevronUpLight', 14)}</div>
      </div>
    </div>
    <div class="p-balken"><i style="width:${pct}%"></i></div>
    ${open ? `${formsChips}
    <div class="p-modi">
      ${zeile('erkennen', 'vokabeln', per[0])}
      ${zeile('schmieden', 'rechtschreibung', per[1])}
      ${zeile('verzaubern', 'aussprache', per[2])}
    </div>
    <div class="p-aktionen">
      <button class="p-aktion" onclick="uvTrainOpenStats('${id}')">Info</button>
      <button class="p-aktion" onclick="uvTrainReset('${id}')">Zurücksetzen</button>
      <button class="p-aktion p-aktion--gefahr" onclick="uvTrainDelete('${id}')">Löschen</button>
    </div>` : ''}
  </div>`;
}

export function renderUvTrainingSection() {
  const el = document.getElementById('uv-training-section');
  if (!el) return;
  const decks = _trainingDecks();
  const open = _uvTrainExpanded;
  const sub = decks.length
    ? decks.length + ' Deck' + (decks.length === 1 ? '' : 's') + ' · zum Aufklappen tippen'
    : `Eigene Übungsdecks ab ${UV_TRAIN_MIN} Verben`;
  // Zeilenkarte wie in 5.1 (einklappbar, Frage F-50). Die Klasse is-offen
  // wirkt nur auf den eigenen Kopf — die Deck-Karten klappen einzeln auf.
  let html =
    '<div class="p-zeilenkarte tp-platz' + (open ? ' is-offen' : '') + '">'
    + '<div class="p-zeilenkarte-kopf" onclick="toggleUvTraining()" style="cursor:pointer;">'
    + '<div class="p-symbolkachel p-ton-rosa">' + iconHTML('target', 28) + '</div>'
    + '<div class="p-wachs"><div class="p-zeilentitel">Trainingsplatz</div>'
    + '<div class="p-zeilensub">' + sub + '</div></div>'
    + '<div class="p-chevron">' + iconHTML('chevron', 14) + iconHTML('chevronUpLight', 14) + '</div>'
    + '</div>';
  if (open) {
    html += '<button onclick="uvTrainOpenCreate()" class="tp-neu">Neues Trainings-Deck</button>'
      + (decks.length
        ? decks.map(_trainDeckCardHtml).join('')
        : '<div class="p-zeilensub tp-leer">Noch kein Trainings-Deck angelegt.</div>');
  }
  html += '</div>';
  el.innerHTML = html;
}

// Popup: Name + Formen-Vorauswahl (Simple Past / Participle / Beide) + mindestens
// UV_TRAIN_MIN Verben ankreuzen (alle 151, alphabetisch). Jedes Verb darf in beliebig
// viele Decks (14.12.2026, vorher je Formen-Auswahl nur in eines).
export function uvTrainOpenCreate() {
  const all = allVerbsSorted();
  const overlay = document.createElement('div');
  overlay.className = 'uv-fill-overlay';
  overlay.dataset.zurueck = '.uv-fill-cancel';   // T2: Zurück = Abbrechen
  document.body.appendChild(overlay);
  const close = () => overlay.remove();
  overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });
  const sel = new Set();
  let formsSel = 'both';
  const defName = 'Training ' + (_trainingDecks().length + 1);
  // Aussehen nach 5.4: Titel, Name, Formen, Verben mit Zähler, zwei Knöpfe.
  overlay.innerHTML = `<div class="uv-fill-card tp-neu-karte">
    <div class="uv-fill-head">
      <div class="uv-fill-title">Neues Trainings-Deck</div>
      <div class="tp-kicker">Name</div>
      <input id="uv-train-name" class="uv-train-name" maxlength="30" value="${defName}"/>
      <div class="tp-kicker">Formen</div>
      <div class="uv-form-choice">
        ${_uvFormChipsHtml((f) => `data-forms="${f}"${f === 'both' ? ' data-sel="1"' : ''}`)}
      </div>
      <div class="tp-kicker-zeile"><div class="tp-kicker">Verben</div><span class="uv-fill-count"><span><span id="uv-train-n">0</span> · mind. ${UV_TRAIN_MIN}</span></span></div>
    </div>
    <div class="uv-fill-list">
      ${all.map((v) => `<label class="uv-fill-row" data-en="${window.escHtml(v.en)}">
        <input type="checkbox" class="uv-fill-cb"/>
        <span class="uv-fill-haken">${iconHTML('checkLight', 14)}</span>
        <span class="uv-fill-de">${window.escHtml(v.de)}</span>
        <span class="uv-fill-en">${window.escHtml(v.en)}</span>
        <span class="uv-fill-cefr" data-stufe="${cefrOf(v)}">${cefrOf(v)}</span>
      </label>`).join('')}
    </div>
    <div class="uv-fill-foot">
      <button class="uv-fill-cancel" id="uv-train-cancel">Abbrechen</button>
      <button class="uv-fill-ok" id="uv-train-ok" disabled>Anlegen</button>
    </div>
  </div>`;
  overlay.querySelector('[data-sel]').classList.add('sel');
  const nEl = overlay.querySelector('#uv-train-n');
  const okBtn = overlay.querySelector('#uv-train-ok');
  overlay.querySelector('#uv-train-cancel').addEventListener('click', close);
  overlay.querySelectorAll('.uv-form-chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      formsSel = chip.getAttribute('data-forms');
      overlay.querySelectorAll('.uv-form-chip').forEach((c) => c.classList.toggle('sel', c === chip));
    });
  });
  overlay.querySelectorAll('.uv-fill-row').forEach((row) => {
    const cb = row.querySelector('.uv-fill-cb');
    const en = row.getAttribute('data-en');
    cb.addEventListener('change', () => {
      if (cb.checked) sel.add(en); else sel.delete(en);
      row.classList.toggle('sel', cb.checked);
      nEl.textContent = String(sel.size);
      okBtn.disabled = sel.size < UV_TRAIN_MIN;
    });
  });
  okBtn.addEventListener('click', () => {
    if (sel.size < UV_TRAIN_MIN) return;
    const name = (overlay.querySelector('#uv-train-name').value || '').trim() || defName;
    close();
    _uvTrainCreate(name, [...sel], formsSel);
  });
}

// Deck anlegen + syncen. Nach dem Cloud-Insert bekommt das Deck eine UUID
// (saveDeck ersetzt die lokale Id) → danach neu rendern, damit die onclick-Ids stimmen.
function _uvTrainCreate(name, ens, forms) {
  const id = createDeck(name, 'training');
  const deck = window.SD.decks[id];
  deck.vocab = verbsByEns(ens).map((v) => ({ de: v.de, en: v.en }));
  deck.uvForms = (forms === 'past' || forms === 'pp') ? forms : 'both';
  persist(window.SD);
  _uvTrainExpanded = true;
  renderUvTrainingSection();
  if (window.currentUser) {
    markDirty('deck', id);
    commitDirty().then(() => renderUvTrainingSection());
  }
}

// Formen-Wahl nach einem Reset neu treffen — nur solange sie offen ist ('open').
// Danach ist sie wieder fest, bis erneut zurückgesetzt wird.
export function uvTrainChooseForms(id, forms) {
  const deck = window.SD?.decks?.[id];
  if (!deck || deck.uvForms !== 'open') return;
  deck.uvForms = (forms === 'past' || forms === 'pp') ? forms : 'both';
  persist(window.SD);
  renderUvTrainingSection();
  if (window.currentUser) { markDirty('deck', id); commitDirty(); }
}

// Trainings-Fortschritt des Decks löschen (lokal + Cloud) und die Formen-Wahl
// wieder freigeben. Gelöscht werden nur die Formen, die das Deck geübt hat —
// ein „Nur Simple Past"-Reset lässt Participle-Stände anderer Decks unberührt.
export async function uvTrainReset(id) {
  const deck = window.SD?.decks?.[id];
  if (!deck) return;
  const ok = await window.esConfirm({
    icon: '🔄', title: 'Fortschritt zurücksetzen?',
    body: `Der Fortschritt von „${deck.name}“ wird gelöscht. Danach kannst du die Formen neu wählen.`,
    ok: 'Zurücksetzen', cancel: 'Behalten', danger: true,
  });
  if (!ok) return;
  const ws = window.SD.globalPresetStats?.wordStats || {};
  const forms = uvTrainForms(deck);
  const statKeys = [];
  for (const v of verbsByEns((deck.vocab || []).map((x) => x.en))) {
    for (const disc of Object.keys(UV_TRAIN_SUF)) {
      for (const w of forms) {
        const key = statKeyFor(v.de, v.en, UV_TRAIN_SUF[disc][w], IRREGULAR_PRESET_ID);
        statKeys.push(key);
        delete ws[key];   // alte globale Stände (vor 29.10.2026), falls noch da
      }
    }
  }
  deck.wordStats = {};   // Stand liegt je Deck
  deck.uvForms = 'open';
  persist(window.SD);
  renderUvTrainingSection();
  if (window.currentUser) {
    // Über die Offline-Queue: schlägt der Delete fehl, wird er beim nächsten
    // Flush nachgeholt (sonst blieben gemeisterte Stände in der Cloud stehen).
    queuePresetStatDelete(statKeys);
    markDirty('word_stats_delete', id);
    markDirty('deck', id);
    commitDirty();
  }
}

export async function uvTrainDelete(id) {
  const deck = window.SD?.decks?.[id];
  if (!deck) return;
  const ok = await window.esConfirm({
    icon: '🗑️', title: `„${deck.name}" löschen?`,
    body: 'Das Deck und sein Fortschritt sind dann weg.',
    ok: 'Löschen', cancel: 'Behalten', danger: true,
  });
  if (!ok) return;
  // Der Stand liegt im Deck (deck.wordStats) — die Cloud löscht ihn mit dem Deck
  // (word_stats ON DELETE CASCADE). Zusätzlich alte globale Stände (vor 29.10.2026)
  // der geübten Formen wegräumen, falls die Umstellung sie noch nicht entfernt hat.
  const archiviert = sammlungArchivieren(window.SD, deck);   // Gesamt-Zähler (30.11.2026)
  const ws = window.SD.globalPresetStats?.wordStats || {};
  const forms = uvTrainForms(deck);
  const statKeys = [];
  for (const v of verbsByEns((deck.vocab || []).map((x) => x.en))) {
    for (const disc of Object.keys(UV_TRAIN_SUF)) {
      for (const w of forms) {
        const key = statKeyFor(v.de, v.en, UV_TRAIN_SUF[disc][w], IRREGULAR_PRESET_ID);
        statKeys.push(key);
        delete ws[key];
      }
    }
  }
  deleteDeck(id);
  if (window.currentUser && archiviert) markDirty('profile');
  if (window.currentUser && statKeys.length) queuePresetStatDelete(statKeys);   // via Offline-Queue (mit Nachhol-Retry)
  if (window.currentUser && (statKeys.length || archiviert)) commitDirty();
  renderUvTrainingSection();
}

// ── Trainingsplatz-Statistik als eigene SEITE (wie die Vokabel-Deck-Statistik):
// oben Gesamtfortschritt (Balken + Taler + eine Kachel je Disziplin), darunter
// je Disziplin die Wort-Tabelle — Spalten an die Formen-Wahl angepasst (eine
// Form wie bei Vokabeln, bei „beide" je Form eine kombinierte Zelle). Nutzt den
// vm-Screen OHNE switchDeck — das aktive Deck / der Spiegel bleiben unberührt.
export function uvTrainOpenStats(id) {
  const deck = window.SD?.decks?.[id];
  if (!deck) return;
  showScreen('scan-screen');
  // Formen-Seite: Grundton Flieder wie 5.5 (showScreen setzt beim nächsten
  // Aufruf wieder den Grundton des Verwaltens).
  setGrundton('lila', document.getElementById('scan-screen'));
  const title = document.getElementById('vm-title');
  if (title) title.textContent = 'Info';
  const ic = document.getElementById('vm-title-icon');
  if (ic) ic.style.display = 'none';
  // Kopf: „Info" + Name mit Stift zum Umbenennen (wie bei eigenen Sammlungen).
  const dn = document.getElementById('vm-deck-name');
  if (dn) dn.innerHTML = _uvTrainNameHtml(deck);
  const ba = document.getElementById('vm-back-area');
  if (ba) ba.innerHTML = '<button class="p-back" aria-label="Zurück" onclick="showMenu()"><canvas data-icon="back" width="14" height="14" style="width:28px;height:28px;image-rendering:pixelated;flex:none"></canvas></button>';
  const tabsEl = document.querySelector('.vm-tabs');
  if (tabsEl) tabsEl.innerHTML = '';
  const aa = document.getElementById('vm-action-area');
  if (aa) aa.innerHTML = '';
  const ba2 = document.getElementById('vm-bottom-area');
  if (ba2) ba2.innerHTML = '';
  ['list', 'add', 'scan', 'paste', 'presets'].forEach((name) => {
    const el = document.getElementById('vm-pane-' + name);
    if (el) el.style.display = 'none';
  });
  const pane = document.getElementById('vm-pane-deck-stats');
  if (!pane) return;
  pane.style.display = 'block';

  const verbs = verbsByEns((deck.vocab || []).map((v) => v.en));
  const ws = deck.wordStats || {};   // Stand je Deck
  const forms = uvTrainForms(deck);

  // Gesamtfortschritt-Kachel — 1:1 die Vorlagen-Kachel der Vokabel-Statistik
  // (preset-row: Füll-Verlauf + % rechts, fertig = grün). % wie auf der Karte.
  const per = ['erkennen', 'schmieden', 'verzaubern'].map((d) => uvTrainProgress(deck, d));
  const total = per.reduce((s, p) => s + p.total, 0);
  const score = per.reduce((s, p) => s + p.score, 0);   // B-12: Punkte wie die Karte
  const pct = total ? Math.round(score / total * 100) : 0;
  // Übersichtskarte wie 5.5: Name, Verben · Formen, Prozent, Balken in Flieder.
  const tileHtml = `<div class="vm-gesamt">
    <div class="vm-gesamt-kopf">
      <div class="p-wachs"><div class="vm-gesamt-name">${window.escHtml(deck.name)}</div>
        <div class="vm-gesamt-sub">${verbs.length} Verben · ${UV_TRACK_STYLE[_uvTrack(deck)].label}</div></div>
      <div class="vm-gesamt-pct">${pct}%</div>
    </div>
    <div class="p-balken vm-gesamt-balken vm-gesamt-balken--lila"><i data-ui="fill" style="width:${pct}%"></i></div>
  </div>`;

  // Je Disziplin eine Tabelle wie 5.5: Deutsch, Englisch und je geübter Form
  // die Form mit einem Feld daneben — mint mit Haken (gemeistert), gold mit
  // Sanduhr (in Arbeit), gestrichelt (noch nicht geübt).
  const statOf = (v, suf) => ws[statKeyFor(v.de, v.en, suf, IRREGULAR_PRESET_ID)];
  const feld = (s) => {
    if (!s || !s.asked) return '<span class="tp-st-feld is-leer"></span>';
    return wordStatus(s, 3).cls === 'ws-green'
      ? `<span class="tp-st-feld is-fertig">${iconHTML('check', 14)}</span>`
      : `<span class="tp-st-feld is-dran">${iconHTML('hourglass', 14)}</span>`;
  };
  const spalten = forms.map((f) => (f === 'past'
    ? { kopf: 'Past', seite: 'rechts', wort: (v) => v.past, suf: 'past' }
    : { kopf: 'Particip.', seite: 'links', wort: (v) => v.pp, suf: 'pp' }));
  const raster = `grid-template-columns:1fr .8fr${' 1fr 40px'.repeat(spalten.length)}`;
  const makeTable = (disc) => {
    const d = TP_DISZ[disc], sufs = UV_TRAIN_SUF[disc];
    const kopf = `<div class="tp-st-kopf" style="${raster}"><span>Deutsch</span><span>Engl.</span>`
      + spalten.map((sp) => `<span class="tp-st-${sp.seite}">${sp.kopf}</span><span></span>`).join('') + '</div>';
    const rows = verbs.map((v) => `<div class="tp-st-zeile" style="${raster}">
        <span class="tp-st-de">${window.escHtml(v.de)}</span><span>${window.escHtml(v.en)}</span>`
      + spalten.map((sp) => `<span class="tp-st-form tp-st-${sp.seite}">${window.escHtml(sp.wort(v) || '')}</span>${feld(statOf(v, sufs[sp.suf]))}`).join('')
      + '</div>').join('');
    return `<div class="vm-st-kicker">${iconHTML(d.icon, 14)}<div>${d.name}</div></div>
<div class="vm-st-karte">${kopf}${rows}</div>`;
  };
  pane.innerHTML = verbs.length
    ? tileHtml + ['erkennen', 'schmieden', 'verzaubern'].map(makeTable).join('')
    : '<div class="vm-empty">Keine Verben.</div>';
}

function _uvTrainNameHtml(deck) {
  return '<div>' + window.escHtml(deck.name) + '</div>'
    + `<button class="vm-rename-btn" onclick="uvTrainRename('${deck.id}')">` + iconHTML('pencil', 14) + 'Umbenennen</button>';
}

// Trainings-Deck umbenennen (Info-Seite): Kopf, Übersichtskarte und Deck-Liste.
export function uvTrainRename(id) {
  const deck = window.SD?.decks?.[id];
  if (!deck) return;
  window.esPrompt({ icon: '✏️', title: 'Trainings-Deck umbenennen', value: deck.name, ok: 'Speichern' }).then((name) => {
    if (!name || !name.trim()) return;
    renameDeck(id, name.trim());
    const d = window.SD.decks[id] || deck;
    const dn = document.getElementById('vm-deck-name');
    if (dn) dn.innerHTML = _uvTrainNameHtml(d);
    const gn = document.querySelector('#vm-pane-deck-stats .vm-gesamt-name');
    if (gn) gn.textContent = d.name;
    renderUvTrainingSection();
  });
}

// ── Probetest: Misch-Test über beliebig viele Vokabelsammlungen ──
// Baut window.VOCAB aus der Vereinigung der gewählten Decks, ohne aktives Deck
// (→ kein lastExam/Sync), und startet eine Prüfungsrunde (mixed_vocab).
// Wörter der gewählten Sammlungen, jedes nur einmal (auch für die Längen-Anzeige).
function _testWoerter(ids) {
  const seen = new Set();
  const union = [];
  for (const id of ids) {
    for (const v of (window.SD.decks[id]?.vocab || [])) {
      const k = (v.de || '').trim().toLowerCase() + '|' + (v.en || '').trim().toLowerCase();
      if (seen.has(k)) continue;
      seen.add(k); union.push(v);
    }
  }
  return union;
}
// Name im Verlauf: bis zu drei Sammlungen ausgeschrieben, sonst „A + B + 4 weitere“.
function _testName(t) {
  const namen = (t.decks || []).map(d => d.name || '').filter(Boolean);
  return namen.length > 3 ? namen.slice(0, 2).join(' + ') + ' + ' + (namen.length - 2) + ' weitere' : namen.join(' + ');
}
export function startProbetest(deckIds) {
  const SD = window.SD;
  const ids = (deckIds || []).filter(id => SD.decks[id]);
  if (!ids.length) return;
  const union = _testWoerter(ids);
  if (!union.length) {
    window.esAlert({ icon: '📭', title: 'Keine Wörter', body: 'Die gewählten Sammlungen enthalten keine Vokabeln.' });
    return;
  }
  _testBereit(ids.map(id => ({ name: SD.decks[id].name, count: (SD.decks[id].vocab || []).length })), union);
  window.startGame('mixed_vocab');
}
function _testBereit(decks, woerter) {
  window._probetestDecks = decks;
  window.isUV = false;
  window.isProbetest = true;
  window.SD.activeDeckId = null;   // kein Deck → kein lastExam, keine Wortstände
  window.VOCAB.length = 0;
  for (const v of woerter) window.VOCAB.push(v);
}

// Angefangener Test (14.12.2026): weitermachen, wo man aufgehört hat, oder löschen.
const _pauseText = (p) => p.i + ' von ' + p.fragen.length;
export function startProbetestWeiter() {
  const p = pauseLesen();
  if (!p) { renderProbetestSection(); return; }
  _testBereit(p.decks, p.woerter);
  window.testFortsetzen(p);
}
export async function deleteProbetestPause() {
  const p = pauseLesen();
  if (p && !await window.esConfirm({ icon: '🗑️', danger: true, ok: 'Löschen', title: 'Angefangenen Test löschen?',
    body: '„' + (_testName(p) || 'Probetest') + '“, beantwortet: ' + _pauseText(p) + ' Fragen. Das kann nicht rückgängig gemacht werden.' })) return;
  pauseLoeschen();
  renderProbetestSection();
}
function _probetestPauseHtml(p) {
  return '<div class="p-pt-eintrag p-pt-pause"><div class="p-pt-kopf">'
    + '<div class="p-pt-name">' + (window.escHtml(_testName(p)) || 'Probetest') + '</div>'
    + '<span class="p-pt-note" style="background:var(--p-lila)">' + _pauseText(p) + '</span>'
    + '<button onclick="deleteProbetestPause()" title="Angefangenen Test löschen" class="p-pt-loeschen">' + iconHTML('trash', 14) + '</button></div>'
    + '<div class="p-balken"><i style="width:' + Math.round(p.i / p.fragen.length * 100) + '%"></i></div>'
    + '<button onclick="startProbetestWeiter()" class="p-pt-start">Weitermachen</button></div>';
}

// Aufklappbare Probetest-Sektion im Vokabeln-Tab: Header (tippen = auf/zu),
// darunter „Neuer Probetest" + Verlauf der durchgeführten Tests.
let _probetestExpanded = false;
export function toggleProbetestHistory() {
  weichUmbauen('#probetest-section .p-zeilenkarte', () => {
    _probetestExpanded = !_probetestExpanded;
    renderProbetestSection();
  });
}

// Ein Verlaufseintrag als Karte (geteilt: Vokabeln-Tab + Fortschritt-Seite).
// Mit idx (nur Vokabeln-Tab): 🗑️-Button zum Löschen des Eintrags.
function _probetestEntryHtml(t, idx) {
  const names = window.escHtml(_testName(t)) || '—';
  const dateStr = new Date(t.date || Date.now()).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
  // Note faerbt den Chip: 1-2 mint, 3-4 amber, ab 5 rosa.
  const notenTon = t.grade <= 2 ? 'var(--p-ok)' : (t.grade <= 4 ? 'var(--p-gold)' : 'var(--p-falsch)');
  const delBtn = idx == null ? '' :
    '<button onclick="deleteProbetestEntry(' + idx + ')" title="Diesen Test löschen" class="p-pt-loeschen">'
    + iconHTML('trash', 14) + '</button>';
  // Eintrag wie Fragment 2.6: helle Karte, Name, Noten-Chip, Löschen; darunter
  // Prozent (fett, Tinte), richtig/gesamt und Datum.
  return '<div class="p-pt-eintrag">'
    + '<div class="p-pt-kopf">'
    + '<div class="p-pt-name">' + names + '</div>'
    + '<span class="p-pt-note" style="background:' + notenTon + '">Note ' + t.grade + '</span>'
    + delBtn + '</div>'
    + '<div class="p-pt-werte">'
    + '<b>' + t.percent + '%</b>'
    + '<span>' + t.correct + '/' + t.questions + ' richtig</span>'
    + '<span>' + dateStr + '</span></div></div>';
}

// 🗑️ am Verlaufseintrag: erst Gegenfrage, dann lokal + Cloud löschen.
export async function deleteProbetestEntry(idx) {
  const hist = Array.isArray(window.SD?.probetests) ? window.SD.probetests : [];
  const t = hist[idx];
  if (!t) return;
  const names = _testName(t) || 'Probetest';
  const ok = await window.esConfirm({
    icon: '🗑️', danger: true, ok: 'Löschen',
    title: 'Probetest löschen?',
    body: '„' + names + '" (Note ' + t.grade + ') wird aus dem Verlauf entfernt.\nDas kann nicht rückgängig gemacht werden.',
  });
  if (!ok) return;
  hist.splice(idx, 1);
  persist(window.SD);
  if (t.id && window.currentUser) { markDirty('probetest_delete', t.id); commitDirty(); }   // Merkliste (U-04)
  renderProbetestSection();
}

export function renderProbetestSection() {
  const el = document.getElementById('probetest-section');
  if (!el) return;
  const hist = Array.isArray(window.SD?.probetests) ? window.SD.probetests : [];
  // Leerzustand (neues Konto: keine Sammlung, kein Verlauf) → Sektion ausblenden,
  // damit im Vokabeln-Tab nur die Start-Auswahl steht.
  const hasFreeDecks = Object.values(window.SD?.decks || {}).some(d => deckMode(d) === 'free');
  const pause = window._tourDemoAktiv ? null : pauseLesen();   // angefangener Test
  if (!hasFreeDecks && !hist.length && !pause) { el.innerHTML = ''; return; }
  const open = _probetestExpanded;
  const sub = pause ? 'Angefangen · ' + _pauseText(pause) + ' Fragen' : hist.length
    ? hist.length + ' Test' + (hist.length === 1 ? '' : 's') + ' · zum Aufklappen tippen'
    : 'Prüfung mit Note';
  // Zeilenkarte mit Symbolkachel links, wie im Entwurf. Das Auf- und Zuklappen
  // haengt NUR am Kopf — Klicks im offenen Bereich (Start, Verlauf) duerfen die
  // Karte nicht wieder schliessen.
  // Pfeil: ohne Verlauf nur das Icon (Fragment 2.3), mit Verlauf im Kasten (2.2),
  // offen heller Pfeil auf Tinte (2.6) — das CSS tauscht die beiden Icons.
  const pfeil = (!hist.length && !open && !pause)
    ? iconHTML('chevron', 14)
    : '<div class="p-chevron">' + iconHTML('chevron', 14) + iconHTML('chevronUpLight', 14) + '</div>';
  let html =
    '<div class="p-zeilenkarte' + (open ? ' is-offen' : '') + '">'
    + '<div class="p-zeilenkarte-kopf" onclick="toggleProbetestHistory()" style="cursor:pointer;">'
    + '<div class="p-symbolkachel p-ton-lila">' + iconHTML('test', 28) + '</div>'
    + '<div class="p-wachs"><div class="p-zeilentitel">Probetest</div>'
    + '<div class="p-zeilensub">' + sub + '</div></div>'
    + pfeil
    + '</div>';
  if (open) {
    html += '<div class="p-karte-trenner">'
      + (pause ? _probetestPauseHtml(pause) : '')
      + '<button onclick="openProbetestPicker()" class="p-pt-start' + (pause ? ' p-pt-start--neben' : '') + '">Neuen Probetest starten</button>';
    if (!hist.length && !pause) {
      html += '<div class="p-zeilensub" style="text-align:center;padding:10px 0 2px;">Noch keine Tests durchgeführt.</div>';
    } else {
      html += hist.map((t, i) => _probetestEntryHtml(t, i)).join('');
    }
    html += '</div>';
  }
  html += '</div>';
  el.innerHTML = html;
}

// Auswahl-Popup: beliebig viele Sammlungen ankreuzen, dann „Start". Der Test wächst mit
// den Wörtern (Nutzer 14.12.2026, vorher höchstens zwei); die Zeile über den Knöpfen
// sagt, wie lang er wird. Mit Schuljahren steht je Jahr eine Überschrift. Je Sammlung
// steht der Stand in Prozent wie auf der Karte, die fertigen kommen je Jahr nach oben
// (15.12.2026, Nutzer: „dass man gleich die fertigen auswählen will“).
const SEK_JE_FRAGE = 10;   // geschätzt: antippen ~5 s, schreiben und sprechen ~12 s
export function openProbetestPicker() {
  const SD = window.SD;
  const decks = Object.keys(SD.decks || {})
    .filter(id => deckMode(SD.decks[id]) === 'free' && (SD.decks[id].vocab || []).length > 0)
    .map(id => ({ id, name: SD.decks[id].name, n: SD.decks[id].vocab.length, createdAt: SD.decks[id].createdAt, platz: SD.decks[id].sortOrder ?? SD.decks[id].createdAt ?? 0, p: deckProgress(SD.decks[id]) }))
    .sort((a, b) => a.platz - b.platz);   // wie in der Liste
  decks.forEach(d => { d.fertig = istFertig(d.p); d.pct = d.fertig ? 100 : Math.min(99, d.p.overallPct); });
  if (!decks.length) {
    window.esAlert({ icon: '📚', title: 'Noch keine Sammlungen',
      body: 'Leg zuerst eine Vokabelsammlung an.' });
    return;
  }
  // Aussehen nach Fragment 2.7: helle Karte, Emblem 64 + Rahmen, Zeilen mit
  // Kästchen (gewählt: Mint + heller Haken auf Tinte).
  const overlay = document.createElement('div');
  overlay.className = 'p-dlg-grund p-ptw-grund';
  const card = document.createElement('div');
  card.className = 'p-dlg-karte p-ptw-karte';
  card.innerHTML =
    '<div class="p-ptw-emblem">' + iconHTML('test', 42) + '</div>'
    + '<div class="p-ptw-titel">Probetest</div>';
  const list = document.createElement('div');
  list.className = 'p-ptw-liste';
  const selected = new Set();

  const info = document.createElement('div');
  info.className = 'p-ptw-info';
  info.setAttribute('aria-live', 'polite');
  const startBtn = document.createElement('button');
  startBtn.className = 'p-ptw-knopf p-ptw-knopf--start';
  startBtn.textContent = 'Start';

  function refresh() {
    list.querySelectorAll('.p-ptw-zeile').forEach(r => {
      const an = selected.has(r._deckId);
      r.classList.toggle('is-an', an);
      r.setAttribute('aria-pressed', an);
    });
    list.querySelectorAll('.p-ptw-alle').forEach(b => {
      b.textContent = b._ids.every(id => selected.has(id)) ? 'Keine' : 'Alle';
    });
    const none = selected.size === 0;
    startBtn.disabled = none;
    startBtn.classList.toggle('is-aus', none);
    if (none) { info.textContent = 'Noch nichts gewählt'; return; }
    const fragen = probetestFragen(_testWoerter([...selected]).length);
    const min = Math.max(1, Math.round(fragen * SEK_JE_FRAGE / 60));
    info.innerHTML = '<b>' + fragen + ' ' + (fragen === 1 ? 'Frage' : 'Fragen') + '</b> · etwa ' + min + ' ' + (min === 1 ? 'Minute' : 'Minuten');
  }

  const einteilung = gruppenVon(SD);
  const gruppen = jahrGruppen(einteilung, decks).filter(g => g.decks.length);
  for (const g of gruppen) {
    if (decks.length > 1) {
      const kopf = document.createElement('div');
      kopf.className = 'p-ptw-gruppe';
      kopf.innerHTML = '<div class="p-kicker">' + (g.jahr != null ? window.escHtml(gruppenName(einteilung, g.jahr)) : 'Deine Sammlungen') + '</div>';
      const alle = document.createElement('button');
      alle.type = 'button';
      alle.className = 'p-chip p-ptw-alle';
      alle._ids = g.decks.map(d => d.id);
      alle.addEventListener('click', () => {
        const an = alle._ids.every(id => selected.has(id));
        alle._ids.forEach(id => (an ? selected.delete(id) : selected.add(id)));
        refresh();
      });
      kopf.appendChild(alle);
      list.appendChild(kopf);
    }
    [...g.decks].sort((a, b) => b.fertig - a.fertig).forEach(d => {
      const row = document.createElement('button');
      row.type = 'button';
      row._deckId = d.id;
      row.className = 'p-ptw-zeile';
      row.innerHTML =
        '<span class="p-ptw-haken">' + iconHTML('checkLight', 14) + '</span>'
        + '<span class="p-wachs"><span class="p-ptw-name">' + window.escHtml(d.name) + '</span>'
        + '<span class="p-ptw-sub">' + iconHTML('pencil', 14) + d.n + (d.n === 1 ? ' Wort' : ' Wörter') + '</span></span>'
        + '<span class="p-ptw-pct">' + d.pct + '%</span>';
      row.addEventListener('click', () => {
        if (selected.has(d.id)) selected.delete(d.id); else selected.add(d.id);
        refresh();
      });
      list.appendChild(row);
    });
  }
  card.appendChild(list);
  card.appendChild(info);

  const btnRow = document.createElement('div');
  btnRow.className = 'p-ptw-knoepfe';
  const cancel = document.createElement('button');
  cancel.className = 'p-ptw-knopf';
  cancel.textContent = 'Abbrechen';
  cancel.addEventListener('click', () => overlay.remove());
  startBtn.addEventListener('click', async () => {
    if (!selected.size) return;
    const p = pauseLesen();
    if (p && !await window.esConfirm({ icon: '⚠️', title: 'Neuen Test starten?', ok: 'Neu starten', cancel: 'Abbrechen',
      body: 'Du hast noch einen angefangenen Test: „' + (_testName(p) || 'Probetest') + '“, ' + _pauseText(p) + ' Fragen. Der neue ersetzt ihn.' })) return;
    overlay.remove();
    startProbetest(decks.map(d => d.id).filter(id => selected.has(id)));
  });
  btnRow.appendChild(cancel);
  btnRow.appendChild(startBtn);
  card.appendChild(btnRow);
  overlay.appendChild(card);
  (document.body || document.documentElement).appendChild(overlay);
  refresh();
}

// Erstinitialisierung des Befüllen-Systems: fehlt uvFills (kein Array), wird es
// leer angelegt — es wird NICHTS mehr gelöscht. Der frühere Einmal-Migrations-
// Reset (Juni 26) ist abgeschlossen und war als stehender Stolperdraht
// gefährlich: ein Profil, das ohne uv_fills aus der Cloud kam, verlor beim
// ersten UV-Open den GESAMTEN Verb-Fortschritt lokal + in der Cloud.
function _uvEnsureInit() {
  if (!window.SD || Array.isArray(window.SD.uvFills)) return;
  window.SD.uvFills = [];
  persist(window.SD);
  if (window.currentUser) { markDirty('profile'); commitDirty(); }
}

// Ein Sternbild mit den gewählten Wörtern befüllen + speichern/syncen.
// Neuer Eintrag = {ens:[…], obj:'helm'} (Objekt-Wahl); alte Einträge (reine
// Arrays) bleiben gültig und behalten ihre Legacy-Waffen.
function _uvFill(ens, obj) {
  if (!window.SD || !Array.isArray(ens) || ens.length !== CONSTELLATION_SIZE) return;
  if (!Array.isArray(window.SD.uvFills)) window.SD.uvFills = [];
  window.SD.uvFills.push(neuerFill(ens, obj));   // Formen ×3: 2./3. Nutzung eines Verbs bekommt ihre Nummer
  persist(window.SD);
  if (window.currentUser) { markDirty('profile'); commitDirty(); }
  renderStudentUV();
}

// Debug-Helfer (nur Konsole, kein UI): legt n zufällige, KOMPLETT fertige
// Schmiede-Aufträge an (alle 5 Teile × Stahl/Gold gemeistert = „verzaubert")
// und synct Profil + Stats in die Cloud. Aufruf in DevTools: uvTestForge(4)
// Optional gezielt ein Objekt zuerst: uvTestForge(1, 'gefaehrte')
export function uvTestForge(n = 4, want) {
  const SD = window.SD;
  if (!SD) return [];
  if (!Array.isArray(SD.uvFills)) SD.uvFills = [];
  const used = new Set(usedForgeObjects());
  const free = FORGE_OBJECTS.map((o) => o.type).filter((t) => !used.has(t))
    .sort(() => Math.random() - 0.5);
  if (want && free.includes(want)) free.unshift(...free.splice(free.indexOf(want), 1));
  const objs = free.slice(0, n);
  const gps = SD.globalPresetStats = SD.globalPresetStats || {};
  const ws = gps.wordStats = gps.wordStats || {};
  const done = [];
  for (const obj of objs) {
    const ten = uvAvailableVerbs().slice(0, CONSTELLATION_SIZE);
    if (ten.length < CONSTELLATION_SIZE) break;
    SD.uvFills.push(neuerFill(ten.map((v) => v.en), obj));
    const station = getConstellations()[SD.uvFills.length - 1].verbs;   // mit Nutzungs-Nummer
    for (const v of station) for (const w of ['past', 'pp']) for (let i = 0; i < SLOTS_PER_FORM; i++) {
      ws[statKeyFor(v.de, v.en, slotSuffix(v, `_${w}_s${i}`), IRREGULAR_PRESET_ID)] = { asked: 5, correct: 5, wrong: 0, recent: '11111' };
    }
    done.push(obj);
  }
  persist(SD);
  if (window.currentUser) { markDirty('profile'); markDirty('global_preset'); commitDirty(); }
  renderStudentUV();
  console.log('[uvTestForge] fertig geschmiedet:', done.join(', ') || 'nichts (keine freien Objekte/Verben)');
  return done;
}

// Debug-Helfer (nur Konsole, kein UI): legt n Aufträge mit ZUFÄLLIGEM Teil-
// fortschritt an — je Form (Stahl/Gold) 0–4 fertige Schritte plus ein
// angefangener Schritt mit gemischten Verb-Ständen. Zum Testen der %-Anzeigen
// (Fortschritt-/Freund-Seite, Schmiede). Aufruf in DevTools: uvTestForgeRandom(3)
export function uvTestForgeRandom(n = 3) {
  const SD = window.SD;
  if (!SD) return [];
  if (!Array.isArray(SD.uvFills)) SD.uvFills = [];
  const used = new Set(usedForgeObjects());
  const free = FORGE_OBJECTS.map((o) => o.type).filter((t) => !used.has(t))
    .sort(() => Math.random() - 0.5);
  const objs = free.slice(0, n);
  const gps = SD.globalPresetStats = SD.globalPresetStats || {};
  const ws = gps.wordStats = gps.wordStats || {};
  const done = [];
  for (const obj of objs) {
    const ten = uvAvailableVerbs().slice(0, CONSTELLATION_SIZE);
    if (ten.length < CONSTELLATION_SIZE) break;
    SD.uvFills.push(neuerFill(ten.map((v) => v.en), obj));
    const station = getConstellations()[SD.uvFills.length - 1].verbs;   // mit Nutzungs-Nummer
    for (const w of ['past', 'pp']) {
      const fertig = Math.floor(Math.random() * SLOTS_PER_FORM);   // 0..4 fertige Schritte
      for (let i = 0; i < fertig; i++) for (const v of station) {
        ws[statKeyFor(v.de, v.en, slotSuffix(v, `_${w}_s${i}`), IRREGULAR_PRESET_ID)] = { asked: 5, correct: 5, wrong: 0, recent: '11111' };
      }
      // Der angefangene Schritt: je Verb zufällig ungeübt / angefangen / gemeistert
      // (Schritte dahinter bleiben leer — passt zur gestaffelten Freischaltung).
      for (const v of station) {
        const r = Math.random();
        if (r < 0.35) continue;
        const s = r < 0.75
          ? { asked: 2, correct: 1, wrong: 1, recent: '01' }
          : { asked: 4, correct: 4, wrong: 0, recent: '1111' };
        ws[statKeyFor(v.de, v.en, slotSuffix(v, `_${w}_s${fertig}`), IRREGULAR_PRESET_ID)] = s;
      }
    }
    done.push(obj);
  }
  persist(SD);
  if (window.currentUser) { markDirty('profile'); markDirty('global_preset'); commitDirty(); }
  renderStudentUV();
  console.log('[uvTestForgeRandom] Aufträge mit Teilfortschritt:', done.join(', ') || 'nichts (keine freien Objekte/Verben)');
  return done;
}

// Popup „Wörter befüllen" (5.12) für ein Objekt aus dem Raster „Noch nicht
// begonnen" (F-08): genau 10 Wörter wählen; „← Objekt" führt zurück zum Raster.
export function uvOpenFill(objType) {
  const avail = uvAvailableVerbs();
  if (avail.length < CONSTELLATION_SIZE) return;
  if (!objType || usedForgeObjects().includes(objType)) return;
  const N = CONSTELLATION_SIZE;
  const overlay = document.createElement('div');
  overlay.className = 'uv-fill-overlay';
  overlay.dataset.zurueck = '.uv-fill-cancel';   // T2: Zurück = Abbrechen
  document.body.appendChild(overlay);
  const close = () => overlay.remove();
  overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });
  const chosenObj = objType;
  const sel = new Set();
  // Formen ×3 (Nutzer 16.12.2026): jedes Verb einmal gelistet, drei abgerundete Kästchen
  // zeigen, in wie vielen Stationen es schon steckt; bei 3 von 3 nicht mehr wählbar.
  const belegt = verbNutzungen();
  const nutz = (en) => (belegt.get(en) || []).length;
  const voll = IRREGULAR_VERBS.filter((v) => nutz(v.en) >= VERB_MAX_NUTZUNG);
  const kaestchen = (k) => `<span class="uv-fill-nutz" aria-label="schon in ${k} von ${VERB_MAX_NUTZUNG} Stationen">`
    + Array.from({ length: VERB_MAX_NUTZUNG }, (_, i) => `<i class="${i < k ? 'is-voll' : i === k ? 'is-neu' : ''}"></i>`).join('') + '</span>';

  function showWordStep() {
    const ob = FORGE_OBJECTS.find((o) => o.type === chosenObj);
    // Kopf nach 5.12: Werkstück unbegonnen (erstes Teil glüht) in der Goldkachel.
    const werk = ob ? `<span class="uv-befuellen-kachel"><span class="fw-werk" data-werk="${ob.type}:pp:0:1">${forgeTag(ob.type, 'pp', 0, _forgeBild, 1)}</span></span>` : '';
    overlay.innerHTML = `<div class="uv-fill-card">
      <div class="uv-fill-head">
        <div class="uv-befuellen-kopf">${werk}
          <div><div class="uv-fill-title">${ob ? ob.name : 'Auftrag'} befüllen</div>
          <div class="uv-fill-hint">Wähle genau ${N} Wörter, die du üben willst</div></div>
        </div>
        <div class="tp-kicker-zeile"><div class="tp-kicker">Verben</div><span class="uv-fill-count"><span id="uv-fill-n">${sel.size}</span>/${N}</span></div>
      </div>
      <div class="uv-fill-list">
        ${avail.map((v) => `<label class="uv-fill-row${sel.has(v.en) ? ' sel' : ''}" data-en="${window.escHtml(v.en)}">
          <input type="checkbox" class="uv-fill-cb"${sel.has(v.en) ? ' checked' : ''}/>
          <span class="uv-fill-haken">${iconHTML('checkLight', 14)}</span>
          <span class="uv-fill-de">${window.escHtml(v.de)}</span>
          <span class="uv-fill-en">${window.escHtml(v.en)}</span>
          ${kaestchen(nutz(v.en))}
          <span class="uv-fill-cefr" data-stufe="${cefrOf(v)}">${cefrOf(v)}</span>
        </label>`).join('')}
        ${voll.map((v) => `<label class="uv-fill-row is-aus" data-en="${window.escHtml(v.en)}">
          <input type="checkbox" class="uv-fill-cb" disabled/>
          <span class="uv-fill-haken">${iconHTML('checkLight', 14)}</span>
          <span class="uv-fill-de">${window.escHtml(v.de)}</span>
          <span class="uv-fill-en">${window.escHtml(v.en)}</span>
          ${kaestchen(VERB_MAX_NUTZUNG)}
          <span class="uv-fill-cefr" data-stufe="${cefrOf(v)}">${cefrOf(v)}</span>
        </label>`).join('')}
      </div>
      <div class="uv-fill-foot">
        <button class="uv-fill-cancel" id="uv-fill-back">← Objekt</button>
        <button class="uv-fill-ok" id="uv-fill-ok"${sel.size === N ? '' : ' disabled'}>Fertig</button>
      </div>
    </div>`;
    const nEl = overlay.querySelector('#uv-fill-n');
    const okBtn = overlay.querySelector('#uv-fill-ok');
    startForgeAnim();   // glühendes Teil in der Kachel (4 fps)
    overlay.querySelector('#uv-fill-back').addEventListener('click', close);
    overlay.querySelectorAll('.uv-fill-row:not(.is-aus)').forEach((row) => {
      const cb = row.querySelector('.uv-fill-cb');
      const en = row.getAttribute('data-en');
      cb.addEventListener('change', () => {
        if (cb.checked && sel.size >= N) { cb.checked = false; return; }   // max N
        if (cb.checked) { sel.add(en); row.classList.add('sel'); }
        else { sel.delete(en); row.classList.remove('sel'); }
        nEl.textContent = String(sel.size);
        okBtn.disabled = sel.size !== N;
      });
    });
    okBtn.addEventListener('click', () => {
      if (sel.size !== N) return;
      close();
      _uvFill([...sel], chosenObj);
    });
  }

  showWordStep();
}

// Werkstueck mit Teile-Zustaenden aus pixel-world-fine.js. Die fertigen Teile
// sind immer die ersten — die Schmiede schaltet der Reihe nach frei —, deshalb
// reicht ihre ANZAHL: partStates() setzt daraus 'bb' + glühendes Teil + 'ggg'.
// Kein opacity, kein grayscale (Handoff-Regel 6): der graue Zustand steckt in
// den Daten, das Glühen in vier Bildern mit 4 fps (_forgeTick).
function _forgeWeaponSvg(type, steps, nextI, which) {
  const fertig = steps.filter((s) => s && s.lit).length;
  return `<span class="fw-werk" data-werk="${type}:${which}:${fertig}">`
    + forgeTag(type, which, fertig, _forgeBild) + '</span>';
}

// Gemeinsamer 4-fps-Takt fuer alle gluehenden Werkstuecke auf dem Schirm.
let _forgeBild = 0, _forgeTimer = null;
const _forgeTpl = document.createElement('template');
function _forgeTick() {
  let werke = document.querySelectorAll('.fw-werk[data-werk]');
  if (!werke.length) { clearInterval(_forgeTimer); _forgeTimer = null; return; }
  // Nur bewegen, was gerade zu sehen ist: Beim ersten Öffnen rechnete der Takt sonst alle
  // Stationen samt der Rückseiten auf einmal (am Handy über eine Sekunde Stillstand).
  werke = [...werke].filter((el) => {
    const r = el.getBoundingClientRect();
    return r.width && r.bottom > -60 && r.top < window.innerHeight + 60 && r.right > -20 && r.left < window.innerWidth + 20;
  });
  // 16 Bilder: das Glühen nutzt davon je 4 (bild % 4), der Glanz fertiger Werkstücke 4 von 16 (world.js).
  _forgeBild = (_forgeBild + 1) % (PART_ANIM.frames * 4);
  werke.forEach((el) => {
    // Optional ein vierter Wert: Maßstab (Befüllen-Kachel 5.12 zeigt 1×).
    const [type, which, fertig, scale] = el.dataset.werk.split(':');
    const html = forgeTag(type, which, +fertig, _forgeBild, scale ? +scale : null);
    if (el._bild === html) return;
    el._bild = html;
    // Nur das Bild tauschen, das <img> bleibt: neu eingesetzt war das Element
    // unter dem Finger beim Loslassen oft schon weg — der Tipp startete nichts.
    _forgeTpl.innerHTML = html;
    const neu = _forgeTpl.content.firstElementChild, alt = el.firstElementChild;
    if (alt && neu && alt.tagName === 'IMG' && neu.tagName === 'IMG') {
      for (const a of ['src', 'width', 'height']) alt.setAttribute(a, neu.getAttribute(a));
    } else el.innerHTML = html;
  });
}
export function startForgeAnim() {
  if (_forgeTimer) return;
  _forgeTimer = setInterval(_forgeTick, 1000 / PART_ANIM.fps);
}

// Die Schmiede als Amboss und Inventar (15.12.2026, Nutzer wählt aus drei Entwürfen
// „C Amboss + Inventar“: „Bei Formen … schöner darstellen … nimmt auch sehr viel Platz
// ein … man muss ja sehen, bei welchem Step man ist“). Oben der Amboss mit der gewählten
// Station (seit 16.12.2026 nur Gold: ein Teil, 5 Schritte, Simple Past und Past Participle
// gemischt) mit Esse, dem Weg der 5 Teile, der Tafel des aktuellen Teils und „Teil n
// schmieden“. Darunter alle Stationen als Fächer, auch die noch nicht begonnenen; ein Fach
// antippen legt es auf den Amboss. Das Werkstück antippen startet wie bisher eine
// gemischte Runde (startConstellationForm, LU-18: der Knopf darunter tut dasselbe).
let _ambossWahl = null;   // 'st:<idx>' oder 'frei:<type>'
let _ambossVonHand = false;   // selbst gewählt: bleibt, solange die App offen ist; sonst sucht die App jedes Mal neu
const DISZ_ICON = { erkennen: 'target', schmieden: 'hammer', verzaubern: 'wand' };

// Stand einer Station (nur Gold, 16.12.2026): 5 Teile, das nächste und % des aktuellen
// Teils (= Anteil der schon sitzenden Verben dieses Schritts, F-93).
function _stand(m) {
  const ob = forgeObject(m.c.idx, 'pp');
  const steps = m.stars;
  const litN = steps.filter((s) => s.lit).length;
  const done = steps.length > 0 && litN === steps.length;
  const open = steps.some((s) => s.unlocked || s.lit);
  const nextI = steps.findIndex((s) => s.unlocked && !s.lit);
  let pct = done ? 100 : 0;
  if (!done && nextI >= 0) {
    const p = steps[nextI].prog;
    pct = p && p.total ? Math.min(100, Math.round((p.score / p.total) * 100)) : 0;
  }
  return { ob, steps, litN, done, open, nextI, state: done ? 'done' : (open ? 'active' : 'locked'), pct };
}

// Wortliste einer Station (aufklappbar, Nutzer 16.12.2026: „schöner … damit man weiß,
// welche Wörter überhaupt geübt werden“): eine Tabelle mit Kopfzeile Grundform · Simple
// Past · Past Participle, je Verb darüber klein das deutsche Wort. Ohne Zahlen dahinter.
function _forgeWords(m) {
  const e = window.escHtml;
  const zeilen = constellationWords(m.c).map((w) => `<div class="fw-zeile"><div class="fw-de">${e(w.de)}</div>`
    + `<div class="fw-drei"><b>${e(w.en)}</b><span>${e(w.past)}</span><span>${e(w.pp)}</span></div></div>`).join('');
  return `<details class="forge-words"><summary>${iconHTML('book', 14)}Wörter anzeigen</summary>`
    + `<div class="fw-tabelle"><div class="fw-drei fw-kopfzeile"><span>Grundform</span><span>Simple Past</span><span>Past Participle</span></div>${zeilen}</div></details>`;
}

// Die 5 Teile als Weg (nur Gold, 16.12.2026): fertige golden mit Haken, das nächste glüht
// in der Farbe der Esse, offene gestrichelt — je mit dem Zeichen seiner Übung.
function _teileWeg(st) {
  const steine = Array.from({ length: SLOTS_PER_FORM }, (_, i) => {
    const s = st?.steps[i];
    const z = !s ? 'zu' : s.lit ? 'fertig' : i === st.nextI ? 'jetzt' : 'zu';
    const name = s ? (FORGE_DISC[s.discipline]?.name || s.discipline) : '';
    const was = z === 'fertig' ? ', fertig' : z === 'jetzt' ? ', jetzt dran' : '';
    const bild = !s ? '' : iconHTML(z === 'fertig' ? 'check' : (DISZ_ICON[s.discipline] || 'hammer'), 28);
    return `<span class="am-stein is-${z}" role="img" aria-label="Teil ${i + 1}${name ? ' · ' + name : ''}${was}"><i class="am-stein-nr">${i + 1}</i>${bild}</span>`;
  }).join('');
  return `<div class="am-weg">${steine}</div>`;
}

// Tafel des aktuellen Teils: Übung, % und Balken (Nutzer 16.12.2026: Verben und Text
// raus, „nur diese Progress Bar“ — die Wörter stehen unter „Wörter anzeigen“).
function _schrittTafel(m, st) {
  if (st.done) {
    return `<div class="am-tafel is-fertig"><div class="am-tafel-kopf">${iconHTML('crown', 14)}<span>Fertig geschmiedet</span></div>`
      + `<div class="am-tafel-text">Liegt im Profil unter Ausrüstung. Antippen übt ein Teil noch einmal.</div></div>`;
  }
  if (st.nextI < 0) return '';
  const s = st.steps[st.nextI], fs = FORGE_DISC[s.discipline] || { name: s.discipline };
  return `<div class="am-tafel">
      <div class="am-tafel-kopf">${iconHTML(DISZ_ICON[s.discipline] || 'hammer', 14)}<span>Teil ${st.nextI + 1} · ${fs.name}</span><span class="p-wachs"></span><b>${st.pct} %</b></div>
      <div class="fw-bar"><div class="fw-bar-fill pp" style="width:${st.pct}%"></div></div>
    </div>`;
}

// Amboss mit einer begonnenen Station.
function _ambossStation(m) {
  const idx = m.c.idx, st = _stand(m);
  const tap = st.open ? ` data-forge="${idx}"` : '';
  return `<div class="am-karte${st.done ? ' is-fertig' : ''}">
    <div class="am-kopf">
      <div class="p-wachs"><div class="am-kicker">${_artVon(st.ob)} · ${st.litN} von ${SLOTS_PER_FORM} Teilen</div>
        <div class="am-name">${window.escHtml(objektName(st.ob.type, 'pp'))}</div></div>
      ${st.done ? FERTIG_SIEGEL : ''}
      <button type="button" class="forge-waffe-info" onclick="uvWaffenInfo(${idx})" aria-label="Info zur Waffe">i</button>
    </div>
    <div class="forge-weapon am-bild am-esse ${st.state}"${tap}>${_forgeWeaponSvg(st.ob.type, st.steps, st.nextI, 'pp')}</div>
    ${_teileWeg(st)}
    ${_schrittTafel(m, st)}
    ${st.open && st.nextI >= 0 ? `<button type="button" class="forge-objekt-los fw-los am-los" data-forge="${idx}">${iconHTML('hammer', 14)}Teil ${st.nextI + 1} schmieden</button>` : ''}
    ${_forgeWords(m)}
  </div>`;
}

// Amboss mit einem noch nicht begonnenen Objekt (vorher Raster „Noch nicht begonnen“, 5.1,
// F-08): das Werkstück grau, der Vorteil, „i“ (5.2) und „Wörter befüllen“ (öffnet 5.12).
function _ambossFrei(o) {
  return `<div class="am-karte">
    <div class="am-kopf">
      <div class="p-wachs"><div class="am-kicker">${_artVon(o)} · Noch nicht begonnen</div>
        <div class="am-name">${window.escHtml(o.name)}</div></div>
      <button type="button" class="forge-waffe-info" onclick="uvWaffenInfo(null,'${o.type}')" aria-label="Info">i</button>
    </div>
    <div class="forge-weapon am-bild locked">${forgeGrauTag(o.type, forgeScale())}</div>
    ${_teileWeg(null)}
    <div class="am-vorteil">${window.escHtml(ohneEmoji(objectPerkText(o)))}</div>
    <button type="button" class="forge-objekt-los fw-los am-los" onclick="uvOpenFill('${o.type}')">${iconHTML('pencil', 14)}Wörter befüllen</button>
  </div>`;
}

// Stationen (neueste zuerst, wie bisher) und noch freie Objekte — Letztere nur, solange
// genug freie Verben für einen ganzen Auftrag da sind.
function _schmiedeListen() {
  const stationen = uvMap().reverse();
  const used = new Set(usedForgeObjects());
  const frei = uvAvailableVerbs().length >= CONSTELLATION_SIZE ? FORGE_OBJECTS.filter((o) => !used.has(o.type)) : [];
  return { stationen, frei };
}
// Was auf dem Amboss liegt: das selbst gewählte Fach, sonst die erste unfertige Station.
function _ambossHTML({ stationen, frei }) {
  const st = (w) => stationen.find((m) => 'st:' + m.c.idx === w), fr = (w) => frei.find((o) => 'frei:' + o.type === w);
  if (!_ambossVonHand || (!st(_ambossWahl) && !fr(_ambossWahl))) {
    _ambossVonHand = false;
    const m = stationen.find((x) => !x.complete) || stationen[0];
    _ambossWahl = m ? 'st:' + m.c.idx : frei[0] ? 'frei:' + frei[0].type : null;
  }
  const m = st(_ambossWahl), o = fr(_ambossWahl);
  return m ? _ambossStation(m) : o ? _ambossFrei(o) : '';
}

// Das Inventar: ein Fach je Station, gold mit Krone, wenn fertig; die noch nicht
// begonnenen gestrichelt mit Plus und Namen. Formen ×3 (Nutzer 16.12.2026): nach
// Regionen sortiert — je Region erst die begonnenen (neueste zuerst), dann die freien.
// Lange Namen dürfen an der Wortfuge umbrechen („Umhang-rüstung“), nicht mitten im Wort.
const _trenn = (name) => String(name).replace(/^(.{3,}?)(rüstung|handschuhe|armbänder|panzer|stiefel|schienen|kette|herz|ring|beutel|amulett|scheibe|hammer|kolben|helm|hemd|rock|reif|schild|stab)$/, '$1\u00AD$2');
// Art im Kopf der Fenster: Grundteile wie bisher (Helm, Rüstung …), neue Teile nach ihrer Region.
const _GRUNDTEILE = new Set(['helm', 'ruestung', 'handschuhe', 'stiefel', 'talisman', 'ring', 'gefaehrte']);
const _REGION_WORT = { head: 'Kopf', body: 'Körper', arms: 'Hände', legs: 'Füße', ring: 'Ring', talisman: 'Talisman', companion: 'Gefährte' };
const _artVon = (ob) => ob.slot === 'weapon' ? 'Waffe'
  : _GRUNDTEILE.has(ob.type) ? (SLOTS[ob.slot === 'ring' ? 'ring1' : ob.slot]?.name || ob.name) : (_REGION_WORT[ob.slot] || ob.name);
const _REGIONEN = [
  { name: 'Waffen', slots: ['weapon'] }, { name: 'Kopf', slots: ['head'] }, { name: 'Körper', slots: ['body'] },
  { name: 'Hände', slots: ['arms'] }, { name: 'Füße', slots: ['legs'] },
  { name: 'Schmuck', slots: ['ring', 'talisman'] }, { name: 'Gefährte', slots: ['companion'] },
];
function _inventarHTML({ stationen, frei }) {
  const fach = (wahl, cls, label, inhalt) => `<button type="button" class="am-fach${cls}${wahl === _ambossWahl ? ' is-an' : ''}" data-wahl="${wahl}"`
    + ` aria-pressed="${wahl === _ambossWahl}" aria-label="${label}">${inhalt}</button>`;
  const stFach = (m) => {
    const g = _stand(m), n = g.litN;
    return fach('st:' + m.c.idx, m.complete ? ' is-fertig' : '', `${window.escHtml(objektName(g.ob.type, 'pp'))}, ${n} von ${SLOTS_PER_FORM} Teilen`,
      (m.complete ? `<span class="am-ecke">${iconHTML('crown', 14)}</span>` : '')
      + `<span class="am-fach-bild"><span class="fw-werk" data-werk="${g.ob.type}:pp:${n}:1">${forgeTag(g.ob.type, 'pp', n, _forgeBild, 1)}</span></span>`
      + `<span class="am-mini"><i class="am-mini--pp" style="width:${n * 20}%"></i></span>`);
  };
  const frFach = (o) => fach('frei:' + o.type, ' is-frei', `${window.escHtml(o.name)}, noch nicht begonnen`,
    `<span class="am-ecke">${iconHTML('plus', 14)}</span><span class="am-fach-bild">${forgeGrauTag(o.type, 1)}</span>`
    + `<span class="am-fach-name">${_trenn(window.escHtml(o.name))}</span>`);
  const slotVon = (m) => forgeObject(m.c.idx, 'pp')?.slot || 'weapon';
  return _REGIONEN.map((r) => {
    const st = r.slots.flatMap((s) => stationen.filter((m) => slotVon(m) === s)).map(stFach).join('');
    const fr = r.slots.flatMap((s) => frei.filter((o) => o.slot === s)).map(frFach).join('');
    if (!st && !fr) return '';
    return `<div class="forge-raster-kopf"><span>${r.name}</span><span class="forge-raster-linie"></span></div><div class="am-inv">${st}${fr}</div>`;
  }).join('');
}

// Ein Fenster für jedes Teil (Nutzer 16.12.2026: „das gleiche Pop-up-Fenster, wo man die
// Figur sieht, das immer die gleiche Höhe hat“): oben Bild, Fach und Name, darunter die Figur
// mit dem Teil, seine Wirkung und was es an deinen Werten ändert. Drei Arten:
//  'vorschau' – noch nicht begonnen, unten antippen: Abbrechen / Starten (legt es auf den Amboss)
//  'info'     – „i“ am Amboss: Teile-Stand, Verstanden
//  'fertig'   – letztes Teil geschmiedet: Glückwunsch, das Teil ist schon angelegt, Super!
// Die Karte ist immer gleich hoch; die Bühne mit der Figur nimmt den Platz, der übrig ist.
function _teilFenster(type, { art = 'vorschau', fertig = 0, werte = null, imInventar = false } = {}) {
  const ob = FORGE_OBJECTS.find((o) => o.type === type);
  if (!ob) return Promise.resolve(false);
  const which = 'pp', e = window.escHtml;
  const zeilen = objectInfoRows(type, which, SLOTS_PER_FORM).filter((z) => z.px !== 'coin' && !z.label.startsWith('Ohne Waffe'))
    .map((z) => `<div class="p-wi-zeile">${bonusBild(z)}<span class="p-wi-label">${z.label}</span><span class="p-wachs"></span>`
      + `<span class="p-wi-wert"><span>${e(z.wert)}</span></span></div>`).join('');
  const w = werte || teilWerte(type);
  const kicker = art === 'fertig' ? 'Fertig geschmiedet!' : art === 'vorschau' ? 'Noch nicht begonnen' : 'Gold';
  const teile = Array.from({ length: SLOTS_PER_FORM }, (_, i) => `<span${i < fertig ? ' class="is-pp"' : ''}></span>`).join('');
  // Zubehör ohne Gefährten (18.12.2026): nicht angelegt, liegt im Inventar.
  const stand = art === 'fertig' && imInventar
    ? `<div class="p-tf-angelegt is-inventar">${iconHTML('paw', 14)}Im Inventar</div>`
    : art === 'fertig'
    ? `<div class="p-tf-angelegt">${iconHTML('check', 14)}Automatisch angelegt</div>`
    : art === 'info'
      ? `<div class="p-wi-teile">${teile}</div><div class="p-wi-stand">${fertig} von ${SLOTS_PER_FORM} Teilen geschmiedet</div>`
      : `<div class="p-wi-stand">${SLOTS_PER_FORM} Teile · Simple Past und Past Participle gemischt</div>`;
  const knoepfe = art === 'vorschau'
    ? `<button type="button" class="p-dlg-btn p-dlg-btn--ab" data-tf="zu">Abbrechen</button>
       <button type="button" class="p-dlg-btn p-dlg-btn--ok" data-tf="los">${iconHTML('hammer', 14)}Starten</button>`
    : `<button type="button" class="p-dlg-btn p-dlg-btn--ok" data-tf="zu">${art === 'fertig' ? 'Super!' : 'Verstanden'}</button>`;
  // Glückwunsch: Funkel-Sterne um die Figur (wie am Rundenende, Takt aus ui-anim).
  const funkeln = art !== 'fertig' ? '' : [['10%', '14%', 0, 21], ['82%', '10%', 6, 21], ['16%', '68%', 11, 14], ['86%', '60%', 3, 14]]
    .map(([l, t, d, g]) => `<canvas data-ui="sparkle" data-d="${d}" width="7" height="7" class="p-tf-funkeln" style="left:${l};top:${t};width:${g}px;height:${g}px"></canvas>`).join('');
  const buehne = (scale) => stageHTMLFor(window.SD, imInventar ? equippedGearMap() : vorschauGearMap(type, which), scale) + funkeln;
  const ov = document.createElement('div');
  ov.className = 'p-dlg-grund p-wi-grund';
  ov.innerHTML = `<div class="p-dlg-karte p-wi-karte p-tv-karte p-tf-karte${art === 'fertig' ? ' is-fertig' : ''}" role="dialog" aria-label="${e(objektName(type, which))}">
      <div class="p-wi-kopf">
        <span class="p-wi-bild">${itemTag(type, which, 2)}</span>
        <div class="p-wi-text">
          <div class="p-wi-kicker">${_artVon(ob)} · ${kicker}</div>
          <div class="p-wi-name">${e(objektName(type, which))}</div>
          ${stand}
        </div>
      </div>
      <div class="p-tv-figur p-tf-buehne">${buehne(2)}</div>
      <div class="p-wi-zeilen">${zeilen}</div>
      ${imInventar ? `<div class="p-tv-gleich">${GEFAEHRTE_FEHLT}, dann kannst du es ihm anlegen.</div>`
        : `<div class="p-tv-kopf">${art === 'fertig' ? 'Gegenüber vorher' : w.kopf}</div>
      ${w.html || '<div class="p-tv-gleich">Deine Werte bleiben gleich.</div>'}`}
      <div class="p-dlg-knoepfe">${knoepfe}</div>
    </div>`;
  paintIcons(ov);
  paintStages(ov);
  document.body.appendChild(ov);
  // Kleines Handy: passt die Figur in 2× nicht mehr auf die Bühne, steht sie in 1× da
  // (ganzzahlig, nie abgeschnitten).
  const bu = ov.querySelector('.p-tf-buehne');
  if (bu && bu.clientHeight < bu.scrollHeight - 2) {
    bu.innerHTML = buehne(1);
    paintStages(bu);
  }
  return new Promise((fertigt) => {
    ov.addEventListener('click', (ev) => {
      const los = ev.target.closest('[data-tf="los"]');
      if (ev.target === ov || ev.target.closest('[data-tf="zu"]') || los) { ov.remove(); fertigt(!!los); }
    });
  });
}

// Ein noch nicht begonnenes Teil unten antippen: erst das Fenster, „Starten“ legt es oben auf den Amboss.
function _teilVorschau(type) {
  _teilFenster(type, { art: 'vorschau' }).then((los) => {
    if (!los) return;
    _ambossWahl = 'frei:' + type;
    _ambossVonHand = true;
    _ambossZeichnen(true);
  });
}

// Letztes Teil einer Station geschmiedet (game.js am Rundenende): anlegen, dann Glückwunsch.
export function uvTeilFertig(idx) {
  const an = teilAnlegen(idx);
  if (!an) return Promise.resolve(false);
  return _teilFenster(an.type, { art: 'fertig', fertig: SLOTS_PER_FORM, werte: { html: an.html }, imInventar: !!an.imInventar });
}

// Amboss neu zeichnen (Fach oder Form gewählt), ohne die ganze Schmiede neu zu bauen.
function _ambossZeichnen(zeigen) {
  const el = document.getElementById('am-amboss');
  if (!el) return;
  el.innerHTML = _ambossHTML(_schmiedeListen());
  paintIcons(el);
  document.querySelectorAll('#student-uv .am-fach').forEach((b) => {
    const an = b.dataset.wahl === _ambossWahl;
    b.classList.toggle('is-an', an);
    b.setAttribute('aria-pressed', an);
  });
  if (zeigen) el.scrollIntoView({ block: 'nearest', behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
}
function _schmiedeBinden(host) {
  if (host._amGebunden) return;   // einmal je Element, innerHTML wechselt
  host._amGebunden = true;
  host.addEventListener('click', (e) => {
    const f = e.target.closest('#am-amboss [data-forge]');
    if (f) { window.startConstellationForm(Number(f.dataset.forge)); return; }
    const fach = e.target.closest('.am-fach[data-wahl]');
    if (fach && fach.dataset.wahl.startsWith('frei:')) { _teilVorschau(fach.dataset.wahl.slice(5)); return; }   // Formen ×3: erst das Fenster
    if (fach && fach.dataset.wahl !== _ambossWahl) { _ambossWahl = fach.dataset.wahl; _ambossVonHand = true; _ambossZeichnen(true); }
  });
}

function renderStudentUV() {
  const host = document.getElementById('student-uv');
  if (!host) return;
  _uvEnsureInit();                       // beim ersten Mal: UV-Reset + leer starten
  const listen = _schmiedeListen();
  const L = uvLernstand();
  // Gezählt wird gegen das Maximum (F-62): jedes Objekt ist eine Station, je
  // Station 2 × 5 Schritte. Alt-Stände mit mehr Aufträgen zählen voll mit.
  const maxSt = Math.max(FORGE_OBJECTS.length, L.total);
  // Noch frei (Formen ×3): Plätze für Verben, die es noch gibt — jedes Verb bis zu 3-mal,
  // höchstens so viele, wie in die noch freien Stationen passen.
  let vergeben = 0;
  for (const k of verbNutzungen().values()) vergeben += k.length;
  const remaining = Math.max(0, Math.min(IRREGULAR_VERBS.length * VERB_MAX_NUTZUNG - vergeben, (maxSt - L.total) * CONSTELLATION_SIZE));
  host.style.textAlign = 'center';
  host.style.padding = '0';
  // Kopf wie im Entwurf: Hammer, Name, Info-Kreis in einer Zeile; darunter die
  // drei Werte als Kacheln. Dann Amboss und Inventar.
  host.innerHTML = `<div class="forge">
    <div class="forge-top">
      <div class="forge-kopfzeile">
        ${iconHTML('hammer', 28)}
        <div class="forge-h1">Die Schmiede</div>
        <button class="forge-info" onclick="uvInfo()" aria-label="Info">i</button>
      </div>
      <div class="p-kacheln" style="grid-template-columns:repeat(3,1fr);margin:12px 0 0">
        <div class="p-wertkachel">
          <div class="p-wertkachel-zahl">${L.complete}/${maxSt}</div>
          <div class="p-wertkachel-lbl">Stationen</div>
        </div>
        <div class="p-wertkachel">
          <div class="p-wertkachel-zahl">${L.totalLit}/${maxSt * SLOTS_PER_FORM}</div>
          <div class="p-wertkachel-lbl">Schritte</div>
        </div>
        <div class="p-wertkachel p-ton-amber">
          <div class="p-wertkachel-zahl">${remaining}</div>
          <div class="p-wertkachel-lbl">Noch frei</div>
        </div>
      </div>
    </div>
    <div class="am-amboss" id="am-amboss">${_ambossHTML(listen)}</div>
    ${_inventarHTML(listen)}
  </div>`;
  _schmiedeBinden(host);
  startForgeAnim();  // 4-fps-Takt fuer das gluehende Teil der Werkstuecke
}

// Info zur Waffe (5.2, F-09), seit 16.12.2026 dasselbe Fenster wie die Vorschau: Bild, Figur,
// Wirkung, Werte und der Teile-Stand der Station (noch nicht begonnen: 0 Teile).
export function uvWaffenInfo(idx, type) {
  let ob = null, fertig = 0;
  if (idx != null) {
    ob = forgeObject(idx, 'pp');
    const r = uvLernstand().rows.find((x) => x.idx === idx);
    fertig = r ? r.lit : 0;
  } else {
    ob = FORGE_OBJECTS.find((o) => o.type === type);
  }
  if (ob) _teilFenster(ob.type, { art: 'info', fertig });
}

// Flip-Karte umdrehen (Vorderseite Sternbild ↔ Rückseite Wörter).
export function uvFlip(btn) {
  const f = btn && btn.closest('.cst-flip');
  if (f) f.classList.toggle('flipped');
}

// Info „Die Schmiede" (5.13): Vondu, vier farbige Punkte, „Verstanden".
// Punkt 4 nach der heutigen Regel (F-54, Wortlaut vom Nutzer gewählt).
export function uvInfo() {
  const punkte = [
    ['var(--p-gold-hell)', 'Jede Station schmiedet <strong>ein goldenes Teil</strong>. Jede Runde fragt beide Formen gemischt: Simple Past und Past Participle.'],
    ['var(--p-pfirsich)', 'Ein Teil hat <strong>5 Schritte</strong>. Jeder geschaffte Schritt schmiedet ein Stück davon.'],
    ['var(--p-ok)', 'Geübt wird in <strong>drei Disziplinen</strong>: Erkennen, Schmieden und Verzaubern.'],
    ['var(--p-lila)', '<strong>Verzaubern</strong> ist eines der 5 Teile und kommt nie vor dem dritten.'],
    ['var(--p-gold)', 'Jedes Verb kannst du in <strong>bis zu 3 Stationen</strong> üben, jedes Mal neu. Die Kästchen beim Befüllen zeigen, wie oft es schon dran ist.'],
  ];
  const ov = document.createElement('div');
  ov.className = 'p-dlg-grund p-si-grund';
  ov.innerHTML = `<div class="p-dlg-karte p-si-karte">
    <div class="p-si-kopf"><img src="vondu-logo.svg" alt="Vondu" width="54" height="52" data-ui="bob" data-a="1"><div class="p-si-titel">Die Schmiede</div></div>
    <div class="p-si-punkte">${punkte.map(([ton, text], i) => `<div class="p-si-punkt" style="background:${ton}">
      <span class="p-si-nr">${i + 1}</span><div class="p-si-text">${text}</div></div>`).join('')}</div>
    <button class="p-btn p-btn--primaer p-si-ok">Verstanden</button>
  </div>`;
  ov.querySelector('.p-si-ok').addEventListener('click', () => ov.remove());
  ov.addEventListener('click', (e) => { if (e.target === ov) ov.remove(); });
  document.body.appendChild(ov);
}

// ────────────────────────────────────────────────
//  MENU
// ────────────────────────────────────────────────
export function showMenu() {
  // Aufgeschobenen SW-Reload (controllerchange während Nutzung) hier ausführen —
  // sicherer Moment, nicht mitten im Spiel. Siehe pwa.js.
  if (window._pendingReload) { window._pendingReload = false; window.location.reload(); return; }
  try { releaseMicStream(); } catch (e) {}
  try { if (window.speechSynthesis) window.speechSynthesis.cancel(); } catch (e) {}
  window.isUV = false;   // UV-Runde verlassen → window.VOCAB wird gleich neu gespiegelt
  window._uvTrain = null;       // Trainingsplatz-Runde beendet (uvProgress-Routing)
  window.isProbetest = false;   // Probetest beendet → wieder normale Wertung
  hideFeedback();
  showScreen('menu-screen');
  document.getElementById('menu-player-name').textContent = window.SD.playerName;
  document.getElementById('menu-avatar')?.classList.remove('is-leer');   // Ladezustand 2.1 vorbei
  renderAvatarInto('menu-avatar', window.SD, { bust: true, scale: 2 });
  updateTalerBadge();                          // Taler sofort aus lokalem Stand
  refreshClaimedTaler().catch(() => {});       // 100%-Teilabschnitte nachzählen (retroaktiv)
  const ft = document.getElementById('menu-footer'); if (ft) ft.style.display = 'flex';
  const mode = window.SD.activeMode || 'free';
  _applyModeActiveDeck(mode);   // aktives Deck des Modus sicherstellen (nach Cloud-Load 1:1)
  // Direkt nach dem Start steht der Reiter schon (reiterVorbereiten), sonst neu zeichnen.
  renderModeContent(mode, _vorbereitet && _reiterSteht(mode, _standJetzt()));
  _vorbereitet = false;
  _vorabPlanen();               // die anderen zwei Reiter in Ruhe vorbereiten
  if (_ausSkelett) {            // nach den Platzhaltern: Inhalt kurz einblenden statt hart tauschen
    _ausSkelett = false;
    for (const id of ['probetest-section', 'decks-container']) {
      const e = document.getElementById(id);
      if (e) { e.classList.remove('p-einblenden'); void e.offsetWidth; e.classList.add('p-einblenden'); }
    }
  }
  refreshFriendBadge();         // roter Anfrage-Zähler über dem Profilkopf
  renderWochenBanner();         // LU-14: Wochenziel im Banner + Erinnerung
  if (frischGeschafftAbholen()) { try { window.esToast?.(`Wochenziel geschafft! +${WOCHE_TALER} Taler`); } catch (e) {} }
  // App-Tour (F-14): steht sie noch aus (neuer Spielstand), startet sie hier —
  // der Installier-Hinweis wartet dann bis zum nächsten Menü.
  if (window.SD.campaign?.tourSeen === false) { if (!tourLaeuft()) tourStarten('start'); }
  // Schule oder einfach so: fragt bestehende Konten einmal — erst wenn der Stand aus der
  // Cloud da ist (sonst überschriebe die Antwort die eines anderen Geräts).
  else if (isCloudConfirmed() && !schuljahrGewaehlt()) schuljahrFenster({ mitRolle: true, pflicht: true }).then(() => showMenu());
  else installHinweisEinmal();  // 9.2: einmal beim dritten Start im Browser (iPhone/iPad)
}

// LU-14 Wochenziel im Menü: seit 29.11.2026 ein Kalender-Knopf im Spielerbanner
// (statt der Leiste darunter). Das Feuer um ihn wächst mit der Woche (wochenfeuer.js);
// ein Tipp öffnet die Wochenkarte. Der Demo-Stand der Tour zeigt ihn ohne Feuer.
export function renderWochenBanner() {
  const h = document.getElementById('menu-woche-knopf');
  if (!h) return;
  const st = window.SD && !window.SD._tourDemo ? wochenStand() : null;
  h.innerHTML = wochenKnopfHTML(feuerAnteil(st), st ? wochenKnopfText(st) : 'Wochenziel');
  feuerAnmalen(h);
}

// ────────────────────────────────────────────────
//  PROFILE SCREEN
// ────────────────────────────────────────────────
export function showProfile() {
  showScreen('profile-screen');
  renderFriendsSection();       // FREUNDE-Sektion (Suche, Anfragen, Liste) füllen
  resetEquipmentSelection();    // Ausrüstung startet ohne angewählten Slot
  renderEquipmentPanel();       // AUSRÜSTUNG: Paperdoll + Inventar (WoW-artig)
  const SD = window.SD;
  // Kopf nach 8.1: Brustbild (wie im Spielerbanner) 2×, Name, Dabei seit.
  renderAvatarInto('prof-avatar', SD, { bust: true, scale: 2 });
  const pn = document.getElementById('prof-name');
  if (pn) pn.textContent = SD.playerName || 'Spieler';
  const ps = document.getElementById('prof-since');
  if (ps) {
    const firstDeck = Object.values(SD.decks || {})[0];
    if (firstDeck && firstDeck.createdAt) {
      const d = new Date(firstDeck.createdAt);
      ps.textContent = 'Dabei seit ' + d.toLocaleDateString('de-DE', {day:'2-digit',month:'2-digit',year:'numeric'});
    } else ps.textContent = '';
  }
  // Highscore und Punkte (früher im Kopf der Fortschritt-Seite).
  const hs = document.getElementById('prof-hs'); if (hs) hs.textContent = _fsZahl(SD.highscore || 0);
  const pt = document.getElementById('prof-pts'); if (pt) pt.textContent = _fsZahl(SD.totalPoints || 0);
  // Fortschritt (29.11.2026: früher eigene Seite) ganz unten im Profil.
  const fh = document.getElementById('prof-fortschritt');
  if (fh) {
    fh.innerHTML = '<div class="fs-leer">Lade Fortschritt…</div>';
    _fortschrittHTML().then((html) => {
      // Nur einsetzen, wenn noch das eigene Profil offen ist (nicht inzwischen ein Freund).
      if (_currentScreen === 'profile-screen' && !_statsFriendMode && fh.isConnected) { fh.innerHTML = html; statistikBinden(fh); }
    }).catch(() => {});
  }
}

// Einstellungen (29.11.2026): App-Tour, App installieren, Ton und Cloud-Konto —
// vorher unten im Profil. Erreichbar über das Zahnrad im Spielerbanner.
export function showEinstellungen() {
  showScreen('settings-screen');
  // „App installieren" (F-61) nur im Browser — die installierte App braucht sie nicht.
  const inst = document.getElementById('pf-install');
  if (inst) inst.style.display = installMoeglich() ? '' : 'none';
  schuljahrKarteZeigen();
  const tourSub = document.getElementById('pf-tour-sub');
  if (tourSub) tourSub.textContent = `${TOUR_SCHRITTE} kurze Schritte`;
  // Cloud-Konto als blaue Karte (8.1). Nicht angemeldet: gleiche Karte mit
  // „Anmelden" (Zustand fehlt im Entwurf).
  const cloudSection = document.getElementById('prof-cloud-section');
  if (cloudSection) {
    const user = window.currentUser;
    const zeile = (titel, sub, knopf) => `<div class="pf-cloud-kicker">Cloud-Konto</div>
      <div class="pf-cloud-zeile"><div class="pf-cloud-text"><div class="pf-cloud-titel">${titel}</div>
      <div class="pf-cloud-sub">${sub}</div></div>${knopf}</div>`;
    cloudSection.innerHTML = user
      ? zeile('Angemeldet', `${window.escHtml(user.email || '')} · wird synchronisiert`,
          '<button onclick="authLogout()" class="pf-cloud-knopf">Abmelden</button>')
      : zeile('Nicht eingeloggt', 'Damit lernst du auf allen Geräten weiter',
          '<button onclick="showAuth()" class="pf-cloud-knopf">Anmelden</button>');
  }
  const weg = document.getElementById('pf-konto-weg');
  if (weg) weg.style.display = window.currentUser ? '' : 'none';
  fehlerZeigen();
}

// Die letzten Fehler dieses Geräts klein ganz unten, damit ein Screenshot reicht
// (Entscheidung 21.12.2026; gemerkt wird in index.html). Nach 14 Tagen verschwinden sie.
function fehlerZeigen() {
  const el = document.getElementById('pf-fehler');
  if (!el) return;
  let liste = [];
  try { liste = JSON.parse(localStorage.getItem('es_fehler') || '[]'); } catch (e) {}
  liste = (Array.isArray(liste) ? liste : []).filter((f) => f && f.m && Date.now() - f.t < 14 * 86400000);
  el.style.display = liste.length ? '' : 'none';
  el.innerHTML = liste.length ? '<div class="pf-fehler-titel">Letzte Fehler</div>' + liste.map((f) => {
    const wann = new Date(f.t).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
    return `<div>${window.escHtml(`${wann} · ${f.v} · ${f.m}${f.n > 1 ? ` (${f.n}×)` : ''}`)}</div>`;
  }).join('') : '';
}

// Charakter-Editor (1.9, 1.10, 8.4–8.12). Bearbeitet wird ein Entwurf
// (avatar.js); übernommen wird erst mit „Speichern" bzw. „Los geht's!" (F-16).
export function showCharacter() {
  resetCharacterFeature();
  // Gefährte freigespielt = irgendein fertig geschmiedeter Gefährte (Gold vor Stahl);
  // sonst zeigt der Reiter „Gefährte" den Zustand 8.10.
  const pets = forgedItems().filter((i) => i.slot === 'companion');
  const gear = equippedGearMap();
  const pet = gear.companion || pets.find((p) => p.which === 'pp') || pets[0] || null;
  setCharacterCompanion({ available: !!pet, which: pet ? pet.which : null });
  charEditorOeffnen('profil');
  showScreen('character-screen');
  renderCharacter();
  raumMalen(document.querySelector('#character-screen .ce-buehne'), { fuss: 28, s: 3 });
}
// Erster Start (1.9/1.10): „Wer bist du?", 7 Reiter ohne Gefährte, „Los geht's!".
export function showCharacterOnboarding() {
  resetCharacterFeature();
  setCharacterCompanion(null);
  charEditorOeffnen('start');
  showScreen('character-screen');
  renderCharacter();
  raumMalen(document.querySelector('#character-screen .ce-buehne'), { fuss: 28, s: 3 });
}
export async function finishCharacterOnboarding() {
  // Schule oder einfach so, samt Schuljahr (Nutzer 14.12.2026: gehört zum Anlegen).
  if (!schuljahrGewaehlt()) await schuljahrFenster({ mitRolle: true, pflicht: true });
  // Neuer Spielstand: die App-Tour kommt genau einmal (F-14) — bis sie beendet
  // oder übersprungen ist. Gespeichert wird mit dem Avatar in charEditorUebernehmen.
  const sd = window.SD;
  if (!sd.campaign || typeof sd.campaign !== 'object') sd.campaign = { claimed: [], talerSpent: 0, run: null };
  sd.campaign.tourSeen = false;
  charEditorUebernehmen();
  showMenu();
}
// Schuljahr-Knopf über den Sammlungen und „Ändern“ in den Einstellungen.
export function schuljahrWechseln() { schuljahrFenster().then((ja) => { if (ja) showMenu(); }); }
// Kapitel für „Einfach so“ und Verschieben (23.12.2026, schuljahr-ansicht.js)
const _dannMenue = (p) => p.then((ja) => { if (ja) showMenu(); });
export const kapitelNeu = () => _dannMenue(kapitelAnlegen());
export const kapitelStift = (nr) => _dannMenue(kapitelBearbeiten(nr));
export const deckVerschieben = (id) => _dannMenue(sammlungVerschieben(id));
export function schuljahrEinstellen() { schuljahrFenster().then((ja) => { if (ja) schuljahrKarteZeigen(); }); }
// „Speichern" im Kopf (8.4–8.10): übernehmen und zurück ins Profil.
export function charSpeichern() {
  charEditorUebernehmen();
  showProfile();
}
// Zurück (Pfeil und Zurück-Taste): verwirft — bei Änderungen erst die Rückfrage 8.12.
export async function closeCharacter() {
  if (charEditorGeaendert()) {
    const wahl = await charAenderungenFragen();
    if (!wahl) return;
    if (wahl === 'speichern') charEditorUebernehmen();
  }
  showProfile();
}
// Name im Kopf des Editors (F-59): öffnet „Dein Name" und übernimmt sofort.
export function charNameBearbeiten() { editPlayerName(); }
// „Zur Schmiede" (8.10, F-60): verlässt den Editor (bei Änderungen erst 8.12),
// öffnet den Formen-Tab und legt die Station bzw. das Objekt „Gefährte" auf den Amboss.
export async function charZurSchmiede() {
  if (charEditorGeaendert()) {
    const wahl = await charAenderungenFragen();
    if (!wahl) return;
    if (wahl === 'speichern') charEditorUebernehmen();
  }
  showMenu();
  setActiveMode('student');
  setTimeout(() => {
    const m = uvMap().find((x) => forgeObject(x.c.idx, 'pp')?.type === 'gefaehrte');
    _ambossWahl = m ? 'st:' + m.c.idx : 'frei:gefaehrte';
    _ambossVonHand = true;
    _ambossZeichnen(false);
    document.getElementById('am-amboss')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, 350);
}

export function editPlayerName() {
  const cur = window.SD.playerName || '';
  namenPrompt({ icon: '✏️', title: 'Dein Name', value: cur, ok: 'Speichern' }).then(async trimmed => {
    if (!trimmed) return;
    window.SD.playerName = trimmed;
    persist(window.SD);
    if (window.currentUser) { markDirty('profile'); await commitDirty(); }
    const charEl = document.getElementById('character-screen');
    const profEl = document.getElementById('profile-screen');
    if (charEl && charEl.style.display !== 'none') renderCharacter();
    else if (profEl && profEl.style.display !== 'none') showProfile();
    else showStats();
  });
}

// ────────────────────────────────────────────────
//  STATS SCREEN
// ────────────────────────────────────────────────
export function wordStatus(stat, minAsked) {
  if (!stat || !stat.asked) return {cls:'ws-gray', label:'–', pct:0};
  const asked = stat.asked, correct = stat.correct || 0;
  const pct = effectivePct(stat);
  const display = Math.round(pct * 100);
  const flooredAsked = Math.floor(asked);
  if (flooredAsked < minAsked) {
    const dots = '·'.repeat(flooredAsked) + '<span style="opacity:.3">·</span>'.repeat(Math.max(0, minAsked - flooredAsked));
    const smoothed = (correct + 1) / (asked + 2);
    let cls = 'ws-gray';
    if (smoothed >= 0.85) cls = 'ws-green';
    else if (smoothed >= 0.4) cls = 'ws-yellow';
    else if (asked >= 1) cls = 'ws-red';
    return {cls, label:dots, pct, provisional:true};
  }
  // Sicher auch nach dreimal richtig hintereinander (stats.js istSicher, 23.12.2026).
  if (istSicher(stat, minAsked)) return {cls:'ws-green', label:'✓ ' + Math.max(90, display) + '%', pct};
  if (pct >= 0.3) return {cls:'ws-yellow', label:'~ ' + display + '%', pct};
  return {cls:'ws-red', label:'✗ ' + display + '%', pct};
}

// Fortschritt eines Freundes (schreibgeschützt): fremden Stand temporär als window.SD
// setzen und die normale Fortschritt-Seite rendern. showScreen holt den eigenen Stand
// beim Verlassen zurück (auch bei Hardware-Zurück). Zurück-Button → Profil.
// K1: Ein Doppeltipp startete zwei Aufrufe; der zweite sicherte den schon getauschten
// Freundes-Stand als „eigenen“ und beim Verlassen blieb der Freund als window.SD stehen.
// Darum: Sperre gegen den Doppelaufruf und die Sicherung nur aus dem eigenen Stand.
let _friendStatsLaedt = false;
export async function showFriendStats(friendId) {
  if (_friendStatsLaedt) return;
  _friendStatsLaedt = true;
  let state;
  try { state = await friendProgress(friendId); } finally { _friendStatsLaedt = false; }
  if (!state) { window.esAlert({ icon: '⚠️', title: 'Nicht verfügbar', body: 'Der Fortschritt konnte nicht geladen werden.' }); return; }
  if (!_statsFriendMode && !window.SD?._freundAnsicht) _friendSDBackup = window.SD;
  _statsFriendMode = true;
  window.SD = _friendState(state);
  // Anzeige angleichen: hat sich der Freund seit der Umstellung auf Stände je
  // Trainings-Deck (29.10.2026) noch nicht angemeldet, liegen seine noch global.
  // Rein lokal auf der Anzeige-Kopie — in fremde Daten wird NICHTS geschrieben.
  migrateUvTrainStats(window.SD);
  await showStats();
}
export function closeFriendStats() {
  // Rückgabe des eigenen Stands übernimmt showScreen (via _statsFriendMode-Guard).
  showProfile();
}
function _friendState(s) {
  return {
    _version: 4,
    _freundAnsicht: true,   // Marker: storage.persist und sync speichern diesen Stand nie (K1/D-4)
    playerName: s.playerName || 'Freund',
    highscore: s.highscore || 0,
    totalPoints: s.totalPoints || 0,
    avatar: s.avatar || null,
    // Kampagne (Bosse/Taler/Lauf) + Anmeldedatum kommen seit dem RPC-Update mit;
    // ältere RPC-Antworten ohne die Felder zeigen 0/leer (kein Fehler).
    campaign: (s.campaign && typeof s.campaign === 'object') ? s.campaign : { claimed: [], talerSpent: 0, run: null },
    createdAt: s.createdAt || null,
    activeMode: 'free',
    activeDeckId: null,
    decks: s.decks || {},
    uvFills: Array.isArray(s.uvFills) ? s.uvFills : null,
    lernTage: lernTageFrom(s.lernTage),   // LU-14 (bereinigt: nur Zahlen)
    categoryProgress: {
      vocab:       { played: 0, correct: 0, bestStreak: 0 },
      spelling:    { played: 0, correct: 0, bestStreak: 0 },
      pronounce:   { played: 0, correct: 0, bestStreak: 0 },
      mixed_vocab: { played: 0, correct: 0, bestStreak: 0 },
    },
    wordStats: {},
    globalPresetStats: (s.globalPresetStats && typeof s.globalPresetStats === 'object') ? s.globalPresetStats : { wordStats: {}, categoryProgress: {} },
    probetests: Array.isArray(s.probetests) ? s.probetests : [],
  };
}

export async function showStats() {
  showScreen('stats-screen');
  const SD = window.SD;
  // Zurück-Ziel + Titel je nach eigenem/Freund-Fortschritt.
  const backBtn = document.getElementById('stats-back-btn');
  const heading = document.getElementById('stats-heading');
  if (backBtn) backBtn.setAttribute('onclick', _statsFriendMode ? 'closeFriendStats()' : 'showMenu()');
  if (heading) heading.textContent = _statsFriendMode ? (SD.playerName || 'Freund') : 'Fortschritt';
  // Kopf nach 8.3 (Freund 8.2): die ganze Figur mit angelegter Ausrüstung und,
  // falls angelegt, dem Gefährten als EIN Bild (2×), daneben Name, Dabei seit
  // und die zwei Kennzahlen. In der Freund-Ansicht zeigt window.SD auf dessen
  // Stand — equippedGearMap liest also seine Ausrüstung.
  const avEl = document.getElementById('stats-avatar');
  if (avEl) { avEl.innerHTML = stageHTMLFor(SD, equippedGearMap(), 2); paintStages(avEl); }
  const pn = document.getElementById('profile-name');
  const pm = document.getElementById('profile-meta');
  if (pn) pn.textContent = SD.playerName || 'Spieler';
  if (pm) {
    // Eigenes Profil: ältestes Deck (wie Profilseite); Freund: echtes Anmeldedatum aus der Cloud.
    const since = _statsFriendMode ? SD.createdAt : (Object.values(SD.decks || {})[0] || {}).createdAt;
    pm.innerHTML = since ? iconHTML('calendar', 14) + 'Dabei seit ' + _fsDatum(since) : '';
  }
  const sh = document.getElementById('stats-hs'); if (sh) sh.textContent = _fsZahl(SD.highscore || 0);
  const sp = document.getElementById('stats-pts'); if (sp) sp.textContent = _fsZahl(SD.totalPoints || 0);
  // LU-12: in der Freund-Ansicht unter jeder Zahl die eigene („du …“).
  const ich = _ichZumVergleich();
  [[sh, ich && ich.highscore], [sp, ich && ich.totalPoints]].forEach(([el, wert]) => {
    const box = el && el.parentElement;
    if (!box) return;
    box.querySelector('.fs-du')?.remove();
    if (ich) box.insertAdjacentHTML('beforeend', _fsDu(wert));
  });

  const host = document.getElementById('profile-decks-summary');
  if (!host) return;
  host.innerHTML = '<div class="fs-leer">Lade Fortschritt…</div>';
  const html = await _fortschrittHTML();
  if (_currentScreen === 'stats-screen') { host.innerHTML = html; statistikBinden(host); }
}

// Die Abschnitte der Fortschritt-Ansicht über window.SD — im eigenen Profil
// (ganz unten) und in der Freund-Ansicht (Fortschritt-Seite).
async function _fortschrittHTML() {
  // 30.11.2026 (Wunsch des Nutzers): statt langer Listen je Sammlung zusammengefasste
  // Werte über den ganzen Verlauf (profil-statistik.js), alle Abschnitte einklappbar.
  // Die Wörter einzeln stehen in der Deck-Statistik (Vokabeln → Sammlung).
  // Schuljahr (14.12.2026): Bilanz, Übungsarten und Probetests lassen sich je Jahr
  // ansehen, sobald es mehrere gibt. Beim Freund zählt immer alles zusammen.
  const jahre = _statsFriendMode ? [] : _fsJahre();
  const jahr = !jahre.length || _fsJahr === 'alle' ? null : (jahre.includes(_fsJahr) ? _fsJahr : jahre[0]);
  const alle = statistikZahlen(window.SD);
  const z = jahr == null ? alle : statistikZahlen(window.SD, jahr);
  const ichSD = _ichZumVergleich();
  const ich = ichSD ? statistikZahlen(ichSD) : null;
  const kw = kurzWerte(z), wo = wochenStand(window.SD);
  const bosse = Math.max(0, Math.round(Number(window.SD.campaign?.bossWins)) || 0);
  const k = (id, icon, titel, inner, offen, kurz) => klappAbschnitt(id, icon, titel, inner, abschnittOffen(id, offen), kurz);
  // Beim Freund mit seinem Namen statt in Du-Form (16.12.2026): „Mias Bilanz“, „So lernt Mia“.
  const wer = werTexte(_statsFriendMode ? window.SD.playerName : null);
  const knopf = (wert, text) => `<button type="button" class="p-chip fs-jahr${wert === (jahr ?? 'alle') ? ' is-an' : ''}" aria-pressed="${wert === (jahr ?? 'alle')}" onclick="fortschrittJahr('${wert}')">${text}</button>`;
  return (jahre.length ? `<div class="fs-jahre" role="group" aria-label="Zeitraum">${jahre.map((j) => knopf(j, window.escHtml(gruppenName(gruppenVon(window.SD), j, true)))).join('')}${knopf('alle', 'Alle')}</div>` : '')
    + k('bilanz', 'chart', `${wer.gen} Bilanz`, bilanzHTML(z, ich, wer.gen), true, kw.bilanz)
    + k('lernen', 'target', wer.lernt, faehigkeitenHTML(z), false, kw.lernen)
    + k('probetest', 'test', 'Probetest', probetestZahlenHTML(z, wer.gen), false, kw.probetest)
    + k('woche', 'calendar', 'Wochenziel', _wocheBlock(), false, wo.ok ? 'geschafft' : `${_fsZahl(Number(wo.summe) || 0)} von ${_fsZahl(Number(wo.ziel) || 0)}`)
    + k('kampagne', 'map', 'Kampagne', _campaignBlock(), false, `${_fsZahl(bosse)} ${bosse === 1 ? 'Boss' : 'Bosse'}`)
    + k('uv', 'hammer', 'Formen', uvZahlenHTML(alle), false, kurzWerte(alle).uv);
}

// Die Schuljahre, zu denen es Sammlungen oder Probetests gibt (aktives zuerst) — leer,
// wenn es nur eines ist: dann braucht es keine Auswahl.
let _fsJahr = null;   // gewählt in dieser Sitzung: Jahr, 'alle' oder null = aktives
function _fsJahre() {
  const SD = window.SD, sj = gruppenVon(SD);
  if (!sj) return [];
  const da = [...Object.values(SD.decks || {}).filter((d) => deckMode(d) === 'free'), ...(SD.probetests || []).map((t) => ({ createdAt: t.date }))];
  const g = jahrGruppen(sj, da).map((x) => x.jahr);
  return g.length > 1 ? g : [];
}
export function fortschrittJahr(wert) {
  _fsJahr = wert === 'alle' ? 'alle' : Number(wert);
  const fh = document.getElementById('prof-fortschritt');
  if (!fh || _statsFriendMode) return;
  _fortschrittHTML().then((html) => {
    if (_currentScreen === 'profile-screen' && !_statsFriendMode && fh.isConnected) { fh.innerHTML = html; statistikBinden(fh); }
  }).catch(() => {});
}

// Zahlen wie im Entwurf mit Leerzeichen als Tausendertrenner („1 240").
function _fsZahl(n) {
  return String(Math.round(n || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}
function _fsDatum(ts) {
  return new Date(ts).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

// Abschnitt nach 8.3: Symbol im Kästchen, Titel, Linie bis zum Rand.
function _fsAbschnitt(icon, titel, inner) {
  return `<div class="fs-abschnitt"><span class="fs-abschnitt-ic">${iconHTML(icon, 28)}</span>`
    + `<span class="fs-abschnitt-titel">${titel}</span><span class="fs-abschnitt-linie"></span></div>${inner}`;
}
// LU-12: eigener Stand zum Vergleich — nur in der Freund-Ansicht (sonst null).
function _ichZumVergleich() {
  return (_statsFriendMode && _friendSDBackup && !_friendSDBackup._freundAnsicht) ? _friendSDBackup : null;
}
function _fsDu(wert, einheit = '') {
  const n = Math.round(Number(wert));
  return `<div class="fs-du">du ${_fsZahl(Number.isFinite(n) ? n : 0)}${einheit}</div>`;
}

// LU-14 Wochenziel: Ring (diese Woche), wie oft geschafft, letzte Woche und die
// sieben Tage als Säulen. In der Freund-Ansicht darunter jeweils der eigene Wert
// („du …“). wochenStand bereinigt fremde Werte zu Zahlen (lernTageFrom), es kommt
// also kein HTML aus dem Freundes-Konto durch.
function _wocheBlock() {
  const st = wochenStand(window.SD);
  const ich = _ichZumVergleich();
  const du = ich ? wochenStand(ich) : null;
  const n = (v) => _fsZahl(Math.max(0, Math.round(Number(v)) || 0));
  const ring = ringHTML([[Math.min(1, st.summe / Math.max(1, st.ziel)), st.ok ? 'var(--p-ok)' : 'var(--p-gold)']],
    `<b>${zahlHTML(st.summe)}</b><small>von ${n(st.ziel)}</small>`, 'l');
  const status = st.ok ? 'Wochenziel geschafft!'
    : !st.laeuft ? 'Startet mit dem nächsten richtigen Wort'
    : !st.moeglich ? 'Diese Woche reicht es nicht mehr'
    : `Noch ${n(st.fehlt)} ${st.fehlt === 1 ? 'richtige Antwort' : 'richtige Antworten'}`;
  const rest = st.laeuft && !st.ok ? `<div class="fs-held-lbl">${!st.moeglich ? wochenNeuText(st) : st.heuteVoll ? 'Tagesziel geschafft' : st.restTage === 1 ? 'heute letzter Tag' : `noch ${n(st.restTage)} Tage`}</div>` : '';
  const letzte = st.letzteDaten
    ? `<div class="fs-held-zeile">${iconHTML('calendar', 14)}<span>Letzte Woche: <b>${n(st.letzte)}</b> richtig${st.letzteOk ? ' · geschafft' : ''}</span></div>` : '';
  const kopf = `<div class="fs-held">${ring}<div class="fs-held-text"><div class="fs-held-titel">Diese Woche</div>`
    + `<div class="fs-held-lbl">${status}</div>${rest}${du ? _fsDu(du.summe, ` von ${n(du.ziel)}`) : ''}`
    + `<div class="fs-held-zeile">${iconHTML('trophy', 14)}<span>Wochenziel <b>${zahlHTML(st.geschafftGesamt)}×</b> geschafft</span></div>`
    + `${du ? _fsDu(du.geschafftGesamt, '×') : ''}${letzte}</div></div>`;
  // Säulen: Höhe nach richtigen Antworten des Tages, die Linie markiert die
  // Schwelle, ab der ein Tag als gelernt zählt.
  const max = Math.max(TAG_SCHWELLE, ...st.tage.map((t) => Number(t.n) || 0));
  const linie = (TAG_SCHWELLE / max * 100).toFixed(1);
  const saeulen = st.tage.map((t) => {
    const h = t.zukunft ? 0 : (Number(t.n) || 0) / max * 100;
    const cls = 'fs-tag' + (t.gearbeitet ? ' is-ja' : '') + (t.heute ? ' is-heute' : '') + (t.zukunft ? ' is-zukunft' : '');
    return `<div class="${cls}"><span class="fs-tag-n">${t.zukunft ? '' : n(t.n)}</span>`
      + `<div class="fs-tag-spur"><b class="fs-tag-linie" style="bottom:${linie}%"></b><i data-hoehe="${h.toFixed(1)}" style="height:${h.toFixed(1)}%"></i></div>`
      + `<span class="fs-tag-k">${t.kurz}</span></div>`;
  }).join('');
  return `<div class="fs-tafel">${kopf}<div class="fs-trenn"></div>`
    + `<div class="fs-tafel-kopf"><span>Richtige Antworten je Tag</span></div>`
    + `<div class="fs-tage">${saeulen}</div>`
    + `<div class="fs-fuss"><b class="fs-strich"></b><span>ab ${TAG_SCHWELLE} richtigen ist der Tag geschafft, mehr zählt nicht</span></div></div>`;
}

// Kampagne: Rekord, sechs Kennzahlen, aktueller Lauf — alles in einer Tafel.
function _campaignBlock() {
  const c = (window.SD.campaign && typeof window.SD.campaign === 'object') ? window.SD.campaign : {};
  // Gleiche Rechnung wie talerAvailable() (claimed − ausgegeben), aber über das
  // aktuelle window.SD — funktioniert so auch in der Freund-Ansicht.
  const claimed = Array.isArray(c.claimed) ? c.claimed.length : 0;
  const taler = Math.max(0, claimed - (typeof c.talerSpent === 'number' ? c.talerSpent : 0));
  const bosses = c.bossWins || 0;
  // Zählt erst ab Einführung der Statistik — ältere Läufe sind nicht nachrechenbar.
  const st = (c.stats && typeof c.stats === 'object') ? c.stats : {};
  // In der Freund-Ansicht stammt c aus SEINEM Konto — über die API lässt sich dort
  // alles hineinschreiben, auch HTML statt Zahlen. Darum nur Zahlen einsetzen
  // (Sicherheitsprüfung 14.10.2026: Schadcode lief sonst beim Betrachter).
  const zahl = (v) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? n : 0; };
  const rekord = zahl(st.bestRun), rekordBosse = zahl(st.bestRunBosses);
  // LU-12: eigene Zahlen daneben (nur Freund-Ansicht), gleiche Rechnung wie oben.
  const ichSD = _ichZumVergleich();
  const ic = ichSD && ichSD.campaign && typeof ichSD.campaign === 'object' ? ichSD.campaign : (ichSD ? {} : null);
  const ist = ic && ic.stats && typeof ic.stats === 'object' ? ic.stats : {};
  const du = ic ? {
    rekord: ist.bestRun || 0, bosse: ic.bossWins || 0,
    taler: Math.max(0, (Array.isArray(ic.claimed) ? ic.claimed.length : 0) - (typeof ic.talerSpent === 'number' ? ic.talerSpent : 0)),
    fight: ist.fight || 0, irregular: ist.irregular || 0, potions: ist.potions || 0, treasures: ist.treasures || 0,
  } : null;
  const stat = (icon, wert, label, duWert) => statHTML(icon, zahlHTML(zahl(wert)), label, du ? _fsDu(duWert) : '');
  let lauf;
  const run = c.run;
  if (run && run.map) {
    const rows = Math.min(zahl(run.map.rows) || 13, 99);   // Deckel: riesige Zahl fröre die Seite ein
    const node = run.pos != null && run.map.nodes ? run.map.nodes[run.pos] : null;
    const row = node ? zahl(node.row) + 1 : 0;
    const hp = zahl(run.hp), hpMax = zahl(run.hpMax);
    const hpPct = hpMax ? Math.round((hp / hpMax) * 100) : 0;
    // Reihen als Kästchen: geschafft Tinte, aktuelle Gold, die letzte (Boss) Rosa.
    const segs = Array.from({ length: rows }, (_, i) => {
      const cls = i + 1 < row ? 'is-fertig' : i + 1 === row ? 'is-jetzt' : i === rows - 1 ? 'is-boss' : '';
      return `<span${cls ? ` class="${cls}"` : ''}></span>`;
    }).join('');
    lauf = `<div class="fs-tafel-kopf"><span>Aktueller Lauf</span><span>Reihe ${row} / ${rows}</span></div>`
      + `<div class="fs-reihen" style="grid-template-columns:repeat(${rows},1fr)">${segs}</div>`
      + `<div class="fs-reihen-lbl"><span>Start</span><span>Boss</span></div>`
      + `<div class="fs-hp">${iconHTML('heart', 14)}<div class="fs-hp-spur"><i style="width:${hpPct}%"></i></div>`
      + `<span class="fs-hp-wert">${hp}/${hpMax}</span></div>`;
  } else {
    lauf = `<div class="fs-tafel-kopf"><span>Aktueller Lauf</span></div><div class="fs-lauf-leer">Kein Lauf aktiv.</div>`;
  }
  const lost = zahl(st.runsLost);
  return `<div class="fs-tafel"><div class="fs-held">`
    + `<span class="fs-pokal">${iconHTML('trophy', 42)}</span>`
    + `<div class="fs-held-text"><div class="fs-held-titel">Rekord · weitester Weg</div>`
    + `<div class="fs-held-zahl">${zahlHTML(rekord)}<small>${rekord === 1 ? 'Schritt' : 'Schritte'}</small></div>`
    + `${du ? _fsDu(du.rekord, du.rekord === 1 ? ' Schritt' : ' Schritte') : ''}`
    + `<span class="fs-best">${iconHTML('crown', 14)}${_fsZahl(rekordBosse)} ${rekordBosse === 1 ? 'Boss' : 'Bosse'} im Rekordlauf</span></div>`
    + `</div><div class="fs-trenn"></div><div class="fs-stats">`
    + stat('crown', bosses, bosses === 1 ? 'Boss besiegt' : 'Bosse besiegt', du && du.bosse)
    + stat('coin', taler, 'Taler', du && du.taler)
    + stat('sword', st.fight, 'Gegner', du && du.fight)
    + stat('portal', st.irregular, 'Unregelmäßige', du && du.irregular)
    + stat('potion', st.potions, 'Tränke', du && du.potions)
    + stat('gem', st.treasures, 'Schätze', du && du.treasures)
    + `</div><div class="fs-trenn"></div>${lauf}`
    + `<div class="fs-fuss">${iconHTML('skull', 14)}<span>${_fsZahl(lost)} ${lost === 1 ? 'Lauf' : 'Läufe'} gescheitert</span></div></div>`;
}

// ────────────────────────────────────────────────
//  RESET
// ────────────────────────────────────────────────
export async function confirmReset() {
  const ok = await window.esConfirm({ icon: '⚠️', title: 'Bist du dir wirklich sicher?', body: 'ALL dein Fortschritt wird gelöscht!', ok: 'Löschen', cancel: 'Abbrechen', danger: true });
  if (!ok) return;

  const name = window.SD.playerName;
  pauseLoeschen();

  if (window.currentUser) {
    const btn = document.querySelector('[title="Fortschritt zurücksetzen"]');
    if (btn) { btn.disabled = true; btn.textContent = '⏳'; }
    try {
      await cloudReset(window.currentUser.id);
      try { localStorage.removeItem('pending_sync'); } catch(e) {}
    } catch(e) {
      console.error('[confirmReset] Cloud-Reset Fehler:', e.message);
      if (btn) { btn.disabled = false; btn.textContent = '🗑️'; }
      window.esAlert({ icon: '❌', title: 'Fehler', body: 'Fehler beim Zurücksetzen. Bitte erneut versuchen.' });
      return;
    }
    if (btn) { btn.disabled = false; btn.textContent = '🗑️'; }
    window.SD = {
      _version: 4, playerName: name, highscore: 0, totalPoints: 0,
      activeMode: 'free', activeDeckId: null, decks: {},
      categoryProgress: {
        vocab:       { played: 0, correct: 0, bestStreak: 0 },
        spelling:    { played: 0, correct: 0, bestStreak: 0 },
        pronounce:   { played: 0, correct: 0, bestStreak: 0 },
        mixed_vocab: { played: 0, correct: 0, bestStreak: 0 },
      },
      wordStats: {},
      globalPresetStats: { wordStats: {}, categoryProgress: {} },
    };
  } else {
    window.SD = window.freshData();
    window.SD.playerName = name;
  }

  syncMirrorFromActiveDeck();
  persist(window.SD);
  showMenu();
  window.esAlert({ icon: '✅', title: 'Erledigt', body: 'Fortschritt zurückgesetzt!' });
}

// ────────────────────────────────────────────────
//  FEEDBACK OVERLAY
// ────────────────────────────────────────────────
export function showFeedback(ok, text, sub) {
  const fb = document.getElementById('feedback');
  fb.className = 'feedback show ' + (ok ? 'success' : 'error');
  document.getElementById('fb-text').textContent = text;
  // sub kommt aus game.js mit bereits maskierter Antwort (<strong>…</strong>, 4.3).
  document.getElementById('fb-sub').innerHTML = sub;
  let speakEl = document.getElementById('fb-speak');
  if (!ok && window.currentQ && window.currentQ.type === 'pronounce') {
    if (!speakEl) {
      speakEl = document.createElement('button');
      speakEl.id = 'fb-speak';
      speakEl.className = 'speak-btn';
      speakEl.innerHTML = iconHTML('speaker', 14) + 'Richtige Aussprache anhören';
      const left = document.querySelector('.feedback-left');
      if (left) left.appendChild(speakEl);
    }
    speakEl.onclick = () => speakWord(vorleseWort(window.currentQ));
    speakEl.style.display = 'inline-flex';
  } else if (speakEl) {
    speakEl.style.display = 'none';
  }
  stopVisualizer();
}

export function hideFeedback() {
  document.getElementById('feedback').className = 'feedback';
}

export function exportData() {
  const json = JSON.stringify(window.SD, null, 2);
  const blob = new Blob([json], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'vondu-backup-' + new Date().toISOString().slice(0, 10) + '.json';
  a.click();
}

export async function importData(event) {
  const file = event.target.files[0];
  event.target.value = '';
  if (!file) return;

  let parsed;
  try {
    const text = await file.text();
    parsed = JSON.parse(text);
  } catch(e) { window.esAlert({ icon: '❌', title: 'Fehler', body: 'Datei konnte nicht gelesen werden.' }); return; }

  const imported = window.migrateData ? window.migrateData(parsed) : parsed;
  const srcDecks = Object.values(imported?.decks || {});
  if (!srcDecks.length) { window.esAlert({ icon: '❌', title: 'Leer', body: 'Keine Sammlungen in der Datei gefunden.' }); return; }

  const userId = window.currentUser?.id;
  console.log('[import] Starte Import von', srcDecks.length, 'Sammlung(en) | userId:', userId);

  let count = 0;
  for (const src of srcDecks) {
    // Temp-ID (non-UUID) → saveDeck macht INSERT + UUID-Rename
    const tempId = 'import_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7);
    const deck = {
      id:               tempId,
      name:             src.name || 'Importierte Sammlung',
      createdAt:        Date.now(),
      vocab:            src.vocab || [],
      wordStats:        src.wordStats || {},
      categoryProgress: src.categoryProgress || {
        vocab:       { played: 0, correct: 0, bestStreak: 0 },
        spelling:    { played: 0, correct: 0, bestStreak: 0 },
        pronounce:   { played: 0, correct: 0, bestStreak: 0 },
        mixed_vocab: { played: 0, correct: 0, bestStreak: 0 },
      },
      lastExam: src.lastExam || null,
    };

    // IDs vor dem Insert merken um Cloud-UUID zu erkennen
    const beforeIds = new Set(Object.keys(window.SD.decks));
    window.SD.decks[tempId] = deck;
    console.log('[import] Deck vorbereitet:', deck.name, '|', deck.vocab.length, 'Wörter');

    if (userId) {
      await saveDeck(deck, userId);

      if (window.SD.decks[tempId]) {
        // saveDeck hat tempId nicht ersetzt → INSERT fehlgeschlagen
        delete window.SD.decks[tempId];
        console.warn('[import] Cloud-Insert fehlgeschlagen für:', deck.name);
        continue;
      }

      const cloudId = Object.keys(window.SD.decks).find(id => !beforeIds.has(id));
      if (cloudId) {
        const cd = window.SD.decks[cloudId];
        if (Object.keys(cd.wordStats).length > 0) {
          await saveWordStats(cloudId, cd.wordStats, userId);
          console.log('[import] WordStats gespeichert:', cd.name);
        }
        if (cd.lastExam?.grade != null) {
          await saveExam({ deckId: cloudId, grade: cd.lastExam.grade, percent: cd.lastExam.percent }, userId);
          console.log('[import] Exam gespeichert:', cd.name);
        }
      }
    }
    count++;
  }

  persist(window.SD);
  syncMirrorFromActiveDeck();
  renderDecks();
  showMenu();
  window.esAlert({ icon: '✅', title: 'Importiert', body: count + ' Sammlung' + (count !== 1 ? 'en' : '') + ' importiert!' });
}

// ────────────────────────────────────────────────
//  AUTH UI
// ────────────────────────────────────────────────

export function showAuth() {
  _authMode = 'login';
  _pendingConfirmEmail = '';
  const emailEl = document.getElementById('auth-email');
  const pwEl = document.getElementById('auth-password');
  const errEl = document.getElementById('auth-error');
  if (emailEl) emailEl.value = '';
  if (pwEl) pwEl.value = '';
  if (errEl) { errEl.style.display = 'none'; errEl.textContent = ''; }
  _updateAuthModeUI();
  showScreen('auth-screen');
}

function _updateAuthModeUI() {
  const title = document.getElementById('auth-title');
  const submitBtn = document.getElementById('auth-submit-btn');
  const toggleBtn = document.getElementById('auth-toggle-btn');
  const confirmEl = document.getElementById('auth-password-confirm');
  const isLogin = _authMode === 'login';
  // Anmelden und Registrieren teilen sich ein DOM, sehen aber verschieden aus:
  // Anmelden fuehrt das Vondu-Lockup und eine Willkommenskarte in Amber,
  // Registrieren stattdessen das Brief-Emblem ueber mittiger Ueberschrift.
  // Die Klasse schaltet um, das Aussehen steht in style.css.
  const screenEl = document.getElementById('auth-screen');
  if (screenEl) screenEl.classList.toggle('is-signup', !isLogin);
  const sub = document.getElementById('auth-sub');
  if (sub) sub.textContent = isLogin
    ? 'Melde dich an und lern auf allen Geräten weiter.'
    : 'Damit lernst du auf allen Geräten weiter.';
  if (title) title.textContent = isLogin ? 'Willkommen zurück!' : 'Konto erstellen';
  if (submitBtn) submitBtn.textContent = isLogin ? 'Anmelden' : 'Registrieren';
  if (toggleBtn) toggleBtn.textContent = isLogin
    ? 'Noch kein Konto? Registrieren'
    : 'Schon registriert? Anmelden';
  if (confirmEl) { confirmEl.style.display = isLogin ? 'none' : 'block'; confirmEl.value = ''; }
  const forgotBtn = document.getElementById('auth-forgot-btn');
  if (forgotBtn) forgotBtn.style.display = isLogin ? 'block' : 'none';
}

export function authToggleMode() {
  _authMode = _authMode === 'login' ? 'signup' : 'login';
  const errEl = document.getElementById('auth-error');
  if (errEl) { errEl.style.display = 'none'; errEl.textContent = ''; }
  _updateAuthModeUI();
}

export async function authSubmit() {
  if (_authInFlight) return;
  const emailEl = document.getElementById('auth-email');
  const pwEl = document.getElementById('auth-password');
  const submitBtn = document.getElementById('auth-submit-btn');
  const email = emailEl ? emailEl.value.trim() : '';
  const password = pwEl ? pwEl.value : '';

  if (!email || !password) {
    _setAuthError('Bitte E-Mail und Passwort eingeben.');
    return;
  }

  if (_authMode === 'signup') {
    const confirmEl = document.getElementById('auth-password-confirm');
    if (password !== (confirmEl ? confirmEl.value : '')) {
      _setAuthError('Passwörter stimmen nicht überein.');
      return;
    }
  }

  _authInFlight = true;
  submitBtn.disabled = true;
  submitBtn.textContent = '…';

  let result;
  try {
    result = _authMode === 'login'
      ? await signIn(email, password)
      : await signUp(email, password);
  } finally {
    _authInFlight = false;
    submitBtn.disabled = false;
    _updateAuthModeUI();
  }

  if (result.emailNotConfirmed) {
    _pendingConfirmEmail = email;
    const display = document.getElementById('confirm-email-display');
    if (display) display.textContent = email;
    const msg = document.getElementById('confirm-message');
    if (msg) { msg.style.display = 'none'; msg.textContent = ''; }
    showScreen('email-confirm-screen');
    return;
  }

  if (result.error) {
    _setAuthError(result.error);
    return;
  }

  // signup: Email-Confirm-Screen zeigen (Supabase bestätigt per Link)
  if (result.user === 'pending_confirmation' || _authMode === 'signup') {
    _pendingConfirmEmail = email;
    const display = document.getElementById('confirm-email-display');
    if (display) display.textContent = email;
    const msg = document.getElementById('confirm-message');
    if (msg) { msg.style.display = 'none'; msg.textContent = ''; }
    showScreen('email-confirm-screen');
    return;
  }

  // Login erfolgreich → erst der "Los geht's"-Gate, dann der Ladevorgang.
  // Nicht direkt handleLogin: der Gate gibt auf iOS den Ton in einer echten
  // Nutzergeste frei, und das Kind sieht den Ladefortschritt statt eines
  // eingefrorenen Anmeldeformulars. Über window, weil ui.js von startup.js
  // importiert wird — ein Import zurück wäre ein Zyklus.
  if (typeof window.showStartGate === 'function') window.showStartGate(result.user);
  else handleLogin(result.user);
}

function _setAuthError(msg) {
  const errEl = document.getElementById('auth-error');
  if (!errEl) return;
  errEl.textContent = msg;
  errEl.style.display = 'block';
}

export async function authResend() {
  if (!_pendingConfirmEmail) return;
  const btn = document.getElementById('confirm-resend-btn');
  const msgEl = document.getElementById('confirm-message');
  if (btn) { btn.disabled = true; btn.textContent = '…'; }
  const err = await resendConfirmation(_pendingConfirmEmail);
  if (btn) { btn.disabled = false; btn.textContent = 'Erneut senden'; }
  if (msgEl) {
    // Aussehen ueber Klassen, nicht ueber cssText — inline geschriebene Farben
    // wuerden die Pastell-Regeln ueberschreiben.
    msgEl.textContent = err || 'Mail wurde erneut gesendet!';
    msgEl.classList.toggle('p-fehler', !!err);
    msgEl.classList.toggle('p-hinweis-ok', !err);
    msgEl.style.display = 'block';
  }
}

// H6 (Entscheidung 12.11.2026): Abmelden fragt immer nach. Liegt noch etwas in
// der Merkliste, wird es vorher hochgeladen; klappt das nicht, warnt der Dialog.
export async function authLogout() {
  if (getPendingCount() > 0 && isCloudConfirmed() && navigator.onLine !== false) {
    // Bleibt etwas liegen, war ein anderes Gerät schneller: laden, zusammenführen, hochladen (U-01).
    const hoch = flushPendingSync().then(() => (getPendingCount() > 0 ? loadFromCloud() : null)).catch(() => {});
    await Promise.race([hoch, new Promise((r) => setTimeout(r, 4000))]);
  }
  const offen = getPendingCount() > 0;
  const ok = await window.esConfirm({
    icon: offen ? '⚠️' : '🔑', title: 'Wirklich abmelden?',
    body: offen ? 'Ohne Internet gehen nicht gespeicherte Änderungen verloren.' : '',
    ok: 'Abmelden', cancel: 'Bleiben', cancelPrimary: true, danger: offen,
    zurueck: '.p-dlg-btn--ok',   // Zurück-Taste = Bleiben (U-07: der Aufrufer wartet auf die Antwort)
  });
  if (!ok) return;
  try { sessionStorage.setItem('force_account_picker', '1'); } catch(e) {}
  // Das SIGNED_OUT dieses Abmeldens räumt hier auf, nicht im Listener (startup.js).
  window._abmeldenLaeuft = true;
  try { await signOut(); } finally { window._abmeldenLaeuft = false; }
  handleLogout();
}

// Konto löschen (23.12.2026): zwei Fragen und ein getipptes Wort, damit es keinem Kind
// aus Versehen passiert.
export async function kontoLoeschen() {
  if (!window.currentUser) return;
  const ok = await window.esConfirm({
    icon: '⚠️', title: 'Konto wirklich löschen?',
    body: 'Deine Sammlungen, dein Fortschritt, dein Held und deine Freunde werden gelöscht. Zurückholen geht nicht.',
    ok: 'Löschen', cancel: 'Behalten', danger: true,
  });
  if (!ok) return;
  const wort = await window.esPrompt({
    icon: '⚠️', title: 'Ganz sicher?', body: 'Schreib „löschen“ in das Feld.',
    placeholder: 'löschen', ok: 'Konto löschen', danger: true,
  });
  if (wort === null) return;
  if (wort.trim().toLowerCase() !== 'löschen') {
    window.esAlert({ icon: '🔑', title: 'Nicht gelöscht', body: 'Im Feld stand nicht „löschen“. Dein Konto ist noch da.' });
    return;
  }
  const btn = document.getElementById('pf-konto-weg');
  if (btn) { btn.disabled = true; btn.textContent = 'Wird gelöscht…'; }
  const fehler = await deleteAccount();
  if (btn) { btn.disabled = false; btn.textContent = 'Konto löschen'; }
  if (fehler) { window.esAlert({ icon: '❌', title: 'Das hat nicht geklappt', body: fehler }); return; }
  window._abmeldenLaeuft = true;
  try { await signOut(); } finally { window._abmeldenLaeuft = false; }
  handleLogout();
  window.esAlert({ icon: '🔑', title: 'Dein Konto ist gelöscht' });
}

export async function authGoogleSignIn() {
  let forceAccountPicker = false;
  try {
    forceAccountPicker = sessionStorage.getItem('force_account_picker') === '1';
    if (forceAccountPicker) sessionStorage.removeItem('force_account_picker');
  } catch(e) {}
  const btn = document.getElementById('auth-google-btn');
  if (btn) { btn.disabled = true; btn.textContent = '…'; }
  const { error } = await signInWithGoogle(forceAccountPicker);
  // On success: browser redirects to Google — no further action needed here.
  if (error) {
    _setAuthError(error);
    if (btn) { btn.disabled = false; btn.innerHTML = '<svg width="18" height="18" viewBox="0 0 48 48" style="flex-shrink:0"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.04 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.18 1.48-4.97 2.31-8.16 2.31-6.26 0-11.57-3.54-13.46-8.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg> Mit Google anmelden'; }
  }
}

// ────────────────────────────────────────────────
//  PASSWORT VERGESSEN
// ────────────────────────────────────────────────

export function showPasswordReset() {
  const emailEl = document.getElementById('auth-email');
  const resetEmailEl = document.getElementById('pw-reset-email');
  if (resetEmailEl && emailEl) resetEmailEl.value = emailEl.value.trim();
  const errEl = document.getElementById('pw-reset-error');
  if (errEl) { errEl.style.display = 'none'; errEl.textContent = ''; }
  showScreen('password-reset-screen');
}

export async function submitPasswordReset() {
  const emailEl = document.getElementById('pw-reset-email');
  const btn = document.getElementById('pw-reset-btn');
  const errEl = document.getElementById('pw-reset-error');
  const email = emailEl ? emailEl.value.trim() : '';
  if (!email) {
    if (errEl) { errEl.textContent = 'Bitte E-Mail eingeben.'; errEl.style.display = 'block'; }
    return;
  }
  if (btn) { btn.disabled = true; btn.textContent = '…'; }
  const err = await requestPasswordReset(email);
  if (btn) { btn.disabled = false; btn.textContent = 'Reset-Link senden'; }
  if (err) {
    if (errEl) { errEl.textContent = err; errEl.style.display = 'block'; }
    return;
  }
  const an = document.getElementById('pw-reset-sent-email');   // „… an <Adresse> geschickt" (1.5)
  if (an) an.textContent = email;
  showScreen('password-reset-sent-screen');
}

export function showNewPasswordScreen() {
  const pwEl = document.getElementById('new-pw-input');
  const confirmEl = document.getElementById('new-pw-confirm');
  const errEl = document.getElementById('new-pw-error');
  if (pwEl) pwEl.value = '';
  if (confirmEl) confirmEl.value = '';
  if (errEl) { errEl.style.display = 'none'; errEl.textContent = ''; }
  showScreen('new-password-screen');
}

export async function submitNewPassword() {
  const pwEl = document.getElementById('new-pw-input');
  const confirmEl = document.getElementById('new-pw-confirm');
  const btn = document.getElementById('new-pw-btn');
  const errEl = document.getElementById('new-pw-error');
  const password = pwEl ? pwEl.value : '';
  const confirm = confirmEl ? confirmEl.value : '';
  if (!password || password.length < 6) {
    if (errEl) { errEl.textContent = 'Passwort muss mind. 6 Zeichen haben.'; errEl.style.display = 'block'; }
    return;
  }
  if (password !== confirm) {
    if (errEl) { errEl.textContent = 'Passwörter stimmen nicht überein.'; errEl.style.display = 'block'; }
    return;
  }
  if (btn) { btn.disabled = true; btn.textContent = '…'; }
  const err = await updatePassword(password);
  if (btn) { btn.disabled = false; btn.textContent = 'Passwort speichern'; }
  if (err) {
    if (errEl) { errEl.textContent = err; errEl.style.display = 'block'; }
    return;
  }
  window.location.hash = '';
  // Supabase hat den User automatisch eingeloggt nach updateUser
  if (window.currentUser) await handleLogin(window.currentUser);
  else showScreen('auth-screen');
}

export async function cancelNewPassword() {
  window.location.hash = '';
  await signOut();
  window.currentUser = null;
  showScreen('auth-screen');
}

// ────────────────────────────────────────────────
//  AUTH LIFECYCLE (aufgerufen von startup.js + authSubmit)
// ────────────────────────────────────────────────

// REGEL: Beim Start (und bei Resume > 2 Min) IMMER hart aus Supabase laden.
// Cloud ist die einzige Wahrheit; lokaler Stand ist nur Offline-Fallback und
// gewinnt nie. Kein Wert-Merge, keine Signatur, keine Single-Session.
// Spielstand schon VOR „Los geht's!“ laden (F-92): der Ladescreen zeigt den
// Balken, bis der Stand da ist; nach dem Tippen übernimmt handleLogin genau
// dieses Ergebnis und geht direkt ins Menü.
let _vorab = null;   // { uid, ergebnis: Promise<'ok'|'new'|'failed'> }
// H7/B-13: gehört der lokale Stand einem anderen Konto, weg damit — bevor das
// Menü-Gerüst ihn zeigt oder loadFromCloud seine Merkliste hochlädt.
function _standPruefen(uid) {
  if (!standFuerKonto(uid)) return;
  console.warn('[Login] lokaler Stand gehörte einem anderen Konto — verworfen');
  window.SD = freshData();
  syncMirrorFromActiveDeck();
}
export function spielstandVorladen(user) {
  window.currentUser = user;
  _standPruefen(user?.id);
  setCloudConfirmed(false);
  const ergebnis = loadFromCloud();
  ergebnis.catch(() => {});   // Fehler wertet handleLogin aus (try/catch dort)
  _vorab = { uid: user?.id, ergebnis };
  return ergebnis;
}

export async function handleLogin(user) {
  if (_loginInFlight) return;
  _loginInFlight = true;
  const vorab = _vorab && _vorab.uid === user?.id ? _vorab : null;
  _vorab = null;
  window.currentUser = user;
  _standPruefen(user?.id);
  if (!vorab) setCloudConfirmed(false);
  console.log('[handleLogin] CALLED with user:', user?.email, vorab ? '(vorab geladen)' : '');
  try {
    // Instagram-Gefühl: ist schon ein lokaler Name da, sofort die Menü-Shell mit
    // Skeleton-Kacheln zeigen (statt Blockier-Ladescreen), während hart geladen wird.
    // Vorab geladen ist der Stand schon da — dann gleich das echte Menü.
    if (window.SD?.playerName && !vorab) showMenuSkeleton(_kaltstart ? 'free' : (window.SD.activeMode || 'free'));   // Reiter wie gleich in restoreLastScreen
    const r = vorab ? await vorab.ergebnis : await loadFromCloud();
    if (r === 'new') { showScreen('name-screen'); return; }
    if (r === 'failed') {
      // Offline/unerreichbar: lokalen Cache als Fallback (Kind kann offline spielen);
      // kein lokaler Stand → klare Retry-Situation statt Leer.
      if (window.SD?.playerName) _finishLoginUI();
      else _showConnectionRetry(user);
      return;
    }
    _finishLoginUI();
  } catch (e) {
    console.error('[handleLogin] unerwartet:', e?.message);
    _finishLoginUI();
  } finally {
    _loginInFlight = false;
  }
}

// Hart aus der Cloud laden und übernehmen. Steht hier noch etwas in der Merkliste, wird
// es mit dem geladenen Stand zusammengeführt und danach hochgeladen (U-01, 21.12.2026;
// vorher umgekehrt, und ein Gerät ohne Netz überschrieb den neueren Stand).
// Rückgabe: 'ok' | 'new' | 'failed'.
async function loadFromCloud() {
  const uid = window.currentUser?.id;
  if (!uid) return 'failed';
  const offen = () => !!window.SD?.playerName && getPendingCount() > 0;
  if (offen() && isCloudConfirmed()) await flushPendingSync().catch(() => {});   // ist die Cloud neuer, schreibt das nichts
  let res = await cloudLoad(uid);   // ensureFreshToken + Timeout/Retry intern
  if (res.status === 'new' && offen()) {   // Cloud noch leer, hier wurde schon etwas angelegt
    setCloudConfirmed(true);
    await flushPendingSync().catch(() => {});
    res = await cloudLoad(uid);
  }
  if (res.status === 'ok') {
    const neu = mitGeraetZusammenfuehren(res, window.SD, uid);
    adoptCloudState(neu.state, res.signature, neu.basisSichern);
    if (getPendingCount() > 0) await flushPendingSync().catch(() => {});
    return 'ok';
  }
  if (res.status === 'new') { setCloudConfirmed(true); return 'new'; }
  return 'failed';
}

// U-01: Beim Hochladen fiel auf, dass ein anderes Gerät inzwischen gespielt hat. Im Menü
// gleich laden, sonst sobald es wieder frei ist (nie mitten in Runde oder Kampf).
beiNeuerCloud(() => { onAppResume().catch(() => {}); });

// DIE einzige Stelle, die window.SD aus der Cloud setzt — 1:1 (zusammengeführt ist der
// Stand da schon). basisSichern: legt den gemeinsamen Stand dazu ab (zusammen.js).
function adoptCloudState(state, signature, basisSichern) {
  window.SD = state;
  persist(window.SD);
  basisSichern();
  setCloudConfirmed(true);
  setKnownSig(signature);   // bekannte Cloud-Signatur merken (für Minuten-Check)
  // Einmalige Migration: Schüler-Vokabelsammlungen → „Vokabeln" (Freier Modus).
  // Geänderte Decks zurück in die Cloud schreiben, sonst kippt's beim Hard-Load.
  if (migrateDeckModes() && window.currentUser) commitDirty();
  // Selbstheilung: verwaiste Schmiede-Slot-Stats (liegengebliebene Cloud-Deletes
  // gelöschter Aufträge) lokal entfernen und Cloud-Delete in die Queue legen —
  // sonst steht ein neuer Auftrag mit denselben Verben sofort auf „fertig".
  const orphans = uvPruneOrphanSlotStats();
  if (orphans.length && window.currentUser) {
    console.log('[adoptCloudState] verwaiste UV-Slot-Stats entfernt:', orphans.length);
    queuePresetStatDelete(orphans);
    commitDirty();
  }
  persist(window.SD);
  syncMirrorFromActiveDeck();
}

// Trainings-Stände je Deck (29.10.2026): einmal von global in die Decks kopieren.
// Hier, weil diese Stelle Online- und Offline-Weg abdeckt. Die globalen _tr_-Keys
// fliegen erst raus, wenn ALLE Deck-Stände sicher in der Cloud sind — offline, bei
// Fehler oder solange ein Deck noch keine Cloud-Id hat bleiben sie, und die
// Umstellung läuft beim nächsten Login erneut (kopiert nur Fehlendes).
async function _uvTrainStatsUmziehen() {
  const { decks, globalKeys } = migrateUvTrainStats();
  if (!globalKeys.length) return;
  if (decks.length) persist(window.SD);
  const uid = window.currentUser?.id;
  if (!uid || !isCloudConfirmed()) return;
  const trainingIds = Object.values(window.SD.decks || {}).filter((d) => d.mode === 'training').map((d) => d.id);
  if (!trainingIds.every(isUUID)) return;
  try {
    for (const id of decks) await saveWordStats(id, window.SD.decks[id].wordStats, uid);
  } catch (e) {
    console.warn('[Migration] Trainings-Stände: Upload fehlgeschlagen, nächstes Mal erneut —', e.message);
    return;
  }
  const gws = window.SD.globalPresetStats?.wordStats || {};
  globalKeys.forEach((k) => { delete gws[k]; });
  persist(window.SD);
  queuePresetStatDelete(globalKeys);
  commitDirty();
  console.log('[Migration] Trainings-Stände je Deck:', decks.length, 'Decks, global entfernt:', globalKeys.length);
}

function _finishLoginUI() {
  if (migrateStatKeys()) persist(window.SD);
  _uvTrainStatsUmziehen();
  console.log('[handleLogin] SD bereit:', window.SD?.playerName, window.SD?.highscore);
  subscribeFriendRealtime();   // Freundschaftsanfragen live empfangen (WebSocket statt Polling)
  if (!window.SD?.playerName) showScreen('name-screen');
  else { restoreLastScreen(); entwurfAnbieten(); }
  // 30.11.2026: Vorlagen kurz nach dem Start holen, damit Profil-Fortschritt und
  // Deck-Statistik beim ersten Öffnen nicht auf das Netz warten.
  setTimeout(() => { getPresetCategories().catch(() => {}); }, 1500);

  // Vosk ganz zum Schluss und nur im Leerlauf. Es sind zwei dicke Brocken:
  // vendor/vosk.js (5,6 MB mit eingebettetem WASM — muss auch aus dem Cache jedes
  // Mal geparst werden) und das 41-MB-Modell, das Vosk.createModel entpacken und
  // initialisieren muss. Lief das während des Startvorgangs, konkurrierte es mit
  // dem Cloud-Load und dem Aufbau der Oberfläche — genau die Phase nach dem
  // "Los geht's"-Button, in der alles zäh wirkte. Zusätzlicher Sicherheitsabstand
  // über setTimeout, damit der erste Rendervorgang sicher durch ist.
  // Ist Vosk bei der ersten Aussprache-Übung noch nicht fertig, wartet
  // startVoskRecognition dort freundlich mit sichtbarem Status (siehe speech.js).
  // L-1 (24.11.2026): nur, wo die Aussprache überhaupt über Vosk läuft — am PC
  // (Web Speech) kostete das Vorladen 5,8 MB Parsen + 41 MB Modell für nichts.
  if (!_shouldUseVosk()) return;
  setTimeout(() => {
    const kick = () => { try { window._voskLoad && window._voskLoad(); } catch(e) {} };
    if (typeof requestIdleCallback === 'function') requestIdleCallback(kick, { timeout: 20000 });
    else kick();   // iOS < 16.4 kennt requestIdleCallback nicht
  }, 3000);
}

// Klarer Retry-Dialog statt stillem Leer-Zustand, wenn kein lokaler Stand vorliegt
// und die Cloud nicht erreichbar ist.
function _showConnectionRetry(user) {
  window.esConfirm({
    icon: '📡', title: 'Keine Verbindung',
    body: 'Dein Fortschritt konnte nicht geladen werden. Bitte prüfe deine Internetverbindung.',
    ok: 'Erneut versuchen', cancel: 'Abmelden', zurueck: 'bleibt',   // M11: Zurück schließt nicht
  }).then(async (retry) => {
    if (retry) { handleLogin(user); return; }
    await authLogout();
    // „Bleiben“ (U-07): zurück zu diesem Fenster, sonst steht nur der Ladebildschirm da.
    if (window.currentUser) _showConnectionRetry(user);
  });
}

// Resume: war die App > 2 Min im Hintergrund (Timing in main.js), beim Zurückkommen
// hart neu laden — nur auf Menü-Ebene (nie im Spiel/Scan/Edit). Skeleton während Load.
let _resumeInFlight = false;
// H1: Kampf, Rast, Schatz, Verben-Auswahl und Dialoge liegen als Overlay ÜBER dem
// Menü — dann darf der Stand nicht unter der Hand getauscht werden (der Kampf
// schriebe weiter ins alte run-Objekt). main.js setzt html.popup-offen dafür.
function _overlayOffen() { return document.documentElement.classList.contains('popup-offen'); }
// D-6 (24.11.2026): Kam die App nach > 2 Min auf einem anderen Screen oder über
// einem Overlay zurück, blieb der alte Stand im Speicher; das nächste Rundenende
// lud ganze Töpfe mit alten Werten hoch und überschrieb, was inzwischen auf einem
// anderen Gerät gespielt wurde. Jetzt wird das Laden nachgeholt, sobald das Menü
// wieder frei sichtbar ist (loadFromCloud schiebt vorher die eigene Merkliste hoch).
let _resumeOffen = false;
export function resumeNachholen() {
  if (!_resumeOffen || _currentScreen !== 'menu-screen' || _overlayOffen()) return;
  _resumeOffen = false;
  setTimeout(() => { onAppResume().catch(() => {}); }, 0);
}
function _standAbdruck() {
  try { return JSON.stringify(window.SD); } catch (e) { return String(Math.random()); }
}
export async function onAppResume() {
  if (!window.currentUser || _loginInFlight || _resumeInFlight) return;
  if (_currentScreen !== 'menu-screen' || _overlayOffen()) { _resumeOffen = true; return; }
  _resumeOffen = false;
  _resumeInFlight = true;
  try {
    // Still im Hintergrund laden (30.11.2026): vorher Platzhalter-Kacheln und danach
    // alles neu gezeichnet — beim Zurückkommen blinkte das Menü samt Kante oben.
    // Jetzt bleibt alles stehen und wird nur neu gezeichnet, wenn die Cloud etwas
    // anderes brachte.
    const vorher = _standAbdruck();
    const r = await loadFromCloud();
    if (r === 'new') { showScreen('name-screen'); return; }
    if (_currentScreen === 'menu-screen' && !_overlayOffen() && _standAbdruck() !== vorher) showMenu();
  } finally {
    _resumeInFlight = false;
  }
}

// Ziehen zum Neuladen (Geste liegt in main.js): holt NUR die Daten frisch aus
// der Cloud und baut den sichtbaren Screen neu auf — statt location.reload(),
// das die App komplett neu bootet und dadurch auf dem Ladescreen mit „Los
// geht's" bzw. bei abgelaufener Sitzung im Anmeldescreen landet.
// loadFromCloud → adoptCloudState ersetzt window.SD 1:1; die Unterseiten
// (Profil, Kampagne, Schmiede) lesen den frischen Stand beim nächsten Rendern.
// Rückgabe: 'ok' | 'new' | 'failed' | 'skipped'.
let _softRefreshInFlight = false;
// Ob die Geste hier überhaupt neu laden darf (main.js zeigt den Knopf sonst gar
// nicht erst — vorher erschien „Lädt neu …“ und verschwand dann wortlos).
export function softRefreshMoeglich() {
  if (!window.currentUser || _loginInFlight || _resumeInFlight || _softRefreshInFlight) return false;
  if (_statsFriendMode) return false;   // Freund-Ansicht zeigt fremde Daten
  // Nur die Übersichts-Screens: in Spiel/Scan/Charakter würde ein Datentausch
  // unter der Hand einen laufenden Entwurf bzw. eine Runde zerreißen.
  return ['menu-screen', 'profile-screen', 'settings-screen'].includes(_currentScreen) && !_overlayOffen();
}
export async function softRefresh() {
  if (!softRefreshMoeglich()) return 'skipped';
  _softRefreshInFlight = true;
  try {
    const r = await loadFromCloud();
    // 'new'/'failed' bewusst OHNE Navigation: der lokale Stand bleibt gültig,
    // sonst stünde man nach einer Wischgeste im Namens- oder Anmeldescreen.
    if (r !== 'ok') return r;
    if (_currentScreen === 'profile-screen') showProfile();
    else if (_currentScreen === 'settings-screen') showEinstellungen();
    else showMenu();
    return 'ok';
  } catch (e) {
    console.warn('[softRefresh] fehlgeschlagen:', e?.message);
    return 'failed';
  } finally {
    _softRefreshInFlight = false;
  }
}

// Menü lädt (Fragment 2.1): Menü-Shell mit gestrichelten Platzhaltern während des
// harten Loads. Nach dem Load ersetzt showMenu() das durch echte Daten.
// Bewegung nur bei den Punkten hinter „Lädt" (data-ui="dots", Übersicht 9.7) —
// der Ladekreis steht, wie im Entwurf. Das Banner bleibt die Karte aus 2.3.
// Seit 10.10.2026 (Wunsch des Nutzers: nach dem Start fiel alles an seinen Platz)
// stehen die Platzhalter im Vokabeln-Tab dort, wo gleich die echten Karten stehen:
// Probetest-Karte mit dem Ladekreis, Kopfzeile, „+ Neue …“ und je Sammlung des
// lokalen Stands eine Karte in deren Höhe. showMenu() blendet den Inhalt dann ein.
let _ausSkelett = false;
function showMenuSkeleton(mode = window.SD?.activeMode || 'free') {
  showScreen('menu-screen');
  const nm = document.getElementById('menu-player-name');
  if (nm) nm.innerHTML = 'Lädt<span data-ui="dots" style="display:inline-block;width:1.2em;text-align:left">…</span>';
  const tl = document.getElementById('menu-taler');       if (tl) tl.textContent = '–';
  const bs = document.getElementById('menu-bosses');      if (bs) bs.textContent = '–';
  const wh = document.getElementById('menu-woche-knopf');  if (wh) wh.innerHTML = wochenKnopfHTML(null, 'Wochenziel');
  const av = document.getElementById('menu-avatar');      if (av) { av.innerHTML = ''; av.classList.add('is-leer'); }
  const ft = document.getElementById('menu-footer');      if (ft) ft.style.display = 'flex';
  const pt = document.getElementById('probetest-section');
  const hd = document.getElementById('free-decks-header');
  const c = document.getElementById('decks-container');
  const sammlungen = Object.values(window.SD?.decks || {}).filter((d) => deckMode(d) === 'free').length;
  if (mode === 'free' && sammlungen && pt && hd && c) {
    for (const [m, id] of [['free', 'mode-free'], ['student', 'mode-student'], ['campaign', 'mode-campaign']]) {
      const e = document.getElementById(id); if (e) e.style.display = m === 'free' ? '' : 'none';
    }
    _renderModeToggle('free');
    pt.innerHTML = '<div class="p-lade-platz p-lade-karte"><div class="p-lade-kreis"><div></div></div></div>';
    hd.style.display = 'flex';
    c.innerHTML = '<div class="p-lade-platz p-lade-neu"></div>' + '<div class="p-lade-platz p-lade-deck"></div>'.repeat(sammlungen);
    _ausSkelett = true;
    return;
  }
  // Sonst (neues Konto, oder Neuladen in einem anderen Tab) wie 2.1: nur der
  // Platzhalter im Blatt; Probetest und Kopfzeile kommen mit showMenu() zurück.
  if (pt) pt.innerHTML = '';
  if (hd) hd.style.display = 'none';
  if (c) c.innerHTML =
    // Liegt IM decks-container → verschwindet automatisch, sobald renderDecks rendert.
    '<div class="p-lade-kreis"><div></div></div>'
    + [68, 54, 100, 100].map(h => '<div class="p-lade-platz" style="height:' + h + 'px"></div>').join('');
}

// Minuten-Check: hat ein ANDERES Gerät die Cloud geändert? Wenn ja → deutlicher
// Reload-Hinweis (Variante b), den man bestätigen muss, um den aktuellen Stand zu
// laden — begrenzt den „last-write-wins"-Worst-Case auf ~1 Min. Nur im Menü, nur
// bei sichtbarer App, nicht während Laden/Resume. Read-only, kein Auto-Overwrite.
let _reloadPromptOpen = false;
export async function checkForRemoteChange() {
  if (!window.currentUser || _loginInFlight || _resumeInFlight || _reloadPromptOpen) return;
  if (document.hidden || _currentScreen !== 'menu-screen' || _overlayOffen()) return;
  let changed = false;
  try { changed = await cloudChangedRemotely(window.currentUser.id); } catch (e) {}
  if (!changed || _currentScreen !== 'menu-screen' || _overlayOffen() || _reloadPromptOpen) return;
  _reloadPromptOpen = true;
  window.esAlert({
    icon: '🔄', title: 'Neuer Stand',
    body: 'Auf einem anderen Gerät wurde gespielt. Bitte neu laden, um den aktuellen Stand zu sehen.',
    ok: 'Neu laden', zurueck: '.p-dlg-btn',   // U-02: Zurück-Taste lädt auch neu
  }).then(async () => {
    showMenuSkeleton();
    await loadFromCloud();
    if (_currentScreen === 'menu-screen') showMenu();
    _reloadPromptOpen = false;
  });
}

// Baustein 4: Nach Relaunch näher am letzten Ort landen. Menü immer als Basis
// initialisieren (Back-Navigation), dann ggf. Profil/Fortschritt darüberlegen.
// Seit 30.11.2026 (Wunsch des Nutzers): ein harter Neustart der App landet immer im
// Menü auf Vokabeln; lädt die Seite dagegen in derselben Sitzung neu (Handy hat sie
// im Hintergrund verworfen, Neuladen am PC), bleibt man, wo man war — Reiter
// (SD.activeMode, seit 15.10.2026) und Profil/Einstellungen. Die Sitzung erkennt
// sessionStorage: es übersteht Neuladen, nicht aber das Schließen der App.
let _kaltstart = true;
try { _kaltstart = !sessionStorage.getItem('es_sitzung'); sessionStorage.setItem('es_sitzung', '1'); } catch (e) {}
function restoreLastScreen() {
  if (_kaltstart) {
    _kaltstart = false;
    if (window.SD && window.SD.activeMode !== 'free') {
      window.SD.activeMode = 'free';
      persist(window.SD);
      if (window.currentUser) { markDirty('profile'); commitDirty(); }
    }
    showMenu();
    return;
  }
  // Erst lesen: showMenu() merkt sich selbst als letzten Ort und überschrieb ihn
  // vorher, darum landete man nie wieder im Profil.
  let last = null;
  try { last = localStorage.getItem('es_last_screen'); } catch(e) {}
  showMenu();
  if (last === 'profile-screen' || last === 'stats-screen') showProfile();   // Fortschritt steht jetzt im Profil
  else if (last === 'settings-screen') showEinstellungen();
}

export function handleLogout() {
  unsubscribeFriendRealtime();   // WebSocket schließen
  window.currentUser = null;
  setCloudConfirmed(false);   // nächster Login muss den Cloud-Stand neu bestätigen
  clearStorage();             // entfernt auch es_sync_meta
  window.SD = freshData();
  syncMirrorFromActiveDeck();
  showScreen('auth-screen');
}
