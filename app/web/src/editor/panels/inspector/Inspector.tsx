import type { Element } from '@p1l/core';
import type { KeyboardEvent } from 'react';
import { InspectorSection } from '@/ui';
import { useEditor, useEditorStore } from '../../model/context';
import { Caption } from '../controls';
import { FieldsPanel } from '../fields/FieldsPanel';
import { useSelectionInfo } from '../hooks';
import s from '../panels.module.css';
import { ArrangeSection } from './ArrangeSection';
import { BarcodeSection } from './BarcodeSection';
import { ComponentSection } from './ComponentSection';
import { GeometrySection } from './GeometrySection';
import { GroupSection } from './GroupSection';
import { IconSection } from './IconSection';
import { ImageSection } from './ImageSection';
import { allOf } from './kinds';
import { LabelSection } from './LabelSection';
import { LineSection } from './LineSection';
import { QrSection } from './QrSection';
import { ShapeSection } from './ShapeSection';
import { TextSection } from './TextSection';
import { ZoneSection } from './ZoneSection';

/**
 * The contextual inspector. Nothing selected: the label and its fields. One element: position, arrange, then its
 * type section. Several: arrange (align/distribute), position, and the type section with "Mixed" values when they
 * share a type. A zone: its name, padding and stack.
 *
 * Scrubs and typing coalesce per property (see `usePatch`); a pointer-up, blur or Enter here ends the burst so the
 * next change is a new undo step.
 */
export function Inspector() {
  const store = useEditorStore();
  const { els, zones, ids } = useSelectionInfo();
  const end = () => store.endBurst();
  const onKeyUp = (e: KeyboardEvent) => {
    if (e.key === 'Enter') end();
  };

  return (
    <div className={s.panel} data-testid="inspector" onPointerUp={end} onBlur={end} onKeyUp={onKeyUp}>
      {ids.length === 0 ? (
        <>
          <LabelSection />
          <InspectorSection title="Fields">
            <FieldsPanel embedded />
          </InspectorSection>
        </>
      ) : (
        <>
          <Problems ids={ids} />
          {els.length > 0 && <GeometrySection els={els} />}
          {els.length > 0 && <ArrangeSection els={els} />}
          {els.length > 0 && <TypeSection els={els} />}
          {zones.length === 1 && zones[0] && <ZoneSection zone={zones[0]} />}
        </>
      )}
    </div>
  );
}

/** Why the renderer could not draw a selected element (component children count for their instance). */
function Problems({ ids }: { ids: readonly string[] }) {
  const problems = useEditor((st) => st.render.problems);
  const msgs = [...problems].filter(([id]) => ids.some((sel) => id === sel || id.startsWith(`${sel}/`))).map(([, m]) => m);
  if (msgs.length === 0) return null;
  return (
    <div className={s.problems}>
      {[...new Set(msgs)].map((m) => (
        <Caption key={m} tone="danger" testId="inspector-problem">
          Can't draw: {m}
        </Caption>
      ))}
    </div>
  );
}

/** The type-specific section, when every selected element shares it. */
function TypeSection({ els }: { els: Element[] }) {
  if (allOf(els, ['text'])) return <TextSection els={els} />;
  if (allOf(els, ['rect', 'ellipse', 'shape'])) return <ShapeSection els={els} />;
  if (allOf(els, ['line'])) return <LineSection els={els} />;
  if (allOf(els, ['image'])) return <ImageSection els={els} />;
  if (allOf(els, ['icon'])) return <IconSection els={els} />;
  if (allOf(els, ['qr'])) return <QrSection els={els} />;
  if (allOf(els, ['barcode'])) return <BarcodeSection els={els} />;
  if (allOf(els, ['group'])) return <GroupSection els={els} />;
  if (els.length === 1 && allOf(els, ['component']) && els[0]) return <ComponentSection el={els[0]} />;
  return null;
}
