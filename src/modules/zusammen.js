// src/modules/zusammen.js
// Zwei Geräte, ein Konto (U-01, 21.12.2026, Auswahl des Nutzers „So bauen“).
// Vorher schob ein Gerät, das ohne Netz war, beim Start seinen ganzen Stand über den
// neueren aus der Cloud. Jetzt wird erst geladen und dann zusammengeführt:
// - Punkte, Bosse, Statistik, Tageszahlen: Cloud + was hier seit dem letzten gemeinsamen
//   Stand dazukam. Bestwerte: der höhere.
// - Wörter: je Wort der Stand mit mehr Antworten. Wortlisten: beide Änderungen.
// - Name, Figur, Ausrüstung, laufende Kampagne: das zuletzt Geänderte.
//
// „Gemeinsamer Stand“ = Basis: was dieses Gerät zuletzt sicher mit der Cloud gemeinsam
// hatte. Liegt nur auf dem Gerät (es_basis), clearStorage räumt sie beim Abmelden weg.
// Fehlt sie, zählt nichts zusammen, dann gewinnt der höhere Wert (nie doppelt zählen).
//
// Dieses Modul kennt weder Netz noch Oberfläche; sync.js ruft es auf.

const SK = 'es_basis';

const istObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
const obj = (x) => (istObj(x) ? x : {});
const liste = (x) => (Array.isArray(x) ? x : []);
const zahl = (x) => Number(x) || 0;
const kopie = (x) => (x === undefined ? undefined : JSON.parse(JSON.stringify(x)));
const alleKeys = (...o) => [...new Set(o.flatMap((x) => Object.keys(obj(x))))];

// Vergleichsform: Postgres sortiert jsonb-Schlüssel um, und Leeres (0, '', null, {}, [])
// bedeutet dasselbe wie „nicht da“.
function kanon(x) {
  if (Array.isArray(x)) return x.length ? x.map((v) => kanon(v) ?? null) : undefined;
  if (istObj(x)) {
    const o = {};
    for (const k of Object.keys(x).sort()) { const v = kanon(x[k]); if (v !== undefined) o[k] = v; }
    return Object.keys(o).length ? o : undefined;
  }
  return x || undefined;
}
const abdruck = (x) => JSON.stringify(kanon(x)) || '';
const gleich = (a, b) => abdruck(a) === abdruck(b);

// ── Der Stand in Cloud-Spalten ──
const profilZeile = (sd) => ({
  player_name: sd.playerName || '', highscore: zahl(sd.highscore), total_points: zahl(sd.totalPoints),
  active_deck_id: sd.activeDeckId || null, active_mode: sd.activeMode || 'free',
  uv_fills: Array.isArray(sd.uvFills) ? sd.uvFills : null, avatar: sd.avatar || null,
  lern_tage: sd.lernTage || null, campaign: sd.campaign || null,
});
const DECK_FELDER = { name: 'name', deckPath: 'deck_path', mode: 'mode', presetsLocked: 'presets_locked', sortOrder: 'sort_order', lastExam: 'last_exam', uvForms: 'uv_forms' };
export function deckZeile(d) {
  const z = { vocab: liste(d.vocab), preset_categories: liste(d.presetCategories), category_progress: obj(d.categoryProgress) };
  for (const f in DECK_FELDER) z[DECK_FELDER[f]] = d[f];
  z.mode = z.mode || 'free';
  z.deck_path = z.deck_path || 'none';
  return z;
}
const wortSig = (s) => [zahl(s.asked), zahl(s.correct), zahl(s.wrong), s.recent || '', s.wieder ?? ''].join('/');
export const wortSigs = (ws) => Object.fromEntries(Object.entries(obj(ws)).filter(([, s]) => istObj(s)).map(([k, s]) => [k, wortSig(s)]));

// ────────────────────────────────────────────────
//  BASIS (gemeinsamer Stand, nur auf dem Gerät)
// ────────────────────────────────────────────────
export function basisLesen(uid) {
  try { const b = JSON.parse(localStorage.getItem(SK) || 'null'); return b && b.uid === uid ? b : null; } catch (e) { return null; }
}
export function basisLoeschen() { try { localStorage.removeItem(SK); } catch (e) {} }
export function basisSichern(b) {
  // Speicher voll: lieber gar keine Basis als eine veraltete (die zählte doppelt).
  try { localStorage.setItem(SK, JSON.stringify(b)); } catch (e) { basisLoeschen(); }
}
/** Basis aus einem frisch geladenen Cloud-Stand (als Kopie, der Stand lebt weiter). */
export function basisAus(uid, state) {
  const decks = {};
  for (const id in obj(state.decks)) decks[id] = { f: deckZeile(state.decks[id]), ws: wortSigs(state.decks[id].wordStats) };
  const g = obj(state.globalPresetStats);
  return kopie({ uid, profil: profilZeile(state), decks, preset: { ws: wortSigs(g.wordStats), cp: obj(g.categoryProgress) } });
}

/**
 * Vor jedem Hochladen aufrufen; gibt die Funktion zurück, die den Erfolg einträgt.
 * Bis dahin steht der Wert als „Versuch“ in der Basis: Kam er an, ging aber die Antwort
 * verloren, erkennt das Zusammenführen ihn wieder und zählt ihn nicht ein zweites Mal.
 * art: 'profil' (nur geschriebene Spalten) | 'deck' | 'ws' | 'pws' | 'pcp'.
 */
export function vorDemHochladen(uid, art, wert, id = null) {
  const w = kopie(wert), nr = Math.random();
  const zaehlt = art === 'profil' || art === 'deck' || art === 'pcp';   // nur hier wird addiert
  const vKey = art + '|' + (id || '');
  if (zaehlt) {
    const b = basisLesen(uid) || { uid };
    b.versuch = { ...b.versuch, [vKey]: { nr, w: art === 'profil' ? { ...b.profil, ...w } : w } };
    basisSichern(b);
  }
  return (neueId = id) => {
    const b = basisLesen(uid);
    if (!b) return;
    if (zaehlt) {
      if (b.versuch?.[vKey]?.nr !== nr) return;   // inzwischen neu geladen: die Basis ist schon weiter
      delete b.versuch[vKey];
    }
    if (art === 'profil') b.profil = { ...b.profil, ...w };
    else if (art === 'deck' || art === 'ws') { b.decks = b.decks || {}; b.decks[neueId] = { ...b.decks[neueId], [art === 'deck' ? 'f' : 'ws']: w }; }
    else { b.preset = b.preset || {}; b.preset[art === 'pws' ? 'ws' : 'cp'] = w; }
    basisSichern(b);
  };
}
/** Rundenzähler gelöschter Vorlagen fangen in der Cloud wieder bei 0 an. */
export function basisVorlagenWeg(uid, presetIds) {
  const b = basisLesen(uid);
  if (!b?.preset?.cp || !presetIds.length) return;
  presetIds.forEach((k) => { delete b.preset.cp[k]; });
  basisSichern(b);
}

// ────────────────────────────────────────────────
//  ZUSAMMENFÜHREN  (b = Basis, l = hier, c = Cloud)
// ────────────────────────────────────────────────
// hatBasis: gibt es einen gemeinsamen Stand? hierNeuer: wurde hier zuletzt geändert?
const regeln = (hatBasis, hierNeuer) => ({
  hatBasis,
  eins(b, l, c) {
    if (gleich(l, c)) return c;
    if (hatBasis && gleich(l, b)) return c;
    if (hatBasis && gleich(c, b)) return l;
    return hierNeuer ? l : c;
  },
  plus: (b, l, c, min = 0) => (hatBasis ? Math.max(min, zahl(c) + zahl(l) - zahl(b)) : Math.max(zahl(l), zahl(c))),
  hoch: (b, l, c) => (hatBasis && zahl(l) === zahl(b) ? zahl(c) : Math.max(zahl(l), zahl(c))),
});

function woerterStaende(b, l, c) {
  const aus = { ...obj(c) };
  for (const k in obj(l)) {
    if (!istObj(l[k]) || (b && b[k] === wortSig(l[k]))) continue;   // hier nicht geübt: Cloud gilt (auch „gelöscht“)
    const d = aus[k], mehr = d ? (zahl(l[k].asked) - zahl(d.asked) || zahl(l[k].correct) - zahl(d.correct)) : 1;
    if (mehr >= 0) aus[k] = l[k];
  }
  for (const k in obj(b)) if (!obj(l)[k] && aus[k] && wortSig(aus[k]) === b[k]) delete aus[k];   // hier gelöscht
  return aus;
}

// Listen (Wörter einer Sammlung, Vorlagen): Dazugekommenes beider Seiten bleibt,
// Gelöschtes beider Seiten geht.
function listen(r, b, l, c, schluessel) {
  if (gleich(l, c) || (r.hatBasis && gleich(l, b))) return liste(c);
  if (r.hatBasis && gleich(c, b)) return liste(l);
  const vorher = new Set(r.hatBasis ? liste(b).map(abdruck) : []), hier = new Set(liste(l).map(abdruck));
  const aus = liste(c).filter((x) => !vorher.has(abdruck(x)) || hier.has(abdruck(x)));
  const da = new Set(aus.map(schluessel));
  for (const x of liste(l)) {
    if (vorher.has(abdruck(x)) || da.has(schluessel(x))) continue;
    aus.push(x); da.add(schluessel(x));
  }
  return aus;
}
const wortKey = (v) => String(v?.de).trim().toLowerCase() + '|' + String(v?.en).trim().toLowerCase();

function runden(r, b, l, c) {
  const aus = { ...obj(c) };
  for (const k in obj(l)) {
    const L = obj(l[k]), B = obj(obj(b)[k]), C = obj(aus[k]);
    if (r.hatBasis && gleich(L, B)) continue;
    aus[k] = { ...C, played: r.plus(B.played, L.played, C.played), correct: r.plus(B.correct, L.correct, C.correct), bestStreak: r.hoch(B.bestStreak, L.bestStreak, C.bestStreak) };
  }
  return aus;
}

// Schmiede-Stationen werden nur angehängt. Ausrüstung zeigt über die Stationsnummer
// auf ihr Teil (f:<Nr>:…), darum gibt es die neue Nummer jeder Station dazu.
function stationen(r, b, l, c) {
  const nr = {};
  if (!Array.isArray(l)) return { fills: c, nr };
  if (!Array.isArray(c)) return { fills: l, nr };
  let n = r.hatBasis ? liste(b).length : 0;
  if (!r.hatBasis) while (n < l.length && n < c.length && gleich(l[n], c[n])) n++;
  const aus = c.slice();
  for (let i = n; i < l.length; i++) {
    let j = aus.findIndex((x, k) => k >= n && gleich(x, l[i]));
    if (j < 0) j = aus.push(l[i]) - 1;
    nr[i] = j;
  }
  return { fills: aus, nr };
}
const umnummerieren = (e, nr) => Object.fromEntries(Object.entries(obj(e)).map(([k, v]) => {
  const t = typeof v === 'string' && /^f:(\d+):(.*)$/.exec(v);
  return [k, t && nr[t[1]] !== undefined ? `f:${nr[t[1]]}:${t[2]}` : v];
}));

const tagNr = (k) => Math.round(Date.parse(k + 'T00:00:00Z') / 864e5);
function lernTage(r, b, l, c) {
  const B = obj(b), L = obj(l), C = obj(c), bw = obj(B.wochen), cw = obj(C.wochen);
  const tage = {}, wochen = { ...cw };
  for (const k of alleKeys(L.tage, C.tage)) { const n = r.plus(obj(B.tage)[k], obj(L.tage)[k], obj(C.tage)[k]); if (n) tage[k] = n; }
  let doppelt = 0;   // dieselbe Woche auf beiden Geräten geschafft und belohnt
  for (const k in obj(L.wochen)) {
    const w = obj(L.wochen[k]);
    // Beide haben ohne Netz je eine neue Woche angefangen: Es ist eine, die frühere.
    const z = cw[k] ? k : (r.hatBasis && !bw[k] ? Object.keys(cw).find((x) => !bw[x] && Math.abs(tagNr(x) - tagNr(k)) < 7) : null);
    if (!z) { wochen[k] = w; continue; }
    if (r.hatBasis && w.ok && !obj(bw[k]).ok && cw[z].ok) doppelt++;
    delete wochen[z];
    wochen[k < z ? k : z] = { ...cw[z], ...(w.ok || cw[z].ok ? { ok: 1 } : {}) };
  }
  return { lt: { ...C, ...(C.ziel ? {} : { ziel: L.ziel }), tage, wochen }, doppelt };
}

const LAUF = ['run', 'round', 'runLen', 'freeStart', 'carryPotions'];   // gehört zusammen
const nur = (o, felder) => Object.fromEntries(felder.map((k) => [k, obj(o)[k]]));
function zahlenBaum(r, b, l, c) {   // Archiv: alles zählt zusammen, nur die Serie ist ein Bestwert
  const aus = { ...obj(c) };
  for (const k in obj(l)) aus[k] = istObj(l[k]) ? zahlenBaum(r, obj(b)[k], l[k], obj(c)[k]) : r[k === 'serie' ? 'hoch' : 'plus'](obj(b)[k], l[k], obj(c)[k]);
  return aus;
}
function kampagne(r, b, l, c, nr, talerZurueck) {
  if (!istObj(l)) return c;
  const B = obj(b), C = obj(c), aus = {};
  for (const k of alleKeys(l, C)) aus[k] = r.eins(B[k], l[k], C[k]);   // Einzelwerte, auch unbekannte Felder
  Object.assign(aus, r.eins(nur(B, LAUF), nur(l, LAUF), nur(C, LAUF)));
  const an = umnummerieren(l.equipment, nr);
  aus.equipment = obj(r.eins(B.equipment, gleich(l.equipment, B.equipment) ? l.equipment : an, C.equipment));
  aus.claimed = [...new Set([...liste(C.claimed), ...liste(l.claimed)])];
  aus.talerSpent = r.plus(B.talerSpent, l.talerSpent, C.talerSpent, -Infinity) + talerZurueck;
  aus.bossWins = r.plus(B.bossWins, l.bossWins, C.bossWins);
  const bs = obj(B.stats), ls = obj(l.stats), cs = obj(C.stats);
  aus.stats = {};
  for (const k of alleKeys(ls, cs)) aus.stats[k] = r[/^best/.test(k) ? 'hoch' : 'plus'](bs[k], ls[k], cs[k]);
  // Bosse im längsten Lauf gehören zu genau diesem Lauf.
  if ('bestRunBosses' in aus.stats) aus.stats.bestRunBosses = zahl((zahl(ls.bestRun) > zahl(cs.bestRun) && aus.stats.bestRun === zahl(ls.bestRun) ? ls : cs).bestRunBosses);
  for (const f of ['cfZeit', 'geuebt']) {   // je Wort der spätere Tag
    aus[f] = { ...obj(C[f]) };
    for (const k in obj(l[f])) if (!r.hatBasis || obj(B[f])[k] !== l[f][k]) aus[f][k] = Math.max(zahl(l[f][k]), zahl(aus[f][k]));
  }
  if (l.archiv || C.archiv) aus.archiv = zahlenBaum(r, B.archiv, l.archiv, C.archiv);
  if (l.tourSeen === true || C.tourSeen === true) aus.tourSeen = true;
  return aus;
}

/**
 * Führt den frisch geladenen Cloud-Stand (state, wird verändert) mit dem Stand dieses
 * Geräts zusammen. Nur was in der Merkliste (offen) steht; alles andere gilt wie in der Cloud.
 *   zeiten: { profil, decks: { id } } letzte Änderung in der Cloud
 *   istNeu(id): Sammlung war noch nie in der Cloud
 *   wochenTaler: Belohnung fürs Wochenziel (gibt es je Woche nur einmal)
 */
export function zusammenfuehren({ state, lokal, basis, offen, zeiten = {}, istNeu, wochenTaler = 0 }) {
  const neuer = (p, ts) => zahl(p.ts) > (Date.parse(ts) || 0);
  const versuch = obj(basis?.versuch);
  const ld = obj(lokal.decks);

  for (const p of offen) {
    const id = p.deckId, l = id && ld[id], c = id && state.decks[id], b = id ? basis?.decks?.[id] : null;
    if (!l) continue;
    if (p.type === 'deck' && !c) {
      if (istNeu(id)) state.decks[id] = l;   // hier angelegt; sonst auf dem anderen Gerät gelöscht
    } else if ((p.type === 'deck' || p.type === 'deck_sort') && c !== l) {
      const r = regeln(!!b?.f, neuer(p, zeiten.decks?.[id])), B = { ...obj(b?.f) }, L = deckZeile(l), C = deckZeile(c);
      const v = obj(versuch['deck|' + id]?.w);   // kam an, nur die Antwort fehlte
      for (const k in v) if (r.hatBasis && gleich(v[k], C[k])) B[k] = v[k];
      if (p.type === 'deck_sort') { c.sortOrder = r.eins(B.sort_order, L.sort_order, C.sort_order); continue; }
      for (const f in DECK_FELDER) c[f] = r.eins(B[DECK_FELDER[f]], L[DECK_FELDER[f]], C[DECK_FELDER[f]]);
      c.vocab = listen(r, B.vocab, L.vocab, C.vocab, wortKey);
      c.presetCategories = listen(r, B.preset_categories, L.preset_categories, C.preset_categories, String);
      c.categoryProgress = runden(r, B.category_progress, L.category_progress, C.category_progress);
    } else if (p.type === 'word_stats' && c && c !== l) {
      c.wordStats = woerterStaende(b?.ws, l.wordStats, c.wordStats);
    }
  }

  if (offen.some((p) => p.type === 'global_preset')) {
    const g = state.globalPresetStats, l = obj(lokal.globalPresetStats), b = basis?.preset;
    g.wordStats = woerterStaende(b?.ws, l.wordStats, g.wordStats);
    const v = versuch['pcp|'];
    g.categoryProgress = runden(regeln(!!b?.cp), v && gleich(v.w, g.categoryProgress) ? v.w : b?.cp, l.categoryProgress, g.categoryProgress);
  }

  const p = offen.find((x) => x.type === 'profile');
  if (p) {
    const L = profilZeile(lokal), C = profilZeile(state);
    const ort = { active_deck_id: null, active_mode: null };   // sagt nichts über den Fortschritt
    const v = versuch['profil|']?.w;
    const B = v && gleich({ ...v, ...ort }, { ...C, ...ort }) ? v : basis?.profil;
    const r = regeln(!!B, neuer(p, zeiten.profil)), b = obj(B);
    state.playerName = r.eins(b.player_name, L.player_name, C.player_name) || C.player_name || L.player_name;
    state.totalPoints = r.plus(b.total_points, L.total_points, C.total_points);
    state.highscore = r.hoch(b.highscore, L.highscore, C.highscore);
    state.avatar = r.eins(b.avatar, L.avatar, C.avatar) || C.avatar || L.avatar;
    state.activeMode = r.eins(b.active_mode, L.active_mode, C.active_mode);
    const deckId = r.eins(b.active_deck_id, L.active_deck_id, C.active_deck_id);
    state.activeDeckId = [deckId, C.active_deck_id].find((x) => x && state.decks[x]) || Object.keys(state.decks)[0] || null;
    const s = stationen(r, b.uv_fills, L.uv_fills, C.uv_fills);
    state.uvFills = s.fills;
    const t = lernTage(r, b.lern_tage, L.lern_tage, C.lern_tage);
    state.lernTage = t.lt;
    state.campaign = kampagne(r, b.campaign, L.campaign, C.campaign, s.nr, t.doppelt * wochenTaler);
  }
  return state;
}
