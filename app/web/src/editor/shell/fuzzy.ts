/**
 * Small fuzzy matcher for the command palette: every query character must appear in order. Scores favour prefix
 * matches, word starts and consecutive runs; shorter targets win ties.
 */

/** Score `text` against `query` (case-insensitive). `null` = no match. Higher is better. */
export function fuzzyScore(query: string, text: string): number | null {
  const q = query.trim().toLowerCase();
  if (!q) return 0;
  const t = text.toLowerCase();
  let score = 0;
  let ti = 0;
  let run = 0;
  for (const ch of q) {
    if (ch === ' ') {
      run = 0;
      continue;
    }
    const at = t.indexOf(ch, ti);
    if (at < 0) return null;
    const wordStart = at === 0 || /[\s\-_/:.]/.test(t[at - 1] ?? '');
    run = at === ti && ti > 0 ? run + 1 : 0;
    score += 1 + (wordStart ? 6 : 0) + run * 3 - Math.min(at - ti, 5) * 0.5;
    ti = at + 1;
  }
  if (t.startsWith(q)) score += 10;
  return score - t.length * 0.01;
}

/** Items that match, best first. `keys` lists the strings to search per item (label, keywords); the best one counts. */
export function fuzzyFilter<T>(items: readonly T[], query: string, keys: (item: T) => readonly string[]): T[] {
  if (!query.trim()) return [...items];
  const scored: { item: T; score: number; i: number }[] = [];
  items.forEach((item, i) => {
    let best: number | null = null;
    for (const k of keys(item)) {
      const s = fuzzyScore(query, k);
      if (s !== null && (best === null || s > best)) best = s;
    }
    if (best !== null) scored.push({ item, score: best, i });
  });
  scored.sort((a, b) => b.score - a.score || a.i - b.i);
  return scored.map((s) => s.item);
}
