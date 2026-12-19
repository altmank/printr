/**
 * The PrintR MCP tools. Local tools (guide, validate, preview, bundled library) work with no app running; app tools
 * go over the Agent link to the connected PrintR app.
 */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { searchIcons } from '../../core/src/icons/icons.ts';
import type { FieldValues } from '../../core/src/schema/fields.ts';
import type { Template } from '../../core/src/schema/template.ts';
import { parseTemplate, type Issue } from '../../core/src/schema/validate.ts';
import { describeApp, type AppBridge } from './bridge.ts';
import { GUIDE_TOPICS, authoringGuide } from './guide.ts';
import { loadLibrary, matches, type BundledLibrary } from './library.ts';
import { RegistryPublisher } from './registry/git.ts';
import {
  fetchIndex, fetchRegistryTemplate, label as registryLabel, planPublish, publishTarget, registryBuild, registryFromArg, registryMatches,
  type RegistrySource,
} from './registry/registry.ts';
import { renderPreview } from './render.ts';

/** Ids with this prefix name templates in the user's configured registries, e.g. `registry:kitchen/jar`. */
const REGISTRY_PREFIX = 'registry:';
import {
  AgentError, EDIT_OPS, ErrorCode, MAX_COPIES, SCREENS, type EditOp, type LabelSummary, type OpenDocument,
  type RegistryInfo,
} from './shared/protocol.ts';

export interface ToolContext {
  readonly bridge: AppBridge;
  readonly repoRoot: string;
  readonly libraryRoot: string;
  /** git/gh publishing for a registry repo (tests fake it; default: a real RegistryPublisher). */
  readonly publisherFor?: (target: { repo: string; branch: string }) => RegistryPublisher;
}

export type ContentPart =
  | { type: 'text'; text: string }
  | { type: 'image'; data: string; mimeType: 'image/png' };

export interface ToolResult {
  [key: string]: unknown;
  content: ContentPart[];
  isError?: boolean;
}

export interface ToolDef {
  readonly name: string;
  readonly title: string;
  readonly description: string;
  readonly input: z.ZodRawShape;
  readonly readOnly?: boolean;
  /** Changes what the user sees or owns (saves, edits, navigation, printing). */
  readonly sideEffects?: boolean;
  run(args: Record<string, unknown>, ctx: ToolContext): Promise<ContentPart[]>;
}

// ── Shared input shapes ──────────────────────────────────────────────────────────────────────────────────

const TemplateInput = z.looseObject({}).describe('A PrintR template object (schema "p1l-template/1"). See get_authoring_guide.');
const ValuesInput = z.record(z.string(), z.union([z.string(), z.number(), z.boolean()]))
  .describe('Field values by field id, e.g. {"title":"Basmati rice","date":"today"}. Missing fields use their defaults.');

// ── Helpers ──────────────────────────────────────────────────────────────────────────────────────────────

const text = (t: string): ContentPart => ({ type: 'text', text: t });
const json = (v: unknown): string => JSON.stringify(v, null, 2);

function formatIssues(issues: readonly Issue[]): string {
  return issues.map((i) => `- ${i.severity === 'error' ? 'ERROR' : 'warning'} ${i.path || '(template)'}: ${i.message}`).join('\n');
}

async function library(ctx: ToolContext): Promise<BundledLibrary> {
  return loadLibrary(ctx.libraryRoot);
}

function lookups(lib: BundledLibrary) {
  return {
    getLayout: (id: string) => lib.layouts.find((l) => l.doc.id === id)?.doc,
    getComponent: (id: string) => lib.components.find((c) => c.doc.id === id)?.doc,
  };
}

/** Parse with library lookups; throws InvalidTemplate listing every issue when there are errors. */
function checkTemplate(input: unknown, lib: BundledLibrary): { template: Template; warnings: readonly Issue[] } {
  const r = parseTemplate(input, lookups(lib));
  if (!r.ok) {
    const errors = r.issues.filter((i) => i.severity === 'error').length;
    throw new AgentError(ErrorCode.InvalidTemplate, `the template has ${errors} error(s):\n${formatIssues(r.issues)}`, r.issues);
  }
  return { template: input as Template, warnings: r.issues };
}

/** `30x50`, or `custom:40x60` for templates that give mm sizes instead of a key. */
function mediaKey(t: Template): string {
  return t.media.size ?? `custom:${t.media.widthMm ?? '?'}x${t.media.lengthMm ?? '?'}`;
}

function summarize(t: Template, path: string): LabelSummary {
  return {
    id: t.id ?? path, source: 'bundled', name: t.name ?? t.id ?? path, media: mediaKey(t),
    ...(t.category ? { category: t.category } : {}),
    ...(t.tags ? { tags: t.tags } : {}),
    ...(t.description ? { description: t.description } : {}),
    ...(t.fields?.length ? { fields: t.fields.map((f) => f.id) } : {}),
  };
}

/** A template by id: the bundled library first, then the connected app's saved labels. */
const NO_REGISTRY =
  'No template registry is configured. Add one in PrintR › Settings › Template sources (with the Agent link on), ' +
  'set PRINTR_REGISTRIES (owner/name or https URLs, comma-separated) for printr-mcp, or pass registry: "owner/name" or a URL.';

/** The user's registries, in priority order: the app's enabled template sources, then PRINTR_REGISTRIES. No default. */
async function configuredRegistries(ctx: ToolContext): Promise<RegistrySource[]> {
  let fromApp: RegistrySource[] = [];
  try {
    const st = await ctx.bridge.pick().call('status', {});
    fromApp = (st.registries ?? []).filter((r: RegistryInfo) => r.enabled !== false)
      .map((r: RegistryInfo) => ({ id: r.id, url: r.url, ...(r.name ? { name: r.name } : {}), ...(r.mine ? { mine: true } : {}) }));
  } catch {
    /* no app: env only */
  }
  const env = process.env.PRINTR_REGISTRIES ?? process.env.PRINTR_REGISTRY_REPO ?? '';
  const list = (v: string | undefined) => (v ?? '').split(',').map((x) => x.trim()).filter(Boolean);
  const fromEnv = [
    ...list(process.env.PRINTR_MY_REGISTRIES).map((a) => ({ ...registryFromArg(a), mine: true })),
    ...list(env).map(registryFromArg),
  ];
  // One entry per URL, first wins; PRINTR_MY_REGISTRIES can still mark an app source as the user's own.
  const byUrl = new Map<string, RegistrySource>();
  for (const r of [...fromApp, ...fromEnv]) {
    const had = byUrl.get(r.url);
    byUrl.set(r.url, had ? { ...had, ...(r.mine ? { mine: true } : {}) } : r);
  }
  return [...byUrl.values()];
}

/** One registry if `arg` names one (a configured id/name/url, else parsed as owner/name or URL), else all configured. */
async function registriesFor(ctx: ToolContext, arg?: string): Promise<RegistrySource[]> {
  const configured = await configuredRegistries(ctx);
  if (!arg) return configured;
  return [configured.find((r) => [r.id, r.name, r.url, r.repo].includes(arg)) ?? registryFromArg(arg)];
}

async function registriesOrThrow(ctx: ToolContext, arg?: string): Promise<RegistrySource[]> {
  const regs = await registriesFor(ctx, arg);
  if (!regs.length) throw new AgentError(ErrorCode.NotFound, NO_REGISTRY);
  return regs;
}

type ResolvedLabel = LabelSummary | (Omit<LabelSummary, 'source'> & { source: 'registry' });

async function resolveTemplate(id: string, ctx: ToolContext, lib: BundledLibrary): Promise<{ template: Template; label: ResolvedLabel }> {
  if (id.startsWith(REGISTRY_PREFIX)) {
    const { template, entry } = await fetchRegistryTemplate(await registriesOrThrow(ctx), id.slice(REGISTRY_PREFIX.length));
    return { template, label: { ...summarize(template, entry.path), id, source: 'registry' } };
  }
  const hit = lib.templates.find((t) => t.doc.id === id);
  if (hit) return { template: hit.doc, label: summarize(hit.doc, hit.path) };
  let app;
  try {
    app = ctx.bridge.pick();
  } catch {
    throw new AgentError(ErrorCode.NotFound, `no bundled template "${id}", and no app is connected to look up saved labels. Use list_templates.`);
  }
  return app.call('getLabel', { id });
}

/** Render a preview image, or explain in one line why there isn't one. */
async function previewParts(template: Template, values: FieldValues, lib: BundledLibrary, ctx: ToolContext, scale?: number): Promise<ContentPart[]> {
  try {
    const p = await renderPreview(template, values, { libraryRoot: ctx.libraryRoot, ...lookups(lib) }, scale);
    const parts: ContentPart[] = [
      { type: 'image', data: Buffer.from(p.png).toString('base64'), mimeType: 'image/png' },
      text(`Preview: ${p.dots.width} × ${p.dots.height} dots (the exact print image, ${p.width / (p.dots.width + 8)}× scale, with a white border).`),
    ];
    if (p.notes.length) parts.push(text(`Layout notes:\n${p.notes.map((n) => `- ${n}`).join('\n')}`));
    return parts;
  } catch (e) {
    return [text(`(No preview image: ${(e as Error).message})`)];
  }
}

function docSummary(d: OpenDocument): string {
  const t = d.template;
  return `Open document: "${t.name}" (${d.labelId ? `saved label ${d.labelId}` : 'unsaved'}${d.dirty ? ', unsaved changes' : ''}), revision ${d.revision}, ` +
    `${t.elements.length} top-level element(s), selection [${d.selection.join(', ')}].`;
}

// ── Tools ────────────────────────────────────────────────────────────────────────────────────────────────

export const TOOLS: readonly ToolDef[] = [
  {
    name: 'get_authoring_guide',
    title: 'PrintR authoring guide',
    description:
      'Read this first when making or changing PrintR labels. Explains the template format, house style, fonts, icons ' +
      'and edit ops for the P1L thermal printer (1-bit, 384 dots wide). Topics: quickstart (default), schema, style, icons, edits, all.',
    input: { topic: z.enum(GUIDE_TOPICS).optional() },
    readOnly: true,
    async run(args, ctx) {
      return [text(await authoringGuide(ctx.repoRoot, (args.topic as (typeof GUIDE_TOPICS)[number] | undefined) ?? 'quickstart'))];
    },
  },
  {
    name: 'validate_template',
    title: 'Validate a template',
    description: 'Check a PrintR template against the schema and library (layouts, components, fonts). Returns every error and warning with its exact path.',
    input: { template: TemplateInput },
    readOnly: true,
    async run(args, ctx) {
      const r = parseTemplate(args.template, lookups(await library(ctx)));
      if (r.issues.length === 0) return [text('Valid. No errors or warnings.')];
      return [text(`${r.ok ? 'Valid, with warnings' : 'Invalid'}:\n${formatIssues(r.issues)}`)];
    },
  },
  {
    name: 'render_preview',
    title: 'Render a label preview',
    description:
      'Render a PrintR label to an image showing exactly the dots the printer will print. Give a template object, ' +
      'a label id (bundled or saved), or open_document: true for what the user has open in the app. Use it after every design change.',
    input: {
      template: TemplateInput.optional(),
      id: z.string().optional().describe('Bundled template id or saved label id.'),
      open_document: z.boolean().optional().describe('Render the document open in the app\'s designer, with its preview values.'),
      values: ValuesInput.optional(),
      sample: z.string().optional().describe('Use the template\'s sample with this name (e.g. "Long values") as values.'),
      scale: z.number().int().min(1).max(6).optional().describe('Upscale, default 3.'),
    },
    readOnly: true,
    async run(args, ctx) {
      const lib = await library(ctx);
      const given = [args.template !== undefined, args.id !== undefined, args.open_document === true].filter(Boolean).length;
      if (given !== 1) throw new AgentError(ErrorCode.InvalidParams, 'give exactly one of template, id or open_document: true');
      let template: Template;
      let values: Record<string, unknown> = {};
      const notes: ContentPart[] = [];
      if (args.template !== undefined) {
        const r = checkTemplate(args.template, lib);
        template = r.template;
        if (r.warnings.length) notes.push(text(`Warnings:\n${formatIssues(r.warnings)}`));
      } else if (args.id !== undefined) {
        template = (await resolveTemplate(args.id as string, ctx, lib)).template;
      } else {
        const { document } = await ctx.bridge.pick().call('getOpenDocument', {});
        if (!document) throw new AgentError(ErrorCode.NoOpenDocument, 'nothing is open in the designer. Use open_in_app first.');
        template = document.template;
        values = { ...document.values };
      }
      if (args.sample !== undefined) {
        const s = template.samples?.find((x) => x.name.toLowerCase() === String(args.sample).toLowerCase());
        if (!s) throw new AgentError(ErrorCode.NotFound, `no sample "${String(args.sample)}"; samples: ${template.samples?.map((x) => x.name).join(', ') || '(none)'}`);
        values = { ...values, ...s.values };
      }
      values = { ...values, ...(args.values as Record<string, unknown> | undefined) };
      return [...(await previewParts(template, values as FieldValues, lib, ctx, args.scale as number | undefined)), ...notes];
    },
  },
  {
    name: 'list_templates',
    title: 'List label templates',
    description:
      'List PrintR labels: the bundled library (always available) and, when the app is connected, the user\'s saved labels. ' +
      'Filter with query (matches name, id, tags, category, description).',
    input: {
      query: z.string().optional(),
      source: z.enum(['bundled', 'saved', 'all']).optional().describe('Default all.'),
    },
    readOnly: true,
    async run(args, ctx) {
      const source = (args.source as string | undefined) ?? 'all';
      const query = args.query as string | undefined;
      const out: string[] = [];
      if (source !== 'saved') {
        const lib = await library(ctx);
        const hits = lib.templates.filter((t) => matches(t.doc, query));
        out.push(`Bundled (${hits.length}):`, ...hits.map((t) => `- ${t.doc.id}: ${t.doc.name} [${mediaKey(t.doc)}]${t.doc.description ? `: ${t.doc.description}` : ''}`));
        if (lib.broken.length) out.push(`(${lib.broken.length} library file(s) didn't parse: ${lib.broken.map((b) => b.path).join(', ')})`);
      }
      if (source !== 'bundled') {
        try {
          const { labels } = await ctx.bridge.pick().call('listLabels', { source: 'saved', ...(query ? { query } : {}) });
          out.push(`Saved in the app (${labels.length}):`, ...labels.map((l) => `- ${l.id}: ${l.name} [${l.media}]${l.collection ? ` (${l.collection})` : ''}`));
        } catch (e) {
          out.push(`Saved labels: unavailable (${(e as Error).message})`);
        }
      }
      return [text(out.join('\n'))];
    },
  },
  {
    name: 'get_template',
    title: 'Get a template',
    description: 'Get the full JSON of a bundled template or a saved label by id. Start new designs from a similar one.',
    input: { id: z.string() },
    readOnly: true,
    async run(args, ctx) {
      const { template, label } = await resolveTemplate(args.id as string, ctx, await library(ctx));
      return [text(`${({ bundled: 'Bundled template', saved: 'Saved label', registry: 'Registry template' } as const)[label.source]} ${label.id}:\n${json(template)}`)];
    },
  },
  {
    name: 'list_components',
    title: 'List library components',
    description: 'List reusable components (title bands, warning blocks, arrows…) for `component` elements, with their params and natural size.',
    input: { query: z.string().optional() },
    readOnly: true,
    async run(args, ctx) {
      const lib = await library(ctx);
      const hits = lib.components.filter((c) => matches(c.doc, args.query as string | undefined));
      if (!hits.length) return [text('No components match.')];
      return [text(hits.map(({ doc: c }) =>
        `- ${c.id}: ${c.name} (${c.size.w}×${c.size.h}, stretch ${c.stretch ?? 'none'})` +
        (c.params?.length ? ` params: ${c.params.map((p) => `${p.id}:${p.type}`).join(', ')}` : '') +
        (c.description ? `. ${c.description}` : '')).join('\n'))];
    },
  },
  {
    name: 'search_icons',
    title: 'Search icons',
    description: 'Find icon ids (Iconify `set:name`, from lucide, tabler and mdi) for `icon` elements.',
    input: { query: z.string(), limit: z.number().int().min(1).max(100).optional() },
    readOnly: true,
    async run(args, ctx) {
      const query = String(args.query);
      const limit = (args.limit as number | undefined) ?? 30;
      try {
        const hits = await searchIcons(query, { limit });
        return [text(hits.length ? hits.map((h) => h.id).join('\n') : 'No icons match.')];
      } catch {
        // Core's icon index isn't ready yet: fall back to Content's verified picks.
        const md = await readFile(join(ctx.libraryRoot, 'ICONS.md'), 'utf8').catch(() => '');
        const words = query.toLowerCase().split(/\s+/).filter(Boolean);
        const rows = md.split('\n').filter((l) => /^\| *[a-z]+:[a-z0-9-]+ *\|/.test(l) && words.every((w) => l.toLowerCase().includes(w)));
        return [text(rows.length
          ? `Verified picks (full icon search lands with core M2):\n${rows.slice(0, limit).map((r) => r.split('|').map((c) => c.trim()).filter(Boolean).join(' · ')).join('\n')}`
          : 'No verified pick matches. Full icon search lands with core M2; any valid lucide/tabler/mdi name works.')];
      }
    },
  },

  // ── Template registries: only the ones the user configured (app settings, PRINTR_REGISTRIES, or `registry`) ──
  {
    name: 'list_registry',
    title: 'Browse your template registries',
    description:
      'List templates in the registries the user configured (PrintR › Settings › Template sources, or PRINTR_REGISTRIES). ' +
      'There is no built-in registry. Use an id as "registry:<id>" with get_template, render_preview, save_template… ' +
      'Filter with query and category; registry picks one source (configured name/id, owner/name or URL).',
    input: { query: z.string().optional(), category: z.string().optional(), registry: z.string().optional() },
    readOnly: true,
    async run(args, ctx) {
      const regs = await registriesFor(ctx, args.registry as string | undefined);
      if (!regs.length) return [text(NO_REGISTRY)];
      const out: string[] = [];
      for (const reg of regs) {
        let index;
        try {
          index = await fetchIndex(reg);
        } catch (e) {
          out.push(`Registry ${registryLabel(reg)}: unavailable (${(e as Error).message})`);
          continue;
        }
        if (!index) {
          out.push(`Registry ${registryLabel(reg)} (${reg.url}): no index.json yet.`);
          continue;
        }
        const templates = index.entries.filter((e) => e.kind === 'template');
        const hits = templates.filter((e) => registryMatches(e, args.query as string | undefined, args.category as string | undefined));
        out.push(
          `Registry ${registryLabel(reg)} (${hits.length} of ${templates.length} templates; categories: ${index.categories.map((c) => c.id).join(', ') || '(none)'}):`,
          ...hits.map((e) => `- registry:${e.id}: ${e.title ?? e.id}${e.sizes?.length ? ` [${e.sizes.join(', ')}]` : ''} v${e.version ?? '?'}${e.description ? `: ${e.description}` : ''}`),
        );
      }
      if (regs.length > 1) out.push('(When registries share an id, registry:<id> takes the first one listed.)');
      return [text(out.join('\n'))];
    },
  },
  {
    name: 'publish_template',
    title: 'Publish to your template registry',
    description:
      'Publish a template to one of the user\'s configured registries (a GitHub repo) as a pull request, CC0-1.0. Two ' +
      'steps: call WITHOUT confirm to get the exact file, what gets stripped and a preview, and show them to the user; ' +
      'only after the user agrees, call again with confirm: true and the confirm_token from step one. Filled-in values ' +
      '(samples, text/number/date defaults) are stripped; personal data is refused. Refuses when no registry is configured.',
    input: {
      id: z.string().optional().describe('Bundled template id or saved label id.'),
      template: TemplateInput.optional(),
      registry: z.string().optional().describe('Which registry (configured name/id, or owner/name). Needed when several are configured.'),
      mode: z.enum(['direct', 'pr']).optional().describe('direct: commit straight to the registry\'s main (default for the user\'s own registry); pr: open a pull request (default otherwise).'),
      category: z.string().optional().describe('Registry category (default: the template\'s category).'),
      slug: z.string().optional().describe('File name, lower-case-with-dashes (default: from the template id or name).'),
      version: z.string().optional().describe('meta.version (default: next after the registry\'s, or "1").'),
      confirm: z.boolean().optional(),
      confirm_token: z.string().optional().describe('The token from the unconfirmed call; publishing refuses if the file or registry changed since.'),
    },
    sideEffects: true,
    async run(args, ctx) {
      if ((args.id === undefined) === (args.template === undefined)) throw new AgentError(ErrorCode.InvalidParams, 'give exactly one of id or template');
      const lib = await library(ctx);
      const source = args.template !== undefined
        ? (args.template as Template)
        : (await resolveTemplate(args.id as string, ctx, lib)).template;
      const regs = (await registriesOrThrow(ctx, args.registry as string | undefined)).filter((r) => publishTarget(r));
      if (!regs.length) throw new AgentError(ErrorCode.Unsupported, 'publishing needs a registry on GitHub (owner/name); the configured ones are read-only URLs. Pass registry: "owner/name".');
      if (regs.length > 1) throw new AgentError(ErrorCode.InvalidParams, `several registries are configured; pass registry: one of ${regs.map((r) => `"${r.repo ?? r.id}"`).join(', ')}`);
      const reg = regs[0]!;
      const target = publishTarget(reg)!;
      const publisher = ctx.publisherFor?.(target) ?? new RegistryPublisher(target);
      // The user's own registry keeps their values (defaults, samples) and takes commits directly.
      const keepValues = reg.mine === true;
      const direct = ((args.mode as 'direct' | 'pr' | undefined) ?? (reg.mine ? 'direct' : 'pr')) === 'direct';
      const fromId = (source.id ?? '').split('/').pop();
      const slug = (args.slug as string | undefined) ?? (fromId || (source.name ?? 'label').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''));
      const category = (args.category as string | undefined) ?? source.category ?? (source.id?.includes('/') ? source.id.split('/')[0] : undefined);
      if (!category) throw new AgentError(ErrorCode.InvalidParams, 'give a category (see list_registry for the registry\'s categories)');
      let author: string;
      try {
        author = await publisher.login();
      } catch (e) {
        if (args.confirm === true) throw e;
        author = '<your GitHub login>';
      }
      const plan = await planPublish(source, { source: reg, category, slug, author, library: lib, libraryRoot: ctx.libraryRoot, keepValues, ...(args.version ? { version: args.version as string } : {}) });

      const planToken = direct ? `${plan.token}d` : plan.token;
      if (args.confirm !== true) {
        const warnings = plan.issues.filter((i) => i.severity !== 'error');
        return [
          text([
            `READY TO PUBLISH (nothing sent yet). Show this to the user and ask before publishing.`,
            `- Registry: github.com/${publisher.repo} (CC0-1.0), ${direct ? `committed straight to ${publisher.branch} by ${author}` : `as a pull request from ${author}`}${keepValues ? ' (your registry: defaults and samples kept; registry.json gets "keepValues": true if it lacks it)' : ''}`,
            `- File: ${plan.path} (${plan.existing ? `updates v${plan.existing.version ?? '?'} → v${plan.template.meta?.version}` : `new, v${plan.template.meta?.version}`})`,
            ...(keepValues ? [] : [`- Stripped: ${plan.stripped.length ? plan.stripped.join('; ') : 'nothing'}`]),
            ...(plan.dependencies.length ? [`- Also adds (the template uses them; the registry doesn't have them yet): ${plan.dependencies.map((d) => d.path).join(', ')}`] : []),
            ...(plan.keptRegistryCopies.length ? [`- Uses the registry's own copy of: ${plan.keptRegistryCopies.join(', ')} (differs from library/)`] : []),
            ...(warnings.length ? [`- Warnings:\n${warnings.map((w) => `  - ${w.path || '(template)'}: ${w.message}`).join('\n')}`] : []),
            `To publish: call publish_template again with the same arguments plus confirm: true, confirm_token: "${planToken}".`,
            `File:\n${plan.json}`,
          ].join('\n')),
          ...(await previewParts(plan.template, {}, lib, ctx)),
        ];
      }
      if (args.confirm_token !== planToken) {
        throw new AgentError(ErrorCode.InvalidParams, `confirm_token doesn't match (the file changed since the preview, or no preview was shown). Call without confirm first.`);
      }
      const name = plan.template.name ?? plan.id;
      const r = await publisher.publish({
        slug: plan.id.replace(/\//g, '-'),
        files: [{ path: plan.path, content: plan.json }, ...plan.dependencies],
        title: `${plan.existing ? 'Update' : 'Add'} ${plan.id}: ${name}`,
        body: `${plan.existing ? 'Updates' : 'Adds'} \`${plan.path}\` (v${plan.template.meta?.version}).\n\n${plan.template.description ?? ''}\n\nPublished with PrintR (printr-mcp). CC0-1.0.`,
        commitMessage: `${plan.existing ? 'Update' : 'Add'} ${plan.id} v${plan.template.meta?.version}`,
        prepare: registryBuild(ctx.repoRoot, { keepValues }),
        direct,
      });
      if (r.direct) return [text(`Published ${plan.id} straight to ${publisher.repo} ${r.branch}: ${r.url}. It is live in the registry now (apps pick it up on their next sync).`)];
      return [text(`${r.existing ? 'Updated the open pull request' : 'Opened a pull request'}: ${r.url} (branch ${r.branch}). It goes live in the registry when it's merged.`)];
    },
  },

  // ── App tools ──
  {
    name: 'app_status',
    title: 'PrintR app status',
    description: 'Which PrintR app is connected, what screen it shows, what is open in the designer, library counts and printer state.',
    input: {},
    readOnly: true,
    async run(_args, ctx) {
      const app = ctx.bridge.pick();
      const status = await app.call('status', {});
      const others = ctx.bridge.list().filter((a) => a !== app);
      return [text(`Connected: ${describeApp(app)}${others.length ? `\nAlso connected: ${others.map(describeApp).join('; ')}` : ''}\n${json(status)}`)];
    },
  },
  {
    name: 'save_template',
    title: 'Save to the PrintR library',
    description:
      'Validate and save a template as a label in the user\'s PrintR library (the "Agent" collection by default). ' +
      'Pass id to overwrite one of the user\'s saved labels (the app keeps the old version recoverable). Returns the saved id and a preview.',
    input: {
      template: TemplateInput,
      id: z.string().optional().describe('Saved label id to overwrite.'),
      collection: z.string().optional(),
    },
    sideEffects: true,
    async run(args, ctx) {
      const lib = await library(ctx);
      const { template, warnings } = checkTemplate(args.template, lib);
      const app = ctx.bridge.pick();
      const r = await app.call('saveLabel', {
        template,
        ...(args.id ? { id: args.id as string } : {}),
        ...(args.collection ? { collection: args.collection as string } : {}),
      });
      const parts = [text(`${r.created ? 'Saved new label' : 'Updated label'} ${r.id} in ${app.app.name}. Use open_in_app to show it.`)];
      if (warnings.length) parts.push(text(`Warnings:\n${formatIssues(warnings)}`));
      return [...parts, ...(await previewParts(template, {}, lib, ctx))];
    },
  },
  {
    name: 'save_preset',
    title: 'Save a preset for a label',
    description:
      'Save named field values for one of the user\'s labels (saved or bundled): a preset chip in Quick print, also listed ' +
      'in the label\'s menu as "Print a preset". A preset of the same label with the same name (any case) is updated. ' +
      'values must use the label\'s field ids (list_templates / get_template show them). Does not print.',
    input: {
      id: z.string().describe('Label id (from list_templates or save_template).'),
      name: z.string().min(1).max(60).describe('Preset name shown on the chip, e.g. "Zofran 8 mg".'),
      values: ValuesInput,
    },
    sideEffects: true,
    async run(args, ctx) {
      const app = ctx.bridge.pick();
      const r = await app.call('savePreset', {
        labelId: args.id as string,
        name: args.name as string,
        values: args.values as Record<string, string | number | boolean>,
      });
      return [text(`${r.created ? 'Saved new preset' : 'Updated preset'} "${args.name as string}" (${r.id}) for ${args.id as string} in ${app.app.name}.`)];
    },
  },
  {
    name: 'open_in_app',
    title: 'Open a label in PrintR',
    description: 'Show a label in the app: the designer (screen "edit", default) or the quick-print form ("print"). Saved labels open directly; bundled templates open as a new copy.',
    input: { id: z.string(), screen: z.enum(['edit', 'print']).optional() },
    sideEffects: true,
    async run(args, ctx) {
      const r = await ctx.bridge.pick().call('openLabel', { id: args.id as string, ...(args.screen ? { screen: args.screen as 'edit' | 'print' } : {}) });
      return [text(`Opened ${String(args.id)} on the ${r.screen} screen.`)];
    },
  },
  {
    name: 'get_open_document',
    title: 'Read the open design',
    description: 'Get the template the user has open in the PrintR designer, with selection, preview values and revision. Use before edit_open_document.',
    input: { preview: z.boolean().optional().describe('Also return a preview image (default true).') },
    readOnly: true,
    async run(args, ctx) {
      const { document } = await ctx.bridge.pick().call('getOpenDocument', {});
      if (!document) return [text('Nothing is open in the designer. Use open_in_app, or navigate to "new".')];
      const parts = [text(`${docSummary(document)}\nValues: ${json(document.values)}\nTemplate:\n${json(document.template)}`)];
      if (args.preview === false) return parts;
      return [...parts, ...(await previewParts(document.template, document.values, await library(ctx), ctx))];
    },
  },
  {
    name: 'edit_open_document',
    title: 'Edit the open design',
    description:
      'Change the design open in the PrintR designer, live, as one undo step the user can revert. ops: ' +
      `${EDIT_OPS.join(', ')} (get_authoring_guide topic "edits"). All-or-nothing: if any op fails or the result is invalid, nothing changes. ` +
      'Returns the new revision and a preview.',
    input: {
      ops: z.array(z.looseObject({ op: z.enum(EDIT_OPS as [EditOp['op'], ...EditOp['op'][]]) })).min(1)
        .describe('e.g. [{"op":"update","id":"title","set":{"size":40}}, {"op":"select","ids":["title"]}]'),
      label: z.string().optional().describe('Undo step name shown to the user, e.g. "Bigger title".'),
      base_revision: z.number().int().optional().describe('Fail if the user changed the document since this revision.'),
      preview: z.boolean().optional().describe('Return a preview image (default true).'),
    },
    sideEffects: true,
    async run(args, ctx) {
      const { document } = await ctx.bridge.pick().call('applyEdits', {
        ops: args.ops as EditOp[],
        ...(args.label ? { label: args.label as string } : {}),
        ...(args.base_revision !== undefined ? { baseRevision: args.base_revision as number } : {}),
      });
      const parts = [text(`Applied ${(args.ops as unknown[]).length} op(s). ${docSummary(document)}`)];
      if (args.preview === false) return parts;
      return [...parts, ...(await previewParts(document.template, document.values, await library(ctx), ctx))];
    },
  },
  {
    name: 'navigate',
    title: 'Go to a PrintR screen',
    description: `Switch the app to a screen: ${SCREENS.join(', ')}. "edit" and "print" need a label id.`,
    input: { screen: z.enum(SCREENS as [string, ...string[]]), id: z.string().optional() },
    sideEffects: true,
    async run(args, ctx) {
      const r = await ctx.bridge.pick().call('navigate', { screen: args.screen as (typeof SCREENS)[number], ...(args.id ? { id: args.id as string } : {}) });
      return [text(`Now on ${r.screen}.`)];
    },
  },
  {
    name: 'capture_screen',
    title: 'Screenshot the app',
    description: 'A screenshot of the PrintR app as the user sees it. For the label itself, render_preview is exact and cheaper.',
    input: {},
    readOnly: true,
    async run(_args, ctx) {
      const c = await ctx.bridge.pick().call('captureScreen', {});
      return [{ type: 'image', data: c.png, mimeType: 'image/png' }, text(`Screen ${c.width} × ${c.height}.`)];
    },
  },
  {
    name: 'print_label',
    title: 'Print a label',
    description:
      'Print on the user\'s P1L printer through the PrintR app\'s own printer connection. Uses real label stock: only ' +
      'print when the user asked for it. The app shows the user a confirmation first. Give a label id or a template, plus values and copies (1–20).',
    input: {
      id: z.string().optional(),
      template: TemplateInput.optional(),
      values: ValuesInput.optional(),
      copies: z.number().int().min(1).max(MAX_COPIES).optional(),
    },
    sideEffects: true,
    async run(args, ctx) {
      if ((args.id === undefined) === (args.template === undefined)) throw new AgentError(ErrorCode.InvalidParams, 'give exactly one of id or template');
      const target = args.id !== undefined
        ? { id: args.id as string }
        : { template: checkTemplate(args.template, await library(ctx)).template };
      const r = await ctx.bridge.pick().call('print', {
        ...target,
        ...(args.values ? { values: args.values as Record<string, string | number | boolean> } : {}),
        ...(args.copies ? { copies: args.copies as number } : {}),
      });
      return [text(`Printed ${r.printed} label(s).`)];
    },
  },
];

const CODE_NAMES = new Map<number, string>(Object.entries(ErrorCode).map(([k, v]) => [v, k]));

/** Run a tool, turning failures into an MCP error result the agent can act on. */
export async function runTool(def: ToolDef, args: Record<string, unknown>, ctx: ToolContext): Promise<ToolResult> {
  try {
    return { content: await def.run(args, ctx) };
  } catch (e) {
    const code = e instanceof AgentError ? e.code : ErrorCode.Internal;
    return { content: [text(`${CODE_NAMES.get(code) ?? `Error ${code}`}: ${(e as Error).message}`)], isError: true };
  }
}
