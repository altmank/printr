// node run.mjs <exe> <harness.js> <outDir> <mode printer|rust> [dry=1] [tag] [--minimized] [--js-paced]
import { spawnSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
const flags = process.argv.filter((a) => a.startsWith('--'));
const [exe, harness, outDir, mode = 'printer', dry = '1', tag = mode] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const minimized = flags.includes('--minimized'), jsPaced = flags.includes('--js-paced');
const schedule = flags.includes('--default-cadence') ? 'default' : 'plan';
const fixture = (flags.find((f) => f.startsWith('--fixture=')) ?? '--fixture=p1lok').slice(10);
const port = 9445;
// Own WebView2 profile: its own browser process (so the debug port applies) and no clash with an installed PrintR.
// The env var replaces the app's additionalBrowserArgs, so repeat them (background-throttling flags) from tauri.conf.json.
const conf = JSON.parse(readFileSync(new URL('../../../app/desktop/src-tauri/tauri.conf.json', import.meta.url), 'utf8'));
const appArgs = conf.app.windows[0].additionalBrowserArgs ?? '';
const env = { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `${appArgs} --remote-debugging-port=${port}`.trim(), WEBVIEW2_USER_DATA_FOLDER: mkdtempSync(join(tmpdir(), 'printr-gate-')) };
if (dry === '1') env.PRINTR_BLE_DRY = '1';
const child = spawn(exe, [], { env, stdio: 'ignore', detached: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let t;
for (let i = 0; i < 80 && !t; i++) { try { t = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((x) => x.type === 'page'); } catch {} if (!t) await sleep(250); }
const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise((r) => (ws.onopen = r));
let id = 0; const pend = new Map();
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (pend.has(d.id)) { pend.get(d.id)(d); pend.delete(d.id); } };
const ev = (expression) => new Promise((res) => { const my = ++id; pend.set(my, res); ws.send(JSON.stringify({ id: my, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } })); });
await sleep(2500);
const r1 = await ev(readFileSync(harness, 'utf8'));
if (r1.result?.exceptionDetails) console.log('inject error', JSON.stringify(r1.result.exceptionDetails).slice(0, 400));
if (minimized) {
  // Same as the user minimizing the window: WebView2 then marks the page hidden and may throttle timers.
  const ps = `Add-Type -Name W -Namespace U -MemberDefinition '[DllImport(\"user32.dll\")] public static extern bool ShowWindow(IntPtr h, int c);'; $h=(Get-Process -Id ${child.pid}).MainWindowHandle; [U.W]::ShowWindow($h, 6) | Out-Null`;
  spawnSync('powershell', ['-NoProfile', '-Command', ps], { stdio: 'inherit' });
  await sleep(1500);
}
const r = await ev(`p1lTauriHarness({ mode: '${mode}', releaseAfterMs: 2500, jsPaced: ${jsPaced}, fixture: '${fixture}', schedule: '${schedule}' })`);
const v = r.result?.result?.value;
if (!v) { console.log(JSON.stringify(r).slice(0, 800)); } else {
  console.log(v.log.join('\n'));
  // Rust-side trace → core Trace shape, origin = first write start.
  const ev0 = v.rustEvents; const first = ev0.find((e) => e.kind === 'write')?.start ?? 0;
  const shift = (e) => e.kind === 'write' ? { ...e, start: e.start - first, end: e.end - first } : { ...e, t: e.t - first };
  const rustTrace = { source: `tauri-rust-${mode}${dry === '1' ? '-dry' : ''}`, maxChunk: 245, chunkDelayMs: 12, events: ev0.map(shift) };
  writeFileSync(`${outDir}/tauri-${tag}-rust.trace.json`, JSON.stringify(rustTrace, null, 1));
  if (v.trace) writeFileSync(`${outDir}/tauri-${tag}-js.trace.json`, JSON.stringify(v.trace, null, 1));
  const w = rustTrace.events.filter((e) => e.kind === 'write');
  if (v.packets) {
    // Byte- and boundary-exact check against the fixture: each packet chunked on its own at 245.
    const want = v.packets.flatMap((h) => { const out = []; for (let i = 0; i < h.length; i += 490) out.push(h.slice(i, i + 490)); return out; });
    const got = w.map((e) => e.hex);
    const same = want.length === got.length && want.every((h, i) => h === got[i]);
    console.log('fixture exact (bytes + chunk boundaries):', same ? 'YES' : 'NO', `(${got.length} writes, want ${want.length})`);
    if (!same) process.exitCode = 3;
    if (v.at) {
      // Every chunk starts no earlier than first start + at[i] (1 ms slack), and not much later.
      const t0 = w[0].start; let early = 0, late = 0;
      w.forEach((e, i) => { const d = e.start - (t0 + v.at[i]); early = Math.min(early, d); late = Math.max(late, d); });
      console.log(`schedule (${v.at.length} entries, last ${v.at.at(-1).toFixed(1)} ms): earliest ${early.toFixed(2)} ms, latest +${late.toFixed(2)} ms vs plan (early must be >= -1, late <= 5)`);
      if (early < -1 || late > 5 || v.at.length !== w.length) process.exitCode = 4;
    }
  }
  const gaps = w.slice(1).map((e, i) => +(e.start - w[i].end).toFixed(1));
  console.log('writes', w.map((e) => e.len).join(','), '\ngaps', gaps.join(' '), '\nsend ms', (w.at(-1).end - w[0].start).toFixed(1),
    '\nother', rustTrace.events.filter((e) => e.kind !== 'write').map((e) => `${e.kind}${e.by ? ':' + e.by : ''}@${e.t.toFixed(0)}`).join(' '));
}
ws.close();
spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
