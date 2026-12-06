/**
 * Binding a component's `"{param}"` references (`size`, `stroke`, `radius`, `module`) to numbers, turning its
 * `ComponentElement`s into plain `Element`s that layout and painters understand.
 */
import { PARAM_REF_KEYS, ParamRef, type ComponentElement, type Element } from '../schema/elements.ts';

export type ParamRefIssue = (path: string, message: string) => void;

/**
 * Replace each `ParamRef` with the number `interpolate(ref)` yields (`radius` also accepts `pill`). A ref that
 * doesn't resolve to a finite number is dropped, so the element's default applies, and reported to `onIssue`.
 * `path` is relative to the elements array, e.g. `[2].children[0].size`.
 */
export function bindParamRefs(elements: readonly ComponentElement[], interpolate: (text: string) => string, onIssue?: ParamRefIssue): Element[] {
  return elements.map((el, i) => bind(el, `[${i}]`, interpolate, onIssue));
}

function bind(el: ComponentElement, path: string, interpolate: (text: string) => string, onIssue?: ParamRefIssue): Element {
  const out: Record<string, unknown> = { ...el };
  for (const key of PARAM_REF_KEYS) {
    const v = out[key];
    if (!ParamRef.safeParse(v).success) continue;
    const text = interpolate(v as string).trim();
    const n = Number(text);
    if (key === 'radius' && text === 'pill') out[key] = text;
    else if (text !== '' && Number.isFinite(n)) out[key] = n;
    else {
      delete out[key];
      onIssue?.(`${path}.${key}`, `${key} ${v as string} is "${text}", not a number; using the default`);
    }
  }
  if (el.type === 'group') out.children = el.children.map((c, j) => bind(c, `${path}.children[${j}]`, interpolate, onIssue));
  // Every ParamRef-able key now holds what the plain Element schema allows.
  return out as unknown as Element;
}
