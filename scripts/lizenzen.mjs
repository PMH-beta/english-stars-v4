// Schreibt die Lizenztexte der Bausteine, die beim Bündeln verloren gehen:
//   vendor/LIZENZEN.txt, vendor/ort-1.31.1/ThirdPartyNotices.txt, models/VOSK-LIZENZ.txt, app/huelle/LIZENZEN-APP.txt
// Aufruf: node scripts/lizenzen.mjs (läuft auch am Ende von scripts/vendor.mjs)
// Der Dateiname models/VOSK-LIZENZ.txt darf nicht mit „vosk-model“ beginnen, sonst lässt app/stand.mjs ihn aus.
import { readFileSync, writeFileSync } from 'node:fs';

const lies = (p) => readFileSync(p, 'utf8').replaceAll('\r\n', '\n').trim();
const hol = async (u) => { const r = await fetch(u); if (!r.ok) throw new Error(`${u}: ${r.status}`); return (await r.text()).replaceAll('\r\n', '\n').trim(); };
const STRICH = '\n\n' + '='.repeat(79) + '\n';
const teil = (titel, text) => `${titel}\n${'-'.repeat(titel.length)}\n\n${text}`;
const v = (p) => JSON.parse(readFileSync(p + '/package.json', 'utf8')).version;
const nm = (n) => 'node_modules/' + n, cap = (n) => 'app/node_modules/@capacitor/' + n;

const apache = lies('models/paddle-v5/LICENSE');
if (!/END OF TERMS AND CONDITIONS/.test(apache)) throw new Error('Apache-Text unvollständig');
const [notice, uuid, ort, chromium] = await Promise.all([
  hol('https://raw.githubusercontent.com/ccoreilly/vosk-browser/master/NOTICE'),
  hol('https://raw.githubusercontent.com/uuidjs/uuid/v9.0.0/LICENSE.md'),
  hol('https://raw.githubusercontent.com/microsoft/onnxruntime/v1.31.1/ThirdPartyNotices.txt'),
  hol('https://raw.githubusercontent.com/chromium/chromium/main/LICENSE'),
]);

writeFileSync('vendor/LIZENZEN.txt', ['Lizenzen der Programmteile in diesem Ordner\nONNX Runtime: siehe ort-1.31.1/LICENSE.txt und ort-1.31.1/ThirdPartyNotices.txt',
  teil(`supabase-js.esm.js: @supabase/supabase-js ${v(nm('@supabase/supabase-js'))} mit auth-js, functions-js, postgrest-js, realtime-js, storage-js`, lies(nm('@supabase/supabase-js/LICENSE'))),
  teil(`darin: @supabase/phoenix ${v(nm('@supabase/phoenix'))}`, lies(nm('@supabase/phoenix/LICENSE.md'))),
  teil(`darin: iceberg-js ${v(nm('iceberg-js'))}`, lies(nm('iceberg-js/LICENSE'))),
  teil('vosk.js: vosk-browser 0.0.8, NOTICE des Projekts', notice),
  teil('darin: uuid 9.0.0', uuid),
  teil('Apache License 2.0 (vosk-browser, Vosk, Kaldi, OpenFst, clapack-wasm)', apache)].join(STRICH) + '\n');
writeFileSync('vendor/ort-1.31.1/ThirdPartyNotices.txt', ort + '\n');
writeFileSync('models/VOSK-LIZENZ.txt', ['Sprachmodell vosk-model-small-en-us-0.15\nCopyright 2020 Alpha Cephei Inc.\nQuelle: https://alphacephei.com/vosk/models\nUnverändert übernommen. Lizenz: Apache License 2.0', apache].join(STRICH) + '\n');
writeFileSync('app/huelle/LIZENZEN-APP.txt', ['Lizenzen der Programmteile, die nur in den Apps für Android, iPhone und iPad stecken',
  teil(`Capacitor ${v(cap('core'))} (core, android, ios)`, lies(cap('core') + '/LICENSE')),
  teil(`Capacitor-Plugins App ${v(cap('app'))} und Browser ${v(cap('browser'))}`, lies(cap('app') + '/LICENSE')),
  teil('In Capacitor für Android enthalten: Teile aus Chromium', chromium),
  teil('Nur Android, alle unter der Apache License 2.0', 'AndroidX, Copyright The Android Open Source Project\nKotlin, kotlinx.coroutines, kotlinx.serialization, JetBrains Annotations, Copyright JetBrains s.r.o. und Mitwirkende\nGuava ListenableFuture, Copyright The Guava Authors\nJSpecify, Copyright The JSpecify Authors\n\n' + apache)].join(STRICH) + '\n');
console.log('[lizenzen] 4 Dateien geschrieben');
