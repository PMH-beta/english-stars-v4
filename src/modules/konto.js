// src/modules/konto.js
// Einstellungen: Karte „Cloud-Konto“ mit Abmelden, E-Mail-Adresse und Passwort ändern
// (Nutzer 25.12.2026: „wir brauchen einen Part, wo wir E-Mail-Adresse, Passwort und sowas
// ändern können“). Geändert wird in Fenstern, die Rückfragen und Fehler stehen gleich dort.
import { anmeldeWege, changeEmail, changePassword, requestPasswordReset, frischerNutzer } from './auth.js';

const DIENST = { google: 'Google', apple: 'Apple' };
const esc = (t) => window.escHtml(t || '');
const mailOk = (m) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(m);
export const PW_MIN = 6;

function _zeile(titel, sub, knopf) {
  return `<div class="pf-cloud-zeile"><div class="pf-cloud-text"><div class="pf-cloud-titel">${titel}</div>
    <div class="pf-cloud-sub">${sub}</div></div>${knopf}</div>`;
}
const _knopf = (text, tun) => `<button onclick="${tun}" class="pf-cloud-knopf">${text}</button>`;

/** Inhalt der Karte. Nicht angemeldet: gleiche Karte mit „Anmelden“. */
export function kontoKarteHTML(user) {
  const kopf = '<div class="pf-cloud-kicker">Cloud-Konto</div>';
  if (!user) return kopf + _zeile('Nicht eingeloggt', 'Damit lernst du auf allen Geräten weiter', _knopf('Anmelden', 'showAuth()'));
  const wege = anmeldeWege(user), dienst = DIENST[wege.find((w) => DIENST[w])];
  let html = kopf + _zeile('Angemeldet', dienst ? `mit ${dienst} · wird synchronisiert` : 'wird synchronisiert', _knopf('Abmelden', 'authLogout()'));
  if (wege.includes('email')) {
    const wartet = user.new_email ? `<br><b>Neu: ${esc(user.new_email)}</b><br>Tippe noch auf den Link in der Mail.` : '';
    html += _zeile('E-Mail-Adresse', esc(user.email) + wartet, _knopf('Ändern', 'mailAendern()'))
      + _zeile('Passwort', '••••••••', _knopf('Ändern', 'passwortAendern()'));
  } else {
    html += _zeile('E-Mail-Adresse', `${esc(user.email)}<br>Adresse und Passwort änderst du bei ${dienst || 'deinem Anbieter'}.`, '');
  }
  return html;
}

/** Karte zeichnen und danach still nachsehen, ob sich beim Konto etwas getan hat. */
export function kontoKarteZeigen() {
  const el = document.getElementById('prof-cloud-section');
  if (!el) return;
  const user = window.currentUser;
  el.innerHTML = kontoKarteHTML(user);
  if (!user) return;
  frischerNutzer().then((neu) => {
    if (!neu || window.currentUser?.id !== neu.id) return;   // inzwischen abgemeldet oder ohne Netz
    window.currentUser = neu;
    const html = kontoKarteHTML(neu);
    if (el.isConnected && html !== kontoKarteHTML(user)) el.innerHTML = html;
  });
}

export async function mailAendern() {
  const user = window.currentUser;
  if (!user) return;
  const r = await window.esFormular({
    icon: '✉️', title: 'E-Mail-Adresse ändern', ok: 'Weiter', konto: user.email,
    body: 'Damit meldest du dich an. Deine Sammlungen und dein Fortschritt bleiben.',
    felder: [
      { name: 'mail', label: 'Neue E-Mail-Adresse', type: 'email', autocomplete: 'email', value: user.new_email },
      { name: 'pw', label: 'Dein jetziges Passwort', type: 'password', autocomplete: 'current-password' },
    ],
    link: _vergessen(user),
    senden: ({ mail, pw }) => {
      const neu = mail.trim();
      if (!mailOk(neu)) return 'Bitte gib eine gültige E-Mail-Adresse ein.';
      if (neu.toLowerCase() === (user.email || '').toLowerCase()) return 'Das ist schon deine Adresse.';
      if (!pw) return 'Bitte gib dein jetziges Passwort ein.';
      return changeEmail(user, neu, pw);
    },
  });
  if (!r) return;
  kontoKarteZeigen();
  window.esAlert({
    icon: '✉️', title: 'Schau in dein Postfach',
    body: `Tippe auf den Link in der Mail an ${r.mail.trim()}. Kommt auch an ${user.email} eine Mail, tippe dort ebenfalls auf den Link.\n\nBis dahin meldest du dich mit der alten Adresse an.`,
  });
}

export async function passwortAendern() {
  const user = window.currentUser;
  if (!user) return;
  const r = await window.esFormular({
    icon: '🔒', title: 'Passwort ändern', ok: 'Speichern', konto: user.email,
    felder: [
      { name: 'pw', label: 'Dein jetziges Passwort', type: 'password', autocomplete: 'current-password' },
      { name: 'neu', label: `Neues Passwort (mind. ${PW_MIN} Zeichen)`, type: 'password', autocomplete: 'new-password' },
      { name: 'neu2', label: 'Neues Passwort wiederholen', type: 'password', autocomplete: 'new-password' },
    ],
    link: _vergessen(user),
    senden: ({ pw, neu, neu2 }) => {
      if (!pw) return 'Bitte gib dein jetziges Passwort ein.';
      if (neu.length < PW_MIN) return `Das neue Passwort muss mind. ${PW_MIN} Zeichen haben.`;
      if (neu !== neu2) return 'Die neuen Passwörter stimmen nicht überein.';
      if (neu === pw) return 'Das ist dein altes Passwort. Nimm ein neues.';
      return changePassword(user, neu, pw);
    },
  });
  if (r) window.esAlert({ icon: '✅', title: 'Passwort geändert', body: 'Auf anderen Geräten meldest du dich mit dem neuen Passwort wieder an.' });
}

// „Passwort vergessen?“ im Fenster: der Link geht an die Adresse des Kontos.
function _vergessen(user) {
  return { text: 'Passwort vergessen?', tun: async (schliessen) => {
    schliessen();
    const fehler = await requestPasswordReset(user.email);
    if (fehler) window.esAlert({ icon: '❌', title: 'Das hat nicht geklappt', body: fehler });
    else window.esAlert({ icon: '✉️', title: 'Mail ist raus!', body: `Der Link für ein neues Passwort ging an ${user.email}. Nichts da? Schau im Spam-Ordner.` });
  } };
}
