// Nur in der Store-App geladen (bauen.mjs setzt das Skript vor src/main.js).
// Ergänzt, was einer verpackten App gegenüber dem Browser fehlt.
(() => {
  const C = window.Capacitor;
  if (!C || !C.isNativePlatform()) return;
  const App = C.registerPlugin('App'), Browser = C.registerPlugin('Browser'), Vorlesen = C.registerPlugin('Vorlesen'),
    Leiste = C.registerPlugin('Leiste'), Leisten = C.registerPlugin('SystemBars'), ANDROID = C.getPlatform() === 'android';
  const WEB = 'https://pmh-beta.github.io/english-stars-v4/';
  document.documentElement.classList.add('huelle', C.getPlatform());   // style.css „Store-App“

  // ── Zurück-Taste ──
  // Android gibt sie der App, nicht der Seite. Die Regeln stehen in ui.js (_onBackNavPop)
  // und hängen am Verlauf; ist keiner mehr da, geht die App in den Hintergrund.
  // CloseWatcher bekommt hier nie ein Zurück ab, ohne ihn nimmt ui.js den Verlauf.
  try { delete window.CloseWatcher; } catch (e) {}
  App.addListener('backButton', ({ canGoBack }) => { if (canGoBack) history.back(); else App.minimizeApp(); });

  // ── Farbe der Zeichen in den Handyleisten ──
  // Die Seite läuft unter den Leisten durch, gefärbt wird also nichts. Uhr, Akku und Tasten
  // müssen aber zum Grund passen (dunkel auf hell, hell auf dunkel). Oben sagt es
  // <meta name="theme-color"> (screen-shell.js), unten ist nur im Kampf und am Lagerfeuer Dunkles.
  const hell = (hex) => {   // wie in LeistePlugin.java: Helligkeit über 0,3
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.3;
  };
  document.addEventListener('DOMContentLoaded', () => {
    const meta = document.querySelector('meta[name="theme-color"]');
    let zuletzt = '';
    const faerben = () => {
      const unten = document.querySelector('#cf-overlay, .rest-ov') ? '#1F1F24' : '#F1EEE0';
      if (meta.content + unten === zuletzt) return;
      zuletzt = meta.content + unten;
      if (ANDROID) Leiste.farbe({ oben: meta.content, unten });
      // iPhone: Den Strich unten färbt iOS selbst, die Uhr richtet sich nach der Seite.
      else Leisten.setStyle({ style: hell(meta.content) ? 'LIGHT' : 'DARK' }).catch(() => {});
    };
    new MutationObserver(faerben).observe(meta, { attributes: true, attributeFilter: ['content'] });
    faerben();
  });

  // ── Links nach draußen (Lizenzen, Datenschutz) öffnen den Browser des Handys ──
  document.addEventListener('click', (e) => {
    const a = e.target.closest && e.target.closest('a[target="_blank"]');
    if (!a) return;
    e.preventDefault();
    Browser.open({ url: new URL(a.getAttribute('href'), WEB).href }).catch(() => {});
  }, true);

  // ── Vorlesen (nur Android, das iPhone kann es selbst) ──
  if (!ANDROID) return;
  // Verpackte Android-Apps kennen speechSynthesis nicht. Gleiche Schnittstelle wie im
  // Browser, dahinter die Stimme des Handys (VorlesenPlugin.java); speech.js merkt nichts.
  class Aeusserung {
    constructor(text) {
      this.text = String(text == null ? '' : text);
      this.lang = ''; this.voice = null; this.volume = 1; this.rate = 1; this.pitch = 1;
      this.onstart = this.onend = this.onerror = null;
    }
  }
  const ziel = new EventTarget(), offen = new Map();
  let nr = 0, stimmen = [];
  const melden = (u, art, error) => {
    const f = u['on' + art];
    if (f) try { f.call(u, { type: art, utterance: u, error }); } catch (e) { console.error(e); }
  };
  const sprecher = {
    onvoiceschanged: null,
    get speaking() { return offen.size > 0; },
    get pending() { return offen.size > 1; },
    paused: false,
    getVoices: () => stimmen,
    speak(u) {
      const id = String(++nr);
      offen.set(id, u);
      Vorlesen.sprechen({ id, text: u.text, stimme: u.voice ? u.voice.voiceURI : '', sprache: u.lang || 'en-US',
        tempo: u.rate, hoehe: u.pitch, laut: u.volume,
      }).catch(() => { if (offen.delete(id)) melden(u, 'error', 'synthesis-failed'); });
    },
    cancel() {
      if (!offen.size) return;
      const alt = [...offen.values()];
      offen.clear();
      Vorlesen.stopp().catch(() => {});
      setTimeout(() => alt.forEach((u) => melden(u, 'error', 'canceled')));
    },
    pause() {}, resume() {},
    addEventListener: (...a) => ziel.addEventListener(...a),
    removeEventListener: (...a) => ziel.removeEventListener(...a),
  };
  Vorlesen.addListener('ereignis', ({ id, art }) => {
    const u = offen.get(id);
    if (!u) return;
    if (art !== 'start') offen.delete(id);
    melden(u, art, art === 'error' ? 'synthesis-failed' : undefined);
  });
  Vorlesen.stimmen().then(({ stimmen: s }) => {
    stimmen = s.map((v, i) => ({ name: v.name, voiceURI: v.name, lang: v.sprache, localService: true, default: i === 0 }));
    const e = new Event('voiceschanged');
    if (sprecher.onvoiceschanged) sprecher.onvoiceschanged(e);
    ziel.dispatchEvent(e);
  }).catch(() => {});
  Object.defineProperty(window, 'speechSynthesis', { value: sprecher, configurable: true });
  Object.defineProperty(window, 'SpeechSynthesisUtterance', { value: Aeusserung, configurable: true, writable: true });
})();
