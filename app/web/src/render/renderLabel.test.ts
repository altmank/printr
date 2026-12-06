import { describe, expect, it } from 'vitest';
import { mergeIssues } from './renderLabel';

describe('mergeIssues', () => {
  it('joins layout and render issues, each once', () => {
    const a = { path: 'elements[0]', message: 'no zone "x"', severity: 'error' } as const;
    const b = { path: 'elements[1]', message: 'unknown icon "zap"', severity: 'warning' } as const;
    expect(mergeIssues([a], [b, a])).toEqual([a, b]);
  });
});
