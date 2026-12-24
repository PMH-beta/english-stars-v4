// Probe der iPhone-App im Simulator, läuft auf dem Mac bei GitHub (.github/workflows/ios.yml).
//   node ios-probe.mjs vorbereiten            setzt ios-seite.js in die gebaute Seite
//   node ios-probe.mjs testen <App.app> <Gerät> <Ordner>
// Ablauf: Die App startet mit dem Stand aus dem Paket, auf dem Server hier liegt ein neuerer. Sie muss ihn
// selbst holen, danach der Rundgang mit Fotos, dann ein Neustart und zuletzt ein kaputter Stand.
import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import { readFileSync, writeFileSync, appendFileSync, mkdirSync, existsSync, copyFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pruefsumme, version } from '../stand.mjs';
const HIER = dirname(fileURLToPath(import.meta.url)), SEITE = join(HIER, '../ios/App/App/public'), WWW = join(HIER, '../www');
const [was, app, geraet, ordner] = process.argv.slice(2);

if (was === 'vorbereiten') {
  const p = join(SEITE, 'index.html'), s = readFileSync(p, 'utf8'), a = '<script type="module" src="src/main.js"></script>';
  if (!s.includes(a)) throw new Error('index.html: Stelle nicht gefunden');
  writeFileSync(p, s.replace(a, '<script src="ios-seite.js"></script>\n' + a));
  copyFileSync(join(HIER, 'ios-seite.js'), join(SEITE, 'ios-seite.js'));
  process.exit(0);
}

mkdirSync(ordner, { recursive: true });
let fehler = 0; const anfang = Date.now();
const sag = (z) => { z = String(Math.round((Date.now() - anfang) / 1000)).padStart(4) + ' s ' + z; appendFileSync(join(ordner, 'bericht.txt'), z + '\n'); console.log(z); };
const ok = (t, b, w = '') => { if (!b) fehler++; sag(`  ${b ? 'ok    ' : 'FEHLER'} ${t}${w !== '' ? ' · ' + w : ''}`); };
const warte = (ms) => new Promise((r) => setTimeout(r, ms));
// Nie synchron: Der Server hier muss antworten, während simctl arbeitet.
const simctl = (...a) => new Promise((ja, nein) => execFile('xcrun', ['simctl', ...a], { encoding: 'utf8', timeout: 180000, env: { ...process.env, SIMCTL_CHILD_VONDU_WEB: 'http://localhost:5199/web/' } }, (e, aus, err) => (e ? nein(new Error(a[0] + ': ' + (err || e.message))) : ja(aus + err))));
const foto = (name) => simctl('io', geraet, 'screenshot', join(ordner, name + '.png')).catch((e) => sag('  (kein Foto ' + name + ')'));

// ── Neuere Stände, die der Server anbietet ──
const paket = JSON.parse(readFileSync(join(WWW, 'app/stand.json'), 'utf8')), config = readFileSync(join(WWW, 'src/modules/config.js'), 'utf8');
let neu = {}, liste = '';
function anbieten(v, dateien = {}) {
  neu = { 'src/modules/config.js': Buffer.from(config.replace(version(config), v)), ...dateien };
  liste = JSON.stringify({ version: v, huelle: 1, dateien: { ...paket.dateien, ...Object.fromEntries(Object.entries(neu).map(([p, b]) => [p, pruefsumme(b)])) } });
}

// ── Server für App und Seite ──
const starts = [], geholt = []; let fertig = false, aufgabe = '';
createServer((req, res) => {
  const u = new URL(req.url, 'http://x'), p = decodeURIComponent(u.pathname), ende = (code, inhalt = '', typ = 'text/plain') => { res.writeHead(code, { 'access-control-allow-origin': '*', 'content-type': typ }); res.end(inhalt); };
  if (p === '/web/app/stand.json') return ende(200, liste, 'application/json');
  if (p.startsWith('/web/')) { const d = p.slice(5); geholt.push(d); return neu[d] ? ende(200, neu[d]) : existsSync(join(WWW, d)) ? ende(200, readFileSync(join(WWW, d))) : ende(404); }
  if (p === '/hallo') return ende(200, '<meta name=viewport content="width=device-width"><h1>Browser in der App</h1>', 'text/html');
  if (p === '/adresse') { simctl('openurl', geraet, 'de.vondu.app://anmeldung?error=access_denied').then((t) => ende(200, 'ok ' + t), (e) => ende(200, e.message)); return; }
  if (p === '/foto') return void foto(u.searchParams.get('name')).then(() => ende(200));
  if (p === '/melden') {
    let s = ''; req.on('data', (d) => (s += d)); req.on('end', () => {
      const { art, was } = JSON.parse(s);
      if (art === 'start') { starts.push(was); sag('Start: ' + JSON.stringify(was)); ende(200, JSON.stringify({ aufgabe: aufgabe && was.version === 'v9.9.8' ? aufgabe : '' }), 'application/json'); if (aufgabe && was.version === 'v9.9.8') aufgabe = ''; return; }
      if (art === 'fertig') fertig = true; else if (art === 'ok' || art === 'FEHLER') { if (art === 'FEHLER') fehler++; sag(`  ${art === 'ok' ? 'ok    ' : 'FEHLER'} ${was}`); } else sag(`  (${art}) ${was}`);
      ende(200, '{}', 'application/json');
    });
    return;
  }
  ende(404);
}).listen(5199, '127.0.0.1');
const bis = async (f, ms) => { const t = Date.now(); while (!f() && Date.now() - t < ms) await warte(200); return !!f(); };
const starten = () => simctl('launch', '--terminate-running-process', `--stdout=${join(ordner, 'app.txt')}`, `--stderr=${join(ordner, 'app-fehler.txt')}`, geraet, 'de.vondu.app');
const letzte = () => starts.at(-1)?.version;

try {
  const alt = paket.version;
  await simctl('install', geraet, app);
  for (const r of ['microphone', 'camera']) await simctl('privacy', geraet, 'grant', r, 'de.vondu.app');
  anbieten('v9.9.8'); aufgabe = 'rundgang';
  await starten(); for (let i = 1; i <= 6 && !starts.length; i++) await foto('startbild-' + i);
  await bis(() => starts.length, 120000); ok('App startet mit dem Stand aus dem Paket', starts[0]?.version === alt, starts[0]?.version);
  const schnell = await bis(() => letzte() === 'v9.9.8', 25000); ok('holt den neueren Stand selbst', geholt.includes('src/modules/config.js'), geholt.join());
  if (!schnell) sag('  (Ladescreen war vorher weg: gilt beim nächsten Start)');
  for (let i = 0; i < 4 && letzte() !== 'v9.9.8'; i++) { await starten(); await bis(() => letzte() === 'v9.9.8', 60000); }
  ok('läuft mit dem neuen Stand', letzte() === 'v9.9.8', letzte()); ok('nur Geändertes geladen', geholt.length === 1, geholt.length + ' Dateien');
  ok('Rundgang fertig', await bis(() => fertig, 420000));
  const n = starts.length; await starten(); await bis(() => starts.length > n, 90000); ok('nach dem Neustart weiter der neue Stand', letzte() === 'v9.9.8', letzte()); await warte(4000);
  anbieten('v9.9.9', { 'src/main.js': Buffer.from('das ist kaputt (') });
  await starten(); await bis(() => geholt.filter((d) => d === 'src/main.js').length, 30000); if (!(await bis(() => letzte() === 'v9.9.9', 12000))) { await starten(); await bis(() => letzte() === 'v9.9.9', 30000); }
  ok('kaputter Stand wird probiert', letzte() === 'v9.9.9', letzte()); const m = starts.length;
  await bis(() => starts.length > m, 60000); ok('geht von selbst zum vorigen zurück', letzte() === 'v9.9.8', letzte());
  await starten(); await warte(9000); ok('kaputter Stand kommt nicht wieder', letzte() === 'v9.9.8', letzte());
} catch (e) { ok('ABBRUCH', false, String(e.stderr || e.stack || e).slice(0, 600)); }
sag(`${fehler} Fehler`);
process.exit(0);
