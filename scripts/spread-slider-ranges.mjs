/**
 * Stage 5.5, one-off: moves the range (min, max) of every slider question so the
 * answer is no longer almost always in the middle. The answer itself is never touched.
 *
 *   node scripts/spread-slider-ranges.mjs          # dry run: report + odd ranges
 *   node scripts/spread-slider-ranges.mjs --write  # rewrite the banks
 *
 * Target zones of the answer along the slider: 0-20% 15%, 20-40% 20%, 40-60% 25%,
 * 60-80% 25%, 80-100% 15%. The width of the range stays about the same (scoring
 * depends on it), edges are rounded to round numbers, and sanity rules hold:
 * counts never go below 0 (or 1 when the original started at 1), years never pass
 * the current year, percents stay in 0-100, °C never below absolute zero, at least
 * 10 steps. Questions whose range is part of the question (small natural counts)
 * are skipped. Seeded, so a rerun gives the same ranges.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const BANKS = path.join(here, '..', 'lib', 'games', 'trivia', 'banks');
const WRITE = process.argv.includes('--write');
const YEAR = new Date().getFullYear();

const ZONES = [0.15, 0.2, 0.25, 0.25, 0.15];

let seed = 55;
const rnd = () => {
  seed = (seed * 1103515245 + 12345) % 2147483648;
  return seed / 2147483648;
};

function pickZone() {
  let r = rnd();
  for (let z = 0; z < ZONES.length; z++) {
    if (r < ZONES[z]) return z;
    r -= ZONES[z];
  }
  return ZONES.length - 1;
}

/** A round step for a range of this width: 1, 2, 5, 10, 20, 50, ... about a tenth of it. */
function niceStep(width) {
  const raw = width / 10;
  const p = Math.pow(10, Math.floor(Math.log10(raw)));
  for (const m of [1, 2, 5, 10]) if (m * p >= raw) return Math.max(1, m * p);
  return 10 * p;
}

const zoneOf = (q) => Math.min(4, Math.floor(((q.answer - q.min) / (q.max - q.min)) * 5));

const isYear = (q) =>
  q.answer >= 1000 && q.answer <= YEAR && (/שנה|שנת/.test(q.q) || q.unit === '');
const isPercent = (q) => q.unit === '%' || /אחוז/.test(q.q);
const isCelsius = (q) => q.unit === '°C' || /צלזיוס/.test(q.q);

/** Zones to hand out in a bank of n questions, by the target shares (largest remainder). */
function quota(n) {
  const exact = ZONES.map((z) => z * n);
  const out = exact.map(Math.floor);
  const order = exact.map((x, i) => [x - Math.floor(x), i]).sort((a, b) => b[0] - a[0]);
  for (let k = 0; out.reduce((a, b) => a + b, 0) < n; k++) out[order[k % 5][1]]++;
  // Every zone gets at least one question when the bank has five or more.
  if (n >= 5)
    for (let z = 0; z < 5; z++)
      if (!out[z]) {
        const big = out.indexOf(Math.max(...out));
        out[big]--;
        out[z]++;
      }
  const zones = [];
  out.forEach((c, z) => {
    for (let i = 0; i < c; i++) zones.push(z);
  });
  // Shuffled, so a topic does not get one zone.
  for (let i = zones.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [zones[i], zones[j]] = [zones[j], zones[i]];
  }
  return zones;
}

/** A range putting the answer in `zone`, or null when the sanity rules forbid it. */
function rangeIn(q, zone) {
  const width0 = q.max - q.min;
  const lowFloor = isCelsius(q) ? -273 : q.min >= 0 ? 0 : -Infinity;
  const highCeil = isYear(q) ? YEAR : isPercent(q) ? 100 : Infinity;
  for (let attempt = 0; attempt < 8; attempt++) {
    // In the middle zone, not right at the centre (40-45% or 55-60%): a blind guess
    // in the middle should earn little.
    const p =
      zone === 2
        ? rnd() < 0.5
          ? 0.4 + rnd() * 0.05
          : 0.55 + rnd() * 0.05
        : (zone + 0.15 + rnd() * 0.7) / 5;
    // Small counts may need a narrower range to reach the upper zones (>= 10 steps).
    let width = width0;
    if (q.answer - p * width < lowFloor) width = Math.max(10, (q.answer - lowFloor) / p);
    // Finer edges in the middle zone, so rounding does not push the answer to the centre.
    const step = niceStep(zone === 2 ? width / 2 : width);
    let min = Math.round((q.answer - p * width) / step) * step;
    let max = min + Math.max(10, Math.round(width / step) * step);
    if (min < lowFloor) {
      min = lowFloor;
      max = min + Math.max(10, Math.round(width / step) * step);
    }
    if (max > highCeil) {
      // Up to this year (or 100%), and a round start below it.
      max = highCeil;
      min = Math.max(lowFloor, Math.floor((max - width) / step) * step);
    }
    if (q.answer <= min || q.answer >= max || max - min < 10) continue;
    const at = (q.answer - min) / (max - min);
    if (zone === 2 && Math.abs(at - 0.5) < 0.04) continue;
    if (Math.min(4, Math.floor(at * 5)) === zone) return { min, max };
  }
  return null;
}

function respread(q, want) {
  // The wanted zone, else the nearest one that works.
  // The middle is the last resort: it is the zone we are draining.
  const order = [
    want,
    want - 1,
    want + 1,
    want - 2,
    want + 2,
    want - 3,
    want + 3,
    want - 4,
    want + 4,
  ]
    .filter((z) => z >= 0 && z <= 4)
    .sort((a, b) => (a === 2 && want !== 2 ? 1 : 0) - (b === 2 && want !== 2 ? 1 : 0));
  for (const z of order) {
    const r = rangeIn(q, z);
    if (r) return { ...r, zone: z };
  }
  return null;
}

const report = [];
const before = [0, 0, 0, 0, 0];
const after = [0, 0, 0, 0, 0];
const perBank = {};
for (const file of fs.readdirSync(BANKS).filter((f) => f.endsWith('.json'))) {
  const full = path.join(BANKS, file);
  const raw = fs.readFileSync(full, 'utf8');
  const bank = JSON.parse(raw);
  const zones = [0, 0, 0, 0, 0];
  const sliders = bank.questions.filter((q) => q.type === 'slider');
  const wants = quota(sliders.length);
  for (const [i, q] of sliders.entries()) {
    before[zoneOf(q)]++;
    {
      const r = respread(q, wants[i]);
      if (r) {
        if (r.zone !== wants[i]) report.push(`! wanted zone ${wants[i]}, got ${r.zone}`);
        report.push(`${q.id}\t${q.answer}\t${q.min}-${q.max} → ${r.min}-${r.max}\t${q.q}`);
        q.min = r.min;
        q.max = r.max;
      }
    }
    after[zoneOf(q)]++;
    zones[zoneOf(q)]++;
  }
  perBank[file] = zones;
  if (WRITE) {
    // Keep the file's layout: one question per block, like the hand-written banks.
    fs.writeFileSync(full, JSON.stringify(bank, null, 2) + '\n');
  }
}

const pct = (z) => {
  const n = z.reduce((a, b) => a + b, 0);
  return z.map((x) => `${((x / n) * 100).toFixed(0)}%`).join(' ');
};
console.log(report.join('\n'));
console.log('\nbefore:', pct(before));
console.log('after: ', pct(after));
for (const [f, z] of Object.entries(perBank)) console.log(f.padEnd(20), pct(z), z.join('/'));
if (!WRITE) console.log('\n(dry run: --write to save)');
