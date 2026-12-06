import { describe, expect, it } from 'vitest';
import { parseTemplate } from '@p1l/core';
import { sampleDoc } from './sample';

describe('sampleDoc', () => {
  it('is a valid schema v1 template', () => {
    const r = parseTemplate(sampleDoc());
    expect(r.issues.filter((i) => i.severity === 'error')).toEqual([]);
  });
});
