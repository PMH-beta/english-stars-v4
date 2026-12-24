// Kopiert die App von einer Ebene höher nach www/ und setzt die Hülle davor.
// Aufruf: npm run bauen (danach überträgt „cap sync“ alles ins Android-Projekt)
import { cpSync, rmSync, mkdirSync, readFileSync, writeFileSync, renameSync, readdirSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const HIER = dirname(fileURLToPath(import.meta.url)), QUELLE = join(HIER, '..'), ZIEL = join(HIER, 'www');
const TEILE = ['index.html', 'manifest.json', 'vondu-logo.svg', 'vondu-wordmark.svg', 'src', 'vendor', 'models', 'music', 'arena', 'icons', 'fonts'];

rmSync(ZIEL, { recursive: true, force: true });
mkdirSync(ZIEL);
for (const t of TEILE) cpSync(join(QUELLE, t), join(ZIEL, t), { recursive: true });

const ersetze = (datei, alt, neu) => {
  const p = join(ZIEL, datei), s = readFileSync(p, 'utf8');
  if (s.split(alt).length !== 2) throw new Error(`${datei}: „${alt}“ nicht genau einmal gefunden`);
  writeFileSync(p, s.replace(alt, () => neu));
};
// Android packt Dateien mit der Endung .gz beim Bauen aus und benennt sie um.
renameSync(join(ZIEL, 'models/vosk-model-small-en-us-0.15.tar.gz'), join(ZIEL, 'models/vosk-model-small-en-us-0.15.tgz'));
ersetze('src/modules/speech.js', 'vosk-model-small-en-us-0.15.tar.gz', 'vosk-model-small-en-us-0.15.tgz');
// Die Seite steht zwischen den Handyleisten statt darunter (wie die installierte Web-App);
// die Farbe der Leisten setzt LeistePlugin.java.
ersetze('index.html', ', viewport-fit=cover', '');
// Brücke und Hülle vor die App
cpSync(join(HIER, 'node_modules/@capacitor/core/dist/capacitor.js'), join(ZIEL, 'capacitor.js'));
cpSync(join(HIER, 'huelle/huelle.js'), join(ZIEL, 'huelle.js'));
const start = '<script type="module" src="src/main.js"></script>';
ersetze('index.html', start, '<script src="capacitor.js"></script>\n<script src="huelle.js"></script>\n' + start);

const groesse = (d) => readdirSync(d, { withFileTypes: true }).reduce((n, e) => n + (e.isDirectory() ? groesse(join(d, e.name)) : statSync(join(d, e.name)).size), 0);
const v = /APP_VERSION = '(v[\d.]+)'/.exec(readFileSync(join(ZIEL, 'src/modules/config.js'), 'utf8'))[1];
console.log(`www/ fertig: ${v}, ${Math.round(groesse(ZIEL) / 1048576)} MB`);
