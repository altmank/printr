/** When to prefetch the icon sets the user hasn't asked for yet. */
import { getPlatform } from '@/platform';

interface NetworkHints {
  connection?: { saveData?: boolean };
}

/** Not on Android (phones pay for the megabytes in data and battery), and not with the browser's data saver on. */
export function prefetchAllowed(): boolean {
  const saveData = (navigator as Navigator & NetworkHints).connection?.saveData === true;
  return !saveData && getPlatform().kind !== 'android';
}

/** Runs `task` when the browser is idle (or after a short delay where `requestIdleCallback` is missing). Returns a cancel. */
export function onIdle(task: () => void): () => void {
  if (typeof requestIdleCallback === 'function') {
    const handle = requestIdleCallback(task, { timeout: 5000 });
    return () => cancelIdleCallback(handle);
  }
  const handle = setTimeout(task, 1500);
  return () => clearTimeout(handle);
}
