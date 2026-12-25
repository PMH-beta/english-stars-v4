// src/modules/sync.js
// Cloud-Sync: Read/Write zwischen Supabase und window.SD
import { supabase } from './supabase.js';
import { persist } from './storage.js';
import { lernTageFrom, ZIEL_STANDARD, WOCHE_TALER } from './lernwoche.js';
import { wiederFrom } from './stats.js';   // LU-15   // LU-14 (Kreis-Import: nur zur Laufzeit gelesen)
import { schuljahrBereinigt } from './schuljahr.js';
import { zusammenfuehren, basisLesen, basisAus, basisSichern, basisLoeschen, basisVorlagenWeg, vorDemHochladen, deckZeile, wortSigs } from './zusammen.js';   // U-01

// ────────────────────────────────────────────────
//  UTILS
// ────────────────────────────────────────────────

export function isUUID(str) {
  return typeof str === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(str);
}

const EMPTY_CAT = {
  vocab:       { played: 0, correct: 0, bestStreak: 0 },
  spelling:    { played: 0, correct: 0, bestStreak: 0 },
  pronounce:   { played: 0, correct: 0, bestStreak: 0 },
  mixed_vocab: { played: 0, correct: 0, bestStreak: 0 },
};

// ────────────────────────────────────────────────
//  SCHREIB-GATE (Empty-Write-Schutz — EINE Stelle)
// ────────────────────────────────────────────────
// Cloud-Writes sind gesperrt, bis ein App-Öffnen den Cloud-Stand bestätigt hat.
// Verhindert, dass ein leeres/unbestätigtes window.SD echte Cloud-Daten mit
// Leerwerten überschreibt. Gesetzt NUR von adoptCloudState (true) und
// handleLogout (false) — sonst nirgends getoggelt.
let _cloudConfirmed = false;
export function setCloudConfirmed(v) { _cloudConfirmed = !!v; }
export function isCloudConfirmed() { return _cloudConfirmed; }

// Sync-Signatur des zuletzt GELADENEN (oder selbst geschriebenen) Cloud-Stands.
// Nur für den Minuten-Check „hat ein anderes Gerät geschrieben?" — reine Warnung,
// kein Auto-Load. Wird beim Laden (adoptCloudState) und nach erfolgreichem eigenem
// Flush gesetzt, damit eigene Writes den Reload-Hinweis NICHT auslösen.
let _knownSig = null;
export function setKnownSig(sig) { if (sig) _knownSig = sig; }

// S-3 (25.11.2026): Die eigenen Writes melden den updated_at ihrer Antwort. Ist
// das je Tabelle einmal gegen die Signatur geprüft (der Trigger könnte die Zeit
// auch erst NACH der Antwort setzen), spart der Flush danach die 5 Abfragen.
// _eigenTs: größter gemeldeter Zeitstempel je Tabelle seit dem letzten Flush-Ende.
// _eigenUnbekannt: ein Write kam ohne Zeitstempel zurück → Signatur wie bisher.
const _eigenTs = {};
let _eigenUnbekannt = false;
const _tsGeprueft = new Set();
/** Abgemeldet: Was dieses Gerät vom Stand der Cloud weiß, gehört zum alten Konto. */
export function cloudStandVergessen() {
  _knownSig = null; _eigenUnbekannt = false;
  Object.keys(_eigenTs).forEach((t) => { delete _eigenTs[t]; });
}
function _merkeTs(tbl, rows) {
  const t = _maxTs(rows);
  if (!t) { _eigenUnbekannt = true; return; }
  if (!_eigenTs[tbl] || t > _eigenTs[tbl]) _eigenTs[tbl] = t;
}

// Token-Resilienz: Vor REST-Calls sicherstellen, dass der Access-Token gültig ist.
// getSession() liest nur den Cache (validiert NICHT serverseitig) → war das Gerät
// länger im Hintergrund, ist der Token evtl. abgelaufen und autoRefresh (Timer)
// hat beim Aufwachen noch nicht erneuert → REST würde 401 liefern. Daher hier
// proaktiv erneuern, wenn abgelaufen oder <60s Restlaufzeit.
async function ensureFreshToken() {
  try {
    const { data } = await withTimeout(supabase.auth.getSession(), 3000, 'getSession');
    const exp = data?.session?.expires_at;          // Sekunden seit Epoch
    if (exp && exp * 1000 < Date.now() + 60000) {
      console.log('[sync] Token läuft ab/abgelaufen → refreshSession()');
      // HART begrenzt: refreshSession ist ein Netz-Call und darf den Start NICHT
      // minutenlang blockieren. Timeout → wir machen weiter; bei 401 greift der
      // saubere failed-Pfad statt eines Hängers.
      await withTimeout(supabase.auth.refreshSession(), 5000, 'refreshSession');
    }
  } catch (e) {
    console.warn('[sync] ensureFreshToken:', e?.message);
  }
}

// Promise mit hartem Timeout — rejected, wenn fn nicht rechtzeitig auflöst.
function withTimeout(promise, ms, label) {
  let t;
  const timeout = new Promise((_, reject) => {
    t = setTimeout(() => reject(new Error('[sync] timeout: ' + label)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(t));
}

// Spätesten updated_at-Wert (ISO-String, serverseitig per Trigger) einer Zeilenmenge.
function _maxTs(rows) {
  let m = null;
  for (const r of rows || []) {
    const t = r && r.updated_at;
    if (t && (!m || t > m)) m = t;   // gleiches DB-Format (UTC) → lexikografisch ok
  }
  return m;
}

// ────────────────────────────────────────────────
//  READ — Cloud → window.SD format
// ────────────────────────────────────────────────

// Retry-Helper für JWT-Propagation-Race-Condition nach signInWithPassword()
async function fetchWithRetry(fn) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const result = await fn();
    if (!result.error?.message?.includes('issued at future')) return result;
    console.warn(`[sync] JWT issued at future — retry ${attempt + 1}/3 in 1.5s`);
    await new Promise(r => setTimeout(r, 1500));
  }
  return await fn();
}

// PostgREST liefert höchstens 1000 Zeilen pro Abfrage (Supabase „Max rows") — ohne
// Seiten fehlten ab der 1001. Zeile still Wortstände. Die Wörter fingen lokal bei 0
// an, und der nächste Upload überschrieb damit den echten Cloud-Stand.
// build() baut die Abfrage samt eindeutiger Sortierung (stabile Seiten). Fehler auf
// irgendeiner Seite → { data: null, error } wie bei einer einzelnen Abfrage.
const PAGE_ROWS = 1000;
async function _selectAll(build) {
  const rows = [];
  for (let from = 0; ; from += PAGE_ROWS) {
    const res = await fetchWithRetry(() => build().range(from, from + PAGE_ROWS - 1));
    if (res.error) return { data: null, error: res.error };
    rows.push(...(res.data || []));
    if (!res.data || res.data.length < PAGE_ROWS) return { data: rows, error: null };
  }
}

// D-5 (24.11.2026): Läuft ein Versuch ab, werden seine Anfragen abgebrochen, damit
// sie dem nächsten Versuch nicht die Bandbreite nehmen. Der zweite Versuch bekommt
// mehr Zeit (langsame Leitung, große Konten mit mehreren Seiten). Offline scheitern
// die Anfragen sofort; meldet der Browser „offline“, bleibt es bei 5 s wie bisher.
const LOAD_TIMEOUTS_MS = [5000, 12000];   // je Versuch
const LOAD_RETRIES     = LOAD_TIMEOUTS_MS.length;   // Versuche bevor 'failed'

/**
 * Lädt kompletten User-State aus der Cloud — mit Timeout + Retry.
 * Diskriminiertes Ergebnis (statt throw/null), damit "neuer Nutzer" sauber von
 * "Load fehlgeschlagen" getrennt ist:
 *   { status:'ok', state, meta } | { status:'new', meta } | { status:'failed', error }
 */
export async function cloudLoad(userId) {
  await ensureFreshToken();   // gültigen JWT sicherstellen → kein 401 durch abgelaufenen Token
  let lastErr = null;
  for (let attempt = 1; attempt <= LOAD_RETRIES; attempt++) {
    try {
      const ab = new AbortController();
      try {
        return await withTimeout(_cloudLoadOnce(userId, ab.signal), (navigator.onLine === false ? 5000 : LOAD_TIMEOUTS_MS[attempt - 1]), 'cloudLoad');
      } finally { ab.abort(); }   // nach Erfolg ohne Wirkung, sonst bricht es die Reste ab
    } catch (e) {
      lastErr = e;
      console.warn(`[sync] cloudLoad Versuch ${attempt}/${LOAD_RETRIES} fehlgeschlagen:`, e?.message);
      if (attempt < LOAD_RETRIES) await new Promise(r => setTimeout(r, 600 * attempt));
    }
  }
  console.error('[sync] cloudLoad endgültig fehlgeschlagen:', lastErr?.message);
  return { status: 'failed', error: lastErr?.message || 'unknown' };
}

async function _cloudLoadOnce(userId, signal) {
  const [profileRes, decksRes, wordStatsRes, presetStatsRes, presetCatProgRes, probetestsRes] = await Promise.all([
    fetchWithRetry(() => supabase.from('profiles').select('player_name, highscore, total_points, active_deck_id, active_mode, uv_active, uv_fills, avatar, campaign, lern_tage, updated_at').eq('id', userId).abortSignal(signal).maybeSingle()),
    fetchWithRetry(() => supabase.from('decks').select('*').eq('user_id', userId).order('sort_order').order('created_at').abortSignal(signal)),
    // S-4: nur die gebrauchten Spalten (id/user_id waren ~45 % der Rohdaten).
    _selectAll(() => supabase.from('word_stats').select('deck_id, stat_key, asked, correct, wrong, recent, wieder, updated_at').eq('user_id', userId).order('deck_id').order('stat_key').abortSignal(signal)),
    _selectAll(() => supabase.from('preset_stats').select('stat_key, asked, correct, wrong, recent, wieder, updated_at').eq('user_id', userId).order('stat_key').abortSignal(signal)),
    fetchWithRetry(() => supabase.from('preset_category_progress').select('*').eq('user_id', userId).abortSignal(signal)),
    fetchWithRetry(() => supabase.from('probetests').select('*').eq('user_id', userId).order('taken_at', { ascending: false }).limit(50).abortSignal(signal)),
  ]);

  // Probetest-Verlauf (non-fatal: fehlt die Tabelle noch, bleibt der Verlauf leer)
  if (probetestsRes?.error) console.error('[cloudLoad] probetests:', probetestsRes.error.message);
  const probetests = (probetestsRes?.data || []).map(r => ({
    id:        r.id || null,
    decks:     Array.isArray(r.decks) ? r.decks : [],
    grade:     Number(r.grade)     || 0,
    percent:   Number(r.percent)   || 0,
    questions: Number(r.questions) || 0,
    correct:   Number(r.correct)   || 0,
    date:      r.taken_at ? new Date(r.taken_at).getTime() : Date.now(),
  }));

  // profile + decks sind Kern-Daten → Fehler hier ist FATAL (→ Retry/failed),
  // damit ein Netz-/Auth-Fehler NICHT als leeres Profil durchrutscht.
  if (decksRes.error)   throw new Error('[sync] cloudLoad decks: '   + decksRes.error.message);
  if (profileRes.error) throw new Error('[sync] cloudLoad profile: ' + profileRes.error.message);
  // U-01: Auch Wortstände und Rundenzähler müssen vollständig sein. Fehlten sie, galt der
  // Stand als leer, und das nächste Speichern überschrieb die echten Werte in der Cloud.
  for (const r of [wordStatsRes, presetStatsRes, presetCatProgRes]) if (r.error) throw new Error('[sync] cloudLoad Stände: ' + r.error.message);

  const profile = profileRes.data || {};

  // Globale Vorlage-Stats aufbauen
  const globalPresetStats = { wordStats: {}, categoryProgress: {} };
  for (const ps of (presetStatsRes.data || [])) {
    globalPresetStats.wordStats[ps.stat_key] = {
      asked:   Number(ps.asked)   || 0,
      correct: Number(ps.correct) || 0,
      wrong:   Number(ps.wrong)   || 0,
      recent:  ps.recent || '',
    };
    const w = wiederFrom(ps.wieder);   // LU-15
    if (w !== undefined) globalPresetStats.wordStats[ps.stat_key].wieder = w;
  }
  for (const pcp of (presetCatProgRes.data || [])) {
    globalPresetStats.categoryProgress[pcp.preset_id] = {
      played:     Number(pcp.played)      || 0,
      correct:    Number(pcp.correct)     || 0,
      bestStreak: Number(pcp.best_streak) || 0,
    };
  }

  // Signatur = größter updated_at über alle Bereiche (server-seitig per Trigger).
  // Dient NUR dem Minuten-Check „hat ein anderes Gerät geschrieben?" (Warnung, kein Auto-Load).
  const signature = _maxTs([
    profile.updated_at ? { updated_at: profile.updated_at } : null,
    ...(decksRes.data || []),
    ...(wordStatsRes.data || []),
    ...(presetStatsRes.data || []),
    ...(presetCatProgRes.data || []),
  ].filter(Boolean));
  // S-2: Diese Schlüssel kennt das Gerät jetzt aus der Cloud (Spiegel-Abgleich).
  _presetCloudKeys = new Set(Object.keys(globalPresetStats.wordStats));
  // U-01: wann zuletzt geändert wurde (für „das zuletzt Geänderte gilt“).
  const zeiten = { profil: profile.updated_at, decks: Object.fromEntries((decksRes.data || []).map((d) => [d.id, d.updated_at])) };

  if (!decksRes.data?.length) {
    // No decks yet. If profile has a name this is a returning user (e.g. after cloud reset).
    if (!profile.player_name) return { status: 'new' }; // truly new user (Cloud bestätigt leer)
    return { status: 'ok', signature, zeiten, state: {
      _version:     4,
      playerName:   profile.player_name,
      highscore:    profile.highscore    || 0,
      totalPoints:  profile.total_points || 0,
      activeMode:   profile.active_mode  || 'free',
      uvFills:      Array.isArray(profile.uv_fills) ? profile.uv_fills : null,
      lernTage:     lernTageFrom(profile.lern_tage),
      activeDeckId: null,
      decks:        {},
      categoryProgress: { ...EMPTY_CAT },
      wordStats:    {},
      globalPresetStats,
      probetests,
      campaign:     _campaignFrom(profile),
    } };
  }

  // Decks aufbauen
  const decks = {};
  for (let i = 0; i < decksRes.data.length; i++) {
    const row = decksRes.data[i];
    decks[row.id] = {
      id:               row.id,
      name:             row.name,
      createdAt:        new Date(row.created_at).getTime(),
      vocab:            row.vocab || [],
      wordStats:        {},
      categoryProgress: row.category_progress || { ...EMPTY_CAT },
      presetCategories: row.preset_categories || [],
      presetsLocked:    row.presets_locked || false,
      deckPath:         row.deck_path || 'none',
      mode:             row.mode || 'free',
      sortOrder:        (row.sort_order > 0) ? row.sort_order : (i + 1) * 10,
      lastExam:         row.last_exam || null,
      uvForms:          row.uv_forms || null,
    };
  }

  // word_stats in die Decks einfügen
  for (const ws of (wordStatsRes.data || [])) {
    if (!decks[ws.deck_id]) continue;
    decks[ws.deck_id].wordStats[ws.stat_key] = {
      asked:   Number(ws.asked)   || 0,
      correct: Number(ws.correct) || 0,
      wrong:   Number(ws.wrong)   || 0,
      recent:  ws.recent || '',
    };
    const w = wiederFrom(ws.wieder);   // LU-15
    if (w !== undefined) decks[ws.deck_id].wordStats[ws.stat_key].wieder = w;
  }

  const activeDeckId = profile.active_deck_id || decksRes.data[0]?.id || null;

  return { status: 'ok', signature, zeiten, state: {
    _version:         4,
    playerName:       profile.player_name || '',
    highscore:        profile.highscore || 0,
    totalPoints:      profile.total_points || 0,
    activeMode:       profile.active_mode || 'free',
    uvFills:          Array.isArray(profile.uv_fills) ? profile.uv_fills : null,
    avatar:           (profile.avatar && typeof profile.avatar === 'object') ? profile.avatar : null,
    lernTage:         lernTageFrom(profile.lern_tage),
    activeDeckId,
    decks,
    categoryProgress: { ...EMPTY_CAT },
    wordStats:        {},
    globalPresetStats,
    probetests,
    campaign:         _campaignFrom(profile),
  } };
}

// campaign jsonb → SD.campaign (mit Default-Reparatur), analog uv_fills.
// equipment = angelegte Schmiede-Items (Item-Ids); Tränke reiten im run mit.
function _campaignFrom(profile) {
  // ACHTUNG: Diese Liste ist eine Whitelist — was hier fehlt, geht bei JEDEM
  // Cloud-Load verloren, obwohl saveProfile das ganze campaign-Objekt schreibt.
  // (bossWins fehlte und wurde deshalb bei jedem Laden auf 0 zurückgesetzt.)
  const c = profile.campaign;
  if (c && typeof c === 'object' && !Array.isArray(c)) {
    return {
      // SW-6 (09.12.2026): Felder, die diese Version nicht kennt, unverändert
      // mitnehmen. Sonst wirft eine ältere App (Gerät, das noch nicht neu gestartet
      // hat) ein neues Feld beim Laden weg und schreibt campaign ohne es zurück.
      // Die bekannten Felder unten werden wie bisher geprüft und überschreiben.
      ...c,
      claimed:    Array.isArray(c.claimed) ? c.claimed : [],
      talerSpent: Number(c.talerSpent) || 0,
      run:        (c.run && typeof c.run === 'object') ? c.run : null,
      equipment:  (c.equipment && typeof c.equipment === 'object') ? c.equipment : {},
      bossWins:   Number(c.bossWins) || 0,
      // Runde = Stufe des laufenden Aufstiegs (Niederlage → 0). Fehlt sie (Altstand),
      // erbt sie die bisherigen Boss-Siege, damit die Schwierigkeit nicht abrutscht.
      round:      Number.isFinite(c.round) ? c.round : (Number(c.bossWins) || 0),
      stats:      (c.stats && typeof c.stats === 'object') ? c.stats : {},
      freeStart:  !!c.freeStart,
      carryPotions: Array.isArray(c.carryPotions) ? c.carryPotions : null,
      // Länge der schon abgeschlossenen Karten des laufenden Aufstiegs (Anzeige
      // „Run-Länge" + Rekord stats.bestRun).
      runLen:     Number(c.runLen) || 0,
      // App-Tour gesehen (F-14). Fehlt das Feld (ältere Stände), gilt die Tour als
      // gesehen; false heißt: neuer Spielstand, Tour steht noch aus (tour.js).
      tourSeen:   typeof c.tourSeen === 'boolean' ? c.tourSeen : undefined,
      // Wortwahl im Kampf (LU-04): Tag+Stufe je Kampf-Wort und Tag des letzten Übens.
      cfZeit:     (c.cfZeit && typeof c.cfZeit === 'object' && !Array.isArray(c.cfZeit)) ? c.cfZeit : {},
      geuebt:     (c.geuebt && typeof c.geuebt === 'object' && !Array.isArray(c.geuebt)) ? c.geuebt : {},
      // Stufe der neuen Kampf-Wörter (LU-06): { s: 0–3, r: '1011…' }; fehlt sie,
      // rechnet campaign-fight.js sie aus den eigenen Decks neu.
      cfStufe:    (c.cfStufe && Number.isInteger(c.cfStufe.s) && c.cfStufe.s >= 0 && c.cfStufe.s <= 3)
                    ? { s: c.cfStufe.s, r: String(c.cfStufe.r || '').replace(/[^01]/g, '').slice(-10) } : undefined,
      // Gesamt-Zähler gelöschter Sammlungen (Profil-Statistik, 30.11.2026); nur Zahlen,
      // profil-statistik.js archivLesen bereinigt beim Lesen.
      archiv:     (c.archiv && typeof c.archiv === 'object' && !Array.isArray(c.archiv)) ? c.archiv : undefined,
      // Schule oder einfach so, dazu die Schuljahre (14.12.2026, schuljahr.js).
      schuljahr:  schuljahrBereinigt(c.schuljahr),
    };
  }
  return { claimed: [], talerSpent: 0, run: null, equipment: {}, bossWins: 0, round: 0, stats: {}, freeStart: false, carryPotions: null, runLen: 0 };
}


// ────────────────────────────────────────────────
//  WRITE
// ────────────────────────────────────────────────

export async function saveProfile(sd, userId) {
  if (sd?._tourDemo) return;   // App-Tour: Demo-Stand nie in die Cloud
  if (sd?._freundAnsicht) return;   // Freundes-Ansicht: fremder Stand nie ins eigene Profil (D-4)
  // Empty-Write-Schutz: kein Profil-Write, bevor der Cloud-Stand bestätigt ist.
  if (!_cloudConfirmed) { console.warn('[sync] saveProfile übersprungen — Cloud-Stand noch nicht bestätigt'); return; }
  // updated_at NICHT mitschicken — DB-Trigger setzt es serverseitig (now()).
  const payload = {
    player_name:    sd.playerName || '',
    highscore:      sd.highscore || 0,
    total_points:   sd.totalPoints || 0,
    active_deck_id: isUUID(sd.activeDeckId) ? sd.activeDeckId : null,
    active_mode:    sd.activeMode || 'free',
  };
  // Überschreib-Schutz für die jsonb-Stände: fehlende/leere Werte werden
  // AUSGELASSEN statt als null geschrieben — ein Gerät mit frischem Stand kann
  // so nie gefüllte Cloud-Daten (Aufträge, Ausrüstung, Taler, Avatar) löschen.
  // Ein echtes leeres Array (uvFills = [], z.B. letzte Station gelöscht) bleibt
  // ein gültiger Schreibwert; ein „trivialer" Default-campaign (nichts verdient,
  // nichts angelegt, kein Run) muss nie geschrieben werden — die Defaults
  // rekonstruiert _camp() beim Laden ohnehin.
  if (Array.isArray(sd.uvFills)) payload.uv_fills = sd.uvFills;
  if (sd.avatar && typeof sd.avatar === 'object') payload.avatar = sd.avatar;
  // LU-14: Wochenziel nur schreiben, wenn es etwas zu sagen hat (frisches Gerät
  // überschreibt so nie gefüllte Cloud-Tage).
  const lt = sd.lernTage;
  if (lt && typeof lt === 'object' && (Object.keys(lt.tage || {}).length || Object.keys(lt.wochen || {}).length || lt.ziel !== ZIEL_STANDARD)) {
    payload.lern_tage = lernTageFrom(lt);
  }
  const c = sd.campaign;
  const statsAny = !!c && !!c.stats && typeof c.stats === 'object'
    && Object.values(c.stats).some(v => Number(v) > 0);
  const campTrivial = !c || typeof c !== 'object'
    || (!(Array.isArray(c.claimed) && c.claimed.length) && !c.talerSpent && !c.run
        && !c.bossWins && !statsAny && !Object.keys(c.equipment || {}).length
        && !(c.archiv && typeof c.archiv === 'object' && Object.keys(c.archiv).length)
        && !c.schuljahr);
  if (!campTrivial) payload.campaign = c;
  const angekommen = vorDemHochladen(userId, 'profil', payload);   // U-01
  const { data, error } = await fetchWithRetry(() => supabase
    .from('profiles')
    .update(payload)
    .eq('id', userId)
    .select('id, updated_at'));   // S-5: nur zum Erkennen von „0 Zeilen“ — nicht die ganze Zeile (bis 7 kB); S-3: Zeitstempel
  if (error) throw new Error('[sync] saveProfile: ' + error.message);
  _merkeTs('profiles', data);
  if (!data?.length) console.warn('[sync] saveProfile: 0 rows updated — Auth oder RLS?');
  else angekommen();
}

/**
 * Speichert ein Deck in der Cloud.
 * - UUID-ID → UPDATE
 * - String-ID (lokal erzeugt) → INSERT → ersetzt lokale ID durch Cloud-UUID in window.SD
 */
export async function saveDeck(deck, userId) {
  if (deck?._tourDemo) return;   // App-Tour: Demo-Sammlung nie in die Cloud
  const now = new Date().toISOString();
  // updated_at setzt der DB-Trigger serverseitig; created_at bleibt client-seitig (Insert).
  const row = {
    user_id:            userId,
    name:               deck.name,
    vocab:              deck.vocab,
    category_progress:  deck.categoryProgress,
    preset_categories:  deck.presetCategories || [],
    presets_locked:     deck.presetsLocked || false,
    deck_path:          deck.deckPath || 'none',
    mode:               deck.mode || 'free',
    sort_order:         deck.sortOrder || 0,
    last_exam:          deck.lastExam || null,
    // uv_forms nur bei Trainings-Decks mitschicken — so bleiben normale Deck-
    // Writes unberührt, falls die Spalte (Migration) noch fehlt.
    ...(deck.mode === 'training' ? { uv_forms: deck.uvForms || null } : {}),
  };
  const angekommen = vorDemHochladen(userId, 'deck', deckZeile(deck), deck.id);   // U-01
  console.log('[sync] saveDeck →', deck.id, '| vocab:', deck.vocab?.length ?? '?', 'words');   // S-6: nicht mehr die ganze Zeile samt Wortliste

  if (isUUID(deck.id)) {
    const { data, error } = await fetchWithRetry(() => supabase
      .from('decks').update(row).eq('id', deck.id).eq('user_id', userId).select('updated_at'));
    if (error) throw new Error('[sync] saveDeck update: ' + error.message);
    _merkeTs('decks', data);   // S-3
    if (data?.length) angekommen();
    console.log('[sync] saveDeck update OK:', deck.id);
    return;
  }

  // Neues Deck: INSERT → Cloud gibt UUID zurück → lokal ersetzen
  // Anlegedatum = wann die Sammlung entstand, nicht wann sie hochging: daraus folgt ihr
  // Schuljahr (offline angelegt und erst später synchronisiert).
  const angelegt = Number(deck.createdAt) > 0 ? new Date(Number(deck.createdAt)).toISOString() : now;
  const { data, error } = await fetchWithRetry(() => supabase
    .from('decks').insert({ ...row, created_at: angelegt }).select('id, updated_at').single());
  if (error) throw new Error('[sync] saveDeck insert: ' + error.message);
  _merkeTs('decks', [data]);   // S-3

  const newId = data.id;
  angekommen(newId);
  if (window.SD?.decks[deck.id]) {
    window.SD.decks[newId] = { ...window.SD.decks[deck.id], id: newId };
    delete window.SD.decks[deck.id];
    if (window.SD.activeDeckId === deck.id) window.SD.activeDeckId = newId;
    try { window.deckIdGetauscht?.(deck.id, newId); } catch (e) {}   // B-01
    persist(window.SD);
    // Profile mit neuer active_deck_id aktualisieren
    if (window.SD.activeDeckId === newId) {
      saveProfile(window.SD, userId).catch(() => {});
    }
  }
}

// S-7 (24.11.2026): Sortieren ändert nur sort_order — vorher ging je Sammlung die
// ganze Zeile samt Wortliste hoch (23 Sammlungen = 23 volle Updates).
export async function saveDeckSort(deckId, sortOrder, userId) {
  if (!isUUID(deckId)) return;
  const { data, error } = await fetchWithRetry(() => supabase
    .from('decks').update({ sort_order: sortOrder || 0 }).eq('id', deckId).eq('user_id', userId).select('updated_at'));
  if (error) throw new Error('[sync] saveDeckSort: ' + error.message);
  _merkeTs('decks', data);   // S-3
}

export async function deleteCloudDeck(deckId, userId) {
  if (!isUUID(deckId)) return;
  const { error } = await supabase
    .from('decks').delete().eq('id', deckId).eq('user_id', userId);
  // Wirft bei Fehler — die Offline-Queue ('deck_delete') holt es dann nach (U-03).
  if (error) throw new Error('[sync] deleteCloudDeck: ' + error.message);
}

export async function deleteCloudWordStats(deckId, userId) {
  if (!isUUID(deckId)) return;
  const { error } = await supabase
    .from('word_stats').delete().eq('deck_id', deckId).eq('user_id', userId);
  // Wirft bei Fehler — die Offline-Queue ('word_stats_delete') holt es dann nach.
  if (error) throw new Error('[sync] deleteCloudWordStats: ' + error.message);
  console.log('[sync] deleteCloudWordStats OK:', deckId);
}

export async function deleteCloudPresetStats(statKeys, presetIds, userId) {
  if (statKeys.length) {
    const { data, error } = await supabase
      .from('preset_stats').delete().eq('user_id', userId).in('stat_key', statKeys).select();
    if (error) throw new Error('[sync] deleteCloudPresetStats: ' + error.message);
    statKeys.forEach((k) => _presetCloudKeys.delete(k));
    console.log('[sync] deleteCloudPresetStats OK:', data?.length ?? 0, 'von', statKeys.length, 'Keys gelöscht');
  }
  if (presetIds.length) {
    const { data, error } = await supabase
      .from('preset_category_progress').delete().eq('user_id', userId).in('preset_id', presetIds).select();
    if (error) throw new Error('[sync] deleteCloudPresetCatProgress: ' + error.message);
    basisVorlagenWeg(userId, presetIds);   // U-01
    console.log('[sync] deleteCloudPresetCatProgress OK:', data?.length ?? 0, 'von', presetIds.length, 'IDs gelöscht');
  }
}

/**
 * Batch-Upsert aller word_stats eines Decks.
 * Überspringt automatisch wenn deckId keine UUID ist.
 */
export async function saveWordStats(deckCloudId, stats, userId) {
  if (!isUUID(deckCloudId)) return;
  // updated_at setzt der DB-Trigger serverseitig.
  const rows = Object.entries(stats).map(([statKey, s]) => ({
    user_id:  userId,
    deck_id:  deckCloudId,
    stat_key: statKey,
    asked:    s.asked   || 0,
    correct:  s.correct || 0,
    wrong:    s.wrong   || 0,
    recent:   s.recent  || '',
    wieder:   wiederFrom(s.wieder) ?? null,   // LU-15
  }));
  if (!rows.length) return;
  const angekommen = vorDemHochladen(userId, 'ws', wortSigs(stats), deckCloudId);   // U-01
  const { data, error } = await fetchWithRetry(() => supabase
    .from('word_stats')
    .upsert(rows, { onConflict: 'user_id,deck_id,stat_key' })
    .select('updated_at'));   // S-3: je Zeile nur der Zeitstempel
  if (error) throw new Error('[sync] saveWordStats: ' + error.message);
  _merkeTs('word_stats', data);
  angekommen();
}

// S-2 (24.11.2026): preset_stats-Schlüssel, die dieses Gerät in der Cloud weiß —
// aus dem letzten harten Laden plus allem, was es seitdem selbst hochgeladen hat.
// Vorher holte JEDES Rundenende alle Schlüssel des Kontos (bis 1000+ Zeilen) und
// löschte, was lokal fehlte — auch Stände, die ein anderes Gerät inzwischen neu
// angelegt hatte. Jetzt wird nur gespiegelt, was dieses Gerät kennt.
let _presetCloudKeys = new Set();

/**
 * Batch-Upsert der globalen Vorlage-Stats (preset_stats + preset_category_progress).
 * Analog zu saveWordStats — schreibt SD.globalPresetStats in die Cloud.
 */
export async function saveGlobalPresetStats(stats, userId) {
  if (!stats) return;
  // updated_at setzt der DB-Trigger serverseitig.
  const wordRows = Object.entries(stats.wordStats || {}).map(([statKey, s]) => ({
    user_id:    userId,
    stat_key:   statKey,
    asked:      s.asked   || 0,
    correct:    s.correct || 0,
    wrong:      s.wrong   || 0,
    recent:     s.recent  || '',
    wieder:     wiederFrom(s.wieder) ?? null,   // LU-15
  }));
  if (wordRows.length) {
    const angekommen = vorDemHochladen(userId, 'pws', wortSigs(stats.wordStats));   // U-01
    const { data, error } = await fetchWithRetry(() => supabase
      .from('preset_stats')
      .upsert(wordRows, { onConflict: 'user_id,stat_key' })
      .select('updated_at'));   // S-3
    if (error) throw new Error('[sync] saveGlobalPresetStats words: ' + error.message);
    _merkeTs('preset_stats', data);
    angekommen();
    wordRows.forEach((r) => _presetCloudKeys.add(r.stat_key));
  }
  // Cloud = SPIEGEL des lokalen Stands: Keys, die lokal nicht (mehr) existieren,
  // auch in der Cloud entfernen. Ein Upsert allein lässt lokal gelöschte Stände
  // (eingeschmolzene Schmiede-Aufträge, uvTestForge-Reste, fehlgeschlagene
  // Delete-Aufrufe) ewig in der Cloud liegen — die Freund-Ansicht liest NUR die
  // Cloud und zeigt sonst längst gelöschten Fortschritt als „fertig".
  // S-2: nur unter den Schlüsseln, die dieses Gerät kennt (ohne Abfrage).
  const localKeys = new Set(Object.keys(stats.wordStats || {}));
  const extra = [..._presetCloudKeys].filter(k => !localKeys.has(k));
  if (extra.length) {
    await deleteCloudPresetStats(extra, [], userId);
    console.log('[sync] saveGlobalPresetStats: Spiegel-Delete', extra.length, 'verwaiste Cloud-Keys');
  }
  const catRows = Object.entries(stats.categoryProgress || {}).map(([presetId, cp]) => ({
    user_id:     userId,
    preset_id:   presetId,
    played:      cp.played     || 0,
    correct:     cp.correct    || 0,
    best_streak: cp.bestStreak || 0,
  }));
  if (catRows.length) {
    const angekommen = vorDemHochladen(userId, 'pcp', stats.categoryProgress);   // U-01
    const { data, error } = await fetchWithRetry(() => supabase
      .from('preset_category_progress')
      .upsert(catRows, { onConflict: 'user_id,preset_id' })
      .select('updated_at'));   // S-3
    if (error) throw new Error('[sync] saveGlobalPresetStats cats: ' + error.message);
    _merkeTs('preset_category_progress', data);
    angekommen();
  }
}

/** Speichert eine Prüfung in der exams-Tabelle. */
export async function saveExam({ deckId, grade, percent }, userId) {
  if (!isUUID(deckId)) return;
  const { error } = await fetchWithRetry(() => supabase.from('exams').insert({
    user_id: userId,
    deck_id: deckId,
    grade:   Math.round(grade),
    percent: Math.round(percent),
  }));
  if (error) throw new Error('[sync] saveExam: ' + error.message);
}

/** Speichert einen Probetest in der probetests-Tabelle (deck-unabhängig). Läuft über
 *  die Merkliste ('probetest', U-04); die id vergibt schon das Gerät. */
export async function saveProbetest({ id, date, decks, grade, percent, questions, correct }, userId) {
  const { error } = await fetchWithRetry(() => supabase.from('probetests').insert({
    id,
    taken_at:  new Date(date).toISOString(),   // wann er geschrieben wurde, nicht wann er hochging
    user_id:   userId,
    decks:     Array.isArray(decks) ? decks : [],
    grade:     Math.round(grade),
    percent:   Math.round(percent),
    questions: Math.round(questions) || 0,
    correct:   Math.round(correct)   || 0,
  }));
  // 23505 = steht schon drin (Antwort des ersten Versuchs ging verloren).
  if (error && error.code !== '23505') throw new Error('[sync] saveProbetest: ' + error.message);
}

/** Neue UUID für einen Eintrag, der schon vor dem Hochladen seine Cloud-id kennt. */
export function neueUUID() {
  if (crypto.randomUUID) return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return h.slice(0, 8) + '-' + h.slice(8, 12) + '-' + h.slice(12, 16) + '-' + h.slice(16, 20) + '-' + h.slice(20);
}

/** Löscht einen einzelnen Probetest aus der Cloud (DELETE-Policy existiert). */
export async function deleteProbetest(id, userId) {
  const { error } = await fetchWithRetry(() => supabase
    .from('probetests').delete().eq('id', id).eq('user_id', userId));
  if (error) throw new Error('[sync] deleteProbetest: ' + error.message);
}

/** Löscht alle Cloud-Daten eines Users (Decks, word_stats und exams via CASCADE). */
export async function cloudReset(userId) {
  const { error: decksErr } = await supabase
    .from('decks').delete().eq('user_id', userId);
  if (decksErr) throw new Error('[sync] cloudReset decks: ' + decksErr.message);

  const { error: psErr } = await supabase
    .from('preset_stats').delete().eq('user_id', userId);
  if (psErr) console.error('[sync] cloudReset preset_stats:', psErr.message);
  else _presetCloudKeys = new Set();
  const { error: pcpErr } = await supabase
    .from('preset_category_progress').delete().eq('user_id', userId);
  if (pcpErr) console.error('[sync] cloudReset preset_category_progress:', pcpErr.message);
  const { error: ptErr } = await supabase
    .from('probetests').delete().eq('user_id', userId);
  if (ptErr) console.error('[sync] cloudReset probetests:', ptErr.message);

  const { error: profErr } = await supabase
    .from('profiles')
    .update({ highscore: 0, total_points: 0, active_deck_id: null, active_mode: 'free', uv_active: null })
    .eq('id', userId);
  if (profErr) throw new Error('[sync] cloudReset profile: ' + profErr.message);
  basisLoeschen();   // U-01: der alte gemeinsame Stand gilt nicht mehr
}

// ────────────────────────────────────────────────
//  OFFLINE QUEUE
// ────────────────────────────────────────────────

const PENDING_SK = 'pending_sync';

function readPending() {
  try { return JSON.parse(localStorage.getItem(PENDING_SK) || '[]'); } catch { return []; }
}

function writePending(items) {
  try { localStorage.setItem(PENDING_SK, JSON.stringify(items)); } catch(e) {}
}

/** Markiert einen Datensatz als "muss synchronisiert werden". */
export function markDirty(type, deckId = null) {
  if (!window.currentUser || window._tourDemoAktiv) return;
  const pending = readPending();
  // Deduplizieren: gleicher type+deckId nur einmal in der Queue
  const filtered = pending.filter(p => !(p.type === type && p.deckId === deckId));
  filtered.push({ type, deckId, ts: Date.now() });
  writePending(filtered);
}

/**
 * Cloud-Löschung von preset_stats-Keys über die Offline-Queue (statt fire-and-
 * forget): schlägt der Delete fehl (offline), bleibt er in pending_sync und wird
 * beim nächsten Flush nachgeholt. Sonst bleiben gemeisterte Slots in der Cloud
 * stehen und die Freund-Ansicht zeigt gelöschte Schmiede-Stationen als fertig.
 * Keys werden in EINEN Queue-Eintrag gemerged (dedupliziert). presetIds: dazu die
 * Rundenzähler dieser Vorlagen (Sammlung gelöscht oder zurückgesetzt).
 */
export function queuePresetStatDelete(statKeys, presetIds = []) {
  if (!window.currentUser || !(statKeys?.length || presetIds.length)) return;
  const pending = readPending();
  const existing = pending.find(p => p.type === 'preset_delete');
  if (existing) {
    existing.keys = [...new Set([...(existing.keys || []), ...statKeys])];
    existing.ids = [...new Set([...(existing.ids || []), ...presetIds])];
  } else pending.push({ type: 'preset_delete', deckId: null, keys: statKeys.slice(), ids: presetIds.slice(), ts: Date.now() });
  writePending(pending);
}

/**
 * Was hier schon gelöscht oder neu ist, aber noch nicht hochging, gilt auch für den
 * frisch geladenen Cloud-Stand (U-03/U-04). Sonst käme eine gelöschte Sammlung zurück
 * und ein neuer Probetest verschwände, wenn das Hochladen vor dem Laden scheiterte.
 * alt: der Stand dieses Geräts.
 */
export function ausstehendesAnwenden(state, alt) {
  const uebernehmen = (ziel, quelle, k) => { if (quelle?.[k]) ziel[k] = quelle[k]; else delete ziel[k]; };
  for (const p of readPending()) {
    if (p.type === 'deck_delete') {
      delete state.decks[p.deckId];
      if (state.activeDeckId === p.deckId) state.activeDeckId = Object.keys(state.decks)[0] || null;
    } else if (p.type === 'word_stats_delete' && state.decks[p.deckId]) {
      state.decks[p.deckId].wordStats = alt?.decks?.[p.deckId]?.wordStats || {};
    } else if (p.type === 'preset_delete') {
      const g = state.globalPresetStats, a = alt?.globalPresetStats;
      (p.keys || []).forEach((k) => uebernehmen(g.wordStats, a?.wordStats, k));
      (p.ids || []).forEach((k) => uebernehmen(g.categoryProgress, a?.categoryProgress, k));
    } else if (p.type === 'probetest_delete') {
      state.probetests = state.probetests.filter((t) => t.id !== p.deckId);
    } else if (p.type === 'probetest' && !state.probetests.some((t) => t.id === p.deckId)) {
      const t = alt?.probetests?.find((x) => x.id === p.deckId);
      if (t) state.probetests = [t, ...state.probetests].sort((x, y) => y.date - x.date);
    }
  }
  return state;
}

/**
 * U-01: Der frisch geladene Cloud-Stand (res aus cloudLoad), zusammengeführt mit dem,
 * was dieses Gerät noch nicht hochgeladen hat (Regeln in zusammen.js). basis ist der
 * neue gemeinsame Stand; der Aufrufer sichert sie zusammen mit dem Spielstand.
 */
export function mitGeraetZusammenfuehren(res, lokal, userId) {
  const offen = readPending();
  const basis = basisAus(userId, res.state);
  if (lokal?.playerName && offen.length) {
    zusammenfuehren({ state: res.state, lokal, basis: basisLesen(userId), offen, zeiten: res.zeiten, istNeu: (id) => !isUUID(id), wochenTaler: WOCHE_TALER });
  }
  return { state: ausstehendesAnwenden(res.state, lokal), basisSichern: () => basisSichern(basis) };
}

/** True, wenn eine Profil-Änderung (z.B. Namensänderung) auf Sync wartet. */
export function hasPendingProfile() {
  return readPending().some(p => p.type === 'profile');
}

/**
 * Schreibt alle pending Änderungen in die Cloud. Fehlgeschlagene bleiben in der Queue.
 * D-3 (24.11.2026): nie zwei Läufe gleichzeitig. Ein Aufruf während eines Laufs
 * bekommt dessen Promise und löst genau einen Nachlauf aus (für Merker, die
 * inzwischen dazukamen). Wer wartet, wartet damit auch auf den Nachlauf.
 */
let _flushLauf = null, _flushNochmal = false;
// Ein hängender Upload darf die Sperre nicht ewig halten: je Eintrag höchstens
// 30 s, danach gilt er als gescheitert und bleibt in der Merkliste. Ein neues
// Deck wird nie ein zweites Mal angelegt, solange das erste Anlegen noch läuft.
const FLUSH_EINTRAG_MS = 30000;
const _deckAnlegen = new Set();
export function flushPendingSync() {
  if (_flushLauf) { _flushNochmal = true; return _flushLauf; }
  _flushLauf = (async () => {
    try { do { _flushNochmal = false; await _flushEinmal(); } while (_flushNochmal); }
    finally { _flushLauf = null; }
  })();
  return _flushLauf;
}

// U-01: Hat ein anderes Gerät geschrieben, seit dieses zuletzt geladen hat? Dann erst
// laden und zusammenführen, nie blind darüberschreiben. Jede Runde und jeder Kampf
// ändert das Profil, eine Zeile genügt; Sammlungen nur, wenn hier eine ansteht.
let _beiNeuerCloud = null;
export function beiNeuerCloud(fn) { _beiNeuerCloud = fn; }
/** Nach einer eigenen Änderung am Profil neben saveProfile: still nachladen, sobald das Menü offen ist. */
export function cloudNachladen() { _beiNeuerCloud?.(); }
async function _cloudIstNeuer(userId, mitDecks) {
  const bekannt = _maxTs([_knownSig, ...Object.values(_eigenTs)].map((t) => ({ updated_at: t })));
  if (!bekannt) return false;
  const [prof, decks] = await withTimeout(Promise.all([
    supabase.from('profiles').select('updated_at').eq('id', userId).maybeSingle(),
    mitDecks ? supabase.from('decks').select('updated_at').eq('user_id', userId).order('updated_at', { ascending: false }).limit(1) : { data: [] },
  ]), SIG_TIMEOUT_MS, 'cloudIstNeuer');
  if (prof.error || decks.error) throw new Error((prof.error || decks.error).message);
  const jetzt = _maxTs([prof.data, ...(decks.data || [])]);
  return !!jetzt && Date.parse(jetzt) > Date.parse(bekannt);
}

async function _flushEinmal() {
  if (!window.currentUser) return;
  // Empty-Write-Schutz: kein Replay, bevor der Cloud-Stand bestätigt ist.
  if (!_cloudConfirmed) { console.warn('[sync] flushPendingSync übersprungen — Cloud-Stand noch nicht bestätigt'); return; }
  const pending = readPending();
  if (!pending.length) return;

  const userId = window.currentUser.id;
  const sd = window.SD;
  if (window._tourDemoAktiv || sd?._tourDemo) return;   // App-Tour: nie den Demo-Stand hochladen
  if (sd?._freundAnsicht) return;   // Freundes-Ansicht (D-4): Merkliste bleibt, läuft nach der Rückkehr
  const failed = [];

  try {
    if (await _cloudIstNeuer(userId, pending.some((p) => p.type === 'deck' || p.type === 'deck_sort'))) {
      console.log('[sync] anderes Gerät war schneller → erst laden, dann zusammenführen');
      if (_beiNeuerCloud) setTimeout(_beiNeuerCloud, 0);
      return;   // Merkliste bleibt, nach dem Laden geht sie hoch
    }
  } catch (e) {
    console.warn('[sync] Hochladen verschoben, Cloud nicht erreichbar:', e?.message);
    return;     // wie bisher ohne Netz: Merkliste bleibt
  }
  if (window.SD !== sd) return _flushEinmal();   // während der Abfrage neu geladen

  for (const item of pending) {
    try { await withTimeout((async () => {
      if (item.type === 'profile') {
        await saveProfile(sd, userId);
      } else if (item.type === 'deck' && item.deckId) {
        const deck = sd.decks[item.deckId];
        if (deck && !isUUID(deck.id)) {
          if (_deckAnlegen.has(deck.id)) throw new Error('Anlegen läuft noch');
          _deckAnlegen.add(deck.id);
          try { await saveDeck(deck, userId); } finally { _deckAnlegen.delete(deck.id); }
        } else if (deck) await saveDeck(deck, userId);
        // deck nicht gefunden: wurde durch UUID-Rename bereits gespeichert → skip
      } else if (item.type === 'deck_sort' && item.deckId) {
        // S-7: Steht die ganze Sammlung ohnehin an, nimmt sie sort_order mit. Eine
        // noch nicht angelegte Sammlung bekommt ihn beim Anlegen.
        const deck = sd.decks[item.deckId];
        if (deck && isUUID(deck.id) && !pending.some(p => p.type === 'deck' && p.deckId === item.deckId)) {
          await saveDeckSort(deck.id, deck.sortOrder, userId);
        }
      } else if (item.type === 'word_stats' && item.deckId) {
        const deck = sd.decks[item.deckId];
        if (deck) await saveWordStats(deck.id, deck.wordStats, userId);
      } else if (item.type === 'global_preset') {
        await saveGlobalPresetStats(sd.globalPresetStats, userId);
      } else if (item.type === 'preset_delete') {
        // Was seit dem Löschen neu geübt wurde, bleibt (der Eintrag kann älter sein).
        const g = sd.globalPresetStats;
        await deleteCloudPresetStats((item.keys || []).filter((k) => !g?.wordStats?.[k]),
          (item.ids || []).filter((k) => !g?.categoryProgress?.[k]), userId);
      } else if (item.type === 'word_stats_delete' && item.deckId) {
        await deleteCloudWordStats(item.deckId, userId);   // Sammlung zurückgesetzt
        const deck = sd.decks[item.deckId];                // seitdem Geübtes gleich wieder hinein
        if (deck) await saveWordStats(deck.id, deck.wordStats, userId);
      } else if (item.type === 'deck_delete' && item.deckId) {
        await deleteCloudDeck(item.deckId, userId);
      } else if (item.type === 'probetest') {
        const t = (sd.probetests || []).find((x) => x.id === item.deckId);
        if (t) await saveProbetest(t, userId);             // inzwischen gelöscht → nichts zu tun
      } else if (item.type === 'probetest_delete') {
        await deleteProbetest(item.deckId, userId);
      }
      // 'exam': wird direkt in saveExam() gespeichert, nicht via Queue
    })(), FLUSH_EINTRAG_MS, 'flush ' + item.type); } catch(e) {
      console.error('[sync] flush failed:', item.type, e.message);
      failed.push(item);
    }
  }

  // D-3: nur die abgearbeiteten Einträge entfernen. Was während des Laufs neu
  // gemerkt oder geändert wurde (neuer ts, mehr keys), bleibt stehen.
  const erledigt = new Set(pending.filter((i) => !failed.includes(i)).map((i) => JSON.stringify(i)));
  writePending(readPending().filter((p) => !erledigt.has(JSON.stringify(p))));

  // Eigene Writes erfolgreich raus → bekannte Signatur nachziehen, damit der
  // Minuten-Check NICHT den eigenen Stand als „anderes Gerät" meldet.
  // S-3: Sind alle geschriebenen Tabellen geprüft, reicht der Zeitstempel der
  // Schreibantworten — sonst wie bisher die Signatur (und dabei prüfen).
  if (failed.length === 0) {
    const eigen = { ..._eigenTs };
    const tabellen = Object.keys(eigen);
    const unbekannt = _eigenUnbekannt;
    tabellen.forEach((t) => { delete _eigenTs[t]; });
    _eigenUnbekannt = false;
    if (!tabellen.length && !unbekannt) return;   // nichts geschrieben (z.B. nur gelöscht)
    if (!unbekannt && tabellen.every((t) => _tsGeprueft.has(t))) {
      const t = _maxTs(tabellen.map((k) => ({ updated_at: eigen[k] })));
      if (!_knownSig || Date.parse(t) > Date.parse(_knownSig)) _knownSig = t;
      return;
    }
    const sig = await _signaturTabellen(userId);
    if (!sig) return;
    for (const t of tabellen) {
      // Antwort-Zeit ≥ Cloud-Stand der Tabelle → die Antwort trägt den echten Wert.
      if (sig[t] && Date.parse(eigen[t]) >= Date.parse(sig[t])) _tsGeprueft.add(t);
    }
    const s = _maxTs(Object.values(sig).filter(Boolean).map((v) => ({ updated_at: v })));
    if (s) _knownSig = s;
  }
}

/** Anzahl ausstehender Sync-Operationen (für UI-Anzeige). */
export function getPendingCount() {
  return readPending().length;
}

// ────────────────────────────────────────────────
//  MINUTEN-CHECK: hat ein ANDERES Gerät die Cloud geändert?
// ────────────────────────────────────────────────
const SIG_TIMEOUT_MS = 4000;

// Größter updated_at je Tabelle (null = Tabelle leer) oder null bei Fehler.
async function _signaturTabellen(userId) {
  const top = (tbl) => supabase.from(tbl)
    .select('updated_at').eq('user_id', userId)
    .order('updated_at', { ascending: false }).limit(1);
  try {
    await ensureFreshToken();
    const [prof, decks, ws, ps, pcp] = await withTimeout(Promise.all([
      supabase.from('profiles').select('updated_at').eq('id', userId).maybeSingle(),
      top('decks'), top('word_stats'), top('preset_stats'), top('preset_category_progress'),
    ]), SIG_TIMEOUT_MS, 'cloudSignature');
    if (prof.error || decks.error || ws.error || ps.error || pcp.error) return null;
    return {
      profiles:                 prof.data?.updated_at || null,
      decks:                    decks.data?.[0]?.updated_at || null,
      word_stats:               ws.data?.[0]?.updated_at || null,
      preset_stats:             ps.data?.[0]?.updated_at || null,
      preset_category_progress: pcp.data?.[0]?.updated_at || null,
    };
  } catch (e) {
    console.warn('[sync] cloudSignature:', e?.message);
    return null;
  }
}

/** Größter updated_at über alle Bereiche des Users (billig, kurzer Timeout). */
export async function cloudSignature(userId) {
  const sig = await _signaturTabellen(userId);
  if (!sig) return null;
  return _maxTs(Object.values(sig).filter(Boolean).map((v) => ({ updated_at: v })));
}

/** True, wenn die Cloud NEUER ist als unser zuletzt bekannter Stand (= anderes Gerät schrieb). */
export async function cloudChangedRemotely(userId) {
  if (!_knownSig) return false;          // nie geladen → nicht warnen
  const cur = await cloudSignature(userId);
  if (!cur) return false;                // Check fehlgeschlagen → nicht warnen
  return Date.parse(cur) > Date.parse(_knownSig);
}
