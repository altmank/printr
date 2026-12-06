/**
 * Publishing rules for the public registry (docs/registry.md "Publishing rules"): what is stripped from a user's
 * template, and what is refused. `registry build` runs the same checks on every file.
 */
import type { Field } from '../schema/fields.ts';
import { Template, type Component } from '../schema/template.ts';
import { validateTemplate, type Issue, type ParseResult, type ValidateOptions } from '../schema/validate.ts';
import type { Meta } from '../schema/common.ts';

export const REGISTRY_LICENSE = 'CC0-1.0';

/** Field types whose default is a filled-in value (stripped), as opposed to configuration (kept). */
const VALUE_DEFAULT_TYPES = new Set<Field['type']>(['text', 'multiline', 'number', 'date']);

const PERSONAL_FIELD =
  /\b(e ?mail|phone|mobile|cell|telephone|tel|(?<!\b(?:ip|mac|wifi|web|url|server|ipv[46]) )address|street|post ?code|zip|zip ?code|birthday|birth ?date|date of birth|dob|passport|ssn|social security|national id|iban|bank account|account number|password|pin code|licen[cs]e plate|number plate|plate number)\b/i;
const EMAIL = /[a-z0-9._%+-]+@([a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,})/gi;
/** Domains reserved for examples (RFC 2606/6761): dummy contact data on them is fine. */
const DUMMY_DOMAIN = /(^|\.)(example\.(com|net|org)|[a-z0-9-]+\.(example|test|invalid|localhost))$|^(example|test|invalid|localhost)$/i;
/** 555-0100…555-0199 are reserved for fiction (NANP). */
const DUMMY_PHONE = /\b555[ .-]?01\d\d\b/;
const PHONE = /(\+\d[\d ().-]{7,}\d)|(\(\d{2,5}\) ?\d{3,4}[ .-]?\d{3,4})|(\b\d{3}[ .-]\d{3}[ .-]\d{4}\b)/;

function words(s: string): string {
  return s.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_.\-/]+/g, ' ');
}

function hasValueDefault(f: Field): boolean {
  return VALUE_DEFAULT_TYPES.has(f.type) && f.default !== undefined && !(f.type === 'date' && f.default === 'today');
}

/** Every string in `doc`, with its path; `qr`/`barcode` `data` and `data:` URIs are skipped. */
function strings(doc: unknown, path = ''): [string, string][] {
  if (typeof doc === 'string') return doc.startsWith('data:') ? [] : [[path, doc]];
  if (Array.isArray(doc)) return doc.flatMap((v, i) => strings(v, `${path}[${i}]`));
  if (doc && typeof doc === 'object') {
    const o = doc as Record<string, unknown>;
    const isCode = o.type === 'qr' || o.type === 'barcode';
    return Object.entries(o).flatMap(([k, v]) => (isCode && k === 'data' ? [] : strings(v, path ? `${path}.${k}` : k)));
  }
  return [];
}

export interface PublishRules {
  /**
   * The registry keeps filled-in values (a user's own registry, `registry.json` `"keepValues": true`): samples and
   * field defaults are published as they are. Personal data stays a warning either way.
   */
  keepValues?: boolean;
}

/**
 * Registry rules for a template or component: no filled-in values (templates, unless `keepValues`) and required
 * meta (errors), plus warnings for possible personal data. Contact fields (name, address, phone, email) are allowed:
 * a warning reminds the author to use dummy data. Emails on example domains (example.com, *.test) and 555-01xx
 * numbers pass silently.
 */
export function publishIssues(doc: Template | Component, rules: PublishRules = {}): Issue[] {
  const issues: Issue[] = [];
  const err = (path: string, message: string) => issues.push({ path, message, severity: 'error' });
  const warn = (path: string, message: string) => issues.push({ path, message, severity: 'warning' });
  const isTemplate = doc.schema === 'p1l-template/1';
  const fields = isTemplate ? (doc.fields ?? []) : (doc.params ?? []);
  const key = isTemplate ? 'fields' : 'params';
  if (isTemplate && !rules.keepValues) {
    if (doc.samples?.length) err('samples', 'samples are not published (they are filled-in values)');
    fields.forEach((f, i) => {
      if (hasValueDefault(f)) err(`fields[${i}].default`, 'filled-in default values are not published');
    });
  }
  fields.forEach((f, i) => {
    const hit = PERSONAL_FIELD.exec(words(f.id)) ?? PERSONAL_FIELD.exec(words(f.label));
    if (hit) warn(`${key}[${i}]`, `asks for personal data ("${hit[0]}"); fine for a template, but keep any example values dummy`);
  });
  for (const [path, s] of strings(doc)) {
    const real = [...s.matchAll(EMAIL)].filter((m) => !DUMMY_DOMAIN.test(m[1]!));
    if (real.length) warn(path, `contains the email address ${real[0]![0]}; use an example.com address unless it is meant to be public`);
    else if (PHONE.test(s) && !DUMMY_PHONE.test(s)) warn(path, 'looks like a phone number; use 555-01xx unless it is meant to be public');
  }
  if (!doc.meta?.author) err('meta.author', 'meta.author is required (GitHub login)');
  if (!doc.meta?.version) err('meta.version', 'meta.version is required');
  if (doc.meta?.license !== REGISTRY_LICENSE) err('meta.license', `meta.license must be "${REGISTRY_LICENSE}"`);
  return issues;
}

/** The template without filled-in values: no `samples`, no text/multiline/number/date defaults (`today` stays). */
export function stripForPublish(t: Template): Template {
  const { samples: _samples, ...rest } = t;
  if (!rest.fields) return rest;
  return {
    ...rest,
    fields: rest.fields.map((f) => {
      if (!hasValueDefault(f)) return f;
      const { default: _default, ...plain } = f;
      return plain as Field;
    }),
  };
}

export interface PublishOptions extends ValidateOptions, PublishRules {
  /** Merged over the template's meta; `license` defaults to CC0-1.0 and `version` to "1". */
  meta?: Meta;
}

/**
 * Turn a user's template into a registry file: strip filled-in values (unless `keepValues`), fill meta, then refuse
 * anything the publishing rules or the validator reject (personal data only warns). Input must be a plain
 * p1l-template/1 (unknown keys are errors).
 */
export function preparePublish(input: unknown, options: PublishOptions = {}): ParseResult<Template> {
  const parsed = Template.safeParse(input);
  if (!parsed.success) {
    return { ok: false, issues: parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message, severity: 'error' })) };
  }
  const stripped = options.keepValues ? parsed.data : stripForPublish(parsed.data);
  const value: Template = { ...stripped, meta: { license: REGISTRY_LICENSE, version: '1', ...stripped.meta, ...options.meta } };
  const issues = [...publishIssues(value, options), ...validateTemplate(value, options)];
  return issues.some((i) => i.severity === 'error') ? { ok: false, issues } : { ok: true, value, issues };
}
