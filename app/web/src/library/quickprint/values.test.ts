import type { Template } from '@p1l/core';
import { describe, expect, it } from 'vitest';
import { searchText, suggestPresetName, tellingValues, valuesForFields } from './values';

const VIAL: Template = {
  schema: 'p1l-template/1',
  id: 'lab/vial',
  name: 'Peptide vial',
  media: { size: '30x50' },
  fields: [
    { id: 'n', type: 'counter', label: 'No', prefix: 'V-', pad: 3 },
    { id: 'made', type: 'date', label: 'Made' },
    { id: 'a', type: 'text', label: 'Compound' },
    { id: 'b', type: 'choice', label: 'Blend', options: [{ value: 'tb', label: 'TB-500' }, 'GHK'] },
    { id: 'cold', type: 'boolean', label: 'Fridge' },
  ],
  elements: [],
};

describe('tellingValues', () => {
  it('puts words before numbers and dates, skips empty values and booleans', () => {
    expect(tellingValues(VIAL, { n: 7, made: '2026-12-01', a: 'BPC-157', b: 'tb', cold: true })).toEqual(['BPC-157', 'TB-500']);
    expect(tellingValues(VIAL, { n: 7, made: '2026-12-01', a: '' })).toEqual(['V-007', expect.stringContaining('1')]);
    expect(tellingValues(VIAL, {})).toEqual([]);
  });
});

describe('suggestPresetName', () => {
  it('joins the label name and its telling values', () => {
    expect(suggestPresetName('Peptide vial', VIAL, { a: 'BPC-157', b: 'tb' })).toBe('Peptide vial – BPC-157 TB-500');
    expect(suggestPresetName('Peptide vial', VIAL, {})).toBe('Peptide vial');
  });
  it('stays within the name limit', () => {
    expect(suggestPresetName('Peptide vial', VIAL, { a: 'x'.repeat(100) }).length).toBeLessThanOrEqual(60);
  });
});

describe('searchText and valuesForFields', () => {
  it('searches display values and raw ones', () => {
    const t = searchText(VIAL, { a: 'BPC-157', b: 'tb' });
    expect(t).toContain('bpc-157');
    expect(t).toContain('tb-500');
  });
  it('drops values of fields the template no longer has', () => {
    expect(valuesForFields(VIAL.fields, { a: 'x', gone: 'y' })).toEqual({ a: 'x' });
  });
});
