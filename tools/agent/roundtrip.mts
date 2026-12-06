/**
 * Desktop round trip (M4): a real printr-mcp over stdio, driven by an MCP client, with the real PrintR web app in
 * headless Chromium connected over the Agent link. Never prints.
 *
 *   cd app/mcp && pnpm exec tsx ../../tools/agent/roundtrip.mts [appUrl] [outDir]
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const repo = resolve(import.meta.dirname, '../..');
const appUrl = process.argv[2] ?? 'http://localhost:5173/';
const out = resolve(process.argv[3] ?? join(repo, 'tools/agent/out'));
mkdirSync(out, { recursive: true });
// Deps live in the app packages, not here.
const { chromium } = createRequire(join(repo, 'app/web/package.json'))('@playwright/test') as typeof import('@playwright/test');
const fromMcp = (spec: string) => import(pathToFileURL(createRequire(join(repo, 'app/mcp/package.json')).resolve(spec)).href);
const { Client } = await fromMcp('@modelcontextprotocol/sdk/client/index.js');
const { StdioClientTransport } = await fromMcp('@modelcontextprotocol/sdk/client/stdio.js');

type Part = { type: string; text?: string; data?: string };
const client = new Client({ name: 'roundtrip', version: '0' });
await client.connect(new StdioClientTransport({ command: process.execPath, args: [join(repo, 'app/mcp/bin/printr-mcp.mjs')], stderr: 'inherit' }));

let step = 0;
async function tool(name: string, args: Record<string, unknown> = {}, quiet = false): Promise<{ ok: boolean; text: string }> {
  const r = await client.callTool({ name, arguments: args });
  const parts = r.content as Part[];
  const text = parts.filter((p) => p.type === 'text').map((p) => p.text).join('\n');
  parts.filter((p) => p.type === 'image').forEach((p, i) => writeFileSync(join(out, `${String(++step).padStart(2, '0')}-${name}${i ? `-${i}` : ''}.png`), Buffer.from(p.data!, 'base64')));
  if (!quiet) console.log(`\n▶ ${name} ${JSON.stringify(args).slice(0, 160)}\n${r.isError ? '✗ ' : '✓ '}${text.slice(0, 700)}`);
  return { ok: r.isError !== true, text };
}

// PRINTR_CDP=http://127.0.0.1:9333 attaches to a running app's WebView2 instead (the Tauri exe started with
// WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9333); appUrl is ignored then.
const cdp = process.env.PRINTR_CDP;
const browser = cdp
  ? await chromium.connectOverCDP(cdp)
  : await chromium.launch({ channel: process.env.PRINTR_BROWSER ?? 'msedge' }); // installed Edge: no browser download
const page = cdp
  ? browser.contexts()[0]!.pages()[0]!
  : await browser.newPage({ viewport: { width: 1280, height: 800 } });
page.on('console', (m) => { if (m.type() === 'error' || /agent/i.test(m.text())) console.log(`  [app ${m.type()}] ${m.text()}`); });
const shot = async (name: string) => page.screenshot({ path: join(out, `${String(++step).padStart(2, '0')}-app-${name}.png`) });
let failed = 0;
const check = (cond: boolean, what: string) => { if (!cond) { failed++; console.log(`  ✗ CHECK FAILED: ${what}`); } else console.log(`  ✓ ${what}`); };

try {
  if (!cdp) await page.goto(appUrl);
  await page.evaluate(() => localStorage.setItem('printr.agentLink.enabled', '1'));
  await page.reload();
  let status = { ok: false, text: '' };
  for (let i = 0; i < 40 && !status.ok; i++) {
    status = await tool('app_status', {}, true);
    if (!status.ok) await page.waitForTimeout(500);
  }
  console.log(`\n▶ app_status\n${status.text.slice(0, 600)}`);
  check(status.ok, 'app connected over the Agent link');
  await shot('connected');

  const template = {
    schema: 'p1l-template/1', id: 'agent/roundtrip', name: 'Agent round trip', category: 'basics',
    media: { size: '30x50' },
    fields: [{ id: 'code', type: 'text', label: 'Code', default: 'RT-001' }],
    elements: [
      { id: 'title', type: 'text', text: 'ROUND TRIP', x: 8, y: 8, w: 368, h: 60, size: 40, weight: 700 },
      { id: 'code', type: 'text', text: '{code}', x: 8, y: 90, w: 368, h: 100, size: 72 },
    ],
  };
  const saved = await tool('save_template', { template });
  const id = /label (\S+) in/.exec(saved.text)?.[1];
  check(saved.ok && !!id, `saved as ${id}`);
  const listed = await tool('list_templates', { source: 'saved', query: 'round trip' });
  check(listed.text.includes(id ?? '\0'), 'saved label listed');
  const opened = await tool('open_in_app', { id, screen: 'edit' });
  check(opened.ok, 'opened in the designer');
  await page.waitForTimeout(800);
  await shot('designer-open');
  const doc = await tool('get_open_document', { preview: false });
  check(doc.ok && doc.text.includes('Agent round trip'), 'open document is the saved label');
  const rev = Number(/revision (\d+)/.exec(doc.text)?.[1] ?? 0);
  const edited = await tool('edit_open_document', {
    label: 'Agent: bigger code, add rule',
    base_revision: rev,
    ops: [
      { op: 'update', id: 'code', set: { size: 96 } },
      { op: 'add', element: { id: 'rule', type: 'line', x1: 8, y1: 78, x2: 376, y2: 78, stroke: 3 } },
      { op: 'select', ids: ['code'] },
    ],
  });
  check(edited.ok && /revision (\d+)/.exec(edited.text)?.[1] !== String(rev), 'live edit applied (new revision)');
  await page.waitForTimeout(800);
  await shot('designer-edited');
  const stale = await tool('edit_open_document', { base_revision: rev, ops: [{ op: 'remove', id: 'rule' }], preview: false });
  check(!stale.ok, 'stale base_revision refused');
  const bad = await tool('edit_open_document', { ops: [{ op: 'update', id: 'nope', set: { size: 1 } }], preview: false });
  check(!bad.ok, 'bad op refused, nothing changed');
  // An agent edit is one undo step in the app.
  await page.mouse.click(660, 700); // empty canvas: gives the designer keyboard focus
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(400);
  const undone = await tool('get_open_document', { preview: false }, true);
  check(!undone.text.includes('"rule"') && undone.text.includes('"size": 72'), 'Ctrl+Z in the app undoes the whole agent edit in one step');
  await page.keyboard.press('Control+y');
  await page.waitForTimeout(400);
  const redone = await tool('get_open_document', { preview: false }, true);
  check(redone.text.includes('"rule"'), 'Ctrl+Y redoes it');
  const prev = await tool('render_preview', { open_document: true });
  check(prev.ok && prev.text.includes('384 × 240'), 'preview of the open document');
  const nav = await tool('navigate', { screen: 'home' });
  check(nav.ok, 'navigated home');
  await page.waitForTimeout(500);
  await shot('home');
  await tool('capture_screen', {});
} finally {
  await browser.close();
  await client.close();
}
console.log(`\n${failed ? `${failed} check(s) FAILED` : 'ALL CHECKS PASSED'}. Screenshots in ${out}`);
process.exit(failed ? 1 : 0);
