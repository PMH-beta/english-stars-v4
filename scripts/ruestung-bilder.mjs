// Schmiede-Bilder der Rüstungsteile (32×32, je 5 Teile, Stahl und Gold), gezeichnet mit der
// Engine der Figur (scripts/ruestung-engine.mjs): gleiche Beleuchtung, Kontur und Farbrampen.
// Jedes Teil: zeichne(S, T, M) – T(i, mat) gibt das Material für Teil i zurück (im Kartenlauf eine
// Einheitsfarbe je Teil), M ist das Grundmetall ('steel' | 'gold'), A das Gegenmetall für Akzente.
// D(fn) führt Feinheiten (Glanzpunkte, Nieten) nur im Bildlauf aus, nie im Kartenlauf.
import { Sprite, R, enc } from './ruestung-engine.mjs';

const KARTE = ['#ff0000', '#00ff00', '#0000ff', '#ffff00', '#ff00ff'];
KARTE.forEach((c, i) => { R['__p' + i] = [c, c, c, c, c, c]; });
const sp = (Q) => Q.map(([x, y]) => [31 - x, y]);   // waagerecht spiegeln (Mitte 16)
const stern = (cx, cy, ra, ri, n = 8, w0 = 0) => Array.from({ length: 2 * n }, (_, k) => { const r = k % 2 ? ri : ra, a = w0 + k * Math.PI / n; return [cx + r * Math.sin(a), cy - r * Math.cos(a)]; });

export const TEILE = {
  // ── Kopf ────────────────────────────────────────────────────────────────
  helm: {
    namen: ['Rand', 'linke Schale', 'rechte Schale', 'Kuppel', 'Kamm'],
    zeichne(S, T, M, A, D) {
      S.bez([[14.6, 7.6], [17, 2.8], [24.6, 2.6], [29.4, 9.8]], 3.1, 1.3, T(4, 'red'));            // Federbusch
      S.ell(16, 21.4, 8.2, 6.4, T(0, 'void'), { flat: 1 });                                      // Innenraum
      S.ell(16, 15, 11.2, 10, T(3, M), { clip: (x, y) => y <= 16 });                           // Kuppel
      S.cap(16, 5.4, 16, 15, 1.5, 1.7, T(4, A));                                                // Kamm
      const W = [[4.6, 16], [11.2, 16], [11, 24], [9, 28.4], [5.8, 27.6], [4.4, 22.5]];
      S.poly(W, T(1, M)); S.poly(sp(W), T(2, M));                                               // Wangen
      S.rect(4.4, 14.4, 26.6, 17.2, T(0, M));                                                   // Stirnband
      S.poly([[14.6, 17], [17.4, 17], [17, 25], [16, 26.4], [15, 25]], T(0, M));                 // Nasenschutz
      D(() => {
        S.px(M + ':5', [[6, 15], [11, 15], [20, 15], [25, 15]]).px(M + ':1', [[6, 16], [11, 16], [20, 16], [25, 16]]);
        S.lineIn(6, 18, 6, 25, M + ':4', M).lineIn(25, 18, 25, 25, M + ':2', M);
        S.px(M + ':5', [[8, 8], [9, 7], [10, 6]]);
        S.lineIn(18, 3, 24, 3, 'red:5', 'red').lineIn(19, 5, 26, 5, 'red:2', 'red').lineIn(25, 4, 28, 7, 'red:4', 'red');
        S.px(A + ':5', [[16, 6], [16, 7]]);
      });
    },
  },
  hoernerhelm: {
    namen: ['Rand', 'Kuppel', 'Nasenschutz', 'linkes Horn', 'rechtes Horn'],
    zeichne(S, T, M, A, D) {
      const HL = [[8.6, 12.6], [3.4, 11.8], [1.8, 6.6], [4.6, 2.6]];
      S.bez(HL, 2.7, .7, T(3, 'horn')); S.bez(sp(HL), 2.7, .7, T(4, 'horn'));                   // Hörner
      S.ell(16, 21.4, 7.6, 4.6, T(0, 'void'), { flat: 1 });
      S.ell(16, 17, 10, 9.6, T(1, M), { clip: (x, y) => y <= 18 });                             // Kuppel
      S.ell(7.2, 12.2, 1.7, 2.6, T(3, A)); S.ell(24.8, 12.2, 1.7, 2.6, T(4, A));                // Hornringe
      S.rect(5.6, 16.4, 25.4, 19.2, T(0, M));                                                    // Rand
      S.poly([[14.5, 19], [17.5, 19], [17.1, 27], [16, 28.4], [14.9, 27]], T(2, M));             // Nasenschutz
      D(() => {
        S.px(M + ':5', [[8, 17], [13, 17], [19, 17], [24, 17]]).px(M + ':1', [[8, 18], [13, 18], [19, 18], [24, 18]]);
        S.px(M + ':5', [[11, 10], [12, 9], [13, 9]]);
        S.lineIn(3, 9, 4, 6, 'horn:1', 'horn').lineIn(28, 9, 27, 6, 'horn:1', 'horn');
        S.px('horn:5', [[4, 4], [27, 4]]);
        S.lineIn(16, 9, 16, 16, M + ':2', M);
      });
    },
  },
  fluegelhelm: {
    namen: ['Rand', 'Kuppel', 'Nasenschutz', 'linker Flügel', 'rechter Flügel'],
    zeichne(S, T, M, A, D) {
      const FW = [[8.6, 13], [6.6, 6.2], [3.2, 1.6], [4, 5.6], [1.2, 4.6], [2.8, 8.6], [.6, 9.4], [3.6, 12.6], [6.6, 15.4]];
      S.poly(FW, T(3, 'eyeW')); S.poly(sp(FW), T(4, 'eyeW'));
      S.ell(16, 21.4, 7.6, 4.6, T(0, 'void'), { flat: 1 });
      S.ell(16, 17, 10, 9.6, T(1, M), { clip: (x, y) => y <= 18 });
      S.rect(5.6, 16.4, 25.4, 19.2, T(0, M));
      S.poly([[14.5, 19], [17.5, 19], [17.1, 27], [16, 28.4], [14.9, 27]], T(2, M));
      S.ell(16, 11.6, 1.8, 1.8, T(1, A));
      D(() => {
        S.px(M + ':5', [[8, 17], [13, 17], [19, 17], [24, 17]]).px(M + ':1', [[8, 18], [13, 18], [19, 18], [24, 18]]);
        S.px(M + ':5', [[10, 10], [11, 9], [12, 9]]);
        S.lineIn(6, 9, 4, 4, 'eyeW:2', 'eyeW').lineIn(5, 12, 2, 9, 'eyeW:2', 'eyeW').lineIn(25, 9, 27, 4, 'eyeW:2', 'eyeW').lineIn(26, 12, 29, 9, 'eyeW:2', 'eyeW');
      });
    },
  },
  kronhelm: {
    namen: ['Rand', 'Kuppel', 'Kronreif', 'Zacken', 'Edelsteine'],
    zeichne(S, T, M, A, D) {
      S.ell(16, 22, 8, 4.6, T(0, 'void'), { flat: 1 });
      S.ell(16, 18, 10.4, 9, T(1, M), { clip: (x, y) => y <= 19 });
      S.rect(5.2, 17.4, 25.8, 20.4, T(0, M));
      const Z = [[7.6, 6.2], [11.8, 4.2], [16, 3], [20.2, 4.2], [24.4, 6.2]];
      Z.forEach(([x, y]) => S.poly([[x - 2.3, 10], [x, y + 1], [x + 2.3, 10]], T(3, A)));
      Z.forEach(([x, y]) => S.ell(x, y, 1.1, 1.1, T(3, A)));
      S.poly([[5.4, 9], [26.6, 9], [27.2, 13], [4.8, 13]], T(2, A));
      S.ell(16, 11, 1.6, 1.6, T(4, 'glowR'), { flat: 3 }); S.ell(10, 11, 1.3, 1.3, T(4, 'glowC'), { flat: 3 }); S.ell(22, 11, 1.3, 1.3, T(4, 'glowC'), { flat: 3 });
      D(() => {
        S.px(M + ':5', [[8, 18], [13, 18], [19, 18], [24, 18]]).px(M + ':1', [[8, 19], [13, 19], [19, 19], [24, 19]]);
        S.px('glowR:5', [[15, 10]]).px('glowC:5', [[9, 10], [21, 10]]).px(A + ':5', [[7, 5], [11, 3], [15, 2], [19, 3], [23, 5], [6, 10]]);
      });
    },
  },
  drachenhelm: {
    namen: ['Rand', 'Kuppel', 'Kamm', 'Flossen', 'Augen und Zähne'],
    zeichne(S, T, M, A, D) {
      const FL = [[7.6, 14.8], [5.6, 9], [5, 2.6], [3.6, 7.6], [.8, 4.4], [2, 10], [.4, 10.4], [3.6, 15.6], [6, 17.6]];
      S.poly(FL, T(3, 'scaleR')); S.poly(sp(FL), T(3, 'scaleR'));
      S.poly([[13, 9], [14.6, 2.4], [16, 5.6], [17.8, 2.8], [18.8, 6.6], [21, 5.4], [21, 10]], T(2, A));
      S.ell(16, 22, 7.6, 4.6, T(0, 'void'), { flat: 1 });
      S.ell(16, 17, 10, 9.6, T(1, M), { clip: (x, y) => y <= 18 });
      S.rect(5.6, 16.4, 25.4, 19.2, T(0, M));
      [7.4, 11, 21, 24.6].forEach((x) => S.poly([[x - 1.6, 19.2], [x + 1.6, 19.2], [x, 22.4]], T(4, A)));
      S.poly([[14.5, 19], [17.5, 19], [17.1, 26], [16, 27.4], [14.9, 26]], T(0, M));
      S.poly([[7.6, 12.6], [12.6, 13.6], [11.8, 15.2], [8.2, 14.4]], T(4, 'glowR'), { flat: 3 }); S.poly(sp([[7.6, 12.6], [12.6, 13.6], [11.8, 15.2], [8.2, 14.4]]), T(4, 'glowR'), { flat: 3 });
      D(() => {
        S.px('void:1', [[10, 14], [21, 14]]).px('glowR:5', [[9, 13], [22, 13]]);
        S.lineIn(5, 13, 5, 5, 'scaleR:4', 'scaleR').lineIn(26, 13, 26, 5, 'scaleR:4', 'scaleR');
        S.px(M + ':5', [[11, 9], [12, 8]]);
      });
    },
  },
  stirnreif: {
    namen: ['hinterer Reif', 'linker Bogen', 'rechter Bogen', 'Fassung', 'Edelstein'],
    zeichne(S, T, M, A, D) {
      S.ell(16, 13.6, 12.6, 5.4, T(0, M), { clip: (x, y) => y < 13.6 && ((x - 16) / 10.8) ** 2 + ((y - 13.6) / 3.6) ** 2 > 1 });
      S.ell(16, 16.6, 13, 6.4, T(1, M), { clip: (x, y) => x < 16 && y > 14 && ((x - 16) / 11.2) ** 2 + ((y - 16.6) / 4.6) ** 2 > 1 });
      S.ell(16, 16.6, 13, 6.4, T(2, M), { clip: (x, y) => x >= 16 && y > 14 && ((x - 16) / 11.2) ** 2 + ((y - 16.6) / 4.6) ** 2 > 1 });
      S.poly([[16, 14.4], [21.4, 18.8], [16, 26.2], [10.6, 18.8]], T(3, A));
      S.ell(9, 20.6, 1.6, 1.6, T(3, A)); S.ell(23, 20.6, 1.6, 1.6, T(3, A));
      S.poly([[16, 16.6], [19.2, 19.6], [16, 23.6], [12.8, 19.6]], T(4, M === 'gold' ? 'glowC' : 'glowV'), { emit: true });
      D(() => { S.px('#ffffff', [[15, 18]]); S.px(M + ':5', [[7, 12], [8, 11]]); });
    },
  },
  // ── Körper ──────────────────────────────────────────────────────────────
  umhangruestung: {
    namen: ['Umhang', 'Brustplatte', 'Schultern', 'Gürtel', 'Wappen'],
    zeichne(S, T, M, A, D) {
      S.poly([[6.5, 5.5], [25.5, 5.5], [29.6, 29.5], [24, 28.2], [16, 29.6], [8, 28.2], [2.4, 29.5]], T(0, 'red'));   // Umhang
      S.ell(16, 5.6, 4.2, 2.2, T(1, 'void'), { flat: 1 });                                       // Halsausschnitt
      S.poly([[9, 6.4], [23, 6.4], [22.6, 23.5], [9.4, 23.5]], T(1, M), { round: .6 });            // Brustplatte
      S.rect(8.6, 22, 22.4, 25, T(3, 'leather'));                                                // Gürtel
      S.rect(14.4, 21.6, 16.6, 25.4, T(3, A));                                                    // Schnalle
      S.ell(7, 8.6, 5, 3.9, T(2, M)); S.ell(25, 8.6, 5, 3.9, T(2, M));                            // Schultern
      S.ell(6.6, 12.2, 4.2, 3, T(2, M)); S.ell(25.4, 12.2, 4.2, 3, T(2, M));
      S.ell(16, 14.4, 3.4, 3.8, T(4, A));                                                        // Wappen
      S.ell(16, 14.4, 1.5, 1.7, T(4, M === 'gold' ? 'glowC' : 'glowR'), { emit: true });
      D(() => {
        S.lineIn(16, 7, 16, 10, M + ':1', M).lineIn(16, 19, 16, 21, M + ':1', M);
        S.lineIn(5, 21, 4, 28, 'red:2', 'red').lineIn(27, 21, 28, 28, 'red:2', 'red');
        S.px(A + ':5', [[4, 7], [27, 7]]);
        S.px(M + ':5', [[11, 9], [11, 10], [12, 8]]);
      });
    },
  },
  kettenhemd: {
    namen: ['Saum', 'linker Ärmel', 'rechter Ärmel', 'Brust', 'Gürtel'],
    zeichne(S, T, M, A, D) {
      const K = (x, y) => (y % 2 === 0 && (x + (y >> 1)) % 2 === 0) ? -1 : 0;
      S.poly([[7.4, 21], [24.6, 21], [26, 29], [6, 29]], T(0, M), { tex: K, round: .3 });
      S.cap(7.6, 8.6, 4.2, 20, 3.8, 3.2, T(1, M), { tex: K }); S.cap(24.4, 8.6, 27.8, 20, 3.8, 3.2, T(2, M), { tex: K });
      S.ell(16, 5.8, 4.2, 2.2, T(3, 'void'), { flat: 1 });
      S.poly([[8.6, 6.4], [23.4, 6.4], [23, 22.6], [9, 22.6]], T(3, M), { round: .6, tex: K });
      S.rect(8.2, 21, 23.8, 24, T(4, 'leather')); S.rect(14.6, 20.6, 16.6, 24.4, T(4, A));
      D(() => { S.lineIn(12, 6, 20, 6, A + ':4', M); S.px(A + ':5', [[15, 21]]); });
    },
  },
  schuppenpanzer: {
    namen: ['Bauch', 'Brust links', 'Brust rechts', 'Schultern', 'Kragen'],
    zeichne(S, T, M, A, D) {
      const SC = (x, y) => { const r = Math.floor(y / 3), u = ((x + (r % 2) * 2) % 4 + 4) % 4, v = y % 3; return v === 2 && u !== 0 ? -1 : u === 0 && v < 2 ? -1 : (v === 0 && u === 2 ? 1 : 0); };
      S.ell(16, 5.8, 4.2, 2.2, T(4, 'void'), { flat: 1 });
      S.poly([[8.8, 15], [23.2, 15], [22.8, 25.4], [9.2, 25.4]], T(0, M), { tex: SC, round: .5 });
      S.poly([[8.8, 6.4], [16, 6.4], [16, 15], [8.8, 15]], T(1, M), { tex: SC }); S.poly([[16, 6.4], [23.2, 6.4], [23.2, 15], [16, 15]], T(2, M), { tex: SC });
      S.ell(7, 9, 4.8, 3.8, T(3, M), { tex: SC }); S.ell(25, 9, 4.8, 3.8, T(3, M), { tex: SC });
      S.rect(10.4, 5.2, 21.6, 7.4, T(4, A));
      S.rect(8.6, 24, 23.4, 26.6, T(0, 'leather')); S.rect(14.6, 23.6, 16.6, 27, T(0, A));
      D(() => { S.px(A + ':5', [[11, 5], [12, 5]]); });
    },
  },
  stachelpanzer: {
    namen: ['Bauch', 'Brustplatte', 'Schultern', 'Stacheln', 'Buckel'],
    zeichne(S, T, M, A, D) {
      const ST = [[[3.6, 7.6], [1.4, 1.6], [6.4, 5.4]], [[7, 5.6], [8.2, .8], [10, 5.6]]];
      ST.forEach((P) => { S.poly(P, T(3, A)); S.poly(sp(P), T(3, A)); });
      S.ell(16, 6.4, 4.2, 2.2, T(1, 'void'), { flat: 1 });
      S.poly([[9, 7], [23, 7], [22.6, 18], [9.4, 18]], T(1, M), { round: .6 });
      S.poly([[9.4, 18], [22.6, 18], [22.4, 25], [9.6, 25]], T(0, M), { round: .4 });
      S.ell(7, 9.6, 5, 4, T(2, M)); S.ell(25, 9.6, 5, 4, T(2, M));
      S.ell(16, 13, 3.4, 3.4, T(4, A)); S.poly([[14.2, 12.4], [16, 6.6], [17.8, 12.4]], T(4, A));
      S.rect(8.8, 23.4, 23.2, 26.4, T(0, 'leather')); S.rect(14.6, 23, 16.6, 26.8, T(0, A));
      D(() => { S.lineIn(10, 20, 22, 20, M + ':1', M).lineIn(10, 21, 22, 21, M + ':4', M); S.px(A + ':5', [[15, 11], [15, 9]]); S.px(M + ':5', [[5, 8], [6, 7]]); });
    },
  },
  wappenrock: {
    namen: ['Kettenschurz', 'Ärmel', 'Rock', 'Gürtel', 'Wappen'],
    zeichne(S, T, M, A, D) {
      const K = (x, y) => (y % 2 === 0 && (x + (y >> 1)) % 2 === 0) ? -1 : 0;
      R.wappen = R.wappen || ['#1d2440', '#2c3d74', '#3c56a8', '#4f78d4', '#86a6e6', '#bccff4'];
      S.poly([[7.4, 20], [24.6, 20], [26, 27.6], [6, 27.6]], T(0, M), { tex: K, round: .3 });
      S.cap(7.6, 8.6, 4.2, 20, 3.8, 3.2, T(1, M), { tex: K }); S.cap(24.4, 8.6, 27.8, 20, 3.8, 3.2, T(1, M), { tex: K });
      S.poly([[8.6, 6.4], [23.4, 6.4], [23, 21], [9, 21]], T(1, M), { round: .6, tex: K });
      S.ell(16, 5.8, 4.2, 2.2, T(1, 'void'), { flat: 1 });
      S.poly([[10.4, 6.6], [21.6, 6.6], [22.4, 30], [16, 28], [9.6, 30]], T(2, 'wappen'), { round: .4 });
      S.rect(8.2, 19.6, 23.8, 22.4, T(3, 'leather')); S.rect(14.6, 19.2, 16.6, 22.8, T(3, A));
      S.poly([[12.6, 9.4], [19.4, 9.4], [19.4, 13.6], [16, 17.2], [12.6, 13.6]], T(4, A));
      D(() => { S.lineIn(16, 10, 16, 15, A + ':1', A).lineIn(14, 12, 18, 12, A + ':1', A); S.px(A + ':5', [[13, 10]]); });
    },
  },
  // ── Hände ───────────────────────────────────────────────────────────────
  armschienen: {
    namen: ['linke Schiene', 'rechte Schiene', 'obere Bänder', 'untere Bänder', 'Nieten'],
    zeichne(S, T, M, A, D) {
      const SCH = (x, i) => { S.poly([[x - 4.6, 6], [x + 4.6, 6], [x + 3.8, 26], [x - 3.8, 26]], T(i, M), { round: .7 }); };
      SCH(9, 0); SCH(23, 1);
      [9, 23].forEach((x) => { S.rect(x - 5, 6.4, x + 5, 9.4, T(2, A)); S.rect(x - 4.2, 22.4, x + 4.2, 25.4, T(3, A)); });
      [9, 23].forEach((x) => S.ell(x, 15.6, 1.4, 1.4, T(4, A)));
      D(() => { S.lineIn(7, 11, 7, 21, M + ':5', M).lineIn(21, 11, 21, 21, M + ':5', M).px(A + ':5', [[6, 7], [20, 7]]); });
    },
  },
  krallenhandschuhe: {
    namen: ['linke Stulpe', 'linke Hand', 'rechte Stulpe', 'rechte Hand', 'Krallen'],
    zeichne(S, T, M, A, D) {
      const HD = (x, i) => {
        [-3.3, -1.1, 1.1, 3.3].forEach((d) => S.cap(x + d, 21, x + d * 1.25, 29, .9, .25, T(4, A)));
        S.poly([[x - 5, 14], [x + 5, 14], [x + 5.2, 19.6], [x + 4, 22.4], [x - 4, 22.4], [x - 5.2, 19.6]], T(i + 1, M), { round: .5 });
        S.rect(x - 4.4, 4.4, x + 4.4, 13.4, T(i, M)); S.rect(x - 5, 11.8, x + 5, 14.2, T(i, A));
      };
      HD(8.6, 0); HD(23.4, 2);
      D(() => { S.lineIn(6, 6, 6, 11, M + ':5', M).lineIn(21, 6, 21, 11, M + ':5', M); [4.6, 6.8, 9, 11.2].forEach((x) => { S.px(M + ':1', [[Math.round(x), 20], [Math.round(x) + 15, 20]]).px(M + ':5', [[Math.round(x), 19], [Math.round(x) + 15, 19]]); }); });
    },
  },
  faustschild: {
    namen: ['Rand', 'linke Hälfte', 'rechte Hälfte', 'Ziernieten', 'Buckel'],
    zeichne(S, T, M, A, D) {
      S.ell(16, 16, 13.4, 13.4, T(0, A));
      S.ell(16, 16, 11.2, 11.2, T(1, M), { clip: (x) => x < 16 }); S.ell(16, 16, 11.2, 11.2, T(2, M), { clip: (x) => x >= 16 });
      [[16, 7], [16, 25], [7, 16], [25, 16], [9.6, 9.6], [22.4, 9.6], [9.6, 22.4], [22.4, 22.4]].forEach(([x, y]) => S.ell(x, y, 1, 1, T(3, A)));
      S.ell(16, 16, 4.4, 4.4, T(4, A)); S.ell(16, 16, 2, 2, T(4, M === 'gold' ? 'glowC' : 'glowR'), { emit: true });
      D(() => { S.lineIn(16, 9, 16, 12, M + ':1', M).lineIn(16, 20, 16, 23, M + ':1', M); S.px(M + ':5', [[10, 7], [9, 8], [8, 9]]); });
    },
  },
  runenarmbaender: {
    namen: ['linkes Band', 'rechtes Band', 'linke Runen', 'rechte Runen', 'Fassungen'],
    zeichne(S, T, M, A, D) {
      const G = M === 'gold' ? 'glowV' : 'glowC';
      const BAND = (x, i) => {
        S.ell(x, 9, 5.8, 2.6, T(i, M)); S.rect(x - 5.8, 9, x + 5.8, 23, T(i, M)); S.ell(x, 23, 5.8, 2.6, T(i, M));
        S.ell(x, 8.8, 3.8, 1.1, T(i, 'void'), { flat: 1 });
        S.rect(x - 5.8, 10.6, x + 5.8, 11.6, T(4, A)); S.rect(x - 5.8, 21, x + 5.8, 22, T(4, A));
      };
      BAND(9, 0); BAND(23, 1);
      const RUNE = [[0, -2], [0, -1], [0, 0], [0, 1], [0, 2], [-1, -1], [1, 0], [-1, 1], [1, 2]];
      // Runentafeln (dunkel) als eigene Teile, darauf leuchtende Runen
      S.rect(6.8, 13.6, 11.2, 19.4, T(2, 'void'), { flat: 2 }); S.rect(20.8, 13.6, 25.2, 19.4, T(3, 'void'), { flat: 2 });
      D(() => {
        S.px(G + ':3', RUNE.map(([u, v]) => [9 + u, 16 + v])).px(G + ':3', RUNE.map(([u, v]) => [23 + u, 16 + v]));
        S.px(G + ':5', [[9, 15], [9, 16], [23, 15], [23, 16]]).lineIn(4, 11, 4, 21, M + ':5', M).lineIn(18, 11, 18, 21, M + ':5', M);
      });
    },
  },
  // ── Füße ────────────────────────────────────────────────────────────────
  fluegelstiefel: {
    namen: ['linke Sohle', 'linker Schaft', 'rechte Sohle', 'rechter Schaft', 'Flügel'],
    zeichne(S, T, M, A, D) {
      const F1 = [[8.5, 8.6], [1, 3.4], [1.6, 6], [.6, 6.8], [1.6, 9.4], [.8, 10.4], [2.4, 12.8], [8.4, 14.2]];
      S.poly(F1, T(4, 'eyeW')); S.poly(sp(F1), T(4, 'eyeW'));                                    // Flügel
      S.rect(7.4, 6, 14.4, 22, T(1, M)); S.rect(17.6, 6, 24.6, 22, T(3, M));                     // Schäfte
      S.ell(10.6, 24.2, 6.2, 4.4, T(1, M), { clip: (x, y) => y <= 26 }); S.ell(21.4, 24.2, 6.2, 4.4, T(3, M), { clip: (x, y) => y <= 26 });
      S.rect(7, 5, 14.8, 7.6, T(1, A)); S.rect(17.2, 5, 25, 7.6, T(3, A));                       // Stulpen
      S.rect(4.2, 26, 16, 28.4, T(0, 'leather')); S.rect(16, 26, 27.8, 28.4, T(2, 'leather'));   // Sohlen
      D(() => {
        S.lineIn(2, 5, 7, 9, 'eyeW:2', 'eyeW').lineIn(2, 9, 7, 11, 'eyeW:2', 'eyeW');
        S.lineIn(29, 5, 24, 9, 'eyeW:2', 'eyeW').lineIn(29, 9, 24, 11, 'eyeW:2', 'eyeW');
        S.lineIn(9, 9, 9, 20, M + ':5', M).lineIn(19, 9, 19, 20, M + ':5', M);
        S.lineIn(8, 14, 14, 14, M + ':1', M).lineIn(18, 14, 24, 14, M + ':1', M);
        S.px(A + ':5', [[8, 5], [18, 5]]);
      });
    },
  },
  beinschienen: {
    namen: ['linke Schiene', 'linker Buckel', 'rechte Schiene', 'rechter Buckel', 'Riemen'],
    zeichne(S, T, M, A, D) {
      const B = (x, i) => {
        S.poly([[x - 4.6, 8], [x + 4.6, 8], [x + 4, 27], [x, 29.4], [x - 4, 27]], T(i, M), { round: .6 });
        S.rect(x - 4.8, 18, x + 4.8, 19.6, T(4, 'leather')); S.rect(x - 4.4, 24, x + 4.4, 25.4, T(4, 'leather'));
        S.ell(x, 8.4, 4.6, 4, T(i + 1, A)); S.ell(x, 8.4, 1.6, 1.4, T(i + 1, M));
      };
      B(9, 0); B(23, 2);
      D(() => { S.lineIn(9, 13, 9, 27, M + ':5', M).lineIn(23, 13, 23, 27, M + ':5', M); S.px(A + ':5', [[7, 6], [21, 6]]); });
    },
  },
  spornstiefel: {
    namen: ['linke Sohle', 'linker Schaft', 'rechte Sohle', 'rechter Schaft', 'Sporen'],
    zeichne(S, T, M, A, D) {
      const SP = (x, o) => { S.cap(x, 19, x + o * 2.6, 19, .8, .8, T(4, A)); S.poly(stern(x + o * 3.6, 18.6, 3.3, 1.3, 6, .26), T(4, A)); };
      SP(7.6, -1); SP(24.4, 1);
      S.rect(7.4, 6, 14.4, 22, T(1, M)); S.rect(17.6, 6, 24.6, 22, T(3, M));
      S.ell(10.6, 24.2, 6.2, 4.4, T(1, M), { clip: (x, y) => y <= 26 }); S.ell(21.4, 24.2, 6.2, 4.4, T(3, M), { clip: (x, y) => y <= 26 });
      S.rect(7, 5, 14.8, 7.6, T(1, A)); S.rect(17.2, 5, 25, 7.6, T(3, A));
      S.rect(4.2, 26, 16, 28.4, T(0, 'leather')); S.rect(16, 26, 27.8, 28.4, T(2, 'leather'));
      D(() => {
        S.lineIn(8, 19, 14, 19, 'leather:2', M).lineIn(18, 19, 24, 19, 'leather:2', M);
        S.lineIn(9, 9, 9, 17, M + ':5', M).lineIn(19, 9, 19, 17, M + ':5', M);
      });
    },
  },
  stachelstiefel: {
    namen: ['linke Sohle', 'linker Schaft', 'rechte Sohle', 'rechter Schaft', 'Stacheln'],
    zeichne(S, T, M, A, D) {
      [8.8, 13].forEach((x) => S.poly([[x - 2, 7], [x, 1.4], [x + 2, 7]], T(4, A))); [19, 23.2].forEach((x) => S.poly([[x - 2, 7], [x, 1.4], [x + 2, 7]], T(4, A)));
      S.poly([[7.6, 11.6], [2.2, 10.4], [7.6, 16]], T(4, A)); S.poly([[24.4, 11.6], [29.8, 10.4], [24.4, 16]], T(4, A));
      S.rect(7.4, 6, 14.4, 22, T(1, M)); S.rect(17.6, 6, 24.6, 22, T(3, M));
      S.ell(10.6, 24.2, 6.2, 4.4, T(1, M), { clip: (x, y) => y <= 26 }); S.ell(21.4, 24.2, 6.2, 4.4, T(3, M), { clip: (x, y) => y <= 26 });
      S.rect(7, 5, 14.8, 7.6, T(1, A)); S.rect(17.2, 5, 25, 7.6, T(3, A));
      S.rect(4.2, 26, 16, 28.4, T(0, 'leather')); S.rect(16, 26, 27.8, 28.4, T(2, 'leather'));
      D(() => { S.lineIn(9, 9, 9, 20, M + ':5', M).lineIn(19, 9, 19, 20, M + ':5', M).lineIn(8, 14, 14, 14, M + ':1', M).lineIn(18, 14, 24, 14, M + ':1', M); });
    },
  },
  // ── Ringe (nur Schmiede und Inventar) ───────────────────────────────────
  doppelring: {
    namen: ['linkes Band', 'rechtes Band', 'linke Fassung', 'rechte Fassung', 'Steine'],
    zeichne(S, T, M, A, D) {
      const BAND = (cx, i) => S.ell(cx, 19, 8, 8.4, T(i, M), { clip: (x, y) => ((x - cx) / 4.8) ** 2 + ((y - 19) / 5.2) ** 2 > 1 });
      BAND(11, 0); BAND(21, 1);
      S.ell(11, 10, 3.4, 2.6, T(2, A)); S.ell(21, 10, 3.4, 2.6, T(3, A));
      S.ell(11, 8.6, 2.4, 2.4, T(4, 'glowC'), { emit: true }); S.ell(21, 8.6, 2.4, 2.4, T(4, 'glowR'), { emit: true });
      D(() => { S.px(M + ':5', [[5, 15], [5, 16], [15, 14]]); S.px('#ffffff', [[10, 7], [20, 7]]); });
    },
  },
  siegelring: {
    namen: ['Bandbogen', 'Band links', 'Band rechts', 'Siegelplatte', 'Wappen'],
    zeichne(S, T, M, A, D) {
      const RING = (x, y) => ((x - 16) / 6) ** 2 + ((y - 20) / 5.4) ** 2 > 1;
      S.ell(16, 20, 9.4, 8.6, T(0, M), { clip: (x, y) => y > 22 && RING(x, y) });
      S.ell(16, 20, 9.4, 8.6, T(1, M), { clip: (x, y) => y <= 22 && x < 16 && RING(x, y) });
      S.ell(16, 20, 9.4, 8.6, T(2, M), { clip: (x, y) => y <= 22 && x >= 16 && RING(x, y) });
      S.ell(16, 9.6, 7.6, 6, T(3, M)); S.ell(16, 9.6, 5.6, 4.2, T(3, A));
      S.poly(stern(16, 9.8, 3.4, 1.4, 5), T(4, M));
      D(() => { S.px(A + ':5', [[12, 7], [13, 6]]); S.px(M + ':5', [[8, 16], [8, 17]]); });
    },
  },
  schlangenring: {
    namen: ['Schwanz', 'Windung links', 'Windung rechts', 'Kopf', 'Augen'],
    zeichne(S, T, M, A, D) {
      const SC = (x, y) => ((x + y) % 3 === 0) ? -1 : 0;
      S.bez([[20, 9], [26, 12], [26, 24], [16, 28]], 2.6, 2.2, T(2, M), { tex: SC });
      S.bez([[16, 28], [6, 24], [6, 12], [12, 9]], 2.2, 1.6, T(1, M), { tex: SC });
      S.bez([[12, 9], [14, 7.6], [16, 10], [13, 13]], 1.6, .8, T(0, M), { tex: SC });
      S.ell(20.6, 8.4, 4.2, 3.2, T(3, M)); S.poly([[22.4, 6], [27, 6.8], [24.4, 9.6]], T(3, M));
      S.ell(19.6, 7.4, 1, 1, T(4, 'glowR'), { flat: 3 }); S.ell(22.4, 7.6, 1, 1, T(4, 'glowR'), { flat: 3 });
      D(() => { S.px('void:1', [[25, 9]]); S.px(M + ':5', [[8, 14], [8, 15]]); });
    },
  },
  sternring: {
    namen: ['Bandbogen', 'Band links', 'Band rechts', 'Stern', 'Edelstein'],
    zeichne(S, T, M, A, D) {
      const RING = (x, y) => ((x - 16) / 6) ** 2 + ((y - 21) / 5.4) ** 2 > 1;
      S.ell(16, 21, 9.4, 8.6, T(0, M), { clip: (x, y) => y > 23 && RING(x, y) });
      S.ell(16, 21, 9.4, 8.6, T(1, M), { clip: (x, y) => y <= 23 && x < 16 && RING(x, y) });
      S.ell(16, 21, 9.4, 8.6, T(2, M), { clip: (x, y) => y <= 23 && x >= 16 && RING(x, y) });
      S.poly(stern(16, 9.4, 8.4, 3.6, 5), T(3, A));
      S.ell(16, 10, 2.6, 2.6, T(4, M === 'gold' ? 'glowV' : 'glowY'), { emit: true });
      D(() => { S.px('#ffffff', [[15, 9]]); S.px(A + ':5', [[16, 2], [16, 3]]); });
    },
  },
  // ── Talismane (nur Schmiede und Inventar) ───────────────────────────────
  mondamulett: {
    namen: ['Kordel links', 'Kordel rechts', 'Öse', 'Mond', 'Stern'],
    zeichne(S, T, M, A, D) {
      S.bez([[3.4, 2.8], [4, 8], [10, 11], [14.4, 12]], .9, .9, T(0, M)); S.bez(sp([[3.4, 2.8], [4, 8], [10, 11], [14.4, 12]]), .9, .9, T(1, M));
      S.ell(16, 12.6, 2.2, 2, T(2, A));
      S.ell(16, 21, 8.6, 8.6, T(3, M), { clip: (x, y) => ((x - 19.6) / 7.4) ** 2 + ((y - 18.6) / 7.6) ** 2 > 1 });
      S.poly(stern(20.6, 20.4, 3.2, 1.3, 4), T(4, M === 'gold' ? 'glowC' : 'glowY'), { emit: true });
      D(() => { S.px(M + ':5', [[10, 18], [10, 19], [11, 17]]); S.px('#ffffff', [[20, 20]]); });
    },
  },
  sonnenscheibe: {
    namen: ['Kordel links', 'Kordel rechts', 'Strahlen', 'Scheibe', 'Kernstein'],
    zeichne(S, T, M, A, D) {
      S.bez([[3.4, 2.6], [4, 6], [10, 9], [14.4, 10]], .9, .9, T(0, M)); S.bez(sp([[3.4, 2.6], [4, 6], [10, 9], [14.4, 10]]), .9, .9, T(1, M));
      S.poly(stern(16, 20, 10.4, 6.4, 12), T(2, A));
      S.ell(16, 20, 6.6, 6.6, T(3, M));
      S.ell(16, 20, 2.8, 2.8, T(4, M === 'gold' ? 'glowR' : 'glowY'), { emit: true });
      D(() => { S.px(M + ':5', [[13, 16], [12, 17]]); S.px('#ffffff', [[15, 19]]); });
    },
  },
  wolfszahnkette: {
    namen: ['Kordel links', 'Kordel rechts', 'Perlen', 'Seitenzähne', 'Mittelzahn'],
    zeichne(S, T, M, A, D) {
      S.bez([[2.8, 2.6], [3, 9], [9, 15], [16, 16.6]], .9, .9, T(0, 'leather')); S.bez(sp([[2.8, 2.6], [3, 9], [9, 15], [16, 16.6]]), .9, .9, T(1, 'leather'));
      S.bez([[9.6, 14.6], [8.6, 20], [10.2, 24.6]], 1.8, .5, T(3, 'horn')); S.bez(sp([[9.6, 14.6], [8.6, 20], [10.2, 24.6]]), 1.8, .5, T(3, 'horn'));
      S.bez([[16, 16.6], [15, 23], [16.6, 29.4]], 2.5, .6, T(4, 'horn'));
      [[6.2, 11.6], [12.6, 16], [19.4, 16], [25.8, 11.6]].forEach(([x, y]) => S.ell(x, y, 1.8, 1.8, T(2, M)));
      S.ell(16, 16.4, 2.6, 1.6, T(4, A));
      D(() => { S.px('horn:5', [[15, 19], [15, 20], [9, 18], [22, 18]]); S.px(M + ':5', [[6, 11], [12, 15], [19, 15], [25, 11]]); });
    },
  },
  kristallherz: {
    namen: ['Kordel links', 'Kordel rechts', 'Öse', 'Fassung', 'Kristallherz'],
    zeichne(S, T, M, A, D) {
      S.bez([[3.4, 2.6], [4, 6], [10, 9], [14.4, 10]], .9, .9, T(0, M)); S.bez(sp([[3.4, 2.6], [4, 6], [10, 9], [14.4, 10]]), .9, .9, T(1, M));
      S.ell(16, 10.6, 2.2, 2, T(2, A));
      const HZ = (k) => [[16, 29 - k * 1.2], [6.4 + k, 19.4], [6.2 + k, 15.4], [8.6 + k, 12.8 + k * .4], [11.8, 12.6 + k], [16, 15.6 + k * .6], [20.2, 12.6 + k], [23.4 - k, 12.8 + k * .4], [25.8 - k, 15.4], [25.6 - k, 19.4]];
      S.poly(HZ(0), T(3, A)); S.poly(HZ(2.2), T(4, M === 'gold' ? 'glowV' : 'glowR'), { emit: true });
      D(() => { S.px('#ffffff', [[11, 16], [12, 15], [11, 17]]); S.px(A + ':5', [[9, 13], [10, 13]]); });
    },
  },
  // ── Gefährte (Schmiede + am Hals des Tiers) ─────────────────────────────
  halsband: {
    namen: ['Band hinten', 'Band vorn', 'Schnalle', 'Nieten', 'Anhänger'],
    zeichne(S, T, M, A, D) {
      const RING = (x, y) => ((x - 16) / 9.4) ** 2 + ((y - 13) / 5) ** 2 > 1;
      S.ell(16, 13, 13.6, 8.6, T(0, 'red'), { clip: (x, y) => y < 13 && RING(x, y) });
      S.ell(16, 13, 13.6, 8.6, T(1, 'red'), { clip: (x, y) => y >= 13 && RING(x, y) });
      S.rect(2.4, 9.4, 6.6, 16.6, T(2, M)); S.rect(3.6, 10.8, 5.4, 15.2, T(2, 'void'), { flat: 1 });
      [[10, 20.4], [16, 21.4], [22, 20.4], [27.6, 16.2], [24.4, 5.4], [16, 4.6], [8, 5.4]].forEach(([x, y]) => S.ell(x, y, 1.2, 1.2, T(3, M)));
      S.ell(16, 23.4, 1.6, 1.6, T(4, A)); S.ell(16, 27.4, 4, 3.6, T(4, A));
      D(() => {
        S.lineIn(5, 14, 13, 19, 'red:5', 'red').lineIn(19, 19, 26, 15, 'red:4', 'red');
        S.px(A + ':5', [[14, 26], [15, 25]]); S.px(A + ':1', [[16, 28], [17, 28], [16, 27]]);
      });
    },
  },
  gloeckchen: {
    namen: ['Band', 'Schleife', 'Glocke', 'Rand', 'Klöppel'],
    zeichne(S, T, M, A, D) {
      S.bez([[2, 3.4], [9, 9.4], [23, 9.4], [30, 3.4]], 1.6, 1.6, T(0, 'red'));
      S.poly([[16, 9.6], [9.4, 5.4], [9, 13.4]], T(1, 'red')); S.poly([[16, 9.6], [22.6, 5.4], [23, 13.4]], T(1, 'red'));
      S.ell(16, 10.2, 2.2, 2, T(1, 'red'));
      S.ell(16, 13.6, 2, 1.6, T(2, M));
      S.poly([[16, 13], [10.4, 16.6], [8.6, 24], [6.8, 26.6], [25.2, 26.6], [23.4, 24], [21.6, 16.6]], T(2, M), { round: .8 });
      S.rect(6, 24.8, 26, 27.6, T(3, A));
      S.ell(16, 29, 2.2, 1.8, T(4, A));
      D(() => { S.lineIn(12, 17, 10, 24, M + ':5', M).px(M + ':5', [[13, 16]]).lineIn(16, 21, 16, 23, 'void:1', M); S.px(A + ':5', [[8, 25], [9, 25]]); });
    },
  },
  pfeife: {
    namen: ['Kordel', 'Ring', 'Rohr', 'Mundstück', 'Kugel'],
    zeichne(S, T, M, A, D) {
      S.bez([[3, 2.4], [2, 7], [5, 10.6], [8.6, 11.4]], .9, .9, T(0, 'leather')); S.bez([[15, 2.4], [14.4, 7], [12.4, 10.6], [8.6, 11.4]], .9, .9, T(0, 'leather'));
      S.ell(8.6, 13.4, 2.8, 2.8, T(1, A)); S.ell(8.6, 13.4, 1.1, 1.1, T(1, 'void'), { flat: 1 });
      S.cap(12, 20.4, 25, 20.4, 3.6, 3.6, T(2, M));
      S.rect(24.2, 17, 30.4, 23.6, T(3, A));
      S.ell(9.8, 22.8, 5.2, 5.2, T(4, M));
      S.rect(17, 17.2, 20, 18.6, T(2, 'void'), { flat: 1 });
      D(() => { S.lineIn(15, 18, 23, 18, M + ':5', M).px(M + ':5', [[8, 19], [7, 20], [9, 18]]).px(A + ':5', [[25, 18]]); });
    },
  },
  futterbeutel: {
    namen: ['Kordel', 'Beutel', 'Klappe', 'Schließe', 'Pfote'],
    zeichne(S, T, M, A, D) {
      S.bez([[3.4, 2.8], [4.6, 9], [9.4, 12], [12, 12.4]], .9, .9, T(0, 'leather')); S.bez(sp([[3.4, 2.8], [4.6, 9], [9.4, 12], [12, 12.4]]), .9, .9, T(0, 'leather'));
      S.ell(16, 21, 11.4, 9.4, T(1, 'leather'), { clip: (x, y) => y >= 13 });
      S.rect(6, 12, 26, 16, T(1, 'leather'));
      S.poly([[5, 11.4], [27, 11.4], [26, 19], [16, 21.6], [6, 19]], T(2, 'leather'));
      S.rect(14.2, 16.4, 17.8, 19.6, T(3, M));
      const PF = (x, y) => { S.ell(x, y + 1.6, 2.6, 2, T(4, A), { line: false }); [[-3.4, -1.4], [-1.3, -3.2], [1.3, -3.2], [3.4, -1.4]].forEach(([u, v]) => S.ell(x + u, y + v, 1, 1, T(4, A), { line: false })); };
      PF(16, 26.8);
      D(() => { S.lineIn(7, 13, 25, 13, 'leather:5', 'leather').lineIn(7, 18, 13, 19, 'leather:1', 'leather').px(M + ':5', [[15, 17]]); });
    },
  },
};

// Ein Teil als Bild (col) und Teile-Karte (0–4 je Pixel, -1 leer).
export function baue(key, which) {
  const t = TEILE[key], M = which === 'pp' ? 'gold' : 'steel', A = which === 'pp' ? 'steel' : 'gold';
  const bild = Sprite(32, 32); t.zeichne(bild, (i, m) => m, M, A, (fn) => fn());
  const img = bild.render();
  const kart = Sprite(32, 32); t.zeichne(kart, (i) => '__p' + i, M, A, () => {});
  const kimg = kart.render();
  const karte = kimg.col.map((c) => (c ? KARTE.indexOf(c.slice(0, 7)) : -1));
  // Pixel, die nur im Bildlauf entstehen (Feinheiten am Rand), erben das Teil des Nachbarn.
  img.col.forEach((c, i) => {
    if (!c || karte[i] >= 0) return;
    const x = i % 32, y = (i / 32) | 0;
    for (const [dx, dy] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) { const j = (y + dy) * 32 + x + dx; if (karte[j] >= 0) { karte[i] = karte[j]; break; } }
  });
  return { img, karte, namen: t.namen, enc: enc(img) };
}

// ── Aufruf: node scripts/ruestung-bilder.mjs ─────────────────────────────────
// Schreibt src/modules/pixel-ruestung.js (Bilder Stahl/Gold, Teile-Karte, Teile-Namen).
// Die App trägt sie beim Laden in ITEMS, PART_MAPS und PART_NAMES von pixel-world-fine.js ein.
if (process.argv[1] && process.argv[1].replace(/\\/g, '/').endsWith('scripts/ruestung-bilder.mjs')) {
  const fs = await import('node:fs');
  const daten = {};
  for (const k of Object.keys(TEILE)) {
    const a = baue(k, 'past'), b = baue(k, 'pp');
    // Stahl und Gold teilen sich eine Teile-Karte (wie im Modul); Lücken füllt die andere Form.
    const karte = a.karte.map((v, i) => (v >= 0 ? v : b.karte[i]));
    const fehlt = [a, b].some((x) => x.img.col.some((c, i) => c && karte[i] < 0));
    if (fehlt) throw new Error(`${k}: Pixel ohne Teil`);
    const oben = Math.min(a.img.col.findIndex(Boolean), b.img.col.findIndex(Boolean)) / 32 | 0;
    if (oben < 1) throw new Error(`${k}: ragt an den oberen Rand`);
    const km = enc({ w: 32, h: 32, col: karte.map((v) => (v < 0 ? null : String(v))) });
    daten[k] = { past: a.enc, pp: b.enc, karte: km, namen: a.namen };
  }
  const kopf = `// src/modules/pixel-ruestung.js — ERZEUGT von scripts/ruestung-bilder.mjs, nicht von Hand ändern.
// Rüstungsteile von „Formen ×3“ (16.12.2026): überarbeiteter Helm und 30 neue Teile, je 32 × 32 in
// Stahl (past) und Gold (pp), mit Teile-Karte (5 Felder) und Teile-Namen. Gezeichnet mit der Engine
// der Figur, damit Schmiede-Bild und angelegtes Teil zusammenpassen. Beim Laden in ITEMS, PART_MAPS
// und PART_NAMES von pixel-world-fine.js eingetragen; das Modul selbst bleibt unverändert.
import { ITEMS, PART_MAPS, PART_NAMES } from './pixel-world-fine.js';

const TEILE = ${JSON.stringify(daten)};

for (const [k, t] of Object.entries(TEILE)) {
  ITEMS[k] = { past: t.past, pp: t.pp };
  PART_MAPS[k] = t.karte;
  PART_NAMES[k] = t.namen;
}
export const RUESTUNG_TEILE = Object.keys(TEILE);
`;
  fs.writeFileSync(new URL('../src/modules/pixel-ruestung.js', import.meta.url), kopf);
  console.log('pixel-ruestung.js:', Object.keys(daten).length, 'Teile,', Math.round(kopf.length / 1024), 'KB');
}
