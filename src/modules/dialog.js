// src/modules/dialog.js
import { flushPendingSync } from './sync.js';
import { iconHTML } from './pixel-icons.js';
// App-eigene Overlay-Dialoge als Ersatz für native alert/confirm/prompt.
// Optik wie die bestehenden Overlays (Sammlung löschen/zurücksetzen). Alle drei
// liegen auf z-index 9999 + position:fixed, damit der Android-Zurück-Button sie
// wie jedes andere Overlay schließt (_topOverlay in ui.js). Sie geben ein Promise
// zurück; Abbrechen oder Schließen löst KEINE Speicheraktion aus (resolve false/
// null bzw. der .then-Callback läuft nicht) — exakt wie das native Pendant.

// Aussehen liegt in style.css (Abschnitt Dialoge) — hier nur die Klassennamen.
const CLS_BACKDROP = 'p-dlg-grund';
const CLS_CARD     = 'p-dlg-karte';

// Aufrufer uebergeben ihr Symbol seit Jahren als Emoji. Wo es ein Pixelsymbol
// gibt, wird getauscht; alles ohne Gegenstueck bleibt Emoji, damit kein Dialog
// ploetzlich ohne Zeichen dasteht.
const DLG_ICON = {
  '⚠️': 'bulb', 'ℹ️': 'bulb', '❓': 'bulb', '💡': 'bulb',
  '✏️': 'pencil', '✉️': 'mail', '👥':'friends', '⚔️': 'sword', '⚒️': 'hammer', '⚡': 'flame',
  '❌': 'close', '✅': 'check', '✓': 'check',
  '❤️': 'potion', '✨': 'star', '🎉': 'star', '🏆': 'trophy',
  '🐾': 'paw', '🗑️': 'trash', '🔑': 'key', '🔒': 'lock',
  '📚': 'book', '📦': 'book', '🎯': 'target', '🪙': 'coin', '👑': 'crown',
  // 09.10.2026 (Nutzer sah noch Emoji in Popups): die übrigen Aufrufer-Emoji.
  '🏠': 'back', '🔄': 'refresh', '📭': 'book', '📡': 'signal', '🤔': 'bulb', '⏱': 'hourglass',
};

// Grundgerüst: Backdrop + Karte mit optionalem Icon, Titel, Fließtext. Gibt die
// Knoten zurück, die Aufrufer-spezifischen Buttons/Inputs hängen sich dort ein.
function _scaffold(opts) {
  const overlay = document.createElement('div');
  overlay.className = CLS_BACKDROP;
  if (opts.zurueck) overlay.dataset.zurueck = opts.zurueck;   // T2: Regel fürs Geräte-Zurück (ui.js)
  const card = document.createElement('div');
  card.className = CLS_CARD;
  if (opts.icon) {
    // Emblem: Kachel im Warnton bei Gefahr, sonst im Markenton.
    const ic = document.createElement('div');
    ic.className = 'p-dlg-emblem' + (opts.danger ? ' p-ton-rosa' : ' p-ton-lila');
    const px = DLG_ICON[opts.icon];
    if (px) ic.innerHTML = iconHTML(px, 28);
    else { ic.textContent = opts.icon; ic.style.fontSize = '24px'; }
    card.appendChild(ic);
  }
  if (opts.title) {
    const t = document.createElement('div');
    t.className = 'p-dlg-titel';
    t.textContent = opts.title;
    card.appendChild(t);
  }
  if (opts.body) {
    // Vondu traegt den Text — so zeigt es der Entwurf: Maskottchen links,
    // Erklaerung rechts, das Ganze auf einer Flaeche im Grundton.
    // Der Kasten ist immer lila, auch bei Gefahr (Fragment 2.12); Vondu wippt.
    const box = document.createElement('div');
    box.className = 'p-dlg-vondu';
    const img = document.createElement('img');
    img.src = 'vondu-logo.svg'; img.alt = 'Vondu'; img.width = 48; img.height = 46;
    img.dataset.ui = 'bob'; img.dataset.a = '1';
    const p = document.createElement('div');
    p.className = 'p-dlg-text';
    p.textContent = opts.body;
    box.appendChild(img); box.appendChild(p);
    card.appendChild(box);
  }
  overlay.appendChild(card);
  return { overlay, card };
}

function _btnRow() {
  const row = document.createElement('div');
  row.className = 'p-dlg-knoepfe';
  return row;
}

function _mount(overlay) {
  (document.body || document.documentElement).appendChild(overlay);
}

// alert → Nachricht + OK. Promise resolved beim OK (für Aufrufer, die danach
// weiterlaufen sollen, z.B. „gemeistert" → Menü).
export function esAlert(opts) {
  opts = opts || {};
  return new Promise(resolve => {
    const { overlay, card } = _scaffold(opts);
    const row = _btnRow();
    const ok = document.createElement('button');
    ok.className = 'p-dlg-btn ' + (opts.danger ? 'p-dlg-btn--gefahr' : 'p-dlg-btn--ok');
    ok.textContent = opts.ok || 'OK';
    ok.addEventListener('click', () => { overlay.remove(); resolve(); });
    row.appendChild(ok);
    card.appendChild(row);
    _mount(overlay);
    ok.focus();
  });
}

// confirm → Bestätigen/Abbrechen. Promise resolved true (OK) / false (Abbrechen).
// Betont (dunkel) und RECHTS steht immer, was die App empfiehlt — dort liegt der
// Daumen (Wunsch des Nutzers 14.10.2026). Bei Gefahr (danger: Löschen,
// Zurücksetzen, Abbrechen eines Entwurfs …) und mit cancelPrimary („Bleiben")
// ist das der Abbrechen-Knopf; der ablehnende bzw. gefährliche steht dann links.
export function esConfirm(opts) {
  opts = opts || {};
  return new Promise(resolve => {
    const { overlay, card } = _scaffold(opts);
    const row = _btnRow();
    const sicher = !!(opts.cancelPrimary || opts.danger);
    const cancel = document.createElement('button');
    cancel.className = 'p-dlg-btn ' + (sicher ? 'p-dlg-btn--ok' : 'p-dlg-btn--ab');
    cancel.textContent = opts.cancel || 'Abbrechen';
    cancel.addEventListener('click', () => { overlay.remove(); resolve(false); });
    const ok = document.createElement('button');
    ok.className = 'p-dlg-btn ' + (opts.danger ? 'p-dlg-btn--gefahr' : sicher ? 'p-dlg-btn--ab' : 'p-dlg-btn--ok');
    ok.textContent = opts.ok || 'OK';
    ok.addEventListener('click', () => { overlay.remove(); resolve(true); });
    if (sicher) { row.appendChild(ok); row.appendChild(cancel); }
    else { row.appendChild(cancel); row.appendChild(ok); }
    card.appendChild(row);
    _mount(overlay);
    (sicher ? cancel : ok).focus();
  });
}

// prompt → Texteingabe + Bestätigen/Abbrechen. Promise resolved den Roh-String
// (OK) bzw. null (Abbrechen) — exakt wie window.prompt. Aufrufer trimmen/prüfen
// selbst weiter (kein Speichern bei leer), damit die Datenkette identisch bleibt.
export function esPrompt(opts) {
  opts = opts || {};
  return new Promise(resolve => {
    const { overlay, card } = _scaffold(opts);
    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'p-dlg-feld';
    input.value = opts.value != null ? opts.value : '';
    if (opts.placeholder) input.placeholder = opts.placeholder;
    card.appendChild(input);
    const row = _btnRow();
    const cancel = document.createElement('button');
    cancel.className = 'p-dlg-btn p-dlg-btn--ab';
    cancel.textContent = opts.cancel || 'Abbrechen';
    const done = (val) => { overlay.remove(); resolve(val); };
    cancel.addEventListener('click', () => done(null));
    const ok = document.createElement('button');
    ok.className = 'p-dlg-btn ' + (opts.danger ? 'p-dlg-btn--gefahr' : 'p-dlg-btn--ok');
    ok.textContent = opts.ok || 'OK';
    ok.addEventListener('click', () => done(input.value));
    input.addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); done(input.value); }
      else if (e.key === 'Escape') { e.preventDefault(); done(null); }
    });
    row.appendChild(cancel);
    row.appendChild(ok);
    card.appendChild(row);
    _mount(overlay);
    input.focus(); input.select();
  });
}

// prompt mit ZWEI Feldern (z.B. Vokabel bearbeiten: Deutsch + Englisch). Resolved
// { de, en } (Roh-Strings, OK) bzw. null (Abbrechen) — wie esPrompt. Aufrufer
// trimmt/prüft selbst weiter (kein Speichern bei leer), Datenkette bleibt identisch.
export function esPrompt2(opts) {
  opts = opts || {};
  return new Promise(resolve => {
    const { overlay, card } = _scaffold(opts);
    function mkField(labelText, val) {
      const wrap = document.createElement('div');
      wrap.style.cssText = 'text-align:left;margin-bottom:12px;';
      const lab = document.createElement('div');
      lab.className = 'p-dlg-feldlabel';
      lab.textContent = labelText;
      const inp = document.createElement('input');
      inp.type = 'text';
      inp.className = 'p-dlg-feld';
      inp.style.margin = '0';
      inp.value = val != null ? val : '';
      wrap.appendChild(lab); wrap.appendChild(inp);
      return { wrap, inp };
    }
    const f1 = mkField(opts.label1 || 'Deutsch', opts.value1);
    const f2 = mkField(opts.label2 || 'Englisch', opts.value2);
    card.appendChild(f1.wrap);
    card.appendChild(f2.wrap);
    const row = _btnRow();
    const cancel = document.createElement('button');
    cancel.className = 'p-dlg-btn p-dlg-btn--ab';
    cancel.textContent = opts.cancel || 'Abbrechen';
    const done = (val) => { overlay.remove(); resolve(val); };
    cancel.addEventListener('click', () => done(null));
    const ok = document.createElement('button');
    ok.className = 'p-dlg-btn p-dlg-btn--ok';
    ok.textContent = opts.ok || 'OK';
    const submit = () => done({ de: f1.inp.value, en: f2.inp.value });
    ok.addEventListener('click', submit);
    const onKey = e => {
      if (e.key === 'Enter') { e.preventDefault(); submit(); }
      else if (e.key === 'Escape') { e.preventDefault(); done(null); }
    };
    f1.inp.addEventListener('keydown', onKey);
    f2.inp.addEventListener('keydown', onKey);
    row.appendChild(cancel);
    row.appendChild(ok);
    card.appendChild(row);
    _mount(overlay);
    f1.inp.focus(); f1.inp.select();
  });
}

// Formular im Fenster (25.12.2026, Anmeldedaten ändern). Bleibt offen, bis es geklappt hat:
// senden(werte) gibt einen Fehlertext zurück (steht dann unter den Feldern) oder null.
// Resolved die Werte (geklappt) bzw. null (Abbrechen). felder: [{ name, label, type,
// autocomplete, value }]; konto = E-Mail-Adresse für den Passwortspeicher des Geräts;
// link = { text, tun }: Textlink unter den Feldern, tun() bekommt eine Funktion zum Schließen;
// bereit(eingaben) läuft, sobald das Fenster steht. Fehlertext ' ' = offen bleiben, Meldung steht schon da.
export function esFormular(opts) {
  return new Promise(resolve => {
    const { overlay, card } = _scaffold({ ...opts, zurueck: '.p-dlg-btn--ab' });
    const form = document.createElement('form');
    form.className = 'p-dlg-form';
    form.noValidate = true;
    if (opts.konto) {
      const k = document.createElement('input');
      k.type = 'email'; k.autocomplete = 'username'; k.value = opts.konto; k.readOnly = true;
      k.className = 'p-dlg-konto'; k.tabIndex = -1; k.setAttribute('aria-hidden', 'true');
      form.appendChild(k);
    }
    const eingaben = opts.felder.map(f => {
      const lab = document.createElement('label');
      const name = document.createElement('span');
      name.className = 'p-dlg-feldlabel'; name.textContent = f.label;
      const inp = document.createElement('input');
      inp.type = f.type || 'text'; inp.name = f.name; inp.className = 'p-dlg-feld';
      inp.autocomplete = f.autocomplete || 'off'; inp.value = f.value || '';
      inp.autocapitalize = 'none'; inp.spellcheck = false;
      lab.append(name, inp);
      form.appendChild(lab);
      return inp;
    });
    const fehler = document.createElement('div');
    fehler.className = 'p-fehler'; fehler.setAttribute('role', 'alert'); fehler.style.display = 'none';
    form.appendChild(fehler);
    const zu = (wert) => { overlay.remove(); resolve(wert); };
    if (opts.link) {
      const l = document.createElement('button');
      l.type = 'button'; l.className = 'p-link'; l.textContent = opts.link.text;
      l.addEventListener('click', () => { if (!laeuft) opts.link.tun(() => zu(null)); });
      form.appendChild(l);
    }
    const row = _btnRow();
    const ab = document.createElement('button');
    ab.type = 'button'; ab.className = 'p-dlg-btn p-dlg-btn--ab'; ab.textContent = opts.cancel || 'Abbrechen';
    ab.addEventListener('click', () => zu(null));
    const ok = document.createElement('button');
    ok.type = 'submit'; ok.className = 'p-dlg-btn p-dlg-btn--ok'; ok.textContent = opts.ok || 'OK';
    row.append(ab, ok);
    form.appendChild(row);
    let laeuft = false;
    form.addEventListener('submit', async e => {
      e.preventDefault();
      if (laeuft) return;
      const werte = Object.fromEntries(eingaben.map(i => [i.name, i.value]));
      laeuft = true; fehler.style.display = 'none';
      ab.disabled = ok.disabled = true; ok.textContent = '…';
      let text;
      // Verbunden, aber der Server antwortet nicht: Das Fenster darf nicht gesperrt bleiben
      const zuLang = new Promise((r) => setTimeout(r, 20000, 'Der Server antwortet gerade nicht. Versuch es gleich noch einmal.'));
      try { text = await Promise.race([opts.senden(werte), zuLang]); } catch (err) { text = 'Das hat nicht geklappt. Versuch es gleich noch einmal.'; }
      laeuft = false;
      if (!text) { zu(werte); return; }
      ab.disabled = ok.disabled = false; ok.textContent = opts.ok || 'OK';
      if (!text.trim()) return;
      fehler.textContent = text; fehler.style.display = 'block';
      card.scrollTop = card.scrollHeight;   // kleine Handys: Meldung und Knöpfe zusammen im Bild
    });
    card.appendChild(form);
    _mount(overlay);
    (eingaben.find(i => !i.value) || eingaben[0]).focus();
    opts.bereit?.(eingaben);
  });
}

// ────────────────────────────────────────────────
//  SPEICHER-INDIKATOR (drei Punkte oben rechts) + withSaving
// ────────────────────────────────────────────────
// Leichtgewichtig: kein Vollbild-Overlay, nur drei kleine Punkte oben rechts mit
// Wippen. Im Timeout-/Fehlerfall kommt ein deutlicherer Toast
// ("Im Hintergrund gespeichert"). Speichervorgänge sind klein → kurz sichtbar.

let _savingEl = null;
function _ensureSavingStyle() {
  if (document.getElementById('es-saving-style')) return;
  const st = document.createElement('style');
  st.id = 'es-saving-style';
  st.textContent = '@keyframes es-spin{to{transform:rotate(360deg)}}';
  (document.head || document.documentElement).appendChild(st);
}

function esSavingShow(label) {
  _ensureSavingStyle();
  if (!_savingEl) {
    _savingEl = document.createElement('div');
    _savingEl.id = 'es-saving-bar';
    _savingEl.className = 'p-band';
    (document.body || document.documentElement).appendChild(_savingEl);
  }
  // Seit 09.10.2026 (Wunsch des Nutzers, statt der Pille 9.4): nur drei kleine
  // wippende Punkte ganz oben rechts — man sieht, dass gespeichert wird, ohne dass
  // es stört. Der Text steht nur noch für Screenreader da.
  _savingEl.setAttribute('role', 'status');
  _savingEl.setAttribute('aria-label', (label || 'Speichern…').replace(/[.…]+$/, ''));
  _savingEl.innerHTML = '<span class="p-band-punkte">'
    + '<span data-ui="bob" data-a="1" data-d="0"></span>'
    + '<span data-ui="bob" data-a="1" data-d="2"></span>'
    + '<span data-ui="bob" data-a="1" data-d="4"></span></span>';
  void _savingEl.offsetWidth;
  _savingEl.style.opacity = '1';
}

function esSavingHide() {
  if (!_savingEl) return;
  _savingEl.style.opacity = '0';
}

/** Kurzer, deutlicherer Hinweis-Toast (z.B. Timeout-Fall). Auto-Hide. */
let _toastTimer = null;
export function esToast(msg, ms = 2200, { icon = 'cloud', fehler = false } = {}) {
  _ensureSavingStyle();
  let t = document.getElementById('es-toast');
  if (!t) {
    t = document.createElement('div');
    t.id = 'es-toast';
    t.className = 'p-band p-band--unten';
    (document.body || document.documentElement).appendChild(t);
  }
  // Hinweis unten wie 9.4: Wolke + Text. fehler: rosa mit eigenem Symbol (z. B. „Erst Gefährte freispielen“, 18.12.2026).
  t.classList.toggle('p-band--fehler', !!fehler);
  t.innerHTML = iconHTML(icon, 28) + '<span></span>';
  t.lastChild.textContent = msg;
  void t.offsetWidth;
  t.style.opacity = '1';
  if (_toastTimer) clearTimeout(_toastTimer);
  _toastTimer = setTimeout(() => { t.style.opacity = '0'; }, ms);
}

// Die Punkte kommen erst, wenn das Speichern länger dauert (Wunsch des Nutzers
// 13.10.2026: beim Durchklicken der Reiter blinkten sie jedes Mal kurz auf).
// Gespeichert wird genauso; ein schnelles Speichern sieht man einfach nicht.
const SAVING_SICHTBAR_AB = 1000;   // ms

/**
 * DER eine Speicher-Wrapper: zeigt den "Speichern…"-Balken, wartet auf
 * Backend-Bestätigung, blendet aus. Bei Timeout/Fehler → Balken weg + Toast
 * "Im Hintergrund gespeichert"; saveFn läuft im Hintergrund weiter, der Aufrufer
 * wird NICHT blockiert (App hängt nie). Resolved nach min(saveFn, timeout).
 * saveFn ist verantwortlich für die Cloud-Writes.
 */
export function withSaving(saveFn, { label = 'Speichern…', timeoutMs = 5000 } = {}) {
  const zeigen = setTimeout(() => esSavingShow(label), SAVING_SICHTBAR_AB);
  const work = (async () => {
    try { await saveFn(); return 'ok'; }
    catch (e) { console.warn('[withSaving] fehlgeschlagen:', e?.message); return 'fail'; }
  })();
  return new Promise(resolve => {
    let done = false;
    const finish = (mode) => {
      if (done) return; done = true;
      clearTimeout(zeigen);
      esSavingHide();
      if (mode === 'timeout') esToast('Wird im Hintergrund gespeichert');
      else if (mode !== 'ok') esToast('Im Hintergrund gespeichert');
      resolve();
    };
    const timer = setTimeout(() => finish('timeout'), timeoutMs);
    work.then(r => { clearTimeout(timer); finish(r); });
  });
}

/**
 * DER eine sichtbare Commit für „Änderung speichern" (Regel 2 & 3): schiebt die
 * pending-Marker bestätigt in die Cloud (über withSaving → Balken/Timeout).
 * Aufrufer macht vorher window.SD ändern + persist + markDirty(...).
 * EINE Stelle für „sichtbar + bestätigt speichern".
 */
export function commitDirty() {
  const uid = window.currentUser?.id;
  if (!uid) return Promise.resolve();
  return withSaving(async () => { await flushPendingSync(); });
}

// Auch global, damit Inline-/Legacy-Aufrufer sie ohne Import nutzen können.
if (typeof window !== 'undefined') {
  window.esAlert = esAlert;
  window.esConfirm = esConfirm;
  window.esPrompt = esPrompt;
  window.esPrompt2 = esPrompt2;
  window.esFormular = esFormular;
  window.esToast = esToast;
  window.withSaving = withSaving;
  window.commitDirty = commitDirty;
}
