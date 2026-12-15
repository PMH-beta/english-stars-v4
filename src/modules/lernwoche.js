// src/modules/lernwoche.js
// LU-14 Wochenziel (24.11.2026, Entscheidungen des Nutzers):
// - Gezählt werden richtige Antworten überall (Runde, Probetest, Schmiede, Kampf).
// - Wochenziel = Summe einer Woche, fest 200; je Tag zählen höchstens 50 (14.12.2026,
//   Nutzer: an einem Tag nicht zu schaffen, es braucht mindestens 4 Tage). Seit 15.12.2026
//   gilt das sofort für jede Woche (Nutzer: „wirklich pro Tag genau nur … zählt und auch
//   nicht höher“); vorher endeten Wochen mit Ziel 100 nach der alten Regel. Eine schon
//   geschaffte Woche bleibt geschafft.
// - 25.11.2026 (Nutzer): Eine Woche beginnt mit dem ersten richtigen Wort und dauert
//   7 Tage. Danach beginnt die nächste erst wieder mit dem nächsten Wort. Alte Stände
//   (Wochen ab Montag) passen ohne Umbau: ihr Schlüssel ist einfach ihr Starttag.
// - Tagesziel: Ein Tag ist mit 50 richtigen geschafft (Häkchen), mehr zählt an dem Tag
//   nicht (15.12.2026, Nutzer; vorher Häkchen ab 20).
// - Wochenziel geschafft → einmal 2 Taler je Woche. Keine Serie über Wochen.
// - Freunde sehen „diese Woche“ und „Wochenziel x-mal geschafft“ (jeder seine eigene Woche).
//
// Speicher: SD.lernTage → eigene Spalte profiles.lern_tage (jsonb).
//   ziel:   immer 200 (früher die Wahl des Kindes)
//   tage:   { 'JJJJ-MM-TT': richtige }  — nur die letzten 14 Tage, immer alle (ungekürzt)
//   wochen: { 'JJJJ-MM-TT' (Starttag): { z: Ziel der Woche, ok: 1 wenn geschafft } }
import { markDirty } from './sync.js';
import { iconHTML } from './pixel-icons.js';

export const ZIEL_STANDARD = 200;
export const TAG_DECKEL = 50;   // Tagesziel: so viele richtige zählen je Tag höchstens fürs Wochenziel
export const TAG_SCHWELLE = TAG_DECKEL;   // Häkchen „Tag geschafft“ = Tagesziel erreicht
export const WOCHE_TALER = 2;
const TAGE_HALTEN = 14;
const WOCHENTAGE = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];

// ── Datum (immer lokale Zeit des Geräts) ──
function _tagKey(d) {
  const m = d.getMonth() + 1, t = d.getDate();
  return d.getFullYear() + '-' + (m < 10 ? '0' : '') + m + '-' + (t < 10 ? '0' : '') + t;
}
const _ausKey = (k) => { const [j, m, t] = k.split('-').map(Number); return new Date(j, m - 1, t); };
const _vorTagen = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() - n);
const _istTagKey = (k) => /^\d{4}-\d\d-\d\d$/.test(k);
const _zahl = (v) => { const n = Math.floor(Number(v)); return Number.isFinite(n) && n > 0 ? n : 0; };
// Ziel jeder Woche: 200 (auch Wochen, die mit 60, 100 oder 150 begonnen haben).
const _wochenZiel = () => ZIEL_STANDARD;
const _deckel = () => TAG_DECKEL;

// Rohwert (Cloud, Freund, lokaler Speicher) → sauberer Stand. Fremde Werte werden
// dabei auf Zahlen und gültige Schlüssel gestutzt (Freund-Ansicht: kein HTML).
export function lernTageFrom(raw) {
  const r = (raw && typeof raw === 'object' && !Array.isArray(raw)) ? raw : {};
  const tage = {}, wochen = {};
  if (r.tage && typeof r.tage === 'object') {
    for (const k in r.tage) if (_istTagKey(k) && _zahl(r.tage[k])) tage[k] = Math.min(_zahl(r.tage[k]), 100000);
  }
  if (r.wochen && typeof r.wochen === 'object') {
    for (const k in r.wochen) {
      const w = r.wochen[k];
      if (!_istTagKey(k) || !w || typeof w !== 'object') continue;
      wochen[k] = { z: _wochenZiel(w.z) };
      if (w.ok) wochen[k].ok = 1;
    }
  }
  return { ziel: ZIEL_STANDARD, tage, wochen };
}

function _lt(sd) {
  if (!sd.lernTage || typeof sd.lernTage !== 'object') sd.lernTage = lernTageFrom(null);
  const lt = sd.lernTage;
  if (!lt.tage || typeof lt.tage !== 'object') lt.tage = {};
  if (!lt.wochen || typeof lt.wochen !== 'object') lt.wochen = {};
  lt.ziel = ZIEL_STANDARD;
  return lt;
}

// Laufende Woche = Starttag, dessen 7 Tage heute einschließen. Gibt es (nach
// Spielen auf zwei Geräten) zwei solche Starts, zählt der frühere. null = gerade
// läuft keine Woche, die nächste beginnt mit dem nächsten richtigen Wort.
function _laufendeWoche(lt, jetzt) {
  const heute = _tagKey(jetzt), von = _tagKey(_vorTagen(jetzt, 6));
  const keys = Object.keys(lt.wochen).filter((k) => k >= von && k <= heute).sort();
  return keys.length ? keys[0] : null;
}

// Stand der laufenden Woche — für Menüleiste, Wochenkarte, Rundenende und die
// Freund-Ansicht (dort mit seinem Stand). Läuft keine, zeigt er die 7 Tage ab heute.
export function wochenStand(sd = window.SD, jetzt = new Date()) {
  const lt = lernTageFrom(sd && sd.lernTage);
  const heuteKey = _tagKey(jetzt);
  const startKey = _laufendeWoche(lt, jetzt);
  const w = startKey ? lt.wochen[startKey] : null;
  const start = startKey ? _ausKey(startKey) : _vorTagen(jetzt, 0);
  const ziel = w ? w.z : lt.ziel, deckel = _deckel(ziel);
  const tage = [];
  let summe = 0, heuteIdx = 0;
  for (let i = 0; i < 7; i++) {
    const d = new Date(start); d.setDate(start.getDate() + i);
    const k = _tagKey(d), n = w ? (lt.tage[k] || 0) : 0;
    if (k === heuteKey) heuteIdx = i;
    summe += Math.min(n, deckel);
    tage.push({ kurz: WOCHENTAGE[(d.getDay() + 6) % 7], n, gearbeitet: n >= TAG_SCHWELLE, heute: k === heuteKey, zukunft: k > heuteKey });
  }
  const geschafftGesamt = Object.values(lt.wochen).filter((x) => x.ok).length;
  // LU-16: die Woche davor. Nur zeigen, wenn ihre Tage noch ganz gespeichert sind
  // (14 Tage); lag eine längere Pause dazwischen, sind sie schon weg.
  const vorKey = Object.keys(lt.wochen).filter((k) => k < (startKey || heuteKey)).sort().pop() || null;
  let letzte = 0, letzteDaten = false;
  if (vorKey && vorKey >= _tagKey(_vorTagen(jetzt, TAGE_HALTEN))) {
    letzteDaten = true;
    const vs = _ausKey(vorKey), vd = _deckel(lt.wochen[vorKey].z);
    for (let i = 0; i < 7; i++) {
      const d = new Date(vs); d.setDate(vs.getDate() + i);
      const k = _tagKey(d);
      if (startKey && k >= startKey) break;
      letzte += Math.min(lt.tage[k] || 0, vd);
    }
  }
  const vw = vorKey ? lt.wochen[vorKey] : null;
  const fehlt = Math.max(0, ziel - summe), restTage = 7 - heuteIdx, heuteN = tage[heuteIdx].n;
  return {
    letzte, letzteDaten, letzteOk: !!(vw && vw.ok),
    laeuft: !!w,                             // false = startet mit dem nächsten Wort
    summe, ziel, ok: !!(w && w.ok) || summe >= ziel,
    fehlt,
    restTage,                                // inkl. heute (letzter Tag = 1)
    deckel,
    heuteVoll: heuteN >= deckel,
    moeglich: fehlt <= (restTage - 1) * deckel + Math.max(0, deckel - heuteN),
    tage, geschafftGesamt,
  };
}

// Richtige Antwort(en) zählen. Liefert true, wenn damit gerade das Wochenziel
// geschafft wurde (Taler sind dann schon gutgeschrieben).
let _frischGeschafft = false;
export function zaehleRichtig(n = 1) {
  const sd = window.SD;
  if (!sd || sd._tourDemo || sd._freundAnsicht) return false;
  n = _zahl(n);
  if (!n) return false;
  const lt = _lt(sd);
  const jetzt = new Date();
  const heute = _tagKey(jetzt);
  lt.tage[heute] = (lt.tage[heute] || 0) + n;
  // Alte Tage fallen raus, die Wochen bleiben (klein, zählen „geschafft gesamt“).
  const grenze = new Date(jetzt); grenze.setDate(grenze.getDate() - TAGE_HALTEN);
  const grenzKey = _tagKey(grenze);
  for (const k in lt.tage) if (k < grenzKey) delete lt.tage[k];
  let startKey = _laufendeWoche(lt, jetzt);
  if (!startKey) { startKey = heute; lt.wochen[startKey] = { z: lt.ziel }; }   // neue Woche ab jetzt
  const w = lt.wochen[startKey];
  w.z = _wochenZiel(w.z);
  let neu = false;
  if (!w.ok && wochenStand(sd, jetzt).summe >= w.z) {
    w.ok = 1;
    neu = true;
    _frischGeschafft = true;
    if (!sd.campaign || typeof sd.campaign !== 'object') sd.campaign = { claimed: [], talerSpent: 0, run: null };
    sd.campaign.talerSpent = (Number(sd.campaign.talerSpent) || 0) - WOCHE_TALER;   // wie der Boss-Lohn
  }
  if (window.currentUser) markDirty('profile');
  return neu;
}
// Einmal abholen: „gerade geschafft“ fürs Rundenende bzw. den Menü-Hinweis.
export function frischGeschafftAbholen() {
  const f = _frischGeschafft;
  _frischGeschafft = false;
  return f;
}

// ── Anzeige ──
const _fmt = (n) => String(n);
const _richtige = (n) => n === 1 ? 'eine richtige Antwort' : n + ' richtige Antworten';

// Kalender-Knopf im Spielerbanner (29.11.2026, Nutzer): ersetzt die feste Leiste
// darunter. Das Feuer um den Knopf (wochenfeuer.js) zeigt, wie weit die Woche ist;
// ein Tipp öffnet die Wochenkarte.
export function wochenKnopfText(st = wochenStand()) {
  if (st.ok) return 'Wochenziel geschafft';
  if (!st.laeuft) return 'Wochenziel: startet mit dem nächsten richtigen Wort';
  return `Wochenziel: ${_fmt(st.summe)} von ${_fmt(st.ziel)} richtig`;
}

// Sieben Tagesfelder ab dem Starttag der Woche (Wochenkarte, Fortschritt-Seite).
// mitZahl (LU-16, Fortschritt): unter jedem Tag die richtigen Antworten des Tages.
export function wochenTageHTML(st, mitZahl = false) {
  return `<div class="lw-tage">` + st.tage.map((t) => {
    const cls = 'lw-tag' + (t.gearbeitet ? ' is-ja' : '') + (t.heute ? ' is-heute' : '') + (t.zukunft ? ' is-zukunft' : '');
    return `<div class="${cls}"><span class="lw-tag-k">${t.gearbeitet ? iconHTML('check', 14) : ''}</span>`
      + `<span class="lw-tag-l">${t.kurz}</span>`
      + (mitZahl ? `<span class="lw-tag-n">${t.zukunft ? '' : Number(t.n) || 0}</span>` : '') + `</div>`;
  }).join('') + `</div>`;
}
// LU-16: „Letzte Woche: 85 richtig · geschafft“ — leer, solange es keine Vorwoche gibt.
export function wochenLetzteHTML(st) {
  if (!st.letzteDaten) return '';
  return `<div class="lw-unter lw-letzte">Letzte Woche: ${Number(st.letzte) || 0} richtig${st.letzteOk ? ' · geschafft' : ''}</div>`;
}
export function wochenBalkenHTML(st) {
  const pct = Math.min(100, Math.round((st.summe / Math.max(1, st.ziel)) * 100));
  return `<div class="lw-balken"><i style="width:${pct}%"></i></div>`;
}

// Chip am Rundenende.
export function wochenChipHTML(st = wochenStand(), geradeGeschafft = false) {
  if (geradeGeschafft) {
    return `<span class="p-chip p-chip--icon p-chip--gold lw-chip">${iconHTML('coin', 14)}Wochenziel geschafft · +${WOCHE_TALER} Taler</span>`;
  }
  if (st.ok) return `<span class="p-chip p-chip--icon lw-chip">${iconHTML('check', 14)}Wochenziel geschafft</span>`;
  return `<span class="p-chip p-chip--icon lw-chip">${iconHTML('calendar', 14)}Woche ${st.summe} / ${st.ziel}${st.heuteVoll ? ' · heute geschafft' : ''}</span>`;
}

export const wochenNeuText = (st) => st.restTage === 1 ? 'neue Woche ab morgen' : `neue Woche in ${Number(st.restTage) || 0} Tagen`;

// Wochenkarte (Tipp aufs Banner oder den Hinweis).
export function zeigeWochenkarte() {
  const st = wochenStand();
  const overlay = document.createElement('div');
  overlay.className = 'p-dlg-grund';
  const unter = st.ok
    ? `Geschafft! Die ${WOCHE_TALER} Taler hast du schon bekommen.`
    : !st.laeuft ? 'Deine Woche startet mit dem nächsten richtigen Wort und dauert 7 Tage.'
    : !st.moeglich ? `Diese Woche reicht es nicht mehr · ${wochenNeuText(st)}`
    : st.heuteVoll ? `Tagesziel geschafft · noch ${st.restTage - 1} ${st.restTage === 2 ? 'Tag' : 'Tage'}`
    : `Noch ${_richtige(st.fehlt)} · ${st.restTage === 1 ? 'heute letzter Tag' : 'noch ' + st.restTage + ' Tage'}`;
  overlay.innerHTML = `<div class="p-dlg-karte lw-karte" role="dialog" aria-label="Wochenziel">
      <div class="p-dlg-emblem p-ton-pfirsich">${iconHTML('calendar', 28)}</div>
      <div class="p-dlg-titel">Wochenziel</div>
      <div class="lw-zahl"><b>${st.summe}</b> von ${st.ziel} richtig</div>
      ${wochenBalkenHTML(st)}
      <div class="lw-unter">${unter}</div>
      ${wochenTageHTML(st)}
      <div class="lw-legende">${iconHTML('check', 14)}Tagesziel: ${TAG_DECKEL} richtige, mehr zählt nicht</div>
      <div class="lw-trenner"></div>
      <div class="lw-zeile"><span>Wochenziel geschafft</span><b>${st.geschafftGesamt}×</b></div>
      <div class="lw-klein">Jede geschaffte Woche bringt ${WOCHE_TALER} Taler.</div>
      <div class="p-dlg-knoepfe"><button type="button" class="p-dlg-btn p-dlg-btn--ok" data-zu>OK</button></div>
    </div>`;
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay || e.target.closest('[data-zu]')) overlay.remove();
  });
  (document.body || document.documentElement).appendChild(overlay);
  overlay.querySelector('[data-zu]')?.focus();
}
