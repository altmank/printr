import { useCallback, useEffect, useRef, useState } from 'react';
import type { FieldValues, Template } from '@p1l/core';
import { thumbCache, thumbKey } from './cache';
import { renderLabel, thumbnailValues, type RenderedLabel } from './renderLabel';

/**
 * Renders queue up and run one at a time on idle, so a grid of thumbnails never blocks input. Visible cards go first;
 * everything else renders in the background afterwards, so off-screen cards (below the fold, later in a scrolling
 * shelf) are ready before they're seen and no card waits for a scroll to finish loading.
 */
type Lane = 'now' | 'visible' | 'background';
interface Job {
  readonly key: string;
  lane: Lane;
  readonly run: () => Promise<void>;
}
const lanes: Record<Lane, Job[]> = { now: [], visible: [], background: [] };
const queued = new Map<string, Job>();
let running = false;
const idle = (cb: () => void) =>
  typeof requestIdleCallback === 'function' ? requestIdleCallback(cb, { timeout: 120 }) : setTimeout(cb, 1);

/** Longest one render may hold the queue; a stuck render fails instead of freezing every thumbnail after it. */
export const THUMB_TIMEOUT_MS = 10_000;

function next(): Job | undefined {
  return lanes.now.shift() ?? lanes.visible.shift() ?? lanes.background.shift();
}

function pump() {
  if (running) return;
  const job = next();
  if (!job) return;
  queued.delete(job.key);
  running = true;
  idle(() => {
    void job.run().finally(() => {
      running = false;
      pump();
    });
  });
}

const RANK: Record<Lane, number> = { now: 0, visible: 1, background: 2 };

/** Move a queued job to a more urgent lane (a background card scrolled into view). */
function promote(key: string, lane: Lane) {
  const job = queued.get(key);
  if (!job || RANK[lane] >= RANK[job.lane]) return;
  const from = lanes[job.lane];
  from.splice(from.indexOf(job), 1);
  job.lane = lane;
  if (lane === 'now') lanes.now.unshift(job);
  else lanes[lane].push(job);
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`thumbnail took longer than ${ms / 1000} s`)), ms);
    p.then(resolve, reject).finally(() => clearTimeout(t));
  });
}

const inflight = new Map<string, Promise<RenderedLabel>>();

/**
 * Render (or reuse) a thumbnail. Shared by every hook instance with the same key. `priority`: true = render next,
 * false = with the visible cards, 'background' = after everything visible.
 */
export function requestThumbnail(
  template: Template,
  values: FieldValues,
  scale: number,
  priority: boolean | 'background' = false,
): Promise<RenderedLabel> {
  const lane: Lane = priority === true ? 'now' : priority === 'background' ? 'background' : 'visible';
  const key = thumbKey(template, values, scale);
  const hit = thumbCache.get(key);
  if (hit) return Promise.resolve(hit);
  const pending = inflight.get(key);
  if (pending) {
    promote(key, lane);
    return pending;
  }
  const p = new Promise<RenderedLabel>((resolve, reject) => {
    const job: Job = {
      key,
      lane,
      run: () =>
        withTimeout(renderLabel(template, values, { scale }), THUMB_TIMEOUT_MS)
          .then((r) => {
            thumbCache.set(key, r);
            resolve(r);
          }, reject)
          .finally(() => inflight.delete(key)),
    };
    queued.set(key, job);
    if (lane === 'now') lanes.now.unshift(job);
    else lanes[lane].push(job);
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
}

/** A cached, lazily rendered label preview. `values` default to the template's first sample. */
export function useThumbnail(template: Template | undefined, values?: FieldValues, opts: UseThumbnailOptions = {}): ThumbnailState {
  const scale = opts.scale ?? 2;
  const vals = values ?? (template ? thumbnailValues(template) : undefined);
  const key = template ? thumbKey(template, vals, scale) : '';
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
    observer.current = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisible(true);
          observer.current?.disconnect();
        }
      },
      { rootMargin: '300px' },
    );
    observer.current.observe(el);
  }, []);

  useEffect(() => () => observer.current?.disconnect(), []);

  useEffect(() => {
    if (!template) return;
    const cached = thumbCache.get(key);
    if (cached) {
      setState({ key, label: cached, error: null });
      return;
    }
    let live = true;
    requestThumbnail(template, vals ?? {}, scale, opts.eager ? true : visible ? false : 'background').then(
      (label) => live && setState({ key, label, error: null }),
      (error: unknown) => live && setState({ key, label: null, error: error instanceof Error ? error : new Error(String(error)) }),
    );
    return () => {
      live = false;
    };
    // `key` covers template, values and scale; becoming visible promotes the queued render.
  }, [key, visible]);

  const current = state.key === key ? state : { label: thumbCache.get(key) ?? null, error: null };
  return { ref, label: current.label, error: current.error };
}
