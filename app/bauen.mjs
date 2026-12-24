// Kopiert die App von einer Ebene höher nach www/, so wie sie auf der Webseite liegt.
// Aufruf: npm run bauen (danach überträgt „cap sync“ alles ins Android-Projekt).
// Nötig nur für ein neues Paket; Änderungen an der Web-App lädt die App selbst nach (stand.mjs).
import { cpSync, rmSync, mkdirSync, readFileSync, writeFileSync, renameSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { TEILE, alle, liste, pruefsumme, version, vorgemerkt, wieGit } from './stand.mjs';
const HIER = dirname(fileURLToPath(import.meta.url)), QUELLE = join(HIER, '..'), ZIEL = join(HIER, 'www');

rmSync(ZIEL, { recursive: true, force: true });
mkdirSync(ZIEL);
for (const t of TEILE) cpSync(join(QUELLE, t), join(ZIEL, t), { recursive: true });
const dateien = {}, imRepo = vorgemerkt();
let groesse = 0;
for (const p of alle(ZIEL)) {
  // Zeilenenden wie auf der Webseite; einzelne Dateien liegen auch dort mit Windows-Zeilenenden
  const b = readFileSync(join(ZIEL, p)), g = pruefsumme(b) === imRepo[p] ? b : wieGit(b);
  if (g !== b) writeFileSync(join(ZIEL, p), g);
  dateien[p] = pruefsumme(g);
  groesse += statSync(join(ZIEL, p)).size;
}
const v = version(readFileSync(join(ZIEL, 'src/modules/config.js'), 'utf8'));
writeFileSync(join(ZIEL, 'app/stand.json'), liste(v, dateien));

// Android packt Dateien mit der Endung .gz beim Bauen aus und benennt sie um (speech.js kennt beide Namen).
renameSync(join(ZIEL, 'models/vosk-model-small-en-us-0.15.tar.gz'), join(ZIEL, 'models/vosk-model-small-en-us-0.15.tgz'));
// Brücke zu Android/iOS: gehört zur Version des Pakets, darum nicht in stand.json
cpSync(join(HIER, 'node_modules/@capacitor/core/dist/capacitor.js'), join(ZIEL, 'capacitor.js'));
console.log(`www/ fertig: ${v}, ${Math.round(groesse / 1048576)} MB`);
