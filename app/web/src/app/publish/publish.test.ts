import { describe, expect, it } from 'vitest';
import type { Template } from '@p1l/core';
import { buildDraft, buildRequest, describePublishError, initialForm, issueWhere, nextVersion, slugify } from './publish';

const tpl = (extra: Partial<Template> = {}): Template =>
  ({
    schema: 'p1l-template/1',
    id: 'my/abc123',
    name: 'Spice Jar',
    media: { size: '30x50' },
    fields: [{ id: 'spice', type: 'text', label: 'Spice', default: 'Cumin' }],
    elements: [{ type: 'text', id: 't1', x: 10, y: 10, w: 300, h: 60, text: '{spice}' }],
    samples: [{ name: 'Paprika', values: { spice: 'Paprika' } }],
    meta: { created: '2026-01-01', updated: '2026-02-01' },
    ...extra,
  }) as Template;

const cats = [{ id: 'kitchen' }, { id: 'garage' }];

describe('publish helpers', () => {
  it('slugifies names', () => {
    expect(slugify('Crème Brûlée — Jar #2')).toBe('creme-brulee-jar-2');
    expect(slugify('   ')).toBe('label');
  });

  it('bumps versions', () => {
    expect(nextVersion(undefined)).toBe('1');
    expect(nextVersion('3')).toBe('4');
    expect(nextVersion('1.2')).toBe('1.2.1');
  });

  it('starts the form from the label', () => {
    expect(initialForm(tpl({ category: 'kitchen' }), 'octo', cats)).toMatchObject({ category: 'kitchen', slug: 'spice-jar', author: 'octo' });
    expect(initialForm(tpl(), 'octo', cats).category).toBe('kitchen'); // first known
  });

  it('builds a stripped registry file with id, path and meta', () => {
    const form = initialForm(tpl(), 'octo', cats);
    const d = buildDraft(tpl(), { ...form, description: 'Round jars', tags: ['spice'] });
    expect(d.issues).toEqual([]);
    expect(d.ok).toBe(true);
    expect(d.id).toBe('kitchen/spice-jar');
    expect(d.path).toBe('templates/kitchen/spice-jar.json');
    expect(d.value?.samples).toBeUndefined();
    expect(d.value?.fields?.[0]).not.toHaveProperty('default');
    expect(d.value?.meta).toEqual({ author: 'octo', version: '1', license: 'CC0-1.0' });
    expect(d.value?.description).toBe('Round jars');
    expect(d.isUpdate).toBe(false);
  });

  it('bumps the version of an existing registry template', () => {
    const form = initialForm(tpl(), 'octo', cats);
    const d = buildDraft(tpl(), form, tpl({ meta: { version: '2', author: 'x', license: 'CC0-1.0' } }));
    expect(d.version).toBe('3');
    expect(d.isUpdate).toBe(true);
    expect(buildRequest(d, 'pr').message).toBe('Update template: Spice Jar (v3)');
  });

  it('refuses personal data and missing author', () => {
    const t = tpl({ fields: [{ id: 'email', type: 'text', label: 'Email' }] } as Partial<Template>);
    const d = buildDraft(t, { ...initialForm(t, '', cats) });
    expect(d.ok).toBe(false);
    expect(d.value).toBeUndefined();
    expect(d.issues.some((i) => i.path === 'meta.author')).toBe(true);
    expect(d.issues.some((i) => i.path.startsWith('fields[0]'))).toBe(true);
    expect(issueWhere('fields[0]', t)).toBe('Field “Email”');
  });

  it('builds one-file requests', () => {
    const d = buildDraft(tpl(), initialForm(tpl(), 'octo', cats));
    const r = buildRequest(d, 'push');
    expect(r.mode).toBe('push');
    expect(r.files).toHaveLength(1);
    expect(r.files[0]!.path).toBe('templates/kitchen/spice-jar.json');
    expect(JSON.parse(r.files[0]!.content).id).toBe('kitchen/spice-jar');
    expect(r.message).toBe('Add template: Spice Jar');
  });

  it('describes publisher errors', () => {
    expect(describePublishError(new Error('not-installed: gh'))).toMatch(/gh isn't installed/);
    expect(describePublishError(new Error('command-failed: 403'))).toMatch(/GitHub said no: 403/);
  });
});
