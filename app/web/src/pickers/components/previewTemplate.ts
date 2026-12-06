import { bindParamRefs, mediaInfo, resolveFields, type Component, type Element, type Template, type Zone } from '@p1l/core';
import { getComponent } from '@/library/catalog';
import { componentTemplate } from '@/render';

/** Shift a top-level element by (dx, dy). Zone-placed elements move with their zone instead. */
function offset(el: Element, dx: number, dy: number): Element {
  if (el.type === 'line') {
    return el.zone ? el : { ...el, x1: el.x1 + dx, y1: el.y1 + dy, x2: el.x2 + dx, y2: el.y2 + dy };
  }
  if (el.zone) return el;
  return { ...el, x: (el.x ?? 0) + dx, y: (el.y ?? 0) + dy };
}

/** Shift a zone given in dots. Percent and edge-anchored coordinates are relative to the label; left as they are. */
function shiftZone(z: Zone, dx: number, dy: number): Zone {
  return {
    ...z,
    ...(typeof z.x === 'number' ? { x: z.x + dx } : {}),
    ...(typeof z.y === 'number' ? { y: z.y + dy } : {}),
  };
}

/**
 * The component's own elements placed straight on a label, centred like `componentTemplate`. Used for components
 * the catalog can't resolve (the dev fixtures), since the renderer looks up instance refs in the catalog only.
 * Params become template fields and samples carry over, so the thumbnail shows the first sample.
 */
export function inlineComponentTemplate(c: Component): Template {
  const size = c.size.h > mediaInfo('30x50').height ? '50x80' : '30x50';
  const { width: W, height: H } = mediaInfo(size);
  const dx = Math.round((W - Math.min(c.size.w, W)) / 2);
  const dy = Math.round((H - Math.min(c.size.h, H)) / 2);
  return {
    schema: 'p1l-template/1',
    id: 'preview/component',
    name: c.name,
    media: { size },
    ...(c.params ? { fields: c.params } : {}),
    ...(c.zones ? { zones: c.zones.map((z) => shiftZone(z, dx, dy)) } : {}),
    ...(c.defaults ? { defaults: c.defaults } : {}),
    elements: bindParamRefs(c.elements, resolveFields(c.params ?? [], {}).interpolate).map((el) => offset(el, dx, dy)),
    ...(c.samples ? { samples: c.samples } : {}),
  };
}

const memo = new WeakMap<Component, Template>();

/**
 * A template that previews `c` on a label: an instance of the library component when the catalog knows it,
 * otherwise its elements inlined. Memoised per component object.
 */
export function previewTemplate(c: Component): Template {
  const hit = memo.get(c);
  if (hit) return hit;
  const t = getComponent(c.id) === c ? componentTemplate(c) : inlineComponentTemplate(c);
  memo.set(c, t);
  return t;
}
