import { useMemo } from 'react';
import type { Zone } from '@p1l/core';
import { InspectorSection, TextField } from '@/ui';
import { setBox } from '../../model/commands';
import { useEditor, useEditorStore } from '../../model/context';
import { boxOf } from '../../model/geometry';
import { zoneSel } from '../../model/types';
import { Caption, MmField, Row } from '../controls';
import { usePatch } from '../hooks';
import { StackRows } from './StackRows';

/** A zone: name, box, padding and auto-layout. Elements with `zone: <id>` lay out inside it. */
export function ZoneSection({ zone }: { zone: Zone }) {
  const store = useEditorStore();
  const sel = zoneSel(zone.id);
  const ids = useMemo(() => [sel], [sel]);
  const patch = usePatch(ids);
  const doc = useEditor((st) => st.doc);
  const box = useMemo(() => boxOf(doc, sel), [doc, sel]);
  if (!box) return null;
  const setEdge = (prop: 'x' | 'y' | 'w' | 'h', v: number) => setBox(store, sel, { ...box, [prop]: v }, { coalesce: `inspector:box:${sel}` });
  return (
    <InspectorSection title={`Zone: ${zone.name ?? zone.id}`}>
      <Row testId="inspector-zone-name" label="Name">
        <TextField aria-label="Zone name" value={zone.name ?? ''} placeholder={zone.id} onChange={(e) => patch({ name: e.target.value || undefined }, 'name', 'Rename zone')} />
      </Row>
      <Row testId="inspector-zone-xy" label="Position">
        <MmField label="Zone X" prefix="X" compact dots={box.x} onDots={(v) => setEdge('x', v)} />
        <MmField label="Zone Y" prefix="Y" compact dots={box.y} onDots={(v) => setEdge('y', v)} />
      </Row>
      <Row testId="inspector-zone-wh" label="Size">
        <MmField label="Zone width" prefix="W" compact min={0.125} dots={box.w} onDots={(v) => setEdge('w', v)} />
        <MmField label="Zone height" prefix="H" compact min={0.125} dots={box.h} onDots={(v) => setEdge('h', v)} />
      </Row>
      <StackRows
        section="zone"
        stack={zone.stack}
        padding={zone.padding}
        onStack={(stack) => patch({ stack }, 'stack', 'Zone stack')}
        onPadding={(padding) => patch({ padding }, 'padding', 'Zone padding')}
      />
      <Caption>{`Sizes in mm. Elements placed in “${zone.name ?? zone.id}” fill it, or sit at their anchor when sized.`}</Caption>
    </InspectorSection>
  );
}
