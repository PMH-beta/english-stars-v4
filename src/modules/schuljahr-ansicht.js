// src/modules/schuljahr-ansicht.js
// Schuljahr: Auswahl-Fenster, Knopf in der Kopfzeile der Sammlungen und die Zeile je
// Jahr (Wunsch des Nutzers 14.12.2026). Gerechnet wird in schuljahr.js.

import { iconHTML } from './pixel-icons.js';
import { persist } from './storage.js';
import { markDirty } from './sync.js';
import { commitDirty } from './dialog.js';
import { schuljahrJetzt, schuljahrBereinigt, schuljahrVon, schuljahrWaehlen, jahrAktiv, jahrName, jahrGruppen, jahrZu, neuesJahrSteht } from './schuljahr.js';

const JAHRE_ZURUECK = 12;   // so weit geht es im Fenster zurück (Nachholen)

// Nur Vokabelsammlungen: Trainings-Decks haben keine Schuljahre (14.12.2026).
const _sammlungen = () => Object.values(window.SD?.decks || {}).filter((d) => (d.mode || 'free') === 'free');

/** Hat das Konto die Wahl „Für die Schule“ / „Einfach so“ schon getroffen? */
export const schuljahrGewaehlt = () => !!schuljahrBereinigt(window.SD?.campaign?.schuljahr);

function _waehlen(rolle, jahr) {
  const sd = window.SD;   // nicht ein Stand von vorhin: die Cloud kann inzwischen neu geladen haben
  if (!sd.campaign || typeof sd.campaign !== 'object') sd.campaign = { claimed: [], talerSpent: 0, run: null };
  sd.campaign.schuljahr = schuljahrWaehlen(sd.campaign.schuljahr, { rolle, jahr }, _sammlungen());
  persist(sd);
  if (window.currentUser) { markDirty('profile'); commitDirty(); }
}

/**
 * Karte in den Einstellungen: die Wahl steht offen da und gilt sofort (Nutzer 14.12.2026);
 * „Einfach so“ merkt sich die Schuljahre, hin und zurück geht nichts verloren. Ein Jahr
 * wird hier nicht mehr geändert (15.12.2026, Nutzer: „Schuljahr ändern. Das braucht man
 * ja nicht“): „Für die Schule“ fragt nur, wenn es noch keine Schuljahre gibt.
 */
export function schuljahrKarteZeigen() {
  const el = document.getElementById('pf-schule');
  if (!el) return;
  const s = schuljahrBereinigt(window.SD?.campaign?.schuljahr), sj = schuljahrVon(window.SD);
  const knopf = (r, name) => `<button type="button" class="pf-wahl-knopf${s?.rolle === r ? ' is-an' : ''}" data-rolle="${r}" aria-pressed="${s?.rolle === r}">${name}</button>`;
  el.innerHTML = `<div class="pf-ton-kopf">
      <div class="pf-tour-kachel">${iconHTML('calendar', 28)}</div>
      <div class="p-wachs"><div class="pf-tour-titel">Wofür nutzt du English Stars?</div><div class="pf-tour-sub">${!s ? 'Noch nicht gewählt' : sj ? 'Sammlungen nach Schuljahr' : 'Alles in einer Liste'}</div></div>
    </div>
    <div class="pf-wahl">${knopf('schueler', 'Für die Schule')}${knopf('frei', 'Einfach so')}</div>`;
  el.querySelectorAll('[data-rolle]').forEach((b) => b.addEventListener('click', () => {
    if (b.dataset.rolle === s?.rolle) return;
    if (b.dataset.rolle === 'schueler' && !s?.starts.length) { window.schuljahrEinstellen(); return; }   // welches Jahr?
    _waehlen(b.dataset.rolle, s?.starts.length ? jahrAktiv(s) : schuljahrJetzt());
    schuljahrKarteZeigen();
  }));
}

/**
 * Knopf rechts in der Kopfzeile der Sammlungen; '' ohne Schuljahre. Er legt ein Jahr an,
 * neu oder zum Nachholen (15.12.2026, Nutzer: „neues Schuljahr anlegen, da dran stehen“);
 * golden, wenn seit dem 1. August ein neues ansteht. Welches gilt, zeigt die Jahreszeile.
 */
export function schuljahrKnopfHTML() {
  const sj = schuljahrVon(window.SD);
  if (!sj) return '';
  const neu = neuesJahrSteht(sj);
  return `<button type="button" class="p-chip p-chip--icon sj-knopf${neu ? ' p-chip--gold' : ''}" onclick="schuljahrWechseln()">`
    + `${iconHTML('calendar', 14)}Neues Schuljahr anlegen</button>`;
}

/** Zeile über den Sammlungen eines Jahres (immer, auch bei nur einem: 15.12.2026). */
export function jahrZeileHTML(jahr, offen, anzahl, fertig, einheit, onclick) {
  const sub = anzahl ? `${anzahl} ${einheit[anzahl === 1 ? 0 : 1]}${fertig ? ` · ${fertig} geschafft` : ''}` : 'Noch leer';
  return `<button type="button" class="sj-zeile" aria-expanded="${offen}" onclick="${onclick}">`
    + `<span class="fs-abschnitt-ic">${iconHTML('calendar', 28)}</span>`
    + `<span class="p-wachs"><span class="sj-zeile-name">Schuljahr ${jahrName(jahr)}</span><span class="sj-zeile-sub">${sub}</span></span>`
    + '<span class="fs-knopf" data-press aria-hidden="true"></span></button>';
}

let _offen = null;   // läuft schon ein Fenster? (doppelt getippt)

/**
 * Das Fenster. mitRolle: erst „Für die Schule“ / „Einfach so“ (Figur anlegen),
 * sonst nur das Jahr. Gibt es schon Schuljahre, legt es eines an (Knopf in der
 * Kopfzeile, wo früher der Schnellmodus stand): das jetzige oder ein älteres, nie eines
 * in der Zukunft (Nutzer 15.12.2026: „die Zukunft geht ja nicht“); das eigene „hast du
 * schon“, ein anderes vorhandenes wird wieder das, in das neue Sammlungen kommen. pflicht: ohne
 * Abbrechen, auch das Zurück des Geräts lässt es offen. Gibt true, wenn gewählt.
 */
export function schuljahrFenster({ mitRolle = false, pflicht = false } = {}) {
  if (_offen) return _offen;
  const alt = schuljahrBereinigt(window.SD.campaign?.schuljahr);
  const jetzt = schuljahrJetzt();
  const bisher = alt?.starts.length ? jahrAktiv(alt) : null;
  const anlegen = !mitRolle && bisher != null;
  const neu = anlegen && neuesJahrSteht(alt);   // „Neues Schuljahr“ steht an
  const vorhanden = new Set(anlegen ? jahrGruppen(alt, _sammlungen()).map((g) => g.jahr) : []);
  // Ein noch leeres Jahr bleibt beim Wechsel nicht stehen: dann kein „bleibt darunter“.
  const bisherLeer = anlegen && !_sammlungen().some((d) => jahrZu(alt, d.createdAt) === bisher);
  let rolle = mitRolle ? (alt?.rolle || null) : 'schueler';
  // Vorausgewählt ist das jetzige Schuljahr; wer schon eines hat, sieht seines.
  let jahr = neu || bisher == null ? jetzt : Math.min(bisher, jetzt);
  const n = _sammlungen().length;

  const ov = document.createElement('div');
  ov.className = 'p-dlg-grund sj-grund';
  ov.dataset.zurueck = pflicht ? 'bleibt' : '.sj-ab';
  const titel = mitRolle ? 'Wofür nutzt du English Stars?' : anlegen ? 'Neues Schuljahr anlegen' : 'Schuljahr';
  const wahl = (r, icon, name, sub) => `<button type="button" class="p-ptw-zeile sj-rolle" data-rolle="${r}" aria-pressed="false">`
    + `<span class="p-ptw-haken">${iconHTML('checkLight', 14)}</span><span class="p-wachs"><span class="p-ptw-name">${name}</span>`
    + `<span class="p-ptw-sub">${iconHTML(icon, 14)}${sub}</span></span></button>`;
  ov.innerHTML = `<div class="p-dlg-karte sj-karte" role="dialog" aria-modal="true" aria-label="${titel}">
    <div class="p-dlg-emblem p-ton-lila">${iconHTML('calendar', 28)}</div>
    <div class="p-dlg-titel">${titel}</div>
    ${mitRolle ? `<div class="sj-rollen">${wahl('schueler', 'book', 'Für die Schule', 'Sammlungen nach Schuljahr')}${wahl('frei', 'star', 'Einfach so', 'Alles in einer Liste')}</div>` : ''}
    <div class="sj-klappe"><div class="sj-klappe-innen">
      <div class="sj-schritt" role="group" aria-label="Schuljahr">
        <button type="button" class="sj-pfeil" data-sofort data-schritt="-1" aria-label="Früheres Schuljahr">${iconHTML('back', 28)}</button>
        <div class="sj-wert" aria-live="polite"><span class="sj-wert-kicker">Schuljahr</span><span class="sj-wert-zahl"></span></div>
        <button type="button" class="sj-pfeil sj-pfeil--vor" data-sofort data-schritt="1" aria-label="Späteres Schuljahr">${iconHTML('back', 28)}</button>
      </div>
      <div class="sj-hinweis"></div>
    </div></div>
    <div class="p-dlg-knoepfe">${pflicht ? '' : '<button type="button" class="p-dlg-btn p-dlg-btn--ab sj-ab">Abbrechen</button>'}<button type="button" class="p-dlg-btn p-dlg-btn--ok sj-ok"></button></div>
    ${pflicht ? '<div class="sj-spaeter">Du kannst das jederzeit in den Einstellungen ändern.</div>' : ''}
  </div>`;
  const $ = (s) => ov.querySelector(s);
  const hinweis = () => {
    if (bisher == null) {   // erste Wahl: alles Bisherige gehört dazu
      const was = jahr === jetzt ? 'Das ist das jetzige Schuljahr.' : 'Zum Nachholen eines früheren Schuljahrs.';
      return n ? `${was} ${n === 1 ? 'Deine Sammlung von bisher gehört' : `Deine ${n} Sammlungen von bisher gehören`} dazu.` : was;
    }
    if (jahr === bisher) return 'Das hast du schon. Neue Sammlungen kommen hierhin.';
    if (vorhanden.has(jahr)) return `Das hast du schon. Neue Sammlungen kommen dann wieder in ${jahrName(jahr)}.`;
    const bleibt = bisherLeer ? '' : ` Alles aus ${jahrName(bisher)} bleibt zum Aufklappen darunter.`;
    return `${jahr < bisher ? 'Zum Nachholen: ' : ''}Neue Sammlungen kommen in ${jahrName(jahr)}.${bleibt}`;
  };
  const malen = () => {
    ov.querySelectorAll('.sj-rolle').forEach((b) => {
      const an = b.dataset.rolle === rolle;
      b.classList.toggle('is-an', an);
      b.setAttribute('aria-pressed', an);
    });
    $('.sj-klappe').classList.toggle('is-offen', rolle === 'schueler');
    $('.sj-klappe-innen').inert = rolle !== 'schueler';
    $('.sj-wert-zahl').textContent = jahrName(jahr);
    $('[data-schritt="1"]').disabled = jahr >= jetzt;
    $('[data-schritt="-1"]').disabled = jahr <= jetzt - JAHRE_ZURUECK;
    $('.sj-hinweis').textContent = hinweis();
    const ok = $('.sj-ok');
    ok.disabled = !rolle || (anlegen && jahr === bisher);
    const text = anlegen ? (jahr !== bisher && vorhanden.has(jahr) ? 'Wechseln' : 'Anlegen') : pflicht ? 'Weiter' : 'Übernehmen';
    if (ok.textContent !== text) ok.textContent = text;   // nicht unter einem laufenden Tipp austauschen
  };
  _offen = new Promise((fertig) => {
    const zu = (wert) => { ov.remove(); _offen = null; fertig(wert); };
    ov.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b || b.disabled) return;
      if (b.dataset.rolle) { rolle = b.dataset.rolle; malen(); }
      else if (b.dataset.schritt) { jahr += Number(b.dataset.schritt); malen(); }
      else if (b.classList.contains('sj-ab')) zu(false);
      else if (b.classList.contains('sj-ok')) {
        _waehlen(rolle, jahr);
        zu(true);
      }
    });
  });
  malen();
  document.body.appendChild(ov);
  return _offen;
}
