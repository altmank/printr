import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { jsonSchemas } from '../../src/schema/json-schema.ts';
import { parseComponent, parseLayout, parseLibraryIndex, parseTemplate, validateTemplate } from '../../src/schema/validate.ts';
import type { Template } from '../../src/schema/template.ts';
import { listFonts } from '../../src/fonts/registry.ts';

const pipeTag = readFileSync(new URL('../../../../templates/examples/pipe-tag.json', import.meta.url), 'utf8');

const minimal = (elements: unknown[], extra: Record<string, unknown> = {}) => ({
  schema: 'p1l-template/1', id: 't', name: 'T', media: { size: '30x50' }, elements, ...extra,
});

describe('parseTemplate', () => {
  it('accepts the pipe-tag example (JSON text)', () => {
    const r = parseTemplate(pipeTag, { fonts: listFonts().map((f) => f.id) });
    expect(r.issues).toEqual([]);
    expect(r.ok).toBe(true);
  });

  it('reports invalid JSON', () => {
    const r = parseTemplate('{ nope');
    expect(r.ok).toBe(false);
    expect(r.issues[0]!.message).toMatch(/invalid JSON/);
  });

  it('rejects unknown keys (typos) with a path', () => {
    const r = parseTemplate(minimal([{ id: 'a', type: 'rect', x: 0, y: 0, w: 10, h: 10, fil: 'black' }]));
    expect(r.ok).toBe(false);
    expect(r.issues.some((i) => i.path.startsWith('elements[0]') && /fil/.test(i.message + i.path))).toBe(true);
  });

  it('points into the element for a bad value', () => {
    const r = parseTemplate(minimal([{ id: 'a', type: 'rect', x: 0, y: 0, w: 10, h: 10, fill: 'gray200' }]));
    expect(r.ok).toBe(false);
    expect(r.issues[0]!.path).toBe('elements[0].fill');
  });

  it('accepts every fill form', () => {
    for (const fill of ['none', 'black', 'gray5', 'gray50', 'gray95', 'hatch', { pattern: 'hatch', width: 6, gap: 6, angle: 45 }]) {
      expect(parseTemplate(minimal([{ id: 'a', type: 'rect', x: 0, y: 0, w: 10, h: 10, fill }])).ok, JSON.stringify(fill)).toBe(true);
    }
  });

  it('finds duplicate ids, including inside groups', () => {
    const r = parseTemplate(minimal([
      { id: 'a', type: 'rect', x: 0, y: 0, w: 1, h: 1 },
      { id: 'g', type: 'group', x: 0, y: 0, children: [{ id: 'a', type: 'rect', x: 0, y: 0, w: 1, h: 1 }] },
    ]));
    expect(r.ok).toBe(false);
    expect(r.issues.map((i) => i.path)).toContain('elements[1].children[0].id');
  });

  it('checks zone references and placement', () => {
    const r = parseTemplate(minimal([
      { id: 'a', type: 'text', text: 'x', zone: 'nope' },
      { id: 'b', type: 'text', text: 'x', x: 0, y: 0 },
    ], { zones: [{ id: 'body', x: 0, y: 0, w: 10, h: 10 }] }));
    expect(r.ok).toBe(false);
    expect(r.issues.map((i) => i.path)).toEqual(expect.arrayContaining(['elements[0].zone', 'elements[1]']));
  });

  it('checks visibleIf and warns on unknown placeholders and formatters', () => {
    const r = parseTemplate(minimal([
      { id: 'a', type: 'text', text: '{nme|upperr} {today|DD MMM}', x: 0, y: 0, w: 10, h: 10 },
      { id: 'b', type: 'text', text: 'x', x: 0, y: 0, w: 10, h: 10, visibleIf: '!ghost' },
    ], { fields: [{ id: 'name', label: 'Name', type: 'text' }] }));
    expect(r.ok).toBe(false);
    const msgs = r.issues.map((i) => `${i.severity}:${i.path}:${i.message}`);
    expect(msgs).toEqual(expect.arrayContaining([
      'warning:elements[0].text:unknown field "{nme}"',
      expect.stringMatching(/^warning:elements\[0\]\.text:unknown formatter "upperr"/),
      'error:elements[1].visibleIf:unknown field "ghost"',
    ]));
    expect(msgs.some((m) => m.includes('DD MMM'))).toBe(false);
  });

  it('rejects built-in names as field ids', () => {
    const r = parseTemplate(minimal([], { fields: [{ id: 'today', label: 'x', type: 'text' }] }));
    expect(r.ok).toBe(false);
  });

  it('resolves layout presets and overrides', () => {
    const layout = parseLayout({
      schema: 'p1l-layout/1', id: 'layouts/hbf', name: 'H/B/F', media: { size: '30x50' },
      zones: [{ id: 'header', x: 0, y: 0, w: 384, h: 60 }, { id: 'body', x: 0, y: 60, w: 384, h: 180 }],
    });
    expect(layout.ok).toBe(true);
    const t = minimal([{ id: 'a', type: 'text', text: 'x', zone: 'body' }], { layout: 'layouts/hbf', zones: [{ id: 'header', h: 80 }] });
    const ok = parseTemplate(t, { getLayout: (id) => (id === 'layouts/hbf' && layout.ok ? layout.value : undefined) });
    expect(ok.issues).toEqual([]);
    const missing = parseTemplate(t, { getLayout: () => undefined });
    expect(missing.ok).toBe(false);
  });

  it('validateTemplate re-checks an edited object', () => {
    const r = parseTemplate(pipeTag);
    if (!r.ok) throw new Error('fixture');
    const edited: Template = { ...r.value, elements: [...r.value.elements, { id: 'qr', type: 'rect', x: 0, y: 0, w: 1, h: 1 }] };
    expect(validateTemplate(edited).some((i) => i.message.includes('duplicate element id "qr"'))).toBe(true);
  });
});

describe('components and index', () => {
  it('parses a component with params', () => {
    const r = parseComponent({
      schema: 'p1l-component/1', id: 'bands/title', name: 'Title band', size: { w: 384, h: 56 }, stretch: 'x',
      params: [{ id: 'title', label: 'Title', type: 'text', default: 'TITLE' }],
      elements: [{ id: 'bg', type: 'rect', x: 0, y: 0, w: 384, h: 56, fill: 'black', radius: 'pill' },
        { id: 't', type: 'text', text: '{title}', x: 0, y: 0, w: 384, h: 56, color: 'white' }],
    });
    expect(r.issues).toEqual([]);
  });

  it('parses a library index and catches duplicate ids', () => {
    const idx = {
      schema: 'p1l-library/1', name: 'Library', categories: [{ id: 'kitchen', name: 'Kitchen', icon: 'lucide:chef-hat' }],
      templates: [{ id: 'kitchen/jar', path: 'templates/kitchen/jar.json', name: 'Jar', media: '30x50' }],
    };
    expect(parseLibraryIndex(idx).ok).toBe(true);
    expect(parseLibraryIndex({ ...idx, templates: [...idx.templates, ...idx.templates] }).ok).toBe(false);
  });
});

describe('JSON Schema files', () => {
  it('are up to date with the zod schemas (run `pnpm gen:schema`)', () => {
    for (const [file, schema] of Object.entries(jsonSchemas())) {
      const onDisk = readFileSync(new URL(`../../schema/${file}`, import.meta.url), 'utf8');
      expect(JSON.parse(onDisk), file).toEqual(JSON.parse(JSON.stringify(schema)));
    }
  });
});
