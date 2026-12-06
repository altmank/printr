import { Eye, EyeOff, Lock, LockOpen, RotateCw } from 'lucide-react';
import { useMemo } from 'react';
import { InspectorSection, IconButton, NumberField, Segmented } from '@/ui';
import { moveBy, setBox, setHidden, setLocked, update } from '../../model/commands';
import { useEditor, useEditorStore } from '../../model/context';
import { boxOf, laidOut, lineEnds, selectionBounds } from '../../model/geometry';
import type { Element, LineElement } from '@p1l/core';
import { Caption, MmField, Row } from '../controls';
import { shared } from '../mixed';
import { normDeg } from '../units';

const ROTATIONS = ['0', '90', '180', '270'] as const;

/**
 * One line: its start and end points, the whole dots it is drawn between (its box also covers half the stroke, so
 * odd strokes would read as half dots).
 */
function LineEnds({ line }: { line: LineElement }) {
  const store = useEditorStore();
  const doc = useEditor((st) => st.doc);
  const le = laidOut(doc, line.id);
  const ends = le ? lineEnds(doc, le) : undefined;
  if (!ends) return null;
  const ox = ends.x1 - line.x1;
  const oy = ends.y1 - line.y1;
  const set = (patch: Partial<Record<'x1' | 'y1' | 'x2' | 'y2', number>>) =>
    update(store, [line.id], patch, { coalesce: `inspector:ends:${line.id}`, label: 'Move line end' });
  return (
    <>
      <Row testId="inspector-position-start" label="Start">
        <MmField label="Start X" prefix="X" compact dots={ends.x1} onDots={(v) => set({ x1: v - ox })} />
        <MmField label="Start Y" prefix="Y" compact dots={ends.y1} onDots={(v) => set({ y1: v - oy })} />
      </Row>
      <Row testId="inspector-position-end" label="End">
        <MmField label="End X" prefix="X" compact dots={ends.x2} onDots={(v) => set({ x2: v - ox })} />
        <MmField label="End Y" prefix="Y" compact dots={ends.y2} onDots={(v) => set({ y2: v - oy })} />
      </Row>
      <Caption>{`In mm. Dots: ${Math.round(ends.x1)}, ${Math.round(ends.y1)} → ${Math.round(ends.x2)}, ${Math.round(ends.y2)}`}</Caption>
    </>
  );
}

/** Position & size in mm, rotation, lock/hide. One element edits its box (a line: its ends); several move together. */
export function GeometrySection({ els }: { els: Element[] }) {
  const store = useEditorStore();
  const doc = useEditor((st) => st.doc);
  const ids = useMemo(() => els.map((e) => e.id), [els]);
  const single = els.length === 1 ? els[0] : undefined;
  const box = useMemo(() => (single ? boxOf(doc, single.id) : selectionBounds(doc, ids)), [doc, single, ids]);
  const hasRotation = els.every((e) => e.type !== 'line');
  const rotation = shared(els, (e) => (e.type === 'line' ? 0 : normDeg(e.rotation ?? 0)));
  const locked = els.every((e) => e.locked === true);
  const hidden = els.every((e) => e.hidden === true);
  const key = `inspector:box:${ids.join(',')}`;

  const setEdge = (prop: 'x' | 'y' | 'w' | 'h', v: number) => {
    if (!box) return;
    if (single) {
      setBox(store, single.id, { ...box, [prop]: Math.max(prop === 'w' || prop === 'h' ? 1 : -Infinity, v) }, { coalesce: key });
    } else if (prop === 'x' || prop === 'y') {
      moveBy(store, ids, prop === 'x' ? v - box.x : 0, prop === 'y' ? v - box.y : 0, { coalesce: key });
    }
  };
  const setRotation = (deg: number) => {
    const r = normDeg(deg);
    update(store, ids, { rotation: r === 0 ? undefined : r }, { coalesce: `inspector:rotation:${ids.join(',')}`, label: 'Rotate' });
  };

  return (
    <InspectorSection
      title={single ? 'Position and size' : `${els.length} selected`}
      actions={
        <>
          <IconButton
            size="sm"
            label={locked ? 'Unlock' : 'Lock'}
            pressed={locked}
            icon={locked ? <Lock /> : <LockOpen />}
            onClick={() => setLocked(store, ids, !locked)}
            data-testid="inspector-position-lock"
          />
          <IconButton
            size="sm"
            label={hidden ? 'Show' : 'Hide'}
            pressed={hidden}
            icon={hidden ? <EyeOff /> : <Eye />}
            onClick={() => setHidden(store, ids, !hidden)}
            data-testid="inspector-position-hide"
          />
        </>
      }
    >
      {single?.type === 'line' ? <LineEnds line={single} /> : (
        <>
          <Row testId="inspector-position-xy" label="Position">
            <MmField label="X position" prefix="X" compact dots={box ? box.x : null} onDots={(v) => setEdge('x', v)} />
            <MmField label="Y position" prefix="Y" compact dots={box ? box.y : null} onDots={(v) => setEdge('y', v)} />
          </Row>
          <Row testId="inspector-position-wh" label="Size">
            <MmField label="Width" prefix="W" compact min={0.125} dots={box ? box.w : null} onDots={(v) => setEdge('w', v)} disabled={!single} />
            <MmField label="Height" prefix="H" compact min={0.125} dots={box ? box.h : null} onDots={(v) => setEdge('h', v)} disabled={!single} />
          </Row>
          {box && (
            <Caption>
              {single
                ? `In mm. Dots: X ${Math.round(box.x)} · Y ${Math.round(box.y)} · ${Math.round(box.w)} × ${Math.round(box.h)}`
                : 'In mm. Resize a multi-selection on the canvas.'}
            </Caption>
          )}
        </>
      )}
      {hasRotation && (
        <>
          <Row testId="inspector-position-rotation" label="Rotation">
            <Segmented
              aria-label="Rotation"
              value={rotation !== null && (ROTATIONS as readonly string[]).includes(String(rotation)) ? (String(rotation) as (typeof ROTATIONS)[number]) : null}
              onChange={(v) => setRotation(Number(v))}
              options={ROTATIONS.map((r) => ({ value: r, label: `${r}°` }))}
              full
            />
          </Row>
          <Row testId="inspector-position-angle" label="Free angle">
            <NumberField aria-label="Free rotation in degrees" prefix={<RotateCw size={12} aria-hidden />} suffix="°" value={rotation} onChange={setRotation} step={1} />
          </Row>
        </>
      )}
    </InspectorSection>
  );
}
