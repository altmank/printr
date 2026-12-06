import { layout, type Field, type Template } from '@p1l/core';
import { describe, expect, it } from 'vitest';
import {
  drawProblems,
  advanceCounters, counterRange, defaultValue, groupFields, initialValues, invalidReason, joinSentences, lengthNote, linesNote,
  needsPerCopy, overflowWarnings, presetDate, printButtonText, stepPrecision, usedCounters, withSteps,
} from './logic';

const NOW = new Date(2026, 11, 5, 14, 30); // Sat 5 Dec 2026

function tpl(fields: Field[], elements: Template['elements']): Template {
  return { schema: 'p1l-template/1', id: 'test/t', name: 'Test', media: { size: '30x50' }, fields, elements };
}

const serial: Template = tpl(
  [
    { id: 'prefix', label: 'Prefix', type: 'text', default: 'L' },
    { id: 'n', label: 'Number', type: 'counter', start: 1, step: 1, pad: 3 },
  ],
  [
    { id: 'code', type: 'text', text: 'Pipe\n{prefix}-{n}', x: 0, y: 0, w: 384, h: 240 },
    { id: 'qr', type: 'qr', data: 'https://example.org/{n}', x: 0, y: 0, w: 80, h: 80 },
  ],
);

describe('initial values', () => {
  it('uses defaults, resolving today to an ISO date', () => {
    const fields: Field[] = [
      { id: 'a', label: 'A', type: 'text' },
      { id: 'd', label: 'D', type: 'date', default: 'today' },
      { id: 'q', label: 'Q', type: 'number', min: 2 },
      { id: 'c', label: 'C', type: 'counter', start: 7 },
      { id: 'b', label: 'B', type: 'boolean' },
    ];
    expect(initialValues(fields, undefined, NOW)).toEqual({ d: '2026-12-05', c: 7 });
  });

  it('prefers last printed values of the right type', () => {
    const fields: Field[] = [
      { id: 'a', label: 'A', type: 'text', default: 'x' },
      { id: 'q', label: 'Q', type: 'number', default: 1 },
    ];
    expect(initialValues(fields, { a: 'Rice', q: 'oops' }, NOW)).toEqual({ a: 'Rice', q: 1 });
  });

  it('leaves out fields without a default and keeps a value the user cleared', () => {
    const fields: Field[] = [
      { id: 't', label: 'T', type: 'text' },
      { id: 'n', label: 'N', type: 'number', min: 1 },
      { id: 'd', label: 'D', type: 'date' },
    ];
    expect(initialValues(fields, undefined, NOW)).toEqual({});
    expect(initialValues(fields, { t: '', n: 3 }, NOW)).toEqual({ t: '', n: 3 });
  });

  it('keeps fixed date defaults', () => {
    expect(defaultValue({ id: 'd', label: 'D', type: 'date', default: '2027-01-31' }, NOW)).toBe('2027-01-31');
  });
});

describe('groupFields', () => {
  it('sorts by order (stable) and groups by first appearance', () => {
    const fields: Field[] = [
      { id: 'a', label: 'A', type: 'text', group: 'Dates', order: 2 },
      { id: 'b', label: 'B', type: 'text', order: 1 },
      { id: 'c', label: 'C', type: 'text', group: 'Dates', order: 2 },
      { id: 'd', label: 'D', type: 'text' },
    ];
    expect(groupFields(fields).map((g) => [g.name, g.fields.map((f) => f.id)])).toEqual([
      [undefined, ['d', 'b']],
      ['Dates', ['a', 'c']],
    ]);
  });
});

describe('counters', () => {
  it('detects per-copy labels from counters and {copy}', () => {
    expect(needsPerCopy(serial)).toBe(true);
    expect(needsPerCopy(tpl([], [{ id: 't', type: 'text', text: '{copy} of {copies}', x: 0, y: 0, w: 10, h: 10 }]))).toBe(true);
    expect(needsPerCopy(tpl([{ id: 'n', label: 'N', type: 'counter' }], [{ id: 't', type: 'text', text: 'Hi', x: 0, y: 0, w: 10, h: 10 }]))).toBe(false);
  });

  it('finds counters used in nested groups and component params', () => {
    const t = tpl(
      [{ id: 'n', label: 'N', type: 'counter' }],
      [{ id: 'g', type: 'group', x: 0, y: 0, w: 10, h: 10, children: [{ id: 'c', type: 'component', ref: 'x/y', params: { label: '#{n}' } }] }],
    );
    expect(usedCounters(t).map((f) => f.id)).toEqual(['n']);
  });

  it('previews the range from the label line that prints the counter', () => {
    expect(counterRange(serial, { prefix: 'L', n: 1 }, 'n', 10, NOW)).toBe('L-001 → L-010');
    expect(counterRange(serial, { prefix: 'L', n: 1 }, 'n', 1, NOW)).toBe('L-001');
  });

  it('applies step overrides', () => {
    const t = withSteps(serial, { n: 5 });
    expect(counterRange(t, { prefix: 'P', n: 10 }, 'n', 3, NOW)).toBe('P-010 → P-020');
    expect(withSteps(serial, {})).toBe(serial);
  });

  it('falls back to the formatted counter when no text uses it', () => {
    const t = tpl([{ id: 'n', label: 'N', type: 'counter', pad: 2 }], [{ id: 'q', type: 'qr', data: 'id:{n|pad:4}', x: 0, y: 0, w: 9, h: 9 }]);
    expect(counterRange(t, { n: 3 }, 'n', 2, NOW)).toBe('id:0003 → id:0004');
  });

  it('continues counters after a run', () => {
    expect(advanceCounters(withSteps(serial, { n: 2 }), { prefix: 'L', n: 1 }, 10)).toEqual({ prefix: 'L', n: 21 });
  });
});

describe('validity and button text', () => {
  const t = tpl(
    [
      { id: 'a', label: 'Contents', type: 'text', required: true },
      { id: 'b', label: 'Owner', type: 'text', required: true },
      { id: 'c', label: 'Count', type: 'number', required: true },
    ],
    [],
  );
  it('names the missing required fields', () => {
    expect(invalidReason(t, { a: '', b: '', c: 0 })).toBe('Fill in Contents and Owner first');
    expect(invalidReason(t, { a: 'x', b: '', c: 0 })).toBe('Fill in Owner first');
    expect(invalidReason(t, { a: 'x', b: 'y', c: 0 })).toBeUndefined();
  });
  it('says what the button does', () => {
    expect(printButtonText(1, false)).toBe('Print 1 label');
    expect(printButtonText(10, false)).toBe('Print 10 labels');
    expect(printButtonText(3, true)).toBe('Render 3 labels');
  });
});

describe('overflowWarnings', () => {
  const t = tpl(
    [{ id: 'contents', label: 'Contents', type: 'text' }],
    [
      { id: 'title', type: 'text', text: '{contents}', x: 0, y: 0, w: 100, h: 20 },
      { id: 'box', type: 'rect', x: 0, y: 0, w: 10, h: 10 },
    ],
  );
  const values = { contents: 'Basmati rice long name' };
  const lay = layout(t, values);

  it('maps element ids and paths to the fields in their text', () => {
    const byId = overflowWarnings(['title'], lay, t, values);
    expect(byId).toEqual([
      { elementId: 'title', fieldIds: ['contents'], message: "“Basmati rice long name” doesn't fit. Shorten it or the text will be cut." },
    ]);
    expect(overflowWarnings(['elements[0]', 'title'], lay, t, values)).toEqual(byId);
  });

  it('has a generic message for elements without text', () => {
    expect(overflowWarnings(['box'], lay, t, values)[0]?.fieldIds).toEqual([]);
  });
});

describe('small helpers', () => {
  it('date presets count from today', () => {
    expect(presetDate({ label: 'Today', spec: '' }, NOW)).toBe('2026-12-05');
    expect(presetDate({ label: '+7 d', spec: '7d' }, NOW)).toBe('2026-12-12');
    expect(presetDate({ label: '+1 mo', spec: '1m' }, NOW)).toBe('2027-01-05');
    expect(presetDate({ label: '+1 yr', spec: '1y' }, NOW)).toBe('2027-12-05');
  });
  it('step precision', () => {
    expect(stepPrecision(undefined)).toBe(0);
    expect(stepPrecision(1)).toBe(0);
    expect(stepPrecision(0.25)).toBe(2);
  });
  it('joins hint fragments as sentences', () => {
    expect(joinSentences(['Goes up by one per copy. Change the prefix to suit', 'Zero-padded to 5 digits', 'Prints WS-00001'])).toBe(
      'Goes up by one per copy. Change the prefix to suit. Zero-padded to 5 digits. Prints WS-00001',
    );
    expect(joinSentences(['Done!', undefined, ' ', 'Next'])).toBe('Done! Next');
    expect(joinSentences([undefined])).toBe('');
  });
  it('soft limits', () => {
    expect(lengthNote('abc', 30)).toBeUndefined();
    expect(lengthNote('x'.repeat(25), 30)).toEqual({ text: '25 / 30', over: false });
    expect(lengthNote('x'.repeat(31), 30)?.over).toBe(true);
    expect(linesNote('a\nb\nc', 2)?.over).toBe(true);
    expect(linesNote('a', 2)).toEqual({ text: 'Up to 2 lines', over: false });
  });
});

describe('drawProblems', () => {
  it('keeps each renderer message once and leaves overflow to the fields', () => {
    expect(
      drawProblems([
        { message: 'unknown icon "zap"' },
        { message: 'unknown icon "zap"' },
        { message: 'stack overflows its area by 12 dots' },
      ]),
    ).toEqual(['unknown icon "zap"']);
  });
});
