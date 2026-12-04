// VERSION kommt aus dem ?v der Registrierungs-URL (pwa.js: register('sw.js?v='+APP_VERSION)).
// self.location enthält diesen Query → eine Quelle der Wahrheit (config.js APP_VERSION).
// Fallback nur, falls sw.js je ohne Query geladen wird.
const VERSION = new URL(self.location.href).searchParams.get('v') || 'v4';
const CACHE = 'english-stars-' + VERSION;

// ── Zweiter, NICHT versionierter Cache für die großen Brocken ──
// Vosk-Modell (41 MB), vosk.js (5,6 MB) und die Musik hingen bisher im
// versionierten Cache — und activate() löscht bei jedem APP_VERSION-Bump alles
// außer der aktuellen Version. Damit hat JEDER Deploy dem Kind rund 47 MB
// erneutes Herunterladen aufgezwungen: genau das, was nach dem ersten
// Online-Start eigentlich liegen bleiben soll. Diese Dateien sind zudem über
// ihren Dateinamen versioniert (vosk-model-small-en-us-0.15.tar.gz), ändern sich
// also nicht stillschweigend.
// ACHTUNG: Wird vendor/vosk.js je neu gevendort, muss STATIC_CACHE umbenannt
// werden — sonst bleibt die alte Kopie ewig liegen.
const STATIC_CACHE = 'english-stars-static-v1';
// Texterkennung (Scan): vendor/ort-<version>/ und models/paddle-v5/ — Ordner tragen
// die Version, beim Wechsel also neuen Ordnernamen nehmen.
const STATIC_RE = /\/(models|music|arena)\/|\/vendor\/vosk\.js$|\/vendor\/ort-/;

// ── App-Shell ──
// ALLES was zum Starten nötig ist. Vorher standen hier nur HTML/Manifest/Icons und
// KEINE Zeile App-Code — offline war damit Glückssache: es funktionierte nur, wenn
// jede der 30+ Moduldateien vorher zufällig schon einmal online geladen worden war.
// Neue Module hier ergänzen. Nicht gelistete Dateien landen weiterhin nach dem
// ersten erfolgreichen Laden im Cache, sind aber eben nicht garantiert da.
// BEWUSST NICHT hier: vendor/vosk.js (5,6 MB), models/ (41 MB), music/*.mp3 (ganz geladen von audio.js) — die
// würden bei jedem Versionssprung neu gezogen. Sie kommen cache-first bei Bedarf.
const PRECACHE = [
  './', './index.html', './manifest.json',
  './icons/icon-192.png', './icons/icon-512.png', './icons/maskable-512.png', './icons/favicon-32.png',
  './vondu-logo.svg', './vondu-wordmark.svg',
  './src/style.css', './src/main.js',
  './vendor/supabase-js.esm.js',
  './src/modules/audio.js', './src/modules/auth.js', './src/modules/avatar.js',
  './src/modules/campaign-balance.js', './src/modules/campaign-equipment.js',
  './src/modules/campaign-fight.js', './src/modules/campaign.js', './src/modules/config.js',
  // Feuerprobe (Spiel + Töne) — campaign.js importiert beide statisch.
  './src/modules/campaign-feuer.js', './src/modules/feuer-ton.js',
  './src/modules/decks.js', './src/modules/default-decks.js', './src/modules/dialog.js',
  './src/modules/friends.js', './src/modules/game.js', './src/modules/irregular-game.js',
  './src/modules/irregular-verbs.js', './src/modules/lazyload.js',
  './src/modules/minigame-echo.js', './src/modules/minigame-letterstorm.js', './src/modules/minigame-karte.js',
  './src/modules/minigame-meteors.js', './src/modules/minigame-truefalse.js',
  './src/modules/pixel-icons.js', './src/modules/wochenfeuer.js',
  // Dungeon-Gegner (Pastell-Redesign). campaign-fight.js importiert sie statisch,
  // also müssen sie mit in den Precache — sonst steht ein frisch installiertes,
  // sofort offline genutztes Gerät ohne Gegner da.
  './src/modules/pixel-enemies-dungeon.js', './src/modules/enemies.js',
  // Neue Figur + ihre Anbindung (Phase 4). avatar.js laedt sie statisch, also
  // gehoeren sie in den Precache.
  './src/modules/pixel-hero-fine.js', './src/modules/hero.js',
  // Gegenstände, Kampfplätze, Lagerfeuer (Phase 5) und Kampf-Animationen
  // (Phase 6) — alle statisch importiert, fehlten bisher hier.
  './src/modules/pixel-world-fine.js', './src/modules/world.js', './src/modules/pixel-anim.js',
  // Stärkere Gold-Bilder für Talisman und Ring (F-99) — world.js importiert sie statisch.
  './src/modules/schmuck-gold.js', './src/modules/raum.js',
  // UI-Animationen (Phase 7): Modul aus dem Handoff + gemeinsamer Takt.
  './src/modules/ui-anim.js', './src/modules/ui-takt.js',
  './src/modules/klapp-anim.js', './src/modules/unschaerfe.js', './src/modules/bilder-wache.js',
  // App-Tour (Phase 7b) — ui.js importiert sie statisch.
  './src/modules/tour.js',
  './src/modules/pwa.js', './src/modules/scan-bild.js', './src/modules/scan-zuschnitt.js', './src/modules/scan-paddle.js',
  './src/modules/screen-shell.js',
  // Wort- und Namensprüfung beim Anlegen (Wortlisten unter models/woerter-v1/).
  './src/modules/pruefen.js', './src/modules/wortpruefung.js', './src/modules/wortpruefung-daten.js',
  './src/modules/wortpruefung-worker.js', './src/modules/namenpruefung.js', './src/modules/uebersetzung.js',
  './src/modules/speech.js', './src/modules/startup.js', './src/modules/stats.js',
  './src/modules/storage.js', './src/modules/supabase.js', './src/modules/sync.js',
  './src/modules/ui.js', './src/modules/vocab.js',
];

// Kampfplätze als fertige Bilder (Update 1, zusammen 1,7 MB) — vorher kamen sie
// aus pixel-world-fine.js und waren damit immer offline da. Rang 9 (24.11.2026):
// Sie lagen im Versions-Cache und wurden so bei jedem Deploy neu geholt; hatte der
// Browser seinen HTTP-Cache geleert (iOS, knapper Speicher), waren das jedes Mal
// 1,7 MB. Jetzt liegen sie im STATIC_CACHE, und install fragt nur nach, ob sich die
// Datei geändert hat (ETag) — ein neu gezeichnetes Bild kommt trotzdem an.
const PRECACHE_DAUERHAFT = [
  './arena/A_wiese.png', './arena/A_abend.png', './arena/A_kerker.png',
  './arena/A_kristall.png', './arena/A_vulkan.png', './arena/A_friedhof.png',
];

// Deckel je Precache-Datei (SW-3): eine hängende Anfrage hielt install beliebig lange offen.
const PRECACHE_TIMEOUT = 30000;

self.addEventListener('install', e => {
  // cache:'reload' beim Precache → der neue SW holt die Shell frisch vom Netz,
  // nicht aus dem HTTP-Cache des Browsers. Sonst könnte er beim Install eine stale
  // Datei in seinen eigenen Cache schreiben.
  //
  // Einzeln statt addAll(): addAll ist ATOMAR — eine einzige fehlende Datei hätte
  // den kompletten Precache verworfen, und das bisherige .catch(()=>{}) hat genau
  // das stillschweigend geschluckt. Jetzt fehlt im Zweifel eine Datei statt aller.
  //
  // SW-3 (24.11.2026): Brach das Netz mitten im Update ab, stand trotzdem ein neuer
  // SW mit halbem Cache da, und activate() löschte den vollständigen alten → der
  // nächste Offline-Start scheiterte an fehlenden Modulen. Jetzt: Netzfehler oder
  // Zeitüberschreitung (nach einem zweiten Versuch) lassen die Installation
  // scheitern — der alte SW bleibt samt Cache, der Browser versucht es beim
  // nächsten Start erneut. Eine Datei, die der Server dauerhaft nicht hat (HTTP-
  // Fehler), blockiert das Update dagegen nicht, sonst hinge die App ewig fest.
  e.waitUntil(Promise.all([caches.open(CACHE), caches.open(STATIC_CACHE)]).then(async ([c, sc]) => {
    const hole = async (u, dauerhaft) => {
      const ab = new AbortController();
      const t = setTimeout(() => ab.abort(), PRECACHE_TIMEOUT);
      // 'no-cache' statt 'reload': beides fragt beim Server nach (keine stale Datei
      // im Precache), aber 'no-cache' erlaubt ein 304. Mit 'reload' lud der neue SW
      // bei JEDEM Versionssprung alle 42 Dateien komplett neu — obwohl die Seite sie
      // Sekunden vorher schon geholt hatte. Gemessen: jede Shell-Datei zweimal.
      // Dauerhafte Dateien: selbst nachfragen (If-None-Match aus dem STATIC_CACHE),
      // dann reicht der Browser das 304 durch und nichts wird neu übertragen.
      try {
        const alt = dauerhaft ? await sc.match(u) : null;
        const etag = alt && alt.headers.get('ETag'), lm = alt && alt.headers.get('Last-Modified');
        const headers = etag ? { 'If-None-Match': etag } : lm ? { 'If-Modified-Since': lm } : {};
        const r = await fetch(new Request(u, { cache: alt ? 'no-store' : 'no-cache', headers, signal: ab.signal }));
        if (alt && r.status === 304) return;
        if (!r.ok) { const f = new Error(u + ' → HTTP ' + r.status); f.dauerhaft = true; throw f; }
        await (dauerhaft ? sc : c).put(u, r);
      } finally { clearTimeout(t); }
    };
    const results = await Promise.allSettled([
      ...PRECACHE.map(u => [u, false]), ...PRECACHE_DAUERHAFT.map(u => [u, true]),
    ].map(async ([u, d]) => {
      try { await hole(u, d); }
      catch (err) { if (err && err.dauerhaft) throw err; await hole(u, d); }   // ein zweiter Versuch
    }));
    const failed = results.filter(r => r.status === 'rejected');
    const netz = failed.filter(f => !(f.reason && f.reason.dauerhaft));
    if (netz.length) {
      throw new Error('[SW] Precache abgebrochen (' + netz.length + '/' + (PRECACHE.length + PRECACHE_DAUERHAFT.length) + ' ohne Netz) — alter Stand bleibt');
    }
    if (failed.length) {
      console.warn('[SW] Precache unvollständig (' + failed.length + '/' + (PRECACHE.length + PRECACHE_DAUERHAFT.length) + '):',
        failed.map(f => f.reason && f.reason.message));
    } else {
      console.log('[SW] Precache vollständig:', PRECACHE.length, 'Dateien —', CACHE);
    }
  }));
});

self.addEventListener('activate', e => {
  // Alte Versions-Caches löschen — purged u.a. den alten v3.35-Cache.
  // STATIC_CACHE bleibt bewusst stehen: dort liegen Vosk-Modell, vosk.js und
  // Musik, die nicht an APP_VERSION hängen und nach dem ersten Online-Start
  // liegen bleiben sollen (sonst 47 MB Nachschlag bei jedem Deploy).
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys
      .filter(k => k !== CACHE && k !== STATIC_CACHE)
      .map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// Höre auf "skipWaiting"-Nachrichten von der Seite
self.addEventListener('message', e => {
  if (e.data && e.data.action === 'skipWaiting') self.skipWaiting();
});

// Cache-first geeignet für große/statische Assets, die sich pro Deploy NICHT ändern:
// Vosk-Modell (.tar.gz), Bilder, Fonts, Audio — plus alle Cross-Origin-Libs (CDN).
const CACHE_FIRST_RE = /\.(tar\.gz|png|jpe?g|gif|svg|webp|ico|woff2?|ttf|otf|eot|mp3|wav)$/i;
// vendor/ ebenfalls cache-first: gevendorte Libs ändern sich nur, wenn
// scripts/vendor.mjs neu läuft — und dann hebt der APP_VERSION-Bump ohnehin den
// Cache-Namen, wodurch activate() den alten Stand komplett wegräumt.
const VENDOR_RE = /\/vendor\//;

// Deckel fürs Netz: online kommt ein frischer Deploy weiterhin sofort an, aber ein
// totes oder zähes Netz kostet nie mehr als das. Vorher gab es KEINEN Timeout —
// offline hing jeder einzelne Request am Netzwerk-Stack, bei 30+ Dateien pro Start.
const NET_TIMEOUT = 2500;
// SW-1: Kam die Seite aus dem Netz, warten ihre Dateien bis zu diesem Deckel aufs Netz.
const NET_TIMEOUT_NETZ = 15000;

// ── Stand je Start (SW-1) ──
// Vorher lief jede Datei einzeln gegen den 2,5-s-Deckel: Nach einem Update kamen
// kleine Dateien neu aus dem Netz, große alt aus dem Cache — ein Mischzustand, der
// den Modulgraphen brechen kann (Ladescreen bleibt stehen). Jetzt entscheidet die
// Seite (Navigation) für ihren ganzen Start: kam sie aus dem Netz, kommen auch ihre
// Dateien aus dem Netz; kam sie aus dem Cache, kommen auch ihre Dateien aus dem Cache.
// Schlüssel: clientId der Seite. Unbekannte Clients (Worker, SW zwischendurch neu
// gestartet) bekommen das bisherige Verhalten.
const _seitenStand = new Map();   // clientId → { quelle: 'netz' | 'cache', t }
function _standMerken(clientId, quelle) {
  if (!clientId) return;
  const jetzt = Date.now();
  for (const [k, v] of _seitenStand) if (jetzt - v.t > 10 * 60 * 1000) _seitenStand.delete(k);
  _seitenStand.set(clientId, { quelle, t: jetzt });
}
function _mitDeckel(p, ms) {
  return Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('sw-timeout')), ms))]);
}

self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);

  // Supabase-API (Auth/REST/Realtime) NIEMALS cachen — immer frisch vom Netz.
  // Sonst landet jeder GET (profiles/decks/word_stats …) im cache-first-Zweig
  // (cross-origin) und der SW liefert beim normalen Reload veraltete Daten zurück
  // (nur Hard-Reload umging das). Writes (POST/PATCH) sind ohnehin GET-gefiltert.
  // cache:'no-store' → auch der HTTP-Cache wird umgangen. Offline → fetch schlägt
  // fehl → cloudLoad 'failed' → lokaler Cache (window.SD) greift als Fallback.
  if (url.hostname.endsWith('.supabase.co')) {
    e.respondWith(fetch(e.request, { cache: 'no-store' }));
    return;
  }

  // Alte URL → neue URL umleiten
  if (url.pathname.endsWith('/english_stars_v2.html')) {
    e.respondWith(Response.redirect(url.pathname.replace('english_stars_v2.html','index.html'), 302));
    return;
  }

  const sameOrigin = url.origin === self.location.origin;
  // Network-first NUR für same-origin App-Code/Shell (HTML, JS, CSS, manifest, JSON):
  // damit Deploy-Updates online sofort ankommen — kein Boot-Cache-Wipe mehr nötig.
  // Cross-Origin (CDN-Libs), vendor/ + große statische Assets bleiben cache-first.
  const networkFirst = sameOrigin && !CACHE_FIRST_RE.test(url.pathname) && !VENDOR_RE.test(url.pathname) && !STATIC_RE.test(url.pathname);

  if (networkFirst) {
    e.respondWith(appCodeResponse(e));
    return;
  }

  // Cache-first für Rest (Modell, Bilder, Fonts, Audio, vendor/, CDN).
  // Große versionsunabhängige Dateien landen im STATIC_CACHE, der Deploys überlebt.
  e.respondWith(staticResponse(e.request, STATIC_RE.test(url.pathname) ? STATIC_CACHE : CACHE));
});

async function staticResponse(request, cacheName) {
  const cached = await caches.match(request);
  if (cached) return cached;
  try {
    const r = await fetch(request);
    if (r.ok && r.status === 200) {
      const clone = r.clone();
      caches.open(cacheName).then(c => c.put(request, clone)).catch(()=>{});
    }
    return r;
  } catch(e) {
    const fallback = await caches.match(request);
    if (fallback) return fallback;
    return Response.error();
  }
}

/**
 * App-Code: Netz zuerst, aber mit Zeitlimit und verlässlichem Cache-Fallback.
 *
 * cache:'no-cache' statt des früheren 'reload': beides erzwingt die Rückfrage beim
 * Server (ein frischer Deploy ist also weiterhin sofort da), aber 'no-cache' erlaubt
 * eine 304-Antwort — der Inhalt wird nur bei echter Änderung neu übertragen.
 * 'reload' lud JEDE Datei bei JEDEM Start komplett neu: 30+ Volldownloads pro
 * App-Start, auf Mobilfunk der Hauptgrund für die lange Startzeit.
 */
async function appCodeResponse(e) {
  const request = e.request;
  const cache = await caches.open(CACHE);
  const seite = request.mode === 'navigate';
  const quelle = seite ? null : (_seitenStand.get(e.clientId) || {}).quelle;

  // Läuft unabhängig vom Timeout weiter und aktualisiert den Cache, auch wenn wir
  // unten schon aus dem Cache geantwortet haben → der nächste Start ist dann frisch.
  const net = fetch(request, { cache: 'no-cache' }).then(r => {
    if (r && r.ok) cache.put(request, r.clone()).catch(()=>{});
    return r;
  });
  net.catch(()=>{});   // keine unhandled rejection, wenn der Timeout zuerst greift

  // Seite kam aus dem Cache → ihre Dateien auch (gleicher Stand). Das Netz oben
  // frischt im Hintergrund auf, der nächste Start ist dann aktuell.
  if (quelle === 'cache') {
    const cached = await cache.match(request);
    if (cached) return cached;
    return net.catch(() => Response.error());   // nicht im Cache: aufs Netz warten (SW-2)
  }

  let r = null, zeitUm = false;
  try {
    r = await _mitDeckel(net, quelle === 'netz' ? NET_TIMEOUT_NETZ : NET_TIMEOUT);
  } catch (err) {
    zeitUm = !!err && err.message === 'sw-timeout';
  }
  if (r && r.ok) {
    if (seite) _standMerken(e.resultingClientId, 'netz');
    return r;
  }
  if (r) {
    // 404/500: ein brauchbarer Cache-Eintrag ist besser als eine Fehlerseite
    const fallback = await cache.match(request);
    if (fallback && seite) _standMerken(e.resultingClientId, 'cache');
    return fallback || r;
  }
  // Netz gescheitert oder Zeit um.
  let cached = await cache.match(request);
  // Navigation ohne passenden Eintrag → App-Shell ausliefern.
  // (Vorher stand hier `r || caches.match(...) || caches.match(...)` — caches.match
  // liefert ein PROMISE, das ist immer truthy, der letzte Zweig war toter Code und
  // im Fehlerfall ging `undefined` an respondWith → Ladefehler statt Fallback.)
  if (!cached && seite) cached = (await cache.match('./index.html')) || (await cache.match('./'));
  if (cached) {
    if (seite) _standMerken(e.resultingClientId, 'cache');
    return cached;
  }
  // SW-2: Nur die Zeit ist um und es gibt keinen Cache-Eintrag (z. B. ein neues Modul
  // im ersten Start nach einem Update) → weiter aufs Netz warten statt Fehler.
  if (zeitUm) {
    try {
      const spaet = await net;
      if (seite && spaet && spaet.ok) _standMerken(e.resultingClientId, 'netz');
      return spaet;
    } catch (err) {}
  }
  return Response.error();
}
