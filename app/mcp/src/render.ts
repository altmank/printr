/**
 * Local previews: render with @p1l/core in Node (the same renderer the app prints with) and encode the exact 1-bit
 * print image as an upscaled PNG. Works with no app connected.
 */
import { render } from '../../core/src/render/render.ts';
import type { FieldValues } from '../../core/src/schema/fields.ts';
import type { Component, Layout, Template } from '../../core/src/schema/template.ts';
import type { AssetResolver, CanvasFactory } from '../../core/src/render/canvas.ts';
import type { FontFileResolver } from '../../core/src/fonts/load.ts';
import type { LayoutResult } from '../../core/src/layout/layout.ts';
import type { TextReport } from '../../core/src/render/text.ts';
import { AgentError, ErrorCode } from './shared/protocol.ts';
import { bitmapToPng } from './png.ts';

export interface Preview {
  readonly png: Uint8Array;
  readonly width: number;
  readonly height: number;
  /** The print bitmap's size in dots. */
  readonly dots: { readonly width: number; readonly height: number };
  /** Layout issues worth telling the agent (text shrunk to fit, overflow…). */
  readonly notes: readonly string[];
}

export interface RenderContext {
  /** Library root, for library-relative image paths. */
  libraryRoot: string;
  getLayout(id: string): Layout | undefined;
  getComponent(id: string): Component | undefined;
}

interface NodeHelpers {
  canvasFactory: CanvasFactory;
  fonts: FontFileResolver;
  fileAssetResolver(root: string): AssetResolver;
}

let helpers: Promise<NodeHelpers> | undefined;

/** Core's Node helpers (`@p1l/core/node`), loaded on first use so the server starts even if they're missing. */
async function nodeHelpers(): Promise<NodeHelpers> {
  helpers ??= import('../../core/src/node/index.ts').then((m) => ({
    canvasFactory: m.nodeCanvasFactory(),
    fonts: m.nodeFontResolver,
    fileAssetResolver: m.fileAssetResolver,
  }));
  try {
    return await helpers;
  } catch (e) {
    helpers = undefined;
    throw new AgentError(ErrorCode.Unsupported, `previews need core's Node renderer, which isn't available: ${(e as Error).message}`);
  }
}

export async function renderPreview(template: Template, values: FieldValues, ctx: RenderContext, scale = 3): Promise<Preview> {
  const node = await nodeHelpers();
  let result;
  try {
    result = await render(template, values, {
      canvasFactory: node.canvasFactory,
      fonts: node.fonts,
      mode: 'print',
      assets: node.fileAssetResolver(ctx.libraryRoot),
      getLayout: ctx.getLayout,
      getComponent: ctx.getComponent,
    });
  } catch (e) {
    if ((e as Error).name === 'NotImplementedError') {
      throw new AgentError(ErrorCode.Unsupported, `previews aren't available yet: ${(e as Error).message}`);
    }
    throw new AgentError(ErrorCode.Internal, `render failed: ${(e as Error).message}`);
  }
  const { bitmap } = result;
  const { png, width, height } = bitmapToPng(bitmap, { scale, border: 4 });
  return { png, width, height, dots: { width: bitmap.width, height: bitmap.height }, notes: [...layoutNotes(result.layout), ...textNotes(result.text), ...stickNotes(result.stickRisk)] };
}

/**
 * Full-width black bands (core `stickRisk`): on vinyl stock the label can stick where such a band ends. Advice only;
 * printing is never refused for it.
 */
function stickNotes(risk: { readonly bands: readonly { readonly y0: number; readonly y1: number }[] } | undefined): string[] {
  return (risk?.bands ?? []).map(({ y0, y1 }) =>
    `Full-width black band at rows ${y0}–${y1 - 1}: on vinyl labels this may stick where it ends. Insetting it ≥2 mm (16 dots) from both edges avoids it.`);
}

/** Text that didn't fit, so the agent can fix the design (shorter text, smaller size, bigger box, maxLines). */
function textNotes(reports: ReadonlyMap<string, TextReport>): string[] {
  const out: string[] = [];
  for (const [id, r] of reports) {
    if (!r.overflow && !r.brokenWords) continue;
    const what = [r.truncated && 'lines cut or ellipsized', r.clipped && 'ink clipped at the box edge', r.brokenWords && 'a word split mid-word']
      .filter(Boolean).join(', ');
    out.push(`text "${id}" doesn't fit${what ? ` (${what})` : ''}: ${r.lines} line(s) at size ${r.size}`);
  }
  return out;
}

function layoutNotes(layout: LayoutResult): string[] {
  return layout.issues.map((i) => (i.path ? `${i.path}: ${i.message}` : i.message));
}
