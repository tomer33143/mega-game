/**
 * Memory (stage 17): cuts Noto Emoji (the monochrome one, SIL Open Font License) down to
 * the symbols of the bank, and writes which code points the new font really has. The
 * bank's test compares the two lists: a symbol missing from the font would be a blank
 * card that nobody can match.
 *
 *   npm i --no-save subset-font@2 fontkit@2 @expo-google-fonts/noto-emoji
 *   node scripts/build-memory-font.mjs [folder with node_modules, default: here]
 */
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(
  path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1')),
  '..',
);
const rootDir = decodeURIComponent(root);
const require = createRequire(path.resolve(process.argv[2] ?? rootDir, 'x.js'));
const subsetFont = require('subset-font');
const fontkit = require('fontkit');
const dir = path.dirname(require.resolve('@expo-google-fonts/noto-emoji/package.json'));

const bank = JSON.parse(
  fs.readFileSync(path.join(rootDir, 'lib/games/memory/symbols.he.json'), 'utf8'),
);
const text = bank.symbols.map((s) => s.char).join('');
const source = fs.readFileSync(path.join(dir, '700Bold/NotoEmoji_700Bold.ttf'));
const ttf = await subsetFont(source, text, { targetFormat: 'sfnt' });
const woff2 = await subsetFont(source, text, { targetFormat: 'woff2' });
const has = fontkit.create(ttf).characterSet.filter((c) => c > 0x20);
const missing = bank.symbols.filter((s) => !has.includes(s.char.codePointAt(0)));
if (missing.length) {
  console.error('Not in the font:', missing.map((s) => `${s.id} ${s.name}`).join(', '));
  process.exit(1);
}
fs.mkdirSync(path.join(rootDir, 'public/fonts'), { recursive: true });
fs.writeFileSync(path.join(rootDir, 'public/fonts/memory-symbols.woff2'), woff2);
fs.copyFileSync(
  path.join(dir, 'LICENSE_FONT'),
  path.join(rootDir, 'public/fonts/memory-symbols.LICENSE.txt'),
);
fs.writeFileSync(
  path.join(rootDir, 'lib/games/memory/font-cmap.json'),
  `${JSON.stringify(has.sort((a, b) => a - b))}\n`,
);
console.log(`${bank.symbols.length} symbols, ${Math.round(woff2.length / 1024)} KB`);
