# Agent API: Claude Code drives PrintR

Claude Code (on the PC) authors, previews, saves, publishes and prints labels through the running PrintR desktop app.

```
Claude Code ─stdio MCP─ printr-mcp (app/mcp, Node) ═ WebSocket ws://localhost:47878/p1l-agent ═ PrintR desktop app
                         │ renders previews with @p1l/core,                                      │ owns the library,
                         │ reads library/ and the docs                                           │ the designer and the printer
```

## Setup
From the repo root, once:
```
pnpm --dir app/core install
pnpm --dir app/mcp install
claude mcp add printr -- node app/mcp/bin/printr-mcp.mjs
```
Or add this to `.mcp.json` in the repo root. Claude Code asks once to approve it:
```json
{
  "mcpServers": {
    "printr": { "type": "stdio", "command": "node", "args": ["app/mcp/bin/printr-mcp.mjs"] }
  }
}
```

## Use it
1. Open PrintR on the desktop (installed, or `pnpm -C app/desktop dev`).
2. **Settings › Agent link ›** turn on "Let an AI agent on this PC use PrintR". "Agent connected" appears bottom right once Claude Code is running.
3. Ask Claude for a label.

Without the app, the local tools (guide, validate, preview, library, registry) still work.

Only one printr-mcp can hold port 47878. A second Claude Code session's server reports "port in use" in tool errors. Override the port with `PRINTR_AGENT_PORT` (the app must use the same one).

## Tools (`app/mcp/src/tools.ts`)
| Tool | Needs app | What |
|---|---|---|
| `get_authoring_guide` | no | quickstart, schema (app/core/SCHEMA.md), style (library/STYLE.md), icons (library/ICONS.md), edits |
| `validate_template` | no | core `parseTemplate` with library layouts and components; every issue with its path |
| `render_preview` | no* | exact 1-bit print image as PNG (×3, white border); from a template, an id, or the app's open document; `sample` picks a template sample |
| `list_templates`, `get_template` | no* | bundled `library/` read from disk on each call, plus the app's saved labels when connected |
| `list_components`, `search_icons` | no | library components; core icon search (falls back to the ICONS.md picks if the icon index fails to load) |
| `app_status` | yes | screen, open document, library counts, printer |
| `save_template` | yes | validates, then saves to the user's library (`agent` collection); returns a preview |
| `open_in_app`, `navigate` | yes | show a label in the designer or quick print; switch screens |
| `get_open_document`, `edit_open_document` | yes | read and live-edit the designer document; a batch of ops is one undo step |
| `capture_screen` | yes | app screenshot (if the app supports it) |
| `print_label` | yes | prints through the **app's own** printer after the user confirms in the app |
| `list_registry` | no | templates in the registries the user configured (`docs/registry.md`). There is no built-in registry. Sources, in order: the app's enabled Settings › Template sources (sent in `status.registries` over the Agent link), then `PRINTR_REGISTRIES` (comma-separated `owner/name` or https base URLs). With none it says so and lists nothing. `registry` picks one (a configured name or id, `owner/name`, or URL). Ids come back as `registry:<id>`, and every tool that takes an id accepts them (the first registry with that id wins). Files are checked against the index sha256 |
| `publish_template` | no | two steps. Without `confirm` it returns the exact registry file, what was stripped, warnings and a preview. With `confirm: true` plus that call's `confirm_token` it publishes to the configured registry's GitHub repo after core's `registry build`, in a temporary clone that is then deleted. It refuses when no registry is configured; when several are, pass `registry`. A plain https registry is read-only. **The user's own registry** (`mine` on the app's template source, or listed in `PRINTR_MY_REGISTRIES`) keeps field defaults and samples (core `keepValues`; its `registry.json` gets `"keepValues": true`) and commits straight to `main` (fast-forward, needs push access). Other registries get a pull request with filled-in values stripped (core `preparePublish`). `mode: "pr"|"direct"` overrides. Personal data is a warning. Sets `meta.author` (gh login), `license: CC0-1.0`, and `version` (next after the registry's) |

\* uses the app only for saved labels or the open document.

## Wire protocol (`app/mcp/src/shared/protocol.ts`, shared by both ends)
- JSON-RPC 2.0, one WebSocket. The **app connects to the bridge**. The bridge is bound to 127.0.0.1 and refuses (close code 4003) non-loopback peers and browser Origins other than PrintR's own: `http(s)://localhost|127.0.0.1` (Vite dev), `tauri://localhost` and `http(s)://tauri.localhost` (Tauri desktop), `capacitor://localhost`. This stops a website in the user's browser from posing as the app.
- Handshake: the app sends `hello {protocol: 1, app: {kind, name, version, instanceId}}` within 10 s, and the bridge replies `welcome {protocol, bridge, sessionId}`. A different major version gets `VersionMismatch` (1008). A reconnect with the same `instanceId` replaces the old session.
- The bridge then calls `HostMethods`: `status`, `listLabels`, `getLabel`, `saveLabel`, `openLabel`, `getOpenDocument`, `applyEdits`, `navigate`, `captureScreen`, `print`. The app pushes `status` notifications (debounced) when the screen, document, library or printer changes.
- Errors: `ErrorCode` NotFound 1001, InvalidTemplate 1002 (`data` = issues), Declined 1003, PrinterUnavailable 1004, NoOpenDocument 1005, Unsupported 1006, Unauthorized 1007, VersionMismatch 1008, NoApp 1009, Timeout 1010. Tools show them as `NotFound: no label "x"`.
- Timeouts: 15 s default; `print` 180 s (the user confirms on screen); `captureScreen` 30 s.

## In the app (`app/web/src/agent/`)
- `host.ts`: `AgentHost`, which UX implements in `app/web/src/app/agent-host.ts` against the library store, editor store and router.
- `dispatcher.ts`: checks params and maps methods onto AgentHost. `edits.ts` applies `EditOp`s inside one `store.transact` and validates the result; on any failure nothing changes.
- `link.ts`: WebSocket client. Off by default (`printr.agentLink.enabled` in localStorage); reconnects with backoff 1/2/5/10 s.
- `index.ts`: `startAgentLink(host)`, `useAgentLinkState()`, `setAgentLinkEnabled()`, `disconnectAgent()`.

## Edit ops
`replace`, `add`, `update`, `remove`, `move`, `setProps`, `upsertField`, `removeField`, `setValue`, `select`. Details are in `get_authoring_guide` topic `edits`, which is generated from `app/mcp/src/guide.ts`. Pass `base_revision` to refuse an edit if the user changed the document in between.

## Testing the desktop round trip
`cd app/mcp && pnpm exec tsx ../../tools/agent/roundtrip.mts [appUrl] [outDir]` starts a real printr-mcp over stdio and
opens the app in headless Edge with the link on. It then runs save → list → open → live edit → stale/bad edit refused → Ctrl+Z/Ctrl+Y
(one undo step) → preview → navigate, and saves screenshots. It never prints. Point it at a static build
(`vite build --outDir X` + `vite preview --outDir X --bypass-lock`): the dev server reloads whenever a source file changes.
Last passed 2026-12-05, in the web build and in the Tauri exe. For the exe, start it with `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9333` and `WEBVIEW2_USER_DATA_FOLDER=<scratch dir>`, which keeps it apart from your own instance, then run the harness with `PRINTR_CDP=http://127.0.0.1:9333`.

## Safety
- Loopback only, and the link is off until the user turns it on.
- Agent saves go to the `agent` collection. Overwriting a saved label keeps the old version recoverable.
- Publishing to a registry happens only with `confirm: true` and the token from a preview the user saw. A changed file, registry or mode needs a fresh preview. `PRINTR_REGISTRIES` and `PRINTR_MY_REGISTRIES` (comma-separated `owner/name` or URLs) add registries when the app isn't connected.
- Printing always goes through the app: it shows a confirmation sheet (unless the user allowed agent printing for the session) and prints over the app's own BLE connection. The PC never sends print bytes.

## Out of scope
The Claude mobile app driving the phone (it would need a public cloud relay) and Wi-Fi pairing. An optional phone-over-USB link (`adb reverse tcp:47878 tcp:47878`, still loopback) can come after the desktop path.
