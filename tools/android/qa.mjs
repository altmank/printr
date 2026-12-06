#!/usr/bin/env node
// On-device QA for the PrintR Android app: launch, screenshot each route, tap every visible control, flag dead taps.
//
//   node tools/android/qa.mjs [--build] [--serial X] [--routes /,/new,/settings] [--max-taps 40] [--out DIR]
//
// From Git Bash, prefix MSYS_NO_PATHCONV=1 when passing --routes, or "/" turns into a Windows path.
// --build runs tools/android/build.ps1 -Install first (current web code). Without it, the installed APK is tested.
// A "control" is anything uiautomator reports as clickable inside the app, plus DOM elements that look tappable
// (button, a, input, role=button…, cursor:pointer) read over the WebView's DevTools socket. Before each tap the route
// is reloaded, so every tap starts from the same state. A tap counts as live if the screen changes (beyond pixels that
// change by themselves), the route changes, or another app/window takes focus. Everything else is DEAD.
// Output: <out>/<timestamp>/report.md + report.json + PNGs. Default out: design/qa/android.
// Never prints: there is no BLE write path here, but a tap on a Print button will try. Use --skip "Print" (a regex
// matched against control labels) when a printer is in range; it defaults to /\bprint\b/i.
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';

const repo = resolve(import.meta.dirname, '../..');
const APP = 'tools.printr.app';
const args = parseArgs(process.argv.slice(2));
const routes = (args.routes ?? '/,/new,/settings').split(',').map((r) => r.trim()).filter(Boolean);
const maxTaps = Number(args['max-taps'] ?? 40);
const skip = new RegExp(args.skip ?? '\\bprint\\b', 'i');
const now = new Date(), p2 = (n) => String(n).padStart(2, '0');
const stamp = `${now.getFullYear()}${p2(now.getMonth() + 1)}${p2(now.getDate())}-${p2(now.getHours())}${p2(now.getMinutes())}${p2(now.getSeconds())}`;
const outDir = resolve(repo, args.out ?? 'design/qa/android', stamp);
const CDP_PORT = Number(args.port ?? 9339);
mkdirSync(outDir, { recursive: true });

// ---------- adb ----------
const serial = args.serial ?? pickDevice();
function sh(cmd, argv, opts = {}) {
  const r = spawnSync(cmd, argv, { maxBuffer: 256 << 20, encoding: opts.binary ? 'buffer' : 'utf8', ...opts });
  if (r.status !== 0 && !opts.allowFail) throw new Error(`${cmd} ${argv.join(' ')}: ${r.stderr || r.stdout}`);
  return r.stdout;
}
const adb = (...a) => sh('adb', ['-s', serial, ...a]);
const adbBin = (...a) => sh('adb', ['-s', serial, ...a], { binary: true });
function pickDevice() {
  const online = sh('adb', ['devices']).split('\n').map((l) => l.trim().split(/\s+/)).filter((p) => p[1] === 'device');
  if (online.length !== 1) throw new Error(`need exactly one online device, found ${online.length}; pass --serial`);
  return online[0][0];
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- screen ----------
/** Raw RGBA screencap: { w, h, px } (no PNG round trip, so diffs are cheap). */
function grab() {
  const b = adbBin('exec-out', 'screencap');
  const w = b.readUInt32LE(0), h = b.readUInt32LE(4);
  return { w, h, px: b.subarray(b.length - w * h * 4) };
}
const STEP = 2; // diff every 2nd pixel in each direction
function diffMask(a, b) {
  const m = new Uint8Array(Math.ceil(a.w / STEP) * Math.ceil(a.h / STEP));
  let i = 0;
  for (let y = 0; y < a.h; y += STEP) for (let x = 0; x < a.w; x += STEP, i++) {
    const o = (y * a.w + x) * 4;
    const d = Math.abs(a.px[o] - b.px[o]) + Math.abs(a.px[o + 1] - b.px[o + 1]) + Math.abs(a.px[o + 2] - b.px[o + 2]);
    if (d > 48) m[i] = 1;
  }
  return m;
}
/** Fraction of pixels that differ, ignoring the status bar and pixels in `noise` (changing on their own). */
function changed(a, b, noise) {
  const m = diffMask(a, b), cols = Math.ceil(a.w / STEP), top = Math.round((a.h * 0.05) / STEP);
  let n = 0, total = 0;
  for (let i = top * cols; i < m.length; i++) { if (noise?.[i]) continue; total++; n += m[i]; }
  return n / total;
}
/** Downscaled PNG (factor k) of a grab, with an optional red tap marker. */
function png(g, k, mark) {
  const w = Math.floor(g.w / k), h = Math.floor(g.h / k), raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0;
    for (let x = 0; x < w; x++) {
      const s = ((y * k) * g.w + x * k) * 4, d = y * (w * 4 + 1) + 1 + x * 4;
      let [r, gg, bb] = [g.px[s], g.px[s + 1], g.px[s + 2]];
      if (mark) { const dx = x * k - mark.x, dy = y * k - mark.y, rr = dx * dx + dy * dy; if (rr < 900 && rr > 450) [r, gg, bb] = [230, 20, 20]; }
      raw[d] = r; raw[d + 1] = gg; raw[d + 2] = bb; raw[d + 3] = 255;
    }
  }
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]), crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
async function settle(maxMs = 3000) {
  let prev = grab();
  for (let t = 0; t < maxMs; t += 250) {
    await sleep(250);
    const cur = grab();
    if (changed(prev, cur) < 0.0005) return cur;
    prev = cur;
  }
  return prev;
}

// ---------- uiautomator ----------
function dumpUi() {
  for (let i = 0; i < 3; i++) {
    const out = adb('shell', 'uiautomator', 'dump', '/sdcard/printr-qa.xml');
    if (/dumped/.test(out)) return adb('exec-out', 'cat', '/sdcard/printr-qa.xml');
  }
  return '';
}
function uiControls(xml, screen) {
  const out = [];
  for (const [n] of xml.matchAll(/<node [^>]*?>/g)) {
    const a = (k) => n.match(new RegExp(` ${k}="([^"]*)"`))?.[1] ?? '';
    if (a('package') !== APP || !(a('clickable') === 'true' || a('checkable') === 'true')) continue;
    const [x1, y1, x2, y2] = (a('bounds').match(/\d+/g) ?? []).map(Number);
    const w = x2 - x1, h = y2 - y1;
    if (w < 24 || h < 24 || w * h > screen.w * screen.h * 0.6 || y2 > screen.h || y1 < 0) continue;
    const label = unescape(a('text') || a('content-desc') || a('resource-id') || a('class').split('.').pop());
    out.push({ src: 'ui', label, cls: a('class').split('.').pop(), x: Math.round((x1 + x2) / 2), y: Math.round((y1 + y2) / 2), box: [x1, y1, x2, y2] });
  }
  return out;
}
const unescape = (s) => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#10;/g, ' ');

// ---------- WebView DevTools ----------
let ws, msgId = 0;
const pending = new Map(), events = [];
async function cdpConnect() {
  const pid = adb('shell', 'pidof', APP).trim();
  if (!pid) throw new Error('app not running');
  sh('adb', ['-s', serial, 'forward', '--remove', `tcp:${CDP_PORT}`], { allowFail: true });
  adb('forward', `tcp:${CDP_PORT}`, `localabstract:webview_devtools_remote_${pid}`);
  let page;
  for (let i = 0; i < 40 && !page; i++) {
    try { page = (await (await fetch(`http://localhost:${CDP_PORT}/json`)).json()).find((p) => p.type === 'page'); } catch { /* not up yet */ }
    if (!page) await sleep(250);
  }
  if (!page) throw new Error('no WebView page over DevTools');
  ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  ws.onmessage = (m) => {
    const msg = JSON.parse(m.data);
    if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); return; }
    if (msg.method === 'Runtime.exceptionThrown') events.push('exception: ' + (msg.params.exceptionDetails.exception?.description ?? msg.params.exceptionDetails.text).split('\n')[0]);
    if (msg.method === 'Runtime.consoleAPICalled' && ['error', 'assert'].includes(msg.params.type)) events.push('console.error: ' + msg.params.args.map((a) => a.value ?? a.description ?? '').join(' ').slice(0, 300));
  };
  await cdp('Runtime.enable');
}
function cdp(method, params = {}) {
  const id = ++msgId;
  ws.send(JSON.stringify({ id, method, params }));
  return new Promise((r) => pending.set(id, r));
}
async function js(expression) {
  const r = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? 'eval failed');
  return r.result?.result?.value;
}
async function goto(route) {
  await js(`location.replace(location.pathname + '#${route}'); location.reload(); true`).catch(() => {});
  await sleep(400);
  for (let i = 0; i < 40; i++) { try { if ((await js('document.readyState')) === 'complete') break; } catch { /* reloading */ } await sleep(150); }
}
/** Tappable-looking DOM elements, in screen pixels. Topmost element per pointer chain. */
async function domControls(screen, webTop) {
  const list = await js(`(() => {
    const sel = 'button,a[href],input,select,textarea,summary,[role=button],[role=link],[role=tab],[role=checkbox],[role=switch],[role=menuitem],[role=option],[tabindex]:not([tabindex="-1"])';
    const ptr = (el) => el && getComputedStyle(el).cursor === 'pointer';
    const out = [];
    for (const el of document.querySelectorAll('body *')) {
      const own = el.matches(sel);
      if (!own && !(ptr(el) && !ptr(el.parentElement))) continue;
      if (!own && el.closest(sel) !== null && el.closest(sel) !== el) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 8 || r.height < 8 || r.bottom <= 0 || r.top >= innerHeight || r.right <= 0 || r.left >= innerWidth) continue;
      const cx = Math.min(Math.max(r.left + r.width / 2, 1), innerWidth - 1), cy = Math.min(Math.max(r.top + r.height / 2, 1), innerHeight - 1);
      const hit = document.elementFromPoint(cx, cy);
      if (!hit || !(hit === el || el.contains(hit))) continue;
      const label = (el.getAttribute('aria-label') || el.innerText || el.getAttribute('title') || el.getAttribute('placeholder') || el.getAttribute('alt') || el.tagName).trim().replace(/\\s+/g, ' ').slice(0, 50);
      out.push({ label, tag: el.tagName.toLowerCase(), cx, cy, box: [r.left, r.top, r.right, r.bottom] });
    }
    return { out, iw: innerWidth };
  })()`);
  const k = screen.w / list.iw;
  return list.out.map((c) => ({ src: 'dom', label: c.label, cls: c.tag, x: Math.round(c.cx * k), y: Math.round(webTop + c.cy * k), box: c.box.map((v, i) => Math.round(i % 2 ? webTop + v * k : v * k)) }))
    .filter((c) => c.y < screen.h - 8);
}
function merge(a, b) {
  const out = [...a];
  for (const c of b) if (!out.some((o) => Math.abs(o.x - c.x) < 24 && Math.abs(o.y - c.y) < 24)) out.push(c);
  return out.sort((p, q) => p.y - q.y || p.x - q.x);
}
const focus = () => adb('shell', 'dumpsys', 'window').match(/mCurrentFocus=Window\{\S+ \S+ ([^}\s]+)/)?.[1] ?? '?';
const imeShown = () => /mInputShown=true/.test(adb('shell', 'dumpsys', 'input_method'));

// ---------- run ----------
if (args.build) {
  console.log('building + installing (build.ps1 -Install)...');
  sh('powershell', ['-NoProfile', '-File', join(repo, 'tools/android/build.ps1'), '-Install', '-Serial', serial], { stdio: 'inherit' });
}
adb('shell', 'am', 'force-stop', APP);
adb('shell', 'am', 'start', '-n', `${APP}/.MainActivity`);
await sleep(1500);
await cdpConnect();
const buildInfo = await js(`fetch('build-info.json').then((r) => r.ok ? r.json() : null).catch(() => null)`);
const device = `${adb('shell', 'getprop', 'ro.product.model').trim()} (Android ${adb('shell', 'getprop', 'ro.build.version.release').trim()})`;
const first = await settle();
const screen = { w: first.w, h: first.h };
console.log(`device ${device} ${screen.w}x${screen.h}, bundle ${JSON.stringify(buildInfo)}, out ${relative(repo, outDir)}`);

const report = { stamp, device, buildInfo, routes: [] };
for (const route of routes) {
  const name = route === '/' ? 'home' : route.replace(/[^\w-]+/g, '_').replace(/^_|_$/g, '');
  await goto(route);
  events.length = 0;
  const base = await settle();
  const shot = `${name}.png`;
  writeFileSync(join(outDir, shot), png(base, 2));
  const xml = dumpUi();
  writeFileSync(join(outDir, `${name}.ui.xml`), xml);
  const webTop = Number(xml.match(/class="android\.webkit\.WebView"[^>]*bounds="\[\d+,(\d+)\]/)?.[1] ?? 0);
  const controls = merge(uiControls(xml, screen), await domControls(screen, webTop)).slice(0, maxTaps);
  const r = { route, shot, loadErrors: [...events], controls: [] };
  console.log(`\n${route}: ${controls.length} controls`);
  for (const [i, c] of controls.entries()) {
    if (skip.test(c.label)) { r.controls.push({ ...c, result: 'skipped' }); console.log(`  - ${c.label}: skipped`); continue; }
    await goto(route);
    const b1 = await settle(2000);
    await sleep(300);
    const noise = diffMask(b1, grab());
    events.length = 0;
    const hashBefore = await js('location.hash');
    adb('shell', 'input', 'tap', String(c.x), String(c.y));
    await sleep(1000);
    const win = focus();
    const after = grab();
    let hashAfter = null;
    try { hashAfter = await js('location.hash'); } catch { /* page navigating */ }
    const frac = changed(b1, after, noise);
    const left = !win.startsWith(`${APP}/`);
    const result = left ? `opened ${win}` : hashAfter !== hashBefore ? `navigated to ${hashAfter}` : frac > 0.0015 ? `changed ${(frac * 100).toFixed(1)}%` : 'DEAD';
    const file = `${name}-${String(i).padStart(2, '0')}.png`;
    writeFileSync(join(outDir, file), png(after, 3, c));
    r.controls.push({ ...c, result, dead: result === 'DEAD', file, errors: [...events] });
    console.log(`  ${result === 'DEAD' ? '✗' : '✓'} ${c.label} (${c.src}:${c.cls}) → ${result}${events.length ? ' [' + events.length + ' errors]' : ''}`);
    if (left) { adb('shell', 'input', 'keyevent', '4'); await sleep(600); if (!focus().startsWith(`${APP}/`)) { adb('shell', 'am', 'start', '-n', `${APP}/.MainActivity`); await sleep(1200); } }
    if (imeShown()) { adb('shell', 'input', 'keyevent', '4'); await sleep(300); }
  }
  report.routes.push(r);
}
ws.close();

// ---------- report ----------
const all = report.routes.flatMap((r) => r.controls);
const dead = all.filter((c) => c.dead), errs = all.filter((c) => c.errors?.length);
let md = `# Android QA ${stamp}\n\n- Device: ${device}, ${screen.w}×${screen.h}\n- Bundle: ${buildInfo ? `commit ${buildInfo.commit}${buildInfo.dirtyFiles ? ` + ${buildInfo.dirtyFiles} uncommitted files` : ''}, built ${buildInfo.builtAt}` : 'no build-info.json (built before build.ps1 stamped bundles)'}\n`;
md += `- **${all.length} controls tapped on ${routes.length} routes: ${dead.length} dead, ${errs.length} with JS errors, ${all.filter((c) => c.result === 'skipped').length} skipped** (skip pattern ${skip})\n`;
md += `- Covers only what is on screen without scrolling. Each tap starts from a fresh reload of the route.\n`;
for (const r of report.routes) {
  md += `\n## \`#${r.route}\`\n\n![${r.route}](${r.shot})\n\n`;
  if (r.loadErrors.length) md += `Errors while loading: ${r.loadErrors.map((e) => '`' + e + '`').join(', ')}\n\n`;
  md += `| # | Control | Kind | Result | After |\n|---|---|---|---|---|\n`;
  for (const [i, c] of r.controls.entries()) {
    md += `| ${i} | ${c.label.replace(/\|/g, '\\|')} | ${c.src}:${c.cls} | ${c.dead ? '**DEAD**' : c.result}${c.errors?.length ? `<br>⚠ ${c.errors.map((e) => e.replace(/\|/g, '\\|')).join('<br>')}` : ''} | ${c.file ? `[png](${c.file})` : ''} |\n`;
  }
}
writeFileSync(join(outDir, 'report.json'), JSON.stringify(report, null, 2));
writeFileSync(join(outDir, 'report.md'), md);
console.log(`\n${all.length} taps, ${dead.length} dead, ${errs.length} with errors → ${relative(repo, join(outDir, 'report.md'))}`);
process.exit(0);

function parseArgs(a) {
  const o = {};
  for (let i = 0; i < a.length; i++) {
    if (!a[i].startsWith('--')) continue;
    const k = a[i].slice(2), v = a[i + 1];
    if (v === undefined || v.startsWith('--')) o[k] = true; else { o[k] = v; i++; }
  }
  return o;
}
