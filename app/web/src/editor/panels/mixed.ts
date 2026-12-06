/** Multi-selection helpers: one value when every item agrees, `null` ("Mixed") when they differ. */

/** The value every item shares, or `null` when they differ (or the list is empty). Compares with `Object.is`. */
export function shared<T, V>(items: readonly T[], get: (item: T) => V): V | null {
  const first = items[0];
  if (first === undefined) return null;
  const v = get(first);
  for (let i = 1; i < items.length; i++) {
    const item = items[i] as T;
    if (!Object.is(get(item), v)) return null;
  }
  return v;
}

/** Like `shared`, but for booleans: `'indeterminate'` when they differ (for checkboxes and toggles). */
export function sharedFlag<T>(items: readonly T[], get: (item: T) => boolean): boolean | 'indeterminate' {
  const v = shared(items, get);
  return v === null ? 'indeterminate' : v;
}
