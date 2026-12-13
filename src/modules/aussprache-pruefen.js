// src/modules/aussprache-pruefen.js
// Aussprache: Was wurde gesprochen, zählt es, und was steht im Kasten „Gehört“?
// (13.12.2026, Meldung der Tochter: „Richtig!“, aber daneben steht ein falsches Wort.)
//
// Vorher riet die Offline-Erkennung frei unter 150.000 Wörtern. Bei einem einzelnen
// Wort ohne Satz daneben liegt sie oft knapp daneben („sea“ → see, „book“ → ein
// Schimpfwort), gewertet wurde über einen groben Lautschlüssel (alle Vokale gleich),
// angezeigt das zuletzt Geratene. Jetzt hört eine zweite, gezielte Erkennung mit einer
// kurzen Wortliste zu: das gesuchte Wort, die ähnlichsten anderen und ein Platzhalter
// für alles Übrige ([unk]). Gemessen mit 1164 Aufnahmen (13.12.2026, Computerstimmen).
//
// Reine Funktionen ohne DOM, damit sie sich in Node prüfen lassen.

import { IRREGULAR_VERBS } from './irregular-verbs.js';

// Ab dieser Sicherheit gilt ein Wort aus der gezielten Erkennung als gesprochen.
export const SICHER = 0.5;

// ── So wird ein Eintrag gesprochen ──
const ZIFFERN = { 0: 'zero', 1: 'one', 2: 'two', 3: 'three', 4: 'four', 5: 'five', 6: 'six', 7: 'seven', 8: 'eight', 9: 'nine', 10: 'ten', 11: 'eleven', 12: 'twelve' };
const KURZ = { sb: 'somebody', sth: 'something', smb: 'somebody', smth: 'something', mr: 'mister', mrs: 'missus', st: 'saint' };
// Im Wörterbuch der Offline-Erkennung fehlt das Wort — so klingt es für sie.
const UMSCHRIFT = { selfie: 'self he' };

/** Für die Vorlesestimme: Klammern weg, „burnt/burned“ als zwei Wörter, sb → somebody. */
export function vorleseText(s) {
  return String(s || '').replace(/\([^)]*\)/g, ' ').replace(/\s*\/\s*/g, ', ')
    .replace(/\b(sb|sth|smb|smth)\b\.?/gi, (m) => KURZ[m.toLowerCase().replace('.', '')])
    .replace(/…|\.{3}/g, ' ').replace(/\s+/g, ' ').trim();
}

/** Nur gesprochene Wörter, klein: „to look good on sb“ → „look good on somebody“. */
export function sprechForm(s) {
  return String(s || '').toLowerCase().replace(/\([^)]*\)/g, ' ').replace(/[’‘´`]/g, "'")
    .replace(/\byou re\b/g, "you're").replace(/&/g, ' and ')
    .replace(/[^a-z0-9']+/g, ' ').trim().split(' ')
    .map((w) => ZIFFERN[w] || KURZ[w] || w.replace(/^'+|'+$/g, '')).filter(Boolean).join(' ')
    .replace(/^to (?=\S)/, '');
}

// ── Gleich klingende Wörter ──
// Dürfen nie als Gegenprobe in die Wortliste, und frei gehört zählen sie mit.
const GLEICH = `are our hour|eye i|ant aunt|ate eight|be bee|buy by bye|been bin bean|blew blue|bread bred|sea see
desert dessert|for four fore|fir for fur|flour flower|knew new|hear here|hi high|know no|lead led|leaped leapt|meat meet
one won|pair pear pare|peace piece|read red reed|right write|road rode rowed|ring wring|role roll|rung wrung|sail sale
shone shown|sew so sow|sewed sowed|sewn sown|some sum|son sun|to too two|their there they're|threw through|war wore
wear where|wood would|made maid|sent cent scent|caught court|saw sore|seen scene|rose rows|thrown throne|flew flu
heard herd|grown groan|taught taut|sought sort|steal steel|bear bare|break brake|nose knows|tea te|knee ne|egg eg
pen penn|dog doug|night knight|week weak|hole whole|male mail|tail tale|mum mom|grey gray|queue q cue|ball bawl|hair hare
horse hoarse|deer dear|wait weight|waist waste|plane plain|rain reign|key quay|owl al|shoe shoo|sock sox|board bored
father farther|stair stare|flour flower|cell sell|cheque check|tour tore|colour color|favourite favorite|theatre theater`
  .split(/[|\n]/).map((z) => z.trim().split(' '));
export function klingtGleich(a, b) {
  return a === b || GLEICH.some((g) => g.includes(a) && g.includes(b));
}

// ── Wortliste für die gezielte Erkennung ──
// Alltagswörter, lautlich breit gestreut: an ihnen muss sich das Ziel messen.
const ALLTAG = `the a and you yes no what that this there can will time people about like just know good day way thing here
little big old new long get make take come look want ask work seem feel`.split(/\s+/);
// Daraus kommen die ähnlichsten Wörter als Gegenprobe (dazu Verbformen und das Deck).
const VORRAT = `try leave call hand part child woman place case point company number cat mouse horse cow pig bird fish rabbit
duck hen goat sheep lion tiger monkey snake frog bee ant fly spider wolf fox mole whale shark dog bear red blue green yellow
black white orange pink purple brown grey gold silver one two three four five six seven eight nine ten eleven twelve twenty
hundred thousand first second third bed bread book house tree school friend water apple window door table chair desk lamp
room kitchen bath floor wall roof garden street road town city shop park church farm bridge river lake sea beach sand hill
mountain wood forest field sky sun moon star rain snow wind storm cloud fire ice stone world ship chip cheap sheet seat shut
share shoe show shore sure short shirt skirt dress coat hat cap jacket shoes socks trousers glove scarf belt ring bag back
pack box ball bat bad but bus bin bit bite boat bone boot bought boy bug bun burn buy head hair ear nose mouth tooth teeth
face arm leg foot feet finger thumb heart neck knee toe skin mother father brother sister baby family uncle son daughter man
men king queen girl kid guy boss milk tea coffee juice egg cheese butter meat ham cake sugar salt soup rice potato tomato
banana pear plum cherry lemon grape nut bean pea carrot onion honey jam thin thick think thank then than them they their
these those through throw tin tan tap tip top tube tune turn wine vine fine line mine pine win wing wish wash watch wet west
vest best rest test text next nest pen pan pin pot put pull push pet pat path past paste page paint pair paper pass pay peace
peel pick pie piece hot hit hide high him his her hear hole home hope hop horn hose hour how hug huge hunt hurt cup cut cold
could cool cook corn corner cost count cover cross crown cry car card care carry cart cave fan fat fast far fall fair fight
fill film find fit fix flag flat flower food fool for form fork free fresh from front fruit full fun fur game gate gave gift
give glass glad go goal grass great group grow guess gun job join joke jump jail jeans keep key kick kill kind kiss kite
knife knock land large last late laugh lay lazy lead leaf learn left less let letter lie life light list listen live lock
loud love low luck lunch mad mail main map mark market mask mat match maybe meal mean meet mess middle mind miss mix money
month more morning most move much mud music must my name near neat need never news nice night noise north not note now of off
often oil on only open or other out over own quick quiet quite race radio ran read ready real rich ride right rock rope rose
round row rude rule run sad safe same sandwich save say see seed sell send set sick side sign sing sink sit size sleep slow
small smell smile smoke so soap soft song soon sorry sound south space speak spell spend spoon sport spring stamp stand start
station stay step still stop story strong student study such suit summer sweet swim tail talk tall taxi teach teacher team
tell tennis tent thief tidy tie tired today together tonight too tour toy train travel trip truck true trust twin ugly under
up us use very visit voice wait wake walk war warm we wear weather wheel when which who why wide wild winter with word wrong
year young your zebra zoo`.split(/\s+/);
const VERBFORMEN = IRREGULAR_VERBS.flatMap((v) => [v.en, ...v.past.split('/'), ...v.pp.split('/')]).map((s) => s.trim().toLowerCase());

// Grober Lautschlüssel nur für die AUSWAHL ähnlicher Wörter (nicht für die Wertung):
// Konsonanten nach Klang, Vokale bleiben unterscheidbar.
// Geschrieben anders als gesprochen — dafür steht die Klangschreibung.
const KLANG = { said: 'sed', friend: 'frend', bread: 'bred', head: 'hed', heard: 'herd', meant: 'ment', dreamt: 'dremt', leapt: 'lept',
  dealt: 'delt', built: 'bilt', build: 'bild', two: 'too', one: 'wun', been: 'bin', people: 'peepel', does: 'duz', come: 'kum', love: 'luv',
  fought: 'fot', bought: 'bot', brought: 'brot', thought: 'thot', caught: 'kot', taught: 'tot', sought: 'sot', daughter: 'doter',
  laugh: 'laff', enough: 'enuff', rough: 'ruff', eye: 'i', shoe: 'shoo', done: 'dun', gone: 'gon', give: 'giv', have: 'hav', was: 'woz', what: 'wot' };
export function lautSchluessel(w) {
  return (KLANG[w] || w).replace(/[^a-z]/g, '').replace(/tch/g, 'C').replace(/ch/g, 'C').replace(/sh|ti(?=on)/g, 'S').replace(/th/g, 'T')
    .replace(/ph/g, 'f').replace(/ck/g, 'k').replace(/^kn/, 'n').replace(/^wr/, 'r').replace(/wh/g, 'w').replace(/ght/g, 't')
    .replace(/qu/g, 'kw').replace(/x/g, 'ks').replace(/c(?=[eiy])/g, 's').replace(/c/g, 'k').replace(/dge|j/g, 'J').replace(/z/g, 's')
    .replace(/([aeiou])([^aeiouwy])e$/, '$1$1$2').replace(/ee|ea|ie|ey$/g, 'I').replace(/oo|ew|ue$|ui/g, 'U').replace(/ou|ow/g, 'O')
    .replace(/ai|ay|ei/g, 'A').replace(/y$/, 'I').replace(/([^aeiouAIUO])\1/g, '$1');
}
function _abstand(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  }
  return d[a.length][b.length];
}
const _schluessel = new Map();
const _laut = (w) => { if (!_schluessel.has(w)) _schluessel.set(w, lautSchluessel(w)); return _schluessel.get(w); };
function _aehnlich(a, b) {
  const x = _laut(a), y = _laut(b);
  return _abstand(x, y) / Math.max(2, x.length, y.length);
}

/** Die n ähnlichsten Wörter zu den Zielwörtern, ohne gleich klingende. */
export function gegenprobe(woerter, n, extra = []) {
  const vorrat = new Set([...VORRAT, ...VERBFORMEN, ...extra.map(sprechForm).filter((w) => w && !w.includes(' '))]);
  const liste = [];
  for (const w of vorrat) {
    if (woerter.some((z) => klingtGleich(z, w))) continue;
    liste.push([w, Math.min(...woerter.map((z) => _aehnlich(z, w)))]);
  }
  return liste.sort((a, b) => a[1] - b[1]).slice(0, n).map((x) => x[0]);
}

// Was ein deutsches Ohr gleichsetzt: Auslautverhärtung (bed/bet), a/e (bad/bed), w/v
// (wine/vine), th als s, t oder d. Solche Wörter sind keine Gegenprobe — der Akzent
// soll nicht als Fehler zählen. Bei Verbformen gelten die anderen Formen trotzdem (falsch).
function _akzent(w, th) {
  return _laut(w).replace(/T/g, th).replace(/w/g, 'v').replace(/(^|[^aeiouAIUO])a(?=[^aeiouAIUO])/g, '$1e')
    .replace(/b$/, 'p').replace(/d$/, 't').replace(/g$/, 'k').replace(/v$/, 'f');
}
export function akzentGleich(a, b) {
  return klingtGleich(a, b) || ['s', 't', 'd'].some((th) => _akzent(a, th) === _akzent(b, th));
}
// Nur der Vokal klingt anders (fought/fat, meet/mitt): bei einem einzelnen Wort hört die
// Erkennung das bei Kindern und mit Akzent zu unsicher, um es als Fehler zu werten. Nötig
// sind mindestens zwei Mitlaute, sonst wäre „see“ auch „say“ und „so“; sie müssen genau
// stimmen (duck ist nicht dog).
const _geruest = (w) => _laut(w).replace(/[aeiouAIUO]+/g, 'a');
export function vokalGleich(a, b) {
  const g = _geruest(a);
  return g === _geruest(b) && g.replace(/a/g, '').length >= 2;
}

// ── Ziele einer Frage ──
// antwort: „go/walk“ = zwei Möglichkeiten; gleich (Verbformen): { was: ['were'] }.
export function zielFormen(antwort, gleich = {}) {
  const out = [];
  for (const teil of String(antwort || '').split('/').map((x) => x.trim()).filter(Boolean)) {
    const form = sprechForm(teil);
    if (!form) continue;
    const reihen = form.split(' ').reduce((bisher, w) =>
      bisher.flatMap((r) => [w, ...(gleich[w] || [])].map((x) => [...r, x])), [[]]);
    for (const r of reihen.slice(0, 8)) out.push({ text: teil, woerter: r });
  }
  return out;
}

/** Wortliste für den KaldiRecognizer. falsch: andere Formen desselben Verbs (müssen hinein). */
export function pruefliste(ziele, falsch = [], deckWoerter = []) {
  const zw = [...new Set(ziele.flatMap((z) => z.woerter))];
  const phrasen = ziele.map((z) => z.woerter.map((w) => UMSCHRIFT[w] || w).join(' '));
  const taugt = (w) => !zw.some((z) => akzentGleich(z, w));
  const koeder = [...falsch.filter((w) => !zw.some((z) => klingtGleich(z, w))),
    ...ALLTAG.filter(taugt), ...gegenprobe(zw, 28, deckWoerter).filter(taugt).slice(0, 20)];
  return [...new Set([...phrasen, ...(zw.length > 1 ? zw : []), ...(taugt('to') ? ['to'] : []), ...koeder, '[unk]'])];
}

// Kommen die Zielwörter der Reihe nach vor? Kleine Wörter dürfen in einem mehrteiligen
// Ausdruck fehlen („bar of chocolate“) — in, on, at … nicht, sonst wäre „get on“ = „get“.
// Platzhalter ebenso: „to look good on sb“ sagt kaum jemand mit „somebody“.
const KLEIN = new Set(['a', 'an', 'the', 'to', 'of', 'and', 'somebody', 'something']);
function _inReihe(gehoert, ziel) {
  const pflicht = ziel.length > 1 ? ziel.filter((w) => !KLEIN.has(w)) : ziel;
  const soll = pflicht.length ? pflicht : ziel;
  let i = 0;
  for (const w of gehoert) if (i < soll.length && klingtGleich(w, soll[i])) i++;
  return i === soll.length;
}
// Frei gehörter Text gegen ein Ziel: Wörter der Reihe nach, zusammengeschrieben
// („nick name“) oder nur durch den Akzent verschieden.
function _freiPasst(text, ziel) {
  const w = sprechForm(text).split(' ').filter(Boolean);
  if (!w.length) return false;
  if (_inReihe(w, ziel)) return true;
  const a = w.join(''), z = ziel.join('');
  if (a === z) return true;
  return ziel.length === 1 ? w.length === 1 && akzentGleich(w[0], z) : _abstand(a, z) / z.length <= 0.18;
}

/** Steht die Antwort schon im Zwischenstand der freien Erkennung? Dann muss niemand warten. */
export function sofortRichtig(text, ziele) {
  const w = sprechForm(text).split(' ');
  return ziele.some((z) => w.some((_, i) => z.woerter.every((x, k) => w[i + k] && klingtGleich(w[i + k], x))));
}

// Hält die Erkennung für Wörter, obwohl nur geatmet oder geraschelt wurde.
const GERAEUSCH = new Set(['the', 'a', 'huh', 'uh', 'um', 'oh', 'ah', 'hm', 'hmm', 'mm', 'i', 'and', 'ha']);
/** Nur Geräusch statt Sprache? Dann weiter zuhören statt werten. */
export function nurGeraeusch(frei, gezielt) {
  const sicher = gezielt.flat().some((x) => x.word !== '[unk]' && !GERAEUSCH.has(x.word) && x.conf >= SICHER);
  return !sicher && frei.every((t) => sprechForm(t).split(' ').every((w) => !w || GERAEUSCH.has(w)));
}

// Steht nie im Kasten „Gehört“ — die Erkennung rät manchmal ein Schimpfwort, obwohl das
// Kind „book“ oder „six“ gesagt hat.
const ANSTOESSIG = /^(fuck\w*|motherfuck\w*|shit\w*|bullshit|bitch\w*|ass|asses|asshole\w*|dick\w*|cock|cocks|cunt\w*|sex|sexy|sexual\w*|porn\w*|whore\w*|slut\w*|nigg\w*|fag\w*|piss\w*|bastard\w*|penis|vagina|tits?|boobs?|cum|rape\w*|damn\w*|hooker\w*|crap|cocaine|heroin|nazi\w*|hitler)$/;
export function vorzeigbar(text) {
  return String(text || '').split(/\s+/).filter((w) => w && w !== '[unk]' && !ANSTOESSIG.test(w.toLowerCase())).join(' ');
}

/**
 * Wertung. frei: Texte der freien Erkennung (zuletzt gehörter am Ende), gezielt: je
 * Abschnitt [{ word, conf }]. deck: die Vokabeln der Runde. Ergebnis { ok, wort }: wort
 * steht im Kasten „Gehört“ — bei richtig die Antwort, wie sie geschrieben wird, sonst das
 * Gehörte ('' = nichts Brauchbares).
 */
export function urteil({ frei = [], gezielt = [], ziele, falsch = [], deck = [] }) {
  const sicher = gezielt.map((r) => r.filter((x) => x.word !== '[unk]' && x.conf >= SICHER).map((x) => x.word));
  const zurueck = (w) => Object.entries(UMSCHRIFT).reduce((t, [wort, klang]) => t.replace(klang, wort), w.join(' ')).split(' ');
  for (const z of ziele) if (sicher.some((r) => _inReihe(zurueck(r), z.woerter))) return { ok: true, wort: z.text };
  // Andere Form desselben Verbs gehört (sing für sang): falsch, egal was die freie Erkennung schreibt.
  const gemeint = sicher.flat().filter((w) => !KLEIN.has(w));
  const andereForm = gemeint.find((w) => falsch.includes(w));
  if (!andereForm) {
    for (const z of ziele) {
      const t = frei.find((f) => _freiPasst(f, z.woerter)
        && !(falsch.length && sprechForm(f).split(' ').some((w) => falsch.includes(w) && !z.woerter.includes(w))));
      if (t !== undefined) return { ok: true, wort: z.text };
    }
    // Im Zweifel für das Kind — außer das Gehörte ist selbst eine Vokabel dieser Runde.
    const einzeln = [sprechForm(frei[frei.length - 1]), ...sicher.map((r) => r.join(' '))].filter((w) => w && !w.includes(' '));
    for (const z of ziele) {
      if (z.woerter.length === 1 && einzeln.some((w) => !falsch.includes(w) && !deck.includes(w) && vokalGleich(w, z.woerter[0]))) return { ok: true, wort: z.text };
    }
  }
  const letzter = [...frei].reverse().map(vorzeigbar).find(Boolean) || '';
  return { ok: false, wort: andereForm || vorzeigbar(gemeint.join(' ')) || letzter };
}

/** Text für die Vorlesestimme zu einer Frage (game.js): bei „read“ als Vergangenheit „red“. */
export function vorleseWort(q) {
  const w = (q && (q.speak || q.answer)) || '';
  if (w === 'read read read') return 'read, red, red';
  return /_(past|pp)_/.test(q?.statKey || '') ? vorleseForm(w) : w;
}
/** Verbform (Simple Past, Past Participle) für die Stimme: „read“ klingt dort wie „red“. */
export const vorleseForm = (w) => (w === 'read' ? 'red' : w);
