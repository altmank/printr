// Generate the Android launcher icons and splash screens from app/web/public/brand/ (UX's source art).
// Run from app/web (needs its @playwright/test): node ../../tools/android/icons.mjs
// Each existing PNG is redrawn at its current size, so the density set stays whatever Capacitor generated.
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';

const web = resolve(import.meta.dirname, '../../app/web');
// Playwright lives in app/web's node_modules, not next to this script.
const { chromium } = createRequire(join(web, 'package.json'))('@playwright/test');
const brand = join(web, 'public/brand');
const res = join(web, 'android/app/src/main/res');
const DENSITY = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
const SPLASH = { light: { bg: '#f6f4ef', file: 'splash-2732.png' }, dark: { bg: '#141311', file: 'splash-dark-2732.png' } };

const dataUrl = (f) => `data:${f.endsWith('.svg') ? 'image/svg+xml' : 'image/png'};base64,${readFileSync(join(brand, f)).toString('base64')}`;
const pngSize = (p) => { const b = readFileSync(p); return [b.readUInt32BE(16), b.readUInt32BE(20)]; };

const browser = await chromium.launch({ channel: 'chrome' }); // installed Chrome, as scripts/brand.mjs does
const page = await browser.newPage();
/** Draw `src` into a w×h canvas: mode 'fill' (stretch), 'cover' (centre crop on bg), 'circle' (fill, clipped round). */
async function draw(src, w, h, mode = 'fill', bg = null) {
  const b64 = await page.evaluate(async ({ src, w, h, mode, bg }) => {
    const img = new Image(); img.src = src; await img.decode();
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d'); g.imageSmoothingQuality = 'high';
    if (bg) { g.fillStyle = bg; g.fillRect(0, 0, w, h); }
    if (mode === 'circle') { g.beginPath(); g.arc(w / 2, h / 2, w / 2, 0, Math.PI * 2); g.clip(); }
    if (mode === 'cover') {
      const s = Math.max(w / img.naturalWidth, h / img.naturalHeight), dw = img.naturalWidth * s, dh = img.naturalHeight * s;
      g.drawImage(img, (w - dw) / 2, (h - dh) / 2, dw, dh);
    } else g.drawImage(img, 0, 0, w, h);
    return c.toDataURL('image/png').split(',')[1];
  }, { src, w, h, mode, bg });
  return Buffer.from(b64, 'base64');
}
const put = (path, buf) => { mkdirSync(resolve(path, '..'), { recursive: true }); writeFileSync(path, buf); };

let n = 0;
for (const [d, k] of Object.entries(DENSITY)) {
  const dir = join(res, `mipmap-${d}`);
  const legacy = Math.round(48 * k), layer = Math.round(108 * k);
  put(join(dir, 'ic_launcher.png'), await draw(dataUrl('icon.svg'), legacy, legacy));
  put(join(dir, 'ic_launcher_round.png'), await draw(dataUrl('icon-fullbleed.svg'), legacy, legacy, 'circle'));
  put(join(dir, 'ic_launcher_foreground.png'), await draw(dataUrl('icon-foreground.svg'), layer, layer));
  put(join(dir, 'ic_launcher_background.png'), await draw(dataUrl('icon-background.svg'), layer, layer));
  put(join(dir, 'ic_launcher_monochrome.png'), await draw(dataUrl('icon-monochrome.svg'), layer, layer));
  n += 5;
}
const adaptive = `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@mipmap/ic_launcher_background"/>
    <foreground android:drawable="@mipmap/ic_launcher_foreground"/>
    <monochrome android:drawable="@mipmap/ic_launcher_monochrome"/>
</adaptive-icon>
`;
for (const f of ['ic_launcher.xml', 'ic_launcher_round.xml']) put(join(res, 'mipmap-anydpi-v26', f), adaptive);

// Splash: every drawable*/splash.png Capacitor made, light; the same set under -night, dark.
const splashDirs = readdirSync(res).filter((d) => /^drawable(-(port|land)-\w+)?$/.test(d) && existsSync(join(res, d, 'splash.png')));
for (const d of splashDirs) {
  const [w, h] = pngSize(join(res, d, 'splash.png'));
  put(join(res, d, 'splash.png'), await draw(dataUrl(SPLASH.light.file), w, h, 'cover', SPLASH.light.bg));
  const night = d === 'drawable' ? 'drawable-night' : d.replace(/^drawable-(port|land)/, 'drawable-$1-night');
  put(join(res, night, 'splash.png'), await draw(dataUrl(SPLASH.dark.file), w, h, 'cover', SPLASH.dark.bg));
  n += 2;
}
// Android 12+ draws its own splash (background colour + launcher icon), so give it the brand colours too.
const colors = (bg) => `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <color name="splash_background">${bg}</color>
</resources>
`;
put(join(res, 'values/splash.xml'), colors(SPLASH.light.bg));
put(join(res, 'values-night/splash.xml'), colors(SPLASH.dark.bg));
await browser.close();
console.log(`wrote ${n} PNGs, adaptive icon xml, splash colours (${splashDirs.length} splash densities)`);
