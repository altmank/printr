import { describe, expect, it } from 'vitest';
import { parseComponent, parseTemplate } from '@p1l/core';
import { COMPONENT_FIXTURES } from './fixtures';
import { inlineComponentTemplate } from './previewTemplate';

describe('component fixtures', () => {
  it('has five components keyed by id', () => {
    expect(COMPONENT_FIXTURES.size).toBe(5);
    for (const [id, c] of COMPONENT_FIXTURES) expect(c.id).toBe(id);
  });

  for (const c of COMPONENT_FIXTURES.values()) {
    it(`${c.id} parses as p1l-component/1 without warnings`, () => {
      const r = parseComponent(c);
      expect(r.issues).toEqual([]);
      expect(r.ok).toBe(true);
    });

    it(`${c.id} inlines into a valid preview template`, () => {
      const r = parseTemplate(inlineComponentTemplate(c));
      expect(r.issues.filter((i) => i.severity === 'error')).toEqual([]);
      expect(r.ok).toBe(true);
    });
  }
});
