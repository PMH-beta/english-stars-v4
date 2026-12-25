// src/modules/speech.js
// Text-to-Speech + Spracherkennung (Web Speech API + Vosk Offline).
// Shared state (_ttsVoices, _spokenForQuestion, _voskStatus, _voskModel, …)
// liegt auf window damit Legacy-Code in index.html direkt darauf zugreifen kann.
import { inStoreApp } from './config.js';
import { ensureVosk } from './lazyload.js';
import { iconHTML } from './pixel-icons.js';
import { zielFormen, pruefliste, urteil, nurGeraeusch, sofortRichtig, vorleseText } from './aussprache-pruefen.js';

// ── Anzeige der Aussprache (Fragmente 4.7–4.10) ──
// Der runde Knopf zeigt nur das Mikrofon; sein Zustand steht als Text darunter
// (#pronounce-tip), die Farbe kommt über die Klasse. Der Kasten „Gehört" zeigt
// das erkannte Wort (art 'wort') oder eine Meldung (art 'status').
const _MIC_TEXT = {
  bereit:  'Tippen und sprechen',
  hoert:   'Ich höre zu<span class="p-dots" data-ui="dots">…</span>',
  laedt:   'Bereite vor<span class="p-dots" data-ui="dots">…</span>',
  nochmal: 'Nochmal',
  richtig: 'Richtig!',
  falsch:  'Das klang anders',
  gehoert: 'Lösung gehört',
};
const _MIC_KLASSE = { hoert: 'recording', richtig: 'done-correct', falsch: 'done-wrong', gehoert: 'is-aus' };
export function micZustand(btn, zustand) {
  if (btn) {
    btn.className = 'mic-btn' + (_MIC_KLASSE[zustand] ? ' ' + _MIC_KLASSE[zustand] : '');
    // Nur wenn der Knopf dran ist, pulsiert er (Aufforderung, 4.7).
    if (zustand === 'bereit' || zustand === 'nochmal') { btn.dataset.a = '4'; btn.dataset.ui = 'pulse'; }
    else if (btn.dataset.ui) { delete btn.dataset.ui; btn.style.transform = ''; }
  }
  const tip = document.getElementById('pronounce-tip');
  if (tip) {
    tip.innerHTML = _MIC_TEXT[zustand] || '';
    if (zustand === 'richtig') { tip.dataset.d = '1'; tip.dataset.ui = 'pop'; }
    else if (tip.dataset.ui) { delete tip.dataset.ui; tip.style.transform = ''; tip.style.opacity = ''; }
  }
  const karte = document.getElementById('game-card');
  if (karte) {
    karte.classList.toggle('mic-hoert', zustand === 'hoert');
    karte.classList.toggle('mic-pegel', zustand === 'hoert' || zustand === 'laedt');
  }
}
export function gehoert(el, text, art = 'wort') {
  if (!el) return;
  const esc = window.escHtml || ((s) => String(s));
  el.style.display = '';
  el.className = 'pronounce-result' + (art === 'wort' ? ' heard' : ' is-status');
  el.innerHTML = iconHTML('speaker', 14) + '<div class="gehoert-inhalt">'
    + (art === 'wort' ? '<div class="gehoert-lbl">Gehört</div>' : '')
    + '<div class="gehoert-wert">' + esc(text) + '</div></div>';
}

let _ttsReady = false;
let _ttsWarmupDone = false;
let _ttsWarmingUp = false;
let _afterWarmup = null;
// Cleanup-Handle des laufenden Vosk-Warte-Previews (Mic+AudioContext früh offen).
// Wird gesetzt solange ein Preview läuft, sonst null. Erlaubt, den Preview von
// überall sauber abzubauen — speziell bevor TTS spricht (sonst belegt das Mic die
// Android-Audio-Route → speechSynthesis wirft synthesis-failed für alle Stimmen).
let _activePreviewCleanup = null;

// Wärmt die TTS-Engine auf — browser-gesperrt bis zur ersten User-Geste.
// Mehrfache Aufrufe während Warmup läuft: letzter Callback gewinnt.
function _ensureTTSWarm(callback) {
  if (_ttsWarmupDone) { callback(); return; }
  _afterWarmup = callback;
  if (_ttsWarmingUp) return;
  if (!window.speechSynthesis) { _ttsWarmupDone = true; callback(); return; }
  _ttsWarmingUp = true;
  try {
    const w = new SpeechSynthesisUtterance(' ');
    w.volume = 0; w.rate = 10;
    const done = (via) => {
      if (_ttsWarmupDone) return;
      _ttsWarmupDone = true; _ttsWarmingUp = false;
      const f = _afterWarmup; _afterWarmup = null; if (f) f();
    };
    w.onend = () => done('onend'); w.onerror = () => done('onerror');
    window.speechSynthesis.speak(w);
    setTimeout(() => done('timeout400'), 400); // Fallback: manche Browser feuern onend bei volume=0 nicht
  } catch(e) {
    _ttsWarmupDone = true; _ttsWarmingUp = false;
    const f = _afterWarmup; _afterWarmup = null; if (f) f();
  }
}

// Öffentlich: Engine nach erster User-Geste aufwärmen (aus startup.js aufgerufen)
export function primeTTS() {
  _ensureTTSWarm(() => {});
}

// Stärkeres Warmup als primeTTS: spricht ein echtes Wort mit der besten Stimme bei
// volume=0 und WARTET (Promise) bis fertig — zwingt Android, die Stimme samt
// Audiodaten vollständig zu laden, statt das beim ersten echten Wort zu zahlen.
// Aufruf in der Start-Button-Geste (startup.js), dort awaited → die ~2 s liegen
// hinter dem Ladebildschirm statt bei der ersten Vokabel. Cap bei 2 s, damit der
// Start nie hängt. Setzt _ttsWarmupDone, sodass speakWord danach direkt spricht.
export function warmTTS() {
  return new Promise((resolve) => {
    if (!window.speechSynthesis) { _ttsWarmupDone = true; resolve(); return; }
    _withVoices(() => {
      let done = false;
      const fin = () => { if (done) return; done = true; _ttsWarmupDone = true; _ttsWarmingUp = false; resolve(); };
      try {
        const voice = _ttsVoiceChain().find(v => v) || null; // beste echte Stimme
        const u = new SpeechSynthesisUtterance('ready');
        u.volume = 0; u.rate = 1.0; u.lang = 'en-US';
        if (voice) u.voice = voice;
        u.onend = fin; u.onerror = fin;
        try { window.speechSynthesis.cancel(); } catch(e) {}
        window.speechSynthesis.speak(u);
        setTimeout(fin, 2000); // harte Obergrenze
      } catch(e) { fin(); }
    });
  });
}

export function _initTTS() {
  if (!window.speechSynthesis) return;
  window._ttsVoices = window.speechSynthesis.getVoices();
  if (window._ttsVoices.length === 0) {
    window.speechSynthesis.onvoiceschanged = () => {
      window._ttsVoices = window.speechSynthesis.getVoices();
      _ttsReady = true;
    };
  } else {
    _ttsReady = true;
  }
}

// Stellt sicher, dass Stimmen geladen sind, BEVOR gesprochen wird. Auf Android ist
// getVoices() beim ersten Aufruf leer und füllt sich erst per voiceschanged (das
// manchmal erst nach dem ersten speak() feuert) → sonst spricht der Browser ohne
// gesetzte Stimme = stumm. Desktop: Stimmen sofort da → cb läuft synchron.
// Startup-unabhängig: funktioniert egal wann/ob der Startup gepollt hat.
function _withVoices(cb) {
  const get = () => (window.speechSynthesis.getVoices && window.speechSynthesis.getVoices()) || [];
  if (get().length) { window._ttsVoices = get(); cb(); return; }
  let done = false;
  let poll = null;
  const go = () => {
    if (done) return; done = true;
    if (poll) { clearInterval(poll); poll = null; }
    window._ttsVoices = get();
    cb();
  };
  try { window.speechSynthesis.addEventListener('voiceschanged', () => go(), { once: true }); } catch(e) {}
  // Poll-Fallback für Android (voiceschanged feuert unzuverlässig) + harter Timeout:
  // nach ~1.5s notfalls trotzdem sprechen (Default-Stimme), statt stumm zu bleiben.
  let tries = 0;
  poll = setInterval(() => { if (get().length) go(); else if (++tries >= 15) go(); }, 100);
}

// Geordnete Stimmen-Kandidaten: gemerkte funktionierende → benannte en-US →
// en-US → en-GB → übrige en-* → null (System-Default, keine voice gesetzt).
// Letzte Rückfalllinie deckt Geräte ohne brauchbare gelistete en-Stimme ab.
function _ttsVoiceChain() {
  const voices = window._ttsVoices || [];
  const chain = [];
  const add = v => { if (v && !chain.includes(v)) chain.push(v); };
  let remembered = null;
  try { remembered = localStorage.getItem('es_tts_voice'); } catch(e) {}
  if (remembered) add(voices.find(v => (v.voiceURI || v.name) === remembered));
  add(voices.find(v => v.lang === 'en-US' && (v.name.includes('Google US') || v.name.includes('Samantha') || v.name.includes('Alex'))));
  voices.filter(v => v.lang === 'en-US').forEach(add);
  voices.filter(v => v.lang === 'en-GB').forEach(add);
  voices.filter(v => /^en/i.test(v.lang)).forEach(add);
  chain.push(null); // System-Default — Qualität zuerst, Default als Garantie
  return chain;
}

// Räumt vor jedem TTS-speak() einen evtl. offenen Mic-Stream / AudioContext /
// Visualizer und einen laufenden Vosk-Warte-Preview ab. Sonst hält Android die
// Audio-Route im Communication-Modus → speechSynthesis.speak() failt mit
// synthesis-failed für ALLE Stimmen (System-TTS funktioniert trotzdem). No-op
// wenn nichts offen ist — normales Sprechen wird nicht belastet.
function _freeAudioRouteForTTS() {
  if (_activePreviewCleanup) { try { _activePreviewCleanup(); } catch(e) {} _activePreviewCleanup = null; }
  // Nur abbauen wenn wirklich Mic/Erkennung/Visualizer läuft. Der AudioContext
  // bleibt jetzt persistent (suspend statt close) — seine bloße Existenz ist KEIN
  // Grund mehr zum Teardown, sonst churnt jeder TTS-Aufruf unnötig.
  if (_micActive || _activeSR || _vizSrc || _micStream) {
    try { stopVisualizer(); } catch(e) {}
    try { releaseMicStream(); } catch(e) {}
  }
}

// Spricht mit der ersten Stimme der Kette, die nicht mit synthesis-failed o.ä.
// abbricht. Funktionierende Stimme wird gemerkt (localStorage), damit die kaputte
// nicht jedes Mal zuerst probiert wird. Gesundes Gerät = EIN speak() mit bester
// Stimme (wie vor dem PWA-Push); die Kette greift nur bei echtem onerror, dann
// sequenziell mit kleiner Pause statt als Salve (Salve wedged die Android-Engine).
function _speakImmediate(word, onDone) {
  _freeAudioRouteForTTS(); // gegen Hypothese 1: belegte Audio-Route
  _withVoices(() => {
    const chain = _ttsVoiceChain();
    const RETRY_ERRORS = ['synthesis-failed', 'voice-unavailable', 'synthesis-unavailable', 'language-unavailable'];
    let idx = 0;
    let finished = false;
    const finish = () => { if (finished) return; finished = true; if (onDone) onDone(); };
    const tryNext = () => {
      if (idx >= chain.length) { finish(); return; }
      const voice = chain[idx++];
      const utt = new SpeechSynthesisUtterance(word);
      utt.lang = 'en-US'; utt.rate = 0.85; utt.pitch = 1.0;
      if (voice) utt.voice = voice;
      let started = false;
      utt.onstart = () => {
        started = true;
        if (voice) { try { localStorage.setItem('es_tts_voice', voice.voiceURI || voice.name); } catch(e) {} }
      };
      utt.onend = () => { finish(); };
      utt.onerror = (e) => {
        const err = e && e.error;
        // Nächste Stimme NUR bei echtem Fehler vor dem Start — und gegen Engine-Wedge
        // (Hypothese 2): Queue räumen + kurze Pause statt sofortiger zweiter speak().
        if (!started && RETRY_ERRORS.includes(err)) {
          try { window.speechSynthesis.cancel(); } catch(_) {}
          setTimeout(tryNext, 250);
        } else finish();
      };
      try { window.speechSynthesis.cancel(); } catch(_) {} // vor JEDEM speak() Queue leeren
      window.speechSynthesis.speak(utt);
    };
    tryNext();
  });
}

export function speakWord(word, onDone) {
  word = vorleseText(word);   // „burnt/burned“, „sb“, Klammern — nie „Schrägstrich“ vorlesen
  if (!window.speechSynthesis || !word) return;
  if (!_ttsWarmupDone) {
    // Entzerren (Hypothese 2): reales speak() ~180 ms NACH Warmup-Ende, nicht direkt
    // dahinter — Android verträgt zwei zu schnelle speak()-Aufrufe schlecht.
    if (_ttsWarmingUp) {
      _afterWarmup = () => setTimeout(() => speakWord(word, onDone), 180);
    } else {
      window.speechSynthesis.cancel();
      _ensureTTSWarm(() => setTimeout(() => speakWord(word, onDone), 180));
    }
    return;
  }
  window.speechSynthesis.cancel();
  _speakImmediate(word, onDone);
}

export function speakWordOnce(word) {
  if (window._spokenForQuestion) return;
  window._spokenForQuestion = true;
  speakWord(word);
}

// TTS beim window.load initialisieren (Warmup für Desktop)
window.addEventListener('load', () => { _initTTS(); });


// ════════════════════════════════════════════════
//  VOSK LOADER (shared state auf window)
// ════════════════════════════════════════════════
window._voskStatus = 'idle';
window._voskReady = false; // true sobald Modell geladen+initialisiert — entkoppelt vom Startup-Gate
window._voskLoad = async function() {
  if (window._voskModel) { window._voskReady = true; return window._voskModel; }
  if (window._voskStatus === 'loading') {
    const start = Date.now();
    while (window._voskStatus === 'loading' && Date.now() - start < 90000) {
      await new Promise(r => setTimeout(r, 200));
    }
    return window._voskModel;
  }
  // Status VOR dem Nachladen setzen, damit parallele Aufrufe oben warten statt
  // ein zweites Mal loszulaufen. Die Library selbst kam früher als parser-
  // blockierendes <script> aus index.html und kostete 5,6 MB bei JEDEM Start.
  window._voskStatus = 'loading';
  try { await ensureVosk(); } catch(e) { console.warn('[Vosk] Library nicht ladbar:', e.message); }
  if (typeof Vosk === 'undefined') {
    console.warn('[Vosk] Library nicht verfügbar');
    window._voskStatus = 'failed';
    return null;
  }
  try {
    // Same-origin gehostet (models/) → vom Service Worker cache-first persistent
    // gecacht, kein Re-Download bei jedem Kaltstart. document.baseURI macht den
    // Pfad unter dem GitHub-Pages-Projektpfad (/english-stars-v4/) korrekt.
    // Im App-Paket heißt es .tgz: Android packt Dateien auf .gz beim Bauen aus (app/bauen.mjs).
    const modelUrl = new URL('models/vosk-model-small-en-us-0.15.' + (inStoreApp() ? 'tgz' : 'tar.gz'), document.baseURI).href;
    const model = await Vosk.createModel(modelUrl);
    window._voskModel = model;
    window._voskStatus = 'ready';
    window._voskReady = true;
    try { localStorage.setItem('es_vosk_loaded', '1'); } catch(e) {}
    console.log('[Vosk] Modell geladen');
    return model;
  } catch(e) {
    console.warn('[Vosk] Fehler beim Laden:', e);
    window._voskStatus = 'failed';
    return null;
  }
};

// ════════════════════════════════════════════════
//  AUSSPRACHE-MODUS — private state
// ════════════════════════════════════════════════
let _micStream = null;
let _micActive = false; // true solange Mic-Stream oder Vosk-Stream aktiv
let _micTimeout = null;
let _vizAF = null;
let _vizSrc = null;      // MediaStreamAudioSourceNode — beim Stop disconnect() (Context bleibt persistent)
let _vizGain = null;     // Gain-Node des Visualizers — ebenfalls disconnecten, sonst leakt er pro Runde
let _vizStream = null;   // iOS-only: separater getUserMedia-Stream nur für Visualizer
let _analyser = null;
let _audioCtx = null;
let _voskRec = null;
let _voskMediaSource = null;
let _activeSR = null;    // aktive SpeechRecognition-Instanz — für abort() bei Cleanup

const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;

// Jede Aufnahme gehört zu einem Versuch. Endet er (neue Frage, neuer Versuch,
// Spiel verlassen), ignorieren alle späten Rückrufe ihr Ergebnis — sonst tauchen
// Selbstbewertung bzw. Wertung in der nächsten Frage oder im nächsten Spiel auf (T1/H2).
let _versuch = 0;
export function aufnahmeBeenden() {
  _versuch++;
  if (window._activeVoskTimeout) { clearTimeout(window._activeVoskTimeout); window._activeVoskTimeout = null; }
  if (_micTimeout) { clearTimeout(_micTimeout); _micTimeout = null; }
  if (_activePreviewCleanup) { try { _activePreviewCleanup(); } catch(e) {} _activePreviewCleanup = null; }
  if (_activeSR) { const sr = _activeSR; _activeSR = null; try { sr.abort(); } catch(e) {} }
  try { voskStop(); } catch(e) {}
}

function _isIOS() {
  const ua = navigator.userAgent || '';
  return /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

export async function ensureMicStream() {
  if (_isIOS()) return null; // iOS: SpeechRecognition verwaltet eigenes Mic — kein zweites getUserMedia
  if (_micStream && _micStream.active) return _micStream;
  try {
    _micStream = await navigator.mediaDevices.getUserMedia({
      audio: {echoCancellation:false, noiseSuppression:false, autoGainControl:false},
      video: false
    });
    _micActive = true;
    return _micStream;
  } catch(e) { return null; }
}

export function releaseMicStream() {
  console.log('[releaseMicStream] called — _micActive:', _micActive, 'SR:', !!_activeSR, 'stream:', !!_micStream);
  if (_activeSR) {
    try { _activeSR.abort(); } catch(e) {}
    _activeSR = null;
  }
  _micActive = false;
  if (_micStream) {
    try { _micStream.getTracks().forEach(t => t.stop()); } catch(e) {}
    _micStream = null;
  }
  _scheduleIosMusicResume();
}

// iOS: Nach Track-Stop ~300ms warten bis Audio-Session zurück auf Playback schaltet,
// dann Musik resumed. Abgebrochen wenn inzwischen ein neues Recording begonnen hat.
function _scheduleIosMusicResume() {
  if (!window._musicOn || !window._musicAudio) return;
  setTimeout(() => {
    if (_micActive) return;
    if (!window._musicOn) return;
    // call play() auch wenn nicht paused — signalisiert iOS Playback-Session zurück
    window._musicAudio.play().catch(() => {});
  }, 600);
}

// ════════════════════════════════════════════════
//  AUDIO-VISUALIZER
// ════════════════════════════════════════════════

// AudioContext synchron anlegen/aufwecken — muss während User-Gesture passieren.
// Danach kann startVisualizer() den bereits laufenden Context nutzen.
function _ensureAudioCtx() {
  if (_audioCtx && _audioCtx.state !== 'closed') {
    if (_audioCtx.state === 'suspended') _audioCtx.resume().catch(() => {});
    return;
  }
  try {
    _audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    _audioCtx.resume().catch(() => {});
  } catch(e) { _audioCtx = null; }
}

// ── Pegel (4.8, F-21) ──
// Die echte Lautstärke steuert die 9 Balken unter „Ich höre zu" und die zwei
// Ringe um den Mikrofon-Knopf — in harten Stufen im gemeinsamen 8-fps-Takt
// (125 ms), wie die übrigen UI-Animationen. Balken: dieselben 5 Höhen wie
// data-ui="bars" (4–24 px). Ringe: 4 Stufen aus Größe und Deckkraft von
// data-ui="ring"; solange keine Messung kommt, läuft der Ring-Takt wie bisher.
let _pegelZeit = 0;
function _zeigePegel(buf, t) {
  if (t - _pegelZeit < 125) return;
  _pegelZeit = t;
  const balken = document.querySelectorAll('#mic-balken > span');
  if (balken.length) {
    const je = Math.max(1, Math.floor(buf.length / 2 / balken.length));   // untere Hälfte = Sprache
    balken.forEach((b, i) => {
      let sum = 0;
      for (let k = 0; k < je; k++) sum += buf[i * je + k];
      const stufe = Math.min(4, Math.floor(sum / je / 255 * 5));
      const h = (4 + stufe * 5) + 'px';
      if (b.style.height !== h) b.style.height = h;
    });
  }
  let sum = 0;
  for (let i = 0; i < buf.length; i++) sum += buf[i];
  const lvl = sum / buf.length / 255;
  const stufe = lvl < 0.06 ? 0 : lvl < 0.14 ? 1 : lvl < 0.26 ? 2 : 3;
  document.querySelectorAll('#mic-btn .mic-ring').forEach((r, i) => {
    if (r.dataset.ui) r.removeAttribute('data-ui');
    r.style.transform = 'scale(' + (1 + Math.max(0, stufe - 1) * (i === 0 ? 9 : 7) / 100) + ')';
    r.style.opacity = String([0, 0.35, 0.6, 0.9][stufe]);
  });
}
// Messung vorbei: Balken flach, Ringe zurück in den Takt.
function _pegelRuhe() {
  document.querySelectorAll('#mic-balken > span').forEach((b) => { b.style.height = ''; });
  document.querySelectorAll('#mic-btn .mic-ring').forEach((r, i) => {
    r.style.transform = ''; r.style.opacity = '';
    r.dataset.a = i === 0 ? '9' : '7'; r.dataset.d = i === 0 ? '0' : '6'; r.dataset.ui = 'ring';
  });
}

// Grafik und Visualizer-Stream bereinigen — AudioContext und mic-Stream bleiben intakt.
function _clearVisualizerState() {
  if (_vizAF) { cancelAnimationFrame(_vizAF); _vizAF = null; }
  if (_analyser) { try { _analyser.disconnect(); } catch(e) {} _analyser = null; }
  if (_vizGain) { try { _vizGain.disconnect(); } catch(e) {} _vizGain = null; }
  if (_vizSrc) { try { _vizSrc.disconnect(); } catch(e) {} _vizSrc = null; }
  if (_vizStream) {
    try { _vizStream.getTracks().forEach(t => t.stop()); } catch(e) {}
    _vizStream = null;
  }
  _pegelRuhe();
}

export function startVisualizer(stream) {
  _clearVisualizerState();
  if (!stream) return;
  try {
    // _audioCtx wurde synchron in startRecording() angelegt und resumed.
    // Fallback: neu erstellen; bei 'suspended' aufwecken (iOS kann Context zwischen
    // der synchronen Anlage und dem async-Callback in suspended setzen).
    if (!_audioCtx || _audioCtx.state === 'closed') {
      _audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    }
    if (_audioCtx.state !== 'running') _audioCtx.resume().catch(() => {});
    _analyser = _audioCtx.createAnalyser();
    _analyser.fftSize = 256;
    _analyser.smoothingTimeConstant = 0.6;
    _vizSrc = _audioCtx.createMediaStreamSource(stream);
    _vizGain = _audioCtx.createGain();
    _vizGain.gain.value = 6.0;
    _vizSrc.connect(_vizGain);
    _vizGain.connect(_analyser);
    const buf = new Uint8Array(_analyser.frequencyBinCount);
    function draw(ts) {
      _vizAF = requestAnimationFrame(draw);
      _analyser.getByteFrequencyData(buf);
      _zeigePegel(buf, ts);
    }
    requestAnimationFrame(draw);
  } catch(e) {}
}

export function stopVisualizer() {
  _clearVisualizerState();
  // Context NICHT schließen, nur schlafen legen — close()+new pro Runde war die
  // Ursache des Kaltstarts (Visualizer/Audio erst nach paar Runden warm). resume()
  // eines lebenden Context ist um Größenordnungen schneller als ein neuer.
  if (_audioCtx && _audioCtx.state === 'running') { try { _audioCtx.suspend(); } catch(e) {} }
  releaseMicStream();
}

// Öffentlich: AudioContext + Mic schon beim Pronounce-Spielstart aufwecken (in der
// User-Geste vom Mode-Button), damit Visualizer und Erkennung ab Runde 1 warm sind.
export function warmAudio() {
  _ensureAudioCtx();
}

// iOS-only: Eine Mic-getUserMedia hebt die Audio-Session auf „PlayAndRecord" — die
// EINZIGE Web-Möglichkeit, dass Ton (TTS/SFX/Musik) auch bei aktivem Stumm-Schalter
// über den Lautsprecher kommt. Die Umschaltung gilt für die ganze Seiten-Session,
// daher Stream sofort wieder freigeben (kein Dauer-Mic-Symbol). Aufruf:
//  - Start-Button (startup.js): Ton ab Start in JEDEM Modus, auch lautlos.
//  - _launchGame Pronounce: zusätzlich, damit Permission/Session vor Runde 1 warm ist
//    (sonst blockiert der Permission-Dialog Runde 1 → Visualizer erst ab Runde 2).
// Der Permission-Prompt selbst ist auf iOS pro Session unvermeidbar.
export async function warmIosMic() {
  if (!_isIOS() || !navigator.mediaDevices) return;
  try {
    const s = await navigator.mediaDevices.getUserMedia({
      audio: {echoCancellation:false, noiseSuppression:false, autoGainControl:false},
      video: false
    });
    try { s.getTracks().forEach(t => t.stop()); } catch(e) {}
  } catch(e) {}
}

// ════════════════════════════════════════════════
//  VOSK — Offline-Spracherkennung
// ════════════════════════════════════════════════
// Zwei Erkennungen hören dieselbe Aufnahme: frei (beliebige Wörter) und — mit
// wortliste — gezielt (aussprache-pruefen.js). onGezielt bekommt je Abschnitt die Wörter
// mit Sicherheit. Am Ende eines Abschnitts kommt beides auch leer an.
export async function voskStart(onResult, onError, istVeraltet, wortliste, onGezielt) {
  try {
    if (!window._voskModel) {
      if (window._voskStatus !== 'loading' && window._voskStatus !== 'ready') {
        window._voskLoad();
      }
      const start = Date.now();
      while (!window._voskModel && Date.now() - start < 90000) {
        if (window._voskStatus === 'failed') throw new Error('Vosk-Lade-Fehler');
        await new Promise(r => setTimeout(r, 200));
      }
      if (!window._voskModel) throw new Error('Vosk timeout');
    }
    if (istVeraltet && istVeraltet()) return false;
    const stream = await navigator.mediaDevices.getUserMedia({
      video: false,
      audio: {echoCancellation:false, noiseSuppression:false, autoGainControl:false, channelCount:1, sampleRate:16000}
    });
    // Versuch inzwischen vorbei (Frage/Spiel verlassen): Mikrofon gleich wieder zu.
    if (istVeraltet && istVeraltet()) { try { stream.getTracks().forEach(t => t.stop()); } catch(e) {} return false; }
    _micActive = true;
    // Geteilter persistenter Context (resume() falls suspendiert) statt pro Aufnahme
    // ein neuer — der hängende/suspendierte Neu-Context war auf Android der Grund,
    // warum der Visualizer zappelte aber acceptWaveform keine Audio bekam.
    _ensureAudioCtx();
    const ctx = _audioCtx;
    if (!ctx) throw new Error('AudioContext nicht verfügbar');
    const rec = new window._voskModel.KaldiRecognizer(ctx.sampleRate);
    rec.setWords(true);
    rec.on('result', m => {
      console.log('[Vosk] result:', m);
      onResult((m && m.result && m.result.text) || '', true);
    });
    let gez = null;
    if (wortliste && onGezielt) {
      try {
        gez = new window._voskModel.KaldiRecognizer(ctx.sampleRate, JSON.stringify(wortliste));
        gez.setWords(true);
        gez.on('result', m => onGezielt((m && m.result && m.result.result) || []));
      } catch(e) { console.warn('[Vosk] gezielte Erkennung:', e); gez = null; }
    }
    rec.on('partialresult', m => {
      if (m && m.result && m.result.partial) {
        console.log('[Vosk] partial:', m.result.partial);
        onResult(m.result.partial, false);
      }
    });
    const src = ctx.createMediaStreamSource(stream);
    _voskRec = {rec, gez, ctx, src, stream, vizAF: null};
    try {
      {
        const vizAnalyser = ctx.createAnalyser();
        vizAnalyser.fftSize = 256;
        vizAnalyser.smoothingTimeConstant = 0.6;
        const vizGain = ctx.createGain();
        vizGain.gain.value = 6.0;
        src.connect(vizGain);
        vizGain.connect(vizAnalyser);
        // Refs merken, damit voskStop sie am persistenten Context trennt (sonst Leak).
        _voskRec.vizAnalyser = vizAnalyser;
        _voskRec.vizGain = vizGain;
        const buf = new Uint8Array(vizAnalyser.frequencyBinCount);
        function drawViz(t) {
          if (!_voskRec) return;
          _voskRec.vizAF = requestAnimationFrame(drawViz);
          vizAnalyser.getByteFrequencyData(buf);
          _zeigePegel(buf, t);
        }
        drawViz(0);
      }
    } catch(e) { console.warn('[Vosk] Visualizer-Fehler:', e); }
    const proc = ctx.createScriptProcessor(4096, 1, 1);
    proc.onaudioprocess = e => {
      try { rec.acceptWaveform(e.inputBuffer); if (gez) gez.acceptWaveform(e.inputBuffer); } catch(err) { console.error('[Vosk] acceptWaveform:', err); }
    };
    src.connect(proc);
    const sink = ctx.createGain();
    sink.gain.value = 0;
    proc.connect(sink);
    sink.connect(ctx.destination);
    _voskRec.proc = proc;
    _voskRec.sink = sink;
    console.log('[Vosk] Aufnahme läuft, sampleRate:', ctx.sampleRate);
    return true;
  } catch(e) {
    console.error('[Vosk] start error:', e);
    if (onError) onError(e);
    return false;
  }
}

// Zeit um oder getippt: nichts mehr aufnehmen, beide Erkennungen geben ihr Ergebnis ab.
function _voskAbschluss() {
  if (!_voskRec) return;
  try { _voskRec.proc.disconnect(); _voskRec.src.disconnect(_voskRec.proc); } catch(e) {}
  try { _voskRec.rec.retrieveFinalResult(); } catch(e) {}
  try { if (_voskRec.gez) _voskRec.gez.retrieveFinalResult(); } catch(e) {}
}

export function voskStop() {
  if (!_voskRec) return;
  if (_voskRec.vizAF) try { cancelAnimationFrame(_voskRec.vizAF); } catch(e) {}
  try { _voskRec.proc.disconnect(); } catch(e) {}
  try { _voskRec.sink.disconnect(); } catch(e) {}
  try { _voskRec.src.disconnect(); } catch(e) {}
  try { if (_voskRec.vizGain) _voskRec.vizGain.disconnect(); } catch(e) {}
  try { if (_voskRec.vizAnalyser) _voskRec.vizAnalyser.disconnect(); } catch(e) {}
  try { _voskRec.rec.remove(); } catch(e) {}
  try { if (_voskRec.gez) _voskRec.gez.remove(); } catch(e) {}
  try { if (_voskRec.stream) _voskRec.stream.getTracks().forEach(t => t.stop()); } catch(e) {}
  // Context bleibt persistent (geteilt) — nur schlafen legen, NICHT schließen.
  if (_audioCtx && _audioCtx.state === 'running') { try { _audioCtx.suspend(); } catch(e) {} }
  _voskRec = null;
  _micActive = false;
  _scheduleIosMusicResume();
  _pegelRuhe();
}

// ════════════════════════════════════════════════
//  PLATTFORM-DETECTION + AUFNAHME
// ════════════════════════════════════════════════
// Welche Spracherkennung: Vosk (offline) für ALLE Mobilgeräte inkl. iOS, Web-Speech
// nur noch für Desktop. iOS bewusst auf Vosk → funktioniert ohne Internet (vorher
// Apple-Online, offline tot). Web-Speech bleibt der Notnagel via window._webSpeechFailed.
export function _shouldUseVosk() {
  const ua = navigator.userAgent || '';
  const isIOS = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  // Große Android-Tablets melden sich in Chrome als Linux-Rechner: am Touchscreen erkennbar (25.12.2026).
  const istTablet = /Linux/.test(ua) && navigator.maxTouchPoints > 1;
  const isMobile = istTablet || /Mobi|Android|iPhone|iPad/i.test(ua);
  if (isIOS) return true;
  if (!isMobile) return false;
  return true;
}

export function startRecording() {
  console.log('[startRecording] call — answered:', window.answered, 'currentQ:', window.currentQ?.answer);
  aufnahmeBeenden();   // voriger Versuch endet, auch seine Timer
  const nr = _versuch;
  const veraltet = () => nr !== _versuch;
  try { stopVisualizer(); } catch(e) {}
  try { releaseMicStream(); } catch(e) {}
  document.getElementById('self-rate-wrap')?.remove();
  if (window.answered) { console.log('[startRecording] skip: answered'); return; }
  if (!window.currentQ) { console.log('[startRecording] skip: no currentQ'); return; }
  const btn = document.getElementById('mic-btn');
  const result = document.getElementById('pronounce-result');
  if (!result) return;

  // Vosk-Pfad: Readiness NICHT hier prüfen — startVoskRecognition zeigt bei noch
  // ladendem Modell den Warte-Status und startet automatisch, sobald bereit.
  // _shouldUseVosk() = true für alle Mobile inkl. iOS; nur Desktop → Web-Speech unten.
  if (_shouldUseVosk() || window._webSpeechFailed) {
    // AudioContext JETZT (in der Klick-Geste) anlegen+resumen. Auf iOS ist das Pflicht:
    // voskStart resumed erst NACH dem await getUserMedia → außerhalb der Geste, was iOS
    // ablehnt → suspendierter Context → keine Audio in acceptWaveform. Hier in-Geste fix.
    _ensureAudioCtx();
    console.log('[Recording] Vosk-Pfad (Status/Warten regelt startVoskRecognition)');
    startVoskRecognition(window.currentQ.answer, result, btn);
    return;
  }

  // AudioContext synchron anlegen während die User-Gesture noch aktiv ist.
  // Nur im Web-Speech-Pfad (Vosk hat eigenes AudioCtx-Management).
  _ensureAudioCtx();

  function resetBtn() {
    if (btn) { micZustand(btn, 'nochmal'); btn.disabled = false; btn.onclick = window.startRecording; }
  }
  function showFinalBtn(ok) {
    if (!btn) return;
    btn.disabled = true;
    btn.onclick = null;
    if (ok) {
      micZustand(btn, 'richtig');
    } else {
      micZustand(btn, 'falsch');
    }
  }
  function clearTG() {
    if (_micTimeout) { clearTimeout(_micTimeout); _micTimeout = null; }
    if (_micHint) { clearTimeout(_micHint); _micHint = null; }
  }
  let _micHint = null;
  let _lastAlts = [];   // Vorschläge des Browsers, bester zuerst
  // evaluateWithClaude zeigt bei falsch das zuletzt Genannte — der beste Vorschlag ans Ende.
  const werten = (alts, ziel) => window.evaluateWithClaude([...alts].reverse().join('|'), ziel);
  function setTG() {
    clearTG();
    _micTimeout = setTimeout(() => {
      if (veraltet()) return;
      if (!window.answered) {
        clearTG(); stopVisualizer();
        if (_lastAlts.length > 0) {
          aufnahmeBeenden();   // sonst wertet das Ende der Aufnahme noch einmal
          resetBtn();
          werten(_lastAlts, window.currentQ.answer);
        } else {
          try { releaseMicStream(); } catch(e) {}
          gehoert(result, 'Nichts erkannt', 'status');
          resetBtn();
          window._webSpeechFailed = true;
          console.log('[Recording] Web Speech: kein Resultat → bei nächstem Versuch Vosk');
          window.showSelfRateButtons();
        }
      }
    }, 5000);
  }

  if (!navigator.mediaDevices) {
    gehoert(result, 'Mikrofon nicht verfügbar. Bitte Chrome verwenden.', 'status');
    window.showSelfRateButtons('ohne-mikro');   // B-05: ohne Mikrofon trotzdem weiter
    return;
  }

  ensureMicStream().then(async stream => {
    if (veraltet()) return;
    if (!stream && !_isIOS()) {
      gehoert(result, 'Mikrofon-Zugriff verweigert. Bitte in den Browser-Einstellungen erlauben.', 'status');
      window.showSelfRateButtons('ohne-mikro');   // B-05
      return;
    }

    // iOS: SpeechRec verwaltet eigenen Mic-Track; wir brauchen einen zweiten nur für den Visualizer.
    // Awaiten VOR sr.start() damit iOS Permission bereits erteilt ist → kein Doppel-Prompt.
    if (_isIOS() && navigator.mediaDevices) {
      try {
        const s = await navigator.mediaDevices.getUserMedia({
          audio: {echoCancellation:false, noiseSuppression:false, autoGainControl:false},
          video: false
        });
        _vizStream = s;
        stream = s;
      } catch(e) {} // Visualizer ist optional, Erkennung läuft ohne
      if (veraltet()) return;
    }

    startVisualizer(stream);
    micZustand(btn, 'hoert');
    gehoert(result, '…', 'wort');

    if (SpeechRec) {
      const targetWord = window.currentQ.answer;
      const sr = new SpeechRec();
      sr.lang = 'en-US';
      sr.interimResults = true;
      sr.maxAlternatives = 8;
      sr.continuous = false;
      _activeSR = sr;

      btn.onclick = () => { clearTG(); stopVisualizer(); try { sr.stop(); } catch(e) {} };

      let _finished = false;
      sr.onresult = (e) => {
        if (_finished || veraltet()) return;
        const alts = [];
        for (let r = 0; r < e.results.length; r++) {
          for (let a = 0; a < e.results[r].length; a++) {
            const t = e.results[r][a].transcript.toLowerCase().trim().replace(/[.,!?;:"]/g, '');
            if (t && !alts.includes(t)) alts.push(t);
          }
        }
        _lastAlts = alts;
        const tLow = targetWord.toLowerCase().replace(/^to /, '').trim();
        const match = alts.some(a => a === tLow || a.split(' ').includes(tLow));
        if (match && e.results[e.results.length - 1].isFinal) {
          _finished = true;
          window._webSpeechFailed = false;
          clearTG(); stopVisualizer(); resetBtn();
          document.getElementById('self-rate-wrap')?.remove();
          werten(alts, targetWord);
        } else if (e.results[e.results.length - 1].isFinal) {
          _finished = true;
          clearTG(); stopVisualizer(); resetBtn();
          document.getElementById('self-rate-wrap')?.remove();
          werten(alts, targetWord);
        }
      };

      sr.onerror = (e) => {
        if (_activeSR === sr) _activeSR = null; // zuerst nullen, damit releaseMicStream kein abort() mehr macht
        if (veraltet()) return;   // Abbruch beim Verlassen ist kein Erkennungsfehler (H2)
        clearTG(); stopVisualizer(); resetBtn();
        if (e.error === 'not-allowed') {
          gehoert(result, 'Mikrofon-Zugriff verweigert. Bitte in den Browser-Einstellungen erlauben.', 'status');
          window.showSelfRateButtons('ohne-mikro');   // B-05
        } else if (e.error === 'network' || e.error === 'service-not-allowed') {
          window._webSpeechFailed = true;
          gehoert(result, 'Lade Offline-Spracherkennung … (beim ersten Mal ~40 MB Download, danach offline)', 'status');
          startVoskRecognition(targetWord, result, btn);
        } else if (e.error === 'no-speech') {
          window._webSpeechFailed = true;
          clearTG(); stopVisualizer(); resetBtn();
          gehoert(result, 'Nichts gehört', 'status');
          window.showSelfRateButtons();
        } else {
          window._webSpeechFailed = true;
          clearTG(); stopVisualizer(); resetBtn();
          gehoert(result, 'Nichts erkannt (' + e.error + ')', 'status');
          window.showSelfRateButtons();
        }
      };

      sr.onend = () => {
        if (_activeSR === sr) _activeSR = null;
        if (veraltet()) return;
        clearTG(); stopVisualizer(); // Immer cleanup — iOS hält Audio-Session sonst
        if (!window.answered) {
          if (_lastAlts.length > 0) {
            resetBtn();
            document.getElementById('self-rate-wrap')?.remove();
            werten(_lastAlts, targetWord);
          } else {
            resetBtn();
            gehoert(result, 'Nichts erkannt', 'status');
            window._webSpeechFailed = true;
            console.log('[Recording] Web Speech onend: kein Resultat → bei nächstem Versuch Vosk');
            window.showSelfRateButtons();
          }
        }
      };

      setTG();
      try { sr.start(); } catch(e) { console.error('[startRecording] sr.start error:', e); resetBtn(); stopVisualizer(); }
    } else {
      gehoert(result, 'Lade Offline-Spracherkennung … (beim ersten Mal ~40 MB Download, danach offline)', 'status');
      startVoskRecognition(window.currentQ.answer, result, btn);
    }
  });
}

export function startVoskRecognition(targetWord, resultEl, btn) {
  if (!targetWord) return;
  const nr = _versuch;
  // Vosk noch nicht bereit (Hintergrund-Load läuft)? Freundlich warten und automatisch
  // starten, sobald bereit — statt die App zu blockieren oder einfach fehlzuschlagen.
  if (!window._voskModel) {
    if (window._voskStatus !== 'loading' && window._voskStatus !== 'ready') {
      try { window._voskLoad && window._voskLoad(); } catch(e) {}
    }
    if (resultEl) {
      gehoert(resultEl, 'Spracherkennung lädt – einen Moment, dann sprechen …', 'status');
    }
    if (btn) { btn.disabled = true; micZustand(btn, 'laedt'); }
    // Generischer Mic-Visualizer SOFORT (modell-unabhängig) → es fühlt sich flüssig an
    // wie früher, statt dass bis zum Vollladen nichts passiert. AudioContext synchron
    // in der User-Geste anlegen; Übergabe an die echte Vosk-Erkennung sobald bereit.
    _ensureAudioCtx();
    let _previewActive = true;
    let _poll = null;
    // EIN Cleanup für ALLE Ausgänge: Poll stoppen + Mic/Visualizer/AudioContext abbauen
    // + Handle freigeben. Idempotent. Wird auch von _freeAudioRouteForTTS aufgerufen,
    // falls TTS spricht bevor der Preview von selbst endet → keine belegte Audio-Route.
    const _stopPreview = () => {
      _previewActive = false;
      if (_poll) { clearInterval(_poll); _poll = null; }
      try { stopVisualizer(); } catch(e) {} // schließt AudioContext + gibt Mic frei
      if (_activePreviewCleanup === _stopPreview) _activePreviewCleanup = null;
    };
    _activePreviewCleanup = _stopPreview;
    ensureMicStream().then(stream => { if (_previewActive && stream) { try { startVisualizer(stream); } catch(e) {} } });
    const _waitStart = Date.now();
    _poll = setInterval(() => {
      // Abbrechen, wenn Frage beantwortet oder Spiel-Screen verlassen wurde
      if (nr !== _versuch || window.answered || !document.body.classList.contains('in-game')) { _stopPreview(); return; }
      if (window._voskModel) {
        _stopPreview(); // Preview-Mic/Visualizer abbauen, bevor _beginVosk eigenen Mic öffnet
        if (btn) btn.disabled = false;
        _beginVosk(targetWord, resultEl, btn);
      } else if (window._voskStatus === 'failed' || Date.now() - _waitStart > 90000) {
        _stopPreview();
        if (btn) { btn.disabled = false; micZustand(btn, 'nochmal'); btn.onclick = window.startRecording; }
        if (resultEl) gehoert(resultEl, 'Spracherkennung nicht verfügbar', 'status');
        try { window.showSelfRateButtons && window.showSelfRateButtons(); } catch(e) {}
      }
    }, 300);
    return;
  }
  _beginVosk(targetWord, resultEl, btn);
}

// Höchstens so lange zuhören, ab dem Moment, in dem das Mikrofon wirklich offen ist.
const ZUHOEREN_MS = 6000;

function _beginVosk(targetWord, resultEl, btn) {
  const nr = _versuch;
  const veraltet = () => nr !== _versuch;
  const q = window.currentQ || {};
  const ziele = zielFormen([targetWord, ...(q.auch || [])].join('/'), q.gleich);
  const falsch = q.falsch || [];
  const liste = pruefliste(ziele, falsch, (window.VOCAB || []).map((v) => v.en));
  let frei = [], gezielt = [];                       // gehört seit Beginn bzw. seit dem letzten Geräusch
  let freiEnde = false, gezieltEnde = false;         // Abschnitt zu Ende (kurze Stille)
  let schluss = false, fertig = false, warte = null;
  window._activeVoskTimeout = null;
  const zeit = (ms, fn) => { clearTimeout(window._activeVoskTimeout); window._activeVoskTimeout = setTimeout(fn, ms); };

  function beenden() {
    fertig = true;
    clearTimeout(warte);
    clearTimeout(window._activeVoskTimeout); window._activeVoskTimeout = null;
    voskStop();
    if (btn) { btn.disabled = false; micZustand(btn, 'nochmal'); btn.onclick = window.startRecording; }
  }
  function werten() {
    if (fertig || veraltet() || window.answered) return;
    const geraeusch = !urteil({ frei, gezielt, ziele, falsch }).ok && nurGeraeusch(frei, gezielt);
    if (geraeusch && !schluss) {
      // Nur Atmen oder Rascheln: kein Versuch, weiter zuhören.
      frei = []; gezielt = []; freiEnde = gezieltEnde = false;
      clearTimeout(warte); warte = null;
      return;
    }
    beenden();
    if (geraeusch) {
      gehoert(resultEl, 'Nichts erkannt', 'status');
      window.showSelfRateButtons();
    } else {
      document.getElementById('self-rate-wrap')?.remove();
      window.evaluateWithClaude(frei.join('|'), targetWord, gezielt);
    }
  }
  // Beide Erkennungen enden fast gleichzeitig; auf die zweite wird kurz gewartet.
  function ende() {
    if (freiEnde && gezieltEnde) werten();
    else if (!warte) warte = setTimeout(werten, 700);
  }
  function abschliessen() {
    if (fertig || schluss || veraltet()) return;
    schluss = true; freiEnde = gezieltEnde = false;
    clearTimeout(warte); warte = setTimeout(werten, 2000);   // langsame Handys rechnen noch nach
    _voskAbschluss();
  }

  try { releaseMicStream(); } catch(e) {}
  try { stopVisualizer(); } catch(e) {}
  try { if (window.speechSynthesis) window.speechSynthesis.cancel(); } catch(e) {}   // das Mikrofon soll das Kind hören, nicht die App
  gehoert(resultEl, '…', 'wort');
  // Erst „Ich höre zu“, wenn das Mikrofon offen ist: auf dem iPhone dauert das bis zu
  // einer Sekunde, vorher fehlte der Anfang des Worts.
  if (btn) {
    micZustand(btn, 'laedt');
    btn.disabled = true;
    btn.style.opacity = '';
    btn.style.cursor = '';
  }
  zeit(20000, () => { if (!fertig && !veraltet()) { schluss = true; werten(); } });   // Mikrofon ging nie auf
  voskStart((text, isFinal) => {
    if (fertig || veraltet() || window.answered) return;
    const clean = text.toLowerCase().trim().replace(/[.,!?;:"]/g, '');
    if (clean) { frei = frei.filter((t) => t !== clean); frei.push(clean); }
    // Sofort fertig, sobald die Antwort da ist. Nicht bei Verbformen: dort muss die
    // gezielte Erkennung sing und sang auseinanderhalten.
    if (clean && !falsch.length && sofortRichtig(clean, ziele)) { werten(); return; }
    if (isFinal) { freiEnde = true; if (clean || gezieltEnde || schluss) ende(); }
  }, (err) => {
    if (veraltet()) return;
    beenden();
    gehoert(resultEl, 'Offline-Erkennung fehlgeschlagen', 'status');
    window.showSelfRateButtons();
  }, veraltet, liste, (woerter) => {
    if (fertig || veraltet() || window.answered) return;
    if (woerter.length) gezielt.push(woerter);
    gezieltEnde = true;
    if (woerter.length || freiEnde || schluss) ende();
  }).then((laeuft) => {
    if (!laeuft || fertig || veraltet()) return;
    if (btn) { micZustand(btn, 'hoert'); btn.disabled = false; btn.onclick = abschliessen; }
    zeit(ZUHOEREN_MS, abschliessen);
  });
}
