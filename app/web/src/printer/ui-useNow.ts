import { useEffect, useState } from 'react';

/**
 * Wall clock for a countdown to `until` (epoch ms). Ticks every `everyMs` with one interval, only while `until` is
 * set, and re-reads the clock whenever `until` changes. Returns the last read time.
 */
export function useNow(until: number | null, everyMs = 30_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    setNow(Date.now());
    if (until == null) return;
    const id = window.setInterval(() => setNow(Date.now()), everyMs);
    return () => window.clearInterval(id);
  }, [until, everyMs]);
  return now;
}
