/**
 * Builds the trivia pictures (stage 4.5 M4) into public/trivia/, from dev
 * dependencies, so the app needs nothing at runtime:
 *
 * - flags/{code}.svg: country flags from flag-icons (MIT), only the codes the banks use;
 * - shapes.json: simplified country silhouettes (Natural Earth via world-atlas,
 *   public domain), each fitted to a 100×100 box, plus a world map outline and
 *   where each country sits on it;
 * - israel.json: Israel's outer outline (coast and outer border, no inner lines)
 *   with the projection the screens use to put a dot on a lat/lng.
 *
 * Run: node scripts/build-trivia-media.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { feature, merge } from 'topojson-client';

const require = createRequire(import.meta.url);
const countries = require('i18n-iso-countries');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'public', 'trivia');
fs.mkdirSync(path.join(out, 'flags'), { recursive: true });

// --- which codes the banks use ---------------------------------------------------------
const banks = fs
  .readdirSync(path.join(root, 'lib/games/trivia/banks'))
  .filter((f) => f.endsWith('.json'))
  .map((f) => JSON.parse(fs.readFileSync(path.join(root, 'lib/games/trivia/banks', f), 'utf8')));
const flagCodes = new Set();
const shapeCodes = new Set();
const mapPoints = [];
for (const b of banks)
  for (const q of b.questions) {
    if (q.media?.kind === 'flag') flagCodes.add(q.media.code);
    if (q.media?.kind === 'shape') shapeCodes.add(q.media.code);
    if (q.media?.kind === 'israel_map') mapPoints.push([q.id, q.media.lng, q.media.lat]);
  }

// --- flags -------------------------------------------------------------------------------
const flagDir = path.join(root, 'node_modules/flag-icons/flags/4x3');
const missingFlags = [];
for (const code of flagCodes) {
  const src = path.join(flagDir, `${code}.svg`);
  if (!fs.existsSync(src)) missingFlags.push(code);
  else fs.copyFileSync(src, path.join(out, 'flags', `${code}.svg`));
}
fs.writeFileSync(
  path.join(out, 'flags', 'LICENSE.txt'),
  'Flags from flag-icons (https://github.com/lipis/flag-icons)\n\n' +
    fs.readFileSync(path.join(flagDir, '..', '..', 'LICENSE'), 'utf8'),
);

// --- geometry helpers ----------------------------------------------------------------------
const polygonsOf = (g) =>
  g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
const topo = require('world-atlas/countries-10m.json');
const fc = feature(topo, topo.objects.countries);
const byCode = new Map();
const featureArea = (f) => polygonsOf(f.geometry).reduce((sum, p) => sum + ringArea(p[0]), 0);
for (const f of fc.features) {
  let code = f.id ? countries.numericToAlpha2(String(f.id).padStart(3, '0')) : null;
  if (!code && f.properties?.name === 'Kosovo') code = 'XK';
  if (!code) continue;
  // Some codes repeat (Australia's reef islands share 036): keep the biggest.
  const prev = byCode.get(code.toLowerCase());
  if (!prev || featureArea(f) > featureArea(prev)) byCode.set(code.toLowerCase(), f);
}

function ringArea(r) {
  let a = 0;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++)
    a += (r[j][0] + r[i][0]) * (r[j][1] - r[i][1]);
  return Math.abs(a / 2);
}

/** Douglas–Peucker on an open line. */
function simplifyLine(points, tol) {
  if (points.length < 5) return points;
  const keep = new Uint8Array(points.length);
  keep[0] = keep[points.length - 1] = 1;
  const stack = [[0, points.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    let best = -1;
    let idx = -1;
    const [ax, ay] = points[a];
    const [bx, by] = points[b];
    const dx = bx - ax;
    const dy = by - ay;
    const len = Math.hypot(dx, dy) || 1;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs(dy * points[i][0] - dx * points[i][1] + bx * ay - by * ax) / len;
      if (d > best) {
        best = d;
        idx = i;
      }
    }
    if (best > tol && idx > 0) {
      keep[idx] = 1;
      stack.push([a, idx], [idx, b]);
    }
  }
  return points.filter((_, i) => keep[i]);
}

/** Douglas–Peucker on a closed ring: split at the point farthest from the start. */
function simplify(ring, tol) {
  if (ring.length < 5) return ring;
  const [x0, y0] = ring[0];
  let far = 1;
  for (let i = 1; i < ring.length; i++)
    if (
      Math.hypot(ring[i][0] - x0, ring[i][1] - y0) >
      Math.hypot(ring[far][0] - x0, ring[far][1] - y0)
    )
      far = i;
  const a = simplifyLine(ring.slice(0, far + 1), tol);
  const b = simplifyLine(ring.slice(far), tol);
  return [...a, ...b.slice(1)];
}

const fmt = (n) => (Math.round(n * 10) / 10).toString();
const ringPath = (r) => `M${r.map(([x, y]) => `${fmt(x)} ${fmt(y)}`).join('L')}Z`;

// --- country shapes ------------------------------------------------------------------------
const shapes = {};
const missingShapes = [];
for (const code of shapeCodes) {
  const f = byCode.get(code);
  if (!f) {
    missingShapes.push(code);
    continue;
  }
  let polys = polygonsOf(f.geometry).map((p) => p[0]);
  // Across the date line (Russia, Fiji...): move the west part east.
  const lngs = polys.flat().map((p) => p[0]);
  if (Math.max(...lngs) - Math.min(...lngs) > 180)
    polys = polys.map((r) => r.map(([x, y]) => [x < 0 ? x + 360 : x, y]));
  // Only the main body and what lies near it (no French Guiana, Alaska, Svalbard...).
  const main = polys.reduce((a, b) => (ringArea(b) > ringArea(a) ? b : a));
  const box = (r) => {
    const xs = r.map((p) => p[0]);
    const ys = r.map((p) => p[1]);
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  };
  const mb = box(main);
  // The USA is drawn as the lower 48 people know (no Alaska or Hawaii).
  const reach = code === 'us' ? 0.5 : Math.max(6, Math.max(mb[2] - mb[0], mb[3] - mb[1]) * 0.6);
  polys = polys.filter((r) => {
    const b = box(r);
    const dx = Math.max(0, mb[0] - b[2], b[0] - mb[2]);
    const dy = Math.max(0, mb[1] - b[3], b[1] - mb[3]);
    return Math.hypot(dx, dy) <= reach;
  });
  const lats = polys.flat().map((p) => p[1]);
  const lat0 = (Math.max(...lats) + Math.min(...lats)) / 2;
  const k = Math.cos((lat0 * Math.PI) / 180);
  let rings = polys.map((r) => r.map(([x, y]) => [x * k, -y]));
  const areas = rings.map(ringArea);
  const maxA = Math.max(...areas);
  // Drop the tiny islands (they only add dust), keep the shape people know.
  rings = rings
    .map((r, i) => [r, areas[i]])
    .filter(([, a]) => a >= maxA * 0.015)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 14)
    .map(([r]) => r);
  const xs = rings.flat().map((p) => p[0]);
  const ys = rings.flat().map((p) => p[1]);
  const [minX, maxX, minY, maxY] = [
    Math.min(...xs),
    Math.max(...xs),
    Math.min(...ys),
    Math.max(...ys),
  ];
  const scale = 92 / Math.max(maxX - minX, maxY - minY);
  const offX = (100 - (maxX - minX) * scale) / 2;
  const offY = (100 - (maxY - minY) * scale) / 2;
  const d = rings
    .map((r) => r.map(([x, y]) => [(x - minX) * scale + offX, (y - minY) * scale + offY]))
    .map((r) => simplify(r, 0.35))
    .filter((r) => r.length >= 4)
    .map(ringPath)
    .join('');
  // Where it sits on the world map (equirectangular, 360 × 180) and how big it is there.
  const allLng = polys.flat().map((p) => p[0]);
  const cLng = (Math.max(...allLng) + Math.min(...allLng)) / 2;
  const cLat = lat0;
  const span = Math.max(
    Math.max(...allLng) - Math.min(...allLng),
    Math.max(...lats) - Math.min(...lats),
  );
  shapes[code] = {
    d,
    x: +fmt((((cLng + 180) % 360) + 360) % 360),
    y: +fmt(90 - cLat),
    span: +fmt(span),
  };
}

// World outline (land, no Antarctica) in the same 360 × 180 box.
const land = require('world-atlas/land-110m.json');
const landGeo = feature(land, land.objects.land);
const worldRings = [];
for (const f of landGeo.features)
  for (const p of polygonsOf(f.geometry)) {
    const r = p[0].filter(([, y]) => y > -60).map(([x, y]) => [x + 180, 90 - y]);
    if (r.length > 3 && ringArea(r) > 0.6) worldRings.push(simplify(r, 0.25));
  }
/** A ring that crosses the date line is broken into open pieces (no line across the map). */
const worldPath = (r) => {
  let d = '';
  let open = false;
  let jumped = false;
  r.forEach(([x, y], i) => {
    const jump = i > 0 && Math.abs(x - r[i - 1][0]) > 180;
    if (jump) jumped = true;
    d += `${!open || jump ? 'M' : 'L'}${fmt(x)} ${fmt(y)}`;
    open = true;
  });
  return jumped ? d : `${d}Z`;
};
const world = { w: 360, h: 150, d: worldRings.map(worldPath).join('') };
fs.writeFileSync(path.join(out, 'shapes.json'), JSON.stringify({ world, shapes }));

// --- Israel: one outer outline (Israel + the areas around it merged, no inner lines) ------
const ISR = '376';
const PSE = '275';
const geoms = topo.objects.countries.geometries.filter((g) => g.id === ISR || g.id === PSE);
const merged = merge(topo, geoms);
const LNG0 = 34.2;
const LAT_TOP = 33.4;
const LAT_MID = 31.4;
const K = 100;
const COS = Math.cos((LAT_MID * Math.PI) / 180);
const project = (lng, lat) => [(lng - LNG0) * COS * K, (LAT_TOP - lat) * K];
const isrRings = polygonsOf(merged)
  .map((p) => p[0].map(([x, y]) => project(x, y)))
  .filter((r) => ringArea(r) > 4)
  .map((r) => simplify(r, 0.35));
const ix = isrRings.flat().map((p) => p[0]);
const iy = isrRings.flat().map((p) => p[1]);
const israel = {
  proj: { lng0: LNG0, latTop: LAT_TOP, cos: +COS.toFixed(6), k: K },
  box: [
    Math.floor(Math.min(...ix)) - 8,
    Math.floor(Math.min(...iy)) - 8,
    Math.ceil(Math.max(...ix) - Math.min(...ix)) + 16,
    Math.ceil(Math.max(...iy) - Math.min(...iy)) + 16,
  ],
  d: isrRings.map(ringPath).join(''),
};
fs.writeFileSync(path.join(out, 'israel.json'), JSON.stringify(israel));
fs.writeFileSync(
  path.join(out, 'MAPS-LICENSE.txt'),
  'Country shapes, the world outline and the Israel outline come from Natural Earth (public domain), via world-atlas (ISC).\n',
);

// --- report --------------------------------------------------------------------------------
const outside = mapPoints.filter(([, lng, lat]) => {
  const [x, y] = project(lng, lat);
  return (
    x < israel.box[0] ||
    y < israel.box[1] ||
    x > israel.box[0] + israel.box[2] ||
    y > israel.box[1] + israel.box[3]
  );
});
console.log(
  `flags: ${flagCodes.size - missingFlags.length}/${flagCodes.size}`,
  missingFlags.length ? `missing ${missingFlags}` : '',
);
console.log(
  `shapes: ${Object.keys(shapes).length}/${shapeCodes.size}`,
  missingShapes.length ? `missing ${missingShapes}` : '',
);
console.log(
  `israel map points: ${mapPoints.length}, outside the box: ${outside.map((o) => o[0]).join(', ') || 'none'}`,
);
console.log(
  `sizes: shapes.json ${fs.statSync(path.join(out, 'shapes.json')).size} B, israel.json ${fs.statSync(path.join(out, 'israel.json')).size} B`,
);
