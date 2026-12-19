import {
  Barcode, ChevronDown, Circle, Component, Eye, EyeOff, Group, GripVertical, Image, Layers, Lock, LockOpen, Minus, QrCode,
  Shapes, Smile, Square, SquareDashed, Type,
} from 'lucide-react';
import { useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import type { Element, Template } from '@p1l/core';
import { EmptyState, IconButton, TextField } from '@/ui';
import { moveLayer, rename, select, setHidden, setLocked } from '../../model/commands';
import { useEditor, useEditorStore } from '../../model/context';
import { walk } from '../../model/tree';
import { zoneSel } from '../../model/types';
import ps from '../panels.module.css';
import { dropTarget, isWithin, layerName, layerRows, type DropPos, type LayerRow } from './layerTree';
import s from './layers.module.css';

const TYPE_ICONS: Record<Element['type'], ReactNode> = {
  text: <Type />,
  rect: <Square />,
  ellipse: <Circle />,
  line: <Minus />,
  shape: <Shapes />,
  image: <Image />,
  icon: <Smile />,
  qr: <QrCode />,
  barcode: <Barcode />,
  group: <Group />,
  component: <Component />,
};

interface Drag {
  id: string;
  pointerId: number;
  startY: number;
  active: boolean;
  over: { id: string; pos: DropPos } | null;
}

/** Layer tree: top-most first, groups expandable, zones as containers; select, rename, lock/hide, drag to reorder. */
export function LayersPanel() {
  const store = useEditorStore();
  const doc = useEditor((st) => st.doc);
  const selection = useEditor((st) => st.selection);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const [renaming, setRenaming] = useState<string | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const rowEls = useRef(new Map<string, HTMLDivElement>());

  // Groups that hold a selected element open automatically.
  const open = useMemo(() => {
    const auto = new Set(expanded);
    const sel = new Set(selection);
    walk(doc.elements, (el, parentId) => {
      if (parentId && sel.has(el.id)) auto.add(parentId);
    });
    return auto;
  }, [expanded, selection, doc]);
  const rows = useMemo(() => layerRows(doc.elements, open), [doc.elements, open]);
  const byId = useMemo(() => new Map(rows.map((r) => [r.el.id, r])), [rows]);
  const selected = useMemo(() => new Set(selection), [selection]);

  const toggleExpand = (id: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (open.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const onRowClick = (id: string, e: { shiftKey: boolean; metaKey: boolean; ctrlKey: boolean }) =>
    select(store, [id], e.shiftKey || e.metaKey || e.ctrlKey ? 'toggle' : 'replace');

  // ---- drag to reorder (pointer events; mouse from anywhere on the row, touch from the grip)
  const hitRow = (y: number): { id: string; pos: DropPos } | null => {
    for (const r of rows) {
      const el = rowEls.current.get(r.el.id);
      if (!el) continue;
      const b = el.getBoundingClientRect();
      if (y < b.top || y > b.bottom) continue;
      const f = (y - b.top) / b.height;
      if (r.el.type === 'group' && f > 0.25 && f < 0.75) return { id: r.el.id, pos: 'inside' };
      return { id: r.el.id, pos: f < 0.5 ? 'before' : 'after' };
    }
    return null;
  };
  const onPointerDown = (row: LayerRow, e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || renaming) return;
    const fromHandle = (e.target as HTMLElement).closest('[data-handle]') !== null;
    if (e.pointerType !== 'mouse' && !fromHandle) return;
    if (!fromHandle && (e.target as HTMLElement).closest('button, input')) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDrag({ id: row.el.id, pointerId: e.pointerId, startY: e.clientY, active: false, over: null });
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!drag || e.pointerId !== drag.pointerId) return;
    const active = drag.active || Math.abs(e.clientY - drag.startY) > 4;
    if (!active) return;
    const hit = hitRow(e.clientY);
    const valid = hit && !isWithin(doc, hit.id, drag.id) ? hit : null;
    setDrag({ ...drag, active, over: valid });
  };
  const onPointerUp = (e: PointerEvent<HTMLDivElement>) => {
    if (!drag || e.pointerId !== drag.pointerId) return;
    const over = drag.over;
    const target = over ? byId.get(over.id) : undefined;
    const from = byId.get(drag.id);
    if (drag.active && over && target && from) {
      const { parentId, index } = dropTarget(target, over.pos, from);
      moveLayer(store, drag.id, parentId, index);
      if (over.pos === 'inside') setExpanded((prev) => new Set(prev).add(over.id));
    }
    setDrag(null);
  };

  // ---- keyboard: ↑/↓ moves focus, Enter/Space selects, F2 renames
  const onKeyDown = (row: LayerRow, e: KeyboardEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget) return;
    const i = rows.indexOf(row);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const next = rows[i + (e.key === 'ArrowDown' ? 1 : -1)];
      if (next) rowEls.current.get(next.el.id)?.focus();
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onRowClick(row.el.id, e);
    } else if (e.key === 'F2') {
      e.preventDefault();
      setRenaming(row.el.id);
    } else if (row.el.type === 'group' && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) {
      if ((e.key === 'ArrowRight') !== open.has(row.el.id)) toggleExpand(row.el.id);
    }
  };

  if (doc.elements.length === 0 && !doc.zones?.length) {
    return (
      <div className={`${ps.panel} ${ps.empty}`} data-testid="layers-panel">
        <EmptyState icon={<Layers />} title="Nothing on the label yet">
          Add text, a shape or a QR code from Insert. Each thing you add gets a row here, top-most first.
        </EmptyState>
      </div>
    );
  }

  return (
    <div className={ps.panel} data-testid="layers-panel">
      <div className={s.tree} role="tree" aria-label="Layers" aria-multiselectable>
        {rows.map((row) => {
          const { el } = row;
          const isGroup = el.type === 'group';
          const over = drag?.active && drag.over?.id === el.id ? drag.over.pos : undefined;
          return (
            <div
              key={el.id}
              ref={(node) => {
                if (node) rowEls.current.set(el.id, node);
                else rowEls.current.delete(el.id);
              }}
              role="treeitem"
              aria-level={row.depth + 1}
              aria-selected={selected.has(el.id)}
              {...(isGroup ? { 'aria-expanded': open.has(el.id) } : {})}
              tabIndex={0}
              className={s.row}
              style={{ '--depth': row.depth } as CSSProperties}
              data-testid={`layer-${el.id}`}
              data-hidden={el.hidden === true}
              data-dragging={drag?.active && drag.id === el.id}
              data-drop={over}
              onClick={(e) => {
                if (!drag?.active) onRowClick(el.id, e);
              }}
              onDoubleClick={() => setRenaming(el.id)}
              onPointerEnter={() => store.setUi({ hoverId: el.id })}
              onPointerLeave={() => store.setUi({ hoverId: null })}
              onPointerDown={(e) => onPointerDown(row, e)}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={() => setDrag(null)}
              onKeyDown={(e) => onKeyDown(row, e)}
            >
              {/* data-vaul-no-drag: in a phone sheet, the grip reorders the row instead of dragging the sheet. */}
              <span className={s.handle} data-handle data-vaul-no-drag aria-hidden>
                <GripVertical />
              </span>
              {isGroup ? (
                <button
                  type="button"
                  className={s.chevron}
                  aria-label={open.has(el.id) ? 'Collapse group' : 'Expand group'}
                  aria-expanded={open.has(el.id)}
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleExpand(el.id);
                  }}
                >
                  <ChevronDown />
                </button>
              ) : (
                <span className={s.chevronSpace} />
              )}
              <span className={s.typeIcon} aria-hidden>
                {TYPE_ICONS[el.type]}
              </span>
              {renaming === el.id ? (
                <RenameInput
                  initial={el.name ?? ''}
                  placeholder={layerName(el)}
                  onDone={(name) => {
                    setRenaming(null);
                    if (name !== null && name !== (el.name ?? '')) rename(store, el.id, name);
                    rowEls.current.get(el.id)?.focus();
                  }}
                />
              ) : (
                <span className={s.name} title={layerName(el)}>
                  {layerName(el)}
                </span>
              )}
              {el.type !== 'line' && el.zone && <span className={s.tag}>{zoneName(doc, el.zone)}</span>}
              <RowToggles el={el} />
            </div>
          );
        })}
      </div>
      {doc.zones && doc.zones.length > 0 && <ZoneList doc={doc} selected={selected} onSelect={onRowClick} />}
    </div>
  );
}

function zoneName(doc: Template, id: string): string {
  return doc.zones?.find((z) => z.id === id)?.name ?? id;
}

function RowToggles({ el }: { el: Element }) {
  const store = useEditorStore();
  const locked = el.locked === true;
  const hidden = el.hidden === true;
  return (
    <span className={s.actions} data-on={locked || hidden}>
      <IconButton
        size="sm"
        label={locked ? 'Unlock' : 'Lock'}
        icon={locked ? <Lock /> : <LockOpen />}
        pressed={locked}
        onClick={(e) => {
          e.stopPropagation();
          setLocked(store, [el.id], !locked);
        }}
      />
      <IconButton
        size="sm"
        label={hidden ? 'Show' : 'Hide'}
        icon={hidden ? <EyeOff /> : <Eye />}
        pressed={hidden}
        onClick={(e) => {
          e.stopPropagation();
          setHidden(store, [el.id], !hidden);
        }}
      />
    </span>
  );
}

function RenameInput({ initial, placeholder, onDone }: { initial: string; placeholder: string; onDone: (name: string | null) => void }) {
  const [value, setValue] = useState(initial);
  const done = useRef(false);
  const finish = (name: string | null) => {
    if (done.current) return;
    done.current = true;
    onDone(name);
  };
  return (
    <TextField
      className={s.rename}
      aria-label="Layer name"
      autoFocus
      value={value}
      placeholder={placeholder}
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => setValue(e.target.value)}
      onClick={(e) => e.stopPropagation()}
      onBlur={() => finish(value.trim())}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter') finish(value.trim());
        else if (e.key === 'Escape') finish(null);
      }}
    />
  );
}

/** Zones as containers, each listing the elements placed in it. Click selects (the zone, or the element). */
function ZoneList({
  doc,
  selected,
  onSelect,
}: {
  doc: Template;
  selected: ReadonlySet<string>;
  onSelect: (id: string, e: { shiftKey: boolean; metaKey: boolean; ctrlKey: boolean }) => void;
}) {
  const store = useEditorStore();
  const members = useMemo(() => {
    const m = new Map<string, Element[]>();
    walk(doc.elements, (el) => {
      if (el.zone) m.set(el.zone, [...(m.get(el.zone) ?? []), el]);
    });
    for (const list of m.values()) list.reverse();
    return m;
  }, [doc.elements]);
  const activate = (id: string) => (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onSelect(id, e);
    }
  };

  return (
    <>
      <div className={s.heading}>Zones</div>
      <div className={s.tree} role="tree" aria-label="Zones">
        {(doc.zones ?? []).map((z) => {
          const sel = zoneSel(z.id);
          return (
            <div key={z.id} role="group">
              <div
                role="treeitem"
                aria-level={1}
                aria-selected={selected.has(sel)}
                tabIndex={0}
                className={s.row}
                data-testid={`layer-${sel}`}
                onClick={(e) => onSelect(sel, e)}
                onKeyDown={activate(sel)}
                onPointerEnter={() => store.setUi({ hoverId: sel })}
                onPointerLeave={() => store.setUi({ hoverId: null })}
              >
                <span className={s.chevronSpace} />
                <span className={s.typeIcon} aria-hidden>
                  <SquareDashed />
                </span>
                <span className={s.name}>{z.name ?? z.id}</span>
                <span className={s.tag}>{`${members.get(z.id)?.length ?? 0}`}</span>
              </div>
              {(members.get(z.id) ?? []).map((el) => (
                <div
                  key={el.id}
                  role="treeitem"
                  aria-level={2}
                  aria-selected={selected.has(el.id)}
                  tabIndex={0}
                  className={s.row}
                  style={{ '--depth': 1 } as CSSProperties}
                  data-testid={`layer-in-${z.id}-${el.id}`}
                  data-hidden={el.hidden === true}
                  onClick={(e) => onSelect(el.id, e)}
                  onKeyDown={activate(el.id)}
                  onPointerEnter={() => store.setUi({ hoverId: el.id })}
                  onPointerLeave={() => store.setUi({ hoverId: null })}
                >
                  <span className={s.chevronSpace} />
                  <span className={s.typeIcon} aria-hidden>
                    {TYPE_ICONS[el.type]}
                  </span>
                  <span className={s.name}>{layerName(el)}</span>
                </div>
              ))}
            </div>
          );
        })}
      </div>
    </>
  );
}
