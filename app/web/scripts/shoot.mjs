// Screenshot a route of the running app.
// Usage: node scripts/shoot.mjs <hash-route> <out.png> [--phone] [--dark] [--full] [--base http://localhost:5173]
// Uses the installed Chrome (no browser download). Desktop 1440×900, phone 412×915 @2x with touch.
import { chromium } from '@playwright/test';

const args = process.argv.slice(2);
const flag = (f) => args.includes(f);
const opt = (f, d) => {
  const i = args.indexOf(f);
  return i >= 0 ? args[i + 1] : d;
};
const [route = '/', out = 'shot.png'] = args.filter((a, i) => !a.startsWith('--') && !args[i - 1]?.startsWith('--base'));
const base = opt('--base', process.env.SHOOT_BASE ?? 'http://localhost:5173');
const phone = flag('--phone');

const browser = await chromium.launch({ channel: 'chrome' });
const ctx = await browser.newContext({
  viewport: phone ? { width: 412, height: 915 } : { width: 1440, height: 900 },
  deviceScaleFactor: phone ? 2 : 1,
  hasTouch: phone,
  isMobile: phone,
  colorScheme: flag('--dark') ? 'dark' : 'light',
});
const page = await ctx.newPage();
page.on('pageerror', (e) => console.error('pageerror:', e.message));
page.on('console', (m) => m.type() === 'error' && console.error('console:', m.text()));
// The dev server full-reloads while other lanes save files; retry until the screen renders and holds still.
for (let attempt = 1; attempt <= 4; attempt++) {
  await page.goto(`${base}/#${route}`, { waitUntil: 'networkidle' }).catch(() => {});
  const ok = await page
    .waitForFunction(() => (document.querySelector('#root')?.textContent ?? '').length > 0, null, { timeout: 15000 })
    .then(() => true, () => false);
  if (ok) {
    await page.evaluate(() => document.fonts.ready).catch(() => {});
    await page.waitForLoadState('networkidle').catch(() => {});
    await page.waitForTimeout(500);
    if (((await page.textContent('#root').catch(() => '')) ?? '').length > 0) break;
  }
  console.log(`warn: empty render, retry ${attempt}`);
}
await page.screenshot({ path: out, fullPage: flag('--full') });
await browser.close();
console.log('wrote', out);
