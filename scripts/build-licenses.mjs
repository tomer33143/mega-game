/**
 * public/licenses.txt: the full licence of everything that reaches a player's browser (the
 * fonts, the flags, and every library in the bundle), as the MIT, ISC and OFL licences ask.
 * Run after adding or updating a dependency:
 *
 *   npm run licenses
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const read = (p) => readFileSync(new URL(p, root), 'utf8').replace(/\r\n/g, '\n').trim();

const lock = JSON.parse(read('package-lock.json'));
const names = Object.entries(lock.packages)
  .filter(([p, v]) => p.startsWith('node_modules/') && !v.dev && !v.optional)
  .map(([p]) => p)
  // Types are not code, and flag-icons is a dev dependency whose pictures we do ship.
  .filter((p) => !p.includes('/@types/'))
  .concat('node_modules/flag-icons', 'node_modules/world-atlas')
  .sort();

/** Packages with the same text share one entry. */
const byText = new Map();
for (const p of names) {
  if (!existsSync(new URL(p, root))) continue;
  const pkg = JSON.parse(read(`${p}/package.json`));
  const file = readdirSync(new URL(p, root)).find((f) => /^licen[cs]e/i.test(f));
  const text = file
    ? read(`${p}/${file}`)
    : `${pkg.license ?? 'See the package'} (${pkg.author?.name ?? pkg.author ?? pkg.name})`;
  byText.set(text, [...(byText.get(text) ?? []), `${pkg.name} ${pkg.version}`]);
}

const line = '='.repeat(78);
const ofl = read('public/fonts/memory-symbols.LICENSE.txt');
const fonts = [
  'Fonts: Heebo, Rubik, Noto Emoji (a subset)',
  'Copyright 2014 The Heebo Project Authors (https://github.com/OdedEzer/heebo)',
  'Copyright 2015 The Rubik Project Authors (https://github.com/googlefonts/rubik)',
  ofl,
].join('\n\n');
const maps =
  'Maps: made with Natural Earth (https://www.naturalearthdata.com/), public domain, through world-atlas.';
const libs = [...byText].map(([text, who]) => `${who.join(', ')}\n\n${text}`);

writeFileSync(
  new URL('public/licenses.txt', root),
  [fonts, maps, ...libs].join(`\n\n${line}\n`) + '\n',
);
console.log(`public/licenses.txt: ${names.length} packages, ${byText.size} texts`);
