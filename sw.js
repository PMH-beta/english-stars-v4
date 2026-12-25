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
// './' steht nicht mehr drin (SW-7, 09.12.2026): Es war dieselbe Datei wie index.html
// und wurde doppelt geladen; Seitenaufrufe bekommen index.html (seitenAntwort).
const PRECACHE = [
  './index.html', './manifest.json',
  './icons/icon-192.png', './icons/icon-512.png', './icons/maskable-512.png', './icons/favicon-32.png', './icons/google-g.png',
  './vondu-logo.svg', './vondu-wordmark.svg',
  './src/style.css', './src/main.js', './fonts/nunito-latin.woff2', './fonts/nunito-latin-ext.woff2',
  './vendor/supabase-js.esm.js',
  './src/modules/audio.js', './src/modules/auth.js', './src/modules/avatar.js',
  './src/modules/campaign-balance.js', './src/modules/campaign-equipment.js',
  './src/modules/campaign-fight.js', './src/modules/campaign.js', './src/modules/config.js',
  // Feuerprobe (Spiel + Töne) — campaign.js importiert beide statisch.
  './src/modules/campaign-feuer.js', './src/modules/feuer-ton.js',
  // Wählen-Bühne (10.12.2026) — game.js importiert sie statisch.
  './src/modules/wahl-buehne.js', './src/modules/uebung-schwung.js', './src/modules/kampf-auftakt.js', './src/modules/feuer-spiele.js', './src/modules/minigame-wucht.js',
  './src/modules/decks.js', './src/modules/default-decks.js', './src/modules/dialog.js', './src/modules/konto.js', './src/modules/spielername.js',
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
  // Rüstungsteile von Formen ×3 (16.12.2026) — world.js importiert sie statisch.
  './src/modules/pixel-ruestung.js',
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
  './src/modules/speech.js', './src/modules/aussprache-pruefen.js', './src/modules/startup.js', './src/modules/stats.js',
  './src/modules/storage.js', './src/modules/supabase.js', './src/modules/sync.js',
  './src/modules/ui.js', './src/modules/vocab.js',
  // Fehlten seit LU-14/K2/30.11. (09.12.2026 gefunden): alle statisch importiert —
  // ohne sie startete ein frisch geladener Stand offline nicht.
  './src/modules/lernwoche.js', './src/modules/klappen.js',
  './src/modules/profil-statistik.js',
  './src/modules/schuljahr.js', './src/modules/schuljahr-ansicht.js', './src/modules/test-pause.js', './src/modules/entwurf.js', './src/modules/zusammen.js',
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
    // SW-4 (09.12.2026): Die App startet jetzt aus diesem Cache. Er muss deshalb
    // genau den Stand enthalten, für den dieser SW steht. Lieferte der Server
    // mitten im Deploy schon (oder noch) einen anderen Stand, scheitert die
    // Installation; die App versucht es beim nächsten Nachsehen erneut.
    const cfg = await c.match('./src/modules/config.js');
    const text = cfg ? await cfg.text() : '';
    if (VERSION !== 'v4' && !text.includes("'" + VERSION + "'")) {
      await caches.delete(CACHE);
      throw new Error('[SW] Server liefert nicht ' + VERSION + ' — Installation verworfen');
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

// ── Stand je Start (SW-1, seit SW-4 immer aus dem Speicher) ──
// Jede Seite startet mit EINEM vollständigen Stand: index.html und alle Dateien,
// die sie danach anfordert, kommen aus demselben Cache. Kein Mischzustand aus
// alten und neuen Modulen. Schlüssel: clientId der Seite → Name des Caches.
// Unbekannte Clients (Worker) bekommen den eigenen Cache dieses SW.
// Startet eine Seite mit einem NEUEREN Stand als diesem SW (seitenAntwort), steht
// die Zuordnung zusätzlich im SEITEN_CACHE: Der Browser beendet einen untätigen
// SW nach ~30 s, und ohne den Eintrag bekämen spätere Anfragen der Seite (z. B.
// nachgeladene Dateien) den eigenen, älteren Cache. activate() räumt ihn mit weg.
const SEITEN_CACHE = 'english-stars-seiten';
const _seitenStand = new Map();   // clientId → Name des Caches
const _seitenSchluessel = id => './__seite/' + encodeURIComponent(id);
async function _standMerken(clientId, name) {
  if (!clientId) return;
  _seitenStand.set(clientId, name);
  if (name === CACHE) return;
  try { await (await caches.open(SEITEN_CACHE)).put(_seitenSchluessel(clientId), new Response(name)); } catch (e) {}
}
async function _standVon(clientId) {
  if (!clientId) return CACHE;
  if (_seitenStand.has(clientId)) return _seitenStand.get(clientId);
  let name = CACHE;
  try {
    if (await caches.has(SEITEN_CACHE)) {
      const r = await (await caches.open(SEITEN_CACHE)).match(_seitenSchluessel(clientId));
      if (r) name = await r.text();
    }
  } catch (e) {}
  _seitenStand.set(clientId, name);
  return name;
}
function _swVersion(w) {
  try { return (w && new URL(w.scriptURL).searchParams.get('v')) || null; } catch (e) { return null; }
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
  // Nachsehen, ob es einen neuen Stand gibt (pwa.js holt config.js?stand=…): an
  // Cache und SW vorbei direkt ans Netz, nichts speichern.
  if (sameOrigin && url.searchParams.has('stand')) return;

  // App-Code/Shell (HTML, JS, CSS, manifest, JSON): seit SW-4 aus dem gespeicherten
  // Stand (appCodeResponse). Cross-Origin (CDN-Libs), vendor/ + große statische
  // Assets bleiben wie bisher cache-first.
  const appCode = sameOrigin && !CACHE_FIRST_RE.test(url.pathname) && !VENDOR_RE.test(url.pathname) && !STATIC_RE.test(url.pathname);

  if (appCode) {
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
 * App-Code und Seite: aus dem gespeicherten Stand, nicht mehr übers Netz (SW-4,
 * 09.12.2026, Wunsch des Nutzers: offline zuverlässig, nie aufs Netz warten).
 *
 * Vorher „Netz zuerst“: jeder Start schickte ~56 Nachfragen los und wartete darauf,
 * bei totem, aber verbundenem Netz bis zu ~28 s bis zum Menü. Jetzt kommt alles
 * sofort aus dem Cache dieses Stands.
 *
 * Neue Stände: pwa.js sieht nach dem Start im Hintergrund nach (config.js?stand=…)
 * und registriert bei einem neueren Stand dessen SW. Der lädt alle Dateien in
 * seinen eigenen Cache und wartet. Der NÄCHSTE Start (seitenAntwort) bekommt von
 * diesem SW schon den neuen Cache — ein neuer Stand kommt also einen Start später
 * an, ohne Warten und ohne Neuladen mitten in der Nutzung.
 * Der neue SW übernimmt erst, wenn keine Seite mehr offen ist (App geschlossen),
 * der normale Weg des Browsers. KEIN skipWaiting: Chrome lässt neue Seitenaufrufe
 * dann warten, bis der alte SW ganz untätig ist (bis 5 min) — im Test hing der
 * nächste Start so mehrfach (09.12.2026).
 */
async function appCodeResponse(e) {
  const request = e.request;
  if (request.mode === 'navigate') return seitenAntwort(e);
  // Datei kommt aus dem Stand ihrer Seite (gleicher Stand wie index.html).
  let name = await _standVon(e.clientId);
  if (name !== CACHE && !(await caches.has(name))) name = CACHE;   // nie einen gelöschten Cache neu anlegen
  const cache = await caches.open(name);
  const cached = await cache.match(request);
  if (cached) return cached;
  // Nicht im Stand (steht nicht im Precache, z. B. nachgeladene Daten): Netz, und
  // für den nächsten Offline-Start merken. Ohne Deckel — ohne Eintrag gibt es
  // nichts Besseres als die Netzantwort (SW-2).
  try {
    const r = await fetch(request, { cache: 'no-cache' });
    if (r && r.ok) cache.put(request, r.clone()).catch(() => {});
    return r;
  } catch (err) {
    return Response.error();
  }
}

async function seitenAntwort(e) {
  const request = e.request;
  const pfad = new URL(request.url).pathname;
  const scopePfad = new URL(self.registration.scope).pathname;
  // Nur der App-Start (./ oder ./index.html, auch mit ?… oder #…) kommt aus dem
  // Stand. Andere Seiten im Ordner (dev/, Testseiten) wie bisher übers Netz.
  const appStart = pfad === scopePfad || pfad === scopePfad + 'index.html';
  if (!appStart) {
    try { return await fetch(request); }
    catch (err) { return (await caches.match(request)) || Response.error(); }
  }

  // Liegt ein neuer Stand vollständig bereit (sein SW ist installiert und wartet),
  // startet diese Seite schon damit. Nur mit resultingClientId: Ohne sie fänden
  // die Dateien der Seite ihren Stand nicht (Mischzustand).
  const kandidaten = [];
  const wv = _swVersion(self.registration.waiting);
  if (wv && wv !== VERSION && e.resultingClientId && (await caches.has('english-stars-' + wv))) {
    kandidaten.push('english-stars-' + wv);
  }
  kandidaten.push(CACHE);
  for (const name of kandidaten) {
    if (name !== CACHE && !(await caches.has(name))) continue;
    const cache = await caches.open(name);
    const r = (await cache.match(request)) || (await cache.match('./index.html'));
    if (!r) continue;
    await _standMerken(e.resultingClientId, name);
    return r;
  }
  // Noch nichts gespeichert (allererster Start, Speicher geräumt): Netz.
  try {
    return await fetch(request, { cache: 'no-cache' });
  } catch (err) {
    return Response.error();
  }
}
