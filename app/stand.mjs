// Schreibt app/stand.json: Version der Web-App und zu jeder Datei ihre Git-Prüfsumme.
// Die Store-App vergleicht damit ihren Stand und lädt nur, was sich geändert hat
// (app/android/…/Stand.java, src/modules/pwa.js). Läuft bei jedem Commit über den Hook
// scripts/hooks/pre-commit; mit „--pruefen“ nur nachsehen, ob die Liste zum Commit passt.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const HIER = dirname(fileURLToPath(import.meta.url)), QUELLE = join(HIER, '..');

/** Was zur App gehört. Reihenfolge egal. */
export const TEILE = ['index.html', 'manifest.json', 'vondu-logo.svg', 'vondu-wordmark.svg', 'src', 'vendor', 'models', 'music', 'arena', 'icons', 'fonts', 'app/huelle'];
/** Liegt nur im Paket (41 MB, dort unter anderem Namen): kommt nie über das Nachladen. */
export const NUR_PAKET = /^models\/vosk-model/;
/** Wie Git unter Windows: Textdateien mit einfachem Zeilenende, so liegen sie auch auf der Webseite. */
export const wieGit = (b) => b.subarray(0, 8000).includes(0) || !b.includes('\r\n') ? b : Buffer.from(b.toString('latin1').replaceAll('\r\n', '\n'), 'latin1');
export const pruefsumme = (b) => createHash('sha1').update(`blob ${b.length}\0`).update(b).digest('hex');
/** Nummer der eingebauten Android-/iOS-Funktionen, die diese Web-App braucht. */
export const huelle = () => JSON.parse(readFileSync(join(HIER, 'package.json'), 'utf8')).huelle;
export const version = (config) => /APP_VERSION = '(v[\d.]+)'/.exec(config)[1];
export function liste(version, dateien) {
  const d = Object.keys(dateien).filter((p) => !NUR_PAKET.test(p)).sort().map((p) => `  ${JSON.stringify(p)}: "${dateien[p]}"`);
  return `{\n"version": "${version}",\n"huelle": ${huelle()},\n"dateien": {\n${d.join(',\n')}\n}\n}\n`;
}
/** Alle Dateien unter einem Ordner, Pfade mit /. */
export const alle = (d, vor = '') => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? alle(join(d, e.name), vor + e.name + '/') : [vor + e.name]));

const git = (...a) => execFileSync('git', ['-C', QUELLE, ...a], { encoding: 'utf8', maxBuffer: 1 << 26 });
/** Pfad → Prüfsumme aller vorgemerkten Dateien der App. */
export function vorgemerkt() {
  const dateien = {};
  for (const z of git('ls-files', '-s', '-z', '--', ...TEILE).split('\0')) {
    const m = /^\d+ ([0-9a-f]{40}) 0\t(.+)$/.exec(z);
    if (m) dateien[m[2]] = m[1];
  }
  return dateien;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === join(process.argv[1])) {
  const dateien = vorgemerkt();
  const neu = liste(version(git('show', ':src/modules/config.js')), dateien), ziel = join(HIER, 'stand.json');
  if (process.argv.includes('--pruefen')) {
    const passt = git('show', ':app/stand.json') === neu;
    console.log(passt ? 'app/stand.json passt' : 'app/stand.json passt NICHT: node app/stand.mjs, dann neu committen');
    process.exit(passt ? 0 : 1);
  }
  writeFileSync(ziel, neu);
  console.log(`[stand] ${Object.keys(dateien).length} Dateien, ${JSON.parse(neu).version}`);
}
