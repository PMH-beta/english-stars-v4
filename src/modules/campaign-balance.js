// src/modules/campaign-balance.js
// Alle Balancing-Zahlen der Kampagne an einem Ort — nachjustieren ohne Logik anzufassen.

// Spieler-HP pro Run.
export const HP_MAX = 60;

// LU-08 (24.11.2026): Nach einer Niederlage am Boss einmal weiterkämpfen — volle
// Leben, der Boss behält seinen Stand. Teurer als ein neuer Einsatz (2).
export const BOSS_NOCHMAL_TALER = 3;

// Gegner je Knotentyp. Wellen sind UNBEGRENZT — der Kampf endet erst bei Gegner-HP 0
// (Sieg) oder Spieler-HP 0 (Tod). hp steuert also die Kampflänge, dmg = Spieler-HP-
// Verlust pro verlorener Welle. Seit 09.10.2026 (F-79) 30 % weniger Leben (vorher
// 22/36/58): mit der Faust 4/7/11 gewonnene Wellen in Runde 1 statt 6/9/15. Die
// Unregelmäßigen (Spirale) sind seitdem so stark wie normale Gegner — stärker ist
// nur der Boss (Wunsch des Nutzers, vorher 25/11).
// Seit 14.12.2026 gelten die Werte für ein Kind OHNE Waffe in Runde 1; mit Waffe wächst
// der Gegner ein Stück mit (WAFFE_ANTEIL_HP). Vorher 15/9 und 41/16 für alle: mit Stab
// reichten 2 Antworten je Gegner – bis Runde 6. Ziel (Wunsch des Nutzers): fordernd, der
// Einsatz soll überlegt sein; Jüngere schaffen die ersten Runden, Ältere und Talente
// kommen weiter. Grundlage: Simulation je Schulart und Klasse, geeicht an echten
// Spielständen (bugs/simulation-2026-12-14, kurve.mjs).
export const ENEMY = {
  fight:     { hp: 15, dmg: 7, icon: '👾', name: 'Wortgeist' },
  irregular: { hp: 15, dmg: 7, icon: '🌀', name: 'Gestaltwandler' },   // Phase 2
  boss:      { hp: 38, dmg: 13, icon: '🐉', name: 'Boss' },
};

// Schwierigkeit steigt mit jeder abgeschlossenen Runde (= Boss-Siege bisher, round=0
// in der allerersten Runde): +36 % Schaden und +12 % Leben pro Runde (14.12.2026,
// vorher 15/8). Mit Gold-Waffe braucht ein Gegner damit 3 richtige Antworten in Runde 1,
// 4 ab Runde 3 und 5 ab Runde 8; der Boss 7, 9 und 13.
export const ROUND_SCALE = 0.36;
export const ROUND_SCALE_HP = 0.12;

// Das LEBEN des Gegners wächst mit der angelegten Waffe mit (14.12.2026): um rund die
// Hälfte dessen, was die Waffe gegenüber der Faust stärker ist (Faust 15 → Stahl 23 →
// Gold 27, also 4 → 3 → 3 Treffer). Der SCHADEN bewusst nicht: sonst wäre Gold in manchen
// Runden schlechter als Stahl (gleich viele Treffer nötig, aber härtere Schläge).
export const WAFFE_ANTEIL_HP = 0.55;

// Zeit je Runde (F-102, 15.10.2026; hebt F-83 „bleibt gleich“ auf): mit jeder
// abgeschlossenen Runde 5 % weniger Grundzeit in jedem Minispiel, höchstens 40 %
// weniger (ab Runde 9 bleibt es bei 60 %). Zeitboni (Handschuhe, Stab, Zeittrank)
// kommen danach unverändert obendrauf.
export const ROUND_TIME_STEP = 0.05;
export const ROUND_TIME_MIN = 0.6;
export function roundTimeFactor(round) {
  return Math.max(ROUND_TIME_MIN, 1 - ROUND_TIME_STEP * Math.max(0, round || 0));
}
// weapon = angelegte Waffe (equippedWeapon); der Schwert-Vorteil zählt nicht mit.
export function scaledEnemy(type, round, weapon) {
  const base = ENEMY[type] || ENEMY.fight;
  const r = Math.max(0, round || 0);
  const schaden = (weapon?.dmg || FIST_DMG) - (weapon?.type === 'schwert' ? PERK_SCHWERT_DMG : 0);
  const mehr = Math.max(0, schaden / FIST_DMG - 1);
  return { ...base,
    hp: Math.round(base.hp * (1 + WAFFE_ANTEIL_HP * mehr) * (1 + ROUND_SCALE_HP * r)),
    dmg: Math.round(base.dmg * (1 + ROUND_SCALE * r)) };
}

// Waffenschaden pro gewonnener Welle: ohne Schmiede-Waffe kämpft die Faust;
// mit Waffe = WEAPON_BASE_DMG + fertige Teile (1–5 → 4–8). „Verzaubert" (alle
// 5 Teile inkl. Verzaubern-Slot) ist damit automatisch die 8er-Stufe.
// Gold (= Past Participle) ist das wertvollere Material: +2 Grundschaden.
export const FIST_DMG = 4;
export const WEAPON_BASE_DMG = 3;
export const WEAPON_GOLD_BONUS = 2;

// Formen-Bonus (nur 🌀/👑, dort gibt es Formen-Wellen): Stahl-Waffe (= Simple Past)
// +2 Schaden auf Past-Wellen, Gold-Waffe (= Past Participle) +2 auf PP-Wellen.
export const FORM_BONUS = 2;

// 🔥 Rastplatz: Heilung (auf hpMax gedeckelt).
export const REST_HEAL = 15;

// 🔥 Lagerfeuer (30.11.2026, wie Slay the Spire, ersetzt LU-03 „eine Reihe 8–10“):
// Die Reihe direkt vor dem Boss ist immer Lagerfeuer. Dazu ab Reihe FEUER_AB_REIHE
// (0 = Start, 12 = Boss) verstreute Feuer mit Wahrscheinlichkeit FEUER_STREU je Feld —
// nie zwei direkt hintereinander auf einem Weg, Abzweige vom selben Feld nie beide
// Feuer. Dort wählt das Kind: Ausruhen (REST_HEAL) oder Feuerprobe (Funken-Takt).
// Feuerprobe: mind. FUNKEN_ZIEL von FUNKEN_ANZAHL Funken im Fenster getroffen →
// zufällig Stärke, Schutz oder Zeit bis zum Ende der Karte (inkl. Boss); Höhe
// FEUER_BONUS × FEUER_MULT (×2 ab Runde 4, ×3 ab Runde 8). Misslungen = nichts.
export const FEUER_AB_REIHE = 3;      // Reihe 4 von unten (Reihen 1–3 nie Feuer)
export const FEUER_STREU = 0.12;
export const FUNKEN_ANZAHL = 10;
export const FUNKEN_ZIEL = 8;
export const FUNKEN_STEIG_MS = 1500;     // vom Feuer bis zur goldenen Linie
export const FUNKEN_FENSTER_MS = 140;    // ± um die Linie zählt als Treffer
// Abstand der Funken (ms nach dem Start): gleichmäßiger Takt mit zwei schnellen Doppeln.
export const FUNKEN_TAKT = [0, 750, 1500, 2250, 2625, 3000, 3750, 4500, 5250, 5625];
export const FEUER_BONUS = { staerke: 1, schutz: 2, zeitMs: 1000 };
// Weitere Lagerfeuer-Spiele (10.12.2026, feuer-spiele.js) — kommen zufällig statt des
// Funken-Takts; bestanden = gleiche Belohnung (FEUER_BONUS × feuerMult).
// Holzturm: ein Scheit pendelt über dem Feuer, Tippen lässt es fallen; landet es
// höchstens HOLZ_TREFFER_PX neben der Mitte des Stapels, zählt es.
export const HOLZ_ANZAHL = 10;
export const HOLZ_ZIEL = 8;
// Das Scheit pendelt ±HOLZ_WEITE_PX; über der Mitte ist es am schnellsten. Zeitfenster dort
// = TREFFER_PX × PENDEL_MS / (π × WEITE): bei 3200 ms ±138 ms (wie die Funken, ±140), bei
// 2300 ms ±100 ms. Steht der Stapel schief (nicht in der Mitte), wird es leichter.
export const HOLZ_WEITE_PX = 96;
export const HOLZ_TREFFER_PX = 26;
export const HOLZ_PERFEKT_PX = 9;
export const HOLZ_PENDEL_MS = [3200, 3100, 3000, 2900, 2800, 2700, 2600, 2500, 2400, 2300];   // eine Schwingung hin und zurück
export const HOLZ_WARTE_MS = 6000;    // nicht getippt → das Scheit fällt von selbst (daneben)
// Glühwürmchen: vier Glühwürmchen leuchten ein Muster vor, nachtippen. Ein Punkt nur für
// ein ganz richtig nachgetipptes Muster (15.12.2026, Nutzer: „Das Muster muss zählen …
// Man muss alle ausgewählt haben, um einen Punkt zu bekommen“; vorher zählte jeder Ton).
// Sechs Muster, jedes neu gewürfelt, so viele Töne lang wie hier angegeben.
export const GLUEH_FOLGEN = [2, 3, 3, 4, 4, 5];
export const GLUEH_ZIEL = 4;
export const GLUEH_ZEIGEN_MS = 520;    // je Ton beim Vorspielen
export const GLUEH_WARTE_MS = 5000;    // so lange wartet ein Ton aufs Nachtippen

export function feuerMult(runde) { return runde >= 8 ? 3 : runde >= 4 ? 2 : 1; }

// Buchstabensturm (Minispiel).
export const STORM_BASE_MS = 20000;        // Grundzeit
export const STORM_PER_LETTER_MS = 2000;   // +2 s je Buchstabe ab dem 6.
export const STORM_PENALTY_MS = 2000;      // Zeitstrafe bei falschem Buchstaben
// LU-20 (24.11.2026): sehr lange Woerter im Sturm sind zaeh statt schwer -> ab
// STORM_VORGABE_AB Buchstaben stehen die ersten STORM_VORGABE schon in der Wortleiste.
export const STORM_VORGABE_AB = 12;
export const STORM_VORGABE = 2;
// HP-Verlust je Fehlgriff — gilt in JEDEM Minispiel (falscher Buchstabe, falscher
// Meteor, falsches Echo-Wort, Fehlurteil): ein Fehler beendet die Welle nicht mehr,
// er kostet Leben und das Minispiel läuft weiter.
export const STORM_MISS_DMG = 5;   // 14.12.2026, vorher 6: in Runde 1 kostet ein Fehlgriff weniger als die ganze Welle
// B-03 (10.12.2026): ein Fehlgriff kostet mit der Runde mehr — mindestens STORM_MISS_DMG,
// sonst dieser Anteil vom Schaden des Gegners (Boss in Runde 10: 40 → 16). Raten soll sich
// nicht mehr lohnen; das Minispiel läuft wie bisher weiter.
export const MISS_DMG_ANTEIL = 0.4;
export const WEAK_TIME_BONUS = 0.25;       // +25 % Zeit bei unsicheren Wörtern
export const WEAK_EMA = 0.5;               // „unsicher" = EMA darunter (oder <3 Versuche)

// Wort-Meteoriten (Minispiel).
export const METEOR_FALL_MS = 9000;        // Fallzeit des richtigen Meteoriten
export const METEOR_MIN_MS = 7000;         // K-11: Untergrenze der Fallzeit (Rundenkuerzung), Boni kommen oben drauf
export const METEOR_COUNT = 4;             // 1 richtig + 3 falsch

// Echo-Fang (Minispiel).
export const ECHO_TIME_MS = 15000;
export const ECHO_CHOICES = 5;             // 1 richtig + 4 falsch

// Stimmt das? (Minispiel): mehrere Wortpaare hintereinander beurteilen. Ein Fehl-
// urteil beendet die Welle sofort — die Zeit gilt für ALLE Paare zusammen.
// 22 s seit 09.10.2026 (F-81, vorher 17 s — man musste sich zu sehr beeilen).
export const TF_PAIRS = 3;
export const TF_TIME_MS = 22000;

// ── Wortauswahl im Kampf: drei Töpfe + Fälligkeit (LU-04, Konzept 19.11.) ──
// Der Kampf führt einen EIGENEN Lernstand je Wort (Stat-Suffix _cf) — getrennt von
// den Vokabel-Stats, ohne Einfluss auf Taler, Deck-Prozente oder Statistik-Seiten.
// Ein Wort gilt als „gelernt", wenn es CF_MIN_ASKED-mal dran war und sein EMA über
// CF_MASTER liegt.
// Eigene Wörter kommen erst in den Kampf, wenn sie im normalen Deck-Üben mindestens
// CF_SEEN_MIN-mal dran waren (in EINER der Arten) — der Kampf ist Wiederholung.
export const CF_MIN_ASKED = 3;
export const CF_MASTER = 0.9;
export const CF_NO_REPEAT = 6;             // so viele zuletzt gezogene Wörter bleiben gesperrt
export const CF_SEEN_MIN = 2;
export const CF_LEARNED_WEIGHT = 0.35;     // gelernte Wörter: seltener, aber nie ganz weg

// Drei Töpfe je Art. Wörter: A = selbst angelegte Deck-Wörter, B = übernommene und
// geübte Vorlagen-Wörter, C = Vorlagen, die das Kind noch nie genutzt hat. Verben:
// A = in Schmiede/Training geübt, B = schon im Kampf dran, C = noch nie dran.
// Anteil je Welle nach Runde (Runde 1 = erste Karte); ein leerer Topf gibt seinen
// Anteil an die anderen ab.
export const CF_TOPF_MIX = [
  { bis: 3,        a: 0.70, b: 0.20, c: 0.10 },
  { bis: 9,        a: 0.60, b: 0.25, c: 0.15 },
  { bis: Infinity, a: 0.50, b: 0.30, c: 0.20 },
];
// Spannungsbogen je Karte: im ersten Drittel der Reihen kommt nur die Hälfte von C
// (der Rest geht an A), im letzten Drittel bekommt C 10 % von A, und Fälliges und
// Schwaches wiegt dort CF_BOGEN_SPAET_W-fach.
// Ein Topf bekommt seinen vollen Anteil nur, wenn darin genug dran ist: gemessen an der
// Summe der Gewichte seiner Wörter im Vergleich zu CF_TOPF_VOLL neuen, fälligen Wörtern
// (15.12.2026, Nutzer: „wieso da nur die Zahlen kommen, wo ich auch normale Wörter habe“ —
// sieben selbst angelegte Wörter bekamen 70 % aller Aufgaben). Weniger → Anteil schrumpft
// im selben Verhältnis, der Rest geht an die anderen Töpfe.
export const CF_TOPF_VOLL = 20;
export const CF_BOGEN_FRUEH_C = 0.5;
export const CF_BOGEN_SPAET_C = 0.10;
export const CF_BOGEN_SPAET_W = 1.5;
// Topf C (Wörter): neue Wörter kommen aus EINER Stufe (0 leicht · 1 mittel · 2 schwer ·
// 3 B1/B2), die sich dem Kind anpasst (LU-06, 24.11.2026): von den letzten
// CF_STUFE_FENSTER neuen Wörtern beim ersten Mal mind. CF_STUFE_HOCH richtig → Stufe
// höher, höchstens CF_STUFE_RUNTER richtig → Stufe tiefer. Start = schwerste Vorlage,
// die schon in einem eigenen Deck steht.
// Höchstens CF_NEU_OFFEN angefangene, noch nicht gelernte neue Wörter gleichzeitig —
// erst wenn eins sitzt, kommt ein weiteres neues dazu.
export const CF_STUFE_FENSTER = 10;
export const CF_STUFE_HOCH = 8;
export const CF_STUFE_RUNTER = 4;
export const CF_STUFE_MAX = 3;
export const CF_NEU_OFFEN = 12;
// Fälligkeit: Abstand bis zum nächsten Mal im Kampf, je Stufe (box). Richtig an einem
// neuen Tag → eine Stufe höher, falsch → zurück auf Stufe 0 (1 Tag).
export const CF_ABSTAND = [1, 3, 7, 14, 30];
export const CF_W_FAELLIG = 3;             // fällig oder noch nie im Kampf dran: hoch
export const CF_W_NICHT_FAELLIG = 0.15;    // gerade im Kampf dran, noch nicht fällig: sehr niedrig
export const CF_W_GEUEBT = 3;              // in den letzten CF_GEUEBT_TAGE Tagen geübt, im Kampf seitdem nicht dran: wie fällig × 3
export const CF_GEUEBT_TAGE = 2;

// 🌀-Verben: eine Form zählt erst als „geübt" (Topf A), wenn sie in der Schmiede/im
// Training mindestens VERB_OWN_SEEN_MIN-mal dran war. Topf C: höchstens eine Stufe
// über dem höchsten geübten Verb; der Schwerpunkt der Stufe wandert bis Runde
// VERB_BOGEN_BIS von 1 auf 5 (Glocke — leichte Stufen bleiben immer möglich).
export const VERB_OWN_SEEN_MIN = 2;
export const VERB_BOGEN_BIS = 16;
export const VERB_TIER_SPREAD = 1.6;       // Breite der Glocke (größer = flacher)
export const VERB_TIER_FLOOR = 0.08;       // Mindestgewicht: leichte Stufen fallen nie ganz weg
export const VERB_FILLED_BONUS = 1.6;      // selbst befüllte Sternbild-Verben bevorzugt

// ── Ausrüstung (alles wird in der Schmiede gebaut) ──
// Rüstungs-Wirkung nach MATERIAL (stahl = Past-Form, gold = PP-Form) plus
// verzaubert-Bonus OBENDRAUF (alle 5 Teile fertig) — so ist Gold auf jeder
// Stufe besser als Stahl (z. B. Helm: Stahl 1, Gold 2).
export const EQUIP_EFFECT = {
  head: { stahl: 1, gold: 2, verzaubert: 0 },            // abgewehrte Wellen pro Kampf
  body: { stahl: 3, gold: 6, verzaubert: 3 },            // max. HP
  arms: { stahl: 2000, gold: 3000, verzaubert: 2000 },   // Zeitbonus je Minispiel (ms)
  legs: { stahl: 0.09, gold: 0.19, verzaubert: 0.06 },   // Ausweich-Chance (B-04: fertig 15 / 25 %)
};
// B-04 (10.12.2026): Die fertige Rüstung gibt zusätzlich Schutz — so viel weniger Schaden
// bei JEDEM Treffer des Gegners und jedem Fehlgriff, mindestens 1 bleibt.
export const RUESTUNG_SCHUTZ = { stahl: 2, gold: 3 };
// B-04: Talisman = fester Bonus-Schaden in JEDER Formen-Welle (auch am Boss), statt
// vorher ×1,5 / ×1,75 nur an 🌀-Knoten. Sonnen-Talisman (Gold) stärker (F-100).
export const TALISMAN_BONUS = { stahl: 3, gold: 5 };
// W-3 (24.11.2026): Vokabel-Sammlungen bringen erst ab so vielen Wörtern Taler —
// sonst gäbe eine 1-Wort-Sammlung schnell 3 Taler. Kleinere bleiben übbar.
export const TALER_MIN_WOERTER = 10;

export const RING_POTION_BONUS = 1;        // 💍 Silber-Ring: +1 Trank-Auswahl am 💎 (3→4)
// K-2 (24.11.2026): mehr als 4 Sorten gibt es nicht — der Kronenring zeigt darum wie
// Silber 4 zur Wahl, dafür nimmt man 2 davon (vorher +2 = 5, wirkte wie Silber).
export const RING_POTION_BONUS_GOLD = 1;   // Kronenring: +1 Trank-Auswahl (3→4)
export const RING_GOLD_NEHMEN = 2;         // Kronenring: so viele Tränke nimmt man am 💎
// 🐾 gefangene Fehlgriffe pro Kampf — nach Material (Gold besser als Stahl).
export const COMPANION_GUARDS = { stahl: 1, gold: 2 };

// Formen ×3 (Nutzer 16.12.2026: „Gleich stark, anderer Schwerpunkt“): Wirkung der neuen Teile,
// fertig geschmiedet, je Material. Die Grundteile (Helm, Rüstung, Handschuhe, Stiefel, Ring,
// Talisman, Gefährte) wirken wie oben. Ein neues Teil hat die Hauptwirkung seines Fachs, wo es
// geht etwas kleiner, dazu eine Nebenwirkung; Gold ist in jedem Wert mindestens so stark wie Stahl.
// Wo die Hauptwirkung nicht kleiner geht (1 Abwehr, 1 Trank, Gefährte), ist die Nebenwirkung klein.
// „trank“ nur beim Ring: es gibt 4 Tränke, ab +1 sieht man schon alle — ein zweites +1 wäre wertlos.
// Schlüssel: leben (max. Leben), schutz (weniger Schaden je Treffer), zeit (ms je Minispiel),
// ausweichen (Anteil), abwehr (abgewehrte Wellen), formen (Schaden in Formen-Wellen),
// trank (+1 Trank zur Wahl am Schatz), fang (Fehlgriffe, die der Gefährte abfängt).
// Richtwerte aus bugs/formen-x3/werte.mjs (Siegquote je Wirkung, Simulation 14.12.).
export const TEIL_WIRKUNG = {
  // Kopf — Hauptwirkung Abwehr (Helm: 1 / 2)
  hoernerhelm:     { stahl: { abwehr: 1, leben: 1 },              gold: { abwehr: 1, leben: 3 } },
  fluegelhelm:     { stahl: { abwehr: 1, ausweichen: 0.05 },      gold: { abwehr: 1, ausweichen: 0.15 } },
  kronhelm:        { stahl: { abwehr: 1, leben: 1, zeit: 500 },   gold: { abwehr: 1, leben: 2, zeit: 1000 } },
  drachenhelm:     { stahl: { abwehr: 1, formen: 1 },             gold: { abwehr: 1, formen: 2 } },
  stirnreif:       { stahl: { abwehr: 1, zeit: 1000 },            gold: { abwehr: 1, zeit: 2000 } },
  // Körper — Hauptwirkung Leben + Schutz (Rüstung: 6 + 2 / 9 + 3)
  umhangruestung:  { stahl: { leben: 3, schutz: 2, ausweichen: 0.10 }, gold: { leben: 6, schutz: 3, ausweichen: 0.15 } },
  kettenhemd:      { stahl: { leben: 3, schutz: 2, zeit: 500 },        gold: { leben: 6, schutz: 3, zeit: 500 } },
  schuppenpanzer:  { stahl: { leben: 1, schutz: 1, abwehr: 1 },        gold: { leben: 2, schutz: 2, abwehr: 1 } },
  stachelpanzer:   { stahl: { leben: 3, schutz: 2, formen: 1 },        gold: { leben: 6, schutz: 3, formen: 2 } },
  wappenrock:      { stahl: { leben: 3, schutz: 2, zeit: 500, ausweichen: 0.05 }, gold: { leben: 6, schutz: 3, zeit: 500, ausweichen: 0.05 } },
  // Hände — Hauptwirkung Zeit (Handschuhe: 4 s / 5 s)
  armschienen:     { stahl: { zeit: 3000, leben: 2 },             gold: { zeit: 4000, leben: 3 } },
  krallenhandschuhe: { stahl: { zeit: 3000, formen: 1 },          gold: { zeit: 4000, formen: 2 } },
  faustschild:     { stahl: { zeit: 3000, ausweichen: 0.10 },     gold: { zeit: 4000, ausweichen: 0.15 } },
  runenarmbaender: { stahl: { zeit: 3000, leben: 1, ausweichen: 0.05 }, gold: { zeit: 4000, leben: 2, ausweichen: 0.05 } },
  // Füße — Hauptwirkung Ausweichen (Stiefel: 15 % / 25 %)
  fluegelstiefel:  { stahl: { ausweichen: 0.10, zeit: 500 },      gold: { ausweichen: 0.18, zeit: 1000 } },
  beinschienen:    { stahl: { ausweichen: 0.10, leben: 1 },       gold: { ausweichen: 0.18, leben: 2 } },
  spornstiefel:    { stahl: { ausweichen: 0.10, leben: 1, zeit: 500 }, gold: { ausweichen: 0.18, leben: 1, zeit: 500 } },
  stachelstiefel:  { stahl: { ausweichen: 0.10, formen: 1 },      gold: { ausweichen: 0.18, formen: 1 } },
  // Ring — Hauptwirkung Trank-Wahl (Ring: +1 / +1 und 2 nehmen)
  doppelring:      { stahl: { trank: 1, leben: 2 },               gold: { trank: 1, leben: 5 } },
  siegelring:      { stahl: { trank: 1, formen: 1 },              gold: { trank: 1, formen: 3 } },
  schlangenring:   { stahl: { trank: 1, ausweichen: 0.05 },       gold: { trank: 1, ausweichen: 0.20 } },
  sternring:       { stahl: { trank: 1, zeit: 500 },              gold: { trank: 1, zeit: 1000 } },
  // Talisman — Hauptwirkung Formen-Schaden (Talisman: 3 / 5)
  mondamulett:     { stahl: { formen: 2, ausweichen: 0.05 },      gold: { formen: 4, ausweichen: 0.10 } },
  sonnenscheibe:   { stahl: { formen: 2, zeit: 500 },             gold: { formen: 3, zeit: 1000 } },
  wolfszahnkette:  { stahl: { formen: 2, zeit: 500, ausweichen: 0.05 }, gold: { formen: 3, zeit: 500, ausweichen: 0.10 } },
  kristallherz:    { stahl: { formen: 2, leben: 2 },              gold: { formen: 3, leben: 5 } },
  // Gefährte — Hauptwirkung Fang (Gefährte: 1 / 2)
  halsband:        { stahl: { fang: 1, leben: 2 },                gold: { fang: 2, leben: 2 } },
  gloeckchen:      { stahl: { fang: 1, ausweichen: 0.05 },        gold: { fang: 2, ausweichen: 0.05 } },
  pfeife:          { stahl: { fang: 1, zeit: 500 },               gold: { fang: 2, zeit: 500 } },
  futterbeutel:    { stahl: { fang: 1, formen: 1 },               gold: { fang: 2, formen: 1 } },
};

// Waffen-Typ-Vorteile (Objekt-Wahl in der Schmiede zeigt den Text an).
export const WEAPON_PERK = {
  schwert: { text: '+1 Schaden' },
  dolch:   { text: '+10 % Ausweichen' },
  speer:   { text: '+2 Schaden gegen Bosse' },
  axt:     { text: '+2 Schaden auf Portal-Feldern' },   // 16.12.2026: wie das Feld der Karte heißt
  hammer:  { text: 'Erste Welle: doppelter Schaden' },
  stab:    { text: '+3 s Zeit pro Minispiel' },
  bogen:        { text: '+2 Schaden auf Schwert-Feldern' },
  streitkolben: { text: 'wehrt 1 verlorene Welle pro Kampf ab' },
};
export const PERK_SCHWERT_DMG = 1;
export const PERK_DOLCH_DODGE = 0.10;
export const PERK_SPEER_BOSS = 2;
export const PERK_AXT_ELITE = 2;
export const PERK_HAMMER_MULT = 2;
export const PERK_STAB_MS = 3000;
export const PERK_BOGEN_FIGHT = 2;
export const PERK_KOLBEN_GUARD = 1;

// ── Tränke (💎 Schatz: 3 zufällige zur Wahl, run-gebunden, im Kampf spielbar) ──
export const POTION_CHOICES = 3;
export const POTION_HEAL = 20;             // ❤️ sofort
export const POTION_POWER = 3;             // 💪 +Schaden für den Rest des Kampfes
export const POTION_TIME_MS = 5000;        // ⏳ Zeitbonus …
export const POTION_TIME_WAVES = 3;        // … für so viele Wellen
