/** mm rulers along the top and left of the canvas, synced with zoom and pan. Highlights the label and the selection. */
import type { Template } from '@p1l/core';
import type { ReactNode } from 'react';
import { DPM, selectionBounds } from '../model/geometry';
import type { View } from '../model/types';
import { tryLayout } from './Overlay';
import { rulerStep, type Size } from './viewMath';
import s from './EditorCanvas.module.css';

export const RULER_SIZE = 20;

interface AxisProps {
  /** Screen position of label 0 along this axis, relative to the ruler's own origin. */
  origin: number;
  /** Ruler length in px. */
  length: number;
  pxPerMm: number;
  span: [number, number];
  sel: [number, number] | null;
  vertical: boolean;
}

function minorStep(step: number): number {
  return step % 5 === 0 ? step / 5 : step / 2;
}

function Axis({ origin, length, pxPerMm, span, sel, vertical }: AxisProps) {
  const step = rulerStep(pxPerMm);
  const minor = minorStep(step);
  const showMinor = minor * pxPerMm >= 4;
  const first = Math.floor(-origin / pxPerMm / minor) * minor;
  const last = (length - origin) / pxPerMm;
  const nodes: ReactNode[] = [];
  const at = (mmv: number) => Math.round(origin + mmv * pxPerMm) + 0.5;
  const band = (a: number, b: number, cls: string | undefined, key: string) => {
    const p0 = origin + a * pxPerMm;
    const len = (b - a) * pxPerMm;
    nodes.push(vertical
      ? <rect key={key} className={cls} x={0} y={p0} width={RULER_SIZE} height={len} />
      : <rect key={key} className={cls} y={0} x={p0} height={RULER_SIZE} width={len} />);
  };
  band(span[0], span[1], s.rulerSpan, 'span');
  if (sel) band(sel[0], sel[1], s.rulerSel, 'sel');
  for (let i = 0, m = first; m <= last; i++, m = first + i * minor) {
    const major = Math.abs(m / step - Math.round(m / step)) < 1e-6;
    if (!major && !showMinor) continue;
    const p = at(m);
    const len = major ? 8 : 4;
    nodes.push(vertical
      ? <line key={`t${i}`} className={s.tick} x1={RULER_SIZE - len} x2={RULER_SIZE} y1={p} y2={p} />
      : <line key={`t${i}`} className={s.tick} y1={RULER_SIZE - len} y2={RULER_SIZE} x1={p} x2={p} />);
    if (major) {
      const label = String(Math.round(m));
      nodes.push(vertical
        ? <text key={`l${i}`} className={s.rulerText} transform={`translate(10 ${p + 3}) rotate(-90)`} textAnchor="start" dominantBaseline="middle">{label}</text>
        : <text key={`l${i}`} className={s.rulerText} x={p + 3} y={9} dominantBaseline="middle">{label}</text>);
    }
  }
  return <svg className={s.rulerSvg}>{nodes}</svg>;
}

export interface RulersProps {
  view: View;
  size: Size;
  label: Size;
  doc: Template;
  selection: readonly string[];
}

export function Rulers({ view, size, label, doc, selection }: RulersProps) {
  const pxPerMm = DPM * view.zoom;
  const b = selection.length > 0 && tryLayout(doc) ? selectionBounds(doc, selection) : undefined;
  const toMm = (d: number) => d / DPM;
  return (
    <>
      <div className={s.rulerTop} aria-hidden>
        <Axis
          origin={view.panX - RULER_SIZE} length={size.w - RULER_SIZE} pxPerMm={pxPerMm} vertical={false}
          span={[0, toMm(label.w)]} sel={b ? [toMm(b.x), toMm(b.x + b.w)] : null}
        />
      </div>
      <div className={s.rulerLeft} aria-hidden>
        <Axis
          origin={view.panY - RULER_SIZE} length={size.h - RULER_SIZE} pxPerMm={pxPerMm} vertical
          span={[0, toMm(label.h)]} sel={b ? [toMm(b.y), toMm(b.y + b.h)] : null}
        />
      </div>
      <div className={s.rulerCorner} aria-hidden />
    </>
  );
}
