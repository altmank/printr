import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Template } from '../../core/src/schema/template.ts';
import { renderPreview } from '../src/render.ts';

const libraryRoot = resolve(import.meta.dirname, 'fixtures/library');
const band = (x: number, w: number) =>
  ({ schema: 'p1l-template/1', id: 't/band', name: 'Band', media: { size: '30x50' }, elements: [{ id: 'bar', type: 'rect', x, y: 100, w, h: 40, fill: 'black' }] }) as unknown as Template;

describe('stick-risk notes', () => {
  it('notes a full-width black band', async () => {
    const r = await renderPreview(band(0, 384), {}, { libraryRoot }, 1);
    expect(r.notes.join('\n')).toMatch(/Full-width black band at rows \d+–\d+: on vinyl labels this may stick/);
  });
  it('says nothing about a band inset from both edges', async () => {
    const r = await renderPreview(band(24, 336), {}, { libraryRoot }, 1);
    expect(r.notes.join('\n')).not.toMatch(/Full-width black band/);
  });
});
