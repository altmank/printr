import {
  Barcode, Circle, Component as ComponentIcon, Image, LayoutTemplate, LibraryBig, Minus, QrCode, Smile, Square, SquareDashed, Type,
} from 'lucide-react';
import { useMemo, useState, type DragEvent, type ReactNode } from 'react';
import { ShapeKind, type Layout } from '@p1l/core';
import { catalog } from '@/library/catalog';
import { ComponentBrowser, IconPicker, ImageImport } from '@/pickers';
import { Button, EmptyState, InspectorSection } from '@/ui';
import { insertComponent, insertElement, insertIcon, insertImage, type InsertKind } from '../../model/commands';
import { useEditor, useEditorStore } from '../../model/context';
import { labelSize } from '../../model/geometry';
import { SHAPE_LABELS } from '../inspector/ShapeSection';
import ps from '../panels.module.css';
import { applyLayoutZones, INSERT_MIME, layoutsFor } from './insertHelpers';
import s from './insert.module.css';
import { ShapePreview } from './ShapePreview';

const ELEMENTS: { kind: InsertKind; label: string; icon: ReactNode }[] = [
  { kind: 'text', label: 'Text', icon: <Type /> },
  { kind: 'rect', label: 'Rectangle', icon: <Square /> },
  { kind: 'ellipse', label: 'Ellipse', icon: <Circle /> },
  { kind: 'line', label: 'Line', icon: <Minus /> },
  { kind: 'qr', label: 'QR code', icon: <QrCode /> },
  { kind: 'barcode', label: 'Barcode', icon: <Barcode /> },
  { kind: 'zone', label: 'Zone', icon: <SquareDashed /> },
];

const onDragStart = (kind: InsertKind) => (e: DragEvent<HTMLButtonElement>) => {
  e.dataTransfer.setData(INSERT_MIME, kind);
  e.dataTransfer.effectAllowed = 'copy';
};

/** Left-panel "Insert": element tiles, preset shapes, library components and layouts. Click adds at the label centre. */
export function InsertPanel() {
  const store = useEditorStore();
  const media = useEditor((st) => st.doc.media);
  const [picker, setPicker] = useState<'icon' | 'image' | 'component' | null>(null);
  const closer = (open: boolean) => !open && setPicker(null);

  const target = useMemo(() => {
    const { w, h } = labelSize({ media });
    return { widthDots: Math.round(w * 0.6), heightDots: Math.round(h * 0.6) };
  }, [media]);
  const components = useMemo(() => [...catalog.components.entries()], []);
  const layouts = useMemo(() => layoutsFor(catalog.layouts, media.size), [media.size]);

  const applyLayout = (layout: Layout) =>
    store.transact(`Layout ${layout.name}`, (d) => {
      d.zones = applyLayoutZones(d.zones, layout.zones);
    });

  return (
    <div className={ps.panel} data-testid="insert-panel">
      <InspectorSection title="Elements">
        <div className={s.grid}>
          {ELEMENTS.map((t) => (
            <button
              key={t.kind}
              type="button"
              className={s.tile}
              draggable
              onDragStart={onDragStart(t.kind)}
              onClick={() => insertElement(store, t.kind)}
              data-testid={`insert-${t.kind}`}
              title={`Add ${t.label.toLowerCase()} (or drag onto the label)`}
            >
              {t.icon}
              <span className={s.tileLabel}>{t.label}</span>
            </button>
          ))}
          <button type="button" className={s.tile} onClick={() => setPicker('icon')} data-testid="insert-icon" title="Pick an icon">
            <Smile />
            <span className={s.tileLabel}>Icon…</span>
          </button>
          <button type="button" className={s.tile} onClick={() => setPicker('image')} data-testid="insert-image" title="Import a picture">
            <Image />
            <span className={s.tileLabel}>Image…</span>
          </button>
        </div>
      </InspectorSection>

      <InspectorSection title="Shapes">
        <div className={s.shapes}>
          {ShapeKind.options.map((k) => {
            const kind: InsertKind = `shape:${k}`;
            return (
              <button
                key={k}
                type="button"
                className={`${s.tile} ${s.shapeTile}`}
                draggable
                onDragStart={onDragStart(kind)}
                onClick={() => insertElement(store, kind)}
                data-testid={`insert-shape-${k}`}
                title={`Add ${SHAPE_LABELS[k].toLowerCase()}`}
                aria-label={`Add ${SHAPE_LABELS[k].toLowerCase()}`}
              >
                <ShapePreview kind={k} />
              </button>
            );
          })}
        </div>
      </InspectorSection>

      <InspectorSection
        title="Components"
        actions={
          components.length > 0 ? (
            <Button size="sm" variant="ghost" icon={<LibraryBig />} onClick={() => setPicker('component')} data-testid="insert-component-browse">
              Browse
            </Button>
          ) : undefined
        }
      >
        {components.length === 0 ? (
          <EmptyState icon={<ComponentIcon />} title="No components yet">
            Components are reusable pieces (a warning band, a QR block) from the label library. They appear here once the
            library has some.
          </EmptyState>
        ) : (
          <ul className={s.list}>
            {components.map(([id, c]) => (
              <li key={id}>
                <button type="button" className={s.item} onClick={() => insertComponent(store, id, c.size)} data-testid={`insert-component-${id}`}>
                  <ComponentIcon />
                  <span className={s.itemName}>{c.name}</span>
                  <span className={s.itemMeta}>{`${c.size.w / 8}×${c.size.h / 8} mm`}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </InspectorSection>

      <InspectorSection title="Layouts">
        {layouts.length === 0 ? (
          <EmptyState icon={<LayoutTemplate />} title="No layouts for this size">
            A layout is a set of zones (header, body, side column) that text and icons flow into. Pick another label size to
            see its layouts, or add zones yourself with the Zone tile.
          </EmptyState>
        ) : (
          <ul className={s.list}>
            {layouts.map(([id, l]) => (
              <li key={id}>
                <button
                  type="button"
                  className={s.item}
                  onClick={() => applyLayout(l)}
                  data-testid={`insert-layout-${id}`}
                  title="Adds this layout's zones. Elements in a zone with the same id follow it."
                >
                  <LayoutTemplate />
                  <span className={s.itemName}>{l.name}</span>
                  <span className={s.itemMeta}>{`${l.zones.length} ${l.zones.length === 1 ? 'zone' : 'zones'}`}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </InspectorSection>

      <IconPicker open={picker === 'icon'} onOpenChange={closer} onPick={(icon) => insertIcon(store, icon)} />
      <ImageImport
        open={picker === 'image'}
        onOpenChange={closer}
        target={target}
        onDone={(r) => insertImage(store, r.patch, { w: r.naturalWidth, h: r.naturalHeight })}
      />
      <ComponentBrowser
        open={picker === 'component'}
        onOpenChange={closer}
        onPick={(id) => {
          const c = catalog.components.get(id);
          if (c) insertComponent(store, id, c.size);
        }}
      />
    </div>
  );
}
