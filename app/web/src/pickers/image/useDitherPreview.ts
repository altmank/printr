import type { DitherOptions } from '@p1l/core';
import { useEffect, useMemo, useRef, useState } from 'react';
import { scaledRgba, type ImageSource, type PackedBitmap } from './canvas';
import { fitToBox, type Size } from './crop';
import type { DitherRequest, DitherResponse } from './dither.worker';

export interface DitherPreview {
  /** Preview size in dots: the image fitted into the target box. */
  size: Size;
  bitmap: PackedBitmap | null;
  /** A newer request is still being dithered. */
  busy: boolean;
  error: string | null;
}

/**
 * Live 1-bit preview of `image` fitted to `target` dots, dithered in a worker with core's toBitmap1.
 * Requests coalesce: while one runs, only the newest waiting request is kept, so slider drags never queue up.
 */
export function useDitherPreview(image: ImageSource, target: Size, options: DitherOptions): DitherPreview {
  const { w: tw, h: th } = target;
  const size = useMemo(() => fitToBox({ w: image.width, h: image.height }, { w: tw, h: th }), [image, tw, th]);
  const rgba = useMemo(() => scaledRgba(image, size), [image, size]);

  const [state, setState] = useState<{ bitmap: PackedBitmap | null; busy: boolean; error: string | null }>({
    bitmap: null,
    busy: true,
    error: null,
  });
  const send = useRef<((req: DitherRequest) => void) | null>(null);
  const running = useRef(false);
  const pending = useRef<DitherRequest | null>(null);
  const latestId = useRef(0);

  useEffect(() => {
    const w = new Worker(new URL('./dither.worker.ts', import.meta.url), { type: 'module' });
    const post = (req: DitherRequest) => {
      running.current = true;
      w.postMessage(req, [req.rgba]);
    };
    send.current = post;
    w.onmessage = (e: MessageEvent<DitherResponse>) => {
      const res = e.data;
      running.current = false;
      const next = pending.current;
      pending.current = null;
      if (next) post(next);
      if (res.id !== latestId.current && next) return; // stale: a newer one is on its way
      setState(
        res.ok
          ? { bitmap: { width: res.width, height: res.height, stride: res.stride, data: new Uint8Array(res.data) }, busy: !!next, error: null }
          : (s) => ({ ...s, busy: !!next, error: res.message }),
      );
    };
    w.onerror = (e) => {
      running.current = false;
      setState((s) => ({ ...s, busy: false, error: e.message || 'Preview failed' }));
    };
    return () => {
      w.terminate();
      send.current = null;
      running.current = false;
      pending.current = null;
    };
  }, []);

  const { dither, threshold, brightness, contrast, invert } = options;
  useEffect(() => {
    const post = send.current;
    if (!post) return;
    const id = ++latestId.current;
    const req: DitherRequest = {
      id,
      width: size.w,
      height: size.h,
      rgba: rgba.slice().buffer,
      options: { dither, threshold, brightness, contrast, invert },
    };
    setState((s) => (s.busy ? s : { ...s, busy: true }));
    if (running.current) pending.current = req;
    else post(req);
  }, [rgba, size, dither, threshold, brightness, contrast, invert]);

  return { size, ...state };
}
