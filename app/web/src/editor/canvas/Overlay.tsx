/**
 * Screen-space overlay above the label bitmap: grid, safe margin, zones, hover, selection with handles, smart guides,
 * marquee, drawing ghost and the size pill. Pure: everything comes from props, so a static showcase can draw it too.
 * Strokes sit on device-pixel centres so they stay 1 px sharp at every zoom and dpr. `view` must be the canvas's
 * screen view (`screenView`), the same transform the painted label uses.
 */
import type { Box, LayoutResult, Template } from '@p1l/core';
import type { CSSProperties, ReactNode } from 'react';
import { boxOf, cornersOf, layoutDoc, laidOut, lineEnds, mm, rotationOf, safeBox, selectionBounds, labelSize } from '../model/geometry';
import type { Guide } from '../model/snap';
import type { View } from '../model/types';
import { findElement } from '../model/tree';
import { isZoneSel, zoneIdOf, zoneSel } from '../model/types';
import { HANDLES, handleCursor, visibleHandles, visualAngle } from './handles';
import { crisp as crispPx } from './transform';
import s from './EditorCanvas.module.css';

export interface OverlayProps {
  doc: Template;
  /** Layout ids of text that did not fit (outlined in the danger colour). */
  overflow?: readonly string[];
  view: View;
  /** Device-pixel ratio (crisp strokes). */
  dpr?: number;
  selection: readonly string[];
  hoverId: string | null;
  editingTextId: string | null;
  grid: boolean;
  guides: readonly Guide[];
  /** Live marquee or drawing ghost, label dots. */
  marquee: Box | null;
  ghost: Box | null;
  /** Show the "w × h mm" pill under the selection (while resizing or drawing). */
  showSize: boolean;
  /** Bigger handles and hit areas for touch. */
  coarse: boolean;
  /** Draw handles (false in read-only canvases). */
  handles: boolean;
}

/** Screen view plus the device-pixel ratio, threaded to every mark. */
interface SV extends View {
  dpr: number;
}

interface ScreenBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

function screenBox(view: SV, b: Box): ScreenBox {
  const x0 = crispPx(view.panX + b.x * view.zoom, view.dpr);
  const y0 = crispPx(view.panY + b.y * view.zoom, view.dpr);
  const x1 = crispPx(view.panX + (b.x + b.w) * view.zoom, view.dpr);
  const y1 = crispPx(view.panY + (b.y + b.h) * view.zoom, view.dpr);
  return { x: x0, y: y0, w: Math.max(0, x1 - x0), h: Math.max(0, y1 - y0) };
}

const rotateAbout = (b: ScreenBox, angle: number): string | undefined =>
  angle ? `rotate(${angle} ${b.x + b.w / 2} ${b.y + b.h / 2})` : undefined;


const fmtMm = (dots: number): string => mm(dots).toFixed(1);

export const ROTATE_OFFSET = 24;
export const ROTATE_OFFSET_TOUCH = 44;

function Grid({ view, doc }: { view: SV; doc: Template }) {
  const step = 8 * view.zoom;
  if (step < 6) return null;
  const { w, h } = labelSize(doc);
  const lines: ReactNode[] = [];
  for (let i = 1; i < w / 8; i++) {
    const x = crispPx(view.panX + i * step, view.dpr);
    lines.push(<line key={`x${i}`} x1={x} x2={x} y1={view.panY} y2={view.panY + h * view.zoom} className={i % 5 === 0 ? s.gridMajor : s.grid} />);
  }
  for (let j = 1; j < h / 8; j++) {
    const y = crispPx(view.panY + j * step, view.dpr);
    lines.push(<line key={`y${j}`} y1={y} y2={y} x1={view.panX} x2={view.panX + w * view.zoom} className={j % 5 === 0 ? s.gridMajor : s.grid} />);
  }
  return <g>{lines}</g>;
}

/** Outline of one selectable target (element or zone), rotated like the element. */
function Outline({ doc, view, id, className }: { doc: Template; view: SV; id: string; className: string | undefined }) {
  const le = isZoneSel(id) ? undefined : laidOut(doc, id);
  if (le?.element.type === 'line') {
    const ends = lineEnds(doc, le);
    if (!ends) return null;
    return (
      <line
        className={className}
        x1={view.panX + ends.x1 * view.zoom} y1={view.panY + ends.y1 * view.zoom}
        x2={view.panX + ends.x2 * view.zoom} y2={view.panY + ends.y2 * view.zoom}
      />
    );
  }
  const pts = cornersOf(doc, id);
  if (!pts) return null;
  const sp = pts.map((q) => ({ x: view.panX + q.x * view.zoom, y: view.panY + q.y * view.zoom }));
  // Axis-aligned outlines (any right angle) sit on device-pixel centres; free angles keep exact corners.
  const square = sp.every((q, i) => {
    const n = sp[(i + 1) % sp.length] ?? q;
    return Math.abs(q.x - n.x) < 1e-6 || Math.abs(q.y - n.y) < 1e-6;
  });
  const pt = (v: number) => (square ? crispPx(v, view.dpr) : v);
  return <polygon className={className} points={sp.map((q) => `${pt(q.x)},${pt(q.y)}`).join(' ')} />;
}

/** Touch area of one handle, CSS px: 44 for touch (the minimum target), 16 for a mouse. */
const handleHit = (coarse: boolean): number => (coarse ? 44 : 16);

/**
 * One handle. `out` points away from the box (−0.5…0.5 per axis): on touch the hit area leans outward by a quarter of
 * its size, so small boxes keep their middle free for dragging while every handle stays a full 44 px target.
 */
function HandleSquare({ id, cx, cy, coarse, cursor, dpr, out = { u: 0, v: 0 } }: { id: string; cx: number; cy: number; coarse: boolean; cursor: string; dpr: number; out?: { u: number; v: number } }) {
  const size = coarse ? 12 : 8;
  const hit = handleHit(coarse);
  const lean = coarse ? hit / 2 : 0;
  return (
    <g data-handle={id} data-testid={`handle-${id}`} style={{ cursor }} className={s.handle}>
      <rect className={s.hit} x={cx - hit / 2 + out.u * lean} y={cy - hit / 2 + out.v * lean} width={hit} height={hit} />
      <rect className={s.handleBox} x={crispPx(cx - size / 2, dpr)} y={crispPx(cy - size / 2, dpr)} width={size} height={size} rx={1.5} />
    </g>
  );
}

/** Single selection: box, 8 resize handles and the rotation handle; lines get endpoint handles instead. */
function Handles({ doc, view, id, coarse }: { doc: Template; view: SV; id: string; coarse: boolean }) {
  const le = isZoneSel(id) ? undefined : laidOut(doc, id);
  if (le?.element.locked) return null;
  if (le?.element.type === 'line') {
    const ends = lineEnds(doc, le);
    if (!ends) return null;
    return (
      <g>
        <HandleSquare id="p1" cx={view.panX + ends.x1 * view.zoom} cy={view.panY + ends.y1 * view.zoom} coarse={coarse} cursor="crosshair" dpr={view.dpr} />
        <HandleSquare id="p2" cx={view.panX + ends.x2 * view.zoom} cy={view.panY + ends.y2 * view.zoom} coarse={coarse} cursor="crosshair" dpr={view.dpr} />
      </g>
    );
  }
  const b = boxOf(doc, id);
  if (!b) return null;
  const sb = screenBox(view, b);
  const angle = isZoneSel(id) ? 0 : visualAngle(rotationOf(doc, id));
  const rotatable = !isZoneSel(id);
  const top = sb.y;
  const midX = sb.x + sb.w / 2;
  const shown = visibleHandles(sb.w, sb.h, handleHit(coarse));
  // Touch: the top handle's target reaches 33 px up, so the rotate knob sits higher to keep its own target clear.
  const rotOff = coarse ? ROTATE_OFFSET_TOUCH : ROTATE_OFFSET;
  return (
    <g transform={rotateAbout(sb, angle)}>
      {rotatable && (
        <>
          <line className={s.stem} x1={crispPx(midX, view.dpr)} x2={crispPx(midX, view.dpr)} y1={top} y2={top - rotOff + 5} />
          <g data-handle="rotate" data-testid="handle-rotate" className={s.handle} style={{ cursor: 'grab' }}>
            <circle className={s.hit} cx={midX} cy={top - rotOff} r={coarse ? 22 : 9} />
            <circle className={s.handleBox} cx={crispPx(midX, view.dpr)} cy={crispPx(top - rotOff, view.dpr)} r={coarse ? 6 : 4.5} />
          </g>
        </>
      )}
      {HANDLES.filter((h) => shown.includes(h.id)).map((h) => (
        <HandleSquare
          key={h.id}
          id={h.id}
          cx={sb.x + h.u * sb.w}
          cy={sb.y + h.v * sb.h}
          out={{ u: h.u - 0.5, v: h.v - 0.5 }}
          coarse={coarse}
          cursor={handleCursor(h.id, angle)}
          dpr={view.dpr}
        />
      ))}
    </g>
  );
}

/** A smart guide line with its optional mm distance pill. */
function GuideMark({ g, view }: { g: Guide; view: SV }) {
  const vertical = g.axis === 'x';
  const p = crispPx((vertical ? view.panX : view.panY) + g.pos * view.zoom, view.dpr);
  const a = (vertical ? view.panY : view.panX) + g.from * view.zoom;
  const b = (vertical ? view.panY : view.panX) + g.to * view.zoom;
  return vertical ? <line className={s.guide} x1={p} x2={p} y1={a} y2={b} /> : <line className={s.guide} y1={p} y2={p} x1={a} x2={b} />;
}

function guidePillPos(g: Guide, view: View): CSSProperties {
  const mid = (g.from + g.to) / 2;
  return g.axis === 'x'
    ? { left: view.panX + g.pos * view.zoom, top: view.panY + mid * view.zoom }
    : { left: view.panX + mid * view.zoom, top: view.panY + g.pos * view.zoom };
}

/** Core layout, or null when the engine cannot lay the document out yet (e.g. an unknown label size). */
export function tryLayout(doc: Template): LayoutResult | null {
  try {
    return layoutDoc(doc);
  } catch {
    return null;
  }
}

/** Component children report as `inst/child`; the canvas outlines the instance, which is what can be selected. */
export function overflowOwners(ids: readonly string[] = []): string[] {
  return [...new Set(ids.map((id) => id.split('/')[0] ?? id))];
}

export function Overlay(p: OverlayProps) {
  const { doc, selection } = p;
  const view: SV = { ...p.view, dpr: p.dpr ?? 1 };
  const lay = tryLayout(doc);
  if (!lay) return <div className={s.overlay} data-testid="canvas-overlay" />;
  const label = labelSize(doc);
  const safe = safeBox(doc);
  const showSafe = safe.w < label.w || safe.h < label.h;
  const sel = selection.filter((id) => id !== p.editingTextId);
  const single = sel.length === 1 ? sel[0] : undefined;
  const bounds = sel.length > 1 ? selectionBounds(doc, sel) : undefined;
  const sizeBox = p.ghost ?? (p.showSize && single ? boxOf(doc, single) : undefined);
  const hover = p.hoverId && !selection.includes(p.hoverId) && p.hoverId !== p.editingTextId ? p.hoverId : null;
  // Zone name tags only where they help (they would cover label content): the selected or hovered zone, and the zone
  // the selected element sits in.
  const zoneOf = (id: string) => (isZoneSel(id) ? zoneIdOf(id) : findElement(doc, id)?.zone);
  const named = new Set([...selection, ...(p.hoverId ? [p.hoverId] : [])].map(zoneOf).filter((z) => z !== undefined));
  return (
    <div className={s.overlay} data-testid="canvas-overlay">
      <svg className={s.svg}>
        {p.grid && <Grid view={view} doc={doc} />}
        {showSafe && (() => {
          const sb = screenBox(view, safe);
          return <rect className={s.safe} x={sb.x} y={sb.y} width={sb.w} height={sb.h} />;
        })()}
        {lay.zones.map((z) => {
          const sb = screenBox(view, z);
          return <rect key={z.id} className={s.zone} x={sb.x} y={sb.y} width={sb.w} height={sb.h} />;
        })}
        {overflowOwners(p.overflow).map((id) => <Outline key={`overflow:${id}`} doc={doc} view={view} id={id} className={s.overflow} />)}
        {hover && <Outline doc={doc} view={view} id={hover} className={s.hover} />}
        {sel.map((id) => <Outline key={id} doc={doc} view={view} id={id} className={sel.length > 1 ? s.outlineMulti : s.outline} />)}
        {bounds && (() => {
          const sb = screenBox(view, bounds);
          return <rect className={s.outline} x={sb.x} y={sb.y} width={sb.w} height={sb.h} />;
        })()}
        {single && p.handles && <Handles doc={doc} view={view} id={single} coarse={p.coarse} />}
        {p.guides.map((g, i) => <GuideMark key={i} g={g} view={view} />)}
        {p.marquee && (() => {
          const sb = screenBox(view, p.marquee);
          return <rect className={s.marquee} x={sb.x} y={sb.y} width={sb.w} height={sb.h} />;
        })()}
        {p.ghost && (() => {
          const sb = screenBox(view, p.ghost);
          return <rect className={s.ghost} x={sb.x} y={sb.y} width={sb.w} height={sb.h} />;
        })()}
      </svg>
      {lay.zones.filter((z) => named.has(z.id)).map((z) => {
        const own = p.handles && (doc.zones ?? []).some((dz) => dz.id === z.id);
        const active = selection.includes(zoneSel(z.id));
        return (
          <span
            key={z.id}
            className={s.zoneTag}
            data-zone={own ? z.id : undefined}
            data-active={active || undefined}
            style={{ left: view.panX + z.x * view.zoom, top: view.panY + z.y * view.zoom }}
          >
            {z.name ?? z.id}
          </span>
        );
      })}
      {p.guides.map((g, i) => g.label !== undefined && (
        <span key={i} className={s.pill} data-axis={g.axis} style={guidePillPos(g, view)}>
          {g.label} mm
        </span>
      ))}
      {overflowOwners(p.overflow).map((id) => {
        const pts = cornersOf(doc, id);
        if (!pts) return null;
        const x = Math.max(...pts.map((q) => q.x));
        const y = Math.min(...pts.map((q) => q.y));
        return (
          <span key={`cut:${id}`} className={s.cutBadge} data-testid="canvas-overflow-badge" style={{ left: view.panX + x * view.zoom, top: view.panY + y * view.zoom }}>
            Cut off
          </span>
        );
      })}
      {sizeBox && (
        <span className={`${s.pill} ${s.sizePill}`} style={{ left: view.panX + (sizeBox.x + sizeBox.w / 2) * view.zoom, top: view.panY + (sizeBox.y + sizeBox.h) * view.zoom + 10 }}>
          {fmtMm(sizeBox.w)} × {fmtMm(sizeBox.h)} mm
        </span>
      )}
    </div>
  );
}
