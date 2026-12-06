import type { Issue } from '@p1l/core';
import { describe, expect, it } from 'vitest';
import { sortImport, type TemplateCheck } from './importCheck';

const tpl = (name: string, extra: Record<string, unknown> = {}) => ({ schema: 'p1l-template/1', id: 'x/y', name, media: { size: '30x50' }, elements: [], ...extra });
// Stub check: a template named "Bad" has an error, "Meh" only a warning.
const check: TemplateCheck = (t) => {
  const name = (t as { name?: string }).name;
  const out: Issue[] = [];
  if (name === 'Bad') out.push({ path: 'elements[0]', message: 'unknown type', severity: 'error' });
  if (name === 'Meh') out.push({ path: 'media', message: 'unverified size', severity: 'warning' });
  return out;
};

describe('sortImport', () => {
  it('takes a label export, keeps valid and warned labels, and names the bad one', () => {
    const file = JSON.stringify({ schema: 'p1l-labels/1', labels: [{ template: tpl('Good') }, { template: tpl('Bad') }, { template: tpl('Meh') }] });
    const r = sortImport('mine.json', file, check);
    expect(r.items).toHaveLength(2);
    expect(r.skipped).toEqual([{ what: 'mine.json: Bad', reason: 'elements[0]: unknown type' }]);
  });

  it('takes one bare template or one saved label', () => {
    expect(sortImport('a.json', JSON.stringify(tpl('Good')), check).items).toEqual([{ template: tpl('Good') }]);
    expect(sortImport('b.json', JSON.stringify({ id: 'my/1', template: tpl('Good') }), check).items).toHaveLength(1);
  });

  it('reports files that are not JSON, not labels, or empty', () => {
    expect(sortImport('a.txt', 'hello', check).skipped[0]?.reason).toBe('Not a JSON file');
    expect(sortImport('b.json', '{"foo":1}', check).skipped[0]?.reason).toBe('Not a PrintR label or label export');
    expect(sortImport('c.json', '{"labels":[]}', check).skipped[0]?.reason).toBe('The file has no labels');
  });
});
