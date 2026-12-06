import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { moveCrop, nudgeStep, resizeCrop, type Corner, type Rect, type Size } from './crop';
import s from './CropStage.module.css';

const CORNERS: readonly Corner[] = ['nw', 'ne', 'sw', 'se'];
const CORNER_NAME: Record<Corner, string> = { nw: 'top left', ne: 'top right', sw: 'bottom left', se: 'bottom right' };

export interface CropStageProps {
  /** The rotated source. */
  image: HTMLCanvasElement;
  crop: Rect;
  /** Width / height lock, or null for free. */
  aspect: number | null;
  onChange: (crop: Rect) => void;
}

interface Drag {
  mode: 'move' | Corner;
  pointerId: number;
  x0: number;
  y0: number;
  start: Rect;
  scale: number;
}

/** The image fitted to the stage with a crop box: drag to move, drag a corner to resize, arrow keys to nudge. */
export function CropStage({ image, crop, aspect, onChange }: CropStageProps) {
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drag = useRef<Drag | null>(null);
  const [scale, setScale] = useState(0);
  const [active, setActive] = useState(false);
  const hintId = useId();
  const size: Size = { w: image.width, h: image.height };

  useLayoutEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const update = () => {
      const cs = getComputedStyle(el);
      const w = el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
      const h = el.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
      if (w > 0 && h > 0) setScale(Math.min(w / image.width, h / image.height));
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [image]);

  const dispW = Math.max(1, Math.round(image.width * scale));
  const dispH = Math.max(1, Math.round(image.height * scale));

  useEffect(() => {
    const c = canvasRef.current;
    const ctx = c?.getContext('2d');
    if (!c || !ctx || scale <= 0) return;
    const dpr = window.devicePixelRatio || 1;
    c.width = Math.min(image.width, Math.round(dispW * dpr));
    c.height = Math.min(image.height, Math.round(dispH * dpr));
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(image, 0, 0, c.width, c.height);
  }, [image, dispW, dispH, scale]);

  const box = { left: crop.x * scale, top: crop.y * scale, width: crop.w * scale, height: crop.h * scale };

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || scale <= 0) return;
    const corner = (e.target as HTMLElement).dataset.corner as Corner | undefined;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    e.currentTarget.focus({ preventScroll: true });
    drag.current = { mode: corner ?? 'move', pointerId: e.pointerId, x0: e.clientX, y0: e.clientY, start: crop, scale };
    setActive(true);
  };

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.pointerId !== e.pointerId) return;
    const dx = (e.clientX - d.x0) / d.scale;
    const dy = (e.clientY - d.y0) / d.scale;
    if (d.mode === 'move') {
      onChange(moveCrop(d.start, dx, dy, size));
      return;
    }
    const left = d.mode === 'nw' || d.mode === 'sw';
    const top = d.mode === 'nw' || d.mode === 'ne';
    const cx = (left ? d.start.x : d.start.x + d.start.w) + dx;
    const cy = (top ? d.start.y : d.start.y + d.start.h) + dy;
    onChange(resizeCrop(d.start, d.mode, cx, cy, aspect, size));
  };

  const endDrag = (e: PointerEvent<HTMLDivElement>) => {
    if (drag.current?.pointerId !== e.pointerId) return;
    drag.current = null;
    setActive(false);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = nudgeStep(size, e.shiftKey);
    const delta: Record<string, [number, number]> = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    };
    const d = delta[e.key];
    if (!d) return;
    e.preventDefault();
    onChange(moveCrop(crop, d[0], d[1], size));
  };

  return (
    <div ref={stageRef} className={s.stage} data-vaul-no-drag>
      <div className={s.image} style={{ width: dispW, height: dispH, visibility: scale > 0 ? 'visible' : 'hidden' }}>
        <canvas ref={canvasRef} className={s.canvas} aria-hidden />
        <div className={s.shadeClip} aria-hidden>
          <div className={s.shade} style={box} />
        </div>
        <div
          className={s.crop}
          data-active={active || undefined}
          role="group"
          tabIndex={0}
          aria-label={`Crop area, ${Math.round(crop.w)} by ${Math.round(crop.h)} pixels`}
          aria-describedby={hintId}
          style={box}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onKeyDown={onKeyDown}
        >
          <span className={s.thirds} aria-hidden />
          {CORNERS.map((c) => (
            <span key={c} className={s.handle} data-corner={c} title={`Resize from ${CORNER_NAME[c]}`} aria-hidden />
          ))}
        </div>
      </div>
      <span id={hintId} className={s.srOnly}>
        Drag to move the crop, drag a corner to resize. Arrow keys nudge it; hold Shift to move faster.
      </span>
    </div>
  );
}
