#!/usr/bin/env node
/**
 * README phone screenshots from the real Android app over the WebView's DevTools socket.
 * Captures real screen pixels with adb screencap; the status bar height is recorded so it can be cropped off.
 * Read-only: navigates by hash and taps nothing that prints.
 *
 *   node app/web/scripts/phone-shots.mjs --serial 5984ee87 [--out dir] [--only home,quick-print,designer] [--port 9341]
 *   node app/web/scripts/phone-shots.mjs --serial 5984ee87 --peek /      # screenshot one route + dump its visible text
 */
import { chromium } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const arg = (n, d) => (process.argv.includes(`--${n}`) ? process.argv[process.argv.indexOf(`--${n}`) + 1] : d);
const serial = arg('serial');
if (!serial) throw new Error('--serial required');
const port = Number(arg('port', '9341'));
const out = resolve(arg('out', join(tmpdir(), 'printr-phone-shots')));
const only = (arg('only', '') ?? '').split(',').filter(Boolean);
const peek = arg('peek');
const APP = 'tools.printr.app';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const adb = (...a) => {
  const r = spawnSync('adb', ['-s', serial, ...a], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`adb ${a.join(' ')}: ${r.stderr}`);
  return r.stdout.trim();
};
mkdirSync(out, { recursive: true });

let pid = adb('shell', 'pidof', APP);
if (!pid) {
  adb('shell', 'monkey', '-p', APP, '-c', 'android.intent.category.LAUNCHER', '1');
  await sleep(3000);
  pid = adb('shell', 'pidof', APP);
}
spawnSync('adb', ['-s', serial, 'forward', '--remove', `tcp:${port}`]);
adb('forward', `tcp:${port}`, `localabstract:webview_devtools_remote_${pid.split(/\s+/)[0]}`);

const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
const page = browser.contexts().flatMap((c) => c.pages()).find((p) => !p.url().startsWith('devtools')) ?? browser.contexts()[0].pages()[0];
const cdp = await page.context().newCDPSession(page);

const settle = async () => {
  await page.waitForFunction(() => (document.querySelector('#root')?.textContent ?? '').trim().length > 0, null, { timeout: 15000 }).catch(() => {});
  await page
    .waitForFunction(() => ![...document.querySelectorAll('[aria-busy=true]')].some((e) => { const r = e.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight; }), null, { timeout: 15000 })
    .catch(() => console.warn('  thumbnails still busy'));
  await sleep(800);
};
const go = async (route) => {
  await page.evaluate((r) => (location.hash = r), route);
  await settle();
};
/**
 * Real screen pixels via adb (CDP captureScreenshot on Android WebView re-renders without the dark theme and blank
 * canvases). Writes <name>.png plus <name>.crop.json with the status-bar height in device px; crop it before publishing
 * so notifications never show.
 */
const shoot = async (name) => {
  await sleep(400);
  const focus = spawnSync('adb', ['-s', serial, 'shell', 'dumpsys', 'window'], { encoding: 'utf8', maxBuffer: 64 << 20 }).stdout.match(/mCurrentFocus=.*$/m)?.[0] ?? '';
  if (!focus.includes(APP)) throw new Error(`PrintR is not in front (${focus.trim()}); not capturing the screen`);
  const r = spawnSync('adb', ['-s', serial, 'exec-out', 'screencap', '-p'], { maxBuffer: 64 << 20 });
  writeFileSync(join(out, `${name}.png`), r.stdout);
  const top = await page.evaluate(() => Math.ceil(parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--safe-top') || '0') * devicePixelRatio));
  writeFileSync(join(out, `${name}.crop.json`), JSON.stringify({ top }));
  console.log('shot', name, 'status bar px', top);
};

try {
  console.log('viewport', await page.evaluate(() => [innerWidth, innerHeight, devicePixelRatio, location.hash]));
  if (peek) {
    await go(peek);
    await shoot('peek');
    console.log(await page.evaluate(() => document.body.innerText.slice(0, 3000)));
  } else {
    const SHOTS = {
      async home() {
        await go('/');
        await page.evaluate(() => scrollTo(0, 0));
        await shoot('07-phone-home');
      },
      async 'quick-print'() {
        await go('/print/kitchen%2Fpreserve-jar');
        await shoot('08-phone-quick-print');
      },
      async designer() {
        await go('/print/workshop%2Fdrawer-hardware');
        await page.getByRole('button', { name: /Edit in designer|^Edit$/i }).first().click();
        await settle();
        await shoot('09-phone-designer');
      },
    };
    for (const [n, fn] of Object.entries(SHOTS)) if (!only.length || only.includes(n)) await fn().catch((e) => console.warn(n, e.message.split('\n')[0]));
  }
} finally {
  await browser.close().catch(() => {});
  spawnSync('adb', ['-s', serial, 'forward', '--remove', `tcp:${port}`]);
}
console.log('out', out);
