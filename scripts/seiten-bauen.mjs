// Baut die Seiten neben der App (datenschutz, impressum, credits, konto-loeschen, bestaetigt)
// aus einem Rahmen und den Texten in seiten/. Aufruf: node scripts/seiten-bauen.mjs
// Angaben zum Betreiber stehen in seiten/angaben.json. Fehlt dort etwas, wird die Seite übersprungen
// und nirgends verlinkt: Platzhalter dürfen nicht online gehen (Probe mit Platzhaltern: --probe).
import { readFileSync, writeFileSync, readdirSync, existsSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const WURZEL = join(dirname(fileURLToPath(import.meta.url)), '..'), TEXTE = join(WURZEL, 'seiten');
const PROBE = process.argv.includes('--probe');
const ZIEL = PROBE ? join(WURZEL, 'bugs/konto-recht-2026-12-25/probe') : WURZEL;
const datei = join(TEXTE, 'angaben.json');
const angaben = existsSync(datei) ? JSON.parse(readFileSync(datei, 'utf8')) : {};

// Credits aus seiten/credits.json, Icons aus der Pixel-Icon-Quelle der App als Vektor
const { drawIcon } = await import('../src/modules/pixel-icons.js');
const icon = (name) => {
  const r = [];
  drawIcon({ fillStyle: '', fillRect(x, y) { r.push(`<path fill="${this.fillStyle}" d="M${x} ${y}h1v1h-1z"/>`); } }, name);
  return `<svg width="28" height="28" viewBox="0 0 14 14" shape-rendering="crispEdges" aria-hidden="true">${r.join('')}</svg>`;
};
const FARBE = { lila: '#C9B8FF', mint: '#B7E3C2', amber: '#FFD66B', rosa: '#FFBBC1', blau: '#BCE3FF', pfirsich: '#FFD6A5' };
const h = (t) => t.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;');
const link = (url, text, k = '') => (url ? `<a${k} href="${h(url)}">${h(text)}</a>` : h(text));
const credits = () => JSON.parse(readFileSync(join(TEXTE, 'credits.json'), 'utf8')).map((g) => {
  const gross = g.eintraege.filter((e) => !e.teil), klein = g.eintraege.filter((e) => e.teil);
  return `<section class="gruppe">
<div class="band" style="background:${FARBE[g.farbe]}"><span class="kachel">${icon(g.icon)}</span><h2>${h(g.gruppe)}</h2></div>
<ul>
${gross.map((e) => `<li><strong>${link(e.quelleUrl, e.titel)}</strong><span class="wer">${h(e.urheber)}</span>${e.lizenz ? link(e.lizenzUrl, e.lizenz, ' class="lizenz"') : ''}${e.hinweis ? `<small>${h(e.hinweis)}</small>` : ''}</li>`).join('\n')}
</ul>
${g.notiz ? `<p class="darin">${h(g.notiz)}</p>\n` : ''}${klein.length ? `<p class="darin">Darin stecken außerdem: ${klein.map((e) => `${link(e.quelleUrl, e.titel)} (${h(e.urheber)}, ${link(e.lizenzUrl, e.lizenz)})`).join(', ')}.</p>\n` : ''}</section>`;
}).join('\n');

// Welche Angaben fehlen einem Text noch?
const offen = (t) => [...new Set([...t.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]))].filter((k) => k !== 'credits' && !angaben[k]);
// Unten nur Seiten verlinken, die es schon gibt
const fuss = [['datenschutz', 'Datenschutz'], ['impressum', 'Impressum'], ['credits', 'Credits']]
  .filter(([f]) => existsSync(join(TEXTE, f + '.html')) && (PROBE || !offen(readFileSync(join(TEXTE, f + '.html'), 'utf8')).length))
  .map(([f, t]) => `<a href="${f}.html">${t}</a>`).join('');
const rahmen = (titel, inhalt, kopf = '') => `<!DOCTYPE html>
<html lang="de">
<head>
<meta charset="utf-8">${PROBE ? '<base href="/">' : ''}
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${titel} – Vondu</title>
<link rel="icon" href="icons/favicon-32.png">
<link rel="stylesheet" href="seiten/seiten.css">
${kopf}</head>
<body>
<header><a href="./" aria-label="Zu Vondu"><img src="vondu-logo.svg" alt="Vondu" width="62" height="59"></a><h1>${titel}</h1></header>
<main>
${inhalt.trim()}
</main>
<footer>${fuss}</footer>
</body>
</html>
`;

if (PROBE) mkdirSync(ZIEL, { recursive: true });
const fertig = [];
for (const f of readdirSync(TEXTE).filter((n) => n.endsWith('.html'))) {
  const roh = readFileSync(join(TEXTE, f), 'utf8').replaceAll('\r\n', '\n');
  if (offen(roh).length && !PROBE) { console.warn(`Übersprungen: ${f}, in seiten/angaben.json fehlt ${offen(roh).join(', ')}`); continue; }
  // Erste Zeile: <!-- Titel -->, danach optional <!-- kopf --> … <!-- /kopf -->
  const titel = /^<!--\s*(.+?)\s*-->/.exec(roh)[1];
  let inhalt = roh.replace(/^<!--.+?-->\n/, ''), kopf = '';
  inhalt = inhalt.replace(/<!-- kopf -->\n([\s\S]*?)<!-- \/kopf -->\n/, (_, k) => { kopf = k; return ''; });
  inhalt = inhalt.replace(/\{\{(\w+)\}\}/g, (_, k) => (k === 'credits' ? credits() : angaben[k] ? h(angaben[k]).replaceAll('\n', '<br>') : `[[${k}]]`));
  fertig.push([f, rahmen(titel, inhalt, kopf)]);
}
for (const [f, text] of fertig) writeFileSync(join(ZIEL, f), text);
console.log(`${fertig.length} Seiten gebaut${PROBE ? ' (Probe)' : ''}`);
