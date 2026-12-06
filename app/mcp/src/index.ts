/**
 * printr-mcp: an MCP server (stdio) for Claude Code. It serves PrintR's tools and runs the Agent link WebSocket
 * that the PrintR app connects to. Logs go to stderr; stdout belongs to MCP.
 */
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { AppBridge, BRIDGE_NAME, BRIDGE_VERSION } from './bridge.ts';
import { DEFAULT_PORT } from './shared/protocol.ts';
import { TOOLS, runTool, type ToolContext } from './tools.ts';

const INSTRUCTIONS = `PrintR makes labels for a REEKON P1L thermal printer (1-bit, 384 dots wide).
Call get_authoring_guide before designing. Check designs with validate_template and render_preview (exact print dots).
App tools (save_template, open_in_app, edit_open_document, print_label…) need the PrintR app open with Settings › Agent link on.
Only print when the user asks: each print uses a real label, and the app asks the user to confirm.`;

export function createServer(ctx: ToolContext): McpServer {
  const server = new McpServer({ name: BRIDGE_NAME, version: BRIDGE_VERSION }, { instructions: INSTRUCTIONS });
  for (const def of TOOLS) {
    server.registerTool(
      def.name,
      {
        title: def.title,
        description: def.description,
        inputSchema: def.input,
        annotations: { title: def.title, readOnlyHint: def.readOnly ?? false, destructiveHint: false, openWorldHint: false },
      },
      (args: Record<string, unknown>) => runTool(def, args, ctx),
    );
  }
  return server;
}

async function main(): Promise<void> {
  const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
  const port = Number(process.env.PRINTR_AGENT_PORT ?? DEFAULT_PORT);
  const log = (m: string) => process.stderr.write(`[printr-mcp] ${m}\n`);
  const bridge = new AppBridge({ port, log });
  await bridge.start();
  const server = createServer({ bridge, repoRoot, libraryRoot: resolve(repoRoot, 'library') });
  await server.connect(new StdioServerTransport());
  log(`ready (${TOOLS.length} tools)`);
  const shutdown = () => void bridge.stop().finally(() => process.exit(0));
  process.stdin.on('close', shutdown);
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e: unknown) => {
    process.stderr.write(`[printr-mcp] fatal: ${(e as Error).stack ?? String(e)}\n`);
    process.exit(1);
  });
}
