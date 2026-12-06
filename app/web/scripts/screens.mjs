#!/usr/bin/env node
/**
 * Hi-fi screen set for design/screens/: every main screen at desktop 1440×900 and phone 412×915,
 * light and dark, from a production build with the mock printer. Writes only the files it names.
 *
 *   node app/web/scripts/screens.mjs            # build + capture
 */
import { chromium } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const webDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outShots = resolve(webDir, '../../design/screens');
const args = process.argv.slice(2);
// own temp build per run (parallel runs must not share a dist); removed on exit
const dist = mkdtempSync(join(tmpdir(), 'printr-screens-'));
process.on('exit', () => rmSync(dist, { recursive: true, force: true }));

{
  const r = spawnSync(process.execPath, [join(webDir, 'node_modules/vite/bin/vite.js'), 'build', '--outDir', dist, '--emptyOutDir', '--logLevel', 'warn'], {
    cwd: webDir,
    stdio: 'inherit',
  });
  if (r.status !== 0) process.exit(2);
}
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.wasm': 'application/wasm' };
const server = createServer((req, res) => {
  let file = join(dist, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (!file.startsWith(dist) || !existsSync(file) || statSync(file).isDirectory()) file = join(dist, 'index.html');
  res.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream' });
  res.end(readFileSync(file));
});
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const base = `http://127.0.0.1:${server.address().port}/?mockPrinter=1&mockScenario=happy`;

/** name, route, optional action after load. */
const SCREENS = [
  ['home', '/'],
  ['library', '/new'],
  ['quick-print', '/print/kitchen%2Fleftovers'],
  ['quick-print-tall', '/print/kitchen%2Fpantry-notes-tall'],
  ['designer', '/edit/kitchen%2Fleftovers'],
  ['settings', '/settings'],
  ['printer-sheet', '/', async (p) => p.getByRole('button', { name: /printer|P1L|connect/i }).first().click()],
  ['design-system', '/ui'],
];
const VIEWPORTS = [
  ['desktop', { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 }],
  ['phone', { viewport: { width: 412, height: 915 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }],
];

mkdirSync(outShots, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome' });
const written = [];
for (const theme of ['light', 'dark']) {
  for (const [vp, opts] of VIEWPORTS) {
    const ctx = await browser.newContext({ ...opts, colorScheme: theme, reducedMotion: 'reduce' });
    await ctx.addInitScript((t) => localStorage.setItem('p1l.theme', t), theme);
    const page = await ctx.newPage();
    for (const [name, route, action] of SCREENS) {
      await page.goto('about:blank');
      await page.goto(`${base}#${route}`);
      await page.waitForFunction(() => (document.querySelector('#root')?.textContent ?? '').trim().length > 0, null, { timeout: 15000 }).catch(() => {});
      await page.evaluate(() => document.fonts.ready).catch(() => {});
      await page.waitForLoadState('networkidle').catch(() => {});
      // thumbnails in view finish rendering (LabelThumb sets aria-busy while loading)
      const busyMs = Date.now();
      await page
        .waitForFunction(() => ![...document.querySelectorAll('[role="img"][aria-busy="true"]')].some((el) => { const r = el.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight; }), null, { timeout: 15000 })
        .catch(() => console.warn(`${name}.${vp}: thumbnails still loading after 15 s`));
      if (Date.now() - busyMs > 3000) console.warn(`${name}.${vp}.${theme}: thumbnails took ${Date.now() - busyMs} ms`);
      if (action) await action(page).catch((e) => console.warn(`${name}: ${e.message.split('\n')[0]}`));
      await page.waitForTimeout(600);
      const file = `${name}.${vp}.${theme}.png`;
      await page.screenshot({ path: join(outShots, file) });
      written.push(file);
    }
    await ctx.close();
  }
}
await browser.close();
server.close();
writeFileSync(join(outShots, 'index.json'), JSON.stringify({ when: new Date().toISOString(), files: written }, null, 2));
console.log(`${written.length} screens → design/screens/`);
