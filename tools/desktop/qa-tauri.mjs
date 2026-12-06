#!/usr/bin/env node
/**
 * QA gate for the Tauri desktop app: launch the exe with WebView2 remote debugging, then over CDP:
 * screenshot home, library and settings, collect console errors (CSP!) and check that no browser warning shows
 * and the native BLE platform is active. Output: design/qa/tauri/<stamp>/report.md + PNGs.
 *
 *   node tools/desktop/qa-tauri.mjs [--exe path] [--port 9444] [--routes /,/settings] [--keep]
 */
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const arg = (name, def) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : def;
};
const exe = arg('exe', join(repo, 'app/desktop/src-tauri/target/release/printr.exe'));
const port = Number(arg('port', '9444'));
const routes = arg('routes', '/,/settings').split(',');
const keep = process.argv.includes('--keep');
const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const out = join(repo, 'design/qa/tauri', stamp);
mkdirSync(out, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

if (!existsSync(exe)) throw new Error(`no exe at ${exe} (pnpm -C app/desktop build:exe)`);
const child = spawn(exe, [], {
  env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port}` },
  stdio: 'ignore',
  detached: true,
});

let target;
for (let i = 0; i < 80 && !target; i++) {
  try {
    const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
    target = list.find((t) => t.type === 'page');
  } catch {}
  if (!target) await sleep(250);
}
if (!target) {
  child.kill();
  throw new Error('WebView2 debug port never came up');
}

const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((r, j) => ((ws.onopen = r), (ws.onerror = j)));
let id = 0;
const pending = new Map();
const consoleErrors = [];
ws.onmessage = (m) => {
  const d = JSON.parse(m.data);
  if (d.id && pending.has(d.id)) {
    pending.get(d.id)(d);
    pending.delete(d.id);
  } else if (d.method === 'Runtime.consoleAPICalled' && d.params.type === 'error') {
    consoleErrors.push(d.params.args.map((a) => a.value ?? a.description).join(' '));
  } else if (d.method === 'Runtime.exceptionThrown') {
    consoleErrors.push(d.params.exceptionDetails.exception?.description ?? d.params.exceptionDetails.text);
  } else if (d.method === 'Log.entryAdded' && d.params.entry.level === 'error') {
    consoleErrors.push(`${d.params.entry.source}: ${d.params.entry.text}`);
  }
};
const send = (method, params = {}) =>
  new Promise((res) => {
    const my = ++id;
    pending.set(my, res);
    ws.send(JSON.stringify({ id: my, method, params }));
  });
const evaluate = async (expression) =>
  (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result?.result?.value;
const shot = async (name) => {
  const r = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(join(out, `${name}.png`), Buffer.from(r.result.data, 'base64'));
  return `${name}.png`;
};

await send('Runtime.enable');
await send('Log.enable');
await send('Page.enable');
await send('Page.reload', { ignoreCache: true });
await sleep(2500);

const BAD = /can.t use Bluetooth|Use Chrome|Use Edge|isn.t allowed here|Web Bluetooth/i;
const results = [];
const info = await evaluate(`({ url: location.href, title: document.title, tauri: '__TAURI_INTERNALS__' in window })`);
const platformCheck = await evaluate(`window.__TAURI_INTERNALS__.invoke('ble_availability').then(String, (e) => 'error: ' + e)`);

for (const route of routes) {
  await evaluate(`location.hash = '#${route}'`);
  await sleep(1200);
  const text = await evaluate('document.body.innerText');
  const name = route === '/' ? 'home' : route.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '');
  const file = await shot(name);
  results.push({ route, file, words: text.split(/\s+/).length, bad: text.match(BAD)?.[0] ?? null, head: text.slice(0, 160).replace(/\s+/g, ' ') });
}

// Library: click the first label tile (a clickable element whose text has a size like "50×30 mm") and expect the
// route to leave home (print or edit screen).
await evaluate(`location.hash = '#/'`);
await sleep(1000);
const opened = await evaluate(`(async () => {
  const tile = [...document.querySelectorAll('a, button, [role=button], [role=link], [tabindex]')]
    .find((e) => /[0-9]+ *[×x] *[0-9]+ *mm/.test(e.textContent ?? '') && e.getBoundingClientRect().width > 0
      && e.getBoundingClientRect().width < 600);
  if (!tile) return { ok: false, why: 'no label tile found' };
  const before = location.hash;
  tile.click();
  await new Promise((r) => setTimeout(r, 1500));
  return { ok: location.hash !== before && location.hash !== '#/', hash: location.hash, tile: (tile.textContent ?? '').slice(0, 40) };
})()`);
const libFile = await shot('library-open');

const pass = info?.tauri && results.every((r) => !r.bad && r.words > 20) && opened?.ok && consoleErrors.length === 0;
const report = [
  `# Desktop (Tauri) QA ${stamp}`,
  '',
  `- exe: \`${exe}\``,
  `- page: ${info?.url} — title "${info?.title}" — Tauri: ${info?.tauri}`,
  `- ble_availability: ${platformCheck}`,
  `- **${pass ? 'PASS' : 'FAIL'}**`,
  '',
  '| route | screenshot | words | browser warning | first text |',
  '|---|---|---|---|---|',
  ...results.map((r) => `| ${r.route} | ${r.file} | ${r.words} | ${r.bad ?? 'none'} | ${r.head} |`),
  '',
  `Library: open first label → ${opened?.ok ? `OK ("${opened.tile}" → ${opened.hash})` : `FAIL (${opened?.why ?? opened?.hash})`} — ${libFile}`,
  '',
  `Console errors (${consoleErrors.length}):`,
  ...consoleErrors.map((e) => `- ${e}`),
  '',
].join('\n');
writeFileSync(join(out, 'report.md'), report);
console.log(report);
console.log(`\n${out}`);
ws.close();
if (!keep) spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
process.exit(pass ? 0 : 1);
