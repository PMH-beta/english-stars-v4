// Werkzeug (nicht Teil der App): stellt die Zeichen-Engine der Figur (Sprite, R, enc aus
// src/modules/pixel-hero-fine.js) für die Schmiede-Bilder bereit, damit neue Gegenstände
// genau so beleuchtet und konturiert werden wie die Figur. Liest die Datei und hängt nur
// einen Export an (in einer Kopie im Systemordner für Zwischendateien), das Modul selbst bleibt unverändert.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
const hier = path.dirname(fileURLToPath(import.meta.url));
const quelle = fs.readFileSync(path.join(hier, '..', 'src', 'modules', 'pixel-hero-fine.js'), 'utf8');
const kopie = path.join(os.tmpdir(), `ruestung-engine-${process.pid}.mjs`);
fs.writeFileSync(kopie, quelle + '\nexport { Sprite as __Sprite, R as __R, enc as __enc };\n');
const m = await import(pathToFileURL(kopie).href);
fs.unlinkSync(kopie);
export const Sprite = m.__Sprite, R = m.__R, enc = m.__enc;
export const figur = m;
