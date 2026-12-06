import { describe, expect, it } from 'vitest';
import type { Template } from '@p1l/core';
import {
  boxOf, dots, hitTest, idsInRect, labelSize, laidOut, layoutDoc, mm, rotationOf, safeBox, selectionBounds,
} from './geometry';
import { sampleDoc } from './sample';
import { fixtureDoc } from './testing';
import { findElement } from './tree';

describe('geometry', () => {
  it('memoises layout per doc object', () => {
    const d = fixtureDoc();
    expect(layoutDoc(d)).toBe(layoutDoc(d));
    expect(layoutDoc({ ...d })).not.toBe(layoutDoc(d));
  });

  it('lays out with field defaults', () => {
    const d = sampleDoc();
    expect(laidOut(d, 'loc')?.content).toBe('Boiler room B2');
  });

  it('boxOf: absolute, zone-anchored, zone-filling, line, group, group child, zone', () => {
    const d = fixtureDoc();
    expect(boxOf(d, 'a')).toEqual({ x: 10, y: 10, w: 50, h: 30 });
    expect(boxOf(d, 'zl')).toEqual({ x: 170, y: 140, w: 60, h: 20 });
    expect(boxOf(d, 'zf')).toEqual({ x: 110, y: 110, w: 180, h: 80 });
    expect(boxOf(d, 'l')).toEqual({ x: 19, y: 199, w: 102, h: 2 });
    expect(boxOf(d, 'g')).toEqual({ x: 200, y: 10, w: 50, h: 30 });
    expect(boxOf(d, 'c2')).toEqual({ x: 230, y: 20, w: 20, h: 20 });
    expect(boxOf(d, 'zone:z')).toEqual({ x: 100, y: 100, w: 200, h: 100 });
    expect(boxOf(d, 'nope')).toBeUndefined();
  });

  it('rotationOf and selectionBounds', () => {
    const d = fixtureDoc();
    const b = findElement(d, 'b');
    if (b?.type === 'rect') b.rotation = 90;
    expect(rotationOf(d, 'b')).toBe(90);
    expect(rotationOf(d, 'a')).toBe(0);
    expect(rotationOf(d, 'zone:z')).toBe(0);
    expect(selectionBounds(d, ['a', 'c2'])).toEqual({ x: 10, y: 10, w: 240, h: 30 });
    expect(selectionBounds(d, [])).toBeUndefined();
  });

  it('hitTest: topmost, groups (deep), lines, locked, hidden, free rotation', () => {
    const d = fixtureDoc();
    expect(hitTest(d, 30, 20)).toBe('a');
    expect(hitTest(d, 205, 15)).toBe('g');
    expect(hitTest(d, 205, 15, { deep: true })).toBe('c1');
    expect(hitTest(d, 225, 35)).toBeNull(); // inside the group box, on no child
    expect(hitTest(d, 180, 150)).toBe('zf'); // zf is drawn after zl
    expect(hitTest(d, 70, 203)).toBe('l');
    expect(hitTest(d, 70, 206)).toBeNull();
    expect(hitTest(d, 310, 160)).toBeNull(); // locked
    // Layout is memoised per doc object: edit a fresh one (the store never mutates docs).
    const d2 = fixtureDoc();
    const a = findElement(d2, 'a');
    if (a) a.hidden = true;
    const b = findElement(d2, 'b');
    if (b?.type === 'rect') b.rotation = 45;
    expect(hitTest(d2, 30, 20)).toBeNull();
    expect(hitTest(d2, 101, 11)).toBeNull(); // corner of the unrotated box
    expect(hitTest(d2, 120, 30)).toBe('b');
  });

  it('hitTest skips children of a locked group', () => {
    const d = fixtureDoc();
    const g = findElement(d, 'g');
    if (g) g.locked = true;
    expect(hitTest(d, 205, 15, { deep: true })).toBeNull();
  });

  it('idsInRect: top-level, visible, unlocked', () => {
    const d = fixtureDoc();
    expect(idsInRect(d, { x: 0, y: 0, w: 384, h: 240 })).toEqual(['a', 'b', 'zl', 'zf', 'l', 'g']);
    expect(idsInRect(d, { x: 195, y: 5, w: 10, h: 10 })).toEqual(['g']);
  });

  it('labelSize and safeBox for presets, custom sizes and unknown keys', () => {
    const d = fixtureDoc();
    expect(labelSize(d)).toEqual({ w: 384, h: 240 });
    expect(safeBox(d)).toEqual({ x: 12, y: 12, w: 360, h: 216 });
    expect(labelSize({ media: { size: '50x80' } })).toEqual({ w: 384, h: 624 });
    expect(safeBox({ media: { size: '30x50' } })).toEqual({ x: 8, y: 8, w: 368, h: 224 }); // core default 1 mm
    expect(labelSize({ media: { size: 'custom', widthMm: 40, lengthMm: 60 } }).w).toBe(320);
    expect(labelSize({ media: { size: '40x60' } }).w).toBe(320);
    expect(labelSize({ media: { size: 'nope' } })).toEqual({ w: 384, h: 240 });
  });

  it('layoutDoc does not throw for custom and unknown sizes', () => {
    const custom: Template = { ...fixtureDoc(), media: { size: 'custom', widthMm: 40, lengthMm: 60 } };
    expect(layoutDoc(custom).media.width).toBe(320);
    expect(boxOf(custom, 'a')).toEqual({ x: 10, y: 10, w: 50, h: 30 });
    const unknown: Template = { ...fixtureDoc(), media: { size: '45x70' } };
    expect(() => layoutDoc(unknown)).not.toThrow();
  });

  it('mm/dots conversions', () => {
    expect(mm(28)).toBe(3.5);
    expect(dots(3.5)).toBe(28);
  });
});
