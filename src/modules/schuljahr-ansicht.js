// src/modules/schuljahr-ansicht.js
// Schuljahr: Auswahl-Fenster, Knopf in der Kopfzeile der Sammlungen und die Zeile je
// Jahr (Wunsch des Nutzers 14.12.2026). Gerechnet wird in schuljahr.js.

import { iconHTML } from './pixel-icons.js';
import { persist } from './storage.js';
import { markDirty } from './sync.js';
import { commitDirty } from './dialog.js';
import { schuljahrJetzt, schuljahrBereinigt, schuljahrVon, schuljahrWaehlen, jahrAktiv, jahrName, jahrKurz } from './schuljahr.js';

const JAHRE_ZURUECK = 12;   // so weit geht es im Fenster zurück (Nachholen)

// Nur Vokabelsammlungen: Trainings-Decks haben keine Schuljahre (14.12.2026).
const _sammlungen = () => Object.values(window.SD?.decks || {}).filter((d) => (d.mode || 'free') === 'free');

/** Hat das Konto die Wahl „Für die Schule“ / „Einfach so“ schon getroffen? */
export const schuljahrGewaehlt = () => !!schuljahrBereinigt(window.SD?.campaign?.schuljahr);

/** Kurzer Stand für die Einstellungen. */
export function schuljahrText() {
  const sj = schuljahrVon(window.SD);
  if (sj) return 'Für die Schule · ' + jahrName(jahrAktiv(sj));
  return schuljahrGewaehlt() ? 'Einfach so, ohne Schuljahre' : 'Noch nicht gewählt';
}

/** Knopf rechts in der Kopfzeile der Sammlungen; '' ohne Schuljahre. */
export function schuljahrKnopfHTML() {
  const sj = schuljahrVon(window.SD);
  if (!sj) return '';
  const neu = schuljahrJetzt() > jahrAktiv(sj);
  return `<button type="button" class="p-chip p-chip--icon sj-knopf${neu ? ' p-chip--gold' : ''}" onclick="schuljahrWechseln()">`
    + `${iconHTML('calendar', 14)}${neu ? 'Neues Schuljahr' : 'Schuljahr ' + jahrKurz(jahrAktiv(sj))}</button>`;
}

/** Zeile über den Sammlungen eines Jahres (nur wenn es mehr als eines gibt). */
export function jahrZeileHTML(jahr, offen, anzahl, fertig, einheit, onclick) {
  const sub = anzahl ? `${anzahl} ${einheit[anzahl === 1 ? 0 : 1]}${fertig ? ` · ${fertig} geschafft` : ''}` : 'Noch leer';
  return `<button type="button" class="sj-zeile" aria-expanded="${offen}" onclick="${onclick}">`
    + `<span class="fs-abschnitt-ic">${iconHTML('calendar', 28)}</span>`
    + `<span class="p-wachs"><span class="sj-zeile-name">Schuljahr ${jahrName(jahr)}</span><span class="sj-zeile-sub">${sub}</span></span>`
    + '<span class="fs-knopf" data-press aria-hidden="true"></span></button>';
}

let _offen = null;   // läuft schon ein Fenster? (doppelt getippt)

/**
 * Das Fenster. mitRolle: erst „Für die Schule“ / „Einfach so“ (Figur anlegen,
 * Einstellungen), sonst nur das Jahr (Knopf in der Kopfzeile). pflicht: ohne
 * Abbrechen, auch das Zurück des Geräts lässt es offen. Gibt true, wenn gewählt.
 */
export function schuljahrFenster({ mitRolle = false, pflicht = false } = {}) {
  if (_offen) return _offen;
  const alt = schuljahrBereinigt(window.SD.campaign?.schuljahr);
  const jetzt = schuljahrJetzt();
  const bisher = alt?.starts.length ? jahrAktiv(alt) : null;
  const neu = !mitRolle && bisher != null && jetzt > bisher;   // „Neues Schuljahr“ steht an
  let rolle = mitRolle ? (alt?.rolle || null) : 'schueler';
  // Vorausgewählt ist das jetzige Schuljahr; wer schon eines hat, sieht seines.
  let jahr = neu || bisher == null ? jetzt : Math.min(bisher, jetzt);
  const n = _sammlungen().length;

  const ov = document.createElement('div');
  ov.className = 'p-dlg-grund sj-grund';
  ov.dataset.zurueck = pflicht ? 'bleibt' : '.sj-ab';
  const titel = mitRolle ? 'Wofür nutzt du English Stars?' : neu ? 'Neues Schuljahr' : 'Schuljahr';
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
  </div>`;
  const $ = (s) => ov.querySelector(s);
  const hinweis = () => {
    if (bisher == null) {   // erste Wahl: alles Bisherige gehört dazu
      const was = jahr === jetzt ? 'Das ist das jetzige Schuljahr.' : 'Zum Nachholen eines früheren Schuljahrs.';
      return n ? `${was} ${n === 1 ? 'Deine Sammlung von bisher gehört' : `Deine ${n} Sammlungen von bisher gehören`} dazu.` : was;
    }
    if (jahr > bisher) return `Deine Liste startet frisch und leer. Alles aus ${jahrName(bisher)} bleibt zum Aufklappen darunter.`;
    if (jahr < bisher) return `Zum Nachholen: Neue Sammlungen kommen in ${jahrName(jahr)}. Alles aus ${jahrName(bisher)} bleibt darunter.`;
    return jahr === jetzt ? `Neue Sammlungen kommen in dieses Schuljahr. Das nächste kannst du ab dem 1. August ${jetzt + 1} starten.`
      : 'Neue Sammlungen kommen in dieses Schuljahr.';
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
    ok.disabled = !rolle;
    const text = rolle === 'schueler' && bisher != null && jahr > bisher ? 'Los geht’s!' : pflicht ? 'Weiter' : 'Übernehmen';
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
        const sd = window.SD;   // nicht der Stand von vorhin: die Cloud kann inzwischen neu geladen haben
        if (!sd.campaign || typeof sd.campaign !== 'object') sd.campaign = { claimed: [], talerSpent: 0, run: null };
        sd.campaign.schuljahr = schuljahrWaehlen(sd.campaign.schuljahr, { rolle, jahr }, _sammlungen());
        persist(sd);
        if (window.currentUser) { markDirty('profile'); commitDirty(); }
        zu(true);
      }
    });
  });
  malen();
  document.body.appendChild(ov);
  return _offen;
}
