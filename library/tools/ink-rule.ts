/**
 * STYLE §2 ink rule: no printed row may be more than half black (≤ 192 of 384 dots). The P1L sticks on rows with
 * more, even a 3-dot rule (user prints, 2026-12-06). Plain text is left out of the check for now: hero lettering is
 * still being tested, so the rule renders the label with ordinary text painted white and counts what remains
 * (bars, inverse text boxes, rules, frames, icons, codes).
 */
import type { Component, Template } from '../../app/core/src/schema/template.ts';
import type { Element } from '../../app/core/src/schema/elements.ts';

type Bitmap = { width: number; height: number; stride: number; data: Uint8Array };

const whiten = (els: readonly Element[]): Element[] =>
  els.map((e) => {
    if (e.type === 'text' && !e.invert) return { ...e, color: 'white' } as Element;
    if (e.type === 'group') return { ...e, children: whiten(e.children) } as Element;
    return e;
  });

/** The template with every non-inverted text painted white (layout unchanged). */
export const withoutText = (t: Template): Template => ({ ...t, elements: whiten(t.elements) });
export const componentWithoutText = (c: Component): Component => ({ ...c, elements: whiten(c.elements) });

const POP = Uint8Array.from({ length: 256 }, (_, b) => { let n = 0; for (let v = b; v; v &= v - 1) n++; return n; });

/** Runs of rows whose black count is over half the width: [first row, last row + 1, most black dots in a row]. */
export function wideRows(b: Bitmap): Array<[number, number, number]> {
  const limit = Math.floor(b.width / 2), out: Array<[number, number, number]> = [];
  let start = -1, worst = 0;
  for (let y = 0; y <= b.height; y++) {
    let n = 0;
    if (y < b.height) for (let i = y * b.stride, end = i + b.stride; i < end; i++) n += POP[b.data[i]!]!;
    if (y < b.height && n > limit) { if (start < 0) { start = y; worst = 0; } worst = Math.max(worst, n); }
    else if (start >= 0) { out.push([start, y, worst]); start = -1; }
  }
  return out;
}
