/**
 * Accept-or-reject for one registry file, shared by sync (apps) and `registry build` (publishing).
 * Hashes are checked by the callers; this checks size, type, schema, ids, paths and references.
 */
import type { Component, Layout, Template } from '../schema/template.ts';
import { parseComponent, parseLayout, parseTemplate, type Issue, type ParseResult } from '../schema/validate.ts';
import { KIND_DIRS, PREVIEW_DIR, documentPath, REGISTRY_LIMITS, type RegistryEntry } from './format.ts';
import { publishIssues } from './publish.ts';

export type RegistryDocument = Template | Component | Layout;

export interface CheckContext {
  getComponent?: (id: string) => Component | undefined;
  getLayout?: (id: string) => Layout | undefined;
  /** Asset paths available in the same registry; image `src` paths must be among them. */
  assets?: ReadonlySet<string>;
  /** Also apply the publishing rules (`registry build`). */
  publish?: boolean;
  /** With `publish`: the registry keeps filled-in values (`registry.json` `"keepValues": true`). */
  keepValues?: boolean;
}

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const JPEG = [0xff, 0xd8, 0xff];
const startsWith = (b: Uint8Array, sig: readonly number[]) => sig.every((x, i) => b[i] === x);
/** SVG features that would load or run something: scripts, event handlers, foreign content, external references. */
const SVG_UNSAFE = /<script|<foreignObject|\son[a-z]+\s*=|(?:xlink:)?href\s*=\s*["'](?!#|data:image\/)/i;

const fail = (path: string, message: string): ParseResult<never> => ({ ok: false, issues: [{ path, message, severity: 'error' }] });

function imageSources(elements: readonly unknown[], path: string): [string, string][] {
  return elements.flatMap((el, i) => {
    const e = el as { type?: string; src?: string; children?: unknown[] };
    const p = `${path}[${i}]`;
    if (e.type === 'image' && typeof e.src === 'string') return [[`${p}.src`, e.src] as [string, string]];
    return e.type === 'group' && e.children ? imageSources(e.children, `${p}.children`) : [];
  });
}

/** Check a binary file: an asset (PNG, JPEG or safe SVG under `assets/`) or a preview (PNG under `previews/`). */
export function checkBinaryFile(path: string, bytes: Uint8Array, preview: boolean): Issue[] {
  const dir = preview ? PREVIEW_DIR : KIND_DIRS.asset;
  if (!path.startsWith(`${dir}/`)) return [{ path, message: `must be under ${dir}/`, severity: 'error' }];
  const limit = preview ? REGISTRY_LIMITS.preview : REGISTRY_LIMITS.asset;
  if (bytes.length > limit) return [{ path, message: `larger than ${limit} bytes`, severity: 'error' }];
  const ext = path.slice(path.lastIndexOf('.') + 1);
  const ok =
    ext === 'png' ? startsWith(bytes, PNG)
    : preview ? false
    : ext === 'jpg' || ext === 'jpeg' ? startsWith(bytes, JPEG)
    : ext === 'svg' ? isSafeSvg(bytes)
    : false;
  return ok ? [] : [{ path, message: preview ? 'not a PNG' : 'not a PNG, JPEG or safe SVG (no scripts, handlers or external refs)', severity: 'error' }];
}

function isSafeSvg(bytes: Uint8Array): boolean {
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return false;
  }
  return /<svg[\s>]/i.test(text) && !SVG_UNSAFE.test(text);
}

/** Check a JSON registry file against its index entry. `value` is the parsed document. */
export function checkRegistryFile(entry: RegistryEntry, bytes: Uint8Array, ctx: CheckContext = {}): ParseResult<RegistryDocument> {
  if (entry.kind === 'asset') return fail(entry.path, 'assets are checked with checkBinaryFile');
  if (bytes.length > REGISTRY_LIMITS.json) return fail(entry.path, `larger than ${REGISTRY_LIMITS.json} bytes`);
  const expected = documentPath(entry.kind, entry.id ?? '');
  if (entry.path !== expected) return fail(entry.path, `a ${entry.kind} with id "${entry.id}" must be at ${expected}`);
  let json: unknown;
  try {
    json = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch (e) {
    return fail(entry.path, `not valid UTF-8 JSON: ${(e as Error).message}`);
  }
  const options = { getComponent: ctx.getComponent, getLayout: ctx.getLayout };
  const r: ParseResult<RegistryDocument> =
    entry.kind === 'template' ? parseTemplate(json, options) : entry.kind === 'component' ? parseComponent(json, options) : parseLayout(json);
  if (!r.ok) return r;
  const doc = r.value;
  const issues = [...r.issues];
  const err = (path: string, message: string) => issues.push({ path, message, severity: 'error' });
  if (doc.id !== entry.id) err('id', `id "${doc.id}" doesn't match the index entry "${entry.id}"`);
  if (doc.schema !== entry.schema) err('schema', `schema "${doc.schema}" doesn't match the index entry "${entry.schema}"`);
  if (doc.schema !== 'p1l-layout/1') {
    for (const [path, src] of imageSources(doc.elements, 'elements')) {
      if (!src.startsWith('data:') && !ctx.assets?.has(src)) err(path, `image "${src}" is not a data: URI or an asset in this registry`);
    }
    if (ctx.publish) issues.push(...publishIssues(doc, { keepValues: ctx.keepValues }));
  }
  return issues.some((i) => i.severity === 'error') ? { ok: false, issues } : { ok: true, value: doc, issues };
}
