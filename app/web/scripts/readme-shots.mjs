#!/usr/bin/env node
/**
 * README screenshots from the real desktop app (Tauri exe) with a fresh, demo-only WebView2 profile
 * (library templates only, no personal data). Drives the webview over CDP with Playwright.
 * Writes raw PNGs to --out (default: OS temp); optimise + copy into docs/screenshots/ separately.
 *
 *   node app/web/scripts/readme-shots.mjs [--exe path] [--port 9455] [--out dir] [--only name,name] [--keep]
 */
import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const arg = (n, d) => (process.argv.includes(`--${n}`) ? process.argv[process.argv.indexOf(`--${n}`) + 1] : d);
const exe = arg('exe', join(repo, 'out/dev-target/release/printr.exe'));
const port = Number(arg('port', '9455'));
const out = resolve(arg('out', join(tmpdir(), 'printr-readme-shots')));
const only = arg('only', '')?.split(',').filter(Boolean) ?? [];
const keep = process.argv.includes('--keep');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
if (!existsSync(exe)) throw new Error(`no exe at ${exe}`);
mkdirSync(out, { recursive: true });

const profile = mkdtempSync(join(tmpdir(), 'printr-demo-profile-'));
const child = spawn(exe, [], {
  env: { ...process.env, WEBVIEW2_USER_DATA_FOLDER: profile, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port}` },
  stdio: 'ignore',
});
let browser;
for (let i = 0; i < 80 && !browser; i++) {
  browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`).catch(() => undefined);
  if (!browser) await sleep(250);
}
if (!browser) throw new Error('WebView2 debug port never came up');
let page;
for (let i = 0; i < 40 && !page; i++) {
  page = browser.contexts().flatMap((c) => c.pages())[0];
  if (!page) await sleep(250);
}

// 1440×900 viewport
const cdp = await page.context().newCDPSession(page);
const { windowId } = await cdp.send('Browser.getWindowForTarget');
await cdp.send('Browser.setWindowBounds', { windowId, bounds: { windowState: 'normal' } });
await cdp.send('Browser.setWindowBounds', { windowId, bounds: { width: 1440, height: 900 } });
await sleep(400);
const vp = await page.evaluate(() => [innerWidth, innerHeight]);
if (vp[0] !== 1440 || vp[1] !== 900) {
  // window bounds include the frame; correct by the difference
  await cdp.send('Browser.setWindowBounds', { windowId, bounds: { width: 1440 + (1440 - vp[0]), height: 900 + (900 - vp[1]) } });
  await sleep(400);
}
console.log('viewport', await page.evaluate(() => [innerWidth, innerHeight, devicePixelRatio]));

const settle = async () => {
  await page.waitForFunction(() => (document.querySelector('#root')?.textContent ?? '').trim().length > 0, null, { timeout: 15000 }).catch(() => {});
  await page.evaluate(() => document.fonts.ready).catch(() => {});
  await page
    .waitForFunction(() => ![...document.querySelectorAll('[aria-busy=true]')].some((e) => { const r = e.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight; }), null, { timeout: 15000 })
    .catch(() => console.warn('  thumbnails still busy'));
  await sleep(700);
};
const go = async (route) => {
  await page.evaluate((r) => (location.hash = r), route);
  await settle();
};
const shoot = async (name) => {
  await page.mouse.move(1439, 899); // no stray hover
  await sleep(250);
  await page.screenshot({ path: join(out, `${name}.png`) });
  console.log('shot', name);
};

const SHOTS = {
  async home() {
    await go('/');
    await shoot('01-home');
  },
  async templates() {
    await go('/');
    await page.getByRole('navigation').getByText('Templates', { exact: true }).first().click().catch(() => page.getByText('Templates', { exact: true }).first().click());
    await settle();
    await shoot('02-templates');
  },
  async 'quick-print'() {
    await go('/print/kitchen%2Fpreserve-jar');
    const weeks = page.getByLabel(/Weeks to mature/i);
    await weeks.fill('6').catch(() => {});
    await page.getByLabel(/^Copies/i).fill?.('2').catch(() => {});
    await page.locator('body').click({ position: { x: 600, y: 60 } }).catch(() => {});
    await settle();
    await shoot('03-quick-print');
  },
  async designer() {
    await go('/print/workshop%2Fdrawer-hardware');
    await page.getByRole('button', { name: /Edit in designer/i }).click();
    await page.waitForURL(/#\/edit\//, { timeout: 10000 }).catch(() => {});
    await settle();
    await shoot('04-designer-raw');
    if (process.argv.includes('--verify-boxes')) {
      const c = page.locator('canvas').first();
      const b = await c.boundingBox();
      if (b) await page.mouse.click(800, 570); // "Pan Head Machine Screw"
      await sleep(600);
      await shoot('04-designer-group');
    }
    // select the biggest text element on the canvas
    const canvas = page.locator('canvas').first();
    const box = await canvas.boundingBox();
    if (box) await page.mouse.click(box.x + box.width * 0.12, box.y + box.height * 0.5); // the icon
    await sleep(600);
    await shoot('04-designer');
  },
  async insert() {
    // continue in the designer: open the insert / component library
    const btn = page.getByRole('button', { name: /^Browse/ }).first();
    await btn.click().catch((e) => console.warn('insert', e.message.split(String.fromCharCode(10))[0]));
    await sleep(900);
    await shoot('05-insert');
    await page.keyboard.press('Escape');
  },
  async sources() {
    // diagnostic, not a README shot: sync the template sources and print their status line
    await go('/settings');
    await page.getByRole('button', { name: /Sync all/ }).click().catch((e) => console.warn('sync', e.message.split(String.fromCharCode(10))[0]));
    await sleep(8000);
    const text = await page.evaluate(() => [...document.querySelectorAll('h2,h3,section')].find((e) => /Template sources/.test(e.textContent ?? ''))?.closest('section')?.textContent ?? document.body.innerText.slice(0, 4000));
    console.log('SOURCES:', text.replace(/\s+/g, ' ').slice(0, 600));
    await page.getByText('Template sources').scrollIntoViewIfNeeded().catch(() => {});
    await shoot('zz-sources');
  },
  async settings() {
    await go('/settings');
    await shoot('06-settings');
  },
};

try {
  for (const [name, fn] of Object.entries(SHOTS)) if (!only.length || only.includes(name)) await fn().catch((e) => console.warn(name, e.message.split('\n')[0]));
} finally {
  if (!keep) {
    await browser.close().catch(() => {});
    child.kill();
    await sleep(800);
    rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  } else console.log('kept running; profile', profile);
}
console.log('out', out);
