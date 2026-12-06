// Rasterize public/brand/*.svg to PNGs (icons, PWA, splash) with installed Chrome.
// Usage: node scripts/brand.mjs
import { chromium } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const dir = resolve(import.meta.dirname, '../public/brand');
const svg = (n) => readFileSync(resolve(dir, n), 'utf8');
const jobs = [
  ['icon.svg', 'icon-1024.png', 1024],
  ['icon.svg', 'icon-512.png', 512],
  ['icon.svg', 'icon-192.png', 192],
  ['icon.svg', 'apple-touch-icon.png', 180],
  ['icon-fullbleed.svg', 'icon-maskable-512.png', 512],
  ['icon-foreground.svg', 'icon-foreground-1024.png', 1024],
  ['icon-background.svg', 'icon-background-1024.png', 1024],
  ['icon-monochrome.svg', 'icon-monochrome-1024.png', 1024],
];
const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage();
for (const [src, out, size] of jobs) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<style>html,body{margin:0;background:transparent}svg{display:block;width:${size}px;height:${size}px}</style>${svg(src)}`);
  await page.screenshot({ path: resolve(dir, out), omitBackground: true });
}
// Splash: 2732² centred mark on paper (light) and ink (dark).
for (const [out, bg] of [['splash-2732.png', '#f6f4ef'], ['splash-dark-2732.png', '#141311']]) {
  await page.setViewportSize({ width: 2732, height: 2732 });
  await page.setContent(`<style>html,body{margin:0;background:${bg};display:grid;place-items:center;height:100%}svg{width:640px;height:640px}</style>${svg('icon.svg')}`);
  await page.screenshot({ path: resolve(dir, out) });
}
await browser.close();
console.log('brand assets written to', dir);
