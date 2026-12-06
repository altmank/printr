import type { Template } from '@p1l/core';
import { walk } from '../../model/tree';

/** Fit groups in use (texts sharing one printed size, core `fitGroup`), name → member count, in document order. */
export function fitGroupsIn(doc: Template): Map<string, number> {
  const out = new Map<string, number>();
  walk(doc.elements, (el) => {
    if (el.type === 'text' && el.fitGroup) out.set(el.fitGroup, (out.get(el.fitGroup) ?? 0) + 1);
  });
  return out;
}

/** The next free group name: "Size 1", "Size 2"… */
export function newFitGroup(taken: ReadonlyMap<string, number>): string {
  let n = 1;
  while (taken.has(`Size ${n}`)) n++;
  return `Size ${n}`;
}
