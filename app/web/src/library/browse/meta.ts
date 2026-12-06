/** Quiet meta lines for library cards: "Printed 2 h ago", "Edited yesterday". Pure (time passed in). */

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

function startOfDay(t: number): number {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/** "just now", "5 min ago", "2 h ago", "yesterday", "3 d ago", then a short date ("12 Nov", or "12 Nov 2025" in another year). */
export function ago(t: number, now: number = Date.now()): string {
  const dt = Math.max(0, now - t);
  if (dt < MIN) return 'just now';
  if (dt < HOUR) return `${Math.floor(dt / MIN)} min ago`;
  const days = Math.round((startOfDay(now) - startOfDay(t)) / DAY);
  if (days === 0) return `${Math.floor(dt / HOUR)} h ago`;
  if (days === 1) return 'yesterday';
  if (days < 7) return `${days} d ago`;
  const d = new Date(t);
  const sameYear = d.getFullYear() === new Date(now).getFullYear();
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }) });
}

/** Compact size for a meta line: "50 × 30 mm" → "50×30 mm". */
export function compactSize(label: string): string {
  return label.replace(/\s*×\s*/g, '×');
}
