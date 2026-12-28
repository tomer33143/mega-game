/**
 * Builds the logo files (npm run logo). Needs Chrome on this computer.
 *
 * - public/icon.svg is the flat logo and the source of every icon size.
 * - scripts/logo/scene.html is the 3D logo (Three.js, letters from the Rubik font, OFL).
 */
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import path from 'node:path';
import { chromium } from 'playwright-core';

const root = process.cwd();
const out = path.join(root, 'public', 'brand');
fs.mkdirSync(out, { recursive: true });

const css = (await get('https://fonts.googleapis.com/css2?family=Rubik:wght@900')).toString();
const font = await get(css.match(/https:[^)]+\.ttf/)[0]);

const server = http
  .createServer((req, res) => {
    const url = req.url.split('?')[0];
    if (url === '/rubik.ttf') return res.end(font);
    const file = url.startsWith('/three/')
      ? path.join(root, 'node_modules', url)
      : path.join(root, 'scripts', 'logo', 'scene.html');
    res.setHeader('content-type', file.endsWith('.js') ? 'text/javascript' : 'text/html');
    res.end(fs.readFileSync(file));
  })
  .listen(3122);

const browser = await chromium.launch({
  channel: process.env.E2E_CHANNEL ?? 'chrome',
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage();
await page.goto('http://127.0.0.1:3122/');
await page.waitForFunction('window.ready');

const icon = fs.readFileSync(path.join(root, 'public', 'icon.svg'), 'utf8');
// Phones cut their own corners, so these fill the whole square.
const square = icon.replace('rx="46"', 'rx="0"');
// Android may cut a circle: the TV is smaller, the background is not.
const maskable = square.replace(
  'translate(0 7)',
  'translate(100 100) scale(0.8) translate(-100 -93)',
);

const files = await page.evaluate(
  async ({ icon, square, maskable }) => {
    const load = (src) =>
      new Promise((ok, bad) => {
        const img = new Image();
        img.onload = () => ok(img);
        img.onerror = bad;
        img.src = src;
      });
    const canvas = (w, h) =>
      Object.assign(document.createElement('canvas'), { width: w, height: h });
    const svg = (text, size) =>
      load(
        'data:image/svg+xml,' +
          encodeURIComponent(text.replace('<svg ', `<svg width="${size}" height="${size}" `)),
      );
    const png = async (text, size) => {
      const c = canvas(size, size);
      const g = c.getContext('2d');
      g.drawImage(await svg(text, size), 0, 0, size, size);
      return c.toDataURL('image/png');
    };

    // The 3D logo at double size, trimmed to its edges and scaled down for smooth lines.
    const full = await load(window.shot('nameLogo', 2400, 2000, -0.08, -0.12));
    const c = canvas(full.width, full.height);
    const g = c.getContext('2d');
    g.drawImage(full, 0, 0);
    const { data } = g.getImageData(0, 0, c.width, c.height);
    let [x0, y0, x1, y1] = [c.width, c.height, 0, 0];
    for (let y = 0; y < c.height; y += 1)
      for (let x = 0; x < c.width; x += 1)
        if (data[(y * c.width + x) * 4 + 3] > 8) {
          x0 = Math.min(x0, x);
          x1 = Math.max(x1, x);
          y0 = Math.min(y0, y);
          y1 = Math.max(y1, y);
        }
    const [w, h] = [x1 - x0 + 1, y1 - y0 + 1];
    const W = 1000;
    const H = Math.round((h / w) * W);
    const logo = canvas(W, H);
    const lg = logo.getContext('2d');
    lg.imageSmoothingQuality = 'high';
    lg.drawImage(c, x0, y0, w, h, 0, 0, W, H);

    // The picture WhatsApp and friends show next to a link.
    const share = canvas(1200, 630);
    const s = share.getContext('2d');
    const bg = s.createRadialGradient(600, 300, 40, 600, 315, 700);
    bg.addColorStop(0, '#4a2bb8');
    bg.addColorStop(1, '#150b3d');
    s.fillStyle = bg;
    s.fillRect(0, 0, 1200, 630);
    s.imageSmoothingQuality = 'high';
    const sh = 550;
    const sw = (sh * W) / H;
    s.drawImage(logo, (1200 - sw) / 2, 40, sw, sh);

    return {
      size: [W, H],
      'logo-3d.webp': logo.toDataURL('image/webp', 0.9),
      'share.jpg': share.toDataURL('image/jpeg', 0.88),
      'icon-192.png': await png(icon, 192),
      'icon-512.png': await png(icon, 512),
      'icon-maskable-512.png': await png(maskable, 512),
      'apple-touch-icon.png': await png(square, 180),
    };
  },
  { icon, square, maskable },
);

console.log('logo-3d size', files.size.join('x'));
for (const [name, url] of Object.entries(files)) {
  if (name === 'size') continue;
  const bytes = Buffer.from(url.split(',')[1], 'base64');
  fs.writeFileSync(path.join(out, name), bytes);
  console.log(name, Math.round(bytes.length / 1024) + 'KB');
}
await browser.close();
server.close();

function get(url) {
  return new Promise((ok, bad) => {
    https
      .get(url, (res) => {
        if (res.statusCode !== 200) return bad(new Error(`${url}: ${res.statusCode}`));
        const parts = [];
        res.on('data', (part) => parts.push(part));
        res.on('end', () => ok(Buffer.concat(parts)));
        return undefined;
      })
      .on('error', bad);
  });
}
