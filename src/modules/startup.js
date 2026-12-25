// src/modules/startup.js
import { _initTTS, warmTTS } from './speech.js';
import { _sfx, primeSfx } from './game.js';
import { startMusicSync, musikVorladen } from './audio.js';
import { showScreen, showMenu, handleLogin, handleLogout, showNewPasswordScreen, spielstandVorladen, werkeVorbereiten, reiterVorbereiten } from './ui.js';
import { supabase, cachedSessionUser } from './supabase.js';
import { onAuthChange, googleRueckkehr } from './auth.js';
import { inStoreApp } from './config.js';

// Guard: onAuthChange-Listener ignoriert Feuern während des Startvorgangs
let _startupComplete = false;
// Gesetzt wenn URL-Hash type=recovery enthält ODER Supabase PASSWORD_RECOVERY event feuert
let _pendingRecovery = (window.location.hash || '').includes('type=recovery');
// U-10: Link aus der Mail abgelaufen oder schon benutzt (Supabase hängt den Grund an die Adresse)
let _linkAbgelaufen = /error_code=otp_expired/.test((window.location.hash || '') + (window.location.search || ''));
// Zurück von Google, aber neue Konten sind in Supabase gerade gesperrt (25.12.2026)
let _neuGesperrt = /signups(\+|%20)not(\+|%20)allowed/i.test((window.location.hash || '') + (window.location.search || ''));
function _linkHinweis() {
  if (_neuGesperrt) {
    _neuGesperrt = false;
    try { history.replaceState(history.state, '', window.location.pathname); } catch (e) {}
    window.esAlert({ icon: '🔒', title: 'Gerade keine neuen Konten', body: 'Zu diesem Google-Konto gibt es hier noch kein Konto, und neue gibt es gerade nicht. Bald geht es wieder.' });
    return;
  }
  if (!_linkAbgelaufen) return;
  _linkAbgelaufen = false;
  try { history.replaceState(history.state, '', window.location.pathname); } catch (e) {}   // nach dem Neuladen nicht noch einmal
  window.esAlert({ icon: '🔑', title: 'Link abgelaufen', body: window.currentUser
    ? 'Der Link aus der Mail gilt nicht mehr. Du bist schon angemeldet.'
    : 'Der Link aus der Mail gilt nicht mehr. Versuch dich anzumelden. Klappt das nicht, tippe auf „Passwort vergessen?“.' });
}
// true, solange der "Los geht's"-Gate auf das Tippen wartet
let _gateOpen = false;

export async function startupSequence() {
  console.log('[Startup] Boot-Start:', performance.now().toFixed(0) + 'ms');

  // Hinweis: Früher wurde hier bei JEDEM Boot der komplette Cache + localStorage
  // gelöscht ("immer neueste App-Version"). Das untergrub den Service Worker und
  // machte jeden Kaltstart teuer (Vosk-Re-Download, Verlust von pending_sync).
  // Cache-Invalidierung übernimmt jetzt der Service Worker: network-first für
  // App-Code (frische Updates online), cache-first für Modell/Statik (persistent).

  // Runtime-Listener: Session-Ablauf, Logout aus anderem Tab, Email-Bestätigung, Passwort-Reset
  onAuthChange((event, user) => {
    if (event === 'PASSWORD_RECOVERY') {
      _pendingRecovery = true;
      window.currentUser = user;
      if (_startupComplete) showNewPasswordScreen();
      return;
    }
    if (!_startupComplete) return; // Startup-Fire ignorieren
    const prev = window.currentUser;
    window.currentUser = user;
    if (prev && !user) {
      // Eigenes Abmelden über den Knopf: authLogout räumt selbst auf (mit Rückfrage).
      if (window._abmeldenLaeuft) return;
      // H6: Sitzung ohne Tipp beendet (abgelaufen, auf einem anderen Gerät oder in
      // einem anderen Tab abgemeldet). Den lokalen Stand NICHT löschen — er gehört
      // über es_stand_uid diesem Konto, die Merkliste geht beim nächsten Anmelden
      // hoch, ein anderes Konto verwirft ihn (storage.js standFuerKonto).
      // Neu laden statt aufräumen: der Start kennt alle Sonderfälle (Schnellmodus-
      // Sicherung, Freundes-Ansicht) und landet ohne Sitzung auf der Anmeldung.
      location.reload();
      return;
    }
    if (!prev && user) {
      // Steht der "Los geht's"-Gate offen, NICHT von hier aus weiterlaufen: das
      // SIGNED_IN-Event und authSubmit kommen praktisch gleichzeitig, und wer
      // zuerst da ist, entscheidet sonst per Zufall, ob der Gate übersprungen wird.
      // Darum öffnet auch dieser Weg den Gate (24.12.2026): Kam SIGNED_IN zuerst, ging es
      // ohne Tippen ins Menü, und Musik, Töne und Stimme blieben aus bis zum nächsten Start.
      showStartGate(user);          // auch: E-Mail in einem anderen Tab bestätigt
    }
  });

  console.log('[Startup] Loading-Screen:', performance.now().toFixed(0) + 'ms');
  showScreen('loading-screen');   // Balken steht schon (index.html): das Anmelden zählt zum Laden

  // Reihenfolge: erst wissen WER da ist, dann der Button.
  // Ein abgemeldetes Kind soll den Login sehen und nicht erst "Los geht's" tippen
  // müssen, um dann auf dem Anmeldeformular zu landen.
  const google = await googleBeimStart();
  await resolveSession();

  if (_pendingRecovery) { _startupComplete = true; showNewPasswordScreen(); return; }
  if (!window.currentUser) { _startupComplete = true; showScreen('auth-screen'); _linkHinweis(); if (google?.error) window.esAlert({ icon: '🔑', title: 'Anmeldung nicht fertig', body: google.error }); return; }

  showStartGate();
  _linkHinweis();
}

// Store-App: Rücksprung von der Google-Anmeldung. Hat Android die App währenddessen beendet,
// startet sie mit der Adresse; sonst kommt sie als Ereignis.
async function googleBeimStart() {
  if (!inStoreApp()) return null;
  try {
    const { App } = window.Capacitor.Plugins;
    App.addListener('appUrlOpen', ({ url }) => { googleRueckkehr(url); });
    return await googleRueckkehr((await App.getLaunchUrl())?.url);
  } catch (e) { return null; }
}

// ── Ring + Prozentanzeige ein-/ausblenden ──
// Seit dem Pastell-Redesign ein waagerechter Balken statt des Rings. Er läuft,
// bis geladen ist, und macht dann dem „Los geht's!“-Knopf Platz (F-92).
function _setRing(on) {
  const wrap = document.getElementById('loading-progress');
  if (wrap) wrap.style.display = on ? '' : 'none';
  if (!on) {
    const s = document.getElementById('loading-status');
    if (s) s.textContent = '';
    const h = document.getElementById('loading-hint');
    if (h) h.textContent = '';
  }
}

function setProgress(pct, msg) {
  const fill = document.getElementById('loading-fill');
  const pctEl = document.getElementById('loading-pct');
  const status = document.getElementById('loading-status');
  if (fill) fill.style.width = Math.round(pct) + '%';
  if (pctEl) pctEl.textContent = Math.round(pct) + '%';
  if (status) status.textContent = msg;
}

/**
 * Der "Los geht's"-Gate. Seit F-92 (13.10.2026) wird ZUERST geladen — Sounds,
 * Musikliste, Mikrofon-Status und der Spielstand —, der Balken läuft dabei im
 * festen Platz unter Vondu. Erst danach erscheint der Knopf am selben Platz,
 * und das Tippen führt direkt ins fertige Menü (vorher lud alles erst nach dem
 * Tippen, der Balken blitzte nur kurz auf, weil das Menü mit Platzhaltern kam).
 *
 * Der Button ist da, weil iOS Ton nur nach einer echten Nutzergeste freigibt —
 * Audio-Session, SFX-Entsperrung, Musik und TTS-Warmup passieren deshalb
 * ausdrücklich INNERHALB des Klick-Handlers.
 *
 * Wird an zwei Stellen aufgerufen: beim Start mit bereits gültiger Session, und
 * nach einer frischen Anmeldung (ui.js authSubmit) — dort kommt der angemeldete
 * Nutzer als Argument, weil window.currentUser sonst erst in handleLogin gesetzt
 * würde und finishStartup zurück auf den Login-Screen schicken würde.
 */
export function showStartGate(user) {
  if (user) window.currentUser = user;
  if (_gateOpen) return;   // SIGNED_IN und die Anmeldung melden sich beide
  showScreen('loading-screen');
  const startBtn = document.getElementById('loading-start-btn');
  if (!startBtn) { bootWork().then(() => finishStartup()); return; }
  _gateOpen = true;
  startBtn.style.display = 'none';
  startBtn.onclick = null;
  _setRing(true);
  setProgress(5, 'Es geht los…');
  bootWork().then(() => {
    _setRing(false);
    startBtn.disabled = false;
    startBtn.style.display = '';
    startBtn.onclick = onStart;
  });
  async function onStart() {
    startBtn.onclick = null;   // ein zweites Tippen startet nichts doppelt
    _gateOpen = false;
    // ── alles hier ist synchron in der Geste ──
    // iOS: Audio-Session EINMAL auf 'play-and-record' (Web Audio Session API, Safari
    // 16.4+). Erlaubt Aufnahme dauerhaft (Vosk bleibt funktionsfähig) UND spielt Ton
    // über den Stumm-Schalter → Sounds/TTS auch lautlos in JEDEM Modus, OHNE Mic-Prompt
    // am Start (der kommt erst im Aussprache-Modus via warmIosMic in _launchGame).
    // NIE auf 'playback' umschalten — das verbot vorher das Mic → Erkennung tot. iOS-only.
    try { if (navigator.audioSession) navigator.audioSession.type = 'play-and-record'; } catch(e) {}
    // SFX sofort in der Geste entsperren (sonst Sounds erst nach 1-2 Runden).
    try { primeSfx(); } catch(e) {}
    // Musik (SW-5): spielt nur, wenn die Regler im Profil über 0 stehen.
    try { startMusicSync(); } catch(e) { console.warn('[startup] Music unlock failed:', e); }
    // TTS-Warmup in der Geste anstoßen, aber nicht abwarten: es kostet bis zu 3,5 s
    // (bis 1,5 s Stimmen-Poll + bis 2 s Warmup). Bis im Spiel das erste Wort fällt,
    // ist es längst fertig — speakWord geht ohnehin über _withVoices, das notfalls
    // selbst wartet.
    try { _initTTS(); } catch(e) {}
    try { warmTTS().catch(() => {}); } catch(e) {}
    await finishStartup();
  }
}

// Die eigentliche Ladearbeit — läuft VOR dem Knopf und meldet echte Schritte.
async function bootWork() {
  setProgress(12, 'Sounds werden geladen…');
  try { _sfx(); } catch(e) {}

  setProgress(25, 'Musik wird vorbereitet…');
  // Menümusik (2,5 MB) im Hintergrund ganz holen, nicht abwarten. Ist sie bis zum
  // Start-Knopf da, spielt sie aus dem Speicher, sonst gestreamt.
  try { musikVorladen(); } catch(e) { console.warn('[Startup] Musik:', e); }

  setProgress(40, 'Mikrofon wird vorbereitet…');
  try {
    if (navigator.mediaDevices && navigator.permissions) {
      await navigator.permissions.query({ name: 'microphone' }).catch(() => {});
    }
  } catch(e) {}

  // Kein resolveSession() mehr hier — die Session steht bereits, sie wird jetzt VOR
  // dem Button ermittelt (sonst käme der Login erst nach dem Tippen).
  // Den Spielstand übernimmt nach dem Tippen handleLogin (spielstandVorladen, ui.js).
  setProgress(60, 'Dein Fortschritt wird geladen…');
  if (window.currentUser && !_pendingRecovery) {
    // Die Bilder der Schmiede entstehen, während das Netz antwortet (aus dem Stand auf dem
    // Gerät); mit dem geladenen Stand werden dann die drei Reiter fertig gezeichnet.
    const bilder = window.SD?.playerName ? werkeVorbereiten().catch(() => {}) : null;
    try { await spielstandVorladen(window.currentUser); } catch(e) {}
    setProgress(85, 'Dein Fortschritt wird geladen…');
    try { await bilder; await reiterVorbereiten(); } catch(e) { console.warn('[Startup] Reiter:', e); }
  }
  setProgress(100, 'Bereit!');
}

// Auth-Session aus Cache laden (funktioniert auch offline wenn vorher eingeloggt).
// Gedeckelt: bei abgelaufenem Token versucht getSession() einen Token-Refresh übers
// Netz. Über ein totes oder zähes Netz (Hotel-WLAN, kein Empfang) kann das hängen —
// und der Boot stünde still. Nach dem Timeout lesen wir die gespeicherte Session
// direkt aus dem localStorage, damit ein offline gestartetes Kind NICHT auf dem
// Login-Screen landet, obwohl es angemeldet ist.
async function resolveSession() {
  if (navigator.onLine === false) {
    // Offline gar nicht erst fragen — das kostet 0 ms statt in den Timeout unten zu
    // laufen. Gemessen hat genau das den Offline-Start um 5 s verzögert.
    window.currentUser = cachedSessionUser();
    console.log('[Startup] Offline — Session aus dem lokalen Speicher:', !!window.currentUser);
  } else {
    try {
      // Timeout für den fiesen Zwischenfall: Verbindung "da", aber tot (Hotel-WLAN,
      // ein Balken, Captive Portal) — da meldet navigator.onLine weiterhin true.
      const TIMEOUT = Symbol('timeout');
      const res = await Promise.race([
        supabase.auth.getSession().then(r => r?.data?.session ?? null),
        // 2,5 s wie der Netz-Deckel im Service Worker. Greift der Timeout, gilt die
        // lokal gespeicherte Session — das Kind bleibt angemeldet und kommt ins Menü;
        // den echten Cloud-Stand holt handleLogin() danach mit eigenem Retry nach.
        new Promise(r => setTimeout(() => r(TIMEOUT), 2500)),
      ]);
      if (res === TIMEOUT) {
        window.currentUser = cachedSessionUser();
        console.warn('[Startup] getSession Timeout — Session aus dem lokalen Speicher:', !!window.currentUser);
      } else {
        window.currentUser = res?.user ?? null;
      }
    } catch(e) {
      window.currentUser = cachedSessionUser();
      console.warn('[startup] getSession fehlgeschlagen:', e && e.message);
    }
  }
  console.log('[Startup] Auth-Resolved:', performance.now().toFixed(0) + 'ms —', window.currentUser ? 'eingeloggt' : 'nicht eingeloggt');
}

export async function finishStartup() {
  _startupComplete = true;
  console.log('[Startup] App-Ready:', performance.now().toFixed(0) + 'ms');

  // Vosk wird NICHT hier angestoßen — finishStartup läuft direkt beim Tippen des
  // "Los geht's"-Buttons, also genau dann, wenn der Cloud-Load und der Aufbau aller
  // Elemente laufen. Der Anstoß sitzt am Ende von _finishLoginUI (ui.js), wenn die
  // Oberfläche steht.

  if (_pendingRecovery) {
    showNewPasswordScreen();
    return;
  }
  if (!window.currentUser) {
    showScreen('auth-screen');
    return;
  }
  await handleLogin(window.currentUser);
}

window.addEventListener('load', () => startupSequence());
