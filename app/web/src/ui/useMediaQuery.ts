import { useSyncExternalStore } from 'react';

export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (cb) => {
      const mql = window.matchMedia(query);
      mql.addEventListener('change', cb);
      return () => mql.removeEventListener('change', cb);
    },
    () => window.matchMedia(query).matches,
    () => false,
  );
}

/** Phone layout: narrow viewport. Touch density is handled in CSS by (pointer: coarse). */
export const PHONE_QUERY = '(max-width: 720px)';
export const useIsPhone = () => useMediaQuery(PHONE_QUERY);
