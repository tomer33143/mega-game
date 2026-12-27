/**
 * "רמז הצבע": builds lib/games/aim/grid.json, 24 hues × 12 shades in OKLCH (so
 * a step looks about the same everywhere), clipped to what a screen can show by lowering
 * the chroma only. Run once and commit; a change here changes the board, so raise VERSION.
 *
 *   node scripts/build-colour-grid.mjs
 */
import { writeFileSync } from 'node:fs';

const VERSION = 2;
const COLS = 24;
const ROWS = 12;
/** The first column is a clear red. */
const FIRST_HUE = 25;
const L_TOP = 0.86;
const L_BOTTOM = 0.44;
/** Chroma by row: pale at the top, strongest in the middle, deep at the bottom. */
const chroma = (t) => 0.1 + 0.11 * Math.sin(Math.PI * Math.min(1, t * 0.85 + 0.1));

function toLinear(L, C, h) {
  const a = C * Math.cos(h);
  const b = C * Math.sin(h);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}
const inside = (rgb) => rgb.every((v) => v >= -1e-4 && v <= 1 + 1e-4);
const hex = (rgb) =>
  '#' +
  rgb
    .map((v) => {
      const c = Math.min(1, Math.max(0, v));
      const s = c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055;
      return Math.round(s * 255)
        .toString(16)
        .padStart(2, '0');
    })
    .join('');

/** The strongest chroma a screen can show here, up to the row's own. */
function clipped(L, want, h) {
  if (inside(toLinear(L, want, h))) return want;
  let lo = 0;
  let hi = want;
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2;
    if (inside(toLinear(L, mid, h))) lo = mid;
    else hi = mid;
  }
  return lo;
}
const rows = Array.from({ length: ROWS }, (_, r) => {
  const t = r / (ROWS - 1);
  return { L: L_TOP + (L_BOTTOM - L_TOP) * t, C: chroma(t) };
});

// Turquoise and blue are pale on a screen, so 15 degrees there look like less than in the
// reds. The columns are spread so that each step looks about the same: narrow where the
// colours are strong, wide where they are weak.
const DEG = Math.PI / 180;
const strength = Array.from({ length: 360 }, (_, d) => {
  const c = rows.map((row) => clipped(row.L, row.C, (d + FIRST_HUE) * DEG));
  return 0.5 * Math.min(...c) + (0.5 * c.reduce((x, y) => x + y, 0)) / ROWS;
});
const sum = strength.reduce((x, y) => x + y, 0);
const hues = [];
for (let d = 0, acc = 0; d < 360 && hues.length < COLS; d++) {
  while (hues.length < COLS && acc + strength[d] > (hues.length * sum) / COLS) {
    hues.push(d + ((hues.length * sum) / COLS - acc) / strength[d]);
  }
  acc += strength[d];
}

const cells = rows.flatMap(({ L, C }) =>
  hues.map((d) => hex(toLinear(L, clipped(L, C, (d + FIRST_HUE) * DEG), (d + FIRST_HUE) * DEG))),
);
writeFileSync(
  new URL('../lib/games/aim/grid.json', import.meta.url),
  JSON.stringify({ version: VERSION, cols: COLS, rows: ROWS, cells }, null, 2) + '\n',
);
