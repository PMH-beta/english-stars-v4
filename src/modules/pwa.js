// src/modules/pwa.js
import { isIOS, isStandalone, inStoreApp, APP_VERSION } from './config.js';
import { iconHTML } from './pixel-icons.js';

let _pwaPrompt = null;

function isMacSafari() {
  const ua = navigator.userAgent;
  return ua.indexOf('Mac') !== -1 && ua.indexOf('Safari') !== -1
    && ua.indexOf('Chrome') === -1 && !isIOS();
}

// ── App installieren: 9.2 „Hol mich auf deinen Startbildschirm!" (F-20, F-61) ──
// Das Popup kommt im Browser jeden 3. Start (3., 6., 9. …), bis „Nicht mehr
// anzeigen" angehakt oder die App installiert ist. Zähler und Haken liegen nur
// auf diesem Gerät (localStorage, nicht in der Cloud). Dazu die Karte „App
// installieren" im Profil (pwaInstall). Inhalt je Gerät:
//   · iPhone/iPad: Anleitung Teilen → „Zum Home-Bildschirm" (Entwurf 9.2),
//   · bietet der Browser seinen Installations-Dialog an (Android, Chrome/Edge am
//     Computer): Knopf „Jetzt installieren",
//   · sonst die kurze Anleitung ⋮ → „App installieren" (Mac-Safari: Datei → Dock).
const START_SK = 'es_starts', AUS_SK = 'es_install_aus';
let _startZahl = 0;          // dieser Start im Browser (0 = installierte App)
let _hinweisGezeigt = false; // höchstens einmal je Start
let _popupNeu = null;        // offenes Popup neu zeichnen, wenn der Browser-Dialog nachkommt
try {
  if (!isStandalone()) {
    _startZahl = (parseInt(localStorage.getItem(START_SK) || '0', 10) || 0) + 1;
    localStorage.setItem(START_SK, String(_startZahl));
  }
} catch (e) {}

/** Nur im Browser gibt es etwas zu installieren (Karte im Profil). */
export const installMoeglich = () => !isStandalone();

/** Menü: jeden 3. Start das Popup, solange es nicht abbestellt ist. */
export function installHinweisEinmal() {
  if (_hinweisGezeigt || isStandalone() || _startZahl < 3 || _startZahl % 3 !== 0) return;
  try { if (localStorage.getItem(AUS_SK)) return; } catch (e) { return; }
  _hinweisGezeigt = true;
  _installPopup(true);
}

/** Profil „App installieren": Dialog des Browsers, sonst die Anleitung. */
export function pwaInstall() {
  if (_pwaPrompt) _browserDialog();
  else _installPopup(false);
}

function _browserDialog() {
  const p = _pwaPrompt;
  if (!p) return;
  p.prompt();
  p.userChoice.then(() => { _pwaPrompt = null; }).catch(() => {});
}

function _installPopup(automatisch) {
  const ov = document.createElement('div');
  ov.className = 'p-dlg-grund p-ih-grund';
  let aus = false;
  const schritte = (a, iconA, b) => `<div class="p-ih-schritte">
      <div class="p-ih-schritt"><span class="p-ih-nr">1</span><span class="p-ih-text">${a}</span>${iconA ? iconHTML(iconA, 14) : ''}</div>
      <div class="p-ih-schritt"><span class="p-ih-nr">2</span><span class="p-ih-text">${b}</span>${iconHTML('check', 14)}</div>
    </div>`;
  const zeichnen = () => {
    const dialog = !isIOS() && !!_pwaPrompt;
    const mitte = isIOS() ? schritte('Tippe unten auf Teilen', 'install', '„Zum Home-Bildschirm“')
      : dialog ? ''
        : isMacSafari() ? schritte('Menüleiste: „Datei“', null, '„Zum Dock hinzufügen …“')
          : schritte('Tippe oben rechts auf ⋮', null, '„App installieren“');
    ov.innerHTML = `<div class="p-dlg-karte p-ih-karte">
      <div class="p-ih-kopf"><img src="vondu-logo.svg" alt="Vondu" width="56" height="54" data-ui="bob" data-a="1">
        <div class="p-ih-titel">Hol mich auf deinen Startbildschirm!</div></div>
      ${mitte}
      ${automatisch ? `<button class="p-ih-aus${aus ? ' is-an' : ''}" aria-pressed="${aus}"><span class="p-ih-haken">${iconHTML('checkLight', 14)}</span>Nicht mehr anzeigen</button>` : ''}
      <div class="p-ih-knoepfe"><button class="p-ih-btn p-ih-btn--spaeter">Später</button><button class="p-ih-btn p-ih-btn--ok">${dialog ? 'Jetzt installieren' : 'Verstanden'}</button></div>
    </div>`;
    ov.querySelector('.p-ih-aus')?.addEventListener('click', () => { aus = !aus; zeichnen(); });
    ov.querySelector('.p-ih-btn--spaeter').addEventListener('click', () => schliessen(false));
    ov.querySelector('.p-ih-btn--ok').addEventListener('click', () => schliessen(dialog));
  };
  const schliessen = (installieren) => {
    if (aus) { try { localStorage.setItem(AUS_SK, '1'); } catch (e) {} }
    _popupNeu = null;
    ov.remove();
    if (installieren) _browserDialog();
  };
  zeichnen();
  _popupNeu = () => { if (ov.isConnected) zeichnen(); };
  document.body.appendChild(ov);
}

/**
 * Dauerhaften Speicher anfordern.
 *
 * Der Cache-Speicher ist sonst "best effort": wird der Platz auf dem Gerät knapp,
 * darf der Browser die komplette Origin wegräumen — also Vosk-Modell (41 MB),
 * vendor/vosk.js, Musik UND die vorgecachte App-Shell. Damit wäre die App offline
 * wieder tot, obwohl sie vorher online war. Genau das soll liegen bleiben.
 *
 * Chrome/Android gewährt das installierten PWAs in der Regel still, Safari ebenso
 * für Home-Screen-Apps. Ein "nein" ist folgenlos — dann verhält sich der Speicher
 * wie bisher. Firefox kann einen Dialog zeigen; deshalb erst nach dem Laden.
 */
async function requestPersistentStorage() {
  try {
    if (!navigator.storage || !navigator.storage.persist) return;
    if (await navigator.storage.persisted()) {
      console.log('[Storage] bereits dauerhaft');
    } else {
      const granted = await navigator.storage.persist();
      console.log('[Storage] dauerhaft:', granted ? 'ja' : 'nein (bleibt best effort)');
    }
    // Zum Nachsehen, ob Modell und Shell wirklich liegen: erwartet ~47 MB+
    if (navigator.storage.estimate) {
      const { usage, quota } = await navigator.storage.estimate();
      console.log('[Storage] belegt:', Math.round((usage||0)/1048576) + ' MB von ' + Math.round((quota||0)/1048576) + ' MB');
    }
  } catch(e) { console.warn('[Storage] persist fehlgeschlagen:', e && e.message); }
}

// ── Service Worker und neue Stände (SW-4/SW-6, 09.12.2026) ──
// Die App startet aus dem gespeicherten Stand (sw.js). Ob es einen neueren gibt,
// sieht sie im Hintergrund nach: kurz nach dem Start und beim Zurückkommen in die
// App (höchstens alle 10 min). Einen neueren Stand lädt sein eigener SW komplett
// herunter; der nächste Start nimmt ihn (sw.js seitenAntwort).
// SW-6 „Dauerläufer“ (App wird tagelang nie neu gestartet): Wer nach mindestens
// 30 min zurückkommt und einen fertig geladenen neuen Stand hat, startet neu, aber
// nur, wenn gerade nichts läuft (kein Spiel, Kampf, Dialog, Scan).
const PRUEF_ABSTAND = 10 * 60 * 1000;
const DAUERLAEUFER_MS = 30 * 60 * 1000;
const _swV = w => { try { return (w && new URL(w.scriptURL).searchParams.get('v')) || null; } catch (e) { return null; } };
// 'v4.0.610' > 'v4.0.609'? Zahl für Zahl.
function _vNeuer(a, b) {
  if (!a) return false;
  if (!b) return true;
  const x = a.replace(/^v/, '').split('.').map(Number), y = b.replace(/^v/, '').split('.').map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] || 0) - (y[i] || 0);
    if (d) return d > 0;
  }
  return false;
}
function _beschaeftigt() {
  return document.body.classList.contains('in-game')
    || document.documentElement.classList.contains('popup-offen')
    || !!document.getElementById('cf-overlay')
    || ['scan-screen', 'review-screen'].some(id => {
         const el = document.getElementById(id);
         return el && el.style.display !== 'none';
       });
}

let _letztePruefung = 0;
async function _neuenStandSuchen(reg) {
  if (!reg || navigator.onLine === false) return;
  if (Date.now() - _letztePruefung < PRUEF_ABSTAND) return;
  _letztePruefung = Date.now();
  try {
    // ?stand=… lässt sw.js durch: direkt vom Server, an keinem Cache vorbei.
    const r = await fetch('./src/modules/config.js?stand=' + Date.now(), { cache: 'no-store' });
    if (!r.ok) return;
    const m = (await r.text()).match(/APP_VERSION\s*=\s*['"](v\d+\.\d+\.\d+)['"]/);
    const v = m && m[1];
    // Nur echt neuere Stände, und nicht noch einmal, was schon lädt oder wartet.
    const neuester = reg.installing || reg.waiting || reg.active;
    if (!_vNeuer(v, APP_VERSION) || !_vNeuer(v, _swV(neuester))) return;
    console.log('[SW] neuer Stand', v, '— lädt im Hintergrund, gilt ab dem nächsten Start');
    await navigator.serviceWorker.register('sw.js?v=' + v);
  } catch (e) { /* offline oder Server weg: beim nächsten Mal */ }
}

// ── Store-App: derselbe neue Stand, ohne neue Installation (24.12.2026) ──
// (Nutzer: „dass sich mit einem Kommando alle 3 Sachen immer anpassen“.) Was auf der Webseite
// liegt, holt sich auch die App: Stand.java vergleicht app/stand.json und lädt nur geänderte
// Dateien. Ist der neue Stand da, während noch der Ladescreen steht, gilt er sofort, sonst ab
// dem nächsten Start oder nach einer Pause wie beim Dauerläufer oben.
function _standInDerApp() {
  const Stand = window.Capacitor.registerPlugin('Stand');
  const seit = performance.now();
  const sichtbar = (id) => !!document.getElementById(id)?.offsetWidth;
  let bereit = false, sucht = false;
  const suchen = async () => {
    if (sucht || navigator.onLine === false) return;
    sucht = true;
    _letztePruefung = Date.now();
    try {
      const { status } = await Stand.pruefen();
      bereit = status === 'bereit';
      if (status !== 'aktuell') console.log('[Stand]', status);
      if (bereit && sichtbar('loading-screen') && performance.now() - seit < 6000) await Stand.wechseln();
    } catch (e) { console.log('[Stand] später noch einmal:', e?.message); }
    sucht = false;
  };
  suchen();
  // Lebenszeichen: Der Stand ist gestartet, wenn der Start-Knopf oder ein Screen dahinter da ist.
  // Bleibt es aus, geht die App von selbst zum vorigen Stand zurück.
  const t = setInterval(() => {
    if (sichtbar('loading-screen') && !sichtbar('loading-start-btn')) return;
    if (![...document.querySelectorAll('.p-screen')].some((s) => s.offsetWidth)) return;
    clearInterval(t);
    Stand.bestaetigen().catch(() => {});
  }, 300);
  let verstecktSeit = 0;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { verstecktSeit = Date.now(); return; }
    const lange = verstecktSeit && Date.now() - verstecktSeit > DAUERLAEUFER_MS;
    verstecktSeit = 0;
    if (bereit && lange && !_beschaeftigt()) { Stand.wechseln().catch(() => {}); return; }
    if (Date.now() - _letztePruefung > PRUEF_ABSTAND) suchen();
  });
}
if (inStoreApp()) window.addEventListener('load', _standInDerApp);

if ('serviceWorker' in navigator && !inStoreApp()) {
  window.addEventListener('load', async () => {
    requestPersistentStorage();
    let reg = null;
    try {
      // Versions-Query koppelt den SW an APP_VERSION (sw.js leitet daraus seinen
      // Cache-Namen ab). NICHT neu registrieren, wenn schon ein neuerer Stand lädt
      // oder wartet — sonst würde diese (ältere) Seite ihn wieder verdrängen.
      reg = await navigator.serviceWorker.getRegistration();
      const neuester = reg && (reg.installing || reg.waiting || reg.active);
      if (!reg || !_vNeuer(_swV(neuester), APP_VERSION)) {
        reg = await navigator.serviceWorker.register('sw.js?v=' + APP_VERSION);
      }
    } catch (e) { console.warn('SW reg failed:', e); return; }
    if (!reg) return;   // z. B. Service Worker vom Browser gesperrt

    // Kein skipWaiting mehr (09.12.2026): Ein neuer SW übernimmt, sobald keine Seite
    // mehr offen ist. Bis dahin liefert der alte SW schon den neuen Stand aus (sw.js
    // seitenAntwort). Erzwungenes Übernehmen ließ in Chrome den nächsten Start hängen.

    let refreshing = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (refreshing) return;
      // Der neue SW gehört zu genau dem Stand, den diese Seite schon fährt: nichts
      // neu zu laden. Sonst warf das Neuladen beim ersten Start nach jedem neuen
      // Stand zurück auf „Los geht's“.
      try {
        const c = navigator.serviceWorker.controller;
        if (c && _swV(c) === APP_VERSION) return;
      } catch (e) {}
      refreshing = true;
      // Nicht mitten in Nutzung neuladen (Spiel/Scan/Review) — Reload aufschieben,
      // showMenu() führt ihn beim nächsten Menübesuch aus.
      if (_beschaeftigt()) { window._pendingReload = true; return; }
      window.location.reload();
    });

    // Nach dem Start nachsehen, wenn die App fertig geladen hat.
    setTimeout(() => _neuenStandSuchen(reg), 4000);
    let verstecktSeit = 0;
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) { verstecktSeit = Date.now(); return; }
      const lange = verstecktSeit && Date.now() - verstecktSeit > DAUERLAEUFER_MS;
      verstecktSeit = 0;
      const w = reg.waiting;
      if (lange && w && _vNeuer(_swV(w), APP_VERSION) && !_beschaeftigt()) {
        // Höchstens einmal je Stand versuchen (kann der Browser den Stand beim
        // Seitenaufruf nicht wechseln, gäbe es sonst bei jeder Rückkehr einen Neustart).
        try {
          if (sessionStorage.getItem('es_sw_neustart') === _swV(w)) return _neuenStandSuchen(reg);
          sessionStorage.setItem('es_sw_neustart', _swV(w));
        } catch (e) {}
        window.location.reload();
        return;
      }
      _neuenStandSuchen(reg);
    });
  });
}

// Installations-Dialog des Browsers merken (Android, Chrome/Edge am Computer) —
// „Jetzt installieren" im Popup und „Installieren" im Profil lösen ihn aus.
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  _pwaPrompt = e;
  if (_popupNeu) _popupNeu();   // offenes Popup bekommt den Knopf
});
