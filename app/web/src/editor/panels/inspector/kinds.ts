import type { Element } from '@p1l/core';

export type ElementOf<T extends Element['type']> = Extract<Element, { type: T }>;

/** Narrow a selection to elements whose type is one of `types` (all of them, or none). */
export function allOf<T extends Element['type']>(els: readonly Element[], types: readonly T[]): els is ElementOf<T>[] {
  return els.length > 0 && els.every((e) => (types as readonly string[]).includes(e.type));
}

/** Human name of an element type. */
export const TYPE_LABELS: Record<Element['type'], string> = {
  text: 'Text',
  rect: 'Rectangle',
  ellipse: 'Ellipse',
  line: 'Line',
  shape: 'Shape',
  image: 'Image',
  icon: 'Icon',
  qr: 'QR code',
  barcode: 'Barcode',
  group: 'Group',
  component: 'Component',
};
