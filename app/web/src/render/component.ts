import { DOTS_PER_MM, HEAD_WIDTH_DOTS, type Component, type FieldValues, type Template } from '@p1l/core';

/** Margin around a component preview, in dots. */
const PAD = 16;

/**
 * Wrap a component in a custom-size template that fits it (one instance, centred, at its natural size) so it renders
 * like a label. Used for component previews in the insert panel and the component browser.
 */
export function componentTemplate(component: Component, params?: FieldValues): Template {
  const W = Math.min(HEAD_WIDTH_DOTS, Math.ceil(component.size.w + PAD * 2));
  const H = Math.ceil(component.size.h + PAD * 2);
  const w = Math.min(component.size.w, W);
  const h = component.size.h;
  const p = params ?? component.samples?.[0]?.values;
  return {
    schema: 'p1l-template/1',
    id: 'preview/component',
    name: component.name,
    media: { widthMm: W / DOTS_PER_MM, lengthMm: H / DOTS_PER_MM },
    elements: [
      {
        id: 'c',
        type: 'component',
        ref: component.id,
        x: Math.round((W - w) / 2),
        y: Math.round((H - h) / 2),
        w,
        h,
        ...(p ? { params: Object.fromEntries(Object.entries(p).filter((e): e is [string, string | number | boolean] => e[1] !== undefined)) } : {}),
      },
    ],
  };
}
