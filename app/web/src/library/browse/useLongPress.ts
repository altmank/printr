import { useCallback, useEffect, useRef, type MouseEvent, type PointerEvent } from 'react';
import { getPlatform } from '@/platform';

const MOVE_TOLERANCE = 10; // px a finger may drift before the press counts as a scroll

/**
 * Touch/pen long-press (default 500 ms) with a light haptic tick. Mouse is ignored (it has right-click).
 * Spread the returned handlers on the element; `onClickCapture` swallows the click that ends a long press.
 */
export function useLongPress(onLongPress: () => void, ms = 500) {
  const timer = useRef<number | undefined>(undefined);
  const start = useRef<{ x: number; y: number } | null>(null);
  const fired = useRef(false);

  const clear = useCallback(() => {
    window.clearTimeout(timer.current);
    timer.current = undefined;
    start.current = null;
  }, []);
  useEffect(() => clear, [clear]);

  const onPointerDown = (e: PointerEvent) => {
    fired.current = false;
    if (e.pointerType === 'mouse' || !e.isPrimary) return;
    start.current = { x: e.clientX, y: e.clientY };
    timer.current = window.setTimeout(() => {
      fired.current = true;
      start.current = null;
      getPlatform().haptics.impact('light');
      onLongPress();
    }, ms);
  };
  const onPointerMove = (e: PointerEvent) => {
    const s = start.current;
    if (s && Math.hypot(e.clientX - s.x, e.clientY - s.y) > MOVE_TOLERANCE) clear();
  };
  const onClickCapture = (e: MouseEvent) => {
    if (!fired.current) return;
    fired.current = false;
    e.preventDefault();
    e.stopPropagation();
  };
  // The OS long-press callout (image save, text selection) would fight ours.
  const onContextMenu = (e: MouseEvent) => {
    if (start.current || fired.current) e.preventDefault();
  };

  return { onPointerDown, onPointerMove, onPointerUp: clear, onPointerCancel: clear, onClickCapture, onContextMenu };
}
