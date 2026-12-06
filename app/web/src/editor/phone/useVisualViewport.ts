import { useEffect, useState } from 'react';

export interface ViewportBox {
  /** Bottom edge of the visible area in layout-viewport px (top of the on-screen keyboard). */
  bottom: number;
  /** Space the keyboard (or other UI) takes below the visible area. */
  occluded: number;
}

const read = (): ViewportBox => {
  const vv = window.visualViewport;
  const bottom = vv ? vv.offsetTop + vv.height : window.innerHeight;
  return { bottom, occluded: Math.max(0, window.innerHeight - bottom) };
};

/** Track `window.visualViewport` so UI can sit just above the soft keyboard. Only listens while `active`. */
export function useVisualViewport(active: boolean): ViewportBox {
  const [box, setBox] = useState<ViewportBox>(() => (typeof window === 'undefined' ? { bottom: 0, occluded: 0 } : read()));
  useEffect(() => {
    if (!active) return;
    const vv = window.visualViewport;
    const update = () => setBox(read());
    update();
    vv?.addEventListener('resize', update);
    vv?.addEventListener('scroll', update);
    window.addEventListener('resize', update);
    return () => {
      vv?.removeEventListener('resize', update);
      vv?.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
    };
  }, [active]);
  return box;
}
