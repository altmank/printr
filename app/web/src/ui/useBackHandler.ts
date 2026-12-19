import { useEffect, useRef } from 'react';

/** Registers a back handler (latest first; returns true when it handled the event) and returns its unregister. */
export type BackRegistrar = (handler: () => boolean) => () => void;

let registrar: BackRegistrar = () => () => undefined;

/** The app wires the platform's hardware/gesture back here once (Android); elsewhere back stays a no-op. */
export function setBackRegistrar(r: BackRegistrar): void {
  registrar = r;
}

/**
 * While `active`, the system back gesture runs `handler` first (sheets close, editors finish) instead of leaving the
 * screen. `handler` returns true when it consumed the event.
 */
export function useBackHandler(active: boolean, handler: () => boolean): void {
  const ref = useRef(handler);
  ref.current = handler;
  useEffect(() => {
    if (!active) return;
    return registrar(() => ref.current());
  }, [active]);
}
