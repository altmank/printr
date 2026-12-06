/** Recently picked icons, newest first, in localStorage. */
export const RECENTS_KEY = 'p1l.icons.recent';
export const RECENTS_MAX = 24;

/** `id` moved to the front, without duplicates, capped at `RECENTS_MAX`. */
export function pushRecent(list: readonly string[], id: string): string[] {
  return [id, ...list.filter((x) => x !== id)].slice(0, RECENTS_MAX);
}

/** Parse the stored value; anything malformed reads as no recents. */
export function parseRecents(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const value: unknown = JSON.parse(raw);
    if (!Array.isArray(value)) return [];
    return value.filter((x): x is string => typeof x === 'string' && x.includes(':')).slice(0, RECENTS_MAX);
  } catch {
    return [];
  }
}

export function loadRecents(): string[] {
  try {
    return parseRecents(localStorage.getItem(RECENTS_KEY));
  } catch {
    return []; // storage blocked (private mode, sandboxed iframe)
  }
}

export function saveRecent(id: string): string[] {
  const next = pushRecent(loadRecents(), id);
  try {
    localStorage.setItem(RECENTS_KEY, JSON.stringify(next));
  } catch {
    // storage full or blocked: recents are a convenience, so carry on
  }
  return next;
}
