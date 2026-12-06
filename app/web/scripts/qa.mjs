// QA gate: build the app, serve it still (no HMR), crawl every reachable screen at desktop and phone
// viewports, click every visible control, and flag dead (nothing changes) or unnamed controls.
// Writes design/qa/web/<viewport>/<screen>.png and design/qa/web/report.md (+ report.json).
//
// Usage: node scripts/qa.mjs [--keep] [--no-build] [--no-crawl] [--routes /,/settings] [--only desktop|phone] [--max 80] [--dark]
// Exit code 1 if any dead or unnamed control is found (so it can gate a MILESTONE).
import { chromium } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { extname, join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';

const here = dirname(fileURLToPath(import.meta.url));
const webDir = resolve(here, '..');
const qaDir = resolve(webDir, '../../design/qa/web'); // this script's own folder; design/qa/<other> belongs to other lanes
const args = process.argv.slice(2);
const flag = (f) => args.includes(f);
const opt = (f, d) => (args.includes(f) ? args[args.indexOf(f) + 1] : d);
const maxPerScreen = Number(opt('--max', 80));
// Each run builds into its own temp dir so parallel runs (several lanes) never delete each other's build.
// --no-build reuses the last build kept with --keep (path in printr-qa-last.txt).
const lastFile = join(tmpdir(), 'printr-qa-last.txt');
const last = existsSync(lastFile) ? readFileSync(lastFile, 'utf8').trim() : '';
const reuse = flag('--no-build') && last && existsSync(join(last, 'index.html'));
const outDir = reuse ? last : mkdtempSync(join(tmpdir(), 'printr-qa-'));
const ownBuild = !reuse;
process.on('exit', () => {
  if (ownBuild && !flag('--keep')) rmSync(outDir, { recursive: true, force: true });
  else if (ownBuild) writeFileSync(lastFile, outDir);
});

// ---------- build + static server ----------
if (ownBuild) {
  console.log('building…');
  const vite = join(webDir, 'node_modules/vite/bin/vite.js');
  const r = spawnSync(process.execPath, [vite, 'build', '--outDir', outDir, '--emptyOutDir', '--logLevel', 'warn'], {
    cwd: webDir,
    stdio: 'inherit',
  });
  if (r.status !== 0) {
    console.error('QA: build failed');
    process.exit(2);
  }
}
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.otf': 'font/otf', '.wasm': 'application/wasm' };
const server = createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  let file = join(outDir, p);
  if (!file.startsWith(outDir) || !existsSync(file) || statSync(file).isDirectory()) file = join(outDir, 'index.html');
  res.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream' });
  res.end(readFileSync(file));
});
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const base = `http://127.0.0.1:${server.address().port}/?mockPrinter=1`;

// ---------- page helpers ----------
const CONTROL = [
  'button',
  'a[href]',
  '[role=button]',
  '[role=tab]',
  '[role=menuitem]',
  '[role=menuitemradio]',
  '[role=menuitemcheckbox]',
  '[role=switch]',
  '[role=checkbox]',
  '[role=radio]',
  '[role=option]',
  '[role=link]',
  'input[type=checkbox]',
  'input[type=radio]',
  'summary',
].join(',');

/** Visible, enabled controls with a stable key (name + role + order), computed in the page. */
async function controls(page) {
  return page.evaluate((SEL) => {
    const vis = (el) => {
      const r = el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) return false;
      const cs = getComputedStyle(el);
      if (cs.visibility === 'hidden' || cs.display === 'none' || Number(cs.opacity) === 0) return false;
      return r.bottom > 0 && r.right > 0 && r.top < innerHeight * 3 && r.left < innerWidth;
    };
    const nameOf = (el) => {
      const lb = el.getAttribute('aria-labelledby');
      const byId = lb ? lb.split(/\s+/).map((id) => document.getElementById(id)?.textContent ?? '').join(' ') : '';
      const lab = el.id ? document.querySelector(`label[for="${CSS.escape(el.id)}"]`)?.textContent : '';
      const wrap = el.closest('label')?.textContent;
      return (el.getAttribute('aria-label') || byId || el.textContent || el.getAttribute('title') || lab || wrap || el.getAttribute('alt') || '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 60);
    };
    const seen = new Map();
    const out = [];
    for (const el of document.querySelectorAll(SEL)) {
      // a control nested in another control is counted once (the outer one)
      if (el.parentElement?.closest(SEL) && !el.matches('[role=menuitem],[role=option],[role=tab],[role=radio]')) continue;
      if (!vis(el) || el.matches(':disabled,[aria-disabled=true],[inert] *')) continue;
      if (el.closest('[role=tooltip],[data-sonner-toaster]')) continue;
      const name = nameOf(el);
      const role = el.getAttribute('role') ?? el.tagName.toLowerCase();
      const k = `${role}|${name}`;
      const n = (seen.get(k) ?? 0) + 1;
      seen.set(k, n);
      el.setAttribute('data-qa', `${k}|${n}`.replace(/[^a-zA-Z0-9]/g, '_'));
      // an already-selected chip/segment/tab is a legitimate no-op when clicked again
      const selected = el.matches('[aria-pressed=true],[aria-checked=true][role=radio],[aria-selected=true],[aria-current=page],[data-state=on][role=radio],[aria-current=true]');
      out.push({ key: `${k}|${n}`, name, role, selected, href: el.getAttribute('href') });
    }
    return out;
  }, CONTROL);
}

/** What the user could notice: URL + DOM (minus tooltips/toasts timers) + scroll + focus-independent state. */
async function signature(page) {
  const s = await page.evaluate(() => {
    const c = document.body.cloneNode(true);
    c.querySelectorAll('[role=tooltip],[data-radix-popper-content-wrapper]:has([role=tooltip]),style,script').forEach((n) => n.remove());
    c.querySelectorAll('[data-qa]').forEach((n) => n.removeAttribute('data-qa'));
    c.querySelectorAll('[style]').forEach((n) => n.removeAttribute('style')); // transient animation inline styles
    // tooltip triggers flip data-state on hover; keep everything else
    c.querySelectorAll('[data-state="delayed-open"],[data-state="instant-open"]').forEach((n) => n.setAttribute('data-state', 'closed'));
    return location.href + '|' + scrollY + '|' + c.innerHTML;
  });
  return createHash('sha1').update(s).digest('hex');
}

const qaId = (key) => key.replace(/[^a-zA-Z0-9]/g, '_');

async function settle(page) {
  await page.waitForLoadState('networkidle').catch(() => {});
  await page.waitForTimeout(250);
}

async function open(page, route) {
  // a hash-only goto keeps the document (and any open sheet); always start from a fresh document
  await page.goto('about:blank');
  await page.goto(`${base}#${route}`);
  await page
    .waitForFunction(() => (document.querySelector('#root')?.textContent ?? '').trim().length > 0, null, { timeout: 15000 })
    .catch(() => {});
  await page.evaluate(() => document.fonts.ready).catch(() => {});
  await settle(page);
}

const slug = (route) => (route === '/' ? 'home' : route.replace(/^\//, '').replace(/[^a-z0-9]+/gi, '-').replace(/-+$/, '')) || 'home';
/** Collapse concrete ids so /edit/my/abc and /edit/my/def count as one screen. */
const screenOf = (route) => route.replace(/^\/(print|edit)\/.+$/, '/$1/:id');

// ---------- crawl ----------
const VIEWPORTS = [
  { id: 'desktop', viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, hasTouch: false, isMobile: false },
  { id: 'phone', viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true },
].filter((v) => !opt('--only') || v.id === opt('--only'));

// Git Bash rewrites a leading "/x" argument into "C:/Program Files/Git/x"; undo that, and accept "settings" too.
const startRoutes = (opt('--routes', '/,/new,/settings') ?? '')
  .split(',')
  .map((r) => r.replace(/^[A-Za-z]:\/.*?\/Git(?=\/|$)/, '') || '/')
  .map((r) => (r.startsWith('/') ? r : `/${r}`));
const report = { when: new Date().toISOString(), viewports: {} };
const browser = await chromium.launch({ channel: 'chrome' });
/** PNG names this script wrote last time, per viewport (from our own report.json). */
const previousShots = (() => {
  try {
    const old = JSON.parse(readFileSync(join(qaDir, 'report.json'), 'utf8'));
    return Object.fromEntries(Object.entries(old.viewports ?? {}).map(([vp, sc]) => [vp, Object.keys(sc).map((k) => `${slug(k)}.png`)]));
  } catch {
    return {};
  }
})();

for (const vp of VIEWPORTS) {
  // Never delete folders: other lanes write under design/qa too. Remove only the PNGs our last report listed.
  for (const name of previousShots[vp.id] ?? []) rmSync(join(qaDir, vp.id, name), { force: true });
  mkdirSync(join(qaDir, vp.id), { recursive: true });
  const ctx = await browser.newContext({ ...vp, colorScheme: flag('--dark') ? 'dark' : 'light', reducedMotion: 'reduce' });
  // native file dialogs (File System Access) don't raise Playwright events: record them as a side effect instead
  await ctx.addInitScript(() => {
    for (const fn of ['showSaveFilePicker', 'showOpenFilePicker', 'showDirectoryPicker']) {
      if (fn in window) window[fn] = async () => { window.__qaSide = true; throw new DOMException('qa', 'AbortError'); };
    }
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(`${page.url()}: ${e.message}`));
  page.on('dialog', (d) => d.dismiss().catch(() => {}));
  const queue = [...startRoutes];
  const screens = new Map(); // screen pattern -> result
  while (queue.length) {
    const route = queue.shift();
    const screen = screenOf(route);
    if (screens.has(screen)) continue;
    const result = { route, controls: 0, dead: [], unnamed: [], navigates: [], errors: [] };
    screens.set(screen, result);
    await open(page, route);
    const errBefore = errors.length;
    await page.screenshot({ path: join(qaDir, vp.id, `${slug(screen)}.png`), fullPage: true });
    const list = (await controls(page)).slice(0, maxPerScreen);
    result.controls = list.length;
    for (const c of list) {
      if (!c.name) result.unnamed.push(`${c.role} #${list.indexOf(c) + 1}`);
      if (c.selected) continue;
      // re-find by key after any reload, scroll it into view, then use real pointer input
      await controls(page);
      const loc = page.locator(`[data-qa="${qaId(c.key)}"]`).first();
      if (!(await loc.count())) continue;
      await loc.scrollIntoViewIfNeeded({ timeout: 2000 }).catch(() => {});
      const box = await loc.boundingBox();
      if (!box) continue;
      const x = box.x + box.width / 2, y = box.y + box.height / 2;
      await page.mouse.move(x, y);
      await page.waitForTimeout(80);
      const before = await signature(page);
      let sideEffect = false;
      const onSide = () => (sideEffect = true);
      page.once('filechooser', onSide);
      page.once('download', onSide);
      page.once('popup', onSide);
      if (vp.hasTouch) await page.touchscreen.tap(x, y);
      else await page.mouse.click(x, y);
      await settle(page);
      page.off('filechooser', onSide);
      page.off('download', onSide);
      page.off('popup', onSide);
      const after = await signature(page);
      if (await page.evaluate(() => { const v = !!window.__qaSide; window.__qaSide = false; return v; })) sideEffect = true;
      const hash = new URL(page.url()).hash.replace(/^#/, '') || '/';
      if (before === after && !sideEffect) {
        // say why when the pointer landed on something else (an overlay, a sticky bar)
        const hit = await page.evaluate(
          ([x, y, id]) => {
            const t = document.querySelector(`[data-qa="${id}"]`);
            const e = document.elementFromPoint(x, y);
            if (!t || !e || t.contains(e)) return '';
            return ` (tap hit ${e.tagName.toLowerCase()}${e.getAttribute('aria-label') ? ` "${e.getAttribute('aria-label')}"` : ''}.${String(e.className).split(' ')[0]})`;
          },
          [x, y, qaId(c.key)],
        );
        result.dead.push(`${c.name || c.role} [${c.role}]${hit}`);
        continue;
      }
      if (hash !== route) {
        result.navigates.push(`${c.name} → ${hash}`);
        if (!flag('--no-crawl') && !screens.has(screenOf(hash)) && !queue.some((q) => screenOf(q) === screenOf(hash))) queue.push(hash);
      }
      await open(page, route); // reset state for the next control
    }
    result.errors = errors.slice(errBefore);
    process.stdout.write(`${vp.id} ${screen}: ${result.controls} controls, ${result.dead.length} dead, ${result.unnamed.length} unnamed\n`);
  }
  report.viewports[vp.id] = Object.fromEntries(screens);
  await ctx.close();
}
await browser.close();
server.close();

// ---------- report ----------
writeFileSync(join(qaDir, 'report.json'), JSON.stringify(report, null, 2));
let md = `# QA report\n\n${report.when} · \`node app/web/scripts/qa.mjs\`\n\n`;
let problems = 0;
for (const [vp, screens] of Object.entries(report.viewports)) {
  md += `## ${vp}\n\n| Screen | Controls | Dead | Unnamed | Errors |\n|---|---|---|---|---|\n`;
  for (const [screen, r] of Object.entries(screens)) {
    md += `| [${screen}](${vp}/${slug(screen)}.png) | ${r.controls} | ${r.dead.length} | ${r.unnamed.length} | ${r.errors.length} |\n`;
    problems += r.dead.length + r.unnamed.length + r.errors.length;
  }
  for (const [screen, r] of Object.entries(screens)) {
    if (!r.dead.length && !r.unnamed.length && !r.errors.length) continue;
    md += `\n**${screen}**\n`;
    for (const d of r.dead) md += `- dead: ${d}\n`;
    for (const u of r.unnamed) md += `- unnamed: ${u}\n`;
    for (const e of r.errors) md += `- error: ${e.slice(0, 200)}\n`;
  }
  md += '\n';
}
md += problems ? `**${problems} problem(s).**\n` : '**Clean: no dead or unnamed controls, no page errors.**\n';
writeFileSync(join(qaDir, 'report.md'), md);
console.log(`\n${problems ? `${problems} problem(s)` : 'clean'} → design/qa/web/report.md`);
process.exit(problems ? 1 : 0);
