// src/modules/auth.js
import { supabase, googleClient, pruefClient, GOOGLE_SK } from './supabase.js';
import { inStoreApp } from './config.js';

const KEIN_NETZ = 'Keine Verbindung. Bitte Internet prüfen.';
const ERR_MAP = {
  'Invalid login credentials':  'E-Mail oder Passwort falsch.',
  'User already registered':    'Diese E-Mail ist bereits registriert.',
  'already been registered':    'Zu dieser Adresse gibt es schon ein Konto. Nimm eine andere.',
  'Email not confirmed':        'Bitte zuerst E-Mail bestätigen.',
  'Password should be at least 6 characters': 'Passwort muss mind. 6 Zeichen haben.',
  'Unable to validate email address: invalid format': 'Ungültige E-Mail-Adresse.',
  'signup disabled':            'Neue Konten gibt es gerade nicht. Bald geht es wieder.',
  'Signups not allowed':        'Neue Konten gibt es gerade nicht. Bald geht es wieder.',
  'issued at future':           'Systemuhr nicht synchron. Bitte Datum/Uhrzeit prüfen.',
  // U-09 (21.12.2026): was Supabase und der Browser sonst auf Englisch melden.
  'Failed to fetch':            KEIN_NETZ,   // Chrome
  'Load failed':                KEIN_NETZ,   // Safari
  'NetworkError':               KEIN_NETZ,   // Firefox
  'email rate limit':           'Es wurden gerade zu viele Mails verschickt. Versuch es in einer Stunde noch einmal.',
  'rate limit':                 'Zu viele Versuche. Warte ein paar Minuten.',
  'should be different from the old password': 'Das ist dein altes Passwort. Nimm ein neues.',
  'Auth session missing':       'Der Link ist abgelaufen. Fordere einen neuen an.',
  'Password should':            'Das Passwort ist zu einfach. Nimm ein längeres mit Zahlen.',
  'Password is known to be weak': 'Das Passwort ist zu einfach. Nimm ein längeres mit Zahlen.',
  'not authorized':             'An diese Adresse kann gerade keine Mail verschickt werden. Versuch es später noch einmal.',
  'current password':           'Dein jetziges Passwort stimmt nicht.',
  'reauthentication':           'Melde dich einmal ab und wieder an. Dann klappt es.',
  'Error sending':              'Die Mail konnte nicht verschickt werden. Versuch es später noch einmal.',
  'is invalid':                 'Ungültige E-Mail-Adresse.',
};

function mapErr(msg) {
  if (!msg) return 'Unbekannter Fehler.';
  const klein = String(msg).toLowerCase();
  const warten = /only request this after (\d+) second/.exec(klein);
  if (warten) return `Bitte warte noch ${warten[1]} ${warten[1] === '1' ? 'Sekunde' : 'Sekunden'}.`;
  for (const [key, val] of Object.entries(ERR_MAP)) {
    if (klein.includes(key.toLowerCase())) return val;
  }
  console.warn('[auth] ohne Übersetzung:', msg);
  return 'Das hat nicht geklappt. Versuch es gleich noch einmal.';
}

// Store-App: Links in Mails öffnen immer die Webseite, die Google-Anmeldung springt über
// die eigene Adresse zurück. Beide müssen in Supabase als Weiterleitung erlaubt sein.
export const WEB_ADRESSE = 'https://pmh-beta.github.io/english-stars-v4/';
export const APP_ADRESSE = 'de.vondu.app://anmeldung';

function _redirectTo() {
  if (inStoreApp()) return WEB_ADRESSE;
  // Gibt die korrekte App-URL zurück, z.B. https://pmh-beta.github.io/english-stars-v4/
  // Funktioniert sowohl auf GitHub Pages (mit Subpfad) als auch lokal (localhost:5173/)
  return window.location.origin + window.location.pathname.replace(/index\.html$/, '');
}

export async function signUp(email, password) {
  try {
    const { data, error } = await supabase.auth.signUp({
      email, password,
      options: { emailRedirectTo: _redirectTo() },
    });
    if (error) return { user: null, error: mapErr(error.message) };

    // Bei aktiviertem Email-Confirm gibt Supabase { user: null } zurück —
    // sowohl für neue als auch für bereits bestätigte Emails (Datenschutz: keine Enumeration).
    // Beide Fälle → pending_confirmation, User muss Postfach prüfen.
    if (!data.user) return { user: 'pending_confirmation', error: null };

    return { user: data.user, error: null };
  } catch(e) {
    return { user: null, error: 'Keine Verbindung. Bitte Internet prüfen.' };
  }
}

export async function signIn(email, password) {
  try {
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    const emailNotConfirmed = !!error?.message?.includes('Email not confirmed');
    return {
      user: data?.user ?? null,
      error: error ? mapErr(error.message) : null,
      emailNotConfirmed,
    };
  } catch(e) {
    return { user: null, error: 'Keine Verbindung. Bitte Internet prüfen.', emailNotConfirmed: false };
  }
}

export async function signOut() {
  let error = null;
  try { ({ error } = await supabase.auth.signOut()); } catch (e) { error = e; }
  if (!error) return;
  console.error('[auth] signOut:', error.message);
  // B-14: Ohne Netz scheitert die Abmeldung beim Server, und Supabase lässt die
  // Sitzung im Gerät liegen — nach dem Neuladen wäre das Kind wieder angemeldet.
  // Dann die Sitzung hier selbst entfernen (gleicher Schlüssel wie cachedSessionUser).
  try {
    Object.keys(localStorage)
      .filter((k) => /^sb-.+-auth-token(-code-verifier)?$/.test(k))
      .forEach((k) => localStorage.removeItem(k));
  } catch (e) {}
}

// Konto löschen (23.12.2026): Die Funktion in der Datenbank (backend/konto-loeschen.sql)
// löscht immer nur das eigene Konto, alles andere hängt daran und geht mit. Ging nur die
// Antwort verloren, schadet ein zweiter Versuch nicht.
export async function deleteAccount() {
  try {
    const { error } = await supabase.rpc('konto_loeschen');
    return error ? mapErr(error.message) : null;
  } catch (e) {
    return KEIN_NETZ;
  }
}

export async function resendConfirmation(email) {
  const { error } = await supabase.auth.resend({
    type: 'signup', email,
    options: { emailRedirectTo: _redirectTo() },
  });
  return error ? mapErr(error.message) : null;
}

export function onAuthChange(callback) {
  return supabase.auth.onAuthStateChange((event, session) => {
    callback(event, session?.user ?? null);
  });
}

export async function requestPasswordReset(email) {
  try {
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: _redirectTo(),
    });
    return error ? mapErr(error.message) : null;
  } catch(e) {
    return 'Keine Verbindung. Bitte Internet prüfen.';
  }
}

/** altes nur beim Ändern in den Einstellungen: Der Server prüft es mit, wenn das in Supabase eingeschaltet ist. */
export async function updatePassword(newPassword, altes) {
  try {
    const { error } = await supabase.auth.updateUser({ password: newPassword, ...(altes && { current_password: altes }) });
    return error ? mapErr(error.message) : null;
  } catch(e) {
    return 'Keine Verbindung. Bitte Internet prüfen.';
  }
}

// ── Anmeldedaten ändern (25.12.2026, konto.js) ──
/** Womit sich das Konto anmeldet, z. B. ['email', 'google']. */
export function anmeldeWege(user) {
  const m = user?.app_metadata || {};
  return Array.isArray(m.providers) && m.providers.length ? m.providers : [m.provider || 'email'];
}

/** Stimmt das Passwort? Fragt über einen eigenen Client, die laufende Anmeldung bleibt unberührt. */
async function _passwortPruefen(email, password) {
  try {
    const c = pruefClient();
    const { error } = await c.auth.signInWithPassword({ email, password });
    if (error) return /invalid login credentials/i.test(error.message) ? 'Dein jetziges Passwort stimmt nicht.' : mapErr(error.message);
    await c.auth.signOut({ scope: 'local' }).catch(() => {});   // nur diese Prüf-Sitzung wieder schließen
    return null;
  } catch (e) {
    return KEIN_NETZ;
  }
}

/** Neue Adresse beantragen. Sie gilt erst, wenn die Links in den Mails bestätigt sind. */
export async function changeEmail(user, neu, passwort) {
  const falsch = await _passwortPruefen(user.email, passwort);
  if (falsch) return falsch;
  try {
    const { error } = await supabase.auth.updateUser({ email: neu }, { emailRedirectTo: _redirectTo() });
    return error ? mapErr(error.message) : null;
  } catch (e) {
    return KEIN_NETZ;
  }
}

export async function changePassword(user, neu, passwort) {
  return (await _passwortPruefen(user.email, passwort)) || updatePassword(neu, passwort);
}

/** Nutzer frisch vom Server: Eine bestätigte Adresse kennt dieses Gerät sonst erst nach Stunden. */
export async function frischerNutzer() {
  try {
    const { data, error } = await supabase.auth.getUser();
    return error ? null : data.user;
  } catch (e) { return null; }
}

// ── Google in der Store-App (23.12.2026) ──
// Google sperrt seine Anmeldeseite in eingebetteten Fenstern. Darum öffnet die App den
// Browser des Handys; danach ruft Android die App über APP_ADRESSE wieder auf und bringt
// einen Einmal-Code mit. Es ist dieselbe Anmeldung wie im Web, also dasselbe Konto.
const ABBRUCH_NACH = 1500;   // Browser zu und so lange kein Rücksprung = abgebrochen
let _googleWartet = null;    // Antwort an den Knopf auf dem Anmelde-Screen
let _letzteAdresse = '';     // Start und Ereignis können dieselbe Adresse melden
let _rueckkehrLaeuft = false; // Antwort ist da und wird eingelöst: kein Abbruch mehr

/** Rücksprung aus dem Browser. Gibt den angemeldeten Nutzer oder einen Fehlertext zurück. */
export async function googleRueckkehr(url) {
  if (!String(url || '').startsWith(APP_ADRESSE) || url === _letzteAdresse) return null;
  _letzteAdresse = url;
  let antwort;
  try {
    // Nach einem Neuladen meldet Android dieselbe Adresse noch einmal: ohne offenen Vorgang nichts tun.
    if (!localStorage.getItem(GOOGLE_SK + '-code-verifier')) return null;
    _rueckkehrLaeuft = true;
    // Das iPhone lässt das Browser-Fenster offen, Android schließt es selbst.
    if (window.Capacitor.getPlatform() === 'ios') window.Capacitor.Plugins.Browser.close().catch(() => {});
    const p = new URL(url.replace('#', '?')).searchParams;
    const code = p.get('code');
    if (!code) {
      // access_denied schickt Supabase auch, wenn neue Konten gerade gesperrt sind. Das ist kein Abbruch.
      const grund = p.get('error_description') || '';
      antwort = p.get('error') === 'access_denied' && !/signups not allowed/i.test(grund) ? { abgebrochen: true } : { error: mapErr(grund) };
    } else {
      const { data, error } = await googleClient().auth.exchangeCodeForSession(code);
      if (error) antwort = { error: mapErr(error.message) };
      else {
        const { access_token, refresh_token } = data.session;
        const r = await supabase.auth.setSession({ access_token, refresh_token });
        antwort = r.error ? { error: mapErr(r.error.message) } : { user: r.data.user };
      }
    }
  } catch (e) {
    antwort = { error: KEIN_NETZ };
  }
  _rueckkehrLaeuft = false;
  try { Object.keys(localStorage).filter((k) => k.startsWith(GOOGLE_SK)).forEach((k) => localStorage.removeItem(k)); } catch (e) {}
  _googleWartet?.(antwort);
  return antwort;
}

async function _googleInDerApp(forceAccountPicker) {
  const { Browser } = window.Capacitor.Plugins;
  try {
    const { data, error } = await googleClient().auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: APP_ADRESSE, skipBrowserRedirect: true,
        ...(forceAccountPicker ? { queryParams: { prompt: 'select_account' } } : {}) },
    });
    if (error) return { error: mapErr(error.message) };
    let zu = null;
    const antwort = new Promise((r) => { _googleWartet = r; });
    const horcher = await Browser.addListener('browserFinished', () => {
      zu = zu || setTimeout(() => { if (!_rueckkehrLaeuft) _googleWartet?.({ abgebrochen: true }); }, ABBRUCH_NACH);
    });
    try {
      await Browser.open({ url: data.url });
      return await antwort;
    } finally { clearTimeout(zu); _googleWartet = null; horcher.remove(); }
  } catch (e) {
    return { error: KEIN_NETZ };
  }
}

/** iPhone-App: Apple fragt im eigenen Fenster und gibt ein Zeichen zurück, das Supabase prüft. */
export async function signInWithApple() {
  const hex = (b) => [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  try {
    // Einmal-Wort: Apple bekommt nur den Abdruck, Supabase das Original. So lässt sich nichts wiederverwenden.
    const wort = hex(crypto.getRandomValues(new Uint8Array(32)));
    const nonce = hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(wort))));
    const { token } = await window.Capacitor.registerPlugin('AppleAnmelden').anmelden({ nonce });
    const { data, error } = await supabase.auth.signInWithIdToken({ provider: 'apple', token, nonce: wort });
    return error ? { error: mapErr(error.message) } : { user: data.user };
  } catch (e) {
    return e?.code === 'abgebrochen' ? { abgebrochen: true } : { error: mapErr(e?.message) };
  }
}

export async function signInWithGoogle(forceAccountPicker = false) {
  if (inStoreApp()) return _googleInDerApp(forceAccountPicker);
  try {
    const opts = { redirectTo: _redirectTo() };
    if (forceAccountPicker) opts.queryParams = { prompt: 'select_account' };
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: opts,
    });
    if (error) return { error: mapErr(error.message) };
    return { error: null };
  } catch(e) {
    return { error: 'Keine Verbindung. Bitte Internet prüfen.' };
  }
}
