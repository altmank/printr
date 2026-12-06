// node run.mjs <exe> <harness.js> <outDir> <mode printer|rust> [dry=1]
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
const [exe, harness, outDir, mode = 'printer', dry = '1'] = process.argv.slice(2);
const port = 9445;
const env = { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port}` };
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
const r = await ev(`p1lTauriHarness({ mode: '${mode}', releaseAfterMs: 2500 })`);
const v = r.result?.result?.value;
if (!v) { console.log(JSON.stringify(r).slice(0, 800)); } else {
  console.log(v.log.join('\n'));
  // Rust-side trace → core Trace shape, origin = first write start.
  const ev0 = v.rustEvents; const first = ev0.find((e) => e.kind === 'write')?.start ?? 0;
  const shift = (e) => e.kind === 'write' ? { ...e, start: e.start - first, end: e.end - first } : { ...e, t: e.t - first };
  const rustTrace = { source: `tauri-rust-${mode}${dry === '1' ? '-dry' : ''}`, maxChunk: 245, chunkDelayMs: 12, events: ev0.map(shift) };
  writeFileSync(`${outDir}/tauri-${mode}-rust.trace.json`, JSON.stringify(rustTrace, null, 1));
  if (v.trace) writeFileSync(`${outDir}/tauri-${mode}-js.trace.json`, JSON.stringify(v.trace, null, 1));
  const w = rustTrace.events.filter((e) => e.kind === 'write');
  const gaps = w.slice(1).map((e, i) => +(e.start - w[i].end).toFixed(1));
  console.log('writes', w.map((e) => e.len).join(','), '\ngaps', gaps.join(' '), '\nsend ms', (w.at(-1).end - w[0].start).toFixed(1),
    '\nother', rustTrace.events.filter((e) => e.kind !== 'write').map((e) => `${e.kind}${e.by ? ':' + e.by : ''}@${e.t.toFixed(0)}`).join(' '));
}
ws.close();
spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
