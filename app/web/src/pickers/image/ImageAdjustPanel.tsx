import type { Dither } from '@p1l/core';
import { Loader2, RotateCcw } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { useSettings } from '@/app/settings';
import { Button, cx, NumberField, Segmented, Slider, Switch, type SegmentedOption } from '@/ui';
import type { ImagePatch, ImageTarget } from '../types';
import { paintBitmap, type ImageSource, type PackedBitmap } from './canvas';
import type { Size } from './crop';
import s from './ImageAdjustPanel.module.css';
import { useDitherPreview } from './useDitherPreview';

/** The tone settings the panel edits: the `image` element's fields minus `src`. */
export type ImageAdjust = Omit<ImagePatch, 'src'>;

export function defaultAdjust(dither: Dither): ImageAdjust {
  return { dither, threshold: 128, brightness: 0, contrast: 0, invert: false };
}

const DITHERS: SegmentedOption<Dither>[] = [
  { value: 'threshold', label: 'Threshold' },
  { value: 'floyd-steinberg', label: 'Floyd' },
  { value: 'atkinson', label: 'Atkinson' },
  { value: 'ordered', label: 'Ordered' },
];

const DITHER_HINT: Record<Dither, string> = {
  threshold: 'Threshold: pure black and white. Best for logos, text and line art.',
  'floyd-steinberg': 'Floyd–Steinberg: smooth gradients. Good for most photos.',
  atkinson: 'Atkinson: crisp, high-contrast photos with clean highlights.',
  ordered: 'Ordered: an even dot pattern. Predictable on flat greys.',
};

export interface ImageAdjustPanelProps {
  /** The image to print, already cropped and rotated. */
  image: ImageSource;
  /** The element's box in dots; the preview fits the image inside it. */
  target: ImageTarget;
  /** Controlled settings. Omit to let the panel keep its own, starting from the app's default dither. */
  value?: ImageAdjust;
  onChange?: (value: ImageAdjust) => void;
  className?: string;
}

/** Original next to a live 1-bit preview (core's dither, in a worker), plus the dither and tone controls. */
export function ImageAdjustPanel({ image, target, value, onChange, className }: ImageAdjustPanelProps) {
  const { dither: defaultDither } = useSettings();
  const [own, setOwn] = useState<ImageAdjust>(() => defaultAdjust(defaultDither));
  const v = value ?? own;
  const set = (patch: Partial<ImageAdjust>) => {
    const next = { ...v, ...patch };
    if (value === undefined) setOwn(next);
    onChange?.(next);
  };
  const defaults = defaultAdjust(defaultDither);
  const atDefaults = (Object.keys(defaults) as (keyof ImageAdjust)[]).every((k) => v[k] === defaults[k]);

  const box: Size = { w: target.widthDots, h: target.heightDots };
  const preview = useDitherPreview(image, box, v);
  const [view, setView] = useState<'print' | 'original'>('print');
  const usesThreshold = v.dither === 'threshold' || v.dither === 'ordered';

  return (
    <div className={cx(s.root, className)}>
      <div className={s.viewer} data-vaul-no-drag>
        <Segmented
          className={s.viewSwitch}
          full
          aria-label="Preview"
          value={view}
          onChange={setView}
          options={[
            { value: 'print', label: 'Print preview' },
            { value: 'original', label: 'Original' },
          ]}
        />
        <div className={s.frames}>
          <Frame title="Original" box={box} hidden={view !== 'original'}>
            {(scale) => <OriginalCanvas image={image} size={preview.size} scale={scale} />}
          </Frame>
          <Frame
            title="Print preview"
            box={box}
            hidden={view !== 'print'}
            busy={preview.busy}
            crisp
            paper
            caption={`${fmtMm(box.w)} × ${fmtMm(box.h)} mm`}
          >
            {(scale) => <DotsCanvas bitmap={preview.bitmap} size={preview.size} scale={scale} label="1-bit print preview" />}
          </Frame>
        </div>
        {preview.error && <p className={s.error}>Preview failed: {preview.error}</p>}
      </div>

      <div className={s.controls}>
        <div className={s.group}>
          <span className={s.groupLabel}>
            Dither
          </span>
          <Segmented full aria-label="Dither" value={v.dither} onChange={(d) => set({ dither: d })} options={DITHERS} />
          <span className={s.hint}>{DITHER_HINT[v.dither]}</span>
        </div>

        <div className={s.group}>
          <ToneRow
            label="Threshold"
            value={v.threshold}
            min={0}
            max={255}
            disabled={!usesThreshold}
            onChange={(threshold) => set({ threshold })}
          />
          {!usesThreshold && <span className={s.hint}>Threshold applies to Threshold and Ordered only.</span>}
          <ToneRow label="Brightness" value={v.brightness} min={-100} max={100} onChange={(brightness) => set({ brightness })} />
          <ToneRow label="Contrast" value={v.contrast} min={-100} max={100} onChange={(contrast) => set({ contrast })} />
        </div>

        <div className={s.footRow}>
          <Switch checked={v.invert} onChange={(invert) => set({ invert })} label="Invert" />
          <Button variant="ghost" size="sm" icon={<RotateCcw />} disabled={atDefaults} onClick={() => set(defaults)}>
            Reset
          </Button>
        </div>

        <DotsZoom bitmap={preview.bitmap} size={preview.size} />
      </div>
    </div>
  );
}

const fmtMm = (dots: number) => (dots / 8).toFixed(1).replace(/\.0$/, '');

function ToneRow({
  label, value, min, max, disabled, onChange,
}: { label: string; value: number; min: number; max: number; disabled?: boolean; onChange: (v: number) => void }) {
  return (
    <div className={cx(s.row, disabled && s.rowDisabled)}>
      <span className={s.rowLabel}>{label}</span>
      <Slider aria-label={label} value={value} min={min} max={max} disabled={disabled} onChange={onChange} />
      <NumberField
        className={s.rowNumber}
        aria-label={`${label} value`}
        value={value}
        min={min}
        max={max}
        disabled={disabled}
        onChange={onChange}
      />
    </div>
  );
}

/** Measures its box and hands children the largest scale that fits the target box (whole device pixels per dot when crisp). */
function Frame({
  title, box, hidden, busy, crisp, paper, caption, children,
}: {
  title: string;
  box: Size;
  hidden: boolean;
  busy?: boolean;
  crisp?: boolean;
  paper?: boolean;
  caption?: string;
  children: (scale: number) => ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const scale = useFitScale(ref, box, !!crisp);
  return (
    <figure className={s.frame} data-hidden={hidden || undefined}>
      <figcaption className={s.frameHead}>
        <span>{title}</span>
        {busy && <Loader2 className={s.spin} aria-label="Updating" />}
        {caption && <span className={s.frameCaption}>{caption}</span>}
      </figcaption>
      <div ref={ref} className={s.stage}>
        <div
          className={cx(s.box, paper && s.paper)}
          style={{ width: box.w * scale, height: box.h * scale }}
        >
          {children(scale)}
        </div>
      </div>
    </figure>
  );
}

function useFitScale(ref: RefObject<HTMLElement | null>, box: Size, crisp: boolean): number {
  const [scale, setScale] = useState(1);
  const { w, h } = box;
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => {
      const cs = getComputedStyle(el);
      const cw = el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
      const ch = el.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
      if (cw <= 0 || ch <= 0) return;
      let k = Math.min(cw / w, ch / h);
      if (crisp && k >= 1) {
        const dpr = window.devicePixelRatio || 1;
        k = Math.floor(k * dpr) / dpr;
      }
      setScale(k);
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref, w, h, crisp]);
  return scale;
}

function DotsCanvas({ bitmap, size, scale, label }: { bitmap: PackedBitmap | null; size: Size; scale: number; label: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (ref.current && bitmap) paintBitmap(ref.current, bitmap);
  }, [bitmap]);
  return (
    <canvas
      ref={ref}
      role="img"
      aria-label={label}
      className={s.dots}
      width={size.w}
      height={size.h}
      style={{ width: size.w * scale, height: size.h * scale }}
    />
  );
}

function OriginalCanvas({ image, size, scale }: { image: ImageSource; size: Size; scale: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const cssW = size.w * scale;
  const cssH = size.h * scale;
  const dpr = typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1;
  const pxW = Math.max(1, Math.round(cssW * dpr));
  const pxH = Math.max(1, Math.round(cssH * dpr));
  useEffect(() => {
    const c = ref.current;
    const ctx = c?.getContext('2d');
    if (!c || !ctx) return;
    ctx.imageSmoothingQuality = 'high';
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.drawImage(image, 0, 0, c.width, c.height);
  }, [image, pxW, pxH]);
  return <canvas ref={ref} role="img" aria-label="Original image" width={pxW} height={pxH} style={{ width: cssW, height: cssH }} />;
}

const ZOOMS: SegmentedOption<'1' | '2' | '4'>[] = [
  { value: '1', label: '1×' },
  { value: '2', label: '2×' },
  { value: '4', label: '4×' },
];

/** The dots at whole-pixel zoom: 1× is one CSS pixel per dot; larger zooms scroll. */
function DotsZoom({ bitmap, size }: { bitmap: PackedBitmap | null; size: Size }) {
  const [zoom, setZoom] = useState<'1' | '2' | '4'>('1');
  return (
    <figure className={s.zoom}>
      <figcaption className={s.zoomHead}>
        <span className={s.groupLabel}>Dots up close</span>
        <Segmented aria-label="Zoom" value={zoom} onChange={setZoom} options={ZOOMS} />
      </figcaption>
      <div className={s.zoomScroll} tabIndex={0} aria-label="Zoomed print preview, scrollable">
        <div className={s.paper}>
          <DotsCanvas bitmap={bitmap} size={size} scale={Number(zoom)} label={`Print preview at ${zoom}×`} />
        </div>
      </div>
    </figure>
  );
}
