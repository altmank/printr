/**
 * Parse + validate documents. Structural checks come from the zod schemas; semantic checks (unique ids, zone and
 * field references, fonts, placement) run on top and report precise paths like `elements[3].children[0].zone`.
 */
import { parseVisibleIf } from '../fields/visible.ts';
import { z } from 'zod';
import { BUILTIN_NAMES, FORMATTERS } from '../fields/resolve.ts';
import { parsePlaceholders } from '../fields/placeholders.ts';
import { parseExpr } from '../fields/expr.ts';
import { looksLikeDateFormat } from '../fields/dates.ts';
import { bindParamRefs } from '../layout/params.ts';
import type { Element } from './elements.ts';
import type { Field } from './fields.ts';
import { HEAD_WIDTH_MM, resolveMedia, type MediaInfo } from './media.ts';
import {
  Component, Layout, LibraryIndex, Template, type Zone, type ZoneOverride,
} from './template.ts';

export interface Issue {
  /** Path into the document, e.g. `elements[2].fill`. Empty string = the document itself. */
  readonly path: string;
  readonly message: string;
  readonly severity: 'error' | 'warning';
}

export type ParseResult<T> =
  | { readonly ok: true; readonly value: T; readonly issues: readonly Issue[] }
  | { readonly ok: false; readonly value?: undefined; readonly issues: readonly Issue[] };

export interface ValidateOptions {
  /** Look up layout presets by id (to check zone references when a template uses `layout`). */
  getLayout?: (id: string) => Layout | undefined;
  /** Look up components by id (to check `component.ref` and params). */
  getComponent?: (id: string) => Component | undefined;
  /** Known font ids (warn on others). Default: the bundled font registry. */
  fonts?: readonly string[];
  /** App-configured label sizes (custom rolls), by key. */
  mediaSizes?: Readonly<Record<string, MediaInfo>>;
}

function toJson(input: unknown): { value: unknown; issue?: Issue } {
  if (typeof input !== 'string') return { value: input };
  try {
    return { value: JSON.parse(input) as unknown };
  } catch (e) {
    return { value: undefined, issue: { path: '', message: `invalid JSON: ${(e as Error).message}`, severity: 'error' } };
  }
}

function pathOf(p: readonly PropertyKey[]): string {
  let s = '';
  for (const k of p) s += typeof k === 'number' ? `[${k}]` : s ? `.${String(k)}` : String(k);
  return s;
}

function zodIssues(err: z.ZodError): Issue[] {
  const out: Issue[] = [];
  for (const i of err.issues) {
    // Discriminated unions report one "invalid union" issue; dig into the branch errors when there are any.
    if (i.code === 'invalid_union' && 'errors' in i && Array.isArray(i.errors) && i.errors.length === 1) {
      for (const sub of i.errors[0]!) out.push({ path: pathOf([...i.path, ...sub.path]), message: sub.message, severity: 'error' });
      continue;
    }
    out.push({ path: pathOf(i.path), message: i.message, severity: 'error' });
  }
  return out;
}

function parseWith<T>(schema: z.ZodType<T>, input: unknown, semantic?: (v: T) => Issue[]): ParseResult<T> {
  const { value, issue } = toJson(input);
  if (issue) return { ok: false, issues: [issue] };
  const r = schema.safeParse(value);
  if (!r.success) return { ok: false, issues: zodIssues(r.error) };
  const issues = semantic ? semantic(r.data) : [];
  return issues.some((i) => i.severity === 'error') ? { ok: false, issues } : { ok: true, value: r.data, issues };
}

/** Parse a template from JSON text or an object. Never throws. Warnings come back with `ok: true`. */
export function parseTemplate(input: unknown, options: ValidateOptions = {}): ParseResult<Template> {
  return parseWith(Template, input, (t) => checkTemplate(t, options));
}

/** Validate an already-typed template (e.g. after an editor change). Returns all issues; empty = clean. */
export function validateTemplate(t: Template, options: ValidateOptions = {}): Issue[] {
  const r = Template.safeParse(t);
  if (!r.success) return zodIssues(r.error);
  return checkTemplate(r.data, options);
}

export function parseComponent(input: unknown, options: ValidateOptions = {}): ParseResult<Component> {
  return parseWith(Component, input, (c) => {
    // "{param}" refs must name a param; bound to a stand-in number, the elements then check like any others.
    const params = new Set((c.params ?? []).map((f) => f.id));
    const issues: Issue[] = [];
    const elements = bindParamRefs(c.elements, (ref) => (params.has(ref.slice(1, -1).split('|')[0]!.trim()) ? '1' : ''), (path) => {
      issues.push({ path: `elements${path}`, message: 'refers to a param this component does not declare', severity: 'error' });
    });
    return [...issues, ...checkBody(elements, c.params, c.zones ?? [], c.defaults?.font, options, true)];
  });
}

export function parseLayout(input: unknown): ParseResult<Layout> {
  return parseWith(Layout, input, (l) => [
    ...uniqueIds(l.zones.map((z, i) => [z.id, `zones[${i}].id`] as const), 'zone'),
    ...l.zones.flatMap((z, i) => (zoneComplete(z) ? [] : [{ path: `zones[${i}]`, message: `zone "${z.id}" needs two of x/w/right and two of y/h/bottom`, severity: 'error' as const }])),
  ]);
}

export function parseLibraryIndex(input: unknown): ParseResult<LibraryIndex> {
  return parseWith(LibraryIndex, input, (idx) => [
    ...uniqueIds(idx.templates.map((e, i) => [e.id, `templates[${i}].id`] as const), 'template'),
    ...uniqueIds((idx.components ?? []).map((e, i) => [e.id, `components[${i}].id`] as const), 'component'),
    ...uniqueIds((idx.layouts ?? []).map((e, i) => [e.id, `layouts[${i}].id`] as const), 'layout'),
    ...uniqueIds(idx.categories.map((c, i) => [c.id, `categories[${i}].id`] as const), 'category'),
  ]);
}

const has = (v: unknown) => v !== undefined;
/** Each axis has two of start / size / end-inset. */
export function zoneComplete(z: Pick<Zone, 'x' | 'y' | 'w' | 'h' | 'right' | 'bottom'>): boolean {
  return [z.x, z.w, z.right].filter(has).length >= 2 && [z.y, z.h, z.bottom].filter(has).length >= 2;
}

/** Merge a template's layout preset zones with its own zone overrides (same id = override). */
export function effectiveZones(t: Pick<Template, 'layout' | 'zones'>, getLayout?: ValidateOptions['getLayout']): {
  zones: Zone[];
  issues: Issue[];
} {
  const issues: Issue[] = [];
  const base = new Map<string, Zone>();
  if (t.layout) {
    const l = getLayout?.(t.layout);
    if (l) for (const z of l.zones) base.set(z.id, z);
    else if (getLayout) issues.push({ path: 'layout', message: `layout "${t.layout}" not found`, severity: 'error' });
  }
  (t.zones ?? []).forEach((o: ZoneOverride, i) => {
    const merged = { ...base.get(o.id), ...o } as Zone;
    if (!zoneComplete(merged)) {
      if (!t.layout || getLayout) {
        issues.push({ path: `zones[${i}]`, message: `zone "${o.id}" needs two of x/w/right and two of y/h/bottom (or must override a layout zone)`, severity: 'error' });
      }
      return;
    }
    base.set(o.id, merged);
  });
  return { zones: [...base.values()], issues };
}

function checkTemplate(t: Template, options: ValidateOptions): Issue[] {
  const issues: Issue[] = [];
  const explicit = t.media.widthMm !== undefined || t.media.lengthMm !== undefined;
  if (explicit && !(t.media.widthMm && t.media.lengthMm)) {
    issues.push({ path: 'media', message: 'give both widthMm and lengthMm', severity: 'error' });
  } else if (!explicit && t.media.size === undefined) {
    issues.push({ path: 'media', message: 'media needs a size key or widthMm + lengthMm', severity: 'error' });
  } else if (!explicit && !resolveMedia(t.media, options.mediaSizes)) {
    issues.push({ path: 'media.size', message: `unknown media size "${t.media.size}"`, severity: 'error' });
  }
  if (t.media.widthMm && t.media.widthMm > HEAD_WIDTH_MM) {
    issues.push({ path: 'media.widthMm', message: `labels wider than ${HEAD_WIDTH_MM} mm print only the middle ${HEAD_WIDTH_MM} mm`, severity: 'warning' });
  }
  if (Array.isArray(t.media.supports)) {
    t.media.supports.forEach((k, i) => {
      if (!resolveMedia(k, options.mediaSizes)) issues.push({ path: `media.supports[${i}]`, message: `unknown media size "${k}"`, severity: 'warning' });
    });
  }
  const { zones, issues: zi } = effectiveZones(t, options.getLayout);
  issues.push(...zi);
  issues.push(...uniqueIds((t.zones ?? []).map((z, i) => [z.id, `zones[${i}].id`] as const), 'zone'));
  const zonesKnown = !t.layout || !!options.getLayout;
  issues.push(...checkBody(t.elements, t.fields, zonesKnown ? zones : null, t.defaults?.font, options, false));
  (t.samples ?? []).forEach((s, i) => {
    for (const k of Object.keys(s.values)) {
      if (!(t.fields ?? []).some((f) => f.id === k)) {
        issues.push({ path: `samples[${i}].values.${k}`, message: `no field "${k}"`, severity: 'warning' });
      }
    }
  });
  return issues;
}

function uniqueIds(ids: readonly (readonly [string, string])[], what: string): Issue[] {
  const seen = new Set<string>();
  const out: Issue[] = [];
  for (const [id, path] of ids) {
    if (seen.has(id)) out.push({ path, message: `duplicate ${what} id "${id}"`, severity: 'error' });
    seen.add(id);
  }
  return out;
}

/** Built-ins that are dates or times, not numbers, inside `{=…}`. */
const NON_NUMERIC_BUILTINS: readonly string[] = ['today', 'now', 'time'];

function checkBody(
  elements: readonly Element[],
  fields: readonly Field[] | undefined,
  zones: readonly Zone[] | null,
  defaultFont: string | undefined,
  options: ValidateOptions,
  isComponent: boolean,
): Issue[] {
  const issues: Issue[] = [];
  const fieldIds = new Set((fields ?? []).map((f) => f.id));
  const what = isComponent ? 'param' : 'field';
  issues.push(...uniqueIds((fields ?? []).map((f, i) => [f.id, `${isComponent ? 'params' : 'fields'}[${i}].id`] as const), what));
  (fields ?? []).forEach((f, i) => {
    if ((BUILTIN_NAMES as readonly string[]).includes(f.id)) {
      issues.push({ path: `fields[${i}].id`, message: `"${f.id}" is a built-in name; pick another id`, severity: 'error' });
    }
    if (f.type === 'choice' && f.default !== undefined && !f.allowCustom) {
      const values = f.options.map((o) => (typeof o === 'string' ? o : o.value));
      if (!values.includes(f.default)) issues.push({ path: `fields[${i}].default`, message: `default "${f.default}" is not one of the options`, severity: 'warning' });
    }
  });
  const zoneIds = zones ? new Set(zones.map((z) => z.id)) : null;
  const fonts = options.fonts;
  const allIds: [string, string][] = [];

  const fieldTypes = new Map((fields ?? []).map((f) => [f.id, f.type] as const));
  const checkString = (s: string, path: string) => {
    for (const seg of parsePlaceholders(s)) {
      if (seg.kind === 'text') continue;
      if (seg.kind === 'expr') {
        const parsed = parseExpr(seg.expr);
        if (!parsed.ok) issues.push({ path, message: `invalid expression in ${seg.raw}: ${parsed.error}`, severity: 'error' });
        for (const name of parsed.ok ? parsed.refs : []) {
          const type = fieldTypes.get(name);
          if (type === 'date' || type === 'boolean' || NON_NUMERIC_BUILTINS.includes(name)) {
            issues.push({ path, message: `"${name}" in ${seg.raw} is not a number, so the result is always empty`, severity: 'warning' });
          } else if (!type && !(BUILTIN_NAMES as readonly string[]).includes(name)) {
            // In components, the id may be a template field passed through; warn only (as for visibleIf).
            issues.push({ path, message: `unknown ${what} "${name}" in ${seg.raw}`, severity: isComponent ? 'warning' : 'error' });
          }
        }
      } else if (!fieldIds.has(seg.name) && !(BUILTIN_NAMES as readonly string[]).includes(seg.name)) {
        // In components, unknown names may be template fields passed through; warn only.
        issues.push({ path, message: `unknown ${what} "{${seg.name}}"`, severity: 'warning' });
      }
      for (const f of seg.formatters) {
        if (!(FORMATTERS as readonly string[]).includes(f.name) && !(f.arg === undefined && looksLikeDateFormat(f.name))) {
          issues.push({ path, message: `unknown formatter "${f.name}" in ${seg.raw}`, severity: 'warning' });
        }
      }
    }
  };

  const walk = (els: readonly Element[], prefix: string, inGroup: boolean) => {
    els.forEach((el, i) => {
      const p = `${prefix}[${i}]`;
      allIds.push([el.id, `${p}.id`]);
      if (el.zone !== undefined && zoneIds && !zoneIds.has(el.zone)) {
        issues.push({ path: `${p}.zone`, message: `no zone "${el.zone}"`, severity: 'error' });
      }
      if (el.zone !== undefined && inGroup) {
        issues.push({ path: `${p}.zone`, message: `elements inside a group are placed relative to the group; zone is ignored`, severity: 'warning' });
      }
      if (el.visibleIf) {
        const groups = parseVisibleIf(el.visibleIf);
        if (!groups) issues.push({ path: `${p}.visibleIf`, message: 'visibleIf looks like `field`, `!field`, `field=VALUE`, `a&b`, `a|b`', severity: 'error' });
        for (const name of new Set(groups?.flat().map((t) => t.name))) {
          if (!fieldIds.has(name)) issues.push({ path: `${p}.visibleIf`, message: `unknown ${what} "${name}"`, severity: isComponent ? 'warning' : 'error' });
        }
      }
      if (el.type !== 'line' && el.type !== 'group' && el.type !== 'component' && el.zone === undefined && !inGroup) {
        if (el.w === undefined || el.h === undefined) {
          issues.push({ path: p, message: `${el.type} "${el.id}" needs w and h, or a zone`, severity: 'error' });
        }
      }
      switch (el.type) {
        case 'text': {
          checkString(el.text, `${p}.text`);
          const font = el.font ?? defaultFont;
          if (font && fonts && !fonts.includes(font)) issues.push({ path: `${p}.font`, message: `font "${font}" is not bundled`, severity: 'warning' });
          if (el.minSize && el.maxSize && el.minSize > el.maxSize) issues.push({ path: `${p}.minSize`, message: 'minSize is larger than maxSize', severity: 'error' });
          break;
        }
        case 'qr':
        case 'barcode':
          checkString(el.data, `${p}.data`);
          break;
        case 'icon':
          if (el.icon.includes('{')) checkString(el.icon, `${p}.icon`);
          break;
        case 'image':
          checkString(el.src, `${p}.src`);
          break;
        case 'shape':
          if (el.shape === 'polygon' && !el.points && !el.vertices) {
            issues.push({ path: p, message: 'polygon needs points or vertices', severity: 'error' });
          }
          break;
        case 'group':
          walk(el.children, `${p}.children`, true);
          break;
        case 'component': {
          if (isComponent) issues.push({ path: p, message: 'components cannot contain component instances (v1)', severity: 'error' });
          for (const [k, v] of Object.entries(el.params ?? {})) if (typeof v === 'string') checkString(v, `${p}.params.${k}`);
          if (options.getComponent) {
            const c = options.getComponent(el.ref);
            if (!c) issues.push({ path: `${p}.ref`, message: `component "${el.ref}" not found`, severity: 'error' });
            else {
              const params = new Set((c.params ?? []).map((f) => f.id));
              for (const k of Object.keys(el.params ?? {})) {
                if (!params.has(k)) issues.push({ path: `${p}.params.${k}`, message: `component "${el.ref}" has no param "${k}"`, severity: 'warning' });
              }
              for (const f of c.params ?? []) {
                if (f.required && f.default === undefined && el.params?.[f.id] === undefined) {
                  issues.push({ path: `${p}.params`, message: `missing required param "${f.id}"`, severity: 'warning' });
                }
              }
            }
          }
          break;
        }
        default:
          break;
      }
    });
  };
  walk(elements, 'elements', false);
  issues.push(...uniqueIds(allIds, 'element'));
  return issues;
}
