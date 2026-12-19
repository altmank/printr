import { useCallback, useEffect, useRef, useState } from 'react';
import type { FieldValues, MediaSpec, Template } from '@p1l/core';
import { thumbCache, thumbKey } from './cache';
import { renderLabel, thumbnailValues, type RenderedLabel } from './renderLabel';

/** Renders queue up and run one at a time on idle, so a grid of thumbnails never blocks input. */
interface Job {
  readonly key: string;
  readonly run: () => Promise<void>;
}
const queue: Job[] = [];
let running = false;
const idle = (cb: () => void) =>
  typeof requestIdleCallback === 'function' ? requestIdleCallback(cb, { timeout: 120 }) : setTimeout(cb, 1);

/** Longest one render may hold the queue; a stuck render fails instead of freezing every thumbnail after it. */
export const THUMB_TIMEOUT_MS = 10_000;

function pump() {
  if (running) return;
  const job = queue.shift();
  if (!job) return;
  running = true;
  idle(() => {
    void job.run().finally(() => {
      running = false;
      pump();
    });
  });
}

/** Move a queued job to the front (an eager preview asked for a thumbnail a card already queued). */
function promote(key: string) {
  const i = queue.findIndex((j) => j.key === key);
  if (i > 0) queue.unshift(...queue.splice(i, 1));
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`thumbnail took longer than ${ms / 1000} s`)), ms);
    p.then(resolve, reject).finally(() => clearTimeout(t));
  });
}

const inflight = new Map<string, Promise<RenderedLabel>>();

/** Render (or reuse) a thumbnail. Shared by every hook instance with the same key. `priority` renders it next. */
export function requestThumbnail(
  template: Template,
  values: FieldValues,
  scale: number,
  priority = false,
  media?: MediaSpec,
): Promise<RenderedLabel> {
  const key = mediaKey(thumbKey(template, values, scale), media);
  const hit = thumbCache.get(key);
  if (hit) return Promise.resolve(hit);
  const pending = inflight.get(key);
  if (pending) {
    if (priority) promote(key);
    return pending;
  }
  const p = new Promise<RenderedLabel>((resolve, reject) => {
    const job: Job = {
      key,
      run: () =>
        withTimeout(renderLabel(template, values, { scale, ...(media ? { media } : {}) }), THUMB_TIMEOUT_MS)
          .then((r) => {
            thumbCache.set(key, r);
            resolve(r);
          }, reject)
          .finally(() => inflight.delete(key)),
    };
    if (priority) queue.unshift(job);
    else queue.push(job);
    pump();
  });
  inflight.set(key, p);
  return p;
}

export interface ThumbnailState {
  /** Attach to the element whose visibility triggers the render. */
  ref: (el: Element | null) => void;
  /** null until rendered. */
  label: RenderedLabel | null;
  error: Error | null;
}

export interface UseThumbnailOptions {
  /** Integer preview scale (default 2: crisp when shown at up to 768 px wide). */
  scale?: number;
  /** Render now instead of when visible (above-the-fold heroes). */
  eager?: boolean;
  /** Lay out on other stock than the template's own (History: the roll it was printed on). */
  media?: MediaSpec | undefined;
}

/** Cache key for a render on other stock (the template's own media adds nothing). */
function mediaKey(key: string, media: MediaSpec | undefined): string {
  return media ? `${key}:${JSON.stringify(media)}` : key;
}

/** A cached, lazily rendered label preview. `values` default to the template's first sample. */
export function useThumbnail(template: Template | undefined, values?: FieldValues, opts: UseThumbnailOptions = {}): ThumbnailState {
  const scale = opts.scale ?? 2;
  const vals = values ?? (template ? thumbnailValues(template) : undefined);
  const media = opts.media;
  const key = template ? mediaKey(thumbKey(template, vals, scale), media) : '';
  const [state, setState] = useState<{ key: string; label: RenderedLabel | null; error: Error | null }>(() => ({
    key,
    label: key ? (thumbCache.get(key) ?? null) : null,
    error: null,
  }));
  const [visible, setVisible] = useState(!!opts.eager);
  const observer = useRef<IntersectionObserver | null>(null);

  const ref = useCallback((el: Element | null) => {
    observer.current?.disconnect();
    if (!el || typeof IntersectionObserver === 'undefined') {
      if (el) setVisible(true);
      return;
    }
    // Observe against the nearest scroller (a horizontal shelf, the page's scroll area): the viewport would never see
    // cards clipped by a scroller, so cards past the fold or later in a shelf would wait for a scroll to load.
    observer.current = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisible(true);
          observer.current?.disconnect();
        }
      },
      { root: scrollerOf(el), rootMargin: '900px' },
    );
    observer.current.observe(el);
  }, []);

  useEffect(() => () => observer.current?.disconnect(), []);

  useEffect(() => {
    if (!template || !visible) return;
    const cached = thumbCache.get(key);
    if (cached) {
      setState({ key, label: cached, error: null });
      return;
    }
    let live = true;
    requestThumbnail(template, vals ?? {}, scale, opts.eager, media).then(
      (label) => live && setState({ key, label, error: null }),
      (error: unknown) => live && setState({ key, label: null, error: error instanceof Error ? error : new Error(String(error)) }),
    );
    return () => {
      live = false;
    };
    // `key` covers template, values, scale and media.
  }, [key, visible]);

  const current = state.key === key ? state : { label: thumbCache.get(key) ?? null, error: null };
  return { ref, label: current.label, error: current.error };
}

/** The nearest ancestor that scrolls (overflow auto/scroll on either axis); null = the viewport. */
function scrollerOf(el: Element): Element | null {
  for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
    const st = getComputedStyle(p);
    if (/(auto|scroll)/.test(st.overflowX + st.overflowY)) return p;
  }
  return null;
}
